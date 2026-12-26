/**
 * Построение 3D-сцены здания из разобранных поэтажных DXF.
 * Геометрия — простые грани (стены с вырезами, пилоны, плиты с отверстиями).
 */

import type { FloorPlan, ParsedBuilding, Pt2 } from './parse';

export type BuildingCategory = 'walls' | 'pylons' | 'slabs' | 'foundation' | 'openings' | 'slabOpenings';

export interface Vec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface SceneFace {
  readonly pts: readonly Vec3[];
  readonly holes?: readonly (readonly Vec3[])[];
  readonly color: string;
  readonly alpha?: number;
  readonly category: BuildingCategory;
  readonly floor: number;
  /** Класс бетона из имени слоя, например B25. */
  readonly concrete: string;
}

export interface FloorInfo {
  readonly floor: number;
  readonly label: string;
  readonly heightM: number;
  readonly baseZ: number;
  readonly topZ: number;
  readonly fileName: string;
}

export interface CategoryInfo {
  readonly id: BuildingCategory;
  readonly label: string;
  readonly color: string;
}

export interface BuildingScene {
  readonly faces: readonly SceneFace[];
  readonly floors: readonly FloorInfo[];
  readonly categories: readonly CategoryInfo[];
  /** Классы бетона, встречающиеся в модели (B25, B30, …). */
  readonly concretes: readonly string[];
  readonly stats: {
    floors: number;
    walls: number;
    pylons: number;
    slabs: number;
    foundation: number;
    openings: number;
  };
  readonly warnings: readonly string[];
  readonly bounds: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    minZ: number;
    maxZ: number;
  };
}

export const BUILDING_CATEGORIES: readonly CategoryInfo[] = [
  { id: 'slabs', label: 'Плиты', color: '#59A14F' },
  { id: 'foundation', label: 'Фундаментная плита', color: '#9C755F' },
  { id: 'slabOpenings', label: 'Отверстия в плитах', color: '#B07AA1' },
  { id: 'walls', label: 'Стены', color: '#4E79A7' },
  { id: 'pylons', label: 'Пилоны', color: '#F28E2B' },
  { id: 'openings', label: 'Отверстия в стенах', color: '#E15759' },
];

const CATEGORY_COLOR = new Map<BuildingCategory, string>(
  BUILDING_CATEGORIES.map((c) => [c.id, c.color]),
);

const mm = (value: number): number => value / 1000;

function pointInPoly(x: number, y: number, pts: readonly Pt2[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) {
    const a = pts[i]!;
    const b = pts[j]!;
    if ((a.y > y) !== (b.y > y)) {
      const xInt = ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x;
      if (x < xInt) inside = !inside;
    }
  }
  return inside;
}

function faceNormalBrightness(pts: readonly Vec3[]): number {
  if (pts.length < 3) return 1;
  const a = pts[0]!;
  const b = pts[1]!;
  const c = pts[2]!;
  const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
  const vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz) || 1;
  const lx = 0.35, ly = -0.45, lz = 0.82;
  const ll = Math.hypot(lx, ly, lz);
  const d = Math.abs((nx * lx + ny * ly + nz * lz) / (len * ll));
  return 0.72 + 0.28 * d;
}

function shade(color: string, factor: number): string {
  const m = /^#([0-9a-f]{6})$/i.exec(color);
  if (!m) return color;
  const n = parseInt(m[1]!, 16);
  const r = Math.round(Math.min(255, ((n >> 16) & 255) * factor));
  const g = Math.round(Math.min(255, ((n >> 8) & 255) * factor));
  const b = Math.round(Math.min(255, (n & 255) * factor));
  return `rgb(${r},${g},${b})`;
}

export { faceNormalBrightness, shade };

/** Вертикальная пластинка (стена/пилон) по срединной линии, без толщины. */
function addPlate(
  faces: SceneFace[],
  aMm: Pt2,
  bMm: Pt2,
  z0: number,
  z1: number,
  color: string,
  category: BuildingCategory,
  floor: number,
  concrete: string,
  alpha?: number,
): void {
  if (!(z1 - z0 > 1e-5)) return;
  const lenMm = Math.hypot(bMm.x - aMm.x, bMm.y - aMm.y);
  if (lenMm < 1e-3) return;
  faces.push({
    pts: [
      { x: mm(aMm.x), y: mm(aMm.y), z: z0 },
      { x: mm(bMm.x), y: mm(bMm.y), z: z0 },
      { x: mm(bMm.x), y: mm(bMm.y), z: z1 },
      { x: mm(aMm.x), y: mm(aMm.y), z: z1 },
    ],
    color,
    category,
    floor,
    concrete,
    ...(alpha !== undefined ? { alpha } : {}),
  });
}

interface SlabWorld {
  readonly topZ: number;
  readonly ptsMm: readonly Pt2[];
  readonly holesMm: readonly (readonly Pt2[])[];
  readonly category: BuildingCategory;
  readonly color: string;
  readonly floor: number;
  readonly concrete: string;
}

/** Горизонтальная пластина плиты (без толщины) с отверстиями. */
function addSlabFaces(faces: SceneFace[], slab: SlabWorld, floor: number): void {
  const toRing = (pts: readonly Pt2[], z: number): Vec3[] =>
    pts.map((p) => ({ x: mm(p.x), y: mm(p.y), z }));
  faces.push({
    pts: toRing(slab.ptsMm, slab.topZ),
    holes: slab.holesMm.map((h) => toRing(h, slab.topZ)),
    color: slab.color,
    category: slab.category,
    floor,
    concrete: slab.concrete,
  });
  // полупрозрачные маркеры отверстий (тип «Отверстия в плитах»)
  for (const hole of slab.holesMm) {
    faces.push({
      pts: toRing(hole, slab.topZ),
      color: CATEGORY_COLOR.get('slabOpenings') ?? '#B07AA1',
      alpha: 0.25,
      category: 'slabOpenings',
      floor,
      concrete: slab.concrete,
    });
  }
}

interface OpeningSegment {
  readonly a: Pt2;
  readonly b: Pt2;
  readonly bottomM: number;
  readonly heightM: number;
  readonly key: string;
}

function buildOpeningSegments(floor: FloorPlan): OpeningSegment[] {
  const out: OpeningSegment[] = [];
  floor.openings.forEach((op, idx) => {
    const pts = op.poly.pts;
    const count = op.poly.closed ? pts.length : pts.length - 1;
    for (let i = 0; i < count; i += 1) {
      const a = pts[i]!;
      const b = pts[(i + 1) % pts.length]!;
      if (Math.hypot(b.x - a.x, b.y - a.y) < 1) continue;
      out.push({
        a,
        b,
        bottomM: mm(op.bottomMm),
        heightM: mm(op.heightMm),
        key: `openings-${idx}-${i}`,
      });
    }
  });
  return out;
}

/**
 * Строит 3D-сцену здания по разобранным этажам.
 */
export function buildBuildingScene(parsed: ParsedBuilding): BuildingScene {
  const floors = parsed.floors;
  const faces: SceneFace[] = [];
  const warnings = [...parsed.warnings];
  let prevTop = 0;
  let prevUpperSlabs: SlabWorld[] = [];
  const floorInfos: FloorInfo[] = [];
  let statsSlabs = 0;
  let statsFoundation = 0;
  let statsOpenings = 0;
  let statsWalls = 0;
  let statsPylons = 0;
  const concreteSet = new Set<string>();
  for (const fp of floors) {
    for (const item of [...fp.walls, ...fp.pylons, ...fp.slabs, ...fp.foundationSlabs]) {
      concreteSet.add(item.concrete);
    }
  }
  const concretes = [...concreteSet].sort((a, b) => {
    const na = Number(a.replace(/^B/i, ''));
    const nb = Number(b.replace(/^B/i, ''));
    if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
    return a.localeCompare(b);
  });

  floors.forEach((fp, floorIndex) => {
    const baseZ = prevTop;
    const heightM = mm(fp.heightMm);
    const datumTop = baseZ + heightM;
    const label = fp.floor < 0 ? `F${fp.floor}` : `F${String(fp.floor).padStart(2, '0')}`;

    const isLowest = floorIndex === 0;
    const foundationWorld: SlabWorld[] = [];
    for (const slab of fp.foundationSlabs) {
      const topZ = baseZ + mm(slab.zOffsetMm);
      const holes = fp.slabOpenings
        .filter(
          (op) =>
            op.foundation &&
            Math.abs(op.zOffsetMm - slab.zOffsetMm) < 1 &&
            op.poly.pts.some((p) => pointInPoly(p.x, p.y, slab.poly.pts)),
        )
        .map((op) => op.poly.pts);
      const world: SlabWorld = {
        topZ,
        ptsMm: slab.poly.pts,
        holesMm: holes,
        category: 'foundation',
        color: CATEGORY_COLOR.get('foundation')!,
        floor: fp.floor,
        concrete: slab.concrete,
      };
      foundationWorld.push(world);
      addSlabFaces(faces, world, fp.floor);
      statsFoundation += 1;
    }

    // верхние плиты этажа (включая балконные)
    const upperWorld: SlabWorld[] = [];
    for (const slab of fp.slabs) {
      const topZ = datumTop + mm(slab.zOffsetMm);
      const holes = fp.slabOpenings
        .filter(
          (op) =>
            !op.foundation &&
            Math.abs(op.zOffsetMm - slab.zOffsetMm) < 1 &&
            op.poly.pts.some((p) => pointInPoly(p.x, p.y, slab.poly.pts)),
        )
        .map((op) => op.poly.pts);
      const world: SlabWorld = {
        topZ,
        ptsMm: slab.poly.pts,
        holesMm: holes,
        category: 'slabs',
        color: CATEGORY_COLOR.get('slabs')!,
        floor: fp.floor,
        concrete: slab.concrete,
      };
      upperWorld.push(world);
      addSlabFaces(faces, world, fp.floor);
      statsSlabs += 1;
    }

    const lowerSlabs = isLowest ? foundationWorld : prevUpperSlabs;
    const bottomAt = (xMm: number, yMm: number): number => {
      let best: number | null = null;
      for (const slab of lowerSlabs) {
        if (pointInPoly(xMm, yMm, slab.ptsMm)) {
          if (best === null || slab.topZ > best) best = slab.topZ;
        }
      }
      return best ?? baseZ;
    };
    const topAt = (xMm: number, yMm: number): number => {
      let best: number | null = null;
      for (const slab of upperWorld) {
        if (pointInPoly(xMm, yMm, slab.ptsMm)) {
          if (best === null || slab.topZ < best) best = slab.topZ;
        }
      }
      return best ?? datumTop;
    };

    const openingSegs = buildOpeningSegments(fp);
    const markerAdded = new Set<string>();

    // стены (с разрезанием проёмами и окнами)
    for (const wall of fp.walls) {
      statsWalls += 1;
      const pts = wall.poly.pts;
      const segCount = wall.poly.closed ? pts.length : pts.length - 1;
      for (let si = 0; si < segCount; si += 1) {
        const aMm = pts[si]!;
        const bMm = pts[(si + 1) % pts.length]!;
        const mxMm = (aMm.x + bMm.x) / 2;
        const myMm = (aMm.y + bMm.y) / 2;
        const zBot = bottomAt(mxMm, myMm);
        const zTop = topAt(mxMm, myMm);
        if (!(zTop > zBot + 0.01)) continue;
        const a: Vec3 = { x: mm(aMm.x), y: mm(aMm.y), z: 0 };
        const b: Vec3 = { x: mm(bMm.x), y: mm(bMm.y), z: 0 };
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const L = Math.hypot(dx, dy);
        if (L < 1e-6) continue;
        const ux = dx / L;
        const uy = dy / L;
        const wallPointAt = (s: number): Pt2 => ({
          x: aMm.x + (bMm.x - aMm.x) * (s / L),
          y: aMm.y + (bMm.y - aMm.y) * (s / L),
        });
        interface Cut {
          s0: number;
          s1: number;
          z0: number;
          z1: number;
          seg: OpeningSegment;
        }
        const cuts: Cut[] = [];
        for (const seg of openingSegs) {
          const c = { x: mm(seg.a.x), y: mm(seg.a.y), z: 0 };
          const d = { x: mm(seg.b.x), y: mm(seg.b.y), z: 0 };
          // проверяем коллинеарность и попадание на участок стены
          const distC = Math.abs((c.x - a.x) * uy - (c.y - a.y) * ux);
          const distD = Math.abs((d.x - a.x) * uy - (d.y - a.y) * ux);
          if (distC > 0.03 || distD > 0.03) continue;
          const sc = (c.x - a.x) * ux + (c.y - a.y) * uy;
          const sd = (d.x - a.x) * ux + (d.y - a.y) * uy;
          const s0 = Math.max(0, Math.min(sc, sd));
          const s1 = Math.min(L, Math.max(sc, sd));
          if (s1 - s0 < 0.001) continue;
          const z0 = Math.max(zBot, zBot + seg.bottomM);
          const z1 = Math.min(zTop, zBot + seg.bottomM + seg.heightM);
          if (!(z1 > z0 + 0.01)) continue;
          cuts.push({ s0, s1, z0, z1, seg });
          if (!markerAdded.has(seg.key)) {
            markerAdded.add(seg.key);
            addPlate(
              faces,
              wallPointAt(s0),
              wallPointAt(s1),
              z0,
              z1,
              CATEGORY_COLOR.get('openings')!,
              'openings',
              fp.floor,
              wall.concrete,
              0.22,
            );
          }
        }
        const points = [0, L, ...cuts.flatMap((c) => [c.s0, c.s1])]
          .filter((v) => v >= -1e-6 && v <= L + 1e-6)
          .sort((a1, b1) => a1 - b1);
        const uniq: number[] = [];
        for (const p of points) {
          if (uniq.length === 0 || Math.abs(p - uniq[uniq.length - 1]!) > 1e-4) uniq.push(p);
        }
        for (let k = 0; k < uniq.length - 1; k += 1) {
          const s0 = uniq[k]!;
          const s1 = uniq[k + 1]!;
          if (s1 - s0 < 0.001) continue;
          const mid = (s0 + s1) / 2;
          const active = cuts
            .filter((c) => c.s0 < mid && c.s1 > mid)
            .map((c) => ({ z0: Math.max(zBot, c.z0), z1: Math.min(zTop, c.z1) }))
            .sort((c1, c2) => c1.z0 - c2.z0);
          let zCur = zBot;
          const pieces: { z0: number; z1: number }[] = [];
          for (const c of active) {
            if (c.z0 > zCur + 0.005) pieces.push({ z0: zCur, z1: Math.min(c.z0, zTop) });
            zCur = Math.max(zCur, c.z1);
          }
          if (zCur < zTop - 0.005) pieces.push({ z0: zCur, z1: zTop });
          for (const piece of pieces) {
            if (piece.z1 <= piece.z0 + 0.005) continue;
            addPlate(
              faces,
              wallPointAt(s0),
              wallPointAt(s1),
              piece.z0,
              piece.z1,
              CATEGORY_COLOR.get('walls')!,
              'walls',
              fp.floor,
              wall.concrete,
            );
          }
        }
      }
    }

    // пилоны
    for (const pylon of fp.pylons) {
      statsPylons += 1;
      const pts = pylon.poly.pts;
      const segCount = pylon.poly.closed ? pts.length : pts.length - 1;
      for (let si = 0; si < segCount; si += 1) {
        const aMm = pts[si]!;
        const bMm = pts[(si + 1) % pts.length]!;
        const mid = { x: (aMm.x + bMm.x) / 2, y: (aMm.y + bMm.y) / 2 };
        const zBot = bottomAt(mid.x, mid.y);
        const zTop = topAt(mid.x, mid.y);
        addPlate(
          faces,
          aMm,
          bMm,
          zBot,
          zTop,
          CATEGORY_COLOR.get('pylons')!,
          'pylons',
          fp.floor,
          pylon.concrete,
        );
      }
    }

    statsOpenings += fp.openings.length;

    floorInfos.push({
      floor: fp.floor,
      label,
      heightM,
      baseZ,
      topZ: datumTop,
      fileName: fp.fileName,
    });

    prevTop = datumTop;
    prevUpperSlabs = upperWorld;
  });

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  for (const face of faces) {
    for (const p of face.pts) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
      if (p.z < minZ) minZ = p.z;
      if (p.z > maxZ) maxZ = p.z;
    }
    for (const hole of face.holes ?? []) {
      for (const p of hole) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
        if (p.z < minZ) minZ = p.z;
        if (p.z > maxZ) maxZ = p.z;
      }
    }
  }
  if (!Number.isFinite(minX)) {
    minX = 0; maxX = 1; minY = 0; maxY = 1; minZ = 0; maxZ = 1;
  }

  return {
    faces,
    floors: floorInfos,
    categories: BUILDING_CATEGORIES,
    concretes,
    stats: {
      floors: floors.length,
      walls: statsWalls,
      pylons: statsPylons,
      slabs: statsSlabs,
      foundation: statsFoundation,
      openings: statsOpenings,
    },
    warnings,
    bounds: { minX, maxX, minY, maxY, minZ, maxZ },
  };
}
