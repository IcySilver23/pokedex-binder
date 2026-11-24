import raw from "../data/pokedex.json";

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

/* ------------------------------------------------------------ page layout */
/*
 * Every generation starts on a fresh page. With a flat nine-per-page grid a
 * generation boundary falls mid-page, so "Gen II" landed on a sheet holding
 * seven Gen I cards first and highlighted Gen I. Starting each generation at
 * the top of its own page makes the chips land on the generation they name.
 */
const PAGES: Pokemon[][] = [];
const PAGE_OF = new Map<number, number>();
const SLOT_OF = new Map<number, number>();

for (const generation of GENERATIONS) {
  const entries = DEX.filter(
    (entry) => entry.id >= generation.from && entry.id <= generation.to,
  );
  entries.forEach((entry, index) => {
    const slot = index % PER_PAGE;
    if (slot === 0) PAGES.push([]);
    PAGES[PAGES.length - 1].push(entry);
    PAGE_OF.set(entry.id, PAGES.length);
    SLOT_OF.set(entry.id, slot);
  });
}

export const TOTAL_PAGES = PAGES.length;

/** Zero-based pocket index (0-8) for a dex number. */
export function slotOf(id: number): number {
  return SLOT_OF.get(id) ?? 0;
}

export function pageOf(id: number): number {
  return PAGE_OF.get(id) ?? 1;
}

/** The generation a page belongs to, taken from its first pocket. */
export function generationOfPage(page: number): Generation {
  const first = PAGES[page - 1]?.[0];
  return first ? generationOf(first.id) : GENERATIONS[0];
}

/* --------------------------------------------------------- binder spreads */
/*
 * A binder lies open two pages at a time, hinged at the spine. Page 1 sits on
 * its own against the inside front cover, so spread 2 is pages 2–3, spread 3 is
 * pages 4–5, and so on.
 */
export const TOTAL_SPREADS = 1 + Math.ceil((TOTAL_PAGES - 1) / 2);

export function spreadOf(page: number): number {
  return page <= 1 ? 1 : Math.floor(page / 2) + 1;
}

/** First page of a spread — the anchor the binder navigates to. */
export function spreadStart(spread: number): number {
  return spread <= 1 ? 1 : spread * 2 - 2;
}

/** The one or two pages bound together in a spread. */
export function pagesOfSpread(spread: number): number[] {
  if (spread <= 1) return [1];
  return [spread * 2 - 2, spread * 2 - 1].filter(
    (page) => page >= 1 && page <= TOTAL_PAGES,
  );
}

export interface BinderSpot {
  page: number;
  pocket: number;
  row: number;
  col: number;
}

export function spotOf(id: number): BinderSpot {
  const slot = slotOf(id);
  return {
    page: pageOf(id),
    pocket: slot + 1,
    row: Math.floor(slot / PER_ROW) + 1,
    col: (slot % PER_ROW) + 1,
  };
}

export function cardsOnPage(page: number): Pokemon[] {
  return PAGES[page - 1] ?? [];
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
