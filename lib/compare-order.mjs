// Order and filters of the prop firm comparator (/prop-firms, « Prop compare »).
// Angelo, 01/11/2026: no ranking of any kind (partner contracts), so the default order is
// the alphabet: firm name, then account size. The visitor may sort a column himself.
// Pure (no React, no data): app/prop-firms/compare/ComparePanel.tsx uses it, the tests
// in scripts/compare-order.test.mjs check it.

/**
 * @template {{ firmName: string; size: number }} R
 * @param {R[]} rows
 * @returns {R[]}  A→Z by firm, then smallest size first; ties keep the source order.
 */
export function defaultOrder(rows) {
  return rows
    .map((row, i) => ({ row, i }))
    .sort((a, b) => a.row.firmName.localeCompare(b.row.firmName, 'en') || a.row.size - b.row.size || a.i - b.i)
    .map((x) => x.row);
}

/**
 * Sort by one column. A row with no value for it stays at the bottom whatever the
 * direction; equal values keep the order they came in.
 * @template R
 * @param {R[]} rows
 * @param {(row: R) => number | string | null | undefined} key
 * @param {'asc' | 'desc'} dir
 * @returns {R[]}
 */
export function sortBy(rows, key, dir) {
  const sign = dir === 'desc' ? -1 : 1;
  return rows
    .map((row, i) => ({ row, i, k: key(row) }))
    .sort((a, b) => {
      const ae = a.k == null || a.k === '';
      const be = b.k == null || b.k === '';
      if (ae || be) return ae && be ? a.i - b.i : ae ? 1 : -1;
      const c =
        typeof a.k === 'number' && typeof b.k === 'number'
          ? a.k - b.k
          : String(a.k).localeCompare(String(b.k), 'en', { numeric: true });
      return c * sign || a.i - b.i;
    })
    .map((x) => x.row);
}

/**
 * The firm search (Angelo, 02/11/2026: « je veux bien le little search »): a firm whose name
 * holds what was typed, whatever the case, spaces or accents (« blu sky » finds BluSky).
 * @param {string} name
 * @param {string} query  empty = every firm
 * @returns {boolean}
 */
export function firmMatches(name, query) {
  const plain = (/** @type {string} */ s) => s.normalize('NFD').replace(/[^a-z0-9]/gi, '').toLowerCase();
  return plain(name).includes(plain(query));
}

/**
 * What the search box offers while someone types (Angelo, 19/11/2026: « si je tape Tradei ca
 * propose tradeify vu que c le seul choix »): the firm names the typed text is part of, without
 * duplicates, alphabetical like every list of the site (no firm put forward). Nothing when the box
 * is empty, and a name already typed in full is not offered again.
 * @param {string[]} names
 * @param {string} query
 * @returns {string[]}
 */
export function firmSuggestions(names, query) {
  if (!query.trim()) return [];
  return [...new Set(names)]
    .filter((n) => firmMatches(n, query) && !firmMatches(query, n))
    .sort((a, b) => a.localeCompare(b));
}

/**
 * The Max price filter is a slider from 1 to 500 that the visitor drags (Angelo, 09/12/2026: « on
 * peut mettre un toggle de 1 a 500 pour que les gens drag horizontalement ? a la place de mettre un
 * prix et de taper, le but c rapidement voir les prix different »). The end of the rail, 500, is no
 * limit: untouched, every plan stays, as with the empty box before.
 */
export const PRICE_SLIDER = { min: 1, max: 500 };

/**
 * @param {number} value  the slider's position
 * @returns {number | null}  the budget for filterRows (maxPrice); null = no limit
 */
export function sliderBudget(value) {
  return Number.isFinite(value) && value < PRICE_SLIDER.max ? Math.max(value, PRICE_SLIDER.min) : null;
}

// One phase of the « eval / funded » column (0 = eval, 1 = funded): a percentage = with, « None » =
// without, « — » or no cell (not published, or no such phase) = neither.
function consistencyOf(text, phase) {
  const [ev, ...funded] = String(text ?? '').split(' / ');
  const part = phase === 0 ? ev : funded.join(' / ');
  return /\d\s*%/.test(part) ? 'with' : /^none\b/i.test(part) ? 'without' : null;
}

/**
 * @template {{ firmId: string; firmName: string; size: number; steps: string; lossType: string | null; dailyLoss: 'with' | 'without' | 'both' | null; cells?: Record<string, { text?: string; sort?: number | string | null } | undefined> }} R
 * @param {R[]} rows
 * @param {{ firmIds?: string[] | null; firmQuery?: string | null; size?: number | null; steps?: string | null; maxPrice?: number | null; lossType?: string | null; dailyLoss?: 'with' | 'without' | null; activation?: 'with' | 'without' | null; evalConsistency?: 'with' | 'without' | null; fundedConsistency?: 'with' | 'without' | null }} f
 *   firmIds: one or more firms, empty = every firm. dailyLoss: a plan sold both ways ('both')
 *   passes either; a plan whose daily loss is not published (null) passes neither. activation: same
 *   rule for a fee not published.
 * @param {(row: R) => number | null} priceOf  the price shown (with or without the discount); null = no price
 * @returns {R[]}
 */
export function filterRows(rows, f, priceOf) {
  return rows.filter((r) => {
    if (f.firmIds?.length && !f.firmIds.includes(r.firmId)) return false;
    if (f.firmQuery && !firmMatches(r.firmName, f.firmQuery)) return false;
    if (f.lossType && r.lossType !== f.lossType) return false;
    if (f.dailyLoss && r.dailyLoss !== f.dailyLoss && r.dailyLoss !== 'both') return false;
    // The Activation fee column's own value: 0 = none, a figure = a fee, no cell = not published.
    if (f.activation) {
      const fee = r.cells?.activation?.sort;
      if (typeof fee !== 'number' || (fee > 0 ? 'with' : 'without') !== f.activation) return false;
    }
    if (f.evalConsistency && consistencyOf(r.cells?.consistency?.text, 0) !== f.evalConsistency) return false;
    if (f.fundedConsistency && consistencyOf(r.cells?.consistency?.text, 1) !== f.fundedConsistency) return false;
    if (f.size != null && r.size !== f.size) return false;
    if (f.steps && r.steps !== f.steps) return false;
    if (f.maxPrice != null) {
      const p = priceOf(r);
      if (p == null || p > f.maxPrice) return false;
    }
    return true;
  });
}

/**
 * The plans picked to compare after a click on one plan's box: any number, of any firm
 * (Angelo, 02/11/2026: « que ce sois le même propfirm ou 2 propfirm différent ou même + »).
 * @template {{ key: string }} R
 * @param {R[]} picked
 * @param {R} row
 * @returns {R[]}
 */
export function togglePick(picked, row) {
  return picked.some((p) => p.key === row.key) ? picked.filter((p) => p.key !== row.key) : [...picked, row];
}

/**
 * The table's rows: the picked plans first, whatever the filters, then the rest of the list.
 * @template {{ key: string }} R
 * @param {R[]} picked
 * @param {R[]} rows
 * @returns {R[]}
 */
export function pickedFirst(picked, rows) {
  return [...picked, ...rows.filter((r) => !picked.some((p) => p.key === r.key))];
}

/**
 * First number in a text ("2 minis or 20 micros" -> 2, "$1,250 / 1,000" -> 1250, "40%" -> 40).
 * Used to sort columns written as words.
 * @param {string | null | undefined} text
 * @returns {number | null}
 */
export function firstNumber(text) {
  const m = /\d[\d,]*(?:\.\d+)?/.exec(String(text ?? ''));
  return m ? Number(m[0].replace(/,/g, '')) : null;
}
