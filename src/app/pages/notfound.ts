/**
 * Страница «не найдено»: показывает адрес, по которому ничего нет,
 * и возвращает к списку расчётов.
 */

import { routeToHash } from '../router';

/**
 * Строит страницу «не найдено».
 * @param path запрошенный путь без решётки
 */
export function renderNotFound(path: string): HTMLElement {
  const root = document.createElement('div');
  root.className = 'page-head';

  const title = document.createElement('h1');
  title.className = 'page-head__title';
  title.textContent = 'Страница не найдена';

  const text = document.createElement('p');
  text.className = 'page-head__sub';
  text.textContent = 'Такого расчёта нет. Возможно, он ещё не добавлен или адрес изменился.';

  const code = document.createElement('p');
  code.className = 'empty';
  code.textContent = `Запрошено: ${path === '' ? '#/' : `#/${path}`}`;

  const back = document.createElement('a');
  back.className = 'button';
  back.href = routeToHash({ kind: 'home' });
  back.textContent = 'К списку расчётов';
  back.style.marginTop = '16px';

  root.append(title, text, code, back);
  return root;
}
