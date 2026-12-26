/**
 * Тесты модуля «Сжимающая сила N в зависимости от этажности».
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { supportN } from '../../../src/modules/support-n/module';
import type { ParamValues, ResultRow } from '../../../src/core/types';

const DXF = readFileSync(resolve(process.cwd(), 'public/slab.dxf'), 'utf8');

function values(patch: ParamValues = {}): ParamValues {
  const base: ParamValues = {};
  for (const param of supportN.params) base[param.id] = param.default;
  return { ...base, dxf: DXF, ...patch };
}

function rows(valuesIn: ParamValues): ResultRow[] {
  return supportN.compute(valuesIn).groups.flatMap((group) => [...group.rows]);
}

function row(label: string, valuesIn: ParamValues): ResultRow | undefined {
  return rows(valuesIn).find((item) => item.label === label);
}

describe('сжимающая сила N в зависимости от этажности', () => {
  it('описан как отдельный модуль КЖ с кнопкой, DXF и количеством этажей', () => {
    expect(supportN.id).toBe('support-n');
    expect(supportN.sectionId).toBe('rc');
    expect(supportN.title).toBe('Сжимающая сила N в зависимости от этажности');
    expect(supportN.manualCompute).toBe(true);
    expect(supportN.params.find((p) => p.id === 'dxf')?.kind).toBe('file');
    expect(supportN.params.find((p) => p.id === 'floors')?.kind).toBe('number');
    expect(supportN.params.find((p) => p.id === 'floors')?.default).toBe(5);
  });

  it('считает N на 5 этажей как 5 × нагрузку одного этажа', () => {
    const v5 = values({ floors: 5 });
    const res5 = supportN.compute(v5);
    expect(res5.ok).toBe(true);
    expect(res5.figures?.[0]?.placement).toBe('top');
    expect(res5.figures?.[0]?.svg).toContain('Сжимающая сила N на вертикальные конструкции');
    expect(res5.figures?.[0]?.svg).toContain('5 этажей');
    expect(res5.figures?.[0]?.svg).toContain('N = 20,93 тс');
    expect(res5.figures?.[0]?.svg).toContain('q = 11,00 тс/м');
    expect(res5.figures?.[0]?.svg).toContain('С2');
    expect(res5.figures?.[0]?.svg).toContain('С3');
    expect(res5.figures?.[0]?.svg).toContain('Стены — 3');

    const k1 = row('К1 — Колонна', v5);
    expect(k1?.value).toBeCloseTo(20.93, 2);
    expect(k1?.unit).toBe('тс');
    expect(String(k1?.formula)).toContain('на 1 этаж N = 4,19 тс');

    const wallN = row('С1 — Стена (N)', v5);
    expect(wallN?.value).toBeCloseTo(22.0, 1);
    const wallQ = row('С1 — Стена (q на 1 пог. м)', v5);
    expect(wallQ?.value).toBeCloseTo(11.0, 2);
    expect(wallQ?.unit).toBe('тс/м');

    const total = row('Суммарная сила N на все опоры', v5);
    expect(total?.value).toBeCloseTo(84.2 * 5, 1);
    expect(row('Количество этажей', v5)?.value).toBe(5);
  });

  it('при одном этаже совпадает с нагрузкой на этаж', () => {
    const v1 = values({ floors: 1 });
    const k1 = row('К1 — Колонна', v1);
    expect(k1?.value).toBeCloseTo(4.19, 2);
    expect(row('С1 — Стена (q на 1 пог. м)', v1)?.value).toBeCloseTo(2.20, 2);
  });

  it('проверяет исходные данные', () => {
    const noDxf = supportN.compute(values({ dxf: '' }));
    expect(noDxf.ok).toBe(false);
    expect(noDxf.warnings.join(' ')).toContain('Загрузите DXF');
    const badFloors = supportN.compute(values({ floors: 0 }));
    expect(badFloors.ok).toBe(false);
    expect(badFloors.warnings.join(' ')).toContain('Количество этажей');
    const fractional = supportN.compute(values({ floors: 2.5 }));
    expect(fractional.ok).toBe(false);
  });
});
