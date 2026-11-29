"use client";

import { Check, Download, Send, Share } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button, ButtonPair, RoundButton } from "@/components/ui/button";
import { markHeadsUpDone } from "@/features/heads-up/actions";

// "Send it to the family": the one button of Your sky (DESIGN.md section 7, "Your sky").
//
// What it sends is the keepsake: one picture, 1080 by 1350, the kept figure with everyone's
// name on that place's sky (keepsake.png). The app sends nothing itself; it hands the picture
// to her:
//
//   - where the browser can share a file (a phone), one press opens the phone's own share
//     sheet with the picture and a line to go with it, so it lands in the family chat she
//     already uses;
//   - where it cannot (most computers), the button says what it does instead, "Save the
//     picture", and a second one beside it copies the line to go with it.
//
// The picture is served at /plans/<id>/keepsake as an SVG with its typefaces inside it, to the
// plan's owner only. A messaging app wants a PNG, so the browser draws it once on a canvas.
// That is done a moment after the screen opens, not when the button is pressed: a share sheet
// only opens straight from a press.
//
//   <SendKeepsake src="/plans/abc/keepsake" title="Hartley Family Christmas" label="Send it to the family"
//     line="Hartley Family Christmas. Orlando, Florida · Dec 19–27, 2026. Nine of us." fileName="hartley-family-christmas.png" />
//   <SendKeepsake corner … />        the round glass button in the corner of Your sky: "only if she asks"

const SIZE = { width: 1080, height: 1350 } as const;
const SHOWN_MS = 2400;

/* ---------- can this browser hand a picture to the share sheet? ---------- */

let canShare: boolean | null = null;
function canShareFiles(): boolean {
  if (canShare !== null) return canShare;
  try {
    const probe = new File([new Blob(["."], { type: "image/png" })], "keepsake.png", { type: "image/png" });
    canShare = typeof navigator.share === "function" && typeof navigator.canShare === "function" && navigator.canShare({ files: [probe] });
  } catch {
    canShare = false;
  }
  return canShare;
}
const never = () => () => {};

/* ---------- the picture, as a PNG ---------- */

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function drawPng(src: string): Promise<Blob> {
  const response = await fetch(src, { credentials: "same-origin", headers: { accept: "image/svg+xml" } });
  if (!response.ok) throw new Error(`The picture answered ${response.status}`);
  const url = URL.createObjectURL(new Blob([await response.text()], { type: "image/svg+xml" }));
  try {
    const image = new Image();
    image.decoding = "async";
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = SIZE.width;
    canvas.height = SIZE.height;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("No canvas to draw on");
    context.drawImage(image, 0, 0, SIZE.width, SIZE.height);
    // The picture carries its own typefaces. Some browsers are still reading them on the first
    // pass and draw the names in a stand-in face: give them a moment and draw it once more.
    await wait(160);
    context.clearRect(0, 0, SIZE.width, SIZE.height);
    context.drawImage(image, 0, 0, SIZE.width, SIZE.height);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("The picture could not be drawn"))), "image/png"));
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** One drawing per picture, however many buttons offer it (the white one and the one in the corner). */
const pictures = new Map<string, Promise<Blob>>();
function pictureOf(src: string): Promise<Blob> {
  let drawing = pictures.get(src);
  if (!drawing) {
    drawing = drawPng(src).catch((error: unknown) => {
      pictures.delete(src); // let the next press try again
      throw error;
    });
    pictures.set(src, drawing);
  }
  return drawing;
}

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

/* ---------- the button ---------- */

/** A button's words, and what it says for a moment after it worked. Both share one cell, so the button keeps its width. */
function Swap({ said, children }: { said: string | null; children: string }) {
  return (
    <span className="grid justify-items-center">
      <span className={said ? "invisible col-start-1 row-start-1" : "col-start-1 row-start-1"} aria-hidden={said ? true : undefined}>
        {children}
      </span>
      <span className={said ? "col-start-1 row-start-1" : "invisible col-start-1 row-start-1"} aria-hidden={said ? undefined : true}>
        {said ?? ""}
      </span>
    </span>
  );
}

export type SendKeepsakeProps = {
  /** The picture: `/plans/<id>/keepsake`. */
  src: string;
  /** The plan's name, for the share sheet's heading. */
  title: string;
  /** A line to go with the picture. */
  line: string;
  /** What the saved file is called: "hartley-family-christmas.png". */
  fileName: string;
  /** "Send it to the family", "Send it to the team". */
  label: string;
  /** The round glass button in the corner of the bar, instead of the white main button. */
  corner?: boolean;
  /** In the week after the trip: the Heads up note to put away once the picture has been handed over. */
  done?: { key: string; bucket: string };
};

type Said = { kind: "status" | "alert"; text: string } | null;

export function SendKeepsake({ src, title, line, fileName, label, corner = false, done }: SendKeepsakeProps) {
  // On the server, and until the page is live, it is the phone's button: most people are on one.
  const shares = useSyncExternalStore(never, canShareFiles, () => true);
  const [refused, setRefused] = useState(false);
  const [busy, setBusy] = useState<"picture" | null>(null);
  const [said, setSaid] = useState<Said>(null);
  const [ticked, setTicked] = useState<"save" | "copy" | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const ready = useCallback((): Promise<Blob> => pictureOf(src), [src]);

  // Draw it a moment after the screen opens, so a press can go straight to the share sheet.
  useEffect(() => {
    const soon = setTimeout(() => void ready().catch(() => {}), 700);
    return () => clearTimeout(soon);
  }, [ready]);

  function tick(which: "save" | "copy") {
    setTicked(which);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setTicked(null), SHOWN_MS);
  }

  /** The note in Heads up says "you can send its picture": once she has, it can go. */
  function putNoteAway() {
    if (!done) return;
    const form = new FormData();
    form.set("key", done.key);
    form.set("bucket", done.bucket);
    void markHeadsUpDone(null, form).catch(() => {});
  }

  async function png(): Promise<File | null> {
    setBusy("picture");
    setSaid(null);
    try {
      return new File([await ready()], fileName, { type: "image/png" });
    } catch {
      setSaid({ kind: "alert", text: "We couldn’t make the picture just now. The trip is safe in your sky. Try again in a moment." });
      return null;
    } finally {
      setBusy(null);
    }
  }

  async function send() {
    const file = await png();
    if (!file) return;
    try {
      await navigator.share({ files: [file], title, text: line });
      setSaid({ kind: "status", text: "Done. You can send it again any time." });
      putNoteAway();
    } catch (error) {
      // She closed the sheet: that is an answer, not a failure.
      if (error instanceof DOMException && error.name === "AbortError") return;
      // The phone would not open its sheet for a picture: offer to save it instead.
      setRefused(true);
      setSaid({ kind: "status", text: "Your phone wouldn’t open its share sheet. Save the picture and send it yourself." });
    }
  }

  async function save() {
    const file = await png();
    if (!file) return;
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    tick("save");
    setSaid({ kind: "status", text: `Saved as ${fileName}. Send it from your messages or your email.` });
    putNoteAway();
  }

  async function copy() {
    const copied = await copyText(line);
    if (copied) tick("copy");
    setSaid(copied ? { kind: "status", text: `Copied: “${line}” Paste it with the picture.` } : { kind: "alert", text: `We couldn’t copy that. The words are: “${line}”` });
  }

  const sharing = shares && !refused;
  const words = said ? (
    // Heard as well as seen. Never a toast: nothing was lit.
    <p role={said.kind} className={corner ? "sr-only" : undefined}>
      {said.text}
    </p>
  ) : null;

  if (corner) {
    return (
      <>
        {sharing ? (
          <RoundButton kind="glass" icon={Share} label="Share this picture" onClick={send} aria-busy={busy ? true : undefined} />
        ) : (
          <RoundButton kind="glass" icon={ticked === "save" ? Check : Download} label="Save this picture" onClick={save} aria-busy={busy ? true : undefined} />
        )}
        {words}
      </>
    );
  }

  return (
    <>
      {sharing ? (
        // the words it shows while the picture is drawn are shorter than its own, so the icon stays beside them
        <Button kind="light" size="main" icon={Send} onClick={send} busy={busy === "picture"} busyLabel="One moment…">
          {label}
        </Button>
      ) : (
        <ButtonPair>
          <Button kind="light" size="pair" onClick={save} busy={busy === "picture"} busyLabel="One moment…">
            <Swap said={ticked === "save" ? "Saved" : null}>Save the picture</Swap>
          </Button>
          <Button kind="glass" size="pair" onClick={copy}>
            <Swap said={ticked === "copy" ? "Copied" : null}>Copy the words</Swap>
          </Button>
        </ButtonPair>
      )}
      {words}
    </>
  );
}
