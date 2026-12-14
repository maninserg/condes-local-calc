import { describe, expect, it } from 'vitest';
import { logoMarkup, logoSymbolMarkup } from '../../src/ui/logo';

describe('logoMarkup', () => {
  it('вставляет картинку-иконку нужного размера', () => {
    const markup = logoMarkup({ size: 64 });

    expect(markup).toContain('class="logo"');
    expect(markup).toContain('src="./logo-variant1.png"');
    expect(markup).toContain('width="64"');
    expect(markup).toContain('height="64"');
  });

  it('по умолчанию рисует 40 px с подписью проекта', () => {
    const markup = logoMarkup();
    expect(markup).toContain('width="40"');
    expect(markup).toContain('alt="Локальные расчёты"');
  });

  it('подписывает картинку для программ чтения с экрана', () => {
    expect(logoMarkup({ label: 'Логотип Локальные расчёты' })).toContain(
      'alt="Логотип Локальные расчёты"',
    );
  });

  it('экранирует кавычки в подписи', () => {
    expect(logoMarkup({ label: 'a"b' })).toContain('alt="a&quot;b"');
  });

  it('грузится без блокировки отрисовки', () => {
    expect(logoMarkup()).toContain('decoding="async"');
  });
});

describe('logoSymbolMarkup', () => {
  it('делает знак декоративным, пустой alt', () => {
    const markup = logoSymbolMarkup(24);

    expect(markup).toContain('width="24"');
    expect(markup).toContain('alt=""');
    expect(markup).toContain('aria-hidden="true"');
    expect(markup).not.toContain('alt="Локальные');
  });
});
