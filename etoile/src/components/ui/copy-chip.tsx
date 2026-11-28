"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cx } from "./cx";

// The copy chip: one value the person may need to paste somewhere else (a confirmation code,
// an address, a flight number), with what it is. Tap it and it is copied; the chip says
// "Copied" with a tick for two seconds, and a screen reader hears it.
//
// Not drawn in DESIGN.md. Built from the parts that are: the quiet pill of a Change button
// (44 tall, 15px bold), the mono face for codes and addresses, a tick for done.
//
//   <CopyChip label="Confirmation" value="K7QX2M" mono />
//   <CopyChip label="Pick-up time" value="4:30 PM" />

const SHOWN_MS = 2000;

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the old way: clipboard access can be refused on a page without focus.
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const done = document.execCommand("copy");
    area.remove();
    return done;
  } catch {
    return false;
  }
}

export function CopyChip({
  label,
  value,
  mono = false,
  className,
}: {
  /** What the value is: "Confirmation". Read out as "Copy confirmation". */
  label: string;
  /** What is shown and copied. */
  value: string;
  /** A code or a web address: shown in the mono face. */
  mono?: boolean;
  className?: string;
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  async function copy() {
    const done = await copyText(value);
    setState(done ? "copied" : "failed");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), SHOWN_MS);
  }

  const Icon = state === "copied" ? Check : Copy;
  return (
    <span className={cx("inline-flex max-w-full", className)}>
      <button
        type="button"
        onClick={copy}
        aria-label={`Copy ${label.toLowerCase()}: ${value}`}
        className="inline-flex min-h-11 max-w-full items-center gap-2.5 rounded-pill bg-surface-2 py-1.5 pr-1.5 pl-4 text-left text-15 text-ink motion:transition-transform motion:duration-[160ms] motion:ease-out motion:active:scale-[0.97]"
      >
        <span className="flex min-w-0 flex-col leading-[1.25]">
          <span className="text-13 font-semibold text-ink-2">{label}</span>
          <span className={cx("font-bold [overflow-wrap:anywhere]", mono && "font-code font-medium tracking-[0.04em]")}>{value}</span>
        </span>
        <span className="ml-auto inline-flex min-h-8 flex-none items-center gap-1.5 rounded-pill bg-surface px-3 text-13 font-bold">
          <Icon className="size-4 flex-none" strokeWidth={state === "copied" ? 2.8 : 2} aria-hidden="true" />
          <span className="min-w-[3.1rem]">{state === "copied" ? "Copied" : "Copy"}</span>
        </span>
      </button>
      {/* Heard as well as seen. Outside the button, whose own name is fixed by its label. */}
      <span role="status" className="sr-only">
        {state === "copied" ? `${label} copied.` : state === "failed" ? `We couldn’t copy that. Select it and copy it yourself: ${value}` : ""}
      </span>
    </span>
  );
}
