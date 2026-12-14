import { describe, expect, it } from 'vitest';
import { logoSvg, logoSymbolSvg } from '../../src/ui/logo';

describe('logoSvg', () => {
  it('возвращает svg с нужным размером и подписью', () => {
    const svg = logoSvg({ size: 64 });
    expect(svg).toContain('viewBox="0 0 96 96"');
    expect(svg).toContain('width="64"');
    expect(svg).toContain('height="64"');
    expect(svg).toContain('role="img"');
    expect(svg).toContain('aria-label="Локальные расчёты"');
  });

  it('рисует каркас тёмно-синим и Σ оранжевым', () => {
    const svg = logoSvg();
    expect(svg).toContain('#16273d');
    expect(svg).toContain('#f58220');
    expect(svg).toContain('M66 44H40l18 17-18 17h28');
  });

  it('по умолчанию имеет размер 40 пикселей', () => {
    expect(logoSvg()).toContain('width="40"');
  });

  it('принимает свои цвета', () => {
    const svg = logoSvg({ ink: '#000000', accent: '#ff0000' });
    expect(svg).toContain('#000000');
    expect(svg).toContain('#ff0000');
  });

  it('экранирует кавычки в подписи', () => {
    const svg = logoSvg({ label: 'a"b' });
    expect(svg).toContain('aria-label="a&quot;b"');
  });
});

describe('logoSymbolSvg', () => {
  it('делает знак декоративным, без подписи', () => {
    const svg = logoSymbolSvg(28);
    expect(svg).toContain('aria-hidden="true"');
    expect(svg).toContain('width="28"');
    expect(svg).not.toContain('aria-label');
  });
});
