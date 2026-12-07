# Pokédex Binder

A local binder for real Pokémon TCG cards. Every species has one pocket — 1025 of
them, in National Dex order — and each pocket holds one physical card. A form that
is printed as its own creature (Alolan Vulpix, Galarian Meowth, Mega Charizard)
can have a pocket of its own next to the species. You can also build free-form
custom binders with their own layouts, spans and pictures.

Prices are TCGplayer market prices, per printing (Normal, Reverse Holofoil,
Holofoil, 1st Edition, …), so a reverse-holo copy is worth what a reverse holo is
worth. A shopping list collects every empty pocket and its cheapest printing,
grouped by generation for the card show or by binder page for filling it.

## Run it

```bash
bun install
bun run dev      # http://127.0.0.1:5173
```

`npm install && npm run dev` works too.

```bash
bun run build    # typecheck + static site into dist/
bun run preview  # serve that build
```

`dist/` is a plain static site — put it on any static host. The catalog and price
list are fetched from the same folder, so it works from a subdirectory (such as a
GitHub Pages project site) with no extra configuration.

## Forms with their own slots

Some printings are a different creature on the same dex number: Alolan Vulpix,
Galarian Meowth, Hisuian Zoroark, Mega and Primal forms. Unless the switch for
their family is on, they share the species pocket like any other printing —
Alolan Vulpix sits in Vulpix's pocket. There are two ways to give one a slot of
its own:

- **Per card.** With its family's switch off, a printing whose name carries a
  form offers *"Its own pocket — Alolan Vulpix"* in the add dialog, and the
  target line shows the page, row and column it will take before you confirm.
  With the family switched on there is nothing to tick: the card goes straight to
  its form slot. The card sheet moves a copy into its form slot, or back into the
  species slot (*"Move back to Vulpix"*).
- **By family.** The gear in the header opens **Binder settings**, with a switch
  per family: **Regional forms** (Alolan, Galarian, Hisuian, Paldean — 66 slots of
  their own), **Mega evolutions** (Mega and Primal — 71 slots, with the lettered
  Megas such as Mega Charizard X and Y as pockets of their own) and **Other
  forms** (Rotom's appliances, Ogerpon's masks, Urshifu's styles, Calyrex's
  riders, Kyurem's Black and White forms, Necrozma's Ultra, Dusk Mane and Dawn
  Wings, Origin Forme Palkia and Dialga, Bloodmoon Ursaluna — 21 slots).
  Switching one on lays out every slot in that family up front, even before you
  own a card for one, so they show up in the shopping list as something to hunt
  for, and offers to move the form cards you already own out of their species
  pockets.

A form slot sits directly after its species, so later pockets shift by one. The
header total, page numbers, generation counts, progress percentage and shopping
list all follow the slots.

Switching a family off folds its cards back into their species pockets and closes
the slots, so switching it on again offers the move afresh. A card stays put only
when its species pocket already holds another card. Nothing is ever dropped from
the binder.

## Backups carry the layout

**Export** writes the collection, the custom binders and the three slot switches, so
importing a file restores the same pages: a form card comes back in its own slot
instead of a species pocket. A switch is saved the moment you flip it, so a
refresh keeps it. `binder-data.json` keeps the switches too: the newer of the
file and the browser wins when the binder opens, and a switch you flipped counts
as newer, so an old file cannot turn it back off. Files made before the switches
existed still import; they leave your current settings alone.

## What's in it

| Path | |
| --- | --- |
| `src/App.tsx` | Binder, Browse and custom-binder views, header totals |
| `src/components/` | Pages, pockets, card sheet, add dialog, compare dialog, settings, shopping list |
| `src/lib/dex.ts` | Pocket layout: one entry per species, plus each enabled form |
| `src/lib/forms.ts` | Which card names carry a form, and which family it belongs to |
| `src/lib/settings.ts` | The family slot switches, saved in the browser and in the backup file |
| `src/lib/safety.ts` | Asks the browser to keep the storage, and downloads a copy a day |
| `src/lib/catalog.ts` | Loads `catalog.json`, number and name search, printings per pocket |
| `src/lib/prices.ts` | Per-printing price lookup and labels |
| `src/lib/collection.ts` | The binder itself (one card per pocket) |
| `public/catalog.json` | 25k cards across 220 sets |
| `public/prices.json` | Market prices keyed by TCGplayer product id, per printing |
| `scripts/` | Rebuilds the data above from PokéAPI and TCGCSV |

## Where your collection lives

In your browser, plus a `binder-data.json` file beside the project when you run
the dev or preview server (that file is git-ignored — it is yours). When the site
is served from a plain static host there is no server to write that file, so the
browser copy would be the only one — which is one "clear site data" from gone.

The backup chip in the header covers that, in three layers — the first two with
nothing to set up:

- The browser is asked to **keep this site's storage**, so it does not drop the
  binder when its disk runs low. The menu says whether it promised, and can ask
  again.
- The browser is **asked for a copy in Downloads** after the first change of each
  day (`pokedex-binder-backup-2026-12-07.json`), and only when something actually
  changed. A page cannot see whether the browser kept a download, and a browser
  that blocks one says nothing, so the menu says a copy was *asked for* and points
  at **Save a copy now** (which goes through a click, so it is not blocked) and
  **Export** if the file is not there. Downloads outlive browser data, so a cleared
  browser still has the binder for **Import** to read.
- **Save to a file…** asks for a JSON file once and then rewrites it a moment
  after every change, so that copy stays current within seconds and the daily
  copy stands aside while it is attached. A later visit asks for permission to
  write it again (browsers insist on a click), and the chip says when that is
  needed. Browsers without the File System Access API are told to use **Export**
  instead, which writes the same JSON by hand, settings included.

The first card placed also brings a one-time offer of that file — **Choose a
file…** or **Not now** — so nobody has to find the Backup chip first. The answer
is remembered and the offer is not made again.

**Import** restores a file — or keeps what you have and adds what the file brings
with **Add to binder**: pockets already filled are left alone, so two exports can
be combined without either one being lost.

## Data

Card names, sets and numbers come from [PokéAPI](https://pokeapi.co); images and
prices come from TCGplayer via [TCGCSV](https://tcgcsv.com). This is a personal
tracker, not a shop: the Buy links go straight to TCGplayer.
