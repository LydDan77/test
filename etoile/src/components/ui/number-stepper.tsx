"use client";

import { Minus, Plus } from "lucide-react";
import { useState } from "react";
import { cx } from "./cx";
import { FieldFrame, type FieldProps } from "./field";

// A small whole number: how many people, how many nights, how many bags. A 56px field with a
// 44px round button at each end and the number between them, which can also be typed.
// Not drawn in DESIGN.md; built from a field and two round buttons. (It is a plain number:
// there is no star stepper.)

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function NumberStepper({
  label,
  optional,
  hint,
  error,
  name,
  min = 0,
  max = 99,
  step = 1,
  defaultValue,
  value,
  onChange,
  unit,
  disabled = false,
  className,
}: FieldProps & {
  name?: string;
  min?: number;
  max?: number;
  step?: number;
  defaultValue?: number;
  /** Controlled: the number, with `onChange`. */
  value?: number;
  onChange?: (value: number) => void;
  /** What is being counted, for the buttons' names: ["person", "people"] gives "One more person". */
  unit?: readonly [string, string];
  disabled?: boolean;
  className?: string;
}) {
  const [inner, setInner] = useState(() => clamp(defaultValue ?? min, min, max));
  const [draft, setDraft] = useState<string | null>(null);
  const current = value ?? inner;

  function set(next: number) {
    const fixed = clamp(Math.round(next), min, max);
    setDraft(null);
    if (value === undefined) setInner(fixed);
    onChange?.(fixed);
  }

  const one = unit?.[0];
  const many = unit?.[1];
  // A button at its limit is not disabled (that would drop the keyboard's focus to the top of
  // the page the moment the limit is reached): it says aria-disabled and ignores the press.
  const round =
    "grid size-11 flex-none place-items-center rounded-full bg-surface-2 text-ink aria-disabled:cursor-not-allowed aria-disabled:text-ink-3 disabled:cursor-not-allowed disabled:text-ink-3 motion:transition-transform motion:duration-[160ms] motion:ease-out motion:active:scale-[0.97] aria-disabled:motion:active:scale-100 disabled:motion:active:scale-100";
  const atMin = current <= min;
  const atMax = current >= max;
  // Said once, politely, when a button changes the number: the number itself is in a field,
  // which a screen reader does not re-read while the focus is on the button.
  const [said, setSaid] = useState("");
  function press(next: number) {
    const fixed = clamp(Math.round(next), min, max);
    set(fixed);
    setSaid(unit ? `${fixed} ${fixed === 1 ? one : many}` : String(fixed));
  }

  return (
    <FieldFrame label={label} optional={optional} hint={hint} error={error} className={className}>
      {(wire) => (
        // The field's own ring is drawn on the wrapper (the input inside has no box of its own):
        // the same 3px starlight outline every field shows, also when a mistake has already made the edge heavy.
        <span
          className={cx(
            "flex min-h-14 items-center gap-2 rounded-chip p-1.5 has-[input:focus-visible]:outline-3 has-[input:focus-visible]:outline-offset-3 has-[input:focus-visible]:outline-focus",
            disabled ? "bg-surface-2" : cx("bg-surface has-[input:focus-visible]:edge-strong", error ? "edge-strong" : "edge"),
          )}
        >
          <button type="button" className={round} disabled={disabled} aria-disabled={atMin || undefined} onClick={atMin ? undefined : () => press(current - step)} aria-label={one ? `One fewer ${one}` : "One fewer"}>
            <Minus className="size-5" strokeWidth={2.4} aria-hidden="true" />
          </button>
          <input
            id={wire.id}
            name={name}
            type="number"
            inputMode="numeric"
            min={min}
            max={max}
            step={step}
            disabled={disabled}
            value={draft ?? String(current)}
            onChange={(event) => {
              setDraft(event.target.value);
              const typed = Number(event.target.value);
              if (event.target.value !== "" && Number.isFinite(typed)) {
                const fixed = clamp(Math.round(typed), min, max);
                if (value === undefined) setInner(fixed);
                onChange?.(fixed);
              }
            }}
            onBlur={() => setDraft(null)}
            aria-describedby={wire.describedBy}
            aria-invalid={wire.invalid}
            className="tabular h-11 min-w-0 flex-1 bg-transparent text-center text-20 font-bold text-ink outline-none disabled:text-ink-3"
          />
          <button type="button" className={round} disabled={disabled} aria-disabled={atMax || undefined} onClick={atMax ? undefined : () => press(current + step)} aria-label={one ? `One more ${one}` : "One more"}>
            <Plus className="size-5" strokeWidth={2.4} aria-hidden="true" />
          </button>
          <span role="status" className="sr-only">
            {said}
          </span>
        </span>
      )}
    </FieldFrame>
  );
}
