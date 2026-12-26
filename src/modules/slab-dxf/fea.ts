/**
 * МКЭ плиты перекрытия на нерегулярной треугольной сетке:
 * тонкая плита Кирхгофа, 3-узловой элемент Морли (DOF: w в вершинах и
 * нормальный поворот ∂w/∂n в серединах сторон).
 *
 * Колонны — точечное w = 0 в центре; пилоны и стены — w = 0 в узлах внутри
 * контура (обрезается плитой автоматически); прогибы при E = 0,2·Eb,
 * моменты в тс·м/м.
 */

import type { DxfLineLoad, DxfPointLoad, ParsedSlabDxf, Pt } from './dxf';
import { pointInOrOn, pointInPolygon } from './dxf';
import { buildSlabMesh } from './mesh';

export const TF_TO_KN = 9.80665;
const KNM_TO_TM = 1 / TF_TO_KN;

export interface FeaOptions {
  readonly thicknessMm: number;
  /** Модуль деформации для плиты (с коэффициентом для плит), МПа. */
  readonly eMpa: number;
  readonly nu: number;
  /** Максимальный размер стороны КЭ, мм. */
  readonly meshStepMm: number;
  /** Нагрузка в точке (x, y в мм), тс/м². */
  readonly qAt: (xMm: number, yMm: number) => number;
  /** Расчётные или нормативные сосредоточенные/линейные нагрузки. */
  readonly loadMode?: 'design' | 'norm';
}

export interface FeaCell {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
  readonly cx: number;
  readonly cy: number;
  /** Вершины треугольника в мм (для карт). */
  readonly pts?: readonly Pt[];
  /** Прогиб в центре (среднее вершин), мм. */
  readonly w: number;
  /** Изгибающие моменты, тс·м/м. */
  readonly mx: number;
  readonly my: number;
  readonly mxy: number;
  /** Нагрузка на элемент, тс/м². */
  readonly q: number;
  /** Ячейка попадает в контур балки — армирование плиты здесь не подбирается. */
  readonly inBeam?: boolean;
}

export interface FeaStats {
  readonly nodes: number;
  readonly elements: number;
  readonly fixedNodes: number;
  readonly iterations: number;
  readonly residual: number;
  readonly totalLoadKN: number;
  readonly sumReactionsKN: number;
  readonly equilibriumErrorPercent: number;
  readonly maxDeflectionMm: number;
  readonly minDeflectionMm: number;
  readonly maxMx: number;
  readonly minMx: number;
  readonly maxMy: number;
  readonly minMy: number;
  readonly maxElementSizeMm: number;
  readonly minElementSizeMm: number;
}

export interface FeaMesh {
  readonly nodesMm: readonly Pt[];
  readonly triangles: readonly [number, number, number][];
  readonly maxEdgeMm: number;
  readonly minEdgeMm: number;
  readonly areaM2: number;
}

export interface FeaSolution {
  readonly cells: readonly FeaCell[];
  readonly stats: FeaStats;
  readonly mesh: FeaMesh;
}

interface PlateProps {
  readonly D: number;
  readonly Db: [number, number, number, number, number, number, number, number, number];
}

function plateProps(eMpa: number, thicknessMm: number, nu: number): PlateProps {
  const hM = thicknessMm / 1000;
  const eKpa = eMpa * 1000; // кН/м²
  const D = (eKpa * hM ** 3) / (12 * (1 - nu * nu));
  return {
    D,
    Db: [D, D * nu, 0, D * nu, D, 0, 0, 0, (D * (1 - nu)) / 2],
  };
}

function orient(a: Pt, b: Pt, c: Pt): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

/** Обращение матрицы 6×6 методом Гаусса с выбором главного элемента. */
function invert6(m: number[][]): number[][] | null {
  const n = 6;
  const a: number[][] = m.map((row, i) => [...row, ...Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))]);
  for (let col = 0; col < n; col += 1) {
    let pivot = col;
    for (let r = col + 1; r < n; r += 1) {
      if (Math.abs(a[r]?.[col] ?? 0) > Math.abs(a[pivot]?.[col] ?? 0)) pivot = r;
    }
    const row = a[pivot];
    if (!row || Math.abs(row[col] ?? 0) < 1e-14) return null;
    if (pivot !== col) {
      const tmp = a[col];
      a[col] = row;
      a[pivot] = tmp ?? [];
    }
    const pivotRow = a[col]!;
    const div = pivotRow[col] ?? 1;
    for (let j = 0; j < 2 * n; j += 1) pivotRow[j] = (pivotRow[j] ?? 0) / div;
    for (let r = 0; r < n; r += 1) {
      if (r === col) continue;
      const cur = a[r]!;
      const factor = cur[col] ?? 0;
      if (Math.abs(factor) < 1e-18) continue;
      for (let j = 0; j < 2 * n; j += 1) cur[j] = (cur[j] ?? 0) - factor * (pivotRow[j] ?? 0);
    }
  }
  return a.map((row) => row.slice(n));
}

interface MorleyElement {
  readonly tri: [number, number, number];
  readonly localDofs: [number, number, number, number, number, number];
  readonly B: number[][];
  readonly Ke: number[][];
  readonly Db: readonly number[];
  readonly loadShape: number[];
  readonly area: number;
  /** Значения функций формы w в точке (мм); null — точка вне элемента. */
  readonly shapeAt: (xMm: number, yMm: number) => number[] | null;
}

/** Строит матрицы элемента Морли для треугольника с глобальными нормалями сторон. */
function buildMorleyElement(
  pointsM: readonly Pt[],
  tri: [number, number, number],
  edgeDofs: [number, number, number],
  Db: readonly number[],
): MorleyElement | null {
  const p0 = pointsM[tri[0]];
  const p1 = pointsM[tri[1]];
  const p2 = pointsM[tri[2]];
  if (!p0 || !p1 || !p2) return null;
  const area = orient(p0, p1, p2) / 2;
  if (!(area > 1e-10)) return null;
  const L = Math.sqrt(area);
  const cx = (p0[0] + p1[0] + p2[0]) / 3;
  const cy = (p0[1] + p1[1] + p2[1]) / 3;
  const local = [p0, p1, p2].map((p): Pt => [(p[0] - cx) / L, (p[1] - cy) / L]);
  const V = (X: number, Y: number): number[] => [1, X, Y, X * X, X * Y, Y * Y];
  const dVx = (X: number, Y: number): number[] => [0, 1, 0, 2 * X, Y, 0];
  const dVy = (X: number, Y: number): number[] => [0, 0, 1, 0, X, 2 * Y];

  const C: number[][] = [];
  // 3 значения w в вершинах
  for (const p of local) C.push(V(p[0], p[1]));
  // 3 нормальных производных в серединах сторон
  const edgeLocal: [number, number][] = [
    [0, 1],
    [1, 2],
    [2, 0],
  ];
  for (let e = 0; e < 3; e += 1) {
    const pair = edgeLocal[e]!;
    const ia = pair[0] ?? 0;
    const ib = pair[1] ?? 0;
    const a = local[ia]!;
    const b = local[ib]!;
    const mid: Pt = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    const ga = pointsM[tri[ia] ?? 0]!;
    const gb = pointsM[tri[ib] ?? 0]!;
    const g0 = tri[ia] ?? 0;
    const g1 = tri[ib] ?? 0;
    const dx = gb[0] - ga[0];
    const dy = gb[1] - ga[1];
    const len = Math.hypot(dx, dy) || 1;
    // каноническое направление стороны — от узла с меньшим глобальным id
    const sign = g0 < g1 ? 1 : -1;
    const nx = (-dy / len) * sign;
    const ny = (dx / len) * sign;
    const vx = dVx(mid[0], mid[1]);
    const vy = dVy(mid[0], mid[1]);
    C.push(vx.map((v, k) => ((v * nx + (vy[k] ?? 0) * ny) / L)));
  }
  const Cinv = invert6(C);
  if (!Cinv) return null;

  // κ = [-w_xx, -w_yy, -2w_xy] в физических координатах
  const Kc: number[][] = [
    [0, 0, 0, -2 / (L * L), 0, 0],
    [0, 0, 0, 0, 0, -2 / (L * L)],
    [0, 0, 0, 0, -2 / (L * L), 0],
  ];
  const B: number[][] = Kc.map((row) => {
    const out = new Array<number>(6).fill(0);
    for (let j = 0; j < 6; j += 1) {
      let s = 0;
      for (let k = 0; k < 6; k += 1) s += (row[k] ?? 0) * (Cinv[k]?.[j] ?? 0);
      out[j] = s;
    }
    return out;
  });
  // K = A · Bᵀ Db B
  const DB = new Array<number>(3 * 6).fill(0);
  for (let r = 0; r < 3; r += 1) {
    for (let c = 0; c < 6; c += 1) {
      let s = 0;
      for (let k = 0; k < 3; k += 1) s += (Db[r * 3 + k] ?? 0) * (B[k]?.[c] ?? 0);
      DB[r * 6 + c] = s;
    }
  }
  const Ke: number[][] = Array.from({ length: 6 }, () => new Array<number>(6).fill(0));
  for (let r = 0; r < 6; r += 1) {
    for (let c = 0; c < 6; c += 1) {
      let s = 0;
      for (let k = 0; k < 3; k += 1) s += (B[k]?.[r] ?? 0) * (DB[k * 6 + c] ?? 0);
      Ke[r]![c] = s * area;
    }
  }
  // эквивалентные узловые нагрузки: ∫ N dA (3-точечная квадратура)
  const bary: [number, number, number][] = [
    [2 / 3, 1 / 6, 1 / 6],
    [1 / 6, 2 / 3, 1 / 6],
    [1 / 6, 1 / 6, 2 / 3],
  ];
  const loadShape = new Array<number>(6).fill(0);
  for (const [b0, b1, b2] of bary) {
    const X = (local[0]?.[0] ?? 0) * b0 + (local[1]?.[0] ?? 0) * b1 + (local[2]?.[0] ?? 0) * b2;
    const Y = (local[0]?.[1] ?? 0) * b0 + (local[1]?.[1] ?? 0) * b1 + (local[2]?.[1] ?? 0) * b2;
    const phi = V(X, Y);
    for (let j = 0; j < 6; j += 1) {
      let s = 0;
      for (let k = 0; k < 6; k += 1) s += (phi[k] ?? 0) * (Cinv[k]?.[j] ?? 0);
      loadShape[j] = (loadShape[j] ?? 0) + (area / 3) * s;
    }
  }
  const shapeAt = (xMm: number, yMm: number): number[] | null => {
    const x = xMm / 1000;
    const y = yMm / 1000;
    const denom = orient(p0, p1, p2);
    if (Math.abs(denom) < 1e-14) return null;
    const P: Pt = [x, y];
    const w0 = orient(P, p1, p2) / denom;
    const w1 = orient(p0, P, p2) / denom;
    const w2 = orient(p0, p1, P) / denom;
    if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) return null;
    const X = (x - cx) / L;
    const Y = (y - cy) / L;
    const phi = V(X, Y);
    const out = new Array<number>(6).fill(0);
    for (let j = 0; j < 6; j += 1) {
      let s = 0;
      for (let k = 0; k < 6; k += 1) s += (phi[k] ?? 0) * (Cinv[k]?.[j] ?? 0);
      out[j] = s;
    }
    return out;
  };
  return {
    tri,
    localDofs: [tri[0], tri[1], tri[2], edgeDofs[0], edgeDofs[1], edgeDofs[2]],
    B,
    Ke,
    Db,
    loadShape,
    area,
    shapeAt,
  };
}

interface Csr {
  readonly rowPtr: Int32Array;
  readonly cols: Int32Array;
  readonly vals: Float64Array;
  readonly diag: Float64Array;
}

function buildCsr(rows: Map<number, number>[], n: number): Csr {
  let nnz = 0;
  for (const row of rows) nnz += row.size;
  const rowPtr = new Int32Array(n + 1);
  const cols = new Int32Array(nnz);
  const vals = new Float64Array(nnz);
  const diag = new Float64Array(n);
  let pos = 0;
  for (let i = 0; i < n; i += 1) {
    rowPtr[i] = pos;
    const row = rows[i];
    if (!row) continue;
    for (const [c, v] of row) {
      cols[pos] = c;
      vals[pos] = v;
      if (c === i) diag[i] = v;
      pos += 1;
    }
  }
  rowPtr[n] = pos;
  return { rowPtr, cols, vals, diag };
}

function matvec(csr: Csr, x: Float64Array): Float64Array {
  const n = csr.diag.length;
  const y = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    let s = 0;
    for (let p = csr.rowPtr[i] ?? 0; p < (csr.rowPtr[i + 1] ?? 0); p += 1) {
      const c = csr.cols[p] ?? 0;
      s += (csr.vals[p] ?? 0) * (x[c] ?? 0);
    }
    y[i] = s;
  }
  return y;
}

function dot(a: Float64Array, b: Float64Array): number {
  let s = 0;
  for (let i = 0; i < a.length; i += 1) s += (a[i] ?? 0) * (b[i] ?? 0);
  return s;
}

function solvePcg(csr: Csr, rhs: Float64Array): { x: Float64Array; iterations: number; residual: number } {
  const n = rhs.length;
  const x = new Float64Array(n);
  const r = new Float64Array(rhs);
  const z = new Float64Array(n);
  const p = new Float64Array(n);
  const bnorm = Math.sqrt(dot(rhs, rhs));
  if (bnorm < 1e-30) return { x, iterations: 0, residual: 0 };
  for (let i = 0; i < n; i += 1) z[i] = (r[i] ?? 0) / ((csr.diag[i] ?? 1) || 1);
  p.set(z);
  let rz = dot(r, z);
  let iter = 0;
  for (; iter < 8000; iter += 1) {
    const Ap = matvec(csr, p);
    const pAp = dot(p, Ap);
    if (!(pAp > 0)) break;
    const alpha = rz / pAp;
    for (let i = 0; i < n; i += 1) {
      x[i] = (x[i] ?? 0) + alpha * (p[i] ?? 0);
      r[i] = (r[i] ?? 0) - alpha * (Ap[i] ?? 0);
    }
    const rnorm = Math.sqrt(dot(r, r));
    if (rnorm <= 1e-7 * bnorm) {
      iter += 1;
      break;
    }
    for (let i = 0; i < n; i += 1) z[i] = (r[i] ?? 0) / ((csr.diag[i] ?? 1) || 1);
    const rzNew = dot(r, z);
    const beta = rzNew / rz;
    for (let i = 0; i < n; i += 1) p[i] = (z[i] ?? 0) + beta * (p[i] ?? 0);
    rz = rzNew;
  }
  return { x, iterations: iter, residual: Math.sqrt(dot(r, r)) / bnorm };
}

interface MeshSolveOptions {
  readonly thicknessMm: number;
  readonly eMpa: number;
  readonly nu: number;
  readonly nodesM: readonly Pt[];
  readonly triangles: readonly [number, number, number][];
  readonly qAt: (xMm: number, yMm: number) => number;
  readonly isFixedW: (xMm: number, yMm: number) => boolean;
  readonly mesh: FeaMesh;
  readonly pointLoads?: readonly DxfPointLoad[];
  readonly lineLoads?: readonly DxfLineLoad[];
  readonly loadMode?: 'design' | 'norm';
  /** Толщина плиты в точке (мм): в контуре балки — с учётом высоты балки. */
  readonly thicknessAt?: (xMm: number, yMm: number) => number;
  /** true — точка находится в контуре балки. */
  readonly inBeamAt?: (xMm: number, yMm: number) => boolean;
}

/** Решает плиту на заданной треугольной сетке элементом Морли. */
function solveTriangleMesh(opts: MeshSolveOptions): FeaSolution {
  const {
    nodesM,
    triangles,
    thicknessMm,
    eMpa,
    nu,
    qAt,
    isFixedW,
    mesh,
    pointLoads = [],
    lineLoads = [],
    loadMode = 'design',
    thicknessAt,
    inBeamAt,
  } = opts;
  const propsCache = new Map<number, PlateProps>();
  const propsFor = (hMm: number): PlateProps => {
    const cached = propsCache.get(hMm);
    if (cached) return cached;
    const next = plateProps(eMpa, hMm, nu);
    propsCache.set(hMm, next);
    return next;
  };
  const nNodes = nodesM.length;
  const nodeFixed = new Uint8Array(nNodes);
  let fixedNodes = 0;
  for (let i = 0; i < nNodes; i += 1) {
    const p = nodesM[i];
    if (!p) continue;
    if (isFixedW(p[0] * 1000, p[1] * 1000)) {
      nodeFixed[i] = 1;
      fixedNodes += 1;
    }
  }
  if (fixedNodes === 0) throw new Error('Нет закреплённых узлов: проверьте слои опор и положение плиты.');

  // Рёбра → глобальные DOF нормальных поворотов
  const edgeMap = new Map<string, number>();
  const triEdges: [number, number, number][] = [];
  const edgeIds: number[] = [];
  for (const t of triangles) {
    const ids: [number, number, number] = [0, 0, 0];
    const pairs: [number, number][] = [
      [t[0], t[1]],
      [t[1], t[2]],
      [t[2], t[0]],
    ];
    for (let e = 0; e < 3; e += 1) {
      const [a, b] = pairs[e]!;
      const key = a < b ? `${a},${b}` : `${b},${a}`;
      let id = edgeMap.get(key);
      if (id === undefined) {
        id = edgeIds.length;
        edgeMap.set(key, id);
        edgeIds.push(id);
      }
      ids[e] = nNodes + id;
    }
    triEdges.push(ids);
  }
  const nDofFull = nNodes + edgeIds.length;
  const fixed = new Uint8Array(nDofFull);
  for (let i = 0; i < nNodes; i += 1) if (nodeFixed[i]) fixed[i] = 1;

  const dofMap = new Int32Array(nDofFull).fill(-1);
  let nUnknown = 0;
  for (let d = 0; d < nDofFull; d += 1) if (!fixed[d]) dofMap[d] = nUnknown++;
  const rows: Map<number, number>[] = Array.from({ length: nUnknown }, () => new Map<number, number>());
  const rhs = new Float64Array(nUnknown);
  const elements: MorleyElement[] = [];
  let totalLoadKN = 0;

  for (let ti = 0; ti < triangles.length; ti += 1) {
    const tri = triangles[ti]!;
    const edges = triEdges[ti]!;
    const p0 = nodesM[tri[0]]!;
    const p1 = nodesM[tri[1]]!;
    const p2 = nodesM[tri[2]]!;
    const cx = ((p0[0] + p1[0] + p2[0]) / 3) * 1000;
    const cy = ((p0[1] + p1[1] + p2[1]) / 3) * 1000;
    const elThickness = thicknessAt ? thicknessAt(cx, cy) : thicknessMm;
    const elProps = propsFor(elThickness);
    const el = buildMorleyElement(nodesM, tri, edges, elProps.Db);
    if (!el) continue;
    const q = qAt(cx, cy) * TF_TO_KN; // кН/м²
    totalLoadKN += q * el.area;
    el.loadShape.forEach((shapeInt, j) => {
      const f = q * shapeInt;
      const uRow = dofMap[el.localDofs[j] ?? 0] ?? -1;
      if (uRow >= 0) rhs[uRow] = (rhs[uRow] ?? 0) + f;
    });
    elements.push(el);
    for (let r = 0; r < 6; r += 1) {
      const uRow = dofMap[el.localDofs[r] ?? 0] ?? -1;
      if (uRow < 0) continue;
      const row = rows[uRow];
      if (!row) continue;
      for (let c = 0; c < 6; c += 1) {
        const uCol = dofMap[el.localDofs[c] ?? 0] ?? -1;
        if (uCol >= 0) row.set(uCol, (row.get(uCol) ?? 0) + (el.Ke[r]?.[c] ?? 0));
      }
    }
  }
  // сосредоточенные и линейные нагрузки: распределение по функциям формы КЭ
  const vertexExternal = new Float64Array(nNodes);
  const applyToElement = (el: MorleyElement, shape: readonly number[], forceKN: number): void => {
    for (let j = 0; j < 6; j += 1) {
      const f = forceKN * (shape[j] ?? 0);
      if (f === 0) continue;
      const gDof = el.localDofs[j] ?? -1;
      const uRow = dofMap[gDof] ?? -1;
      if (uRow >= 0) {
        rhs[uRow] = (rhs[uRow] ?? 0) + f;
      } else if (j < 3) {
        const node = el.tri[j] ?? 0;
        if (nodeFixed[node]) vertexExternal[node] = (vertexExternal[node] ?? 0) + f;
      }
    }
  };
  const findElement = (xMm: number, yMm: number): { el: MorleyElement; shape: number[] } | null => {
    for (const el of elements) {
      const shape = el.shapeAt(xMm, yMm);
      if (shape) return { el, shape };
    }
    return null;
  };
  const nearestNodeForce = (xMm: number, yMm: number, forceKN: number): void => {
    let best = -1;
    let bestD = Infinity;
    const xm = xMm / 1000;
    const ym = yMm / 1000;
    for (let i = 0; i < nNodes; i += 1) {
      const p = nodesM[i];
      if (!p) continue;
      const dist2 = (p[0] - xm) ** 2 + (p[1] - ym) ** 2;
      if (dist2 < bestD) {
        bestD = dist2;
        best = i;
      }
    }
    if (best < 0) return;
    if (nodeFixed[best]) {
      vertexExternal[best] = (vertexExternal[best] ?? 0) + forceKN;
      return;
    }
    const uRow = dofMap[best] ?? -1;
    if (uRow >= 0) rhs[uRow] = (rhs[uRow] ?? 0) + forceKN;
  };
  for (const load of pointLoads) {
    const value = loadMode === 'norm' ? load.fNorm : load.fDesign;
    const forceKN = value * TF_TO_KN;
    if (!(forceKN > 0)) continue;
    const found = findElement(load.point[0], load.point[1]);
    if (found) applyToElement(found.el, found.shape, forceKN);
    else nearestNodeForce(load.point[0], load.point[1], forceKN);
    totalLoadKN += forceKN;
  }
  for (const load of lineLoads) {
    const value = loadMode === 'norm' ? load.qNorm : load.qDesign;
    const qKNPerM = value * TF_TO_KN;
    if (!(qKNPerM > 0)) continue;
    const pts = load.closed ? [...load.pts, load.pts[0]!] : load.pts;
    for (let s = 0; s < pts.length - 1; s += 1) {
      const a = pts[s];
      const b = pts[s + 1];
      if (!a || !b) continue;
      const lenMm = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (lenMm < 1e-6) continue;
      const pieces = Math.max(1, Math.ceil(lenMm / 250));
      const dsM = lenMm / pieces / 1000;
      for (let k = 0; k < pieces; k += 1) {
        const t = (k + 0.5) / pieces;
        const xMm = a[0] + (b[0] - a[0]) * t;
        const yMm = a[1] + (b[1] - a[1]) * t;
        const found = findElement(xMm, yMm);
        if (!found) continue;
        const forceKN = qKNPerM * dsM;
        applyToElement(found.el, found.shape, forceKN);
        totalLoadKN += forceKN;
      }
    }
  }
  const csr = buildCsr(rows, nUnknown);
  const solved = solvePcg(csr, rhs);
  const d = new Float64Array(nDofFull);
  for (let g = 0; g < nDofFull; g += 1) {
    const u = dofMap[g] ?? -1;
    if (u >= 0) d[g] = solved.x[u] ?? 0;
  }

  let maxW = -Infinity;
  let minW = Infinity;
  for (let i = 0; i < nNodes; i += 1) {
    const w = (d[i] ?? 0) * 1000;
    if (w > maxW) maxW = w;
    if (w < minW) minW = w;
  }

  const cells: FeaCell[] = [];
  let maxMx = -Infinity;
  let minMx = Infinity;
  let maxMy = -Infinity;
  let minMy = Infinity;
  const qByElement: number[] = [];
  for (const el of elements) {
    const tri = el.tri;
    const p0 = nodesM[tri[0]]!;
    const p1 = nodesM[tri[1]]!;
    const p2 = nodesM[tri[2]]!;
    const cx = ((p0[0] + p1[0] + p2[0]) / 3) * 1000;
    const cy = ((p0[1] + p1[1] + p2[1]) / 3) * 1000;
    const dLoc = el.localDofs.map((g) => d[g] ?? 0);
    const kappa = [0, 0, 0];
    for (let r = 0; r < 3; r += 1) {
      let s = 0;
      for (let c = 0; c < 6; c += 1) s += (el.B[r]?.[c] ?? 0) * (dLoc[c] ?? 0);
      kappa[r] = s;
    }
    const mx = ((el.Db[0] ?? 0) * (kappa[0] ?? 0) + (el.Db[1] ?? 0) * (kappa[1] ?? 0)) * KNM_TO_TM;
    const my = ((el.Db[3] ?? 0) * (kappa[0] ?? 0) + (el.Db[4] ?? 0) * (kappa[1] ?? 0)) * KNM_TO_TM;
    const mxy = ((el.Db[8] ?? 0) * (kappa[2] ?? 0)) * KNM_TO_TM;
    const wAvg = ((d[tri[0]] ?? 0) + (d[tri[1]] ?? 0) + (d[tri[2]] ?? 0)) * (1000 / 3);
    const qTfm2 = qAt(cx, cy);
    const inBeam = inBeamAt ? inBeamAt(cx, cy) : false;
    qByElement.push(qTfm2);
    const xs = [p0[0], p1[0], p2[0]];
    const ys = [p0[1], p1[1], p2[1]];
    cells.push({
      x0: Math.min(...xs) * 1000,
      x1: Math.max(...xs) * 1000,
      y0: Math.min(...ys) * 1000,
      y1: Math.max(...ys) * 1000,
      cx,
      cy,
      pts: [
        [p0[0] * 1000, p0[1] * 1000],
        [p1[0] * 1000, p1[1] * 1000],
        [p2[0] * 1000, p2[1] * 1000],
      ],
      w: wAvg,
      mx,
      my,
      mxy,
      q: qTfm2,
      inBeam,
    });
    // моменты плиты в контурах балок не учитываются
    if (!inBeam) {
      if (mx > maxMx) maxMx = mx;
      if (mx < minMx) minMx = mx;
      if (my > maxMy) maxMy = my;
      if (my < minMy) minMy = my;
    }
  }
  if (!Number.isFinite(maxMx)) maxMx = 0;
  if (!Number.isFinite(minMx)) minMx = 0;
  if (!Number.isFinite(maxMy)) maxMy = 0;
  if (!Number.isFinite(minMy)) minMy = 0;

  // реакции по закреплённым w-вершинам
  let reactionSum = 0;
  elements.forEach((el, idx) => {
    const dLoc = el.localDofs.map((g) => d[g] ?? 0);
    const q = (qByElement[idx] ?? 0) * TF_TO_KN;
    for (let i = 0; i < 3; i += 1) {
      const node = el.tri[i] ?? 0;
      if (!nodeFixed[node]) continue;
      let fInt = 0;
      for (let c = 0; c < 6; c += 1) fInt += (el.Ke[i]?.[c] ?? 0) * (dLoc[c] ?? 0);
      const fExt = q * (el.loadShape[i] ?? 0) + (vertexExternal[node] ?? 0);
      reactionSum += fInt - fExt;
    }
  });

  return {
    cells,
    mesh,
    stats: {
      nodes: nNodes,
      elements: cells.length,
      fixedNodes,
      iterations: solved.iterations,
      residual: solved.residual,
      totalLoadKN,
      sumReactionsKN: -reactionSum,
      equilibriumErrorPercent:
        totalLoadKN > 0 ? (Math.abs(-reactionSum - totalLoadKN) / totalLoadKN) * 100 : 0,
      maxDeflectionMm: maxW,
      minDeflectionMm: minW,
      maxMx,
      minMx,
      maxMy,
      minMy,
      maxElementSizeMm: mesh.maxEdgeMm,
      minElementSizeMm: mesh.minEdgeMm,
    },
  };
}

/**
 * Решает плиту МКЭ на нерегулярной треугольной сетке.
 * @param model геометрия и опоры из DXF
 * @param options параметры и функция нагрузки (тс/м²)
 */
export function solveSlabFea(model: ParsedSlabDxf, options: FeaOptions): FeaSolution {
  const meshRaw = buildSlabMesh(model, options.meshStepMm);
  const nodesMm: Pt[] = meshRaw.nodesM.map((p) => [p[0] * 1000, p[1] * 1000]);
  const mesh: FeaMesh = {
    nodesMm,
    triangles: meshRaw.triangles,
    maxEdgeMm: meshRaw.maxEdgeMm,
    minEdgeMm: meshRaw.minEdgeMm,
    areaM2: meshRaw.areaM2,
  };
  const columnM = model.columns.map((c) => [c.centroid[0] / 1000, c.centroid[1] / 1000] as Pt);
  const supportAreaM = [...model.pylons, ...model.walls].map((s) => ({
    pts: s.pts.map((p) => [p[0] / 1000, p[1] / 1000] as Pt),
  }));
  const isFixedW = (xMm: number, yMm: number): boolean => {
    const xm = xMm / 1000;
    const ym = yMm / 1000;
    for (const [cx, cy] of columnM) {
      if (Math.hypot(xm - cx, ym - cy) <= 0.001) return true;
    }
    for (const s of supportAreaM) {
      if (pointInOrOn(xm, ym, s.pts, 0.0001)) return true;
    }
    return false;
  };

  const thicknessAt =
    model.beams.length === 0
      ? undefined
      : (xMm: number, yMm: number): number => {
          let hMm = options.thicknessMm;
          for (const beam of model.beams) {
            if (beam.heightMm > hMm && pointInPolygon(xMm, yMm, beam.polygon.pts)) {
              hMm = beam.heightMm;
            }
          }
          return hMm;
        };
  const inBeamAt =
    model.beams.length === 0
      ? undefined
      : (xMm: number, yMm: number): boolean =>
          model.beams.some((beam) => pointInPolygon(xMm, yMm, beam.polygon.pts));

  return solveTriangleMesh({
    thicknessMm: options.thicknessMm,
    eMpa: options.eMpa,
    nu: options.nu,
    nodesM: meshRaw.nodesM,
    triangles: meshRaw.triangles,
    qAt: options.qAt,
    isFixedW,
    mesh,
    pointLoads: model.pointLoads,
    lineLoads: model.lineLoads,
    loadMode: options.loadMode ?? 'design',
    thicknessAt,
    inBeamAt,
  });
}

/** Самопроверка элемента Морли на квадратной шарнирно опёртой плите 4×4 м. */
export function plateFeSelfTest(): { analyticMm: number; numericMm: number; ratio: number; elements: number } {
  const L = 4;
  const n = 12;
  const points: Pt[] = [];
  for (let j = 0; j <= n; j += 1) {
    for (let i = 0; i <= n; i += 1) points.push([(L * i) / n, (L * j) / n]);
  }
  const triangles: [number, number, number][] = [];
  for (let j = 0; j < n; j += 1) {
    for (let i = 0; i < n; i += 1) {
      const a = j * (n + 1) + i;
      const b = a + 1;
      const c = a + n + 1;
      const d = c + 1;
      triangles.push([a, b, d], [a, d, c]);
    }
  }
  const q = 10;
  const mesh: FeaMesh = {
    nodesMm: points.map((p) => [p[0] * 1000, p[1] * 1000]),
    triangles,
    maxEdgeMm: (L / n) * Math.sqrt(2) * 1000,
    minEdgeMm: (L / n) * 1000,
    areaM2: L * L,
  };
  const sol = solveTriangleMesh({
    thicknessMm: 200,
    eMpa: 30000 * 0.2,
    nu: 0.2,
    nodesM: points,
    triangles,
    qAt: () => q / TF_TO_KN,
    isFixedW: (xMm, yMm) => xMm < 1e-6 || Math.abs(xMm - L * 1000) < 1e-6 || yMm < 1e-6 || Math.abs(yMm - L * 1000) < 1e-6,
    mesh,
  });
  const props = plateProps(30000 * 0.2, 200, 0.2);
  const analyticMm = (0.00406235 * q * L ** 4 / props.D) * 1000;
  return {
    analyticMm,
    numericMm: sol.stats.maxDeflectionMm,
    ratio: sol.stats.maxDeflectionMm / analyticMm,
    elements: triangles.length,
  };
}
