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
  createUsStockDTO,
  validateUsStockInput,
  fromFirestoreUsStock,
  toFirestoreUsStock,
  normalizeTicker,
  US_ASSET_SUBTYPES,
  US_PRICE_SOURCES,
} from '../dto/us-stock.dto.js';

const COLLECTION_NAME = 'us_stocks';

function requireDb() {
  if (!db) {
    throw new Error('ยังไม่ได้เชื่อมต่อ Firebase Firestore กรุณาตรวจสอบการตั้งค่า .env');
  }
  return db;
}

export async function getAllUsStocks() {
  const firestore = requireDb();
  const q = query(collection(firestore, COLLECTION_NAME), orderBy('ticker', 'asc'));
  const snapshot = await getDocs(q);
  return snapshot.docs.map(fromFirestoreUsStock);
}

export async function createUsStock(input) {
  const firestore = requireDb();
  const { valid, errors } = validateUsStockInput(input);
  if (!valid) {
    throw new Error(errors.join(', '));
  }

  const dto = createUsStockDTO(input);
  const payload = {
    ...toFirestoreUsStock(dto),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const docRef = await addDoc(collection(firestore, COLLECTION_NAME), payload);
  return {
    ...dto,
    id: docRef.id,
  };
}

export async function updateUsStock(id, patch = {}) {
  const firestore = requireDb();
  if (!id) throw new Error('ไม่พบรหัสหุ้นสหรัฐฯ (id)');

  const updates = {};
  if (patch.ticker !== undefined) {
    const ticker = normalizeTicker(patch.ticker);
    if (!ticker) throw new Error('กรุณาระบุชื่อย่อหุ้นสหรัฐฯ (Ticker)');
    updates.ticker = ticker;
  }
  if (patch.name !== undefined) {
    updates.name = String(patch.name ?? '').trim();
  }
  if (patch.assetSubtype !== undefined) {
    const rawSubtype = String(patch.assetSubtype ?? US_ASSET_SUBTYPES.STOCK)
      .trim()
      .toUpperCase();
    updates.assetSubtype =
      rawSubtype === US_ASSET_SUBTYPES.ETF
        ? US_ASSET_SUBTYPES.ETF
        : US_ASSET_SUBTYPES.STOCK;
  }
  if (patch.platform !== undefined) {
    updates.platform = String(patch.platform ?? '').trim();
  }
  if (patch.priceSource !== undefined) {
    updates.priceSource =
      patch.priceSource === US_PRICE_SOURCES.MANUAL
        ? US_PRICE_SOURCES.MANUAL
        : US_PRICE_SOURCES.YAHOO;
  }
  if (patch.currentPriceUsd !== undefined) {
    const price = Number(patch.currentPriceUsd);
    if (!Number.isFinite(price) || price < 0) {
      throw new Error('ราคาล่าสุด (USD) ต้องเป็นตัวเลขที่มากกว่าหรือเท่ากับ 0');
    }
    updates.currentPriceUsd = price;
    updates.priceUpdatedAt = serverTimestamp();
  }

  updates.updatedAt = serverTimestamp();
  await updateDoc(doc(firestore, COLLECTION_NAME, id), updates);
  return { id, ...updates };
}

export async function deleteUsStock(id) {
  const firestore = requireDb();
  if (!id) throw new Error('ไม่พบรหัสหุ้นสหรัฐฯ (id)');
  await deleteDoc(doc(firestore, COLLECTION_NAME, id));
}

export async function updateUsStockPrice(id, priceUsd) {
  const firestore = requireDb();
  if (!id) throw new Error('ไม่พบรหัสหุ้นสหรัฐฯ (id)');
  const numPrice = Number(priceUsd);
  if (!Number.isFinite(numPrice) || numPrice <= 0) {
    throw new Error('ราคาหุ้น (USD) ต้องเป็นตัวเลขที่มากกว่า 0');
  }

  await updateDoc(doc(firestore, COLLECTION_NAME, id), {
    currentPriceUsd: numPrice,
    priceUpdatedAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
}
