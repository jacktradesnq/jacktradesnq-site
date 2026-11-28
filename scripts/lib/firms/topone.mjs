/**
 * Top One Futures, lu sur leur page d'accueil (https://toponefutures.com, 301 vers
 * www.toponefutures.com) : Webflow rendu serveur, une seule page, un onglet de prix par programme
 * (quatre le 28/11/2026)
 *
 *   <div data-w-tab="Elite" class="acc__content__pane v3-pricing-swiper ...">          Elite Daily
 *   <div data-w-tab="Elite Access" class="acc__content__pane v3-pricing-swiper ...">   Elite Access
 *   <div data-w-tab="Instant Sim Funded" ...>                                          Instant Sim Funded
 *   <div data-w-tab="Ignite Instant Funding" ...>                                      Ignite
 *
 * Le catalogue est ce que la page vend (chemin `programs` de scripts/scrape-prop-firms.mjs, comme
 * Traders Launch) : chaque onglet de prix est un programme, chaque carte une taille. Un onglet que
 * TOPONE_TABS ne connait pas prend le libelle de son bouton (« <a data-w-tab=… class="v3-tab-btn">
 * <div>Elite Daily</div> »), tel que la page l'ecrit ; une taille nouvelle est une carte de plus.
 * Ce que la page ne vend plus disparait du site (CLAUDE.md, Angelo 21/10/2026 : « tant que y a sur
 * leur site faut que ca sois sur nôtre site aussi »).
 *
 * Une carte par taille (.v3-pricing-slide, « $25K Evaluation » / « $25K Account ») : prix barre
 * (.v3-price-old), prix du jour (.v3-price-current), pastille (.v3-pricing-discount), puis une ou
 * deux faces de regles, « Evaluation rules » (data-w-tab="Eval") et « Funded rules »
 * (data-w-tab="Funded"), une ligne par regle :
 *
 *   <div class="v3-table-row-info"><div>Profit Target</div></div><div class="v3-table-row-value"><div>$1,500</div></div>
 *
 * Une valeur barree garde l'ancienne dans un <em> (« <em>$3,000 </em>$4,000 ») ou dans une
 * premiere case « v3-table-row-value first » (Max Accounts « 10 | 20 ») : on garde la nouvelle,
 * l'ancienne reste lue (old).
 *
 * Ce que le visiteur voit n'est pas tout a fait le HTML : un script de la page (« PRICES COME FROM
 * CUSTOM ATTRIBUTES », lu et rendu dans un navigateur le 23/11/2026) reecrit l'onglet Elite Access
 * au chargement, interrupteurs sur leurs valeurs par defaut (drawdown funded EOD, daily loss limit
 * funded « Standard ») :
 *   - Activation Fee : le montant du HTML barre, puis ce montant moins ACTIVATION_DISCOUNT
 *     (0,25 le 23/11/2026, arrondi au dollar : $139 -> $104) ;
 *   - « Drawdown Mode » de l'evaluation : « EOD » barre puis « Static » (DD_OLD_TEXT,
 *     DD_STATIC_TEXT) ; celui du compte funded : « EOD » (le HTML dit « Intraday », c'est l'autre
 *     position de l'interrupteur).
 * Ces reglages sont relus dans le script lui-meme a chaque passage : un script absent ou change
 * arrete la firme (stale) plutot que de publier le HTML brut que personne ne voit.
 *
 * Le code imprime est TOUJOURS JTNQ (codes.md, regle d'Angelo) : le code public de la firme est
 * lu sur la page pour rien, jamais rendu par ce module.
 */

export const TOPONE_URL = 'https://toponefutures.com';
export const TOPONE_CODE = 'JTNQ';

/**
 * data-w-tab des onglets deja publies -> nom du programme dans public/data/prop-firms.json (les noms
 * publies le 23/11/2026, gardes tels quels). Un autre onglet prend le libelle de son bouton.
 */
export const TOPONE_TABS = {
  Elite: 'Elite Daily',
  'Elite Access': 'Elite Access',
  'Instant Sim Funded': 'Instant Sim Funded',
  'Ignite Instant Funding': 'Ignite',
};

// Le type de compte. Les programmes deja publies gardent le leur ; un onglet nouveau prend celui que
// ses cartes ecrivent dans leur titre : « $25K Evaluation » (une evaluation), « $25K Account » (un
// compte finance sans evaluation, le bandeau de ces cartes dit « No Eval » le 28/11/2026).
const PROGRAM_TYPES = { 'Elite Daily': 'eval', 'Elite Access': 'eval', 'Instant Sim Funded': 'instant', Ignite: 'instant' };
const TITLE_TYPES = { evaluation: 'eval', account: 'instant' };

// La face de regles que le JSON garde : « Evaluation rules » d'une evaluation, « Funded rules » d'un
// compte sans evaluation (la seule chez Ignite, celle ouverte par defaut chez Instant Sim Funded, ses
// deux faces sont identiques le 23/11/2026).
const mainFace = (card) => (card.type === 'instant' ? card.faces.Funded : card.faces.Eval);

const ENTITIES = { '&amp;': '&', '&quot;': '"', '&lt;': '<', '&gt;': '>', '&#x27;': "'", '&#39;': "'", '&nbsp;': ' ' };
const text = (s) =>
  String(s)
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(?:amp|quot|lt|gt|#x27|#39|nbsp);/g, (m) => ENTITIES[m])
    .replace(/\s+/g, ' ')
    .trim();

/** « $1,500 » -> 1500 ; « None! », « » -> null. */
export function money(s) {
  if (s == null) return null;
  const m = String(s).match(/\$?\s*(\d[\d,]*(?:\.\d+)?)/);
  return m ? Number(m[1].replace(/,/g, '')) : null;
}

const isNone = (s) => /^none!?$/i.test(String(s).trim());

/* ------------------------------------------------------------------ */
/* Le script de la page qui reecrit Elite Access                        */
/* ------------------------------------------------------------------ */

/**
 * Les reglages du script de prix de la page. Leve une erreur s'il n'est plus la : ce que le
 * visiteur voit sur Elite Access ne se deduirait plus du HTML.
 */
export function topOnePageScript(html) {
  // Les reglages sont lus dans CE script (son en-tete « PRICES COME FROM CUSTOM ATTRIBUTES »),
  // jamais dans une autre variable du meme nom ailleurs dans la page.
  const at = html.indexOf('PRICES COME FROM CUSTOM ATTRIBUTES');
  const end = at === -1 ? -1 : html.indexOf('</script>', at);
  const src = at === -1 ? '' : html.slice(at, end === -1 ? undefined : end);
  const str = (name) => src.match(new RegExp(`var ${name}\\s*=\\s*'([^']*)'`))?.[1];
  const raw = (name) => src.match(new RegExp(`var ${name}\\s*=\\s*([^;\\n]+);`))?.[1]?.trim();
  const pane = str('DRAWDOWN_PANE');
  const discount = Number(raw('ACTIVATION_DISCOUNT'));
  const round = raw('ROUND_ACTIVATION');
  const ddOld = str('DD_OLD_TEXT');
  const ddStatic = str('DD_STATIC_TEXT');
  if (!pane || !Number.isFinite(discount) || discount < 0 || discount >= 1 || !/^(true|false)$/.test(round ?? '') || !ddOld || !ddStatic)
    throw new Error('script de prix de la page introuvable ou change (DRAWDOWN_PANE / ACTIVATION_DISCOUNT / DD_*_TEXT)');
  return { pane, activationDiscount: discount, roundActivation: round === 'true', ddOld, ddStatic, targets: targetScript(html), toggles: toggleSettings(src) };
}

/**
 * Les interrupteurs des cartes, lus dans le meme script (28/11/2026) : « Funded Drawdown Mode »
 * (EOD | Intraday, onglet DRAWDOWN_PANE) et « Funded Daily Loss Limit » (le montant | No DLL, onglets
 * DLL_PANES). Chaque position a son activation fee : l'attribut data-{intraday|nodll|both}-activation
 * de la carte, sinon le calcul du script (fee « No DLL » avant remise = fee du HTML x (1 + NODLL_MARKUP),
 * puis INTRADAY_DISCOUNT avec Intraday, ACTIVATION_DISCOUNT sans). Un reglage absent : null, et la
 * position qui en depend n'est pas decrite (jamais un montant devine). Les mots sont ceux du script.
 */
function toggleSettings(src) {
  const str = (name) => src.match(new RegExp(`var ${name}\\s*=\\s*'([^']*)'`))?.[1] ?? null;
  const raw = (name) => src.match(new RegExp(`var ${name}\\s*=\\s*([^;\\n]+);`))?.[1]?.trim();
  const num = (name) => {
    const n = Number(raw(name));
    return raw(name) != null && Number.isFinite(n) ? n : null;
  };
  const bool = (name) => ({ true: true, false: false })[raw(name)] ?? null;
  const list = src.match(/var DLL_PANES\s*=\s*\[([^\]]*)\]/)?.[1];
  // Le libelle de l'interrupteur de daily loss : DLL_LABEL_BY_PANE (« Funded Daily Loss Limit » sur
  // Elite Access), sinon DLL_LABEL.
  const byPane = src.match(/var DLL_LABEL_BY_PANE\s*=\s*\{([^}]*)\}/)?.[1] ?? '';
  return {
    dllPanes: list == null ? [] : [...list.matchAll(/'([^']*)'/g)].map((m) => m[1]),
    intradayDiscount: num('INTRADAY_DISCOUNT'),
    roundIntraday: bool('ROUND_INTRADAY'),
    nodllMarkup: num('NODLL_MARKUP'),
    ddLabel: str('DD_LABEL'),
    ddIntraday: str('DD_INTRADAY_TEXT'),
    dllLabel: str('DLL_LABEL'),
    dllLabelByPane: Object.fromEntries([...byPane.matchAll(/'([^']*)'\s*:\s*'([^']*)'/g)].map((m) => [m[1], m[2]])),
    dllOff: str('DLL_OFF_TEXT'),
  };
}

/**
 * Le second script, « ELITE ACCESS PROFIT TARGET: 6% -> 4% (Nov 23, 2026) » : tant que TARGET_CUT
 * vaut true, la ligne Profit Target de l'evaluation Elite Access affiche, quelle que soit la valeur
 * du HTML, l'ancien objectif barre puis le nouveau (TARGETS, « '25': ['$1,500', '$1,000'] »).
 * Absent : le HTML est ce que le visiteur voit (null). Present mais illisible : erreur.
 */
function targetScript(html) {
  const at = html.indexOf('ELITE ACCESS PROFIT TARGET');
  if (at === -1) return null;
  const end = html.indexOf('</script>', at);
  const src = html.slice(at, end === -1 ? undefined : end);
  const cut = src.match(/var TARGET_CUT\s*=\s*(true|false)\s*;/)?.[1];
  const tab = src.match(/var ACCESS_TAB\s*=\s*'([^']*)'/)?.[1];
  const body = src.match(/var TARGETS\s*=\s*\{([\s\S]*?)\};/)?.[1];
  const pairs = body ? [...body.matchAll(/'(\d+)'\s*:\s*\['([^']*)'\s*,\s*'([^']*)'\]/g)] : [];
  if (!cut || !tab || pairs.length === 0) throw new Error('script « ELITE ACCESS PROFIT TARGET » illisible');
  if (cut === 'false') return null;
  return { tab, bySize: Object.fromEntries(pairs.map(([, k, old, now]) => [Number(k) * 1000, { old, now }])) };
}

/* ------------------------------------------------------------------ */
/* Onglets, cartes, lignes                                              */
/* ------------------------------------------------------------------ */

const PANE = /data-w-tab="([^"]+)" class="acc__content__pane v3-pricing-swiper[^"]*"/g;

/** Les data-w-tab des onglets de prix, dans l'ordre de la page. */
export function topOneTabs(html) {
  return [...html.matchAll(PANE)].map((m) => m[1]);
}

/** Le HTML d'un onglet de prix, de son ouverture a celle du suivant. */
export function topOnePane(html, tab) {
  const panes = [...html.matchAll(PANE)];
  const i = panes.findIndex((m) => m[1] === tab);
  if (i === -1) throw new Error(`onglet de prix introuvable : ${tab}`);
  const to = i + 1 < panes.length ? panes[i + 1].index : html.length;
  return html.slice(panes[i].index, to);
}

/**
 * Le libelle du bouton d'un onglet de prix (« Elite Daily » pour data-w-tab="Elite"), tel que la page
 * l'ecrit : le premier texte du bouton, avant sa pastille (« 55% OFF »). null sans bouton lisible.
 */
export function topOneTabLabel(html, tab) {
  return tabTexts(html, tab)[0] ?? null;
}

/** Les pastilles du bouton d'un onglet, apres son libelle (« 55% OFF », « 1 + 1 FREE »). */
export function topOneTabTags(html, tab) {
  return tabTexts(html, tab).slice(1);
}

function tabTexts(html, tab) {
  for (const m of html.matchAll(/<a\b[^>]*\bdata-w-tab="([^"]+)"[^>]*class="v3-tab-btn[^"]*"[^>]*>([\s\S]*?)<\/a>/g)) {
    if (m[1] !== tab) continue;
    return [...m[2].replace(/<svg[\s\S]*?<\/svg>/g, '').matchAll(/<div[^>]*>([^<]+)<\/div>/g)].map((t) => text(t[1])).filter(Boolean);
  }
  return [];
}

/** Les cartes d'un onglet : [{ size, title, html }], dans l'ordre de la page. */
export function topOneCards(pane) {
  const starts = [...pane.matchAll(/<div[^>]*class="v3-pricing-slide"[^>]*>/g)];
  return starts.map((m, i) => {
    const card = pane.slice(m.index, i + 1 < starts.length ? starts[i + 1].index : pane.length);
    const titles = [...card.matchAll(/v3-pricing-title">([^<]*)</g)];
    // Deux titres dans une carte : une carte dont l'ouverture n'est plus reconnue s'est fondue dans
    // celle d'avant. La lire ferait disparaitre une taille encore vendue.
    if (titles.length > 1) throw new Error(`carte ${i} : ${titles.length} titres, la mise en page a change`);
    const title = titles[0]?.[1].match(/^\s*\$(\d+)K\b\s*(.*)$/);
    if (!title) throw new Error(`carte ${i} sans taille lisible`);
    return { size: Number(title[1]) * 1000, title: text(title[2]), html: card };
  });
}

const ROW =
  /<div class="v3-table-row-info"><div>([^<]*)<\/div><\/div>(?:<div class="v3-table-row-value"><div>([\s\S]*?)<\/div><\/div>|<div class="v3-table-row-value-wrapper"><div class="v3-table-row-value first"><div>([^<]*)<\/div><\/div><div class="v3-table-row-value"><div>([^<]*)<\/div><\/div>)/g;

/**
 * Les lignes d'une face : { « profit target » : { label, value, old } } (libelle en minuscules,
 * espaces insecables ramenes). Les interrupteurs (.v3-table-row-info difficulty) n'en sont pas.
 */
export function faceRows(face) {
  const rows = {};
  for (const [, label, single, first, second] of face.matchAll(ROW)) {
    const name = text(label);
    const key = name.toLowerCase();
    if (key in rows) continue; // la premiere ligne gagne
    if (single != null) {
      const old = single.match(/<em>([\s\S]*?)<\/em>/);
      rows[key] = { label: name, value: text(single.replace(/<em>[\s\S]*?<\/em>/g, ' ')), old: old ? text(old[1]) : null };
    } else {
      rows[key] = { label: name, value: text(second), old: text(first) };
    }
  }
  return rows;
}

/** Les faces de regles d'une carte : { Eval: rows, Funded: rows } (une face absente = absente). */
export function cardFaces(card) {
  const starts = [...card.matchAll(/data-w-tab="(Eval|Funded)" class="rules-tab-content w-tab-pane[^"]*"/g)];
  const faces = {};
  starts.forEach((m, i) => {
    faces[m[1]] = faceRows(card.slice(m.index, i + 1 < starts.length ? starts[i + 1].index : card.length));
  });
  return faces;
}

/* ------------------------------------------------------------------ */
/* Lecture de la page                                                   */
/* ------------------------------------------------------------------ */

function feeAt(fee, discount, round) {
  const d = fee * (1 - discount);
  return round ? Math.round(d) : Math.round(d * 100) / 100;
}

// Le type d'un onglet que TOPONE_TABS ne connait pas, d'apres le titre de ses cartes.
function titleType(cards, tab) {
  const types = new Set(cards.map((c) => TITLE_TYPES[c.title.toLowerCase()]));
  if (types.size !== 1 || types.has(undefined)) {
    const titles = [...new Set(cards.map((c) => c.title))].join(' / ');
    throw new Error(`${tab}: type de compte illisible (titres « ${titles} »)`);
  }
  return [...types][0];
}

// La mention sous le prix : « One Time Fee », « One time payment », « <span class="monthly-crossed">
// Monthly Payment</span> One time fee » (Elite Daily, le mot barre ne compte pas). null si elle ne dit
// ni l'un ni l'autre.
function priceTypeOf(cardHtml) {
  const notice = cardHtml.match(/<div class="v3-pricing-notice[^"]*">([\s\S]*?)<\/div><\/div>/)?.[1];
  if (notice == null) return null;
  const said = text(notice.replace(/<span[^>]*crossed[^>]*>[\s\S]*?<\/span>/g, ' '));
  if (/\bone[\s-]?time\b/i.test(said)) return 'one-time';
  if (/\bmonth(ly)?\b/i.test(said)) return 'monthly';
  return null;
}

/**
 * Les cartes telles qu'un visiteur les voit au chargement, onglet par onglet dans l'ordre de la page :
 * [{ programName, tab, type, priceType, size, price, originalPrice, badge, activationFee, activationFeeOld, info, faces }].
 * originalPrice : null sans prix barre. activationFee : null sans ligne Activation Fee (Instant Sim
 * Funded, Ignite), 0 pour « None! ». priceType : null si la mention sous le prix ne le dit pas.
 * Une page sans onglet de prix, un onglet sans carte, une carte, une taille ou un prix illisible leve
 * une erreur : la firme passe stale.
 */
export function readTopOne(html) {
  const script = topOnePageScript(html);
  const tabs = topOneTabs(html);
  if (tabs.length === 0) throw new Error('aucun onglet de prix sur la page');
  const out = [];
  const names = new Set();
  for (const tab of tabs) {
    const programName = TOPONE_TABS[tab] ?? topOneTabLabel(html, tab) ?? tab;
    if (names.has(programName)) throw new Error(`${tab}: un second onglet de prix pour « ${programName} »`);
    names.add(programName);
    const pane = topOnePane(html, tab);
    // Une valeur par mode d'interrupteur posee sur une carte (data-eod-price…) changerait ce
    // qu'affiche la position par defaut : le modele ci-dessous ne la sait pas lire.
    if (/data-eod-(price|reset|activation)=/.test(pane)) throw new Error(`${tab}: attribut data-eod-* inattendu`);
    const cards = topOneCards(pane);
    if (cards.length === 0) throw new Error(`${tab}: aucune carte de prix dans l'onglet`);
    if (new Set(cards.map((c) => c.size)).size !== cards.length) throw new Error(`${tab}: deux cartes pour la meme taille`);
    const type = PROGRAM_TYPES[programName] ?? titleType(cards, tab);
    const tabTags = topOneTabTags(html, tab);
    cards.forEach((card) => {
      const price = money(card.html.match(/<div class="v3-price-current">([^<]*)</)?.[1]);
      if (price == null) throw new Error(`${tab} $${card.size / 1000}K: prix illisible`);
      // Le prix barre : absent (ou vide) quand la firme n'en affiche plus, illisible = erreur.
      const oldText = card.html.match(/<div class="v3-price-old">([^<]*)</)?.[1];
      const originalPrice = oldText == null || text(oldText) === '' ? null : money(oldText);
      if (oldText != null && text(oldText) !== '' && originalPrice == null)
        throw new Error(`${tab} $${card.size / 1000}K: prix barre « ${text(oldText)} » illisible`);
      const badge = text(card.html.match(/v3-pricing-discount"><div>([^<]*)</)?.[1] ?? '') || null;
      const faces = cardFaces(card.html);
      const main = mainFace({ type, faces });
      if (!main) throw new Error(`${tab} $${card.size / 1000}K: face de regles introuvable`);

      // Activation Fee : une ligne par carte d'evaluation, aucune sur les comptes instantanes.
      const feeRow = main['activation fee'];
      let activationFee = null;
      let activationFeeOld = null;
      let regular = null; // le montant du HTML, avant la remise du script
      if (feeRow) {
        if (isNone(feeRow.value)) activationFee = 0;
        else {
          const fee = money(feeRow.value);
          regular = fee;
          if (fee == null || fee <= 0 || fee > 6000) throw new Error(`${tab} $${card.size / 1000}K: activation fee « ${feeRow.value} » illisible`);
          if (tab === script.pane && script.activationDiscount > 0) {
            activationFee = feeAt(fee, script.activationDiscount, script.roundActivation);
            activationFeeOld = fee;
          } else activationFee = fee;
        }
      } else if (/Activation Fee/i.test(card.html)) {
        throw new Error(`${tab} $${card.size / 1000}K: une ligne Activation Fee illisible`);
      }

      // « Drawdown Mode » d'Elite Access, tel que le script l'ecrit au chargement.
      if (tab === script.pane) {
        for (const [face, shown, old] of [['Eval', script.ddStatic, script.ddOld], ['Funded', script.ddOld, null]]) {
          const row = faces[face]?.['drawdown mode'];
          if (row) Object.assign(row, { value: shown, old });
        }
      }
      // Profit Target de l'evaluation Elite Access, tel que le second script l'ecrit.
      const cut = script.targets?.tab === tab ? script.targets.bySize[card.size] : null;
      if (cut && faces.Eval?.['profit target']) Object.assign(faces.Eval['profit target'], { value: cut.now, old: cut.old });

      // Le bandeau de la carte (« 1 Day to Pass », « 5 Day Payouts », « Copy Trade 10 Accounts »).
      const wrap = card.html.match(/<div class="v3-pricing-info-wrap">([\s\S]*?)<div class="v3-price-wrap">/)?.[1] ?? '';
      const info = [...wrap.replace(/<svg[\s\S]*?<\/svg>/g, '').matchAll(/<div>([^<]+)<\/div>/g)].map((m) => text(m[1])).filter(Boolean);
      const priceType = priceTypeOf(card.html);
      // Les autres positions des interrupteurs de la carte (Elite Access) : leur activation fee.
      const variants = regular != null ? toggleVariants(card.html, tab, regular, script) : null;
      out.push({ programName, tab, type, priceType, size: card.size, price, originalPrice, badge, activationFee, activationFeeOld, info, faces, tabTags, variants });
    });
  }
  return out;
}

/**
 * Les positions des interrupteurs d'une carte de l'onglet DRAWDOWN_PANE (Elite Access), comme le
 * script les affiche : { intraday, nodll, both } -> { activationFee, was, price }, plus les mots du
 * script (words). was = le montant barre a cote (fee du HTML, ou fee « No DLL » avant remise) ;
 * price = data-{mode}-price de la carte, null sans (le prix ne bouge pas). null : rien a decrire.
 * Les attributs sont lus sur l'ouverture de la carte (.v3-pricing-slide), la ou la page les pose.
 */
function toggleVariants(cardHtml, tab, regular, script) {
  const t = script.toggles;
  if (tab !== script.pane) return null;
  const open = cardHtml.match(/^<div[^>]*>/)?.[0] ?? '';
  const attr = (name) => money(open.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1]);
  const drawdown = t.intradayDiscount != null && t.roundIntraday != null;
  const dll = t.dllPanes.includes(tab) && t.nodllMarkup != null;
  const nodllList = dll ? Math.round(regular * (1 + t.nodllMarkup)) : null;
  const out = {};
  if (drawdown)
    out.intraday = {
      activationFee: attr('data-intraday-activation') ?? attr('data-hard-activation') ?? feeAt(regular, t.intradayDiscount, t.roundIntraday),
      was: regular,
      price: attr('data-intraday-price'),
    };
  if (dll)
    out.nodll = {
      activationFee: attr('data-nodll-activation') ?? feeAt(nodllList, script.activationDiscount, script.roundActivation),
      was: nodllList,
      price: attr('data-nodll-price'),
    };
  if (drawdown && dll)
    out.both = {
      activationFee: attr('data-both-activation') ?? feeAt(nodllList, t.intradayDiscount, t.roundIntraday),
      was: nodllList,
      price: attr('data-both-price'),
    };
  if (!Object.keys(out).length) return null;
  out.words = { ddLabel: t.ddLabel, ddIntraday: t.ddIntraday, ddOld: script.ddOld, dllLabel: t.dllLabelByPane[tab] ?? t.dllLabel, dllOff: t.dllOff };
  return out;
}

/* ------------------------------------------------------------------ */
/* Ce que le site en tire                                               */
/* ------------------------------------------------------------------ */

/**
 * La promo de la firme, au code JTNQ, tiree des pastilles de chaque onglet (jamais de la
 * banniere ni d'une phrase hors de l'onglet) : « 55% off Elite Daily » pour une pastille en
 * pourcentage ; un onglet a pastille sans pourcentage (Elite Access « SAVE NOW ») dont toutes les
 * cartes sont au meme prix barre dit « Elite Access at $39 ». null quand plus rien n'est remise.
 * Une offre que le bouton de l'onglet affiche sans pourcentage (« 1 + 1 FREE » sur Elite Access,
 * 28/11/2026) s'y ajoute dans ses mots, entre parentheses. Un pourcentage du bouton (« UP TO 70%
 * OFF » sur Ignite) ne compte pas : la remise vient des prix des cartes (CLAUDE.md, discount-words).
 */
export function topOnePromo(cards) {
  const parts = [];
  for (const programName of new Set(cards.map((c) => c.programName))) {
    const mine = cards.filter((c) => c.programName === programName);
    const offers = (mine[0].tabTags ?? []).filter((tag) => !/%\s*off\b/i.test(tag));
    const extra = offers.length ? ` (${offers.join(', ')})` : '';
    const pcts = new Set(mine.map((c) => c.badge?.match(/^(\d+)% OFF$/i)?.[1]).filter(Boolean));
    const prices = new Set(mine.map((c) => c.price));
    if (pcts.size === 1 && mine.every((c) => c.badge && c.originalPrice > c.price)) parts.push(`${[...pcts][0]}% off ${programName}${extra}`);
    else if (prices.size === 1 && mine.every((c) => c.originalPrice > c.price)) parts.push(`${programName} at $${[...prices][0]}${extra}`);
    else if (extra) parts.push(`${programName}${extra}`);
  }
  return parts.length ? { label: parts.join(', '), code: TOPONE_CODE } : null;
}

// Libelle de ligne -> champ compare par scripts/check-rule-drift.mjs. L'evaluation et les
// comptes instantanes ecrivent la meme regle differemment (« Max Drawdown (EOD) » / « Trailing
// max drawdown », « Consistency on Eval » / « Consistency »).
const RULE_ROWS = {
  'profit target': 'profitTarget',
  'max drawdown (eod)': 'maxDrawdown',
  'max drawdown': 'maxDrawdown',
  'trailing max drawdown': 'maxDrawdown',
  'daily loss limit': 'dailyLoss',
  'consistency on eval': 'consistency',
  consistency: 'consistency',
  'max contracts': 'contracts',
};

/**
 * Les regles qu'une carte publie pour la phase que le JSON garde (l'evaluation des challenges,
 * le compte des instantanes) : { profitTarget, maxDrawdown, dailyLoss, consistency, contracts },
 * en texte, tels que la page les ecrit. Un champ absent = la carte ne le dit pas.
 */
export function topOneCardRules(card) {
  const face = mainFace(card);
  const rules = {};
  for (const [key, row] of Object.entries(face ?? {})) {
    const field = RULE_ROWS[key];
    if (field && !(field in rules)) rules[field] = row.value;
  }
  return rules;
}

/* ------------------------------------------------------------------ */
/* Le catalogue du JSON du site                                         */
/* ------------------------------------------------------------------ */

// Le type de drawdown, dans le vocabulaire du comparateur (app/prop-firms/futures.ts, DdType), d'apres
// ce que la carte ecrit :
//   - Elite Daily « Max Drawdown (EOD) » : help.toponefutures.com « Elite Daily V2 – Overview »,
//     « End of Day trailing drawdown » -> EOD Trailing ;
//   - Instant Sim Funded, Ignite « Trailing max drawdown » + « Drawdown mode: End of day » -> EOD Trailing ;
//   - Elite Access, evaluation « Static » (ecrit par le script de la page, offre Black November) ;
//   - « Drawdown mode: Intraday » (l'autre position de l'interrupteur d'Elite Access) -> Intraday :
//     help.toponefutures.com « Elite ACCESS Intraday - Maximum Loss Limit - Funded Phase (Intraday) »,
//     lu le 28/11/2026, « Trailing Intra-Day Drawdown […] trails your highest intraday equity ».
// Un mode que cette liste ne nomme pas : undefined, la cle reste absente (jamais devinee).
function ddTypeOf(card) {
  const face = mainFace(card);
  const mode = face['drawdown mode']?.value ?? '';
  if (/^static$/i.test(mode)) return 'Static';
  if (/^(eod|end of day)$/i.test(mode)) return 'EOD Trailing';
  if (/^intraday$/i.test(mode)) return 'Intraday';
  if (!mode && face['max drawdown (eod)']) return 'EOD Trailing';
  return undefined;
}

const money$ = (n) => `$${n.toLocaleString('en-US')}`;

// Ce que la carte publie sans champ dans le JSON, dans ses mots : Reset Fee, Max Accounts, une
// valeur barree (« Profit target $1,000 (was $1,500) »), le bandeau « Copy Trade 10 Accounts ».
function noteOf(card) {
  const face = mainFace(card);
  const parts = [];
  const reset = face['reset fee']?.value;
  if (reset) parts.push(`Reset fee ${reset.replace(/^only\s+/i, '')}`);
  if (card.activationFeeOld != null) parts.push(`Activation fee ${money$(card.activationFee)} (was ${money$(card.activationFeeOld)})`);
  for (const key of ['profit target', 'trailing max drawdown', 'max drawdown (eod)']) {
    const row = face[key];
    if (row?.old) parts.push(`${row.label.replace(/ \(EOD\)$/, '')} ${row.value} (was ${row.old})`.replace(/^\w/, (c) => c.toUpperCase()));
  }
  const accounts = face['max accounts'];
  if (accounts) parts.push(`Max ${accounts.value} accounts${accounts.old ? ` (was ${accounts.old})` : ''}`);
  for (const line of card.info) if (/copy trade/i.test(line)) parts.push(line);
  for (const option of [noDllNote(card.variants), intradayNote(card.variants)]) if (option) parts.push(option);
  return parts.length ? `${parts.join('. ')}.` : undefined;
}

// Les positions des interrupteurs d'Elite Access n'ont pas de bouton sur le site : elles vont dans la
// note, avec les mots et les prix de leur page, comme l'autre version de Lucid (vendue avec et sans
// daily loss, sans bouton ; le comparateur futures n'a pas de colonne Daily loss, regle d'Angelo du
// 01/11/2026). Sans les mots du script, rien.
const optionFee = ({ activationFee, was }) => `${money$(activationFee)}${was != null && was !== activationFee ? ` (was ${money$(was)})` : ''}`;
// Un prix de carte propre a la position (data-{mode}-price), s'il y en a un, est dit avant.
const optionPrice = ({ price: p }) => (p != null ? `price ${money$(p)}, ` : '');

// « Funded Daily Loss Limit No DLL: activation fee $167 (was $222) » (25K, drawdown funded EOD).
function noDllNote(v) {
  if (!v?.nodll || !v.words.dllLabel || !v.words.dllOff) return null;
  return `${v.words.dllLabel} ${v.words.dllOff}: ${optionPrice(v.nodll)}activation fee ${optionFee(v.nodll)}`;
}

// « Funded Drawdown Mode Intraday (evaluation Drawdown Mode EOD): activation fee $90 (was $139); with
// No DLL: activation fee $144 (was $222) » (25K).
function intradayNote(v) {
  if (!v?.intraday || !v.words.ddLabel || !v.words.ddIntraday) return null;
  let out = `${v.words.ddLabel} ${v.words.ddIntraday} (evaluation Drawdown Mode ${v.words.ddOld}): ${optionPrice(v.intraday)}activation fee ${optionFee(v.intraday)}`;
  if (v.both && v.words.dllOff) out += `; with ${v.words.dllOff}: ${optionPrice(v.both)}activation fee ${optionFee(v.both)}`;
  return out;
}

// « 1 Day to Pass » (Elite Access) : le minimum de jours, comme minDays des autres firmes.
const minDaysOf = (card) => card.info.map((l) => l.match(/^(\d+) Days? to Pass$/i)?.[1]).find(Boolean);

// Une regle en dollars telle que la carte l'ecrit : « $1,500 » -> 1500, « None! » -> null (la firme
// dit qu'il n'y en a pas). Autre chose : undefined, la carte ne se lit pas, la cle reste absente.
const amount = (v) => (v == null ? undefined : isNone(v) ? null : /^\$\s?\d[\d,]*(?:\.\d+)?$/.test(v) ? money(v) : undefined);
// « 40% » tel quel, « None! » -> "None" (comme le reste du JSON), autre chose : absente.
const pct = (v) => (v == null ? undefined : isNone(v) ? 'None' : /\d\s*%/.test(v) ? v : undefined);

/**
 * Un plan du catalogue, tel que la carte le publie. Une cle n'est posee que si la carte la dit :
 * une regle absente ou illisible reste absente, et pour un plan deja publie c'est la valeur du JSON
 * qui reste (scripts/lib/catalog-sync.mjs). C'est le cas du drawdown de l'evaluation Elite Access :
 * sa carte n'en montre que le mode, le montant vient de l'article d'aide (help.toponefutures.com
 * « Elite ACCESS Static – Maximum Loss Limit – Evaluation Phase (Static) », lu le 23/11/2026,
 * $1,000 / $2,000 / $3,000 / $4,000), tenu a la main dans le JSON.
 * profitTarget : null sur un compte sans evaluation, qui n'en a pas (CLAUDE.md, Angelo 22/10/2026).
 * note : null quand la carte n'a plus rien a dire, pour qu'une ancienne note ne reste pas.
 */
function planOf(card) {
  const r = topOneCardRules(card);
  const plan = { size: card.size, price: card.price, originalPrice: card.originalPrice };
  const put = (key, value) => {
    if (value !== undefined) plan[key] = value;
  };
  put('profitTarget', card.type === 'instant' ? null : amount(r.profitTarget));
  put('maxDrawdown', amount(r.maxDrawdown) ?? undefined); // « None! » n'est pas un drawdown : absente
  put('ddType', ddTypeOf(card));
  put('dailyLoss', amount(r.dailyLoss));
  put('consistency', pct(r.consistency));
  put('contracts', r.contracts && /\d/.test(r.contracts) ? r.contracts : undefined);
  const minDays = minDaysOf(card);
  if (minDays) plan.minDays = Number(minDays);
  // Activation fee : la ligne de la carte. Une evaluation dont la carte n'en a plus perd l'ancien
  // montant (null) ; un compte sans evaluation n'en a jamais eu, la cle reste absente.
  if (card.activationFee != null || card.type === 'eval') plan.activationFee = card.activationFee;
  plan.note = noteOf(card) ?? null;
  return plan;
}

/**
 * Le catalogue que la page vend, chemin `programs` de scripts/scrape-prop-firms.mjs (guardCatalog +
 * syncCatalog) : un programme par onglet de prix, dans l'ordre de la page, un plan par carte.
 * priceType n'est pose que si toutes les cartes de l'onglet disent la meme chose.
 */
export function topOnePrograms(cards, payoutByProgram = null) {
  const programs = [];
  for (const name of new Set(cards.map((c) => c.programName))) {
    const mine = cards.filter((c) => c.programName === name);
    const program = { name, type: mine[0].type };
    const kinds = new Set(mine.map((c) => c.priceType));
    if (kinds.size === 1 && mine[0].priceType) program.priceType = mine[0].priceType;
    program.plans = mine.map((card) => {
      const plan = planOf(card);
      // Objet complet ou rien : une taille sans regle retire le programme (topOnePayouts).
      const rules = payoutByProgram?.[card.programName]?.[card.size];
      if (rules) plan.payoutRules = rules;
      return plan;
    });
    programs.push(program);
  }
  return programs;
}

export async function fetchTopOneCards(fetchText) {
  return readTopOne(await fetchText(TOPONE_URL));
}

/* ------------------------------------------------------------------ */
/* Le 1er payout, lu sur help.toponefutures.com (28/11/2026)            */
/* ------------------------------------------------------------------ */

// Pages d'aide relues chaque jour. Une page illisible : cette cle manque, le programme
// ne rend pas payoutRules (l'objet du JSON reste), la firme ne passe pas stale pour ca.
// dateModified entre parentheses, releve le 28/11/2026.
export const TOPONE_HELP = {
  // Elite Daily V2 - Overview (2026-11-17)
  dailyOverview: 'https://help.toponefutures.com/en/articles/15056075-elite-daily-v2-overview',
  // Elite Daily V2 - Daily Payout Rules (2026-10-02)
  dailyPayout: 'https://help.toponefutures.com/en/articles/15056446-elite-daily-v2-daily-payout-rules',
  // Elite ACCESS Static - Payout Requirements (2026-11-08). Prix affiche : Static + EOD + DLL standard.
  accessPayout: 'https://help.toponefutures.com/en/articles/17889378-elite-access-static-payout-requirements',
  // Elite ACCESS Static - Maximum Loss Limit - Funded Phase (EOD Trailing) (2026-11-02)
  accessFundedDd: 'https://help.toponefutures.com/en/articles/17889370-elite-access-static-maximum-loss-limit-funded-phase-eod-trailing',
  // Elite ACCESS Static - Maximum Loss Limit - Evaluation Phase (Static) (2026-11-02)
  accessEvalDd: 'https://help.toponefutures.com/en/articles/17889369-elite-access-static-maximum-loss-limit-evaluation-phase-static',
  // Overview of the Instant Sim Funded Program (2026-10-27)
  instantOverview: 'https://help.toponefutures.com/en/articles/11020805-overview-of-the-instant-sim-funded-program',
  // Instant Sim Funded Account - Payout Requirements (2026-10-01)
  instantPayout: 'https://help.toponefutures.com/en/articles/12718038-instant-sim-funded-account-payout-requirements',
  // Understanding the Profit Split on Sim Funded Accounts (2026-10-02). L'article Instant ne donne pas le split.
  split: 'https://help.toponefutures.com/en/articles/10907430-understanding-the-profit-split-on-sim-funded-accounts',
  // Ignite Accounts Overview (2026-11-09)
  igniteOverview: 'https://help.toponefutures.com/en/articles/12671168-ignite-accounts-overview',
  // Ignite Accounts : Payout Requirements (2026-10-01)
  ignitePayout: 'https://help.toponefutures.com/en/articles/12707415-ignite-accounts-payout-requirements',
};

const SIZES = [25000, 50000, 100000, 150000];
const PAYOUT_KEYS = ['fundedDrawdown', 'profitBeforePayout', 'buffer', 'minPayout', 'maxPayout', 'minDays', 'winningDays', 'consistency', 'split'];
// Une cellule de tableau, et rien d'autre : « 1, 2, 3 » (contract scaling) ou « 3.5% » d'une autre
// ligne ne passent pas pour une ligne qu'on n'a pas demandee.
const CELL = /^(?:\$[\d,]+(?:\s*\([^)]*\))?|\d+(?:\.\d+)?%|\d+|None|Daily|90\/10|90%)$/;

/** Le corps d'un article Intercom, sans le bandeau « Related Articles ». */
export function helpArticleText(html) {
  const start = String(html).search(/class="[^"]*article_body/);
  if (start === -1) throw new Error('article_body introuvable');
  const after = html.indexOf('>', start);
  if (after === -1) throw new Error('article_body introuvable');
  const cut = html.slice(after + 1);
  const end = cut.search(/Related [Aa]rticles|Did this answer your question/);
  const slice = cut.slice(0, end === -1 ? 80000 : end);
  return slice
    .replace(/<script[\s\S]*?<\/script>/g, '')
    .replace(/<style[\s\S]*?<\/style>/g, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(?:p|div|h1|h2|h3|h4|li|tr|section)>/gi, '\n')
    .replace(/<(?:td|th)[^>]*>/gi, ' | ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

export async function fetchTopOneHelp(fetchText) {
  const warnings = [];
  const articles = {};
  await Promise.all(Object.entries(TOPONE_HELP).map(async ([key, url]) => {
    try {
      const text = helpArticleText(await fetchText(url));
      if (text.length < 200) throw new Error('texte trop court');
      articles[key] = text;
    } catch (e) {
      warnings.push(`page d'aide illisible (${url}): ${e.message}`);
    }
  }));
  return { articles, warnings };
}

function articleLines(text) {
  return String(text)
    .split('\n')
    .map((l) => l.replace(/^\s*\|\s*/, '').replace(/\s+/g, ' ').trim())
    .filter((l) => l.replace(/\|/g, '').trim() !== '');
}

function sizeOf(s) {
  const k = String(s).match(/^\$(\d+)K$/i);
  if (k) {
    const v = Number(k[1]) * 1000;
    return SIZES.includes(v) ? v : null;
  }
  const n = String(s).match(/^\$([\d,]+)$/);
  if (!n) return null;
  const v = Number(n[1].replace(/,/g, ''));
  return SIZES.includes(v) ? v : null;
}

function moneyCell(s) {
  const m = String(s).match(/^\$([\d,]+)/);
  return m ? Number(m[1].replace(/,/g, '')) : null;
}

/** Les 4 cellules qui suivent un libelle exact. null si la ligne n'est pas un tableau de 4. */
function row4(lines, label) {
  for (let i = 0; i < lines.length; i++) {
    if (lines[i] !== label) continue;
    const cells = lines.slice(i + 1, i + 5);
    if (cells.length === 4 && cells.every((c) => CELL.test(c))) return cells;
  }
  return null;
}

function row4after(lines, headerRe, label) {
  const i = lines.findIndex((l) => headerRe.test(l));
  if (i < 0) return null;
  return row4(lines.slice(i + 1), label);
}

/** Quatre tailles d'affilee : l'en-tete du tableau, dans l'ordre de la page. */
function headerSizes(lines) {
  for (let i = 0; i <= lines.length - 4; i++) {
    const sizes = lines.slice(i, i + 4).map(sizeOf);
    if (sizes.every((s) => s != null) && new Set(sizes).size === 4) return sizes;
  }
  return null;
}

function zip(sizes, cells, parse) {
  if (!sizes || !cells) return null;
  const out = {};
  for (let i = 0; i < sizes.length; i++) {
    const v = parse(cells[i]);
    if (v === undefined) return null;
    out[sizes[i]] = v;
  }
  return out;
}

const dollars = (c) => {
  const n = moneyCell(c);
  return n == null ? undefined : n;
};
const whole = (c) => (/^\d+$/.test(c) ? Number(c) : undefined);
const pctCell = (c) => {
  if (/^none$/i.test(c)) return null;
  const m = c.match(/^(\d+(?:\.\d+)?)%$/);
  return m ? Number(m[1]) : undefined;
};
const splitCell = (c) => {
  const m = c.match(/^(\d+)(?:\/10|%)$/);
  return m ? Number(m[1]) : undefined;
};

/** Taille puis montant, a partir d'un titre. Les $24,000 / $48,000 (niveaux de breach) ne sont pas des tailles. */
function pairsAfter(lines, headerRe) {
  const i = lines.findIndex((l) => headerRe.test(l));
  if (i < 0) return null;
  const out = {};
  for (let j = i + 1; j < lines.length && Object.keys(out).length < 4; j++) {
    const size = sizeOf(lines[j]);
    if (size == null || size in out) continue;
    const amt = moneyCell(lines[j + 1] ?? '');
    if (amt == null) return null;
    out[size] = amt;
  }
  return SIZES.every((s) => out[s] != null) ? out : null;
}

/** $25K puis max, buffer, solde minimum, sous le titre du tableau Elite Daily. */
function bufferTable(lines) {
  const i = lines.findIndex((l) => l === 'Maximum Payout and Buffer by Account Size');
  if (i < 0) return null;
  const out = {};
  for (let j = i + 1; j < lines.length && Object.keys(out).length < 4; j++) {
    const size = sizeOf(lines[j]);
    if (size == null) continue;
    const max = moneyCell(lines[j + 1] ?? '');
    const buffer = moneyCell(lines[j + 2] ?? '');
    const balance = moneyCell(lines[j + 3] ?? '');
    if (max == null || buffer == null || balance == null) return null;
    out[size] = { max, buffer, balance };
    j += 3;
  }
  return SIZES.every((s) => out[s]) ? out : null;
}

function sliceBetween(text, startRe, endRe) {
  const m = String(text).match(startRe);
  if (!m) return null;
  const from = m.index;
  if (!endRe) return text.slice(from);
  const rest = text.slice(from + m[0].length);
  const end = rest.search(endRe);
  return text.slice(from, end < 0 ? undefined : from + m[0].length + end);
}

function pack(parts) {
  const o = {};
  for (const k of PAYOUT_KEYS) if (parts[k] !== undefined) o[k] = parts[k];
  return o;
}

function cardMoney(card, key) {
  const row = card.faces?.Funded?.[key];
  if (!row) return undefined;
  const m = String(row.value).match(/^\$([\d,]+)/);
  return m ? Number(m[1].replace(/,/g, '')) : null;
}

const UNREADABLE = Symbol('unreadable');

function cardConsistency(card) {
  const row = card.faces?.Funded?.consistency;
  if (!row) return undefined;
  const v = String(row.value).trim();
  if (/^none!?$/i.test(v)) return null;
  const m = v.match(/^(\d+(?:\.\d+)?)%$/);
  return m ? Number(m[1]) : UNREADABLE;
}

// « None! » sur la carte et null dans l'aide, c'est la meme chose. Une carte muette ne contredit pas.
function agrees(cardValue, helpValue) {
  if (cardValue === undefined) return true;
  if (cardValue === UNREADABLE) return false;
  return cardValue === helpValue;
}

/**
 * Elite Daily. Overview (15056075) : tableau funded « Trailing Drawdown », « Min Trading Days
 * (Funded) » 1, « Minimum Payout » $500, « Max Payout Per Request », « Payout Buffer », « Profit
 * Split » 90/10. « Funded traders may request payouts daily, starting from Day 1. »
 * Payout (15056446) : « There is no consistency target on Elite Daily funded accounts. »
 * « A fixed buffer must remain in the account at all times. Only profits above the buffer are
 * eligible for withdrawal. » Le « Payout Buffer % » (6 % / 5 % / 3,5 % / 3 %) n'est pas un profit
 * a atteindre : pas de profitBeforePayout. fundedDrawdown seulement quand il differe du trailing
 * d'evaluation (« Trailing Max Drawdown »).
 */
function eliteDailyRules(cards, articles) {
  const funded = sliceBetween(articles.dailyOverview, /Funded Account Phase/, /Key Rule Highlights/);
  const evalPhase = sliceBetween(articles.dailyOverview, /Evaluation Phase/, /Funded Account Phase/);
  if (!funded || !evalPhase) return null;
  const lines = articleLines(funded);
  const sizes = headerSizes(lines);
  const dd = zip(sizes, row4(lines, 'Trailing Drawdown'), dollars);
  const days = zip(sizes, row4(lines, 'Min Trading Days (Funded)'), whole);
  const minP = zip(sizes, row4(lines, 'Minimum Payout'), dollars);
  const maxP = zip(sizes, row4(lines, 'Max Payout Per Request'), dollars);
  const buffer = zip(sizes, row4(lines, 'Payout Buffer'), dollars);
  const split = zip(sizes, row4(lines, 'Profit Split'), splitCell);
  const evalDd = zip(headerSizes(articleLines(evalPhase)), row4(articleLines(evalPhase), 'Trailing Max Drawdown'), dollars);
  const glance = bufferTable(articleLines(articles.dailyPayout));
  const payout = articles.dailyPayout;
  if (!dd || !days || !minP || !maxP || !buffer || !split || !evalDd || !glance) return null;
  if (!payout.includes('There is no consistency target on Elite Daily funded accounts.')) return null;
  if (!payout.includes('A fixed buffer must remain in the account at all times.')) return null;
  if (!payout.includes('Only profits above the buffer are eligible for withdrawal.')) return null;
  if (!articles.dailyOverview.includes('Funded traders may request payouts daily, starting from Day 1.')) return null;
  const out = {};
  for (const card of cards.filter((c) => c.programName === 'Elite Daily')) {
    const size = card.size;
    if ([dd, days, minP, maxP, buffer, split, evalDd].some((col) => !(size in col)) || !glance[size]) return null;
    if (days[size] !== 1 || split[size] !== 90) return null;
    if (glance[size].max !== maxP[size] || glance[size].buffer !== buffer[size]) return null;
    if (glance[size].balance !== size + buffer[size]) return null;
    if (!agrees(cardMoney(card, 'max drawdown (eod)'), dd[size])) return null;
    if (!agrees(cardConsistency(card), null)) return null;
    const parts = { buffer: buffer[size], minPayout: minP[size], maxPayout: maxP[size], minDays: days[size], consistency: null, split: split[size] };
    if (dd[size] !== evalDd[size]) parts.fundedDrawdown = dd[size];
    out[size] = pack(parts);
  }
  return Object.keys(out).length ? out : null;
}

/**
 * Elite Access Static, la version au prix affiche (drawdown funded EOD, DLL standard).
 * Payout (17889378) : « Profitable days needed » 5, « Min profit for a day to count »,
 * « Payout buffer », « Required profit before a payout », « Minimum payout » $500,
 * « Maximum payout per request », « Profit split » 90 %. « You need a minimum of 5 profitable
 * trading days ». « Your largest winning day must not exceed 40% of your total profits in your
 * current payout cycle. » « the buffer plus $500 ». Ce profit n'est pas le profit target
 * d'evaluation. Funded MLL (17889370) et eval MLL statique (17889369) : fundedDrawdown seulement
 * la ou le funded differe de l'evaluation. Pas de minDays : les 5 jours sont des jours gagnants.
 */
function eliteAccessRules(cards, articles) {
  const lines = articleLines(articles.accessPayout);
  const sizes = headerSizes(lines);
  const counts = zip(sizes, row4(lines, 'Profitable days needed'), whole);
  const minProfit = zip(sizes, row4(lines, 'Min profit for a day to count'), dollars);
  const buffer = zip(sizes, row4(lines, 'Payout buffer'), dollars);
  const profit = zip(sizes, row4(lines, 'Required profit before a payout'), dollars);
  const minP = zip(sizes, row4(lines, 'Minimum payout'), dollars);
  const maxP = zip(sizes, row4(lines, 'Maximum payout per request'), dollars);
  const split = zip(sizes, row4(lines, 'Profit split'), splitCell);
  const fundedDd = pairsAfter(articleLines(articles.accessFundedDd), /^Funded drawdown per account size$/);
  const evalDd = pairsAfter(articleLines(articles.accessEvalDd), /^Evaluation drawdown per account size$/);
  const text = articles.accessPayout;
  if (!counts || !minProfit || !buffer || !profit || !minP || !maxP || !split || !fundedDd || !evalDd) return null;
  if (!text.includes('minimum of 5 profitable trading days')) return null;
  if (!text.includes('must not exceed 40% of your total profits')) return null;
  if (!text.includes('the buffer plus $500')) return null;
  const out = {};
  for (const card of cards.filter((c) => c.programName === 'Elite Access')) {
    const size = card.size;
    if ([counts, minProfit, buffer, profit, minP, maxP, split].some((col) => !(size in col))) return null;
    if (!(size in fundedDd) || !(size in evalDd)) return null;
    if (counts[size] !== 5 || split[size] !== 90 || minP[size] == null) return null;
    if (profit[size] !== buffer[size] + 500) return null;
    if (!agrees(cardMoney(card, 'max drawdown (eod)'), fundedDd[size])) return null;
    if (!agrees(cardConsistency(card), 40)) return null;
    const parts = {
      profitBeforePayout: profit[size],
      buffer: buffer[size],
      minPayout: minP[size],
      maxPayout: maxP[size],
      winningDays: { count: counts[size], minProfit: minProfit[size] },
      consistency: 40,
      split: split[size],
    };
    if (fundedDd[size] !== evalDd[size]) parts.fundedDrawdown = fundedDd[size];
    out[size] = pack(parts);
  }
  return Object.keys(out).length ? out : null;
}

/**
 * Instant Sim Funded 2.0, comptes achetes depuis le 27/07/2026 (la carte vend ce drawdown et ce DLL).
 * Payout (12718038) : « First payout » « 6% of your initial account balance », exemple
 * « 6% of $50,000 = $3,000 ». « Your single best trading day cannot account for more than 20% of
 * your total accumulated profit at the time of your payout request ». Plafond 2.0 en paires
 * ($25,000 / $1,000 …). Overview (11020805), bloc « on or after » : le meme plafond, le drawdown
 * et le DLL, recoupes avec la carte. Split (10907430) : « All Sim Funded accounts at Top One
 * Futures use the same 90/10 profit split. » « You keep 90% of your payout amount. »
 * Pas de buffer chiffre (« to serve as a buffer » n'est pas un montant). Pas de minDays : le
 * bandeau « 5 Day Payouts » n'est pas defini par ces pages.
 */
function instantRules(cards, articles) {
  const payout = articles.instantPayout;
  const overview = articles.instantOverview;
  const splitText = articles.split;
  if (!payout.includes('6% of your initial account balance')) return null;
  if (!payout.includes('6% of $50,000 = $3,000')) return null;
  if (!payout.includes('cannot account for more than 20% of your total accumulated profit')) return null;
  if (!splitText.includes('All Sim Funded accounts at Top One Futures use the same 90/10 profit split')) return null;
  if (!splitText.includes('You keep 90% of your payout amount')) return null;
  const caps = pairsAfter(articleLines(payout), /2\.0 \(purchased on and after/);
  const lines = articleLines(overview);
  const sizes = headerSizes(lines);
  const capsOverview = zip(sizes, row4after(lines, /2\.0 \(purchased on or after/, 'Max per payout'), dollars);
  const dd = zip(sizes, row4after(lines, /2\.0 \(purchased on or after/, 'Max trailing drawdown (EOD)'), dollars);
  const dll = zip(sizes, row4after(lines, /2\.0 \(purchased on or after/, 'Daily loss limit'), dollars);
  if (!caps || !capsOverview || !dd || !dll) return null;
  const out = {};
  for (const card of cards.filter((c) => c.programName === 'Instant Sim Funded')) {
    const size = card.size;
    if (![caps, capsOverview, dd, dll].every((col) => size in col)) return null;
    const profit = (size * 6) / 100;
    if (!Number.isInteger(profit) || caps[size] !== capsOverview[size]) return null;
    // La carte doit etre la generation 2.0. Sinon on ne publie pas l'ancienne colonne.
    if (cardMoney(card, 'trailing max drawdown') !== dd[size]) return null;
    if (cardMoney(card, 'daily loss limit') !== dll[size]) return null;
    if (cardConsistency(card) !== 20) return null;
    out[size] = pack({ profitBeforePayout: profit, maxPayout: caps[size], consistency: 20, split: 90 });
  }
  return Object.keys(out).length ? out : null;
}

/**
 * Ignite. Payout (12707415) : « Profit target per payout (5%) » en dollars, « First payout: the
 * target is 5% of your initial account balance. » Un dollar qui n'est pas 5 % de CETTE taille :
 * la page se contredit, on ne rend rien. « Max consistency » 15 % et « Your single best trading
 * day cannot account for more than 15% of your total accumulated profit ». « Minimum payout »
 * $250. « Maximum payout per request ». « Profit split » 90 % et « You keep 90% of the payout
 * amount ». « Minimum trading days » None et « There is no minimum number of trading days. »
 * Overview (12671168) : « Max loss limit (EOD trailing) » recoupe avec la carte. Pas de
 * fundedDrawdown : ce drawdown est deja celui du plan.
 */
function igniteRules(cards, articles) {
  const payout = articles.ignitePayout;
  const lines = articleLines(payout);
  const sizes = headerSizes(lines);
  const target = zip(sizes, row4(lines, 'Profit target per payout (5%)'), dollars);
  const consistency = zip(sizes, row4(lines, 'Max consistency (best day / total profit)'), pctCell);
  const minP = zip(sizes, row4(lines, 'Minimum payout'), dollars);
  const maxP = zip(sizes, row4(lines, 'Maximum payout per request'), dollars);
  const split = zip(sizes, row4(lines, 'Profit split'), splitCell);
  const days = zip(sizes, row4(lines, 'Minimum trading days'), (c) => (c === 'None' ? 0 : undefined));
  const overview = articleLines(articles.igniteOverview);
  const overviewSizes = headerSizes(overview);
  const mll = zip(overviewSizes, row4(overview, 'Max loss limit (EOD trailing)'), dollars);
  const overviewTarget = zip(overviewSizes, row4(overview, 'Profit target per payout (5%)'), dollars);
  if (!target || !consistency || !minP || !maxP || !split || !days || !mll || !overviewTarget) return null;
  if (!payout.includes('First payout: the target is 5% of your initial account balance')) return null;
  if (!payout.includes('cannot account for more than 15% of your total accumulated profit')) return null;
  if (!payout.includes('You keep 90% of the payout amount')) return null;
  if (!payout.includes('There is no minimum number of trading days.')) return null;
  const out = {};
  for (const card of cards.filter((c) => c.programName === 'Ignite')) {
    const size = card.size;
    if ([target, consistency, minP, maxP, split, days, mll, overviewTarget].some((col) => !(size in col))) return null;
    if (target[size] !== (size * 5) / 100 || !Number.isInteger(target[size])) return null;
    if (overviewTarget[size] !== target[size]) return null;
    if (consistency[size] !== 15 || split[size] !== 90 || days[size] !== 0) return null;
    if (cardMoney(card, 'trailing max drawdown') !== mll[size]) return null;
    if (cardConsistency(card) !== 15) return null;
    out[size] = pack({
      profitBeforePayout: target[size],
      minPayout: minP[size],
      maxPayout: maxP[size],
      minDays: 0,
      consistency: 15,
      split: 90,
    });
  }
  return Object.keys(out).length ? out : null;
}

const PAYOUT_READERS = [
  ['Elite Daily', ['dailyOverview', 'dailyPayout'], eliteDailyRules],
  ['Elite Access', ['accessPayout', 'accessFundedDd', 'accessEvalDd'], eliteAccessRules],
  ['Instant Sim Funded', ['instantPayout', 'instantOverview', 'split'], instantRules],
  ['Ignite', ['ignitePayout', 'igniteOverview'], igniteRules],
];

/**
 * payoutRules de chaque taille, ou la cle absente pour tout le programme.
 * `articles` null : on ne tente pas la lecture (pas d'avertissement).
 * Un article manquant ou un tableau illisible : ce programme est absent, les autres restent.
 * @returns {{ byProgram: Record<string, Record<number, object>> | null, warnings: string[] }}
 */
export function topOnePayouts(cards, articles) {
  if (articles == null) return { byProgram: null, warnings: [] };
  const warnings = [];
  const byProgram = {};
  for (const [name, keys, read] of PAYOUT_READERS) {
    const missing = keys.filter((k) => !articles[k]);
    if (missing.length) {
      warnings.push(`${name}: payoutRules non relu (${missing.join(', ')} illisible)`);
      continue;
    }
    const rules = read(cards, articles);
    const mine = cards.filter((c) => c.programName === name);
    if (!rules || mine.some((c) => !rules[c.size])) {
      warnings.push(`${name}: payoutRules non relu (tableau illisible ou en desaccord avec la carte)`);
      continue;
    }
    byProgram[name] = rules;
  }
  return { byProgram, warnings };
}
