// Folds the whole built site into ONE file that opens in any browser, with no
// web server and no internet connection. Handy for emailing a preview to
// someone, or for showing the site on a laptop in a meeting.
//
//   npm run build
//   npm run bundle        ->  preview/trinity-preview.html
//
// How it works: every page's content is placed in the one file, and a few
// lines of script at the bottom show the right page when a link is pressed.
// Fonts and photographs are written into the file itself.
//
// The same file can be published as a shared page for people to open from a
// link. Shown that way it sits inside a frame that cannot save files, print or
// load other websites, so the script below explains those buttons instead of
// leaving them dead.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const outFile = join(root, 'preview', 'trinity-preview.html');

if (!existsSync(join(dist, 'index.html'))) {
  console.error('There is no built site yet. Run "npm run build" first.');
  process.exit(1);
}

// The pages to include, in menu order. Anything else shows the "not found" page.
const PAGES = ['/', '/plan-your-visit/', '/worship/', '/our-story/', '/neighbors/', '/events/', '/give/', '/contact/', '/launch-checklist/', '/404/'];
const fileFor = (page) => (page === '/' ? 'index.html' : page === '/404/' ? '404.html' : join(page.slice(1), 'index.html'));

const MIME = { woff2: 'font/woff2', webp: 'image/webp', svg: 'image/svg+xml', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' };
const asData = (path) => {
  const type = MIME[path.split('.').pop().toLowerCase()];
  if (!type) throw new Error(`Do not know how to embed ${path}`);
  return `data:${type};base64,${readFileSync(join(dist, path)).toString('base64')}`;
};

// What the browser tab says when the file opens, and a plain description of the page.
const TITLE = 'Trinity Episcopal Church, Anoka: website draft';
const ABOUT = 'A draft of a new website for Trinity Episcopal Church in Anoka, Minnesota, for the church to review before anything goes live. All of its pages are in this one page: use the menu to move between them, and the Draft notes button to see what still needs confirming. It looks like a printed parish bulletin, black on white with one red. Also called a website preview, mock-up or prototype.';

const html = Object.fromEntries(PAGES.map((page) => [page, readFileSync(join(dist, fileFor(page)), 'utf8')]));
const MAIN = /<main\b[^>]*>[\s\S]*?<\/main>/;

// ---- 1. Pictures: keep one sensible size of each, stored once ---------------
const pictures = new Map(); // file -> key
const keyFor = (file) => {
  if (!pictures.has(file)) pictures.set(file, `p${pictures.size}`);
  return pictures.get(file);
};
const WIDE_ENOUGH = 900;
const onePicture = (tag) => {
  const src = tag.match(/\ssrc="([^"]+)"/)?.[1];
  if (!src || !src.startsWith('/')) return tag;
  let file = src;
  const srcset = tag.match(/\ssrcset="([^"]+)"/)?.[1];
  if (srcset) {
    const sizes = srcset.split(',').map((part) => {
      const [url, width] = part.trim().split(/\s+/);
      return { url, width: parseInt(width, 10) };
    }).sort((a, b) => a.width - b.width);
    file = (sizes.find((s) => s.width >= WIDE_ENOUGH) || sizes[sizes.length - 1]).url;
  }
  return tag
    .replace(/\ssrcset="[^"]*"/, '')
    .replace(/\ssizes="[^"]*"/, '')
    .replace(/\ssrc="[^"]+"/, ` data-picture="${keyFor(file.slice(1))}"`);
};
const withPictures = (markup) => markup.replace(/<img\b[^>]*>/g, onePicture);

// The front page supplies everything around the content: masthead, menu, footer.
const shell = withPictures(html['/'].replace(MAIN, '<!--pages-->'));

// ---- 2. Every page's content, side by side ----------------------------------
const mains = PAGES.map((page, i) => {
  let main = html[page].match(MAIN)?.[0];
  if (!main) throw new Error(`No <main> found in ${fileFor(page)}`);
  if (i > 0) main = main.replace('<main id="main"', '<main hidden');
  return withPictures(main);
}).join('\n');

// ---- 3. Styles and script, written into the file ------------------------------
const unique = (list) => [...new Set(list)];
const all = Object.values(html);
const sheets = unique(all.flatMap((h) => [...h.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map((m) => m[1])));
const looseStyles = unique(all.flatMap((h) => [...h.replace(MAIN, '').matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1])));
const scripts = unique(all.flatMap((h) => [...h.matchAll(/<script type="module" src="([^"]+)"><\/script>/g)].map((m) => m[1])));

const css = [...sheets.map((href) => readFileSync(join(dist, href), 'utf8')), ...looseStyles]
  .join('\n')
  .replace(/url\((\/_astro\/[^)]+)\)/g, (_, path) => `url(${asData(path.slice(1))})`);
const js = scripts.map((src) => readFileSync(join(dist, src), 'utf8')).join('\n').replace(/<\/script/g, '<\\/script');

// ---- 4. The few lines that turn pages ----------------------------------------
const turner = `
(function () {
  var PICTURES = ${JSON.stringify(Object.fromEntries([...pictures].map(([file, key]) => [key, asData(file)])))};
  var each = function (list, fn) { Array.prototype.forEach.call(list, fn); };
  each(document.querySelectorAll('img[data-picture]'), function (img) { img.src = PICTURES[img.getAttribute('data-picture')]; });

  var pages = {};
  var names = {};
  function nameOf(path) { return path.replace(/\\//g, '') || 'home'; }
  each(document.querySelectorAll('main[data-page]'), function (main) {
    var path = main.getAttribute('data-page');
    pages[path] = main;
    names[nameOf(path)] = path;
  });
  var shown = pages['/'];

  function find(id) {
    if (!id) return null;
    try { return shown.querySelector('#' + CSS.escape(id)) || document.getElementById(id); } catch (e) { return null; }
  }
  function show(to) {
    var main = pages[to.path] || pages['/404/'];
    Object.keys(pages).forEach(function (path) {
      var on = pages[path] === main;
      pages[path].hidden = !on;
      if (on) pages[path].id = 'main'; else pages[path].removeAttribute('id');
    });
    shown = main;
    var here = main.getAttribute('data-page');
    document.title = main.getAttribute('data-title') + ' (draft)';
    var mast = document.querySelector('[data-header]');
    if (mast) mast.classList.toggle('mast--home', here === '/');
    each(document.querySelectorAll('.nav a, .sheet__list a'), function (a) {
      var href = a.getAttribute('href');
      if (href === here || (href !== '/' && here.indexOf(href) === 0)) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
    if (to.about) {
      each(main.querySelectorAll('input[name=topic]'), function (input) {
        if ((input.getAttribute('data-about') || '').split(' ').indexOf(to.about) < 0) return;
        input.checked = true;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      });
    }
    if (to.review && !document.body.classList.contains('review')) {
      var notes = document.querySelector('[data-draft-toggle]');
      if (notes) notes.click();
    }
    document.dispatchEvent(new Event('trinity:page'));
    // Turn the page at once, without the gentle scrolling used for jumps within a page.
    var root = document.documentElement;
    root.style.scrollBehavior = 'auto';
    var target = find(to.hash);
    if (target) target.scrollIntoView(); else window.scrollTo(0, 0);
    root.style.scrollBehavior = '';
  }

  // Each page has a name that goes in the address after a # (…#worship), so a
  // link can open on any page and the browser's Back button works.
  var waiting = null;
  function named() {
    try { return decodeURIComponent((location.hash || '').slice(1)); } catch (e) { return ''; }
  }
  function go(to) {
    var name = nameOf(pages[to.path] ? to.path : '/404/');
    if (name === (named() || 'home')) { show(to); return; }
    waiting = to;
    try { location.hash = name; } catch (e) { waiting = null; show(to); }
  }
  window.addEventListener('hashchange', function () {
    var name = named() || 'home';
    var to = waiting;
    waiting = null;
    if (!to || nameOf(pages[to.path] ? to.path : '/404/') !== name) to = names[name] ? { path: names[name] } : null;
    if (to) show(to);
  });

  // Shown inside a frame (a shared preview), the page cannot save files, print,
  // or load other websites. Say so where a button would otherwise do nothing.
  var framed = false;
  try { framed = window.self !== window.top; } catch (e) { framed = true; }
  if (framed) {
    document.documentElement.className += ' framed';
    // The weather line asks another website, which the frame refuses: leave it out.
    each(document.querySelectorAll('[data-forecast]'), function (slot) { slot.removeAttribute('data-forecast'); });
    var explain = function (button, words, link) {
      var row = button.parentNode;
      var next = row.nextElementSibling;
      if (next && next.className.indexOf('framed-note') >= 0) return;
      var note = document.createElement('p');
      note.className = 'form__demo framed-note';
      note.appendChild(document.createTextNode(words));
      if (link) {
        var a = document.createElement('a');
        a.href = link; a.target = '_blank'; a.rel = 'noopener';
        a.appendChild(document.createTextNode('Open it in a new tab'));
        note.appendChild(document.createTextNode(' '));
        note.appendChild(a);
        note.appendChild(document.createTextNode('.'));
      }
      row.parentNode.insertBefore(note, next);
    };
    document.addEventListener('click', function (event) {
      var at = event.target && event.target.closest ? event.target : null;
      if (!at) return;
      var file = at.closest('[data-ics]');
      var outside = at.closest('[data-embed]');
      if (!file && !outside) return;
      event.stopPropagation();
      event.preventDefault();
      if (file) explain(file, 'Preview note: saving a file is switched off in this preview. On the live site this button puts Sunday’s service in your calendar.');
      else explain(outside, 'Preview note: this comes from another website, which cannot load inside the preview. On the live site it appears right here.', outside.getAttribute('data-embed'));
    }, true);
  }

  document.addEventListener('click', function (event) {
    if (event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    var a = event.target.closest ? event.target.closest('a[href]') : null;
    if (!a || a.target === '_blank' || a.hasAttribute('download')) return;
    var href = a.getAttribute('href');
    if (href.charAt(0) === '#') {
      // A jump within the page that is showing.
      event.preventDefault();
      var spot = find(href.slice(1));
      if (spot) {
        spot.scrollIntoView();
        if (!spot.hasAttribute('tabindex')) spot.setAttribute('tabindex', '-1');
        spot.focus({ preventScroll: true });
      }
      return;
    }
    if (href.charAt(0) !== '/') return; // another website, an email address or a phone number
    event.preventDefault();
    var parts = href.match(/^([^?#]*)(?:\\?([^#]*))?(?:#(.*))?$/);
    var query = new URLSearchParams(parts[2] || '');
    go({ path: parts[1], about: query.get('about'), review: query.has('review'), hash: parts[3] || null });
  });

  // Open on the page named in the address, if there is one.
  var first = named();
  if (first && first !== 'home' && names[first]) show({ path: names[first] });
})();
`.replace(/<\/script/g, '<\\/script');

// A page's name in the address must not also be the name of a section on some
// page, or the browser would jump to that section instead of turning the page.
const pageNames = PAGES.map((p) => p.replace(/\//g, '') || 'home');
const sectionNames = new Set([...(shell + mains).matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
const clash = pageNames.filter((name) => sectionNames.has(name));
if (clash.length) throw new Error(`These page names are also section names: ${clash.join(', ')}`);

// Puts back what someone had typed if a shared copy of the page reloads under them.
const restore = readFileSync(join(root, 'scripts', 'restore-fields.js'), 'utf8').trim().replace(/<\/script/g, '<\\/script');

// ---- 5. Put it together, starting from the front page --------------------------
let page = shell;
const iconSvg = existsSync(join(dist, 'favicon.svg')) ? asData('favicon.svg') : null;
page = page
  .replace(/^<!doctype html>/i, '<!DOCTYPE html>')
  .replace('<!--pages-->', () => mains)
  // Things that point at files on a web server, or that only matter to search engines.
  .replace(/<link rel="(?:preload|canonical|icon|apple-touch-icon|sitemap)"[^>]*>/g, '')
  .replace(/<meta (?:property="og:[^"]*"|name="twitter:[^"]*")[^>]*>/g, '')
  .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/g, '')
  .replace(/<meta name="robots"[^>]*>/g, '')
  .replace(/<link rel="stylesheet" href="[^"]+">/g, '')
  .replace(/<style\b[^>]*>[\s\S]*?<\/style>/g, (block) => (looseStyles.some((s) => block.includes(s)) ? '' : block))
  .replace(/<script type="module" src="[^"]+"><\/script>/g, '')
  .replace(/<title>[\s\S]*?<\/title>/, () => `<title>${TITLE}</title><meta name="claude:search" content="${ABOUT}">`)
  .replace('</head>', () => `<meta name="robots" content="noindex, nofollow">${iconSvg ? `<link rel="icon" href="${iconSvg}">` : ''}<style>${css}\n.framed [data-print]{display:none!important}.framed-note{margin-top:.8rem;text-align:left}</style></head>`)
  .replace('</body>', () => `<script>${turner}</script><script type="module">${js}</script><script type="module">${restore}</script></body>`);

mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, page);

const left = [...page.matchAll(/(?:src|href)="(\/_astro\/[^"]+)"/g)].map((m) => m[1]);
const size = (Buffer.byteLength(page) / 1024 / 1024).toFixed(1);
console.log(`Wrote preview/trinity-preview.html: ${PAGES.length} pages, ${pictures.size} pictures, ${size} MB.`);
if (left.length) console.warn(`Still pointing at separate files: ${unique(left).join(', ')}`);
