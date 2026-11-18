package com.adrifit.backend.privacy;

import com.adrifit.backend.common.storage.FileStorageService;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.SerializationFeature;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.sql.Clob;
import java.sql.ResultSet;
import java.sql.ResultSetMetaData;
import java.sql.SQLException;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * Right of access and portability (GDPR art. 15 and 20): a ZIP with everything stored about a client, in a
 * structured, machine-readable format ({@code datos.json}) plus his files (progress and questionnaire photos,
 * blood tests, technique videos, profile picture).
 *
 * <p>Generic on purpose: every table with a {@code client_id} column goes in, so data added by future modules is
 * exported without touching this class. Secrets (password and token hashes) are left out.
 */
@Service
public class DataExportService {

    private static final Logger log = LoggerFactory.getLogger(DataExportService.class);
    private static final Pattern IDENTIFIER = Pattern.compile("[a-z0-9_]+");
    /** Columns never exported (credentials, internal tokens) or exported as a file instead. */
    private static final Set<String> HIDDEN_COLUMNS = Set.of("password", "photo_base64", "questionnaire_token_hash",
            "activation_token_hash", "reset_token_hash", "webauthn_user_handle", "token_version", "sandbox",
            "endpoint", "p256dh", "auth", "credential_id", "public_key_cose", "signature_count");

    private final JdbcTemplate jdbc;
    private final FileStorageService storage;
    private final ObjectMapper json;
    private final Clock clock;

    public DataExportService(JdbcTemplate jdbc, FileStorageService storage, ObjectMapper objectMapper, Clock clock) {
        this.jdbc = jdbc;
        this.storage = storage;
        this.json = objectMapper.copy().enable(SerializationFeature.INDENT_OUTPUT);
        this.clock = clock;
    }

    /** Everything about the client, read before the download starts (files are streamed afterwards). */
    public Export collect(long clientId, long userId) {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("generadoEl", Instant.now(clock).toString());
        data.put("descripcion", "Copia de tus datos personales en AdriFitt (art. 15 y 20 RGPD).");

        List<FileRef> files = new ArrayList<>();
        List<Map<String, Object>> client = rows("SELECT * FROM clients WHERE id = ?", clientId);
        data.put("usuario", first(rows("SELECT * FROM users WHERE id = ?", userId)));
        data.put("cliente", first(client));
        jdbc.query("SELECT photo_base64 FROM clients WHERE id = ?", rs -> {
            String photo = rs.getString(1);
            if (photo != null && photo.startsWith("data:") && photo.contains(";base64,")) {
                String type = photo.substring(5, photo.indexOf(';'));
                files.add(FileRef.inline("archivos/foto-perfil" + extension(type),
                        Base64.getDecoder().decode(photo.substring(photo.indexOf(',') + 1))));
            }
        }, clientId);

        Map<String, Object> tables = new TreeMap<>();
        for (String table : tablesWithClientId()) {
            if (table.equals("clients")) {
                continue;
            }
            List<Map<String, Object>> rows = rows("SELECT * FROM " + table + " WHERE client_id = ?", clientId);
            if (!rows.isEmpty()) {
                tables.put(table, rows);
                collectFiles(table, rows, files);
            }
        }
        // Rows that hang from the client's rows instead of having client_id.
        child(tables, files, "workout_log_sets", "log_id", "workout_logs", clientId);
        child(tables, files, "lead_photos", "lead_id", "leads", clientId);
        // Before he was a client (same e-mail, same space): earlier requests and the e-mails sent to him.
        String sameAddress = "LOWER(%s) = (SELECT LOWER(u.email) FROM users u WHERE u.id = ?) "
                + "AND sandbox = (SELECT c.sandbox FROM clients c WHERE c.id = ?)";
        List<Map<String, Object>> earlierLeads = rows("SELECT * FROM leads WHERE client_id IS NULL AND "
                + sameAddress.formatted("email"), userId, clientId);
        if (!earlierLeads.isEmpty()) {
            tables.put("leads_anteriores", earlierLeads);
            for (Map<String, Object> lead : earlierLeads) {
                List<Map<String, Object>> photos = rows("SELECT * FROM lead_photos WHERE lead_id = ?", lead.get("id"));
                collectFiles("lead_photos", photos, files);
            }
        }
        List<Map<String, Object>> earlierEmails = rows("SELECT * FROM email_messages WHERE client_id IS NULL AND "
                + sameAddress.formatted("to_address"), userId, clientId);
        if (!earlierEmails.isEmpty()) {
            tables.put("email_messages_anteriores", earlierEmails);
        }
        // His devices: notifications and passkeys (without keys or endpoints).
        for (String table : List.of("push_subscriptions", "passkey_credentials")) {
            List<Map<String, Object>> rows = tableExists(table) ? rows("SELECT * FROM " + table + " WHERE user_id = ?", userId) : List.of();
            if (!rows.isEmpty()) {
                tables.put(table, rows);
            }
        }
        data.put("tablas", tables);
        return new Export(data, files);
    }

    /** Writes the ZIP: README, datos.json and the files (a file that can't be read is listed in the README). */
    public void write(Export export, OutputStream out) throws IOException {
        List<String> missing = new ArrayList<>();
        try (ZipOutputStream zip = new ZipOutputStream(out, StandardCharsets.UTF_8)) {
            zip.putNextEntry(new ZipEntry("datos.json"));
            zip.write(json.writeValueAsBytes(export.data()));
            zip.closeEntry();
            for (FileRef f : export.files()) {
                if (f.inline() != null) {
                    zip.putNextEntry(new ZipEntry(f.path()));
                    zip.write(f.inline());
                    zip.closeEntry();
                    continue;
                }
                try (InputStream in = storage.load(f.storageKey())) {
                    zip.putNextEntry(new ZipEntry(f.path()));
                    in.transferTo(zip);
                    zip.closeEntry();
                } catch (IOException | RuntimeException e) {
                    log.warn("Data export: file {} could not be added: {}", f.path(), e.getMessage());
                    missing.add(f.path());
                }
            }
            zip.putNextEntry(new ZipEntry("LEEME.txt"));
            zip.write(readme(export, missing).getBytes(StandardCharsets.UTF_8));
            zip.closeEntry();
        }
    }

    private void child(Map<String, Object> tables, List<FileRef> files, String table, String fk, String parent, long clientId) {
        if (!tablesWithClientId().contains(parent) || !tableExists(table)) {
            return;
        }
        List<Map<String, Object>> rows;
        try {
            rows = rows("SELECT t.* FROM " + table + " t WHERE t." + fk
                    + " IN (SELECT p.id FROM " + parent + " p WHERE p.client_id = ?)", clientId);
        } catch (org.springframework.dao.DataAccessException e) {
            // A renamed column must not leave the client without his export: the rest still goes.
            log.error("Data export: {} could not be read: {}", table, e.getMessage());
            return;
        }
        if (!rows.isEmpty()) {
            tables.put(table, rows);
            collectFiles(table, rows, files);
        }
    }

    private static void collectFiles(String table, List<Map<String, Object>> rows, List<FileRef> files) {
        for (Map<String, Object> row : rows) {
            Object key = row.get("storage_key");
            if (key instanceof String k && !k.isBlank()) {
                String name = k.substring(k.lastIndexOf('/') + 1);
                files.add(FileRef.stored("archivos/" + table + "/" + row.get("id") + "-" + name, k));
            }
        }
    }

    private List<String> tablesWithClientId() {
        return jdbc.queryForList("SELECT DISTINCT LOWER(c.table_name) FROM information_schema.columns c "
                        + "JOIN information_schema.tables t ON t.table_name = c.table_name AND t.table_schema = c.table_schema "
                        + "WHERE UPPER(c.column_name) = 'CLIENT_ID' AND UPPER(c.table_schema) = UPPER(CURRENT_SCHEMA) "
                        + "AND UPPER(t.table_type) IN ('BASE TABLE', 'TABLE')", String.class)
                .stream().filter(t -> IDENTIFIER.matcher(t).matches()).sorted().toList();
    }

    private boolean tableExists(String table) {
        Integer n = jdbc.queryForObject("SELECT COUNT(*) FROM information_schema.tables WHERE LOWER(table_name) = ? "
                + "AND UPPER(table_schema) = UPPER(CURRENT_SCHEMA)", Integer.class, table);
        return n != null && n > 0;
    }

    private List<Map<String, Object>> rows(String sql, Object... args) {
        return jdbc.query(sql, (rs, i) -> row(rs), args);
    }

    private static Map<String, Object> row(ResultSet rs) throws SQLException {
        ResultSetMetaData md = rs.getMetaData();
        Map<String, Object> row = new LinkedHashMap<>();
        for (int c = 1; c <= md.getColumnCount(); c++) {
            String name = md.getColumnLabel(c).toLowerCase(Locale.ROOT);
            if (!HIDDEN_COLUMNS.contains(name)) {
                row.put(name, value(rs.getObject(c)));
            }
        }
        return row;
    }

    /** JSON-friendly values: dates as ISO text, large texts as text, binary data left out. */
    private static Object value(Object v) throws SQLException {
        if (v == null || v instanceof String || v instanceof Number || v instanceof Boolean) {
            return v;
        }
        if (v instanceof java.sql.Timestamp t) {
            return t.toInstant().toString();
        }
        if (v instanceof java.sql.Date d) {
            return d.toLocalDate().toString();
        }
        if (v instanceof Clob clob) {
            return clob.getSubString(1, (int) Math.min(Integer.MAX_VALUE, clob.length()));
        }
        if (v instanceof byte[]) {
            return null;
        }
        return v.toString();
    }

    private static Object first(List<Map<String, Object>> rows) {
        return rows.isEmpty() ? null : rows.get(0);
    }

    private static String extension(String contentType) {
        return switch (contentType == null ? "" : contentType.toLowerCase(Locale.ROOT)) {
            case "image/png" -> ".png";
            case "image/webp" -> ".webp";
            case "image/gif" -> ".gif";
            default -> ".jpg";
        };
    }

    @SuppressWarnings("unchecked")
    private static String readme(Export export, List<String> missing) {
        Map<String, Object> tables = (Map<String, Object>) export.data().get("tablas");
        StringBuilder sb = new StringBuilder()
                .append("COPIA DE TUS DATOS EN ADRIFITT\r\n")
                .append("Generada el ").append(export.data().get("generadoEl")).append(" (hora UTC)\r\n\r\n")
                .append("Este archivo contiene todos los datos personales que AdriFitt guarda sobre ti, conforme a los\r\n")
                .append("artículos 15 (derecho de acceso) y 20 (derecho a la portabilidad) del RGPD.\r\n\r\n")
                .append("- datos.json: tus datos en formato estructurado (JSON), legible por cualquier programa.\r\n")
                .append("    usuario: tu cuenta (sin la contraseña).\r\n")
                .append("    cliente: tu ficha.\r\n")
                .append("    tablas: cada apartado de la app con tus registros:\r\n");
        tables.forEach((name, rows) -> sb.append("      · ").append(name).append(" (")
                .append(((List<?>) rows).size()).append(")\r\n"));
        sb.append("- archivos/: tus fotos, analíticas, vídeos y demás archivos, por apartado.\r\n");
        if (!missing.isEmpty()) {
            sb.append("\r\nNo se han podido incluir estos archivos (pídeselos a tu entrenador):\r\n");
            missing.forEach(m -> sb.append("  ").append(m).append("\r\n"));
        }
        sb.append("\r\nSi algún dato no es correcto puedes pedir que se rectifique, y también que se borren todos tus datos,\r\n")
                .append("desde Ajustes → Privacidad y datos en la app o escribiendo a tu entrenador.\r\n");
        return sb.toString();
    }

    public record Export(Map<String, Object> data, List<FileRef> files) {
    }

    public record FileRef(String path, String storageKey, byte[] inline) {
        static FileRef stored(String path, String key) {
            return new FileRef(path, key, null);
        }

        static FileRef inline(String path, byte[] content) {
            return new FileRef(path, null, content);
        }
    }
}
