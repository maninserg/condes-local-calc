/**
 * Подбор арматуры плиты по моментам МКЭ:
 *  - метод предельных усилий (СП 63, п. 3.2.5–3.2.8, прямоугольная эпюра);
 *  - НДМ (трёхлинейная диаграмма бетона, Eb = 0,3·Eb для плит).
 *
 * Расчётная полоса — 1000 мм; для каждого элемента и направления:
 * M > 0 → растянутая арматура снизу, M < 0 → растянутая сверху (по |M|).
 * Крутящий момент Mxy в этой проверке не учитывается.
 */

import { BAR_SIZES, barAreaCm2 } from '../../core/rebar-sortament';
import type { FeaCell } from './fea';

const B = 1000;
const LAYERS = 200;
const EB0 = 0.002;
const EB2 = 0.0035;
const ES2 = 0.025;
const SB1 = 0.6;

export type SlabDesignMethod = 'limit' | 'ndm';

export interface DesignSection {
  readonly hMm: number;
  /** Расстояние до центра нижней (растянутой при M > 0) арматуры, мм. */
  readonly aBottomMm: number;
  /** Расстояние до центра верхней (растянутой при M < 0) арматуры, мм. */
  readonly aTopMm: number;
  readonly rb: number;
  readonly eb: number;
  /** Eb с коэффициентом 0,3 для плит (НДМ). */
  readonly ebNdm: number;
  readonly rs: number;
  readonly es: number;
}

export interface DesignedCell extends FeaCell {
  readonly asBottomX: number;
  readonly asBottomY: number;
  readonly asTopX: number;
  readonly asTopY: number;
}

export interface DesignMax {
  readonly valueCm2PerM: number;
  readonly atMm: readonly [number, number];
  readonly recommended: RecommendedMesh | null;
}

export interface RecommendedMesh {
  readonly d: number;
  readonly spacing: number;
  readonly areaCm2: number;
}

export interface DesignResult {
  readonly cells: readonly DesignedCell[];
  readonly maxima: {
    readonly asBottomX: DesignMax;
    readonly asBottomY: DesignMax;
    readonly asTopX: DesignMax;
    readonly asTopY: DesignMax;
  };
  readonly minConstructiveCm2PerM: number;
  readonly warnings: readonly string[];
}

function concreteStress(eps: number, rb: number, eb: number): number {
  if (eps <= 0) return 0;
  const sb1 = SB1 * rb;
  const eb1 = sb1 / eb;
  if (eps <= eb1) return eb * eps;
  if (eps <= EB0) return sb1 + ((rb - sb1) * (eps - eb1)) / (EB0 - eb1);
  return rb;
}

function steelStress(eps: number, rs: number, es: number): number {
  return Math.max(-rs, Math.min(rs, es * eps));
}

interface MomentAreaPoint {
  readonly m: number;
  readonly as: number;
}

function buildNdmTable(section: DesignSection, h0: number): MomentAreaPoint[] {
  const h = section.hMm;
  const zb = h / 2 - h0;
  const xMin = (h0 * EB2) / (EB2 + ES2);
  const atX = (x: number): MomentAreaPoint | null => {
    if (!(x > 1e-6) || x >= h0) return null;
    let epsTop: number;
    let epsBottomComp: number;
    if (x >= xMin) {
      epsTop = EB2;
      epsBottomComp = EB2 * (1 - h0 / x);
      if (epsBottomComp < -ES2 - 1e-9) return null;
    } else {
      epsTop = (ES2 * x) / (h0 - x);
      if (epsTop > EB2 + 1e-9) return null;
      epsBottomComp = -ES2;
    }
    const dz = h / LAYERS;
    const area = B * dz;
    let c = 0;
    let m = 0;
    for (let i = 0; i < LAYERS; i += 1) {
      const z = (i + 0.5) * dz;
      const eps = epsTop * (1 - z / x);
      const sigma = concreteStress(eps, section.rb, section.ebNdm);
      c += sigma * area;
      m += sigma * area * (h / 2 - z);
    }
    const sigmaSteel = steelStress(epsBottomComp, section.rs, section.es);
    if (!(sigmaSteel < -1e-9)) return null;
    const as = -c / sigmaSteel;
    if (!Number.isFinite(as) || as < 0) return null;
    return { m: m + sigmaSteel * as * zb, as };
  };
  const points: MomentAreaPoint[] = [];
  const xa = 0.05;
  const xb = h0 * (1 - 1e-5);
  const steps = 1200;
  let lastM = -1;
  let lastAs = -1;
  for (let i = 0; i <= steps; i += 1) {
    const x = xa + ((xb - xa) * i) / steps;
    const r = atX(x);
    if (!r) continue;
    if (r.m > lastM + 1e-6 && r.as >= lastAs - 1e-6) {
      points.push(r);
      lastM = r.m;
      lastAs = r.as;
    }
  }
  return points;
}

function invertNdm(table: readonly MomentAreaPoint[], mNmm: number, maxMoment: number): number {
  if (!(mNmm > 0)) return 0;
  if (mNmm > maxMoment) {
    throw new Error(
      `Момент ${(mNmm / 1e6).toFixed(2)} кН·м превышает несущую способность одиночного армирования по НДМ.`,
    );
  }
  let lo = 0;
  let hi = table.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if ((table[mid]?.m ?? 0) < mNmm) lo = mid;
    else hi = mid;
  }
  const a = table[lo];
  const b = table[hi];
  if (!a || !b) return 0;
  const t = b.m === a.m ? 0 : (mNmm - a.m) / (b.m - a.m);
  return a.as + (b.as - a.as) * Math.max(0, Math.min(1, t));
}

export function recommendMesh(areaCm2: number): RecommendedMesh | null {
  if (!(areaCm2 > 0)) return null;
  const spacings = [100, 150, 200, 250, 300];
  let best: RecommendedMesh | null = null;
  for (const spacing of spacings) {
    for (const size of BAR_SIZES) {
      const perM = (1000 / spacing) * size.areaCm2;
      if (perM + 1e-6 < areaCm2) continue;
      if (
        !best ||
        perM < best.areaCm2 - 1e-6 ||
        (Math.abs(perM - best.areaCm2) < 1e-6 && spacing > best.spacing)
      ) {
        best = { d: size.d, spacing, areaCm2: perM };
      }
    }
  }
  return best;
}

/**
 * Подбирает арматуру по полю моментов МКЭ.
 * @param cells элементы МКЭ (моменты в тс·м/м)
 * @param section сечение полосы и материалы
 * @param method метод: предельные усилия или НДМ
 */
export function designSlabCells(
  cells: readonly FeaCell[],
  section: DesignSection,
  method: SlabDesignMethod,
): DesignResult {
  const h0Bottom = section.hMm - section.aBottomMm;
  const h0Top = section.hMm - section.aTopMm;
  const minBottomMm2 = 0.001 * B * h0Bottom;
  const minTopMm2 = 0.001 * B * h0Top;
  const warnings: string[] = [];

  const ndmBottom = method === 'ndm' ? buildNdmTable(section, h0Bottom) : [];
  const ndmTop = method === 'ndm' ? buildNdmTable(section, h0Top) : [];
  const maxNdmBottom = ndmBottom[ndmBottom.length - 1]?.m ?? 0;
  const maxNdmTop = ndmTop[ndmTop.length - 1]?.m ?? 0;

  const limitAsMm2 = (h0: number, aComp: number, mKnm: number): number => {
    if (!(mKnm > 0)) return 0;
    const M = mKnm * 1e6;
    const alphaM = M / (section.rb * B * h0 * h0);
    const xiR = 0.8 / (1 + section.rs / section.es / EB2);
    const alphaR = xiR * (1 - 0.5 * xiR);
    if (alphaM <= alphaR) {
      return (section.rb * B * h0 * (1 - Math.sqrt(Math.max(0, 1 - 2 * alphaM)))) / section.rs;
    }
    const asTop = (M - alphaR * section.rb * B * h0 * h0) / (section.rs * (h0 - aComp));
    warnings.push('Момент превышает граничное значение αR: требуется расчётная сжатая арматура.');
    return (section.rb * B * h0 * xiR) / section.rs + asTop;
  };

  const requiredBottomMm2 = (mKnm: number): number => {
    if (!(mKnm > 0)) return 0;
    if (method === 'ndm') return invertNdm(ndmBottom, mKnm * 1e6, maxNdmBottom);
    return limitAsMm2(h0Bottom, section.aTopMm, mKnm);
  };
  const requiredTopMm2 = (mKnm: number): number => {
    if (!(mKnm > 0)) return 0;
    if (method === 'ndm') return invertNdm(ndmTop, mKnm * 1e6, maxNdmTop);
    return limitAsMm2(h0Top, section.aBottomMm, mKnm);
  };

  const designed: DesignedCell[] = cells.map((c) => {
    if (c.inBeam === true) {
      // балка — не плита: армирование плиты в её контуре не подбирается
      return { ...c, asBottomX: 0, asTopX: 0, asBottomY: 0, asTopY: 0 };
    }
    const mxKn = c.mx * 9.80665; // тс·м/м → кН·м/м
    const myKn = c.my * 9.80665;
    return {
      ...c,
      asBottomX: requiredBottomMm2(Math.max(0, mxKn)) / 100,
      asTopX: requiredTopMm2(Math.max(0, -mxKn)) / 100,
      asBottomY: requiredBottomMm2(Math.max(0, myKn)) / 100,
      asTopY: requiredTopMm2(Math.max(0, -myKn)) / 100,
    };
  });

  const keys = ['asBottomX', 'asBottomY', 'asTopX', 'asTopY'] as const;
  const maxima = {} as Record<(typeof keys)[number], DesignMax>;
  const slabDesigned = designed.filter((c) => c.inBeam !== true);
  for (const key of keys) {
    let best = slabDesigned[0];
    for (const c of slabDesigned) {
      if (best === undefined || c[key] > best[key]) best = c;
    }
    const value = best?.[key] ?? 0;
    const at: [number, number] = [Math.round(best?.cx ?? 0), Math.round(best?.cy ?? 0)];
    const minMm2 = key.startsWith('asBottom') ? minBottomMm2 : minTopMm2;
    const needCm2 = Math.max(value, minMm2 / 100);
    maxima[key] = { valueCm2PerM: value, atMm: at, recommended: recommendMesh(needCm2) };
  }

  return {
    cells: designed,
    maxima,
    minConstructiveCm2PerM: minBottomMm2 / 100,
    warnings: [...new Set(warnings)],
  };
}

/** Проверка, что диаметр есть в сортаменте. */
export function hasBarDiameter(d: number): boolean {
  return barAreaCm2(d) !== undefined;
}

/**
 * Обеспеченная площадь арматуры на 1 м плиты при заданном диаметре и шаге.
 * @param d диаметр стержня, мм
 * @param spacingMm шаг стержней, мм
 * @returns площадь, см²/м; NaN, если диаметр не из сортамента или шаг некорректен
 */
export function providedRebarAreaCm2(d: number, spacingMm: number): number {
  const area = barAreaCm2(d);
  if (area === undefined || !(spacingMm > 0)) return Number.NaN;
  return (area * 1000) / spacingMm;
}
