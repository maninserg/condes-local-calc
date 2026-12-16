/**
 * Прочность наклонного сечения при действии поперечной силы — СП 63.13330.2018,
 * п. 8.1.31–8.1.34 (модель наклонных сечений).
 *
 * Проверки:
 *  1. Полоса между наклонными сечениями (п. 8.1.32):
 *       Q ≤ φb1 · Rb · b · h0,  φb1 = 0,3.
 *  2. Наклонное сечение (п. 8.1.33):
 *       Q ≤ Qb + Qsw,
 *       Qb  = Mb / c,  Mb = φb2 · Rbt · b · h0²,  φb2 = 1,5,
 *       Qsw = φsw · qsw · c0,  φsw = 0,75,  qsw = Rsw · Asw / sw.
 *
 * Длина проекции невыгоднейшего наклонного сечения при равномерной нагрузке
 * (п. 3.2.19 пособия к СП 63):
 *   если qsw/(Rbt·b) > 2: c = √(Mb / (0,75·qsw + q1)),
 *   иначе:                c = √(Mb / q1),
 *   c0 = min(c, 2h0).
 * Нагрузка в сечении: Q = Qmax − q1·c.
 *
 * Единицы ввода/вывода — тс и тс/м (1 тс = 9,80665 кН), как в других модулях
 * раздела; внутри — Н и мм, как в формулах СП.
 */

import { fmtNumber } from '../../core/format';
import { BAR_SIZES, barAreaCm2 } from '../../core/rebar-sortament';
import type { CalcModule, CalcResult, ParamValues, ResultGroup } from '../../core/types';
import { renderShearDiagram } from './svg';

/** Перевод: 1 тс = 9,80665 кН = 9806,65 Н. */
export const N_PER_TON = 9806.65;

/** 1 тс/м = 9,80665 Н/мм. */
const N_PER_MM_PER_TON_PER_M = 9.80665;

/** Перевод интенсивности хомутов: 1 Н/мм = 1,01972 кгс/см. */
export const N_MM_PER_KGS_CM = 1 / 0.980665;

/** Бетон: Rb и Rbt, МПа — табл. 6.8 СП 63.13330. */
export const CONCRETE: Readonly<Record<string, { readonly rb: number; readonly rbt: number }>> = {
  B15: { rb: 8.5, rbt: 0.75 },
  B20: { rb: 11.5, rbt: 0.9 },
  B25: { rb: 14.5, rbt: 1.05 },
  B30: { rb: 17.0, rbt: 1.15 },
  B35: { rb: 19.5, rbt: 1.3 },
  B40: { rb: 22.0, rbt: 1.4 },
  B45: { rb: 25.0, rbt: 1.5 },
  B50: { rb: 27.5, rbt: 1.6 },
  B55: { rb: 30.0, rbt: 1.7 },
  B60: { rb: 33.0, rbt: 1.8 },
};

/** Продольная арматура: Rs, МПа — табл. 6.14 СП 63.13330. */
const RS: Readonly<Record<string, number>> = {
  A240: 215,
  A400: 350,
  A500: 435,
  A600: 520,
};

/** Поперечная арматура: Rsw, МПа — табл. 6.14 СП 63.13330. */
export const RSW: Readonly<Record<string, number>> = {
  A240: 170,
  A400: 280,
  A500: 300,
  A600: 300,
};

/** Исходные данные для расчёта (силы в Н, длины в мм). */
export interface ShearInput {
  /** Ширина сечения b, мм. */
  readonly b: number;
  /** Рабочая высота h0, мм. */
  readonly h0: number;
  /** Rb, МПа. */
  readonly rb: number;
  /** Rbt, МПа. */
  readonly rbt: number;
  /** Rsw, МПа. */
  readonly rsw: number;
  /** Площадь поперечной арматуры в сечении Asw, мм². */
  readonly asw: number;
  /** Шаг поперечной арматуры sw, мм. */
  readonly sw: number;
  /** Равномерная нагрузка q1, Н/мм (численно равно кН/м). */
  readonly q1: number;
  /** Поперечная сила на опоре Qmax, Н. */
  readonly q: number;
}

/** Результат расчёта в единицах формул (Н, мм). */
export interface ShearResult {
  /** Интенсивность хомутов qsw = Rsw·Asw/sw, Н/мм. */
  readonly qsw: number;
  /** Mb = 1,5·Rbt·b·h0², Н·мм. */
  readonly mb: number;
  /** Длина проекции c, мм. */
  readonly c: number;
  /** Расчётная длина c0 = min(c, 2h0), мм. */
  readonly c0: number;
  /** Поперечная сила от бетона Qb, Н. */
  readonly qb: number;
  /** Поперечная сила от хомутов Qsw, Н. */
  readonly qswForce: number;
  /** Сила в наклонном сечении Q = Qmax − q1·c, Н. */
  readonly qSection: number;
  /** Предел по полосе между наклонными сечениями 0,3·Rb·b·h0, Н. */
  readonly qStrut: number;
  /** Прочность по наклонному сечению обеспечена. */
  readonly shearOk: boolean;
  /** Прочность по полосе обеспечена. */
  readonly strutOk: boolean;
  /** Хомуты в расчёте не учтены: qsw < 0,25·Rbt·b. */
  readonly stirrupsIgnored: boolean;
  /** Максимальный шаг хомутов sw,max = Rbt·b·h0²/Q, мм. */
  readonly swMax: number;
}

/**
 * Выполняет расчёт наклонного сечения.
 * @param input исходные данные в Н и мм
 */
export function computeShear(input: ShearInput): ShearResult {
  const { b, h0, rb, rbt, rsw, asw, sw, q1, q } = input;

  const qStrut = 0.3 * rb * b * h0;
  const strutOk = q <= qStrut;

  const qsw = (rsw * asw) / sw;
  const stirrupsIgnored = qsw < 0.25 * rbt * b;

  const mb = 1.5 * rbt * b * h0 * h0;

  let c: number;
  if (q1 > 0) {
    const ratio = qsw / (rbt * b);
    c = ratio > 2 ? Math.sqrt(mb / (0.75 * qsw + q1)) : Math.sqrt(mb / q1);
  } else {
    c = 2 * h0;
  }
  const c0 = Math.min(c, 2 * h0);

  let qb = mb / c;
  const qbMax = 2.5 * rbt * b * h0;
  const qbMin = 0.5 * rbt * b * h0;
  qb = Math.min(qbMax, Math.max(qbMin, qb));

  const qswForce = stirrupsIgnored ? 0 : 0.75 * qsw * c0;
  const qSection = Math.max(0, q - q1 * c);
  const shearOk = qSection <= qb + qswForce;
  const swMax = q > 0 ? (rbt * b * h0 * h0) / q : Number.POSITIVE_INFINITY;

  return {
    qsw,
    mb,
    c,
    c0,
    qb,
    qswForce,
    qSection,
    qStrut,
    shearOk,
    strutOk,
    stirrupsIgnored,
    swMax,
  };
}

/** Диаметры хомутов по сортаменту ГОСТ 34028-2016, мм. */
export const STIRRUP_DIAMETERS = BAR_SIZES.map((size) => size.d);

/** Варианты количества продольных стержней. */
const LONG_BARS_OPTIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => ({ value: String(n), label: String(n) }));

/** Варианты количества срезов хомутов в сечении. */
const SECTIONS_OPTIONS = [0, 1, 2, 3, 4, 5, 6].map((n) => ({ value: String(n), label: String(n) }));

/** Читает числовой параметр. */
function toNumber(values: ParamValues, id: string): number {
  const raw = values[id];
  return typeof raw === 'number' ? raw : Number(String(raw).replace(',', '.'));
}

/** Н·мм → тс·м. */
function nmmToTm(value: number): number {
  return value / 9.80665e6;
}

/** Результат проверки наклонного сечения на действие момента. */
export interface MomentCheckResult {
  /** Длина проекции c = 2h0, мм. */
  readonly c: number;
  /** Ms — момент от продольной арматуры, Н·мм. */
  readonly ms: number;
  /** Msw — момент от хомутов, Н·мм. */
  readonly msw: number;
  /** M — момент в сечении при x = c от опоры, Н·мм. */
  readonly mSection: number;
  /** Прочность по моменту обеспечена. */
  readonly momentOk: boolean;
}

/**
 * Проверка наклонного сечения на действие момента по СП 63.13330.2018, п. 8.1.35
 * (допускаемый вариант: c = 2h0, Msw = 0,5·qsw·c²).
 * @param input данные в Н и мм
 */
export function computeMomentCheck(input: {
  readonly q: number;
  readonly q1: number;
  readonly h0: number;
  readonly nsForce: number;
  readonly zs: number;
  readonly qsw: number;
}): MomentCheckResult {
  const c = 2 * input.h0;
  const ms = input.nsForce * input.zs;
  const msw = 0.5 * input.qsw * c * c;
  const mSection = Math.max(0, input.q * c - (input.q1 * c * c) / 2);
  return { c, ms, msw, mSection, momentOk: mSection <= ms + msw };
}

/** Н → тс. */
function nToTon(value: number): number {
  return value / N_PER_TON;
}

/** тс → Н. */
function tonToN(value: number): number {
  return value * N_PER_TON;
}

/** Площадь n стержней диаметра d по ГОСТ 34028-2016, см² (0 при неверных данных). */
function derivedArea(d: number, n: number): number {
  const areaCm2 = barAreaCm2(d);
  if (areaCm2 === undefined || !Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n * areaCm2 * 1000) / 1000;
}

/**
 * Площадь n стержней диаметра d по ГОСТ 34028-2016, мм² (для расчёта).
 * @param d диаметр, мм
 * @param n количество, шт
 */
export function barsAreaMm2(d: number, n: number): number {
  const areaCm2 = barAreaCm2(d);
  if (areaCm2 === undefined || !Number.isFinite(n) || n < 0) return Number.NaN;
  return n * areaCm2 * 100;
}

/** Ошибка расчёта в формате результата. */
function failure(message: string): CalcResult {
  return { ok: false, groups: [], warnings: [message], notes: [] };
}

/** Описание модуля расчёта. */
export const shear: CalcModule = {
  id: 'shear',
  sectionId: 'rc',
  title: 'Прочность наклонного сечения (проверка)',
  subtitle: 'Модель наклонных сечений: полоса между трещинами и наклонное сечение с хомутами',
  standard: 'СП 63.13330.2018, п. 8.1.31–8.1.34',
  description:
    'Проверка прочности изгибаемого элемента при действии поперечной силы: бетонная полоса ' +
    'Q ≤ 0,3·Rb·b·h0 и наклонное сечение Q ≤ Qb + Qsw с равномерной нагрузкой q1. ' +
    'Тестовые примеры — №12 и №13 пособия к СП 63.13330.',
  tolerancePercent: 1,

  params: [
    { id: 'b', label: 'Ширина сечения b', unit: 'мм', kind: 'number', default: 150, min: 20, max: 2000, step: 5 },
    { id: 'h', label: 'Высота сечения h', unit: 'мм', kind: 'number', default: 450, min: 100, max: 3000, step: 5 },
    { id: 'a', label: 'Расстояние до центра тяжести нижней арматуры a', unit: 'мм', kind: 'number', default: 35, min: 5, max: 1000, step: 5 },
    {
      id: 'concrete',
      label: 'Класс бетона',
      kind: 'select',
      default: 'B25',
      options: Object.keys(CONCRETE).map((value) => ({ value, label: value })),
    },
    {
      id: 'rsw',
      label: 'Класс поперечной арматуры',
      kind: 'select',
      default: 'A500',
      options: Object.keys(RSW).map((value) => ({ value, label: value })),
    },
    {
      id: 'dsw',
      label: 'Диаметр хомутов',
      unit: 'мм',
      kind: 'select',
      default: '8',
      options: STIRRUP_DIAMETERS.map((d) => ({ value: String(d), label: `Ø${d}` })),
    },
    {
      id: 'nsw',
      label: 'Количество срезов хомутов в сечении',
      kind: 'select',
      default: '2',
      options: SECTIONS_OPTIONS,
      hint: '0 — без хомутов',
    },
    {
      id: 'asw',
      label: 'Площадь хомутов Asw в сечении',
      unit: 'см²',
      kind: 'number',
      default: 1.006,
      min: 0,
      max: 10000,
      step: 0.01,
      derived: true,
      hint: 'Считается: число срезов × площадь стержня (ГОСТ 34028-2016)',
    },
    { id: 'sw', label: 'Шаг хомутов sw', unit: 'мм', kind: 'number', default: 100, min: 20, max: 1000, step: 10 },
    {
      id: 'q1',
      label: 'Равномерная нагрузка q1',
      unit: 'тс/м',
      kind: 'number',
      default: 1.32,
      min: 0,
      max: 1000,
      step: 0.05,
      hint: 'Сплошная q; с временной эквивалентной qv: q − 0,5·qv',
    },
    { id: 'q', label: 'Поперечная сила на опоре Qmax', unit: 'тс', kind: 'number', default: 6.32, min: 0, max: 10000, step: 0.1 },

    {
      id: 'ds',
      label: 'Диаметр продольной арматуры',
      unit: 'мм',
      kind: 'select',
      default: '25',
      options: STIRRUP_DIAMETERS.map((d) => ({ value: String(d), label: `Ø${d}` })),
    },
    {
      id: 'ns',
      label: 'Количество стержней продольной арматуры',
      kind: 'select',
      default: '2',
      options: LONG_BARS_OPTIONS,
    },
    {
      id: 'asl',
      label: 'Площадь продольной арматуры As',
      unit: 'см²',
      kind: 'number',
      default: 9.818,
      min: 0,
      max: 100000,
      step: 0.01,
      derived: true,
      hint: 'Считается: количество × площадь стержня (ГОСТ 34028-2016)',
    },
    {
      id: 'rs',
      label: 'Класс продольной арматуры',
      kind: 'select',
      default: 'A500',
      options: Object.keys(RS).map((value) => ({ value, label: value })),
    },
  ],

  /**
   * Считает производное поле площади хомутов: число срезов × площадь стержня.
   * @param values значения из формы
   */
  normalize(values: ParamValues): ParamValues {
    const next: ParamValues = { ...values };
    const asw = derivedArea(toNumber(next, 'dsw'), toNumber(next, 'nsw'));
    const asl = derivedArea(toNumber(next, 'ds'), toNumber(next, 'ns'));
    next.asw = asw;
    next.asl = asl;
    return next;
  },

  /**
   * Выполняет проверку прочности наклонного сечения.
   * @param values значения параметров
   */
  compute(values: ParamValues): CalcResult {
    const b = toNumber(values, 'b');
    const h = toNumber(values, 'h');
    const a = toNumber(values, 'a');
    const h0 = h - a;
    const dsw = toNumber(values, 'dsw');
    const nsw = toNumber(values, 'nsw');
    const sw = toNumber(values, 'sw');
    const q1Tm = toNumber(values, 'q1');
    const qTon = toNumber(values, 'q');
    const ds = toNumber(values, 'ds');
    const ns = toNumber(values, 'ns');
    const rsClass = RS[String(values.rs ?? 'A400')];
    const concrete = CONCRETE[String(values.concrete ?? '')];
    const rsw = RSW[String(values.rsw ?? '')];

    if (!concrete) return failure('Неизвестный класс бетона.');
    if (rsw === undefined) return failure('Неизвестный класс поперечной арматуры.');
    if (!Number.isFinite(b) || b <= 0) {
      return failure('Ширина сечения b должна быть положительной.');
    }
    if (!Number.isFinite(h) || h <= 0) {
      return failure('Высота сечения h должна быть положительной.');
    }
    if (!Number.isFinite(a) || a <= 0 || a >= h) {
      return failure('Расстояние a до центра нижней арматуры должно быть больше 0 и меньше h.');
    }
    const areaCm2 = barAreaCm2(dsw);
    if (areaCm2 === undefined) return failure('Диаметр хомутов не из сортамента (ГОСТ 34028-2016).');
    if (!Number.isInteger(nsw) || nsw < 0 || nsw > 6) return failure('Количество срезов хомутов — от 0 до 6 (0 — без хомутов).');
    const asw = barsAreaMm2(dsw, nsw); // мм²
    if (!Number.isFinite(sw) || sw <= 0) return failure('Шаг хомутов sw должен быть положительным.');
    if (!Number.isFinite(q1Tm) || q1Tm < 0) return failure('Нагрузка q1 не может быть отрицательной.');
    if (!Number.isFinite(qTon) || qTon < 0) return failure('Поперечная сила Q не может быть отрицательной.');
    if (barAreaCm2(ds) === undefined) return failure('Диаметр продольной арматуры не из сортамента (ГОСТ 34028-2016).');
    if (!Number.isInteger(ns) || ns < 1 || ns > 10) return failure('Количество стержней продольной арматуры — от 1 до 10.');
    if (rsClass === undefined) return failure('Неизвестный класс продольной арматуры.');

    const result = computeShear({
      b,
      h0,
      rb: concrete.rb,
      rbt: concrete.rbt,
      rsw,
      asw,
      sw,
      q1: q1Tm * N_PER_MM_PER_TON_PER_M,
      q: tonToN(qTon),
    });

    // Хомуты, учитываемые в моментной проверке
    const qswEff = result.stirrupsIgnored ? 0 : result.qsw;
    const asLong = barsAreaMm2(ds, ns); // мм²
    const nsForce = rsClass * asLong; // Н, Ns = Rs·As
    let zs = h0 - nsForce / (2 * concrete.rb * b); // мм, СП 63 п. 8.1.35
    if (!(zs > 0)) {
      return failure('Продольная арматура не может быть уравновешена сжатой зоной (плечо zs ≤ 0).');
    }
    const moments = computeMomentCheck({
      q: tonToN(qTon),
      q1: q1Tm * N_PER_MM_PER_TON_PER_M,
      h0,
      nsForce,
      zs,
      qsw: qswEff,
    });

    const warnings: string[] = [];
    if (!moments.momentOk) {
      warnings.push(
        `Прочность наклонного сечения на действие момента не обеспечена: M = ${fmtNumber(nmmToTm(moments.mSection), 2)} тс·м > Ms + Msw = ${fmtNumber(nmmToTm(moments.ms + moments.msw), 2)} тс·м.`,
      );
    }
    if (!result.strutOk) {
      warnings.push(
        `Прочность по полосе между наклонными сечениями не обеспечена: Q = ${fmtNumber(qTon, 2)} тс > 0,3·Rb·b·h0 = ${fmtNumber(nToTon(result.qStrut), 2)} тс.`,
      );
    }
    if (!result.shearOk) {
      warnings.push(
        `Прочность по наклонному сечению не обеспечена: Q = ${fmtNumber(nToTon(result.qSection), 2)} тс > Qb + Qsw = ${fmtNumber(nToTon(result.qb + result.qswForce), 2)} тс.`,
      );
    }
    if (result.stirrupsIgnored) {
      warnings.push(
        `Интенсивность хомутов qsw = ${fmtNumber(result.qsw * N_MM_PER_KGS_CM, 1)} кгс/см меньше 0,25·Rbt·b = ${fmtNumber(0.25 * concrete.rbt * b * N_MM_PER_KGS_CM, 1)} кгс/см: по СП 63 хомуты в расчёте не учитываются (Qsw = 0).`,
      );
    }
    if (sw > result.swMax) {
      warnings.push(
        `Шаг хомутов sw = ${fmtNumber(sw, 0)} мм больше максимального sw,max = Rbt·b·h0²/Q = ${fmtNumber(result.swMax, 0)} мм.`,
      );
    }
    if (sw > h0 / 2) {
      warnings.push(`Шаг хомутов sw = ${fmtNumber(sw, 0)} мм больше h0/2 = ${fmtNumber(h0 / 2, 1)} мм (конструктивное требование).`);
    }
    if (sw > 300) {
      warnings.push(`Шаг хомутов sw = ${fmtNumber(sw, 0)} мм больше 300 мм (конструктивное требование).`);
    }

    const shearText = result.shearOk ? 'обеспечена' : 'не обеспечена';
    const strutText = result.strutOk ? 'обеспечена' : 'не обеспечена';

    const groups: ResultGroup[] = [
      {
        title: 'Результат',
        rows: [
          {
            label: 'Qb + Qsw (воспринимается)',
            value: nToTon(result.qb + result.qswForce),
            unit: 'тс',
            formula: 'Qb + Qsw',
            emphasis: true,
            digits: 2,
          },
          {
            label: 'Q в наклонном сечении',
            value: nToTon(result.qSection),
            unit: 'тс',
            formula: 'Qmax − q1·c',
            digits: 2,
          },
          {
            label: 'Ms + Msw (воспринимается)',
            value: nmmToTm(moments.ms + moments.msw),
            unit: 'тс·м',
            formula: 'Ms + Msw',
            emphasis: true,
            digits: 2,
          },
        ],
      },
      {
        title: 'Проверка',
        rows: [
          { label: 'Прочность по наклонному сечению', value: shearText, formula: 'Q ≤ Qb + Qsw' },
          { label: 'Полоса между наклонными сечениями', value: strutText, formula: 'Q ≤ 0,3·Rb·b·h0' },
          {
            label: 'Прочность наклонного сечения на действие момента',
            value: moments.momentOk ? 'обеспечена' : 'не обеспечена',
            formula: 'M ≤ Ms + Msw',
          },
        ],
      },
      {
        title: 'Составляющие',
        rows: [
          { label: 'h0 — рабочая высота', value: h0, unit: 'мм', formula: 'h − a', digits: 1 },
          { label: 'Qb — поперечная сила от бетона', value: nToTon(result.qb), unit: 'тс', formula: 'Mb / c', digits: 2 },
          { label: 'Qsw — поперечная сила от хомутов', value: nToTon(result.qswForce), unit: 'тс', formula: '0,75·qsw·c0', digits: 2 },
          { label: 'Asw — площадь хомутов', value: asw / 100, unit: 'см²', formula: `${nsw}Ø${fmtNumber(dsw, 0)}`, digits: 3 },
          { label: 'qsw — интенсивность хомутов', value: result.qsw * N_MM_PER_KGS_CM, unit: 'кгс/см', formula: 'Rsw·Asw / sw', digits: 1 },
          { label: 'Mb', value: result.mb / 1e6, unit: 'кН·м', formula: '1,5·Rbt·b·h0²', digits: 2 },
          { label: 'c — длина проекции', value: result.c, unit: 'мм', formula: 'по п. 8.1.33', digits: 0 },
          { label: 'c0 — расчётная длина', value: result.c0, unit: 'мм', formula: 'min(c; 2h0)', digits: 0 },
          { label: 'Qmax', value: qTon, unit: 'тс', digits: 2 },
        ],
      },
      {
        title: 'Наклонное сечение на действие момента',
        rows: [
          { label: 'Ms — момент от продольной арматуры', value: nmmToTm(moments.ms), unit: 'тс·м', formula: 'Ns·zs', digits: 2 },
          { label: 'Msw — момент от хомутов', value: nmmToTm(moments.msw), unit: 'тс·м', formula: '0,5·qsw·c²', digits: 2 },
          { label: 'M — момент в сечении при c = 2h0', value: nmmToTm(moments.mSection), unit: 'тс·м', formula: 'Qmax·c − q1·c²/2', digits: 2 },
          { label: 'As — площадь продольной арматуры', value: asLong / 100, unit: 'см²', formula: `${ns}Ø${fmtNumber(ds, 0)}`, digits: 3 },
          { label: 'Ns — усилие в продольной арматуре', value: nToTon(nsForce), unit: 'тс', formula: 'Rs·As', digits: 2 },
          { label: 'zs — плечо внутренней пары', value: zs, unit: 'мм', formula: 'h0 − Ns/(2·Rb·b)', digits: 1 },
          { label: 'c — длина проекции (2h0)', value: moments.c, unit: 'мм', formula: '2·h0', digits: 0 },
        ],
      },
      {
        title: 'Шаг хомутов',
        rows: [
          { label: 'Шаг sw', value: sw, unit: 'мм', digits: 0 },
          { label: 'sw,max', value: result.swMax, unit: 'мм', formula: 'Rbt·b·h0² / Q', digits: 0 },
          { label: 'Ограничение h0/2', value: h0 / 2, unit: 'мм', digits: 1 },
        ],
      },
    ];

    return {
      ok: true,
      warnings,
      figures: [
        {
          title: 'Схема: действующие силы и параметры расчёта',
          placement: 'top',
          svg: renderShearDiagram({
            b,
            h,
            a,
            h0,
            sw,
            dsw,
            nsw,
            aswCm2: asw / 100,
            ds,
            ns,
            aslCm2: asLong / 100,
            q1Tm,
            qTon,
            cMm: moments.c,
          }),
        },
      ],
      notes: [
        'Полоса между наклонными сечениями: Q ≤ 0,3·Rb·b·h0 (СП 63.13330.2018, п. 8.1.32).',
        'Наклонное сечение: Q ≤ Qb + Qsw, Qb = Mb/c, Mb = 1,5·Rbt·b·h0², Qsw = 0,75·qsw·c0, qsw = Rsw·Asw/sw (п. 8.1.33).',
        'При равномерной нагрузке c = √(Mb/q1); при qsw/(Rbt·b) > 2 — c = √(Mb/(0,75·qsw + q1)); c0 = min(c; 2h0); Q = Qmax − q1·c (пособие к СП 63, п. 3.2.19).',
        'Qb принимается в пределах от 0,5·Rbt·b·h0 до 2,5·Rbt·b·h0; хомуты учитываются, если qsw ≥ 0,25·Rbt·b. При 0 срезов хомутов нет: qsw = 0, Qsw = 0, Msw = 0.',
        'Наклонное сечение на действие момента: M ≤ Ms + Msw, Ms = Rs·As·zs, zs = h0 − Ns/(2·Rb·b), Msw = 0,5·qsw·c², c = 2h0, M — момент в нормальном сечении на расстоянии c от опоры (СП 63.13330.2018, п. 8.1.35, допускаемый вариант).',
        'Уменьшение Ns из-за отсутствия анкеров (п. 8.1.35, пособие 3.2.32) и приварка поперечных стержней в этой проверке не учитываются: принято полное Rs·As.',
        'Единицы: силы — тс, распределённая нагрузка — тс/м, момент Mb — кН·м, интенсивность хомутов qsw — кгс/см; 1 тс = 9,80665 кН, 1 Н/мм = 1,01972 кгс/см.',
        'Рабочая высота h0 = h − a, где a — расстояние от нижней грани до центра тяжести растянутой арматуры.',
      ],
      groups,
    };
  },
};
