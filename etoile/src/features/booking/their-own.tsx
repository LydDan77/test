"use client";

import { Send } from "lucide-react";
import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { setTheirOwn, type OwnResult } from "./actions";

// Two small things for a booking somebody else will make: "Send this search to someone" (a
// link that opens the same search, already filled in), and "They'll book their own" for a
// household that buys its own flights.

/**
 * Hands the search to someone: the phone's own share sheet where there is one, the clipboard
 * otherwise. The link carries the search and nothing else: no name, no code, no price.
 */
export function SendSearch({ url, words, label = "Send this search" }: { url: string; /** "Flights to Orlando, Dec 19 to 27, already filled in:" */ words: string; label?: string }) {
  const [said, setSaid] = useState("");
  async function send() {
    try {
      if (typeof navigator.share === "function") {
        await navigator.share({ text: words, url });
        setSaid("");
        return;
      }
    } catch {
      // She closed the share sheet, or it is not allowed here: fall back to copying.
    }
    try {
      await navigator.clipboard.writeText(`${words} ${url}`);
      setSaid("Copied. Paste it into a text or an email.");
    } catch {
      setSaid(`We couldn’t copy it. Here is the link: ${url}`);
    }
  }
  return (
    <span className="flex max-w-full flex-col items-start gap-2">
      <Button kind="soft" icon={Send} onClick={send}>
        {label}
      </Button>
      <span role="status" className={said ? "text-15 [overflow-wrap:anywhere] text-ink-2" : "sr-only"}>
        {said}
      </span>
    </span>
  );
}

/** The buttons of "Booking their own?": mark it, send them the search, or take it back. The card around them is drawn by the server. */
export function TheirOwnButtons({ planId, kind, target, marked, share }: { planId: string; kind: string; target: string; marked: boolean; share: { url: string; words: string } | null }) {
  const [state, formAction, pending] = useActionState<OwnResult | null, FormData>(setTheirOwn, null);
  const failed = state && !state.ok ? state : null;
  const form = (own: boolean, words: string) => (
    <form action={formAction}>
      <input type="hidden" name="planId" value={planId} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="target" value={target} />
      <input type="hidden" name="own" value={own ? "1" : "0"} />
      <Button type="submit" kind="outline" busy={pending} busyLabel="One moment…">
        {words}
      </Button>
    </form>
  );
  return (
    <div className="flex max-w-full flex-col items-start gap-2">
      {marked ? (
        <>
          {share ? <SendSearch url={share.url} words={share.words} label="Send them this search" /> : null}
          {form(false, "We’ll book it after all")}
        </>
      ) : (
        form(true, "They’ll book their own")
      )}
      {failed ? (
        <p role="alert" className="text-15 text-ink">
          {failed.error}
        </p>
      ) : null}
    </div>
  );
}
