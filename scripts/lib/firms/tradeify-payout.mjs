/**
 * Règles du 1er payout Tradeify, plan par plan (lib/best-deals.mjs, PayoutRules).
 * Lues le 28/11/2026 sur les pages d'aide liées depuis tradeify.co, et sur les cartes
 * https://tradeify.co/#pricing. Une phrase qui manque : le programme entier ne rend
 * pas la clé (jamais un objet partiel). Les deux parcours Select (Daily et Flex) ne
 * se mélangent pas : une clé n'est rendue que si les deux disent le même chiffre.
 *
 * Growth — https://help.tradeify.co/en/articles/11083796-growth-funded-account-payout-policy
 *   « Traders receive 90% of the payout amount requested. »
 *   « Abide by the 35% Consistency Rule »
 *   « 5 or more of the Trading Days must show a profit greater than: $100 / $150 / $200 / $250 »
 *   « your balance must reach at least $26,500 on a $25,000 account, $53,000 … $104,500 … $156,500 »
 *     → profit à montrer (solde exigé − taille), pas un buffer qui resterait : l'exemple retire
 *     en dessous de ce solde (« you can request up to a $1,500 payout. This leaves your remaining balance at $51,500 »).
 *   « The minimum payout amounts are: $250 / $500 / $1,000 / $1,500 »
 *   « $1,000 for every payout » (25k) ; « $1,500 / $2,000 / $2,500 for Payout 1 » (50k / 100k / 150k)
 * Lightning — https://help.tradeify.co/en/articles/10495932-lightning-funded-account-payout-policy
 *   « 90% » ; « 20% Consistency Rule for the first payout » ; « The minimum payout amount is $1,000. »
 *   « Payout 1 Profit Goal is $1,500 / $3,000 / $6,000 / $9,000 »
 *   « $1,000 for every payout » (25K) ; « $2,000 / $2,500 / $3,000 for Payouts 1, 2, and 3 »
 *   « No Minimum Trading Day Count. » contredit la carte du 28/11/2026 (« Payout Frequency » « 5 Days ») :
 *   minDays n'est rendu que si la carte dit la même chose.
 * Select — https://help.tradeify.co/en/articles/12853966-select-flex-and-select-daily-payout-policies
 *   « Profit Split: 90 Trader / 10 Tradeify » et « 90% trader / 10% firm »
 *   « Minimum Payout $250 » sur les deux parcours (25K–150K)
 *   Consistency « None » sur les deux parcours. Le 300K : sa page
 *   https://help.tradeify.co/en/articles/17845238-300k-select-account-permanent-plan
 *   (« 90% to the trader » ; « It is removed on both the Flex and Daily funded paths. »).
 *   Le $250 n'y est pas écrit.
 * Miami V2 — https://help.tradeify.co/en/articles/18370624-miami-plan-v1-v2-faq
 *   « Minimum payout (gross, sim) $200 $400 $600 » ; « V2: 80% is paid to you »
 *   « you can only request up to the $12,000 » ; « as soon as you hit profits above the minimum threshold »
 * Définition — https://help.tradeify.co/en/articles/10468320-rules-consistency-rule
 *   « no single day's profit … at or below your account's consistency percentage »
 *   « There is no consistency rule for Select accounts in funded mode. »
 */

export const TRADEIFY_HELP_URLS = {
  growth: 'https://help.tradeify.co/en/articles/11083796-growth-funded-account-payout-policy',
  lightning: 'https://help.tradeify.co/en/articles/10495932-lightning-funded-account-payout-policy',
  select: 'https://help.tradeify.co/en/articles/12853966-select-flex-and-select-daily-payout-policies',
  select300: 'https://help.tradeify.co/en/articles/17845238-300k-select-account-permanent-plan',
  miami: 'https://help.tradeify.co/en/articles/18370624-miami-plan-v1-v2-faq',
};

const SIZES = [25000, 50000, 100000, 150000];
const RULE_ORDER = ['fundedDrawdown', 'profitBeforePayout', 'buffer', 'minPayout', 'maxPayout', 'minDays', 'winningDays', 'consistency', 'split'];

function ordered(plan) {
  const out = {};
  for (const key of RULE_ORDER) if (key in plan) out[key] = plan[key];
  return out;
}

export const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** Corps d'un article du centre d'aide, sinon la page entière, balises retirées. */
export function articleText(html) {
  const boxed = html.match(/<div class="[^"]*article_body[^"]*"[^>]*>([\s\S]*?)<\/div>\s*<div class="[^"]*related_articles/);
  const body = boxed ? boxed[1] : html;
  return body
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|h1|h2|h3|h4|li|tr|div|th|td)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#x27;|&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

const withoutLineComments = (html) => html.replace(/^[ \t]*\/\/.*$/gm, '');

/** « Payout Frequency » des cartes d'un programme, lignes en commentaire ignorées. null : bloc absent. */
export function cardFrequencies(cardHtml, varName) {
  if (!cardHtml) return null;
  const start = cardHtml.search(new RegExp(`const\\s+${varName}\\s*=`));
  if (start < 0) return null;
  const end = cardHtml.indexOf('</script>', start);
  const block = withoutLineComments(cardHtml.slice(start, end < 0 ? undefined : end));
  return [...block.matchAll(/["']Payout Frequency["']\s*,\s*["']([^"']+)["']/g)].map((m) => m[1]);
}

const money = (s) => Number(String(s).replace(/[$,]/g, ''));

function grab(text, re, label) {
  const m = text.match(re);
  if (!m) throw new Error(`phrase absente : ${label}`);
  return money(m[1]);
}

function growthRules(raw) {
  if (!raw) throw new Error('page absente');
  const text = norm(raw);
  const current = text.split('Payout Tiers for Accounts Purchased before September 12')[0];
  if (!text.includes('Traders receive 90% of the payout amount requested.')) throw new Error('split absent');
  if (!text.includes('Abide by the 35% Consistency Rule')) throw new Error('consistency absente');
  if (!text.includes('5 or more of the Trading Days must show a profit greater than:')) throw new Error('jours gagnants absents');
  const bal = text.match(
    /your balance must reach at least \$([\d,]+) on a \$([\d,]+) account, \$([\d,]+) on a \$([\d,]+) account, \$([\d,]+) on a \$([\d,]+) account, or \$([\d,]+) on a \$([\d,]+) account/,
  );
  if (!bal) throw new Error('seuils de solde absents');
  const maxRes = [
    /\$25k account is \$([\d,]+) for every payout/,
    /\$50k account, it is \$([\d,]+) for Payout 1/,
    /\$100k account, it is \$([\d,]+) for Payout 1/,
    /\$150k account, it is \$([\d,]+) for Payout 1/,
  ];
  const out = {};
  for (let i = 0; i < 4; i++) {
    const balance = money(bal[i * 2 + 1]);
    const size = money(bal[i * 2 + 2]);
    if (size !== SIZES[i]) throw new Error(`solde annoncé pour ${size}, pas ${SIZES[i]}`);
    const k = size / 1000;
    out[size] = {
      profitBeforePayout: balance - size,
      minPayout: grab(text, new RegExp(`\\$([\\d,]+) for \\$${k}k accounts`), `${k}k min`),
      maxPayout: grab(current, maxRes[i], `${k}k max`),
      winningDays: { count: 5, minProfit: grab(text, new RegExp(`\\$([\\d,]+) in profit for ${k}k accounts`), `${k}k day`) },
      consistency: 35,
      split: 90,
    };
  }
  return out;
}

function lightningRules(raw, cardHtml) {
  if (!raw) throw new Error('page absente');
  const text = norm(raw);
  if (!text.includes('Traders receive 90% of the payout amount requested.')) throw new Error('split absent');
  if (!text.includes('a 20% Consistency Rule for the first payout, then 25% for the second payout, and 30% for all subsequent payouts'))
    throw new Error('consistency absente');
  if (!text.includes('No Minimum Trading Day Count.')) throw new Error('jours minimum absents');
  const goals = text.match(
    /the Payout 1 Profit Goal is \$([\d,]+) on a \$([\d,]+) account, \$([\d,]+) on a \$([\d,]+) account, \$([\d,]+) on a \$([\d,]+) account, and \$([\d,]+) on a \$([\d,]+) account/,
  );
  if (!goals) throw new Error('profit goals absents');
  const min = grab(text, /The minimum payout amount is \$([\d,]+)/, 'minimum payout');
  const maxRes = [
    /\$25K account is \$([\d,]+) for every payout/,
    /\$50K account, it is \$([\d,]+) for Payouts 1/,
    /\$100K account, it is \$([\d,]+) for Payouts 1/,
    /\$150K account, it is \$([\d,]+) for Payouts 1/,
  ];
  const freqs = cardFrequencies(cardHtml, 'LightningData');
  const cardAgreesNone = freqs != null && freqs.length > 0 && freqs.every((f) => /^none$/i.test(f) || /no minimum/i.test(f));
  const out = {};
  for (let i = 0; i < 4; i++) {
    const goal = money(goals[i * 2 + 1]);
    const size = money(goals[i * 2 + 2]);
    if (size !== SIZES[i]) throw new Error(`profit goal annoncé pour ${size}`);
    const plan = {
      profitBeforePayout: goal,
      minPayout: min,
      maxPayout: grab(text, maxRes[i], `${size} max`),
      consistency: 20,
      split: 90,
    };
    if (cardAgreesNone) plan.minDays = 0;
    out[size] = plan;
  }
  return out;
}

function selectRules(raw) {
  if (!raw) throw new Error('page absente');
  const text = norm(raw);
  if (!text.includes('Profit Split: 90 Trader / 10 Tradeify')) throw new Error('split Flex absent');
  if (!text.includes('Profit Split: 90% trader / 10% firm')) throw new Error('split Daily absent');
  if (!text.includes('Minimum Payout $250 $250')) throw new Error('minimum payout absent');
  if (text.split('Consistency Rule None None None None').length - 1 < 2) throw new Error('consistency funded illisible');
  const shared = { minPayout: 250, consistency: null, split: 90 };
  return { 25000: shared, 50000: shared, 100000: shared, 150000: shared };
}

function select300Rules(raw) {
  if (!raw) throw new Error('page absente');
  const text = norm(raw);
  if (!text.includes('90% to the trader, 10% to Tradeify, on both paths.')) throw new Error('split absent');
  if (!text.includes('It is removed on both the Flex and Daily funded paths.')) throw new Error('consistency absente');
  return { 300000: { consistency: null, split: 90 } };
}

function miamiRules(raw, cardHtml) {
  if (!raw) throw new Error('page absente');
  const text = norm(raw);
  const anchor = 'Miami V2 10K 25K 50K Profit target $1,000 $2,000 $3,500';
  const at = text.indexOf(anchor);
  if (at < 0) throw new Error('tableau V2 absent');
  const slice = text.slice(at, text.indexOf('How do I pass', at));
  if (!slice.includes('Minimum payout (gross, sim) $200 $400 $600')) throw new Error('minimums V2 absents');
  if (!text.includes('V2: 80% is paid to you, 10% goes into your live fund and 10% is kept by Tradeify.')) throw new Error('split V2 absent');
  if (!text.includes('There is no daily profit cap, so you can make as much as you like in one session, but you can only request up to the $12,000.'))
    throw new Error('plafond $12,000 absent');
  if (!text.includes('You can request payouts as soon as you hit profits above the minimum threshold.')) throw new Error('délai absent');
  const freqs = cardFrequencies(cardHtml, 'InterMiamiData');
  const waitsDays = freqs != null && freqs.some((f) => /^\d+\s*days$/i.test(f));
  const mins = [200, 400, 600];
  const out = {};
  [10000, 25000, 50000].forEach((size, i) => {
    const plan = { minPayout: mins[i], maxPayout: 12000, split: 80 };
    if (!waitsDays) plan.minDays = 0;
    out[size] = plan;
  });
  return out;
}

/**
 * @param {{ growth?: string, lightning?: string, select?: string, select300?: string, miami?: string, cardHtml?: string, errors?: string[] }} pages
 * @returns {{ bySize: Record<string, Record<number, object>>, warnings: string[] }}
 */
export function tradeifyPayoutRules(pages = {}) {
  const warnings = [...(pages.errors ?? [])];
  const bySize = {};
  const take = (name, fn) => {
    try {
      const plans = fn();
      if (!plans) return;
      const sized = {};
      for (const [size, plan] of Object.entries(plans)) sized[size] = ordered(plan);
      bySize[name] = { ...(bySize[name] ?? {}), ...sized };
    } catch (e) {
      warnings.push(`${name} : ${e.message}`);
    }
  };
  take('Growth', () => growthRules(pages.growth));
  take('Lightning', () => lightningRules(pages.lightning, pages.cardHtml));
  take('Select', () => selectRules(pages.select));
  take('Select 300K', () => select300Rules(pages.select300));
  if (bySize['Select 300K']) {
    bySize.Select = { ...(bySize.Select ?? {}), ...bySize['Select 300K'] };
    delete bySize['Select 300K'];
  }
  take('Inter Miami', () => miamiRules(pages.miami, pages.cardHtml));
  return { bySize, warnings };
}
