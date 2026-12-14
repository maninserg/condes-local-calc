import { describe, expect, it, vi } from 'vitest';
import { Router, parseRoute, routeToHash, type Route } from '../../src/app/router';

describe('parseRoute', () => {
  it('корень и пустой адрес — главная', () => {
    expect(parseRoute('')).toEqual({ kind: 'home' });
    expect(parseRoute('#')).toEqual({ kind: 'home' });
    expect(parseRoute('#/')).toEqual({ kind: 'home' });
  });

  it('распознаёт страницу расчёта', () => {
    expect(parseRoute('#/calc/beam-bending')).toEqual({ kind: 'calc', id: 'beam-bending' });
  });

  it('распознаёт страницу отчёта', () => {
    expect(parseRoute('#/report/beam-bending')).toEqual({
      kind: 'report',
      id: 'beam-bending',
    });
  });

  it('декодирует кириллицу и пробелы в идентификаторе', () => {
    expect(parseRoute('#/calc/%D0%B1%D0%B0%D0%BB%D0%BA%D0%B0')).toEqual({
      kind: 'calc',
      id: 'балка',
    });
  });

  it('страница расчёта без идентификатора — не найдено', () => {
    expect(parseRoute('#/calc')).toEqual({ kind: 'notfound', path: 'calc' });
  });

  it('неизвестный адрес — не найдено', () => {
    expect(parseRoute('#/unknown/page')).toEqual({ kind: 'notfound', path: 'unknown/page' });
  });

  it('лишние сегменты после идентификатора игнорируются', () => {
    expect(parseRoute('#/calc/sample/extra')).toEqual({ kind: 'calc', id: 'sample' });
  });
});

describe('routeToHash', () => {
  it('строит адрес для каждого маршрута', () => {
    expect(routeToHash({ kind: 'home' })).toBe('#/');
    expect(routeToHash({ kind: 'calc', id: 'x' })).toBe('#/calc/x');
    expect(routeToHash({ kind: 'report', id: 'x' })).toBe('#/report/x');
    expect(routeToHash({ kind: 'notfound', path: 'a/b' })).toBe('#/a/b');
  });

  it('кодирует идентификатор и читается обратно', () => {
    const hash = routeToHash({ kind: 'calc', id: 'балка 1' });
    expect(hash).toBe('#/calc/%D0%B1%D0%B0%D0%BB%D0%BA%D0%B0%201');
    expect(parseRoute(hash)).toEqual({ kind: 'calc', id: 'балка 1' });
  });
});

describe('Router', () => {
  it('при запуске сразу отдаёт текущий маршрут', () => {
    window.location.hash = '#/calc/sample';
    const seen: Route[] = [];
    const router = new Router(window);

    router.start((route) => seen.push(route));

    expect(seen).toEqual([{ kind: 'calc', id: 'sample' }]);
    router.stop();
  });

  it('navigate меняет адрес и текущий маршрут', () => {
    const router = new Router(window);
    router.navigate({ kind: 'report', id: 'r1' });

    expect(window.location.hash).toBe('#/report/r1');
    expect(router.current()).toEqual({ kind: 'report', id: 'r1' });
  });

  it('реагирует на изменение адреса', () => {
    const seen: Route[] = [];
    const router = new Router(window);
    router.start((route) => seen.push(route));

    window.location.hash = '#/report/last';
    window.dispatchEvent(new Event('hashchange'));

    expect(seen.at(-1)).toEqual({ kind: 'report', id: 'last' });
    router.stop();
  });

  it('после stop обработчик больше не вызывается', () => {
    const handler = vi.fn();
    const router = new Router(window);

    router.start(handler);
    expect(handler).toHaveBeenCalledTimes(1);

    router.stop();
    window.dispatchEvent(new Event('hashchange'));

    expect(handler).toHaveBeenCalledTimes(1);
  });
});
