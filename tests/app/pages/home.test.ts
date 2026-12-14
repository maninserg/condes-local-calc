import { describe, expect, it } from 'vitest';
import { CalcRegistry } from '../../../src/core/registry';
import { SECTIONS } from '../../../src/core/sections';
import { renderHome } from '../../../src/app/pages/home';
import { sampleModule } from '../../fixtures/sample-module';

/** Реестр без модулей: только разделы. */
function emptyRegistry(): CalcRegistry {
  const registry = new CalcRegistry();
  for (const section of SECTIONS) registry.registerSection(section);
  return registry;
}

describe('renderHome', () => {
  it('показывает логотип и большую иллюстрацию из варианта 1', () => {
    const page = renderHome(emptyRegistry());

    const hero = page.querySelector('.hero');
    expect(hero).not.toBeNull();
    expect(hero?.querySelector('.hero__mark img.logo')?.getAttribute('src')).toBe('./logo-variant1.png');

    const picture = hero?.querySelector<HTMLImageElement>('.hero__image');
    expect(picture?.getAttribute('src')).toBe('./hero-variant1.png');
    expect(picture?.getAttribute('alt')).toContain('Σ');
  });

  it('не показывает кнопок в герое: список расчётов сразу под картинкой', () => {
    const page = renderHome(emptyRegistry());

    expect(page.querySelector('.hero__actions')).toBeNull();
    expect(page.querySelector('.hero a.button')).toBeNull();
    expect(page.querySelector('.hero')?.textContent).not.toContain('Список расчётов');
  });

  it('не упоминает в герое сервер и регистрацию', () => {
    const page = renderHome(emptyRegistry());
    const lead = page.querySelector('.hero__lead')?.textContent ?? '';

    expect(lead).toContain('Инженерные расчёты');
    expect(lead).not.toContain('браузере');
    expect(lead).not.toContain('регистрац');
    expect(lead).not.toContain('сервер');
  });

  it('выводит заголовок и подзаголовок проекта', () => {
    const page = renderHome(emptyRegistry());
    expect(page.querySelector('.hero__title')?.textContent).toBe('Локальные расчёты');
    expect(page.querySelector('.hero__subtitle')?.textContent).toBe('Строительное проектирование');
  });

  it('строит список разделов из реестра', () => {
    const page = renderHome(emptyRegistry());
    const sections = page.querySelectorAll('[data-section-id]');

    expect(sections).toHaveLength(SECTIONS.length);
    expect(page.textContent).toContain('Железобетонные конструкции');
    expect(page.textContent).toContain('Стальные конструкции');
  });

  it('показывает счётчик модулей', () => {
    const page = renderHome(emptyRegistry());
    expect(page.querySelector('.sections__count')?.textContent).toBe('модулей: 0');
  });

  it('помечает разделы без расчётов', () => {
    const page = renderHome(emptyRegistry());
    expect(page.querySelectorAll('.empty')).toHaveLength(SECTIONS.length);
    expect(page.textContent).toContain('в разработке');
  });

  it('выводит модуль карточкой со ссылкой на свой расчёт', () => {
    const registry = emptyRegistry();
    registry.register(sampleModule);

    const page = renderHome(registry);
    const card = page.querySelector<HTMLAnchorElement>('.calc-card[href="#/calc/sample"]');

    expect(card).not.toBeNull();
    expect(card?.textContent).toContain('Тестовый расчёт');
    expect(card?.textContent).toContain('ГОСТ 00000-2026');
    expect(page.querySelector('.sections__count')?.textContent).toBe('модулей: 1');
  });

  it('не оставляет пустую пометку в разделе с расчётом', () => {
    const registry = emptyRegistry();
    registry.register(sampleModule);

    const page = renderHome(registry);
    const rcSection = page.querySelector('[data-section-id="rc"]');
    const steelSection = page.querySelector('[data-section-id="steel"]');

    expect(rcSection?.querySelector('.empty')).toBeNull();
    expect(steelSection?.querySelector('.empty')).not.toBeNull();
  });

  it('объясняет принципы работы сайта', () => {
    const page = renderHome(emptyRegistry());
    const intro = page.querySelector('#intro');
    expect(intro?.textContent).toContain('Автономно');
    expect(intro?.textContent).toContain('Проверяемо');
    expect(intro?.textContent).toContain('Модульно');
  });
});
