// Tiny IndexedDB-backed cache of scanned folder indexes.
//
// The browser folder scan is otherwise ephemeral. To support incremental
// re-scans ("open the same folder again → only index new photos") we persist a
// "lean" copy of each folder's records (everything except the session-only
// full-size object URL; thumbnails are kept as data URLs so they survive).
// Keyed by folder name.

const DB_NAME = 'photo-index';
const STORE = 'folders';
const VERSION = 1;

function openDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function withStore(mode, fn) {
  let db;
  try {
    db = await openDB();
  } catch {
    return undefined; // no IndexedDB → caching disabled, scanning still works
  }
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const request = fn(tx.objectStore(STORE));
    tx.oncomplete = () => { db.close(); resolve(request?.result); };
    tx.onerror = () => { db.close(); reject(tx.error); };
    tx.onabort = () => { db.close(); reject(tx.error); };
  });
}

// Returns an array of lean records for a folder (or []).
export async function loadFolderCache(folderName) {
  try {
    const result = await withStore('readonly', (store) => store.get(folderName));
    return Array.isArray(result) ? result : [];
  } catch {
    return [];
  }
}

export async function saveFolderCache(folderName, leanRecords) {
  try {
    await withStore('readwrite', (store) => store.put(leanRecords, folderName));
  } catch {
    /* best-effort */
  }
}
