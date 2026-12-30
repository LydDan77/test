// Checks every link between pages in the built site. Run after `npm run build`.
// It catches the mistake that is easiest to make: a link to a page or a section
// that does not exist (or no longer does).
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const pages = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full);
    else if (name.endsWith('.html')) pages.push(full);
  }
};
walk(dist);

const ids = new Map();
const html = new Map();
for (const file of pages) {
  const text = readFileSync(file, 'utf8');
  html.set(file, text);
  ids.set(file, new Set([...text.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1])));
}
const fileFor = (path) => {
  const clean = path.startsWith('/') ? path.slice(1) : path;
  for (const candidate of [join(dist, clean, 'index.html'), join(dist, clean)]) {
    if (existsSync(candidate) && statSync(candidate).isFile()) return candidate;
  }
  return null;
};

let bad = 0;
let checked = 0;
for (const [file, text] of html) {
  const here = '/' + file.slice(dist.length).replace('index.html', '');
  for (const [, href] of text.matchAll(/<a\s[^>]*href="([^"]+)"/g)) {
    if (href.startsWith('http') || href.startsWith('mailto:') || href.startsWith('tel:')) continue;
    checked += 1;
    const [pathAndQuery, hash] = href.split('#');
    const path = pathAndQuery.split('?')[0];
    const target = path ? fileFor(path) : file;
    if (!target) {
      bad += 1;
      console.log(`  ${here}  ->  ${href}   (no such page)`);
    } else if (hash && !ids.get(target)?.has(hash)) {
      bad += 1;
      console.log(`  ${here}  ->  ${href}   (no section with that name)`);
    }
  }
}
console.log(bad ? `\n${bad} broken link(s) out of ${checked}.` : `All ${checked} internal links work, across ${pages.length} pages.`);
process.exit(bad ? 1 : 0);
