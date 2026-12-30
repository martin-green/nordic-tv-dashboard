import { fillReport, reportData } from './report.js';
import { loadOwn } from './store.js';
import { CHANNELS, adKey, flatten, spend, summarise, months, activeByMonth, localDay, reviewSummary } from './model.js';

const $ = (id) => document.getElementById(id);
// Ad text and page titles come from other sites, so everything goes in as text, never as HTML.
function h(tag, props = {}, ...kids) {
  const el = tag.startsWith('svg:') ? document.createElementNS('http://www.w3.org/2000/svg', tag.slice(4)) : document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') el.style.cssText = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false));
  return el;
}
const link = (url, text) => (/^https?:\/\//.test(url || '') ? h('a', { href: url, target: '_blank', rel: 'noopener noreferrer' }, text) : text);

const state = { country: 'all', channel: 'all', area: 'all', outlet: 'all', brand: 'all', ads: 15, tests: 15, spendTable: false, monthTable: false };
const STORE = 'tv-dashboard-assumptions', FILTERS = 'tv-dashboard-filters';
// Set when this page is a saved report: the data is then in the file itself.
const EMBEDDED = JSON.parse($('report-data')?.textContent || 'null'), REPORT = EMBEDDED?.report;
// The app and the public site remember prices and filters in the browser. A saved report does not.
const SITE = REPORT?.site === true, REMEMBER = !REPORT || SITE;
let D, A, ROWS, BRANDS;

const compact = (n) => (n < 1000 ? String(Math.round(n)) : new Intl.NumberFormat('en', { notation: 'compact', maximumSignificantDigits: 3 }).format(n));
const money = (n) => `${A.currency === 'USD' ? '$' : `${A.currency} `}${compact(n)}`;
const range = (lo, hi, f) => (f(lo) === f(hi) ? f(lo) : `${f(lo)} – ${f(hi)}`);
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const month = (m) => `${MON[m % 100 - 1]} ${Math.floor(m / 100)}`;
const day = (d) => (d ? `${d % 100} ${MON[Math.floor(d / 100) % 100 - 1]} ${Math.floor(d / 10000)}` : 'Unknown');
const isoDay = (s) => day(Number(s.slice(0, 10).replaceAll('-', '')));
const color = (b) => `var(--${b})`;
const brandTag = (b) => h('span', { class: 'brand' }, h('span', { class: 'sw', style: `background:${color(b.id)}` }), b.name);

/* Tooltip */
function tip(e, title, rows) {
  const t = $('tip');
  t.replaceChildren(h('div', {}, title), ...rows.map(([v, label, c]) => h('div', {}, c && h('i', { style: `background:${c}` }), h('b', {}, v), label)));
  t.hidden = false;
  const box = e.target.getBoundingClientRect();
  const x = e.clientX ?? box.left + box.width / 2, y = e.clientY ?? box.top;
  t.style.left = `${Math.max(8, Math.min(x + 14, innerWidth - t.offsetWidth - 8))}px`;
  t.style.top = `${Math.max(8, Math.min(y + 14, innerHeight - t.offsetHeight - 8))}px`;
}
const hide = () => { $('tip').hidden = true; };
const hover = (title, rows) => ({ onpointermove: (e) => tip(e, title, rows), onpointerleave: hide, onfocus: (e) => tip(e, title, rows), onblur: hide, tabindex: 0, role: 'img', 'aria-label': `${title}: ${rows.map((r) => `${r[0]} ${r[1] || ''}`).join(', ')}` });

function saveFilters() {
  const { country, channel, area, outlet, brand } = state;
  if (REMEMBER) try { localStorage.setItem(FILTERS, JSON.stringify({ country, channel, area, outlet, brand })); } catch { /* storage is turned off or full */ }
}
// Skips choices that no longer exist, such as a brand that has been removed.
function restoreFilters() {
  const valid = { country: Object.keys(D.config.countries), channel: Object.keys(CHANNELS).filter((k) => k !== 'meta' || D.meta), area: ['electronics'], outlet: ['Nordic', 'International'], brand: BRANDS.map((b) => b.id) };
  try {
    const saved = JSON.parse(localStorage.getItem(FILTERS)) || {};
    for (const [k, list] of Object.entries(valid)) if (list.includes(saved[k])) state[k] = saved[k];
  } catch { /* nothing usable is saved */ }
}
function segment(id, key, options, after) {
  $(id).replaceChildren(...options.map(([value, label, disabled]) => h('button', {
    type: 'button', 'aria-pressed': String(state[key] === value), disabled, title: disabled || null,
    onclick: () => { state[key] = value; saveFilters(); after(); $(id).querySelector('[aria-pressed=true]')?.focus(); },
  }, label)));
}
const table = (heads, rows, cls = '') => h('div', { class: 'scroll' }, h('table', { class: cls },
  h('thead', {}, h('tr', {}, heads.map(([t, c]) => h('th', { class: c, scope: 'col' }, t)))),
  h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c, i) => h('td', { class: heads[i][1] }, c)))))));
const card = (title, sub, body, action) => h('div', { class: 'card' }, h('header', {}, h('div', {}, h('h3', {}, title), sub && h('p', { class: 'sub' }, sub)), action), body);
const toggle = (key) => h('button', { class: 'btn', type: 'button', onclick: () => { state[key] = !state[key]; renderAds(); } }, state[key] ? 'Show chart' : 'Show table');

function niceMax(v) {
  if (v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= v);
}

function spendChart(stats) {
  const W = 540, L = 74, R = 96, row = 46, H = row * BRANDS.length + 26, max = niceMax(Math.max(...stats.map((s) => s.spendHi)));
  const x = (v) => L + v / max * (W - L - R);
  const ticks = [0, .5, 1].map((t) => t * max);
  return h('svg:svg', { viewBox: `0 0 ${W} ${H}`, role: 'group', 'aria-label': 'Estimated spend range by brand' },
    ticks.map((t) => [h('svg:line', { x1: x(t), x2: x(t), y1: 0, y2: H - 24, stroke: t ? 'var(--grid)' : 'var(--axis)' }), h('svg:text', { x: x(t), y: H - 6, 'text-anchor': 'middle' }, money(t))]),
    BRANDS.map((b, i) => {
      const s = stats[i], y = i * row + 12;
      const label = s.known ? range(s.spendLo, s.spendHi, money) : 'No volume published';
      return h('svg:g', {},
        h('svg:text', { x: 0, y: y + 15, class: 'v' }, b.name),
        s.known ? h('svg:rect', { class: 'mark', x: x(s.spendLo), y, width: Math.max(3, x(s.spendHi) - x(s.spendLo)), height: 20, rx: 4, fill: color(b.id) }) : null,
        h('svg:text', { x: (s.known ? Math.max(x(s.spendHi), x(s.spendLo) + 3) : L) + 8, y: y + 15, class: 'v' }, label),
        h('svg:rect', { class: 'hit', x: 0, y: y - 10, width: W, height: row - 4, ...hover(b.name, [[label, 'estimated'], [String(s.known), 'ad placements with volume'], [String(s.pending), 'without volume yet']]) }));
    }));
}

function monthChart(series, list) {
  const W = 540, H = 250, L = 40, R = 74, T = 8, B = 26, max = niceMax(Math.max(1, ...series.flatMap((s) => s.values)));
  const x = (i) => L + i / Math.max(1, list.length - 1) * (W - L - R), y = (v) => T + (1 - v / max) * (H - T - B);
  // Keep the end labels readable when lines finish close together.
  const ends = series.map((s) => ({ s, y: y(s.values.at(-1)) })).sort((a, b) => a.y - b.y);
  ends.forEach((e, i) => { e.ly = i ? Math.max(e.y, ends[i - 1].ly + 15) : e.y; });
  // If that ran past the axis, move only the crowded labels back up.
  for (let i = ends.length - 1, floor = H - B; i >= 0; i--, floor -= 15) ends[i].ly = Math.min(ends[i].ly, floor);
  const cross = h('svg:line', { y1: T, y2: H - B, stroke: 'var(--axis)', visibility: 'hidden' });
  const show = (i) => (e) => { cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.setAttribute('visibility', 'visible'); tip(e, month(list[i]), series.map((s) => [String(s.values[i]), s.b.name, color(s.b.id)])); };
  const off = () => { cross.setAttribute('visibility', 'hidden'); hide(); };
  const step = (W - L - R) / Math.max(1, list.length - 1);
  return h('svg:svg', { viewBox: `0 0 ${W} ${H}`, role: 'group', 'aria-label': 'Ads running per month by brand' },
    [0, .5, 1].map((t) => [h('svg:line', { x1: L, x2: W - R, y1: y(t * max), y2: y(t * max), stroke: t ? 'var(--grid)' : 'var(--axis)' }), h('svg:text', { x: L - 8, y: y(t * max) + 4, 'text-anchor': 'end' }, compact(t * max))]),
    list.map((m, i) => (i % 3 === 0 ? h('svg:text', { x: x(i), y: H - 6, 'text-anchor': i ? 'middle' : 'start' }, month(m)) : null)),
    cross,
    series.map((s) => h('svg:polyline', { points: s.values.map((v, i) => `${x(i)},${y(v)}`).join(' '), fill: 'none', stroke: color(s.b.id), 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' })),
    ends.map(({ s, y: ey, ly }) => [
      Math.abs(ly - ey) > 3 ? h('svg:line', { x1: x(list.length - 1) + 5, y1: ey, x2: W - R + 14, y2: ly, stroke: 'var(--axis)' }) : null,
      h('svg:circle', { cx: x(list.length - 1), cy: ey, r: 4, fill: color(s.b.id), stroke: 'var(--surface)', 'stroke-width': 2 }),
      h('svg:text', { x: W - R + 17, y: ly + 4, class: 'v' }, s.b.name)]),
    list.map((m, i) => h('svg:rect', { class: 'hit', x: x(i) - step / 2, y: T, width: step, height: H - T - B, tabindex: 0, role: 'img', 'aria-label': `${month(m)}: ${series.map((s) => `${s.b.name} ${s.values[i]}`).join(', ')}`, onpointermove: show(i), onpointerleave: off, onfocus: show(i), onblur: off })));
}

function renderAds() {
  const chosen = ROWS.filter((r) => (state.channel === 'all' || r.channel === state.channel) && (state.area === 'all' || r.channel === 'meta' || r.ad.area === state.area));
  const rows = chosen.filter((r) => state.country === 'all' || r.country === state.country);
  const countries = Object.entries(D.config.countries);
  segment('f-country', 'country', [['all', 'All countries'], ...countries.map(([k, c]) => [k, c.name])], renderAds);
  segment('f-channel', 'channel', [['all', 'All channels'], ...Object.entries(CHANNELS).map(([k, n]) => [k, n, k === 'meta' && !D.meta ? 'Meta is not connected' : false])], renderAds);

  segment('f-area', 'area', [['all', 'All except phones'], ['electronics', 'Consumer electronics']], renderAds);

  if (!D.google && !D.meta) { $('ads-body').replaceChildren(h('p', { class: 'notice' }, REPORT ? 'There is no ad data here.' : 'No ad data yet. Press Refresh next to Google ads at the top.')); return; }
  $('ads-sub').textContent = `Google ads from the brands' own accounts${D.google ? `, shown between ${day(D.google.from)} and ${day(D.google.to)}` : ''}. Ads that Google files under "Internet & Telecom", which are mostly for phones, are left out. Google does not say which ads are for TVs: "Consumer electronics" is the closest group and also holds other electronics, including some phones.${D.meta ? ' Meta lists ordinary ads only if they reached someone in the EU, so ads shown only in Norway or Iceland are missing. Meta figures cover TV ads only.' : ' Meta is not connected, so Facebook and Instagram are missing.'}`;

  const by = (b) => rows.filter((r) => r.brand === b.id);
  const stats = BRANDS.map((b) => summarise(by(b), A));
  const tiles = h('div', { class: 'grid four' }, BRANDS.map((b, i) => {
    const s = stats[i];
    return h('div', { class: 'card' }, brandTag(b), h('div', { class: 'big' }, s.ads.toLocaleString('en')), h('div', { class: 'small' }, s.ads === 1 ? 'ad' : 'ads'),
      h('div', { class: 'small' }, s.known ? `Est. spend ${range(s.spendLo, s.spendHi, money)}` : 'No volume published'), state.channel !== 'meta' && b.adsNote && h('div', { class: 'small' }, b.adsNote));
  }));

  const pending = stats.reduce((n, s) => n + s.pending, 0), known = stats.reduce((n, s) => n + s.known, 0);
  const open = stats.reduce((n, s) => n + s.open, 0);
  const spendCard = card('Estimated spend on these ads', `Low to high. ${pending ? `${pending.toLocaleString('en')} of ${(pending + known).toLocaleString('en')} ad placements have no published volume and are left out.` : ''}${open ? ` ${open} very large ${open === 1 ? 'placement has' : 'placements have'} no published upper limit, so the true high end is higher.` : ''}`,
    state.spendTable ? table([['Brand'], ['Ads', 'num'], ['Google impressions', 'num'], ['Low', 'num'], ['High', 'num'], ['No volume', 'num']],
      BRANDS.map((b, i) => [brandTag(b), stats[i].ads, range(stats[i].lo, stats[i].hi, compact), money(stats[i].spendLo), money(stats[i].spendHi), stats[i].pending])) : spendChart(stats), toggle('spendTable'));

  const to = D.google?.to || Number(D.meta.fetchedAt.slice(0, 10).replaceAll('-', ''));
  const list = months(D.google?.from || Number(D.meta.since.replaceAll('-', '')), to);
  const series = BRANDS.map((b) => ({ b, values: activeByMonth(by(b), list) }));
  const undated = new Set(rows.filter((r) => !r.first || !r.last).map(adKey)).size;
  const monthCard = card('Ads running per month', undated ? `${undated.toLocaleString('en')} ads without published dates are left out.` : 'Counted from first to last day shown.',
    state.monthTable ? table([['Month'], ...BRANDS.map((b) => [b.name, 'num'])], list.map((m, i) => [month(m), ...series.map((s) => s.values[i])]))
      : h('div', {}, h('div', { class: 'legend' }, BRANDS.map((b) => h('span', {}, h('i', { style: `background:${color(b.id)}` }), b.name))), monthChart(series, list)), toggle('monthTable'));

  const count = (b, cc) => new Set(chosen.filter((r) => r.brand === b.id && r.country === cc).map(adKey)).size;
  const cells = BRANDS.map((b) => countries.map(([cc]) => count(b, cc))), top = Math.max(1, ...cells.flat());
  const heat = card('Ads by country', 'One ad can run in several countries. A stronger blue means more ads.', h('div', { class: 'scroll' }, h('table', { class: 'heat' },
    h('thead', {}, h('tr', {}, h('th', {}, ''), countries.map(([, c]) => h('th', { scope: 'col' }, c.name)))),
    h('tbody', {}, BRANDS.map((b, i) => h('tr', {}, h('th', { scope: 'row' }, brandTag(b)), countries.map(([cc, c], j) => {
      const n = cells[i][j];
      return h('td', {}, h('div', { class: `cell${state.country !== 'all' && state.country !== cc ? ' dim' : ''}`, style: `background:rgba(var(--heat),${n ? (.08 + .47 * n / top).toFixed(3) : 0})`, ...hover(`${b.name}, ${c.name}`, [[String(n), n === 1 ? 'ad' : 'ads']]) }, String(n)));
    })))))));

  const biggest = [...rows].sort((a, b) => (spend(b, A)?.[1] ?? -1) - (spend(a, A)?.[1] ?? -1) || (b.hi ?? -1) - (a.hi ?? -1));
  const names = Object.fromEntries(BRANDS.map((b) => [b.id, b]));
  const volume = (r) => (r.lo === null ? (r.availableFrom ? `Due ${day(r.availableFrom)}` : 'Not published') : r.channel === 'meta' ? `${compact(r.lo)} reached` : r.open ? `Over ${compact(r.lo)}` : r.lo === 0 ? `Under ${compact(r.hi)}` : range(r.lo, r.hi, compact));
  const adsCard = card('Largest ads', 'Ranked by the high end of estimated spend. Google does not include ad text, so open "View ad" to see it. Impressions cover the ad\'s whole run.', h('div', {},
    table([['Brand'], ['Ad', 'adtext'], ['Country', 'nw'], ['Channel', 'nw'], ['Impressions', 'num'], ['Shown', 'nw'], ['Source', 'nw']],
      biggest.slice(0, state.ads).map((r) => [brandTag(names[r.brand]), [r.ad.text || r.ad.landing || `${{ text: 'Text', image: 'Image', video: 'Video' }[r.ad.format] || 'Other'} ad, ${r.ad.topic || 'no topic given'}`, h('div', { class: 'small' }, r.ad.advertiser)], D.config.countries[r.country].name, CHANNELS[r.channel], volume(r), [day(r.first), h('br'), `to ${day(r.last)}`], link(r.ad.link, 'View ad')])),
    biggest.length > state.ads && h('button', { class: 'btn more', type: 'button', onclick: () => { state.ads += 25; renderAds(); } }, `Show more (${(biggest.length - state.ads).toLocaleString('en')} left)`)));

  $('ads-body').replaceChildren(h('div', { class: 'stack' }, tiles, h('div', { class: 'grid two' }, spendCard, monthCard), heat, adsCard));
}

function renderReviews() {
  segment('f-outlet', 'outlet', [['all', 'All outlets'], ['Nordic', 'Nordic'], ['International', 'International']], renderReviews);
  segment('f-brand', 'brand', [['all', 'All brands'], ...BRANDS.map((b) => [b.id, b.name])], renderReviews);
  if (!D.reviews) { $('rev-body').replaceChildren(h('p', { class: 'notice' }, REPORT ? 'There are no reviews here.' : 'No reviews yet. Press Refresh next to Reviews at the top.')); return; }
  const inOutlet = D.reviews.reviews.filter((r) => state.outlet === 'all' || r.region === state.outlet);
  const shown = inOutlet.filter((r) => state.brand === 'all' || r.brand === state.brand);
  $('rev-sub').textContent = `Scored tests published since ${isoDay(D.reviews.since)} in ${[...new Set(inOutlet.map((r) => r.source))].join(', ')}. Scores are converted to a 0–100 scale to compare outlets.`;
  const bars = h('div', { class: 'bars' }, BRANDS.filter((b) => state.brand === 'all' || b.id === state.brand).flatMap((b) => {
    const s = reviewSummary(inOutlet.filter((r) => r.brand === b.id));
    return [brandTag(b), s ? h('div', { class: 'track', ...hover(b.name, [[s.avg.toFixed(0), 'average score'], [String(s.n), 'tests'], [String(s.top), 'full marks']]) }, h('div', { class: 'meter', style: `width:${s.avg}%;background:${color(b.id)}` })) : h('div', { class: 'small' }, 'No tests'),
      h('div', {}, s && h('b', {}, s.avg.toFixed(0)), s && h('span', { class: 'small' }, ` from ${s.n} tests, ${s.top} full marks`))];
  }));
  const names = Object.fromEntries(BRANDS.map((b) => [b.id, b]));
  $('rev-body').replaceChildren(h('div', { class: 'stack' }, card('Average test score', 'Outlets test different models, so small gaps between brands mean little.', bars),
    card('Latest tests', null, h('div', {}, table([['Brand'], ['Model'], ['Outlet', 'nw'], ['Published', 'nw'], ['Score', 'num'], ['Source', 'nw']],
      shown.slice(0, state.tests).map((r) => [brandTag(names[r.brand]), r.product, r.source, isoDay(r.date), `${r.score} / ${r.max}`, link(r.url, 'Read test')])),
    shown.length > state.tests && h('button', { class: 'btn more', type: 'button', onclick: () => { state.tests += 25; renderReviews(); } }, `Show more (${shown.length - state.tests} left)`)))));
}

function renderAwards() {
  if (!D.awards) { $('aw-body').replaceChildren(h('p', { class: 'notice' }, REPORT ? 'There are no awards here.' : 'No awards yet. Press Refresh next to Awards at the top.')); return; }
  $('aw-sub').textContent = `TV awards from ${[...new Set(D.awards.awards.map((a) => a.body))].join(', ')}, latest editions. Ljud & Bild is the Nordic title.`;
  $('aw-body').replaceChildren(...BRANDS.map((b) => {
    const list = D.awards.awards.filter((a) => a.brand === b.id);
    return h('div', { class: 'card' }, brandTag(b), h('div', { class: 'big' }, String(list.length)), h('div', { class: 'small' }, list.length === 1 ? 'award' : 'awards'),
      h('ul', { class: 'awards' }, list.map((a) => h('li', {}, link(a.url, a.award), h('small', {}, a.product), h('small', {}, `${a.body} ${a.year}`)))));
  }));
}

function renderMethod() {
  const groups = [['search', 'ctrPct', 'Search click rate, %'], ['search', 'cpc', 'Search cost per click'], ['youtube', 'cpm', 'YouTube cost per 1,000 views'], ['other', 'cpm', 'Other Google cost per 1,000 views'], ['meta', 'frequency', 'Meta views per person'], ['meta', 'cpm', 'Meta cost per 1,000 views']];
  const field = (g, k, cc, i, label) => h('input', { type: 'number', min: 0, step: 'any', value: A[g][k][cc][i], 'aria-label': `${label}, ${D.config.countries[cc].name}, ${i ? 'high' : 'low'}`,
    onchange: (e) => {
      const v = Number(e.target.value), pair = [...A[g][k][cc]];
      pair[i] = v;
      if (e.target.value === '' || !(v >= 0) || pair[0] > pair[1]) { e.target.value = A[g][k][cc][i]; $('me-msg').textContent = 'Not saved. Use numbers of 0 or more, with low no higher than high.'; return; }
      A[g][k][cc] = pair;
      let saved = REMEMBER;
      if (REMEMBER) try { localStorage.setItem(STORE, JSON.stringify({ search: A.search, youtube: A.youtube, other: A.other, meta: A.meta })); } catch { saved = false; }
      $('me-msg').textContent = saved ? 'Saved in this browser. The figures above are updated.' : `The figures are updated until you close the ${SITE || !REPORT ? 'page' : 'report'}.`;
      if (!$('ads').hidden) renderAds();
    } });
  const countries = Object.entries(D.config.countries);
  $('me-body').replaceChildren(h('div', { class: 'stack' },
    h('ul', { class: 'plain' },
      h('li', {}, 'Google and Meta do not publish what commercial advertisers pay. Every money figure here is an estimate, not reported spend.'),
      h('li', {}, 'Search: impressions × click rate × cost per click. YouTube and other Google: impressions × cost per 1,000. Meta: people reached × views per person × cost per 1,000.'),
      h('li', {}, 'Google gives impressions as ranges, often just "under 1,000", and only some time after an ad first runs. That is why the low and high ends are far apart.'),
      h('li', {}, 'Google counts impressions over an ad\'s whole life. For ads that began before the 12-month window, the volume is scaled to the days inside it, assuming an even pace.'),
      h('li', {}, '"Other Google" is Shopping, Maps, Play, and volume Google does not place on Search or YouTube. When Google gives no clear split, text ads are counted as Search and video ads as YouTube.'),
      h('li', {}, 'Ads are matched on the advertiser or payer name. Ads that agencies run under their own name are missing, which affects TCL most. LG includes GIIR, an agency whose ads here are nearly all for LG-type products.'),
      h('li', {}, 'TV, print, outdoor, retail media, TikTok and retailers\' own ads are not covered.')),
    card(`Cost assumptions, ${A.currency}`, 'Low and high per country. Change a value and the estimates update.', h('div', {},
      table([['Assumption'], ...countries.map(([, c]) => [c.name, 'nw'])], groups.map(([g, k, label]) => [label, ...countries.map(([cc]) => [field(g, k, cc, 0, label), ' ', field(g, k, cc, 1, label)])])),
      h('p', { class: 'small', id: 'me-msg', role: 'status' })),
    h('button', { class: 'btn', type: 'button', onclick: () => { if (REMEMBER) try { localStorage.removeItem(STORE); } catch { /* storage is turned off */ } Object.assign(A, structuredClone(D.assumptions)); renderMethod(); if (!$('ads').hidden) renderAds(); } }, 'Reset to defaults')),
    card('Where the defaults come from', D.assumptions.note, table([['Applies to'], ['Basis'], ['Source', 'nw']], D.assumptions.sources.map((s) => [s.applies, s.basis, s.url ? link(s.url, 'Open') : 'None'])))));
}

const NAMES = { google: 'Google ads', meta: 'Meta ads', reviews: 'Reviews', awards: 'Awards' };
const CONNECT = {
  google: { dialog: 'google-dialog', form: 'google-form', input: 'gd-project', message: 'gd-msg', help: 'gd-help', cancel: 'gd-cancel', url: '/api/google-project', field: 'project' },
  meta: { dialog: 'meta-dialog', form: 'meta-form', input: 'md-token', message: 'md-msg', help: 'md-help', cancel: 'md-cancel', url: '/api/meta-token', field: 'token' },
};
let running = [];

function renderFreshness() {
  const button = (sources, label, about) => !REPORT && h('button', { class: 'btn', type: 'button', disabled: running.length > 0, 'aria-label': about, onclick: () => startRefresh(sources) }, label);
  $('freshness').replaceChildren(...(REPORT ? [h('li', { class: 'lead' }, 'Data collected')] : []), ...Object.entries(NAMES).map(([k, name]) => {
    const at = D[k]?.fetchedAt, st = D.status[k]?.state;
    if (REPORT && !at) return null;
    const cls = st === 'failed' && !REPORT ? 'failed' : at ? 'ok' : 'none';
    const text = running.includes(k) ? 'refreshing…' : cls === 'failed' ? `last refresh failed${at ? `, showing ${isoDay(localDay(at))}` : ''}` : at ? `${REPORT ? '' : 'updated '}${isoDay(localDay(at))}${D.own?.[k] ? ', your own' : ''}` : k === 'meta' ? 'not connected' : 'no data yet';
    return h('li', { class: cls, title: D.status[k]?.message || null }, h('span', { class: 'dot' }), h('b', {}, name), ` ${text}`, button([k], 'Refresh', `Refresh ${name}`),
      !REPORT && CONNECT[k] && h('button', { class: 'btn', type: 'button', disabled: running.length > 0, 'aria-label': `Connect ${name}`, onclick: () => openConnect(k) }, 'Connect'));
  }).filter(Boolean), REPORT ? h('li', {}, `${SITE ? 'Site updated' : 'Report created'} ${isoDay(localDay(REPORT.createdAt))}`) : h('li', {}, button(Object.keys(NAMES), 'Refresh all', 'Refresh all sources')));
}

const api = async (url, post) => {
  const res = await fetch(url, post && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(post) });
  if (!res.ok) throw new Error(await res.text());
  return res;
};

async function startRefresh(sources) {
  try {
    const job = await (await api('/api/refresh', { sources })).json();
    await follow(job);
  } catch (e) { running = []; renderFreshness(); $('refresh-msg').textContent = `Refresh did not start: ${e.message}`; }
}

// Shows progress until the refresh ends, then loads the new data.
async function follow(job) {
  running = job.sources; renderFreshness();
  while (job.running) {
    $('refresh-msg').textContent = job.log.at(-1) || 'Refreshing…';
    await new Promise((r) => setTimeout(r, 700));
    job = await (await api('/api/refresh')).json();
  }
  running = [];
  await load();
  $('refresh-msg').textContent = Object.entries(job.results || {}).map(([k, r]) => `${NAMES[k]}: ${r.state === 'ok' ? r.message : `${r.state === 'failed' ? 'failed' : 'not connected'}. ${r.message}`}`).join('  •  ');
}

// The public site has no server, so the visitor's browser makes the report. The site's own notice always goes along.
const siteReport = (options) => new Blob([fillReport(JSON.parse($('report-template').textContent), reportData(D, { ...options, note: [options.note.trim(), REPORT.note].filter(Boolean).join('\n\n') }))], { type: 'text/html' });
// Tells the visitor whose figures they are about to share.
const siteFigures = () => `Ad figures in the report: ${['google', 'meta'].map((k) => `${NAMES[k]}, ${D[k] ? `${D.own[k] ? 'your own' : 'published by this site'}, ${isoDay(localDay(D[k].fetchedAt))}` : 'none'}`).join('. ')}.`;

function setUpReportDialog() {
  const dialog = $('report-dialog'), form = $('report-form');
  $('save-report').hidden = false;
  $('save-report').onclick = () => { $('rd-title').value ||= $('title').textContent; $('rd-msg').textContent = ''; $('rd-data').hidden = !SITE; if (SITE) $('rd-data').textContent = siteFigures(); dialog.showModal(); };
  $('rd-cancel').onclick = () => dialog.close();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const sections = [...form.querySelectorAll('[name=section]:checked')].map((c) => c.value);
    if (!sections.length) { $('rd-msg').textContent = 'Choose at least one part to include.'; return; }
    $('rd-msg').textContent = 'Creating the report…';
    try {
      const { country, channel, area, outlet, brand } = state;
      const options = { title: $('rd-title').value, note: $('rd-note').value, sections, state: { country, channel, area, outlet, brand }, assumptions: { search: A.search, youtube: A.youtube, other: A.other, meta: A.meta } };
      const blob = SITE ? siteReport(options) : await (await api('/api/report', options)).blob();
      const url = URL.createObjectURL(blob);
      h('a', { href: url, download: `tv-overview-${localDay()}.html` }).click();
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      dialog.close();
    } catch (err) { $('rd-msg').textContent = `Could not create the report: ${err.message}`; }
  };
}

function openConnect(k) {
  const c = CONNECT[k];
  // A saved token is never sent back to the page. The project ID is not a secret.
  $(c.input).value = k === 'google' ? D.googleProject || '' : '';
  $(c.message).textContent = '';
  // The steps start open until the source has been connected.
  $(c.help).open = k === 'google' ? !D.googleProject : !D.meta;
  $(c.dialog).showModal();
}

function setUpConnectDialogs() {
  const os = /Mac/.test(navigator.userAgent) ? 'mac' : 'win';
  for (const el of document.querySelectorAll('[data-os]')) el.hidden = el.dataset.os !== os;
  for (const [k, c] of Object.entries(CONNECT)) {
    $(c.cancel).onclick = () => $(c.dialog).close();
    $(c.form).onsubmit = async (e) => {
      e.preventDefault();
      try { await api(c.url, { [c.field]: $(c.input).value }); } catch (err) { $(c.message).textContent = err.message; return; }
      $(c.input).value = '';
      $(c.dialog).close();
      startRefresh([k]);
    };
  }
}

async function load() {
  D = SITE ? { ...EMBEDDED, own: await loadOwn() } : REPORT ? EMBEDDED : await (await api('/api/data')).json();
  if (SITE) Object.assign(D, D.own);
  A = structuredClone(D.assumptions);
  // A report keeps the figures it was made with.
  if (REMEMBER) try { Object.assign(A, JSON.parse(localStorage.getItem(STORE)) || {}); } catch { /* nothing usable is saved */ }
  BRANDS = D.config.brands;
  if (REMEMBER) restoreFilters();
  ROWS = flatten(D.google, D.meta);
  renderFreshness();
  const draw = { ads: renderAds, reviews: renderReviews, awards: renderAwards, method: renderMethod };
  for (const [id, fn] of Object.entries(draw)) {
    const show = !REPORT || REPORT.sections.includes(id);
    $(id).hidden = !show;
    document.querySelector(`nav a[href="#${id}"]`).hidden = !show;
    if (show) fn();
  }
}

try {
  $('own-link').hidden = !SITE;
  if (REPORT) {
    Object.assign(state, REPORT.state);
    if (REPORT.title) { $('title').textContent = REPORT.title; document.title = REPORT.title; }
    $('report-note').textContent = REPORT.note; $('report-note').hidden = !REPORT.note;
  }
  await load();
  if (!REPORT || SITE) setUpReportDialog();
  if (!REPORT) {
    setUpConnectDialogs();
    const job = await (await api('/api/refresh')).json();
    if (job.running) follow(job).catch((e) => { $('refresh-msg').textContent = `Lost contact with the dashboard: ${e.message}`; });
  }
} catch (e) {
  $('error').hidden = false;
  $('error').textContent = `The dashboard could not load: ${e.message}`;
}
