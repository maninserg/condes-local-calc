/**
 * Большая иллюстрация главной страницы: чертёжная сетка, корпуса зданий,
 * башенный кран, размерная линия и крупная Σ как символ расчёта.
 *
 * Рисунок — SVG-строка: офлайн, без внешних файлов и запросов.
 */

const INK = '#16273d';
const ACCENT = '#f58220';
const MUTED = '#8b99a9';
const GRID = '#e3e9f0';

/**
 * Возвращает разметку иллюстрации для главной страницы.
 * @param label подпись для программ чтения с экрана
 */
export function heroSvg(label = 'Строительное проектирование и расчёт конструкций'): string {
  return `<svg viewBox="0 0 640 420" role="img" aria-label="${label}" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <pattern id="hero-grid" width="24" height="24" patternUnits="userSpaceOnUse">
      <path d="M24 0H0v24" fill="none" stroke="${GRID}" stroke-width="1"/>
    </pattern>
  </defs>

  <rect x="0" y="0" width="640" height="420" fill="url(#hero-grid)" opacity="0.85"/>

  <g fill="none" stroke="${INK}" stroke-width="2.5" stroke-linejoin="miter" stroke-linecap="square">
    <!-- корпус A -->
    <rect x="96" y="214" width="74" height="138"/>
    <path d="M96 240h74M96 266h74M96 292h74M96 318h74"/>
    <!-- корпус B -->
    <rect x="178" y="158" width="64" height="194"/>
    <path d="M178 184h64M178 210h64M178 236h64M178 262h64M178 288h64M178 314h64"/>
    <!-- корпус C -->
    <rect x="250" y="232" width="58" height="120"/>
    <path d="M250 258h58M250 284h58M250 310h58"/>
    <!-- основание -->
    <path d="M30 352h566" stroke-width="3"/>
  </g>

  <g fill="none" stroke="${INK}" stroke-width="2.5" stroke-linejoin="miter" stroke-linecap="square">
    <!-- башенный кран -->
    <path d="M470 352V120"/>
    <path d="M406 132h154"/>
    <path d="M470 120l-64 12M470 120l90 12"/>
    <rect x="486" y="124" width="26" height="14" fill="${INK}" stroke="none"/>
    <rect x="458" y="136" width="24" height="14"/>
    <path d="M540 132v62" stroke-dasharray="5 4"/>
    <path d="M532 194h16" stroke-width="3"/>
  </g>

  <!-- крупная Σ: результат расчёта -->
  <path d="M432 152H352l46 60-46 60h82" fill="none" stroke="${ACCENT}" stroke-width="14"
        stroke-linecap="square" stroke-linejoin="miter"/>

  <!-- размерная линия -->
  <g stroke="${MUTED}" stroke-width="1.5" fill="none">
    <path d="M96 384h214"/>
    <path d="M96 378v12M310 378v12"/>
    <path d="M96 384l10-4v8zM310 384l-10-4v8z" fill="${MUTED}"/>
    <path d="M96 352v32M310 352v32" stroke-dasharray="3 4" opacity="0.7"/>
  </g>
  <text x="203" y="378" text-anchor="middle" font-family="ui-monospace, Menlo, monospace"
        font-size="11" fill="${MUTED}">L</text>

  <!-- узлы -->
  <g fill="${INK}">
    <rect x="468" y="118" width="4" height="4"/>
    <rect x="94" y="212" width="4" height="4"/>
    <rect x="308" y="350" width="4" height="4"/>
  </g>
</svg>`;
}
