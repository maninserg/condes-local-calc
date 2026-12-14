/**
 * Тесты модуля «Размазывание арматуры по длине КЭ».
 *
 * На входе — погонные площади q, см²/м. Средняя величина — средневзвешенное
 * по длине: q̄ = Σ(qᵢ·lᵢ)/Σl. Эталоны проверяются арифметикой, а не выводом.
 */

import { describe, expect, it } from 'vitest';
import { rebarSmear, weightedAverageArea } from '../../../src/modules/rebar-smear/module';
import type { ResultRow } from '../../../src/core/types';

/** Значение строки результата по подписи. */
function rowValue(
  label: string,
  rows: readonly ResultRow[] | undefined,
): number | string | undefined {
  return rows?.find((row) => row.label === label)?.value;
}

/** Все строки всех групп результата. */
function allRows(values: Record<string, number | string>): ResultRow[] {
  return rebarSmear.compute(values).groups.flatMap((group) => [...group.rows]);
}

/** Средняя погонная площадь для набора значений. */
function averageOf(values: Record<string, number | string>): number {
  return Number(rowValue('Средняя погонная площадь', allRows(values)));
}

describe('weightedAverageArea', () => {
  it('при одинаковой интенсивности даёт ту же интенсивность', () => {
    expect(weightedAverageArea([1, 1, 1], [2, 2, 2])).toBeCloseTo(2, 10);
    expect(weightedAverageArea([1, 1, 8], [2, 2, 2])).toBeCloseTo(2, 10);
    expect(weightedAverageArea([0.5, 4, 9], [3, 3, 3])).toBeCloseTo(3, 10);
  });

  it('взвешивает интенсивность по длине элемента', () => {
    // (1·1 + 1·1 + 2·10) / 4 = 22/4 = 5,5
    expect(weightedAverageArea([1, 1, 2], [1, 1, 10])).toBeCloseTo(5.5, 10);
  });

  it('длинный элемент с малой интенсивностью тянет среднее вниз', () => {
    // (2·1 + 2·1 + 0,5·8) / 10 = 8/10 = 0,8
    expect(weightedAverageArea([1, 1, 8], [2, 2, 0.5])).toBeCloseTo(0.8, 10);
  });

  it('возвращает NaN при нулевой суммарной длине', () => {
    expect(weightedAverageArea([0, 0, 0], [1, 1, 1])).toBeNaN();
  });

  it('устойчив к разной длине массивов', () => {
    expect(weightedAverageArea([2], [4, 99])).toBeCloseTo(4, 10);
  });
});

describe('rebarSmear: описание модуля', () => {
  it('относится к разделу КЖ и имеет шесть числовых параметров', () => {
    expect(rebarSmear.sectionId).toBe('rc');
    expect(rebarSmear.params).toHaveLength(6);
    expect(rebarSmear.params.every((param) => param.kind === 'number')).toBe(true);
  });

  it('длины в метрах, площади — погонные, см²/м', () => {
    const units = rebarSmear.params.map((param) => param.unit);

    expect(units.filter((unit) => unit === 'м')).toHaveLength(3);
    expect(units.filter((unit) => unit === 'см²/м')).toHaveLength(3);
  });

  it('подписывает площади как погонные', () => {
    const areaParams = rebarSmear.params.filter((param) => param.unit === 'см²/м');

    for (const param of areaParams) {
      expect(param.label).toContain('Погонная площадь');
    }
  });

  it('длины по умолчанию — 0,5 м, площади — 2 см²/м', () => {
    const defaults = rebarSmear.params.map((param) => param.default);

    expect(defaults).toEqual([0.5, 0.5, 0.5, 2, 2, 2]);
  });

  it('имеет адрес и допуск сверки', () => {
    expect(rebarSmear.id).toBe('rebar-smear');
    expect(rebarSmear.tolerancePercent).toBeCloseTo(0.1, 10);
  });
});

describe('rebarSmear.compute', () => {
  it('на значениях по умолчанию даёт 2 см²/м', () => {
    const values = { l1: 1, l2: 1, l3: 1, a1: 2, a2: 2, a3: 2 };

    expect(rebarSmear.compute(values).ok).toBe(true);
    expect(averageOf(values)).toBeCloseTo(2, 10);
  });

  it('одинаковая интенсивность не зависит от длин элементов', () => {
    const short = { l1: 1, l2: 1, l3: 1, a1: 2.5, a2: 2.5, a3: 2.5 };
    const long = { l1: 0.5, l2: 3, l3: 12, a1: 2.5, a2: 2.5, a3: 2.5 };

    expect(averageOf(short)).toBeCloseTo(2.5, 10);
    expect(averageOf(long)).toBeCloseTo(2.5, 10);
  });

  it('считает Σ(qᵢ·lᵢ)/Σl, а не среднее арифметическое интенсивностей', () => {
    const values = { l1: 1, l2: 1, l3: 2, a1: 1, a2: 1, a3: 10 };
    const average = averageOf(values);

    expect(average).toBeCloseTo(5.5, 10);
    expect(average).not.toBeCloseTo(4, 1); // простое среднее (1+1+10)/3
  });

  it('выводит суммарную длину и приведённую площадь', () => {
    const values = { l1: 2, l2: 3, l3: 5, a1: 1, a2: 2, a3: 3 };
    const rows = allRows(values);

    expect(Number(rowValue('Суммарная длина', rows))).toBeCloseTo(10, 10);
    // 2·1 + 3·2 + 5·3 = 23
    expect(Number(rowValue('Приведённая площадь', rows))).toBeCloseTo(23, 10);
    expect(Number(rowValue('Средняя погонная площадь', rows))).toBeCloseTo(2.3, 10);
  });

  it('переводит результат в мм²/м', () => {
    const values = { l1: 1, l2: 1, l3: 1, a1: 3, a2: 3, a3: 3 };
    const rows = allRows(values);

    expect(Number(rowValue('Средняя в мм²/м', rows))).toBeCloseTo(300, 10);
  });

  it('выводит погонную площадь каждого элемента как введено', () => {
    const values = { l1: 1, l2: 2, l3: 4, a1: 2, a2: 4, a3: 6 };
    const rows = allRows(values);

    expect(Number(rowValue('КЭ 1', rows))).toBeCloseTo(2, 10);
    expect(Number(rowValue('КЭ 2', rows))).toBeCloseTo(4, 10);
    expect(Number(rowValue('КЭ 3', rows))).toBeCloseTo(6, 10);
  });

  it('ключевой результат помечен для крупной карточки', () => {
    const result = rebarSmear.compute({ l1: 1, l2: 1, l3: 1, a1: 2, a2: 2, a3: 2 });
    const emphasized = result.groups.flatMap((group) => group.rows).filter((row) => row.emphasis);

    expect(emphasized).toHaveLength(1);
    expect(emphasized[0]?.unit).toBe('см²/м');
    expect(emphasized[0]?.formula).toContain('Σ(qᵢ·lᵢ)');
  });

  it('понимает строки с запятой как десятичный разделитель', () => {
    const values = { l1: '1,5', l2: '1,5', l3: '3', a1: '1,5', a2: '1,5', a3: '1,5' };

    expect(rebarSmear.compute(values).ok).toBe(true);
    expect(averageOf(values)).toBeCloseTo(1.5, 10);
  });

  it('предупреждает о нулевой погонной площади элемента', () => {
    const result = rebarSmear.compute({ l1: 1, l2: 1, l3: 1, a1: 0, a2: 2, a3: 2 });

    expect(result.ok).toBe(true);
    expect(result.warnings.join(' ')).toContain('равна нулю');
  });

  it('предупреждает о сильной неравномерности армирования', () => {
    const result = rebarSmear.compute({ l1: 1, l2: 1, l3: 1, a1: 1, a2: 1, a3: 10 });

    expect(result.warnings.join(' ')).toContain('в 10,0 раза');
  });

  it('не предупреждает при ровном армировании', () => {
    const result = rebarSmear.compute({ l1: 1, l2: 2, l3: 3, a1: 3, a2: 3, a3: 3 });

    expect(result.warnings).toHaveLength(0);
  });

  it('отказывается считать при нулевой или отрицательной длине', () => {
    for (const length of [0, -1]) {
      const result = rebarSmear.compute({ l1: length, l2: 1, l3: 1, a1: 2, a2: 2, a3: 2 });

      expect(result.ok).toBe(false);
      expect(result.warnings[0]).toContain('положительными');
      expect(result.groups).toHaveLength(0);
    }
  });

  it('отказывается считать при отрицательной погонной площади', () => {
    const result = rebarSmear.compute({ l1: 1, l2: 1, l3: 1, a1: -2, a2: 2, a3: 2 });

    expect(result.ok).toBe(false);
    expect(result.warnings[0]).toContain('неотрицательными');
  });

  it('поясняет формулу и границы применимости', () => {
    const result = rebarSmear.compute({ l1: 1, l2: 1, l3: 1, a1: 2, a2: 2, a3: 2 });
    const notes = result.notes.join(' ');

    expect(notes).toContain('подготовка расчётной схемы');
    expect(notes).toContain('взвешена по длине');
  });

  it('результат монотонен: больше интенсивность — больше средняя', () => {
    const less = averageOf({ l1: 1, l2: 1, l3: 1, a1: 1, a2: 1, a3: 1 });
    const more = averageOf({ l1: 1, l2: 1, l3: 1, a1: 2, a2: 2, a3: 2 });

    expect(more).toBeGreaterThan(less);
  });
});
