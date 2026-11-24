// Builds a local card catalog from TCGplayer's public product catalog (via tcgcsv.com).
//
// TCGplayer has no open API and Collectr has none at all, so this pulls the same
// underlying catalog data those services use: every Pokémon set, every printing,
// with the printed card number ("6/25"), rarity, type and the official art URL.
//
// Output: public/catalog.json
//   { generated, sets:[{id,name,abbr,released}], rarities:[...], types:[...],
//     cards:[[productId, dexId, setIndex, rarityIndex, typeIndex, number, name, hp]] }
import { mkdir, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";

const API = "https://tcgcsv.com/tcgplayer";
const CATEGORY = 3; // Pokémon
const CONCURRENCY = 6;
const OUT = "public/catalog.json";
const UNRESOLVED = ".cache/unresolved.json";

const DEX = JSON.parse(readFileSync("src/data/pokedex.json", "utf8"));

/* --------------------------------------------------------------- species */

const normKey = (s) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\u2640/g, " f ")
    .replace(/\u2642/g, " m ")
    .replace(/[^a-z0-9]/g, "");

const DEX_KEYS = new Map(DEX.map((p) => [normKey(p.name), p.id]));

const PREFIXES = [
  "dark", "light", "shining", "radiant", "mega", "m", "hisuian", "galarian",
  "alolan", "paldean", "detective", "armored", "origin forme", "altered forme",
  "black", "white", "flying", "surfing", "team rocket", "rocket", "team aqua",
  "team magma", "team plasma", "team skull", "team yell", "neo",
  "single strike", "rapid strike", "teal mask", "wellspring mask",
  "hearthflame mask", "cornerstone mask",
];

const SUFFIXES = [
  "ex", "gx", "v", "vmax", "vstar", "v union", "break", "prism star", "level x",
  "legend", "delta", "tag team", "star", "sv", "tera", "gold", "full art",
];

function transforms(raw) {
  // Hyphens become spaces so "-EX" can be stripped like " EX"; matching keys
  // ignore punctuation anyway, so Ho-Oh / Porygon-Z still resolve.
  const n = raw.replace(/-/g, " ").replace(/\s+/g, " ").trim();
  const lower = n.toLowerCase();
  const out = [];

  const paren = n.replace(/\s*\([^)]*\)\s*$/, "").trim();
  if (paren && paren !== n) out.push(paren);

  if (n.includes(" & ")) out.push(n.split(" & ")[0].trim());

  const owner = n.match(/^.+?'s\s+(.+)$/);
  if (owner) out.push(owner[1].trim());

  for (const p of PREFIXES) {
    if (lower.startsWith(p + " ")) out.push(n.slice(p.length + 1).trim());
  }
  for (const s of SUFFIXES) {
    if (lower.endsWith(" " + s)) out.push(n.slice(0, -(s.length + 1)).trim());
  }

  // Card names sometimes carry words the dex name doesn't ("Teal Mask Ogerpon
  // ex", "Pikachu Libre"); dropping one word at a time handles the rest.
  const words = n.split(" ");
  if (words.length > 1) {
    out.push(words.slice(1).join(" "));
    out.push(words.slice(0, -1).join(" "));
  }
  return out;
}

function resolveSpecies(rawName) {
  if (/^unown\b/i.test(rawName)) return DEX_KEYS.get("unown") ?? null;

  const start = rawName.replace(/\s+/g, " ").trim();
  const seen = new Set();
  let queue = [[start, 0]];

  while (queue.length) {
    const next = [];
    for (const [candidate, depth] of queue) {
      const k = candidate.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);

      const id = DEX_KEYS.get(normKey(candidate));
      if (id) return id;

      if (depth < 4) {
        for (const t of transforms(candidate)) next.push([t, depth + 1]);
      }
    }
    queue = next;
  }

  // Last resort: longest dex name that prefixes the card name.
  const key = normKey(start);
  let best = null;
  for (const [dexKey, id] of DEX_KEYS) {
    if (key.startsWith(dexKey) && key.length - dexKey.length <= 8) {
      if (!best || dexKey.length > best.key.length) best = { key: dexKey, id };
    }
  }
  return best?.id ?? null;
}

/* ------------------------------------------------------------------ util */

// tcgcsv.com requires a User-Agent that identifies the application.
const UA = "pokemon-binder/1.0 (personal pokedex binder; local use)";

// TCGplayer appends the number to some product names ("Chespin - 6/25").
function cleanCardName(raw) {
  return String(raw ?? "")
    .replace(/\s+-\s+[A-Z]*\d+(\/\d+)?$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

// Trainer products carry a deck or promo label after a dash
// ("Boss's Orders - Darkrai Deck"), which is not part of the card's name.
function cleanTrainerName(raw) {
  return String(raw ?? "")
    .replace(/\s+-\s+.*$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

/* -------------------------------------------------------------- card kinds */

// TCGplayer types trainers in several ways: "Trainer", "Trainer - Supporter",
// or the bare subtype in older sets.
function isTrainerType(cardType) {
  return /^(trainer(\s*-\s*.*)?|supporter|stadium|item|tool|pok[eé]mon tool)$/i.test(
    cardType.trim(),
  );
}

function isEnergyType(cardType) {
  return /energy/i.test(cardType);
}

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

/** "006/025" -> "6/25", "TG01/TG30" -> "TG1/TG30", "SWSH039" stays put. */
function normalizeNumber(raw) {
  const s = String(raw ?? "").trim().toUpperCase();
  const slashed = s.match(/^([A-Z]*)(\d+)\s*\/\s*([A-Z]*)(\d+)$/);
  if (slashed) {
    const [, p1, n1, p2, n2] = slashed;
    return `${p1}${Number(n1)}/${p2}${Number(n2)}`;
  }
  const plain = s.match(/^([A-Z]*)(\d+)$/);
  if (plain) return `${plain[1]}${plain[2]}`;
  return s;
}

/* ----------------------------------------------------------------- build */

const groupsRaw = await getJson(`${API}/${CATEGORY}/groups`);
const groups = groupsRaw.results ?? [];
console.log(`Pokémon sets: ${groups.length}`);

const sets = [];
const setIndexByGroup = new Map();
for (const group of groups) {
  setIndexByGroup.set(group.groupId, sets.length);
  sets.push({
    id: group.groupId,
    name: String(group.name ?? "").replace(/^[A-Z0-9]+:\s*/, "").trim() || group.name,
    abbr: group.abbreviation ?? "",
    released: (group.publishedOn ?? "").slice(0, 10),
  });
}

const rarities = [];
const rarityIndex = new Map();
const types = [];
const typeIndex = new Map();
const cards = [];
/** Placeability of each card: 2 = species pocket, 1 = trainer, 0 = unknown. */
const ranks = [];
const unresolvedCounts = new Map();
const unresolvedNames = new Set();
let skippedNonPokemon = 0;
let productCount = 0;

function indexOf(list, map, value) {
  const key = value || "";
  if (!map.has(key)) {
    map.set(key, list.length);
    list.push(key);
  }
  return map.get(key);
}

let cursor = 0;
let done = 0;

async function worker() {
  while (cursor < groups.length) {
    const group = groups[cursor++];
    const setIdx = setIndexByGroup.get(group.groupId);
    let payload;
    try {
      payload = await getJson(`${API}/${CATEGORY}/${group.groupId}/products`);
    } catch (error) {
      console.warn(`  ! ${group.name}: ${error.message}`);
      continue;
    }

    for (const product of payload.results ?? []) {
      productCount++;
      const ext = Object.fromEntries(
        (product.extendedData ?? []).map((e) => [e.name, e.value]),
      );
      const number = normalizeNumber(ext.Number ?? ext["Card Number"]);
      if (!number || !/^[A-Z0-9/]+$/.test(number)) continue;

      const cardType = String(ext["Card Type"] ?? "").trim();
      // Trainers, energy and anything else without a species keep their place in
      // the catalog for custom binders (an N page needs N, Zoroark's trainer
      // cards, and so on) but have no Pokédex pocket, so they get dexId 0 and are
      // never resolved to a species.
      const trainer = isTrainerType(cardType);
      const energy = isEnergyType(cardType);

      const rawName = String(product.name ?? "").trim();
      const cleaned =
        cleanCardName(rawName) || cleanCardName(product.cleanName) || rawName;
      const displayName = trainer ? cleanTrainerName(cleaned) || cleaned : cleaned;
      const species = trainer
        ? 0
        : resolveSpecies(displayName) ??
          resolveSpecies(rawName) ??
          resolveSpecies(String(product.cleanName ?? ""));
      // A card we cannot tie to a species still belongs in the catalog: it is
      // kept with dexId 0, so it stays searchable in custom binders instead of
      // vanishing from the app.
      if (!species && !trainer && !energy) {
        unresolvedCounts.set(displayName, (unresolvedCounts.get(displayName) ?? 0) + 1);
        unresolvedNames.add(displayName);
      }
      const dexId = species ?? 0;

      // Base Set and friends list holo/reverse variants as separate products;
      // duplicates are settled after the scan, where the best of them wins.
      cards.push([
        product.productId,
        dexId,
        setIdx,
        indexOf(rarities, rarityIndex, String(ext.Rarity ?? "").trim()),
        indexOf(types, typeIndex, cardType),
        number,
        displayName,
        String(ext.HP ?? "").trim(),
      ]);
      ranks.push(species ? 2 : trainer ? 1 : energy ? 1 : 0);
    }

    done++;
    if (done % 25 === 0) console.log(`  ${done}/${groups.length} sets …`);
  }
}

await Promise.all(Array.from({ length: CONCURRENCY }, worker));

// One slot per set and printed number: prefer a real placeable card, then a
// trainer, and only then an unclassified product sharing the same number.
const bestSlot = new Map();
cards.forEach((card, index) => {
  const slot = `${card[2]}|${card[5]}`;
  const previous = bestSlot.get(slot);
  if (!previous || ranks[index] > previous.rank) bestSlot.set(slot, { index, rank: ranks[index] });
});
const keptIndexes = new Set([...bestSlot.values()].map((entry) => entry.index));
const deduped = cards.filter((_, index) => keptIndexes.has(index));
cards.length = 0;
cards.push(...deduped);

cards.sort((a, b) => a[2] - b[2] || a[5].localeCompare(b[5]));

await mkdir("public", { recursive: true });
await writeFile(
  OUT,
  JSON.stringify({
    generated: new Date().toISOString().slice(0, 10),
    sets,
    rarities,
    types,
    cards,
  }),
  "utf8",
);

await mkdir(".cache", { recursive: true });
await writeFile(
  UNRESOLVED,
  JSON.stringify(
    [...unresolvedCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 400),
    null,
    1,
  ),
  "utf8",
);

const bySet = cards.length / Math.max(1, sets.length);
const pokemon = cards.filter((c) => c[1] > 0);
console.log(`\nProducts scanned: ${productCount}`);
console.log(`Pokémon cards kept: ${pokemon.length} (~${bySet.toFixed(0)}/set)`);
console.log(`Unique species covered: ${new Set(pokemon.map((c) => c[1])).size}/${DEX.length}`);
const nonSpecies = cards.filter((c) => c[1] === 0);
console.log(`Trainer cards kept: ${nonSpecies.filter((c) => /^(trainer|supporter|stadium|item|tool|pok[eé]mon tool)/i.test(types[c[4]] ?? "")).length}`);
console.log(`Energy cards kept: ${cards.filter((c) => c[1] === 0 && /energy/i.test(c[6])).length}`);
console.log(`Kept as custom-only: ${cards.filter((c) => c[1] === 0).length} cards`);
console.log(`Unclassified names: ${unresolvedNames.size} (top 12 below)`);
for (const [name, count] of [...unresolvedCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12)) {
  console.log(`   ${count}x  ${name}`);
}
