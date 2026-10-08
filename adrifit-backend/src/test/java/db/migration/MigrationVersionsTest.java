package db.migration;

import static org.assertj.core.api.Assertions.assertThat;

import java.io.IOException;
import java.util.Set;
import java.util.TreeSet;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;
import org.springframework.core.io.Resource;
import org.springframework.core.io.support.PathMatchingResourcePatternResolver;

/**
 * Migration numbers only go up. A database that already has a higher version refuses to start when a
 * lower, unapplied one shows up (Flyway, outOfOrder off), and the IT can't see it: H2 starts empty.
 */
class MigrationVersionsTest {

    /** Numbers skipped while higher ones were already written (V22, V23; V26): never to be used. */
    private static final Set<Integer> SKIPPED = Set.of(21, 25);

    private static final Pattern VERSION = Pattern.compile("^V(\\d+)__");

    @Test
    void skippedVersions_areNeverUsed() throws IOException {
        Set<Integer> versions = new TreeSet<>();
        // SQL files and compiled Java migrations both end up in db/migration on the classpath.
        for (Resource r : new PathMatchingResourcePatternResolver().getResources("classpath*:db/migration/V*__*")) {
            Matcher m = VERSION.matcher(r.getFilename());
            if (m.find()) versions.add(Integer.parseInt(m.group(1)));
        }
        assertThat(versions).as("scanned migrations").contains(1, 17, 20, 22, 23, 26);
        assertThat(versions)
                .as("a skipped version below the highest one; a new migration takes the highest + 1")
                .doesNotContainAnyElementsOf(SKIPPED);
    }
}
