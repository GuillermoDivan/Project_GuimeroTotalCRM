package com.Guimero.GestionTotal.Security.HttpPerimeter;

import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.util.List;
import org.apache.catalina.connector.Response;
import org.springframework.security.web.header.HeaderWriter;
import org.springframework.security.web.header.writers.CacheControlHeadersWriter;
import org.springframework.security.web.header.writers.HstsHeaderWriter;
import org.springframework.security.web.header.writers.XContentTypeOptionsHeaderWriter;
import org.springframework.security.web.header.writers.XXssProtectionHeaderWriter;
import org.springframework.security.web.header.writers.frameoptions.XFrameOptionsHeaderWriter;

/** Public framework defaults, also usable before the Security chain is reached. */
public final class HttpPerimeterHeaders implements HeaderWriter {
    public static final String API_CSP = "default-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
    private static final String OWN_CSP = HttpPerimeterHeaders.class.getName() + ".csp";
    private static final String DISPATCH_SCOPE = HttpPerimeterHeaders.class.getName() + ".dispatchScope";
    private static final String NATIVE_CSP_REMOVAL = HttpPerimeterHeaders.class.getName() + ".nativeCspRemoval";
    private record NativeCspRemoval(Response response) {
        void remove() {
            if (!response.isCommitted()) {
                var headers=response.getCoyoteResponse().getMimeHeaders();
                for(int index=headers.size()-1;index>=0&&!response.isCommitted();index--){
                    if(headers.getName(index).equalsIgnoreCase("Content-Security-Policy")&&API_CSP.equals(headers.getValue(index).toString()))headers.removeHeader(index);
                }
            }
        }
    }
    // ERROR dispatch may occur after the context Valve returns. Native request.recycle clears this binding.
    static void bindResponse(HttpServletRequest request, Response response) {
        request.setAttribute(NATIVE_CSP_REMOVAL, new NativeCspRemoval(response));
    }
    private final List<HeaderWriter> defaults = List.of(new XContentTypeOptionsHeaderWriter(),
            new XFrameOptionsHeaderWriter(), new XXssProtectionHeaderWriter(),
            new CacheControlHeadersWriter(), new HstsHeaderWriter());

    @Override public void writeHeaders(HttpServletRequest request, HttpServletResponse response) {
        if (response.isCommitted()) return;
        defaults.forEach(writer -> writer.writeHeaders(request, response));
        writePolicy(request, response);
    }

    void beginDispatch(HttpServletRequest request) { request.setAttribute(DISPATCH_SCOPE, HttpPerimeterPaths.isApi(request)); }

    void writePolicy(HttpServletRequest request, HttpServletResponse response) {
        if (response.isCommitted()) return;
        response.setHeader("Referrer-Policy", "no-referrer");
        boolean api = request.getAttribute(DISPATCH_SCOPE) instanceof Boolean scope ? scope : HttpPerimeterPaths.isApi(request);
        if (api) {
            response.setHeader("Content-Security-Policy", API_CSP);
            request.setAttribute(OWN_CSP, Boolean.TRUE);
        } else if (Boolean.TRUE.equals(request.getAttribute(OWN_CSP))) {
            if(request.getAttribute(NATIVE_CSP_REMOVAL) instanceof NativeCspRemoval removal)removal.remove();
            else if(response.getHeaders("Content-Security-Policy").contains(API_CSP)){
                var preserved=response.getHeaders("Content-Security-Policy").stream().filter(value->!API_CSP.equals(value)).toList();
                response.setHeader("Content-Security-Policy",null);
                preserved.forEach(value->response.addHeader("Content-Security-Policy",value));
            }
            if(!response.getHeaders("Content-Security-Policy").contains(API_CSP))request.removeAttribute(OWN_CSP);
        }
    }
}
