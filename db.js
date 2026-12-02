// Stockage local avec IndexedDB : tout reste sur ton téléphone.
// Si IndexedDB n'est pas disponible (certains aperçus), on garde les données en mémoire.

const DB_NAME = 'mes-depenses';
const DB_VERSION = 1;
let dbPromise = null;
const memory = { tx: new Map(), kv: new Map() };
let useMemory = false;

function open() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('tx')) {
          const store = db.createObjectStore('tx', { keyPath: 'id' });
          store.createIndex('date', 'date');
        }
        if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => { useMemory = true; resolve(null); };
    } catch {
      useMemory = true; resolve(null);
    }
  });
  return dbPromise;
}

const wrap = req => new Promise((res, rej) => { req.onsuccess = () => res(req.result); req.onerror = () => rej(req.error); });

async function store(name, mode = 'readonly') {
  const db = await open();
  if (!db) return null;
  return db.transaction(name, mode).objectStore(name);
}

export async function getAllTransactions() {
  const s = await store('tx');
  if (!s) return [...memory.tx.values()];
  return wrap(s.getAll());
}

/** Ajoute les opérations absentes. Renvoie le nombre de nouvelles (les doublons sont ignorés). */
export async function addTransactions(list) {
  const existing = new Set((await getAllTransactions()).map(t => t.id));
  const fresh = list.filter(t => !existing.has(t.id));
  if (useMemory || !(await open())) {
    fresh.forEach(t => memory.tx.set(t.id, t));
    return fresh.length;
  }
  const db = await open();
  await new Promise((res, rej) => {
    const tr = db.transaction('tx', 'readwrite');
    const s = tr.objectStore('tx');
    fresh.forEach(t => s.put(t));
    tr.oncomplete = res; tr.onerror = () => rej(tr.error);
  });
  return fresh.length;
}

export async function putTransactions(list) {
  const db = await open();
  if (!db) { list.forEach(t => memory.tx.set(t.id, t)); return; }
  await new Promise((res, rej) => {
    const tr = db.transaction('tx', 'readwrite');
    const s = tr.objectStore('tx');
    list.forEach(t => s.put(t));
    tr.oncomplete = res; tr.onerror = () => rej(tr.error);
  });
}

export async function getSetting(key, fallback) {
  const s = await store('kv');
  const v = s ? await wrap(s.get(key)) : memory.kv.get(key);
  return v === undefined ? fallback : v;
}

export async function setSetting(key, value) {
  const s = await store('kv', 'readwrite');
  if (!s) { memory.kv.set(key, value); return; }
  await wrap(s.put(value, key));
}

export async function clearAll() {
  memory.tx.clear(); memory.kv.clear();
  const db = await open();
  if (!db) return;
  await new Promise((res, rej) => {
    const tr = db.transaction(['tx', 'kv'], 'readwrite');
    tr.objectStore('tx').clear();
    tr.objectStore('kv').clear();
    tr.oncomplete = res; tr.onerror = () => rej(tr.error);
  });
}

/** Demande au navigateur de ne pas effacer les données en cas de manque de place. */
export async function requestPersistence() {
  try { if (navigator.storage?.persist) await navigator.storage.persist(); } catch { /* sans gravité */ }
}
