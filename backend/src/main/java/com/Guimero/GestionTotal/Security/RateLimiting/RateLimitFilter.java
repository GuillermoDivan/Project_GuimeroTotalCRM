package com.Guimero.GestionTotal.Security.RateLimiting;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;

public class RateLimitFilter extends OncePerRequestFilter {

    private final RateLimitService rateLimitService;
    private final RateLimitRouteResolver routeResolver;
    private final ObjectMapper objectMapper;

    public RateLimitFilter(
            RateLimitProperties properties,
            RateLimitService rateLimitService,
            RateLimitRouteResolver routeResolver,
            ObjectMapper objectMapper
    ) {
        this.rateLimitService = rateLimitService;
        this.routeResolver = routeResolver;
        this.objectMapper = objectMapper;
    }

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain
    ) throws ServletException, IOException {
        String path = request.getRequestURI().substring(request.getContextPath().length());
        if (!path.startsWith("/api/") || "OPTIONS".equals(request.getMethod())) {
            filterChain.doFilter(request, response);
            return;
        }

        String operation = "application";
        boolean acquired = false;
        try {
            // Only limiter evaluation is fail-open, never downstream business execution.
            try {
                operation = routeResolver.operation(request);
                rateLimitService.attempt(operation);
                var mode = rateLimitService.modeFor("application");
                if (mode != RateLimitProperties.Mode.DISABLED) {
                    acquired = rateLimitService.enter(mode);
                    if (!acquired) throw new RateLimitExceededException(1);
                }
                rateLimitService.checkGlobal("application-global");
                RateLimitRouteResolver.Route route = routeResolver.resolve(request);
                for (String policy : route.ipPolicies()) rateLimitService.checkIp(policy, request);
                for (String policy : route.globalPolicies()) rateLimitService.checkGlobal(policy);
            } catch (RateLimitExceededException exception) {
                writeRateLimitResponse(response, exception);
                return;
            } catch (RuntimeException exception) {
                rateLimitService.degraded(operation, "evaluation");
            }
            filterChain.doFilter(request, response);
        } finally {
            if (acquired) rateLimitService.leave();
            rateLimitService.completed(operation, response.getStatus());
        }
    }

    private void writeRateLimitResponse(
            HttpServletResponse response,
            RateLimitExceededException exception
    ) throws IOException {
        RateLimitResponseWriter.write(response, objectMapper, exception);
    }
}
