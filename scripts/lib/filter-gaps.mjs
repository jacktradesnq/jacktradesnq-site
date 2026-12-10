/**
 * Les plans qu'un filtre du comparateur ne peut montrer ni dans « with » ni dans « without » :
 * leur case est vide, ils sortent du filtre sans rien dire (LucidPro absent de « No eval
 * consistency » ; Angelo, 10/12/2026 : « je veux savoir a la source »).
 * C'est le filtre du site lui-même (filterRows) qui répond, jamais une seconde lecture des cases.
 */
import { filterRows } from '../../lib/compare-order.mjs';

const FILTERS = {
  futures: [
    ['dailyLoss', 'daily loss limit'],
    ['activation', 'activation fee'],
    ['evalConsistency', 'eval consistency'],
    ['fundedConsistency', 'funded consistency'],
  ],
  perps: [['dailyLoss', 'daily loss limit']],
};

/**
 * @param {Array<Record<string, any>>} rows  les lignes du comparateur
 * @param {'futures' | 'perps'} family
 * @returns {string[]}  une ligne par firme, programme et filtre : « Firm Program : filtre (50K, 100K) »
 */
export function filterGaps(rows, family) {
  const found = new Map();
  const add = (r, label) => {
    const key = `${r.firmName} ${r.program} : ${label}`;
    found.set(key, (found.get(key) ?? new Set()).add(r.size));
  };
  // « Max loss type » : un plan sans type de drawdown ne sort sous aucun choix.
  for (const r of rows) if (!r.lossType) add(r, 'max loss type');
  for (const [id, label] of FILTERS[family]) {
    const shown = new Set(['with', 'without'].flatMap((way) => filterRows(rows, { [id]: way }, () => null)));
    for (const r of rows) {
      // Un compte instant n'a pas d'évaluation : il n'a rien à faire dans les filtres d'éval.
      if (shown.has(r) || (id === 'evalConsistency' && r.steps === 'Instant')) continue;
      add(r, label);
    }
  }
  return [...found].map(([key, sizes]) => `${key} (${[...sizes].map((s) => `${s / 1000}K`).join(', ')})`);
}
