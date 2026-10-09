package com.adrifit.backend.message;

import static org.assertj.core.api.Assertions.assertThat;

import com.adrifit.backend.message.stream.ChatStreamHub;
import com.adrifit.backend.support.AbstractIntegrationTest;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;

/**
 * Chat in real time: the tests open the real event stream ({@code GET /api/messages/stream}) over HTTP
 * and read what arrives (SseClient), as the app's EventSource does.
 */
class ChatStreamIT extends AbstractIntegrationTest {

    private static final String TEST_TRAINER = "trainer-pruebas-chat";
    private static final String TEST_PASSWORD = "pruebas-chat-123";

    @LocalServerPort
    private int port;

    @Autowired
    private ChatStreamHub hub;

    @Autowired
    private ObjectMapper json;

    private final List<SseClient> streams = new ArrayList<>();
    private String trainer;

    @BeforeEach
    void setUp() {
        trainer = trainerToken();
    }

    @AfterEach
    void closeStreams() throws InterruptedException {
        streams.forEach(SseClient::close);
        // The server notices on its next ping (1 s in the tests): the next test starts with nobody connected.
        for (int i = 0; i < 160 && hub.openStreams() > 0; i++) {
            Thread.sleep(50);
        }
        assertThat(hub.openStreams()).as("streams still open after the test").isZero();
    }

    @Test
    void clientMessage_reachesTheTrainerAtOnce_andReadReceiptsGoBack() throws Exception {
        Long clientId = createClient(trainer, "ana", "ana@mail.com", "ana12345", "Premium");
        String client = login("ana", "ana12345");
        SseClient trainerStream = stream(trainer);
        SseClient clientStream = stream(client);

        assertThat(post("/api/messages/me", Map.of("content", "¿Puedo cambiar el arroz?"), client).getStatusCode())
                .isEqualTo(HttpStatus.CREATED);
        Map<String, Object> received = data(trainerStream.next("message"));
        assertThat(received).containsEntry("content", "¿Puedo cambiar el arroz?").containsEntry("senderRole", "CLIENT");
        assertThat(((Number) received.get("clientId")).longValue()).isEqualTo(clientId);
        assertThat(received.get("readAt")).isNull();
        // the sender's other devices get it too
        assertThat(data(clientStream.next("message"))).containsEntry("content", "¿Puedo cambiar el arroz?");

        // The trainer opens the conversation: the client sees "Leído"
        assertThat(post("/api/messages/clients/" + clientId + "/read", Map.of(), trainer).getStatusCode())
                .isEqualTo(HttpStatus.NO_CONTENT);
        Map<String, Object> read = data(clientStream.next("read"));
        assertThat(read).containsEntry("by", "TRAINER");
        assertThat(((Number) read.get("clientId")).longValue()).isEqualTo(clientId);
        assertThat(read.get("readAt")).isNotNull();
        // nothing new to read: no event
        post("/api/messages/clients/" + clientId + "/read", Map.of(), trainer);
        clientStream.expectNone("read", 400);

        assertThat(post("/api/messages/clients/" + clientId, Map.of("content", "Sí, por patata"), trainer).getStatusCode())
                .isEqualTo(HttpStatus.CREATED);
        assertThat(data(clientStream.next("message"))).containsEntry("content", "Sí, por patata").containsEntry("senderRole", "TRAINER");
        post("/api/messages/me/read", Map.of(), client);
        // (the trainer's own read went to his other devices before)
        assertThat(data(trainerStream.next("read", "CLIENT"))).containsEntry("by", "CLIENT");
    }

    @Test
    void typingGoesToTheOtherSideOnly_andIsNeverStored() throws Exception {
        Long clientId = createClient(trainer, "ana", "ana@mail.com", "ana12345", "Premium");
        String client = login("ana", "ana12345");
        SseClient trainerStream = stream(trainer);
        SseClient clientStream = stream(client);

        assertThat(post("/api/messages/typing", Map.of(), client).getStatusCode()).isEqualTo(HttpStatus.NO_CONTENT);
        Map<String, Object> typing = data(trainerStream.next("typing"));
        assertThat(typing).containsEntry("role", "CLIENT").containsEntry("typing", true);
        assertThat(((Number) typing.get("clientId")).longValue()).isEqualTo(clientId);

        assertThat(post("/api/messages/typing", Map.of("clientId", clientId, "typing", false), trainer).getStatusCode())
                .isEqualTo(HttpStatus.NO_CONTENT);
        assertThat(data(clientStream.next("typing"))).containsEntry("role", "TRAINER").containsEntry("typing", false);
        // Nobody gets his own "escribiendo…"
        clientStream.expectNone("typing", 400);
        trainerStream.expectNone("typing", 100);

        assertThat(post("/api/messages/typing", Map.of(), trainer).getStatusCode()).as("the trainer says which conversation")
                .isEqualTo(HttpStatus.CONFLICT);
        assertThat(count("SELECT COUNT(*) FROM messages")).isZero();
    }

    @Test
    void typing_withoutMessagingInThePlan_isNotSent() throws Exception {
        createPlan(trainer, "Sin chat", false, false);
        Long clientId = createClient(trainer, "ana", "ana@mail.com", "ana12345", "Sin chat");
        String client = login("ana", "ana12345");
        SseClient trainerStream = stream(trainer);
        SseClient clientStream = stream(client);

        assertThat(post("/api/messages/typing", Map.of(), client).getStatusCode()).isEqualTo(HttpStatus.NO_CONTENT);
        assertThat(post("/api/messages/typing", Map.of("clientId", clientId), trainer).getStatusCode())
                .isEqualTo(HttpStatus.NO_CONTENT);
        trainerStream.expectNone("typing", 400);
        clientStream.expectNone("typing", 100);
    }

    @Test
    void presence_onlineWhileTheAppIsOpen_thenLastSeen() throws Exception {
        Long clientId = createClient(trainer, "ana", "ana@mail.com", "ana12345", "Premium");
        String client = login("ana", "ana12345");

        SseClient trainerStream = stream(trainer);
        SseClient clientStream = open(client);
        // The client learns at once that the trainer is connected…
        assertThat(data(clientStream.next("ready"))).containsEntry("trainerOnline", true);
        assertThat(get("/api/messages/me", client).getBody()).containsEntry("trainerOnline", true);
        // …and the trainer that the client just connected
        Map<String, Object> online = data(trainerStream.next("presence"));
        assertThat(online).containsEntry("role", "CLIENT").containsEntry("online", true);
        assertThat(((Number) online.get("clientId")).longValue()).isEqualTo(clientId);
        assertThat(get("/api/messages/clients/" + clientId, trainer).getBody()).containsEntry("clientOnline", true);
        assertThat(getList("/api/messages/conversations", trainer).getBody().get(0)).containsEntry("online", true);

        // A trainer connecting later gets the clients already online in "ready"
        SseClient secondTab = open(trainer);
        assertThat(data(secondTab.next("ready")).get("onlineClientIds").toString()).isEqualTo("[" + clientId + "]");

        clientStream.close();
        Map<String, Object> offline = data(trainerStream.next("presence", "\"online\":false"));
        assertThat(offline).containsEntry("role", "CLIENT");
        assertThat(offline.get("lastSeenAt")).isNotNull();
        Map<String, Object> conversation = get("/api/messages/clients/" + clientId, trainer).getBody();
        assertThat(conversation).containsEntry("clientOnline", false);
        assertThat(conversation.get("clientLastSeenAt")).isNotNull();
        assertThat(getList("/api/messages/conversations", trainer).getBody().get(0).get("lastSeenAt")).isNotNull();

        SseClient clientAgain = stream(client);
        trainerStream.close();
        secondTab.close();
        Map<String, Object> trainerLeft = data(clientAgain.next("presence", "\"online\":false"));
        assertThat(trainerLeft).containsEntry("role", "TRAINER");
        Map<String, Object> mine = get("/api/messages/me", client).getBody();
        assertThat(mine).containsEntry("trainerOnline", false);
        assertThat(mine.get("trainerLastSeenAt")).isNotNull();
    }

    @Test
    void tickets_singleUse_andOnlyWithASession() {
        createClient(trainer, "ana", "ana@mail.com", "ana12345", "Premium");
        String client = login("ana", "ana12345");

        assertThat(rest.exchange("/api/messages/stream-ticket", HttpMethod.POST, new HttpEntity<>(Map.of(), new HttpHeaders()), String.class)
                .getStatusCode()).isEqualTo(HttpStatus.UNAUTHORIZED);
        assertThat(track(SseClient.open(port, null)).status()).isEqualTo(401);
        assertThat(track(SseClient.open(port, "not-a-ticket")).status()).isEqualTo(401);

        ResponseEntity<Map<String, Object>> issued = post("/api/messages/stream-ticket", Map.of(), client);
        assertThat(issued.getStatusCode()).isEqualTo(HttpStatus.OK);
        assertThat(issued.getBody().get("expiresAt")).isNotNull();
        String ticket = (String) issued.getBody().get("ticket");
        SseClient first = track(SseClient.open(port, ticket));
        assertThat(first.status()).isEqualTo(200);
        assertThat(first.contentType()).startsWith("text/event-stream");
        first.next("ready");
        assertThat(track(SseClient.open(port, ticket)).status()).as("a ticket works once").isEqualTo(401);
    }

    @Test
    void newPassword_endsTheOpenStream_andItsPendingTickets() {
        createClient(trainer, "ana", "ana@mail.com", "ana12345", "Premium");
        String client = login("ana", "ana12345");
        SseClient clientStream = stream(client);
        String pendingTicket = (String) post("/api/messages/stream-ticket", Map.of(), client).getBody().get("ticket");

        assertThat(post("/api/auth/change-password", Map.of("currentPassword", "ana12345", "newPassword", "otra-clave-9"), client)
                .getStatusCode()).isEqualTo(HttpStatus.OK);

        assertThat(clientStream.awaitEnd()).as("the stream of the old session is closed").isTrue();
        assertThat(track(SseClient.open(port, pendingTicket)).status()).isEqualTo(401);
        // The new session connects normally
        stream(login("ana", "otra-clave-9"));
    }

    @Test
    void tooManyOpenStreams_closeTheOldest() {
        createClient(trainer, "ana", "ana@mail.com", "ana12345", "Premium");
        String client = login("ana", "ana12345");
        SseClient oldest = stream(client);
        List<SseClient> others = new ArrayList<>();
        for (int i = 0; i < 8; i++) {
            others.add(stream(client));
        }
        assertThat(oldest.awaitEnd()).as("the oldest of 9 streams is closed").isTrue();
        assertThat(hub.openStreams()).isEqualTo(8);
        assertThat(others).noneMatch(SseClient::ended);
    }

    @Test
    void eachSpaceOnlyHearsItsOwnClients() throws Exception {
        if (count("SELECT COUNT(*) FROM users WHERE username = ?", TEST_TRAINER) == 0) {
            jdbc.update("INSERT INTO users (username, email, password, role, must_change_password, sandbox) "
                            + "VALUES (?, ?, ?, 'TRAINER', FALSE, TRUE)",
                    TEST_TRAINER, "pruebas-chat@adrifit.com", passwordEncoder.encode(TEST_PASSWORD));
        }
        String testTrainer = login(TEST_TRAINER, TEST_PASSWORD);
        Long realClient = createClient(trainer, "ana", "ana@mail.com", "ana12345", "Premium");
        Long testClient = createClient(testTrainer, "prueba", "prueba@mail.com", "prueba123", "Premium");
        String real = login("ana", "ana12345");
        String test = login("prueba", "prueba123");

        SseClient realTrainerStream = stream(trainer);
        SseClient testTrainerStream = stream(testTrainer);
        SseClient realStream = stream(real);
        SseClient testStream = stream(test);
        assertThat(data(realTrainerStream.next("presence")).get("clientId")).isEqualTo(realClient.intValue());
        assertThat(data(testTrainerStream.next("presence")).get("clientId")).isEqualTo(testClient.intValue());

        post("/api/messages/me", Map.of("content", "Hola desde la cuenta real"), real);
        post("/api/messages/me", Map.of("content", "Hola desde pruebas"), test);
        post("/api/messages/typing", Map.of(), real);
        assertThat(data(realTrainerStream.next("message"))).containsEntry("content", "Hola desde la cuenta real");
        assertThat(data(testTrainerStream.next("message"))).containsEntry("content", "Hola desde pruebas");
        realTrainerStream.next("typing");
        testTrainerStream.expectNone("message", 400);
        testTrainerStream.expectNone("typing", 100);
        realTrainerStream.expectNone("message", 100);

        // The test trainer can't reach a real client by id, not even with "escribiendo…"
        assertThat(post("/api/messages/typing", Map.of("clientId", realClient), testTrainer).getStatusCode())
                .isEqualTo(HttpStatus.NOT_FOUND);
        assertThat(post("/api/messages/clients/" + realClient + "/read", Map.of(), testTrainer).getStatusCode())
                .isEqualTo(HttpStatus.NOT_FOUND);
        realStream.expectNone("typing", 300);
        assertThat(post("/api/messages/typing", Map.of("clientId", testClient), testTrainer).getStatusCode())
                .isEqualTo(HttpStatus.NO_CONTENT);
        assertThat(data(testStream.next("typing"))).containsEntry("role", "TRAINER");
        // Presence: each client only sees the trainer of his space
        assertThat(get("/api/messages/me", test).getBody()).containsEntry("trainerOnline", true);
        testTrainerStream.close();
        assertThat(data(testStream.next("presence", "\"online\":false"))).containsEntry("role", "TRAINER");
        realStream.expectNone("presence", 300);
        assertThat(get("/api/messages/me", real).getBody()).containsEntry("trainerOnline", true);
    }

    // ── helpers ─────────────────────────────────────────────────────────────

    /** Opens a stream with a fresh ticket and waits for its "ready". */
    private SseClient stream(String token) {
        SseClient s = open(token);
        s.next("ready");
        return s;
    }

    private SseClient open(String token) {
        ResponseEntity<Map<String, Object>> ticket = post("/api/messages/stream-ticket", Map.of(), token);
        assertThat(ticket.getStatusCode()).isEqualTo(HttpStatus.OK);
        SseClient s = track(SseClient.open(port, (String) ticket.getBody().get("ticket")));
        assertThat(s.status()).isEqualTo(200);
        return s;
    }

    private SseClient track(SseClient s) {
        streams.add(s);
        return s;
    }

    @SuppressWarnings("unchecked")
    private Map<String, Object> data(SseClient.Event e) throws Exception {
        return new HashMap<>(json.readValue(e.data(), Map.class));
    }
}
