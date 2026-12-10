import { doc, getDoc, setDoc, serverTimestamp } from 'firebase/firestore';
import { db } from '../firebase.js';

export const DEFAULT_USD_THB_RATE = 34.0;

const SETTINGS_COLLECTION = 'settings';
const FX_DOC_ID = 'fx';

function toIsoStringOrNull(val) {
  if (!val) return null;
  if (typeof val === 'object' && typeof val.toDate === 'function') {
    return val.toDate().toISOString();
  }
  if (val instanceof Date) {
    return Number.isNaN(val.getTime()) ? null : val.toISOString();
  }
  return String(val);
}

function requireDb() {
  if (!db) {
    throw new Error('ยังไม่ได้เชื่อมต่อ Firebase Firestore กรุณาตรวจสอบการตั้งค่า .env');
  }
  return db;
}

export async function getUsdThbRate() {
  if (!db) {
    return {
      rate: DEFAULT_USD_THB_RATE,
      source: 'default',
      updatedAt: null,
    };
  }

  try {
    const snap = await getDoc(doc(db, SETTINGS_COLLECTION, FX_DOC_ID));
    if (!snap.exists()) {
      return {
        rate: DEFAULT_USD_THB_RATE,
        source: 'default',
        updatedAt: null,
      };
    }

    const data = snap.data() || {};
    const parsed = Number(data.rate);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return {
        rate: DEFAULT_USD_THB_RATE,
        source: 'default',
        updatedAt: null,
      };
    }

    return {
      rate: parsed,
      source: String(data.source || 'manual'),
      updatedAt: toIsoStringOrNull(data.updatedAt),
    };
  } catch {
    return {
      rate: DEFAULT_USD_THB_RATE,
      source: 'default',
      updatedAt: null,
    };
  }
}

export async function saveUsdThbRate(rate, source = 'manual') {
  const firestore = requireDb();
  const numRate = Number(rate);
  if (!Number.isFinite(numRate) || numRate <= 0) {
    throw new Error('อัตราแลกเปลี่ยน USD/THB ต้องเป็นตัวเลขที่มากกว่า 0');
  }

  const normalizedSource = String(source || 'manual').trim() || 'manual';
  await setDoc(
    doc(firestore, SETTINGS_COLLECTION, FX_DOC_ID),
    {
      rate: numRate,
      source: normalizedSource,
      updatedAt: serverTimestamp(),
    },
    { merge: true },
  );

  return {
    rate: numRate,
    source: normalizedSource,
    updatedAt: new Date().toISOString(),
  };
}
