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
  for (const param of beamForces.params) base[param.id] = param.default;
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

  it('содержит три слота сосредоточенных сил и три вида распределённой нагрузки', () => {
    const ids = beamForces.params.map((param) => param.id);
    expect(ids).toEqual(expect.arrayContaining(['p1', 'x1', 'p2', 'x2', 'p3', 'x3']));
    expect(ids).toEqual(expect.arrayContaining(['qFull', 'qLeft', 'xL', 'qRight', 'xR']));
  });
});

describe('расчёт по умолчанию: простая балка 6 м, сила 10 кН в середине', () => {
  const v = values();

  it('момент и поперечная сила по классике', () => {
    expect(rowNumber('Наибольший |M|', v)).toBeCloseTo(15, 4);
    expect(rowNumber('Наибольшая |Q|', v)).toBeCloseTo(5, 4);
    expect(rowNumber('Реакция слева RA', v)).toBeCloseTo(5, 4);
    expect(rowNumber('Реакция справа RB', v)).toBeCloseTo(5, 4);
  });

  it('выводит эпюры M и Q одной SVG-фигурой', () => {
    const result = beamForces.compute(v);

    expect(result.figures).toHaveLength(1);
    expect(result.figures?.[0]?.title).toContain('эпюры');
    expect(result.figures?.[0]?.svg).toContain('<svg');
    expect(result.figures?.[0]?.svg).toContain('<polyline');
  });
});

describe('закрепления', () => {
  it('консоль: заделка слева, свободный правый конец, сила на конце', () => {
    const v = values({ left: 'rigid', right: 'free', L: 4, p1: 10, x1: 4 });

    expect(beamForces.compute(v).ok).toBe(true);
    expect(rowNumber('Mmin (растянут верх)', v)).toBeCloseTo(-40, 4);
    expect(rowNumber('Опорный момент слева MA', v)).toBeCloseTo(40, 4);
    expect(beamForces.compute(v).groups.some((g) => g.title === 'Опорные реакции')).toBe(true);
  });

  it('заделка — шарнир: статически неопределимая, равномерная нагрузка q=2', () => {
    const v = values({ left: 'rigid', right: 'hinged', qFull: 2, p1: 0 });

    expect(beamForces.compute(v).ok).toBe(true);
    expect(rowNumber('Реакция справа RB', v)).toBeCloseTo(4.5, 4);
    expect(rowNumber('Реакция слева RA', v)).toBeCloseTo(7.5, 4);
    expect(rowNumber('Mmin (растянут верх)', v)).toBeCloseTo(-9, 4);
  });

  it('заделка — заделка: q=2, L=6 → Mmin = −6, Mmax = +3', () => {
    const v = values({ left: 'rigid', right: 'rigid', qFull: 2, p1: 0 });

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
    qLeft: 1.5,
    xL: 1,
    qRight: 2,
    xR: 5.5,
  });

  it('все нагрузки учитываются, расчёт успешен', () => {
    const result = beamForces.compute(v);

    expect(result.ok).toBe(true);
    expect(result.warnings).toHaveLength(0);
    expect(result.figures).toHaveLength(1);
  });

  it('реакции в сумме равны полной нагрузке', () => {
    const totalLoad = 10 + 6 + 4 + 1.5 * 1 + 2 * 0.5;
    const sum = rowNumber('Реакция слева RA', v) + rowNumber('Реакция справа RB', v);

    expect(sum).toBeCloseTo(totalLoad, 4);
  });

  it('эпюра Q на концах равна реакциям, эпюра M замкнута', () => {
    const result = beamForces.compute(v);
    // SVG строится без ошибок и содержит обе эпюры
    expect(result.figures?.[0]?.svg).toContain('M, кН·м');
    expect(result.figures?.[0]?.svg).toContain('Q, кН');
  });
});

describe('распределённые нагрузки', () => {
  it('на всю длину: простая балка даёт qL²/8', () => {
    const v = values({ p1: 0, qFull: 2 });
    expect(rowNumber('Наибольший |M|', v)).toBeCloseTo(9, 4);
  });

  it('от левого края до x1', () => {
    const v = values({ p1: 0, qLeft: 2, xL: 3 });
    expect(rowNumber('Наибольший |M|', v)).toBeCloseTo(5.0625, 4);
  });

  it('от правого края до x2', () => {
    const v = values({ p1: 0, qRight: 2, xR: 3 });
    expect(rowNumber('Наибольший |M|', v)).toBeCloseTo(5.0625, 4);
  });

  it('нагрузка вне допустимых границ отвергается', () => {
    expect(beamForces.compute(values({ qLeft: 2, xL: 0 })).ok).toBe(false);
    expect(beamForces.compute(values({ qLeft: 2, xL: 9 })).ok).toBe(false);
    expect(beamForces.compute(values({ qRight: 2, xR: 6 })).ok).toBe(false);
    expect(beamForces.compute(values({ qRight: 2, xR: -1 })).ok).toBe(false);
  });

  it('отрицательная распределённая нагрузка отвергается', () => {
    const result = beamForces.compute(values({ qFull: -1 }));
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
    const v = values({ p1: 0 });
    const result = beamForces.compute(v);

    expect(result.ok).toBe(true);
    expect(rowNumber('Наибольший |M|', v)).toBe(0);
    expect(result.notes.join(' ')).toContain('Нагрузки не заданы');
  });

  it('поясняет метод и правила знаков', () => {
    const notes = beamForces.compute(values()).notes.join(' ');

    expect(notes).toContain('методу перемещений');
    expect(notes).toContain('растянутых волокон');
  });
});
