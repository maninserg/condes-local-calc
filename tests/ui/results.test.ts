import { describe, expect, it } from 'vitest';
import { renderCard, renderGroupTable, renderResults } from '../../src/ui/results';
import type { CalcResult } from '../../src/core/types';

const result: CalcResult = {
  ok: true,
  warnings: ['Проверить защитный слой'],
  notes: ['СП 63.13330.2018, п. 8.1.2'],
  groups: [
    {
      title: 'Прочность',
      rows: [
        { label: 'Предельный момент', value: 165.2, unit: 'кН·м', formula: 'Mu = Rb·b·x·(h0 − x/2)', emphasis: true },
        { label: 'Высота сжатой зоны', value: 94.2, unit: 'мм', formula: 'x = Rs·As/(Rb·b)' },
      ],
    },
    {
      title: 'Только ключевое',
      rows: [{ label: 'Процент армирования', value: 0.7, unit: '%', emphasis: true }],
    },
  ],
};

describe('renderResults', () => {
  it('показывает предупреждения', () => {
    const box = renderResults(result);
    expect(box.querySelector('.notice')?.textContent).toBe('Проверить защитный слой');
  });

  it('выводит ключевые величины карточками', () => {
    const box = renderResults(result);
    const cards = box.querySelectorAll('.card');

    expect(cards).toHaveLength(2);
    expect(cards[0]?.classList.contains('card--key')).toBe(true);
    expect(cards[0]?.textContent).toContain('165,2');
    expect(cards[0]?.textContent).toContain('кН·м');
  });

  it('выносит формулу в подпись карточки', () => {
    const box = renderResults(result);
    expect(box.querySelector('.card__formula')?.textContent).toContain('Rb·b·x');
  });

  it('строит таблицы из обычных строк', () => {
    const box = renderResults(result);
    expect(box.querySelectorAll('table.rows')).toHaveLength(1);
    expect(box.textContent).toContain('Высота сжатой зоны');
    expect(box.textContent).toContain('94,2');
  });

  it('выводит пояснения списком', () => {
    const box = renderResults(result);
    expect(box.querySelectorAll('.notes li')).toHaveLength(1);
    expect(box.querySelector('.notes')?.textContent).toContain('п. 8.1.2');
  });

  it('не падает на пустом результате', () => {
    const box = renderResults({ ok: true, groups: [], warnings: [], notes: [] });
    expect(box.textContent).toBe('');
  });
});

describe('renderGroupTable', () => {
  it('возвращает null, если все строки — карточки', () => {
    expect(renderGroupTable({ title: 'Пусто', rows: [{ label: 'X', value: 1, emphasis: true }] })).toBeNull();
  });

  it('ставит прочерк без формулы', () => {
    const table = renderGroupTable({ title: 'Группа', rows: [{ label: 'Y', value: 2 }] });
    expect(table?.querySelector('.formula')?.textContent).toBe('—');
  });

  it('выводит значение с единицей через неразрывный пробел', () => {
    const table = renderGroupTable({
      title: 'Группа',
      rows: [{ label: 'Z', value: 1.5, unit: 'мм' }],
    });
    expect(table?.querySelector('.value')?.textContent).toBe('1,50\u00A0мм');
  });
});

describe('renderCard', () => {
  it('округляет число по digits строки', () => {
    const card = renderCard({ label: 'M', value: 123.456, unit: 'кН·м', digits: 2 });
    expect(card.querySelector('.card__value')?.textContent).toContain('123,46');
  });

  it('не помечает карточку ключевой по умолчанию', () => {
    const card = renderCard({ label: 'M', value: 1 });
    expect(card.classList.contains('card--key')).toBe(false);
  });
});

describe('рисунки результата (figures)', () => {
  it('renderResults выводит фигуру с заголовком и SVG', () => {
    const box = renderResults({
      ok: true,
      groups: [],
      warnings: [],
      notes: [],
      figures: [
        { title: 'Эпюры M и Q', svg: '<svg viewBox="0 0 10 10"><line x1="0" y1="0" x2="5" y2="5"/></svg>' },
      ],
    });

    expect(box.querySelector('figure.figure')).not.toBeNull();
    expect(box.querySelector('.figure__title')?.textContent).toBe('Эпюры M и Q');
    expect(box.querySelector('.figure__body svg')).not.toBeNull();
  });

  it('рисунки идут перед карточками и таблицами групп', () => {
    const box = renderResults({
      ok: true,
      groups: [
        { title: 'Результат', rows: [{ label: 'M', value: 15, unit: 'кН·м', emphasis: true }] },
        { title: 'Опорные реакции', rows: [{ label: 'RA', value: 5, unit: 'кН' }] },
      ],
      warnings: [],
      notes: [],
      figures: [{ title: 'Эпюры', svg: '<svg viewBox="0 0 10 10"></svg>' }],
    });

    const html = box.innerHTML;
    const cardPos = html.indexOf('class="cards"');
    const figurePos = html.indexOf('class="figure"');
    const tablePos = html.indexOf('<table');

    expect(cardPos).toBeGreaterThanOrEqual(0);
    expect(figurePos).toBeGreaterThanOrEqual(0);
    expect(figurePos).toBeLessThan(cardPos);
    expect(tablePos).toBeGreaterThan(figurePos);
  });

  it('рисунок с placement: after выводится после таблиц групп', () => {
    const box = renderResults({
      ok: true,
      groups: [{ title: 'Суммы', rows: [{ label: 'Σl', value: 1.5, unit: 'м' }] }],
      warnings: [],
      notes: [],
      figures: [{ title: 'Пояснение', svg: '<svg viewBox="0 0 10 10"></svg>', placement: 'after' }],
    });

    const html = box.innerHTML;
    expect(html.indexOf('class="figure"')).toBeGreaterThan(html.indexOf('<table'));
  });

  it('рисунок с placement: top выводится первым, выше карточек и таблиц', () => {
    const box = renderResults({
      ok: true,
      groups: [
        { title: 'Результат', rows: [{ label: 'q̄', value: 2, unit: 'см²/м', emphasis: true }] },
        { title: 'Суммы', rows: [{ label: 'Σl', value: 1.5, unit: 'м' }] },
      ],
      warnings: [],
      notes: [],
      figures: [{ title: 'Пояснение', svg: '<svg viewBox="0 0 10 10"></svg>', placement: 'top' }],
    });

    const html = box.innerHTML;
    expect(html.indexOf('class="figure"')).toBeLessThan(html.indexOf('class="cards"'));
    expect(html.indexOf('class="figure"')).toBeLessThan(html.indexOf('<table'));
  });

  it('skipTop не выводит top-рисунки (их размещает страница)', () => {
    const box = renderResults(
      {
        ok: true,
        groups: [],
        warnings: [],
        notes: [],
        figures: [{ title: 'Пояснение', svg: '<svg viewBox="0 0 10 10"></svg>', placement: 'top' }],
      },
      { skipTop: true },
    );
    expect(box.querySelector('figure.figure')).toBeNull();
  });

  it('без figures блок рисунков не создаётся', () => {
    const box = renderResults(result);
    expect(box.querySelector('figure.figure')).toBeNull();
  });
});
