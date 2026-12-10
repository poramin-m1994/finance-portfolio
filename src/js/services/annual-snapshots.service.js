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
  createAnnualSnapshotDTO,
  validateAnnualSnapshotInput,
  fromFirestoreAnnualSnapshot,
  toFirestoreAnnualSnapshot,
} from '../dto/annual-snapshot.dto.js';

const COLLECTION_NAME = 'annual_snapshots';

function requireDb() {
  if (!db) {
    throw new Error('ยังไม่ได้เชื่อมต่อ Firebase Firestore กรุณาตรวจสอบการตั้งค่า .env');
  }
  return db;
}

export async function getAllAnnualSnapshots() {
  const firestore = requireDb();
  const q = query(collection(firestore, COLLECTION_NAME), orderBy('year', 'asc'));
  const snapshot = await getDocs(q);
  return snapshot.docs.map(fromFirestoreAnnualSnapshot);
}

export async function createAnnualSnapshot(input) {
  const firestore = requireDb();
  const { valid, errors } = validateAnnualSnapshotInput(input);
  if (!valid) {
    throw new Error(errors.join(', '));
  }

  const dto = createAnnualSnapshotDTO(input);
  const payload = {
    ...toFirestoreAnnualSnapshot(dto),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const docRef = await addDoc(collection(firestore, COLLECTION_NAME), payload);
  return {
    ...dto,
    id: docRef.id,
  };
}

export async function updateAnnualSnapshot(id, patch = {}) {
  const firestore = requireDb();
  if (!id) throw new Error('ไม่พบรหัสข้อมูลรายปี (id)');

  const { valid, errors } = validateAnnualSnapshotInput(patch);
  if (!valid) {
    throw new Error(errors.join(', '));
  }

  const dto = createAnnualSnapshotDTO(patch);
  const payload = {
    ...toFirestoreAnnualSnapshot(dto),
    updatedAt: serverTimestamp(),
  };

  await updateDoc(doc(firestore, COLLECTION_NAME, id), payload);
  return {
    ...dto,
    id,
  };
}

export async function deleteAnnualSnapshot(id) {
  const firestore = requireDb();
  if (!id) throw new Error('ไม่พบรหัสข้อมูลรายปี (id)');
  await deleteDoc(doc(firestore, COLLECTION_NAME, id));
}
