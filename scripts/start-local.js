import { spawn, spawnSync } from "node:child_process";
import { networkInterfaces } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import QRCode from "qrcode";
import { loadOwnerAccessCode } from "../server/config.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.PORT || 3000);

function lanAddresses() {
  const found = [];
  for (const entries of Object.values(networkInterfaces())) {
    for (const entry of entries || []) {
      if (entry.family === "IPv4" && !entry.internal) found.push(entry.address);
    }
  }
  return found;
}

function commandWorks(command, args) {
  const result = spawnSync(command, args, { encoding: "utf8" });
  return result.status === 0;
}

function checkTools() {
  const missing = [];
  if (!commandWorks(process.env.FFMPEG_BIN || "ffmpeg", ["-version"])) {
    missing.push("ffmpeg สำหรับแปลงไฟล์เสียงและวิดีโอ");
  }
  if (!commandWorks(process.env.YTDLP_BIN || "yt-dlp", ["--version"])) {
    missing.push("yt-dlp สำหรับดาวน์โหลดเพลงจาก YouTube");
  }
  if (!commandWorks(process.env.SEPARATOR_BIN || "audio-separator", ["--version"])) {
    missing.push("audio-separator สำหรับแยกเสียงร้อง");
  }
  return missing;
}

function openBrowser(url) {
  const platform = process.platform;
  if (platform === "darwin") spawn("open", [url], { stdio: "ignore", detached: true });
  else if (platform === "win32") spawn("cmd", ["/c", "start", "", url], { stdio: "ignore", detached: true });
  else spawn("xdg-open", [url], { stdio: "ignore", detached: true });
}

const missing = checkTools();
if (missing.length) {
  console.log("ยังขาดโปรแกรมที่ต้องใช้:");
  for (const item of missing) console.log(`- ${item}`);
  console.log("ติดตั้งเองตามคู่มือของแต่ละโปรแกรม แล้วเปิดตัวเปิดนี้อีกครั้ง");
  console.log("แอปจะไม่ติดตั้งโปรแกรมระบบให้อัตโนมัติ");
  if (missing.some((item) => item.startsWith("ffmpeg") || item.startsWith("yt-dlp"))) {
    process.exit(1);
  }
  console.log("ยังเปิดแอปได้ แต่เพลงปกติจะสลับเป็นดนตรีล้วนไม่ได้จนกว่าจะมี audio-separator");
}

const code = await loadOwnerAccessCode();
const child = spawn(process.execPath, ["server/index.js"], {
  cwd: ROOT,
  stdio: "inherit",
  env: { ...process.env, PORT: String(PORT), HOST: "0.0.0.0" },
});

const localUrl = `http://127.0.0.1:${PORT}`;
const lan = lanAddresses();
console.log("");
console.log("คิวร้อง พร้อมใช้งานในวง Wi-Fi เดียวกัน");
console.log(`รหัสเจ้าของ: ${code}`);
console.log(`เปิดบนเครื่องนี้: ${localUrl}`);
for (const ip of lan) console.log(`เปิดจากมือถือ: http://${ip}:${PORT}`);
if (lan[0]) {
  console.log("");
  console.log(await QRCode.toString(`http://${lan[0]}:${PORT}`, { type: "terminal", small: true }));
}
setTimeout(() => openBrowser(localUrl), 800);

child.on("exit", (exitCode) => process.exit(exitCode ?? 0));
