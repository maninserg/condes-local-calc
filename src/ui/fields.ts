/**
 * Поля ввода: форма целиком строится по описаниям параметров модуля.
 *
 * Слой знает про DOM, но не про формулы: он отдаёт и принимает значения
 * параметров, а расчёт живёт в модуле.
 */

import { parseNumber } from '../core/format';
import type { LayerValue, ParamDef, ParamValue, ParamValues } from '../core/types';
import { extractZip } from '../core/zip';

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
 * @param idPrefix префикс HTML-идентификаторов (для повторяющихся групп полей)
 */
export function createField(def: ParamDef, initial?: ParamValue, idPrefix = ''): FieldControl {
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
  const file = def.kind === 'file' || def.kind === 'zip' ? buildFileControl(value, def) : null;
  const layers =
    def.kind === 'layers'
      ? buildLayersControl(Array.isArray(value) ? value : [])
      : null;
  const control: HTMLElement = file
    ? file.element
    : layers
      ? layers.element
      : buildControl(def, value);
  const controlId = `${idPrefix}param-${def.id}`;
  if (file) {
    file.input.id = controlId;
    label.htmlFor = controlId;
  } else {
    control.id = controlId;
    label.htmlFor = controlId;
  }

  if (def.derived) {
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
    if (file) return file.read();
    if (layers) return layers.read();
    if (control instanceof HTMLSelectElement) return control.value;
    if (control instanceof HTMLInputElement && def.kind === 'number') {
      const parsed = parseNumber(control.value);
      return parsed === null ? control.value : parsed;
    }
    return control instanceof HTMLInputElement ? control.value : '';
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
    if (file) {
      file.setValue(next);
      return;
    }
    if (layers) {
      layers.setValue(Array.isArray(next) ? next : []);
      return;
    }
    if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement) {
      control.value = String(next);
    }
  };

  const setDisabled = (disabled: boolean): void => {
    if (file) {
      file.setDisabled(disabled);
    } else if (layers) {
      layers.setDisabled(disabled);
    } else if (control instanceof HTMLInputElement || control instanceof HTMLSelectElement) {
      control.disabled = disabled;
    }
    wrapper.classList.toggle('field--locked', disabled);
  };

  if (def.derived) setDisabled(true);

  return { def, element: wrapper, read, setValue, setDisabled, setError };
}

/**
 * Строит группу полей по описаниям модуля.
 * @param params описания параметров в порядке вывода
 * @param values текущие значения (для восстановления после перехода)
 * @param idPrefix префикс HTML-идентификаторов (для повторяющихся групп полей)
 */
export function createFields(
  params: readonly ParamDef[],
  values?: ParamValues,
  idPrefix = '',
): FieldsControl {
  const element = document.createElement('div');
  const controls = new Map<string, FieldControl>();

  for (const def of params) {
    const control = createField(def, values?.[def.id], idPrefix);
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

/** Управление загрузкой файла DXF. */
interface FileControl {
  readonly element: HTMLDivElement;
  readonly input: HTMLInputElement;
  read(): string;
  setValue(value: ParamValue): void;
  setDisabled(disabled: boolean): void;
}

async function dxfFilesFromZip(
  buffer: ArrayBuffer,
): Promise<{ name: string; text: string }[]> {
  const entries = await extractZip(buffer);
  return entries
    .filter((entry) => /\.dxf$/i.test(entry.name))
    .map((entry) => ({
      name: entry.name.split(/[\\/]/).pop() ?? entry.name,
      text: new TextDecoder('utf-8').decode(entry.data),
    }));
}

/**
 * Поле загрузки файла или ZIP-архива с DXF.
 * @param initial начальное содержимое (текст или JSON распакованных файлов)
 * @param def описание параметра (ссылка на памятку и пример)
 */
function buildFileControl(initial: ParamValue, def: ParamDef): FileControl {
  const isZip = def.kind === 'zip';
  const element = document.createElement('div');
  element.className = 'file-field';
  const row = document.createElement('div');
  row.className = 'file-field__row';

  const input = document.createElement('input');
  input.type = 'file';
  input.accept = isZip ? '.zip,.ZIP' : '.dxf,.DXF,.txt';
  input.className = 'field__control file-field__input';

  const memoHref = def.memoHref ?? (isZip ? null : './dxf-memo.html?v=11');
  let memo: HTMLAnchorElement | null = null;
  if (memoHref) {
    memo = document.createElement('a');
    memo.className = 'button button--ghost file-field__memo';
    memo.href = memoHref;
    memo.target = '_blank';
    memo.rel = 'noopener';
    memo.textContent = def.memoLabel ?? 'Памятка по созданию DXF';
  }

  let example: HTMLButtonElement | null = null;
  if (def.exampleHref) {
    example = document.createElement('button');
    example.type = 'button';
    example.className = 'button button--ghost file-field__example';
    example.textContent = def.exampleLabel ?? 'Загрузить пример';
  }

  const status = document.createElement('span');
  status.className = 'field__hint file-field__name';

  let content = typeof initial === 'string' ? initial : '';
  const updateStatus = (name?: string): void => {
    if (name) status.textContent = name;
    else status.textContent = content !== '' ? 'Файл загружен' : 'Файл не выбран';
  };
  updateStatus();

  input.addEventListener('change', () => {
    const file = input.files?.[0];
    if (!file) return;
    if (isZip) {
      status.textContent = 'Распаковка архива…';
      void file
        .arrayBuffer()
        .then((buffer) => dxfFilesFromZip(buffer))
        .then((dxfs) => {
          content = JSON.stringify(dxfs);
          status.textContent = `${file.name} — DXF: ${dxfs.length}`;
          element.dispatchEvent(new Event('input', { bubbles: true }));
          element.dispatchEvent(new Event('change', { bubbles: true }));
        })
        .catch((error: unknown) => {
          status.textContent = `Ошибка архива: ${error instanceof Error ? error.message : String(error)}`;
        });
      return;
    }
    status.textContent = 'Чтение файла…';
    const reader = new FileReader();
    reader.onload = () => {
      content = typeof reader.result === 'string' ? reader.result : '';
      status.textContent = `${file.name} (${fmtSize(file.size)})`;
      element.dispatchEvent(new Event('input', { bubbles: true }));
      element.dispatchEvent(new Event('change', { bubbles: true }));
    };
    reader.onerror = () => {
      status.textContent = 'Ошибка чтения файла';
    };
    reader.readAsText(file);
  });

  const exampleBtn = example;
  if (exampleBtn) {
    exampleBtn.addEventListener('click', () => {
      const href = def.exampleHref!;
      const fileName = href.split(/[?#]/)[0]?.split('/').pop() || 'пример';
      status.textContent = 'Загрузка примера…';
      exampleBtn.disabled = true;
      void fetch(href)
        .then(async (response) => {
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          if (isZip) {
            const dxfs = await dxfFilesFromZip(await response.arrayBuffer());
            content = JSON.stringify(dxfs);
            status.textContent = `${fileName} — DXF: ${dxfs.length}`;
          } else {
            const text = await response.text();
            content = text;
            status.textContent = `${fileName} (${fmtSize(new TextEncoder().encode(text).length)})`;
          }
          element.dispatchEvent(new Event('input', { bubbles: true }));
          element.dispatchEvent(new Event('change', { bubbles: true }));
        })
        .catch((error: unknown) => {
          status.textContent = `Ошибка загрузки примера: ${error instanceof Error ? error.message : String(error)}`;
        })
        .finally(() => {
          exampleBtn.disabled = false;
        });
    });
  }

  if (exampleBtn) row.append(input, exampleBtn, ...(memo ? [memo] : []));
  else if (memo) row.append(input, memo);
  else row.append(input);
  element.append(row, status);

  return {
    element,
    input,
    read: () => content,
    setValue(value: ParamValue): void {
      content = typeof value === 'string' ? value : '';
      input.value = '';
      updateStatus();
    },
    setDisabled(disabled: boolean): void {
      input.disabled = disabled;
      if (exampleBtn) exampleBtn.disabled = disabled;
      element.classList.toggle('file-field--disabled', disabled);
    },
  };
}

function fmtSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} КБ`;
  return `${bytes} Б`;
}

/** Управление динамическим списком слоёв. */
interface LayersControl {
  readonly element: HTMLDivElement;
  read(): LayerValue[];
  setValue(rows: readonly LayerValue[]): void;
  setDisabled(disabled: boolean): void;
}

/**
 * Создаёт таблицу слоёв с кнопками добавления и удаления строк.
 * @param initial начальные слои
 */
function buildLayersControl(initial: readonly LayerValue[]): LayersControl {
  const element = document.createElement('div');
  element.className = 'layers';

  const head = document.createElement('div');
  head.className = 'layers__head';
  for (const caption of ['№', 'Название слоя', 'Толщина, мм', 'Удельный вес, кг/м³', '']) {
    const cell = document.createElement('span');
    cell.textContent = caption;
    head.append(cell);
  }

  const body = document.createElement('div');
  body.className = 'layers__rows';

  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'button button--ghost layers__add';
  add.textContent = 'Добавить слой';

  const updateNumbers = (): void => {
    const rows = body.querySelectorAll<HTMLElement>('.layers__row');
    rows.forEach((row, index) => {
      const num = row.querySelector<HTMLElement>('.layers__num');
      if (num) num.textContent = String(index + 1);
      const remove = row.querySelector<HTMLButtonElement>('.layers__remove');
      if (remove) remove.setAttribute('aria-label', `Удалить слой ${index + 1}`);
    });
  };

  const makeRow = (row: LayerValue): HTMLElement => {
    const line = document.createElement('div');
    line.className = 'layers__row';

    const num = document.createElement('span');
    num.className = 'layers__num';

    const name = document.createElement('input');
    name.className = 'field__control layers__input layers__input--name';
    name.type = 'text';
    name.placeholder = 'Название слоя';
    name.value = row.name ?? '';
    name.dataset.layerField = 'name';

    const thickness = document.createElement('input');
    thickness.className = 'field__control layers__input';
    thickness.type = 'number';
    thickness.inputMode = 'decimal';
    thickness.min = '1';
    thickness.step = '1';
    thickness.value = String(row.thicknessMm);
    thickness.dataset.layerField = 'thicknessMm';

    const density = document.createElement('input');
    density.className = 'field__control layers__input';
    density.type = 'number';
    density.inputMode = 'decimal';
    density.min = '1';
    density.step = '50';
    density.value = String(row.densityKgM3);
    density.dataset.layerField = 'densityKgM3';

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'layers__remove';
    remove.textContent = '×';
    remove.title = 'Удалить слой';

    line.append(num, name, thickness, density, remove);
    return line;
  };

  const renderRows = (rows: readonly LayerValue[]): void => {
    body.replaceChildren(...rows.map((row) => makeRow(row)));
    updateNumbers();
  };

  renderRows(initial);

  add.addEventListener('click', () => {
    body.append(makeRow({ name: 'Новый слой', thicknessMm: 20, densityKgM3: 1800 }));
    updateNumbers();
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });

  body.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const remove = target.closest<HTMLButtonElement>('.layers__remove');
    if (!remove) return;
    remove.closest('.layers__row')?.remove();
    updateNumbers();
    element.dispatchEvent(new Event('input', { bubbles: true }));
  });

  element.append(head, body, add);

  const read = (): LayerValue[] => {
    const rows: LayerValue[] = [];
    for (const line of body.querySelectorAll<HTMLElement>('.layers__row')) {
      const nameInput = line.querySelector<HTMLInputElement>('[data-layer-field="name"]');
      const tInput = line.querySelector<HTMLInputElement>('[data-layer-field="thicknessMm"]');
      const dInput = line.querySelector<HTMLInputElement>('[data-layer-field="densityKgM3"]');
      const tRaw = tInput?.value ?? '';
      const dRaw = dInput?.value ?? '';
      const t = parseNumber(tRaw);
      const d = parseNumber(dRaw);
      rows.push({
        name: nameInput?.value ?? '',
        thicknessMm: t === null ? tRaw : t,
        densityKgM3: d === null ? dRaw : d,
      });
    }
    return rows;
  };

  const setValue = (rows: readonly LayerValue[]): void => {
    renderRows(rows);
  };

  const setDisabled = (disabled: boolean): void => {
    element.classList.toggle('layers--disabled', disabled);
    for (const input of element.querySelectorAll<HTMLInputElement>('input')) {
      input.disabled = disabled;
    }
    for (const button of element.querySelectorAll<HTMLButtonElement>('button')) {
      button.disabled = disabled;
    }
  };

  return { element, read, setValue, setDisabled };
}
