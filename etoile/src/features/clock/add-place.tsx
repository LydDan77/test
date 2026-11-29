"use client";

import { unstable_rethrow } from "next/navigation";
import { useState, useTransition } from "react";
import { Problem } from "@/components/ui/asides";
import { TextInput } from "@/components/ui/field";
import { PlaceField } from "@/components/ui/place-field";
import { Section } from "@/components/ui/section";
import { SavedNote } from "@/components/ui/you-parts";
import type { PlaceRef } from "@/lib/domain";
import { differenceFromHome } from "@/lib/sky";
import { addClock } from "./actions";
import { MAX_MANUAL_CLOCKS } from "./rules";

// "Add a place", directly under "Your places" and its sentence (DESIGN.md section 9; finding
// D24: the screen is about her places, so adding one is the first thing within reach, not three
// screens down). It is the same place field as everywhere else in the app (finding A17): a
// combobox, where arrows move through the list and Enter chooses. Each match says how far it
// is from home ("England, United Kingdom · +6 hrs"). Choosing one adds its clock at once: there
// is nothing else to fill in, and the zone comes with the place.

export function AddPlace({
  homeTz,
  full,
  alone,
}: {
  /** Her home zone: each match says how far it is from home. */
  homeTz: string;
  /** She has as many places of her own as fit. */
  full: boolean;
  /** Home is her only clock so far. */
  alone: boolean;
}) {
  const [said, setSaid] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Busy only while the place is being stored. (The transition itself lasts longer: it also waits
  // for the screen to be drawn again with the new clock, and the next place must not wait for that.)
  const [adding, setAdding] = useState(false);
  const [, startAdding] = useTransition();
  // The field keeps its own words: after a place is added it is made afresh, empty, for the next one.
  const [round, setRound] = useState(0);

  function add(place: PlaceRef) {
    if (adding) return;
    setAdding(true);
    setError(null);
    setSaid(null);
    startAdding(async () => {
      const form = new FormData();
      form.set("place", JSON.stringify(place));
      try {
        const outcome = await addClock(null, form);
        if (outcome.ok) {
          setSaid(`${place.name} is on your clocks now.`);
          setRound((count) => count + 1);
        } else setError(outcome.error);
      } catch (thrown) {
        // Next's own signals (a redirect to sign-in) travel as errors: let them through.
        unstable_rethrow(thrown);
        setError("We couldn’t add that place just now. Nothing changed. Try again in a moment.");
      } finally {
        setAdding(false);
      }
    });
  }

  if (full) {
    return (
      <Section gap="tight" aria-label="Add a place">
        <TextInput label="Add a place" placeholder="London" disabled hint={`That is the most places you can add yourself (${MAX_MANUAL_CLOCKS}). Remove one and there is room again.`} />
      </Section>
    );
  }

  return (
    <Section gap="tight" aria-label="Add a place">
      <PlaceField
        key={round}
        label="Add a place"
        textName="placeSearch"
        placeholder="London"
        hint={alone ? "Where family or work is. Type a city and choose it from the list." : "Type a city and choose it from the list."}
        disabled={adding}
        // after a place is added the keyboard is back in the field, ready for the next one
        autoFocus={round > 0}
        // The difference from home is worked out for the moment the list is drawn.
        describe={(place) => differenceFromHome(place.tz, homeTz, Date.now())}
        onChange={(place) => {
          setError(null);
          if (place) add(place);
          else if (said) setSaid(null);
        }}
      />
      <SavedNote>{said}</SavedNote>
      {error ? <Problem>{error}</Problem> : null}
    </Section>
  );
}
