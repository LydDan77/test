import { Car, Check, Clock, Undo2 } from "lucide-react";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { StandaloneScreen } from "@/components/shell/page";
import { TabTitle, tabTitle } from "@/components/shell/tab-title";
import { BRAND } from "@/lib/brand";
import { Checkbox, Segmented } from "./choice-inputs";
import { DateInput, TextArea, TextInput, TimeInput } from "./field";
import { FlowBar, FlowScaffold, Steps } from "./flow";
import { ItemCard } from "./card";
import { PlainScreen } from "./plain-screen";
import { NoteRow } from "./rows";
import { SectionHead } from "./section";
import { Answer, SheetPaper } from "./sheet-paper";
import { figtreeWidth } from "./text-width";
import { ToolTile } from "./tile";
import { ToastPill } from "./toast";

// What the review's fixes put in the document: one test (or more) for each finding that was
// fixed in a component and can be seen without a browser. What needs a browser (where the
// keyboard goes, a press, a width) is in e2e/kit.spec.ts.

const html = (element: ReactElement) => renderToStaticMarkup(element);
// Children are given as arguments here, as JSX gives them; createElement's own types want a
// required `children` inside the props.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- any component, with whatever props the test gives it
const h = createElement as (type: any, props?: Record<string, unknown> | null, ...children: unknown[]) => ReactElement;
const count = (out: string, piece: string) => out.split(piece).length - 1;

describe("a sheet has a way out that can be seen and named (A4)", () => {
  const answers = [h(Answer, { key: "a", likely: true, icon: Check, title: "Yes, delete it" }), h(Answer, { key: "b", icon: Undo2, title: "Keep it" })];

  it("with onClose the paper has a Close button, 44px round, pinned to its corner", () => {
    const out = html(h(SheetPaper, { title: "Delete this plan for good?", onClose: () => {} }, answers));
    const close = /<button[^>]*aria-label="Close"[^>]*>/.exec(out)?.[0] ?? "";
    expect(close).toContain('type="button"');
    expect(close).toContain("size-11");
    expect(close).toContain("absolute");
    // it stands outside the part that scrolls, so it stays in reach when the words are long
    const scroller = out.indexOf("overflow-y-auto");
    expect(scroller).toBeGreaterThan(-1);
    expect(out.indexOf('aria-label="Close"')).toBeGreaterThan(out.lastIndexOf("Keep it"));
  });

  it("the Close button comes after the answers, so the question is met first", () => {
    const out = html(h(SheetPaper, { title: "Delete this plan for good?", closable: true }, answers));
    expect(out.indexOf("Yes, delete it")).toBeLessThan(out.indexOf('aria-label="Close"'));
    expect(out.indexOf("Delete this plan for good?")).toBeLessThan(out.indexOf("Yes, delete it"));
  });

  it("a paper with no way to close (no onClose, not closable) has no dead button", () => {
    expect(html(h(SheetPaper, { title: "Did you book it?" }, answers))).not.toContain('aria-label="Close"');
  });
});

describe("a sheet's question can take the keyboard, so a question that deletes never opens on 'Yes' (A2)", () => {
  it("the question is focusable by script, is not a tab stop, and is how the sheet finds it", () => {
    const out = html(h(SheetPaper, { title: "Delete this plan for good?", titleId: "t" }, h(Answer, { icon: Check, title: "Yes, delete it" })));
    expect(out).toMatch(/<h2 id="t" tabindex="-1" data-sheet-title=""/);
    // the answers are marked too: focus="first" looks for the first thing in here
    expect(out).toContain('data-sheet-body=""');
  });

  it("the words keep clear of the Close button", () => {
    expect(html(h(SheetPaper, { title: "Delete?", closable: true }, null))).toMatch(/<h2[^>]*class="[^"]*pr-12/);
    const withKicker = html(h(SheetPaper, { kicker: "Christmas copy", title: "Delete?", closable: true }, null));
    expect(withKicker).toMatch(/<p class="[^"]*pr-12[^"]*">Christmas copy/);
    expect(withKicker).not.toMatch(/<h2[^>]*class="[^"]*pr-12/);
  });

  it("a sheet that holds a place field stands tall, so its list has room (F7)", () => {
    expect(html(h(SheetPaper, { title: "Where from?" }, null))).toContain("has-[[data-lookup]]:min-h-[calc(100dvh-24px)]");
  });
});

describe("a mistake in a form is spoken (A5)", () => {
  it("the sentence under a field is an alert, tied to the field", () => {
    for (const Field of [TextInput, TextArea, DateInput, TimeInput]) {
      const out = html(h(Field, { label: "Confirmation", name: "c", error: "Paste the confirmation first." }));
      const described = /aria-describedby="([^"]+)"/.exec(out)?.[1];
      expect(out).toContain(`<p id="${described}" role="alert" data-field-error=""`);
      expect(out).toContain('aria-invalid="true"');
    }
  });

  it("a hint is not an alert", () => {
    const out = html(h(TextInput, { label: "Who’s driving?", hint: "Name on the licence." }));
    expect(out).not.toContain('role="alert"');
    expect(out).not.toContain("data-field-error");
  });

  it("a tick box's mistake is spoken too", () => {
    expect(html(h(Checkbox, { label: "I agree", error: "Tick the box to go on." }))).toMatch(/<p id="[^"]+" role="alert" data-field-error=""/);
  });
});

describe("a date or time field keeps its ring on every keyboard stop (A13)", () => {
  it("the ring and the heavy edge hold while anything inside the field has the keyboard", () => {
    for (const Field of [DateInput, TimeInput]) {
      const input = /<input [^>]*>/.exec(html(h(Field, { label: "When", name: "when" })))?.[0] ?? "";
      for (const piece of ["focus-within:edge-strong", "focus-within:outline-3", "focus-within:outline-offset-3", "focus-within:outline-focus"]) expect(input).toContain(piece);
    }
  });
});

describe("the browser tab is named from what the screen shows (A8)", () => {
  it("the screen, then the trip, then the app", () => {
    expect(tabTitle("Flights", "Grandma June’s 80th")).toBe(`Flights · Grandma June’s 80th · ${BRAND.name}`);
    expect(tabTitle("Grandma June’s 80th")).toBe(`Grandma June’s 80th · ${BRAND.name}`);
    expect(tabTitle()).toBe(BRAND.name);
  });

  it("leaves out what is missing or said twice, and tidies the spaces", () => {
    expect(tabTitle("Car", undefined, null, false, "")).toBe(`Car · ${BRAND.name}`);
    expect(tabTitle("  World   clock ", "World clock")).toBe(`World clock · ${BRAND.name}`);
    expect(tabTitle(BRAND.name)).toBe(BRAND.name);
  });

  it("the flow bar names the tab from its tool and its trip", () => {
    const out = html(h(FlowBar, { tool: "Rental car", trip: "Hartley Family Christmas", mark: "next", backHref: "/", closeHref: "/" }));
    expect(out).toContain(`<title data-tab-title="">Rental car · Hartley Family Christmas · ${BRAND.name}</title>`);
    expect(count(out, "<title")).toBe(1);
  });

  it("…or from the words it is given; a specimen leaves the tab alone", () => {
    expect(html(h(FlowBar, { tool: "Money", trip: "Christmas", tab: "Change a cost", backHref: "/" }))).toContain(`>Change a cost · Christmas · ${BRAND.name}</title>`);
    expect(html(h(FlowBar, { tool: "Money", trip: "Christmas", tab: false, backHref: "/" }))).not.toContain("<title");
  });

  it("the whole scaffold does it, and <TabTitle> is there for a screen built from neither", () => {
    expect(html(h(FlowScaffold, { tool: "World clock", backHref: "/", title: "Where is everyone?" }))).toContain(`>World clock · ${BRAND.name}</title>`);
    expect(html(h(TabTitle, { parts: ["Your reply", "Hartley Family Christmas"] }))).toBe(`<title data-tab-title="">Your reply · Hartley Family Christmas · ${BRAND.name}</title>`);
  });
});

describe("the flow bar's names start in the same place on every screen (D33)", () => {
  it("back, then the names straight after it, then close at the far end", () => {
    const out = html(h(FlowBar, { tool: "Your name", backHref: "/", tab: false }));
    expect(out).toMatch(/<header class="flex min-h-16 items-center gap-3 py-2">/);
    expect(out).not.toContain("justify-between");
    expect(out).toMatch(/<div class="flex min-w-0 flex-1 items-center/);
  });
});

describe("the step line stays one row (D23)", () => {
  const need = (names: string[]) => {
    const out = html(h(Steps, { names, step: 1 }));
    const [, rem, px] = /--steps-need:calc\(([\d.]+)rem \+ (\d+)px\)/.exec(out) ?? [];
    return Number(rem) * 16 + Number(px);
  };

  it("knows the room its names need: short names fit a phone, long ones do not", () => {
    // a phone's column is 358px wide at the usual text size
    expect(need(["Your trip", "Search", "Save it"])).toBeLessThan(358);
    expect(need(["Who lands", "Rides", "Tell them"])).toBeLessThan(358);
    for (const long of [
      ["Who lands when", "Choose rides", "Tell everyone"],
      ["Which night", "Where from", "Save it"],
      ["What you’re sending", "Where and when", "Get the label"],
      ["Choose what shows", "Look it over", "Share"],
    ]) {
      expect(need(long), long.join(" · ")).toBeGreaterThan(358);
    }
  });

  it("the current step always keeps its name; the others give theirs up when the row is short", () => {
    const out = html(h(Steps, { names: ["Who lands when", "Choose rides", "Tell everyone"], step: 2 }));
    expect(out).toContain("[container-type:inline-size]");
    expect(count(out, "step-name-fit")).toBe(2);
    expect(out).toMatch(/aria-current="step"[^>]*>(?:(?!<\/li>).)*<span class="overflow-hidden"><span class="block pl-\[7px\]">Choose rides/);
    // every name is still in the document for a screen reader
    for (const name of ["Who lands when", "Choose rides", "Tell everyone"]) expect(out).toContain(name);
  });

  it("measures a line of Figtree near enough (never under, and within 5 in 100 over)", () => {
    // widths measured in the browser at 15px, weight 600
    const measured: [string, number][] = [
      ["Who lands when", 112.19],
      ["Choose rides", 88.94],
      ["What you’re sending", 139.89],
      ["Your trip", 58.59],
      ["Save it", 46.28],
    ];
    for (const [words, px] of measured) {
      const ours = figtreeWidth(words) * 15;
      expect(ours, words).toBeGreaterThanOrEqual(px - 0.5); // never under: a row must not be thought to fit when it does not
      expect(ours, words).toBeLessThan(px * 1.05); // the table is the bold face and ignores kerning ("Yo")
    }
    expect(figtreeWidth("")).toBe(0);
  });
});

describe("a tool on a computer is a guided step or a list (D13)", () => {
  it("a guided step stands on a card, 430 of column and 32 of padding, and asks for no rail", () => {
    const out = html(h(StandaloneScreen, null, "x"));
    expect(out).toContain('data-layout="step"');
    for (const piece of ["rail:max-w-[494px]", "rail:rounded-sheet", "rail:shadow-float", "rail:px-8"]) expect(out).toContain(piece);
    expect(out).toContain('data-screen="bare"');
  });

  it("a list tool keeps the rail and takes the 720 column", () => {
    const out = html(h(StandaloneScreen, { layout: "list" }, "x"));
    expect(out).toContain('data-layout="list"');
    expect(out).toContain("rail:ml-[264px]");
    expect(out).toContain("720px");
    expect(out).not.toContain("rail:shadow-float");
    // it asks the tabs to step aside on a phone only
    expect(out).toContain('data-screen="aside"');
    expect(out).not.toContain('data-screen="bare"');
  });

  it("the scaffold passes the layout on, and its pinned button is marked", () => {
    const out = html(h(FlowScaffold, { layout: "list", tool: "Schedule", backHref: "/", title: "Nine days.", action: h("button", null, "Add") }));
    expect(out).toContain('data-layout="list"');
    expect(out).toContain('data-flow-action=""');
  });
});

describe("small things", () => {
  it("a three-way choice keeps each option on one line and adds no tick (D31)", () => {
    const out = html(h(Segmented, { label: "Are you coming?", name: "reply", defaultValue: "no", options: [{ value: "yes", label: "I’m coming" }, { value: "no", label: "Can’t make it" }, { value: "maybe", label: "Not sure yet" }] }));
    expect(out).not.toContain("<svg");
    expect(count(out, "whitespace-nowrap")).toBe(3);
    // the chosen words are the mark in a contrast theme
    expect(count(out, 'data-mark=""')).toBe(3);
  });

  it("Heads up's two foot lines are two sentences to a screen reader (A22)", () => {
    const out = html(h(ItemCard, { icon: Car, title: "Find the minivan.", why: "For Hartley Family Christmas", from: "From your plan" }));
    expect(out).toContain('For Hartley Family Christmas</span><span class="sr-only">. </span><span class="block">From your plan');
    // one line alone needs nothing between
    expect(html(h(ItemCard, { icon: Car, title: "Find the minivan.", why: "For Christmas" }))).not.toContain("sr-only");
  });

  it("a section's link can say what it opens (A11)", () => {
    const out = html(h(SectionHead, { title: "Your sky", link: { href: "/you/sky", label: "Open", "aria-label": "Open your sky" } }));
    expect(out).toMatch(/<a [^>]*aria-label="Open your sky"[^>]*>Open<\/a>/);
  });

  it("a toast for something saved that lit nothing leads with a tick, not a star (A6)", () => {
    const star = html(h(ToastPill, null, "Your minivan is booked."));
    const tick = html(h(ToastPill, { mark: "tick" }, "Added to Sat Dec 19."));
    expect(star).toContain("var(--star");
    expect(tick).not.toContain("var(--star");
    expect(tick).toContain("Added to Sat Dec 19.");
    expect(tick).toMatch(/<span aria-hidden="true"[^>]*><svg/);
  });

  it("a tile that was just done glows once; the gold tile never does", () => {
    expect(html(h(ToolTile, { href: "/", icon: Car, name: "Car", status: "done", words: "Booked", fresh: true }))).toContain("motion:animate-glow");
    expect(html(h(ToolTile, { href: "/", icon: Car, name: "Car", status: "next", words: "Needs you", fresh: true }))).not.toContain("motion:animate-glow");
    expect(html(h(ToolTile, { href: "/", icon: Car, name: "Car", status: "done", words: "Booked" }))).not.toContain("motion:animate-glow");
  });

  it("a note that is only read is not a button (D25)", () => {
    const still = html(h(NoteRow, { still: true, icon: Clock }, "The time where everyone is."));
    expect(still).toMatch(/^<div /);
    expect(still).not.toContain("<button");
    expect(html(h(NoteRow, { icon: Clock, href: "/" }, "x"))).toMatch(/^<a /);
  });

  it("a screen outside the shell still has a way home (A9)", () => {
    const out = html(h(PlainScreen, null, h("h1", null, "We can’t find that page.")));
    expect(out).toMatch(/^<main /);
    expect(out).toContain(`aria-label="${BRAND.name}, home"`);
    expect(out).toContain('href="/"');
  });
});
