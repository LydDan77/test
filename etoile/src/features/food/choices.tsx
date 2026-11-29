"use client";

import { Bike, ChefHat, Gift, ShoppingBasket, Store, Utensils, type LucideIcon } from "lucide-react";
import type { Route } from "next";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { ChoiceRow } from "@/components/ui/rows";
import { Fields } from "@/features/booking/fields";
import type { FormSpec } from "@/features/booking/types";
import { planMeal, saveMeal, type MealResult } from "./actions";
import type { MealSort } from "./meals";

// The two parts of Food's own screens that a person presses.
//
//   <MealChoices>   the ways to feed a night, as big rows. A delivery, a table and "Someone's
//                   bringing it" open their own step (nothing is saved by looking); "We're
//                   cooking" is an answer in itself and settles the night in one tap.
//   <PlanMealButton> "Plan the groceries": the press that puts an order on the trip.
//   <MealForm>      that short form, with its one main button.

const ICONS: Record<MealSort, LucideIcon> = { delivered: Bike, groceries: ShoppingBasket, catering: Store, table: Utensils, cooking: ChefHat, bringing: Gift };

export type MealChoice = {
  sort: MealSort;
  /** "A meal delivered" */
  title: string;
  /** "To Lakeside house, around 6:30 PM" */
  sub: string;
  /** For a choice with a form of its own: where it is. The others are done in one tap. */
  href?: string;
};

export function MealChoices({ planId, night, choices }: { planId: string; night: string; choices: MealChoice[] }) {
  const [state, action, pending] = useActionState<MealResult | null, FormData>(planMeal, null);
  const failed = state && !state.ok ? state : null;
  return (
    <div className="flex flex-col gap-2.5">
      {choices.map((choice) =>
        choice.href ? (
          <ChoiceRow key={choice.sort} icon={ICONS[choice.sort]} title={choice.title} sub={choice.sub} href={choice.href as Route} />
        ) : (
          <form key={choice.sort} action={action}>
            <input type="hidden" name="planId" value={planId} />
            <input type="hidden" name="night" value={night} />
            <input type="hidden" name="sort" value={choice.sort} />
            <ChoiceRow icon={ICONS[choice.sort]} title={choice.title} sub={choice.sub} type="submit" aria-disabled={pending || undefined} onClick={pending ? (event) => event.preventDefault() : undefined} />
          </form>
        ),
      )}
      <p role="alert" className={failed ? "px-1 text-15 text-ink" : "sr-only"}>
        {failed?.error ?? ""}
      </p>
    </div>
  );
}

/**
 * "Plan the groceries": the one button of the step where she has looked at an order and says
 * yes to it. Only this press puts the order on the trip (finding F34: a tap to look at
 * "Groceries delivered" used to add a thing left by itself).
 */
export function PlanMealButton({ planId, night, sort, children }: { planId: string; night: string; sort: "delivered" | "groceries" | "catering"; children: string }) {
  const [state, action, pending] = useActionState<MealResult | null, FormData>(planMeal, null);
  const failed = state && !state.ok ? state : null;
  return (
    <form action={action} className="flex flex-col gap-2">
      <input type="hidden" name="planId" value={planId} />
      <input type="hidden" name="night" value={night} />
      <input type="hidden" name="sort" value={sort} />
      <Button kind="primary" size="main" type="submit" busy={pending} busyLabel="Adding it…">
        {children}
      </Button>
      {failed ? (
        <p role="alert" className="text-15 text-ink">
          {failed.error}
        </p>
      ) : null}
    </form>
  );
}

export function MealForm({ planId, night, sort, form, label }: { planId: string; night: string; sort: "table" | "bringing"; form: FormSpec; /** "Save the table" */ label: string }) {
  const [state, action, pending] = useActionState<MealResult | null, FormData>(saveMeal, null);
  const failed = state && !state.ok ? state : null;
  // What she typed comes back after a mistake: the form is drawn again holding it.
  const values = failed?.values ? { ...form.values, ...failed.values } : form.values;
  return (
    <form action={action} className="mt-[22px] flex flex-col gap-[22px]" key={failed ? JSON.stringify(failed.values ?? {}) : "first"} aria-label={label}>
      <input type="hidden" name="planId" value={planId} />
      <input type="hidden" name="night" value={night} />
      <input type="hidden" name="sort" value={sort} />
      <Fields fields={form.fields} values={values} errors={failed?.fieldErrors} />
      {failed && !failed.fieldErrors ? (
        <p role="alert" className="text-15 text-ink">
          {failed.error}
        </p>
      ) : null}
      <Button kind="primary" size="main" type="submit" busy={pending} busyLabel="Saving…">
        {label}
      </Button>
    </form>
  );
}
