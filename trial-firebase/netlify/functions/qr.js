import QRCode from "qrcode";
import { json } from "../../lib/http.js";

export async function handler(event) {
  if (event.httpMethod !== "GET") {
    return json(405, { error: "ใช้ได้เฉพาะการสร้างคิวอาร์โค้ด" });
  }
  const params = event.queryStringParameters || {};
  const roomId = String(params.room || "").toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(roomId)) {
    return json(400, { error: "รหัสห้องไม่ถูกต้อง" });
  }
  const origin = String(params.origin || "").replace(/\/$/, "");
  if (!/^https?:\/\/[A-Za-z0-9._:-]+$/.test(origin)) {
    return json(400, { error: "ที่อยู่เว็บไม่ถูกต้อง" });
  }
  const svg = await QRCode.toString(`${origin}/r/${roomId}`, {
    type: "svg",
    margin: 1,
    width: 280,
    color: { dark: "#1b3344", light: "#ffffff" },
  });
  return {
    statusCode: 200,
    headers: {
      "content-type": "image/svg+xml; charset=utf-8",
      "cache-control": "no-store",
    },
    body: svg,
  };
}
