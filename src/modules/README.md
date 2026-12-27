# Модули расчётов

Один расчёт — один модуль. Модуль не знает про DOM: он принимает значения
параметров и возвращает структуру результата.

## Как добавить расчёт

1. Создать каталог `src/modules/<id-расчёта>/`.
2. Описать модуль в `module.ts` по контракту `CalcModule` из `src/core/types.ts`:

```ts
import type { CalcModule } from '../../core/types';

/** Прочность нормального сечения изгибаемого элемента по СП 63.13330. */
export const beamBending: CalcModule = {
  id: 'beam-bending',
  sectionId: 'rc',
  title: 'Балка: прочность нормального сечения',
  subtitle: 'Изгиб, прямоугольное сечение',
  standard: 'СП 63.13330.2018',
  description: '...',
  params: [
    { id: 'b', label: 'Ширина сечения b', unit: 'мм', kind: 'number', default: 300, min: 50, step: 10 },
  ],
  tolerancePercent: 0.5,
  compute(values) {
    // только числа и формулы; никаких document.*
    return { ok: true, groups: [], warnings: [], notes: [] };
  },
};
```

3. Зарегистрировать модуль в `src/modules/index.ts`:

```ts
export const MODULES: readonly CalcModule[] = [beamBending];
```

4. Написать тест `module.test.ts` рядом с модулем: эталон из норм или
   независимый ручной расчёт, допуск — в `tolerancePercent`.
5. Обновить сводную документацию: `npm run docs:summary`.

После этого расчёт появляется на главной странице сам, получает адрес
`#/calc/<id>`, страницу отчёта `#/report/<id>` и пересчёт: автоматический по
вводу или по кнопке «Рассчитать», если в модуле указано `manualCompute: true`.

Дополнительный блок под кнопкой «Рассчитать» описывается полями `extra`
(параметры и кнопка `extraFigures`), отдельные дополнительные результаты —
`extraChecks` и `extraCheck`. Полный контракт — `CalcModule` в `src/core/types.ts`.
