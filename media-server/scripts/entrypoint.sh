#!/bin/sh
set -eu

if [ -z "${MEDIA_SECRET:-}" ]; then
  MEDIA_SECRET="$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")"
  export MEDIA_SECRET
  echo "สร้าง MEDIA_SECRET ใหม่ตอนเริ่มคอนเทนเนอร์แล้ว เก็บค่านี้ไว้ฝั่งเซิร์ฟเวอร์ ห้ามใส่ในหน้าเว็บ"
fi

exec "$@"
