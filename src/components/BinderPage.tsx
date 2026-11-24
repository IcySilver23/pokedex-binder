import type { OwnedCard } from "../lib/collection";
import {
  cardsOnPage,
  generationOf,
  PER_PAGE,
  TOTAL_PAGES,
  type Pokemon,
} from "../lib/dex";
import { priceLabel, type PriceMap } from "../lib/prices";
import { BlankPocket, PocketCard } from "./PocketCard";

interface Props {
  page: number;
  /** Which half of the open binder this page fills. */
  side: "left" | "right";
  /** Painted on a turning leaf: pictures only, nothing to click. */
  decorative?: boolean;
  cards: Map<number, OwnedCard>;
  prices: PriceMap;
  /** Cheapest value per card name, for printings with no listing of their own. */
  namePrices: Map<string, number>;
  highlight: number | null;
  landing: number | null;
  onOpen: (id: number) => void;
}

/** A single ring-bound page of nine pockets, in national dex order. */
export function BinderPage({
  page,
  side,
  decorative,
  cards,
  prices,
  namePrices,
  highlight,
  landing,
  onOpen,
}: Props) {
  const entries = cardsOnPage(page);
  const filled = entries.filter((entry) => cards.has(entry.id)).length;
  const slots: (Pokemon | null)[] = [
    ...entries,
    ...Array.from({ length: PER_PAGE - entries.length }, () => null),
  ];
  const gen = generationOf(entries[0]?.id ?? 1);
  const first = entries[0]?.id;
  const last = entries[entries.length - 1]?.id;

  return (
    <div className={`page ${side}`}>
      <div className="page-meta">
        <span>
          {gen.label} · {gen.region}
        </span>
        <span>{filled}/9 filled</span>
      </div>

      <div className="pockets">
        {slots.map((entry, index) => {
          if (!entry) return <BlankPocket key={`blank-${index}`} />;
          const owned = cards.get(entry.id);
          return (
            <PocketCard
              key={entry.id}
              entry={entry}
              card={owned}
              price={
                owned
                  ? priceLabel(owned.productId, owned.name, prices, namePrices, owned.variant)
                  : null
              }
              landing={landing === entry.id}
              highlighted={highlight === entry.id}
              onOpen={onOpen}
              decorative={decorative}
            />
          );
        })}
      </div>

      <div className="page-meta page-meta-foot">
        <span>
          Page {page} of {TOTAL_PAGES}
        </span>
        <span>
          #{first}–#{last}
        </span>
      </div>
    </div>
  );
}

/** The inside front cover, which faces page 1 in the open binder. */
export function CoverPanel({ count }: { count: number }) {
  return (
    <div className="cover">
      <span className="cover-mark">Pokédex</span>
      <span className="cover-line">National Dex · 1025 slots</span>
      <span className="cover-line">
        {count === 0 ? "No cards placed yet" : `${count} card${count === 1 ? "" : "s"} placed`}
      </span>
    </div>
  );
}
