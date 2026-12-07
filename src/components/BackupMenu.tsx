import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { exportBinder, parseBinderFile, type BackupStatus } from "../lib/backup";
import { keyOfCard, type OwnedCard } from "../lib/collection";
import type { CustomBinder } from "../lib/custom";
import {
  agoText,
  fileIsWriting,
  lastExport,
  markExport,
  type FileSaveControls,
} from "../lib/fileBackup";
import { copyFileName, type SafetyState } from "../lib/safety";
import type { BinderSettings } from "../lib/settings";

interface Props {
  status: BackupStatus;
  cards: Map<string, OwnedCard>;
  custom: CustomBinder[];
  /** Slot choices, so an export carries the layout it was made in. */
  settings: BinderSettings;
  /** The file the binder mirrors itself into, when the browser can write one. */
  fileSave: FileSaveControls;
  /** What is keeping the binder through a wiped browser. */
  safety: SafetyState;
  onRestore: (payload: {
    cards: OwnedCard[];
    custom: CustomBinder[] | null;
    settings: BinderSettings | null;
    updatedAt: number;
  }) => void;
}

const LABEL: Record<BackupStatus, string> = {
  checking: "Checking…",
  saving: "Saving…",
  saved: "Saved",
  offline: "Backup",
};

const NOTE: Record<BackupStatus, string> = {
  checking: "Looking for a copy on this device…",
  saving: "Writing binder-data.json…",
  saved: "Also written to binder-data.json on this device — your collection and your custom binders.",
  offline: "Kept in this browser only — export a file, or let it write one, to keep it safe.",
};

/** "5 cards and 2 custom binders", or "empty binder". */
function summary(cards: number, custom: number): string {
  const parts: string[] = [];
  if (cards) parts.push(`${cards} card${cards === 1 ? "" : "s"}`);
  if (custom) parts.push(`${custom} custom binder${custom === 1 ? "" : "s"}`);
  return parts.length ? parts.join(" and ") : "an empty binder";
}

type Incoming = {
  cards: OwnedCard[];
  custom: CustomBinder[] | null;
  settings: BinderSettings | null;
  name: string;
};

/** Backup status, a file the binder keeps itself, and a JSON export/import. */
export function BackupMenu({
  status,
  cards,
  custom,
  settings,
  fileSave,
  safety,
  onRestore,
}: Props) {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<{ top: number; right: number } | null>(null);
  const [pending, setPending] = useState<Incoming | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [exportedAt, setExportedAt] = useState<number | null>(() => lastExport());
  const root = useRef<HTMLDivElement>(null);
  const chip = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const toggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    const rect = chip.current?.getBoundingClientRect();
    if (!rect) return;
    // The popover lives in a portal (the topbar clips its own children), so it
    // is placed against the viewport from the chip's position.
    setAnchor({
      top: rect.bottom + 9,
      right: Math.max(12, window.innerWidth - rect.right),
    });
    setExportedAt(lastExport());
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (pop.current?.contains(target) || root.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const close = () => setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  useEffect(() => {
    if (open) return;
    setPending(null);
    setError(null);
    setNote(null);
  }, [open]);

  const restore = (file: Omit<Incoming, "name">, name: string) => {
    // Stamp the import now, so the copy on disk is replaced rather than
    // mistaken for something newer on the next load.
    onRestore({
      cards: file.cards,
      custom: file.custom,
      settings: file.settings,
      updatedAt: Date.now(),
    });
    setPending(null);
    setError(null);
    const layout = file.settings ? " The slot settings came with it." : "";
    setNote(
      file.custom === null
        ? `Imported ${summary(file.cards.length, 0)} from ${name}. Your custom binders were left as they were.${layout}`
        : `Imported ${summary(file.cards.length, file.custom.length)} from ${name}.${layout}`,
    );
  };

  /**
   * Add what the file has and keep what is here: a pocket that is already
   * filled stays as it is, and the slot settings are never changed by a merge —
   * the pages you are looking at should not move because of an import.
   */
  const combine = (file: Incoming) => {
    const merged = new Map(cards);
    let added = 0;
    let same = 0;
    let filled = 0;
    for (const card of file.cards) {
      const key = keyOfCard(card);
      const existing = merged.get(key);
      if (existing) {
        if (existing.productId === card.productId && existing.variant === card.variant) same += 1;
        else filled += 1;
        continue;
      }
      merged.set(key, card);
      added += 1;
    }
    const extra = file.custom
      ? file.custom.filter((binder) => !custom.some((mine) => mine.id === binder.id))
      : [];
    const binders = extra.length ? [...custom, ...extra] : custom;
    onRestore({
      cards: [...merged.values()],
      custom: binders,
      settings: null,
      updatedAt: Date.now(),
    });
    setPending(null);
    setError(null);
    const parts = [`Added ${added} card${added === 1 ? "" : "s"} from ${file.name}.`];
    if (same) parts.push(`${same} ${same === 1 ? "was" : "were"} already here.`);
    if (filled) {
      parts.push(
        `${filled} pocket${filled === 1 ? "" : "s"} already held a different printing and ${
          filled === 1 ? "was" : "were"
        } left alone.`,
      );
    }
    if (extra.length) parts.push(`${extra.length} custom binder${extra.length === 1 ? "" : "s"} came too.`);
    setNote(parts.join(" "));
  };

  const onFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    const parsed = parseBinderFile(await file.text());
    if (!parsed) {
      setPending(null);
      setError("That file isn't a binder export.");
      return;
    }
    if (cards.size === 0 && custom.length === 0) {
      restore(parsed, file.name);
      return;
    }
    setError(null);
    setPending({ ...parsed, name: file.name });
  };

  /**
   * What stands between the collection and a cleared browser: the browser's own
   * promise to keep it, and a copy in Downloads that a wipe cannot reach.
   */
  const safetyNote = () => {
    const { guard, daily, paused, emptied, lastCount } = safety;
    const guardTone = guard === "persisted" ? "ok" : guard === "checking" ? "" : "warn";
    const guardText =
      guard === "persisted"
        ? "This browser has promised not to clear the binder to free space."
        : guard === "evictable"
          ? "This browser could clear the binder if its storage runs low. The copy below survives that."
          : guard === "unsupported"
            ? "This browser can't promise to keep the binder. The copy below survives a wipe."
            : "Asking this browser what it promises…";
    const dailyTone = paused ? "" : daily.enabled ? "ok" : "warn";
    // A page cannot see whether the browser kept a download it was handed, and
    // a browser that blocks one says nothing at all, so the menu says what was
    // asked for — never that a file is there.
    const dailyText = paused
      ? `Paused — ${fileSave.name} is kept up to date instead, which is better still.`
      : daily.enabled
        ? daily.lastAt
          ? `Asked your browser for a copy ${agoText(daily.lastAt)} (${copyFileName(
              daily.lastAt,
            )}). If that file is not in Downloads, the browser blocked it — Save a copy now asks again from your click.`
          : "The first change each day asks your browser for a copy in Downloads; a browser may block that without saying so."
        : "Off. If this browser's data goes, the binder goes with it.";
    return (
      <>
        <p className="backup-note">
          <i className={`keep-dot ${guardTone}`} aria-hidden="true" />
          {guardText}
        </p>
        {guard === "evictable" && (
          <div className="backup-actions">
            <button type="button" className="btn ghost" onClick={() => void safety.protect()}>
              Ask it to keep my data
            </button>
          </div>
        )}
        <p className="backup-note">
          <i className={`keep-dot ${dailyTone}`} aria-hidden="true" />
          {dailyText}
        </p>
        {emptied && (
          <p className="backup-note warn">
            Every card has been taken out; the last copy in Downloads still holds {lastCount}.{" "}
            <b>Import file</b> brings them back.
          </p>
        )}
        <div className="backup-actions">
          <button
            type="button"
            className="btn ghost"
            onClick={daily.saveNow}
            disabled={!daily.enabled || cards.size === 0}
          >
            Save a copy now
          </button>
        </div>
        <label className="keep-toggle">
          <input
            type="checkbox"
            checked={daily.enabled}
            onChange={(event) => daily.setEnabled(event.target.checked)}
          />
          <span>A copy a day in Downloads, by itself</span>
        </label>
      </>
    );
  };

  const fileSaveNote = () => {
    if (!fileSave.supported) {
      return (
        <p className="backup-note">
          This browser can't write a file by itself. Use <b>Export file</b> now and then — last
          export: {agoText(exportedAt)}.
        </p>
      );
    }
    if (!fileSave.attached) {
      const remembered = fileSave.name;
      return (
        <>
          <p className="backup-note">
            {remembered
              ? `${remembered} was used before, but this browser did not keep it. Pick the same file to start writing it again.`
              : "Pick a file and the binder rewrites it after every change, so a cleared browser cannot take your collection with it."}
          </p>
          <div className="backup-actions">
            <button type="button" className="btn" onClick={() => void fileSave.choose()}>
              {remembered ? "Reconnect file…" : "Save to a file…"}
            </button>
          </div>
          <p className="backup-note">Last manual export: {agoText(exportedAt)}</p>
        </>
      );
    }
    const needsPermission = fileSave.status === "locked" || fileSave.status === "error";
    return (
      <>
        <p className="backup-note">
          <b>{fileSave.name}</b> —{" "}
          {fileSave.status === "error" && fileSave.error
            ? fileSave.error
            : needsPermission
              ? "this visit needs permission to write it again."
              : fileSave.status === "saving"
                ? "writing…"
                : fileSave.status === "saved"
                  ? `saved ${agoText(fileSave.savedAt)}`
                  : `writable — it is rewritten after every change${
                      fileSave.savedAt ? ` (last written ${agoText(fileSave.savedAt)})` : ""
                    }`}
        </p>
        {!fileSave.remembered && (
          <p className="backup-note">
            This browser won't keep the file between visits — pick it again here, or use Export.
          </p>
        )}
        <div className="backup-actions">
          {needsPermission && (
            <button type="button" className="btn primary" onClick={() => void fileSave.allow()}>
              Allow writing
            </button>
          )}
          <button type="button" className="btn ghost" onClick={() => void fileSave.choose()}>
            Change file
          </button>
          <button type="button" className="btn ghost" onClick={() => void fileSave.forget()}>
            Stop
          </button>
        </div>
      </>
    );
  };

  return (
    <div className="backup" ref={root}>
      <button
        ref={chip}
        type="button"
        className={`backup-chip ${status}${fileIsWriting(fileSave.status) ? " filed" : ""}`}
        onClick={toggle}
        aria-expanded={open}
        aria-haspopup="dialog"
        title={
          fileIsWriting(fileSave.status)
            ? `Backup — ${fileSave.name}, saved ${agoText(fileSave.savedAt)}`
            : fileSave.attached && fileSave.name
              ? `Backup — ${fileSave.name} needs permission to write`
              : "Back up, export or import your binder"
        }
      >
        <i aria-hidden="true" />
        <span>{LABEL[status]}</span>
      </button>

      {open &&
        anchor &&
        createPortal(
          <div
            ref={pop}
            className="backup-pop"
            style={{ top: anchor.top, right: anchor.right }}
            role="dialog"
            aria-label="Binder backup"
          >
            <p className="backup-title">Binder backup</p>
            <p className="backup-note">{NOTE[status]}</p>

            <div className="file-save">
              <p className="file-save-title">Saving itself</p>
              {safetyNote()}
            </div>

            <div className="file-save">
              <p className="file-save-title">A copy on disk</p>
              {fileSaveNote()}
            </div>

            {pending ? (
              <div className="backup-confirm">
                <p>
                  <b>{pending.name}</b> holds {summary(pending.cards.length, pending.custom?.length ?? 0)}
                  {pending.custom === null ? " (no custom binders)" : ""}. Add what you don't have, or
                  replace your {summary(cards.size, custom.length)} with it?
                </p>
                <div className="backup-actions">
                  <button type="button" className="btn" onClick={() => setPending(null)}>
                    Cancel
                  </button>
                  <button type="button" className="btn" onClick={() => combine(pending)}>
                    Add to binder
                  </button>
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => restore(pending, pending.name)}
                  >
                    Replace
                  </button>
                </div>
              </div>
            ) : (
              <div className="backup-actions">
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    exportBinder(cards, custom, settings);
                    setExportedAt(markExport());
                    setNote(`Exported ${summary(cards.size, custom.length)} to a file.`);
                  }}
                >
                  Export file
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => fileInput.current?.click()}
                >
                  Import file
                </button>
              </div>
            )}

            {note && <p className="backup-note ok">{note}</p>}
            {error && <p className="backup-note err">{error}</p>}

            <input
              ref={fileInput}
              type="file"
              accept="application/json,.json"
              hidden
              onChange={onFile}
            />
          </div>,
          document.body,
        )}
    </div>
  );
}
