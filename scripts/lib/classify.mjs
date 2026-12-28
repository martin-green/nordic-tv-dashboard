// Decides whether an ad is about TVs, from its landing URL first and its text second.
const norm = (s) => (s || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[’`]/g, "'");

const TV_PATH = /\/(?:[\w-]*-)?(?:tvs?|televisions?|televisiot?|televizor\w*|fernseher|tv-\w[\w-]*|smart_tv|hd_tv|uhd_tv|neo-[qg]led[\w-]*|qled[\w-]*|oled(?:-evo|-tv)?[\w-]*|qned[\w-]*|mini-?led[\w-]*|miniled|micro-rgb[\w-]*|the-frame[\w-]*|the-serif|lifestyle-tvs?|uled[\w-]*|laser-tv)(?:[/?#_]|$)/;
const OTHER_PATH = /\/(?:[\w-]*(?:smartphones?|mobile|galaxy|watch(?:es)?|tablets?|monitors?|monitorer|skarmar|buds|earbuds|laptops?|computers?|refrigerat\w*|fridge\w*|wash\w*|laundry|tvatt\w*|dishwash\w*|vacuum\w*|air-?condition\w*|cooking|kitchen|appliances?|audio|sound|soundbars?|projectors?|memory|storage|rings?|phones?)[\w-]*)(?:[/?#]|$)/;

// "gled" is a common OCR misreading of "qled".
const TV_TEXT = /\b(?:tvs?|tv'?(?:n|en|er|ar|t|:n|:t|:er|:ar)|tv-?apparat\w*|tv-?(?:laitte|ruutu)\w*|smart-?tvs?|fernseher\w*|televis\w*|televiz\w*|fjernsyn\w*|telkkar\w*|teevee\w*|neo ?[qg]led|[qg]led|qned|oled ?evo|mini-?led|micro ?rgb|the frame|the serif|uled)\b/g;
const OTHER_TEXT = /\b(?:galaxy|smartphones?|mobil\w*|phones?|puhel\w*|telefon\w*|watch\w*|klock\w*|buds\d*|tablets?|surfplatt\w*|monitors?|monitor(?:er|i|it)|odyssey|viewfinity|ultragear|gram|laptops?|tvatt\w*|torktumlar\w*|vaskemaskin\w*|kyl\w*|koleskab\w*|kjoleskap\w*|jaakaap\w*|pesukone\w*|waschmaschin\w*|wasmachin\w*|kuhlschrank\w*|fridge\w*|refrigerat\w*|dishwasher\w*|diskmaskin\w*|dammsug\w*|vacuum\w*|air ?condition\w*|klimaan\w*|soundbar\w*|projector\w*|projektor\w*|headphones?|horlur\w*)\b/g;

export function classify({ text = '', url = '', models }) {
  let path = '';
  try { path = norm(decodeURIComponent(new URL(url).pathname)); } catch { path = ''; }
  const t = norm(text).replace(/\btv ?plus\b/g, ' ');
  // Text ads print their landing path, which OCR picks up as text.
  const shown = (t.match(/\b[\w.-]+\.com(\/[\w/.-]+)/) || [])[1] || '';
  for (const p of [path, shown]) {
    if (!p) continue;
    if (TV_PATH.test(p)) return { tv: true, why: `URL ${p.slice(0, 60)}` };
    if (OTHER_PATH.test(p)) return { tv: false, why: `URL ${p.slice(0, 60)}` };
  }
  const tv = t.match(TV_TEXT) || [];
  const model = models ? t.match(new RegExp(models, 'g')) || [] : [];
  const other = t.match(OTHER_TEXT) || [];
  const hits = [...new Set([...tv, ...model])];
  return { tv: tv.length + model.length > other.length, why: hits.length ? `Text: ${hits.slice(0, 4).join(', ')}` : 'No TV terms' };
}
