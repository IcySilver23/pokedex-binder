import { cardImage } from "../lib/catalog";
import type { OwnedCard } from "../lib/collection";
import { artUrl, pad, type DexEntry } from "../lib/dex";
import { variantLabel, variantShort, type PriceLabel } from "../lib/prices";

interface Props {
  entry: DexEntry;
  card: OwnedCard | undefined;
  /**
   * Value of the owned printing: its own market price, or an estimate borrowed
   * from another printing of the same card when this one has no listing.
   */
  price: PriceLabel | null;
  /** True while this pocket's card is still flying in. */
  landing: boolean;
  highlighted: boolean;
  /** Just changed slot in a form move: ringed for a few seconds. */
  moved?: boolean;
  /** Entry key of the pocket: "37", or "37:alolan" for a form with its own. */
  onOpen: (key: string) => void;
  /**
   * Painted on a turning leaf: the same picture, but nothing to click and no
   * `data-card` anchor for the fly-in to mistake for the real pocket.
   */
  decorative?: boolean;
}

/** One 9-pocket sleeve: a real card if you own it, a placeholder if not. */
export function PocketCard({
  entry,
  card,
  price,
  landing,
  highlighted,
  moved,
  onOpen,
  decorative,
}: Props) {
  const showCard = Boolean(card) && !landing;
  const label = showCard ? price : null;
  // TCGplayer publishes one scan per card, so the finish is painted on rather
  // than photographed: a sheen for holo and reverse holo copies.
  const finish =
    card?.variant === "Reverse Holofoil"
      ? "finish-reverse"
      : card?.variant?.includes("Holofoil")
        ? "finish-holo"
        : null;

  const sleeve = (
    <span className="sleeve">
      <span
        className={`card ${showCard ? "has-art" : "missing"}`}
        data-card={decorative ? undefined : entry.key}
      >
        {showCard && card ? (
          <>
            <img
              className="card-scan"
              src={cardImage(card.productId)}
              alt=""
              loading="lazy"
              draggable={false}
              onError={(event) => {
                event.currentTarget.style.opacity = "0";
              }}
            />
            {finish && <span className={`card-finish ${finish}`} aria-hidden="true" />}
            {card.variant && card.variant !== "Normal" ? (
              <span className="variant-tag" title={`This copy: ${variantLabel(card.variant)}`}>
                {variantShort(card.variant)}
              </span>
            ) : null}
            {entry.formLabel && <span className="form-tag">{entry.formLabel}</span>}
            {label && (
              <span
                className={`price-tag${label.estimate ? " est" : ""}`}
                title={
                  label.estimate
                    ? "No market listing for this printing — showing another printing of the same card"
                    : undefined
                }
              >
                {label.text}
              </span>
            )}
          </>
        ) : (
          <>
            <img
              className="card-art"
              src={artUrl(entry.dexId)}
              alt=""
              loading="lazy"
              draggable={false}
              onError={(event) => {
                event.currentTarget.style.visibility = "hidden";
              }}
            />
            <span className="card-foot">
              <span className="card-num">#{pad(entry.dexId)}</span>
              <span className="card-nm">{entry.name}</span>
            </span>
          </>
        )}
      </span>
      {moved && <span className="moved-tag">moved</span>}
    </span>
  );

  const tone = `${highlighted ? " pulse" : ""}${moved ? " moved" : ""}`;

  if (decorative) {
    return <span className={`pocket${tone}`}>{sleeve}</span>;
  }

  return (
    <button
      type="button"
      className={`pocket${tone}`}
      data-pocket={entry.key}
      onClick={() => onOpen(entry.key)}
      aria-label={
        showCard && card
          ? `${entry.name}, ${card.number} from ${card.setName}${
              card.variant && card.variant !== "Normal"
                ? `, ${variantLabel(card.variant)}`
                : ""
            }`
          : `${entry.name}, empty placeholder`
      }
    >
      {sleeve}
    </button>
  );
}

/** An unfilled sleeve at the end of a page. */
export function BlankPocket() {
  return (
    <span className="pocket pocket-blank" aria-hidden="true">
      <span className="sleeve">
        <span className="blank-card" />
      </span>
    </span>
  );
}
