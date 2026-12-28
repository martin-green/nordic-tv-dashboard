// Meta Ad Library, through the official API. Needs META_ACCESS_TOKEN in .env.
import path from 'node:path';
import { DATA, NotConfigured, config, loadEnv, writeJson, request, isMain, monthsAgo } from './lib/util.mjs';
import { classify } from './lib/classify.mjs';

const FIELDS = ['id', 'page_id', 'page_name', 'ad_creative_bodies', 'ad_creative_link_titles', 'ad_creative_link_captions',
  'ad_creative_link_descriptions', 'ad_delivery_start_time', 'ad_delivery_stop_time', 'publisher_platforms',
  'eu_total_reach', 'age_country_gender_reach_breakdown'].join(',');

// Meta's own reason, plus what to do about the common ones.
export function explain(e, token) {
  let m;
  try { m = JSON.parse(e.body).error; } catch { return e.message; }
  if (!m) return e.message;
  const reason = [m.message, m.error_user_msg].filter(Boolean).map((x) => x.replace(/\.+$/, '')).join('. ').replaceAll(token, '[token]');
  const hint = /^\d+\|/.test(token) ? ' This is an app token. The Ad Library needs a user token. Press Connect next to Meta ads to see how to get one'
    : m.code === 10 ? ' The person who made the token must finish the steps at https://www.facebook.com/ads/library/api, including confirming their identity, and wait for approval'
    : m.code === 190 ? ' The token has expired or is invalid. Press Connect next to Meta ads to see how to get a new one' : '';
  return `Meta refused the request: ${reason}.${hint}`;
}

// Reach per country, summed over the age and gender groups Meta publishes.
export function reachByCountry(ad) {
  const out = {};
  for (const c of ad.age_country_gender_reach_breakdown || []) {
    out[c.country] = (c.age_gender_breakdowns || []).reduce((n, g) => n + (g.male || 0) + (g.female || 0) + (g.unknown || 0), 0);
  }
  return out;
}

export async function run(log = console.log, { base = 'https://graph.facebook.com', token = process.env.META_ACCESS_TOKEN, out = path.join(DATA, 'meta-ads.json') } = {}) {
  if (!token) throw new NotConfigured('There is no Meta token yet. Press Connect next to Meta ads');
  const cfg = config(), now = new Date();
  const since = monthsAgo(cfg.windowMonths, now).toISOString().slice(0, 10);
  const version = process.env.META_API_VERSION || 'v24.0';
  const found = new Map();

  const collect = async (brand, cc, scope) => {
    const q = new URLSearchParams({
      ad_type: 'ALL', ad_active_status: 'ALL', ad_reached_countries: JSON.stringify([cc]),
      ad_delivery_date_min: since, fields: FIELDS, limit: '250', ...scope,
    });
    let after = '';
    for (let page = 0; page < 100; page++) {
      if (after) q.set('after', after);
      let r;
      try { r = await (await request(`${base}/${version}/ads_archive?${q}`, { headers: { authorization: `Bearer ${token}` } })).json(); }
      catch (e) { throw new Error(explain(e, token)); }
      for (const ad of r.data || []) {
        if (!brand.metaPageIds.length && !new RegExp(brand.metaPageName, 'i').test(ad.page_name || '')) continue;
        const a = found.get(ad.id) || { ad, brand: brand.id, seen: new Set() };
        a.seen.add(cc);
        found.set(ad.id, a);
      }
      after = r.paging?.next ? r.paging.cursors?.after : '';
      if (!after) break;
    }
  };

  // Sequential on purpose: Meta rate-limits per token.
  for (const b of cfg.brands) {
    const scopes = b.metaPageIds.length ? [{ search_page_ids: JSON.stringify(b.metaPageIds) }] : b.metaSearch.map((s) => ({ search_terms: s }));
    for (const cc of Object.keys(cfg.countries)) for (const s of scopes) await collect(b, cc, s);
    log(`${b.name}: listed`);
  }

  const models = Object.fromEntries(cfg.brands.map((b) => [b.id, b.models]));
  const day = (s) => (s ? Number(s.slice(0, 10).replaceAll('-', '')) : null);
  const ads = [];
  for (const { ad, brand, seen } of found.values()) {
    const text = [...(ad.ad_creative_link_titles || []), ...(ad.ad_creative_bodies || []), ...(ad.ad_creative_link_descriptions || [])].join(' ');
    const caption = ad.ad_creative_link_captions?.[0] || '';
    const c = classify({ text, url: /^https?:/.test(caption) ? caption : `https://${caption}`, models: models[brand] });
    if (!c.tv) continue;
    const reach = reachByCountry(ad);
    ads.push({
      id: ad.id, brand, advertiser: ad.page_name, format: (ad.publisher_platforms || []).join(', '), text: text.replace(/\s+/g, ' ').slice(0, 220), landing: caption, why: c.why,
      countries: Object.fromEntries([...seen].map((cc) => [cc, { first: day(ad.ad_delivery_start_time), last: day(ad.ad_delivery_stop_time) || day(now.toISOString()), reach: reach[cc] ?? null }])),
      // Built by hand because ad_snapshot_url contains the access token.
      link: `https://www.facebook.com/ads/library/?id=${ad.id}`,
    });
  }
  writeJson(out, { fetchedAt: now.toISOString(), since, ads });
  return `${ads.length} TV ads out of ${found.size} brand ads`;
}

if (isMain(import.meta)) {
  loadEnv();
  run().then(console.log, (e) => { console.error(e.message); process.exitCode = e instanceof NotConfigured ? 2 : 1; });
}
