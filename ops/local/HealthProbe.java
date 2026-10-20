import com.sun.tools.attach.VirtualMachine;
import javax.management.ObjectName;
import javax.management.openmbean.CompositeData;
import javax.management.remote.JMXConnectorFactory;
import javax.management.remote.JMXServiceURL;
import java.net.*;
import java.net.http.*;
import java.time.Duration;
import java.util.Map;

/** Fixed local-image probes. No HTTP credential/JWT, response dump or discovered host PID. */
public final class HealthProbe {
    public static void main(String[] args) {
        boolean ready=false;
        try {
            if(args.length!=1 || Runtime.version().feature()!=21)throw new IllegalArgumentException();
            if(args[0].equals("mail")) {
                try(var client=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).proxy(ProxySelector.of(null)).build()) {
                    var response=client.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:8025/health")).timeout(Duration.ofSeconds(3)).GET().build(),HttpResponse.BodyHandlers.ofString());
                    ready=response.statusCode()==200 && response.body().equals("UP");
                }
            } else if(args[0].equals("api")) {
                // Image ENTRYPOINT execs the own application as PID1 in its own PID namespace.
                // Network sharing with MySQL does not share PIDs or /tmp. Never attaches a host PID.
                var vm=VirtualMachine.attach("1");String address;
                try {
                    if(!"/opt/crm/app.jar".equals(vm.getSystemProperties().getProperty("sun.java.command")))throw new IllegalStateException();
                    address=vm.getAgentProperties().getProperty("com.sun.management.jmxremote.localConnectorAddress");
                    if(address==null)address=vm.startLocalManagementAgent();
                } finally {vm.detach();}
                try(var connector=JMXConnectorFactory.connect(new JMXServiceURL(address))) {
                    var connection=connector.getMBeanServerConnection();
                    Object health=connection.invoke(new ObjectName("org.springframework.boot:type=Endpoint,name=Health"),"health",new Object[0],new String[0]);
                    Object status=health instanceof Map<?,?> map?map.get("status"):health instanceof CompositeData data?data.get("status"):null;
                    ready="UP".equals(status);
                }
                // JMX/DB health alone can precede a serving servlet listener. This internal
                // protected HTTP proof complements (never substitutes for) Actuator health.
                if(ready)try(var client=HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(2)).proxy(ProxySelector.of(null)).build()){
                    var response=client.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:8080/actuator/health")).timeout(Duration.ofSeconds(3)).GET().build(),HttpResponse.BodyHandlers.discarding());
                    ready=response.statusCode()==401;
                }
            }
        } catch(Exception failure){ready=false;}
        if(!ready)System.err.println("LOCAL_HEALTH_NOT_READY");
        System.exit(ready?0:1);
    }
}
