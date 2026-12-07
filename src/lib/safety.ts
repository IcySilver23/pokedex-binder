import { useCallback, useEffect, useRef, useState } from "react";
import { downloadText } from "./backup";

/**
 * Keeping the collection when the browser is wiped.
 *
 * Everything the app stores by itself — the cards, the custom binders, the slot
 * settings — lives in the same site data a "clear browsing data" throws away in
 * one click, and a browser is free to drop it on its own when the disk runs low.
 * Two things close that gap without asking the user to do anything:
 *
 *  - the browser is asked to keep the site's storage (navigator.storage.persist),
 *    which is its promise not to clear the binder to free space;
 *  - a copy is downloaded to the Downloads folder, at most once a day and only
 *    when something changed, so a cleared browser still has yesterday's binder
 *    as a plain file. Downloads are ordinary files, outside site data, and they
 *    import with the same button an export does.
 *
 * A file the binder writes itself (see fileBackup) is better than either, so the
 * daily copy stands aside while one is attached and permitted.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** How long after a change the copy is taken, so a burst of edits is one file. */
const COPY_DELAY_MS = 4000;

const MEMO_KEY = "pokedex-binder/daily-copy/v1";

/** "persisted" the browser promises to keep it, "evictable" it may not. */
export type StorageGuard = "checking" | "persisted" | "evictable" | "unsupported";

interface Memo {
  /** The user wants a copy in Downloads without having to ask for one. */
  enabled: boolean;
  /** When the last automatic copy was taken. */
  lastAt: number;
  /** The change stamp that copy was made from, so an unchanged binder is quiet. */
  lastStamp: number;
  /** How many cards it held, to notice a binder that has since been emptied. */
  lastCount: number;
}

const FRESH: Memo = { enabled: true, lastAt: 0, lastStamp: 0, lastCount: 0 };

function readMemo(): Memo {
  try {
    const raw = localStorage.getItem(MEMO_KEY);
    if (!raw) return FRESH;
    const parsed = JSON.parse(raw) as Partial<Memo>;
    return {
      enabled: parsed.enabled !== false,
      lastAt: Number(parsed.lastAt) || 0,
      lastStamp: Number(parsed.lastStamp) || 0,
      lastCount: Number(parsed.lastCount) || 0,
    };
  } catch {
    return FRESH;
  }
}

function writeMemo(memo: Memo): void {
  try {
    localStorage.setItem(MEMO_KEY, JSON.stringify(memo));
  } catch {
    // The next visit just cannot tell when the last copy was taken.
  }
}

/** The name a copy taken at `when` is saved under, for the menu to name it. */
export function copyFileName(when: number = Date.now()): string {
  const day = new Date(when);
  const month = String(day.getMonth() + 1).padStart(2, "0");
  const date = String(day.getDate()).padStart(2, "0");
  return `pokedex-binder-backup-${day.getFullYear()}-${month}-${date}.json`;
}

function storageManager(): StorageManager | null {
  if (typeof navigator === "undefined") return null;
  return navigator.storage ?? null;
}

async function guardState(): Promise<StorageGuard> {
  const storage = storageManager();
  if (!storage?.persisted) return "unsupported";
  try {
    return (await storage.persisted()) ? "persisted" : "evictable";
  } catch {
    return "unsupported";
  }
}

/**
 * Ask the browser to keep the site's storage. Firefox shows a prompt, so this
 * has to come from a click there; the hook below uses the first one.
 */
async function guardProtection(): Promise<StorageGuard> {
  const storage = storageManager();
  if (!storage?.persist) return "unsupported";
  try {
    return (await storage.persist()) ? "persisted" : "evictable";
  } catch {
    return "unsupported";
  }
}

export interface DailyCopy {
  enabled: boolean;
  /** When the last copy was taken, or null if none has been yet. */
  lastAt: number | null;
  setEnabled: (on: boolean) => void;
  /** Take one now, whatever the day and the stamp say. */
  saveNow: () => void;
}

export interface SafetyState {
  /** What this browser promises about keeping the collection. */
  guard: StorageGuard;
  /** Ask it again (needs a click in Firefox). */
  protect: () => Promise<void>;
  daily: DailyCopy;
  /** A file the binder writes itself is carrying the copy instead. */
  paused: boolean;
  /** The last copy held cards, and the binder holds none now. */
  emptied: boolean;
  /** How many cards that copy holds, for the warning above. */
  lastCount: number;
}

interface Options {
  /** The JSON an import would restore: exactly what the copy holds. */
  text: string;
  /** Newest change across the stores; equal stamps mean nothing to save. */
  stamp: number;
  count: number;
  /** True while a file the binder writes itself is attached. */
  paused: boolean;
}

/**
 * Protects the binder from the browser losing its data: a storage-protection
 * request, and a downloaded copy a day whenever the binder changed.
 */
export function useSafety({ text, stamp, count, paused }: Options): SafetyState {
  const [guard, setGuard] = useState<StorageGuard>("checking");
  const [memo, setMemo] = useState<Memo>(readMemo);
  const memoRef = useRef(memo);
  memoRef.current = memo;

  const latest = useRef({ text, stamp, count });
  latest.current = { text, stamp, count };
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  useEffect(() => {
    let cancelled = false;
    void guardState().then((state) => {
      if (!cancelled) setGuard(state);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Firefox only answers from a click, and Chrome may say no to another visit,
  // so the first click anywhere is used to ask again. Nothing is written if the
  // answer is no.
  useEffect(() => {
    if (guard !== "evictable") return;
    const onGesture = () => {
      void guardProtection().then(setGuard);
    };
    window.addEventListener("pointerdown", onGesture, { once: true, capture: true });
    return () => window.removeEventListener("pointerdown", onGesture, { capture: true });
  }, [guard]);

  /**
   * Take the copy. A download is a real file in the user's Downloads folder, so
   * clearing the browser cannot reach it; the stamp keeps an unchanged binder
   * from being written again.
   */
  const copy = useCallback(() => {
    const { text: body, stamp: at, count: size } = latest.current;
    if (!size) return;
    downloadText(body, copyFileName());
    const next: Memo = { ...memoRef.current, lastAt: Date.now(), lastStamp: at, lastCount: size };
    memoRef.current = next;
    writeMemo(next);
    setMemo(next);
  }, []);

  /**
   * A copy a day, and only when there is something new to put in it. Called
   * after a change, once a minute while the app stays open, and whenever the
   * page is brought back — so a binder kept open over midnight still gets one.
   */
  const maybeCopy = useCallback(() => {
    const { stamp: at, count: size } = latest.current;
    const current = memoRef.current;
    if (!current.enabled || pausedRef.current) return;
    if (!size) return;
    if (at <= current.lastStamp) return;
    if (current.lastAt && Date.now() - current.lastAt < DAY_MS) return;
    copy();
  }, [copy]);

  // A change is saved a few seconds later, so moving three cards is one file.
  useEffect(() => {
    if (paused) return;
    const timer = window.setTimeout(maybeCopy, COPY_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [stamp, count, paused, maybeCopy, memo.enabled, memo.lastStamp, memo.lastAt]);

  useEffect(() => {
    const tick = window.setInterval(maybeCopy, 60 * 1000);
    const onVisible = () => {
      if (document.visibilityState === "visible") maybeCopy();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(tick);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [maybeCopy]);

  const setEnabled = useCallback((on: boolean) => {
    const next: Memo = { ...memoRef.current, enabled: on };
    memoRef.current = next;
    writeMemo(next);
    setMemo(next);
  }, []);

  const protect = useCallback(async () => {
    setGuard(await guardProtection());
  }, []);

  return {
    guard,
    protect,
    paused,
    emptied: memo.lastCount > 0 && count === 0,
    lastCount: memo.lastCount,
    daily: {
      enabled: memo.enabled,
      lastAt: memo.lastAt || null,
      setEnabled,
      saveNow: copy,
    },
  };
}
