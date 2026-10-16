package com.Guimero.GestionTotal.Controllers;

import com.Guimero.GestionTotal.*;
import com.Guimero.GestionTotal.Dtos.Auth.AuthTokenResponseDTO;
import com.Guimero.GestionTotal.Dtos.Contact.ContactResponseDTO;
import com.Guimero.GestionTotal.Dtos.PageResponseDTO;
import com.Guimero.GestionTotal.Exceptions.*;
import com.Guimero.GestionTotal.Repositories.UserRepository;
import com.Guimero.GestionTotal.Security.*;
import com.Guimero.GestionTotal.Security.RateLimiting.*;
import com.Guimero.GestionTotal.Services.*;
import com.Guimero.GestionTotal.Services.Interfaces.*;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.persistence.EntityNotFoundException;
import org.junit.jupiter.api.*;
import org.springframework.beans.factory.annotation.Autowired;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.test.context.junit.jupiter.SpringExtension;
import org.springframework.test.context.ContextConfiguration;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.web.WebAppConfiguration;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Bean;
import org.springframework.web.servlet.config.annotation.EnableWebMvc;
import org.springframework.security.config.annotation.web.configuration.EnableWebSecurity;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.Lifecycle;
import org.springframework.context.annotation.Import;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.BadJwtException;
import org.springframework.security.web.FilterChainProxy;
import org.springframework.security.web.access.intercept.AuthorizationFilter;
import org.springframework.security.web.header.HeaderWriterFilter;
import org.springframework.security.oauth2.server.resource.web.authentication.BearerTokenAuthenticationFilter;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.*;
import org.springframework.test.web.servlet.request.MockHttpServletRequestBuilder;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.filter.CorsFilter;
import org.springframework.web.method.HandlerMethod;
import java.util.*;
import java.util.concurrent.atomic.AtomicInteger;
import static org.mockito.Mockito.*;
import static org.mockito.ArgumentMatchers.*;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;

/** MVC/security component with mock I/O. Docs/metrics/health are AUTHORIZATION SEAMS, not endpoint-presence evidence. */
@ExtendWith(SpringExtension.class)
@WebAppConfiguration
@ContextConfiguration(classes = HttpPerimeterMockMvcTest.ClosedSlice.class)
@TestPropertySource(locations = "classpath:/application.properties", properties = {
        "security.cors.allowed-origin=http://configured.example.invalid:4300", "server.forward-headers-strategy=none"})
public class HttpPerimeterMockMvcTest {
    @Configuration(proxyBeanMethods = false)
    @EnableWebMvc
    @EnableWebSecurity
    @org.springframework.data.web.config.EnableSpringDataWebSupport
    @Import({SecurityConfig.class, PaginationConfig.class, RateLimitProperties.class, RateLimitRouteResolver.class, GlobalExceptionHandler.class,
            AuthController.class, UserController.class, ClientController.class, ContactController.class, MappingSeams.class})
    static class ClosedSlice {
        @Bean ObjectMapper objectMapper() { return new ObjectMapper(); }
        @Bean static org.springframework.context.support.PropertySourcesPlaceholderConfigurer placeholders() { return new org.springframework.context.support.PropertySourcesPlaceholderConfigurer(); }
    }
    private static final String ORIGIN = "http://configured.example.invalid:4300";
    private static final UUID ID = UUID.fromString("11111111-1111-1111-1111-111111111111");
    private static final AtomicInteger PERFORMED = new AtomicInteger();
    private static ConfigurableApplicationContext observed;
    private static List<Lifecycle> schedulers = List.of();
    private static boolean ioAbsent;
    private static String point = "SETUP";
    private static void require(boolean value) { if (!value) throw new AssertionError("PERIMETER_" + point); }
    MockMvc mvc;
    @Autowired ObjectMapper json;
    @Autowired ConfigurableApplicationContext context;
    @Autowired FilterChainProxy security;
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
    @RestController
    public static class MappingSeams {
        static final AtomicInteger calls = new AtomicInteger();
        @RequestMapping(value = {"/swagger-ui/index.html", "/swagger-ui.html", "/v3/api-docs", "/v3/api-docs/fixture", "/actuator/metrics", "/actuator/metrics/fixture", "/actuator/health"},
                method = {RequestMethod.GET, RequestMethod.OPTIONS})
        public org.springframework.http.ResponseEntity<Void> seam() {
            calls.incrementAndGet(); return org.springframework.http.ResponseEntity.noContent().header("X-CRM-Test-Layer", "MOCKMVC_AUTHORIZATION_SEAM").build();
        }
    }
    @BeforeEach void setup() {
        point = "SETUP";
        c = new PrivacyCase();
        mvc = MockMvcBuilders.webAppContextSetup((org.springframework.web.context.WebApplicationContext) context)
                .apply(org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity()).build();
        require("classpath:/application.properties".equals(System.getProperty("spring.config.location")));
        observed = context; MappingSeams.calls.set(0);
        require(context.getBeansOfType(javax.sql.DataSource.class).isEmpty() && context.getBeansOfType(jakarta.persistence.EntityManagerFactory.class).isEmpty()
                && context.getBeansOfType(org.springframework.mail.javamail.JavaMailSender.class).isEmpty()
                && context.getBeansOfType(org.springframework.boot.web.servlet.server.ServletWebServerFactory.class).isEmpty());
        ioAbsent = true;
        schedulers = context.getBeansOfType(org.springframework.scheduling.TaskScheduler.class).values().stream()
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
        }
    }
    private int position(List<jakarta.servlet.Filter> chain, Class<?> type) {
        require(chain.stream().filter(type::isInstance).count() == 1);
        for (int i = 0; i < chain.size(); i++) if (type.isInstance(chain.get(i))) return i;
        throw new AssertionError("PERIMETER_CHAIN_MISSING");
    }
    @AfterEach void cleanup() { if (c != null) c.close(); }
    public static Map<String, Object> stats() {
        return Map.of("performed", PERFORMED.get(), "ceiling", 35, "contextsClosed", observed != null && !observed.isActive(),
                "schedulersStopped", schedulers.stream().noneMatch(Lifecycle::isRunning), "schedulerCount", schedulers.size(), "ioBeansAbsent", ioAbsent,
                "layer", "MOCKMVC_SECURITY_COMPONENT_WITH_AUTHORIZATION_SEAMS");
    }
    private MvcResult perform(MockHttpServletRequestBuilder request, int status) throws Exception {
        require(PERFORMED.incrementAndGet() <= 35);
        var result = mvc.perform(request.with(value -> { value.setServerName("api-fixture.invalid"); value.setServerPort(8080); return value; })).andReturn();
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
        require(response.getHeader("Content-Security-Policy") == null && response.getHeader("Content-Security-Policy-Report-Only") == null);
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
            var r = mvc.perform(role(origin(get("/api/users").secure(secure)), "USER").with(value -> { value.setServerName("api-fixture.invalid"); value.setServerPort(8080); return value; })).andReturn();
            point = "STATUS"; require(r.getResponse().getStatus() == 200); headers(r, secure); cors(r); handler(r, UserController.class);
        }
        verify(users, times(2)).getAll(any());
    }
}
