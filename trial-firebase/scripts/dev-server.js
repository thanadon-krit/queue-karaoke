import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { handler as searchHandler } from "../netlify/functions/search.js";
import { handler as videoHandler } from "../netlify/functions/video.js";
import { handler as qrHandler } from "../netlify/functions/qr.js";
import { handler as lyricsHandler } from "../netlify/functions/lyrics.js";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const publicDir = path.join(root, "public");
const port = Number(process.env.PORT || 4173);
const csp = readFileSync(path.join(root, "netlify.toml"), "utf8").match(/Content-Security-Policy = "([^"]+)"/)?.[1] || "";

const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
};

function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    ...(csp ? { "Content-Security-Policy": csp } : {}),
    ...headers,
  });
  res.end(body);
}

async function serveFile(res, filePath) {
  try {
    const data = await readFile(filePath);
    const ext = path.extname(filePath);
    send(res, 200, data, { "content-type": types[ext] || "application/octet-stream" });
  } catch {
    send(res, 404, "ไม่พบหน้านี้", { "content-type": "text/plain; charset=utf-8" });
  }
}

function toEvent(req, url) {
  return {
    httpMethod: req.method,
    headers: req.headers,
    queryStringParameters: Object.fromEntries(url.searchParams.entries()),
  };
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  try {
    if (url.pathname === "/api/search") {
      const result = await searchHandler(toEvent(req, url));
      send(res, result.statusCode, result.body, result.headers);
      return;
    }
    if (url.pathname === "/api/video") {
      const result = await videoHandler(toEvent(req, url));
      send(res, result.statusCode, result.body, result.headers);
      return;
    }
    if (url.pathname === "/api/lyrics") {
      const result = await lyricsHandler(toEvent(req, url));
      send(res, result.statusCode, result.body, result.headers);
      return;
    }
    if (url.pathname === "/api/qr") {
      const result = await qrHandler(toEvent(req, url));
      send(res, result.statusCode, result.body, result.headers);
      return;
    }
    if (url.pathname.startsWith("/host/")) {
      await serveFile(res, path.join(publicDir, "host.html"));
      return;
    }
    if (url.pathname.startsWith("/r/")) {
      await serveFile(res, path.join(publicDir, "guest.html"));
      return;
    }
    const relative = url.pathname === "/" ? "/index.html" : url.pathname;
    await serveFile(res, path.join(publicDir, relative));
  } catch (error) {
    send(res, 500, JSON.stringify({ error: error.message }), { "content-type": "application/json" });
  }
});

server.listen(port, "0.0.0.0", () => {
  console.log(`คิวร้อง รุ่นทดลอง พร้อมที่ http://127.0.0.1:${port}`);
});
