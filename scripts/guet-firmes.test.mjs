import assert from 'node:assert/strict';
import { test } from 'node:test';

import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { args, envoyer } from './guet-firmes.mjs';
import {
  blocsOffres,
  blocsPages,
  blocsPhrases,
  differences,
  extraitChangement,
  journalEchecEnvoi,
  messages,
  normaliserPhrase,
  pagesARelire,
  pagesDeLaNote,
  perteMax,
  phrasePresente,
  rapport,
  reglesDuPlan,
  suivrePage,
  suivrePhrase,
  suivreSourcePhrases,
  texteDePage,
  texteEntier,
  texteRetenu,
  titreDePage,
  urlCanonique,
  verificationsDesSources,
} from './lib/guet-firmes.mjs';

/* Données figées (formes des JSON du site au 26/11/2026), jamais public/data. */
const futures = (firms) => ({ 'public/data/compare-extra-firms.json': { firms } });
const lucid = (prixFlex25, promo = { label: '30% off with code VAULT', code: 'VAULT' }, extra = []) => ({
  id: 'lucid-trading',
  name: 'Lucid Trading',
  promo,
  code: 'VAULT',
  lastChecked: '2026-11-25',
  programs: [
    {
      name: 'LucidFlex',
      plans: [
        { size: 25000, price: prixFlex25, originalPrice: 76, maxDrawdown: 1000 },
        { size: 50000, price: 88.9, originalPrice: 127, maxDrawdown: 2000 },
        ...extra,
      ],
    },
  ],
});
const vest2Step = {
  'public/data/perps-firms.json': {
    firms: [
      {
        id: 'vest-markets',
        name: 'Vest Markets',
        promo: { code: 'JTNQ', discountPct: 5, endsAt: null, lastChecked: '2026-10-21' },
        programs: [
          { name: '2-Step', maxDrawdown: '6%', plans: [{ size: 5000, price: 15, promoPrice: 14.25, lines: [{ label: 'Max drawdown', value: '$300' }] }] },
        ],
      },
    ],
  },
};

test('rien de changé (seule la date de relecture bouge) = aucune alerte', () => {
  const avant = futures([lucid(53.2)]);
  const apres = futures([{ ...lucid(53.2), lastChecked: '2026-11-26' }]);
  assert.deepEqual(blocsOffres(differences(avant, apres)), []);
});

test('prix changé : avant → après, rapport perte max / prix payé', () => {
  const blocs = blocsOffres(differences(futures([lucid(53.2)]), futures([lucid(45.6)])));
  assert.equal(blocs.length, 1);
  assert.match(blocs[0], /^Lucid Trading\n- prix changé · LucidFlex 25K : prix 53,20 \$ → 45,60 \$ · perte max 1 000 \$ \/ prix 45,60 \$ = 21,9x$/);
});

test('perte max changée, prix identique : même format que prix changé', () => {
  const apres = lucid(53.2);
  apres.programs[0].plans[0] = { ...apres.programs[0].plans[0], maxDrawdown: 1500 };
  const blocs = blocsOffres(differences(futures([lucid(53.2)]), futures([apres])));
  assert.equal(blocs.length, 1);
  assert.match(blocs[0], /^Lucid Trading\n- perte max changée · LucidFlex 25K : perte max 1 000 \$ → 1 500 \$ · perte max 1 500 \$ \/ prix 53,20 \$ = 28,2x$/);
});

test('nouveau plan, plan retiré, promo changée', () => {
  const avant = futures([lucid(53.2)]);
  const nouveau = { size: 100000, price: 150.5, originalPrice: 215, maxDrawdown: 3000 };
  const apres = futures([lucid(53.2, { label: '40% off with code VAULT', code: 'VAULT' }, [nouveau])]);
  apres['public/data/compare-extra-firms.json'].firms[0].programs[0].plans.splice(1, 1); // 50K retiré
  const [bloc] = blocsOffres(differences(avant, apres));
  assert.match(bloc, /- promo : « 30% off with code VAULT » → « 40% off with code VAULT »/);
  assert.match(bloc, /- nouveau plan · LucidFlex 100K : perte max 3 000 \$ \/ prix 150,50 \$ = 19,9x/);
  assert.match(bloc, /- plan retiré · LucidFlex 50K \(était à 88,90 \$\)/);
});

test('perps : perte max lue dans la ligne « Max drawdown », le « 20x » de Lil Fish (300 $ pour 14,25 $)', () => {
  const [bloc] = blocsOffres(differences({}, vest2Step));
  assert.match(bloc, /^Vest Markets \(perps\)/);
  assert.match(bloc, /- promo : aucune → -5 % avec le code JTNQ/);
  assert.match(bloc, /- nouveau plan · 2-Step 5K : perte max 300 \$ \/ prix 14,25 \$ = 21,1x/);
});

test('perps à curseurs (Vest 1-Step, 28/11/2026) : un prix changé dans la grille est vu, nommé par sa combinaison', () => {
  const g = (profitTarget, maxDrawdown, split, price, promoPrice) => ({ profitTarget, maxDrawdown, split, price, promoPrice });
  const vest = (prix2070) => ({
    'public/data/perps-firms.json': {
      firms: [
        {
          id: 'vest-markets',
          name: 'Vest Markets',
          promo: { code: 'JTNQ', discountPct: 10, endsAt: null, instantPct: 5, lastChecked: '2026-11-28' },
          programs: [
            {
              name: '1-Step',
              maxDrawdown: '6–8%',
              plans: [{ size: 5000, price: 90, promoPrice: 81, lines: [{ label: 'Max drawdown', value: '$300' }], grid: [g(10, 6, 80, 90, 81), g(20, 6, 70, 55, prix2070)] }],
            },
          ],
        },
      ],
    },
  });
  assert.deepEqual(blocsOffres(differences(vest(49.5), vest(49.5))), []);
  const [bloc] = blocsOffres(differences(vest(49.5), vest(45)));
  assert.match(bloc, /- prix changé · 1-Step 5K : 20% \/ 6% \/ 70%, prix 49,50 \$ → 45 \$ · perte max 300 \$ \/ prix 81 \$ = 3,7x$/);
});

test('perte max perps : ligne en dollars, sinon % du programme x taille, sinon non calculable', () => {
  assert.equal(perteMax({ size: 500, lines: [{ label: 'Max drawdown', value: '$10 (2%)' }] }, {}, 'perps'), 10);
  assert.equal(perteMax({ size: 10000, lines: [{ label: 'Max drawdown', value: '$1,000' }] }, {}, 'perps'), 1000);
  assert.equal(perteMax({ size: 10000 }, { maxDrawdown: '6%' }, 'perps'), 600);
  assert.equal(perteMax({ size: 10000 }, { maxDrawdown: '2–4%' }, 'perps'), null);
  assert.equal(rapport({ perteMax: null, paye: 10 }), 'perte max absente des données : rapport non calculable');
});

test('firmes en ordre alphabétique, jamais rangées par rapport ni par prix', () => {
  const firme = (id, name, prix) => ({ id, name, promo: null, programs: [{ name: 'X', plans: [{ size: 25000, price: prix, maxDrawdown: 1000 }] }] });
  const avant = futures([firme('z', 'Zeta', 100), firme('a', 'alpha', 100), firme('m', 'Mu', 100)]);
  const apres = futures([firme('z', 'Zeta', 10), firme('a', 'alpha', 90), firme('m', 'Mu', 50)]);
  assert.deepEqual(blocsOffres(differences(avant, apres)).map((b) => b.split('\n')[0]), ['alpha', 'Mu', 'Zeta']);
});

test('fichiers de règles propsim du plan : même firme, même programme, même taille ; mention sans modification', () => {
  const regles = [
    { dossier: 'lucid', fichier: 'lucid_flex_25k_dll-on_40.json', nom: 'Lucid Flex 25K · DLL on · consistency 40 %', prix: 53.2 },
    { dossier: 'lucid', fichier: 'lucid_flex_50k_dll-on_40.json', nom: 'Lucid Flex 50K · DLL on · consistency 40 %', prix: 88.2 },
    { dossier: 'lucid', fichier: 'lucid_pro_25k_dll-on.json', nom: 'Lucid Pro 25K · DLL on', prix: 81.2 },
    { dossier: 'tradeify', fichier: 'tradeify_select_25k_cons-40_flex.json', nom: 'Tradeify Select 25K · éval 40 % · funded Flex', prix: 60 },
  ];
  const plan = { firmeId: 'lucid-trading', programme: 'LucidFlex', taille: 25000 };
  assert.deepEqual(reglesDuPlan(plan, regles).map((r) => r.fichier), ['lucid_flex_25k_dll-on_40.json']);
  assert.deepEqual(reglesDuPlan({ firmeId: 'tradeify', programme: 'Select', taille: 25000 }, regles).map((r) => r.fichier), ['tradeify_select_25k_cons-40_flex.json']);
  assert.deepEqual(reglesDuPlan({ firmeId: 'tradeify', programme: 'Select', taille: 125000 }, regles), []);
  assert.deepEqual(reglesDuPlan({ firmeId: 'top-one-futures', programme: 'Select', taille: 25000 }, regles), []);
  const [bloc] = blocsOffres(differences(futures([lucid(53.2)]), futures([lucid(45.6)])), regles);
  assert.match(bloc, /fichiers de règles propsim peut-être périmés \(non modifiés\) : lucid\/lucid_flex_25k_dll-on_40\.json \(prix du fichier 53,20 \$\)/);
});

/* Notes recopiées des fichiers de règles (26/11/2026), raccourcies. */
const NOTE_LUCID =
  'Règles lues le 20/11/2026 sur le support Lucid (https://support.lucidtrading.com/en/articles/12890029 éval, 12890069 funded, 12890136 drawdown) ; prix avec coupon lus sur dash.lucidtrading.com le 20/11/2026. Taille 25 100 $.';
const NOTE_FN =
  "règles lues le 26/11/2026 sur le centre d'aide officiel helpfutures.fundednext.com (articles 18568699 Rapid Pro, 17228899 prix ; textes sauvegardés). Automatisation : permise (article 14298560, vérifié le 26/11).";
const NOTE_APEX =
  "lues le 26/11/2026 sur le centre d'aide officiel apextraderfunding.com : evaluation-accounts-ea/intraday-trailing-drawdown-evaluations, intraday-trailing-drawdown-accounts/{intraday-trailing-drawdown-explained, intraday-trailing-drawdown-payouts}, additional-helpful-items/{50-consistency-requirement}";
const NOTE_VEST =
  "HYPOTHÈSE de travail : règles les plus récentes de docs.vestmarkets.com lues le 24/11/2026 (account-tiers « Updated November 23, 2026 », loss-limits, overview, claiming-profit). Éval 1-Step : 10 000 $ (loss-limits).";
const CAT_APEX = [
  'https://apextraderfunding.com/help-center/',
  'https://apextraderfunding.com/help-center/intraday-trailing-drawdown-accounts/',
  'https://apextraderfunding.com/help-center/additional-helpful-items/50-consistency-requirement/',
  'https://apextraderfunding.com/help-center/evaluation-accounts-ea/intraday-trailing-drawdown-evaluations/',
  'https://apextraderfunding.com/help-center/intraday-trailing-drawdown-accounts/intraday-trailing-drawdown-explained/',
  'https://apextraderfunding.com/help-center/intraday-trailing-drawdown-accounts/intraday-trailing-drawdown-payouts/',
  'https://apextraderfunding.com/help-center/intraday-trailing-drawdown-accounts/intraday-trailing-drawdown-performance-accounts-pa/',
];

test('URL des pages tirées des notes des fichiers de règles, format de chaque firme', () => {
  assert.deepEqual(pagesDeLaNote('Lucid', NOTE_LUCID), [
    'https://support.lucidtrading.com/en/articles/12890029',
    'https://support.lucidtrading.com/en/articles/12890069',
    'https://support.lucidtrading.com/en/articles/12890136',
  ]);
  assert.deepEqual(pagesDeLaNote('FundedNext', NOTE_FN, { catalogueFundedNext: { 18568699: 'https://helpfutures.fundednext.com/en/articles/18568699-rapid-pro' } }), [
    'https://helpfutures.fundednext.com/en/articles/18568699',
    'https://helpfutures.fundednext.com/en/articles/17228899',
    'https://helpfutures.fundednext.com/en/articles/14298560',
  ]);
  assert.deepEqual(pagesDeLaNote('Apex', NOTE_APEX, { catalogueApex: CAT_APEX }).sort(), [
    'https://apextraderfunding.com/help-center/additional-helpful-items/50-consistency-requirement/',
    'https://apextraderfunding.com/help-center/evaluation-accounts-ea/intraday-trailing-drawdown-evaluations/',
    'https://apextraderfunding.com/help-center/intraday-trailing-drawdown-accounts/intraday-trailing-drawdown-explained/',
    'https://apextraderfunding.com/help-center/intraday-trailing-drawdown-accounts/intraday-trailing-drawdown-payouts/',
  ]);
  assert.deepEqual(pagesDeLaNote('Vest', NOTE_VEST, { baseVest: 'https://docs.vestmarkets.com/vest-capital/' }), [
    'https://docs.vestmarkets.com/vest-capital/account-tiers',
    'https://docs.vestmarkets.com/vest-capital/loss-limits',
    'https://docs.vestmarkets.com/vest-capital/overview',
    'https://docs.vestmarkets.com/vest-capital/claiming-profit',
  ]);
  assert.equal(
    urlCanonique('https://help.tradeify.co/en/articles/12853966-select-flex-and-select-daily-payout-policies'),
    'https://help.tradeify.co/en/articles/12853966',
  );
});

test('une page citée par plusieurs fichiers : une seule lecture, tous les fichiers listés', () => {
  const regles = [
    { dossier: 'tradeify', fichier: 'a.json', note: 'voir https://help.tradeify.co/en/articles/10468320 et https://tradeify.co/' },
    { dossier: 'tradeify-paliers', fichier: 'b.json', note: 'voir https://help.tradeify.co/en/articles/10468320-consistency' },
    { dossier: 'racine-inconnue', fichier: 'TEMPLATE.json', note: 'https://example.com/' },
  ];
  const pages = pagesARelire(regles);
  assert.deepEqual([...pages.keys()].sort(), ['https://help.tradeify.co/en/articles/10468320']);
  assert.deepEqual([...pages.get('https://help.tradeify.co/en/articles/10468320').fichiers], ['tradeify/a.json', 'tradeify-paliers/b.json']);
});

test('accueil tradeify.co non suivi (avec ou sans / final ou www), articles help.tradeify.co gardés', () => {
  const note = [
    'https://tradeify.co',
    'https://tradeify.co/',
    'https://www.tradeify.co',
    'https://www.tradeify.co/',
    'http://tradeify.co',
    'http://www.tradeify.co/',
    'https://help.tradeify.co/en/articles/10468320-consistency',
    'https://tradeify.co/funded-trader-agreement',
  ].join(' ');
  const pages = pagesARelire([{ dossier: 'tradeify', fichier: 'a.json', note }]);
  assert.deepEqual([...pages.keys()].sort(), [
    'https://help.tradeify.co/en/articles/10468320',
    'https://tradeify.co/funded-trader-agreement',
  ]);
});

test("texte d'une page : l'article, sans scripts ni dates relatives ; une date écrite reste", () => {
  const html = `<html><head><title>Loss Limits | Vest Markets</title><script>var x=1</script></head><body><nav>menu</nav><!--script>document.x()</script-->
    <article><h1>Loss Limits</h1><p>Max&nbsp;drawdown 6&#37; &amp; more</p><p>Updated November 23, 2026</p></article>
    <footer>Last updated 2 days ago</footer></body></html>`;
  assert.equal(texteDePage(html), 'Loss Limits Max drawdown 6% & more Updated November 23, 2026');
  assert.equal(titreDePage(html), 'Loss Limits');
  assert.equal(titreDePage('<title>50% Consistency Requirement - Apex Trader Funding</title><h1>Help Center</h1>'), '50% Consistency Requirement');
  assert.equal(titreDePage('<h1>Rules</h1>'), 'Rules');
  const gitbook = '<main><p>Rule A</p><p>Last updated 2 days ago</p> Updated over a week ago</main>';
  assert.equal(texteDePage(gitbook), 'Rule A');
  assert.equal(texteDePage('<main><p>Rule A</p><p>Last updated 3 hours ago</p></main>'), texteDePage(gitbook));
});

test('suivi d\'une page : départ silencieux, texte changé, échec sans alerte, disparue, revenue', () => {
  const q = '2026-11-27T08:00:00Z';
  let r = suivrePage(null, { statut: 200, texte: 'a', titre: 'P' }, 'h1', q);
  assert.equal(r.evenement, null);
  assert.equal(r.etat.empreinte, 'h1');
  const depart = r.etat;
  assert.equal(suivrePage(depart, { statut: 200, texte: 'a' }, 'h1', q).evenement, null);
  assert.equal(suivrePage(depart, { statut: 200, texte: 'b' }, 'h2', q).evenement, 'texte');
  r = suivrePage(depart, { statut: 403 }, null, q);
  assert.equal(r.evenement, null);
  assert.equal(r.etat.empreinte, 'h1');
  assert.equal(r.etat.echecs, 1);
  assert.equal(suivrePage(r.etat, { statut: 200, texte: 'a' }, 'h1', q).evenement, null);
  const partie = suivrePage(depart, { statut: 404 }, null, q);
  assert.equal(partie.evenement, 'disparue');
  assert.equal(suivrePage(partie.etat, { statut: 404 }, null, q).evenement, null);
  assert.equal(suivrePage(partie.etat, { statut: 200, texte: 'a' }, 'h1', q).evenement, 'revenue');
});

test('page illisible 3 échecs de suite : une alerte, une seule fois, jusqu\'à ce qu\'elle redevienne lisible', () => {
  const q = '2026-11-27T08:00:00Z';
  let etat = suivrePage(null, { statut: 200, texte: 'a', titre: 'Rules' }, 'h1', q).etat;
  let r = suivrePage(etat, { statut: 403 }, null, q);
  assert.equal(r.evenement, null);
  assert.equal(r.etat.echecs, 1);
  assert.equal(r.etat.empreinte, 'h1');
  r = suivrePage(r.etat, { statut: 502 }, null, q);
  assert.equal(r.evenement, null);
  assert.equal(r.etat.echecs, 2);
  r = suivrePage(r.etat, { statut: null, erreur: 'réseau coupé' }, null, q);
  assert.equal(r.evenement, 'illisible');
  assert.equal(r.etat.echecs, 3);
  assert.equal(r.etat.titre, 'Rules');
  r = suivrePage(r.etat, { statut: 403 }, null, q);
  assert.equal(r.evenement, null);
  assert.equal(r.etat.echecs, 4);
  r = suivrePage(r.etat, { statut: 200, texte: 'a', titre: 'Rules' }, 'h1', q);
  assert.equal(r.etat.echecs, 0);
  assert.equal(r.evenement, null);
  r = suivrePage(r.etat, { statut: 500 }, null, q);
  r = suivrePage(r.etat, { statut: 500 }, null, q);
  r = suivrePage(r.etat, { statut: 500 }, null, q);
  assert.equal(r.evenement, 'illisible');
  const [bloc] = blocsPages([{
    url: 'https://help.tradeify.co/en/articles/1',
    firme: 'Tradeify',
    evenement: 'illisible',
    titre: 'Rules',
    fichiers: ['tradeify/a.json'],
  }]);
  assert.equal(bloc, 'Tradeify\n- page illisible depuis 3 jours : Rules https://help.tradeify.co/en/articles/1');
});

test('alerte des pages : firmes en ordre alphabétique, fichiers de règles mentionnés', () => {
  const blocs = blocsPages([
    { url: 'https://help.tradeify.co/en/articles/1', firme: 'Tradeify', evenement: 'texte', titre: 'Rules', fichiers: new Set(['tradeify/a.json']) },
    { url: 'https://support.lucidtrading.com/en/articles/2', firme: 'Lucid', evenement: 'disparue', statut: 404, titre: 'Payouts', fichiers: ['lucid/b.json'] },
  ]);
  assert.deepEqual(blocs, [
    'Lucid\n- page disparue (HTTP 404) · Payouts · https://support.lucidtrading.com/en/articles/2\n  fichiers de règles propsim peut-être périmés (non modifiés) : lucid/b.json',
    'Tradeify\n- texte changé · Rules · https://help.tradeify.co/en/articles/1\n  fichiers de règles propsim peut-être périmés (non modifiés) : tradeify/a.json',
  ]);
});

test('texte changé : extrait de la première zone différente, 300 caractères max de chaque côté', () => {
  const avant = `${'A'.repeat(40)}ANCIEN${'B'.repeat(80)}`;
  const apres = `${'A'.repeat(40)}NOUVEAU${'B'.repeat(80)}`;
  assert.equal(extraitChangement(avant, apres), 'avant : ANCIEN\naprès : NOUVEAU');
  assert.equal(extraitChangement('préfixe' + 'X'.repeat(500), 'préfixe' + 'Y'.repeat(500)), `avant : ${'X'.repeat(300)}\naprès : ${'Y'.repeat(300)}`);
  const [bloc] = blocsPages([{
    url: 'https://help.tradeify.co/en/articles/1',
    firme: 'Tradeify',
    evenement: 'texte',
    titre: 'Rules',
    fichiers: new Set(['tradeify/a.json']),
    texteAvant: 'Max drawdown 6% and the rest stays',
    texteApres: 'Max drawdown 8% and the rest stays',
  }]);
  assert.equal(bloc, [
    'Tradeify',
    '- texte changé · Rules · https://help.tradeify.co/en/articles/1',
    '  avant : 6',
    '  après : 8',
    '  fichiers de règles propsim peut-être périmés (non modifiés) : tradeify/a.json',
  ].join('\n'));
});

test("corps de l'article seulement : Intercom sans related, GitBook sans menu ni boutons, autres sites par article", () => {
  const intercom = `<html><body><div class="intercom-force-break">
    <article>
      <header>Centre d'aide</header>
      <nav aria-label="Breadcrumb">All Collections First Steps</nav>
      <p>La perte max est de 6 %.</p>
      <section class="related_articles"><h2>Related Articles</h2><a>How does the Daily Loss Limit Add-On works</a></section>
      <footer>Pied du centre</footer>
    </article>
  </div></body></html>`;
  assert.equal(texteDePage(intercom), 'La perte max est de 6 %.');

  const gitbook = `<main id="gitbook-main-content">
    <button>Copy</button>
    <nav aria-label="On this page"><a>Platform Overview</a><a>Max. Drawdown</a></nav>
    <nav aria-label="Breadcrumb">Platform Overview Vest Capital</nav>
    <h1>Loss Limits</h1>
    <p>Max drawdown is 6% of capital.</p>
  </main>`;
  assert.equal(texteDePage(gitbook), 'Loss Limits Max drawdown is 6% of capital.');

  const autre = `<body><nav>Menu du site</nav><article><h1>Consistency</h1><p>The rule is 50%.</p><button>Copy</button></article><footer>Pied</footer></body>`;
  assert.equal(texteDePage(autre), 'Consistency The rule is 50%. Copy');
});

test('page vide ou plus courte que 40 % : illisible, même compteur que les 403, référence gardée, pas de texte changé', () => {
  const q = '2026-11-27T08:00:00Z';
  const depart = suivrePage(null, { statut: 200, texte: 'A'.repeat(100), titre: 'Rules' }, 'h1', q).etat;
  assert.equal(depart.longueur, 100);
  let r = suivrePage(depart, { statut: 200, texte: '' }, 'vide', q);
  assert.equal(r.evenement, null);
  assert.equal(r.etat.empreinte, 'h1');
  assert.equal(r.etat.longueur, 100);
  assert.equal(r.etat.echecs, 1);
  assert.equal(texteRetenu({ statut: 200, texte: '' }, r.etat), false);
  r = suivrePage(depart, { statut: 403 }, null, q);
  assert.equal(r.etat.echecs, 1);
  r = suivrePage(r.etat, { statut: 200, texte: 'B'.repeat(39) }, 'court', q);
  assert.equal(r.evenement, null);
  assert.equal(r.etat.empreinte, 'h1');
  assert.equal(r.etat.echecs, 2);
  assert.equal(r.etat.longueur, 100);
  r = suivrePage(r.etat, { statut: 200, texte: '' }, 'vide', q);
  assert.equal(r.evenement, 'illisible');
  assert.equal(r.etat.empreinte, 'h1');
  const pile = suivrePage(depart, { statut: 200, texte: 'C'.repeat(40) }, 'h40', q);
  assert.equal(pile.evenement, 'texte');
  assert.equal(texteRetenu({ statut: 200, texte: 'C'.repeat(40) }, pile.etat), true);
});

test('guet-envoi.py en échec : son stderr est écrit dans le journal du tour', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'guet-envoi-'));
  const script = join(dir, 'faux-envoi.mjs');
  writeFileSync(script, [
    'let s = "";',
    'process.stdin.on("data", (d) => { s += d; });',
    'process.stdin.on("end", () => {',
    '  process.stderr.write("envoi impossible : ModuleNotFoundError : runner_auto\\n");',
    '  process.exit(2);',
    '});',
    '',
  ].join('\n'));
  const journal = [];
  const ok = await envoyer(['alerte'], { python: process.execPath, script, journal: (l) => journal.push(l) });
  assert.deepEqual(ok, [false]);
  const ligne = journal.join('\n');
  assert.match(ligne, /envoi impossible : ModuleNotFoundError : runner_auto/);
  assert.equal(journalEchecEnvoi('envoi impossible : salon inconnu\n', null), 'envoi Discord raté\nenvoi impossible : salon inconnu');
});

test('--rebase-pages : nouvelle référence enregistrée, aucune alerte, le vide n\'écrase pas', () => {
  const o = args(['--envoyer', '--rebase-pages', '--etat', join(tmpdir(), 'guet-rebase'), '--sans-prix']);
  assert.equal(o.rebasePages, true);
  assert.equal(o.envoyer, false);
  const q = '2026-11-27T08:00:00Z';
  const ancien = { statut: 200, empreinte: 'old', longueur: 1000, titre: 'Loss Limits', echecs: 0 };
  const corps = 'Max drawdown is 6% of capital. '.repeat(20);
  assert.ok(corps.length >= 400);
  const r = suivrePage(ancien, { statut: 200, texte: corps, titre: 'Loss Limits' }, 'sha-new', q, { rebase: true });
  assert.equal(r.evenement, null);
  assert.equal(r.etat.empreinte, 'sha-new');
  assert.equal(r.etat.longueur, corps.length);
  assert.equal(texteRetenu({ statut: 200, texte: corps }, r.etat), true);
  const court = suivrePage(ancien, { statut: 200, texte: 'trop court' }, 'sha-court', q, { rebase: true });
  assert.equal(court.evenement, null);
  assert.equal(court.etat.empreinte, 'old');
  const vide = suivrePage(r.etat, { statut: 200, texte: '' }, 'sha-vide', q, { rebase: true });
  assert.equal(vide.evenement, null);
  assert.equal(vide.etat.empreinte, 'sha-new');
  assert.equal(vide.etat.longueur, corps.length);
  assert.equal(texteRetenu({ statut: 200, texte: '' }, vide.etat), false);
});

test('messages Discord : en-tête en tête, aucun message au-dessus de la limite', () => {
  const blocs = Array.from({ length: 12 }, (_, i) => `Firme ${i}\n` + '- ligne assez longue pour remplir\n'.repeat(8));
  const out = messages('Guet des firmes · 27/11/2026', blocs, 500);
  assert.ok(out.length > 1);
  assert.ok(out[0].startsWith('Guet des firmes · 27/11/2026\n\nFirme 0'));
  assert.ok(out.every((m) => m.length <= 500));
  assert.equal(out.join('\n').match(/^Firme \d+$/gm).length, 12);
  assert.deepEqual(messages('En-tête', []), []);
});

/* ------------------------------------------------------------------ */
/* Textes du site : phrases sources de content/prop-firms/funded-sources.json */
/* ------------------------------------------------------------------ */

const SOURCES = {
  relu: '2026-11-28',
  firmes: {
    'traders-launch': {
      nom: 'Traders Launch',
      textes: [
        {
          programmes: ['Premium', 'Legacy NYC'],
          libelle: 'Payout cap',
          texte: 'None',
          url: 'https://traderslaunch.com/faq',
          phrase: 'No per-payout cap.',
        },
        {
          programmes: ['Premium'],
          libelle: 'Buffer before 1st payout',
          taille: 100000,
          texte: '$1,000',
          url: 'https://traderslaunch.com/faq',
          phrase: 'standard 60% and 80% accounts: 100K: $1,000; 200K: $2,000; 300K: $3,000.',
        },
        {
          programmes: ['Premium'],
          libelle: 'Buffer before 1st payout',
          taille: 200000,
          texte: '$2,000',
          url: 'https://traderslaunch.com/faq',
          phrase: 'standard 60% and 80% accounts: 100K: $1,000; 200K: $2,000; 300K: $3,000.',
        },
        {
          programmes: ['Static'],
          libelle: 'Daily earnings cap',
          texte: 'Positions flattened at the cap on 60% and 80%, none on 90%',
          url: 'https://traderslaunch.com/',
          phrase: 'The 90% option has unlimited daily earnings once SimFunded.',
          navigateur: true,
        },
      ],
    },
    blusky: {
      nom: 'BluSky',
      textes: [
        {
          programmes: ['Instant Funded'],
          libelle: 'Payouts from',
          texte: 'Balance above $53,000',
          url: 'https://help.blusky.pro/en/articles/16300869',
          phrase: 'on any balance above $53,000, up to $2,500 in any 7-day window',
          autres: [{ url: 'https://help.blusky.pro/en/articles/12292284', phrase: 'Minimum payout: $500' }],
        },
      ],
    },
  },
};

test('phrase source : tolérante aux espaces, insécables, guillemets et apostrophes typographiques, casse ; pas plus', () => {
  assert.equal(normaliserPhrase('Your  starting size is your​ limit'), normaliserPhrase('your starting size is your limit'));
  assert.equal(normaliserPhrase('You’re “SimFunded”'), normaliserPhrase('you\'re "simfunded"'));
  assert.equal(normaliserPhrase('account , you must'), normaliserPhrase('account, you must'));
  assert.equal(phrasePresente('No per-payout cap.', 'Payout rules … No   per-payout CAP. When your total'), true);
  // Le reste compte : chiffre, ponctuation, mot.
  assert.equal(phrasePresente('No per-payout cap.', 'No per payout cap.'), false);
  assert.equal(phrasePresente('$1,000', 'cap $1.000'), false);
  assert.equal(phrasePresente('up to 15 minis', 'up to 5 minis'), false);
  // Plusieurs lectures d'une même page : présente si l'une la contient.
  assert.equal(phrasePresente('B', ['A', 'x b y']), true);
  assert.equal(phrasePresente('', 'texte'), false);
});

test("texte entier d'une page : tout le corps visible, hors <article> compris, entités décodées", () => {
  const html = `<html><head><title>T</title><script>var no = "per-payout"</script></head><body>
    <section>50% consistency rule in the evaluation&nbsp;only.</section>
    <article><p>Starts at 2 minis</p></article><!-- commentaire --><style>.x{}</style>
    <p>You&#8217;re SimFunded &amp; paid</p></body></html>`;
  const t = texteEntier(html);
  assert.equal(t, '50% consistency rule in the evaluation only. Starts at 2 minis You’re SimFunded & paid');
  assert.equal(texteDePage(html), 'Starts at 2 minis');
  assert.equal(phrasePresente('50% consistency rule in the evaluation only.', [texteDePage(html), t]), true);
});

test('vérifications : une par page et par phrase, textes du site regroupés, autres phrases et navigateur gardés', () => {
  const v = verificationsDesSources(SOURCES);
  const cles = v.map((x) => x.cle);
  assert.equal(new Set(cles).size, cles.length);
  const buffer = v.find((x) => x.phrase.startsWith('standard 60%'));
  assert.equal(buffer.firme, 'traders-launch');
  assert.equal(buffer.nomFirme, 'Traders Launch');
  assert.equal(buffer.url, 'https://traderslaunch.com/faq');
  assert.deepEqual(buffer.textes.map((t) => t.taille), [100000, 200000]);
  const autre = v.find((x) => x.phrase === 'Minimum payout: $500');
  assert.equal(autre.url, 'https://help.blusky.pro/en/articles/12292284');
  assert.deepEqual(autre.textes, [{ programmes: ['Instant Funded'], libelle: 'Payouts from', texte: 'Balance above $53,000' }]);
  assert.equal(v.find((x) => x.navigateur)?.url, 'https://traderslaunch.com/');
  assert.equal(v.filter((x) => x.navigateur).length, 1);
  assert.equal(v.length, 5);
});

test('suivi d\'une phrase : présente au départ = silence, absente au départ = alerte, une seule alerte tant qu\'elle reste absente, revenue notée', () => {
  const q1 = '2026-11-28T08:00:00Z';
  const q2 = '2026-11-29T08:00:00Z';
  let r = suivrePhrase(null, true, q1);
  assert.equal(r.evenement, null);
  assert.equal(r.etat.presente, true);
  r = suivrePhrase(r.etat, true, q2);
  assert.equal(r.evenement, null);
  r = suivrePhrase(r.etat, false, q2);
  assert.equal(r.evenement, 'absente');
  assert.equal(r.etat.depuis, q2);
  const absente = r.etat;
  assert.equal(suivrePhrase(absente, false, '2026-11-30T08:00:00Z').evenement, null);
  assert.equal(suivrePhrase(absente, false, '2026-11-30T08:00:00Z').etat.depuis, q2);
  assert.equal(suivrePhrase(absente, true, '2026-11-30T08:00:00Z').evenement, 'revenue');
  assert.equal(suivrePhrase(null, false, q1).evenement, 'absente');
  // Page non lue : rien ne change.
  assert.deepEqual(suivrePhrase(absente, null, q2), { etat: absente, evenement: null });
  assert.deepEqual(suivrePhrase(null, null, q2), { etat: null, evenement: null });
});

test('page des phrases : illisible = phrases inchangées et alerte au 3e échec ; 404 = phrases absentes', () => {
  const q = '2026-11-28T08:00:00Z';
  const verifs = verificationsDesSources(SOURCES).filter((x) => x.url === 'https://traderslaunch.com/faq');
  assert.equal(verifs.length, 2);
  const texte = 'FAQ No per-payout cap. Buffer amounts: standard 60% and 80% accounts: 100K: $1,000; 200K: $2,000; 300K: $3,000. '.repeat(3);
  let r = suivreSourcePhrases(null, { statut: 200, texte, textes: [texte] }, verifs, {}, q);
  assert.deepEqual(r.evenements, []);
  assert.equal(Object.keys(r.phrases).length, 2);
  assert.ok(Object.values(r.phrases).every((p) => p.presente));
  const phrases = r.phrases;
  // Changée : une des deux phrases disparaît.
  const change = texte.replace(/No per-payout cap\./g, 'Payout cap: $5,000.');
  r = suivreSourcePhrases(r.page, { statut: 200, texte: change, textes: [change] }, verifs, phrases, q);
  assert.deepEqual(r.evenements.map((e) => [e.evenement, e.verif.phrase]), [['absente', 'No per-payout cap.']]);
  // Illisible : 403 deux fois, rien ; le 3e échec, une alerte « illisible », les phrases gardent leur état.
  let page = r.page;
  const etatPhrases = r.phrases;
  for (const statut of [403, 503]) {
    r = suivreSourcePhrases(page, { statut }, verifs, etatPhrases, q);
    assert.deepEqual(r.evenements, []);
    assert.deepEqual(r.phrases, etatPhrases);
    page = r.page;
  }
  r = suivreSourcePhrases(page, { statut: null, erreur: 'réseau coupé' }, verifs, etatPhrases, q);
  assert.deepEqual(r.evenements.map((e) => e.evenement), ['illisible']);
  assert.deepEqual(r.phrases, etatPhrases);
  // Texte vide ou tronqué (moins de 40 % de la référence) : illisible aussi, jamais « phrase disparue ».
  r = suivreSourcePhrases(phrasesPage(texte, q), { statut: 200, texte: 'FAQ', textes: ['FAQ'] }, verifs, phrases, q);
  assert.deepEqual(r.evenements, []);
  assert.deepEqual(r.phrases, phrases);
  // 404 : la page a disparu, chaque phrase est absente (HTTP noté).
  r = suivreSourcePhrases(phrasesPage(texte, q), { statut: 404 }, verifs, phrases, q);
  assert.deepEqual(r.evenements.map((e) => [e.evenement, e.statut]), [['absente', 404], ['absente', 404]]);
});

function phrasesPage(texte, q) {
  return suivrePage(null, { statut: 200, texte }, null, q).etat;
}

test('alerte « Textes du site à relire » : firme, texte affiché, page, phrase ; firmes en ordre alphabétique', () => {
  const v = verificationsDesSources(SOURCES);
  const buffer = v.find((x) => x.phrase.startsWith('standard 60%'));
  const blusky = v.find((x) => x.url === 'https://help.blusky.pro/en/articles/16300869');
  const blocs = blocsPhrases([
    { evenement: 'absente', verif: buffer, statut: null },
    { evenement: 'revenue', verif: blusky, statut: null },
    { evenement: 'illisible', url: 'https://traderslaunch.com/payout-rules', nomFirme: 'Traders Launch', nbPhrases: 3 },
    { evenement: 'absente', verif: v.find((x) => x.phrase === 'No per-payout cap.'), statut: 404 },
  ]);
  assert.deepEqual(blocs, [
    [
      'BluSky',
      '- phrase revenue · https://help.blusky.pro/en/articles/16300869',
      '  phrase : « on any balance above $53,000, up to $2,500 in any 7-day window »',
      '  texte du site : Instant Funded · Payouts from : « Balance above $53,000 »',
    ].join('\n'),
    [
      'Traders Launch',
      '- phrase disparue · https://traderslaunch.com/faq (HTTP 404)',
      '  phrase : « No per-payout cap. »',
      '  texte du site : Premium / Legacy NYC · Payout cap : « None »',
      '- phrase disparue · https://traderslaunch.com/faq',
      '  phrase : « standard 60% and 80% accounts: 100K: $1,000; 200K: $2,000; 300K: $3,000. »',
      '  texte du site : Premium 100K · Buffer before 1st payout : « $1,000 »',
      '  texte du site : Premium 200K · Buffer before 1st payout : « $2,000 »',
      '- page illisible depuis 3 jours : https://traderslaunch.com/payout-rules (3 phrases non relues)',
    ].join('\n'),
  ]);
  assert.deepEqual(blocsPhrases([]), []);
});

test('--sans-phrases : l\'étape des phrases se coupe, elle tourne par défaut', () => {
  assert.equal(args([]).phrases, true);
  assert.equal(args(['--sans-phrases']).phrases, false);
  assert.equal(args(['--sans-pages', '--sans-prix']).phrases, true);
});
