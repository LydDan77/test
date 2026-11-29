"use client";

import { Check, Copy, Share } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import { Problem } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import { MessageBlock } from "@/components/ui/people-parts";
import { markInvited } from "./actions";

// A household's message with "Share" and "Copy". The app sends nothing itself: Share opens the
// phone's own share sheet (so the words land in the chat she already uses), Copy puts them on
// the clipboard. Either way the household then counts as having been sent its link, which is
// what turns "Invite your guests" into "Dana and Chris have not replied" everywhere else.
//
// Where there is no share sheet (most computers), Share copies instead and says so.

const SHOWN_MS = 2400;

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

export function MessageToSend({
  planId,
  partyId,
  title,
  invite,
  nudge,
  kind,
  who,
  stacked = false,
  filled = false,
}: {
  planId: string;
  /** The household the message is for: it is marked as sent once the words have gone. */
  partyId: string;
  /** The plan's name, for the share sheet's heading. */
  title: string;
  /** The first message, link included. */
  invite: string;
  /** The shorter one for a household that already has its link. */
  nudge: string;
  /** Which of the two fits the household as this screen opened. */
  kind: "invite" | "nudge";
  /** Who it is for, for a screen reader: "Dana and Chris". */
  who: string;
  /** The household's own screen: a filled Share with Copy under it, both full width. */
  stacked?: boolean;
  /** The next household to send to on "Send the page": its Share is the screen's one filled button, and names them. */
  filled?: boolean;
}) {
  // The wording she was shown is the wording that stays while she is here: sending the
  // invitation marks the household as sent, and the words must not turn into a nudge under
  // her thumb. (The link inside them is always the current one.)
  const [wording] = useState(kind);
  const text = wording === "nudge" ? nudge : invite;
  const [said, setSaid] = useState<"idle" | "copied" | "shared" | "failed">("idle");
  const [, startTransition] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  function sent(how: "copied" | "shared" | "failed") {
    setSaid(how);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setSaid("idle"), SHOWN_MS);
    if (how === "failed") return;
    const form = new FormData();
    form.set("planId", planId);
    form.set("partyId", partyId);
    startTransition(async () => {
      await markInvited(null, form);
    });
  }

  async function copy() {
    sent((await copyText(text)) ? "copied" : "failed");
  }

  async function share() {
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title, text });
        sent("shared");
        return;
      } catch (error) {
        // She closed the sheet: that is an answer, not a failure, and nothing was sent.
        if (error instanceof DOMException && error.name === "AbortError") return;
        // Anything else (a browser that has the function but refuses): copy instead.
      }
    }
    await copy();
  }

  const copied = said === "copied";
  return (
    <MessageBlock
      label={`The words to send ${who}`}
      actions={
        <div className={stacked ? "flex w-full flex-col gap-2.5" : "flex flex-wrap gap-2.5"}>
          <Button kind={stacked || filled ? "primary" : "soft"} size={stacked ? "main" : "mid"} icon={Share} onClick={share} aria-label={filled ? undefined : `Share the message for ${who}`}>
            {filled ? `Share with ${who}` : "Share"}
          </Button>
          <Button kind={stacked ? "soft" : "outline"} size={stacked ? "main" : "mid"} icon={copied ? Check : Copy} onClick={copy} aria-label={`Copy the message for ${who}`}>
            {/* both labels share one cell, so the button keeps its width when the word changes */}
            <span className="grid">
              <span className={copied ? "invisible col-start-1 row-start-1" : "col-start-1 row-start-1"}>Copy</span>
              <span className={copied ? "col-start-1 row-start-1" : "invisible col-start-1 row-start-1"} aria-hidden={!copied || undefined}>
                Copied
              </span>
            </span>
          </Button>
          {/* Heard as well as seen. Never a toast: nothing was lit. */}
          <span role="status" className="sr-only">
            {copied ? `Copied. Paste it into a message to ${who}.` : said === "shared" ? `Shared with ${who}.` : ""}
          </span>
          {said === "failed" ? <Problem className="mt-0 w-full">We couldn’t copy that. Select the words above and copy them yourself.</Problem> : null}
        </div>
      }
    >
      {text}
    </MessageBlock>
  );
}
