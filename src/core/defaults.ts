/**
 * Значения по умолчанию для параметров модуля.
 *
 * Нужны, чтобы расчёт открывался сразу с осмысленными исходными данными,
 * а отчёт можно было построить даже если форму никто не открывал.
 */

import type { ParamDef, ParamValues } from './types';

/**
 * Собирает набор значений по умолчанию из описаний параметров.
 * @param params описания параметров модуля
 */
export function defaultValueMap(params: readonly ParamDef[]): ParamValues {
  const values: ParamValues = {};
  for (const param of params) values[param.id] = param.default;
  return values;
}
