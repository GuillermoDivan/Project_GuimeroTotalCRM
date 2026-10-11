package com.Guimero.GestionTotal.Security.RateLimiting;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.stereotype.Component;

import java.util.List;

@Component
public class RateLimitRouteResolver {

    public Route resolve(HttpServletRequest request) {
        Route grouped = resolveOperation(request);
        if (grouped.ipPolicies().isEmpty()) return grouped;
        String operation = RateLimitProperties.operation(grouped.ipPolicies().getFirst());
        if (!operation.startsWith("authenticated-")) return grouped;
        String resource = normalizePath(request).split("/")[2];
        return new Route(grouped.ipPolicies(), List.of(operation + "-global", operation + "-" + resource + "-global"), grouped.userPolicy());
    }

    private Route resolveOperation(HttpServletRequest request) {
        String method = request.getMethod();
        String path = normalizePath(request);

        if ("POST".equals(method)) {
            return switch (path) {
                case "/api/auth/login" -> route(List.of("auth-login-ip"), List.of(), null);
                case "/api/auth/register" -> route(List.of("auth-register-ip"), List.of(), null);
                case "/api/auth/refresh" -> route(List.of("auth-refresh-ip"), List.of(), null);
                case "/api/auth/logout" -> route(List.of("auth-logout-ip"), List.of(), null);
                case "/api/auth/verify-email" -> route(List.of("auth-verify-ip"), List.of(), null);
                case "/api/auth/resend-verification" -> route(List.of("auth-resend-ip"), List.of(), null);
                case "/api/contact-message" -> route(
                        List.of("contact-ip"), List.of("contact-global"), null
                );
                case "/api/users" -> route(
                        List.of("admin-user-create-ip"), List.of(), "admin-user-create-user"
                );
                default -> authenticatedWriteRoute(path);
            };
        }

        if ("PUT".equals(method) && isDomainPath(path)) {
            return route(List.of("authenticated-write-ip"), List.of(), "authenticated-write-user");
        }

        if ("DELETE".equals(method) && isDomainPath(path)) {
            return route(List.of("authenticated-delete-ip"), List.of(), "authenticated-delete-user");
        }

        if ("GET".equals(method) && isSearchOrCollection(path)) {
            return route(List.of("authenticated-search-ip"), List.of(), "authenticated-search-user");
        }

        return Route.empty();
    }

    private Route authenticatedWriteRoute(String path) {
        if (isDomainCollection(path)) {
            return route(List.of("authenticated-write-ip"), List.of(), "authenticated-write-user");
        }
        return Route.empty();
    }

    private boolean isDomainPath(String path) {
        return path.startsWith("/api/clients/")
                || path.startsWith("/api/companies/")
                || path.startsWith("/api/tasks/")
                || path.startsWith("/api/users/");
    }

    private boolean isDomainCollection(String path) {
        return path.equals("/api/clients")
                || path.equals("/api/companies")
                || path.equals("/api/tasks")
                || path.equals("/api/users");
    }

    private boolean isSearchOrCollection(String path) {
        return isDomainCollection(path)
                || path.equals("/api/clients/search")
                || path.equals("/api/companies/search")
                || path.equals("/api/tasks/search")
                || path.equals("/api/users/search")
                || path.equals("/api/contact-message")
                || path.equals("/api/contact-message/search");
    }

    private Route route(List<String> ipPolicies, List<String> globalPolicies, String userPolicy) {
        String operation = RateLimitProperties.operation(ipPolicies.getFirst());
        return new Route(ipPolicies, List.of(operation + "-global"), userPolicy);
    }

    public String operation(HttpServletRequest request) {
        Route route = resolve(request);
        return route.ipPolicies().isEmpty() ? "application" : RateLimitProperties.operation(route.ipPolicies().getFirst());
    }

    private String normalizePath(HttpServletRequest request) {
        String path = request.getRequestURI().substring(request.getContextPath().length());
        if (path.length() > 1) {
            path = path.replaceAll("/+$", "");
        }
        return path;
    }

    public record Route(List<String> ipPolicies, List<String> globalPolicies, String userPolicy) {

        public static Route empty() {
            return new Route(List.of(), List.of(), null);
        }
    }
}
