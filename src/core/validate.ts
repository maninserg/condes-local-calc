/**
 * Проверка значений параметров перед расчётом.
 *
 * Валидация отделена от формы: она работает с данными, поэтому её можно
 * вызвать и из интерфейса, и из тестов, и из отчёта.
 */

import type { ParamDef, ParamValue, ParamValues } from './types';

/** Одна найденная ошибка ввода. */
export interface ValidationIssue {
  /** Идентификатор параметра, к которому относится ошибка. */
  readonly paramId: string;
  /** Текст ошибки для человека. */
  readonly message: string;
}

/** Итог проверки набора параметров. */
export interface ValidationResult {
  /** true — все значения допустимы. */
  readonly valid: boolean;
  /** Список ошибок; пуст, если всё в порядке. */
  readonly issues: readonly ValidationIssue[];
}

/** Читает число из значения поля (число или строка с запятой). */
function parseNum(raw: number | string | undefined): number {
  if (typeof raw === 'number') return raw;
  return Number(String(raw ?? '').replace(',', '.'));
}

/**
 * Проверяет одно значение по описанию параметра.
 * @param def описание параметра
 * @param raw значение из формы
 * @returns ошибка или null, если значение допустимо
 */
export function validateValue(def: ParamDef, raw: ParamValue): ValidationIssue | null {
  switch (def.kind) {
    case 'number': {
      if (typeof raw === 'string' && raw.trim() === '') {
        return { paramId: def.id, message: `«${def.label}»: введите число` };
      }
      const value = typeof raw === 'number' ? raw : Number(String(raw).replace(',', '.'));
      if (!Number.isFinite(value)) {
        return { paramId: def.id, message: `«${def.label}»: введите число` };
      }
      if (def.min !== undefined && value < def.min) {
        return { paramId: def.id, message: `«${def.label}»: не меньше ${def.min}` };
      }
      if (def.max !== undefined && value > def.max) {
        return { paramId: def.id, message: `«${def.label}»: не больше ${def.max}` };
      }
      return null;
    }
    case 'select': {
      const known = def.options?.some((option) => option.value === String(raw)) ?? false;
      return known ? null : { paramId: def.id, message: `«${def.label}»: выберите значение` };
    }
    case 'text': {
      return String(raw).trim() === ''
        ? { paramId: def.id, message: `«${def.label}»: поле не может быть пустым` }
        : null;
    }
    case 'file':
    case 'zip': {
      return String(raw).trim() === ''
        ? { paramId: def.id, message: `«${def.label}»: загрузите файл` }
        : null;
    }
    case 'layers': {
      if (!Array.isArray(raw)) {
        return { paramId: def.id, message: `«${def.label}»: список слоёв не задан` };
      }
      for (let i = 0; i < raw.length; i += 1) {
        const row = raw[i];
        if (!row || typeof row !== 'object') {
          return { paramId: def.id, message: `«${def.label}»: слой ${i + 1} некорректен` };
        }
        const thickness = parseNum(row.thicknessMm);
        const density = parseNum(row.densityKgM3);
        if (!Number.isFinite(thickness) || thickness <= 0) {
          return {
            paramId: def.id,
            message: `«${def.label}»: слой ${i + 1} — толщина должна быть положительной`,
          };
        }
        if (!Number.isFinite(density) || density <= 0) {
          return {
            paramId: def.id,
            message: `«${def.label}»: слой ${i + 1} — удельный вес должен быть положительным`,
          };
        }
      }
      return null;
    }
    default:
      return null;
  }
}

/**
 * Проверяет весь набор значений: отсутствующие параметры тоже считаются ошибкой.
 * @param params описания параметров модуля
 * @param values значения из формы
 */
export function validateValues(
  params: readonly ParamDef[],
  values: ParamValues,
): ValidationResult {
  const issues: ValidationIssue[] = [];

  for (const def of params) {
    const raw = values[def.id];
    if (raw === undefined) {
      issues.push({ paramId: def.id, message: `«${def.label}»: значение не задано` });
      continue;
    }
    const issue = validateValue(def, raw);
    if (issue) issues.push(issue);
  }

  return { valid: issues.length === 0, issues };
}

/**
 * Собирает ошибки в индекс «идентификатор параметра → сообщение»
 * для подсветки полей в форме.
 * @param result итог проверки
 */
export function issueIndex(result: ValidationResult): Record<string, string> {
  const index: Record<string, string> = {};
  for (const issue of result.issues) {
    if (!(issue.paramId in index)) index[issue.paramId] = issue.message;
  }
  return index;
}
