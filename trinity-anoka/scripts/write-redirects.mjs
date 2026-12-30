// Writes the old-address forwarding rules in the two formats web hosts read.
// Runs by itself before every build. Edit src/data/redirects.js, not the outputs.
import { writeFileSync } from 'node:fs';
import { redirects } from '../src/data/redirects.js';

const root = new URL('../', import.meta.url);
const pairs = Object.entries(redirects);

// Vercel
writeFileSync(
  new URL('vercel.json', root),
  JSON.stringify(
    {
      $schema: 'https://openapi.vercel.sh/vercel.json',
      trailingSlash: true,
      redirects: pairs.flatMap(([source, destination]) => [
        { source, destination, permanent: true },
        { source: `${source}/`, destination, permanent: true },
      ]),
    },
    null,
    2,
  ) + '\n',
);

// Netlify and Cloudflare Pages
writeFileSync(
  new URL('public/_redirects', root),
  '# Written by scripts/write-redirects.mjs. Edit src/data/redirects.js instead.\n' +
    pairs.map(([from, to]) => `${from} ${to} 301`).join('\n') +
    '\n',
);

console.log(`Wrote ${pairs.length} forwarding rules.`);
