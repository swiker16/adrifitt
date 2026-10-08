package db.migration;

import com.adrifit.backend.email.service.EmailSecrets;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.Statement;
import java.util.LinkedHashMap;
import java.util.Map;
import org.flywaydb.core.api.migration.BaseJavaMigration;
import org.flywaydb.core.api.migration.Context;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

/**
 * V20 · The copies of the e-mails already in the outbox lose the links that let someone in (new
 * password, account activation, questionnaire) and the temporary passwords, like every new e-mail
 * since this version (EmailSecrets). Only those parts change; the rest of each e-mail stays. Done in
 * Java so PostgreSQL and H2 apply the very same replacement.
 */
public class V20__hide_links_in_stored_emails extends BaseJavaMigration {

    private static final Logger log = LoggerFactory.getLogger(V20__hide_links_in_stored_emails.class);

    @Override
    public void migrate(Context context) throws Exception {
        Connection c = context.getConnection();
        Map<Long, String> changed = new LinkedHashMap<>();
        try (Statement st = c.createStatement();
             ResultSet rs = st.executeQuery("SELECT id, html_body FROM email_messages "
                     + "WHERE html_body LIKE '%/restablecer/%' OR html_body LIKE '%/activar/%' "
                     + "OR html_body LIKE '%/cuestionario/%' OR html_body LIKE '%temporal: <strong>%'")) {
            while (rs.next()) {
                String html = rs.getString(2);
                String hidden = EmailSecrets.hide(html);
                if (!hidden.equals(html)) {
                    changed.put(rs.getLong(1), hidden);
                }
            }
        }
        if (changed.isEmpty()) {
            return;
        }
        try (PreparedStatement update = c.prepareStatement("UPDATE email_messages SET html_body = ? WHERE id = ?")) {
            for (Map.Entry<Long, String> e : changed.entrySet()) {
                update.setString(1, e.getValue());
                update.setLong(2, e.getKey());
                update.addBatch();
            }
            update.executeBatch();
        }
        log.info("Outbox: links and temporary passwords hidden in {} stored e-mail(s)", changed.size());
    }
}
