import fs from 'node:fs';

import { fetchPageText } from '../cf-fetch.mjs';
import { phrasePresente } from '../guet-firmes.mjs';

/**
 * Traders Launch, lu sur sa page d'accueil (https://traderslaunch.com), section #pricing.
 *
 * Depuis le 19/10/2026 la page n'a plus de cartes rendues cote serveur pour tout
 * ce qu'elle vend : un selecteur « Account » (Premium / Static / Early Access)
 * et un selecteur « Profit Split » (60 / 80 %, et 90 % sur Static) changent les
 * cartes dans le navigateur. Le HTML brut ne montre que l'etat par defaut
 * (Premium 80 % + Legacy NYC) : un fetch simple ne verrait jamais Static, et la
 * synchro du catalogue le retirerait du site. La lecture passe donc par
 * Playwright (installe dans le workflow), qui clique chaque onglet et relit les
 * cartes rendues (`readTradersLaunchPage`). Le parsing, lui, est une fonction
 * pure sur ce releve (`programsFromSnapshot`), testee sur une fixture.
 *
 * Ce qu'on lit, carte par carte (texte rendu, `innerText`) :
 *
 *     Static 25K                      <- titre : programme + taille
 *     80% Profit Split
 *     $25,000 starting capital        <- « · Legacy NYC » sur les Legacy
 *     $149                            <- le prix, juste avant « One-Time Fee »
 *     One-Time Fee
 *     EVALUATION ... SIMFUNDED ...    <- les regles de l'evaluation entre les deux
 *
 * plus le lien « Get Funded » de la carte
 * (`/auth/purchasing-signup?type=futures&size=25000&split=80&hours=2`).
 * Chaque fait est RECOUPE : la taille du titre, du capital et du lien, le split
 * du titre, du lien et de l'onglet choisi, le badge Legacy et `hours=1`. Un
 * desaccord arrete la firme (stale) plutot que de publier un prix mal attribue.
 *
 * Chaque split propose par un onglet est lu (Premium 60 / 80 %, Static 60 / 80 /
 * 90 %, Legacy NYC 55 / 80 % le 21/10/2026). Le prix principal du plan reste
 * celui du split 80 % (le choix par defaut de la page, et la convention du site
 * depuis le 13/09) ; les autres splits vont dans `splitPrices` ({"60": 119,
 * "90": 169}), que futures.ts affiche en lignes de prix. Angelo, 21/10/2026 :
 * « tant que y a sur leur site faut que ca sois sur nôtre site aussi », « si y a
 * une option 90% pk tu mettrais pas a 90% ».
 *
 * Aucune perte journaliere, sur tous les programmes (`dailyLoss: null`) : la page
 * traderslaunch.com/futures/rules n'en cite aucune, la FAQ Static ecrit « There
 * is no separate daily loss limit » (21/10/2026, voir programFrom).
 *
 * L'onglet des drops (« Early Access », renomme « TL Drops » sur la page relue le
 * 19/11/2026 ; des « drops » limites en quantite et en duree) devient
 * un programme « Drop » des qu'un drop y est en vente ; sans drop, il
 * n'ajoute rien. Un drop illisible est signale au journal sans arreter la firme.
 * Deux drops en vente en meme temps (« Drop #4 » et « Drop #3: Rapid », tous deux en 25K,
 * page du 02/12/2026) : un programme par drop, nomme comme le titre de sa section
 * (`dropsOnSale`).
 *
 * Depuis le 05/11/2026, #pricing a aussi un choix de plateforme (logos Volumetrica /
 * Hyperprop), des boutons `aria-pressed` comme les onglets ; le logo choisi porte le
 * mot « Selected ». Lu comme un onglet, il a publie ce jour-la un programme
 * « Selected », copie exacte de Premium (commit f6d346a). Un bouton dont le contenu
 * est un logo n'est pas un onglet (`accountLabels`), et deux onglets qui montrent les
 * memes cartes arretent la firme (`programsFromSnapshot`).
 * Un drop vendu sur une seule plateforme (TL Drop #2, « Hyperprop only », 26/10/2026)
 * n'a aucune carte sur la plateforme par defaut : l'onglet dit seulement « Show
 * Hyperprop Accounts ». La lecture clique alors ce bouton dans un navigateur
 * neuf, pour ne pas changer la plateforme des autres onglets. Ses cartes
 * montrent les trois splits en meme temps (pas de selecteur), un prix barre
 * (« List price ») et une perte journaliere, lus ici.
 */

export const TRADERSLAUNCH_URL = 'https://traderslaunch.com/';

/** La source citee dans l'alerte de synchro quand la tournee lit cette page. */
export const TRADERSLAUNCH_SOURCE = 'page traderslaunch.com';

/** Le split dont le prix est le prix principal du plan. */
export const PUBLISHED_SPLIT = 80;

/**
 * L'onglet des drops, publie seulement quand un drop est en vente : « Early Access »
 * jusqu'au 05/11/2026, « TL Drops » sur la page relue le 19/11/2026.
 */
const DROPS_TABS = ['Early Access', 'TL Drops'];
const isDropsTab = (account) => DROPS_TABS.includes(account);

/**
 * Les onglets « Account » parmi les boutons `aria-pressed` de #pricing, dans l'ordre.
 * Ni les splits (« 60% », « 80% »), ni le choix de plateforme : ses boutons sont des
 * logos (`<img>`), et le logo choisi dit « Selected » (page relue le 19/11/2026).
 * Le libelle est la premiere ligne du bouton (« Premium » dans « Premium\nEOD »).
 *
 * @param {Array<{text: string, logo: boolean}>|null} buttons  releves dans la page
 * @returns {string[]}
 */
export function accountLabels(buttons) {
  return (buttons ?? [])
    .filter((b) => !b.logo)
    .map((b) => String(b.text ?? '').trim())
    .filter((t) => t && !/^\d+%$/.test(t))
    .map((t) => t.split('\n')[0].trim());
}

/**
 * Le nom du programme publie pour un drop. Angelo, 26/10/2026 : « c des Drop et c pas
 * des early access c des Drop ».
 */
export const DROP_PROGRAM = 'Drop';

const BROWSER_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36';

/** « $1,000 », « $1 000 » (espace fine de leur formatage) -> 1000. Sinon null, jamais NaN. */
function money(raw) {
  if (raw == null) return null;
  const s = String(raw).replace(/[$,\s  ]/g, '');
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  return Number(s);
}

/** « Futures 100K » / « Static 25K » -> 100000 / 25000. */
function sizeFromHeading(heading) {
  const m = String(heading ?? '').match(/([\d.]+)\s*K\b/i);
  return m ? Math.round(Number(m[1]) * 1000) : null;
}

const lines = (text) =>
  String(text ?? '')
    .split('\n')
    .map((l) => l.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

/** La ligne qui suit `label` dans `ls` (exact, insensible a la casse), ou null. */
function after(ls, label) {
  const i = ls.findIndex((l) => l.toLowerCase() === label.toLowerCase());
  return i === -1 || i + 1 >= ls.length ? null : ls[i + 1];
}

/** Les libelles de la zone EVALUATION, pour savoir ou s'arrete une valeur. */
// Les drops ajoutent les leurs (cartes du 26/10 et du 19/11/2026).
const EVAL_LABELS = [
  'Profit Target',
  'Max Drawdown',
  'Best Day',
  'Session Profit Limit',
  'Days to Pass',
  'Consistency Rule',
  'Daily Loss Limit',
  'Minimum Days',
  'Starting Size',
  'Contract Limit',
];

/**
 * « $1 000 EODLocks at starting balance », « $1 000 EOD » + « Locks at starting
 * balance » (les Legacy le mettent sur deux lignes), « $500 staticDoes not trail ».
 * Rend le montant et une forme normalisee « EOD - Locks at starting balance ».
 */
function drawdown(ls) {
  const i = ls.findIndex((l) => l.toLowerCase() === 'max drawdown');
  if (i === -1 || i + 1 >= ls.length) return null;
  let raw = ls[i + 1];
  const next = ls[i + 2];
  if (next && !EVAL_LABELS.some((lb) => lb.toLowerCase() === next.toLowerCase()) && /^[A-Z][a-z]/.test(next)) {
    raw += ` ${next}`;
  }
  const m = raw.match(/^\$([\d,\s  ]+?)\s*(EOD|static)\s*(.*)$/i);
  if (!m) throw new Error(`drawdown illisible : « ${raw} »`);
  const kind = /^eod$/i.test(m[2]) ? 'EOD' : 'static';
  // « EOD trailing Stops trailing at $25,000 » (drops) : le « trailing » colle au type,
  // parfois sans espace (« EOD trailingStops trailing at $25,000 », drop du 19/11/2026).
  const qualifier = m[3].trim().replace(/^trailing\s*(?=\S)/i, '');
  return { amount: money(m[1]), type: qualifier ? `${kind} - ${qualifier}` : kind };
}

/**
 * « Contract Limit » des drops (cartes TL Drops du 19/11 et du 28/11/2026) : la valeur,
 * puis une explication collee sans espace par le rendu :
 *   « 10 micros total; no minisVolumetrica's platform limits each symbol to 10 on its own; ... »
 * On garde la valeur (« 10 micros total; no minis »), coupee la ou une minuscule touche une
 * majuscule qui commence un mot. Une valeur qui ne dit ni mini ni micro : null, jamais devinee.
 */
function contractLimit(raw) {
  if (raw == null) return null;
  const value = String(raw).split(/(?<=[a-z0-9%)])(?=[A-Z][a-z])/)[0].trim();
  return /\b(minis?|micros?)\b/i.test(value) ? value : null;
}

/** « Drop #4 · $25K » / « TL Drop #2 25K, » -> « Drop #4 » / « TL Drop #2 » : le nom que porte la carte d'un drop. */
function dropTitle(card) {
  return lines(card?.text)[0]?.replace(/\s*(?:·\s*)?\$?[\d.]+\s*K\b,?\s*$/i, '') ?? '';
}

/**
 * Les drops en vente dans leur onglet. Chaque carte porte le titre de sa section sur la page
 * (`section`, releve par readTradersLaunchPage). Une seule section, ou aucune : un seul drop,
 * le programme « Drop » (Angelo, 26/10/2026 : « c des Drop »). Plusieurs : un programme par
 * drop, nomme comme sa section (« Drop #4 », « Drop #3: Rapid »). Le 02/12/2026, les mettre
 * ensemble (deux cartes 25K) les a tous retires du site.
 *
 * @returns {Array<{name: string, title: string, splits: Array<{split: number|null, cards: object[]}>}>}
 *          `title` : le nom que portent les cartes (« Drop #4 », « Rapid »)
 */
export function dropsOnSale(view) {
  const splits = view?.splits ?? [];
  const sectionOf = (c) => c.section ?? null;
  const sections = [...new Set(splits.flatMap((s) => (s.cards ?? []).map(sectionOf)))];
  const one = sections.length <= 1;
  return (one ? [null] : sections).map((section) => {
    const own = one
      ? splits
      : splits
          .map((s) => ({ s, cards: (s.cards ?? []).filter((c) => sectionOf(c) === section) }))
          // Un split que seul un autre drop vend ne compte pas ; un split sans aucune carte reste signale.
          .filter(({ s, cards }) => cards.length || !s.cards?.length)
          .map(({ s, cards }) => ({ ...s, cards }));
    return { name: section ?? DROP_PROGRAM, title: dropTitle(own.flatMap((s) => s.cards ?? [])[0]), splits: own };
  });
}

/**
 * Une carte : son texte rendu et son lien « Get Funded ».
 * @param {string} programme  l'onglet sous lequel la carte a ete lue (ou 'Legacy NYC')
 * @param {number} chosenSplit  le split selectionne dans l'onglet au moment de la lecture
 * @param {boolean} drop  une carte de drop Early Access : pas de ligne « starting capital »
 */
function parseCard(programme, chosenSplit, card, drop = false) {
  const href = String(card?.href ?? '');
  const q = href.indexOf('?');
  const params = new URLSearchParams(q === -1 ? '' : href.slice(q + 1));
  const size = money(params.get('size'));
  if (size == null || size <= 0) throw new Error(`un lien « Get Funded » sans taille lisible (${href})`);
  const tag = `${programme} ${size / 1000}K`;

  const ls = lines(card.text);
  const heading = ls[0] ?? '';
  const capitalLine = ls.find((l) => /starting capital/i.test(l)) ?? null;
  const capital = capitalLine ? money(capitalLine.match(/^\$([\d,\s]+)/)?.[1]) : null;

  const feeAt = ls.findIndex((l) => /^one-time fee$/i.test(l));
  if (feeAt < 1) throw new Error(`${tag} : aucun prix « One-Time Fee » dans sa carte, la mise en page a change`);
  const price = money(ls[feeAt - 1]);
  if (price == null) throw new Error(`${tag} : prix illisible avant « One-Time Fee » (« ${ls[feeAt - 1]} »)`);

  const checks = [['son titre', sizeFromHeading(heading)]];
  if (!drop || capitalLine) checks.push(['son capital affiche', capital]);
  for (const [quoi, vu] of checks) {
    if (vu == null) throw new Error(`${tag} : ${quoi} est illisible, le gabarit a change`);
    if (vu !== size) {
      throw new Error(
        `le lien du compte ${size} et ${quoi} (${vu}) ne parlent pas du meme compte : ` +
          'leur gabarit a change, le mapping doit etre relu avant de publier un prix',
      );
    }
  }

  const split = money(params.get('split'));
  const splitAffiche = money(ls.find((l) => /^\d+% Profit Split$/i.test(l))?.match(/^(\d+)/)?.[1]);
  // chosenSplit null : un onglet sans selecteur de split (un drop Early Access).
  if (split == null || splitAffiche == null || split !== splitAffiche || (chosenSplit != null && split !== chosenSplit)) {
    throw new Error(
      `${tag} : split incoherent (lien ${split}, carte ${splitAffiche}, onglet choisi ${chosenSplit})`,
    );
  }

  const legacy = /Legacy NYC/i.test(capitalLine ?? '');
  if (legacy !== (params.get('hours') === '1') || legacy !== (programme === 'Legacy NYC')) {
    throw new Error(
      `${tag} : badge Legacy ${legacy ? 'present' : 'absent'} et hours=${params.get('hours')} ` +
        'se contredisent sur le produit vendu',
    );
  }

  // Les regles de l'evaluation, entre EVALUATION et SIMFUNDED.
  const evalAt = ls.findIndex((l) => /^evaluation$/i.test(l));
  const fundedAt = ls.findIndex((l) => /^simfunded$/i.test(l));
  if (evalAt === -1 || fundedAt <= evalAt) throw new Error(`${tag} : zones EVALUATION / SIMFUNDED introuvables`);
  const ev = ls.slice(evalAt + 1, fundedAt);

  const plan = { size, price };
  // « List price » / « $99 » / « 20% Off » sous le prix (drops) : le prix barre de la page.
  const listPrice = money(after(ls.slice(feeAt), 'List price'));
  if (listPrice != null) {
    if (listPrice < price) throw new Error(`${tag} : prix barre ${listPrice} sous le prix ${price}`);
    if (listPrice > price) plan.originalPrice = listPrice;
  }
  const target = money(after(ev, 'Profit Target'));
  if (target == null) throw new Error(`${tag} : profit target illisible`);
  plan.profitTarget = target;

  const dd = drawdown(ev);
  if (!dd || dd.amount == null) throw new Error(`${tag} : max drawdown illisible`);
  plan.maxDrawdown = dd.amount;
  plan.ddType = dd.type;

  // « Best Day — Under 40% of profit » (Premium, Legacy) ou « Consistency Rule — 50% » (Static).
  const days = after(ev, 'Days to Pass');
  if (days != null) {
    // « 3 minimum », ou « No minimum » (cartes relues le 04/11/2026).
    const d = days.match(/^(\d+)\s+minimum$/i);
    if (!d && !/^no minimum$/i.test(days)) throw new Error(`${tag} : « Days to Pass » illisible (« ${days} »)`);
    plan.minDays = d ? Number(d[1]) : 0;
  } else {
    // « Minimum Days — None » (cartes des drops, 26/10, 19/11 et 28/11/2026) : 0, comme
    // « No minimum » des autres programmes. Un nombre de jours se lit, le reste est une erreur.
    const minimum = after(ev, 'Minimum Days');
    if (minimum != null) {
      const d = minimum.match(/^(\d+)(?:\s+(?:days?|minimum))?$/i);
      if (!d && !/^none$/i.test(minimum)) throw new Error(`${tag} : « Minimum Days » illisible (« ${minimum} »)`);
      plan.minDays = d ? Number(d[1]) : 0;
    }
  }

  const bestDay = after(ev, 'Best Day');
  const consRule = after(ev, 'Consistency Rule');
  // « Session Profit Limit — 40% of profit target » (Premium, Legacy, cartes du 04/11/2026) a
  // remplacé « Best Day » : le chiffre va dans la colonne, la phrase de la firme dans la note.
  const session = after(ev, 'Session Profit Limit');
  const cons = (bestDay ?? consRule ?? session ?? '').match(/(\d+)\s*%/);
  if (cons) plan.consistency = `${cons[1]}%`;
  else if (/^none$/i.test(consRule ?? '')) plan.consistency = 'None';

  const note = [];
  if (session) note.push(`Session profit limit: ${session}.`);
  // « Daily Loss Limit » / « $600 » / « Lifted on days that start at or above $25,600 » (drops).
  const dll = after(ev, 'Daily Loss Limit');
  if (dll != null) {
    // « None » : la carte dit qu'il n'y en a pas (drop Rapid, page du 19/11/2026).
    const none = /^none$/i.test(dll);
    const v = none ? null : money(dll);
    if (v == null && !none) throw new Error(`${tag} : « Daily Loss Limit » illisible (« ${dll} »)`);
    plan.dailyLoss = v;
    const why = ev[ev.findIndex((l) => /^daily loss limit$/i.test(l)) + 2];
    if (why && /^Lifted /.test(why)) note.push(`Daily loss limit ${why[0].toLowerCase()}${why.slice(1)}.`);
  }

  const starts = ls.find((l) => /^Starts at /i.test(l));
  const contracts =
    starts?.match(/^Starts at (.+?)(?:, up to [^.]*|; that is your fixed limit)?\.(?:\s|$)/i)?.[1] ??
    after(ev, 'Starting Size') ??
    contractLimit(after(ev, 'Contract Limit'));
  if (contracts) plan.contracts = contracts;

  // « Trading hours: 6:00pm – 4:00pm ET the following day » (Premium, Static),
  // « Trading hours: 9:30am – 4:00pm ET (Legacy NYC) » : chaque carte a les siennes.
  const hours = starts?.match(/(Trading hours: [^.]*?ET\b[^.]*?)\s*(?:\.|$)/i)?.[1]?.trim();
  if (hours) note.push(`${hours}.`);
  note.push(`Price shown for the ${split}% split.`);
  plan.note = note.join(' ');

  return plan;
}

/**
 * Un programme a partir de ses splits lus. Le prix principal est celui du split
 * 80 % ; les autres splits vont dans `splitPrices`, apres verification que leurs
 * cartes decrivent les memes comptes (meme objectif, meme perte max).
 *
 * @param {string} name
 * @param {Array<{split: number|null, cards: Array<{href: string, text: string}>}>} splits
 * @param {{title: string, text: string}|null} faq  la FAQ affichee sous l'onglet, si elle existe
 * @param {boolean} drop  un drop Early Access : pas de split 80 % exige
 */
function programFrom(name, splits, faq, drop = false) {
  let all = Array.isArray(splits) ? splits : [];
  if (drop && all.length === 1 && all[0].split == null) {
    // Un drop montre tous ses splits a la fois, sans selecteur : le lien de chaque carte dit le sien.
    const by = new Map();
    for (const c of all[0].cards ?? []) {
      const q = String(c?.href ?? '').indexOf('?');
      const sp = money(new URLSearchParams(q === -1 ? '' : String(c.href).slice(q + 1)).get('split'));
      if (!by.has(sp)) by.set(sp, []);
      by.get(sp).push(c);
    }
    all = [...by].map(([split, cards]) => ({ split, cards }));
  }
  const read = all.filter((s) => s.cards?.length);
  if (!read.length) throw new Error(`${name} : aucune carte de prix dans son onglet (la mise en page a change)`);
  const empty = all.find((s) => !s.cards?.length);
  if (empty) {
    // Un split propose sans carte : la ligne de prix disparaitrait du site en silence.
    throw new Error(`${name} : aucune carte au split ${empty.split} %, la lecture est partielle`);
  }
  let main = read.find((s) => s.split === PUBLISHED_SPLIT);
  if (!main) {
    if (!drop) {
      throw new Error(
        `${name} : le split ${PUBLISHED_SPLIT} % n'a pas pu etre choisi (splits lus : ${read.map((s) => s.split).join(', ')})`,
      );
    }
    main = read[0];
  }

  const plans = main.cards.map((c) => parseCard(name, main.split, c, drop));
  const sizes = plans.map((p) => p.size);
  if (new Set(sizes).size !== sizes.length) throw new Error(`${name} : deux cartes pour la meme taille`);

  for (const s of read) {
    if (s === main) continue;
    for (const card of s.cards) {
      const other = parseCard(name, s.split, card, drop);
      const base = plans.find((p) => p.size === other.size);
      const tag = `${name} ${other.size / 1000}K`;
      if (!base) throw new Error(`${tag} : vendu au split ${s.split} % mais pas au ${main.split} %`);
      if (base.profitTarget !== other.profitTarget || base.maxDrawdown !== other.maxDrawdown) {
        throw new Error(`${tag} : le split ${s.split} % n'a pas les memes regles d'evaluation que le ${main.split} %`);
      }
      if (base.splitPrices?.[String(s.split)] != null) throw new Error(`${tag} : deux cartes au split ${s.split} %`);
      base.splitPrices = { ...base.splitPrices, [String(s.split)]: other.price };
    }
  }
  for (const p of plans) {
    if (!p.splitPrices) continue;
    const keys = Object.keys(p.splitPrices).sort((a, b) => Number(a) - Number(b));
    p.splitPrices = Object.fromEntries(keys.map((k) => [k, p.splitPrices[k]]));
  }

  // Pas de perte journaliere chez Traders Launch, sur aucun compte : leur page de regles
  // (traderslaunch.com/futures/rules, lue le 21/10/2026) liste toutes les regles de
  // l'evaluation et du compte finance sans en citer, et la FAQ Static ecrit « There is
  // no separate daily loss limit ». Angelo, 21/10/2026 : « si y a pas écrit de daily
  // loss limit.. peut être que par ce que y en a pas ».
  // Les drops publient la leur sur la carte (TL Drop #2 : $600) : celle-la reste.
  for (const p of plans) if (p.dailyLoss === undefined) p.dailyLoss = null;

  return { name, type: 'eval', priceType: 'one-time', plans: plans.sort((a, b) => a.size - b.size) };
}

/**
 * Les programmes vendus, dans la forme du dataset.
 *
 * @param {{views: Array<{account: string, splits: Array<{split: number|null, cards: Array<{href: string, text: string}>}>,
 *                        faq?: {title: string, text: string}|null, text?: string}>,
 *          legacy: {splits: Array<{split: number|null, cards: Array<{href: string, text: string}>}>}}} snap
 *        le releve de `readTradersLaunchPage`
 * @param {{log?: (s: string) => void}} [opts]
 * @returns {Array<{name: string, type: 'eval', priceType: 'one-time', plans: object[]}>}
 * @throws  quand un onglet vendu n'a plus de carte lisible, ou quand deux lectures d'un fait se contredisent
 */
export function programsFromSnapshot(snap, { log = () => {} } = {}) {
  const views = snap?.views;
  if (!Array.isArray(views) || views.length === 0) {
    throw new Error('traderslaunch.com : aucun onglet « Account » dans #pricing, la mise en page a change');
  }

  // Deux onglets qui montrent les memes cartes : le clic n'a rien change, l'un des deux
  // n'est pas un onglet « Account » (le logo de plateforme « Selected » lu le 05/11/2026
  // a publie une copie de Premium). La firme s'arrete plutot que de publier un doublon.
  const seen = new Map();
  for (const v of views) {
    const key = (v.splits ?? [])
      .flatMap((s) => (s.cards ?? []).map((c) => String(c?.href ?? '')))
      .sort()
      .join(' ');
    if (!key) continue;
    if (seen.has(key)) {
      throw new Error(
        `les onglets « ${seen.get(key)} » et « ${v.account} » montrent les memes cartes : ` +
          "l'un des deux n'est pas un onglet « Account », la lecture doit etre relue",
      );
    }
    seen.set(key, v.account);
  }

  const programmes = [];
  for (const v of views) {
    if (isDropsTab(v.account)) {
      if (!v.splits?.some((s) => s.cards?.length)) continue; // aucun drop en vente
      const drops = dropsOnSale(v);
      for (const drop of drops) {
        try {
          const ea = programFrom(drop.name, drop.splits, v.faq, true);
          // « TL Drop #2 25K, » -> « TL Drop #2 · Hyperprop only. Ends Mon, Nov 2, 6:53 AM ET. »
          // Une date de fin ne se rattache a un drop que s'il est seul en vente.
          const ends = drops.length === 1 ? lines(v.text).find((l) => /^Ends /.test(l)) : null;
          const intro = [
            drop.title ? `${drop.title}${v.platform ? ` · ${v.platform} only` : ''}.` : null,
            ends ? `${ends}.` : null,
          ]
            .filter(Boolean)
            .join(' ');
          if (intro) for (const p of ea.plans) p.note = `${intro} ${p.note}`;
          programmes.push(ea);
        } catch (err) {
          // Un drop au gabarit inconnu ne doit pas geler les autres programmes.
          const qui = drops.length === 1 ? '' : ` « ${drop.name} »`;
          log(`${v.account} : drop${qui} en vente mais illisible, NON publie (${err.message})`);
        }
      }
      continue;
    }
    programmes.push(programFrom(v.account, v.splits, v.faq));
  }

  const legacy = snap.legacy;
  if (legacy?.splits?.some((s) => s.cards?.length)) programmes.push(programFrom('Legacy NYC', legacy.splits, null));

  if (!programmes.length) throw new Error('traderslaunch.com : aucune carte de prix futures sur la page');
  return programmes;
}

/** Une phrase pour le journal sur l'onglet des drops, ou null s'il n'existe plus. */
export function earlyAccessStatus(snap) {
  const v = snap?.views?.find((x) => isDropsTab(x.account));
  if (!v) return null;
  const n = (v.splits ?? []).reduce((k, s) => k + (s.cards?.length ?? 0), 0);
  const sur = v.platform ? ` sur ${v.platform}` : '';
  if (n) {
    const noms = dropsOnSale(v).map((d) => `« ${d.name} »`);
    return `${v.account} : ${n} carte(s) en vente${sur}, publiees comme programme${noms.length > 1 ? 's' : ''} ${noms.join(', ')}`;
  }
  return `${v.account} : aucun drop en vente`;
}

/** La bannière de promo de leur page, relue avec les cartes. */
export const PROMO_BANNER_PATH = '/api/promo-banner';

/**
 * La remise que leur bannière annonce sur TOUS les comptes, en cours a `at`, ou null.
 *
 * Reponse relue le 28/11/2026 : {"flagValue":"black-friday-2026","payload":"{\"enabled\": true,
 * \"message\": \"30% Off All Accounts\", \"code\": \"TL30\", \"audience\": \"everyone\",
 * \"expiresAt\": \"2026-12-01T04:59:00Z\", ...}"} (le payload est une chaine JSON).
 *
 * null des qu'un doute existe, pour que la bannière ne bloque jamais seule : reponse absente,
 * illisible ou pas en 200, bannière eteinte, message qui ne dit pas « <n>% Off All Accounts »,
 * public restreint (autre que « everyone »), date de fin passee ou illisible.
 *
 * @param {{status?: number, body?: string}|null|undefined} banner  la reponse brute
 * @param {string} at  l'heure du releve (ISO)
 * @returns {{percent: number, message: string, expiresAt: string|null}|null}
 */
export function bannerSaleOnAllAccounts(banner, at) {
  try {
    if (!banner || banner.status !== 200 || typeof banner.body !== 'string') return null;
    const outer = JSON.parse(banner.body);
    const p = typeof outer?.payload === 'string' ? JSON.parse(outer.payload) : outer?.payload;
    if (!p || p.enabled !== true) return null;
    if (p.audience != null && p.audience !== 'everyone') return null;
    const m = /(\d+)\s*%\s*off\s+all\s+accounts/i.exec(String(p.message ?? ''));
    if (!m) return null;
    if (p.expiresAt != null) {
      const end = Date.parse(p.expiresAt);
      const now = Date.parse(at);
      if (!Number.isFinite(end) || !Number.isFinite(now) || now >= end) return null;
    }
    return { percent: Number(m[1]), message: String(p.message), expiresAt: p.expiresAt ?? null };
  } catch {
    return null;
  }
}

/**
 * Le garde-fou du 27/11/2026 : ce jour-la, a 16:41 UTC, les cartes Premium ont ete lues
 * sans prix barre (159 / 299 / 599) en pleine remise Black Friday « 30% Off All Accounts »,
 * et la synchro a publie le plein tarif ; relues a 23:13 UTC, elles etaient remisees.
 * Quand la bannière annonce une remise sur tous les comptes et qu'une carte n'a pas de
 * « List price », la lecture est incoherente : la firme s'arrete (stale, donnees gardees)
 * et l'erreur porte `failJob` pour que le job passe rouge. Bannière illisible ou absente :
 * aucun recoupement, la lecture suit son cours (decision du Claude principal, 28/11/2026).
 *
 * @param {object} snap  le releve de `readTradersLaunchPage` (avec `banner`)
 * @returns {{percent: number, message: string, expiresAt: string|null}|null}  la remise recoupee, ou null
 * @throws  une erreur `failJob: true` quand une carte contredit la bannière
 */
export function checkSaleCoherence(snap) {
  const sale = bannerSaleOnAllAccounts(snap?.banner, snap?.readAt);
  if (!sale) return null;
  const groups = [...(snap.views ?? []), ...(snap.legacy ? [{ account: 'Legacy NYC', ...snap.legacy }] : [])];
  const bare = [];
  for (const v of groups) {
    for (const s of v.splits ?? []) {
      for (const card of s.cards ?? []) {
        const ls = lines(card?.text);
        if (ls.some((l) => /^list price$/i.test(l))) continue;
        const split = ls.find((l) => /^\d+% Profit Split$/i.test(l))?.replace(/ Profit Split$/i, '') ?? '?';
        bare.push(`${v.account} « ${ls[0] ?? '?'} » ${split}`);
      }
    }
  }
  if (!bare.length) return sale;
  const err = new Error(
    `bannière « ${sale.message} »${sale.expiresAt ? ` jusqu'au ${sale.expiresAt}` : ''}, mais ` +
      `${bare.length} carte(s) sans prix barre : ${bare.join(', ')} — lecture incoherente, plein tarif NON publie`,
  );
  err.failJob = true;
  throw err;
}

/**
 * Ouvre la page dans Chromium headless, clique chaque onglet « Account » de
 * #pricing puis chacun de ses splits, et releve les cartes (et la FAQ de
 * l'onglet quand il en a une). Idem pour les Legacy NYC. Rien n'est parse ici.
 *
 * @param {{chromium: object, url?: string, settleMs?: number}} opts  `chromium` de playwright
 */
export async function readTradersLaunchPage({ chromium, url = TRADERSLAUNCH_URL, settleMs = 8000 }) {
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
  } catch (err) {
    try {
      browser = await chromium.launch({ headless: true, channel: 'chrome' });
    } catch {
      throw err;
    }
  }
  try {
    const ctx = await browser.newContext({ userAgent: BROWSER_UA, viewport: { width: 1440, height: 1000 } });
    const page = await ctx.newPage();
    const res = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
    if (res && !res.ok()) throw new Error(`${url} : HTTP ${res.status()}`);
    await page.waitForTimeout(settleMs);

    const inPage = {
      // Tous les boutons aria-pressed, bruts : accountLabels() garde les onglets.
      accounts: () => {
        const sec = document.querySelector('#pricing');
        if (!sec) return null;
        return [...sec.querySelectorAll('button[aria-pressed]')].map((b) => ({
          text: b.innerText,
          logo: !!b.querySelector('img'),
        }));
      },
      clickAccount: (label) => {
        const sec = document.querySelector('#pricing');
        const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
        const b = [...sec.querySelectorAll('button[aria-pressed]')]
          .filter(vis)
          .filter((x) => !x.querySelector('img'))
          .find((x) => x.innerText.trim().split('\n')[0].trim() === label);
        if (!b) return false;
        if (b.getAttribute('aria-pressed') !== 'true') b.click();
        return true;
      },
      // Les boutons « 60% » / « 80% » ... : ceux des onglets sont avant le bouton
      // « View Legacy Accounts », ceux des Legacy apres.
      splits: ([legacy, pct]) => {
        const sec = document.querySelector('#pricing');
        const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
        const all = [...sec.querySelectorAll('button')];
        const legacyBtn = all.find((b) => /View Legacy Accounts/i.test(b.innerText));
        const isAfter = (b) =>
          !!legacyBtn && !!(legacyBtn.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
        const btns = all
          .filter(vis)
          .filter((b) => /^\d+%$/.test(b.innerText.trim()))
          .filter((b) => (legacy ? isAfter(b) : !isAfter(b)));
        if (pct == null) {
          return {
            list: btns.map((b) => Number(b.innerText.trim().replace('%', ''))),
            pressed: btns.filter((b) => b.getAttribute('aria-pressed') === 'true').map((b) => Number(b.innerText.trim().replace('%', '')))[0] ?? null,
          };
        }
        const b = btns.find((x) => x.innerText.trim() === `${pct}%`);
        if (!b) return false;
        if (b.getAttribute('aria-pressed') !== 'true') b.click();
        return true;
      },
      openLegacy: () => {
        const sec = document.querySelector('#pricing');
        const b = [...sec.querySelectorAll('button')].find((x) => /View Legacy Accounts/i.test(x.innerText));
        if (!b) return false;
        b.click();
        return true;
      },
      cards: (wantLegacy) => {
        const sec = document.querySelector('#pricing');
        const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
        const links = [...sec.querySelectorAll('a[href*="purchasing-signup?"]')].filter((a) =>
          wantLegacy ? /[?&]hours=1\b/.test(a.href) : !/[?&]hours=1\b/.test(a.href),
        );
        return links.filter(vis).map((a) => {
          let n = a;
          while (n.parentElement && n.parentElement.querySelectorAll('a[href*="purchasing-signup?"]').length === 1) {
            n = n.parentElement;
          }
          // Le titre de la section d'un drop (« Drop #4 », « Drop #3: Rapid ») : il separe deux
          // drops en vente. textContent garde leur casse (le CSS l'affiche en majuscules).
          const own = a.closest('section');
          const head =
            own && own !== sec
              ? [...own.querySelectorAll('*')].find(
                  (e) => !e.children.length && /^(TL )?Drop #\d+(: .+)?$/i.test(e.textContent.trim()),
                )
              : null;
          const card = { href: a.href, text: n.innerText };
          if (head) card.section = head.textContent.trim();
          return card;
        });
      },
      // La FAQ affichee sous l'onglet (« Static Accounts FAQ ») : questions ouvertes,
      // puis son texte, reponses comprises.
      faq: () => {
        const sec = document.querySelector('#pricing');
        const vis = (e) => !!(e.offsetWidth || e.offsetHeight || e.getClientRects().length);
        const head = [...sec.querySelectorAll('h1, h2, h3, h4, p, span, div')]
          .filter(vis)
          .find((e) => e.children.length === 0 && /^.+ Accounts FAQ$/.test(e.innerText.trim()));
        if (!head) return null;
        const title = head.innerText.trim().replace(/ Accounts FAQ$/, '');
        const all = sec.textContent.replace(/\s+/g, ' ');
        const at = all.indexOf(`${title} Accounts FAQ`);
        return { title, text: at === -1 ? '' : all.slice(at, at + 8000) };
      },
      text: () => document.querySelector('#pricing').innerText,
    };

    const accounts = accountLabels(await page.evaluate(inPage.accounts));
    if (!accounts.length) throw new Error('traderslaunch.com : pas de section #pricing ou pas d onglet « Account »');

    const readSplits = async (legacy) => {
      const { list } = await page.evaluate(inPage.splits, [legacy, null]);
      if (!list.length) return [{ split: null, cards: await page.evaluate(inPage.cards, legacy) }];
      const out = [];
      for (const pct of [...new Set(list)]) {
        if (!(await page.evaluate(inPage.splits, [legacy, pct]))) throw new Error(`split ${pct} % introuvable`);
        await page.waitForTimeout(1500);
        const { pressed } = await page.evaluate(inPage.splits, [legacy, null]);
        out.push({ split: pressed, cards: await page.evaluate(inPage.cards, legacy) });
      }
      return out;
    };

    const views = [];
    for (const account of [...new Set(accounts)]) {
      if (!(await page.evaluate(inPage.clickAccount, account))) throw new Error(`onglet « ${account} » introuvable`);
      await page.waitForTimeout(1500);
      const splits = await readSplits(false);
      const faq = await page.evaluate(inPage.faq);
      const view = { account, splits, faq };
      if (!splits.some((s) => s.cards.length)) view.text = await page.evaluate(inPage.text);
      views.push(view);
    }

    await page.evaluate(inPage.openLegacy);
    await page.waitForTimeout(2000);
    const legacy = { splits: await readSplits(true) };

    // La bannière de promo, relue juste apres les cartes (checkSaleCoherence). Une panne ici
    // n'arrete rien : la bannière ne bloque jamais seule.
    const banner = await page
      .evaluate(async (p) => {
        try {
          const r = await fetch(p, { cache: 'no-store' });
          return { status: r.status, body: await r.text() };
        } catch (e) {
          return { status: 0, error: String(e) };
        }
      }, PROMO_BANNER_PATH)
      .catch((e) => ({ status: 0, error: String(e?.message ?? e) }));

    // Un drop vendu sur une seule plateforme : ses cartes n'existent que derriere
    // « Show <plateforme> Accounts ». Navigateur neuf, les autres onglets restent lus
    // sur la plateforme par defaut.
    const ea = views.find((v) => isDropsTab(v.account));
    const platform = ea && !ea.splits.some((s) => s.cards.length) ? ea.text?.match(/Show (\w+) Accounts/)?.[1] : null;
    if (platform) {
      const p2 = await (await browser.newContext({ userAgent: BROWSER_UA, viewport: { width: 1440, height: 1000 } })).newPage();
      const r2 = await p2.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
      if (r2 && !r2.ok()) throw new Error(`${url} : HTTP ${r2.status()}`);
      await p2.waitForTimeout(settleMs);
      if (!(await p2.evaluate(inPage.clickAccount, ea.account))) throw new Error(`onglet « ${ea.account} » introuvable`);
      await p2.waitForTimeout(1500);
      const shown = await p2.evaluate((label) => {
        const b = [...document.querySelectorAll('#pricing button')].find((x) => x.innerText.trim() === label);
        if (!b) return false;
        b.click();
        return true;
      }, `Show ${platform} Accounts`);
      if (!shown) throw new Error(`bouton « Show ${platform} Accounts » introuvable`);
      await p2.waitForTimeout(3000);
      // Une taille par bouton « 25K » / « 50K » quand le drop en vend plusieurs.
      const sizes = await p2.evaluate(() =>
        [...document.querySelectorAll('#pricing button[aria-pressed]')]
          .filter((b) => !!(b.offsetWidth || b.offsetHeight || b.getClientRects().length))
          .map((b) => b.innerText.trim())
          .filter((t) => /^\d+K$/.test(t)),
      );
      const seen = new Map();
      for (const size of sizes.length ? sizes : [null]) {
        if (size) {
          await p2.evaluate((t) => {
            const b = [...document.querySelectorAll('#pricing button[aria-pressed]')].find((x) => x.innerText.trim() === t);
            if (b && b.getAttribute('aria-pressed') !== 'true') b.click();
          }, size);
          await p2.waitForTimeout(1500);
        }
        for (const c of await p2.evaluate(inPage.cards, false)) seen.set(c.href, c);
      }
      ea.splits = [{ split: null, cards: [...seen.values()] }];
      ea.platform = platform;
      ea.text = await p2.evaluate(inPage.text);
    }

    return { url, readAt: new Date().toISOString(), views, legacy, banner };
  } finally {
    await browser.close();
  }
}

/**
 * Ce qu'il faut pour le 1er payout, lu le 28/11/2026. Montants en $ bruts, avant split.
 * Une phrase attendue absente : la cle `payoutRules` n'est pas posee (objet complet ou rien).
 *
 * Premium et Legacy NYC, https://traderslaunch.com/faq , /futures/rules et /payout-rules :
 * « You can request a payout once your SimFunded account is above +1% profit from its starting
 * balance » → profitBeforePayout = 1 % de la taille. « There is no consistency rule once you're
 * SimFunded » / « No consistency rules once funded » → consistency null. « No per-payout cap » →
 * maxPayout null. « SimFunded accounts have no minimum number of trading days before you request
 * a payout » → minDays 0. La carte #pricing du split affiche : « Eligible for payouts once +1% »,
 * « Consistency Rule None », « Payout Caps None ». split = le split du prix affiche.
 * Le buffer stage (« Buffer amounts: standard 60% and 80% accounts: 100K: $1,000; 200K: $2,000;
 * 300K: $3,000. Legacy NYC accounts: 100K: $1,000; 200K: $1,000; 300K: $2,000. […] you move into
 * your payout-eligible Simfunded account ») est un compte a part, avant le SimFunded : ce n'est
 * pas le profit qui doit rester au retrait, la cle `buffer` n'est pas remplie.
 *
 * Static, FAQ de l'onglet (« The minimum payout is $200 of trading profit above the starting
 * balance, measured before your split », « no separate buffer stage ») et carte (« Buffer None »,
 * « Withdraw From $200 », « Consistency Rule None ») : buffer 0, minPayout 200, consistency null.
 * Le minimum de jours funded vient de la FAQ generale (phrase citee plus haut). Le plafond
 * journalier n'est pas un plafond de payout (« they are not payout limits »).
 *
 * Rapid (drop en vente), https://traderslaunch.com/early-access : « Withdraw eligible profit above
 * $25,600, $250 minimum, before your split » et « Your first payout opens once your eligible
 * balance reaches $25,850 » sur un « $25,000 starting capital » → buffer 600, minPayout 250,
 * profitBeforePayout 850. « No consistency rule and no minimum trading days, in the evaluation or
 * once sim funded ». Le drawdown funded (« stops trailing at $25,100 », montant $500 comme
 * l'evaluation) ne differe pas en dollars : `fundedDrawdown` absente.
 */

const PAYOUT_PAGE_URLS = {
  faq: 'https://traderslaunch.com/faq',
  futuresRules: 'https://traderslaunch.com/futures/rules',
  payoutPage: 'https://traderslaunch.com/payout-rules',
  earlyAccess: 'https://traderslaunch.com/early-access',
};

/** HTML d'une page d'aide → le texte lu (balises retirees, entites decodees). */
export function htmlToText(html) {
  return String(html ?? '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

const normText = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

const publishedSplitOf = (plan) => {
  const m = /Price shown for the (\d+)% split\./.exec(plan?.note ?? '');
  return m ? Number(m[1]) : null;
};

const usd = (n) => `$${Number(n).toLocaleString('en-US')}`;

/** Le drop publie sous ce nom de programme dans le releve, ou undefined. */
const dropNamed = (snap, name) =>
  (snap?.views ?? []).filter((v) => isDropsTab(v.account)).flatMap(dropsOnSale).find((d) => d.name === name);

function planCard(snap, programName, size, split) {
  const drop = dropNamed(snap, programName);
  const groups =
    programName === 'Legacy NYC' ? [snap?.legacy] : drop ? [drop] : (snap?.views ?? []).filter((v) => v.account === programName);
  const cards = groups.flatMap((g) => (g?.splits ?? []).flatMap((s) => s.cards ?? []));
  return cards.find((c) => {
    const href = String(c?.href ?? '');
    const q = href.indexOf('?');
    const params = new URLSearchParams(q === -1 ? '' : href.slice(q + 1));
    return money(params.get('size')) === size && money(params.get('split')) === split;
  });
}

/**
 * Le buffer stage de la FAQ (https://traderslaunch.com/faq, lu le 28/11/2026) : « After passing the
 * evaluation you're moved into a buffer account. Before requesting your first payout, you need to build
 * a small profit buffer above your starting balance. Buffer amounts: standard 60% and 80% accounts: 100K:
 * $1,000; 200K: $2,000; 300K: $3,000. Legacy NYC accounts: 100K: $1,000; 200K: $1,000; 300K: $2,000.
 * Once you've cleared your buffer […] you move into your payout-eligible Simfunded account » → stageTarget,
 * un objectif de plus avant le compte payable (lib/best-deals.mjs). Taille absente de la phrase : null.
 * @returns {number|null}
 */
export function bufferStageOf(faqText, programName, size) {
  const t = normText(faqText);
  if (!/you're moved into a buffer account/.test(t) || !/you move into your payout-eligible Simfunded account/.test(t)) return null;
  const m = /Buffer amounts: standard 60% and 80% accounts: ([^.]*(?:\.\d+[^.]*)*?)\. Legacy NYC accounts: ([^.]*?)\. /.exec(t);
  if (!m) return null;
  const list = programName === 'Legacy NYC' ? m[2] : m[1];
  const hit = new RegExp(`(?:^|; )${size / 1000}K: \\$([\\d,]+)(?:;|$)`).exec(list.trim());
  return hit ? money(hit[1]) : null;
}

/**
 * Premium / Legacy : les trois pages d'aide et la carte du split affiche doivent porter les memes regles.
 * @returns {object|null}
 */
function premiumPayoutRules(plan, cardText, { faq, futuresRules, payoutPage }, programName = 'Premium') {
  const faqT = normText(faq);
  const rulesT = normText(futuresRules);
  const payT = normText(payoutPage);
  const cardT = normText(cardText);
  const split = publishedSplitOf(plan);
  if (
    !faq ||
    !/SimFunded account is above \+1% profit from its starting balance/.test(faqT) ||
    !/There is no consistency rule once you're SimFunded/.test(faqT) ||
    !/No per-payout cap/.test(faqT) ||
    !/SimFunded accounts have no minimum number of trading days before you request a payout/.test(faqT) ||
    !futuresRules ||
    !/funded account profit is above \+1%/.test(rulesT) ||
    !/No per-payout cap/.test(rulesT) ||
    !/No consistency rules once funded/.test(rulesT) ||
    !payoutPage ||
    !/above \+1% profit/.test(payT) ||
    !/No per-payout cap/.test(payT) ||
    !/No consistency rules once funded/.test(payT) ||
    cardText == null ||
    !/Eligible for payouts once \+1%/.test(cardT) ||
    !/Consistency Rule None/.test(cardT) ||
    !/Payout Caps None/.test(cardT) ||
    split == null ||
    plan.size % 100 !== 0
  ) {
    return null;
  }
  const stageTarget = bufferStageOf(faq, programName, plan.size);
  if (stageTarget == null) return null;
  return {
    stageTarget,
    profitBeforePayout: plan.size / 100,
    maxPayout: null,
    minDays: 0,
    consistency: null,
    split,
  };
}

/** Static : la FAQ de l'onglet, la carte, et le minimum de jours de la FAQ generale. */
function staticPayoutRules(plan, cardText, staticFaq, { faq }) {
  const faqT = normText(staticFaq);
  const cardT = normText(cardText);
  const split = publishedSplitOf(plan);
  if (
    !staticFaq ||
    !/no separate buffer stage/i.test(faqT) ||
    !/The minimum payout is \$200 of trading profit above the starting balance, measured before your split/.test(faqT) ||
    !faq ||
    !/SimFunded accounts have no minimum number of trading days before you request a payout/.test(normText(faq)) ||
    cardText == null ||
    !/Buffer None/.test(cardT) ||
    !/Withdraw From \$200/.test(cardT) ||
    !/Consistency Rule None/.test(cardT) ||
    split == null
  ) {
    return null;
  }
  return { buffer: 0, minPayout: 200, minDays: 0, consistency: null, split };
}

/**
 * La FAQ d'un drop sur /early-access, « What is Drop #4? » … « Is the funded stage a live
 * brokerage account? » (page du 02/12/2026, une FAQ par drop en vente), ou null.
 */
function dropFaq(early, title) {
  const at = title ? early.indexOf(`What is ${title}?`) : -1;
  if (at === -1) return null;
  const rest = early.slice(at);
  const end = rest.search(/Is the funded stage a live brokerage account\?|Past Drops|Drop History/i);
  return end === -1 ? rest : rest.slice(0, end);
}

/**
 * Un drop en vente, lu sur /early-access dans SA FAQ ; sans FAQ a son nom, la page entiere
 * seulement quand le drop est seul. Les trois chiffres doivent se recouper (seuil + minimum =
 * solde du 1er payout) et la carte doit dire les memes montants.
 * « Withdraw eligible profit above … » / « eligible balance » (Rapid), « Withdraw everything
 * above … » / « your balance » (Drop #4, 02/12/2026).
 */
function dropPayoutRules(plan, cardText, { earlyAccess }, drop) {
  const early = normText(earlyAccess);
  const own = dropFaq(early, drop?.title);
  const faq = own ?? (!drop || drop.name === DROP_PROGRAM ? early : null);
  if (!earlyAccess || faq == null) return null;
  const at = faq.search(/How do payouts work\?/i);
  const end = faq.search(/Past Drops|Drop History/i);
  if (at === -1) return null;
  const block = faq.slice(at, end === -1 || end < at ? undefined : end);
  const above = /Withdraw (?:eligible profit|everything) above \$([\d,]+), \$([\d,]+) minimum, before your split/.exec(block);
  const opens = /first payout opens once your (?:eligible )?balance reaches \$([\d,]+)/.exec(block);
  // La taille du compte decrit : « Drop #4 is a $25K account » dans sa FAQ, sinon le capital des cartes de la page.
  const starts = own
    ? [...own.matchAll(/is a \$(\d+)K account/g)].map((m) => Number(m[1]) * 1000)
    : [...early.matchAll(/\$([\d,]+) starting capital/g)].map((m) => money(m[1]));
  const split = publishedSplitOf(plan);
  const floor = above ? money(above[1]) : null;
  const min = above ? money(above[2]) : null;
  const openAt = opens ? money(opens[1]) : null;
  const cardT = normText(cardText);
  if (
    floor == null ||
    min == null ||
    openAt == null ||
    openAt !== floor + min ||
    floor <= plan.size ||
    new Set(starts).size !== 1 ||
    starts[0] !== plan.size ||
    !/No consistency rule and no minimum trading days, in the evaluation or once sim funded/.test(faq) ||
    cardText == null ||
    !cardT.includes(`Withdraw Above ${usd(floor)}`) ||
    !cardT.includes(`${usd(min)} minimum`) ||
    !/Consistency Rule None/.test(cardT) ||
    split == null
  ) {
    return null;
  }
  return {
    profitBeforePayout: openAt - plan.size,
    buffer: floor - plan.size,
    minPayout: min,
    minDays: 0,
    consistency: null,
    split,
  };
}

/**
 * Pose `payoutRules` sur chaque plan dont les pages se lisent. Rend les avertissements
 * (cle non posee). Ne jette pas : une page illisible ne rend pas la firme stale.
 *
 * @param {Array<{name: string, plans: object[]}>} programs
 * @param {{faq?: string|null, futuresRules?: string|null, payoutPage?: string|null,
 *          earlyAccess?: string|null, staticFaq?: string|null, snap?: object}} sources
 * @returns {string[]}
 */
export function payoutRulesForPrograms(programs, sources = {}) {
  const warnings = [];
  const snap = sources.snap ?? null;
  const staticFaq = sources.staticFaq ?? snap?.views?.find((v) => v.account === 'Static')?.faq?.text ?? null;
  for (const program of programs ?? []) {
    for (const plan of program.plans ?? []) {
      const tag = `${program.name} ${plan.size / 1000}K`;
      const split = publishedSplitOf(plan);
      const card = planCard(snap, program.name, plan.size, split);
      let rules = null;
      if (program.name === 'Premium' || program.name === 'Legacy NYC') {
        rules = premiumPayoutRules(plan, card?.text, sources, program.name);
      } else if (program.name === 'Static') {
        rules = staticPayoutRules(plan, card?.text, staticFaq, sources);
      } else if (program.name === DROP_PROGRAM || dropNamed(snap, program.name)) {
        rules = dropPayoutRules(plan, card?.text, sources, dropNamed(snap, program.name));
      } else {
        warnings.push(`${tag} : programme sans regle de payout lue, cle non posee`);
        continue;
      }
      if (!rules) {
        warnings.push(`${tag} : regles de payout illisibles, cle non posee`);
        continue;
      }
      plan.payoutRules = rules;
    }
  }
  return warnings;
}

/** Les quatre pages d'aide. Une URL en echec reste null et va dans `errors`, sans jeter. */
export async function fetchPayoutPages({ fetchText = fetchPageText } = {}) {
  const entries = await Promise.all(
    Object.entries(PAYOUT_PAGE_URLS).map(async ([key, url]) => {
      try {
        return [key, htmlToText(await fetchText(url)), null];
      } catch (err) {
        return [key, null, `${url} : ${err.message}`];
      }
    }),
  );
  const out = { errors: [] };
  for (const [key, text, err] of entries) {
    out[key] = text;
    if (err) out.errors.push(err);
  }
  return out;
}

const FUNDED_SOURCES = new URL('../../../content/prop-firms/funded-sources.json', import.meta.url);

/**
 * Les phrases sources marquées « navigateur » dans content/prop-firms/funded-sources.json (l'onglet Static
 * de traderslaunch.com, que seul un navigateur affiche) absentes du relevé du jour. Le guet des firmes, sans
 * navigateur, ne peut pas les relire : la synchro, qui ouvre déjà l'onglet chaque jour, le fait (28/11/2026,
 * Angelo : « en retard? ca veut dire que nos sync sont pas assez bon? »).
 * @param {object} snap  le relevé de readTradersLaunchPage
 * @param {object} sources  le contenu de funded-sources.json
 * @returns {{ libelle: string, texte: string, phrase: string }[]}
 */
export function phrasesNavigateurAbsentes(snap, sources) {
  const textes = [];
  (function walk(v) {
    if (typeof v === 'string') textes.push(v);
    else if (v && typeof v === 'object') Object.values(v).forEach(walk);
  })(snap);
  const out = [];
  for (const e of sources?.firmes?.['traders-launch']?.textes ?? []) {
    for (const x of [e, ...(e.autres ?? [])]) {
      if (x.navigateur && !phrasePresente(x.phrase, textes)) out.push({ libelle: e.libelle, texte: e.texte, phrase: x.phrase });
    }
  }
  return out;
}

/** Journal + fichier lu par l'alerte Discord du workflow (TEXTES_A_RELIRE), une ligne par phrase disparue. */
function signalerPhrasesAbsentes(snap, log) {
  let sources;
  try {
    sources = JSON.parse(fs.readFileSync(FUNDED_SOURCES, 'utf8'));
  } catch (err) {
    log(`AVERTISSEMENT phrases sources illisibles (${err.message}) : textes de l'onglet Static non verifies`);
    return;
  }
  const absentes = phrasesNavigateurAbsentes(snap, sources);
  log(`phrases sources de l'onglet Static : ${absentes.length} disparue(s)`);
  if (!absentes.length) return;
  const lignes = absentes.map((a) => `Traders Launch · ${a.libelle} « ${a.texte} » : phrase disparue « ${a.phrase} »`);
  for (const l of lignes) log(`AVERTISSEMENT texte du site a relire : ${l}`);
  if (process.env.TEXTES_A_RELIRE) fs.appendFileSync(process.env.TEXTES_A_RELIRE, lignes.join('\n') + '\n');
}

/**
 * Lit et parse. Toute erreur est parlante : l'appelant la journalise et garde
 * les anciennes donnees (stale), il ne l'avale pas.
 * Les regles du 1er payout sont a part : une page d'aide illisible laisse la cle
 * absente et ecrit une ligne d'avertissement, sans rendre la firme stale.
 *
 * @param {{read?: () => Promise<object>, help?: () => Promise<object>, log?: (s: string) => void}} [opts]
 *        `read` injectable pour les tests. Sans `help`, un `read` injecte ne va pas sur le reseau.
 */
export async function fetchTradersLaunchPrograms({ read, help, log = () => {} } = {}) {
  let snap;
  if (read) {
    snap = await read();
  } else {
    let pw;
    try {
      pw = await import('playwright');
    } catch {
      throw new Error('playwright absent : la page Traders Launch ne se lit plus sans navigateur');
    }
    snap = await readTradersLaunchPage({ chromium: pw.chromium });
  }
  const ea = earlyAccessStatus(snap);
  if (ea) log(ea);
  const sale = checkSaleCoherence(snap); // leve une erreur failJob si une carte contredit la bannière
  log(
    sale
      ? `bannière « ${sale.message} » : chaque carte a son prix barre`
      : 'bannière sans remise sur tous les comptes (ou illisible) : pas de recoupement',
  );
  const programs = programsFromSnapshot(snap, { log });
  signalerPhrasesAbsentes(snap, log);
  // Un releve injecte sans `help` (les tests de prix) ne va pas chercher les pages d'aide.
  if (read && help === undefined) return programs;
  let pages;
  try {
    pages = help ? await help() : await fetchPayoutPages();
  } catch (err) {
    log(`payoutRules non mises a jour (${err.message})`);
    return programs;
  }
  const warnings = payoutRulesForPrograms(programs, { ...pages, snap });
  const missed = [...(pages?.errors ?? []), ...warnings];
  if (missed.length) log(`payoutRules non mises a jour : ${missed.join(' ; ')}`);
  return programs;
}
