import { useMemo, useState } from "react";
import { cardThumb } from "../lib/catalog";
import type { OwnedCard } from "../lib/collection";
import {
  ALL_TYPES,
  GENERATIONS,
  TYPE_COLORS,
  artUrl,
  generationOf,
  pad,
  type DexEntry,
  type DexLayout,
  type TypeName,
} from "../lib/dex";

interface Props {
  /** Every pocket: the species, plus any form given its own. */
  entries: DexEntry[];
  layout: DexLayout;
  cards: Map<string, OwnedCard>;
  onOpen: (key: string) => void;
  onAdd: (dexId: number) => void;
  onShopping: () => void;
}

type Status = "all" | "owned" | "missing";

const STATUS_OPTIONS: { key: Status; label: string }[] = [
  { key: "all", label: "All" },
  { key: "owned", label: "Have" },
  { key: "missing", label: "Need" },
];

/** Search the dex and open a printing for any Pokémon. */
export function DexBrowser({ entries, layout, cards, onOpen, onAdd, onShopping }: Props) {
  const [query, setQuery] = useState("");
  const [gen, setGen] = useState(0);
  const [type, setType] = useState<TypeName | "">("");
  const [status, setStatus] = useState<Status>("all");

  const results = useMemo(() => {
    const term = query.trim().toLowerCase();
    const asNumber = /^#?\d{1,4}$/.test(term) ? Number(term.replace("#", "")) : NaN;

    return entries.filter((entry) => {
      if (gen && entry.gen !== gen) return false;
      if (type && !entry.types.includes(type)) return false;
      if (status === "owned" && !cards.has(entry.key)) return false;
      if (status === "missing" && cards.has(entry.key)) return false;
      if (!term) return true;
      if (!Number.isNaN(asNumber) && entry.dexId === asNumber) return true;
      return entry.name.toLowerCase().includes(term);
    });
  }, [entries, query, gen, type, status, cards]);

  return (
    <main className="view dex">
      <div className="dexbar">
        <div className="dexbar-in">
          <div className="search">
            <span className="search-icon" aria-hidden="true">
              ⌕
            </span>
            <input
              aria-label="Search Pokémon"
              placeholder="Search a name or number — pikachu, 025, #151"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            {query && (
              <button
                type="button"
                className="search-clear"
                onClick={() => setQuery("")}
                aria-label="Clear search"
              >
                ×
              </button>
            )}
          </div>

          <select
            className="sel"
            aria-label="Generation"
            value={gen}
            onChange={(event) => setGen(Number(event.target.value))}
          >
            <option value={0}>All generations</option>
            {GENERATIONS.map((generation) => (
              <option key={generation.num} value={generation.num}>
                {generation.label} · {generation.region}
              </option>
            ))}
          </select>

          <select
            className="sel"
            aria-label="Type"
            value={type}
            onChange={(event) => setType(event.target.value as TypeName | "")}
          >
            <option value="">All types</option>
            {ALL_TYPES.map((name) => (
              <option key={name} value={name}>
                {name[0].toUpperCase() + name.slice(1)}
              </option>
            ))}
          </select>

          <div className="seg" role="group" aria-label="Collection filter">
            {STATUS_OPTIONS.map((option) => (
              <button
                key={option.key}
                type="button"
                className={`seg-btn${status === option.key ? " active" : ""}`}
                onClick={() => setStatus(option.key)}
              >
                {option.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            className="shop-open"
            onClick={onShopping}
            title="Every empty pocket, with its cheapest printing and a copyable list"
          >
            Shopping list
            <b>{entries.length - cards.size}</b>
          </button>
        </div>
      </div>

      <div className="dexcount">
        <strong>{results.length}</strong>
        <span>cards</span>
        <span className="dexcount-hint">
          Tap a card to see its pocket · use + to add a printing
        </span>
      </div>

      <div className="grid">
        {results.map((entry) => (
          <MiniCard
            key={entry.key}
            entry={entry}
            layout={layout}
            card={cards.get(entry.key)}
            onOpen={onOpen}
            onAdd={onAdd}
          />
        ))}
      </div>

      {results.length === 0 && <p className="empty">No cards match that search.</p>}
    </main>
  );
}

interface MiniProps {
  entry: DexEntry;
  layout: DexLayout;
  card: OwnedCard | undefined;
  onOpen: (key: string) => void;
  onAdd: (dexId: number) => void;
}

function MiniCard({ entry, layout, card, onOpen, onAdd }: MiniProps) {
  const spot = layout.spotOf(entry.key);
  const tint = TYPE_COLORS[entry.types[0] ?? "normal"];

  return (
    <article className={`mini${card ? " is-owned" : ""}`}>
      <button
        type="button"
        className="mini-open"
        onClick={() => onOpen(entry.key)}
        aria-label={`${entry.name}, #${pad(entry.dexId)}, page ${spot.page}`}
      >
        <span
          className="mini-art"
          style={card ? undefined : { background: `linear-gradient(165deg, ${tint}30, ${tint}08)` }}
        >
          <img
            src={card ? cardThumb(card.productId) : artUrl(entry.dexId)}
            alt=""
            loading="lazy"
            draggable={false}
          />
        </span>
        <span className="mini-meta">
          <span className="mini-num">#{pad(entry.dexId)}</span>
          <span className="mini-name">
            {entry.name}
            {entry.formLabel && <em className="mini-form">{entry.formLabel}</em>}
          </span>
          <span className="mini-loc">
            {card
              ? `${card.setAbbr || "Set"} · ${card.number}`
              : `p.${spot.page} · ${generationOf(entry.dexId).label}`}
          </span>
        </span>
      </button>
      {card ? (
        <span className="mini-own" aria-hidden="true">
          ✓
        </span>
      ) : (
        <button
          type="button"
          className="mini-add"
          onClick={() => onAdd(entry.dexId)}
          aria-label={`Add a card for ${entry.name}`}
          title={`Add a card for ${entry.name}`}
        >
          +
        </button>
      )}
    </article>
  );
}
