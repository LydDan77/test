import { BRAND } from "@/lib/brand";
import { TabName } from "./tab-name";

// The browser tab's name (and so the name in history, in a list of windows, and the first
// thing a screen reader says when a tab is opened): the screen, then the trip, then the app.
//
//   Flights · Grandma June's 80th · Étoile
//   Grandma June's 80th · Étoile
//   Heads up · Étoile
//
// Two plans open in two tabs must not both be called "Trip". A screen that knows which plan it
// is showing says so by rendering <TabTitle> where the plan is known (inside the <Suspense>
// that loaded it): React lifts a <title> into the document's head from anywhere in the page,
// and a screen's own title wins over the page's static `metadata` title, which stays as the
// name shown while the page loads (and when the plan cannot be found).
//
// <FlowScaffold> and <FlowBar> do it for you from `tool` and `trip`; <Page tab={[plan.title]}>
// does it for a screen with tabs. Use <TabTitle> yourself only where the plan is known deeper
// in the page than those (a trip's cover inside its <Suspense>, a guest's own screens), and
// tabTitle() where a string is wanted (generateMetadata).

type Part = string | null | undefined | false;

/** "Flights · Grandma June's 80th · Étoile": the parts that are there, then the app's name. */
export function tabTitle(...parts: Part[]): string {
  const said: string[] = [];
  for (const part of parts) {
    const words = typeof part === "string" ? part.replace(/\s+/g, " ").trim() : "";
    // a tool named after its trip, or a part given twice, is said once
    if (words && !said.includes(words)) said.push(words);
  }
  if (!said.includes(BRAND.name)) said.push(BRAND.name);
  return said.join(" · ");
}

/**
 * Names the browser's tab from where it is rendered.
 *
 *   <TabTitle parts={[plan.title]} />                 a trip
 *   <TabTitle parts={["Your reply", plan.title]} />   a guest's screen
 */
export function TabTitle({ parts }: { parts: readonly Part[] }) {
  return <TabName title={tabTitle(...parts)} />;
}
