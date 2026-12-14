import { describe, expect, it } from 'vitest';
import { defaultValueMap } from '../../src/core/defaults';
import type { ParamDef } from '../../src/core/types';

const params: readonly ParamDef[] = [
  { id: 'b', label: 'Ширина', kind: 'number', default: 300 },
  { id: 'grade', label: 'Класс', kind: 'select', default: 'B25' },
  { id: 'name', label: 'Объект', kind: 'text', default: '' },
];

describe('defaultValueMap', () => {
  it('собирает значения по умолчанию по всем параметрам', () => {
    expect(defaultValueMap(params)).toEqual({ b: 300, grade: 'B25', name: '' });
  });

  it('возвращает пустой объект для пустого списка', () => {
    expect(defaultValueMap([])).toEqual({});
  });

  it('создаёт новый объект при каждом вызове', () => {
    const first = defaultValueMap(params);
    const second = defaultValueMap(params);
    first.b = 999;
    expect(second.b).toBe(300);
  });
});
