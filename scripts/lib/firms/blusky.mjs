/**
 * BluSky (futures), lu sur deux pages de leur site.
 *
 * 1. Le CATALOGUE, sur l'API de leur checkout : la liste des produits que
 *    trader.blusky.pro/checkout affiche, publique (pas de session), en JSON.
 *
 *      GET https://blusky-f.tradetechsolutions.app/checkout/list/products_v2/
 *      -> [{ challenge_type: "Launch", products: [{ name: "LAUNCH 50K",
 *             variants: [{ account_size: "50K", price: "59", broker: "Tradovate",
 *                          has_subscription: true, ... }, ...],
 *             challenge: { steps, no_activation_fee, phases: [{ step: 1, target_profit_amount,
 *                          maximum_drawdown_amount, consistency, minis_limit, ... }] } }] }, ...]
 *
 *    Ce que l'API vend est le catalogue (chemin `{ programs }` de
 *    scripts/scrape-prop-firms.mjs) : un programme ou une taille qu'elle ajoute
 *    apparait sur le site, ce qu'elle ne vend plus en disparait (Angelo,
 *    21/10/2026 : « tant que y a sur leur site faut que ca sois sur nôtre site
 *    aussi » ; 28/11/2026 : « un plan que la firme ajoute n'apparaît pas tout
 *    seul sur le site. pourquoi?? »).
 *    Une variante par plateforme (Tradovate, Rithmic, WealthCharts...) : le prix
 *    est le meme sur toutes le 2026-11-28. Des prix qui different d'une
 *    plateforme a l'autre arretent la firme plutot que d'en choisir un.
 *    `has_subscription` donne le prix au mois (Launch, Propel) ou une fois
 *    (Orbit, Direct 2 Funded, Instant Funded). Les frais d'activation de Launch
 *    sont le produit « Activation Product » (groupe « No Type ») a la taille du
 *    compte ; `no_activation_fee` dit qu'il n'y en a pas (« Propel and Orbit
 *    plans have no launch fee », help.blusky.pro, Evaluation Rules, 28/11/2026).
 *    Les regles sont celles de la 1re phase, celles que le checkout affiche sous
 *    « PHASES & CONFIGURATIONS » (colonne EVAL, ou FUNDED pour un compte instant).
 *
 * 2. La page des plans, https://blusky.pro/ (« Pick the right plan for you ») :
 *    un tableau ecrit dans la page (`const skyData = { "50k": { launch:
 *    mkPlanSky({ profitGoal, evalStaticDrawdown, evalConsistency, micMin, ... }) } }`),
 *    lu sans l'executer. Il RECOUPE les regles du checkout. Les deux pages ne
 *    disent pas toujours la meme chose le 28/11/2026 : Propel 300K, checkout
 *    « $320,001 (6.67%) » / « $5,001 », page des plans et help center « $20,000 » /
 *    « $5,000 » ; contrats Propel 25K et 150K, checkout 2/25 et 1/15, page des
 *    plans et help center « 4 Mini / 40 Micros » et « 1 Mini / 10 Micros ».
 *    Quand elles se contredisent, la regle n'est PAS ecrite : le JSON garde sa
 *    valeur, le journal dit « sources BluSky en desaccord », et le controle des
 *    regles saute le champ, sans le compter comme un ecart (le coordinateur,
 *    28/11/2026). Aucune des deux n'est choisie.
 *
 * La note de chaque plan appartient au lecteur : les phrases du help center
 * (HAND_NOTES) puis les lots de 3 comptes que le checkout vend, relus chaque jour
 * (« Bundle of 3 accounts: 25% off, $224.25 per account. »). La perte journaliere
 * « (Soft) » du checkout donne dailyLossSoft.
 *
 * Une regle illisible = cle absente, jamais une valeur inventee
 * (scripts/lib/catalog-sync.mjs garde alors la regle ecrite a la main).
 * Le prix publie est celui paye avec JTNQ, le prix catalogue est barre (JTNQ_OFF).
 *
 * 3. Le 1er payout (help.blusky.pro, relu le 28/11/2026), `plan.payoutRules`
 *    (lib/best-deals.mjs). L'objet est rendu en entier, ou pas du tout : une page
 *    illisible ou deux pages qui se contredisent laissent la cle absente, le JSON
 *    garde la sienne, et le journal le dit. Ca ne rend pas la firme stale.
 */

import { fetchPageText } from '../cf-fetch.mjs';

export const BLUSKY_PRODUCTS_URL = 'https://blusky-f.tradetechsolutions.app/checkout/list/products_v2/';

/** La page des plans, dont le tableau recoupe les regles du checkout. */
export const BLUSKY_PLANS_URL = 'https://blusky.pro/';

/**
 * Les articles du help center dont sort `payoutRules`. Lus le 28/11/2026.
 * Launch / Propel / Orbit / Instant sont les pages nommees. simRules recoupe les
 * plafonds 7 jours de Launch et Propel, simPayouts et payouts le split et le
 * profit a montrer sur le compte Sim Funded, orbitPayouts les plafonds d'Orbit.
 */
export const BLUSKY_HELP = {
  launch: 'https://help.blusky.pro/en/articles/16300846-launch-plans-phases-rules-and-costs',
  propel: 'https://help.blusky.pro/en/articles/16300862-propel-plans-phases-rules-and-costs',
  orbit: 'https://help.blusky.pro/en/articles/16300866-orbit-plans-two-phases-faster-payouts',
  orbitPayouts: 'https://help.blusky.pro/en/articles/15756814-orbit-accounts-how-do-payouts-work',
  instant: 'https://help.blusky.pro/en/articles/16300869-instant-funding-direct-to-funded-and-instant-sim-funded',
  simRules: 'https://help.blusky.pro/en/articles/17297032-sim-funded-accounts-rules',
  simPayouts: 'https://help.blusky.pro/en/articles/12292284-sim-funded-payouts',
  payouts: 'https://help.blusky.pro/en/articles/12434429-payouts',
};

/**
 * challenge_type de l'API -> nom du programme dans public/data/prop-firms.json.
 * Un challenge_type absent d'ici est publie sous le nom que le checkout affiche.
 */
export const BLUSKY_PROGRAMS = {
  Launch: 'Launch',
  PROPEL: 'Propel',
  ORBIT: 'Orbit',
  'Direct 2 Funded': 'Direct 2 Funded',
  'Instant Funded': 'Instant Funded',
};

// Ce que le code JTNQ retire, plan par plan : visuel « One code. Every BluSky plan »
// envoye par leur CM a Angelo le 2026-10-27 (« Launch $10 off, Propel 30% off, Orbit
// 30% off, Instant Funded $300 off — use code JTNQ »). Direct 2 Funded n'y est pas : JTNQ
// teste sur leur verification de coupon le 2026-10-27 (« 20% off »), les 14 autres plans y
// donnent les remises du visuel. Le prix publie est celui paye avec JTNQ, le prix catalogue est barre.
// Un programme absent d'ici est publie a son prix catalogue, sans prix barre.
export const JTNQ_OFF = {
  Launch: { usd: 10 },
  Propel: { pct: 30 },
  Orbit: { pct: 30 },
  'Direct 2 Funded': { pct: 20 },
  'Instant Funded': { usd: 300 },
};

const withCode = (programName, list) => {
  const off = JTNQ_OFF[programName];
  if (!off) return { price: list, originalPrice: null };
  const price = off.usd != null ? list - off.usd : Math.round(list * (100 - off.pct)) / 100;
  return { price, originalPrice: list };
};

/** « 50K » -> 50000, « 3.5K » -> 3500. */
export function sizeOf(label) {
  const m = String(label).trim().match(/^([\d.]+)\s*K$/i);
  if (!m) throw new Error(`taille « ${label} » illisible`);
  return Math.round(parseFloat(m[1]) * 1000);
}

const sizeTag = (size) => `$${size / 1000}K`;

/** « 1 mini or 15 micros », le format du JSON. */
const contractsWords = (minis, micros) =>
  `${minis} ${minis === 1 ? 'mini' : 'minis'} or ${micros} ${micros === 1 ? 'micro' : 'micros'}`;

/** « 5 minis or 50 micros » / « 4 Mini / 40 Micros » -> [5, 50]. */
const contractsNums = (s) => (String(s).match(/\d+/g) ?? []).map(Number);

/** 55.00 -> « 55% », 0 -> « None » (Orbit : « Orbit Evaluations have no consistency »). */
const consistencyWords = (n) => (n === 0 ? 'None' : `${Number(n.toFixed(2))}%`);

/** Un montant de l'API (« 2000 », « 1000.50 ») -> nombre > 0, sinon null. */
const amount = (v) => {
  const n = Number(v);
  return v != null && v !== '' && Number.isFinite(n) && n > 0 ? n : null;
};

/** 224.25 -> « $224.25 », 300 -> « $300 ». */
const dollars = (n) =>
  `$${n.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;

// Ce que leur help center ecrit sur ces comptes et que ni le checkout ni blusky.pro ne portent en
// champ : les notes ecrites a la main dans le JSON a l'ajout de BluSky (623baf0, 27/10/2026), mot
// pour mot. help.blusky.pro, relu le 28/11/2026 : « Orbit Plans: Two Phases, Faster Payouts » (« the
// evaluation is valid for 30 days from purchase », « A reset does not extend that window ») ;
// « Instant Funding: Direct to Funded and Instant Sim Funded » (« 50% for 30 trading days, then
// 80% », « 80% », « 3 per rolling 10 trading days », « The trailing stops at $51,000 once your balance
// passes $53,000 »). La note appartient au lecteur depuis qu'elle porte aussi les lots du checkout :
// ces phrases vivent ici, plus dans le JSON. « Profit split … » ouvre la note : futures.ts
// (NOTE_SPLIT) en tire le split du compte. `all` vaut pour toutes les tailles du programme.
const HAND_NOTES = {
  Orbit: { all: '30 days to pass from purchase, a reset does not extend it.' },
  'Direct 2 Funded': {
    all: 'Profit split 50% for 30 trading days, then 80%. No more than 3 losing days in any 10 trading days.',
  },
  'Instant Funded': {
    all: 'Profit split 80%.',
    50000: 'The trailing drawdown stops at $51,000 once the balance passes $53,000.',
  },
};

/**
 * Les lots du checkout (« SELECT - BUNDLES », « 25% OFF », « $224.25 per account » le 28/11/2026),
 * en une phrase par lot : « Bundle of 3 accounts: 25% off, $224.25 per account. » Le prix par compte
 * est celui du checkout, calcule sur le prix catalogue. Des lots qui different d'une plateforme a
 * l'autre ne sont pas ecrits (note au journal).
 */
function bundleWords(product, tag, notes) {
  const shape = (b) => ({
    quantity: Number(b.quantity),
    type: b.discount_type,
    off: Number(b.effective_discount_value ?? b.discount_value),
    unit: Number(b.unit_price),
    before: Number(b.pre_discount_unit_price),
  });
  const sets = new Set(product.variants.map((v) => JSON.stringify((v.bundles ?? []).map(shape))));
  if (sets.size !== 1) {
    notes.push(`${tag}: lots differents selon la plateforme, non ecrits`);
    return [];
  }
  const words = [];
  for (const b of JSON.parse([...sets][0])) {
    if (!(b.quantity > 1) || !(b.unit > 0)) {
      notes.push(`${tag}: lot illisible, non ecrit`);
      continue;
    }
    const pct = Math.round(b.off * 10000) / 100;
    words.push(
      b.type === 'percentage' && pct > 0
        ? `Bundle of ${b.quantity} accounts: ${pct}% off, ${dollars(b.unit)} per account.`
        : `Bundle of ${b.quantity} accounts: ${dollars(b.unit)} per account${b.before > b.unit ? ` (was ${dollars(b.before)})` : ''}.`,
    );
  }
  return words;
}

/** La note d'un plan : les phrases du help center, puis les lots du checkout ; null s'il n'y a rien. */
function noteOf(programName, size, bundles) {
  const hand = HAND_NOTES[programName] ?? {};
  const parts = [hand.all, hand[size], ...bundles].filter(Boolean);
  return parts.length ? parts.join(' ') : null;
}

// Le drawdown, dans le vocabulaire du comparateur (futures.ts, DD_LABEL). Le checkout ecrit
// « End-of-day trailing » (EOD), « Static » (STATIC), « Trailing » (TRAILING) ; le compte
// Instant Sim Funded suit l'intraday (« $2,000 intraday trailing », help.blusky.pro, et
// tradovateTrailingMaxDrawdownMode « RealTime »).
function ddTypeOf(phase, challenge) {
  const t = phase.global_drawdown_type ?? challenge.global_drawdown_type;
  if (t === 'EOD') return 'EOD Trailing';
  if (t === 'STATIC') return 'Static';
  if (t === 'TRAILING' && phase.tradovateTrailingMaxDrawdownMode === 'RealTime') return 'Intraday';
  return undefined;
}

/* ------------------------------------------------------------------ */
/* Le checkout (catalogue, prix, regles de la 1re phase)                */
/* ------------------------------------------------------------------ */

/**
 * Les regles de la 1re phase d'un produit. Une cle absente = illisible (`unread` dit
 * laquelle), jamais une valeur devinee.
 */
function checkoutRules(product, type, tag, notes) {
  const challenge = product.challenge;
  const phase = [...(challenge.phases ?? [])].sort((a, b) => a.step - b.step)[0];
  const rules = {};
  const unread = [];
  if (!phase) return { rules, unread: ['profitTarget', 'maxDrawdown', 'consistency', 'contracts', 'dailyLoss'] };

  // Un compte instant n'a pas d'objectif (CLAUDE.md, 22/10/2026 : pas de profit target sur un compte instant).
  if (type === 'instant') rules.profitTarget = null;
  else if (amount(phase.target_profit_amount) != null) rules.profitTarget = amount(phase.target_profit_amount);
  else unread.push('profitTarget');

  const maxDd = amount(phase.maximum_drawdown_amount);
  if (maxDd != null) rules.maxDrawdown = maxDd;
  else unread.push('maxDrawdown');

  const dd = ddTypeOf(phase, challenge);
  if (dd) rules.ddType = dd;
  else notes.push(`${tag}: drawdown « ${phase.global_drawdown_type} » hors du vocabulaire du comparateur, non ecrit`);

  if (phase.check_daily_drawdown === false) {
    // Pas de perte journaliere : help.blusky.pro, tableaux « Phase 1 — Evaluation » de Launch et
    // Propel, « Daily loss limit: None » ; Orbit, « no daily loss limit in either phase » (28/11/2026).
    rules.dailyLoss = null;
  } else if (phase.check_daily_drawdown === true && amount(phase.daily_drawdown_amount) != null) {
    const daily = amount(phase.daily_drawdown_amount);
    if (maxDd != null && daily >= maxDd) {
      // Propel 300K le 28/11/2026 : « Daily Drawdown $20,001 (6.67%) (Soft) » au checkout pour une perte
      // max de $5,001, « Daily loss limit: None » dans leur help center. Une limite journaliere plus
      // grande que la perte max ne s'atteint jamais : non ecrite, le JSON garde la sienne.
      notes.push(
        `${tag}: sources BluSky en desaccord — perte journaliere du checkout ($${daily}) au-dessus de sa perte max ` +
          `($${maxDd}) : non ecrite (le JSON garde sa valeur)`,
      );
    } else {
      rules.dailyLoss = daily;
      // « (Soft) » a cote de la perte journaliere : leur checkout l'ecrit des que le challenge a
      // `soft_breach: true` (code de trader.blusky.pro, case "daily_drawdown", lu le 28/11/2026 ;
      // Direct 2 Funded « 57.14% (Soft) », Instant Funded « $1,000 (2%) (Soft) »).
      rules.dailyLossSoft = challenge.soft_breach === true;
    }
  } else {
    unread.push('dailyLoss');
  }

  const cons = Number(phase.consistency);
  if (phase.consistency != null && Number.isFinite(cons) && cons >= 0) rules.consistency = consistencyWords(cons);
  else unread.push('consistency');

  if (Number.isInteger(phase.minimum_trading_days) && phase.minimum_trading_days >= 0) {
    rules.minDays = phase.minimum_trading_days;
  }

  const minis = phase.minis_limit;
  const micros = phase.micros_limit;
  if (Number.isInteger(minis) && minis > 0 && Number.isInteger(micros) && micros > 0) {
    rules.contracts = contractsWords(minis, micros);
  } else {
    unread.push('contracts');
  }
  return { rules, unread };
}

/** Les frais d'activation par taille : le produit « Activation Product » du groupe « No Type ». */
function activationFees(list) {
  const bySize = new Map();
  for (const group of list) {
    for (const product of group.products ?? []) {
      if (!product.is_activation_product) continue;
      for (const v of product.variants ?? []) {
        const size = sizeOf(v.account_size);
        const price = Number(v.price);
        if (!Number.isFinite(price)) throw new Error(`frais d'activation ${v.account_size} : prix illisible`);
        if (!bySize.has(size)) bySize.set(size, new Set());
        bySize.get(size).add(price);
      }
    }
  }
  return bySize;
}

function activationFeeOf(product, size, fees) {
  if (product.challenge.no_activation_fee === true) return 0; // « 0: the firm says there is none » (futures.ts)
  const own = new Set(product.variants.map((v) => v.activation_fee).filter((f) => f != null).map(Number));
  if (own.size > 1) throw new Error(`${product.name}: frais d'activation differents selon la plateforme (${[...own]})`);
  if (own.size === 1) return [...own][0];
  const prices = fees.get(size);
  if (!prices) throw new Error(`${product.name}: frais d'activation dus, mais aucun « Activation Product » a ${sizeTag(size)}`);
  if (prices.size !== 1) throw new Error(`${product.name}: frais d'activation differents selon la plateforme (${[...prices]})`);
  return [...prices][0];
}

/* ------------------------------------------------------------------ */
/* La page des plans de blusky.pro (recoupement)                        */
/* ------------------------------------------------------------------ */

/** Les modes du tableau de blusky.pro -> programme du JSON. « instant » : par taille, voir plus bas. */
const PLANS_PAGE_MODES = { launch: 'Launch', premium: 'Propel', orbit: 'Orbit' };

/** Les arguments d'un `mkPlanSky({ cle: "texte", cle: 123, ... })`, sans executer la page. */
function argsOf(text) {
  const args = {};
  for (const m of text.matchAll(/(\w+)\s*:\s*("(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?)/g)) {
    args[m[1]] = m[2].startsWith('"') ? JSON.parse(m[2]) : Number(m[2]);
  }
  return args;
}

/**
 * Le tableau des plans de blusky.pro : [{ mode, size, args }].
 * @throws  quand la page n'a plus ce tableau (la recoupe des regles serait impossible)
 */
export function plansPageEntries(html) {
  const page = String(html ?? '');
  const start = page.indexOf('const skyData = {');
  if (start === -1) throw new Error(`${BLUSKY_PLANS_URL} : tableau des plans (skyData) introuvable, la page a change`);
  const end = page.indexOf('};', start);
  const block = page.slice(start, end === -1 ? undefined : end);
  const entries = [];
  let size = null;
  for (const m of block.matchAll(/"([\d.]+k)"\s*:\s*\{|"(\w+)"\s*:\s*mkPlanSky\(\{([^}]*)\}\)/gi)) {
    if (m[1]) {
      size = sizeOf(m[1]);
      continue;
    }
    if (size != null) entries.push({ mode: m[2], size, args: argsOf(m[3]) });
  }
  if (!entries.length) throw new Error(`${BLUSKY_PLANS_URL} : aucun plan lisible dans le tableau des plans`);
  return entries;
}

const isNA = (v) => typeof v === 'string' && /^n\/?a$/i.test(v.trim());

/** « $2,000 Trailing (EOD) » / « $1,000 Static » / « $2,000 (intraday) » -> { amount, type }. */
function pageDrawdown(text) {
  if (typeof text !== 'string' || isNA(text)) return {};
  const m = text.match(/\$\s*([\d,]+(?:\.\d+)?)/);
  const out = {};
  if (m) out.amount = Number(m[1].replace(/,/g, ''));
  if (/trailing\s*\(eod\)/i.test(text)) out.type = 'EOD Trailing';
  else if (/\bstatic\b/i.test(text)) out.type = 'Static';
  else if (/intraday/i.test(text)) out.type = 'Intraday';
  return out;
}

/**
 * Les regles qu'une ligne du tableau AFFICHE pour son mode. Launch / Propel / Orbit : la carte
 * « Evaluation » (Profit Goal, Consistency, Drawdown), les frais « At Launch » et les contrats ;
 * la ligne « Daily Loss Limit » de cette carte ne s'affiche que pour un mode « static » qui n'est
 * plus vendu, elle n'est pas lue. Instant : seule la carte « Funded » s'affiche (Trailing
 * Drawdown, Daily Loss Limit, Consistency), pas d'objectif.
 */
function pageRules({ mode, args }) {
  const instant = mode === 'instant';
  const r = {};
  if (!instant && Number.isFinite(args.profitGoal)) r.profitTarget = args.profitGoal;
  const dd = pageDrawdown(args.evalStaticDrawdown);
  if (dd.amount != null) r.maxDrawdown = dd.amount;
  if (dd.type) r.ddType = dd.type;
  if (typeof args.evalConsistency === 'number') r.consistency = consistencyWords(args.evalConsistency);
  else if (isNA(args.evalConsistency)) r.consistency = 'None';
  const c = contractsNums(args.micMin);
  if (/mini/i.test(args.micMin ?? '') && c.length === 2) r.contracts = contractsWords(c[0], c[1]);
  if (instant && typeof args.dailyLossLimit === 'string') {
    const m = args.dailyLossLimit.match(/\$\s*([\d,]+)/);
    if (isNA(args.dailyLossLimit)) r.dailyLoss = null;
    else if (m) r.dailyLoss = Number(m[1].replace(/,/g, ''));
  }
  if (!instant && Number.isFinite(args.atLaunch)) r.activationFee = args.atLaunch;
  return r;
}

/** Deux lectures d'une meme regle disent-elles la meme chose ? */
function same(field, a, b) {
  if (field === 'contracts') return JSON.stringify(contractsNums(a)) === JSON.stringify(contractsNums(b));
  return a === b;
}

/** Les champs que les deux pages peuvent dire, dans l'ordre du journal. */
const CROSS_CHECKED = ['profitTarget', 'maxDrawdown', 'ddType', 'dailyLoss', 'consistency', 'contracts', 'activationFee'];

/* ------------------------------------------------------------------ */
/* 1er payout (help.blusky.pro, 28/11/2026)                              */
/* ------------------------------------------------------------------ */

// Citations, phrases exactes des pages ci-dessus, lues le 28/11/2026.
//
// Launch et Propel, phase 3 « Sim Funded » (meme phrase sur les deux articles) :
// « Payouts can be requested daily, Monday to Friday, on any balance above your
// starting balance. » Le tableau donne Starting balance, Payout minimum, 7-day
// payout cap. Le starting balance est le profit target de la phase 2 « Buffer
// Zone » (« Only the target or profit goal of the buffer account is transferrable
// to Sim Funded »). Ce montant n'est pas le profit du compte funded : il devient
// son solde de depart, et seul ce qui est au-dessus se retire. C'est un objectif de
// plus entre l'evaluation et le compte payable : il va dans `stageTarget`
// (lib/best-deals.mjs), ni dans `buffer` (rien ne reste a garder au-dessus du solde
// de depart) ni dans `profitBeforePayout`.
// « To qualify your Sim Funded for payouts, you must be above your initial
// starting balance by $500. » (Sim Funded Payouts) → profitBeforePayout 500.
// « There are NO minimum days to trade to request your first payout » → minDays 0.
// « All payouts are 90% Trader / 10% BluSky » sauf Instant (80) et Direct (50
// pendant 30 jours) → split 90. La consistency 34 % (21 % sur Propel 300K) est
// celle de la Buffer Zone (« 34% consistency applies in the BluLive/Buffer Zone —
// 21% on 300K accounts »), pas celle du payout Sim Funded : la cle `consistency`
// reste absente. Le checkout met 0 sur la phase Funded ; la page d'aide ne dit
// pas « no consistency », donc pas de null non plus.
//
// Orbit, « Phase 2 — Sim Funded » : « Payouts unlock above » moins le starting
// balance = « Locks in after … net profit » → profitBeforePayout. « A 40%
// consistency rule applies while Sim Funded » → consistency 40. « with a 90%
// profit split » → split 90. « every three trading days » ne rentre pas dans
// minDays : Sim Funded Payouts dit qu'il n'y a pas de minimum de jours pour le
// 1er payout, y compris « after Buffer Stage and Orbit Evaluation ». Les deux
// phrases ne donnent pas le meme chiffre, la cle reste absente.
//
// Instant, tableau « The two plans side by side » : consistency 21 %, weekly
// payout cap, « Profit split 50% for 30 trading days, then 80% » (1er payout =
// 50) et « 80% ». « on any balance above $53,000 » sur un compte de $50,000 →
// profitBeforePayout 3000. Direct, « Payouts on balance above $3,500 » pour un
// compte de $3,500 : pas de profit en dollars, cle absente. Le minimum de $500
// n'est pas ecrit sur cette page : minPayout absent (pas repris des autres
// programmes).

const PAYOUT_KEY_ORDER = [
  'fundedDrawdown',
  'stageTarget',
  'profitBeforePayout',
  'buffer',
  'minPayout',
  'maxPayout',
  'minDays',
  'winningDays',
  'consistency',
  'split',
];

const packPayout = (fields) => {
  const out = {};
  for (const key of PAYOUT_KEY_ORDER) if (fields[key] !== undefined) out[key] = fields[key];
  return out;
};

const plain = (text) =>
  String(text ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/\s+/g, ' ')
    .trim();

/** Un article Intercom : HTML de la page, ou { title, blocks } deja extrait. null si illisible. */
export function helpArticle(input) {
  if (input == null) return null;
  if (typeof input === 'object' && Array.isArray(input.blocks) && input.blocks.length) {
    return { title: input.title ?? '', blocks: input.blocks };
  }
  if (typeof input !== 'string') return null;
  const m = input.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/);
  if (!m) return null;
  try {
    const article = JSON.parse(m[1])?.props?.pageProps?.articleContent;
    if (!article?.blocks?.length) return null;
    return { title: article.title ?? '', blocks: article.blocks };
  } catch {
    return null;
  }
}

const cellText = (cell) => plain((cell?.content ?? []).map((part) => part.text || '').join(' '));

/** Paragraphes et tableaux d'un article, avec le titre de section qui les precede. */
function helpDoc(article) {
  const paras = [];
  const tables = [];
  let section = '';
  for (const block of article.blocks) {
    if (block.type === 'heading' || block.type === 'subheading') section = plain(block.text);
    else if (block.type === 'paragraph' || block.type === 'unorderedNestedList' || block.type === 'orderedNestedList') {
      const text = plain(block.text);
      if (text) paras.push({ section, text });
    } else if (block.type === 'table') {
      tables.push({ section, grid: (block.rows ?? []).map((row) => (row.cells ?? []).map(cellText)) });
    }
  }
  return { title: article.title, paras, tables, text: paras.map((p) => p.text).join('\n') };
}

const money = (text) => {
  const m = plain(text).match(/\$\s*-?\s*([\d,]+(?:\.\d+)?)/);
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
};

/** « 50K », « 150K Static », « $50,000 », « $3,500 ». */
function sizeFrom(text) {
  const t = plain(text);
  const k = t.match(/([\d.]+)\s*K\b/i);
  if (k) return Math.round(parseFloat(k[1]) * 1000);
  const d = t.match(/\$\s*([\d,]+(?:\.\d+)?)/);
  if (!d) return null;
  const n = Number(d[1].replace(/,/g, ''));
  return n === 3500 || n % 1000 === 0 ? n : null;
}

function asRecords(grid) {
  const headers = grid[0] ?? [];
  return grid.slice(1).map((row) => {
    const rec = {};
    headers.forEach((header, i) => {
      if (header) rec[header] = row[i] ?? '';
    });
    return rec;
  });
}

function tableRecords(doc, sectionRe, header) {
  const table = doc.tables.find((t) => sectionRe.test(t.section) && t.grid[0]?.includes(header));
  return table ? asRecords(table.grid) : null;
}

/** « 21% » → 21, « None » → null (la firme dit qu'il n'y en a pas), illisible → undefined. */
function percent(text) {
  const t = plain(text);
  if (/^none$/i.test(t)) return null;
  const m = t.match(/^(\d+(?:\.\d+)?)\s*%$/);
  return m ? Number(m[1]) : undefined;
}

/**
 * « All payouts are (now) 90% Trader / 10% BluSky … Instant Sim Funded accounts
 * (80% Trader … Direct to Funded accounts (50% Trader … for the first 30 trading days ».
 * null si la phrase n'est pas la.
 */
function splitSentence(text) {
  const standard = text.match(/All payouts are(?: now)? (\d+)% Trader\s*\/\s*\d+% BluSky/);
  const instant = text.match(/Instant Sim Funded accounts \((\d+)% Trader/);
  const direct = text.match(/Direct to Funded accounts \((\d+)% Trader[^)]*first 30 trading days/);
  if (!standard || !instant || !direct) return null;
  return { standard: Number(standard[1]), instant: Number(instant[1]), direct: Number(direct[1]) };
}

const unreadNote = (key) =>
  `page d'aide illisible (${BLUSKY_HELP[key]}) : payoutRules non relu (le JSON garde sa valeur)`;

const disagreeNote = (program, size, why) =>
  `${program} ${sizeTag(size)}: sources BluSky en desaccord — ${why} ; payoutRules non ecrit (le JSON garde sa valeur)`;

/** Plafonds 7 jours de « Sim Funded Payout Limits ». null si le tableau n'est plus la. */
function simRuleCaps(doc) {
  const rows = tableRecords(doc, /Payout Limits/, '7-Day Payout Cap');
  if (!rows) return null;
  const caps = new Map();
  for (const row of rows) {
    const size = sizeFrom(row.Account);
    const cap = money(row['7-Day Payout Cap']);
    if (size && cap != null) caps.set(size, cap);
  }
  return caps.size ? caps : null;
}

/** « 50K SFA -> Maximum 7-Day Payout Cap: $2,000 ». null si la liste n'est plus la. */
function orbitPayoutCaps(doc) {
  const caps = new Map();
  for (const m of doc.text.matchAll(/(\d+)\s*K\s*SFA\s*(?:->|→)\s*Maximum 7-Day Payout Cap:\s*\$([\d,]+)/gi)) {
    caps.set(Number(m[1]) * 1000, Number(m[2].replace(/,/g, '')));
  }
  return caps.size ? caps : null;
}

/**
 * Launch et Propel : trois phases, le payout est sur la phase Sim Funded.
 * @returns {Record<number, object>} les tailles dont les deux pages disent la meme chose
 */
function evalFamilyPayouts(doc, program, caps, aboveBy500, noMinDays, split, notes) {
  const out = {};
  const buffer = tableRecords(doc, /Buffer/, 'Profit target');
  const funded = tableRecords(doc, /Sim Funded/, 'Starting balance');
  if (!buffer || !funded || !/on any balance above your starting balance/i.test(doc.text)) {
    notes.push(unreadNote(program === 'Launch' ? 'launch' : 'propel'));
    return out;
  }
  if (!aboveBy500 || !noMinDays || split == null) return out;
  const targetOf = new Map();
  for (const row of buffer) {
    const size = sizeFrom(row['Account size']);
    const target = money(row['Profit target']);
    if (size && target != null) targetOf.set(size, target);
  }
  for (const row of funded) {
    const size = sizeFrom(row['Account size']);
    const starting = money(row['Starting balance']);
    const minPayout = money(row['Payout minimum']);
    const maxPayout = money(row['7-day payout cap']);
    if (!size || starting == null || minPayout == null || maxPayout == null) {
      notes.push(unreadNote(program === 'Launch' ? 'launch' : 'propel'));
      continue;
    }
    if (targetOf.get(size) !== starting) {
      notes.push(
        disagreeNote(
          program,
          size,
          `objectif Buffer ${targetOf.get(size) ?? 'absent'} et starting balance Sim Funded ${starting}`,
        ),
      );
      continue;
    }
    if (caps?.has(size) && caps.get(size) !== maxPayout) {
      notes.push(
        disagreeNote(program, size, `plafond 7 jours : article ${maxPayout}, Sim Funded Accounts Rules ${caps.get(size)}`),
      );
      continue;
    }
    if (minPayout !== 500) {
      notes.push(disagreeNote(program, size, `payout minimum ${minPayout}, Sim Funded Payouts exige $500 au-dessus du solde`));
      continue;
    }
    out[size] = packPayout({
      // Le profit a montrer sur le compte Sim Funded, pas l'objectif de la Buffer Zone.
      profitBeforePayout: 500,
      stageTarget: starting,
      minPayout,
      maxPayout,
      minDays: 0,
      split,
    });
  }
  return out;
}

/** Orbit : deux phases, le payout se debloque au-dessus d'un solde. */
function orbitPayouts(doc, caps, split, notes) {
  const out = {};
  const rows = tableRecords(doc, /Sim Funded/, 'Payouts unlock above');
  if (
    !rows ||
    !/40% consistency rule applies while Sim Funded/i.test(doc.text) ||
    !/90% profit split/i.test(doc.text)
  ) {
    notes.push(unreadNote('orbit'));
    return out;
  }
  if (split != null && split !== 90) {
    notes.push('Orbit: sources BluSky en desaccord — split 90% sur l article Orbit, autre part ' + split + ' ; payoutRules non ecrit');
    return out;
  }
  for (const row of rows) {
    const size = sizeFrom(row['Account size']);
    const starting = money(row['Starting balance']);
    const unlock = money(row['Payouts unlock above']);
    const lock = money(row['Locks in after']);
    const minPayout = money(row['Payout minimum']);
    const maxPayout = money(row['7-day payout cap']);
    if (!size || starting == null || unlock == null || lock == null || minPayout == null || maxPayout == null) {
      notes.push(unreadNote('orbit'));
      continue;
    }
    const profit = unlock - starting;
    if (profit !== lock || profit <= 0) {
      notes.push(disagreeNote('Orbit', size, `Payouts unlock above ${unlock} moins ${starting} contre Locks in after ${lock}`));
      continue;
    }
    if (caps?.has(size) && caps.get(size) !== maxPayout) {
      notes.push(disagreeNote('Orbit', size, `plafond 7 jours : article ${maxPayout}, page payouts Orbit ${caps.get(size)}`));
      continue;
    }
    out[size] = packPayout({ profitBeforePayout: profit, minPayout, maxPayout, consistency: 40, split: 90 });
  }
  return out;
}

/** Direct to Funded et Instant Sim Funded : le tableau en colonnes. */
function instantPayouts(doc, splitFromPayouts, notes) {
  const out = { 'Direct 2 Funded': {}, 'Instant Funded': {} };
  const table = doc.tables.find((t) => t.grid[0]?.includes('Direct to Funded') && t.grid[0]?.includes('Instant Sim Funded'));
  if (!table) {
    notes.push(unreadNote('instant'));
    return out;
  }
  const names = table.grid[0].slice(1);
  const columns = names.map(() => ({}));
  for (const row of table.grid.slice(1)) {
    names.forEach((_, i) => {
      if (row[0]) columns[i][row[0]] = row[i + 1] ?? '';
    });
  }
  const everyDay = /Payouts are available every day, Monday to Friday, on any balance above \$53,000, up to \$2,500 in any 7-day window/i.test(
    doc.text,
  );
  const programs = [
    ['Direct to Funded', 'Direct 2 Funded'],
    ['Instant Sim Funded', 'Instant Funded'],
  ];
  for (const [column, program] of programs) {
    const i = names.indexOf(column);
    const fields = i === -1 ? null : columns[i];
    if (!fields) {
      notes.push(unreadNote('instant'));
      continue;
    }
    const size = money(fields['Account size']);
    const above = money(fields['Payouts on balance above']);
    const maxPayout = money(fields['Weekly payout cap']);
    const consistency = percent(fields.Consistency);
    const splitText = plain(fields['Profit split']);
    let split;
    if (/^80%$/.test(splitText)) split = 80;
    else if (/50%\s*for 30 trading days,\s*then\s*80%/i.test(splitText)) split = 50;
    if (!size || above == null || maxPayout == null || consistency === undefined || split == null) {
      notes.push(unreadNote('instant'));
      continue;
    }
    const expected = program === 'Instant Funded' ? splitFromPayouts?.instant : splitFromPayouts?.direct;
    if (expected != null && expected !== split) {
      notes.push(disagreeNote(program, size, `split ${split}% sur l article Instant, ${expected}% sur Payouts`));
      continue;
    }
    if (program === 'Instant Funded' && everyDay && maxPayout !== 2500) {
      notes.push(disagreeNote(program, size, `plafond ${maxPayout}, la phrase dit up to $2,500 in any 7-day window`));
      continue;
    }
    const rules = { maxPayout, consistency, split };
    // Au-dessus de la taille du compte : le profit a montrer. Egal a la taille : la page
    // ne donne pas un profit en dollars (« above $3,500 » pour un compte de $3,500).
    if (above > size) rules.profitBeforePayout = above - size;
    if (program === 'Instant Funded' && everyDay) rules.minDays = 0;
    if (size) out[program][size] = packPayout(rules);
  }
  return out;
}

/**
 * `payoutRules` par programme et par taille, lu sur les articles du help center.
 * Une page absente ou illisible : la cle n'est pas rendue pour les programmes qui
 * en dependent, et `notes` porte la ligne du journal. Jamais d'objet partiel
 * bricole a la place d'une page qui ne se lit pas.
 *
 * @param {Record<string, string | {title?: string, blocks: object[]} | null>} articles
 * @returns {{ rules: Record<string, Record<number, object>>, notes: string[] }}
 */
export function bluskyPayoutRules(articles) {
  const notes = [];
  const rules = {};
  const docOf = (key) => {
    const article = helpArticle(articles?.[key]);
    if (!article) {
      notes.push(unreadNote(key));
      return null;
    }
    return helpDoc(article);
  };

  const simPayouts = docOf('simPayouts');
  const payoutPage = docOf('payouts');
  const fromSim = simPayouts ? splitSentence(simPayouts.text) : null;
  const fromPayouts = payoutPage ? splitSentence(payoutPage.text) : null;
  const splitConflict = !!(fromSim && fromPayouts && JSON.stringify(fromSim) !== JSON.stringify(fromPayouts));
  const split = splitConflict ? null : (fromSim ?? fromPayouts);
  if (splitConflict) {
    notes.push(
      'sources BluSky en desaccord — split Sim Funded Payouts ' +
        JSON.stringify(fromSim) +
        ', Payouts ' +
        JSON.stringify(fromPayouts) +
        ' ; payoutRules non ecrit (le JSON garde sa valeur)',
    );
  }
  const aboveBy500 = !!simPayouts && /above your initial starting balance by \$500/i.test(simPayouts.text);
  const noMinDays = !!simPayouts && /NO minimum days to trade to request your first payout/i.test(simPayouts.text);
  if (simPayouts && (!aboveBy500 || !noMinDays || !fromSim)) {
    notes.push(unreadNote('simPayouts'));
  }

  const simRules = docOf('simRules');
  const caps = simRules ? simRuleCaps(simRules) : null;
  if (simRules && !caps) notes.push(unreadNote('simRules'));

  const launch = docOf('launch');
  if (!splitConflict && launch && caps && split?.standard != null && aboveBy500 && noMinDays) {
    rules.Launch = evalFamilyPayouts(launch, 'Launch', caps, aboveBy500, noMinDays, split.standard, notes);
  }
  const propel = docOf('propel');
  if (!splitConflict && propel && caps && split?.standard != null && aboveBy500 && noMinDays) {
    rules.Propel = evalFamilyPayouts(propel, 'Propel', caps, aboveBy500, noMinDays, split.standard, notes);
  }

  const orbit = docOf('orbit');
  const orbitPay = docOf('orbitPayouts');
  const orbitCaps = orbitPay ? orbitPayoutCaps(orbitPay) : null;
  if (orbitPay && !orbitCaps) notes.push(unreadNote('orbitPayouts'));
  if (!splitConflict && orbit && orbitCaps) {
    rules.Orbit = orbitPayouts(orbit, orbitCaps, split?.standard ?? null, notes);
    if (rules.Orbit && simPayouts && /every three trading days/i.test(orbit.text) && noMinDays) {
      notes.push(
        'Orbit: « every three trading days » et « NO minimum days to trade to request your first payout » ne donnent pas le meme minDays ; cle absente',
      );
    }
  }

  const instant = docOf('instant');
  if (!splitConflict && instant) {
    const instantRules = instantPayouts(instant, split, notes);
    Object.assign(rules, instantRules);
  }

  return { rules, notes };
}

/* ------------------------------------------------------------------ */
/* Lecture complete                                                      */
/* ------------------------------------------------------------------ */

/**
 * Le catalogue BluSky, ses regles recoupees, et ce que le controle des regles compare.
 *
 * @param {Array} list  le JSON de l'API du checkout
 * @param {string} plansHtml  la page https://blusky.pro/
 * @param {Record<string, string | {blocks: object[]} | null> | null} [helpArticles]
 *   les articles de BLUSKY_HELP. Absents : payoutRules n'est pas rendu (les tests du
 *   catalogue, et une synchro dont le help center ne repond pas).
 * @returns {{
 *   programs: Array<{name: string, type: 'eval'|'instant', priceType: 'monthly'|'one-time', plans: object[]}>,
 *   rules: Array<{programName: string, size: number, rules: object}>,
 *   notes: string[],
 * }}
 *   `programs` pour syncCatalog() ; `rules` pour scripts/check-rule-drift.mjs (sans le champ
 *   quand les deux pages se contredisent, `{ broken }` quand rien n'est lisible) ;
 *   `notes` pour le journal de la synchro.
 * @throws  quand un prix, une taille ou des frais d'activation ne se lisent pas, ou que la page
 *          des plans n'a plus son tableau
 */
export function readBluSky(list, plansHtml, helpArticles = null) {
  if (!Array.isArray(list) || list.length === 0) throw new Error(`${BLUSKY_PRODUCTS_URL} : aucune liste de produits`);
  const page = plansPageEntries(plansHtml);
  const fees = activationFees(list);
  const notes = [];
  const programs = [];
  const rules = [];
  const read = []; // { programName, type, size, product } pour la recoupe des comptes instant

  for (const group of list) {
    const products = (group.products ?? []).filter((p) => {
      if (p.is_activation_product) return false; // « No Type » = les frais de Launch, pas un compte
      if (!p.challenge) {
        notes.push(`${p.name}: produit sans challenge, pas un compte, ignore`);
        return false;
      }
      if (p.challenge.archived || p.challenge.is_free_trial) {
        notes.push(`${p.name}: ${p.challenge.archived ? 'archive' : 'essai gratuit'}, pas vendu, ignore`);
        return false;
      }
      return true;
    });
    if (!products.length) continue;
    const name = BLUSKY_PROGRAMS[group.challenge_type] ?? String(group.challenge_type ?? '').trim();
    if (!name) throw new Error('un groupe de produits sans challenge_type');
    if (!BLUSKY_PROGRAMS[group.challenge_type]) notes.push(`programme « ${name} » inconnu jusqu'ici, publie sous son nom du checkout`);

    const kinds = new Set(products.map((p) => (p.challenge.steps === 0 ? 'instant' : 'eval')));
    const subs = new Set(products.flatMap((p) => p.variants.map((v) => v.has_subscription)));
    if (kinds.size !== 1) throw new Error(`${name}: comptes instant et evaluations dans le meme programme`);
    if (subs.size !== 1 || ![...subs].every((s) => typeof s === 'boolean')) {
      throw new Error(`${name}: abonnement et achat unique melanges, ou illisibles`);
    }
    const program = {
      name,
      type: [...kinds][0],
      priceType: [...subs][0] ? 'monthly' : 'one-time',
      plans: [],
    };

    for (const product of products) {
      const prices = new Set(product.variants.map((v) => Number(v.price)));
      if (prices.size !== 1) throw new Error(`${product.name}: prix differents selon la plateforme (${[...prices]})`);
      const sizes = new Set(product.variants.map((v) => sizeOf(v.account_size)));
      if (sizes.size !== 1) throw new Error(`${product.name}: plusieurs tailles dans un produit`);
      const listPrice = [...prices][0];
      if (!Number.isFinite(listPrice)) throw new Error(`${product.name}: prix illisible`);
      const size = [...sizes][0];
      if (program.plans.some((p) => p.size === size)) throw new Error(`${name}: deux produits a ${sizeTag(size)}`);
      program.plans.push({
        size,
        ...withCode(name, listPrice),
        activationFee: activationFeeOf(product, size, fees),
      });
      read.push({ programName: name, type: program.type, size, product });
    }
    programs.push(program);
  }

  // La ligne du tableau de blusky.pro qui decrit un compte du checkout. Un compte instant se
  // retrouve par sa taille, seulement si un seul compte instant a cette taille.
  const pageFor = ({ programName, type, size }) => {
    const mode =
      type === 'instant' ? 'instant' : Object.keys(PLANS_PAGE_MODES).find((k) => PLANS_PAGE_MODES[k] === programName);
    if (!mode) return null;
    if (type === 'instant' && read.filter((r) => r.type === 'instant' && r.size === size).length !== 1) return null;
    const rows = page.filter((e) => e.mode === mode && e.size === size);
    return rows.length === 1 ? pageRules(rows[0]) : null;
  };

  for (const r of read) {
    const plan = programs.find((p) => p.name === r.programName).plans.find((p) => p.size === r.size);
    const tag = `${r.programName} ${sizeTag(r.size)}`;
    const checkout = checkoutRules(r.product, r.type, tag, notes);
    const shown = pageFor(r) ?? {};
    const published = {};
    for (const field of CROSS_CHECKED) {
      const a = field === 'activationFee' ? plan.activationFee : checkout.rules[field];
      const b = shown[field];
      if (a !== undefined && b !== undefined && !same(field, a, b)) {
        // Ni ecrit ni compare : le JSON garde sa valeur, le controle des regles saute le champ.
        notes.push(
          `${tag}: sources BluSky en desaccord — ${field} : checkout ${JSON.stringify(a)}, ` +
            `blusky.pro ${JSON.stringify(b)} ; non ecrit (le JSON garde sa valeur)`,
        );
        delete plan[field];
        continue;
      }
      const v = a !== undefined ? a : b;
      if (v === undefined) {
        if (checkout.unread.includes(field)) published[field] = { broken: `checkout : ${field} illisible` };
        continue;
      }
      plan[field] = v;
      published[field] = v;
    }
    // Soft seulement a cote d'une perte journaliere ecrite.
    if (typeof plan.dailyLoss === 'number' && checkout.rules.dailyLossSoft !== undefined) {
      plan.dailyLossSoft = checkout.rules.dailyLossSoft;
    }
    if (checkout.rules.minDays !== undefined) plan.minDays = checkout.rules.minDays;
    plan.note = noteOf(r.programName, r.size, bundleWords(r.product, tag, notes));
    rules.push({
      programName: r.programName,
      size: r.size,
      rules: Object.fromEntries(
        ['profitTarget', 'maxDrawdown', 'dailyLoss', 'consistency', 'contracts']
          .filter((f) => published[f] !== undefined)
          .map((f) => [f, published[f]]),
      ),
    });
  }

  if (helpArticles) {
    const payouts = bluskyPayoutRules(helpArticles);
    notes.push(...payouts.notes);
    for (const program of programs) {
      const bySize = payouts.rules[program.name];
      if (!bySize) continue;
      for (const plan of program.plans) {
        if (bySize[plan.size]) plan.payoutRules = bySize[plan.size];
      }
    }
  }

  return { programs, rules, notes };
}

const HELP_HEADERS = {
  'user-agent':
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
  accept: 'text/html,application/xhtml+xml',
};

/** Les articles du help center. Une page qui echoue vaut null : le catalogue, lui, continue. */
async function fetchHelpArticles(pageText) {
  const articles = {};
  await Promise.all(
    Object.keys(BLUSKY_HELP).map(async (key) => {
      try {
        articles[key] = await pageText(BLUSKY_HELP[key], { headers: HELP_HEADERS });
      } catch {
        articles[key] = null;
      }
    }),
  );
  return articles;
}

/** Lit l'API du checkout, la page des plans, et les articles de payout. Une page d'aide illisible ne jette pas. */
export async function fetchBluSky({ fetchImpl = fetch, pageText = fetchPageText } = {}) {
  const res = await fetchImpl(BLUSKY_PRODUCTS_URL, { headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${BLUSKY_PRODUCTS_URL}`);
  const list = await res.json();
  const html = await pageText(BLUSKY_PLANS_URL, { headers: HELP_HEADERS });
  const help = await fetchHelpArticles(pageText);
  return readBluSky(list, html, help);
}
