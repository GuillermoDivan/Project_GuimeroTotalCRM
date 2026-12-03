package com.Guimero.GestionTotal;

import org.testcontainers.shaded.com.github.dockerjava.core.DefaultDockerClientConfig;

import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.github.dockerjava.api.exception.BadRequestException;
import org.testcontainers.containers.ContainerLaunchException;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import static com.Guimero.GestionTotal.PrivacyCase.require;
import static com.Guimero.GestionTotal.PrivacyCase.expect;
import static com.Guimero.GestionTotal.PrivacyRuntimeDiagnostics.Code;
import static com.Guimero.GestionTotal.PrivacyRuntimeDiagnostics.Stage;
import static com.Guimero.GestionTotal.PrivacyRuntimeDiagnostics.Type;
import static com.Guimero.GestionTotal.PrivacyRuntimeDiagnostics.below;
import static com.Guimero.GestionTotal.PrivacyRuntimeDiagnostics.captureCode;
import static com.Guimero.GestionTotal.PrivacyRuntimeDiagnostics.classify;

/** No Docker client, daemon, container, Spring, SQL or SMTP. SDK configuration and fabricated failures only. */
public class PrivacyRuntimeDiagnosticsTest {
    private PrivacyCase c;
    private static Map<String, Object> component = Map.of();
    static Map<String, Object> component() { return component; }
    @BeforeEach void setup() { c = new PrivacyCase(); }
    @AfterEach void cleanup() { if (c != null) c.close(); }
    @Test void t01ApiRejectionClassifiedWithoutRawValues() throws Exception {
        var bad = new BadRequestException("client version 1.32 is too old. Minimum supported API version is 1.40. " + c.password + " " + c.email);
        var observation = classify(Stage.MYSQL_START, new ContainerLaunchException(c.body, bad));
        require(observation.stage() == Stage.MYSQL_START && observation.code() == Code.DOCKER_API_INCOMPATIBLE && observation.type() == Type.DOCKER_BAD_REQUEST);
        c.diagnosticText(new ObjectMapper().writeValueAsString(observation));
    }
    @Test void t02PrimaryStagePreservedAndFailureRethrown() throws Exception {
        var trace = new PrivacyRuntimeDiagnostics(); var original = new ContainerLaunchException(c.body, new BadRequestException(c.password));
        require(expect(ContainerLaunchException.class, () -> trace.step(Stage.MYSQL_START, () -> { throw original; })) == original);
        var first = trace.primary(); require(first.stage() == Stage.MYSQL_START);
        trace.at(Stage.CLEANUP_POOLS); var bytes = new ByteArrayOutputStream(); var output = new PrintStream(bytes, true, StandardCharsets.UTF_8);
        trace.primary(output, "pure-diagnostic", original); trace.secondary(output, "pure-diagnostic", new IOException(c.email));
        trace.captureFailure(output, "pure-diagnostic", Code.CAPTURE_MISSING);
        require(trace.primary().equals(first)); String projection = bytes.toString(StandardCharsets.UTF_8);
        require(projection.contains("stage=MYSQL_START") && projection.contains("role=PRIMARY") && projection.contains("stage=CLEANUP_POOLS") && projection.contains("role=SECONDARY"));
        require(projection.contains("stage=CAPTURE_FINAL code=CAPTURE_MISSING type=OTHER role=SECONDARY"));
        c.diagnosticText(projection);
        var post = new PrivacyRuntimeDiagnostics(); post.step(Stage.MYSQL_START, () -> null);
        require(expect(ContainerLaunchException.class, () -> post.step(Stage.MYSQL_POST_START, () -> { throw original; })) == original);
        require(post.primary().stage() == Stage.MYSQL_POST_START);
    }
    @Test void t03SdkConfigurationOnlyAgainstRecordedMinimum() {
        // Same prepared shaded docker-java-core builder, not DockerClientFactory/client()/Docker availability.
        var defaults = DefaultDockerClientConfig.createDefaultConfigBuilder().build();
        var explicit = DefaultDockerClientConfig.createDefaultConfigBuilder().withApiVersion("1.44").build();
        String observed = defaults.getApiVersion().getVersion();
        String value = observed != null && observed.matches("1\\.[0-9]+") ? observed : "UNKNOWN";
        require("1.44".equals(explicit.getApiVersion().getVersion()));
        component = Map.of("scope", "SDK_CONFIG_ONLY_NOT_HISTORICAL_CAUSE", "defaultApi", value, "recordedMinimum", "1.40",
                "comparison", value.equals("UNKNOWN") ? "INDETERMINATE" : below(value, "1.40") ? "BELOW" : "AT_OR_ABOVE",
                "explicitApiFixture", "1.44", "resourceCalls", 0);
    }
    @Test void t04UnknownAndClassifierFaultNeverAllowSuccess() throws Exception {
        PrivacyDockerReadProbe.controls(); // Pure fabricated classification/endpoint-loader controls, no real client.
        var trace = new PrivacyRuntimeDiagnostics();
        expect(IllegalStateException.class, () -> trace.step(Stage.MYSQL_FACTORY, () -> { throw new IllegalStateException(c.password + c.email); }));
        require(trace.primary().code() == Code.UNCLASSIFIED);
        var hostile = new RuntimeException() { @Override public String getMessage() { throw new IllegalStateException(c.body); } };
        var observation = classify(Stage.MYSQL_FACTORY, hostile);
        require(observation.code() == Code.UNCLASSIFIED && observation.type() == Type.OTHER);
        c.diagnosticText(new ObjectMapper().writeValueAsString(observation));
        require(!below("UNKNOWN", "1.40") && below("1.32", "1.40") && !below("1.44", "1.40"));
        require(captureCode(PrivacyCanaries.State.CLEAN, null) == Code.CAPTURE_MISSING);
        require(captureCode(PrivacyCanaries.State.CLEAN, PrivacyCanaries.State.INCOMPLETE) == Code.CAPTURE_INCOMPLETE);
        require(captureCode(null, PrivacyCanaries.State.LEAK) == Code.CAPTURE_LEAK);
    }
}
