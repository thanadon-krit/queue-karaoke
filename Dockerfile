# syntax=docker/dockerfile:1
FROM node:20-bookworm-slim

ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0 \
    DATA_DIR=/app/data \
    AUDIO_SEPARATOR_MODEL_DIR=/app/data/models \
    PATH="/opt/venv/bin:/usr/local/bin:${PATH}" \
    OMP_NUM_THREADS=2 \
    MKL_NUM_THREADS=2 \
    OPENBLAS_NUM_THREADS=2 \
    HOME=/app/data

RUN apt-get update && apt-get install -y --no-install-recommends \
      python3 python3-venv python3-pip python3-dev build-essential \
      ffmpeg curl ca-certificates unzip \
    && rm -rf /var/lib/apt/lists/*

# Deno is the JavaScript runtime yt-dlp uses for YouTube extraction.
RUN curl -fsSL https://deno.land/install.sh | sh \
    && mv /root/.deno/bin/deno /usr/local/bin/deno

RUN python3 -m venv /opt/venv \
    && /opt/venv/bin/pip install --no-cache-dir -U pip wheel \
    && /opt/venv/bin/pip install --no-cache-dir torch torchaudio --index-url https://download.pytorch.org/whl/cpu \
    && /opt/venv/bin/pip install --no-cache-dir "audio-separator[cpu]" "yt-dlp[default]"

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY . .

RUN mkdir -p /app/data/cache /app/data/models \
    && useradd --system --home /app --shell /usr/sbin/nologin kuerong \
    && chown -R kuerong:kuerong /app
USER kuerong

EXPOSE 3000
VOLUME ["/app/data"]
CMD ["node", "server/index.js"]
