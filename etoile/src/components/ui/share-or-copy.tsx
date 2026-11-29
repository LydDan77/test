"use client";

import { Check, Send, Share } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button, type ButtonKind, type ButtonSize } from "./button";

// A button that sends something on to other people: a page's address, or a short message
// ("We're leaving home at 9:30 AM…"). On a phone it opens the phone's own share sheet, so it
// lands in the family chat she already uses. Where there is no share sheet (most computers) it
// copies the same words instead, and says so on the button for two seconds.
//
// Not drawn in DESIGN.md as a part of its own: it is the system's <Button> with one behaviour.
// The drawn buttons it stands behind are "Share" on the family's page card and "Tell everyone:
// 9:30" on travel day's plate. See it at /dev/kit/home.
//
//   <ShareOrCopyButton icon="share" path="/hartley-christmas" title="Hartley Family Christmas">Share</ShareOrCopyButton>
//   <ShareOrCopyButton kind="light" size="main" icon="send" title="…" text="We're leaving home at 9:30 AM.">
//     Tell everyone: 9:30
//   </ShareOrCopyButton>
//
// It is a client component, so the icon is chosen by name (a function cannot cross from a
// server component).

const SHOWN_MS = 2400;
const ICONS = { share: Share, send: Send } as const;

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

export type ShareOrCopyProps = {
  /** What is being shared, for the share sheet's heading: the plan's name. */
  title: string;
  /** A message to send, when there is one: "We're leaving home at 9:30 AM for our 11:45 AM flight." */
  text?: string;
  /** A page of this site to send, as a path: "/hartley-christmas". Its full address is worked out in the browser. */
  path?: string;
  /** What the button says for two seconds after copying. Keep it about as long as the button's own words. */
  copied?: string;
  kind?: ButtonKind;
  size?: ButtonSize;
  /** A `main` button with room around it (Home's plate from 960 wide). */
  roomy?: boolean;
  /** Full width at `mid` size. */
  block?: boolean;
  icon?: keyof typeof ICONS;
  className?: string;
  /** The words on the button: what will happen ("Share", "Tell everyone: 9:30"). */
  children: ReactNode;
};

export function ShareOrCopyButton({ title, text, path, copied, kind = "soft", size = "mid", roomy, block, icon = "share", className, children }: ShareOrCopyProps) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const copiedWords = copied ?? "Copied";

  async function send() {
    const url = path ? new URL(path, window.location.origin).href : undefined;
    const words = [text, url].filter(Boolean).join(" ");
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title, ...(text ? { text } : {}), ...(url ? { url } : {}) });
        return;
      } catch (error) {
        // She closed the sheet: that is an answer, not a failure.
        if (error instanceof DOMException && error.name === "AbortError") return;
        // Anything else (a browser that has the function but refuses): copy instead.
      }
    }
    const done = await copyText(words);
    setState(done ? "copied" : "failed");
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), SHOWN_MS);
  }

  const said = state !== "idle";
  return (
    <>
      <Button kind={kind} size={size} roomy={roomy} block={block} icon={state === "copied" ? Check : ICONS[icon]} onClick={send} className={className}>
        {/* both labels share one cell, so the button keeps its width when the words change; they start where the icon ends */}
        <span className="grid justify-items-start text-left">
          <span className={said ? "invisible col-start-1 row-start-1" : "col-start-1 row-start-1"} aria-hidden={said || undefined}>
            {children}
          </span>
          <span className={said ? "col-start-1 row-start-1" : "invisible col-start-1 row-start-1"} aria-hidden={!said || undefined}>
            {state === "failed" ? "Couldn’t copy it" : copiedWords}
          </span>
        </span>
      </Button>
      {/* Heard as well as seen; a failure says what to do instead. Never a toast: nothing was lit. */}
      <span role="status" className="sr-only">
        {state === "copied" ? (path && !text ? "Link copied." : "Copied, ready to paste.") : ""}
      </span>
      {state === "failed" ? (
        <span role="alert" className="sr-only">
          We couldn’t copy that. {path ? "Open the page and copy its address from the browser." : "Select the words and copy them yourself."}
        </span>
      ) : null}
    </>
  );
}
