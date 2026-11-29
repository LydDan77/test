import { ChevronDown, CircleAlert } from "lucide-react";
import { useId, type ComponentProps, type ReactNode } from "react";
import { cx } from "./cx";
import { tidy } from "./text";

// Fields (DESIGN.md section 7, "Inputs"). Avoid a form: show the answer filled in with Change
// beside it (LookRow). When typing is needed, one field per step where possible, never more
// than three.
//
// A field is a label above (15px bold; an optional field says "Optional"), a 56px box with
// radius 14 and a 1.5px inner edge, 17px text.
//
//   empty     a placeholder that is an example, not an instruction ("K7QX2M", "London")
//   focus     the edge becomes 2.5px ink, plus the focus ring
//   wrong     a 2.5px ink edge, and under it an alert icon and a full sentence in ink that says
//             what to do. Never red, never colour alone.
//   disabled  a quiet fill and quiet text
//
// Every field takes `label`, and optionally `optional`, `hint` and `error`; the label, the hint
// and the error are wired to the control for a screen reader. Everything else is passed to the
// control itself (name, defaultValue, required, autoComplete …), so these work in a plain
// <form action={…}> with no client code.
//
// A mistake is spoken as well as shown: the sentence under the field is an alert, so a screen
// reader says it the moment it appears. If the keyboard was on a button when it appeared (she
// pressed "Save"), the keyboard is put on the first field that needs fixing (shell/page-focus).
// So give a field its `error` and do nothing else: no role="alert" of your own for the same
// sentence, no focus() after a failed save.

export type FieldProps = {
  /** The label above the field. Always there. */
  label: ReactNode;
  /** Adds a quiet "Optional" after the label. */
  optional?: boolean;
  /** One quiet line under the field: what it is for, or what is allowed. */
  hint?: ReactNode;
  /** What is wrong and what to do about it, as a full sentence. Its presence makes the field wrong. */
  error?: ReactNode;
};

/** The box every control shares: 56 tall, radius 14, the inner edge. */
export function fieldBox(wrong: boolean, extra?: string): string {
  return cx(
    "block min-h-14 w-full rounded-chip bg-surface px-4 text-17 text-ink",
    "focus-visible:edge-strong disabled:cursor-not-allowed disabled:bg-surface-2 disabled:text-ink-3 disabled:shadow-none",
    wrong ? "edge-strong" : "edge",
    extra,
  );
}

type Wiring = { id: string; describedBy: string | undefined; invalid: true | undefined };

/**
 * The label, the hint and the error around a control. The controls below use it; use it
 * yourself to give a custom control the same frame:
 *
 *   <FieldFrame label="Who's driving?" optional>{(wire) => <input id={wire.id} aria-describedby={wire.describedBy} … />}</FieldFrame>
 */
export function FieldFrame({
  label,
  optional,
  hint,
  error,
  id,
  as = "label",
  className,
  children,
}: FieldProps & {
  /** The control's id, when the caller already has one. */
  id?: string;
  /** `legend`: the label of a group of choices (the frame is then a <fieldset>). */
  as?: "label" | "legend";
  className?: string;
  children: (wire: Wiring) => ReactNode;
}) {
  const auto = useId();
  const controlId = id ?? `${auto}-control`;
  const hintId = `${auto}-hint`;
  const errorId = `${auto}-error`;
  const describedBy = error ? errorId : hint ? hintId : undefined;
  const labelClass = "mb-1.5 block text-15 font-bold";
  const labelInner = (
    <>
      {label}
      {optional ? <span className="font-medium text-ink-2"> Optional</span> : null}
    </>
  );
  const body = (
    <>
      {children({ id: controlId, describedBy, invalid: error ? true : undefined })}
      {error ? (
        // role="alert": the sentence is spoken the moment it appears, wherever the keyboard is.
        // data-field-error: <PageFocus> puts the keyboard on the field when it was on a button.
        <p id={errorId} role="alert" data-field-error="" className="mt-2 flex items-start gap-2 text-15 text-ink">
          <CircleAlert className="mt-px size-5 flex-none" strokeWidth={2} aria-hidden="true" />
          <span>{tidy(error)}</span>
        </p>
      ) : hint ? (
        <p id={hintId} className="mt-2 text-15 text-ink-2">
          {tidy(hint)}
        </p>
      ) : null}
    </>
  );
  if (as === "legend") {
    return (
      <fieldset aria-describedby={describedBy} aria-invalid={error ? true : undefined} className={cx("min-w-0", className)}>
        <legend className={labelClass}>{labelInner}</legend>
        {body}
      </fieldset>
    );
  }
  return (
    <div className={className}>
      <label htmlFor={controlId} className={labelClass}>
        {labelInner}
      </label>
      {body}
    </div>
  );
}

type InputRest = Omit<ComponentProps<"input">, "className" | "children">;

/** One line of text. Also email, password, phone and web addresses, by `type`. */
export function TextInput({ label, optional, hint, error, id, className, type = "text", ...rest }: FieldProps & InputRest & { className?: string }) {
  return (
    <FieldFrame label={label} optional={optional} hint={hint} error={error} id={id} className={className}>
      {(wire) => <input {...rest} type={type} id={wire.id} aria-describedby={wire.describedBy} aria-invalid={wire.invalid} className={fieldBox(Boolean(error))} />}
    </FieldFrame>
  );
}

/** Several lines: a note, a pasted confirmation. It grows downward; the person can drag it taller. */
export function TextArea({
  label,
  optional,
  hint,
  error,
  id,
  className,
  rows = 4,
  ...rest
}: FieldProps & Omit<ComponentProps<"textarea">, "className" | "children"> & { className?: string }) {
  return (
    <FieldFrame label={label} optional={optional} hint={hint} error={error} id={id} className={className}>
      {(wire) => (
        <textarea {...rest} rows={rows} id={wire.id} aria-describedby={wire.describedBy} aria-invalid={wire.invalid} className={fieldBox(Boolean(error), "resize-y py-3.5 leading-[1.4]")} />
      )}
    </FieldFrame>
  );
}

// A date or time field has several stops for the keyboard inside it: its parts (month, day,
// year) and then the browser's own calendar or clock button. On that last stop the field is
// no longer `:focus-visible` to the browser, and its ring and heavy edge used to go out,
// leaving a thin box round a 16px icon. `:focus-within` holds through every stop.
const PICKER_FIELD = "appearance-none focus-within:edge-strong focus-within:outline-3 focus-within:outline-offset-3 focus-within:outline-focus";

/** A calendar date. The value is a local date, YYYY-MM-DD, as the time library expects. */
export function DateInput({ label, optional, hint, error, id, className, ...rest }: FieldProps & Omit<InputRest, "type"> & { className?: string }) {
  return (
    <FieldFrame label={label} optional={optional} hint={hint} error={error} id={id} className={className}>
      {(wire) => <input {...rest} type="date" id={wire.id} aria-describedby={wire.describedBy} aria-invalid={wire.invalid} className={fieldBox(Boolean(error), PICKER_FIELD)} />}
    </FieldFrame>
  );
}

/**
 * A time of day at the place where it happens. The value is a local time, HH:mm; the zone comes
 * from the place, never from the person. Say whose time it is in the hint ("Orlando time").
 */
export function TimeInput({ label, optional, hint, error, id, className, ...rest }: FieldProps & Omit<InputRest, "type"> & { className?: string }) {
  return (
    <FieldFrame label={label} optional={optional} hint={hint} error={error} id={id} className={className}>
      {(wire) => <input {...rest} type="time" id={wire.id} aria-describedby={wire.describedBy} aria-invalid={wire.invalid} className={fieldBox(Boolean(error), PICKER_FIELD)} />}
    </FieldFrame>
  );
}

/** "$" for "USD", "€" for "EUR"; the code itself when there is no symbol of its own. */
export function currencySymbol(currency: string): string {
  try {
    const parts = new Intl.NumberFormat("en-US", { style: "currency", currency, currencyDisplay: "narrowSymbol" }).formatToParts(0);
    return parts.find((part) => part.type === "currency")?.value ?? currency;
  } catch {
    return currency;
  }
}

/**
 * An amount of money. The person types it as they would write it ("1,234.50", "12,50"); read it
 * on the server with parseMoneyInput(text, currency), which never guesses. The currency's
 * symbol sits inside the field.
 */
export function MoneyInput({
  label,
  optional,
  hint,
  error,
  id,
  className,
  currency = "USD",
  placeholder = "0.00",
  ...rest
}: FieldProps & Omit<InputRest, "type" | "inputMode"> & { className?: string; /** ISO 4217: "USD". */ currency?: string }) {
  const symbol = currencySymbol(currency);
  return (
    <FieldFrame label={label} optional={optional} hint={hint} error={error} id={id} className={className}>
      {(wire) => (
        <span className="relative block">
          <span aria-hidden="true" className="pointer-events-none absolute inset-y-0 left-4 flex items-center text-17 font-bold text-ink-2">
            {symbol}
          </span>
          <input
            {...rest}
            type="text"
            inputMode="decimal"
            autoComplete="off"
            placeholder={placeholder}
            id={wire.id}
            aria-describedby={wire.describedBy}
            aria-invalid={wire.invalid}
            className={fieldBox(Boolean(error), "tabular")}
            style={{ paddingLeft: `calc(16px + ${Math.max(1, Array.from(symbol).length)}ch + 8px)` }}
          />
        </span>
      )}
    </FieldFrame>
  );
}

export type SelectOption = { value: string; label: string; disabled?: boolean };

/**
 * One of a list, when the list is long (a country, a currency). For two to five choices use
 * RadioCards or Segmented instead: they need one tap, not two.
 */
export function Select({
  label,
  optional,
  hint,
  error,
  id,
  className,
  options,
  placeholder,
  children,
  ...rest
}: FieldProps &
  Omit<ComponentProps<"select">, "className"> & {
    className?: string;
    /** The choices. Or pass <option> elements as children. */
    options?: readonly SelectOption[];
    /** A first, empty choice: "Choose a country". */
    placeholder?: string;
  }) {
  return (
    <FieldFrame label={label} optional={optional} hint={hint} error={error} id={id} className={className}>
      {(wire) => (
        <span className="relative block">
          <select {...rest} id={wire.id} aria-describedby={wire.describedBy} aria-invalid={wire.invalid} className={fieldBox(Boolean(error), "appearance-none pr-12 font-[inherit]")}>
            {placeholder ? <option value="">{placeholder}</option> : null}
            {options?.map((option) => (
              <option key={option.value} value={option.value} disabled={option.disabled}>
                {option.label}
              </option>
            ))}
            {children}
          </select>
          <ChevronDown className="pointer-events-none absolute top-1/2 right-4 size-5 -translate-y-1/2 text-ink" strokeWidth={2} aria-hidden="true" />
        </span>
      )}
    </FieldFrame>
  );
}

/** Fields stacked in a form: 22 apart. */
export function FieldStack({ className, children }: { className?: string; children: ReactNode }) {
  return <div className={cx("flex flex-col gap-[22px]", className)}>{children}</div>;
}
