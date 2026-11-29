"use client";

import { CloudOff, RotateCw } from "lucide-react";
import { useEffect } from "react";
import { applyStoredTheme } from "@/components/shell/theme-script";
import { Button } from "@/components/ui/button";
import { PlainScreen } from "@/components/ui/plain-screen";
import { ErrorState } from "@/components/ui/states";
import { BRAND } from "@/lib/brand";
import { fontVariables } from "./fonts";
import "./globals.css";

// The last resort: something went wrong in the root layout itself, so this screen replaces the
// whole document. It brings its own <html> and <body>, the app's styles and fonts, and puts the
// chosen theme back (the layout's own script is gone with the layout). Same words and buttons
// as src/app/error.tsx.

export default function GlobalError({ error, retry, reset }: { error: unknown; retry?: () => void; reset?: () => void }) {
  useEffect(() => {
    applyStoredTheme();
    const detail = error instanceof Error ? ((error as Error & { digest?: string }).digest ?? error.message) : String(error);
    console.error("[app] the app could not be shown:", detail);
  }, [error]);
  const again = retry ?? reset;
  return (
    <html lang="en" className={`${fontVariables} h-full`} suppressHydrationWarning>
      <body className="min-h-full">
        <title>{`That didn’t work just now · ${BRAND.name}`}</title>
        <PlainScreen>
          <ErrorState
            headingLevel="h1"
            icon={CloudOff}
            title="That didn’t work just now."
            action={
              again ? (
                <Button kind="primary" size="main" icon={RotateCw} onClick={() => again()}>
                  Try again
                </Button>
              ) : undefined
            }
            second={
              // A plain link on purpose: the app's own router may be what failed, and a full
              // load of "/" is the surest way out.
              // eslint-disable-next-line @next/next/no-html-link-for-pages
              <a href="/" className="inline-flex min-h-14 w-full items-center justify-center rounded-pill bg-surface-2 px-6 text-18 font-bold text-ink">
                Go home
              </a>
            }
          >
            Something went wrong on our side, not yours. Your trips are safe and where you left them. It usually works on the second try.
          </ErrorState>
        </PlainScreen>
      </body>
    </html>
  );
}
