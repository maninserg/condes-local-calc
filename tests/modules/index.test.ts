import { describe, expect, it } from 'vitest';
import { createRegistry, MODULES } from '../../src/modules/index';
import { SECTIONS } from '../../src/core/sections';
import type { LayerValue, ParamDef } from '../../src/core/types';
import { sampleModule } from '../fixtures/sample-module';

function checkParamSchema(params: readonly ParamDef[], context: string): void {
  const ids = new Set<string>();
  for (const param of params) {
    expect(param.id.trim(), `${context}: пустой id`).not.toBe('');
    expect(ids.has(param.id), `${context}: повторяется id «${param.id}»`).toBe(false);
    ids.add(param.id);
    expect(param.label.trim(), `${context}.${param.id}: пустой label`).not.toBe('');
    if (param.min !== undefined && param.max !== undefined) {
      expect(param.min, `${context}.${param.id}: min > max`).toBeLessThanOrEqual(param.max);
    }
    switch (param.kind) {
      case 'number':
        expect(typeof param.default, `${context}.${param.id}: default не число`).toBe('number');
        expect(Number.isFinite(param.default), `${context}.${param.id}: default не конечное число`).toBe(true);
        break;
      case 'select':
        expect(typeof param.default, `${context}.${param.id}: default не строка`).toBe('string');
        expect(Array.isArray(param.options), `${context}.${param.id}: нет options`).toBe(true);
        expect(
          (param.options ?? []).map((option) => option.value),
          `${context}.${param.id}: default не входит в options`,
        ).toContain(param.default);
        break;
      case 'layers': {
        expect(Array.isArray(param.default), `${context}.${param.id}: default не массив слоёв`).toBe(true);
        for (const layer of param.default as readonly LayerValue[]) {
          expect(typeof layer.name, `${context}.${param.id}: имя слоя не строка`).toBe('string');
          expect(
            typeof layer.thicknessMm === 'number' || typeof layer.thicknessMm === 'string',
            `${context}.${param.id}: толщина слоя должна быть числом или строкой`,
          ).toBe(true);
          expect(
            typeof layer.densityKgM3 === 'number' || typeof layer.densityKgM3 === 'string',
            `${context}.${param.id}: удельный вес слоя должен быть числом или строкой`,
          ).toBe(true);
        }
        break;
      }
      case 'text':
      case 'file':
      case 'zip':
        expect(typeof param.default, `${context}.${param.id}: default не строка`).toBe('string');
        break;
    }
  }
}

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

  it('параметры каждого модуля и дополнительных групп согласованы', () => {
    for (const module of MODULES) {
      checkParamSchema(module.params, module.id);
      if (!module.extra) continue;
      const groupIds = new Set<string>();
      expect(module.extra.groups.length, `${module.id}: нет групп extra`).toBeGreaterThan(0);
      for (const group of module.extra.groups) {
        expect(group.id.trim(), `${module.id}: пустой id группы`).not.toBe('');
        expect(groupIds.has(group.id), `${module.id}: повторяется группа «${group.id}»`).toBe(false);
        groupIds.add(group.id);
        expect(group.label.trim(), `${module.id}.${group.id}: пустой label группы`).not.toBe('');
        checkParamSchema(group.params, `${module.id}.extra.${group.id}`);
      }
    }
  });

  it('связи extra/extraFigures и extraChecks/extraCheck согласованы', () => {
    for (const module of MODULES) {
      expect(
        typeof module.extraFigures === 'function',
        `${module.id}: extra без extraFigures`,
      ).toBe(module.extra !== undefined);
      const checks = module.extraChecks ?? [];
      expect(
        typeof module.extraCheck === 'function',
        `${module.id}: extraChecks без extraCheck`,
      ).toBe(checks.length > 0);
      const checkIds = new Set<string>();
      for (const check of checks) {
        expect(check.id.trim(), `${module.id}: пустой id проверки`).not.toBe('');
        expect(checkIds.has(check.id), `${module.id}: повторяется проверка «${check.id}»`).toBe(false);
        checkIds.add(check.id);
        expect(check.label.trim(), `${module.id}.${check.id}: пустой label проверки`).not.toBe('');
      }
    }
  });
});
