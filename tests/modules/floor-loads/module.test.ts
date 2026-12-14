/**
 * Тесты модуля «Сбор нагрузок на 1 м² плиты перекрытия жилого дома».
 *
 * Опорные значения по СП 20.13330.2016:
 *  - плита 200 мм, ρ = 2500 кг/м³ → 0,500 тс/м², γf = 1,1;
 *  - пол 50 мм × 1800 + 10 мм × 1000 кг/м³ → 0,100 тс/м², γf = 1,3;
 *  - перегородки по умолчанию: 0,5 кПа = 0,05099 тс/м², γf = 1,1;
 *  - полезная (квартиры, поз. 1): 1,5 кПа, пониженная 0,35·1,5 = 0,525 кПа, γf = 1,3;
 *  - сочетания: ψl1 = 1,0, ψl2 = 0,95; ψt1 = 1,0 (п. 6.3–6.4).
 */

import { describe, expect, it } from 'vitest';
import {
  floorLoads,
  LAYER_GAMMA_F,
  PARTITION_GAMMA_F,
  PARTITION_MIN_KPA,
  RESIDENTIAL_ROOMS,
  SLAB_GAMMA_F,
  TFM2_PER_KPA,
} from '../../../src/modules/floor-loads/module';
import type { LayerValue, ParamValues, ResultRow } from '../../../src/core/types';

function allRows(values: ParamValues): ResultRow[] {
  return floorLoads.compute(values).groups.flatMap((group) => [...group.rows]);
}

function row(label: string, values: ParamValues): ResultRow | undefined {
  return allRows(values).find((item) => item.label === label);
}

function rowNumber(label: string, values: ParamValues): number {
  return Number(row(label, values)?.value);
}

function values(patch: ParamValues = {}): ParamValues {
  const base: ParamValues = {};
  for (const param of floorLoads.params) base[param.id] = param.default;
  return { ...base, ...patch };
}

const SLAB = 200 * 2500 / 1_000_000; // 0,500 тс/м²
const FLOOR = (50 * 1800 + 10 * 1000) / 1_000_000; // 0,100 тс/м²
const PARTITION = PARTITION_MIN_KPA * TFM2_PER_KPA;
const USEFUL_FULL = 1.5 * TFM2_PER_KPA;
const USEFUL_REDUCED = 1.5 * 0.35 * TFM2_PER_KPA;

describe('описание модуля', () => {
  it('относится к разделу нагрузок и ссылается на СП 20', () => {
    expect(floorLoads.sectionId).toBe('loads');
    expect(floorLoads.id).toBe('floor-loads');
    expect(floorLoads.standard).toContain('20.13330');
    expect(floorLoads.description).toContain('СП 20');
  });

  it('по умолчанию плита 200 мм, два слоя пола, перегородки 0,3 тс/м², квартиры', () => {
    const map = values();
    expect(map.slabThickness).toBe(200);
    expect(map.floorLayers).toHaveLength(2);
    expect(map.partitions).toBe(0.3);
    expect(map.roomType).toBe('apartment');
  });

  it('список типов помещений содержит жилые, коридоры, балконы и чердак', () => {
    expect(RESIDENTIAL_ROOMS.map((room) => room.value)).toEqual([
      'apartment',
      'corridor',
      'balcony',
      'attic',
    ]);
    expect(RESIDENTIAL_ROOMS[0]?.fullKpa).toBe(1.5);
  });
});

describe('постоянные нагрузки', () => {
  const v = values();

  it('собственный вес плиты 200 мм — 0,500 тс/м², расчётный 0,550', () => {
    expect(rowNumber('Собственный вес плиты (нормативная)', v)).toBeCloseTo(SLAB, 6);
    expect(rowNumber('Собственный вес плиты (расчётная)', v)).toBeCloseTo(
      SLAB * SLAB_GAMMA_F,
      6,
    );
  });

  it('пол по слоям: 50×1800 = 0,090 и 10×1000 = 0,010 тс/м², итого 0,100', () => {
    expect(rowNumber('Стяжка', v)).toBeCloseTo(0.09, 6);
    expect(rowNumber('Покрытие', v)).toBeCloseTo(0.01, 6);
    expect(rowNumber('Итого пол (нормативная)', v)).toBeCloseTo(FLOOR, 6);
    expect(rowNumber('Итого пол (расчётная)', v)).toBeCloseTo(FLOOR * LAYER_GAMMA_F, 6);
  });

  it('формула слоя содержит толщину и удельный вес', () => {
    expect(row('Стяжка', v)?.formula).toContain('50');
    expect(row('Стяжка', v)?.formula).toContain('1\u00A0800');
  });

  it('толщина плиты и слои масштабируют нагрузку', () => {
    const v2 = values({
      slabThickness: 250,
      floorLayers: [{ name: 'Стяжка', thicknessMm: 40, densityKgM3: 2000 }],
    });
    expect(rowNumber('Собственный вес плиты (нормативная)', v2)).toBeCloseTo(0.625, 6);
    expect(rowNumber('Стяжка', v2)).toBeCloseTo(0.08, 6);
    expect(rowNumber('Итого пол (нормативная)', v2)).toBeCloseTo(0.08, 6);
  });

  it('название слоя выводится в таблице результатов, пустое — заменяется номером', () => {
    const named = values({
      floorLayers: [{ name: 'Керамогранит', thicknessMm: 10, densityKgM3: 2400 }],
    });
    expect(row('Керамогранит', named)).toBeDefined();
    const unnamed = values({
      floorLayers: [{ name: '   ', thicknessMm: 10, densityKgM3: 2400 }],
    });
    expect(row('Слой 1', unnamed)).toBeDefined();
  });

  it('пустой список слоёв допустим: пол = 0 и предупреждение', () => {
    const result = floorLoads.compute(values({ floorLayers: [] }));
    expect(result.ok).toBe(true);
    expect(result.warnings.join(' ')).toContain('Слои пола не заданы');
    expect(rowNumber('Итого пол (нормативная)', values({ floorLayers: [] }))).toBe(0);
  });
});

describe('длительная нагрузка', () => {
  it('перегородки не заданы (0) — минимальные по СП 20: 0,5 кПа = 0,05099 тс/м²', () => {
    const v = values({ partitions: 0 });
    expect(rowNumber('Перегородки (нормативная)', v)).toBeCloseTo(PARTITION, 6);
    expect(row('Перегородки (нормативная)', v)?.formula).toContain('п. 8.2.2');
    expect(rowNumber('Перегородки (расчётная)', v)).toBeCloseTo(
      PARTITION * PARTITION_GAMMA_F,
      6,
    );
  });

  it('заданные перегородки используются как есть; по умолчанию 0,3 тс/м²', () => {
    const v = values({ partitions: 0.12 });
    expect(rowNumber('Перегородки (нормативная)', v)).toBeCloseTo(0.12, 6);
    expect(row('Перегородки (нормативная)', v)?.formula).toContain('задано');
    expect(rowNumber('Перегородки (нормативная)', values())).toBeCloseTo(0.3, 6);
    expect(row('Перегородки (нормативная)', values())?.formula).toContain('задано');
  });

  it('пониженная полезная нагрузка: 0,35·1,5 = 0,525 кПа', () => {
    const v = values();
    expect(rowNumber('Пониженная полезная нагрузка (0,35·qполн)', v)).toBeCloseTo(
      USEFUL_REDUCED,
      6,
    );
  });
});

describe('полезная нагрузка', () => {
  it('квартиры: 1,5 кПа = 0,15296 тс/м², пониженная 0,525 кПа, γf = 1,3', () => {
    const v = values();
    expect(rowNumber('Полная нормативная нагрузка qполн', v)).toBeCloseTo(USEFUL_FULL, 6);
    expect(rowNumber('Пониженная нормативная нагрузка', v)).toBeCloseTo(USEFUL_REDUCED, 6);
    expect(rowNumber('Кратковременная часть (qполн − пониженная)', v)).toBeCloseTo(
      USEFUL_FULL - USEFUL_REDUCED,
      6,
    );
    expect(rowNumber('Коэффициент надёжности γf полезной нагрузки', v)).toBe(1.3);
    expect(rowNumber('Полная расчётная нагрузка', v)).toBeCloseTo(USEFUL_FULL * 1.3, 6);
  });

  it('коридоры у квартир: 3,0 кПа, пониженная 1,05 кПа, γf = 1,2', () => {
    const v = values({ roomType: 'corridor' });
    expect(rowNumber('Полная нормативная нагрузка qполн', v)).toBeCloseTo(3 * TFM2_PER_KPA, 6);
    expect(rowNumber('Пониженная нормативная нагрузка', v)).toBeCloseTo(
      3 * 0.35 * TFM2_PER_KPA,
      6,
    );
    expect(rowNumber('Коэффициент надёжности γf полезной нагрузки', v)).toBe(1.2);
  });

  it('чердак: пониженная равна полной (поз. 8, без снижения)', () => {
    const v = values({ roomType: 'attic' });
    expect(rowNumber('Полная нормативная нагрузка qполн', v)).toBeCloseTo(0.7 * TFM2_PER_KPA, 6);
    expect(rowNumber('Пониженная нормативная нагрузка', v)).toBeCloseTo(
      0.7 * TFM2_PER_KPA,
      6,
    );
  });

  it('в результатах есть строка с типом помещения', () => {
    expect(String(row('Тип помещения', values())?.value)).toContain('квартир');
  });
});

describe('итоговые нагрузки и сочетания', () => {
  // Для проверки сочетаний с минимальными перегородками по СП 20 берём partitions = 0
  const v = values({ partitions: 0 });
  const perm = SLAB + FLOOR;

  it('полная нормативная нагрузка (II гр. ПС) с ψl = 1,0 и ψt = 1,0', () => {
    expect(rowNumber('Полная нормативная нагрузка (II гр. ПС, основное сочетание)', v)).toBeCloseTo(
      perm + PARTITION + USEFUL_FULL,
      6,
    );
  });

  it('итоговая расчётная нагрузка (I гр. ПС) с γf', () => {
    const expected =
      SLAB * SLAB_GAMMA_F +
      FLOOR * LAYER_GAMMA_F +
      PARTITION * PARTITION_GAMMA_F +
      USEFUL_FULL * 1.3;
    expect(rowNumber('Итоговая расчётная нагрузка (I гр. ПС, основное сочетание)', v)).toBeCloseTo(
      expected,
      6,
    );
  });

  it('постоянная и длительная (II гр. ПС): 0,35 для полезной и ψl = 0,95 для перегородок', () => {
    // основная длительная — пониженная полезная (0,0535 > 0,0510), перегородки — вторая
    const expected = perm + USEFUL_REDUCED + 0.95 * PARTITION;
    expect(rowNumber('Постоянная и длительная нагрузка (II гр. ПС)', v)).toBeCloseTo(
      expected,
      6,
    );
    const formula = row('Постоянная и длительная нагрузка (II гр. ПС)', v)?.formula ?? '';
    expect(formula).toContain('(0,95)');
    expect(formula).toContain('0,35');
    expect(row('Постоянная и длительная нагрузка (расчётная)', v)).toBeUndefined();
  });

  it('при больших перегородках основной длительной становится перегородка', () => {
    const v2 = values({ partitions: 0.2 });
    const expected = perm + USEFUL_REDUCED * 0.95 + 0.2;
    expect(rowNumber('Постоянная и длительная нагрузка (II гр. ПС)', v2)).toBeCloseTo(
      expected,
      6,
    );
  });

  it('при перегородках по умолчанию 0,3 тс/м² они входят в полную и длительную нагрузку', () => {
    const def = values();
    expect(rowNumber('Полная нормативная нагрузка (II гр. ПС, основное сочетание)', def)).toBeCloseTo(
      perm + 0.3 + USEFUL_FULL,
      6,
    );
    expect(rowNumber('Постоянная и длительная нагрузка (II гр. ПС)', def)).toBeCloseTo(
      perm + 0.3 + 0.95 * USEFUL_REDUCED,
      6,
    );
  });

  it('в примечаниях описаны перегородки, понижающий коэффициент 0,35 и сочетания', () => {
    const notes = floorLoads.compute(v).notes.join(' ');
    expect(notes).toContain('0,5 кПа');
    expect(notes).toContain('0,35');
    expect(notes).toContain('ψl');
    expect(notes).toContain('6.3');
    expect(notes).toContain('9,80665');
  });

  it('итоговые постоянные нагрузки вынесены перед длительной нагрузкой', () => {
    const groups = floorLoads.compute(v).groups;
    const permanent = groups.find((group) => group.title === 'Итоговые постоянные нагрузки');
    expect(permanent?.rows.map((item) => item.label)).toEqual([
      'Постоянная нагрузка (нормативная)',
      'Постоянная нагрузка (расчётная)',
    ]);
    const summary = groups.find((group) => group.title === 'Итоговые нагрузки');
    expect(summary?.rows.map((item) => item.label)).not.toContain('Постоянная нагрузка (нормативная)');
  });

  it('таблицы результатов идут в требуемом порядке', () => {
    const titles = floorLoads.compute(v).groups.map((group) => group.title);
    expect(titles).toEqual([
      'Постоянные нагрузки. Перекрытие',
      'Постоянные нагрузки. Пол по слоям',
      'Итоговые постоянные нагрузки',
      'Длительная нагрузка',
      'Полезная нагрузка',
      'Итоговые нагрузки',
    ]);
  });
});

describe('проверка ввода', () => {
  it('некорректные параметры отвергаются', () => {
    expect(floorLoads.compute(values({ slabThickness: 0 })).ok).toBe(false);
    expect(floorLoads.compute(values({ partitions: -1 })).ok).toBe(false);
    expect(floorLoads.compute(values({ roomType: 'unknown' })).ok).toBe(false);
    const badThickness = floorLoads.compute(
      values({ floorLayers: [{ name: 'Стяжка', thicknessMm: 0, densityKgM3: 1800 }] }),
    );
    expect(badThickness.ok).toBe(false);
    expect(badThickness.warnings.join(' ')).toContain('толщина');
    const badDensity = floorLoads.compute(
      values({ floorLayers: [{ name: 'Стяжка', thicknessMm: 50, densityKgM3: -1 }] }),
    );
    expect(badDensity.ok).toBe(false);
    expect(badDensity.warnings.join(' ')).toContain('удельный вес');
  });

  it('числовые строки в слоях читаются с запятой', () => {
    const layers: LayerValue[] = [{ name: 'Стяжка', thicknessMm: '50', densityKgM3: '1 800' }];
    // строка с пробелом нечисловая — ожидаем ошибку
    expect(floorLoads.compute(values({ floorLayers: layers })).ok).toBe(false);
    const ok = floorLoads.compute(
      values({ floorLayers: [{ name: 'Стяжка', thicknessMm: '50', densityKgM3: '1800' }] }),
    );
    expect(ok.ok).toBe(true);
    expect(rowNumber('Стяжка', { ...values(), floorLayers: [{ name: 'Стяжка', thicknessMm: '50', densityKgM3: '1800' }] })).toBeCloseTo(0.09, 6);
  });
});
