# Stage 1: build the Spring Boot jar using Java 17 and Maven
FROM maven:3.9-eclipse-temurin-17 AS build
WORKDIR /app

# Download Maven dependencies first so Docker caches them across code edits
COPY pom.xml .
RUN mvn dependency:go-offline -B

# Copy Java source code and build the executable jar
COPY src ./src
RUN mvn package -DskipTests -B

# Stage 2: run the jar in a lightweight Java 17 runtime as a non-root user
FROM eclipse-temurin:17-jre
WORKDIR /app

# Create a non-root user to run the backend safely
RUN addgroup --system appgroup && adduser --system --ingroup appgroup appuser

# Copy only the built jar from Stage 1
COPY --from=build /app/target/simple-rag-1.0-SNAPSHOT.jar app.jar
USER appuser

# Internal container port only (kept private behind Caddy in docker-compose)
EXPOSE 8080

# Headless mode lets ImageIO strip image metadata without a display server
ENTRYPOINT ["java", "-Djava.awt.headless=true", "-jar", "app.jar"]