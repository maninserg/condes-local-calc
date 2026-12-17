/**
 * Страница расчёта: зона исходных данных слева, результаты справа.
 *
 * Любое изменение параметра запускает пересчёт с короткой задержкой,
 * поэтому цифры всегда соответствуют введённым данным.
 */

import { debounce } from '../../core/debounce';
import type { CalcModule, ParamValues, ResultFigure } from '../../core/types';
import { issueIndex, validateValues } from '../../core/validate';
import { createFields } from '../../ui/fields';
import { renderFigure, renderResults } from '../../ui/results';
import { saveValues } from '../state';
import { routeToHash } from '../router';

/** Задержка автоматического пересчёта при вводе, мс. */
const RECALC_DELAY_MS = 120;

/** Параметры страницы расчёта. */
export interface CalcPageOptions {
  /** Модуль расчёта. */
  readonly module: CalcModule;
  /** Название раздела — для хлебных крошек и бейджа. */
  readonly sectionTitle?: string;
  /** Ранее введённые значения. */
  readonly initialValues?: ParamValues;
}

/**
 * Строит страницу расчёта и подписывается на изменение полей.
 * @param options модуль и исходные значения
 */
export function renderCalcPage(options: CalcPageOptions): HTMLElement {
  const { module } = options;

  const root = document.createElement('div');
  root.className = 'calc-page';
  root.dataset.moduleId = module.id;

  const head = document.createElement('div');
  head.className = 'page-head';

  const title = document.createElement('h1');
  title.className = 'page-head__title';
  title.textContent = module.title;

  const subtitle = document.createElement('p');
  subtitle.className = 'page-head__sub';
  subtitle.textContent = module.subtitle;

  const badges = document.createElement('div');
  badges.className = 'badges';

  const standard = document.createElement('span');
  standard.className = 'badge badge--accent';
  standard.textContent = module.standard;
  badges.append(standard);

  if (options.sectionTitle) {
    const sectionBadge = document.createElement('span');
    sectionBadge.className = 'badge';
    sectionBadge.textContent = options.sectionTitle;
    badges.append(sectionBadge);
  }

  const isManual = module.manualCompute === true;
  const auto = document.createElement('span');
  auto.className = 'badge';
  auto.textContent = isManual ? 'расчёт по кнопке' : 'пересчёт автоматический';
  badges.append(auto);

  head.append(title, subtitle, badges);

  const layout = document.createElement('div');
  layout.className = 'calc-layout';

  const inputPanel = document.createElement('section');
  inputPanel.className = 'panel panel--input';

  const inputTitle = document.createElement('h2');
  inputTitle.className = 'panel__title';
  inputTitle.textContent = 'Исходные данные';

  const fields = createFields(module.params, options.initialValues);

  const runButton = document.createElement('button');
  runButton.type = 'button';
  runButton.className = 'button calc-run';
  runButton.textContent = 'Рассчитать';
  if (!isManual) runButton.hidden = true;

  const toolbar = document.createElement('div');
  toolbar.className = 'toolbar';

  const reportLink = document.createElement('a');
  reportLink.className = 'button';
  reportLink.href = routeToHash({ kind: 'report', id: module.id });
  reportLink.textContent = 'Подробный отчёт';
  reportLink.addEventListener('click', (event) => {
    if (reportLink.getAttribute('aria-disabled') === 'true') event.preventDefault();
  });

  const hint = document.createElement('span');
  hint.className = 'toolbar__hint';
  hint.textContent = 'Печать и сохранение в PDF — на странице отчёта';

  toolbar.append(reportLink, hint);
  inputPanel.append(inputTitle, fields.element, runButton, toolbar);

  const resultsPanel = document.createElement('section');
  resultsPanel.className = 'panel';

  const resultsTitle = document.createElement('h2');
  resultsTitle.className = 'panel__title';
  resultsTitle.textContent = 'Результаты';

  // Рисунки с placement: 'top' — сразу под заголовком «Результаты».
  const topHost = document.createElement('div');
  topHost.className = 'results-top';

  const status = document.createElement('div');
  status.className = 'results__status';

  const host = document.createElement('div');
  host.className = 'results-host';

  resultsPanel.append(resultsTitle, topHost, status, host);

  layout.append(inputPanel, resultsPanel);
  root.append(head, layout);

  const setStatus = (text: string, busy: boolean): void => {
    status.replaceChildren();
    const dot = document.createElement('span');
    dot.className = busy ? 'dot dot--busy' : 'dot';
    status.append(dot, document.createTextNode(text));
  };

  const showError = (text: string): void => {
    const notice = document.createElement('p');
    notice.className = 'notice notice--error';
    notice.textContent = text;
    topHost.replaceChildren();
    host.replaceChildren(notice);
  };

  const renderTop = (figures: readonly ResultFigure[]): void => {
    topHost.replaceChildren(...figures.filter((f) => f.placement === 'top').map(renderFigure));
  };

  const update = (): void => {
    const entered = fields.read();
    const values = module.normalize ? module.normalize(entered) : entered;

    // Зависимые поля: модуль привёл значение — показываем его и блокируем ввод,
    // чтобы человек не набирал число, которое всё равно будет обнулено.
    for (const [id, control] of fields.controls) {
      const target = values[id];
      if (target === undefined) continue;
      const differs = String(target) !== String(entered[id]);
      if (differs) control.setValue(target);
      // Производное поле (derived) всегда вычисляется модулем и не редактируется.
      control.setDisabled(control.def.derived === true || differs);
    }

    saveValues(module.id, values);

    const validation = validateValues(module.params, values);
    fields.setErrors(issueIndex(validation));

    if (!validation.valid) {
      topHost.replaceChildren();
      const box = document.createElement('div');
      for (const issue of validation.issues) {
        const notice = document.createElement('p');
        notice.className = 'notice notice--error';
        notice.textContent = issue.message;
        box.append(notice);
      }
      host.replaceChildren(box);
      setStatus('Проверьте исходные данные', false);
      return;
    }

    try {
      const result = module.compute(values);
      renderTop(result.figures ?? []);
      host.replaceChildren(renderResults(result, { skipTop: true }));
      setStatus(
        result.warnings.length > 0 ? 'Расчёт выполнен с замечаниями' : 'Расчёт выполнен',
        false,
      );
    } catch (error) {
      showError(`Ошибка расчёта: ${error instanceof Error ? error.message : String(error)}`);
      setStatus('Ошибка расчёта', false);
    }
  };

  const recalc = debounce(update, RECALC_DELAY_MS);
  const schedule = (): void => {
    if (isManual) {
      setStatus('Исходные данные изменились — нажмите «Рассчитать»', false);
      return;
    }
    setStatus('Пересчёт…', true);
    recalc();
  };

  fields.element.addEventListener('input', schedule);
  fields.element.addEventListener('change', schedule);

  const setBusy = (busy: boolean): void => {
    runButton.disabled = busy;
    reportLink.classList.toggle('button--disabled', busy);
    if (busy) reportLink.setAttribute('aria-disabled', 'true');
    else reportLink.removeAttribute('aria-disabled');
  };

  if (isManual) {
    runButton.addEventListener('click', () => {
      setStatus('Расчёт…', true);
      setBusy(true);
      window.setTimeout(() => {
        try {
          update();
        } finally {
          setBusy(false);
        }
      }, 20);
    });
    const notice = document.createElement('p');
    notice.className = 'notice';
    notice.textContent = 'Загрузите DXF, задайте параметры и нажмите «Рассчитать».';
    host.replaceChildren(notice);
    setStatus('Ожидание запуска расчёта', false);
  } else {
    update();
  }

  return root;
}
