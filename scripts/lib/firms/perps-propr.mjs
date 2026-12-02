/**
 * Propr (perps, id `propr` de public/data/perps-firms.json), relu chaque jour par scripts/scrape-perps.mjs.
 * Ajoutée le 02/12/2026 (Angelo : « faut ajouter Tradeify perps et Proprxyz Propr c code JTNQ et tradeify
 * perps c code JackTNQ »).
 *
 * Tout se lit par fetch, sans navigateur (le 02/12/2026, www.propr.xyz répond 200 à un fetch Node) :
 *
 * 1. Le règlement, https://www.propr.xyz/rules, section « 02 Account Sizes & Challenge Fees » (HTML
 *    rendu côté serveur) : un tableau par compte (« Classic 1-Step », « Turbo 1-Step », « Pro 1-Step »,
 *    « Classic 2-Step » le 02/12/2026) avec taille, prix (« Fee »), objectif(s), daily loss et drawdown
 *    (« 6% (static) », « 8% (trailing) »), et la phrase « Propr offers four challenge types across six
 *    account sizes. » ; le split en section 11 (« You keep 80% of all profits »).
 *
 * 2. La grille de l'accueil, https://www.propr.xyz/#pricing (onglets 5K … 200K, 1-Step / 2-Step) : elle
 *    est dessinée dans le navigateur depuis le script de la page (module « Pricing » d'un chunk
 *    /_next/static/chunks/app/page-<hash>.js) qui porte les prix de chaque taille
 *    ({"5K":{oneStep:60,oneStepMax:h(5e3),oneStepTurbo:25,…}}) et les règles de chaque colonne
 *    ({"1-step-max":{variant:"max",…},"1-step-turbo":{…},…}). C'est la seule source du compte Max
 *    (« 1-Step Max », absent du règlement) : ses prix viennent d'un second module (listCents par
 *    taille, 5K à 50K le 02/12/2026 ; 100K et 200K non vendus) et ses règles d'un objet
 *    {targetPercent:10,staticMaxLossPercent:5,dailyLossLimitPercent:3,rewardSplitPercent:80,…}. Chaque
 *    compte du règlement doit y dire la même chose (prix, tailles, règles), sinon firme stale.
 *
 * 3. La page Max, https://www.propr.xyz/max : ses règles (« target 10% », « static floor 5% »,
 *    « reward split 80% », « Every Max has a 3% daily loss limit ») et ses tailles ($5K … $50K) doivent
 *    dire la même chose que la grille ; son offre affichée (le 02/12/2026 : un code public, « 30% off
 *    your first Max », « First-time Propr buyers only. One use per trader. », prix barré « $249 » ->
 *    « $174.30 » sur le 25K) est la seule remise que leur site affiche.
 *
 * 4. Le bandeau promo du site (en haut de chaque page), servi par leur PostHog : drapeau
 *    « promo-banner_prod » (POST https://www.propr.xyz/ingest/flags/?v=2, avec la clé publique du script
 *    de la page). Le 02/12/2026 : « Propr Christmas: we're giving away 10% of our December revenue to
 *    users. », sans code ni remise, donc rien à montrer.
 *
 * 5. Les marchés (`pairs`, case « Pairs count » du comparateur ; une ligne ne montre que la valeur de son
 *    compte). Firme : la page https://www.propr.xyz/universe, « 141 assets available to trade on Propr »,
 *    « Crypto (81) Stocks (53) Indices (2) Commodities (5) FX (0) » le 02/12/2026. Ce nombre est compté
 *    dans le navigateur par le script de la page (module de app/universe/page-<hash>.js) : les actifs
 *    « whitelisted » de https://www.propr.xyz/api/universe/config présents chez Hyperliquid
 *    (POST https://api.hyperliquid.xyz/info, metaAndAssetCtxs, dex principal et dex « xyz ») avec un prix et
 *    de l'open interest ; ce lecteur refait le même compte avec les listes de catégories lues dans ce même
 *    script. Max : la section « MARKETS » de /max, « All four come with every Max » (S&P 500, Nasdaq, Gold,
 *    Oil) le 02/12/2026 ; nombre écrit et liste doivent dire la même chose.
 *
 * Règles d'Angelo appliquées ici :
 *  - tout ce que la firme publie va sur le site (21/10/2026) : un compte ajouté ou retiré par Propr
 *    apparaît / disparaît seul ; nom affiché = celui de la colonne (« Classic », « Turbo », « Pro »,
 *    « Max »), les étapes vont dans `steps` comme chez Breakout ; un 2-Step garde ses étapes dans le nom
 *    (« Classic 2-Step ») pour ne pas porter le nom du Classic 1-Step ;
 *  - la meilleure remise affichée par la firme s'attribue à JTNQ (11/10/2026, 26/10/2026) : l'offre de
 *    /max va au code JTNQ sur les seuls comptes Max (« your first Max »), au 1er achat ; leur code public
 *    est lu pour rien, jamais rendu ; prix avec code = leur calcul (cents arrondis, « $174.30 ») ;
 *  - aucune remise affichée = prix catalogue (promoPrice null), jamais de remise inventée ;
 *  - `note` : la page n'en porte pas ; celle du JSON précédent (option `previous`) est gardée.
 *
 * Lève « Propr illisible : … » (firme stale, job rouge) quand une page manque, qu'un compte annoncé
 * n'est pas dans la grille, que deux pages de Propr se contredisent, qu'un prix est aberrant, que /universe
 * ou /max ne donnent plus de nombre de marchés lisible, ou que le site montre une chose que ce lecteur ne
 * sait pas montrer (un bandeau avec code ou « % off », une offre
 * Max qui ne dit pas sur quoi elle porte, une remise dans la grille de l'accueil).
 */
import { fetchPageText } from '../cf-fetch.mjs';

export const PROPR_SITE = 'https://www.propr.xyz';
export const PROPR_HOME = `${PROPR_SITE}/`;
export const PROPR_RULES = `${PROPR_SITE}/rules`;
export const PROPR_MAX = `${PROPR_SITE}/max`;
export const PROPR_FLAGS = `${PROPR_SITE}/ingest/flags/?v=2`;
export const PROPR_UNIVERSE = `${PROPR_SITE}/universe`;
export const PROPR_UNIVERSE_CONFIG = `${PROPR_SITE}/api/universe/config`;
export const HYPERLIQUID_INFO = 'https://api.hyperliquid.xyz/info';
export const PROPR_CODE = 'JTNQ';
export const PROPR_PERPS_SOURCE = `${PROPR_RULES}, ${PROPR_HOME}#pricing, ${PROPR_MAX}, ${PROPR_UNIVERSE}`;

const fail = (why) => {
  throw new Error(`Propr illisible : ${why}`);
};

const ENTITIES = { '&amp;': '&', '&quot;': '"', '&lt;': '<', '&gt;': '>', '&#039;': "'", '&#39;': "'", '&#x27;': "'", '&nbsp;': ' ', '&#160;': ' ' };
const decode = (s) => String(s).replace(/&(?:amp|quot|lt|gt|#0?39|#x27|nbsp|#160);/g, (m) => ENTITIES[m]);
const text = (s) =>
  decode(String(s ?? '').replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
const WORDS = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const count = (w) => (/^\d+$/.test(w) ? Number(w) : WORDS[String(w).toLowerCase()] ?? null);
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
/** « $1,998 » -> 1998 ; rien -> null. */
const money = (s) => {
  const m = String(s ?? '').match(/\$\s*(\d[\d,]*(?:\.\d+)?)/);
  return m ? Number(m[1].replace(/,/g, '')) : null;
};
/** Prix avec la remise, comme leur page : cents arrondis (« $249 » à 30 % -> 174.3). */
export const discounted = (price, pct) => Math.round((Math.round(price * 100) * (100 - pct)) / 100) / 100;

/** Une page réduite à ce que ce lecteur lit (sans scripts, styles, svg ni classes) : la fixture garde cette forme. */
export function slimHtml(html) {
  return String(html ?? '')
    .replace(/<script\b[\s\S]*?<\/script>/gi, '')
    .replace(/<style\b[\s\S]*?<\/style>/gi, '')
    .replace(/<svg\b[\s\S]*?<\/svg>/gi, '')
    .replace(/<link\b[^>]*>/gi, '')
    .replace(/\s(?:class|style|srcSet|srcset|sizes|data-nimg|decoding|loading|fetchPriority)="[^"]*"/g, '');
}

// ---------------------------------------------------------------------------------------------
// Littéraux JS du script de la page (objets, tableaux, chaînes, nombres, !0 / !1, appels f(5e3),
// références a.b.c), sans eval : ce qui sort de ce sous-ensemble lève.
// ---------------------------------------------------------------------------------------------

/** Le littéral qui commence à `at` dans `src` : { value, end }. Appel -> { '@call', args }, référence -> { '@ref' }. */
export function jsLiteral(src, at) {
  let i = at;
  const bad = (why) => fail(`script de la page : ${why} (position ${i}, « ${src.slice(i, i + 40)} »)`);
  const ws = () => {
    while (i < src.length && /\s/.test(src[i])) i++;
  };
  const ident = () => {
    const m = /^[A-Za-z_$][\w$]*/.exec(src.slice(i, i + 200));
    if (!m) bad('nom attendu');
    i += m[0].length;
    return m[0];
  };
  const str = () => {
    const q = src[i];
    let j = i + 1;
    for (; j < src.length && src[j] !== q; j++) if (src[j] === '\\') j++;
    if (j >= src.length) bad('chaîne non fermée');
    const raw = src.slice(i + 1, j);
    i = j + 1;
    return JSON.parse(`"${q === '"' ? raw : raw.replace(/\\'/g, "'").replace(/"/g, '\\"')}"`);
  };
  const num = () => {
    const m = /^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?/i.exec(src.slice(i, i + 40));
    if (!m) bad('nombre attendu');
    i += m[0].length;
    return Number(m[0]);
  };
  const list = (close, item) => {
    const out = [];
    ws();
    if (src[i] === close) {
      i++;
      return out;
    }
    for (;;) {
      out.push(item());
      ws();
      if (src[i] === ',') {
        i++;
        ws();
        if (src[i] === close) {
          i++;
          return out;
        }
        continue;
      }
      if (src[i] === close) {
        i++;
        return out;
      }
      bad(`« , » ou « ${close} » attendu`);
    }
  };
  function value() {
    ws();
    const c = src[i];
    if (c === '{') {
      i++;
      return Object.fromEntries(
        list('}', () => {
          ws();
          const k = src[i] === '"' || src[i] === "'" ? str() : /[\d.]/.test(src[i]) ? String(num()) : ident();
          ws();
          if (src[i] !== ':') bad(`« : » attendu après ${k}`);
          i++;
          return [k, value()];
        }),
      );
    }
    if (c === '[') {
      i++;
      return list(']', value);
    }
    if (c === '"' || c === "'") return str();
    if (c === '!' && (src[i + 1] === '0' || src[i + 1] === '1')) {
      i += 2;
      return src[i - 1] === '0';
    }
    if (c === '-' || /[\d.]/.test(c ?? '')) return num();
    if (/[A-Za-z_$]/.test(c ?? '')) {
      let path = ident();
      while (src[i] === '.' && /[A-Za-z_$]/.test(src[i + 1] ?? '')) {
        i++;
        path += `.${ident()}`;
      }
      if (path === 'true' || path === 'false') return path === 'true';
      if (path === 'null') return null;
      if (path === 'void') {
        ws();
        num();
        return null;
      }
      ws();
      if (src[i] === '(') {
        i++;
        return { '@call': path, args: list(')', value) };
      }
      return { '@ref': path };
    }
    return bad('valeur attendue');
  }
  const v = value();
  return { value: v, end: i };
}

/** Le premier littéral de `src` qui commence là où `re` trouve, ou null. */
function literalAt(src, re) {
  const m = re.exec(src);
  return m ? jsLiteral(src, m.index).value : null;
}

/**
 * Le module webpack (« 73517:(e,t,a)=>{…} ») qui contient la position `at` d'un chunk : { id, text }.
 * Les images en base64 qu'il embarque sont retirées (elles ne disent rien de la grille).
 */
export function moduleAround(chunk, at) {
  const heads = [...chunk.matchAll(/[{,](\d+):(?:\((?:[\w$]+(?:,[\w$]+)*)?\)|[\w$]+)=>\{/g)];
  const before = heads.filter((m) => m.index < at).pop();
  const after = heads.find((m) => m.index > at);
  const start = before ? before.index + 1 : 0;
  return {
    id: before ? before[1] : null,
    text: chunk.slice(start, after ? after.index : chunk.length).replace(/data:image\/[a-z+]+;base64,[A-Za-z0-9+/=]+/g, 'data:image/base64'),
  };
}

// ---------------------------------------------------------------------------------------------
// 1. La grille de l'accueil
// ---------------------------------------------------------------------------------------------

/**
 * Le module Max : { list: [{ id, balance, listCents }], rules: { targetPercent, … } }.
 * La liste est celle de leurs boutons de taille ($5K … $50K le 02/12/2026).
 */
function maxModuleOf(mod) {
  if (!mod?.text) fail(`module des comptes Max introuvable dans les scripts de ${PROPR_HOME}`);
  const list = literalAt(mod.text, /\[\{id:"[^"]*",label:"[^"]*",balance:/);
  if (!Array.isArray(list) || !list.length) fail('module Max sans liste de tailles (listCents)');
  for (const x of list)
    if (!Number.isInteger(x?.balance) || !Number.isInteger(x?.listCents)) fail(`module Max : taille illisible ${JSON.stringify(x)}`);
  const rules = literalAt(mod.text, /\{targetPercent:/);
  if (!rules || typeof rules !== 'object') fail('module Max sans règles (targetPercent)');
  return { list, rules };
}

/** Résout une référence (« u.tI.targetPercent ») sur les règles du module Max. */
function resolveRef(v, maxRules, where) {
  if (Array.isArray(v)) return v.map((x) => resolveRef(x, maxRules, where));
  if (v && typeof v === 'object' && '@ref' in v) {
    const key = v['@ref'].split('.').pop();
    if (!(key in maxRules)) fail(`${where} : « ${v['@ref']} » ne se lit pas dans le module Max`);
    return maxRules[key];
  }
  return v;
}

/**
 * La grille de l'accueil : { sizes: [{ key, size }], programs: [{ id, variant, stepsN, targets, dailyLoss,
 * maxDrawdown, ddType, split, plans: [{ size, price }] }] } dans l'ordre de leurs colonnes.
 */
export function homeGrid(pricing, maxMod) {
  if (!pricing?.text) fail(`module « Pricing » (priceKey) introuvable dans les scripts de ${PROPR_HOME}`);
  const src = pricing.text;
  const leak = src.match(/[^"]{0,40}\b(?:discount\w*|coupon\w*|strikethrough|line-through)\b[^"]{0,40}/i);
  if (leak) fail(`la grille de l'accueil parle d'une remise (« ${leak[0]} ») : à relire`);
  if (src.includes('jsx)("s",') || src.includes('jsxs)("s",')) fail("la grille de l'accueil affiche un prix barré : à relire");
  const max = maxModuleOf(maxMod);
  if (maxMod.id && !new RegExp(`=[\\w$]+\\(${maxMod.id}\\)`).test(src)) fail(`la grille de l'accueil ne lit plus le module Max ${maxMod.id}`);

  const table = literalAt(src, /\{"\d+K":\{/);
  if (!table || typeof table !== 'object') fail('prix par taille introuvables ({"5K":{oneStep:…}})');
  const sizes = Object.entries(table).map(([key, row]) => {
    if (!Number.isInteger(row?.accountSize)) fail(`taille ${key} sans accountSize`);
    if (row.accountSize !== Number(key.replace(/K$/, '')) * 1000) fail(`taille ${key} : accountSize ${row.accountSize}`);
    return { key, size: row.accountSize, row };
  });
  const config = literalAt(src, /\{"\d+-step-[a-z0-9-]+":\{/);
  if (!config || typeof config !== 'object') fail('colonnes de la grille introuvables ({"1-step-classic":{…}})');
  const ids = Object.keys(config);
  const order = [...src.matchAll(/\[(?:"\d+-step-[a-z0-9-]+",?)+\]/g)]
    .map((m) => JSON.parse(m[0]))
    .find((a) => a.length === ids.length && a.every((x) => ids.includes(x)));

  // Les prix Max passent par une fonction qui lit la liste du module Max (h(5e3) -> listCents / 100).
  const maxPrice = (call, where) => {
    const fn = new RegExp(`function ${call['@call'].replace(/\$/g, '\\$')}\\(([\\w$]+)\\)\\{[^}]*\\.balance===\\1[^}]*listCents\\/100`);
    if (!fn.test(src) || call.args.length !== 1) fail(`${where} : prix par une fonction inconnue ${call['@call']}()`);
    const hit = max.list.find((x) => x.balance === call.args[0]);
    return hit ? hit.listCents / 100 : null;
  };

  const programs = (order ?? ids).map((id) => {
    const c = config[id];
    const where = `colonne ${id}`;
    const stepsN = Number(String(c?.steps ?? '').match(/^(\d+)-step$/)?.[1]);
    if (!c?.variant || !Number.isInteger(stepsN) || `${stepsN}-step-${c.variant}` !== id) fail(`${where} : variante ou étapes illisibles`);
    const targets = resolveRef(c.profitTarget, max.rules, where);
    const dailyLoss = resolveRef(c.dailyLoss, max.rules, where);
    const maxDrawdown = resolveRef(c.maxDrawdown, max.rules, where);
    const split = resolveRef(c.split, max.rules, where);
    if (!Array.isArray(targets) || targets.length !== stepsN || !targets.every((t) => t > 0 && t < 100)) fail(`${where} : objectif(s) illisible(s) ${JSON.stringify(targets)}`);
    for (const [k, v] of [['dailyLoss', dailyLoss], ['maxDrawdown', maxDrawdown], ['split', split]])
      if (!(typeof v === 'number' && v > 0 && v <= 100)) fail(`${where} : ${k} illisible ${JSON.stringify(v)}`);
    if (!['static', 'trailing'].includes(c.drawdownType)) fail(`${where} : type de drawdown « ${c.drawdownType} » inconnu`);
    if (typeof c.priceKey !== 'string') fail(`${where} : sans priceKey`);
    const plans = sizes
      .map(({ key, size, row }) => {
        const v = row[c.priceKey];
        const price = v && typeof v === 'object' && '@call' in v ? maxPrice(v, `${where} ${key}`) : v;
        if (price == null) return null; // taille non vendue pour ce compte (Max 100K / 200K le 02/12/2026)
        if (typeof price !== 'number' || price < 5 || price > 10_000 || price / size > 0.05 || price / size < 0.0005)
          fail(`${where} ${key} : prix aberrant (${JSON.stringify(v)})`);
        return { size, price };
      })
      .filter(Boolean)
      .sort((a, b) => a.size - b.size);
    if (!plans.length) fail(`${where} : aucune taille en vente`);
    return { id, variant: c.variant, stepsN, targets, dailyLoss, maxDrawdown, ddType: cap(c.drawdownType), split, plans };
  });
  return { sizes: sizes.map(({ key, size }) => ({ key, size })), programs, maxList: max.list, maxRules: max.rules };
}

// ---------------------------------------------------------------------------------------------
// 2. Le règlement
// ---------------------------------------------------------------------------------------------

/** Une cellule « $500 (10%) » -> { usd: 500, pct: 10 }. */
const targetCell = (s) => {
  const m = String(s).match(/^\$([\d,]+(?:\.\d+)?)\s*\((\d+(?:\.\d+)?)%\)$/);
  return m ? { usd: Number(m[1].replace(/,/g, '')), pct: Number(m[2]) } : null;
};

/**
 * Les tableaux de la section « Account Sizes & Challenge Fees » :
 * { types, sizes, tables: [{ heading, variant, stepsN, rows: [{ size, price, targets, dailyLoss, maxDrawdown, ddType }] }], split }.
 */
export function rulesOf(html) {
  if (typeof html !== 'string' || html.length < 1000) fail(`${PROPR_RULES} absente ou vide`);
  const start = html.search(/<h2\b[^>]*\bid="heading-account-sizes"/);
  if (start === -1) fail(`${PROPR_RULES} sans section « Account Sizes & Challenge Fees »`);
  const end = html.indexOf('<h2', start + 4);
  const sec = html.slice(start, end === -1 ? undefined : end);
  const intro = text(sec).match(/offers (\w+) challenge types? across (\w+) account sizes/i);
  if (!intro) fail(`${PROPR_RULES} : phrase « Propr offers … challenge types across … account sizes » introuvable`);
  const tables = [...sec.matchAll(/<h3\b[^>]*>([\s\S]*?)<\/h3>\s*(?:<div\b[^>]*>\s*)*<table\b[^>]*>([\s\S]*?)<\/table>/g)].map((m) => {
    const heading = text(m[1]);
    const hm = heading.match(/^([A-Za-z]+)\s+(\d+)-Step$/i);
    if (!hm) fail(`${PROPR_RULES} : tableau « ${heading} » au nom inconnu`);
    const stepsN = Number(hm[2]);
    const heads = [...m[2].matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/g)].map((x) => text(x[1]).toLowerCase());
    const col = (label) => heads.indexOf(label);
    const targetCols = stepsN === 1 ? [col('performance target')] : Array.from({ length: stepsN }, (_, k) => col(`step ${k + 1} target`));
    const cols = { size: col('account size'), fee: col('fee'), daily: col('max daily loss'), dd: col('max drawdown') };
    const known = new Set([...Object.values(cols), ...targetCols]);
    if ([...known].some((i) => i === -1) || known.size !== heads.length) fail(`${heading} : colonnes inconnues (${heads.join(' | ')})`);
    const rows = [...m[2].matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/g)]
      .map((r) => [...r[1].matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/g)].map((c) => text(c[1])))
      .filter((cells) => cells.length)
      .map((cells) => {
        const size = money(cells[cols.size]);
        const price = money(cells[cols.fee]);
        const targets = targetCols.map((i) => targetCell(cells[i]));
        const dailyLoss = Number(cells[cols.daily].match(/^(\d+(?:\.\d+)?)%$/)?.[1]);
        const dd = cells[cols.dd].match(/^(\d+(?:\.\d+)?)%\s*\((static|trailing)\)$/i);
        if (!Number.isInteger(size) || !(price > 0) || targets.some((t) => !t) || !(dailyLoss > 0) || !dd)
          fail(`${heading} : ligne illisible (${cells.join(' | ')})`);
        for (const t of targets) if (Math.abs(t.usd - (size * t.pct) / 100) > 0.5) fail(`${heading} ${size} : objectif $${t.usd} qui n'est pas ${t.pct} %`);
        return { size, price, targets: targets.map((t) => t.pct), dailyLoss, maxDrawdown: Number(dd[1]), ddType: cap(dd[2].toLowerCase()) };
      });
    if (!rows.length) fail(`${heading} : tableau vide`);
    return { heading, variant: hm[1].toLowerCase(), stepsN, rows };
  });
  const types = count(intro[1]);
  const sizeCount = count(intro[2]);
  if (tables.length !== types) fail(`${PROPR_RULES} annonce ${intro[1]} types de challenge, ${tables.length} tableaux lus`);
  const sizes = [...new Set(tables.flatMap((t) => t.rows.map((r) => r.size)))];
  if (sizes.length !== sizeCount) fail(`${PROPR_RULES} annonce ${intro[2]} tailles, ${sizes.length} lues`);
  const split = Number(text(html).match(/You keep\s*(\d{1,3})%\s*of all profits/i)?.[1]);
  if (!(split > 0)) fail(`${PROPR_RULES} : split illisible (« You keep X% of all profits »)`);
  return { tables, sizes, split };
}

// ---------------------------------------------------------------------------------------------
// 3. La page Max
// ---------------------------------------------------------------------------------------------

/**
 * /max : { rules: { target, floor, split, dailyLoss }, sizes, offer: { pct, first } | null, struck, from, markets }.
 * L'offre = le bouton « Copy code … » (code lu pour rien) et sa phrase (« 30% off your first Max »).
 * markets = la section « MARKETS » de « Build Your Max » : { names, sentence } (null si la page n'en a plus).
 */
export function maxPageOf(html) {
  if (typeof html !== 'string' || html.length < 1000) fail(`${PROPR_MAX} absente ou vide`);
  const dl = Object.fromEntries([...html.matchAll(/<dt\b[^>]*>([\s\S]*?)<\/dt>\s*<dd\b[^>]*>([\s\S]*?)<\/dd>/g)].map((m) => [text(m[1]).toLowerCase(), text(m[2])]));
  const pctOf = (k) => Number(String(dl[k] ?? '').match(/^(\d+(?:\.\d+)?)%$/)?.[1]);
  const all = text(html);
  const rules = {
    target: pctOf('target'),
    floor: pctOf('static floor'),
    split: pctOf('reward split'),
    dailyLoss: Number(all.match(/Every Max has an? (\d+(?:\.\d+)?)% daily loss limit/i)?.[1]),
  };
  for (const [k, v] of Object.entries(rules)) if (!(v > 0)) fail(`${PROPR_MAX} : règle « ${k} » illisible`);
  const sizes = [...html.matchAll(/<button\b[^>]*role="radio"[^>]*>\s*\$(\d+)K\s*<\/button>/g)].map((m) => Number(m[1]) * 1000);
  if (!sizes.length) fail(`${PROPR_MAX} : tailles ($5K …) introuvables`);

  const offers = [...html.matchAll(/<button\b[^>]*aria-label="Copy code ([^"]+)"[^>]*>([\s\S]*?)<\/button>\s*(?:<p\b[^>]*>([\s\S]*?)<\/p>)?/g)].map((m) => {
    const label = text(m[2]).split(m[1]).join(' ').replace(/\s+/g, ' ').trim();
    const pct = Number(label.match(/(\d{1,2}(?:\.\d+)?)\s*% off\b/i)?.[1]);
    if (!(pct > 0 && pct < 100)) fail(`${PROPR_MAX} : offre au taux illisible (« ${label} »)`);
    if (!/\bMax\b/.test(label)) fail(`${PROPR_MAX} : offre qui ne dit pas qu'elle porte sur Max (« ${label} ») : à relire`);
    const small = text(m[3] ?? '');
    return { pct, first: /\bfirst\b/i.test(label) || /\bfirst-time\b/i.test(small) };
  });
  if (new Set(offers.map((o) => `${o.pct}|${o.first}`)).size > 1) fail(`${PROPR_MAX} : plusieurs offres différentes`);
  const struck = [...html.matchAll(/<s\b[^>]*>\s*\$([\d,]+(?:\.\d+)?)\s*<\/s>\s*<p\b[^>]*>\s*\$([\d,]+(?:\.\d+)?)\s*<\/p>/g)].map((m) => ({
    list: Number(m[1].replace(/,/g, '')),
    now: Number(m[2].replace(/,/g, '')),
  }));
  const from = [...all.matchAll(/From \$([\d,]+(?:\.\d+)?)/g)].map((m) => Number(m[1].replace(/,/g, '')));
  return { rules, sizes, offer: offers[0] ?? null, struck, from, markets: maxMarketsOf(html) };
}

/**
 * La section « MARKETS » de /max : une ligne par marché (« S&P 500 », « 40x », « On ») puis la phrase
 * « All four come with every Max. … ». -> { count, title } ; null sans section ; lève si la phrase ne dit
 * plus combien, ou un autre nombre que la liste.
 */
function maxMarketsOf(html) {
  const sec = html.match(/<h3\b[^>]*>(?:\s*<span\b[^>]*>\s*<\/span>)?\s*MARKETS\s*<\/h3>\s*<ul\b[^>]*>([\s\S]*?)<\/ul>\s*(?:<p\b[^>]*>([\s\S]*?)<\/p>)?/i);
  if (!sec) return null;
  const names = [...sec[1].matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/g)].map((li) => text(li[1].match(/<span\b[^>]*>([\s\S]*?)<\/span>/)?.[1] ?? ''));
  if (!names.length || names.some((n) => !n)) fail(`${PROPR_MAX} : marchés de Max illisibles`);
  const sentence = text(sec[2] ?? '').match(/^All (\w+) come with every Max\b/i);
  const n = sentence ? count(sentence[1]) : null;
  if (!n) fail(`${PROPR_MAX} : plus de nombre de marchés lisible (« All four come with every Max »)`);
  if (n !== names.length) fail(`${PROPR_MAX} : « ${sentence[0]} » mais ${names.length} marchés listés (${names.join(', ')})`);
  return { count: n, title: `${sentence[0]}: ${names.join(' · ')}` };
}

// ---------------------------------------------------------------------------------------------
// 4. Le bandeau promo
// ---------------------------------------------------------------------------------------------

/** Le bandeau affiché à `at` : null s'il n'y en a pas ou s'il ne promet aucune remise ; lève s'il en promet une. */
export function bannerOf(banner, at) {
  if (!banner || banner.error) fail(`bandeau promo (${PROPR_FLAGS}) illisible : ${banner?.error ?? 'absent du relevé'}`);
  const p = banner.payload;
  if (!banner.enabled || !p || p.enabled !== true) return null;
  if ((p.startsAt && at < Date.parse(p.startsAt)) || (p.endsAt && at > Date.parse(p.endsAt))) return null;
  const en = (x) => (x && typeof x === 'object' ? x.en : null);
  const words = [p.banner?.message, p.banner?.messageMobile, p.dialog?.chip, p.dialog?.title, p.dialog?.subtitle, p.dialog?.body].map(en).filter(Boolean).join(' · ');
  if (p.code || /\d\s*%\s*off\b/i.test(words))
    fail(`bandeau promo « ${p.campaignId} » avec une remise (« ${words} ») : à quels comptes elle s'applique n'est pas encore lu, à relire`);
  return { campaignId: p.campaignId, words };
}

// ---------------------------------------------------------------------------------------------
// 5. L'univers (/universe)
// ---------------------------------------------------------------------------------------------

const esc = (s) => s.replace(/[$]/g, '\\$');

/** La liste de chaînes `name=[…]` du script de /universe (une seule définition, sinon lève). */
function stringList(code, name) {
  const found = [...code.matchAll(new RegExp(`(?:\\blet |,)${esc(name)}=\\[`, 'g'))]
    .map((m) => jsLiteral(code, m.index + m[0].length - 1).value)
    .filter((v) => Array.isArray(v) && v.length && v.every((x) => typeof x === 'string'));
  if (new Set(found.map((v) => JSON.stringify(v))).size !== 1) fail(`${PROPR_UNIVERSE} : liste « ${name} » du script introuvable ou en double`);
  return found[0];
}

/**
 * Comment le script de /universe range un actif (repris de son code minifié, noms de variables lus) :
 * { dexes: ['', 'xyz'], main: { exact, fx }, xyz: { exact, index, commodity, commodityExact, fx }, order }.
 * order = les catégories de ses boutons de filtre, dans leur ordre, avec la clé de leur libellé.
 */
export function universeRules(code) {
  if (typeof code !== 'string' || !code.includes('"/api/universe/config"') || !/"whitelisted"===/.test(code))
    fail(`${PROPR_UNIVERSE} : script qui compte les actifs introuvable (/api/universe/config, « whitelisted »)`);
  const dexes = [...code.matchAll(/JSON\.stringify\(\{type:"metaAndAssetCtxs"(?:,dex:"([\w-]+)")?\}\)/g)].map((m) => m[1] ?? '');
  if (JSON.stringify(dexes) !== '["","xyz"]') fail(`${PROPR_UNIVERSE} : le script lit d'autres marchés Hyperliquid (${JSON.stringify(dexes)}) : à relire`);
  const id = '[\\w$]+';
  const main = code.match(new RegExp(`"([A-Z]+)"===\\((${id})=${id}\\.toUpperCase\\(\\)\\)\\?"equity":(${id})\\.some\\((${id})=>\\2\\.includes\\(\\4\\)\\)\\?"fx":"crypto"`));
  const xyz = code.match(
    new RegExp(
      `"([A-Z]+)"===\\((${id})=${id}\\.toUpperCase\\(\\)\\)\\?"equity":(${id})\\.some\\((${id})=>\\2\\.includes\\(\\4\\)\\)\\?"index":(${id})\\.some\\((${id})=>\\2\\.includes\\(\\6\\)\\)\\|\\|(${id})\\.includes\\(\\2\\)\\?"commodity":(${id})\\.some\\((${id})=>\\2\\.includes\\(\\9\\)\\)\\?"fx":"equity"`,
    ),
  );
  if (!main || !xyz) fail(`${PROPR_UNIVERSE} : rangement des actifs par catégorie illisible dans le script`);
  const order = [...code.matchAll(/\["(\w+)",[\w$]+\("filters\.(\w+)"\),[\w$]+\("\1"\)\]/g)].map((m) => ({ key: m[1], label: m[2] }));
  if (!order.length) fail(`${PROPR_UNIVERSE} : boutons de catégorie (« Crypto (81) ») illisibles dans le script`);
  return {
    dexes,
    main: { exact: main[1], fx: stringList(code, main[3]) },
    xyz: { exact: xyz[1], index: stringList(code, xyz[3]), commodity: stringList(code, xyz[5]), commodityExact: stringList(code, xyz[7]), fx: stringList(code, xyz[8]) },
    order,
  };
}

/**
 * Les marchés de la firme : { count, title }, le compte que /universe affiche (« 141 assets available to
 * trade on Propr ») et, au survol, cette phrase et le compte par catégorie de ses boutons (sauf les vides).
 */
export function universeOf(u) {
  if (!u || u.error) fail(`${PROPR_UNIVERSE} illisible : ${u?.error ?? 'absent du relevé'}`);
  const words = u.messages;
  const sentence = words?.assetsAvailable;
  if (typeof sentence !== 'string' || !sentence.includes('{count}')) fail(`${PROPR_UNIVERSE} : phrase « {count} assets available to trade on Propr » introuvable`);
  const rules = universeRules(u.code?.text);
  const list = u.config?.assets;
  if (!Array.isArray(list) || !list.length) fail(`${PROPR_UNIVERSE_CONFIG} vide`);
  // Comme le script : un actif « whitelisted » se cherche sous son nom et sans « xyz: » / « para: ».
  const allowed = new Set();
  for (const a of list)
    if (a?.status === 'whitelisted') {
      allowed.add(a.asset);
      allowed.add(a.asset.replace('xyz:', '').replace('para:', ''));
    }
  const has = (any, s) => any.some((x) => s.includes(x));
  const cats = [];
  for (const dex of rules.dexes) {
    const rows = u.hyperliquid?.[dex || 'main'];
    if (!Array.isArray(rows) || !rows.length) fail(`${HYPERLIQUID_INFO} : marchés${dex ? ` du dex « ${dex} »` : ''} absents du relevé`);
    for (const [rawName, markPx, openInterest] of rows) {
      if (dex && rawName.includes('@')) continue;
      const name = dex ? rawName.replace(`${dex}:`, '') : rawName;
      if (!allowed.has(name)) continue;
      const px = parseFloat(markPx || '0');
      if (!(px > 0) || !(parseFloat(openInterest || '0') * px > 0)) continue; // le script ne montre pas un actif sans prix ni open interest
      const U = name.toUpperCase();
      const r = dex ? rules.xyz : rules.main;
      cats.push(
        U === r.exact
          ? 'equity'
          : dex
            ? has(r.index, U)
              ? 'index'
              : has(r.commodity, U) || r.commodityExact.includes(U)
                ? 'commodity'
                : has(r.fx, U)
                  ? 'fx'
                  : 'equity'
            : has(r.fx, U)
              ? 'fx'
              : 'crypto',
      );
    }
  }
  if (!cats.length) fail(`${PROPR_UNIVERSE} : aucun actif compté`);
  const parts = rules.order
    .filter(({ key }) => key !== 'all' && key !== 'new')
    .map(({ key, label }) => {
      const name = words.filters?.[label];
      if (typeof name !== 'string' || !name) fail(`${PROPR_UNIVERSE} : libellé « filters.${label} » introuvable`);
      return { name, n: cats.filter((c) => c === key).length };
    });
  if (parts.reduce((a, p) => a + p.n, 0) !== cats.length) fail(`${PROPR_UNIVERSE} : des actifs hors de toute catégorie`);
  const title = `${sentence.replace('{count}', String(cats.length))}: ${parts.filter((p) => p.n > 0).map((p) => `${p.name} ${p.n}`).join(' · ')}`;
  return { count: cats.length, title };
}

// ---------------------------------------------------------------------------------------------
// Le tout
// ---------------------------------------------------------------------------------------------

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * Snapshot -> { programs, promo, pairs } dans la forme exacte de public/data/perps-firms.json.
 * checkedOn : date du relevé (« 2026-12-02 ») ; previous : l'entrée propr du JSON actuel (ses `note`).
 */
export function proprPerpsFromSnapshot(snap, { checkedOn, previous } = {}) {
  const at = Date.parse(snap?.fetchedAt ?? (checkedOn ? `${checkedOn}T12:00:00Z` : ''));
  if (!Number.isFinite(at)) fail('heure de lecture inconnue (fetchedAt)');
  const day = checkedOn ?? new Date(at).toISOString().slice(0, 10);

  const grid = homeGrid(snap.pricing, snap.maxModule);
  const rules = rulesOf(snap.rules?.html);
  const maxPage = maxPageOf(snap.max?.html);
  bannerOf(snap.banner, at);
  const pairs = universeOf(snap.universe);

  // Chaque tableau du règlement a sa colonne dans la grille, et dit la même chose qu'elle.
  for (const t of rules.tables) {
    const g = grid.programs.find((p) => p.variant === t.variant && p.stepsN === t.stepsN);
    if (!g) fail(`« ${t.heading} » au règlement mais absent de la grille de l'accueil`);
    const want = t.rows.map((r) => ({ size: r.size, price: r.price })).sort((a, b) => a.size - b.size);
    if (!same(g.plans, want)) fail(`${t.heading} : prix de l'accueil ${JSON.stringify(g.plans)} ≠ règlement ${JSON.stringify(want)}`);
    for (const r of t.rows) {
      const got = { targets: r.targets, dailyLoss: r.dailyLoss, maxDrawdown: r.maxDrawdown, ddType: r.ddType };
      const home = { targets: g.targets, dailyLoss: g.dailyLoss, maxDrawdown: g.maxDrawdown, ddType: g.ddType };
      if (!same(got, home)) fail(`${t.heading} ${r.size} : règles du règlement ${JSON.stringify(got)} ≠ accueil ${JSON.stringify(home)}`);
    }
    if (g.split !== rules.split) fail(`${t.heading} : split ${g.split} % sur l'accueil, ${rules.split} % au règlement`);
  }

  // Le compte Max : la page /max dit la même chose que la grille.
  const offer = maxPage.offer;
  for (const g of grid.programs) {
    const inRules = rules.tables.some((t) => t.variant === g.variant && t.stepsN === g.stepsN);
    if (inRules) continue;
    if (g.variant !== 'max' || g.stepsN !== 1) fail(`colonne ${g.id} sur l'accueil, absente du règlement ${PROPR_RULES} : à relire`);
    const page = { target: maxPage.rules.target, floor: maxPage.rules.floor, split: maxPage.rules.split, dailyLoss: maxPage.rules.dailyLoss, ddType: 'Static' };
    const home = { target: g.targets[0], floor: g.maxDrawdown, split: g.split, dailyLoss: g.dailyLoss, ddType: g.ddType };
    if (!same(page, home)) fail(`Max : règles de ${PROPR_MAX} ${JSON.stringify(page)} ≠ accueil ${JSON.stringify(home)}`);
    const sizes = g.plans.map((p) => p.size);
    if (!same([...maxPage.sizes].sort((a, b) => a - b), sizes)) fail(`Max : tailles de ${PROPR_MAX} ${maxPage.sizes.join(', ')} ≠ accueil ${sizes.join(', ')}`);
    for (const s of maxPage.struck) {
      const plan = g.plans.find((p) => p.price === s.list);
      if (!plan) fail(`Max : prix barré $${s.list} sur ${PROPR_MAX}, aucun compte Max à ce prix sur l'accueil`);
      if (!offer || Math.abs(discounted(s.list, offer.pct) - s.now) > 0.005) fail(`Max : $${s.list} -> $${s.now} sur ${PROPR_MAX}, pas l'offre lue (${offer?.pct ?? 'aucune'} %)`);
    }
    const cheapest = Math.min(...g.plans.map((p) => (offer ? discounted(p.price, offer.pct) : p.price)));
    for (const f of maxPage.from) if (Math.abs(f - cheapest) > 0.005) fail(`Max : « From $${f} » sur ${PROPR_MAX}, $${cheapest} lu`);
    if (!maxPage.markets) fail(`${PROPR_MAX} : section « MARKETS » (marchés de Max) introuvable`);
  }
  if (offer && !grid.programs.some((g) => g.variant === 'max')) fail(`offre Max sur ${PROPR_MAX} mais aucun compte Max sur l'accueil`);

  const notes = new Map((previous?.programs ?? []).map((p) => [p.name, p.note ?? '']));
  const programs = grid.programs.map((g) => {
    const t = rules.tables.find((x) => x.variant === g.variant && x.stepsN === g.stepsN);
    const label = t ? t.heading.split(/\s+/)[0] : cap(g.variant);
    const name = g.stepsN === 1 ? label : `${label} ${g.stepsN}-Step`;
    const onOffer = offer && g.variant === 'max';
    const isMax = !t && g.variant === 'max';
    return {
      name,
      // DETAILS / FUNDED de app/prop-firms/perps.ts : le 1er mot du nom, sauf un 2-Step (« Classic 2-Step »).
      ...(g.stepsN > 1 ? { rulesKey: name } : {}),
      steps: g.stepsN === 1 ? '1 step' : `${g.stepsN} steps`,
      split: `${g.split}%`,
      profitTarget: g.targets.map((x) => `${x}%`).join(' → '),
      maxDrawdown: `${g.maxDrawdown}%`,
      ddType: g.ddType,
      dailyLoss: `${g.dailyLoss}%`,
      // Max n'a que les marchés de /max ; les autres comptes, ceux de /universe (pairs de la firme).
      ...(isMax ? { pairs: maxPage.markets } : {}),
      note: notes.get(name) ?? '',
      plans: g.plans.map(({ size, price }) => ({ size, price, promoPrice: onOffer ? discounted(price, offer.pct) : null })),
    };
  });
  const names = programs.map((p) => p.name);
  if (new Set(names).size !== names.length) fail(`deux comptes au même nom (${names.join(', ')})`);

  const promo = offer
    ? { code: PROPR_CODE, discountPct: offer.pct, endsAt: null, ...(offer.first ? { firstPurchase: true } : {}), lastChecked: day }
    : null;
  return { programs, promo, pairs };
}

// ---------------------------------------------------------------------------------------------
// Réseau
// ---------------------------------------------------------------------------------------------

/**
 * Les scripts que charge l'accueil, celui de la page d'abord. Les <script src> ne listent que le socle ;
 * les autres (dont app/page-<hash>.js) sont nommés dans le flux RSC de la page, sans « /_next/ » devant.
 */
export function chunkUrls(html) {
  const paths = [...new Set([...String(html).matchAll(/static\/chunks\/[A-Za-z0-9_\-/.[\]%]+?\.js/g)].map((m) => m[0]))];
  const rank = (p) => (/\/app\/page-/.test(p) ? 0 : /\/chunks\/\d+-/.test(p) ? 1 : 2);
  return paths.sort((a, b) => rank(a) - rank(b)).map((p) => `${PROPR_SITE}/_next/${p}`);
}

async function postJsonDefault(url, body) {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status} sur ${url}`);
  return res.json();
}

/**
 * /universe : les textes de la page (« {count} assets available to trade on Propr », libellés des filtres),
 * le module de son script qui compte les actifs, la liste de /api/universe/config et les marchés Hyperliquid
 * que ce script lit (nom, prix, open interest). Une erreur réseau -> { url, error } (la lecture lèvera).
 */
async function readUniverse(fetchText, postJson) {
  try {
    const html = await fetchText(PROPR_UNIVERSE);
    const flat = String(html).replace(/\\"/g, '"');
    const at = flat.indexOf('"universePage":{');
    const messages = at === -1 ? null : jsLiteral(flat, at + '"universePage":'.length).value;
    const urls = chunkUrls(html).sort((a, b) => Number(!a.includes('/app/universe/')) - Number(!b.includes('/app/universe/')));
    let code = null;
    for (const url of urls) {
      const js = await fetchText(url).catch(() => '');
      const i = js.indexOf('"/api/universe/config"');
      if (i !== -1) {
        code = { url, ...moduleAround(js, i) };
        break;
      }
    }
    const config = JSON.parse(await fetchText(PROPR_UNIVERSE_CONFIG));
    const assets = (config?.data ?? []).map((a) => ({ asset: a.asset, status: a.status }));
    const hyperliquid = { url: HYPERLIQUID_INFO };
    const dexes = code ? [...code.text.matchAll(/JSON\.stringify\(\{type:"metaAndAssetCtxs"(?:,dex:"([\w-]+)")?\}\)/g)].map((m) => m[1] ?? '') : [];
    for (const dex of dexes) {
      const [meta, ctxs] = await postJson(HYPERLIQUID_INFO, dex ? { type: 'metaAndAssetCtxs', dex } : { type: 'metaAndAssetCtxs' });
      hyperliquid[dex || 'main'] = (meta?.universe ?? []).map((m, k) => [m.name, ctxs?.[k]?.markPx ?? null, ctxs?.[k]?.openInterest ?? null]);
    }
    return { url: PROPR_UNIVERSE, messages, code, config: { url: PROPR_UNIVERSE_CONFIG, assets }, hyperliquid };
  } catch (e) {
    return { url: PROPR_UNIVERSE, error: e.message };
  }
}

/**
 * Lit le site : /rules, /max, l'accueil et ses scripts (jusqu'au module « Pricing », au module Max, à la
 * clé publique PostHog et au nom du drapeau du bandeau), le bandeau, puis /universe. Rend le snapshot que
 * proprPerpsFromSnapshot lit (la fixture garde cette forme). fetchText(url) lève si la page ne répond pas.
 */
export async function readProprPerps({ fetchText = (url) => fetchPageText(url), postJson = postJsonDefault, now = () => new Date() } = {}) {
  const fetchedAt = now().toISOString();
  const home = await fetchText(PROPR_HOME);
  const rules = await fetchText(PROPR_RULES);
  const max = await fetchText(PROPR_MAX);
  let pricing = null;
  let maxModule = null;
  let token = null;
  let flagKey = null;
  for (const url of chunkUrls(home)) {
    if (pricing && maxModule && token && flagKey) break;
    let js;
    try {
      js = await fetchText(url);
    } catch {
      continue; // un script illisible : ce qu'il portait manquera, et la lecture lèvera plus loin
    }
    if (!pricing) {
      const i = js.search(/priceKey:"/);
      if (i !== -1) pricing = { url, ...moduleAround(js, i) };
    }
    if (!maxModule) {
      const i = js.search(/listCents:\d/);
      if (i !== -1) maxModule = { url, ...moduleAround(js, i) };
    }
    token ??= js.match(/"(phc_[A-Za-z0-9]{20,})"/)?.[1] ?? null;
    flagKey ??= js.match(/"(promo-banner_prod)"/)?.[1] ?? null;
  }
  let banner;
  if (!token || !flagKey) banner = { url: PROPR_FLAGS, error: `${token ? 'drapeau « promo-banner_prod »' : 'clé PostHog'} introuvable dans les scripts de ${PROPR_HOME}` };
  else {
    try {
      const d = await postJson(PROPR_FLAGS, { token, distinct_id: 'anonymous-reader' });
      const f = d?.flags?.[flagKey];
      banner = { url: PROPR_FLAGS, key: flagKey, enabled: f?.enabled === true, payload: f?.metadata?.payload ? JSON.parse(f.metadata.payload) : null };
    } catch (e) {
      banner = { url: PROPR_FLAGS, error: e.message };
    }
  }
  return {
    source: PROPR_PERPS_SOURCE,
    fetchedAt,
    rules: { url: PROPR_RULES, html: slimHtml(rules) },
    max: { url: PROPR_MAX, html: slimHtml(max) },
    pricing,
    maxModule,
    banner,
    universe: await readUniverse(fetchText, postJson),
  };
}
