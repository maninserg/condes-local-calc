/**
 * Схема к расчёту прогиба изгибаемого элемента: шарнирно опёртая балка,
 * балка с заделкой с двух сторон или консоль слева под равномерной нагрузкой q,
 * линия прогиба f и поперечное сечение 1–1 с размерами b, h, h0, a и арматурой As, A’s.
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
  /** Тип опирания: шарнирная, заделка с двух сторон или консоль слева. */
  readonly support: 'pinned' | 'fixed' | 'cantilever';
  /** Расчётный пролёт l (вылет консоли), м. */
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
  /** Количество стержней растянутой (нижней) арматуры. */
  readonly asN: number;
  /** Диаметр стержней нижней арматуры, мм. */
  readonly asD: number;
  /** Площадь нижней арматуры As, см². */
  readonly asCm2: number;
  /** Количество стержней верхней арматуры над опорами. */
  readonly asTopN: number;
  /** Диаметр верхней арматуры, мм. */
  readonly asTopD: number;
  /** Площадь верхней арматуры A’s, см². */
  readonly asTopCm2: number;
  /** Действующая нагрузка q (или q_l), тс/м. */
  readonly qTm: number;
  /** Характер действия нагрузки. */
  readonly duration: 'long' | 'short';
  /** Изгибающий момент в середине пролёта, тс·м. */
  readonly mMidTm: number;
  /** Опорный момент в заделке, тс·м. */
  readonly mSupTm: number;
  /** Кривизна в середине пролёта, 1/мм. */
  readonly kMidMm: number;
  /** Кривизна на опоре (в заделке), 1/мм. */
  readonly kSupMm: number;
  /** Основная кривизна для подписи, 1/мм. */
  readonly curvatureMm: number;
  /** Принятый прогиб f, мм. */
  readonly fMm: number;
  /** Прогиб с учётом трещин, мм. */
  readonly fCrackedMm: number;
  /** Прогиб без учёта трещин, мм. */
  readonly fUncrackedMm: number;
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
  const drawSupport = (cx: number): void => {
    parts.push(
      `<path d="M${cx - 26},${BOT} L${cx + 26},${BOT} L${cx},${BOT + 28} Z" fill="#fff" stroke="${INK}" stroke-width="1.6"/>` +
        `<line x1="${cx - 38}" y1="${BOT + 28}" x2="${cx + 38}" y2="${BOT + 28}" stroke="${INK}" stroke-width="1.6"/>` +
        `<line x1="${cx - 18}" y1="${BOT + 30}" x2="${cx - 26}" y2="${BOT + 38}" stroke="${MUTED}" stroke-width="1"/>` +
        `<line x1="${cx}" y1="${BOT + 30}" x2="${cx - 8}" y2="${BOT + 38}" stroke="${MUTED}" stroke-width="1"/>` +
        `<line x1="${cx + 18}" y1="${BOT + 30}" x2="${cx + 10}" y2="${BOT + 38}" stroke="${MUTED}" stroke-width="1"/>`,
    );
  };
  const drawWall = (cx: number, side: 'left' | 'right'): void => {
    parts.push(
      `<line x1="${cx}" y1="${TOP - 18}" x2="${cx}" y2="${BOT + 24}" stroke="${INK}" stroke-width="3"/>`,
    );
    const dir = side === 'left' ? -1 : 1;
    for (let y = TOP - 10; y < BOT + 22; y += 12) {
      parts.push(
        `<line x1="${cx}" y1="${y}" x2="${cx + dir * 14}" y2="${y + 9}" stroke="${MUTED}" stroke-width="1"/>`,
      );
    }
  };

  if (d.support === 'pinned') {
    drawSupport(X0);
    drawSupport(X1);
  } else if (d.support === 'fixed') {
    drawWall(X0, 'left');
    drawWall(X1, 'right');
    text(X0, TOP - 28, 'заделка', 'middle', INK, 9.5);
    text(X1, TOP - 28, 'заделка', 'middle', INK, 9.5);
  } else {
    drawWall(X0, 'left');
    text(X0, TOP - 28, 'заделка', 'middle', INK, 9.5);
  }

  // --- линия прогиба f ---
  if (d.support === 'fixed') {
    parts.push(
      `<path d="M${X0},${BOT} C${X0 + 120},${BOT + 56} ${X1 - 120},${BOT + 56} ${X1},${BOT}" fill="none" stroke="${ACCENT}" stroke-width="1.8" stroke-dasharray="6 4"/>`,
    );
    text(MID, BOT + 58, `f = ${fmtNumber(d.fMm, 1)} мм`, 'middle', ACCENT, 10.5);
  } else if (d.support === 'cantilever') {
    parts.push(
      `<path d="M${X0},${BOT} C${MID},${BOT} ${X1},${BOT + 10} ${X1},${BOT + 44}" fill="none" stroke="${ACCENT}" stroke-width="1.8" stroke-dasharray="6 4"/>`,
    );
    text(X1 - 4, BOT + 60, `f = ${fmtNumber(d.fMm, 1)} мм`, 'end', ACCENT, 10.5);
  } else {
    parts.push(
      `<path d="M${X0},${BOT} Q${MID},${BOT + 68} ${X1},${BOT}" fill="none" stroke="${ACCENT}" stroke-width="1.8" stroke-dasharray="6 4"/>`,
    );
    text(MID, BOT + 52, `f = ${fmtNumber(d.fMm, 1)} мм`, 'middle', ACCENT, 10.5);
  }

  // --- размер пролёта l ---
  const yDim = BOT + 76;
  parts.push(
    `<line x1="${X0}" y1="${yDim}" x2="${X1}" y2="${yDim}" stroke="${LINE}" stroke-width="1.2"/>` +
      `<line x1="${X0}" y1="${yDim - 5}" x2="${X0}" y2="${yDim + 5}" stroke="${LINE}" stroke-width="1.2"/>` +
      `<line x1="${X1}" y1="${yDim - 5}" x2="${X1}" y2="${yDim + 5}" stroke="${LINE}" stroke-width="1.2"/>`,
  );
  const lLabel = fmtNumber(d.lM, 2).replace(/,?0+$/, '');
  const lText = d.support === 'cantilever' ? `l = ${lLabel} м (вылет)` : `l = ${lLabel} м`;
  text(MID, yDim + 16, lText, 'middle', MUTED, 10.5);

  // --- сечение 1–1 ---
  text(SX + SW / 2, SY - 42, 'сечение 1–1', 'middle', INK, 10.5);
  text(SX + SW / 2, SY - 24, `бетон ${d.concrete}`, 'middle', MUTED, 10);
  parts.push(
    `<rect x="${SX}" y="${SY}" width="${SW}" height="${SH}" fill="#f7fafc" stroke="${INK}" stroke-width="2"/>`,
  );

  // --- стержни: нижняя и верхняя арматура ---
  const yBar = SY + SH - (d.aMm / d.hMm) * SH;
  const yBarTop = SY + (d.aMm / d.hMm) * SH;
  const drawBars = (count: number, y: number): void => {
    if (count <= 0) return;
    const n = Math.max(1, Math.round(count));
    const r = Math.min(4.2, Math.max(1.6, SW / (n * 2.5)));
    for (let i = 0; i < n; i += 1) {
      const cx = SX + (SW * (i + 0.5)) / n;
      parts.push(
        `<circle cx="${cx.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}" fill="${INK}"/>`,
      );
    }
  };
  drawBars(d.asN, yBar);
  drawBars(d.asTopN, yBarTop);
  const barLabel = `As = ${d.asN}Ø${fmtNumber(d.asD, 0)} · ${fmtNumber(d.asCm2, 3)} см²`;
  const topBarLabel =
    d.asTopN > 0
      ? `A’s = ${d.asTopN}Ø${fmtNumber(d.asTopD, 0)} · ${fmtNumber(d.asTopCm2, 3)} см²`
      : 'A’s = 0 (не задана)';

  // --- размеры b, h, h0, a ---
  const yBdim = SY + SH + 22;
  parts.push(
    `<line x1="${SX}" y1="${yBdim}" x2="${SX + SW}" y2="${yBdim}" stroke="${LINE}" stroke-width="1.2"/>` +
      `<line x1="${SX}" y1="${yBdim - 5}" x2="${SX}" y2="${yBdim + 5}" stroke="${LINE}" stroke-width="1.2"/>` +
      `<line x1="${SX + SW}" y1="${yBdim - 5}" x2="${SX + SW}" y2="${yBdim + 5}" stroke="${LINE}" stroke-width="1.2"/>`,
  );
  text(SX + SW / 2, yBdim + 16, `b = ${fmtNumber(d.bMm, 0)} мм`, 'middle', MUTED, 10);
  text(SX + SW / 2, yBdim + 32, barLabel, 'middle', INK, 10);
  text(SX + SW / 2, yBdim + 46, topBarLabel, 'middle', INK, 10);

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
  const capY = 370;
  let capLine1 = '';
  if (d.support === 'pinned') {
    capLine1 =
      `M = q·l²/8 = ${fmtNumber(d.mMidTm, 2)} тс·м · (1/r) = ${fmtNumber(d.kMidMm * 1e6, 2)}·10⁻⁶ 1/мм · ` +
      `f = ${fmtNumber(d.fMm, 1)} мм · f_ult = ${fmtNumber(d.fUltMm, 1)} мм`;
  } else if (d.support === 'fixed') {
    capLine1 =
      `M_mid = ${fmtNumber(d.mMidTm, 2)} тс·м · M_sup = ${fmtNumber(d.mSupTm, 2)} тс·м · ` +
      `f_cr = ${fmtNumber(d.fCrackedMm, 1)} мм · f_un = ${fmtNumber(d.fUncrackedMm, 1)} мм · ` +
      `f = ${fmtNumber(d.fMm, 1)} мм · f_ult = ${fmtNumber(d.fUltMm, 1)} мм`;
  } else {
    capLine1 =
      `M = q·l²/2 = ${fmtNumber(d.mSupTm, 2)} тс·м · (1/r) = ${fmtNumber(d.kSupMm * 1e6, 2)}·10⁻⁶ 1/мм · ` +
      `f_cr = ${fmtNumber(d.fCrackedMm, 1)} мм · f_un = ${fmtNumber(d.fUncrackedMm, 1)} мм · ` +
      `f = ${fmtNumber(d.fMm, 1)} мм`;
  }
  text(X0, capY, capLine1, 'start', MUTED, 10);

  let capLine2 = '';
  if (d.support === 'pinned') {
    capLine2 = `(1/r) = (M − φ2·b·h²·Rbt,ser)/(φ1·Es·As·h0²) · f = (5/48)·l²·(1/r) · φ1, φ2 — табл. 4.5, 4.6`;
  } else if (d.support === 'fixed') {
    capLine2 = `f = [(1/r)_mid·S − (1/r)_sup·(1/8 − S)]·l² · S = 5/48 · моменты — с перераспределением по ∫κ dx = 0`;
  } else {
    capLine2 = `(1/r) = (M − φ2·b·h²·Rbt,ser)/(φ1·Es·A’s·h0²) · f = (1/4)·l²·(1/r) · f = max(f_трещ; f_без трещ)`;
  }
  text(X0, capY + 18, capLine2, 'start', MUTED, 10);

  return (
    `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Схема к расчёту прогиба" xmlns="http://www.w3.org/2000/svg">` +
    parts.join('') +
    `</svg>`
  );
}
