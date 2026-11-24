import { useEffect, useMemo, useState } from "react";
import {
  cardLarge,
  cardThumb,
  cardUrl,
  type Catalog,
  type CatalogCard,
} from "../lib/catalog";
import type { OwnedCard, Variant } from "../lib/collection";
import {
  defaultVariant,
  formatPrice,
  priceLabel,
  variantLabel,
  variantsOf,
  type PriceMap,
} from "../lib/prices";
import {
  TOTAL,
  TYPE_COLORS,
  artUrl,
  generationOf,
  inkOn,
  pad,
  spotOf,
  type Pokemon,
} from "../lib/dex";

interface Props {
  entry: Pokemon;
  card: OwnedCard | undefined;
  catalog: Catalog | null;
  prices: PriceMap;
  /** Cheapest value per card name, for printings with no listing of their own. */
  namePrices: Map<string, number>;
  onClose: () => void;
  onRemove: (dexId: number) => void;
  onLocate: (dexId: number) => void;
  onStep: (delta: 1 | -1) => void;
  onAddCard: (card: CatalogCard) => void;
  /** Record which printing of it the copy in this pocket is. */
  onVariants: (variant: Variant | undefined) => void;
}

/**
 * One pocket, plus every printing of that Pokémon to browse.
 * Picking a printing previews it; adding it flies into this pocket.
 */
export function CardSheet({
  entry,
  card,
  catalog,
  prices,
  namePrices,
  onClose,
  onRemove,
  onLocate,
  onStep,
  onAddCard,
  onVariants,
}: Props) {
  const spot = spotOf(entry.id);
  const generation = generationOf(entry.id);

  const printings = useMemo(
    () => (catalog ? catalog.byDex.get(entry.id) ?? [] : []),
    [catalog, entry.id],
  );

  const [pickedId, setPickedId] = useState<number | null>(
    card?.productId ?? printings[0]?.productId ?? null,
  );

  useEffect(() => {
    setPickedId(card?.productId ?? printings[0]?.productId ?? null);
  }, [entry.id, card?.productId, printings]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      else if (event.key === "ArrowRight") onStep(1);
      else if (event.key === "ArrowLeft") onStep(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, onStep]);

  const selected = printings.find((p) => p.productId === pickedId) ?? printings[0] ?? null;
  const selectedSet = selected && catalog ? catalog.sets[selected.setIndex] : undefined;
  const selectedOwned = Boolean(selected && card && selected.productId === card.productId);
  // The printing this pocket's copy is: the one recorded, or else the cheapest
  // printing the market lists for that card.
  const activeVariant = card
    ? card.variant ?? defaultVariant(card.productId, prices)
    : undefined;
  const ownedVariants = card ? variantsOf(card.productId, prices) : [];
  const finish = selectedOwned
    ? activeVariant === "Reverse Holofoil"
      ? "finish-reverse"
      : activeVariant?.includes("Holofoil")
        ? "finish-holo"
        : null
    : null;
  const selectedPrice = selected
    ? priceLabel(
        selected.productId,
        selected.name,
        prices,
        namePrices,
        selectedOwned ? activeVariant : undefined,
      )
    : null;

  return (
    <div
      className="sheet-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={`${entry.name} cards`}
      >
        <div className="sheet-hero">
          <div className={`hero-card ${selected ? "has-art" : "missing"}`}>
            {selected ? (
              <>
                <img
                  className="hero-scan"
                  src={cardLarge(selected.productId)}
                  alt={selected.name}
                  draggable={false}
                />
                {finish && <span className={`card-finish ${finish}`} aria-hidden="true" />}
              </>
            ) : (
              <>
                <img src={artUrl(entry.id)} alt={entry.name} draggable={false} />
                <span className="hero-foot">
                  <span className="hero-num">#{pad(entry.id)}</span>
                  <strong>{entry.name}</strong>
                </span>
              </>
            )}
          </div>
        </div>

        <div className="sheet-body">
          <div className="sheet-top">
            <span className="eyebrow">
              {generation.label} · {generation.region} · No. {pad(entry.id)}
            </span>
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
              ×
            </button>
          </div>

          <h2>{selected ? selected.name : entry.name}</h2>

          {selected ? (
            <div className="card-meta">
              <span>{selectedSet?.name ?? "Unknown set"}</span>
              <span className="card-meta-num">{selected.number}</span>
            </div>
          ) : (
            <div className="types">
              {entry.types.map((name) => (
                <span
                  key={name}
                  className="type"
                  style={{ background: TYPE_COLORS[name], color: inkOn(TYPE_COLORS[name]) }}
                >
                  {name}
                </span>
              ))}
            </div>
          )}

          <div className="spot">
            <span className="spot-label">Goes in the binder at</span>
            <span className="spot-main">
              Page {spot.page} · Row {spot.row}, Column {spot.col}
            </span>
            <span className="spot-sub">Pocket {spot.pocket} of 9 on that page</span>
          </div>

          {selected && (
            <div className="facts">
              {selected.rarity && (
                <span>
                  <em>Rarity</em>
                  {selected.rarity}
                </span>
              )}
              {selected.type && (
                <span>
                  <em>Type</em>
                  {selected.type}
                </span>
              )}
              {selected.hp && (
                <span>
                  <em>HP</em>
                  {selected.hp}
                </span>
              )}
              {selectedSet?.abbr && (
                <span>
                  <em>Set</em>
                  {selectedSet.abbr}
                </span>
              )}
              {selectedPrice && (
                <span
                  className={selectedPrice.estimate ? "fact-est" : undefined}
                  title={
                    selectedPrice.estimate
                      ? "This printing has no market listing — the value of another printing of the same card"
                      : undefined
                  }
                >
                  <em>
                    {selectedPrice.estimate
                      ? "Nearest printing"
                      : selectedOwned && activeVariant
                        ? variantLabel(activeVariant)
                        : "Market"}
                  </em>
                  {selectedPrice.text}
                </span>
              )}
            </div>
          )}

          <p className={`status-line${selectedOwned ? " ok" : ""}`}>
            {selectedOwned
              ? "In your binder as a real card."
              : card
                ? `Adding this replaces your ${card.setAbbr || card.setName} ${card.number}.`
                : "Placeholder for now — an empty pocket waiting for this card."}
          </p>

          {selectedOwned && card && ownedVariants.length > 0 && (
            <div className="variants">
              <span className="variants-label">This copy</span>
              <div className="variant-chips">
                {ownedVariants.map((variant) => {
                  const on = variant.key === activeVariant;
                  return (
                    <button
                      key={variant.key}
                      type="button"
                      className={`variant-chip${on ? " on" : ""}`}
                      aria-pressed={on}
                      onClick={() => onVariants(on ? undefined : variant.key)}
                    >
                      {variant.label}
                      <b>{formatPrice(variant.value)}</b>
                    </button>
                  );
                })}
              </div>
              <p className="variants-hint">
                Only the printings TCGplayer lists for this card; the price follows the copy you
                pick.
              </p>
            </div>
          )}

          <div className="actions">
            {selectedOwned ? (
              <button type="button" className="btn ghost" onClick={() => onRemove(entry.id)}>
                Remove card
              </button>
            ) : (
              <button
                type="button"
                className="btn primary"
                onClick={() => selected && onAddCard(selected)}
                disabled={!selected}
              >
                Add this card
              </button>
            )}
            <button type="button" className="btn ghost" onClick={() => onLocate(entry.id)}>
              Show in binder
            </button>
            {selected && (
              <a
                className="btn ghost buy-link"
                href={cardUrl(selected.productId)}
                target="_blank"
                rel="noreferrer noopener"
              >
                Buy on TCGplayer ↗
              </a>
            )}
          </div>

          <div className="steps">
            <button
              type="button"
              className="step"
              onClick={() => onStep(-1)}
              disabled={entry.id <= 1}
            >
              ‹ Prev
            </button>
            <span className="steps-count">
              #{pad(entry.id)} of {TOTAL}
            </span>
            <button
              type="button"
              className="step"
              onClick={() => onStep(1)}
              disabled={entry.id >= TOTAL}
            >
              Next ›
            </button>
          </div>
        </div>

        {catalog && printings.length > 0 && (
          <section className="printings">
            <div className="printings-head">
              <h3>
                Every card of {entry.name}
                <span className="printings-count">{printings.length}</span>
              </h3>
              <span className="printings-hint">
                Click to preview · double-click to add
              </span>
            </div>
            <div className="prints">
              {printings.map((printing) => {
                const set = catalog.sets[printing.setIndex];
                const isPicked = printing.productId === selected?.productId;
                const isOwned = printing.productId === card?.productId;
                return (
                  <button
                    key={printing.productId}
                    type="button"
                    className={`print${isPicked ? " picked" : ""}${isOwned ? " is-owned" : ""}`}
                    onClick={() => setPickedId(printing.productId)}
                    onDoubleClick={() => onAddCard(printing)}
                    aria-pressed={isPicked}
                    title={`${printing.name} — ${set?.name ?? ""} ${printing.number}`}
                  >
                    <span className="print-art">
                      <img
                        src={cardThumb(printing.productId)}
                        alt=""
                        loading="lazy"
                        draggable={false}
                        onError={(event) => {
                          event.currentTarget.style.visibility = "hidden";
                        }}
                      />
                    </span>
                    <span className="print-meta">
                      <span className="print-num">
                        {isOwned ? "✓ " : ""}
                        {printing.number}
                      </span>
                      <span className="print-set">{set?.abbr || set?.name || ""}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
