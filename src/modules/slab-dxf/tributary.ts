/**
 * Грузовые площади вертикальных конструкций плиты и силы N по I предельному состоянию.
 *
 * Каждая точка плиты (кроме проёмов) относится к ближайшей опоре:
 *  - колонна — по центру тяжести контура (точечная опора);
 *  - пилон и стена — по контуру (расстояние до многоугольника).
 *
 * Нагрузка N зоны = сумма расчётных площадных нагрузок по площади зоны
 * + сосредоточенные и линейные нагрузки, отнесённые к этой же опоре.
 * Для стены дополнительно считается средняя погонная нагрузка N / L,
 * где L — длина стены по осевой (площадь контура / толщина).
 */

import type { ParsedSlabDxf, Pt } from './dxf';

export type SupportKind = 'column' | 'pylon' | 'wall';

export interface TributaryZone {
  readonly id: string;
  readonly kind: SupportKind;
  readonly kindLabel: string;
  readonly areaM2: number;
  /** Сила I ПС, тс. */
  readonly loadT: number;
  readonly wallLengthM?: number;
  /** Средняя погонная нагрузка стены, тс/м. */
  readonly qLinearTPerM?: number;
  readonly footprint: readonly Pt[];
  /** Центр тяжести опоры (для колонны — центр тяжести контура). */
  readonly supportCentroid: Pt;
  /** Центр тяжести грузовой площади (для подписи на карте). */
  readonly zoneCentroid: Pt;
}

export interface TributaryGrid {
  readonly stepMm: number;
  readonly minX: number;
  readonly minY: number;
  readonly nx: number;
  readonly ny: number;
  /** Индекс опоры для ячейки или -1 (вне плиты / отверстие). */
  readonly owner: Int16Array;
}

export interface TributaryResult {
  readonly zones: readonly TributaryZone[];
  readonly totalAreaM2: number;
  readonly totalLoadT: number;
  readonly stepMm: number;
  readonly grid: TributaryGrid;
}

export interface TributaryOptions {
  /** Размер ячейки сетки, мм (по умолчанию 25). */
  readonly stepMm?: number;
}

interface SupportDef {
  readonly id: string;
  readonly kind: SupportKind;
  readonly kindLabel: string;
  readonly footprint: readonly Pt[];
  readonly supportCentroid: Pt;
  readonly point: Pt | null;
  readonly wallLengthM?: number;
}

function signedArea(pts: readonly Pt[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    s += p[0] * q[1] - q[0] * p[1];
  }
  return s / 2;
}

function polygonCentroid(pts: readonly Pt[]): Pt {
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const p = pts[i]!;
    const q = pts[(i + 1) % pts.length]!;
    const f = p[0] * q[1] - q[0] * p[1];
    a += f;
    cx += (p[0] + q[0]) * f;
    cy += (p[1] + q[1]) * f;
  }
  if (Math.abs(a) < 1e-9) return [0, 0];
  return [cx / (3 * a), cy / (3 * a)];
}

function pointInPolygon(x: number, y: number, poly: readonly Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const pi = poly[i]!;
    const pj = poly[j]!;
    if ((pi[1] > y) !== (pj[1] > y)) {
      const xInt = ((pj[0] - pi[0]) * (y - pi[1])) / (pj[1] - pi[1]) + pi[0];
      if (x < xInt) inside = !inside;
    }
  }
  return inside;
}

function distPointSegment(px: number, py: number, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  if (l2 === 0) return Math.hypot(px - a[0], py - a[1]);
  let t = ((px - a[0]) * dx + (py - a[1]) * dy) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy));
}

function distToPolygon(x: number, y: number, poly: readonly Pt[]): number {
  if (pointInPolygon(x, y, poly)) return 0;
  let best = Infinity;
  for (let i = 0; i < poly.length; i += 1) {
    const d = distPointSegment(x, y, poly[i]!, poly[(i + 1) % poly.length]!);
    if (d < best) best = d;
  }
  return best;
}

function wallLengthM(poly: readonly Pt[]): number {
  let minEdge = Infinity;
  for (let i = 0; i < poly.length; i += 1) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    minEdge = Math.min(minEdge, Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const areaMm2 = Math.abs(signedArea(poly));
  return minEdge > 0 ? areaMm2 / minEdge / 1000 : 0;
}

function sortByXY(list: readonly (readonly Pt[])[]): (readonly Pt[])[] {
  return [...list].sort((a, b) => {
    const ca = polygonCentroid(a);
    const cb = polygonCentroid(b);
    if (Math.abs(ca[0] - cb[0]) > 1) return ca[0] - cb[0];
    return ca[1] - cb[1];
  });
}

function sortByYX(list: readonly (readonly Pt[])[]): (readonly Pt[])[] {
  return [...list].sort((a, b) => {
    const ca = polygonCentroid(a);
    const cb = polygonCentroid(b);
    if (Math.abs(ca[1] - cb[1]) > 1) return ca[1] - cb[1];
    return ca[0] - cb[0];
  });
}

function buildSupports(model: ParsedSlabDxf): SupportDef[] {
  const out: SupportDef[] = [];
  sortByXY(model.columns.map((c) => c.pts)).forEach((poly, index) => {
    out.push({
      id: `К${index + 1}`,
      kind: 'column',
      kindLabel: 'Колонна',
      footprint: poly,
      supportCentroid: polygonCentroid(poly),
      point: polygonCentroid(poly),
    });
  });
  sortByYX(model.pylons.map((p) => p.pts)).forEach((poly, index) => {
    out.push({
      id: `П${index + 1}`,
      kind: 'pylon',
      kindLabel: 'Пилон',
      footprint: poly,
      supportCentroid: polygonCentroid(poly),
      point: null,
    });
  });
  model.walls.forEach((w, index) => {
    out.push({
      id: `С${index + 1}`,
      kind: 'wall',
      kindLabel: 'Стена',
      footprint: w.pts,
      supportCentroid: polygonCentroid(w.pts),
      point: null,
      wallLengthM: wallLengthM(w.pts),
    });
  });
  return out;
}

function distanceToSupport(x: number, y: number, support: SupportDef): number {
  if (support.kind === 'column' && support.point) {
    return Math.hypot(x - support.point[0], y - support.point[1]);
  }
  return distToPolygon(x, y, support.footprint);
}

/**
 * Считает грузовые площади и силы N на колонны, пилоны и стены.
 * @param model разобранная модель плиты из DXF
 * @param options размер сетки разбиения
 */
export function calculateTributary(
  model: ParsedSlabDxf,
  options: TributaryOptions = {},
): TributaryResult {
  const stepMm = Math.max(10, options.stepMm ?? 25);
  const supports = buildSupports(model);
  const slabPts = model.slab.pts;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of slabPts) {
    minX = Math.min(minX, p[0]);
    maxX = Math.max(maxX, p[0]);
    minY = Math.min(minY, p[1]);
    maxY = Math.max(maxY, p[1]);
  }
  const nx = Math.ceil((maxX - minX) / stepMm);
  const ny = Math.ceil((maxY - minY) / stepMm);
  const owner = new Int16Array(nx * ny).fill(-1);
  const cellArea = (stepMm / 1000) ** 2;
  const stats = supports.map(() => ({ area: 0, sx: 0, sy: 0, load: 0 }));

  const inSlab = (x: number, y: number): boolean => {
    if (!pointInPolygon(x, y, slabPts)) return false;
    for (const opening of model.openings) {
      if (pointInPolygon(x, y, opening.pts)) return false;
    }
    return true;
  };
  const nearestSupport = (x: number, y: number): number => {
    let best = Infinity;
    let bestIndex = -1;
    for (let k = 0; k < supports.length; k += 1) {
      const d = distanceToSupport(x, y, supports[k]!);
      if (d < best) {
        best = d;
        bestIndex = k;
      }
    }
    return bestIndex;
  };
  const areaLoadAt = (x: number, y: number): number => {
    let q = 0;
    for (const load of model.loads) {
      if (pointInPolygon(x, y, load.polygon.pts)) q += load.qDesign;
    }
    return q;
  };

  for (let j = 0; j < ny; j += 1) {
    const y = minY + (j + 0.5) * stepMm;
    for (let i = 0; i < nx; i += 1) {
      const x = minX + (i + 0.5) * stepMm;
      if (!inSlab(x, y)) continue;
      const k = nearestSupport(x, y);
      if (k < 0) continue;
      owner[j * nx + i] = k;
      const st = stats[k]!;
      st.area += cellArea;
      st.sx += x * cellArea;
      st.sy += y * cellArea;
      st.load += areaLoadAt(x, y) * cellArea;
    }
  }

  // сосредоточенные нагрузки — целиком на ближайшую опору
  for (const load of model.pointLoads) {
    const k = nearestSupport(load.point[0], load.point[1]);
    if (k >= 0) stats[k]!.load += load.fDesign;
  }

  // линейные нагрузки — интегрирование по отрезкам на ближайшую опору
  for (const load of model.lineLoads) {
    const pts = load.closed ? [...load.pts, load.pts[0]!] : load.pts;
    for (let s = 0; s < pts.length - 1; s += 1) {
      const a = pts[s]!;
      const b = pts[s + 1]!;
      const lenMm = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (lenMm < 1e-6) continue;
      const pieces = Math.max(1, Math.ceil(lenMm / 100));
      const dsM = lenMm / pieces / 1000;
      for (let p = 0; p < pieces; p += 1) {
        const t = (p + 0.5) / pieces;
        const x = a[0] + (b[0] - a[0]) * t;
        const y = a[1] + (b[1] - a[1]) * t;
        if (!inSlab(x, y)) continue;
        const k = nearestSupport(x, y);
        if (k >= 0) stats[k]!.load += load.qDesign * dsM;
      }
    }
  }

  const zones: TributaryZone[] = supports.map((support, i) => {
    const st = stats[i]!;
    const area = st.area;
    const zoneCentroid: Pt = area > 0 ? [st.sx / area, st.sy / area] : support.supportCentroid;
    return {
      id: support.id,
      kind: support.kind,
      kindLabel: support.kindLabel,
      areaM2: area,
      loadT: st.load,
      wallLengthM: support.wallLengthM,
      qLinearTPerM:
        support.wallLengthM && support.wallLengthM > 0 ? st.load / support.wallLengthM : undefined,
      footprint: support.footprint,
      supportCentroid: support.supportCentroid,
      zoneCentroid,
    };
  });

  const totalAreaM2 = stats.reduce((sum, st) => sum + st.area, 0);
  const totalLoadT = stats.reduce((sum, st) => sum + st.load, 0);
  return {
    zones,
    totalAreaM2,
    totalLoadT,
    stepMm,
    grid: { stepMm, minX, minY, nx, ny, owner },
  };
}
