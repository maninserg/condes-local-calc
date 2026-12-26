/**
 * SVG-карты результатов плиты: прогибы, моменты Mx/My и требуемая арматура.
 */

import type { ParsedSlabDxf, Pt } from './dxf';
import type { DesignedCell } from './design';
import type { FeaCell, FeaMesh } from './fea';

const W = 1200;
const H = 700;

function esc(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function colorScale(value: number, min: number, max: number, mode: 'sequential' | 'diverging' | 'blue'): string {
  const t = max <= min ? 0.5 : Math.max(0, Math.min(1, (value - min) / (max - min)));
  let stops: number[][];
  if (mode === 'diverging') {
    const mid = Math.round(t * 100) / 100;
    const neg = [33, 102, 172];
    const white = [255, 255, 255];
    const pos = [214, 64, 52];
    const [a, b] = mid < 0.5 ? [neg, white] : [white, pos];
    const u = mid < 0.5 ? mid / 0.5 : (mid - 0.5) / 0.5;
    const mix = a.map((c, i) => Math.round(c + ((b[i] ?? 0) - c) * u));
    return `rgb(${mix[0]},${mix[1]},${mix[2]})`;
  }
  if (mode === 'blue') {
    stops = [[238, 244, 250], [158, 197, 232], [27, 115, 187], [21, 95, 158]];
  } else {
    stops = [[255, 255, 224], [254, 217, 118], [253, 141, 60], [189, 0, 38]];
  }
  const pos = t * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(pos));
  const u = pos - i;
  const s0 = stops[i] ?? [255, 255, 255];
  const s1 = stops[i + 1] ?? [255, 255, 255];
  const mix = s0.map((c, k) => Math.round(c + ((s1[k] ?? c) - c) * u));
  return `rgb(${mix[0]},${mix[1]},${mix[2]})`;
}

function renderMapSvg(
  model: ParsedSlabDxf,
  cells: readonly (FeaCell | DesignedCell)[],
  field: 'w' | 'mx' | 'my' | 'mxy' | 'asBottomX' | 'asBottomY' | 'asTopX' | 'asTopY',
  title: string,
  unit: string,
  mode: 'sequential' | 'diverging' | 'blue',
  useZeroMin = false,
  options: {
    /** Нижняя граница шкалы (см²/м); клетки ниже не рисуются, шкала отсечена снизу. */
    readonly cutoff?: number;
    /** Подзаголовок под названием карты. */
    readonly subtitle?: string;
  } = {},
): string {
  const valueOf = (c: FeaCell | DesignedCell): number =>
    Number((c as unknown as Record<string, unknown>)[field]);
  const slabPts = model.slab.pts;
  const xs = slabPts.map((p) => p[0]);
  const ys = slabPts.map((p) => p[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const padL = 50;
  const padR = 170;
  const padT = 70;
  const padB = 45;
  const k = Math.min((W - padL - padR) / (maxX - minX), (H - padT - padB) / (maxY - minY));
  const ox = padL + (W - padL - padR - (maxX - minX) * k) / 2;
  const oy = padT + maxY * k + (H - padT - padB - (maxY - minY) * k) / 2;
  const X = (x: number): number => ox + x * k;
  const Y = (y: number): number => oy - y * k;
  const dPath = (pts: readonly Pt[]): string =>
    `M ${pts.map((p) => `${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(' L ')} Z`;

  const excludeBeam =
    field.startsWith('as') || field === 'mx' || field === 'my' || field === 'mxy';
  const drawableCells = excludeBeam ? cells.filter((c) => c.inBeam !== true) : cells;
  const vals = drawableCells.map((c) => valueOf(c));
  const cutoff = options.cutoff;
  let minV = Math.min(...vals);
  let maxV = Math.max(...vals);
  if (cutoff !== undefined) {
    minV = cutoff;
    const drawnVals = vals.filter((v) => v + 1e-9 >= cutoff);
    maxV = drawnVals.length > 0 ? Math.max(...drawnVals) : cutoff;
  } else if (useZeroMin) {
    minV = 0;
  }
  if (maxV <= minV) maxV = minV + 1e-6;
  const drawnCells =
    cutoff === undefined
      ? drawableCells
      : drawableCells.filter((c) => valueOf(c) + 1e-9 >= cutoff);
  let maxEl = drawnCells[0];
  let minEl = drawnCells[0];
  for (const c of drawnCells) {
    const v = valueOf(c);
    if (!maxEl || v > valueOf(maxEl)) maxEl = c;
    if (!minEl || v < valueOf(minEl)) minEl = c;
  }
  const parts: string[] = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">`);
  const clipD = [dPath(slabPts), ...model.openings.map((o) => dPath(o.pts))].join(' ');
  const clipId = `slabclip-${String(field)}`;
  parts.push(`<defs><clipPath id="${clipId}"><path d="${clipD}" clip-rule="evenodd"/></clipPath></defs>`);
  parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="#fff"/>`);
  parts.push(
    `<text x="${padL}" y="30" font-family="Helvetica, Arial, sans-serif" font-size="19" font-weight="bold" fill="#142a40">${esc(title)}</text>`,
  );
  parts.push(
    `<text x="${padL}" y="52" font-family="Helvetica, Arial, sans-serif" font-size="12" fill="#64768a">${esc(
      options.subtitle ?? 'B25, h = 200 мм; E = 0,2·Eb для прогибов; Eb = 0,3·Eb для НДМ; моменты — тс·м/м',
    )}</text>`,
  );
  parts.push(`<g clip-path="url(#${clipId})">`);
  for (const c of drawableCells) {
    const v = valueOf(c);
    // Отсечённая шкала: арматура ниже границы на виде не показывается.
    if (cutoff !== undefined && v + 1e-9 < cutoff) continue;
    const pts: readonly Pt[] =
      c.pts && c.pts.length >= 3
        ? c.pts
        : [
            [c.x0, c.y0],
            [c.x1, c.y0],
            [c.x1, c.y1],
            [c.x0, c.y1],
          ];
    const fill = colorScale(v, minV, maxV, mode);
    parts.push(`<path d="${dPath(pts)}" fill="${fill}" stroke="${fill}" stroke-width="0.35"/>`);
  }
  parts.push('</g>');
  parts.push(`<path d="${dPath(slabPts)}" fill="none" stroke="#142a40" stroke-width="2"/>`);
  for (const o of model.openings) parts.push(`<path d="${dPath(o.pts)}" fill="none" stroke="#142a40" stroke-width="1.6"/>`);
  for (const s of model.walls) parts.push(`<path d="${dPath(s.pts)}" fill="none" stroke="#2d7c31" stroke-width="1.5" stroke-dasharray="4 3"/>`);
  for (const s of model.pylons) parts.push(`<path d="${dPath(s.pts)}" fill="none" stroke="#a15c00" stroke-width="1.5" stroke-dasharray="4 3"/>`);
  for (const s of model.columns) {
    parts.push(
      `<circle cx="${X(s.centroid[0]).toFixed(1)}" cy="${Y(s.centroid[1]).toFixed(1)}" r="4" fill="#c0392b" stroke="#fff" stroke-width="1"/>`,
    );
  }
  for (const beam of model.beams) {
    parts.push(
      `<path d="${dPath(beam.polygon.pts)}" fill="none" stroke="#7a4e1d" stroke-width="1.5" stroke-dasharray="5 3"/>`,
    );
  }
  const fmt = (v: number): string => (Math.abs(v) >= 100 ? v.toFixed(0) : Math.abs(v) >= 10 ? v.toFixed(1) : v.toFixed(2));
  if (maxEl) {
    const v = valueOf(maxEl);
    parts.push(
      `<text x="${X(maxEl.cx).toFixed(1)}" y="${(Y(maxEl.cy) - 12).toFixed(1)}" text-anchor="middle" font-family="Helvetica" font-size="11" font-weight="bold" fill="#7b1f14" stroke="#fff" stroke-width="3" paint-order="stroke">max ${fmt(v)} ${esc(unit)}</text>`,
    );
  }
  if (minEl && mode === 'diverging') {
    const v = valueOf(minEl);
    parts.push(
      `<text x="${X(minEl.cx).toFixed(1)}" y="${(Y(minEl.cy) + 20).toFixed(1)}" text-anchor="middle" font-family="Helvetica" font-size="11" font-weight="bold" fill="#155f9e" stroke="#fff" stroke-width="3" paint-order="stroke">min ${fmt(v)} ${esc(unit)}</text>`,
    );
  }
  const cbX = W - padR + 30;
  const cbTop = 120;
  const cbH = H - 230;
  const noData = cutoff !== undefined && drawnCells.length === 0;
  if (!noData) {
    const steps = 40;
    for (let i = 0; i < steps; i += 1) {
      const t = i / (steps - 1);
      const val = minV + (maxV - minV) * (1 - t);
      parts.push(
        `<rect x="${cbX}" y="${(cbTop + (i * cbH) / steps).toFixed(1)}" width="22" height="${(cbH / steps + 1).toFixed(1)}" fill="${colorScale(val, minV, maxV, mode)}"/>`,
      );
    }
    parts.push(`<rect x="${cbX}" y="${cbTop}" width="22" height="${cbH}" fill="none" stroke="#142a40" stroke-width="1"/>`);
    for (let i = 0; i < 5; i += 1) {
      const t = i / 4;
      const val = maxV + (minV - maxV) * t;
      parts.push(
        `<text x="${cbX + 30}" y="${(cbTop + cbH * t + 4).toFixed(1)}" font-family="Helvetica" font-size="11" fill="#142a40">${fmt(val)}</text>`,
      );
    }
    parts.push(`<text x="${cbX + 11}" y="${cbTop - 12}" text-anchor="middle" font-family="Helvetica" font-size="11" fill="#64768a">${esc(unit)}</text>`);
  } else if (cutoff !== undefined) {
    const cx = (padL + (W - padR)) / 2;
    const cy = (padT + (H - padB)) / 2;
    parts.push(
      `<text x="${cx.toFixed(1)}" y="${cy.toFixed(1)}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="16" font-weight="bold" fill="#155f9e">Дополнительное армирование не требуется</text>`,
    );
    parts.push(
      `<text x="${cx.toFixed(1)}" y="${(cy + 22).toFixed(1)}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="13" fill="#142a40">Требуемая As ≤ ${fmt(cutoff)} ${esc(unit)} — заданная сетка обеспечивает армирование</text>`,
    );
  }
  const beamNote =
    model.beams.length > 0
      ? `; коричневый пунктир — балки${
          field.startsWith('as')
            ? ' (армирование не подбирается)'
            : field === 'mx' || field === 'my' || field === 'mxy'
              ? ' (моменты плиты не показаны)'
              : ''
        }`
      : '';
  const footprintNote =
    'Красные точки — колонны; оранжевый пунктир — пилоны; зелёный — стена; чёрный контур — плита и проёмы' +
    beamNote;
  const cutoffNote =
    cutoff !== undefined
      ? ` · шкала отсечена снизу: As ≥ ${fmt(cutoff)} ${unit}, зоны ниже границы не показаны`
      : '';
  parts.push(
    `<text x="${padL}" y="${H - 12}" font-family="Helvetica" font-size="10" fill="#64768a">${esc(footprintNote + cutoffNote)}</text>`,
  );
  parts.push('</svg>');
  return parts.join('');
}

/** Карта прогибов. */
export function renderDeflectionMap(model: ParsedSlabDxf, cells: readonly FeaCell[]): string {
  return renderMapSvg(model, cells, 'w', 'Прогибы плиты w, мм (вниз +) — МКЭ, треугольная сетка', 'мм', 'sequential');
}

/** Карта моментов Mx. */
export function renderMxMap(model: ParsedSlabDxf, cells: readonly FeaCell[]): string {
  return renderMapSvg(model, cells, 'mx', 'Изгибающие моменты Mx, тс·м/м (растянут низ +)', 'тс·м/м', 'diverging');
}

/** Карта моментов My. */
export function renderMyMap(model: ParsedSlabDxf, cells: readonly FeaCell[]): string {
  return renderMapSvg(model, cells, 'my', 'Изгибающие моменты My, тс·м/м (растянут низ +)', 'тс·м/м', 'diverging');
}

/** Общая карта требуемой арматуры 2×2. */
export function renderRebarComposite(model: ParsedSlabDxf, cells: readonly DesignedCell[]): string {
  const panels = [
    renderMapSvg(model, cells, 'asBottomX', 'As снизу по X (Mx > 0), см²/м', 'см²/м', 'blue', true),
    renderMapSvg(model, cells, 'asBottomY', 'As снизу по Y (My > 0), см²/м', 'см²/м', 'blue', true),
    renderMapSvg(model, cells, 'asTopX', "A's сверху по X (Mx < 0), см²/м", 'см²/м', 'blue', true),
    renderMapSvg(model, cells, 'asTopY', "A's сверху по Y (My < 0), см²/м", 'см²/м', 'blue', true),
  ];
  const nested = panels.map((svg, i) => {
    const x = (i % 2) * W;
    const y = Math.floor(i / 2) * H;
    return svg.replace(
      /^<svg[^>]*>/,
      `<svg x="${x}" y="${y}" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">`,
    );
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${2 * W} ${2 * H}" width="${2 * W}" height="${2 * H}"><rect x="0" y="0" width="${2 * W}" height="${2 * H}" fill="#fff"/>${nested.join('')}</svg>`;
}


/** Карта требуемой арматуры с отсечением шкалы снизу по заданной (обеспеченной) площади. */
export function renderRebarCutoffMap(
  model: ParsedSlabDxf,
  cells: readonly DesignedCell[],
  field: 'asBottomX' | 'asBottomY' | 'asTopX' | 'asTopY',
  title: string,
  cutoffCm2PerM: number,
  subtitle: string,
): string {
  return renderMapSvg(model, cells, field, title, 'см²/м', 'blue', false, {
    cutoff: cutoffCm2PerM,
    subtitle,
  });
}

/** Схема исходных данных: контур плиты, отверстия, опоры и нагрузки. */
export function renderInputDiagram(model: ParsedSlabDxf): string {
  const W = 1200;
  const H = 700;
  const slabPts = model.slab.pts;
  const xs = slabPts.map((p) => p[0]);
  const ys = slabPts.map((p) => p[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const padL = 50;
  const padR = 300;
  const padT = 70;
  const padB = 45;
  const k = Math.min((W - padL - padR) / (maxX - minX), (H - padT - padB) / (maxY - minY));
  const ox = padL + (W - padL - padR - (maxX - minX) * k) / 2;
  const oy = padT + maxY * k + (H - padT - padB - (maxY - minY) * k) / 2;
  const X = (x: number): number => ox + x * k;
  const Y = (y: number): number => oy - y * k;
  const dPath = (pts: readonly Pt[]): string =>
    `M ${pts.map((p) => `${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(' L ')} Z`;
  const parts: string[] = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">`);
  const clipD = [dPath(slabPts), ...model.openings.map((o) => dPath(o.pts))].join(' ');
  parts.push(`<defs><clipPath id="slabclip-input"><path d="${clipD}" clip-rule="evenodd"/></clipPath></defs>`);
  parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="#fff"/>`);
  parts.push(
    `<text x="${padL}" y="30" font-family="Helvetica, Arial, sans-serif" font-size="19" font-weight="bold" fill="#142a40">Схема исходных данных по DXF</text>`,
  );
  parts.push(
    `<text x="${padL}" y="52" font-family="Helvetica, Arial, sans-serif" font-size="12" fill="#64768a">Контур плиты, отверстия, опоры и нагрузки (слои SLAB_/SUP_/LOAD_)</text>`,
  );
  // плита
  parts.push(`<path d="${dPath(slabPts)}" fill="#eef5fb" stroke="#142a40" stroke-width="2"/>`);
  // нагрузки
  const loadColors: Record<string, { fill: string; stroke: string }> = {
    P: { fill: 'rgba(100,118,138,0.20)', stroke: '#64768a' },
    D: { fill: 'rgba(18,180,214,0.20)', stroke: '#0b7f97' },
    V: { fill: 'rgba(240,160,40,0.22)', stroke: '#a15c00' },
    TOTAL: { fill: 'rgba(27,115,187,0.16)', stroke: '#1b73bb' },
  };
  parts.push('<g clip-path="url(#slabclip-input)">');
  for (const load of model.loads) {
    const colors = loadColors[load.category] ?? loadColors.TOTAL;
    parts.push(
      `<path d="${dPath(load.polygon.pts)}" fill="${colors?.fill ?? 'rgba(27,115,187,0.16)'}" stroke="${colors?.stroke ?? '#1b73bb'}" stroke-width="1.2" stroke-dasharray="5 4"/>`,
    );
  }
  parts.push('</g>');
  // балки — часть плиты с повышенной жёсткостью
  for (const beam of model.beams) {
    const c = beam.polygon.centroid;
    parts.push(
      `<path d="${dPath(beam.polygon.pts)}" fill="rgba(123,79,42,0.20)" stroke="#7a4e1d" stroke-width="1.8" stroke-linejoin="round"/>`,
    );
    parts.push(
      `<text x="${X(c[0]).toFixed(1)}" y="${Y(c[1]).toFixed(1)}" text-anchor="middle" font-family="Helvetica" font-size="10" font-weight="bold" fill="#5d3a12" stroke="#fff" stroke-width="3" paint-order="stroke">${esc(`${beam.layer} · H=${beam.heightMm} мм`)}</text>`,
    );
  }
  // отверстия
  for (const o of model.openings) {
    parts.push(`<path d="${dPath(o.pts)}" fill="#fff" stroke="#64768a" stroke-width="1.6"/>`);
  }
  // стены и пилоны (контуры, обрезаются плитой естественно)
  for (const s of model.walls) {
    parts.push(`<path d="${dPath(s.pts)}" fill="rgba(45,124,49,0.45)" stroke="#2d7c31" stroke-width="1.6"/>`);
  }
  for (const s of model.pylons) {
    parts.push(`<path d="${dPath(s.pts)}" fill="rgba(230,145,56,0.55)" stroke="#a15c00" stroke-width="1.6"/>`);
  }
  for (const s of model.columns) {
    parts.push(
      `<circle cx="${X(s.centroid[0]).toFixed(1)}" cy="${Y(s.centroid[1]).toFixed(1)}" r="4.5" fill="#c0392b" stroke="#fff" stroke-width="1"/>`,
    );
  }
  // линейные нагрузки
  for (const load of model.lineLoads) {
    const pts = load.closed ? [...load.pts, load.pts[0]!] : load.pts;
    const d = `M ${pts.map((p) => `${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(' L ')}`;
    parts.push(`<path d="${d}" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round" stroke-linejoin="round" opacity="0.85"/>`);
    parts.push(`<path d="${d}" fill="none" stroke="#7b1fa2" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`);
    // засечки в серединах отрезков
    for (let i = 0; i < pts.length - 1; i += 1) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      const x1 = X(a[0]); const y1 = Y(a[1]);
      const x2 = X(b[0]); const y2 = Y(b[1]);
      const dx = x2 - x1; const dy = y2 - y1;
      const len = Math.hypot(dx, dy);
      if (len < 1) continue;
      const nx = -dy / len; const ny = dx / len;
      const px = (x1 + x2) / 2; const py = (y1 + y2) / 2;
      parts.push(`<line x1="${(px - nx * 6).toFixed(1)}" y1="${(py - ny * 6).toFixed(1)}" x2="${(px + nx * 6).toFixed(1)}" y2="${(py + ny * 6).toFixed(1)}" stroke="#7b1fa2" stroke-width="1.8" stroke-linecap="round"/>`);
    }
    const first = pts[0]!;
    const last = pts[pts.length - 1]!;
    const mid: Pt = pts.length === 2
      ? [(first[0] + last[0]) / 2, (first[1] + last[1]) / 2]
      : [last[0], (first[1] + last[1]) / 2];
    let lx = X(mid[0]);
    let ly = Y(mid[1]) - 10;
    if (pts.length === 2 && Math.abs(last[0] - first[0]) < Math.abs(last[1] - first[1])) {
      lx += 38;
      ly += 4;
    }
    const cat = `${load.category}: `;
    const label = `${cat}q = ${load.qDesign.toFixed(2)} тс/м`;
    parts.push(
      `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="middle" font-family="Helvetica" font-size="10.5" font-weight="bold" fill="#7b1fa2" stroke="#fff" stroke-width="3" paint-order="stroke">${esc(label)}</text>`,
    );
  }
  // сосредоточенные нагрузки
  for (const load of model.pointLoads) {
    const px = X(load.point[0]);
    const py = Y(load.point[1]);
    parts.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="6" fill="#fff" stroke="#c2185b" stroke-width="2.4"/>`);
    parts.push(`<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="2" fill="#c2185b"/>`);
    parts.push(`<line x1="${(px - 9).toFixed(1)}" y1="${py.toFixed(1)}" x2="${(px + 9).toFixed(1)}" y2="${py.toFixed(1)}" stroke="#c2185b" stroke-width="1.6"/>`);
    parts.push(`<line x1="${px.toFixed(1)}" y1="${(py - 9).toFixed(1)}" x2="${px.toFixed(1)}" y2="${(py + 9).toFixed(1)}" stroke="#c2185b" stroke-width="1.6"/>`);
    const label = `${load.category}: ${load.fDesign.toFixed(2)} тс`;
    parts.push(
      `<text x="${(px + 9).toFixed(1)}" y="${(py + 16).toFixed(1)}" font-family="Helvetica" font-size="10.5" font-weight="bold" fill="#c2185b" stroke="#fff" stroke-width="3" paint-order="stroke">${esc(label)}</text>`,
    );
  }
  // подписи площадных нагрузок
  for (const load of model.loads) {
    const c = load.polygon.centroid;
    const cat = load.category === 'TOTAL' ? '' : `${load.category}: `;
    const label = `${cat}${load.qDesign.toFixed(2)} тс/м²`;
    parts.push(
      `<text x="${X(c[0]).toFixed(1)}" y="${Y(c[1]).toFixed(1)}" text-anchor="middle" font-family="Helvetica" font-size="11" font-weight="bold" fill="#155f9e" stroke="#fff" stroke-width="3" paint-order="stroke">${esc(label)}</text>`,
    );
  }
  // легенда справа
  const lx = W - padR + 24;
  let ly = 88;
  const line = (text: string, color = '#142a40', size = 12, bold = false): void => {
    parts.push(
      `<text x="${lx}" y="${ly}" font-family="Helvetica, Arial, sans-serif" font-size="${size}" ${bold ? 'font-weight="bold"' : ''} fill="${color}">${esc(text)}</text>`,
    );
    ly += 18;
  };
  line('Исходные данные', '#142a40', 14, true);
  line(`Плита: ${model.slab.areaM2.toFixed(2)} м²`, '#142a40', 12);
  line(`Проёмы: ${model.openings.length} (${(model.slab.areaM2 - model.netAreaM2).toFixed(2)} м²)`, '#142a40', 12);
  line(`Чистая площадь: ${model.netAreaM2.toFixed(2)} м²`, '#142a40', 12);
  ly += 6;
  line('Опоры', '#142a40', 12, true);
  line(`● колонны: ${model.columns.length}`, '#c0392b', 12);
  line(`▭ пилоны: ${model.pylons.length}`, '#a15c00', 12);
  line(`▭ стены: ${model.walls.length}`, '#2d7c31', 12);
  if (model.beams.length > 0) {
    line(`▭ балки: ${model.beams.length}`, '#7a4e1d', 12);
    const seenBeam = new Set<string>();
    for (const beam of model.beams) {
      if (seenBeam.has(beam.layer)) continue;
      seenBeam.add(beam.layer);
      line(`  ${beam.layer}: H=${beam.heightMm} мм`, '#7a4e1d', 10.5);
    }
  }
  ly += 6;
  line('Нагрузки', '#142a40', 12, true);
  const seen = new Set<string>();
  for (const load of model.loads) {
    if (seen.has(load.layer)) continue;
    seen.add(load.layer);
    const g = load.gammaF !== 1 ? `, γf=${load.gammaF.toFixed(2)}` : '';
    line(`${load.layer}: ${load.qDesign.toFixed(2)} тс/м²${g}`, '#155f9e', 11);
  }
  const seenPoint = new Set<string>();
  for (const load of model.pointLoads) {
    if (seenPoint.has(load.layer)) continue;
    seenPoint.add(load.layer);
    const g = load.gammaF !== 1 ? `, γf=${load.gammaF.toFixed(2)}` : '';
    line(`● ${load.layer}: ${load.fDesign.toFixed(2)} тс${g}`, '#c2185b', 10.5);
  }
  const seenLine = new Set<string>();
  for (const load of model.lineLoads) {
    if (seenLine.has(load.layer)) continue;
    seenLine.add(load.layer);
    const g = load.gammaF !== 1 ? `, γf=${load.gammaF.toFixed(2)}` : '';
    line(`━ ${load.layer}: ${load.qDesign.toFixed(2)} тс/м${g}`, '#7b1fa2', 10.5);
  }
  parts.push(
    `<text x="${padL}" y="${H - 12}" font-family="Helvetica" font-size="10" fill="#64768a">Красные точки — колонны; оранжевый — пилоны; зелёный — стена; коричневый — балки; пунктир — площадные нагрузки; розовые маркеры — POINT; фиолетовые линии — LWPOLYLINE</text>`,
  );
  parts.push('</svg>');
  return parts.join('');
}


/** Схема нерегулярной треугольной сетки КЭ. */
export function renderMeshDiagram(model: ParsedSlabDxf, mesh: FeaMesh): string {
  const W = 1200;
  const H = 700;
  const slabPts = model.slab.pts;
  const xs = slabPts.map((p) => p[0]);
  const ys = slabPts.map((p) => p[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const padL = 50;
  const padR = 280;
  const padT = 70;
  const padB = 45;
  const k = Math.min((W - padL - padR) / (maxX - minX), (H - padT - padB) / (maxY - minY));
  const ox = padL + (W - padL - padR - (maxX - minX) * k) / 2;
  const oy = padT + maxY * k + (H - padT - padB - (maxY - minY) * k) / 2;
  const X = (x: number): number => ox + x * k;
  const Y = (y: number): number => oy - y * k;
  const dPath = (pts: readonly Pt[]): string =>
    `M ${pts.map((p) => `${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(' L ')} Z`;
  const parts: string[] = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">`);
  const clipD = [dPath(slabPts), ...model.openings.map((o) => dPath(o.pts))].join(' ');
  parts.push(`<defs><clipPath id="slabclip-mesh"><path d="${clipD}" clip-rule="evenodd"/></clipPath></defs>`);
  parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="#fff"/>`);
  parts.push(
    `<text x="${padL}" y="30" font-family="Helvetica, Arial, sans-serif" font-size="19" font-weight="bold" fill="#142a40">Сетка конечных элементов (нерегулярная треугольная)</text>`,
  );
  parts.push(
    `<text x="${padL}" y="52" font-family="Helvetica, Arial, sans-serif" font-size="12" fill="#64768a">Узлов: ${mesh.nodesMm.length} · элементов: ${mesh.triangles.length} · размер стороны КЭ: ${mesh.minEdgeMm.toFixed(0)}…${mesh.maxEdgeMm.toFixed(0)} мм</text>`,
  );
  parts.push(`<path d="${dPath(slabPts)}" fill="#eef5fb" stroke="#142a40" stroke-width="2"/>`);
  parts.push('<g clip-path="url(#slabclip-mesh)">');
  let edges = '';
  for (const t of mesh.triangles) {
    const a = mesh.nodesMm[t[0]];
    const b = mesh.nodesMm[t[1]];
    const c = mesh.nodesMm[t[2]];
    if (!a || !b || !c) continue;
    edges += `M${X(a[0]).toFixed(1)},${Y(a[1]).toFixed(1)} L${X(b[0]).toFixed(1)},${Y(b[1]).toFixed(1)} L${X(c[0]).toFixed(1)},${Y(c[1]).toFixed(1)} Z `;
  }
  parts.push(`<path d="${edges}" fill="none" stroke="#9fb4c7" stroke-width="0.6"/>`);
  for (const p of mesh.nodesMm) {
    parts.push(`<circle cx="${X(p[0]).toFixed(1)}" cy="${Y(p[1]).toFixed(1)}" r="1.3" fill="#1b73bb"/>`);
  }
  parts.push('</g>');
  for (const o of model.openings) parts.push(`<path d="${dPath(o.pts)}" fill="#fff" stroke="#142a40" stroke-width="1.7"/>`);
  for (const s of model.walls) parts.push(`<path d="${dPath(s.pts)}" fill="rgba(45,124,49,0.35)" stroke="#2d7c31" stroke-width="1.4"/>`);
  for (const s of model.pylons) parts.push(`<path d="${dPath(s.pts)}" fill="rgba(230,145,56,0.45)" stroke="#a15c00" stroke-width="1.2"/>`);
  for (const s of model.columns) {
    parts.push(`<circle cx="${X(s.centroid[0]).toFixed(1)}" cy="${Y(s.centroid[1]).toFixed(1)}" r="4.5" fill="#c0392b" stroke="#fff" stroke-width="1"/>`);
  }
  for (const b of model.beams) {
    parts.push(`<path d="${dPath(b.polygon.pts)}" fill="none" stroke="#7a4e1d" stroke-width="1.6" stroke-dasharray="5 3"/>`);
  }
  // легенда
  const lx = W - padR + 24;
  let ly = 100;
  const line = (text: string, color = '#142a40', bold = false): void => {
    parts.push(`<text x="${lx}" y="${ly}" font-family="Helvetica, Arial, sans-serif" font-size="12" ${bold ? 'font-weight="bold"' : ''} fill="${color}">${esc(text)}</text>`);
    ly += 19;
  };
  line('Сетка КЭ', '#142a40', true);
  line(`узлов: ${mesh.nodesMm.length}`, '#1b73bb');
  line(`треугольников: ${mesh.triangles.length}`, '#142a40');
  line(`макс. сторона: ${mesh.maxEdgeMm.toFixed(1)} мм`, '#142a40');
  line(`мин. сторона: ${mesh.minEdgeMm.toFixed(1)} мм`, '#142a40');
  line(`площадь: ${mesh.areaM2.toFixed(2)} м²`, '#142a40');
  ly += 8;
  line('Обозначения', '#142a40', true);
  line('— границы треугольных КЭ', '#64768a');
  line('● узлы сетки', '#1b73bb');
  line('● колонны (точечная опора)', '#c0392b');
  line('▭ пилоны (по площади)', '#a15c00');
  line('▭ стена (по площади)', '#2d7c31');
  parts.push(
    `<text x="${padL}" y="${H - 12}" font-family="Helvetica" font-size="10" fill="#64768a">Сетка Делоне с ограничением максимального размера КЭ; узлы добавлены на границах плиты, отверстий, опор и нагрузок</text>`,
  );
  parts.push('</svg>');
  return parts.join('');
}
