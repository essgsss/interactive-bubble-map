/* Browser storage for the owner's working copy (IndexedDB).
 * kv store:     'project' → map JSON, 'share' → this browser's share-link state
 * assets store: imageId → Blob (photos) or data-URL string (reference layers)
 * IndexedDB is used because photos are far too large for localStorage (~5 MB). */
const DB_NAME = 'interactive-bubble-map';
let dbp: Promise<IDBDatabase | null> | null = null;

function open(): Promise<IDBDatabase | null> {
  if (!dbp) dbp = new Promise(res => {
    try {
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
        if (!d.objectStoreNames.contains('assets')) d.createObjectStore('assets');
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(null);
      r.onblocked = () => res(null);
    } catch { res(null); }
  });
  return dbp;
}

async function run<T>(store: 'kv' | 'assets', mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest | void): Promise<T> {
  const db = await open();
  if (!db) throw new Error('Browser storage is unavailable');
  return new Promise<T>((res, rej) => {
    const t = db.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => res(req ? (req.result as T) : (undefined as T));
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error || new Error('Storage write aborted'));
  });
}

export const storageAvailable = async () => !!(await open());
export const kvGet = <T = any>(k: string) => run<T>('kv', 'readonly', s => s.get(k));
export const kvSet = (k: string, v: unknown) => run<void>('kv', 'readwrite', s => { s.put(v, k); });
export const kvDel = (k: string) => run<void>('kv', 'readwrite', s => { s.delete(k); });
export const assetGet = <T = Blob | string>(id: string) => run<T | undefined>('assets', 'readonly', s => s.get(id));
export const assetPut = (id: string, v: Blob | string) => run<void>('assets', 'readwrite', s => { s.put(v, id); });
export const assetDel = (id: string) => run<void>('assets', 'readwrite', s => { s.delete(id); });
export const assetKeys = () => run<IDBValidKey[]>('assets', 'readonly', s => s.getAllKeys()).then(k => k.map(String));
