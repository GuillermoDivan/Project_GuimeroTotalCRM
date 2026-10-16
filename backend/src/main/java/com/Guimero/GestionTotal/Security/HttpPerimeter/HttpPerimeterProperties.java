package com.Guimero.GestionTotal.Security.HttpPerimeter;

import org.springframework.boot.context.properties.ConfigurationProperties;

/** Bytes, not characters. No unlimited/disabled mode; validate before accepting traffic. */
@ConfigurationProperties("security.body")
public class HttpPerimeterProperties {
    private int maxRequestSize = 262144;

    public int getMaxRequestSize() { return maxRequestSize; }

    public void setMaxRequestSize(long bytes) {
        if (bytes <= 0 || bytes > Integer.MAX_VALUE - 1L) {
            throw new IllegalArgumentException("El límite de cuerpo debe ser positivo y representable con su centinela");
        }
        maxRequestSize = (int) bytes;
    }
}
