// Collects TCGplayer market prices for every card in public/catalog.json.
//
// Prices live in tcgcsv's per-set price dumps (one request per set, like the
// catalog build), so this is cheap to re-run whenever you want fresh numbers.
//
// TCGplayer prices one product per physical printing of the card, and the dump
// says which: `subTypeName` is "Normal", "Reverse Holofoil", "Holofoil" and so
// on. Keeping them apart is what lets the binder quote the copy you actually
// own — a reverse holo is not the same card as the plain one.
//
// Output: public/prices.json
//   { generated, prices: { "<productId>": { "Normal": 0.2, "Reverse Holofoil": 0.34 } } }
// Each printing is taken from market, then mid, then low.
import { mkdir, readFile, writeFile } from "node:fs/promises";

const API = "https://tcgcsv.com/tcgplayer";
const CATEGORY = 3; // Pokémon
const CONCURRENCY = 6;
const CATALOG = "public/catalog.json";
const OUT = "public/prices.json";

// tcgcsv.com requires a User-Agent that identifies the application.
const UA = "pokemon-binder/1.0 (personal pokedex binder; local use)";

const catalog = JSON.parse(await readFile(CATALOG, "utf8"));
const wanted = new Set(catalog.cards.map((card) => card[0]));
const setIds = catalog.sets.map((set) => set.id);
console.log(`Sets: ${setIds.length} · cards in catalog: ${wanted.size}`);

async function getJson(url, tries = 4) {
  let lastError;
  for (let attempt = 0; attempt < tries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { "user-agent": UA, accept: "application/json" },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.json();
    } catch (error) {
      lastError = error;
      await new Promise((r) => setTimeout(r, 700 * (attempt + 1)));
    }
  }
  throw lastError;
}

/** productId -> { printing: price } */
const prices = {};
const printings = new Map();
let cursor = 0;
let done = 0;

async function worker() {
  while (cursor < setIds.length) {
    const setId = setIds[cursor++];
    let payload;
    try {
      payload = await getJson(`${API}/${CATEGORY}/${setId}/prices`);
    } catch (error) {
      console.warn(`  ! set ${setId}: ${error.message}`);
      continue;
    }

    const byProduct = new Map();
    for (const row of payload.results ?? []) {
      const productId = Number(row.productId);
      if (!wanted.has(productId)) continue;
      const printing = String(row.subTypeName ?? "Normal").trim() || "Normal";
      printings.set(printing, (printings.get(printing) ?? 0) + 1);
      const value = [row.marketPrice, row.midPrice, row.lowPrice]
        .map(Number)
        .find((n) => Number.isFinite(n) && n > 0);
      if (!value) continue;
      const rounded = Math.round(value * 100) / 100;
      const entry = byProduct.get(productId) ?? {};
      // A product can repeat a printing across condition rows; keep the lowest.
      if (entry[printing] === undefined || rounded < entry[printing]) {
        entry[printing] = rounded;
      }
      byProduct.set(productId, entry);
    }
    for (const [productId, entry] of byProduct) prices[productId] = entry;

    done++;
    if (done % 25 === 0) console.log(`  ${done}/${setIds.length} sets …`);
  }
}

await Promise.all(Array.from({ length: CONCURRENCY }, worker));

const products = Object.values(prices);
const multi = products.filter((entry) => Object.keys(entry).length > 1).length;

await mkdir("public", { recursive: true });
await writeFile(
  OUT,
  JSON.stringify({
    generated: new Date().toISOString().slice(0, 10),
    prices,
  }),
  "utf8",
);

console.log(`\nPriced cards: ${products.length}/${wanted.size}`);
console.log(`With more than one printing: ${multi}`);
console.log(
  `Printings seen: ${[...printings.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([name, count]) => `${name} (${count})`)
    .join(", ")}`,
);
