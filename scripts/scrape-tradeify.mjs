#!/usr/bin/env node
/**
 * Relecture quotidienne de Tradeify pour le comparateur (public/data/compare-extra-firms.json).
 *
 * Demande d'Angelo, 01/11/2026, sur le code public GEMS qui expirait le soir même :
 * « quand c'est expiré check tous les jours jusqu'à ce qu'il y ait le bon code ».
 *
 * tradeify.co répond 200 à un simple fetch avec un User-Agent navigateur. Les cartes de prix
 * sont dessinées par leur JS à partir d'objets écrits dans le HTML :
 *   const GrowthData / SelectData / LightningData / InterMiamiData = [{ name, isVisible, broker:
 *     [{ broker_name, account_size: [{ name: '25K', price: 99, couponCode: 'growth', showFraction:
 *     false, ... }] }] }]
 *   const couponDetails = { default_code: ['GEMS', 30], growth: ['GEMS', 30], ... }
 *   const couponInfo = { lastDay: '31', month: 'OCTOBER', time: '11:59PM EST', monthlyCode: 'GEMS' }
 * Prix affiché = formatPriceValue(price × (100 − remise) / 100), barré = price ; remise 0 = ni
 * code ni prix barré (leur getDiscountValue). Une plateforme (Tradovate, WealthCharts, Tradesea)
 * dont les prix diffèrent arrête la relecture plutôt que d'en choisir une. Les lignes en
 * commentaire (« // broker_name: "WealthCharts" » dans InterMiamiData, le 19/11/2026) ne sont pas
 * en vente : ignorées.
 *
 * Met à jour, pour Tradeify seulement : promo (libellé, code, date de fin si affichée), code, les
 * prix (price / originalPrice) et lastChecked. 12 prix de base, toujours exigés : Growth, Select,
 * Lightning × 25K/50K/100K/150K. En plus, relus quand ils sont en vente : Select 300K (is300visible)
 * et Inter Miami 10K/25K/50K (programme « Limited Edition », isMiamivisible, ajouté le 19/11/2026 :
 * le site reprend tout ce que la firme publie, CLAUDE.md 21/10/2026). Chaque compte du JSON doit
 * être relu : avec le JSON actuel, 16 prix.
 * Règles de risque de chaque plan (profitTarget, maxDrawdown, dailyLoss, contracts) relues sur leurs
 * cartes depuis le 28/11/2026 (tradeifyCardRules ; le Lightning 100K affichait 4 000 $ / 2 500 $
 * alors que leur carte disait « $3,500 » / « $2,250 ») : une valeur lue proprement remplace celle du
 * JSON (ligne de changement) ; illisible, introuvable ou différente selon la plateforme = valeur du
 * JSON gardée + ligne AVERTISSEMENT, la firme ne passe pas stale. consistency, les chaînes de
 * programme (split, payoutFrequency, maxPayout, minPayout, fundedConsistency) restent à la main.
 * payoutRules (1er payout, plan par plan) est relu sur les pages d'aide quand elles se lisent
 * (scripts/lib/firms/tradeify-payout.mjs) : objet complet, ou clé non rendue. Une page d'aide
 * illisible écrit une ligne NOTICE et ne marque pas la firme stale.
 * Lucid Trading a son propre script (scrape-lucid.mjs : leur site répond 403 à un fetch, navigateur headless).
 *
 * Firme affiliée ("affiliate": true, Tradeify depuis le 19/11/2026, Angelo : « c officielle j'ai
 * le code JackTNQ sur tradeify. donc mtn go changer dans mon site ») : son code imprimé (firm.code,
 * JackTNQ) n'est jamais réécrit. Le code public lu sur leur page sert seulement à trouver les prix
 * remisés et la date de fin ; les libellés écrits dans le JSON portent le code imprimé, jamais le
 * public (content/prop-firms/codes.md : « Jamais le leur »).
 *
 * Trois sorties, distinctes dans les logs :
 *   « OK — rien n'a changé »            code 0
 *   « OK — N changement(s) »            code 0
 *   « ÉCHEC — … stale: true »           code 1 : page illisible, moins de 12 prix de base, ou un
 *                                        compte du JSON absent de leur page ; les données ne
 *                                        bougent pas, seule la firme passe stale: true.
 *
 *   node scripts/scrape-tradeify.mjs           relit et écrit
 *   node scripts/scrape-tradeify.mjs --dry     relit, n'écrit rien
 *   node scripts/scrape-tradeify.mjs --dry --url=https://tradeify.co/nope   provoque l'ÉCHEC
 */

import fs from 'node:fs';
import { fetchPageText } from './lib/cf-fetch.mjs';
import { articleText, norm, tradeifyPayoutRules, TRADEIFY_HELP_URLS } from './lib/firms/tradeify-payout.mjs';

export const TRADEIFY_URL = 'https://tradeify.co/';
const DATA_URL = new URL('../public/data/compare-extra-firms.json', import.meta.url);
const FIRM_ID = 'tradeify';
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

/** Programme du JSON -> objet de données de leur page. */
export const TRADEIFY_PROGRAMS = {
  Growth: 'GrowthData',
  Select: 'SelectData',
  Lightning: 'LightningData',
  'Inter Miami': 'InterMiamiData',
};
export const TRADEIFY_SIZES = [25000, 50000, 100000, 150000];
/** Les programmes dont les 4 tailles de base sont toujours exigées : 12 prix, le seuil « page illisible ». */
const CORE_PROGRAMS = ['Growth', 'Select', 'Lightning'];
const EXPECTED = CORE_PROGRAMS.length * TRADEIFY_SIZES.length; // 12
/**
 * Ce qu'ils affichent ou cachent : relu quand c'est en vente. Select 300K (is300visible, 04/11/2026) ;
 * Inter Miami (isMiamivisible, « Limited Edition », 19/11/2026), un programme entier, ses propres
 * tailles. Encore dans le JSON mais plus sur leur page : runTradeify échoue, firme stale.
 */
const TRADEIFY_EXTRA_SIZES = { Select: [300000], 'Inter Miami': [10000, 25000, 50000] };
const OPTIONAL_PROGRAMS = ['Inter Miami'];

const MONTHS = ['JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE', 'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'];

/** Leur arrondi (formatPriceValue) : ,5 et plus vers le haut. */
export function formatPriceValue(value, showFraction) {
  const num = Number(value);
  if (showFraction) return Number(num.toFixed(2));
  return num - Math.floor(num) >= 0.5 ? Math.ceil(num) : Math.floor(num);
}

/** La page sans ses lignes de JS en commentaire (« // { broker_name: … »), les adresses gardées. */
const withoutLineComments = (html) => html.replace(/^[ \t]*\/\/.*$/gm, '');

/** Le texte d'un `const <name> = …` jusqu'à la fin de son <script>. */
function scriptBlock(html, name) {
  const start = html.search(new RegExp(`const\\s+${name}\\s*=`));
  if (start < 0) return null;
  const end = html.indexOf('</script>', start);
  return html.slice(start, end < 0 ? undefined : end);
}

/** couponDetails : { clé: [code, remise %] }. */
export function parseCouponDetails(html) {
  const block = scriptBlock(html, 'couponDetails');
  if (!block) throw new Error('couponDetails introuvable dans la page');
  const body = block.slice(0, block.indexOf('};') + 1);
  const out = {};
  for (const m of body.matchAll(/(\w+)\s*:\s*\[\s*['"]([^'"]*)['"]\s*,\s*([\d.]+)\s*\]/g)) out[m[1].toLowerCase()] = [m[2].toUpperCase(), Number(m[3])];
  if (!out.default_code) throw new Error('couponDetails sans default_code');
  return out;
}

/** Leur getDiscountValue : clé inconnue = default_code. */
const couponOf = (coupons, key) => coupons[String(key ?? '').toLowerCase()] ?? coupons.default_code;

/** isVisible: true / false, ou le nom d'une constante de la page (is300visible = false). */
function visible(html, chunk) {
  const v = chunk.match(/isVisible:\s*(\w+)/)?.[1] ?? 'true';
  if (v === 'true' || v === 'false') return v === 'true';
  const c = html.match(new RegExp(`(?:const|let|var)\\s+${v}\\s*=\\s*(true|false)`));
  return c ? c[1] === 'true' : true;
}

/** Les comptes en vente d'une plateforme : [{ size, price, couponCode, showFraction }]. */
function accountsOf(html, brokerText) {
  const marks = [...brokerText.matchAll(/name:\s*['"](\d+(?:\.\d+)?)K['"]/g)];
  return marks.flatMap((m, i) => {
    const chunk = brokerText.slice(m.index, marks[i + 1]?.index);
    const price = chunk.match(/\bprice:\s*([\d.]+)/);
    const head = chunk.slice(0, price?.index ?? chunk.length); // avant multiConsistencyData
    if (!visible(html, head)) return [];
    // Le prix affiché sur la carte est celui du mode de consistency coché (« isSelected: true »),
    // pas le « price » du compte : Select 50K, 22/11/2026, compte 165, mode coché 174, carte 174.
    const shown = chunk.match(/discount:\s*\d+,\s*isSelected:\s*true,\s*price:\s*([\d.]+)/);
    // Les options de consistency du compte (« discount: 30 / 40 / 50 » = 30 % / 40 % / 50 % de consistency).
    const modes = [...chunk.matchAll(/discount:\s*(\d+),\s*(?:isSelected:\s*(true|false),\s*)?price:\s*([\d.]+)[^}]*?reset:\s*['"]\$([\d,]+)['"]/g)].map((x) => ({
      consistency: Number(x[1]),
      selected: x[2] === 'true',
      list: Number(x[3]),
      reset: Number(x[4].replace(/,/g, '')),
    }));
    return [{
      size: Math.round(Number(m[1]) * 1000),
      modes,
      price: shown ? Number(shown[1]) : price ? Number(price[1]) : NaN,
      couponCode: chunk.match(/couponCode:\s*['"]([^'"]*)['"]/)?.[1] ?? null,
      showFraction: /showFraction:\s*true/.test(head),
    }];
  });
}

/**
 * Prix catalogue par taille d'un programme, identiques sur toutes les plateformes. Un programme
 * caché chez eux (isVisible: isMiamivisible = false) n'a aucun compte en vente ; un programme
 * facultatif absent de la page non plus.
 */
function programAccounts(html, programName) {
  const varName = TRADEIFY_PROGRAMS[programName];
  const block = scriptBlock(html, varName);
  if (!block) {
    if (OPTIONAL_PROGRAMS.includes(programName)) return [];
    throw new Error(`${varName} introuvable dans la page`);
  }
  const [head, ...brokers] = block.split(/broker_name\s*:/);
  if (!brokers.length) throw new Error(`${varName} : aucune plateforme`);
  if (!visible(html, head)) return [];
  const [first, ...others] = brokers.map((b) => accountsOf(html, b));
  for (const other of others)
    for (const a of first) {
      const b = other.find((x) => x.size === a.size);
      if (b && (b.price !== a.price || b.couponCode !== a.couponCode))
        throw new Error(`${programName} $${a.size / 1000}K : prix différents selon la plateforme (${a.price} / ${b.price})`);
    }
  return first;
}

/** Décalage de New York à cette date (« EST » écrit par eux = heure de New York). */
function newYorkOffset(utcGuessMs) {
  const name = new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', timeZoneName: 'longOffset' })
    .formatToParts(new Date(utcGuessMs))
    .find((p) => p.type === 'timeZoneName').value; // « GMT-04:00 »
  const m = name.match(/GMT([+-])(\d{2}):(\d{2})/);
  return m ? `${m[1]}${m[2]}:${m[3]}` : '+00:00';
}

/**
 * Date de fin affichée (couponInfo), en ISO avec le décalage de New York, si elle vaut pour ce
 * code. Pas d'année sur leur page : celle qui met la date le plus près de `now`.
 * @returns {{ ends: string | null, note: string | null }}
 */
export function parseEnds(html, code, now) {
  const block = scriptBlock(html, 'couponInfo');
  if (!block) return { ends: null, note: 'pas de couponInfo, pas de date de fin' };
  const field = (k) => block.match(new RegExp(`${k}\\s*:\\s*['"]([^'"]*)['"]`))?.[1] ?? null;
  const shownCode = field('monthlyCode')?.toUpperCase();
  if (shownCode !== code) return { ends: null, note: `date de fin écrite pour ${shownCode ?? '?'}, pas pour ${code} : ignorée` };
  const day = Number(field('lastDay'));
  const month = MONTHS.indexOf(String(field('month')).toUpperCase());
  const t = String(field('time')).match(/(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (!day || month < 0 || !t) return { ends: null, note: `date de fin illisible (${field('lastDay')} ${field('month')} ${field('time')})` };
  const hh = (Number(t[1]) % 12) + (t[3].toUpperCase() === 'PM' ? 12 : 0);
  const pad = (n) => String(n).padStart(2, '0');
  const at = (year) => {
    const local = `${year}-${pad(month + 1)}-${pad(day)}T${pad(hh)}:${t[2]}:00`;
    const iso = local + newYorkOffset(Date.parse(`${local}Z`));
    return { iso, ms: Date.parse(iso) };
  };
  const year = new Date(now).getUTCFullYear();
  const best = [year - 1, year, year + 1].map(at).sort((a, b) => Math.abs(a.ms - now) - Math.abs(b.ms - now))[0];
  if (best.ms <= now) return { ends: null, note: `date de fin affichée déjà passée (${best.iso}) : ignorée` };
  return { ends: best.iso, note: null };
}

/**
 * Ce que la page affiche : les prix en vente (avec et sans code) et le code public.
 * Lève une erreur dès qu'un des 12 prix de base manque : jamais de relecture partielle.
 */
export function parseTradeify(page, now = Date.now()) {
  if (typeof page !== 'string' || page.length < 1000) throw new Error('page vide ou tronquée');
  const html = withoutLineComments(page);
  const coupons = parseCouponDetails(html);
  const plans = [];
  const notices = [];
  for (const programName of Object.keys(TRADEIFY_PROGRAMS)) {
    const sizes = OPTIONAL_PROGRAMS.includes(programName) ? [] : TRADEIFY_SIZES;
    for (const a of programAccounts(html, programName)) {
      if (!sizes.includes(a.size) && !TRADEIFY_EXTRA_SIZES[programName]?.includes(a.size)) {
        notices.push(`vendu chez eux, pas dans notre JSON (pas ajouté) : ${programName} $${a.size / 1000}K (${a.price})`);
        continue;
      }
      const [code, pct] = couponOf(coupons, a.couponCode);
      if (pct > 0 && (!code || code === 'NONE')) throw new Error(`${programName} $${a.size / 1000}K : remise ${pct} % sans code`);
      plans.push({
        programName,
        size: a.size,
        price: pct > 0 ? formatPriceValue((a.price * (100 - pct)) / 100, a.showFraction) : a.price,
        originalPrice: a.price,
        code: pct > 0 ? code : null,
        pct: pct > 0 ? pct : 0,
        // Chaque option de consistency, au même rabais que le compte (Select 25K, 22/11 : 30 % 99 -> 54, 50 % 135 -> 74 avec -45 %).
        modes: a.modes.map((md) => ({
          consistency: md.consistency,
          selected: md.selected,
          list: md.list,
          price: pct > 0 ? formatPriceValue((md.list * (100 - pct)) / 100, a.showFraction) : md.list,
          reset: md.reset,
        })),
      });
    }
  }
  for (const p of plans) {
    if (!Number.isFinite(p.price) || !Number.isFinite(p.originalPrice))
      throw new Error(`${p.programName} $${p.size / 1000}K : prix illisible`);
    if (p.price < 10 || p.originalPrice > 6000)
      throw new Error(`${p.programName} $${p.size / 1000}K : prix ${p.price}/${p.originalPrice} hors de [10, 6000]`);
  }
  const missing = CORE_PROGRAMS.flatMap((pr) =>
    TRADEIFY_SIZES.filter((s) => !plans.some((p) => p.programName === pr && p.size === s)).map((s) => `${pr} $${s / 1000}K`),
  );
  const core = plans.filter((p) => CORE_PROGRAMS.includes(p.programName) && TRADEIFY_SIZES.includes(p.size)).length;
  if (core < EXPECTED || missing.length)
    throw new Error(`${core}/${EXPECTED} prix trouvés${missing.length ? ` (manquent : ${missing.join(', ')})` : ''}`);

  // Les firmes varient leurs promos d'un programme à l'autre (Angelo, 01/11/2026 : « c très commun
  // chez les propfirm ») : même code à remises différentes (NOV : Growth -40 %, le reste -30 %), ou
  // un code par programme. Seuls plusieurs codes dans un même programme se relisent à la main : une
  // ligne du comparateur par compte, mais un seul code par programme dans le JSON.
  const labelOf = (list, c) => {
    const pcts = list.map((p) => p.pct);
    const [low, high] = [Math.min(...pcts), Math.max(...pcts)];
    return `${low === high ? high : `${low}-${high}`}% off with code ${c}`;
  };
  const offers = {};
  for (const programName of Object.keys(TRADEIFY_PROGRAMS)) {
    const own = plans.filter((p) => p.programName === programName);
    if (!own.length) continue; // pas en vente (Inter Miami caché)
    const ownCodes = new Set(own.map((p) => p.code ?? '—'));
    if (ownCodes.size > 1) throw new Error(`${programName} : plusieurs codes dans le même programme (${[...ownCodes].join(' | ')}) : à relire à la main`);
    if (own[0].code) offers[programName] = { code: own[0].code, label: labelOf(own, own[0].code) };
  }
  const allCodes = new Set(plans.map((p) => p.code));
  const code = allCodes.size === 1 ? plans[0].code : null;
  let promo = null;
  if (code) {
    const { ends, note } = parseEnds(html, code, now);
    if (note) notices.push(note);
    promo = { label: labelOf(plans, code), code, ...(ends ? { ends } : {}) };
  } else {
    // Plusieurs codes : leur date de fin ne vaut que pour celui qu'elle nomme.
    for (const c of allCodes) {
      const { ends } = c ? parseEnds(html, c, now) : { ends: null };
      if (ends) promo = { label: labelOf(plans.filter((p) => p.code === c), c), code: c, ends };
    }
  }
  const banner = html.match(/(\d+)% Off with code (?:&quot;|")(\w+)(?:&quot;|")/i);
  if (code && banner && banner[2].toUpperCase() !== code)
    notices.push(`le bandeau dit « ${banner[0]} », les cartes appliquent ${code}`);
  return { promo, code, plans, notices, offers: allCodes.size > 1 ? offers : {} };
}

// ---------------------------------------------------------------------------------------------
// Règles de risque des cartes (28/11/2026). Chaque compte de leur page porte ses lignes de carte :
//   evaluation: [["Profit Target", "$1,500", …], ["Trailing Max Drawdown (EOD)", "$1,000", …], …]
//   funded: { rule1: [["Daily Loss Limit", "$500", …], …], rule2: […] }

/**
 * Section de leur carte relue pour chaque programme, et les champs du JSON qu'elle donne.
 * Appariement vérifié sur leur page du 28/11/2026 : les 60 valeurs du JSON concordaient.
 *   Growth, Select, Inter Miami : « evaluation », ce que le JSON a toujours montré. Une fois funded,
 *     Select a deux parcours (rule1 Daily, rule2 Flex) qui n'ont ni la même daily loss (25K : $500 /
 *     None) ni le même drawdown (100K : $2,500 / $3,000), et son 300K n'y écrit pas de drawdown ;
 *     Inter Miami funded n'a pas de « Max Contracts ».
 *   Lightning, compte instant (« evaluation: [] ») : « funded ». Pas de profit target (null dans le
 *     JSON), rien à relire.
 */
export const TRADEIFY_RULE_SECTIONS = {
  Growth: { section: 'evaluation', fields: ['profitTarget', 'maxDrawdown', 'dailyLoss', 'contracts'] },
  Select: { section: 'evaluation', fields: ['profitTarget', 'maxDrawdown', 'dailyLoss', 'contracts'] },
  Lightning: { section: 'funded', fields: ['maxDrawdown', 'dailyLoss', 'contracts'] },
  'Inter Miami': { section: 'evaluation', fields: ['profitTarget', 'maxDrawdown', 'dailyLoss', 'contracts'] },
};

/** « 4 minis / 40 micros », « 16 mini / 160 micros », « 10 micros » -> { minis, micros } ; sinon null. */
export function contractCounts(text) {
  const m = norm(text).match(/^(?:(\d+) minis? ?\/ ?)?(\d+) micros?$/i);
  return m ? { minis: m[1] == null ? null : Number(m[1]), micros: Number(m[2]) } : null;
}

/** Même nombre de minis et de micros (« 1 mini / 10 micros » = « 1 minis / 10 micros »). */
function sameContracts(a, b) {
  const [x, y] = [contractCounts(a), contractCounts(b)];
  return x && y ? x.minis === y.minis && x.micros === y.micros : norm(a) === norm(b);
}

/** « $3,500 » -> 3500, entre 1 $ et la taille du compte ; sinon null (illisible). */
const readMoney = (raw, size) => {
  const m = raw.match(/^\$ ?(\d{1,3}(?:,\d{3})+|\d+)$/);
  const n = m ? Number(m[1].replace(/,/g, '')) : NaN;
  return n > 0 && n < size ? { value: n, key: n } : null;
};

/** Libellé de leur ligne de carte et lecture de sa valeur, champ par champ du JSON. */
const RULE_FIELDS = {
  profitTarget: { name: 'Profit Target', label: /^profit target$/i, read: readMoney },
  // « Trailing Max Drawdown (EOD) » (evaluation), « Max Drawdown (EOD) » (funded), « Static Drawdown » (Inter Miami).
  maxDrawdown: { name: 'Max Drawdown', label: /^(?:trailing |static )?(?:max )?drawdown(?: \([^)]*\))?$/i, read: readMoney },
  // « None » : pas de daily loss (null dans le JSON).
  dailyLoss: { name: 'Daily Loss Limit', label: /^daily loss limit$/i, read: (raw, size) => (/^none$/i.test(raw) ? { value: null, key: null } : readMoney(raw, size)) },
  contracts: {
    name: 'Max Contracts',
    label: /^max contracts$/i,
    read: (raw) => {
      const c = contractCounts(raw);
      return c ? { value: raw, key: `${c.minis}/${c.micros}` } : null;
    },
  },
};

/** Le bloc d'un programme sans aucun commentaire : lignes « // … », fins de ligne « , // … », blocs « /* … *\/ ». */
function ruleBlock(html, varName) {
  const block = scriptBlock(html, varName);
  return block == null ? null : block.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[\s,[\]{}])\/\/.*$/gm, '$1');
}

/** Les lignes [libellé, valeur] d'un compte, par section de carte : evaluation, funded (rule1, rule2… réunies). */
function cardSections(chunk) {
  const keys = [...chunk.matchAll(/(\w+)\s*:\s*[[{]/g)].map((k) => ({ key: k[1], at: k.index }));
  const sections = {};
  for (const k of keys) if (k.key === 'evaluation' || k.key === 'funded') sections[k.key] = [];
  for (const r of chunk.matchAll(/\[\s*(["'])(.*?)\1\s*,\s*(["'])(.*?)\3/g)) {
    let key = null;
    for (const k of keys) {
      if (k.at > r.index) break;
      key = k.key;
    }
    const section = key === 'evaluation' ? 'evaluation' : key === 'funded' || /^rule\d+$/.test(key ?? '') ? 'funded' : null;
    if (section && sections[section]) sections[section].push({ label: norm(r[2]), value: norm(r[4]) });
  }
  return sections;
}

/** Un champ, sur les cartes d'un même compte (une par plateforme) : { value, label, raw } ou { error }. */
function readField(cards, section, field, size) {
  const { name, label, read } = RULE_FIELDS[field];
  if (cards.some((c) => c == null)) return { error: `section ${section} introuvable` };
  if (cards.some((c) => c.length === 0)) return { error: `section ${section} vide` };
  const perCard = cards.map((c) => c.filter((r) => label.test(r.label)));
  if (perCard.some((rows) => rows.length === 0)) return { error: `ligne « ${name} » absente de la section ${section}` };
  const rows = perCard.flat();
  const bad = rows.find((r) => !read(r.value, size));
  if (bad) return { error: `« ${bad.label} » illisible : « ${bad.value} »` };
  const keys = new Set(rows.map((r) => read(r.value, size).key));
  if (keys.size > 1) return { error: `« ${name} » a plusieurs valeurs (${[...new Set(rows.map((r) => `« ${r.value} »`))].join(', ')})` };
  return { value: read(rows[0].value, size).value, label: rows[0].label, raw: rows[0].value };
}

/**
 * Les règles de risque de leurs cartes, compte par compte : { [programme]: { [taille]: { [champ]:
 * { value, label, raw } | { error } } } }. Lignes en commentaire ignorées ; un compte caché (isVisible)
 * n'est pas lu ; toutes les plateformes d'un compte (Tradovate, WealthCharts, Tradesea) et, en
 * funded, tous les parcours (rule1, rule2) doivent dire la même chose, sinon { error }.
 */
export function tradeifyCardRules(page) {
  const html = withoutLineComments(page);
  const out = {};
  for (const [programName, { section, fields }] of Object.entries(TRADEIFY_RULE_SECTIONS)) {
    const block = ruleBlock(html, TRADEIFY_PROGRAMS[programName]);
    if (!block) continue; // programme absent : parseTradeify et runTradeify en décident
    const cardsBySize = new Map();
    for (const brokerText of block.split(/broker_name\s*:/).slice(1)) {
      const marks = [...brokerText.matchAll(/name:\s*['"](\d+(?:\.\d+)?)K['"]/g)];
      marks.forEach((m, i) => {
        const chunk = brokerText.slice(m.index, marks[i + 1]?.index);
        const price = chunk.match(/\bprice:\s*([\d.]+)/);
        if (!visible(html, chunk.slice(0, price?.index ?? chunk.length))) return;
        const size = Math.round(Number(m[1]) * 1000);
        if (!cardsBySize.has(size)) cardsBySize.set(size, []);
        cardsBySize.get(size).push(cardSections(chunk)[section] ?? null);
      });
    }
    out[programName] = {};
    for (const [size, cards] of cardsBySize) {
      out[programName][size] = Object.fromEntries(fields.map((field) => [field, readField(cards, section, field, size)]));
    }
  }
  return out;
}

/**
 * Une relecture vue par une firme affiliée : le code public de leur page remplacé par le code
 * imprimé, dans le code et dans les libellés (« 30-45% off with code JackTNQ »).
 */
export function asPrinted(read, code) {
  const swap = (o) => (o ? { ...o, code, label: o.label.replace(/with code \S+$/, `with code ${code}`) } : o);
  return {
    ...read,
    promo: swap(read.promo),
    code,
    offers: Object.fromEntries(Object.entries(read.offers ?? {}).map(([name, o]) => [name, swap(o)])),
  };
}

/** Début de note géré par le bot : « 30% consistency option: $54 (list $99, reset $69). 50% consistency add-on: … Reset fee $75. » */
const CONSISTENCY_NOTE_HEAD = /^(?:\d+% consistency (?:add-on|option): \$[\d,.]+ \(list \$[\d,.]+, reset \$[\d,.]+\)\. )*(?:Reset fee \$[\d,.]+\. )?/;

/** Les options de consistency d'un compte, du plus bas au plus haut, puis le reset fee du mode coché. */
export function consistencyNote(modes) {
  const selected = modes.find((md) => md.selected);
  const money = (n) => `$${Number.isInteger(n) ? n : n.toFixed(2)}`;
  const others = modes
    .filter((md) => !md.selected)
    .sort((a, b) => a.consistency - b.consistency)
    .map((md) => `${md.consistency}% consistency ${md.consistency > selected.consistency ? 'add-on' : 'option'}: ${money(md.price)} (list ${money(md.list)}, reset ${money(md.reset)}). `);
  return `${others.join('')}Reset fee ${money(selected.reset)}. `;
}

/**
 * Applique une relecture à la firme (copie modifiée en place). Renvoie la liste des changements.
 * Firme affiliée : son code imprimé reste, la relecture est d'abord passée par asPrinted.
 */
export function applyTradeify(firm, parsed, today) {
  const read = firm.affiliate ? asPrinted(parsed, firm.code) : parsed;
  const changes = [];
  const before = JSON.stringify(firm.promo ?? null);
  if (before !== JSON.stringify(read.promo)) {
    changes.push(`promo ${before} -> ${JSON.stringify(read.promo)}`);
    firm.promo = read.promo;
  }
  if ((firm.code ?? null) !== read.code) {
    changes.push(`code ${firm.code ?? null} -> ${read.code}`);
    firm.code = read.code;
  }
  for (const program of firm.programs) {
    const offer = read.offers?.[program.name] ?? null;
    if ((program.promoCode ?? null) !== (offer?.code ?? null) || (program.promoLabel ?? null) !== (offer?.label ?? null)) {
      changes.push(`${program.name} : code ${program.promoCode ?? null} -> ${offer?.code ?? null}`);
      if (offer) Object.assign(program, { promoCode: offer.code, promoLabel: offer.label });
      else {
        delete program.promoCode;
        delete program.promoLabel;
      }
    }
    for (const plan of program.plans) {
      const u = read.plans.find((p) => p.programName === program.name && p.size === plan.size);
      if (!u) continue; // un plan du JSON que la page ne vend plus : parseTradeify a déjà levé
      const tag = `${program.name} $${plan.size / 1000}K`;
      if (plan.price !== u.price) {
        changes.push(`${tag} : price ${plan.price} -> ${u.price}`);
        plan.price = u.price;
      }
      if (plan.originalPrice !== u.originalPrice) {
        changes.push(`${tag} : originalPrice ${plan.originalPrice} -> ${u.originalPrice}`);
        plan.originalPrice = u.originalPrice;
      }
      // Règles de risque relues sur leur carte (runTradeify n'y met que les valeurs lues proprement).
      for (const [field, r] of Object.entries(u.cardRules ?? {})) {
        const same = field === 'contracts' ? sameContracts(plan.contracts, r.value) : (plan[field] ?? null) === r.value;
        if (same) continue;
        changes.push(`${tag} : ${field} ${JSON.stringify(plan[field] ?? null)} -> ${JSON.stringify(r.value)} (leur carte : « ${r.label} » « ${r.raw} »)`);
        plan[field] = r.value;
      }
      // payoutRules : l'objet entier, seulement quand le lecteur le porte. Sinon la valeur du JSON reste.
      if (Object.prototype.hasOwnProperty.call(u, 'payoutRules')) {
        if (JSON.stringify(plan.payoutRules ?? null) !== JSON.stringify(u.payoutRules)) {
          changes.push(`${tag} : payoutRules ${JSON.stringify(plan.payoutRules ?? null)} -> ${JSON.stringify(u.payoutRules)}`);
          plan.payoutRules = u.payoutRules;
        }
      }
      // Les phrases de consistency de la note (30 %, 50 %, reset fee) suivent leur page ; le reste de la note, écrit à la main, ne bouge pas.
      if (u.modes?.some((md) => md.selected)) {
        const note = plan.note ?? '';
        const updated = consistencyNote(u.modes) + note.replace(CONSISTENCY_NOTE_HEAD, '');
        if (updated !== note) {
          changes.push(`${tag} : note (consistency)`);
          plan.note = updated;
        }
      }
    }
  }
  firm.lastChecked = today;
  firm.stale = false;
  return changes;
}

// --url=<adresse> : provoquer la sortie « ÉCHEC » à la main (une page qui n'est pas la leur).
const URL_ARG = process.argv.find((a) => a.startsWith('--url='))?.slice('--url='.length);

/** Pages d'aide du 1er payout. Une page en erreur est notée, les autres restent. */
export async function fetchTradeifyHelp(fetchText = (url) => fetchPageText(url, { headers: { 'user-agent': UA, accept: 'text/html' }, timeoutMs: 45_000 })) {
  const pages = {};
  const errors = [];
  for (const [key, url] of Object.entries(TRADEIFY_HELP_URLS)) {
    try {
      pages[key] = articleText(await fetchText(url));
    } catch (e) {
      errors.push(`${key} : ${e.message}`);
    }
  }
  if (errors.length) pages.errors = errors;
  return pages;
}

async function fetchTradeify(fetchImpl = fetch, url = URL_ARG ?? TRADEIFY_URL) {
  // fetch simple, puis curl_cffi sur un 403 / 429 / 503 Cloudflare (scripts/lib/cf-fetch.mjs, 23/11/2026).
  return fetchPageText(url, { headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml' }, fetchImpl });
}

/**
 * Une relecture complète, sans fichier : `data` = contenu de compare-extra-firms.json (modifié
 * en place). ok:false = page illisible, la firme est seulement marquée stale.
 */
export async function runTradeify(data, { read = fetchTradeify, readHelp = null, now = Date.now(), log = console.log } = {}) {
  const firm = data.firms.find((f) => f.id === FIRM_ID);
  if (!firm) throw new Error(`${FIRM_ID} absent de compare-extra-firms.json`);
  const today = new Date(now).toISOString().slice(0, 10);
  let parsed;
  let html;
  try {
    // Une firme affiliée sans code imprimé laisserait passer le code public : on s'arrête.
    if (firm.affiliate && !firm.code) throw new Error('firme affiliée sans code imprimé ("code") dans le JSON');
    html = await read();
    parsed = parseTradeify(html, now);
    // Tous les comptes du JSON doivent avoir été relus (16 : les 12 de base, Select 300K, Inter Miami).
    for (const program of firm.programs)
      for (const plan of program.plans)
        if (!parsed.plans.some((p) => p.programName === program.name && p.size === plan.size))
          throw new Error(`${program.name} $${plan.size / 1000}K du JSON pas trouvé sur leur page`);
  } catch (e) {
    firm.stale = true;
    log(`${FIRM_ID}: ÉCHEC — pas pu lire la page : ${e.message} — données gardées, stale: true`);
    return { ok: false, changes: [] };
  }
  // L'aide illisible ne rend pas payoutRules et ne passe pas la firme stale : les prix restent relus.
  if (readHelp) {
    try {
      const help = await readHelp();
      const rules = tradeifyPayoutRules({ ...help, cardHtml: help.cardHtml ?? html });
      for (const w of rules.warnings) log(`${FIRM_ID}: NOTICE — règles de payout non relues (${w})`);
      for (const plan of parsed.plans) {
        const found = rules.bySize[plan.programName]?.[plan.size];
        if (found) plan.payoutRules = found;
      }
    } catch (e) {
      log(`${FIRM_ID}: NOTICE — règles de payout non relues : ${e.message}`);
    }
  }
  for (const n of parsed.notices) log(`${FIRM_ID}: NOTICE — ${n}`);
  // Règles de risque des cartes : une règle illisible garde la valeur du JSON et le crie, la firme ne passe pas stale.
  let card = {};
  try {
    card = tradeifyCardRules(html);
  } catch (e) {
    log(`${FIRM_ID}: AVERTISSEMENT — règles des cartes non relues : ${e.message} ; valeurs du JSON gardées`);
  }
  let rulesRead = 0;
  let rulesWanted = 0;
  for (const program of firm.programs) {
    const fields = TRADEIFY_RULE_SECTIONS[program.name]?.fields ?? [];
    for (const plan of program.plans) {
      const u = parsed.plans.find((p) => p.programName === program.name && p.size === plan.size);
      u.cardRules = {};
      for (const field of fields) {
        rulesWanted++;
        const r = card[program.name]?.[plan.size]?.[field] ?? { error: 'carte du compte introuvable' };
        if ('value' in r) {
          u.cardRules[field] = r;
          rulesRead++;
        } else
          log(`${FIRM_ID}: AVERTISSEMENT — ${program.name} $${plan.size / 1000}K : ${field} non relu (${r.error}), valeur du JSON gardée : ${JSON.stringify(plan[field] ?? null)}`);
      }
    }
  }
  log(`${FIRM_ID}: règles des cartes relues : ${rulesRead}/${rulesWanted} (profit target, drawdown, daily loss, contrats)`);
  const changes = applyTradeify(firm, parsed, today);
  const perProgram = Object.entries(parsed.offers).map(([name, o]) => `${name} ${o.code}`).join(', ');
  const offer =
    (perProgram
      ? `codes par programme : ${perProgram}`
      : parsed.promo
        ? `code ${parsed.promo.code}${parsed.promo.ends ? ` jusqu'au ${parsed.promo.ends}` : ''}`
        : 'aucun code affiché') + (firm.affiliate ? ` ; code imprimé ${firm.code}` : '');
  if (changes.length === 0) log(`${FIRM_ID}: OK — ${parsed.plans.length} prix relus, rien n'a changé (${offer})`);
  else {
    log(`${FIRM_ID}: OK — ${parsed.plans.length} prix relus (${offer}), ${changes.length} changement(s) :`);
    for (const c of changes) log(`  ${c}`);
  }
  return { ok: true, changes };
}

async function main() {
  const dry = process.argv.includes('--dry');
  const data = JSON.parse(fs.readFileSync(DATA_URL, 'utf8'));
  // ÉCHEC et AVERTISSEMENT sur stderr ; un AVERTISSEMENT sort aussi en annotation dans GitHub Actions.
  const log = (l) => {
    if (l.includes('ÉCHEC')) console.error(l);
    else if (l.includes('AVERTISSEMENT')) console.error(process.env.GITHUB_ACTIONS ? `::warning::${l}` : l);
    else console.log(l);
  };
  const { ok } = await runTradeify(data, { readHelp: fetchTradeifyHelp, log });
  if (dry) console.log('--dry : rien écrit.');
  else fs.writeFileSync(DATA_URL, JSON.stringify(data, null, 2) + '\n');
  if (!ok) process.exit(1);
}

if (process.argv[1] && process.argv[1].endsWith('scrape-tradeify.mjs')) main();
