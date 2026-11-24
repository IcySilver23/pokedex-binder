import { useCallback, useEffect, useState } from "react";

/** Tile colours offered for stickers, art panels and sleeve notes. */
export const TINTS = ["ink", "plum", "teal", "sun", "rose", "moss"] as const;
export type Tint = (typeof TINTS)[number];

/** How many pockets wide and tall a picture reaches. */
export interface Span {
  cols: number;
  rows: number;
}

export interface CardSlot {
  kind: "card";
  productId: number;
  name: string;
  number: string;
  setName: string;
}

export interface TileSlot {
  kind: "tile";
  text: string;
  tint: Tint;
}

export interface ArtSlot {
  kind: "art";
  /** Downscaled data URL of the picture the user imported. */
  src: string;
  text: string;
  tint: Tint;
  span: Span;
}

/** One pocket of a custom page: a card, a coloured tile, a picture, or empty. */
export type CustomSlot = CardSlot | TileSlot | ArtSlot | null;

export interface CustomPage {
  id: string;
  cells: CustomSlot[];
}

export interface CustomBinder {
  id: string;
  name: string;
  cols: number;
  rows: number;
  pages: CustomPage[];
}

export const LAYOUTS = [
  { cols: 3, rows: 3, label: "3 × 3 · nine pockets" },
  { cols: 4, rows: 3, label: "4 × 3 · twelve pockets" },
  { cols: 2, rows: 2, label: "2 × 2 · big art" },
] as const;

/** The sizes a picture can be dropped in at. */
export const SPANS: Span[] = [
  { cols: 1, rows: 1 },
  { cols: 2, rows: 1 },
  { cols: 1, rows: 2 },
  { cols: 2, rows: 2 },
];

const STORAGE_KEY = "pokedex-binder/custom/v1";

let counter = 0;
function uid(): string {
  counter += 1;
  return `${Date.now().toString(36)}-${counter.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function blankPage(cols: number, rows: number): CustomPage {
  return { id: uid(), cells: Array.from({ length: cols * rows }, () => null) };
}

export function makeBinder(name: string): CustomBinder {
  return { id: uid(), name, cols: 3, rows: 3, pages: [blankPage(3, 3)] };
}

/** How many real cards a binder holds across all its pages. */
export function cardCount(binder: CustomBinder): number {
  return binder.pages.reduce(
    (total, page) => total + page.cells.filter((cell) => cell?.kind === "card").length,
    0,
  );
}

export function rowCol(index: number, cols: number): { row: number; col: number } {
  return { row: Math.floor(index / cols), col: index % cols };
}

export function spanOf(slot: CustomSlot): Span {
  return slot?.kind === "art" ? slot.span : { cols: 1, rows: 1 };
}

/** Every pocket index a picture starting at `index` would reach. */
export function spannedCells(index: number, cols: number, span: Span): number[] {
  const { row, col } = rowCol(index, cols);
  const out: number[] = [];
  for (let r = 0; r < span.rows; r += 1) {
    for (let c = 0; c < span.cols; c += 1) out.push((row + r) * cols + (col + c));
  }
  return out;
}

export function fitsSpan(index: number, cols: number, rows: number, span: Span): boolean {
  const { row, col } = rowCol(index, cols);
  return col + span.cols <= cols && row + span.rows <= rows;
}

/** Pockets hidden underneath a spanning picture: they belong to it, not to themselves. */
export function coveredCells(binder: CustomBinder, page: CustomPage): Set<number> {
  const hidden = new Set<number>();
  page.cells.forEach((slot, index) => {
    if (slot?.kind !== "art") return;
    for (const cell of spannedCells(index, binder.cols, slot.span)) {
      if (cell !== index) hidden.add(cell);
    }
  });
  return hidden;
}

/* ------------------------------------------------------------ page spreads */
/*
 * Like the real binder: page 1 sits alone against the inside front cover, and
 * every spread after that holds two pages facing each other.
 */

/** Which spread a (zero-based) page belongs to. */
export function spreadOfPage(index: number): number {
  return index <= 0 ? 0 : Math.floor((index + 1) / 2);
}

/** First page of a spread — the page the pager lands on. */
export function spreadStart(spread: number): number {
  return spread <= 0 ? 0 : spread * 2 - 1;
}

/** The one or two page indexes shown in a spread. */
export function spreadPages(spread: number, count: number): number[] {
  if (count <= 0) return [];
  if (spread <= 0) return [0];
  return [spread * 2 - 1, spread * 2].filter((index) => index < count);
}

export interface Blockers {
  /** Pockets outside a smaller page that still hold something. */
  pockets: number;
  /** Pictures that would hang over the edge of a smaller page. */
  spans: number;
}

/** What a page of this size could not hold — used to refuse a destructive resize. */
export function blockers(binder: CustomBinder, cols: number, rows: number): Blockers {
  let pockets = 0;
  let spans = 0;
  for (const page of binder.pages) {
    page.cells.forEach((slot, index) => {
      if (!slot) return;
      const { row, col } = rowCol(index, binder.cols);
      if (col >= cols || row >= rows) {
        pockets += 1;
        return;
      }
      if (slot.kind === "art" && !fitsSpan(index, cols, rows, slot.span)) spans += 1;
    });
  }
  return { pockets, spans };
}

function tintOf(value: unknown): Tint {
  return TINTS.includes(value as Tint) ? (value as Tint) : "ink";
}

function spanFrom(value: unknown): Span {
  const span = (value ?? {}) as Partial<Span>;
  return {
    cols: Math.min(4, Math.max(1, Math.round(Number(span.cols)) || 1)),
    rows: Math.min(3, Math.max(1, Math.round(Number(span.rows)) || 1)),
  };
}

function cleanSlot(value: unknown): CustomSlot {
  if (!value || typeof value !== "object") return null;
  const slot = value as Record<string, unknown>;
  if (slot.kind === "card" && typeof slot.productId === "number") {
    return {
      kind: "card",
      productId: slot.productId,
      name: typeof slot.name === "string" ? slot.name : "",
      number: typeof slot.number === "string" ? slot.number : "",
      setName: typeof slot.setName === "string" ? slot.setName : "",
    };
  }
  if (slot.kind === "tile" && typeof slot.text === "string") {
    return { kind: "tile", text: slot.text.slice(0, 60), tint: tintOf(slot.tint) };
  }
  if (slot.kind === "art" && typeof slot.src === "string" && slot.src.startsWith("data:image/")) {
    return {
      kind: "art",
      src: slot.src,
      text: typeof slot.text === "string" ? slot.text.slice(0, 60) : "",
      tint: tintOf(slot.tint),
      span: spanFrom(slot.span),
    };
  }
  return null;
}

function cleanBinder(value: unknown): CustomBinder | null {
  if (!value || typeof value !== "object") return null;
  const binder = value as Partial<CustomBinder>;
  if (typeof binder.id !== "string" || !Array.isArray(binder.pages)) return null;

  const cols = Math.min(4, Math.max(2, Math.round(Number(binder.cols)) || 3));
  const rows = Math.min(3, Math.max(2, Math.round(Number(binder.rows)) || 3));
  const pages: CustomPage[] = binder.pages
    .filter((page): page is CustomPage => Boolean(page) && typeof page?.id === "string")
    .map((page) => {
      const cells = Array.from({ length: cols * rows }, (_, index) => cleanSlot(page.cells?.[index]));
      // A picture can never reach past the page it sits on.
      cells.forEach((slot, index) => {
        if (slot?.kind !== "art") return;
        const { row, col } = rowCol(index, cols);
        cells[index] = {
          ...slot,
          span: {
            cols: Math.min(slot.span.cols, cols - col),
            rows: Math.min(slot.span.rows, rows - row),
          },
        };
      });
      return { id: page.id, cells };
    });

  return {
    id: binder.id,
    name: String(binder.name ?? "Untitled binder").slice(0, 60) || "Untitled binder",
    cols,
    rows,
    pages: pages.length ? pages : [blankPage(cols, rows)],
  };
}

/** Validates anything claiming to be a list of custom binders. */
export function cleanBinders(value: unknown): CustomBinder[] {
  if (!Array.isArray(value)) return [];
  return value.map(cleanBinder).filter((binder): binder is CustomBinder => Boolean(binder));
}

interface Snapshot {
  binders: CustomBinder[];
  /** When this copy last changed, so disk and browser can be compared. */
  updatedAt: number;
}

function load(): Snapshot {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { binders: [], updatedAt: 0 };
    const parsed = JSON.parse(raw) as { binders?: unknown; updatedAt?: unknown };
    return {
      binders: cleanBinders(parsed?.binders),
      updatedAt: Number(parsed?.updatedAt) || 0,
    };
  } catch {
    return { binders: [], updatedAt: 0 };
  }
}

export interface CustomStore {
  binders: CustomBinder[];
  updatedAt: number;
  create: () => string;
  rename: (id: string, name: string) => void;
  remove: (id: string) => void;
  setCell: (id: string, pageId: string, index: number, slot: CustomSlot) => void;
  /** Fill several pockets at once (a spanning picture and the ones it covers). */
  setCells: (id: string, pageId: string, cells: Map<number, CustomSlot>) => void;
  addPage: (id: string) => void;
  removePage: (id: string, pageId: string) => void;
  setSize: (id: string, cols: number, rows: number) => void;
  /** Swap in a copy read back from the file on disk or an imported export. */
  replaceAll: (binders: CustomBinder[], updatedAt: number) => void;
}

/** The custom binders you have built, saved in this browser. */
export function useCustomBinders(): CustomStore {
  const [snapshot, setSnapshot] = useState<Snapshot>(load);

  useEffect(() => {
    try {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({ v: 1, updatedAt: snapshot.updatedAt, binders: snapshot.binders }),
      );
    } catch {
      // Storage blocked or full; the builder still works for this session.
    }
  }, [snapshot]);

  const update = useCallback((change: (list: CustomBinder[]) => CustomBinder[]) => {
    setSnapshot((prev) => {
      const next = change(prev.binders);
      return next === prev.binders ? prev : { binders: next, updatedAt: Date.now() };
    });
  }, []);

  const patch = useCallback(
    (id: string, change: (binder: CustomBinder) => CustomBinder) =>
      update((list) => {
        let touched = false;
        const next = list.map((binder) => {
          if (binder.id !== id) return binder;
          const changed = change(binder);
          if (changed === binder) return binder;
          touched = true;
          return changed;
        });
        return touched ? next : list;
      }),
    [update],
  );

  const create = useCallback(() => {
    const binder = makeBinder("Untitled binder");
    update((list) => [...list, binder]);
    return binder.id;
  }, [update]);

  const rename = useCallback(
    (id: string, name: string) => patch(id, (binder) => ({ ...binder, name })),
    [patch],
  );

  const remove = useCallback(
    (id: string) => update((list) => list.filter((binder) => binder.id !== id)),
    [update],
  );

  const setCell = useCallback(
    (id: string, pageId: string, index: number, slot: CustomSlot) =>
      patch(id, (binder) => ({
        ...binder,
        pages: binder.pages.map((page) =>
          page.id === pageId
            ? { ...page, cells: page.cells.map((cell, at) => (at === index ? slot : cell)) }
            : page,
        ),
      })),
    [patch],
  );

  const setCells = useCallback(
    (id: string, pageId: string, cells: Map<number, CustomSlot>) =>
      patch(id, (binder) => ({
        ...binder,
        pages: binder.pages.map((page) =>
          page.id === pageId
            ? { ...page, cells: page.cells.map((cell, at) => (cells.has(at) ? cells.get(at) ?? null : cell)) }
            : page,
        ),
      })),
    [patch],
  );

  const addPage = useCallback(
    (id: string) =>
      patch(id, (binder) => ({ ...binder, pages: [...binder.pages, blankPage(binder.cols, binder.rows)] })),
    [patch],
  );

  const removePage = useCallback(
    (id: string, pageId: string) =>
      patch(id, (binder) =>
        binder.pages.length < 2
          ? binder
          : { ...binder, pages: binder.pages.filter((page) => page.id !== pageId) },
      ),
    [patch],
  );

  /**
   * Re-fits every page to a new grid, keeping each pocket in its own row and
   * column. Growing pads with empty pockets; shrinking only happens when nothing
   * (and no picture) would fall outside the smaller page.
   */
  const setSize = useCallback(
    (id: string, cols: number, rows: number) =>
      patch(id, (binder) => {
        if (cols === binder.cols && rows === binder.rows) return binder;
        const blocked = blockers(binder, cols, rows);
        if (blocked.pockets > 0 || blocked.spans > 0) return binder;
        return {
          ...binder,
          cols,
          rows,
          pages: binder.pages.map((page) => {
            const cells: CustomSlot[] = Array.from({ length: cols * rows }, () => null);
            page.cells.forEach((slot, index) => {
              if (!slot) return;
              const { row, col } = rowCol(index, binder.cols);
              if (col >= cols || row >= rows) return;
              cells[row * cols + col] = slot;
            });
            return { ...page, cells };
          }),
        };
      }),
    [patch],
  );

  const replaceAll = useCallback(
    (binders: CustomBinder[], updatedAt: number) =>
      setSnapshot({ binders: cleanBinders(binders), updatedAt }),
    [],
  );

  return {
    binders: snapshot.binders,
    updatedAt: snapshot.updatedAt,
    create,
    rename,
    remove,
    setCell,
    setCells,
    addPage,
    removePage,
    setSize,
    replaceAll,
  };
}
