/**
 * Seeded random number generator for reproducible benchmarks
 *
 * Copyright 2026 PhotoStructure Inc.
 * MIT License (see LICENSE file)
 */

/**
 * Seeded random number generator
 */
export interface SeededRandom {
  /** Generate random number in [0, 1) */
  random(): number;
  /** Generate random number from standard normal distribution (mean=0, stddev=1) */
  randn(): number;
}

/**
 * Create a seeded random number generator
 *
 * Uses splitmix64 algorithm with full 64-bit state via BigInt.
 * Period: 2^64. Passes BigCrush and PractRand statistical tests.
 *
 * @param seed - Seed value
 * @returns Seeded random number generator
 */
export function createSeededRandom(seed: number): SeededRandom {
  let state = BigInt(seed);

  // For Box-Muller transform
  let spare: number | null = null;

  function nextU64(): bigint {
    state = BigInt.asUintN(64, state + 0x9e3779b97f4a7c15n);
    let z = state;
    z = BigInt.asUintN(64, (z ^ (z >> 30n)) * 0xbf58476d1ce4e5b9n);
    z = BigInt.asUintN(64, (z ^ (z >> 27n)) * 0x94d049bb133111ebn);
    return z ^ (z >> 31n);
  }

  return {
    random(): number {
      // Use upper 53 bits for full double precision in [0, 1)
      return Number(nextU64() >> 11n) / 2 ** 53;
    },

    randn(): number {
      // Box-Muller transform to generate standard normal distribution
      if (spare !== null) {
        const result = spare;
        spare = null;
        return result;
      }

      let u: number, v: number, s: number;
      do {
        u = this.random() * 2 - 1;
        v = this.random() * 2 - 1;
        s = u * u + v * v;
      } while (s >= 1 || s === 0);

      const mul = Math.sqrt((-2 * Math.log(s)) / s);
      spare = v * mul;
      return u * mul;
    },
  };
}
