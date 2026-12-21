export const USER_CACHE_TTL_MS = 30 * 60 * 1000;
export const LOCAL_DATA_CACHE_LIMIT = 512 * 1000 * 1000;
export const LOCAL_MEDIA_CACHE_LIMIT = 512 * 1000 * 1000;

const DATA_DB = 'foodtime-local-data-v1';
const DATA_STORE = 'entries';
const MEDIA_DB = 'foodtime-local-media-v1';
const MEDIA_STORE = 'images';
const COUNTS_PREFIX = 'foodtime:user-cache:counts:';
const META_PREFIX = 'foodtime:user-cache:bytes';

let currentUserId = '';
let cachedMemoryCounts = new Map();

export function setActiveCacheUser(userId) {
  currentUserId = userId ? String(userId) : '';
}

export function getActiveCacheUser() {
  return currentUserId;
}

export function formatStorageSize(bytes) {
  const safe = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  if (safe === 0) return '0 MB';
  if (safe >= 1_000_000_000) {
    return `${(safe / 1_000_000_000).toFixed(2)} GB`;
  }
  return `${Math.max(0.1, safe / 1_000_000).toFixed(1)} MB`;
}

function countsKey(userId) {
  return `${COUNTS_PREFIX}${userId}`;
}

export function getCachedCounts(userId, maxAgeMs = USER_CACHE_TTL_MS) {
  if (!userId) return null;
  const uid = String(userId);
  const now = Date.now();
  const mem = cachedMemoryCounts.get(uid);
  if (mem && now - (mem.cachedAtMs || 0) <= maxAgeMs) return mem;
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(countsKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    if (maxAgeMs > 0 && now - (parsed.cachedAtMs || 0) > maxAgeMs) {
      return null;
    }
    cachedMemoryCounts.set(uid, parsed);
    return parsed;
  } catch {
    return null;
  }
}

export function saveCachedCounts(userId, counts) {
  if (!userId || !counts || typeof counts !== 'object') return null;
  const uid = String(userId);
  const next = { ...counts, cachedAtMs: Date.now() };
  cachedMemoryCounts.set(uid, next);
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(countsKey(uid), JSON.stringify(next));
    } catch {
      /* Ignore quota/private mode errors cleanly. */
    }
  }
  return next;
}

export function adjustCachedCounts(userId, updater) {
  if (!userId || typeof updater !== 'function') return null;
  const current = getCachedCounts(userId, Number.MAX_SAFE_INTEGER);
  if (!current) return null;
  const updated = updater({ ...current });
  if (!updated) return current;
  return saveCachedCounts(userId, updated);
}

export function adjustActiveCounts(updater) {
  if (!currentUserId) return null;
  return adjustCachedCounts(currentUserId, updater);
}

function openDb(name, storeName) {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(name, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(storeName)) {
          request.result.createObjectStore(storeName, { keyPath: 'key' });
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = request.onblocked = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function runTx(dbName, storeName, action) {
  let db;
  try {
    db = await openDb(dbName, storeName);
    if (!db) return null;
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      let result = null;
      action(tx.objectStore(storeName), (val) => (result = val));
      tx.oncomplete = () => resolve(result);
      tx.onabort = tx.onerror = () => reject(tx.error);
    });
  } catch {
    return null;
  } finally {
    db?.close();
  }
}

function updateTrackedBytes(scope, totalBytes) {
  if (typeof localStorage === 'undefined') return;
  try {
    const raw = localStorage.getItem(META_PREFIX);
    const map = raw ? JSON.parse(raw) : {};
    map[scope] = Math.max(0, Number(totalBytes) || 0);
    localStorage.setItem(META_PREFIX, JSON.stringify(map));
  } catch {
    /* Ignore storage error. */
  }
}

function enforceBudgetAndTrack(store, scope, limit) {
  const rows = [];
  let total = 0;
  const cursor = store.openCursor();
  cursor.onsuccess = () => {
    const cur = cursor.result;
    if (cur) {
      rows.push({
        key: cur.value.key,
        bytes: Number(cur.value.bytes) || 0,
        accessed: Number(cur.value.accessed) || 0,
      });
      total += Number(cur.value.bytes) || 0;
      cur.continue();
    } else {
      rows.sort((a, b) => a.accessed - b.accessed);
      while (rows.length && (total > limit || rows.length > 4096)) {
        const oldest = rows.shift();
        store.delete(oldest.key);
        total -= oldest.bytes;
      }
      updateTrackedBytes(scope, total);
    }
  };
}

export async function getLocalData(userId, key, maxAgeMs = USER_CACHE_TTL_MS) {
  if (!userId || !key) return null;
  const composite = `${userId}:${key}`;
  const row = await runTx(DATA_DB, DATA_STORE, (store, done) => {
    const req = store.get(composite);
    req.onsuccess = () => {
      const val = req.result;
      if (!val) return;
      if (maxAgeMs > 0 && Date.now() - val.savedAt > maxAgeMs) {
        store.delete(composite);
        return;
      }
      val.accessed = Date.now();
      store.put(val);
      done(val);
    };
  });
  return row ? row.value : null;
}

export async function putLocalData(userId, key, value) {
  if (!userId || !key || value === undefined) return;
  const composite = `${userId}:${key}`;
  const serialized = JSON.stringify(value);
  const bytes = serialized.length * 2 + 128;
  await runTx(DATA_DB, DATA_STORE, (store) => {
    store.put({
      key: composite,
      userId: String(userId),
      value,
      bytes,
      savedAt: Date.now(),
      accessed: Date.now(),
    });
    enforceBudgetAndTrack(store, 'data', LOCAL_DATA_CACHE_LIMIT);
  });
}

export async function getCachedMediaBlob(userId, source) {
  if (!userId || !source || typeof indexedDB === 'undefined') return null;
  const composite = `${userId}:${source}`;
  const now = Date.now();
  const row = await runTx(MEDIA_DB, MEDIA_STORE, (store, done) => {
    const req = store.get(composite);
    req.onsuccess = () => {
      const val = req.result;
      if (!val) return;
      if (!val.freshUntil || now >= val.freshUntil) {
        store.delete(composite);
        return;
      }
      val.accessed = now;
      store.put(val);
      done(val);
    };
  });
  return row || null;
}

export async function putCachedMediaBlob(
  userId,
  source,
  blob,
  type,
  freshUntil,
) {
  if (
    !userId ||
    !source ||
    !blob ||
    !freshUntil ||
    freshUntil <= Date.now() ||
    typeof indexedDB === 'undefined'
  ) {
    return;
  }
  const bytes = blob.size || 0;
  if (bytes <= 0 || bytes > 16 * 1024 * 1024) return;
  const composite = `${userId}:${source}`;
  await runTx(MEDIA_DB, MEDIA_STORE, (store) => {
    store.put({
      key: composite,
      userId: String(userId),
      blob,
      type: type || blob.type || 'image/jpeg',
      bytes,
      freshUntil,
      accessed: Date.now(),
    });
    enforceBudgetAndTrack(store, 'media', LOCAL_MEDIA_CACHE_LIMIT);
  });
}

export async function measureLocalCacheBytes(inMemoryMediaBytes = 0) {
  let dbBytes;
  const sumStore = async (dbName, storeName) => {
    const res = await runTx(dbName, storeName, (store, done) => {
      let sum = 0;
      const cursor = store.openCursor();
      cursor.onsuccess = () => {
        const cur = cursor.result;
        if (cur) {
          sum += Number(cur.value?.bytes) || 0;
          cur.continue();
        } else {
          done(sum);
        }
      };
    });
    return Number(res) || 0;
  };
  const [dataBytes, mediaBytes, catalogBytes] = await Promise.all([
    sumStore(DATA_DB, DATA_STORE),
    sumStore(MEDIA_DB, MEDIA_STORE),
    sumStore('foodtime-public-catalog-v1', 'replicas'),
  ]);
  dbBytes = dataBytes + mediaBytes + catalogBytes;
  if (dbBytes === 0 && typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(META_PREFIX);
      if (raw) {
        const map = JSON.parse(raw);
        dbBytes = (Number(map.data) || 0) + (Number(map.media) || 0);
      }
    } catch {
      /* Ignore parse failure. */
    }
  }
  let browserEstimate = 0;
  if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
    try {
      const est = await navigator.storage.estimate();
      browserEstimate = Number(est?.usage) || 0;
    } catch {
      /* Ignore estimate error. */
    }
  }
  return Math.max(dbBytes + (Number(inMemoryMediaBytes) || 0), browserEstimate);
}

export async function clearUserLocalCaches(userId) {
  if (userId) {
    const uid = String(userId);
    cachedMemoryCounts.delete(uid);
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.removeItem(countsKey(uid));
      } catch {
        /* Ignore storage error. */
      }
    }
  } else {
    cachedMemoryCounts = new Map();
    if (typeof localStorage !== 'undefined') {
      try {
        for (const k of Object.keys(localStorage)) {
          if (k.startsWith(COUNTS_PREFIX) || k === META_PREFIX) {
            localStorage.removeItem(k);
          }
        }
      } catch {
        /* Ignore storage error. */
      }
    }
  }
  await Promise.all([
    runTx(DATA_DB, DATA_STORE, (store) => {
      if (!userId) {
        store.clear();
        updateTrackedBytes('data', 0);
        return;
      }
      const prefix = `${userId}:`;
      const cursor = store.openCursor();
      cursor.onsuccess = () => {
        const cur = cursor.result;
        if (cur) {
          if (String(cur.value.key).startsWith(prefix))
            store.delete(cur.value.key);
          cur.continue();
        } else {
          enforceBudgetAndTrack(store, 'data', LOCAL_DATA_CACHE_LIMIT);
        }
      };
    }),
    runTx(MEDIA_DB, MEDIA_STORE, (store) => {
      if (!userId) {
        store.clear();
        updateTrackedBytes('media', 0);
        return;
      }
      const prefix = `${userId}:`;
      const cursor = store.openCursor();
      cursor.onsuccess = () => {
        const cur = cursor.result;
        if (cur) {
          if (String(cur.value.key).startsWith(prefix))
            store.delete(cur.value.key);
          cur.continue();
        } else {
          enforceBudgetAndTrack(store, 'media', LOCAL_MEDIA_CACHE_LIMIT);
        }
      };
    }),
  ]);
}
