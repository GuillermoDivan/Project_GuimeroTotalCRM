package com.Guimero.GestionTotal.Security.HttpPerimeter;

import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.server.RequestPath;
import org.springframework.web.util.pattern.PathPattern;
import org.springframework.web.util.pattern.PathPatternParser;

public final class HttpPerimeterPaths {
    private static final PathPattern API = new PathPatternParser().parse("/api/**");
    private HttpPerimeterPaths() { }

    public static boolean isApi(HttpServletRequest request) {
        return API.matches(RequestPath.parse(request.getRequestURI(), request.getContextPath()).pathWithinApplication());
    }
}
