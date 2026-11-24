import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AddCardModal } from "./components/AddCardModal";
import { BackupMenu } from "./components/BackupMenu";
import { BinderPage, CoverPanel } from "./components/BinderPage";
import { CardSheet } from "./components/CardSheet";
import { CompareDialog } from "./components/CompareDialog";
import { CustomView } from "./components/CustomView";
import { DexBrowser } from "./components/DexBrowser";
import { FlightLayer, type Flight, type LandedCard } from "./components/FlightLayer";
import { ShoppingView } from "./components/ShoppingView";
import { useDiskBackup } from "./lib/backup";
import { cardThumb, loadCatalog, type Catalog, type CatalogCard } from "./lib/catalog";
import {
  buildNamePrices,
  defaultVariant,
  formatPrice,
  loadPrices,
  priceOf,
  type PriceMap,
} from "./lib/prices";
import { useCollection, type OwnedCard } from "./lib/collection";
import { useCustomBinders } from "./lib/custom";
import {
  GENERATIONS,
  TOTAL,
  TOTAL_PAGES,
  TOTAL_SPREADS,
  generationOfPage,
  pageOf,
  pagesOfSpread,
  pokemon,
  spreadOf,
  spreadStart,
  spotOf,
} from "./lib/dex";

type View = "binder" | "dex" | "shop" | "custom";

const clampPage = (n: number) => Math.min(TOTAL_PAGES, Math.max(1, n));

/**
 * Longest a fly-in may stay unresolved before the binder settles it by hand.
 * Comfortably longer than a page turn plus the card's 1.3s slide into the
 * sleeve, so the guard never cuts the animation short.
 */
const FLIGHT_GUARD_MS = 2600;

/**
 * How long a leaf takes to fall. Must match the `.flip-leaf` animation in
 * index.css; the leaf is taken out of the page a beat after it has landed.
 */
const FLIP_MS = 700;

interface Flip {
  key: number;
  dir: 1 | -1;
  /** The spread being left, as the two halves of the open binder. */
  from: [number | null, number | null];
  /** The spread being turned to. */
  to: [number | null, number | null];
}

/**
 * The two halves of a spread, one page number each, with a gap (the inside
 * front cover) opposite page 1.
 */
function spreadFaces(spread: number): [number | null, number | null] {
  const pages = pagesOfSpread(spread);
  return spread <= 1 ? [null, pages[0] ?? null] : [pages[0] ?? null, pages[1] ?? null];
}

/** The page you were last reading, so a reload does not dump you on page 1. */
const PAGE_KEY = "pokedex-binder/last-page";

function loadLastPage(): number {
  try {
    const stored = Number(localStorage.getItem(PAGE_KEY));
    return Number.isFinite(stored) && stored > 0 ? clampPage(Math.round(stored)) : 1;
  } catch {
    return 1;
  }
}

export default function App() {
  const { cards, count, add, remove, update, updatedAt, replaceAll } = useCollection();
  const custom = useCustomBinders();
  // One stamp covers both stores, so the file is always written as a whole.
  const backup = useDiskBackup({
    cards,
    custom: custom.binders,
    updatedAt: Math.max(updatedAt, custom.updatedAt),
    restoreCards: replaceAll,
    restoreCustom: custom.replaceAll,
  });

  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [prices, setPrices] = useState<PriceMap>(() => new Map());

  const [view, setView] = useState<View>("binder");
  const [page, setPage] = useState(loadLastPage);
  // The leaf in the air, if any, and the spreads on either side of it.
  const [flip, setFlip] = useState<Flip | null>(null);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [highlight, setHighlight] = useState<number | null>(null);
  const [pageInput, setPageInput] = useState(() => String(page));

  // undefined = closed, null = add any card, number = browse that species.
  const [addSpecies, setAddSpecies] = useState<number | null | undefined>(undefined);
  const [flight, setFlight] = useState<Flight | null>(null);
  // Set when the card being added collides with one already in that pocket.
  const [compare, setCompare] = useState<{
    existing: OwnedCard;
    incoming: CatalogCard;
    /** The printing picked in the add dialog, if any. */
    variant?: string;
  } | null>(null);
  const [landing, setLanding] = useState<number | null>(null);
  const [toast, setToast] = useState<{ dexId: number; side: "top" | "bottom" } | null>(null);
  const flightToken = useRef(0);
  const flipToken = useRef(0);
  // Bumped when a confirm swaps the view, so the scroll reset happens after
  // React has committed the new (much shorter) document, not before it.
  const [scrollReset, setScrollReset] = useState(0);
  const pageRef = useRef(page);

  useEffect(() => {
    loadCatalog()
      .then(setCatalog)
      .catch((error: Error) => setCatalogError(error.message));
    // Prices are a bonus: without them the binder simply shows no values.
    loadPrices()
      .then(setPrices)
      .catch(() => undefined);
  }, []);

  const goto = useCallback((next: number) => {
    const target = clampPage(next);
    if (target === pageRef.current) return;
    // Any jump other than the next leaf cancels a turn that is still falling.
    setFlip(null);
    pageRef.current = target;
    setPage(target);
  }, []);

  const spread = spreadOf(page);
  const previousSpread = spread > 1 ? spread - 1 : null;
  const nextSpread = spread < TOTAL_SPREADS ? spread + 1 : null;

  /** Turn one leaf: two pages at a time, except the lone first page. */
  const turnSpread = useCallback(
    (delta: 1 | -1) => {
      const target = spread + delta;
      if (target < 1 || target > TOTAL_SPREADS) return;
      // A leaf is still in the air: close it and step on, rather than stacking
      // two turns on top of each other.
      if (flip) {
        setFlip(null);
        goto(spreadStart(target));
        return;
      }
      goto(spreadStart(target));
      flipToken.current += 1;
      setFlip({
        key: flipToken.current,
        dir: delta,
        from: spreadFaces(spread),
        to: spreadFaces(target),
      });
    },
    [spread, flip, goto],
  );

  // Reset the scroll once the new view is in the DOM and before the browser
  // paints it. Doing this in the click handler raced the commit: the old
  // document still had thousands of tiles, so the browser re-clamped the
  // offset to the new maximum when they were removed.
  useLayoutEffect(() => {
    if (scrollReset === 0) return;
    window.scrollTo(0, 0);
  }, [scrollReset]);

  const locate = useCallback(
    (id: number) => {
      setActiveId(null);
      setView("binder");
      goto(pageOf(id));
      setHighlight(id);
    },
    [goto],
  );

  useEffect(() => {
    setPageInput(String(page));
    try {
      localStorage.setItem(PAGE_KEY, String(page));
    } catch {
      // Storage blocked; remembering the page is a nicety, not data.
    }
  }, [page]);

  useEffect(() => {
    if (highlight === null) return;
    const timer = window.setTimeout(() => setHighlight(null), 2400);
    return () => window.clearTimeout(timer);
  }, [highlight]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 6000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // The leaf is taken away once it has landed; CSS owns the motion itself.
  useEffect(() => {
    if (!flip) return;
    const key = flip.key;
    const timer = window.setTimeout(() => {
      setFlip((current) => (current && current.key === key ? null : current));
    }, FLIP_MS);
    return () => window.clearTimeout(timer);
  }, [flip]);

  useEffect(() => {
    if (activeId !== null || view !== "binder" || addSpecies !== undefined) return;
    const onKey = (event: KeyboardEvent) => {
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;
      if (event.key === "ArrowRight") {
        event.preventDefault();
        turnSpread(1);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        turnSpread(-1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeId, view, addSpecies, turnSpread]);

  const placeCard = useCallback(
    (card: CatalogCard, variant?: string) => {
      if (!catalog) return;
      const set = catalog.sets[card.setIndex];
      const owned: OwnedCard = {
        dexId: card.dexId,
        productId: card.productId,
        name: card.name,
        number: card.number,
        setId: set?.id ?? 0,
        setName: set?.name ?? "Unknown set",
        setAbbr: set?.abbr ?? "",
        rarity: card.rarity,
        type: card.type,
        hp: card.hp,
        // Whatever printing was picked while adding; otherwise the card's plain
        // one. The sheet can move the copy to any printing it actually has.
        variant: variant ?? defaultVariant(card.productId, prices),
      };

      const spot = spotOf(card.dexId);
      setAddSpecies(undefined);
      setActiveId(null);
      setToast(null);
      setView("binder");
      setScrollReset((token) => token + 1);
      goto(spot.page);
      setLanding(card.dexId);
      add(owned);
      flightToken.current += 1;
      setFlight({ token: flightToken.current, card: owned });
    },
    [catalog, add, goto, prices],
  );

  /** Adding a different printing for a Pokémon you already own asks first. */
  const confirmAdd = useCallback(
    (card: CatalogCard, variant?: string) => {
      const existing = cards.get(card.dexId);
      if (existing && existing.productId !== card.productId) {
        setCompare({ existing, incoming: card, variant });
        return;
      }
      placeCard(card, variant);
    },
    [cards, placeCard],
  );

  const handleLand = useCallback(({ dexId, top, height }: LandedCard) => {
    setLanding(null);
    setFlight(null);
    setHighlight(dexId);
    // Announce from the opposite end of the screen, so the confirmation never
    // sits on top of the card it is describing.
    const centre = top + height / 2;
    setToast({ dexId, side: centre > window.innerHeight / 2 ? "top" : "bottom" });
  }, []);

  // The fly-in reports back in about a second. If it was interrupted —
  // animation frames throttled in a background tab, a page turn replacing the
  // target, an error inside the layer — nothing would ever clear `landing`, and
  // the pocket would stay an empty placeholder (with the frozen flying card
  // over it) until a reload. Settle the flight ourselves so the pocket always
  // comes back, landing it at the top of the screen when we have no geometry.
  useEffect(() => {
    if (!flight) return;
    const { card } = flight;
    const timer = window.setTimeout(() => {
      handleLand({ dexId: card.dexId, top: window.innerHeight, height: 0 });
    }, FLIGHT_GUARD_MS);
    return () => window.clearTimeout(timer);
  }, [flight, handleLand]);

  const genStats = useMemo(
    () =>
      GENERATIONS.map((generation) => {
        let have = 0;
        for (const id of cards.keys()) {
          if (id >= generation.from && id <= generation.to) have += 1;
        }
        return { ...generation, have, size: generation.to - generation.from + 1 };
      }),
    [cards],
  );

  const activeGen = generationOfPage(page).num;
  const pct = Math.round((count / TOTAL) * 1000) / 10;
  const active = activeId === null ? null : pokemon(activeId) ?? null;
  /** What the whole binder is worth, from the market price of each owned card. */
  const totalValue = useMemo(() => {
    let sum = 0;
    for (const card of cards.values()) {
      sum += priceOf(card.productId, prices, card.variant) ?? 0;
    }
    return sum;
  }, [cards, prices]);

  /** Cheapest value per card name, for printings that have no listing of their own. */
  const namePrices = useMemo(
    () => buildNamePrices(catalog?.cards ?? [], prices),
    [catalog, prices],
  );

  const compareEntry = compare ? pokemon(compare.incoming.dexId) : undefined;
  const toastCard = toast ? cards.get(toast.dexId) : undefined;
  const toastSpot = toast ? spotOf(toast.dexId) : null;

  // While a leaf is turning, the binder shows a mixed spread: the page under
  // the leaf stays as it was, the page it uncovers is already the new one.
  const under: [number | null, number | null] = flip
    ? flip.dir > 0
      ? [flip.from[0], flip.to[1]]
      : [flip.to[0], flip.from[1]]
    : spreadFaces(spread);

  const renderHalf = (
    face: number | null,
    index: 0 | 1,
    decorative: boolean,
    prefix: string,
  ) =>
    face === null ? (
      <CoverPanel key={`${prefix}-cover`} count={count} />
    ) : (
      <BinderPage
        key={`${prefix}-${face}`}
        page={face}
        side={index === 0 ? "left" : "right"}
        decorative={decorative}
        cards={cards}
        prices={prices}
        namePrices={namePrices}
        highlight={highlight}
        landing={landing}
        onOpen={setActiveId}
      />
    );

  const submitPage = (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = parseInt(pageInput, 10);
    if (Number.isFinite(parsed)) goto(parsed);
    else setPageInput(String(page));
  };

  const switchView = (next: View) => {
    if (next === view) return;
    setView(next);
    setScrollReset((token) => token + 1);
  };

  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-in">
          <div className="brand">
            <span className="brand-mark" aria-hidden="true" />
            <div className="brand-text">
              <strong>Pokédex Binder</strong>
              <small>
                {count === 0 ? "No cards placed yet" : `${count} of ${TOTAL} cards in the binder`}
              </small>
            </div>
          </div>

          <nav className="tabs" aria-label="Views">
            <button
              type="button"
              className={`tab${view === "binder" ? " active" : ""}`}
              onClick={() => switchView("binder")}
            >
              Binder
            </button>
            <button
              type="button"
              className={`tab${view === "dex" || view === "shop" ? " active" : ""}`}
              onClick={() => switchView("dex")}
            >
              Browse
            </button>
            <button
              type="button"
              className={`tab${view === "custom" ? " active" : ""}`}
              onClick={() => switchView("custom")}
            >
              Custom
            </button>
          </nav>

          <button
            type="button"
            className="add-btn"
            onClick={() => setAddSpecies(null)}
            disabled={!catalog}
            title={catalogError ?? "Add a card by its number"}
          >
            <span aria-hidden="true">+</span> Add card
          </button>

          <BackupMenu
            status={backup}
            cards={cards}
            custom={custom.binders}
            onRestore={({ cards: list, custom: binders, updatedAt: when }) => {
              replaceAll(list, when);
              if (binders) custom.replaceAll(binders, when);
            }}
          />

          {!catalog &&
            (catalogError ? (
              <span className="cat-pill err" title={catalogError}>
                catalog offline
              </span>
            ) : (
              <span className="cat-pill">loading cards…</span>
            ))}

          {prices.size > 0 && (
            <div
              className="value"
              title={`Market value of the ${count} card${
                count === 1 ? "" : "s"
              } in your binder — printings with no market listing count as $0`}
            >
              <span className="value-num">{formatPrice(totalValue) ?? "$0.00"}</span>
              <small>value</small>
            </div>
          )}

          <div className="progress" title={`${count} of ${TOTAL} cards collected`}>
            <span className="progress-num">{pct}%</span>
            <span className="bar">
              <i style={{ width: `${pct}%` }} />
            </span>
          </div>
        </div>
      </header>

      {view === "binder" ? (
        <main className="view">
          <div className="genbar" role="tablist" aria-label="Generations">
            {genStats.map((generation) => (
              <button
                key={generation.num}
                type="button"
                className={`chip${activeGen === generation.num ? " active" : ""}`}
                onClick={() => goto(pageOf(generation.from))}
                title={`Jump to ${generation.region}`}
              >
                {generation.label}
                <b>
                  {generation.have}/{generation.size}
                </b>
              </button>
            ))}
          </div>

          <section className="stage">
            <button
              type="button"
              className={`pager pager-turn${previousSpread ? "" : " off"}`}
              onClick={() => turnSpread(-1)}
              disabled={!previousSpread}
              aria-label="Previous pages"
              tabIndex={previousSpread ? 0 : -1}
            >
              ‹
            </button>

            <div className="binder-wrap">
              <div className="binder">
                <div className="rings" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </div>
                <div
                  className={`spread${flip ? (flip.dir > 0 ? " flip-next" : " flip-prev") : ""}`}
                >
                  {renderHalf(under[0], 0, false, "under")}
                  {renderHalf(under[1], 1, false, "under")}

                  {flip && (
                    <div
                      className={`flip-leaf ${flip.dir > 0 ? "next" : "prev"}`}
                      aria-hidden="true"
                    >
                      <div className="flip-face front">
                        {renderHalf(
                          flip.dir > 0 ? flip.from[1] : flip.from[0],
                          flip.dir > 0 ? 1 : 0,
                          true,
                          "leaf-front",
                        )}
                      </div>
                      <div className="flip-face back">
                        {renderHalf(
                          flip.dir > 0 ? flip.to[0] : flip.to[1],
                          flip.dir > 0 ? 0 : 1,
                          true,
                          "leaf-back",
                        )}
                      </div>
                    </div>
                  )}
                </div>
                <div className="binder-plate">NATIONAL DEX · 1025</div>
              </div>

              <div className="pagebar">
                <button
                  type="button"
                  className="pager pager-sm"
                  onClick={() => turnSpread(-1)}
                  disabled={!previousSpread}
                  aria-label="Previous pages"
                >
                  ‹
                </button>
                <form className="pageform" onSubmit={submitPage}>
                  <span>Page</span>
                  <input
                    aria-label="Page number"
                    inputMode="numeric"
                    value={pageInput}
                    onChange={(event) => setPageInput(event.target.value)}
                    onBlur={() => setPageInput(String(page))}
                  />
                  <span>of {TOTAL_PAGES}</span>
                </form>
                <button
                  type="button"
                  className="pager pager-sm"
                  onClick={() => turnSpread(1)}
                  disabled={!nextSpread}
                  aria-label="Next pages"
                >
                  ›
                </button>
              </div>
            </div>

            <button
              type="button"
              className={`pager pager-turn${nextSpread ? "" : " off"}`}
              onClick={() => turnSpread(1)}
              disabled={!nextSpread}
              aria-label="Next pages"
              tabIndex={nextSpread ? 0 : -1}
            >
              ›
            </button>
          </section>
        </main>
      ) : view === "dex" ? (
        <DexBrowser
          cards={cards}
          onOpen={setActiveId}
          onAdd={(dexId) => setAddSpecies(dexId)}
          onShopping={() => switchView("shop")}
        />
      ) : view === "shop" ? (
        <ShoppingView
          cards={cards}
          catalog={catalog}
          prices={prices}
          namePrices={namePrices}
          onBack={() => switchView("dex")}
        />
      ) : (
                  <CustomView
            catalog={catalog}
            prices={prices}
            namePrices={namePrices}
            store={custom}
          />
      )}

      {active && (
        <CardSheet
          entry={active}
          card={cards.get(active.id)}
          catalog={catalog}
          prices={prices}
          namePrices={namePrices}
          onClose={() => setActiveId(null)}
          onRemove={remove}
          onLocate={locate}
          onStep={(delta) => {
            const next = active.id + delta;
            if (next >= 1 && next <= TOTAL) setActiveId(next);
          }}
          onAddCard={confirmAdd}
          onVariants={(variant) => update(active.id, { variant })}
        />
      )}

      {addSpecies !== undefined && catalog && (
        <AddCardModal
          catalog={catalog}
          cards={cards}
          prices={prices}
          namePrices={namePrices}
          species={addSpecies}
          onClose={() => setAddSpecies(undefined)}
          onConfirm={confirmAdd}
        />
      )}

      {compare && compareEntry && catalog && (
        <CompareDialog
          entry={compareEntry}
          existing={compare.existing}
          incoming={compare.incoming}
          catalog={catalog}
          prices={prices}
          namePrices={namePrices}
          onKeep={() => setCompare(null)}
          onReplace={() => {
            const { incoming, variant } = compare;
            setCompare(null);
            placeCard(incoming, variant);
          }}
        />
      )}

      {flight && <FlightLayer flight={flight} onLand={handleLand} />}

      {toast && toastCard && toastSpot && (
        <div className={`toast at-${toast.side}`} role="status" aria-live="polite">
          <img src={cardThumb(toastCard.productId)} alt="" />
          <div className="toast-body">
            <strong>{toastCard.name}</strong>
            <span>
              {toastCard.setName} · {toastCard.number}
            </span>
            <em>
              Page {toastSpot.page} · Row {toastSpot.row}, Column {toastSpot.col} — pocket{" "}
              {toastSpot.pocket}
            </em>
          </div>
        </div>
      )}
    </div>
  );
}
