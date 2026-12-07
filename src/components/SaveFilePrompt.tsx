import { useEffect, useState } from "react";

interface Props {
  /** The picker itself; false when it was cancelled without a file. */
  onChoose: () => Promise<boolean>;
  onDismiss: () => void;
}

/**
 * The one offer of a file, made when the first cards go in. Everything the
 * binder stores sits in the browser until a file is picked, and a file is what
 * a cleared browser cannot take; the daily download covers the rest, a day late.
 */
export function SaveFilePrompt({ onChoose, onDismiss }: Props) {
  const [busy, setBusy] = useState(false);
  const [missed, setMissed] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onDismiss();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onDismiss]);

  const choose = async () => {
    setBusy(true);
    setMissed(false);
    const picked = await onChoose();
    setBusy(false);
    if (picked) onDismiss();
    else setMissed(true);
  };

  return (
    <div
      className="sheet-backdrop compare-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onDismiss();
      }}
    >
      <div className="save-prompt" role="dialog" aria-modal="true" aria-label="Keep a copy of the binder">
        <span className="eyebrow">Backup</span>
        <h2>Keep these cards outside this browser</h2>
        <p>
          Everything the binder stores sits in this browser, where one “clear site data” — or a
          profile that gets reset — takes it along. Pick a file and the binder rewrites it a moment
          after every change, and reattaches itself next visit, so the cards are still there.
        </p>
        <p className="save-prompt-note">
          The browser is also asked for a copy once a day, but that one is only as new as yesterday.
          The file keeps up within seconds.
        </p>
        {missed && (
          <p className="save-prompt-note warn">
            No file was chosen. You can set this up any time from the Backup chip.
          </p>
        )}
        <div className="actions">
          <button type="button" className="btn ghost" onClick={onDismiss}>
            Not now
          </button>
          <button type="button" className="btn primary" onClick={() => void choose()} disabled={busy}>
            {busy ? "Choosing…" : "Choose a file…"}
          </button>
        </div>
      </div>
    </div>
  );
}
