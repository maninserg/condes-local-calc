import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderCalcPage } from '../../../src/app/pages/calc';
import { sampleModule } from '../../fixtures/sample-module';
import { rebarSmear } from '../../../src/modules/rebar-smear/module';
import { ndmBending } from '../../../src/modules/ndm-bending/module';

/** Вводит значение в поле и сообщает странице об изменении. */
function type(page: HTMLElement, id: string, value: string): void {
  const input = page.querySelector<HTMLInputElement | HTMLSelectElement>(`#param-${id}`);
  if (!input) throw new Error(`не найдено поле ${id}`);
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('renderCalcPage', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('выводит заголовок, стандарт и бейджи', () => {
    const page = renderCalcPage({ module: sampleModule, sectionTitle: 'Железобетон' });

    expect(page.querySelector('.page-head__title')?.textContent).toBe('Тестовый расчёт');
    expect(page.querySelector('.badge--accent')?.textContent).toBe('ГОСТ 00000-2026');
    expect(page.textContent).toContain('Железобетон');
    expect(page.textContent).toContain('пересчёт автоматический');
  });

  it('строит поле на каждый параметр модуля', () => {
    const page = renderCalcPage({ module: sampleModule });

    expect(page.querySelectorAll('.field')).toHaveLength(3);
    expect(page.querySelector('#param-a')).not.toBeNull();
    expect(page.querySelector('#param-mode')).not.toBeNull();
  });

  it('сразу показывает результат по значениям по умолчанию', () => {
    const page = renderCalcPage({ module: sampleModule });

    expect(page.querySelector('.card__value')?.textContent).toBe('6,0');
    expect(page.querySelector('.results__status')?.textContent).toContain('Расчёт выполнен');
  });

  it('берёт ранее введённые значения, если они есть', () => {
    const page = renderCalcPage({
      module: sampleModule,
      initialValues: { a: 4, b: 5, mode: 'plain' },
    });

    expect(page.querySelector<HTMLInputElement>('#param-a')?.value).toBe('4');
    expect(page.querySelector('.card__value')?.textContent).toBe('20,0');
  });

  it('пересчитывает после изменения параметра с задержкой', () => {
    const page = renderCalcPage({ module: sampleModule });

    type(page, 'a', '10');
    expect(page.querySelector('.results__status')?.textContent).toContain('Пересчёт');

    vi.advanceTimersByTime(200);
    expect(page.querySelector('.card__value')?.textContent).toBe('30,0');
  });

  it('учитывает выбранный вариант списка', () => {
    const page = renderCalcPage({ module: sampleModule });

    type(page, 'mode', 'double');
    vi.advanceTimersByTime(200);

    expect(page.querySelector('.card__value')?.textContent).toBe('12,0');
  });

  it('показывает ошибки ввода и не считает', () => {
    const page = renderCalcPage({ module: sampleModule });

    type(page, 'a', '-5');
    vi.advanceTimersByTime(200);

    expect(page.querySelector('.notice--error')).not.toBeNull();
    expect(page.textContent).toContain('не меньше 0');
    expect(page.querySelector('.field--error')).not.toBeNull();
    expect(page.querySelector('.results__status')?.textContent).toContain('Проверьте');
  });

  it('возвращает расчёт, когда ошибку исправили', () => {
    const page = renderCalcPage({ module: sampleModule });

    type(page, 'a', '-5');
    vi.advanceTimersByTime(200);
    type(page, 'a', '5');
    vi.advanceTimersByTime(200);

    expect(page.querySelector('.notice--error')).toBeNull();
    expect(page.querySelector('.card__value')?.textContent).toBe('15,0');
  });

  it('ведёт на страницу отчёта этого модуля', () => {
    const page = renderCalcPage({ module: sampleModule });
    const link = page.querySelector<HTMLAnchorElement>('.toolbar a.button');

    expect(link?.getAttribute('href')).toBe('#/report/sample');
  });

  it('показывает предупреждения расчёта', () => {
    const page = renderCalcPage({
      module: {
        ...sampleModule,
        compute: () => ({
          ok: false,
          groups: [],
          warnings: ['Сечение переармировано'],
          notes: [],
        }),
      },
    });

    expect(page.querySelector('.notice')?.textContent).toBe('Сечение переармировано');
    expect(page.querySelector('.results__status')?.textContent).toContain('с замечаниями');
  });

  it('не падает, если модуль бросает исключение', () => {
    const page = renderCalcPage({
      module: {
        ...sampleModule,
        compute: () => {
          throw new Error('нет данных');
        },
      },
    });

    expect(page.querySelector('.notice--error')?.textContent).toContain('нет данных');
    expect(page.querySelector('.results__status')?.textContent).toContain('Ошибка');
  });
});

describe('renderCalcPage с модулем размазывания', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const initial = { l1: 1, l2: 0.5, l3: 0.5, a1: 3, a2: 2, a3: 2 };

  it('обнуляет и блокирует площадь, когда длина обнулена', () => {
    const page = renderCalcPage({ module: rebarSmear, initialValues: initial });
    const area = page.querySelector<HTMLInputElement>('#param-a1');

    expect(area?.value).toBe('3');
    expect(area?.disabled).toBe(false);

    type(page, 'l1', '0');
    vi.advanceTimersByTime(200);

    expect(area?.value).toBe('0');
    expect(area?.disabled).toBe(true);
    // (0,5·2 + 0,5·2) / 1 = 2
    expect(page.querySelector('.card__value')?.textContent).toBe('2,00');
  });

  it('разблокирует поле, когда длину вернули', () => {
    const page = renderCalcPage({ module: rebarSmear, initialValues: initial });
    const area = page.querySelector<HTMLInputElement>('#param-a1');

    type(page, 'l1', '0');
    vi.advanceTimersByTime(200);
    type(page, 'l1', '1');
    vi.advanceTimersByTime(200);

    expect(area?.disabled).toBe(false);
    expect(area?.value).toBe('0');
  });

  it('считает для одного элемента', () => {
    const page = renderCalcPage({
      module: rebarSmear,
      initialValues: { l1: 2, l2: 0, l3: 0, a1: 2.5, a2: 0, a3: 0 },
    });

    expect(page.querySelector('.card__value')?.textContent).toBe('2,50');
    expect(page.textContent).toContain('1 из 3');
  });

  it('показывает ошибку, когда все длины нулевые', () => {
    const page = renderCalcPage({
      module: rebarSmear,
      initialValues: { l1: 0, l2: 0, l3: 0, a1: 0, a2: 0, a3: 0 },
    });

    expect(page.querySelector('.notice--error')?.textContent).toContain('нечего осреднять');
  });
});

describe('renderCalcPage: производные поля площадей в НДМ', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('площадь растянутой арматуры 3Ø20 — 942,6 мм², поле заблокировано', () => {
    const page = renderCalcPage({ module: ndmBending });
    const area = page.querySelector<HTMLInputElement>('#param-asArea');

    expect(area?.value).toBe('942.6');
    expect(area?.disabled).toBe(true);
    expect(page.querySelectorAll('.field--derived')).toHaveLength(2);
  });

  it('площадь пересчитывается при изменении количества стержней', () => {
    const page = renderCalcPage({ module: ndmBending });
    const area = page.querySelector<HTMLInputElement>('#param-asArea');

    type(page, 'asN', '5');
    vi.advanceTimersByTime(200);

    expect(area?.value).toBe('1571');
    expect(area?.disabled).toBe(true);
  });

  it('площадь пересчитывается при изменении диаметра', () => {
    const page = renderCalcPage({ module: ndmBending });
    const area = page.querySelector<HTMLInputElement>('#param-asArea');

    type(page, 'asD', '16');
    vi.advanceTimersByTime(200);
    // 3 · 2,011 см² = 6,033 см² = 603,3 мм²
    expect(area?.value).toBe('603.3');
  });

  it('сжатая арматура: 0 стержней — 0, затем 2Ø12 — 226,2 мм²', () => {
    const page = renderCalcPage({ module: ndmBending });
    const topArea = page.querySelector<HTMLInputElement>('#param-asTopArea');

    expect(topArea?.value).toBe('0');

    type(page, 'asTopN', '2');
    vi.advanceTimersByTime(200);

    expect(topArea?.value).toBe('226.2');
  });
});
