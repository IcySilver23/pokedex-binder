# Pokédex Binder

A local binder for real Pokémon TCG cards. Every species has one pocket — 1025 of
them, in National Dex order — and each pocket holds one physical card. You can
also build free-form custom binders with their own layouts, spans and pictures.

Prices are TCGplayer market prices, per printing (Normal, Reverse Holofoil,
Holofoil, 1st Edition, …), so a reverse-holo copy is worth what a reverse holo is
worth. A shopping list collects every empty pocket and its cheapest printing.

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

## What's in it

| Path | |
| --- | --- |
| `src/App.tsx` | Binder, Browse and custom-binder views, header totals |
| `src/components/` | Pages, pockets, card sheet, add dialog, compare dialog, shopping list |
| `src/lib/catalog.ts` | Loads `catalog.json`, number and name search |
| `src/lib/prices.ts` | Per-printing price lookup and labels |
| `src/lib/collection.ts` | The binder itself (one card per dex pocket) |
| `public/catalog.json` | 25k cards across 220 sets |
| `public/prices.json` | Market prices keyed by TCGplayer product id, per printing |
| `scripts/` | Rebuilds the data above from PokéAPI and TCGCSV |

## Where your collection lives

In your browser, plus a `binder-data.json` file beside the project when you run
the dev or preview server (that file is git-ignored — it is yours). When the site
is served from a plain static host there is no server to write that file, so the
browser copy is the only one; use **Export** in the header to keep a JSON backup
and **Import** to restore it.

## Data

Card names, sets and numbers come from [PokéAPI](https://pokeapi.co); images and
prices come from TCGplayer via [TCGCSV](https://tcgcsv.com). This is a personal
tracker, not a shop: the Buy links go straight to TCGplayer.
