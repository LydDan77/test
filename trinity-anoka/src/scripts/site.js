/**
 * The small amount of JavaScript the site runs in the browser.
 * Every page works without it; this is what keeps things current and adds
 * the niceties.
 */
import { describe, todayIn, upcomingSunday, monthName, iso, sameDay, yearMap, monthDay, addDays } from '../lib/church-year.js';

const TZ = 'America/Chicago';
const ANOKA = { lat: 45.1916, lon: -93.3812 }; // the Senior Center
const root = document.documentElement;
const $ = (sel, el = document) => el.querySelector(sel);
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const SWATCH = { white: '#b98a1c', blue: '#2a4c9c', green: '#2f6b4f', purple: '#5b3f87', red: '#b3141c' };

/* ---------- the church year: season, color, and this Sunday ---------- */
function churchYear() {
  const now = todayIn(TZ);
  const today = describe(now.date);
  root.dataset.color = today.color;
  root.dataset.season = today.season;
  $$('[data-church-today]').forEach((el) => (el.textContent = today.label));

  const sunday = upcomingSunday(TZ);
  const info = describe(sunday);
  $$('[data-sunday]').forEach((card) => {
    const put = (key, text) => $$(`[data-sunday-${key}]`, card).forEach((el) => (el.textContent = text));
    put('kicker', sameDay(sunday, now.date) ? 'Today' : 'This Sunday');
    put('date', `${monthName(sunday)} ${sunday.getUTCDate()}`);
    put('title', info.title);
    card.style.setProperty('--sunday-color', SWATCH[info.color]);
    card.dataset.iso = iso(sunday);
  });
  return sunday;
}

/* ---------- Sunday morning's weather, because this is Minnesota ---------- */
const SKY = [
  [[0, 1], 'clear'],
  [[2], 'partly cloudy'],
  [[3], 'cloudy'],
  [[45, 48], 'foggy'],
  [[51, 53, 55, 56, 57], 'drizzly'],
  [[61, 63, 65, 66, 67, 80, 81, 82], 'rainy'],
  [[71, 73, 75, 77, 85, 86], 'snowy'],
  [[95, 96, 99], 'stormy'],
];
async function forecast(sunday) {
  const slots = $$('[data-forecast]');
  if (!slots.length) return;
  const day = iso(sunday);
  const key = `trinity-forecast-${day}`;
  let data;
  try {
    const cached = JSON.parse(sessionStorage.getItem(key) || 'null');
    if (cached && Date.now() - cached.at < 3600000) data = cached;
  } catch (e) {}
  if (!data) {
    try {
      const url =
        `https://api.open-meteo.com/v1/forecast?latitude=${ANOKA.lat}&longitude=${ANOKA.lon}` +
        `&hourly=temperature_2m,weather_code&temperature_unit=fahrenheit&timezone=${encodeURIComponent(TZ)}` +
        `&start_date=${day}&end_date=${day}`;
      const res = await fetch(url);
      if (!res.ok) return;
      const json = await res.json();
      const i = json.hourly.time.indexOf(`${day}T10:00`);
      if (i < 0) return;
      data = { at: Date.now(), temp: Math.round(json.hourly.temperature_2m[i]), code: json.hourly.weather_code[i] };
      try { sessionStorage.setItem(key, JSON.stringify(data)); } catch (e) {}
    } catch (e) {
      return; // No forecast is fine. The line simply stays hidden.
    }
  }
  const match = SKY.find(([codes]) => codes.includes(data.code)) || [[], 'fair'];
  const extra = data.temp <= 15 ? ' Bundle up.' : data.code >= 71 && data.code <= 86 && data.code !== 80 && data.code !== 81 && data.code !== 82 ? ' Allow a few extra minutes.' : '';
  slots.forEach((slot) => {
    $('[data-forecast-text]', slot).textContent = `The forecast for ten o’clock is ${data.temp}°F and ${match[1]}.${extra}`;
    slot.hidden = false;
  });
}

/* ---------- add this Sunday to a calendar ---------- */
function calendarFile() {
  document.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-ics]');
    if (!btn) return;
    const card = btn.closest('[data-sunday]');
    const day = (card && card.dataset.iso) || iso(upcomingSunday(TZ));
    // Work out what 10:00 in Anoka is in UTC on that date (it shifts with daylight saving).
    const guess = new Date(`${day}T16:00:00Z`);
    const hourInAnoka = Number(
      new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', hour12: false }).format(guess),
    );
    const start = new Date(guess.getTime() + (10 - hourInAnoka) * 3600000);
    const end = new Date(start.getTime() + 75 * 60000);
    const stamp = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    const title = $('[data-sunday-title]', card || document)?.textContent || 'Sunday worship';
    const ics = [
      'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Trinity Episcopal Church Anoka//EN', 'BEGIN:VEVENT',
      `UID:sunday-${day}@trinityanoka.org`, `DTSTAMP:${stamp(new Date())}`,
      `DTSTART:${stamp(start)}`, `DTEND:${stamp(end)}`,
      'SUMMARY:Holy Eucharist at Trinity Episcopal Church',
      `DESCRIPTION:${title}. Come as you are. Everyone is welcome.`,
      `LOCATION:${btn.dataset.location}`, 'END:VEVENT', 'END:VCALENDAR',
    ].join('\r\n');
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([ics], { type: 'text/calendar' }));
    link.download = `trinity-sunday-${day}.ics`;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
  });
}

/* ---------- menu, sticky header, text size ---------- */
function chrome() {
  const header = $('[data-header]');
  const onScroll = () => header && header.classList.toggle('is-stuck', window.scrollY > 8);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  const btn = $('[data-menu-btn]');
  const menu = $('[data-menu]');
  const setMenu = (open) => {
    if (!btn || !menu) return;
    menu.hidden = !open;
    // Start the list just below the masthead, wherever the page is scrolled to.
    const mast = $('[data-header]');
    if (open && mast) menu.style.paddingTop = `${Math.round(mast.getBoundingClientRect().bottom + 18)}px`;
    btn.setAttribute('aria-expanded', String(open));
    $('[data-menu-label]', btn).textContent = open ? 'Close' : 'Menu';
    document.body.classList.toggle('menu-open', open);
  };
  btn?.addEventListener('click', () => setMenu(btn.getAttribute('aria-expanded') !== 'true'));
  menu?.addEventListener('click', (e) => e.target.closest('a') && setMenu(false));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && btn?.getAttribute('aria-expanded') === 'true') {
      setMenu(false);
      btn.focus();
    }
  });
  window.matchMedia('(min-width: 66rem)').addEventListener('change', (e) => e.matches && setMenu(false));

  const SIZES = [
    ['1', 'normal', 'Text size'],
    ['1.125', 'large', 'Text: large'],
    ['1.25', 'larger', 'Text: larger'],
  ];
  const sizeBtn = $('[data-textsize]');
  const showSize = () => {
    let current = '1';
    try { current = localStorage.getItem('trinity-text') || '1'; } catch (e) {}
    const size = SIZES.find(([v]) => v === current) || SIZES[0];
    if (sizeBtn) {
      $('[data-textsize-label]', sizeBtn).textContent = size[2];
      sizeBtn.setAttribute('aria-label', `Text size: ${size[1]}. Press to change it.`);
    }
    return SIZES.indexOf(size);
  };
  showSize();
  sizeBtn?.addEventListener('click', () => {
    const next = SIZES[(showSize() + 1) % SIZES.length];
    root.style.setProperty('--text-scale', next[0]);
    try { localStorage.setItem('trinity-text', next[0]); } catch (e) {}
    showSize();
  });
}

/* ---------- video and map load only when someone asks for them ---------- */
function embeds() {
  document.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-embed]');
    if (!btn) return;
    const frame = document.createElement('iframe');
    frame.src = btn.dataset.embed;
    frame.title = btn.dataset.title || 'Embedded content';
    frame.loading = 'lazy';
    frame.allow = 'accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; fullscreen';
    frame.referrerPolicy = 'strict-origin-when-cross-origin';
    const holder = btn.closest('[data-embed-holder]') || btn.parentElement;
    $$('[data-embed-hide]', holder).forEach((el) => (el.hidden = true));
    btn.hidden = true;
    holder.classList.add('is-live');
    holder.append(frame);
  });
}

/* ---------- things with a date take themselves down ---------- */
function expiry() {
  const today = iso(todayIn(TZ).date);
  $$('[data-until]').forEach((el) => {
    if (el.dataset.until && el.dataset.until < today) el.hidden = true;
  });
  $$('[data-keep]').forEach((list) => {
    // Show only the next few dates in a list, however long ago the site was last rebuilt.
    const keep = Number(list.dataset.keep);
    let shown = 0;
    $$('[data-date]', list).forEach((item) => {
      const past = item.dataset.date < today;
      item.hidden = past || shown >= keep;
      if (!item.hidden) shown += 1;
    });
  });
}

/* ---------- forms ---------- */
function forms() {
  $$('form[data-form]').forEach((form) => {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!form.checkValidity()) return form.reportValidity();
      if (form.elements.company && form.elements.company.value) return; // a robot filled the hidden field
      const done = $(`[data-form-done="${form.dataset.form}"]`, form.parentElement);
      const first = (form.elements.name?.value || form.elements.first?.value || '').trim().split(' ')[0];
      const send = form.getAttribute('action');
      const button = $('button[type=submit]', form);
      if (send) {
        button.disabled = true;
        try {
          const res = await fetch(send, { method: 'POST', body: new FormData(form), headers: { Accept: 'application/json' } });
          if (!res.ok) throw new Error('send failed');
        } catch (e) {
          button.disabled = false;
          let note = $('.form__error', form);
          if (!note) {
            note = document.createElement('p');
            note.className = 'form__fine form__error';
            note.setAttribute('role', 'alert');
            form.append(note);
          }
          note.textContent = 'That did not go through. Please try again, or call us and we will sort it out.';
          return;
        }
      }
      if (done) {
        if (!send && !$('.form__demo', done)) {
          // Not connected yet: say so, so nobody thinks a message has gone anywhere.
          const note = document.createElement('p');
          note.className = 'form__demo';
          note.textContent = 'Draft note: nothing was sent. Below is what a visitor will see once this form is connected.';
          done.prepend(note);
        }
        $$('[data-form-name]', done).forEach((el) => (el.textContent = first ? `, ${first}` : ''));
        form.hidden = true;
        done.hidden = false;
        done.setAttribute('tabindex', '-1');
        done.focus({ preventScroll: true });
        done.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
    });
  });
  // A link elsewhere can pick the subject for you: /contact/?about=prayer
  const pickTopic = () => {
    const about = new URLSearchParams(location.search).get('about');
    if (!about) return;
    const input = $$('input[name=topic]').find((el) => (el.dataset.about || '').split(' ').includes(about));
    if (!input) return;
    input.checked = true;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };
  document.addEventListener('trinity:page', pickTopic);
  setTimeout(pickTopic, 0);
  // "What is this about?" on the contact form changes the helper text.
  $$('[data-topic-help]').forEach((help) => {
    const form = help.closest('form');
    const update = () => {
      const picked = form.querySelector('input[name=topic]:checked');
      $$('[data-topic]', help).forEach((el) => (el.hidden = !picked || el.dataset.topic !== picked.value));
    };
    form.addEventListener('change', update);
    update();
  });
}

/* ---------- the church year strip on the Worship page ---------- */
function yearStrip() {
  $$('[data-year]').forEach((strip) => {
    const spans = $$('[data-year-span]', strip);
    const detail = $('[data-year-detail]', strip.parentElement);
    const show = (btn) => {
      spans.forEach((s) => s.setAttribute('aria-pressed', String(s === btn)));
      if (!detail) return;
      detail.style.setProperty('--c', btn.style.getPropertyValue('--c'));
      $('[data-year-name]', detail).textContent = btn.dataset.name;
      $('[data-year-dates]', detail).textContent = btn.dataset.dates;
      $('[data-year-blurb]', detail).textContent = btn.dataset.blurb;
    };
    // Redraw from today's date, so the strip is right however old the last build is.
    const map = yearMap(todayIn(TZ).date);
    if (map.length === spans.length) {
      map.forEach((span, i) => {
        const btn = spans[i];
        const dates = `${monthDay(span.from)} to ${monthDay(addDays(span.to, -1))}`;
        btn.style.flex = `${span.days} 1 0`;
        btn.style.setProperty('--c', SWATCH[span.color]);
        btn.style.setProperty('--p', span.progress ?? 0.5);
        btn.classList.toggle('is-now', span.current);
        btn.dataset.name = span.name;
        btn.dataset.dates = dates;
        btn.dataset.blurb = span.blurb;
        const label = $('.sr-only', btn);
        if (label) label.textContent = `${span.name}, ${dates}`;
        if (span.current) show(btn);
      });
    }
    spans.forEach((s) => s.addEventListener('click', () => show(s)));
  });
}

/* ---------- review mode: the open questions, shown in place ---------- */
function review() {
  const box = $('[data-draft]');
  if (!box) return;
  const toggle = $('[data-draft-toggle]', box);
  const panel = $('[data-draft-panel]', box);
  const visibleMarks = () => $$('.tbc').filter((el) => el.offsetParent !== null);
  const render = () => {
    const marks = visibleMarks();
    const seen = new Map();
    marks.forEach((el) => !seen.has(el.dataset.tbc) && seen.set(el.dataset.tbc, el));
    $('[data-draft-count]', box).textContent = seen.size;
    const items = [...seen.values()]
      .map((el, i) => `<li><button type="button" data-goto="${i}">${el.dataset.q}</button></li>`)
      .join('');
    panel.innerHTML =
      `<h2>Still to confirm on this page</h2>` +
      (seen.size
        ? `<p>Each one is highlighted in yellow where it appears. Press a question to jump to it.</p><ol>${items}</ol>`
        : `<p>Nothing on this page is waiting on an answer.</p>`) +
      `<p><a href="/launch-checklist/">See the full launch checklist</a></p>`;
    $$('[data-goto]', panel).forEach((b) =>
      b.addEventListener('click', () => {
        const el = [...seen.values()][Number(b.dataset.goto)];
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
        el.classList.remove('is-flash');
        void el.offsetWidth;
        el.classList.add('is-flash');
      }),
    );
  };
  const set = (on) => {
    document.body.classList.toggle('review', on);
    panel.hidden = !on;
    toggle.setAttribute('aria-expanded', String(on));
    $('[data-draft-label]', box).textContent = on ? 'Hide draft notes' : 'Draft notes';
    $$('.tbc').forEach((el) => (on ? el.setAttribute('title', `To confirm: ${el.dataset.q}`) : el.removeAttribute('title')));
    if (on) render();
    try { sessionStorage.setItem('trinity-review', on ? '1' : ''); } catch (e) {}
  };
  toggle.addEventListener('click', () => set(!document.body.classList.contains('review')));
  document.addEventListener('trinity:page', render);
  render();
  let remembered = false;
  try { remembered = sessionStorage.getItem('trinity-review') === '1'; } catch (e) {}
  if (remembered || new URLSearchParams(location.search).has('review')) set(true);
}

/* ---------- the launch checklist remembers its ticks ---------- */
function checklist() {
  // Where the browser will keep nothing (a shared preview, some private windows), say so.
  let keeps = true;
  try {
    localStorage.setItem('trinity-check-test', '1');
    localStorage.removeItem('trinity-check-test');
  } catch (e) {
    keeps = false;
  }
  if (!keeps) $$('[data-ticks-note]').forEach((el) => (el.textContent = 'This view cannot remember ticks once it is closed.'));
  $$('[data-check]').forEach((box) => {
    const key = `trinity-check-${box.dataset.check}`;
    try {
      const saved = localStorage.getItem(key);
      if (saved !== null) box.checked = saved === '1';
    } catch (e) {}
    box.addEventListener('change', () => {
      try { localStorage.setItem(key, box.checked ? '1' : '0'); } catch (e) {}
    });
  });
  document.addEventListener('click', (e) => e.target.closest('[data-print]') && window.print());
}

const sunday = churchYear();
chrome();
embeds();
expiry();
forms();
calendarFile();
yearStrip();
checklist();
review();
forecast(sunday);
