'use client';

// « Best deals » on /prop-firms: the discounted plans of his partner futures firms, ranked by what a
// funded account costs per $1,000 of drawdown (lib/best-deals.mjs), and a band at the top of the page
// that keeps scrolling through them (Angelo, 27/11/2026: « un coin best deals […] pt un bandeau au
// dessus qui passe constamment »).
//
// Drawn as coupons, the way the comparators he named show their deals (Angelo, 28/11/2026: « les coin
// best deals c comment chez les autres VRAI prop firm comparer? […] la c juste on fait un tableau »;
// PropFirmMatch Offers, PropFirmMap Deals, QuantVPS read that night): the best one as a large coupon,
// the next ones as tickets with their discount large, the code copied in one click, a countdown where
// the firm gives an end date, and the figures of the whole list on top.

import { useState, type CSSProperties } from 'react';
import { money, sizeLabel } from './shared';
import { Arrow, FirmLogo, PromoClock } from './FirmTable';
import type { DealPlan } from './futures';
import { payoutStats } from '@/lib/best-deals.mjs';

export type Deal = DealPlan & { chance: number; cost: number; score: number };

const pct = (n: number) => `${Math.round(n * 100)}%`;
const offOf = (d: Deal) => (d.was != null && d.was > d.price ? Math.round((1 - d.price / d.was) * 100) : 0);
const perOf = (d: Deal) => (d.row.price.kind === 'price' && d.row.price.per === '/month' ? '/month' : '');
const titleOf = (d: Deal) => `${d.firmName} ${d.row.program} ${sizeLabel(d.size)}`;
const why = (d: Deal) =>
  [
    d.target == null ? 'Instant account, no target' : `Pass chance ${pct(d.chance)}`,
    `Avg. cost to get funded ${money(Math.round(d.cost))}`,
    d.consistency ? 'Consistency rule' : null,
    d.dailyLoss ? 'Daily loss limit' : null,
  ]
    .filter(Boolean)
    .join(' · ');

function CopyCode({ code, title }: { code: string; title: string }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // No clipboard (old browser, insecure context): the code stays readable on the button.
    }
  }
  return (
    <button type="button" className={`cp${copied ? ' is-done' : ''}`} title={title} onClick={copy} aria-label={`Copy code ${code}`}>
      <span className="cp-k">Code</span>
      <span className="cp-v">{code}</span>
      <span className="cp-act" aria-live="polite">
        {copied ? (
          'Copied'
        ) : (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="9" y="9" width="12" height="12" rx="2" />
            <path d="M5 15V5a2 2 0 0 1 2-2h10" />
          </svg>
        )}
      </span>
    </button>
  );
}

function Price({ d }: { d: Deal }) {
  return (
    <span className="bd-price">
      <span className="bd-now">
        {money(d.price)}
        {perOf(d) && <span className="bd-per">{perOf(d)}</span>}
      </span>
      {d.was != null && (
        <s className="bd-was">
          <span className="sr-only">normal price </span>
          {money(d.was)}
        </s>
      )}
      {d.activationFee > 0 && <span className="bd-fee">+ {money(d.activationFee)} activation</span>}
    </span>
  );
}

// First-payout stats on a $1,000 gross payout (lib/best-deals.mjs, KidMojo's list of 28/11/2026). A stat the
// plan's data cannot give is left out, never guessed.
function PayoutStats({ d }: { d: Deal }) {
  const s = payoutStats(d);
  const items: [string, string][] = [];
  items.push(['Eval difficulty', s.evalDifficulty == null ? 'No eval' : `${s.evalDifficulty.toFixed(2).replace(/\.?0+$/, '')}×`]);
  if (s.net != null) items.push(['Net on a $1K payout', money(s.net)]);
  if (s.roi != null) items.push(['1st payout ROI', `${s.roi >= 0 ? '+' : ''}${Math.round(s.roi)}%`]);
  return (
    <dl className="bd-ps">
      {items.map(([k, v]) => (
        <div key={k} className="bd-ps-i">
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function Ends({ d }: { d: Deal }) {
  if (d.endsMs == null) return null;
  return (
    <span className="bd-ends">
      Ends in <PromoClock endsMs={d.endsMs} />
    </span>
  );
}

function Cta({ d, big }: { d: Deal; big?: boolean }) {
  return (
    <a className={big ? 'bd-cta bd-cta--big' : 'bd-cta'} href={d.row.href} target="_blank" rel="noopener nofollow sponsored">
      Get funded
      <Arrow />
    </a>
  );
}

// `deals`: the whole ranking (the figures on top count every deal); the first `shown` are drawn.
export function BestDealsPanel({ deals, shown }: { deals: Deal[]; shown: number }) {
  if (!deals.length) return <p className="fam-caption">No discount running on a partner firm right now.</p>;
  const [first, ...rest] = deals.slice(0, shown);
  const firms = new Set(deals.map((d) => d.firmName)).size;
  const maxOff = Math.max(...deals.map(offOf));
  const cheapest = Math.min(...deals.map((d) => d.price));

  return (
    <div className="bd">
      <dl className="bd-stats">
        <div className="bd-stat">
          <dt>Deals live</dt>
          <dd>{deals.length}</dd>
        </div>
        <div className="bd-stat">
          <dt>Partner firms</dt>
          <dd>{firms}</dd>
        </div>
        <div className="bd-stat">
          <dt>Biggest discount</dt>
          <dd className="is-gold">{maxOff}%</dd>
        </div>
        <div className="bd-stat">
          <dt>Cheapest start</dt>
          <dd>{money(cheapest)}</dd>
        </div>
      </dl>

      <article className="bdh bd-in" style={{ '--i': 0 } as CSSProperties} aria-label={`Best deal: ${titleOf(first)}`}>
        <div className="bdh-main">
          <span className="bdh-tag">Best deal right now</span>
          <span className="bdh-firm">
            <FirmLogo firm={{ logo: first.row.logo, name: first.firmName }} size={48} />
            <span className="bdh-id">
              <span className="bdh-name">{first.firmName}</span>
              <span className="bdh-plan">
                {first.row.program} · {sizeLabel(first.size)}
              </span>
            </span>
          </span>
          {offOf(first) > 0 && (
            <span className="bdh-off">
              <span className="bdh-pct">{offOf(first)}%</span>
              <span className="bdh-offk">off</span>
            </span>
          )}
          <Price d={first} />
          <span className="bd-why">{why(first)}</span>
          <PayoutStats d={first} />
        </div>
        <div className="bdh-stub">
          <span className="bd-score">
            <span className="bd-score-v">{money(Math.round(first.score))}</span>
            <span className="bd-score-k">per $1K of drawdown</span>
          </span>
          {first.row.code && <CopyCode code={first.row.code.code} title={first.row.code.title} />}
          <Ends d={first} />
          <Cta d={first} big />
        </div>
      </article>

      <ol className="bdt-list" start={2}>
        {rest.map((d, i) => (
          <li key={d.row.key} className="bdt bd-in" style={{ '--i': i + 1 } as CSSProperties}>
            <div className="bdt-stub">
              <span className="bdt-rank">#{i + 2}</span>
              {offOf(d) > 0 && (
                <>
                  <span className="bdt-pct">{offOf(d)}%</span>
                  <span className="bdt-offk">off</span>
                </>
              )}
            </div>
            <div className="bdt-body">
              <span className="bdt-firm">
                <FirmLogo firm={{ logo: d.row.logo, name: d.firmName }} size={32} />
                <span className="bdt-id">
                  <span className="bdt-name">{d.firmName}</span>
                  <span className="bdt-plan">
                    {d.row.program} · {sizeLabel(d.size)}
                  </span>
                </span>
              </span>
              <Price d={d} />
              <span className="bd-score bd-score--row">
                <span className="bd-score-v">{money(Math.round(d.score))}</span>
                <span className="bd-score-k">per $1K of drawdown</span>
              </span>
              <span className="bd-why">{why(d)}</span>
              <PayoutStats d={d} />
              <span className="bdt-act">
                {d.row.code && <CopyCode code={d.row.code.code} title={d.row.code.title} />}
                <Cta d={d} />
              </span>
              <Ends d={d} />
            </div>
          </li>
        ))}
      </ol>

      <div className="bd-how">
        <h2 className="bd-how-t">How the score works</h2>
        <ol>
          <li>Chance to pass = drawdown ÷ (drawdown + profit target). An instant account counts as 100%.</li>
          <li>Average cost to get funded = price ÷ chance to pass + activation fee.</li>
          <li>A consistency rule adds 10% to that cost, a daily loss limit another 10%.</li>
          <li>The score is that cost per $1,000 of drawdown: the lower, the better the deal.</li>
        </ol>
        <h2 className="bd-how-t bd-how-t2">First payout stats</h2>
        <ol>
          <li>Eval difficulty = profit target ÷ drawdown. Lower is easier.</li>
          <li>Net on a $1K payout = a $1,000 gross payout × your profit split.</li>
          <li>1st payout ROI = (that net − the account&apos;s cost) ÷ cost. Cost = price + activation fee.</li>
        </ol>
        <p className="bd-how-n">Discounted plans of my partner futures firms, prices read every day.</p>
      </div>
    </div>
  );
}

// The band at the top of /prop-firms. The list is written twice so the loop has no gap; the copy is
// hidden from screen readers. A click opens the Best deals tab (#best-deals).
export function DealsTicker({ deals }: { deals: Deal[] }) {
  if (!deals.length) return null;
  const items = (hidden: boolean) =>
    deals.map((d) => (
      <a key={`${hidden ? 'b' : 'a'}-${d.row.key}`} className="tk-item" href="#best-deals" tabIndex={hidden ? -1 : undefined}>
        {offOf(d) > 0 && <span className="tk-off">-{offOf(d)}%</span>}
        <span className="tk-name">{titleOf(d)}</span>
        <span className="tk-now">
          {money(d.price)}
          {perOf(d)}
        </span>
        {d.was != null && <s className="tk-was">{money(d.was)}</s>}
        {d.activationFee > 0 && <span className="tk-code">+ {money(d.activationFee)} activation</span>}
        {d.row.code && <span className="tk-code">code {d.row.code.code}</span>}
      </a>
    ));
  return (
    <aside className="tk" aria-label="Best deals right now">
      <div className="tk-track" style={{ animationDuration: `${deals.length * 6}s` }}>
        <div className="tk-run">{items(false)}</div>
        <div className="tk-run" aria-hidden="true">
          {items(true)}
        </div>
      </div>
    </aside>
  );
}

export const BEST_DEALS_CSS = `
/* ── band ── */
.jtnq-cmp .tk{
  position: relative; z-index: 6; overflow: hidden;
  border-bottom: 1px solid var(--c-line); background: var(--c-bg-deep);
  -webkit-mask-image: linear-gradient(90deg, transparent, oklch(0 0 0) 48px, oklch(0 0 0) calc(100% - 48px), transparent);
          mask-image: linear-gradient(90deg, transparent, oklch(0 0 0) 48px, oklch(0 0 0) calc(100% - 48px), transparent);
}
.jtnq-cmp .tk-track{ display: flex; width: max-content; animation: tk-roll linear infinite; }
.jtnq-cmp .tk:hover .tk-track, .jtnq-cmp .tk:focus-within .tk-track{ animation-play-state: paused; }
.jtnq-cmp .tk-run{ display: flex; flex-shrink: 0; }
.jtnq-cmp .tk-item{
  display: inline-flex; align-items: baseline; gap: 8px; padding: 12px 24px; white-space: nowrap;
  font-family: var(--f-sans); font-size: 14px; color: var(--c-text-soft);
  border-right: 1px solid var(--c-line-soft); transition: color .2s ease;
}
.jtnq-cmp .tk-item:hover{ color: var(--c-text); }
.jtnq-cmp .tk-off{
  align-self: center; padding: 2px 8px; border-radius: 999px; font-weight: 700;
  color: var(--c-bg); background: var(--c-accent);
}
.jtnq-cmp .tk-name{ color: var(--c-text); }
.jtnq-cmp .tk-now{ color: var(--c-accent); font-weight: 500; }
.jtnq-cmp .tk-was, .jtnq-cmp .tk-code{ color: var(--c-text-mute); }
@keyframes tk-roll{ from{ transform: translateX(0); } to{ transform: translateX(-50%); } }

/* ── shared pieces ── */
.jtnq-cmp .bd{ width: 100%; max-width: 960px; margin: 24px auto 0; display: flex; flex-direction: column; gap: 24px; }
.jtnq-cmp .bd-price{ display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px; font-family: var(--f-sans); }
.jtnq-cmp .bd-now{ font-size: 20px; font-weight: 700; color: var(--c-text); }
.jtnq-cmp .bd-per, .jtnq-cmp .bd-was, .jtnq-cmp .bd-fee{ font-size: 14px; font-weight: 400; color: var(--c-text-mute); }
.jtnq-cmp .bd-why{ font-family: var(--f-sans); font-size: 14px; line-height: 1.5; color: var(--c-text-mute); }
.jtnq-cmp .bd-score{ display: flex; flex-direction: column; gap: 4px; }
.jtnq-cmp .bd-score-v{ font-family: var(--f-sans); font-size: 32px; font-weight: 800; line-height: 1; letter-spacing: -0.02em; color: var(--c-accent); }
.jtnq-cmp .bd-score-k{ font-family: var(--f-sans); font-size: 14px; color: var(--c-text-mute); }
.jtnq-cmp .bd-score--row{ flex-direction: row; align-items: baseline; gap: 8px; }
.jtnq-cmp .bd-score--row .bd-score-v{ font-size: 20px; }
.jtnq-cmp .bd-ends{ font-family: var(--f-sans); font-size: 14px; color: var(--c-text-mute); display: inline-flex; gap: 8px; align-items: baseline; }

/* the code: a torn-off coupon strip, copied in one click */
.jtnq-cmp .cp{
  display: inline-flex; align-items: stretch; height: 40px; padding: 0; cursor: pointer;
  font: inherit; color: var(--c-text); background: color-mix(in oklab, var(--c-accent) 8%, transparent);
  border: 1px dashed color-mix(in oklab, var(--c-accent) 70%, transparent); border-radius: 999px;
  transition: background .2s ease, border-color .2s ease, transform .2s ease;
}
.jtnq-cmp .cp:hover{ background: color-mix(in oklab, var(--c-accent) 16%, transparent); transform: translateY(-1px); }
.jtnq-cmp .cp > span{ display: inline-flex; align-items: center; font-family: var(--f-sans); font-size: 14px; }
.jtnq-cmp .cp-k{ padding: 0 8px 0 16px; color: var(--c-text-mute); }
.jtnq-cmp .cp-v{ padding: 0 12px 0 0; font-weight: 700; color: var(--c-accent); border-right: 1px dashed color-mix(in oklab, var(--c-accent) 45%, transparent); }
.jtnq-cmp .cp-act{ padding: 0 16px 0 12px; min-width: 48px; justify-content: center; color: var(--c-accent); }
.jtnq-cmp .cp-act svg{ width: 16px; height: 16px; }
.jtnq-cmp .cp.is-done{ background: var(--c-accent); border-style: solid; }
.jtnq-cmp .cp.is-done > span{ color: var(--c-bg); }

.jtnq-cmp .bd-cta{
  display: inline-flex; align-items: center; justify-content: center; gap: 8px; height: 40px; padding: 0 20px;
  font-family: var(--f-sans); font-size: 14px; font-weight: 700; color: var(--c-bg); background: var(--c-accent);
  border-radius: 999px; white-space: nowrap;
  box-shadow: 0 1px 2px oklch(0.78 0.14 75 / .25), 0 8px 24px oklch(0.78 0.14 75 / .18);
  transition: transform .2s ease, box-shadow .2s ease;
}
.jtnq-cmp .bd-cta svg{ width: 14px; height: 14px; }
.jtnq-cmp .bd-cta:hover{ transform: translateY(-1px); box-shadow: 0 1px 2px oklch(0.78 0.14 75 / .3), 0 12px 32px oklch(0.78 0.14 75 / .28); }
.jtnq-cmp .bd-cta--big{ height: 48px; font-size: 16px; width: 100%; }

/* ── figures on top ── */
.jtnq-cmp .bd-stats{ display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin: 0; }
.jtnq-cmp .bd-stat{
  display: flex; flex-direction: column-reverse; gap: 4px; padding: 16px 20px;
  border: 1px solid var(--c-line); border-radius: 12px; background: var(--c-bg-raise);
}
.jtnq-cmp .bd-stat dt{ font-family: var(--f-sans); font-size: 14px; color: var(--c-text-mute); }
.jtnq-cmp .bd-stat dd{ margin: 0; font-family: var(--f-sans); font-size: 28px; font-weight: 800; letter-spacing: -0.02em; color: var(--c-text); }
.jtnq-cmp .bd-stat dd.is-gold{ color: var(--c-accent); }

/* ── #1: the large coupon ── */
.jtnq-cmp .bdh{
  --notch: 12px; --stub: 300px;
  position: relative; display: grid; grid-template-columns: minmax(0, 1fr) var(--stub); isolation: isolate;
  border: 1px solid transparent; border-radius: 12px; overflow: hidden;
  background:
    linear-gradient(var(--c-bg-raise), var(--c-bg-raise)) padding-box,
    linear-gradient(135deg, var(--c-accent), color-mix(in oklab, var(--c-accent) 15%, var(--c-line)) 40%, color-mix(in oklab, var(--c-accent) 15%, var(--c-line)) 60%, var(--c-accent)) border-box;
  box-shadow: 0 1px 2px oklch(0 0 0 / .3), 0 24px 64px oklch(0.78 0.14 75 / .12);
}
/* a slow light across the coupon */
.jtnq-cmp .bdh::before{
  content: ""; position: absolute; inset: 0; z-index: -1; pointer-events: none;
  background: linear-gradient(105deg, transparent 35%, color-mix(in oklab, var(--c-accent) 10%, transparent) 50%, transparent 65%);
  background-size: 250% 100%; animation: bd-shine 6s ease-in-out infinite;
}
@keyframes bd-shine{ 0%{ background-position: 120% 0; } 60%, 100%{ background-position: -60% 0; } }
.jtnq-cmp .bdh-main{
  display: flex; flex-direction: column; align-items: flex-start; gap: 16px; padding: 32px;
  background: radial-gradient(80% 120% at 0% 0%, color-mix(in oklab, var(--c-accent) 9%, transparent), transparent 60%);
}
.jtnq-cmp .bdh-tag{
  font-family: var(--f-sans); font-size: 14px; font-weight: 700; color: var(--c-bg);
  background: var(--c-accent); padding: 4px 12px; border-radius: 999px;
}
.jtnq-cmp .bdh-firm{ display: flex; align-items: center; gap: 16px; }
.jtnq-cmp .bdh-id, .jtnq-cmp .bdt-id{ display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.jtnq-cmp .bdh-name{ font-family: var(--f-sans); font-size: 24px; font-weight: 700; line-height: 1.1; color: var(--c-text); }
.jtnq-cmp .bdh-plan, .jtnq-cmp .bdt-plan{ font-family: var(--f-sans); font-size: 14px; color: var(--c-text-soft); }
.jtnq-cmp .bdh-off{ display: flex; align-items: baseline; gap: 12px; }
.jtnq-cmp .bdh-pct{
  font-family: var(--f-sans); font-weight: 800; font-size: clamp(64px, 11vw, 120px); line-height: .85; letter-spacing: -0.04em;
  background: linear-gradient(180deg, color-mix(in oklab, var(--c-accent) 70%, var(--c-text)), var(--c-accent));
  -webkit-background-clip: text; background-clip: text; color: transparent;
}
.jtnq-cmp .bdh-offk{ font-family: var(--f-sans); font-size: 32px; font-weight: 300; color: var(--c-accent); }
/* the stub, behind a perforated line with a notch at each end */
.jtnq-cmp .bdh-stub{
  position: relative; display: flex; flex-direction: column; justify-content: center; align-items: stretch; gap: 16px;
  padding: 32px 24px; border-left: 2px dashed color-mix(in oklab, var(--c-accent) 35%, var(--c-line));
  background: color-mix(in oklab, var(--c-bg-deep) 60%, var(--c-bg-raise));
}
.jtnq-cmp .bdh-stub::before, .jtnq-cmp .bdh-stub::after{
  content: ""; position: absolute; left: calc(-1 * var(--notch) - 1px); width: calc(var(--notch) * 2); height: calc(var(--notch) * 2);
  border-radius: 50%; background: var(--c-bg);
}
.jtnq-cmp .bdh-stub::before{ top: calc(-1 * var(--notch)); }
.jtnq-cmp .bdh-stub::after{ bottom: calc(-1 * var(--notch)); }
.jtnq-cmp .bdh-stub .cp .cp-v{ flex: 1; }

/* ── #2 and after: tickets ── */
.jtnq-cmp .bdt-list{ list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; }
.jtnq-cmp .bdt{
  --notch: 10px;
  position: relative; display: grid; grid-template-columns: 112px minmax(0, 1fr);
  border: 1px solid var(--c-line); border-radius: 12px; background: var(--c-bg-raise);
  transition: border-color .2s ease, transform .2s ease, box-shadow .2s ease;
}
.jtnq-cmp .bdt:hover{
  border-color: color-mix(in oklab, var(--c-accent) 55%, var(--c-line)); transform: translateY(-2px);
  box-shadow: 0 1px 2px oklch(0 0 0 / .3), 0 16px 40px oklch(0.78 0.14 75 / .10);
}
.jtnq-cmp .bdt-stub{
  position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; padding: 16px 8px;
  border-right: 2px dashed color-mix(in oklab, var(--c-accent) 30%, var(--c-line));
  background: radial-gradient(120% 80% at 50% 0%, color-mix(in oklab, var(--c-accent) 10%, transparent), transparent 70%);
  border-radius: 12px 0 0 12px;
}
.jtnq-cmp .bdt-stub::before, .jtnq-cmp .bdt-stub::after{
  content: ""; position: absolute; right: calc(-1 * var(--notch) - 1px); width: calc(var(--notch) * 2); height: calc(var(--notch) * 2);
  border-radius: 50%; background: var(--c-bg); border: 1px solid var(--c-line);
}
.jtnq-cmp .bdt-stub::before{ top: calc(-1 * var(--notch) - 1px); clip-path: inset(50% 0 0 0); }
.jtnq-cmp .bdt-stub::after{ bottom: calc(-1 * var(--notch) - 1px); clip-path: inset(0 0 50% 0); }
.jtnq-cmp .bdt-rank{ font-family: var(--f-sans); font-size: 14px; font-weight: 700; color: var(--c-text-mute); }
.jtnq-cmp .bdt-pct{ font-family: var(--f-sans); font-size: 40px; font-weight: 800; line-height: 1; letter-spacing: -0.03em; color: var(--c-accent); }
.jtnq-cmp .bdt-offk{ font-family: var(--f-sans); font-size: 14px; color: var(--c-accent); }
.jtnq-cmp .bdt-body{ display: flex; flex-direction: column; align-items: flex-start; gap: 8px; padding: 16px 20px; min-width: 0; }
.jtnq-cmp .bdt-firm{ display: flex; align-items: center; gap: 12px; }
.jtnq-cmp .bdt-name{ font-family: var(--f-sans); font-size: 16px; font-weight: 700; color: var(--c-text); }
.jtnq-cmp .bdt-act{ display: flex; flex-wrap: wrap; gap: 8px; margin-top: 4px; }

/* staggered entrance */
.jtnq-cmp .bd-in{ animation: bd-rise .6s cubic-bezier(.2, .7, .2, 1) both; animation-delay: calc(var(--i, 0) * 60ms); }
@keyframes bd-rise{ from{ opacity: 0; transform: translateY(16px); } to{ opacity: 1; transform: none; } }

.jtnq-cmp .bd-how{
  padding: 24px; border: 1px solid var(--c-line-soft); border-radius: 12px;
  font-family: var(--f-sans); font-size: 14px; color: var(--c-text-soft); line-height: 1.6;
}
.jtnq-cmp .bd-how-t{ margin: 0 0 8px; font-family: var(--f-sans); font-size: 16px; font-weight: 700; color: var(--c-text); }
.jtnq-cmp .bd-how ol{ margin: 0; padding-left: 20px; list-style: decimal; }
.jtnq-cmp .bd-how li + li{ margin-top: 4px; }
.jtnq-cmp .bd-how-t2{ margin-top: 16px; }
.jtnq-cmp .bd-ps{ display: flex; flex-wrap: wrap; gap: 8px; margin: 0; }
.jtnq-cmp .bd-ps-i{
  display: flex; flex-direction: column-reverse; gap: 4px; padding: 8px 12px;
  border: 1px solid var(--c-line-soft); border-radius: 12px; background: color-mix(in oklab, var(--c-bg-deep) 50%, transparent);
}
.jtnq-cmp .bd-ps-i dt{ font-family: var(--f-sans); font-size: 14px; color: var(--c-text-mute); }
.jtnq-cmp .bd-ps-i dd{ margin: 0; font-family: var(--f-sans); font-size: 16px; font-weight: 700; color: var(--c-text); }
.jtnq-cmp .bd-how-n{ margin: 12px 0 0; color: var(--c-text-mute); }

@media (max-width: 880px){
  .jtnq-cmp .bdt-list{ grid-template-columns: minmax(0, 1fr); }
}
@media (max-width: 720px){
  .jtnq-cmp .bd-stats{ grid-template-columns: repeat(2, 1fr); }
  .jtnq-cmp .bdh{ grid-template-columns: minmax(0, 1fr); }
  .jtnq-cmp .bdh-main{ padding: 24px; }
  .jtnq-cmp .bdh-stub{ padding: 24px; border-left: 0; border-top: 2px dashed color-mix(in oklab, var(--c-accent) 35%, var(--c-line)); }
  .jtnq-cmp .bdh-stub::before{ top: calc(-1 * var(--notch) - 1px); left: calc(-1 * var(--notch)); }
  .jtnq-cmp .bdh-stub::after{ top: calc(-1 * var(--notch) - 1px); bottom: auto; left: auto; right: calc(-1 * var(--notch)); }
  .jtnq-cmp .bdt{ grid-template-columns: 88px minmax(0, 1fr); }
  .jtnq-cmp .bdt-pct{ font-size: 32px; }
  .jtnq-cmp .bdt-body{ padding: 16px; }
}
@media (prefers-reduced-motion: reduce){
  .jtnq-cmp .tk{ overflow-x: auto; -webkit-mask-image: none; mask-image: none; }
  .jtnq-cmp .tk-track, .jtnq-cmp .bdh::before, .jtnq-cmp .bd-in{ animation: none; }
  .jtnq-cmp .tk-run[aria-hidden="true"]{ display: none; }
}
`;
