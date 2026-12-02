import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

import { TRADEIFY_PERPS_SOURCE, readTradeifyPerps, tradeifyPerpsCatalogue, tradeifyPerpsPromoPrice } from './lib/firms/perps-tradeify-perps.mjs';

// Lu sur https://www.tradeifyperps.co/ le 02/12/2026 vers 22h50 (Paris) par readTradeifyPerps : la page allégée, le
// fichier de code des prix (avec le CMS), l'objet du checkout ; leur code public y est déjà remplacé par « [code] ».
// Copie figée : ce test ne lit pas public/data/perps-firms.json.
const SNAP = JSON.parse(fs.readFileSync(new URL('./lib/firms/fixtures/perps-tradeify-perps-2026-12-02.json', import.meta.url), 'utf8'));
// Leur code public du 02/12/2026 (bannière « Launch offer: 35% off all accounts! Use code … ») : lu, jamais rendu.
const PUBLIC_CODE = 'LAUNCH';

const withHtml = (fn) => ({ ...SNAP, page: { ...SNAP.page, html: fn(SNAP.page.html) } });
const withPricing = (fn) => ({ ...SNAP, code: { ...SNAP.code, pricing: fn(SNAP.code.pricing) } });
const withCheckout = (fn) => ({ ...SNAP, code: { ...SNAP.code, checkout: fn(SNAP.code.checkout) } });
const withCms = (fn) => ({ ...SNAP, code: { ...SNAP.code, cms: fn(structuredClone(SNAP.code.cms)) } });
const once = (text, from, to) => {
  assert.equal(text.split(from).length, 2, `« ${from} » doit être unique dans la fixture`);
  return text.replace(from, to);
};
const table = (c) => c.versions.map((v) => [v.dailyLoss, v.consistency, v.plans.map((p) => [p.size, p.price, p.promoPrice])]);

test('le plan Limitless du 02/12/2026 : règles, choix de la page, 4 tailles, remise 35 %, 40 actifs', () => {
  const { versions, ...rest } = tradeifyPerpsCatalogue(SNAP);
  assert.deepEqual(rest, {
    name: 'Limitless',
    steps: '1 step',
    profitTarget: '10%',
    maxDrawdown: '5%',
    ddType: 'Static',
    split: '80%',
    liveFundPct: 10,
    dailyLoss: { pct: 3, options: ['3%', 'none'], start: '3%' },
    consistency: { options: ['50%', 'none'], start: 'none' },
    sizes: [5000, 10000, 25000, 50000],
    discountPct: 35,
    pairs: { count: 40, title: 'Equities 24 · Crypto 7 · Commodities 7 · Indices 2' },
  });
  assert.equal(versions.length, 4);
});

test('les 16 prix : catalogue et avec la remise (arrondi au dollar supérieur, la formule de leur page)', () => {
  assert.deepEqual(table(tradeifyPerpsCatalogue(SNAP)), [
    ['3%', '50%', [[5000, 54, 36], [10000, 105, 69], [25000, 272, 177], [50000, 552, 359]]],
    ['3%', 'none', [[5000, 66, 43], [10000, 129, 84], [25000, 318, 207], [50000, 644, 419]]],
    ['none', '50%', [[5000, 101, 66], [10000, 196, 128], [25000, 486, 316], [50000, 986, 641]]],
    ['none', 'none', [[5000, 113, 74], [10000, 217, 142], [25000, 540, 351], [50000, 1096, 713]]],
  ]);
  // Ce que leur page affiche : « $43, was $66 » (5K), « $36 » et « $713 » (FAQ), « $177 » (FAQ, 25K à 50 %).
  assert.deepEqual([[66, 35], [54, 35], [1096, 35], [272, 35], [129, 35]].map(([p, d]) => tradeifyPerpsPromoPrice(p, d)), [43, 36, 713, 177, 84]);
  assert.equal(tradeifyPerpsPromoPrice(100, 35), 65);
});

test('leur code public n est ni dans l instantané ni dans ce que le lecteur rend', async () => {
  const unmask = (t) => t.split('[code]').join(PUBLIC_CODE);
  // Les fichiers tels que leur serveur les sert : la page (ses <script src> sont restés), le fichier des prix et du
  // CMS, celui du checkout (son objet, dans un module comme sur le site).
  const pages = {
    [TRADEIFY_PERPS_SOURCE]: unmask(SNAP.page.html),
    [SNAP.code.files.pricing]: unmask(SNAP.code.pricing),
    [SNAP.code.files.checkout]: `(globalThis.TURBOPACK||(globalThis.TURBOPACK=[])).push([document.currentScript,21794,(e,t,n)=>{t.exports=${SNAP.code.checkout}}]);`,
  };
  assert.ok(pages[TRADEIFY_PERPS_SOURCE].includes(`code ${PUBLIC_CODE}`) && pages[SNAP.code.files.pricing].includes(`"code":"${PUBLIC_CODE}"`));
  const asked = [];
  const snap = await readTradeifyPerps({
    fetchText: async (url) => {
      asked.push(url);
      return pages[url] ?? '/* un autre fichier du site */';
    },
    now: () => new Date(SNAP.fetchedAt),
  });
  assert.equal(asked[0], TRADEIFY_PERPS_SOURCE);
  assert.ok(asked.includes(SNAP.code.files.pricing) && asked.includes(SNAP.code.files.checkout));
  assert.ok(!JSON.stringify(snap).includes(PUBLIC_CODE), 'instantané');
  assert.deepEqual(snap, SNAP);
  const c = tradeifyPerpsCatalogue(snap);
  assert.ok(!JSON.stringify(c).includes(PUBLIC_CODE), 'catalogue');
  assert.ok(!JSON.stringify(SNAP).includes(PUBLIC_CODE), 'fixture');
});

test('une taille retirée par la firme disparaît seule (50K)', () => {
  const snap = {
    ...SNAP,
    page: {
      ...SNAP.page,
      html: once(
        SNAP.page.html.replace(/<article\b[^>]*>(?:(?!<\/article>)[\s\S])*?<h3\b[^>]*>50K<\/h3>[\s\S]*?<\/article>/g, ''),
        'to $713 for 50K with',
        'to $351 for 25K with',
      ),
    },
    code: {
      ...SNAP.code,
      pricing: once(SNAP.code.pricing, '[5e3,1e4,25e3,5e4]', '[5e3,1e4,25e3]').replace(/("[^":]+:[^":]+":\{[^{}]*?),5e4:\d+\}/g, '$1}'),
    },
  };
  const c = tradeifyPerpsCatalogue(snap);
  assert.deepEqual(c.sizes, [5000, 10000, 25000]);
  assert.ok(c.versions.every((v) => v.plans.length === 3));
});

test('aucune remise affichée (ni « was », ni « % off ») : discountPct null, pas de prix remisé', () => {
  const snap = withHtml((h) =>
    h
      .replace(/<span>(\$[\d,]+)<\/span><\/number-flow-react><span><span>, <!-- -->was<!-- --> <\/span><number-flow-react><span>(\$[\d,]+)<\/span><\/number-flow-react><\/span>/g, '<span>$2</span></number-flow-react>')
      .replace(/\d+% off/gi, 'more'),
  );
  const c = tradeifyPerpsCatalogue(snap);
  assert.equal(c.discountPct, null);
  assert.ok(c.versions.every((v) => v.plans.every((p) => p.promoPrice === null)));
  assert.equal(c.versions[1].plans[0].price, 66);
});

test('page cassée, incomplète ou qui montre ce que le lecteur ne sait pas lire : « Tradeify Perps illisible »', () => {
  const cases = {
    'instantané vide': {},
    'page vide': withHtml(() => ''),
    'fichier des prix absent': { ...SNAP, code: { ...SNAP.code, pricing: null } },
    'objet du checkout absent': { ...SNAP, code: { ...SNAP.code, checkout: null } },
    'CMS absent': { ...SNAP, code: { ...SNAP.code, cms: null } },
    'forme du code des prix changée': withPricing((t) => once(t, 'dailyLossLimit:{pct:', 'dailyLoss:{pct:')),
    'arrondi du prix remisé changé': withPricing((t) => once(t, '/100-1e-9)', '/100)')),
    'prix aberrant': withPricing((t) => once(t, '"3%:none":{5e3:66,', '"3%:none":{5e3:2,')),
    'checkout à un autre prix': withCheckout((t) => once(t, 'price:66}', 'price:70}')),
    'compte absent du checkout': withCheckout((t) => t.replace(/,?"50000:none:none":\{[^}]*\}/, '')),
    'carte affichée à un autre prix': withHtml((h) => h.replace('<span>$43</span>', '<span>$45</span>')),
    'bouton Buy vers un autre compte': withHtml((h) => h.replace('plan_id=27b5db1d', 'plan_id=00000000')),
    'taille du code sans carte': withPricing((t) => once(t, '[5e3,1e4,25e3,5e4]', '[5e3,1e4,25e3,5e4,1e5]')),
    'choix de plus sur la page': withHtml((h) =>
      once(h, '<div role="radiogroup" aria-label="Eval consistency">', '<div role="radiogroup" aria-label="Leverage boost"><input type="radio" checked="" value="none"/></div><div role="radiogroup" aria-label="Eval consistency">'),
    ),
    'daily loss de plus sans prix': withHtml((h) => h.replace('aria-hidden="true" value="none"/></div>', 'aria-hidden="true" value="none"/><input type="radio" value="4%"/></div>')),
    'position de départ du code ≠ page': withPricing((t) => once(t, '={dailyLimit:"3%",consistency:"none",boost', '={dailyLimit:"none",consistency:"none",boost')),
    'boost actif par défaut': withPricing((t) => once(t, 'consistency:"none",boost:!1}', 'consistency:"none",boost:!0}')),
    'remise en cours inconnue': withPricing((t) => once(t, '="launch",', '="summer",')),
    'bêta complète (Sold out)': withCms((c) => ({ ...c, beta: { ...c.beta, isFull: true } })),
    'date de fin affichée': withCms((c) => ({ ...c, promo: { ...c.promo, endsAtLabel: 'Ends Dec 31' } })),
    'autre remise affichée': withHtml((h) => once(h, '35% off list price', '40% off list price')),
    'FAQ en désaccord': withHtml((h) => once(h, 'with it and $351 without', 'with it and $355 without')),
    'Live Fund en désaccord': withHtml((h) => h.replace('<dd>10% of payouts</dd>', '<dd>15% of payouts</dd>')),
    'nombre d actifs en désaccord': withHtml((h) => once(h, 'Trade 40 assets', 'Trade 41 assets')),
  };
  for (const [why, snap] of Object.entries(cases))
    assert.throws(() => tradeifyPerpsCatalogue(snap), /^Error: Tradeify Perps illisible : /, why);
});
