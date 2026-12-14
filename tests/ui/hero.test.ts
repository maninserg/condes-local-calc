import { describe, expect, it } from 'vitest';
import { heroSvg } from '../../src/ui/hero';

/** Разбирает SVG-строку в DOM для проверок. */
function parse(markup: string): SVGSVGElement {
  const host = document.createElement('div');
  host.innerHTML = markup;
  const svg = host.querySelector('svg');
  if (!svg) throw new Error('svg не найден');
  return svg;
}

describe('heroSvg', () => {
  it('возвращает svg нужного формата и с подписью', () => {
    const svg = parse(heroSvg());
    expect(svg.getAttribute('viewBox')).toBe('0 0 640 420');
    expect(svg.getAttribute('role')).toBe('img');
    expect(svg.getAttribute('aria-label')).toContain('проектирование');
  });

  it('содержит чертёжную сетку-подложку', () => {
    const svg = parse(heroSvg());
    expect(svg.querySelector('pattern#hero-grid')).not.toBeNull();
    expect(svg.querySelector('rect')?.getAttribute('fill')).toBe('url(#hero-grid)');
  });

  it('рисует корпуса, кран и размерную линию', () => {
    const svg = parse(heroSvg());
    const paths = svg.querySelectorAll('path');
    expect(svg.querySelectorAll('rect').length).toBeGreaterThanOrEqual(4);
    expect(paths.length).toBeGreaterThan(10);
    expect(svg.querySelector('text')?.textContent).toBe('L');
  });

  it('выделяет Σ акцентным цветом', () => {
    const svg = parse(heroSvg());
    const sigma = svg.querySelector('path[stroke="#f58220"]');
    expect(sigma).not.toBeNull();
    expect(sigma?.getAttribute('stroke-width')).toBe('14');
  });

  it('не ссылается на внешние файлы', () => {
    const svg = parse(heroSvg());
    expect(svg.querySelector('image')).toBeNull();
    expect(svg.querySelectorAll('[href]').length).toBe(0);
  });
});
