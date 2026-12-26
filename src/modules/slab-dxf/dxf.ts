/**
 * Разбор ASCII DXF плиты перекрытия.
 *
 * Слои:
 *  - SLAB_CONTOUR — наружный контур плиты;
 *  - SLAB_OPENING — отверстия;
 *  - SUP_COLUMN — колонны (точечная опора по центру тяжести);
 *  - SUP_PYLON — пилоны (площадная опора);
 *  - SUP_WALL — стены (площадная опора);
 *  - BEAM_<H> — балки: замкнутый контур в плане, H — высота от верха перекрытия, мм;
 *    балка не опора, а часть плиты с повышенной изгибной жёсткостью;
 *  - LOAD_AR_P/D/V_<qрасч>-<γf> — площадные нагрузки (тс/м², расчётное значение и γf);
 *  - LOAD_PT_P/D/V_<F>-<γf> — сосредоточенные нагрузки (POINT, тс);
 *  - LOAD_LN_P/D/V_<q>-<γf> — линейные нагрузки (LWPOLYLINE, тс/м);
 *  - совместимые алиасы: LOAD_P/D/V_<qрасч>-<γf> и LOAD_<q> (общая с γf = 1).
 */

export type Pt = [number, number];

export interface BBox {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

export interface DxfPolygon {
  readonly pts: readonly Pt[];
  readonly areaM2: number;
  readonly centroid: Pt;
  readonly bbox: BBox;
  readonly closed: boolean;
  readonly selfIntersects: boolean;
}

export interface DxfSupport extends DxfPolygon {
  readonly insideVertices: number;
  readonly partial: boolean;
}

/** Балка — замкнутый контур в плане и высота от верха перекрытия. */
export interface DxfBeam {
  readonly layer: string;
  /** Высота балки от верха перекрытия, мм. */
  readonly heightMm: number;
  readonly polygon: DxfPolygon;
}

export interface DxfLoad {
  readonly layer: string;
  readonly category: 'P' | 'D' | 'V' | 'TOTAL';
  /** Расчётное значение, тс/м². */
  readonly qDesign: number;
  /** Коэффициент надёжности по нагрузке γf. */
  readonly gammaF: number;
  /** Нормативное значение q/γf, тс/м². */
  readonly qNorm: number;
  readonly polygon: DxfPolygon;
}

/** Сосредоточенная нагрузка (POINT), тс. */
export interface DxfPointLoad {
  readonly layer: string;
  readonly category: 'P' | 'D' | 'V';
  /** Расчётная сила, тс. */
  readonly fDesign: number;
  readonly gammaF: number;
  /** Нормативная сила f/γf, тс. */
  readonly fNorm: number;
  readonly point: Pt;
}

/** Линейная нагрузка (LWPOLYLINE), тс/м. */
export interface DxfLineLoad {
  readonly layer: string;
  readonly category: 'P' | 'D' | 'V';
  /** Расчётная интенсивность, тс/м. */
  readonly qDesign: number;
  readonly gammaF: number;
  /** Нормативная интенсивность q/γf, тс/м. */
  readonly qNorm: number;
  readonly pts: readonly Pt[];
  readonly closed: boolean;
}

export interface ParsedSlabDxf {
  readonly slab: DxfPolygon;
  readonly netAreaM2: number;
  readonly openings: readonly DxfPolygon[];
  readonly columns: readonly DxfSupport[];
  readonly pylons: readonly DxfSupport[];
  readonly walls: readonly DxfSupport[];
  readonly beams: readonly DxfBeam[];
  readonly loads: readonly DxfLoad[];
  readonly pointLoads: readonly DxfPointLoad[];
  readonly lineLoads: readonly DxfLineLoad[];
  readonly warnings: readonly string[];
}

interface RawEntity {
  type: string;
  layer: string;
  pts: [number, number | null][];
  flags: number;
  hasBulge: boolean;
}

const CLOSE_TOL = 1e-3;

function signedArea(pts: readonly Pt[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    if (!a || !b) continue;
    s += a[0] * b[1] - b[0] * a[1];
  }
  return s / 2;
}

export function polygonAreaM2(pts: readonly Pt[]): number {
  return Math.abs(signedArea(pts)) / 1e6;
}

function polygonCentroid(pts: readonly Pt[]): Pt {
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    if (!p || !q) continue;
    const f = p[0] * q[1] - q[0] * p[1];
    a += f;
    cx += (p[0] + q[0]) * f;
    cy += (p[1] + q[1]) * f;
  }
  if (Math.abs(a) < 1e-9) return [0, 0];
  return [cx / (3 * a), cy / (3 * a)];
}

function polygonBBox(pts: readonly Pt[]): BBox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pts) {
    if (p[0] < minX) minX = p[0];
    if (p[0] > maxX) maxX = p[0];
    if (p[1] < minY) minY = p[1];
    if (p[1] > maxY) maxY = p[1];
  }
  return { minX, maxX, minY, maxY };
}

function dist(a: Pt, b: Pt): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}

function segmentsIntersect(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const orient = (p: Pt, q: Pt, r: Pt): number =>
    (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  return o1 * o2 < 0 && o3 * o4 < 0;
}

function selfIntersects(pts: readonly Pt[]): boolean {
  const n = pts.length;
  for (let i = 0; i < n; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    if (!a || !b) continue;
    for (let j = i + 2; j < n; j += 1) {
      if (i === 0 && j === n - 1) continue;
      const c = pts[j];
      const d = pts[(j + 1) % n];
      if (!c || !d) continue;
      if (segmentsIntersect(a, b, c, d)) return true;
    }
  }
  return false;
}

export function pointInPolygon(x: number, y: number, poly: readonly Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const pi = poly[i];
    const pj = poly[j];
    if (!pi || !pj) continue;
    if (pi[1] > y !== pj[1] > y) {
      const xInt = ((pj[0] - pi[0]) * (y - pi[1])) / (pj[1] - pi[1]) + pi[0];
      if (x < xInt) inside = !inside;
    }
  }
  return inside;
}

function distPointSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return dist(p, a);
  let t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

export function pointInOrOn(x: number, y: number, poly: readonly Pt[], tol = 0.5): boolean {
  if (pointInPolygon(x, y, poly)) return true;
  for (let i = 0; i < poly.length; i += 1) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    if (!a || !b) continue;
    if (distPointSegment([x, y], a, b) <= tol) return true;
  }
  return false;
}

function cleanPolygon(raw: readonly [number, number | null][], flags: number): {
  pts: Pt[];
  closed: boolean;
} {
  return cleanPolyline(raw, flags);
}

function cleanPolyline(raw: readonly [number, number | null][], flags: number): {
  pts: Pt[];
  closed: boolean;
} {
  const pts: Pt[] = [];
  for (const p of raw) if (Number.isFinite(p[0]) && p[1] !== null && Number.isFinite(p[1])) pts.push([p[0], p[1]]);
  let closed = (flags & 1) === 1;
  if (!closed && pts.length > 1) {
    const a = pts[0];
    const b = pts[pts.length - 1];
    if (a && b && dist(a, b) <= CLOSE_TOL) closed = true;
  }
  const cleaned: Pt[] = [];
  for (const p of pts) {
    const last = cleaned[cleaned.length - 1];
    if (!last || dist(last, p) > 1e-6) cleaned.push(p);
  }
  if (cleaned.length > 1) {
    const a = cleaned[0];
    const b = cleaned[cleaned.length - 1];
    if (a && b && dist(a, b) <= CLOSE_TOL) cleaned.pop();
  }
  return { pts: cleaned, closed };
}

function makePolygon(raw: RawEntity): DxfPolygon | null {
  if (raw.type !== 'LWPOLYLINE' && raw.type !== 'POLYLINE') return null;
  const { pts, closed } = cleanPolygon(raw.pts, raw.flags);
  if (pts.length < 3) return null;
  return {
    pts,
    areaM2: polygonAreaM2(pts),
    centroid: polygonCentroid(pts),
    bbox: polygonBBox(pts),
    closed,
    selfIntersects: selfIntersects(pts),
  };
}

/** Разбор имени слоя балки BEAM_<H> (высота от верха перекрытия, мм). */
export function parseBeamLayer(layer: string): number | null {
  const match = /^BEAM_(\d+(?:[.,]\d+)?)$/i.exec(layer);
  if (!match) return null;
  const height = Number((match[1] ?? '0').replace(',', '.'));
  return Number.isFinite(height) && height > 0 ? height : null;
}

/** Разбор имени слоя площадной нагрузки. */
export function parseLoadLayer(layer: string): {
  category: 'P' | 'D' | 'V' | 'TOTAL';
  qDesign: number;
  gammaF: number;
} | null {
  const named = /^LOAD_(?:AR_)?(P|D|V)_(\d+(?:[.,]\d+)?)(?:-(\d+(?:[.,]\d+)?))?$/i.exec(layer);
  if (named) {
    return {
      category: (named[1]?.toUpperCase() ?? 'P') as 'P' | 'D' | 'V',
      qDesign: Number((named[2] ?? '0').replace(',', '.')),
      gammaF: named[3] ? Number(named[3].replace(',', '.')) : 1,
    };
  }
  const legacy = /^LOAD_(\d+(?:[.,]\d+)?)$/i.exec(layer);
  if (legacy) {
    return {
      category: 'TOTAL',
      qDesign: Number((legacy[1] ?? '0').replace(',', '.')),
      gammaF: 1,
    };
  }
  return null;
}

function parseTypedLayer(layer: string, token: 'PT' | 'LN'): {
  category: 'P' | 'D' | 'V';
  value: number;
  gammaF: number;
} | null {
  const match = new RegExp(
    `^LOAD_${token}_(P|D|V)_(\\d+(?:[.,]\\d+)?)(?:-(\\d+(?:[.,]\\d+)?))?$`,
    'i',
  ).exec(layer);
  if (!match) return null;
  return {
    category: (match[1]?.toUpperCase() ?? 'P') as 'P' | 'D' | 'V',
    value: Number((match[2] ?? '0').replace(',', '.')),
    gammaF: match[3] ? Number(match[3].replace(',', '.')) : 1,
  };
}

/** Разбор имени слоя сосредоточенной нагрузки (LOAD_PT_...). */
export function parsePointLoadLayer(layer: string): {
  category: 'P' | 'D' | 'V';
  fDesign: number;
  gammaF: number;
} | null {
  const parsed = parseTypedLayer(layer, 'PT');
  return parsed ? { category: parsed.category, fDesign: parsed.value, gammaF: parsed.gammaF } : null;
}

/** Разбор имени слоя линейной нагрузки (LOAD_LN_...). */
export function parseLineLoadLayer(layer: string): {
  category: 'P' | 'D' | 'V';
  qDesign: number;
  gammaF: number;
} | null {
  const parsed = parseTypedLayer(layer, 'LN');
  return parsed ? { category: parsed.category, qDesign: parsed.value, gammaF: parsed.gammaF } : null;
}

interface ParseOutcome {
  readonly entities: readonly RawEntity[];
}

function readEntities(text: string): ParseOutcome {
  if (text.includes('\u0000')) throw new Error('Бинарный DXF не поддерживается — нужен ASCII DXF.');
  const lines = text.split(/\r?\n/);
  const pairs: [string, string][] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    pairs.push([(lines[i] ?? '').trim(), (lines[i + 1] ?? '').trim()]);
  }
  let section: string | null = null;
  const entities: RawEntity[] = [];
  let cur: RawEntity | null = null;
  for (let i = 0; i < pairs.length; i += 1) {
    const [code, value] = pairs[i] ?? ['', ''];
    if (code === '0' && value === 'SECTION') {
      section = pairs[i + 1]?.[1] ?? null;
      continue;
    }
    if (code === '0' && value === 'ENDSEC') {
      if (cur) {
        entities.push(cur);
        cur = null;
      }
      section = null;
      continue;
    }
    if (section !== 'ENTITIES') continue;
    if (code === '0') {
      if (cur) entities.push(cur);
      cur = { type: value, layer: '0', pts: [], flags: 0, hasBulge: false };
      continue;
    }
    if (!cur) continue;
    if (code === '8') cur.layer = value;
    else if (code === '70') cur.flags = Number(value);
    else if (code === '10') cur.pts.push([Number(value), null]);
    else if (code === '20') {
      const last = cur.pts[cur.pts.length - 1];
      if (last && last[1] === null) last[1] = Number(value);
    } else if (code === '42') cur.hasBulge = true;
  }
  if (cur) entities.push(cur);
  return { entities };
}

/**
 * Разбирает DXF и извлекает модель плиты.
 * @param text содержимое ASCII DXF
 */
export function parseSlabDxf(text: string): { model?: ParsedSlabDxf; error?: string } {
  let entities: readonly RawEntity[];
  try {
    entities = readEntities(text).entities;
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
  if (entities.length === 0) return { error: 'В файле DXF не найдено объектов в разделе ENTITIES.' };

  const warnings: string[] = [];
  const byLayer = new Map<string, RawEntity[]>();
  for (const e of entities) {
    if (e.type !== 'LWPOLYLINE' && e.type !== 'POLYLINE' && e.type !== 'LINE' && e.type !== 'CIRCLE') {
      continue;
    }
    const list = byLayer.get(e.layer) ?? [];
    list.push(e);
    byLayer.set(e.layer, list);
  }

  const polysOf = (layer: string): DxfPolygon[] => {
    const out: DxfPolygon[] = [];
    for (const e of byLayer.get(layer) ?? []) {
      if (e.hasBulge) warnings.push(`Слой ${layer}: дуговые сегменты полилинии не поддерживаются.`);
      if (e.type === 'LINE' || e.type === 'CIRCLE') {
        warnings.push(`Слой ${layer}: сущность ${e.type} пока не поддерживается — используйте замкнутую LWPOLYLINE.`);
        continue;
      }
      const poly = makePolygon(e);
      if (!poly) {
        warnings.push(`Слой ${layer}: контур с менее чем 3 вершинами пропущен.`);
        continue;
      }
      if (!poly.closed) warnings.push(`Слой ${layer}: контур не замкнут — замкните полилинию.`);
      out.push(poly);
    }
    return out;
  };

  const slabList = polysOf('SLAB_CONTOUR');
  if (slabList.length !== 1) return { error: `На слое SLAB_CONTOUR должен быть 1 контур плиты, найдено ${slabList.length}.` };
  const slab = slabList[0];
  if (!slab) return { error: 'Контур плиты не найден.' };
  if (slab.selfIntersects) return { error: 'Контур плиты самопересекается.' };

  const openings = polysOf('SLAB_OPENING');
  for (const op of openings) {
    if (op.selfIntersects) warnings.push('Отверстие самопересекается.');
    if (!op.centroid || !pointInOrOn(op.centroid[0], op.centroid[1], slab.pts, 0.5)) {
      warnings.push('Отверстие выходит за контур плиты — будет проигнорировано в области плиты.');
    }
  }
  const netAreaM2 = slab.areaM2 - openings.filter((o) => pointInOrOn(o.centroid[0], o.centroid[1], slab.pts, 0.5)).reduce((s, o) => s + o.areaM2, 0);

  const supportsOf = (layer: string, kindName: string): DxfSupport[] => {
    const out: DxfSupport[] = [];
    const list = polysOf(layer);
    list.forEach((poly, index) => {
      const inside = poly.pts.filter((p) => pointInOrOn(p[0], p[1], slab.pts, 0.5)).length;
      const partial = inside < poly.pts.length;
      if (partial) {
        warnings.push(
          `${kindName} №${index + 1} (центр ${Math.round(poly.centroid[0])}; ${Math.round(poly.centroid[1])}) выступает за контур плиты — обрезается по контуру.`,
        );
      }
      out.push({ ...poly, insideVertices: inside, partial });
    });
    return out;
  };

  const columns = supportsOf('SUP_COLUMN', 'Колонна');
  const pylons = supportsOf('SUP_PYLON', 'Пилон');
  const walls = supportsOf('SUP_WALL', 'Стена');
  if (columns.length + pylons.length + walls.length === 0) {
    return { error: 'Не заданы опоры: нужны слои SUP_COLUMN, SUP_PYLON или SUP_WALL.' };
  }
  for (const col of columns) {
    if (!pointInOrOn(col.centroid[0], col.centroid[1], slab.pts, 0.5)) {
      warnings.push(`Колонна в (${Math.round(col.centroid[0])}; ${Math.round(col.centroid[1])}) центром вне плиты — не учитывается.`);
    }
  }

  const beams: DxfBeam[] = [];
  for (const [layer, list] of byLayer) {
    const heightMm = parseBeamLayer(layer);
    if (heightMm === null) continue;
    for (const e of list) {
      if (e.type !== 'LWPOLYLINE' && e.type !== 'POLYLINE') {
        warnings.push(`Слой ${layer}: балка задаётся замкнутой LWPOLYLINE.`);
        continue;
      }
      if (e.hasBulge) warnings.push(`Слой ${layer}: дуговые сегменты балки заменены прямой.`);
      const poly = makePolygon(e);
      if (!poly) {
        warnings.push(`Слой ${layer}: контур балки пропущен (менее 3 вершин).`);
        continue;
      }
      if (!poly.closed) {
        warnings.push(`Слой ${layer}: контур балки должен быть замкнут — балка пропущена.`);
        continue;
      }
      if (poly.selfIntersects) {
        warnings.push(`Слой ${layer}: контур балки самопересекается — балка пропущена.`);
        continue;
      }
      if (!pointInOrOn(poly.centroid[0], poly.centroid[1], slab.pts, 0.5)) {
        warnings.push(`Слой ${layer}: балка вне плиты — пропущена.`);
        continue;
      }
      beams.push({ layer, heightMm, polygon: poly });
    }
  }

  const loads: DxfLoad[] = [];
  for (const [layer, list] of byLayer) {
    const info = parseLoadLayer(layer);
    if (!info) continue;
    for (const e of list) {
      if (e.type !== 'LWPOLYLINE' && e.type !== 'POLYLINE') continue;
      const poly = makePolygon(e);
      if (!poly) continue;
      if (!poly.closed) warnings.push(`Слой ${layer}: полигон нагрузки не замкнут.`);
      const inside = poly.pts.some((p) => pointInOrOn(p[0], p[1], slab.pts, 0.5)) || pointInOrOn(poly.centroid[0], poly.centroid[1], slab.pts, 0.5);
      if (!inside) warnings.push(`Полигон нагрузки на слое ${layer} находится вне плиты.`);
      loads.push({
        layer,
        category: info.category,
        qDesign: info.qDesign,
        gammaF: info.gammaF > 0 ? info.gammaF : 1,
        qNorm: info.qDesign / (info.gammaF > 0 ? info.gammaF : 1),
        polygon: poly,
      });
    }
  }
  if (loads.length === 0 && entities.every((e) => !parsePointLoadLayer(e.layer) && !parseLineLoadLayer(e.layer))) {
    warnings.push('Нагрузки не заданы: расчёт выполняется без внешней нагрузки.');
  }

  const pointLoads: DxfPointLoad[] = [];
  const lineLoads: DxfLineLoad[] = [];
  for (const e of entities) {
    const pointInfo = parsePointLoadLayer(e.layer);
    if (pointInfo) {
      if (e.type !== 'POINT') {
        warnings.push(`Слой ${e.layer}: сосредоточенная нагрузка задаётся сущностью POINT.`);
        continue;
      }
      const rawPt = e.pts.find((p) => Number.isFinite(p[0]) && p[1] !== null && Number.isFinite(p[1]));
      if (!rawPt || rawPt[1] === null) continue;
      const point: Pt = [rawPt[0], rawPt[1]];
      if (!pointInOrOn(point[0], point[1], slab.pts, 1)) {
        warnings.push(`Точка нагрузки на слое ${e.layer} (${Math.round(point[0])}; ${Math.round(point[1])}) вне плиты — не учитывается.`);
        continue;
      }
      const gf = pointInfo.gammaF > 0 ? pointInfo.gammaF : 1;
      pointLoads.push({
        layer: e.layer,
        category: pointInfo.category,
        fDesign: pointInfo.fDesign,
        gammaF: gf,
        fNorm: pointInfo.fDesign / gf,
        point,
      });
      continue;
    }
    const lineInfo = parseLineLoadLayer(e.layer);
    if (lineInfo) {
      if (e.type !== 'LWPOLYLINE' && e.type !== 'POLYLINE') {
        warnings.push(`Слой ${e.layer}: линейная нагрузка задаётся полилинией LWPOLYLINE.`);
        continue;
      }
      if (e.hasBulge) warnings.push(`Слой ${e.layer}: дуговые сегменты полилинии заменены прямой.`);
      const { pts, closed } = cleanPolyline(e.pts, e.flags);
      if (pts.length < 2) {
        warnings.push(`Слой ${e.layer}: линейная нагрузка пропущена (менее 2 вершин).`);
        continue;
      }
      if (!pts.some((p) => pointInOrOn(p[0], p[1], slab.pts, 1))) {
        warnings.push(`Линейная нагрузка на слое ${e.layer} находится вне плиты.`);
      }
      const gf = lineInfo.gammaF > 0 ? lineInfo.gammaF : 1;
      lineLoads.push({
        layer: e.layer,
        category: lineInfo.category,
        qDesign: lineInfo.qDesign,
        gammaF: gf,
        qNorm: lineInfo.qDesign / gf,
        pts,
        closed,
      });
    }
  }

  return {
    model: { slab, netAreaM2, openings, columns, pylons, walls, beams, loads, pointLoads, lineLoads, warnings },
  };
}
