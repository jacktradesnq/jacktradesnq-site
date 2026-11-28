/**
 * E8 Markets (futures), lu sur e8futures.com : le configurateur « Configure
 * Your Account in Seconds » de la page d'accueil.
 *
 * Ce que la page est devenue (constate le 2026-10-21, lecture en panne depuis
 * au moins le 2026-10-12) : plus de cartes « ACCOUNT SIZE » par taille, plus de
 * bouton « Configure Challenge » qui les ouvre. A la place :
 *
 *   - trois boutons de programme (E8 Signature / E8 Zero MAX / E8 Zero Starter) ;
 *   - une rangee de tuiles de taille ($25K, $50K, ...), chacune avec son prix
 *     barre puis son prix remise ;
 *   - UN panneau de detail pour la tuile choisie, titre
 *     « E8 Signature · Account · $25K », avec le prix, « Save $30 with code E8 »,
 *     puis CHALLENGE RULES / PERFORMANCE RULES / REWARDS.
 *
 * On clique donc chaque programme, puis chaque tuile, et on lit le panneau.
 * Chaque panneau est RECOUPE : son titre doit nommer le programme et la taille
 * qu'on vient de cliquer (sinon le panneau n'a pas suivi le clic), et quand il
 * annonce « Save $X », prix barre - prix doit faire X. Un desaccord arrete tout
 * plutot que de publier le prix d'une autre taille.
 *
 * Les regles lues ne viennent que de la section CHALLENGE RULES : c'est ce que
 * porte le JSON du site (consistency 40 % des Zero = celle de l'evaluation).
 * La section PERFORMANCE RULES (compte finance : « Daily Pause », consistency
 * 35 % du Signature) n'est pas comparee — le JSON ne dit pas encore s'il doit
 * la montrer, c'est a Angelo de le decider.
 *
 * Depuis le 28/11/2026, la lecture est le CATALOGUE d'E8 (chemin `{ programs }` de
 * scripts/scrape-prop-firms.mjs, comme Traders Launch) : les programmes sont les
 * boutons du groupe « Account type » de la page, les tailles ses tuiles. Un
 * programme ou une taille qu'E8 ajoute apparait sur le site, ce qu'ils ne vendent
 * plus en disparait (Angelo, 21/10/2026 : « tant que y a sur leur site faut que ca
 * sois sur nôtre site aussi » ; 28/11/2026 : « un plan que la firme ajoute
 * n'apparaît pas tout seul sur le site. pourquoi?? »).
 */

export const E8_URL = 'https://e8futures.com';

/** Bouton du configurateur -> nom du programme dans public/data/prop-firms.json. */
export const E8_TABS = {
  'E8 Signature': 'E8 Signature Futures',
  'E8 Zero MAX': 'E8 Zero MAX Futures',
  'E8 Zero Starter': 'E8 Zero Starter Futures',
};

/**
 * Le nom publie d'un programme : celui d'E8_TABS, sinon le nom du bouton suivi de
 * « Futures », comme les trois programmes publies (e8futures.com ne vend que des
 * futures ; E8 vend aussi des perps, sous un autre id du site).
 */
export function e8ProgramName(tab) {
  return E8_TABS[tab] ?? (/\bFutures$/i.test(tab) ? tab : `${tab} Futures`);
}

/**
 * Le libelle de drawdown de CHALLENGE RULES -> le vocabulaire du comparateur.
 * « EOD Dynamic Drawdown » : les 12 plans publies, ecrits a la main, portent
 * « EOD Trailing » sous ce libelle (le bouton Signature dit « End of the day
 * drawdown »). Un libelle inconnu ne donne pas de ddType : jamais devine.
 */
const E8_DD = { 'EOD Dynamic Drawdown': 'EOD Trailing' };

const money = (s) => {
  const n = parseFloat(String(s).replace(/[$,\s]/g, ''));
  return Number.isFinite(n) ? n : null;
};

const isMoney = (l) => /^\$[\d,]+(\.\d+)?$/.test(l);

/**
 * Le texte d'une section (« CHALLENGE RULES », ...) jusqu'au prochain titre
 * de section, en lignes non vides. null si la section n'existe pas.
 */
function section(lines, title) {
  const at = lines.findIndex((l) => l.toUpperCase() === title);
  if (at < 0) return null;
  const end = lines.findIndex(
    (l, i) => i > at && /^(CHALLENGE RULES|PERFORMANCE RULES|REWARDS)$/i.test(l),
  );
  return lines.slice(at + 1, end < 0 ? undefined : end);
}

/** La valeur qui suit le premier libelle qui matche `re` dans `lines`. */
function valueAfter(lines, re) {
  const i = lines.findIndex((l) => re.test(l));
  return i < 0 || i + 1 >= lines.length ? undefined : lines[i + 1];
}

/**
 * Un panneau de detail (innerText) -> { tab, programName, size, price,
 * originalPrice, rules }. Leve une erreur si le panneau ne se lit pas : un prix
 * qu'on ne lit pas n'est jamais devine.
 *
 * rules.profitTarget / rules.maxDrawdown sont toujours presents (null si la
 * ligne manque : c'est l'appelant qui decide si c'est casse). rules.consistency
 * vaut le pourcentage de la section CHALLENGE RULES, ou null si elle n'en a pas.
 * rules.contracts n'existe que si une ligne « Max contracts » existe.
 *
 * Hors de `rules` (que lit le controle de derive) : ddLabel, le libelle de la
 * ligne de drawdown de CHALLENGE RULES, et contractsText, la valeur brute de
 * « Max contracts » quand la ligne existe.
 *
 * Un programme absent d'E8_TABS est un programme qu'E8 vient d'ajouter : il est
 * lu comme les autres (le titre du panneau doit toujours nommer le bouton clique,
 * plansFromPanels le verifie).
 */
export function parseE8Panel(text) {
  const lines = String(text)
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  const head = lines
    .map((l) => /^(.+?)\s*·\s*Account\s*·\s*\$(\d+)K$/i.exec(l))
    .find(Boolean);
  if (!head) throw new Error('panneau E8 sans titre « <programme> · Account · $<taille>K »');
  const tab = head[1].trim();
  const programName = e8ProgramName(tab);
  const size = parseInt(head[2], 10) * 1000;
  const tag = `${programName} $${size / 1000}K`;

  // Les prix sont les lignes « $n » juste avant « Save $X with code » ou
  // « GET STARTED » : prix barre puis prix remise, ou un seul prix sans remise.
  const stop = lines.findIndex((l) => /^Save \$[\d,]+/i.test(l) || /^GET STARTED$/i.test(l));
  if (stop < 0) throw new Error(`${tag} : ni « Save $X » ni « GET STARTED » dans le panneau`);
  const prices = [];
  for (let i = stop - 1; i >= 0 && isMoney(lines[i]); i--) prices.unshift(money(lines[i]));
  if (prices.length === 0 || prices.length > 2)
    throw new Error(`${tag} : ${prices.length} prix avant le bouton, 1 ou 2 attendus`);
  const price = Math.min(...prices);
  const originalPrice = Math.max(...prices);

  const save = /^Save \$([\d,]+)/i.exec(lines[stop]);
  if (save && originalPrice - price !== money(save[1]))
    throw new Error(
      `${tag} : ${originalPrice} - ${price} ne fait pas les $${money(save[1])} annonces`,
    );

  const challenge = section(lines, 'CHALLENGE RULES');
  if (!challenge) throw new Error(`${tag} : pas de section CHALLENGE RULES`);
  const pt = valueAfter(challenge, /^Profit Target$/i);
  const dd = valueAfter(challenge, /drawdown/i);
  const cons = valueAfter(challenge, /^Consistency rule$/i);
  const rules = {
    profitTarget: pt != null && isMoney(pt) ? money(pt) : null,
    maxDrawdown: dd != null && isMoney(dd) ? money(dd) : null,
    consistency: cons != null && /^\d+%$/.test(cons) ? cons : null,
  };
  if (cons != null && rules.consistency == null) rules.consistencyUnreadable = cons;
  const ct = valueAfter(challenge, /^Max contracts$/i);
  const hasContracts = challenge.some((l) => /^Max contracts$/i.test(l));
  if (hasContracts)
    rules.contracts = ct != null && /^\d+$/.test(ct) ? { minis: parseInt(ct, 10), micros: null } : undefined;

  const ddLabel = challenge.find((l) => /drawdown/i.test(l)) ?? null;
  const contractsText = hasContracts ? ct ?? null : null;
  // Le split affiche a cote du prix (« Payout » puis « 80% »), dans les reglages
  // et dans REWARDS. Les deux doivent dire le meme pourcentage : sinon on ne sait
  // pas quel split le prix couvre, et la cle n'est pas lue.
  const shown = [...String(text).matchAll(/Payout\s*\n+\s*(\d+)\s*%/g)].map((m) => Number(m[1]));
  const payoutSplit = shown.length > 0 && shown.every((n) => n === shown[0]) ? shown[0] : null;
  return { tab, programName, size, price, originalPrice, rules, ddLabel, contractsText, payoutSplit };
}

/**
 * Les plans lus -> le catalogue, dans la forme du dataset (chemin `{ programs }`
 * de scripts/scrape-prop-firms.mjs, scripts/lib/catalog-sync.mjs).
 *
 * Chaque plan porte ce que le panneau dit, et seulement ca : une regle que le
 * panneau ne donne pas, ou pas lisiblement, n'a pas de cle (le JSON garde alors
 * la valeur ecrite a la main d'un plan deja publie ; un plan nouveau n'en a pas).
 * Jamais de valeur inventee. Ce que CHALLENGE RULES ne porte jamais (daily loss)
 * reste donc a la main.
 *
 * Tous les programmes sont des evaluations payees une fois : chaque panneau dit
 * « One phase » et liste ses CHALLENGE RULES, et la FAQ de e8futures.com ecrit
 * « You pay a one-time challenge fee » (relu le 28/11/2026). Un programme sans
 * CHALLENGE RULES (un compte instantane) arrete deja la lecture dans parseE8Panel.
 *
 * `payoutByPlan` : ce que les pages d'aide disent pour le 1er payout
 * (e8PayoutRules), cle « nom du programme|taille ». Objet complet, ou la cle
 * n'est pas posee : un objet partiel effacerait, a la synchro, une valeur tenue
 * a la main (catalog-sync remplace l'objet entier). Absent : le JSON garde
 * payoutRules.
 *
 * @param {ReturnType<typeof parseE8Panel>[]} plans  dans l'ordre de la page
 * @param {Map<string, object> | null} [payoutByPlan]
 * @returns {Array<{name: string, type: 'eval', priceType: 'one-time', plans: object[]}>}
 */
export function e8Programs(plans, payoutByPlan = null) {
  const programs = [];
  for (const p of plans) {
    let program = programs.find((x) => x.name === p.programName);
    if (!program) {
      program = { name: p.programName, type: 'eval', priceType: 'one-time', plans: [] };
      programs.push(program);
    }
    if (program.plans.some((x) => x.size === p.size))
      throw new Error(`${p.programName} $${p.size / 1000}K : deux panneaux pour la meme taille`);
    const plan = { size: p.size, price: p.price, originalPrice: p.originalPrice };
    if (p.rules.profitTarget != null) plan.profitTarget = p.rules.profitTarget;
    if (p.rules.maxDrawdown != null) plan.maxDrawdown = p.rules.maxDrawdown;
    if (E8_DD[p.ddLabel]) plan.ddType = E8_DD[p.ddLabel];
    if (p.rules.consistency != null) plan.consistency = p.rules.consistency;
    // « Max contracts » : leurs mots, seulement s'ils disent l'unite (minis / micros).
    // Un nombre nu ne dit pas s'il compte des minis ou des micros : pas de cle.
    if (p.contractsText && /\b(minis?|micros?)\b/i.test(p.contractsText)) plan.contracts = p.contractsText;
    const payout = payoutByPlan?.get(`${p.programName}|${p.size}`);
    if (payout) plan.payoutRules = payout;
    program.plans.push(plan);
  }
  return programs;
}

/**
 * Ouvre la page, clique chaque programme puis chaque tuile de taille, et rend
 * le texte brut de chaque panneau : [{ tab, tile, text }].
 * `launch` : options passees a chromium.launch (ex. { channel: 'chrome' } en local).
 */
export async function fetchE8Panels(pw, launch = {}) {
  const browser = await pw.chromium.launch({ headless: true, ...launch });
  try {
    const page = await browser.newPage({
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0 Safari/537.36',
    });
    await page.setViewportSize({ width: 1280, height: 1000 });
    await page.goto(E8_URL, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page
      .getByText('ACCOUNT CONFIGURATOR', { exact: false })
      .first()
      .waitFor({ state: 'visible', timeout: 30000 });

    const panelText = () =>
      page.evaluate(() => {
        // Le plus petit bloc qui porte le titre du panneau, ses regles et son bouton.
        let best = null;
        for (const el of document.querySelectorAll('div, section')) {
          const t = el.textContent || '';
          if (!/·\s*Account\s*·/.test(t) || !/challenge rules/i.test(t) || !/get started/i.test(t)) continue;
          if (!best || t.length < best.textContent.length) best = el;
        }
        return best ? best.innerText : null;
      });

    // Un clic parti avant que la page ne reagisse est perdu (vu le 2026-10-21 :
    // la premiere tuile cliquee laissait le panneau sur $100K). On attend donc
    // que le titre du panneau annonce ce qu'on a clique, et on reclique une fois.
    const showing = (head) =>
      page
        .waitForFunction(
          (h) => {
            for (const el of document.querySelectorAll('div, section')) {
              if (el.children.length === 0 && (el.textContent || '').replace(/\s+/g, ' ').trim().startsWith(h))
                return true;
            }
            return document.body.innerText.includes(h);
          },
          head,
          { timeout: 5000 },
        )
        .then(() => true, () => false);
    const clickUntil = async (locator, head) => {
      for (let attempt = 0; attempt < 2; attempt++) {
        await locator.click({ timeout: 15000 });
        if (await showing(head)) return;
      }
    };

    // Les programmes sont les boutons du groupe « Account type » (role=radio), lus sur
    // la page et non tires d'une liste : un programme qu'E8 ajoute est clique comme
    // les autres. Le nom est la premiere ligne du bouton (« E8 Zero MAX », puis sa
    // description).
    const typeRadios = page.locator('[role=radiogroup][aria-label="Account type"] [role=radio]:visible');
    const tabs = await typeRadios.evaluateAll((els) =>
      els.map((e) => (e.innerText || '').split('\n').map((l) => l.trim()).filter(Boolean)[0] ?? ''),
    );
    if (tabs.length === 0 || tabs.some((t) => !t))
      throw new Error(`configurateur E8 : boutons « Account type » illisibles (${JSON.stringify(tabs)})`);
    if (new Set(tabs).size !== tabs.length) throw new Error(`configurateur E8 : deux programmes au meme nom (${tabs.join(', ')})`);

    const out = [];
    for (let t = 0; t < tabs.length; t++) {
      const tab = tabs[t];
      await clickUntil(typeRadios.nth(t), `${tab} · Account ·`);
      // Des tuiles « $25K » cachees existent aussi (vue mobile) : seulement les visibles.
      const tiles = page.locator('button:visible').filter({ hasText: /^\s*(\d+% OFF\s*)?\$\d+K/ });
      const n = await tiles.count();
      if (n === 0) throw new Error(`${tab} : aucune tuile de taille visible`);
      for (let i = 0; i < n; i++) {
        const tile = (await tiles.nth(i).innerText()).replace(/\s+/g, ' ').trim();
        const k = /\$(\d+)K/.exec(tile)?.[1];
        await clickUntil(tiles.nth(i), `${tab} · Account · $${k}K`);
        const text = await panelText();
        if (!text) throw new Error(`${tab} ${tile} : panneau de detail introuvable`);
        out.push({ tab, tile, text });
      }
    }
    return out;
  } finally {
    await browser.close();
  }
}

/**
 * Les panneaux bruts -> plans lus, en verifiant que chaque panneau dit bien le
 * programme et la taille de la tuile cliquee.
 */
export function plansFromPanels(panels) {
  const plans = [];
  for (const { tab, tile, text } of panels) {
    const plan = parseE8Panel(text);
    const tileSize = /\$(\d+)K/.exec(tile);
    if (plan.tab !== tab || !tileSize || parseInt(tileSize[1], 10) * 1000 !== plan.size)
      throw new Error(
        `clic sur ${tab} ${tile}, mais le panneau affiche ${plan.tab} $${plan.size / 1000}K`,
      );
    plans.push(plan);
  }
  if (plans.length === 0) throw new Error('aucun plan lu dans le configurateur E8');
  return plans;
}

/** Lecture complete : page -> plans. `launch` : voir fetchE8Panels. */
export async function fetchE8Plans(pw, launch = {}) {
  return plansFromPanels(await fetchE8Panels(pw, launch));
}

/**
 * Pages d'aide futures lues pour le 1er payout (28/11/2026). Le configurateur
 * ne donne que le split affiche, le drawdown finance et, pour Signature, la
 * consistency 35 % : pas le buffer, les caps, ni le minimum. Ces quatre pages
 * portent le reste. Une page illisible = e8PayoutRules leve, et la synchro ne
 * rend pas la cle (la valeur du JSON reste).
 */
export const E8_PAYOUT_PAGES = {
  signature: 'https://helpfutures.e8markets.com/en/articles/11755943-e8-signature',
  caps: 'https://helpfutures.e8markets.com/en/articles/11940573-payout-caps-and-buffers-for-e8-signature-explained',
  zero: 'https://helpfutures.e8markets.com/en/articles/15935817-e8-zero-starter-and-max',
  payouts: 'https://helpfutures.e8markets.com/en/articles/15272556-everything-about-payouts-when-how-how-fast',
};

function decodeEntities(s) {
  return s
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;|&#x27;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)));
}

/**
 * HTML d'un article Intercom -> texte, tableaux en lignes « a | b | c ».
 * C'est le texte sauve en fixture et celui que le parseur lit.
 */
export function e8HelpText(html) {
  const article = String(html).match(/<article[\s\S]*?<\/article>/i);
  const chunk = article ? article[0] : String(html);
  const withTables = chunk.replace(/<table[\s\S]*?<\/table>/gi, (table) => {
    const rows = [...table.matchAll(/<tr[\s\S]*?<\/tr>/gi)].map((m) => {
      const cells = [...m[0].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) =>
        decodeEntities(c[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim(),
      );
      return cells.join(' | ');
    });
    return `\n${rows.join('\n')}\n`;
  });
  return decodeEntities(
    withTables
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|h1|h2|h3|h4|li|tr|section|blockquote)>/gi, '\n')
      .replace(/<li[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/[ \t]+\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** « $1,500 », « $600 », « $7.000 » (le point des milliers, tel que l'article Zero l'ecrit). */
function dollars(s) {
  const raw = String(s).trim().replace(/[$\s]/g, '');
  if (/^\d{1,3}(\.\d{3})+$/.test(raw)) return Number(raw.replace(/\./g, ''));
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(raw)) return Number(raw.replace(/,/g, ''));
  if (/^\d+(\.\d+)?$/.test(raw)) return Number(raw);
  return null;
}

function need(text, phrase, label) {
  if (!String(text).includes(phrase)) throw new Error(`E8 payout : phrase absente (${label})`);
}

function pipeRows(text) {
  return String(text)
    .split('\n')
    .filter((l) => l.includes('|'))
    .map((l) => l.split('|').map((s) => s.trim()));
}

/**
 * Le 1er payout de Signature, taille par taille, sans le split (il vient du
 * prix affiche). Leve si une phrase ou un tableau ne se lit pas : rien n'est
 * devine.
 *
 * Citations (28/11/2026) :
 * - buffer et cap du 1er retrait : article « Payout caps and buffers »,
 *   tableau « Balance requirement for first and second payout requests »
 *   (colonne Buffer) et ligne « 1. Payout ».
 * - consistency 35, minimum, jours profitables qui ne comptent pas pour le
 *   1er retrait : article « E8 Signature », Criteria for the payout.
 * - pas de regle de jours d'attente a part : article « Everything about payouts »,
 *   « This is not a separate waiting rule ».
 */
function signaturePayout(signature, caps, payouts) {
  need(signature, 'eligible to receive 80% of their trading performance', 'split Signature 80 %');
  need(signature, '35% Best Day rule', 'consistency 35 %');
  need(signature, 'Minimum payout is $100', 'minimum Signature');
  need(signature, 'you need to request at least $125', 'retrait brut Signature');
  need(signature, 'does not apply for first payout', 'jours profitables hors 1er retrait');
  need(
    payouts,
    'This is not a separate waiting rule - it is simply how the Best Day Rule works in practice',
    'pas de delai separe',
  );
  need(payouts, 'E8 Signature', 'l article payouts parle de Signature');

  const rows = pipeRows(caps);
  const sizes = rows.find((r) => r[0] === 'Account size' && r.includes('$25,000') && r.includes('$150,000'));
  const first = rows.find((r) => /^1\.\s*Payout$/i.test(r[0]));
  if (!sizes || !first || sizes.length !== first.length || sizes.length < 5)
    throw new Error('E8 payout : tableau des caps Signature illisible');
  const bufferHeader = rows.findIndex((r) => r[0] === 'Account size' && r[1] === 'Buffer');
  if (bufferHeader < 0) throw new Error('E8 payout : tableau du buffer Signature illisible');
  const buffer = new Map();
  for (let i = bufferHeader + 1; i < rows.length; i++) {
    if (rows[i][0] === 'Account size') break;
    const size = dollars(rows[i][0]);
    const amount = dollars(rows[i][1]);
    if (size == null || amount == null) throw new Error(`E8 payout : buffer Signature illisible (${rows[i].join(' | ')})`);
    buffer.set(size, amount);
  }

  const out = new Map();
  for (let i = 1; i < sizes.length; i++) {
    const size = dollars(sizes[i]);
    const cap = dollars(first[i]);
    if (size == null || cap == null || !buffer.has(size))
      throw new Error('E8 payout : taille Signature sans buffer et sans cap');
    out.set(size, {
      offered: [80],
      rules: {
        buffer: buffer.get(size),
        minPayout: 125,
        maxPayout: cap,
        // « This is not a separate waiting rule » : pas de minDays. null = la firme dit
        // que cette regle n'existe pas. Les 3 jours sont le calcul du best day, pas un delai.
        minDays: null,
        // « does not apply for first payout » : pas de jours profitables pour le 1er retrait.
        winningDays: null,
        consistency: 35,
      },
    });
  }
  return out;
}

/** Les lignes « $25,000 - $600 » (ou « = », ou « $7.000 ») sous un titre. */
function capBlock(text, title) {
  const at = text.indexOf(title);
  if (at < 0) throw new Error(`E8 payout : section « ${title} » absente`);
  const out = new Map();
  const lines = text.slice(at).split('\n');
  for (const line of lines.slice(1)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (/^E8 Zero|^Maximum amount|^Please note|^News trading/i.test(trimmed)) break;
    const m = trimmed.match(/^\$[\d,.]+(?:\s*[-–=]\s*|\s+)\$[\d,.]+$/);
    if (!m) continue;
    const parts = trimmed.split(/\s*[-–=]\s*/);
    if (parts.length !== 2) continue;
    const size = dollars(parts[0]);
    const cap = dollars(parts[1]);
    if (size == null || cap == null) throw new Error(`E8 payout : cap Zero illisible (${trimmed})`);
    out.set(size, cap);
  }
  if (out.size === 0) throw new Error(`E8 payout : aucun cap sous « ${title} »`);
  return out;
}

/**
 * Le 1er payout d'E8 Zero Starter et d'E8 Zero Max. Memes regles, caps differents
 * (l'article le dit). Sans le split : la page offre 80 % et 100 %, le prix
 * affiche tranche.
 *
 * Citations (28/11/2026), article « E8 Zero (Starter and Max) » :
 * « No consistency rules », « No minimum trading days », « No minimum profitable
 * days », « no minimum profit requirements », « Minimum Payout: $100 »,
 * « 80% or 100% », caps par taille. Le brut de $125 : article « Everything about
 * payouts », « with every product type » et « you need to request at least $125 ».
 */
function zeroPayout(zero, payouts) {
  need(zero, 'No consistency rules', 'consistency Zero');
  need(zero, 'No minimum trading days', 'jours Zero');
  need(zero, 'No minimum profitable days', 'jours profitables Zero');
  need(zero, 'no minimum profit requirements', 'pas de profit minimum');
  need(zero, 'Minimum Payout: $100', 'minimum Zero');
  need(zero, '80% or 100%', 'splits Zero');
  need(zero, 'You can request it every day!', 'retrait chaque jour');
  need(payouts, 'minimum payout that you can request with every product type is $100', 'minimum tous produits');
  need(payouts, 'with 80% payout, you need to request at least $125', 'retrait brut 80 %');
  need(payouts, 'E8 Zero', 'l article payouts parle de Zero');

  const pack = (caps) => {
    const out = new Map();
    for (const [size, cap] of caps) {
      out.set(size, {
        offered: [80, 100],
        rules: {
          // « no minimum profit requirements in the performance stage »
          profitBeforePayout: null,
          minPayout: 125,
          maxPayout: cap,
          minDays: 0,
          winningDays: null,
          consistency: null,
        },
      });
    }
    return out;
  };
  return {
    starter: pack(capBlock(zero, 'E8 Zero Starter:')),
    max: pack(capBlock(zero, 'E8 Zero Max:')),
  };
}

/**
 * Pages d'aide (texte deja extrait, ou HTML : un « <article » bascule) +
 * panneaux du configurateur -> Map « programme|taille » -> regles completes,
 * split compris. Une taille que les pages ne chiffrent pas n'est pas dans la
 * map : le lecteur ne pose pas la cle.
 *
 * @param {{signature: string, caps: string, zero: string, payouts: string}} pages
 * @param {Array<{programName: string, size: number, payoutSplit: number | null}>} plans
 * @returns {Map<string, object>}
 */
export function e8PayoutRules(pages, plans) {
  const asText = (v) => (String(v).includes('<article') ? e8HelpText(v) : String(v));
  const signature = signaturePayout(asText(pages.signature), asText(pages.caps), asText(pages.payouts));
  const zero = zeroPayout(asText(pages.zero), asText(pages.payouts));
  const out = new Map();
  for (const plan of plans) {
    const row =
      plan.programName === 'E8 Signature Futures'
        ? signature.get(plan.size)
        : plan.programName === 'E8 Zero Starter Futures'
          ? zero.starter.get(plan.size)
          : plan.programName === 'E8 Zero MAX Futures'
            ? zero.max.get(plan.size)
            : null;
    // Split du prix affiche. S'il n'est pas dans ceux que l'article offre, on ne
    // rend pas l'objet : un split devine effacerait celui tenu a la main.
    if (!row || plan.payoutSplit == null || !row.offered.includes(plan.payoutSplit)) continue;
    out.set(`${plan.programName}|${plan.size}`, { ...row.rules, split: plan.payoutSplit });
  }
  return out;
}

/** Les quatre articles, en texte. Leve si une page ne repond pas. */
export async function fetchE8PayoutPages(fetchText) {
  const pages = {};
  for (const [key, url] of Object.entries(E8_PAYOUT_PAGES)) {
    const html = await fetchText(url);
    const text = e8HelpText(html);
    if (!text || text.length < 200) throw new Error(`page vide (${url})`);
    pages[key] = text;
  }
  return pages;
}
