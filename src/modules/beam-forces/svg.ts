/**
 * Отрисовка схемы балки и эпюр M и Q в SVG.
 *
 * Модуль — чистый генератор строки: без DOM, без запросов. Числа и подписи
 * берутся только из расчёта. Эпюра M отложена со стороны растянутых волокон:
 * положительный момент (растянут низ) — вниз от оси, отрицательный — вверх.
 * Q положительна вверх.
 */

import { fmtNumber } from '../../core/format';
import type { BeamProblem, BeamSolution } from './solver';

/** Ширина рисунка. */
const W = 760;
/** Левое поле под подписи осей. */
const ML = 64;
/** Правое поле. */
const MR = 20;
/** Ширина области графика. */
const PLOT = W - ML - MR;
/** Высота рисунка. */
const H = 340;

const INK = '#142a40';
const MUTED = '#64768a';
const ACCENT = '#1b73bb';
const CYAN = '#12b4d6';
const LINE = '#c9d6e3';
const FONT = 'ui-monospace, Menlo, Consolas, monospace';

/** Стрелка вниз. */
function arrowDown(x: number, y1: number, y2: number, color: string): string {
  return (
    `<line x1="${x.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${color}" stroke-width="1.3"/>` +
    `<path d="M${x.toFixed(1)},${y2.toFixed(1)} l-3.2,-6 h6.4 z" fill="${color}"/>`
  );
}

/** Символ опоры. */
function supportSymbol(x: number, y: number, kind: 'rigid' | 'hinged' | 'free', side: 'left' | 'right'): string {
  if (kind === 'free') return '';
  if (kind === 'hinged') {
    const tri = `M${x.toFixed(1)},${(y + 2).toFixed(1)} l-9,14 h18 z`;
    const base = `<line x1="${(x - 14).toFixed(1)}" y1="${(y + 17).toFixed(1)}" x2="${(x + 14).toFixed(1)}" y2="${(y + 17).toFixed(1)}" stroke="${INK}" stroke-width="1.5"/>`;
    const hatch = (side === 'left' ? 1 : -1);
    return (
      `<path d="${tri}" fill="#fff" stroke="${INK}" stroke-width="1.5"/>` +
      base +
      `<line x1="${(x - 8 * hatch).toFixed(1)}" y1="${(y + 19).toFixed(1)}" x2="${(x - 14 * hatch).toFixed(1)}" y2="${(y + 25).toFixed(1)}" stroke="${MUTED}" stroke-width="1"/>` +
      `<line x1="${(x).toFixed(1)}" y1="${(y + 19).toFixed(1)}" x2="${(x - 6 * hatch).toFixed(1)}" y2="${(y + 25).toFixed(1)}" stroke="${MUTED}" stroke-width="1"/>` +
      `<line x1="${(x + 8 * hatch).toFixed(1)}" y1="${(y + 19).toFixed(1)}" x2="${(x + 2 * hatch).toFixed(1)}" y2="${(y + 25).toFixed(1)}" stroke="${MUTED}" stroke-width="1"/>`
    );
  }
  // жёсткое: вертикальная стенка со штриховкой в сторону от балки
  const dir = side === 'left' ? -1 : 1;
  const wx = x + dir * 1.5;
  const hatch: string[] = [];
  for (let i = 0; i < 5; i += 1) {
    const yy = y - 12 + i * 7;
    hatch.push(
      `<line x1="${wx.toFixed(1)}" y1="${yy.toFixed(1)}" x2="${(wx + dir * 9).toFixed(1)}" y2="${(yy + 5).toFixed(1)}" stroke="${MUTED}" stroke-width="1"/>`,
    );
  }
  return (
    `<line x1="${wx.toFixed(1)}" y1="${(y - 14).toFixed(1)}" x2="${wx.toFixed(1)}" y2="${(y + 20).toFixed(1)}" stroke="${INK}" stroke-width="3"/>` +
    hatch.join('')
  );
}

/**
 * Строит SVG со схемой балки, эпюрой M и эпюрой Q.
 * @param problem исходная задача
 * @param solution решение
 */
export function renderBeamDiagrams(problem: BeamProblem, solution: BeamSolution): string {
  const L = problem.length;
  const X = (x: number): number => ML + (x / L) * PLOT;
  const parts: string[] = [];

  // ---------- схема балки ----------
  const yB = 46;
  parts.push(
    `<line x1="${ML}" y1="${yB}" x2="${W - MR}" y2="${yB}" stroke="${INK}" stroke-width="2.4"/>`,
  );
  parts.push(supportSymbol(X(0), yB, problem.left, 'left'));
  parts.push(supportSymbol(X(L), yB, problem.right, 'right'));

  for (const load of problem.points) {
    if (load.p <= 0) continue;
    const x = X(load.x);
    parts.push(arrowDown(x, yB - 34, yB - 4, INK));
    parts.push(
      `<text x="${x.toFixed(1)}" y="${(yB - 38).toFixed(1)}" text-anchor="middle" font-family="${FONT}" font-size="10" fill="${INK}">P=${fmtNumber(load.p, 1)} тс</text>`,
    );
  }

  for (const dist of problem.dists) {
    if (dist.q <= 0 || dist.b <= dist.a) continue;
    const xa = X(dist.a);
    const xb = X(dist.b);
    parts.push(
      `<rect x="${xa.toFixed(1)}" y="${(yB - 24).toFixed(1)}" width="${(xb - xa).toFixed(1)}" height="18" fill="rgba(18,180,214,0.14)" stroke="${CYAN}" stroke-width="1"/>`,
    );
    const n = Math.max(2, Math.round((xb - xa) / 22));
    for (let i = 0; i <= n; i += 1) {
      const x = xa + ((xb - xa) * i) / n;
      parts.push(arrowDown(x, yB - 22, yB - 4, CYAN));
    }
    parts.push(
      `<text x="${((xa + xb) / 2).toFixed(1)}" y="${(yB - 30).toFixed(1)}" text-anchor="middle" font-family="${FONT}" font-size="10" fill="#0b7f97">q=${fmtNumber(dist.q, 1)} тс/м</text>`,
    );
  }

  // ---------- эпюра M ----------
  const baseM = 152;
  const maxAbsM = Math.abs(solution.maxAbsM.value);
  const scaleM = maxAbsM > 1e-9 ? 42 / maxAbsM : 0;
  const yM = (m: number): number => baseM + m * scaleM; // + вниз (растянут низ)

  parts.push(
    `<line x1="${ML}" y1="${baseM}" x2="${W - MR}" y2="${baseM}" stroke="${LINE}" stroke-width="1"/>`,
    `<text x="8" y="${baseM + 4}" font-family="${FONT}" font-size="10" fill="${MUTED}">M, тс·м</text>`,
  );

  if (scaleM > 0) {
    const pts = solution.samples
      .map((p) => `${X(p.x).toFixed(1)},${yM(p.m).toFixed(1)}`)
      .join(' ');
    const area = `M${ML},${baseM} L ${pts} L ${W - MR},${baseM} Z`;
    parts.push(`<path d="${area}" fill="rgba(27,115,187,0.14)" stroke="none"/>`);
    parts.push(
      `<polyline points="${pts}" fill="none" stroke="${ACCENT}" stroke-width="1.6" stroke-linejoin="round"/>`,
    );

    if (solution.maxM.value > 1e-6) {
      parts.push(
        `<text x="${X(solution.maxM.x).toFixed(1)}" y="${(yM(solution.maxM.value) + 13).toFixed(1)}" text-anchor="middle" font-family="${FONT}" font-size="10" fill="${ACCENT}">${fmtNumber(solution.maxM.value, 2)}</text>`,
      );
    }
    if (solution.minM.value < -1e-6) {
      parts.push(
        `<text x="${X(solution.minM.x).toFixed(1)}" y="${(yM(solution.minM.value) - 6).toFixed(1)}" text-anchor="middle" font-family="${FONT}" font-size="10" fill="${ACCENT}">${fmtNumber(solution.minM.value, 2)}</text>`,
      );
    }
  }

  // ---------- эпюра Q ----------
  const baseQ = 262;
  const maxAbsQ = Math.max(Math.abs(solution.maxQ.value), Math.abs(solution.minQ.value));
  const scaleQ = maxAbsQ > 1e-9 ? 38 / maxAbsQ : 0;
  const yQ = (q: number): number => baseQ - q * scaleQ; // + вверх

  parts.push(
    `<line x1="${ML}" y1="${baseQ}" x2="${W - MR}" y2="${baseQ}" stroke="${LINE}" stroke-width="1"/>`,
    `<text x="8" y="${baseQ + 4}" font-family="${FONT}" font-size="10" fill="${MUTED}">Q, тс</text>`,
  );

  if (scaleQ > 0) {
    const pts = solution.samples
      .map((p) => `${X(p.x).toFixed(1)},${yQ(p.q).toFixed(1)}`)
      .join(' ');
    const area = `M${ML},${baseQ} L ${pts} L ${W - MR},${baseQ} Z`;
    parts.push(`<path d="${area}" fill="rgba(18,180,214,0.14)" stroke="none"/>`);
    parts.push(
      `<polyline points="${pts}" fill="none" stroke="${CYAN}" stroke-width="1.6" stroke-linejoin="round"/>`,
    );

    if (solution.maxQ.value > 1e-6) {
      parts.push(
        `<text x="${X(solution.maxQ.x).toFixed(1)}" y="${(yQ(solution.maxQ.value) - 6).toFixed(1)}" text-anchor="middle" font-family="${FONT}" font-size="10" fill="#0b7f97">${fmtNumber(solution.maxQ.value, 2)}</text>`,
      );
    }
    if (solution.minQ.value < -1e-6) {
      parts.push(
        `<text x="${X(solution.minQ.x).toFixed(1)}" y="${(yQ(solution.minQ.value) + 12).toFixed(1)}" text-anchor="middle" font-family="${FONT}" font-size="10" fill="#0b7f97">${fmtNumber(solution.minQ.value, 2)}</text>`,
      );
    }
  }

  // ---------- подписи координат ----------
  const labelXs = [...new Set(solution.breakpoints.map((x) => Math.round(x * 100) / 100))];
  for (const x of labelXs) {
    parts.push(
      `<text x="${X(x).toFixed(1)}" y="${H - 8}" text-anchor="middle" font-family="${FONT}" font-size="9" fill="${MUTED}">${fmtNumber(x, 2)}</text>`,
    );
  }

  return (
    `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Схема балки и эпюры M и Q" xmlns="http://www.w3.org/2000/svg">` +
    parts.join('') +
    `</svg>`
  );
}
