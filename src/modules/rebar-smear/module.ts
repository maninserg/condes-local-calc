/**
 * Размазывание (аппроксимация) погонных площадей армирования по длине трёх КЭ.
 *
 * Инженерная задача подготовки расчётной схемы МКЭ: три последовательных элемента
 * с разной интенсивностью армирования (см²/м) заменяются одним эквивалентным
 * элементом с постоянной погонной площадью.
 *
 * На входе — погонные площади q, см²/м. Средняя величина:
 *
 *   q̄ = Σ(qᵢ · lᵢ) / Σl,  см²/м
 *
 * То есть взвешивание по длине: длинный элемент влияет сильнее короткого.
 * Это не среднее арифметическое интенсивностей, и разница бывает заметной.
 *
 * Нормы эту операцию не регламентируют: это подготовка модели, а не проверка
 * несущей способности. В отчёте об этом сказано прямым текстом.
 */

import { fmtNumber } from '../../core/format';
import type { CalcModule, CalcResult, ParamValues } from '../../core/types';

/** Длина элемента по умолчанию, м. */
const DEFAULT_LENGTH = 0.5;

/** Погонная площадь армирования по умолчанию, см²/м. */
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
 * Средняя погонная площадь армирования, взвешенная по длине элементов.
 *
 * q̄ = Σ(qᵢ · lᵢ) / Σl
 *
 * @param lengths длины элементов, м
 * @param intensities погонные площади армирования, см²/м
 * @returns средняя погонная площадь, см²/м; NaN, если суммарная длина нулевая
 */
export function weightedAverageArea(
  lengths: readonly number[],
  intensities: readonly number[],
): number {
  let totalLength = 0;
  let weighted = 0;
  for (let i = 0; i < lengths.length; i += 1) {
    const length = lengths[i] ?? 0;
    totalLength += length;
    weighted += length * (intensities[i] ?? 0);
  }
  if (totalLength <= 0) return Number.NaN;
  return weighted / totalLength;
}

/** Описание модуля расчёта. */
export const rebarSmear: CalcModule = {
  id: 'rebar-smear',
  sectionId: 'rc',
  title: 'Размазывание арматуры по длине КЭ',
  subtitle: 'Средняя погонная площадь армирования на трёх последовательных элементах',
  standard: 'Подготовка расчётной схемы (МКЭ)',
  description:
    'Заменяет три последовательных конечных элемента с разными погонными площадями ' +
    'армирования одним эквивалентным с постоянной интенсивностью: Σ(qᵢ·lᵢ) / Σl, см²/м.',
  tolerancePercent: 0.1,

  params: [
    { id: 'l1', label: 'Длина КЭ 1', unit: 'м', kind: 'number', default: DEFAULT_LENGTH, min: 0.01, max: 100, step: 0.1 },
    { id: 'l2', label: 'Длина КЭ 2', unit: 'м', kind: 'number', default: DEFAULT_LENGTH, min: 0.01, max: 100, step: 0.1 },
    { id: 'l3', label: 'Длина КЭ 3', unit: 'м', kind: 'number', default: DEFAULT_LENGTH, min: 0.01, max: 100, step: 0.1 },
    { id: 'a1', label: 'Погонная площадь арматуры 1', unit: 'см²/м', kind: 'number', default: DEFAULT_AREA, min: 0, max: 1000, step: 0.1 },
    { id: 'a2', label: 'Погонная площадь арматуры 2', unit: 'см²/м', kind: 'number', default: DEFAULT_AREA, min: 0, max: 1000, step: 0.1 },
    { id: 'a3', label: 'Погонная площадь арматуры 3', unit: 'см²/м', kind: 'number', default: DEFAULT_AREA, min: 0, max: 1000, step: 0.1 },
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
    const intensities = [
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

    const badArea = intensities.find((value) => !Number.isFinite(value) || value < 0);
    if (badArea !== undefined) {
      return {
        ok: false,
        groups: [],
        warnings: ['Погонные площади армирования должны быть неотрицательными числами.'],
        notes: [],
      };
    }

    const totalLength = lengths.reduce((sum, value) => sum + value, 0);
    const weighted = intensities.reduce(
      (sum, intensity, index) => sum + intensity * (lengths[index] ?? 0),
      0,
    );
    const average = weighted / totalLength;

    const positive = intensities.filter((value) => value > 0);
    const uneven = positive.length > 1 ? Math.max(...positive) / Math.min(...positive) : 1;

    const warnings: string[] = [];
    if (intensities.some((value) => value === 0)) {
      warnings.push(
        'В одном из элементов погонная площадь равна нулю: средняя величина занижена по сравнению с армированными участками.',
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
        'Средняя величина взвешена по длине: q̄ = Σ(qᵢ·lᵢ)/Σl. При одинаковой интенсивности на всех элементах средняя равна ей независимо от длин.',
        'Полученная величина задаётся в оболочечном элементе как погонная площадь армирования, см²/м.',
      ],
      groups: [
        {
          title: 'Результат',
          rows: [
            {
              label: 'Средняя погонная площадь',
              value: average,
              unit: 'см²/м',
              formula: 'q̄ = Σ(qᵢ·lᵢ) / Σl',
              emphasis: true,
              digits: 2,
            },
          ],
        },
        {
          title: 'Суммы',
          rows: [
            { label: 'Суммарная длина', value: totalLength, unit: 'м', formula: 'Σl', digits: 2 },
            {
              label: 'Приведённая площадь',
              value: weighted,
              unit: 'см²',
              formula: 'Σ(qᵢ·lᵢ)',
              digits: 2,
            },
            { label: 'Средняя в мм²/м', value: average * 100, unit: 'мм²/м', digits: 1 },
          ],
        },
        {
          title: 'По элементам',
          rows: intensities.map((value, index) => ({
            label: `КЭ ${index + 1}`,
            value,
            unit: 'см²/м',
            formula: `q${index + 1}`,
            digits: 2,
          })),
        },
      ],
    };
  },
};
