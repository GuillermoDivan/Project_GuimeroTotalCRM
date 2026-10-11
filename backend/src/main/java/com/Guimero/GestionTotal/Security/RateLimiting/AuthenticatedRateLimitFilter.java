package com.Guimero.GestionTotal.Security.RateLimiting;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import lombok.RequiredArgsConstructor;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.filter.OncePerRequestFilter;

import java.io.IOException;

@RequiredArgsConstructor
public class AuthenticatedRateLimitFilter extends OncePerRequestFilter {

    private final RateLimitProperties properties;
    private final RateLimitService rateLimitService;
    private final RateLimitRouteResolver routeResolver;
    private final ObjectMapper objectMapper;

    @Override
    protected void doFilterInternal(
            HttpServletRequest request,
            HttpServletResponse response,
            FilterChain filterChain
    ) throws ServletException, IOException {
        if (!properties.isEnabled()) {
            filterChain.doFilter(request, response);
            return;
        }

        try {
            RateLimitRouteResolver.Route route = routeResolver.resolve(request);
            Authentication authentication = SecurityContextHolder.getContext().getAuthentication();
            if (route.userPolicy() != null && authentication != null && authentication.isAuthenticated()
                    && !"anonymousUser".equals(authentication.getName())) {
                rateLimitService.checkUser(route.userPolicy(), authentication.getName());
            }
        } catch (RateLimitExceededException exception) {
            writeRateLimitResponse(response, exception);
            return;
        } catch (RuntimeException exception) {
            rateLimitService.degraded("application", "identity-evaluation");
        }
        filterChain.doFilter(request, response);
    }

    private void writeRateLimitResponse(
            HttpServletResponse response,
            RateLimitExceededException exception
    ) throws IOException {
        RateLimitResponseWriter.write(response, objectMapper, exception);
    }
}
