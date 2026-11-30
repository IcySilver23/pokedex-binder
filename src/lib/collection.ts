import { useCallback, useEffect, useState } from "react";
import { entryKey } from "./dex";

/**
 * The physical printing a copy is, in TCGplayer's own words: "Normal",
 * "Reverse Holofoil", "Holofoil", "1st Edition"… Only printings the market
 * actually lists for that card are ever stored.
 */
export type Variant = string;

/** Tags saved by the short-lived free-form variant picker, mapped to printings. */
const LEGACY_VARIANTS: Record<string, string> = {
  reverse: "Reverse Holofoil",
  holo: "Holofoil",
  first: "1st Edition",
};

export function cleanVariant(value: unknown): Variant | undefined {
  if (typeof value === "string") return value.trim() || undefined;
  if (Array.isArray(value)) {
    for (const item of value) {
      if (typeof item === "string" && LEGACY_VARIANTS[item]) return LEGACY_VARIANTS[item];
    }
  }
  return undefined;
}

/** A specific printing of a card, sitting in its pocket. */
export interface OwnedCard {
  dexId: number;
  productId: number;
  name: string;
  number: string;
  setId: number;
  setName: string;
  setAbbr: string;
  rarity: string;
  type: string;
  hp: string;
  /** Which printing of it this copy is; absent means its cheapest printing. */
  variant?: Variant;
  /**
   * The form this copy lives under when it has its own pocket ("alolan").
   * Absent means it sits in the species pocket, whatever the card art shows.
   */
  form?: string;
}

/** The pocket a copy belongs in: "37" for the species, "37:alolan" for a form. */
export function keyOfCard(card: { dexId: number; form?: string }): string {
  return entryKey(card.dexId, card.form);
}

const STORAGE_KEY = "pokedex-binder/collection/v2";

interface Snapshot {
  cards: Map<string, OwnedCard>;
  /** When this copy last changed, so disk and browser can be compared. */
  updatedAt: number;
}

function toMap(list: unknown): Map<string, OwnedCard> {
  const map = new Map<string, OwnedCard>();
  if (!Array.isArray(list)) return map;
  for (const item of list) {
    const card = item as OwnedCard;
    if (!card || typeof card.dexId !== "number" || typeof card.productId !== "number") {
      continue;
    }
    const variant = cleanVariant(card.variant);
    const copy: OwnedCard = { ...card };
    if (variant) copy.variant = variant;
    else delete copy.variant;
    if (typeof copy.form !== "string" || !copy.form.trim()) delete copy.form;
    else copy.form = copy.form.trim();
    map.set(keyOfCard(copy), copy);
  }
  return map;
}

function load(): Snapshot {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return { cards: new Map(), updatedAt: 0 };
    const parsed = JSON.parse(stored) as { cards?: unknown; updatedAt?: unknown };
    return {
      cards: toMap(parsed?.cards),
      updatedAt: Number(parsed?.updatedAt) || 0,
    };
  } catch {
    return { cards: new Map(), updatedAt: 0 };
  }
}

export interface Collection {
  cards: Map<string, OwnedCard>;
  count: number;
  updatedAt: number;
  add: (card: OwnedCard) => void;
  remove: (key: string) => void;
  /** Change one field of the card in a pocket, e.g. its variant tags. */
  update: (key: string, changes: Partial<OwnedCard>) => void;
  /** Swap in a copy read back from the file on disk. */
  replaceAll: (cards: OwnedCard[], updatedAt: number) => void;
}

/** The cards you own, one printing per pocket, saved in this browser. */
export function useCollection(): Collection {
  const [snapshot, setSnapshot] = useState<Snapshot>(load);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          v: 2,
          updatedAt: snapshot.updatedAt,
          cards: [...snapshot.cards.values()],
        }),
      );
    } catch {
      // Storage blocked or full; the file copy still works.
    }
  }, [snapshot]);

  const add = useCallback((card: OwnedCard) => {
    setSnapshot((prev) => {
      const next = new Map(prev.cards);
      next.set(keyOfCard(card), card);
      return { cards: next, updatedAt: Date.now() };
    });
  }, []);

  const remove = useCallback((key: string) => {
    setSnapshot((prev) => {
      if (!prev.cards.has(key)) return prev;
      const next = new Map(prev.cards);
      next.delete(key);
      return { cards: next, updatedAt: Date.now() };
    });
  }, []);

  const update = useCallback((key: string, changes: Partial<OwnedCard>) => {
    setSnapshot((prev) => {
      const card = prev.cards.get(key);
      if (!card) return prev;
      const merged = { ...card, ...changes };
      const next = new Map(prev.cards);
      // A change can move the copy to another pocket (its own form pocket, or
      // back into the species one), so the key is taken from the result.
      next.delete(key);
      next.set(keyOfCard(merged), merged);
      return { cards: next, updatedAt: Date.now() };
    });
  }, []);

  const replaceAll = useCallback((cards: OwnedCard[], updatedAt: number) => {
    setSnapshot({ cards: toMap(cards), updatedAt });
  }, []);

  return {
    cards: snapshot.cards,
    count: snapshot.cards.size,
    updatedAt: snapshot.updatedAt,
    add,
    remove,
    update,
    replaceAll,
  };
}
