"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useActionState, useEffect } from "react";
import { Problem } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import { FieldStack, TextInput } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { saveGuestDiet, type GuestDietResult } from "./actions";

// "Anything you can't eat?": one line for each person of the household, in their own words.

export function DietForm({ slug, token, back, people, host }: { slug: string; token: string; back: Route; people: readonly { id: string; name: string; text: string }[]; host: string | null }) {
  const router = useRouter();
  const toast = useToast();
  const [state, formAction, pending] = useActionState<GuestDietResult | null, FormData>(async (prev, formData) => {
    const result = await saveGuestDiet(prev, formData);
    // Saved: said once as their page comes back (finding A6).
    if (result.ok) toast(`Saved. ${host ? `${host} can see it now.` : "Your host can see it now."}`, { mark: "tick" });
    return result;
  }, null);
  const failed = state && !state.ok ? state : null;
  useEffect(() => {
    if (state?.ok) router.replace(back);
  }, [state, router, back]);
  return (
    <form action={formAction} className="mt-6">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="token" value={token} />
      <FieldStack>
        {people.map((person, index) => {
          const field = `diet:${person.id}`;
          return (
            <TextInput
              key={person.id}
              label={people.length > 1 ? person.name : "Anything you can’t eat?"}
              optional
              name={field}
              maxLength={500}
              defaultValue={failed?.values?.[field] ?? person.text}
              placeholder={index === 0 ? "Nut allergy, vegetarian" : "Nothing"}
              error={failed?.fieldErrors?.[field]?.[0]}
              hint={index === people.length - 1 ? `Leave it empty for “nothing”. Only ${host ?? "the host"} sees this.` : undefined}
            />
          );
        })}
        {failed && !Object.keys(failed.fieldErrors ?? {}).length ? <Problem>{failed.error}</Problem> : null}
        <Button kind="primary" size="main" type="submit" busy={pending || Boolean(state?.ok)} busyLabel="Saving…">
          Tell {host ?? "the host"}
        </Button>
      </FieldStack>
    </form>
  );
}
