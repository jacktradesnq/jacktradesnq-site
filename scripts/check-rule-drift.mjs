#!/usr/bin/env node
/**
 * Daily RULE-drift check for public/data/prop-firms.json.
 *
 * Independent of scripts/scrape-prop-firms.mjs (its own fetch / playwright /
 * per-firm rule extractors). It NEVER writes the JSON — the JSON is treated as
 * the source of truth and this script only *reads* the live sites to see whether
 * our manually-maintained risk rules still match.
 *
 * Fields compared: profitTarget, maxDrawdown, dailyLoss, consistency, contracts.
 * ddType / drawdown nature are deliberately NOT compared (ambiguous on buy-screens).
 *
 * Every anomaly is classified in one of two buckets:
 *   - DRIFT   : the field was read cleanly from the site but differs from our JSON
 *               (our data may be stale — a human should confirm & update the JSON).
 *   - BROKEN  : the field/plan could not be read (structure changed) — the *scraper*
 *               is what needs fixing here, this is NOT a real drift.
 * Fields that are not published on the buy-screen (manual-only) are SKIPPED and logged.
 *
 * Output: always a readable report on stdout; the same report appended to
 * $GITHUB_STEP_SUMMARY when running in CI. No Discord ping (see postAlert stub).
 * Exit code is ALWAYS 0 — this check must never break the price-sync workflow.
 *
 * Usage:
 *   node scripts/check-rule-drift.mjs              # live check, all firms
 *   node scripts/check-rule-drift.mjs --self-test  # inject a fake value, prove DRIFT classification
 */

import fs from 'node:fs';

import { fetchPageText } from './lib/cf-fetch.mjs';
import { fetchBluSky } from './lib/firms/blusky.mjs';
import { fetchE8Panels, parseE8Panel, plansFromPanels } from './lib/firms/e8.mjs';
import { fetchTopOneCards, topOneCardRules } from './lib/firms/topone.mjs';
import { programsFromSnapshot, readTradersLaunchPage } from './lib/firms/traderslaunch.mjs';

const DATA_URL = new URL('../public/data/prop-firms.json', import.meta.url);
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';
// fetch simple, puis curl_cffi sur un 403 / 429 / 503 Cloudflare (scripts/lib/cf-fetch.mjs).
const fetchText = (url) => fetchPageText(url, { headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml' } });

const FIELDS = ['profitTarget', 'maxDrawdown', 'dailyLoss', 'consistency', 'contracts'];
export const BROKEN = Symbol('broken'); // rules[field] === BROKEN => anchor present-but-unreadable

/* ------------------------------------------------------------------ */
/* Normalizers (task §4)                                               */
/* ------------------------------------------------------------------ */

// Money: strip $, $$ (certaines firmes doublent le signe), thousands separators
// (both "." and ","), "soft breach" wording. "None"/"—" => null.
function money(v) {
  if (v == null) return null;
  if (typeof v === 'number') return v;
  let s = String(v).toLowerCase().replace(/soft breach/g, '');
  if (!/\d/.test(s)) return null; // "None", "—", "N/A", ...
  const m = s.match(/[\d.,]+/);
  if (!m) return null;
  const d = m[0].replace(/[.,](?=\d{3}(\D|$))/g, '').replace(/,/g, '');
  const n = parseFloat(d);
  return Number.isFinite(n) ? n : null;
}

// Consistency: extract the leading percentage. "40%" => "40%",
// "15% biggest trade" => "15%", "None"/null => null.
function consistency(v) {
  if (v == null) return null;
  const s = String(v).toLowerCase().trim();
  const m = s.match(/(\d+)\s*%/);
  if (m) return `${m[1]}%`;
  if (s === '' || s.includes('none') || s === 'n/a') return null;
  return s;
}

// Contracts: the two integers (minis, micros) regardless of format
// (site "4 Mini | 40 Micro" / "1 mini (10 micros)" vs JSON "4 minis / 40 micros").
// Read by unit when the text names one: the Traders Launch drops write
// "10 micros total; no minis" (cards of 19/11 and 28/11/2026), which the old
// positional read took for 10 minis. No unit word: first integer = minis.
function contracts(v) {
  if (v == null) return null;
  if (typeof v === 'object') return v;
  const s = String(v);
  const unit = (name) => {
    if (new RegExp(`\\bno ${name}s?\\b`, 'i').test(s)) return 0;
    const m = s.match(new RegExp(`(\\d+)\\s*${name}s?\\b`, 'i'));
    return m ? parseInt(m[1], 10) : undefined;
  };
  const minis = unit('mini');
  const micros = unit('micro');
  if (minis !== undefined || micros !== undefined) return { minis: minis ?? null, micros: micros ?? null };
  const nums = s.match(/\d+/g);
  if (!nums || !nums.length) return null;
  return { minis: parseInt(nums[0], 10), micros: nums[1] != null ? parseInt(nums[1], 10) : null };
}

function contractsEqual(a, b) {
  a = contracts(a);
  b = contracts(b);
  if (a == null && b == null) return true;
  if (a == null || b == null) return false;
  if (a.minis !== b.minis) return false;
  // Compare micros only when BOTH sides expose it (E8 card shows minis only).
  if (a.micros != null && b.micros != null && a.micros !== b.micros) return false;
  return true;
}

function fieldEqual(field, ours, site) {
  if (field === 'consistency') return consistency(ours) === consistency(site);
  if (field === 'contracts') return contractsEqual(ours, site);
  return money(ours) === money(site); // profitTarget, maxDrawdown, dailyLoss
}

function show(field, v) {
  if (field === 'contracts') {
    const c = contracts(v);
    return c == null ? 'null' : `${c.minis}m/${c.micros == null ? '?' : c.micros}µ`;
  }
  if (field === 'consistency') return consistency(v) == null ? 'None' : consistency(v);
  const m = money(v);
  return m == null ? 'null' : String(m);
}

/* ================================================================== */
/* Per-firm rule extractors                                            */
/* Each returns [{ programName, size, rules }] where rules maps a       */
/* compared field to a value (number/string/null) or BROKEN. A field    */
/* absent from rules = "not auto-verified for this firm/program" (skip). */
/* ================================================================== */

/* ---- Traders Launch — #pricing de traderslaunch.com (playwright) ---- */
/**
 * The rules their cards state, per program and size, read through the same
 * snapshot as the price sync (scripts/lib/firms/traderslaunch.mjs: every
 * « Account » tab, every split, the Legacy NYC cards). Since 19/10/2026 the page
 * renders its cards in the browser and names its programs Premium / Static /
 * Legacy NYC: the old server-rendered « 1-Step » cards are gone.
 * A card the parser cannot read throws: the firm is then BROKEN, never guessed.
 * dailyLoss is emitted only where the page decides it (Static FAQ: « There is no
 * separate daily loss limit »); Premium / Legacy say nothing, so it stays manual.
 */
export function tradersLaunchRules(snap) {
  return programsFromSnapshot(snap).flatMap((pr) =>
    pr.plans.map((p) => {
      const rules = {
        profitTarget: p.profitTarget ?? BROKEN,
        maxDrawdown: p.maxDrawdown ?? BROKEN,
        contracts: p.contracts != null ? contracts(p.contracts) : BROKEN,
      };
      if (p.consistency != null) rules.consistency = consistency(p.consistency);
      if ('dailyLoss' in p) rules.dailyLoss = p.dailyLoss;
      return { programName: pr.name, size: p.size, rules };
    }),
  );
}
async function extractTradersLaunch() {
  let pw;
  try {
    pw = await import('playwright');
  } catch {
    throw new Error('playwright not installed');
  }
  return tradersLaunchRules(await readTradersLaunchPage({ chromium: pw.chromium }));
}

/* ---- E8 Markets — playwright (configurateur « Configure Your Account ») ---- */
/**
 * One configurator detail panel, as innerText, into the rules it states — read
 * by scripts/lib/firms/e8.mjs, from the CHALLENGE RULES section only.
 * A row the panel does not carry is left unemitted (manual), never guessed:
 * their Signature cards stopped listing the contract limit in August 2026.
 * If the row comes back, it is read again — presence decides, not this comment.
 * A row that is there but unreadable is BROKEN.
 */
export function e8CardRules(text) {
  const p = parseE8Panel(text);
  const rules = {
    profitTarget: p.rules.profitTarget ?? BROKEN,
    maxDrawdown: p.rules.maxDrawdown ?? BROKEN,
    // Signature: no consistency in CHALLENGE RULES => None. Its 35% sits in
    // PERFORMANCE RULES (funded account), which the JSON does not carry.
    consistency: 'consistencyUnreadable' in p.rules ? BROKEN : consistency(p.rules.consistency),
    // dailyLoss never shown in CHALLENGE RULES => not emitted (manual, JSON null).
  };
  if ('contracts' in p.rules) rules.contracts = p.rules.contracts ?? BROKEN;
  return { programName: p.programName, size: p.size, rules };
}
async function extractE8() {
  let pw;
  try {
    pw = await import('playwright');
  } catch {
    throw new Error('playwright not installed');
  }
  const launch = process.env.PLAYWRIGHT_CHANNEL ? { channel: process.env.PLAYWRIGHT_CHANNEL } : {};
  const panels = await fetchE8Panels(pw, launch);
  plansFromPanels(panels); // throws if a panel does not show the tile that was clicked
  return panels.map(({ text }) => e8CardRules(text));
}

/* ---- Top One Futures — toponefutures.com, rendered server-side ---- */
/**
 * The cards as a visitor sees them (scripts/lib/firms/topone.mjs, the same reading as the price
 * sync, the page's own Elite Access script applied), into the rules of the phase the JSON keeps:
 * the « Evaluation rules » face of Elite Daily / Elite Access, the « Funded rules » face of the
 * instant accounts. Every card has both faces since Aug 2026; « Consistency on Eval: None! » on
 * Elite Access is the evaluation (its 40% is funded only, carried by the site's funded rules).
 * A row a card no longer carries is BROKEN, except the two it never had:
 *   - profitTarget on an account without evaluation (Instant Sim Funded, Ignite: card.type
 *     'instant', JSON null);
 *   - maxDrawdown on Elite Access: its evaluation face prints the drawdown mode, not the amount
 *     (help.toponefutures.com, hand-maintained).
 */
export function topOneRules(cards) {
  const read = (v, norm) => (v == null ? BROKEN : norm(v));
  const amount = (v) => (/^none!?$/i.test(String(v).trim()) ? null : money(v) ?? BROKEN);
  return cards.map((card) => {
    const r = topOneCardRules(card);
    const rules = {
      dailyLoss: read(r.dailyLoss, amount),
      consistency: read(r.consistency, consistency),
      contracts: read(r.contracts, (v) => contracts(v) ?? BROKEN),
    };
    if (card.type !== 'instant') rules.profitTarget = read(r.profitTarget, amount);
    if (card.programName !== 'Elite Access') rules.maxDrawdown = read(r.maxDrawdown, amount);
    return { programName: card.programName, size: card.size, rules };
  });
}
async function extractTopOne() {
  return topOneRules(await fetchTopOneCards(fetchText));
}

/* ---- BluSky — l'API du checkout, recoupee par la page des plans de blusky.pro ---- */
/**
 * The same reading as the price sync (scripts/lib/firms/blusky.mjs): the first phase of each
 * checkout product. Where BluSky's own pages disagree (checkout vs the blusky.pro plans table, or
 * a checkout daily loss above the max drawdown that the help center calls « None »), the field is
 * not emitted: skipped, never a drift, the JSON keeps its value, and the log says which pages
 * say what (« sources BluSky en desaccord »).
 */
async function extractBluSky() {
  const { rules, notes } = await fetchBluSky();
  for (const n of notes) console.log(`  note: blusky: ${n}`);
  return rules;
}

const EXTRACTORS = {
  'traders-launch': extractTradersLaunch,
  'e8-markets': extractE8,
  'top-one-futures': extractTopOne,
  blusky: extractBluSky,
};

// Human-readable reason for the fields we knowingly do not auto-verify.
function skipReason(firmId, programName, field) {
  if (firmId === 'top-one-futures' && field === 'profitTarget') return 'instant accounts have no profit target (JSON null)';
  if (firmId === 'top-one-futures' && field === 'maxDrawdown')
    return 'Elite Access card shows the evaluation drawdown mode, not its amount (help article, manual)';
  if (firmId === 'traders-launch' && field === 'dailyLoss') return 'not stated for Premium / Legacy NYC (manual)';
  if (firmId === 'e8-markets' && field === 'dailyLoss') return 'never shown on E8 cards (manual null)';
  if (firmId === 'e8-markets' && field === 'contracts')
    return 'their cards stopped listing the contract limit (manual)';
  // The BluSky reader leaves a field out only where the firm's own pages disagree (log: the detail).
  if (firmId === 'blusky') return 'sources BluSky en désaccord (checkout / blusky.pro / help center), JSON kept — see the log';
  return 'not published on buy-screen (manual)';
}

/* ------------------------------------------------------------------ */
/* Compare engine                                                       */
/* ------------------------------------------------------------------ */

// Rules do not move daily; prices do. A firm whose rules were read by hand on a
// rendered page carries `rulesCheckedAt`, and an unreadable extractor for that
// firm is then a note with an age, not a broken scraper — until the reading gets
// old enough to be worth redoing.
const HAND_CHECK_VALID_DAYS = 45;

export function handCheck(firm, today) {
  const at = firm.rulesCheckedAt;
  if (!at) return null;
  const days = Math.floor((Date.parse(today) - Date.parse(at)) / 86400000);
  if (!Number.isFinite(days)) return { at, days: null, expired: true };
  // A stamp can read one day ahead: it is written in local time, this runs in UTC.
  return { at, days: Math.max(0, days), expired: days > HAND_CHECK_VALID_DAYS };
}

async function runChecks(data, only, today = new Date().toISOString().slice(0, 10)) {
  const drifts = [];
  const broken = [];
  const skips = [];

  for (const firm of data.firms) {
    if (only && firm.id !== only) continue;
    const extractor = EXTRACTORS[firm.id];
    if (!extractor) {
      broken.push({ firm: firm.name, program: '(all)', size: null, field: '(firm)', detail: 'no extractor defined' });
      continue;
    }
    const hand = handCheck(firm, today);
    let plans;
    try {
      plans = await extractor();
    } catch (e) {
      if (hand && !hand.expired) {
        skips.push({ firm: firm.name, program: '(all)', size: null, field: '(firm)',
          reason: `read by hand on ${hand.at} (${hand.days}d ago), site unreadable today: ${e.message}` });
        continue;
      }
      broken.push({ firm: firm.name, program: '(all)', size: null, field: '(firm)',
        detail: `extractor failed: ${e.message}` + (hand ? ` — and the hand check of ${hand.at} is over ${HAND_CHECK_VALID_DAYS}d old` : '') });
      continue;
    }
    if (firm.stale) console.log(`  note: ${firm.id} is stale:true (price sync) — rules still checked below`);

    for (const program of firm.programs) {
      for (const plan of program.plans) {
        const match = plans.find((p) => p.programName === program.name && p.size === plan.size);
        if (!match) {
          broken.push({ firm: firm.name, program: program.name, size: plan.size, field: '(plan)', detail: 'plan not returned by the extractor' });
          continue;
        }
        for (const field of FIELDS) {
          const rv = match.rules[field];
          if (rv === undefined) {
            skips.push({ firm: firm.name, program: program.name, size: plan.size, field, reason: skipReason(firm.id, program.name, field) });
            continue;
          }
          if (rv === BROKEN || (rv !== null && typeof rv === 'object' && typeof rv.broken === 'string')) {
            const detail = rv === BROKEN ? 'field present on site but unreadable' : rv.broken;
            broken.push({ firm: firm.name, program: program.name, size: plan.size, field, detail });
            continue;
          }
          if (!fieldEqual(field, plan[field], rv)) {
            drifts.push({ firm: firm.name, program: program.name, size: plan.size, field, ours: show(field, plan[field]), site: show(field, rv) });
          }
        }
      }
    }
  }
  return { drifts, broken, skips };
}

/* ------------------------------------------------------------------ */
/* Reporting                                                            */
/* ------------------------------------------------------------------ */

function buildReport({ drifts, broken, skips }) {
  const L = [];
  L.push('# prop-firms rule-drift check');
  L.push('');
  L.push(`- REAL DRIFTS (our JSON may be stale): **${drifts.length}**`);
  L.push(`- SCRAPER BROKEN (fix the extractor, not the data): **${broken.length}**`);
  L.push(`- skipped fields (manual-only, not auto-verified): ${skips.length}`);
  L.push('');

  if (drifts.length) {
    L.push('## ⚠️ REAL DRIFTS');
    L.push('| firm | program | size | field | ours | site |');
    L.push('|---|---|---|---|---|---|');
    for (const d of drifts) L.push(`| ${d.firm} | ${d.program} | ${d.size / 1000}k | ${d.field} | ${d.ours} | ${d.site} |`);
    L.push('');
  } else {
    L.push('## ✅ No real drift — every auto-verified rule matches the JSON.');
    L.push('');
  }

  if (broken.length) {
    L.push('## 🔧 SCRAPER BROKEN');
    L.push('| firm | program | size | field | detail |');
    L.push('|---|---|---|---|---|');
    for (const b of broken) L.push(`| ${b.firm} | ${b.program} | ${b.size == null ? '-' : b.size / 1000 + 'k'} | ${b.field} | ${b.detail} |`);
    L.push('');
  }

  if (skips.length) {
    // Collapse the per-plan skips into one row per firm/field.
    const seen = new Map();
    for (const s of skips) {
      const key = `${s.firm} · ${s.field}`;
      if (!seen.has(key)) seen.set(key, s.reason);
    }
    L.push('## ⏭️ Skipped (manual-only, logged)');
    L.push('| firm · field | reason |');
    L.push('|---|---|');
    for (const [k, reason] of seen) L.push(`| ${k} | ${reason} |`);
    L.push('');
  }
  return L.join('\n');
}

/* Discord alert — DISABLED for now. Wire the real webhook here later in one line:
 *   await fetch(process.env.DISCORD_WEBHOOK, { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ content: report }) });
 */
async function postAlert(report) {
  // TODO: activer Discord canal HEALTH via process.env.DISCORD_WEBHOOK
  console.log('[rule-drift] Discord alert disabled');
}

/* ------------------------------------------------------------------ */

async function main() {
  const selfTest = process.argv.includes('--self-test');
  const data = JSON.parse(fs.readFileSync(DATA_URL, 'utf8'));

  if (selfTest) {
    // Inject a fake truth on a known, reliably-scraped plan (Traders Launch
    // Premium 100k profitTarget -> 99999) WITHOUT writing the file, and prove the
    // engine classifies it as a REAL DRIFT.
    const prog = data.firms.find((f) => f.id === 'traders-launch').programs.find((p) => p.name === 'Premium');
    const plan = prog.plans.find((p) => p.size === 100000);
    const original = plan.profitTarget;
    plan.profitTarget = 99999;
    console.log(`[self-test] injected fake Traders Launch Premium 100k profitTarget: ${original} -> 99999 (in memory only)`);
    const { drifts } = await runChecks(data, 'traders-launch');
    const hit = drifts.find(
      (d) => d.firm === 'Traders Launch' && d.program === 'Premium' && d.size === 100000 && d.field === 'profitTarget',
    );
    console.log('\n[self-test] drifts detected:', drifts.length);
    for (const d of drifts) console.log(`  DRIFT ${d.firm}/${d.program}/${d.size / 1000}k ${d.field}: ours=${d.ours} site=${d.site}`);
    if (hit && hit.site === String(original)) {
      console.log(`\n[self-test] PASS — injected value classified as REAL DRIFT (ours=99999, site=${original}).`);
    } else {
      console.log('\n[self-test] FAIL — injected drift was not detected/classified correctly.');
    }
    return;
  }

  console.log('[rule-drift] reading live sites (rules only, never writes the JSON)…');
  const result = await runChecks(data);
  const report = buildReport(result);
  console.log('\n' + report);

  if (process.env.GITHUB_STEP_SUMMARY) {
    try {
      fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, '\n' + report + '\n');
      console.log('\n[rule-drift] report appended to GITHUB_STEP_SUMMARY');
    } catch (e) {
      console.log(`[rule-drift] could not write GITHUB_STEP_SUMMARY: ${e.message}`);
    }
  }

  if (result.drifts.length) await postAlert(report);
}

// Importable for tests without running the live check.
if (process.argv[1] && process.argv[1].endsWith('check-rule-drift.mjs')) {
  main().catch((e) => {
    console.error(`[rule-drift] unexpected error (ignored, exit 0): ${e.stack || e.message}`);
  });
}
