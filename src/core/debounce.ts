/**
 * Задержка вызова: нужна для автоматического пересчёта при вводе.
 *
 * Модуль намеренно не зависит от DOM и таймеров браузера — работает
 * в любом окружении, поэтому его легко проверить тестами.
 */

/** Обёртка над функцией, которая вызывает её не чаще одного раза за `waitMs`. */
export interface Debounced<A extends readonly unknown[]> {
  /** Запланировать вызов с новыми аргументами. */
  (...args: A): void;
  /** Отменить запланированный вызов. */
  cancel(): void;
  /** Выполнить запланированный вызов немедленно. */
  flush(): void;
  /** Ожидает ли вызов своего часа. */
  readonly pending: boolean;
}

/**
 * Создаёт «дребезг»: вызов выполняется через `waitMs` после последнего обращения.
 * @param fn функция, которую нужно вызывать с задержкой
 * @param waitMs пауза в миллисекундах
 */
export function debounce<A extends readonly unknown[]>(
  fn: (...args: A) => void,
  waitMs = 150,
): Debounced<A> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastArgs: A | undefined;

  const run = (): void => {
    timer = undefined;
    if (lastArgs === undefined) return;
    const args = lastArgs;
    lastArgs = undefined;
    fn(...args);
  };

  const call = ((...args: A): void => {
    lastArgs = args;
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(run, waitMs);
  }) as Debounced<A>;

  call.cancel = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    lastArgs = undefined;
  };

  call.flush = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    run();
  };

  Object.defineProperty(call, 'pending', {
    get: (): boolean => timer !== undefined,
  });

  return call;
}
