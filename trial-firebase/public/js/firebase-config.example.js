// คัดลอกเป็น firebase-config.js เฉพาะตอนเปิดไฟล์ตรง ๆ
// ตอน build บน Netlify สคริปต์จะสร้างไฟล์นี้จากตัวแปรแวดล้อม ห้ามใส่รหัสลับในไฟล์นี้
export const firebaseConfig = {
  apiKey: "ใส่ค่าจากหน้าตั้งค่าเว็บของ Firebase",
  authDomain: "your-project.firebaseapp.com",
  databaseURL: "https://your-project-default-rtdb.firebaseio.com",
  projectId: "your-project",
  appId: "your-app-id",
  useEmulator: false,
};
