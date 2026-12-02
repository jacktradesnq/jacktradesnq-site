/**
 * Tradeify Perps (perps, id `tradeify-perps` de public/data/perps-firms.json), lu sur leur site public, sans
 * navigateur (Angelo, 02/12/2026 : « faut ajouter Tradeify perps et Proprxyz Propr c code JTNQ et tradeify perps
 * c code JackTNQ »).
 *
 * Page lue : https://www.tradeifyperps.co/ (Next.js, rendu serveur, un fetch Node passe ; relu le 02/12/2026).
 * Un seul plan, « Limitless » (une évaluation en 1 étape), en quatre tailles ; chaque taille se vend en quatre
 * versions, deux choix que l'acheteur fait sur la page (« Your rules, for every size ») : la daily loss (« 3% » ou
 * « None ») et la consistance de l'évaluation (« 50% » ou « None »). Le prix suit les deux choix.
 *
 * 1. Le code de la page (fichiers /_next/static/…/*.js, reconnus à leur contenu : leurs noms changent à chaque
 *    build). Le module des prix porte, en clair :
 *
 *      let e=[5e3,1e4,25e3,5e4],i={profitTarget:{pct:10},maxLoss:{pct:5,kind:"static"},dailyLossLimit:{pct:3}};
 *      … a={dailyLimit:"3%",consistency:"none",boost:!1},o={"none:none":{5e3:113,…},"3%:50%":{5e3:54,…}};
 *      function l(t){… Math.ceil(i*(100-t)/100-1e-9) …}
 *      let u={launch:{discountPct:35,prices:l(35)},standard:{discountPct:30,prices:l(30)}},f="launch",h=u[f].prices
 *      … function g(t,e={}){let{dailyLimit:i,consistency:r,boost:n}={...a,...e};return y(100*h[`${i}:${r}`][t],n)}
 *      … {name:"Limitless",evaluation:"1-step Evaluation",fee:"one-time fee"} … profitSplitPct:80,liveFundPct:10
 *
 *    o = prix catalogue (16 = 4 tailles × 2 daily loss × 2 consistances), u[f] = la remise en cours (« launch »,
 *    35 % le 02/12/2026), prix affiché = ceil(prix × (100 − remise) / 100 − 1e-9). Chaque morceau est relu à chaque
 *    passage (empreinte) : une forme changée arrête la lecture plutôt que de publier des prix faux. Le fichier du
 *    checkout (plan_id de chaque bouton « Buy ») redonne les 16 prix catalogue : ils doivent être les mêmes.
 *    Le même fichier porte le contenu de leur CMS (JSON) : bannière (`promo` : code public, `isActive`,
 *    `endsAtLabel`), état de la bêta (`beta.isFull`, « Sold out »).
 *
 * 2. La page rendue par le serveur, contrôle croisé de ce que le visiteur voit : les choix des deux boutons et leur
 *    position de départ (3 % de daily loss, pas de consistance), chaque carte (« Profit target $500 », « Max loss
 *    (static) $250 », « Daily loss limit (soft breach) 3% · $150 », « Price: $43, was $66 », le plan_id de « Buy
 *    5K »), la face Funded (« Profit split 80% to you », « Live Fund 10% of payouts »), les phrases de leur FAQ qui
 *    citent d'autres versions (« It ranges from $36 for a 5K account to $713 for 50K with no daily loss limit or
 *    consistency rule », « a 25K account is $207 with it and $351 without », « from $207 to $177 on a 25K
 *    account »), chaque « X% off » affiché, et le nombre d'actifs (« Trade 40 assets with one account », la liste
 *    « All assets » par classe).
 *
 * Écart connu (02/12/2026) : leur centre d'aide (help.tradeifyperps.co, « Account sizes and pricing ») liste encore
 * la version 3 % + consistance 50 % à $60 / $117 / $286 / $581 ; la page, son checkout (« limitless_5k_dll_c50_v2 »)
 * et sa FAQ ($36 = 54 − 35 %, $177 = 272 − 35 %) vendent $54 / $105 / $272 / $552. On lit la page.
 *
 * Règles d'Angelo appliquées ici :
 *  - le code imprimé est JackTNQ (content/prop-firms/codes.md) ; la meilleure remise que la firme affiche lui est
 *    attribuée (CLAUDE.md, 11/10/2026) ; leur code public est lu pour le masquer et n'est jamais gardé dans
 *    l'instantané ni rendu (« [code] » à sa place) ;
 *  - un compte que la firme ajoute ou retire apparaît / disparaît seul (règle du 21/10) ;
 *  - ce que la page montre et que ce module ne sait pas lire arrête la lecture (firme stale, job rouge) : une option
 *    de plus sur la page, un compte annoncé absent, un prix aberrant, la bêta complète, une date de fin affichée.
 */
import { fetchPageText } from '../cf-fetch.mjs';

export const TRADEIFY_PERPS_SOURCE = 'https://www.tradeifyperps.co/';
export const TRADEIFY_PERPS_CODE = 'JackTNQ';

const fail = (why) => {
  throw new Error(`Tradeify Perps illisible : ${why}`);
};

// ---------------------------------------------------------------------------------------------
// Texte et HTML
// ---------------------------------------------------------------------------------------------

const ENTITIES = { '&amp;': '&', '&quot;': '"', '&lt;': '<', '&gt;': '>', '&#039;': "'", '&#39;': "'", '&#x27;': "'", '&nbsp;': ' ', '&#160;': ' ' };
const decode = (s) => String(s).replace(/&(?:amp|quot|lt|gt|#0?39|#x27|nbsp|#160);/g, (m) => ENTITIES[m]);

/** Le HTML sans ce qui ne s'affiche pas : shadow DOM des chiffres animés, styles, scripts inline, dessins. */
function stripHidden(html) {
  return String(html)
    .replace(/<template\b[\s\S]*?<\/template\s*>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style\s*>/gi, '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<svg\b[\s\S]*?<\/svg\s*>/gi, '');
}

/** Texte visible d'un morceau de HTML, espaces resserrés. */
export function visibleText(html) {
  return decode(stripHidden(html).replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .replace(/ ([,.:!?])/g, '$1')
    .trim();
}

/**
 * La page allégée pour l'instantané : sans shadow DOM, styles, scripts inline (le flux RSC, qui répète la page),
 * dessins, images, classes ni styles en ligne. Les <script src> restent (les fichiers de code lus).
 */
export function slimHtml(html) {
  return String(html)
    .replace(/<template\b[\s\S]*?<\/template\s*>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style\s*>/gi, '')
    .replace(/<script\b([^>]*)>[\s\S]*?<\/script\s*>/gi, (m, attrs) => (/\ssrc=/.test(attrs) ? `<script${attrs}></script>` : ''))
    .replace(/<svg\b[\s\S]*?<\/svg\s*>/gi, '<svg></svg>')
    .replace(/<img\b[^>]*>/gi, '<img>')
    .replace(/\s(?:class|style|srcSet|sizes)="[^"]*"/g, '');
}

/** Le code public remplacé par « [code] » partout (mot entier, casse exacte). */
export function maskCode(text, code) {
  if (text == null || !code) return text;
  const re = new RegExp(`(?<![A-Za-z0-9_])${code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9_])`, 'g');
  return String(text).replace(re, '[code]');
}

/** « $1,096 » -> 1096. */
const money = (s) => {
  const m = String(s ?? '').match(/\$\s*(\d[\d,]*(?:\.\d+)?)/);
  return m ? Number(m[1].replace(/,/g, '')) : null;
};
/** « 5K » -> 5000. */
const sizeOf = (label) => {
  const m = String(label).trim().match(/^(\d+(?:\.\d+)?)\s*K$/i);
  return m ? Math.round(Number(m[1]) * 1000) : null;
};
const kWord = (size) => `${size / 1000}K`;
const pct = (n) => `${n}%`;

// ---------------------------------------------------------------------------------------------
// Le code de la page
// ---------------------------------------------------------------------------------------------

const ID = '[A-Za-z_$][\\w$]*';
const NUM = '\\d+(?:\\.\\d+)?(?:e\\d+)?';
const rx = (s, flags) => new RegExp(s.replace(/ID/g, ID).replace(/NUM/g, NUM), flags);

/** Les fichiers de code utiles, reconnus à leur contenu. */
export const CODE_KINDS = {
  pricing: (t) => /profitTarget:\{pct:/.test(t) && /discountPct:/.test(t) && /dailyLossLimit:\{pct:/.test(t),
  cms: (t) => /JSON\.parse\('\{"dataset":/.test(t) && /"promo":/.test(t),
  checkout: (t) => /accountType:"/.test(t) && /"\d+:[^":]+:[^":]+":\{id:"/.test(t),
};

/** Une chaîne JS entre apostrophes -> sa valeur. */
function unquote(body) {
  return body.replace(/\\(u[0-9a-fA-F]{4}|x[0-9a-fA-F]{2}|[\s\S])/g, (m, c) => {
    if (c[0] === 'u' && c.length === 5) return String.fromCharCode(parseInt(c.slice(1), 16));
    if (c[0] === 'x' && c.length === 3) return String.fromCharCode(parseInt(c.slice(1), 16));
    return { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', v: '\v', 0: '\0' }[c] ?? c;
  });
}

/** Le contenu de leur CMS (JSON.parse('{"dataset":…}') dans un fichier de code), ou null. */
export function cmsOf(text) {
  const m = String(text ?? '').match(/JSON\.parse\('(\{"dataset":(?:[^'\\]|\\[\s\S])*)'\)/);
  if (!m) return null;
  try {
    return JSON.parse(unquote(m[1]));
  } catch {
    return null;
  }
}

/** L'objet `{"5000:3%:50%":{id,accountType,price},…}` du fichier du checkout, en texte (null si absent). */
export function checkoutObject(text) {
  const t = String(text ?? '');
  const first = t.search(/"\d+:[^":]+:[^":]+":\{id:"/);
  if (first === -1) return null;
  const start = t.lastIndexOf('{', first);
  if (start === -1) return null;
  let depth = 0;
  let inStr = false;
  for (let i = start; i < t.length; i++) {
    const c = t[i];
    if (inStr) {
      if (c === '\\') i++;
      else if (c === '"') inStr = false;
    } else if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return t.slice(start, i + 1);
  }
  return null;
}

/** { "5000:3%:none": { id, accountType, price } } depuis le texte de checkoutObject. */
function checkoutPrices(text) {
  const out = {};
  for (const m of String(text ?? '').matchAll(rx('"(\\d+):([^":]+):([^":]+)":\\{id:"([^"]*)",accountType:"([^"]*)",price:(NUM)\\}', 'g')))
    out[`${m[1]}:${m[2]}:${m[3]}`] = { id: m[4], accountType: m[5], price: Number(m[6]) };
  return out;
}

/**
 * Ce que le module des prix dit, relu morceau par morceau (noms de variables libres : ils changent à chaque build).
 * Un morceau absent = le site a changé sa forme : on s'arrête.
 */
export function parsePricingCode(text) {
  const t = String(text ?? '');
  const need = (what, re) => {
    const m = rx(re).exec(t);
    if (!m) fail(`code des prix changé (${what} introuvable) : à relire à la main`);
    return m;
  };

  const base = need(
    'tailles et règles',
    '(ID)=\\[(NUM(?:,NUM)*)\\],ID=\\{profitTarget:\\{pct:(NUM)\\},maxLoss:\\{pct:(NUM),kind:"([a-z]+)"\\},dailyLossLimit:\\{pct:(NUM)\\}\\}',
  );
  const sizes = base[2].split(',').map(Number);

  const defaults = need('position de départ', '(ID)=\\{dailyLimit:"([^"]*)",consistency:"([^"]*)"((?:,ID:[^,{}]+)*)\\}');
  const extra = defaults[4]
    .split(',')
    .filter(Boolean)
    .filter((kv) => !/^boost:(?:!1|false)$/.test(kv));
  if (extra.length) fail(`position de départ avec un réglage de plus (${extra.join(', ')}) : forme à trancher`);

  const table = need('prix catalogue', '=\\{((?:"[^":]+:[^":]+":\\{NUM:NUM(?:,NUM:NUM)*\\},?)+)\\}');
  const list = {};
  for (const m of table[1].matchAll(rx('"([^":]+):([^":]+)":\\{((?:NUM:NUM,?)+)\\}', 'g'))) {
    list[`${m[1]}:${m[2]}`] = Object.fromEntries([...m[3].matchAll(rx('(NUM):(NUM)', 'g'))].map((x) => [Number(x[1]), Number(x[2])]));
  }

  need('arrondi du prix remisé', 'Math\\.ceil\\((ID)\\*\\(100-(ID)\\)\\/100-1e-9\\)');

  const disc = need('remises', '(ID)=\\{((?:ID:\\{discountPct:NUM,prices:ID\\(NUM\\)\\},?)+)\\},(ID)="([^"]+)",ID=\\1\\[\\3\\]\\.prices');
  const discounts = {};
  for (const m of disc[2].matchAll(rx('(ID):\\{discountPct:(NUM),prices:ID\\((NUM)\\)\\}', 'g'))) {
    if (Number(m[2]) !== Number(m[3])) fail(`remise « ${m[1]} » : ${m[2]} % annoncés, prix calculés à ${m[3]} %`);
    discounts[m[1]] = Number(m[2]);
  }
  const active = disc[4];
  if (!(active in discounts)) fail(`remise en cours « ${active} » absente de la liste (${Object.keys(discounts).join(', ')})`);

  need('prix affiché', 'return ID\\(100\\*ID\\[`\\$\\{ID\\}:\\$\\{ID\\}`\\]\\[ID\\],ID\\)');

  const plan = need('nom du plan', '\\{name:"([^"]+)",evaluation:"([^"]+)",fee:"([^"]+)"\\}');
  const split = need('partage des payouts', 'profitSplitPct:(NUM),liveFundPct:(NUM)');

  return {
    sizes,
    profitTarget: Number(base[3]),
    maxLoss: Number(base[4]),
    maxLossKind: base[5],
    dailyLoss: Number(base[6]),
    start: { dailyLoss: defaults[2], consistency: defaults[3] },
    list,
    discountPct: discounts[active],
    planName: plan[1],
    evaluation: plan[2],
    split: Number(split[1]),
    liveFundPct: Number(split[2]),
  };
}

/** Prix avec la remise, la formule de leur page. */
export const tradeifyPerpsPromoPrice = (price, pctOff) => Math.ceil((price * (100 - pctOff)) / 100 - 1e-9);

// ---------------------------------------------------------------------------------------------
// La page rendue
// ---------------------------------------------------------------------------------------------

/** Les choix de « Your rules, for every size » : [{ label, values: [{ value, checked }] }]. */
function ruleChoices(html) {
  const at = html.search(/<div[^>]*role="group"[^>]*aria-label="Your rules, for every size"/);
  if (at === -1) return null;
  const end = html.indexOf('<ul aria-label="Account sizes"', at);
  const block = html.slice(at, end === -1 ? at + 20000 : end);
  return [...block.matchAll(/<div[^>]*role="radiogroup"[^>]*aria-label="([^"]*)"[^>]*>([\s\S]*?)<\/div>/g)].map((g) => ({
    label: decode(g[1]),
    values: [...g[2].matchAll(/<input\b[^>]*>/g)].map((i) => ({
      value: decode(i[0].match(/\svalue="([^"]*)"/)?.[1] ?? ''),
      checked: /\schecked(?:=|\s|\/|>)/.test(i[0]),
    })),
  }));
}

/** Les termes d'une carte : { "Profit target": "$500", … }. */
const termsOf = (article) =>
  Object.fromEntries([...article.matchAll(/<dt>([\s\S]*?)<\/dt>\s*<dd>([\s\S]*?)<\/dd>/g)].map((m) => [visibleText(m[1]), visibleText(m[2])]));

/** Les cartes des tailles : [{ size, eval: { terms, now, was, planId }, funded: { terms } }]. */
function cardsOf(html) {
  const out = new Map();
  for (const m of html.matchAll(/<article\b[^>]*aria-labelledby="([^"]+)"[^>]*>([\s\S]*?)<\/article>/g)) {
    const body = m[2];
    const head = body.match(/<h3\b[^>]*>([\s\S]*?)<\/h3>\s*<span\b[^>]*>([\s\S]*?)<\/span>/);
    if (!head) continue;
    const size = sizeOf(visibleText(head[1]));
    const face = visibleText(head[2]);
    if (size == null || !/^(evaluation|funded)$/i.test(face)) continue;
    const card = out.get(size) ?? { size };
    const price = visibleText(body).match(/Price: (\$\d+(?:,\d{3})*)(?:, was (\$\d+(?:,\d{3})*))?/);
    const planId = decode(body.match(/checkout\?plan_id=([^"&]+)/)?.[1] ?? '') || null;
    card[face.toLowerCase()] = { terms: termsOf(body), now: money(price?.[1]), was: price?.[2] ? money(price[2]) : null, planId };
    out.set(size, card);
  }
  return [...out.values()].sort((a, b) => a.size - b.size);
}

/** « Trade 40 assets with one account » et la liste « All assets » : { count, title } ; null si la page n'en dit rien. */
export function tradeifyPerpsPairs(html) {
  const text = visibleText(html);
  const head = text.match(/Trade (\d+) assets with one account/i);
  const at = html.search(/<dialog\b[^>]*aria-labelledby="all-markets-title"/);
  if (!head && at === -1) return null;
  if (!head || at === -1) fail('nombre d\'actifs : « Trade N assets » ou la liste « All assets » manque');
  const dialog = html.slice(at, html.indexOf('</dialog>', at));
  const groups = [...dialog.matchAll(/<section\b[^>]*aria-labelledby="all-markets-[^"]*"[^>]*>\s*<h3\b[^>]*>([\s\S]*?)<\/h3>([\s\S]*?)<\/section>/g)].map((s, i) => ({
    label: visibleText(s[1]),
    count: (s[2].match(/<li\b/g) ?? []).length,
    order: i,
  }));
  const total = groups.reduce((n, g) => n + g.count, 0);
  if (!groups.length || total !== Number(head[1])) fail(`nombre d'actifs : « Trade ${head[1]} assets », ${total} dans la liste « All assets »`);
  const title = [...groups].sort((a, b) => b.count - a.count || a.order - b.order).map((g) => `${g.label} ${g.count}`).join(' · ');
  return { count: total, title };
}

// ---------------------------------------------------------------------------------------------
// Instantané -> catalogue
// ---------------------------------------------------------------------------------------------

const DLL_GROUP = /^daily loss limit/i;
const CONSISTENCY_GROUP = /^eval consistency$/i;

/**
 * Tout ce que la page vend et affiche, relu et contrôlé :
 * {
 *   name, steps, profitTarget, maxDrawdown, ddType, split, liveFundPct,
 *   dailyLoss: { pct, options: ['3%', 'none'], start: '3%' }, consistency: { options: ['50%', 'none'], start: 'none' },
 *   sizes, versions: [{ dailyLoss, consistency, plans: [{ size, price, promoPrice }] }] (ordre des boutons de la page),
 *   discountPct (null : aucune remise affichée), pairs,
 * }
 * Lève « Tradeify Perps illisible : … » sur une page incomplète, un prix aberrant ou en désaccord, une option de plus.
 */
export function tradeifyPerpsCatalogue(snapshot) {
  const html = snapshot?.page?.html;
  if (typeof html !== 'string' || html.length < 1000) fail('page d\'accueil absente ou vide');
  for (const k of ['pricing', 'checkout']) if (!snapshot.code?.[k]) fail(`fichier de code absent (${k})`);
  const cms = snapshot.code.cms;
  if (!cms || typeof cms !== 'object') fail('contenu du CMS absent');
  if (cms.beta?.isFull === true) fail(`bêta complète (« ${cms.beta.badgeChip ?? 'Sold out'} ») : comptes plus en vente, affichage à trancher`);
  if (cms.promo?.isActive === true && cms.promo.endsAtLabel) fail(`date de fin de promo affichée (« ${cms.promo.endsAtLabel} ») : à lire`);

  const code = parsePricingCode(snapshot.code.pricing);
  const text = visibleText(html);

  // Les deux choix de la page, leurs valeurs et leur position de départ.
  const groups = ruleChoices(html);
  if (!groups?.length) fail('choix « Your rules, for every size » introuvables');
  const unknown = groups.filter((g) => !DLL_GROUP.test(g.label) && !CONSISTENCY_GROUP.test(g.label));
  if (unknown.length) fail(`choix inconnu sur la page (« ${unknown.map((g) => g.label).join(' », « ')} ») : forme à trancher`);
  const group = (re, what) => {
    const g = groups.filter((x) => re.test(x.label));
    if (g.length !== 1 || g[0].values.length < 1) fail(`choix « ${what} » illisible`);
    const options = g[0].values.map((v) => v.value);
    if (options.some((v) => !/^(none|\d+(?:\.\d+)?%)$/.test(v))) fail(`choix « ${what} » : valeur inattendue (${options.join(', ')})`);
    const checked = g[0].values.filter((v) => v.checked).map((v) => v.value);
    if (checked.length !== 1) fail(`choix « ${what} » sans position de départ`);
    return { options, start: checked[0] };
  };
  const dll = group(DLL_GROUP, 'Daily loss');
  const consistency = group(CONSISTENCY_GROUP, 'Eval consistency');
  if (dll.start !== code.start.dailyLoss || consistency.start !== code.start.consistency)
    fail(`position de départ : la page coche ${dll.start} / ${consistency.start}, le code ${code.start.dailyLoss} / ${code.start.consistency}`);
  for (const d of dll.options) if (d !== 'none' && d !== pct(code.dailyLoss)) fail(`daily loss « ${d} » sur la page, ${code.dailyLoss} % dans le code`);

  // Les prix catalogue : chaque version des boutons, chaque taille, et le checkout dit pareil.
  const sizes = [...code.sizes].sort((a, b) => a - b);
  if (!sizes.length) fail('aucune taille');
  for (const s of sizes) if (!Number.isInteger(s) || s < 1000 || s > 1_000_000) fail(`taille « ${s} » illisible`);
  const checkout = checkoutPrices(snapshot.code.checkout);
  const combos = dll.options.flatMap((d) => consistency.options.map((c) => [d, c]));
  for (const key of Object.keys(code.list)) {
    const [d, c] = key.split(':');
    if (!dll.options.includes(d) || !consistency.options.includes(c)) fail(`prix « ${key} » pour une version que la page ne propose pas`);
  }
  const versions = combos.map(([d, c]) => {
    const row = code.list[`${d}:${c}`];
    if (!row) fail(`version ${d} / ${c} proposée sans prix`);
    for (const k of Object.keys(row)) if (!sizes.includes(Number(k))) fail(`version ${d} / ${c} : taille ${k} hors des tailles de la page`);
    return {
      dailyLoss: d,
      consistency: c,
      plans: sizes.map((size) => {
        const price = row[size];
        if (typeof price !== 'number' || !Number.isFinite(price)) fail(`${kWord(size)} ${d} / ${c} : prix manquant`);
        if (price < 5 || price > 10_000 || price / size > 0.05 || price / size < 0.0005) fail(`${kWord(size)} ${d} / ${c} : prix aberrant ($${price})`);
        const co = checkout[`${size}:${d}:${c}`];
        if (!co?.id) fail(`${kWord(size)} ${d} / ${c} : absent du checkout`);
        if (co.price !== price) fail(`${kWord(size)} ${d} / ${c} : $${price} sur la page, $${co.price} au checkout`);
        return { size, price };
      }),
    };
  });

  // La remise affichée : chaque « X% off » de la page dit celle du code.
  const offs = [...new Set([...text.matchAll(/(\d{1,2}(?:\.\d+)?)\s*% off\b/gi)].map((m) => Number(m[1])))];
  const shownOff = offs.length > 0;
  if (offs.some((o) => o !== code.discountPct)) fail(`remise affichée ${offs.join(' / ')} %, ${code.discountPct} % dans le code`);

  // Les cartes rendues : la position de départ de chaque taille.
  const cards = cardsOf(html);
  const cardSizes = cards.map((c) => c.size);
  if (JSON.stringify(cardSizes) !== JSON.stringify(sizes)) fail(`tailles des cartes (${cardSizes.map(kWord).join(', ')}) ≠ tailles du code (${sizes.map(kWord).join(', ')})`);
  const startRow = code.list[`${dll.start}:${consistency.start}`];
  const discountPct = cards.some((c) => c.evaluation?.was != null) || shownOff ? code.discountPct : null;
  for (const card of cards) {
    const tag = `carte ${kWord(card.size)}`;
    const ev = card.evaluation;
    if (!ev || !card.funded) fail(`${tag} : face Evaluation ou Funded absente`);
    const want = startRow[card.size];
    const now = discountPct == null ? want : tradeifyPerpsPromoPrice(want, discountPct);
    if (ev.now !== now || (discountPct == null ? ev.was != null : ev.was !== want))
      fail(`${tag} : la page affiche $${ev.now}${ev.was != null ? `, was $${ev.was}` : ''}, le calcul donne $${now}${discountPct == null ? '' : `, was $${want}`}`);
    if (ev.planId !== checkout[`${card.size}:${dll.start}:${consistency.start}`]?.id) fail(`${tag} : le bouton Buy mène à un autre compte (${ev.planId})`);
    const terms = ev.terms;
    const target = money(terms['Profit target']);
    if (target !== (card.size * code.profitTarget) / 100) fail(`${tag} : Profit target ${terms['Profit target']}, ${code.profitTarget} % de la taille attendus`);
    const lossKey = Object.keys(terms).find((k) => /^max loss\b/i.test(k));
    if (!lossKey || money(terms[lossKey]) !== (card.size * code.maxLoss) / 100) fail(`${tag} : Max loss ${terms[lossKey] ?? 'absent'}, ${code.maxLoss} % attendus`);
    if (!new RegExp(`\\(${code.maxLossKind}\\)`, 'i').test(lossKey)) fail(`${tag} : « ${lossKey} », type ${code.maxLossKind} attendu`);
    const dllKey = Object.keys(terms).find((k) => DLL_GROUP.test(k));
    const dllWant = dll.start === 'none' ? /^none$/i : new RegExp(`^${dll.start.replace('.', '\\.')} · \\$${((card.size * parseFloat(dll.start)) / 100).toLocaleString('en-US')}$`);
    if (!dllKey || !dllWant.test(terms[dllKey])) fail(`${tag} : Daily loss « ${terms[dllKey] ?? 'absente'} »`);
    const consKey = Object.keys(terms).find((k) => CONSISTENCY_GROUP.test(k));
    if (!consKey || terms[consKey].toLowerCase() !== consistency.start.toLowerCase()) fail(`${tag} : Eval consistency « ${terms[consKey] ?? 'absente'} »`);
    const f = card.funded.terms;
    if (f['Profit split'] !== `${code.split}% to you`) fail(`${tag} Funded : Profit split « ${f['Profit split']} », ${code.split} % dans le code`);
    if (f['Live Fund'] !== `${code.liveFundPct}% of payouts`) fail(`${tag} Funded : Live Fund « ${f['Live Fund']} », ${code.liveFundPct} % dans le code`);
  }

  // Les prix des autres versions que la FAQ cite (avec la remise) : contrôle croisé du calcul.
  const promoOf = (d, c, size) => {
    const p = code.list[`${d}:${c}`]?.[size];
    return p == null ? null : discountPct == null ? p : tradeifyPerpsPromoPrice(p, discountPct);
  };
  const faq = (re) => text.match(re);
  const check = (what, shown, want) => {
    if (shown !== want) fail(`FAQ « ${what} » : $${shown} affichés, le calcul donne $${want ?? '—'}`);
  };
  if (discountPct != null) {
    const range = faq(/ranges from \$([\d,]+) for a (\d+K) account to \$([\d,]+) for (\d+K) with no daily loss limit or consistency rule/i);
    if (range) {
      const all = versions.flatMap((v) => v.plans.map((p) => tradeifyPerpsPromoPrice(p.price, discountPct)));
      check('ranges from', money(`$${range[1]}`), Math.min(...all));
      check('to … with no daily loss limit or consistency rule', money(`$${range[3]}`), promoOf('none', 'none', sizeOf(range[4])));
    }
    const withIt = faq(/a (\d+K) account is \$([\d,]+) with it and \$([\d,]+) without/i);
    if (withIt) {
      const s = sizeOf(withIt[1]);
      check(`${withIt[1]} with it`, money(`$${withIt[2]}`), promoOf(pct(code.dailyLoss), 'none', s));
      check(`${withIt[1]} without`, money(`$${withIt[3]}`), promoOf('none', 'none', s));
    }
    const cons = faq(/consistency rule applies[^.]*?lowers the price, from \$([\d,]+) to \$([\d,]+) on a (\d+K) account/i);
    if (cons) {
      const s = sizeOf(cons[3]);
      const c = consistency.options.find((x) => x !== 'none');
      check(`${cons[3]} without consistency`, money(`$${cons[1]}`), promoOf(pct(code.dailyLoss), 'none', s));
      check(`${cons[3]} with consistency`, money(`$${cons[2]}`), promoOf(pct(code.dailyLoss), c, s));
    }
  }

  return {
    name: code.planName,
    steps: /^1-step\b/i.test(code.evaluation) ? '1 step' : fail(`étapes « ${code.evaluation} » : nombre d'étapes à relire`),
    profitTarget: pct(code.profitTarget),
    maxDrawdown: pct(code.maxLoss),
    ddType: code.maxLossKind[0].toUpperCase() + code.maxLossKind.slice(1),
    split: pct(code.split),
    liveFundPct: code.liveFundPct,
    dailyLoss: { pct: code.dailyLoss, options: dll.options, start: dll.start },
    consistency,
    sizes,
    versions: versions.map((v) => ({
      ...v,
      plans: v.plans.map(({ size, price }) => ({ size, price, promoPrice: discountPct == null ? null : tradeifyPerpsPromoPrice(price, discountPct) })),
    })),
    discountPct,
    pairs: tradeifyPerpsPairs(html),
  };
}

// ---------------------------------------------------------------------------------------------
// Catalogue -> entrée de perps-firms.json
// ---------------------------------------------------------------------------------------------

const dllLabel = (d) => (d === 'none' ? 'No DLL' : `${d} DLL`);
const usd = (n) => `$${n.toLocaleString('en-US')}`;

/**
 * Instantané -> { programs, promo, pairs }, forme exacte de l'entrée tradeify-perps de perps-firms.json.
 * Un programme par choix de consistance, celui de départ d'abord : « Limitless » (sans), « Limitless · 50%
 * consistency » (Angelo, 02/12/2026 : « ooui le A comme eux quoi », deux lignes par taille comme E8 Pro et ses
 * « · X% Max ») ; dans chacun, la daily loss de départ fait le prix de la ligne (priceLabel « 3% DLL ») et l'autre
 * une ligne `more` (« No DLL ») : les boutons de daily loss du comparateur (lib/daily-loss-choices.mjs), le prix
 * suit. `lines` : la perte max en dollars, celle de leurs cartes (« Max loss (static) $250 »). `note` d'un
 * programme : celle de l'entrée précédente (`previous`), sinon vide. Promo : la remise affichée, code JackTNQ,
 * sans fin (aucune date affichée) ; aucune remise affichée = promo null (JackTNQ reste imprimé par codes.md).
 */
export function tradeifyPerpsFromSnapshot(snapshot, { checkedOn = new Date().toISOString().slice(0, 10), previous = null } = {}) {
  const c = tradeifyPerpsCatalogue(snapshot);
  const first = (o) => [o.start, ...o.options.filter((x) => x !== o.start)];
  const dlls = first(c.dailyLoss);
  const limits = dlls.filter((d) => d !== 'none');
  const dailyLoss = limits.length ? `${limits.join(', ')}${dlls.includes('none') ? ' or none' : ''}` : null;
  const maxLoss = parseFloat(c.maxDrawdown);
  const notes = new Map((previous?.programs ?? []).map((p) => [p.name, p.note ?? '']));

  const programs = first(c.consistency).map((k) => {
    const name = k === 'none' ? c.name : `${c.name} · ${k} consistency`;
    const at = (d, size) => c.versions.find((v) => v.dailyLoss === d && v.consistency === k).plans.find((p) => p.size === size);
    const plans = c.sizes.map((size) => {
      const main = at(dlls[0], size);
      const plan = { size, price: main.price, promoPrice: main.promoPrice, lines: [{ label: 'Max drawdown', value: usd((size * maxLoss) / 100) }] };
      if (dlls.length > 1) plan.more = dlls.slice(1).map((d) => ({ label: dllLabel(d), price: at(d, size).price, promoPrice: at(d, size).promoPrice }));
      return plan;
    });
    const program = { name, steps: c.steps, split: c.split, profitTarget: c.profitTarget, maxDrawdown: c.maxDrawdown, ddType: c.ddType, dailyLoss };
    if (dlls.length > 1) program.priceLabel = dllLabel(dlls[0]);
    program.note = notes.get(name) ?? '';
    program.plans = plans;
    return program;
  });

  const promo = c.discountPct == null ? null : { code: TRADEIFY_PERPS_CODE, discountPct: c.discountPct, endsAt: null, lastChecked: checkedOn };
  const out = { programs, promo };
  if (c.pairs) out.pairs = c.pairs;
  return out;
}

// ---------------------------------------------------------------------------------------------
// Lecture (réseau) -> instantané
// ---------------------------------------------------------------------------------------------

/**
 * Lit la page d'accueil puis ses fichiers de code jusqu'à trouver les trois utiles (CODE_KINDS). Rend l'instantané
 * que la fixture stocke : la page allégée (slimHtml), le module des prix, l'objet du checkout, le contenu du CMS,
 * leur code public remplacé par « [code] » partout. fetchText(url) -> texte ; par défaut fetch puis curl_cffi sur 403.
 */
export async function readTradeifyPerps({ fetchText = (url) => fetchPageText(url), now = () => new Date() } = {}) {
  const fetchedAt = now().toISOString();
  const html = String(await fetchText(TRADEIFY_PERPS_SOURCE));
  const srcs = [...new Set([...html.matchAll(/<script\b[^>]*\ssrc="([^"]+\.js)"/g)].map((m) => decode(m[1])))];
  const found = {};
  const files = {};
  for (const src of srcs) {
    if (Object.keys(CODE_KINDS).every((k) => found[k])) break;
    const url = new URL(src, TRADEIFY_PERPS_SOURCE).href;
    if (new URL(url).hostname !== new URL(TRADEIFY_PERPS_SOURCE).hostname) continue;
    const text = String(await fetchText(url));
    for (const [kind, is] of Object.entries(CODE_KINDS)) {
      if (!found[kind] && is(text)) {
        found[kind] = text;
        files[kind] = url;
      }
    }
  }
  const cms = cmsOf(found.cms);
  const publicCode = typeof cms?.promo?.code === 'string' ? cms.promo.code.trim() : '';
  const mask = (t) => maskCode(t, publicCode);
  const maskedCms = cms ? JSON.parse(mask(JSON.stringify(cms))) : null;
  return {
    source: TRADEIFY_PERPS_SOURCE,
    fetchedAt,
    page: { url: TRADEIFY_PERPS_SOURCE, html: mask(slimHtml(html)) },
    code: {
      files,
      pricing: found.pricing ? mask(found.pricing) : null,
      checkout: found.checkout ? mask(checkoutObject(found.checkout)) : null,
      cms: maskedCms,
    },
  };
}
