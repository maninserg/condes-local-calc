/**
 * Тесты модуля «Прочность наклонного сечения (поперечная сила)».
 *
 * Эталоны — примеры из «Пособия по проектированию бетонных и железобетонных
 * конструкций из тяжёлого бетона без предварительного напряжения арматуры»
 * (к СП 63.13330):
 *
 *  - Пример 12: ребро ТТ-образной плиты, h = 350, b = 85, a = 35 (h0 = 315),
 *    В15 (Rb = 8,5; Rbt = 0,75), хомуты Ø8 A400 (Asw = 50,3 мм², Rsw = 280 МПа)
 *    с шагом sw = 100 мм; q = 21,9 кН/м, qv = 18 кН/м (q1 = q − 0,5·qv = 12,9 кН/м);
 *    Qmax = 62 кН.
 *    Итог пособия: qsw = 140,8 Н/мм; Mb = 9,488·10⁶ Н·мм; c = 283 мм;
 *    Qsw = 29,88 кН; Qb = 33,52 кН; Q = 58,35 кН; Qb + Qsw = 63,4 кН > 58,35 кН;
 *    полоса 68,3 кН > 62 кН; sw,max = 102 мм > 100 мм — всё обеспечено.
 *
 *  - Пример 13: балка b = 200, h = 400, h0 = 370, В25 (Rbt = 1,05),
 *    хомуты 2 ветви Ø8 A240 (Asw = 101 мм², Rsw = 170 МПа) с шагом 150 мм;
 *    qv = 36, qg = 14 (q1 = 32 кН/м); Qmax = 137,5 кН.
 *    Итог пособия: qsw = 114,5 Н/мм; Mb = 43,12·10⁶ Н·мм; c = 1161 мм, c0 = 2h0 = 740 мм;
 *    Qsw = 63,55 кН; Qb = 37,14 кН (по СП 63.13330.2018 ограничивается снизу
 *    0,5·Rbt·b·h0 = 38,85 кН); Q = 100,35 кН; 100,69 (102,4) > 100,35 — обеспечено.
 */

import { describe, expect, it } from 'vitest';
import { computeMomentCheck, computeShear, N_PER_TON, shear } from '../../../src/modules/shear/module';
import type { ResultRow } from '../../../src/core/types';

/** Все строки результата модуля. */
function allRows(values: Record<string, number | string>): ResultRow[] {
  return shear.compute(values).groups.flatMap((group) => [...group.rows]);
}

/** Значение строки по подписи. */
function row(label: string, values: Record<string, number | string>): ResultRow | undefined {
  return allRows(values).find((item) => item.label === label);
}

/** Числовое значение строки. */
function rowNumber(label: string, values: Record<string, number | string>): number {
  return Number(row(label, values)?.value);
}

/** кН → тс. */
const ton = (kN: number): number => kN / 9.80665;

/** Значения по умолчанию плюс переопределения. */
function values(patch: Record<string, number | string> = {}): Record<string, number | string> {
  const base: Record<string, number | string> = {};
  for (const param of shear.params) base[param.id] = param.default as number | string;
  return { ...base, ...patch };
}

/** Пример 12 пособия в единицах формул (Н, мм). */
const EX12 = {
  b: 85,
  h0: 315,
  rb: 8.5,
  rbt: 0.75,
  rsw: 280,
  asw: 50.3,
  sw: 100,
  q1: 12.9,
  q: 62000,
};

/** Пример 13 пособия в единицах формул (Н, мм). */
const EX13 = {
  b: 200,
  h0: 370,
  rb: 14.5,
  rbt: 1.05,
  rsw: 170,
  asw: 101,
  sw: 150,
  q1: 32,
  q: 137500,
};

describe('описание модуля', () => {
  it('относится к разделу КЖ и ссылается на СП 63 п. 8.1.31–8.1.34', () => {
    expect(shear.sectionId).toBe('rc');
    expect(shear.id).toBe('shear');
    expect(shear.standard).toContain('8.1.31');
    expect(shear.standard).toContain('8.1.34');
  });

  it('высота сечения h и расстояние a до центра нижней арматуры, h0 = h − a', () => {
    const b = shear.params.find((p) => p.id === 'b');
    const h = shear.params.find((p) => p.id === 'h');
    const a = shear.params.find((p) => p.id === 'a');
    const v = values();

    expect(b?.default).toBe(150);
    expect(h?.default).toBe(450);
    expect(a?.default).toBe(35);
    expect(shear.params.some((p) => p.id === 'h0')).toBe(false);
    expect(rowNumber('h0 — рабочая высота', v)).toBe(415);
  });

  it('силы в тс, нагрузка в тс/м', () => {
    expect(shear.params.find((p) => p.id === 'q')?.unit).toBe('тс');
    expect(shear.params.find((p) => p.id === 'q1')?.unit).toBe('тс/м');
  });

  it('по умолчанию бетон B25, поперечная и продольная арматура A500', () => {
    expect(shear.params.find((p) => p.id === 'concrete')?.default).toBe('B25');
    expect(shear.params.find((p) => p.id === 'rsw')?.default).toBe('A500');
    expect(shear.params.find((p) => p.id === 'rs')?.default).toBe('A500');
  });

  it('хомут: диаметр по сортаменту (по умолчанию Ø8), срезы (по умолчанию 2), площадь — производное поле', () => {
    const dsw = shear.params.find((p) => p.id === 'dsw');
    const nsw = shear.params.find((p) => p.id === 'nsw');
    const asw = shear.params.find((p) => p.id === 'asw');

    expect(dsw?.kind).toBe('select');
    expect(dsw?.default).toBe('8');
    expect(dsw?.options?.map((option) => option.value)).toContain('8');
    expect(dsw?.options?.map((option) => option.value)).toContain('40');
    expect(nsw?.default).toBe('2');
    expect(nsw?.options?.map((option) => option.value)).toEqual(['0', '1', '2', '3', '4', '5', '6']);
    expect(asw?.derived).toBe(true);
    expect(asw?.unit).toBe('см²');
    expect(asw?.default).toBeCloseTo(1.006, 3);
  });

  it('площадь хомутов в сечении вычисляется из диаметра и числа срезов', () => {
    // 1×Ø8 = 0,503 см²; 2×Ø8 = 1,006 см²; 2×Ø12 = 2·1,131 = 2,262 см²
    expect(Number(shear.normalize?.({ dsw: '8', nsw: '1' })?.asw)).toBeCloseTo(0.503, 3);
    expect(Number(shear.normalize?.({ dsw: '8', nsw: '2' })?.asw)).toBeCloseTo(1.006, 3);
    expect(Number(shear.normalize?.({ dsw: '12', nsw: '2' })?.asw)).toBeCloseTo(2.262, 3);
    expect(Number(shear.normalize?.({ dsw: '6', nsw: '1' })?.asw)).toBeCloseTo(0.283, 3);
  });
});

describe('пример 12 пособия (ребро плиты, В15, Ø8 A400 шаг 100)', () => {
  const r = computeShear(EX12);

  it('интенсивность хомутов qsw = 140,8 Н/мм и Mb = 9,488·10⁶ Н·мм', () => {
    expect(r.qsw).toBeCloseTo(140.8, 1);
    expect(r.mb / 1e6).toBeCloseTo(9.488, 2);
  });

  it('длина проекции c = 283 мм (случай qsw/(Rbt·b) > 2)', () => {
    expect(r.c).toBeCloseTo(283, 0);
    expect(r.c0).toBeCloseTo(283, 0);
  });

  it('Qb = 33,52 кН, Qsw = 29,88 кН, Q = 58,35 кН', () => {
    expect(r.qb / 1000).toBeCloseTo(33.52, 1);
    expect(r.qswForce / 1000).toBeCloseTo(29.88, 1);
    expect(r.qSection / 1000).toBeCloseTo(58.35, 1);
  });

  it('прочность обеспечена: Qb + Qsw = 63,4 кН > 58,35 кН', () => {
    expect(r.shearOk).toBe(true);
    expect((r.qb + r.qswForce) / 1000).toBeCloseTo(63.4, 0);
  });

  it('полоса между наклонными сечениями: 0,3·Rb·b·h0 = 68,3 кН > 62 кН', () => {
    expect(r.strutOk).toBe(true);
    expect(r.qStrut / 1000).toBeCloseTo(68.28, 1);
  });

  it('максимальный шаг sw,max = 102 мм, заданный 100 мм проходит', () => {
    expect(r.swMax).toBeCloseTo(102, 0);
    expect(EX12.sw).toBeLessThanOrEqual(r.swMax);
  });
});

describe('пример 13 пособия (балка, В25, 2Ø8 A240 шаг 150)', () => {
  const r = computeShear(EX13);

  it('qsw = 114,5 Н/мм, Mb = 43,12·10⁶ Н·мм', () => {
    expect(r.qsw).toBeCloseTo(114.5, 1);
    expect(r.mb / 1e6).toBeCloseTo(43.12, 1);
  });

  it('c = 1161 мм (случай qsw/(Rbt·b) ≤ 2), расчётная c0 = 2h0 = 740 мм', () => {
    expect(r.c / 1000).toBeCloseTo(1.161, 2);
    expect(r.c0).toBeCloseTo(740, 0);
  });

  it('Q = 100,35 кН, Qsw = 63,55 кН', () => {
    expect(r.qSection / 1000).toBeCloseTo(100.35, 1);
    expect(r.qswForce / 1000).toBeCloseTo(63.55, 0);
  });

  it('Qb ограничен снизу 0,5·Rbt·b·h0 = 38,85 кН (по СП 63.13330.2018)', () => {
    const raw = r.mb / r.c; // 37,14 кН по пособию
    expect(raw / 1000).toBeCloseTo(37.14, 0);
    expect(r.qb / 1000).toBeCloseTo(38.85, 1);
  });

  it('прочность обеспечена: Qb + Qsw = 102,4 кН > 100,35 кН', () => {
    expect(r.shearOk).toBe(true);
    expect((r.qb + r.qswForce) / 1000).toBeGreaterThan(100.35);
  });
});

describe('модуль: расчёт в тс', () => {
  it('пример 12 в тс: Qb + Qsw ≈ 6,47 тс, Q ≈ 5,95 тс, прочность обеспечена', () => {
    const v = values({
      b: 85,
      h: 350,
      a: 35,
      concrete: 'B15',
      rsw: 'A400',
      dsw: '8',
      nsw: '1',
      sw: 100,
      q1: ton(12.9),
      q: ton(62),
      ds: '20',
      ns: '3',
      rs: 'A400',
    });
    const result = shear.compute(v);

    expect(result.ok).toBe(true);
    expect(rowNumber('Qb + Qsw (воспринимается)', v)).toBeCloseTo(ton(63.4), 1);
    expect(rowNumber('Q в наклонном сечении', v)).toBeCloseTo(ton(58.35), 1);
    expect(rowNumber('Qb — поперечная сила от бетона', v)).toBeCloseTo(ton(33.52), 1);
    expect(rowNumber('Qsw — поперечная сила от хомутов', v)).toBeCloseTo(ton(29.88), 1);
    expect(row('Прочность по наклонному сечению', v)?.value).toBe('обеспечена');
    expect(row('Полоса между наклонными сечениями', v)?.value).toBe('обеспечена');
    expect(result.warnings).toHaveLength(0);
  });

  it('пример 13 в тс: прочность обеспечена', () => {
    const v = values({
      b: 200,
      h: 400,
      a: 30,
      concrete: 'B25',
      rsw: 'A240',
      dsw: '8',
      nsw: '2',
      sw: 150,
      q1: ton(32),
      q: ton(137.5),
    });
    const result = shear.compute(v);

    expect(result.ok).toBe(true);
    expect(row('Прочность по наклонному сечению', v)?.value).toBe('обеспечена');
    expect(rowNumber('qsw — интенсивность хомутов', v)).toBeCloseTo(116.2, 0);
  });

  it('результат и составляющие с единицами тс, кгс/см, кН·м', () => {
    const v = values();
    expect(row('Qb — поперечная сила от бетона', v)?.unit).toBe('тс');
    expect(row('qsw — интенсивность хомутов', v)?.unit).toBe('кгс/см');
    expect(row('Mb', v)?.unit).toBe('кН·м');
    expect(row('Asw — площадь хомутов', v)?.unit).toBe('см²');
    expect(rowNumber('Asw — площадь хомутов', v)).toBeCloseTo(1.006, 2);
    expect(row('As — площадь продольной арматуры', v)?.unit).toBe('см²');
    expect(rowNumber('As — площадь продольной арматуры', v)).toBeCloseTo(9.818, 2);
    expect(row('Ms + Msw (воспринимается)', v)?.unit).toBe('тс·м');
    expect(row('Ms + Msw (воспринимается)', v)?.emphasis).toBe(true);
  });
});

describe('отказы и предупреждения', () => {
  it('полоса не проходит при большом Q — предупреждение', () => {
    const v = values({ q: 200 });
    const result = shear.compute(v);

    expect(row('Полоса между наклонными сечениями', v)?.value).toBe('не обеспечена');
    expect(result.warnings.join(' ')).toContain('полосе между наклонными сечениями');
  });

  it('малая интенсивность хомутов (Ø6, 1 срез, шаг 600) — хомуты не учитываются, Qsw = 0', () => {
    const v = values({ dsw: '6', nsw: '1', sw: 600 });
    const result = shear.compute(v);

    expect(rowNumber('qsw — интенсивность хомутов', v)).toBeCloseTo(14.4, 1);
    expect(result.warnings.join(' ')).toContain('кгс/см');
    expect(result.warnings.join(' ')).not.toContain('Н/мм');
    expect(result.warnings.join(' ')).toContain('0,25·Rbt·b');
    expect(rowNumber('Qsw — поперечная сила от хомутов', v)).toBe(0);
  });

  it('слишком большой шаг хомутов — предупреждения', () => {
    const v = values({ sw: 500 });
    const result = shear.compute(v);

    expect(result.warnings.join(' ')).toContain('sw,max');
    expect(result.warnings.join(' ')).toContain('h0/2');
  });

  it('некорректный ввод отвергается', () => {
    expect(shear.compute(values({ b: 0 })).ok).toBe(false);
    expect(shear.compute(values({ h: 0 })).ok).toBe(false);
    expect(shear.compute(values({ h: 350, a: 350 })).ok).toBe(false);
    expect(shear.compute(values({ a: 0 })).ok).toBe(false);
    expect(shear.compute(values({ dsw: '7' })).ok).toBe(false);

    expect(shear.compute(values({ sw: 0 })).ok).toBe(false);
    expect(shear.compute(values({ q1: -1 })).ok).toBe(false);
    expect(shear.compute(values({ q: -1 })).ok).toBe(false);
    expect(shear.compute(values({ concrete: 'B99' })).ok).toBe(false);
    expect(shear.compute(values({ rsw: 'A999' })).ok).toBe(false);
  });

  it('поясняет формулы и единицы в примечаниях', () => {
    const notes = shear.compute(values()).notes.join(' ');

    expect(notes).toContain('8.1.32');
    expect(notes).toContain('8.1.33');
    expect(notes).toContain('0,75·qsw');
    expect(notes).toContain('1 тс = 9,80665 кН');
  });

  it('константа перевода: 10 тс = 98,0665 кН', () => {
    expect(N_PER_TON).toBeCloseTo(9806.65, 4);
  });
});

describe('наклонное сечение на действие момента (п. 8.1.35)', () => {
  it('продольная арматура задаётся диаметром и количеством, площадь — производное поле', () => {
    const ds = shear.params.find((p) => p.id === 'ds');
    const ns = shear.params.find((p) => p.id === 'ns');
    const asl = shear.params.find((p) => p.id === 'asl');
    const rs = shear.params.find((p) => p.id === 'rs');

    expect(ds?.default).toBe('25');
    expect(ns?.default).toBe('2');
    expect(ns?.options).toHaveLength(10);
    expect(asl?.derived).toBe(true);
    expect(asl?.unit).toBe('см²');
    expect(asl?.default).toBeCloseTo(9.818, 3);
    expect(rs?.default).toBe('A500');
    expect(rs?.options?.map((option) => option.value)).toEqual(['A240', '400', 'A500', 'A600'].map((v) => (v === '400' ? 'A400' : v)));
  });

  it('normalize считает площадь продольной арматуры по ГОСТ 34028-2016', () => {
    expect(Number(shear.normalize?.({ ds: '25', ns: '2' })?.asl)).toBeCloseTo(9.818, 3);
    expect(Number(shear.normalize?.({ ds: '20', ns: '3' })?.asl)).toBeCloseTo(9.426, 3);
    expect(Number(shear.normalize?.({ ds: '12', ns: '1' })?.asl)).toBeCloseTo(1.131, 3);
  });

  it('computeMomentCheck: c = 2h0, Ms = Ns·zs, Msw = 0,5·qsw·c², M = Q·c − q1·c²/2', () => {
    const m = computeMomentCheck({ q: 100000, q1: 20, h0: 300, nsForce: 300000, zs: 260, qsw: 100 });

    expect(m.c).toBe(600);
    expect(m.ms).toBeCloseTo(78e6, 0);
    expect(m.msw).toBeCloseTo(18e6, 0);
    expect(m.mSection).toBeCloseTo(60e6 - 3.6e6, 0);
    expect(m.momentOk).toBe(true);
  });

  it('пример 20 пособия (анкеры не учитываются, Ns = Rs·As): Ms ≈ 89 кН·м, Msw ≈ 29,6 кН·м, M ≈ 49,9 кН·м', () => {
    const v = values({
      b: 200,
      h: 400,
      a: 40,
      concrete: 'B15',
      rsw: 'A240',
      dsw: '8',
      nsw: '2',
      sw: 150,
      q1: ton(29),
      q: ton(79.75),
      ds: '25',
      ns: '2',
      rs: 'A400',
    });
    const result = shear.compute(v);

    expect(result.ok).toBe(true);
    expect(rowNumber('Ms — момент от продольной арматуры', v)).toBeCloseTo(ton(88.98), 1);
    expect(rowNumber('Msw — момент от хомутов', v)).toBeCloseTo(ton(29.55), 1);
    expect(rowNumber('M — момент в сечении при c = 2h0', v)).toBeCloseTo(ton(49.9), 1);
    expect(rowNumber('Ns — усилие в продольной арматуре', v)).toBeCloseTo(ton(343.63), 1);
    expect(rowNumber('zs — плечо внутренней пары', v)).toBeCloseTo(258.9, 1);
    expect(rowNumber('c — длина проекции (2h0)', v)).toBe(720);
    expect(row('Прочность наклонного сечения на действие момента', v)?.value).toBe('обеспечена');
    expect(result.warnings).toHaveLength(0);
  });

  it('слабая продольная арматура и неучтённые хомуты — по моменту не обеспечена', () => {
    const v = values({
      b: 200,
      h: 400,
      a: 40,
      concrete: 'B15',
      rsw: 'A240',
      dsw: '6',
      nsw: '1',
      sw: 600,
      q1: ton(29),
      q: ton(79.75),
      ds: '6',
      ns: '1',
      rs: 'A400',
    });
    const result = shear.compute(v);

    expect(row('Прочность наклонного сечения на действие момента', v)?.value).toBe('не обеспечена');
    expect(result.warnings.join(' ')).toContain('на действие момента');
  });

  it('некорректный диаметр/количество продольных стержней отвергаются', () => {
    expect(shear.compute(values({ ds: '7' })).ok).toBe(false);
    expect(shear.compute(values({ ns: '11' })).ok).toBe(false);
    expect(shear.compute(values({ rs: 'A999' })).ok).toBe(false);
  });

  it('0 срезов хомутов — хомутов нет: Asw = 0, Qsw = 0, предупреждение', () => {
    const v = values({ nsw: '0' });
    const result = shear.compute(v);

    expect(result.ok).toBe(true);
    expect(Number(shear.normalize?.({ dsw: '8', nsw: '0' })?.asw)).toBe(0);
    expect(rowNumber('Qsw — поперечная сила от хомутов', v)).toBe(0);
    expect(result.warnings.join(' ')).toContain('0,25·Rbt·b');
  });

  it('поясняет моментную проверку в примечаниях', () => {
    const notes = shear.compute(values()).notes.join(' ');

    expect(notes).toContain('8.1.35');
    expect(notes).toContain('c = 2h0');
    expect(notes).toContain('полное Rs·As');
  });
});

describe('схема к расчёту', () => {
  it('результат содержит SVG-схему с действующими силами и параметрами', () => {
    const result = shear.compute(values());
    const figure = result.figures?.[0];

    expect(result.figures).toHaveLength(1);
    expect(figure?.placement).toBe('top');
    expect(figure?.title).toContain('Схема');
    const svg = figure?.svg ?? '';
    expect(svg).toContain('<svg');
    expect(svg).toContain('Qmax = 6,32 тс');
    expect(svg).toContain('q1 = 1,32 тс/м');
    expect(svg).toContain('c = 2h0 = 830 мм');
    expect(svg).toContain('хомуты Ø8, 2 срез(а), шаг 100 мм, Asw = 1,006 см²');
    expect(svg).toContain('As = 2Ø25, 9,818 см²');
    expect(svg).toContain('h = 450');
    expect(svg).toContain('h0 = 415');
    expect(svg).toContain('a = 35');
  });
});
