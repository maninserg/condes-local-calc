/**
 * Тесты решателя однопролётной балки.
 * Эталоны — классические формулы строительной механики, посчитанные вручную.
 */

import { describe, expect, it } from 'vitest';
import { solveBeam, type BeamProblem } from '../../../src/modules/beam-forces/solver';

const problem = (patch: Partial<BeamProblem>): BeamProblem => ({
  length: 6,
  left: 'hinged',
  right: 'hinged',
  points: [],
  dists: [],
  ...patch,
});

describe('простая балка (шарнир — шарнир)', () => {
  it('сосредоточенная сила в середине: R = P/2, Mmax = PL/4, Q = ±P/2', () => {
    const s = solveBeam(problem({ length: 4, points: [{ x: 2, p: 10 }] }));

    expect(s).not.toBeNull();
    expect(s?.reactions.rLeft).toBeCloseTo(5, 6);
    expect(s?.reactions.rRight).toBeCloseTo(5, 6);
    expect(s?.maxM.value).toBeCloseTo(10, 6);
    expect(s?.maxM.x).toBeCloseTo(2, 6);
    expect(s?.maxQ.value).toBeCloseTo(5, 6);
    expect(s?.minQ.value).toBeCloseTo(-5, 6);
  });

  it('сила не в середине: R_A = P·(L−a)/L, R_B = P·a/L', () => {
    const s = solveBeam(problem({ length: 6, points: [{ x: 2, p: 12 }] }));

    expect(s?.reactions.rLeft).toBeCloseTo(8, 6);
    expect(s?.reactions.rRight).toBeCloseTo(4, 6);
    expect(s?.maxM.value).toBeCloseTo((12 * 2 * 4) / 6, 6);
    expect(s?.maxM.x).toBeCloseTo(2, 6);
  });

  it('равномерная нагрузка на всю длину: Mmax = qL²/8 в середине', () => {
    const s = solveBeam(problem({ length: 6, dists: [{ a: 0, b: 6, q: 2 }] }));

    expect(s?.reactions.rLeft).toBeCloseTo(6, 6);
    expect(s?.reactions.rRight).toBeCloseTo(6, 6);
    expect(s?.maxM.value).toBeCloseTo((2 * 36) / 8, 6);
    expect(s?.maxM.x).toBeCloseTo(3, 6);
    expect(s?.maxQ.value).toBeCloseTo(6, 6);
    expect(s?.minQ.value).toBeCloseTo(-6, 6);
  });

  it('нагрузка только на левой части [0, 3]: R_B = 1,5, Mmax = 5,0625 (усилия в единицах нагрузки)', () => {
    const s = solveBeam(problem({ length: 6, dists: [{ a: 0, b: 3, q: 2 }] }));

    expect(s?.reactions.rLeft).toBeCloseTo(4.5, 6);
    expect(s?.reactions.rRight).toBeCloseTo(1.5, 6);
    expect(s?.maxM.value).toBeCloseTo(4.5 ** 2 / (2 * 2), 6);
    expect(s?.maxM.x).toBeCloseTo(2.25, 6);
  });

  it('нагрузка на правой части [4, 6]: зеркально', () => {
    const s = solveBeam(problem({ length: 6, dists: [{ a: 4, b: 6, q: 2 }] }));

    expect(s?.reactions.rRight).toBeCloseTo((2 * 2 * 5) / 6, 6);
    expect(s?.reactions.rLeft).toBeCloseTo(4 - (2 * 2 * 5) / 6, 6);
  });

  it('несколько сосредоточенных сил одновременно', () => {
    const s = solveBeam(
      problem({ length: 6, points: [{ x: 2, p: 10 }, { x: 4, p: 6 }] }),
    );

    // R_B = (10·2 + 6·4)/6 = 44/6
    expect(s?.reactions.rRight).toBeCloseTo(44 / 6, 6);
    expect(s?.reactions.rLeft).toBeCloseTo(16 - 44 / 6, 6);
    expect(s?.mAt(2)).toBeCloseTo((16 - 44 / 6) * 2, 6);
    expect(s?.mAt(4)).toBeCloseTo((44 / 6) * 2, 6);
  });

  it('эпюра замкнута: Q(0) = R_A, Q(L⁻) = −R_B, M(0) = M(L) = 0', () => {
    const s = solveBeam(problem({ length: 5, points: [{ x: 1.5, p: 7 }], dists: [{ a: 0, b: 5, q: 1.5 }] }));

    expect(s?.qAt(0.000001)).toBeCloseTo(s?.reactions.rLeft ?? Number.NaN, 4);
    expect(s?.qAt(5 - 0.000001)).toBeCloseTo(-(s?.reactions.rRight ?? Number.NaN), 4);
    expect(s?.mAt(0)).toBeCloseTo(0, 6);
    expect(s?.mAt(5)).toBeCloseTo(0, 6);
  });
});

describe('консольная балка (заделка — свободный конец)', () => {
  it('заделка слева, сила на конце: R = P, M = −PL', () => {
    const s = solveBeam(problem({ length: 4, left: 'rigid', right: 'free', points: [{ x: 4, p: 10 }] }));

    expect(s?.reactions.rLeft).toBeCloseTo(10, 6);
    expect(s?.reactions.rRight).toBe(0);
    expect(s?.mAt(0)).toBeCloseTo(-40, 6);
    expect(s?.minM.value).toBeCloseTo(-40, 6);
    expect(s?.mAt(2)).toBeCloseTo(-20, 6);
  });

  it('свободный левый конец, заделка справа: зеркально', () => {
    const s = solveBeam(problem({ length: 4, left: 'free', right: 'rigid', points: [{ x: 0, p: 10 }] }));

    expect(s?.reactions.rLeft).toBe(0);
    expect(s?.reactions.rRight).toBeCloseTo(10, 6);
    expect(s?.mAt(4)).toBeCloseTo(-40, 6);
  });

  it('равномерная нагрузка на консоли: M(0) = −qL²/2', () => {
    const s = solveBeam(problem({ length: 3, left: 'rigid', right: 'free', dists: [{ a: 0, b: 3, q: 2 }] }));

    expect(s?.mAt(0)).toBeCloseTo(-(2 * 9) / 2, 6);
    expect(s?.reactions.rLeft).toBeCloseTo(6, 6);
  });
});

describe('статически неопределимые схемы', () => {
  it('заделка слева + шарнир справа, q=2, L=6: R_B = 3qL/8, M(0) = −qL²/8', () => {
    const s = solveBeam(problem({ length: 6, left: 'rigid', right: 'hinged', dists: [{ a: 0, b: 6, q: 2 }] }));

    expect(s?.reactions.rRight).toBeCloseTo((3 * 2 * 6) / 8, 4);
    expect(s?.reactions.rLeft).toBeCloseTo((5 * 2 * 6) / 8, 4);
    expect(s?.mAt(0)).toBeCloseTo(-(2 * 36) / 8, 4);
    expect(s?.mAt(6)).toBeCloseTo(0, 4);
  });

  it('шарнир слева + заделка справа: зеркально', () => {
    const s = solveBeam(problem({ length: 6, left: 'hinged', right: 'rigid', dists: [{ a: 0, b: 6, q: 2 }] }));

    expect(s?.reactions.rLeft).toBeCloseTo((3 * 2 * 6) / 8, 4);
    expect(s?.reactions.rRight).toBeCloseTo((5 * 2 * 6) / 8, 4);
    expect(s?.mAt(6)).toBeCloseTo(-(2 * 36) / 8, 4);
    expect(s?.mAt(0)).toBeCloseTo(0, 4);
  });

  it('заделка — заделка, q=2, L=6: M(0) = −qL²/12, M(3) = +qL²/24', () => {
    const s = solveBeam(problem({ length: 6, left: 'rigid', right: 'rigid', dists: [{ a: 0, b: 6, q: 2 }] }));

    expect(s?.reactions.rLeft).toBeCloseTo(6, 4);
    expect(s?.reactions.rRight).toBeCloseTo(6, 4);
    expect(s?.mAt(0)).toBeCloseTo(-(2 * 36) / 12, 4);
    expect(s?.mAt(3)).toBeCloseTo((2 * 36) / 24, 4);
    expect(s?.mAt(6)).toBeCloseTo(-(2 * 36) / 12, 4);
  });

  it('заделка — заделка, сила в середине: M(0) = −PL/8, Mсередина = +PL/8', () => {
    const s = solveBeam(problem({ length: 4, left: 'rigid', right: 'rigid', points: [{ x: 2, p: 10 }] }));

    expect(s?.mAt(0)).toBeCloseTo(-5, 4);
    expect(s?.mAt(2)).toBeCloseTo(5, 4);
    expect(s?.mAt(4)).toBeCloseTo(-5, 4);
  });
});

describe('геометрически изменяемые схемы', () => {
  it('шарнир + свободный конец — механизм', () => {
    expect(solveBeam(problem({ left: 'hinged', right: 'free' }))).toBeNull();
    expect(solveBeam(problem({ left: 'free', right: 'hinged' }))).toBeNull();
  });

  it('оба конца свободны — механизм', () => {
    expect(solveBeam(problem({ left: 'free', right: 'free' }))).toBeNull();
  });

  it('нулевая длина — null', () => {
    expect(solveBeam(problem({ length: 0 }))).toBeNull();
  });
});
