"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { cx } from "./cx";
import { SheetPaper } from "./sheet-paper";

// A sheet (DESIGN.md section 7): one question, asked over the screen. On a phone it rises from
// the bottom over a veil; from 960 wide it is a dialog in the middle of the screen. A kicker,
// the question in the moment face at 32px, one sentence, then at most three answers. The likely
// answer is first and filled with ink. No picture, no star.
//
// It is a modal dialog: focus moves in (to the first answer), is held there, and returns to the
// button that opened it. Escape and the veil close it. The page behind does not scroll.
//
// The sheet itself is a client component (it is opened by something pressed); its answers are
// in ./sheet-paper, which a server component can render too.
//
//   import { Sheet } from "@/components/ui/sheet";
//   import { Answer } from "@/components/ui/sheet-paper";
//
//   const [open, setOpen] = useState(false);
//   <Sheet open={open} onClose={() => setOpen(false)} kicker="Welcome back from Kayak"
//     title="Did you book it?" sub="Tell us how it went and we'll take it from here.">
//     <Answer likely icon={Check} title="Yes, I booked it" sub="Next: paste the confirmation" onClick={…} />
//     <Answer icon={Search} title="Still looking" sub="We'll keep your search ready" onClick={…} />
//     <Answer icon={Undo2} title="Not this one" sub="Try Expedia or Turo instead" onClick={…} />
//   </Sheet>

export function Sheet({
  open,
  onClose,
  kicker,
  title,
  sub,
  className,
  children,
}: {
  open: boolean;
  /** Called when the person closes it: Escape, the veil, or the browser's back gesture for dialogs. */
  onClose: () => void;
  /** A quiet line above the question: "Welcome back from Kayak". */
  kicker?: ReactNode;
  /** The question: "Did you book it?" */
  title: ReactNode;
  /** One sentence under it. */
  sub?: ReactNode;
  className?: string;
  /** The answers (at most three <Answer>), or a short form. */
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const subId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (!open) {
      if (dialog.open) dialog.close();
      return;
    }
    // showModal() traps focus, makes the rest of the page inert, and remembers what had focus
    // so that close() can give it back.
    if (!dialog.open) dialog.showModal();
    const root = document.documentElement;
    root.setAttribute("data-sheet-open", "");
    return () => {
      root.removeAttribute("data-sheet-open");
      if (dialog.open) dialog.close();
    };
  }, [open]);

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
      // The dialog fills the screen and is itself the veil: a press that lands on it, and not
      // on the paper inside it, closes the sheet.
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className={cx(
        "fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none items-end justify-center overflow-hidden bg-veil p-0 text-ink backdrop:bg-transparent open:flex motion:animate-veil rail:items-center rail:p-6",
      )}
    >
      <SheetPaper kicker={kicker} title={title} sub={sub} titleId={titleId} subId={subId} className={className}>
        {children}
      </SheetPaper>
    </dialog>
  );
}
