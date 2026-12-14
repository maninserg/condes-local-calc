import { beforeEach, describe, expect, it } from 'vitest';
import { CalcRegistry, RegistryError } from '../../src/core/registry';
import { SECTIONS } from '../../src/core/sections';
import type { CalcModule } from '../../src/core/types';
import { sampleModule } from '../fixtures/sample-module';

/** Реестр с зарегистрированными разделами. */
function registryWithSections(): CalcRegistry {
  const registry = new CalcRegistry();
  for (const section of SECTIONS) registry.registerSection(section);
  return registry;
}

const moduleInSection = (sectionId: string): CalcModule => ({ ...sampleModule, sectionId });

describe('CalcRegistry', () => {
  let registry: CalcRegistry;

  beforeEach(() => {
    registry = registryWithSections();
  });

  it('по умолчанию пуст, но содержит разделы', () => {
    expect(registry.isEmpty()).toBe(true);
    expect(registry.size).toBe(0);
    expect(registry.sections()).toHaveLength(SECTIONS.length);
  });

  it('регистрирует модуль и находит его по идентификатору', () => {
    registry.register(sampleModule);
    expect(registry.size).toBe(1);
    expect(registry.isEmpty()).toBe(false);
    expect(registry.module('sample')?.title).toBe('Тестовый расчёт');
    expect(registry.module('нет-такого')).toBeUndefined();
  });

  it('не разрешает повторную регистрацию раздела', () => {
    const first = SECTIONS[0];
    if (!first) throw new Error('разделы не заданы');
    expect(() => registry.registerSection(first)).toThrow(RegistryError);
  });

  it('не разрешает повторную регистрацию модуля', () => {
    registry.register(sampleModule);
    expect(() => registry.register(sampleModule)).toThrow(RegistryError);
  });

  it('не разрешает модуль в незарегистрированном разделе', () => {
    expect(() => registry.register(moduleInSection('нет-раздела'))).toThrow(RegistryError);
  });

  it('сортирует разделы по порядку вывода', () => {
    const orders = registry.sections().map((section) => section.order);
    expect(orders).toEqual([...orders].sort((a, b) => a - b));
  });

  it('фильтрует модули по разделу', () => {
    registry.register(sampleModule);
    expect(registry.modulesOf('rc')).toHaveLength(1);
    expect(registry.modulesOf('steel')).toHaveLength(0);
  });

  it('модули в разных разделах не смешиваются', () => {
    registry.register(moduleInSection('rc'));
    registry.register({ ...moduleInSection('steel'), id: 'steel-test' });
    expect(registry.modulesOf('rc').map((m) => m.id)).toEqual(['sample']);
    expect(registry.modulesOf('steel').map((m) => m.id)).toEqual(['steel-test']);
  });

  it('возвращает раздел по идентификатору', () => {
    expect(registry.section('rc')?.title).toContain('Железобетон');
    expect(registry.section('нет-такого')).toBeUndefined();
  });
});
