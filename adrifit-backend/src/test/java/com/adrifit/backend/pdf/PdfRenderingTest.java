package com.adrifit.backend.pdf;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

import com.adrifit.backend.client.domain.Client;
import com.adrifit.backend.client.service.ClientService;
import com.adrifit.backend.diet.domain.ClientDiet;
import com.adrifit.backend.diet.domain.Diet;
import com.adrifit.backend.diet.repository.ClientDietRepository;
import com.adrifit.backend.diet.service.DietPdfService;
import com.adrifit.backend.diet.service.DietService;
import com.adrifit.backend.subscription.service.SubscriptionService;
import com.adrifit.backend.workout.domain.Workout;
import com.adrifit.backend.workout.mapper.WorkoutMapper;
import com.adrifit.backend.workout.service.WorkoutPdfService;
import com.adrifit.backend.workout.service.WorkoutService;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.lowagie.text.pdf.PdfReader;
import com.lowagie.text.pdf.parser.PdfTextExtractor;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.util.Optional;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.security.authentication.TestingAuthenticationToken;
import org.springframework.security.core.context.SecurityContextHolder;

/**
 * Renders the diet and routine PDFs from sample data and checks their text. With
 * the environment variable {@code PDF_PREVIEW_DIR} the PDFs are also written there, to look at them.
 */
class PdfRenderingTest {

    private final Clock clock = Clock.fixed(Instant.parse("2026-12-16T10:00:00Z"), ZoneId.of("Europe/Madrid"));

    @AfterEach
    void clearAuth() {
        SecurityContextHolder.clearContext();
    }

    @Test
    void dietPdfOfAClient() throws Exception {
        SecurityContextHolder.getContext().setAuthentication(new TestingAuthenticationToken("adri", "x", "ROLE_TRAINER"));
        Client client = PdfSamples.client();
        Diet diet = PdfSamples.diet();
        ClientDiet cd = PdfSamples.clientDiet(client, diet);
        ClientService clients = mock(ClientService.class);
        when(clients.assertCanAccess(7L)).thenReturn(client);
        ClientDietRepository repo = mock(ClientDietRepository.class);
        when(repo.findByClient_IdAndActiveTrue(7L)).thenReturn(Optional.of(cd));
        DietPdfService service = new DietPdfService(clients, repo, mock(SubscriptionService.class), mock(DietService.class), clock);

        byte[] pdf = service.generateForClient(7L);
        String text = save("dieta-cliente", pdf);
        // One page per day: the long first day doesn't fit under the cover, so it gets the next page whole.
        java.util.List<String> pages = pages(pdf);
        assertThat(pages).hasSize(3);
        assertThat(pages.get(0)).contains("OBJETIVO").doesNotContain("Día de entreno");
        assertThat(pages.get(1)).contains("Día de entreno", "Desayuno", "Cena").doesNotContain("Día de descanso");
        assertThat(pages.get(2)).contains("Día de descanso", "Merluza");
        assertThat(text).contains("Definición 1.900 kcal", "Laura", "Pechuga de pollo", "Merluza", "Bowl de pollo teriyaki",
                "Open Food Facts");
    }

    @Test
    void dietPdfAlone() throws Exception {
        Diet diet = PdfSamples.diet();
        DietService diets = mock(DietService.class);
        when(diets.getEntityById(11L)).thenReturn(diet);
        DietPdfService service = new DietPdfService(mock(ClientService.class), mock(ClientDietRepository.class),
                mock(SubscriptionService.class), diets, clock);

        String text = save("dieta-sola", service.generateForDiet(11L));
        assertThat(text).contains("Definición 1.900 kcal", "Copos de avena").doesNotContain("Laura");
    }

    @Test
    void workoutPdf() throws Exception {
        Workout workout = PdfSamples.workout();
        WorkoutService workouts = mock(WorkoutService.class);
        when(workouts.getEntityById(21L)).thenReturn(workout);
        ClientService clients = mock(ClientService.class);
        when(clients.getEntityById(7L)).thenReturn(PdfSamples.client());
        WorkoutPdfService service = new WorkoutPdfService(workouts, clients, new WorkoutMapper(new ObjectMapper(), null), clock);

        byte[] pdf = service.generateWorkoutPdf(21L, 7L);
        String text = save("rutina", pdf);
        // One page per day, the long third day included.
        java.util.List<String> pages = pages(pdf);
        assertThat(pages).hasSize(3);
        assertThat(pages.get(0)).contains("Torso A", "Curl bíceps").doesNotContain("Pierna A");
        assertThat(pages.get(1)).contains("Pierna A", "Elevación de gemelos").doesNotContain("Pierna B");
        assertThat(pages.get(2)).contains("Pierna B", "Hip thrust", "Rueda abdominal");
        assertThat(text).contains("Torso / Pierna", "Press banca", "Sentadilla trasera", "Laura", "Rest-pause");
    }

    private static java.util.List<String> pages(byte[] pdf) throws Exception {
        PdfReader reader = new PdfReader(pdf);
        try {
            PdfTextExtractor extractor = new PdfTextExtractor(reader);
            java.util.List<String> pages = new java.util.ArrayList<>();
            for (int i = 1; i <= reader.getNumberOfPages(); i++) pages.add(extractor.getTextFromPage(i));
            return pages;
        } finally {
            reader.close();
        }
    }

    private static String save(String name, byte[] pdf) throws Exception {
        assertThat(pdf).isNotEmpty();
        String dir = System.getenv("PDF_PREVIEW_DIR");
        if (dir != null) {
            Files.createDirectories(Path.of(dir));
            Files.write(Path.of(dir, name + ".pdf"), pdf);
        }
        PdfReader reader = new PdfReader(pdf);
        try {
            PdfTextExtractor extractor = new PdfTextExtractor(reader);
            StringBuilder sb = new StringBuilder();
            for (int i = 1; i <= reader.getNumberOfPages(); i++) sb.append(extractor.getTextFromPage(i)).append('\n');
            return sb.toString();
        } finally {
            reader.close();
        }
    }
}
