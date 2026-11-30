export interface CatalogSet {
  id: number;
  name: string;
  abbr: string;
  released: string;
}

import { entryKey, pokemon } from "./dex";
import { formOfName } from "./forms";

export interface CatalogCard {
  productId: number;
  /** National dex number, or 0 for Trainer cards, which have no Pokédex pocket. */
  dexId: number;
  setIndex: number;
  number: string;
  name: string;
  rarity: string;
  type: string;
  hp: string;
  /** Form this printing carries, when its name has one: "alolan", "teal-mask"… */
  form?: string;
  /** The form in words: "Alolan", "Teal Mask". */
  formLabel?: string;
}

export interface Catalog {
  sets: CatalogSet[];
  cards: CatalogCard[];
  /** Normalised printed number ("6/25") -> every printing with that number. */
  byNumber: Map<string, CatalogCard[]>;
  /** National dex number -> every printing of that species, newest set first. */
  byDex: Map<number, CatalogCard[]>;
  /** Entry key ("37" or "37:alolan") -> the printings of that pocket. */
  byEntry: Map<string, CatalogCard[]>;
  /** Product id -> its card, so a stored copy can be traced back to its form. */
  byProduct: Map<number, CatalogCard>;
  /** Printed numerator "6" -> every number that starts with it ("6/25", "6/102"). */
  byNumerator: Map<string, string[]>;
}

interface RawCatalog {
  generated: string;
  sets: CatalogSet[];
  rarities: string[];
  types: string[];
  cards: [number, number, number, number, number, string, string, string][];
}

const CATALOG_URL = `${import.meta.env.BASE_URL}catalog.json`;

/**
 * The number exactly as printed, with zero padding removed and any prefix kept:
 * "006/025" -> "6/25", "tg01/TG30" -> "TG1/TG30", "sm04" -> "SM04".
 */
export function normalizeNumber(raw: string): string {
  const value = raw.trim().toUpperCase().replace(/\s+/g, "");
  const slashed = value.match(/^([A-Z]*)(\d+)\/([A-Z]*)(\d+)$/);
  if (slashed) {
    const [, p1, n1, p2, n2] = slashed;
    return `${p1}${Number(n1)}/${p2}${Number(n2)}`;
  }
  return value;
}

/**
 * Finds cards by name: an exact name first, then names that start with what was
 * typed, shortest first — so "reshiram" leads with Reshiram itself, then
 * "Reshiram (Full Art)", before "N's Reshiram" and "Reshiram & Zekrom GX".
 */
export function searchCardsByName(
  cards: CatalogCard[],
  raw: string,
  limit: number,
): CatalogCard[] {
  const term = raw.trim().toLowerCase();
  if (term.length < 2) return [];
  const rank = (name: string) => {
    const lower = name.toLowerCase();
    if (lower === term) return 0;
    if (lower.startsWith(term)) return 1;
    return 2;
  };
  return cards
    .filter((card) => card.name.toLowerCase().includes(term))
    .sort((a, b) => rank(a.name) - rank(b.name) || a.name.length - b.name.length)
    .slice(0, limit);
}

export function cardThumb(productId: number): string {
  return `https://tcgplayer-cdn.tcgplayer.com/product/${productId}_200w.jpg`;
}

export function cardImage(productId: number): string {
  return `https://tcgplayer-cdn.tcgplayer.com/product/${productId}_400w.jpg`;
}

export function cardLarge(productId: number): string {
  return `https://tcgplayer-cdn.tcgplayer.com/product/${productId}_in_1000x1000.jpg`;
}

/** The public product page, where the card can actually be bought. */
export function cardUrl(productId: number): string {
  return `https://www.tcgplayer.com/product/${productId}`;
}

let pending: Promise<Catalog> | null = null;

/** Loads the catalog built by `npm run cards` (public/catalog.json). */
export function loadCatalog(): Promise<Catalog> {
  if (!pending) pending = fetchCatalog();
  return pending;
}

async function fetchCatalog(): Promise<Catalog> {
  const res = await fetch(CATALOG_URL);
  if (!res.ok) throw new Error(`Card catalog unavailable (HTTP ${res.status})`);
  const raw = (await res.json()) as RawCatalog;

  // Keep catalog order: card.setIndex points into this exact array.
  const sets = raw.sets;

  const cards: CatalogCard[] = raw.cards.map(
    ([productId, dexId, setIndex, rarityIndex, typeIndex, number, name, hp]) => {
      // Forms are read off the name, since TCGplayer only sends one per product.
      const species = dexId > 0 ? pokemon(dexId)?.name : undefined;
      const form = species ? formOfName(name, species) : null;
      const card: CatalogCard = {
        productId,
        dexId,
        setIndex,
        number,
        name,
        rarity: raw.rarities[rarityIndex] ?? "",
        type: raw.types[typeIndex] ?? "",
        hp,
      };
      if (form) {
        card.form = form.key;
        card.formLabel = form.label;
      }
      return card;
    },
  );

  const byNumber = new Map<string, CatalogCard[]>();
  const byDex = new Map<number, CatalogCard[]>();
  const byEntry = new Map<string, CatalogCard[]>();
  const byProduct = new Map<number, CatalogCard>();
  const byNumerator = new Map<string, string[]>();

  for (const card of cards) {
    // Trainers (dexId 0) are searchable in custom binders but have no Pokédex
    // pocket, so they stay out of the species and number indexes the dex binder
    // uses to fill a pocket.
    if (card.dexId <= 0) continue;

    const numbers = byNumber.get(card.number);
    if (numbers) numbers.push(card);
    else byNumber.set(card.number, [card]);

    const prints = byDex.get(card.dexId);
    if (prints) prints.push(card);
    else byDex.set(card.dexId, [card]);

    // A form card belongs to its own pocket when that pocket exists; otherwise
    // it is simply another printing of the species, which is where it lives.
    const key = entryKey(card.dexId, card.form);
    const pocket = byEntry.get(key);
    if (pocket) pocket.push(card);
    else byEntry.set(key, [card]);
  }

  for (const card of cards) byProduct.set(card.productId, card);

  const newestFirst = (a: CatalogCard, b: CatalogCard) => {
    const sa = sets[a.setIndex]?.released ?? "";
    const sb = sets[b.setIndex]?.released ?? "";
    if (sa !== sb) return sb.localeCompare(sa);
    return a.number.localeCompare(b.number, undefined, { numeric: true });
  };

  for (const list of byNumber.values()) list.sort(newestFirst);
  for (const list of byDex.values()) list.sort(newestFirst);
  for (const list of byEntry.values()) list.sort(newestFirst);

  for (const number of byNumber.keys()) {
    const numerator = number.split("/")[0];
    const list = byNumerator.get(numerator);
    if (list) list.push(number);
    else byNumerator.set(numerator, [number]);
  }

  return { sets, cards, byNumber, byDex, byEntry, byProduct, byNumerator };
}
