import { describe, expect, it } from 'vitest';
import { buildSummaryMarkdown } from '../../src/core/summary';
import { SECTIONS } from '../../src/core/sections';
import { sampleModule } from '../fixtures/sample-module';

describe('buildSummaryMarkdown', () => {
  it('выводит заголовок и счётчики', () => {
    const markdown = buildSummaryMarkdown(SECTIONS, []);
    expect(markdown).toContain('# Сводная документация');
    expect(markdown).toContain('Разделов: **5**, расчётов: **0**');
  });

  it('перечисляет все разделы', () => {
    const markdown = buildSummaryMarkdown(SECTIONS, []);
    for (const section of SECTIONS) {
      expect(markdown).toContain(`## ${section.title}`);
      expect(markdown).toContain(section.description);
    }
  });

  it('помечает разделы без расчётов', () => {
    const markdown = buildSummaryMarkdown(SECTIONS, []);
    expect(markdown).toContain('_Расчётов в разделе пока нет._');
    expect(markdown).toContain('Модулей расчётов пока нет');
  });

  it('описывает модуль: таблица, параметры, допуск, адрес', () => {
    const markdown = buildSummaryMarkdown(SECTIONS, [sampleModule]);
    expect(markdown).toContain('### Тестовый расчёт');
    expect(markdown).toContain('| Тестовый расчёт | `sample` | ГОСТ 00000-2026 | 2 % | 3 |');
    expect(markdown).toContain('`#/calc/sample`');
    expect(markdown).toContain('| Длина a | `a` | number | 2 | мм |');
  });

  it('добавляет модуль в свой раздел, а не в первый попавшийся', () => {
    const markdown = buildSummaryMarkdown(SECTIONS, [{ ...sampleModule, sectionId: 'steel' }]);
    const steelSection = markdown.indexOf('## Стальные конструкции');
    const moduleHeading = markdown.indexOf('### Тестовый расчёт');
    const foundationSection = markdown.indexOf('## Основания и фундаменты');
    expect(steelSection).toBeGreaterThan(-1);
    expect(moduleHeading).toBeGreaterThan(steelSection);
    expect(moduleHeading).toBeLessThan(foundationSection);
  });

  it('экранирует вертикальную черту в названиях', () => {
    const markdown = buildSummaryMarkdown(SECTIONS, [{ ...sampleModule, title: 'Нагрузка | ветер' }]);
    expect(markdown).toContain('Нагрузка \\| ветер');
  });
});
