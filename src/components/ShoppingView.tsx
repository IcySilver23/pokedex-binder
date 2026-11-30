import { useMemo, useState } from "react";
import type { Catalog, CatalogCard } from "../lib/catalog";
import type { OwnedCard } from "../lib/collection";
import { GENERATIONS, pad, type DexEntry } from "../lib/dex";
import { baseName, cheapest, formatPrice, priceLabel, type PriceMap } from "../lib/prices";

interface Row {
  /** Entry key of the empty pocket. */
  key: string;
  id: number;
  name: string;
  /** Set abbreviation and printed number, e.g. "BS · 44/102". */
  printing: string;
  /** "$1.10", "≈$0.13", or null when nothing has a listing. */
  text: string | null;
  /** The number behind `text`, for the running total. */
  value: number | null;
  estimate: boolean;
}

interface Section {
  num: number;
  label: string;
  region: string;
  rows: Row[];
  total: number;
  priced: number;
}

interface Props {
  /** Every pocket, species and enabled forms alike. */
  entries: DexEntry[];
  cards: Map<string, OwnedCard>;
  catalog: Catalog | null;
  prices: PriceMap;
  /** Cheapest value per card name, for printings with no listing of their own. */
  namePrices: Map<string, number>;
  onBack: () => void;
}

function printingLabel(abbr: string | undefined, number: string | undefined): string {
  if (!number) return "no printing in the catalog";
  return abbr ? `${abbr} · ${number}` : number;
}

/**
 * Every empty dex pocket with the cheapest printing that has a market price.
 * A card show list: one line per pocket, grouped by generation, with what the
 * whole thing would cost and a plain-text copy for the phone.
 */
export function ShoppingView({ entries, cards, catalog, prices, namePrices, onBack }: Props) {
  const [notice, setNotice] = useState<string | null>(null);

  const sections = useMemo<Section[]>(() => {
    if (!catalog) return [];
    return GENERATIONS.map((generation) => {
      const rows: Row[] = [];
      let total = 0;
      let priced = 0;

      for (const entry of entries) {
        if (entry.gen !== generation.num) continue;
        if (cards.has(entry.key)) continue;

        const prints = catalog.byEntry.get(entry.key) ?? [];
        let best: { card: CatalogCard; value: number } | null = null;
        for (const card of prints) {
          const value = cheapest(prices.get(card.productId));
          if (value === undefined) continue;
          if (!best || value < best.value) best = { card, value };
        }

        if (best) {
          // A printing of its own with a price.
          const set = catalog.sets[best.card.setIndex];
          rows.push({
            key: entry.key,
            id: entry.dexId,
            name: entry.name,
            printing: printingLabel(set?.abbr, best.card.number),
            text: formatPrice(best.value),
            value: best.value,
            estimate: false,
          });
          total += best.value;
          priced += 1;
          continue;
        }

        // Nothing of its own: quote another printing of the same card, the way
        // the binder does everywhere else.
        const first = prints[0];
        const label = first
          ? priceLabel(first.productId, first.name, prices, namePrices)
          : null;
        const borrowed = first ? namePrices.get(baseName(first.name)) : undefined;
        const set = first ? catalog.sets[first.setIndex] : undefined;
        rows.push({
          key: entry.key,
          id: entry.dexId,
          name: entry.name,
          printing: printingLabel(set?.abbr, first?.number),
          text: label?.text ?? null,
          value: borrowed ?? null,
          estimate: label?.estimate ?? false,
        });
        if (borrowed !== undefined) {
          total += borrowed;
          priced += 1;
        }
      }

      return { ...generation, rows, total, priced };
    });
  }, [entries, cards, catalog, prices, namePrices]);

  const missing = sections.reduce((sum, section) => sum + section.rows.length, 0);
  const total = sections.reduce((sum, section) => sum + section.total, 0);
  const priced = sections.reduce((sum, section) => sum + section.priced, 0);
  const estimates = sections.reduce(
    (sum, section) => sum + section.rows.filter((row) => row.estimate).length,
    0,
  );
  const unpriced = missing - priced;
  const money = formatPrice(total) ?? "$0.00";
  const totalText = `${estimates ? "≈" : ""}${money}`;

  /** The plain text that goes to the show — and to the clipboard. */
  const listText = () => {
    const lines = [
      `Pokédex Binder — ${missing} empty pocket${missing === 1 ? "" : "s"}`,
      "Cheapest printing for each, from TCGplayer market prices",
      `Total ${totalText}${estimates ? ` · ${estimates} priced from another printing` : ""}${
        unpriced ? ` · ${unpriced} with no listing` : ""
      }`,
      "",
    ];
    for (const section of sections) {
      if (!section.rows.length) continue;
      lines.push(
        `${section.label} · ${section.region} — ${section.rows.length} needed · ${
          section.priced ? `≈${formatPrice(section.total) ?? "$0.00"}` : "no prices"
        }`,
      );
      for (const row of section.rows) {
        lines.push(
          `#${pad(row.id)} ${row.name} — ${row.printing} — ${row.text ?? "no price"}`,
        );
      }
      lines.push("");
    }
    return lines.join("\n");
  };

  const copy = async () => {
    const text = listText();
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Older browsers, or a page without clipboard permission.
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.top = "-1000px";
      document.body.appendChild(area);
      area.select();
      let ok = false;
      try {
        ok = document.execCommand("copy");
      } catch {
        ok = false;
      }
      document.body.removeChild(area);
      if (!ok) {
        setNotice("Couldn't reach the clipboard — select the list and copy it by hand.");
        return;
      }
    }
    setNotice(`Copied ${missing} line${missing === 1 ? "" : "s"} to the clipboard.`);
    window.setTimeout(() => setNotice(null), 3200);
  };

  return (
    <main className="view shop">
      <header className="shop-head">
        <div className="shop-head-in">
          <button type="button" className="btn ghost shop-back" onClick={onBack}>
            ← All cards
          </button>

          <div className="shop-stats">
            <span className="shop-stat">
              <strong>{missing}</strong> empty pocket{missing === 1 ? "" : "s"}
            </span>
            <span className="shop-stat">
              <strong>{totalText}</strong> for the cheapest printings
            </span>
          </div>

          <button
            type="button"
            className="btn primary shop-copy"
            onClick={copy}
            disabled={missing === 0}
          >
            Copy list
          </button>
        </div>

        <p className="shop-hint">
          One line per empty pocket, quoted at the cheapest printing that has a market price.
          {estimates > 0 && ` ${estimates} priced from another printing (marked ≈).`}
          {unpriced > 0 && ` ${unpriced} have no listing at all.`}
        </p>

        {notice && (
          <p className="shop-notice" role="status" aria-live="polite">
            {notice}
          </p>
        )}
      </header>

      {!catalog ? (
        <p className="empty">The card catalog hasn't loaded, so there is nothing to price yet.</p>
      ) : missing === 0 ? (
        <p className="empty">Every pocket is filled — nothing left to shop for.</p>
      ) : (
        sections
          .filter((section) => section.rows.length > 0)
          .map((section) => (
            <section className="shop-gen" key={section.num}>
              <h2>
                <span className="shop-gen-name">
                  {section.label} <em>{section.region}</em>
                </span>
                <span className="shop-gen-sum">
                  {section.rows.length} needed
                  {section.priced > 0 && ` · ≈${formatPrice(section.total) ?? "$0.00"}`}
                </span>
              </h2>
              <ol className="shop-rows">
                {section.rows.map((row) => (
                  <li className="shop-row" key={row.key}>
                    <span className="shop-num">#{pad(row.id)}</span>
                    <span className="shop-name">{row.name}</span>
                    <span className="shop-print">{row.printing}</span>
                    <span className={`shop-price${row.estimate ? " est" : ""}`}>
                      {row.text ?? "—"}
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          ))
      )}
    </main>
  );
}
