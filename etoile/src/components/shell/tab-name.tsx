"use client";

import { useEffect } from "react";

// The <title> itself, and its place in the head. React lifts a <title> into the document's
// head and puts the newest one first, so a screen's own name normally wins over the page's
// static `metadata` title. "Normally" is not always: when the two arrive in the other order
// (a screen that is part of the page's static shell), the page's static title lands in front
// and the tab would say "Car" where the screen said "Car · Grandma June's 80th". So while this
// one is on screen it puts itself back in front of the framework's title.
//
// It only ever steps in front of a title that is not a screen's own. If a screen's own title
// is first already (this one, a copy of it the server sent, or another screen's) it does
// nothing: two of these must never move each other in turn, for ever. It moves only its own
// element; the framework's stays untouched, and is first again the moment this screen is left.
//
// Use <TabTitle> (./tab-title), which builds the words; this is its client half.

/** A stop that should never be reached: no page changes its titles this often. */
const MOVES_AT_MOST = 40;

export function TabName({ title }: { title: string }) {
  useEffect(() => {
    const head = document.head;
    let moves = 0;
    const keepFirst = () => {
      const first = head.querySelector("title");
      if (!first || first.hasAttribute("data-tab-title")) return;
      const mine = Array.from(head.querySelectorAll<HTMLTitleElement>("title[data-tab-title]")).find((element) => element.textContent === title);
      if (!mine || ++moves > MOVES_AT_MOST) return;
      head.insertBefore(mine, first);
    };
    keepFirst();
    const observer = new MutationObserver(keepFirst);
    observer.observe(head, { childList: true });
    return () => observer.disconnect();
  }, [title]);
  return <title data-tab-title="">{title}</title>;
}
