import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { debounce } from '../../src/core/debounce';

describe('debounce', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('не вызывает функцию до истечения паузы', () => {
    const spy = vi.fn();
    const run = debounce(spy, 100);

    run('a');
    expect(spy).not.toHaveBeenCalled();
    expect(run.pending).toBe(true);

    vi.advanceTimersByTime(99);
    expect(spy).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(spy).toHaveBeenCalledWith('a');
    expect(run.pending).toBe(false);
  });

  it('склеивает серию вызовов и передаёт последние аргументы', () => {
    const spy = vi.fn();
    const run = debounce(spy, 50);

    run(1);
    run(2);
    run(3);
    vi.advanceTimersByTime(50);

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith(3);
  });

  it('cancel отменяет запланированный вызов', () => {
    const spy = vi.fn();
    const run = debounce(spy, 100);

    run(1);
    run.cancel();
    vi.advanceTimersByTime(500);

    expect(spy).not.toHaveBeenCalled();
    expect(run.pending).toBe(false);
  });

  it('flush выполняет вызов немедленно', () => {
    const spy = vi.fn();
    const run = debounce(spy, 1000);

    run(42);
    run.flush();

    expect(spy).toHaveBeenCalledWith(42);
    expect(run.pending).toBe(false);
  });

  it('flush без ожидающего вызова ничего не делает', () => {
    const spy = vi.fn();
    const run = debounce(spy, 100);

    run.flush();
    expect(spy).not.toHaveBeenCalled();
  });
});
