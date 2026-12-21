/**
 * IndexedDB の小さな key-value。どの操作もこけうる（シークレットウィンドウ・容量・古いブラウザ）ので、
 * 例外を投げず、失敗は null / false で返す。時間がかかりすぎたら（3 秒）あきらめる。
 */

export interface KV {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<boolean>;
  del(key: string): Promise<boolean>;
}

const TIMEOUT_MS = 3000;

function withTimeout<T>(p: Promise<T>, fallback: T): Promise<T> {
  return new Promise<T>((resolve) => {
    const t = setTimeout(() => resolve(fallback), TIMEOUT_MS);
    p.then(
      (v) => {
        clearTimeout(t);
        resolve(v);
      },
      () => {
        clearTimeout(t);
        resolve(fallback);
      },
    );
  });
}

export function openKV(dbName: string, storeName = 'kv'): KV | null {
  let factory: IDBFactory | undefined;
  try {
    factory = (globalThis as { indexedDB?: IDBFactory }).indexedDB;
  } catch {
    factory = undefined;
  }
  if (!factory) return null;
  const idb = factory;
  let dbp: Promise<IDBDatabase | null> | null = null;
  const db = (): Promise<IDBDatabase | null> => {
    if (!dbp) {
      dbp = withTimeout(
        new Promise<IDBDatabase | null>((resolve) => {
          try {
            const req = idb.open(dbName, 1);
            req.onupgradeneeded = () => {
              try {
                if (!req.result.objectStoreNames.contains(storeName)) req.result.createObjectStore(storeName);
              } catch {
                /* 次の open でまたためす */
              }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => resolve(null);
            req.onblocked = () => resolve(null);
          } catch {
            resolve(null);
          }
        }),
        null,
      ).then((d) => {
        if (!d) dbp = null; // 失敗したら、次に呼ばれたときにもう一度開く
        return d;
      });
    }
    return dbp;
  };

  const run = <T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest | null, map: (r: unknown) => T, fallback: T): Promise<T> =>
    withTimeout(
      db().then(
        (d) =>
          new Promise<T>((resolve) => {
            if (!d) return resolve(fallback);
            try {
              const tx = d.transaction(storeName, mode);
              const req = fn(tx.objectStore(storeName));
              tx.oncomplete = () => resolve(map(req ? req.result : undefined));
              tx.onerror = () => resolve(fallback);
              tx.onabort = () => resolve(fallback);
            } catch {
              resolve(fallback);
            }
          }),
      ),
      fallback,
    );

  return {
    get: (key) => run('readonly', (s) => s.get(key), (r) => (r === undefined ? null : r), null),
    set: (key, value) => run('readwrite', (s) => s.put(value, key), () => true, false),
    del: (key) => run('readwrite', (s) => s.delete(key), () => true, false),
  };
}
