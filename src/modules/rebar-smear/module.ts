/**
 * Размазывание (аппроксимация) погонных площадей армирования по длине КЭ.
 *
 * Инженерная задача по результатам расчётной схемы МКЭ: несколько последовательных
 * элементов с разной интенсивностью армирования (см²/м) заменяются одним
 * эквивалентным элементом с постоянной погонной площадью.
 *
 * Расчёт работает для 1, 2 или 3 элементов. Элемент с нулевой длиной в расчёте
 * не участвует, и его площадь автоматически считается нулевой: если элемента
 * нет, то и арматуры в нём нет.
 *
 * На входе — погонные площади q, см²/м. Средняя величина:
 *
 *   q̄ = Σ(qᵢ · lᵢ) / Σl   (по учитываемым элементам),  см²/м
 *
 * То есть взвешивание по длине: длинный элемент влияет сильнее короткого.
 * Это не среднее арифметическое интенсивностей, и разница бывает заметной.
 *
 * Нормы эту операцию не регламентируют: это работа с результатами расчётной
 * схемы, а не проверка несущей способности. В отчёте об этом сказано прямым текстом.
 */

import { fmtNumber } from '../../core/format';
import type { CalcModule, CalcResult, ParamValues } from '../../core/types';
import { renderSmearDiagram } from './svg';

/** Длина элемента по умолчанию, м. */
const DEFAULT_LENGTH = 0.5;

/** Погонная площадь армирования по умолчанию, см²/м. */
const DEFAULT_AREA = 2;

/** Сколько элементов поддерживает расчёт. */
const ELEMENT_COUNT = 3;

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

/** Идентификаторы длин в порядке элементов. */
const LENGTH_IDS = ['l1', 'l2', 'l3'] as const;

/** Идентификаторы погонных площадей в порядке элементов. */
const AREA_IDS = ['a1', 'a2', 'a3'] as const;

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
    if (length <= 0) continue;
    totalLength += length;
    weighted += length * (intensities[i] ?? 0);
  }
  if (totalLength <= 0) return Number.NaN;
  return weighted / totalLength;
}

/**
 * Индексы элементов, участвующих в расчёте: у них длина больше нуля.
 * @param lengths длины элементов
 */
export function activeIndexes(lengths: readonly number[]): number[] {
  const indexes: number[] = [];
  lengths.forEach((length, index) => {
    if (length > 0) indexes.push(index);
  });
  return indexes;
}

/** Описание модуля расчёта. */
export const rebarSmear: CalcModule = {
  id: 'rebar-smear',
  sectionId: 'rc',
  title: 'Размазывание арматуры по длине КЭ',
  subtitle: 'Средняя погонная площадь армирования на 1–3 последовательных элементах',
  standard: 'Результаты расчётной схемы (МКЭ)',
  description:
    'Заменяет последовательные конечные элементы с разными погонными площадями ' +
    'армирования одним эквивалентным с постоянной интенсивностью: Σ(qᵢ·lᵢ) / Σl, см²/м. ' +
    'Работает для 1, 2 или 3 элементов; элемент с нулевой длиной не учитывается.',
  tolerancePercent: 0.1,

  params: [
    {
      id: 'l1',
      label: 'Длина КЭ 1',
      unit: 'м',
      kind: 'number',
      default: DEFAULT_LENGTH,
      min: 0,
      max: 100,
      step: 0.1,
      hint: '0 — элемент не учитывается',
    },
    {
      id: 'l2',
      label: 'Длина КЭ 2',
      unit: 'м',
      kind: 'number',
      default: DEFAULT_LENGTH,
      min: 0,
      max: 100,
      step: 0.1,
      hint: '0 — элемент не учитывается',
    },
    {
      id: 'l3',
      label: 'Длина КЭ 3',
      unit: 'м',
      kind: 'number',
      default: DEFAULT_LENGTH,
      min: 0,
      max: 100,
      step: 0.1,
      hint: '0 — элемент не учитывается',
    },
    { id: 'a1', label: 'Погонная площадь арматуры 1', unit: 'см²/м', kind: 'number', default: DEFAULT_AREA, min: 0, max: 1000, step: 0.1 },
    { id: 'a2', label: 'Погонная площадь арматуры 2', unit: 'см²/м', kind: 'number', default: DEFAULT_AREA, min: 0, max: 1000, step: 0.1 },
    { id: 'a3', label: 'Погонная площадь арматуры 3', unit: 'см²/м', kind: 'number', default: DEFAULT_AREA, min: 0, max: 1000, step: 0.1 },
  ],

  /**
   * Обнуляет площадь элемента, у которого нулевая длина: если элемента нет,
   * то и арматуры в нём нет.
   * @param values значения из формы
   */
  normalize(values: ParamValues): ParamValues {
    const next: ParamValues = { ...values };
    LENGTH_IDS.forEach((lengthId, index) => {
      const areaId = AREA_IDS[index];
      if (areaId === undefined) return;
      if (toNumber(next, lengthId) <= 0) next[areaId] = 0;
    });
    return next;
  },

  /**
   * Выполняет расчёт: средняя погонная площадь армирования.
   * @param values значения параметров (уже приведённые)
   */
  compute(values: ParamValues): CalcResult {
    const lengths = LENGTH_IDS.map((id) => toNumber(values, id));
    const intensities = AREA_IDS.map((id) => toNumber(values, id));

    const badLength = lengths.find((value) => !Number.isFinite(value) || value < 0);
    if (badLength !== undefined) {
      return {
        ok: false,
        groups: [],
        warnings: ['Длины конечных элементов не могут быть отрицательными.'],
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

    const active = activeIndexes(lengths);
    if (active.length === 0) {
      return {
        ok: false,
        groups: [],
        warnings: ['Все длины равны нулю: нечего осреднять. Задайте длину хотя бы одного КЭ.'],
        notes: [],
      };
    }

    const totalLength = active.reduce((sum, index) => sum + (lengths[index] ?? 0), 0);
    const weighted = active.reduce(
      (sum, index) => sum + (lengths[index] ?? 0) * (intensities[index] ?? 0),
      0,
    );
    const average = weighted / totalLength;

    const activeIntensities = active.map((index) => intensities[index] ?? 0);
    const positive = activeIntensities.filter((value) => value > 0);
    const uneven = positive.length > 1 ? Math.max(...positive) / Math.min(...positive) : 1;

    const warnings: string[] = [];
    if (activeIntensities.some((value) => value === 0)) {
      warnings.push(
        'В одном из учитываемых элементов погонная площадь равна нулю: средняя величина занижена по сравнению с армированными участками.',
      );
    }
    if (uneven > UNEVEN_LIMIT) {
      warnings.push(
        `Погонная площадь различается на элементах в ${fmtNumber(uneven, 1)} раза: ` +
          'замена одним элементом даст заметную ошибку в зоне концентрации.',
      );
    }

    const excluded = ELEMENT_COUNT - active.length;
    const notes: string[] = [
      'Размазывание относится к результатам расчётной схемы МКЭ, а не к проверке несущей способности: нормы эту операцию не регламентируют.',
      'Средняя величина взвешена по длине: q̄ = Σ(qᵢ·lᵢ)/Σl. При одинаковой интенсивности на всех элементах средняя равна ей независимо от длин.',
      'Полученная величина задаётся в оболочечном элементе как погонная площадь армирования, см²/м.',
    ];
    if (excluded > 0) {
      notes.unshift(
        `Из расчёта исключено элементов: ${excluded} из ${ELEMENT_COUNT} — у них нулевая длина, ` +
          'поэтому их площади приняты нулевыми.',
      );
    }

    return {
      ok: true,
      warnings,
      notes,
      figures: [
        {
          title: 'Пояснение: размазывание арматуры по длине КЭ',
          placement: 'after',
          svg: renderSmearDiagram({ lengths, intensities, average, totalLength }),
        },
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
            {
              label: 'Элементов учтено',
              value: `${active.length} из ${ELEMENT_COUNT}`,
              formula: 'lᵢ > 0',
            },
            { label: 'Средняя в мм²/м', value: average * 100, unit: 'мм²/м', digits: 1 },
          ],
        },
        {
          title: 'По элементам',
          rows: lengths.map((length, index) => {
            const isActive = length > 0;
            return {
              label: `КЭ ${index + 1}`,
              value: isActive ? (intensities[index] ?? 0) : 0,
              unit: 'см²/м',
              formula: isActive ? `q${index + 1}` : 'длина 0',
              digits: 2,
            };
          }),
        },
      ],
    };
  },
};
