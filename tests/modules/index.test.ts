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

  it('регистрирует модули из списка MODULES', () => {
    const registry = createRegistry();

    expect(registry.size).toBe(MODULES.length);
    expect(registry.module('rebar-smear')?.title).toContain('Размазывание');
  });

  it('раскладывает модули по своим разделам', () => {
    const registry = createRegistry();

    expect(registry.modulesOf('rc').map((module) => module.id)).toEqual([
      'rebar-smear',
      'anchorage',
      'ndm-bending',
      'ndm-selection',
      'shear',
      'shear-selection',
      'deflection',
      'slab-dxf',
      'support-n',
    ]);
    expect(registry.modulesOf('sm').map((module) => module.id)).toEqual(['beam-forces', 'building-3d']);
    expect(registry.modulesOf('steel')).toEqual([]);
    expect(registry.modulesOf('foundation')).toEqual([]);
    expect(registry.modulesOf('loads').map((module) => module.id)).toEqual(['floor-loads']);
  });

  it('принимает ещё один модуль после сборки реестра', () => {
    const registry = createRegistry();
    const before = registry.size;
    registry.register(sampleModule);

    expect(registry.size).toBe(before + 1);
    expect(registry.module('sample')?.title).toBe('Тестовый расчёт');
    expect(registry.modulesOf('rc')).toHaveLength(10);
  });

  it('возвращает новый реестр при каждом вызове', () => {
    const first = createRegistry();
    first.register(sampleModule);
    const second = createRegistry();

    expect(first.size).toBe(second.size + 1);
  });

  it('не падает при повторной сборке реестра', () => {
    expect(() => createRegistry()).not.toThrow();
  });
});

describe('MODULES', () => {
  it('содержит модуль размазывания арматуры', () => {
    expect(MODULES.map((module) => module.id)).toEqual(['rebar-smear', 'anchorage', 'ndm-bending', 'ndm-selection', 'shear', 'shear-selection', 'deflection', 'slab-dxf', 'support-n', 'beam-forces', 'building-3d', 'floor-loads']);
  });

  it('у каждого модуля есть раздел из оглавления', () => {
    const ids = SECTIONS.map((section) => section.id);
    for (const module of MODULES) {
      expect(ids).toContain(module.sectionId);
    }
  });
});
