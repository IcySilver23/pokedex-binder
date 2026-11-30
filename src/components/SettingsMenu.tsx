import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { BinderSettings } from "../lib/settings";

type Family = "regional" | "mega" | "other";

interface Props {
  settings: BinderSettings;
  onChange: (key: keyof BinderSettings, value: boolean) => void;
  /** How many extra pockets each family would add at the moment. */
  counts: { regional: number; mega: number; other: number };
  /** Cards you own of that family that still sit in a species slot. */
  ownedInSlots: { regional: number; mega: number; other: number };
  /** Move those cards into the slots the switch just opened. */
  onMoveForms: (family: Family) => void;
}

interface RowProps {
  label: string;
  hint: string;
  count: number;
  checked: boolean;
  onToggle: () => void;
}

function Switch({ label, hint, count, checked, onToggle }: RowProps) {
  return (
    <div className="settings-row">
      <div className="settings-copy">
        <span className="settings-label">{label}</span>
        <span className="settings-hint">{hint}</span>
        <span className="settings-count">
          {count} slot{count === 1 ? "" : "s"} of its own
        </span>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        className={`switch${checked ? " on" : ""}`}
        onClick={onToggle}
      >
        <i aria-hidden="true" />
      </button>
    </div>
  );
}

/** Binder-wide switches: which families of forms get a slot of their own. */
export function SettingsMenu({ settings, onChange, counts, ownedInSlots, onMoveForms }: Props) {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<{ top: number; right: number } | null>(null);
  // Families whose "move them over?" offer was waved away this session.
  const [dismissed, setDismissed] = useState<Record<Family, boolean>>({
    regional: false,
    mega: false,
    other: false,
  });
  const root = useRef<HTMLDivElement>(null);
  const chip = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);

  const toggle = () => {
    if (open) {
      setOpen(false);
      return;
    }
    const rect = chip.current?.getBoundingClientRect();
    if (!rect) return;
    // The popover is portalled out of the topbar, which clips its children.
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

  const families: {
    family: Family;
    key: keyof BinderSettings;
    label: string;
    hint: string;
    one: string;
    many: string;
    count: number;
    owned: number;
  }[] = [
    {
      family: "regional",
      key: "regionalForms",
      label: "Regional forms",
      hint: "Alolan, Galarian, Hisuian and Paldean forms",
      one: "a regional form",
      many: "regional forms",
      count: counts.regional,
      owned: ownedInSlots.regional,
    },
    {
      family: "mega",
      key: "megaForms",
      label: "Mega evolutions",
      hint: "Mega and Primal forms",
      one: "a Mega evolution",
      many: "Mega evolutions",
      count: counts.mega,
      owned: ownedInSlots.mega,
    },
    {
      family: "other",
      key: "otherForms",
      label: "Other forms",
      hint: "Therian, Origin, Rotom's appliances, Urshifu's styles and the rest",
      one: "another form",
      many: "other forms",
      count: counts.other,
      owned: ownedInSlots.other,
    },
  ];

  const active =
    Number(settings.regionalForms) + Number(settings.megaForms) + Number(settings.otherForms);

  return (
    <div className="settings" ref={root}>
      <button
        ref={chip}
        type="button"
        className={`settings-chip${active ? " on" : ""}`}
        onClick={toggle}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Binder settings"
        title="Binder settings — forms with their own slots"
      >
        <span aria-hidden="true">⚙</span>
        {active > 0 && <b aria-hidden="true">{active}</b>}
      </button>

      {open &&
        anchor &&
        createPortal(
          <div
            ref={pop}
            className="backup-pop settings-pop"
            style={{ top: anchor.top, right: anchor.right }}
            role="dialog"
            aria-label="Binder settings"
          >
            <p className="backup-title">Binder settings</p>

            {families.map((family) => {
              const on = settings[family.key];
              const offer = on && family.owned > 0 && !dismissed[family.family];
              return (
                <div key={family.family} className="settings-family">
                  <Switch
                    label={family.label}
                    hint={family.hint}
                    count={family.count}
                    checked={on}
                    onToggle={() => {
                      onChange(family.key, !on);
                      setDismissed((prev) => ({ ...prev, [family.family]: false }));
                    }}
                  />

                  {offer && (
                    <div className="settings-offer" role="status">
                      <p>
                        {family.owned} card{family.owned === 1 ? "" : "s"} you own{" "}
                        {family.owned === 1 ? `is ${family.one}` : `are ${family.many}`} sitting in
                        a species slot. Move {family.owned === 1 ? "it" : "them"} into the new
                        slot{family.owned === 1 ? "" : "s"}?
                      </p>
                      <div className="backup-actions">
                        <button
                          type="button"
                          className="btn"
                          onClick={() =>
                            setDismissed((prev) => ({ ...prev, [family.family]: true }))
                          }
                        >
                          Leave {family.owned === 1 ? "it" : "them"}
                        </button>
                        <button
                          type="button"
                          className="btn primary"
                          onClick={() => onMoveForms(family.family)}
                        >
                          Move {family.owned === 1 ? "it" : `all ${family.owned}`}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            <p className="backup-note">
              A form's slot exists even before you own a card for it, so it shows up in the
              shopping list too. Switching one off moves its cards back into their species
              slots and closes the rest — a card stays put only when that species slot already
              holds another card. Switching it on again offers the move afresh.
            </p>
          </div>,
          document.body,
        )}
    </div>
  );
}
