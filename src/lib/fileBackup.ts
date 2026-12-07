import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Keeping the collection alive.
 *
 * The browser copy is one "clear site data" — or one broken profile — away from
 * gone, and a static host has no server writing binder-data.json beside the
 * project. The File System Access API lets the page write a JSON file the user
 * picks, and the handle survives a reload in IndexedDB; only the write
 * permission has to be given again, which a browser only allows from a click.
 * So the file reattaches itself on load, and the first click anywhere (or the
 * button in the backup menu) is used to ask for the permission again.
 *
 * Browsers without the API keep working exactly as before: the menu then says
 * so and points at Export.
 */

const DB_NAME = "pokedex-binder/files";
const DB_STORE = "handles";
const DB_KEY = "auto-save";
const MEMO_KEY = "pokedex-binder/autosave/v1";

/** Only the parts of the File System Access API this app uses. */
export interface BinderFileHandle {
  name: string;
  queryPermission?: (descriptor: { mode: "readwrite" }) => Promise<PermissionState>;
  requestPermission?: (descriptor: { mode: "readwrite" }) => Promise<PermissionState>;
  createWritable: () => Promise<{
    write: (data: string) => Promise<void>;
    close: () => Promise<void>;
  }>;
}

interface SavePickerOptions {
  suggestedName?: string;
  types?: { description?: string; accept: Record<string, string[]> }[];
}

declare global {
  interface Window {
    showSaveFilePicker?: (options?: SavePickerOptions) => Promise<BinderFileHandle>;
  }
}

/**
 * "off" no file, "locked" a file is remembered but this visit needs permission,
 * "ready" writing is allowed, "saving"/"saved" the file is being written,
 * "error" the last write failed.
 */
export type FileSaveStatus = "off" | "locked" | "ready" | "saving" | "saved" | "error";

export interface FileSaveState {
  supported: boolean;
  /** The file in play, or the one remembered from a previous visit. */
  name: string | null;
  /** A handle is loaded: writing can resume once permission is there. */
  attached: boolean;
  /** The handle survived in IndexedDB, so it comes back next visit. */
  remembered: boolean;
  status: FileSaveStatus;
  /** When the file was last written, for "saved 2 minutes ago". */
  savedAt: number | null;
  error: string | null;
}

export function fileSaveSupported(): boolean {
  return typeof window !== "undefined" && typeof window.showSaveFilePicker === "function";
}

/**
 * The chip only goes green once this visit has actually written the file —
 * permission to write is not the same as a copy on disk.
 */
export function fileIsWriting(status: FileSaveStatus): boolean {
  return status === "saving" || status === "saved";
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB unavailable"));
  });
}

async function withStore<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest,
): Promise<T | null> {
  const db = await openDb();
  try {
    return await new Promise<T | null>((resolve, reject) => {
      const tx = db.transaction(DB_STORE, mode);
      const request = run(tx.objectStore(DB_STORE));
      request.onsuccess = () => resolve((request.result as T) ?? null);
      request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed"));
    });
  } finally {
    db.close();
  }
}

export async function readHandle(): Promise<BinderFileHandle | null> {
  if (typeof indexedDB === "undefined") return null;
  try {
    return await withStore<BinderFileHandle>("readonly", (store) => store.get(DB_KEY));
  } catch {
    return null;
  }
}

/**
 * Keep the handle for the next visit, and say whether it really stuck: the
 * handle has to be structured-cloneable, and a browser that refuses it must not
 * look as if the file will come back.
 */
export async function storeHandle(handle: BinderFileHandle | null): Promise<boolean> {
  if (typeof indexedDB === "undefined") return false;
  try {
    if (!handle) {
      await withStore("readwrite", (store) => store.delete(DB_KEY));
      return true;
    }
    await withStore("readwrite", (store) => store.put(handle, DB_KEY));
    const back = await withStore<BinderFileHandle>("readonly", (store) => store.get(DB_KEY));
    return Boolean(back);
  } catch {
    return false;
  }
}

/** The "saved at" note, kept outside IndexedDB so it survives a reload. */
function readMemo(): { name: string; savedAt: number } | null {
  try {
    const raw = localStorage.getItem(MEMO_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { name?: unknown; savedAt?: unknown };
    if (typeof parsed.name !== "string") return null;
    const savedAt = Number(parsed.savedAt);
    return { name: parsed.name, savedAt: Number.isFinite(savedAt) ? savedAt : 0 };
  } catch {
    return null;
  }
}

function writeMemo(name: string, savedAt: number): void {
  try {
    localStorage.setItem(MEMO_KEY, JSON.stringify({ name, savedAt }));
  } catch {
    // Storage blocked: the note just will not survive the reload.
  }
}

function forgetMemo(): void {
  try {
    localStorage.removeItem(MEMO_KEY);
  } catch {
    // Nothing to clear.
  }
}

/**
 * Ask for a file, once. The name of the current file is suggested, so a
 * browser that lost the handle reopens the same file rather than a new one.
 */
export async function pickFile(suggestedName?: string): Promise<BinderFileHandle | null> {
  if (!window.showSaveFilePicker) return null;
  try {
    return await window.showSaveFilePicker({
      suggestedName: suggestedName || "pokedex-binder.json",
      types: [
        {
          description: "Pokédex Binder backup",
          accept: { "application/json": [".json"] },
        },
      ],
    });
  } catch {
    // The picker was cancelled.
    return null;
  }
}

export async function permissionOf(handle: BinderFileHandle): Promise<PermissionState> {
  if (!handle.queryPermission) return "granted";
  try {
    return await handle.queryPermission({ mode: "readwrite" });
  } catch {
    return "denied";
  }
}

/** Must be called from a click (or another real gesture). */
export async function askPermission(handle: BinderFileHandle): Promise<boolean> {
  if (!handle.requestPermission) return true;
  try {
    return (await handle.requestPermission({ mode: "readwrite" })) === "granted";
  } catch {
    return false;
  }
}

export async function writeFile(handle: BinderFileHandle, text: string): Promise<void> {
  const writable = await handle.createWritable();
  await writable.write(text);
  await writable.close();
}

/**
 * The offer of a file, made once when the first cards go in. Answered means it
 * was made and dealt with, whichever way it went.
 */
const PROMPT_KEY = "pokedex-binder/save-prompt/v1";

export function savePromptAnswered(): boolean {
  try {
    return localStorage.getItem(PROMPT_KEY) === "1";
  } catch {
    // Storage is blocked, so the answer could never stick: do not keep asking.
    return true;
  }
}

export function markSavePromptAnswered(): void {
  try {
    localStorage.setItem(PROMPT_KEY, "1");
  } catch {
    // It will be offered again next visit; nothing breaks.
  }
}

/** When the user last exported a file by hand, for the "back it up" nudge. */
const EXPORT_KEY = "pokedex-binder/last-export";

export function markExport(): number {
  const now = Date.now();
  try {
    localStorage.setItem(EXPORT_KEY, String(now));
  } catch {
    // Not important enough to fail over.
  }
  return now;
}

export function lastExport(): number | null {
  try {
    const value = Number(localStorage.getItem(EXPORT_KEY));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

/** "just now", "4 minutes ago", "3 days ago". */
export function agoText(when: number | null): string {
  if (!when) return "never";
  const seconds = Math.max(0, Math.round((Date.now() - when) / 1000));
  if (seconds < 45) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  if (days < 31) return `${days} day${days === 1 ? "" : "s"} ago`;
  const months = Math.round(days / 30);
  return `${months} month${months === 1 ? "" : "s"} ago`;
}

export interface FileSaveControls extends FileSaveState {
  /** Choose the file (or reconnect/change it). Needs a click; false if it was cancelled. */
  choose: () => Promise<boolean>;
  /** Grant write permission again after a reload. Needs a click. */
  allow: () => Promise<void>;
  /** Stop writing to the file. */
  forget: () => Promise<void>;
}

/**
 * Mirrors the binder into a file the user picked, a moment after each change.
 * A remembered file reattaches on load; until this visit's permission is
 * granted nothing is written and the state says so.
 */
export function useFileBackup(text: string): FileSaveControls {
  const memo = useRef(readMemo());
  const handle = useRef<BinderFileHandle | null>(null);
  const allowed = useRef(false);
  const written = useRef<string | null>(null);
  const asked = useRef(false);
  const latest = useRef(text);
  latest.current = text;
  const [state, setState] = useState<FileSaveState>(() => ({
    supported: fileSaveSupported(),
    name: memo.current?.name ?? null,
    attached: false,
    remembered: false,
    status: "off",
    savedAt: memo.current?.savedAt ?? null,
    error: null,
  }));

  const write = useCallback(async (target: BinderFileHandle, body: string) => {
    setState((previous) => ({ ...previous, status: "saving", error: null }));
    try {
      await writeFile(target, body);
      const savedAt = Date.now();
      writeMemo(target.name, savedAt);
      memo.current = { name: target.name, savedAt };
      written.current = body;
      setState((previous) => ({ ...previous, status: "saved", savedAt, error: null }));
    } catch (error) {
      allowed.current = false;
      setState((previous) => ({
        ...previous,
        status: "error",
        error:
          error instanceof Error && error.name === "NotAllowedError"
            ? "This visit needs permission to write the file."
            : "Couldn't write the file — it may have been moved or renamed.",
      }));
    }
  }, []);

  // A remembered file reattaches on load.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (!fileSaveSupported()) return;
      const stored = await readHandle();
      if (cancelled) return;
      if (!stored) {
        // A file was chosen before and the handle did not survive: offer to
        // reconnect it rather than pretending nothing happened.
        if (memo.current) {
          setState((previous) => ({ ...previous, name: memo.current?.name ?? null }));
        }
        return;
      }
      handle.current = stored;
      const permission = await permissionOf(stored);
      if (cancelled) return;
      allowed.current = permission === "granted";
      setState((previous) => ({
        ...previous,
        name: stored.name,
        attached: true,
        remembered: true,
        status: permission === "granted" ? "ready" : "locked",
      }));
      // A remembered file is only as good as the write that proves it: write
      // once straight away, so the chip goes green only for a file that is
      // really being written.
      if (permission === "granted") void write(stored, latest.current);
    })();
    return () => {
      cancelled = true;
    };
  }, [write]);

  // Every change lands in the file a moment later, so a burst of edits is one
  // write. Nothing else may retrigger this: the saved-at time must not feed back
  // into it, or the file would be rewritten for ever.
  useEffect(() => {
    const target = handle.current;
    if (!target || !allowed.current) return;
    if (written.current === text) return;
    const timer = window.setTimeout(() => {
      void write(target, text);
    }, 900);
    return () => window.clearTimeout(timer);
  }, [text, write]);

  const allow = useCallback(async () => {
    const target = handle.current;
    if (!target) return;
    const granted = await askPermission(target);
    allowed.current = granted;
    setState((previous) => ({ ...previous, status: granted ? "ready" : "locked" }));
    if (granted) await write(target, text);
  }, [text, write]);

  // A remembered file reattaches on load; browsers want a gesture before they
  // grant writing again, so the first click anywhere counts as one.
  useEffect(() => {
    if (!state.attached || state.status !== "locked" || asked.current) return;
    asked.current = true;
    const onGesture = () => {
      void allow();
    };
    window.addEventListener("pointerdown", onGesture, { once: true, capture: true });
    return () => window.removeEventListener("pointerdown", onGesture, { capture: true });
  }, [state.attached, state.status, allow]);

  const choose = useCallback(async () => {
    const picked = await pickFile(memo.current?.name ?? undefined);
    if (!picked) return false;
    const granted = (await permissionOf(picked)) === "granted" || (await askPermission(picked));
    handle.current = picked;
    allowed.current = granted;
    asked.current = true;
    const kept = await storeHandle(picked);
    setState((previous) => ({
      ...previous,
      name: picked.name,
      attached: true,
      remembered: kept,
      status: granted ? "ready" : "locked",
      error: null,
    }));
    if (granted) await write(picked, text);
    return true;
  }, [text, write]);

  const forget = useCallback(async () => {
    handle.current = null;
    allowed.current = false;
    written.current = null;
    await storeHandle(null);
    forgetMemo();
    setState((previous) => ({
      ...previous,
      name: null,
      attached: false,
      remembered: false,
      status: "off",
      savedAt: null,
      error: null,
    }));
  }, []);

  return { ...state, choose, allow, forget };
}
