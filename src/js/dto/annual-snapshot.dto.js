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

function hasValue(val) {
  return val !== undefined && val !== null && String(val).trim() !== '';
}

function toNonNegativeNumber(val) {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? n : 0;
}

export function createAnnualSnapshotDTO(input = {}) {
  const rawYear = Number(input.year);
  const year = Number.isInteger(rawYear) ? rawYear : Math.trunc(rawYear) || 0;

  const fundsValueThb = toNonNegativeNumber(input.fundsValueThb);
  const usStocksValueThb = toNonNegativeNumber(input.usStocksValueThb);
  const otherValueThb = toNonNegativeNumber(input.otherValueThb);
  const fxRate = toNonNegativeNumber(input.fxRate);

  const rawTotal = hasValue(input.totalValueThb) ? Number(input.totalValueThb) : 0;
  let totalValueThb = Number.isFinite(rawTotal) && rawTotal >= 0 ? rawTotal : 0;

  const breakdownSum = Number(
    (fundsValueThb + usStocksValueThb + otherValueThb).toFixed(2),
  );
  if (totalValueThb === 0 && breakdownSum > 0) {
    totalValueThb = breakdownSum;
  }

  return {
    id: input.id ?? null,
    year,
    totalValueThb,
    fundsValueThb,
    usStocksValueThb,
    otherValueThb,
    fxRate,
    note: String(input.note ?? '').trim(),
    createdAt: toIsoStringOrNull(input.createdAt),
    updatedAt: toIsoStringOrNull(input.updatedAt),
  };
}

export function validateAnnualSnapshotInput(input = {}) {
  const errors = [];

  const rawYear = Number(input.year);
  if (
    !hasValue(input.year) ||
    !Number.isInteger(rawYear) ||
    rawYear < 2000 ||
    rawYear > 2100
  ) {
    errors.push('กรุณาระบุปี (ค.ศ.) เป็นตัวเลขจำนวนเต็มระหว่าง 2000 ถึง 2100');
  }

  const checkNonNegative = (val, label) => {
    if (!hasValue(val)) return 0;
    const n = Number(val);
    if (!Number.isFinite(n) || n < 0) {
      errors.push(`${label} ต้องเป็นตัวเลขที่มากกว่าหรือเท่ากับ 0`);
      return 0;
    }
    return n;
  };

  const fundsVal = checkNonNegative(input.fundsValueThb, 'มูลค่ากองทุนรวม (THB)');
  const usVal = checkNonNegative(input.usStocksValueThb, 'มูลค่าหุ้นสหรัฐฯ (THB)');
  const otherVal = checkNonNegative(input.otherValueThb, 'มูลค่าสินทรัพย์อื่นๆ (THB)');
  checkNonNegative(input.fxRate, 'อัตราแลกเปลี่ยน (USD/THB)');

  const breakdownSum = fundsVal + usVal + otherVal;

  if (hasValue(input.totalValueThb)) {
    const total = Number(input.totalValueThb);
    if (!Number.isFinite(total) || total < 0) {
      errors.push('มูลค่ารวม (THB) ต้องเป็นตัวเลขที่มากกว่าหรือเท่ากับ 0');
    }
  } else if (breakdownSum <= 0) {
    errors.push('กรุณาระบุมูลค่ารวมของพอร์ต (THB)');
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

export function fromFirestoreAnnualSnapshot(docSnap) {
  const data = typeof docSnap.data === 'function' ? docSnap.data() : docSnap;
  return createAnnualSnapshotDTO({
    ...data,
    id: docSnap.id ?? data?.id ?? null,
  });
}

export function toFirestoreAnnualSnapshot(dto) {
  const normalized = createAnnualSnapshotDTO(dto);
  return {
    year: normalized.year,
    totalValueThb: normalized.totalValueThb,
    fundsValueThb: normalized.fundsValueThb,
    usStocksValueThb: normalized.usStocksValueThb,
    otherValueThb: normalized.otherValueThb,
    fxRate: normalized.fxRate,
    note: normalized.note,
  };
}
