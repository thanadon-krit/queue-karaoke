#!/bin/bash
cd "$(dirname "$0")"
if ! command -v node >/dev/null; then
  echo "ต้องติดตั้ง Node.js 20 ขึ้นไปก่อน"
  exit 1
fi
if [ ! -d node_modules ]; then
  npm install
fi
node scripts/start-local.js
