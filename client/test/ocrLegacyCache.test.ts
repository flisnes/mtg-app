import { describe, expect, it } from 'vitest';
import { deleteLegacyEntry } from '../src/scan/ocrLegacyCache.js';

// fake-indexeddb is installed by test/setup.ts.

const request = <T>(r: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });

/** A database shaped like idb-keyval's: one store, out-of-line keys. */
async function seed(dbName: string, entries: Record<string, unknown>): Promise<void> {
  const open = indexedDB.open(dbName);
  open.onupgradeneeded = () => open.result.createObjectStore('keyval');
  const db = await request(open);
  const tx = db.transaction('keyval', 'readwrite');
  for (const [k, v] of Object.entries(entries)) tx.objectStore('keyval').put(v, k);
  await new Promise<void>((resolve) => (tx.oncomplete = () => resolve()));
  db.close();
}

async function keysOf(dbName: string): Promise<IDBValidKey[]> {
  const db = await request(indexedDB.open(dbName));
  const keys = await request(db.transaction('keyval').objectStore('keyval').getAllKeys());
  db.close();
  return keys;
}

const exists = async (dbName: string) => (await indexedDB.databases()).some((d) => d.name === dbName);

describe('deleteLegacyEntry', () => {
  it('removes the trained data and leaves every other entry alone', async () => {
    await seed('legacy-a', { './eng.traineddata': new Uint8Array(8), 'someone-elses-key': 'forest' });
    await deleteLegacyEntry('legacy-a', 'keyval', './eng.traineddata');
    expect(await keysOf('legacy-a')).toEqual(['someone-elses-key']);
  });

  it('does not create the database when it is not there', async () => {
    expect(await exists('legacy-b')).toBe(false);
    await deleteLegacyEntry('legacy-b', 'keyval', './eng.traineddata');
    expect(await exists('legacy-b')).toBe(false);
  });

  it('leaves a database without that store as it found it', async () => {
    const open = indexedDB.open('legacy-c');
    open.onupgradeneeded = () => open.result.createObjectStore('other');
    (await request(open)).close();
    await deleteLegacyEntry('legacy-c', 'keyval', './eng.traineddata');
    const db = await request(indexedDB.open('legacy-c'));
    expect([...db.objectStoreNames]).toEqual(['other']);
    db.close();
  });
});
