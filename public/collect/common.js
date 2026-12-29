// Shared by the dashboard's own collectors and the page where visitors collect with their own keys.
// Everything in this folder runs in Node and in a browser.
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const monthsAgo = (n, from = new Date()) => { const d = new Date(from); d.setUTCMonth(d.getUTCMonth() - n); return d; };
export const ymd = (d) => Number(d.toISOString().slice(0, 10).replaceAll('-', ''));

// Retries temporary failures only. A 403 or a lasting 429 is a refusal, so we stop there.
export async function request(url, opts = {}, { tries = 4, timeout = 30000, retry429 = true } = {}) {
  for (let i = 1; ; i++) {
    let res, err;
    try {
      res = await fetch(url, { ...opts, signal: AbortSignal.timeout(timeout) });
    } catch (e) { err = e; }
    if (res?.ok) return res;
    const temporary = err || (retry429 && res.status === 429) || res.status >= 500;
    if (!temporary || i >= tries) {
      const where = new URL(url);
      const e = new Error(err ? `${where.host}: ${err.message}` : `${where.host}${where.pathname}: HTTP ${res.status}`);
      e.status = res?.status;
      e.body = res ? await res.text().catch(() => '') : '';
      throw e;
    }
    const wait = Number(res?.headers.get('retry-after')) * 1000 || 1500 * 2 ** (i - 1);
    await sleep(Math.min(wait, 60000));
  }
}
