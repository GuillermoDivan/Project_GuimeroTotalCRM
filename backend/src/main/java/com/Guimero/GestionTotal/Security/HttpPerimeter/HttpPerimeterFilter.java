package com.Guimero.GestionTotal.Security.HttpPerimeter;

import com.Guimero.GestionTotal.Exceptions.ApiErrorResponse;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.DispatcherType;
import jakarta.servlet.Filter;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletRequest;
import jakarta.servlet.ServletResponse;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import org.springframework.security.web.firewall.FirewalledRequest;
import org.springframework.security.web.firewall.HttpFirewall;
import org.springframework.security.web.firewall.HttpStatusRequestRejectedHandler;
import org.springframework.security.web.firewall.RequestRejectedException;
import org.springframework.security.web.firewall.StrictHttpFirewall;
import org.springframework.security.web.util.OnCommittedResponseWrapper;
import org.springframework.web.filter.CorsFilter;

/** One Servlet barrier, before FormContentFilter. No identity/limiter/DAO dependency. */
public final class HttpPerimeterFilter implements Filter {
    private final HttpPerimeterProperties properties;
    private final CorsFilter cors;
    private final HttpPerimeterHeaders headers;
    private final ObjectMapper mapper;
    private final HttpFirewall firewall;

    public HttpPerimeterFilter(HttpPerimeterProperties properties, CorsFilter cors, HttpPerimeterHeaders headers, ObjectMapper mapper) {
        this(properties, cors, headers, mapper, new StrictHttpFirewall());
    }
    public HttpPerimeterFilter(HttpPerimeterProperties properties, CorsFilter cors, HttpPerimeterHeaders headers, ObjectMapper mapper, HttpFirewall firewall) {
        this.properties = properties; this.cors = cors; this.headers = headers; this.mapper = mapper;
        this.firewall = firewall;
    }

    public CorsFilter corsFilter() { return cors; }

    @Override public void doFilter(ServletRequest input, ServletResponse output, FilterChain chain) throws IOException, ServletException {
        var original = (HttpServletRequest) input;
        var response = (HttpServletResponse) output;
        FirewalledRequest request;
        try { request = firewall.getFirewalledRequest(original); }
        catch (RequestRejectedException rejection) {
            if (!response.isCommitted()) new HttpStatusRequestRejectedHandler().handle(original, response, rejection); return;
        }
        var guarded = new OnCommittedResponseWrapper(response) {
            @Override protected void onResponseCommitted() { headers.writeHeaders(request, this); }
            @Override public void reset() { super.reset(); headers.writePolicy(request, this); }
        };
        try {
            headers.beginDispatch(request);
            headers.writePolicy(request, guarded); // CORS rejection can flush before the inner HeaderWriterFilter.
            if (request.getDispatcherType() != DispatcherType.REQUEST) {
                chain.doFilter(request, guarded); // No second admission of an ERROR/ASYNC dispatch.
                return;
            }
            cors.doFilter(request, guarded, (corsRequest, corsResponse) -> admit(
                    (HttpServletRequest) corsRequest, (HttpServletResponse) corsResponse, chain));
        } catch (RequestRejectedException rejection) {
            if (!guarded.isCommitted()) new HttpStatusRequestRejectedHandler().handle(request, guarded, rejection);
        } finally {
            try { headers.writeHeaders(request, guarded); } finally { request.reset(); }
        }
    }

    private void admit(HttpServletRequest request, HttpServletResponse response, FilterChain chain) throws IOException, ServletException {
        if (!HttpPerimeterPaths.isApi(request) || "OPTIONS".equals(request.getMethod())) {
            chain.doFilter(request, response); return;
        }
        int limit = properties.getMaxRequestSize();
        if (request.getContentLengthLong() > limit) { reject(request, response); return; }
        var body = BoundedBodyRequest.read(request, limit);
        if (body == null) { reject(request, response); return; }
        try (body) { chain.doFilter(body, response); }
    }

    private void reject(HttpServletRequest request, HttpServletResponse response) throws IOException {
        response.setStatus(413);
        response.setContentType("application/json");
        response.setCharacterEncoding(StandardCharsets.UTF_8.name());
        headers.writeHeaders(request, response);
        mapper.writeValue(response.getOutputStream(), new ApiErrorResponse(413, "REQUEST_BODY_TOO_LARGE",
                "El cuerpo de la solicitud supera el límite permitido", Map.of()));
    }
}
