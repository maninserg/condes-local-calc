import { describe, expect, it } from 'vitest';
import { renderNotFound } from '../../../src/app/pages/notfound';

describe('renderNotFound', () => {
  it('сообщает, что страницы нет', () => {
    const page = renderNotFound('calc/unknown');
    expect(page.querySelector('.page-head__title')?.textContent).toBe('Страница не найдена');
  });

  it('показывает запрошенный адрес', () => {
    const page = renderNotFound('calc/unknown');
    expect(page.textContent).toContain('#/calc/unknown');
  });

  it('ведёт обратно к списку расчётов', () => {
    const page = renderNotFound('calc/unknown');
    const link = page.querySelector<HTMLAnchorElement>('a.button');
    expect(link?.getAttribute('href')).toBe('#/');
  });

  it('корректно показывает пустой путь', () => {
    const page = renderNotFound('');
    expect(page.textContent).toContain('Запрошено: #/');
  });
});
