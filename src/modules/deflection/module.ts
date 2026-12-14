/**
 * Прогиб изгибаемого железобетонного элемента (плита, балка) по СП 63.13330.
 *
 * Схема: свободно опёртая балка/плита прямоугольного сечения с равномерно
 * распределённой нагрузкой q, момент в середине пролёта M = q·l²/8.
 *
 * Кривизна на участке с трещинами — упрощённая формула (4.48) пособия к СП 63
 * (п. 4.25):
 *
 *   (1/r)max = (M − φ2·b·h²·Rbt,ser) / (φ1·Es·As·h0²),
 *
 * где φ1 — по табл. 4.5 (при μas1 = μ·αs1, αs1 = 560/Rb,ser при длительном
 * действии, 300/Rb,ser при непродолжительном), φ2 — по табл. 4.6
 * (при μas1 = μ·300/Rb,ser; для прямоугольного сечения μ'f = 0).
 *
 * Прогиб — по формуле (4.36) пособия при S = 5/48:
 *
 *   f = S · l² · (1/r)max.
 *
 * Предельно допустимый прогиб — по эстетико-психологическим требованиям
 * (СП 20.13330, прил. Е). Тестовый пример — № 44 пособия к СП 63.
 */

import { fmtNumber } from '../../core/format';
import { BAR_SIZES, barsAreaCm2 } from '../../core/rebar-sortament';
import { renderDeflectionDiagram } from './svg';
import type { CalcModule, CalcResult, ParamValues, ResultGroup } from '../../core/types';

/** Диаметры стержней растянутой арматуры по ГОСТ 34028-2016. */
export const DIAMETERS = BAR_SIZES.map((size) => size.d);

/** Варианты количества стержней. */
const COUNT_OPTIONS = Array.from({ length: 10 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }));

/** Перевод: 1 тс = 9,80665 кН. */
const KN_PER_TON = 9.80665;

/** Модуль упругости арматуры, МПа (сталь классов A240–A600). */
const ES_MPA = 200000;

/** Коэффициент S таблицы 4.3 пособия для равномерной нагрузки: 5/48. */
export const S_UNIFORM = 5 / 48;

/** Бетон: Rb,ser и Rbt,ser, МПа (табл. 6.7 СП 63, значения для второй группы). */
const CONCRETE_SER: Readonly<Record<string, { readonly rbSer: number; readonly rbtSer: number }>> = {
  B15: { rbSer: 11, rbtSer: 1.1 },
  B20: { rbSer: 15, rbtSer: 1.35 },
  B25: { rbSer: 18.5, rbtSer: 1.6 },
  B30: { rbSer: 22, rbtSer: 1.8 },
  B35: { rbSer: 25.5, rbtSer: 1.95 },
  B40: { rbSer: 29, rbtSer: 2.1 },
  B45: { rbSer: 32, rbtSer: 2.2 },
  B50: { rbSer: 36, rbtSer: 2.3 },
  B55: { rbSer: 39.5, rbtSer: 2.4 },
  B60: { rbSer: 43, rbtSer: 2.5 },
};

/** Таблица 4.5 пособия (строка μ'f = 0): значения φ1 при μas1. */
const PHI1_X = [0.07, 0.1, 0.15, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0];
const PHI1_Y = [0.6, 0.55, 0.49, 0.45, 0.38, 0.34, 0.3, 0.27, 0.25, 0.23, 0.22, 0.2];

/** Кусочно-линейная интерполяция по упорядоченным точкам. */
function interp(x: number, xs: readonly number[], ys: readonly number[]): number {
  const first = xs[0] ?? 0;
  const last = xs[xs.length - 1] ?? 0;
  const firstY = ys[0] ?? 0;
  const lastY = ys[ys.length - 1] ?? 0;
  if (x <= first) return firstY;
  if (x >= last) return lastY;
  for (let i = 1; i < xs.length; i += 1) {
    const x0 = xs[i - 1] ?? 0;
    const x1 = xs[i] ?? 0;
    if (x <= x1) {
      const y0 = ys[i - 1] ?? 0;
      const y1 = ys[i] ?? 0;
      return y0 + ((x - x0) / (x1 - x0)) * (y1 - y0);
    }
  }
  return lastY;
}

/**
 * Коэффициент φ1 по таблице 4.5 пособия (μ'f = 0).
 * @param muAs1 μ·αs1
 */
export function phi1(muAs1: number): number {
  return interp(muAs1, PHI1_X, PHI1_Y);
}

/** Границы столбцов μas1 таблицы 4.6. */
const PHI2_BOUNDS: ReadonlyArray<readonly [number, number]> = [
  [0, 0.07],
  [0.07, 0.1],
  [0.1, 0.2],
  [0.2, 0.4],
  [0.4, 0.6],
  [0.6, 0.8],
  [0.8, 1.0],
];

/** Таблица 4.6, μ' = 0, строка μ = 0: непродолжительное и продолжительное действие. */
const PHI2_ROW0 = {
  short: [0.16, 0.16, 0.16, 0.17, 0.17, 0.17, 0.17],
  long: [0.15, 0.14, 0.14, 0.13, 0.13, 0.12, 0.12],
};

/**
 * Коэффициент φ2 по таблице 4.6 пособия для прямоугольного сечения (μ' = 0).
 * Для μ до 0,2 линейно интерполируется между строками μ = 0 и μ = 0,2.
 * @param muAs1 μ·300/Rb,ser
 * @param mu коэффициент армирования μ = As/(b·h0)
 * @param duration длительное или непродолжительное действие
 */
export function phi2(muAs1: number, mu: number, duration: 'long' | 'short'): number {
  let col = PHI2_BOUNDS.findIndex(([lo, hi]) => muAs1 >= lo && muAs1 < hi);
  if (col < 0) col = muAs1 >= 1 ? PHI2_BOUNDS.length - 1 : 0;
  const base = duration === 'long' ? PHI2_ROW0.long[col] : PHI2_ROW0.short[col];
  const row02 = duration === 'long' ? 0.2 : 0.24;
  const t = Math.min(1, Math.max(0, mu / 0.2));
  return (base ?? 0) * (1 - t) + row02 * t;
}

/**
 * Предельно допустимый прогиб по эстетико-психологическим требованиям,
 * мм (СП 20.13330, приложение Е; как в примере 44 пособия).
 * @param spanM пролёт, м
 */
export function ultimateDeflection(spanM: number): number {
  if (spanM <= 1) return (spanM * 1000) / 120;
  if (spanM <= 3) return (spanM * 1000) / 150;
  if (spanM <= 6) return 20 + ((spanM - 3) / 3) * 10;
  if (spanM <= 24) return (spanM * 1000) / 200;
  return (spanM * 1000) / 250;
}

/** Читает числовой параметр. */
function toNumber(values: ParamValues, id: string): number {
  const raw = values[id];
  return typeof raw === 'number' ? raw : Number(String(raw).replace(',', '.'));
}

/** Ошибка расчёта в формате результата. */
function failure(message: string): CalcResult {
  return { ok: false, groups: [], warnings: [message], notes: [] };
}

/** Описание модуля расчёта. */
export const deflection: CalcModule = {
  id: 'deflection',
  sectionId: 'rc',
  title: 'Прогиб изгибаемого элемента по СП 63',
  subtitle: 'Свободно опёртая плита или балка под равномерной нагрузкой: кривизна с трещинами и прогиб',
  standard: 'СП 63.13330.2018, п. 8.2.19–8.2.25; Пособие к СП 63, п. 4.17–4.25',
  description:
    'Прогиб по кривизне на участке с трещинами: (1/r) = (M − φ2·b·h²·Rbt,ser)/(φ1·Es·As·h0²), ' +
    'f = S·l²/r при S = 5/48; φ1 и φ2 — по таблицам 4.5 и 4.6 пособия к СП 63. ' +
    'Сверка с примером 44 пособия (плита 1000×200 мм, В15, As = 7,69 см², l = 5,6 м).',
  tolerancePercent: 3,

  params: [
    { id: 'l', label: 'Расчётный пролёт l', unit: 'м', kind: 'number', default: 5.6, min: 0.5, max: 30, step: 0.1 },
    { id: 'b', label: 'Ширина сечения b', unit: 'мм', kind: 'number', default: 1000, min: 50, max: 5000, step: 10 },
    { id: 'h', label: 'Высота сечения h', unit: 'мм', kind: 'number', default: 200, min: 50, max: 2000, step: 10 },
    { id: 'a', label: 'Расстояние до центра тяжести нижней арматуры a', unit: 'мм', kind: 'number', default: 27, min: 5, max: 500, step: 1 },
    {
      id: 'concrete',
      label: 'Класс бетона',
      kind: 'select',
      default: 'B25',
      options: Object.keys(CONCRETE_SER).map((value) => ({ value, label: value })),
    },
    {
      id: 'asN',
      label: 'Количество стержней растянутой арматуры',
      kind: 'select',
      default: '5',
      options: COUNT_OPTIONS,
    },
    {
      id: 'asD',
      label: 'Диаметр стержней растянутой арматуры',
      unit: 'мм',
      kind: 'select',
      default: '14',
      options: DIAMETERS.map((d) => ({ value: String(d), label: `Ø${d}` })),
    },
    {
      id: 'as',
      label: 'Площадь растянутой арматуры As',
      unit: 'см²',
      kind: 'number',
      default: 7.695,
      min: 0,
      max: 1000000,
      step: 1,
      derived: true,
      hint: 'Считается по количеству и диаметру (ГОСТ 34028-2016)',
    },
    {
      id: 'qFull',
      label: 'Полная нагрузка q',
      unit: 'тс/м',
      kind: 'number',
      default: 0.714,
      min: 0,
      max: 1000,
      step: 0.001,
    },
    {
      id: 'qLong',
      label: 'Постоянная и длительная нагрузка q_l',
      unit: 'тс/м',
      kind: 'number',
      default: 0.663,
      min: 0,
      max: 1000,
      step: 0.001,
    },
    {
      id: 'duration',
      label: 'Характер действия нагрузки',
      kind: 'select',
      default: 'long',
      options: [
        { value: 'long', label: 'Постоянные и длительные (эстетические требования)' },
        { value: 'short', label: 'Непродолжительное действие (полная)' },
      ],
    },
  ],

  /**
   * Считает производное поле площади арматуры по количеству и диаметру стержней.
   * @param values значения из формы
   */
  normalize(values: ParamValues): ParamValues {
    const next: ParamValues = { ...values };
    const asN = toNumber(next, 'asN');
    const asD = toNumber(next, 'asD');
    const area = barsAreaCm2(asD, asN);
    next.as = Number.isFinite(area) ? Math.round(area * 1000) / 1000 : 0;
    return next;
  },

  /**
   * Выполняет расчёт прогиба.
   * @param values значения параметров
   */
  compute(values: ParamValues): CalcResult {
    const lM = toNumber(values, 'l');
    const bMm = toNumber(values, 'b');
    const hMm = toNumber(values, 'h');
    const aMm = toNumber(values, 'a');
    const asN = toNumber(values, 'asN');
    const asD = toNumber(values, 'asD');
    const qFullTm = toNumber(values, 'qFull');
    const qLongTm = toNumber(values, 'qLong');
    const durationRaw = String(values.duration ?? 'long');
    const concrete = CONCRETE_SER[String(values.concrete ?? '')];

    if (!concrete) return failure('Неизвестный класс бетона.');
    if (!Number.isFinite(lM) || lM <= 0) return failure('Пролёт l должен быть положительным.');
    if (!Number.isFinite(bMm) || bMm <= 0 || !Number.isFinite(hMm) || hMm <= 0) {
      return failure('Размеры сечения b и h должны быть положительными.');
    }
    if (!Number.isFinite(aMm) || aMm <= 0 || aMm >= hMm) {
      return failure('Расстояние a должно быть больше 0 и меньше h.');
    }
    if (!Number.isInteger(asN) || asN < 1 || asN > 10) {
      return failure('Количество стержней растянутой арматуры — от 1 до 10.');
    }
    if (!DIAMETERS.includes(asD)) return failure('Диаметр арматуры не из сортамента (ГОСТ 34028-2016).');
    const asCm2 = barsAreaCm2(asD, asN);
    if (!Number.isFinite(asCm2) || asCm2 <= 0) return failure('Площадь арматуры As должна быть положительной.');
    if (!Number.isFinite(qFullTm) || qFullTm < 0 || !Number.isFinite(qLongTm) || qLongTm < 0) {
      return failure('Нагрузки не могут быть отрицательными.');
    }
    if (durationRaw !== 'long' && durationRaw !== 'short') {
      return failure('Неизвестный характер действия нагрузки.');
    }
    const duration = durationRaw;
    if (duration === 'long' && qLongTm <= 0) return failure('Для длительного действия задайте q_l > 0.');

    // единицы пособия: см, кН, кН/см², кН·см
    const b = bMm / 10;
    const h = hMm / 10;
    const h0 = (hMm - aMm) / 10;
    const lCm = lM * 100;
    const qTm = duration === 'long' ? qLongTm : qFullTm;
    const qKnm = qTm * KN_PER_TON; // кН/м
    const qKnc = qKnm / 100; // кН/см
    const mKnc = (qKnc * lCm * lCm) / 8; // кН·см
    const mKnm = mKnc / 100; // кН·м

    const mu = asCm2 / (b * h0);
    const rbSer = concrete.rbSer;
    const rbtSerKnc = concrete.rbtSer * 0.1; // МПа → кН/см²
    const esKnc = ES_MPA * 0.1; // МПа → кН/см²

    const alphaS1 = duration === 'long' ? 560 / rbSer : 300 / rbSer;
    const muAs1Table5 = mu * alphaS1;
    const f1 = phi1(muAs1Table5);
    const muAs1Table6 = (mu * 300) / rbSer;
    const f2 = phi2(muAs1Table6, mu, duration);

    const numerator = mKnc - f2 * b * h * h * rbtSerKnc;
    const curvatureCm = numerator > 0 ? numerator / (f1 * esKnc * asCm2 * h0 * h0) : 0; // 1/см
    const curvatureMm = curvatureCm / 10; // 1/мм
    const fMm = S_UNIFORM * (lM * 1000) ** 2 * curvatureMm;
    const fUlt = ultimateDeflection(lM);

    const warnings: string[] = [];
    if (numerator <= 0) {
      warnings.push('Момент меньше слагаемого φ2·b·h²·Rbt,ser — кривизна принята нулевой.');
    }
    if (fMm > fUlt) {
      warnings.push(
        `Прогиб f = ${fmtNumber(fMm, 1)} мм больше предельного f_ult = ${fmtNumber(fUlt, 1)} мм: условие f ≤ f_ult не выполняется.`,
      );
    }

    const groups: ResultGroup[] = [
      {
        title: 'Результат',
        rows: [
          {
            label: 'Прогиб f',
            value: fMm,
            unit: 'мм',
            formula: 'f = (5/48)·l²·(1/r)',
            emphasis: true,
            digits: 1,
          },
          {
            label: 'Предельный прогиб f_ult',
            value: fUlt,
            unit: 'мм',
            formula: 'эстетические требования',
            digits: 1,
          },
          {
            label: 'Условие f ≤ f_ult',
            value: fMm <= fUlt ? 'выполняется' : 'не выполняется',
            formula: 'п. 8.2.21',
          },
        ],
      },
      {
        title: 'Расчётные величины',
        rows: [
          { label: 'Изгибающий момент M', value: mKnm / KN_PER_TON, unit: 'тс·м', formula: 'q·l² / 8', digits: 2 },
          { label: 'Рабочая высота h0', value: h0 * 10, unit: 'мм', formula: 'h − a', digits: 1 },
          { label: 'Коэффициент армирования μ', value: mu, formula: 'As / (b·h0)', digits: 4 },
          { label: 'μ·αs1 (табл. 4.5)', value: muAs1Table5, formula: 'αs1 = 560/Rb,ser (или 300/Rb,ser)', digits: 3 },
          { label: 'φ1 (табл. 4.5)', value: f1, formula: 'по μ·αs1, μ′f = 0', digits: 3 },
          { label: 'μ·300/Rb,ser (табл. 4.6)', value: muAs1Table6, formula: 'для φ2', digits: 3 },
          { label: 'φ2 (табл. 4.6)', value: f2, formula: 'по μ·300/Rb,ser, μ = As/(b·h0)', digits: 3 },
          {
            label: 'Кривизна (1/r)',
            value: curvatureMm * 1e6,
            unit: '10⁻⁶ 1/мм',
            formula: '(M − φ2·b·h²·Rbt,ser) / (φ1·Es·As·h0²)',
            digits: 2,
          },
        ],
      },
    ];

    return {
      ok: true,
      warnings,
      figures: [
        {
          title: 'Схема: балка, сечение и прогиб',
          placement: 'top',
          svg: renderDeflectionDiagram({
            lM,
            bMm,
            hMm,
            aMm,
            h0Mm: h0 * 10,
            concrete: String(values.concrete ?? ''),
            asN,
            asD,
            asCm2,
            qTm,
            duration,
            mTm: mKnm / KN_PER_TON,
            curvatureMm,
            fMm,
            fUltMm: fUlt,
          }),
        },
      ],
      notes: [
        'Кривизна на участке с трещинами — упрощённая формула (4.48) пособия к СП 63 (п. 4.25): (1/r) = (M − φ2·b·h²·Rbt,ser)/(φ1·Es·As·h0²).',
        'φ1 — таблица 4.5 пособия (строка μ′f = 0, прямоугольное сечение); при длительном действии αs1 = 560/Rb,ser, при непродолжительном — 300/Rb,ser.',
        'φ2 — таблица 4.6 пособия (μ′ = 0); μas1 = μ·300/Rb,ser. Влажность воздуха 40–75 % (формула применима при влажности > 40 %).',
        'Прогиб — формула (4.36) пособия при S = 5/48 (свободно опёртая балка, равномерная нагрузка, таблица 4.3).',
        'Предельный прогиб — по эстетико-психологическим требованиям СП 20.13330 (прил. Е): до 1 м — l/120; 1–3 м — l/150; 3–6 м — линейно 20…30 мм; 6–24 м — l/200.',
        'Момент M = q·l²/8 — середина пролёта свободно опёртой балки; при длительном действии используется q_l (постоянные и длительные нагрузки).',
        'Нагрузки — нормативные (γf = 1,0), основное сочетание по СП 20.13330 для второй группы предельных состояний (коэффициенты сочетаний ψ = 1,0). q — полная: постоянные + длительные + кратковременные; q_l — постоянные и длительные: постоянные + пониженные значения временных (полезные — по табл. 8.3, снег — 0,5 полного; ветер и кратковременные не входят).',
        'Нагрузка задаётся на 1 пог. м элемента: для плиты шириной b = 1 м она численно равна нагрузке с 1 м², для балки — нагрузке с грузовой полосы плюс собственный вес; 1 кН/м = 0,10197 тс/м.',
        'Сверка с примером 44 пособия: пособие принимает φ2 = 0,13 (по таблице при μ·300/Rb,ser = 0,121 — 0,14), расхождение прогиба ~2 %.',
      ],
      groups,
    };
  },
};
