/**
 * Страница подробного отчёта: документ для печати в PDF.
 *
 * Отчёт содержит исходные данные, результаты, предупреждения, пояснения
 * и поля для подписей. Кнопка «Печать / PDF» вызывает системный диалог печати,
 * где выбирается «Сохранить как PDF».
 */

import { fmtDate, fmtDateTime, fmtNumber, fmtValue } from '../../core/format';
import type { CalcModule, LayerValue, ParamValues } from '../../core/types';
import { renderResults } from '../../ui/results';
import { routeToHash } from '../router';

/** Параметры страницы отчёта. */
export interface ReportPageOptions {
  /** Модуль расчёта. */
  readonly module: CalcModule;
  /** Исходные данные, по которым построен отчёт. */
  readonly values: ParamValues;
  /** Название раздела. */
  readonly sectionTitle?: string;
  /** Момент формирования отчёта, по умолчанию — текущий. */
  readonly now?: Date;
}

/**
 * Строит страницу отчёта.
 * @param options модуль, исходные данные и время формирования
 */
export function renderReportPage(options: ReportPageOptions): HTMLElement {
  const { module, values } = options;
  const now = options.now ?? new Date();

  const root = document.createElement('div');
  root.className = 'report';
  root.dataset.moduleId = module.id;

  const actions = document.createElement('div');
  actions.className = 'report__actions no-print';

  const printButton = document.createElement('button');
  printButton.type = 'button';
  printButton.className = 'button';
  printButton.textContent = 'Печать / PDF';
  printButton.addEventListener('click', () => {
    if (typeof window.print === 'function') window.print();
  });

  const back = document.createElement('a');
  back.className = 'button button--ghost';
  back.href = routeToHash({ kind: 'calc', id: module.id });
  back.textContent = 'К расчёту';

  actions.append(printButton, back);

  const paper = document.createElement('div');
  paper.className = 'report__paper';

  const head = document.createElement('div');
  head.className = 'report__head';

  const headLeft = document.createElement('div');
  const title = document.createElement('h1');
  title.className = 'report__title';
  title.textContent = module.title;
  const subtitle = document.createElement('p');
  subtitle.className = 'page-head__sub';
  subtitle.textContent = module.subtitle;
  headLeft.append(title, subtitle);

  const meta = document.createElement('div');
  meta.className = 'report__meta';
  meta.innerHTML = [
    `Стандарт: ${escapeHtml(module.standard)}`,
    options.sectionTitle ? `Раздел: ${escapeHtml(options.sectionTitle)}` : '',
    `Модуль: ${escapeHtml(module.id)}`,
    `Сформирован: ${fmtDateTime(now)}`,
  ]
    .filter((line) => line !== '')
    .join('<br>');

  head.append(headLeft, meta);

  const inputsSection = document.createElement('section');
  inputsSection.className = 'report__section';
  inputsSection.append(sectionTitle('Исходные данные'), renderInputs(module, values));

  const resultsSection = document.createElement('section');
  resultsSection.className = 'report__section';
  const result = module.compute(values);
  resultsSection.append(sectionTitle('Результаты'), renderResults(result));

  const signature = document.createElement('div');
  signature.className = 'signature';
  signature.innerHTML =
    '<div class="signature__line">Исполнитель</div>' +
    '<div class="signature__line">Проверил</div>' +
    `<div class="signature__line">Дата: ${fmtDate(now)}</div>`;

  paper.append(head, inputsSection, resultsSection, signature);
  root.append(actions, paper);

  return root;
}

/**
 * Строит таблицу исходных данных с единицами измерения.
 * @param module модуль расчёта
 * @param values значения параметров
 */
function renderInputs(module: CalcModule, values: ParamValues): HTMLElement {
  const table = document.createElement('table');
  table.className = 'rows';

  const thead = document.createElement('thead');
  const headRow = document.createElement('tr');
  for (const caption of ['Параметр', 'Обозначение', 'Значение']) {
    const th = document.createElement('th');
    th.textContent = caption;
    headRow.append(th);
  }
  thead.append(headRow);

  const tbody = document.createElement('tbody');
  for (const param of module.params) {
    const raw = values[param.id];
    if (typeof raw === 'object' && raw !== null) {
      const layers = raw as readonly LayerValue[];
      if (layers.length === 0) {
        tbody.append(inputRow(`${param.label} — не заданы`, param.id, '—'));
        continue;
      }
      layers.forEach((layer, index) => {
        const title = layer.name?.trim() ? layer.name.trim() : `слой ${index + 1}`;
        const text =
          `${title}: ${fmtNumber(Number(layer.thicknessMm), 0)} мм; ` +
          `${fmtNumber(Number(layer.densityKgM3), 0)} кг/м³`;
        tbody.append(inputRow(`${param.label}: слой ${index + 1}`, param.id, text));
      });
      continue;
    }
    const text = raw === undefined ? '—' : fmtValue(raw, 2);
    const withUnit = param.unit ? `${text}\u00A0${param.unit}` : text;
    tbody.append(inputRow(param.label, param.id, withUnit));
  }

  table.append(thead, tbody);
  return table;
}

/** Строка таблицы исходных данных. */
function inputRow(label: string, symbol: string, value: string): HTMLElement {
  const row = document.createElement('tr');

  const labelCell = document.createElement('td');
  labelCell.textContent = label;

  const symbolCell = document.createElement('td');
  symbolCell.className = 'formula';
  symbolCell.textContent = symbol;

  const valueCell = document.createElement('td');
  valueCell.className = 'value';
  valueCell.textContent = value;

  row.append(labelCell, symbolCell, valueCell);
  return row;
}

/**
 * Заголовок раздела отчёта.
 * @param text текст заголовка
 */
function sectionTitle(text: string): HTMLElement {
  const node = document.createElement('h2');
  node.className = 'report__h2';
  node.textContent = text;
  return node;
}

/**
 * Экранирует текст перед вставкой в разметку.
 * @param text исходный текст
 */
function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}
