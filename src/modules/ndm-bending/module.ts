/**
 * Прочность прямоугольного сечения железобетонного элемента по нелинейной
 * деформационной модели (НДМ) — чистый изгиб (N = 0).
 *
 * Источники:
 *  - СП 63.13330.2018, п. 8.1.20–8.1.30 (расчёт по деформационной модели);
 *  - Трекин Н.Н., Алексейцев А.В., Бобров В.В., Домарова Е.В. «Расчёт железобетонных
 *    изгибаемых конструкций на основе нелинейной деформационной модели», МГСУ, 2023.
 *
 * Диаграммы:
 *  - бетон на сжатие трёхлинейная: σb1 = 0,6Rb при εb1 = σb1/Eb; σb0 = Rb при εb0 = 0,002;
 *    площадка σb = Rb до εb2 = 0,0035;
 *  - бетон на растяжение в расчёте прочности не учитывается (σ = 0);
 *  - арматура двухлинейная: σs = Es·εs до εs0 = Rs/Es, далее ±Rs (Rsc), предельная
 *    деформация εs2 = 0,025.
 *
 * Гипотеза плоских сечений: деформации линейны по высоте,
 * ε(z) = εtop − κ·z, z от сжатой грани, сжатие положительно.
 * Равновесие N = 0 при заданной кривизне определяет εtop; предельное состояние —
 * когда εtop = εb2 или деформация растянутой арматуры достигает εs2.
 */

import { fmtNumber } from '../../core/format';
import { renderNdmDiagram } from './svg';
import { BAR_SIZES, barsAreaCm2 } from '../../core/rebar-sortament';
import type { CalcModule, CalcResult, ParamValues, ResultGroup } from '../../core/types';

/** Предельная деформация сжатого бетона εb2 (кратковременное нагружение). */
export const EB2 = 0.0035;

/** Деформация, при которой бетон достигает Rb (точка 2 диаграммы). */
const EB0 = 0.002;

/** Доля Rb на первой точке диаграммы: σb1 = 0,6Rb. */
const SB1_RATIO = 0.6;

/** Деформация начала площадки двухлинейной диаграммы εb1,red (кратковременное нагружение). */
const EB1_RED = 0.0015;

/** Предельная деформация арматуры εs2. */
export const ES2 = 0.025;

/** Вид диаграммы сжатия бетона. */
export type ConcreteDiagram = 'three' | 'two';

/** Перевод единиц: 1 тс = 9,80665 кН (стандартное ускорение свободного падения). */
export const KN_PER_TON = 9.80665;

/** Переводит момент из кН·м (единицы формул) в тс·м (единицы ввода и вывода). */
function knmToTm(value: number): number {
  return value / KN_PER_TON;
}

/** Число слоёв разбиения бетона по высоте. */
const LAYERS = 200;

/** Бетон: Rb (МПа), Eb (МПа) — табл. 6.8, 6.10 СП 63.13330. */
export const CONCRETE: Readonly<Record<string, { readonly rb: number; readonly eb: number }>> = {
  B15: { rb: 8.5, eb: 24000 },
  B20: { rb: 11.5, eb: 27500 },
  B25: { rb: 14.5, eb: 30000 },
  B30: { rb: 17.0, eb: 32500 },
  B35: { rb: 19.5, eb: 34500 },
  B40: { rb: 22.0, eb: 36000 },
  B45: { rb: 25.0, eb: 37500 },
  B50: { rb: 27.5, eb: 39000 },
  B55: { rb: 30.0, eb: 39500 },
  B60: { rb: 33.0, eb: 40000 },
};

/** Арматура: Rs = Rsc (МПа), Es = 2·10⁵ МПа — табл. 6.14 СП 63.13330. */
export const REBAR: Readonly<Record<string, { readonly rs: number; readonly es: number }>> = {
  A240: { rs: 215, es: 200000 },
  A400: { rs: 350, es: 200000 },
  A500: { rs: 435, es: 200000 },
  A600: { rs: 520, es: 200000 },
};

/** Диаметры стержней по сортаменту ГОСТ 34028-2016, мм. */
export const DIAMETERS = BAR_SIZES.map((size) => size.d);

/** Варианты для списка количества стержней. */
const countable = (from: number, to: number): { value: string; label: string }[] => {
  const options: { value: string; label: string }[] = [];
  for (let n = from; n <= to; n += 1) options.push({ value: String(n), label: String(n) });
  return options;
};

/**
 * Площадь одного стержня по номинальному диаметру по ГОСТ 34028-2016, мм².
 * @param d диаметр, мм
 * @returns площадь, мм², или NaN, если диаметра нет в сортаменте
 */
export function barArea(d: number): number {
  const cm2 = barsAreaCm2(d, 1);
  return cm2 * 100;
}

/**
 * Площадь n стержней диаметра d по ГОСТ 34028-2016, мм².
 * @param d диаметр, мм
 * @param n количество, шт
 */
export function barsArea(d: number, n: number): number {
  return barsAreaCm2(d, n) * 100;
}

/** Геометрия и материалы сечения для НДМ. */
export interface NdmSection {
  /** Ширина сечения b, мм. */
  readonly b: number;
  /** Высота сечения h, мм. */
  readonly h: number;
  /** Расстояние от растянутой грани до центра растянутой арматуры a, мм. */
  readonly a: number;
  /** Расстояние от сжатой грани до центра сжатой арматуры a', мм. */
  readonly aTop: number;
  /** Площадь растянутой арматуры As, мм². */
  readonly as: number;
  /** Площадь сжатой арматуры A's, мм². */
  readonly asTop: number;
  /** Rb, МПа. */
  readonly rb: number;
  /** Eb, МПа. */
  readonly eb: number;
  /** Rs = Rsc, МПа. */
  readonly rs: number;
  /** Es, МПа. */
  readonly es: number;
  /** Диаграмма сжатия бетона: трёхлинейная или двухлинейная. */
  readonly diagram?: ConcreteDiagram;
}

/** Состояние сечения: деформации и момент. */
export interface NdmState {
  /** Кривизна 1/r, 1/мм. */
  readonly curvature: number;
  /** Деформация на сжатой грани εtop (сжатие положительно). */
  readonly epsTop: number;
  /** Деформация растянутой арматуры (растяжение положительно). */
  readonly epsSteel: number;
  /** Изгибающий момент, кН·м. */
  readonly moment: number;
  /** Высота сжатой зоны x, мм. */
  readonly x: number;
  /** Что ограничило предельное состояние. */
  readonly limitedBy: 'concrete' | 'steel';
}

/**
 * Напряжение в бетоне по выбранной диаграмме сжатия.
 * В растянутой зоне бетон не учитывается (σ = 0).
 *
 * Трёхлинейная: σb1 = 0,6Rb при εb1 = σb1/Eb; Rb при εb0 = 0,002; площадка до εb2.
 * Двухлинейная: линейно от 0 до Rb при εb1,red = 0,0015 (Eb,red = Rb/εb1,red),
 * далее площадка Rb до εb2.
 *
 * @param eps деформация (сжатие положительно)
 * @param rb расчётное сопротивление бетона сжатию, МПа
 * @param eb модуль упругости бетона, МПа (для трёхлинейной)
 * @param diagram вид диаграммы, по умолчанию трёхлинейная
 */
export function concreteStress(
  eps: number,
  rb: number,
  eb: number,
  diagram: ConcreteDiagram = 'three',
): number {
  if (eps <= 0) return 0;
  if (diagram === 'two') {
    if (eps <= EB1_RED) return (rb / EB1_RED) * eps;
    return rb;
  }
  const sb1 = SB1_RATIO * rb;
  const eb1 = sb1 / eb;
  if (eps <= eb1) return eb * eps;
  if (eps <= EB0) return sb1 + ((rb - sb1) * (eps - eb1)) / (EB0 - eb1);
  return rb;
}

/**
 * Напряжение в арматуре по двухлинейной диаграмме (±Rs, Rsc).
 * @param eps деформация арматуры (растяжение положительно)
 * @param rs расчётное сопротивление растяжению, МПа
 * @param rsc расчётное сопротивление сжатию, МПа
 * @param es модуль упругости арматуры, МПа
 */
export function steelStress(eps: number, rs: number, rsc: number, es: number): number {
  return Math.max(-rsc, Math.min(rs, es * eps));
}

/**
 * Равнодействующая N и момент M в сечении при заданном профиле деформаций.
 * @param s сечение
 * @param epsTop деформация сжатой грани
 * @param curvature кривизна, 1/мм
 */
export function resultants(
  s: NdmSection,
  epsTop: number,
  curvature: number,
): { n: number; m: number } {
  const dz = s.h / LAYERS;
  const layerArea = s.b * dz;
  let n = 0;
  let m = 0;

  for (let i = 0; i < LAYERS; i += 1) {
    const z = (i + 0.5) * dz;
    const eps = epsTop - curvature * z;
    const sigma = concreteStress(eps, s.rb, s.eb, s.diagram ?? 'three');
    n += sigma * layerArea;
    m += sigma * layerArea * (s.h / 2 - z);
  }

  const addSteel = (z: number, area: number): void => {
    if (area <= 0) return;
    const eps = epsTop - curvature * z;
    const sigma = steelStress(eps, s.rs, s.rs, s.es);
    n += sigma * area;
    m += sigma * area * (s.h / 2 - z);
  };
  addSteel(s.h - s.a, s.as);
  addSteel(s.aTop, s.asTop);

  return { n, m: m / 1e6 };
}

/**
 * Находит деформацию сжатой грани εtop из условия N = 0 при заданной кривизне.
 * @param s сечение
 * @param curvature кривизна, 1/мм
 */
export function epsTopFor(s: NdmSection, curvature: number): number {
  let lo = -0.02;
  let hi = 0.02;
  for (let i = 0; i < 80; i += 1) {
    const mid = (lo + hi) / 2;
    if (resultants(s, mid, curvature).n > 0) hi = mid;
    else lo = mid;
  }
  return (lo + hi) / 2;
}

/**
 * Ищет кривизну, при которой заданная величина достигает предела.
 * @param target текущее значение величины при кривизне
 * @param limit предел
 */
function curvatureForLimit(target: (k: number) => number, limit: number): number {
  let lo = 0;
  let hi = 0.02;
  while (target(hi) < limit && hi < 1) hi *= 2;
  for (let i = 0; i < 70; i += 1) {
    const mid = (lo + hi) / 2;
    if (target(mid) < limit) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * Предельное состояние: максимальный момент при εb ≤ 0,0035 и εs ≤ 0,025.
 * @param s сечение
 */
export function ndmCapacity(s: NdmSection): NdmState {
  const epsTopOf = (k: number): number => epsTopFor(s, k);
  const epsSteelOf = (k: number): number => k * (s.h - s.a) - epsTopOf(k);
  const momentOf = (k: number): number => {
    const epsTop = epsTopOf(k);
    return resultants(s, epsTop, k).m;
  };

  const kConcrete = curvatureForLimit(epsTopOf, EB2);
  const kSteel = curvatureForLimit(epsSteelOf, ES2);
  const limitedBy: NdmState['limitedBy'] = kConcrete <= kSteel ? 'concrete' : 'steel';
  const kCap = Math.min(kConcrete, kSteel);

  const epsTop = epsTopOf(kCap);
  const epsSteel = epsSteelOf(kCap);
  const x = kCap > 0 ? epsTop / kCap : 0;

  return {
    curvature: kCap,
    epsTop,
    epsSteel,
    moment: momentOf(kCap),
    x,
    limitedBy,
  };
}

/**
 * Состояние сечения при заданном моменте M (если он не превышает предельный).
 * @param s сечение
 * @param moment момент, кН·м
 */
export function ndmStateForMoment(s: NdmSection, moment: number): NdmState | null {
  const cap = ndmCapacity(s);
  if (moment > cap.moment) return null;
  if (moment <= 0) {
    return { curvature: 0, epsTop: 0, epsSteel: 0, moment: 0, x: 0, limitedBy: 'concrete' };
  }

  let lo = 0;
  let hi = cap.curvature;
  for (let i = 0; i < 70; i += 1) {
    const mid = (lo + hi) / 2;
    const epsTop = epsTopFor(s, mid);
    const m = resultants(s, epsTop, mid).m;
    if (m < moment) lo = mid;
    else hi = mid;
  }
  const k = (lo + hi) / 2;
  const epsTop = epsTopFor(s, k);
  const epsSteel = k * (s.h - s.a) - epsTop;
  const x = k > 0 ? epsTop / k : 0;

  return {
    curvature: k,
    epsTop,
    epsSteel,
    moment,
    x,
    limitedBy: cap.limitedBy,
  };
}

/**
 * Читает числовой параметр: число или строка с запятой.
 * @param values значения параметров
 * @param id идентификатор
 */
function toNumber(values: ParamValues, id: string): number {
  const raw = values[id];
  return typeof raw === 'number' ? raw : Number(String(raw).replace(',', '.'));
}

/** Описание модуля расчёта. */
export const ndmBending: CalcModule = {
  id: 'ndm-bending',
  sectionId: 'rc',
  title: 'Прочность нормального сечения по НДМ при чистом изгибе (проверка)',
  subtitle: 'Прочность прямоугольного сечения по нелинейной деформационной модели',
  standard: 'СП 63.13330.2018, п. 8.1.20–8.1.30; Трекин Н.Н. и др., 2023',
  description:
    'Предельный изгибающий момент прямоугольного сечения с растянутой и (при наличии) сжатой ' +
    'арматурой по НДМ: трёхлинейная диаграмма сжатого бетона и двухлинейная диаграмма арматуры, ' +
    'итерационное равновесие N = 0. Опционально — проверка при заданном моменте M.',
  tolerancePercent: 2,

  params: [
    { id: 'b', label: 'Ширина сечения b', unit: 'мм', kind: 'number', default: 300, min: 50, max: 2000, step: 10 },
    { id: 'h', label: 'Высота сечения h', unit: 'мм', kind: 'number', default: 700, min: 100, max: 3000, step: 10 },
    { id: 'a', label: 'Расстояние до ц.т. растянутой арматуры a', unit: 'мм', kind: 'number', default: 70, min: 10, max: 500, step: 5 },
    {
      id: 'asN',
      label: 'Количество стержней растянутой арматуры',
      kind: 'select',
      default: '3',
      options: countable(1, 10),
    },
    {
      id: 'asD',
      label: 'Диаметр стержней растянутой арматуры',
      unit: 'мм',
      kind: 'select',
      default: '20',
      options: DIAMETERS.map((d) => ({ value: String(d), label: `Ø${d}` })),
    },
    {
      id: 'asArea',
      label: 'Площадь растянутой арматуры As',
      unit: 'см²',
      kind: 'number',
      default: 9.426,
      min: 0,
      max: 1000000,
      step: 1,
      derived: true,
      hint: 'Считается по количеству и диаметру (ГОСТ 34028-2016)',
    },
    {
      id: 'asTopN',
      label: 'Количество стержней сжатой арматуры',
      kind: 'select',
      default: '0',
      options: countable(0, 10),
    },
    {
      id: 'asTopD',
      label: 'Диаметр стержней сжатой арматуры',
      unit: 'мм',
      kind: 'select',
      default: '12',
      options: DIAMETERS.map((d) => ({ value: String(d), label: `Ø${d}` })),
    },
    {
      id: 'asTopArea',
      label: 'Площадь сжатой арматуры A’s',
      unit: 'см²',
      kind: 'number',
      default: 0,
      min: 0,
      max: 1000000,
      step: 1,
      derived: true,
      hint: 'Считается по количеству и диаметру (ГОСТ 34028-2016)',
    },
    { id: 'aTop', label: 'Расстояние до ц.т. сжатой арматуры a\u2019', unit: 'мм', kind: 'number', default: 30, min: 5, max: 200, step: 5 },
    {
      id: 'concrete',
      label: 'Класс бетона',
      kind: 'select',
      default: 'B25',
      options: Object.keys(CONCRETE).map((value) => ({ value, label: value })),
    },
    {
      id: 'rebar',
      label: 'Класс арматуры',
      kind: 'select',
      default: 'A500',
      options: Object.keys(REBAR).map((value) => ({ value, label: value })),
    },
    {
      id: 'diagram',
      label: 'Диаграмма бетона',
      kind: 'select',
      default: 'three',
      options: [
        { value: 'three', label: 'Трёхлинейная (0,6Rb; εb0 = 0,002)' },
        { value: 'two', label: 'Двухлинейная (εb1,red = 0,0015)' },
      ],
    },
    { id: 'moment', label: 'Момент для проверки M (0 — не проверять)', unit: 'тс·м', kind: 'number', default: 0, min: 0, max: 100000, step: 0.1 },
  ],

  /**
   * Считает производные поля площадей по количеству и диаметру стержней.
   * @param values значения из формы
   */
  normalize(values: ParamValues): ParamValues {
    const next: ParamValues = { ...values };
    const asN = toNumber(next, 'asN');
    const asD = toNumber(next, 'asD');
    const asTopN = toNumber(next, 'asTopN');
    const asTopD = toNumber(next, 'asTopD');

    const round3 = (v: number): number => Math.round(v * 1000) / 1000;
    const bottom = asN >= 1 ? barsAreaCm2(asD, asN) : Number.NaN;
    next.asArea = Number.isFinite(bottom) ? round3(bottom) : 0;
    const top = asTopN > 0 ? barsAreaCm2(asTopD, asTopN) : 0;
    next.asTopArea = Number.isFinite(top) ? round3(top) : 0;
    return next;
  },

  /**
   * Выполняет расчёт по НДМ.
   * @param values значения параметров
   */
  compute(values: ParamValues): CalcResult {
    const b = toNumber(values, 'b');
    const h = toNumber(values, 'h');
    const a = toNumber(values, 'a');
    const asN = toNumber(values, 'asN');
    const asD = toNumber(values, 'asD');
    const asTopN = toNumber(values, 'asTopN');
    const asTopD = toNumber(values, 'asTopD');
    const aTop = toNumber(values, 'aTop');
    const moment = toNumber(values, 'moment');
    const diagramRaw = String(values.diagram ?? 'three');
    const concrete = CONCRETE[String(values.concrete ?? '')];
    const rebar = REBAR[String(values.rebar ?? '')];

    if (!concrete || !rebar) {
      return { ok: false, groups: [], warnings: ['Неизвестный класс бетона или арматуры.'], notes: [] };
    }
    if (diagramRaw !== 'three' && diagramRaw !== 'two') {
      return { ok: false, groups: [], warnings: ['Неизвестный вид диаграммы бетона.'], notes: [] };
    }
    const diagram: ConcreteDiagram = diagramRaw;
    if (!Number.isFinite(b) || !Number.isFinite(h) || b <= 0 || h <= 0) {
      return { ok: false, groups: [], warnings: ['Размеры сечения должны быть положительными.'], notes: [] };
    }
    if (!Number.isFinite(a) || a <= 0 || a >= h) {
      return { ok: false, groups: [], warnings: ['Расстояние a должно быть больше 0 и меньше h.'], notes: [] };
    }
    if (!Number.isInteger(asN) || asN < 1 || asN > 10) {
      return { ok: false, groups: [], warnings: ['Количество стержней растянутой арматуры — от 1 до 10.'], notes: [] };
    }
    if (!DIAMETERS.includes(asD)) {
      return { ok: false, groups: [], warnings: ['Диаметр стержней растянутой арматуры не из списка.'], notes: [] };
    }
    if (!Number.isInteger(asTopN) || asTopN < 0 || asTopN > 10) {
      return { ok: false, groups: [], warnings: ['Количество стержней сжатой арматуры — от 0 до 10.'], notes: [] };
    }
    if (asTopN > 0 && !DIAMETERS.includes(asTopD)) {
      return { ok: false, groups: [], warnings: ['Диаметр стержней сжатой арматуры не из списка.'], notes: [] };
    }
    if (asTopN > 0 && (!Number.isFinite(aTop) || aTop <= 0 || aTop + a >= h)) {
      return { ok: false, groups: [], warnings: ['Расстояние a\u2019 должно быть положительным и не пересекаться с растянутой арматурой.'], notes: [] };
    }
    if (!Number.isFinite(moment) || moment < 0) {
      return { ok: false, groups: [], warnings: ['Момент для проверки не может быть отрицательным.'], notes: [] };
    }

    const section: NdmSection = {
      b,
      h,
      a,
      aTop: asTopN > 0 ? aTop : 0,
      as: barsArea(asD, asN),
      asTop: asTopN > 0 ? barsArea(asTopD, asTopN) : 0,
      rb: concrete.rb,
      eb: concrete.eb,
      rs: rebar.rs,
      es: rebar.es,
      diagram,
    };

    const momentKn = moment * KN_PER_TON; // для формул — кН·м
    const cap = ndmCapacity(section);
    const h0 = h - a;
    const warnings: string[] = [];
    const groups: ResultGroup[] = [];

    const resultRows = [
      {
        label: 'Предельный момент M_ult (НДМ)',
        value: knmToTm(cap.moment),
        unit: 'тс·м',
        formula: 'НДМ, εb = 0,0035',
        emphasis: true,
        digits: 2,
      },
      {
        label: 'Кривизна при предельном состоянии',
        value: cap.curvature * 1000,
        unit: '1/м',
        formula: '1/r = κ',
        digits: 4,
      },
      {
        label: 'Высота сжатой зоны x',
        value: cap.x,
        unit: 'мм',
        formula: 'ε = 0',
        digits: 1,
      },
      {
        label: 'Диаграмма бетона',
        value: diagram === 'two' ? 'двухлинейная' : 'трёхлинейная',
      },
    ];
    groups.push({ title: 'Результат', rows: resultRows });

    groups.push({
      title: 'Предельное состояние',
      rows: [
        { label: 'Деформация бетона εb', value: cap.epsTop, formula: 'на сжатой грани', digits: 5 },
        { label: 'Деформация арматуры εs', value: cap.epsSteel, formula: 'растянутой', digits: 5 },
        { label: 'Относительная высота сжатой зоны ξ', value: cap.x / h0, formula: 'x / h0', digits: 3 },
        {
          label: 'Ограничивающий фактор',
          value: cap.limitedBy === 'concrete' ? 'бетон (εb2 = 0,0035)' : 'арматура (εs2 = 0,025)',
        },
      ],
    });

    groups.push({
      title: 'Армирование',
      rows: [
        { label: 'Растянутая арматура', value: `${asN}Ø${asD}`, formula: 'n · A₁ (ГОСТ 34028-2016)' },
        { label: 'Площадь As', value: section.as / 100, unit: 'см²', formula: 'n·A₁', digits: 2 },
        {
          label: 'Сжатая арматура',
          value: asTopN > 0 ? `${asTopN}Ø${asTopD}` : 'нет',
          formula: 'n · A₁ (ГОСТ 34028-2016)',
        },
        { label: 'Площадь A’s', value: section.asTop / 100, unit: 'см²', formula: 'n·A₁', digits: 2 },
      ],
    });

    if (moment > 0) {
      const state = ndmStateForMoment(section, momentKn);
      if (state === null) {
        warnings.push(
          `Заданный момент M = ${fmtNumber(moment, 2)} тс·м превышает предельный ${fmtNumber(knmToTm(cap.moment), 2)} тс·м: прочность не обеспечена.`,
        );
        groups.push({
          title: 'Проверка при заданном моменте',
          rows: [{ label: 'Прочность при M', value: 'не обеспечена', digits: 0 }],
        });
      } else {
        const sigmaS = steelStress(state.epsSteel, section.rs, section.rs, section.es);
        groups.push({
          title: 'Проверка при заданном моменте',
          rows: [
            { label: 'Прочность при M', value: 'обеспечена' },
            { label: 'Кривизна 1/r', value: state.curvature * 1000, unit: '1/м', digits: 4 },
            { label: 'Деформация бетона εb', value: state.epsTop, digits: 5 },
            { label: 'Деформация арматуры εs', value: state.epsSteel, digits: 5 },
            { label: 'Напряжение в арматуре σs', value: sigmaS, unit: 'МПа', digits: 1 },
            { label: 'Высота сжатой зоны x', value: state.x, unit: 'мм', digits: 1 },
          ],
        });
      }
    }

    if (cap.limitedBy === 'steel') {
      warnings.push(
        'Предельное состояние определено по деформации растянутой арматуры εs = 0,025: ' +
          'бетон сжатой зоны не достигает εb2 = 0,0035.',
      );
    }

    return {
      ok: true,
      warnings,
      figures: [
        {
          title: 'Схема сечения: сжатая зона, эпюры ε и σ',
          placement: 'top',
          svg: renderNdmDiagram({
            b,
            h,
            a,
            aTop: section.aTop,
            barsBottom: `${asN}Ø${asD}`,
            asN,
            barsTop: asTopN > 0 ? `${asTopN}Ø${asTopD}` : '',
            asTopN,
            rb: concrete.rb,
            rs: rebar.rs,
            x: cap.x,
            h0,
            epsTop: cap.epsTop,
            epsSteel: cap.epsSteel,
            muTm: cap.moment / KN_PER_TON,
            diagram,
            limitedBy: cap.limitedBy,
          }),
        },
      ],
      notes: [
        'НДМ: гипотеза плоских сечений, диаграмма сжатого бетона по выбору — трёхлинейная (σb1 = 0,6Rb, εb0 = 0,002, εb2 = 0,0035) или двухлинейная (εb1,red = 0,0015, Eb,red = Rb/εb1,red), двухлинейная диаграмма арматуры (εs0 = Rs/Es, εs2 = 0,025); равновесие N = 0 решается итерационно (СП 63.13330.2018, п. 8.1.20–8.1.30).',
        'Бетон растянутой зоны в расчёте прочности не учитывается.',
        'Площадь одного стержня принята по сортаменту ГОСТ 34028-2016 (таблица номинальных диаметров и площадей).',
        'Источник: СП 63.13330.2018; Трекин Н.Н., Алексейцев А.В., Бобров В.В., Домарова Е.В. «Расчёт железобетонных изгибаемых конструкций на основе нелинейной деформационной модели», МГСУ, 2023.',
        'Предельная несущая способность — максимальный момент, при котором εb ≤ 0,0035 и εs ≤ 0,025.',
        'Единицы: моменты — тс·м (1 тс = 9,81 кН), прочности — МПа, размеры — мм; в формулах СП 63 момент получается в Н·мм и переводится в тс·м.',
      ],
      groups,
    };
  },
};
