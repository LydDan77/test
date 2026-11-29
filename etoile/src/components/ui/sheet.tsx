"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { firstFocusable, focusHeading, focusIsNowhere, focusShowingHeading, isShown } from "@/components/shell/focus";
import { cx } from "./cx";
import { SheetPaper } from "./sheet-paper";

// A sheet (DESIGN.md section 7): one question, asked over the screen. On a phone it rises from
// the bottom over a veil; from 960 wide it is a dialog in the middle of the screen. A kicker,
// the question in the moment face at 32px, one sentence, then at most three answers. The likely
// answer is first and filled with ink. No picture, no star.
//
// It is a modal dialog: the keyboard moves in, is held there, and returns to the button that
// opened it (or, when that button is gone, to the page's heading). The page behind does not
// scroll. Three ways out without answering: the round Close button in its corner, Escape, and
// the veil.
//
// Where the keyboard starts (`focus`):
//
//   "title"  (the default) on the question itself. Nothing can be pressed there, so a second
//            press of Enter, or a key held a little long, answers nothing. Use it for every
//            question that removes or ends something ("Delete this plan for good?"), and for
//            a sheet that holds a form.
//   "first"  on the first answer, the likely one. Only for a question whose first answer does
//            no harm ("Did you book it?", "Got it").
//
// A double press that opens the sheet never also answers it: the second click of a double
// click is ignored for half a second after it opens.
//
// The sheet itself is a client component (it is opened by something pressed); its answers are
// in ./sheet-paper, which a server component can render too.
//
//   import { Sheet } from "@/components/ui/sheet";
//   import { Answer } from "@/components/ui/sheet-paper";
//
//   const [open, setOpen] = useState(false);
//   <Sheet open={open} onClose={() => setOpen(false)} focus="first" kicker="Welcome back from Kayak"
//     title="Did you book it?" sub="Tell us how it went and we'll take it from here.">
//     <Answer likely icon={Check} title="Yes, I booked it" sub="Next: paste the confirmation" onClick={…} />
//     <Answer icon={Search} title="Still looking" sub="We'll keep your search ready" onClick={…} />
//     <Answer icon={Undo2} title="Not this one" sub="Try Expedia or Turo instead" onClick={…} />
//   </Sheet>
//
//   <Sheet open={open} onClose={() => setOpen(false)} title="Remove the minivan?" sub="This can't be undone.">
//     <Answer likely icon={Trash2} title="Yes, remove it" onClick={…} />
//     <Answer icon={Undo2} title="Keep it" sub="Nothing changes" onClick={() => setOpen(false)} />
//   </Sheet>

/** For this long after it opens, a sheet ignores the second click of a double click. */
const DOUBLE_PRESS_MS = 500;

export function Sheet({
  open,
  onClose,
  kicker,
  title,
  sub,
  focus = "title",
  className,
  children,
}: {
  open: boolean;
  /** Called when the person closes it: the Close button, Escape, the veil, or the browser's back gesture for dialogs. */
  onClose: () => void;
  /** A quiet line above the question: "Welcome back from Kayak". */
  kicker?: ReactNode;
  /** The question: "Did you book it?" */
  title: ReactNode;
  /** One sentence under it. */
  sub?: ReactNode;
  /**
   * Where the keyboard starts: on the question (`title`, the default: safe for a question that
   * removes something) or on the first answer (`first`: only when that answer does no harm).
   */
  focus?: "title" | "first";
  className?: string;
  /** The answers (at most three <Answer>), or a short form. */
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const openedAt = useRef(0);
  const titleId = useId();
  const subId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (!open) {
      if (dialog.open) dialog.close();
      return;
    }
    const opener = document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
    const heading = dialog.querySelector<HTMLElement>("[data-sheet-title]");
    // (chosen before it opens, while nothing in it is drawn yet)
    const start = (focus === "first" ? firstFocusable(dialog.querySelector("[data-sheet-body]"), { drawn: false }) : null) ?? heading;
    // showModal() traps focus, makes the rest of the page inert, and remembers what had focus
    // so that close() can give it back. It puts the keyboard on the element marked autofocus.
    start?.setAttribute("autofocus", "");
    if (!dialog.open) dialog.showModal();
    start?.removeAttribute("autofocus");
    if (start && document.activeElement !== start) {
      if (start === heading) focusHeading(heading);
      else start.focus({ preventScroll: true });
    }
    openedAt.current = performance.now();
    const root = document.documentElement;
    root.setAttribute("data-sheet-open", "");
    return () => {
      root.removeAttribute("data-sheet-open");
      if (dialog.open) dialog.close();
      // close() gives the keyboard back to what opened the sheet. When that is gone (the row
      // was removed, the button replaced), the keyboard goes to the page's heading instead of
      // being left on nothing.
      requestAnimationFrame(() => {
        if (!focusIsNowhere()) return;
        if (isShown(opener) && !opener.matches(":disabled")) opener.focus({ preventScroll: true });
        else focusShowingHeading();
      });
    };
  }, [open, focus]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      aria-describedby={sub ? subId : undefined}
      // Escape: the dialog asks to close; the owner's state decides.
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      // A double press on the button that opens the sheet: its second click lands on the
      // sheet (on the veil, or on an answer rising under the pointer). It answers nothing.
      onClickCapture={(event) => {
        if (event.detail > 1 && performance.now() - openedAt.current < DOUBLE_PRESS_MS) {
          event.preventDefault();
          event.stopPropagation();
        }
      }}
      // The dialog fills the screen and is itself the veil: a press that lands on it, and not
      // on the paper inside it, closes the sheet.
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className={cx(
        "fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none items-end justify-center overflow-hidden bg-veil p-0 text-ink backdrop:bg-transparent open:flex motion:animate-veil rail:items-center rail:p-6",
      )}
    >
      <SheetPaper kicker={kicker} title={title} sub={sub} titleId={titleId} subId={subId} onClose={onClose} className={className}>
        {children}
      </SheetPaper>
    </dialog>
  );
}
