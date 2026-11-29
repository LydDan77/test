"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, type ButtonKind, type ButtonSize } from "./button";
import { cx } from "./cx";

// The copy block: words to carry somewhere else exactly as they are (what to write on a label,
// a note to a host), shown whole with their line breaks kept, and one button under them that
// copies them. The button says "Copied" with a tick for two seconds, and a screen reader hears
// it. Nothing is ever cut: a long line wraps, a long word breaks.
//
// Not drawn in DESIGN.md. Built from parts that are: the quiet block of a message
// (<MessageBlock>), the copy chip's tick and its two seconds, the system's <Button>.
// See it at /dev/kit/send-ahead.
//
//   <CopyBlock label="The label" text={label.text} lines copy="Copy the label" />
//   <CopyBlock label="A note to your host" text={note} copy="Copy the note" actions={<MailButton … />} />
//
// <CopyChip> is for one short value with its name (a code, a date); this is for several lines.
// The app sends nothing itself: the words are hers to paste.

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

export function CopyBlock({
  label,
  text,
  lines = false,
  copy = "Copy",
  copied = "Copied",
  kind = "soft",
  size = "mid",
  actions,
  className,
}: {
  /** What the words are, for a screen reader: "The label", "A note to your host". */
  label: string;
  /** What is shown and copied, line breaks and all. */
  text: string;
  /** Each line stands alone in bold, as it is written on a box (a label). Without it the words read as a message. */
  lines?: boolean;
  /** The button's words: what will be copied ("Copy the label"). */
  copy?: ReactNode;
  /** What it says for two seconds afterwards. Keep it about as long as `copy`. */
  copied?: ReactNode;
  kind?: ButtonKind;
  size?: ButtonSize;
  /** More buttons beside the copy button: "Open in mail". */
  actions?: ReactNode;
  className?: string;
}) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  async function run() {
    const done = await copyText(text);
    setState(done ? "copied" : "failed");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), SHOWN_MS);
  }

  const said = state !== "idle";
  return (
    <div className={cx("w-full min-w-0", className)}>
      <blockquote
        aria-label={label}
        className={cx("rounded-chip bg-surface-2 px-4 py-3.5 text-17 text-ink [overflow-wrap:anywhere]", lines ? "leading-[1.5] font-bold" : "leading-[1.42] whitespace-pre-line")}
      >
        {lines
          ? text.split("\n").map((line, index) => (
              <span key={index} className="block">
                {line}
              </span>
            ))
          : text}
      </blockquote>
      <div className="mt-3 flex flex-wrap gap-2.5">
        <Button kind={kind} size={size} icon={state === "copied" ? Check : Copy} onClick={run}>
          {/* both labels share one cell, so the button keeps its width when the words change */}
          <span className="grid justify-items-start text-left">
            <span className={cx("col-start-1 row-start-1", said && "invisible")} aria-hidden={said || undefined}>
              {copy}
            </span>
            <span className={cx("col-start-1 row-start-1", !said && "invisible")} aria-hidden={!said || undefined}>
              {state === "failed" ? "Couldn’t copy it" : copied}
            </span>
          </span>
        </Button>
        {actions}
      </div>
      {/* Heard as well as seen. A failure says what to do instead; it is never a toast. */}
      <span role="status" className="sr-only">
        {state === "copied" ? `${label} copied, ready to paste.` : ""}
      </span>
      {state === "failed" ? (
        <span role="alert" className="sr-only">
          We couldn’t copy that. Select the words and copy them yourself.
        </span>
      ) : null}
    </div>
  );
}
