// Meta Ad Library, through the official API.
import { monthsAgo, request } from './common.js';
import { classify } from './classify.js';

const FULL = ['id', 'page_id', 'page_name', 'ad_creative_bodies', 'ad_creative_link_titles', 'ad_creative_link_captions',
  'ad_creative_link_descriptions', 'ad_delivery_start_time', 'ad_delivery_stop_time', 'publisher_platforms',
  'eu_total_reach', 'age_country_gender_reach_breakdown'].join(',');
const LIGHT = 'id,page_id,page_name';

// Meta's own reason, plus what to do about the common ones.
export function explain(e, token) {
  let m;
  try { m = JSON.parse(e.body).error; } catch { return e.message; }
  if (!m) return e.message;
  const reason = [m.message, m.error_user_msg].filter(Boolean).map((x) => x.replace(/\.+$/, '')).join('. ').replaceAll(token, '[token]');
  const hint = /^\d+\|/.test(token) ? ' This is an app token. The Ad Library needs a user token'
    : m.code === 10 ? ' The person who made the token must finish the steps at https://www.facebook.com/ads/library/api, including confirming their identity, and wait for approval'
    : m.code === 190 ? ' The token has expired or is invalid. Make a new one and try again' : '';
  return `Meta refused the request: ${reason}.${hint}`;
}

const n = (x) => x.toLocaleString('en');
export const describe = (p) => `${p.what}, step ${Math.min(p.done + 1, p.total)} of ${p.total}. ${n(p.checked)} ads checked, ${n(p.found)} from the four brands`;

// Reach per country, summed over the age and gender groups Meta publishes.
export function reachByCountry(ad) {
  const out = {};
  for (const c of ad.age_country_gender_reach_breakdown || []) {
    out[c.country] = (c.age_gender_breakdowns || []).reduce((n, g) => n + (g.male || 0) + (g.female || 0) + (g.unknown || 0), 0);
  }
  return out;
}

// Needs a user token from someone Meta has approved. The token is only sent in a header, never stored here.
// progress is called before the first request and after every answer from Meta.
export async function collect({ cfg, token, version = 'v24.0', base = 'https://graph.facebook.com', get = request, progress = () => {}, now = new Date() }) {
  const since = monthsAgo(cfg.windowMonths, now).toISOString().slice(0, 10);
  const countries = Object.keys(cfg.countries), found = new Map(), own = new Set();
  const pages = Object.fromEntries(cfg.brands.map((b) => [b.id, new Set(b.metaPageIds)]));
  // A search for "Samsung TV" mostly returns other shops' ads, and Meta refuses to give full details on that many.
  // So first find the brands' own pages with a light search, then read the full ads of those pages only.
  const steps = [
    ...cfg.brands.filter((b) => !b.metaPageIds.length).flatMap((brand) => brand.metaSearch.map((term) => ({ brand, term, what: `Finding ${brand.name}'s pages` }))),
    ...cfg.brands.flatMap((brand) => countries.map((cc) => ({ brand, cc, what: `Reading ${brand.name}'s ads in ${cfg.countries[cc].name}` }))),
  ];
  let done = 0, checked = 0;
  const tell = (step) => progress({ done, total: steps.length, what: step.what, checked, found: own.size });

  const list = async (step, scope, reached, fields, limit, each) => {
    const q = new URLSearchParams({ ad_type: 'ALL', ad_active_status: 'ALL', ad_reached_countries: JSON.stringify(reached), ad_delivery_date_min: since, fields, ...scope });
    for (let after = '', page = 0; ; page++) {
      if (page > 2000) throw new Error('Meta kept sending more pages than expected');
      q.set('limit', limit);
      if (after) q.set('after', after);
      let r;
      try { r = await (await get(`${base}/${version}/ads_archive?${q}`, { headers: { authorization: `Bearer ${token}` } })).json(); }
      catch (e) {
        // Meta's answer to a page that is too heavy. A smaller one continues from the same place.
        if (limit > 25 && /reduce the amount of data/i.test(e.body)) { limit = Math.floor(limit / 2); tell(step); continue; }
        throw new Error(explain(e, token));
      }
      for (const ad of r.data || []) each(ad);
      checked += r.data?.length || 0;
      after = r.paging?.next ? r.paging.cursors?.after : '';
      if (!after) return;
      tell(step);
    }
  };

  // Sequential on purpose: Meta rate-limits per token.
  tell(steps[0]);
  for (const step of steps) {
    const { brand, term, cc } = step;
    if (term) {
      const name = new RegExp(brand.metaPageName, 'iu');
      await list(step, { search_terms: term }, countries, LIGHT, 1000, (ad) => { if (name.test((ad.page_name || '').trim())) { pages[brand.id].add(ad.page_id); own.add(ad.id); } });
    } else {
      const ids = [...pages[brand.id]];
      // Meta takes at most 10 pages at a time.
      for (let i = 0; i < ids.length; i += 10) {
        await list(step, { search_page_ids: JSON.stringify(ids.slice(i, i + 10)) }, [cc], FULL, 250, (ad) => {
          const a = found.get(ad.id) || { ad, brand: brand.id, seen: new Set() };
          a.seen.add(cc); found.set(ad.id, a); own.add(ad.id);
        });
      }
    }
    done++; tell(steps[done] || step);
  }

  const models = Object.fromEntries(cfg.brands.map((b) => [b.id, b.models]));
  const day = (s) => (s ? Number(s.slice(0, 10).replaceAll('-', '')) : null);
  const ads = [];
  for (const { ad, brand, seen } of found.values()) {
    // Ads with several cards repeat the same text for each one.
    const text = [...new Set([...(ad.ad_creative_link_titles || []), ...(ad.ad_creative_bodies || []), ...(ad.ad_creative_link_descriptions || [])])].join(' ');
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
  return { data: { fetchedAt: now.toISOString(), since, ads }, summary: `${ads.length} TV ads out of ${found.size} brand ads` };
}
