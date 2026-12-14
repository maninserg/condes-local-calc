/**
 * Тесты модуля «Расчет балки по прогибам».
 *
 * Эталон — пример 44 пособия к СП 63 (стр. 227–228):
 * плита b = 100 см (1000 мм), h = 20 см (200 мм), h0 = 17,3 см (a = 27 мм),
 * пролёт l = 5,6 м; В15 (Rb,ser = 11 МПа, Rbt,ser = 1,1 МПа); As = 7,69 см²;
 * q = 7,0 кН/м, q_l = 6,5 кН/м (постоянные и длительные).
 * Пособие: M = 25,5 кН·м; μ = 0,0045; αs1 = 560/11 = 50,9;
 * μas1 = 0,226 → φ1 = 0,43; μas1 = 0,121 → φ2 = 0,13;
 * (1/r)max = 9,99·10⁻⁶ 1/мм; f = 32,6 мм; f_ult = 28,7 мм — условие не выполняется.
 */

import { describe, expect, it } from 'vitest';
import {
  deflection,
  phi1,
  phi2,
  S_CANTILEVER,
  S_UNIFORM,
  SUPPORT_OPTIONS,
  ultimateDeflection,
} from '../../../src/modules/deflection/module';
import type { ResultRow } from '../../../src/core/types';

/** Перевод: 1 тс = 9,80665 кН. */
const KN_PER_TON = 9.80665;

function allRows(values: Record<string, number | string>): ResultRow[] {
  return deflection.compute(values).groups.flatMap((group) => [...group.rows]);
}

function row(label: string, values: Record<string, number | string>): ResultRow | undefined {
  return allRows(values).find((item) => item.label === label);
}

function rowNumber(label: string, values: Record<string, number | string>): number {
  return Number(row(label, values)?.value);
}

function values(patch: Record<string, number | string> = {}): Record<string, number | string> {
  const base: Record<string, number | string> = {};
  for (const param of deflection.params) base[param.id] = param.default as number | string;
  return { ...base, ...patch };
}

describe('описание модуля', () => {
  it('относится к КЖ и ссылается на СП 63 и пособие', () => {
    expect(deflection.sectionId).toBe('rc');
    expect(deflection.id).toBe('deflection');
    expect(deflection.standard).toContain('8.2.');
    expect(deflection.description).toContain('4.5');
  });

  it('коэффициент S: 5/48 для шарнирной и двух заделок, 1/4 для консоли', () => {
    expect(S_UNIFORM).toBeCloseTo(5 / 48, 6);
    expect(S_CANTILEVER).toBeCloseTo(1 / 4, 6);
  });

  it('есть три схемы опирания и верхняя арматура над опорами, включая 0 стержней', () => {
    const support = deflection.params.find((p) => p.id === 'support');
    expect(support?.kind).toBe('select');
    expect(support?.default).toBe('pinned');
    expect(SUPPORT_OPTIONS.map((o) => o.value)).toEqual(['pinned', 'fixed', 'cantilever']);
    expect(support?.options?.map((o) => o.label)).toEqual([
      'Шарнирная (свободно опёртая)',
      'Заделка с двух сторон',
      'Консоль слева (заделка)',
    ]);
    expect(deflection.params.find((p) => p.id === 'asTopN')?.default).toBe('5');
    expect(deflection.params.find((p) => p.id === 'asTopD')?.default).toBe('12');
    const area = values();
    expect(area.asTop).toBeCloseTo(5 * 1.131, 3);
    const norm = deflection.normalize?.({ ...area, asTopN: '3', asTopD: '20' });
    expect(norm?.asTop).toBeCloseTo(3 * 3.142, 3);
    const topParam = deflection.params.find((p) => p.id === 'asTopN');
    expect(topParam?.options?.[0]?.value).toBe('0');
    const zero = deflection.normalize?.({ ...area, asTopN: '0', asTopD: '12' });
    expect(zero?.asTop).toBe(0);
  });

  it('при верхней арматуре 0 стержней шарнирная схема считается без неё', () => {
    const v = values({ asTopN: '0', asTopD: '12' });
    const result = deflection.compute(v);
    expect(result.ok).toBe(true);
    expect(rowNumber('Приведённый момент инерции Ired', v)).toBeCloseTo(73263, -2);
    expect(rowNumber('Прогиб без учёта трещин f_un', v)).toBeCloseTo(17.5, 1);
    expect(result.figures?.[0]?.svg ?? '').toContain('A’s = 0 (не задана)');
  });

  it('для заделки и консоли при 0 стержней сверху выдаётся ошибка', () => {
    const fixed = deflection.compute(values({ support: 'fixed', asTopN: '0' }));
    expect(fixed.ok).toBe(false);
    expect(fixed.warnings.join(' ')).toContain('верхнюю арматуру');
    const cant = deflection.compute(values({ support: 'cantilever', asTopN: '0' }));
    expect(cant.ok).toBe(false);
  });

  it('по умолчанию класс бетона B25, диаметр Ø12, площадь As считается по количеству и диаметру', () => {
    const concreteParam = deflection.params.find((p) => p.id === 'concrete');
    expect(concreteParam?.default).toBe('B25');
    const spanParam = deflection.params.find((p) => p.id === 'l');
    expect(spanParam?.default).toBe(6);
    const diameterParam = deflection.params.find((p) => p.id === 'asD');
    expect(diameterParam?.default).toBe('12');
    const area = values();
    expect(area.as).toBeCloseTo(5 * 1.131, 3);
    const normalized = deflection.normalize?.({ ...area, asN: '3', asD: '20' });
    expect(normalized?.as).toBeCloseTo(3 * 3.142, 3);
  });
});

describe('таблицы пособия', () => {
  it('φ1 по табл. 4.5: 0,43 при μas1 = 0,226 (пример 44)', () => {
    expect(phi1(0.226)).toBeCloseTo(0.43, 2);
    expect(phi1(0.05)).toBe(0.6);
    expect(phi1(1.2)).toBe(0.2);
  });

  it('φ2 по табл. 4.6: при μas1 = 0,121 и μ = 0,0045 — 0,14 (продолжительное)', () => {
    expect(phi2(0.121, 0.0045, 'long')).toBeCloseTo(0.141, 3);
    expect(phi2(0.121, 0.0045, 'short')).toBeCloseTo(0.162, 3);
  });

  it('предельный прогиб по СП 20: 3 м → 20 мм, 4,5 м → 25 мм, 6 м → 30 мм', () => {
    expect(ultimateDeflection(3)).toBeCloseTo(20, 6);
    expect(ultimateDeflection(4.5)).toBeCloseTo(25, 6);
    expect(ultimateDeflection(6)).toBeCloseTo(30, 6);
    expect(ultimateDeflection(0.6)).toBeCloseTo(5, 6);
    expect(ultimateDeflection(12)).toBeCloseTo(60, 6);
  });
});

describe('пример 44 пособия', () => {
  // Пример 44: В15, As = 7,69 см² — 5Ø14 = 7,695 см² по ГОСТ 34028-2016
  const v = values({ l: 5.6, concrete: 'B15', asN: '5', asD: '14' });

  it('момент M = 25,5 кН·м = 2,60 тс·м', () => {
    expect(rowNumber('Изгибающий момент M', v)).toBeCloseTo(25.5 / KN_PER_TON, 2);
  });

  it('коэффициент армирования μ = 0,0045 и φ1 = 0,43', () => {
    expect(rowNumber('Коэффициент армирования μ', v)).toBeCloseTo(0.00445, 4);
    expect(rowNumber('φ1 (табл. 4.5)', v)).toBeCloseTo(0.43, 2);
  });

  it('кривизна (1/r) ≈ 9,99·10⁻⁶ 1/мм (допуск 3 % из-за φ2 = 0,14 вместо 0,13)', () => {
    const curvature = rowNumber('Кривизна (1/r)', v);
    expect(Math.abs(curvature - 9.99) / 9.99).toBeLessThan(0.03);
  });

  it('прогиб f ≈ 32,6 мм (допуск 3,5 %)', () => {
    const f = rowNumber('Прогиб f', v);
    expect(Math.abs(f - 32.6) / 32.6).toBeLessThan(0.035);
  });

  it('предельный прогиб f_ult = 28,7 мм, условие не выполняется', () => {
    expect(rowNumber('Предельный прогиб f_ult', v)).toBeCloseTo(28.67, 1);
    expect(row('Условие f ≤ f_ult', v)?.value).toBe('не выполняется');
  });

  it('выдаётся предупреждение о превышении предельного прогиба', () => {
    const result = deflection.compute(v);
    expect(result.warnings.join(' ')).toContain('не выполняется');
  });

  it('при непродолжительном действии используется полная нагрузка q и αs1 = 300/Rb,ser', () => {
    const short = values({ l: 5.6, concrete: 'B15', asN: '5', asD: '14', duration: 'short' });
    const result = deflection.compute(short);
    expect(result.ok).toBe(true);
    // M из q = 7,0 кН/м: 27,4 кН·м
    expect(rowNumber('Изгибающий момент M', short)).toBeCloseTo(27.45 / KN_PER_TON, 2);
    expect(rowNumber('φ1 (табл. 4.5)', short)).toBeCloseTo(0.525, 2);
  });

  it('прогиб растёт при увеличении пролёта и при уменьшении армирования', () => {
    const base = rowNumber('Прогиб f', v);
    expect(rowNumber('Прогиб f', values({ l: 6.5 }))).toBeGreaterThan(base);
    expect(rowNumber('Прогиб f', values({ concrete: 'B15', asN: '2', asD: '14' }))).toBeGreaterThan(base);
  });

  it('поясняет формулы и таблицы в примечаниях', () => {
    const notes = deflection.compute(v).notes.join(' ');
    expect(notes).toContain('(4.48)');
    expect(notes).toContain('таблица 4.5');
    expect(notes).toContain('таблица 4.6');
    expect(notes).toContain('S = 5/48');
    expect(notes).toContain('Нагрузки — нормативные (γf = 1,0)');
    expect(notes).toContain('СП 20.13330');
    expect(notes).toContain('по табл. 8.3');
    expect(notes).toContain('на 1 пог. м');
  });
});

describe('схема к расчёту', () => {
  it('результат содержит SVG-схему балки и сечения вверху результатов', () => {
    const result = deflection.compute(values({ l: 5.6, concrete: 'B15', asN: '5', asD: '14' }));
    const figure = result.figures?.[0];

    expect(result.figures).toHaveLength(1);
    expect(figure?.placement).toBe('top');
    expect(figure?.title).toContain('Схема');
    const svg = figure?.svg ?? '';
    expect(svg).toContain('<svg');
    expect(svg).toContain('q_l = 0,663 тс/м');
    expect(svg).toContain('f = 31,7 мм');
    expect(svg).toContain('l = 5,6 м');
    expect(svg).toContain('бетон B15');
    expect(svg).toContain('As = 5Ø14 · 7,695 см²');
    expect(svg).toContain('b = 1\u00A0000 мм');
    expect(svg).toContain('h = 200');
    expect(svg).toContain('h0 = 173');
    expect(svg).toContain('a = 27');
  });

  it('подписи количества стержней без «шт.»', () => {
    const param = deflection.params.find((p) => p.id === 'asN');
    expect(param?.options?.[0]?.label).toBe('1');
    expect(param?.options?.map((o) => o.label)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10']);
  });
});

describe('заделка с двух сторон и проверка без трещин', () => {
  const fixed = { ...values(), support: 'fixed' };

  it('моменты перераспределены: M_sup ≈ 1,742 и M_mid ≈ 1,242 тс·м', () => {
    expect(rowNumber('Опорный момент M_sup (заделка)', fixed)).toBeCloseTo(1.742, 2);
    expect(rowNumber('Изгибающий момент M_mid (пролёт)', fixed)).toBeCloseTo(1.242, 2);
    expect(rowNumber('Изгибающий момент M_mid (пролёт)', fixed) + rowNumber('Опорный момент M_sup (заделка)', fixed)).toBeCloseTo(2.9835, 2);
    const share = rowNumber('Доля опорного момента M_sup/(q·l²/8)', fixed);
    expect(share).toBeLessThan(2 / 3);
    expect(share).toBeGreaterThan(0.5);
  });

  it('кривизны с трещинами: пролёт ≈ 1,35·10⁻⁶, опора ≈ 3,98·10⁻⁶ 1/мм', () => {
    expect(rowNumber('Кривизна в середине пролёта (1/r)_mid', fixed)).toBeCloseTo(1.35, 2);
    expect(rowNumber('Кривизна на опоре (1/r)_sup', fixed)).toBeCloseTo(3.98, 1);
  });

  it('прогиб с трещинами ≈ 2,08 мм, без трещин ≈ 3,17 мм, принят 3,17 мм', () => {
    expect(rowNumber('Прогиб с учётом трещин f_cr', fixed)).toBeCloseTo(2.08, 1);
    expect(rowNumber('Прогиб без учёта трещин f_un', fixed)).toBeCloseTo(3.17, 1);
    expect(rowNumber('Прогиб f', fixed)).toBeCloseTo(3.17, 1);
    expect(rowNumber('Приведённый момент инерции Ired', fixed)).toBeCloseTo(80730, -2);
  });

  it('схема заделки содержит обе заделки и перераспределённые моменты', () => {
    const svg = deflection.compute(fixed).figures?.[0]?.svg ?? '';
    expect(svg).toContain('заделка');
    expect(svg).toContain('M_mid = 1,24 тс·м');
    expect(svg).toContain('M_sup = 1,74 тс·м');
    expect(svg).toContain('f_cr = 2,1 мм');
    expect(svg).toContain('f_un = 3,2 мм');
    expect(svg).toContain('∫κ dx = 0');
  });

  it('примечания объясняют перераспределение и проверку без трещин', () => {
    const notes = deflection.compute(fixed).notes.join(' ');
    expect(notes).toContain('∫₀^{l/2} κ dx = 0');
    expect(notes).toContain('(4.38)');
    expect(notes).toContain('(4.42)');
    expect(notes).toContain('Ired');
  });
});

describe('консоль слева', () => {
  const cant = { ...values(), support: 'cantilever' };

  it('момент в заделке q·l²/2 = 11,934 тс·м, кривизна по верхней арматуре', () => {
    expect(rowNumber('Изгибающий момент M (в заделке)', cant)).toBeCloseTo(11.934, 2);
    expect(rowNumber('Кривизна у заделки (1/r)', cant)).toBeCloseTo(57.49, 1);
  });

  it('прогиб с трещинами ≈ 517 мм, без трещин ≈ 152 мм, принят 517 мм', () => {
    expect(rowNumber('Прогиб с учётом трещин f_cr', cant)).toBeCloseTo(517.4, -1);
    expect(rowNumber('Прогиб без учёта трещин f_un', cant)).toBeCloseTo(152.2, 0);
    expect(rowNumber('Прогиб f', cant)).toBeCloseTo(517.4, -1);
    expect(row('Условие f ≤ f_ult', cant)?.value).toBe('не выполняется');
  });

  it('предельный прогиб консоли — по удвоенному вылету 2·l = 60 мм', () => {
    expect(rowNumber('Предельный прогиб f_ult', cant)).toBeCloseTo(60, 1);
    expect(row('Предельный прогиб f_ult', cant)?.formula).toContain('2·l');
  });

  it('схема консоли содержит заделку, вылет и f = 517,4 мм', () => {
    const svg = deflection.compute(cant).figures?.[0]?.svg ?? '';
    expect(svg).toContain('заделка');
    expect(svg).toContain('(вылет)');
    expect(svg).toContain('f = 517,4 мм');
    expect(svg).toContain('f = (1/4)');
  });
});

describe('проверка ввода', () => {
  it('некорректные параметры отвергаются', () => {
    expect(deflection.compute(values({ l: 0 })).ok).toBe(false);
    expect(deflection.compute(values({ b: 0 })).ok).toBe(false);
    expect(deflection.compute(values({ a: 200 })).ok).toBe(false);
    expect(deflection.compute(values({ asN: '0' })).ok).toBe(false);
    expect(deflection.compute(values({ asD: 7 })).ok).toBe(false);
    expect(deflection.compute(values({ qFull: -1 })).ok).toBe(false);
    expect(deflection.compute(values({ concrete: 'B99' })).ok).toBe(false);
    expect(deflection.compute(values({ support: 'unknown' })).ok).toBe(false);
    expect(deflection.compute(values({ asTopN: '11' })).ok).toBe(false);
    expect(deflection.compute(values({ asTopN: '2', asTopD: 7 })).ok).toBe(false);
    expect(deflection.compute(values({ duration: 'long', qLong: 0 })).ok).toBe(false);
  });
});
