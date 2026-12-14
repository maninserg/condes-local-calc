/**
 * Поясняющая схема к расчёту длины анкеровки (СП 63.13330.2018, п. 10.3.24–10.3.25).
 *
 * Показывает стержень в бетоне: конец стержня, базовую длину l0,an (полное Rs),
 * расчётную длину l_an, минимум по 15d, 200 мм и 0,3·l0,an и формулу
 * l_an = α1·l0,an·(As,cal/As,ef). Схематично, не в масштабе.
 */

import { fmtNumber } from '../../core/format';

const W = 840;
const H = 330;
const X0 = 120;
const X1 = 790;
const TOP = 84;
const BOT = 232;

const INK = '#142a40';
const MUTED = '#64768a';
const ACCENT = '#1b73bb';
const CYAN = '#12b4d6';
const LINE = '#c9d6e3';
const FONT = 'ui-monospace, Menlo, Consolas, monospace';

/** Данные схемы анкеровки. */
export interface AnchorageDiagramData {
  /** Диаметр стержня, мм. */
  readonly d: number;
  /** Класс арматуры и Rs, МПа. */
  readonly rebar: string;
  readonly rs: number;
  /** Класс бетона и Rbt, МПа. */
  readonly concrete: string;
  readonly rbt: number;
  /** Базовая длина анкеровки l0,an, мм. */
  readonly l0: number;
  /** Расчётная длина l_an (принятая), мм. */
  readonly lan: number;
  /** Коэффициент условий анкеровки α1. */
  readonly alpha1: number;
  /** Отношение As,cal/As,ef. */
  readonly ratio: number;
  /** Минимум по 15d, мм. */
  readonly minByDiameter: number;
  /** Абсолютный минимум 200 мм. */
  readonly minAbs: number;
  /** Минимум по 0,3·l0,an, мм. */
  readonly minByBase: number;
  /** Принятый минимум, мм. */
  readonly minimum: number;
}

/**
 * Строит SVG-схему анкеровки.
 * @param data величины расчёта
 */
export function renderAnchorageDiagram(data: AnchorageDiagramData): string {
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

  // --- бетон ---
  parts.push(
    `<rect x="${X0}" y="${TOP}" width="${X1 - X0}" height="${BOT - TOP}" fill="#f7fafc" stroke="${INK}" stroke-width="1.6"/>`,
  );
  text(X1 - 10, TOP + 18, `бетон ${data.concrete}, Rbt = ${fmtNumber(data.rbt, 2)} МПа`, 'end', MUTED, 10);

  // --- масштаб: l_an занимает 470 px от конца стержня ---
  const xEnd = X0 + 90;
  const span = 470;
  const maxLen = Math.max(data.lan, data.l0, 1);
  const px = (mm: number): number => (mm / maxLen) * span;

  const yBar = (TOP + BOT) / 2 + 6;
  parts.push(
    `<line x1="${xEnd}" y1="${yBar}" x2="${X1 - 16}" y2="${yBar}" stroke="${INK}" stroke-width="5" stroke-linecap="butt"/>` +
      `<rect x="${xEnd - 4}" y="${yBar - 5}" width="4" height="10" fill="${INK}"/>`,
  );
  text(X1 - 18, yBar - 12, `${data.rebar} · Ø${fmtNumber(data.d, 0)} · Rs = ${fmtNumber(data.rs, 0)} МПа`, 'end', INK, 10);

  // --- размер l0,an над стержнем ---
  const yTopDim = TOP + 26;
  const xL0 = xEnd + px(data.l0);
  parts.push(
    `<line x1="${xEnd}" y1="${yTopDim}" x2="${xL0}" y2="${yTopDim}" stroke="${LINE}" stroke-width="1.2"/>` +
      `<line x1="${xEnd}" y1="${yTopDim - 5}" x2="${xEnd}" y2="${yTopDim + 5}" stroke="${LINE}" stroke-width="1.2"/>` +
      `<line x1="${xL0}" y1="${yTopDim - 5}" x2="${xL0}" y2="${yTopDim + 5}" stroke="${LINE}" stroke-width="1.2"/>`,
  );
  text((xEnd + xL0) / 2, yTopDim - 6, `l0,an = ${fmtNumber(data.l0, 0)} мм`, 'middle', ACCENT, 10.5);

  // --- размер l_an под стержнем ---
  const yBotDim = BOT - 22;
  const xLan = xEnd + px(data.lan);
  parts.push(
    `<line x1="${xEnd}" y1="${yBotDim}" x2="${xLan}" y2="${yBotDim}" stroke="${ACCENT}" stroke-width="1.4"/>` +
      `<line x1="${xEnd}" y1="${yBotDim - 5}" x2="${xEnd}" y2="${yBotDim + 5}" stroke="${ACCENT}" stroke-width="1.4"/>` +
      `<line x1="${xLan}" y1="${yBotDim - 5}" x2="${xLan}" y2="${yBotDim + 5}" stroke="${ACCENT}" stroke-width="1.4"/>`,
  );
  text((xEnd + xLan) / 2, yBotDim + 15, `l_an = ${fmtNumber(data.lan, 0)} мм`, 'middle', ACCENT, 10.5);

  // --- конец стержня и сечение с полным Rs ---
  text(xEnd, BOT - 6, 'конец стержня', 'middle', MUTED, 9);
  parts.push(
    `<line x1="${xL0}" y1="${TOP}" x2="${xL0}" y2="${BOT}" stroke="${CYAN}" stroke-width="1.2" stroke-dasharray="5 4"/>`,
  );
  text(xL0 + 8, TOP + 40, 'полное Rs', 'start', '#0b7f97', 9.5);

  // --- минимум и формула ---
  text(
    X0,
    BOT + 28,
    `минимум: 15d = ${fmtNumber(data.minByDiameter, 0)} мм · 200 мм · 0,3·l0,an = ${fmtNumber(data.minByBase, 0)} мм → принято ${fmtNumber(data.minimum, 0)} мм`,
    'start',
    MUTED,
    10,
  );
  text(
    X0,
    BOT + 46,
    `l_an = α1 · l0,an · (As,cal/As,ef) = ${fmtNumber(data.alpha1, 2)} · ${fmtNumber(data.l0, 0)} · ${fmtNumber(data.ratio, 2)} = ${fmtNumber(data.alpha1 * data.l0 * data.ratio, 0)} мм`,
    'start',
    INK,
    10.5,
  );
  if (data.lan > data.alpha1 * data.l0 * data.ratio + 0.5) {
    text(
      X0,
      BOT + 62,
      `принята по минимуму: ${fmtNumber(data.lan, 0)} мм`,
      'start',
      MUTED,
      10,
    );
  }

  return (
    `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Схема анкеровки стержня" xmlns="http://www.w3.org/2000/svg">` +
    parts.join('') +
    `</svg>`
  );
}
