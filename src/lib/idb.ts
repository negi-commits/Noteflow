// Minimal promise-based IndexedDB wrapper for offline-safe drafts + audio.
// No external dependency. Two stores:
//   - "drafts": the capture workflow state (keyed by draft id)
//   - "audio":  recorded audio blobs (keyed by draft id)

import type { Draft } from "./types";

const DB_NAME = "noteflow";
const DB_VERSION = 1;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("drafts")) {
        db.createObjectStore("drafts", { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("audio")) {
        db.createObjectStore("audio");
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function tx<T>(
  store: string,
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const t = db.transaction(store, mode);
        const req = fn(t.objectStore(store));
        req.onsuccess = () => resolve(req.result as T);
        req.onerror = () => reject(req.error);
        t.oncomplete = () => db.close();
      })
  );
}

export async function putDraft(draft: Draft): Promise<void> {
  await tx("drafts", "readwrite", (s) => s.put(draft));
}

export async function getAllDrafts(): Promise<Draft[]> {
  try {
    const all = await tx<Draft[]>("drafts", "readonly", (s) => s.getAll());
    return (all || []).sort((a, b) =>
      a.lastSavedAt < b.lastSavedAt ? 1 : -1
    );
  } catch {
    return [];
  }
}

export async function getDraft(id: string): Promise<Draft | undefined> {
  try {
    return await tx<Draft>("drafts", "readonly", (s) => s.get(id));
  } catch {
    return undefined;
  }
}

export async function deleteDraft(id: string): Promise<void> {
  try {
    await tx("drafts", "readwrite", (s) => s.delete(id));
    await tx("audio", "readwrite", (s) => s.delete(id));
  } catch {
    /* ignore */
  }
}

export async function putAudio(id: string, blob: Blob): Promise<void> {
  try {
    await tx("audio", "readwrite", (s) => s.put(blob, id));
  } catch {
    /* ignore — audio persistence is best-effort */
  }
}

export async function getAudio(id: string): Promise<Blob | undefined> {
  try {
    return await tx<Blob>("audio", "readonly", (s) => s.get(id));
  } catch {
    return undefined;
  }
}
