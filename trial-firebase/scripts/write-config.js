import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const dest = path.join(root, "public/js/firebase-config.js");
const mediaDest = path.join(root, "public/js/media-config.js");

const PRODUCTION_KEYS = [
  "FIREBASE_API_KEY",
  "FIREBASE_AUTH_DOMAIN",
  "FIREBASE_DATABASE_URL",
  "FIREBASE_PROJECT_ID",
  "FIREBASE_APP_ID",
];

function missingProductionKeys() {
  return PRODUCTION_KEYS.filter((key) => !String(process.env[key] || "").trim());
}

const useEmulator = process.env.FIREBASE_USE_EMULATOR === "1";
const onNetlify = process.env.NETLIFY === "true";

if (onNetlify && useEmulator) {
  throw new Error("งาน build บน Netlify ห้ามใช้ค่าอีมูเลเตอร์ กรุณาตั้งค่า Firebase ของโปรเจกต์จริง");
}

if (!useEmulator) {
  const missing = missingProductionKeys();
  if (missing.length) {
    throw new Error(
      `งาน build จริงต้องตั้งค่า ${missing.join(", ")} ให้ครบ ถ้าจะรันในเครื่องด้วยอีมูเลเตอร์ ให้ตั้ง FIREBASE_USE_EMULATOR=1`,
    );
  }
}

const config = useEmulator
  ? {
      apiKey: "demo-kuerong",
      authDomain: "demo-kuerong.firebaseapp.com",
      databaseURL: "http://127.0.0.1:9000?ns=demo-kuerong",
      projectId: "demo-kuerong",
      appId: "demo-kuerong",
      useEmulator: true,
    }
  : {
      apiKey: process.env.FIREBASE_API_KEY,
      authDomain: process.env.FIREBASE_AUTH_DOMAIN,
      databaseURL: process.env.FIREBASE_DATABASE_URL,
      projectId: process.env.FIREBASE_PROJECT_ID,
      appId: process.env.FIREBASE_APP_ID,
      useEmulator: false,
    };

const source = `export const firebaseConfig = ${JSON.stringify(config, null, 2)};\n`;
await writeFile(dest, source, "utf8");
const mediaUrl = String(process.env.MEDIA_SERVER_URL || "").trim().replace(/\/$/, "");
await writeFile(
  mediaDest,
  `export const mediaConfig = ${JSON.stringify({ serverUrl: mediaUrl }, null, 2)};\n`,
  "utf8",
);
console.log(useEmulator ? "เขียนค่า Firebase สำหรับอีมูเลเตอร์แล้ว" : "เขียนค่า Firebase จากตัวแปรแวดล้อมแล้ว");
