import { useEffect, useRef, useState } from "react";
import type { OwnedCard } from "./collection";
import { cleanBinders, type CustomBinder } from "./custom";
import { cleanSettings, type BinderSettings } from "./settings";

export interface Backup {
  cards: OwnedCard[];
  /** null when the file predates custom binders. */
  custom: CustomBinder[] | null;
  /** Which families have slots of their own; null when the file predates them. */
  settings: BinderSettings | null;
  updatedAt: number;
}

const ENDPOINT = "/api/binder";

/**
 * Read the copy the dev server keeps in binder-data.json.
 * Returns null when the app is not being served by that server (a static
 * build, a different host), in which case the browser copy is all there is.
 */
export async function readBackup(): Promise<Backup | null> {
  try {
    const response = await fetch(ENDPOINT, { cache: "no-store" });
    if (!response.ok) return null;
    const data = (await response.json()) as {
      cards?: unknown;
      custom?: unknown;
      settings?: unknown;
      updatedAt?: unknown;
    };
    if (!Array.isArray(data.cards)) return null;
    return {
      cards: data.cards as OwnedCard[],
      custom: Array.isArray(data.custom) ? cleanBinders(data.custom) : null,
      settings: cleanSettings(data.settings),
      updatedAt: Number(data.updatedAt) || 0,
    };
  } catch {
    return null;
  }
}

export async function writeBackup(backup: Backup): Promise<boolean> {
  try {
    const response = await fetch(ENDPOINT, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        cards: backup.cards,
        custom: backup.custom ?? [],
        settings: backup.settings,
        updatedAt: backup.updatedAt,
      }),
    });
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * The binder as one JSON document — what Export writes, and what the auto-save
 * file holds, so either can be imported again.
 */
export function binderPayload(
  cards: Map<string, OwnedCard>,
  custom: CustomBinder[],
  settings: BinderSettings,
): string {
  return JSON.stringify(
    {
      app: "pokedex-binder",
      v: 3,
      exportedAt: new Date().toISOString(),
      cards: [...cards.values()],
      custom,
      // The slots the binder was laid out with, so restoring the file restores
      // the same pages.
      settings,
    },
    null,
    2,
  );
}

/**
 * Hand a JSON document to the browser's downloads — a plain file on the user's
 * disk, out of reach of a cleared browser.
 */
export function downloadText(text: string, filename: string): void {
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Download the binder as a plain JSON file the user keeps wherever they like. */
export function exportBinder(
  cards: Map<string, OwnedCard>,
  custom: CustomBinder[],
  settings: BinderSettings,
): void {
  downloadText(
    binderPayload(cards, custom, settings),
    `pokedex-binder-${new Date().toISOString().slice(0, 10)}.json`,
  );
}

/** Read a file exported by exportBinder (or a binder-data.json) back in. */
export function parseBinderFile(
  text: string,
): { cards: OwnedCard[]; custom: CustomBinder[] | null; settings: BinderSettings | null } | null {
  try {
    const data = JSON.parse(text) as { cards?: unknown; custom?: unknown; settings?: unknown };
    if (!Array.isArray(data.cards)) return null;
    const cards: OwnedCard[] = [];
    for (const item of data.cards) {
      const card = item as OwnedCard;
      if (
        !card ||
        typeof card !== "object" ||
        typeof card.dexId !== "number" ||
        typeof card.productId !== "number"
      ) {
        return null;
      }
      cards.push(card);
    }
    return {
      cards,
      custom: Array.isArray(data.custom) ? cleanBinders(data.custom) : null,
      settings: cleanSettings(data.settings),
    };
  } catch {
    return null;
  }
}

export type BackupStatus = "checking" | "saving" | "saved" | "offline";

interface Options {
  cards: Map<string, OwnedCard>;
  custom: CustomBinder[];
  settings: BinderSettings;
  /** Newest change across both stores, so one stamp covers the whole file. */
  updatedAt: number;
  restoreCards: (cards: OwnedCard[], updatedAt: number) => void;
  restoreCustom: (binders: CustomBinder[], updatedAt: number) => void;
  restoreSettings: (settings: BinderSettings) => void;
}

/**
 * Keeps a copy of the binder — collection and custom binders alike — in a real
 * file beside the project, so wiping the browser's storage cannot take it with
 * it. The fresher of the two copies wins: a cleared browser is restored from
 * disk, and a browser that got ahead of disk (offline, or before the first
 * write) is not overwritten.
 */
export function useDiskBackup({
  cards,
  custom,
  settings,
  updatedAt,
  restoreCards,
  restoreCustom,
  restoreSettings,
}: Options): BackupStatus {
  const [status, setStatus] = useState<BackupStatus>("checking");
  const available = useRef(false);
  const stamp = useRef(updatedAt);
  stamp.current = updatedAt;
  const restoreCardsRef = useRef(restoreCards);
  restoreCardsRef.current = restoreCards;
  const restoreCustomRef = useRef(restoreCustom);
  restoreCustomRef.current = restoreCustom;
  const restoreSettingsRef = useRef(restoreSettings);
  restoreSettingsRef.current = restoreSettings;

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const disk = await readBackup();
      if (cancelled) return;
      if (!disk) {
        setStatus("offline");
        return;
      }
      available.current = true;
      if (disk.updatedAt > stamp.current) {
        if (disk.cards.length) restoreCardsRef.current(disk.cards, disk.updatedAt);
        if (disk.custom?.length) restoreCustomRef.current(disk.custom, disk.updatedAt);
        if (disk.settings) restoreSettingsRef.current(disk.settings);
      }
      setStatus("saved");
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!available.current) return;
    setStatus("saving");
    const timer = window.setTimeout(() => {
      void writeBackup({ cards: [...cards.values()], custom, settings, updatedAt }).then((ok) => {
        setStatus(ok ? "saved" : "offline");
      });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [cards, custom, settings, updatedAt]);

  return status;
}
