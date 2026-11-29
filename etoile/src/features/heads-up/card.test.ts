import { Car, Check } from "lucide-react";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { RoundButton } from "@/components/ui/button";
import { ItemCard } from "@/components/ui/card";

// A Heads up card (finding D15): its picture, its title, one line, two quiet lines and at most
// one button; and, in its top corner, the one round tick that puts the note away. The corner is
// a slot of <ItemCard>, added for this screen.

const html = (element: ReactElement) => renderToStaticMarkup(element);

describe("a note's card", () => {
  it("has the tick beside its title, and everything under the title keeps the card's full width", () => {
    const corner = createElement(RoundButton, { kind: "quiet", icon: Check, type: "submit", label: "Put this away: Find the car." });
    const out = html(createElement(ItemCard, { icon: Car, title: "Find the car.", text: "Book by Dec 7.", why: "For Trip to Denver", corner }));
    // the title and the button share one row…
    expect(out).toMatch(/<div class="flex items-start gap-2"><h3 [^>]*>Find the car\.<\/h3><div [^>]*><button [^>]*aria-label="Put this away: Find the car\."/);
    // …and the line under them is outside that row
    expect(out).toMatch(/<\/button><\/div><\/div><p [^>]*>Book by Dec.7\.<\/p>/);
    // the button is a real 44px target
    expect(out).toMatch(/<button [^>]*class="[^"]*\bsize-11\b/);
  });

  it("without one is exactly the card it always was", () => {
    const out = html(createElement(ItemCard, { icon: Car, title: "Find the car.", text: "Book by Dec 7." }));
    expect(out).not.toContain("items-start gap-2");
    expect(out).not.toContain("<button");
  });
});
