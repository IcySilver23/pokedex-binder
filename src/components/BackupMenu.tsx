import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { exportBinder, parseBinderFile, type BackupStatus } from "../lib/backup";
import type { OwnedCard } from "../lib/collection";
import type { CustomBinder } from "../lib/custom";
import type { BinderSettings } from "../lib/settings";

interface Props {
  status: BackupStatus;
  cards: Map<string, OwnedCard>;
  custom: CustomBinder[];
  /** Slot choices, so an export carries the layout it was made in. */
  settings: BinderSettings;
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
  offline: "Kept in this browser only — export a file to keep it safe.",
};

/** "5 cards and 2 custom binders", or "empty binder". */
function summary(cards: number, custom: number): string {
  const parts: string[] = [];
  if (cards) parts.push(`${cards} card${cards === 1 ? "" : "s"}`);
  if (custom) parts.push(`${custom} custom binder${custom === 1 ? "" : "s"}`);
  return parts.length ? parts.join(" and ") : "an empty binder";
}

/** Backup status plus a plain JSON export/import that needs no server. */
export function BackupMenu({ status, cards, custom, settings, onRestore }: Props) {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<{ top: number; right: number } | null>(null);
  const [pending, setPending] = useState<{
    cards: OwnedCard[];
    custom: CustomBinder[] | null;
    settings: BinderSettings | null;
    name: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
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

  const restore = (
    file: { cards: OwnedCard[]; custom: CustomBinder[] | null; settings: BinderSettings | null },
    name: string,
  ) => {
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

  return (
    <div className="backup" ref={root}>
      <button
        ref={chip}
        type="button"
        className={`backup-chip ${status}`}
        onClick={toggle}
        aria-expanded={open}
        aria-haspopup="dialog"
        title="Back up, export or import your binder"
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

            {pending ? (
              <div className="backup-confirm">
                <p>
                  Replace your {summary(cards.size, custom.length)} with the{" "}
                  {summary(pending.cards.length, pending.custom?.length ?? 0)} in{" "}
                  <b>{pending.name}</b>?
                  {pending.custom === null && " Your custom binders would be kept."}
                </p>
                <div className="backup-actions">
                  <button type="button" className="btn" onClick={() => setPending(null)}>
                    Cancel
                  </button>
                  <button
                    type="button"
                    className="btn primary"
                    onClick={() => restore(pending, pending.name)}
                  >
                    Replace binder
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
