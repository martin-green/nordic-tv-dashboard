// Fills in a saved report. Runs in Node for the dashboard and in the browser on the public site.
const REPORT_SECTIONS = ['ads', 'reviews', 'awards', 'method'];
const REPORT_FILTERS = ['country', 'channel', 'area', 'outlet', 'brand'];
const trimmed = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

// Only what the page shows. Refresh messages and account matching rules stay out of shared files.
export function reportData(all, options = {}) {
  const { config, assumptions, status, google, meta, reviews, awards } = all;
  const picked = REPORT_SECTIONS.filter((s) => options.sections?.includes(s)), has = (s) => !picked.length || picked.includes(s);
  const edited = Object.fromEntries(['search', 'youtube', 'other', 'meta'].filter((k) => options.assumptions?.[k]).map((k) => [k, options.assumptions[k]]));
  const ads = has('ads') || has('method');
  return {
    report: {
      title: trimmed(options.title, 120), note: trimmed(options.note, 3000), createdAt: new Date().toISOString(), sections: picked.length ? picked : REPORT_SECTIONS,
      state: Object.fromEntries(REPORT_FILTERS.filter((k) => typeof options.state?.[k] === 'string').map((k) => [k, options.state[k]])),
    },
    config: { countries: config.countries, windowMonths: config.windowMonths, brands: config.brands.map(({ id, name, adsNote }) => ({ id, name, adsNote })) },
    assumptions: { ...assumptions, ...edited },
    status: Object.fromEntries(Object.entries(status).map(([k, s]) => [k, { state: s.state }])),
    google: ads ? google : null, meta: ads ? meta : null, reviews: has('reviews') ? reviews : null, awards: has('awards') ? awards : null,
  };
}

// "<" is escaped so that no text in the data can end the script tag.
export const embed = (v) => JSON.stringify(v).replaceAll('<', '\\u003c');
export const fillReport = (template, data) => template.replace(/(id="report-data">)null(?=<)/, (_, tag) => tag + embed(data));
