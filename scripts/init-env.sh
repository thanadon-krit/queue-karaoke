#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ENV_FILE="$ROOT/.env"
DATA_DIR="$ROOT/data"
mkdir -p "$DATA_DIR"

if [[ ! -f "$ENV_FILE" ]]; then
  cp "$ROOT/.env.example" "$ENV_FILE"
fi

if ! grep -qE '^OWNER_ACCESS_CODE=.+' "$ENV_FILE"; then
  CODE="$(python3 - <<'PY'
import secrets
alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
raw = "".join(alphabet[b % len(alphabet)] for b in secrets.token_bytes(10))
print(f"{raw[:5]}-{raw[5:]}")
PY
)"
  if grep -qE '^OWNER_ACCESS_CODE=' "$ENV_FILE"; then
    sed -i "s/^OWNER_ACCESS_CODE=.*/OWNER_ACCESS_CODE=${CODE}/" "$ENV_FILE"
  else
    printf '\nOWNER_ACCESS_CODE=%s\n' "$CODE" >> "$ENV_FILE"
  fi
  printf '%s\n' "$CODE" > "$DATA_DIR/owner-access-code"
  chmod 600 "$DATA_DIR/owner-access-code" "$ENV_FILE"
  echo "สร้างรหัสเจ้าของแล้ว: $CODE"
else
  echo "ใช้รหัสเจ้าของที่มีอยู่ใน .env แล้ว"
fi
