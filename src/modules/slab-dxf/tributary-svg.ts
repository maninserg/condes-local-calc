/**
 * SVG-карта грузовых площадей и сил N на вертикальные конструкции.
 */

import { fmtNumber } from '../../core/format';
import type { ParsedSlabDxf, Pt } from './dxf';
import type { TributaryResult, TributaryZone } from './tributary';

function esc(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const W = 1500;
const H = 820;
const FONT = 'Helvetica Neue, Helvetica, Arial, sans-serif';

function zoneColor(zone: TributaryZone, indexInKind: number): string {
  const hue = zone.kind === 'column' ? 207 : zone.kind === 'pylon' ? 28 : 130;
  const sat = zone.kind === 'column' ? 60 : zone.kind === 'pylon' ? 80 : 42;
  const lights =
    zone.kind === 'column'
      ? [78, 66, 84, 70, 62, 80]
      : zone.kind === 'pylon'
        ? [82, 70, 86, 73, 66, 79, 75, 85]
        : [66, 80, 54, 74, 60, 84];
  const light = lights[indexInKind % lights.length] ?? 70;
  const s = sat / 100;
  const l = light / 100;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const hp = hue / 60;
  const x = c * (1 - Math.abs((hp % 2) - 1));
  let r = 0;
  let g = 0;
  let b = 0;
  if (hp >= 0 && hp < 1) [r, g, b] = [c, x, 0];
  else if (hp < 2) [r, g, b] = [x, c, 0];
  else if (hp < 3) [r, g, b] = [0, c, x];
  else if (hp < 4) [r, g, b] = [0, x, c];
  else if (hp < 5) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const m = l - c / 2;
  const hex = (v: number): string =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${hex(r)}${hex(g)}${hex(b)}`;
}

export interface TributaryMapOptions {
  readonly title?: string;
  readonly subtitle?: string;
  readonly loadHeader?: string;
  readonly footer1?: string;
  readonly footer2?: string;
}

/**
 * Строит SVG: карту грузовых площадей с подписями S и N и таблицу по опорам.
 * @param model исходная модель плиты
 * @param result результат расчёта грузовых площадей
 * @param options заголовки и примечания
 */
export function renderTributaryMap(
  model: ParsedSlabDxf,
  result: TributaryResult,
  options: TributaryMapOptions = {},
): string {
  const slabPts = model.slab.pts;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of slabPts) {
    minX = Math.min(minX, p[0]);
    maxX = Math.max(maxX, p[0]);
    minY = Math.min(minY, p[1]);
    maxY = Math.max(maxY, p[1]);
  }
  const planX = 40;
  const planY = 118;
  const planW = 980;
  const planH = 620;
  const k = Math.min(planW / (maxX - minX), planH / (maxY - minY));
  const ox = planX + (planW - (maxX - minX) * k) / 2;
  const oy = planY + maxY * k + (planH - (maxY - minY) * k) / 2;
  const X = (x: number): number => ox + (x - minX) * k;
  const Y = (y: number): number => oy - (y - minY) * k;
  const dPath = (pts: readonly Pt[]): string =>
    `M ${pts.map((p) => `${X(p[0]).toFixed(2)},${Y(p[1]).toFixed(2)}`).join(' L ')} Z`;

  // цвета и номера внутри категории
  const colors: string[] = [];
  const counters = { column: 0, pylon: 0, wall: 0 };
  for (const z of result.zones) {
    const idx = counters[z.kind];
    counters[z.kind] = idx + 1;
    colors.push(zoneColor(z, idx));
  }

  const parts: string[] = [];
  parts.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">`);
  parts.push('<defs>');
  const clipD = [dPath(slabPts), ...model.openings.map((o) => dPath(o.pts))].join(' ');
  parts.push(`<clipPath id="tributary-clip"><path d="${clipD}" clip-rule="evenodd"/></clipPath>`);
  parts.push('</defs>');
  parts.push(`<rect x="0" y="0" width="${W}" height="${H}" fill="#ffffff"/>`);
  parts.push(
    `<text x="${planX}" y="40" font-family="${FONT}" font-size="26" font-weight="700" fill="#142a40">${esc(options.title ?? 'Грузовые площади и сила N на вертикальные конструкции')}</text>`,
  );
  parts.push(
    `<text x="${planX}" y="66" font-family="${FONT}" font-size="13" fill="#64768a">${esc(
      options.subtitle ??
        `Разбиение плиты по ближайшей опоре (Вороной) · сетка ${result.stepMm}×${result.stepMm} мм · чистая площадь ${fmtNumber(result.totalAreaM2, 2)} м² · нагрузки I ПС`,
    )}</text>`,
  );
  parts.push(`<line x1="${planX}" y1="84" x2="${W - 40}" y2="84" stroke="#d8e2ea" stroke-width="1.5"/>`);

  // зоны (полосы ячеек одного владельца)
  const { grid } = result;
  parts.push('<g clip-path="url(#tributary-clip)">');
  for (let j = 0; j < grid.ny; j += 1) {
    let i = 0;
    while (i < grid.nx) {
      const owner = grid.owner[j * grid.nx + i] ?? -1;
      if (owner < 0) {
        i += 1;
        continue;
      }
      let i2 = i + 1;
      while (i2 < grid.nx && grid.owner[j * grid.nx + i2] === owner) i2 += 1;
      const x0 = X(grid.minX + i * grid.stepMm);
      const x1 = X(grid.minX + i2 * grid.stepMm);
      const y1 = Y(grid.minY + j * grid.stepMm);
      const y0 = Y(grid.minY + (j + 1) * grid.stepMm);
      parts.push(
        `<rect x="${x0.toFixed(2)}" y="${y0.toFixed(2)}" width="${(x1 - x0 + 0.3).toFixed(2)}" height="${(y1 - y0 + 0.3).toFixed(2)}" fill="${colors[owner] ?? '#e8f2fb'}"/>`,
      );
      i = i2;
    }
  }
  parts.push('</g>');

  // контур плиты и проёмы
  parts.push(`<path d="${dPath(slabPts)}" fill="none" stroke="#142a40" stroke-width="2.8" stroke-linejoin="round"/>`);
  for (const op of model.openings) {
    parts.push(`<path d="${dPath(op.pts)}" fill="#ffffff" stroke="#142a40" stroke-width="2" stroke-linejoin="round"/>`);
  }

  // контуры опор
  for (const z of result.zones) {
    if (z.kind === 'column') {
      parts.push(`<path d="${dPath(z.footprint)}" fill="#16466f" stroke="#ffffff" stroke-width="1.4" stroke-linejoin="round"/>`);
    } else if (z.kind === 'pylon') {
      parts.push(`<path d="${dPath(z.footprint)}" fill="rgba(255,255,255,0.35)" stroke="#9a5600" stroke-width="1.9" stroke-linejoin="round"/>`);
    } else {
      parts.push(`<path d="${dPath(z.footprint)}" fill="rgba(255,255,255,0.35)" stroke="#1f6425" stroke-width="1.9" stroke-linejoin="round"/>`);
    }
  }

  // подписи зон: маркировка отдельно, затем S и N/q
  const fmtSigned = (v: number, d = 2): string => fmtNumber(v, d);
  for (const z of result.zones) {
    const lines =
      z.kind === 'wall' && z.qLinearTPerM !== undefined
        ? [
            { text: z.id, size: 13.5, fill: '#142a40' },
            { text: `S = ${fmtSigned(z.areaM2)} м²`, size: 10.5, fill: '#0f4c81' },
            { text: `q = ${fmtNumber(z.qLinearTPerM)} тс/м`, size: 10.5, fill: '#0f4c81' },
          ]
        : [
            { text: z.id, size: 13.5, fill: '#142a40' },
            { text: `S = ${fmtSigned(z.areaM2)} м²`, size: 10.5, fill: '#0f4c81' },
            { text: `N = ${fmtNumber(z.loadT)} тс`, size: 10.5, fill: '#0f4c81' },
          ];
    const lineGap = 13;
    const blockH = 12 + (lines.length - 1) * lineGap + 2;
    let lx = X(z.zoneCentroid[0]);
    let centerY: number;
    if (z.kind === 'column') {
      centerY = Y(z.supportCentroid[1]) - 16 - blockH / 2;
    } else {
      const dx = X(z.zoneCentroid[0]) - X(z.supportCentroid[0]);
      const dy = Y(z.zoneCentroid[1]) - Y(z.supportCentroid[1]);
      const len = Math.hypot(dx, dy) || 1;
      lx += (dx / len) * 36;
      centerY = Y(z.zoneCentroid[1]) + (dy / len) * 36;
    }
    const y0 = centerY - blockH / 2 + 10;
    lines.forEach((line, idx) => {
      const y = y0 + idx * lineGap;
      parts.push(
        `<text x="${lx.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="middle" font-family="${FONT}" font-size="${line.size}" font-weight="${idx === 0 ? 800 : 700}" fill="${line.fill}" stroke="#ffffff" stroke-width="3" stroke-linejoin="round" paint-order="stroke">${esc(line.text)}</text>`,
      );
    });
    // для стены N показываем в таблице справа
  }

  // правая панель: таблица
  const lx0 = 1040;
  const lx1 = 1460;
  parts.push(`<rect x="${lx0 - 12}" y="100" width="${lx1 - lx0 + 24}" height="676" rx="10" fill="#f7fafc" stroke="#d8e2ea" stroke-width="1.5"/>`);
  parts.push(`<text x="${lx0}" y="128" font-family="${FONT}" font-size="15" font-weight="700" fill="#142a40">Опоры, площадь и сила N</text>`);
  parts.push(
    `<text x="${lx0}" y="148" font-family="${FONT}" font-size="11" fill="#64768a">ΣS = ${fmtNumber(result.totalAreaM2)} м² · ΣN = ${fmtNumber(result.totalLoadT)} тс · опор ${result.zones.length}</text>`,
  );
  const areaColX = lx1 - 135;
  const loadColX = lx1;
  let ly = 168;
  parts.push(`<text x="${lx0}" y="${ly}" font-family="${FONT}" font-size="9.5" font-weight="600" fill="#64768a">ОПОРА</text>`);
  parts.push(`<text x="${areaColX}" y="${ly}" text-anchor="end" font-family="${FONT}" font-size="9.5" font-weight="600" fill="#64768a">ПЛОЩАДЬ</text>`);
  parts.push(`<text x="${lx1}" y="${ly}" text-anchor="end" font-family="${FONT}" font-size="9.5" font-weight="600" fill="#64768a">${esc(options.loadHeader ?? 'НАГРУЗКА I ПС')}</text>`);
  ly += 20;

  const categories: { kind: TributaryZone['kind']; title: string; totalLabel: string }[] = [
    { kind: 'column', title: 'Колонны', totalLabel: 'Итого по колоннам' },
    { kind: 'pylon', title: 'Пилоны', totalLabel: 'Итого по пилонам' },
    { kind: 'wall', title: 'Стены', totalLabel: 'Итого по стенам' },
  ];
  for (const cat of categories) {
    const items = result.zones
      .map((z, i) => ({ z, i }))
      .filter((x) => x.z.kind === cat.kind);
    if (items.length === 0) continue;
    const catArea = items.reduce((sum, x) => sum + x.z.areaM2, 0);
    const catLoad = items.reduce((sum, x) => sum + x.z.loadT, 0);
    const catLength = items.reduce((sum, x) => sum + (x.z.wallLengthM ?? 0), 0);
    parts.push(`<text x="${lx0}" y="${ly}" font-family="${FONT}" font-size="12.5" font-weight="700" fill="#142a40">${cat.title} — ${items.length}</text>`);
    ly += 6;
    parts.push(`<line x1="${lx0}" y1="${ly}" x2="${lx1}" y2="${ly}" stroke="#d8e2ea" stroke-width="1"/>`);
    ly += 16;
    for (const { z, i } of items) {
      const loadText =
        z.kind === 'wall' && z.qLinearTPerM !== undefined
          ? `q = ${fmtNumber(z.qLinearTPerM)} тс/м`
          : `N = ${fmtNumber(z.loadT)} тс`;
      parts.push(`<rect x="${lx0}" y="${ly - 9}" width="11" height="11" rx="2" fill="${colors[i]}" stroke="#8fa0b2" stroke-width="0.7"/>`);
      parts.push(`<text x="${lx0 + 18}" y="${ly}" font-family="${FONT}" font-size="11.5" font-weight="600" fill="#142a40">${esc(z.id)}</text>`);
      parts.push(`<text x="${areaColX}" y="${ly}" text-anchor="end" font-family="${FONT}" font-size="11.5" fill="#142a40">${fmtNumber(z.areaM2)} м² <tspan fill="#64768a">(${fmtNumber((z.areaM2 / Math.max(1e-9, result.totalAreaM2)) * 100, 1)} %)</tspan></text>`);
      parts.push(`<text x="${loadColX}" y="${ly}" text-anchor="end" font-family="${FONT}" font-size="11.5" fill="#155f9e">${loadText}</text>`);
      ly += 18;
    }
    const totalLoadText =
      cat.kind === 'wall' && catLength > 0
        ? `q = ${fmtNumber(catLoad / catLength)} тс/м`
        : `ΣN = ${fmtNumber(catLoad)} тс`;
    parts.push(`<text x="${lx0}" y="${ly}" font-family="${FONT}" font-size="11" font-weight="700" fill="#155f9e">${cat.totalLabel}: ${fmtNumber(catArea)} м² · ${totalLoadText}</text>`);
    ly += 26;
  }

  // примечание
  parts.push(
    `<text x="${planX}" y="${H - 28}" font-family="${FONT}" font-size="11" fill="#64768a">${esc(options.footer1 ?? 'Грузовая площадь — часть плиты, отнесённая к ближайшей опоре: колонны — по центру тяжести, пилоны и стены — по контуру; проёмы исключены.')}</text>`,
  );
  parts.push(
    `<text x="${planX}" y="${H - 10}" font-family="${FONT}" font-size="11" fill="#64768a">${esc(options.footer2 ?? 'N — сила I ПС: расчётные площадные нагрузки по зоне + сосредоточенные и линейные нагрузки, отнесённые к ближайшей опоре; для стены q = N / L (длина по осевой).')}</text>`,
  );
  parts.push('</svg>');
  return parts.join('');
}
