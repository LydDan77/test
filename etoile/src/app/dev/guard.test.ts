import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { isDevGallery } from "@/proxy";

// The galleries under /dev are for building the app, not part of it (finding S13, hand-over
// H-1). A layout's guard alone answers 404 in a production build but the page beside it is
// still rendered, and its content ships in the response and in the build output. So every
// page and every route handler under src/app/dev says "not in production" itself, first thing,
// and the proxy answers before anything is rendered at all.
//
// The check the finding asked for is on the build ("no file under .next/server/app/dev holds
// the gallery"); a build cannot be run beside the shared development server, so this pins the
// thing that makes it true: the guard is the first statement of every one of them.

const DEV = path.dirname(fileURLToPath(import.meta.url));
const GUARD = 'if (process.env.NODE_ENV === "production") notFound();';

function filesNamed(dir: string, names: readonly string[]): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return filesNamed(full, names);
    return names.includes(entry.name) ? [full] : [];
  });
}

/** The body of the function a route file serves: a page's default export, a handler's GET. */
function servedBody(source: string): string | null {
  const start = source.search(/export (default )?(async )?function \w+\s*\(/);
  if (start < 0) return null;
  // Past the parameter list (it may hold braces of its own: a destructured props type).
  let depth = 0;
  let at = source.indexOf("(", start);
  for (; at < source.length; at++) {
    if (source[at] === "(") depth += 1;
    else if (source[at] === ")" && --depth === 0) break;
  }
  const open = source.indexOf("{", at);
  return open < 0 ? null : source.slice(open + 1);
}

/** The first statement of a function body, comments and blank lines aside. */
function firstStatement(body: string): string {
  const lines = body.split("\n").map((line) => line.trim());
  let inBlock = false;
  for (const line of lines) {
    if (inBlock) {
      if (line.includes("*/")) inBlock = false;
      continue;
    }
    if (line === "" || line.startsWith("//")) continue;
    if (line.startsWith("/*")) {
      inBlock = !line.includes("*/");
      continue;
    }
    return line;
  }
  return "";
}

describe("the galleries under /dev are not served in production", () => {
  const pages = filesNamed(DEV, ["page.tsx", "route.ts"]);

  it("finds the galleries: the kit and the sky, and their pages", () => {
    const names = pages.map((file) => path.relative(DEV, file));
    expect(names).toContain(path.join("kit", "page.tsx"));
    expect(names).toContain(path.join("sky", "page.tsx"));
    expect(names).toContain(path.join("sky", "keepsake", "image", "route.ts"));
    expect(names.length).toBeGreaterThanOrEqual(30);
  });

  it("every page and every route handler answers not-found itself, before anything else", () => {
    const unguarded = pages.filter((file) => {
      const body = servedBody(readFileSync(file, "utf8"));
      return body === null || firstStatement(body) !== GUARD;
    });
    expect(unguarded.map((file) => path.relative(DEV, file))).toEqual([]);
  });

  it("would notice a page that left the guard out, or put something before it", () => {
    const first = (source: string) => firstStatement(servedBody(source) ?? "");
    expect(first(`export default function A({ params }: { params: Promise<{ id: string }> }) {\n  // why\n  ${GUARD}\n  return null;\n}`)).toBe(GUARD);
    expect(first(`export async function GET(request: Request) {\n  /* a note\n     on two lines */\n  ${GUARD}\n}`)).toBe(GUARD);
    expect(first("export default function B() {\n  return <main />;\n}")).not.toBe(GUARD);
    expect(first(`export default function C() {\n  const sample = load();\n  ${GUARD}\n}`)).not.toBe(GUARD);
    expect(servedBody("const page = () => null;")).toBeNull();
  });

  it("and the proxy answers for every address under /dev before a page is rendered", () => {
    for (const file of pages) {
      const route = `/dev/${path.relative(DEV, path.dirname(file)).split(path.sep).join("/")}`.replace(/\/$/, "");
      expect(isDevGallery(route), route).toBe(true);
    }
    expect(isDevGallery("/dev")).toBe(true);
    expect(isDevGallery("/developers")).toBe(false);
    expect(isDevGallery("/plans/dev")).toBe(false);
  });
});
