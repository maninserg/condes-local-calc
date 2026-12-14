/**
 * Точка входа: собирает реестр, каркас и маршрутизатор, рисует нужную страницу.
 *
 * Здесь только связывание частей — вся логика лежит в core/, app/ и ui/.
 */

import './ui/styles.css';

import { Router, type Route } from './app/router';
import { Shell } from './app/shell';
import { loadValues } from './app/state';
import { renderCalcPage } from './app/pages/calc';
import { renderHome } from './app/pages/home';
import { renderNotFound } from './app/pages/notfound';
import { renderReportPage } from './app/pages/report';
import { defaultValueMap } from './core/defaults';
import { createRegistry } from './modules/index';

const APP_TITLE = 'Локальные расчёты — строительное проектирование';

const root = document.querySelector<HTMLElement>('#root');
if (!root) throw new Error('Не найден корневой элемент #root');

const registry = createRegistry();
const shell = new Shell(root);
const router = new Router();

/**
 * Рисует страницу по маршруту.
 * @param route текущий маршрут
 */
function render(route: Route): void {
  switch (route.kind) {
    case 'home': {
      document.title = APP_TITLE;
      shell.render([{ title: 'Главная' }], renderHome(registry));
      break;
    }

    case 'calc': {
      const module = registry.module(route.id);
      if (!module) {
        document.title = 'Расчёт не найден — Локальные расчёты';
        shell.render(
          [{ title: 'Главная', route: { kind: 'home' } }, { title: 'Не найдено' }],
          renderNotFound(`calc/${route.id}`),
        );
        break;
      }

      const section = registry.section(module.sectionId);
      document.title = `${module.title} — Локальные расчёты`;
      shell.render(
        [
          { title: 'Главная', route: { kind: 'home' } },
          { title: section ? section.title : 'Расчёты' },
          { title: module.title },
        ],
        renderCalcPage({
          module,
          sectionTitle: section ? section.title : undefined,
          initialValues: loadValues(module.id),
        }),
      );
      break;
    }

    case 'report': {
      const module = registry.module(route.id);
      if (!module) {
        document.title = 'Отчёт не найден — Локальные расчёты';
        shell.render(
          [{ title: 'Главная', route: { kind: 'home' } }, { title: 'Не найдено' }],
          renderNotFound(`report/${route.id}`),
        );
        break;
      }

      const section = registry.section(module.sectionId);
      document.title = `Отчёт: ${module.title} — Локальные расчёты`;
      shell.render(
        [
          { title: 'Главная', route: { kind: 'home' } },
          { title: module.title, route: { kind: 'calc', id: module.id } },
          { title: 'Отчёт' },
        ],
        renderReportPage({
          module,
          values: loadValues(module.id) ?? defaultValueMap(module.params),
          sectionTitle: section ? section.title : undefined,
        }),
      );
      break;
    }

    case 'notfound': {
      document.title = 'Страница не найдена — Локальные расчёты';
      shell.render(
        [{ title: 'Главная', route: { kind: 'home' } }, { title: 'Не найдено' }],
        renderNotFound(route.path),
      );
      break;
    }
  }

  if (typeof window.scrollTo === 'function') window.scrollTo(0, 0);
}

router.start(render);
