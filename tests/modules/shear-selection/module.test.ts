/**
 * Тесты модуля «Прочность наклонного сечения (подбор)».
 *
 * Эталон — пример 14 пособия к СП 63.13330:
 * балка b = 200 мм, h = 400 мм, h0 = 370 мм; В15 (Rbt = 0,75 МПа);
 * хомуты А240 (Rsw = 170 МПа); q = 50 кН/м, qv = 36 кН/м → q1 = 32 кН/м;
 * Qmax = 137,5 кН.
 * Пособие: Mb = 30,8 кН·м; Qb1 = 62,79 кН; qsw = 161,9 Н/мм (формула 3.52);
 * sw,max = 149,3 мм; sw1 = 150 мм; Asw,тр = 142,9 мм²;
 * принято 2Ø10 (Asw = 157 мм²), qsw1 = 177,9 Н/мм; sw2 = 250 мм; qsw2 = 106,7 Н/мм;
 * l1 = 839 мм.
 */

import { describe, expect, it } from 'vitest';
import { pickStirrupStep, shearSelection } from '../../../src/modules/shear-selection/module';
import type { ParamValues, ResultRow } from '../../../src/core/types';

function allRows(values: ParamValues): ResultRow[] {
  return shearSelection.compute(values).groups.flatMap((group) => [...group.rows]);
}

function row(label: string, values: ParamValues): ResultRow | undefined {
  return allRows(values).find((item) => item.label === label);
}

function rowNumber(label: string, values: ParamValues): number {
  return Number(row(label, values)?.value);
}

function values(patch: ParamValues = {}): ParamValues {
  const base: ParamValues = {};
  for (const param of shearSelection.params) base[param.id] = param.default;
  return { ...base, ...patch };
}

const EX14: ParamValues = {
  b: 200,
  h: 400,
  a: 30,
  concrete: 'B15',
  rsw: 'A240',
  nsw: '2',
  q1: 32 / 9.80665,
  q: 137.5 / 9.80665,
};

describe('описание модуля', () => {
  it('относится к КЖ, название «(подбор)», ссылается на СП 63 и пособие', () => {
    expect(shearSelection.sectionId).toBe('rc');
    expect(shearSelection.id).toBe('shear-selection');
    expect(shearSelection.title).toBe('Прочность наклонного сечения (подбор)');
    expect(shearSelection.standard).toContain('8.1.31');
    expect(shearSelection.standard).toContain('3.2.18');
    expect(shearSelection.description).toContain('№ 14');
  });

  it('по умолчанию: b = 150, h = 450, В25, А500, 2 среза, q1 = 1,32, Q = 6,32', () => {
    const map = values();
    expect(map.b).toBe(150);
    expect(map.h).toBe(450);
    expect(map.a).toBe(35);
    expect(map.concrete).toBe('B25');
    expect(map.rsw).toBe('A500');
    expect(map.nsw).toBe('2');
    expect(map.q1).toBe(1.32);
    expect(map.q).toBe(6.32);
    expect(shearSelection.compute(map).ok).toBe(true);
  });
});

describe('пример 14 пособия', () => {
  const result = shearSelection.compute(EX14);

  it('расчёт выполняется, прочность обеспечена', () => {
    expect(result.ok).toBe(true);
    expect(row('Прочность по наклонному сечению', EX14)?.value).toBe('обеспечена');
    expect(row('Полоса между наклонными сечениями', EX14)?.value).toBe('обеспечена');
  });

  it('Mb = 30,80 кН·м, Qb1 = 62,79 кН, q1 = 32 Н/мм', () => {
    expect(rowNumber('Mb = 1,5·Rbt·b·h0²', EX14)).toBeCloseTo(30.8, 1);
    expect(rowNumber('Qb1 = 2·√(Mb·q1)', EX14)).toBeCloseTo(62.79, 1);
    expect(rowNumber('q1', EX14)).toBeCloseTo(32, 1);
  });

  it('требуемая интенсивность qsw ≈ 161,9 Н/мм по формуле (3.52)', () => {
    expect(rowNumber('Требуемая интенсивность хомутов qsw', EX14)).toBeCloseTo(161.9, 1);
    expect(row('Требуемая интенсивность хомутов qsw', EX14)?.formula).toContain('3.52');
  });

  it('sw,max ≈ 149,3 мм; принят шаг у опоры 150 мм', () => {
    expect(rowNumber('Максимальный шаг sw,max = Rbt·b·h0²/Qmax', EX14)).toBeCloseTo(149.3, 1);
    expect(rowNumber('Шаг хомутов у опоры sw1', EX14)).toBe(150);
  });

  it('требуемая Asw ≈ 142,9 мм²; приняты 2Ø10 (Asw = 157 мм²), qsw1 ≈ 177,9 Н/мм', () => {
    expect(rowNumber('Требуемая площадь хомутов Asw,тр', EX14) * 100).toBeCloseTo(142.9, 0);
    expect(rowNumber('Диаметр хомутов у опоры', EX14)).toBe(10);
    expect(rowNumber('Площадь хомутов Asw', EX14) * 100).toBeCloseTo(157, 0);
    expect(rowNumber('Интенсивность хомутов у опоры qsw1', EX14)).toBeCloseTo(177.9, 1);
  });

  it('в пролёте sw2 = 250 мм, qsw2 ≈ 106,7 Н/мм, l1 ≈ 839 мм', () => {
    expect(rowNumber('Шаг хомутов в пролёте sw2', EX14)).toBe(250);
    expect(rowNumber('Интенсивность хомутов в пролёте qsw2', EX14)).toBeCloseTo(106.76, 1);
    expect(Math.abs(rowNumber('Длина участка с шагом у опоры l1', EX14) - 839)).toBeLessThan(2);
  });

  it('схема показывает подобранные хомуты Ø10, 2 среза, шаг 150 мм', () => {
    const svg = result.figures?.[0]?.svg ?? '';
    expect(svg).toContain('Ø10');
    expect(svg).toContain('2 срез(а), шаг 150 мм');
    expect(svg).toContain('Asw = 1,570 см²');
  });
});

describe('вспомогательные функции и проверка ввода', () => {
  it('pickStirrupStep выбирает стандартный шаг не более предела (с округлением до 1 %)', () => {
    expect(pickStirrupStep(149.345)).toBe(150);
    expect(pickStirrupStep(277.5)).toBe(250);
    expect(pickStirrupStep(437)).toBe(400);
    expect(pickStirrupStep(40)).toBeNull();
  });

  it('некорректные параметры отвергаются', () => {
    expect(shearSelection.compute(values({ b: 0 })).ok).toBe(false);
    expect(shearSelection.compute(values({ h: 0 })).ok).toBe(false);
    expect(shearSelection.compute(values({ a: 0 })).ok).toBe(false);
    expect(shearSelection.compute(values({ a: 450, h: 450 })).ok).toBe(false);
    expect(shearSelection.compute(values({ q1: -1 })).ok).toBe(false);
    expect(shearSelection.compute(values({ q: 0 })).ok).toBe(false);
    expect(shearSelection.compute(values({ nsw: '0' })).ok).toBe(false);
    expect(shearSelection.compute(values({ concrete: 'B99' })).ok).toBe(false);
    expect(shearSelection.compute(values({ rsw: 'A999' })).ok).toBe(false);
  });

  it('если полоса между наклонными сечениями не проходит — ошибка', () => {
    const res = shearSelection.compute(values({ q: 1000 }));
    expect(res.ok).toBe(false);
    expect(res.warnings.join(' ')).toContain('полосе между наклонными сечениями');
  });
});
