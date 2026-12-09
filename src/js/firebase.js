import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';

const env = import.meta.env || {};

const firebaseConfig = {
  apiKey: (env.VITE_FIREBASE_API_KEY || '').trim(),
  authDomain: (env.VITE_FIREBASE_AUTH_DOMAIN || '').trim(),
  projectId: (env.VITE_FIREBASE_PROJECT_ID || '').trim(),
  storageBucket: (env.VITE_FIREBASE_STORAGE_BUCKET || '').trim(),
  messagingSenderId: (env.VITE_FIREBASE_MESSAGING_SENDER_ID || '').trim(),
  appId: (env.VITE_FIREBASE_APP_ID || '').trim(),
};

export const allowedEmail = (env.VITE_ALLOWED_EMAIL || '').trim().toLowerCase();

const requiredFields = [
  ['VITE_FIREBASE_API_KEY', firebaseConfig.apiKey],
  ['VITE_FIREBASE_AUTH_DOMAIN', firebaseConfig.authDomain],
  ['VITE_FIREBASE_PROJECT_ID', firebaseConfig.projectId],
  ['VITE_FIREBASE_APP_ID', firebaseConfig.appId],
];

const missingFields = requiredFields
  .filter(([, value]) => !value)
  .map(([key]) => key);

let isFirebaseConfigured = false;
let firebaseConfigError = null;
let app = null;
let auth = null;
let db = null;
let googleProvider = null;

if (missingFields.length > 0) {
  firebaseConfigError = `ยังไม่ได้ตั้งค่า Firebase Environment Variables (${missingFields.join(', ')}) กรุณาคัดลอก .env.example เป็น .env และกรอกค่าจาก Firebase Console`;
} else {
  try {
    app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
    auth = getAuth(app);
    db = getFirestore(app);
    googleProvider = new GoogleAuthProvider();
    googleProvider.setCustomParameters({ prompt: 'select_account' });
    isFirebaseConfigured = true;
  } catch (err) {
    isFirebaseConfigured = false;
    firebaseConfigError = err?.message || 'ไม่สามารถเริ่มต้นการทำงานของ Firebase ได้';
    app = null;
    auth = null;
    db = null;
    googleProvider = null;
  }
}

export {
  isFirebaseConfigured,
  firebaseConfigError,
  app,
  auth,
  db,
  googleProvider,
};
