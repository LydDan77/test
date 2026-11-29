import type { LucideIcon } from "lucide-react";
import { Check, CircleAlert } from "lucide-react";
import { useId, type ComponentProps, type ReactNode, type Ref } from "react";
import { Bubble } from "./bubble";
import { cx } from "./cx";
import { FieldFrame, type FieldProps } from "./field";

// Choices (DESIGN.md section 7, "Inputs"; none of these are drawn, they are built from the
// parts that are). All of them are real inputs, so they work by keyboard and in a plain
// <form> with no client code, and a choice is never shown by colour alone: a selected card
// gets a heavier edge and a tick, a switch moves its knob and shows a tick.

type InputRest = Omit<ComponentProps<"input">, "className" | "children" | "type">;

/**
 * A choice a component holds (`checked` with `onChange`) must come through a save as it is.
 *
 * React resets a form once its action has run, and a reset puts every box and radio back to
 * its DEFAULT. React sets that default once, when the input is first drawn, and never again
 * for an input it holds. So a held choice she had changed came back as it first was, on
 * screen and in the next save, while the component still believed the new one (hand-over
 * H-7: both arrival forms carried a hidden field and a remount to get round it).
 *
 * This keeps the default in step with the held choice, so a reset changes nothing. It is a
 * ref, which only a client component can give: a held choice always comes from one (it needs
 * `onChange`), and without one nothing is attached, so these still render from a server
 * component.
 */
function heldThroughReset(checked: boolean, own?: Ref<HTMLInputElement>): (node: HTMLInputElement | null) => void {
  return (node) => {
    // After a reset the browser follows the default again, so setting it here also puts right
    // a choice that changed in the very update that reset the form.
    if (node && node.defaultChecked !== checked) node.defaultChecked = checked;
    if (typeof own === "function") own(node);
    else if (own) own.current = node;
  };
}

/** The ref for a box given `checked` and `onChange` by its caller; the caller's own ref otherwise. */
function refFor(rest: InputRest): Ref<HTMLInputElement> | undefined {
  return typeof rest.checked === "boolean" && typeof rest.onChange === "function" ? heldThroughReset(rest.checked, rest.ref) : rest.ref;
}

/**
 * On or off, for something that takes effect as a setting ("Show who's coming on the page").
 * The whole row is the target, at least 56 tall.
 */
export function Switch({ label, sub, className, ...rest }: InputRest & { label: ReactNode; /** One quiet line under the label. */ sub?: ReactNode; className?: string }) {
  return (
    <label className={cx("flex min-h-14 cursor-pointer items-center gap-3.5 py-2 has-disabled:cursor-not-allowed has-disabled:opacity-60", className)}>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-17 leading-[1.3] font-bold">{label}</span>
        {sub ? <span className="text-15 text-ink-2">{sub}</span> : null}
      </span>
      <input {...rest} ref={refFor(rest)} type="checkbox" role="switch" className="peer sr-only" />
      <span
        aria-hidden="true"
        data-mark=""
        className="relative h-8 w-[52px] flex-none rounded-pill bg-surface-3 edge peer-checked:bg-primary peer-checked:shadow-none peer-focus-visible:outline-3 peer-focus-visible:outline-offset-3 peer-focus-visible:outline-focus motion:transition-colors motion:duration-[160ms] peer-checked:[&>span]:translate-x-5 peer-checked:[&>span>svg]:opacity-100"
      >
        <span className="absolute top-1 left-1 grid size-6 place-items-center rounded-full bg-surface text-ink shadow-card motion:transition-transform motion:duration-[160ms] motion:ease-out">
          <Check className="size-3.5 opacity-0" strokeWidth={3} />
        </span>
      </span>
    </label>
  );
}

/**
 * One tick box with its words: "Text me the night before". The whole row is the target, at
 * least 44 tall. `error` is a sentence that says what to do; it is tied to the box.
 */
export function Checkbox({ label, sub, error, className, ...rest }: InputRest & { label: ReactNode; sub?: ReactNode; error?: ReactNode; className?: string }) {
  const errorId = useId();
  const box = (
    <label className={cx("flex min-h-11 cursor-pointer items-start gap-3 py-2.5 has-disabled:cursor-not-allowed has-disabled:opacity-60", !error && className)}>
      <input {...rest} ref={refFor(rest)} type="checkbox" aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined} className="peer sr-only" />
      <span
        aria-hidden="true"
        data-mark=""
        className="mt-px grid size-6 flex-none place-items-center rounded-[8px] bg-surface text-on-primary edge peer-aria-invalid:edge-strong peer-checked:bg-primary peer-checked:shadow-none peer-focus-visible:outline-3 peer-focus-visible:outline-offset-3 peer-focus-visible:outline-focus peer-checked:[&>svg]:opacity-100"
      >
        <Check className="size-4 opacity-0" strokeWidth={3} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-17 leading-[1.4]">{label}</span>
        {sub ? <span className="text-15 text-ink-2">{sub}</span> : null}
      </span>
    </label>
  );
  if (!error) return box;
  return (
    <div className={className}>
      {box}
      <p id={errorId} role="alert" data-field-error="" className="flex items-start gap-2 text-15 text-ink">
        <CircleAlert className="mt-px size-5 flex-none" strokeWidth={2} aria-hidden="true" />
        <span>{error}</span>
      </p>
    </div>
  );
}

export type RadioCardOption = {
  value: string;
  /** A bold line: "We'll pick them up". */
  title: ReactNode;
  /** A helper line: "Adds a stop to travel day". */
  sub?: ReactNode;
  icon?: LucideIcon;
  disabled?: boolean;
};

/**
 * One of a few, as big cards: a one-tap choice. Each card is at least 72 tall with radius 20,
 * like every big choice. The chosen one has a 2.5px ink edge and a tick; the others an empty
 * ring. Arrow keys move between them.
 *
 *   <RadioCards label="How will Megan get to the house?" name="ride" defaultValue="pickup" options={[
 *     { value: "pickup", title: "We'll pick them up", sub: "Adds a stop to travel day", icon: Car },
 *     { value: "book", title: "Book them a car", sub: "Opens Uber or Lyft, filled in", icon: CarTaxiFront },
 *     { value: "own", title: "They've got it", icon: Check },
 *   ]} />
 */
export function RadioCards({
  label,
  optional,
  hint,
  error,
  name,
  options,
  defaultValue,
  value,
  onChange,
  required,
  className,
}: FieldProps & {
  name: string;
  options: readonly RadioCardOption[];
  defaultValue?: string;
  /** Controlled: the chosen value, with `onChange`. */
  value?: string;
  onChange?: (value: string) => void;
  required?: boolean;
  className?: string;
}) {
  const controlled = value !== undefined;
  return (
    <FieldFrame as="legend" label={label} optional={optional} hint={hint} error={error} className={className}>
      {() => (
        <div className="flex flex-col gap-2.5">
          {options.map((option) => (
            <label
              key={option.value}
              className="flex min-h-[72px] cursor-pointer items-center gap-3.5 rounded-tile bg-surface p-3.5 shadow-card has-checked:edge-strong has-focus-visible:outline-3 has-focus-visible:outline-offset-3 has-focus-visible:outline-focus has-disabled:cursor-not-allowed has-disabled:opacity-60"
            >
              <input
                type="radio"
                name={name}
                value={option.value}
                required={required}
                disabled={option.disabled}
                {...(controlled ? { checked: value === option.value } : { defaultChecked: defaultValue === option.value })}
                // Only a client component can pass onChange; without one nothing is attached,
                // so these also render from a server component.
                onChange={onChange ? () => onChange(option.value) : undefined}
                // a held choice stays chosen when the form is reset after a save
                ref={controlled && onChange ? heldThroughReset(value === option.value) : undefined}
                className="peer sr-only"
              />
              {option.icon ? <Bubble icon={option.icon} /> : null}
              <span className="flex min-w-0 flex-1 flex-col">
                <b className="text-18 leading-[1.25]">{option.title}</b>
                {option.sub ? <span className="text-15 leading-[1.35] text-ink-2">{option.sub}</span> : null}
              </span>
              <span aria-hidden="true" data-mark="" className="grid size-6 flex-none place-items-center rounded-full text-on-primary edge peer-checked:bg-primary peer-checked:shadow-none peer-checked:[&>svg]:opacity-100">
                <Check className="size-3.5 opacity-0" strokeWidth={3} />
              </span>
            </label>
          ))}
        </div>
      )}
    </FieldFrame>
  );
}

export type SegmentOption = { value: string; label: ReactNode; disabled?: boolean };

/**
 * One of two to four short words, side by side ("One way / Round trip", "I’m coming / Can’t
 * make it / Not sure yet"). 52 tall; each segment is at least 44. The chosen one is a white
 * pill with bold ink on a quiet track: the pill is the mark, so no tick is added (a tick
 * pushed "Can’t make it" onto two lines). Every option stays on one line, chosen or not; when
 * the text is large the options take a row each. Arrow keys move between them.
 */
export function Segmented({
  label,
  optional,
  hint,
  error,
  name,
  options,
  defaultValue,
  value,
  onChange,
  className,
}: FieldProps & {
  name: string;
  options: readonly SegmentOption[];
  defaultValue?: string;
  value?: string;
  onChange?: (value: string) => void;
  className?: string;
}) {
  const controlled = value !== undefined;
  const group = useId();
  return (
    <FieldFrame as="legend" label={label} optional={optional} hint={hint} error={error} className={className}>
      {() => (
        <div className="flex min-h-[52px] flex-wrap gap-1 rounded-[26px] bg-surface-3 p-1">
          {options.map((option) => (
            <label
              key={option.value}
              className="relative flex min-h-11 flex-[1_0_auto] cursor-pointer items-center justify-center rounded-pill px-2 text-center text-15 leading-[1.2] font-semibold whitespace-nowrap text-ink-2 has-checked:bg-surface has-checked:font-bold has-checked:text-ink has-checked:shadow-card has-focus-visible:outline-3 has-focus-visible:outline-offset-3 has-focus-visible:outline-focus has-disabled:cursor-not-allowed has-disabled:opacity-60"
            >
              <input
                type="radio"
                name={name}
                value={option.value}
                disabled={option.disabled}
                data-group={group}
                {...(controlled ? { checked: value === option.value } : { defaultChecked: defaultValue === option.value })}
                // Only a client component can pass onChange; without one nothing is attached,
                // so these also render from a server component.
                onChange={onChange ? () => onChange(option.value) : undefined}
                // a held choice stays chosen when the form is reset after a save
                ref={controlled && onChange ? heldThroughReset(value === option.value) : undefined}
                className="peer sr-only"
              />
              {/* data-mark: in a contrast theme the pill's fill is gone, and the chosen words take the highlight instead */}
              <span data-mark="" className="rounded-pill px-1">
                {option.label}
              </span>
            </label>
          ))}
        </div>
      )}
    </FieldFrame>
  );
}
