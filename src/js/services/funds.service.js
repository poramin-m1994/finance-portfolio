import {
  collection,
  doc,
  getDocs,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  orderBy,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from '../firebase.js';
import {
  createFundDTO,
  validateFundInput,
  fromFirestoreFund,
  toFirestoreFund,
  normalizeTicker,
  PRICE_SOURCES,
} from '../dto/fund.dto.js';

const COLLECTION_NAME = 'funds';

function requireDb() {
  if (!db) {
    throw new Error('ยังไม่ได้เชื่อมต่อ Firebase Firestore กรุณาตรวจสอบการตั้งค่า .env');
  }
  return db;
}

export async function getAllFunds() {
  const firestore = requireDb();
  const q = query(collection(firestore, COLLECTION_NAME), orderBy('ticker', 'asc'));
  const snapshot = await getDocs(q);
  return snapshot.docs.map(fromFirestoreFund);
}

export async function createFund(input) {
  const firestore = requireDb();
  const { valid, errors } = validateFundInput(input);
  if (!valid) {
    throw new Error(errors.join(', '));
  }

  const dto = createFundDTO(input);
  const payload = {
    ...toFirestoreFund(dto),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const docRef = await addDoc(collection(firestore, COLLECTION_NAME), payload);
  return {
    ...dto,
    id: docRef.id,
  };
}

export async function updateFund(id, patch = {}) {
  const firestore = requireDb();
  if (!id) throw new Error('ไม่พบรหัสกองทุน (id)');

  const updates = {};
  if (patch.ticker !== undefined) {
    const ticker = normalizeTicker(patch.ticker);
    if (!ticker) throw new Error('กรุณาระบุชื่อย่อกองทุน (Ticker)');
    updates.ticker = ticker;
  }
  if (patch.name !== undefined) {
    updates.name = String(patch.name ?? '').trim();
  }
  if (patch.platform !== undefined) {
    updates.platform = String(patch.platform ?? '').trim();
  }
  if (patch.priceSource !== undefined) {
    updates.priceSource =
      patch.priceSource === PRICE_SOURCES.MANUAL
        ? PRICE_SOURCES.MANUAL
        : PRICE_SOURCES.SETTRADE;
  }
  if (patch.currentNav !== undefined) {
    const nav = Number(patch.currentNav);
    if (!Number.isFinite(nav) || nav < 0) {
      throw new Error('ราคา NAV ปัจจุบันต้องเป็นตัวเลขที่มากกว่าหรือเท่ากับ 0');
    }
    updates.currentNav = nav;
    updates.navUpdatedAt = serverTimestamp();
  }

  updates.updatedAt = serverTimestamp();
  await updateDoc(doc(firestore, COLLECTION_NAME, id), updates);
  return { id, ...updates };
}

export async function deleteFund(id) {
  const firestore = requireDb();
  if (!id) throw new Error('ไม่พบรหัสกองทุน (id)');
  await deleteDoc(doc(firestore, COLLECTION_NAME, id));
}

export async function updateFundNav(id, nav) {
  const firestore = requireDb();
  if (!id) throw new Error('ไม่พบรหัสกองทุน (id)');
  const numNav = Number(nav);
  if (!Number.isFinite(numNav) || numNav <= 0) {
    throw new Error('ราคา NAV ต้องเป็นตัวเลขที่มากกว่า 0');
  }

  await updateDoc(doc(firestore, COLLECTION_NAME, id), {
    currentNav: numNav,
    navUpdatedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}
