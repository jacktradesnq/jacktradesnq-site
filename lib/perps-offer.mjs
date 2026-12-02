// The discount a perps firm's card prints next to its code (app/prop-firms/perps.ts). Same words as every
// card (lib/discount-words.mjs: « 20% off », « Up to 35% off » when it varies by plan, CLAUDE.md « Carte
// d'une firme »), from the rates the firm publishes. One more case, perps only: the promo runs but a plan
// on sale has no price with the code, so the rate varies by plan (Propr, 02/12/2026: 30% on a first Max,
// nothing on Turbo, Classic, Pro) and the card says « Up to 30% off ».
// Pure: scripts/perps-offer.test.mjs checks it.

import { discountWords } from './discount-words.mjs';

/**
 * @param {{ discountPct?: number | null, thenPct?: number, instantPct?: number, otherPcts?: number[] } | null | undefined} promo
 *   the promo the firm shows right now (null when none runs)
 * @param {{ plans: { price: number | null, promoPrice: number | null }[] }[]} programs
 * @returns {string | null}
 */
export function perpsOfferWords(promo, programs) {
  if (!promo) return null;
  const words = discountWords([promo.discountPct, promo.thenPct, promo.instantPct, ...(promo.otherPcts ?? [])]);
  if (!words || words.startsWith('Up to ')) return words;
  const someFull = programs.some((p) => p.plans.some((plan) => plan.price != null && plan.promoPrice == null));
  return someFull ? `Up to ${words}` : words;
}
