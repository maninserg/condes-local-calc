/**
 * Тесты модуля «Прочность нормального сечения по НДМ при чистом изгибе (проверка)».
 *
 * Эталоны — примеры из книги:
 *   Трекин Н.Н., Алексейцев А.В., Бобров В.В., Домарова Е.В. «Расчёт железобетонных
 *   изгибаемых конструкций на основе нелинейной деформационной модели», МГСУ, 2023.
 *
 *  - Пример 2.1 (стр. 29–32): b=250, h=700, a=50, B25, A400, As=2413 мм², M=100 кН·м —
 *    σs = 72,233 МПа, εs = 0,00036, 1/r = 8,66·10⁻⁴ 1/м, прочность обеспечена.
 *  - Пример 2.2 (стр. 33–34): b=300, h=700, a=70, a'=30, B20, A400, As=4826 мм²,
 *    A's=339 мм² — предельная несущая способность M = 645 кН·м.
 *  - Пример 2.3 — внецентренное сжатие (N ≠ 0), в модуль не входит.
 */

import { describe, expect, it } from 'vitest';
import {
  barsArea,
  concreteStress,
  KN_PER_TON,
  ndmBending,
  ndmCapacity,
  steelStress,
  type NdmSection,
} from '../../../src/modules/ndm-bending/module';
import type { ResultRow } from '../../../src/core/types';

/** Все строки результата модуля. */
function allRows(values: Record<string, number | string>): ResultRow[] {
  return ndmBending.compute(values).groups.flatMap((group) => [...group.rows]);
}

/** Строка по подписи в указанной группе (подписи в группах повторяются). */
function rowIn(
  groupTitle: string,
  label: string,
  values: Record<string, number | string>,
): ResultRow | undefined {
  const group = ndmBending.compute(values).groups.find((item) => item.title === groupTitle);
  return group?.rows.find((item) => item.label === label);
}

/** Значение строки по подписи (первое вхождение). */
function row(label: string, values: Record<string, number | string>): ResultRow | undefined {
  return allRows(values).find((item) => item.label === label);
}

/** Числовое значение строки (первое вхождение). */
function rowNumber(label: string, values: Record<string, number | string>): number {
  return Number(row(label, values)?.value);
}

/** Перевод кН·м → тс·м (как в модуле): книга даёт моменты в кН·м. */
const tm = (knm: number): number => knm / KN_PER_TON;

/** Числовое значение строки в указанной группе. */
function rowNumberIn(groupTitle: string, label: string, values: Record<string, number | string>): number {
  return Number(rowIn(groupTitle, label, values)?.value);
}

/** Пример 2.1 из книги: проверка при M = 100 кН·м = 10,197 тс·м. */
const EX21 = {
  b: 250,
  h: 700,
  a: 50,
  asN: '3',
  asD: '32',
  asTopN: '0',
  asTopD: '12',
  aTop: 30,
  concrete: 'B25',
  rebar: 'A400',
  moment: tm(100),
};

/** Пример 2.2 из книги: предельная несущая способность. */
const EX22 = {
  b: 300,
  h: 700,
  a: 70,
  asN: '6',
  asD: '32',
  asTopN: '3',
  asTopD: '12',
  aTop: 30,
  concrete: 'B20',
  rebar: 'A400',
  moment: 0,
};

describe('диаграммы материалов', () => {
  it('бетон B25: σb1 = 0,6Rb = 8,7 МПа при εb1 = 0,00029', () => {
    const eb1 = (0.6 * 14.5) / 30000;
    expect(concreteStress(eb1, 14.5, 30000)).toBeCloseTo(8.7, 3);
    expect(concreteStress(0.000145, 14.5, 30000)).toBeCloseTo(4.35, 3);
  });

  it('бетон выходит на Rb при εb0 = 0,002 и держит площадку до εb2', () => {
    expect(concreteStress(0.002, 14.5, 30000)).toBeCloseTo(14.5, 2);
    expect(concreteStress(0.0035, 14.5, 30000)).toBeCloseTo(14.5, 2);
  });

  it('растянутый бетон не учитывается', () => {
    expect(concreteStress(-0.0001, 14.5, 30000)).toBe(0);
  });

  it('арматура A400: линейно до Rs = 350 МПа, далее площадка', () => {
    expect(steelStress(0.001, 350, 350, 200000)).toBeCloseTo(200, 2);
    expect(steelStress(0.00175, 350, 350, 200000)).toBeCloseTo(350, 2);
    expect(steelStress(0.005, 350, 350, 200000)).toBe(350);
    expect(steelStress(-0.005, 350, 350, 200000)).toBe(-350);
  });
});

describe('пример 2.2 из книги: несущая способность', () => {
  it('предельный момент ≈ 645 кН·м = 65,77 тс·м (расхождение до 2 % из-за итераций книги)', () => {
    const moment = rowNumber('Предельный момент M_ult (НДМ)', EX22);

    expect(ndmBending.compute(EX22).ok).toBe(true);
    expect(Math.abs(moment - tm(645)) / tm(645)).toBeLessThan(0.02);
  });

  it('предельное состояние ограничено деформацией бетона εb2 = 0,0035', () => {
    const values = EX22;
    expect(rowNumber('Деформация бетона εb', values)).toBeCloseTo(0.0035, 4);
    expect(row('Ограничивающий фактор', values)?.value).toContain('бетон');
  });

  it('момент M = 630 кН·м из условия книги — прочность обеспечена', () => {
    const result = ndmBending.compute({ ...EX22, moment: tm(630) });
    const check = result.groups
      .flatMap((group) => group.rows)
      .find((item) => item.label === 'Прочность при M');

    expect(check?.value).toBe('обеспечена');
  });

  it('момент выше предельного — прочность не обеспечена', () => {
    const result = ndmBending.compute({ ...EX22, moment: tm(700) });
    const check = result.groups
      .flatMap((group) => group.rows)
      .find((item) => item.label === 'Прочность при M');

    expect(check?.value).toBe('не обеспечена');
    expect(result.warnings.join(' ')).toContain('превышает предельный');
  });
});

describe('пример 2.1 из книги: проверка при M = 100 кН·м', () => {
  it('прочность обеспечена', () => {
    const result = ndmBending.compute(EX21);
    const check = result.groups
      .flatMap((group) => group.rows)
      .find((item) => item.label === 'Прочность при M');

    expect(result.ok).toBe(true);
    expect(check?.value).toBe('обеспечена');
  });

  it('напряжение в арматуре ≈ 72,2 МПа (книга: 72,233 МПа)', () => {
    const sigma = rowNumberIn('Проверка при заданном моменте', 'Напряжение в арматуре σs', EX21);
    expect(Math.abs(sigma - 72.233) / 72.233).toBeLessThan(0.02);
  });

  it('кривизна ≈ 8,66·10⁻⁴ 1/м (книга: 8,66·10⁻⁴)', () => {
    const k = rowNumberIn('Проверка при заданном моменте', 'Кривизна 1/r', EX21);
    expect(Math.abs(k - 8.66e-4) / 8.66e-4).toBeLessThan(0.02);
  });

  it('деформация арматуры ≈ 0,00036 (книга: 0,00036)', () => {
    const eps = rowNumberIn('Проверка при заданном моменте', 'Деформация арматуры εs', EX21);
    expect(Math.abs(eps - 0.00036) / 0.00036).toBeLessThan(0.02);
  });

  it('деформация бетона на сжатой грани ≈ 0,00019 (книга: 0,0001916)', () => {
    const eps = rowNumberIn('Проверка при заданном моменте', 'Деформация бетона εb', EX21);
    expect(eps).toBeGreaterThan(0.00015);
    expect(eps).toBeLessThan(0.00023);
  });

  it('предельный момент сечения больше приложенного M = 100 кН·м', () => {
    const cap = ndmCapacity({
      b: 250,
      h: 700,
      a: 50,
      aTop: 0,
      as: 2413,
      asTop: 0,
      rb: 14.5,
      eb: 30000,
      rs: 350,
      es: 200000,
    } satisfies NdmSection);

    expect(cap.moment).toBeGreaterThan(100);
  });
});

describe('сверка с ранее выполненным расчётом балки Б-1', () => {
  const B1 = {
    b: 300,
    h: 500,
    a: 50,
    asN: '3',
    asD: '20',
    asTopN: '0',
    asTopD: '12',
    aTop: 30,
    concrete: 'B25',
    rebar: 'A500',
    moment: 0,
  };

  it('НДМ даёт ≈ 164,3 кН·м = 16,75 тс·м (допуск 1 %)', () => {
    const moment = rowNumber('Предельный момент M_ult (НДМ)', B1);
    expect(Math.abs(moment - tm(164.3)) / tm(164.3)).toBeLessThan(0.01);
  });

  it('расходится с классическим расчётом по п. 8.1.2 не более чем на 1 %', () => {
    const ndmTm = rowNumber('Предельный момент M_ult (НДМ)', B1);
    const ndmKn = ndmTm * KN_PER_TON;
    // классика: x = Rs·As/(Rb·b), Mu = Rb·b·x·(h0 − x/2)
    const as = 942.4778;
    const h0 = 450;
    const x = (435 * as) / (14.5 * 300);
    const classic = (14.5 * 300 * x * (h0 - x / 2)) / 1e6;

    expect(Math.abs(ndmKn - classic) / classic).toBeLessThan(0.01);
  });
});

describe('влияние параметров', () => {
  const base = { ...EX22 };

  it('сжатая арматура повышает несущую способность', () => {
    const without = rowNumber('Предельный момент M_ult (НДМ)', { ...base, asTopN: '0' });
    const withTop = rowNumber('Предельный момент M_ult (НДМ)', base);

    expect(withTop).toBeGreaterThan(without);
  });

  it('более прочный бетон повышает несущую способность', () => {
    const b20 = rowNumber('Предельный момент M_ult (НДМ)', base);
    const b40 = rowNumber('Предельный момент M_ult (НДМ)', { ...base, concrete: 'B40' });

    expect(b40).toBeGreaterThan(b20);
  });

  it('больше растянутой арматуры — больше момент', () => {
    const less = rowNumber('Предельный момент M_ult (НДМ)', { ...base, asN: '4', asD: '25' });
    const more = rowNumber('Предельный момент M_ult (НДМ)', { ...base, asN: '10', asD: '28' });

    expect(more).toBeGreaterThan(less);
  });

  it('большее a (меньше h0) снижает несущую способность', () => {
    const a70 = rowNumber('Предельный момент M_ult (НДМ)', base);
    const a120 = rowNumber('Предельный момент M_ult (НДМ)', { ...base, a: 120 });

    expect(a120).toBeLessThan(a70);
  });

  it('при очень малом армировании предел определяет арматура, а не бетон', () => {
    const weak = { ...base, asN: '1', asD: '16' };
    const result = ndmBending.compute(weak);

    expect(row('Ограничивающий фактор', weak)?.value).toContain('арматура');
    expect(result.warnings.join(' ')).toContain('0,025');
  });
});

describe('проверка ввода', () => {
  it('отказывает, если a ≥ h', () => {
    const result = ndmBending.compute({ ...EX22, a: 700 });
    expect(result.ok).toBe(false);
    expect(result.warnings[0]).toContain('меньше h');
  });

  it('отказывает при нулевом количестве растянутых стержней', () => {
    const result = ndmBending.compute({ ...EX22, asN: '0' });
    expect(result.ok).toBe(false);
    expect(result.warnings[0]).toContain('от 1 до 10');
  });

  it('отказывает, если сжатая и растянутая арматура пересекаются', () => {
    const result = ndmBending.compute({ ...EX22, aTop: 660 });
    expect(result.ok).toBe(false);
    expect(result.warnings[0]).toContain('не пересекаться');
  });

  it('отказывает при отрицательном моменте и неизвестном классе', () => {
    expect(ndmBending.compute({ ...EX22, moment: -5 }).ok).toBe(false);
    expect(ndmBending.compute({ ...EX22, concrete: 'B99' }).ok).toBe(false);
  });

  it('поясняет модель и источники в примечаниях', () => {
    const notes = ndmBending.compute(EX22).notes.join(' ');

    expect(notes).toContain('8.1.20');
    expect(notes).toContain('Трекин');
    expect(notes).toContain('растянутой зоны в расчёте прочности не учитывается');
  });
});

describe('выбор диаграммы бетона', () => {
  it('двухлинейная: Eb,red = Rb/0,0015, затем площадка Rb до εb2', () => {
    expect(concreteStress(0.0015, 14.5, 30000, 'two')).toBeCloseTo(14.5, 6);
    expect(concreteStress(0.00075, 14.5, 30000, 'two')).toBeCloseTo(7.25, 6);
    expect(concreteStress(0.0035, 14.5, 30000, 'two')).toBeCloseTo(14.5, 6);
    expect(concreteStress(-0.001, 14.5, 30000, 'two')).toBe(0);
  });

  it('двухлинейная мягче трёхлинейной на начальном участке (B25)', () => {
    // трёхлинейная при ε = 0,001: 8,7 + (14,5 − 8,7)·(0,001 − 0,00029)/(0,002 − 0,00029) = 11,11 МПа
    expect(concreteStress(0.001, 14.5, 30000, 'three')).toBeCloseTo(11.11, 2);
    // двухлинейная: Eb,red·0,001 = (14,5/0,0015)·0,001 = 9,67 МПа
    expect(concreteStress(0.001, 14.5, 30000, 'two')).toBeCloseTo(9.67, 2);
    expect(concreteStress(0.001, 14.5, 30000, 'two')).toBeLessThan(
      concreteStress(0.001, 14.5, 30000, 'three'),
    );
  });

  it('модуль предлагает оба варианта диаграммы', () => {
    const diagram = ndmBending.params.find((param) => param.id === 'diagram');

    expect(diagram?.kind).toBe('select');
    expect(diagram?.default).toBe('three');
    expect(diagram?.options?.map((option) => option.value)).toEqual(['three', 'two']);
  });

  it('по умолчанию считает по трёхлинейной и пишет её в результате', () => {
    expect(row('Диаграмма бетона', EX22)?.value).toBe('трёхлинейная');
  });

  it('пример 2.2 на двухлинейной диаграмме ≈ 619 кН·м (−2,6 % к трёхлинейной)', () => {
    const three = rowNumber('Предельный момент M_ult (НДМ)', EX22);
    const two = rowNumber('Предельный момент M_ult (НДМ)', { ...EX22, diagram: 'two' });

    expect(row('Диаграмма бетона', { ...EX22, diagram: 'two' })?.value).toBe('двухлинейная');
    expect(Math.abs(two - tm(619.4)) / tm(619.4)).toBeLessThan(0.02);
    expect(two).toBeLessThan(three);
  });

  it('пример 2.1 на двухлинейной: σs ≈ 77,6 МПа, кривизна ≈ 1,28·10⁻³ 1/м', () => {
    const values = { ...EX21, diagram: 'two' };
    const sigma = rowNumberIn('Проверка при заданном моменте', 'Напряжение в арматуре σs', values);
    const curvature = rowNumberIn('Проверка при заданном моменте', 'Кривизна 1/r', values);

    expect(Math.abs(sigma - 77.6) / 77.6).toBeLessThan(0.03);
    expect(curvature).toBeGreaterThan(8.66e-4);
    expect(curvature).toBeLessThan(1.6e-3);
  });

  it('отказывает при неизвестном виде диаграммы', () => {
    const result = ndmBending.compute({ ...EX22, diagram: 'bilinear' });

    expect(result.ok).toBe(false);
    expect(result.warnings[0]).toContain('диаграммы');
  });
});

describe('армирование задаётся количеством и диаметром стержней', () => {
  it('в списках: 1–10 стержней растянутых, 0–10 сжатых, диаметры по сортаменту', () => {
    const asN = ndmBending.params.find((param) => param.id === 'asN');
    const asTopN = ndmBending.params.find((param) => param.id === 'asTopN');
    const asD = ndmBending.params.find((param) => param.id === 'asD');

    expect(asN?.options?.map((option) => option.value)).toEqual(
      ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'],
    );
    expect(asTopN?.options?.map((option) => option.value)).toEqual(
      ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10'],
    );
    expect(asD?.options).toHaveLength(14);
    expect(asD?.default).toBe('20');
  });

  it('площади считаются по сортаменту ГОСТ 34028-2016, а не вводятся вручную', () => {
    // 3Ø20: 3 · 3,142 см² = 9,426 см² = 942,6 мм²
    expect(barsArea(20, 3)).toBeCloseTo(942.6, 1);
    // 6Ø32: 6 · 8,043 = 48,258 см² = 4825,8 мм² — совпадает с 4826 мм² из книги
    expect(barsArea(32, 6)).toBeCloseTo(4825.8, 1);
    // 3Ø12: 3 · 1,131 = 3,393 см² = 339,3 мм² — совпадает с 339 мм² из книги
    expect(barsArea(12, 3)).toBeCloseTo(339.3, 1);
  });

  it('в результате выводятся обозначение и площадь принятого армирования', () => {
    const result = ndmBending.compute(EX22);
    const rows = result.groups.flatMap((group) => group.rows);
    const bottom = rows.find((row) => row.label === 'Растянутая арматура');
    const bottomArea = rows.find((row) => row.label === 'Площадь As');
    const top = rows.find((row) => row.label === 'Сжатая арматура');
    const topArea = rows.find((row) => row.label === 'Площадь A’s');

    expect(bottom?.value).toBe('6Ø32');
    expect(Number(bottomArea?.value)).toBeCloseTo(48.26, 2);
    expect(bottomArea?.unit).toBe('см²');
    expect(top?.value).toBe('3Ø12');
    expect(Number(topArea?.value)).toBeCloseTo(3.39, 2);
    expect(topArea?.unit).toBe('см²');
  });

  it('без сжатой арматуры выводится «нет» и нулевая площадь', () => {
    const result = ndmBending.compute(EX21);
    const rows = result.groups.flatMap((group) => group.rows);

    expect(rows.find((row) => row.label === 'Сжатая арматура')?.value).toBe('нет');
    expect(Number(rows.find((row) => row.label === 'Площадь A’s')?.value)).toBe(0);
  });

  it('диаметр вне сортамента отвергается', () => {
    const result = ndmBending.compute({ ...EX22, asD: '7' });

    expect(result.ok).toBe(false);
    expect(result.warnings[0]).toContain('Диаметр');
  });

  it('поясняет в примечаниях, что площадь взята по ГОСТ 34028-2016', () => {
    expect(ndmBending.compute(EX22).notes.join(' ')).toContain('ГОСТ 34028-2016');
  });
});

describe('производные поля площадей', () => {
  it('стоят сразу после диаметров и помечены derived', () => {
    const ids = ndmBending.params.map((param) => param.id);

    expect(ids.indexOf('asArea')).toBe(ids.indexOf('asD') + 1);
    expect(ids.indexOf('asTopArea')).toBe(ids.indexOf('asTopD') + 1);
    expect(ndmBending.params.find((param) => param.id === 'asArea')?.derived).toBe(true);
    expect(ndmBending.params.find((param) => param.id === 'asTopArea')?.derived).toBe(true);
  });

  it('normalize считает площади: 6Ø32 + 3Ø12 → 48,258 и 3,393 см²', () => {
    const next = ndmBending.normalize?.(EX22);

    expect(Number(next?.asArea)).toBeCloseTo(48.258, 3);
    expect(Number(next?.asTopArea)).toBeCloseTo(3.393, 3);
  });

  it('normalize считает 3Ø32 без сжатой арматуры: 24,129 и 0', () => {
    const next = ndmBending.normalize?.(EX21);

    expect(Number(next?.asArea)).toBeCloseTo(24.129, 3);
    expect(Number(next?.asTopArea)).toBe(0);
  });

  it('при нулевом количестве растянутых стержней площадь 0', () => {
    const next = ndmBending.normalize?.({ ...EX22, asN: '0' });
    expect(Number(next?.asArea)).toBe(0);
  });

  it('normalize не меняет исходный объект', () => {
    const values = { ...EX22, asArea: 1, asTopArea: 1 };
    ndmBending.normalize?.(values);

    expect(values.asArea).toBe(1);
  });
});

describe('единицы моментов — тс·м', () => {
  it('параметр момента и результат выводятся в тс·м', () => {
    const param = ndmBending.params.find((item) => item.id === 'moment');
    expect(param?.unit).toBe('тс·м');

    const result = ndmBending.compute(EX22);
    const row = result.groups.flatMap((group) => group.rows).find((item) => item.label === 'Предельный момент M_ult (НДМ)');
    expect(row?.unit).toBe('тс·м');
  });

  it('1 тс = 9,80665 кН: момент 10 тс·м больше предела 65 тс·м? — нет, меньше', () => {
    const result = ndmBending.compute({ ...EX22, moment: 10 });
    const check = result.groups.flatMap((group) => group.rows).find((item) => item.label === 'Прочность при M');
    expect(check?.value).toBe('обеспечена');
  });
});

describe('поясняющая схема', () => {
  it('результат содержит схему сечения с эпюрами вверху (placement top)', () => {
    const result = ndmBending.compute(EX22);
    const figure = result.figures?.[0];

    expect(result.figures).toHaveLength(1);
    expect(figure?.placement).toBe('top');
    expect(figure?.title).toContain('Схема сечения');
    const svg = figure?.svg ?? '';
    expect(svg).toContain('<svg');
    expect(svg).toContain('эпюра ε');
    expect(svg).toContain('эпюра σ');
    expect(svg).toContain('As = 6Ø32');
    expect(svg).toContain("A's = 3Ø12");
    expect((svg.match(/data-bar="bottom"/g) ?? [])).toHaveLength(6);
    expect((svg.match(/data-bar="top"/g) ?? [])).toHaveLength(3);
    expect(svg).toContain('M_ult = 64,');
    expect(svg).toContain('Rb = 11,5 МПа');
    expect(svg).toContain('трёхлинейная');
  });

  it('без сжатой арматуры подпись A\'s не выводится, на двухлинейной — двухлинейная', () => {
    const svg = ndmBending.compute({ ...EX21, diagram: 'two' }).figures?.[0]?.svg ?? '';

    expect(svg).toContain('As = 3Ø32');
    expect(svg).not.toContain("A's =");
    expect((svg.match(/data-bar="bottom"/g) ?? [])).toHaveLength(3);
    expect((svg.match(/data-bar="top"/g) ?? [])).toHaveLength(0);
    expect(svg).toContain('двухлинейная');
  });
});
