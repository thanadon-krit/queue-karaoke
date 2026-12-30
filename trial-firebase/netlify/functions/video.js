import { fetchVideoDuration } from "../../lib/search.js";
import { extractVideoId, fetchVideoMeta } from "../../lib/youtube.js";
import { isKaraokeTitle } from "../../lib/karaoke.js";
import { clientIp, json, rateLimit } from "../../lib/http.js";

export async function handler(event) {
  if (event.httpMethod !== "GET") {
    return json(405, { error: "ใช้ได้เฉพาะการอ่านข้อมูลคลิป" });
  }
  const ip = clientIp(event.headers || {});
  if (!rateLimit(`video:${ip}`, 60, 10 * 60 * 1000)) {
    return json(429, { error: "เปิดข้อมูลคลิปบ่อยเกินไป กรุณารอสักครู่" });
  }
  const params = event.queryStringParameters || {};
  const videoId = extractVideoId(params.v || params.url || "");
  if (!videoId) {
    return json(400, { error: "เลือกเพลงจากผลค้นหา หรือวางลิงก์ YouTube" });
  }
  try {
    const meta = await fetchVideoMeta(videoId);
    const durationSec = (await fetchVideoDuration(videoId)) || Number(params.durationSec) || 0;
    return json(200, {
      ...meta,
      durationSec,
      karaoke: isKaraokeTitle(meta.title, meta.author),
    });
  } catch (error) {
    return json(502, { error: error.message || "อ่านข้อมูลคลิปไม่สำเร็จ" });
  }
}
