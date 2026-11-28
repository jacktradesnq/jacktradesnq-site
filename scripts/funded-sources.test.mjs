import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { ecartsCouverture, textesAffiches, valeursDeFutures } from './lib/funded-sources.mjs';

/*
 * Chaque règle « funded » écrite à la main dans app/prop-firms/futures.ts porte la phrase de la page d'où elle vient
 * (content/prop-firms/funded-sources.json, 28/11/2026). Le fichier du site est lu comme du texte : un texte ajouté ou
 * changé sans phrase source fait échouer ce test.
 */
const FUTURES = new URL('../app/prop-firms/futures.ts', import.meta.url);
const SOURCES = new URL('../content/prop-firms/funded-sources.json', import.meta.url);

test('chaque texte funded de futures.ts a sa phrase source, et chaque phrase source son texte', () => {
  const affiches = textesAffiches(valeursDeFutures(readFileSync(FUTURES, 'utf8')));
  assert.ok(affiches.length > 100, `seulement ${affiches.length} textes lus dans futures.ts`);
  const sources = JSON.parse(readFileSync(SOURCES, 'utf8'));
  assert.deepEqual(ecartsCouverture(affiches, sources), []);
});

/* Un futures.ts miniature, de la même forme que le vrai. */
const MINI = `import { parseCodes } from '@/lib/codes';
type Pill = { label: string; value?: string };
type Funded = { pills: Pill[]; rows: { label: string; bySize: Record<number, string> }[] };
const CODES: Record<string, string> = parseCodes('x');
const A_PILLS: Pill[] = [
  { label: 'Consistency', value: 'None' },
  { label: 'No buffer required' },
];
const CAP = 'Payout cap';
const instant = (above: string): Funded => ({ pills: [{ label: 'Payouts from', value: \`Balance above \${above}\` }], rows: [] });
export const FUNDED: Record<string, Record<string, Funded>> = {
  firm: {
    Prog: { pills: A_PILLS, rows: [{ label: CAP, bySize: { 25000: '$1,000', 50000: '$2,000' } }] },
    Autre: { pills: A_PILLS, rows: [] },
    Instant: instant('$53,000'),
  },
};
const NO_ACTIVATION_FEE = new Set(['firm']);
function ailleurs() { return CODES; }
`;

const src = (url = 'https://firm.example/rules', phrase = 'Phrase de la page.') => ({ url, phrase });
const MINI_SOURCES = {
  firmes: {
    firm: {
      nom: 'Firm',
      textes: [
        { programmes: ['Prog', 'Autre'], libelle: 'Consistency', texte: 'None', ...src() },
        { programmes: ['Prog', 'Autre'], libelle: 'No buffer required', texte: 'No buffer required', ...src() },
        { programmes: ['Prog'], libelle: 'Payout cap', taille: 25000, texte: '$1,000', ...src() },
        { programmes: ['Prog'], libelle: 'Payout cap', taille: 50000, texte: '$2,000', ...src(), autres: [src('https://firm.example/b', 'Autre fait.')] },
        { programmes: ['Instant'], libelle: 'Payouts from', texte: 'Balance above $53,000', ...src() },
        { programmes: [], libelle: 'Activation fee', texte: 'No activation fee', ...src() },
      ],
    },
  },
};
const ecarts = (ts, sources = MINI_SOURCES) => ecartsCouverture(textesAffiches(valeursDeFutures(ts)), sources);
const copie = (o) => JSON.parse(JSON.stringify(o));

test('futures.ts lu comme du texte : FUNDED, ses constantes et NO_ACTIVATION_FEE, sans les imports du reste du fichier', () => {
  const v = valeursDeFutures(MINI);
  assert.deepEqual(Object.keys(v.FUNDED.firm), ['Prog', 'Autre', 'Instant']);
  assert.deepEqual([...v.NO_ACTIVATION_FEE], ['firm']);
  assert.deepEqual(textesAffiches(v), [
    { firme: 'firm', programme: 'Prog', libelle: 'Consistency', texte: 'None' },
    { firme: 'firm', programme: 'Prog', libelle: 'No buffer required', texte: 'No buffer required' },
    { firme: 'firm', programme: 'Prog', libelle: 'Payout cap', taille: 25000, texte: '$1,000' },
    { firme: 'firm', programme: 'Prog', libelle: 'Payout cap', taille: 50000, texte: '$2,000' },
    { firme: 'firm', programme: 'Autre', libelle: 'Consistency', texte: 'None' },
    { firme: 'firm', programme: 'Autre', libelle: 'No buffer required', texte: 'No buffer required' },
    { firme: 'firm', programme: 'Instant', libelle: 'Payouts from', texte: 'Balance above $53,000' },
    { firme: 'firm', programme: null, libelle: 'Activation fee', texte: 'No activation fee' },
  ]);
  assert.deepEqual(ecarts(MINI), []);
});

test('un texte changé dans futures.ts sans sa phrase source fait échouer', () => {
  const e = ecarts(MINI.replace("50000: '$2,000'", "50000: '$2,500'"));
  assert.equal(e.length, 2);
  assert.match(e[0], /firm · Prog · Payout cap · 50K : « \$2,500 » a changé sans phrase source \(enregistré : « \$2,000 »\)/);
  assert.match(e[1], /entrée sans texte affiché/);
  // Une constante partagée change : les deux programmes qui l'affichent sont signalés.
  const c = ecarts(MINI.replace("value: 'None'", "value: '40%'"));
  assert.ok(c.some((x) => /Prog · Consistency : « 40% » a changé/.test(x)));
  assert.ok(c.some((x) => /Autre · Consistency : « 40% » a changé/.test(x)));
});

test('un texte ajouté dans futures.ts sans phrase source fait échouer', () => {
  const ajout = MINI.replace("{ label: 'No buffer required' },", "{ label: 'No buffer required' },\n  { label: 'Minimum payout', value: '$500' },");
  const e = ecarts(ajout);
  assert.deepEqual(e, [
    'firm · Prog · Minimum payout : « $500 » sans phrase source dans content/prop-firms/funded-sources.json',
    'firm · Autre · Minimum payout : « $500 » sans phrase source dans content/prop-firms/funded-sources.json',
  ]);
  const firme = MINI.replace("new Set(['firm'])", "new Set(['firm', 'autre-firme'])");
  assert.deepEqual(ecarts(firme), ['autre-firme · Activation fee : « No activation fee » sans phrase source dans content/prop-firms/funded-sources.json']);
});

test('une entrée sans URL, sans phrase, en double ou périmée fait échouer', () => {
  const s = copie(MINI_SOURCES);
  s.firmes.firm.textes[0].phrase = '  ';
  s.firmes.firm.textes[3].autres[0].url = 'firm.example/b';
  assert.deepEqual(ecarts(MINI, s), [
    'firm · Prog / Autre · Consistency : « None » : phrase vide',
    'firm · Prog · Payout cap · 50K : « $2,000 » : URL absente ou pas en http(s) (autres[0])',
  ]);
  const d = copie(MINI_SOURCES);
  d.firmes.firm.textes.push({ ...d.firmes.firm.textes[2] });
  assert.deepEqual(ecarts(MINI, d), ['firm · Prog · Payout cap · 25K : deux entrées pour le même texte affiché']);
  const p = copie(MINI_SOURCES);
  p.firmes.firm.textes.push({ programmes: ['Ancien'], libelle: 'Buffer', texte: '$1', ...src() });
  assert.deepEqual(ecarts(MINI, p), ['firm · Ancien · Buffer : « $1 » : entrée sans texte affiché dans futures.ts (texte retiré ou renommé ?)']);
});
