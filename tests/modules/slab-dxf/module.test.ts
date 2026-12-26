/**
 * Тесты модуля «Плита перекрытия по DXF: МКЭ и подбор арматуры».
 *
 * Тестовая плита — public/slab.dxf (из My_apps/slab.dxf, два отверстия,
 * 6 колонн, 8 пилонов, 3 стены, нагрузки LOAD_AR_P_0.5-1.0 и LOAD_AR_V_1.5-1.0).
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { designSlabCells, providedRebarAreaCm2, recommendMesh } from '../../../src/modules/slab-dxf/design';
import {
  parseBeamLayer,
  parseLineLoadLayer,
  parseLoadLayer,
  parsePointLoadLayer,
  parseSlabDxf,
} from '../../../src/modules/slab-dxf/dxf';
import { plateFeSelfTest, solveSlabFea } from '../../../src/modules/slab-dxf/fea';
import { slabDxf } from '../../../src/modules/slab-dxf/module';
import { calculateTributary } from '../../../src/modules/slab-dxf/tributary';
import type { FeaCell } from '../../../src/modules/slab-dxf/fea';
import type { ParamValues, ResultRow } from '../../../src/core/types';

const DXF = readFileSync(resolve(process.cwd(), 'public/slab.dxf'), 'utf8');

const resultCache = new WeakMap<ParamValues, ReturnType<typeof slabDxf.compute>>();

function calc(values: ParamValues): ReturnType<typeof slabDxf.compute> {
  const cached = resultCache.get(values);
  if (cached) return cached;
  const res = slabDxf.compute(values);
  resultCache.set(values, res);
  return res;
}

function rows(values: ParamValues): ResultRow[] {
  return calc(values).groups.flatMap((group) => [...group.rows]);
}

function row(label: string, values: ParamValues): ResultRow | undefined {
  return rows(values).find((item) => item.label === label);
}

function rowNumber(label: string, values: ParamValues): number {
  return Number(row(label, values)?.value);
}

function values(patch: ParamValues = {}): ParamValues {
  const base: ParamValues = {};
  for (const param of slabDxf.params) base[param.id] = param.default;
  return { ...base, dxf: DXF, ...patch };
}

describe('описание модуля', () => {
  it('относится к КЖ и требует расчёт по кнопке', () => {
    expect(slabDxf.sectionId).toBe('rc');
    expect(slabDxf.id).toBe('slab-dxf');
    expect(slabDxf.title).toContain('по DXF');
    expect(slabDxf.manualCompute).toBe(true);
    expect(slabDxf.params.find((p) => p.id === 'dxf')?.kind).toBe('file');
    expect(slabDxf.params.find((p) => p.id === 'method')?.default).toBe('limit');
    expect(slabDxf.params.find((p) => p.id === 'concrete')?.default).toBe('B25');
    expect(slabDxf.params.find((p) => p.id === 'rebar')?.default).toBe('A500');
  });
});

describe('парсер DXF и слои нагрузок', () => {
  it('разбирает тестовую плиту: контур, отверстия, опоры, нагрузки', () => {
    const { model, error } = parseSlabDxf(DXF);
    expect(error).toBeUndefined();
    expect(model).toBeDefined();
    if (!model) return;
    expect(model.slab.areaM2).toBeCloseTo(109.64, 2);
    expect(model.netAreaM2).toBeCloseTo(108.14, 2);
    expect(model.openings).toHaveLength(2);
    expect(model.columns).toHaveLength(6);
    expect(model.pylons).toHaveLength(8);
    expect(model.walls).toHaveLength(3);
    expect(model.loads).toHaveLength(2);
    expect(model.loads.map((l) => l.qDesign).sort()).toEqual([0.5, 1.5]);
    expect(model.loads.map((l) => l.layer).sort()).toEqual(['LOAD_AR_P_0.5-1.0', 'LOAD_AR_V_1.5-1.0']);
    expect(model.loads.map((l) => l.category).sort()).toEqual(['P', 'V']);
    expect(model.pointLoads).toHaveLength(3);
    expect(model.lineLoads).toHaveLength(3);
    expect(model.pointLoads.map((l) => l.fDesign).sort()).toEqual([1, 1, 2]);
    expect(model.lineLoads.map((l) => l.qDesign).sort()).toEqual([0.8, 1, 1]);
    expect(model.pointLoads.find((l) => l.layer === 'LOAD_PT_P_2.0-1.2')?.fNorm).toBeCloseTo(2 / 1.2, 6);
    expect(model.lineLoads.find((l) => l.layer === 'LOAD_LN_P_0.8-1.1')?.qNorm).toBeCloseTo(0.8 / 1.1, 6);
    expect(model.warnings).toHaveLength(0);
  });

  it('шаблон DXF содержит слои LOAD_AR, LOAD_PT и LOAD_LN', () => {
    for (const layer of [
      'LOAD_AR_P_0.5-1.0',
      'LOAD_AR_D_1.0-1.0',
      'LOAD_AR_V_1.5-1.0',
      'LOAD_PT_P_1.0-1.0',
      'LOAD_PT_D_1.0-1.0',
      'LOAD_PT_V_1.0-1.0',
      'LOAD_LN_P_1.0-1.0',
      'LOAD_LN_D_1.0-1.0',
      'LOAD_LN_V_1.0-1.0',
      'LOAD_PT_P_2.0-1.2',
      'LOAD_LN_P_0.8-1.1',
      'BEAM_500',
    ]) {
      expect(DXF).toContain(layer);
    }
    expect((DXF.match(/\r\nPOINT\r\n/g) ?? []).length).toBe(3);
    expect((DXF.match(/\r\nLOAD_LN_P_1\.0-1\.0\r\n/g) ?? []).length).toBe(3);
    expect(DXF).not.toContain('\r\nLOAD_0.5\r\n');
    expect(DXF).not.toContain('\r\nLOAD_1.5\r\n');
  });

  it('в шаблоне нет дублирующихся хендлов DXF', () => {
    const lines = DXF.split(/\r?\n/);
    const seen = new Set<string>();
    let dups = 0;
    for (let i = 0; i + 1 < lines.length; i += 2) {
      const code = (lines[i] ?? '').trim();
      const value = (lines[i + 1] ?? '').trim();
      if (code !== '5' && code !== '105') continue;
      if (seen.has(value)) dups += 1;
      seen.add(value);
    }
    expect(dups).toBe(0);
  });

  it('понимает формат LOAD_AR/PT/LN и старые алиасы', () => {
    expect(parseLoadLayer('LOAD_AR_P_0.55-1.1')).toEqual({ category: 'P', qDesign: 0.55, gammaF: 1.1 });
    expect(parseLoadLayer('LOAD_AR_D_0.33-1.1')).toEqual({ category: 'D', qDesign: 0.33, gammaF: 1.1 });
    expect(parseLoadLayer('LOAD_AR_V_1.95-1.3')).toEqual({ category: 'V', qDesign: 1.95, gammaF: 1.3 });
    expect(parseLoadLayer('LOAD_P_0.55-1.1')).toEqual({ category: 'P', qDesign: 0.55, gammaF: 1.1 });
    expect(parseLoadLayer('LOAD_D_0.33-1.1')).toEqual({ category: 'D', qDesign: 0.33, gammaF: 1.1 });
    expect(parseLoadLayer('LOAD_V_1.95-1.3')).toEqual({ category: 'V', qDesign: 1.95, gammaF: 1.3 });
    expect(parseLoadLayer('LOAD_1.5')).toEqual({ category: 'TOTAL', qDesign: 1.5, gammaF: 1 });
    expect(parseLoadLayer('LOAD_PT_P_1.0-1.0')).toBeNull();
    expect(parseLoadLayer('LOAD_LN_V_1.0-1.0')).toBeNull();
    expect(parseLoadLayer('OTHER')).toBeNull();
    expect(parsePointLoadLayer('LOAD_PT_P_2.0-1.2')).toEqual({ category: 'P', fDesign: 2, gammaF: 1.2 });
    expect(parsePointLoadLayer('LOAD_PT_V_3.5')).toEqual({ category: 'V', fDesign: 3.5, gammaF: 1 });
    expect(parsePointLoadLayer('LOAD_LN_P_1.0-1.0')).toBeNull();
    expect(parseLineLoadLayer('LOAD_LN_D_0.4-1.0')).toEqual({ category: 'D', qDesign: 0.4, gammaF: 1 });
    expect(parseLineLoadLayer('LOAD_PT_P_1.0-1.0')).toBeNull();
    expect(parseBeamLayer('BEAM_500')).toBe(500);
    expect(parseBeamLayer('BEAM_400.5')).toBe(400.5);
    expect(parseBeamLayer('SUP_BEAM')).toBeNull();
    expect(parseBeamLayer('BEAM_0')).toBeNull();
  });

  it('нормативное значение восстанавливается делением на γf', () => {
    const { model } = parseSlabDxf(DXF);
    expect(model).toBeDefined();
    if (!model) return;
    expect(model.loads.every((l) => Math.abs(l.qNorm - l.qDesign / l.gammaF) < 1e-12)).toBe(true);
    expect(model.pointLoads.every((l) => Math.abs(l.fNorm - l.fDesign / l.gammaF) < 1e-12)).toBe(true);
    expect(model.lineLoads.every((l) => Math.abs(l.qNorm - l.qDesign / l.gammaF) < 1e-12)).toBe(true);
  });

  it('без DXF выдаёт ошибку', () => {
    const res = slabDxf.compute(values({ dxf: '' }));
    expect(res.ok).toBe(false);
    expect(res.warnings.join(' ')).toContain('Загрузите DXF');
  });
});

describe('МКЭ: треугольная сетка и элемент Морли', () => {
  it('самопроверка на квадратной плите совпадает с решением Навье (допуск 5 %)', () => {
    const st = plateFeSelfTest();
    expect(st.elements).toBe(288);
    expect(Math.abs(st.ratio - 1)).toBeLessThan(0.05);
  });

  it('балка BEAM_500 — замкнутый контур, повышающий жёсткость плиты', () => {
    const entity = ['  0','LWPOLYLINE','  5','1660F','330','1F','100','AcDbEntity','  8','BEAM_500','100','AcDbPolyline',' 90','        5',' 70','        1',' 43','0.0',' 10','10500.0',' 20','1000.0',' 10','10800.0',' 20','1000.0',' 10','10800.0',' 20','6000.0',' 10','10500.0',' 20','6000.0',' 10','10500.0',' 20','1000.0'].join('\r\n') + '\r\n';
    const entStart = DXF.indexOf('  2\r\nENTITIES\r\n');
    const end = DXF.indexOf('\r\n  0\r\nENDSEC\r\n', entStart);
    const withBeam = DXF.slice(0, end + 2) + entity + DXF.slice(end + 2);
    const mBase = parseSlabDxf(DXF).model;
    const mWithBeam = parseSlabDxf(withBeam).model;
    expect(mBase).toBeDefined();
    expect(mWithBeam).toBeDefined();
    if (!mBase || !mWithBeam) return;
    expect(mBase.beams).toHaveLength(3);
    expect(mWithBeam.beams).toHaveLength(mBase.beams.length + 1);
    const addedBeam = mWithBeam.beams.find(
      (b) => Math.abs(b.polygon.centroid[0] - 10650) < 1 && Math.abs(b.polygon.centroid[1] - 3500) < 1,
    );
    expect(addedBeam).toBeDefined();
    expect(addedBeam?.heightMm).toBe(500);
    expect(mWithBeam.warnings).toHaveLength(0);
    const m0 = { ...mBase, beams: [] };
    const m1 = { ...mBase, beams: addedBeam ? [addedBeam] : [] };
    const opts = {
      thicknessMm: 200,
      eMpa: 6000,
      nu: 0.2,
      meshStepMm: 500,
      qAt: () => 1,
      loadMode: 'design' as const,
    };
    const s0 = solveSlabFea(m0, opts);
    const s1 = solveSlabFea(m1, opts);
    expect(s1.stats.nodes).toBeGreaterThan(s0.stats.nodes);
    expect(s1.stats.maxDeflectionMm).toBeLessThan(s0.stats.maxDeflectionMm * 0.98);
    expect(s1.stats.equilibriumErrorPercent).toBeLessThan(0.01);
    expect(s0.cells.every((c) => c.inBeam !== true)).toBe(true);
    expect(s1.cells.some((c) => c.inBeam === true)).toBe(true);
    const design = designSlabCells(
      s1.cells,
      { hMm: 200, aBottomMm: 27, aTopMm: 27, rb: 14.5, eb: 30000, ebNdm: 9000, rs: 435, es: 200000 },
      'limit',
    );
    const beamCells = design.cells.filter((c) => c.inBeam === true);
    expect(beamCells.length).toBeGreaterThan(0);
    for (const c of beamCells) {
      expect(c.asBottomX + c.asBottomY + c.asTopX + c.asTopY).toBe(0);
    }
    const slabCells = design.cells.filter((c) => c.inBeam !== true);
    const slabMaxTopX = Math.max(...slabCells.map((c) => c.asTopX));
    expect(design.maxima.asTopX.valueCm2PerM).toBeCloseTo(slabMaxTopX, 6);
    const slabCellsMoment = s1.cells.filter((c) => c.inBeam !== true);
    expect(s1.stats.maxMx).toBeCloseTo(Math.max(...slabCellsMoment.map((c) => c.mx)), 6);
    expect(s1.stats.minMy).toBeCloseTo(Math.min(...slabCellsMoment.map((c) => c.my)), 6);
  });
});

describe('полный расчёт тестовой плиты', () => {
  const v = values();
  const result = calc(v);

  it('расчёт выполняется, геометрия и равновесие сходятся', () => {
    expect(result.ok).toBe(true);
    expect(rowNumber('Чистая площадь плиты', v)).toBeCloseTo(108.14, 1);
    expect(rowNumber('Колонн', v)).toBe(6);
    expect(rowNumber('Пилонов', v)).toBe(8);
    expect(rowNumber('Узлов сетки', v)).toBe(1700);
    expect(rowNumber('Конечных элементов', v)).toBe(3187);
    expect(rowNumber('Максимальный размер КЭ (факт)', v)).toBeLessThanOrEqual(500);
    expect(rowNumber('Погрешность равновесия', v)).toBeLessThan(0.01);
    expect(rowNumber('Сумма реакций', v)).toBeCloseTo(rowNumber('Суммарная нагрузка', v), 1);
  });

  it('прогибы считаются при E = 0,2·Eb (максимум ≈ 2,23 мм)', () => {
    expect(rowNumber('Максимальный прогиб w', v)).toBeCloseTo(2.23, 1);
    expect(rowNumber('Минимальный прогиб', v)).toBeCloseTo(-0.45, 1);
  });

  it('моменты выводятся в тс·м/м с ожидаемыми экстремумами', () => {
    expect(row('Mx max', v)?.unit).toBe('тс·м/м');
    expect(rowNumber('Mx max', v)).toBeCloseTo(1.17, 2);
    expect(rowNumber('Mx min', v)).toBeCloseTo(-2.12, 2);
    expect(rowNumber('My max', v)).toBeCloseTo(0.67, 2);
    expect(rowNumber('My min', v)).toBeCloseTo(-2.88, 2);
  });

  it('подбор по предельным усилиям даёт ожидаемые площади и рекомендации', () => {
    expect(rowNumber('As снизу по X', v)).toBeCloseTo(1.55, 2);
    expect(rowNumber('As снизу по Y', v)).toBeCloseTo(0.88, 2);
    expect(rowNumber("A's сверху по X", v)).toBeCloseTo(2.83, 2);
    expect(rowNumber("A's сверху по Y", v)).toBeCloseTo(3.89, 2);
    expect(String(row("A's сверху по X", v)?.formula)).toContain('реком.');
  });

  it('в схеме и таблице выводятся сосредоточенные и линейные нагрузки', () => {
    const text = result.figures?.[0]?.svg ?? '';
    expect(text).toContain('POINT');
    expect(text).toContain('тс');
    expect(text).toContain('тс/м');
    expect(text).toContain('LOAD_PT_P_1.0-1.0');
    expect(text).toContain('LOAD_LN_P_0.8-1.1');
    expect(rows(v).find((r) => r.label === 'LOAD_PT_P_2.0-1.2')?.unit).toBe('тс');
    expect(rows(v).find((r) => r.label === 'LOAD_LN_P_1.0-1.0')?.unit).toBe('тс/м');
    expect(rowNumber('Точечных нагрузок', v)).toBe(3);
    expect(rowNumber('Линейных нагрузок', v)).toBe(3);
  });

  it('строит схему исходных данных и сетку КЭ вверху, затем четыре SVG-карты результатов', () => {
    expect(result.figures).toHaveLength(6);
    const input = result.figures?.[0];
    expect(input?.placement).toBe('top');
    expect(input?.svg).toContain('Схема исходных данных по DXF');
    expect(input?.svg).toContain('1.50 тс/м²');
    expect(input?.svg).toContain('колонны: 6');
    expect(input?.svg).toContain('пилоны: 8');
    const meshFig = result.figures?.[1];
    expect(meshFig?.placement).toBe('top');
    expect(meshFig?.svg).toContain('Сетка конечных элементов');
    expect(meshFig?.svg).toContain('треугольников: 3187');
    for (const figure of result.figures?.slice(2) ?? []) {
      expect(figure.svg).toContain('<svg');
      expect(figure.placement).toBe('after');
    }
    expect(result.figures?.[2]?.svg).toContain('Прогибы плиты');
    expect(result.figures?.[5]?.svg).toContain('As снизу по X');
  });

  it('режим НДМ использует Eb = 0,3·Eb и даёт близкие площади', () => {
    const vNdm = values({ method: 'ndm' });
    const r = calc(vNdm);
    expect(r.ok).toBe(true);
    expect(rowNumber("A's сверху по X", vNdm)).toBeCloseTo(2.85, 1);
    expect(rowNumber("A's сверху по Y", vNdm)).toBeCloseTo(3.90, 1);
  });

});

describe('подбор арматуры и рекомендации', () => {
  it('designSlabCells: знак момента определяет низ/верх и направление', () => {
    const base: FeaCell = {
      x0: 0, x1: 500, y0: 0, y1: 500, cx: 250, cy: 250,
      w: 0, mx: -1.495, my: 0.544, mxy: 0, q: 2,
    };
    const res = designSlabCells(
      [base],
      { hMm: 200, aBottomMm: 27, aTopMm: 27, rb: 14.5, eb: 30000, ebNdm: 9000, rs: 435, es: 200000 },
      'limit',
    );
    const cell = res.cells[0];
    expect(cell?.asTopX).toBeCloseTo(1.98, 1);
    expect(cell?.asBottomX).toBe(0);
    expect(cell?.asBottomY).toBeCloseTo(0.71, 1);
    expect(cell?.asTopY).toBe(0);
    expect(res.minConstructiveCm2PerM).toBeCloseTo(1.73, 2);
  });

  it('расстояния a и a’ учитываются раздельно для нижней и верхней арматуры', () => {
    const base: FeaCell = {
      x0: 0, x1: 500, y0: 0, y1: 500, cx: 250, cy: 250,
      w: 0, mx: 1.0, my: 0, mxy: 0, q: 2,
    };
    const sec = { hMm: 200, rb: 14.5, eb: 30000, ebNdm: 9000, rs: 435, es: 200000 };
    const def = designSlabCells([base], { ...sec, aBottomMm: 27, aTopMm: 27 }, 'limit');
    const noBottomChange = designSlabCells([base], { ...sec, aBottomMm: 27, aTopMm: 50 }, 'limit');
    const noTopChange = designSlabCells([base], { ...sec, aBottomMm: 50, aTopMm: 27 }, 'limit');
    expect(noBottomChange.cells[0]?.asBottomX).toBeCloseTo(def.cells[0]?.asBottomX ?? 0, 6);
    expect(noTopChange.cells[0]?.asBottomX).toBeGreaterThan(def.cells[0]?.asBottomX ?? 0);
    const negCell: FeaCell = { ...base, mx: -1.0 };
    const dNeg = designSlabCells([negCell], { ...sec, aBottomMm: 27, aTopMm: 27 }, 'limit');
    const tNeg = designSlabCells([negCell], { ...sec, aBottomMm: 27, aTopMm: 50 }, 'limit');
    expect(tNeg.cells[0]?.asTopX).toBeGreaterThan(dNeg.cells[0]?.asTopX ?? 0);
  });

  it('recommendMesh подбирает минимальную сетку по сортаменту', () => {
    expect(recommendMesh(0)).toBeNull();
    const mesh = recommendMesh(1.73);
    expect(mesh?.areaCm2).toBeGreaterThanOrEqual(1.73);
    expect(mesh?.areaCm2).toBeLessThan(2.0);
    expect([100, 150, 200, 250, 300]).toContain(mesh?.spacing);
  });

  it('некорректные параметры отвергаются', () => {
    expect(slabDxf.compute(values({ h: 0 })).ok).toBe(false);
    expect(slabDxf.compute(values({ a: 0 })).ok).toBe(false);
    expect(slabDxf.compute(values({ aTop: 0 })).ok).toBe(false);
    expect(slabDxf.compute(values({ aTop: 100, h: 200 })).ok).toBe(false);
    expect(slabDxf.compute(values({ a: 100, h: 200 })).ok).toBe(false);
    expect(slabDxf.compute(values({ concrete: 'B99' })).ok).toBe(false);
    expect(slabDxf.compute(values({ rebar: 'A999' })).ok).toBe(false);
    expect(slabDxf.compute(values({ method: 'idk' })).ok).toBe(false);
    expect(slabDxf.compute(values({ meshStep: 50 })).ok).toBe(false);
  });
});

describe('дополнительное армирование с отсечённой шкалой', () => {
  const countCells = (svg: string): number => (svg.match(/stroke-width="0\.35"/g) ?? []).length;

  it('providedRebarAreaCm2 считает площадь сетки на 1 м', () => {
    expect(providedRebarAreaCm2(12, 200)).toBeCloseTo(5.655, 3);
    expect(providedRebarAreaCm2(10, 100)).toBeCloseTo(7.85, 2);
    expect(Number.isNaN(providedRebarAreaCm2(99, 200))).toBe(true);
    expect(Number.isNaN(providedRebarAreaCm2(12, 0))).toBe(true);
  });

  it('описывает блок и четыре плана армирования с диаметром и шагом', () => {
    expect(slabDxf.extra?.label).toBe('Карты доп.армирования');
    expect(slabDxf.extra?.actionLabel).toBe('Отрисовать');
    const groups = slabDxf.extra?.groups ?? [];
    expect(groups.map((g) => g.id)).toEqual(['asBottomX', 'asBottomY', 'asTopX', 'asTopY']);
    for (const group of groups) {
      expect(group.params.map((p) => p.id)).toEqual(['d', 'spacing']);
      expect(group.params.every((p) => p.kind === 'select')).toBe(true);
      expect(group.summary?.({ d: '12', spacing: '200' })).toContain('5,66');
    }
  });

  it('строит четыре вида; клетки ниже границы не рисуются, шкала отсечена снизу', () => {
    const v = values();
    calc(v);
    const low: Record<string, Record<string, string>> = {};
    for (const id of ['asBottomX', 'asBottomY', 'asTopX', 'asTopY']) {
      low[id] = { d: '6', spacing: '300' };
    }
    const figures = slabDxf.extraFigures?.(v, low) ?? [];
    expect(figures).toHaveLength(4);
    expect(figures.every((f) => f.placement === 'after')).toBe(true);
    expect(figures.every((f) => f.title.startsWith('Дополнительное армирование'))).toBe(true);
    // Ø6 шаг 300 = 0,943 см²/м: снизу по Y максимум 0,784 — ниже границы, вид пустой.
    expect(countCells(figures[0]?.svg ?? '')).toBeGreaterThan(0);
    expect(countCells(figures[1]?.svg ?? '')).toBe(0);
    expect(figures[1]?.svg).toContain('Дополнительное армирование не требуется');
    expect(countCells(figures[2]?.svg ?? '')).toBeGreaterThan(0);
    expect(countCells(figures[3]?.svg ?? '')).toBeGreaterThan(0);
    expect(figures[0]?.svg).toContain('шкала отсечена снизу');
    expect(figures[0]?.svg).toContain('0,94');
    expect(figures[0]?.svg).toContain('Ø6 шаг 300');
  });

  it('при большой заданной сетке все клетки ниже границы — виды пустые', () => {
    const v = values();
    calc(v);
    const high: Record<string, Record<string, string>> = {};
    for (const id of ['asBottomX', 'asBottomY', 'asTopX', 'asTopY']) {
      high[id] = { d: '40', spacing: '100' };
    }
    const figures = slabDxf.extraFigures?.(v, high) ?? [];
    expect(figures).toHaveLength(4);
    for (const figure of figures) {
      expect(countCells(figure.svg)).toBe(0);
      expect(figure.svg).toContain('Дополнительное армирование не требуется');
    }
  });

  it('отвергает диаметр вне сортамента', () => {
    const v = values();
    calc(v);
    expect(() =>
      slabDxf.extraFigures?.(v, { asBottomX: { d: '99', spacing: '200' } }),
    ).toThrow(/Некорректный диаметр/);
  });
});

describe('грузовые площади и сила N на вертикальные конструкции', () => {
  it('делит плиту по ближайшим опорам и считает S и N', () => {
    const { model } = parseSlabDxf(DXF);
    expect(model).toBeDefined();
    if (!model) return;
    const tr = calculateTributary(model);
    expect(tr.zones).toHaveLength(17);
    expect(tr.zones.filter((z) => z.kind === 'column')).toHaveLength(6);
    expect(tr.zones.filter((z) => z.kind === 'pylon')).toHaveLength(8);
    expect(tr.zones.filter((z) => z.kind === 'wall')).toHaveLength(3);
    expect(tr.totalAreaM2).toBeCloseTo(108.14, 2);
    expect(tr.totalLoadT).toBeCloseTo(84.2, 1);
    const k1 = tr.zones.find((z) => z.id === 'К1');
    expect(k1?.areaM2).toBeCloseTo(5.06, 2);
    expect(k1?.loadT).toBeCloseTo(4.19, 1);
    const wall = tr.zones.find((z) => z.kind === 'wall');
    expect(wall?.wallLengthM).toBeCloseTo(2.0, 2);
    expect(wall?.loadT).toBeCloseTo(4.40, 1);
    expect(wall?.qLinearTPerM).toBeCloseTo(2.20, 2);
  });

  it('в расчёте плит больше нет чекбокса силы N', () => {
    expect(slabDxf.extraChecks).toBeUndefined();
    expect(slabDxf.extraCheck).toBeUndefined();
  });
});
