# syntax=docker/dockerfile:1
FROM node:20-bookworm-slim

ENV NODE_ENV=production \
    PORT=8080 \
    HOST=0.0.0.0 \
    YTDLP_BIN=/opt/venv/bin/yt-dlp \
    FFMPEG_BIN=ffmpeg \
    PATH="/opt/venv/bin:/usr/local/bin:${PATH}"

RUN apt-get update && apt-get install -y --no-install-recommends \
      python3 python3-venv python3-pip ffmpeg ca-certificates curl unzip \
    && rm -rf /var/lib/apt/lists/* \
    && curl -fsSL https://deno.land/install.sh | DENO_INSTALL=/usr/local sh \
    && python3 -m venv /opt/venv \
    && /opt/venv/bin/pip install --no-cache-dir -U pip \
    && /opt/venv/bin/pip install --no-cache-dir "yt-dlp[default]"

WORKDIR /app
COPY package.json ./
COPY src ./src
COPY scripts/entrypoint.sh ./scripts/entrypoint.sh

RUN chmod +x /app/scripts/entrypoint.sh \
    && useradd --system --home /app --shell /usr/sbin/nologin kuerong \
    && mkdir -p /tmp/kuerong \
    && chown -R kuerong:kuerong /app /tmp/kuerong

USER kuerong
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/app/scripts/entrypoint.sh"]
CMD ["node", "src/index.js"]
