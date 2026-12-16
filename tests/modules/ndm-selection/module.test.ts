/**
 * Тесты модуля «Прочность нормальных сечений по НДМ при чистом изгибе (подбор)».
 *
 * Сверка с примерами пособия к СП 63.13330:
 *  - пример 2: b = 300 мм, h = 600 мм, a = 40 мм; В15 (Rb = 8,5 МПа), A400
 *    (Rs = 350 МПа); M = 200 кН·м. Пособие: As = 1195 мм² (2Ø28 = 1232 мм²),
 *    сжатая арматура не требуется.
 *  - пример 4: b = 300 мм, h = 800 мм, a = 50 мм, a’ = 30 мм; В15, A400;
 *    M = 780 кН·м. Пособие: A’s = 870 мм² (3Ø20 = 942 мм²),
 *    As = 3782 мм² (5Ø32 = 4021 мм²), сумма 4652 мм².
 */

import { describe, expect, it } from 'vitest';
import { barPlacement, ndmSelection, recommendBars, selectNdmReinforcement } from '../../../src/modules/ndm-selection/module';
import { CONCRETE, EB2, KN_PER_TON, REBAR, ndmCapacity } from '../../../src/modules/ndm-bending/module';
import type { ParamValues, ResultRow } from '../../../src/core/types';

function allRows(values: ParamValues): ResultRow[] {
  return ndmSelection.compute(values).groups.flatMap((group) => [...group.rows]);
}

function row(label: string, values: ParamValues): ResultRow | undefined {
  return allRows(values).find((item) => item.label === label);
}

function rowNumber(label: string, values: ParamValues): number {
  return Number(row(label, values)?.value);
}

function values(patch: ParamValues = {}): ParamValues {
  const base: ParamValues = {};
  for (const param of ndmSelection.params) base[param.id] = param.default;
  return { ...base, ...patch };
}

const EX2: ParamValues = {
  b: 300,
  h: 600,
  a: 40,
  aTop: 30,
  concrete: 'B15',
  rebar: 'A400',
  diagram: 'three',
  moment: 200 / KN_PER_TON,
};

const EX4: ParamValues = {
  b: 300,
  h: 800,
  a: 50,
  aTop: 30,
  concrete: 'B15',
  rebar: 'A400',
  diagram: 'three',
  moment: 780 / KN_PER_TON,
};

describe('описание модуля', () => {
  it('относится к КЖ, название — «(подбор)», ссылается на СП 63 и примеры пособия', () => {
    expect(ndmSelection.sectionId).toBe('rc');
    expect(ndmSelection.id).toBe('ndm-selection');
    expect(ndmSelection.title).toBe(
      'Прочность нормальных сечений по НДМ при чистом изгибе (подбор)',
    );
    expect(ndmSelection.standard).toContain('8.1.');
    expect(ndmSelection.description).toContain('примерами 2 и 4');
  });

  it('значения по умолчанию: 300×600, a = 40, a’ = 30, В25, А500', () => {
    const map = values();
    expect(map.b).toBe(300);
    expect(map.h).toBe(600);
    expect(map.a).toBe(40);
    expect(map.aTop).toBe(30);
    expect(map.concrete).toBe('B25');
    expect(map.rebar).toBe('A500');
    expect(map.diagram).toBe('three');
    expect(Number(map.moment)).toBeCloseTo(20.39, 2);
  });
});

describe('пример 2 пособия: одинарное армирование', () => {
  const result = ndmSelection.compute(EX2);

  it('расчёт выполняется без предупреждений', () => {
    expect(result.ok).toBe(true);
    expect(result.warnings).toHaveLength(0);
  });

  it('требуемая площадь растянутой арматуры ≈ 1205 мм² (пособие 1195 мм², 2Ø28 = 1232)', () => {
    const as = rowNumber('Площадь As', EX2) * 100;
    expect(Math.abs(as - 1195) / 1195).toBeLessThan(0.02);
    expect(rowNumber('Требуемая площадь растянутой арматуры As', EX2)).toBeCloseTo(as / 100, 2);
  });

  it('сжатая арматура не требуется: A’s = 0, тип — одинарное армирование', () => {
    expect(rowNumber('Площадь A’s', EX2)).toBe(0);
    expect(row('Площадь As', EX2)?.unit).toBe('см²');
    expect(row('Площадь A’s', EX2)?.unit).toBe('см²');
    expect(String(row('Тип армирования', EX2)?.value)).toContain('одинарное');
    expect(row('Рекомендуемые стержни сверху', EX2)?.value).toBe('не требуется');
  });

  it('предельное состояние — по бетону εb = 0,0035, x ≈ 193 мм', () => {
    expect(rowNumber('Высота сжатой зоны x', EX2)).toBeCloseTo(193.4, 0);
    expect(rowNumber('Деформация бетона εb', EX2)).toBeCloseTo(0.0035, 5);
    expect(String(row('Ограничивающий фактор', EX2)?.value)).toContain('бетон');
  });

  it('рекомендуемые стержни перекрывают требуемую площадь', () => {
    const text = String(row('Рекомендуемые стержни снизу', EX2)?.value);
    const match = /^(\d+)Ø(\d+) \(([\d,]+) см²\)$/.exec(text);
    expect(match).not.toBeNull();
    const areaCm2 = Number(match?.[3]?.replace(',', '.'));
    expect(areaCm2).toBeGreaterThanOrEqual(rowNumber('Площадь As', EX2) - 1e-6);
  });
});

describe('пример 4 пособия: двойное армирование', () => {
  const result = ndmSelection.compute(EX4);

  it('расчёт выполняется, сжатая арматура требуется', () => {
    expect(result.ok).toBe(true);
    expect(rowNumber('Площадь A’s', EX4)).toBeGreaterThan(0);
    expect(String(row('Тип армирования', EX4)?.value)).toContain('двойное');
  });

  it('As ≈ 3719 мм² (пособие 3782 мм², расхождение < 3 %)', () => {
    const as = rowNumber('Площадь As', EX4) * 100;
    expect(Math.abs(as - 3782) / 3782).toBeLessThan(0.03);
  });

  it('суммарная площадь as + a\'s ≈ 4709 мм² (пособие 3782 + 870 = 4652, расхождение < 2 %)', () => {
    const total = rowNumber('Суммарная площадь As + A’s', EX4) * 100;
    expect(Math.abs(total - 4652) / 4652).toBeLessThan(0.02);
    expect((rowNumber('Площадь As', EX4) + rowNumber('Площадь A’s', EX4)) * 100).toBeCloseTo(total, -1);
  });

  it('подобранные площади по НДМ дают предельный момент M = 780 кН·м', () => {
    const as = rowNumber('Площадь As', EX4) * 100;
    const asTop = rowNumber('Площадь A’s', EX4) * 100;
    const cap = ndmCapacity({
      b: 300,
      h: 800,
      a: 50,
      aTop: 30,
      as,
      asTop,
      rb: CONCRETE.B15!.rb,
      eb: CONCRETE.B15!.eb,
      rs: REBAR.A400!.rs,
      es: REBAR.A400!.es,
      diagram: 'three',
    });
    expect(Math.abs(cap.moment - 780) / 780).toBeLessThan(0.01);
  });

  it('предельное состояние — по бетону, верхняя арматура в сжатой зоне', () => {
    expect(rowNumber('Деформация бетона εb', EX4)).toBeCloseTo(EB2, 5);
    expect(rowNumber('Высота сжатой зоны x', EX4)).toBeGreaterThan(30);
  });
});

describe('граничные случаи и вспомогательные функции', () => {
  it('при M = 0 армирование не требуется', () => {
    const z = values({ moment: 0 });
    expect(ndmSelection.compute(z).ok).toBe(true);
    expect(rowNumber('Площадь As', z)).toBe(0);
    expect(rowNumber('Площадь A’s', z)).toBe(0);
  });

  it('двухлинейная диаграмма бетона считается', () => {
    const v = values({ ...EX2, diagram: 'two' });
    const res = ndmSelection.compute(v);
    expect(res.ok).toBe(true);
    expect(rowNumber('Площадь As', v)).toBeGreaterThan(0);
    expect(String(row('Диаграмма бетона', v)?.value)).toContain('двухлинейная');
  });

  it('recommendBars подбирает минимальную площадь по сортаменту', () => {
    expect(recommendBars(0)).toBeNull();
    const bars = recommendBars(1195);
    expect(bars).not.toBeNull();
    expect((bars?.areaCm2 ?? 0) * 100).toBeGreaterThanOrEqual(1195);
    expect((bars?.areaCm2 ?? 0) * 100).toBeLessThan(1250);
  });

  it('конструктивные требования размещения в один ряд по ширине', () => {
    const bottom = barPlacement(3, 20, { widthMm: 300, position: 'bottom' });
    expect(bottom.coverMm).toBe(20);
    expect(bottom.clearSpacingMm).toBe(25);
    expect(bottom.requiredWidthMm).toBe(150);
    const top = barPlacement(3, 20, { widthMm: 300, position: 'top' });
    expect(top.clearSpacingMm).toBe(30);
    expect(top.requiredWidthMm).toBe(160);
    const big = barPlacement(2, 32, { widthMm: 160, position: 'bottom' });
    expect(big.coverMm).toBe(32);
    expect(big.clearSpacingMm).toBe(32);
    expect(big.requiredWidthMm).toBe(160);
  });

  it('recommendBars учитывает ширину: при тесной ширине возвращает null', () => {
    expect(recommendBars(1195, { widthMm: 100, position: 'bottom' })).toBeNull();
    const bars = recommendBars(1195, { widthMm: 120, position: 'bottom' });
    expect(bars).toEqual({ n: 1, d: 40, areaCm2: 12.566 });
  });

  it('если разместить арматуру по ширине нельзя — выводится «невозможно»', () => {
    const v = values({ b: 100, h: 600, a: 40, aTop: 30, concrete: 'B15', rebar: 'A400', moment: 200 / KN_PER_TON });
    const res = ndmSelection.compute(v);
    expect(res.ok).toBe(true);
    expect(row('Рекомендуемые стержни снизу', v)?.value).toBe('невозможно');
    expect(res.warnings.join(' ')).toContain('Не удаётся разместить');
  });

  it('selectNdmReinforcement возвращает Аs и A’s напрямую', () => {
    const direct = selectNdmReinforcement({
      b: 300,
      h: 600,
      a: 40,
      aTop: 30,
      rb: 8.5,
      eb: 24000,
      rs: 350,
      es: 200000,
      momentKnm: 200,
      diagram: 'three',
    });
    expect(direct?.asBottom).toBeCloseTo(1205, -1);
    expect(direct?.asTop).toBe(0);
  });
});

describe('проверка ввода', () => {
  it('некорректные параметры отвергаются', () => {
    expect(ndmSelection.compute(values({ b: 0 })).ok).toBe(false);
    expect(ndmSelection.compute(values({ h: 0 })).ok).toBe(false);
    expect(ndmSelection.compute(values({ a: 0 })).ok).toBe(false);
    expect(ndmSelection.compute(values({ aTop: 0 })).ok).toBe(false);
    expect(ndmSelection.compute(values({ aTop: 570, a: 40, h: 600 })).ok).toBe(false);
    expect(ndmSelection.compute(values({ moment: -1 })).ok).toBe(false);
    expect(ndmSelection.compute(values({ concrete: 'B99' })).ok).toBe(false);
    expect(ndmSelection.compute(values({ rebar: 'A999' })).ok).toBe(false);
    expect(ndmSelection.compute(values({ diagram: 'unknown' })).ok).toBe(false);
  });
});
