/**
 * Маршрутизация по hash: работает без сервера и без перезагрузки страницы,
 * поэтому сайт остаётся автономным статическим файлом.
 *
 * Разбор адреса вынесен в чистую функцию — её проверяют тестами без DOM.
 */

/** Маршрут сайта. */
export type Route =
  | { readonly kind: 'home' }
  | { readonly kind: 'calc'; readonly id: string }
  | { readonly kind: 'report'; readonly id: string }
  | { readonly kind: 'notfound'; readonly path: string };

/**
 * Разбирает hash в маршрут.
 * @param hash строка вида `#/calc/beam-bending`
 */
export function parseRoute(hash: string): Route {
  const clean = hash.replace(/^#/, '').trim();
  if (clean === '' || clean === '/') return { kind: 'home' };

  const parts = clean.split('/').filter((part) => part.length > 0);
  const head = parts[0];
  const id = parts[1];

  if (head === 'calc' && id !== undefined) return { kind: 'calc', id: decodeURIComponent(id) };
  if (head === 'report' && id !== undefined) return { kind: 'report', id: decodeURIComponent(id) };
  return { kind: 'notfound', path: clean.replace(/^\/+/, '') };
}

/**
 * Преобразует маршрут в hash для ссылок.
 * @param route маршрут
 */
export function routeToHash(route: Route): string {
  switch (route.kind) {
    case 'home':
      return '#/';
    case 'calc':
      return `#/calc/${encodeURIComponent(route.id)}`;
    case 'report':
      return `#/report/${encodeURIComponent(route.id)}`;
    case 'notfound':
      return `#/${route.path}`;
  }
}

/** Переключатель страниц по изменению hash. */
export class Router {
  private readonly win: Window;
  private handler: ((route: Route) => void) | null = null;

  /**
   * @param win окно браузера (подменяется в тестах)
   */
  constructor(win: Window = window) {
    this.win = win;
  }

  /**
   * Подписывается на изменение адреса и сразу вызывает обработчик.
   * @param handler что делать с новым маршрутом
   */
  start(handler: (route: Route) => void): void {
    this.handler = handler;
    this.win.addEventListener('hashchange', this.onHashChange);
    this.dispatch();
  }

  /** Отписывается от событий браузера. */
  stop(): void {
    this.win.removeEventListener('hashchange', this.onHashChange);
    this.handler = null;
  }

  /**
   * Переходит по маршруту.
   * @param route целевой маршрут
   */
  navigate(route: Route): void {
    this.win.location.hash = routeToHash(route);
  }

  /** Текущий маршрут по адресу страницы. */
  current(): Route {
    return parseRoute(this.win.location.hash);
  }

  /** Обработчик события `hashchange`. */
  private readonly onHashChange = (): void => {
    this.dispatch();
  };

  /** Вызывает обработчик с текущим маршрутом. */
  private dispatch(): void {
    if (this.handler) this.handler(this.current());
  }
}
