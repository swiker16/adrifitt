# syntax=docker/dockerfile:1.7
# AdriFitt backend: built here (no JDK or Maven needed on the server) and run with only a JRE, as a
# non-root user. Used by deploy/docker-compose.yml.

FROM eclipse-temurin:21-jdk AS build
WORKDIR /src
COPY .mvn .mvn
COPY mvnw pom.xml ./
RUN chmod +x mvnw
COPY src src
# Tests run in GitHub (CI); here only the production jar (without H2). The Maven cache is kept between
# builds, so dependencies are only downloaded the first time. (No dependency:go-offline: it resolves
# version ranges differently from the real build and fails.)
RUN --mount=type=cache,target=/root/.m2 ./mvnw -B -ntp -q -DskipTests package \
 && cp target/adrifit-backend-0.0.1-SNAPSHOT.jar /app.jar

FROM eclipse-temurin:21-jre
RUN apt-get update \
 && apt-get install -y --no-install-recommends curl \
 && rm -rf /var/lib/apt/lists/* \
 && useradd --system --uid 10001 --home-dir /app --shell /usr/sbin/nologin adrifit \
 && mkdir -p /app/uploads && chown -R adrifit /app
WORKDIR /app
COPY --from=build /app.jar /app/app.jar
USER adrifit
# Heap = 65 % of the container memory limit (mem_limit in the compose file); exits on OutOfMemory so
# Docker restarts it instead of leaving it half alive. UTF-8 so accents in the variables read well.
ENV JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=65 -XX:+ExitOnOutOfMemoryError" \
    LANG=C.UTF-8 \
    TZ=Europe/Madrid \
    STORAGE_BASE_DIR=/app/uploads
EXPOSE 8080
# The first start loads the food catalog (~180 000 products): a few minutes before it answers.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10m --retries=5 \
  CMD curl -fsS -o /dev/null http://localhost:8080/api/public/foods/dataset/info || exit 1
ENTRYPOINT ["java", "-jar", "/app/app.jar"]
