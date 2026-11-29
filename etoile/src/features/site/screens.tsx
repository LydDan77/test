import "server-only";

import { ArrowRight, CircleHelp, ExternalLink, KeyRound, Link2, MessageCircleReply, PenLine, Share, UsersRound } from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";
import { AfterCard, PlanThumbnail } from "@/components/sky";
import { FinePrint, MoreFold } from "@/components/ui/asides";
import { Button } from "@/components/ui/button";
import { PageCard } from "@/components/ui/card";
import { CopyChip } from "@/components/ui/copy-chip";
import { Assure, FlowScaffold } from "@/components/ui/flow";
import { PageWords, PreviewFrame, QrBlock } from "@/components/ui/page-parts";
import { BringRow, LookList, LookRow, RowList } from "@/components/ui/rows";
import { Section, SectionHead, SectionSub } from "@/components/ui/section";
import { ShareOrCopyButton } from "@/components/ui/share-or-copy";
import { EmptyState, Loading, SkeletonRows, SkeletonTitle } from "@/components/ui/states";
import { Status } from "@/components/ui/status";
import { Mono } from "@/components/ui/tag";
import { toolMeta } from "@/components/ui/tools";
import { PageColumn } from "@/components/ui/page-parts";
import { previewSharePage } from "@/features/guest/load";
import { sectionLabel } from "@/features/guest/model";
import { pageOutline } from "@/features/guest/outline";
import { SharePage } from "@/features/guest/page-view";
import { pageName } from "@/features/plans/words";
import { pageAddress } from "@/lib/guest";
import { planPeopleStars, seedFromId } from "@/lib/constellation";
import { readSectionContent, sectionIsVisibleTo, sectionVisibility, GUESTS_ONLY_SECTION_TYPES, type SiteSection } from "@/lib/domain";
import { firstNightAt, skyPlace } from "@/lib/sky";
import { formatDate } from "@/lib/time";
import { AudienceButton, PartSwitches, PreviewChoice, PutUpButton, TakeDownButton, TakeDownSwitch, WhoShowsChoice, type PartRow } from "./controls";
import { AddressForm, ContactForm, PasscodeSetupForm, RepliesForm, WordsForm } from "./forms";
import type { SiteTool } from "./load";
import { qrSvg } from "./qr";
import { BUILT_IN_QUESTIONS } from "./words";

// The Share page tool: "Choose · Look · Share" (DESIGN.md section 7: choose what shows, look it over, share), and
// the small screens behind each "Change". Every screen is the flow's scaffold: one question,
// what the app already knows filled in, one main button.

const PAGE = toolMeta("page");
// Short names, so the step line stays one row on a phone at ordinary text size (finding D23).
export const SITE_STEPS = ["Choose", "Look", "Share"] as const;

/** Who the page is for, inside a sentence: "the family", "the team", "everyone". */
function audienceOf(tool: SiteTool): string {
  const { template, workMode } = tool.view.plan;
  if (template === "family_event") return "the family";
  if (template === "work") return workMode === "event" ? "the team" : "people";
  return "everyone";
}

/** "the family's page", for the middle of a sentence. */
const pageWords = (tool: SiteTool) => pageName(tool.view.plan).replace(/^The/, "the");

function barOf(tool: SiteTool) {
  const state = tool.view.tools.find((entry) => entry.tool === "page");
  const mark = state?.isNext ? ("next" as const) : tool.page?.isLive ? ("lit" as const) : PAGE.icon;
  return { tool: PAGE.name, trip: tool.view.plan.title, mark };
}

type FlowProps = Omit<ComponentProps<typeof FlowScaffold>, "tool" | "trip" | "mark" | "backHref" | "backLabel" | "closeHref" | "closeLabel">;

/** A screen of this tool. `back` is where the arrow goes: the trip from step 1, step 1 from everything else. */
function SiteFlow({ tool, back = "tool", ...rest }: { tool: SiteTool; back?: "trip" | "tool" | Route } & FlowProps) {
  const { routes } = tool;
  const backHref = back === "trip" ? routes.hub : back === "tool" ? routes.tool : back;
  return (
    <FlowScaffold
      // A very long name, or any word at twice the text size, wraps inside its card.
      className="[overflow-wrap:anywhere]"
      {...barOf(tool)}
      backHref={backHref}
      backLabel={back === "trip" ? "Back to the trip" : back === "tool" ? `Back to ${PAGE.name}` : "Back"}
      closeHref={routes.hub}
      closeLabel="Close and go to the trip"
      {...rest}
    />
  );
}

/** A plan with no page row: it cannot happen through the app, so say so plainly and offer the way back. */
function NoPage({ tool }: { tool: SiteTool }) {
  return (
    <SiteFlow tool={tool} back="trip" title="This plan has no page yet.">
      <Section>
        <EmptyState
          icon={PAGE.icon}
          title="Nothing to share yet."
          action={
            <Button kind="primary" size="main" href={tool.routes.hub}>
              Back to the trip
            </Button>
          }
        >
          Plans made here start with a page. This one is missing its page, which should not happen: tell us if it does.
        </EmptyState>
      </Section>
    </SiteFlow>
  );
}

/**
 * The trip's own small constellation, on the one step where she is about to act: "This lights
 * the page’s star." It makes no promise about how many things will be left (decision 5). With
 * `lit` it is the same card just after the act: the star blooms and the count is said, now
 * that it is known.
 */
function pageAfter(tool: SiteTool, lit = false): ReactNode {
  const { view, user, now, routes } = tool;
  if (!lit && !view.thingsLeft.items.some((item) => item.kind === "page")) return null;
  const place = skyPlace(view.plan.destination ?? user.home, { date: view.plan.startDate ?? undefined });
  const left = view.thingsLeft.count;
  return (
    <AfterCard place={place} night={firstNightAt(place, view.plan.startDate, now)} seed={seedFromId(view.plan.id)} stars={view.figure.stars} href={routes.hub} whose="the page’s" fresh={lit ? "page" : null}>
      {lit ? (left > 0 ? `${left} ${left === 1 ? "thing" : "things"} left.` : `${view.plan.title} is all set.`) : null}
    </AfterCard>
  );
}

// --- step 1: choose what shows ----------------------------------------------------------------------

/** The parts she can switch, in the page's own order. A part she has nothing to put in is not offered. */
const ALWAYS_OFFERED = new Set(["details", "schedule", "rsvp", "stay", "getting_there", "who", "arrivals", "bring", "weather", "local_time", "contact"]);

/** The parts that are about other people coming: not offered on a plan for one. */
const FOR_SEVERAL = new Set(["rsvp", "who", "arrivals", "bring"]);

function hasWords(section: SiteSection): boolean {
  switch (section.type) {
    case "faq":
      return (readSectionContent("faq", section.content)?.items.length ?? 0) > 0;
    case "costs":
      return Boolean(readSectionContent("costs", section.content)?.text);
    case "links":
      return (readSectionContent("links", section.content)?.items.length ?? 0) > 0;
    case "gifts": {
      const content = readSectionContent("gifts", section.content);
      return Boolean(content?.text || content?.items.length);
    }
    case "photos":
      return Boolean(readSectionContent("photos", section.content)?.albumUrl);
    default:
      return false;
  }
}

function firstWords(text: string | null | undefined, max = 56): string | null {
  const clean = text?.replace(/\s+/g, " ").trim();
  if (!clean) return null;
  return clean.length <= max ? clean : `${clean.slice(0, max).replace(/\s+\S*$/, "")}…`;
}

export function ChooseScreen({ tool }: { tool: SiteTool }) {
  const { view, page, routes } = tool;
  if (!page) return <NoPage tool={tool} />;
  const site = view.data.site!;
  const audience = audienceOf(tool);

  // A plan for one has nobody to reply, nobody to list and nobody to meet: those parts are not
  // offered, and the screen does not talk about "everyone" (finding T20).
  const justOne = view.plan.people <= 1 && view.data.people.length <= 1;
  const rows: PartRow[] = [];
  for (const section of site.sections) {
    if (!ALWAYS_OFFERED.has(section.type) && !hasWords(section)) continue;
    if (justOne && FOR_SEVERAL.has(section.type) && !section.enabled) continue;
    const label = sectionLabel(section.type, view.words, view.plan.template);
    if (!label) continue;
    rows.push({ type: section.type, name: label.name, sub: label.from, enabled: section.enabled });
  }

  const details = site.sections.find((section) => section.type === "details");
  const welcome = details ? (readSectionContent("details", details.content)?.text ?? null) : null;
  const contact = site.sections.find((section) => section.type === "contact");
  const asker = contact ? (readSectionContent("contact", contact.content)?.people[0] ?? null) : null;
  const asked = BUILT_IN_QUESTIONS.filter((question) => site.rsvpQuestions.some((candidate) => candidate.builtIn === question.builtIn)).map((question) => question.ask.toLowerCase());
  const own = site.rsvpQuestions.filter((question) => !question.builtIn).length;
  const askedLine = [asked.length > 0 ? `We ask ${asked.length === 1 ? asked[0] : `${asked.slice(0, -1).join(", ")} and ${asked[asked.length - 1]}`}` : "Just “I’m coming” or “Can’t make it”", own > 0 ? `${own === 1 ? "and your own question" : `and your ${own} questions`}` : null].filter(Boolean).join(", ");
  const needsPasscode = page.access === "passcode" && !page.hasPasscode;

  return (
    <SiteFlow
      tool={tool}
      back="trip"
      steps={SITE_STEPS}
      step={1}
      title={justOne ? "What should the page show?" : `What should ${audience} see?`}
      lead={justOne ? "A page to send to whoever should know where you’ll be. Each part fills itself in from your plan; switch off anything you’d rather keep to yourself." : "Each part fills itself in from your plan. Switch off anything you’d rather keep to yourselves."}
      action={
        <Button kind="primary" size="main" href={routes.look()} iconEnd={ArrowRight}>
          Look it over
        </Button>
      }
    >
      <Section gap="tight" aria-labelledby="h-parts">
        <SectionHead id="h-parts" title="On the page" />
        <PartSwitches planId={view.plan.id} rows={rows} labelledBy="h-parts" />
        {/* Exactly true: her own number does reach invited guests, as a "Text" button, when she adds it under Who to ask (findings D27, P23). */}
        <Assure icon={KeyRound}>Never on the page: prices, confirmation codes, door codes, private notes or anyone’s email. The only phone number is the one you choose under Who to ask, and only invited guests can use it.</Assure>
      </Section>

      <Section aria-labelledby="h-yours">
        <SectionHead id="h-yours" title="Yours to decide" />
        <LookList aria-labelledby="h-yours">
          <LookRow icon={PenLine} label="Your words" value={firstWords(welcome) ?? "Nothing written yet"} sub={site.announcement?.text ? `Pinned: ${firstWords(site.announcement.text, 48)}` : undefined} change={{ href: routes.words, children: welcome ? "Change" : "Write" }} />
          <LookRow icon={CircleHelp} label="Who to ask" value={asker?.name ?? "Nobody named yet"} sub={asker?.phone ? `${asker.phone}, as a “Text” button for invited guests only` : asker ? "No number: the page says “Ask”" : undefined} change={{ href: routes.contact, children: asker ? "Change" : "Add" }} />
          {justOne && !page.repliesOpen ? null : (
            <LookRow icon={MessageCircleReply} label="When they reply" value={page.replyDeadline ? `Reply by ${formatDate(page.replyDeadline, { weekday: true })}` : "No reply-by day"} sub={`${askedLine}.`} change={{ href: routes.replies }} />
          )}
          <LookRow icon={Link2} label="The page’s address" value={<Mono>{pageAddress(tool.origin, page.slug).shown}</Mono>} change={{ href: routes.address }} />
          <LookRow
            icon={KeyRound}
            label="Passcode"
            value={page.access === "passcode" ? (page.hasPasscode ? "On" : "On, but none chosen yet") : "Off"}
            sub={page.access === "passcode" ? (page.hasPasscode ? "The address alone opens nothing" : "Choose one before the page goes up") : "Anyone with the address can open it"}
            change={{ href: routes.passcode, children: needsPasscode ? "Choose" : "Change" }}
          />
        </LookList>
      </Section>
    </SiteFlow>
  );
}

// --- step 2: look it over ---------------------------------------------------------------------------

export function LookScreen({ tool, as }: { tool: SiteTool; as: "guest" | "anyone" }) {
  const { view, page, routes, now, user } = tool;
  if (!page) return <NoPage tool={tool} />;
  const site = view.data.site!;
  const model = previewSharePage(view, as, now);
  const guestModel = as === "guest" ? model : previewSharePage(view, "guest", now);
  const who = guestModel?.household?.who ?? null;
  const on = site.sections.filter((section) => section.enabled && section.type !== "cover" && section.type !== "announcement" && section.type !== "rsvp" && sectionLabel(section.type, view.words, view.plan.template));
  const whoOn = site.sections.some((section) => section.type === "who" && section.enabled);

  return (
    <SiteFlow
      tool={tool}
      steps={SITE_STEPS}
      step={2}
      title="Here’s the page."
      lead={`Exactly what they’ll see. ${page.isLive ? "It’s up now." : "Nobody can open it until you put it up."}`}
      after={page.isLive ? undefined : pageAfter(tool)}
      action={
        page.isLive ? (
          <Button kind="primary" size="main" href={routes.share} iconEnd={ArrowRight}>
            Share it
          </Button>
        ) : (
          <PutUpButton planId={view.plan.id} next={routes.justUp} passcodeHref={routes.passcode} />
        )
      }
    >
      <Section gap="tight" aria-label="Whose eyes">
        <PreviewChoice as={as} guestHref={routes.look()} anyoneHref={routes.look("anyone")} />
      </Section>
      {on.length > 0 ? (
        <Section gap="tight" aria-label="Who sees what">
          <MoreFold more="Change who sees what" fewer="Done">
            <p id="h-audience" className="mt-4 mb-3 text-17 text-ink-2">
              {page.access === "passcode" ? "With a passcode on, everyone who gets in is a guest." : "A guest is someone who opened their own link. Anyone else has only the address."}
            </p>
            <RowList as="ul" aria-labelledby="h-audience">
              {on.map((section) => {
                const label = sectionLabel(section.type, view.words, view.plan.template)!;
                const everyone = sectionIsVisibleTo(section, "everyone");
                const fixed = GUESTS_ONLY_SECTION_TYPES.has(section.type);
                return (
                  <BringRow
                    key={section.type}
                    title={label.name}
                    status={<Status kind={everyone ? "going" : "done"}>{everyone ? "Anyone with the address" : fixed ? "Guests only, always" : "Guests only"}</Status>}
                    action={fixed ? undefined : <AudienceButton planId={view.plan.id} type={section.type} name={label.name} visibility={sectionVisibility(section)} />}
                  />
                );
              })}
            </RowList>
            {whoOn ? (
              <div className="mt-4">
                <WhoShowsChoice planId={view.plan.id} level={site.whoIsComing} />
              </div>
            ) : null}
          </MoreFold>
        </Section>
      ) : null}
      <Section gap="tight" aria-label="The page">
        {model ? (
          <PreviewFrame
            caption={as === "guest" ? (who ? `As ${who} will see it, through their own link.` : "As a guest will see it. Add people in Who’s coming to see it through their link.") : "As anyone who only has the address will see it."}
            label={as === "guest" ? "The page as a guest sees it" : "The page as anyone with the address sees it"}
          >
            <SharePage page={model} token={as === "guest" && model.household ? "preview" : null} units={user.units} extras={null} now={now} preview />
          </PreviewFrame>
        ) : null}
        {/* The picture above is nothing to a screen reader: the same page, as words (finding A18). */}
        {model ? (
          <MoreFold className="mt-3" more="Read the page as words" fewer="Hide the words">
            <PageWords className="mt-3" aria-label={as === "guest" ? "The page as a guest reads it" : "The page as anyone with the address reads it"} parts={pageOutline(model)} />
          </MoreFold>
        ) : null}
      </Section>

    </SiteFlow>
  );
}

// --- step 3: share ----------------------------------------------------------------------------------

export function ShareScreen({ tool, justUp = false }: { tool: SiteTool; /** She has this moment put the page up: its star is seen coming on. */ justUp?: boolean }) {
  const { view, page, routes, origin, now, user } = tool;
  if (!page) return <NoPage tool={tool} />;
  const name = pageWords(tool);

  if (!page.isLive) {
    return (
      <SiteFlow tool={tool} back={routes.look()} steps={SITE_STEPS} step={3} title={page.status === "draft" ? "The page isn’t up yet." : "The page is down."} lead={`Put it up and you get its address, a code to scan, and a link for each ${view.words.party}.`} after={pageAfter(tool)} action={<PutUpButton planId={view.plan.id} next={routes.justUp} passcodeHref={routes.passcode} />}>
        <Section gap="tight">
          <Assure icon={KeyRound}>{page.status === "draft" ? "Nothing has been shared. Until you put it up, the address shows “This page isn’t available”." : "Replies and everything people told the page are kept. Put it up and the same links work again."}</Assure>
        </Section>
      </SiteFlow>
    );
  }

  // One address, written from where the app is really being served: the link, the scan code and the printed words agree (P22).
  const { url, shown: address } = pageAddress(origin, page.slug);
  const qr = qrSvg(url);
  const place = skyPlace(view.plan.destination ?? user.home, { date: view.plan.startDate ?? undefined, gathering: view.plan.template === "family_event" });
  const seed = seedFromId(view.plan.id);
  const replied = page.counts.people - page.counts.noReply;
  const households = page.householdLinks.filter((household) => view.data.people.some((person) => person.partyId === household.partyId));
  const party = view.words.party;

  return (
    <SiteFlow
      tool={tool}
      back={routes.look()}
      steps={SITE_STEPS}
      step={3}
      title="The page is up."
      lead={households.length > 0 ? `Post the address in the group chat, or send each ${party} its own link so the page knows who they are.` : "Send the address to whoever should have it."}
      after={justUp ? pageAfter(tool, true) : undefined}
    >
      <Section gap="tight" aria-labelledby="h-address">
        <SectionHead id="h-address" title="The address" />
        <PageCard
          thumb={
            <Link href={page.path as Route} aria-label={`Open ${name}`} className="flex-none rounded-chip">
              <PlanThumbnail size="page" place={place} night={firstNightAt(place, view.plan.startDate, now)} seed={seed} stars={planPeopleStars({ seed, people: view.data.people }).stars.map(({ id, state, mag }) => ({ id, state, mag }))} />
            </Link>
          }
          address={address}
          status={
            page.repliesOpen && page.counts.people > 1 ? (
              <Status kind={page.counts.noReply === 0 ? "done" : "going"}>
                {replied} of {page.counts.people} have replied
              </Status>
            ) : (
              <Status kind="done">Up now</Status>
            )
          }
          action={
            <ShareOrCopyButton icon="share" path={page.path} title={view.plan.title} copied="Link copied">
              Share
            </ShareOrCopyButton>
          }
        />
        <div className="mt-3 flex flex-col gap-2.5">
          <CopyChip label="The link" value={url} mono />
          <Button block icon={ExternalLink} href={page.path as Route}>
            Open the page
          </Button>
        </div>
        {page.access === "passcode" ? <Assure icon={KeyRound}>It asks for the passcode. Send that too, or send each {party} its own link: those never ask.</Assure> : null}
      </Section>

      <Section aria-labelledby="h-qr">
        <SectionHead id="h-qr" title="A code to scan" />
        <QrBlock svg={qr} label={`QR code for ${address}`} address={address} />
        <FinePrint>Hold it up, or print this screen. A phone’s camera opens the page.</FinePrint>
      </Section>

      <Section aria-labelledby="h-links">
        <SectionHead id="h-links" title={`Each ${party}’s own link`} />
        {households.length > 0 ? (
          <>
            <SectionSub>Their names are already on it, and it never asks for a passcode. Keep each one for the people it’s for.</SectionSub>
            <RowList as="ul" aria-labelledby="h-links">
              {households.map((household) => {
                const people = view.data.people.filter((person) => person.partyId === household.partyId);
                const coming = people.filter((person) => person.rsvpStatus === "yes").length;
                const replied = people.filter((person) => person.rsvpStatus === "yes" || person.rsvpStatus === "no" || person.rsvpStatus === "maybe").length;
                return (
                  <BringRow
                    key={household.partyId}
                    title={household.name}
                    status={<Status kind={replied === 0 ? "wait" : replied < people.length ? "going" : "done"}>{replied === 0 ? "No reply yet" : `${coming} of ${people.length} coming`}</Status>}
                    action={
                      // One "Send link" per household: each says whose it is, after the words it shows (finding A10).
                      <ShareOrCopyButton icon="share" path={household.path} title={view.plan.title} copied="Copied" aria-label={`Send link: ${household.name}`}>
                        Send link
                      </ShareOrCopyButton>
                    }
                  />
                );
              })}
            </RowList>
            <div className="mt-3 flex">
              <Button block icon={Share} href={routes.send}>
                Write the messages for me
              </Button>
            </div>
          </>
        ) : (
          <EmptyState
            icon={UsersRound}
            headingLevel="h2"
            title="Nobody to send it to yet."
            action={
              <Button kind="primary" size="main" href={routes.people}>
                Add people
              </Button>
            }
          >
            Add the {view.words.people} and each {party} gets a link of its own.
          </EmptyState>
        )}
      </Section>

      <Section aria-labelledby="h-down">
        <SectionHead id="h-down" title="When it comes down" />
        <TakeDownSwitch planId={view.plan.id} on={page.unpublishOn !== null} when={page.unpublishOn ? `On ${formatDate(page.unpublishOn, { weekday: true })}${view.plan.endDate ? ", 30 days after the last day" : ""}` : "30 days after the last day"} />
        <div className="mt-3">
          <TakeDownButton planId={view.plan.id} pageName={name} />
        </div>
        <FinePrint>
          Opened {page.viewCount} {page.viewCount === 1 ? "time" : "times"} so far.
        </FinePrint>
      </Section>
    </SiteFlow>
  );
}

// --- the small screens behind each "Change" ---------------------------------------------------------

export function WordsScreen({ tool }: { tool: SiteTool }) {
  const { view, page, routes } = tool;
  if (!page) return <NoPage tool={tool} />;
  const site = view.data.site!;
  const details = site.sections.find((section) => section.type === "details");
  const bring = site.sections.find((section) => section.type === "bring");
  return (
    <SiteFlow tool={tool} title="What would you like to say?" lead="A few words of your own. Everything else on the page comes from your plan.">
      <WordsForm
        planId={view.plan.id}
        back={routes.tool}
        welcome={details ? (readSectionContent("details", details.content)?.text ?? "") : ""}
        pinned={site.announcement?.text ?? ""}
        bring={bring && typeof bring.content.note === "string" ? bring.content.note : ""}
        audience={audienceOf(tool)}
      />
    </SiteFlow>
  );
}

export function ContactScreen({ tool }: { tool: SiteTool }) {
  const { view, page, routes, user } = tool;
  if (!page) return <NoPage tool={tool} />;
  const contact = view.data.site!.sections.find((section) => section.type === "contact");
  const first = contact ? (readSectionContent("contact", contact.content)?.people[0] ?? null) : null;
  return (
    <SiteFlow tool={tool} title="Who should they ask?" lead="The page ends with “Questions?” and this name.">
      <ContactForm planId={view.plan.id} back={routes.tool} name={first?.name ?? user.name.split(/\s+/)[0] ?? ""} phone={first?.phone ?? ""} />
    </SiteFlow>
  );
}

export function RepliesScreen({ tool }: { tool: SiteTool }) {
  const { view, page, routes } = tool;
  if (!page) return <NoPage tool={tool} />;
  const site = view.data.site!;
  const has = (builtIn: string) => site.rsvpQuestions.some((question) => question.builtIn === builtIn);
  const own = site.rsvpQuestions.find((question) => !question.builtIn && question.type === "text");
  return (
    <SiteFlow tool={tool} title="What should they tell you?" lead="Everyone is asked “I’m coming” or “Can’t make it”. The rest is up to you.">
      <RepliesForm planId={view.plan.id} back={routes.tool} replyBy={page.replyDeadline ?? ""} asks={{ diet: has("dietary"), arrival: has("arrival"), ride: has("needs_ride") }} own={own?.label ?? ""} maybe={site.allowMaybe} maxDate={view.plan.endDate ?? view.plan.startDate ?? undefined} />
    </SiteFlow>
  );
}

export function AddressScreen({ tool }: { tool: SiteTool }) {
  const { view, page, routes } = tool;
  if (!page) return <NoPage tool={tool} />;
  const sent = view.data.people.some((person) => person.role !== "organizer" && person.rsvpStatus !== "not_invited");
  return (
    <SiteFlow tool={tool} title="Where should the page live?" lead="Letters, numbers and hyphens. We’ll tell you as you type whether it’s free.">
      <AddressForm planId={view.plan.id} back={routes.tool} slug={page.slug} origin={tool.origin} />
      {page.isLive || sent ? (
        <Section gap="tight">
          <Assure icon={Link2}>Every link you’ve already sent starts with the old address. Change it and you’ll need to send them again.</Assure>
        </Section>
      ) : null}
    </SiteFlow>
  );
}

export function PasscodeScreen({ tool }: { tool: SiteTool }) {
  const { view, page, routes } = tool;
  if (!page) return <NoPage tool={tool} />;
  return (
    <SiteFlow tool={tool} title="Should the page ask for a passcode?" lead="One shared word, for a page you’d rather not leave open. A phone that has entered it is remembered for a month.">
      <PasscodeSetupForm planId={view.plan.id} back={routes.tool} on={page.access === "passcode"} hasPasscode={page.hasPasscode} />
    </SiteFlow>
  );
}

// --- loading ----------------------------------------------------------------------------------------

/** Paper first: the question, then the card of rows where the parts will be. */
export function SiteLoading({ label = "Loading the page’s settings" }: { label?: string }) {
  return (
    <PageColumn pad className="pt-[calc(88px+env(safe-area-inset-top))]">
      <Loading label={label}>
        <SkeletonTitle />
        <SkeletonRows rows={5} className="mt-7" />
      </Loading>
    </PageColumn>
  );
}
