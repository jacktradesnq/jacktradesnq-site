// Futures firms turned into FirmView (partner cards) and CompareRow (the comparator).
// - public/data/prop-firms.json: partner firms, scraped daily by scripts/scrape-prop-firms.mjs.
// - public/data/compare-extra-firms.json: firms with their own scraper or none (Angelo,
//   01/11/2026). Same shape plus "affiliate" and "code": Lucid Trading, not a partner
//   ("affiliate": false, comparator only, its site), "code" = its public code; Tradeify, a partner
//   since 19/11/2026 ("affiliate": true, comparator and a card, /go/ link), "code" = JackTNQ, the
//   code Angelo was given there. Once their promo.ends passes, the discounted prices go, and the
//   code of a non-partner with them (firmAt in lib/promo-ends.mjs, judged by the shared clock of
//   promo-clock.ts); Tradeify's prices and end date are read again every day by
//   scripts/scrape-tradeify.mjs.

import rawData from '@/public/data/prop-firms.json';
import rawExtra from '@/public/data/compare-extra-firms.json';
import { goHref } from '@/lib/go-links';
import { firstNumber } from '@/lib/compare-order.mjs';
import { endMs, firmAt, promoEnds } from '@/lib/promo-ends.mjs';
import { consistencyPct, hasConsistency, type PayoutRules } from '@/lib/best-deals.mjs';
import { money, sizeLabel } from './shared';
import {
  cellVal, cheapest, humanDate, pillValue, textVal,
  type CompareRow, type FirmView, type Funded, type Pill, type Val, offerOf,
} from './firm-view';
import codesMd from '@/content/prop-firms/codes.md';
import { parseCodes } from '@/lib/firm-codes.mjs';

// Affiliate code applied on every firm link.
const CODE = 'JTNQ';

type DdType = 'EOD' | 'EOD Trailing' | 'Intraday' | 'Static';
type Plan = {
  size: number;
  price: number;
  originalPrice?: number | null;
  // A rule the firm's card does not state has no key (scripts/lib/catalog-sync.mjs: a plan the
  // daily sync creates carries only what the page says): its cell reads « — », never a guess.
  profitTarget?: number | null;
  maxDrawdown?: number;
  ddType?: DdType;
  dailyLoss?: number | null;
  dailyLossSoft?: boolean;
  // The same account also sold without a daily loss limit, its price in the note (Tradeify Inter
  // Miami, « DLL Type None »): the Daily loss limit filter shows it under With and Without
  // (CLAUDE.md, 01/11/2026: « un plan vendu avec et sans passe les deux »).
  alsoWithoutDailyLoss?: boolean;
  // A rule no source publishes has no key: inventing a value would be worse than saying so.
  consistency?: string;
  fundedConsistency?: string; // only where one size differs from its program (BluSky Propel 300K)
  // « Days to Pass: 3 minimum » where the firm's card prints it (Traders Launch).
  minDays?: number;
  contracts: string;
  // 0: the firm says there is none.
  activationFee?: number | null;
  // One product live at several prices at once: the cheapest is shown, and said.
  priceAmbiguous?: boolean;
  // What qualifies the price, written by the source (Legacy NYC hours, the split the
  // price is for). A plan cheaper for a stated reason carries that reason.
  note?: string;
  // The same account sold at other profit splits, list prices: {"60": 119, "90": 169}.
  splitPrices?: Record<string, number>;
  // What it takes to be paid the first time once funded, read by the Best deals ranking only
  // (lib/best-deals.mjs, PayoutRules). Never shown.
  payoutRules?: PayoutRules;
};
// The optional program fields feed the comparator's columns (Angelo, 01/11/2026). Absent:
// the column falls back on what the page already knows (firm split, funded rules below),
// else stays empty. Never filled in by guess.
type Program = {
  name: string;
  type: 'eval' | 'instant';
  priceType: 'one-time' | 'monthly';
  promoCode?: string;
  promoLabel?: string;
  steps?: 1 | 2 | 'instant';
  split?: string;
  payoutFrequency?: string;
  maxPayout?: string;
  minPayout?: string;
  evalConsistency?: string;
  fundedConsistency?: string;
  plans: Plan[];
};
type Firm = {
  id: string;
  name: string;
  split: string;
  payout: string;
  promo: { label: string; code: string; ends?: string } | null;
  code?: string | null;
  codeDiscountPct?: number;
  url: string;
  lastChecked: string;
  stale: boolean;
  // compare-extra-firms.json only: false, not a partner; true, a partner shown in the
  // comparator only (Tradeify, code JackTNQ).
  affiliate?: boolean;
  programs: Program[];
};
type PropData = { generatedAt: string; firms: Firm[] };

const DATA = rawData as unknown as PropData;
// Empty until filled ({ "generatedAt": "", "firms": [] }): nothing extra is shown.
const EXTRA = rawExtra as unknown as PropData;

const FIRM_LOGOS: Record<string, string> = {
  'traders-launch': '/logos/traders-launch.png',
  'e8-markets': '/logos/e8-markets.svg',
  blusky: '/logos/blusky.svg',
  // Icône officielle du site de Tradeify (favicon 512x512 de tradeify.co, réduite à 128 px), 19/11/2026.
  tradeify: '/logos/tradeify.png',
  // Partenaire à nouveau depuis le 23/11/2026 : le logo publié jusqu'au 27/09/2026 (d0ddfad^).
  'top-one-futures': '/logos/top-one-futures.png',
};

const DD_LABEL: Record<DdType, string> = {
  EOD: 'No trail',
  'EOD Trailing': 'EOD Trail',
  Intraday: 'Intraday Trail',
  Static: 'Static',
};
const DD_TITLE: Record<DdType, string> = {
  EOD: 'Static drawdown — fixed loss limit from your starting balance',
  'EOD Trailing': 'Trailing drawdown — the limit follows your end-of-day balance highs',
  Intraday: 'Trailing drawdown — the limit follows your equity in real time',
  // Traders Launch Static cards, read 21/10/2026: « static — Does not trail ».
  Static: 'Static drawdown — fixed loss limit, does not trail',
};

// A program-level promo wins, otherwise the firm-level promo.
function promoFor(firm: Firm, program: Program): { code: string | null; title: string } {
  const code = program.promoCode ?? firm.promo?.code ?? null;
  const label = program.promoLabel ?? firm.promo?.label ?? null;
  const ends = program.promoCode ? undefined : firm.promo?.ends;
  return { code, title: [label, ends ? `ends ${ends}` : null].filter(Boolean).join(' — ') };
}

// Code on the firm's chip: an explicit firm-level code wins (E8's tracking id), firms
// without the field use Angelo's code, code:null falls back to the firm's public code.
const chipCode = (firm: Firm, promoCode: string | null) => (firm.code === undefined ? CODE : firm.code ?? promoCode);

// content/prop-firms/codes.md decides what the page prints: « firm = link » means nothing to
// type, the link carries the discount, so no code chip (Traders Launch: « Mettre JTNQ la
// ferait taper un code qui n'existe pas chez eux »). Same file the promo feed reads.
const CODES: Record<string, string> = parseCodes(codesMd);
const discountViaLink = (firmId: string) => CODES[firmId]?.toLowerCase() === 'link';

// Price paid through Angelo's link/code. His permanent code discount (Traders Launch
// -20% since 21/10/2026, was 15%) only applies when the firm shows no public promo (originalPrice == null) —
// public promos already discount `price`. Same arithmetic as scripts/lib/promo-analysis.mjs.
function effectivePrice(firm: Firm, plan: Plan): { now: number; was: number | null; viaCode: boolean } {
  if (firm.codeDiscountPct != null && plan.originalPrice == null) {
    return { now: plan.price * (1 - firm.codeDiscountPct / 100), was: plan.price, viaCode: true };
  }
  return { now: plan.price, was: plan.originalPrice ?? null, viaCode: false };
}

// Funded rules per program, read on each firm's own help pages on 12/10/2026. Winning
// days always written as a figure or "None" (Angelo, 12/10/2026: « tu mets le chiffre, si y
// a pas tu mets none »).
// E8 (helpfutures.e8markets.com, articles « E8 Signature » and « E8 Zero (Starter and
// Max) »): Signature « Minimum profitable days between each payout: 5 (does not apply for
// first payout) », a profitable day being +0.3% closed PnL, buffer the size of the EOD
// drawdown, 4 payouts per account; Zero « No consistency rules / No minimum profitable days
// / Payout frequency: You can request it every day! », 4 payouts per account.
// Traders Launch (traderslaunch.com/faq): no minimum days before a payout, account above
// +1% profit, no consistency once Simfunded, a buffer to build before the first payout.
// E8 re-checked on its checkout and configurator on 12/10/2026: Signature has a 35% best-day
// rule and a 2% soft daily pause once funded only, and per-payout caps by size; Zero splits
// 80% or 100% (paid option), funded contracts start lower and scale with locked profit.
// No « Winning days: None » where the payout pace is written (Angelo, 22/10/2026 : « si c écrit daily
// payout c bon »).
const E8_ZERO_PILLS: Pill[] = [
  { label: 'Consistency', value: 'None' },
  { label: 'Payout request', value: 'Every day' },
  { label: 'Minimum payout', value: '$100' },
  { label: 'Profit split', value: '80% (100% option)' },
  { label: 'Payouts per account', value: '4, then a free challenge' },
];
const E8_ZERO_CONTRACTS = { 25000: '1 → 2 → 3', 50000: '2 → 3 → 5', 100000: '3 → 5 → 8', 200000: '4 → 7 → 10' };
// traderslaunch.com/faq read 28/11/2026, which contradicts the cards read 21/10/2026
// (« up to 15 minis », « 1 trade a week », « eligible for scaling »):
// « Place at least one trade in any 7 days in a row, on every account »,
// « You can have up to 5 live futures accounts at a time, counting evaluations and funded accounts together »,
// « When your total payouts reach $100,000, your next request pauses for a review of up to 5 business days ».
const TL_ACCOUNT_PILLS: Pill[] = [
  { label: 'Activity', value: 'At least 1 trade in any 7 days' },
  { label: 'Live accounts', value: 'Up to 5 at a time, evaluations included' },
  { label: 'At $100K paid out', value: 'Next request pauses for a review of up to 5 business days' },
];
// Daily payouts are in the firm line, so no « Winning days: None » (Angelo, 22/10/2026 : « si on a préicser
// que c " daily payout " alors oui on enleve le winnoing day »).
const TL_PILLS: Pill[] = [
  { label: 'Consistency', value: 'None' },
  { label: 'Payout from', value: '+1% profit' },
  { label: 'Payout cap', value: 'None' },
  { label: 'Drawdown', value: 'Locks at start balance, payouts don\'t lower it' },
  // traderslaunch.com/faq read 28/11/2026: « Your starting size is your limit; it does not grow over time. »
  // Cards the same day: « that is your fixed limit. » (the 21/10 cards said « up to 15 minis »).
  { label: 'Contracts', value: 'Fixed at the starting size' },
  ...TL_ACCOUNT_PILLS,
];
// Traders Launch Static, its cards and « Static Accounts FAQ » on traderslaunch.com read
// 21/10/2026: « No consistency rule » once sim funded, « No buffer to build », « $200 minimum
// withdrawal, measured on profit before your split », and on 60% / 80% « positions are
// auto-flattened » at the daily earnings limit ($1,000 / $2,000 / $4,000); « The 90% option
// has unlimited daily earnings once SimFunded »; minimum payout « $200 of trading profit [...]
// measured before your split: $120 to you at 60%, $160 at 80%, or $180 at 90% ».
const TL_STATIC_PILLS: Pill[] = [
  { label: 'Consistency', value: 'None' },
  // Angelo, 22/10/2026 : « met " no buffer required " ».
  { label: 'No buffer required' },
  { label: 'Minimum payout', value: '$200 profit before your split ($120 / $160 / $180 to you at 60 / 80 / 90%)' },
  { label: 'Daily earnings cap', value: 'Positions flattened at the cap on 60% and 80%, none on 90%' },
  ...TL_ACCOUNT_PILLS,
];
// Drop « Rapid » (« Drop #3: Rapid »), its FAQ on traderslaunch.com/early-access read 28/11/2026: « No consistency
// rule and no minimum trading days, in the evaluation or once sim funded », « Withdraw eligible profit above
// $25,600, $250 minimum, before your split », « You can request one payout every 24 hours across all your
// accounts », « Your split is applied to each payout: $150 at 60%, $200 at 80% or $225 at 90% on a $250 payout », « On 60%, 80% or 90% sim funded accounts, when daily profit including open positions goes above
// $1,000, positions are closed and trading stops for the day », « Once sim funded: $500 end-of-day trailing
// drawdown that stops trailing at $25,100 », « a withdrawal locks your max drawdown at $25,100 ». Replaces the
// TL Drop #2 terms (read 26/10/2026), that drop having ended (« Oct 26 – Oct 30, 2026 Ended »).
// Only shown on the drop they were read on (DROP_TERMS_FOR); the guet des firmes checks these
// sentences every day (content/prop-firms/funded-sources.json).
const TL_RAPID_PILLS: Pill[] = [
  { label: 'Consistency', value: 'None' },
  { label: 'No minimum trading days' },
  { label: 'Withdraw', value: 'Everything above $25,600' },
  { label: 'Minimum payout', value: '$250 before your split ($150 / $200 / $225 to you at 60 / 80 / 90%)' },
  { label: 'Payout request', value: 'One every 24 hours, across all your accounts' },
  { label: 'Daily trading stop', value: 'Positions closed above $1,000 profit in the day' },
  { label: 'Drawdown', value: '$500 end-of-day trailing, stops at $25,100; a withdrawal locks it there' },
];
// « Drop #4 », its FAQ on traderslaunch.com/early-access read 02/12/2026: « No consistency rule and no
// minimum trading days, in the evaluation or once sim funded », « Withdraw everything above $26,000, $500
// minimum, before your split, one payout request every 24 hours per trader », « Your split is applied to each
// payout: $300 at 60%, $400 at 80% or $450 at 90% on a $500 payout », « when daily profit including
// open positions goes above $2,000, positions are closed and trading stops for the day », « Once sim funded:
// $1,000 end-of-day trailing drawdown that stops trailing at $25,100 », « a withdrawal locks your max
// drawdown at $25,100 ».
const TL_DROP4_PILLS: Pill[] = [
  { label: 'Consistency', value: 'None' },
  { label: 'No minimum trading days' },
  { label: 'Withdraw', value: 'Everything above $26,000' },
  { label: 'Minimum payout', value: '$500 before your split ($300 / $400 / $450 to you at 60 / 80 / 90%)' },
  { label: 'Payout request', value: 'One every 24 hours per trader' },
  { label: 'Daily trading stop', value: 'Positions closed above $2,000 profit in the day' },
  { label: 'Drawdown', value: '$1,000 end-of-day trailing, stops at $25,100; a withdrawal locks it there' },
];
// The drop each set of terms was read on: the name its cards carry, first words of its plan notes. The
// program is « Drop » when that drop is sold alone, its section title when two are on sale.
const DROP_TERMS_FOR: Record<string, string> = { 'Drop #3: Rapid': 'Rapid.', 'Drop #4': 'Drop #4.' };
// BluSky, help.blusky.pro read 27/10/2026. Launch and Propel (« Launch plans phases, rules
// and costs », « Propel plans… », « Sim Funded Accounts Rules »): after the evaluation a Buffer
// phase with its own target and 34% consistency (21% on Propel 300K), then Sim Funded;
// « Minimum payout request: $500 », « at least $500 in new profit » between requests, « Sim
// Funded payout caps operate on a rolling 7-day basis », « Stop trading for the day after
// reaching $5,000 in daily profit » / « for the week after reaching $10,000 », « Before
// exceeding $10,000 in total profit per account, you must open a Support Review Ticket ».
// Daily payouts are in the firm line (Angelo, 22/10/2026: no « Winning days » then).
const BLUSKY_SFA_PILLS: Pill[] = [
  { label: 'Buffer phase', value: 'A second target after the evaluation, 34% consistency (21% on 300K)' },
  { label: 'Minimum payout', value: '$500' },
  { label: 'Between payouts', value: '$500 of new profit' },
  { label: 'Profit stop', value: '$5,000 a day, $10,000 a week' },
  { label: 'At $10,000 total profit', value: 'Review ticket before going further' },
];
const BLUSKY_CAP = 'Payout cap, rolling 7 days';
// Orbit (« Orbit plans: two phases, faster payouts »): « A 40% consistency rule applies while Sim
// Funded, and payouts become available every three trading days once your balance is above the
// threshold », payout minimum $500, funded contracts per size. The checkout banner says the
// same: « Payouts every 3 days in SFA ».
const BLUSKY_ORBIT_PILLS: Pill[] = [
  { label: 'Consistency', value: '40%' },
  { label: 'Payout request', value: 'Every 3 trading days' },
  { label: 'Minimum payout', value: '$500' },
];
// Direct 2 Funded and Instant Sim Funded (« Instant Funding: Direct to Funded and Instant Sim
// Funded »): « Payouts are available every day, Monday to Friday, on any balance above $53,000,
// up to $2,500 in any 7-day window »; Direct to Funded « payouts on balance above $3,500 »,
// weekly cap $3,000.
const bluskyInstant = (above: string, cap: string): Funded => ({
  pills: [
    { label: 'Payouts from', value: `Balance above ${above}` },
    { label: 'Payout cap', value: `${cap} in any 7 days` },
    { label: 'Minimum payout', value: '$500' },
  ],
  rows: [],
});
// Top One Futures, read 23/11/2026. Each card of toponefutures.com has a « Funded rules » face:
// Elite Daily « Payout Frequency Daily! », « Consistency None! », « Max Drawdown (EOD) » $1,000 /
// $2,000 / $2,500 / $3,500, « Daily Loss Limit » as in the evaluation; Elite Access « Payout Frequency
// 5 Days », « Consistency 40% », « Max Drawdown » $1,000 / $2,000 / $3,000 / $3,500, « Drawdown Mode
// EOD » and « Daily Loss Limit » $500 / $1,000 / $1,250 / $1,750 with the card's switches on their
// default (EOD, Standard); Instant Sim Funded « 5 Day Payouts » on the card. help.toponefutures.com:
// « Elite Daily V2 – Overview » (« Minimum Payout $500 », « Max Payout Per Request » $750 / $1,000 /
// $1,500 / $2,250), « Elite ACCESS Static – Payout Requirements » (« Profitable days needed 5 », « Min
// profit for a day to count » $200 / $250 / $300 / $350, « Minimum payout $500 », « Maximum payout per
// request » $1,000 / $1,500 / $2,000 / $2,500), « Overview of the Instant Sim Funded Program » (rules
// for accounts bought since 27/07/2026, « Max per payout » $1,000 / $2,000 / $2,500 / $3,000; profit target per payout « 6% » then
// « 5% » then « 4% »), « Ignite Accounts Overview » (« Max per payout » $500 / $1,000 / $1,500 / $2,000,
// « Minimum payout: $250 », « Profit target per payout (5%) »).
const TOP_ONE_CAP = 'Payout cap per request';
const FUNDED: Record<string, Record<string, Funded>> = {
  'top-one-futures': {
    'Elite Daily': {
      pills: [
        { label: 'Payout request', value: 'Daily' },
        { label: 'Consistency', value: 'None' },
        { label: 'Minimum payout', value: '$500' },
      ],
      rows: [
        { label: 'Funded max drawdown', bySize: { 25000: '$1,000', 50000: '$2,000', 100000: '$2,500', 150000: '$3,500' } },
        { label: 'Funded daily loss limit', bySize: { 25000: '$500', 50000: '$1,000', 100000: '$1,250', 150000: '$1,750' } },
        { label: TOP_ONE_CAP, bySize: { 25000: '$750', 50000: '$1,000', 100000: '$1,500', 150000: '$2,250' } },
      ],
    },
    'Elite Access': {
      pills: [
        { label: 'Payout request', value: '5 Days (5 profitable days of $200 / $250 / $300 / $350)' },
        { label: 'Consistency', value: '40%' },
        { label: 'Minimum payout', value: '$500' },
        { label: 'Funded drawdown', value: 'EOD' },
      ],
      rows: [
        { label: 'Funded max drawdown', bySize: { 25000: '$1,000', 50000: '$2,000', 100000: '$3,000', 150000: '$3,500' } },
        { label: 'Funded daily loss limit', bySize: { 25000: '$500', 50000: '$1,000', 100000: '$1,250', 150000: '$1,750' } },
        { label: TOP_ONE_CAP, bySize: { 25000: '$1,000', 50000: '$1,500', 100000: '$2,000', 150000: '$2,500' } },
      ],
    },
    'Instant Sim Funded': {
      pills: [
        { label: 'Payout request', value: '5 Day Payouts' },
        { label: 'Profit per payout', value: '6%, then 5%, then 4%' },
      ],
      rows: [{ label: TOP_ONE_CAP, bySize: { 25000: '$1,000', 50000: '$2,000', 100000: '$2,500', 150000: '$3,000' } }],
    },
    Ignite: {
      pills: [
        { label: 'Minimum payout', value: '$250' },
        { label: 'Profit per payout', value: '5%' },
      ],
      rows: [{ label: TOP_ONE_CAP, bySize: { 25000: '$500', 50000: '$1,000', 100000: '$1,500', 150000: '$2,000' } }],
    },
  },
  'e8-markets': {
    'E8 Signature Futures': {
      pills: [
        { label: 'Winning days', value: 'None for the 1st payout, then 5 between payouts (day ≥ +0.3%)' },
        { label: 'Consistency', value: '35% best day' },
        { label: 'Daily pause', value: '2%, soft: trading stops for the day' },
        { label: 'Minimum payout', value: '$100' },
        { label: 'Payouts per account', value: '4, then a free challenge' },
      ],
      rows: [
        { label: 'Daily pause', bySize: { 25000: '$500', 50000: '$1,000', 100000: '$2,000', 150000: '$3,000' } },
        // Buffer of the 1st payout, helpfutures.e8markets.com/en/articles/11940573, read 28/11/2026,
        // table « Balance requirement for first and second payout requests », column Buffer:
        // $1,000 / $2,000 / $3,000 / $4,500. « same size as your EOD Dynamic Drawdown » matches
        // 25K, 50K and 100K. On 150K that column says $4,500, while article 11755943 lists an
        // EOD of $4,000 and the configurator (28/11/2026) lists $3,990.
        { label: 'Buffer', bySize: { 25000: '$1,000', 50000: '$2,000', 100000: '$3,000', 150000: '$4,500' } },
        {
          label: 'Payout caps 1 / 2 / 3 / 4',
          bySize: {
            25000: '$1,000 / 1,000 / 1,250 / 1,250',
            50000: '$1,250 / 1,250 / 2,000 / 2,000',
            100000: '$2,000 / 2,000 / 3,000 / 3,000',
            150000: '$3,000 / 3,000 / 3,500 / 3,500',
          },
        },
      ],
    },
    'E8 Zero MAX Futures': {
      pills: E8_ZERO_PILLS,
      rows: [
        { label: 'Payout cap', bySize: { 25000: '$1,500', 50000: '$3,000', 100000: '$5,000', 200000: '$7,000' } },
        { label: 'Funded contracts (minis)', bySize: E8_ZERO_CONTRACTS },
      ],
    },
    'E8 Zero Starter Futures': {
      pills: E8_ZERO_PILLS,
      rows: [{ label: 'Payout cap', bySize: { 25000: '$600', 50000: '$1,000', 100000: '$1,500', 150000: '$2,000' } }],
    },
  },
  'traders-launch': {
    Premium: {
      pills: TL_PILLS,
      rows: [{ label: 'Buffer before 1st payout', bySize: { 100000: '$1,000', 200000: '$2,000', 300000: '$3,000' } }],
    },
    Static: {
      pills: TL_STATIC_PILLS,
      rows: [
        {
          label: 'Daily earnings cap, 60% / 80% split',
          bySize: { 25000: '$1,000', 50000: '$2,000', 100000: '$4,000' },
        },
      ],
    },
    'Legacy NYC': {
      pills: TL_PILLS,
      rows: [{ label: 'Buffer before 1st payout', bySize: { 100000: '$1,000', 200000: '$1,000', 300000: '$2,000' } }],
    },
    'Drop #3: Rapid': { pills: TL_RAPID_PILLS, rows: [] },
    'Drop #4': { pills: TL_DROP4_PILLS, rows: [] },
  },
  blusky: {
    Launch: {
      pills: BLUSKY_SFA_PILLS,
      rows: [
        { label: 'Buffer target', bySize: { 50000: '$3,000', 100000: '$3,500', 200000: '$3,000' } },
        { label: BLUSKY_CAP, bySize: { 50000: '$2,500', 100000: '$3,000', 200000: '$2,500' } },
      ],
    },
    Propel: {
      pills: BLUSKY_SFA_PILLS,
      rows: [
        {
          label: 'Buffer target',
          bySize: { 25000: '$1,500', 50000: '$3,000', 100000: '$3,500', 150000: '$2,000', 200000: '$3,000', 300000: '$3,500' },
        },
        {
          label: BLUSKY_CAP,
          bySize: { 25000: '$1,500', 50000: '$2,500', 100000: '$3,000', 150000: '$1,500', 200000: '$2,500', 300000: '$3,000' },
        },
      ],
    },
    Orbit: {
      pills: BLUSKY_ORBIT_PILLS,
      rows: [
        { label: 'Payouts from', bySize: { 50000: '$52,000', 100000: '$103,000', 150000: '$154,500', 200000: '$203,000' } },
        { label: BLUSKY_CAP, bySize: { 50000: '$2,000', 100000: '$2,500', 150000: '$3,000', 200000: '$2,500' } },
        {
          label: 'Funded contracts',
          bySize: { 50000: '2 minis or 20 micros', 100000: '3 minis or 30 micros', 150000: '5 minis or 50 micros', 200000: '3 minis or 30 micros' },
        },
      ],
    },
    'Direct 2 Funded': bluskyInstant('$3,500', '$3,000'),
    'Instant Funded': bluskyInstant('$53,000', '$2,500'),
  },
};

// Firms whose own pages say there is no activation fee. Traders Launch, traderslaunch.com/faq
// read 12/10/2026: « None. You pay the evaluation fee once. No activation fee when you pass ».
// E8, e8futures.com read 10/12/2026, on each account card: « Activation fee No Activation Fee ».
const NO_ACTIVATION_FEE = new Set(['traders-launch', 'e8-markets']);

// The other profit splits a firm sells each account at (scraped into plan.splitPrices:
// Traders Launch Premium 60%, Static 60% and 90%, Legacy NYC 55%), lowest first.
function otherSplits(plans: Plan[]): string[] {
  const keys = new Set(plans.flatMap((p) => Object.keys(p.splitPrices ?? {})));
  return [...keys].sort((a, b) => Number(a) - Number(b));
}

function fundedFor(firm: Firm, pr: Program): Funded | null {
  const by = FUNDED[firm.id];
  if (!by) return null;
  // A later drop has its own terms: the written ones only cover the drop they were read on.
  if (/^Drop\b/.test(pr.name)) {
    const read = Object.keys(DROP_TERMS_FOR).find((k) => pr.plans.every((pl) => pl.note?.startsWith(DROP_TERMS_FOR[k])));
    return read ? (by[read] ?? null) : null;
  }
  return by[pr.name] ?? null;
}

// Futures say Evaluation or Instant for every firm, Lucid and Tradeify included (Angelo,
// 01/11/2026: « lucid tradeify met evaluation »).
const stepsOf = (pr: Program) => (pr.type === 'instant' || pr.steps === 'instant' ? 'Instant' : 'Evaluation');

// BluSky's instant accounts write their own split in the plan note (« Profit split 50% for 30
// trading days, then 80%. »), not the firm's 90%.
const NOTE_SPLIT = /^Profit split ([^.]+)\./;

function splitVal(firm: Firm, pr: Program, plan: Plan): Val {
  const own = pr.split ?? NOTE_SPLIT.exec(plan.note ?? '')?.[1];
  if (own) return cellVal('split', own) as Val;
  // The price shown is the firm's main split; the others it sells the account at, in brackets.
  const others = Object.keys(plan.splitPrices ?? {}).sort((a, b) => Number(a) - Number(b));
  const text = others.length
    ? `${firm.split} (${others.map((s) => `${s}%`).join(', ')} option${others.length > 1 ? 's' : ''})`
    : firm.split;
  return cellVal('split', text, { sort: firstNumber(firm.split) }) as Val;
}

function maxPayout(pr: Program, funded: Funded | null, size: number): Val | undefined {
  if (pr.maxPayout) return cellVal('maxPayout', pr.maxPayout, { size });
  const row = funded?.rows.find((r) => /^Payout caps?\b/.test(r.label));
  const v = row?.bySize[size];
  if (row && v) return cellVal('maxPayout', v, { size, label: row.label });
  return cellVal('maxPayout', pillValue(funded, 'Payout cap'), { size });
}

function consistency(pr: Program, plan: Plan, funded: Funded | null): Record<'evalConsistency' | 'fundedConsistency', Val | undefined> {
  // An instant account has no evaluation: its rule is a funded one (Angelo, 10/12/2026: « on veut
  // differencier consistency eval et funded »).
  const instant = stepsOf(pr) === 'Instant';
  const ev = instant ? undefined : (pr.evalConsistency ?? plan.consistency);
  const fu = plan.fundedConsistency ?? pr.fundedConsistency ?? pillValue(funded, 'Consistency') ?? (instant ? plan.consistency : undefined);
  return {
    evalConsistency: cellVal('consistency', ev, { sort: firstNumber(ev) }),
    fundedConsistency: cellVal('consistency', fu, { sort: firstNumber(fu) }),
  };
}

// The firm's payout pace, « On demand » included (Angelo, 01/11/2026: « garde on demand payout,
// en fait ça se dit », which lifts his 12/10 « enlève le on demand payout »). Same word as the
// comparator's column.
const pace = (firm: Firm) => cellVal('payoutFreq', firm.payout)?.text;

function activation(firm: Firm, plan: Plan, firmHasFee: boolean): Val | undefined {
  const fee = plan.activationFee;
  if (fee != null && fee > 0) return { text: money(fee), sort: fee };
  // « No activation fee » where the firm writes it, or where another plan of the firm has one.
  if (fee === 0 || NO_ACTIVATION_FEE.has(firm.id) || firmHasFee) return { text: 'None', sort: 0, muted: true };
  return undefined;
}

type Link = Pick<CompareRow, 'href' | 'affiliate' | 'code'>;

function rowsOf(firm: Firm, link: Link): CompareRow[] {
  const firmHasFee = firm.programs.some((pr) => pr.plans.some((p) => (p.activationFee ?? 0) > 0));
  return firm.programs.flatMap((pr) => {
    const funded = fundedFor(firm, pr);
    // A firm not partnered with Angelo can run one public code per program.
    const rowCode = !link.affiliate && pr.promoCode ? { code: pr.promoCode, title: pr.promoLabel ?? 'The firm’s public code' } : link.code;
    return pr.plans.map((plan, i): CompareRow => {
      const price = effectivePrice(firm, plan);
      const steps = stepsOf(pr);
      // No profit target written on an instant account that has none (Angelo, 22/10/2026), nor where
      // no source states one (no key): « None » only where the firm says there is none (null).
      const target =
        plan.profitTarget != null
          ? { text: money(plan.profitTarget), sort: plan.profitTarget }
          : pr.type === 'instant' || !('profitTarget' in plan)
            ? undefined
            : textVal('None');
      return {
        key: `${firm.id}|${pr.name}|${plan.size}|${i}`,
        family: 'futures',
        firmId: firm.id,
        firmName: firm.name,
        logo: FIRM_LOGOS[firm.id] ?? null,
        program: pr.name,
        size: plan.size,
        steps,
        price: {
          kind: 'price',
          // A list price equal to the price paid (no code on sale) is not struck through.
          list: price.was ?? price.now,
          discounted: price.was != null && price.was > price.now ? price.now : null,
          alts: [],
          per: pr.priceType === 'monthly' ? '/month' : 'one-time',
          from: !!plan.priceAmbiguous,
        },
        cells: {
          size: { text: sizeLabel(plan.size), sort: plan.size },
          steps: { text: steps, sort: steps },
          activation: activation(firm, plan, firmHasFee),
          contracts: cellVal('contracts', plan.contracts),
          target,
          maxLoss: plan.maxDrawdown != null ? { text: money(plan.maxDrawdown), sort: plan.maxDrawdown } : undefined,
          lossType: plan.ddType
            ? {
                text: '',
                sort: DD_LABEL[plan.ddType],
                tag: {
                  label: DD_LABEL[plan.ddType],
                  title: DD_TITLE[plan.ddType],
                  accent: plan.ddType !== 'EOD' && plan.ddType !== 'Static',
                },
              }
            : undefined,
          split: splitVal(firm, pr, plan),
          maxPayout: maxPayout(pr, funded, plan.size),
          minPayout: cellVal('minPayout', pr.minPayout ?? pillValue(funded, 'Minimum payout'), { size: plan.size }),
          ...consistency(pr, plan, funded),
          payoutFreq: cellVal('payoutFreq', pr.payoutFrequency ?? pillValue(funded, 'Payout request') ?? pace(firm)),
        },
        lossType: plan.ddType ? DD_LABEL[plan.ddType] : null,
        // The scraper writes null where the firm says there is none, and leaves the key out where
        // no source says (scripts/lib/catalog-sync.mjs): not published.
        dailyLoss: !('dailyLoss' in plan)
          ? null
          : plan.dailyLoss != null && plan.dailyLoss > 0
            ? plan.alsoWithoutDailyLoss
              ? 'both'
              : 'with'
            : 'without',
        note: plan.note,
        ...link,
        code: rowCode,
      };
    });
  });
}

// A partner firm: its /go/ link, and code JTNQ unless codes.md says the link carries it.
function partnerLink(firm: Firm): Link {
  const promo = firm.programs.length ? promoFor(firm, firm.programs[0]) : { code: null, title: '' };
  const code = discountViaLink(firm.id) ? null : chipCode(firm, promo.code);
  return {
    href: goHref('prop-firms', firm.id),
    affiliate: true,
    code: code ? { code, title: promo.title || 'My affiliate code' } : null,
  };
}

// A firm of compare-extra-firms.json. Not a partner: its official site, its public code as
// written. A partner there ("affiliate": true, Tradeify since 19/11/2026, Angelo: « c officielle
// j'ai le code JackTNQ sur tradeify. donc mtn go changer dans mon site »): the code it prints
// (firm.code, the same as codes.md), never the firm's public code, and its /go/ link like the
// other partners (CLAUDE.md, 01/11/2026: « les affiliées gardent JTNQ et leurs liens /go/ »),
// which leads to its site (lib/go-links.ts: no tracking link given).
function extraLink(firm: Firm): Link {
  if (!firm.affiliate)
    return { href: firm.url, affiliate: false, code: firm.code ? { code: firm.code, title: 'The firm’s public code' } : null };
  const promo = firm.programs.length ? promoFor(firm, firm.programs[0]) : { title: '' };
  return {
    href: goHref('prop-firms', firm.id),
    affiliate: true,
    code: firm.code ? { code: firm.code, title: promo.title || 'My affiliate code' } : null,
  };
}

// `ownStale`: a firm of compare-extra-firms.json is read by its own scraper (scrape-tradeify.mjs),
// which marks it stale itself; prop-firms.json's sync date says nothing about it.
function firmView(firm: Firm, rows: CompareRow[], link: Link, ownStale = false): FirmView {
  const programs = firm.programs;
  const allPlans = programs.flatMap((p) => p.plans);
  const p = pace(firm);
  // The header gives the best split on sale (Angelo, 21/10/2026: « si y a une option 90% pk
  // tu mettrais pas a 90% »).
  const splits = otherSplits(allPlans);
  const topSplit = Math.max(parseFloat(firm.split) || 0, ...splits.map(Number));
  const splitText = splits.length ? `Up to ${topSplit}%` : firm.split;
  // A fee kind shared by every plan goes into the firm's summary line (Angelo, 12/10/2026: « mets-le
  // ici et enlève la case »), said « No activation fee » where the firm writes it (« faut juste
  // préciser "no activation fee" à la place de one-time fee »).
  const kinds = new Set(programs.map((pr) => pr.priceType));
  const oneFee = kinds.size === 1 ? (kinds.has('monthly') ? 'Monthly fee' : 'One-time fee') : null;
  const sharedFee = oneFee === 'One-time fee' && NO_ACTIVATION_FEE.has(firm.id) ? 'No activation fee' : oneFee;

  // "from $X" on the card: the cheapest price on sale, other splits included (Traders Launch
  // Legacy NYC 55% is below every 80% price).
  let from = cheapest(rows);
  const pct = firm.codeDiscountPct ?? 0;
  for (const pl of allPlans)
    for (const sp of Object.values(pl.splitPrices ?? {})) {
      // A plan on a public promo (originalPrice) already lists discounted split prices.
      const now = pl.originalPrice != null ? sp : Math.round(sp * (100 - pct)) / 100;
      if (from == null || now < from.now) from = { now, per: null };
    }

  return {
    id: firm.id,
    name: firm.name,
    logo: FIRM_LOGOS[firm.id] ?? null,
    summary: `${splitText} split${p ? ` · ${p} payouts` : ''}${sharedFee ? ` · ${sharedFee}` : ''}`,
    code: link.code,
    offer: offerOf(rows),
    // A firm whose scraper failed keeps its old prices while generatedAt says today: name
    // the firms that are behind instead of advertising one sync date for everyone.
    stale: ownStale
      ? firm.stale
        ? {
            label: `Prices ${humanDate(firm.lastChecked)}`,
            title: `Prices last verified on ${humanDate(firm.lastChecked)}. Check the live checkout price.`,
          }
        : null
      : firm.lastChecked !== DATA.generatedAt
        ? {
            label: `Prices ${humanDate(firm.lastChecked)}`,
            title: `Prices last verified on ${humanDate(firm.lastChecked)}, not at the last daily sync (${humanDate(DATA.generatedAt)}). Check the live checkout price.`,
          }
        : null,
    from,
    href: link.href,
  };
}

const PARTNERS = DATA.firms.map((firm) => {
  const link = partnerLink(firm);
  const rows = rowsOf(firm, link);
  return { view: firmView(firm, rows, link), rows };
});

// The extra firms' promo ends, for the clock (usePromoClock) to wake up at.
export const EXTRA_PROMO_ENDS: readonly number[] = promoEnds(EXTRA.firms);
const EXTRA_ONLY = EXTRA.firms.filter((f) => !DATA.firms.some((d) => d.id === f.id));

// The partner cards of /prop-firms (Futures tab) at time `at` (the promo clock): the firms of
// prop-firms.json, and the partners of compare-extra-firms.json (Tradeify since 19/11/2026; CLAUDE.md,
// Angelo 21/10/2026: « Une nouvelle firme affiliée qu'il mentionne s'ajoute à la page »). A partner's
// card follows the same clock as its comparator rows: once its promo ends, no « % off », the « from »
// price at list, its code kept (lib/promo-ends.mjs).
export function futuresFirms(at: number): FirmView[] {
  return [
    ...PARTNERS.map((p) => p.view),
    ...EXTRA_ONLY.filter((f) => f.affiliate).map((f) => {
      const firm = firmAt(f, at);
      const link = extraLink(firm);
      return firmView(firm, rowsOf(firm, link), link, true);
    }),
  ];
}

// What the « Best deals » ranking reads (lib/best-deals.mjs), one per plan of a partner futures firm
// at time `at` (the promo clock): the price paid with his code, the list price, the rules the score
// is made of, and the plan's comparator row for its link and code. A firm whose prices were not read
// at the last daily sync is left out, a deal at a stale price being worse than no deal. Lucid, not a
// partner, is out (Angelo, 23/11/2026, on his deals: « les propfirms où on est affilié »).
export type DealPlan = {
  row: CompareRow;
  firmName: string;
  size: number;
  price: number;
  was: number | null;
  drawdown: number;
  target: number | null;
  activationFee: number;
  consistency: boolean;
  // The card's consistency in % (« 15% » → 15), weighed by the payout score; null: none.
  consistencyPct: number | null;
  dailyLoss: boolean;
  // The daily loss limit in $ (null: none or not written), whether hitting it only stops the day (soft), the
  // card's drawdown type and the evaluation's minimum days: weighed by the payout score (lib/best-deals.mjs).
  dailyLossAmount: number | null;
  dailyLossSoft: boolean;
  ddType: DdType | null;
  minDays: number | null;
  // When the firm's promo ends (ms), the same end the firm card's clock uses; null: no end date given.
  endsMs: number | null;
  // The profit split of the first payout, read like the comparator's Split column (splitVal); null: none.
  split: number | null;
  // The plan's payout rules (lib/best-deals.mjs); null: none written yet.
  payoutRules: PayoutRules | null;
};
export function dealPlans(at: number): DealPlan[] {
  const firms: { firm: Firm; link: Link }[] = [
    ...DATA.firms.filter((f) => !f.stale && f.lastChecked === DATA.generatedAt).map((f) => ({ firm: f, link: partnerLink(f) })),
    ...EXTRA_ONLY.filter((f) => f.affiliate)
      .map((f) => firmAt(f, at))
      .filter((f) => !f.stale)
      .map((f) => ({ firm: f, link: extraLink(f) })),
  ];
  return firms.flatMap(({ firm, link }) => {
    // rowsOf walks programs then plans in this same order.
    const rows = rowsOf(firm, link);
    return firm.programs
      .flatMap((pr) => pr.plans.map((plan) => ({ pr, plan })))
      .flatMap(({ pr, plan }, i): DealPlan[] => {
        // A rule no source states (no key, a plan the daily sync just created) cannot be scored: an
        // evaluation without its target would pass as an instant account. Left out, never guessed.
        if (plan.maxDrawdown == null || (pr.type === 'eval' && plan.profitTarget == null)) return [];
        const p = effectivePrice(firm, plan);
        return [{
          row: rows[i],
          firmName: firm.name,
          size: plan.size,
          price: p.now,
          was: p.was,
          drawdown: plan.maxDrawdown,
          target: pr.type === 'instant' ? null : (plan.profitTarget ?? null),
          activationFee: plan.activationFee ?? 0,
          consistency: hasConsistency(plan.consistency),
          consistencyPct: consistencyPct(plan.consistency),
          dailyLoss: (plan.dailyLoss ?? 0) > 0,
          dailyLossAmount: plan.dailyLoss ?? null,
          dailyLossSoft: !!plan.dailyLossSoft,
          ddType: plan.ddType ?? null,
          minDays: plan.minDays ?? null,
          // A program's own promo code carries no end date (promoFor above).
          endsMs: pr.promoCode ? null : endMs(firm.promo?.ends),
          split: firstNumber(pr.split ?? NOTE_SPLIT.exec(plan.note ?? '')?.[1] ?? firm.split),
          payoutRules: plan.payoutRules ?? null,
        }];
      });
  });
}

// Partners and the extra firms, one row per plan, at time `at` (the promo clock). A firm in
// both files is a partner.
export function futuresRows(at: number): CompareRow[] {
  return [
    ...PARTNERS.flatMap((p) => p.rows),
    ...EXTRA_ONLY.map((f) => firmAt(f, at)).flatMap((f) => rowsOf(f, extraLink(f))),
  ];
}
