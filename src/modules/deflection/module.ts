/**
 * Расчет балки по прогибам по СП 63.13330.
 *
 * Схемы опирания:
 *  - шарнирная (свободно опёртая балка): M = q·l²/8, S = 5/48;
 *  - заделка с двух сторон: моменты с перераспределением из условия
 *    ∫κ dx = 0 на половине пролёта при равновесии M_mid + M_sup = q·l²/8,
 *    прогиб по формуле (4.38) пособия при S = 5/48;
 *  - консоль слева (жёсткая заделка слева, свободный конец справа):
 *    M = q·l²/2 в заделке, S = 1/4.
 *
 * Кривизна на участке с трещинами — упрощённая формула (4.48) пособия к СП 63
 * (п. 4.25):
 *
 *   (1/r) = (M − φ2·b·h²·Rbt,ser) / (φ1·Es·As·h0²),
 *
 * где φ1 — по табл. 4.5 (при μas1 = μ·αs1, αs1 = 560/Rb,ser при длительном
 * действии, 300/Rb,ser при непродолжительном), φ2 — по табл. 4.6
 * (при μas1 = μ·300/Rb,ser; для прямоугольного сечения μ'f = 0).
 * В пролёте в растянутой зоне работает нижняя арматура As, над опорами
 * (заделка, консоль) — верхняя арматура A's.
 *
 * Прогиб принимается не менее прогиба без учёта трещин по формулам
 * (4.42), (4.43), (4.44) пособия.
 *
 * Предельно допустимый прогиб — по эстетико-психологическим требованиям
 * (СП 20.13330, прил. Е). Тестовый пример — № 44 пособия к СП 63.
 */

import { fmtNumber } from '../../core/format';
import { BAR_SIZES, barsAreaCm2 } from '../../core/rebar-sortament';
import { renderDeflectionDiagram } from './svg';
import type { CalcModule, CalcResult, ParamValues, ResultGroup, ResultRow } from '../../core/types';

/** Диаметры стержней растянутой арматуры по ГОСТ 34028-2016. */
export const DIAMETERS = BAR_SIZES.map((size) => size.d);

/** Варианты количества стержней нижней арматуры. */
const COUNT_OPTIONS = Array.from({ length: 10 }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }));

/** Варианты количества стержней верхней арматуры (0 — не задана). */
const TOP_COUNT_OPTIONS = Array.from({ length: 11 }, (_, i) => ({ value: String(i), label: String(i) }));

/** Перевод: 1 тс = 9,80665 кН. */
const KN_PER_TON = 9.80665;

/** Модуль упругости арматуры, МПа (сталь классов A240–A600). */
const ES_MPA = 200000;

/** Коэффициент S таблицы 4.3 пособия для равномерной нагрузки: 5/48. */
export const S_UNIFORM = 5 / 48;

/** Коэффициент S таблицы 4.3 пособия для консоли при равномерной нагрузке: 1/4. */
export const S_CANTILEVER = 1 / 4;

/** Тип опирания элемента. */
export type DeflectionSupport = 'pinned' | 'fixed' | 'cantilever';

/** Варианты типа опоры. */
export const SUPPORT_OPTIONS: readonly { value: DeflectionSupport; label: string }[] = [
  { value: 'pinned', label: 'Шарнирная (свободно опёртая)' },
  { value: 'fixed', label: 'Заделка с двух сторон' },
  { value: 'cantilever', label: 'Консоль слева (заделка)' },
];

/** Бетон: Rb,ser, Rbt,ser, Eb, МПа и коэффициент ползучести φb,cr (табл. 4.4). */
interface ConcreteProps {
  readonly rbSer: number;
  readonly rbtSer: number;
  readonly eb: number;
  readonly phiBCr: number;
}

const CONCRETE_SER: Readonly<Record<string, ConcreteProps>> = {
  B15: { rbSer: 11, rbtSer: 1.1, eb: 24000, phiBCr: 3.4 },
  B20: { rbSer: 15, rbtSer: 1.35, eb: 27500, phiBCr: 2.8 },
  B25: { rbSer: 18.5, rbtSer: 1.6, eb: 30000, phiBCr: 2.5 },
  B30: { rbSer: 22, rbtSer: 1.8, eb: 32500, phiBCr: 2.3 },
  B35: { rbSer: 25.5, rbtSer: 1.95, eb: 34500, phiBCr: 2.1 },
  B40: { rbSer: 29, rbtSer: 2.1, eb: 36000, phiBCr: 1.9 },
  B45: { rbSer: 32, rbtSer: 2.2, eb: 37000, phiBCr: 1.8 },
  B50: { rbSer: 36, rbtSer: 2.3, eb: 38000, phiBCr: 1.6 },
  B55: { rbSer: 39.5, rbtSer: 2.4, eb: 39000, phiBCr: 1.5 },
  B60: { rbSer: 43, rbtSer: 2.5, eb: 40000, phiBCr: 1.4 },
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

/** Расчётные характеристики сечения с трещинами (формула 4.48). */
interface CrackingSection {
  readonly mu: number;
  readonly phi1: number;
  readonly phi2: number;
  /** Слагаемое φ2·b·h²·Rbt,ser, кН·см. */
  readonly crackTerm: number;
  /** Знаменатель φ1·Es·As·h0², кН·см². */
  readonly denom: number;
  /** Кривизна по модулю момента M, 1/см (≥ 0). */
  curvature(mKnc: number): number;
}

/**
 * Строит зависимость кривизны от момента по формуле (4.48) пособия.
 * @param asCm2 площадь растянутой арматуры, см²
 * @param bCm ширина сечения, см
 * @param hCm высота сечения, см
 * @param h0Cm рабочая высота, см
 * @param rbSer Rb,ser, МПа
 * @param rbtSer Rbt,ser, МПа
 * @param duration длительное или непродолжительное действие
 */
function makeCrackingSection(
  asCm2: number,
  bCm: number,
  hCm: number,
  h0Cm: number,
  rbSer: number,
  rbtSer: number,
  duration: 'long' | 'short',
): CrackingSection {
  const mu = asCm2 / (bCm * h0Cm);
  const alphaS1 = duration === 'long' ? 560 / rbSer : 300 / rbSer;
  const muAs1 = mu * alphaS1;
  const f1 = phi1(muAs1);
  const muAs1Table6 = (mu * 300) / rbSer;
  const f2 = phi2(muAs1Table6, mu, duration);
  const rbtKnc = rbtSer * 0.1;
  const esKnc = ES_MPA * 0.1;
  const crackTerm = f2 * bCm * hCm * hCm * rbtKnc;
  const denom = f1 * esKnc * asCm2 * h0Cm * h0Cm;
  return {
    mu,
    phi1: f1,
    phi2: f2,
    crackTerm,
    denom,
    curvature(mKnc: number): number {
      const m = Math.abs(mKnc);
      return m > crackTerm ? (m - crackTerm) / denom : 0;
    },
  };
}

/**
 * Приведённый момент инерции полного сечения, см⁴ (формула 4.42 пособия):
 * бетон всего сечения, нижняя и верхняя арматура с коэффициентом α = Es/Eb1.
 * @param bCm ширина, см
 * @param hCm высота, см
 * @param aCm расстояние до центра нижней и верхней арматуры, см
 * @param asCm2 нижняя арматура, см²
 * @param asTopCm2 верхняя арматура, см²
 * @param eb1Mpa модуль деформации сжатого бетона Eb1, МПа
 */
function reducedInertiaCm4(
  bCm: number,
  hCm: number,
  aCm: number,
  asCm2: number,
  asTopCm2: number,
  eb1Mpa: number,
): number {
  const alpha = ES_MPA / eb1Mpa;
  const concreteArea = bCm * hCm;
  const steelBottom = alpha * asCm2;
  const steelTop = alpha * asTopCm2;
  const total = concreteArea + steelBottom + steelTop;
  const yBottom = aCm;
  const yTop = hCm - aCm;
  const yc =
    (concreteArea * (hCm / 2) + steelBottom * yBottom + steelTop * yTop) / total;
  return (
    (bCm * hCm ** 3) / 12 +
    concreteArea * (yc - hCm / 2) ** 2 +
    steelBottom * (yc - yBottom) ** 2 +
    steelTop * (yc - yTop) ** 2
  );
}

/**
 * Моменты в защемлённой с двух сторон балке с учётом перераспределения:
 * равновесие M_mid + M_sup = q·l²/8 и совместность ∫₀^{l/2} κ dx = 0.
 * @param qKnc нагрузка, кН/см
 * @param lCm пролёт, см
 * @param sagSection сечение пролёта (нижняя арматура)
 * @param hogSection сечение опоры (верхняя арматура)
 * @returns моменты в кН·см (M_sup — по модулю, hogging)
 */
function fixedMomentsKnc(
  qKnc: number,
  lCm: number,
  sagSection: CrackingSection,
  hogSection: CrackingSection,
): { readonly mSup: number; readonly mMid: number } {
  const mFree = (qKnc * lCm * lCm) / 8;
  const signedCurvature = (mKnc: number): number =>
    mKnc >= 0 ? sagSection.curvature(mKnc) : -hogSection.curvature(mKnc);

  const integral = (mSup: number): number => {
    const steps = 600;
    const hs = lCm / 2 / steps;
    let sum = 0;
    for (let i = 0; i < steps; i += 1) {
      const x = (i + 0.5) * hs;
      const m = (qKnc * x * (lCm - x)) / 2 - mSup;
      sum += signedCurvature(m) * hs;
    }
    return sum;
  };

  const f0 = integral(0);
  const fEnd = integral(mFree);
  if (!(f0 > 0 && fEnd < 0)) {
    // Малые нагрузки: сечение не растрескивается, моменты упругие.
    return { mSup: (mFree * 2) / 3, mMid: mFree / 3 };
  }
  let lo = 0;
  let hi = mFree;
  for (let i = 0; i < 60; i += 1) {
    const mid = (lo + hi) / 2;
    if (integral(mid) > 0) lo = mid;
    else hi = mid;
  }
  const mSup = (lo + hi) / 2;
  return { mSup, mMid: mFree - mSup };
}

/** Описание модуля расчёта. */
export const deflection: CalcModule = {
  id: 'deflection',
  sectionId: 'rc',
  title: 'Расчет балки по прогибам',
  subtitle:
    'Шарнирная балка, заделка с двух сторон или консоль слева под равномерной нагрузкой: кривизна с трещинами, перераспределение моментов и проверка без трещин',
  standard: 'СП 63.13330.2018, п. 8.2.19–8.2.25; Пособие к СП 63, п. 4.17–4.25',
  description:
    'Прогиб по кривизне на участке с трещинами: (1/r) = (M − φ2·b·h²·Rbt,ser)/(φ1·Es·As·h0²), ' +
    'f = S·l²/r при S = 5/48 (шарнирная балка, заделка с двух сторон) или S = 1/4 (консоль); ' +
    'для заделки с двух сторон моменты перераспределяются из условия ∫κ dx = 0, прогиб принимается ' +
    'не менее прогиба без учёта трещин; верхняя арматура над опорами задаётся отдельно; ' +
    'φ1 и φ2 — по таблицам 4.5 и 4.6 пособия к СП 63. ' +
    'Сверка с примером 44 пособия (плита 1000×200 мм, В15, As = 7,69 см², l = 5,6 м).',
  tolerancePercent: 3,

  params: [
    { id: 'l', label: 'Расчётный пролёт l (вылет консоли)', unit: 'м', kind: 'number', default: 6, min: 0.5, max: 30, step: 0.1 },
    {
      id: 'support',
      label: 'Тип опоры',
      kind: 'select',
      default: 'pinned',
      options: SUPPORT_OPTIONS.map((option) => ({ value: option.value, label: option.label })),
    },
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
      default: '12',
      options: DIAMETERS.map((d) => ({ value: String(d), label: `Ø${d}` })),
    },
    {
      id: 'as',
      label: 'Площадь растянутой арматуры As',
      unit: 'см²',
      kind: 'number',
      default: 5.655,
      min: 0,
      max: 1000000,
      step: 1,
      derived: true,
      hint: 'Считается по количеству и диаметру (ГОСТ 34028-2016)',
    },
    {
      id: 'asTopN',
      label: 'Количество стержней верхней арматуры над опорами',
      kind: 'select',
      default: '5',
      options: TOP_COUNT_OPTIONS,
    },
    {
      id: 'asTopD',
      label: 'Диаметр стержней верхней арматуры над опорами',
      unit: 'мм',
      kind: 'select',
      default: '12',
      options: DIAMETERS.map((d) => ({ value: String(d), label: `Ø${d}` })),
    },
    {
      id: 'asTop',
      label: 'Площадь верхней арматуры над опорами A’s',
      unit: 'см²',
      kind: 'number',
      default: 5.655,
      min: 0,
      max: 1000000,
      step: 1,
      derived: true,
      hint: 'Считается по количеству и диаметру (ГОСТ 34028-2016); центр тяжести принимается на расстоянии a от верхней грани',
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
   * Считает производные площади арматуры по количеству и диаметру стержней.
   * @param values значения из формы
   */
  normalize(values: ParamValues): ParamValues {
    const next: ParamValues = { ...values };
    const asN = toNumber(next, 'asN');
    const asD = toNumber(next, 'asD');
    const asTopN = toNumber(next, 'asTopN');
    const asTopD = toNumber(next, 'asTopD');
    const round3 = (v: number): number => Math.round(v * 1000) / 1000;
    const bottom = barsAreaCm2(asD, asN);
    next.as = Number.isFinite(bottom) ? round3(bottom) : 0;
    const top = asTopN > 0 ? barsAreaCm2(asTopD, asTopN) : 0;
    next.asTop = Number.isFinite(top) ? round3(top) : 0;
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
    const asTopN = toNumber(values, 'asTopN');
    const asTopD = toNumber(values, 'asTopD');
    const qFullTm = toNumber(values, 'qFull');
    const qLongTm = toNumber(values, 'qLong');
    const durationRaw = String(values.duration ?? 'long');
    const supportRaw = String(values.support ?? 'pinned');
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
    if (!Number.isInteger(asTopN) || asTopN < 0 || asTopN > 10) {
      return failure('Количество стержней верхней арматуры — от 0 до 10.');
    }
    if (asTopN > 0 && !DIAMETERS.includes(asTopD)) {
      return failure('Диаметр верхней арматуры не из сортамента (ГОСТ 34028-2016).');
    }
    const asCm2 = barsAreaCm2(asD, asN);
    const asTopCm2 = asTopN > 0 ? barsAreaCm2(asTopD, asTopN) : 0;
    if (!Number.isFinite(asCm2) || asCm2 <= 0) return failure('Площадь арматуры As должна быть положительной.');
    if (asTopN > 0 && (!Number.isFinite(asTopCm2) || asTopCm2 <= 0)) {
      return failure('Площадь верхней арматуры A’s должна быть положительной.');
    }
    if (!Number.isFinite(qFullTm) || qFullTm < 0 || !Number.isFinite(qLongTm) || qLongTm < 0) {
      return failure('Нагрузки не могут быть отрицательными.');
    }
    if (durationRaw !== 'long' && durationRaw !== 'short') {
      return failure('Неизвестный характер действия нагрузки.');
    }
    if (supportRaw !== 'pinned' && supportRaw !== 'fixed' && supportRaw !== 'cantilever') {
      return failure('Неизвестный тип опоры.');
    }
    const duration = durationRaw;
    const support: DeflectionSupport = supportRaw;
    if (duration === 'long' && qLongTm <= 0) return failure('Для длительного действия задайте q_l > 0.');
    if ((support === 'fixed' || support === 'cantilever') && asTopCm2 <= 0) {
      return failure('Для выбранной схемы задайте верхнюю арматуру над опорами (A’s > 0).');
    }

    // единицы пособия: см, кН, кН/см², кН·см
    const b = bMm / 10;
    const h = hMm / 10;
    const a = aMm / 10;
    const h0 = (hMm - aMm) / 10;
    const lCm = lM * 100;
    const lMm = lM * 1000;
    const qTm = duration === 'long' ? qLongTm : qFullTm;
    const qKnm = qTm * KN_PER_TON; // кН/м
    const qKnc = qKnm / 100; // кН/см

    const sagSection = makeCrackingSection(
      asCm2,
      b,
      h,
      h0,
      concrete.rbSer,
      concrete.rbtSer,
      duration,
    );
    const hogSection =
      asTopCm2 > 0
        ? makeCrackingSection(
            asTopCm2,
            b,
            h,
            h0,
            concrete.rbSer,
            concrete.rbtSer,
            duration,
          )
        : sagSection;

    const mFreeKnm = (qKnm * lM * lM) / 8;
    let mMidKnm = mFreeKnm;
    let mSupKnm = 0;
    let kMidMm = 0;
    let kSupMm = 0;
    let fCrackedMm = 0;
    let mFormula = '';
    let curvatureRows: ResultRow[] = [];
    let momentRows: ResultRow[] = [];

    const supportLabel =
      support === 'pinned'
        ? 'Шарнирная (свободно опёртая)'
        : support === 'fixed'
          ? 'Заделка с двух сторон'
          : 'Консоль слева (заделка)';

    if (support === 'pinned') {
      mMidKnm = mFreeKnm;
      kMidMm = sagSection.curvature(mMidKnm * 100) / 10;
      fCrackedMm = S_UNIFORM * lMm * lMm * kMidMm;
      mFormula = 'q·l² / 8';
      momentRows = [
        {
          label: 'Изгибающий момент M',
          value: mMidKnm / KN_PER_TON,
          unit: 'тс·м',
          formula: mFormula,
          digits: 2,
        },
      ];
      curvatureRows = [
        {
          label: 'Кривизна (1/r)',
          value: kMidMm * 1e6,
          unit: '10⁻⁶ 1/мм',
          formula: '(M − φ2·b·h²·Rbt,ser) / (φ1·Es·As·h0²)',
          digits: 2,
        },
      ];
    } else if (support === 'fixed') {
      const moments = fixedMomentsKnc(qKnc, lCm, sagSection, hogSection);
      mSupKnm = moments.mSup / 100;
      mMidKnm = moments.mMid / 100;
      kMidMm = sagSection.curvature(moments.mMid) / 10;
      kSupMm = hogSection.curvature(moments.mSup) / 10;
      fCrackedMm = Math.max(
        0,
        (kMidMm * S_UNIFORM - kSupMm * (1 / 8 - S_UNIFORM)) * lMm * lMm,
      );
      mFormula = 'q·l² / 8 − M_sup';
      momentRows = [
        {
          label: 'Изгибающий момент M_mid (пролёт)',
          value: mMidKnm / KN_PER_TON,
          unit: 'тс·м',
          formula: mFormula,
          digits: 2,
        },
        {
          label: 'Опорный момент M_sup (заделка)',
          value: mSupKnm / KN_PER_TON,
          unit: 'тс·м',
          formula: 'из условия ∫κ dx = 0 (перераспределение)',
          digits: 2,
        },
        {
          label: 'Доля опорного момента M_sup/(q·l²/8)',
          value: mSupKnm / mFreeKnm,
          formula: 'упругая доля 2/3 = 0,667',
          digits: 3,
        },
      ];
      curvatureRows = [
        {
          label: 'Кривизна в середине пролёта (1/r)_mid',
          value: kMidMm * 1e6,
          unit: '10⁻⁶ 1/мм',
          formula: '(M_mid − φ2·b·h²·Rbt,ser) / (φ1·Es·As·h0²)',
          digits: 2,
        },
        {
          label: 'Кривизна на опоре (1/r)_sup',
          value: kSupMm * 1e6,
          unit: '10⁻⁶ 1/мм',
          formula: '(M_sup − φ2·b·h²·Rbt,ser) / (φ1·Es·A’s·h0²)',
          digits: 2,
        },
      ];
    } else {
      mSupKnm = (qKnm * lM * lM) / 2;
      mMidKnm = 0;
      kSupMm = hogSection.curvature(mSupKnm * 100) / 10;
      fCrackedMm = S_CANTILEVER * lMm * lMm * kSupMm;
      mFormula = 'q·l² / 2 (в заделке)';
      momentRows = [
        {
          label: 'Изгибающий момент M (в заделке)',
          value: mSupKnm / KN_PER_TON,
          unit: 'тс·м',
          formula: mFormula,
          digits: 2,
        },
      ];
      curvatureRows = [
        {
          label: 'Кривизна у заделки (1/r)',
          value: kSupMm * 1e6,
          unit: '10⁻⁶ 1/мм',
          formula: '(M − φ2·b·h²·Rbt,ser) / (φ1·Es·A’s·h0²)',
          digits: 2,
        },
      ];
    }

    // --- без трещин (4.42–4.44) ---
    const eb1Mpa = duration === 'long' ? concrete.eb / (1 + concrete.phiBCr) : 0.85 * concrete.eb;
    const eb1Knc = eb1Mpa * 0.1;
    const iredCm4 = reducedInertiaCm4(b, h, a, asCm2, asTopCm2, eb1Mpa);
    const uncrackedFactor =
      support === 'pinned' ? 5 / 384 : support === 'fixed' ? 1 / 384 : 1 / 8;
    const fUncrackedMm =
      ((uncrackedFactor * qKnc * lCm ** 4) / (eb1Knc * iredCm4)) * 10; // см → мм

    const fMm = Math.max(fCrackedMm, fUncrackedMm);
    const limitSpanM = support === 'cantilever' ? 2 * lM : lM;
    const fUlt = ultimateDeflection(limitSpanM);

    const warnings: string[] = [];
    if (fMm > fUlt) {
      warnings.push(
        `Прогиб f = ${fmtNumber(fMm, 1)} мм больше предельного f_ult = ${fmtNumber(fUlt, 1)} мм: условие f ≤ f_ult не выполняется.`,
      );
    }

    const crackFormula =
      support === 'pinned'
        ? 'f = (5/48)·l²·(1/r)'
        : support === 'fixed'
          ? 'f = [(1/r)_mid·S − (1/r)_sup·(1/8 − S)]·l², S = 5/48'
          : 'f = (1/4)·l²·(1/r)';

    const groups: ResultGroup[] = [
      {
        title: 'Результат',
        rows: [
          {
            label: 'Прогиб f',
            value: fMm,
            unit: 'мм',
            formula: 'f = max(f с трещинами; f без трещин)',
            emphasis: true,
            digits: 1,
          },
          {
            label: 'Прогиб с учётом трещин f_cr',
            value: fCrackedMm,
            unit: 'мм',
            formula: crackFormula,
            digits: 1,
          },
          {
            label: 'Прогиб без учёта трещин f_un',
            value: fUncrackedMm,
            unit: 'мм',
            formula:
              support === 'pinned'
                ? 'f = 5·q·l⁴ / (384·Eb1·Ired)'
                : support === 'fixed'
                  ? 'f = q·l⁴ / (384·Eb1·Ired)'
                  : 'f = q·l⁴ / (8·Eb1·Ired)',
            digits: 1,
          },
          {
            label: 'Предельный прогиб f_ult',
            value: fUlt,
            unit: 'мм',
            formula:
              support === 'cantilever'
                ? 'эстетические требования (пролёт 2·l)'
                : 'эстетические требования',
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
          {
            label: 'Тип опоры',
            value: supportLabel,
            formula:
              support === 'pinned'
                ? 'шарнирная, свободно опёртая'
                : support === 'fixed'
                  ? 'заделка с двух сторон, моменты с перераспределением'
                  : 'консоль слева, жёсткая заделка',
          },
          ...momentRows,
          { label: 'Рабочая высота h0', value: h0 * 10, unit: 'мм', formula: 'h − a', digits: 1 },
          { label: 'Коэффициент армирования μ', value: sagSection.mu, formula: 'As / (b·h0)', digits: 4 },
          { label: 'μ·αs1 (табл. 4.5)', value: sagSection.mu * (duration === 'long' ? 560 / concrete.rbSer : 300 / concrete.rbSer), formula: 'αs1 = 560/Rb,ser (или 300/Rb,ser)', digits: 3 },
          { label: 'φ1 (табл. 4.5)', value: sagSection.phi1, formula: 'по μ·αs1, μ′f = 0', digits: 3 },
          { label: 'μ·300/Rb,ser (табл. 4.6)', value: (sagSection.mu * 300) / concrete.rbSer, formula: 'для φ2', digits: 3 },
          { label: 'φ2 (табл. 4.6)', value: sagSection.phi2, formula: 'по μ·300/Rb,ser, μ = As/(b·h0)', digits: 3 },
          ...(support !== 'pinned'
            ? [
                {
                  label: 'Коэффициент армирования μ верхней арматуры',
                  value: hogSection.mu,
                  formula: 'A’s / (b·h0)',
                  digits: 4,
                },
                {
                  label: 'φ1 верхней арматуры (табл. 4.5)',
                  value: hogSection.phi1,
                  formula: 'по μ·αs1 (A’s)',
                  digits: 3,
                },
                {
                  label: 'φ2 верхней арматуры (табл. 4.6)',
                  value: hogSection.phi2,
                  formula: 'по μ·300/Rb,ser (A’s)',
                  digits: 3,
                },
              ]
            : []),
          ...curvatureRows,
        ],
      },
      {
        title: 'Проверка без учёта трещин',
        rows: [
          {
            label: 'Модуль деформации Eb1',
            value: eb1Mpa,
            unit: 'МПа',
            formula:
              duration === 'long'
                ? `Eb/(1+φb,cr) = ${fmtNumber(concrete.eb, 0)}/(1+${fmtNumber(concrete.phiBCr, 1)})`
                : '0,85·Eb',
            digits: 0,
          },
          {
            label: 'Приведённый момент инерции Ired',
            value: iredCm4,
            unit: 'см⁴',
            formula: 'полное сечение + α·As + α·A’s, α = Es/Eb1',
            digits: 0,
          },
          {
            label: 'Прогиб без учёта трещин f_un',
            value: fUncrackedMm,
            unit: 'мм',
            formula:
              support === 'pinned'
                ? '5·q·l⁴ / (384·Eb1·Ired)'
                : support === 'fixed'
                  ? 'q·l⁴ / (384·Eb1·Ired)'
                  : 'q·l⁴ / (8·Eb1·Ired)',
            digits: 1,
          },
          {
            label: 'Прогиб с учётом трещин f_cr',
            value: fCrackedMm,
            unit: 'мм',
            formula: crackFormula,
            digits: 1,
          },
          {
            label: 'Принятый прогиб f = max(f_cr; f_un)',
            value: fMm,
            unit: 'мм',
            formula: 'пособие к СП 63, п. 4.19',
            digits: 1,
          },
        ],
      },
    ];

    const schemeNotes: string[] = [];
    if (support === 'pinned') {
      schemeNotes.push(
        'Прогиб — формула (4.36) пособия при S = 5/48 (свободно опёртая балка, равномерная нагрузка, таблица 4.3).',
      );
      schemeNotes.push(
        'Момент M = q·l²/8 — середина пролёта свободно опёртой балки; при длительном действии используется q_l (постоянные и длительные нагрузки).',
      );
    } else if (support === 'fixed') {
      schemeNotes.push(
        'Заделка с двух сторон: равновесие M_mid + M_sup = q·l²/8, перераспределение моментов — из условия совместности деформаций ∫₀^{l/2} κ dx = 0 (углы поворота на опоре и в середине пролёта равны нулю); в пролёте кривизна по нижней арматуре As, на опоре — по верхней A’s (формула 4.48).',
      );
      schemeNotes.push(
        'Прогиб с трещинами — формула (4.38) пособия: f = [(1/r)_mid·S − (1/r)_sup·(1/8 − S)]·l² при S = 5/48 (опоры симметричны).',
      );
    } else {
      schemeNotes.push(
        'Консоль слева (жёсткая заделка слева, свободный конец справа): M = q·l²/2 в заделке, растянута верхняя арматура A’s; прогиб по формуле (4.36) при S = 1/4 (таблица 4.3).',
      );
      schemeNotes.push(
        'Для консоли предельный прогиб определён по удвоенному вылету 2·l (примечание к табл. Д.1 СП 20.13330).',
      );
    }

    return {
      ok: true,
      warnings,
      figures: [
        {
          title: 'Схема: балка, сечение и прогиб',
          placement: 'top',
          svg: renderDeflectionDiagram({
            support,
            lM,
            bMm,
            hMm,
            aMm,
            h0Mm: h0 * 10,
            concrete: String(values.concrete ?? ''),
            asN,
            asD,
            asCm2,
            asTopN,
            asTopD,
            asTopCm2,
            qTm,
            duration,
            mMidTm: mMidKnm / KN_PER_TON,
            mSupTm: mSupKnm / KN_PER_TON,
            kMidMm,
            kSupMm,
            curvatureMm: support === 'pinned' ? kMidMm : support === 'fixed' ? kMidMm : kSupMm,
            fMm,
            fCrackedMm,
            fUncrackedMm,
            fUltMm: fUlt,
          }),
        },
      ],
      notes: [
        'Кривизна на участке с трещинами — упрощённая формула (4.48) пособия к СП 63 (п. 4.25): (1/r) = (M − φ2·b·h²·Rbt,ser)/(φ1·Es·As·h0²).',
        'φ1 — таблица 4.5 пособия (строка μ′f = 0, прямоугольное сечение); при длительном действии αs1 = 560/Rb,ser, при непродолжительном — 300/Rb,ser.',
        'φ2 — таблица 4.6 пособия (μ′ = 0); μas1 = μ·300/Rb,ser. Влажность воздуха 40–75 % (формула применима при влажности > 40 %).',
        ...schemeNotes,
        'Прогиб без учёта трещин — формулы (4.42), (4.43), (4.44) пособия: (1/r) = M/(Eb1·Ired), Ired по полному сечению с учётом нижней и верхней арматуры; при длительном действии Eb1 = Eb/(1+φb,cr), φb,cr — по табл. 4.4, при непродолжительном — Eb1 = 0,85·Eb. Прогиб принимается не менее прогиба без учёта трещин.',
        'Предельный прогиб — по эстетико-психологическим требованиям СП 20.13330 (прил. Е): до 1 м — l/120; 1–3 м — l/150; 3–6 м — линейно 20…30 мм; 6–24 м — l/200.',
        'Нагрузки — нормативные (γf = 1,0), основное сочетание по СП 20.13330 для второй группы предельных состояний (коэффициенты сочетаний ψ = 1,0). q — полная: постоянные + длительные + кратковременные; q_l — постоянные и длительные: постоянные + пониженные значения временных (полезные — по табл. 8.3, снег — 0,5 полного; ветер и кратковременные не входят).',
        'Нагрузка задаётся на 1 пог. м элемента: для плиты шириной b = 1 м она численно равна нагрузке с 1 м², для балки — нагрузке с грузовой полосы плюс собственный вес; 1 кН/м = 0,10197 тс/м.',
        'Сверка с примером 44 пособия: пособие принимает φ2 = 0,13 (по таблице при μ·300/Rb,ser = 0,121 — 0,14), расхождение прогиба ~2 %.',
      ],
      groups,
    };
  },
};
