/**
 * Расчёт плиты перекрытия по DXF: МКЭ на нерегулярной треугольной сетке (элемент Морли) и подбор арматуры по СП 63.
 *
 * Исходные данные — ASCII DXF со слоями SLAB_CONTOUR, SLAB_OPENING,
 * SUP_COLUMN, SUP_PYLON, SUP_WALL, балки BEAM_<H> (замкнутая полилиния, высота H
 * от верха перекрытия), площадные LOAD_AR_P/D/V_<q>-<γf>,
 * сосредоточенные LOAD_PT_... (POINT) и линейные LOAD_LN_... (LWPOLYLINE)
 * (см. памятку dxf-memo.html). Расчёт запускается только по кнопке.
 */

import { fmtNumber } from '../../core/format';
import { BAR_SIZES } from '../../core/rebar-sortament';
import type {
  CalcModule,
  CalcResult,
  ExtraValues,
  ParamDef,
  ParamValues,
  ResultFigure,
  ResultGroup,
  ResultRow,
} from '../../core/types';
import { CONCRETE, REBAR } from '../ndm-bending/module';
import { designSlabCells, providedRebarAreaCm2, type DesignResult } from './design';
import { parseLoadLayer, parseSlabDxf, pointInPolygon, type ParsedSlabDxf } from './dxf';
import { solveSlabFea, TF_TO_KN, type FeaCell, type FeaSolution } from './fea';
import {
  renderDeflectionMap,
  renderInputDiagram,
  renderMeshDiagram,
  renderMxMap,
  renderMyMap,
  renderRebarComposite,
  renderRebarCutoffMap,
} from './svg';


function num(values: ParamValues, id: string): number {
  const raw = values[id];
  return typeof raw === 'number' ? raw : Number(String(raw).replace(',', '.'));
}

function failure(message: string): CalcResult {
  return { ok: false, groups: [], warnings: [message], notes: [] };
}

function meshText(rec: { d: number; spacing: number; areaCm2: number } | null): string {
  if (!rec) return 'не подобрано';
  return `Ø${rec.d} шаг ${rec.spacing} мм (${fmtNumber(rec.areaCm2, 2)} см²/м)`;
}

function loadSumAt(
  model: ParsedSlabDxf,
  mode: 'design' | 'norm',
): (xMm: number, yMm: number) => number {
  return (xMm, yMm) => {
    let q = 0;
    for (const load of model.loads) {
      if (!pointInPolygon(xMm, yMm, load.polygon.pts)) continue;
      q += mode === 'design' ? load.qDesign : load.qNorm;
    }
    return q;
  };
}

/** Четыре плана армирования для блока дополнительного армирования. */
const EXTRA_PLANS = [
  { id: 'asBottomX', field: 'asBottomX', label: 'As снизу по X (Mx > 0)' },
  { id: 'asBottomY', field: 'asBottomY', label: 'As снизу по Y (My > 0)' },
  { id: 'asTopX', field: 'asTopX', label: "A’s сверху по X (Mx < 0)" },
  { id: 'asTopY', field: 'asTopY', label: "A’s сверху по Y (My < 0)" },
] as const;

const EXTRA_SPACINGS = [100, 150, 200, 250, 300] as const;

const DIAMETER_OPTIONS = BAR_SIZES.map((size) => ({ value: String(size.d), label: `Ø${size.d}` }));

/** Поля одной группы дополнительного блока: диаметр и шаг сетки. */
function extraParams(): readonly ParamDef[] {
  return [
    {
      id: 'd',
      label: 'Диаметр d',
      unit: 'мм',
      kind: 'select',
      default: '10',
      options: DIAMETER_OPTIONS,
    },
    {
      id: 'spacing',
      label: 'Шаг s',
      unit: 'мм',
      kind: 'select',
      default: '200',
      options: EXTRA_SPACINGS.map((s) => ({ value: String(s), label: String(s) })),
    },
  ];
}

/** Читает диаметр, шаг и обеспеченную площадь одного плана армирования. */
function readExtraPlan(extra: ExtraValues, id: string): { d: number; spacing: number; area: number } {
  const group = extra[id] ?? {};
  const d = Number(group.d ?? 10);
  const spacing = Number(group.spacing ?? 200);
  const area = providedRebarAreaCm2(d, spacing);
  if (!Number.isFinite(area)) {
    throw new Error(`Некорректный диаметр или шаг арматуры для плана «${id}».`);
  }
  return { d, spacing, area };
}

interface SlabAnalysis {
  readonly model: ParsedSlabDxf;
  readonly design: DesignResult;
  readonly cells: readonly FeaCell[];
  readonly designSolution: FeaSolution;
  readonly normSolution: FeaSolution;
}

const analysisCache = new WeakMap<ParamValues, SlabAnalysis>();

/** Разбор DXF, МКЭ и подбор арматуры — общая основа расчёта и дополнительных видов. */
function analyse(
  values: ParamValues,
):
  | { readonly ok: true; readonly data: SlabAnalysis }
  | { readonly ok: false; readonly message: string } {
  const dxfText = String(values.dxf ?? '');
  if (dxfText.trim() === '') return { ok: false, message: 'Загрузите DXF-файл плиты.' };
  const parsed = parseSlabDxf(dxfText);
  if (!parsed.model) return { ok: false, message: parsed.error ?? 'Не удалось разобрать DXF.' };
  const model = parsed.model;

  const hMm = num(values, 'h');
  const aMm = num(values, 'a');
  const aTopMm = num(values, 'aTop');
  const meshStep = num(values, 'meshStep');
  const methodRaw = String(values.method ?? 'limit');
  const concrete = CONCRETE[String(values.concrete ?? '')];
  const rebar = REBAR[String(values.rebar ?? '')];
  if (!concrete || !rebar) return { ok: false, message: 'Неизвестный класс бетона или арматуры.' };
  if (methodRaw !== 'limit' && methodRaw !== 'ndm') {
    return { ok: false, message: 'Неизвестный метод подбора арматуры.' };
  }
  if (!Number.isFinite(hMm) || hMm < 50) {
    return { ok: false, message: 'Толщина плиты должна быть не менее 50 мм.' };
  }
  if (!Number.isFinite(aMm) || aMm <= 0 || aMm >= hMm / 2) {
    return {
      ok: false,
      message: 'Расстояние a до нижней арматуры должно быть больше 0 и меньше половины толщины плиты.',
    };
  }
  if (!Number.isFinite(aTopMm) || aTopMm <= 0 || aTopMm >= hMm / 2) {
    return {
      ok: false,
      message: 'Расстояние a’ до верхней арматуры должно быть больше 0 и меньше половины толщины плиты.',
    };
  }
  if (!Number.isFinite(meshStep) || meshStep < 100) {
    return { ok: false, message: 'Максимальный размер КЭ должен быть не менее 100 мм.' };
  }

  const eMpa = concrete.eb * 0.2; // для плит: E = 0,2·Eb
  const designSolution = solveSlabFea(model, {
    thicknessMm: hMm,
    eMpa,
    nu: 0.2,
    meshStepMm: meshStep,
    qAt: loadSumAt(model, 'design'),
    loadMode: 'design',
  });
  const allGammaOne =
    model.loads.every((l) => Math.abs(l.gammaF - 1) < 1e-9) &&
    model.pointLoads.every((l) => Math.abs(l.gammaF - 1) < 1e-9) &&
    model.lineLoads.every((l) => Math.abs(l.gammaF - 1) < 1e-9);
  const normSolution = allGammaOne
    ? designSolution
    : solveSlabFea(model, {
        thicknessMm: hMm,
        eMpa,
        nu: 0.2,
        meshStepMm: meshStep,
        qAt: loadSumAt(model, 'norm'),
        loadMode: 'norm',
      });
  const cells = designSolution.cells.map((c, i) => ({
    ...c,
    w: normSolution.cells[i]?.w ?? c.w,
  }));
  const design = designSlabCells(
    cells,
    {
      hMm,
      aBottomMm: aMm,
      aTopMm,
      rb: concrete.rb,
      eb: concrete.eb,
      ebNdm: concrete.eb * 0.3,
      rs: rebar.rs,
      es: rebar.es,
    },
    methodRaw,
  );
  const data: SlabAnalysis = { model, design, cells, designSolution, normSolution };
  analysisCache.set(values, data);
  return { ok: true, data };
}

function cachedAnalysis(values: ParamValues): SlabAnalysis {
  const cached = analysisCache.get(values);
  if (cached) return cached;
  const analysis = analyse(values);
  if (!analysis.ok) throw new Error(analysis.message);
  return analysis.data;
}

/** Описание модуля. */
export const slabDxf: CalcModule = {
  id: 'slab-dxf',
  sectionId: 'rc',
  title: 'Плита перекрытия по DXF: МКЭ и подбор арматуры',
  subtitle:
    'Загрузка DXF с контуром, отверстиями, опорами и нагрузками; нерегулярная сетка КЭ, МКЭ плиты и подбор арматуры по СП 63',
  standard: 'СП 63.13330.2018, п. 8.1.20–8.1.30; СП 20.13330.2016; ГОСТ 34028-2016',
  description:
    'Расчёт плоской железобетонной плиты перекрытия по DXF: контур и отверстия, колонны/пилоны/стены ' +
    'с обрезкой по контуру, балки BEAM_<H> как часть плиты с повышенной изгибной жёсткостью, ' +
    'площадные (LOAD_AR), сосредоточенные (LOAD_PT, POINT) и линейные ' +
    '(LOAD_LN, LWPOLYLINE) нагрузки с расчётным значением и γf; МКЭ плиты ' +
    'на нерегулярной треугольной сетке (элемент Морли) с прогибами (E = 0,2·Eb для плит) и моментами в тс·м/м; подбор арматуры по предельным усилиям или ' +
    'НДМ (Eb = 0,3·Eb) с рекомендуемой сеткой.',
  tolerancePercent: 5,
  manualCompute: true,

  params: [
    {
      id: 'dxf',
      label: 'Файл DXF плиты',
      kind: 'file',
      default: '',
      memoHref: './dxf-memo.html?v=11',
      exampleHref: './slab.dxf?v=9',
      exampleLabel: 'Загрузить пример',
      hint: 'ASCII DXF с согласованными слоями; расчёт выполняется по кнопке «Рассчитать»',
    },
    { id: 'h', label: 'Толщина плиты h', unit: 'мм', kind: 'number', default: 200, min: 50, max: 1000, step: 10 },
    { id: 'a', label: 'Расстояние до центра нижней арматуры a', unit: 'мм', kind: 'number', default: 27, min: 10, max: 100, step: 1 },
    { id: 'aTop', label: 'Расстояние до центра верхней арматуры a’', unit: 'мм', kind: 'number', default: 27, min: 10, max: 100, step: 1 },
    {
      id: 'concrete',
      label: 'Класс бетона',
      kind: 'select',
      default: 'B25',
      options: Object.keys(CONCRETE).map((value) => ({ value, label: value })),
    },
    {
      id: 'rebar',
      label: 'Класс арматуры',
      kind: 'select',
      default: 'A500',
      options: Object.keys(REBAR).map((value) => ({ value, label: value })),
    },
    {
      id: 'method',
      label: 'Метод подбора арматуры',
      kind: 'select',
      default: 'limit',
      options: [
        { value: 'limit', label: 'Предельные усилия (СП 63)' },
        { value: 'ndm', label: 'НДМ (Eb = 0,3·Eb для плит)' },
      ],
    },
    { id: 'meshStep', label: 'Максимальный размер КЭ', unit: 'мм', kind: 'number', default: 500, min: 100, max: 2000, step: 50, hint: 'Нерегулярная треугольная сетка Делоне; шаг меньше — точнее, но дольше расчёт' },
  ],

  /** Блок дополнительного армирования: четыре плана с выбором диаметра и шага. */
  extra: {
    label: 'Карты доп.армирования',
    actionLabel: 'Отрисовать',
    groups: EXTRA_PLANS.map((plan) => ({
      id: plan.id,
      label: plan.label,
      params: extraParams(),
      summary: (groupValues: ParamValues): string => {
        const d = Number(groupValues.d);
        const spacing = Number(groupValues.spacing);
        const area = providedRebarAreaCm2(d, spacing);
        return Number.isFinite(area)
          ? `Ø${d} шаг ${spacing} мм → ${fmtNumber(area, 2)} см²/м`
          : '—';
      },
    })),
  },

  /**
   * Выполняет расчёт плиты по DXF.
   * @param values значения параметров
   */
  compute(values: ParamValues): CalcResult {
    const analysis = analyse(values);
    if (!analysis.ok) return failure(analysis.message);
    const { model, design, cells, designSolution, normSolution } = analysis.data;
    const methodRaw = String(values.method ?? 'limit');
    const hMm = num(values, 'h');

    const warnings = [...model.warnings, ...design.warnings];
    const meshAreaErr = Math.abs(designSolution.mesh.areaM2 - model.netAreaM2) / Math.max(1, model.netAreaM2);
    if (meshAreaErr > 0.005) {
      warnings.push(`Площадь сетки отличается от площади плиты на ${(meshAreaErr * 100).toFixed(2)} % — проверьте контур и отверстия.`);
    }
    if (model.loads.length === 0 && model.pointLoads.length === 0 && model.lineLoads.length === 0) {
      warnings.push('Нагрузки в DXF не заданы — результаты нулевые.');
    }
    for (const beam of model.beams) {
      if (beam.heightMm <= hMm) {
        warnings.push(
          `Балка на слое ${beam.layer}: высота ${fmtNumber(beam.heightMm, 0)} мм не больше толщины плиты ${fmtNumber(hMm, 0)} мм — жёсткость не увеличена.`,
        );
      }
    }
    const beamLayers = new Map<string, { heightMm: number; count: number }>();
    for (const beam of model.beams) {
      const prev = beamLayers.get(beam.layer);
      if (prev) prev.count += 1;
      else beamLayers.set(beam.layer, { heightMm: beam.heightMm, count: 1 });
    }
    const beamRows: ResultRow[] = [...beamLayers.entries()].map(([layer, info]) => ({
      label: `Балка ${layer}`,
      value: info.count,
      unit: 'шт.',
      formula: `высота от верха перекрытия ${fmtNumber(info.heightMm, 0)} мм`,
      digits: 0,
    }));
    const maxBottom = Math.max(design.maxima.asBottomX.valueCm2PerM, design.maxima.asBottomY.valueCm2PerM);
    const maxTop = Math.max(design.maxima.asTopX.valueCm2PerM, design.maxima.asTopY.valueCm2PerM);
    const methodLabel = methodRaw === 'ndm' ? 'НДМ (Eb = 0,3·Eb для плит)' : 'Предельные усилия (СП 63)';

    const rowMax = (key: keyof typeof design.maxima, label: string, formula: string): ResultRow => {
      const m = design.maxima[key];
      return {
        label,
        value: m.valueCm2PerM,
        unit: 'см²/м',
        formula: `${formula}; x=${m.atMm[0]} мм, y=${m.atMm[1]} мм; реком. ${meshText(m.recommended)}`,
        digits: 2,
      };
    };

    const loadLayers = new Map<string, { category: string; qDesign: number; gammaF: number; count: number }>();
    for (const load of model.loads) {
      const prev = loadLayers.get(load.layer);
      if (prev) prev.count += 1;
      else {
        const info = parseLoadLayer(load.layer);
        loadLayers.set(load.layer, {
          category: info?.category ?? 'TOTAL',
          qDesign: load.qDesign,
          gammaF: load.gammaF,
          count: 1,
        });
      }
    }
    const loadRows: ResultRow[] = [...loadLayers.entries()].map(([layer, info]) => ({
      label: layer,
      value: info.qDesign,
      unit: 'тс/м²',
      formula: `γf = ${fmtNumber(info.gammaF, 2)}; нормативная ${fmtNumber(info.qDesign / info.gammaF, 3)}; категория ${info.category}; полигонов ${info.count}`,
      digits: 3,
    }));

    const pointLayers = new Map<string, { category: string; fDesign: number; gammaF: number; count: number }>();
    for (const load of model.pointLoads) {
      const prev = pointLayers.get(load.layer);
      if (prev) prev.count += 1;
      else {
        pointLayers.set(load.layer, {
          category: load.category,
          fDesign: load.fDesign,
          gammaF: load.gammaF,
          count: 1,
        });
      }
    }
    const pointRows: ResultRow[] = [...pointLayers.entries()].map(([layer, info]) => ({
      label: layer,
      value: info.fDesign,
      unit: 'тс',
      formula: `γf = ${fmtNumber(info.gammaF, 2)}; нормативная ${fmtNumber(info.fDesign / info.gammaF, 3)}; категория ${info.category}; точек ${info.count}; всего N = ${fmtNumber(info.fDesign * info.count, 2)} тс`,
      digits: 3,
    }));

    const lineLayers = new Map<string, { category: string; qDesign: number; gammaF: number; count: number; lengthM: number }>();
    for (const load of model.lineLoads) {
      const pts = load.closed ? [...load.pts, load.pts[0]!] : load.pts;
      let lengthMm = 0;
      for (let i = 0; i < pts.length - 1; i += 1) {
        const a = pts[i];
        const b = pts[i + 1];
        if (a && b) lengthMm += Math.hypot(b[0] - a[0], b[1] - a[1]);
      }
      const prev = lineLayers.get(load.layer);
      if (prev) {
        prev.count += 1;
        prev.lengthM += lengthMm / 1000;
      } else {
        lineLayers.set(load.layer, {
          category: load.category,
          qDesign: load.qDesign,
          gammaF: load.gammaF,
          count: 1,
          lengthM: lengthMm / 1000,
        });
      }
    }
    const lineRows: ResultRow[] = [...lineLayers.entries()].map(([layer, info]) => ({
      label: layer,
      value: info.qDesign,
      unit: 'тс/м',
      formula: `γf = ${fmtNumber(info.gammaF, 2)}; нормативная ${fmtNumber(info.qDesign / info.gammaF, 3)}; категория ${info.category}; линий ${info.count}; длина ${fmtNumber(info.lengthM, 2)} м; всего N = ${fmtNumber(info.qDesign * info.lengthM, 2)} тс`,
      digits: 3,
    }));
    const allLoadRows: ResultRow[] = [
      ...loadRows,
      ...pointRows,
      ...lineRows,
      { label: 'Точечных нагрузок', value: model.pointLoads.length, unit: 'шт.', digits: 0 },
      { label: 'Линейных нагрузок', value: model.lineLoads.length, unit: 'шт.', digits: 0 },
    ];

    const groups: ResultGroup[] = [
      {
        title: 'Результат',
        rows: [
          {
            label: 'Максимальный прогиб w',
            value: normSolution.stats.maxDeflectionMm,
            unit: 'мм',
            formula: 'МКЭ, элемент Морли; E = 0,2·Eb, нормативные нагрузки',
            emphasis: true,
            digits: 2,
          },
          {
            label: 'Максимальная требуемая арматура снизу',
            value: maxBottom,
            unit: 'см²/м',
            formula: `с учётом конструктивного минимума ${fmtNumber(design.minConstructiveCm2PerM, 2)} см²/м`,
            emphasis: true,
            digits: 2,
          },
          {
            label: 'Максимальная требуемая арматура сверху',
            value: maxTop,
            unit: 'см²/м',
            formula: 'по Mx < 0 и My < 0',
            emphasis: true,
            digits: 2,
          },
          { label: 'Метод подбора арматуры', value: methodLabel },
        ],
      },
      {
        title: 'Геометрия плиты',
        rows: [
          { label: 'Площадь по наружному контуру', value: model.slab.areaM2, unit: 'м²', digits: 2 },
          { label: 'Площадь отверстий', value: model.slab.areaM2 - model.netAreaM2, unit: 'м²', digits: 2 },
          { label: 'Чистая площадь плиты', value: model.netAreaM2, unit: 'м²', digits: 2 },
          { label: 'Отверстий', value: model.openings.length, unit: 'шт.', digits: 0 },
          { label: 'Колонн', value: model.columns.length, unit: 'шт.', digits: 0 },
          { label: 'Пилонов', value: model.pylons.length, unit: 'шт.', digits: 0 },
          { label: 'Стен', value: model.walls.length, unit: 'шт.', digits: 0 },
          { label: 'Балок', value: model.beams.length, unit: 'шт.', digits: 0 },
          ...beamRows,
          { label: 'Габарит плиты', value: `${fmtNumber(model.slab.bbox.maxX - model.slab.bbox.minX, 0)} × ${fmtNumber(model.slab.bbox.maxY - model.slab.bbox.minY, 0)}`, unit: 'мм' },
        ],
      },
      {
        title: 'Нагрузки из DXF',
        rows:
          model.loads.length + model.pointLoads.length + model.lineLoads.length > 0
            ? allLoadRows
            : [{ label: 'Нагрузки не заданы', value: '—' }],
      },
      {
        title: 'МКЭ (треугольная сетка, элемент Морли)',
        rows: [
          { label: 'Узлов сетки', value: designSolution.stats.nodes, digits: 0 },
          { label: 'Конечных элементов', value: designSolution.stats.elements, digits: 0 },
          { label: 'Максимальный размер КЭ (факт)', value: designSolution.stats.maxElementSizeMm, unit: 'мм', digits: 1 },
          { label: 'Минимальный размер КЭ', value: designSolution.stats.minElementSizeMm, unit: 'мм', digits: 1 },
          { label: 'Закреплённых узлов (w = 0)', value: designSolution.stats.fixedNodes, digits: 0 },
          { label: 'Максимальный прогиб', value: normSolution.stats.maxDeflectionMm, unit: 'мм', digits: 3 },
          { label: 'Минимальный прогиб', value: normSolution.stats.minDeflectionMm, unit: 'мм', digits: 3 },
          { label: 'Mx max', value: designSolution.stats.maxMx, unit: 'тс·м/м', digits: 3 },
          { label: 'Mx min', value: designSolution.stats.minMx, unit: 'тс·м/м', digits: 3 },
          { label: 'My max', value: designSolution.stats.maxMy, unit: 'тс·м/м', digits: 3 },
          { label: 'My min', value: designSolution.stats.minMy, unit: 'тс·м/м', digits: 3 },
          { label: 'Суммарная нагрузка', value: designSolution.stats.totalLoadKN / TF_TO_KN, unit: 'тс', digits: 2 },
          { label: 'Сумма реакций', value: designSolution.stats.sumReactionsKN / TF_TO_KN, unit: 'тс', digits: 2 },
          { label: 'Погрешность равновесия', value: designSolution.stats.equilibriumErrorPercent, unit: '%', digits: 5 },
          { label: 'Итераций PCG', value: designSolution.stats.iterations, digits: 0 },
          { label: 'Относительная невязка', value: designSolution.stats.residual, digits: 8 },
        ],
      },
      {
        title: 'Подбор арматуры',
        rows: [
          rowMax('asBottomX', 'As снизу по X', 'Mx > 0'),
          rowMax('asBottomY', 'As снизу по Y', 'My > 0'),
          rowMax('asTopX', "A's сверху по X", 'Mx < 0'),
          rowMax('asTopY', "A's сверху по Y", 'My < 0'),
          { label: 'Конструктивный минимум 0,1%', value: design.minConstructiveCm2PerM, unit: 'см²/м', formula: '0,001·b·h0', digits: 2 },
        ],
      },
    ];

    return {
      ok: true,
      warnings,
      figures: [
        { title: 'Исходные данные: геометрия, опоры и нагрузки', placement: 'top', svg: renderInputDiagram(model) },
        { title: 'Сетка конечных элементов', placement: 'top', svg: renderMeshDiagram(model, designSolution.mesh) },
        { title: 'Карта прогибов плиты', placement: 'after', svg: renderDeflectionMap(model, cells) },
        { title: 'Карта моментов Mx, тс·м/м', placement: 'after', svg: renderMxMap(model, designSolution.cells) },
        { title: 'Карта моментов My, тс·м/м', placement: 'after', svg: renderMyMap(model, designSolution.cells) },
        { title: 'Требуемая арматура, см²/м', placement: 'after', svg: renderRebarComposite(model, design.cells) },
      ],
      notes: [
        'Слои DXF: SLAB_CONTOUR — контур плиты; SLAB_OPENING — отверстия; SUP_COLUMN — колонны (точечная опора); SUP_PYLON — пилоны и SUP_WALL — стены (площадные опоры, обрезаются контуром плиты); BEAM_<H> — балки (замкнутая LWPOLYLINE, высота H от верха перекрытия, мм).',
        'Балка не является опорой: в её плановом контуре изгибная жёсткость плиты принимается по прямоугольному сечению b×H, где H — высота балки от верха перекрытия (при H ≤ h плиты жёсткость не увеличивается). Армирование и моменты плиты в этом модуле считаются только вне контуров балок; балки рассчитываются отдельно.',
        'Нагрузки: площадные LOAD_AR_P/D/V_<qрасч>-<γf> — тс/м² (замкнутые LWPOLYLINE); сосредоточенные LOAD_PT_P/D/V_<F>-<γf> — тс (POINT); линейные LOAD_LN_P/D/V_<q>-<γf> — тс/м (LWPOLYLINE). Расчётное значение уже включает γf; нормативное — значение/γf; старые имена LOAD_P/D/V и LOAD_<q> — алиасы.',
        'Сосредоточенные и линейные нагрузки раскладываются по функциям формы элемента Морли (линейная — интегрированием по отрезкам шагом 250 мм); точки и линии вне плиты не учитываются.',
        'МКЭ: нерегулярная треугольная сетка Делоне (точки на границах плиты, отверстий, опор и нагрузок) с ограничением максимального размера элемента; тонкая плита Кирхгофа, 3-узловой элемент Морли (w в вершинах и нормальный поворот на серединах сторон). Для плит E = 0,2·Eb (прогибы), Eb = 0,3·Eb (НДМ).',
        'Колонны — точечная связь w = 0 в центре тяжести; пилоны и стены — w = 0 в узлах внутри их контура, попавших на плиту; отверстия и свободный край — свободный край.',
        'Подбор арматуры: полоса 1000 мм, h, a (нижняя) и a’ (верхняя) из исходных данных; h0 = h − a для нижней арматуры и h0 = h − a’ для верхней; отдельно по X и Y снизу (M > 0) и сверху (M < 0); метод предельных усилий (СП 63, п. 3.2.5–3.2.8) или НДМ; крутящий момент Mxy не учитывается; конструктивный минимум 0,1% b·h0.',
        'Рекомендуемая сетка — минимальная по площади комбинация диаметра и шага 100–300 мм по ГОСТ 34028-2016, перекрывающая требуемую площадь и конструктивный минимум.',
        'Собственный вес плиты в нагрузку из DXF не добавляется — задайте его слоем LOAD_AR_P_...-... при необходимости.',
      ],
      groups,
    };
  },

  /**
   * Строит четыре карты требуемой арматуры с отсечённой снизу шкалой:
   * граница — обеспеченная площадь выбранной сетки (Ød, шаг s); клетки ниже границы не рисуются.
   */
  extraFigures(values: ParamValues, extra: ExtraValues): readonly ResultFigure[] {
    const data = cachedAnalysis(values);
    return EXTRA_PLANS.map((plan) => {
      const { d, spacing, area } = readExtraPlan(extra, plan.id);
      const subtitle = `Задано: Ø${d} шаг ${spacing} мм → ${fmtNumber(area, 2)} см²/м; шкала отсечена снизу — зоны с требуемой As ниже границы не показаны`;
      return {
        title: `Дополнительное армирование: ${plan.label}`,
        placement: 'after',
        svg: renderRebarCutoffMap(
          data.model,
          data.design.cells,
          plan.field,
          `Дополнительное армирование: ${plan.label}`,
          area,
          subtitle,
        ),
      };
    });
  },
};
