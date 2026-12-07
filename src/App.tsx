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
import { SaveFilePrompt } from "./components/SaveFilePrompt";
import { SettingsMenu } from "./components/SettingsMenu";
import { ShoppingView } from "./components/ShoppingView";
import { binderPayload, useDiskBackup } from "./lib/backup";
import { markSavePromptAnswered, savePromptAnswered, useFileBackup } from "./lib/fileBackup";
import { cardThumb, loadCatalog, type Catalog, type CatalogCard } from "./lib/catalog";
import {
  buildNamePrices,
  defaultVariant,
  formatPrice,
  loadPrices,
  priceOf,
  type PriceMap,
} from "./lib/prices";
import { keyOfCard, useCollection, type OwnedCard } from "./lib/collection";
import { useCustomBinders } from "./lib/custom";
import { buildLayout, entryKey, GENERATIONS, type FormRef } from "./lib/dex";
import { formCategory, type FormCategory } from "./lib/forms";
import { useSafety } from "./lib/safety";
import { useBinderSettings, type BinderSettings } from "./lib/settings";

type View = "binder" | "dex" | "shop" | "custom";

/**
 * Longest a fly-in may stay unresolved before the binder settles it by hand.
 * Comfortably longer than a page turn plus the card's 1.3s slide into the
 * sleeve, so the guard never cuts the animation short.
 */
const FLIGHT_GUARD_MS = 2600;

/**
 * A moved card flies in faster than a newly added one: it is the same arc, but
 * the moves are shown one after another, so each one only needs to register.
 */
const MOVE_FLY_MS = 420;

/** Which family each switch in Binder settings controls. */
const FAMILY_OF: Record<keyof BinderSettings, FormCategory> = {
  regionalForms: "regional",
  megaForms: "mega",
  otherForms: "other",
};

const FAMILY_LABEL: Record<keyof BinderSettings, string> = {
  regionalForms: "Regional forms",
  megaForms: "Mega evolutions",
  otherForms: "Other forms",
};

/** How long a just-done removal or switch-off can be taken back. */
const UNDO_MS = 9000;

/**
 * What the undo bar can take back — the one change it was made for, spelled out
 * so undoing it cannot reach anything the user did afterwards.
 */
type UndoAction =
  | { id: number; label: string; kind: "card"; key: string; card: OwnedCard }
  | {
      id: number;
      label: string;
      kind: "family";
      setting: keyof BinderSettings;
      moved: { formKey: string; speciesKey: string; card: OwnedCard }[];
    };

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

/** The page you were last reading, so a reload does not dump you on page 1. */
const PAGE_KEY = "pokedex-binder/last-page";

function loadLastPage(): number {
  try {
    const stored = Number(localStorage.getItem(PAGE_KEY));
    return Number.isFinite(stored) && stored > 0 ? Math.round(stored) : 1;
  } catch {
    return 1;
  }
}

export default function App() {
  const {
    settings,
    updatedAt: settingsUpdatedAt,
    set: setSetting,
    replace: replaceSettings,
  } = useBinderSettings();
  const { cards, count, add, remove, update, updatedAt, replaceAll } = useCollection();
  const custom = useCustomBinders();
  // One stamp covers every store, so the file is always written as a whole and
  // a switch flipped in the browser is newer than whatever the file holds.
  const changedAt = Math.max(updatedAt, custom.updatedAt, settingsUpdatedAt);
  const backup = useDiskBackup({
    cards,
    custom: custom.binders,
    settings,
    updatedAt: changedAt,
    restoreCards: replaceAll,
    restoreCustom: custom.replaceAll,
    restoreSettings: replaceSettings,
  });

  // The same JSON an export writes, rewritten to a file the user picked as the
  // binder changes — the browser copy alone is one "clear data" from gone.
  const snapshotText = useMemo(
    () => binderPayload(cards, custom.binders, settings),
    [cards, custom.binders, settings],
  );
  const fileSave = useFileBackup(snapshotText);

  // What keeps the binder if the browser loses its data: a request to keep the
  // storage, and a copy in Downloads a day — one the file above supersedes.
  const safety = useSafety({
    text: snapshotText,
    stamp: changedAt,
    count,
    paused: fileSave.attached && fileSave.status !== "error",
  });

  /** The one-time offer of a file, made once the first cards are in. */
  const [askFile, setAskFile] = useState(false);
  const askedFile = useRef(false);
  const canAskFile = useRef(false);
  canAskFile.current = fileSave.supported && !fileSave.attached;
  const chooseFile = useRef(fileSave.choose);
  chooseFile.current = fileSave.choose;

  /** One step back after a removal or a family switched off. */
  const [undo, setUndo] = useState<UndoAction | null>(null);

  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [prices, setPrices] = useState<PriceMap>(() => new Map());

  const [view, setView] = useState<View>("binder");
  const [page, setPage] = useState(loadLastPage);
  // The leaf in the air, if any, and the spreads on either side of it.
  const [flip, setFlip] = useState<Flip | null>(null);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [highlight, setHighlight] = useState<string | null>(null);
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
    /** True when the form asked for a pocket of its own. */
    ownPocket?: boolean;
  } | null>(null);
  const [landing, setLanding] = useState<string | null>(null);
  const [toast, setToast] = useState<{ key: string; side: "top" | "bottom" } | null>(null);
  const flightToken = useRef(0);
  const flipToken = useRef(0);
  // Bumped when a confirm swaps the view, so the scroll reset happens after
  // React has committed the new (much shorter) document, not before it.
  const [scrollReset, setScrollReset] = useState(0);
  const pageRef = useRef(page);

  /**
   * The forms that have been given a pocket of their own. A form pocket exists
   * exactly while a copy of that form sits in it, so the binder never carries
   * an empty pocket nobody asked for.
   */
  /**
   * The forms the catalog knows about, split by family, so the settings can talk
   * about how many slots each one is worth and the layout can add them.
   */
  const formCatalog = useMemo(() => {
    const out: Record<FormCategory, FormRef[]> = { regional: [], mega: [], other: [] };
    if (!catalog) return out;
    for (const key of catalog.byEntry.keys()) {
      const at = key.indexOf(":");
      if (at < 0) continue;
      const ref: FormRef = { dexId: Number(key.slice(0, at)), form: key.slice(at + 1) };
      out[formCategory(ref.form)].push(ref);
    }
    return out;
  }, [catalog]);

  const forms = useMemo<FormRef[]>(() => {
    const seen = new Map<string, FormRef>();
    // A slot the user asked for through the settings…
    if (settings.regionalForms) {
      for (const ref of formCatalog.regional) seen.set(entryKey(ref.dexId, ref.form), ref);
    }
    if (settings.megaForms) {
      for (const ref of formCatalog.mega) seen.set(entryKey(ref.dexId, ref.form), ref);
    }
    if (settings.otherForms) {
      for (const ref of formCatalog.other) seen.set(entryKey(ref.dexId, ref.form), ref);
    }
    // …plus any form that already holds a card, whatever the settings say now.
    for (const card of cards.values()) {
      if (!card.form) continue;
      const key = entryKey(card.dexId, card.form);
      if (!seen.has(key)) seen.set(key, { dexId: card.dexId, form: card.form });
    }
    return [...seen.values()];
  }, [cards, formCatalog, settings]);

  const layout = useMemo(() => buildLayout(forms), [forms]);
  const total = layout.entries.length;

  useEffect(() => {
    loadCatalog()
      .then(setCatalog)
      .catch((error: Error) => setCatalogError(error.message));
    // Prices are a bonus: without them the binder simply shows no values.
    loadPrices()
      .then(setPrices)
      .catch(() => undefined);
  }, []);

  const jump = useCallback((target: number, limit: number) => {
    const next = Math.min(Math.max(1, target), Math.max(1, limit));
    if (next === pageRef.current) return;
    // Any jump other than the next leaf cancels a turn that is still falling.
    setFlip(null);
    pageRef.current = next;
    setPage(next);
  }, []);

  const goto = useCallback((next: number) => jump(next, layout.totalPages), [jump, layout]);

  // A form pocket can close (its card removed) and take a page with it.
  useEffect(() => {
    if (pageRef.current > layout.totalPages) jump(layout.totalPages, layout.totalPages);
  }, [layout, jump]);

  /** Pockets a form move just touched, ringed so it is clear what changed. */
  const [movedKeys, setMovedKeys] = useState<Set<string> | null>(null);
  const [moveNotice, setMoveNotice] = useState<{
    direction: "in" | "out";
    names: string[];
    kept: string[];
  } | null>(null);

  useEffect(() => {
    if (!movedKeys) return;
    const timer = window.setTimeout(() => setMovedKeys(null), 12000);
    return () => window.clearTimeout(timer);
  }, [movedKeys]);

  useEffect(() => {
    if (!moveNotice) return;
    const timer = window.setTimeout(() => setMoveNotice(null), 12000);
    return () => window.clearTimeout(timer);
  }, [moveNotice]);

  useEffect(() => {
    if (!undo) return;
    const timer = window.setTimeout(() => setUndo(null), UNDO_MS);
    return () => window.clearTimeout(timer);
  }, [undo]);

  /**
   * Cards you own whose printing carries a form, still sitting in the species
   * pocket. Switching a family on offers to move them into the new slots.
   */
  const formCandidates = useMemo(() => {
    type Candidate = { key: string; form: string; dexId: number; name: string };
    const out: Record<FormCategory, Candidate[]> = { regional: [], mega: [], other: [] };
    if (!catalog) return out;
    for (const card of cards.values()) {
      const form = catalog.byProduct.get(card.productId)?.form;
      if (!form || card.form === form) continue;
      out[formCategory(form)].push({ key: keyOfCard(card), form, dexId: card.dexId, name: card.name });
    }
    return out;
  }, [cards, catalog]);

  /** Cards a move still has to fly in, in dex order. */
  const moveQueue = useRef<OwnedCard[]>([]);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;

  /** Timer that walks a move's queue, so the cards play back to back. */
  const moveTimer = useRef<number | null>(null);

  /** Fly one card into its pocket, turning to the page that holds it. */
  const flyCard = useCallback(
    (card: OwnedCard, ms = MOVE_FLY_MS) => {
      const key = keyOfCard(card);
      const { totalPages } = layoutRef.current;
      setView("binder");
      jump(layoutRef.current.spotOf(key).page, totalPages);
      flightToken.current += 1;
      setFlight({ token: flightToken.current, card, ms, quiet: true });
    },
    [jump],
  );

  /**
   * Show every card of a move, one at a time, each landing in its own pocket.
   * The arcs get shorter as the list grows, so a big family is still watched
   * card by card rather than dragged out — and the queue is timed rather than
   * waiting on each animation, so a slow frame cannot stall the whole run.
   */
  const queueFlights = useCallback(
    (list: OwnedCard[]) => {
      moveQueue.current = [...list].sort((a, b) => a.dexId - b.dexId);
      if (moveTimer.current !== null) window.clearTimeout(moveTimer.current);
      const ms = Math.max(200, Math.min(MOVE_FLY_MS, Math.round(2400 / list.length)));
      const step = () => {
        const next = moveQueue.current.shift();
        if (!next) {
          moveTimer.current = null;
          return;
        }
        flyCard(next, ms);
        moveTimer.current = window.setTimeout(step, ms + 120);
      };
      step();
    },
    [flyCard],
  );

  /** Move the form cards of a family into the slots that just opened. */
  const moveFormCards = useCallback(
    (family: FormCategory) => {
      const list = formCandidates[family];
      if (!list.length) return;
      const flying: OwnedCard[] = [];
      for (const item of list) {
        const card = cards.get(item.key);
        if (!card) continue;
        update(item.key, { form: item.form });
        flying.push({ ...card, form: item.form });
      }
      if (!flying.length) return;
      setMovedKeys(new Set(list.map((item) => entryKey(item.dexId, item.form))));
      setMoveNotice({ direction: "in", names: list.map((item) => item.name), kept: [] });
      setScrollReset((token) => token + 1);
      queueFlights(flying);
    },
    [formCandidates, update, cards, queueFlights],
  );

  /**
   * Switching a family off folds its cards back into their species pockets, so
   * the next time it is switched on the offer to move them comes again. A card
   * whose species pocket already holds another card has to stay put.
   */
  const moveCardsBack = useCallback(
    (family: FormCategory) => {
      const back: { key: string; card: OwnedCard }[] = [];
      const kept: string[] = [];
      /** Exactly which cards changed pocket, so a switch-off can be undone. */
      const moved: { formKey: string; speciesKey: string; card: OwnedCard }[] = [];
      for (const card of cards.values()) {
        if (!card.form || formCategory(card.form) !== family) continue;
        const home = entryKey(card.dexId);
        const occupant = cards.get(home);
        if (occupant && occupant.productId !== card.productId) {
          kept.push(card.name);
          continue;
        }
        update(keyOfCard(card), { form: undefined });
        back.push({ key: home, card: { ...card, form: undefined } });
        moved.push({ formKey: keyOfCard(card), speciesKey: home, card });
      }
      if (!back.length) return moved;
      setMovedKeys(new Set(back.map((item) => item.key)));
      setMoveNotice({ direction: "out", names: back.map((item) => item.card.name), kept });
      setScrollReset((token) => token + 1);
      queueFlights(back.map((item) => item.card));
      return moved;
    },
    [cards, update, queueFlights],
  );

  const changeFamily = useCallback(
    (key: keyof BinderSettings, value: boolean) => {
      if (value) {
        setSetting(key, value);
        return;
      }
      // Switching a family off folds its cards into species pockets; the cards
      // that actually moved are the whole of what undo has to give back.
      const moved = moveCardsBack(FAMILY_OF[key]);
      setSetting(key, value);
      if (moved.length) {
        setUndo({
          id: Date.now(),
          kind: "family",
          setting: key,
          moved,
          label: `${FAMILY_LABEL[key]} off — ${moved.length} card${
            moved.length === 1 ? "" : "s"
          } moved back`,
        });
      }
    },
    [setSetting, moveCardsBack],
  );

  /**
   * Put back only what the undo bar is about: the removed card into the pocket
   * it came out of, or the exact cards a switch-off moved — and only while that
   * pocket still holds what the change left there. Anything done since stands.
   */
  const undoNow = useCallback(() => {
    const action = undo;
    if (!action) return;
    const next = new Map(cards);
    let changed = false;
    if (action.kind === "card") {
      if (!next.has(action.key)) {
        next.set(action.key, action.card);
        changed = true;
      }
    } else {
      for (const item of action.moved) {
        const occupant = next.get(item.speciesKey);
        if (occupant && occupant.productId !== item.card.productId) continue;
        next.delete(item.speciesKey);
        next.set(item.formKey, item.card);
        changed = true;
      }
      if (changed) setSetting(action.setting, true);
    }
    if (changed) replaceAll([...next.values()], Date.now());
    setUndo(null);
  }, [undo, cards, replaceAll, setSetting]);


  const spread = layout.spreadOf(page);
  const previousSpread = spread > 1 ? spread - 1 : null;
  const nextSpread = spread < layout.totalSpreads ? spread + 1 : null;

  /** The two halves of a spread, with a gap opposite page 1 for the cover. */
  const spreadFaces = useCallback(
    (which: number): [number | null, number | null] => {
      const pages = layout.pagesOfSpread(which);
      return which <= 1 ? [null, pages[0] ?? null] : [pages[0] ?? null, pages[1] ?? null];
    },
    [layout],
  );

  /** Turn one leaf: two pages at a time, except the lone first page. */
  const turnSpread = useCallback(
    (delta: 1 | -1) => {
      const target = spread + delta;
      if (target < 1 || target > layout.totalSpreads) return;
      // A leaf is still in the air: close it and step on, rather than stacking
      // two turns on top of each other.
      if (flip) {
        setFlip(null);
        goto(layout.spreadStart(target));
        return;
      }
      goto(layout.spreadStart(target));
      flipToken.current += 1;
      setFlip({
        key: flipToken.current,
        dir: delta,
        from: spreadFaces(spread),
        to: spreadFaces(target),
      });
    },
    [spread, flip, goto, layout, spreadFaces],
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
    (key: string) => {
      setActiveKey(null);
      setView("binder");
      goto(layout.pageOf(key));
      setHighlight(key);
    },
    [goto, layout],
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
    if (activeKey !== null || view !== "binder" || addSpecies !== undefined) return;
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
  }, [activeKey, view, addSpecies, turnSpread]);

  const placeCard = useCallback(
    (card: CatalogCard, variant?: string, ownPocket?: boolean) => {
      if (!catalog) return;
      const set = catalog.sets[card.setIndex];
      // A form only gets a pocket when the user asked for one; otherwise the
      // card simply shares the species pocket like any other printing.
      const form = ownPocket ? card.form : undefined;
      const key = entryKey(card.dexId, form);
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
        ...(form ? { form } : {}),
      };

      // The pocket may be new (a form's first copy) and shift every page after
      // it, so the target is measured in the layout that is about to exist.
      const nextForms =
        form && !layout.byKey.has(key) ? [...forms, { dexId: card.dexId, form }] : forms;
      const spotLayout = nextForms === forms ? layout : buildLayout(nextForms);
      const spot = spotLayout.spotOf(key);

      setAddSpecies(undefined);
      setActiveKey(null);
      setToast(null);
      setView("binder");
      setScrollReset((token) => token + 1);
      jump(spot.page, spotLayout.totalPages);
      setLanding(key);
      add(owned);
      // The first cards are the moment to ask for a file: until one is picked,
      // a cleared browser takes everything with it.
      if (!askedFile.current && canAskFile.current && !savePromptAnswered()) {
        askedFile.current = true;
        window.setTimeout(() => setAskFile(true), 2400);
      }
      // A new card is not part of a running form move; stop the tour here.
      moveQueue.current = [];
      if (moveTimer.current !== null) window.clearTimeout(moveTimer.current);
      moveTimer.current = null;
      flightToken.current += 1;
      setFlight({ token: flightToken.current, card: owned });
    },
    [catalog, add, jump, prices, layout, forms],
  );

  /** Adding a different printing for a pocket that already holds one asks first. */
  const confirmAdd = useCallback(
    (card: CatalogCard, variant?: string, ownPocket?: boolean) => {
      const key = entryKey(card.dexId, ownPocket ? card.form : undefined);
      const existing = cards.get(key);
      if (existing && existing.productId !== card.productId) {
        setCompare({ existing, incoming: card, variant, ownPocket });
        return;
      }
      placeCard(card, variant, ownPocket);
    },
    [cards, placeCard],
  );

  /** Move the copy in a pocket into its form's own pocket, or back again. */
  const moveForm = useCallback(
    (key: string, form: string | undefined) => {
      const card = cards.get(key);
      if (!card) return;
      const nextKey = entryKey(card.dexId, form);
      update(key, { form });
      setActiveKey(nextKey);
      setLanding(null);
      setMovedKeys(new Set([nextKey]));
      setMoveNotice({ direction: form ? "in" : "out", names: [card.name], kept: [] });
    },
    [cards, update],
  );

  const handleLand = useCallback(
    ({ key, top, height, quiet }: LandedCard) => {
      setLanding(null);
      setFlight(null);
      // A form move reports itself through the pocket's ring, its MOVED badge and
      // the summary line; a newly added card gets the pulse and the toast.
      if (quiet) return;
      setHighlight(key);
      // Announce from the opposite end of the screen, so the confirmation never
      // sits on top of the card it is describing.
      const centre = top + height / 2;
      setToast({ key, side: centre > window.innerHeight / 2 ? "top" : "bottom" });
    },
    [],
  );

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
      handleLand({
        key: keyOfCard(card),
        top: window.innerHeight,
        height: 0,
        quiet: flight.quiet,
      });
    }, FLIGHT_GUARD_MS);
    return () => window.clearTimeout(timer);
  }, [flight, handleLand]);

  const genStats = useMemo(
    () =>
      GENERATIONS.map((generation) => {
        const entries = layout.entries.filter((entry) => entry.gen === generation.num);
        let have = 0;
        for (const entry of entries) if (cards.has(entry.key)) have += 1;
        return { ...generation, have, size: entries.length };
      }),
    [layout, cards],
  );

  const activeGen = layout.generationOfPage(page).num;
  const pct = Math.round((count / Math.max(1, total)) * 1000) / 10;
  const active = activeKey === null ? null : layout.byKey.get(activeKey) ?? null;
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

  const compareEntry = compare
    ? layout.byKey.get(
        entryKey(
          compare.incoming.dexId,
          compare.ownPocket ? compare.incoming.form : undefined,
        ),
      )
    : undefined;
  const toastCard = toast ? cards.get(toast.key) : undefined;
  const toastSpot = toast ? layout.spotOf(toast.key) : null;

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
      <CoverPanel key={`${prefix}-cover`} count={count} total={total} />
    ) : (
      <BinderPage
        key={`${prefix}-${face}`}
        page={face}
        side={index === 0 ? "left" : "right"}
        decorative={decorative}
        layout={layout}
        cards={cards}
        prices={prices}
        namePrices={namePrices}
        highlight={highlight}
        moved={movedKeys}
        landing={landing}
        onOpen={setActiveKey}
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
                {count === 0 ? "No cards placed yet" : `${count} of ${total} cards in the binder`}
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

          <SettingsMenu
            settings={settings}
            onChange={changeFamily}
            counts={{
              regional: formCatalog.regional.length,
              mega: formCatalog.mega.length,
              other: formCatalog.other.length,
            }}
            ownedInSlots={{
              regional: formCandidates.regional.length,
              mega: formCandidates.mega.length,
              other: formCandidates.other.length,
            }}
            onMoveForms={moveFormCards}
          />

          <BackupMenu
            status={backup}
            cards={cards}
            custom={custom.binders}
            settings={settings}
            fileSave={fileSave}
            safety={safety}
            onRestore={({ cards: list, custom: binders, settings: next, updatedAt: when }) => {
              replaceAll(list, when);
              if (binders) custom.replaceAll(binders, when);
              if (next) replaceSettings(next);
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

          <div className="progress" title={`${count} of ${total} pockets collected`}>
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
                onClick={() => goto(layout.pageOf(String(generation.from)))}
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
                <div className="binder-plate">NATIONAL DEX · {total}</div>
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
                  <span>of {layout.totalPages}</span>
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
          entries={layout.entries}
          layout={layout}
          cards={cards}
          onOpen={setActiveKey}
          onAdd={(dexId) => setAddSpecies(dexId)}
          onShopping={() => switchView("shop")}
        />
      ) : view === "shop" ? (
        <ShoppingView
          entries={layout.entries}
          layout={layout}
          cards={cards}
          catalog={catalog}
          prices={prices}
          namePrices={namePrices}
          onBack={() => switchView("dex")}
        />
      ) : (
        <CustomView catalog={catalog} prices={prices} namePrices={namePrices} store={custom} />
      )}

      {active && (
        <CardSheet
          entry={active}
          layout={layout}
          card={cards.get(active.key)}
          catalog={catalog}
          prices={prices}
          namePrices={namePrices}
          onClose={() => setActiveKey(null)}
          onRemove={() => {
            const card = cards.get(active.key);
            if (card) {
              setUndo({
                id: Date.now(),
                kind: "card",
                key: active.key,
                card,
                label: `${card.name} taken out of its pocket`,
              });
            }
            remove(active.key);
            setActiveKey(null);
          }}
          onLocate={() => locate(active.key)}
          onStep={(key) => setActiveKey(key)}
          onAddCard={(card, ownPocket) => confirmAdd(card, undefined, ownPocket)}
          onVariants={(variant) => update(active.key, { variant })}
          onMoveForm={(form) => moveForm(active.key, form)}
        />
      )}

      {addSpecies !== undefined && catalog && (
        <AddCardModal
          catalog={catalog}
          layout={layout}
          forms={forms}
          settings={settings}
          cards={cards}
          prices={prices}
          namePrices={namePrices}
          species={addSpecies}
          onClose={() => setAddSpecies(undefined)}
          onConfirm={confirmAdd}
        />
      )}

      {askFile && (
        <SaveFilePrompt
          onChoose={() => chooseFile.current()}
          onDismiss={() => {
            markSavePromptAnswered();
            setAskFile(false);
          }}
        />
      )}

      {compare && compareEntry && catalog && (
        <CompareDialog
          entry={compareEntry}
          layout={layout}
          existing={compare.existing}
          incoming={compare.incoming}
          catalog={catalog}
          prices={prices}
          namePrices={namePrices}
          onKeep={() => setCompare(null)}
          onReplace={() => {
            const { incoming, variant, ownPocket } = compare;
            setCompare(null);
            placeCard(incoming, variant, ownPocket);
          }}
        />
      )}

      {moveNotice && (
        <div className="move-toast" role="status" aria-live="polite">
          <strong>
            {moveNotice.direction === "in"
              ? `${moveNotice.names.length} card${moveNotice.names.length === 1 ? "" : "s"} moved into form slots`
              : `${moveNotice.names.length} card${moveNotice.names.length === 1 ? "" : "s"} moved back into species slots`}
          </strong>
          <span>
            {moveNotice.names.slice(0, 3).join(", ")}
            {moveNotice.names.length > 3 ? ` and ${moveNotice.names.length - 3} more` : ""}
          </span>
          {moveNotice.kept.length > 0 && (
            <em>
              {moveNotice.kept.slice(0, 2).join(", ")} stayed put — the species pocket already
              holds a card.
            </em>
          )}
        </div>
      )}

      {undo && (
        <div className="undo-toast" role="status" aria-live="polite">
          <span>{undo.label}</span>
          <button type="button" className="btn undo-btn" onClick={undoNow}>
            Undo
          </button>
          <button
            type="button"
            className="undo-close"
            onClick={() => setUndo(null)}
            aria-label="Dismiss"
          >
            ×
          </button>
        </div>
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
