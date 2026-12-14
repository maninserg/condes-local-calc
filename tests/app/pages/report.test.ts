import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderReportPage } from '../../../src/app/pages/report';
import { sampleModule } from '../../fixtures/sample-module';

const VALUES = { a: 2, b: 3, mode: 'plain' };
const NOW = new Date(2026, 11, 14, 9, 30);

describe('renderReportPage', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'print', {
      value: vi.fn(),
      configurable: true,
      writable: true,
    });
  });

  it('оформляет шапку отчёта: название, стандарт, дата', () => {
    const page = renderReportPage({ module: sampleModule, values: VALUES, now: NOW });

    expect(page.querySelector('.report__title')?.textContent).toBe('Тестовый расчёт');
    expect(page.querySelector('.report__meta')?.textContent).toContain('ГОСТ 00000-2026');
    expect(page.querySelector('.report__meta')?.textContent).toContain('14.12.2026');
    expect(page.querySelector('.report__meta')?.textContent).toContain('sample');
  });

  it('выводит исходные данные с единицами измерения', () => {
    const page = renderReportPage({ module: sampleModule, values: VALUES, now: NOW });
    const inputsTable = page.querySelector('.report__section .rows');
    const rows = inputsTable?.querySelectorAll('tbody tr') ?? [];

    expect(rows).toHaveLength(sampleModule.params.length);
    expect(page.textContent).toContain('Длина a');
    expect(page.textContent).toContain('мм');
  });

  it('выводит результаты расчёта', () => {
    const page = renderReportPage({ module: sampleModule, values: VALUES, now: NOW });
    expect(page.querySelector('.card__value')?.textContent).toBe('6,0');
  });

  it('содержит поля для подписей и дату', () => {
    const page = renderReportPage({ module: sampleModule, values: VALUES, now: NOW });
    const signature = page.querySelector('.signature');

    expect(signature?.textContent).toContain('Исполнитель');
    expect(signature?.textContent).toContain('Проверил');
    expect(signature?.textContent).toContain('14.12.2026');
  });

  it('печатает документ по кнопке', () => {
    const page = renderReportPage({ module: sampleModule, values: VALUES, now: NOW });
    const button = page.querySelector<HTMLButtonElement>('.report__actions button');

    button?.click();

    expect(window.print).toHaveBeenCalledTimes(1);
  });

  it('возвращает к странице расчёта', () => {
    const page = renderReportPage({ module: sampleModule, values: VALUES, now: NOW });
    const back = page.querySelector<HTMLAnchorElement>('.report__actions a');
    expect(back?.getAttribute('href')).toBe('#/calc/sample');
  });

  it('отражает предупреждения модуля', () => {
    const page = renderReportPage({
      module: {
        ...sampleModule,
        compute: () => ({
          ok: false,
          groups: [],
          warnings: ['Процент армирования ниже минимального'],
          notes: [],
        }),
      },
      values: VALUES,
      now: NOW,
    });

    expect(page.querySelector('.notice')?.textContent).toContain('ниже минимального');
  });

  it('передаёт в отчёт значения, а не значения по умолчанию', () => {
    const page = renderReportPage({
      module: sampleModule,
      values: { a: 7, b: 4, mode: 'plain' },
      now: NOW,
    });

    expect(page.querySelector('.card__value')?.textContent).toBe('28,0');
  });
});
