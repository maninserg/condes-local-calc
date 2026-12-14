import { describe, expect, it } from 'vitest';
import { findSection, SECTIONS } from '../../src/core/sections';

describe('SECTIONS', () => {
  it('содержит четыре раздела оглавления', () => {
    expect(SECTIONS).toHaveLength(4);
  });

  it('не имеет повторяющихся идентификаторов', () => {
    const ids = SECTIONS.map((section) => section.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('идёт в порядке возрастания order', () => {
    const orders = SECTIONS.map((section) => section.order);
    expect(orders).toEqual([...orders].sort((a, b) => a - b));
  });

  it('у каждого раздела есть название и описание', () => {
    for (const section of SECTIONS) {
      expect(section.title.length).toBeGreaterThan(3);
      expect(section.description.length).toBeGreaterThan(10);
    }
  });

  it('содержит ожидаемые разделы предметной области', () => {
    const ids = SECTIONS.map((section) => section.id);
    expect(ids).toEqual(expect.arrayContaining(['rc', 'steel', 'foundation', 'loads']));
  });
});

describe('findSection', () => {
  it('находит раздел по идентификатору', () => {
    expect(findSection('rc')?.title).toContain('Железобетон');
    expect(findSection('loads')?.title).toContain('Нагрузки');
  });

  it('возвращает undefined для неизвестного идентификатора', () => {
    expect(findSection('unknown')).toBeUndefined();
  });
});
