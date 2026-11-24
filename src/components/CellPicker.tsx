import { useEffect, useMemo, useRef, useState } from "react";
import {
  cardThumb,
  normalizeNumber,
  searchCardsByName,
  type Catalog,
  type CatalogCard,
} from "../lib/catalog";
import { SPANS, TINTS, type CustomSlot, type Span, type Tint } from "../lib/custom";
import { readPicture } from "../lib/image";
import { priceLabel, type PriceMap } from "../lib/prices";

interface Props {
  /** What is in the pocket right now, so it can be edited or cleared. */
  slot: CustomSlot;
  catalog: Catalog | null;
  prices: PriceMap;
  /** Cheapest value per card name, for printings with no listing of their own. */
  namePrices: Map<string, number>;
  /** Room from this pocket to the edge of the page, for spanning pictures. */
  maxSpan: Span;
  /** Returns a problem to show, or null when the pocket was filled. */
  onPick: (slot: CustomSlot) => string | null;
  onClose: () => void;
}

type Mode = "card" | "tile" | "art";

/** Fills one custom-binder pocket with a card, a tile or an imported picture. */
export function CellPicker({
  slot,
  catalog,
  prices,
  namePrices,
  maxSpan,
  onPick,
  onClose,
}: Props) {
  const [mode, setMode] = useState<Mode>(
    slot?.kind === "art" ? "art" : slot?.kind === "tile" ? "tile" : "card",
  );
  const [query, setQuery] = useState("");
  const [text, setText] = useState(slot?.kind === "tile" || slot?.kind === "art" ? slot.text : "");
  const [tint, setTint] = useState<Tint>(
    slot?.kind === "tile" || slot?.kind === "art" ? slot.tint : "ink",
  );
  const [src, setSrc] = useState(slot?.kind === "art" ? slot.src : "");
  const [span, setSpan] = useState<Span>(slot?.kind === "art" ? slot.span : SPANS[0]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    if (mode === "card") searchRef.current?.focus();
  }, [mode]);

  const term = query.trim().toLowerCase();
  const results = useMemo(() => {
    // One letter is enough: ranking puts an exact name first, so "n" leads with
    // the trainer card called N instead of the thousands of names containing n.
    if (!catalog || !term) return [];
    const number = normalizeNumber(term);
    const numeric = number.length > 1 && /\d/.test(number);
    const named = searchCardsByName(catalog.cards, term, numeric ? 24 : 48);
    if (!numeric) return named;
    // A typed number should lead, then the name matches behind it.
    const taken = new Set(named.map((card) => card.productId));
    const hits = catalog.cards
      .filter(
        (card) => !taken.has(card.productId) && normalizeNumber(card.number).startsWith(number),
      )
      .slice(0, 24);
    return [...hits, ...named];
  }, [catalog, term]);

  const place = (next: CustomSlot) => {
    const problem = onPick(next);
    if (problem) setError(problem);
  };

  const choose = (card: CatalogCard) => {
    const set = catalog?.sets[card.setIndex];
    place({
      kind: "card",
      productId: card.productId,
      name: card.name,
      number: card.number,
      setName: set?.name ?? "Unknown set",
    });
  };

  const pickFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      setSrc(await readPicture(file));
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "That picture couldn't be read.");
    } finally {
      setBusy(false);
    }
  };

  const fits = (option: Span) => option.cols <= maxSpan.cols && option.rows <= maxSpan.rows;

  return (
    <div
      className="picker-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="picker" role="dialog" aria-modal="true" aria-label="Fill this pocket">
        <div className="picker-head">
          <div className="picker-title">
            <small>Pocket</small>
            <h2>
              {mode === "card"
                ? "Choose a card"
                : mode === "tile"
                  ? "Make a tile"
                  : "Add a picture"}
            </h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </div>

        <div className="seg picker-tabs" role="group" aria-label="What goes in this pocket">
          <button
            type="button"
            className={`seg-btn${mode === "card" ? " active" : ""}`}
            onClick={() => setMode("card")}
          >
            Card
          </button>
          <button
            type="button"
            className={`seg-btn${mode === "tile" ? " active" : ""}`}
            onClick={() => setMode("tile")}
          >
            Sticker
          </button>
          <button
            type="button"
            className={`seg-btn${mode === "art" ? " active" : ""}`}
            onClick={() => setMode("art")}
          >
            Picture
          </button>
        </div>

        <div className="picker-body">
          {mode === "card" && (
            <>
              <div className="search picker-search">
                <span className="search-icon" aria-hidden="true">
                  ⌕
                </span>
                <input
                  ref={searchRef}
                  aria-label="Search the card catalog"
                  placeholder="Card name or number — pikachu, 6/25"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
              </div>

              {!catalog && <p className="empty">The card catalog is still loading.</p>}
              {catalog && !term && (
                <p className="empty">
                  Start typing to search {catalog.cards.length.toLocaleString()} cards — Pokémon and
                  trainers.
                </p>
              )}
              {catalog && term.length > 0 && results.length === 0 && (
                <p className="empty">No cards match that.</p>
              )}

              <div className="picker-results">
                {results.map((card) => {
                  const price = priceLabel(card.productId, card.name, prices, namePrices);
                  return (
                    <button
                      key={card.productId}
                      type="button"
                      className="picker-card"
                      onClick={() => choose(card)}
                    >
                      <img
                        src={cardThumb(card.productId)}
                        alt=""
                        loading="lazy"
                        draggable={false}
                      />
                      <strong>{card.name}</strong>
                      <span className="picker-meta">
                        <small>
                          {catalog?.sets[card.setIndex]?.abbr || "Set"} · {card.number}
                        </small>
                        {price && (
                          <em
                            className={`picker-price${price.estimate ? " est" : ""}`}
                            title={
                              price.estimate
                                ? "This printing has no market listing — showing another printing of the same card"
                                : undefined
                            }
                          >
                            {price.text}
                          </em>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {mode === "tile" && (
            <div className="tile-form">
              <label className="tile-field">
                <span>Text</span>
                <input
                  value={text}
                  maxLength={60}
                  onChange={(event) => setText(event.target.value)}
                  placeholder="Placeholder for now ~"
                />
              </label>

              <div className="tile-tints" role="group" aria-label="Tile colour">
                {TINTS.map((key) => (
                  <button
                    key={key}
                    type="button"
                    className={`tint-dot tint-${key}${tint === key ? " active" : ""}`}
                    onClick={() => setTint(key)}
                    aria-label={key}
                    aria-pressed={tint === key}
                  />
                ))}
              </div>

              <div className={`tile-preview tint-${tint}`}>{text.trim() || "Your tile"}</div>

              <button
                type="button"
                className="btn"
                onClick={() => place({ kind: "tile", text: text.trim(), tint })}
                disabled={!text.trim()}
              >
                Place tile
              </button>
            </div>
          )}

          {mode === "art" && (
            <div className="art-form">
              <div className="art-pick">
                <button
                  type="button"
                  className="btn"
                  onClick={() => fileRef.current?.click()}
                  disabled={busy}
                >
                  {busy ? "Preparing…" : src ? "Choose another picture" : "Choose picture"}
                </button>
                <span className="art-hint">JPG, PNG, WebP or GIF — it is shrunk to fit the binder.</span>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  hidden
                  onChange={pickFile}
                />
              </div>

              {src && (
                <>
                  <div className={`art-preview tint-${tint}`}>
                    <img src={src} alt="" draggable={false} />
                  </div>

                  <div className="art-field">
                    <span>Pockets to cover</span>
                    <div className="span-row" role="group" aria-label="Pockets to cover">
                      {SPANS.map((option) => {
                        const allowed = fits(option);
                        const size = `${option.cols} × ${option.rows}`;
                        const active = span.cols === option.cols && span.rows === option.rows;
                        return (
                          <button
                            key={size}
                            type="button"
                            className={`span-btn${active ? " active" : ""}`}
                            onClick={() => setSpan(option)}
                            disabled={!allowed}
                            aria-pressed={active}
                            title={
                              allowed
                                ? `Cover ${option.cols} across and ${option.rows} down`
                                : "Not enough pockets that way"
                            }
                          >
                            {size}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <label className="tile-field">
                    <span>Caption (optional)</span>
                    <input
                      value={text}
                      maxLength={60}
                      onChange={(event) => setText(event.target.value)}
                      placeholder="N's Zorua & Zoroark page"
                    />
                  </label>

                  <div className="tile-tints" role="group" aria-label="Backdrop colour">
                    {TINTS.map((key) => (
                      <button
                        key={key}
                        type="button"
                        className={`tint-dot tint-${key}${tint === key ? " active" : ""}`}
                        onClick={() => setTint(key)}
                        aria-label={key}
                        aria-pressed={tint === key}
                      />
                    ))}
                  </div>

                  <button
                    type="button"
                    className="btn"
                    onClick={() => place({ kind: "art", src, text: text.trim(), tint, span })}
                  >
                    Place picture
                  </button>
                </>
              )}
            </div>
          )}

          {error && <p className="picker-error" role="alert">{error}</p>}
        </div>

        {slot && (
          <div className="picker-foot">
            <button type="button" className="btn ghost" onClick={() => place(null)}>
              Clear pocket
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
