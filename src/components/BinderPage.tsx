import type { OwnedCard } from "../lib/collection";
import { generationOf, PER_PAGE, type DexEntry, type DexLayout } from "../lib/dex";
import { priceLabel, type PriceMap } from "../lib/prices";
import { BlankPocket, PocketCard } from "./PocketCard";

interface Props {
  page: number;
  /** Which half of the open binder this page fills. */
  side: "left" | "right";
  /** Painted on a turning leaf: pictures only, nothing to click. */
  decorative?: boolean;
  layout: DexLayout;
  cards: Map<string, OwnedCard>;
  prices: PriceMap;
  /** Cheapest value per card name, for printings with no listing of their own. */
  namePrices: Map<string, number>;
  highlight: string | null;
  /** Pockets a form move just touched, ringed so the move is visible. */
  moved: Set<string> | null;
  landing: string | null;
  onOpen: (key: string) => void;
}

/** A single ring-bound page of nine pockets, in national dex order. */
export function BinderPage({
  page,
  side,
  decorative,
  layout,
  cards,
  prices,
  namePrices,
  highlight,
  moved,
  landing,
  onOpen,
}: Props) {
  const entries = layout.pages[page - 1] ?? [];
  const filled = entries.filter((entry) => cards.has(entry.key)).length;
  const slots: (DexEntry | null)[] = [
    ...entries,
    ...Array.from({ length: PER_PAGE - entries.length }, () => null),
  ];
  const gen = generationOf(entries[0]?.dexId ?? 1);
  const first = entries[0]?.dexId;
  const last = entries[entries.length - 1]?.dexId;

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
          const owned = cards.get(entry.key);
          return (
            <PocketCard
              key={entry.key}
              entry={entry}
              card={owned}
              price={
                owned
                  ? priceLabel(owned.productId, owned.name, prices, namePrices, owned.variant)
                  : null
              }
              landing={landing === entry.key}
              highlighted={highlight === entry.key}
              moved={Boolean(moved?.has(entry.key))}
              onOpen={onOpen}
              decorative={decorative}
            />
          );
        })}
      </div>

      <div className="page-meta page-meta-foot">
        <span>
          Page {page} of {layout.totalPages}
        </span>
        <span>
          #{first}–#{last}
        </span>
      </div>
    </div>
  );
}

/** The inside front cover, which faces page 1 in the open binder. */
export function CoverPanel({ count, total }: { count: number; total: number }) {
  return (
    <div className="cover">
      <span className="cover-mark">Pokédex</span>
      <span className="cover-line">National Dex · {total} slots</span>
      <span className="cover-line">
        {count === 0 ? "No cards placed yet" : `${count} card${count === 1 ? "" : "s"} placed`}
      </span>
    </div>
  );
}
