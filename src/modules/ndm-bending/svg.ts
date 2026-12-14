/**
 * Поясняющая схема к расчёту прочности нормального сечения по НДМ.
 *
 * Показывает сечение b×h со сжатой зоной x, положением растянутой и сжатой
 * арматуры, эпюру деформаций ε (по гипотезе плоских сечений) и эпюру
 * напряжений σ (бетон сжатой зоны, растянутая арматура). Схематично.
 */

import { fmtNumber } from '../../core/format';

const W = 880;
const H = 398;

const SX = 110;
const SW = 130;
const ST = 72;
const SH = 226;
const SB = ST + SH;

const AXIS_E = 440;
const AXIS_S = 680;

const INK = '#142a40';
const MUTED = '#64768a';
const ACCENT = '#1b73bb';
const CYAN = '#12b4d6';
const LINE = '#c9d6e3';
const FONT = 'ui-monospace, Menlo, Consolas, monospace';

/** Данные схемы НДМ. */
export interface NdmDiagramData {
  /** Ширина сечения b, мм. */
  readonly b: number;
  /** Высота сечения h, мм. */
  readonly h: number;
  /** Расстояние до растянутой арматуры a, мм. */
  readonly a: number;
  /** Расстояние до сжатой арматуры a', мм. */
  readonly aTop: number;
  /** Растянутая арматура: «3Ø20». */
  readonly barsBottom: string;
  /** Количество стержней растянутой арматуры. */
  readonly asN: number;
  /** Сжатая арматура: «3Ø12» или пустая строка. */
  readonly barsTop: string;
  /** Количество стержней сжатой арматуры. */
  readonly asTopN: number;
  /** Rb, МПа. */
  readonly rb: number;
  /** Rs, МПа. */
  readonly rs: number;
  /** Высота сжатой зоны x, мм. */
  readonly x: number;
  /** Рабочая высота h0, мм. */
  readonly h0: number;
  /** Деформация бетона на сжатой грани. */
  readonly epsTop: number;
  /** Деформация растянутой арматуры. */
  readonly epsSteel: number;
  /** Предельный момент, тс·м. */
  readonly muTm: number;
  /** Трёхлинейная или двухлинейная диаграмма бетона. */
  readonly diagram: 'three' | 'two';
  /** Что ограничило предельное состояние. */
  readonly limitedBy: 'concrete' | 'steel';
}

/**
 * Строит SVG-схему сечения с эпюрами ε и σ.
 * @param d данные расчёта
 */
export function renderNdmDiagram(d: NdmDiagramData): string {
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

  const sy = SH / d.h;
  const yN = ST + Math.min(d.h, Math.max(0, d.x)) * sy;
  const yBotBar = ST + (d.h - d.a) * sy;
  const yTopBar = ST + d.aTop * sy;

  // --- сечение ---
  parts.push(
    `<rect x="${SX}" y="${ST}" width="${SW}" height="${SH}" fill="#f7fafc" stroke="${INK}" stroke-width="2"/>`,
  );
  // сжатая зона
  parts.push(
    `<rect x="${SX}" y="${ST}" width="${SW}" height="${(yN - ST).toFixed(1)}" fill="rgba(18,180,214,0.16)"/>`,
  );
  // нейтральная ось
  parts.push(
    `<line x1="${SX - 26}" y1="${yN.toFixed(1)}" x2="${W - 150}" y2="${yN.toFixed(1)}" stroke="${MUTED}" stroke-width="1" stroke-dasharray="6 4"/>`,
  );
  text(SX - 30, yN + 4, `x = ${fmtNumber(d.x, 1)}`, 'end', MUTED, 10);

  // --- арматура: по стержню на каждую единицу выбранного количества ---
  const drawBars = (count: number, y: number, color: string, role: 'bottom' | 'top'): void => {
    if (count <= 0) return;
    const n = Math.max(1, Math.round(count));
    const pad = 8;
    const usable = SW - 2 * pad;
    const slot = usable / n;
    const r = Math.min(6, Math.max(2, slot * 0.38));
    for (let i = 0; i < n; i += 1) {
      const cx = SX + pad + slot * (i + 0.5);
      parts.push(
        `<circle data-bar="${role}" cx="${cx.toFixed(1)}" cy="${y.toFixed(1)}" r="${r.toFixed(1)}" fill="${color}"/>` +
          `<circle cx="${cx.toFixed(1)}" cy="${y.toFixed(1)}" r="${Math.max(1, r * 0.36).toFixed(1)}" fill="#fff"/>`,
      );
    }
  };
  drawBars(d.asN, yBotBar, ACCENT, 'bottom');
  text(SX + SW + 10, yBotBar + 4, `As = ${d.barsBottom}`, 'start', ACCENT, 10.5);
  if (d.asTopN > 0) {
    drawBars(d.asTopN, yTopBar, INK, 'top');
    text(SX + SW + 10, yTopBar + 4, `A's = ${d.barsTop}`, 'start', INK, 10.5);
  }

  // --- размеры ---
  parts.push(
    `<line x1="${SX}" y1="${SB + 18}" x2="${SX + SW}" y2="${SB + 18}" stroke="${LINE}" stroke-width="1.2"/>` +
      `<line x1="${SX}" y1="${SB + 13}" x2="${SX}" y2="${SB + 23}" stroke="${LINE}" stroke-width="1.2"/>` +
      `<line x1="${SX + SW}" y1="${SB + 13}" x2="${SX + SW}" y2="${SB + 23}" stroke="${LINE}" stroke-width="1.2"/>`,
  );
  text(SX + SW / 2, SB + 34, `b = ${fmtNumber(d.b, 0)}`, 'middle', MUTED, 10);
  parts.push(
    `<line x1="${SX - 16}" y1="${ST}" x2="${SX - 16}" y2="${SB}" stroke="${LINE}" stroke-width="1.2"/>` +
      `<line x1="${SX - 21}" y1="${ST}" x2="${SX - 11}" y2="${ST}" stroke="${LINE}" stroke-width="1.2"/>` +
      `<line x1="${SX - 21}" y1="${SB}" x2="${SX - 11}" y2="${SB}" stroke="${LINE}" stroke-width="1.2"/>`,
  );
  text(SX - 20, ST - 8, `h = ${fmtNumber(d.h, 0)}`, 'middle', MUTED, 10);

  // --- эпюра ε ---
  const scaleE = 60 / Math.max(d.epsTop, d.epsSteel, 1e-9);
  const xComp = AXIS_E + d.epsTop * scaleE;
  const xTens = AXIS_E - d.epsSteel * scaleE;
  parts.push(
    `<line x1="${AXIS_E}" y1="${ST - 8}" x2="${AXIS_E}" y2="${SB + 8}" stroke="${LINE}" stroke-width="1.2"/>`,
    `<path d="M${AXIS_E},${yN.toFixed(1)} L${AXIS_E},${ST} L${xComp.toFixed(1)},${ST} Z" fill="rgba(18,180,214,0.18)" stroke="${CYAN}" stroke-width="1.2"/>`,
    `<path d="M${AXIS_E},${yN.toFixed(1)} L${AXIS_E},${SB} L${xTens.toFixed(1)},${SB} Z" fill="rgba(27,115,187,0.14)" stroke="${ACCENT}" stroke-width="1.2"/>`,
  );
  text(AXIS_E, ST - 18, 'эпюра ε', 'middle', MUTED, 10);
  text(xComp + 6, ST + 14, `εb = ${fmtNumber(d.epsTop, 5)}`, 'start', '#0b7f97', 10);
  text(xTens - 6, SB - 4, `εs = ${fmtNumber(d.epsSteel, 5)}`, 'end', ACCENT, 10);

  // --- эпюра σ ---
  parts.push(
    `<line x1="${AXIS_S}" y1="${ST - 8}" x2="${AXIS_S}" y2="${SB + 8}" stroke="${LINE}" stroke-width="1.2"/>`,
    `<path d="M${AXIS_S},${yN.toFixed(1)} L${AXIS_S + 70},${ST} L${AXIS_S},${ST} Z" fill="rgba(18,180,214,0.18)" stroke="${CYAN}" stroke-width="1.2"/>`,
  );
  text(AXIS_S, ST - 18, 'эпюра σ', 'middle', MUTED, 10);
  text(AXIS_S + 74, ST + 16, `Rb = ${fmtNumber(d.rb, 1)} МПа`, 'start', '#0b7f97', 10);
  parts.push(
    `<line x1="${AXIS_S + 80}" y1="${yBotBar.toFixed(1)}" x2="${AXIS_S + 6}" y2="${yBotBar.toFixed(1)}" stroke="${ACCENT}" stroke-width="2"/>` +
      `<path d="M${AXIS_S},${yBotBar.toFixed(1)} l8,-4.5 v9 z" fill="${ACCENT}"/>`,
  );
  text(AXIS_S + 86, yBotBar + 4, `Rs·As (${fmtNumber(d.rs, 0)} МПа)`, 'start', ACCENT, 10);

  // --- итог ---
  const epsBText = d.limitedBy === 'steel' ? '(предел по арматуре)' : '(предел по бетону)';
  text(
    SX - 6,
    SB + 66,
    `x = ${fmtNumber(d.x, 1)} мм · h0 = ${fmtNumber(d.h0, 0)} мм · ξ = ${fmtNumber(d.h0 > 0 ? d.x / d.h0 : 0, 3)} · диаграмма бетона: ${d.diagram === 'two' ? 'двухлинейная' : 'трёхлинейная'}`,
    'start',
    MUTED,
    10,
  );
  text(
    SX - 6,
    SB + 84,
    `M_ult = ${fmtNumber(d.muTm, 2)} тс·м ${epsBText}`,
    'start',
    INK,
    11,
  );

  return (
    `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Схема сечения с эпюрами деформаций и напряжений" xmlns="http://www.w3.org/2000/svg">` +
    parts.join('') +
    `</svg>`
  );
}
