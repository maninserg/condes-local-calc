/**
 * Вывод результатов расчёта.
 *
 * Ключевые величины (с `emphasis`) показываются крупными карточками,
 * остальные — таблицами по группам. Предупреждения и пояснения идут отдельно.
 */

import { fmtValue } from '../core/format';
import type { CalcResult, ResultFigure, ResultGroup, ResultRow } from '../core/types';

/** Опции вывода результатов. */
export interface RenderResultsOptions {
  /** Не выводить рисунки с placement: 'top' — их размещает страница под заголовком «Результаты». */
  readonly skipTop?: boolean;
}

/**
 * Строит блок результатов целиком.
 * @param result результат расчёта
 * @param options опции вывода
 */
export function renderResults(result: CalcResult, options: RenderResultsOptions = {}): HTMLElement {
  const root = document.createElement('div');
  root.className = 'results';

  for (const warning of result.warnings) {
    const notice = document.createElement('p');
    // Расчёт не выполнен — это ошибка, а не предупреждение: другой цвет и вес.
    notice.className = result.ok ? 'notice' : 'notice notice--error';
    notice.textContent = warning;
    root.append(notice);
  }

  // Рисунки: по умолчанию перед результатами (над карточками и таблицами);
  // рисунки с placement: 'after' — после таблиц групп.
  const figures = result.figures ?? [];
  const isTop = (f: { placement?: string }): boolean => f.placement === 'top';
  const topFigures = options.skipTop ? [] : figures.filter(isTop);
  for (const figure of topFigures) root.append(renderFigure(figure));
  for (const figure of figures.filter((f) => !isTop(f) && f.placement !== 'after')) {
    root.append(renderFigure(figure));
  }

  const cards = result.groups.flatMap((group) => group.rows.filter((row) => row.emphasis));
  if (cards.length > 0) {
    const grid = document.createElement('div');
    grid.className = 'cards';
    cards.forEach((row, index) => grid.append(renderCard(row, index === 0)));
    root.append(grid);
  }

  for (const group of result.groups) {
    const table = renderGroupTable(group);
    if (table) root.append(table);
  }

  for (const figure of figures.filter((f) => f.placement === 'after')) {
    root.append(renderFigure(figure));
  }

  if (result.notes.length > 0) {
    const notes = document.createElement('ul');
    notes.className = 'notes';
    for (const note of result.notes) {
      const item = document.createElement('li');
      item.textContent = note;
      notes.append(item);
    }
    root.append(notes);
  }

  return root;
}

/**
 * Строит блок рисунка: заголовок и SVG-разметка модуля.
 * @param figure рисунок результата
 */
export function renderFigure(figure: ResultFigure): HTMLElement {
  const block = document.createElement('figure');
  block.className = 'figure';

  const title = document.createElement('figcaption');
  title.className = 'figure__title';
  title.textContent = figure.title;

  const body = document.createElement('div');
  body.className = 'figure__body';
  body.innerHTML = figure.svg;

  block.append(title, body);
  return block;
}

/**
 * Строит таблицу группы, пропуская строки, выведенные карточками.
 * @param group группа результатов
 * @returns таблица или null, если выводить нечего
 */
export function renderGroupTable(group: ResultGroup): HTMLElement | null {
  const rows = group.rows.filter((row) => !row.emphasis);
  if (rows.length === 0) return null;

  const block = document.createElement('div');

  const title = document.createElement('div');
  title.className = 'group-title';
  title.textContent = group.title;
  block.append(title);

  const table = document.createElement('table');
  table.className = 'rows';

  const head = document.createElement('thead');
  const headRow = document.createElement('tr');
  for (const caption of ['Величина', 'Формула', 'Значение']) {
    const th = document.createElement('th');
    th.textContent = caption;
    headRow.append(th);
  }
  head.append(headRow);

  const body = document.createElement('tbody');
  for (const row of rows) {
    const tr = document.createElement('tr');

    const a = document.createElement('td');
    a.textContent = row.label;

    const b = document.createElement('td');
    b.className = 'formula';
    b.textContent = row.formula ?? '—';

    const c = document.createElement('td');
    c.className = 'value';
    c.textContent = formatCell(row);

    tr.append(a, b, c);
    body.append(tr);
  }

  table.append(head, body);
  block.append(table);
  return block;
}

/**
 * Строит крупную карточку ключевого результата.
 * @param row строка результата
 * @param key true — первая (главная) карточка с акцентным фоном
 */
export function renderCard(row: ResultRow, key = false): HTMLElement {
  const card = document.createElement('div');
  card.className = key ? 'card card--key' : 'card';

  const label = document.createElement('div');
  label.className = 'card__label';
  label.textContent = row.label;

  const measure = document.createElement('div');
  measure.className = 'card__measure';

  const value = document.createElement('span');
  value.className = 'card__value';
  value.textContent = fmtValue(row.value, row.digits ?? 1);
  measure.append(value);

  if (row.unit) {
    const unit = document.createElement('span');
    unit.className = 'card__unit';
    unit.textContent = row.unit;
    measure.append(unit);
  }

  card.append(label, measure);

  if (row.formula) {
    const formula = document.createElement('div');
    formula.className = 'card__formula';
    formula.textContent = row.formula;
    card.append(formula);
  }

  return card;
}

/**
 * Форматирует значение ячейки вместе с единицей измерения.
 * @param row строка результата
 */
function formatCell(row: ResultRow): string {
  const text = fmtValue(row.value, row.digits ?? 2);
  return row.unit ? `${text}\u00A0${row.unit}` : text;
}
