import { useEffect } from "react";
import { cardLarge, type Catalog, type CatalogCard } from "../lib/catalog";
import type { OwnedCard } from "../lib/collection";
import { pad, type DexEntry, type DexLayout } from "../lib/dex";
import { formTitle } from "../lib/forms";
import { priceLabel, type PriceMap } from "../lib/prices";

interface Props {
  entry: DexEntry;
  layout: DexLayout;
  existing: OwnedCard;
  incoming: CatalogCard;
  catalog: Catalog;
  prices: PriceMap;
  /** Cheapest value per card name, for printings with no listing of their own. */
  namePrices: Map<string, number>;
  onKeep: () => void;
  onReplace: () => void;
}

/**
 * Shown when the card you are adding belongs to a Pokémon that already has a
 * card in its pocket: both printings side by side, then keep or swap.
 */
export function CompareDialog({
  entry,
  layout,
  existing,
  incoming,
  catalog,
  prices,
  namePrices,
  onKeep,
  onReplace,
}: Props) {
  const spot = layout.spotOf(entry.key);
  const incomingSet = catalog.sets[incoming.setIndex];
  const existingPrice = priceLabel(
    existing.productId,
    existing.name,
    prices,
    namePrices,
    existing.variant,
  );
  const incomingPrice = priceLabel(incoming.productId, incoming.name, prices, namePrices);
  const article = /^[aeiou]/i.test(entry.name) ? "an" : "a";

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onKeep();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onKeep]);

  return (
    <div
      className="sheet-backdrop compare-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onKeep();
      }}
    >
      <div className="compare" role="dialog" aria-modal="true" aria-label="Compare cards">
        <div className="compare-head">
          <span className="eyebrow">One card per pocket</span>
          <h2>
            You already have {article} {entry.name} card
          </h2>
          <p>
            Both would sit in pocket {spot.pocket} on page {spot.page}. Compare them, then keep
            the one you have or swap it for this one.
          </p>
        </div>

        <div className="compare-grid">
          <section className="compare-card">
            <span className="compare-tag">In your binder</span>
            <img src={cardLarge(existing.productId)} alt={existing.name} draggable={false} />
            <strong>{existing.name}</strong>
            <span className="compare-set">
              {existing.setName} · {existing.number}
            </span>
            <ul className="compare-facts">
              <li>
                <em>Rarity</em>
                {existing.rarity || "—"}
              </li>
              <li>
                <em>Type</em>
                {existing.type || "—"}
              </li>
              <li>
                <em>HP</em>
                {existing.hp || "—"}
              </li>
              <li
                className={existingPrice?.estimate ? "fact-est" : undefined}
                title={
                  existingPrice?.estimate
                    ? "This printing has no market listing — the value of another printing of the same card"
                    : undefined
                }
              >
                <em>{existingPrice?.estimate ? "Nearest printing" : "Market"}</em>
                {existingPrice?.text ?? "—"}
              </li>
            </ul>
          </section>

          <section className="compare-card new">
            <span className="compare-tag">New card</span>
            <img src={cardLarge(incoming.productId)} alt={incoming.name} draggable={false} />
            <strong>{incoming.name}</strong>
            <span className="compare-set">
              {incomingSet?.name ?? "Unknown set"} · {incoming.number}
            </span>
            <ul className="compare-facts">
              <li>
                <em>Rarity</em>
                {incoming.rarity || "—"}
              </li>
              <li>
                <em>Type</em>
                {incoming.type || "—"}
              </li>
              <li>
                <em>HP</em>
                {incoming.hp || "—"}
              </li>
              <li
                className={incomingPrice?.estimate ? "fact-est" : undefined}
                title={
                  incomingPrice?.estimate
                    ? "This printing has no market listing — the value of another printing of the same card"
                    : undefined
                }
              >
                <em>{incomingPrice?.estimate ? "Nearest printing" : "Market"}</em>
                {incomingPrice?.text ?? "—"}
              </li>
            </ul>
          </section>
        </div>

        <div className="compare-actions">
          <span className="compare-note">
            #{pad(entry.dexId)} · {entry.formLabel ? formTitle(entry.formLabel, entry.pokemon.name) : entry.name}{" "}
            pocket
          </span>
          <div className="actions">
            <button type="button" className="btn ghost" onClick={onKeep}>
              Keep current card
            </button>
            <button type="button" className="btn primary" onClick={onReplace}>
              Use the new card
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
