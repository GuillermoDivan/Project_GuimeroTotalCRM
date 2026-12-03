package com.Guimero.GestionTotal;

import com.Guimero.GestionTotal.Controllers.AuthController;
import com.Guimero.GestionTotal.Controllers.ContactController;
import com.Guimero.GestionTotal.Controllers.UserController;
import com.Guimero.GestionTotal.Dtos.Contact.ContactResponseDTO;
import com.Guimero.GestionTotal.Entities.Enum.RoleEnum;
import com.Guimero.GestionTotal.Exceptions.GlobalExceptionHandler;
import com.Guimero.GestionTotal.Repositories.UserRepository;
import com.Guimero.GestionTotal.Security.DatabaseUserDetailsService;
import com.Guimero.GestionTotal.Security.JwtService;
import com.Guimero.GestionTotal.Security.HttpPerimeter.HttpPerimeterHeaders;
import com.Guimero.GestionTotal.Security.HttpPerimeter.HttpPerimeterProperties;
import com.Guimero.GestionTotal.Security.RateLimiting.RateLimitProperties;
import com.Guimero.GestionTotal.Security.RateLimiting.RateLimitRouteResolver;
import com.Guimero.GestionTotal.Security.RateLimiting.RateLimitService;
import com.Guimero.GestionTotal.Services.AuthService;
import com.Guimero.GestionTotal.Services.EmailVerificationService;
import com.Guimero.GestionTotal.Services.Interfaces.IContactService;
import com.Guimero.GestionTotal.Services.Interfaces.IUserService;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.persistence.EntityManagerFactory;
import jakarta.servlet.Filter;
import jakarta.servlet.MultipartConfigElement;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.DispatcherType;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.net.ConnectException;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.SocketException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.EnumSet;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.logging.Logger;
import javax.sql.DataSource;
import org.apache.catalina.Context;
import org.apache.catalina.Globals;
import org.apache.catalina.Wrapper;
import org.apache.catalina.connector.Request;
import org.apache.catalina.connector.Response;
import org.apache.catalina.valves.ValveBase;
import org.apache.coyote.http11.AbstractHttp11Protocol;
import org.apache.tomcat.util.descriptor.web.ErrorPage;
import org.apache.tomcat.util.descriptor.web.FilterMap;
import org.mockito.ArgumentCaptor;
import org.springframework.beans.factory.support.DefaultListableBeanFactory;
import org.springframework.boot.autoconfigure.security.SecurityProperties;
import org.springframework.boot.autoconfigure.security.servlet.SecurityFilterAutoConfiguration;
import org.springframework.boot.autoconfigure.web.ServerProperties;
import org.springframework.boot.autoconfigure.web.embedded.TomcatWebServerFactoryCustomizer;
import org.springframework.boot.autoconfigure.web.servlet.DispatcherServletRegistrationBean;
import org.springframework.boot.autoconfigure.web.servlet.MultipartProperties;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.test.context.TestComponent;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.web.embedded.tomcat.TomcatServletWebServerFactory;
import org.springframework.boot.web.embedded.tomcat.TomcatWebServer;
import org.springframework.boot.web.server.WebServerFactoryCustomizerBeanPostProcessor;
import org.springframework.boot.web.servlet.DelegatingFilterProxyRegistrationBean;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.boot.web.servlet.context.AnnotationConfigServletWebServerApplicationContext;
import org.springframework.boot.web.servlet.filter.OrderedCharacterEncodingFilter;
import org.springframework.boot.web.servlet.filter.OrderedFormContentFilter;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.support.PropertySourcesPlaceholderConfigurer;
import org.springframework.core.env.ConfigurableEnvironment;
import org.springframework.core.env.MapPropertySource;
import org.springframework.core.env.StandardEnvironment;
import org.springframework.core.io.support.ResourcePropertySource;
import org.springframework.data.web.config.EnableSpringDataWebSupport;
import org.springframework.http.ResponseEntity;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.web.FilterChainProxy;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.cors.DefaultCorsProcessor;
import org.springframework.web.filter.CorsFilter;
import org.springframework.web.multipart.support.StandardServletMultipartResolver;
import org.springframework.web.servlet.DispatcherServlet;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;

import static com.Guimero.GestionTotal.PrivacyCase.require;
import static org.mockito.Mockito.any;
import static org.mockito.Mockito.anyString;
import static org.mockito.Mockito.clearInvocations;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

/** Own loopback Tomcat/Boot Servlet fixture. Real filters/parsers; mock identity/business, no DB/mail/scan. */
public final class HttpPerimeterWireFixture implements AutoCloseable {
    public enum Code { WIRE_BOOTSTRAP, WIRE_SETUP, WIRE_STATUS, WIRE_REPLAY, WIRE_CLOSURE, WIRE_IO, WIRE_PROTOCOL }
    public static final class Failure extends AssertionError {
        final Code code;
        Failure(Code code) { super(code.name()); this.code = code; }
    }
    static final AtomicInteger ATTEMPTS = new AtomicInteger(), STARTED = new AtomicInteger(), CLOSED = new AtomicInteger(), CONNECTIONS = new AtomicInteger();
    static final AtomicInteger LOG_WARNINGS = new AtomicInteger(), LOG_ERRORS = new AtomicInteger();
    static final AtomicInteger EXPECTED_BOOTSTRAP_WARNINGS = new AtomicInteger();
    static final AtomicInteger LISTENERS_CLOSED = new AtomicInteger(), EXECUTOR_PAIRS_TERMINATED = new AtomicInteger(), CONTEXTS_CLOSED = new AtomicInteger(), JOINED_THREADS = new AtomicInteger(), TEMP_REMOVED = new AtomicInteger();
    static volatile boolean settingsObserved, orderObserved, ioAbsent, allClosed = true;
    static volatile int stage, expectedStatus, observedStatus, failureCategory, failureLine, failureStage;
    static volatile int maxPost, maxParts, maxPartHeader, maxParameters, maxSwallow;
    static volatile String continueTiming = "UNKNOWN";
    final AnnotationConfigServletWebServerApplicationContext context = new AnnotationConfigServletWebServerApplicationContext();
    final IContactService contacts = mock(IContactService.class);
    final RateLimitService limiter = mock(RateLimitService.class);
    final JwtDecoder decoder = mock(JwtDecoder.class);
    final UserRepository users = mock(UserRepository.class);
    final List<Object> otherMocks = new ArrayList<>();
    final ObjectMapper json = new ObjectMapper();
    State state;
    final String contextPath;
    final PrivacyCase privacy;
    PrivacyLogCapture logs;
    private final Map<String,String> catalinaBefore=new HashMap<>();
    TomcatWebServer server;
    int port;
    boolean closed;

    static final class State {
        final Path base;
        final ExecutorService workers = Executors.newFixedThreadPool(2);
        final ExecutorService clients = Executors.newSingleThreadExecutor();
        final Set<Socket> sockets = ConcurrentHashMap.newKeySet();
        final Set<Thread> tomcatThreads = Collections.newSetFromMap(new ConcurrentHashMap<>());
        final Set<Thread> beforeThreads = Set.copyOf(Thread.getAllStackTraces().keySet());
        final AtomicInteger entered = new AtomicInteger(), completed = new AtomicInteger(), rawBytes = new AtomicInteger(), afterAdmissionReads = new AtomicInteger(), corsCalls = new AtomicInteger();
        volatile boolean downstream;
        volatile Map<String, String[]> expectedParameters = Map.of();
        volatile byte[] expectedPart = new byte[0];
        volatile boolean limitsChanged;
        State(Path base) { this.base = base; }
    }
    @TestConfiguration(proxyBeanMethods = false)
    @EnableWebMvc @EnableWebSecurity
    @EnableSpringDataWebSupport
    @EnableConfigurationProperties({ServerProperties.class, MultipartProperties.class})
    @Import({SecurityConfig.class, PaginationConfig.class, RateLimitProperties.class, RateLimitRouteResolver.class, GlobalExceptionHandler.class,
            AuthController.class, UserController.class, ContactController.class, ReplaySeam.class})
    static class Slice {
        @Bean static WebServerFactoryCustomizerBeanPostProcessor factoryCustomizers() { return new WebServerFactoryCustomizerBeanPostProcessor(); }
        @Bean static PropertySourcesPlaceholderConfigurer placeholders() { return new PropertySourcesPlaceholderConfigurer(); }
        @Bean ObjectMapper objectMapper() { return new ObjectMapper(); }
        @Bean TomcatWebServerFactoryCustomizer tomcatDefaults(ConfigurableEnvironment environment, ServerProperties properties) { return new TomcatWebServerFactoryCustomizer(environment, properties); }
        @Bean TomcatServletWebServerFactory servletFactory(ConfigurableEnvironment environment, State state) throws Exception {
            var factory = new TomcatServletWebServerFactory(0);
            factory.setAddress(InetAddress.getByAddress(new byte[]{127, 0, 0, 1}));
            factory.setContextPath(environment.getRequiredProperty("fixture.context")); factory.setBaseDirectory(state.base.toFile());
            factory.addProtocolHandlerCustomizers(protocol -> protocol.setExecutor(state.workers));
            factory.addConnectorCustomizers(connector -> connector.setProperty("connectionTimeout", "2000"));
            factory.addContextValves(new ValveBase(true) {
                @Override public void invoke(Request request, Response response) throws IOException, ServletException {
                    if (state.limitsChanged) { request.setMaxParameterCount(request.getConnector().getMaxParameterCount()); request.setMaxPartCount(request.getConnector().getMaxPartCount()); request.setMaxPartHeaderSize(request.getConnector().getMaxPartHeaderSize()); }
                    getNext().invoke(request, response);
                }
            });
            return factory;
        }
        @Bean DispatcherServlet dispatcherServlet() { return new DispatcherServlet(); }
        @Bean DispatcherServletRegistrationBean dispatcherRegistration(DispatcherServlet servlet, MultipartProperties multipart) {
            var registration = new DispatcherServletRegistrationBean(servlet, "/"); registration.setLoadOnStartup(1);
            registration.setMultipartConfig(multipart.createMultipartConfig()); return registration;
        }
        @Bean StandardServletMultipartResolver multipartResolver(MultipartProperties properties) {
            var resolver = new StandardServletMultipartResolver(); resolver.setResolveLazily(properties.isResolveLazily()); return resolver;
        }
        @Bean OrderedFormContentFilter formContentFilter() { return new OrderedFormContentFilter(); }
        @Bean OrderedCharacterEncodingFilter characterEncodingFilter() {
            var filter = new OrderedCharacterEncodingFilter(); filter.setEncoding("UTF-8"); filter.setForceEncoding(true); return filter;
        }
        @Bean DelegatingFilterProxyRegistrationBean securityRegistration() {
            return new SecurityFilterAutoConfiguration().securityFilterChainRegistration(new SecurityProperties());
        }
        @Bean FilterRegistrationBean<Filter> wireReadAudit(State state) {
            Filter filter = (input, response, chain) -> {
                Logger.getLogger(HttpPerimeterWireFixture.class.getName()).warning("PERIMETER_JUL_THREAD_CONTROL");
                state.entered.incrementAndGet(); state.rawBytes.set(0); state.afterAdmissionReads.set(0); state.downstream = false;
                var original = (HttpServletRequest) input;
                var counted = new HttpServletRequestWrapper(original) {
                    ServletInputStream stream;
                    @Override public ServletInputStream getInputStream() throws IOException {
                        if (stream == null) {
                            var source = super.getInputStream();
                            stream = new ServletInputStream() {
                                private void count(int n) { if (n > 0) { state.rawBytes.addAndGet(n); if (state.downstream) state.afterAdmissionReads.addAndGet(n); } }
                                @Override public int read() throws IOException { int b = source.read(); count(b < 0 ? 0 : 1); return b; }
                                @Override public int read(byte[] b, int off, int len) throws IOException { int n = source.read(b, off, len); count(n); return n; }
                                @Override public boolean isFinished() { return source.isFinished(); }
                                @Override public boolean isReady() { return source.isReady(); }
                                @Override public void setReadListener(ReadListener listener) { source.setReadListener(listener); }
                            };
                        }
                        return stream;
                    }
                };
                try { chain.doFilter(counted, response); } finally { state.completed.incrementAndGet(); }
            };
            var registration = new FilterRegistrationBean<>(filter); registration.setName("wireReadAudit"); registration.setOrder(-10001); return registration;
        }
        @Bean FilterRegistrationBean<Filter> wireAdmissionReached(State state) {
            var registration = new FilterRegistrationBean<Filter>((request, response, chain) -> { state.downstream = true; chain.doFilter(request, response); });
            registration.setName("wireAdmissionReached"); registration.setOrder(-9950); return registration;
        }
        @Bean FilterRegistrationBean<Filter> wireContractEndpoint() {
            Filter endpoint = (input, output, chain) -> {
                var request = (HttpServletRequest) input;
                var response = (HttpServletResponse) output;
                if (request.getDispatcherType() == DispatcherType.ERROR && request.getServletPath().equals("/error")) {
                    response.setContentType("application/json"); response.getWriter().write("{\"errorDispatch\":true}"); response.setHeader("X-CRM-Test-Layer", "TCP_ERROR_DISPATCH"); return;
                }
                if (request.getDispatcherType() == DispatcherType.ASYNC && request.getServletPath().equals("/v3/api-docs")) {
                    response.setStatus(204); response.setHeader("X-CRM-Test-Layer", "TCP_ASYNC_DISPATCH"); return;
                }
                if (!Set.of("/api/auth/login/contract", "/api/wire-contract", "/swagger-ui/contract").contains(request.getServletPath())) { chain.doFilter(input, output); return; }
                String action = request.getHeader("X-CRM-Contract");
                if ("RESET".equals(action)) { response.reset(); response.setStatus(204); response.setHeader("X-CRM-Test-Layer", "TCP_RESET"); return; }
                if (Set.of("ERROR", "ERROR_MULTI_FIRST", "ERROR_MULTI_LAST", "ERROR_MULTI_MIXED").contains(Objects.toString(action, ""))) { response.setHeader("X-CRM-Preserved", "true"); response.sendError(400); return; }
                if ("ASYNC".equals(action)) {
                    if (!request.isAsyncSupported()) {
                        try { request.startAsync(); throw new Failure(Code.WIRE_SETUP); } catch (IllegalStateException expected) { response.setStatus(204); response.setHeader("X-CRM-Test-Layer", "TCP_ASYNC_REJECTED"); return; }
                    }
                    request.startAsync().dispatch("/v3/api-docs"); return;
                }
                response.setContentType("application/json"); response.setCharacterEncoding("UTF-8");
                new ObjectMapper().writeValue(response.getOutputStream(), contract(request));
            };
            var registration = new FilterRegistrationBean<>(endpoint); registration.setName("wireContractEndpoint"); registration.setOrder(-90);
            registration.setDispatcherTypes(EnumSet.of(DispatcherType.REQUEST, DispatcherType.ERROR, DispatcherType.ASYNC)); registration.setAsyncSupported(true); return registration;
        }
        @Bean FilterRegistrationBean<Filter> wireCspCoexistence() {
            Filter filter = (input, output, chain) -> {
                var request = (HttpServletRequest) input; var response = (HttpServletResponse) output;
                String action = Objects.toString(request.getHeader("X-CRM-Contract"), "");
                if (request.getDispatcherType() == DispatcherType.ERROR && action.startsWith("ERROR_MULTI_")) {
                    String csp = "Content-Security-Policy", own = HttpPerimeterHeaders.API_CSP;
                    response.setHeader(csp, action.equals("ERROR_MULTI_FIRST") ? own : "script-src 'self'");
                    if (action.equals("ERROR_MULTI_FIRST")) response.addHeader(csp, "script-src 'self'");
                    if (action.equals("ERROR_MULTI_MIXED")) response.addHeader(csp, own);
                    response.addHeader(csp, "img-src 'none'");
                    if (!action.equals("ERROR_MULTI_FIRST")) response.addHeader(csp, own);
                }
                chain.doFilter(input, output);
            };
            var registration = new FilterRegistrationBean<>(filter); registration.setName("wireCspCoexistence"); registration.setOrder(-10002); registration.setDispatcherTypes(DispatcherType.ERROR); return registration;
        }
    }
    private static int partResult(HttpServletRequest request) {
        try { request.getParts(); return 0; } catch (IllegalStateException error) { return 1; } catch (ServletException error) { return 2; } catch (IOException error) { return 3; }
    }
    private static Map<String, Object> contract(HttpServletRequest request) throws IOException {
        String action = request.getHeader("X-CRM-Contract");
        int first = -1;
        if ("PARAMS_PARTS".equals(action)) request.getParameterMap();
        if ("STREAM_PARTS".equals(action)) request.getInputStream();
        if ("READER_PARTS".equals(action)) request.getReader();
        first = partResult(request);
        if ("PARTS_STREAM".equals(action)) request.getInputStream();
        int readerResult = 0;
        if ("PARTS_READER".equals(action)) try { request.getReader(); } catch (IllegalStateException expected) { readerResult = 1; }
        if ("PARTS_CHARSET".equals(action)) request.setCharacterEncoding("ISO-8859-1");
        var parameters = request.getParameterMap();
        int second = partResult(request), count = -1; String filename = "";
        if (second == 0) {
            try { count = request.getParts().size(); var part = request.getPart("file"); if (part != null) filename = Objects.toString(part.getSubmittedFileName(), ""); }
            catch (ServletException error) { throw new IOException("CONTRACT_PARTS_CHANGED"); }
        }
        var result = new LinkedHashMap<String, Object>(); result.put("first", first); result.put("second", second); result.put("parts", count); result.put("filename", filename);
        result.put("reader", readerResult); result.put("parameters", parameters); result.put("failed", Boolean.TRUE.equals(request.getAttribute(Globals.PARAMETER_PARSE_FAILED_ATTR)));
        return result;
    }
    void parserLimits(int parameters, int parts, int post, long file, long total, int body) {
        var connector = server.getTomcat().getConnector(); connector.setMaxParameterCount(parameters); connector.setMaxPartCount(parts); connector.setMaxPostSize(post);
        Context nativeContext = (Context) server.getTomcat().getHost().findChild(contextPath);
        var wrapper = (Wrapper) nativeContext.findChild(context.getBean(DispatcherServletRegistrationBean.class).getServletName());
        if (wrapper == null) throw new Failure(Code.WIRE_SETUP);
        wrapper.setMultipartConfigElement(new MultipartConfigElement("", file, total, 0));
        context.getBean(HttpPerimeterProperties.class).setMaxRequestSize(body);
        state.limitsChanged = true;
    }
    void partHeaderLimit(int bytes) { server.getTomcat().getConnector().setMaxPartHeaderSize(bytes); state.limitsChanged = true; }
    void errorPage(boolean enabled) {
        Context nativeContext = (Context) server.getTomcat().getHost().findChild(contextPath);
        var page = new ErrorPage(); page.setErrorCode(400); page.setLocation("/error");
        if (enabled) nativeContext.addErrorPage(page); else nativeContext.removeErrorPage(page);
    }
    @TestComponent
    @RestController
    public static class ReplaySeam {
        private final State state;
        ReplaySeam(State state) { this.state = state; }
        @RequestMapping(value = {"/api/wire-replay", "/swagger-ui/replay"}, method = {RequestMethod.POST, RequestMethod.PUT, RequestMethod.PATCH, RequestMethod.DELETE})
        public ResponseEntity<Void> replay(HttpServletRequest request) throws Exception {
            for (var entry : state.expectedParameters.entrySet()) if (!Arrays.equals(entry.getValue(), request.getParameterValues(entry.getKey()))) throw new Failure(Code.WIRE_REPLAY);
            if (request.getParameterMap().size() != state.expectedParameters.size()) throw new Failure(Code.WIRE_REPLAY);
            if (Objects.toString(request.getContentType(), "").startsWith("multipart/")) {
                var first = request.getPart("file");
                if (request.getParts().size() != 2 || first != request.getPart("file") || !"fixture.txt".equals(first.getSubmittedFileName())
                        || !Arrays.equals(first.getInputStream().readAllBytes(), state.expectedPart)) throw new Failure(Code.WIRE_REPLAY);
            }
            return ResponseEntity.noContent().header("X-CRM-Test-Layer", "TCP_SERVLET_REPLAY_SEAM").build();
        }
        @RequestMapping(value = {"/swagger-ui/index.html", "/swagger-ui.html", "/v3/api-docs", "/actuator/metrics", "/actuator/health"}, method = {RequestMethod.GET, RequestMethod.OPTIONS})
        public ResponseEntity<Void> seam() { return ResponseEntity.noContent().header("X-CRM-Test-Layer", "TCP_AUTHORIZATION_SEAM").build(); }
    }
    public HttpPerimeterWireFixture(PrivacyCase privacy, String contextPath, boolean failBeforeRefresh) throws Exception {
        this(privacy,contextPath,failBeforeRefresh,()->PerimeterTemporaryFiles.create("FIXTURE"));
    }
    @FunctionalInterface interface TemporaryCreation { Path create() throws IOException; }
    HttpPerimeterWireFixture(PrivacyCase privacy,String contextPath,boolean failBeforeRefresh,TemporaryCreation creation) throws Exception {
        QaBoundary.requireFixtureLayer("default"); QaBoundary.requireRuntime21(); ATTEMPTS.incrementAndGet(); stage = 1;
        this.privacy = privacy; this.contextPath = contextPath;
        for(String name:List.of("catalina.base","catalina.home"))catalinaBefore.put(name,System.getProperty(name));
        try {
        logs = new PrivacyLogCapture((String name, ch.qos.logback.classic.spi.ILoggingEvent event) -> {
            if (!"PRIVACY_CAPTURE_CONTROL".equals(event.getMessage())) {
                if (event.getLevel().isGreaterOrEqual(ch.qos.logback.classic.Level.ERROR)) LOG_ERRORS.incrementAndGet();
                else if (event.getLevel().isGreaterOrEqual(ch.qos.logback.classic.Level.WARN)) {
                    LOG_WARNINGS.incrementAndGet();
                    if (failBeforeRefresh && name.equals(AnnotationConfigServletWebServerApplicationContext.class.getName())
                            && event.getFormattedMessage().startsWith("Exception encountered during context initialization - cancelling refresh attempt:")
                            && event.getFormattedMessage().contains("CONTROLLED_WIRE_BOOTSTRAP_FAILURE")) EXPECTED_BOOTSTRAP_WARNINGS.incrementAndGet();
                }
            }
        });
        state = new State(creation.create());
        state.expectedPart = privacy.body.getBytes(StandardCharsets.UTF_8);
            var environment = context.getEnvironment();
            environment.getPropertySources().remove(StandardEnvironment.SYSTEM_ENVIRONMENT_PROPERTY_SOURCE_NAME);
            environment.getPropertySources().remove(StandardEnvironment.SYSTEM_PROPERTIES_PROPERTY_SOURCE_NAME);
            environment.getPropertySources().addLast(new ResourcePropertySource("classpath:/application.properties"));
            environment.getPropertySources().addFirst(new MapPropertySource("wire-fixture", Map.of("fixture.context", contextPath,
                    "server.forward-headers-strategy", "none", "security.cors.allowed-origin", "http://localhost:4200")));
            QaBoundary.install(context, "default"); context.register(Slice.class);
            var beans = context.getDefaultListableBeanFactory(); beans.registerSingleton("wireState", state);
            beans.registerSingleton("contactService", contacts); beans.registerSingleton("rateLimitService", limiter); beans.registerSingleton("userRepository", users);
            addMock("authService", AuthService.class); addMock("emailVerificationService", EmailVerificationService.class); addMock("userService", IUserService.class);
            addMock("jwtService", JwtService.class); addMock("databaseUserDetailsService", DatabaseUserDetailsService.class);
            context.addBeanFactoryPostProcessor(factory -> {
                var registry = (DefaultListableBeanFactory) factory;
                if (registry.containsBeanDefinition("jwtDecoder")) registry.removeBeanDefinition("jwtDecoder"); registry.registerSingleton("jwtDecoder", decoder);
                if (failBeforeRefresh) throw new IllegalStateException("CONTROLLED_WIRE_BOOTSTRAP_FAILURE");
            });
            stage = 2; context.refresh(); server = (TomcatWebServer) context.getWebServer(); port = server.getPort(); STARTED.incrementAndGet();
            stage = 3;
            if (port <= 0 || port == 8080 || !context.getBeansOfType(DataSource.class).isEmpty()
                    || !context.getBeansOfType(EntityManagerFactory.class).isEmpty() || !context.getBeansOfType(JavaMailSender.class).isEmpty()) throw new Failure(Code.WIRE_SETUP);
            ioAbsent = true;
            var connector = server.getTomcat().getConnector();
            if (!"127.0.0.1".equals(connector.getProperty("address").toString().replace("/", ""))) throw new Failure(Code.WIRE_SETUP);
            maxPost = connector.getMaxPostSize(); maxParts = connector.getMaxPartCount(); maxPartHeader = connector.getMaxPartHeaderSize(); maxParameters = connector.getMaxParameterCount();
            maxSwallow = ((AbstractHttp11Protocol<?>) connector.getProtocolHandler()).getMaxSwallowSize();
            continueTiming = ((AbstractHttp11Protocol<?>) connector.getProtocolHandler()).getContinueResponseTimingInternal().name(); settingsObserved = true;
            Context nativeContext = (Context) server.getTomcat().getHost().findChild(contextPath);
            var maps = Arrays.stream(nativeContext.findFilterMaps()).map(FilterMap::getFilterName).toList();
            var expected = List.of("wireReadAudit", "httpPerimeter", "wireAdmissionReached", "formContentFilter", "springSecurityFilterChain");
            int previous = -1;
            for (String name : expected) { int index = maps.indexOf(name); if (index <= previous || Collections.frequency(maps, name) != 1) throw new Failure(Code.WIRE_SETUP); previous = index; }
            if (maps.contains("corsFilter")) throw new Failure(Code.WIRE_SETUP); orderObserved = true;
            var cors = context.getBean("corsFilter", CorsFilter.class); var chain = context.getBean(FilterChainProxy.class);
            if (chain.getFilters("/api/contact-message").stream().filter(CorsFilter.class::isInstance).findFirst().orElse(null) != cors) throw new Failure(Code.WIRE_SETUP);
            var processor = new DefaultCorsProcessor();
            cors.setCorsProcessor((configuration, request, response) -> { state.corsCalls.incrementAndGet(); return processor.processRequest(configuration, request, response); });
            when(limiter.modeFor(anyString())).thenReturn(RateLimitProperties.Mode.ENFORCE); when(limiter.enter(RateLimitProperties.Mode.ENFORCE)).thenReturn(true);
            stage = 4;
        } catch (Throwable failure) {
            failureStage = stage;
            diagnose(failure);
            if(state==null){
                boolean cleanupComplete=true;
                try{context.close();}catch(Throwable secondary){failure.addSuppressed(secondary);cleanupComplete=false;}
                try{if(logs!=null)logs.close();}catch(Throwable secondary){failure.addSuppressed(secondary);cleanupComplete=false;}
                try{restoreCatalina();}catch(Throwable secondary){failure.addSuppressed(secondary);cleanupComplete=false;}
                boolean restored=cleanupComplete&&logs!=null&&logs.safeForPublication()&&!context.isActive();
                closed=true; CLOSED.incrementAndGet(); allClosed &= restored;
                if(restored&&failure instanceof IOException&&"CONTROLLED_TEMP_CREATION_FAILURE".equals(failure.getMessage()))throw new ControlledTemporaryFailure(failure);
                throw new Failure(Code.WIRE_BOOTSTRAP);
            }
            try { close(); } catch (Throwable secondary) { failure.addSuppressed(secondary); }
            if (failBeforeRefresh && failure instanceof IllegalStateException && "CONTROLLED_WIRE_BOOTSTRAP_FAILURE".equals(failure.getMessage())) throw new ControlledBootstrapFailure();
            throw new Failure(Code.WIRE_BOOTSTRAP);
        }
    }
    public static final class ControlledBootstrapFailure extends Exception { }
    public static final class ControlledTemporaryFailure extends Exception {
        ControlledTemporaryFailure(Throwable original){super("CONTROLLED_TEMP_INITIALIZATION_CLOSED",original);}
    }
    private void restoreCatalina(){
        for(var entry:catalinaBefore.entrySet())if(entry.getValue()==null)System.clearProperty(entry.getKey());else System.setProperty(entry.getKey(),entry.getValue());
    }
    private <T> void addMock(String name, Class<T> type) { var bean = mock(type); otherMocks.add(bean); context.getBeanFactory().registerSingleton(name, bean); }
    static void diagnose(Throwable failure) {
        for (int depth = 0; failure != null && depth < 12; depth++, failure = failure.getCause()) {
            failureCategory = failure instanceof AssertionError ? 1 : failure instanceof IllegalStateException ? 2 : failure instanceof NullPointerException ? 3 : failure instanceof IOException ? 4 : 5;
            for (var frame : failure.getStackTrace()) if (frame.getClassName().startsWith("com.Guimero.GestionTotal.")) { failureLine = Math.max(0, frame.getLineNumber()); break; }
        }
    }
    void checkStatus(Reply reply, int expected) {
        if (reply.status != expected) { expectedStatus = expected; observedStatus = reply.status; throw new Failure(Code.WIRE_STATUS); }
    }
    void noBusinessOrIdentity() { verifyNoInteractions(contacts, decoder, users); verifyNoInteractions(otherMocks.toArray()); }
    void noAdmissionCosts() { noBusinessOrIdentity(); verifyNoInteractions(limiter); }
    void clearCalls() { clearInvocations(contacts, decoder, users, limiter); for (var mock : otherMocks) clearInvocations(mock); }
    void identity() { identity(RoleEnum.ADMIN); }
    void identity(RoleEnum role) {
        var user = TestFixtures.user(role, true); user.setUsername(privacy.username); user.setEmail(privacy.email); user.setEmailVerified(true);
        privacy.registry.register(PrivacyCanaries.Kind.ACCESS, "fixture-wire-access");
        var token = Jwt.withTokenValue("fixture-wire-access").header("alg", "HS256").subject(privacy.username).issuedAt(Instant.now()).expiresAt(Instant.now().plusSeconds(120))
                .claim("type", "access").claim("userId", user.getId().toString()).claim("userUpdatedAt", user.getUpdatedAt().toString()).build();
        when(decoder.decode("fixture-wire-access")).thenReturn(token); when(users.findById(user.getId())).thenReturn(Optional.of(user));
    }
    byte[] contact(int size) throws Exception {
        var compact = json.writeValueAsBytes(Map.of("name", "Fixture", "email", privacy.email, "subject", "Consulta", "message", privacy.body + "€"));
        var bytes = Arrays.copyOf(compact, size); Arrays.fill(bytes, compact.length, size, (byte) ' '); return bytes;
    }
    byte[] large(int size) {
        byte[] marker = privacy.body.getBytes(StandardCharsets.UTF_8), bytes = new byte[size]; Arrays.fill(bytes, (byte) 'x');
        System.arraycopy(marker, 0, bytes, Math.min(5, size - marker.length), marker.length); return bytes;
    }
    void expectContact() { when(contacts.create(any())).thenReturn(new ContactResponseDTO(UUID.fromString("11111111-1111-1111-1111-111111111111"), "Fixture", privacy.email, null, "Consulta", "Respuesta", null)); }
    void verifyContactBody() {
        var argument = ArgumentCaptor.forClass(com.Guimero.GestionTotal.Dtos.Contact.CreateContactDTO.class);
        verify(contacts).create(argument.capture()); var value = argument.getValue();
        require((privacy.body + "€").equals(value.message()) && privacy.email.equals(value.email()) && "Fixture".equals(value.name()) && "Consulta".equals(value.subject()) && value.company() == null);
    }
    record Reply(int status, Map<String, List<String>> headers, byte[] body, boolean interim, boolean writeFailed) {
        String header(String name) { var values = headers.get(name.toLowerCase(Locale.ROOT)); return values == null || values.isEmpty() ? null : values.getFirst(); }
    }
    Reply exchange(String method, String path, Map<String, String> extra, byte[] payload, boolean chunked) throws Exception {
        var headers = new LinkedHashMap<>(extra); headers.put(chunked ? "Transfer-Encoding" : "Content-Length", chunked ? "chunked" : Integer.toString(payload.length));
        return raw(method, path, headers, payload, chunked, false, false);
    }
    Reply raw(String method, String path, Map<String, String> headers, byte[] payload, boolean chunked, boolean halfClose, boolean expectContinue) throws Exception {
        return conversation(method, path, headers, payload, chunked, halfClose, expectContinue, false);
    }
    Reply framing(String method, String path, Map<String, String> headers, byte[] payload, boolean halfClose) throws Exception {
        return conversation(method, path, headers, payload, false, halfClose, false, true);
    }
    private Reply conversation(String method, String path, Map<String, String> headers, byte[] payload, boolean chunked, boolean halfClose, boolean expectContinue, boolean allowReset) throws Exception {
        if (CONNECTIONS.incrementAndGet() > 60) throw new Failure(Code.WIRE_SETUP);
        var socket = new Socket(); state.sockets.add(socket); int entered = state.entered.get();
        try {
            socket.connect(new InetSocketAddress(InetAddress.getByAddress(new byte[]{127,0,0,1}), port), 1000); socket.setSoTimeout(1800);
            var operation = state.clients.submit(() -> {
                var output = socket.getOutputStream(); var input = socket.getInputStream();
                var request = new StringBuilder(method).append(' ').append(contextPath).append(path).append(" HTTP/1.1\r\nHost: 127.0.0.1:").append(port).append("\r\nConnection: close\r\n");
                headers.forEach((key, value) -> request.append(key).append(": ").append(value).append("\r\n"));
                output.write(request.append("\r\n").toString().getBytes(StandardCharsets.ISO_8859_1)); output.flush();
                boolean interim = false, writeFailed = false;
                if (expectContinue) {
                    var first = readReply(input);
                    if (first.status != 100) return first;
                    interim = true;
                }
                try {
                    if (chunked) {
                        // First chunk ends within the synthetic UTF8 sequence when present; entity budget excludes framing.
                        int first = 1;
                        for (int i = 0; i < payload.length; i++) if (payload[i] == (byte) 0xe2) { first = i + 1; break; }
                        for (int offset = 0; offset < payload.length;) {
                            int count = Math.min(offset == 0 ? first : 8192, payload.length - offset);
                            output.write((Integer.toHexString(count) + "\r\n").getBytes(StandardCharsets.US_ASCII)); output.write(payload, offset, count); output.write("\r\n".getBytes(StandardCharsets.US_ASCII)); offset += count;
                        }
                        output.write("0\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
                    } else output.write(payload);
                    output.flush();
                } catch (IOException failure) { writeFailed = true; }
                if (halfClose) socket.shutdownOutput();
                var reply = readReply(input); return new Reply(reply.status, reply.headers, reply.body, interim, writeFailed);
            });
            Reply result;
            try { result = operation.get(2500, TimeUnit.MILLISECONDS); }
            catch (ExecutionException failure) {
                if (allowReset && (failure.getCause() instanceof SocketException || failure.getCause() instanceof EOFException)) result = new Reply(0, Map.of(), new byte[0], false, true);
                else { diagnose(failure); throw new Failure(Code.WIRE_IO); }
            }
            catch (TimeoutException failure) { socket.close(); operation.cancel(true); throw new Failure(Code.WIRE_IO); }
            long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(2);
            while (state.entered.get() > entered && state.completed.get() < state.entered.get() && System.nanoTime() < deadline) Thread.sleep(1);
            if (state.completed.get() < state.entered.get()) throw new Failure(Code.WIRE_CLOSURE);
            return result;
        } finally { socket.close(); state.sockets.remove(socket); }
    }
    private static Reply readReply(InputStream input) throws IOException {
        var statusLine = line(input); if (statusLine.isEmpty()) return new Reply(0, Map.of(), new byte[0], false, false);
        var tokens = statusLine.split(" ", 3); if (tokens.length < 2 || !tokens[0].equals("HTTP/1.1")) throw new IOException("WIRE_STATUS_LINE");
        int status = Integer.parseInt(tokens[1]); var headers = new LinkedHashMap<String, List<String>>(); int headerBytes = statusLine.length();
        for (String line; !(line = line(input)).isEmpty();) {
            headerBytes += line.length(); if (headerBytes > 32768) throw new IOException("WIRE_HEADER_LIMIT");
            int colon = line.indexOf(':'); if (colon <= 0) throw new IOException("WIRE_HEADER");
            headers.computeIfAbsent(line.substring(0, colon).toLowerCase(Locale.ROOT), key -> new ArrayList<>()).add(line.substring(colon + 1).trim());
        }
        if (status == 100 || status == 204 || status == 304) return new Reply(status, headers, new byte[0], false, false);
        var output = new ByteArrayOutputStream();
        if (headers.getOrDefault("transfer-encoding", List.of()).stream().anyMatch(value -> value.equalsIgnoreCase("chunked"))) {
            while (true) {
                int count = Integer.parseInt(line(input).split(";", 2)[0], 16); if (count == 0) { if (!line(input).isEmpty()) throw new IOException("WIRE_TRAILER"); break; }
                if (count < 0 || count > 65536 - output.size()) throw new IOException("WIRE_RESPONSE_LIMIT");
                var bytes = input.readNBytes(count); if (bytes.length != count) throw new EOFException("WIRE_RESPONSE_EOF"); output.write(bytes); if (!line(input).isEmpty()) throw new IOException("WIRE_CHUNK_END");
            }
        } else if (headers.containsKey("content-length")) {
            int count = Integer.parseInt(headers.get("content-length").getFirst()); if (count < 0 || count > 65536) throw new IOException("WIRE_RESPONSE_LIMIT");
            var bytes = input.readNBytes(count); if (bytes.length != count) throw new EOFException("WIRE_RESPONSE_EOF"); output.write(bytes);
        } else {
            var block = new byte[4096]; int n;
            while ((n = input.read(block)) != -1) { if (n > 65536 - output.size()) throw new IOException("WIRE_RESPONSE_LIMIT"); output.write(block, 0, n); }
        }
        return new Reply(status, headers, output.toByteArray(), false, false);
    }
    private static String line(InputStream input) throws IOException {
        var line = new ByteArrayOutputStream(); int previous = -1;
        while (true) {
            int b = input.read(); if (b == -1) { if (line.size() == 0) return ""; throw new EOFException("WIRE_LINE_EOF"); }
            if (previous == '\r' && b == '\n') { var bytes = line.toByteArray(); return new String(bytes, 0, bytes.length - 1, StandardCharsets.ISO_8859_1); }
            if (line.size() >= 8192) throw new IOException("WIRE_LINE_LIMIT"); line.write(b); previous = b;
        }
    }
    @Override public void close() throws Exception {
        if (closed) return; boolean complete = true; stage = 8;
        try {
            for (var thread : Thread.getAllStackTraces().keySet()) if (!state.beforeThreads.contains(thread)
                    && (thread.getName().startsWith("http-nio-") || thread.getName().startsWith("container-") || thread.getName().startsWith("Catalina-"))) state.tomcatThreads.add(thread);
            for (var socket : state.sockets) socket.close();
            context.close(); QaBoundary.contextClosed(context);
            if (server != null) {
                var utility = server.getTomcat().getServer().getUtilityExecutor();
                server.stop(); server.destroy();
                if (utility != null && !utility.awaitTermination(3, TimeUnit.SECONDS)) complete = false;
                try (var probe = new Socket()) {
                    probe.connect(new InetSocketAddress(InetAddress.getByAddress(new byte[]{127,0,0,1}), port), 500); complete = false;
                } catch (ConnectException expected) { LISTENERS_CLOSED.incrementAndGet(); }
            }
        } catch (Throwable failure) { diagnose(failure); complete = false; }
        finally {
            state.clients.shutdownNow(); state.workers.shutdownNow();
            boolean clientsStopped = state.clients.awaitTermination(3, TimeUnit.SECONDS), workersStopped = state.workers.awaitTermination(3, TimeUnit.SECONDS);
            complete &= clientsStopped && workersStopped; if (clientsStopped && workersStopped) EXECUTOR_PAIRS_TERMINATED.incrementAndGet();
            long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(3);
            for (var thread : state.tomcatThreads) { long millis = Math.max(1, TimeUnit.NANOSECONDS.toMillis(deadline - System.nanoTime())); thread.join(millis); if (thread.isAlive()) complete = false; else JOINED_THREADS.incrementAndGet(); }
            restoreCatalina();
            complete &= catalinaBefore.entrySet().stream().allMatch(entry->Objects.equals(System.getProperty(entry.getKey()),entry.getValue()));
            logs.close(); complete &= logs.evaluateOperation(privacy.registry).state() == PrivacyCanaries.State.CLEAN;
            boolean contextClosed = !context.isActive() && !QaBoundary.registeredContext(context); if (contextClosed) CONTEXTS_CLOSED.incrementAndGet();
            complete &= contextClosed && state.sockets.isEmpty();
            PerimeterTemporaryFiles.remove(state.base);
            if (!Files.exists(state.base)) TEMP_REMOVED.incrementAndGet(); else complete = false;
            closed = true; allClosed &= complete; CLOSED.incrementAndGet();
        }
        if (!complete) throw new Failure(Code.WIRE_CLOSURE);
    }
    public static Map<String, Object> stats() {
        return Map.ofEntries(Map.entry("layer", "TCP_TOMCAT_MOCK_BUSINESS"), Map.entry("attempts", ATTEMPTS.get()), Map.entry("started", STARTED.get()), Map.entry("closed", CLOSED.get()),
                Map.entry("connections", CONNECTIONS.get()), Map.entry("allClosed", allClosed && ATTEMPTS.get() == CLOSED.get()), Map.entry("settingsObserved", settingsObserved), Map.entry("orderObserved", orderObserved), Map.entry("ioAbsent", ioAbsent),
                Map.entry("logWarnings", LOG_WARNINGS.get()), Map.entry("expectedBootstrapWarnings", EXPECTED_BOOTSTRAP_WARNINGS.get()), Map.entry("logErrors", LOG_ERRORS.get()), Map.entry("maxPost", maxPost), Map.entry("maxParts", maxParts), Map.entry("maxPartHeader", maxPartHeader), Map.entry("maxParameters", maxParameters), Map.entry("maxSwallow", maxSwallow), Map.entry("continueTiming", continueTiming),
                Map.entry("listenersClosed", LISTENERS_CLOSED.get()), Map.entry("executorPairsTerminated", EXECUTOR_PAIRS_TERMINATED.get()), Map.entry("contextsClosed", CONTEXTS_CLOSED.get()), Map.entry("joinedThreads", JOINED_THREADS.get()), Map.entry("tempRemoved", TEMP_REMOVED.get()));
    }
    public static Map<String, Integer> diagnostic() { return Map.of("stage", stage, "failureStage", failureStage, "expectedStatus", expectedStatus, "observedStatus", observedStatus, "category", failureCategory, "line", failureLine); }
}
