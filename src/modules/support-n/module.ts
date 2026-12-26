/**
 * Сжимающая сила N на вертикальные конструкции в зависимости от этажности.
 *
 * Исходные данные — ASCII DXF плиты этажа (формат модуля slab-dxf):
 * контур и проёмы, колонны/пилоны/стены, нагрузки LOAD_AR/PT/LN.
 * Грузовые площади определяются по ближайшей опоре, сила N этажа
 * умножается на количество этажей.
 */

import { fmtNumber } from '../../core/format';
import type { CalcModule, CalcResult, ParamValues, ResultRow } from '../../core/types';
import { parseSlabDxf } from '../slab-dxf/dxf';
import { calculateTributary } from '../slab-dxf/tributary';
import { renderTributaryMap } from '../slab-dxf/tributary-svg';

function num(values: ParamValues, id: string): number {
  const raw = values[id];
  return typeof raw === 'number' ? raw : Number(String(raw).replace(',', '.'));
}

function failure(message: string): CalcResult {
  return { ok: false, groups: [], warnings: [message], notes: [] };
}

function floorWord(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return 'этаж';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'этажа';
  return 'этажей';
}

/** Описание модуля. */
export const supportN: CalcModule = {
  id: 'support-n',
  sectionId: 'rc',
  title: 'Сжимающая сила N в зависимости от этажности',
  subtitle:
    'Грузовые площади колонн, пилонов и стен по DXF этажа и вертикальная сила N с учётом количества этажей',
  standard: 'СП 20.13330.2016; СП 63.13330.2018',
  description:
    'Грузовые площади и сжимающая сила N на вертикальные конструкции (колонны, пилоны, стены) по DXF плиты этажа: ' +
    'разбиение плиты по ближайшей опоре, учёт площадных, сосредоточенных и линейных нагрузок I ПС, ' +
    'умножение силы на количество этажей; для стены — погонная нагрузка на 1 м.',
  tolerancePercent: 5,
  manualCompute: true,

  params: [
    {
      id: 'dxf',
      label: 'Файл DXF плиты этажа',
      kind: 'file',
      default: '',
      memoHref: './dxf-memo.html?v=11',
      exampleHref: './slab.dxf?v=9',
      exampleLabel: 'Загрузить пример',
      hint: 'ASCII DXF с контуром, опорами и нагрузками; расчёт выполняется по кнопке «Рассчитать»',
    },
    {
      id: 'floors',
      label: 'Количество этажей',
      unit: 'эт.',
      kind: 'number',
      default: 5,
      min: 1,
      max: 100,
      step: 1,
      hint: 'Все этажи приняты одинаковыми: сила N умножается на количество этажей',
    },
  ],

  /**
   * Выполняет расчёт силы N на вертикальные конструкции.
   * @param values значения параметров
   */
  compute(values: ParamValues): CalcResult {
    const dxfText = String(values.dxf ?? '');
    if (dxfText.trim() === '') return failure('Загрузите DXF-файл плиты этажа.');
    const parsed = parseSlabDxf(dxfText);
    if (!parsed.model) return failure(parsed.error ?? 'Не удалось разобрать DXF.');
    const rawFloors = num(values, 'floors');
    if (
      !Number.isFinite(rawFloors) ||
      rawFloors < 1 ||
      Math.abs(rawFloors - Math.round(rawFloors)) > 1e-9
    ) {
      return failure('Количество этажей должно быть целым числом не меньше 1.');
    }
    const floors = Math.round(rawFloors);
    const model = parsed.model;
    const tributary = calculateTributary(model);
    const scaled = {
      ...tributary,
      totalLoadT: tributary.totalLoadT * floors,
      zones: tributary.zones.map((zone) => ({
        ...zone,
        loadT: zone.loadT * floors,
        qLinearTPerM:
          zone.qLinearTPerM === undefined ? undefined : zone.qLinearTPerM * floors,
      })),
    };

    const warnings = [...model.warnings];
    if (model.loads.length + model.pointLoads.length + model.lineLoads.length === 0) {
      warnings.push('Нагрузки в DXF не заданы — результаты нулевые.');
    }

    let maxZone = scaled.zones[0];
    for (const zone of scaled.zones) {
      if (!maxZone || zone.loadT > maxZone.loadT) maxZone = zone;
    }

    const supportRows: ResultRow[] = [];
    const totals: Record<'column' | 'pylon' | 'wall', { area: number; load: number; length: number }> = {
      column: { area: 0, load: 0, length: 0 },
      pylon: { area: 0, load: 0, length: 0 },
      wall: { area: 0, load: 0, length: 0 },
    };
    for (const zone of tributary.zones) {
      const scaledLoad = zone.loadT * floors;
      const total = totals[zone.kind];
      total.area += zone.areaM2;
      total.load += scaledLoad;
      if (zone.kind === 'wall' && zone.wallLengthM !== undefined) {
        total.length += zone.wallLengthM;
      }
      if (zone.kind === 'wall' && zone.qLinearTPerM !== undefined) {
        supportRows.push({
          label: `${zone.id} — Стена (N)`,
          value: scaledLoad,
          unit: 'тс',
          formula: `S = ${fmtNumber(zone.areaM2, 2)} м²; на 1 этаж N = ${fmtNumber(zone.loadT, 2)} тс; этажей ${floors}`,
          digits: 2,
        });
        supportRows.push({
          label: `${zone.id} — Стена (q на 1 пог. м)`,
          value: zone.qLinearTPerM * floors,
          unit: 'тс/м',
          formula: `L = ${fmtNumber(zone.wallLengthM ?? 0, 2)} м; N = ${fmtNumber(scaledLoad, 2)} тс; на 1 этаж q = ${fmtNumber(zone.qLinearTPerM, 2)} тс/м`,
          digits: 2,
        });
      } else {
        supportRows.push({
          label: `${zone.id} — ${zone.kindLabel}`,
          value: scaledLoad,
          unit: 'тс',
          formula: `S = ${fmtNumber(zone.areaM2, 2)} м²; на 1 этаж N = ${fmtNumber(zone.loadT, 2)} тс; этажей ${floors}`,
          digits: 2,
        });
      }
    }
    supportRows.push({
      label: 'Итого по колоннам (N)',
      value: totals.column.load,
      unit: 'тс',
      formula: `S = ${fmtNumber(totals.column.area, 2)} м²; этажей ${floors}`,
      digits: 2,
    });
    supportRows.push({
      label: 'Итого по пилонам (N)',
      value: totals.pylon.load,
      unit: 'тс',
      formula: `S = ${fmtNumber(totals.pylon.area, 2)} м²; этажей ${floors}`,
      digits: 2,
    });
    supportRows.push({
      label: 'Итого по стенам (N)',
      value: totals.wall.load,
      unit: 'тс',
      formula: `S = ${fmtNumber(totals.wall.area, 2)} м²; L = ${fmtNumber(totals.wall.length, 2)} м; этажей ${floors}`,
      digits: 2,
    });
    if (totals.wall.length > 0) {
      supportRows.push({
        label: 'Итого по стенам (q на 1 пог. м)',
        value: totals.wall.load / totals.wall.length,
        unit: 'тс/м',
        formula: `L = ${fmtNumber(totals.wall.length, 2)} м; этажей ${floors}`,
        digits: 2,
      });
    }

    const map = renderTributaryMap(model, scaled, {
      title: 'Сжимающая сила N на вертикальные конструкции',
      subtitle: `Плита этажа · разбиение по ближайшей опоре (Вороной) · сетка ${tributary.stepMm}×${tributary.stepMm} мм · ${floors} ${floorWord(floors)} · нагрузки I ПС`,
      loadHeader: 'СИЛА N (I ПС)',
      footer1:
        'Грузовая площадь — часть плиты этажа, отнесённая к ближайшей опоре: колонны — по центру тяжести, пилоны и стены — по контуру; проёмы исключены.',
      footer2: `Сила N — на ${floors} ${floorWord(floors)}: нагрузка I ПС одного этажа (площадные + сосредоточенные/линейные по ближайшей опоре) × ${floors}; для стены q = N / L (длина по осевой).`,
    });

    return {
      ok: true,
      warnings,
      figures: [
        {
          title: 'Карта грузовых площадей и силы N',
          placement: 'top',
          svg: map,
        },
      ],
      notes: [
        'Каждый этаж принят одинаковым: сила N одного этажа умножается на количество этажей.',
        'Грузовые площади: плита разбита по ближайшей опоре — колонны по центру тяжести контура, пилоны и стены по контуру; проёмы исключены; сетка 25×25 мм.',
        'N зоны = расчётные площадные нагрузки I ПС по площади зоны + сосредоточенные (POINT) и линейные (LWPOLYLINE) нагрузки, отнесённые к ближайшей опоре; для стены дополнительно q = N / L, где L — длина стены по осевой.',
        'Формат DXF и слои описаны в памятке по созданию DXF (кнопка «Памятка по созданию DXF» рядом с загрузкой файла).',
      ],
      groups: [
        {
          title: 'Результат',
          rows: [
            {
              label: 'Максимальная сжимающая сила N',
              value: maxZone?.loadT ?? 0,
              unit: 'тс',
              formula: maxZone ? `${maxZone.id} — ${maxZone.kindLabel}; ${floors} ${floorWord(floors)}` : 'нет опор',
              emphasis: true,
              digits: 2,
            },
            {
              label: 'Суммарная сила N на все опоры',
              value: scaled.totalLoadT,
              unit: 'тс',
              formula: `на 1 этаж ${fmtNumber(tributary.totalLoadT, 2)} тс × ${floors}`,
              emphasis: true,
              digits: 2,
            },
            { label: 'Количество этажей', value: floors, unit: 'эт.', digits: 0 },
            { label: 'Чистая площадь плиты этажа', value: model.netAreaM2, unit: 'м²', digits: 2 },
          ],
        },
        {
          title: 'Грузовые площади и сила N по опорам',
          rows: supportRows,
        },
      ],
    };
  },
};
