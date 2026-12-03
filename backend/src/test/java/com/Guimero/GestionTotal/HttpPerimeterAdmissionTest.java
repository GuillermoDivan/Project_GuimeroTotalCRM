package com.Guimero.GestionTotal;

import com.Guimero.GestionTotal.Security.HttpPerimeter.HttpPerimeterFilter;
import com.Guimero.GestionTotal.Security.HttpPerimeter.HttpPerimeterHeaders;
import com.Guimero.GestionTotal.Security.HttpPerimeter.HttpPerimeterPaths;
import com.Guimero.GestionTotal.Security.HttpPerimeter.HttpPerimeterProperties;
import com.Guimero.GestionTotal.Security.HttpPerimeter.ReplayParserSettings;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.DispatcherType;
import jakarta.servlet.FilterChain;
import jakarta.servlet.MultipartConfigElement;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import org.apache.catalina.connector.Connector;
import org.junit.jupiter.api.Test;
import org.springframework.boot.context.properties.bind.BindException;
import org.springframework.boot.context.properties.bind.Bindable;
import org.springframework.boot.context.properties.bind.Binder;
import org.springframework.boot.context.properties.source.MapConfigurationPropertySource;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.web.firewall.RequestRejectedException;
import org.springframework.web.filter.CorsFilter;

import static com.Guimero.GestionTotal.PrivacyCase.expect;
import static com.Guimero.GestionTotal.PrivacyCase.require;

/** Closed synchronous Servlet component. Original bytes and responses remain in RAM. */
public class HttpPerimeterAdmissionTest {
    @Test void b26ZeroBulkThenEofRetainsPartialReplay() throws Exception {
        try(var c=new PrivacyCase()){
            var input=new Input(new byte[]{42},-1,1){
                @Override public ServletInputStream getInputStream(){
                    var source=super.getInputStream();return new ServletInputStream(){
                        int calls;
                        @Override public int read() throws IOException{return source.read();}
                        @Override public int read(byte[] bytes,int start,int length)throws IOException{if(++calls==2)return 0;return source.read(bytes,start,length);}
                        @Override public boolean isReady(){return true;}
                        @Override public boolean isFinished(){return source.isFinished();}
                        @Override public void setReadListener(ReadListener listener){throw new IllegalStateException();}
                    };
                }
            };
            process(input,N,(request,response)->require(Arrays.equals(new byte[]{42},request.getInputStream().readAllBytes())));
        }
    }
    @Test void b17LazyFirewallRejectionIsHandledBeforeAdmission() throws Exception {
        try (var c = new PrivacyCase()) {
            for (long length : List.of(1L, Long.MAX_VALUE)) {
                var input = new Input(new byte[]{1}, length, 1); input.addHeader("Origin", "http://localhost:4200"); input.addHeader("X-Fixture", "\u0081");
                var result = process(input, N, (request, response) -> { throw new AssertionError("DOWNSTREAM"); });
                require(result.getStatus() == 400 && input.obtained == 0);
            }
            var cors = new CorsFilter(new SecurityConfig().corsConfigurationSource("http://localhost:4200"));
            cors.setCorsProcessor((configuration, request, response) -> { response.setStatus(202); response.flushBuffer(); throw new RequestRejectedException("Fixture rejected after commit"); });
            var response = new MockHttpServletResponse();
            new HttpPerimeterFilter(new HttpPerimeterProperties(), cors, new HttpPerimeterHeaders(), JSON).doFilter(new Input(new byte[0], 0, 1), response, (request, output) -> { throw new AssertionError("DOWNSTREAM"); });
            require(response.isCommitted() && response.getStatus() == 202);
        }
    }
    @Test void b18MultipartFieldsSurviveLaterReadersAndCharset() throws Exception {
        try (var c = new PrivacyCase()) {
            String value = c.body + "é";
            for (String order : List.of("STREAM", "READER", "CHARSET")) {
                var input = new Input(("--fixture\r\nContent-Disposition: form-data; name=\"field\"\r\n\r\n" + value + "\r\n--fixture--\r\n").getBytes(StandardCharsets.UTF_8), -1, 1);
                input.setContentType("multipart/form-data; boundary=fixture");
                process(input, N, (request, response) -> {
                    var replay = (HttpServletRequest) request; require(replay.getParts().size() == 1);
                    if (order.equals("STREAM")) replay.getInputStream(); else if (order.equals("READER")) expect(IllegalStateException.class, replay::getReader); else replay.setCharacterEncoding("ISO-8859-1");
                    require(value.equals(replay.getParameter("field")) && Arrays.equals(new String[]{value}, replay.getParameterValues("field")) && replay.getParameterMap().size() == 1 && Collections.list(replay.getParameterNames()).equals(List.of("field")));
                });
            }
        }
    }
    @Test void b19MultipartRespectsCombinedParameterBudget() throws Exception {
        try (var c = new PrivacyCase()) {
            var bytes = ("--fixture\r\nContent-Disposition: form-data; name=\"a\"; filename=\"a.txt\"\r\n\r\na\r\n--fixture\r\nContent-Disposition: form-data; name=\"b\"; filename=\"b.txt\"\r\n\r\nb\r\n--fixture--\r\n").getBytes(StandardCharsets.UTF_8);
            for (boolean parametersFirst : List.of(false, true)) {
                var input = new Input(bytes, -1, 1); input.setContentType("multipart/form-data; boundary=fixture");
                var connector = new Connector(); connector.setMaxParameterCount(1);
                ReplayParserSettings.from(connector, new MultipartConfigElement("", 1048576, 10485760, 0)).attach(input);
                process(input, N, (request, response) -> {
                    var replay = (HttpServletRequest) request; if (parametersFirst) replay.getParameterMap();
                    expect(IllegalStateException.class, replay::getParts); expect(IllegalStateException.class, replay::getParts);
                });
            }
        }
    }
    private static final int N = 262144;
    private static final ObjectMapper JSON = new ObjectMapper();
    private static class Input extends MockHttpServletRequest {
        final byte[] bytes; final long length; final int step; int reads, obtained, position;
        boolean zero, broken;
        Input(byte[] bytes, long length, int step) {
            this.bytes = bytes; this.length = length; this.step = step;
            setRequestURI("/api/contact-message"); setMethod("POST"); setCharacterEncoding("UTF-8");
            ReplayParserSettings.from(new Connector(), new MultipartConfigElement("", 1048576, 10485760, 0)).attach(this);
        }
        @Override public long getContentLengthLong() { return length; }
        @Override public int getContentLength() { return length > Integer.MAX_VALUE ? -1 : (int) length; }
        @Override public ServletInputStream getInputStream() {
            obtained++;
            return new ServletInputStream() {
                @Override public int read() throws IOException {
                    reads++; if (broken) throw new IOException("Fixture I/O");
                    return position == bytes.length ? -1 : bytes[position++] & 255;
                }
                @Override public int read(byte[] target, int offset, int count) throws IOException {
                    reads++; if (broken) throw new IOException("Fixture I/O");
                    if (zero) { zero = false; return 0; }
                    if (position == bytes.length) return -1;
                    int size = Math.min(count, Math.min(step, bytes.length - position));
                    System.arraycopy(bytes, position, target, offset, size); position += size; return size;
                }
                @Override public boolean isFinished() { return position == bytes.length; }
                @Override public boolean isReady() { return true; }
                @Override public void setReadListener(ReadListener listener) { throw new IllegalStateException(); }
            };
        }
    }
    private HttpPerimeterFilter filter(int limit) {
        var properties = new HttpPerimeterProperties(); properties.setMaxRequestSize(limit);
        return new HttpPerimeterFilter(properties, new CorsFilter(new SecurityConfig().corsConfigurationSource("http://configured.example.invalid:4300")), new HttpPerimeterHeaders(), JSON);
    }
    private MockHttpServletResponse process(Input input, int limit, FilterChain chain) throws Exception {
        var response = new MockHttpServletResponse(); filter(limit).doFilter(input, response, chain); return response;
    }
    @Test void b01DeclaredOversizeRejectsBeforeReadAndChain() throws Exception {
        try (var c = new PrivacyCase()) {
            for (long length : List.of((long) N + 1, Long.MAX_VALUE)) {
                var input = new Input(new byte[0], length, 8192);
                var result = process(input, N, (request, response) -> { throw new AssertionError("DOWNSTREAM"); });
                require(result.getStatus() == 413 && input.obtained == 0 && input.reads == 0);
            }
        }
    }
    @Test void b02UnknownLengthBudgetIsCumulativeAndBounded() throws Exception {
        try (var c = new PrivacyCase()) {
            for (int length : List.of(N - 1, N, N + 1)) for (int step : List.of(1, 8192)) {
                var input = new Input(new byte[length], -1, step); input.zero = true;
                var calls = new AtomicInteger();
                var response = process(input, N, (request, result) -> { calls.incrementAndGet(); result.getOutputStream().write(1); });
                require(input.position == Math.min(length, N + 1) && calls.get() == (length > N ? 0 : 1));
                require(response.getStatus() == (length > N ? 413 : 200));
            }
            var broken = new Input(new byte[32], -1, 1); broken.broken = true;
            expect(IOException.class, () -> process(broken, N, (request, response) -> { throw new AssertionError("DOWNSTREAM"); }));
        }
    }
    @Test void b03ReplayedBodyPreservesOriginalJson() throws Exception {
        try (var c = new PrivacyCase()) {
            var bytes = ("{\"value\":\"€\\u00e9-" + c.body + "\"}").getBytes(StandardCharsets.UTF_8);
            process(new Input(bytes, bytes.length, 1), N, (request, response) -> {
                var replay = (HttpServletRequest) request; var stream = replay.getInputStream();
                require(stream == replay.getInputStream() && !stream.isFinished());
                require(stream.read() == (bytes[0] & 255) && stream.skip(1) == 1);
                require(Arrays.equals(stream.readAllBytes(), Arrays.copyOfRange(bytes, 2, bytes.length)) && stream.isFinished() && stream.available() == 0);
                expect(IllegalStateException.class, replay::getReader);
                expect(IllegalStateException.class, replay::startAsync);
                expect(IllegalStateException.class, () -> stream.setReadListener(null));
            });
            process(new Input(bytes, bytes.length, 1), N, (request, response) -> {
                var replay = (HttpServletRequest) request; var reader = replay.getReader();
                require(reader == replay.getReader() && new String(bytes, StandardCharsets.UTF_8).equals(reader.readLine()));
                expect(IllegalStateException.class, replay::getInputStream);
            });
            var latin = new Input(new byte[]{(byte) 233}, -1, 1); latin.setCharacterEncoding("ISO-8859-1");
            process(latin, N, (request, response) -> require(request.getReader().read() == 233));
            var form = new Input("same=body&same=second&encoded=%C3%A9".getBytes(StandardCharsets.UTF_8), -1, 1);
            form.setContentType("application/x-www-form-urlencoded"); form.addParameter("same", "query");
            process(form, N, (request, response) -> {
                require(Arrays.equals(request.getParameterValues("same"), new String[]{"query", "body", "second"}));
                require("é".equals(request.getParameter("encoded")) && request.getInputStream().read() == -1);
                require(request.getParameterMap().size() == 2 && Collections.list(request.getParameterNames()).size() == 2);
            });
            var multipart = new Input(("--fixture\r\nContent-Disposition: form-data; name=\"field\"\r\n\r\nvalue\r\n--fixture\r\nContent-Disposition: form-data; name=\"file\"; filename=\"fixture.txt\"\r\nContent-Type: text/plain\r\n\r\nbytes\r\n--fixture--\r\n").getBytes(StandardCharsets.UTF_8), -1, 3);
            multipart.setContentType("multipart/form-data; boundary=fixture");
            process(multipart, N, (request, response) -> {
                var replay = (HttpServletRequest) request;
                require(replay.getParts().size() == 2 && replay.getParts().iterator().next() == replay.getParts().iterator().next());
                require("value".equals(replay.getParameter("field")) && "fixture.txt".equals(replay.getPart("file").getSubmittedFileName()));
                require(Arrays.equals(replay.getPart("file").getInputStream().readAllBytes(), "bytes".getBytes(StandardCharsets.UTF_8)));
            });
        }
    }
    @Test void b07RejectionHasExactSafeApiErrorAndNoLeak() throws Exception {
        try (var c = new PrivacyCase()) {
            for (long length : List.of(-1L, (long) N + 1)) {
                var input = new Input((c.body + "x".repeat(N)).getBytes(StandardCharsets.UTF_8), length, 8192);
                input.addHeader("Origin", "http://localhost:4200"); input.addHeader("Authorization", "Bearer " + c.password);
                var response = process(input, N, (request, result) -> { throw new AssertionError("DOWNSTREAM"); });
                var body = JSON.readTree(response.getContentAsByteArray());
                require(body.size() == 4 && body.has("status") && body.get("status").isIntegralNumber() && body.get("status").intValue() == 413);
                require(body.path("code").isTextual() && "REQUEST_BODY_TOO_LARGE".equals(body.path("code").textValue()));
                require(body.path("message").isTextual() && "El cuerpo de la solicitud supera el límite permitido".equals(body.path("message").textValue()));
                require(body.path("errors").isObject() && body.path("errors").isEmpty());
                require("application/json;charset=UTF-8".equalsIgnoreCase(response.getContentType()) && response.getHeader("Retry-After") == null);
                require("http://localhost:4200".equals(response.getHeader("Access-Control-Allow-Origin")) && response.getHeader("Access-Control-Allow-Credentials") == null);
                require(HttpPerimeterHeaders.API_CSP.equals(response.getHeader("Content-Security-Policy")) && "no-referrer".equals(response.getHeader("Referrer-Policy")));
                c.diagnostic(body);
            }
        }
    }
    @Test void b13PropertyBoundsFailBeforeResourceInitialization() throws Exception {
        try (var c = new PrivacyCase()) {
            var properties = new HttpPerimeterProperties(); require(properties.getMaxRequestSize() == N);
            for (long value : List.of(1L, 1048576L, Integer.MAX_VALUE - 1L)) { properties.setMaxRequestSize(value); require(properties.getMaxRequestSize() == value); }
            for (long value : List.of(0L, -1L, (long) Integer.MAX_VALUE, Long.MAX_VALUE)) expect(IllegalArgumentException.class, () -> properties.setMaxRequestSize(value));
            var binder = new Binder(new MapConfigurationPropertySource(Map.of("security.body.max-request-size", "4096")));
            require(binder.bind("security.body", Bindable.of(HttpPerimeterProperties.class)).get().getMaxRequestSize() == 4096);
            for (String value : List.of("0", "-1", "2147483647", "9223372036854775808", "bad", "1.5")) {
                var invalid = new Binder(new MapConfigurationPropertySource(Map.of("security.body.max-request-size", value)));
                expect(BindException.class, () -> invalid.bind("security.body", Bindable.of(HttpPerimeterProperties.class)));
            }
        }
    }
    @Test void b14LookupPathsRespectContextServletAndSegmentBoundaries() throws Exception {
        try (var c = new PrivacyCase()) {
            for (String context : List.of("", "/api")) for (String path : List.of("/api", "/api/", "/api/users", "/api/auth/login/", "/api/users;x=1", "/%61pi/users", "/apiary", "/swagger-ui/index.html", "/swagger-ui.html", "/swagger", "/v3/api-docs", "/actuator/metrics", "/error")) {
                var request = new MockHttpServletRequest(); request.setContextPath(context); request.setRequestURI(context + path);
                require(HttpPerimeterPaths.isApi(request) == (path.equals("/api") || path.startsWith("/api/") || path.startsWith("/%61pi/")));
            }
            for (String path : List.of("/api//users", "/api/../users", "/api/users;x=1", "/api/%2fusers")) {
                var malformed = new Input(new byte[0], Long.MAX_VALUE, 8192); malformed.setRequestURI(path);
                var response = process(malformed, N, (request, result) -> { throw new AssertionError("DOWNSTREAM"); });
                require(response.getStatus() == 400 && malformed.obtained == 0);
            }
        }
    }
    @Test void b15HeadersUseLogicalApiResponseScope() throws Exception {
        try (var c = new PrivacyCase()) {
            for(boolean ownFirst:List.of(false,true)){
                var request=new MockHttpServletRequest();request.setRequestURI("/api/users");
                var response=new MockHttpServletResponse();var writer=new HttpPerimeterHeaders();writer.writeHeaders(request,response);
                if(ownFirst){response.addHeader("Content-Security-Policy","script-src 'self'");response.addHeader("Content-Security-Policy","img-src 'none'");}
                else{response.setHeader("Content-Security-Policy","script-src 'self'");response.addHeader("Content-Security-Policy",HttpPerimeterHeaders.API_CSP);response.addHeader("Content-Security-Policy","img-src 'none'");}
                response.setHeader("X-CRM-Preserved","true");request.setRequestURI("/error");writer.writeHeaders(request,response);
                require(new ArrayList<>(response.getHeaders("Content-Security-Policy")).equals(List.of("script-src 'self'","img-src 'none'"))&&"true".equals(response.getHeader("X-CRM-Preserved")));
            }
            for (String path : List.of("/api/users", "/swagger-ui/index.html", "/v3/api-docs", "/actuator/metrics", "/error")) for (boolean secure : List.of(false, true)) {
                var input = new Input(new byte[0], Long.MAX_VALUE, 8192); input.setRequestURI("/api" + path); input.setContextPath("/api"); input.setSecure(secure);
                var response = process(input, N, (request, output) -> ((HttpServletResponse) output).setStatus(204));
                require("no-referrer".equals(response.getHeader("Referrer-Policy")) && "nosniff".equals(response.getHeader("X-Content-Type-Options")));
                require("DENY".equals(response.getHeader("X-Frame-Options")) && "0".equals(response.getHeader("X-XSS-Protection")));
                require((response.getHeader("Strict-Transport-Security") != null) == secure && response.getHeader("Content-Security-Policy-Report-Only") == null);
                require(path.startsWith("/api/") ? response.getStatus() == 413 && HttpPerimeterHeaders.API_CSP.equals(response.getHeader("Content-Security-Policy")) : response.getStatus() == 204 && response.getHeader("Content-Security-Policy") == null);
            }
            var foreign = new Input(new byte[0], Long.MAX_VALUE, 8192); foreign.addHeader("Origin", "http://foreign.example.invalid");
            var rejection = process(foreign, N, (request, response) -> { throw new AssertionError("DOWNSTREAM"); });
            require(rejection.getStatus() == 403 && "Invalid CORS request".equals(rejection.getContentAsString()) && foreign.reads == 0 && foreign.obtained == 0);
            require(HttpPerimeterHeaders.API_CSP.equals(rejection.getHeader("Content-Security-Policy")) && "no-referrer".equals(rejection.getHeader("Referrer-Policy")));
            var options = new Input(new byte[0], Long.MAX_VALUE, 8192); options.setMethod("OPTIONS");
            var passed = new AtomicInteger(); process(options, N, (request, response) -> passed.incrementAndGet()); require(passed.get() == 1 && options.obtained == 0);
            var cache = process(new Input(new byte[0], 0, 1), N, (request, output) -> {
                var response = (HttpServletResponse) output; response.setHeader("Cache-Control", "public, max-age=60");
                response.getOutputStream().write(1);
            });
            require("public, max-age=60".equals(cache.getHeader("Cache-Control")) && cache.getHeader("Pragma") == null && cache.getHeader("Expires") == null);
            var dispatch = new Input(new byte[0], 0, 1); var response = new MockHttpServletResponse(); var filter = filter(N);
            filter.doFilter(dispatch, response, (request, output) -> {
                output.reset(); require("no-referrer".equals(((HttpServletResponse) output).getHeader("Referrer-Policy")));
                dispatch.setDispatcherType(DispatcherType.ERROR); dispatch.setRequestURI("/error");
                filter.doFilter(request, output, (nested, nestedResponse) -> nestedResponse.getOutputStream().write(1));
                dispatch.setRequestURI("/api/contact-message"); dispatch.setDispatcherType(DispatcherType.REQUEST);
            });
            require("no-referrer".equals(response.getHeader("Referrer-Policy")) && response.getHeader("Content-Security-Policy") == null);
        }
    }
}
