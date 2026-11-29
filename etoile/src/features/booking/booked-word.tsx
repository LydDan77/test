"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { useToast } from "@/components/ui/toast";

// The quiet word after something was saved that lit no star ("Dinner is sorted." for one night
// of several): a tick, said once. The address that asked for it is then swapped for the plain
// one, so a reload does not say it again.
//
// When a star did come on, the screen shows it coming on instead (<ToolAfter fresh>), and its
// title says the rest: no toast repeats it.

export function BookedWord({ text, href }: { text: string; /** The same screen without "?booked=". */ href: string }) {
  const toast = useToast();
  const router = useRouter();
  const said = useRef(false);
  useEffect(() => {
    if (said.current) return;
    said.current = true;
    toast(text, { mark: "tick" });
    router.replace(href as Route, { scroll: false });
  }, [toast, router, text, href]);
  return null;
}
