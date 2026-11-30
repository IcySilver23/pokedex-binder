import { useEffect, useMemo, useState } from "react";
import {
  cardLarge,
  cardThumb,
  cardUrl,
  type Catalog,
  type CatalogCard,
} from "../lib/catalog";
import type { OwnedCard, Variant } from "../lib/collection";
import { formTitle } from "../lib/forms";
import {
  defaultVariant,
  formatPrice,
  priceLabel,
  variantLabel,
  variantsOf,
  type PriceMap,
} from "../lib/prices";
import {
  TYPE_COLORS,
  artUrl,
  generationOf,
  inkOn,
  pad,
  type DexEntry,
  type DexLayout,
} from "../lib/dex";

interface Props {
  entry: DexEntry;
  layout: DexLayout;
  card: OwnedCard | undefined;
  catalog: Catalog | null;
  prices: PriceMap;
  /** Cheapest value per card name, for printings with no listing of their own. */
  namePrices: Map<string, number>;
  onClose: () => void;
  onRemove: () => void;
  onLocate: () => void;
  /** Step to the pocket before or after this one. */
  onStep: (key: string) => void;
  /** `ownPocket` is true when the sheet is a form's own pocket. */
  onAddCard: (card: CatalogCard, ownPocket: boolean) => void;
  /** Record which printing of it the copy in this pocket is. */
  onVariants: (variant: Variant | undefined) => void;
  /** Move the copy into its own form pocket, or back into the species one. */
  onMoveForm: (form: string | undefined) => void;
}

/**
 * One pocket, plus every printing of that Pokémon to browse.
 * Picking a printing previews it; adding it flies into this pocket.
 */
export function CardSheet({
  entry,
  layout,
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
  onMoveForm,
}: Props) {
  const spot = layout.spotOf(entry.key);
  const generation = generationOf(entry.dexId);
  const index = layout.indexOf(entry.key);
  const previous = index > 0 ? layout.entries[index - 1] : null;
  const next = index < layout.entries.length - 1 ? layout.entries[index + 1] : null;
  /** The catalog entry for the copy in this pocket, which knows its form. */
  const ownedPrinting = card && catalog ? catalog.byProduct.get(card.productId) : undefined;
  const formToOffer = entry.form ? undefined : ownedPrinting?.form;
  const formLabelToOffer = entry.form ? entry.formLabel : ownedPrinting?.formLabel;

  const printings = useMemo(() => {
    const list = catalog ? catalog.byEntry.get(entry.key) ?? [] : [];
    // A form's printing can sit in the species pocket (or the other way round
    // after a move), so the copy in the pocket is always in the list.
    if (!catalog || !card || list.some((p) => p.productId === card.productId)) return list;
    const resident = catalog.byProduct.get(card.productId);
    return resident ? [resident, ...list] : list;
  }, [catalog, entry.key, card]);

  const [pickedId, setPickedId] = useState<number | null>(
    card?.productId ?? printings[0]?.productId ?? null,
  );

  useEffect(() => {
    setPickedId(card?.productId ?? printings[0]?.productId ?? null);
  }, [entry.key, card?.productId, printings]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
      else if (event.key === "ArrowRight" && next) onStep(next.key);
      else if (event.key === "ArrowLeft" && previous) onStep(previous.key);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, onStep, next, previous]);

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
                <img src={artUrl(entry.dexId)} alt={entry.name} draggable={false} />
                <span className="hero-foot">
                  <span className="hero-num">#{pad(entry.dexId)}</span>
                  <strong>{entry.name}</strong>
                </span>
              </>
            )}
          </div>
        </div>

        <div className="sheet-body">
          <div className="sheet-top">
            <span className="eyebrow">
              {generation.label} · {generation.region} · No. {pad(entry.dexId)}
              {entry.formLabel ? ` · ${entry.formLabel} form` : ""}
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

          {card && (entry.form || formToOffer) && (
            <div className="form-note">
              <span>
                {entry.form
                  ? `${entry.name} has a pocket of its own.`
                  : `This is ${formTitle(formLabelToOffer, entry.pokemon.name)} — it sits in the ${entry.pokemon.name} pocket.`}
              </span>
              <button
                type="button"
                className="btn ghost"
                onClick={() => onMoveForm(formToOffer)}
              >
                {entry.form ? `Move back to ${entry.pokemon.name}` : "Give it its own pocket"}
              </button>
            </div>
          )}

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
              <button type="button" className="btn ghost" onClick={onRemove}>
                Remove card
              </button>
            ) : (
              <button
                type="button"
                className="btn primary"
                onClick={() => selected && onAddCard(selected, Boolean(entry.form))}
                disabled={!selected}
              >
                Add this card
              </button>
            )}
            <button type="button" className="btn ghost" onClick={onLocate}>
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
              onClick={() => previous && onStep(previous.key)}
              disabled={!previous}
            >
              ‹ Prev
            </button>
            <span className="steps-count">
              {index + 1} of {layout.entries.length}
            </span>
            <button
              type="button"
              className="step"
              onClick={() => next && onStep(next.key)}
              disabled={!next}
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
                    onDoubleClick={() => onAddCard(printing, Boolean(entry.form))}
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
