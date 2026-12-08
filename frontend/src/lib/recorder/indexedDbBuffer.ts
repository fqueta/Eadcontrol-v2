import type { PendingLocalSession, StoredChunkRecord } from './types';

const DB_NAME = 'eadcontrol_recorder_v1';
const DB_VERSION = 1;
const STORE_SESSIONS = 'sessions';
const STORE_CHUNKS = 'chunks';

/**
 * Armazenamento local resiliente em IndexedDB para chunks de gravações longas.
 * Degrada graciosamente caso o navegador bloqueie IndexedDB (ex: modo anônimo restrito).
 */
export class IndexedDbChunkStore {
  private dbPromise: Promise<IDBDatabase | null> | null = null;

  private isAvailable(): boolean {
    return typeof window !== 'undefined' && typeof window.indexedDB !== 'undefined';
  }

  private openDb(): Promise<IDBDatabase | null> {
    if (!this.isAvailable()) {
      return Promise.resolve(null);
    }

    if (this.dbPromise) {
      return this.dbPromise;
    }

    this.dbPromise = new Promise((resolve) => {
      try {
        const req = window.indexedDB.open(DB_NAME, DB_VERSION);

        req.onupgradeneeded = () => {
          const db = req.result;
          if (!db.objectStoreNames.contains(STORE_SESSIONS)) {
            db.createObjectStore(STORE_SESSIONS, { keyPath: 'localId' });
          }
          if (!db.objectStoreNames.contains(STORE_CHUNKS)) {
            const chunks = db.createObjectStore(STORE_CHUNKS, {
              keyPath: 'id',
              autoIncrement: true,
            });
            chunks.createIndex('by_session', 'sessionLocalId', { unique: false });
          }
        };

        req.onsuccess = () => resolve(req.result);
        req.onerror = () => resolve(null);
        req.onblocked = () => resolve(null);
      } catch {
        resolve(null);
      }
    });

    return this.dbPromise;
  }

  async saveSession(session: PendingLocalSession): Promise<void> {
    const db = await this.openDb();
    if (!db) return;

    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_SESSIONS, 'readwrite');
        tx.objectStore(STORE_SESSIONS).put(session);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  async getSession(localId: string): Promise<PendingLocalSession | null> {
    const db = await this.openDb();
    if (!db) return null;

    return await new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_SESSIONS, 'readonly');
        const req = tx.objectStore(STORE_SESSIONS).get(localId);
        req.onsuccess = () => resolve((req.result as PendingLocalSession) || null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  async listSessions(): Promise<PendingLocalSession[]> {
    const db = await this.openDb();
    if (!db) return [];

    return await new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_SESSIONS, 'readonly');
        const req = tx.objectStore(STORE_SESSIONS).getAll();
        req.onsuccess = () => resolve((req.result as PendingLocalSession[]) || []);
        req.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });
  }

  async appendChunk(record: Omit<StoredChunkRecord, 'id'>): Promise<number | null> {
    const db = await this.openDb();
    if (!db) return null;

    return await new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_CHUNKS, 'readwrite');
        const req = tx.objectStore(STORE_CHUNKS).add(record);
        req.onsuccess = () => resolve(typeof req.result === 'number' ? req.result : null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
  }

  async getSessionChunks(sessionLocalId: string): Promise<StoredChunkRecord[]> {
    const db = await this.openDb();
    if (!db) return [];

    return await new Promise((resolve) => {
      try {
        const tx = db.transaction(STORE_CHUNKS, 'readonly');
        const index = tx.objectStore(STORE_CHUNKS).index('by_session');
        const req = index.getAll(IDBKeyRange.only(sessionLocalId));
        req.onsuccess = () => {
          const rows = (req.result as StoredChunkRecord[]) || [];
          rows.sort((a, b) => a.seq - b.seq);
          resolve(rows);
        };
        req.onerror = () => resolve([]);
      } catch {
        resolve([]);
      }
    });
  }

  async deleteChunksByIds(ids: number[]): Promise<void> {
    if (ids.length === 0) return;
    const db = await this.openDb();
    if (!db) return;

    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_CHUNKS, 'readwrite');
        const store = tx.objectStore(STORE_CHUNKS);
        for (const id of ids) {
          store.delete(id);
        }
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  async deleteSession(localId: string): Promise<void> {
    const chunks = await this.getSessionChunks(localId);
    const ids = chunks.map((c) => c.id).filter((id): id is number => typeof id === 'number');
    await this.deleteChunksByIds(ids);

    const db = await this.openDb();
    if (!db) return;

    await new Promise<void>((resolve) => {
      try {
        const tx = db.transaction(STORE_SESSIONS, 'readwrite');
        tx.objectStore(STORE_SESSIONS).delete(localId);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch {
        resolve();
      }
    });
  }

  async clearCompletedOrStale(maxAgeMs = 7 * 24 * 60 * 60 * 1000): Promise<void> {
    const sessions = await this.listSessions();
    const now = Date.now();
    for (const session of sessions) {
      if (
        session.status === 'completed' ||
        session.status === 'aborted' ||
        now - session.updatedAt > maxAgeMs
      ) {
        await this.deleteSession(session.localId);
      }
    }
  }
}
