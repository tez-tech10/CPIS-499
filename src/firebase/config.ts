export const firebaseConfig = {
  "projectId": process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATORS === "true" ? "demo-yml" : "studio-9388897099-862fb",
  "appId": "1:302194549969:web:d31950cab9df3a3461d1f0",
  "apiKey": "AIzaSyDzcOA_j1iTjgqk2f1YVwJ4pRmkB56qzA4",
  "authDomain": "studio-9388897099-862fb.firebaseapp.com",
  "storageBucket": process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET || "studio-9388897099-862fb.firebasestorage.app",
  "measurementId": "",
  "messagingSenderId": "302194549969"
};
