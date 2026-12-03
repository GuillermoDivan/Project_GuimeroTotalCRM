package com.Guimero.GestionTotal.Security.HttpPerimeter;

import jakarta.servlet.MultipartConfigElement;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import java.io.IOException;
import org.apache.catalina.connector.Connector;
import org.apache.catalina.connector.Request;
import org.apache.catalina.connector.Response;
import org.apache.catalina.valves.ValveBase;

/** Snapshots the actual connector and target servlet settings, not another policy allowlist. */
public record ReplayParserSettings(int maxParameters, int maxPostSize, int maxParts, int maxPartHeaderSize,
                                   String parseBodyMethods, MultipartConfigElement multipart) {
    private static final String ATTRIBUTE = ReplayParserSettings.class.getName();

    public static ReplayParserSettings from(Connector connector, MultipartConfigElement multipart) {
        return new ReplayParserSettings(connector.getMaxParameterCount(), connector.getMaxPostSize(),
                connector.getMaxPartCount(), connector.getMaxPartHeaderSize(), connector.getParseBodyMethods(), multipart);
    }

    static ReplayParserSettings require(HttpServletRequest request) {
        if (request.getAttribute(ATTRIBUTE) instanceof ReplayParserSettings settings) return settings;
        throw new IllegalStateException("No se han vinculado los límites del parser Servlet");
    }

    public void attach(HttpServletRequest request) { request.setAttribute(ATTRIBUTE, this); }

    static final class BindingValve extends ValveBase {
        BindingValve() { super(true); }
        @Override public void invoke(Request request, Response response) throws IOException, ServletException {
            HttpPerimeterHeaders.bindResponse(request, response);
            var previous = request.getAttribute(ATTRIBUTE);
            from(request.getConnector(), request.getWrapper() == null ? null : request.getWrapper().getMultipartConfigElement()).attach(request);
            try { getNext().invoke(request, response); }
            finally {
                if (previous == null) request.removeAttribute(ATTRIBUTE);
                else request.setAttribute(ATTRIBUTE, previous);
            }
        }
    }
}
