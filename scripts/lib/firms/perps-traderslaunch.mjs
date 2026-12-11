/**
 * Traders Launch Crypto (perps, id `traders-launch-perps` de public/data/perps-firms.json), lu sur leur site
 * public. Le programme Futures de la même firme a son propre lecteur (traderslaunch.mjs) et sa propre entrée
 * (public/data/prop-firms.json) ; ici seulement le programme Crypto, « One-Step Crypto Evaluations ».
 *
 * Pages lues (rendues côté serveur, un fetch simple suffit, relues le 11/12/2026) :
 *
 *  1. https://traderslaunch.com/crypto, section Pricing : une carte par taille, texte rendu
 *
 *       Crypto  5K                      <- titre : programme + taille
 *       80 % Profit Split
 *       $5,000  starting capital
 *       $20                             <- le prix, juste avant « One-Time Fee »
 *       One-Time Fee
 *       Evaluation
 *       Profit Target  $200
 *       Max Drawdown  $200 EOD Locks at starting balance
 *       Best Day  Under 25% of profit
 *       Days to Pass  4 minimum
 *       SimFunded
 *       Get Paid  Any day After the $200 buffer
 *       Profit Split  80%
 *       Consistency Rule  None
 *       Activation Fee  None
 *       5x  leverage on  BTC, ETH, SOL, XRP . At least 1 trade a week. Drawdown resets daily at 4:00pm EST. ...
 *
 *     plus le lien « Get Funded » de chaque carte (`/auth/purchasing-signup?type=crypto&size=5000`).
 *
 *  2. https://traderslaunch.com/crypto/rules (« Last reviewed December 8, 2026 ») : les mêmes tailles, prix,
 *     objectifs, drawdowns et leviers dans un second tableau, et les règles écrites en phrases.
 *
 * Chaque fait est RECOUPÉ : la taille du titre, du capital et du lien ; le split de la carte et celui de sa ligne
 * SimFunded ; prix, objectif, drawdown et levier de la carte contre ceux de la page des règles. Un désaccord, une
 * ligne introuvable, un vocabulaire de drawdown inconnu ou une phrase de règle qui a changé arrête la firme (stale)
 * plutôt que de publier un prix ou une règle mal attribués (règle de tout le dossier : « page illisible = firme
 * stale », jamais une valeur devinée).
 *
 * Règles du site appliquées ici :
 *  - un compte que la firme ajoute ou retire apparaît / disparaît seul (Angelo, 21/10/2026 : « tant que y a sur
 *    leur site faut que ca sois sur nôtre site aussi ») ;
 *  - la remise : leurs pages crypto n'affichent aucune remise (le prix lu est le prix catalogue), le taux de ton
 *    code vient de l'entrée précédente du JSON (option `promo`, comme Vest) : 20 % comme les futures de la même firme
 *    (vault partnerships/traderslaunch.md, 21/10/2026 : « 20% off pour l'audience » ; futures.ts codeDiscountPct 20 ;
 *    Angelo, 11/12/2026 : « 20% off c des math logiques », il part du principe que son code vaut partout, 11/10/2026).
 *    promoPrice = prix × (1 − taux) au centime ; sans `promo`, promoPrice reste null ;
 *  - pas de daily loss : leur FAQ (/crypto, 11/12/2026) écrit « Daily loss limit. If your plan has one, it is on
 *    your plan card », et aucune carte crypto n'en porte : `dailyLoss: 'None'` (la case vide sortait des deux choix du
 *    filtre « Daily loss limit », contrôle de scripts/check-filter-gaps.mjs). Une carte qui en affiche une un jour
 *    arrête la firme : ce lecteur ne la lit pas encore, jamais de « None » devant une vraie limite ;
 *  - objectif et drawdown sont en dollars sur leurs cartes et ne suivent pas la taille (4 %, 5 %, 7,5 %) : un
 *    programme par couple (objectif, drawdown) en %, nommé « Crypto · 4% Max » comme E8 (« E8 One · 4% Max »), les
 *    dollars de leur carte en ligne `Max drawdown` ; une taille qui partage ces pourcentages rejoint le programme ;
 *  - le levier (5x) est écrit dans perps.ts (DETAILS) : un levier différent arrête la firme tant que perps.ts
 *    ne l'a pas suivi.
 */
import { fetchPageText } from '../cf-fetch.mjs';

export const TL_PERPS_SOURCE = 'https://traderslaunch.com/crypto';
export const TL_PERPS_RULES = 'https://traderslaunch.com/crypto/rules';
/** Le code imprimé : toujours JTNQ (CLAUDE.md du site). */
export const TL_PERPS_CODE = 'JTNQ';
/** Le levier que perps.ts (DETAILS['traders-launch-perps']) affiche, « Up to 5x ». */
export const TL_PERPS_LEVERAGE = 5;
/** Le nom de programme sans pourcentage : la clé de DETAILS / FUNDED dans perps.ts (premier mot du nom). */
export const TL_PERPS_PROGRAM = 'Crypto';

const fail = (why) => {
  throw new Error(`Traders Launch Crypto illisible : ${why}`);
};

const ENTITIES = { '&amp;': '&', '&quot;': '"', '&lt;': '<', '&gt;': '>', '&#039;': "'", '&#39;': "'", '&#x27;': "'", '&nbsp;': ' ', '&#160;': ' ' };
const decode = (s) => String(s).replace(/&(?:amp|quot|lt|gt|#0?39|#x27|nbsp|#160);/g, (m) => ENTITIES[m]);

/**
 * Le texte visible d'une page, une ligne par bloc : les fermetures de bloc coupent, les autres balises deviennent
 * des espaces (« Profit Target  $200 » reste sur une ligne), scripts et styles sont retirés.
 * @param {string} html
 * @returns {string[]}
 */
export function pageLines(html) {
  return decode(
    String(html)
      .replace(/<script\b[\s\S]*?<\/script>/gi, '')
      .replace(/<style\b[\s\S]*?<\/style>/gi, '')
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<\/?(?:br|p|li|ul|ol|div|section|article|header|footer|nav|main|table|thead|tbody|tr|th|td|h[1-6]|button)\b[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ' '),
  )
    .split('\n')
    .map((l) => l.replace(/[\s  ]+/g, ' ').trim())
    .filter(Boolean);
}

/** Les liens d'inscription de la page (« Get Funded » de chaque carte), dans l'ordre, sans doublon. */
export function signupLinks(html) {
  const out = [];
  for (const m of String(html).matchAll(/href="([^"]*purchasing-signup[^"]*)"/g)) {
    const href = decode(m[1]);
    if (!out.includes(href)) out.push(href);
  }
  return out;
}

/** « $1,500 » -> 1500. Sinon null, jamais NaN. */
export function money(raw) {
  if (raw == null) return null;
  const s = String(raw).replace(/[$,\s  ]/g, '');
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : null;
}

const lc = (s) => String(s).toLowerCase();

/**
 * La valeur d'une ligne « Label  valeur » (même ligne) ou « Label » puis la valeur sur la ligne suivante.
 * Cherche à partir de `from`, jusqu'à `to` (exclu). null si le libellé est absent.
 */
function valueOf(ls, label, from = 0, to = ls.length) {
  for (let i = from; i < to; i++) {
    const l = ls[i];
    if (lc(l) === lc(label)) return i + 1 < to ? ls[i + 1] : null;
    if (lc(l).startsWith(`${lc(label)} `)) return l.slice(label.length).trim();
  }
  return null;
}

const pct = (part, size) => Math.round((part / size) * 10000) / 100;
const usd = (n) => `$${n.toLocaleString('en-US')}`;

/**
 * Les cartes de prix de /crypto : une par taille.
 * @returns {{ size:number, price:number, split:number, target:number, drawdown:number, ddType:string,
 *   bestDay:string|null, minDays:number|null, buffer:number|null, leverage:number, symbols:string[] }[]}
 */
function cards(snapshot) {
  const ls = snapshot?.crypto?.lines;
  if (!Array.isArray(ls) || !ls.length) fail('la page /crypto n\'a aucune ligne');
  const start = ls.findIndex((l) => /^Pay a one-time fee for your evaluation/i.test(l));
  if (start === -1) fail('la section Pricing de /crypto est introuvable, la mise en page a changé');
  let end = ls.findIndex((l, i) => i > start && l === 'FAQ');
  if (end === -1) end = ls.length;

  const heads = [];
  for (let i = start; i < end; i++) {
    const m = ls[i].match(/^Crypto (\d+(?:\.\d+)?)K$/);
    if (m) heads.push({ at: i, size: Math.round(Number(m[1]) * 1000) });
  }
  if (!heads.length) fail('aucune carte « Crypto <taille>K » dans la section Pricing');

  const out = heads.map((h, k) => {
    const to = k + 1 < heads.length ? heads[k + 1].at : end;
    const tag = `Crypto ${h.size / 1000}K`;
    const get = (label) => valueOf(ls, label, h.at, to);
    const need = (label) => get(label) ?? fail(`${tag} : la ligne « ${label} » est introuvable`);

    const capital = ls.slice(h.at, to).map((l) => l.match(/^\$([\d,]+) starting capital$/i)).find(Boolean);
    if (!capital) fail(`${tag} : la ligne « starting capital » est introuvable`);
    if (money(capital[1]) !== h.size) fail(`${tag} : son capital (${capital[1]}) n'est pas celui de son titre`);

    const feeAt = ls.findIndex((l, i) => i >= h.at && i < to && /^one-time fee$/i.test(l));
    if (feeAt < 1) fail(`${tag} : aucun prix « One-Time Fee » dans sa carte`);
    const price = money(ls[feeAt - 1]);
    if (price == null || price <= 0) fail(`${tag} : prix illisible avant « One-Time Fee » (« ${ls[feeAt - 1]} »)`);

    const headSplit = ls.slice(h.at, to).map((l) => l.match(/^(\d+) ?% Profit Split$/i)).find(Boolean);
    const fundedSplit = need('Profit Split').match(/^(\d+) ?%$/);
    if (!headSplit || !fundedSplit) fail(`${tag} : le split est illisible`);
    if (headSplit[1] !== fundedSplit[1]) fail(`${tag} : le split du titre (${headSplit[1]} %) et celui de SimFunded (${fundedSplit[1]} %) diffèrent`);

    const target = money(need('Profit Target'));
    if (target == null) fail(`${tag} : profit target illisible`);

    const dd = need('Max Drawdown');
    const dm = dd.match(/^\$([\d,]+)\s*(EOD|static)\s*(.*)$/i);
    if (!dm) fail(`${tag} : max drawdown illisible (« ${dd} »)`);
    const ddType = DD_VOCAB[`${lc(dm[2])} - ${lc(dm[3]).replace(/\s+/g, ' ').trim()}`];
    if (!ddType) fail(`${tag} : drawdown « ${dd} » : vocabulaire inconnu, à relire avant de publier`);

    const days = get('Days to Pass')?.match(/^(\d+) minimum$/i);
    const buffer = get('Get Paid')?.match(/After the \$([\d,]+) buffer$/i);
    const lev = ls.slice(h.at, to).map((l) => l.match(/^(\d+)x leverage on (.+?) ?\./i)).find(Boolean);
    if (!lev) fail(`${tag} : la ligne « <n>x leverage on … » est introuvable`);
    if (Number(lev[1]) !== TL_PERPS_LEVERAGE) {
      fail(`${tag} : levier ${lev[1]}x, perps.ts affiche « Up to ${TL_PERPS_LEVERAGE}x » (DETAILS) : à mettre à jour avant de publier`);
    }
    const dailyLoss = ls.slice(h.at, to).find((l) => /^daily loss/i.test(l));
    if (dailyLoss) fail(`${tag} : la carte porte une daily loss (« ${dailyLoss} »), le lecteur ne la lit pas encore : à relire avant de publier`);
    for (const [label, ok] of [['Consistency Rule', /^none$/i], ['Activation Fee', /^none$/i]]) {
      const v = get(label);
      if (v == null || !ok.test(v)) fail(`${tag} : « ${label} » vaut « ${v} », le site écrit « None » : à relire`);
    }

    return {
      size: h.size,
      price,
      split: Number(headSplit[1]),
      target,
      drawdown: money(dm[1]),
      ddType,
      bestDay: get('Best Day'),
      minDays: days ? Number(days[1]) : null,
      buffer: buffer ? money(buffer[1]) : null,
      leverage: Number(lev[1]),
      symbols: lev[2].split(',').map((s) => s.trim()).filter(Boolean),
    };
  });

  const seen = new Set();
  for (const c of out) {
    if (seen.has(c.size)) fail(`deux cartes pour ${c.size / 1000}K`);
    seen.add(c.size);
  }
  return out;
}

/** Leur vocabulaire de drawdown -> celui du site (comme scrape-prop-firms.mjs : « EOD - Locks at starting balance » = EOD Trailing). */
const DD_VOCAB = { 'eod - locks at starting balance': 'EOD Trailing' };

/** Les phrases de règles que la page /crypto/rules doit porter (le site les relit : une phrase qui change = à relire). */
const RULE_SENTENCES = [
  'One-step evaluation',
  'Minimum 4 trading days',
  '60-day maximum time limit to pass',
  'No 25%/consistency rule once funded',
  'One payout request every 24 hours per trader, across all accounts',
  'No activation fees',
];

/**
 * Recoupe les cartes avec la page des règles. Rend les symboles (BTC, ETH, SOL, XRP).
 * @returns {string[]}
 */
function checkRules(snapshot, list) {
  const ls = snapshot?.rules?.lines;
  if (!Array.isArray(ls) || !ls.length) fail('la page /crypto/rules n\'a aucune ligne');
  for (const s of RULE_SENTENCES) if (!ls.includes(s)) fail(`la phrase « ${s} » n'est plus sur /crypto/rules : une règle a changé, à relire avant de publier`);

  const symbols = (valueOf(ls, 'Symbols') ?? fail('la ligne « Symbols » est introuvable sur /crypto/rules')).split(',').map((s) => s.trim()).filter(Boolean);
  const lev = valueOf(ls, 'Leverage')?.match(/^(\d+)x$/);
  if (!lev || Number(lev[1]) !== TL_PERPS_LEVERAGE) fail(`le levier de /crypto/rules (« ${valueOf(ls, 'Leverage')} ») n'est pas ${TL_PERPS_LEVERAGE}x`);
  const rulesSplit = valueOf(ls, 'Profit Split')?.match(/^(\d+) ?%$/);

  // Un bloc « $5,000 account » par taille : « One-Time Fee », « Profit Target », « Max Drawdown », « Leverage ».
  const blocks = [];
  ls.forEach((l, i) => {
    const m = l.match(/^\$([\d,]+) account$/i);
    if (m) blocks.push({ at: i, size: money(m[1]) });
  });
  if (blocks.length !== list.length) fail(`/crypto/rules liste ${blocks.length} comptes, /crypto en montre ${list.length}`);
  blocks.forEach((b, k) => {
    const to = k + 1 < blocks.length ? blocks[k + 1].at : Math.min(ls.length, b.at + 8);
    const card = list.find((c) => c.size === b.size);
    if (!card) fail(`/crypto/rules montre un compte ${b.size} absent de /crypto`);
    const tag = `Crypto ${b.size / 1000}K`;
    const same = (label, mine) => {
      const there = money(valueOf(ls, label, b.at, to));
      if (there !== mine) fail(`${tag} : « ${label} » vaut ${there} sur /crypto/rules et ${mine} sur /crypto : leur gabarit a changé, à relire avant de publier`);
    };
    same('One-Time Fee', card.price);
    same('Profit Target', card.target);
    same('Max Drawdown', card.drawdown);
    const bl = valueOf(ls, 'Leverage', b.at, to)?.match(/^(\d+)x$/);
    if (!bl || Number(bl[1]) !== card.leverage) fail(`${tag} : levier ${valueOf(ls, 'Leverage', b.at, to)} sur /crypto/rules et ${card.leverage}x sur /crypto`);
    if (rulesSplit && Number(rulesSplit[1]) !== card.split) fail(`${tag} : split ${card.split} % sur /crypto et ${rulesSplit[1]} % sur /crypto/rules`);
  });
  for (const c of list) {
    if (c.symbols.join(',') !== symbols.join(',')) fail(`Crypto ${c.size / 1000}K : symboles « ${c.symbols.join(', ')} » sur /crypto et « ${symbols.join(', ')} » sur /crypto/rules`);
  }
  return symbols;
}

/**
 * Leurs liens « Get Funded » : une taille par lien, la même liste que les cartes.
 */
function checkLinks(snapshot, list) {
  const sizes = (snapshot?.crypto?.links ?? [])
    .filter((h) => /[?&]type=crypto\b/.test(h))
    .map((h) => money(new URLSearchParams(h.slice(h.indexOf('?') + 1)).get('size')));
  if (sizes.join(',') !== list.map((c) => c.size).join(',')) {
    fail(`les liens « Get Funded » (${sizes.join(', ')}) ne parlent pas des mêmes comptes que les cartes (${list.map((c) => c.size).join(', ')})`);
  }
}

/**
 * Instantané -> le catalogue : les cartes recoupées et les symboles.
 */
export function tradersLaunchPerpsCatalogue(snapshot) {
  const list = cards(snapshot);
  const symbols = checkRules(snapshot, list);
  checkLinks(snapshot, list);
  return { cards: list, symbols };
}

/**
 * Instantané -> { programs, promo, pairs }, forme exacte de l'entrée traders-launch-perps de perps-firms.json.
 * Un programme par couple (objectif, drawdown) en % : « Crypto · 4% Max », « Crypto · 5% Max », « Crypto · 7.5% Max »
 * (le 11/12/2026, un compte chacun) ; `lines` : le drawdown en dollars, celui de leur carte. `promo` : le taux de
 * l'entrée précédente (option `promo`), sans fin ; null s'il n'y en a pas.
 */
export function tradersLaunchPerpsFromSnapshot(snapshot, { checkedOn = new Date().toISOString().slice(0, 10), promo = null } = {}) {
  const { cards: list, symbols } = tradersLaunchPerpsCatalogue(snapshot);
  const pctOff = Number.isFinite(promo?.discountPct) && promo.discountPct > 0 ? promo.discountPct : null;
  const discounted = (price) => (pctOff == null ? null : Math.round(price * (100 - pctOff)) / 100);
  const groups = new Map();
  for (const c of [...list].sort((a, b) => a.size - b.size)) {
    const key = `${pct(c.target, c.size)}|${pct(c.drawdown, c.size)}|${c.split}|${c.ddType}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(c);
  }
  const programs = [...groups.values()].map((cs) => {
    const first = cs[0];
    const dd = pct(first.drawdown, first.size);
    return {
      name: `${TL_PERPS_PROGRAM} · ${dd}% Max`,
      steps: '1 step',
      split: `${first.split}%`,
      profitTarget: `${pct(first.target, first.size)}%`,
      maxDrawdown: `${dd}%`,
      ddType: first.ddType,
      dailyLoss: 'None',
      note: '',
      plans: cs.map((c) => ({
        size: c.size,
        price: c.price,
        promoPrice: discounted(c.price),
        lines: [{ label: 'Max drawdown', value: usd(c.drawdown) }],
        note: planNote(c),
      })),
    };
  });
  const out = pctOff == null ? null : { code: TL_PERPS_CODE, discountPct: pctOff, endsAt: null, lastChecked: checkedOn };
  return { programs, promo: out, pairs: { count: symbols.length, title: symbols.join(' · ') } };
}

/**
 * La note d'un compte : seulement ce que sa carte écrit (leurs mots), rien d'ajouté.
 */
function planNote(c) {
  const parts = [];
  if (c.bestDay) parts.push(`best day ${c.bestDay.replace(/^Under/, 'under')}`);
  if (c.minDays != null) parts.push(`${c.minDays} trading days minimum`);
  parts.push('60 days to pass');
  const funded = [];
  if (c.buffer != null) funded.push(`payouts any day after the ${usd(c.buffer)} buffer`);
  funded.push('at least 1 trade a week');
  return `Evaluation: ${parts.join(', ')}. The drawdown is end of day, locks at the starting balance and resets daily at 4:00pm EST. Funded: ${funded.join(', ')}.`;
}

/**
 * Lit /crypto et /crypto/rules. Rend l'instantané que la fixture stocke : les lignes de texte visibles de chaque
 * page et les liens « Get Funded ». fetchText(url) -> texte ; par défaut fetch puis curl_cffi sur 403.
 */
export async function readTradersLaunchPerps({ fetchText = (url) => fetchPageText(url), now = () => new Date() } = {}) {
  const fetchedAt = now().toISOString();
  const crypto = String(await fetchText(TL_PERPS_SOURCE));
  const rules = String(await fetchText(TL_PERPS_RULES));
  return {
    source: TL_PERPS_SOURCE,
    fetchedAt,
    crypto: { url: TL_PERPS_SOURCE, lines: pageLines(crypto), links: signupLinks(crypto) },
    rules: { url: TL_PERPS_RULES, lines: pageLines(rules) },
  };
}
