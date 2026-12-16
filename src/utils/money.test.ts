import { describe, it, expect } from 'vitest';
import {
  addMoney,
  allocateEvenly,
  allocateProportionally,
  fromCentavos,
  isSameMoney,
  multiplyMoney,
  percentOf,
  roundMoney,
  subtractMoney,
  sumMoney,
  toCentavos,
} from './money';

describe('money', () => {
  describe('toCentavos / fromCentavos', () => {
    it('converts whole pesos and centavos', () => {
      expect(toCentavos(0)).toBe(0);
      expect(toCentavos(1350)).toBe(135000);
      expect(toCentavos(1350.25)).toBe(135025);
      expect(fromCentavos(135025)).toBe(1350.25);
    });

    it('honours decimal intent at half-centavo boundaries', () => {
      // 1.005 * 100 === 100.49999999999999 in binary floating point.
      expect(toCentavos(1.005)).toBe(101);
      expect(toCentavos(2.675)).toBe(268);
      expect(roundMoney(1.005)).toBe(1.01);
    });

    it('rounds half away from zero and tolerates junk input', () => {
      expect(toCentavos(-1.005)).toBe(-101);
      expect(toCentavos(Number.NaN)).toBe(0);
      expect(toCentavos(Number.POSITIVE_INFINITY)).toBe(0);
      expect(fromCentavos(Number.NaN)).toBe(0);
    });
  });

  describe('add / subtract / multiply / percent', () => {
    it('sums the classic float trap exactly', () => {
      // 0.1 + 0.2 === 0.30000000000000004
      expect(addMoney(0.1, 0.2)).toBe(0.3);
      expect(sumMoney([0.1, 0.2, 0.3, 0.4])).toBe(1);
    });

    it('subtracts without residue', () => {
      expect(subtractMoney(1000, 0.7)).toBe(999.3);
      expect(subtractMoney(4500, 500)).toBe(4000);
    });

    it('applies factors and percentages with a single rounding', () => {
      expect(multiplyMoney(3333.33, 0.1)).toBe(333.33);
      expect(percentOf(5000, 10)).toBe(500);
      expect(percentOf(20000, 5)).toBe(1000);
      expect(percentOf(4501, 10)).toBe(450.1);
    });

    it('compares to the centavo', () => {
      expect(isSameMoney(0.1 + 0.2, 0.3)).toBe(true);
      expect(isSameMoney(0.30000000000000004, 0.3)).toBe(true);
      expect(isSameMoney(1.01, 1.02)).toBe(false);
    });
  });

  describe('allocateProportionally', () => {
    it('splits evenly when weights are equal', () => {
      expect(allocateProportionally(100, [1, 1, 1])).toEqual([33.34, 33.33, 33.33]);
    });

    it('always adds back to the total, even for prime-ish amounts', () => {
      const cases: Array<[number, number[]]> = [
        [4501, [6, 4, 4, 4, 1, 1]],
        [100, [1, 1, 1]],
        [0.01, [1, 1, 1]],
        [225, [6, 6, 6, 2]],
        [999999.99, [3.5, 2.25, 0.25]],
      ];
      for (const [total, weights] of cases) {
        const parts = allocateProportionally(total, weights);
        expect(sumMoney(parts)).toBe(roundMoney(total));
        expect(parts).toHaveLength(weights.length);
      }
    });

    it('keeps each part within one centavo of its exact share', () => {
      const total = 1000;
      const weights = [1, 2, 3, 4, 5, 6, 7];
      const weightSum = weights.reduce((sum, weight) => sum + weight, 0);
      const parts = allocateProportionally(total, weights);
      parts.forEach((part, index) => {
        const exact = (total * weights[index]) / weightSum;
        expect(Math.abs(part - exact)).toBeLessThanOrEqual(0.01);
      });
    });

    it('is exact for the live dividend numbers (4500 / 20 shares)', () => {
      const parts = allocateProportionally(4500, [6, 4, 4, 4, 1, 1]);
      expect(parts).toEqual([1350, 900, 900, 900, 225, 225]);
      expect(sumMoney(parts)).toBe(4500);
    });

    it('handles zero totals, zero weights and negatives', () => {
      expect(allocateProportionally(0, [1, 2])).toEqual([0, 0]);
      expect(allocateProportionally(50, [0, 0])).toEqual([0, 0]);
      expect(allocateProportionally(-100, [1, 1])).toEqual([-50, -50]);
      expect(allocateProportionally(10, [])).toEqual([]);
    });

    it('never drifts on random data', () => {
      let seed = 42;
      const random = () => {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        return seed / 2147483648;
      };
      for (let run = 0; run < 500; run += 1) {
        const total = roundMoney(random() * 100000);
        const weights = Array.from({ length: 1 + Math.floor(random() * 8) }, () =>
          0.5 + random() * 10
        );
        const parts = allocateProportionally(total, weights);
        expect(sumMoney(parts)).toBe(total);
        expect(Math.min(...parts)).toBeGreaterThanOrEqual(0);
      }
    });
  });

  describe('allocateEvenly', () => {
    it('distributes leftover centavos instead of dropping them', () => {
      expect(allocateEvenly(10, 3)).toEqual([3.34, 3.33, 3.33]);
      expect(sumMoney(allocateEvenly(10, 3))).toBe(10);
      expect(allocateEvenly(100, 0)).toEqual([]);
    });
  });
});
