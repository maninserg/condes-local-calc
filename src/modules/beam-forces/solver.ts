/**
 * Расчёт однопролётной балки методом перемещений (МКЭ для изгиба).
 *
 * Схема: прямая балка длиной L с закреплениями по концам — жёстким (заделка),
 * шарнирным (вертикальная связь, поворот свободен) или свободным. Нагрузки:
 * несколько сосредоточенных сил и равномерно распределённые нагрузки на участках.
 *
 * Порядок расчёта:
 *  1. балка разбивается на конечные элементы; узлы — концы, точки приложения
 *     сосредоточенных сил и границы распределённых нагрузок;
 *  2. собирается матрица жёсткости стержня (изгиб, EI = 1 — для постоянной
 *     жёсткости перемещения и реакции от EI не зависят);
 *  3. решаются уравнения равновесия; из узловых сил находятся опорные реакции;
 *  4. по реакциям и нагрузкам строятся эпюры Q и M от левого края.
 *
 * Обозначения: силы в кН (вверх +), моменты в кН·м, распределённая нагрузка
 * в кН/м (вниз +), координата x от левого конца в м.
 * Внутренние усилия: Q — поперечная сила, M — изгибающий момент (положителен,
 * когда растянуты нижние волокна).
 */

/** Закрепление конца балки. */
export type Support = 'rigid' | 'hinged' | 'free';

/** Сосредоточенная нагрузка: сила вниз. */
export interface PointLoad {
  /** Координата от левой опоры, м. */
  readonly x: number;
  /** Величина силы, кН (положительна вниз). */
  readonly p: number;
}

/** Равномерно распределённая нагрузка на участке [a, b]. */
export interface DistLoad {
  /** Начало участка, м. */
  readonly a: number;
  /** Конец участка, м. */
  readonly b: number;
  /** Интенсивность, кН/м (положительна вниз). */
  readonly q: number;
}

/** Исходная задача. */
export interface BeamProblem {
  /** Длина балки L, м. */
  readonly length: number;
  /** Закрепление левого конца. */
  readonly left: Support;
  /** Закрепление правого конца. */
  readonly right: Support;
  /** Сосредоточенные нагрузки. */
  readonly points: readonly PointLoad[];
  /** Распределённые нагрузки. */
  readonly dists: readonly DistLoad[];
}

/** Опорные реакции. */
export interface BeamReactions {
  /** Вертикальная реакция слева, кН (вверх +). */
  readonly rLeft: number;
  /** Реактивный момент слева, кН·м (против часовой +); ненулевой при жёстком закреплении. */
  readonly mLeft: number;
  /** Вертикальная реакция справа, кН (вверх +). */
  readonly rRight: number;
  /** Реактивный момент справа, кН·м; ненулевой при жёстком закреплении. */
  readonly mRight: number;
}

/** Точка эпюры. */
export interface BeamDiagramPoint {
  /** Координата x, м. */
  readonly x: number;
  /** Поперечная сила Q, кН. */
  readonly q: number;
  /** Изгибающий момент M, кН·м. */
  readonly m: number;
}

/** Экстремум эпюры. */
export interface BeamExtremum {
  /** Значение, кН·м или кН. */
  readonly value: number;
  /** Координата x, м. */
  readonly x: number;
}

/** Результат расчёта. */
export interface BeamSolution {
  readonly reactions: BeamReactions;
  /** Точки эпюры для отрисовки (с обеих сторон разрывов). */
  readonly samples: readonly BeamDiagramPoint[];
  /** Характерные сечения (концы, нагрузки, границы участков). */
  readonly breakpoints: readonly number[];
  /** Поперечная сила в точке x, кН. */
  readonly qAt: (x: number) => number;
  /** Изгибающий момент в точке x, кН·м. */
  readonly mAt: (x: number) => number;
  /** Максимальный M (+, растянуты нижние волокна). */
  readonly maxM: BeamExtremum;
  /** Минимальный M (−, растянуты верхние волокна). */
  readonly minM: BeamExtremum;
  /** Максимальная Q. */
  readonly maxQ: BeamExtremum;
  /** Минимальная Q. */
  readonly minQ: BeamExtremum;
  /** Наибольший по модулю момент. */
  readonly maxAbsM: BeamExtremum;
}

/** Допуск сравнения координат, м. */
const EPS = 1e-9;

/** Решает систему A·x = b методом Гаусса; null при вырожденной матрице. */
function solveLinear(matrix: number[][], rhs: number[]): number[] | null {
  const n = rhs.length;
  const a = matrix.map((row, i) => [...row, rhs[i] ?? 0]);

  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    for (let row = col + 1; row < n; row += 1) {
      if (Math.abs(a[row]?.[col] ?? 0) > Math.abs(a[pivot]?.[col] ?? 0)) pivot = row;
    }
    const pivotRow = a[pivot];
    const colRow = a[col];
    if (!pivotRow || !colRow) return null;
    if (Math.abs(pivotRow[col] ?? 0) < 1e-12) return null;
    a[pivot] = colRow;
    a[col] = pivotRow;

    const diag = a[col]?.[col] ?? 1;
    for (let row = col + 1; row < n; row += 1) {
      const target = a[row];
      if (!target) continue;
      const factor = (target[col] ?? 0) / diag;
      if (factor === 0) continue;
      for (let j = col; j <= n; j += 1) {
        target[j] = (target[j] ?? 0) - factor * (a[col]?.[j] ?? 0);
      }
    }
  }

  const x = new Array<number>(n).fill(0);
  for (let i = n - 1; i >= 0; i -= 1) {
    const row = a[i];
    if (!row) return null;
    let sum = row[n] ?? 0;
    for (let j = i + 1; j < n; j += 1) sum -= (row[j] ?? 0) * (x[j] ?? 0);
    x[i] = sum / ((row[i] ?? 0) || 1);
  }
  return x;
}

/**
 * Собирает узлы: концы, точки нагрузок, границы распределённых нагрузок.
 * @param problem задача
 */
function buildNodes(problem: BeamProblem): number[] {
  const raw: number[] = [0, problem.length];
  for (const load of problem.points) raw.push(load.x);
  for (const dist of problem.dists) raw.push(dist.a, dist.b);
  const clamped = raw.map((x) => Math.min(problem.length, Math.max(0, x)));
  clamped.sort((p, q) => p - q);
  const nodes: number[] = [];
  for (const x of clamped) {
    const last = nodes[nodes.length - 1];
    if (last === undefined || x - last > EPS) nodes.push(x);
  }
  return nodes;
}

/**
 * Решает балку методом перемещений.
 *
 * @param problem исходная задача
 * @returns решение или null, если схема геометрически изменяема (механизм)
 */
export function solveBeam(problem: BeamProblem): BeamSolution | null {
  const { length: L, left, right } = problem;
  if (!(L > 0)) return null;

  const nodes = buildNodes(problem);
  const count = nodes.length;
  const dofs = count * 2;
  const K: number[][] = Array.from({ length: dofs }, () => new Array<number>(dofs).fill(0));
  const F = new Array<number>(dofs).fill(0);

  // --- сборка матрицы жёсткости и вектора нагрузок ---
  for (let e = 0; e < count - 1; e += 1) {
    const x1 = nodes[e] ?? 0;
    const x2 = nodes[e + 1] ?? 0;
    const le = x2 - x1;
    if (le <= EPS) continue;
    const i1 = 2 * e;
    const i2 = 2 * (e + 1);
    const idx = [i1, i1 + 1, i2, i2 + 1];
    const c = 12 / le ** 3;
    const b = 6 / le ** 2;
    const a = 4 / le;
    const d = 2 / le;
    const ke = [
      [c, b, -c, b],
      [b, a, -b, d],
      [-c, -b, c, -b],
      [b, d, -b, a],
    ];
    for (let r = 0; r < 4; r += 1) {
      for (let col = 0; col < 4; col += 1) {
        const row = idx[r];
        const cl = idx[col];
        if (row === undefined || cl === undefined) continue;
        const rowArr = K[row];
        if (rowArr) rowArr[cl] = (rowArr[cl] ?? 0) + (ke[r]?.[col] ?? 0);
      }
    }

    // равномерная нагрузка на элементе (элемент целиком лежит внутри или вне участка)
    const mid = (x1 + x2) / 2;
    let q = 0;
    for (const dist of problem.dists) {
      if (mid > dist.a + EPS && mid < dist.b - EPS) q += dist.q;
    }
    if (q !== 0) {
      // узловые эквивалентные нагрузки от нагрузки вниз
      const fe = [(-q * le) / 2, (-q * le * le) / 12, (-q * le) / 2, (q * le * le) / 12];
      for (let r = 0; r < 4; r += 1) {
        const row = idx[r];
        if (row !== undefined) F[row] = (F[row] ?? 0) + (fe[r] ?? 0);
      }
    }
  }

  // сосредоточенные силы в узлах
  for (const load of problem.points) {
    const nodeIndex = nodes.findIndex((x) => Math.abs(x - load.x) < 1e-7);
    if (nodeIndex >= 0) F[2 * nodeIndex] = (F[2 * nodeIndex] ?? 0) - load.p;
  }

  // --- граничные условия ---
  const fixed = new Set<number>();
  if (left === 'hinged') fixed.add(0);
  if (left === 'rigid') {
    fixed.add(0);
    fixed.add(1);
  }
  if (right === 'hinged') fixed.add(dofs - 2);
  if (right === 'rigid') {
    fixed.add(dofs - 2);
    fixed.add(dofs - 1);
  }

  const free: number[] = [];
  for (let i = 0; i < dofs; i += 1) if (!fixed.has(i)) free.push(i);

  // Все степени свободы закреплены (например, заделка–заделка одним элементом):
  // перемещения нулевые, реакции равны узловым силам с обратным знаком.
  const u = new Array<number>(dofs).fill(0);
  if (free.length > 0) {
    const Kff = free.map((r) => free.map((c) => K[r]?.[c] ?? 0));
    const Ff = free.map((r) => F[r] ?? 0);
    const uf = solveLinear(Kff, Ff);
    if (!uf) return null;
    free.forEach((dof, i) => {
      u[dof] = uf[i] ?? 0;
    });
  }

  // реакции: R = K·u − F в закреплённых степенях свободы
  const reaction = (dof: number): number => {
    let sum = 0;
    const row = K[dof];
    if (row) for (let j = 0; j < dofs; j += 1) sum += (row[j] ?? 0) * (u[j] ?? 0);
    return sum - (F[dof] ?? 0);
  };

  const rLeft = left === 'free' ? 0 : reaction(0);
  const mLeft = left === 'rigid' ? reaction(1) : 0;
  const rRight = right === 'free' ? 0 : reaction(dofs - 2);
  const mRight = right === 'rigid' ? reaction(dofs - 1) : 0;

  const reactions: BeamReactions = { rLeft, mLeft, rRight, mRight };

  // --- функции внутренних усилий ---
  const qAt = (x: number): number => {
    let q = rLeft;
    for (const load of problem.points) if (load.x < x - EPS) q -= load.p;
    for (const dist of problem.dists) {
      const len = Math.max(0, Math.min(x, dist.b) - dist.a);
      if (len > 0) q -= dist.q * len;
    }
    return q;
  };

  const mAt = (x: number): number => {
    let m = -mLeft + rLeft * x;
    for (const load of problem.points) if (load.x < x - EPS) m -= load.p * (x - load.x);
    for (const dist of problem.dists) {
      if (x <= dist.a) continue;
      let term = (x - dist.a) ** 2 / 2;
      if (x > dist.b) term -= (x - dist.b) ** 2 / 2;
      m -= dist.q * term;
    }
    return m;
  };

  // --- точки эпюры ---
  const breaks = [...nodes];
  const samples: BeamDiagramPoint[] = [];
  const pushSample = (x: number): void => {
    samples.push({ x, q: qAt(x), m: mAt(x) });
  };
  const jump = Math.max(1e-7, L * 1e-9);
  for (let i = 0; i < breaks.length; i += 1) {
    const x = breaks[i] ?? 0;
    if (i > 0) {
      const xPrev = breaks[i - 1] ?? 0;
      const steps = 24;
      for (let s = 1; s < steps; s += 1) pushSample(xPrev + ((x - xPrev) * s) / steps);
    }
    pushSample(Math.max(0, x - jump));
    pushSample(x);
    pushSample(Math.min(L, x + jump));
  }
  samples.sort((p, q) => p.x - q.x);

  // --- экстремумы ---
  const ext = (pick: (p: BeamDiagramPoint) => number, sign: 1 | -1): BeamExtremum => {
    let best = { value: sign > 0 ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY, x: 0 };
    for (const pt of samples) {
      const v = pick(pt);
      if (sign > 0 ? v > best.value : v < best.value) best = { value: v, x: pt.x };
    }
    if (!Number.isFinite(best.value)) best = { value: 0, x: 0 };
    return best;
  };
  let maxM = ext((p) => p.m, 1);
  let minM = ext((p) => p.m, -1);
  const maxQ = ext((p) => p.q, 1);
  const minQ = ext((p) => p.q, -1);

  // экстремум момента внутри пролёта — там, где Q = 0
  for (let i = 0; i < breaks.length - 1; i += 1) {
    const a = breaks[i] ?? 0;
    const b = breaks[i + 1] ?? 0;
    if (b - a < EPS) continue;
    const mid = (a + b) / 2;
    let qInt = 0;
    for (const dist of problem.dists) if (mid > dist.a && mid < dist.b) qInt += dist.q;
    if (qInt <= 0) continue;
    const qa = qAt(a + jump);
    const x0 = a + qa / qInt;
    if (x0 > a + EPS && x0 < b - EPS) {
      const m0 = mAt(x0);
      if (m0 > maxM.value) maxM = { value: m0, x: x0 };
      if (m0 < minM.value) minM = { value: m0, x: x0 };
    }
  }

  const maxAbsM: BeamExtremum =
    Math.abs(maxM.value) >= Math.abs(minM.value)
      ? { value: Math.abs(maxM.value), x: maxM.x }
      : { value: Math.abs(minM.value), x: minM.x };

  return {
    reactions,
    samples,
    breakpoints: breaks,
    qAt,
    mAt,
    maxM,
    minM,
    maxQ,
    minQ,
    maxAbsM,
  };
}
