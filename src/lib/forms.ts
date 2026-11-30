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
 * because they are the same Pokémon. The older "M Mewtwo EX" spelling of a Mega
 * counts, and a Mage's X, Y or Z is part of the form, so Mega Mewtwo X and Mega
 * Mewtwo Y are two pockets rather than one.
 */
const FORM_PREFIXES = [
  // regional forms
  "Alolan",
  "Galarian",
  "Hisuian",
  "Paldean",
  // evolutions and ancient forms; older sets abbreviate Mega to "M"
  "Mega",
  "M",
  "Primal",
  // alternate formes
  "Origin Forme",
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

/** A Mega is one family, including the X and Y Megas that split one species. */
export function formCategory(form: string): FormCategory {
  if (REGIONAL.has(form)) return "regional";
  if (form === "mega" || form === "primal" || form.startsWith("mega-")) return "mega";
  return "other";
}

/** Prefix as printed -> the name the binder uses ("M" is an old Mega). */
const PREFIX_LABELS: Record<string, string> = { M: "Mega" };

function prefixLabel(prefix: string): string {
  return PREFIX_LABELS[prefix] ?? prefix;
}

/**
 * A form written the way the card is: "Alolan Vulpix", but "Mega Charizard X"
 * for the lettered Megas, whose letter follows the species rather than the form.
 */
export function formTitle(label: string | undefined, species: string): string {
  if (!label) return species;
  const split = /^(.+) ([XY])$/.exec(label);
  return split ? `${split[1]} ${species} ${split[2]}` : `${label} ${species}`;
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
function formKey(label: string): string {
  return label
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * The form a card name carries, if any: "Alolan Vulpix" against the species
 * "Vulpix" gives { key: "alolan", label: "Alolan" }. Suffixes the catalog adds
 * ("(Full Art)", "- 094 (Cosmos Holo)") do not stop a match.
 *
 * An X, Y or Z that belongs to the form is kept with it: "Mega Charizard X ex"
 * and "Mega Charizard Y ex" are two different Pokémon, so they get "mega-x"
 * and "mega-y" and a pocket each. The letter is read from where the name puts
 * it: straight after the species, or as the later "(X)" / "Form Y" marker the
 * older M Charizard prints use.
 */
export function formOfName(
  name: string,
  species: string,
): { key: string; label: string } | null {
  if (!name || !species) return null;
  const trimmed = name.replace(/\s+-\s+.*$/, "").trim();
  for (const prefix of FORM_PREFIXES) {
    if (!trimmed.startsWith(`${prefix} ${species}`)) continue;
    // Guard against a species that merely shares the prefix ("Heat Rotom" vs a
    // hypothetical "Heatran Rotom"): the species name has to end the word.
    const rest = trimmed.slice(prefix.length + species.length + 1);
    if (rest && !/^[\s(]/.test(rest)) continue;
    const label = prefixLabel(prefix);
    // X/Y/Z: the letter right after the species ("Mega Charizard X ex"), or
    // written as a marker later in the name ("M Charizard EX (X)").
    const after = name.slice(prefix.length + species.length + 1);
    const marker =
      /^\s*([XYZ])(?=[\s(]|$)/.exec(rest) ?? /\((?:Form )?([XYZ])\)|\bForm ([XYZ])\b/.exec(after);
    const letter = marker ? (marker[1] ?? marker[2]) : null;
    if (letter) {
      const full = `${label} ${letter}`;
      return { key: formKey(full), label: full };
    }
    return { key: formKey(label), label };
  }
  return null;
}
