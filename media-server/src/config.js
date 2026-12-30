function text(name, fallback = "") {
  const value = process.env[name];
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function int(name, fallback) {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

export const config = {
  get port() {
    return int("PORT", 8080);
  },
  get host() {
    return text("HOST", "0.0.0.0");
  },
  get mediaSecret() {
    return text("MEDIA_SECRET");
  },
  get allowedOrigins() {
    return text("ALLOWED_ORIGINS")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
  },
  get firebaseProjectId() {
    return text("FIREBASE_PROJECT_ID");
  },
  get firebaseDatabaseUrl() {
    return text("FIREBASE_DATABASE_URL").replace(/\/$/, "");
  },
  get firebaseUseEmulator() {
    return text("FIREBASE_USE_EMULATOR") === "1";
  },
  get ytdlpBin() {
    return text("YTDLP_BIN", "yt-dlp");
  },
  get ffmpegBin() {
    return text("FFMPEG_BIN", "ffmpeg");
  },
  get ytdlpCookies() {
    return text("YTDLP_COOKIES");
  },
  get ytdlpProxy() {
    return text("YTDLP_PROXY");
  },
  get maxHeight() {
    return int("MAX_HEIGHT", 720);
  },
  get maxDurationSec() {
    return int("MAX_DURATION_SEC", 12 * 60);
  },
  get ticketTtlMs() {
    return int("TICKET_TTL_MS", 6 * 60 * 60 * 1000);
  },
  get searchCacheMax() {
    return int("SEARCH_CACHE_MAX", 40);
  },
  get infoCacheMax() {
    return int("INFO_CACHE_MAX", 40);
  },
  get cacheTtlMs() {
    return int("CACHE_TTL_MS", 10 * 60 * 1000);
  },
  get maxYtdlpJobs() {
    return int("MAX_YTDLP_JOBS", 2);
  },
};

export function assertConfig() {
  if (!config.mediaSecret || config.mediaSecret.length < 16) {
    throw new Error("ต้องตั้ง MEDIA_SECRET อย่างน้อย 16 ตัวอักษร ตอนติดตั้ง ห้ามคอมมิตค่านี้");
  }
  if (!config.firebaseProjectId || !config.firebaseDatabaseUrl) {
    throw new Error("ต้องตั้ง FIREBASE_PROJECT_ID และ FIREBASE_DATABASE_URL");
  }
  if (!config.allowedOrigins.length) {
    throw new Error("ต้องตั้ง ALLOWED_ORIGINS เป็นต้นทางของหน้าเว็บ เช่น https://krit-karaoke.netlify.app");
  }
}
