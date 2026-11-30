/**
 * Some Pokémon appear on cards under a form name — "Alolan Vulpix", "Galarian
 * Slowpoke", "Black Kyurem". TCGplayer lists them as separate products, so they
 * are separate cards, but they share one National Dex number with the base
 * species. The binder keeps one pocket per species by default; a form can be
 * given its own pocket instead.
 *
 * Only forms that change the Pokémon's name are detected here. Card-name
 * decorations ("Radiant Charizard", "Dark Charizard", "Misty's Gyarados") and
 * battle suffixes ("Charizard ex", "Pikachu VMAX") stay in the species pocket,
 * because they are the same Pokémon.
 */
export const FORM_PREFIXES = [
  // regional forms
  "Alolan",
  "Galarian",
  "Hisuian",
  "Paldean",
  // evolutions and ancient forms
  "Mega",
  "Primal",
  // alternate formes
  "Origin Forme",
  "Therian Forme",
  "Black",
  "White",
  "Ultra",
  "Dusk Mane",
  "Dawn Wings",
  // riders and battle styles
  "Ice Rider",
  "Shadow Rider",
  "Single Strike",
  "Rapid Strike",
  "Bloodmoon",
  // Ogerpon's masks
  "Teal Mask",
  "Hearthflame Mask",
  "Wellspring Mask",
  "Cornerstone Mask",
  // Rotom's appliances
  "Heat",
  "Wash",
  "Frost",
  "Fan",
  "Mow",
] as const;

/**
 * Which family a form belongs to, for the binder-wide slot settings. Forms in
 * a family the user has switched on get a pocket of their own; the rest share
 * their species' pocket unless a card asks for one.
 */
export type FormCategory = "regional" | "mega" | "other";

const REGIONAL = new Set(["alolan", "galarian", "hisuian", "paldean"]);
const MEGA = new Set(["mega", "primal"]);

export function formCategory(form: string): FormCategory {
  if (REGIONAL.has(form)) return "regional";
  if (MEGA.has(form)) return "mega";
  return "other";
}

/** "teal-mask" -> "Teal Mask", for display. */
export function formLabel(form: string): string {
  return form
    .split("-")
    .filter(Boolean)
    .map((word) => word[0]?.toUpperCase() + word.slice(1))
    .join(" ");
}

/** "Teal Mask" -> "teal-mask", the stable key stored with a card. */
export function formKey(label: string): string {
  return label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * The form a card name carries, if any: "Alolan Vulpix" against the species
 * "Vulpix" gives { key: "alolan", label: "Alolan" }. Suffixes the catalog adds
 * ("(Full Art)", "- 094 (Cosmos Holo)") do not stop a match.
 */
export function formOfName(
  name: string,
  species: string,
): { key: string; label: string } | null {
  if (!name || !species) return null;
  const trimmed = name.replace(/\s+-\s+.*$/, "").trim();
  for (const label of FORM_PREFIXES) {
    if (!trimmed.startsWith(`${label} ${species}`)) continue;
    // Guard against a species that merely shares the prefix ("Heat Rotom" vs a
    // hypothetical "Heatran Rotom"): the species name has to end the word.
    const rest = trimmed.slice(label.length + species.length + 1);
    if (rest && !/^[\s(]/.test(rest)) continue;
    return { key: formKey(label), label };
  }
  return null;
}
