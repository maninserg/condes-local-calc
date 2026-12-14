/**
 * Тестовый модуль: проверяет каркас (страницы, форму, отчёт) без реальных расчётов.
 * В реестр сайта не регистрируется.
 */

import type { CalcModule } from '../../src/core/types';

/** Расчёт-заглушка: произведение двух чисел. */
export const sampleModule: CalcModule = {
  id: 'sample',
  sectionId: 'rc',
  title: 'Тестовый расчёт',
  subtitle: 'Произведение двух чисел',
  standard: 'ГОСТ 00000-2026',
  description: 'Используется только в тестах для проверки каркаса.',
  tolerancePercent: 2,
  params: [
    { id: 'a', label: 'Длина a', unit: 'мм', kind: 'number', default: 2, min: 0 },
    { id: 'b', label: 'Ширина b', unit: 'мм', kind: 'number', default: 3, min: 0 },
    { id: 'mode', label: 'Режим', kind: 'select', default: 'plain', options: [
      { value: 'plain', label: 'Обычный' },
      { value: 'double', label: 'Двойной' },
    ] },
  ],
  compute(values) {
    const a = Number(values.a);
    const b = Number(values.b);
    const double = values.mode === 'double';
    const product = double ? a * b * 2 : a * b;
    return {
      ok: true,
      warnings: [],
      notes: ['Тестовый модуль: формула намеренно простая.'],
      groups: [
        {
          title: 'Результат',
          rows: [
            { label: 'Площадь', value: product, unit: 'мм²', formula: 'a·b', emphasis: true },
            { label: 'Длина a', value: a, unit: 'мм' },
            { label: 'Ширина b', value: b, unit: 'мм' },
          ],
        },
      ],
    };
  },
};
