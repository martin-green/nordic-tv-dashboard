// Pure calculations, shared by the page and the tests.
export const CHANNELS = { search: 'Google Search', youtube: 'YouTube', other: 'Other Google', meta: 'Meta, TV ads only' };

// Search and YouTube can show the same Google ad, so an ad is identified by platform, not channel.
export const adKey = (r) => `${r.channel === 'meta' ? 'm' : 'g'}${r.ad.id}`;

// One row per ad, country and channel.
export function flatten(google, meta) {
  const rows = [];
  for (const ad of google?.ads || []) for (const [country, c] of Object.entries(ad.countries)) for (const [channel, r] of Object.entries(c.surfaces)) {
    rows.push({ ad, brand: ad.brand, country, channel, first: c.first, last: c.last, lo: r ? r.lo : null, hi: r ? r.hi : null, open: !!r?.open, availableFrom: c.availableFrom, share: c.share ?? 1 });
  }
  for (const ad of meta?.ads || []) for (const [country, c] of Object.entries(ad.countries)) {
    rows.push({ ad, brand: ad.brand, country, channel: 'meta', first: c.first, last: c.last, lo: c.reach, hi: c.reach, open: false, share: 1 });
  }
  return rows;
}

// Low and high spend inside the window, or null when no volume has been published.
// Google counts an ad's whole life, so its volume is scaled by the share of its run inside the window.
export function spend(row, a) {
  if (row.lo === null) return null;
  const at = (t) => t[row.country], lo = row.lo * row.share, hi = row.hi * row.share;
  if (row.channel === 'search') {
    const ctr = at(a.search.ctrPct), cpc = at(a.search.cpc);
    return [lo * ctr[0] / 100 * cpc[0], hi * ctr[1] / 100 * cpc[1]];
  }
  if (row.channel !== 'meta') { const c = at(a[row.channel].cpm); return [lo / 1000 * c[0], hi / 1000 * c[1]]; }
  const f = at(a.meta.frequency), c = at(a.meta.cpm);
  return [lo * f[0] / 1000 * c[0], hi * f[1] / 1000 * c[1]];
}

export function summarise(rows, a) {
  const ads = new Set(), out = { ads: 0, lo: 0, hi: 0, spendLo: 0, spendHi: 0, known: 0, pending: 0, open: 0 };
  for (const r of rows) {
    ads.add(adKey(r));
    const s = spend(r, a);
    if (!s) { out.pending++; continue; }
    out.known++; if (r.open) out.open++;
    if (r.channel !== 'meta') { out.lo += r.lo * r.share; out.hi += r.hi * r.share; }
    out.spendLo += s[0]; out.spendHi += s[1];
  }
  out.ads = ads.size;
  return out;
}

// The calendar day where the reader is, as YYYY-MM-DD. toISOString would give the UTC day.
export const localDay = (t = new Date()) => { const d = new Date(t); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-'); };

export function months(fromYmd, toYmd) {
  const out = [];
  for (let y = Math.floor(fromYmd / 10000), m = Math.floor(fromYmd / 100) % 100; y * 100 + m <= Math.floor(toYmd / 100); m === 12 ? (y++, m = 1) : m++) out.push(y * 100 + m);
  return out;
}

export function activeByMonth(rows, list) {
  return list.map((m) => new Set(rows.filter((r) => r.first && r.last && Math.floor(r.first / 100) <= m && Math.floor(r.last / 100) >= m).map(adKey)).size);
}

export function reviewSummary(reviews) {
  if (!reviews.length) return null;
  const pct = reviews.map((r) => r.score / r.max * 100);
  return { n: reviews.length, avg: pct.reduce((x, y) => x + y, 0) / pct.length, top: pct.filter((p) => p === 100).length };
}
