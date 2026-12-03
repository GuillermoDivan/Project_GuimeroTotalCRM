package com.Guimero.GestionTotal.Security.HttpPerimeter;

import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.servlet.DispatcherType;
import java.util.EnumSet;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.boot.web.embedded.tomcat.TomcatServletWebServerFactory;
import org.springframework.boot.web.server.WebServerFactoryCustomizer;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.security.config.annotation.web.configuration.WebSecurityCustomizer;
import org.springframework.security.web.firewall.HttpFirewall;
import org.springframework.security.web.firewall.StrictHttpFirewall;
import org.springframework.web.cors.CorsConfigurationSource;
import org.springframework.web.filter.CorsFilter;

@Configuration(proxyBeanMethods = false)
@EnableConfigurationProperties(HttpPerimeterProperties.class)
public class HttpPerimeterConfiguration {
    public static final int ORDER = -10000;

    @Bean public HttpPerimeterHeaders httpPerimeterHeaders() { return new HttpPerimeterHeaders(); }
    @Bean public HttpFirewall perimeterFirewall() { return new StrictHttpFirewall(); }
    @Bean public WebSecurityCustomizer perimeterFirewallBinding(HttpFirewall perimeterFirewall) {
        return web -> web.httpFirewall(perimeterFirewall);
    }

    // CorsConfigurer selects this nominal bean; keep the same instance active around the whole chain.
    @Bean public CorsFilter corsFilter(@Qualifier("corsConfigurationSource") CorsConfigurationSource source) {
        return new CorsFilter(source);
    }

    @Bean public FilterRegistrationBean<CorsFilter> corsServletRegistration(CorsFilter corsFilter) {
        var registration = new FilterRegistrationBean<>(corsFilter);
        registration.setEnabled(false);
        return registration;
    }

    @Bean public FilterRegistrationBean<HttpPerimeterFilter> httpPerimeterRegistration(
            HttpPerimeterProperties properties, CorsFilter corsFilter, HttpPerimeterHeaders headers, ObjectMapper mapper, HttpFirewall perimeterFirewall) {
        var registration = new FilterRegistrationBean<>(new HttpPerimeterFilter(properties, corsFilter, headers, mapper, perimeterFirewall));
        registration.setName("httpPerimeter");
        registration.setOrder(ORDER);
        registration.addUrlPatterns("/*");
        registration.setDispatcherTypes(EnumSet.of(DispatcherType.REQUEST, DispatcherType.ERROR, DispatcherType.ASYNC));
        registration.setAsyncSupported(true);
        return registration;
    }

    @Bean public WebServerFactoryCustomizer<TomcatServletWebServerFactory> replayParserBinding() {
        return factory -> factory.addContextValves(new ReplayParserSettings.BindingValve());
    }
}
