// Figures that a visitor to the public site has collected. They stay in this browser.
// They are too large for the browser's simple settings storage, so they go in its database.
const VERSION = 1; // Raise when the shape of the figures changes. Older ones are then ignored.
const KINDS = ['google', 'meta'];

const database = () => new Promise((ok, no) => {
  const r = indexedDB.open('tv-dashboard', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('figures');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => no(r.error);
});
async function use(mode, fn) {
  const db = await database();
  try {
    return await new Promise((ok, no) => {
      const t = db.transaction('figures', mode), r = fn(t.objectStore('figures'));
      t.oncomplete = () => ok(r?.result);
      t.onerror = t.onabort = () => no(t.error);
    });
  } finally { db.close(); }
}

export const saveOwn = (kind, data) => use('readwrite', (s) => s.put({ version: VERSION, data }, kind));
export const clearOwn = () => use('readwrite', (s) => s.clear());
export async function loadOwn() {
  const out = {};
  try {
    for (const kind of KINDS) {
      const saved = await use('readonly', (s) => s.get(kind));
      if (saved?.version === VERSION && Array.isArray(saved.data?.ads)) out[kind] = saved.data;
    }
  } catch { /* the browser does not allow storage, so the published figures are shown */ }
  return out;
}
