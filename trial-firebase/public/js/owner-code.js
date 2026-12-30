const STORAGE_KEY = "kuerong-trial:owner-code";

export function readOwnerCode() {
  try {
    return String(localStorage.getItem(STORAGE_KEY) || "").trim();
  } catch {
    return "";
  }
}

export function storeOwnerCode(code) {
  const value = String(code || "").trim();
  if (!value) {
    forgetOwnerCode();
    return;
  }
  localStorage.setItem(STORAGE_KEY, value);
}

export function forgetOwnerCode() {
  localStorage.removeItem(STORAGE_KEY);
}

export function ownerLink(code = readOwnerCode()) {
  const value = String(code || "").trim();
  if (!value) return "";
  return `${location.origin}/#${encodeURIComponent(value)}`;
}

export function consumeOwnerFragment() {
  const raw = String(location.hash || "").replace(/^#/, "");
  if (!raw) return "";
  let code = raw;
  try {
    code = decodeURIComponent(raw);
  } catch {
    code = raw;
  }
  code = code.trim();
  if (!code) return "";
  storeOwnerCode(code);
  history.replaceState(null, "", `${location.pathname}${location.search}`);
  return code;
}
