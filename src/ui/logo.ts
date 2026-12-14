/**
 * Логотип проекта — вариант 1: монограмма Σ в строительной рамке
 * (кровля, стойки, основание). Единственный оранжевый акцент — сама Σ.
 *
 * Логотип — SVG-строка, а не файл: так он не требует запросов, масштабируется
 * без потерь и работает офлайн, включая открытие сборки с `file://`.
 */

/** Параметры отрисовки логотипа. */
export interface LogoOptions {
  /** Ширина и высота знака в пикселях. */
  readonly size?: number;
  /** Цвет линий каркаса, по умолчанию тёмно-синий. */
  readonly ink?: string;
  /** Цвет акцента, по умолчанию оранжевый. */
  readonly accent?: string;
  /** Подпись для программ чтения с экрана; пустая строка — знак декоративный. */
  readonly label?: string;
}

const DEFAULT_INK = '#16273d';
const DEFAULT_ACCENT = '#f58220';

/**
 * Возвращает разметку логотипа.
 * @param options размеры и цвета
 */
export function logoSvg(options: LogoOptions = {}): string {
  const size = options.size ?? 40;
  const ink = options.ink ?? DEFAULT_INK;
  const accent = options.accent ?? DEFAULT_ACCENT;
  const label = options.label ?? 'Локальные расчёты';
  const a11y =
    label === ''
      ? 'aria-hidden="true" focusable="false"'
      : `role="img" aria-label="${escapeAttr(label)}"`;

  return `<svg class="logo" viewBox="0 0 96 96" width="${size}" height="${size}" ${a11y} xmlns="http://www.w3.org/2000/svg">
  <g fill="none" stroke="${ink}" stroke-linecap="square" stroke-linejoin="miter">
    <path d="M10 40L48 12l38 28" stroke-width="3"/>
    <path d="M20 40v40M76 40v40" stroke-width="3"/>
    <path d="M14 82h68" stroke-width="4"/>
  </g>
  <path d="M66 44H40l18 17-18 17h28" fill="none" stroke="${accent}" stroke-width="9" stroke-linecap="square" stroke-linejoin="miter"/>
</svg>`;
}

/**
 * Возвращает знак без подписи — для компактных мест (шапка, иконки).
 * @param size размер в пикселях
 */
export function logoSymbolSvg(size = 28): string {
  return logoSvg({ size, label: '' });
}

/**
 * Экранирует значение атрибута.
 * @param value исходная строка
 */
function escapeAttr(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}
