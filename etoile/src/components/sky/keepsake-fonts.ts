import "server-only";

import { readFile } from "node:fs/promises";
import path from "node:path";
import type { KeepsakeFonts } from "./keepsake-image";

// The three typefaces of DESIGN.md section 3, as data addresses, for the one picture that
// leaves the app (keepsakeSvg). Read once from the same @fontsource files next/font loads
// (src/app/fonts.ts) and kept for the life of the server. If a file cannot be read the
// picture is still made: it falls back to the reader's own faces.

const FILES = {
  text: "@fontsource-variable/figtree/files/figtree-latin-wght-normal.woff2",
  moment: "@fontsource-variable/fraunces/files/fraunces-latin-full-normal.woff2",
  momentItalic: "@fontsource-variable/fraunces/files/fraunces-latin-full-italic.woff2",
} as const;

let loaded: Promise<KeepsakeFonts> | null = null;

async function read(file: string): Promise<string | undefined> {
  try {
    const bytes = await readFile(path.join(process.cwd(), "node_modules", file));
    return `data:font/woff2;base64,${bytes.toString("base64")}`;
  } catch {
    return undefined;
  }
}

export function keepsakeFonts(): Promise<KeepsakeFonts> {
  loaded ??= Promise.all([read(FILES.text), read(FILES.moment), read(FILES.momentItalic)]).then(([text, moment, momentItalic]) => ({ text, moment, momentItalic }));
  return loaded;
}
