package com.Guimero.GestionTotal.Security.RateLimiting;

import com.Guimero.GestionTotal.Exceptions.ApiErrorResponse;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.Map;

final class RateLimitResponseWriter {
    private RateLimitResponseWriter() { }
    static void write(HttpServletResponse response, ObjectMapper mapper, RateLimitExceededException exception) throws IOException {
        if (response.isCommitted()) return;
        response.setStatus(429);
        response.setHeader("Retry-After", Long.toString(exception.getRetryAfterSeconds()));
        response.setContentType("application/json");
        mapper.writeValue(response.getOutputStream(), new ApiErrorResponse(429, "RATE_LIMIT_EXCEEDED", exception.getMessage(), Map.of()));
    }
}
