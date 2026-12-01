package com.Guimero.GestionTotal;

import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.time.Clock;
import java.util.Map;
import org.springframework.boot.autoconfigure.condition.ConditionalOnMissingBean;
import org.springframework.context.annotation.Import;
import org.springframework.security.config.annotation.web.builders.HttpSecurity;
import org.springframework.security.oauth2.jwt.JwtTimestampValidator;
import org.springframework.security.oauth2.jwt.JwtValidators;

import com.Guimero.GestionTotal.Security.DatabaseUserDetailsService;
import com.Guimero.GestionTotal.Security.JwtService;
import com.Guimero.GestionTotal.Security.HttpPerimeter.HttpPerimeterHeaders;
import com.Guimero.GestionTotal.Security.HttpPerimeter.HttpPerimeterConfiguration;
import com.Guimero.GestionTotal.Security.RateLimiting.AuthenticatedRateLimitFilter;
import com.Guimero.GestionTotal.Security.RateLimiting.RateLimitFilter;
import com.Guimero.GestionTotal.Security.RateLimiting.RateLimitProperties;
import com.Guimero.GestionTotal.Security.RateLimiting.RateLimitRouteResolver;
import com.Guimero.GestionTotal.Security.RateLimiting.RateLimitService;
import com.Guimero.GestionTotal.Repositories.UserRepository;
import com.Guimero.GestionTotal.Exceptions.ApiErrorResponse;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.http.HttpMethod;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.ProviderManager;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.dao.DaoAuthenticationProvider;
import org.springframework.security.config.Customizer;
import org.springframework.security.config.annotation.method.configuration.EnableMethodSecurity;
import org.springframework.security.config.http.SessionCreationPolicy;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.security.oauth2.jwt.NimbusJwtDecoder;
import org.springframework.security.oauth2.server.resource.authentication.JwtAuthenticationConverter;
import org.springframework.security.oauth2.server.resource.web.BearerTokenResolver;
import org.springframework.security.oauth2.server.resource.web.DefaultBearerTokenResolver;
import org.springframework.security.oauth2.server.resource.web.authentication.BearerTokenAuthenticationFilter;
import org.springframework.security.web.SecurityFilterChain;
import org.springframework.security.web.AuthenticationEntryPoint;
import org.springframework.security.web.access.AccessDeniedHandler;
import org.springframework.web.cors.CorsConfiguration;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.cors.UrlBasedCorsConfigurationSource;

import java.util.List;
import java.util.Objects;
import java.util.UUID;

@Configuration
@EnableMethodSecurity
@Import(HttpPerimeterConfiguration.class)
public class SecurityConfig {

    @Bean
    @ConditionalOnMissingBean(Clock.class)
    public Clock applicationClock() { return Clock.systemUTC(); }

    @Bean
    public PasswordEncoder passwordEncoder() {
        return new BCryptPasswordEncoder();
    }

    @Bean
    public AuthenticationManager authenticationManager(
            DatabaseUserDetailsService userDetailsService,
            PasswordEncoder passwordEncoder
    ) {
        DaoAuthenticationProvider provider = new DaoAuthenticationProvider(userDetailsService);
        provider.setPasswordEncoder(passwordEncoder);
        return new ProviderManager(provider);
    }

    @Bean
    public JwtDecoder jwtDecoder(JwtService jwtService) {
        var decoder = NimbusJwtDecoder.withSecretKey(jwtService.getSigningKey())
                .macAlgorithm(MacAlgorithm.HS256)
                .build();
        var timestamps = new JwtTimestampValidator();
        timestamps.setClock(jwtService.getClock());
        decoder.setJwtValidator(JwtValidators.createDefaultWithValidators(timestamps));
        return decoder;
    }

    @Bean
    public SecurityFilterChain securityFilterChain(
            HttpSecurity http,
            JwtAuthenticationConverter jwtAuthenticationConverter,
            BearerTokenResolver bearerTokenResolver,
            ObjectMapper objectMapper,
            RateLimitProperties rateLimitProperties,
            RateLimitService rateLimitService,
            RateLimitRouteResolver rateLimitRouteResolver,
            HttpPerimeterHeaders perimeterHeaders
    ) throws Exception {
        http
                .csrf(csrf -> csrf.disable())
                .cors(Customizer.withDefaults())
                .headers(headers -> headers.addHeaderWriter(perimeterHeaders))
                .sessionManagement(session -> session.sessionCreationPolicy(
                        SessionCreationPolicy.STATELESS
                ))
                .authorizeHttpRequests(auth -> auth
                        .requestMatchers("/actuator/metrics", "/actuator/metrics/**").hasRole("ADMIN")
                        .requestMatchers(HttpMethod.OPTIONS, "/**").permitAll()
                        .requestMatchers(
                                HttpMethod.POST,
                                "/api/auth/register",
                                "/api/auth/register/**",
                                "/api/auth/login",
                                 "/api/auth/login/**",
                                 "/api/auth/refresh",
                                 "/api/auth/refresh/**",
                                 "/api/auth/logout",
                                 "/api/auth/logout/**",
                                 "/api/auth/verify-email",
                                 "/api/auth/resend-verification",
                                 "/api/contact-message"
                        ).permitAll()
                        .requestMatchers(
                                "/swagger-ui/**",
                                "/v3/api-docs/**",
                                "/swagger-ui.html"
                        ).permitAll()
                        .anyRequest().authenticated()
                )
                .exceptionHandling(exceptions -> exceptions
                        .authenticationEntryPoint(authenticationEntryPoint(objectMapper))
                        .accessDeniedHandler(accessDeniedHandler(objectMapper))
                )
                .oauth2ResourceServer(oauth2 -> oauth2
                        .authenticationEntryPoint(authenticationEntryPoint(objectMapper))
                        .accessDeniedHandler(accessDeniedHandler(objectMapper))
                        .bearerTokenResolver(bearerTokenResolver)
                        .jwt(jwt -> jwt.jwtAuthenticationConverter(jwtAuthenticationConverter))
                )
                .addFilterBefore(
                        new RateLimitFilter(
                                rateLimitProperties,
                                rateLimitService,
                                rateLimitRouteResolver,
                                objectMapper
                        ),
                        BearerTokenAuthenticationFilter.class
                )
                .addFilterAfter(
                        new AuthenticatedRateLimitFilter(
                                rateLimitProperties,
                                rateLimitService,
                                rateLimitRouteResolver,
                                objectMapper
                        ),
                        BearerTokenAuthenticationFilter.class
                );

        return http.build();
    }

    private AuthenticationEntryPoint authenticationEntryPoint(ObjectMapper objectMapper) {
        return (request, response, exception) -> writeSecurityError(
                response, objectMapper, 401, "AUTHENTICATION_FAILED", "Autenticación requerida");
    }

    private AccessDeniedHandler accessDeniedHandler(ObjectMapper objectMapper) {
        return (request, response, exception) -> writeSecurityError(
                response, objectMapper, 403, "ACCESS_DENIED", "No tenés permisos para realizar esta operación");
    }

    private void writeSecurityError(
            HttpServletResponse response,
            ObjectMapper objectMapper,
            int status,
            String code,
            String message
    ) throws IOException {
        response.setStatus(status);
        response.setContentType("application/json");
        objectMapper.writeValue(response.getOutputStream(),
                new ApiErrorResponse(status, code, message, Map.of()));
    }

    @Bean
    public JwtAuthenticationConverter jwtAuthenticationConverter(UserRepository userRepository) {
        JwtAuthenticationConverter converter = new JwtAuthenticationConverter();
        converter.setJwtGrantedAuthoritiesConverter(jwt -> {
            if (!"access".equals(jwt.getClaimAsString("type"))) {
                throw new BadCredentialsException("Tipo de token inválido");
            }

            UUID userId;
            try {
                String userIdClaim = jwt.getClaimAsString("userId");
                if (userIdClaim == null || userIdClaim.isBlank()) {
                    throw new IllegalArgumentException("Falta userId");
                }
                userId = UUID.fromString(userIdClaim);
            } catch (RuntimeException exception) {
                throw new BadCredentialsException("Token inválido", exception);
            }

            var user = userRepository.findById(userId)
                    .filter(currentUser -> Boolean.TRUE.equals(currentUser.getEnabled())
                            && !Boolean.FALSE.equals(currentUser.getEmailVerified()))
                    .orElseThrow(() -> new BadCredentialsException("Usuario inválido"));
            if (!Objects.equals(
                    jwt.getClaimAsString("userUpdatedAt"),
                    user.getUpdatedAt().toString()
            )) {
                throw new BadCredentialsException("Token vencido");
            }

            return List.of(new SimpleGrantedAuthority("ROLE_" + user.getRole().name()));
        });
        return converter;
    }

    @Bean
    public BearerTokenResolver bearerTokenResolver() {
        DefaultBearerTokenResolver delegate = new DefaultBearerTokenResolver();
        return request -> request.getRequestURI().startsWith("/api/auth/")
                ? null
                : delegate.resolve(request);
    }

    @Bean
    public CorsConfigurationSource corsConfigurationSource(
            @Value("${security.cors.allowed-origin}") String allowedOrigin
    ) {
        CorsConfiguration configuration = new CorsConfiguration();
        configuration.setAllowedOriginPatterns(List.of(
                allowedOrigin,
                "http://localhost:*",
                "http://127.0.0.1:*"
        ));
        configuration.setAllowedMethods(List.of("GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"));
        configuration.setAllowedHeaders(List.of("*"));
        configuration.setExposedHeaders(List.of("Retry-After"));
        configuration.setAllowCredentials(false);

        UrlBasedCorsConfigurationSource source = new UrlBasedCorsConfigurationSource();
        source.registerCorsConfiguration("/**", configuration);
        return source;
    }
}
