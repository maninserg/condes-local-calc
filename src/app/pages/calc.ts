/**
 * Страница расчёта: зона исходных данных слева, результаты справа.
 *
 * Любое изменение параметра запускает пересчёт с короткой задержкой,
 * поэтому цифры всегда соответствуют введённым данным.
 */

import { debounce } from '../../core/debounce';
import type {
  CalcModule,
  CalcResult,
  ExtraCheckDef,
  ExtraCheckResult,
  ExtraValues,
  ParamValues,
  ResultFigure,
} from '../../core/types';
import { issueIndex, validateValues } from '../../core/validate';
import { createFields, type FieldsControl } from '../../ui/fields';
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

  // Дополнительный блок под кнопкой «Рассчитать»: раскрывается чекбоксом,
  // строится по описанию module.extra (для плиты — четыре плана армирования).
  const extraDef = module.extra;
  const extraGroups: { id: string; fields: FieldsControl; summary: HTMLElement | null }[] = [];
  let extraBlock: HTMLElement | null = null;
  let drawButton: HTMLButtonElement | null = null;
  let extraError: HTMLElement | null = null;

  const readExtra = (): ExtraValues => {
    const result: ExtraValues = {};
    for (const group of extraGroups) result[group.id] = group.fields.read();
    return result;
  };

  const updateExtraSummaries = (): void => {
    for (const group of extraGroups) {
      if (!group.summary) continue;
      const def = extraDef?.groups.find((g) => g.id === group.id);
      group.summary.textContent = def?.summary ? def.summary(group.fields.read()) : '';
    }
  };

  if (extraDef) {
    extraBlock = document.createElement('div');
    extraBlock.className = 'calc-extra';

    const toggleLabel = document.createElement('label');
    toggleLabel.className = 'calc-extra__toggle';
    const toggle = document.createElement('input');
    toggle.type = 'checkbox';
    toggle.className = 'calc-extra__checkbox';
    toggle.id = `extra-${module.id}`;
    const toggleText = document.createElement('span');
    toggleText.textContent = extraDef.label;
    toggleLabel.append(toggle, toggleText);

    const body = document.createElement('div');
    body.className = 'calc-extra__body';
    body.hidden = true;

    for (const group of extraDef.groups) {
      const groupEl = document.createElement('div');
      groupEl.className = 'calc-extra__group';
      groupEl.dataset.extraGroup = group.id;
      const groupTitle = document.createElement('div');
      groupTitle.className = 'calc-extra__group-title';
      groupTitle.textContent = group.label;
      const groupFields = createFields(group.params, undefined, `extra-${module.id}-${group.id}-`);
      groupFields.element.classList.add('calc-extra__fields');
      let summary: HTMLElement | null = null;
      if (group.summary) {
        summary = document.createElement('span');
        summary.className = 'calc-extra__summary';
        groupEl.append(groupTitle, groupFields.element, summary);
      } else {
        groupEl.append(groupTitle, groupFields.element);
      }
      body.append(groupEl);
      extraGroups.push({ id: group.id, fields: groupFields, summary });
    }

    drawButton = document.createElement('button');
    drawButton.type = 'button';
    drawButton.className = 'button calc-extra__draw';
    drawButton.textContent = extraDef.actionLabel;
    drawButton.disabled = true;

    extraError = document.createElement('p');
    extraError.className = 'notice notice--error calc-extra__error';
    extraError.hidden = true;

    body.append(drawButton, extraError);
    updateExtraSummaries();

    toggle.addEventListener('change', () => {
      body.hidden = !toggle.checked;
      if (toggle.checked) updateExtraSummaries();
    });
    body.addEventListener('input', updateExtraSummaries);
    body.addEventListener('change', updateExtraSummaries);

    extraBlock.append(toggleLabel, body);
  }

  // Чекбоксы дополнительных результатов (расположены под блоком extra).
  const checkControls: { def: ExtraCheckDef; input: HTMLInputElement; element: HTMLElement }[] = [];
  for (const def of module.extraChecks ?? []) {
    const box = document.createElement('div');
    box.className = 'calc-extra calc-extra--check';
    const label = document.createElement('label');
    label.className = 'calc-extra__toggle';
    const input = document.createElement('input');
    input.type = 'checkbox';
    input.className = 'calc-extra__checkbox';
    input.id = `extra-check-${module.id}-${def.id}`;
    input.disabled = true;
    const text = document.createElement('span');
    text.textContent = def.label;
    label.append(input, text);
    box.append(label);
    checkControls.push({ def, input, element: box });
  }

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
  inputPanel.append(inputTitle, fields.element, runButton);
  if (extraBlock) inputPanel.append(extraBlock);
  for (const check of checkControls) inputPanel.append(check.element);
  inputPanel.append(toolbar);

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

  let lastResult: CalcResult | null = null;
  let lastValues: ParamValues | null = null;
  let extraFigures: readonly ResultFigure[] = [];
  const checkResults = new Map<string, ExtraCheckResult>();
  let cleanupMount: (() => void) | null = null;

  const resetExtra = (): void => {
    cleanupMount?.();
    cleanupMount = null;
    lastResult = null;
    lastValues = null;
    extraFigures = [];
    checkResults.clear();
    if (drawButton) drawButton.disabled = true;
    for (const check of checkControls) check.input.disabled = true;
    if (extraError) {
      extraError.hidden = true;
      extraError.textContent = '';
    }
  };

  const renderResultHost = (): void => {
    if (!lastResult) return;
    const figures = [...(lastResult.figures ?? []), ...extraFigures];
    const groups = [...lastResult.groups];
    const warnings = [...lastResult.warnings];
    for (const result of checkResults.values()) {
      for (const figure of result.figures ?? []) {
        figures.push({ ...figure, placement: figure.placement ?? 'after' });
      }
      if (result.groups) groups.push(...result.groups);
      if (result.warnings) warnings.push(...result.warnings);
    }
    const combined: CalcResult = { ...lastResult, figures, groups, warnings };
    cleanupMount?.();
    cleanupMount = null;
    host.replaceChildren(renderResults(combined, { skipTop: true }));
    if (module.mountResult && lastValues) {
      const cleanup = module.mountResult(host, lastValues, combined);
      if (typeof cleanup === 'function') cleanupMount = cleanup;
    }
  };

  const setStatus = (text: string, busy: boolean): void => {
    status.replaceChildren();
    const dot = document.createElement('span');
    dot.className = busy ? 'dot dot--busy' : 'dot';
    status.append(dot, document.createTextNode(text));
  };

  const showError = (text: string): void => {
    resetExtra();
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
      resetExtra();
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
      if (result.ok) {
        lastResult = result;
        lastValues = values;
        extraFigures = [];
        checkResults.clear();
        if (drawButton) drawButton.disabled = false;
        for (const check of checkControls) {
          check.input.disabled = false;
          if (check.input.checked && module.extraCheck) {
            try {
              const out = module.extraCheck(values, check.def.id);
              if (out) checkResults.set(check.def.id, out);
            } catch {
              check.input.checked = false;
            }
          }
        }
        if (extraError) {
          extraError.hidden = true;
          extraError.textContent = '';
        }
        renderResultHost();
      } else {
        resetExtra();
        host.replaceChildren(renderResults(result, { skipTop: true }));
      }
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
    if (drawButton) drawButton.disabled = busy || lastResult === null;
    for (const check of checkControls) check.input.disabled = busy || lastResult === null;
    reportLink.classList.toggle('button--disabled', busy);
    if (busy) reportLink.setAttribute('aria-disabled', 'true');
    else reportLink.removeAttribute('aria-disabled');
  };

  for (const check of checkControls) {
    check.input.addEventListener('change', () => {
      if (!check.input.checked) {
        checkResults.delete(check.def.id);
        if (lastResult) renderResultHost();
        return;
      }
      if (!lastResult || !lastValues) {
        check.input.checked = false;
        setStatus('Сначала нажмите «Рассчитать»', false);
        return;
      }
      try {
        const out = module.extraCheck?.(lastValues, check.def.id);
        if (out) checkResults.set(check.def.id, out);
        else checkResults.delete(check.def.id);
        renderResultHost();
        setStatus(
          lastResult.warnings.length > 0 ? 'Расчёт выполнен с замечаниями' : 'Расчёт выполнен',
          false,
        );
      } catch (error) {
        check.input.checked = false;
        checkResults.delete(check.def.id);
        renderResultHost();
        setStatus(
          `Не удалось построить «${check.def.label}»: ${error instanceof Error ? error.message : String(error)}`,
          false,
        );
      }
    });
  }

  if (drawButton && extraDef) {
    drawButton.addEventListener('click', () => {
      if (extraError) {
        extraError.hidden = true;
        extraError.textContent = '';
      }
      if (!lastResult || !lastValues) {
        setStatus('Сначала нажмите «Рассчитать»', false);
        return;
      }
      try {
        const figures = module.extraFigures ? module.extraFigures(lastValues, readExtra()) : [];
        extraFigures = figures.map((figure) => ({
          ...figure,
          placement: figure.placement ?? 'after',
        }));
        renderResultHost();
        setStatus(
          lastResult.warnings.length > 0 ? 'Расчёт выполнен с замечаниями' : 'Расчёт выполнен',
          false,
        );
      } catch (error) {
        const message = `Не удалось отрисовать дополнительное армирование: ${
          error instanceof Error ? error.message : String(error)
        }`;
        if (extraError) {
          extraError.hidden = false;
          extraError.textContent = message;
        }
        setStatus('Ошибка построения дополнительного армирования', false);
      }
    });
  }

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
