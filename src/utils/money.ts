/**
 * Money arithmetic for PHP amounts with 2 decimal places.
 *
 * Every amount is held as an integer number of centavos while we compute, so
 * adding, subtracting and splitting money never accumulates binary floating
 * point drift (the cause of past "totals don't quite match" bugs).
 *
 * Treat these helpers as the only place money is rounded: `Math.round(x * 100) / 100`
 * scattered through components is what we are replacing.
 */

const CENTAVOS_PER_UNIT = 100;

/**
 * Absorbs binary noise just below a half-centavo boundary.
 * 1.005 * 100 === 100.49999999999999 in IEEE-754, but the decimal intent is 100.5,
 * which must round to 101 centavos rather than 100.
 */
const HALF_CENTAVO_EPSILON = 1e-6;

/** Converts a peso amount to integer centavos (half away from zero). */
export function toCentavos(amount: number): number {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return 0;
  const scaled = amount * CENTAVOS_PER_UNIT;
  return Math.round(scaled + Math.sign(scaled) * HALF_CENTAVO_EPSILON);
}

/** Converts integer centavos back to a peso amount with at most 2 decimals. */
export function fromCentavos(centavos: number): number {
  if (typeof centavos !== 'number' || !Number.isFinite(centavos)) return 0;
  return Math.round(centavos) / CENTAVOS_PER_UNIT;
}

/** Rounds a peso amount to 2 decimals. */
export function roundMoney(amount: number): number {
  return fromCentavos(toCentavos(amount));
}

/** Adds any number of peso amounts without drift. */
export function addMoney(...amounts: number[]): number {
  return fromCentavos(amounts.reduce((total, value) => total + toCentavos(value), 0));
}

/** Sums a list of peso amounts without drift. */
export function sumMoney(amounts: number[]): number {
  return fromCentavos(amounts.reduce((total, value) => total + toCentavos(value), 0));
}

/** Subtracts one peso amount from another without drift. */
export function subtractMoney(amount: number, deduction: number): number {
  return fromCentavos(toCentavos(amount) - toCentavos(deduction));
}

/** Multiplies a peso amount by a factor, rounding once at the end. */
export function multiplyMoney(amount: number, factor: number): number {
  if (!Number.isFinite(amount) || !Number.isFinite(factor)) return 0;
  return fromCentavos(toCentavos(amount * factor));
}

/** Returns `percent`% of `amount`, rounded to the centavo. */
export function percentOf(amount: number, percent: number): number {
  if (!Number.isFinite(amount) || !Number.isFinite(percent)) return 0;
  return fromCentavos(toCentavos((amount * percent) / 100));
}

/** True when two peso amounts agree to the centavo. */
export function isSameMoney(a: number, b: number): boolean {
  return toCentavos(a) === toCentavos(b);
}

/**
 * Splits `total` across `weights` so the parts always add back to `total` exactly
 * (largest-remainder method). Used for dividends and any proportional payout:
 * rounding each share independently loses or invents centavos.
 *
 * Returns one amount per weight, in the same order as `weights`.
 */
export function allocateProportionally(total: number, weights: number[]): number[] {
  if (weights.length === 0) return [];

  const cents = toCentavos(total);
  const sign = cents < 0 ? -1 : 1;
  const absoluteCents = Math.abs(cents);

  const safeWeights = weights.map((weight) =>
    Number.isFinite(weight) && weight > 0 ? weight : 0
  );
  const totalWeight = safeWeights.reduce((sum, weight) => sum + weight, 0);
  if (absoluteCents === 0 || totalWeight <= 0) {
    return weights.map(() => 0);
  }

  const exactShares = safeWeights.map((weight) => (absoluteCents * weight) / totalWeight);
  const whole = exactShares.map((share) => Math.floor(share));
  let remainder = absoluteCents - whole.reduce((sum, share) => sum + share, 0);

  // Hand the leftover centavos to the largest fractional remainders first.
  const byRemainder = exactShares
    .map((share, index) => ({ index, fraction: share - Math.floor(share) }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);

  for (let i = 0; i < byRemainder.length && remainder > 0; i += 1) {
    whole[byRemainder[i].index] += 1;
    remainder -= 1;
  }

  return whole.map((share) => fromCentavos(sign * share));
}

/** Splits `total` into `count` equal parts, distributing leftover centavos fairly. */
export function allocateEvenly(total: number, count: number): number[] {
  if (count <= 0) return [];
  return allocateProportionally(
    total,
    Array.from({ length: count }, () => 1)
  );
}
