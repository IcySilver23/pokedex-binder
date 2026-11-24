/**
 * One product, one price per physical printing TCGplayer sells it in:
 * `{ "Normal": 0.2, "Reverse Holofoil": 0.34 }`, as built by
 * scripts/fetch-prices.mjs.
 */
export type PrintingPrices = Record<string, number>;
export type PriceMap = Map<number, PrintingPrices>;

let cache: Promise<PriceMap> | null = null;

/** Prices are optional: a catalog built without them simply shows none. */
export function loadPrices(): Promise<PriceMap> {
  cache ??= (async () => {
    const response = await fetch(`${import.meta.env.BASE_URL}prices.json`, { cache: "no-cache" });
    if (!response.ok) throw new Error(`prices ${response.status}`);
    const data = (await response.json()) as { prices?: Record<string, unknown> };
    const map: PriceMap = new Map();
    for (const [key, raw] of Object.entries(data.prices ?? {})) {
      const id = Number(key);
      if (!Number.isFinite(id)) continue;
      const printings: PrintingPrices = {};
      if (typeof raw === "number") {
        // A file from before printings were split up: one price, plain card.
        if (Number.isFinite(raw) && raw > 0) printings.Normal = raw;
      } else if (raw && typeof raw === "object") {
        for (const [name, value] of Object.entries(raw as Record<string, unknown>)) {
          const price = Number(value);
          if (Number.isFinite(price) && price > 0) printings[name] = price;
        }
      }
      if (Object.keys(printings).length) map.set(id, printings);
    }
    return map;
  })();
  return cache;
}

/** TCGplayer's printing names, in the order a binder would show them. */
const PRINTING_ORDER = [
  "Normal",
  "Reverse Holofoil",
  "Holofoil",
  "1st Edition",
  "1st Edition Holofoil",
  "Unlimited",
  "Unlimited Holofoil",
];

const PRINTING_LABEL: Record<string, string> = {
  Normal: "Normal",
  "Reverse Holofoil": "Reverse holo",
  Holofoil: "Holo",
  "1st Edition": "1st edition",
  "1st Edition Holofoil": "1st edition holo",
  Unlimited: "Unlimited",
  "Unlimited Holofoil": "Unlimited holo",
};

const PRINTING_SHORT: Record<string, string> = {
  Normal: "Normal",
  "Reverse Holofoil": "Rev",
  Holofoil: "Holo",
  "1st Edition": "1st",
  "1st Edition Holofoil": "1st holo",
  Unlimited: "Unl",
  "Unlimited Holofoil": "Unl holo",
};

export function variantLabel(name: string): string {
  return PRINTING_LABEL[name] ?? name;
}

export function variantShort(name: string): string {
  return PRINTING_SHORT[name] ?? name;
}

/** One printing of one card, with the price TCGplayer quotes for it. */
export interface PriceVariant {
  key: string;
  label: string;
  short: string;
  value: number;
}

/** Every printing TCGplayer prices for this product, in a stable order. */
export function variantsOf(productId: number, prices: PriceMap): PriceVariant[] {
  const entry = prices.get(productId);
  if (!entry) return [];
  const rank = (key: string) => {
    const index = PRINTING_ORDER.indexOf(key);
    return index === -1 ? PRINTING_ORDER.length : index;
  };
  return Object.entries(entry)
    .map(([key, value]) => ({
      key,
      label: variantLabel(key),
      short: variantShort(key),
      value,
    }))
    .sort((a, b) => rank(a.key) - rank(b.key) || a.key.localeCompare(b.key));
}

/** The cheapest printing of a product. */
export function cheapest(entry: PrintingPrices | undefined): number | undefined {
  if (!entry) return undefined;
  let best: number | undefined;
  for (const value of Object.values(entry)) {
    if (best === undefined || value < best) best = value;
  }
  return best;
}

/**
 * Which printing a card is taken to be when the owner hasn't said: the plain
 * card where the market lists one, otherwise whatever the card costs least.
 */
export function defaultVariant(productId: number, prices: PriceMap): string | undefined {
  const entry = prices.get(productId);
  if (!entry) return undefined;
  if (entry.Normal !== undefined) return "Normal";
  const list = variantsOf(productId, prices);
  if (!list.length) return undefined;
  return list.reduce((best, item) => (item.value < best.value ? item : best), list[0]).key;
}

/** This product's price for one printing, falling back to its default printing. */
export function priceOf(
  productId: number,
  prices: PriceMap,
  variant?: string,
): number | undefined {
  const entry = prices.get(productId);
  if (!entry) return undefined;
  const key = variant ?? defaultVariant(productId, prices);
  if (key !== undefined && entry[key] !== undefined) return entry[key];
  return cheapest(entry);
}

/**
 * The plain card name, with marketplace decorations stripped: TCGplayer lists
 * some products as "Eevee - 143/191 (GYM)" or "Flying Pikachu V - 2022
 * (Ondrej Skubal)", and those variants have to line up with the ordinary card
 * for a borrowed price to be found.
 */
export function baseName(name: string): string {
  const plain = name
    .replace(/\s+-\s+.*$/, "")
    .replace(/\s*\([^)]*\)\s*$/, "")
    .trim();
  return plain || name;
}

/**
 * Cheapest price per card name, across every printing and every finish.
 *
 * Some printings have no market listing at all — World Championship decks,
 * judge and Professor Program promos, Asia-only releases — so this lets those
 * show the value of another printing of the same card instead of nothing.
 */
export function buildNamePrices(
  cards: { productId: number; name: string }[],
  prices: PriceMap,
): Map<string, number> {
  const map = new Map<string, number>();
  for (const card of cards) {
    const value = cheapest(prices.get(card.productId));
    if (value === undefined) continue;
    const key = baseName(card.name);
    const best = map.get(key);
    if (best === undefined || value < best) map.set(key, value);
  }
  return map;
}

export interface PriceLabel {
  text: string;
  /** True when the value comes from another printing of the same card. */
  estimate: boolean;
}

/** This printing's price, or the cheapest printing of the same card name. */
export function priceLabel(
  productId: number,
  name: string,
  prices: PriceMap,
  byName: Map<string, number>,
  variant?: string,
): PriceLabel | null {
  const own = formatPrice(priceOf(productId, prices, variant));
  if (own) return { text: own, estimate: false };
  const borrowed = formatPrice(byName.get(baseName(name)));
  return borrowed ? { text: `≈${borrowed}`, estimate: true } : null;
}

/** "$3.42", "$1,240" — undefined when the card has no listing. */
export function formatPrice(value: number | undefined): string | null {
  if (value === undefined || !Number.isFinite(value)) return null;
  if (value >= 1000) {
    return `$${value.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
  }
  return `$${value.toFixed(2)}`;
}
