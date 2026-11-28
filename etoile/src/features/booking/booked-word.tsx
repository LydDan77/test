"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { useToast } from "@/components/ui/toast";

// The quiet word after a save: "Your minivan is booked." It is said once: the address that
// asked for it is then swapped for the plain one, so a reload does not say it again.

export function BookedWord({ text, href }: { text: string; /** The same screen without "?booked=". */ href: string }) {
  const toast = useToast();
  const router = useRouter();
  const said = useRef(false);
  useEffect(() => {
    if (said.current) return;
    said.current = true;
    toast(text);
    router.replace(href as Route, { scroll: false });
  }, [toast, router, text, href]);
  return null;
}
