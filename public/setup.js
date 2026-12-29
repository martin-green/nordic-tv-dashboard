// The public site's page for collecting with your own Google and Meta access.
// The Google login is kept in memory only. The Meta token is saved only when the visitor asks for it.
import { collect as collectGoogle, summary } from './collect/google.js';
import { collect as collectMeta } from './collect/meta.js';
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

// One collection at a time. The figures already saved are only replaced when it succeeds.
async function collect(kind, message, work) {
  if (busy) return;
  busy = true;
  const buttons = document.querySelectorAll('main button');
  for (const b of buttons) b.disabled = true;
  const say = (text) => { $(message).textContent = text; };
  say('Collecting. This can take a few minutes. Keep this page open.');
  try {
    const { data, text } = await work((m) => say(`Collecting: ${m}…`));
    try { await saveOwn(kind, data); } catch { throw new Error('The figures were collected, but this browser did not allow them to be saved. Private windows often block this'); }
    say(`Done. ${text}. `);
    const a = document.createElement('a');
    a.href = 'index.html'; a.textContent = 'See the overview';
    $(message).append(a);
  } catch (e) { say(`Nothing was changed. ${e.message}`); }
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
  collect('google', 'g-msg', async (log) => {
    const data = await collectGoogle({ cfg, google, project, token, log });
    return { data, text: summary(data, cfg) };
  });
}

$('m-form').onsubmit = (e) => {
  e.preventDefault();
  const token = $('m-token').value.trim();
  if (!/^[\w|.-]{20,1000}$/.test(token)) { $('m-msg').textContent = 'That does not look like a Meta token.'; return; }
  write(localStorage, TOKEN, $('m-remember').checked ? token : null);
  collect('meta', 'm-msg', async (log) => {
    const { data, summary: text } = await collectMeta({ cfg, token, log });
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
