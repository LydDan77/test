import { test as base } from "@playwright/test";
import { keepBrowserOffLiveReload, keepOffLiveReload } from "./live-reload";

// `test` for a spec that runs against the shared development server:
//
//   import { expect, test } from "./support/test";
//
// It is Playwright's own `test` with one thing added: in development mode none of the spec's
// pages listen to the server's live-reload channel, so somebody else's edit cannot reload a
// page in the middle of a test (see ./live-reload). Everything else is unchanged, and against
// a production build nothing is added at all.

export const test = base.extend<{ offLiveReload: void }, { browserOffLiveReload: void }>({
  // Every context the spec opens itself with browser.newContext().
  browserOffLiveReload: [
    async ({ browser }, use) => {
      keepBrowserOffLiveReload(browser);
      await use();
    },
    { scope: "worker", auto: true },
  ],
  // The context each test is given. (Routing the same channel twice is harmless: the first
  // route answers.)
  offLiveReload: [
    async ({ context }, use) => {
      await keepOffLiveReload(context);
      await use();
    },
    { auto: true },
  ],
});

export { expect } from "@playwright/test";
export type { Browser, BrowserContext, Locator, Page } from "@playwright/test";
