"use client";

import { Download, KeyRound, LogOut, Trash2 } from "lucide-react";
import { unstable_rethrow } from "next/navigation";
import { useActionState, useEffect, useOptimistic, useState, useSyncExternalStore, useTransition } from "react";
import { MoreFold, Problem } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import { Segmented, Switch } from "@/components/ui/choice-inputs";
import { FieldStack, TextInput } from "@/components/ui/field";
import { ChoiceRow, RowList } from "@/components/ui/rows";
import { Sheet } from "@/components/ui/sheet";
import { ThemeChoice, type ThemeChoiceValue } from "@/components/ui/theme-choice";
import { SavedNote } from "@/components/ui/you-parts";
import type { ActionResult } from "@/lib/action";
import { changePassword, signOutEverywhere, type ChangePasswordState } from "@/features/auth/actions";
import type { MilitaryStyle, TimeStyle, UnitSystem } from "@/lib/domain";
import { deleteAccount, exportMyData, setNewsSource, updateSettings, type DeleteAccountState } from "./actions";
import { DELETE_WORD } from "./words";

// The settings on You that are changed where they stand: one tap, saved at once, and said in
// words beside the control ("Saved. …"). Nothing here has a Save button, and only one thing
// changes at a time. What she sees is her tap; what is stored catches up behind it, and if it
// cannot be stored the control goes back and a sentence says why.

type Action = (prev: null, formData: FormData) => Promise<ActionResult>;

function fields(values: Record<string, string>): FormData {
  const form = new FormData();
  for (const [name, value] of Object.entries(values)) form.set(name, value);
  return form;
}

/** What to say when the answer never came back (no signal, a server that is down): nothing was stored. */
const NOT_SAVED = "We couldn’t save that just now. Nothing changed. Try again in a moment.";

/**
 * Runs an action and answers null when it could not be reached at all. Next's own signals (a
 * redirect to sign-in when the session has ended) travel as errors and are let through.
 */
async function reach<T>(work: () => Promise<T>): Promise<T | null> {
  try {
    return await work();
  } catch (error) {
    unstable_rethrow(error);
    return null;
  }
}

/** Saves one setting and keeps the words to say about it. `show` puts her tap on the screen while it is stored. */
function useSaver(action: Action = updateSettings) {
  const [pending, startTransition] = useTransition();
  const [said, setSaid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  function save(values: Record<string, string>, words: string, show?: () => void) {
    setError(null);
    startTransition(async () => {
      show?.();
      const result = await reach(() => action(null, fields(values)));
      if (result?.ok) setSaid(words);
      else {
        setSaid(null);
        setError(result ? result.error : NOT_SAVED);
      }
    });
  }
  return { pending, said, error, save };
}

function Outcome({ said, error }: { said: string | null; error: string | null }) {
  return (
    <>
      <SavedNote>{said}</SavedNote>
      {error ? <Problem>{error}</Problem> : null}
    </>
  );
}

/* ---------- how times are shown ---------- */

const SAMPLE = { h12: "2:41 PM", compact: "1441", colon: "14:41" } as const;
const digitsOf = (military: MilitaryStyle) => (military === "1441" ? SAMPLE.compact : SAMPLE.colon);

/**
 * How times are shown: three choices, the current one ticked. The first is the default and her
 * own request: the 12-hour time with the 24-hour time smaller beneath it. Under them, folded
 * away, the two finer points, each shown only while it means something.
 */
export function TimeChoices({ labelledBy, style: stored, military: storedMilitary, everywhere: storedEverywhere }: { labelledBy: string; style: TimeStyle; military: MilitaryStyle; everywhere: boolean }) {
  const [style, showStyle] = useOptimistic(stored);
  const [military, showMilitary] = useOptimistic(storedMilitary);
  const [everywhere, showEverywhere] = useOptimistic(storedEverywhere);
  const { said, error, save } = useSaver();

  const options: { value: TimeStyle; title: string; sub: string; saved: string }[] = [
    {
      value: "12h_with_24h",
      title: "12-hour, with 24-hour beneath",
      sub: `${SAMPLE.h12}, with ${digitsOf(military)} small underneath`,
      saved: `Saved. A time shows as ${SAMPLE.h12}, with ${digitsOf(military)} beneath it.`,
    },
    { value: "24h", title: "24-hour everywhere", sub: `${SAMPLE.colon}, with no AM or PM`, saved: `Saved. Every time shows as ${SAMPLE.colon} now.` },
    { value: "12h", title: "12-hour only", sub: `${SAMPLE.h12}, with nothing underneath`, saved: `Saved. A time shows as ${SAMPLE.h12}, and nothing beneath it.` },
  ];

  return (
    <>
      <div role="group" aria-labelledby={labelledBy} className="flex flex-col gap-2.5">
        {options.map((option) => (
          <ChoiceRow
            key={option.value}
            aria-pressed={style === option.value}
            title={option.title}
            sub={option.sub}
            selected={style === option.value}
            onClick={() => {
              if (style !== option.value) save({ timeStyle: option.value }, option.saved, () => showStyle(option.value));
            }}
          />
        ))}
      </div>
      <Outcome said={said} error={error} />

      {style === "12h" ? null : (
        <MoreFold more="More about times" fewer="Fewer choices" className="mt-3">
          <RowList className="mt-3">
            {style === "12h_with_24h" ? (
              <Switch
                label="On schedules and arrivals too"
                sub="Your clocks always show both. This adds the 24-hour time to every other time."
                checked={everywhere}
                onChange={(event) => {
                  const on = event.target.checked;
                  save({ show24hEverywhere: on ? "1" : "0" }, on ? "Saved. Every time shows the 24-hour time too." : "Saved. Only your clocks show the 24-hour time.", () => showEverywhere(on));
                }}
              />
            ) : null}
            <div className="py-3.5">
              <Segmented
                label="Write the 24-hour time as"
                name="militaryStyle"
                value={military}
                options={[
                  { value: "1441", label: SAMPLE.compact },
                  { value: "14:41", label: SAMPLE.colon },
                ]}
                onChange={(value) => {
                  if (value !== military) save({ militaryStyle: value }, `Saved. The 24-hour time is written ${digitsOf(value as MilitaryStyle)}.`, () => showMilitary(value as MilitaryStyle));
                }}
              />
            </div>
          </RowList>
        </MoreFold>
      )}
    </>
  );
}

/* ---------- weather on the clocks; degrees and distances ---------- */

const UNIT_WORDS: Record<UnitSystem, string> = { imperial: "°F and miles", metric: "°C and kilometers" };

export function WeatherAndUnits({ weather: storedWeather, units: storedUnits }: { weather: boolean; units: UnitSystem }) {
  const [weather, showWeather] = useOptimistic(storedWeather);
  const [units, showUnits] = useOptimistic(storedUnits);
  const { said, error, save } = useSaver();
  return (
    <>
      <RowList>
        <Switch
          label="Weather on your clocks"
          sub="Each place’s sky as it is right now, and a few words like “Light snow, 27°”"
          checked={weather}
          onChange={(event) => {
            const on = event.target.checked;
            save({ clockShowsWeather: on ? "1" : "0" }, on ? "Saved. Your clocks show the weather." : "Saved. Your clocks show a plain sky, with no weather.", () => showWeather(on));
          }}
        />
        <div className="py-3.5">
          <Segmented
            label="Degrees and distances"
            name="units"
            value={units}
            options={[
              { value: "imperial", label: UNIT_WORDS.imperial },
              { value: "metric", label: UNIT_WORDS.metric },
            ]}
            onChange={(value) => {
              if (value !== units) save({ units: value }, `Saved. Weather and distances are in ${UNIT_WORDS[value as UnitSystem]}.`, () => showUnits(value as UnitSystem));
            }}
          />
        </div>
      </RowList>
      <Outcome said={said} error={error} />
    </>
  );
}

/* ---------- which news sources Heads up reads ---------- */

export type NewsSwitch = { id: string; name: string; sub: string; on: boolean };

function NewsRow({ source, onSaved, onFailed }: { source: NewsSwitch; onSaved: (words: string) => void; onFailed: (error: string) => void }) {
  const [on, showOn] = useOptimistic(source.on);
  const [, startTransition] = useTransition();
  return (
    <Switch
      label={source.name}
      sub={source.sub}
      checked={on}
      onChange={(event) => {
        const next = event.target.checked;
        startTransition(async () => {
          showOn(next);
          const result = await reach(() => setNewsSource(null, fields({ source: source.id, on: next ? "1" : "0" })));
          if (result?.ok) onSaved(next ? `Saved. Heads up reads ${source.name} again.` : `Saved. Heads up no longer reads ${source.name}.`);
          else onFailed(result ? result.error : NOT_SAVED);
        });
      }}
    />
  );
}

/** One switch for each news source, each on unless she turns it off. */
export function NewsSources({ sources }: { sources: readonly NewsSwitch[] }) {
  const [said, setSaid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <RowList>
        {sources.map((source) => (
          <NewsRow
            key={source.id}
            source={source}
            onSaved={(words) => {
              setError(null);
              setSaid(words);
            }}
            onFailed={(message) => {
              setSaid(null);
              setError(message);
            }}
          />
        ))}
      </RowList>
      <Outcome said={said} error={error} />
    </>
  );
}

/* ---------- light or dark ---------- */

const THEME_SAVED: Record<ThemeChoiceValue, string> = {
  system: "Saved. It follows your phone: light by day, dark when your phone is.",
  light: "Saved. It stays light.",
  dark: "Saved. It stays dark.",
};

/**
 * Light, dark or "Match my phone". The choice is applied at once and remembered on this device
 * (<ThemeChoice> does that); it is also kept with her account.
 */
export function ThemeSetting({ label }: { label: string }) {
  const { said, error, save } = useSaver();
  return (
    <>
      <ThemeChoice label={label} onChoose={(choice) => save({ theme: choice }, THEME_SAVED[choice])} />
      <Outcome said={said} error={error} />
    </>
  );
}

/* ---------- keep the sky still ---------- */

/** Where the choice is kept, on this device: the script in src/app/layout.tsx reads it before the first paint. */
const MOTION_KEY = "motion";
const STILL = "still";

function readStill(): boolean {
  try {
    return window.localStorage.getItem(MOTION_KEY) === STILL;
  } catch {
    return false; // a private window, or storage switched off: nothing was chosen
  }
}

const stillListeners = new Set<() => void>();
function subscribeStill(listener: () => void) {
  stillListeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    stillListeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/**
 * "Keep the sky still" (finding A24): one switch for people who do not know their phone has a
 * "reduce motion" setting. On, the stars stop twinkling, the clock's colon stops blinking,
 * nothing falls and nothing draws itself in: every picture is simply complete, exactly as it
 * is with the phone's own setting. It is remembered on this device, like light or dark, and
 * applied before the first paint by the script in the root layout (window.__etoileMotion is
 * that script's own switch: it puts the class `motion` on <html>, or takes it away).
 */
export function MotionSetting() {
  // Not known on the server: the switch shows "off" until the page is alive, then what was chosen.
  const stored = useSyncExternalStore(subscribeStill, readStill, () => false);
  const [said, setSaid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // The phone's own setting already keeps everything still: say so, so the switch is not a puzzle.
  const [phoneAsksStill, setPhoneAsksStill] = useState(false);
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const read = () => setPhoneAsksStill(media.matches);
    read();
    media.addEventListener("change", read);
    return () => media.removeEventListener("change", read);
  }, []);

  function choose(still: boolean) {
    setError(null);
    try {
      if (still) window.localStorage.setItem(MOTION_KEY, STILL);
      else window.localStorage.removeItem(MOTION_KEY);
    } catch {
      setSaid(null);
      setError("We couldn’t remember that on this device. Your phone’s own “reduce motion” setting does the same thing.");
      return;
    }
    (window as unknown as { __etoileMotion?: () => void }).__etoileMotion?.();
    for (const listener of stillListeners) listener();
    setSaid(still ? "Saved. The sky stays still on this device." : phoneAsksStill ? "Saved. Your phone’s own setting still keeps things still." : "Saved. The stars twinkle again.");
  }

  return (
    <>
      <RowList>
        <Switch
          label="Keep the sky still"
          sub={phoneAsksStill && !stored ? "Your phone already asks for less motion, so everything is still." : "No twinkling stars, no blinking clock, nothing falling. On this device."}
          checked={stored}
          onChange={(event) => choose(event.target.checked)}
        />
      </RowList>
      <Outcome said={said} error={error} />
    </>
  );
}

/* ---------- a new password; every device signed out ---------- */

/**
 * "Change my password", behind a sheet with two fields (finding T35: with no reset email in
 * this version, a signed-in change is the only way to replace a password). Changing it signs
 * every other device out; this one stays signed in. What was typed is never sent back.
 */
export function ChangePassword() {
  const [open, setOpen] = useState(false);
  const [said, setSaid] = useState<string | null>(null);
  const [state, formAction, pending] = useActionState<ChangePasswordState, FormData>(async (prev, formData) => {
    const result = await changePassword(prev, formData);
    if (result?.ok) {
      setOpen(false);
      setSaid("Saved. Your password is changed, and every other device is signed out.");
    }
    return result;
  }, null);
  const failed = state && !state.ok ? state : null;
  const currentError = failed?.fieldErrors?.currentPassword?.[0];
  const newError = failed?.fieldErrors?.newPassword?.[0];
  return (
    <div className="min-w-0">
      <Button
        icon={KeyRound}
        onClick={() => {
          setSaid(null);
          setOpen(true);
        }}
      >
        Change my password
      </Button>
      <SavedNote>{said}</SavedNote>
      <Sheet open={open} onClose={() => setOpen(false)} kicker="Your account" title="Choose a new password." sub="Every other phone and computer is signed out when you change it. This one stays signed in.">
        {/* made afresh each time it opens: a password typed and abandoned does not wait in the field */}
        {open ? (
          <form action={formAction} noValidate>
            <FieldStack>
              <TextInput label="The password you have now" name="currentPassword" type="password" autoComplete="current-password" error={currentError ? `${currentError}.` : undefined} />
              <TextInput label="Your new password" name="newPassword" type="password" autoComplete="new-password" hint="A few words together are easy to remember and hard to guess." error={newError ? `${newError}.` : undefined} />
            </FieldStack>
            <div className="mt-5 flex flex-col gap-2.5">
              <Button type="submit" kind="primary" size="main" icon={KeyRound} busy={pending} busyLabel="Changing it…">
                Change my password
              </Button>
              <Button size="main" onClick={() => setOpen(false)}>
                Keep the one I have
              </Button>
            </div>
            {failed && !currentError && !newError ? <Problem>{failed.error}</Problem> : null}
          </form>
        ) : null}
      </Sheet>
    </div>
  );
}

/**
 * "Sign out everywhere", for "I left it signed in somewhere" (finding T35). It asks first:
 * this device is signed out too. The question takes the keyboard, not an answer.
 */
export function SignOutEverywhere() {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function go() {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      try {
        await signOutEverywhere(); // ends at the front page
      } catch (thrown) {
        // The redirect travels as an error: let it through.
        unstable_rethrow(thrown);
        setError("We couldn’t sign you out just now. Nothing changed. Try again in a moment.");
      }
    });
  }

  return (
    <>
      <Button block icon={LogOut} onClick={() => setOpen(true)}>
        Sign out everywhere
      </Button>
      <Sheet open={open} onClose={() => setOpen(false)} kicker="Your account" title="Sign out on every device?" sub="Every phone and computer signed in to your account is signed out, this one too. You sign in again with your email and your password.">
        <div className="flex flex-col gap-2.5">
          <Button kind="primary" size="main" icon={LogOut} busy={pending} busyLabel="Signing out…" onClick={go}>
            Yes, sign out everywhere
          </Button>
          <Button size="main" onClick={() => setOpen(false)}>
            Stay signed in
          </Button>
        </div>
        {error ? <Problem>{error}</Problem> : null}
      </Sheet>
    </>
  );
}

/* ---------- download my data ---------- */

/** "Download my data": everything the account holds, handed to the browser as one file. */
export function DownloadData() {
  const [pending, startTransition] = useTransition();
  const [said, setSaid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function download() {
    if (pending) return;
    setError(null);
    startTransition(async () => {
      const result = await reach(() => exportMyData());
      if (!result?.ok) {
        setSaid(null);
        setError(result ? result.error : "We couldn’t get your data ready just now. Try again in a moment.");
        return;
      }
      // Hand the file to the browser: a link to the data itself, pressed for her.
      const url = URL.createObjectURL(new Blob([result.json], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = result.filename;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setSaid(`Done. Look in your downloads for ${result.filename}.`);
    });
  }

  return (
    <div className="min-w-0">
      <Button icon={Download} busy={pending} busyLabel="Getting it ready…" onClick={download}>
        Download my data
      </Button>
      <Outcome said={said} error={error} />
    </div>
  );
}

/* ---------- delete my account ---------- */

/**
 * "Delete my account", behind a sheet that says exactly what will be lost and makes her type a
 * word and her password. There is no undo, so nothing here can be done by a slip of the thumb.
 */
export function DeleteAccount({ losing }: { /** What goes with it, as part of a sentence: "your 2 plans with everyone and everything in them, … and everything kept in your sky". */ losing: string }) {
  const [open, setOpen] = useState(false);
  const [state, formAction, pending] = useActionState<DeleteAccountState, FormData>(deleteAccount, null);
  const failed = state && !state.ok ? state : null;
  const wordError = failed?.fieldErrors?.confirm?.[0];
  const passwordError = failed?.fieldErrors?.password?.[0];
  return (
    <>
      <Button kind="outline" icon={Trash2} onClick={() => setOpen(true)}>
        Delete my account
      </Button>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        kicker="Your account"
        title="Delete your account for good?"
        sub={
          <>
            This removes {losing}. <strong className="text-ink">It cannot be undone.</strong> Download your data first if you want a copy.
          </>
        }
      >
        <form action={formAction} noValidate>
          <FieldStack>
            <TextInput
              label={`Type the word ${DELETE_WORD} to go on`}
              name="confirm"
              defaultValue={failed?.values?.confirm ?? ""}
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              error={wordError ? `${wordError}.` : undefined}
            />
            <TextInput label="Your password" name="password" type="password" autoComplete="current-password" error={passwordError ? `${passwordError}.` : undefined} />
          </FieldStack>
          <div className="mt-5 flex flex-col gap-2.5">
            <Button type="submit" kind="primary" size="main" icon={Trash2} busy={pending} busyLabel="Deleting it…">
              Delete my account for good
            </Button>
            <Button size="main" onClick={() => setOpen(false)}>
              Keep my account
            </Button>
          </div>
          {failed && !wordError && !passwordError ? <Problem>{failed.error}</Problem> : null}
        </form>
      </Sheet>
    </>
  );
}
