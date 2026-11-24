import { useCallback, useEffect, useState } from "react";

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

/** A specific printing of a card, sitting in its species' pocket. */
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
}

const STORAGE_KEY = "pokedex-binder/collection/v2";

interface Snapshot {
  cards: Map<number, OwnedCard>;
  /** When this copy last changed, so disk and browser can be compared. */
  updatedAt: number;
}

function toMap(list: unknown): Map<number, OwnedCard> {
  const map = new Map<number, OwnedCard>();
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
    map.set(card.dexId, copy);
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
  cards: Map<number, OwnedCard>;
  count: number;
  updatedAt: number;
  add: (card: OwnedCard) => void;
  remove: (dexId: number) => void;
  /** Change one field of the card in a pocket, e.g. its variant tags. */
  update: (dexId: number, changes: Partial<OwnedCard>) => void;
  /** Swap in a copy read back from the file on disk. */
  replaceAll: (cards: OwnedCard[], updatedAt: number) => void;
}

/** The cards you own, one printing per dex pocket, saved in this browser. */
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
      next.set(card.dexId, card);
      return { cards: next, updatedAt: Date.now() };
    });
  }, []);

  const remove = useCallback((dexId: number) => {
    setSnapshot((prev) => {
      if (!prev.cards.has(dexId)) return prev;
      const next = new Map(prev.cards);
      next.delete(dexId);
      return { cards: next, updatedAt: Date.now() };
    });
  }, []);

  const update = useCallback((dexId: number, changes: Partial<OwnedCard>) => {
    setSnapshot((prev) => {
      const card = prev.cards.get(dexId);
      if (!card) return prev;
      const next = new Map(prev.cards);
      next.set(dexId, { ...card, ...changes });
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
