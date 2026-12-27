import { describe, expect, it } from 'vitest';
import { issueIndex, validateValue, validateValues } from '../../src/core/validate';
import type { LayerValue, ParamDef } from '../../src/core/types';

const numberParam: ParamDef = {
  id: 'b',
  label: 'Ширина',
  kind: 'number',
  default: 100,
  min: 50,
  max: 500,
};

const selectParam: ParamDef = {
  id: 'grade',
  label: 'Класс',
  kind: 'select',
  default: 'B25',
  options: [
    { value: 'B25', label: 'B25' },
    { value: 'B30', label: 'B30' },
  ],
};

const textParam: ParamDef = { id: 'name', label: 'Объект', kind: 'text', default: '' };

const fileParam: ParamDef = { id: 'dxf', label: 'DXF', kind: 'file', default: '' };

const layersParam: ParamDef = {
  id: 'layers',
  label: 'Слои пола',
  kind: 'layers',
  default: [{ name: 'Стяжка', thicknessMm: 50, densityKgM3: 1800 }],
};

describe('validateValue', () => {
  it('принимает число в допустимом диапазоне', () => {
    expect(validateValue(numberParam, 120)).toBeNull();
    expect(validateValue(numberParam, '120,5')).toBeNull();
  });

  it('ловит значение ниже минимума и выше максимума', () => {
    expect(validateValue(numberParam, 10)?.message).toContain('не меньше 50');
    expect(validateValue(numberParam, 900)?.message).toContain('не больше 500');
  });

  it('ловит нечисловой ввод', () => {
    expect(validateValue(numberParam, 'abc')?.message).toContain('введите число');
    expect(validateValue(numberParam, '')?.message).toContain('введите число');
  });

  it('фиксирует таблицу границ прямого validateValue', () => {
    const NBSP = '\u00A0';
    const cases: [string, boolean][] = [
      ['123.5', true],
      ['123,5', true],
      ['1 234,5', false],
      [`1${NBSP}234,5`, false],
      ['', false],
      ['   ', false],
      [NBSP, false],
      ['1,2,3', false],
      ['1.2.3', false],
      ['Infinity', false],
      ['-Infinity', false],
    ];
    for (const [input, valid] of cases) {
      const issue = validateValue(numberParam, input);
      if (valid) {
        expect(issue, `validateValue(${JSON.stringify(input)})`).toBeNull();
      } else {
        expect(issue?.message, `validateValue(${JSON.stringify(input)})`).toContain('введите число');
      }
    }
  });

  it('проверяет значение списка по вариантам', () => {
    expect(validateValue(selectParam, 'B25')).toBeNull();
    expect(validateValue(selectParam, 'B99')?.message).toContain('выберите значение');
  });

  it('требует непустой текст', () => {
    expect(validateValue(textParam, 'ЖК Северный')).toBeNull();
    expect(validateValue(textParam, '   ')?.message).toContain('не может быть пустым');
  });

  it('требует загруженный файл для поля file', () => {
    expect(validateValue(fileParam, '0\nSECTION')).toBeNull();
    expect(validateValue(fileParam, '')?.message).toContain('загрузите файл');
    expect(validateValue(fileParam, '   ')?.message).toContain('загрузите файл');
  });

  it('проверяет список слоёв: толщина и удельный вес положительные', () => {
    const ok: LayerValue[] = [{ name: 'Стяжка', thicknessMm: 50, densityKgM3: 1800 }];
    expect(validateValue(layersParam, ok)).toBeNull();
    expect(validateValue(layersParam, [])).toBeNull();
    expect(validateValue(layersParam, [{ name: 'Стяжка', thicknessMm: 0, densityKgM3: 1800 }])?.message).toContain(
      'толщина',
    );
    expect(
      validateValue(layersParam, [{ name: 'Стяжка', thicknessMm: 50, densityKgM3: -5 }])?.message,
    ).toContain('удельный вес');
    expect(validateValue(layersParam, [{ name: 'Стяжка', thicknessMm: '', densityKgM3: 1800 }])?.message).toContain(
      'толщина',
    );
  });
});

describe('validateValues', () => {
  it('считает набор валидным, если все значения заданы и допустимы', () => {
    const result = validateValues([numberParam, selectParam], { b: 200, grade: 'B30' });
    expect(result.valid).toBe(true);
    expect(result.issues).toHaveLength(0);
  });

  it('сообщает об отсутствующем параметре', () => {
    const result = validateValues([numberParam, selectParam], { b: 200 });
    expect(result.valid).toBe(false);
    expect(result.issues[0]?.paramId).toBe('grade');
    expect(result.issues[0]?.message).toContain('значение не задано');
  });

  it('собирает все ошибки, а не только первую', () => {
    const result = validateValues([numberParam, selectParam], { b: 1, grade: 'B99' });
    expect(result.issues).toHaveLength(2);
  });
});

describe('issueIndex', () => {
  it('строит индекс «параметр → сообщение»', () => {
    const result = validateValues([numberParam], { b: 1 });
    expect(issueIndex(result).b).toContain('не меньше 50');
  });

  it('оставляет первое сообщение по параметру', () => {
    const index = issueIndex({
      valid: false,
      issues: [
        { paramId: 'x', message: 'первое' },
        { paramId: 'x', message: 'второе' },
      ],
    });
    expect(index.x).toBe('первое');
  });
});
