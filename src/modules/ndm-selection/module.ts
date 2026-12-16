/**
 * Подбор продольной арматуры прямоугольного сечения по нелинейной
 * деформационной модели (НДМ) при чистом изгибе (N = 0).
 *
 * По заданному моменту M подбираются площади растянутой (снизу) As и сжатой
 * (сверху) A’s арматуры. Критерий — минимальная суммарная площадь As + A’s,
 * при которой при граничном состоянии (εb = 0,0035 на сжатой грани или
 * εs = 0,025 в растянутой арматуре) выполняются равновесие N = 0 и
 * M = M_зад.
 *
 * Диаграммы и геометрия — как в модуле проверки по НДМ:
 *  - бетон: трёхлинейная (σb1 = 0,6Rb, εb0 = 0,002, εb2 = 0,0035) или
 *    двухлинейная (εb1,red = 0,0015), растянутый бетон не учитывается;
 *  - арматура: двухлинейная (±Rs, Rsc), εs2 = 0,025.
 *
 * Сверка с пособием к СП 63.13330:
 *  - пример 2 (В15, 300×600, a = 40, M = 200 кН·м, A400): As ≈ 1205 мм²
 *    (пособие — 1195 мм², принято 2Ø28);
 *  - пример 4 (В15, 300×800, a = 50, a’ = 30, M = 780 кН·м, A400):
 *    суммарная площадь As + A’s ≈ 4709 мм² (пособие — 3782 + 870 = 4652 мм²).
 */

import { fmtNumber } from '../../core/format';
import { BAR_SIZES } from '../../core/rebar-sortament';
import type { CalcModule, CalcResult, ParamValues, ResultGroup } from '../../core/types';
import {
  CONCRETE,
  EB2,
  ES2,
  KN_PER_TON,
  REBAR,
  concreteStress,
  steelStress,
  type ConcreteDiagram,
} from '../ndm-bending/module';
import { renderNdmDiagram } from '../ndm-bending/svg';

/** Число слоёв разбиения бетона по высоте — как в модуле проверки. */
const LAYERS = 200;

/** Читает числовой параметр: число или строка с запятой. */
function toNumber(values: ParamValues, id: string): number {
  const raw = values[id];
  return typeof raw === 'number' ? raw : Number(String(raw).replace(',', '.'));
}

/** Ошибка расчёта в формате результата. */
function failure(message: string): CalcResult {
  return { ok: false, groups: [], warnings: [message], notes: [] };
}

/** Результат подбора арматуры по НДМ. */
export interface NdmSelectionResult {
  /** Требуемая площадь растянутой (нижней) арматуры, мм². */
  readonly asBottom: number;
  /** Требуемая площадь сжатой (верхней) арматуры, мм². */
  readonly asTop: number;
  /** Суммарная площадь, мм². */
  readonly total: number;
  /** Высота сжатой зоны x, мм. */
  readonly x: number;
  /** Деформация сжатой грани εb (сжатие +). */
  readonly epsTop: number;
  /** Деформация растянутой арматуры εs (растяжение +). */
  readonly epsSteel: number;
  /** Предельное состояние определяет бетон или арматура. */
  readonly limitedBy: 'concrete' | 'steel';
}

/** Параметры задачи подбора. */
export interface NdmSelectionInput {
  readonly b: number;
  readonly h: number;
  readonly a: number;
  readonly aTop: number;
  readonly rb: number;
  readonly eb: number;
  readonly rs: number;
  readonly es: number;
  readonly momentKnm: number;
  readonly diagram: ConcreteDiagram;
}

/**
 * Вычисляет равнодействующие в бетоне при заданной границе деформаций.
 * @param input параметры задачи
 * @param x высота сжатой зоны, мм
 * @param epsTop деформация сжатой грани
 */
function concreteAt(
  input: NdmSelectionInput,
  x: number,
  epsTop: number,
): { c: number; m: number } {
  const dz = input.h / LAYERS;
  const area = input.b * dz;
  let c = 0;
  let m = 0;
  for (let i = 0; i < LAYERS; i += 1) {
    const z = (i + 0.5) * dz;
    const eps = epsTop * (1 - z / x);
    const sigma = concreteStress(eps, input.rb, input.eb, input.diagram);
    c += sigma * area;
    m += sigma * area * (input.h / 2 - z);
  }
  return { c, m };
}

/**
 * Определяет граничное состояние для высоты сжатой зоны x:
 * при x ≥ x_min — по бетону (εb = 0,0035), иначе — по арматуре (εs = 0,025).
 */
function boundaryAt(input: NdmSelectionInput, x: number): {
  epsTop: number;
  epsBottomComp: number;
  limitedBy: 'concrete' | 'steel';
} | null {
  const h0 = input.h - input.a;
  if (!(x > 1e-6) || x >= h0) return null;
  const xMin = (h0 * EB2) / (EB2 + ES2);
  if (x >= xMin) {
    const epsBottomComp = EB2 * (1 - h0 / x);
    if (epsBottomComp < -ES2 - 1e-9) return null;
    return { epsTop: EB2, epsBottomComp, limitedBy: 'concrete' };
  }
  const epsTop = (ES2 * x) / (h0 - x);
  if (epsTop > EB2 + 1e-9) return null;
  return { epsTop, epsBottomComp: -ES2, limitedBy: 'steel' };
}

/** Момент (Н·мм) при изгибе с одним растянутым армированием As. */
function singlyMoment(
  input: NdmSelectionInput,
  x: number,
): { as: number; moment: number } | null {
  const boundary = boundaryAt(input, x);
  if (!boundary) return null;
  const h0 = input.h - input.a;
  const { c, m } = concreteAt(input, x, boundary.epsTop);
  const sigmaSteel = steelStress(boundary.epsBottomComp, input.rs, input.rs, input.es);
  if (!(sigmaSteel < -1e-9)) return null;
  const as = -c / sigmaSteel;
  if (!Number.isFinite(as) || as < 0) return null;
  const zb = input.h / 2 - h0;
  const moment = m + sigmaSteel * as * zb;
  return { as, moment };
}

/** Находит одиночное армирование (A’s = 0) для заданного момента. */
function solveSingly(
  input: NdmSelectionInput,
  target: number,
): { x: number; as: number } | null {
  const h0 = input.h - input.a;
  const steps = 500;
  const xa = Math.max(1e-3, input.h * 1e-4);
  const xb = h0 * (1 - 1e-5);
  let prevX = 0;
  let prevOk = false;
  for (let i = 0; i <= steps; i += 1) {
    const x = xa + ((xb - xa) * i) / steps;
    const res = singlyMoment(input, x);
    if (!res) continue;
    if (res.moment >= target) {
      if (!prevOk) {
        return { x, as: res.as };
      }
      let lo = prevX;
      let hi = x;
      for (let j = 0; j < 70; j += 1) {
        const mid = (lo + hi) / 2;
        const rm = singlyMoment(input, mid);
        if (!rm) {
          hi = mid;
          continue;
        }
        if (rm.moment < target) lo = mid;
        else hi = mid;
      }
      const best = singlyMoment(input, (lo + hi) / 2);
      if (!best) return null;
      return { x: (lo + hi) / 2, as: best.as };
    }
    prevX = x;
    prevOk = true;
  }
  return null;
}

/**
 * Решает 2×2 систему для As и A’s при заданном x (двойное армирование).
 */
function solveDoubleAt(
  input: NdmSelectionInput,
  x: number,
  target: number,
): { as: number; asTop: number } | null {
  const h0 = input.h - input.a;
  if (x <= input.aTop + 1e-6) return null; // верхняя арматура должна быть в сжатой зоне
  const boundary = boundaryAt(input, x);
  if (!boundary) return null;
  const { c, m } = concreteAt(input, x, boundary.epsTop);
  const sigmaSteel = steelStress(boundary.epsBottomComp, input.rs, input.rs, input.es);
  const epsTopSteel = boundary.epsTop * (1 - input.aTop / x);
  const sigmaTop = steelStress(epsTopSteel, input.rs, input.rs, input.es);
  if (!(sigmaSteel < -1e-9) || !(sigmaTop > 1e-9)) return null;
  const zb = input.h / 2 - h0;
  const zt = input.h / 2 - input.aTop;
  const a11 = sigmaSteel;
  const a12 = sigmaTop;
  const a21 = sigmaSteel * zb;
  const a22 = sigmaTop * zt;
  const b1 = -c;
  const b2 = target - m;
  const det = a11 * a22 - a12 * a21;
  if (Math.abs(det) < 1e-12) return null;
  const as = (b1 * a22 - a12 * b2) / det;
  const asTop = (a11 * b2 - b1 * a21) / det;
  if (!Number.isFinite(as) || !Number.isFinite(asTop)) return null;
  if (as < -1e-6 || asTop < -1e-6) return null;
  return { as: Math.max(0, as), asTop: Math.max(0, asTop) };
}

/** Минимизирует суммарную площадь двойного армирования по x. */
function solveDouble(
  input: NdmSelectionInput,
  target: number,
): { x: number; as: number; asTop: number; total: number } | null {
  const h0 = input.h - input.a;
  const steps = 500;
  const xa = Math.max(input.aTop + 1e-3, input.h * 1e-4);
  const xb = h0 * (1 - 1e-5);
  type Best = { x: number; as: number; asTop: number; total: number };
  const holder: { best: Best | null; index: number } = { best: null, index: -1 };
  const tryX = (x: number, index: number): void => {
    const res = solveDoubleAt(input, x, target);
    if (!res) return;
    const total = res.as + res.asTop;
    if (total < 0) return;
    if (holder.best === null || total < holder.best.total) {
      holder.best = { x, as: res.as, asTop: res.asTop, total };
      holder.index = index;
    }
  };
  for (let i = 0; i <= steps; i += 1) {
    const x = xa + ((xb - xa) * i) / steps;
    tryX(x, i);
  }
  if (holder.best !== null && holder.index >= 0) {
    const dx = (xb - xa) / steps;
    let lo = Math.max(xa, xa + (holder.index - 1) * dx);
    let hi = Math.min(xb, xa + (holder.index + 1) * dx);
    for (let j = 0; j < 45; j += 1) {
      const m1 = lo + (hi - lo) / 3;
      const m2 = hi - (hi - lo) / 3;
      const r1 = solveDoubleAt(input, m1, target);
      const r2 = solveDoubleAt(input, m2, target);
      const t1 = r1 ? r1.as + r1.asTop : Number.POSITIVE_INFINITY;
      const t2 = r2 ? r2.as + r2.asTop : Number.POSITIVE_INFINITY;
      if (t1 < t2) hi = m2;
      else lo = m1;
    }
    const xm = (lo + hi) / 2;
    const rm = solveDoubleAt(input, xm, target);
    if (rm) {
      const total = rm.as + rm.asTop;
      if (total < holder.best.total) {
        holder.best = { x: xm, as: rm.as, asTop: rm.asTop, total };
      }
    }
  }
  return holder.best;
}

/**
 * Подбирает As и A’s по НДМ для заданного момента.
 * @param input параметры сечения и момент, кН·м
 */
export function selectNdmReinforcement(input: NdmSelectionInput): NdmSelectionResult | null {
  if (!(input.momentKnm > 0)) {
    return {
      asBottom: 0,
      asTop: 0,
      total: 0,
      x: 0,
      epsTop: 0,
      epsSteel: 0,
      limitedBy: 'concrete',
    };
  }
  const target = input.momentKnm * 1e6; // Н·мм
  const single = solveSingly(input, target);
  let best: { x: number; as: number; asTop: number; total: number; limitedBy: 'concrete' | 'steel' } | null = null;

  if (single) {
    const boundary = boundaryAt(input, single.x);
    if (boundary) {
      best = {
        x: single.x,
        as: single.as,
        asTop: 0,
        total: single.as,
        limitedBy: boundary.limitedBy,
      };
    }
  }

  const double = solveDouble(input, target);
  if (double && (!best || double.total < best.total * (1 - 1e-6))) {
    const boundary = boundaryAt(input, double.x);
    if (boundary) {
      best = {
        x: double.x,
        as: double.as,
        asTop: double.asTop,
        total: double.total,
        limitedBy: boundary.limitedBy,
      };
    }
  }
  if (!best) return null;

  const boundary = boundaryAt(input, best.x);
  if (!boundary) return null;
  const h0 = input.h - input.a;
  const epsSteel = -boundary.epsBottomComp;
  void h0;
  return {
    asBottom: best.as,
    asTop: best.asTop,
    total: best.total,
    x: best.x,
    epsTop: boundary.epsTop,
    epsSteel,
    limitedBy: best.limitedBy,
  };
}

/** Условия размещения стержней в один ряд по ширине сечения. */
export interface BarPlacement {
  /** Ширина сечения b, мм. */
  readonly widthMm: number;
  /** Положение ряда: нижняя (растянутая) или верхняя (сжатая) арматура. */
  readonly position: 'bottom' | 'top';
}

/** Нормативные параметры размещения стержней в один ряд по ширине. */
export interface BarPlacementRules {
  /** Защитный слой сбоку, мм. */
  readonly coverMm: number;
  /** Минимальное расстояние в свету между стержнями, мм. */
  readonly clearSpacingMm: number;
  /** Минимальная требуемая ширина сечения, мм. */
  readonly requiredWidthMm: number;
}

/**
 * Проверяет размещение n стержней диаметра d в один ряд по ширине b:
 * защитный слой сбоку c = max(20 мм; d) (СП 63, табл. 10.1, п. 10.3.2);
 * расстояние в свету s = max(d; 25 мм — снизу, 30 мм — сверху) (п. 10.3.5).
 * @param n количество стержней
 * @param d диаметр, мм
 * @param placement ширина сечения и положение ряда
 */
export function barPlacement(
  n: number,
  d: number,
  placement: BarPlacement,
): BarPlacementRules {
  const coverMm = Math.max(20, d);
  const clearSpacingMm = Math.max(d, placement.position === 'bottom' ? 25 : 30);
  const requiredWidthMm = 2 * coverMm + n * d + Math.max(0, n - 1) * clearSpacingMm;
  return { coverMm, clearSpacingMm, requiredWidthMm };
}

/**
 * Рекомендуемый набор стержней по сортаменту: минимальная площадь ≥ требуемой,
 * размещаемый в один ряд по ширине сечения по конструктивным требованиям СП 63.
 * @param areaMm2 требуемая площадь, мм²
 * @param placement ширина сечения и положение ряда; без него ширина не проверяется
 */
export function recommendBars(
  areaMm2: number,
  placement?: BarPlacement,
): { n: number; d: number; areaCm2: number } | null {
  if (!(areaMm2 > 0)) return null;
  let best: { n: number; d: number; areaCm2: number } | null = null;
  for (let n = 1; n <= 20; n += 1) {
    for (const size of BAR_SIZES) {
      if (placement) {
        const rules = barPlacement(n, size.d, placement);
        if (rules.requiredWidthMm > placement.widthMm + 1e-6) continue;
      }
      const area = n * size.areaCm2 * 100;
      if (area + 1e-6 < areaMm2) continue;
      if (
        !best ||
        area < best.areaCm2 * 100 - 1e-6 ||
        (Math.abs(area - best.areaCm2 * 100) <= 1e-6 && n < best.n)
      ) {
        best = { n, d: size.d, areaCm2: n * size.areaCm2 };
      }
    }
  }
  return best;
}

/** Описание модуля подбора. */
export const ndmSelection: CalcModule = {
  id: 'ndm-selection',
  sectionId: 'rc',
  title: 'Прочность нормальных сечений по НДМ при чистом изгибе (подбор)',
  subtitle: 'Подбор растянутой и сжатой арматуры прямоугольного сечения по нелинейной деформационной модели',
  standard: 'СП 63.13330.2018, п. 8.1.20–8.1.30; Пособие к СП 63, примеры 2, 4; Трекин Н.Н. и др., 2023',
  description:
    'Подбор продольной арматуры прямоугольного сечения по НДМ при чистом изгибе: по заданному моменту ' +
    'определяются минимальные площади растянутой As (снизу) и сжатой A’s (сверху), обеспечивающие ' +
    'равновесие N = 0 и M = M_зад при εb = 0,0035 или εs = 0,025. Сверка с примерами 2 и 4 пособия к СП 63.',
  tolerancePercent: 2,

  params: [
    { id: 'b', label: 'Ширина сечения b', unit: 'мм', kind: 'number', default: 300, min: 50, max: 2000, step: 10 },
    { id: 'h', label: 'Высота сечения h', unit: 'мм', kind: 'number', default: 600, min: 100, max: 3000, step: 10 },
    { id: 'a', label: 'Расстояние до ц.т. растянутой арматуры a', unit: 'мм', kind: 'number', default: 40, min: 10, max: 500, step: 5 },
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
    { id: 'moment', label: 'Изгибающий момент M', unit: 'тс·м', kind: 'number', default: 20.39, min: 0, max: 100000, step: 0.1 },
  ],

  /**
   * Выполняет подбор арматуры по НДМ.
   * @param values значения параметров
   */
  compute(values: ParamValues): CalcResult {
    const b = toNumber(values, 'b');
    const h = toNumber(values, 'h');
    const a = toNumber(values, 'a');
    const aTop = toNumber(values, 'aTop');
    const moment = toNumber(values, 'moment');
    const diagramRaw = String(values.diagram ?? 'three');
    const concrete = CONCRETE[String(values.concrete ?? '')];
    const rebar = REBAR[String(values.rebar ?? '')];

    if (!concrete || !rebar) return failure('Неизвестный класс бетона или арматуры.');
    if (diagramRaw !== 'three' && diagramRaw !== 'two') return failure('Неизвестный вид диаграммы бетона.');
    const diagram: ConcreteDiagram = diagramRaw;
    if (!Number.isFinite(b) || !Number.isFinite(h) || b <= 0 || h <= 0) {
      return failure('Размеры сечения должны быть положительными.');
    }
    if (!Number.isFinite(a) || a <= 0 || a >= h) {
      return failure('Расстояние a должно быть больше 0 и меньше h.');
    }
    if (!Number.isFinite(aTop) || aTop <= 0 || aTop + a >= h) {
      return failure('Расстояние a’ должно быть положительным и не пересекаться с растянутой арматурой.');
    }
    if (!Number.isFinite(moment) || moment < 0) {
      return failure('Изгибающий момент не может быть отрицательным.');
    }

    const result = selectNdmReinforcement({
      b,
      h,
      a,
      aTop,
      rb: concrete.rb,
      eb: concrete.eb,
      rs: rebar.rs,
      es: rebar.es,
      momentKnm: moment * KN_PER_TON,
      diagram,
    });
    if (!result) return failure('Не удалось подобрать арматуру при заданных параметрах сечения и момента.');

    const bottomBars = recommendBars(result.asBottom, { widthMm: b, position: 'bottom' });
    const topBars = recommendBars(result.asTop, { widthMm: b, position: 'top' });
    const bottomImpossible = result.asBottom > 0 && !bottomBars;
    const topImpossible = result.asTop > 0 && !topBars;
    const bottomText = bottomBars
      ? `${bottomBars.n}Ø${bottomBars.d} (${fmtNumber(bottomBars.areaCm2, 3)} см²)`
      : bottomImpossible
        ? 'невозможно'
        : '—';
    const topText = topBars
      ? `${topBars.n}Ø${topBars.d} (${fmtNumber(topBars.areaCm2, 3)} см²)`
      : topImpossible
        ? 'невозможно'
        : 'не требуется';
    const h0 = h - a;
    const warnings: string[] = [];
    if (bottomImpossible) {
      warnings.push(
        `Не удаётся разместить требуемую нижнюю арматуру As = ${fmtNumber(result.asBottom / 100, 2)} см² в один ряд по ширине b = ${fmtNumber(b, 0)} мм с защитным слоем не менее 20 мм (и не менее d) и расстоянием в свету не менее 25 мм: увеличьте ширину сечения или уменьшите момент.`,
      );
    }
    if (topImpossible) {
      warnings.push(
        `Не удаётся разместить требуемую верхнюю арматуру A’s = ${fmtNumber(result.asTop / 100, 2)} см² в один ряд по ширине b = ${fmtNumber(b, 0)} мм с защитным слоем не менее 20 мм (и не менее d) и расстоянием в свету не менее 30 мм: увеличьте ширину сечения или уменьшите момент.`,
      );
    }
    if (result.total > 0.04 * b * h) {
      warnings.push(
        `Суммарная площадь арматуры ${fmtNumber(result.total / 100, 2)} см² превышает 4 % площади бетона (${fmtNumber((0.04 * b * h) / 100, 2)} см²): проверьте размеры сечения.`,
      );
    }
    if (result.limitedBy === 'steel') {
      warnings.push(
        'Предельное состояние при подборе определяется деформацией растянутой арматуры εs = 0,025: бетон сжатой грани не достигает εb = 0,0035.',
      );
    }

    const groups: ResultGroup[] = [
      {
        title: 'Результат подбора',
        rows: [
          {
            label: 'Требуемая площадь растянутой арматуры As',
            value: result.asBottom / 100,
            unit: 'см²',
            formula: 'минимум As + A’s по НДМ (снизу)',
            emphasis: true,
            digits: 2,
          },
          {
            label: 'Требуемая площадь сжатой арматуры A’s',
            value: result.asTop / 100,
            unit: 'см²',
            formula: 'минимум As + A’s по НДМ (сверху)',
            emphasis: true,
            digits: 2,
          },
          { label: 'Площадь As', value: result.asBottom / 100, unit: 'см²', formula: 'подбор по НДМ', digits: 2 },
          { label: 'Площадь A’s', value: result.asTop / 100, unit: 'см²', formula: 'подбор по НДМ', digits: 2 },
          { label: 'Суммарная площадь As + A’s', value: result.total / 100, unit: 'см²', digits: 2 },
          {
            label: 'Тип армирования',
            value: result.asTop > 1e-3 ? 'двойное (сжатая арматура требуется)' : 'одинарное (сжатая арматура не требуется)',
            formula: 'по результату оптимизации As + A’s',
          },
          {
            label: 'Рекомендуемые стержни снизу',
            value: bottomText,
            formula: 'минимальная площадь ≥ As, размещение в 1 ряд по ширине b с min расстоянием в свету',
          },
          {
            label: 'Рекомендуемые стержни сверху',
            value: topText,
            formula: 'минимальная площадь ≥ A’s, размещение в 1 ряд по ширине b с min расстоянием в свету',
          },
          { label: 'Изгибающий момент M', value: moment, unit: 'тс·м', formula: 'задан', digits: 2 },
        ],
      },
      {
        title: 'Предельное состояние при подборе',
        rows: [
          { label: 'Высота сжатой зоны x', value: result.x, unit: 'мм', formula: 'ε = 0', digits: 1 },
          { label: 'Рабочая высота h0', value: h0, unit: 'мм', formula: 'h − a', digits: 1 },
          { label: 'Деформация бетона εb', value: result.epsTop, formula: 'на сжатой грани', digits: 5 },
          { label: 'Деформация арматуры εs', value: result.epsSteel, formula: 'растянутой', digits: 5 },
          {
            label: 'Ограничивающий фактор',
            value: result.limitedBy === 'concrete' ? 'бетон (εb = 0,0035)' : 'арматура (εs = 0,025)',
          },
          { label: 'Диаграмма бетона', value: diagram === 'two' ? 'двухлинейная' : 'трёхлинейная' },
        ],
      },
    ];

    return {
      ok: true,
      warnings,
      figures: [
        {
          title: 'Схема подобранного сечения',
          placement: 'top',
          svg: renderNdmDiagram({
            b,
            h,
            a,
            aTop,
            barsBottom: bottomBars ? `${bottomBars.n}Ø${bottomBars.d}` : '—',
            asN: bottomBars?.n ?? 0,
            barsTop: topBars ? `${topBars.n}Ø${topBars.d}` : '',
            asTopN: topBars?.n ?? 0,
            rb: concrete.rb,
            rs: rebar.rs,
            x: result.x,
            h0,
            epsTop: result.epsTop,
            epsSteel: result.epsSteel,
            muTm: moment,
            diagram,
            limitedBy: result.limitedBy,
          }),
        },
      ],
      notes: [
        'Подбор по НДМ: для заданного момента M находится минимальная суммарная площадь As + A’s, обеспечивающая равновесие N = 0 и момент M при граничном состоянии εb = 0,0035 на сжатой грани или εs = 0,025 в растянутой арматуре (СП 63.13330.2018, п. 8.1.20–8.1.30).',
        'Диаграммы материалов — как в модуле проверки: бетон трёхлинейный (σb1 = 0,6Rb, εb0 = 0,002, εb2 = 0,0035) или двухлинейный (εb1,red = 0,0015); арматура двухлинейная (±Rs, Rsc), εs2 = 0,025; растянутый бетон не учитывается.',
        'Если момент может быть воспринят одним растянутым армированием, принимается A’s = 0; иначе подбирается двойное армирование с минимальной суммой As + A’s при положении нейтральной оси, обеспечивающем работу верхней арматуры на сжатие.',
        'Рекомендуемые стержни — минимальная по площади комбинация nØd по ГОСТ 34028-2016 (n ≤ 20), перекрывающая требуемую площадь и размещаемая в один ряд по ширине b: защитный слой сбоку не менее 20 мм и не менее d (СП 63.13330.2018, табл. 10.1, п. 10.3.2); расстояние в свету между стержнями не менее наибольшего диаметра и не менее 25 мм для нижней арматуры, 30 мм — для верхней (п. 10.3.5). Если размещение невозможно, вместо числа и диаметров выводится «невозможно».',
        'Сверка с пособием к СП 63.13330: пример 2 (В15, 300×600, a = 40, M = 200 кН·м, A400) — As ≈ 1205 мм² (пособие 1195 мм²); пример 4 (В15, 300×800, a = 50, a’ = 30, M = 780 кН·м) — суммарная площадь ≈ 4709 мм² (пособие 3782 + 870 = 4652 мм²; НДМ иначе распределяет её между As и A’s).',
        'Единицы: момент — тс·м (1 тс = 9,80665 кН), прочности — МПа, размеры — мм, площади арматуры — см² и мм².',
      ],
      groups,
    };
  },
};
