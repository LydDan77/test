import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import { redirects } from './src/data/redirects.js';

// The settings for the site builder. You should rarely need to touch this.
export default defineConfig({
  site: 'https://www.trinityanoka.org',
  trailingSlash: 'always',
  // Keeps the spaces between words when the pages are squeezed down for speed.
  compressHTML: true,
  // Forwards the old Google Sites addresses to the new pages.
  redirects,
  integrations: [sitemap({ filter: (page) => !page.includes('/launch-checklist/') })],
  vite: {
    build: {
      // Keeps the site working on older iPads and phones.
      cssTarget: ['chrome109', 'edge109', 'firefox102', 'safari15.4', 'ios15.4'],
    },
  },
});
