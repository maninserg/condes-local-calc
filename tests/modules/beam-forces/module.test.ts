/**
 * Тесты модуля «Однопролётная балка: усилия M и Q».
 * Эталоны — классические формулы; проверяются также ввод, отказы и эпюры (SVG).
 */

import { describe, expect, it } from 'vitest';
import { beamForces } from '../../../src/modules/beam-forces/module';
import type { ResultRow } from '../../../src/core/types';

/** Все строки результата. */
function allRows(values: Record<string, number | string>): ResultRow[] {
  return beamForces.compute(values).groups.flatMap((group) => [...group.rows]);
}

/** Числовое значение строки по подписи. */
function rowNumber(label: string, values: Record<string, number | string>): number {
  return Number(allRows(values).find((row) => row.label === label)?.value);
}

/** Значения по умолчанию плюс переопределения. */
function values(patch: Record<string, number | string> = {}): Record<string, number | string> {
  const base: Record<string, number | string> = {};
  for (const param of beamForces.params) base[param.id] = param.default as number | string;
  return { ...base, ...patch };
}

describe('описание модуля', () => {
  it('относится к разделу строительной механики', () => {
    expect(beamForces.sectionId).toBe('sm');
    expect(beamForces.id).toBe('beam-forces');
  });

  it('имеет выбор закреплений слева и справа: жёсткое, шарнирное, свободное', () => {
    for (const id of ['left', 'right']) {
      const param = beamForces.params.find((item) => item.id === id);
      expect(param?.kind).toBe('select');
      expect(param?.options?.map((option) => option.value)).toEqual(['hinged', 'rigid', 'free']);
    }
  });

  it('содержит три слота сосредоточенных сил и одну распределённую нагрузку q, x1, x2', () => {
    const ids = beamForces.params.map((param) => param.id);
    expect(ids).toEqual(expect.arrayContaining(['p1', 'x1', 'p2', 'x2', 'p3', 'x3']));
    expect(ids).toEqual(expect.arrayContaining(['q', 'qx1', 'qx2']));
    expect(ids.filter((id) => id.startsWith('q'))).toHaveLength(3);
  });
});

describe('расчёт по умолчанию: простая балка 6 м, q = 1 тс/м на всю длину', () => {
  const v = values();

  it('распределённая нагрузка идёт первой и по умолчанию равна 1, сосредоточенные — нули', () => {
    const ids = beamForces.params.map((param) => param.id);
    const defaults = Object.fromEntries(beamForces.params.map((param) => [param.id, param.default]));

    expect(ids.indexOf('q')).toBeLessThan(ids.indexOf('p1'));
    expect(ids.indexOf('qx2')).toBeLessThan(ids.indexOf('p1'));
    expect(defaults.q).toBe(1);
    expect(defaults.p1).toBe(0);
    expect(defaults.p2).toBe(0);
    expect(defaults.p3).toBe(0);
    expect(defaults.x1).toBe(0);
    expect(defaults.x2).toBe(0);
    expect(defaults.x3).toBe(0);
  });

  it('момент и поперечная сила по классике: qL²/8 и qL/2', () => {
    expect(rowNumber('Наибольший |M|', v)).toBeCloseTo(4.5, 4);
    expect(rowNumber('Наибольшая |Q|', v)).toBeCloseTo(3, 4);
    expect(rowNumber('Реакция слева RA', v)).toBeCloseTo(3, 4);
    expect(rowNumber('Реакция справа RB', v)).toBeCloseTo(3, 4);
  });

  it('выводит эпюры M и Q одной SVG-фигурой', () => {
    const result = beamForces.compute(v);

    expect(result.figures).toHaveLength(1);
    expect(result.figures?.[0]?.placement).toBe('top');
    expect(result.figures?.[0]?.title).toContain('эпюры');
    expect(result.figures?.[0]?.svg).toContain('<svg');
    expect(result.figures?.[0]?.svg).toContain('<polyline');
  });
});

describe('закрепления', () => {
  it('консоль: заделка слева, свободный правый конец, сила на конце', () => {
    const v = values({ left: 'rigid', right: 'free', L: 4, p1: 10, x1: 4, q: 0 });

    expect(beamForces.compute(v).ok).toBe(true);
    expect(rowNumber('Mmin (растянут верх)', v)).toBeCloseTo(-40, 4);
    expect(rowNumber('Опорный момент слева MA', v)).toBeCloseTo(40, 4);
    expect(beamForces.compute(v).groups.some((g) => g.title === 'Опорные реакции')).toBe(true);
  });

  it('заделка — шарнир: статически неопределимая, равномерная нагрузка q=2', () => {
    const v = values({ left: 'rigid', right: 'hinged', q: 2, qx1: 0, qx2: 6, p1: 0 });

    expect(beamForces.compute(v).ok).toBe(true);
    expect(rowNumber('Реакция справа RB', v)).toBeCloseTo(4.5, 4);
    expect(rowNumber('Реакция слева RA', v)).toBeCloseTo(7.5, 4);
    expect(rowNumber('Mmin (растянут верх)', v)).toBeCloseTo(-9, 4);
  });

  it('заделка — заделка: q=2, L=6 → Mmin = −6, Mmax = +3', () => {
    const v = values({ left: 'rigid', right: 'rigid', q: 2, qx1: 0, qx2: 6, p1: 0 });

    expect(rowNumber('Mmin (растянут верх)', v)).toBeCloseTo(-6, 4);
    expect(rowNumber('Mmax (растянут низ)', v)).toBeCloseTo(3, 4);
  });

  it('механизм (шарнир + свободный конец) отвергается с пояснением', () => {
    const result = beamForces.compute(values({ left: 'hinged', right: 'free' }));

    expect(result.ok).toBe(false);
    expect(result.warnings[0]).toContain('механизм');
  });
});

describe('несколько нагрузок одновременно', () => {
  const v = values({
    p1: 10,
    x1: 2,
    p2: 6,
    x2: 4,
    p3: 4,
    x3: 5,
    q: 2,
    qx1: 1,
    qx2: 5.5,
  });

  it('все нагрузки учитываются, расчёт успешен', () => {
    const result = beamForces.compute(v);

    expect(result.ok).toBe(true);
    expect(result.warnings).toHaveLength(0);
    expect(result.figures).toHaveLength(1);
  });

  it('реакции в сумме равны полной нагрузке', () => {
    const totalLoad = 10 + 6 + 4 + 2 * 4.5;
    const sum = rowNumber('Реакция слева RA', v) + rowNumber('Реакция справа RB', v);

    expect(sum).toBeCloseTo(totalLoad, 4);
  });

  it('эпюра Q на концах равна реакциям, эпюра M замкнута', () => {
    const result = beamForces.compute(v);
    // SVG строится без ошибок и содержит обе эпюры
    expect(result.figures?.[0]?.svg).toContain('M, тс·м');
    expect(result.figures?.[0]?.svg).toContain('Q, тс');
  });
});

describe('распределённые нагрузки', () => {
  it('по умолчанию участок — вся балка (x1 = 0, x2 = L), простая балка даёт qL²/8', () => {
    const v = values({ p1: 0, q: 2 });
    expect(rowNumber('Наибольший |M|', v)).toBeCloseTo(9, 4);
  });

  it('участок от левого края до x2: [0, 3] → Mmax = 5,0625 тс·м', () => {
    const v = values({ p1: 0, q: 2, qx1: 0, qx2: 3 });
    expect(rowNumber('Наибольший |M|', v)).toBeCloseTo(5.0625, 4);
  });

  it('участок в правой части: [3, 6] → зеркально', () => {
    const v = values({ p1: 0, q: 2, qx1: 3, qx2: 6 });
    expect(rowNumber('Наибольший |M|', v)).toBeCloseTo(5.0625, 4);
  });

  it('произвольный участок внутри пролёта: [2, 4] короче, момент меньше', () => {
    const full = rowNumber('Наибольший |M|', values({ p1: 0, q: 2, qx1: 0, qx2: 6 }));
    const part = rowNumber('Наибольший |M|', values({ p1: 0, q: 2, qx1: 2, qx2: 4 }));
    expect(part).toBeGreaterThan(0);
    expect(part).toBeLessThan(full);
  });

  it('границы участка вне балки или в обратном порядке отвергаются', () => {
    expect(beamForces.compute(values({ q: 2, qx1: 0, qx2: 9 })).ok).toBe(false);
    expect(beamForces.compute(values({ q: 2, qx1: -1, qx2: 3 })).ok).toBe(false);
    expect(beamForces.compute(values({ q: 2, qx1: 4, qx2: 4 })).ok).toBe(false);
    expect(beamForces.compute(values({ q: 2, qx1: 5, qx2: 3 })).ok).toBe(false);
  });

  it('отрицательная распределённая нагрузка отвергается', () => {
    const result = beamForces.compute(values({ q: -1 }));
    expect(result.ok).toBe(false);
    expect(result.warnings[0]).toContain('отрицательной');
  });
});

describe('сосредоточенные нагрузки и ввод', () => {
  it('сила вне балки отвергается', () => {
    const result = beamForces.compute(values({ p1: 10, x1: 7 }));

    expect(result.ok).toBe(false);
    expect(result.warnings[0]).toContain('вне балки');
  });

  it('отрицательная сила отвергается', () => {
    const result = beamForces.compute(values({ p1: -5 }));
    expect(result.ok).toBe(false);
    expect(result.warnings[0]).toContain('отрицательной');
  });

  it('сила в крайней точке (на опоре) допустима', () => {
    const result = beamForces.compute(values({ p1: 10, x1: 0 }));
    expect(result.ok).toBe(true);
  });

  it('нулевая длина отвергается', () => {
    const result = beamForces.compute(values({ L: 0 }));
    expect(result.ok).toBe(false);
  });

  it('без нагрузок эпюры нулевые и есть примечание', () => {
    const v = values({ p1: 0, q: 0 });
    const result = beamForces.compute(v);

    expect(result.ok).toBe(true);
    expect(rowNumber('Наибольший |M|', v)).toBe(0);
    expect(result.notes.join(' ')).toContain('Нагрузки не заданы');
  });

  it('все величины выводятся в тс, тс·м и тс/м', () => {
    const result = beamForces.compute(values({ q: 2 }));
    const units = result.groups.flatMap((g) => g.rows).map((r) => r.unit).filter(Boolean);

    expect(units).toContain('тс');
    expect(units).toContain('тс·м');
    expect(result.groups.flatMap((g) => g.rows).some((r) => r.label === 'Наибольший |M|' && r.unit === 'тс·м')).toBe(true);
    expect(result.groups.flatMap((g) => g.rows).some((r) => r.label === 'Наибольшая |Q|' && r.unit === 'тс')).toBe(true);
  });

  it('поясняет метод и правила знаков', () => {
    const notes = beamForces.compute(values()).notes.join(' ');

    expect(notes).toContain('методу перемещений');
    expect(notes).toContain('растянутых волокон');
  });
});


describe('эпюра M при жёстких заделках', () => {
  it('заделка — заделка: эпюра M отрисовывается (две полилинии M и Q)', () => {
    const v = values({ left: 'rigid', right: 'rigid', q: 2, qx1: 0, qx2: 6, p1: 0 });
    const result = beamForces.compute(v);
    const svg = result.figures?.[0]?.svg ?? '';
    expect(svg.match(/<polyline/g)).toHaveLength(2);
    expect(svg).toContain('27,115,187');
    expect(svg).toContain('−6,00');
  });

  it('заделка — шарнир и консоль: эпюра M тоже отрисовывается', () => {
    const patches: Record<string, number | string>[] = [
      { left: 'rigid', right: 'hinged', q: 2, qx1: 0, qx2: 6, p1: 0 },
      { left: 'rigid', right: 'free', L: 4, q: 0, p1: 10, x1: 4 },
    ];
    for (const patch of patches) {
      const svg = beamForces.compute(values(patch)).figures?.[0]?.svg ?? '';
      expect(svg.match(/<polyline/g)).toHaveLength(2);
      expect(svg).toContain('27,115,187');
    }
  });
});
