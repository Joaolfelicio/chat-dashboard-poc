# syntax=docker/dockerfile:1

FROM node:26.13.1-bookworm-slim@sha256:0042e17d232a87a2cd485be1da7900fca4d10a4ad11b29e9285da1d2e54798c9 AS frontend
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM rust:1.100.1-bookworm@sha256:e8e9a26557403bec5a37ba8b0c3f57ec0992f984ade7dee820071ab418a86b85 AS backend
WORKDIR /src
COPY backend/ backend/
COPY fixtures/ fixtures/
RUN cargo build --locked --release --manifest-path backend/Cargo.toml --bin chat-dashboard

FROM debian:bookworm-slim@sha256:e67eeead736ff7bbe258ef088bff683635c561b1fcfefad0806c1df4ab49ce0e
WORKDIR /app
COPY --from=backend /src/backend/target/release/chat-dashboard /app/chat-dashboard
COPY --from=frontend /src/frontend/dist/ /app/frontend/
ENV APP_ADDR=0.0.0.0:8080 APP_ASSETS_DIR=/app/frontend
EXPOSE 8080
USER 65532:65532
ENTRYPOINT ["/app/chat-dashboard"]
