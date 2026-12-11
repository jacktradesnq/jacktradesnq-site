import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  TL_PERPS_LEVERAGE,
  TL_PERPS_RULES,
  TL_PERPS_SOURCE,
  pageLines,
  readTradersLaunchPerps,
  signupLinks,
  tradersLaunchPerpsCatalogue,
  tradersLaunchPerpsFromSnapshot,
} from './lib/firms/perps-traderslaunch.mjs';
import { READERS } from './scrape-perps.mjs';

// Lu sur https://traderslaunch.com/crypto et /crypto/rules le 11/12/2026 (« Last reviewed December 8, 2026 ») par
// readTradersLaunchPerps : les lignes de texte de chaque page et les liens « Get Funded ». Copie figée : ce test ne
// lit pas public/data/perps-firms.json.
const SNAP = JSON.parse(fs.readFileSync(new URL('./lib/firms/fixtures/perps-traderslaunch-2026-12-11.json', import.meta.url), 'utf8'));
const clone = () => structuredClone(SNAP);
// Remplace UNE ligne exacte de la page demandée (la fixture doit la porter une seule fois, ou `all`).
const edit = (page, from, to, { all = false } = {}) => {
  const snap = clone();
  const ls = snap[page].lines;
  const hits = ls.map((l, i) => (l === from ? i : -1)).filter((i) => i !== -1);
  assert.ok(hits.length >= 1 && (all || hits.length === 1), `« ${from} » : ${hits.length} fois dans ${page}`);
  for (const i of hits) ls[i] = to;
  return snap;
};

test('les 3 comptes du 11/12/2026 : prix, objectif, drawdown, levier, symboles', () => {
  const { cards, symbols } = tradersLaunchPerpsCatalogue(SNAP);
  assert.deepEqual(
    cards.map((c) => [c.size, c.price, c.target, c.drawdown, c.split, c.ddType, c.minDays, c.buffer, c.leverage]),
    [
      [5000, 20, 200, 200, 80, 'EOD Trailing', 4, 200, 5],
      [10000, 69, 500, 500, 80, 'EOD Trailing', 4, 500, 5],
      [20000, 199, 1500, 1500, 80, 'EOD Trailing', 4, 1500, 5],
    ],
  );
  assert.deepEqual(symbols, ['BTC', 'ETH', 'SOL', 'XRP']);
  assert.equal(TL_PERPS_LEVERAGE, 5);
});

test('un programme par couple objectif / drawdown en %, le drawdown en dollars en ligne ; sans taux donné, aucune remise', () => {
  const r = tradersLaunchPerpsFromSnapshot(SNAP);
  assert.deepEqual(
    r.programs.map((p) => [p.name, p.profitTarget, p.maxDrawdown, p.split, p.ddType, p.dailyLoss, p.plans.map((x) => [x.size, x.price, x.promoPrice, x.lines[0].value])]),
    [
      ['Crypto · 4% Max', '4%', '4%', '80%', 'EOD Trailing', 'None', [[5000, 20, null, '$200']]],
      ['Crypto · 5% Max', '5%', '5%', '80%', 'EOD Trailing', 'None', [[10000, 69, null, '$500']]],
      ['Crypto · 7.5% Max', '7.5%', '7.5%', '80%', 'EOD Trailing', 'None', [[20000, 199, null, '$1,500']]],
    ],
  );
  // Leur page n'affiche aucune remise et aucun taux n'est donné : promo null, promoPrice null.
  assert.equal(r.promo, null);
  assert.deepEqual(r.pairs, { count: 4, title: 'BTC · ETH · SOL · XRP' });
  for (const p of r.programs) assert.equal(p.steps, '1 step');
});

test('le taux de l entrée précédente (20 %, comme les futures) donne promo et prix JTNQ au centime', () => {
  const PROMO = { code: 'JTNQ', discountPct: 20, endsAt: null, lastChecked: '2026-12-10' };
  const r = tradersLaunchPerpsFromSnapshot(SNAP, { checkedOn: '2026-12-11', promo: PROMO });
  assert.deepEqual(r.promo, { code: 'JTNQ', discountPct: 20, endsAt: null, lastChecked: '2026-12-11' });
  assert.deepEqual(
    r.programs.flatMap((p) => p.plans.map((x) => [x.size, x.price, x.promoPrice])),
    [[5000, 20, 16], [10000, 69, 55.2], [20000, 199, 159.2]],
  );
  // Les prix catalogue ne bougent pas.
  assert.deepEqual(r.programs.flatMap((p) => p.plans.map((x) => x.price)), [20, 69, 199]);
});

test('la note d un compte ne reprend que les mots de sa carte', () => {
  const note = tradersLaunchPerpsFromSnapshot(SNAP).programs[0].plans[0].note;
  assert.equal(
    note,
    'Evaluation: best day under 25% of profit, 4 trading days minimum, 60 days to pass. The drawdown is end of day, locks at the starting balance and resets daily at 4:00pm EST. Funded: payouts any day after the $200 buffer, at least 1 trade a week.',
  );
});

test('le lecteur est branché sur la synchro : traders-launch-perps lit et applique', () => {
  const reader = READERS['traders-launch-perps'];
  assert.equal(typeof reader.read, 'function');
  const promo = { code: 'JTNQ', discountPct: 20, endsAt: null, lastChecked: '2026-12-10' };
  assert.deepEqual(reader.apply(SNAP, { id: 'traders-launch-perps', promo }, '2026-12-11'), tradersLaunchPerpsFromSnapshot(SNAP, { checkedOn: '2026-12-11', promo }));
  assert.equal(reader.apply(SNAP, { id: 'traders-launch-perps', promo: null }, '2026-12-11').promo, null);
});

test('une page qui ne dit plus la même chose arrête la firme plutôt que de publier un prix mal attribué', () => {
  // Le prix de la carte 10K n'est plus celui de la page des règles.
  const price = clone();
  const rules = price.rules.lines;
  const i = rules.findIndex((l, k) => /^One-Time Fee \$69$/.test(l) || (l === 'One-Time Fee' && rules[k + 1] === '$69'));
  assert.ok(i !== -1);
  if (rules[i] === 'One-Time Fee') rules[i + 1] = '$79';
  else rules[i] = 'One-Time Fee $79';
  assert.throws(() => tradersLaunchPerpsFromSnapshot(price), /One-Time Fee.*79.*69|69.*79/);

  // Un lien « Get Funded » pour une taille que les cartes n'ont pas.
  const link = clone();
  link.crypto.links = link.crypto.links.map((h) => h.replace('size=20000', 'size=50000'));
  assert.throws(() => tradersLaunchPerpsFromSnapshot(link), /liens « Get Funded »/);

  // Un vocabulaire de drawdown inconnu.
  const dd = clone();
  const at = dd.crypto.lines.findIndex((l) => /^Max Drawdown \$200 EOD/.test(l));
  assert.ok(at !== -1);
  dd.crypto.lines[at] = 'Max Drawdown $200 EOD Trails with profit';
  assert.throws(() => tradersLaunchPerpsFromSnapshot(dd), /Trails with profit.*vocabulaire inconnu/);

  // Une règle écrite en phrase qui change.
  assert.throws(() => tradersLaunchPerpsFromSnapshot(edit('rules', 'No 25%/consistency rule once funded', 'Consistency rule 20% once funded')), /une règle a changé/);
  assert.throws(
    () => tradersLaunchPerpsFromSnapshot(edit('rules', 'One payout request every 24 hours per trader, across all accounts', 'One payout request every 7 days')),
    /une règle a changé/,
  );
});

test('une carte qui affiche une daily loss arrête la firme : jamais « None » devant une vraie limite', () => {
  const snap = clone();
  const at = snap.crypto.lines.findIndex((l) => l === 'Consistency Rule None');
  assert.ok(at !== -1);
  snap.crypto.lines.splice(at, 0, 'Daily Loss Limit $100');
  assert.throws(() => tradersLaunchPerpsFromSnapshot(snap), /daily loss.*Daily Loss Limit \$100/);
});

test('un levier qui n est plus 5x arrête la firme : perps.ts l affiche en dur', () => {
  const snap = clone();
  snap.crypto.lines = snap.crypto.lines.map((l) => l.replace(/^5x leverage on/, '10x leverage on'));
  assert.throws(() => tradersLaunchPerpsFromSnapshot(snap), /levier 10x.*perps\.ts/);
});

test('la page ou la section Pricing illisible arrête la firme', () => {
  assert.throws(() => tradersLaunchPerpsFromSnapshot({ ...clone(), crypto: { lines: [], links: [] } }), /aucune ligne/);
  const noPricing = clone();
  noPricing.crypto.lines = noPricing.crypto.lines.filter((l) => !/^Pay a one-time fee/.test(l));
  assert.throws(() => tradersLaunchPerpsFromSnapshot(noPricing), /Pricing.*introuvable/);
});

test('pageLines et signupLinks : une ligne par bloc, les balises en ligne restent sur la ligne, scripts retirés', () => {
  const html = [
    '<script>var x = "Profit Target";</script><style>.a{}</style>',
    '<div><span>Profit Target</span> <span>$200</span></div>',
    '<h3>Crypto <span>5K</span></h3><p>80 % Profit Split</p>',
    '<a href="https://app.traderslaunch.com/auth/purchasing-signup?type=crypto&amp;size=5000">Get Funded</a>',
    '<a href="https://app.traderslaunch.com/auth/purchasing-signup?type=crypto&amp;size=5000">Get Funded</a>',
  ].join('');
  assert.deepEqual(pageLines(html), ['Profit Target $200', 'Crypto 5K', '80 % Profit Split', 'Get Funded Get Funded']);
  assert.deepEqual(signupLinks(html), ['https://app.traderslaunch.com/auth/purchasing-signup?type=crypto&size=5000']);
});

test('readTradersLaunchPerps lit les deux pages et rend l instantané', async () => {
  const asked = [];
  const pages = {
    [TL_PERPS_SOURCE]: '<div>Crypto 5K</div><a href="https://app.traderslaunch.com/auth/purchasing-signup?type=crypto&amp;size=5000">Get Funded</a>',
    [TL_PERPS_RULES]: '<div>Crypto Rules</div>',
  };
  const snap = await readTradersLaunchPerps({
    fetchText: async (url) => {
      asked.push(url);
      return pages[url];
    },
    now: () => new Date('2026-12-11T20:00:00Z'),
  });
  assert.deepEqual(asked, [TL_PERPS_SOURCE, TL_PERPS_RULES]);
  assert.equal(snap.fetchedAt, '2026-12-11T20:00:00.000Z');
  assert.deepEqual(snap.crypto.lines, ['Crypto 5K', 'Get Funded']);
  assert.deepEqual(snap.crypto.links, ['https://app.traderslaunch.com/auth/purchasing-signup?type=crypto&size=5000']);
  assert.deepEqual(snap.rules.lines, ['Crypto Rules']);
});
