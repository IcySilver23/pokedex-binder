import raw from "../data/pokedex.json";
import { formLabel } from "./forms";

export type TypeName =
  | "normal"
  | "fire"
  | "water"
  | "electric"
  | "grass"
  | "ice"
  | "fighting"
  | "poison"
  | "ground"
  | "flying"
  | "psychic"
  | "bug"
  | "rock"
  | "ghost"
  | "dragon"
  | "dark"
  | "steel"
  | "fairy";

export interface Pokemon {
  id: number;
  name: string;
  types: TypeName[];
  gen: number;
}

export const DEX = raw as unknown as Pokemon[];
export const TOTAL = DEX.length;

/** Cards per binder page: the classic 3 x 3 nine-pocket sheet. */
export const PER_PAGE = 9;
export const PER_ROW = 3;

const BY_ID = new Map(DEX.map((p) => [p.id, p]));

export function pokemon(id: number): Pokemon | undefined {
  return BY_ID.get(id);
}

export interface Generation {
  num: number;
  label: string;
  region: string;
  from: number;
  to: number;
}

export const GENERATIONS: Generation[] = [
  { num: 1, label: "Gen I", region: "Kanto", from: 1, to: 151 },
  { num: 2, label: "Gen II", region: "Johto", from: 152, to: 251 },
  { num: 3, label: "Gen III", region: "Hoenn", from: 252, to: 386 },
  { num: 4, label: "Gen IV", region: "Sinnoh", from: 387, to: 493 },
  { num: 5, label: "Gen V", region: "Unova", from: 494, to: 649 },
  { num: 6, label: "Gen VI", region: "Kalos", from: 650, to: 721 },
  { num: 7, label: "Gen VII", region: "Alola", from: 722, to: 809 },
  { num: 8, label: "Gen VIII", region: "Galar", from: 810, to: 905 },
  { num: 9, label: "Gen IX", region: "Paldea", from: 906, to: 1025 },
];

export function generationOf(id: number): Generation {
  return GENERATIONS.find((g) => id >= g.from && id <= g.to) ?? GENERATIONS[0];
}

/* -------------------------------------------------------------- entries */
/*
 * A pocket belongs to an *entry*, not to a dex number: the species itself
 * ("037 Vulpix") or one of its forms ("037:alolan — Alolan Vulpix") when the
 * user has asked for that form to stand on its own. Everything else in the app
 * addresses a pocket by the entry key, which is stable whether or not the form
 * is enabled.
 */

export interface DexEntry {
  /** "37" for the species, "37:alolan" for a form with its own pocket. */
  key: string;
  dexId: number;
  /** "Vulpix" or "Alolan Vulpix". */
  name: string;
  /** Form slug, absent for the species pocket. */
  form?: string;
  /** "Alolan", absent for the species pocket. */
  formLabel?: string;
  types: TypeName[];
  gen: number;
  pokemon: Pokemon;
}

/** A form the user has given its own pocket. */
export interface FormRef {
  dexId: number;
  form: string;
}

export function entryKey(dexId: number, form?: string): string {
  return form ? `${dexId}:${form}` : String(dexId);
}

export function entryOfCard(card: { dexId: number; form?: string }): string {
  return entryKey(card.dexId, card.form);
}

export interface BinderSpot {
  page: number;
  pocket: number;
  row: number;
  col: number;
}

export interface DexLayout {
  /** Every pocket in binder order: species, then its enabled forms. */
  entries: DexEntry[];
  byKey: Map<string, DexEntry>;
  /** Nine to a page, a fresh page at every generation. */
  pages: DexEntry[][];
  totalPages: number;
  totalSpreads: number;
  indexOf: (key: string) => number;
  pageOf: (key: string) => number;
  spotOf: (key: string) => BinderSpot;
  spreadOf: (page: number) => number;
  spreadStart: (spread: number) => number;
  pagesOfSpread: (spread: number) => number[];
  generationOfPage: (page: number) => Generation;
  /** The pocket a card belongs in, when the layout has one. */
  entryOf: (card: { dexId: number; form?: string } | null | undefined) => DexEntry | undefined;
}

/**
 * Builds the pocket list. With no forms enabled this is the plain 1025-pocket
 * dex; every enabled form is inserted directly after its species, so a form
 * lives next to the Pokémon it belongs to and later pockets shift by one.
 */
export function buildLayout(forms: readonly FormRef[] = []): DexLayout {
  const wanted = new Map<number, string[]>();
  for (const form of forms) {
    if (!form || typeof form.dexId !== "number" || !form.form) continue;
    const list = wanted.get(form.dexId) ?? [];
    if (!list.includes(form.form)) list.push(form.form);
    wanted.set(form.dexId, list);
  }

  const entries: DexEntry[] = [];
  for (const species of DEX) {
    entries.push({
      key: entryKey(species.id),
      dexId: species.id,
      name: species.name,
      types: species.types,
      gen: species.gen,
      pokemon: species,
    });
    for (const form of (wanted.get(species.id) ?? []).sort()) {
      const label = formLabel(form);
      entries.push({
        key: entryKey(species.id, form),
        dexId: species.id,
        name: `${label} ${species.name}`,
        form,
        formLabel: label,
        types: species.types,
        gen: species.gen,
        pokemon: species,
      });
    }
  }

  const byKey = new Map<string, DexEntry>();
  const indexOfKey = new Map<string, number>();
  const pageOfKey = new Map<string, number>();
  const slotOfKey = new Map<string, number>();
  const pages: DexEntry[][] = [];

  let previousGen = 0;
  entries.forEach((entry, index) => {
    // Nine pockets to a page, and a new generation always starts at the top of
    // a fresh one rather than mid-page.
    const current = pages[pages.length - 1];
    if (!current || current.length === PER_PAGE || entry.gen !== previousGen) pages.push([]);
    previousGen = entry.gen;
    const page = pages.length;
    const slot = pages[page - 1].length;
    pages[page - 1].push(entry);
    byKey.set(entry.key, entry);
    indexOfKey.set(entry.key, index);
    pageOfKey.set(entry.key, page);
    slotOfKey.set(entry.key, slot);
  });

  const totalPages = Math.max(1, pages.length);
  const totalSpreads = 1 + Math.ceil((totalPages - 1) / 2);

  const pageOf = (key: string) => pageOfKey.get(key) ?? 1;
  const spreadOf = (page: number) => (page <= 1 ? 1 : Math.floor(page / 2) + 1);

  return {
    entries,
    byKey,
    pages,
    totalPages,
    totalSpreads,
    indexOf: (key) => indexOfKey.get(key) ?? 0,
    pageOf,
    spotOf: (key) => {
      const slot = slotOfKey.get(key) ?? 0;
      return {
        page: pageOf(key),
        pocket: slot + 1,
        row: Math.floor(slot / PER_ROW) + 1,
        col: (slot % PER_ROW) + 1,
      };
    },
    spreadOf,
    spreadStart: (spread) => (spread <= 1 ? 1 : spread * 2 - 2),
    pagesOfSpread: (spread) =>
      spread <= 1
        ? [1]
        : [spread * 2 - 2, spread * 2 - 1].filter((page) => page >= 1 && page <= totalPages),
    generationOfPage: (page) => {
      const first = pages[page - 1]?.[0];
      return first ? generationOf(first.dexId) : GENERATIONS[0];
    },
    entryOf: (card) => (card ? byKey.get(entryOfCard(card)) : undefined),
  };
}

/** The plain dex, for anything that needs a pocket list before the app boots. */
export const BASE_LAYOUT = buildLayout();

export function cardsOnPage(layout: DexLayout, page: number): DexEntry[] {
  return layout.pages[page - 1] ?? [];
}

export function pad(id: number): string {
  return String(id).padStart(4, "0");
}

export function artUrl(id: number): string {
  return `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/home/${id}.png`;
}

export const TYPE_COLORS: Record<TypeName, string> = {
  normal: "#A8A77A",
  fire: "#EE8130",
  water: "#6390F0",
  electric: "#F7D02C",
  grass: "#7AC74F",
  ice: "#96D9D6",
  fighting: "#C22E28",
  poison: "#A33EA1",
  ground: "#E2BF65",
  flying: "#A98FF3",
  psychic: "#F95587",
  bug: "#A6B91A",
  rock: "#B6A136",
  ghost: "#735797",
  dragon: "#6F35FC",
  dark: "#705746",
  steel: "#B7B7CE",
  fairy: "#D685AD",
};

export const ALL_TYPES = Object.keys(TYPE_COLORS) as TypeName[];

/** Two-stop gradient colours for a card face. */
export function cardColors(types: TypeName[]): [string, string] {
  const first = TYPE_COLORS[types[0] ?? "normal"];
  const second = types[1]
    ? TYPE_COLORS[types[1]]
    : `color-mix(in srgb, ${first} 52%, #101a2c)`;
  return [first, second];
}

/** Readable ink colour on a coloured chip. */
export function inkOn(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const luma = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luma > 0.62 ? "#111827" : "#ffffff";
}
