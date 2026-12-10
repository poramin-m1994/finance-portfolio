import {
  collection,
  doc,
  getDocs,
  addDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  query,
  orderBy,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from '../firebase.js';
import {
  createUsTransactionDTO,
  validateUsTransactionInput,
  fromFirestoreUsTransaction,
  toFirestoreUsTransaction,
} from '../dto/us-transaction.dto.js';

const COLLECTION_NAME = 'us_transactions';
const FIRESTORE_BATCH_LIMIT = 450;

function requireDb() {
  if (!db) {
    throw new Error('ยังไม่ได้เชื่อมต่อ Firebase Firestore กรุณาตรวจสอบการตั้งค่า .env');
  }
  return db;
}

export async function getAllUsTransactions() {
  const firestore = requireDb();
  const q = query(collection(firestore, COLLECTION_NAME), orderBy('date', 'desc'));
  const snapshot = await getDocs(q);
  return snapshot.docs.map(fromFirestoreUsTransaction);
}

export async function createUsTransaction(input) {
  const firestore = requireDb();
  const { valid, errors } = validateUsTransactionInput(input);
  if (!valid) {
    throw new Error(errors.join(', '));
  }

  const dto = createUsTransactionDTO(input);
  const payload = {
    ...toFirestoreUsTransaction(dto),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const docRef = await addDoc(collection(firestore, COLLECTION_NAME), payload);
  return {
    ...dto,
    id: docRef.id,
  };
}

export async function updateUsTransaction(id, patch = {}) {
  const firestore = requireDb();
  if (!id) throw new Error('ไม่พบรหัสรายการ (id)');

  const { valid, errors } = validateUsTransactionInput(patch);
  if (!valid) {
    throw new Error(errors.join(', '));
  }

  const dto = createUsTransactionDTO(patch);
  const payload = {
    ...toFirestoreUsTransaction(dto),
    updatedAt: serverTimestamp(),
  };

  await updateDoc(doc(firestore, COLLECTION_NAME, id), payload);
  return {
    ...dto,
    id,
  };
}

export async function deleteUsTransaction(id) {
  const firestore = requireDb();
  if (!id) throw new Error('ไม่พบรหัสรายการ (id)');
  await deleteDoc(doc(firestore, COLLECTION_NAME, id));
}

export async function batchCreateUsTransactions(inputs = []) {
  const firestore = requireDb();
  if (!Array.isArray(inputs) || inputs.length === 0) {
    return [];
  }

  const created = [];
  const colRef = collection(firestore, COLLECTION_NAME);

  for (let i = 0; i < inputs.length; i += FIRESTORE_BATCH_LIMIT) {
    const chunk = inputs.slice(i, i + FIRESTORE_BATCH_LIMIT);
    const batch = writeBatch(firestore);

    for (const rawInput of chunk) {
      const { valid, errors } = validateUsTransactionInput(rawInput);
      if (!valid) {
        throw new Error(`ข้อมูลไม่ถูกต้อง: ${errors.join(', ')}`);
      }
      const dto = createUsTransactionDTO(rawInput);
      const docRef = doc(colRef);
      batch.set(docRef, {
        ...toFirestoreUsTransaction(dto),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      created.push({ ...dto, id: docRef.id });
    }

    await batch.commit();
  }

  return created;
}
