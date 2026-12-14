/**
 * Сортамент арматурных стержней: номинальный диаметр и площадь поперечного сечения.
 *
 * Источник: ГОСТ 34028-2016 «Прокат арматурный для железобетонных конструкций»
 * (выдержка из базы знаний My_Work_Knowledge, tools/data/sortament.csv,
 * standard = ГОСТ 34028-2016, area_cm2).
 *
 * Площадь одного стержня дана в см² и совпадает с π·d²/4:
 * Ø20 → 3,142 см² (314,2 мм²), Ø32 → 8,043 см² (804,3 мм²).
 */

/** Один размер стержня из сортамента. */
export interface BarSize {
  /** Номинальный диаметр d, мм. */
  readonly d: number;
  /** Площадь поперечного сечения одного стержня, см². */
  readonly areaCm2: number;
}

/** Диаметры арматурных стержней по ГОСТ 34028-2016, применяемые как рабочая арматура. */
export const BAR_SIZES: readonly BarSize[] = [
  { d: 6, areaCm2: 0.283 },
  { d: 8, areaCm2: 0.503 },
  { d: 10, areaCm2: 0.785 },
  { d: 12, areaCm2: 1.131 },
  { d: 14, areaCm2: 1.539 },
  { d: 16, areaCm2: 2.011 },
  { d: 18, areaCm2: 2.545 },
  { d: 20, areaCm2: 3.142 },
  { d: 22, areaCm2: 3.801 },
  { d: 25, areaCm2: 4.909 },
  { d: 28, areaCm2: 6.158 },
  { d: 32, areaCm2: 8.043 },
  { d: 36, areaCm2: 10.179 },
  { d: 40, areaCm2: 12.566 },
];

/**
 * Площадь одного стержня заданного диаметра по сортаменту.
 * @param d номинальный диаметр, мм
 * @returns площадь, см², или undefined, если диаметра нет в сортаменте
 */
export function barAreaCm2(d: number): number | undefined {
  return BAR_SIZES.find((size) => size.d === d)?.areaCm2;
}

/**
 * Суммарная площадь n стержней заданного диаметра, см².
 * @param d номинальный диаметр, мм
 * @param n количество стержней
 * @returns площадь, см²; NaN, если диаметра нет в сортаменте
 */
export function barsAreaCm2(d: number, n: number): number {
  const area = barAreaCm2(d);
  if (area === undefined) return Number.NaN;
  return area * n;
}
