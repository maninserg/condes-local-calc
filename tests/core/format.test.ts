import { describe, expect, it } from 'vitest';
import {
  fmtDate,
  fmtDateTime,
  fmtNumber,
  fmtPercent,
  fmtValue,
  parseNumber,
} from '../../src/core/format';

const NBSP = '\u00A0';

describe('fmtNumber', () => {
  it('ставит запятую и разделяет разряды неразрывным пробелом', () => {
    expect(fmtNumber(1234.5, 1)).toBe(`1${NBSP}234,5`);
    expect(fmtNumber(1234567.89, 2)).toBe(`1${NBSP}234${NBSP}567,89`);
  });

  it('округляет до заданного числа знаков', () => {
    expect(fmtNumber(3.14159, 2)).toBe('3,14');
    expect(fmtNumber(2.5, 0)).toBe('3');
  });

  it('использует типографский минус для отрицательных чисел', () => {
    expect(fmtNumber(-5.4, 1)).toBe('−5,4');
  });

  it('возвращает прочерк для нечислового значения', () => {
    expect(fmtNumber(Number.NaN)).toBe('—');
    expect(fmtNumber(Number.POSITIVE_INFINITY)).toBe('—');
  });

  it('не добавляет нули после запятой при digits = 0', () => {
    expect(fmtNumber(0, 0)).toBe('0');
    expect(fmtNumber(0, 2)).toBe('0,00');
  });
});

describe('fmtValue', () => {
  it('форматирует числа и пропускает строки как есть', () => {
    expect(fmtValue(12.5, 1)).toBe('12,5');
    expect(fmtValue('по норме')).toBe('по норме');
  });
});

describe('fmtPercent', () => {
  it('добавляет знак процента через неразрывный пробел', () => {
    expect(fmtPercent(3.4, 1)).toBe(`3,4${NBSP}%`);
  });
});

describe('parseNumber', () => {
  it('понимает запятую, пробелы и знак минус', () => {
    expect(parseNumber('1 234,5')).toBe(1234.5);
    expect(parseNumber(' 12,25 ')).toBe(12.25);
    expect(parseNumber('-5')).toBe(-5);
  });

  it('возвращает null для пустой и нечисловой строки', () => {
    expect(parseNumber('')).toBeNull();
    expect(parseNumber('   ')).toBeNull();
    expect(parseNumber('abc')).toBeNull();
    expect(parseNumber('-')).toBeNull();
  });

  it('фиксирует таблицу границ разбора числа', () => {
    const cases: [string, number | null][] = [
      ['123.5', 123.5],
      ['123,5', 123.5],
      ['1 234,5', 1234.5],
      [`1${NBSP}234,5`, 1234.5],
      ['', null],
      ['   ', null],
      [NBSP, null],
      ['1,2,3', null],
      ['1.2.3', null],
      ['Infinity', null],
      ['-Infinity', null],
    ];
    for (const [input, expected] of cases) {
      expect(parseNumber(input), `parseNumber(${JSON.stringify(input)})`).toBe(expected);
    }
  });
});

describe('fmtDate и fmtDateTime', () => {
  it('выводит дату в формате ДД.ММ.ГГГГ', () => {
    expect(fmtDate(new Date(2026, 11, 14))).toBe('14.12.2026');
    expect(fmtDate(new Date(2026, 0, 5))).toBe('05.01.2026');
  });

  it('выводит дату и время с ведущими нулями', () => {
    expect(fmtDateTime(new Date(2026, 11, 14, 7, 5))).toBe(`14.12.2026${NBSP}07:05`);
  });
});
