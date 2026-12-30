# ขึ้นระบบรุ่นทดลองบนแผนฟรี

ทำตามนี้เมื่อพร้อมสร้างบัญชีเอง งานนี้ยังไม่ได้สร้างบัญชีหรือเผยแพร่ให้

ใช้เฉพาะแผนที่ไม่ต้องผูกบัตร:

- Netlify Free สำหรับหน้าเว็บและฟังก์ชันค้นหา
- Firebase Spark สำหรับ Authentication แบบไม่ระบุตัวตน และ Realtime Database

ไม่ใช้ Cloud Functions, Cloud Storage หรือแผน Blaze

## 1. สร้างโปรเจกต์ Firebase แบบ Spark

1. สร้างโปรเจกต์ที่ [Firebase console](https://console.firebase.google.com) โดยไม่เปิดแผนที่ต้องผูกบัตร
2. เปิด Authentication แล้วเปิดผู้ให้บริการ Anonymous
3. สร้าง Realtime Database ในตำแหน่งที่ใกล้ผู้ใช้ แล้วเลือกโหมด locked  
   ฐานในสหรัฐใช้ `https://DATABASE_NAME.firebaseio.com` ส่วนสิงคโปร์และยุโรปใช้ `https://DATABASE_NAME.asia-southeast1.firebasedatabase.app` หรือ `https://DATABASE_NAME.europe-west1.firebasedatabase.app` ใส่ค่า `databaseURL` ตามที่คอนโซลแสดง
4. คัดลอกค่าเว็บแอปจาก Project settings ได้แก่ `apiKey`, `authDomain`, `databaseURL`, `projectId`, `appId`
5. ในแท็บ Rules ของ Realtime Database วางเนื้อหาจาก [database.rules.json](./database.rules.json) ทุกครั้งที่ไฟล์นี้เปลี่ยน ต้องเผยแพร่กฎชุดใหม่ด้วย มิฉะนั้นการปิดห้องและการซิงก์เนื้อเพลงจะใช้ไม่ได้
6. ในแท็บ Data เพิ่มโหนด `private/ownerCode` เป็นข้อความรหัสเจ้าของที่ยาวพอ เช่น 12 ตัวอักษรขึ้นไป อย่าใส่รหัสนี้ในโค้ดหน้าเว็บ

ค่าเว็บของ Firebase ไม่ใช่รหัสลับ แต่ควรจำกัดโดเมนของคีย์ใน Google Cloud ภายหลัง

## 2. ตั้งค่า Netlify แบบ Free

1. สร้างไซต์จากรีโพนี้ แล้วตั้ง base directory เป็น `trial-firebase`
2. Build command: `npm install && npm run build`
3. Publish directory: `public`
4. Functions directory: `netlify/functions`
5. ใส่ตัวแปรแวดล้อม:
   - `FIREBASE_API_KEY`
   - `FIREBASE_AUTH_DOMAIN`
   - `FIREBASE_DATABASE_URL`
   - `FIREBASE_PROJECT_ID`
   - `FIREBASE_APP_ID`
   - `MEDIA_SERVER_URL` ถ้ามีเซิร์ฟเวอร์สื่อแล้ว เช่น `https://karaoke-media.example`
6. ถ้าการค้นหาถูก YouTube บล็อก ให้เพิ่ม `YOUTUBE_API_KEY` ในตัวแปรแวดล้อมของ Netlify เท่านั้น
7. ใน Firebase Authentication ให้เพิ่มโดเมนของ Netlify เป็นโดเมนที่อนุญาต

ไฟล์ [netlify.toml](../netlify.toml) ที่รากโปรเจกต์ชี้มาที่โฟลเดอร์นี้แล้ว

## 3. ตรวจหลังขึ้นระบบ

1. เปิดหน้าแรก ใส่ชื่อห้องกับรหัสเจ้าของ แล้วเปิดห้อง
2. สแกน QR จากมือถือ ใส่ชื่อเล่น ค้นเพลงไทยและอังกฤษ แล้วเพิ่มเข้าคิว
3. กดเล่นบนจอหลัก ตรวจว่าเพลงถัดไปเล่นต่อเอง
4. ลองข้ามเพลง จัดลำดับ จำกัดจำนวนเพลง และรีโหลดทั้งจอหลักกับมือถือ

ถ้าคลิปห้ามฝัง จอหลักจะขึ้นข้อความให้กดข้าม ตัวเล่นของ YouTube อาจแสดงโฆษณา
