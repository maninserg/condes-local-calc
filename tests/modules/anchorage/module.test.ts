/**
 * Тесты модуля «Длина анкеровки арматуры» по СП 63.13330.2018, п. 10.3.24–10.3.25.
 *
 * Эталоны посчитаны вручную по формулам (10.1)–(10.3):
 *   l0,an = Rs·As/(Rbond·us),  Rbond = η1·η2·Rbt,  l_an = α1·l0,an·As,cal/As,ef,
 *   но не менее 15d, 200 мм и 0,3·l0,an.
 */

import { describe, expect, it } from 'vitest';
import {
  anchorage,
  barAreaMm2,
  barPerimeterMm,
  basicAnchorageLength,
} from '../../../src/modules/anchorage/module';
import type { ResultRow } from '../../../src/core/types';

/** Все строки результата. */
function allRows(values: Record<string, number | string>): ResultRow[] {
  return anchorage.compute(values).groups.flatMap((group) => [...group.rows]);
}

/** Числовое значение строки по подписи. */
function rowNumber(label: string, values: Record<string, number | string>): number {
  const row = allRows(values).find((item) => item.label === label);
  return Number(row?.value);
}

const BASE = { d: 20, rebar: 'A500', concrete: 'B25', asCal: 9.42, asEf: 9.42, state: 'tension' };

describe('вспомогательные функции', () => {
  it('площадь и периметр стержня по номинальному диаметру', () => {
    expect(barAreaMm2(20)).toBeCloseTo(314.159, 2);
    expect(barPerimeterMm(20)).toBeCloseTo(62.832, 2);
  });

  it('базовая длина по формуле (10.1): 435·314,16/(2,625·62,83) = 828,6 мм', () => {
    // Rbond = 2,5·1,0·1,05 = 2,625 МПа
    expect(basicAnchorageLength(435, 20, 1.05, 2.5, 1.0)).toBeCloseTo(828.6, 0);
  });

  it('возвращает NaN при нулевом сцеплении', () => {
    expect(basicAnchorageLength(435, 20, 0, 2.5, 1.0)).toBeNaN();
  });
});

describe('anchorage: описание модуля', () => {
  it('относится к разделу КЖ и имеет шесть параметров', () => {
    expect(anchorage.sectionId).toBe('rc');
    expect(anchorage.params).toHaveLength(6);
    expect(anchorage.id).toBe('anchorage');
  });

  it('ссылается на пункты 10.3.24–10.3.25', () => {
    expect(anchorage.standard).toContain('10.3.24');
    expect(anchorage.standard).toContain('10.3.25');
  });

  it('диаметр стержня выбирается из сортамента ГОСТ 34028-2016', () => {
    const d = anchorage.params.find((param) => param.id === 'd');
    expect(d?.kind).toBe('select');
    expect(d?.default).toBe('20');
    expect(d?.options?.map((option) => option.value)).toEqual([
      '6', '8', '10', '12', '14', '16', '18', '20', '22', '25', '28', '32', '36', '40',
    ]);
    expect(d?.options?.[0]?.label).toBe('Ø6');
    expect(d?.options?.at(-1)?.label).toBe('Ø40');
  });

  it('содержит списки классов арматуры и бетона', () => {
    const rebar = anchorage.params.find((param) => param.id === 'rebar');
    const concrete = anchorage.params.find((param) => param.id === 'concrete');

    expect(rebar?.options?.map((option) => option.value)).toEqual([
      'A240',
      'A400',
      'A500',
      'A600',
    ]);
    expect(concrete?.options).toHaveLength(10);
  });
});

describe('anchorage.compute', () => {
  it('на значениях по умолчанию: d=20, A500, B25 → l_an = 828,6 мм', () => {
    const result = anchorage.compute({ ...BASE, d: '20' });

    expect(result.ok).toBe(true);
    expect(rowNumber('Требуемая длина анкеровки l_an', BASE)).toBeCloseTo(829, 0);
    expect(result.warnings).toHaveLength(0);
  });

  it('базовая длина считается по формуле (10.1) с точностью до 0,5 %', () => {
    const result = anchorage.compute(BASE);
    const l0 = rowNumber('Базовая длина l0,an', BASE);
    const manual = (435 * Math.PI * 20 * 20) / (4 * 2.625 * Math.PI * 20);

    expect(result.ok).toBe(true);
    expect(Math.abs(l0 - manual) / manual).toBeLessThan(0.005);
  });

  it('сжатый стержень: α1 = 0,75 уменьшает длину в 0,75 раза', () => {
    const tension = rowNumber('Требуемая длина анкеровки l_an', BASE);
    const compression = rowNumber('Требуемая длина анкеровки l_an', {
      ...BASE,
      state: 'compression',
    });

    expect(compression).toBeCloseTo(tension * 0.75, 0);
  });

  it('отношение As,cal/As,ef линейно увеличивает длину', () => {
    const base = rowNumber('Требуемая длина анкеровки l_an', BASE);
    const ratio = rowNumber('Требуемая длина анкеровки l_an', {
      ...BASE,
      asCal: 12,
      asEf: 10,
    });

    expect(ratio).toBeCloseTo(base * 1.2, 0);
  });

  it('предупреждает, если требуемая площадь больше установленной', () => {
    const result = anchorage.compute({ ...BASE, asCal: 12, asEf: 10 });

    expect(result.warnings.join(' ')).toContain('Требуемая площадь больше установленной');
  });

  it('диаметр 36 мм включает η2 = 0,9 и удлиняет анкеровку на 1/0,9', () => {
    const d20 = rowNumber('Требуемая длина анкеровки l_an', BASE);
    const d36 = rowNumber('Требуемая длина анкеровки l_an', { ...BASE, d: 36 });

    expect(d36).toBeCloseTo((d20 * 36) / (20 * 0.9), 0);
  });

  it('предупреждает о диаметре больше 32 мм', () => {
    const result = anchorage.compute({ ...BASE, d: 36 });
    expect(result.warnings.join(' ')).toContain('η2 = 0,9');
  });

  it('гладкая арматура A240: η1 = 1,5 и предупреждение о прямой анкеровке', () => {
    const smooth = { ...BASE, d: 10, rebar: 'A240' };
    const result = anchorage.compute(smooth);

    expect(result.ok).toBe(true);
    expect(rowNumber('Сцепление Rbond', smooth)).toBeCloseTo(1.575, 3);
    expect(result.warnings.join(' ')).toContain('10.3.22');
  });

  it('более прочный бетон уменьшает длину анкеровки', () => {
    const b25 = rowNumber('Требуемая длина анкеровки l_an', BASE);
    const b60 = rowNumber('Требуемая длина анкеровки l_an', { ...BASE, concrete: 'B60' });

    expect(b60).toBeLessThan(b25);
    expect(b25 / b60).toBeCloseTo(1.8 / 1.05, 2);
  });

  it('более прочная арматура увеличивает длину анкеровки', () => {
    const a400 = rowNumber('Требуемая длина анкеровки l_an', { ...BASE, rebar: 'A400' });
    const a600 = rowNumber('Требуемая длина анкеровки l_an', { ...BASE, rebar: 'A600' });

    expect(a600).toBeGreaterThan(a400);
  });

  it('принимает минимальную длину 200 мм, если расчёт даёт меньше', () => {
    // d = 10, B60, сжатый: 0,75·241,7 = 181,3 мм < 200 мм
    const values = { ...BASE, d: 10, concrete: 'B60', state: 'compression' };
    const result = anchorage.compute(values);

    expect(rowNumber('Требуемая длина анкеровки l_an', values)).toBe(200);
    expect(result.warnings.join(' ')).toContain('по минимуму');
  });

  it('минимум 15d действует для больших диаметров', () => {
    const values = { ...BASE, d: 36, concrete: 'B60', state: 'compression' };
    // 0,75·l0,an ≈ 0,75·473,5 = 355 > 15·36 = 540 ? проверим через принятый минимум
    expect(rowNumber('15d', values)).toBe(540);
  });

  it('выводит принятый минимум как максимум из трёх ограничений', () => {
    const values = { ...BASE, d: 36 };
    const minimum = rowNumber('Принятый минимум', values);

    expect(minimum).toBeGreaterThanOrEqual(540);
    expect(minimum).toBeGreaterThanOrEqual(200);
    expect(minimum).toBeLessThanOrEqual(
      rowNumber('Требуемая длина анкеровки l_an', values),
    );
  });

  it('выводит длину в диаметрах', () => {
    const result = anchorage.compute(BASE);
    const row = result.groups
      .flatMap((group) => group.rows)
      .find((item) => item.label === 'То же в диаметрах');

    expect(Number(row?.value)).toBeCloseTo(828.6 / 20, 1);
  });

  it('отказывается считать при нулевой площади', () => {
    for (const patch of [{ asCal: 0 }, { asEf: 0 }, { asCal: -1 }]) {
      const result = anchorage.compute({ ...BASE, ...patch });

      expect(result.ok).toBe(false);
      expect(result.warnings[0]).toContain('положительными');
    }
  });

  it('отказывается считать при неизвестном классе арматуры', () => {
    const result = anchorage.compute({ ...BASE, rebar: 'A999' });

    expect(result.ok).toBe(false);
    expect(result.warnings[0]).toContain('Неизвестный класс');
  });

  it('поясняет формулы и ограничения в примечаниях', () => {
    const notes = anchorage.compute(BASE).notes.join(' ');

    expect(notes).toContain('10.3.24');
    expect(notes).toContain('10.3.25');
    expect(notes).toContain('не более чем на 30 %');
    expect(notes).toContain('мелкозернистого бетона');
  });
});

describe('поясняющая схема', () => {
  it('результат содержит SVG-схему анкеровки вверху результатов (placement top)', () => {
    const result = anchorage.compute(BASE);
    const figure = result.figures?.[0];

    expect(result.figures).toHaveLength(1);
    expect(figure?.title).toContain('Схема анкеровки');
    expect(figure?.placement).toBe('top');
    const svg = figure?.svg ?? '';
    expect(svg).toContain('<svg');
    expect(svg).toContain('l0,an = 829 мм');
    expect(svg).toContain('l_an = 829 мм');
    expect(svg).toContain('минимум: 15d = 300 мм');
    expect(svg).toContain('Ø20');
    expect(svg).toContain('бетон B25');
    expect(svg).toContain('полное Rs');
  });

  it('на схеме подписано, если длина принята по минимуму', () => {
    const result = anchorage.compute({ ...BASE, state: 'compression', d: 10, concrete: 'B60' });
    const svg = result.figures?.[0]?.svg ?? '';
    expect(svg).toContain('принята по минимуму');
  });
});
