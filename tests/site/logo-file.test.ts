/**
 * Логотип как файл: он используется в шапке, на главной и во вкладке,
 * поэтому проверяется и разметка, и сам файл.
 */

import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = process.cwd();
const logoPath = resolve(root, 'public', 'logo.png');

describe('логотип', () => {
  it('лежит в public и попадёт в сборку', () => {
    expect(existsSync(logoPath)).toBe(true);
  });

  it('является PNG 116×116 (вырезка из макета ×2)', () => {
    const buffer = readFileSync(logoPath);

    expect(buffer.subarray(1, 4).toString('ascii')).toBe('PNG');
    expect(buffer.readUInt32BE(16)).toBe(116);
    expect(buffer.readUInt32BE(20)).toBe(116);
  });

  it('сохранён с альфа-каналом: углы прозрачные', () => {
    // colorType 6 = RGBA в заголовке IHDR
    const buffer = readFileSync(logoPath);
    expect(buffer[25]).toBe(6);
  });

  it('подключён как значок вкладки', () => {
    const html = readFileSync(resolve(root, 'index.html'), 'utf8');
    expect(html).toContain('rel="icon"');
    expect(html).toContain('image/png');
    expect(html).toContain('logo.png');
  });

  it('задан цвет адресной строки на мобильных', () => {
    const html = readFileSync(resolve(root, 'index.html'), 'utf8');
    expect(html).toContain('name="theme-color" content="#142a40"');
  });
});
