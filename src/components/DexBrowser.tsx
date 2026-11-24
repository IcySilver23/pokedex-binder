import { useMemo, useState } from "react";
import { cardThumb } from "../lib/catalog";
import type { OwnedCard } from "../lib/collection";
import {
  ALL_TYPES,
  DEX,
  GENERATIONS,
  TYPE_COLORS,
  artUrl,
  generationOf,
  pad,
  spotOf,
  type Pokemon,
  type TypeName,
} from "../lib/dex";

interface Props {
  cards: Map<number, OwnedCard>;
  onOpen: (id: number) => void;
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
export function DexBrowser({ cards, onOpen, onAdd, onShopping }: Props) {
  const [query, setQuery] = useState("");
  const [gen, setGen] = useState(0);
  const [type, setType] = useState<TypeName | "">("");
  const [status, setStatus] = useState<Status>("all");

  const results = useMemo(() => {
    const term = query.trim().toLowerCase();
    const asNumber = /^#?\d{1,4}$/.test(term) ? Number(term.replace("#", "")) : NaN;

    return DEX.filter((entry) => {
      if (gen && entry.gen !== gen) return false;
      if (type && !entry.types.includes(type)) return false;
      if (status === "owned" && !cards.has(entry.id)) return false;
      if (status === "missing" && cards.has(entry.id)) return false;
      if (!term) return true;
      if (!Number.isNaN(asNumber) && entry.id === asNumber) return true;
      return entry.name.toLowerCase().includes(term);
    });
  }, [query, gen, type, status, cards]);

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
            <b>{DEX.length - cards.size}</b>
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
            key={entry.id}
            entry={entry}
            card={cards.get(entry.id)}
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
  entry: Pokemon;
  card: OwnedCard | undefined;
  onOpen: (id: number) => void;
  onAdd: (dexId: number) => void;
}

function MiniCard({ entry, card, onOpen, onAdd }: MiniProps) {
  const spot = spotOf(entry.id);
  const tint = TYPE_COLORS[entry.types[0] ?? "normal"];

  return (
    <article className={`mini${card ? " is-owned" : ""}`}>
      <button
        type="button"
        className="mini-open"
        onClick={() => onOpen(entry.id)}
        aria-label={`${entry.name}, #${pad(entry.id)}, page ${spot.page}`}
      >
        <span
          className="mini-art"
          style={card ? undefined : { background: `linear-gradient(165deg, ${tint}30, ${tint}08)` }}
        >
          <img
            src={card ? cardThumb(card.productId) : artUrl(entry.id)}
            alt=""
            loading="lazy"
            draggable={false}
          />
        </span>
        <span className="mini-meta">
          <span className="mini-num">#{pad(entry.id)}</span>
          <span className="mini-name">{entry.name}</span>
          <span className="mini-loc">
            {card ? `${card.setAbbr || "Set"} · ${card.number}` : `p.${spot.page} · ${generationOf(entry.id).label}`}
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
          onClick={() => onAdd(entry.id)}
          aria-label={`Add a card for ${entry.name}`}
          title={`Add a card for ${entry.name}`}
        >
          +
        </button>
      )}
    </article>
  );
}
