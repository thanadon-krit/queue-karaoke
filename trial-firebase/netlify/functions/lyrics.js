import { fetchLyrics } from "../../lib/lyrics.js";
import { clientIp, json, rateLimit } from "../../lib/http.js";

export async function handler(event) {
  if (event.httpMethod !== "GET") {
    return json(405, { error: "ใช้ได้เฉพาะการอ่านเนื้อเพลง" });
  }
  const ip = clientIp(event.headers || {});
  if (!rateLimit(`lyrics:${ip}`, 40, 10 * 60 * 1000)) {
    return json(429, { error: "เปิดเนื้อเพลงบ่อยเกินไป กรุณารอสักครู่" });
  }
  const params = event.queryStringParameters || {};
  const title = String(params.title || "").slice(0, 200);
  if (title.trim().length < 2) {
    return json(400, { error: "ต้องมีชื่อเพลงเพื่อหาเนื้อเพลง" });
  }
  try {
    const lyrics = await fetchLyrics({
      title,
      author: String(params.author || "").slice(0, 120),
      duration: Number(params.duration || 0),
    });
    return json(200, lyrics, { "cache-control": "public, max-age=300" });
  } catch (error) {
    return json(502, { error: error.message || "หาเนื้อเพลงไม่สำเร็จ" });
  }
}
