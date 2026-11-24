// Builds src/data/pokedex.json from PokeAPI's public CSV dumps.
// Names come from pokemon_species.csv (the species, not the default form), so
// e.g. #492 is "Shaymin" rather than "Shaymin Land"; types come from the
// default form's entry in pokemon.csv.
// Run: npm run data (or node scripts/fetch-dex.mjs)
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const BASE = "https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv/";
const MAX_DEX = 1025;

const here = dirname(fileURLToPath(import.meta.url));
const outFile = resolve(here, "../src/data/pokedex.json");

const GENERATIONS = [
  { gen: 1, from: 1, to: 151 },
  { gen: 2, from: 152, to: 251 },
  { gen: 3, from: 252, to: 386 },
  { gen: 4, from: 387, to: 493 },
  { gen: 5, from: 494, to: 649 },
  { gen: 6, from: 650, to: 721 },
  { gen: 7, from: 722, to: 809 },
  { gen: 8, from: 810, to: 905 },
  { gen: 9, from: 906, to: 1025 },
];

const VALID_TYPES = new Set([
  "normal", "fire", "water", "electric", "grass", "ice", "fighting", "poison",
  "ground", "flying", "psychic", "bug", "rock", "ghost", "dragon", "dark",
  "steel", "fairy",
]);

// Names the generic title-casing rule gets wrong.
const NAME_FIXES = {
  "nidoran-f": "Nidoran \u2640",
  "nidoran-m": "Nidoran \u2642",
  "mr-mime": "Mr. Mime",
  "mr-rime": "Mr. Rime",
  "mime-jr": "Mime Jr.",
  "type-null": "Type: Null",
  "ho-oh": "Ho-Oh",
  "porygon-z": "Porygon-Z",
  "jangmo-o": "Jangmo-o",
  "hakamo-o": "Hakamo-o",
  "kommo-o": "Kommo-o",
  farfetchd: "Farfetch'd",
  sirfetchd: "Sirfetch'd",
  flabebe: "Flab\u00e9b\u00e9",
  "wo-chien": "Wo-Chien",
  "chien-pao": "Chien-Pao",
  "ting-lu": "Ting-Lu",
  "chi-yu": "Chi-Yu",
};

function displayName(identifier) {
  if (NAME_FIXES[identifier]) return NAME_FIXES[identifier];
  return identifier
    .split("-")
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : part))
    .join(" ");
}

function rows(text) {
  return text
    .replace(/\r/g, "")
    .trim()
    .split("\n")
    .slice(1)
    .map((line) => line.split(","));
}

const [speciesCsv, pokemonCsv, typesCsv, pokemonTypesCsv] = await Promise.all(
  ["pokemon_species.csv", "pokemon.csv", "types.csv", "pokemon_types.csv"].map((file) =>
    fetch(BASE + file).then((res) => {
      if (!res.ok) throw new Error(`${file}: HTTP ${res.status}`);
      return res.text();
    }),
  ),
);

const typeNames = new Map(rows(typesCsv).map(([id, identifier]) => [Number(id), identifier]));

const typesByPokemon = new Map();
for (const [pokemonId, typeId, slot] of rows(pokemonTypesCsv)) {
  const id = Number(pokemonId);
  if (id > 20000) continue;
  const name = typeNames.get(Number(typeId));
  if (!VALID_TYPES.has(name)) continue;
  const list = typesByPokemon.get(id) ?? [];
  list[Number(slot) - 1] = name;
  typesByPokemon.set(id, list);
}

// species_id -> pokemon_id of the default form (types live on the form).
const defaultForm = new Map();
for (const [id, , speciesId, , , , , isDefault] of rows(pokemonCsv)) {
  if (isDefault === "1") defaultForm.set(Number(speciesId), Number(id));
}

const dex = rows(speciesCsv)
  .filter(([id]) => Number(id) <= MAX_DEX)
  .map(([id, identifier]) => {
    const num = Number(id);
    const formId = defaultForm.get(num) ?? num;
    return {
      id: num,
      name: displayName(identifier),
      types: typesByPokemon.get(formId) ?? ["normal"],
      gen: GENERATIONS.find((g) => num >= g.from && num <= g.to)?.gen ?? 1,
    };
  })
  .sort((a, b) => a.id - b.id);

if (dex.length !== MAX_DEX) {
  throw new Error(`Expected ${MAX_DEX} entries, built ${dex.length}`);
}
for (let i = 0; i < dex.length; i++) {
  if (dex[i].id !== i + 1) throw new Error(`Dex gap at position ${i}: id ${dex[i].id}`);
}

await mkdir(dirname(outFile), { recursive: true });
await writeFile(outFile, `[\n${dex.map((entry) => JSON.stringify(entry)).join(",\n")}\n]\n`, "utf8");

console.log(`Wrote ${dex.length} Pokémon to ${outFile}`);
console.log(`Sample: ${dex[0].name}, ${dex[491].name} (${dex[491].types}), ${dex[1024].name}`);
