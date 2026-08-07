// Tiny IndexedDB store for the last-used folder handle.
//
// A FileSystemDirectoryHandle is structured-cloneable, so we persist it here
// and reconnect to it on the next visit (re-granting permission as needed) to
// reload the on-disk photo-index.json without the user re-picking the folder.

const DB_NAME = 'photo-index';
const STORE = 'handles';
const VERSION = 2;
const KEY = 'last';

function openDB() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      // Drop the old lean-record cache store if present; recreate cleanly.
      for (const name of Array.from(db.objectStoreNames)) db.deleteObjectStore(name);
      db.createObjectStore(STORE);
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
    return undefined; // no IndexedDB → reconnect disabled, scanning still works
  }
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, mode);
    const request = fn(tx.objectStore(STORE));
    tx.oncomplete = () => { db.close(); resolve(request?.result); };
    tx.onerror = () => { db.close(); reject(tx.error); };
    tx.onabort = () => { db.close(); reject(tx.error); };
  });
}

export async function saveDirHandle(handle) {
  try {
    await withStore('readwrite', (store) =>
      store.put({ handle, name: handle.name, savedAt: Date.now() }, KEY));
  } catch {
    /* best-effort */
  }
}

export async function loadDirHandle() {
  try {
    const rec = await withStore('readonly', (store) => store.get(KEY));
    return rec?.handle ? rec : null;
  } catch {
    return null;
  }
}

export async function clearDirHandle() {
  try {
    await withStore('readwrite', (store) => store.delete(KEY));
  } catch {
    /* best-effort */
  }
}
