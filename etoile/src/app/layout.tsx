import type { Metadata, Viewport } from "next";
import { HydrationMarker } from "@/components/hydration-marker";
import { LIVE_RELOAD_OFF_SCRIPT, liveReloadIsOff } from "@/components/shell/live-reload-script";
import { PageFocus } from "@/components/shell/page-focus";
import { THEME_SCRIPT } from "@/components/shell/theme-script";
import { ToastProvider } from "@/components/ui/toast";
import { BRAND } from "@/lib/brand";
import { fontVariables } from "./fonts";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: BRAND.name, template: `%s · ${BRAND.name}` },
  description: BRAND.tagline,
  // Nothing in this app is meant for search engines yet; share pages never are.
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // The page paints under the notch and the home indicator; the shell pads itself with the
  // safe-area insets (src/components/shell).
  viewportFit: "cover",
  // The browser's own bars take the colour of the page (--bg), in light and in dark.
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#F3F5F9" },
    { media: "(prefers-color-scheme: dark)", color: "#070B1A" },
  ],
};

// Runs while the HTML is parsed, before first paint, so there is no light/dark flash.
// Stored value: "light" | "dark". Absent means "follow the system".
// Do not read a theme cookie here with cookies(): that would make every route wait on the request.
// (The script itself is shared with global-error.tsx: src/components/shell/theme-script.ts.)
const themeScript = THEME_SCRIPT;

// Motion (DESIGN.md section 11). Everything that moves is switched on by the class `motion` on
// <html>, which is left off when the person has asked for reduced motion. Without it every
// picture is simply complete and every change is instant. In CSS: the `motion:` variant.
//
// One more case leaves it off: the page's scripts never arrive. A figure that draws itself in
// starts from nothing and waits for React to say it has been seen; if React never runs (a
// script file blocked or lost on a bad connection), it would wait for ever, with its lines
// invisible. So if the page has not come alive five seconds after this ran, `motion` is taken
// away again and every picture is simply complete. HydrationMarker gives it back the moment
// React is running (window.__etoileAlive).
//
// And her own choice: "Keep the sky still" under You (finding A24), for people who do not know
// their phone has such a setting. It is kept on the device in localStorage under `motion`
// ("still"), like the theme, and read here before the first paint. The switch calls
// window.__etoileMotion after it changes, which looks again.
const motionScript = `(function(){try{var d=document.documentElement,m=window.matchMedia("(prefers-reduced-motion: reduce)"),alive=false,late=false,still=function(){try{return localStorage.getItem("motion")==="still"}catch(e){return false}},s=function(){d.classList.toggle("motion",!m.matches&&!late&&!still())};s();if(m.addEventListener)m.addEventListener("change",s);setTimeout(function(){if(!alive){late=true;s()}},5000);window.__etoileAlive=function(){alive=true;late=false;s()};window.__etoileMotion=s}catch(e){}})()`;

// The form guard. Until React is running on the page, a submitted form would go to the server
// as a plain browser POST. In this version of Next.js that is broken for partially prerendered
// pages: when the action returns a value instead of redirecting (a wrong password, a field
// error), the response has no document around it and the person sees a blank page. It only
// happens in a production build, on a slow connection, so tests against `next dev` never see it.
//
// So: a form submitted before the page is interactive is held, and sent the moment React is
// ready (HydrationMarker calls window.__etoileHydrated). Nothing is lost; the person just waits
// for the scripts they were already waiting for. Only POST forms are held (Server Actions);
// GET forms, such as a search box, are ordinary navigations and go through untouched.
// e2e/auth.spec.ts ("a form sent before the page's scripts have loaded") covers this.
const formGuardScript = `(function(){var ready=false,held=null;function hydrated(f){for(var k in f)if(k.lastIndexOf("__reactProps$",0)===0)return true;return false}function send(){var h=held;held=null;if(!h||!h.form.isConnected)return;var tries=0;(function go(){if(hydrated(h.form)||tries++>40){h.form.requestSubmit(h.submitter&&h.submitter.isConnected?h.submitter:undefined)}else{setTimeout(go,50)}})()}document.addEventListener("submit",function(e){var f=e.target;if(ready||!(f instanceof HTMLFormElement))return;if((f.getAttribute("method")||"get").toLowerCase()!=="post")return;e.preventDefault();e.stopPropagation();held={form:f,submitter:e.submitter}},true);window.__etoileHydrated=function(){ready=true;send()}})()`;

// Development only: pages stay off Next's live-reload channel, so nobody's compile reloads a
// page under somebody else's script (and no page is told to reload for ever). Start the
// server with ETOILE_LIVE_RELOAD=on to have hot reload back. See
// src/components/shell/live-reload-script.ts. Read from the server's own environment: it is
// not request data.
const liveReloadOff = liveReloadIsOff();

// The root layout is part of every page's static shell: it must stay synchronous and read
// nothing at request time (no cookies, no session, no database).
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // suppressHydrationWarning: the inline scripts may add data-theme and the class `motion`
    // before React hydrates.
    <html lang="en" className={`${fontVariables} h-full`} suppressHydrationWarning>
      <head>
        {liveReloadOff ? <script dangerouslySetInnerHTML={{ __html: LIVE_RELOAD_OFF_SCRIPT }} /> : null}
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
        <script dangerouslySetInnerHTML={{ __html: motionScript }} />
        <script dangerouslySetInnerHTML={{ __html: formGuardScript }} />
        {/* With scripts turned off the app cannot work: every page streams its content in and
            needs a script to show it. So only the one sentence below is shown, and nothing
            that pretends to be loading (a skeleton, "Loading…") stands under it for ever. */}
        <noscript>
          <style>{`body > :not(noscript) { display: none !important; }`}</style>
        </noscript>
      </head>
      <body className="min-h-full">
        <noscript>
          <p className="mx-auto max-w-[430px] p-6 text-17 text-ink">
            {BRAND.name} needs JavaScript to work. Please turn it on in your browser and reload this page.
          </p>
        </noscript>
        {/* One quiet word from the app, from anywhere: useToast() in a client component. */}
        <ToastProvider>{children}</ToastProvider>
        <HydrationMarker />
        {/* Where the keyboard is, and what is read out, when the screen changes (a page change,
            a pressed button that is gone, a mistake just shown). */}
        <PageFocus />
      </body>
    </html>
  );
}
