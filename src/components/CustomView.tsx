import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { cardThumb, type Catalog } from "../lib/catalog";
import {
  LAYOUTS,
  blockers,
  cardCount,
  coveredCells,
  rowCol,
  spanOf,
  spannedCells,
  spreadOfPage,
  spreadPages,
  type CustomSlot,
  type CustomStore,
} from "../lib/custom";
import { priceLabel, type PriceMap } from "../lib/prices";
import { CellPicker } from "./CellPicker";

interface Props {
  catalog: Catalog | null;
  prices: PriceMap;
  /** Cheapest value per card name, for printings with no listing of their own. */
  namePrices: Map<string, number>;
  store: CustomStore;
}

/** How long a leaf takes; matches the .flip-leaf animation in index.css. */
const FLIP_MS = 700;

interface Flip {
  key: number;
  dir: 1 | -1;
  /** The spread being left, as the two halves of the open binder. */
  from: [number | null, number | null];
  /** The spread being turned to. */
  to: [number | null, number | null];
}

/** The builder tab: custom binder layouts with cards, tiles and pictures. */
export function CustomView({ catalog, prices, namePrices, store }: Props) {
  const [selected, setSelected] = useState<string | null>(null);
  const [spread, setSpread] = useState(0);
  const [picking, setPicking] = useState<{ page: number; cell: number } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [warning, setWarning] = useState<string | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  /** Fitted pocket size: row height and the page width that goes with it. */
  const [fit, setFit] = useState({ w: 0, h: 0 });
  // The leaf in the air, if any, and the spreads on either side of it.
  const [flip, setFlip] = useState<Flip | null>(null);
  const flipToken = useRef(0);

  const binder = store.binders.find((item) => item.id === selected) ?? store.binders[0] ?? null;
  const pages = binder?.pages ?? [];
  // Page 1 lies alone against the cover, then two pages share every spread.
  const lastSpread = spreadOfPage(Math.max(0, pages.length - 1));
  const current = Math.min(spread, lastSpread);
  const visible = spreadPages(current, pages.length);

  /** The two halves of a spread; page 1 sits alone, facing nothing. */
  const facesOf = (index: number): [number | null, number | null] => {
    const list = spreadPages(index, pages.length);
    return index <= 0 ? [null, list[0] ?? null] : [list[0] ?? null, list[1] ?? null];
  };

  // Pockets are card-shaped (5:7). Size them from the measured column width, but
  // never taller than the window can show — otherwise a lone page runs off the
  // bottom of the screen.
  useLayoutEffect(() => {
    const grid = gridRef.current;
    if (!grid || !binder) return;
    const cols = binder.cols;
    const rows = binder.rows;
    const measure = () => {
      const style = getComputedStyle(grid);
      const gap = parseFloat(style.columnGap) || 0;
      const room = Math.max(300, window.innerHeight - 300);
      // Measure the column we sit in, not ourselves: our own width is what this
      // effect sets, so reading it back would ratchet the page down each pass.
      const host = grid.parentElement;
      const hostWidth = host ? host.clientWidth : grid.clientWidth;
      const byWidth = (hostWidth - gap * (cols - 1)) / cols;
      const byHeight = (room - gap * (rows - 1)) / rows / 1.4;
      const cell = Math.max(46, Math.min(byWidth || byHeight, byHeight));
      setFit({ w: Math.round(cols * cell + gap * (cols - 1)), h: Math.round(cell * 1.4) });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [binder, current, visible.length]);

  // The leaf is taken away once it has landed; CSS owns the motion itself.
  useEffect(() => {
    if (!flip) return;
    const key = flip.key;
    const timer = window.setTimeout(() => {
      setFlip((current) => (current && current.key === key ? null : current));
    }, FLIP_MS);
    return () => window.clearTimeout(timer);
  }, [flip]);

  const openBinder = (id: string) => {
    setSelected(id);
    setSpread(0);
    setPicking(null);
    setConfirmDelete(false);
    setWarning(null);
    setFlip(null);
  };

  const startBinder = () => openBinder(store.create());

  if (!binder) {
    return (
      <main className="view custom custom-solo">
        <div className="custom-empty">
          <span className="custom-empty-mark" aria-hidden="true">
            ✦
          </span>
          <h1>Custom binders</h1>
          <p>
            Make any layout you like — an N page, a trainer wall, a sticker spread. Every pocket can
            hold a card from the catalog, a coloured tile for sleeve notes, or a picture you import
            that stretches over several pockets.
          </p>
          <button type="button" className="btn" onClick={startBinder}>
            Start a binder
          </button>
        </div>
      </main>
    );
  }

  const fill = (slot: CustomSlot): string | null => {
    if (!picking) return null;
    const page = pages[picking.page];
    const index = picking.cell;
    if (!page) return null;
    if (slot?.kind === "art") {
      const reach = spannedCells(index, binder.cols, slot.span);
      const busy = reach.filter((cell) => cell !== index && page.cells[cell]);
      if (busy.length) {
        return `${busy.length} pocket${busy.length === 1 ? "" : "s"} under this picture already ${
          busy.length === 1 ? "holds" : "hold"
        } something. Clear ${busy.length === 1 ? "it" : "them"} first, or cover fewer pockets.`;
      }
      const change = new Map<number, CustomSlot>([[index, slot]]);
      for (const cell of reach) {
        if (cell !== index) change.set(cell, null);
      }
      store.setCells(binder.id, page.id, change);
    } else {
      store.setCell(binder.id, page.id, index, slot);
    }
    setPicking(null);
    return null;
  };

  const pickedPage = picking ? pages[picking.page] ?? null : null;
  const paying = picking === null ? null : rowCol(picking.cell, binder.cols);
  const pocketRoom = paying
    ? { cols: binder.cols - paying.col, rows: binder.rows - paying.row }
    : { cols: 1, rows: 1 };

  const shownPages = visible.map((index) => pages[index]).filter(Boolean);
  const filledNow = shownPages.reduce(
    (total, page) => total + page.cells.filter(Boolean).length,
    0,
  );
  const pocketsNow = shownPages.reduce((total, page) => total + page.cells.length, 0);
  const firstNumber = visible[0] + 1;
  const lastNumber = visible[visible.length - 1] + 1;
  // "Remove page" acts on the right-hand page of the spread, and says so.
  const removable = visible[visible.length - 1];

  /** One page of the open binder, printed either under the turn or on the leaf. */
  const renderPage = (pageIndex: number, leaf: boolean, measure: boolean) => {
    const page = pages[pageIndex];
    if (!page) return null;
    const hidden = coveredCells(binder, page);
    return (
      <div className="custom-leaf" key={`${leaf ? "leaf" : "under"}-${pageIndex}`}>
        <div
          ref={measure ? gridRef : undefined}
          className="custom-page"
          style={
            {
              "--cols": binder.cols,
              "--row-h": fit.h ? `${fit.h}px` : undefined,
              maxWidth: fit.w ? `${fit.w}px` : undefined,
            } as CSSProperties
          }
          aria-label={`Page ${pageIndex + 1} of ${pages.length}`}
        >
          {page.cells.map((slot, index) => {
            if (hidden.has(index)) return null;
            const span = spanOf(slot);
            const { row, col } = rowCol(index, binder.cols);
            const isPicking = picking?.page === pageIndex && picking?.cell === index;
            const price =
              slot?.kind === "card"
                ? priceLabel(slot.productId, slot.name, prices, namePrices)
                : null;
            return (
              <button
                key={index}
                type="button"
                tabIndex={leaf ? -1 : undefined}
                className={`slot${slot ? " filled" : ""}${span.cols > 1 || span.rows > 1 ? " wide" : ""}${isPicking ? " picked" : ""}`}
                style={{
                  gridColumn: `${col + 1} / span ${span.cols}`,
                  gridRow: `${row + 1} / span ${span.rows}`,
                }}
                onClick={
                  leaf ? undefined : () => setPicking({ page: pageIndex, cell: index })
                }
                aria-label={
                  slot?.kind === "card"
                    ? `${slot.name}, ${slot.number} from ${slot.setName}`
                    : slot?.kind === "tile"
                      ? `Tile: ${slot.text}`
                      : slot?.kind === "art"
                        ? `Picture${slot.text ? `: ${slot.text}` : ""}, ${span.cols} by ${span.rows} pockets`
                        : `Page ${pageIndex + 1}, pocket ${index + 1}, empty`
                }
              >
                {slot?.kind === "card" ? (
                  <>
                    <img src={cardThumb(slot.productId)} alt="" loading="lazy" draggable={false} />
                    <span className="slot-num">{slot.number}</span>
                    {price && (
                      <span
                        className={`slot-price${price.estimate ? " est" : ""}`}
                        title={
                          price.estimate
                            ? "This printing has no market listing — showing another printing of the same card"
                            : undefined
                        }
                      >
                        {price.text}
                      </span>
                    )}
                  </>
                ) : slot?.kind === "tile" ? (
                  <span className={`slot-tile tint-${slot.tint}`}>{slot.text}</span>
                ) : slot?.kind === "art" ? (
                  <>
                    <span className={`slot-back tint-${slot.tint}`} aria-hidden="true" />
                    <img className="slot-picture" src={slot.src} alt="" draggable={false} />
                    {slot.text && <span className="slot-cap">{slot.text}</span>}
                  </>
                ) : (
                  <span className="slot-plus" aria-hidden="true">
                    +
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <span className="custom-leaf-num">Page {pageIndex + 1}</span>
      </div>
    );
  };

  /** Turn one leaf: two pages at a time, hinged on the spine. */
  const turn = (delta: 1 | -1) => {
    const target = current + delta;
    if (target < 0 || target > lastSpread) return;
    // A leaf is still in the air: close it and step on, rather than stacking
    // two turns on top of each other.
    if (flip) {
      setFlip(null);
      setSpread(target);
      return;
    }
    const from = facesOf(current);
    const to = facesOf(target);
    setSpread(target);
    // The leaf lifts off one side and lands on the other, so both of those
    // halves must hold a page — and so must the half it uncovers. Page 1's
    // spread qualifies: it faces the cover, not nothing.
    const hinged =
      delta > 0
        ? from[1] !== null && to[0] !== null && to[1] !== null
        : from[0] !== null && from[1] !== null && to[1] !== null;
    if (!hinged) return;
    flipToken.current += 1;
    setFlip({ key: flipToken.current, dir: delta, from, to });
  };

  // While a leaf is turning, the binder shows a mixed spread: the page under
  // the leaf stays as it was, the page it uncovers is already the new one.
  const under: [number | null, number | null] = flip
    ? flip.dir > 0
      ? [flip.from[0], flip.to[1]]
      : [flip.to[0], flip.from[1]]
    : facesOf(current);

  return (
    <main className="view custom">
      <aside className="custom-list">
        <h2>Your binders</h2>
        {store.binders.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`custom-item${item.id === binder.id ? " active" : ""}`}
            onClick={() => openBinder(item.id)}
          >
            <strong>{item.name || "Untitled binder"}</strong>
            <span>
              {item.pages.length} page{item.pages.length === 1 ? "" : "s"} · {cardCount(item)} card
              {cardCount(item) === 1 ? "" : "s"}
            </span>
          </button>
        ))}
        <button type="button" className="custom-new" onClick={startBinder}>
          <span aria-hidden="true">+</span> New binder
        </button>
      </aside>

      <section className="board">
        <div className="board-head">
          <input
            className="board-name"
            aria-label="Binder name"
            placeholder="Untitled binder"
            value={binder.name}
            onChange={(event) => store.rename(binder.id, event.target.value)}
          />

          <select
            className="sel"
            aria-label="Pocket layout"
            value={`${binder.cols}x${binder.rows}`}
            onChange={(event) => {
              const [cols, rows] = event.target.value.split("x").map(Number);
              // Shrinking must never cut pockets or pictures: refuse and explain.
              const blocked = blockers(binder, cols, rows);
              if (blocked.pockets || blocked.spans) {
                const parts: string[] = [];
                if (blocked.pockets) {
                  parts.push(
                    `${blocked.pockets} pocket${blocked.pockets === 1 ? "" : "s"} beyond a ${cols} × ${rows} page still ${
                      blocked.pockets === 1 ? "holds" : "hold"
                    } something`,
                  );
                }
                if (blocked.spans) {
                  parts.push(
                    `${blocked.spans} picture${blocked.spans === 1 ? "" : "s"} would hang over its edge`,
                  );
                }
                setWarning(
                  `${parts.join(", and ")}. Clear or move ${
                    blocked.pockets + blocked.spans === 1 ? "it" : "them"
                  } first, then switch — shrinking now would delete ${
                    blocked.pockets + blocked.spans === 1 ? "it" : "them"
                  }.`,
                );
                return;
              }
              setWarning(null);
              store.setSize(binder.id, cols, rows);
            }}
          >
            {LAYOUTS.map((layout) => (
              <option key={layout.label} value={`${layout.cols}x${layout.rows}`}>
                {layout.label}
              </option>
            ))}
          </select>

          <button
            type="button"
            className={`btn ghost${confirmDelete ? " danger" : ""}`}
            onClick={() => {
              if (!confirmDelete) {
                setConfirmDelete(true);
                return;
              }
              store.remove(binder.id);
              setSelected(null);
              setSpread(0);
              setConfirmDelete(false);
            }}
            onBlur={() => setConfirmDelete(false)}
          >
            {confirmDelete ? "Delete this binder?" : "Delete binder"}
          </button>
        </div>

        {warning && (
          <p className="board-warn" role="alert">
            <span>{warning}</span>
            <button
              type="button"
              className="icon-btn"
              onClick={() => setWarning(null)}
              aria-label="Dismiss warning"
            >
              ✕
            </button>
          </p>
        )}

        <div
          className={`custom-spread${
            under[0] !== null && under[1] === null ? " single" : ""
          }${flip ? (flip.dir > 0 ? " flip-next" : " flip-prev") : ""}`}
        >
          {under.map((pageIndex, side) =>
            pageIndex === null ? (
              // The inside front cover, facing page 1 — the half the first leaf
              // is hinged against.
              side === 0 ? (
                <div className="cover custom-cover" key="cover">
                  <span className="cover-mark">{binder.name || "Custom binder"}</span>
                  <span className="cover-line">
                    {pages.length} page{pages.length === 1 ? "" : "s"}
                  </span>
                  <span className="cover-line">
                    {cardCount(binder)} card{cardCount(binder) === 1 ? "" : "s"} placed
                  </span>
                </div>
              ) : null
            ) : (
              renderPage(pageIndex, false, under[0] === null ? side === 1 : side === 0)
            ),
          )}

          {flip && (
            <div className={`flip-leaf ${flip.dir > 0 ? "next" : "prev"}`} aria-hidden="true">
              <div className="flip-face front">
                {renderPage(flip.from[flip.dir > 0 ? 1 : 0] ?? 0, true, false)}
              </div>
              <div className="flip-face back">
                {renderPage(flip.to[flip.dir > 0 ? 0 : 1] ?? 0, true, false)}
              </div>
            </div>
          )}
        </div>

        <div className="board-foot">
          <button
            type="button"
            className="pager pager-sm"
            onClick={() => turn(-1)}
            disabled={current === 0}
            aria-label="Previous pages"
          >
            ‹
          </button>
          <span className="board-count">
            {firstNumber === lastNumber ? `Page ${firstNumber}` : `Pages ${firstNumber}–${lastNumber}`}
            <em>
              of {pages.length} · {filledNow}/{pocketsNow} filled
            </em>
          </span>
          <button
            type="button"
            className="pager pager-sm"
            onClick={() => turn(1)}
            disabled={current >= lastSpread}
            aria-label="Next pages"
          >
            ›
          </button>

          <span className="board-spacer" />

          <button
            type="button"
            className="btn ghost"
            onClick={() => {
              store.addPage(binder.id);
              setFlip(null);
              setSpread(spreadOfPage(pages.length));
            }}
          >
            + Page
          </button>
          <button
            type="button"
            className="btn ghost"
            onClick={() => {
              store.removePage(binder.id, pages[removable].id);
              setFlip(null);
              setSpread(spreadOfPage(Math.min(removable, pages.length - 2)));
            }}
            disabled={pages.length < 2}
          >
            Remove page {removable + 1}
          </button>
        </div>

        <p className="board-hint">
          Click any pocket to drop in a card from the catalog, a coloured sticker, or a picture you
          import — pictures can cover one, two or four pockets. Page 1 faces the inside front cover;
          every spread after it opens two pages.
        </p>
      </section>

      {picking && pickedPage && (
        <CellPicker
          slot={pickedPage.cells[picking.cell] ?? null}
          catalog={catalog}
          prices={prices}
          namePrices={namePrices}
          maxSpan={pocketRoom}
          onPick={fill}
          onClose={() => setPicking(null)}
        />
      )}
    </main>
  );
}
