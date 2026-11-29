"use client";

import { Check, Undo2 } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useActionState, useState, type ReactNode } from "react";
import { Problem } from "@/components/ui/asides";
import { Button, type ButtonKind, type ButtonSize } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { Answer } from "@/components/ui/sheet-paper";
import { useToast } from "@/components/ui/toast";
import {
  archivePlan,
  deletePlan,
  duplicatePlan,
  removeExamplePlan,
  restoreExamplePlan,
  restorePlan,
  setTaskDone,
  type PlanRemovedResult,
  type PlanResult,
  type TaskDoneResult,
} from "./actions";

// The buttons of a plan's own screens that change something: each is one small form around one
// server action. They say what will happen, show what is happening while it does ("Putting it
// away…", never a spinner), and say a failure as a sentence under the button.

type Look = { kind?: ButtonKind; size?: ButtonSize; block?: boolean };

/** "Mark done" on a to-do that is one of the things left. Good news: a star comes on, so it is said in a toast. */
export function MarkDoneButton({ planId, taskId, said, kind = "soft", children }: { planId: string; taskId: string; /** The toast: "Done. 8 things left." */ said: string; kind?: ButtonKind; children: ReactNode }) {
  const toast = useToast();
  const [state, formAction, pending] = useActionState<TaskDoneResult | null, FormData>(async (prev, formData) => {
    const result = await setTaskDone(prev, formData);
    if (result.ok) toast(said);
    return result;
  }, null);
  return (
    <form action={formAction} className="min-w-0">
      <input type="hidden" name="planId" value={planId} />
      <input type="hidden" name="taskId" value={taskId} />
      <input type="hidden" name="done" value="true" />
      <Button type="submit" kind={kind} icon={Check} busy={pending} busyLabel="Saving…">
        {children}
      </Button>
      {state && !state.ok ? <Problem>{state.error}</Problem> : null}
    </form>
  );
}

/** "Bring it back": a plan that was put away returns to Trips and to Home. */
export function BringBackButton({ planId, kind = "soft", size = "mid", block, children = "Bring it back" }: Look & { planId: string; children?: ReactNode }) {
  const [state, formAction, pending] = useActionState<PlanResult | null, FormData>(restorePlan, null);
  return (
    <form action={formAction} className={block || size === "main" ? "w-full" : "min-w-0"}>
      <input type="hidden" name="planId" value={planId} />
      <Button type="submit" kind={kind} size={size} block={block} icon={Undo2} busy={pending} busyLabel="Bringing it back…">
        {children}
      </Button>
      {state && !state.ok ? <Problem>{state.error}</Problem> : null}
    </form>
  );
}

/** "Put it away": the plan leaves Trips and Home. Nothing is deleted, and the same screen then offers to bring it back. */
export function PutAwayButton({ planId, kind = "soft", size = "mid", block, children = "Put it away" }: Look & { planId: string; children?: ReactNode }) {
  const [state, formAction, pending] = useActionState<PlanResult | null, FormData>(archivePlan, null);
  return (
    <form action={formAction} className={block || size === "main" ? "w-full" : "min-w-0"}>
      <input type="hidden" name="planId" value={planId} />
      <Button type="submit" kind={kind} size={size} block={block} busy={pending} busyLabel="Putting it away…">
        {children}
      </Button>
      {state && !state.ok ? <Problem>{state.error}</Problem> : null}
    </form>
  );
}

/** "Make a copy": the same plan again, with no dates, and straight to the question of what to call it (finding F49). */
export function CopyPlanButton({ planId, kind = "soft", size = "mid", block, children = "Make a copy" }: Look & { planId: string; children?: ReactNode }) {
  const router = useRouter();
  const [gone, setGone] = useState(false);
  const [state, formAction, pending] = useActionState<PlanResult | null, FormData>(async (prev, formData) => {
    const result = await duplicatePlan(prev, formData);
    if (result.ok) {
      // The button stays busy until the copy is showing. It opens on its name: a copy is
      // called "…, next time" only until she says what it is.
      setGone(true);
      router.push(`/plans/${result.planId}/settings?change=name` as Route);
    }
    return result;
  }, null);
  return (
    <form action={formAction} className={block || size === "main" ? "w-full" : "min-w-0"}>
      <input type="hidden" name="planId" value={planId} />
      <Button type="submit" kind={kind} size={size} block={block} busy={pending || gone} busyLabel="Making a copy…">
        {children}
      </Button>
      {state && !state.ok ? <Problem>{state.error}</Problem> : null}
    </form>
  );
}

/** "Bring back the example", for someone who removed it: it returns to Trips and opens. */
export function BringBackExampleButton({ kind = "soft", size = "main", block, children = "Bring back the example" }: Look & { children?: ReactNode }) {
  const router = useRouter();
  const [gone, setGone] = useState(false);
  const [state, formAction, pending] = useActionState<PlanResult | null, FormData>(async (prev, formData) => {
    const result = await restoreExamplePlan(prev, formData);
    if (result.ok) {
      setGone(true);
      router.push(`/plans/${result.planId}` as Route);
    }
    return result;
  }, null);
  return (
    <form action={formAction} className={block || size === "main" ? "w-full" : "min-w-0"}>
      <Button type="submit" kind={kind} size={size} block={block} busy={pending || gone} busyLabel="Bringing it back…">
        {children}
      </Button>
      {state && !state.ok ? <Problem>{state.error}</Problem> : null}
    </form>
  );
}

/**
 * One question asked over the screen before something goes away for good. The likely answer
 * comes first and is the form's own button; the other answer closes the sheet and changes nothing.
 */
function GoneSheet({
  open,
  onClose,
  kicker,
  title,
  sub,
  yes,
  yesSub,
  busy,
  busyWords,
  no,
  noSub,
  action,
  failed,
  children,
}: {
  open: boolean;
  onClose: () => void;
  kicker: string;
  title: string;
  sub: ReactNode;
  yes: string;
  yesSub: string;
  busy: boolean;
  /** What the first answer says while it is working: "Removing it…". */
  busyWords: string;
  no: string;
  noSub: string;
  action: (formData: FormData) => void;
  failed: string | null;
  /** The form's hidden fields. */
  children?: ReactNode;
}) {
  return (
    <Sheet open={open} onClose={onClose} kicker={kicker} title={title} sub={sub}>
      <form action={action} className="flex flex-col gap-2.5">
        {children}
        <input type="hidden" name="leave" value="trips" />
        <Answer likely type="submit" icon={Check} title={busy ? busyWords : yes} sub={yesSub} aria-busy={busy || undefined} />
        <Answer icon={Undo2} title={no} sub={noSub} onClick={onClose} />
        {failed ? <Problem>{failed}</Problem> : null}
      </form>
    </Sheet>
  );
}

/** "Remove the example", with one confirmation. The example can be brought back from Trips. */
export function RemoveExampleButton({ title, kind = "soft", size = "mid", block }: Look & { /** The example's name. */ title: string }) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState<PlanRemovedResult | null, FormData>(removeExamplePlan, null);
  return (
    <>
      <Button kind={kind} size={size} block={block} onClick={() => setOpen(true)}>
        Remove the example
      </Button>
      <GoneSheet
        open={open}
        onClose={() => setOpen(false)}
        kicker="The example"
        title="Remove the example?"
        sub={`${title} and everything in it leaves your trips. You can bring it back later from Trips.`}
        yes="Yes, remove it"
        yesSub="It leaves Trips and Home"
        no="Keep it"
        noSub="Nothing changes"
        busy={pending}
        busyWords="Removing it…"
        action={formAction}
        failed={state && !state.ok ? state.error : null}
      />
    </>
  );
}

/** "Delete this plan", behind a sheet that says exactly what will be lost. There is no undo. */
export function DeletePlanButton({ planId, title, losing, kind = "outline", size = "mid", block }: Look & { planId: string; title: string; /** What goes with it, as one sentence: "9 people and their replies, 4 bookings, …". */ losing: string }) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState<PlanRemovedResult | null, FormData>(deletePlan, null);
  return (
    <>
      <Button kind={kind} size={size} block={block} onClick={() => setOpen(true)}>
        Delete this plan
      </Button>
      <GoneSheet
        open={open}
        onClose={() => setOpen(false)}
        kicker={title}
        title="Delete this plan for good?"
        sub={
          <>
            This removes {losing}. <strong className="text-ink">It cannot be undone.</strong> To hide it without losing anything, put it away instead.
          </>
        }
        yes="Yes, delete it"
        yesSub="Everything in it is removed"
        no="Keep it"
        noSub="Nothing changes"
        busy={pending}
        busyWords="Deleting it…"
        action={formAction}
        failed={state && !state.ok ? state.error : null}
      >
        <input type="hidden" name="planId" value={planId} />
      </GoneSheet>
    </>
  );
}
