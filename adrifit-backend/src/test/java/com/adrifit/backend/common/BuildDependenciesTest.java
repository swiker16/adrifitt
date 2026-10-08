package com.adrifit.backend.common;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import javax.xml.parsers.DocumentBuilderFactory;
import org.bouncycastle.jce.provider.BouncyCastleProvider;
import org.junit.jupiter.api.Test;
import org.springframework.boot.SpringBootVersion;
import org.w3c.dom.Element;
import org.w3c.dom.Node;

/**
 * Library versions with known fixes, and what ends up in the production jar: H2 is a test dependency
 * that only the Maven profile "h2" (local demo without PostgreSQL) adds at runtime.
 */
class BuildDependenciesTest {

    @Test
    void springBoot_isAtLeastTheLast35Patch() {
        assertThat(isAtLeast(SpringBootVersion.getVersion(), 3, 5, 16))
                .as("Spring Boot %s", SpringBootVersion.getVersion()).isTrue();
    }

    @Test
    void bouncyCastle_isAtLeast_1_79() {
        String version = new BouncyCastleProvider().getVersionStr();
        assertThat(isAtLeast(version, 1, 79)).as("bcprov %s", version).isTrue();
    }

    @Test
    void h2_isTestScoped_andOnlyTheH2ProfileAddsItAtRuntime() throws Exception {
        Path pom = Path.of(System.getProperty("basedir", "."), "pom.xml");
        Element project = DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(pom.toFile()).getDocumentElement();

        assertThat(scopesOf(child(project, "dependencies"), "h2")).as("H2 in the main dependencies").containsExactly("test");

        Element h2Profile = null;
        for (Element profile : children(child(project, "profiles"), "profile")) {
            if ("h2".equals(text(profile, "id"))) h2Profile = profile;
        }
        assertThat(h2Profile).as("Maven profile h2").isNotNull();
        assertThat(scopesOf(child(h2Profile, "dependencies"), "h2")).as("H2 in the h2 profile").containsExactly("runtime");
        // Its own jar name, so a production build never reuses the jar that has H2 inside.
        assertThat(text(child(h2Profile, "build"), "finalName")).endsWith("-h2");
    }

    @Test
    void isAtLeast_comparesNumerically() {
        assertThat(isAtLeast("1.86", 1, 79)).isTrue();
        assertThat(isAtLeast("1.79", 1, 79)).isTrue();
        assertThat(isAtLeast("1.78.1", 1, 79)).isFalse();
        assertThat(isAtLeast("3.5.16", 3, 5, 16)).isTrue();
        assertThat(isAtLeast("3.5.9", 3, 5, 16)).isFalse();
        assertThat(isAtLeast("4.0.0", 3, 5, 16)).isTrue();
    }

    // ── helpers ─────────────────────────────────────────────────────────────

    /** "3.5.16", "1.86" or "1.85.2" compared part by part with the minimum; missing parts count as 0. */
    static boolean isAtLeast(String version, int... min) {
        String[] parts = version.split("[.\\-]");
        for (int i = 0; i < min.length; i++) {
            int value = i < parts.length && parts[i].matches("\\d+") ? Integer.parseInt(parts[i]) : 0;
            if (value != min[i]) return value > min[i];
        }
        return true;
    }

    private static List<String> scopesOf(Element dependencies, String artifactId) {
        List<String> scopes = new ArrayList<>();
        for (Element dependency : children(dependencies, "dependency")) {
            if (artifactId.equals(text(dependency, "artifactId"))) {
                String scope = text(dependency, "scope");
                scopes.add(scope == null ? "compile" : scope);
            }
        }
        return scopes;
    }

    private static Element child(Element parent, String name) {
        List<Element> found = children(parent, name);
        assertThat(found).as("<%s> in <%s>", name, parent.getTagName()).hasSize(1);
        return found.get(0);
    }

    private static List<Element> children(Element parent, String name) {
        List<Element> found = new ArrayList<>();
        for (Node n = parent.getFirstChild(); n != null; n = n.getNextSibling()) {
            if (n instanceof Element e && e.getTagName().equals(name)) found.add(e);
        }
        return found;
    }

    private static String text(Element parent, String name) {
        List<Element> found = children(parent, name);
        return found.isEmpty() ? null : found.get(0).getTextContent().trim();
    }
}
