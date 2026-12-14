import { describe, expect, it } from 'vitest';
import { createRegistry, MODULES } from '../../src/modules/index';
import { SECTIONS } from '../../src/core/sections';
import { sampleModule } from '../fixtures/sample-module';

describe('createRegistry', () => {
  it('регистрирует все разделы оглавления', () => {
    const registry = createRegistry();
    expect(registry.sections().map((section) => section.id)).toEqual(
      SECTIONS.map((section) => section.id),
    );
  });

  it('пока не содержит модулей расчётов', () => {
    const registry = createRegistry();
    expect(registry.size).toBe(0);
    expect(registry.isEmpty()).toBe(true);
  });

  it('работает в режиме «модулей нет»: разделы на месте', () => {
    const registry = createRegistry();
    for (const section of registry.sections()) {
      expect(registry.modulesOf(section.id)).toEqual([]);
    }
  });

  it('принимает новый модуль после сборки реестра', () => {
    const registry = createRegistry();
    registry.register(sampleModule);

    expect(registry.size).toBe(1);
    expect(registry.module('sample')?.title).toBe('Тестовый расчёт');
    expect(registry.modulesOf('rc')).toHaveLength(1);
  });

  it('возвращает новый реестр при каждом вызове', () => {
    const first = createRegistry();
    first.register(sampleModule);
    const second = createRegistry();

    expect(first.size).toBe(1);
    expect(second.size).toBe(0);
  });
});

describe('MODULES', () => {
  it('пуст: расчёты добавляются отдельными модулями', () => {
    expect(MODULES).toHaveLength(0);
  });
});
