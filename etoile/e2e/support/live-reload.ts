import type { Browser, BrowserContext } from "@playwright/test";

// Keeping a spec's pages off the development server's live-reload channel.
//
// One development server is shared, and several people edit files while specs run. Every page
// it serves listens on a web socket (/_next/hmr) and reloads itself, or re-renders, whenever
// anyone's compile lands: a form half filled in by a test is emptied, a sheet that was open is
// closed. (For a while that channel also answered "restart" to every page that subscribed, so
// each page reloaded for ever and the server ran out of memory: hand-over H-9. That cause is
// fixed in next.config.ts; a real reload after someone's edit is still a reload.)
//
// Nothing in the specs tests live reload. So in development mode a page takes from that
// channel only what it needs to start, and never asks it for updates:
//  - binary frames (React's own debugging data) and the two greetings ("sync",
//    "turbopack-connected") come through: a fully silent channel stops a page from hydrating;
//  - "turbopack-subscribe" is not sent, so the server has nothing to tell this page about;
//  - "browser-logs" is not sent, so a spec's console noise stays out of the server's log.
//
// A production build has no such channel: there this does nothing at all.
//
// Use: import `test` and `expect` from "./support/test" instead of "@playwright/test". Every
// context of the spec is then covered, the ones it opens itself with browser.newContext()
// included. A spec that keeps the plain `test` calls keepOffLiveReload(context) itself.

const LIVE_RELOAD = /\/_next\/(webpack-)?hmr/;

/** True when the specs run against the development server (the default; see playwright.config.ts). */
export function onDevServer(): boolean {
  return process.env.E2E_MODE !== "start";
}

/** Takes this context's pages off the live-reload channel. Does nothing against a production build. */
export async function keepOffLiveReload(context: BrowserContext): Promise<void> {
  if (!onDevServer()) return;
  await context.routeWebSocket(LIVE_RELOAD, (socket) => {
    const server = socket.connectToServer();
    socket.onMessage((message) => {
      if (typeof message === "string" && /"turbopack-subscribe"|"browser-logs"/.test(message)) return;
      server.send(message);
    });
    server.onMessage((message) => {
      if (typeof message === "string" && !/"type":"(sync|turbopack-connected)"/.test(message)) return;
      socket.send(message);
    });
  });
}

const covered = new WeakSet<Browser>();

/**
 * The same for every context this browser opens from now on: the one a test is given and the
 * ones a spec opens itself. Safe to call more than once.
 */
export function keepBrowserOffLiveReload(browser: Browser): void {
  if (!onDevServer() || covered.has(browser)) return;
  covered.add(browser);
  const open = browser.newContext.bind(browser);
  browser.newContext = async (options) => {
    const context = await open(options);
    await keepOffLiveReload(context);
    return context;
  };
}
