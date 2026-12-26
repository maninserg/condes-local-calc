import { afterEach, describe, expect, it, vi } from 'vitest';
import { createField, createFields } from '../../src/ui/fields';
import type { LayerValue, ParamDef } from '../../src/core/types';

const numberParam: ParamDef = {
  id: 'b',
  label: 'Ширина',
  unit: 'мм',
  kind: 'number',
  default: 300,
  min: 50,
  max: 600,
  step: 10,
  hint: 'Ширина сечения',
};

const selectParam: ParamDef = {
  id: 'grade',
  label: 'Класс бетона',
  kind: 'select',
  default: 'B25',
  options: [
    { value: 'B25', label: 'B25' },
    { value: 'B30', label: 'B30' },
  ],
};

const textParam: ParamDef = {
  id: 'name',
  label: 'Объект',
  kind: 'text',
  default: 'ЖК Северный',
};

describe('createField', () => {
  it('строит числовое поле с ограничениями и подписью', () => {
    const field = createField(numberParam);
    const input = field.element.querySelector('input');

    expect(input?.type).toBe('number');
    expect(input?.min).toBe('50');
    expect(input?.max).toBe('600');
    expect(input?.step).toBe('10');
    expect(input?.value).toBe('300');
    expect(field.element.textContent).toContain('Ширина');
    expect(field.element.textContent).toContain('мм');
    expect(field.element.textContent).toContain('Ширина сечения');
  });

  it('читает числовое значение', () => {
    const field = createField(numberParam, 250);
    expect(field.read()).toBe(250);
  });

  it('читает введённое число из поля', () => {
    const field = createField(numberParam);
    const input = field.element.querySelector('input');
    if (!input) throw new Error('нет ввода');
    input.value = '120';
    expect(field.read()).toBe(120);
  });

  it('показывает и снимает ошибку', () => {
    const field = createField(numberParam);
    const wrapper = field.element;

    field.setError('не меньше 50');
    expect(wrapper.classList.contains('field--error')).toBe(true);
    expect(wrapper.querySelector('.field__error')?.textContent).toBe('не меньше 50');
    expect(wrapper.querySelector<HTMLElement>('.field__error')?.hidden).toBe(false);

    field.setError(null);
    expect(wrapper.classList.contains('field--error')).toBe(false);
    expect(wrapper.querySelector<HTMLElement>('.field__error')?.hidden).toBe(true);
  });

  it('строит список с вариантами выбора', () => {
    const field = createField(selectParam);
    const select = field.element.querySelector('select');
    const options = select?.querySelectorAll('option');

    expect(select?.value).toBe('B25');
    expect(options).toHaveLength(2);
    expect(field.read()).toBe('B25');
  });

  it('читает выбранный вариант', () => {
    const field = createField(selectParam);
    const select = field.element.querySelector('select');
    if (!select) throw new Error('нет списка');
    select.value = 'B30';
    expect(field.read()).toBe('B30');
  });

  it('строит текстовое поле', () => {
    const field = createField(textParam);
    const input = field.element.querySelector('input');
    expect(input?.type).toBe('text');
    expect(field.read()).toBe('ЖК Северный');
  });
});

describe('createFields', () => {
  const params = [numberParam, selectParam, textParam];

  it('строит поле на каждый параметр', () => {
    const fields = createFields(params);
    expect(fields.controls.size).toBe(3);
    expect(fields.element.querySelectorAll('.field')).toHaveLength(3);
  });

  it('собирает значения всех полей', () => {
    const fields = createFields(params);
    expect(fields.read()).toEqual({ b: 300, grade: 'B25', name: 'ЖК Северный' });
  });

  it('восстанавливает ранее введённые значения', () => {
    const fields = createFields(params, { b: 500, grade: 'B30', name: 'Дом' });
    expect(fields.read()).toEqual({ b: 500, grade: 'B30', name: 'Дом' });
  });

  it('показывает ошибки по идентификаторам параметров', () => {
    const fields = createFields(params);
    fields.setErrors({ b: 'не меньше 50' });

    const bField = fields.controls.get('b');
    expect(bField?.element.classList.contains('field--error')).toBe(true);
    expect(fields.controls.get('grade')?.element.classList.contains('field--error')).toBe(false);
  });

  it('снимает все ошибки', () => {
    const fields = createFields(params);
    fields.setErrors({ b: 'ошибка', grade: 'ошибка' });
    fields.clearErrors();

    for (const control of fields.controls.values()) {
      expect(control.element.classList.contains('field--error')).toBe(false);
    }
  });
});

describe('setValue и setDisabled', () => {
  it('setValue записывает значение в поле', () => {
    const field = createField(numberParam);
    field.setValue(150);

    expect(field.read()).toBe(150);
    expect(field.element.querySelector('input')?.value).toBe('150');
  });

  it('setDisabled блокирует ввод и помечает поле', () => {
    const field = createField(numberParam);
    field.setDisabled(true);

    expect(field.element.querySelector('input')?.disabled).toBe(true);
    expect(field.element.classList.contains('field--locked')).toBe(true);
  });

  it('setDisabled(false) снимает блокировку', () => {
    const field = createField(numberParam);
    field.setDisabled(true);
    field.setDisabled(false);

    expect(field.element.querySelector('input')?.disabled).toBe(false);
    expect(field.element.classList.contains('field--locked')).toBe(false);
  });

  it('работает и для списка', () => {
    const field = createField(selectParam);
    field.setValue('B30');

    expect(field.read()).toBe('B30');
  });
});

describe('производное поле (derived)', () => {
  it('создаётся заблокированным и помеченным', () => {
    const field = createField({ ...numberParam, id: 'derivedField', derived: true });

    expect(field.element.querySelector('input')?.disabled).toBe(true);
    expect(field.element.classList.contains('field--derived')).toBe(true);
  });

  it('обычное поле не помечается', () => {
    const field = createField(numberParam);
    expect(field.element.classList.contains('field--derived')).toBe(false);
    expect(field.element.querySelector('input')?.disabled).toBe(false);
  });
});


function storedZip(files: Record<string, string>): ArrayBuffer {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const nameBytes = enc.encode(name);
    const data = enc.encode(content);
    const local = new Uint8Array(30 + nameBytes.length + data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(data, 30 + nameBytes.length);
    parts.push(local);
    const cd = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    cd.set(nameBytes, 46);
    central.push(cd);
    offset += local.length;
  }
  const centralSize = central.reduce((sum, part) => sum + part.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, central.length, true);
  ev.setUint16(10, central.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  const total = new Uint8Array(offset + centralSize + 22);
  let pos = 0;
  for (const part of [...parts, ...central, eocd]) {
    total.set(part, pos);
    pos += part.length;
  }
  return total.buffer;
}

describe('поле файла', () => {
  const fileParam: ParamDef = {
    id: 'dxf',
    label: 'Файл DXF плиты',
    kind: 'file',
    default: '',
    hint: 'ASCII DXF',
  };

  it('строит выбор файла и кнопку-памятку рядом', () => {
    const field = createField(fileParam);
    const input = field.element.querySelector<HTMLInputElement>('input[type=file]');
    const memo = field.element.querySelector<HTMLAnchorElement>('.file-field__memo');
    expect(input).not.toBeNull();
    expect(input?.accept).toContain('.dxf');
    expect(memo?.textContent).toBe('Памятка по созданию DXF');
    expect(memo?.getAttribute('href')).toBe('./dxf-memo.html?v=11');
    expect(field.element.querySelector('.file-field__name')?.textContent).toBe('Файл не выбран');
    expect(field.read()).toBe('');
  });

  it('для ZIP показывает свою памятку и загружает пример по кнопке', async () => {
    const zipParam: ParamDef = {
      id: 'archive',
      label: 'ZIP с DXF',
      kind: 'zip',
      default: '',
      memoHref: './building-memo.html?v=1',
      memoLabel: 'Памятка по созданию DXF',
      exampleHref: './building-example.zip?v=1',
      exampleLabel: 'Загрузить пример',
    };
    const field = createField(zipParam);
    const memo = field.element.querySelector<HTMLAnchorElement>('.file-field__memo');
    expect(memo?.getAttribute('href')).toBe('./building-memo.html?v=1');
    expect(memo?.textContent).toBe('Памятка по созданию DXF');
    const example = field.element.querySelector<HTMLButtonElement>('.file-field__example');
    expect(example?.textContent).toBe('Загрузить пример');
    expect(field.element.querySelector<HTMLInputElement>('input[type=file]')?.accept).toContain('.zip');

    const zip = storedZip({ 'F01_H3000.dxf': 'DXF-TEST' });
    const fetchMock = vi.fn(async () => ({ ok: true, arrayBuffer: async () => zip }));
    vi.stubGlobal('fetch', fetchMock);
    example?.click();
    await vi.waitFor(() => expect(field.read()).toContain('F01_H3000.dxf'));
    expect(fetchMock).toHaveBeenCalledWith('./building-example.zip?v=1');
    expect(JSON.parse(String(field.read()))).toEqual([{ name: 'F01_H3000.dxf', text: 'DXF-TEST' }]);
    expect(field.element.querySelector('.file-field__name')?.textContent).toBe(
      'building-example.zip — DXF: 1',
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('хранит содержимое файла и обновляет подпись при setValue', () => {
    const field = createField(fileParam);
    field.setValue('0\nSECTION\n');
    expect(field.read()).toBe('0\nSECTION\n');
    expect(field.element.querySelector('.file-field__name')?.textContent).toBe('Файл загружен');
    field.setDisabled(true);
    expect(field.element.querySelector<HTMLInputElement>('input[type=file]')?.disabled).toBe(true);
  });
});

describe('поле слоёв', () => {
  const layersParam: ParamDef = {
    id: 'floorLayers',
    label: 'Слои пола',
    kind: 'layers',
    default: [
      { name: 'Стяжка', thicknessMm: 50, densityKgM3: 1800 },
      { name: 'Покрытие', thicknessMm: 10, densityKgM3: 1000 },
    ],
  };

  it('строит строки слоёв и читает их значения', () => {
    const field = createField(layersParam);
    expect(field.element.querySelectorAll('.layers__row')).toHaveLength(2);
    expect(field.read()).toEqual([
      { name: 'Стяжка', thicknessMm: 50, densityKgM3: 1800 },
      { name: 'Покрытие', thicknessMm: 10, densityKgM3: 1000 },
    ]);
    expect(field.element.querySelectorAll('.layers__input--name')).toHaveLength(2);
  });

  it('добавляет и удаляет слои', () => {
    const field = createField(layersParam);
    const add = field.element.querySelector<HTMLButtonElement>('.layers__add');
    if (!add) throw new Error('нет кнопки добавления');
    add.click();
    expect(field.element.querySelectorAll('.layers__row')).toHaveLength(3);
    expect(field.element.querySelectorAll('.layers__input')).toHaveLength(9);

    const remove = field.element.querySelectorAll<HTMLButtonElement>('.layers__remove')[1];
    remove?.click();
    expect(field.element.querySelectorAll('.layers__row')).toHaveLength(2);
    expect(field.element.querySelector('.layers__row .layers__num')?.textContent).toBe('1');
  });

  it('записывает новое значение и блокирует ввод', () => {
    const field = createField(layersParam);
    const next: LayerValue[] = [{ name: 'Плитка', thicknessMm: 30, densityKgM3: 2000 }];
    field.setValue(next);
    expect(field.element.querySelectorAll('.layers__row')).toHaveLength(1);
    expect(field.read()).toEqual(next);

    field.setDisabled(true);
    expect(field.element.querySelectorAll<HTMLInputElement>('input').length).toBeGreaterThan(0);
    for (const input of field.element.querySelectorAll<HTMLInputElement>('input')) {
      expect(input.disabled).toBe(true);
    }
  });
});
