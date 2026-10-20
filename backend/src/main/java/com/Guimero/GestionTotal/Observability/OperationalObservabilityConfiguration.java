package com.Guimero.GestionTotal.Observability;

import com.Guimero.GestionTotal.Security.HttpPerimeter.HttpPerimeterConfiguration;
import jakarta.servlet.DispatcherType;
import java.nio.file.Path;
import java.time.Clock;
import java.util.EnumSet;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.web.servlet.FilterRegistrationBean;
import org.springframework.boot.web.servlet.ServletListenerRegistrationBean;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration(proxyBeanMethods=false)
public class OperationalObservabilityConfiguration {
    @Bean(destroyMethod="close") public OperationalEventLog operationalEventLog(Clock clock,
            @Value("${crm.operational-log.enabled:false}")boolean enabled,
            @Value("${crm.operational-log.directory:logs/operational}")String directory){return new OperationalEventLog(enabled,Path.of(directory),clock);}
    @Bean public CorrelationFilter correlationFilter(OperationalEventLog events){return new CorrelationFilter(events);}
    @Bean public FilterRegistrationBean<CorrelationFilter> correlationRegistration(CorrelationFilter filter){
        var registration=new FilterRegistrationBean<>(filter);registration.setName("operationalCorrelation");registration.setOrder(HttpPerimeterConfiguration.ORDER-1);
        registration.addUrlPatterns("/*");registration.setDispatcherTypes(EnumSet.of(DispatcherType.REQUEST,DispatcherType.ASYNC,DispatcherType.ERROR));registration.setAsyncSupported(true);return registration;
    }
    @Bean public ServletListenerRegistrationBean<CorrelationFilter> correlationCompletion(CorrelationFilter filter){return new ServletListenerRegistrationBean<>(filter);}
}
