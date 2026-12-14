/**
 * Тесты модуля «Размазывание арматуры по длине КЭ».
 *
 * На входе — погонные площади q, см²/м. Средняя величина — средневзвешенное
 * по длине: q̄ = Σ(qᵢ·lᵢ)/Σl по тем элементам, у которых длина больше нуля.
 * Эталоны проверяются арифметикой, а не выводом программы.
 */

import { describe, expect, it } from 'vitest';
import {
  activeIndexes,
  rebarSmear,
  weightedAverageArea,
} from '../../../src/modules/rebar-smear/module';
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
  });

  it('взвешивает интенсивность по длине элемента', () => {
    // (1·1 + 1·1 + 2·10) / 4 = 22/4 = 5,5
    expect(weightedAverageArea([1, 1, 2], [1, 1, 10])).toBeCloseTo(5.5, 10);
  });

  it('пропускает элементы с нулевой длиной', () => {
    expect(weightedAverageArea([1, 0, 1], [2, 999, 4])).toBeCloseTo(3, 10);
    expect(weightedAverageArea([0, 0, 2], [999, 999, 1.5])).toBeCloseTo(1.5, 10);
  });

  it('возвращает NaN, когда все длины нулевые', () => {
    expect(weightedAverageArea([0, 0, 0], [1, 1, 1])).toBeNaN();
  });
});

describe('activeIndexes', () => {
  it('возвращает индексы элементов с положительной длиной', () => {
    expect(activeIndexes([1, 0, 2])).toEqual([0, 2]);
    expect(activeIndexes([0.5, 0.5, 0.5])).toEqual([0, 1, 2]);
  });

  it('возвращает пустой список, если все длины нулевые', () => {
    expect(activeIndexes([0, 0, 0])).toEqual([]);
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

  it('длины по умолчанию — 0,5 м, площади — 2 см²/м', () => {
    expect(rebarSmear.params.map((param) => param.default)).toEqual([0.5, 0.5, 0.5, 2, 2, 2]);
  });

  it('разрешает нулевую длину и подсказывает, что это значит', () => {
    const lengthParams = rebarSmear.params.filter((param) => param.unit === 'м');

    for (const param of lengthParams) {
      expect(param.min).toBe(0);
      expect(param.hint).toContain('не учитывается');
    }
  });

  it('имеет адрес и допуск сверки', () => {
    expect(rebarSmear.id).toBe('rebar-smear');
    expect(rebarSmear.tolerancePercent).toBeCloseTo(0.1, 10);
  });
});

describe('rebarSmear.normalize', () => {
  it('обнуляет площадь элемента с нулевой длиной', () => {
    const values = { l1: 1, l2: 0, l3: 0.5, a1: 3, a2: 7, a3: 4 };
    const next = rebarSmear.normalize?.(values);

    expect(next).toEqual({ l1: 1, l2: 0, l3: 0.5, a1: 3, a2: 0, a3: 4 });
  });

  it('не трогает площади элементов с положительной длиной', () => {
    const values = { l1: 2, l2: 3, l3: 4, a1: 1, a2: 2, a3: 3 };

    expect(rebarSmear.normalize?.(values)).toEqual(values);
  });

  it('не меняет исходный объект', () => {
    const values = { l1: 0, l2: 1, l3: 1, a1: 5, a2: 1, a3: 1 };
    rebarSmear.normalize?.(values);

    expect(values.a1).toBe(5);
  });

  it('понимает длины, введённые строкой с запятой', () => {
    const next = rebarSmear.normalize?.({ l1: '0,0', l2: '1', l3: '1', a1: 9, a2: 1, a3: 1 });

    expect(next?.a1).toBe(0);
  });
});

describe('rebarSmear.compute', () => {
  it('на значениях по умолчанию даёт 2 см²/м', () => {
    const values = { l1: 0.5, l2: 0.5, l3: 0.5, a1: 2, a2: 2, a3: 2 };

    expect(rebarSmear.compute(values).ok).toBe(true);
    expect(averageOf(values)).toBeCloseTo(2, 10);
  });

  it('работает для одного элемента: средняя равна его интенсивности', () => {
    const values = { l1: 2.5, l2: 0, l3: 0, a1: 2.4, a2: 0, a3: 0 };

    expect(averageOf(values)).toBeCloseTo(2.4, 10);
    expect(rowValue('Элементов учтено', allRows(values))).toBe('1 из 3');
  });

  it('работает для двух элементов', () => {
    // (1·1 + 2·4) / 3 = 3
    const values = { l1: 1, l2: 2, l3: 0, a1: 1, a2: 4, a3: 0 };

    expect(averageOf(values)).toBeCloseTo(3, 10);
    expect(rowValue('Элементов учтено', allRows(values))).toBe('2 из 3');
  });

  it('не учитывает площадь элемента с нулевой длиной', () => {
    const values = { l1: 0, l2: 0.5, l3: 0.5, a1: 999, a2: 2, a3: 2 };

    expect(averageOf(values)).toBeCloseTo(2, 10);
  });

  it('показывает исключённый элемент с нулевой площадью', () => {
    const values = { l1: 0, l2: 0.5, l3: 0.5, a1: 5, a2: 2, a3: 2 };
    const rows = allRows(values);
    const first = rows.find((row) => row.label === 'КЭ 1');

    expect(Number(first?.value)).toBe(0);
    expect(first?.formula).toBe('длина 0');
  });

  it('считает Σ(qᵢ·lᵢ)/Σl, а не среднее арифметическое интенсивностей', () => {
    const values = { l1: 1, l2: 1, l3: 2, a1: 1, a2: 1, a3: 10 };
    const average = averageOf(values);

    expect(average).toBeCloseTo(5.5, 10);
    expect(average).not.toBeCloseTo(4, 1);
  });

  it('одинаковая интенсивность не зависит от длин элементов', () => {
    const short = { l1: 0.5, l2: 0, l3: 0, a1: 2.5, a2: 0, a3: 0 };
    const long = { l1: 0.5, l2: 3, l3: 12, a1: 2.5, a2: 2.5, a3: 2.5 };

    expect(averageOf(short)).toBeCloseTo(2.5, 10);
    expect(averageOf(long)).toBeCloseTo(2.5, 10);
  });

  it('выводит суммарную длину и приведённую площадь', () => {
    const values = { l1: 2, l2: 3, l3: 5, a1: 1, a2: 2, a3: 3 };
    const rows = allRows(values);

    expect(Number(rowValue('Суммарная длина', rows))).toBeCloseTo(10, 10);
    expect(Number(rowValue('Приведённая площадь', rows))).toBeCloseTo(23, 10);
  });

  it('переводит результат в мм²/м', () => {
    const values = { l1: 0.5, l2: 0.5, l3: 0.5, a1: 3, a2: 3, a3: 3 };

    expect(Number(rowValue('Средняя в мм²/м', allRows(values)))).toBeCloseTo(300, 10);
  });

  it('ключевой результат помечен для крупной карточки', () => {
    const emphasized = rebarSmear
      .compute({ l1: 0.5, l2: 0.5, l3: 0.5, a1: 2, a2: 2, a3: 2 })
      .groups.flatMap((group) => group.rows)
      .filter((row) => row.emphasis);

    expect(emphasized).toHaveLength(1);
    expect(emphasized[0]?.unit).toBe('см²/м');
  });

  it('понимает строки с запятой как десятичный разделитель', () => {
    const values = { l1: '0,5', l2: '0,5', l3: '1', a1: '1,5', a2: '1,5', a3: '1,5' };

    expect(rebarSmear.compute(values).ok).toBe(true);
    expect(averageOf(values)).toBeCloseTo(1.5, 10);
  });

  it('отказывается считать, когда все длины нулевые', () => {
    const result = rebarSmear.compute({ l1: 0, l2: 0, l3: 0, a1: 5, a2: 5, a3: 5 });

    expect(result.ok).toBe(false);
    expect(result.warnings[0]).toContain('нечего осреднять');
  });

  it('отказывается считать при отрицательной длине', () => {
    const result = rebarSmear.compute({ l1: -1, l2: 1, l3: 1, a1: 2, a2: 2, a3: 2 });

    expect(result.ok).toBe(false);
    expect(result.warnings[0]).toContain('не могут быть отрицательными');
  });

  it('отказывается считать при отрицательной погонной площади', () => {
    const result = rebarSmear.compute({ l1: 1, l2: 1, l3: 1, a1: -2, a2: 2, a3: 2 });

    expect(result.ok).toBe(false);
    expect(result.warnings[0]).toContain('неотрицательными');
  });

  it('предупреждает о нулевой площади учитываемого элемента', () => {
    const result = rebarSmear.compute({ l1: 1, l2: 1, l3: 1, a1: 0, a2: 2, a3: 2 });

    expect(result.warnings.join(' ')).toContain('равна нулю');
  });

  it('не предупреждает о нулевой площади исключённого элемента', () => {
    const result = rebarSmear.compute({ l1: 0, l2: 1, l3: 1, a1: 0, a2: 2, a3: 2 });

    expect(result.warnings).toHaveLength(0);
  });

  it('предупреждает о сильной неравномерности', () => {
    const result = rebarSmear.compute({ l1: 1, l2: 1, l3: 1, a1: 1, a2: 1, a3: 10 });

    expect(result.warnings.join(' ')).toContain('в 10,0 раза');
  });

  it('сообщает, сколько элементов исключено', () => {
    const one = rebarSmear.compute({ l1: 1, l2: 0, l3: 0, a1: 2, a2: 0, a3: 0 });
    const two = rebarSmear.compute({ l1: 1, l2: 1, l3: 0, a1: 2, a2: 2, a3: 0 });

    expect(one.notes.join(' ')).toContain('исключено элементов: 2 из 3');
    expect(two.notes.join(' ')).toContain('исключено элементов: 1 из 3');
  });

  it('не упоминает исключение, когда работают все три элемента', () => {
    const result = rebarSmear.compute({ l1: 1, l2: 1, l3: 1, a1: 2, a2: 2, a3: 2 });

    expect(result.notes.join(' ')).not.toContain('исключено');
  });

  it('поясняет формулу и границы применимости', () => {
    const notes = rebarSmear
      .compute({ l1: 1, l2: 1, l3: 1, a1: 2, a2: 2, a3: 2 })
      .notes.join(' ');

    expect(notes).toContain('результатам расчётной схемы');
    expect(notes).toContain('взвешена по длине');
  });

  it('результат монотонен: больше интенсивность — больше средняя', () => {
    expect(averageOf({ l1: 1, l2: 0, l3: 0, a1: 2, a2: 0, a3: 0 })).toBeGreaterThan(
      averageOf({ l1: 1, l2: 0, l3: 0, a1: 1, a2: 0, a3: 0 }),
    );
  });
});

describe('поясняющий рисунок', () => {
  it('результат содержит SVG-рисунок в самом верху результатов (placement top)', () => {
    const result = rebarSmear.compute({ l1: 0.5, l2: 0.5, l3: 0.5, a1: 2, a2: 2, a3: 4 });
    const figure = result.figures?.[0];

    expect(result.figures).toHaveLength(1);
    expect(figure?.placement).toBe('top');
    expect(figure?.title).toContain('Пояснение');
    const svg = figure?.svg ?? '';
    expect(svg).toContain('<svg');
    expect(svg).toContain('q1 = 2,00');
    expect(svg).toContain('q3 = 4,00');
    expect(svg).toContain('l1 = 0,50 м');
    expect(svg).toContain('q̄ = Σ(qᵢ·lᵢ) / Σl');
    expect(svg).toContain('эквивалентный элемент');
  });

  it('исключённый элемент (нулевая длина) помечается на рисунке', () => {
    const result = rebarSmear.compute({ l1: 0, l2: 0.5, l3: 0.5, a1: 0, a2: 2, a3: 2 });
    const svg = result.figures?.[0]?.svg ?? '';
    expect(svg).toContain('l = 0 — не учтён');
  });
});
