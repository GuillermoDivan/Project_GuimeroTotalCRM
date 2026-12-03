package com.Guimero.GestionTotal.Security.HttpPerimeter;

import jakarta.servlet.AsyncContext;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.ServletRequest;
import jakarta.servlet.ServletResponse;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.Part;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.io.UnsupportedEncodingException;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.Collections;
import java.util.Enumeration;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import org.apache.catalina.Globals;
import org.apache.tomcat.util.http.Parameters;

/** Request-local bounded storage. Admission's read is not a consumer's choice of Reader/InputStream. */
public final class BoundedBodyRequest extends HttpServletRequestWrapper implements AutoCloseable {
    private final List<byte[]> segments;
    private final int size;
    private final Cursor cursor = new Cursor();
    private boolean streamChosen, closed, parametersParsed;
    private BufferedReader reader;
    private Parameters parameters;
    private ReplayMultipart multipart;
    private int multipartFiles;

    private BoundedBodyRequest(HttpServletRequest request, List<byte[]> segments, int size) {
        super(request); this.segments = segments; this.size = size;
    }

    /** null means demonstrated n+1; IOException is NOT an overflow or permission to continue. */
    static BoundedBodyRequest read(HttpServletRequest request, int limit) throws IOException {
        var segments = new ArrayList<byte[]>();
        var input = request.getInputStream();
        long count = 0;
        byte[] block = new byte[(int) Math.min(8192L, (long) limit + 1)]; int filled = 0;
        while (true) {
            int length = input.read(block, filled, (int) Math.min(block.length - filled, (long) limit + 1 - count));
            if (length == 0) {
                int next = input.read();
                if (next == -1) length = -1;
                else { block[filled] = (byte) next; length = 1; }
            }
            if (length < 0) { if (filled > 0) segments.add(Arrays.copyOf(block, filled)); break; }
            count += length;
            if (count > limit) return null;
            filled += length;
            if (filled == block.length) {
                segments.add(block); filled = 0;
                block = new byte[(int) Math.min(8192L, (long) limit + 1 - count)];
            }
        }
        return new BoundedBodyRequest(request, segments, (int) count);
    }

    private void active() { if (closed) throw new IllegalStateException("El cuerpo ya fue liberado"); }
    @Override public ServletInputStream getInputStream() {
        active();
        if (reader != null) throw new IllegalStateException("Ya se seleccionó Reader");
        streamChosen = true; return cursor;
    }
    @Override public BufferedReader getReader() throws IOException {
        active();
        if (streamChosen) throw new IllegalStateException("Ya se seleccionó InputStream");
        if (reader == null) reader = new BufferedReader(new InputStreamReader(cursor, charset()));
        return reader;
    }
    private Charset charset() {
        String encoding = getCharacterEncoding();
        return encoding == null ? StandardCharsets.ISO_8859_1 : Charset.forName(encoding);
    }
    @Override public void setCharacterEncoding(String encoding) throws UnsupportedEncodingException {
        if (!streamChosen && reader == null && !parametersParsed) super.setCharacterEncoding(encoding);
    }
    @Override public boolean isAsyncSupported() { return false; }
    @Override public AsyncContext startAsync() { throw new IllegalStateException("Replay síncrono"); }
    @Override public AsyncContext startAsync(ServletRequest request, ServletResponse response) { throw new IllegalStateException("Replay síncrono"); }

    private void parseParameters() {
        active();
        if (parametersParsed) return;
        parametersParsed = true;
        var settings = ReplayParserSettings.require(this);
        var parsed = parameterState();
        parsed.setLimit(settings.maxParameters() < 0 ? -1 : settings.maxParameters() - multipartFiles);
        // The native stream was selected by admission: Tomcat now parses ONLY its original query,
        // retaining connector URI encoding, repetitions and failure attributes without touching entity bytes.
        try {
            super.getParameterMap().forEach((name, values) -> { for (var value : values) parsed.addParameter(name, value); });
            if (!streamChosen && reader == null) {
                String type = Objects.toString(getContentType(), "").split(";", 2)[0].trim();
                if ("multipart/form-data".equalsIgnoreCase(type)) {
                    multipart();
                } else if (Arrays.asList(settings.parseBodyMethods().split(",")).contains(getMethod())
                        && Globals.CONTENT_TYPE_FORM_URL_ENCODING.equalsIgnoreCase(type)) {
                    if (settings.maxPostSize() > -1 && size > settings.maxPostSize()) {
                        failed(Parameters.FailReason.POST_TOO_LARGE);
                    } else {
                        byte[] bytes = cursor.remainingBytes();
                        parsed.processParameters(bytes, 0, bytes.length);
                    }
                }
            }
        } catch (IllegalStateException failure) {
            failed(multipart != null && multipart.failureReason() != null ? multipart.failureReason() : Parameters.FailReason.TOO_MANY_PARAMETERS);
        } catch (IOException | ServletException failure) {
            failed(Parameters.FailReason.IO_ERROR);
        }
        if (parsed.isParseFailed()) failed(parsed.getParseFailedReason());
    }
    private Parameters parameterState() {
        if (parameters == null) {
            parameters = new Parameters(); parameters.setLimit(ReplayParserSettings.require(this).maxParameters()); parameters.setCharset(charset());
        }
        return parameters;
    }
    private void failed(Parameters.FailReason reason) {
        parameterState().setParseFailedReason(reason);
    }
    @Override public Object getAttribute(String name) {
        if (parameters != null && parameters.isParseFailed()) {
            if (Globals.PARAMETER_PARSE_FAILED_ATTR.equals(name)) return Boolean.TRUE;
            if (Globals.PARAMETER_PARSE_FAILED_REASON_ATTR.equals(name)) return parameters.getParseFailedReason();
        }
        return super.getAttribute(name);
    }
    @Override public String getParameter(String name) { var values = getParameterValues(name); return values == null || values.length == 0 ? null : values[0]; }
    @Override public String[] getParameterValues(String name) { parseParameters(); var values = parameters.getParameterValues(name); return values == null ? null : values.clone(); }
    @Override public Enumeration<String> getParameterNames() { parseParameters(); return parameters.getParameterNames(); }
    @Override public Map<String, String[]> getParameterMap() {
        parseParameters(); var copy = new LinkedHashMap<String, String[]>();
        var names = parameters.getParameterNames(); while (names.hasMoreElements()) { var name = names.nextElement(); copy.put(name, parameters.getParameterValues(name).clone()); }
        return Collections.unmodifiableMap(copy);
    }
    private ReplayMultipart multipart() throws IOException, ServletException {
        active();
        if (multipart == null) {
            var settings = ReplayParserSettings.require(this); var state = parameterState(); var encoding = charset();
            int available = settings.maxParameters() < 0 ? -1 : Math.max(0, settings.maxParameters() - state.size());
            if (settings.maxParts() >= 0 && (available < 0 || available > settings.maxParts())) available = settings.maxParts();
            multipart = new ReplayMultipart(this, size, settings, available, encoding);
            try {
                long fieldBytes = 0;
                for (var part : multipart.parts()) {
                    if (part.getSubmittedFileName() != null) { multipartFiles++; continue; }
                    fieldBytes += part.getName().getBytes(encoding).length + 1L + part.getSize() + 1;
                    if (settings.maxPostSize() >= 0 && fieldBytes > settings.maxPostSize()) {
                        multipart.failPostSize(); throw new IllegalStateException("Los campos multipart superan el límite Servlet");
                    }
                    state.addParameter(part.getName(), part.text());
                }
            } catch (IOException | ServletException | IllegalStateException failure) {
                failed(multipart.failureReason() == null ? Parameters.FailReason.UNKNOWN : multipart.failureReason()); throw failure;
            }
        }
        multipart.parts();
        return multipart;
    }
    @Override public Collection<Part> getParts() throws IOException, ServletException { return List.copyOf(multipart().parts()); }
    @Override public Part getPart(String name) throws IOException, ServletException {
        for (var part : getParts()) if (part.getName().equals(name)) return part;
        return null;
    }

    @Override public void close() {
        if (multipart != null) multipart.close();
        segments.clear(); parameters = null; closed = true;
    }

    private final class Cursor extends ServletInputStream {
        private int segment, offset, consumed;
        @Override public int read() {
            active(); if (consumed == size) return -1;
            while (offset == segments.get(segment).length) { segment++; offset = 0; }
            consumed++; return segments.get(segment)[offset++] & 255;
        }
        @Override public int read(byte[] target, int start, int length) {
            Objects.checkFromIndexSize(start, length, target.length); active();
            if (length == 0) return 0;
            if (consumed == size) return -1;
            int copied = 0;
            while (copied < length && consumed < size) {
                while (offset == segments.get(segment).length) { segment++; offset = 0; }
                var block = segments.get(segment);
                int n = Math.min(length - copied, block.length - offset);
                System.arraycopy(block, offset, target, start + copied, n);
                offset += n; consumed += n; copied += n;
            }
            return copied;
        }
        @Override public long skip(long n) {
            if (n <= 0) return 0;
            int amount = (int) Math.min(n, (long) available());
            for (int remaining = amount; remaining > 0;) {
                while (offset == segments.get(segment).length) { segment++; offset = 0; }
                int step = Math.min(remaining, segments.get(segment).length - offset);
                offset += step; consumed += step; remaining -= step;
            }
            return amount;
        }
        @Override public int available() { active(); return size - consumed; }
        @Override public boolean isFinished() { return consumed == size || closed; }
        @Override public boolean isReady() { return !closed; }
        @Override public void setReadListener(ReadListener listener) { throw new IllegalStateException("Replay síncrono sin AsyncContext"); }
        byte[] remainingBytes() { var bytes = new byte[available()]; read(bytes, 0, bytes.length); return bytes; }
    }
}
