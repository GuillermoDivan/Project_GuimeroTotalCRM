package com.Guimero.GestionTotal;

import java.util.regex.Pattern;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.testcontainers.DockerClientFactory;
import org.testcontainers.shaded.com.github.dockerjava.core.DefaultDockerClientConfig;

/** Local client compatibility probe, never starts a database or substitutes CLI success for IT evidence. */
public final class QaDockerProbe {
    public static void main(String[] args) {
        QaBoundary.require21();
        System.out.println("CRM_QA_DOCKER clientDefaultApi=" + DefaultDockerClientConfig.createDefaultConfigBuilder().build().getApiVersion().getVersion());
        var logger = (ch.qos.logback.classic.Logger) LoggerFactory.getLogger(Logger.ROOT_LOGGER_NAME);
        logger.setLevel(ch.qos.logback.classic.Level.INFO);
        var appender = new ch.qos.logback.core.AppenderBase<ch.qos.logback.classic.spi.ILoggingEvent>() {
            @Override protected void append(ch.qos.logback.classic.spi.ILoggingEvent event) {
                if (!event.getLoggerName().startsWith("org.testcontainers")) return;
                String message = event.getFormattedMessage();
                var matcher = Pattern.compile("client version ([0-9.]+) is too old.*?Minimum supported API version is ([0-9.]+)", Pattern.CASE_INSENSITIVE).matcher(message);
                if (matcher.find()) System.err.println("CRM_QA_DOCKER_FAILURE clientApi=" + matcher.group(1) + " minimum=" + matcher.group(2));
                var status = Pattern.compile("Status (\\d{3})").matcher(message);
                if (status.find()) System.err.println("CRM_QA_DOCKER_FAILURE status=" + status.group(1));
                for (String known : new String[]{"BadRequestException", "InvalidConfigurationException", "NoSuchFileException", "SocketException", "NpipeSocketClientProviderStrategy", "UnixSocketClientProviderStrategy"}) {
                    if (message.contains(known)) System.err.println("CRM_QA_DOCKER_FAILURE category=" + known);
                }
                if (event.getThrowableProxy() != null) System.err.println("CRM_QA_DOCKER_FAILURE exception=" + event.getThrowableProxy().getClassName());
            }
        };
        appender.setContext(logger.getLoggerContext()); appender.start(); logger.addAppender(appender);
        try {
            var client = DockerClientFactory.instance().client();
            String expected = System.getenv("CRM_QA_DOCKER_ID");
            if (expected != null && !expected.equals(client.infoCmd().exec().getId())) throw new IllegalStateException("Docker-java selected another daemon");
            var version = client.versionCmd().exec();
            System.out.println("CRM_QA_DOCKER serverApi=" + version.getApiVersion() + " java=21");
        } catch (Throwable error) {
            for (Throwable current = error; current != null; current = current.getCause()) {
                String message = current.getMessage() == null ? "" : current.getMessage();
                var matcher = Pattern.compile("client version ([0-9.]+) is too old.*?Minimum supported API version is ([0-9.]+)", Pattern.CASE_INSENSITIVE).matcher(message);
                if (matcher.find()) System.err.println("CRM_QA_DOCKER_FAILURE clientApi=" + matcher.group(1) + " minimum=" + matcher.group(2));
                System.err.println("CRM_QA_DOCKER_FAILURE exception=" + current.getClass().getName());
            }
            System.exit(1);
        }
    }
}
