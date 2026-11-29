"use client";

import { Printer } from "lucide-react";
import { Button } from "@/components/ui/button";

/** "Print it": opens the browser's own print window for the page it is on. */
export function PrintButton({ children = "Print it" }: { children?: string }) {
  return (
    <Button kind="primary" icon={Printer} onClick={() => window.print()}>
      {children}
    </Button>
  );
}
