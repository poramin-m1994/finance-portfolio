export const CACHE_TTL_MS = Object.freeze({
  US_STOCK: 10 * 60 * 1000, // 10 minutes
  FX: 15 * 60 * 1000, // 15 minutes
  US_META: 15 * 60 * 1000, // 15 minutes
  FUND_NAV: 60 * 60 * 1000, // 60 minutes
});

const STORAGE_PREFIX = 'fp_price_cache:';
const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);

const memoryCache = new Map();

function buildFullKey(namespace, key) {
  return `${String(namespace || '').trim()}:${String(key || '').trim()}`;
}

function getSafeLocalStorage() {
  try {
    if (typeof localStorage !== 'undefined' && localStorage) {
      return localStorage;
    }
  } catch {
    // Ignore storage access errors
  }
  return null;
}

export function getCachedValue(namespace, key) {
  const fullKey = buildFullKey(namespace, key);
  const now = Date.now();

  if (memoryCache.has(fullKey)) {
    const entry = memoryCache.get(fullKey);
    if (entry && entry.expiresAt > now) {
      return entry.value;
    }
    memoryCache.delete(fullKey);
    const storage = getSafeLocalStorage();
    if (storage) {
      try {
        storage.removeItem(STORAGE_PREFIX + fullKey);
      } catch {
        // Ignore storage errors
      }
    }
  }

  const storage = getSafeLocalStorage();
  if (!storage) return null;

  try {
    const raw = storage.getItem(STORAGE_PREFIX + fullKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.expiresAt === 'number' && parsed.expiresAt > now) {
      memoryCache.set(fullKey, parsed);
      return parsed.value;
    }
    storage.removeItem(STORAGE_PREFIX + fullKey);
  } catch {
    try {
      storage.removeItem(STORAGE_PREFIX + fullKey);
    } catch {
      // Ignore storage errors
    }
  }

  return null;
}

export function setCachedValue(namespace, key, value, ttlMs) {
  const ttl = Number(ttlMs);
  if (!Number.isFinite(ttl) || ttl <= 0) return;

  const fullKey = buildFullKey(namespace, key);
  const entry = {
    value,
    expiresAt: Date.now() + ttl,
  };

  memoryCache.set(fullKey, entry);

  const storage = getSafeLocalStorage();
  if (storage) {
    try {
      storage.setItem(STORAGE_PREFIX + fullKey, JSON.stringify(entry));
    } catch {
      // Ignore quota or private-mode errors
    }
  }
}

export function clearPriceCache(namespace) {
  const hasNs = namespace !== undefined && namespace !== null && String(namespace).trim() !== '';
  const nsPrefix = hasNs ? `${String(namespace).trim()}:` : '';

  if (hasNs) {
    for (const key of [...memoryCache.keys()]) {
      if (key.startsWith(nsPrefix)) {
        memoryCache.delete(key);
      }
    }
  } else {
    memoryCache.clear();
  }

  const storage = getSafeLocalStorage();
  if (!storage) return;

  try {
    const targetPrefix = STORAGE_PREFIX + nsPrefix;
    const keysToRemove = [];
    for (let i = 0; i < storage.length; i += 1) {
      const k = storage.key(i);
      if (k && k.startsWith(targetPrefix)) {
        keysToRemove.push(k);
      }
    }
    for (const k of keysToRemove) {
      storage.removeItem(k);
    }
  } catch {
    // Ignore storage errors
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function fetchWithRetry(
  url,
  options = {},
  { retries = 2, baseDelayMs = 400 } = {},
) {
  const maxRetries = Math.max(0, Number(retries) || 0);
  const delayBase = Math.max(0, Number(baseDelayMs) || 0);

  let lastError = null;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      const response = await fetch(url, options);
      if (!RETRYABLE_STATUSES.has(response.status) || attempt >= maxRetries) {
        return response;
      }
    } catch (err) {
      lastError = err;
      if (attempt >= maxRetries) {
        throw err;
      }
    }

    const waitMs = delayBase * Math.pow(2, attempt);
    if (waitMs > 0) {
      await sleep(waitMs);
    }
  }

  throw lastError || new Error('Request failed after retries');
}
