import test from 'node:test';
import assert from 'node:assert/strict';
import { flatten, spend, summarise, months, activeByMonth, localDay, reviewSummary } from '../public/model.js';

const A = { search: { ctrPct: { SE: [4, 5] }, cpc: { SE: [1, 2] } }, youtube: { cpm: { SE: [5, 20] } }, other: { cpm: { SE: [2, 5] } }, meta: { frequency: { SE: [1, 2] }, cpm: { SE: [10, 20] } } };
const google = { ads: [
  { id: 'a', brand: 'lg', countries: { SE: { first: 20260115, last: 20260310, surfaces: { search: { lo: 1000, hi: 2000 }, youtube: null } } } },
  { id: 'b', brand: 'lg', countries: { SE: { first: null, last: null, surfaces: { youtube: { lo: 0, hi: 1000 } } } } }] };
const meta = { ads: [{ id: 'a', brand: 'lg', countries: { SE: { first: 20260201, last: 20260201, reach: 1000 } } }] };

test('spend follows the stated formulas', () => {
  const [search, pending, youtube, m] = flatten(google, meta);
  assert.deepEqual(spend(search, A), [40, 200]);
  assert.equal(spend(pending, A), null);
  assert.deepEqual(spend(youtube, A), [0, 20]);
  assert.deepEqual(spend(m, A), [10, 40]);
});

test('spend covers only the share of the run inside the window', () => {
  const row = { channel: 'other', country: 'SE', lo: 1000, hi: 2000, share: 0.5 };
  assert.deepEqual(spend(row, A), [1, 5]);
  assert.deepEqual(summarise([{ ...row, ad: { id: 'x' }, open: true }], A), { ads: 1, lo: 500, hi: 1000, spendLo: 1, spendHi: 5, known: 1, pending: 0, open: 1 });
});

test('summary counts each ad once per platform and leaves unpublished volume out', () => {
  const s = summarise(flatten(google, meta), A);
  assert.deepEqual([s.ads, s.known, s.pending, s.spendLo, s.spendHi, s.lo, s.hi], [3, 3, 1, 50, 260, 1000, 3000]);
});

test('months cross the year end, and undated ads are not counted', () => {
  assert.deepEqual(months(20251127, 20260227), [202511, 202512, 202601, 202602]);
  assert.deepEqual(activeByMonth(flatten(google, meta), [202512, 202601, 202602, 202603, 202604]), [0, 1, 2, 1, 0]);
});

test('dates use the local day, also just after midnight', () => {
  assert.equal(localDay(new Date(2026, 11, 29, 0, 5)), '2026-12-29');
  assert.equal(localDay(new Date(2027, 0, 3, 23, 55)), '2027-01-03');
});

test('review scores share one scale', () => {
  assert.deepEqual(reviewSummary([{ score: 6, max: 6 }, { score: 4, max: 5 }]), { n: 2, avg: 90, top: 1 });
  assert.equal(reviewSummary([]), null);
});
