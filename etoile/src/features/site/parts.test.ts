import { Pin } from "lucide-react";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ItemCard } from "@/components/ui/card";
import { ShareOrCopyButton } from "@/components/ui/share-or-copy";

// Two small additions to the design system that the page and its tool rely on, as they reach
// the document.

const html = (element: ReactElement) => renderToStaticMarkup(element);
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- any component, with whatever props the test gives it
const h = createElement as (type: any, props?: Record<string, unknown> | null, ...children: unknown[]) => ReactElement;

describe("a button repeated on one screen says what it is about (A10)", () => {
  it("“Send link” takes a spoken name that starts with its visible words", () => {
    const out = html(h(ShareOrCopyButton, { path: "/hartley/g/token", title: "Hartley Family Christmas", copied: "Copied", "aria-label": "Send link: Dana and Chris" }, "Send link"));
    expect(out).toMatch(/<button[^>]*aria-label="Send link: Dana and Chris"/);
    expect(out).toContain(">Send link<");
  });

  it("without one, the button is named by its words alone", () => {
    const out = html(h(ShareOrCopyButton, { path: "/hartley", title: "Hartley Family Christmas" }, "Share"));
    expect(/<button[^>]*>/.exec(out)?.[0]).not.toContain("aria-label");
  });
});

describe("a host's pinned note is words to read, not a heading (A22)", () => {
  it("an item card can give its title as a paragraph", () => {
    const out = html(h(ItemCard, { icon: Pin, kicker: "From Lydia · Fri Nov 27", title: "Dinner moved to 7. Bring a swimsuit: there is a dock.", headingLevel: "p" }));
    expect(out).not.toMatch(/<h[1-6]/);
    expect(out).toMatch(/<p class="[^"]*font-bold[^"]*">Dinner moved to 7\./);
  });

  it("and is a heading unless it says so", () => {
    expect(html(h(ItemCard, { icon: Pin, title: "Find the minivan." }))).toMatch(/<h3[^>]*>Find the minivan\./);
  });
});
