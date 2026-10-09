package com.adrifit.backend.email;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.email.service.PlainText;
import org.junit.jupiter.api.Test;

class PlainTextTest {

    @Test
    void keepsTheTextAndTheLinks_withoutTagsOrStyles() {
        String html = "<html><head><style>p{color:red}</style></head><body><p style=\"x\">Hola Ana,</p>"
                + "<p>Rellena &amp; envía.</p><a href=\"https://adrifitt.app/cuestionario/abc\" style=\"y\">Rellenar el cuestionario</a>"
                + "<br><br><br><div>Caduca el 12/10.</div></body></html>";
        assertThat(PlainText.of(html)).isEqualTo("Hola Ana,\nRellena & envía.\nRellenar el cuestionario: https://adrifitt.app/cuestionario/abc\n\nCaduca el 12/10.\n");
        assertThat(PlainText.of(null)).isEmpty();
    }
}
