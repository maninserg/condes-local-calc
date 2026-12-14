import { beforeEach, describe, expect, it } from 'vitest';
import { clearValues, loadValues, saveValues } from '../../src/app/state';

describe('state', () => {
  beforeEach(() => {
    clearValues();
  });

  it('возвращает undefined, если значения ещё не сохранялись', () => {
    expect(loadValues('none')).toBeUndefined();
  });

  it('сохраняет и читает значения по модулю', () => {
    saveValues('m1', { a: 1, b: 'x' });
    expect(loadValues('m1')).toEqual({ a: 1, b: 'x' });
  });

  it('хранит значения разных модулей раздельно', () => {
    saveValues('m1', { a: 1 });
    saveValues('m2', { a: 2 });
    expect(loadValues('m1')).toEqual({ a: 1 });
    expect(loadValues('m2')).toEqual({ a: 2 });
  });

  it('не отдаёт внутренний объект: правка копии не меняет сохранённое', () => {
    const values = { a: 1 };
    saveValues('m1', values);
    values.a = 99;

    const loaded = loadValues('m1');
    expect(loaded).toEqual({ a: 1 });

    loaded!.a = 42;
    expect(loadValues('m1')).toEqual({ a: 1 });
  });

  it('clearValues очищает память', () => {
    saveValues('m1', { a: 1 });
    clearValues();
    expect(loadValues('m1')).toBeUndefined();
  });
});
