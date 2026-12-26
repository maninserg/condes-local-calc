/**
 * Построение 3D-сцены здания из разобранных поэтажных DXF.
 * Геометрия — простые грани (стены с вырезами, пилоны, плиты с отверстиями).
 */

import type { FloorPlan, ParsedBuilding, Pt2 } from './parse';

export type BuildingCategory =
  | 'walls'
  | 'pylons'
  | 'slabs'
  | 'foundation'
  | 'balconies'
  | 'openings'
  | 'windows'
  | 'slabOpenings'
  | 'foundationOpenings';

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
  readonly stats: {
    floors: number;
    walls: number;
    pylons: number;
    slabs: number;
    foundation: number;
    openings: number;
    windows: number;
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
  { id: 'walls', label: 'Стены', color: '#9fb4c7' },
  { id: 'pylons', label: 'Пилоны', color: '#5f7d99' },
  { id: 'slabs', label: 'Плиты перекрытий', color: '#d7dee6' },
  { id: 'foundation', label: 'Фундаментная плита', color: '#7d8c9b' },
  { id: 'balconies', label: 'Балконные плиты', color: '#c0a98a' },
  { id: 'openings', label: 'Проёмы в стенах', color: '#12b4d6' },
  { id: 'windows', label: 'Окна', color: '#e6b84a' },
  { id: 'slabOpenings', label: 'Отверстия в плитах', color: '#a9bccd' },
  { id: 'foundationOpenings', label: 'Отверстия в фундаменте', color: '#a9bccd' },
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

function polygonAreaMm2(pts: readonly Pt2[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s) / 2;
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

function addBox(
  faces: SceneFace[],
  a: Vec3,
  b: Vec3,
  thicknessM: number,
  z0: number,
  z1: number,
  color: string,
  category: BuildingCategory,
  floor: number,
  alpha?: number,
): void {
  if (!(z1 - z0 > 1e-5)) return;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return;
  const nx = (-dy / len) * (thicknessM / 2);
  const ny = (dx / len) * (thicknessM / 2);
  const p0: Vec3 = { x: a.x - nx, y: a.y - ny, z: z0 };
  const p1: Vec3 = { x: b.x - nx, y: b.y - ny, z: z0 };
  const p2: Vec3 = { x: b.x + nx, y: b.y + ny, z: z0 };
  const p3: Vec3 = { x: a.x + nx, y: a.y + ny, z: z0 };
  const q0: Vec3 = { ...p0, z: z1 };
  const q1: Vec3 = { ...p1, z: z1 };
  const q2: Vec3 = { ...p2, z: z1 };
  const q3: Vec3 = { ...p3, z: z1 };
  const add = (pts: Vec3[]): void => {
    faces.push({ pts, color, category, floor, ...(alpha !== undefined ? { alpha } : {}) });
  };
  add([p0, p1, p2, p3]);
  add([q0, q1, q2, q3]);
  add([p0, p1, q1, q0]);
  add([p1, p2, q2, q1]);
  add([p2, p3, q3, q2]);
  add([p3, p0, q0, q3]);
}

interface SlabWorld {
  readonly topZ: number;
  readonly bottomZ: number;
  readonly ptsMm: readonly Pt2[];
  readonly holesMm: readonly (readonly Pt2[])[];
  readonly category: BuildingCategory;
  readonly thicknessM: number;
  readonly color: string;
  readonly floor: number;
}

function addSlabFaces(faces: SceneFace[], slab: SlabWorld, floor: number): void {
  const toRing = (pts: readonly Pt2[], z: number): Vec3[] =>
    pts.map((p) => ({ x: mm(p.x), y: mm(p.y), z }));
  const outerTop = toRing(slab.ptsMm, slab.topZ);
  const outerBottom = toRing(slab.ptsMm, slab.bottomZ);
  const holesTop = slab.holesMm.map((h) => toRing(h, slab.topZ));
  const holesBottom = slab.holesMm.map((h) => toRing(h, slab.bottomZ));
  faces.push({
    pts: outerTop,
    holes: holesTop,
    color: slab.color,
    category: slab.category,
    floor,
  });
  faces.push({
    pts: outerBottom,
    holes: holesBottom,
    color: slab.color,
    category: slab.category,
    floor,
  });
  const rings: { ring: readonly Pt2[]; holes: boolean }[] = [
    { ring: slab.ptsMm, holes: false },
    ...slab.holesMm.map((h) => ({ ring: h, holes: true })),
  ];
  for (const { ring, holes } of rings) {
    for (let i = 0; i < ring.length; i += 1) {
      const a = ring[i]!;
      const b = ring[(i + 1) % ring.length]!;
      faces.push({
        pts: [
          { x: mm(a.x), y: mm(a.y), z: slab.bottomZ },
          { x: mm(b.x), y: mm(b.y), z: slab.bottomZ },
          { x: mm(b.x), y: mm(b.y), z: slab.topZ },
          { x: mm(a.x), y: mm(a.y), z: slab.topZ },
        ],
        color: holes ? shade(slab.color, 0.82) : slab.color,
        category: slab.category,
        floor,
      });
    }
  }
  // полупрозрачные маркеры отверстий (отдельная категория в переключателе)
  for (const hole of slab.holesMm) {
    const cat: BuildingCategory =
      slab.category === 'foundation' ? 'foundationOpenings' : 'slabOpenings';
    const color = CATEGORY_COLOR.get(cat) ?? '#a9bccd';
    // простая заливка контура отверстия в верхней и нижней плоскостях
    faces.push({
      pts: toRing(hole, slab.topZ),
      color,
      alpha: 0.18,
      category: cat,
      floor,
    });
    faces.push({
      pts: toRing(hole, slab.bottomZ),
      color,
      alpha: 0.18,
      category: cat,
      floor,
    });
  }
}

interface OpeningSegment {
  readonly a: Pt2;
  readonly b: Pt2;
  readonly heightM: number;
  readonly category: 'openings' | 'windows';
  readonly key: string;
}

function buildOpeningSegments(floor: FloorPlan): OpeningSegment[] {
  const out: OpeningSegment[] = [];
  const pushPoly = (poly: { pts: readonly Pt2[]; closed: boolean }, heightMm: number, category: 'openings' | 'windows', idx: number): void => {
    const pts = poly.pts;
    const count = poly.closed ? pts.length : pts.length - 1;
    for (let i = 0; i < count; i += 1) {
      const a = pts[i]!;
      const b = pts[(i + 1) % pts.length]!;
      if (Math.hypot(b.x - a.x, b.y - a.y) < 1) continue;
      out.push({ a, b, heightM: mm(heightMm), category, key: `${category}-${idx}-${i}` });
    }
  };
  floor.openings.forEach((op, i) => pushPoly(op.poly, op.heightMm, 'openings', i));
  floor.windows.forEach((win, i) => pushPoly(win.poly, win.heightMm, 'windows', i));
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
  let statsWindows = 0;
  let statsWalls = 0;
  let statsPylons = 0;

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
        bottomZ: topZ - mm(slab.thicknessMm),
        ptsMm: slab.poly.pts,
        holesMm: holes,
        category: 'foundation',
        thicknessM: mm(slab.thicknessMm),
        color: CATEGORY_COLOR.get('foundation')!,
        floor: fp.floor,
      };
      foundationWorld.push(world);
      addSlabFaces(faces, world, fp.floor);
      statsFoundation += 1;
    }

    // верхние плиты этажа: самая большая по площади — основная, остальные — балконы
    const upperWorld: SlabWorld[] = [];
    let mainSlab = fp.slabs[0];
    let mainArea = -1;
    for (const slab of fp.slabs) {
      const area = polygonAreaMm2(slab.poly.pts);
      if (area > mainArea) {
        mainArea = area;
        mainSlab = slab;
      }
    }
    for (const slab of fp.slabs) {
      const isMain = slab === mainSlab;
      const category: BuildingCategory = isMain ? 'slabs' : 'balconies';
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
        bottomZ: topZ - mm(slab.thicknessMm),
        ptsMm: slab.poly.pts,
        holesMm: holes,
        category,
        thicknessM: mm(slab.thicknessMm),
        color: CATEGORY_COLOR.get(category)!,
        floor: fp.floor,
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
          const bottom = slab.topZ - slab.thicknessM;
          if (best === null || bottom < best) best = bottom;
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
          const z0 = zBot;
          const z1 = Math.min(zTop, zBot + seg.heightM);
          if (!(z1 > z0 + 0.01)) continue;
          cuts.push({ s0, s1, z0, z1, seg });
          if (!markerAdded.has(seg.key)) {
            markerAdded.add(seg.key);
            addBox(
              faces,
              { x: a.x + ux * s0, y: a.y + uy * s0, z: 0 },
              { x: a.x + ux * s1, y: a.y + uy * s1, z: 0 },
              mm(wall.thicknessMm),
              z0,
              z1,
              CATEGORY_COLOR.get(seg.category)!,
              seg.category,
              fp.floor,
              seg.category === 'windows' ? 0.42 : 0.22,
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
            addBox(
              faces,
              { x: a.x + ux * s0, y: a.y + uy * s0, z: 0 },
              { x: a.x + ux * s1, y: a.y + uy * s1, z: 0 },
              mm(wall.thicknessMm),
              piece.z0,
              piece.z1,
              CATEGORY_COLOR.get('walls')!,
              'walls',
              fp.floor,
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
        addBox(
          faces,
          { x: mm(aMm.x), y: mm(aMm.y), z: 0 },
          { x: mm(bMm.x), y: mm(bMm.y), z: 0 },
          mm(pylon.thicknessMm),
          zBot,
          zTop,
          CATEGORY_COLOR.get('pylons')!,
          'pylons',
          fp.floor,
        );
      }
    }

    statsOpenings += fp.openings.length;
    statsWindows += fp.windows.length;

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
    stats: {
      floors: floors.length,
      walls: statsWalls,
      pylons: statsPylons,
      slabs: statsSlabs,
      foundation: statsFoundation,
      openings: statsOpenings,
      windows: statsWindows,
    },
    warnings,
    bounds: { minX, maxX, minY, maxY, minZ, maxZ },
  };
}
