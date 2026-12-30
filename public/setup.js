// The public site's page for collecting with your own Google and Meta access.
// The Google login is kept in memory only. The Meta token is saved only when the visitor asks for it.
import { collect as collectGoogle, summary } from './collect/google.js';
import { collect as collectMeta, describe } from './collect/meta.js';
import { clearOwn, loadOwn, saveOwn } from './store.js';

const $ = (id) => document.getElementById(id);
const { config: cfg, google } = JSON.parse($('setup-config').textContent);
const IDS = 'tv-dashboard-google', TOKEN = 'tv-dashboard-meta-token', LOGIN = 'tv-dashboard-login';
const SCOPE = 'https://www.googleapis.com/auth/bigquery';
const REDIRECT = new URL('setup.html', location.href).href;
const read = (store, key) => { try { return store.getItem(key); } catch { return null; } };
const write = (store, key, value) => { try { if (value === null) store.removeItem(key); else store.setItem(key, value); return true; } catch { return false; } };
const date = (iso) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

let busy = false;
window.addEventListener('beforeunload', (e) => { if (busy) e.preventDefault(); });

async function showOwn() {
  const own = await loadOwn();
  $('own').replaceChildren(...[['google', 'Google ads'], ['meta', 'Meta ads']].map(([k, name]) => {
    const li = document.createElement('li'), dot = document.createElement('span'), b = document.createElement('b');
    dot.className = 'dot'; b.textContent = name; li.className = own[k] ? 'ok' : 'none';
    li.append(dot, b, own[k] ? ` your own, ${own[k].ads.length.toLocaleString('en')} ${own[k].ads.length === 1 ? 'ad' : 'ads'}, ${date(own[k].fetchedAt)}` : ' published figures');
    return li;
  }));
}

// Shows that a collection is alive: a bar, the time so far, and how long ago the last answer came.
// A bar without a value moves back and forth, for work that cannot be measured.
function progressBar(message, label) {
  const box = document.createElement('div'), bar = document.createElement('progress'), text = document.createElement('p');
  box.className = 'run'; bar.max = 1; bar.setAttribute('aria-label', label); text.className = 'small';
  box.append(bar, text); $(message).after(box);
  const start = Date.now();
  let last = start, detail = '', percent = '';
  const span = (ms) => { const s = Math.round(ms / 1000); return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`; };
  const draw = () => {
    const quiet = Date.now() - last;
    text.textContent = `${percent}${span(Date.now() - start)} so far. ${detail}${quiet > 15000 ? ` Waiting for an answer for ${span(quiet)}.` : ''}`;
  };
  const timer = setInterval(draw, 1000);
  draw();
  return {
    update(what, share) { last = Date.now(); detail = `${what}.`; if (share !== undefined) { bar.value = share; percent = `${Math.floor(share * 100)}% done, `; } draw(); },
    end() { clearInterval(timer); box.remove(); },
  };
}

// One collection at a time. The figures already saved are only replaced when it succeeds.
async function collect(kind, message, wait, work) {
  if (busy) return;
  busy = true;
  const buttons = document.querySelectorAll('main button');
  for (const b of buttons) b.disabled = true;
  const say = (text) => { $(message).textContent = text; };
  say(`Collecting. ${wait} Keep this page open.`);
  const bar = progressBar(message, `Collecting ${kind === 'google' ? 'Google' : 'Meta'} ads`);
  try {
    const { data, text } = await work(bar.update);
    try { await saveOwn(kind, data); } catch { throw new Error('The figures were collected, but this browser did not allow them to be saved. Private windows often block this'); }
    say(`Done. ${text}. `);
    const a = document.createElement('a');
    a.href = 'index.html'; a.textContent = 'See the overview';
    $(message).append(a);
  } catch (e) { say(`Nothing was changed. ${e.message}`); }
  bar.end();
  busy = false;
  for (const b of buttons) b.disabled = false;
  await showOwn();
}

const ids = () => { try { return JSON.parse(read(localStorage, IDS)) || {}; } catch { return {}; } };

$('g-form').onsubmit = (e) => {
  e.preventDefault();
  const project = $('g-project').value.trim(), client = $('g-client').value.trim();
  if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project)) { $('g-msg').textContent = 'That does not look like a project ID. It has 6 to 30 small letters, numbers and hyphens.'; return; }
  if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(client)) { $('g-msg').textContent = 'That does not look like a client ID. It ends with .apps.googleusercontent.com.'; return; }
  // Shows on the way back that the login was started here, and not by another page.
  const state = crypto.randomUUID();
  if (!write(localStorage, IDS, JSON.stringify({ project, client })) || !write(sessionStorage, LOGIN, state)) { $('g-msg').textContent = 'This browser does not allow the page to save anything, so the login cannot work. Try a normal window.'; return; }
  location.assign(`https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: client, redirect_uri: REDIRECT, response_type: 'token', scope: SCOPE, state })}`);
};

// Google sends the visitor back here with the login in the address. It is removed from there at once.
function returnedLogin() {
  const back = new URLSearchParams(location.hash.slice(1));
  if (!back.has('state')) return;
  history.replaceState(null, '', location.pathname);
  const expected = read(sessionStorage, LOGIN);
  write(sessionStorage, LOGIN, null);
  const { project } = ids(), token = back.get('access_token');
  if (!expected || back.get('state') !== expected || !project) { $('g-msg').textContent = 'The login was not started from this page, so it was not used. Please try again.'; return; }
  if (!token) { $('g-msg').textContent = back.get('error') === 'access_denied' ? 'You did not allow access, so nothing was collected.' : `Google did not log you in: ${back.get('error') || 'no reason given'}.`; return; }
  if (!(back.get('scope') || '').split(' ').includes(SCOPE)) { $('g-msg').textContent = 'Google logged you in, but without access to BigQuery. Try again and tick the box for BigQuery.'; return; }
  collect('google', 'g-msg', 'This usually takes a minute or two.', async (update) => {
    const data = await collectGoogle({ cfg, google, project, token, log: (m) => update(m[0].toUpperCase() + m.slice(1)) });
    return { data, text: summary(data, cfg) };
  });
}

$('m-form').onsubmit = (e) => {
  e.preventDefault();
  const token = $('m-token').value.trim();
  if (!/^[\w|.-]{20,1000}$/.test(token)) { $('m-msg').textContent = 'That does not look like a Meta token.'; return; }
  write(localStorage, TOKEN, $('m-remember').checked ? token : null);
  collect('meta', 'm-msg', 'This usually takes 2 to 5 minutes.', async (update) => {
    const { data, summary: text } = await collectMeta({ cfg, token, progress: (p) => update(describe(p), p.done / p.total) });
    return { data, text };
  });
};

$('clear').onclick = async () => {
  for (const k of [IDS, TOKEN]) write(localStorage, k, null);
  for (const id of ['g-project', 'g-client', 'm-token']) $(id).value = '';
  $('m-remember').checked = false;
  try { await clearOwn(); $('x-msg').textContent = 'Deleted.'; } catch { $('x-msg').textContent = 'Your keys are deleted, but this browser did not let the page delete the figures.'; }
  await showOwn();
};

$('g-redirect').textContent = REDIRECT;
const saved = ids(), token = read(localStorage, TOKEN);
$('g-project').value = saved.project || ''; $('g-client').value = saved.client || '';
$('m-token').value = token || ''; $('m-remember').checked = Boolean(token);
$('g-help').open = !saved.client; $('m-help').open = !token;
returnedLogin();
showOwn();
