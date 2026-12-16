/**
 * Схема к расчёту наклонного сечения: действующие силы и параметры.
 *
 * Чистый генератор SVG-строки (без DOM). Рисунок схематический, не в масштабе:
 * показывает продольную арматуру, хомуты, распределённую нагрузку q1,
 * поперечную силу Qmax у опоры, наклонное сечение с проекцией c = 2h0
 * и размеры h, h0, a.
 */

import { fmtNumber } from '../../core/format';

const W = 860;
const H = 430;

const X0 = 130;
const X1 = 720;
const TOP = 96;
const BOT = 288;

const INK = '#142a40';
const MUTED = '#64768a';
const ACCENT = '#1b73bb';
const CYAN = '#12b4d6';
const LINE = '#c9d6e3';
const FONT = 'ui-monospace, Menlo, Consolas, monospace';

/** Данные для схемы. */
export interface ShearDiagramData {
  /** Ширина сечения b, мм. */
  readonly b: number;
  /** Высота сечения h, мм. */
  readonly h: number;
  /** Расстояние до центра нижней арматуры a, мм. */
  readonly a: number;
  /** Рабочая высота h0 = h − a, мм. */
  readonly h0: number;
  /** Шаг хомутов sw, мм. */
  readonly sw: number;
  /** Диаметр хомутов, мм. */
  readonly dsw: number;
  /** Количество срезов хомутов. */
  readonly nsw: number;
  /** Площадь хомутов Asw, см². */
  readonly aswCm2: number;
  /** Диаметр продольной арматуры, мм (необязательно для подбора). */
  readonly ds?: number;
  /** Количество стержней продольной арматуры (необязательно). */
  readonly ns?: number;
  /** Площадь продольной арматуры As, см² (необязательно). */
  readonly aslCm2?: number;
  /** Равномерная нагрузка q1, тс/м. */
  readonly q1Tm: number;
  /** Поперечная сила на опоре Qmax, тс. */
  readonly qTon: number;
  /** Длина проекции наклонного сечения c = 2h0, мм. */
  readonly cMm: number;
}

/**
 * Строит SVG-схему к расчёту наклонного сечения.
 * @param d параметры расчёта
 */
export function renderShearDiagram(d: ShearDiagramData): string {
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

  // --- распределённая нагрузка q1 ---
  parts.push(
    `<line x1="${X0}" y1="${TOP - 44}" x2="${X1}" y2="${TOP - 44}" stroke="${CYAN}" stroke-width="1.4"/>`,
  );
  for (let x = X0 + 14; x < X1; x += 40) {
    parts.push(
      `<line x1="${x}" y1="${TOP - 44}" x2="${x}" y2="${TOP - 12}" stroke="${CYAN}" stroke-width="1.2"/>` +
        `<path d="M${x},${TOP - 8} l-3.4,-6.4 h6.8 z" fill="${CYAN}"/>`,
    );
  }
  text((X0 + X1) / 2, TOP - 58, `q1 = ${fmtNumber(d.q1Tm, 2)} тс/м`, 'middle', '#0b7f97', 11);

  // --- хомуты ---
  for (let x = X0 + 30; x < X1 - 10; x += 62) {
    parts.push(
      `<line x1="${x}" y1="${TOP + 14}" x2="${x}" y2="${BOT - 10}" stroke="${CYAN}" stroke-width="1.3"/>`,
    );
  }

  // --- продольная растянутая арматура (если задана) ---
  const yBar = BOT - d.a * ((BOT - TOP) / d.h);
  if (d.ds !== undefined && d.ns !== undefined && d.aslCm2 !== undefined) {
    parts.push(
      `<line x1="${X0 + 6}" y1="${yBar.toFixed(1)}" x2="${X1 - 6}" y2="${yBar.toFixed(1)}" stroke="${INK}" stroke-width="3"/>`,
    );
    parts.push(
      `<circle cx="${X0 + 18}" cy="${yBar.toFixed(1)}" r="4" fill="${INK}"/>` +
        `<circle cx="${X1 - 18}" cy="${yBar.toFixed(1)}" r="4" fill="${INK}"/>`,
    );
    text(X1 - 26, yBar - 10, `As = ${d.ns}Ø${fmtNumber(d.ds, 0)}, ${fmtNumber(d.aslCm2, 3)} см²`, 'end', INK, 10);
  }

  // --- наклонное сечение ---
  const cx0 = X0 + 46;
  const cpx = 300;
  const cx1 = cx0 + cpx;
  parts.push(
    `<line x1="${cx0}" y1="${BOT}" x2="${cx1}" y2="${TOP}" stroke="${ACCENT}" stroke-width="1.7" stroke-dasharray="7 5"/>`,
  );
  text(cx1 + 10, TOP + 16, 'наклонное сечение', 'start', ACCENT, 10);
  text(cx1 + 10, TOP + 30, `c = 2h0 = ${fmtNumber(d.cMm, 0)} мм`, 'start', ACCENT, 10);

  // --- опора и Qmax ---
  const supCx = X0 + 44;
  parts.push(
    `<path d="M${X0},${BOT} L${X0 + 88},${BOT} L${supCx},${BOT + 34} Z" fill="#fff" stroke="${INK}" stroke-width="1.6"/>` +
      `<line x1="${X0 - 12}" y1="${BOT + 34}" x2="${X0 + 100}" y2="${BOT + 34}" stroke="${INK}" stroke-width="1.6"/>` +
      `<line x1="${X0}" y1="${BOT + 36}" x2="${X0 - 8}" y2="${BOT + 44}" stroke="${MUTED}" stroke-width="1"/>` +
      `<line x1="${X0 + 22}" y1="${BOT + 36}" x2="${X0 + 14}" y2="${BOT + 44}" stroke="${MUTED}" stroke-width="1"/>` +
      `<line x1="${X0 + 44}" y1="${BOT + 36}" x2="${X0 + 36}" y2="${BOT + 44}" stroke="${MUTED}" stroke-width="1"/>` +
      `<line x1="${X0 + 66}" y1="${BOT + 36}" x2="${X0 + 58}" y2="${BOT + 44}" stroke="${MUTED}" stroke-width="1"/>`,
  );
  // Qmax — реакция опоры вверх
  parts.push(
    `<line x1="${supCx}" y1="${BOT + 78}" x2="${supCx}" y2="${BOT + 46}" stroke="${ACCENT}" stroke-width="2"/>` +
      `<path d="M${supCx},${BOT + 40} l-4.5,8 h9 z" fill="${ACCENT}"/>`,
  );
  text(supCx + 12, BOT + 74, `Qmax = ${fmtNumber(d.qTon, 2)} тс`, 'start', ACCENT, 11);

  // --- размеры h, h0, a ---
  const dimV = (x: number, y1: number, y2: number, label: string): void => {
    parts.push(
      `<line x1="${x}" y1="${y1}" x2="${x}" y2="${y2}" stroke="${LINE}" stroke-width="1"/>` +
        `<line x1="${x - 4}" y1="${y1}" x2="${x + 4}" y2="${y1}" stroke="${LINE}" stroke-width="1"/>` +
        `<line x1="${x - 4}" y1="${y2}" x2="${x + 4}" y2="${y2}" stroke="${LINE}" stroke-width="1"/>`,
    );
    text(x + (x > X1 ? 8 : -8), (y1 + y2) / 2 + 4, label, x > X1 ? 'start' : 'end', MUTED, 10);
  };
  dimV(X1 + 26, TOP, BOT, `h = ${fmtNumber(d.h, 0)}`);
  dimV(X0 - 28, TOP, yBar, `h0 = ${fmtNumber(d.h0, 0)}`);
  dimV(X0 - 28, yBar, BOT, `a = ${fmtNumber(d.a, 0)}`);

  // --- пояснения под схемой ---
  const capY = BOT + 104;
  text(
    X0 - 24,
    capY,
    `хомуты Ø${fmtNumber(d.dsw, 0)}, ${d.nsw} срез(а), шаг ${fmtNumber(d.sw, 0)} мм, Asw = ${fmtNumber(d.aswCm2, 3)} см²`,
    'start',
    '#0b7f97',
    10,
  );
  const longLabel =
    d.ds !== undefined && d.ns !== undefined && d.aslCm2 !== undefined
      ? `продольная арматура: As = ${d.ns}Ø${fmtNumber(d.ds, 0)}, ${fmtNumber(d.aslCm2, 3)} см² · сечение b = ${fmtNumber(d.b, 0)} мм`
      : `сечение b = ${fmtNumber(d.b, 0)} мм · h = ${fmtNumber(d.h, 0)} мм`;
  text(X0 - 24, capY + 16, longLabel, 'start', MUTED, 10);

  return (
    `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Схема к расчёту наклонного сечения" xmlns="http://www.w3.org/2000/svg">` +
    parts.join('') +
    `</svg>`
  );
}
