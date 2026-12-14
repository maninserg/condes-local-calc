/**
 * Главная страница: логотип, большая иллюстрация и список расчётов по разделам.
 *
 * Список строится из реестра: новый модуль появляется на главной сам,
 * без правок разметки.
 */

import type { CalcRegistry } from '../../core/registry';
import { fmtNumber } from '../../core/format';
import { logoMarkup } from '../../ui/logo';
import { routeToHash } from '../router';

/**
 * Строит содержимое главной страницы.
 * @param registry реестр разделов и модулей
 */
export function renderHome(registry: CalcRegistry): HTMLElement {
  const root = document.createElement('div');

  const hero = document.createElement('section');
  hero.className = 'hero';

  const text = document.createElement('div');
  text.className = 'hero__text';

  const mark = document.createElement('div');
  mark.className = 'hero__mark';
  mark.innerHTML = logoMarkup({ size: 64 });

  const title = document.createElement('h1');
  title.className = 'hero__title';
  title.textContent = 'Локальные расчёты';

  const subtitle = document.createElement('p');
  subtitle.className = 'hero__subtitle';
  subtitle.textContent = 'Строительное проектирование';

  const lead = document.createElement('p');
  lead.className = 'hero__lead';
  lead.textContent =
    'Инженерные расчёты конструкций по действующим нормам: прочность, устойчивость, ' +
    'нагрузки и основания. Всё считается в браузере — без сервера, без регистрации ' +
    'и без передачи исходных данных.';

  const actions = document.createElement('div');
  actions.className = 'hero__actions';

  const toSections = document.createElement('a');
  toSections.className = 'button';
  toSections.href = '#sections';
  toSections.textContent = 'Список расчётов';

  const about = document.createElement('a');
  about.className = 'button button--ghost';
  about.href = '#intro';
  about.textContent = 'Как это работает';

  actions.append(toSections, about);
  text.append(mark, title, subtitle, lead, actions);

  const art = document.createElement('div');
  art.className = 'hero__art';

  const picture = document.createElement('img');
  picture.className = 'hero__image';
  picture.src = './hero-variant1.png';
  picture.width = 680;
  picture.height = 496;
  picture.alt =
    'Логотип «Локальные расчёты»: башенный кран, каркас здания и знак суммы Σ';
  art.append(picture);

  hero.append(text, art);
  root.append(hero);

  const intro = document.createElement('section');
  intro.id = 'intro';
  intro.className = 'sections';
  intro.append(renderIntro());
  root.append(intro);

  const sections = document.createElement('section');
  sections.id = 'sections';
  sections.className = 'sections';

  const head = document.createElement('div');
  head.className = 'sections__head';

  const headTitle = document.createElement('h2');
  headTitle.className = 'sections__title';
  headTitle.textContent = 'Разделы расчётов';

  const count = document.createElement('span');
  count.className = 'sections__count';
  count.textContent = `модулей: ${fmtNumber(registry.size, 0)}`;

  head.append(headTitle, count);
  sections.append(head);

  for (const section of registry.sections()) {
    const card = document.createElement('article');
    card.className = 'section';
    card.dataset.sectionId = section.id;

    const sectionHead = document.createElement('div');
    sectionHead.className = 'section__head';

    const num = document.createElement('span');
    num.className = 'section__num';
    num.textContent = String(section.order / 10).padStart(2, '0');

    const sectionTitle = document.createElement('h3');
    sectionTitle.className = 'section__title';
    sectionTitle.textContent = section.title;

    const description = document.createElement('p');
    description.className = 'section__desc';
    description.textContent = section.description;

    sectionHead.append(num, sectionTitle, description);

    const body = document.createElement('div');
    body.className = 'section__body';

    const modules = registry.modulesOf(section.id);
    if (modules.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent =
        'Расчёты раздела в разработке. Каждый расчёт добавляется отдельным модулем.';
      body.append(empty);
    } else {
      const list = document.createElement('div');
      list.className = 'calc-list';
      for (const module of modules) {
        const link = document.createElement('a');
        link.className = 'calc-card';
        link.href = routeToHash({ kind: 'calc', id: module.id });

        const moduleTitle = document.createElement('div');
        moduleTitle.className = 'calc-card__title';
        moduleTitle.textContent = module.title;

        const meta = document.createElement('div');
        meta.className = 'calc-card__meta';
        meta.textContent = module.standard;

        link.append(moduleTitle, meta);
        list.append(link);
      }
      body.append(list);
    }

    card.append(sectionHead, body);
    sections.append(card);
  }

  root.append(sections);
  return root;
}

/**
 * Пояснение «как это работает»: три коротких правила проекта.
 */
function renderIntro(): HTMLElement {
  const block = document.createElement('article');
  block.className = 'section';

  const head = document.createElement('div');
  head.className = 'section__head';

  const title = document.createElement('h2');
  title.className = 'section__title';
  title.textContent = 'Как это работает';

  const desc = document.createElement('p');
  desc.className = 'section__desc';
  desc.textContent =
    'Расчёт пересчитывается сам при изменении любого параметра, ' +
    'подробный отчёт печатается в PDF кнопкой на странице отчёта.';

  head.append(title, desc);

  const body = document.createElement('div');
  body.className = 'section__body';

  const cards = document.createElement('div');
  cards.className = 'calc-list';

  const steps: ReadonlyArray<readonly [string, string]> = [
    ['Автономно', 'Сайт — статические файлы. Он работает без интернета и не отправляет данные.'],
    ['Проверяемо', 'Каждая формула ссылается на пункт норм, каждый модуль покрыт тестами.'],
    ['Модульно', 'Новый расчёт — отдельный модуль со своим описанием, формой и отчётом.'],
  ];

  for (const [stepTitle, stepText] of steps) {
    const card = document.createElement('div');
    card.className = 'calc-card';

    const cardTitle = document.createElement('div');
    cardTitle.className = 'calc-card__title';
    cardTitle.textContent = stepTitle;

    const cardText = document.createElement('div');
    cardText.className = 'calc-card__meta';
    cardText.style.fontFamily = 'inherit';
    cardText.textContent = stepText;

    card.append(cardTitle, cardText);
    cards.append(card);
  }

  body.append(cards);
  block.append(head, body);
  return block;
}
