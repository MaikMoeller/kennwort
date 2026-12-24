# syntax=docker/dockerfile:1@sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183
# The Kennwort server as an image (K-703, docs/installation.md): the compiled server and the signed
# web build (K-408), which the server serves itself with its security headers (KENNWORT_WEB_ROOT,
# docs/sicherheitsdesign.md P-16). The path docker/Dockerfile follows firsttris/workflows
# (docker-release.yml). Built from the repository root:
#
#   docker build -f docker/Dockerfile --build-arg SOURCE_DATE_EPOCH=<sequence> .
#
# SOURCE_DATE_EPOCH sets the release's sequence number (P-16); the release workflow passes the
# number the commit history gives, so the web build in the image is byte for byte the published one
# (it compares release.json). Without it the build takes its own time, fine for a local image.

# Every image by digest (scripts/pins.ts, issue 198); Renovate raises tag and digest together.
# The Bun version of package.json (packageManager): the compiled server differs between versions
FROM oven/bun:1.5.0@sha256:01967713f1169462f5d7a800801b3371a1061262bb44b9425a9049cee5d8eed8 AS build
# With --sbom a release gets a second SBOM for this stage, where the server and the web build are
# made; the final image holds only their compiled results
# (docs.docker.com/build/metadata/attestations/sbom, "Scan stages")
ARG BUILDKIT_SBOM_SCAN_STAGE=true
WORKDIR /src
ARG SOURCE_DATE_EPOCH=""
ENV SOURCE_DATE_EPOCH=${SOURCE_DATE_EPOCH}
COPY . .
# The postinstall step compiles the Paraglide texts the web app needs
RUN bun install --frozen-lockfile
RUN bun run --cwd apps/web build && bun run --cwd apps/server build
# /data belongs to the unprivileged user the server runs as (distroless "nonroot", 65532)
RUN mkdir -p /out/data && cp apps/server/dist/kennwort-server /out/ && cp -R apps/web/dist /out/web

# Only the web build, for the release workflow to compare with the published release.json
FROM scratch AS web
COPY --from=build /out/web /

# glibc for the compiled Bun runtime, no shell, no package manager
FROM gcr.io/distroless/cc-debian12:nonroot@sha256:9dac0a79194e45a7da0158a9c6da57b217585af0786db3845d1f0ec1a0dd182f
COPY --from=build /out/kennwort-server /app/kennwort-server
COPY --from=build /out/web /app/web
COPY --from=build --chown=65532:65532 /out/data /data
# Settings of apps/server/src/config.ts only; the rest comes from the environment at run time
ENV KENNWORT_PORT=8100 \
    KENNWORT_DATABASE=/data/kennwort.db \
    KENNWORT_WEB_ROOT=/app/web
USER 65532:65532
EXPOSE 8100
VOLUME ["/data"]
# The image has no curl: the server binary asks its own /health (apps/server/src/operations)
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD ["/app/kennwort-server", "health"]
ENTRYPOINT ["/app/kennwort-server"]
