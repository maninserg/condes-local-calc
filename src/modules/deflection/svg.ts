/**
 * Схема к расчёту прогиба изгибаемого элемента: свободно опёртая балка/плита
 * под равномерной нагрузкой q с прогибом f в середине пролёта и поперечное
 * сечение 1–1 с размерами b, h, h0, a и растянутой арматурой As.
 *
 * Чистый генератор SVG-строки (без DOM). Схематично, не в масштабе.
 */

import { fmtNumber } from '../../core/format';

const W = 860;
const H = 400;

const X0 = 70;
const X1 = 530;
const TOP = 105;
const BOT = 220;
const MID = (X0 + X1) / 2;

const SX = 635;
const SY = 118;
const SW = 122;
const SH = 140;

const INK = '#142a40';
const MUTED = '#64768a';
const ACCENT = '#1b73bb';
const CYAN = '#12b4d6';
const LINE = '#c9d6e3';
const FONT = 'ui-monospace, Menlo, Consolas, monospace';

/** Данные для схемы прогиба. */
export interface DeflectionDiagramData {
  /** Расчётный пролёт l, м. */
  readonly lM: number;
  /** Ширина сечения b, мм. */
  readonly bMm: number;
  /** Высота сечения h, мм. */
  readonly hMm: number;
  /** Расстояние до центра нижней арматуры a, мм. */
  readonly aMm: number;
  /** Рабочая высота h0 = h − a, мм. */
  readonly h0Mm: number;
  /** Класс бетона. */
  readonly concrete: string;
  /** Количество стержней растянутой арматуры. */
  readonly asN: number;
  /** Диаметр стержней, мм. */
  readonly asD: number;
  /** Площадь растянутой арматуры As, см². */
  readonly asCm2: number;
  /** Действующая нагрузка q (или q_l), тс/м. */
  readonly qTm: number;
  /** Характер действия нагрузки. */
  readonly duration: 'long' | 'short';
  /** Изгибающий момент M = q·l²/8, тс·м. */
  readonly mTm: number;
  /** Кривизна (1/r), 1/мм. */
  readonly curvatureMm: number;
  /** Прогиб f, мм. */
  readonly fMm: number;
  /** Предельный прогиб f_ult, мм. */
  readonly fUltMm: number;
}

/**
 * Строит SVG-схему к расчёту прогиба.
 * @param d параметры расчёта
 */
export function renderDeflectionDiagram(d: DeflectionDiagramData): string {
  const parts: string[] = [];
  const text = (
    x: number,
    y: number,
    str: string,
    anchor = 'start',
    color = MUTED,
    size = 10,
  ): void => {
    parts.push(
      `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${anchor}" font-family="${FONT}" font-size="${size}" fill="${color}">${str}</text>`,
    );
  };

  // --- балка (продольный разрез) ---
  parts.push(
    `<rect x="${X0}" y="${TOP}" width="${X1 - X0}" height="${BOT - TOP}" fill="#f7fafc" stroke="${INK}" stroke-width="2"/>`,
  );

  // --- равномерная нагрузка q ---
  parts.push(
    `<line x1="${X0}" y1="${TOP - 44}" x2="${X1}" y2="${TOP - 44}" stroke="${CYAN}" stroke-width="1.4"/>`,
  );
  for (let x = X0 + 14; x < X1; x += 36) {
    parts.push(
      `<line x1="${x}" y1="${TOP - 44}" x2="${x}" y2="${TOP - 12}" stroke="${CYAN}" stroke-width="1.2"/>` +
        `<path d="M${x},${TOP - 8} l-3.4,-6.4 h6.8 z" fill="${CYAN}"/>`,
    );
  }
  const qLabel =
    d.duration === 'long'
      ? `q_l = ${fmtNumber(d.qTm, 3)} тс/м (постоянная и длительная)`
      : `q = ${fmtNumber(d.qTm, 3)} тс/м (полная)`;
  text(MID, TOP - 56, qLabel, 'middle', '#0b7f97', 11);

  // --- опоры ---
  const support = (cx: number): void => {
    parts.push(
      `<path d="M${cx - 26},${BOT} L${cx + 26},${BOT} L${cx},${BOT + 28} Z" fill="#fff" stroke="${INK}" stroke-width="1.6"/>` +
        `<line x1="${cx - 38}" y1="${BOT + 28}" x2="${cx + 38}" y2="${BOT + 28}" stroke="${INK}" stroke-width="1.6"/>` +
        `<line x1="${cx - 18}" y1="${BOT + 30}" x2="${cx - 26}" y2="${BOT + 38}" stroke="${MUTED}" stroke-width="1"/>` +
        `<line x1="${cx}" y1="${BOT + 30}" x2="${cx - 8}" y2="${BOT + 38}" stroke="${MUTED}" stroke-width="1"/>` +
        `<line x1="${cx + 18}" y1="${BOT + 30}" x2="${cx + 10}" y2="${BOT + 38}" stroke="${MUTED}" stroke-width="1"/>`,
    );
  };
  support(X0);
  support(X1);

  // --- линия прогиба f в середине пролёта ---
  parts.push(
    `<path d="M${X0},${BOT} Q${MID},${BOT + 68} ${X1},${BOT}" fill="none" stroke="${ACCENT}" stroke-width="1.8" stroke-dasharray="6 4"/>`,
  );
  text(MID, BOT + 52, `f = ${fmtNumber(d.fMm, 1)} мм`, 'middle', ACCENT, 10.5);

  // --- размер пролёта l ---
  const yDim = BOT + 76;
  parts.push(
    `<line x1="${X0}" y1="${yDim}" x2="${X1}" y2="${yDim}" stroke="${LINE}" stroke-width="1.2"/>` +
      `<line x1="${X0}" y1="${yDim - 5}" x2="${X0}" y2="${yDim + 5}" stroke="${LINE}" stroke-width="1.2"/>` +
      `<line x1="${X1}" y1="${yDim - 5}" x2="${X1}" y2="${yDim + 5}" stroke="${LINE}" stroke-width="1.2"/>`,
  );
  const lLabel = fmtNumber(d.lM, 2).replace(/,?0+$/, '');
  text(MID, yDim + 16, `l = ${lLabel} м`, 'middle', MUTED, 10.5);

  // --- сечение 1–1 ---
  text(SX + SW / 2, SY - 42, 'сечение 1–1', 'middle', INK, 10.5);
  text(SX + SW / 2, SY - 24, `бетон ${d.concrete}`, 'middle', MUTED, 10);
  parts.push(
    `<rect x="${SX}" y="${SY}" width="${SW}" height="${SH}" fill="#f7fafc" stroke="${INK}" stroke-width="2"/>`,
  );

  // --- стержни растянутой арматуры ---
  const yBar = SY + SH - (d.aMm / d.hMm) * SH;
  const n = Math.max(1, Math.round(d.asN));
  const r = Math.min(4.2, Math.max(1.6, SW / (n * 2.5)));
  for (let i = 0; i < n; i += 1) {
    const cx = SX + (SW * (i + 0.5)) / n;
    parts.push(`<circle cx="${cx.toFixed(1)}" cy="${yBar.toFixed(1)}" r="${r.toFixed(1)}" fill="${INK}"/>`);
  }
  const barLabel = `As = ${d.asN}Ø${fmtNumber(d.asD, 0)} · ${fmtNumber(d.asCm2, 3)} см²`;

  // --- размеры b, h, h0, a ---
  const yBdim = SY + SH + 22;
  parts.push(
    `<line x1="${SX}" y1="${yBdim}" x2="${SX + SW}" y2="${yBdim}" stroke="${LINE}" stroke-width="1.2"/>` +
      `<line x1="${SX}" y1="${yBdim - 5}" x2="${SX}" y2="${yBdim + 5}" stroke="${LINE}" stroke-width="1.2"/>` +
      `<line x1="${SX + SW}" y1="${yBdim - 5}" x2="${SX + SW}" y2="${yBdim + 5}" stroke="${LINE}" stroke-width="1.2"/>`,
  );
  text(SX + SW / 2, yBdim + 16, `b = ${fmtNumber(d.bMm, 0)} мм`, 'middle', MUTED, 10);
  text(SX + SW / 2, yBdim + 34, barLabel, 'middle', INK, 10);

  const dimV = (x: number, y1: number, y2: number, label: string, anchor: 'start' | 'end'): void => {
    parts.push(
      `<line x1="${x}" y1="${y1}" x2="${x}" y2="${y2}" stroke="${LINE}" stroke-width="1"/>` +
        `<line x1="${x - 4}" y1="${y1}" x2="${x + 4}" y2="${y1}" stroke="${LINE}" stroke-width="1"/>` +
        `<line x1="${x - 4}" y1="${y2}" x2="${x + 4}" y2="${y2}" stroke="${LINE}" stroke-width="1"/>`,
    );
    text(x + (anchor === 'start' ? 8 : -8), (y1 + y2) / 2 + 4, label, anchor, MUTED, 10);
  };
  dimV(SX + SW + 22, SY, SY + SH, `h = ${fmtNumber(d.hMm, 0)}`, 'start');
  dimV(SX - 22, SY, yBar, `h0 = ${fmtNumber(d.h0Mm, 0)}`, 'end');
  dimV(SX - 22, yBar, SY + SH, `a = ${fmtNumber(d.aMm, 0)}`, 'end');

  // --- пояснения под схемой ---
  const capY = 356;
  text(
    X0,
    capY,
    `M = q·l²/8 = ${fmtNumber(d.mTm, 2)} тс·м · (1/r) = ${fmtNumber(d.curvatureMm * 1e6, 2)}·10⁻⁶ 1/мм · ` +
      `f = ${fmtNumber(d.fMm, 1)} мм · f_ult = ${fmtNumber(d.fUltMm, 1)} мм`,
    'start',
    MUTED,
    10,
  );
  text(
    X0,
    capY + 18,
    `(1/r) = (M − φ2·b·h²·Rbt,ser)/(φ1·Es·As·h0²) · f = (5/48)·l²·(1/r) · φ1, φ2 — табл. 4.5, 4.6`,
    'start',
    MUTED,
    10,
  );

  return (
    `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Схема к расчёту прогиба" xmlns="http://www.w3.org/2000/svg">` +
    parts.join('') +
    `</svg>`
  );
}
