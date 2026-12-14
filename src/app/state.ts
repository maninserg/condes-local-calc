/**
 * Память о введённых значениях.
 *
 * Нужна, чтобы страница отчёта знала исходные данные расчёта: значения
 * хранятся в памяти вкладки и никуда не отправляются.
 */

import type { ParamValues } from '../core/types';

/** Последние введённые значения по идентификатору модуля. */
const store = new Map<string, ParamValues>();

/**
 * Запоминает значения параметров модуля.
 * @param moduleId идентификатор модуля
 * @param values значения из формы
 */
export function saveValues(moduleId: string, values: ParamValues): void {
  store.set(moduleId, { ...values });
}

/**
 * Возвращает последние значения модуля.
 * @param moduleId идентификатор модуля
 * @returns копия значений или undefined, если их ещё не было
 */
export function loadValues(moduleId: string): ParamValues | undefined {
  const saved = store.get(moduleId);
  return saved ? { ...saved } : undefined;
}

/** Очищает память значений (используется в тестах). */
export function clearValues(): void {
  store.clear();
}
