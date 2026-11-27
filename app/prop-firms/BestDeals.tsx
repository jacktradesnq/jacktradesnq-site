'use client';

// « Best deals » on /prop-firms: the discounted plans of his partner futures firms, ranked by what a
// funded account costs per $1,000 of drawdown (lib/best-deals.mjs), and a band at the top of the page
// that keeps scrolling through them (Angelo, 27/11/2026: « un coin best deals […] pt un bandeau au
// dessus qui passe constamment »).

import { money, sizeLabel } from './shared';
import { Arrow, FirmLogo } from './FirmTable';
import type { DealPlan } from './futures';

export type Deal = DealPlan & { chance: number; cost: number; score: number };

const pct = (n: number) => `${Math.round(n * 100)}%`;
const per = (d: Deal) => (d.row.price.kind === 'price' && d.row.price.per === '/month' ? '/month' : '');
const title = (d: Deal) => `${d.firmName} ${d.row.program} ${sizeLabel(d.size)}`;

export function BestDealsPanel({ deals }: { deals: Deal[] }) {
  if (!deals.length) return <p className="fam-caption">No discount running on a partner firm right now.</p>;
  return (
    <div className="bd">
      <p className="fam-caption">
        What a funded account costs on average, per $1,000 of drawdown. Discounted plans of my partner futures firms, prices read every day.
      </p>

      <ol className="bd-list">
        {deals.map((d, i) => (
          <li key={d.row.key} className="bd-card">
            <span className="bd-rank" aria-hidden="true">{i + 1}</span>
            <FirmLogo firm={{ logo: d.row.logo, name: d.firmName }} size={40} />
            <div className="bd-main">
              <span className="bd-name">
                {d.firmName} <span className="bd-plan">{d.row.program} · {sizeLabel(d.size)}</span>
              </span>
              <span className="bd-price">
                <span className="ft-now">{money(d.price)}</span>
                {per(d) && <span className="per">{per(d)}</span>}
                {d.was != null && (
                  <s className="price-was">
                    <span className="sr-only">normal price </span>
                    {money(d.was)}
                  </s>
                )}
                {d.activationFee > 0 && <span className="bd-fee">+ {money(d.activationFee)} activation</span>}
              </span>
              <span className="bd-why">
                {d.target == null ? 'Instant account, no target' : `Pass chance ${pct(d.chance)}`}
                {' · '}Avg. cost to get funded {money(Math.round(d.cost))}
                {d.consistency && ' · Consistency rule'}
                {d.dailyLoss && ' · Daily loss limit'}
              </span>
            </div>
            <div className="bd-side">
              <span className="bd-score">
                <span className="bd-score-v">{money(Math.round(d.score))}</span>
                <span className="bd-score-k">per $1K of drawdown</span>
              </span>
              <span className="bd-act">
                {d.row.code && <span className="promo-chip" title={d.row.code.title}>code {d.row.code.code}</span>}
                <a className="row-cta" href={d.row.href} target="_blank" rel="noopener nofollow sponsored">
                  Get funded
                  <Arrow />
                </a>
              </span>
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
        <span className="tk-name">{title(d)}</span>
        <span className="tk-now">
          {money(d.price)}
          {per(d)}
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
.jtnq-cmp .tk-name{ color: var(--c-text); }
.jtnq-cmp .tk-now{ color: var(--c-accent); font-weight: 500; }
.jtnq-cmp .tk-was{ color: var(--c-text-mute); }
.jtnq-cmp .tk-code{ color: var(--c-text-mute); }
@keyframes tk-roll{ from{ transform: translateX(0); } to{ transform: translateX(-50%); } }
@media (prefers-reduced-motion: reduce){
  .jtnq-cmp .tk{ overflow-x: auto; -webkit-mask-image: none; mask-image: none; }
  .jtnq-cmp .tk-track{ animation: none; }
  .jtnq-cmp .tk-run[aria-hidden="true"]{ display: none; }
}

.jtnq-cmp .bd{ width: 100%; max-width: 880px; margin: 0 auto; }
.jtnq-cmp .bd-list{ list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: 12px; }
.jtnq-cmp .bd-card{
  display: grid; grid-template-columns: 24px auto minmax(0, 1fr) auto; align-items: center; column-gap: 16px;
  padding: 16px 24px; border: 1px solid var(--c-line); border-radius: 12px; background: var(--c-bg-raise);
  transition: border-color .2s ease;
}
.jtnq-cmp .bd-card:hover{ border-color: color-mix(in oklab, var(--c-accent) 50%, var(--c-line)); }
.jtnq-cmp .bd-rank{ font-family: var(--f-sans); font-size: 20px; font-weight: 500; color: var(--c-accent); text-align: center; }
.jtnq-cmp .bd-main{ display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.jtnq-cmp .bd-name{ font-family: var(--f-sans); font-size: 20px; line-height: 1.2; color: var(--c-text); }
.jtnq-cmp .bd-plan{ color: var(--c-text-soft); }
.jtnq-cmp .bd-price{ display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px; font-family: var(--f-sans); font-size: 16px; }
.jtnq-cmp .bd-price .ft-now{ color: var(--c-text); font-weight: 500; }
.jtnq-cmp .bd-price .price-was{ color: var(--c-text-mute); font-size: 14px; }
.jtnq-cmp .bd-price .per{ color: var(--c-text-mute); font-size: 14px; }
.jtnq-cmp .bd-fee{ color: var(--c-text-mute); font-size: 14px; }
.jtnq-cmp .bd-why{ font-family: var(--f-sans); font-size: 14px; color: var(--c-text-mute); line-height: 1.5; }
.jtnq-cmp .bd-side{ display: flex; flex-direction: column; align-items: flex-end; gap: 12px; }
.jtnq-cmp .bd-act{ display: flex; align-items: center; gap: 8px; }
.jtnq-cmp .bd-score{ display: flex; flex-direction: column; align-items: flex-end; }
.jtnq-cmp .bd-score-v{ font-family: var(--f-sans); font-size: 24px; font-weight: 500; color: var(--c-accent); line-height: 1.1; }
.jtnq-cmp .bd-score-k{ font-family: var(--f-sans); font-size: 14px; color: var(--c-text-mute); }
.jtnq-cmp .bd-how{
  margin-top: 32px; padding: 24px; border: 1px solid var(--c-line-soft); border-radius: 12px;
  font-family: var(--f-sans); font-size: 14px; color: var(--c-text-soft); line-height: 1.6;
}
.jtnq-cmp .bd-how-t{ margin: 0 0 8px; font-family: var(--f-sans); font-size: 16px; font-weight: 500; color: var(--c-text); }
.jtnq-cmp .bd-how ol{ margin: 0; padding-left: 20px; list-style: decimal; }
.jtnq-cmp .bd-how li + li{ margin-top: 4px; }
@media (max-width: 720px){
  .jtnq-cmp .bd-card{ grid-template-columns: 24px auto minmax(0, 1fr); row-gap: 16px; padding: 16px; }
  .jtnq-cmp .bd-side{
    grid-column: 1 / -1; flex-direction: row; flex-wrap: wrap; align-items: center; justify-content: space-between;
    padding-top: 16px; border-top: 1px solid var(--c-line-soft);
  }
  .jtnq-cmp .bd-score{ align-items: flex-start; }
}
`;
