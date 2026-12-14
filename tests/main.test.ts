/**
 * Дымовой тест точки входа: проверяет, что приложение монтируется,
 * переключает страницы по адресу и отдаёт «не найдено» на неизвестный расчёт.
 */

import { beforeAll, describe, expect, it } from 'vitest';

describe('main', () => {
  beforeAll(async () => {
    document.body.innerHTML = '<div id="root"></div>';
    window.location.hash = '#/';
    await import('../src/main');
  });

  it('монтирует главную страницу со списком расчётов', () => {
    const root = document.querySelector('#root');
    expect(root?.classList.contains('shell')).toBe(true);
    expect(root?.querySelector('.header')).not.toBeNull();
    expect(root?.querySelector('.hero__title')?.textContent).toBe('Локальные расчёты');
    expect(root?.querySelector('.sections__count')?.textContent).toBe('модулей: 0');
  });

  it('не показывает крошку «Главная» на главной', () => {
    const crumbs = document.querySelector<HTMLElement>('.crumbs');
    expect(crumbs?.hidden).toBe(true);
    expect(crumbs?.textContent).toBe('');
  });

  it('открывает страницу отчёта по адресу', () => {
    window.location.hash = '#/report/unknown';
    window.dispatchEvent(new Event('hashchange'));

    expect(document.querySelector('.page-head__title')?.textContent).toBe('Страница не найдена');
  });

  it('показывает «не найдено» для неизвестного расчёта', () => {
    window.location.hash = '#/calc/unknown';
    window.dispatchEvent(new Event('hashchange'));

    expect(document.querySelector('.page-head__title')?.textContent).toBe('Страница не найдена');
    expect(document.querySelector('.empty')?.textContent).toContain('#/calc/unknown');
  });

  it('возвращается на главную', () => {
    window.location.hash = '#/';
    window.dispatchEvent(new Event('hashchange'));

    expect(document.querySelector('.hero__title')?.textContent).toBe('Локальные расчёты');
  });
});
