/**
 * Нерегулярная треугольная сетка плиты:
 *  - точки на границах плиты, отверстий, опор и нагрузок;
 *  - триангуляция Делоне (Bowyer–Watson);
 *  - отбор треугольников внутри плиты (без проёмов);
 *  - сгущение до максимального размера элемента maxSizeMm.
 */

import type { ParsedSlabDxf, Pt } from './dxf';
import { pointInPolygon } from './dxf';

export interface MeshResult {
  /** Узлы в метрах. */
  readonly nodesM: readonly Pt[];
  /** Треугольники (индексы узлов, против часовой стрелки). */
  readonly triangles: readonly [number, number, number][];
  readonly maxEdgeMm: number;
  readonly minEdgeMm: number;
  readonly areaM2: number;
}

function orient(a: Pt, b: Pt, c: Pt): number {
  return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
}

function inCircumcircle(a: Pt, b: Pt, c: Pt, p: Pt): boolean {
  const ax = a[0] - p[0];
  const ay = a[1] - p[1];
  const bx = b[0] - p[0];
  const by = b[1] - p[1];
  const cx = c[0] - p[0];
  const cy = c[1] - p[1];
  const det =
    (ax * ax + ay * ay) * (bx * cy - by * cx) -
    (bx * bx + by * by) * (ax * cy - ay * cx) +
    (cx * cx + cy * cy) * (ax * by - ay * bx);
  return det > 1e-12;
}

/** Триангуляция Делоне (Bowyer–Watson) без ограничений. */
export function triangulateDelaunay(points: readonly Pt[]): [number, number, number][] {
  const n = points.length;
  if (n < 3) return [];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p[0] < minX) minX = p[0];
    if (p[0] > maxX) maxX = p[0];
    if (p[1] < minY) minY = p[1];
    if (p[1] > maxY) maxY = p[1];
  }
  const dx = maxX - minX || 1;
  const dy = maxY - minY || 1;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const d = Math.max(dx, dy) * 10;
  const pts: Pt[] = [
    ...points,
    [cx - 2 * d, cy - d],
    [cx + 2 * d, cy - d],
    [cx, cy + 2 * d],
  ];
  let triangles: [number, number, number][] = [[n, n + 1, n + 2]];
  if (orient(pts[n]!, pts[n + 1]!, pts[n + 2]!) < 0) {
    triangles = [[n, n + 2, n + 1]];
  }

  for (let i = 0; i < n; i += 1) {
    const p = pts[i]!;
    const bad: [number, number, number][] = [];
    const good: [number, number, number][] = [];
    for (const t of triangles) {
      const a = pts[t[0]];
      const b = pts[t[1]];
      const c = pts[t[2]];
      if (!a || !b || !c) continue;
      if (inCircumcircle(a, b, c, p)) bad.push(t);
      else good.push(t);
    }
    const edges = new Map<string, [number, number]>();
    for (const t of bad) {
      const list: [number, number][] = [
        [t[0], t[1]],
        [t[1], t[2]],
        [t[2], t[0]],
      ];
      for (const [u, v] of list) {
        const key = u < v ? `${u},${v}` : `${v},${u}`;
        if (edges.has(key)) edges.delete(key);
        else edges.set(key, [u, v]);
      }
    }
    const next: [number, number, number][] = [...good];
    for (const [, [u, v]] of edges) {
      let tri: [number, number, number] = [u, v, i];
      if (orient(pts[tri[0]]!, pts[tri[1]]!, pts[tri[2]]!) < 0) tri = [v, u, i];
      if (Math.abs(orient(pts[tri[0]]!, pts[tri[1]]!, pts[tri[2]]!)) > 1e-14) next.push(tri);
    }
    triangles = next;
  }
  return triangles.filter((t) => t[0] < n && t[1] < n && t[2] < n);
}

function addPolyBoundary(out: Pt[], polyM: readonly Pt[], maxSeg: number): void {
  for (let i = 0; i < polyM.length; i += 1) {
    const a = polyM[i];
    const b = polyM[(i + 1) % polyM.length];
    if (!a || !b) continue;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.max(1, Math.ceil(len / Math.max(1e-6, maxSeg)));
    for (let k = 0; k < steps; k += 1) {
      const t = k / steps;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
}

function dedup(points: Pt[], tol: number): Pt[] {
  const cell = Math.max(tol, 1e-6);
  const map = new Map<string, Pt[]>();
  const out: Pt[] = [];
  const keyOf = (p: Pt): string => `${Math.floor(p[0] / cell)},${Math.floor(p[1] / cell)}`;
  for (const p of points) {
    const kx = Math.floor(p[0] / cell);
    const ky = Math.floor(p[1] / cell);
    let duplicate = false;
    for (let ix = kx - 1; ix <= kx + 1 && !duplicate; ix += 1) {
      for (let iy = ky - 1; iy <= ky + 1 && !duplicate; iy += 1) {
        const bucket = map.get(`${ix},${iy}`);
        if (!bucket) continue;
        for (const q of bucket) {
          if (Math.hypot(p[0] - q[0], p[1] - q[1]) <= tol) {
            duplicate = true;
            break;
          }
        }
      }
    }
    if (duplicate) continue;
    const key = keyOf(p);
    const bucket = map.get(key) ?? [];
    bucket.push(p);
    map.set(key, bucket);
    out.push(p);
  }
  return out;
}

function triangleArea(a: Pt, b: Pt, c: Pt): number {
  return Math.abs(orient(a, b, c)) / 2;
}

/**
 * Строит нерегулярную треугольную сетку плиты с ограничением размера элементов.
 * @param model модель плиты из DXF
 * @param maxSizeMm максимальный размер стороны КЭ, мм
 */
export function buildSlabMesh(model: ParsedSlabDxf, maxSizeMm: number): MeshResult {
  const maxSize = maxSizeMm / 1000; // м
  const slabM = model.slab.pts.map((p) => [p[0] / 1000, p[1] / 1000] as Pt);
  const openingsM = model.openings.map((o) => o.pts.map((p) => [p[0] / 1000, p[1] / 1000] as Pt));
  const boundarySeg = maxSize * 0.75;

  let points: Pt[] = [];
  addPolyBoundary(points, slabM, boundarySeg);
  for (const o of openingsM) addPolyBoundary(points, o, boundarySeg);

  for (const c of model.columns) {
    points.push([c.centroid[0] / 1000, c.centroid[1] / 1000]);
    addPolyBoundary(points, c.pts.map((p) => [p[0] / 1000, p[1] / 1000] as Pt), Math.max(maxSize * 0.5, 0.05));
  }
  for (const s of [...model.pylons, ...model.walls]) {
    const ptsM = s.pts.map((p) => [p[0] / 1000, p[1] / 1000] as Pt);
    addPolyBoundary(points, ptsM, Math.max(maxSize * 0.5, 0.05));
    const c: Pt = [s.centroid[0] / 1000, s.centroid[1] / 1000];
    if (pointInPolygon(c[0], c[1], ptsM)) points.push(c);
  }
  for (const l of model.loads) {
    addPolyBoundary(points, l.polygon.pts.map((p) => [p[0] / 1000, p[1] / 1000] as Pt), maxSize * 0.75);
  }
  for (const beam of model.beams) {
    const ptsM = beam.polygon.pts.map((p) => [p[0] / 1000, p[1] / 1000] as Pt);
    addPolyBoundary(points, ptsM, Math.max(maxSize * 0.5, 0.05));
    const c: Pt = [beam.polygon.centroid[0] / 1000, beam.polygon.centroid[1] / 1000];
    if (pointInPolygon(c[0], c[1], ptsM)) points.push(c);
  }

  // фоновая сетка внутренних точек (треугольная решётка)
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of slabM) {
    if (p[0] < minX) minX = p[0];
    if (p[0] > maxX) maxX = p[0];
    if (p[1] < minY) minY = p[1];
    if (p[1] > maxY) maxY = p[1];
  }
  const h = maxSize * 0.65;
  const rowH = h * Math.sqrt(3) / 2;
  for (let y = minY + rowH * 0.3, row = 0; y < maxY; y += rowH, row += 1) {
    const offset = row % 2 === 0 ? 0 : h / 2;
    for (let x = minX + offset; x <= maxX; x += h) {
      const p: Pt = [x, y];
      if (!pointInPolygon(x, y, slabM)) continue;
      if (openingsM.some((o) => pointInPolygon(x, y, o))) continue;
      points.push(p);
    }
  }
  points = dedup(points, Math.max(0.01, maxSize * 0.04));

  const isActive = (pts: readonly Pt[], tri: [number, number, number]): boolean => {
    const a = pts[tri[0]];
    const b = pts[tri[1]];
    const c = pts[tri[2]];
    if (!a || !b || !c) return false;
    if (triangleArea(a, b, c) < 1e-8) return false;
    const cx = (a[0] + b[0] + c[0]) / 3;
    const cy = (a[1] + b[1] + c[1]) / 3;
    if (!pointInPolygon(cx, cy, slabM)) return false;
    if (openingsM.some((o) => pointInPolygon(cx, cy, o))) return false;
    return true;
  };

  let triangles: [number, number, number][] = [];
  for (let iter = 0; iter < 4; iter += 1) {
    const all = triangulateDelaunay(points);
    triangles = all.filter((t) => isActive(points, t));
    const extra: Pt[] = [];
    let allOk = true;
    for (const t of triangles) {
      const a = points[t[0]];
      const b = points[t[1]];
      const c = points[t[2]];
      if (!a || !b || !c) continue;
      const longest = Math.max(
        Math.hypot(a[0] - b[0], a[1] - b[1]),
        Math.hypot(b[0] - c[0], b[1] - c[1]),
        Math.hypot(c[0] - a[0], c[1] - a[1]),
      );
      if (longest > maxSize * 1.001) {
        allOk = false;
        const cx = (a[0] + b[0] + c[0]) / 3;
        const cy = (a[1] + b[1] + c[1]) / 3;
        extra.push([cx, cy]);
      }
    }
    if (allOk) break;
    const before = points.length;
    points = dedup([...points, ...extra], Math.max(0.01, maxSize * 0.04));
    if (points.length === before) break;
  }

  // компактные узлы только для активных треугольников
  const used = new Map<number, number>();
  const nodesM: Pt[] = [];
  const outTris: [number, number, number][] = [];
  for (const t of triangles) {
    const mapIdx = (old: number): number => {
      const ex = used.get(old);
      if (ex !== undefined) return ex;
      const p = points[old];
      if (!p) return 0;
      const id = nodesM.length;
      used.set(old, id);
      nodesM.push(p);
      return id;
    };
    const i0 = mapIdx(t[0]);
    const i1 = mapIdx(t[1]);
    const i2 = mapIdx(t[2]);
    const a = nodesM[i0];
    const b = nodesM[i1];
    const c = nodesM[i2];
    if (!a || !b || !c) continue;
    if (orient(a, b, c) < 0) outTris.push([i0, i2, i1]);
    else outTris.push([i0, i1, i2]);
  }

  let maxEdge = 0;
  let minEdge = Infinity;
  let area = 0;
  for (const t of outTris) {
    const a = nodesM[t[0]];
    const b = nodesM[t[1]];
    const c = nodesM[t[2]];
    if (!a || !b || !c) continue;
    const e1 = Math.hypot(a[0] - b[0], a[1] - b[1]);
    const e2 = Math.hypot(b[0] - c[0], b[1] - c[1]);
    const e3 = Math.hypot(c[0] - a[0], c[1] - a[1]);
    maxEdge = Math.max(maxEdge, e1, e2, e3);
    minEdge = Math.min(minEdge, e1, e2, e3);
    area += triangleArea(a, b, c);
  }
  return {
    nodesM,
    triangles: outTris,
    maxEdgeMm: maxEdge * 1000,
    minEdgeMm: Number.isFinite(minEdge) ? minEdge * 1000 : 0,
    areaM2: area,
  };
}
