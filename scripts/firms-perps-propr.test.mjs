import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import {
  proprPerpsFromSnapshot,
  readProprPerps,
  jsLiteral,
  chunkUrls,
  PROPR_RULES,
  PROPR_MAX,
  PROPR_HOME,
  PROPR_FLAGS,
  PROPR_UNIVERSE,
  PROPR_UNIVERSE_CONFIG,
  HYPERLIQUID_INFO,
} from './lib/firms/perps-propr.mjs';

// Lu sur www.propr.xyz (/rules, /max, la grille de l'accueil, son bandeau et /universe avec les marchés
// Hyperliquid qu'elle compte) le 02/12/2026 par
// `node scripts/scrape-perps.mjs --only=propr --dry --dump=<dossier>`. Copie figée : ce test ne lit
// jamais public/data/perps-firms.json.
const SNAP = JSON.parse(fs.readFileSync(new URL('./lib/firms/fixtures/perps-propr-2026-12-02.json', import.meta.url), 'utf8'));
const DAY = '2026-12-02';
const run = (snap = SNAP, opts = {}) => proprPerpsFromSnapshot(snap, { checkedOn: DAY, ...opts });
const withRules = (fn) => ({ ...SNAP, rules: { ...SNAP.rules, html: fn(SNAP.rules.html) } });
const withMax = (fn) => ({ ...SNAP, max: { ...SNAP.max, html: fn(SNAP.max.html) } });
const withPricing = (fn) => ({ ...SNAP, pricing: { ...SNAP.pricing, text: fn(SNAP.pricing.text) } });
const withBanner = (payload, rest = {}) => ({ ...SNAP, banner: { ...SNAP.banner, enabled: true, ...rest, payload } });
const withUniverse = (patch) => ({ ...SNAP, universe: { ...SNAP.universe, ...patch } });
const MAX_PAIRS = { count: 4, title: 'All four come with every Max: S&P 500 · Nasdaq · Gold · Oil' };
const table = (r) => r.programs.map((p) => [p.name, p.plans.map((x) => [x.size, x.price, x.promoPrice])]);

test('les 5 comptes du 02/12/2026, dans l\'ordre de leur grille, avec leurs règles', () => {
  const { programs } = run();
  const R = { split: '80%', note: '' };
  assert.deepEqual(
    programs.map(({ plans, ...rules }) => rules),
    [
      { name: 'Max', steps: '1 step', ...R, profitTarget: '10%', maxDrawdown: '5%', ddType: 'Static', dailyLoss: '3%', pairs: MAX_PAIRS },
      { name: 'Turbo', steps: '1 step', ...R, profitTarget: '9%', maxDrawdown: '3%', ddType: 'Static', dailyLoss: '3%' },
      { name: 'Classic', steps: '1 step', ...R, profitTarget: '10%', maxDrawdown: '6%', ddType: 'Static', dailyLoss: '3%' },
      { name: 'Pro', steps: '1 step', ...R, profitTarget: '12%', maxDrawdown: '5%', ddType: 'Static', dailyLoss: '3%' },
      // Le 2-Step garde ses étapes dans le nom (pas deux « Classic ») et sa clé de règles dans perps.ts.
      { name: 'Classic 2-Step', rulesKey: 'Classic 2-Step', steps: '2 steps', ...R, profitTarget: '5% → 10%', maxDrawdown: '8%', ddType: 'Trailing', dailyLoss: '5%' },
    ],
  );
  // Ordre des clés = celui de public/data/perps-firms.json.
  assert.deepEqual(Object.keys(programs[1]), ['name', 'steps', 'split', 'profitTarget', 'maxDrawdown', 'ddType', 'dailyLoss', 'note', 'plans']);
  assert.deepEqual(Object.keys(programs[0]), ['name', 'steps', 'split', 'profitTarget', 'maxDrawdown', 'ddType', 'dailyLoss', 'pairs', 'note', 'plans']);
  assert.deepEqual(Object.keys(programs[1].plans[0]), ['size', 'price', 'promoPrice']);
});

test('prix catalogue du règlement (« Account Sizes & Challenge Fees ») ; Max 5K à 50K seulement, à -30 % avec JTNQ', () => {
  assert.deepEqual(table(run()), [
    ['Max', [[5000, 49, 34.3], [10000, 95, 66.5], [25000, 249, 174.3], [50000, 495, 346.5]]],
    ['Turbo', [[5000, 25, null], [10000, 50, null], [25000, 125, null], [50000, 245, null], [100000, 450, null], [200000, 899, null]]],
    ['Classic', [[5000, 60, null], [10000, 110, null], [25000, 275, null], [50000, 495, null], [100000, 999, null], [200000, 1998, null]]],
    ['Pro', [[5000, 45, null], [10000, 85, null], [25000, 185, null], [50000, 355, null], [100000, 699, null], [200000, 1399, null]]],
    ['Classic 2-Step', [[5000, 50, null], [10000, 100, null], [25000, 250, null], [50000, 450, null], [100000, 749, null], [200000, 1499, null]]],
  ]);
});

test('la remise affichée sur /max (« 30% off your first Max ») va au code JTNQ, 1er achat ; leur code public n\'est jamais rendu', () => {
  const r = run();
  assert.deepEqual(r.promo, { code: 'JTNQ', discountPct: 30, endsAt: null, firstPurchase: true, lastChecked: DAY });
  assert.ok(SNAP.max.html.includes('Copy code MAX30'));
  assert.ok(!JSON.stringify(r).includes('MAX30'));
});

test('plus d\'offre sur /max : prix catalogue partout, aucune promo inventée', () => {
  const snap = withMax((h) =>
    h
      .replace(/<button[^>]*aria-label="Copy code[\s\S]*?<\/button>\s*<p>[\s\S]*?<\/p>/g, '')
      .replace('<s>$249</s><p>$174.30</p>', '<p>$249</p>')
      .replaceAll('From $34.30', 'From $49'),
  );
  const r = run(snap);
  assert.equal(r.promo, null);
  assert.ok(r.programs.every((p) => p.plans.every((x) => x.promoPrice === null)));
});

test('la note d\'un compte dans le JSON précédent est gardée', () => {
  const r = run(SNAP, { previous: { programs: [{ name: 'Turbo', note: 'x' }] } });
  assert.equal(r.programs.find((p) => p.name === 'Turbo').note, 'x');
  assert.equal(r.programs.find((p) => p.name === 'Classic').note, '');
});

test('le bandeau de Noël (« 10% of our December revenue », sans code) ne donne aucune remise', () => {
  assert.equal(SNAP.banner.payload.campaignId, 'christmas-2026');
  assert.doesNotThrow(() => run());
});

test('un bandeau avec code ou « % off » : firme illisible (on ne sait pas à quels comptes il s\'applique)', () => {
  const p = { enabled: true, campaignId: 'bf', code: 'X', startsAt: '2026-11-01T00:00:00Z', endsAt: '2026-12-31T00:00:00Z', banner: { message: { en: 'Black Friday' } } };
  assert.throws(() => run(withBanner(p)), /Propr illisible : bandeau promo « bf » avec une remise/);
  const { code: _c, ...noCode } = p;
  assert.throws(() => run(withBanner({ ...noCode, banner: { message: { en: '20% off every challenge' } } })), /avec une remise/);
  // Hors de ses dates, ou éteint : il n'est pas affiché, rien à lire.
  assert.doesNotThrow(() => run(withBanner({ ...p, endsAt: '2026-12-01T00:00:00Z' })));
  assert.doesNotThrow(() => run(withBanner(p, { enabled: false })));
});

test('bandeau illisible (PostHog en panne) : firme illisible', () => {
  assert.throws(() => run({ ...SNAP, banner: { url: PROPR_FLAGS, error: 'HTTP 500' } }), /Propr illisible : bandeau promo .* HTTP 500/);
});

test('le règlement et la grille de l\'accueil se contredisent : firme illisible', () => {
  assert.throws(() => run(withRules((h) => h.replace('<td>$275</td>', '<td>$279</td>'))), /Propr illisible : Classic 1-Step : prix de l'accueil/);
  assert.throws(() => run(withRules((h) => h.replace('<td>$450 (9%)</td>', '<td>$500 (10%)</td>'))), /Turbo 1-Step 5000 : règles du règlement/);
});

test('un compte annoncé mais absent : firme illisible', () => {
  // Le règlement annonce 5 types, 4 tableaux lus.
  assert.throws(() => run(withRules((h) => h.replace('four challenge types', 'five challenge types'))), /annonce five types de challenge, 4 tableaux lus/);
  // Une colonne de l'accueil (Turbo) que le règlement ne connaît plus.
  const noTurbo = withRules((h) => h.replace(/<h3>Turbo 1-Step<\/h3>[\s\S]*?<\/table>/, '').replace('four challenge types', 'three challenge types'));
  assert.throws(() => run(noTurbo), /colonne 1-step-turbo sur l'accueil, absente du règlement/);
});

test('prix aberrant ou remise dans la grille de l\'accueil : firme illisible', () => {
  assert.throws(() => run(withPricing((t) => t.replace('oneStepTurbo:25,', 'oneStepTurbo:1,'))), /colonne 1-step-turbo 5K : prix aberrant/);
  assert.throws(() => run(withPricing((t) => t.replace('priceKey:"oneStepPro"', 'priceKey:"oneStepPro",discountPercent:20'))), /parle d'une remise/);
});

test('/max contredit la grille (règles, tailles, prix barré) : firme illisible', () => {
  assert.throws(() => run(withMax((h) => h.replace('Every Max has a 3% daily loss limit', 'Every Max has a 4% daily loss limit'))), /Max : règles de/);
  assert.throws(() => run(withMax((h) => h.replace('<s>$249</s><p>$174.30</p>', '<s>$249</s><p>$199.20</p>'))), /pas l'offre lue/);
  assert.throws(() => run(withMax((h) => h.replace('>$50K</button>', '>$100K</button>'))), /Max : tailles de/);
});

test('marchés de la firme : le compte de /universe (« 141 assets available to trade on Propr »), par catégorie au survol', () => {
  assert.deepEqual(run().pairs, { count: 141, title: '141 assets available to trade on Propr: Crypto 81 · Stocks 53 · Indices 2 · Commodities 5' });
});

test('/universe compte comme son script : un actif retiré de la liste ou sans open interest ne compte plus', () => {
  const assets = SNAP.universe.config.assets.map((a) => (a.asset === 'xyz:GOLD' ? { ...a, status: 'blacklisted' } : a));
  assert.deepEqual(run(withUniverse({ config: { ...SNAP.universe.config, assets } })).pairs, {
    count: 140,
    title: '140 assets available to trade on Propr: Crypto 81 · Stocks 53 · Indices 2 · Commodities 4',
  });
  const main = SNAP.universe.hyperliquid.main.map((r) => (r[0] === 'BTC' ? [r[0], r[1], '0.0'] : r));
  assert.equal(run(withUniverse({ hyperliquid: { ...SNAP.universe.hyperliquid, main } })).pairs.count, 140);
});

test('/universe ne donne plus de nombre lisible : firme illisible', () => {
  assert.throws(() => run(withUniverse({ error: 'HTTP 500 sur x' })), /Propr illisible : https:\/\/www\.propr\.xyz\/universe illisible : HTTP 500/);
  assert.throws(() => run(withUniverse({ config: { ...SNAP.universe.config, assets: [] } })), /api\/universe\/config vide/);
  assert.throws(() => run(withUniverse({ hyperliquid: { url: HYPERLIQUID_INFO, main: SNAP.universe.hyperliquid.main } })), /dex « xyz » absents/);
  const { assetsAvailable: _a, ...noSentence } = SNAP.universe.messages;
  assert.throws(() => run(withUniverse({ messages: noSentence })), /phrase « \{count\} assets available/);
  const code = (fn) => withUniverse({ code: { ...SNAP.universe.code, text: fn(SNAP.universe.code.text) } });
  assert.throws(() => run(code((t) => t.replace('?"fx":"crypto"', '?"fx":"coin"'))), /rangement des actifs par catégorie illisible/);
  assert.throws(() => run(code((t) => t.replace('dex:"xyz"', 'dex:"para"'))), /d'autres marchés Hyperliquid/);
  assert.throws(() => run(code((t) => t.replace('"/api/universe/config"', '"/api/assets"'))), /script qui compte les actifs introuvable/);
});

test('marchés de Max : ceux de /max (« All four come with every Max »), et rien de plus sur les autres comptes', () => {
  const { programs } = run();
  assert.deepEqual(programs.find((p) => p.name === 'Max').pairs, MAX_PAIRS);
  assert.ok(programs.filter((p) => p.name !== 'Max').every((p) => !('pairs' in p)));
});

test('/max ne donne plus de nombre de marchés lisible, ou un autre que sa liste : firme illisible', () => {
  assert.throws(() => run(withMax((h) => h.replace('All four come with every Max.', 'Every market comes with every Max.'))), /plus de nombre de marchés lisible/);
  assert.throws(() => run(withMax((h) => h.replace('All four come with every Max.', 'All five come with every Max.'))), /« All five come with every Max » mais 4 marchés listés/);
  assert.throws(() => run(withMax((h) => h.replace(/MARKETS<\/h3>/, 'INSTRUMENTS</h3>'))), /section « MARKETS » \(marchés de Max\) introuvable/);
});

test('jsLiteral : le sous-ensemble du script minifié (sans eval)', () => {
  const src = 'x={a:1,"b":[.5,5e3,!0,!1,"s"],c:h(5e3),d:u.tI.targetPercent,e:void 0,f:null};';
  assert.deepEqual(jsLiteral(src, 2).value, {
    a: 1,
    b: [0.5, 5000, true, false, 's'],
    c: { '@call': 'h', args: [5000] },
    d: { '@ref': 'u.tI.targetPercent' },
    e: null,
    f: null,
  });
  assert.throws(() => jsLiteral('{a:()=>1}', 0), /Propr illisible : script de la page/);
});

test('chunkUrls : les scripts nommés dans le flux RSC (sans « /_next/ »), celui de la page d\'abord', () => {
  const html = '<script src="/_next/static/chunks/webpack-1.js"></script>…"static/chunks/92817-ff.js","static/chunks/app/page-87.js"';
  assert.deepEqual(chunkUrls(html), [
    'https://www.propr.xyz/_next/static/chunks/app/page-87.js',
    'https://www.propr.xyz/_next/static/chunks/92817-ff.js',
    'https://www.propr.xyz/_next/static/chunks/webpack-1.js',
  ]);
});

test('readProprPerps rejoue le relevé depuis la fixture (sans réseau) et rend la même lecture', async () => {
  const pages = {
    [PROPR_HOME]: '<html>"static/chunks/app/page-1.js","static/chunks/92817-2.js"</html>',
    [PROPR_RULES]: SNAP.rules.html,
    [PROPR_MAX]: SNAP.max.html,
    'https://www.propr.xyz/_next/static/chunks/app/page-1.js': `(self.webpackChunk_N_E=[]).push([[1],{${SNAP.pricing.text}}]);`,
    'https://www.propr.xyz/_next/static/chunks/92817-2.js': `(self.webpackChunk_N_E=[]).push([[2],{${SNAP.maxModule.text},36296:(e,t,n)=>{let r="phc_${'a'.repeat(24)}",s="promo-banner_prod"}}]);`,
    // /universe : ses textes dans le flux RSC (guillemets échappés), son script, la liste de Propr.
    [PROPR_UNIVERSE]: `<script>self.__next_f.push([1,${JSON.stringify(JSON.stringify({ universePage: SNAP.universe.messages }))}])</script>"static/chunks/app/universe/page-3.js"`,
    'https://www.propr.xyz/_next/static/chunks/app/universe/page-3.js': `(self.webpackChunk_N_E=[]).push([[3],{${SNAP.universe.code.text}}]);`,
    [PROPR_UNIVERSE_CONFIG]: JSON.stringify({ data: SNAP.universe.config.assets }),
  };
  const posted = [];
  const snap = await readProprPerps({
    fetchText: async (url) => {
      if (!(url in pages)) throw new Error(`HTTP 404 sur ${url}`);
      return pages[url];
    },
    postJson: async (url, body) => {
      posted.push([url, body.token ?? body.dex ?? '']);
      if (url === HYPERLIQUID_INFO) {
        const rows = SNAP.universe.hyperliquid[body.dex || 'main'];
        return [{ universe: rows.map(([name]) => ({ name })) }, rows.map(([, markPx, openInterest]) => ({ markPx, openInterest }))];
      }
      return { flags: { 'promo-banner_prod': { enabled: true, metadata: { payload: JSON.stringify(SNAP.banner.payload) } } } };
    },
    now: () => new Date(SNAP.fetchedAt),
  });
  assert.deepEqual(posted, [[PROPR_FLAGS, `phc_${'a'.repeat(24)}`], [HYPERLIQUID_INFO, ''], [HYPERLIQUID_INFO, 'xyz']]);
  assert.equal(snap.pricing.id, '73517');
  assert.equal(snap.maxModule.id, '8797');
  assert.equal(snap.universe.code.id, '9791');
  assert.deepEqual(snap.universe.messages, SNAP.universe.messages);
  assert.deepEqual(run(snap), run());
});
