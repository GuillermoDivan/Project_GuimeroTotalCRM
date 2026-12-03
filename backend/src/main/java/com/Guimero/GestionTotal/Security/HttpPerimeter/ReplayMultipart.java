package com.Guimero.GestionTotal.Security.HttpPerimeter;

import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.Part;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.Charset;
import java.util.ArrayList;
import java.util.Collection;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.apache.tomcat.util.http.Parameters;
import org.apache.tomcat.util.http.fileupload.FileItemHeaders;
import org.apache.tomcat.util.http.fileupload.FileItemIterator;
import org.apache.tomcat.util.http.fileupload.FileItemStream;
import org.apache.tomcat.util.http.fileupload.FileUpload;
import org.apache.tomcat.util.http.fileupload.ParameterParser;
import org.apache.tomcat.util.http.fileupload.UploadContext;
import org.apache.tomcat.util.http.fileupload.impl.FileCountLimitExceededException;
import org.apache.tomcat.util.http.fileupload.impl.FileUploadIOException;
import org.apache.tomcat.util.http.fileupload.impl.InvalidContentTypeException;
import org.apache.tomcat.util.http.fileupload.impl.SizeException;
import org.apache.tomcat.util.http.parser.HttpParser;

/** Tomcat's prepared MIME parser, lazy after admission. No disk factory, custom MIME grammar or uploads route. */
final class ReplayMultipart implements AutoCloseable {
    private final List<MemoryPart> parts = new ArrayList<>();
    private Exception failure;
    private Parameters.FailReason reason;

    ReplayMultipart(HttpServletRequest request, int admittedSize, ReplayParserSettings settings, int partLimit, Charset encoding) {
        try {
            var config = settings.multipart();
            if (config == null) throw new IllegalStateException("Multipart no configurado para el Servlet");
            var parser = new FileUpload();
            parser.setSizeMax(config.getMaxRequestSize()); parser.setFileSizeMax(config.getMaxFileSize());
            parser.setPartHeaderSizeMax(settings.maxPartHeaderSize());
            parser.setHeaderEncoding(request.getCharacterEncoding());
            var iterator = parser.getItemIterator(new UploadContext() {
                @Override public long contentLength() { return admittedSize; }
                @Override public String getCharacterEncoding() { return request.getCharacterEncoding(); }
                @Override public String getContentType() { return request.getContentType(); }
                @Override public InputStream getInputStream() throws IOException { return request.getInputStream(); }
            });
            while (iterator.hasNext()) {
                if (partLimit > -1 && parts.size() >= partLimit) throw new FileCountLimitExceededException("Demasiadas partes multipart", partLimit);
                var item = iterator.next();
                var bytes = new ByteArrayOutputStream(Math.min(admittedSize, 8192));
                try (var stream = item.openStream()) {
                    var block = new byte[8192]; int count;
                    while ((count = stream.read(block)) != -1) {
                        if ((long) bytes.size() + count > admittedSize) throw new IllegalStateException("Parser fuera del cuerpo admitido");
                        bytes.write(block, 0, count);
                    }
                }
                var part = new MemoryPart(item.getFieldName(), submittedFilename(item.getHeaders()), item.getContentType(), item.getHeaders(), bytes.toByteArray(), encoding);
                parts.add(part);
            }
        } catch (InvalidContentTypeException error) { failure = new ServletException("Multipart no válido", error); reason = Parameters.FailReason.INVALID_CONTENT_TYPE; close();
        } catch (SizeException | FileCountLimitExceededException error) { failure = new IllegalStateException("Límites multipart Servlet", error); reason = Parameters.FailReason.POST_TOO_LARGE; close();
        } catch (IOException error) {
            if (error instanceof FileUploadIOException && error.getCause() instanceof SizeException size) {
                failure = new IllegalStateException("Límites multipart Servlet", size); reason = Parameters.FailReason.POST_TOO_LARGE;
            } else { failure = error; reason = Parameters.FailReason.IO_ERROR; }
            close();
        } catch (IllegalStateException error) { failure = error; reason = Parameters.FailReason.UNKNOWN; close(); }
    }
    private static String submittedFilename(FileItemHeaders headers) {
        String disposition = headers.getHeader("Content-Disposition");
        if (disposition == null) return null;
        String lower = disposition.toLowerCase(Locale.ENGLISH);
        if (!lower.startsWith("form-data") && !lower.startsWith("attachment")) return null;
        var parser = new ParameterParser(); parser.setLowerCaseNames(true);
        var values = parser.parse(disposition, ';'); if (!values.containsKey("filename")) return null;
        String name = values.get("filename");
        return name == null ? "" : name.indexOf('\\') > -1 ? HttpParser.unquote(name.trim()) : name.trim();
    }
    Parameters.FailReason failureReason() { return reason; }
    void failPostSize() { reason = Parameters.FailReason.POST_TOO_LARGE; failure = new IllegalStateException("Los campos multipart superan el límite Servlet"); }

    List<MemoryPart> parts() throws IOException, ServletException {
        if (failure instanceof IllegalStateException state) throw state;
        if (failure instanceof ServletException servlet) throw servlet;
        if (failure instanceof IOException io) throw io;
        if (failure != null) throw new ServletException("No se pudo analizar multipart", failure);
        return Collections.unmodifiableList(parts);
    }
    @Override public void close() { parts.forEach(MemoryPart::delete); parts.clear(); }

    static final class MemoryPart implements Part {
        private final String name, filename, contentType;
        private final FileItemHeaders headers;
        private byte[] bytes;
        private final String fieldValue;
        MemoryPart(String name, String filename, String contentType, FileItemHeaders headers, byte[] bytes, Charset encoding) {
            this.name = name; this.filename = filename; this.contentType = contentType; this.headers = headers; this.bytes = bytes;
            this.fieldValue = filename == null ? new String(bytes, encoding) : null;
        }
        String text() { return fieldValue; }
        @Override public InputStream getInputStream() { return new ByteArrayInputStream(bytes); }
        @Override public String getContentType() { return contentType; }
        @Override public String getName() { return name; }
        @Override public String getSubmittedFileName() { return filename; }
        @Override public long getSize() { return bytes.length; }
        @Override public void write(String filename) throws IOException { throw new IOException("El replay no ofrece almacenamiento de archivos"); }
        @Override public void delete() { bytes = new byte[0]; }
        @Override public String getHeader(String name) { return headers.getHeader(name); }
        @Override public Collection<String> getHeaders(String name) { var list = new ArrayList<String>(); headers.getHeaders(name).forEachRemaining(list::add); return List.copyOf(list); }
        @Override public Collection<String> getHeaderNames() { var list = new ArrayList<String>(); headers.getHeaderNames().forEachRemaining(list::add); return List.copyOf(list); }
    }
}
