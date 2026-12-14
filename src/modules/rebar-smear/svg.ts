/**
 * Поясняющий рисунок к модулю «Размазывание арматуры по длине КЭ».
 *
 * Сверху — три исходных участка с длинами lᵢ и погонными площадями qᵢ
 * (высота заливки и подпись — по интенсивности). Снизу — эквивалентный
 * элемент суммарной длины с постоянной интенсивностью q̄ = Σ(qᵢ·lᵢ)/Σl.
 * Участки с нулевой длиной не учитываются и помечаются пунктиром.
 */

import { fmtNumber } from '../../core/format';

const W = 760;
const H = 320;
const X0 = 80;
const X1 = 730;

const INK = '#142a40';
const MUTED = '#64768a';
const ACCENT = '#1b73bb';
const CYAN = '#12b4d6';
const LINE = '#c9d6e3';
const FONT = 'ui-monospace, Menlo, Consolas, monospace';

/** Данные рисунка. */
export interface SmearDiagramData {
  /** Длины элементов, м. */
  readonly lengths: readonly number[];
  /** Погонные площади армирования, см²/м. */
  readonly intensities: readonly number[];
  /** Средняя погонная площадь, см²/м. */
  readonly average: number;
  /** Суммарная длина учитываемых элементов, м. */
  readonly totalLength: number;
}

/**
 * Строит SVG-схему размазывания арматуры по длине.
 * @param d данные расчёта
 */
export function renderSmearDiagram(d: SmearDiagramData): string {
  const parts: string[] = [];
  const text = (
    x: number,
    y: number,
    str: string,
    anchor = 'middle',
    color = MUTED,
    size = 10,
  ): void => {
    parts.push(
      `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${anchor}" font-family="${FONT}" font-size="${size}" fill="${color}">${str}</text>`,
    );
  };

  const totalAll = d.lengths.reduce((s, l) => s + Math.max(0, l), 0);
  const plotW = X1 - X0;
  const qMax = Math.max(...d.intensities, 1e-9);

  // ---------- исходные элементы ----------
  text(X0, 26, 'Исходные элементы (несколько КЭ с разной длиной и армированием)', 'start', MUTED, 10.5);

  const baseY = 138;
  const maxH = 40;
  let x = X0;

  d.lengths.forEach((len, i) => {
    const q = d.intensities[i] ?? 0;
    const active = len > 0;
    const w = totalAll > 0 ? (Math.max(0, len) / totalAll) * plotW : 0;

    if (!active) {
      // исключённый элемент: показываем компактно пунктирной рамкой
      const exW = Math.max(46, plotW * 0.12);
      parts.push(
        `<rect x="${x.toFixed(1)}" y="${(baseY - maxH).toFixed(1)}" width="${(exW - 8).toFixed(1)}" height="${maxH}" ` +
          `fill="none" stroke="${LINE}" stroke-width="1.2" stroke-dasharray="4 4"/>`,
      );
      text(x + (exW - 8) / 2, baseY - maxH / 2, `КЭ ${i + 1}`, 'middle', MUTED, 9.5);
      text(x + (exW - 8) / 2, baseY + 14, 'l = 0 — не учтён', 'middle', MUTED, 9);
      x += exW;
      return;
    }

    const hFill = Math.max(6, (q / qMax) * maxH);
    parts.push(
      `<rect x="${x.toFixed(1)}" y="${(baseY - maxH).toFixed(1)}" width="${w.toFixed(1)}" height="${maxH}" fill="#f7fafc" stroke="${LINE}" stroke-width="1"/>`,
    );
    parts.push(
      `<rect x="${x.toFixed(1)}" y="${(baseY - hFill).toFixed(1)}" width="${w.toFixed(1)}" height="${hFill.toFixed(1)}" fill="rgba(18,180,214,0.16)" stroke="${CYAN}" stroke-width="1"/>`,
    );
    parts.push(
      `<rect x="${x.toFixed(1)}" y="${baseY.toFixed(1)}" width="${w.toFixed(1)}" height="10" fill="${INK}" opacity="0.85"/>`,
    );
    text(x + w / 2, baseY - maxH / 2 - 2, `q${i + 1} = ${fmtNumber(q, 2)}`, 'middle', INK, 10);
    text(x + w / 2, baseY + 26, `l${i + 1} = ${fmtNumber(len, 2)} м · КЭ ${i + 1}`, 'middle', MUTED, 9.5);
    x += w;
  });

  text(X0 - 8, baseY - maxH / 2, 'q,', 'end', MUTED, 10);
  text(X0 - 8, baseY - maxH / 2 + 12, 'см²/м', 'end', MUTED, 9);

  // ---------- стрелка и формула ----------
  const midX = (X0 + X1) / 2;
  parts.push(
    `<line x1="${midX}" y1="176" x2="${midX}" y2="206" stroke="${ACCENT}" stroke-width="2"/>` +
      `<path d="M${midX},212 l-5,-9 h10 z" fill="${ACCENT}"/>`,
  );
  text(
    midX + 14,
    190,
    `q̄ = Σ(qᵢ·lᵢ) / Σl = ${fmtNumber(d.average, 2)} см²/м`,
    'start',
    ACCENT,
    11,
  );
  text(midX + 14, 204, `Σl = ${fmtNumber(d.totalLength, 2)} м`, 'start', MUTED, 10);

  // ---------- эквивалентный элемент ----------
  const botTop = 224;
  const botH = 46;
  parts.push(
    `<line x1="${X0}" y1="${botTop - 4}" x2="${X1}" y2="${botTop - 4}" stroke="${LINE}" stroke-width="1"/>`,
    `<rect x="${X0}" y="${botTop}" width="${plotW}" height="${botH}" fill="rgba(27,115,187,0.10)" stroke="${ACCENT}" stroke-width="1.5"/>`,
  );
  // равномерная штриховка, показывающая постоянную интенсивность
  for (let hx = X0 + 8; hx < X1; hx += 16) {
    parts.push(
      `<line x1="${hx}" y1="${botTop + botH - 4}" x2="${hx + 10}" y2="${botTop + 4}" stroke="${ACCENT}" stroke-width="0.8" opacity="0.45"/>`,
    );
  }
  parts.push(
    `<rect x="${X0}" y="${botTop + botH}" width="${plotW}" height="10" fill="${INK}" opacity="0.85"/>`,
  );
  text(
    midX,
    botTop + botH / 2 + 4,
    `эквивалентный элемент: q̄ = ${fmtNumber(d.average, 2)} см²/м на всей длине Σl = ${fmtNumber(d.totalLength, 2)} м`,
    'middle',
    INK,
    10.5,
  );
  text(X0, botTop + botH + 30, 'Подготовка расчётной схемы МКЭ: то же усилие, но равномерно по длине.', 'start', MUTED, 9.5);

  return (
    `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Пояснение: размазывание арматуры по длине" xmlns="http://www.w3.org/2000/svg">` +
    parts.join('') +
    `</svg>`
  );
}
