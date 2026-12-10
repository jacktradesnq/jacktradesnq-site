/**
 * Liste les plans du comparateur qui sortent d'un filtre faute de valeur (scripts/lib/filter-gaps.mjs).
 * Lecture seule. La synchro du jour envoie la liste sur Discord (variable FILTER_GAPS = fichier à écrire) ;
 * un trou ne fait pas échouer le job, une panne de ce script si.
 */
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
// esbuild vient avec wrangler (package-lock.json).
import { build } from 'esbuild';
import { filterGaps } from './lib/filter-gaps.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'filter-gaps-'));
try {
  // Les lignes sont construites par le code du site (TypeScript), pas relues à part dans les JSON.
  const outfile = join(dir, 'rows.cjs');
  await build({
    stdin: {
      contents: "export { futuresRows } from '@/app/prop-firms/futures'; export { perpsRows } from '@/app/prop-firms/perps';",
      resolveDir: root,
      loader: 'ts',
    },
    absWorkingDir: root,
    bundle: true,
    platform: 'node',
    loader: { '.md': 'text' },
    outfile,
    logLevel: 'warning',
  });
  const { futuresRows, perpsRows } = createRequire(import.meta.url)(outfile);
  const gaps = [...filterGaps(futuresRows(Date.now()), 'futures'), ...filterGaps(perpsRows(true), 'perps')];
  console.log(gaps.length ? gaps.join('\n') : 'Aucun plan ne sort d’un filtre faute de valeur.');
  if (gaps.length && process.env.FILTER_GAPS) writeFileSync(process.env.FILTER_GAPS, `${gaps.join('\n')}\n`);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
