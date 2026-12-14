/**
 * Поля ввода: форма целиком строится по описаниям параметров модуля.
 *
 * Слой знает про DOM, но не про формулы: он отдаёт и принимает значения
 * параметров, а расчёт живёт в модуле.
 */

import { parseNumber } from '../core/format';
import type { ParamDef, ParamValue, ParamValues } from '../core/types';

/** Управление одним полем ввода. */
export interface FieldControl {
  /** Описание параметра, по которому построено поле. */
  readonly def: ParamDef;
  /** Корневой элемент поля. */
  readonly element: HTMLElement;
  /** Текущее значение. */
  read(): ParamValue;
  /** Записать значение в поле (программно). */
  setValue(value: ParamValue): void;
  /** Заблокировать или разблокировать ввод. */
  setDisabled(disabled: boolean): void;
  /** Подсветить ошибку или снять её (`null`). */
  setError(message: string | null): void;
}

/** Группа полей ввода одного расчёта. */
export interface FieldsControl {
  /** Корневой элемент со всеми полями. */
  readonly element: HTMLElement;
  /** Поля по идентификатору параметра. */
  readonly controls: ReadonlyMap<string, FieldControl>;
  /** Собирает значения всех полей. */
  read(): ParamValues;
  /** Показывает ошибки по идентификаторам параметров. */
  setErrors(errors: Record<string, string>): void;
  /** Снимает все ошибки. */
  clearErrors(): void;
}

/**
 * Создаёт поле ввода по описанию параметра.
 * @param def описание параметра
 * @param initial начальное значение, по умолчанию — из описания
 */
export function createField(def: ParamDef, initial?: ParamValue): FieldControl {
  const wrapper = document.createElement('div');
  wrapper.className = 'field';
  wrapper.dataset.paramId = def.id;

  const label = document.createElement('label');
  label.className = 'field__label';
  label.textContent = def.label;
  if (def.unit) {
    const unit = document.createElement('span');
    unit.className = 'field__unit';
    unit.textContent = def.unit;
    label.append(unit);
  }

  const value = initial ?? def.default;
  const control = buildControl(def, value);
  control.id = `param-${def.id}`;
  label.htmlFor = control.id;

  if (def.derived) {
    control.disabled = true;
    wrapper.classList.add('field--derived');
  }

  wrapper.append(label, control);

  if (def.hint) {
    const hint = document.createElement('span');
    hint.className = 'field__hint';
    hint.textContent = def.hint;
    wrapper.append(hint);
  }

  const error = document.createElement('span');
  error.className = 'field__error';
  error.hidden = true;
  wrapper.append(error);

  const read = (): ParamValue => {
    if (control instanceof HTMLSelectElement) return control.value;
    if (def.kind === 'number') {
      const parsed = parseNumber(control.value);
      return parsed === null ? control.value : parsed;
    }
    return control.value;
  };

  const setError = (message: string | null): void => {
    if (message === null) {
      wrapper.classList.remove('field--error');
      error.hidden = true;
      error.textContent = '';
      return;
    }
    wrapper.classList.add('field--error');
    error.textContent = message;
    error.hidden = false;
  };

  const setValue = (next: ParamValue): void => {
    control.value = String(next);
  };

  const setDisabled = (disabled: boolean): void => {
    control.disabled = disabled;
    wrapper.classList.toggle('field--locked', disabled);
  };

  return { def, element: wrapper, read, setValue, setDisabled, setError };
}

/**
 * Строит группу полей по описаниям модуля.
 * @param params описания параметров в порядке вывода
 * @param values текущие значения (для восстановления после перехода)
 */
export function createFields(
  params: readonly ParamDef[],
  values?: ParamValues,
): FieldsControl {
  const element = document.createElement('div');
  const controls = new Map<string, FieldControl>();

  for (const def of params) {
    const control = createField(def, values?.[def.id]);
    controls.set(def.id, control);
    element.append(control.element);
  }

  const read = (): ParamValues => {
    const result: ParamValues = {};
    for (const [id, control] of controls) result[id] = control.read();
    return result;
  };

  const setErrors = (errors: Record<string, string>): void => {
    for (const [id, control] of controls) control.setError(errors[id] ?? null);
  };

  const clearErrors = (): void => {
    for (const control of controls.values()) control.setError(null);
  };

  return { element, controls, read, setErrors, clearErrors };
}

/**
 * Создаёт конкретный элемент управления: число, список или текст.
 * @param def описание параметра
 * @param value начальное значение
 */
function buildControl(
  def: ParamDef,
  value: ParamValue,
): HTMLInputElement | HTMLSelectElement {
  if (def.kind === 'select') {
    const select = document.createElement('select');
    select.className = 'field__control';
    for (const option of def.options ?? []) {
      const node = document.createElement('option');
      node.value = option.value;
      node.textContent = option.label;
      select.append(node);
    }
    select.value = String(value);
    return select;
  }

  const input = document.createElement('input');
  input.className = 'field__control';
  if (def.kind === 'number') {
    input.type = 'number';
    input.inputMode = 'decimal';
    if (def.min !== undefined) input.min = String(def.min);
    if (def.max !== undefined) input.max = String(def.max);
    input.step = String(def.step ?? 'any');
  } else {
    input.type = 'text';
  }
  input.value = String(value);
  return input;
}
