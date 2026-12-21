# Backend image for production (deploy/hetzner/docker-compose.yml). Multi-arch base images: it builds the
# same on x86 (Hetzner CX) and Arm (Hetzner CAX).
FROM eclipse-temurin:21-jdk AS build
WORKDIR /src
# Dependencies first, so a code change doesn't download them again.
COPY .mvn .mvn
COPY mvnw pom.xml ./
RUN chmod +x mvnw && ./mvnw -B -ntp -q dependency:go-offline
COPY src src
RUN ./mvnw -B -ntp -q -DskipTests package \
    && cp target/adrifit-backend-*-SNAPSHOT.jar /app.jar

FROM eclipse-temurin:21-jre
# UTF-8 locale: without it Java misreads accents in environment variables (LEGAL_OWNER_NAME, LEGAL_ADDRESS...).
ENV LANG=C.UTF-8 \
    TZ=Europe/Madrid \
    JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=75 -XX:+ExitOnOutOfMemoryError"
RUN groupadd --system app && useradd --system --gid app --home-dir /app app \
    && mkdir -p /app/uploads && chown -R app:app /app
WORKDIR /app
COPY --from=build /app.jar /app/app.jar
USER app
EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/app.jar"]
