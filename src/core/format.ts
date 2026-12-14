/**
 * Форматирование чисел и дат для вывода человеку.
 *
 * Единственное место в проекте, где число превращается в строку:
 * ядро расчёта возвращает числа, а вид определяет этот модуль.
 */

/** Неразрывный пробел: разделитель разрядов и единиц измерения. */
const NBSP = '\u00A0';

/** Прочерк для отсутствующего или недопустимого значения. */
const DASH = '—';

/**
 * Форматирует число по-русски: десятичная запятая, разряды через неразрывный пробел.
 * @param value число
 * @param digits число знаков после запятой
 */
export function fmtNumber(value: number, digits = 2): string {
  if (!Number.isFinite(value)) return DASH;
  const fixed = Math.abs(value).toFixed(digits);
  const dot = fixed.indexOf('.');
  const intRaw = dot === -1 ? fixed : fixed.slice(0, dot);
  const fracRaw = dot === -1 ? '' : fixed.slice(dot + 1);
  const grouped = intRaw.replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
  const sign = value < 0 ? '−' : '';
  return fracRaw === '' ? `${sign}${grouped}` : `${sign}${grouped},${fracRaw}`;
}

/**
 * Форматирует значение, которое может быть числом или готовой строкой.
 * @param value значение
 * @param digits знаков после запятой для чисел
 */
export function fmtValue(value: number | string, digits = 2): string {
  return typeof value === 'number' ? fmtNumber(value, digits) : value;
}

/**
 * Форматирует процент: число и знак «%».
 * @param value значение в процентах
 * @param digits знаков после запятой
 */
export function fmtPercent(value: number, digits = 1): string {
  return `${fmtNumber(value, digits)}${NBSP}%`;
}

/**
 * Разбирает введённую строку в число, понимая запятую как десятичный разделитель
 * и пробелы как разделители разрядов.
 * @param input строка из поля ввода
 * @returns число или null, если разобрать не удалось
 */
export function parseNumber(input: string): number | null {
  const cleaned = input.replace(/\s|\u00A0/g, '').replace(',', '.');
  if (cleaned === '' || cleaned === '-' || cleaned === '.') return null;
  const value = Number(cleaned);
  return Number.isFinite(value) ? value : null;
}

/**
 * Форматирует дату как ДД.ММ.ГГГГ.
 * @param date дата
 */
export function fmtDate(date: Date): string {
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  return `${day}.${month}.${date.getFullYear()}`;
}

/**
 * Форматирует дату и время как ДД.ММ.ГГГГ ЧЧ:ММ.
 * @param date дата
 */
export function fmtDateTime(date: Date): string {
  const hours = String(date.getHours()).padStart(2, '0');
  const minutes = String(date.getMinutes()).padStart(2, '0');
  return `${fmtDate(date)}${NBSP}${hours}:${minutes}`;
}
