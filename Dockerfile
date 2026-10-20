# Local linux/amd64 only. Public registry manifest pinned; no host env/credentials in build args.
FROM eclipse-temurin:21.0.12_8-jdk-jammy@sha256:4cfc63a7118da9267c17e2c988e1599d83d5d64a3832a760f0e77c7e8f6b29f7 AS tools
WORKDIR /build
COPY ops/local/HealthProbe.java ops/local/MailCapture.java ops/local/SecretMaterializer.java ./
COPY backend/src/main/java/com/Guimero/GestionTotal/Observability/PrivateLogFiles.java backend/src/main/java/com/Guimero/GestionTotal/Observability/OperationalLogMaintenance.java ./
RUN javac --release 21 --add-modules jdk.attach,jdk.httpserver -d /opt/crm/tools HealthProbe.java MailCapture.java SecretMaterializer.java PrivateLogFiles.java OperationalLogMaintenance.java

FROM tools AS build
WORKDIR /build/backend
COPY backend/pom.xml backend/mvnw ./
COPY backend/.mvn/wrapper/maven-wrapper.properties .mvn/wrapper/maven-wrapper.properties
COPY backend/src/main src/main
# Normalize only the image copy of the wrapper, not the checkout. Wrapper pins Maven3.9.16/SHA256.
RUN sed -i 's/\r$//' mvnw && sh ./mvnw --batch-mode --no-transfer-progress package -Dmaven.test.skip=true -DskipTests

FROM eclipse-temurin:21.0.12_8-jdk-jammy@sha256:4cfc63a7118da9267c17e2c988e1599d83d5d64a3832a760f0e77c7e8f6b29f7 AS api
LABEL org.opencontainers.image.title="GestionTotal local API" org.opencontainers.image.version="0.0.1-local"
WORKDIR /opt/crm
COPY --from=build /build/backend/target/GestionTotal-0.0.1-SNAPSHOT.jar app.jar
COPY --from=tools /opt/crm/tools /opt/crm/tools
COPY ops/local/local.properties local.properties
USER 10001:10001
EXPOSE 8080
ENTRYPOINT ["java","-jar","/opt/crm/app.jar"]

FROM eclipse-temurin:21.0.12_8-jdk-jammy@sha256:4cfc63a7118da9267c17e2c988e1599d83d5d64a3832a760f0e77c7e8f6b29f7 AS mail
LABEL org.opencontainers.image.title="GestionTotal local RAM mail capture" org.opencontainers.image.version="1-local"
WORKDIR /opt/crm
COPY --from=tools /opt/crm/tools /opt/crm/tools
USER 10001:10001
ENTRYPOINT ["java","--add-modules","jdk.httpserver","-cp","/opt/crm/tools","MailCapture"]

FROM eclipse-temurin:21.0.12_8-jdk-jammy@sha256:4cfc63a7118da9267c17e2c988e1599d83d5d64a3832a760f0e77c7e8f6b29f7 AS secret-init
LABEL org.opencontainers.image.title="GestionTotal local secret init" org.opencontainers.image.version="2-local"
COPY --from=tools /opt/crm/tools /opt/crm/tools
# Root only for this bounded init; the API image stays USER10001 with its Java ENTRYPOINT/PID1.
USER 0:0
ENTRYPOINT ["java","-cp","/opt/crm/tools","SecretMaterializer"]
