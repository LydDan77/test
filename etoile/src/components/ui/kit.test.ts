import { Car, Plane } from "lucide-react";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PLAN_TOOLS } from "@/lib/templates";
import { Avatar, AvatarStack, initialOf, tintAt } from "./avatar";
import { Button, ChangeButton, RoundButton } from "./button";
import { ItemCard } from "./card";
import { cx } from "./cx";
import { currencySymbol, TextInput } from "./field";
import { FlowBar, Steps } from "./flow";
import { LookRow } from "./rows";
import { SectionHead } from "./section";
import { EmptyState, ErrorState, Loading } from "./states";
import { Status } from "./status";
import { ToolTile } from "./tile";
import { toolMeta, TOOLS } from "./tools";

// What the components put in the document: the parts a screen reader and a keyboard depend on.
// How they look is checked by eye, against the drawings, at /dev/kit.

const html = (element: ReactElement) => renderToStaticMarkup(element);
const h = createElement;

describe("cx", () => {
  it("joins what is there", () => {
    expect(cx("a", false, null, undefined, "", "b")).toBe("a b");
    expect(cx()).toBe("");
  });
});

describe("the ten tools", () => {
  it("are the plan's tools, in the same order", () => {
    expect(TOOLS.map((tool) => tool.key)).toEqual([...PLAN_TOOLS]);
  });

  it("are called what people call them", () => {
    expect(TOOLS.map((tool) => tool.name)).toEqual(["Flights", "Stay", "Car", "Rides", "Food", "Send ahead", "Who’s coming", "Schedule", "Money", "Share page"]);
    expect(toolMeta("send-ahead").name).toBe("Send ahead");
  });
});

describe("initials", () => {
  it("takes the first letter, whatever the alphabet", () => {
    expect(initialOf("Lydia Hartley")).toBe("L");
    expect(initialOf("  élodie")).toBe("É");
    expect(initialOf("李雷")).toBe("李");
    expect(initialOf("")).toBe("?");
  });

  it("gives the four tints out by order", () => {
    expect([0, 1, 2, 3, 4, 5].map(tintAt)).toEqual(["gold", "dawn", "day", "dusk", "gold", "dawn"]);
    expect(tintAt(-1)).toBe("dusk");
  });

  it("are hidden from a screen reader: the names are written out beside them", () => {
    expect(html(h(Avatar, { name: "Tom", waiting: true }))).toMatch(/^<span aria-hidden="true"[^>]*border-dashed[^>]*>T<\/span>$/);
    const stack = html(h(AvatarStack, { people: [{ name: "Lydia" }, { name: "Nora" }, { name: "Elsie" }, { name: "June" }], max: 3 }));
    expect(stack).toMatch(/^<span aria-hidden="true"/);
    expect(stack).toContain("+1");
    expect(stack).not.toContain(">J<");
  });
});

describe("Status", () => {
  it("is always a word plus a shape, and the shape is decoration", () => {
    for (const kind of ["done", "going", "wait", "none", "next"] as const) {
      const out = html(h(Status, { kind, children: "Words" }));
      expect(out, kind).toContain("Words");
      expect(out, kind).toMatch(/<svg[^>]*aria-hidden="true"/);
    }
  });

  it("a plain figure has no shape", () => {
    expect(html(h(Status, { kind: "plain", children: "$4,280 so far" }))).not.toContain("<svg");
  });

  it("'needs you' is the ringed star and gold-ink words", () => {
    const out = html(h(Status, { kind: "next", children: "Needs you" }));
    expect(out).toContain("var(--star-ring)");
    expect(out).toContain("text-next-ink");
  });
});

describe("Button", () => {
  it("is a button of type button unless told otherwise", () => {
    expect(html(h(Button, { kind: "primary", children: "Find a minivan" }))).toMatch(/^<button type="button"/);
    expect(html(h(Button, { kind: "primary", type: "submit", children: "Save the booking" }))).toMatch(/^<button type="submit"/);
  });

  it("is a link with an href, and opens another site in a new tab without a handle on this one", () => {
    expect(html(h(Button, { href: "/", children: "Home" }))).toMatch(/^<a [^>]*href="\/"/);
    const out = html(h(Button, { href: "https://example.com/", external: true, children: "See cars" }));
    expect(out).toContain('target="_blank"');
    expect(out).toContain('rel="noopener noreferrer"');
  });

  it("disabled: cannot be pressed, and looks it", () => {
    const out = html(h(Button, { kind: "primary", disabled: true, children: "Save" }));
    expect(out).toContain("disabled");
    expect(out).toContain("bg-surface-3");
    expect(out).not.toContain("bg-primary");
  });

  it("busy: says what is happening, keeps its look, ignores presses", () => {
    const out = html(h(Button, { kind: "primary", busy: true, busyLabel: "Opening Kayak…", children: "Find a minivan" }));
    expect(out).toContain('aria-busy="true"');
    expect(out).toContain("disabled");
    expect(out).toContain("bg-primary");
    // Both labels are there (so the size holds); the one not showing is hidden from everyone.
    expect(out).toMatch(/invisible"[^>]*aria-hidden="true"[^>]*>Find a minivan</);
    expect(out).toMatch(/>Opening Kayak…</);
  });

  it("keeps dates whole in its words", () => {
    expect(html(h(Button, { children: "Remind me Dec 12" }))).toContain("Dec 12");
  });

  it("Change and the round buttons say what they do", () => {
    expect(html(h(ChangeButton, { what: "pick up", href: "/" }))).toContain('aria-label="Change pick up"');
    expect(html(h(RoundButton, { icon: Car, label: "Back to the trip", href: "/" }))).toContain('aria-label="Back to the trip"');
  });
});

describe("the gold card and the gold tile", () => {
  it("the first thing that needs you carries the ringed star and says so in words", () => {
    const out = html(h(ItemCard, { next: true, icon: Car, kicker: "Car", title: "Find the minivan.", sub: "Book by Dec 5." }));
    expect(out).toContain("Car · needs you");
    expect(out).toContain("bg-next-bg");
    expect(out).toContain("bg-star");
    expect(out).toContain("Dec 5");
  });

  it("everything after it is a white card with a grey circle", () => {
    const out = html(h(ItemCard, { icon: Plane, kicker: "Flights", title: "3 people still need flights." }));
    expect(out).not.toContain("needs you");
    expect(out).toContain("bg-surface");
    expect(out).not.toContain("bg-star ");
  });

  it("a tile is one link; only 'next' is gold", () => {
    const next = html(h(ToolTile, { href: "/", icon: Car, name: "Car", status: "next", words: "Needs you" }));
    expect(next).toMatch(/^<a /);
    expect(next).toContain("bg-next-bg");
    const done = html(h(ToolTile, { href: "/", icon: Plane, name: "Flights", status: "done", words: "All 9 booked" }));
    expect(done).not.toContain("bg-next-bg");
  });
});

describe("a guided flow", () => {
  it("the steps say where you are", () => {
    const out = html(h(Steps, { names: ["Your trip", "Search", "Save it"], step: 2 }));
    expect(out).toContain('aria-label="Step 2 of 3"');
    expect(out.match(/aria-current="step"/g)?.length).toBe(1);
    expect(out).toMatch(/aria-current="step"[^>]*>.*Search/);
    expect(out).toContain("Done: ");
  });

  it("the bar has a way back and a way out, each with a name", () => {
    const out = html(h(FlowBar, { tool: "Rental car", trip: "Hartley Family Christmas", mark: "next", backHref: "/", closeHref: "/" }));
    expect(out).toContain('aria-label="Back to the trip"');
    expect(out).toContain('aria-label="Close"');
    expect(out).toContain("Rental car");
  });

  it("a filled-in answer names what Change changes", () => {
    const out = html(h(LookRow, { icon: Car, label: "Pick up", value: "Orlando airport (MCO)", because: "30 minutes after you land", change: { href: "/" } }));
    expect(out).toContain('aria-label="Change pick up"');
    expect(out).toContain("30 minutes after you land");
  });
});

describe("fields", () => {
  it("a label is tied to its field, and a mistake to both", () => {
    const out = html(h(TextInput, { label: "Confirmation", name: "confirmation", error: "We couldn’t find a confirmation number in that." }));
    const id = /<label for="([^"]+)"/.exec(out)?.[1];
    expect(id).toBeTruthy();
    const input = /<input [^>]*>/.exec(out)?.[0] ?? "";
    expect(input).toContain(`id="${id}"`);
    expect(input).toContain('name="confirmation"');
    expect(input).toContain('type="text"');
    expect(out).toContain('aria-invalid="true"');
    const described = /aria-describedby="([^"]+)"/.exec(out)?.[1];
    expect(out).toContain(`<p id="${described}"`);
    expect(out).toContain("edge-strong");
  });

  it("a hint is tied to its field; an optional field says so", () => {
    const out = html(h(TextInput, { label: "Who’s driving?", optional: true, hint: "Name on the licence." }));
    expect(out).toContain("Optional");
    const described = /aria-describedby="([^"]+)"/.exec(out)?.[1];
    expect(out).toContain(`<p id="${described}"`);
    expect(out).not.toContain("aria-invalid");
  });

  it("knows a currency's symbol", () => {
    expect(currencySymbol("USD")).toBe("$");
    expect(currencySymbol("EUR")).toBe("€");
    expect(currencySymbol("not a currency")).toBe("not a currency");
  });
});

describe("headings and states", () => {
  it("a count that changes is announced politely", () => {
    expect(html(h(SectionHead, { title: "3 things left", big: true, live: true }))).toContain('aria-live="polite"');
    expect(html(h(SectionHead, { title: "World clock" }))).not.toContain("aria-live");
  });

  it("a failure is announced; an empty state is not", () => {
    expect(html(h(ErrorState, { icon: Car, title: "We couldn’t open Kayak just now." }))).toContain('role="alert"');
    expect(html(h(EmptyState, { icon: Car, title: "Nothing planned yet." }))).not.toContain("role=");
  });

  it("loading says so to a screen reader", () => {
    const out = html(h(Loading, { label: "Loading your trips", children: h("span") }));
    expect(out).toContain('role="status"');
    expect(out).toContain('aria-busy="true"');
    expect(out).toContain("Loading your trips…");
  });
});
