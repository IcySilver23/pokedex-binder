import { useCallback, useEffect, useState } from "react";

/**
 * Binder-wide choices about how much the Pokédex spreads out. Each one adds a
 * pocket for a whole family of forms rather than waiting for you to add a card
 * of that form first.
 */
export interface BinderSettings {
  /** Alolan, Galarian, Hisuian and Paldean forms get their own slots. */
  regionalForms: boolean;
  /** Mega (and Primal) forms get their own slots. */
  megaForms: boolean;
  /**
   * Everything else that stands on its own: Rotom's appliances, the Therian and
   * Origin formes, Urshifu's styles, Ogerpon's masks, Kyurem, Necrozma…
   */
  otherForms: boolean;
}

export const DEFAULT_SETTINGS: BinderSettings = {
  regionalForms: false,
  megaForms: false,
  otherForms: false,
};

const STORAGE_KEY = "pokedex-binder/settings/v1";

/** Reads settings out of a stored copy, a backup file or the disk copy. */
export function cleanSettings(value: unknown): BinderSettings | null {
  if (!value || typeof value !== "object") return null;
  const raw = value as Partial<BinderSettings>;
  return {
    regionalForms: raw.regionalForms === true,
    megaForms: raw.megaForms === true,
    otherForms: raw.otherForms === true,
  };
}

interface Snapshot {
  settings: BinderSettings;
  /** When the switches last changed, so the disk copy knows it is behind. */
  updatedAt: number;
}

function load(): Snapshot {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return { settings: DEFAULT_SETTINGS, updatedAt: 0 };
    const parsed = JSON.parse(stored) as { updatedAt?: unknown };
    const settings = cleanSettings(parsed);
    if (!settings) return { settings: DEFAULT_SETTINGS, updatedAt: 0 };
    return { settings, updatedAt: Number(parsed.updatedAt) || 0 };
  } catch {
    return { settings: DEFAULT_SETTINGS, updatedAt: 0 };
  }
}

export interface SettingsStore {
  settings: BinderSettings;
  updatedAt: number;
  /** Flip one choice; it is saved as soon as it changes. */
  set: (key: keyof BinderSettings, value: boolean) => void;
  /** Take a whole set from a restored backup. */
  replace: (next: BinderSettings) => void;
}

export function useBinderSettings(): SettingsStore {
  const [snapshot, setSnapshot] = useState<Snapshot>(load);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ ...snapshot.settings, updatedAt: snapshot.updatedAt }),
      );
    } catch {
      // Storage blocked: the choice lasts for this visit only.
    }
  }, [snapshot]);

  const set = useCallback((key: keyof BinderSettings, value: boolean) => {
    setSnapshot((prev) =>
      prev.settings[key] === value
        ? prev
        : { settings: { ...prev.settings, [key]: value }, updatedAt: Date.now() },
    );
  }, []);

  const replace = useCallback((next: BinderSettings) => {
    setSnapshot({
      settings: cleanSettings(next) ?? DEFAULT_SETTINGS,
      updatedAt: Date.now(),
    });
  }, []);

  return { settings: snapshot.settings, updatedAt: snapshot.updatedAt, set, replace };
}
