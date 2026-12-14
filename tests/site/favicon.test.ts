/**
 * Значок вкладки: логотип должен быть подключён и физически лежать в сборке.
 * Проверяются и ссылка в разметке, и сам файл — иначе вкладка останется пустой.
 */

import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const root = process.cwd();

describe('favicon', () => {
  it('подключён в index.html как svg-значок', () => {
    const html = readFileSync(resolve(root, 'index.html'), 'utf8');
    expect(html).toContain('rel="icon"');
    expect(html).toContain('image/svg+xml');
    expect(html).toContain('favicon.svg');
  });

  it('лежит в public и попадёт в сборку', () => {
    expect(existsSync(resolve(root, 'public', 'favicon.svg'))).toBe(true);
  });

  it('нарисован в палитре варианта 1: тёмно-синий фон, оранжевая Σ', () => {
    const svg = readFileSync(resolve(root, 'public', 'favicon.svg'), 'utf8');
    expect(svg).toContain('#16273d');
    expect(svg).toContain('#f58220');
    expect(svg).toContain('viewBox="0 0 32 32"');
  });

  it('задан цвет шапки браузера на мобильных', () => {
    const html = readFileSync(resolve(root, 'index.html'), 'utf8');
    expect(html).toContain('name="theme-color" content="#16273d"');
  });
});
