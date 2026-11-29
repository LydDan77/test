import { Globe } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { StandaloneScreen, type ScreenLayout } from "@/components/shell/page";
import { MoreFold } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import { ItemCard } from "@/components/ui/card";
import { FlowBar, FlowScaffold } from "@/components/ui/flow";
import { GroupCard, PersonRow } from "@/components/ui/people-parts";
import { Loading, SkeletonCard, SkeletonRows, SkeletonTitle } from "@/components/ui/states";
import { Status } from "@/components/ui/status";
import { toolMeta } from "@/components/ui/tools";
import { capitalize } from "@/lib/templates";
import type { PeopleScreen } from "./load";
import { householdMessage, type HouseholdModel, type PeopleView, type PersonModel } from "./model";
import { MessageToSend } from "./send-buttons";
import { firstNamesOf, listNames } from "./words";

// The pieces the screens of Who's coming share: the flow's bar, the card that says what the
// tool is for, a household as a card of people, a household's message with its buttons, and
// what shows while a screen is loading.

const PEOPLE = toolMeta("people");

/** A household's name as it reads inside a sentence: "the Seattle Hartleys", "Dana and Chris". */
export function inSentence(name: string): string {
  return name.replace(/^The\b/, "the");
}

/** Who a household is, for a sentence about them: their first names, or the household's name when there are many. */
export function whoOf(household: HouseholdModel): string {
  const others = household.people.filter((person) => !person.you);
  const list = others.length > 0 ? others : household.people;
  return list.length > 0 && list.length <= 3 ? listNames(firstNamesOf(list)) : inSentence(household.name);
}

/** The bar of every screen in this tool: its name, the trip's name, and the mark in the square of night. */
export function barOf(view: PeopleView) {
  const tool = view.tools.find((entry) => entry.tool === "people");
  // A plan made for several people with only its organizer on the list is not settled, whatever the tile says.
  const stillEmpty = view.plan.people > 1 && view.people.whosComing.total <= 1;
  const mark = tool?.isNext ? ("next" as const) : tool?.tone === "done" && !stillEmpty ? ("lit" as const) : PEOPLE.icon;
  return { tool: PEOPLE.name, trip: view.plan.title, mark };
}

/**
 * A screen of this tool: the flow's scaffold with the bar filled in. `back` is where the back
 * arrow goes (the trip from the list, the list from everything else); close always goes to the trip.
 */
export function PeopleFlow({
  screen,
  back = "list",
  ...rest
}: { screen: PeopleScreen; back?: "trip" | "list" } & Omit<ComponentProps<typeof FlowScaffold>, "tool" | "trip" | "mark" | "backHref" | "backLabel" | "closeHref" | "closeLabel">) {
  const { routes } = screen.model;
  return (
    <FlowScaffold
      // Names are shown as typed and never cut: a very long one (or any word at twice the text
      // size) wraps inside its card and never pushes the screen sideways.
      className="[overflow-wrap:anywhere]"
      {...barOf(screen.view)}
      backHref={back === "trip" ? routes.hub : routes.list}
      backLabel={back === "trip" ? "Back to the trip" : `Back to ${PEOPLE.name}`}
      closeHref={routes.hub}
      closeLabel="Close and go to the trip"
      {...rest}
    />
  );
}

/** One person as a row: initials, name, where they stand. */
export function PersonLine({ person, href = true }: { person: PersonModel; href?: boolean }) {
  const row = { name: person.name, you: person.you, tint: person.tint, waiting: person.waiting, status: <Status kind={person.status.shape}>{person.status.label}</Status>, sub: person.sub ?? undefined };
  return href ? <PersonRow {...row} href={person.href} /> : <PersonRow {...row} />;
}

/** How many households are shown before the rest are folded away. */
const SHOWN = 8;

/**
 * Everyone, by household: each household a card that opens its own screen, each person a row
 * that opens theirs. People who are each on their own share one last card.
 */
export function HouseholdCards({ households, words }: { households: HouseholdModel[]; words: { party: string; parties: string; people: string } }) {
  const groups = households.filter((household) => !household.solo && household.people.length > 0);
  const empty = households.filter((household) => !household.solo && household.people.length === 0);
  const solos = households.filter((household) => household.solo);
  const cards: ReactNode[] = groups.map((household) => (
    <GroupCard key={household.partyId} name={household.name} sub={household.sub} href={household.href}>
      {household.people.map((person) => (
        <PersonLine key={person.personId} person={person} />
      ))}
    </GroupCard>
  ));
  if (solos.length > 0) {
    cards.push(
      <GroupCard key="solos" aria-label={groups.length > 0 ? "On their own" : capitalize(words.people)}>
        {solos.map((household) => (
          <PersonLine key={household.partyId} person={household.people[0]} />
        ))}
      </GroupCard>,
    );
  }
  for (const household of empty) cards.push(<GroupCard key={household.partyId} name={household.name} sub="Nobody in it yet" href={household.href} />);
  // A fold that hides one card saves nothing: it is only used for two or more.
  const shown = cards.length <= SHOWN + 1 ? cards.length : SHOWN;
  const first = cards.slice(0, shown);
  const rest = cards.slice(shown);
  return (
    <div className="flex flex-col gap-3">
      {first}
      {rest.length > 0 ? (
        <MoreFold more={`See the other ${rest.length} ${rest.length === 1 ? words.party : words.parties}`} fewer="Show fewer">
          <div className="mt-3 flex flex-col gap-3">{rest}</div>
        </MoreFold>
      ) : null}
    </div>
  );
}

/** A household's message, written out, with Share and Copy. Null when the plan has no page to link to. */
export function HouseholdMessageBlock({ screen, household, stacked = false, filled = false }: { screen: PeopleScreen; household: HouseholdModel; stacked?: boolean; filled?: boolean }) {
  const message = householdMessage(screen.view, household, screen.origin);
  if (!message) return null;
  return <MessageToSend planId={screen.view.plan.id} partyId={household.partyId} title={screen.view.plan.title} invite={message.invite} nudge={message.nudge} kind={message.kind} who={whoOf(household)} stacked={stacked} filled={filled} />;
}

/**
 * Said wherever a link is offered while the page it opens is not up: plainly, with the way to
 * fix it. `quiet` is for a screen whose own main button already goes there ("Publish the page
 * first"): the card says why and carries no second button.
 */
export function PageNotLive({ screen, quiet = false }: { screen: PeopleScreen; quiet?: boolean }) {
  if (screen.model.pageIsLive) return null;
  return (
    <ItemCard
      icon={Globe}
      title="Your page isn’t published yet."
      sub={quiet ? "A link opens nothing until the page is up. Publish it, then come back: every link is here, with the words to send." : "The links are ready to send, but whoever opens one sees a note that the page isn’t ready until you publish it."}
      action={quiet ? undefined : <Button href={screen.model.routes.publish}>Publish the page</Button>}
    />
  );
}

/**
 * Someone, or a household, that is no longer on the list (removed in another tab, or an old
 * address): said plainly inside the tool, with the way back. The plan itself is hers, or this
 * screen would not have loaded.
 */
export function GoneScreen({ screen }: { screen: PeopleScreen }) {
  return (
    <PeopleFlow
      screen={screen}
      title="That’s no longer on the list."
      lead="It may have been removed since you were last here. Everyone else is where you left them."
      action={
        <Button kind="primary" size="main" href={screen.model.routes.list}>
          Back to {PEOPLE.name.toLowerCase()}
        </Button>
      }
    />
  );
}

/**
 * While a screen of this tool loads: its bar, and paper where its words and cards will be.
 * `layout` is the screen's own ("list" for the list of everyone), so on a computer the rail is
 * there, or not, from the first frame.
 */
export function PeopleLoading({ label = `Loading ${PEOPLE.name.toLowerCase()}`, cards = 2, layout = "step" }: { label?: string; cards?: number; layout?: ScreenLayout }) {
  return (
    <StandaloneScreen layout={layout}>
      <FlowBar tool={PEOPLE.name} mark={PEOPLE.icon} backHref="/plans" backLabel="Back to Trips" />
      <Loading label={label}>
        <SkeletonTitle className="mt-[22px]" />
        <div className="mt-7 flex flex-col gap-3">
          {Array.from({ length: cards }, (_, index) => (index === 0 ? <SkeletonRows key={index} rows={3} /> : <SkeletonCard key={index} lines={3} />))}
        </div>
      </Loading>
    </StandaloneScreen>
  );
}
