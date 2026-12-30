# คิวร้อง

เว็บคาราโอเกะภาษาไทยสำหรับเปิดบนทีวี แล้วให้เพื่อนสแกน QR จากมือถือเพื่อค้นเพลงและเข้าคิวร่วมกัน

หน้าเว็บโฮสต์บน Netlify ห้องกับคิวเก็บบน Firebase แผนฟรี รายละเอียดอยู่ใน [trial-firebase](./trial-firebase/)

เซิร์ฟเวอร์สื่อแบบเบาอยู่ใน [media-server](./media-server/) ใช้ yt-dlp ค้นและส่งต่อคลิป YouTube ไปยังตัวเล่นของแอป จึงไม่มีโฆษณาคั่น ไม่แยกเสียงร้องบนเซิร์ฟเวอร์ ปุ่มสลับเสียงร้องจะหาคลิปคาราโอเกะหรือเพลงต้นฉบับที่จับคู่ได้ จังหวะอาจเพี้ยน

ถ้าเซิร์ฟเวอร์สื่อหลับ หรือ YouTube บล็อกไอพีของเซิร์ฟเวอร์ จอหลักจะกลับไปเล่นผ่านตัวเล่น YouTube ซึ่งอาจมีโฆษณา

วิธีขึ้นเซิร์ฟเวอร์บนโฮสต์ฟรีและคอมที่บ้านอยู่ใน [trial-firebase/DEPLOY-MEDIA.md](./trial-firebase/DEPLOY-MEDIA.md)

รุ่นก่อนที่แยกเสียงร้องด้วย python-audio-separator ไม่ได้ใช้ในแผนนี้ เพราะต้องการเครื่องใหญ่เกินโฮสต์ฟรีขนาดเล็ก

## รันในเครื่อง

ต้องมี Node.js 20 ขึ้นไป Java สำหรับ Firebase Emulator และ Docker ถ้าจะเปิดเซิร์ฟเวอร์สื่อ

```bash
cd trial-firebase
npm install
npx firebase emulators:start --only auth,database --project demo-kuerong
```

อีกหน้าต่าง:

```bash
cd trial-firebase
FIREBASE_USE_EMULATOR=1 MEDIA_SERVER_URL=http://127.0.0.1:8080 npm run build
node scripts/seed-emulator.js
npm run dev
```

เซิร์ฟเวอร์สื่อ:

```bash
cd media-server
# ตั้งค่าตาม .env.example รวม FIREBASE_USE_EMULATOR=1 และ FIREBASE_DATABASE_URL ของอีมูเลเตอร์
docker build -t kue-rong-media .
docker run --rm --env-file .env -p 8080:8080 --memory 512m kue-rong-media
```

เปิด [http://127.0.0.1:4173](http://127.0.0.1:4173) รหัสเจ้าของของอีมูเลเตอร์คือ `trial-owner`

## สัญญาอนุญาต

โค้ดชุดนี้ใช้ MIT ตามไฟล์ [LICENSE](./LICENSE)

โปรดให้เครดิตแนวคิดจาก WaterMusic ซึ่งเผยแพร่ภายใต้ GPL-3.0 ที่ท้ายหน้าเว็บ
