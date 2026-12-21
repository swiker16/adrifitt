# Backend image for production (deploy/hetzner/docker-compose.yml). Multi-arch base images: it builds the
# same on x86 (Hetzner CX) and Arm (Hetzner CAX).
FROM eclipse-temurin:21-jdk AS build
WORKDIR /src
COPY .mvn .mvn
COPY mvnw pom.xml ./
COPY src src
# The Maven repository lives in a BuildKit cache, so the next builds don't download the dependencies again.
# (dependency:go-offline doesn't work here: it tries to resolve snapshot versions that don't exist.)
RUN --mount=type=cache,target=/root/.m2 chmod +x mvnw \
    && ./mvnw -B -ntp -q -DskipTests package \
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
