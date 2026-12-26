const KARAOKE_RE =
  /karaoke|คาราโอเกะ|คาราโอเกะ|instrumental|inst(?:rumental)?\.?|off[\s-]?vocal|minus[\s-]?one|no[\s-]?vocals?|backing[\s-]?track|ดนตรีล้วน|ไม่มีเสียงร้อง|ไม่มีนักร้อง/i;

export function isKaraokeTitle(title, author = "") {
  return KARAOKE_RE.test(`${title || ""} ${author || ""}`);
}

export function cleanSearchQuery(value) {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, 80);
}

export function karaokeQuery(query) {
  const cleaned = cleanSearchQuery(query);
  if (!cleaned) return "";
  if (KARAOKE_RE.test(cleaned)) return cleaned;
  const thai = /[\u0E00-\u0E7F]/.test(cleaned);
  return `${cleaned} ${thai ? "คาราโอเกะ" : "karaoke"}`;
}

export function parseDurationText(text) {
  if (typeof text === "number" && Number.isFinite(text)) return Math.round(text);
  if (typeof text !== "string" || !text.trim()) return 0;
  const parts = text.trim().split(":").map((part) => Number(part));
  if (parts.some((part) => !Number.isFinite(part))) return 0;
  return parts.reduce((total, part) => total * 60 + part, 0);
}

export function formatDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}
