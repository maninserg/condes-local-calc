/**
 * Однопролётная балка: опорные реакции и эпюры M и Q при произвольных нагрузках.
 *
 * Закрепления по концам — жёсткое (заделка), шарнирное или свободное.
 * Нагрузки: до трёх сосредоточенных сил, равномерно распределённая по всей длине,
 * от левого края до x1 и от правого края до x2.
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
    'До трёх сосредоточенных сил и равномерно распределённые нагрузки на всю длину, ' +
    'от левого края до x1 и от правого края до x2. Опорные реакции, эпюры M и Q.',
  tolerancePercent: 1,

  params: [
    { id: 'L', label: 'Длина балки L', unit: 'м', kind: 'number', default: 6, min: 0.5, max: 100, step: 0.5 },
    { id: 'left', label: 'Закрепление слева', kind: 'select', default: 'hinged', options: SUPPORT_OPTIONS },
    { id: 'right', label: 'Закрепление справа', kind: 'select', default: 'hinged', options: SUPPORT_OPTIONS },

    { id: 'p1', label: 'Сила P1', unit: 'кН', kind: 'number', default: 10, min: 0, max: 100000, step: 1, hint: '0 — нагрузка не задана' },
    { id: 'x1', label: 'Координата P1 от левой опоры', unit: 'м', kind: 'number', default: 3, min: 0, max: 100, step: 0.1 },

    { id: 'p2', label: 'Сила P2', unit: 'кН', kind: 'number', default: 0, min: 0, max: 100000, step: 1, hint: '0 — нагрузка не задана' },
    { id: 'x2', label: 'Координата P2 от левой опоры', unit: 'м', kind: 'number', default: 2, min: 0, max: 100, step: 0.1 },

    { id: 'p3', label: 'Сила P3', unit: 'кН', kind: 'number', default: 0, min: 0, max: 100000, step: 1, hint: '0 — нагрузка не задана' },
    { id: 'x3', label: 'Координата P3 от левой опоры', unit: 'м', kind: 'number', default: 4, min: 0, max: 100, step: 0.1 },

    { id: 'qFull', label: 'Распределённая нагрузка на всю длину', unit: 'кН/м', kind: 'number', default: 0, min: 0, max: 10000, step: 0.5, hint: '0 — нагрузка не задана' },

    { id: 'qLeft', label: 'Нагрузка от левого края до x1', unit: 'кН/м', kind: 'number', default: 0, min: 0, max: 10000, step: 0.5, hint: '0 — нагрузка не задана' },
    { id: 'xL', label: 'Граница x1 от левой опоры', unit: 'м', kind: 'number', default: 3, min: 0, max: 100, step: 0.1 },

    { id: 'qRight', label: 'Нагрузка от правого края до x2', unit: 'кН/м', kind: 'number', default: 0, min: 0, max: 10000, step: 0.5, hint: '0 — нагрузка не задана' },
    { id: 'xR', label: 'Граница x2 от левой опоры', unit: 'м', kind: 'number', default: 4, min: 0, max: 100, step: 0.1 },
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
    const qFull = toNumber(values, 'qFull');
    const qLeft = toNumber(values, 'qLeft');
    const xL = toNumber(values, 'xL');
    const qRight = toNumber(values, 'qRight');
    const xR = toNumber(values, 'xR');

    if (qFull < 0 || qLeft < 0 || qRight < 0) {
      return failure('Распределённая нагрузка не может быть отрицательной.');
    }
    if (qFull > 0) dists.push({ a: 0, b: L, q: qFull });
    if (qLeft > 0) {
      if (!Number.isFinite(xL) || xL <= 0 || xL > L) {
        return failure(
          `Граница x1 должна быть в пределах балки: 0 < x1 ≤ ${fmtNumber(L, 2)} м, задано ${fmtNumber(xL, 2)} м.`,
        );
      }
      dists.push({ a: 0, b: xL, q: qLeft });
    }
    if (qRight > 0) {
      if (!Number.isFinite(xR) || xR < 0 || xR >= L) {
        return failure(
          `Граница x2 должна быть в пределах балки: 0 ≤ x2 < ${fmtNumber(L, 2)} м, задано ${fmtNumber(xR, 2)} м.`,
        );
      }
      dists.push({ a: xR, b: L, q: qRight });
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
      'Нагрузки положительны вниз; распределённые нагрузки на перекрывающихся участках суммируются.',
    ];
    if (points.length === 0 && dists.length === 0) {
      notes.unshift('Нагрузки не заданы — эпюры нулевые.');
    }

    const rowsReactions = [
      ...(leftRaw !== 'free'
        ? [{ label: 'Реакция слева RA', value: reactions.rLeft, unit: 'кН', digits: 2, formula: 'вверх +' }]
        : []),
      ...(leftRaw === 'rigid'
        ? [{ label: 'Опорный момент слева MA', value: reactions.mLeft, unit: 'кН·м', digits: 2, formula: 'против часовой +' }]
        : []),
      ...(rightRaw !== 'free'
        ? [{ label: 'Реакция справа RB', value: reactions.rRight, unit: 'кН', digits: 2, formula: 'вверх +' }]
        : []),
      ...(rightRaw === 'rigid'
        ? [{ label: 'Опорный момент справа MB', value: reactions.mRight, unit: 'кН·м', digits: 2, formula: 'против часовой +' }]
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
            unit: 'кН·м',
            formula: `x = ${fmtNumber(solution.maxAbsM.x, 2)} м`,
            emphasis: true,
            digits: 2,
          },
          {
            label: 'Наибольшая |Q|',
            value: maxAbsQ,
            unit: 'кН',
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
            unit: 'кН·м',
            formula: `x = ${fmtNumber(solution.maxM.x, 2)} м`,
            digits: 2,
          },
          {
            label: 'Mmin (растянут верх)',
            value: solution.minM.value,
            unit: 'кН·м',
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
            unit: 'кН',
            formula: `x = ${fmtNumber(solution.maxQ.x, 2)} м`,
            digits: 2,
          },
          {
            label: 'Qmin',
            value: solution.minQ.value,
            unit: 'кН',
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
          svg: renderBeamDiagrams(problem, solution),
        },
      ],
    };
  },
};
