package com.adrifit.backend.notification;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.jobs.DailyJobs;
import com.adrifit.backend.notification.service.WebPushSender;
import com.adrifit.backend.support.AbstractIntegrationTest;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Import;
import org.springframework.context.annotation.Primary;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

/** Which events notify whom, with a recording push service instead of the real one. */
@Import(PushNotificationIT.RecordingSenderConfig.class)
class PushNotificationIT extends AbstractIntegrationTest {

    record Sent(String endpoint, String payload) {
    }

    static final List<Sent> SENT = new CopyOnWriteArrayList<>();
    /** Endpoints the fake push service answers 410 Gone for (unsubscribed browser). */
    static final List<String> GONE = new CopyOnWriteArrayList<>();

    @TestConfiguration
    static class RecordingSenderConfig {
        @Bean
        @Primary
        WebPushSender recordingSender() {
            return (endpoint, p256dh, auth, payload) -> {
                SENT.add(new Sent(endpoint, payload));
                return GONE.contains(endpoint) ? 410 : 201;
            };
        }
    }

    /** Endpoints of real push services (Chrome / Android, Safari, Firefox): no other host is accepted. */
    static final String CLIENT_PHONE = "https://fcm.googleapis.com/fcm/send/client-phone";
    static final String TRAINER_LAPTOP = "https://web.push.apple.com/trainer-laptop";
    static final String OLD_PHONE = "https://updates.push.services.mozilla.com/wpush/v2/old-phone";

    @Autowired
    private DailyJobs dailyJobs;

    private String trainer;
    private String client;
    private Long clientId;

    @BeforeEach
    void setUp() {
        jdbc.execute("DELETE FROM push_subscriptions");
        SENT.clear();
        GONE.clear();
        trainer = trainerToken();
        clientId = createClient(trainer, "ana", "ana@mail.com", "ana12345");
        client = login("ana", "ana12345");
    }

    /** Browser-like subscription keys generated per run (no key material in the repository). */
    private static final String P256DH;
    private static final String AUTH;

    static {
        try {
            java.security.KeyPairGenerator gen = java.security.KeyPairGenerator.getInstance("EC");
            gen.initialize(new java.security.spec.ECGenParameterSpec("secp256r1"));
            java.security.interfaces.ECPublicKey pub = (java.security.interfaces.ECPublicKey) gen.generateKeyPair().getPublic();
            byte[] point = new byte[65];
            point[0] = 0x04; // uncompressed P-256 point, as browsers send it
            byte[] x = pub.getW().getAffineX().toByteArray();
            byte[] y = pub.getW().getAffineY().toByteArray();
            System.arraycopy(x, Math.max(0, x.length - 32), point, 1 + 32 - Math.min(32, x.length), Math.min(32, x.length));
            System.arraycopy(y, Math.max(0, y.length - 32), point, 33 + 32 - Math.min(32, y.length), Math.min(32, y.length));
            byte[] auth = new byte[16];
            new java.security.SecureRandom().nextBytes(auth);
            java.util.Base64.Encoder b64 = java.util.Base64.getUrlEncoder().withoutPadding();
            P256DH = b64.encodeToString(point);
            AUTH = b64.encodeToString(auth);
        } catch (java.security.GeneralSecurityException e) {
            throw new ExceptionInInitializerError(e);
        }
    }

    private void subscribe(String token, String endpoint) {
        ResponseEntity<Map<String, Object>> r = post("/api/push/subscriptions", Map.of(
                "endpoint", endpoint,
                "keys", Map.of("p256dh", P256DH, "auth", AUTH),
                "userAgent", "Mozilla/5.0 (iPhone)"), token);
        assertThat(r.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(r.getBody().get("subscribed")).isEqualTo(true);
    }

    private List<Sent> waitFor(String endpoint, int count) throws InterruptedException {
        for (int i = 0; i < 50; i++) {
            List<Sent> matching = SENT.stream().filter(s -> s.endpoint().equals(endpoint)).toList();
            if (matching.size() >= count) {
                return matching;
            }
            Thread.sleep(100);
        }
        return SENT.stream().filter(s -> s.endpoint().equals(endpoint)).toList();
    }

    @Test
    void publicKeyAndSubscriptionLifecycle() {
        String key = (String) get("/api/push/public-key", client).getBody().get("publicKey");
        assertThat(key).hasSize(87); // 65-byte uncompressed P-256 point in base64url
        assertThat(get("/api/push/public-key", client).getBody().get("publicKey")).isEqualTo(key); // stable

        subscribe(client, CLIENT_PHONE);
        assertThat(get("/api/push/status?endpoint=" + CLIENT_PHONE, client).getBody().get("devices")).isEqualTo(1);

        post("/api/push/subscriptions/remove", Map.of("endpoint", CLIENT_PHONE), client);
        assertThat(get("/api/push/status?endpoint=" + CLIENT_PHONE, client).getBody().get("subscribed")).isEqualTo(false);
        assertThat(post("/api/push/subscriptions", Map.of("endpoint", "http://insecure", "keys", Map.of("p256dh", "x", "auth", "y")), client)
                .getStatusCode()).isEqualTo(HttpStatus.CONFLICT);
    }

    @Test
    void chatNotifiesTheOtherSideWithDeepLink() throws Exception {
        subscribe(client, CLIENT_PHONE);
        subscribe(trainer, TRAINER_LAPTOP);

        post("/api/messages/clients/" + clientId, Map.of("content", "Sube 2,5 kg en sentadilla"), trainer);
        List<Sent> toClient = waitFor(CLIENT_PHONE, 1);
        assertThat(toClient).hasSize(1);
        assertThat(toClient.get(0).payload()).contains("Mensaje de tu entrenador", "Sube 2,5 kg", "/client/messages", "navigateLastFocusedOrOpen");

        post("/api/messages/me", Map.of("content", "¡Hecho!"), client);
        List<Sent> toTrainer = waitFor(TRAINER_LAPTOP, 1);
        assertThat(toTrainer.get(0).payload()).contains("Test", "¡Hecho!", "/trainer/messages?clientId=" + clientId);
    }

    @Test
    void newRequestsNotifyTheTrainer() throws Exception {
        subscribe(trainer, TRAINER_LAPTOP);
        java.util.Map<String, Object> body = new java.util.HashMap<>();
        body.put("firstName", "Lucía");
        body.put("lastName", "Gil");
        body.put("email", "lucia.push@mail.com");
        body.put("objective", "Quiero ganar fuerza y perder grasa");
        body.put("consent", true);
        body.put("sex", "MUJER");
        assertThat(post("/api/public/leads", body, null).getStatusCode()).isEqualTo(HttpStatus.ACCEPTED);
        List<Sent> toTrainer = waitFor(TRAINER_LAPTOP, 1);
        assertThat(toTrainer).hasSize(1);
        assertThat(toTrainer.get(0).payload()).contains("Nueva solicitud: Lucía Gil", "ganar fuerza", "/trainer/leads?id=");
    }

    @Test
    void newReviewAsksTheTrainerToApproveIt() throws Exception {
        subscribe(client, CLIENT_PHONE);
        subscribe(trainer, TRAINER_LAPTOP);

        assertThat(post("/api/testimonials/me", Map.of("rating", 4, "content", "Muy contenta con el seguimiento"), client)
                .getStatusCode()).isEqualTo(HttpStatus.CREATED);
        List<Sent> toTrainer = waitFor(TRAINER_LAPTOP, 1);
        assertThat(toTrainer).hasSize(1);
        assertThat(toTrainer.get(0).payload()).contains("Nueva reseña de Test", "4 de 5", "/trainer/testimonials");
        assertThat(SENT.stream().filter(s -> s.endpoint().equals(CLIENT_PHONE))).isEmpty();
    }

    @Test
    void techniqueVideosNotifyBothWays() throws Exception {
        subscribe(client, CLIENT_PHONE);
        subscribe(trainer, TRAINER_LAPTOP);

        Long videoId = id(uploadVideo("/api/videos/me", "Sentadilla", client));
        List<Sent> toTrainer = waitFor(TRAINER_LAPTOP, 1);
        assertThat(toTrainer.get(0).payload()).contains("Vídeo de técnica de Test", "Sentadilla", "/trainer/videos?clientId=" + clientId);

        patch("/api/videos/" + videoId + "/feedback", Map.of("feedback", "Rodillas hacia fuera"), trainer);
        List<Sent> toClient = waitFor(CLIENT_PHONE, 1);
        assertThat(toClient.get(0).payload()).contains("corregido tu técnica", "Sentadilla", "/client/videos");

        uploadVideo("/api/clients/" + clientId + "/videos", "Hip thrust", trainer);
        toClient = waitFor(CLIENT_PHONE, 2);
        assertThat(toClient.get(1).payload()).contains("te ha enviado un vídeo", "Hip thrust");
    }

    private ResponseEntity<Map<String, Object>> uploadVideo(String url, String exercise, String token) {
        org.springframework.util.MultiValueMap<String, Object> body = new org.springframework.util.LinkedMultiValueMap<>();
        byte[] bytes = "\0\0\0\u0018ftypisom-filler-bytes".getBytes(java.nio.charset.StandardCharsets.ISO_8859_1);
        body.add("file", new org.springframework.http.HttpEntity<>(new org.springframework.core.io.ByteArrayResource(bytes) {
            @Override
            public String getFilename() {
                return "clip.mp4";
            }
        }));
        body.add("exerciseName", exercise);
        org.springframework.http.HttpHeaders headers = new org.springframework.http.HttpHeaders();
        headers.setBearerAuth(token);
        headers.setContentType(org.springframework.http.MediaType.MULTIPART_FORM_DATA);
        return rest.exchange(url, org.springframework.http.HttpMethod.POST, new org.springframework.http.HttpEntity<>(body, headers), MAP);
    }

    @Test
    void paymentsReportsAndReviewsNotify() throws Exception {
        subscribe(client, CLIENT_PHONE);
        subscribe(trainer, TRAINER_LAPTOP);

        post("/api/payments", Map.of("clientId", clientId, "amount", 20, "concept", "Sesión extra"), trainer);
        assertThat(waitFor(CLIENT_PHONE, 1).get(0).payload()).contains("Nuevo pago pendiente", "20,00");

        Long paymentId = jdbc.queryForObject("SELECT MAX(id) FROM payments WHERE client_id = ?", Long.class, clientId);
        post("/api/payments/me/" + paymentId + "/bizum", Map.of("phone", "612345678"), client);
        assertThat(waitFor(TRAINER_LAPTOP, 1).get(0).payload()).contains("Pago recibido", "Bizum");

        submitReport(client, 70.5, "ok", 4);
        assertThat(waitFor(TRAINER_LAPTOP, 2).get(1).payload()).contains("Nuevo seguimiento", "/trainer/reports");

        // Review due (Premium: every 7 days) → reminder to the client.
        jdbc.update("UPDATE subscriptions SET start_date = ? WHERE client_id = ?", LocalDate.now().minusDays(8), clientId);
        jdbc.update("DELETE FROM weekly_reports WHERE client_id = ?", clientId);
        dailyJobs.run(LocalDate.now());
        // Client phone: new charge, payment received (a push now, not an email) and the review reminder.
        assertThat(waitFor(CLIENT_PHONE, 3).stream().map(Sent::payload))
                .anyMatch(p -> p.contains("Pago recibido"))
                .anyMatch(p -> p.contains("Toca revisión"));
    }

    @Test
    void overduePaymentReminderAndGoneSubscriptionsAreRemoved() throws Exception {
        subscribe(client, OLD_PHONE);
        GONE.add(OLD_PHONE);
        jdbc.update("UPDATE payments SET due_date = ? WHERE client_id = ?", LocalDate.now().minusDays(3), clientId);

        dailyJobs.run(LocalDate.now());

        assertThat(waitFor(OLD_PHONE, 1).get(0).payload()).contains("pago vencido", "3 días");
        for (int i = 0; i < 30 && count("SELECT COUNT(*) FROM push_subscriptions") > 0; i++) Thread.sleep(100);
        assertThat(count("SELECT COUNT(*) FROM push_subscriptions")).isZero();
    }

    @Test
    void onlyThePushServicesOfTheBrowsers_canBeSubscribed() {
        for (String endpoint : List.of("https://push.example/client-phone", "https://169.254.169.254/latest/meta-data",
                "https://localhost/internal", "https://10.0.0.5/admin", "https://fcm.googleapis.com.evil.example/x",
                "https://evil.example/fcm.googleapis.com", "https://fcm.googleapis.com:8443/fcm/send/x",
                "https://user@fcm.googleapis.com/fcm/send/x", "http://fcm.googleapis.com/fcm/send/x")) {
            ResponseEntity<Map<String, Object>> r = post("/api/push/subscriptions", Map.of(
                    "endpoint", endpoint, "keys", Map.of("p256dh", P256DH, "auth", AUTH)), client);
            assertThat(r.getStatusCode()).as(endpoint).isEqualTo(HttpStatus.CONFLICT);
            assertThat((String) r.getBody().get("message")).startsWith("Suscripción push no válida");
        }
        assertThat(count("SELECT COUNT(*) FROM push_subscriptions")).isZero();

        // Edge (Windows) and the other FCM host Chrome hands out are fine.
        subscribe(client, "https://wns2-par02p.notify.windows.com/w/?token=abc");
        subscribe(client, "https://jmt17.google.com/fcm/send/abc");
    }

    @Test
    void subscriptionsSavedBeforeTheCheck_areNeverContacted() {
        subscribe(client, CLIENT_PHONE);
        Long userId = jdbc.queryForObject("SELECT user_id FROM clients WHERE id = ?", Long.class, clientId);
        jdbc.update("INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, failure_count, created_at) "
                + "VALUES (?, ?, ?, ?, 0, CURRENT_TIMESTAMP)", userId, "https://10.0.0.5/internal", P256DH, AUTH);

        assertThat(post("/api/push/test", Map.of(), client).getBody().get("delivered")).isEqualTo(1);

        assertThat(SENT).extracting(Sent::endpoint).contains(CLIENT_PHONE).doesNotContain("https://10.0.0.5/internal");
        // Skipped, not deleted.
        assertThat(count("SELECT COUNT(*) FROM push_subscriptions WHERE endpoint = 'https://10.0.0.5/internal'")).isEqualTo(1);
    }

    @Test
    void testNotificationEndpoint() {
        subscribe(client, CLIENT_PHONE);
        assertThat(post("/api/push/test", Map.of(), client).getBody().get("delivered")).isEqualTo(1);
    }
}
