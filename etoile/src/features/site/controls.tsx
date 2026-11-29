"use client";

import { ArrowDownToLine, ArrowUpFromLine, Check, Undo2 } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useActionState, useOptimistic, useState, useTransition } from "react";
import { Problem } from "@/components/ui/asides";
import { Button, ChangeButton } from "@/components/ui/button";
import { Segmented, Switch } from "@/components/ui/choice-inputs";
import { SwitchList } from "@/components/ui/page-parts";
import { Sheet } from "@/components/ui/sheet";
import { Answer } from "@/components/ui/sheet-paper";
import type { ActionResult } from "@/lib/action";
import { putPageUp, setSectionAudience, setSectionShown, setTakeDownDay, setWhoShows, takePageDown } from "./actions";

// The Share page tool's small controls: the ones that take effect the moment they are pressed
// (a switch, "Put the page up"). Each sends one server action and shows what went wrong, if
// anything did, as a sentence beside itself.

function send(action: (prev: ActionResult | null, formData: FormData) => Promise<ActionResult>, fields: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return action(null, data);
}

export type PartRow = { type: string; name: string; sub: string; enabled: boolean };

/** "What should the family see?": each part of the page as a row with a switch. */
export function PartSwitches({ planId, rows, labelledBy }: { planId: string; rows: readonly PartRow[]; labelledBy: string }) {
  const [, startTransition] = useTransition();
  const [shown, setShown] = useOptimistic(rows, (current, change: { type: string; enabled: boolean }) => current.map((row) => (row.type === change.type ? { ...row, enabled: change.enabled } : row)));
  const [failed, setFailed] = useState<string | null>(null);

  function flip(type: string, enabled: boolean) {
    startTransition(async () => {
      setShown({ type, enabled });
      const result = await send(setSectionShown, { planId, type, enabled: enabled ? "1" : "0" });
      setFailed(result.ok ? null : result.error);
    });
  }

  return (
    <>
      <SwitchList aria-labelledby={labelledBy}>
        {shown.map((row) => (
          <Switch key={row.type} name={row.type} label={row.name} sub={row.sub} checked={row.enabled} onChange={(event) => flip(row.type, event.target.checked)} />
        ))}
      </SwitchList>
      {failed ? <Problem>{failed}</Problem> : null}
    </>
  );
}

/** Who may see one part: a pill that flips it between "anyone with the address" and "only people with their own link". */
export function AudienceButton({ planId, type, name, visibility }: { planId: string; type: string; name: string; visibility: "everyone" | "guests" }) {
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState<string | null>(null);
  const next = visibility === "everyone" ? "guests" : "everyone";
  return (
    <span className="flex flex-none flex-col items-end">
      <ChangeButton
        // The spoken name starts with the word on the button, then says what it is about:
        // "Guests only: your welcome" (finding A12).
        what={name.toLowerCase()}
        aria-disabled={pending || undefined}
        onClick={() =>
          startTransition(async () => {
            const result = await send(setSectionAudience, { planId, type, visibility: next });
            setFailed(result.ok ? null : result.error);
          })
        }
      >
        {visibility === "everyone" ? "Guests only" : "Show anyone"}
      </ChangeButton>
      {failed ? <Problem className="text-right">{failed}</Problem> : null}
    </span>
  );
}

/** How much of the guest list guests see. */
export function WhoShowsChoice({ planId, level }: { planId: string; level: "hidden" | "count" | "first_names" | "names" }) {
  const [, startTransition] = useTransition();
  const [shown, setShown] = useOptimistic(level);
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <>
      <Segmented
        label="Names on the page"
        name="level"
        value={shown}
        onChange={(value) =>
          startTransition(async () => {
            setShown(value as typeof level);
            const result = await send(setWhoShows, { planId, level: value });
            setFailed(result.ok ? null : result.error);
          })
        }
        options={[
          { value: "first_names", label: "First names" },
          { value: "names", label: "Full names" },
          { value: "count", label: "Just a count" },
        ]}
        hint="Only ever for people with their own link, or the passcode."
      />
      {failed ? <Problem>{failed}</Problem> : null}
    </>
  );
}

/** "Put the page up": the step's one main button. Up, it goes on to the Share step. */
export function PutUpButton({ planId, next, passcodeHref }: { planId: string; next: Route; /** Where a passcode is chosen, when the page asks for one and has none. */ passcodeHref: Route }) {
  const router = useRouter();
  // The way on is taken in the same breath as the answer: once the page is up the screen under
  // this button is drawn again without it, and an effect of a button that is gone never runs.
  const [state, formAction, pending] = useActionState<ActionResult | null, FormData>(async (prev, formData) => {
    const result = await putPageUp(prev, formData);
    if (result.ok) router.push(next);
    return result;
  }, null);
  const failed = state && !state.ok ? state : null;
  return (
    <form action={formAction} className="flex flex-col gap-2.5">
      <input type="hidden" name="planId" value={planId} />
      {failed ? <Problem className="mt-0">{failed.error}</Problem> : null}
      {failed?.fieldErrors?.passcode ? (
        <Button kind="primary" size="main" href={passcodeHref}>
          Choose a passcode
        </Button>
      ) : (
        <Button kind="primary" size="main" type="submit" icon={ArrowUpFromLine} busy={pending || Boolean(state?.ok)} busyLabel="Putting it up…">
          Put the page up
        </Button>
      )}
    </form>
  );
}

/** "Take it down", behind one question: the address and every link stop working until it is put up again. */
export function TakeDownButton({ planId, pageName }: { planId: string; /** "the family's page" */ pageName: string }) {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <>
      <Button block icon={ArrowDownToLine} onClick={() => setOpen(true)} busy={pending} busyLabel="Taking down…">
        Take it down
      </Button>
      {failed ? <Problem>{failed}</Problem> : null}
      <Sheet open={open} onClose={() => setOpen(false)} kicker="Share page" title="Take the page down?" sub={`The address and every link you sent will say ${pageName} isn’t available. Replies are kept, and you can put it back up any time.`}>
        <Answer
          likely
          icon={Check}
          title="Take it down"
          sub="Nobody can open it until you put it up again"
          onClick={() => {
            setOpen(false);
            startTransition(async () => {
              const result = await send(takePageDown, { planId });
              setFailed(result.ok ? null : result.error);
            });
          }}
        />
        <Answer icon={Undo2} title="Keep it up" sub="Nothing changes" onClick={() => setOpen(false)} />
      </Sheet>
    </>
  );
}

/** Whether the page comes down by itself after the trip. */
export function TakeDownSwitch({ planId, on, when }: { planId: string; on: boolean; /** "On Tue, Jan 26, 30 days after the last day" */ when: string }) {
  const [, startTransition] = useTransition();
  const [shown, setShown] = useOptimistic(on);
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <>
      <SwitchList aria-label="When the page comes down">
        <Switch
          name="auto"
          label="Take it down after the trip"
          sub={shown ? when : "It stays up until you take it down"}
          checked={shown}
          onChange={(event) => {
            const auto = event.target.checked;
            startTransition(async () => {
              setShown(auto);
              const result = await send(setTakeDownDay, { planId, keep: auto ? "0" : "1" });
              setFailed(result.ok ? null : result.error);
            });
          }}
        />
      </SwitchList>
      {failed ? <Problem>{failed}</Problem> : null}
    </>
  );
}

/** The two previews of "Look it over", as one choice: it changes the address, so either can be linked to. */
export function PreviewChoice({ as, guestHref, anyoneHref }: { as: "guest" | "anyone"; guestHref: Route; anyoneHref: Route }) {
  const router = useRouter();
  return (
    <Segmented
      label="Seen by"
      name="as"
      value={as}
      onChange={(value) => router.replace(value === "anyone" ? anyoneHref : guestHref, { scroll: false })}
      options={[
        { value: "guest", label: "A guest with their link" },
        { value: "anyone", label: "Anyone with the address" },
      ]}
    />
  );
}
