/**
 * Minimal promise wrapper over IndexedDB (no dependency).
 * Stores:
 *  - cache:  GET responses, keyed by "<scope>|<url>"
 *  - outbox: queued mutations, auto-increment `seq` keeps replay order
 *  - orders: locally modified orders that are not yet confirmed by the server, keyed by order id
 */
const DB_NAME = "foodgrid-offline";
const DB_VERSION = 1;

export type StoreName = "cache" | "outbox" | "orders";

let dbPromise: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("cache")) db.createObjectStore("cache", { keyPath: "key" });
      if (!db.objectStoreNames.contains("outbox")) db.createObjectStore("outbox", { keyPath: "seq", autoIncrement: true });
      if (!db.objectStoreNames.contains("orders")) db.createObjectStore("orders", { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => {
      dbPromise = null;
      reject(req.error);
    };
  });
  return dbPromise;
}

function run<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(store, mode);
        const req = fn(tx.objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      })
  );
}

export const idb = {
  get: <T,>(store: StoreName, key: IDBValidKey) => run<T | undefined>(store, "readonly", (s) => s.get(key) as IDBRequest<T | undefined>),
  getAll: <T,>(store: StoreName) => run<T[]>(store, "readonly", (s) => s.getAll() as IDBRequest<T[]>),
  put: <T,>(store: StoreName, value: T) => run<IDBValidKey>(store, "readwrite", (s) => s.put(value)),
  add: <T,>(store: StoreName, value: T) => run<IDBValidKey>(store, "readwrite", (s) => s.add(value)),
  delete: (store: StoreName, key: IDBValidKey) => run<undefined>(store, "readwrite", (s) => s.delete(key) as IDBRequest<undefined>),
  clear: (store: StoreName) => run<undefined>(store, "readwrite", (s) => s.clear() as IDBRequest<undefined>),
};

export function idbAvailable(): boolean {
  return typeof indexedDB !== "undefined";
}
