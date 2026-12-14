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

/** Перевод: 1 тс = 9,80665 кН = 9806,65 Н. */
export const N_PER_TON = 9806.65;

/** 1 тс/м = 9,80665 Н/мм. */
const N_PER_MM_PER_TON_PER_M = 9.80665;

/** Бетон: Rb и Rbt, МПа — табл. 6.8 СП 63.13330. */
const CONCRETE: Readonly<Record<string, { readonly rb: number; readonly rbt: number }>> = {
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

/** Поперечная арматура: Rsw, МПа — табл. 6.14 СП 63.13330. */
const RSW: Readonly<Record<string, number>> = {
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

/** Варианты количества срезов хомутов в сечении. */
const SECTIONS_OPTIONS = [1, 2, 3, 4, 5, 6].map((n) => ({ value: String(n), label: String(n) }));

/** Читает числовой параметр. */
function toNumber(values: ParamValues, id: string): number {
  const raw = values[id];
  return typeof raw === 'number' ? raw : Number(String(raw).replace(',', '.'));
}

/** Н → тс. */
function nToTon(value: number): number {
  return value / N_PER_TON;
}

/** тс → Н. */
function tonToN(value: number): number {
  return value * N_PER_TON;
}

/** Ошибка расчёта в формате результата. */
function failure(message: string): CalcResult {
  return { ok: false, groups: [], warnings: [message], notes: [] };
}

/** Описание модуля расчёта. */
export const shear: CalcModule = {
  id: 'shear',
  sectionId: 'rc',
  title: 'Прочность наклонного сечения (поперечная сила)',
  subtitle: 'Модель наклонных сечений: полоса между трещинами и наклонное сечение с хомутами',
  standard: 'СП 63.13330.2018, п. 8.1.31–8.1.34',
  description:
    'Проверка прочности изгибаемого элемента при действии поперечной силы: бетонная полоса ' +
    'Q ≤ 0,3·Rb·b·h0 и наклонное сечение Q ≤ Qb + Qsw с равномерной нагрузкой q1. ' +
    'Тестовые примеры — №12 и №13 пособия к СП 63.13330.',
  tolerancePercent: 1,

  params: [
    { id: 'b', label: 'Ширина сечения b', unit: 'мм', kind: 'number', default: 85, min: 20, max: 2000, step: 5 },
    { id: 'h0', label: 'Рабочая высота h0', unit: 'мм', kind: 'number', default: 315, min: 50, max: 3000, step: 5 },
    {
      id: 'concrete',
      label: 'Класс бетона',
      kind: 'select',
      default: 'B15',
      options: Object.keys(CONCRETE).map((value) => ({ value, label: value })),
    },
    {
      id: 'rsw',
      label: 'Класс поперечной арматуры',
      kind: 'select',
      default: 'A400',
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
    },
    {
      id: 'asw',
      label: 'Площадь хомутов Asw в сечении',
      unit: 'мм²',
      kind: 'number',
      default: 100.6,
      min: 0,
      max: 100000,
      step: 0.1,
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
  ],

  /**
   * Считает производное поле площади хомутов: число срезов × площадь стержня.
   * @param values значения из формы
   */
  normalize(values: ParamValues): ParamValues {
    const next: ParamValues = { ...values };
    const dsw = toNumber(next, 'dsw');
    const nsw = toNumber(next, 'nsw');
    const areaCm2 = barAreaCm2(dsw);
    const asw = areaCm2 === undefined || !Number.isFinite(nsw) || nsw <= 0 ? 0 : Math.round(nsw * areaCm2 * 1000) / 10;
    next.asw = asw;
    return next;
  },

  /**
   * Выполняет проверку прочности наклонного сечения.
   * @param values значения параметров
   */
  compute(values: ParamValues): CalcResult {
    const b = toNumber(values, 'b');
    const h0 = toNumber(values, 'h0');
    const dsw = toNumber(values, 'dsw');
    const nsw = toNumber(values, 'nsw');
    const sw = toNumber(values, 'sw');
    const q1Tm = toNumber(values, 'q1');
    const qTon = toNumber(values, 'q');
    const concrete = CONCRETE[String(values.concrete ?? '')];
    const rsw = RSW[String(values.rsw ?? '')];

    if (!concrete) return failure('Неизвестный класс бетона.');
    if (rsw === undefined) return failure('Неизвестный класс поперечной арматуры.');
    if (!Number.isFinite(b) || b <= 0 || !Number.isFinite(h0) || h0 <= 0) {
      return failure('Размеры сечения b и h0 должны быть положительными.');
    }
    const areaCm2 = barAreaCm2(dsw);
    if (areaCm2 === undefined) return failure('Диаметр хомутов не из сортамента (ГОСТ 34028-2016).');
    if (!Number.isInteger(nsw) || nsw < 1 || nsw > 6) return failure('Количество срезов хомутов — от 1 до 6.');
    const asw = nsw * areaCm2 * 100; // мм²
    if (!Number.isFinite(sw) || sw <= 0) return failure('Шаг хомутов sw должен быть положительным.');
    if (!Number.isFinite(q1Tm) || q1Tm < 0) return failure('Нагрузка q1 не может быть отрицательной.');
    if (!Number.isFinite(qTon) || qTon < 0) return failure('Поперечная сила Q не может быть отрицательной.');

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

    const warnings: string[] = [];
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
        `Интенсивность хомутов qsw = ${fmtNumber(result.qsw, 1)} Н/мм меньше 0,25·Rbt·b = ${fmtNumber(0.25 * concrete.rbt * b, 1)} Н/мм: по СП 63 хомуты в расчёте не учитываются (Qsw = 0).`,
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
        ],
      },
      {
        title: 'Проверка',
        rows: [
          { label: 'Прочность по наклонному сечению', value: shearText, formula: 'Q ≤ Qb + Qsw' },
          { label: 'Полоса между наклонными сечениями', value: strutText, formula: 'Q ≤ 0,3·Rb·b·h0' },
        ],
      },
      {
        title: 'Составляющие',
        rows: [
          { label: 'Qb — поперечная сила от бетона', value: nToTon(result.qb), unit: 'тс', formula: 'Mb / c', digits: 2 },
          { label: 'Qsw — поперечная сила от хомутов', value: nToTon(result.qswForce), unit: 'тс', formula: '0,75·qsw·c0', digits: 2 },
          { label: 'Asw — площадь хомутов', value: asw, unit: 'мм²', formula: `${nsw}Ø${fmtNumber(dsw, 0)}`, digits: 1 },
          { label: 'qsw — интенсивность хомутов', value: result.qsw, unit: 'Н/мм', formula: 'Rsw·Asw / sw', digits: 1 },
          { label: 'Mb', value: result.mb / 1e6, unit: 'кН·м', formula: '1,5·Rbt·b·h0²', digits: 2 },
          { label: 'c — длина проекции', value: result.c, unit: 'мм', formula: 'по п. 8.1.33', digits: 0 },
          { label: 'c0 — расчётная длина', value: result.c0, unit: 'мм', formula: 'min(c; 2h0)', digits: 0 },
          { label: 'Qmax', value: qTon, unit: 'тс', digits: 2 },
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
      notes: [
        'Полоса между наклонными сечениями: Q ≤ 0,3·Rb·b·h0 (СП 63.13330.2018, п. 8.1.32).',
        'Наклонное сечение: Q ≤ Qb + Qsw, Qb = Mb/c, Mb = 1,5·Rbt·b·h0², Qsw = 0,75·qsw·c0, qsw = Rsw·Asw/sw (п. 8.1.33).',
        'При равномерной нагрузке c = √(Mb/q1); при qsw/(Rbt·b) > 2 — c = √(Mb/(0,75·qsw + q1)); c0 = min(c; 2h0); Q = Qmax − q1·c (пособие к СП 63, п. 3.2.19).',
        'Qb принимается в пределах от 0,5·Rbt·b·h0 до 2,5·Rbt·b·h0; хомуты учитываются, если qsw ≥ 0,25·Rbt·b.',
        'Единицы: силы — тс, распределённая нагрузка — тс/м, момент Mb — кН·м; 1 тс = 9,80665 кН.',
      ],
      groups,
    };
  },
};
