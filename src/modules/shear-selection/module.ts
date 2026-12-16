/**
 * Подбор поперечной арматуры (хомутов) по СП 63.13330.2018 и пособию к СП 63,
 * п. 3.2.19–3.2.22.
 *
 * По требуемой интенсивности хомутов qsw (формулы 3.52–3.55 пособия) подбираются:
 *  - шаг хомутов у опоры sw1 (не более sw,max = Rbt·b·h0²/Qmax, h0/2 и 300 мм);
 *  - диаметр хомутов dsw при заданном числе срезов nsw по сортаменту;
 *  - фактическая площадь Asw и интенсивность qsw1 = Rsw·Asw/sw1;
 *  - шаг в пролёте sw2 (не более 0,75·h0 и 500 мм) и длина участка l1 с шагом у опоры
 *    по п. 3.2.21 (формула 3.59).
 *
 * Тестовый пример — № 14 пособия к СП 63: b = 200 мм, h = 400 мм, a = 30 мм
 * (h0 = 370 мм), В15 (Rbt = 0,75 МПа), хомуты А240 (Rsw = 170 МПа), 2 среза,
 * q = 50 кН/м, qv = 36 кН/м (q1 = 32 кН/м), Qmax = 137,5 кН.
 * Пособие: qsw = 161,9 Н/мм; sw,max = 149,3 мм; sw1 = 150 мм; Asw,тр = 142,9 мм²;
 * 2Ø10 (Asw = 157 мм²); qsw1 = 177,9 Н/мм; sw2 = 250 мм; qsw2 = 106,7 Н/мм; l1 = 839 мм.
 */

import { fmtNumber } from '../../core/format';
import type { CalcModule, CalcResult, ParamValues, ResultGroup } from '../../core/types';
import {
  CONCRETE,
  N_MM_PER_KGS_CM,
  N_PER_TON,
  RSW,
  STIRRUP_DIAMETERS,
  barsAreaMm2,
  computeShear,
} from '../shear/module';
import { renderShearDiagram } from '../shear/svg';

/** 1 тс/м = 9,80665 Н/мм. */
const N_PER_MM_PER_TON_PER_M = 9.80665;

/** Стандартные шаги хомутов, мм. */
const STANDARD_STEPS = [50, 75, 100, 125, 150, 175, 200, 250, 300, 400, 500, 600];

/** Варианты числа срезов хомутов. */
const SECTIONS_OPTIONS = [1, 2, 3, 4, 5, 6].map((n) => ({ value: String(n), label: String(n) }));

/** Читает числовой параметр. */
function toNumber(values: ParamValues, id: string): number {
  const raw = values[id];
  return typeof raw === 'number' ? raw : Number(String(raw).replace(',', '.'));
}

/** Ошибка расчёта в формате результата. */
function failure(message: string): CalcResult {
  return { ok: false, groups: [], warnings: [message], notes: [] };
}

/** Н → тс. */
function nToTon(value: number): number {
  return value / N_PER_TON;
}

/**
 * Подбирает стандартный шаг хомутов не более limit; допускается округление
 * вверх до ближайшего стандартного шага, если превышение не более 1 %.
 * @param limit предельный шаг, мм
 */
export function pickStirrupStep(limit: number): number | null {
  if (!(limit > 0)) return null;
  let below: number | null = null;
  let above: number | null = null;
  for (const step of STANDARD_STEPS) {
    if (step <= limit + 1e-9) below = step;
    else if (above === null) above = step;
  }
  if (above !== null && above <= limit * 1.01) {
    const nearestDown = below ?? 0;
    if (limit - nearestDown > above - limit) return above;
  }
  return below;
}

/** Результат подбора хомутов. */
export interface StirrupSelection {
  /** Требуемая интенсивность хомутов qsw, Н/мм. */
  readonly qswReq: number;
  /** Номер использованной формулы пособия для qsw. */
  readonly qswFormula: string;
  /** Mb = 1,5·Rbt·b·h0², Н·мм. */
  readonly mb: number;
  /** Qb1 = 2·√(Mb·q1), Н. */
  readonly qb1: number;
  /** sw,max = Rbt·b·h0²/Qmax, мм. */
  readonly swMax: number;
  /** Принятый шаг у опоры sw1, мм. */
  readonly sw1: number;
  /** Требуемая площадь хомутов Asw,тр = qsw·sw1/Rsw, мм². */
  readonly aswReq: number;
  /** Подобранный диаметр хомутов, мм. */
  readonly dsw: number;
  /** Фактическая площадь хомутов Asw = nsw·A₁, мм². */
  readonly aswActual: number;
  /** Фактическая интенсивность хомутов у опоры qsw1, Н/мм. */
  readonly qsw1: number;
  /** Шаг хомутов в пролёте sw2, мм. */
  readonly sw2: number;
  /** Интенсивность хомутов в пролёте qsw2, Н/мм. */
  readonly qsw2: number;
  /** Длина участка с шагом у опоры l1, мм. */
  readonly l1: number;
  /** Проверка по модели наклонного сечения. */
  readonly shearOk: boolean;
  /** Прочность по полосе между наклонными сечениями. */
  readonly strutOk: boolean;
  /** Доля использования Q/(Qb+Qsw). */
  readonly utilization: number;
  /** Длина проекции невыгоднейшего наклонного сечения c, мм. */
  readonly c: number;
}

/** Параметры подбора в единицах формул (Н, мм). */
export interface StirrupSelectionInput {
  readonly b: number;
  readonly h0: number;
  readonly rb: number;
  readonly rbt: number;
  readonly rsw: number;
  readonly nsw: number;
  readonly q1: number;
  readonly q: number;
}

/**
 * Подбирает хомуты по заданной поперечной силе и равномерной нагрузке.
 * @param input параметры в Н и мм
 */
export function selectStirrups(input: StirrupSelectionInput): StirrupSelection | null {
  const { b, h0, rb, rbt, rsw, nsw, q1, q } = input;
  const qStrut = 0.3 * rb * b * h0;
  if (q > qStrut) return null;
  if (!(q > 0)) return null;

  const mb = 1.5 * rbt * b * h0 * h0;
  const qb1 = q1 > 0 ? 2 * Math.sqrt(mb * q1) : 0;
  let qswReq = 0;
  let qswFormula = '3.52';
  if (qb1 >= (2 * mb) / h0 - q) {
    qswReq = (q * q - qb1 * qb1) / (3 * mb);
    qswFormula = '3.52';
  } else if (qb1 < rbt * b * h0) {
    qswReq = (q - 0.5 * rbt * b * h0 - 3 * h0 * q1) / (1.5 * h0);
    qswFormula = '3.54';
  } else {
    qswReq = (q - qb1) / (1.5 * h0);
    qswFormula = '3.53';
  }
  qswReq = Math.max(0, qswReq);

  const qswMin = 0.25 * rbt * b;
  if (qswReq < qswMin) {
    const base = (q / h0 + 8 * q1) / 1.5;
    const disc = Math.max(0, base * base - (q / (1.5 * h0)) ** 2);
    const formula55 = base - Math.sqrt(disc);
    const lower = (q / h0 - 3 * q1) / 3.5;
    qswReq = Math.max(formula55, lower, 0);
    qswFormula = '3.55';
  }

  const swMax = (rbt * b * h0 * h0) / q;
  const swLimit = Math.min(swMax, h0 / 2, 300);
  const sw1 = pickStirrupStep(swLimit);
  if (sw1 === null) return null;

  const aswReq = (qswReq * sw1) / rsw;
  let selected: { d: number; area: number } | null = null;
  for (const d of STIRRUP_DIAMETERS) {
    const area = barsAreaMm2(d, nsw);
    if (Number.isFinite(area) && area + 1e-6 >= aswReq) {
      selected = { d, area };
      break;
    }
  }
  if (!selected) return null;

  const aswActual = selected.area;
  const qsw1 = (rsw * aswActual) / sw1;

  // Шаг в пролёте: не более 0,75·h0 и 500 мм, а также чтобы qsw2 ≥ 0,25·Rbt·b
  const spanLimit = Math.min(0.75 * h0, 500, (rsw * aswActual) / qswMin);
  const sw2 = pickStirrupStep(spanLimit);
  if (sw2 === null) return null;
  const qsw2 = (rsw * aswActual) / sw2;
  let l1 = 0;
  if (q1 > 0) {
    const delta = 0.75 * (qsw1 - qsw2);
    if (delta > q1) {
      const qbMin = 0.5 * rbt * b * h0;
      l1 = Math.max(0, (q - (qbMin + 1.5 * qsw2 * h0)) / q1 - 2 * h0);
    }
  }

  const check = computeShear({
    b,
    h0,
    rb,
    rbt,
    rsw,
    asw: aswActual,
    sw: sw1,
    q1,
    q,
  });

  return {
    qswReq,
    qswFormula,
    mb,
    qb1,
    swMax,
    sw1,
    aswReq,
    dsw: selected.d,
    aswActual,
    qsw1,
    sw2,
    qsw2,
    l1,
    shearOk: check.shearOk,
    strutOk: check.strutOk,
    utilization: (check.qb + check.qswForce) > 0 ? check.qSection / (check.qb + check.qswForce) : 1,
    c: check.c,
  };
}

/** Описание модуля подбора. */
export const shearSelection: CalcModule = {
  id: 'shear-selection',
  sectionId: 'rc',
  title: 'Прочность наклонного сечения (подбор)',
  subtitle: 'Подбор хомутов: шаг у опоры и в пролёте, диаметр, площадь и проверка по СП 63',
  standard: 'СП 63.13330.2018, п. 8.1.31–8.1.34; Пособие к СП 63, п. 3.2.18–3.2.22',
  description:
    'Подбор поперечной арматуры по поперечной силе Qmax и равномерной нагрузке q1: ' +
    'требуемая интенсивность хомутов по формулам 3.52–3.55 пособия, шаг у опоры с учётом ' +
    'sw,max = Rbt·b·h0²/Q, h0/2 и 300 мм, диаметр и число срезов по сортаменту, шаг в пролёте ' +
    'и длина участка с усиленным шагом по п. 3.2.21. Тестовый пример — № 14 пособия к СП 63.',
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
      id: 'nsw',
      label: 'Количество срезов хомутов в сечении',
      kind: 'select',
      default: '2',
      options: SECTIONS_OPTIONS,
    },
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
   * Выполняет подбор хомутов.
   * @param values значения параметров
   */
  compute(values: ParamValues): CalcResult {
    const b = toNumber(values, 'b');
    const h = toNumber(values, 'h');
    const a = toNumber(values, 'a');
    const h0 = h - a;
    const nsw = toNumber(values, 'nsw');
    const q1Tm = toNumber(values, 'q1');
    const qTon = toNumber(values, 'q');
    const concrete = CONCRETE[String(values.concrete ?? '')];
    const rsw = RSW[String(values.rsw ?? '')];

    if (!concrete) return failure('Неизвестный класс бетона.');
    if (rsw === undefined) return failure('Неизвестный класс поперечной арматуры.');
    if (!Number.isFinite(b) || b <= 0) return failure('Ширина сечения b должна быть положительной.');
    if (!Number.isFinite(h) || h <= 0) return failure('Высота сечения h должна быть положительной.');
    if (!Number.isFinite(a) || a <= 0 || a >= h) {
      return failure('Расстояние a до центра нижней арматуры должно быть больше 0 и меньше h.');
    }
    if (!Number.isInteger(nsw) || nsw < 1 || nsw > 6) {
      return failure('Количество срезов хомутов — от 1 до 6.');
    }
    if (!Number.isFinite(q1Tm) || q1Tm < 0) return failure('Нагрузка q1 не может быть отрицательной.');
    if (!Number.isFinite(qTon) || qTon <= 0) return failure('Поперечная сила Q должна быть положительной.');

    const q1 = q1Tm * N_PER_MM_PER_TON_PER_M;
    const q = qTon * N_PER_TON;
    const qStrut = 0.3 * concrete.rb * b * h0;
    if (q > qStrut) {
      return failure(
        `Прочность по полосе между наклонными сечениями не обеспечена: Qmax = ${fmtNumber(qTon, 2)} тс > 0,3·Rb·b·h0 = ${fmtNumber(nToTon(qStrut), 2)} тс — увеличьте сечение или класс бетона.`,
      );
    }

    const sel = selectStirrups({
      b,
      h0,
      rb: concrete.rb,
      rbt: concrete.rbt,
      rsw,
      nsw,
      q1,
      q,
    });
    if (!sel) {
      return failure('Не удалось подобрать хомуты при заданных параметрах: проверьте ширину, высоту, Qmax и нагрузку q1.');
    }

    const warnings: string[] = [];
    if (sel.qswFormula === '3.55') {
      warnings.push(
        'Требуемая интенсивность qsw меньше 0,25·Rbt·b: по п. 3.2.20 (формула 3.55) интенсивность скорректирована с учётом работы бетона.',
      );
    }
    if (sel.sw1 > sel.swMax) {
      warnings.push(
        `Шаг у опоры sw1 = ${fmtNumber(sel.sw1, 0)} мм принят по стандартному ряду (sw,max = ${fmtNumber(sel.swMax, 1)} мм): округление менее 1 %.`,
      );
    }
    if (!sel.shearOk) {
      warnings.push('При принятых хомутах прочность по наклонному сечению не обеспечена — увеличьте число срезов или уменьшите шаг.');
    }
    if (sel.qsw2 < 0.25 * concrete.rbt * b) {
      warnings.push(
        `В пролёте интенсивность qsw2 = ${fmtNumber(sel.qsw2, 1)} Н/мм меньше 0,25·Rbt·b = ${fmtNumber(0.25 * concrete.rbt * b, 1)} Н/мм: хомуты в пролёте в расчёте не учитываются.`,
      );
    }

    const swMaxLimit = Math.min(sel.swMax, h0 / 2, 300);
    const spanLimit = Math.min(0.75 * h0, 500);
    const groups: ResultGroup[] = [
      {
        title: 'Результат подбора',
        rows: [
          {
            label: 'Диаметр хомутов у опоры',
            value: sel.dsw,
            unit: 'мм',
            formula: `${nsw} срез(а), Ø по ГОСТ 34028-2016`,
            emphasis: true,
            digits: 0,
          },
          {
            label: 'Шаг хомутов у опоры sw1',
            value: sel.sw1,
            unit: 'мм',
            formula: 'стандартный шаг ≤ min(sw,max; h0/2; 300)',
            emphasis: true,
            digits: 0,
          },
          {
            label: 'Площадь хомутов Asw',
            value: sel.aswActual / 100,
            unit: 'см²',
            formula: `${nsw}·A₁`,
            digits: 3,
          },
          {
            label: 'Требуемая площадь хомутов Asw,тр',
            value: sel.aswReq / 100,
            unit: 'см²',
            formula: 'qsw·sw1 / Rsw',
            digits: 3,
          },
          {
            label: 'Интенсивность хомутов у опоры qsw1',
            value: sel.qsw1,
            unit: 'Н/мм',
            formula: 'Rsw·Asw / sw1',
            digits: 1,
          },
          {
            label: 'Интенсивность хомутов у опоры (кгс/см)',
            value: sel.qsw1 * N_MM_PER_KGS_CM,
            unit: 'кгс/см',
            formula: 'qsw1 · 1,01972',
            digits: 1,
          },
          {
            label: 'Шаг хомутов в пролёте sw2',
            value: sel.sw2,
            unit: 'мм',
            formula: '≤ min(0,75·h0; 500; Asw·Rsw/(0,25·Rbt·b))',
            digits: 0,
          },
          {
            label: 'Интенсивность хомутов в пролёте qsw2',
            value: sel.qsw2,
            unit: 'Н/мм',
            formula: 'Rsw·Asw / sw2',
            digits: 1,
          },
          {
            label: 'Длина участка с шагом у опоры l1',
            value: sel.l1,
            unit: 'мм',
            formula: '3.59 пособия (если Δqsw > q1)',
            digits: 0,
          },
        ],
      },
      {
        title: 'Требуемая интенсивность хомутов',
        rows: [
          {
            label: 'Требуемая интенсивность хомутов qsw',
            value: sel.qswReq,
            unit: 'Н/мм',
            formula: `пособие, формула (${sel.qswFormula})`,
            digits: 1,
          },
          {
            label: 'Требуемая интенсивность хомутов (кгс/см)',
            value: sel.qswReq * N_MM_PER_KGS_CM,
            unit: 'кгс/см',
            formula: 'qsw · 1,01972',
            digits: 1,
          },
          {
            label: 'Mb = 1,5·Rbt·b·h0²',
            value: sel.mb / 1e6,
            unit: 'кН·м',
            formula: '3.46 пособия',
            digits: 2,
          },
          {
            label: 'q1',
            value: q1,
            unit: 'Н/мм',
            formula: 'q − 0,5·qv',
            digits: 1,
          },
          {
            label: 'Qb1 = 2·√(Mb·q1)',
            value: sel.qb1 / 1000,
            unit: 'кН',
            formula: '3.2.19 пособия',
            digits: 2,
          },
          {
            label: '2Mb/h0 − Qmax',
            value: ((2 * sel.mb) / h0 - q) / 1000,
            unit: 'кН',
            formula: 'условие выбора формулы 3.52/3.53',
            digits: 2,
          },
          {
            label: 'Условие qsw ≥ 0,25·Rbt·b',
            value: sel.qswReq >= 0.25 * concrete.rbt * b ? 'выполняется' : 'не выполняется (3.55)',
            formula: `0,25·Rbt·b = ${fmtNumber(0.25 * concrete.rbt * b, 1)} Н/мм`,
          },
        ],
      },
      {
        title: 'Конструктивные требования и проверка',
        rows: [
          {
            label: 'Максимальный шаг sw,max = Rbt·b·h0²/Qmax',
            value: sel.swMax,
            unit: 'мм',
            formula: '3.2.22 пособия',
            digits: 1,
          },
          {
            label: 'Предельный шаг у опоры',
            value: swMaxLimit,
            unit: 'мм',
            formula: 'min(sw,max; h0/2; 300)',
            digits: 1,
          },
          {
            label: 'Предельный шаг в пролёте',
            value: spanLimit,
            unit: 'мм',
            formula: 'min(0,75·h0; 500)',
            digits: 1,
          },
          {
            label: 'Прочность по наклонному сечению',
            value: sel.shearOk ? 'обеспечена' : 'не обеспечена',
            formula: 'Q ≤ Qb + Qsw (п. 8.1.33)',
          },
          {
            label: 'Полоса между наклонными сечениями',
            value: sel.strutOk ? 'обеспечена' : 'не обеспечена',
            formula: 'Q ≤ 0,3·Rb·b·h0 (п. 8.1.32)',
          },
          {
            label: 'Использование Q/(Qb + Qsw)',
            value: sel.utilization,
            formula: 'запас по наклонному сечению',
            digits: 3,
          },
        ],
      },
    ];

    return {
      ok: true,
      warnings,
      figures: [
        {
          title: 'Схема: действующие силы и подобранные хомуты',
          placement: 'top',
          svg: renderShearDiagram({
            b,
            h,
            a,
            h0,
            sw: sel.sw1,
            dsw: sel.dsw,
            nsw,
            aswCm2: sel.aswActual / 100,
            q1Tm,
            qTon,
            cMm: sel.c,
          }),
        },
      ],
      notes: [
        'Требуемая интенсивность хомутов при равномерной нагрузке — по п. 3.2.20 б) пособия: Qb1 = 2·√(Mb·q1), Mb = 1,5·Rbt·b·h0²; формулы (3.52)–(3.54), при qsw < 0,25·Rbt·b — формула (3.55).',
        'Шаг хомутов у опоры принимается не более sw,max = Rbt·b·h0²/Qmax (п. 3.2.22), h0/2 и 300 мм; шаг в пролёте — не более 0,75·h0 и 500 мм; по стандартному ряду шагов.',
        'Диаметр хомутов подбирается из сортамента ГОСТ 34028-2016 при заданном числе срезов nsw: Asw = nsw·A₁ ≥ qsw·sw1/Rsw.',
        'Длина участка l1 с шагом у опоры sw1 — по п. 3.2.21 пособия (формула 3.59), если Δqsw = 0,75·(qsw1 − qsw2) > q1.',
        'Проверка принятых хомутов выполняется по модели наклонного сечения СП 63.13330.2018 (п. 8.1.31–8.1.34): полоса Q ≤ 0,3·Rb·b·h0 и Q ≤ Qb + Qsw.',
        'Единицы: силы — тс, распределённая нагрузка — тс/м, интенсивность хомутов — Н/мм (1 Н/мм = 1,01972 кгс/см); 1 тс = 9,80665 кН.',
        'Сверка с примером 14 пособия: qsw = 161,9 Н/мм; sw,max = 149,3 мм; sw1 = 150 мм; Asw,тр = 142,9 мм²; принято 2Ø10 (Asw = 157 мм²), qsw1 = 177,9 Н/мм; sw2 = 250 мм; qsw2 = 106,7 Н/мм; l1 = 839 мм.',
      ],
      groups,
    };
  },
};
