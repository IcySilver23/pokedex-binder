import { useEffect, useMemo, useRef, useState } from "react";
import {
  cardUrl,
  normalizeNumber,
  type Catalog,
  searchCardsByName,
  type CatalogCard,
} from "../lib/catalog";
import type { OwnedCard } from "../lib/collection";
import { formCategory, formTitle } from "../lib/forms";
import type { BinderSettings } from "../lib/settings";
import {
  defaultVariant,
  formatPrice,
  priceLabel,
  variantsOf,
  type PriceLabel,
  type PriceMap,
} from "../lib/prices";
import { buildLayout, entryKey, pad, pokemon, type DexLayout, type FormRef } from "../lib/dex";

interface Props {
  catalog: Catalog;
  /** Every pocket as it stands, so the dialog can say where a card lands. */
  layout: DexLayout;
  /** Forms already given their own pocket. */
  forms: readonly FormRef[];
  /** Binder-wide choices, which decide where a form card lands by default. */
  settings: BinderSettings;
  /** What is already in the binder, so owned printings can be flagged. */
  cards: Map<string, OwnedCard>;
  prices: PriceMap;
  /** Cheapest value per card name, for printings with no listing of their own. */
  namePrices: Map<string, number>;
  /** When set, browse every printing of this species instead of by number. */
  species: number | null;
  onClose: () => void;
  /**
   * `variant` is the printing picked in the footer, when the card has several;
   * `ownPocket` asks for a form to be given a pocket of its own.
   */
  onConfirm: (card: CatalogCard, variant?: string, ownPocket?: boolean) => void;
}

const MAX_RESULTS = 80;
const MAX_SUGGESTIONS = 8;

/** Type a printed number like "6/25", pick the printing, confirm. */
export function AddCardModal({
  catalog,
  layout,
  forms,
  settings,
  cards,
  prices,
  namePrices,
  species,
  onClose,
  onConfirm,
}: Props) {
  const [raw, setRaw] = useState("");
  const [setId, setSetId] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  /** Printing chosen in the footer; null means "the card's default printing". */
  const [variant, setVariant] = useState<string | null>(null);
  /**
   * Ask for this form to be given a pocket of its own. Only offered while the
   * family's switch is off — once the family has slots, the card simply goes to
   * its own pocket and there is nothing to decide.
   */
  const [ownPocket, setOwnPocket] = useState<boolean | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const key = normalizeNumber(raw);
  const digitsOnly = /^\d+$/.test(key);
  const numerator = key.split("/")[0];
  // "6/2" is still being typed; "6/26" is long enough to read as a real total.
  const partialTotal = !digitsOnly && (key.split("/")[1] ?? "").length === 1;
  const speciesEntry = species ? pokemon(species) : undefined;

  // Typing a name is as valid as typing a number: "reshiram" has to find the
  // card, not just "RC22/RC25". Trainers are excluded — they have no dex pocket.
  const nameTerm = raw.trim();
  const nameQuery = !/\d/.test(nameTerm) && nameTerm.replace(/[^a-z]/gi, "").length >= 2;

  const sets = useMemo(
    () => [...catalog.sets].sort((a, b) => b.released.localeCompare(a.released)),
    [catalog],
  );

  /** Printings already sitting in the binder. */
  const ownedIds = useMemo(
    () => new Set([...cards.values()].map((owned) => owned.productId)),
    [cards],
  );

  /** Printings whose number is exactly what was typed. */
  const exact = useMemo(() => {
    const inSet = (card: CatalogCard) =>
      !setId || catalog.sets[card.setIndex]?.id === setId;

    if (species) {
      return (catalog.byDex.get(species) ?? [])
        .filter(
          (card) =>
            inSet(card) &&
            (nameQuery
              ? card.name.toLowerCase().includes(nameTerm.toLowerCase())
              : !key || card.number.startsWith(key)),
        )
        .slice(0, MAX_RESULTS);
    }
    if (!key) return [];
    return (catalog.byNumber.get(key) ?? []).filter(inSet).slice(0, MAX_RESULTS);
  }, [catalog, species, key, setId, nameQuery, nameTerm]);

  /** Printings found by name, in this set filter, newest usable match first. */
  const byName = useMemo(() => {
    if (!nameQuery || species) return [];
    const pool = catalog.cards.filter(
      (card) => card.dexId > 0 && (!setId || catalog.sets[card.setIndex]?.id === setId),
    );
    return searchCardsByName(pool, nameTerm, MAX_RESULTS);
  }, [catalog, nameQuery, nameTerm, setId, species]);

  /**
   * Cards the number is probably a near miss for: same numerator across sets,
   * closest printed total first, newest set breaking ties.
   */
  const suggested = useMemo(() => {
    if (!key || !numerator) return [];
    if (exact.length >= MAX_SUGGESTIONS) return [];

    const typedTotal = Number(key.split("/")[1]);
    const hasTotal = key.includes("/") && Number.isFinite(typedTotal);
    const inSet = (card: CatalogCard) =>
      !setId || catalog.sets[card.setIndex]?.id === setId;
    const taken = new Set(exact.map((card) => card.productId));
    const scored: { card: CatalogCard; prefix: number; distance: number; released: string }[] =
      [];

    for (const number of catalog.byNumerator.get(numerator) ?? []) {
      if (number === key) continue;
      const total = Number(number.split("/")[1]);
      const card = (catalog.byNumber.get(number) ?? []).find(
        (option) =>
          inSet(option) && (!species || option.dexId === species) && !taken.has(option.productId),
      );
      if (!card) continue;
      scored.push({
        card,
        // Mid-typing (6 -> 6/2), numbers that continue what was typed beat
        // merely-near ones; once the total looks complete, closeness wins.
        prefix: partialTotal && number.startsWith(key) ? 0 : 1,
        distance: !hasTotal
          ? 0
          : Number.isFinite(total)
            ? Math.abs(total - typedTotal)
            : Number.POSITIVE_INFINITY,
        released: catalog.sets[card.setIndex]?.released ?? "",
      });
    }

    scored.sort(
      (a, b) =>
        a.prefix - b.prefix ||
        a.distance - b.distance ||
        b.released.localeCompare(a.released),
    );
    return scored.slice(0, MAX_SUGGESTIONS).map((entry) => entry.card);
  }, [catalog, key, numerator, partialTotal, setId, species, exact]);

  // Auto-pick a real match, but never a suggestion — and never on a bare number
  // like "6", which is as likely to be the start of "6/25" as a card numbered 6.
  useEffect(() => {
    if (nameQuery) {
      setPicked(byName[0]?.productId ?? null);
      return;
    }
    const complete = key.includes("/") || !digitsOnly;
    setPicked(complete ? (exact[0]?.productId ?? null) : null);
  }, [exact, key, digitsOnly, nameQuery, byName]);

  const selected =
    [...exact, ...byName, ...suggested].find((card) => card.productId === picked) ?? null;
  const category = selected?.form ? formCategory(selected.form) : "other";
  /** The family switch already decided this: the pocket is there to use. */
  const familyOn = !selected?.form
    ? false
    : category === "regional"
      ? settings.regionalForms
      : category === "mega"
        ? settings.megaForms
        : settings.otherForms;
  const wantsOwnPocket = familyOn || (ownPocket ?? false);
  const targetKey = selected
    ? entryKey(selected.dexId, wantsOwnPocket ? selected.form : undefined)
    : null;
  // A form that has no pocket yet still needs a real answer: lay the binder out
  // with it included so the dialog can name the page and pocket it would take.
  const spotLayout = useMemo(() => {
    if (!selected?.form || !wantsOwnPocket) return layout;
    if (layout.byKey.has(entryKey(selected.dexId, selected.form))) return layout;
    return buildLayout([...forms, { dexId: selected.dexId, form: selected.form }]);
  }, [layout, forms, selected, wantsOwnPocket]);
  const spot = targetKey ? spotLayout.spotOf(targetKey) : null;
  const selectedSet = selected ? catalog.sets[selected.setIndex] : undefined;
  const target = targetKey ? cards.get(targetKey) : undefined;
  /** The very same printing is already sitting in the pocket it is headed for. */
  const selectedOwned = Boolean(selected && target && target.productId === selected.productId);
  /** The printings TCGplayer lists for the picked card, with their prices. */
  const selectedVariants = selected ? variantsOf(selected.productId, prices) : [];
  // A choice only holds while the pick has that printing; a new pick falls back
  // to its own default rather than carrying a printing it may not have.
  const activeVariant =
    variant && selectedVariants.some((option) => option.key === variant)
      ? variant
      : selected
        ? defaultVariant(selected.productId, prices)
        : undefined;

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      } else if (event.key === "Enter" && selected && !selectedOwned) {
        event.preventDefault();
        onConfirm(selected, activeVariant, wantsOwnPocket);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, onConfirm, selected, selectedOwned, activeVariant, wantsOwnPocket]);

  const ownedCount = exact.filter((card) => ownedIds.has(card.productId)).length;

  const groupLabel =
    digitsOnly || partialTotal
      ? `Numbers starting with ${key}`
      : exact.length > 0
        ? `Other cards numbered ${numerator}`
        : `Nearest numbers to ${key}`;

  return (
    <div
      className="sheet-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="addcard" role="dialog" aria-modal="true" aria-label="Add a card">
        <div className="addcard-top">
          <div>
            <span className="eyebrow">Add a card</span>
            <h2>
              {speciesEntry
                ? `Every printing of ${speciesEntry.name}`
                : "Type the number or name on the card"}
            </h2>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            ×
          </button>
        </div>

        <div className="addcard-controls">
          <label className="field">
            <span>Card number</span>
            <input
              ref={inputRef}
              value={raw}
              onChange={(event) => setRaw(event.target.value)}
              placeholder={species ? "Filter, e.g. 4/102 or full art" : "e.g. 6/25 or Reshiram"}
              autoComplete="off"
              spellCheck={false}
              inputMode="text"
            />
          </label>
          <label className="field">
            <span>Set</span>
            <select value={setId} onChange={(event) => setSetId(Number(event.target.value))}>
              <option value={0}>Any set</option>
              {sets.map((set) => (
                <option key={set.id} value={set.id}>
                  {set.name}
                  {set.abbr ? ` · ${set.abbr}` : ""}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className="addcard-status">
          {nameQuery ? (
            <span>
              <strong>{byName.length}</strong>
              {byName.length === MAX_RESULTS ? "+" : ""} printing
              {byName.length === 1 ? "" : "s"} named “{nameTerm}”
            </span>
          ) : exact.length > 0 ? (
            <span>
              <strong>{exact.length}</strong>
              {exact.length === MAX_RESULTS ? "+" : ""} matching
              {exact.length === 1 ? " printing" : " printings"}
              {ownedCount > 0 && (
                <>
                  {" · "}
                  <b>{ownedCount}</b> already in your binder
                </>
              )}
            </span>
          ) : suggested.length > 0 ? (
            <span>
              {digitsOnly ? (
                <>
                  Cards numbered <b>{key}</b> — add the set size to narrow it down.
                </>
              ) : (
                <>
                  No card numbered <b>{key}</b> — nearest matches below.
                </>
              )}
            </span>
          ) : digitsOnly && !species ? (
            <span>
              Add the set size too — “{key}” alone matches hundreds of cards. Try {key}/25.
            </span>
          ) : key && !species ? (
            <span>No card numbered “{key}” in the catalog.</span>
          ) : species ? (
            <span>No printings match that filter.</span>
          ) : (
            <span>
              Type the number at the bottom of the card, like <b>6/25</b> or a promo code like{" "}
              <b>SM04</b> — or just the card's name, like <b>Reshiram</b>.
            </span>
          )}
        </div>

        <div className="addcard-results">
          {byName.map((card) => (
            <ResultRow
              key={card.productId}
              card={card}
              catalog={catalog}
              layout={layout}
              species={species}
              owned={ownedIds.has(card.productId)}
              price={priceLabel(card.productId, card.name, prices, namePrices)}
              picked={card.productId === picked}
              onPick={() => setPicked(card.productId)}
              onConfirm={() => onConfirm(card)}
            />
          ))}

          {exact.map((card) => (
            <ResultRow
              key={card.productId}
              card={card}
              catalog={catalog}
              layout={layout}
              species={species}
              owned={ownedIds.has(card.productId)}
              price={priceLabel(card.productId, card.name, prices, namePrices)}
              picked={card.productId === picked}
              onPick={() => setPicked(card.productId)}
              onConfirm={() => onConfirm(card)}
            />
          ))}

          {suggested.length > 0 && (
            <div className="result-group">{groupLabel}</div>
          )}

          {suggested.map((card) => (
            <ResultRow
              key={card.productId}
              card={card}
              catalog={catalog}
              layout={layout}
              species={species}
              owned={ownedIds.has(card.productId)}
              price={priceLabel(card.productId, card.name, prices, namePrices)}
              picked={card.productId === picked}
              onPick={() => setPicked(card.productId)}
              onConfirm={() => onConfirm(card)}
            />
          ))}
        </div>

        <div className="addcard-foot">
          {selected && spot ? (
            <>
              <div className="addcard-target">
                <span className="addcard-target-name">
                  {selected.name} <em>#{selected.number}</em>
                </span>
                <span className="addcard-target-spot">
                  {selectedOwned
                    ? `Already in your binder — page ${spot.page} · row ${spot.row}, column ${spot.col}`
                    : `${selectedSet?.name} → Page ${spot.page} · Row ${spot.row}, Column ${spot.col}`}
                </span>
                {selected.form && !selectedOwned && !familyOn && (
                  <button
                    type="button"
                    className={`own-pocket${wantsOwnPocket ? " on" : ""}`}
                    aria-pressed={wantsOwnPocket}
                    onClick={() => setOwnPocket(!wantsOwnPocket)}
                    title={`${formTitle(selected.formLabel, pokemon(selected.dexId)?.name ?? "")} as its own pocket, instead of ${pokemon(selected.dexId)?.name ?? ""}'s`}
                  >
                    <span className="own-pocket-box" aria-hidden="true">
                      {wantsOwnPocket ? "✓" : ""}
                    </span>
                    Its own pocket — {formTitle(selected.formLabel, pokemon(selected.dexId)?.name ?? selected.name)}
                  </button>
                )}
                {!selectedOwned && selectedVariants.length > 1 && (
                  <div className="variant-chips addcard-chips">
                    {selectedVariants.map((option) => (
                      <button
                        key={option.key}
                        type="button"
                        className={`variant-chip${option.key === activeVariant ? " on" : ""}`}
                        aria-pressed={option.key === activeVariant}
                        onClick={() => setVariant(option.key)}
                      >
                        {option.label}
                        <b>{formatPrice(option.value)}</b>
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {selectedOwned ? (
                <button type="button" className="btn" disabled>
                  ✓ Already in binder
                </button>
              ) : (
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => onConfirm(selected, activeVariant, wantsOwnPocket)}
                >
                  Add to pocket {spot.pocket}
                </button>
              )}
            </>
          ) : (
            <span className="addcard-hint">
              {species
                ? `Pick a printing to place in ${speciesEntry?.name}'s pocket (#${pad(species ?? 0)}).`
                : "Pick one of these cards to see where it goes."}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

interface RowProps {
  card: CatalogCard;
  catalog: Catalog;
  layout: DexLayout;
  species: number | null;
  owned: boolean;
  price: PriceLabel | null;
  picked: boolean;
  onPick: () => void;
  onConfirm: () => void;
}

function ResultRow({
  card,
  catalog,
  layout,
  species,
  owned,
  price,
  picked,
  onPick,
  onConfirm,
}: RowProps) {
  // A printing lands in its own form pocket when that pocket already exists.
  const cardForm = card.form && layout.byKey.has(entryKey(card.dexId, card.form)) ? card.form : undefined;
  const cardSpot = layout.spotOf(entryKey(card.dexId, cardForm));
  const set = catalog.sets[card.setIndex];
  const entry = pokemon(card.dexId);

  return (
    <div className={`result${picked ? " picked" : ""}${owned ? " owned" : ""}`}>
      <button
        type="button"
        className="result-pick"
        onClick={onPick}
        onDoubleClick={owned ? undefined : onConfirm}
      >
        <img
          src={`https://tcgplayer-cdn.tcgplayer.com/product/${card.productId}_200w.jpg`}
          alt=""
          loading="lazy"
          onError={(event) => {
            event.currentTarget.style.visibility = "hidden";
          }}
        />
        <span className="result-body">
          <span className="result-line">
            <span className="result-name">
              {card.name}
              {!species && entry && entry.name !== card.name ? <em> · {entry.name}</em> : null}
            </span>
            {owned && <span className="result-flag">In binder</span>}
          </span>
          <span className="result-set">
            {set?.name} · {card.number}
            {card.rarity ? ` · ${card.rarity}` : ""}
          </span>
          <span className="result-spot">
            Page {cardSpot.page} · pocket {cardSpot.pocket}
          </span>
        </span>
      </button>
      {price && (
        <span
          className={`result-price${price.estimate ? " est" : ""}`}
          title={
            price.estimate
              ? "This printing has no market listing — the value of another printing of the same card"
              : undefined
          }
        >
          {price.text}
        </span>
      )}
      <a
        className="result-buy"
        href={cardUrl(card.productId)}
        target="_blank"
        rel="noreferrer noopener"
        title={`Buy ${card.name} on TCGplayer`}
      >
        Buy ↗
      </a>
    </div>
  );
}
