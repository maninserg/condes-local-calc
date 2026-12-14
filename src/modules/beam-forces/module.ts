/**
 * Однопролётная балка: опорные реакции и эпюры M и Q при произвольных нагрузках.
 *
 * Закрепления по концам — жёсткое (заделка), шарнирное или свободное.
 * Нагрузки: до трёх сосредоточенных сил и одна равномерно распределённая
 * на участке от x1 до x2 (координаты от левой опоры).
 *
 * Реализация — линейно-упругий метод перемещений (МКЭ стержня, см. solver.ts):
 * он одинаково считает статически определимые и неопределимые схемы
 * (заделка–шарнир, заделка–заделка) и сам выявляет механизмы.
 */

import { fmtNumber } from '../../core/format';
import type { CalcModule, CalcResult, ParamValues, ResultGroup } from '../../core/types';
import { solveBeam, type BeamProblem, type DistLoad, type PointLoad, type Support } from './solver';
import { renderBeamDiagrams } from './svg';

/** Варианты закрепления конца балки. */
const SUPPORT_OPTIONS = [
  { value: 'hinged', label: 'Шарнирное' },
  { value: 'rigid', label: 'Жёсткое (заделка)' },
  { value: 'free', label: 'Свободное' },
];

/** Слоты сосредоточенных нагрузок: сила и координата. */
const POINT_SLOTS = [
  { p: 'p1', x: 'x1', title: 'P1' },
  { p: 'p2', x: 'x2', title: 'P2' },
  { p: 'p3', x: 'x3', title: 'P3' },
] as const;

/** Читает числовой параметр: число или строка с запятой. */
function toNumber(values: ParamValues, id: string): number {
  const raw = values[id];
  return typeof raw === 'number' ? raw : Number(String(raw).replace(',', '.'));
}

/** Ошибка расчёта в формате результата. */
function failure(message: string): CalcResult {
  return { ok: false, groups: [], warnings: [message], notes: [] };
}

/** Проверяет, что значение — допустимое закрепление. */
function isSupport(value: string): value is Support {
  return value === 'rigid' || value === 'hinged' || value === 'free';
}

/** Описание модуля расчёта. */
export const beamForces: CalcModule = {
  id: 'beam-forces',
  sectionId: 'sm',
  title: 'Однопролётная балка: усилия M и Q',
  subtitle: 'Опорные реакции и эпюры при произвольных сосредоточенных и распределённых нагрузках',
  standard: 'Строительная механика (метод перемещений)',
  description:
    'Балка длиной L с закреплениями по концам (жёсткое, шарнирное, свободное). ' +
    'До трёх сосредоточенных сил и равномерно распределённая нагрузка на участке ' +
    'от x1 до x2 (координаты от левой опоры). Опорные реакции, эпюры M и Q.',
  tolerancePercent: 1,

  params: [
    { id: 'L', label: 'Длина балки L', unit: 'м', kind: 'number', default: 6, min: 0.5, max: 100, step: 0.5 },
    { id: 'left', label: 'Закрепление слева', kind: 'select', default: 'hinged', options: SUPPORT_OPTIONS },
    { id: 'right', label: 'Закрепление справа', kind: 'select', default: 'hinged', options: SUPPORT_OPTIONS },

    { id: 'q', label: 'Равномерная нагрузка q', unit: 'тс/м', kind: 'number', default: 1, min: 0, max: 10000, step: 0.5, hint: '0 — нагрузка не задана' },
    { id: 'qx1', label: 'Начало участка x1 от левой опоры', unit: 'м', kind: 'number', default: 0, min: 0, max: 100, step: 0.1 },
    { id: 'qx2', label: 'Конец участка x2 от левой опоры', unit: 'м', kind: 'number', default: 6, min: 0, max: 100, step: 0.1, hint: 'Вся длина: x1 = 0, x2 = L' },

    { id: 'p1', label: 'Сила P1', unit: 'тс', kind: 'number', default: 0, min: 0, max: 100000, step: 1, hint: '0 — нагрузка не задана' },
    { id: 'x1', label: 'Координата P1 от левой опоры', unit: 'м', kind: 'number', default: 0, min: 0, max: 100, step: 0.1 },

    { id: 'p2', label: 'Сила P2', unit: 'тс', kind: 'number', default: 0, min: 0, max: 100000, step: 1, hint: '0 — нагрузка не задана' },
    { id: 'x2', label: 'Координата P2 от левой опоры', unit: 'м', kind: 'number', default: 0, min: 0, max: 100, step: 0.1 },

    { id: 'p3', label: 'Сила P3', unit: 'тс', kind: 'number', default: 0, min: 0, max: 100000, step: 1, hint: '0 — нагрузка не задана' },
    { id: 'x3', label: 'Координата P3 от левой опоры', unit: 'м', kind: 'number', default: 0, min: 0, max: 100, step: 0.1 },
  ],

  /**
   * Выполняет расчёт балки.
   * @param values значения параметров
   */
  compute(values: ParamValues): CalcResult {
    const L = toNumber(values, 'L');
    const leftRaw = String(values.left ?? '');
    const rightRaw = String(values.right ?? '');
    if (!isSupport(leftRaw) || !isSupport(rightRaw)) {
      return failure('Неизвестный тип закрепления.');
    }
    if (!Number.isFinite(L) || L <= 0) {
      return failure('Длина балки должна быть положительной.');
    }

    const points: PointLoad[] = [];
    for (const slot of POINT_SLOTS) {
      const p = toNumber(values, slot.p);
      const x = toNumber(values, slot.x);
      if (!Number.isFinite(p) || p < 0) {
        return failure(`Сила ${slot.title} не может быть отрицательной.`);
      }
      if (p > 0) {
        if (!Number.isFinite(x) || x < 0 || x > L) {
          return failure(
            `Сила ${slot.title} задана вне балки: x = ${fmtNumber(x, 2)} м при L = ${fmtNumber(L, 2)} м.`,
          );
        }
        points.push({ x, p });
      }
    }

    const dists: DistLoad[] = [];
    const q = toNumber(values, 'q');
    const qx1 = toNumber(values, 'qx1');
    const qx2 = toNumber(values, 'qx2');

    if (!Number.isFinite(q) || q < 0) {
      return failure('Распределённая нагрузка не может быть отрицательной.');
    }
    if (q > 0) {
      if (!Number.isFinite(qx1) || !Number.isFinite(qx2) || qx1 < 0 || qx2 > L) {
        return failure(
          `Участок распределённой нагрузки должен лежать в пределах балки: 0 ≤ x1 < x2 ≤ ${fmtNumber(L, 2)} м.`,
        );
      }
      if (qx2 - qx1 <= 1e-9) {
        return failure(
          `Начало участка x1 (${fmtNumber(qx1, 2)} м) должно быть меньше конца x2 (${fmtNumber(qx2, 2)} м).`,
        );
      }
      dists.push({ a: qx1, b: qx2, q });
    }

    const problem: BeamProblem = { length: L, left: leftRaw, right: rightRaw, points, dists };
    const solution = solveBeam(problem);
    if (!solution) {
      return failure(
        'Схема геометрически изменяема (механизм): свободный конец допустим только при жёстком ' +
          'закреплении противоположного конца, иначе нужны две опоры.',
      );
    }

    const { reactions } = solution;
    const notes: string[] = [
      'Расчёт линейно-упругий по методу перемещений (МКЭ стержня с постоянной жёсткостью EI): так считаются и статически определимые, и неопределимые схемы (заделка–шарнир, заделка–заделка).',
      'Эпюра M отложена со стороны растянутых волокон: положительный момент (растянут низ) — вниз от оси, отрицательный (растянут верх) — вверх.',
      'Q положительна, если левая часть балки стремится сдвинуться вверх относительно правой.',
      'Нагрузки положительны вниз; распределённая нагрузка действует на участке от x1 до x2 (вся балка: x1 = 0, x2 = L).',
      'Единицы: силы и реакции — тс, распределённая нагрузка — тс/м, моменты — тс·м (1 тс = 9,81 кН).',
    ];
    if (points.length === 0 && dists.length === 0) {
      notes.unshift('Нагрузки не заданы — эпюры нулевые.');
    }

    const rowsReactions = [
      ...(leftRaw !== 'free'
        ? [{ label: 'Реакция слева RA', value: reactions.rLeft, unit: 'тс', digits: 2, formula: 'вверх +' }]
        : []),
      ...(leftRaw === 'rigid'
        ? [{ label: 'Опорный момент слева MA', value: reactions.mLeft, unit: 'тс·м', digits: 2, formula: 'против часовой +' }]
        : []),
      ...(rightRaw !== 'free'
        ? [{ label: 'Реакция справа RB', value: reactions.rRight, unit: 'тс', digits: 2, formula: 'вверх +' }]
        : []),
      ...(rightRaw === 'rigid'
        ? [{ label: 'Опорный момент справа MB', value: reactions.mRight, unit: 'тс·м', digits: 2, formula: 'против часовой +' }]
        : []),
    ];

    const maxAbsQ = Math.max(Math.abs(solution.maxQ.value), Math.abs(solution.minQ.value));

    const groups: ResultGroup[] = [
      {
        title: 'Результат',
        rows: [
          {
            label: 'Наибольший |M|',
            value: Math.abs(solution.maxAbsM.value),
            unit: 'тс·м',
            formula: `x = ${fmtNumber(solution.maxAbsM.x, 2)} м`,
            emphasis: true,
            digits: 2,
          },
          {
            label: 'Наибольшая |Q|',
            value: maxAbsQ,
            unit: 'тс',
            formula: `x = ${fmtNumber(Math.abs(solution.maxQ.value) >= Math.abs(solution.minQ.value) ? solution.maxQ.x : solution.minQ.x, 2)} м`,
            emphasis: true,
            digits: 2,
          },
        ],
      },
      { title: 'Опорные реакции', rows: rowsReactions },
      {
        title: 'Эпюра M',
        rows: [
          {
            label: 'Mmax (растянут низ)',
            value: solution.maxM.value,
            unit: 'тс·м',
            formula: `x = ${fmtNumber(solution.maxM.x, 2)} м`,
            digits: 2,
          },
          {
            label: 'Mmin (растянут верх)',
            value: solution.minM.value,
            unit: 'тс·м',
            formula: `x = ${fmtNumber(solution.minM.x, 2)} м`,
            digits: 2,
          },
        ],
      },
      {
        title: 'Эпюра Q',
        rows: [
          {
            label: 'Qmax',
            value: solution.maxQ.value,
            unit: 'тс',
            formula: `x = ${fmtNumber(solution.maxQ.x, 2)} м`,
            digits: 2,
          },
          {
            label: 'Qmin',
            value: solution.minQ.value,
            unit: 'тс',
            formula: `x = ${fmtNumber(solution.minQ.x, 2)} м`,
            digits: 2,
          },
        ],
      },
    ];

    return {
      ok: true,
      warnings: [],
      notes,
      groups,
      figures: [
        {
          title: 'Схема балки и эпюры M и Q',
          placement: 'top',
          svg: renderBeamDiagrams(problem, solution),
        },
      ],
    };
  },
};
