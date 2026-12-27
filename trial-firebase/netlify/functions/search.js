import { cleanSearchQuery } from "../../lib/karaoke.js";
import { searchVideos } from "../../lib/search.js";
import { clientIp, json, rateLimit } from "../../lib/http.js";

export async function handler(event) {
  if (event.httpMethod === "OPTIONS") {
    return { statusCode: 204, headers: { "access-control-allow-origin": "*" }, body: "" };
  }
  if (event.httpMethod !== "GET") {
    return json(405, { error: "ใช้ได้เฉพาะการค้นหา" });
  }
  const ip = clientIp(event.headers || {});
  if (!rateLimit(`search:${ip}`, 40, 10 * 60 * 1000)) {
    return json(429, { error: "ค้นหาบ่อยเกินไป กรุณารอสักครู่" });
  }
  const params = event.queryStringParameters || {};
  const query = cleanSearchQuery(params.q);
  if (query.length < 2) {
    return json(400, { error: "พิมพ์ชื่อเพลงอย่างน้อย 2 ตัวอักษร" });
  }
  const karaoke = params.karaoke === "1" || params.karaoke === "true";
  try {
    const found = await searchVideos(query, { karaoke });
    return json(200, found, {
      "cache-control": found.cached ? "public, max-age=120" : "public, max-age=60",
    });
  } catch (error) {
    return json(502, { error: error.message || "ค้นหาเพลงไม่สำเร็จ" });
  }
}
