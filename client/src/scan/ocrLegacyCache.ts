import { readLocal, writeLocal } from '../util/localStore.js';

// Until v0.202.3 Tesseract kept its own unpacked copy of the English trained
// data in IndexedDB, downloaded from the scan server. Nothing reads it any
// more (ocr.ts turns that cache off, the service worker keeps the files), so
// on a device that has scanned it is about 23 MB of dead weight in storage
// that counts against the same quota as the collection. Remove it once.
//
// Only the one entry goes, never the database: 'keyval-store' is the default
// name of the idb-keyval library, and another app on the same origin (every
// GitHub Pages project of one account shares it) may be using it too.

const DB_NAME = 'keyval-store';
const STORE_NAME = 'keyval';
const ENTRY_KEY = './eng.traineddata';
const DONE_KEY = 'ocrLegacyCacheCleared';

/** Delete one entry from another library's database, without creating the database if it is not there. */
export function deleteLegacyEntry(dbName = DB_NAME, storeName = STORE_NAME, key = ENTRY_KEY): Promise<void> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(dbName);
    let absent = false;
    // An upgrade here means the database did not exist. Abort, so that looking
    // for it does not leave an empty one behind (which would break idb-keyval
    // for whoever opens it next: its store would never get created).
    open.onupgradeneeded = () => {
      absent = true;
      open.transaction?.abort();
    };
    open.onerror = (ev) => {
      ev.preventDefault();
      if (absent) resolve();
      else reject(open.error);
    };
    open.onsuccess = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains(storeName)) {
        db.close();
        return resolve();
      }
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        reject(tx.error);
      };
    };
  });
}

/** Launch chore: drop the old trained-data copy, once per device. */
export async function clearLegacyOcrCache(): Promise<void> {
  if (readLocal(DONE_KEY)) return;
  await deleteLegacyEntry();
  writeLocal(DONE_KEY, '1');
}
