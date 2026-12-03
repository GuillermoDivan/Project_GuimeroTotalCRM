package com.Guimero.GestionTotal.Controllers;

import com.Guimero.GestionTotal.PaginationConfig;
import com.Guimero.GestionTotal.PrivacyCanaries;
import com.Guimero.GestionTotal.PrivacyCase;
import com.Guimero.GestionTotal.SecurityConfig;
import com.Guimero.GestionTotal.Dtos.Auth.AuthTokenResponseDTO;
import com.Guimero.GestionTotal.Dtos.Contact.ContactResponseDTO;
import com.Guimero.GestionTotal.Dtos.PageResponseDTO;
import com.Guimero.GestionTotal.Exceptions.GlobalExceptionHandler;
import com.Guimero.GestionTotal.Repositories.UserRepository;
import com.Guimero.GestionTotal.Security.DatabaseUserDetailsService;
import com.Guimero.GestionTotal.Security.JwtService;
import com.Guimero.GestionTotal.Security.HttpPerimeter.HttpPerimeterFilter;
import com.Guimero.GestionTotal.Security.HttpPerimeter.HttpPerimeterHeaders;
import com.Guimero.GestionTotal.Security.HttpPerimeter.HttpPerimeterPaths;
import com.Guimero.GestionTotal.Security.HttpPerimeter.ReplayParserSettings;
import com.Guimero.GestionTotal.Security.RateLimiting.AuthenticatedRateLimitFilter;
import com.Guimero.GestionTotal.Security.RateLimiting.RateLimitExceededException;
import com.Guimero.GestionTotal.Security.RateLimiting.RateLimitFilter;
import com.Guimero.GestionTotal.Security.RateLimiting.RateLimitProperties;
import com.Guimero.GestionTotal.Security.RateLimiting.RateLimitRouteResolver;
import com.Guimero.GestionTotal.Security.RateLimiting.RateLimitService;
import com.Guimero.GestionTotal.Services.AuthService;
import com.Guimero.GestionTotal.Services.EmailVerificationService;
import com.Guimero.GestionTotal.Services.Interfaces.IClientService;
import com.Guimero.GestionTotal.Services.Interfaces.IContactService;
import com.Guimero.GestionTotal.Services.Interfaces.IUserService;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.persistence.EntityManagerFactory;
import jakarta.persistence.EntityNotFoundException;
import jakarta.servlet.Filter;
import jakarta.servlet.MultipartConfigElement;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Collection;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicInteger;
import javax.sql.DataSource;
import org.apache.catalina.connector.Connector;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestComponent;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.boot.web.servlet.filter.OrderedFormContentFilter;
import org.springframework.boot.web.servlet.server.ServletWebServerFactory;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.Lifecycle;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.support.PropertySourcesPlaceholderConfigurer;
import org.springframework.data.web.config.EnableSpringDataWebSupport;
import org.springframework.http.HttpMethod;
import org.springframework.http.ResponseEntity;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.scheduling.TaskScheduler;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.security.oauth2.jwt.BadJwtException;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.server.resource.web.authentication.BearerTokenAuthenticationFilter;
import org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers;
import org.springframework.security.web.FilterChainProxy;
import org.springframework.security.web.access.intercept.AuthorizationFilter;
import org.springframework.security.web.header.HeaderWriterFilter;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.context.junit.jupiter.SpringExtension;
import org.springframework.test.context.web.WebAppConfiguration;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestMethod;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.context.WebApplicationContext;
import org.springframework.web.cors.DefaultCorsProcessor;
import org.springframework.web.filter.CorsFilter;
import org.springframework.web.method.HandlerMethod;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;

import static org.mockito.Mockito.any;
import static org.mockito.Mockito.anyInt;
import static org.mockito.Mockito.anyString;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mockingDetails;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.reset;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.options;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;

/** MVC/security component with mock I/O. Docs/metrics/health are AUTHORIZATION SEAMS, not endpoint-presence evidence. */
@ExtendWith(SpringExtension.class)
@WebAppConfiguration
@ContextConfiguration(classes = HttpPerimeterMockMvcTest.ClosedSlice.class)
@TestPropertySource(locations = "classpath:/application.properties", properties = {
        "security.cors.allowed-origin=http://configured.example.invalid:4300", "server.forward-headers-strategy=none"})
public class HttpPerimeterMockMvcTest {
    @TestConfiguration(proxyBeanMethods = false)
    @EnableWebMvc
    @EnableWebSecurity
    @EnableSpringDataWebSupport
    @Import({SecurityConfig.class, PaginationConfig.class, RateLimitProperties.class, RateLimitRouteResolver.class, GlobalExceptionHandler.class,
            AuthController.class, UserController.class, ClientController.class, ContactController.class, MappingSeams.class})
    static class ClosedSlice {
        @Bean ObjectMapper objectMapper() { return new ObjectMapper(); }
        @Bean static PropertySourcesPlaceholderConfigurer placeholders() { return new PropertySourcesPlaceholderConfigurer(); }
    }
    private static final String ORIGIN = "http://configured.example.invalid:4300";
    private static final UUID ID = UUID.fromString("11111111-1111-1111-1111-111111111111");
    private static final AtomicInteger PERFORMED = new AtomicInteger();
    private static final AtomicInteger POLICY_PERFORMED = new AtomicInteger();
    private static int policyFailureOrdinal, policyExpectedStatus, policyObservedStatus;
    private static int policyFailureCategory, policyFailureLine;
    private static int policyReplayMask;
    private static ConfigurableApplicationContext observed;
    private static List<Lifecycle> schedulers = List.of();
    private static boolean ioAbsent;
    private static String point = "SETUP";
    private static void require(boolean value) { if (!value) throw new AssertionError("PERIMETER_" + point); }
    MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired ConfigurableApplicationContext context;
    @Autowired FilterChainProxy security;
    @Autowired FilterRegistrationBean<HttpPerimeterFilter> httpPerimeterRegistration;
    @Autowired CorsFilter corsFilter;
    @MockitoBean AuthService auth;
    @MockitoBean EmailVerificationService verification;
    @MockitoBean IUserService users;
    @MockitoBean IClientService clients;
    @MockitoBean IContactService contacts;
    @MockitoBean JwtService jwt;
    @MockitoBean JwtDecoder decoder;
    @MockitoBean DatabaseUserDetailsService details;
    @MockitoBean UserRepository userRepository;
    @MockitoBean RateLimitService limiter;
    private PrivacyCase c;
    @TestComponent
    @RestController
    public static class MappingSeams {
        static final AtomicInteger calls = new AtomicInteger();
        static Map<String, String[]> expectedParameters = Map.of();
        @RequestMapping(value = {"/swagger-ui/index.html", "/swagger-ui.html", "/v3/api-docs", "/v3/api-docs/fixture", "/actuator/metrics", "/actuator/metrics/fixture", "/actuator/health"},
                method = {RequestMethod.GET, RequestMethod.OPTIONS})
        public ResponseEntity<Void> seam() {
            calls.incrementAndGet(); return ResponseEntity.noContent().header("X-CRM-Test-Layer", "MOCKMVC_AUTHORIZATION_SEAM").build();
        }
        @RequestMapping(value = "/api/auth/login/replay", method = {RequestMethod.POST, RequestMethod.PUT, RequestMethod.PATCH, RequestMethod.DELETE})
        public ResponseEntity<Void> replay(HttpServletRequest request) throws Exception {
            policyReplayMask = 0;
            var same = request.getParameterValues("same");
            if (same != null) for (var value : same) {
                if ("query".equals(value)) policyReplayMask |= 1;
                if ("body".equals(value)) policyReplayMask |= 2;
                if ("second".equals(value)) policyReplayMask |= 4;
            }
            if ("é".equals(request.getParameter("encoded"))) policyReplayMask |= 8;
            for (var entry : expectedParameters.entrySet()) require(Arrays.equals(entry.getValue(), request.getParameterValues(entry.getKey())));
            require(request.getParameterMap().size() == expectedParameters.size());
            if (Objects.toString(request.getContentType(), "").startsWith("multipart/")) {
                require(request.getParts().size() == 2 && request.getPart("file").getSize() == 5);
            }
            return ResponseEntity.noContent().header("X-CRM-Test-Layer", "SERVLET_REPLAY_SEAM").build();
        }
    }
    @BeforeEach void setup() {
        point = "SETUP";
        c = new PrivacyCase();
        mvc = MockMvcBuilders.webAppContextSetup((WebApplicationContext) context)
                .addFilters(httpPerimeterRegistration.getFilter(), new OrderedFormContentFilter())
                .apply(SecurityMockMvcConfigurers.springSecurity()).build();
        require("classpath:/application.properties".equals(System.getProperty("spring.config.location")));
        observed = context; MappingSeams.calls.set(0);
        require(context.getBeansOfType(DataSource.class).isEmpty() && context.getBeansOfType(EntityManagerFactory.class).isEmpty()
                && context.getBeansOfType(JavaMailSender.class).isEmpty()
                && context.getBeansOfType(ServletWebServerFactory.class).isEmpty());
        ioAbsent = true;
        schedulers = context.getBeansOfType(TaskScheduler.class).values().stream()
                .map(value -> { require(value instanceof Lifecycle); return (Lifecycle) value; }).toList();
        for (Object mock : List.of(auth, verification, users, clients, contacts, jwt, decoder, details, userRepository, limiter)) require(mockingDetails(mock).isMock());
        when(limiter.modeFor("application")).thenReturn(RateLimitProperties.Mode.ENFORCE);
        when(limiter.enter(RateLimitProperties.Mode.ENFORCE)).thenReturn(true);
        // Mocks are pre-existing Spring beans, not a token-bucket substitute presented as real limiter evidence.
        point = "CHAIN";
        for (String path : List.of("/api/users", "/api/contact-message", "/swagger-ui/index.html", "/actuator/metrics", "/actuator/health")) {
            var chain = security.getFilters(path);
            int headers = position(chain, HeaderWriterFilter.class), cors = position(chain, CorsFilter.class), pre = position(chain, RateLimitFilter.class);
            int bearer = position(chain, BearerTokenAuthenticationFilter.class), post = position(chain, AuthenticatedRateLimitFilter.class), authorization = position(chain, AuthorizationFilter.class);
            require(headers < cors && cors < pre && pre < bearer && bearer < post && post < authorization);
            require(chain.get(cors) == corsFilter && httpPerimeterRegistration.getFilter().corsFilter() == corsFilter);
        }
    }
    private int position(List<Filter> chain, Class<?> type) {
        require(chain.stream().filter(type::isInstance).count() == 1);
        for (int i = 0; i < chain.size(); i++) if (type.isInstance(chain.get(i))) return i;
        throw new AssertionError("PERIMETER_CHAIN_MISSING");
    }
    @AfterEach void cleanup() { MappingSeams.expectedParameters = Map.of(); if (c != null) c.close(); }
    public static Map<String, Object> stats() {
        return Map.of("performed", PERFORMED.get(), "ceiling", 35, "contextsClosed", observed != null && !observed.isActive(),
                "schedulersStopped", schedulers.stream().noneMatch(Lifecycle::isRunning), "schedulerCount", schedulers.size(), "ioBeansAbsent", ioAbsent,
                "layer", "MOCKMVC_SECURITY_COMPONENT_WITH_AUTHORIZATION_SEAMS");
    }
    public static Map<String, Object> policyStats() {
        var result = new HashMap<>(stats()); result.put("performed", POLICY_PERFORMED.get()); result.put("ceiling", 80);
        result.put("layer", "MOCKMVC_POLICY_COMPONENT_WITH_REPLAY_SEAMS"); return result;
    }
    public static Map<String, Integer> policyDiagnostic() {
        return Map.of("ordinal", policyFailureOrdinal, "expectedStatus", policyExpectedStatus, "observedStatus", policyObservedStatus, "category", policyFailureCategory, "line", policyFailureLine, "replayMask", policyReplayMask);
    }
    private MvcResult policy(MockHttpServletRequestBuilder request, int status) throws Exception {
        require(POLICY_PERFORMED.incrementAndGet() <= 80);
        var result = mvc.perform(request.with(value -> { value.setServerName("api-fixture.invalid"); value.setServerPort(8080); parserSettings(value); return value; })).andReturn();
        if (result.getResponse().getStatus() != status) {
            policyFailureOrdinal = POLICY_PERFORMED.get(); policyExpectedStatus = status; policyObservedStatus = result.getResponse().getStatus();
            Throwable failure = result.getResolvedException();
            for (int depth = 0; failure != null && depth < 8; depth++, failure = failure.getCause()) {
                if (failure instanceof AssertionError) policyFailureCategory = 1;
                else if (failure instanceof IllegalStateException) policyFailureCategory = 2;
                else if (failure instanceof NullPointerException) policyFailureCategory = 3;
                else if (failure instanceof ServletException) policyFailureCategory = 4;
                else policyFailureCategory = 5;
                for (var frame : failure.getStackTrace()) if (frame.getClassName().startsWith("com.Guimero.GestionTotal.") && !frame.getMethodName().equals("require")) { policyFailureLine = Math.max(0, frame.getLineNumber()); break; }
            }
        }
        point = "STATUS"; require(result.getResponse().getStatus() == status); headers(result, false); return result;
    }
    private void noAdmissionCollaborators() { verifyNoInteractions(limiter, auth, verification, users, clients, contacts, jwt, decoder, details, userRepository); }
    @Test void b04AllApiBodyTypesAndAliasesShareTheBudget() throws Exception {
        var paths = List.of("/api/auth/register", "/api/auth/login", "/api/auth/login/", "/api/auth/refresh", "/api/auth/logout", "/api/auth/verify-email", "/api/auth/resend-verification",
                "/api/users", "/api/companies", "/api/clients", "/api/tasks", "/api/contact-message", "/api/users/fixture", "/api/companies/fixture", "/api/clients/fixture", "/api/tasks/fixture", "/api/unknown");
        var types = Arrays.asList(null, "application/json", "application/problem+json", "application/x-www-form-urlencoded", "multipart/form-data; boundary=fixture", "application/octet-stream", "text/plain");
        var payload = (c.body + "x".repeat(262144)).getBytes(StandardCharsets.UTF_8);
        for (int i = 0; i < paths.size(); i++) {
            var request = request(i < 12 ? HttpMethod.POST : HttpMethod.PUT, paths.get(i)).content(payload);
            if (types.get(i % types.size()) != null) request.contentType(types.get(i % types.size()));
            policy(role(request, i % 3 == 0 ? null : i % 3 == 1 ? "USER" : "ADMIN"), 413);
        }
        for (String method : List.of("GET", "DELETE", "PATCH", "HEAD")) policy(request(HttpMethod.valueOf(method), "/api/unknown").content(payload), 413);
        noAdmissionCollaborators();
    }
    @Test void b05CorsAndAdmissionPrecedenceIsExplicit() throws Exception {
        var processed = new AtomicInteger(); var processor = new DefaultCorsProcessor();
        corsFilter.setCorsProcessor((configuration, request, response) -> { processed.incrementAndGet(); return processor.processRequest(configuration, request, response); });
        try {
            var payload = new byte[262145];
            rejectedCors(policy(post("/api/contact-message").content(payload).header("Origin", "http://foreign.example.invalid"), 403));
            rejectedCors(policy(origin(options("/api/users")).content(payload).header("Access-Control-Request-Method", "TRACE"), 403));
            policy(origin(options("/api/users")).content(payload).header("Access-Control-Request-Method", "GET"), 200);
            var accepted = policy(origin(post("/api/contact-message")).content(payload), 413); cors(accepted);
            policy(post("/api/contact-message").header("Origin", "http://api-fixture.invalid:8080").content(payload), 413);
            require(processed.get() == 5); noAdmissionCollaborators();
            for (String role : Arrays.asList(null, "USER", "ADMIN")) policy(role(options("/actuator/metrics").content(payload), role), role == null ? 401 : role.equals("USER") ? 403 : 204);
            require(processed.get() == 8); noAdmissionCollaborators();
        } finally { corsFilter.setCorsProcessor(new DefaultCorsProcessor()); }
    }
    @Test void b06OversizeStopsBeforeRateAuthenticationAndBusiness() throws Exception {
        doThrow(new RateLimitExceededException(7)).when(limiter).checkGlobal("application-global");
        c.registry.register(PrivacyCanaries.Kind.ACCESS, "fixture-invalid-token");
        policy(origin(post("/api/contact-message")).header("Authorization", "Bearer fixture-invalid-token").content(new byte[262145]), 413); noAdmissionCollaborators();
        var limited = policy(origin(body(post("/api/contact-message"), contact())), 429); retry(limited, 7); finalizePre();
        reset(limiter); when(limiter.modeFor("application")).thenReturn(RateLimitProperties.Mode.ENFORCE); when(limiter.enter(RateLimitProperties.Mode.ENFORCE)).thenReturn(true);
        when(contacts.create(any())).thenReturn(new ContactResponseDTO(ID, "Fixture", c.email, null, "Consulta", c.body, null));
        policy(origin(body(post("/api/contact-message"), contact())), 201); verify(contacts).create(any());
        when(decoder.decode("fixture-invalid-token")).thenThrow(new BadJwtException("Invalid fixture"));
        policy(get("/api/users").header("Authorization", "Bearer fixture-invalid-token"), 401); verify(decoder).decode("fixture-invalid-token");
    }
    @Test void b08RealFormFilterCannotReadBeyondBudgetBeforeSecurity() throws Exception {
        for (String method : List.of("POST", "PUT", "PATCH", "DELETE")) {
            policy(request(HttpMethod.valueOf(method), "/api/auth/login/replay").contentType("application/x-www-form-urlencoded").content(new byte[262145]), 413);
        }
        policy(post("/api/auth/login/replay").contentType("multipart/form-data; boundary=fixture").content(new byte[262145]), 413); noAdmissionCollaborators();
        MappingSeams.expectedParameters = Map.of("same", new String[]{"query", "body", "second"}, "encoded", new String[]{"é"});
        for (String method : List.of("POST", "PUT", "PATCH", "DELETE")) {
            var r = policy(role(request(HttpMethod.valueOf(method), "/api/auth/login/replay?same=query").contentType("application/x-www-form-urlencoded").characterEncoding("UTF-8").content("same=body&same=second&encoded=%C3%A9")
                    .with(value -> {
                        // Builder parses form eagerly. A drained native Tomcat request exposes query only.
                        require(Arrays.equals(value.getParameterValues("same"), new String[]{"query", "body", "second"}));
                        require("é".equals(value.getParameter("encoded")));
                        value.removeAllParameters(); value.addParameter("same", "query"); return value;
                    }), "USER"), 204);
            require("SERVLET_REPLAY_SEAM".equals(r.getResponse().getHeader("X-CRM-Test-Layer")));
        }
        MappingSeams.expectedParameters = Map.of("field", new String[]{"value"});
        var multipart = "--fixture\r\nContent-Disposition: form-data; name=\"field\"\r\n\r\nvalue\r\n--fixture\r\nContent-Disposition: form-data; name=\"file\"; filename=\"fixture.txt\"\r\n\r\nbytes\r\n--fixture--\r\n";
        var r = policy(post("/api/auth/login/replay").contentType("multipart/form-data; boundary=fixture").content(multipart), 204);
        require("SERVLET_REPLAY_SEAM".equals(r.getResponse().getHeader("X-CRM-Test-Layer")));
    }
    @Test void b16BackendHeadersExcludeDocsHtmlAndOpenApiFromCsp() throws Exception {
        for (String path : List.of("/swagger-ui/index.html", "/swagger-ui.html", "/v3/api-docs", "/actuator/metrics", "/actuator/health")) policy(role(get(path), "ADMIN"), 204);
        for (String context : List.of("", "/api")) {
            policy(get(context + "/swagger-ui/index.html").contextPath(context).servletPath("/swagger-ui/index.html").content(new byte[262145]), 204);
            policy(post(context + "/api/contact-message").contextPath(context).servletPath("/api/contact-message").content(new byte[262145]), 413);
        }
        noBusiness();
    }
    private MvcResult perform(MockHttpServletRequestBuilder request, int status) throws Exception {
        require(PERFORMED.incrementAndGet() <= 35);
        var result = mvc.perform(request.with(value -> { value.setServerName("api-fixture.invalid"); value.setServerPort(8080); parserSettings(value); return value; })).andReturn();
        point = "STATUS"; require(result.getResponse().getStatus() == status); headers(result, false); return result;
    }
    private MockHttpServletRequestBuilder origin(MockHttpServletRequestBuilder request) { return request.header("Origin", ORIGIN); }
    private MockHttpServletRequestBuilder role(MockHttpServletRequestBuilder request, String role) { return role == null ? request : request.with(user(c.username).roles(role)); }
    private Set<String> tokens(Collection<String> values) {
        var result = new HashSet<String>(); for (String value : values) for (String token : value.split(",")) result.add(token.trim().toLowerCase(Locale.ROOT)); return result;
    }
    private void headers(MvcResult result, boolean secure) {
        point = "HEADERS";
        var response = result.getResponse();
        require("nosniff".equals(response.getHeader("X-Content-Type-Options")) && "DENY".equals(response.getHeader("X-Frame-Options")) && "0".equals(response.getHeader("X-XSS-Protection")));
        require("no-cache, no-store, max-age=0, must-revalidate".equals(response.getHeader("Cache-Control")) && "no-cache".equals(response.getHeader("Pragma")) && "0".equals(response.getHeader("Expires")));
        require(HttpPerimeterPaths.isApi(result.getRequest()) ? HttpPerimeterHeaders.API_CSP.equals(response.getHeader("Content-Security-Policy")) : response.getHeader("Content-Security-Policy") == null);
        require("no-referrer".equals(response.getHeader("Referrer-Policy")) && response.getHeader("Content-Security-Policy-Report-Only") == null);
        if (!secure) require(response.getHeader("Strict-Transport-Security") == null);
        else require("max-age=31536000;includeSubDomains".equals(Objects.toString(response.getHeader("Strict-Transport-Security"), "").replace(" ", "")));
    }
    private void cors(MvcResult result) {
        point = "CORS";
        require(ORIGIN.equals(result.getResponse().getHeader("Access-Control-Allow-Origin")) && result.getResponse().getHeader("Access-Control-Allow-Credentials") == null);
        require(tokens(result.getResponse().getHeaders("Access-Control-Expose-Headers")).equals(Set.of("retry-after")));
        require(tokens(result.getResponse().getHeaders("Vary")).containsAll(Set.of("origin", "access-control-request-method", "access-control-request-headers")));
    }
    private void handler(MvcResult result, Class<?> type) { point = "HANDLER"; require(result.getHandler() instanceof HandlerMethod && type.isAssignableFrom(((HandlerMethod) result.getHandler()).getBeanType())); }
    private void noBusiness() { verifyNoInteractions(auth, verification, users, clients, contacts, decoder, userRepository); }
    private void error(MvcResult result, int status, String code) throws Exception {
        point = "ERROR_BODY";
        var body = json.readTree(result.getResponse().getContentAsString()); require(body.size() == 4 && body.path("status").asInt() == status && code.equals(body.path("code").asText())); c.diagnostic(body);
    }
    private void rejectedCors(MvcResult result) throws Exception {
        require(result.getResponse().getHeader("Access-Control-Allow-Origin") == null && "Invalid CORS request".equals(result.getResponse().getContentAsString()));
        noBusiness(); verifyNoInteractions(limiter); require(MappingSeams.calls.get() == 0);
    }
    private Map<String, Object> contact() { return Map.of("name", "Fixture", "email", c.email, "subject", "Consulta", "message", c.body); }
    private MockHttpServletRequestBuilder body(MockHttpServletRequestBuilder request, Object value) throws Exception { return request.contentType("application/json").content(json.writeValueAsBytes(value)); }
    private void finalizePre() { verify(limiter).leave(); verify(limiter).completed(anyString(), anyInt()); }
    private void seam(String path, String role, int status, boolean options) throws Exception {
        int previous = MappingSeams.calls.get(); var result = perform(role(origin(options ? options(path) : get(path)), role), status); cors(result);
        if (status == 204) { handler(result, MappingSeams.class); require("MOCKMVC_AUTHORIZATION_SEAM".equals(result.getResponse().getHeader("X-CRM-Test-Layer")) && MappingSeams.calls.get() == previous + 1); }
        else { require(MappingSeams.calls.get() == previous && result.getResponse().getHeader("X-CRM-Test-Layer") == null); error(result, status, status == 401 ? "AUTHENTICATION_FAILED" : "ACCESS_DENIED"); }
    }
    @Test void p05PreflightAllowed() throws Exception {
        var r = perform(origin(options("/api/users")).header("Access-Control-Request-Method", "GET").header("Access-Control-Request-Headers", "Authorization,Content-Type,X-Fixture"), 200); cors(r);
        require(tokens(r.getResponse().getHeaders("Access-Control-Allow-Methods")).equals(Set.of("get", "post", "put", "patch", "delete", "options")));
        require(tokens(r.getResponse().getHeaders("Access-Control-Allow-Headers")).equals(Set.of("authorization", "content-type", "x-fixture"))); noBusiness(); verifyNoInteractions(limiter);
    }
    @Test void p06PreflightForeignOrigin() throws Exception { rejectedCors(perform(options("/api/users").header("Origin", "http://foreign.example.invalid").header("Access-Control-Request-Method", "GET"), 403)); }
    @Test void p07PreflightDeniedMethod() throws Exception { rejectedCors(perform(origin(options("/api/users")).header("Access-Control-Request-Method", "TRACE"), 403)); }
    @Test void p08OrdinaryOptions() throws Exception { var r = perform(options("/api/users"), 200); require(tokens(r.getResponse().getHeaders("Allow")).contains("options")); noBusiness(); verifyNoInteractions(limiter); }
    @Test void p09PublicCreation() throws Exception {
        when(contacts.create(any())).thenReturn(new ContactResponseDTO(ID, "Fixture", c.email, null, "Consulta", c.body, null));
        var r = perform(origin(body(post("/api/contact-message"), contact())), 201); cors(r); handler(r, ContactController.class); verify(contacts).create(any());
    }
    @Test void p10ValidationError() throws Exception { var r = perform(origin(body(post("/api/contact-message"), Map.of("name", "", "email", "bad", "subject", "", "message", ""))), 400); cors(r); error(r, 400, "VALIDATION_ERROR"); noBusiness(); }
    @Test void p11AnonymousDenied() throws Exception { var r = perform(origin(get("/api/users")), 401); cors(r); error(r, 401, "AUTHENTICATION_FAILED"); noBusiness(); }
    @Test void p12MethodDenied() throws Exception { var r = perform(role(origin(get("/api/users/search").param("query", "fixture")), "USER"), 403); cors(r); error(r, 403, "ACCESS_DENIED"); noBusiness(); }
    @Test void p13DomainNotFound() throws Exception {
        when(clients.getById(ID)).thenThrow(new EntityNotFoundException("Cliente no encontrado"));
        var r = perform(role(origin(get("/api/clients/" + ID)), "USER"), 404); cors(r); error(r, 404, "RESOURCE_NOT_FOUND"); handler(r, ClientController.class); verify(clients).getById(ID);
    }
    private void retry(MvcResult r, int seconds) throws Exception { cors(r); error(r, 429, "RATE_LIMIT_EXCEEDED"); require(Integer.toString(seconds).equals(r.getResponse().getHeader("Retry-After"))); }
    @Test void p14EarlyRateLimit() throws Exception {
        c.registry.register(PrivacyCanaries.Kind.ACCESS, "fixture-invalid-token");
        doThrow(new RateLimitExceededException(7)).when(limiter).checkGlobal("application-global");
        var r = perform(origin(get("/api/users")).header("Authorization", "Bearer fixture-invalid-token"), 429); retry(r, 7);
        verify(limiter).checkGlobal("application-global"); verify(limiter, never()).checkUser(anyString(), anyString()); noBusiness(); finalizePre();
    }
    @Test void p15AuthenticatedRateLimit() throws Exception {
        doThrow(new RateLimitExceededException(5)).when(limiter).checkUser("authenticated-search-user", c.username);
        var r = perform(role(origin(get("/api/users")), "USER"), 429); retry(r, 5);
        verify(limiter).checkGlobal("application-global"); verify(limiter).checkUser("authenticated-search-user", c.username); noBusiness(); finalizePre();
    }
    @Test void p16AdviceRateLimit() throws Exception {
        when(contacts.create(any())).thenThrow(new RateLimitExceededException(3));
        var r = perform(origin(body(post("/api/contact-message"), contact())), 429); retry(r, 3); handler(r, ContactController.class);
        verify(contacts).create(any()); verify(limiter).checkGlobal("application-global"); verify(limiter, never()).checkUser(anyString(), anyString()); finalizePre();
    }
    @Test void p17SimpleForeignOrigin() throws Exception { rejectedCors(perform(get("/api/users").header("Origin", "http://foreign.example.invalid"), 403)); }
    @Test void p18PublicDocsSeams() throws Exception { for (String path : List.of("/swagger-ui/index.html", "/swagger-ui.html", "/v3/api-docs", "/v3/api-docs/fixture")) seam(path, null, 204, false); noBusiness(); }
    @Test void p19MetricsSeams() throws Exception { for (String path : List.of("/actuator/metrics", "/actuator/metrics/fixture")) { seam(path, null, 401, false); seam(path, "USER", 403, false); seam(path, "ADMIN", 204, false); } noBusiness(); }
    @Test void p20HealthSeam() throws Exception { seam("/actuator/health", null, 401, false); seam("/actuator/health", "USER", 204, false); seam("/actuator/health", "ADMIN", 204, false); noBusiness(); }
    @Test void p21UsersRoles() throws Exception {
        when(users.getAll(any())).thenReturn(new PageResponseDTO<>(List.of(), 0, 10, 0, 0));
        for (String role : List.of("USER", "ADMIN")) { var r = perform(role(origin(get("/api/users")), role), 200); cors(r); handler(r, UserController.class); }
        verify(users, times(2)).getAll(any());
    }
    @Test void p22InvalidBearerVsAuthResolver() throws Exception {
        c.registry.register(PrivacyCanaries.Kind.ACCESS, "fixture-access"); c.registry.register(PrivacyCanaries.Kind.REFRESH, "fixture-refresh");
        c.registry.register(PrivacyCanaries.Kind.ACCESS, "fixture-invalid-token");
        String token = "fixture-invalid-token"; when(decoder.decode(token)).thenThrow(new BadJwtException("Invalid fixture"));
        var denied = perform(origin(get("/swagger-ui/index.html")).header("Authorization", "Bearer " + token), 401); cors(denied); error(denied, 401, "AUTHENTICATION_FAILED"); verify(decoder).decode(token); require(MappingSeams.calls.get() == 0);
        when(auth.login(any())).thenReturn(new AuthTokenResponseDTO("fixture-access", "fixture-refresh", "USER"));
        var allowed = perform(origin(body(post("/api/auth/login"), Map.of("email", c.email, "password", c.password))).header("Authorization", "Bearer " + token), 200);
        cors(allowed); handler(allowed, AuthController.class); verify(auth).login(any()); verify(decoder, times(1)).decode(token);
    }
    @Test void p23MetricsOptionsPrecedence() throws Exception { seam("/actuator/metrics", null, 401, true); seam("/actuator/metrics", "USER", 403, true); seam("/actuator/metrics", "ADMIN", 204, true); noBusiness(); }
    @Test void p24SecureHeaderFlag() throws Exception {
        when(users.getAll(any())).thenReturn(new PageResponseDTO<>(List.of(), 0, 10, 0, 0));
        for (boolean secure : List.of(false, true)) {
            require(PERFORMED.incrementAndGet() <= 35);
            var r = mvc.perform(role(origin(get("/api/users").secure(secure)), "USER").with(value -> { value.setServerName("api-fixture.invalid"); value.setServerPort(8080); parserSettings(value); return value; })).andReturn();
            point = "STATUS"; require(r.getResponse().getStatus() == 200); headers(r, secure); cors(r); handler(r, UserController.class);
        }
        verify(users, times(2)).getAll(any());
    }
    private static void parserSettings(HttpServletRequest request) {
        ReplayParserSettings.from(new Connector(), new MultipartConfigElement("", 1048576, 10485760, 0)).attach(request);
    }
}
