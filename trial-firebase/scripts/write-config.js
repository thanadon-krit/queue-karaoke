import { writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const dest = path.join(root, "public/js/firebase-config.js");

const useEmulator = process.env.FIREBASE_USE_EMULATOR === "1" || !process.env.FIREBASE_API_KEY;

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

if (!useEmulator) {
  for (const key of ["apiKey", "authDomain", "databaseURL", "projectId", "appId"]) {
    if (!config[key]) {
      throw new Error(`ต้องตั้งค่า ${key} ในตัวแปรแวดล้อมของ Netlify`);
    }
  }
}

const source = `export const firebaseConfig = ${JSON.stringify(config, null, 2)};\n`;
await writeFile(dest, source, "utf8");
console.log(useEmulator ? "เขียนค่า Firebase สำหรับอีมูเลเตอร์แล้ว" : "เขียนค่า Firebase จากตัวแปรแวดล้อมแล้ว");
