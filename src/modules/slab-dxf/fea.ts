/**
 * Линейно-упругий МКЭ-расчёт плиты перекрытия (MITC4, теория Рейсснера–Миндлина).
 *
 * Сетка квадовая, сгущение по всем характерным координатам геометрии и шагом
 * не более meshStepMm. Колонны — точечное w = 0 в центре; пилоны и стены —
 * w = 0 в узлах внутри контура (обрезается плитой автоматически).
 */

import type { ParsedSlabDxf, Pt } from './dxf';
import { pointInOrOn, pointInPolygon } from './dxf';

export const TF_TO_KN = 9.80665;
const KNM_TO_TM = 1 / TF_TO_KN;
const SHEAR_CORRECTION = 5 / 6;

export interface FeaOptions {
  readonly thicknessMm: number;
  /** Модуль деформации для плиты (уже с коэффициентом для плит), МПа. */
  readonly eMpa: number;
  readonly nu: number;
  readonly meshStepMm: number;
  /** Нагрузка в точке (x, y в мм), тс/м². */
  readonly qAt: (xMm: number, yMm: number) => number;
}

export interface FeaCell {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
  readonly cx: number;
  readonly cy: number;
  /** Прогиб в центре (среднее узлов), мм. */
  readonly w: number;
  /** Изгибающие моменты, тс·м/м. */
  readonly mx: number;
  readonly my: number;
  readonly mxy: number;
  /** Нагрузка на элемент, тс/м². */
  readonly q: number;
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
}

export interface FeaSolution {
  readonly cells: readonly FeaCell[];
  readonly stats: FeaStats;
}

interface PlateProps {
  readonly Db: readonly [number, number, number, number, number, number, number, number, number];
  readonly shear: number;
}

function plateProps(eMpa: number, thicknessMm: number, nu: number): PlateProps {
  const hM = thicknessMm / 1000;
  const eKpa = eMpa * 1000; // кН/м²
  const D = (eKpa * hM ** 3) / (12 * (1 - nu * nu));
  const G = eKpa / (2 * (1 + nu));
  const shear = SHEAR_CORRECTION * G * hM;
  return {
    Db: [D, D * nu, 0, D * nu, D, 0, 0, 0, (D * (1 - nu)) / 2],
    shear,
  };
}

function shape(xi: number, eta: number): {
  N: [number, number, number, number];
  Nxi: [number, number, number, number];
  Neta: [number, number, number, number];
} {
  return {
    N: [
      ((1 - xi) * (1 - eta)) / 4,
      ((1 + xi) * (1 - eta)) / 4,
      ((1 + xi) * (1 + eta)) / 4,
      ((1 - xi) * (1 + eta)) / 4,
    ],
    Nxi: [-(1 - eta) / 4, (1 - eta) / 4, (1 + eta) / 4, -(1 + eta) / 4],
    Neta: [-(1 - xi) / 4, -(1 + xi) / 4, (1 + xi) / 4, (1 - xi) / 4],
  };
}

function elementMatrices(a: number, b: number, props: PlateProps): Float64Array {
  const { Db, shear } = props;
  const side = (xi: number, eta: number): { bsx: Float64Array; bsy: Float64Array } => {
    const { N, Nxi, Neta } = shape(xi, eta);
    const bsx = new Float64Array(12);
    const bsy = new Float64Array(12);
    for (let i = 0; i < 4; i += 1) {
      const dNdx = ((Nxi[i] ?? 0) * 2) / a;
      const dNdy = ((Neta[i] ?? 0) * 2) / b;
      const k = 3 * i;
      bsx[k] = dNdx;
      bsx[k + 1] = N[i] ?? 0;
      bsy[k] = dNdy;
      bsy[k + 2] = N[i] ?? 0;
    }
    return { bsx, bsy };
  };
  const bottom = side(0, -1);
  const top = side(0, 1);
  const left = side(-1, 0);
  const right = side(1, 0);
  const K = new Float64Array(144);
  const gp = [-1 / Math.sqrt(3), 1 / Math.sqrt(3)];
  const detJ = (a * b) / 4;
  for (const xi of gp) {
    for (const eta of gp) {
      const { Nxi, Neta } = shape(xi, eta);
      const Bb = new Float64Array(36);
      for (let i = 0; i < 4; i += 1) {
        const dNdx = ((Nxi[i] ?? 0) * 2) / a;
        const dNdy = ((Neta[i] ?? 0) * 2) / b;
        const k = 3 * i;
        Bb[k + 1] = dNdx;
        Bb[12 + k + 2] = dNdy;
        Bb[24 + k + 1] = dNdy;
        Bb[24 + k + 2] = dNdx;
      }
      const Bs = new Float64Array(24);
      for (let j = 0; j < 12; j += 1) {
        Bs[j] = ((1 - eta) / 2) * (bottom.bsx[j] ?? 0) + ((1 + eta) / 2) * (top.bsx[j] ?? 0);
        Bs[12 + j] = ((1 - xi) / 2) * (left.bsy[j] ?? 0) + ((1 + xi) / 2) * (right.bsy[j] ?? 0);
      }
      const DBb = new Float64Array(36);
      for (let r = 0; r < 3; r += 1) {
        for (let c = 0; c < 12; c += 1) {
          let s = 0;
          for (let k = 0; k < 3; k += 1) s += (Db[r * 3 + k] ?? 0) * (Bb[k * 12 + c] ?? 0);
          DBb[r * 12 + c] = s;
        }
      }
      for (let r = 0; r < 12; r += 1) {
        for (let c = 0; c < 12; c += 1) {
          let val = 0;
          for (let k = 0; k < 3; k += 1) val += (Bb[k * 12 + r] ?? 0) * (DBb[k * 12 + c] ?? 0);
          val += (Bs[r] ?? 0) * shear * (Bs[c] ?? 0);
          val += (Bs[12 + r] ?? 0) * shear * (Bs[12 + c] ?? 0);
          K[r * 12 + c] = (K[r * 12 + c] ?? 0) + val * detJ;
        }
      }
    }
  }
  return K;
}

function centerMoments(dLocal: Float64Array, a: number, b: number, Db: readonly number[]): {
  mx: number;
  my: number;
  mxy: number;
} {
  const { Nxi, Neta } = shape(0, 0);
  let kx = 0;
  let ky = 0;
  let kxy = 0;
  for (let i = 0; i < 4; i += 1) {
    const dNdx = ((Nxi[i] ?? 0) * 2) / a;
    const dNdy = ((Neta[i] ?? 0) * 2) / b;
    const px = dLocal[3 * i + 1] ?? 0;
    const py = dLocal[3 * i + 2] ?? 0;
    kx += dNdx * px;
    ky += dNdy * py;
    kxy += dNdy * px + dNdx * py;
  }
  return {
    mx: (Db[0] ?? 0) * kx + (Db[1] ?? 0) * ky,
    my: (Db[3] ?? 0) * kx + (Db[4] ?? 0) * ky,
    mxy: (Db[8] ?? 0) * kxy,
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
  for (; iter < 6000; iter += 1) {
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

function buildGrid(model: ParsedSlabDxf, maxStepMm: number): { xLines: number[]; yLines: number[] } {
  const xs = new Set<number>();
  const ys = new Set<number>();
  const add = (pts: readonly Pt[]): void => {
    for (const p of pts) {
      xs.add(Math.round(p[0] * 1000) / 1000);
      ys.add(Math.round(p[1] * 1000) / 1000);
    }
  };
  add(model.slab.pts);
  for (const o of model.openings) add(o.pts);
  for (const c of model.columns) {
    xs.add(Math.round(c.centroid[0] * 1000) / 1000);
    ys.add(Math.round(c.centroid[1] * 1000) / 1000);
    add(c.pts);
  }
  for (const p of model.pylons) add(p.pts);
  for (const w of model.walls) add(w.pts);
  for (const l of model.loads) add(l.polygon.pts);

  const fill = (set: Set<number>): number[] => {
    const arr = [...set].sort((a, b) => a - b);
    const first = arr[0];
    if (first === undefined) return [];
    const out = [first];
    for (let i = 1; i < arr.length; i += 1) {
      const prev = arr[i - 1] ?? first;
      const cur = arr[i] ?? first;
      const gap = cur - prev;
      if (gap > maxStepMm) {
        const n = Math.ceil(gap / maxStepMm);
        for (let k = 1; k < n; k += 1) out.push(prev + (gap * k) / n);
      }
      const last = out[out.length - 1] ?? first;
      if (cur - last > 1e-6) out.push(cur);
    }
    return out.map((v) => v / 1000); // метры
  };
  return { xLines: fill(xs), yLines: fill(ys) };
}

/**
 * Решает плиту МКЭ и возвращает прогибы и моменты по элементам.
 * @param model геометрия и опоры из DXF
 * @param options параметры расчёта и функция нагрузки (тс/м²)
 */
export function solveSlabFea(model: ParsedSlabDxf, options: FeaOptions): FeaSolution {
  const { thicknessMm, eMpa, nu, meshStepMm, qAt } = options;
  const { xLines, yLines } = buildGrid(model, meshStepMm);
  const props = plateProps(eMpa, thicknessMm, nu);
  const slabM = model.slab.pts.map((p) => [p[0] / 1000, p[1] / 1000] as Pt);
  const openingsM = model.openings.map((o) => o.pts.map((p) => [p[0] / 1000, p[1] / 1000] as Pt));
  const supportAreaM = [...model.pylons, ...model.walls].map((s) => ({
    pts: s.pts.map((p) => [p[0] / 1000, p[1] / 1000] as Pt),
  }));
  const columnM = model.columns.map((c) => [c.centroid[0] / 1000, c.centroid[1] / 1000] as Pt);

  const nodeMap = new Map<string, number>();
  const nodeX: number[] = [];
  const nodeY: number[] = [];
  const nodeId = (i: number, j: number): number => {
    const key = `${i},${j}`;
    const existing = nodeMap.get(key);
    if (existing !== undefined) return existing;
    const id = nodeX.length;
    nodeMap.set(key, id);
    nodeX.push(xLines[i] ?? 0);
    nodeY.push(yLines[j] ?? 0);
    return id;
  };
  interface CellDef {
    i: number;
    j: number;
    x0: number;
    x1: number;
    y0: number;
    y1: number;
    nodes: [number, number, number, number];
    q: number;
  }
  const cells: CellDef[] = [];
  const nx = xLines.length;
  const ny = yLines.length;
  for (let j = 0; j < ny - 1; j += 1) {
    for (let i = 0; i < nx - 1; i += 1) {
      const x0 = xLines[i] ?? 0;
      const x1 = xLines[i + 1] ?? 0;
      const y0 = yLines[j] ?? 0;
      const y1 = yLines[j + 1] ?? 0;
      const cx = (x0 + x1) / 2;
      const cy = (y0 + y1) / 2;
      if (!pointInPolygon(cx, cy, slabM)) continue;
      if (openingsM.some((o) => pointInPolygon(cx, cy, o))) continue;
      const n1 = nodeId(i, j);
      const n2 = nodeId(i + 1, j);
      const n3 = nodeId(i + 1, j + 1);
      const n4 = nodeId(i, j + 1);
      const qTfm2 = qAt(cx * 1000, cy * 1000);
      cells.push({ i, j, x0, x1, y0, y1, nodes: [n1, n2, n3, n4], q: qTfm2 * TF_TO_KN });
    }
  }
  if (cells.length === 0) throw new Error('Не удалось построить сетку плиты: проверьте контур и проёмы.');

  const nNodes = nodeX.length;
  const nDofFull = 3 * nNodes;
  const fixed = new Uint8Array(nDofFull);
  let fixedNodes = 0;
  for (let n = 0; n < nNodes; n += 1) {
    const xm = nodeX[n] ?? 0;
    const ym = nodeY[n] ?? 0;
    let isSup = false;
    for (const [cx, cy] of columnM) {
      if (Math.hypot(xm - cx, ym - cy) <= 0.001) {
        isSup = true;
        break;
      }
    }
    if (!isSup) {
      for (const s of supportAreaM) {
        if (pointInOrOn(xm, ym, s.pts, 0.0001)) {
          isSup = true;
          break;
        }
      }
    }
    if (isSup) {
      fixed[3 * n] = 1;
      fixedNodes += 1;
    }
  }
  if (fixedNodes === 0) throw new Error('Нет закреплённых узлов: проверьте слои опор и положение плиты.');

  const dofMap = new Int32Array(nDofFull).fill(-1);
  let nUnknown = 0;
  for (let d = 0; d < nDofFull; d += 1) if (!fixed[d]) dofMap[d] = nUnknown++;
  const rows: Map<number, number>[] = Array.from({ length: nUnknown }, () => new Map<number, number>());
  const rhs = new Float64Array(nUnknown);
  let totalLoadKN = 0;

  for (const cell of cells) {
    const a = cell.x1 - cell.x0;
    const b = cell.y1 - cell.y0;
    totalLoadKN += cell.q * a * b;
    const Ke = elementMatrices(a, b, props);
    const fLoc = new Float64Array(12);
    for (let i = 0; i < 4; i += 1) fLoc[3 * i] = (cell.q * a * b) / 4;
    const locDofs: number[] = [];
    for (const node of cell.nodes) locDofs.push(3 * node, 3 * node + 1, 3 * node + 2);
    for (let r = 0; r < 12; r += 1) {
      const gRow = locDofs[r] ?? 0;
      const uRow = dofMap[gRow] ?? -1;
      if (uRow >= 0) {
        rhs[uRow] = (rhs[uRow] ?? 0) + (fLoc[r] ?? 0);
        const row = rows[uRow];
        if (!row) continue;
        for (let c = 0; c < 12; c += 1) {
          const uCol = dofMap[locDofs[c] ?? 0] ?? -1;
          if (uCol >= 0) row.set(uCol, (row.get(uCol) ?? 0) + (Ke[r * 12 + c] ?? 0));
        }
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

  const wNodes = new Float64Array(nNodes);
  let maxW = -Infinity;
  let minW = Infinity;
  for (let n = 0; n < nNodes; n += 1) {
    const w = (d[3 * n] ?? 0) * 1000;
    wNodes[n] = w;
    if (w > maxW) maxW = w;
    if (w < minW) minW = w;
  }

  const resultCells: FeaCell[] = [];
  let maxMx = -Infinity;
  let minMx = Infinity;
  let maxMy = -Infinity;
  let minMy = Infinity;
  for (const cell of cells) {
    const dLoc = new Float64Array(12);
    cell.nodes.forEach((node, idx) => {
      dLoc[3 * idx] = d[3 * node] ?? 0;
      dLoc[3 * idx + 1] = d[3 * node + 1] ?? 0;
      dLoc[3 * idx + 2] = d[3 * node + 2] ?? 0;
    });
    const a = cell.x1 - cell.x0;
    const b = cell.y1 - cell.y0;
    const m = centerMoments(dLoc, a, b, props.Db);
    const mxTm = m.mx * KNM_TO_TM;
    const myTm = m.my * KNM_TO_TM;
    const wAvg = cell.nodes.reduce((sum, n) => sum + (wNodes[n] ?? 0), 0) / 4;
    const cx = (cell.x0 + cell.x1) / 2;
    const cy = (cell.y0 + cell.y1) / 2;
    resultCells.push({
      x0: cell.x0 * 1000,
      x1: cell.x1 * 1000,
      y0: cell.y0 * 1000,
      y1: cell.y1 * 1000,
      cx: cx * 1000,
      cy: cy * 1000,
      w: wAvg,
      mx: mxTm,
      my: myTm,
      mxy: m.mxy * KNM_TO_TM,
      q: cell.q / TF_TO_KN,
    });
    if (mxTm > maxMx) maxMx = mxTm;
    if (mxTm < minMx) minMx = mxTm;
    if (myTm > maxMy) maxMy = myTm;
    if (myTm < minMy) minMy = myTm;
  }

  let reactionSum = 0;
  for (const cell of cells) {
    const a = cell.x1 - cell.x0;
    const b = cell.y1 - cell.y0;
    const Ke = elementMatrices(a, b, props);
    const dLoc = new Float64Array(12);
    cell.nodes.forEach((node, idx) => {
      dLoc[3 * idx] = d[3 * node] ?? 0;
      dLoc[3 * idx + 1] = d[3 * node + 1] ?? 0;
      dLoc[3 * idx + 2] = d[3 * node + 2] ?? 0;
    });
    const fLoc = new Float64Array(12);
    for (let i = 0; i < 4; i += 1) fLoc[3 * i] = (cell.q * a * b) / 4;
    for (let i = 0; i < 4; i += 1) {
      const node = cell.nodes[i] ?? 0;
      if (!fixed[3 * node]) continue;
      let fInt = 0;
      for (let c = 0; c < 12; c += 1) fInt += (Ke[(3 * i) * 12 + c] ?? 0) * (dLoc[c] ?? 0);
      reactionSum += fInt - (fLoc[3 * i] ?? 0);
    }
  }

  return {
    cells: resultCells,
    stats: {
      nodes: nNodes,
      elements: cells.length,
      fixedNodes,
      iterations: solved.iterations,
      residual: solved.residual,
      totalLoadKN,
      sumReactionsKN: -reactionSum,
      equilibriumErrorPercent: totalLoadKN > 0 ? (Math.abs(-reactionSum - totalLoadKN) / totalLoadKN) * 100 : 0,
      maxDeflectionMm: maxW,
      minDeflectionMm: minW,
      maxMx,
      minMx,
      maxMy,
      minMy,
    },
  };
}

/** Самопроверка MITC4 на квадратной шарнирно опёртой плите 4×4 м. */
export function mitc4SelfTest(): { analyticMm: number; numericMm: number; ratio: number; elements: number } {
  const L = 4;
  const n = 10;
  const xLines = Array.from({ length: n + 1 }, (_, i) => (L * i) / n);
  const yLines = [...xLines];
  // Внутренняя функция расчёта квадратной плиты 4×4 без DXF
  const props = plateProps(30000 * 0.2, 200, 0.2); // E как для плит 6 ГПа? для теста MITC4 важен лишь масштаб
  const nodeMap = new Map<string, number>();
  const nodeX: number[] = [];
  const nodeY: number[] = [];
  const nodeId = (i: number, j: number): number => {
    const key = `${i},${j}`;
    const ex = nodeMap.get(key);
    if (ex !== undefined) return ex;
    const id = nodeX.length;
    nodeMap.set(key, id);
    nodeX.push(xLines[i] ?? 0);
    nodeY.push(yLines[j] ?? 0);
    return id;
  };
  const cells: { x0: number; x1: number; y0: number; y1: number; nodes: [number, number, number, number] }[] = [];
  for (let j = 0; j < n; j += 1) {
    for (let i = 0; i < n; i += 1) {
      cells.push({
        x0: xLines[i] ?? 0,
        x1: xLines[i + 1] ?? 0,
        y0: yLines[j] ?? 0,
        y1: yLines[j + 1] ?? 0,
        nodes: [nodeId(i, j), nodeId(i + 1, j), nodeId(i + 1, j + 1), nodeId(i, j + 1)],
      });
    }
  }
  const nNodes = nodeX.length;
  const fixed = new Uint8Array(3 * nNodes);
  for (let k = 0; k < nNodes; k += 1) {
    const x = nodeX[k] ?? 0;
    const y = nodeY[k] ?? 0;
    if (x < 1e-9 || Math.abs(x - L) < 1e-9 || y < 1e-9 || Math.abs(y - L) < 1e-9) fixed[3 * k] = 1;
  }
  const dofMap = new Int32Array(3 * nNodes).fill(-1);
  let nUnknown = 0;
  for (let k = 0; k < 3 * nNodes; k += 1) if (!fixed[k]) dofMap[k] = nUnknown++;
  const rows: Map<number, number>[] = Array.from({ length: nUnknown }, () => new Map<number, number>());
  const rhs = new Float64Array(nUnknown);
  const q = 10; // кН/м²
  for (const cell of cells) {
    const a = cell.x1 - cell.x0;
    const b = cell.y1 - cell.y0;
    const Ke = elementMatrices(a, b, props);
    const fLoc = new Float64Array(12);
    for (let i = 0; i < 4; i += 1) fLoc[3 * i] = (q * a * b) / 4;
    const locDofs: number[] = [];
    for (const node of cell.nodes) locDofs.push(3 * node, 3 * node + 1, 3 * node + 2);
    for (let r = 0; r < 12; r += 1) {
      const uRow = dofMap[locDofs[r] ?? 0] ?? -1;
      if (uRow >= 0) {
        rhs[uRow] = (rhs[uRow] ?? 0) + (fLoc[r] ?? 0);
        const row = rows[uRow];
        if (!row) continue;
        for (let c = 0; c < 12; c += 1) {
          const uCol = dofMap[locDofs[c] ?? 0] ?? -1;
          if (uCol >= 0) row.set(uCol, (row.get(uCol) ?? 0) + (Ke[r * 12 + c] ?? 0));
        }
      }
    }
  }
  const csr = buildCsr(rows, nUnknown);
  const solved = solvePcg(csr, rhs);
  const d = new Float64Array(3 * nNodes);
  for (let k = 0; k < 3 * nNodes; k += 1) {
    const u = dofMap[k] ?? -1;
    if (u >= 0) d[k] = solved.x[u] ?? 0;
  }
  let best = 0;
  let bestDist = Infinity;
  for (let k = 0; k < nNodes; k += 1) {
    const dd = Math.hypot((nodeX[k] ?? 0) - L / 2, (nodeY[k] ?? 0) - L / 2);
    if (dd < bestDist) {
      bestDist = dd;
      best = (d[3 * k] ?? 0) * 1000;
    }
  }
  const eKpa = 30000 * 0.2 * 1000;
  const hM = 0.2;
  const D = (eKpa * hM ** 3) / (12 * (1 - 0.04));
  const analyticMm = 0.00406235 * q * L ** 4 / D * 1000;
  return { analyticMm, numericMm: best, ratio: best / analyticMm, elements: cells.length };
}
