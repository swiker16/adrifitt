# Backend image for production (deploy/hetzner/docker-compose.yml). Multi-arch base images: it builds the
# same on x86 (Hetzner CX) and Arm (Hetzner CAX).
# Maven comes in the image (same version as mvnw): the wrapper downloading it from Maven Central on every
# CI build got HTTP 429 (rate limited) and broke the image build.
FROM maven:3.9.9-eclipse-temurin-21 AS build
WORKDIR /src
COPY pom.xml ./
COPY src src
# The Maven repository lives in a BuildKit cache, so the next builds don't download the dependencies again.
# (dependency:go-offline doesn't work here: it tries to resolve snapshot versions that don't exist.)
# Maven Central may rate-limit a burst of downloads (429): retried up to 3 times, a bit later each time.
RUN --mount=type=cache,target=/root/.m2 \
    for i in 1 2 3; do mvn -B -ntp -q -DskipTests package && break; [ "$i" = 3 ] && exit 1; sleep $((i * 20)); done \
    && cp target/adrifit-backend-*-SNAPSHOT.jar /app.jar

FROM eclipse-temurin:21-jre
# Links the image in GitHub's registry (GHCR) to the repository: without it the CI token can't publish it.
LABEL org.opencontainers.image.source="https://github.com/swiker16/adrifitt" \
      org.opencontainers.image.description="AdriFitt backend"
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
