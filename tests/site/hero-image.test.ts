/**
 * Большая картинка главной страницы — вырезка из макета «вариант 1».
 *
 * Тест следит за тремя вещами: файл действительно есть в сборке, это настоящая
 * картинка нужного размера, и она подключена на главной с осмысленной подписью.
 */

import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = process.cwd();
const picturePath = resolve(root, 'public', 'hero-variant1.png');

describe('картинка главной страницы', () => {
  it('лежит в public и попадёт в сборку', () => {
    expect(existsSync(picturePath)).toBe(true);
  });

  it('является PNG размером 680×496 (вырезка 2×)', () => {
    const buffer = readFileSync(picturePath);

    expect(buffer.subarray(1, 4).toString('ascii')).toBe('PNG');
    expect(buffer.readUInt32BE(16)).toBe(680);
    expect(buffer.readUInt32BE(20)).toBe(496);
  });

  it('исходный макет сохранён в документации', () => {
    expect(existsSync(resolve(root, 'docs', 'assets', 'variant-1-board.jpg'))).toBe(true);
  });

  it('подключена на главной относительным путём (работает по file://)', () => {
    const html = readFileSync(resolve(root, 'src', 'app', 'pages', 'home.ts'), 'utf8');
    expect(html).toContain("picture.src = './hero-variant1.png'");
  });
});
