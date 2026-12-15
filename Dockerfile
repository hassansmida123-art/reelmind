# ReelMind: one container that builds the React client and runs the
# Express API + render worker, which also serves the built client.
#
# FFmpeg comes from Debian: it includes libx264 and drawtext (freetype),
# which the pipeline needs. fonts-dejavu-core provides the caption font
# the server looks for at /usr/share/fonts/truetype/dejavu/.

# ── Build the client ────────────────────────────────────────
FROM node:24-bookworm-slim AS client
WORKDIR /app/client
COPY client/package.json client/package-lock.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

# ── Runtime ─────────────────────────────────────────────────
FROM node:24-bookworm-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg fonts-dejavu-core ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev
COPY server/ ./
COPY --from=client /app/client/dist /app/client/dist

ENV NODE_ENV=production \
    SERVE_CLIENT=true \
    TRUST_PROXY=true \
    PORT=10000
EXPOSE 10000

# Runs as root: Render mounts the persistent disk owned by root, and the
# server must create its storage folders there.
CMD ["node", "src/index.js"]
