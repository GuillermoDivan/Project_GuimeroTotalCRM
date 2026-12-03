package com.Guimero.GestionTotal;

import com.Guimero.GestionTotal.Observability.OperationalEventLog;
import com.Guimero.GestionTotal.Observability.OperationalObservabilityConfiguration;
import com.Guimero.GestionTotal.Observability.PrivateLogFiles;
import jakarta.servlet.DispatcherType;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.LinkOption;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.EnumSet;
import java.util.Set;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ThreadFactory;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.ArgumentCaptor;
import org.springframework.test.util.ReflectionTestUtils;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertInstanceOf;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.Mockito.any;
import static org.mockito.Mockito.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.mockStatic;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

class ObservabilityEventLogTest {
    @TempDir Path temporary;
    private static final String ID="12345678-1234-4234-8234-123456789abc";
    private static final Instant START=Instant.parse("2030-01-02T03:04:05Z");
    private static long lines(Path root)throws Exception{
        long count=0;try(var entries=Files.list(root)){for(var file:entries.filter(p->p.getFileName().toString().startsWith("events-")).toList())count+=Files.readAllLines(file).size();}return count;
    }

    @Test void disabledSinkDoesNotCreateDirectoryOrSchedulerAndHeaderStillWorks() throws Exception {
        Path missing=temporary.resolve("not-enabled");
        try(var sink=new OperationalEventLog(false,missing,Clock.fixed(START,ZoneOffset.UTC))){sink.completed(ID,"GET",200,0,false);}
        assertFalse(Files.exists(missing));
    }

    @Test void scheduledSweepUsesSixtySecondsAndControlledClockWithoutSleeping() throws Exception {
        var scheduler=mock(ScheduledExecutorService.class);when(scheduler.awaitTermination(5,TimeUnit.SECONDS)).thenReturn(true);
        var clock=new ObservabilityPrivateLogFilesTest.MutableClock(START);Path root=temporary.resolve("sweep");
        try(var factory=mockStatic(Executors.class)){
            factory.when(()->Executors.newSingleThreadScheduledExecutor(any(ThreadFactory.class))).thenReturn(scheduler);
            try(var sink=new OperationalEventLog(true,root,clock)){
                var task=ArgumentCaptor.forClass(Runnable.class);verify(scheduler).scheduleAtFixedRate(task.capture(),eq(60L),eq(60L),eq(TimeUnit.SECONDS));
                sink.completed(ID,"GET",200,0,false);assertEquals(1,lines(root));
                clock.set(START.plus(Duration.ofHours(168)));task.getValue().run();assertEquals(0,lines(root));
                sink.completed(ID,"POST",201,1,false);assertEquals(1,lines(root));
            }
        }
        verify(scheduler).shutdown();verify(scheduler).awaitTermination(5,TimeUnit.SECONDS);
        try(var reopened=new PrivateLogFiles(root,clock,false)){assertEquals(0,reopened.purgeExpired());}
    }

    @Test void runtimeStorageFailureBlocksFurtherWritesWithoutAlternateFile() throws Exception {
        var scheduler=mock(ScheduledExecutorService.class);when(scheduler.awaitTermination(5,TimeUnit.SECONDS)).thenReturn(true);
        Path root=temporary.resolve("fail-closed");
        try(var factory=mockStatic(Executors.class)){
            factory.when(()->Executors.newSingleThreadScheduledExecutor(any(ThreadFactory.class))).thenReturn(scheduler);
            try(var sink=new OperationalEventLog(true,root,Clock.fixed(START,ZoneOffset.UTC))){
                var task=ArgumentCaptor.forClass(Runnable.class);verify(scheduler).scheduleAtFixedRate(task.capture(),eq(60L),eq(60L),eq(TimeUnit.SECONDS));
                sink.completed(ID,"GET",200,0,false);assertEquals(1,lines(root));
                Path unknown=root.resolve("unrecognized-sentinel");Files.writeString(unknown,"synthetic-sentinel");task.getValue().run();Files.delete(unknown);
                sink.completed(ID,"POST",201,1,false);assertEquals(1,lines(root));
                try(var entries=Files.list(root)){assertTrue(entries.allMatch(p->Set.of(".store-id",".writer.lock").contains(p.getFileName().toString())||p.getFileName().toString().startsWith("events-")));}
            }
        }
    }

    @Test void schedulerCloseFailureIsNotSuccessButStillReleasesWriterLease() throws Exception {
        var scheduler=mock(ScheduledExecutorService.class);when(scheduler.awaitTermination(5,TimeUnit.SECONDS)).thenReturn(false);Path root=temporary.resolve("close");
        try(var factory=mockStatic(Executors.class)){
            factory.when(()->Executors.newSingleThreadScheduledExecutor(any(ThreadFactory.class))).thenReturn(scheduler);
            var sink=new OperationalEventLog(true,root,Clock.fixed(START,ZoneOffset.UTC));
            var error=assertThrows(IllegalStateException.class,sink::close);assertEquals("OPERATIONAL_RETENTION_CLOSE_INCOMPLETE",error.getMessage());
            try(var reopened=new PrivateLogFiles(root,Clock.fixed(START,ZoneOffset.UTC),false)){assertEquals(0,reopened.purgeExpired());}
        }
    }

    @Test void registrationObservesRequestAsyncErrorBeforePerimeterWithoutChangingAuth() {
        var configuration=new OperationalObservabilityConfiguration();var sink=mock(OperationalEventLog.class);var filter=configuration.correlationFilter(sink);
        var registration=configuration.correlationRegistration(filter);
        assertSame(filter,registration.getFilter());
        assertEquals(com.Guimero.GestionTotal.Security.HttpPerimeter.HttpPerimeterConfiguration.ORDER-1,registration.getOrder());
        assertTrue(registration.getUrlPatterns().contains("/*"));
        assertEquals(EnumSet.of(DispatcherType.REQUEST,DispatcherType.ASYNC,DispatcherType.ERROR),ReflectionTestUtils.getField(registration,"dispatcherTypes"));
        assertSame(filter,configuration.correlationCompletion(filter).getListener());
    }

    @Test void rejectedMaintenanceOwnerProbeMustNotDisableTheActiveWriter() throws Exception {
        Path root=temporary.resolve("concurrent-owner-probe");var clock=Clock.fixed(START,ZoneOffset.UTC);
        var probeVisible=new CountDownLatch(1);var releaseProbe=new CountDownLatch(1);var maintenanceFailure=new AtomicReference<Throwable>();
        var actualProbe=new AtomicReference<Path>();
        try(var sink=new OperationalEventLog(true,root,clock)){
            sink.completed(ID,"GET",200,0,false);assertEquals(1,lines(root));
            // Initialise Mockito's agent before starting the timed concurrency barrier.
            try(var warmup=mockStatic(Files.class, invocation -> invocation.callRealMethod())) { }
            // Existing Mockito static instrumentation is thread-scoped only to the contender's getOwner.
            // Production creates the real probe; no handcrafted foreign file substitutes for that constructor.
            var contender=new Thread(()->{
                try(var nio=mockStatic(Files.class,invocation->{
                    if(invocation.getMethod().getName().equals("getOwner")&&invocation.getArgument(0) instanceof Path candidate
                            &&candidate.getFileName().toString().matches("\\.owner-[a-f0-9-]{36}")){
                        actualProbe.set(candidate);
                        probeVisible.countDown();if(!releaseProbe.await(5,TimeUnit.SECONDS))throw new IOException("fixture barrier timeout");
                    }
                    return invocation.callRealMethod();
                })){
                    try(var rejected=new PrivateLogFiles(root,clock,false)){}
                }catch(Throwable failure){maintenanceFailure.set(failure);}
            },"qa058-owner-probe-contender");
            contender.start();
            try{
                assertTrue(probeVisible.await(5,TimeUnit.SECONDS),"constructor did not reach the controlled probe barrier");
                assertTrue(Files.isRegularFile(actualProbe.get(),LinkOption.NOFOLLOW_LINKS),"barrier must hold the actual constructor probe");
                assertFalse(actualProbe.get().startsWith(root),"contender must not add its probe to the live store inventory");
                sink.completed(ID,"POST",201,0,false);
            }
            finally{
                releaseProbe.countDown();contender.join(5000);
                if(contender.isAlive()){contender.interrupt();contender.join(5000);}
                assertFalse(contender.isAlive(),"own contender thread did not terminate");
            }
            assertNotNull(maintenanceFailure.get());
            assertInstanceOf(IOException.class,maintenanceFailure.get());
            assertEquals("PRIVATE_OPERATIONAL_LOG_STORAGE_UNSAFE",maintenanceFailure.get().getMessage());
            assertFalse(Files.exists(actualProbe.get(),LinkOption.NOFOLLOW_LINKS));
            assertFalse(Files.exists(actualProbe.get().getParent(),LinkOption.NOFOLLOW_LINKS));
            sink.completed(ID,"GET",200,0,false);
            assertEquals(3,lines(root),"a rejected maintenance contender interrupted later writes");
        }
    }
}
