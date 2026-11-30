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
}

export const DEFAULT_SETTINGS: BinderSettings = {
  regionalForms: false,
  megaForms: false,
};

const STORAGE_KEY = "pokedex-binder/settings/v1";

function load(): BinderSettings {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(stored) as Partial<BinderSettings> | null;
    return {
      regionalForms: parsed?.regionalForms === true,
      megaForms: parsed?.megaForms === true,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export interface SettingsStore {
  settings: BinderSettings;
  /** Flip one choice; it is saved as soon as it changes. */
  set: (key: keyof BinderSettings, value: boolean) => void;
}

export function useBinderSettings(): SettingsStore {
  const [settings, setSettings] = useState<BinderSettings>(load);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Storage blocked: the choice lasts for this visit only.
    }
  }, [settings]);

  const set = useCallback((key: keyof BinderSettings, value: boolean) => {
    setSettings((prev) => (prev[key] === value ? prev : { ...prev, [key]: value }));
  }, []);

  return { settings, set };
}
