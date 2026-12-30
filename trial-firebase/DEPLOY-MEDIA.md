# ขึ้นเซิร์ฟเวอร์สื่อแบบเบา

หน้าเว็บยังอยู่ที่ Netlify และห้องยังอยู่ที่ Firebase ตาม [DEPLOY.md](./DEPLOY.md)

เซิร์ฟเวอร์นี้ค้น YouTube ด้วย yt-dlp แล้วส่งภาพกับเสียงไปที่ตัวเล่นของแอป จึงไม่มีโฆษณาคั่น ไม่แยกเสียงร้องบนเครื่องเซิร์ฟเวอร์ ปุ่มสลับเสียงร้องจะหาคลิปต้นฉบับหรือคาราโอเกะที่จับคู่ได้ จังหวะอาจเพี้ยน

ใช้ได้กับเครื่องที่มี RAM ประมาณ 256–512 MB ภาพ Docker เดียว ใช้ได้ทั้ง amd64 และ arm64

ยังไม่ได้เลือกโฮสต์ และงานนี้ยังไม่ได้เผยแพร่ให้

สร้างรหัสลับตอนติดตั้ง ห้ามใส่ในโค้ดหน้าเว็บ และห้ามคอมมิตไฟล์ `.env`

```bash
MEDIA_SECRET=$(./media-server/scripts/gen-secret.sh)
```

ตั้งค่าที่ต้องมีทุกโฮสต์:

- `MEDIA_SECRET` รหัสที่สร้างด้านบน
- `ALLOWED_ORIGINS` เช่น `https://krit-karaoke.netlify.app`
- `FIREBASE_PROJECT_ID`
- `FIREBASE_DATABASE_URL`
- `PORT` ตามที่โฮสต์ส่งมา

จากนั้นใส่ `MEDIA_SERVER_URL` ใน Netlify เป็นที่อยู่ HTTPS ของเซิร์ฟเวอร์ แล้ว build หน้าเว็บใหม่

ถ้าเซิร์ฟเวอร์หลับ จอหลักจะขึ้นว่า กำลังปลุกเซิร์ฟเวอร์… ถ้าปลุกไม่สำเร็จ หรือ YouTube บล็อกไอพี จะกลับไปเล่นผ่านตัวเล่น YouTube ซึ่งอาจมีโฆษณา

## 1. Fly.io แผนฟรีที่ยังไม่ผูกบัตรถ้าบัญชียังใช้ได้

1. ติดตั้ง `flyctl` แล้วล็อกอิน
2. ในโฟลเดอร์ `media-server` สร้างแอปโดยยังไม่ต้องมีไฟล์ที่คอมมิตรหัสลับ
3. ตั้งค่าด้วย `fly secrets set` สำหรับ `MEDIA_SECRET`, `ALLOWED_ORIGINS`, `FIREBASE_PROJECT_ID`, `FIREBASE_DATABASE_URL`
4. สั่ง `fly deploy` จาก `media-server` โดยใช้ Dockerfile ในโฟลเดอร์นั้น
5. เปิด `https://ชื่อแอป.fly.dev/health` ต้องได้ `ok`
6. ใส่ที่อยู่นี้ใน `MEDIA_SERVER_URL` ของ Netlify แล้วเผยแพร่หน้าเว็บใหม่เมื่อพร้อม

เครื่องฟรีของ Fly อาจหลับเมื่อไม่มีคนใช้ จอหลักจะปลุกให้เอง

## 2. Render แผนฟรี

1. สร้าง Web Service จากรีโพนี้ ตั้ง Root Directory เป็น `media-server` และใช้ Docker
2. ใส่ตัวแปรแวดล้อมชุดเดียวกันในหน้า Environment ห้ามใส่ในโค้ด
3. แผนฟรีจะหลับหลังไม่มีคนใช้ จอหลักจะขึ้นว่ากำลังปลุกเซิร์ฟเวอร์
4. คัดลอก URL ของบริการไปใส่ `MEDIA_SERVER_URL` ใน Netlify

Koyeb และ Hugging Face Spaces ใช้ภาพ Docker เดียวกันได้ บน Spaces ให้ตั้ง `PORT=7860`

Google Cloud e2-micro ใช้ได้ถ้ายังอยู่ในโควตาฟรี รัน Docker แล้วเปิดพอร์ต 8080 หลัง HTTPS

## 3. คอมที่บ้านผ่าน Cloudflare Tunnel

ใช้เมื่ออยากให้ yt-dlp ออกเน็ตจากไอพีบ้าน ซึ่งมักโดน YouTube บล็อกน้อยกว่าไอพีศูนย์ข้อมูล

```bash
cd media-server
cp .env.example .env
# ใส่ MEDIA_SECRET และค่า Firebase กับ ALLOWED_ORIGINS ใน .env
docker build -t kue-rong-media .
docker run --rm --env-file .env -p 8080:8080 --memory 512m kue-rong-media
```

อีกหน้าต่างหนึ่ง:

```bash
cloudflared tunnel --url http://127.0.0.1:8080 --protocol http2
```

คัดลอกที่อยู่ `https://….trycloudflare.com` ไปใส่ `MEDIA_SERVER_URL` แล้วเปิดหน้าเว็บใหม่ ที่อยู่แบบเร็วนี้เปลี่ยนทุกครั้งที่เปิดใหม่ ถ้าใช้ชื่อคงที่ ให้สร้าง named tunnel ในบัญชี Cloudflare ที่ไม่เสียเงิน

ตรวจว่า `https://ที่อยู่/health` ตอบได้จากมือถือ แล้วลองค้นเพลงและกดเล่นบนจอหลัก
