/**
 * Тесты модуля «Размазывание арматуры по длине КЭ».
 *
 * Эталон проверяется арифметикой, а не выводом программы: средняя погонная
 * площадь — это ΣAs / Σl, то есть средневзвешенное по длине, а не среднее
 * арифметическое площадей.
 */

import { describe, expect, it } from 'vitest';
import { rebarSmear, smearedArea } from '../../../src/modules/rebar-smear/module';
import type { ResultRow } from '../../../src/core/types';

/** Значение строки результата по подписи. */
function rowValue(label: string, rows: readonly ResultRow[] | undefined): number | string | undefined {
  return rows?.find((row) => row.label === label)?.value;
}

/** Все строки всех групп результата. */
function allRows(values: Record<string, number | string>): ResultRow[] {
  return rebarSmear.compute(values).groups.flatMap((group) => [...group.rows]);
}

describe('smearedArea', () => {
  it('делит сумму площадей на сумму длин', () => {
    expect(smearedArea([1, 1, 1], [2, 2, 2])).toBeCloseTo(2, 10);
    expect(smearedArea([1, 1, 1], [1, 2, 3])).toBeCloseTo(2, 10);
  });

  it('взвешивает по длине: длинный элемент влияет сильнее', () => {
    // 6 см² на 10 м = 0,6 см²/м, хотя простое среднее площадей равно 2
    expect(smearedArea([1, 1, 8], [2, 2, 2])).toBeCloseTo(0.6, 10);
  });

  it('возвращает NaN при нулевой суммарной длине', () => {
    expect(smearedArea([0, 0, 0], [1, 1, 1])).toBeNaN();
  });

  it('устойчив к разной длине массивов', () => {
    expect(smearedArea([2], [4, 99])).toBeCloseTo(2, 10);
  });
});

describe('rebarSmear: описание модуля', () => {
  it('относится к разделу КЖ и имеет шесть числовых параметров', () => {
    expect(rebarSmear.sectionId).toBe('rc');
    expect(rebarSmear.params).toHaveLength(6);
    expect(rebarSmear.params.every((param) => param.kind === 'number')).toBe(true);
  });

  it('длины задаются в метрах, площади — в см²', () => {
    const units = rebarSmear.params.map((param) => param.unit);
    expect(units.filter((unit) => unit === 'м')).toHaveLength(3);
    expect(units.filter((unit) => unit === 'см²')).toHaveLength(3);
  });

  it('имеет адрес и допуск сверки', () => {
    expect(rebarSmear.id).toBe('rebar-smear');
    expect(rebarSmear.tolerancePercent).toBeCloseTo(0.1, 10);
  });
});

describe('rebarSmear.compute', () => {
  it('на значениях по умолчанию даёт 2 см²/м', () => {
    const values = { l1: 1, l2: 1, l3: 1, a1: 2, a2: 2, a3: 2 };
    const result = rebarSmear.compute(values);

    expect(result.ok).toBe(true);
    expect(Number(rowValue('Средняя площадь армирования', allRows(values)))).toBeCloseTo(2, 10);
  });

  it('считает ΣAs / Σl, а не среднее арифметическое площадей', () => {
    const values = { l1: 1, l2: 1, l3: 8, a1: 2, a2: 2, a3: 2 };
    const result = rebarSmear.compute(values);
    const average = Number(rowValue('Средняя площадь армирования', allRows(values)));

    expect(result.ok).toBe(true);
    expect(average).toBeCloseTo(0.6, 10);
    expect(average).not.toBeCloseTo(2, 1);
  });

  it('выводит суммы длин и площадей', () => {
    const values = { l1: 2, l2: 3, l3: 5, a1: 4, a2: 6, a3: 10 };
    const rows = allRows(values);

    expect(Number(rowValue('Суммарная длина', rows))).toBeCloseTo(10, 10);
    expect(Number(rowValue('Суммарная площадь', rows))).toBeCloseTo(20, 10);
    expect(Number(rowValue('Средняя площадь армирования', rows))).toBeCloseTo(2, 10);
  });

  it('переводит результат в мм²/м', () => {
    const values = { l1: 1, l2: 1, l3: 1, a1: 3, a2: 3, a3: 3 };
    const rows = allRows(values);

    expect(Number(rowValue('Средняя площадь в мм²/м', rows))).toBeCloseTo(300, 10);
  });

  it('выводит погонную площадь каждого элемента', () => {
    const values = { l1: 1, l2: 2, l3: 4, a1: 2, a2: 2, a3: 2 };
    const rows = allRows(values);

    expect(Number(rowValue('КЭ 1', rows))).toBeCloseTo(2, 10);
    expect(Number(rowValue('КЭ 2', rows))).toBeCloseTo(1, 10);
    expect(Number(rowValue('КЭ 3', rows))).toBeCloseTo(0.5, 10);
  });

  it('ключевой результат помечен для крупной карточки', () => {
    const result = rebarSmear.compute({ l1: 1, l2: 1, l3: 1, a1: 2, a2: 2, a3: 2 });
    const emphasized = result.groups.flatMap((group) => group.rows).filter((row) => row.emphasis);

    expect(emphasized).toHaveLength(1);
    expect(emphasized[0]?.unit).toBe('см²/м');
  });

  it('понимает строки с запятой как десятичный разделитель', () => {
    const values = { l1: '1,5', l2: '1,5', l3: '3', a1: '3', a2: '3', a3: '6' };
    const result = rebarSmear.compute(values);
    const average = Number(rowValue('Средняя площадь армирования', allRows(values)));

    expect(result.ok).toBe(true);
    expect(average).toBeCloseTo(2, 10);
  });

  it('предупреждает о нулевой площади отдельного элемента', () => {
    const result = rebarSmear.compute({ l1: 1, l2: 1, l3: 1, a1: 0, a2: 2, a3: 2 });

    expect(result.ok).toBe(true);
    expect(result.warnings.join(' ')).toContain('равна нулю');
  });

  it('предупреждает о сильной неравномерности', () => {
    const result = rebarSmear.compute({ l1: 1, l2: 1, l3: 1, a1: 1, a2: 1, a3: 10 });

    expect(result.warnings.join(' ')).toContain('в 10,0 раза');
  });

  it('не предупреждает о неравномерности при ровном армировании', () => {
    const result = rebarSmear.compute({ l1: 1, l2: 2, l3: 3, a1: 2, a2: 4, a3: 6 });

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

  it('отказывается считать при отрицательной площади', () => {
    const result = rebarSmear.compute({ l1: 1, l2: 1, l3: 1, a1: -2, a2: 2, a3: 2 });

    expect(result.ok).toBe(false);
    expect(result.warnings[0]).toContain('неотрицательными');
  });

  it('всегда даёт пояснение о границах применимости', () => {
    const result = rebarSmear.compute({ l1: 1, l2: 1, l3: 1, a1: 2, a2: 2, a3: 2 });

    expect(result.notes.join(' ')).toContain('подготовка расчётной схемы');
  });

  it('результат монотонен: больше площади — больше средняя', () => {
    const less = rebarSmear.compute({ l1: 1, l2: 1, l3: 1, a1: 1, a2: 1, a3: 1 });
    const more = rebarSmear.compute({ l1: 1, l2: 1, l3: 1, a1: 2, a2: 2, a3: 2 });

    const value = (result: ReturnType<typeof rebarSmear.compute>): number =>
      Number(
        result.groups
          .flatMap((group) => group.rows)
          .find((row) => row.label === 'Средняя площадь армирования')?.value ?? 0,
      );

    expect(value(more)).toBeGreaterThan(value(less));
  });
});
