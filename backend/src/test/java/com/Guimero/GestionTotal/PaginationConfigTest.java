package com.Guimero.GestionTotal;

import org.springframework.data.domain.PageRequest;

import org.junit.jupiter.api.Test;
import org.springframework.data.web.config.PageableHandlerMethodArgumentResolverCustomizer;
import org.springframework.data.web.PageableHandlerMethodArgumentResolver;

import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.verify;

class PaginationConfigTest {

    @Test
    void customizerConfiguresZeroBasedDefaultAndMaximumPageSize() {
        PageableHandlerMethodArgumentResolver resolver = mock(PageableHandlerMethodArgumentResolver.class);
        PageableHandlerMethodArgumentResolverCustomizer customizer = new PaginationConfig().pageableCustomizer();

        customizer.customize(resolver);

        verify(resolver).setFallbackPageable(PageRequest.of(0, 10));
        verify(resolver).setMaxPageSize(1000);
        verify(resolver).setOneIndexedParameters(false);
    }
}
