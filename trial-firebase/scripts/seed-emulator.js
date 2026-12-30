const DATABASE = process.env.FIREBASE_DATABASE_EMULATOR_HOST || "127.0.0.1:9000";
const OWNER_CODE = process.env.OWNER_ACCESS_CODE || "trial-owner";

async function put(path, value) {
  const response = await fetch(`http://${DATABASE}/${path}.json?ns=demo-kuerong`, {
    method: "PUT",
    headers: {
      "content-type": "application/json",
      authorization: "Bearer owner",
    },
    body: JSON.stringify(value),
  });
  if (!response.ok) {
    throw new Error(`ตั้งค่าอีมูเลเตอร์ไม่สำเร็จ: ${path} ${response.status}`);
  }
}

await put("private/ownerCode", OWNER_CODE);
console.log(`ตั้งรหัสเจ้าของในอีมูเลเตอร์เป็น ${OWNER_CODE}`);
