/**
 * Логотип проекта — иконка-плитка из макета «вариант 1»:
 * тёмно-синий скруглённый квадрат, белый каркас с краном и оранжевая Σ.
 *
 * Картинка — PNG с прозрачными углами (114×114, вырезана из макета ×2),
 * поэтому одинаково стоит и на тёмной шапке, и на белой панели.
 */

/** Путь к файлу логотипа относительно страницы. */
const LOGO_SRC = './logo-variant1.png';

/** Параметры разметки логотипа. */
export interface LogoOptions {
  /** Сторона знака в пикселях. */
  readonly size?: number;
  /** Подпись для программ чтения с экрана; пустая строка — знак декоративный. */
  readonly label?: string;
}

/**
 * Возвращает разметку логотипа.
 * @param options размер и подпись
 */
export function logoMarkup(options: LogoOptions = {}): string {
  const size = options.size ?? 40;
  const label = options.label ?? 'Локальные расчёты';
  const alt =
    label === ''
      ? 'alt="" aria-hidden="true" focusable="false"'
      : `alt="${escapeAttr(label)}"`;

  return (
    `<img class="logo" src="${LOGO_SRC}" width="${size}" height="${size}" ` +
    `decoding="async" ${alt}>`
  );
}

/**
 * Возвращает логотип без подписи — для компактных мест.
 * @param size сторона знака в пикселях
 */
export function logoSymbolMarkup(size = 28): string {
  return logoMarkup({ size, label: '' });
}

/**
 * Экранирует значение атрибута.
 * @param value исходная строка
 */
function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}
