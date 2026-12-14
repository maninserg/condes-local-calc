/**
 * Каркас страницы: шапка с логотипом, хлебные крошки, основная область и подвал.
 *
 * Каркас создаётся один раз, а при переходе меняются только крошки и содержимое —
 * поэтому шапка не мигает и сайт ощущается мгновенным.
 */

import { logoMarkup } from '../ui/logo';
import { routeToHash, type Route } from './router';

/** Элемент навигационной цепочки. */
export interface Crumb {
  /** Подпись. */
  readonly title: string;
  /** Куда ведёт; если не задано — элемент считается текущей страницей. */
  readonly route?: Route;
}

/** Каркас приложения. */
export class Shell {
  private readonly crumbsBar: HTMLElement;
  private readonly main: HTMLElement;

  /**
   * Создаёт каркас внутри переданного контейнера.
   * @param root корневой элемент страницы
   */
  constructor(root: HTMLElement) {
    root.className = 'shell';
    root.replaceChildren();

    const header = document.createElement('header');
    header.className = 'header';

    const brand = document.createElement('a');
    brand.className = 'brand';
    brand.href = routeToHash({ kind: 'home' });
    brand.innerHTML = logoMarkup({ size: 40 });

    const brandText = document.createElement('span');
    brandText.className = 'brand__text';
    const brandTitle = document.createElement('span');
    brandTitle.className = 'brand__title';
    brandTitle.textContent = 'Локальные расчёты';
    const brandNote = document.createElement('span');
    brandNote.className = 'brand__note';
    brandNote.textContent = 'Строительное проектирование';
    brandText.append(brandTitle, brandNote);
    brand.append(brandText);

    const spacer = document.createElement('div');
    spacer.className = 'header__spacer';

    const meta = document.createElement('div');
    meta.className = 'header__meta';
    meta.textContent = 'СП · ГОСТ · расчёт в браузере';

    header.append(brand, spacer, meta);

    this.crumbsBar = document.createElement('nav');
    this.crumbsBar.className = 'crumbs';
    this.crumbsBar.setAttribute('aria-label', 'Навигационная цепочка');

    this.main = document.createElement('main');
    this.main.className = 'main';

    const footer = document.createElement('footer');
    footer.className = 'footer';
    footer.innerHTML =
      `<span>© ${new Date().getFullYear()} · Локальные расчёты</span>` +
      '<span>Расчёт выполняется в браузере: данные не передаются и не сохраняются на сервере</span>';

    root.append(header, this.crumbsBar, this.main, footer);
  }

  /**
   * Показывает страницу.
   * @param crumbs навигационная цепочка
   * @param content содержимое основной области
   */
  render(crumbs: readonly Crumb[], content: HTMLElement): void {
    this.renderCrumbs(crumbs);
    this.main.replaceChildren(content);
  }

  /** Возвращает основную область (для тестов и особых случаев). */
  mainElement(): HTMLElement {
    return this.main;
  }

  /**
   * Перерисовывает хлебные крошки.
   * @param crumbs элементы цепочки
   */
  private renderCrumbs(crumbs: readonly Crumb[]): void {
    this.crumbsBar.replaceChildren();

    // На главной цепочка из одного звена бессмысленна — не показываем её вообще.
    if (crumbs.length === 0) {
      this.crumbsBar.hidden = true;
      return;
    }
    this.crumbsBar.hidden = false;

    crumbs.forEach((crumb, index) => {
      if (index > 0) {
        const sep = document.createElement('span');
        sep.className = 'crumbs__sep';
        sep.textContent = '/';
        this.crumbsBar.append(sep);
      }

      if (crumb.route) {
        const link = document.createElement('a');
        link.href = routeToHash(crumb.route);
        link.textContent = crumb.title;
        this.crumbsBar.append(link);
      } else {
        const current = document.createElement('span');
        current.textContent = crumb.title;
        current.setAttribute('aria-current', 'page');
        this.crumbsBar.append(current);
      }
    });
  }
}
