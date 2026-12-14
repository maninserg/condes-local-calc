import { describe, expect, it } from 'vitest';
import { Shell } from '../../src/app/shell';

describe('Shell', () => {
  const make = (): { root: HTMLDivElement; shell: Shell } => {
    const root = document.createElement('div');
    const shell = new Shell(root);
    return { root, shell };
  };

  it('строит шапку с логотипом и ссылкой на главную', () => {
    const { root } = make();
    const brand = root.querySelector<HTMLAnchorElement>('.brand');

    expect(root.querySelector('.header')).not.toBeNull();
    expect(brand?.getAttribute('href')).toBe('#/');
    expect(brand?.querySelector('img.logo')?.getAttribute('src')).toBe('./logo-variant1.png');
    expect(root.textContent).toContain('Локальные расчёты');
    expect(root.textContent).toContain('Строительное проектирование');
  });

  it('строит подвал с пояснением о локальном расчёте', () => {
    const { root } = make();
    expect(root.querySelector('.footer')?.textContent).toContain('данные не передаются');
  });

  it('выводит хлебные крошки с разделителями и текущей страницей', () => {
    const { root, shell } = make();
    shell.render(
      [
        { title: 'Главная', route: { kind: 'home' } },
        { title: 'Балка' },
      ],
      document.createElement('div'),
    );

    const crumbs = root.querySelector('.crumbs');
    expect(crumbs?.textContent).toContain('Главная');
    expect(crumbs?.textContent).toContain('/');
    expect(crumbs?.querySelector('a')?.getAttribute('href')).toBe('#/');
    expect(crumbs?.querySelector('[aria-current="page"]')?.textContent).toBe('Балка');
  });

  it('подменяет содержимое при повторном рендере', () => {
    const { root, shell } = make();

    const first = document.createElement('p');
    first.textContent = 'первая страница';
    shell.render([{ title: 'Главная' }], first);
    expect(root.querySelector('.main')?.textContent).toContain('первая страница');

    const second = document.createElement('p');
    second.textContent = 'вторая страница';
    shell.render([{ title: 'Главная' }], second);

    expect(root.querySelector('.main')?.textContent).toContain('вторая страница');
    expect(root.querySelector('.main')?.textContent).not.toContain('первая страница');
  });

  it('скрывает цепочку, если она пуста (главная)', () => {
    const { root, shell } = make();
    shell.render([], document.createElement('div'));

    const crumbs = root.querySelector<HTMLElement>('.crumbs');
    expect(crumbs?.hidden).toBe(true);
    expect(crumbs?.textContent).toBe('');
  });

  it('снова показывает цепочку на внутренней странице', () => {
    const { root, shell } = make();
    shell.render([], document.createElement('div'));
    shell.render([
      { title: 'Главная', route: { kind: 'home' } },
      { title: 'Расчёт' },
    ], document.createElement('div'));

    const crumbs = root.querySelector<HTMLElement>('.crumbs');
    expect(crumbs?.hidden).toBe(false);
    expect(crumbs?.textContent).toContain('Главная');
  });

  it('очищает контейнер при создании', () => {
    const root = document.createElement('div');
    root.innerHTML = '<span>мусор</span>';
    new Shell(root);

    expect(root.textContent).not.toContain('мусор');
    expect(root.classList.contains('shell')).toBe(true);
  });
});
