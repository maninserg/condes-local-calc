/**
 * Сортамент стержней по ГОСТ 34028-2016 (из таблицы базы знаний).
 * Проверяются справочные площади и связь с формулой πd²/4.
 */

import { describe, expect, it } from 'vitest';
import { BAR_SIZES, barAreaCm2, barsAreaCm2 } from '../../src/core/rebar-sortament';

describe('BAR_SIZES', () => {
  it('содержит диаметры от 6 до 40 мм в порядке возрастания', () => {
    expect(BAR_SIZES).toHaveLength(14);
    const diameters = BAR_SIZES.map((size) => size.d);
    expect(diameters).toEqual([...diameters].sort((a, b) => a - b));
    expect(diameters[0]).toBe(6);
    expect(diameters.at(-1)).toBe(40);
  });

  it('площади соответствуют ГОСТ 34028-2016: Ø20 — 3,142 см², Ø32 — 8,043 см²', () => {
    expect(barAreaCm2(20)).toBeCloseTo(3.142, 3);
    expect(barAreaCm2(32)).toBeCloseTo(8.043, 3);
    expect(barAreaCm2(12)).toBeCloseTo(1.131, 3);
  });

  it('площадь в сортаменте совпадает с π·d²/4 с точностью до округления', () => {
    for (const size of BAR_SIZES) {
      const exact = (Math.PI * size.d * size.d) / 4 / 100; // см²
      expect(Math.abs(size.areaCm2 - exact) / exact).toBeLessThan(0.005);
    }
  });
});

describe('barAreaCm2', () => {
  it('возвращает undefined для диаметра вне сортамента', () => {
    expect(barAreaCm2(7)).toBeUndefined();
    expect(barAreaCm2(100)).toBeUndefined();
  });
});

describe('barsAreaCm2', () => {
  it('суммирует площадь стержней: 3Ø20 — 9,426 см²', () => {
    expect(barsAreaCm2(20, 3)).toBeCloseTo(9.426, 3);
    expect(barsAreaCm2(32, 6)).toBeCloseTo(48.258, 3);
  });

  it('возвращает NaN для диаметра вне сортамента', () => {
    expect(barsAreaCm2(7, 3)).toBeNaN();
  });
});
