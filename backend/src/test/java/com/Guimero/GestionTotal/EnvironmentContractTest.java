package com.Guimero.GestionTotal;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Map;
import java.util.Properties;
import javax.xml.parsers.DocumentBuilderFactory;
import javax.xml.xpath.XPathFactory;
import org.junit.jupiter.api.Test;
import org.springframework.core.env.MapPropertySource;
import org.springframework.core.env.MutablePropertySources;
import org.springframework.core.env.PropertiesPropertySource;
import org.springframework.core.env.PropertySourcesPropertyResolver;
import org.w3c.dom.Document;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;

/** Explicit public sources only; no StandardEnvironment, Spring context, DB or SMTP. */
class EnvironmentContractTest {

    @Test
    void mainFrontendUrlResolvesBothConsumersWithExistingLocalFallbackAndLocalOverride() throws IOException {
        Properties main = properties("src/main/resources/application.properties");
        for (Map<String, Object> variables : List.of(Map.<String, Object>of(),
                Map.<String, Object>of("FRONTEND_URL", "http://localhost:4300"))) {
            MutablePropertySources sources = new MutablePropertySources();
            sources.addLast(new MapPropertySource("explicit-local-variables", variables));
            sources.addLast(new PropertiesPropertySource("main-only", main));
            var resolver = new PropertySourcesPropertyResolver(sources);
            String expected = (String) variables.getOrDefault("FRONTEND_URL", "http://localhost:4200");
            assertEquals(expected, resolver.getRequiredProperty("security.cors.allowed-origin"));
            assertEquals(expected, resolver.getRequiredProperty("app.frontend-url"));
        }
    }

    @Test
    void testPropertiesDeclareOwnSyntheticOverridesWithoutMergingMain() throws IOException {
        Properties test = properties("src/test/resources/application.properties");
        assertEquals("jdbc:h2:mem:gestiontotal-test;MODE=MySQL;DB_CLOSE_DELAY=-1", test.getProperty("spring.datasource.url"));
        assertEquals("sa", test.getProperty("spring.datasource.username"));
        assertEquals("", test.getProperty("spring.datasource.password"));
        assertEquals("create-drop", test.getProperty("spring.jpa.hibernate.ddl-auto"));
        assertEquals("false", test.getProperty("spring.jpa.show-sql"));
        assertEquals("false", test.getProperty("spring.jpa.properties.hibernate.format_sql"));
        assertEquals("false", test.getProperty("spring.dotenv.enabled"));
        assertEquals("http://localhost:4200", test.getProperty("security.cors.allowed-origin"));
        assertEquals("01234567890123456789012345678901", test.getProperty("security.jwt.secret"));
        assertEquals("localhost", test.getProperty("spring.mail.host"));
        assertEquals("2525", test.getProperty("spring.mail.port"));
        assertEquals("test-sender@example.com", test.getProperty("spring.mail.username"));
        assertEquals("test-password", test.getProperty("spring.mail.password"));
        assertEquals("test-recipient@example.com", test.getProperty("contact.notification.to"));
        assertFalse(test.containsKey("app.frontend-url"));
        assertFalse(test.containsKey("spring.profiles.active"));
    }

    @Test
    void dotenvIsAbsentFromTestClasspathButProductDependencyAndBothTestExclusionsRemain() throws Exception {
        assertDoesNotThrow(QaBoundary::requireRuntime21);
        assertThrows(ClassNotFoundException.class, () -> Class.forName(
                "me.paulschwarz.springdotenv.DotenvPropertySource", false, getClass().getClassLoader()));
        var factory = DocumentBuilderFactory.newInstance();
        factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
        Document pom;
        try (var input = Files.newInputStream(Path.of("pom.xml"))) {
            pom = factory.newDocumentBuilder().parse(input);
        }
        var xpath = XPathFactory.newInstance().newXPath();
        assertEquals("4.0.0", xpath.evaluate(
                "/project/dependencies/dependency[groupId='me.paulschwarz' and artifactId='spring-dotenv']/version", pom));
        for (String plugin : new String[]{"maven-surefire-plugin", "maven-failsafe-plugin"}) {
            String location = "//plugin[artifactId='" + plugin + "']/configuration";
            assertEquals("me.paulschwarz:spring-dotenv", xpath.evaluate(location
                    + "/classpathDependencyExcludes/classpathDependencyExclude", pom), plugin);
            assertEquals("false", xpath.evaluate(location + "/enablePropertiesElement", pom), plugin);
        }
    }

    private Properties properties(String file) throws IOException {
        Properties properties = new Properties();
        try (var input = Files.newInputStream(Path.of(file))) {
            properties.load(input);
        }
        return properties;
    }
}
