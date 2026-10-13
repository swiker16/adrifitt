package com.adrifit.backend.common.logging;

import static org.assertj.core.api.Assertions.assertThat;

import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.slf4j.MDC;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

class RequestLogContextFilterTest {

    private final RequestLogContextFilter filter = new RequestLogContextFilter();

    @Test
    void cloudflareRayIdBecomesTheRequestIdInTheLogAndTheResponse() throws Exception {
        MockHttpServletRequest request = new MockHttpServletRequest("GET", "/api/clients");
        request.addHeader("CF-Ray", "8a1b2c3d4e5f6789-MAD");
        MockHttpServletResponse response = new MockHttpServletResponse();
        AtomicReference<String> inLog = new AtomicReference<>();

        filter.doFilter(request, response, (req, res) -> inLog.set(MDC.get(RequestLogContextFilter.REQUEST_ID)));

        assertThat(inLog.get()).isEqualTo("8a1b2c3d4e5f6789-MAD");
        assertThat(response.getHeader(RequestLogContextFilter.HEADER)).isEqualTo("8a1b2c3d4e5f6789-MAD");
        assertThat(MDC.get(RequestLogContextFilter.REQUEST_ID)).isNull();
    }

    @Test
    void awsTraceIdIsUsedWithoutCloudflare() {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.addHeader("X-Amzn-Trace-Id", "Root=1-67891233-abcdef012345678912345678");

        assertThat(RequestLogContextFilter.requestId(request)).isEqualTo("Root=1-67891233-abcdef012345678912345678");
    }

    @Test
    void headerThatCouldForgeALogLineIsIgnored() {
        MockHttpServletRequest request = new MockHttpServletRequest();
        request.addHeader("CF-Ray", "abc\n{\"log\":{\"level\":\"ERROR\"}}");

        String id = RequestLogContextFilter.requestId(request);

        assertThat(id).doesNotContain("\n").hasSize(36);
    }
}
