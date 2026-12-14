/**
 * Размазывание (аппроксимация) площадей арматуры по длине трёх конечных элементов.
 *
 * Инженерная задача подготовки расчётной схемы МКЭ: три последовательных элемента
 * с разной площадью стержней заменяются одним эквивалентным с постоянной погонной
 * площадью армирования.
 *
 * Формула — средневзвешенное по длине: длинный элемент влияет сильнее короткого.
 * Это не среднее арифметическое трёх площадей, и разница бывает заметной.
 *
 * Нормы эту операцию не регламентируют: это подготовка модели, а не проверка
 * несущей способности. В отчёте об этом сказано прямым текстом.
 */

import { fmtNumber } from '../../core/format';
import type { CalcModule, CalcResult, ParamValues } from '../../core/types';

/** Длина элемента по умолчанию, м. */
const DEFAULT_LENGTH = 1;

/** Площадь арматуры по умолчанию, см². */
const DEFAULT_AREA = 2;

/**
 * Коэффициент неравномерности, после которого размазывание даёт заметную ошибку.
 * 3 — эмпирический порог для предупреждения, не нормативный.
 */
const UNEVEN_LIMIT = 3;

/**
 * Читает числовой параметр: принимает и число, и строку с запятой.
 * @param values значения параметров
 * @param id идентификатор параметра
 */
function toNumber(values: ParamValues, id: string): number {
  const raw = values[id];
  return typeof raw === 'number' ? raw : Number(String(raw).replace(',', '.'));
}

/**
 * Считает средневзвешенную площадь армирования по длине элементов.
 * @param lengths длины элементов, м
 * @param areas площади арматуры, см²
 * @returns средняя погонная площадь, см²/м; NaN, если суммарная длина нулевая
 */
export function smearedArea(lengths: readonly number[], areas: readonly number[]): number {
  let totalLength = 0;
  let totalArea = 0;
  for (let i = 0; i < lengths.length; i += 1) {
    totalLength += lengths[i] ?? 0;
    totalArea += areas[i] ?? 0;
  }
  if (totalLength <= 0) return Number.NaN;
  return totalArea / totalLength;
}

/** Описание модуля расчёта. */
export const rebarSmear: CalcModule = {
  id: 'rebar-smear',
  sectionId: 'rc',
  title: 'Размазывание арматуры по длине КЭ',
  subtitle: 'Средняя площадь армирования на трёх последовательных элементах',
  standard: 'Подготовка расчётной схемы (МКЭ)',
  description:
    'Заменяет три последовательных конечных элемента с разными площадями стержней ' +
    'одним эквивалентным с постоянной погонной площадью армирования: ΣAs / Σl.',
  tolerancePercent: 0.1,

  params: [
    { id: 'l1', label: 'Длина КЭ 1', unit: 'м', kind: 'number', default: DEFAULT_LENGTH, min: 0.01, max: 100, step: 0.1 },
    { id: 'l2', label: 'Длина КЭ 2', unit: 'м', kind: 'number', default: DEFAULT_LENGTH, min: 0.01, max: 100, step: 0.1 },
    { id: 'l3', label: 'Длина КЭ 3', unit: 'м', kind: 'number', default: DEFAULT_LENGTH, min: 0.01, max: 100, step: 0.1 },
    { id: 'a1', label: 'Площадь арматуры 1', unit: 'см²', kind: 'number', default: DEFAULT_AREA, min: 0, max: 1000, step: 0.1 },
    { id: 'a2', label: 'Площадь арматуры 2', unit: 'см²', kind: 'number', default: DEFAULT_AREA, min: 0, max: 1000, step: 0.1 },
    { id: 'a3', label: 'Площадь арматуры 3', unit: 'см²', kind: 'number', default: DEFAULT_AREA, min: 0, max: 1000, step: 0.1 },
  ],

  /**
   * Выполняет расчёт: средняя погонная площадь армирования.
   * @param values значения параметров
   */
  compute(values: ParamValues): CalcResult {
    const lengths = [
      toNumber(values, 'l1'),
      toNumber(values, 'l2'),
      toNumber(values, 'l3'),
    ];
    const areas = [
      toNumber(values, 'a1'),
      toNumber(values, 'a2'),
      toNumber(values, 'a3'),
    ];

    const badLength = lengths.find((value) => !Number.isFinite(value) || value <= 0);
    if (badLength !== undefined) {
      return {
        ok: false,
        groups: [],
        warnings: ['Длины конечных элементов должны быть положительными числами.'],
        notes: [],
      };
    }

    const badArea = areas.find((value) => !Number.isFinite(value) || value < 0);
    if (badArea !== undefined) {
      return {
        ok: false,
        groups: [],
        warnings: ['Площади арматуры должны быть неотрицательными числами.'],
        notes: [],
      };
    }

    const totalLength = lengths.reduce((sum, value) => sum + value, 0);
    const totalArea = areas.reduce((sum, value) => sum + value, 0);
    const average = totalArea / totalLength;

    const perElement = lengths.map((length, index) => (areas[index] ?? 0) / length);
    const positive = perElement.filter((value) => value > 0);
    const uneven = positive.length > 1 ? Math.max(...positive) / Math.min(...positive) : 1;

    const warnings: string[] = [];
    if (areas.some((value) => value === 0)) {
      warnings.push(
        'В одном из элементов площадь арматуры равна нулю: средняя величина занижена по сравнению с армированными участками.',
      );
    }
    if (uneven > UNEVEN_LIMIT) {
      warnings.push(
        `Погонная площадь различается на элементах в ${fmtNumber(uneven, 1)} раза: ` +
          'замена одним элементом даст заметную ошибку в зоне концентрации.',
      );
    }

    return {
      ok: true,
      warnings,
      notes: [
        'Размазывание — подготовка расчётной схемы МКЭ, а не проверка несущей способности: нормы эту операцию не регламентируют.',
        'Полученная величина задаётся в оболочечном элементе как погонная площадь армирования, см²/м.',
      ],
      groups: [
        {
          title: 'Результат',
          rows: [
            {
              label: 'Средняя площадь армирования',
              value: average,
              unit: 'см²/м',
              formula: 'As/l = ΣAs / Σl',
              emphasis: true,
              digits: 2,
            },
          ],
        },
        {
          title: 'Суммы',
          rows: [
            { label: 'Суммарная длина', value: totalLength, unit: 'м', formula: 'Σl', digits: 2 },
            { label: 'Суммарная площадь', value: totalArea, unit: 'см²', formula: 'ΣAs', digits: 2 },
            { label: 'Средняя площадь в мм²/м', value: average * 100, unit: 'мм²/м', digits: 1 },
          ],
        },
        {
          title: 'По элементам',
          rows: perElement.map((value, index) => ({
            label: `КЭ ${index + 1}`,
            value,
            unit: 'см²/м',
            formula: `As${index + 1}/l${index + 1}`,
            digits: 2,
          })),
        },
      ],
    };
  },
};
