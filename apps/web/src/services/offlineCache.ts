import type { BackupAccountRecord } from '../types/vault';

const DB_NAME = 'lockbook-offline-v1';
const DB_VERSION = 1;
const STORE_NAME = 'encrypted_accounts';

export interface CachedOfflineAccount {
  usernameLower: string;
  record: BackupAccountRecord;
  cachedAt: string;
  offlineFails: number;
  offlineLockUntil: number;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'usernameLower' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

export async function cacheEncryptedAccount(record: BackupAccountRecord): Promise<void> {
  try {
    const db = await openDb();
    const existing = await getCachedAccount(record.username);
    const entry: CachedOfflineAccount = {
      usernameLower: record.username.toLowerCase(),
      record,
      cachedAt: new Date().toISOString(),
      offlineFails: existing?.offlineFails ?? 0,
      offlineLockUntil: existing?.offlineLockUntil ?? 0,
    };
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Non-fatal if IndexedDB is blocked in private mode
  }
}

export async function getCachedAccount(username: string): Promise<CachedOfflineAccount | null> {
  try {
    const db = await openDb();
    const res = await new Promise<CachedOfflineAccount | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(username.trim().toLowerCase());
      req.onsuccess = () => resolve((req.result as CachedOfflineAccount | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return res;
  } catch {
    return null;
  }
}

export async function recordOfflineFailure(username: string): Promise<{ fails: number; lockUntil: number }> {
  const cached = await getCachedAccount(username);
  if (!cached) return { fails: 0, lockUntil: 0 };
  const fails = cached.offlineFails + 1;
  const lockUntil =
    fails >= 5 ? Date.now() + Math.min(900, 30 * 2 ** (fails - 5)) * 1000 : 0;

  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put({ ...cached, offlineFails: fails, offlineLockUntil: lockUntil });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
  return { fails, lockUntil };
}

export async function resetOfflineFailures(username: string): Promise<void> {
  const cached = await getCachedAccount(username);
  if (!cached) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put({ ...cached, offlineFails: 0, offlineLockUntil: 0 });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

export async function removeCachedAccount(username: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(username.trim().toLowerCase());
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}
