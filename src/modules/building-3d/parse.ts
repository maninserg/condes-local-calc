/**
 * Разбор поэтажных DXF здания: имена файлов F<этаж>_H<высота>.dxf
 * и согласованные слои конструктивных элементов.
 */

export interface Pt2 {
  readonly x: number;
  readonly y: number;
}

export interface Poly2 {
  readonly pts: readonly Pt2[];
  readonly closed: boolean;
}

export interface WallItem {
  readonly layer: string;
  readonly thicknessMm: number;
  readonly concrete: string;
  readonly poly: Poly2;
}

export interface PylonItem {
  readonly layer: string;
  readonly thicknessMm: number;
  readonly concrete: string;
  readonly poly: Poly2;
}

export interface OpeningItem {
  readonly layer: string;
  /** Низ проёма от уровня плиты (пола), мм. */
  readonly bottomMm: number;
  readonly heightMm: number;
  readonly poly: Poly2;
}

export interface SlabItem {
  readonly layer: string;
  readonly thicknessMm: number;
  readonly concrete: string;
  readonly zOffsetMm: number;
  readonly poly: Poly2;
}

export interface SlabOpeningItem {
  readonly layer: string;
  readonly zOffsetMm: number;
  readonly poly: Poly2;
  readonly foundation: boolean;
}

export interface FloorPlan {
  readonly floor: number;
  readonly heightMm: number;
  readonly fileName: string;
  readonly walls: readonly WallItem[];
  readonly pylons: readonly PylonItem[];
  readonly openings: readonly OpeningItem[];
  readonly slabs: readonly SlabItem[];
  readonly foundationSlabs: readonly SlabItem[];
  readonly slabOpenings: readonly SlabOpeningItem[];
  readonly warnings: readonly string[];
}

export interface ArchiveDxfFile {
  readonly name: string;
  readonly text: string;
}

export interface ParsedBuilding {
  readonly floors: readonly FloorPlan[];
  readonly warnings: readonly string[];
}

const NAME_RE = /^F(-?\d+)_H(\d+(?:[.,]\d+)?)\.dxf$/i;
const WALL_RE = /^WALL_(\d+(?:[.,]\d+)?)_(B\d+)$/i;
const PYLON_RE = /^PYLON_(\d+(?:[.,]\d+)?)_(B\d+)$/i;
// WOPEN_<низ от уровня плиты>_<высота>; старый формат WOPEN_<высота> -> низ 0
const WOPEN_RE = /^WOPEN_(\d+(?:[.,]\d+)?)(?:_(\d+(?:[.,]\d+)?))?$/i;
const SLAB_RE = /^SLAB_(\d+(?:[.,]\d+)?)_(B\d+)(?:_Z([+-]?\d+(?:[.,]\d+)?))?$/i;
const FOUND_RE = /^FOUND_(\d+(?:[.,]\d+)?)_(B\d+)(?:_Z([+-]?\d+(?:[.,]\d+)?))?$/i;
const SLAB_OPEN_RE = /^SLAB_OPEN(?:([+-]?\d+(?:[.,]\d+)?))?$/i;
const FOUND_OPEN_RE = /^FOUND_OPEN(?:([+-]?\d+(?:[.,]\d+)?))?$/i;

function num(text: string | undefined): number {
  return Number((text ?? '0').replace(',', '.'));
}

/** Разбор имени файла F<этаж>_H<высота>.dxf. */
export function parseFloorFileName(name: string): { floor: number; heightMm: number } | null {
  const base = name.split(/[\\/]/).pop() ?? name;
  const match = NAME_RE.exec(base);
  if (!match) return null;
  const floor = Number(match[1]);
  const heightMm = num(match[2]);
  if (!Number.isFinite(floor) || !Number.isFinite(heightMm) || heightMm <= 0) return null;
  return { floor, heightMm };
}

interface RawEntity {
  type: string;
  layer: string;
  flags: number;
  pts: { x: number; y: number | null }[];
}

function readEntities(text: string): RawEntity[] {
  // Ищем только секцию ENTITIES, чтобы не разбирать тяжёлые таблицы AutoCAD
  const startMatch = /\r?\n\s*2\s*\r?\n\s*ENTITIES\s*\r?\n/i.exec(text);
  if (!startMatch) return [];
  const start = startMatch.index + startMatch[0].length;
  const rest = text.slice(start);
  const endMatch = /\r?\n\s*0\s*\r?\n\s*ENDSEC\s*\r?\n/i.exec(rest);
  const body = endMatch ? rest.slice(0, endMatch.index) : rest;
  const lines = body.split(/\r?\n/);
  const out: RawEntity[] = [];
  let cur: RawEntity | null = null;
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = (lines[i] ?? '').trim();
    const value = (lines[i + 1] ?? '').trim();
    if (code === '0') {
      if (cur) out.push(cur);
      cur = { type: value, layer: '0', flags: 0, pts: [] };
      continue;
    }
    if (!cur) continue;
    if (code === '8') cur.layer = value;
    else if (code === '70') cur.flags = Number(value);
    else if (code === '10') cur.pts.push({ x: Number(value), y: null });
    else if (code === '20') {
      const last = cur.pts[cur.pts.length - 1];
      if (last && last.y === null) last.y = Number(value);
    }
  }
  if (cur) out.push(cur);
  return out;
}

function cleanPoly(entity: RawEntity): Poly2 | null {
  const pts: Pt2[] = [];
  for (const p of entity.pts) {
    if (!Number.isFinite(p.x) || p.y === null || !Number.isFinite(p.y)) continue;
    const last = pts[pts.length - 1];
    if (last && Math.hypot(last.x - p.x, last.y - p.y) < 1e-6) continue;
    pts.push({ x: p.x, y: p.y });
  }
  let closed = (entity.flags & 1) === 1;
  if (!closed && pts.length > 1) {
    const a = pts[0]!;
    const b = pts[pts.length - 1]!;
    if (Math.hypot(a.x - b.x, a.y - b.y) <= 1.0) closed = true;
  }
  if (closed && pts.length > 1) {
    const a = pts[0]!;
    const b = pts[pts.length - 1]!;
    if (Math.hypot(a.x - b.x, a.y - b.y) <= 1.0) pts.pop();
  }
  if (pts.length === 0) return null;
  return { pts, closed };
}

/** Разбор одного DXF-файла этажа. */
export function parseFloorDxf(file: ArchiveDxfFile): { floor?: FloorPlan; warning?: string } {
  const info = parseFloorFileName(file.name);
  if (!info) return { warning: `Файл ${file.name} пропущен: имя должно быть F<этаж>_H<высота>.dxf.` };
  const warnings: string[] = [];
  const walls: WallItem[] = [];
  const pylons: PylonItem[] = [];
  const openings: OpeningItem[] = [];
  const slabs: SlabItem[] = [];
  const foundationSlabs: SlabItem[] = [];
  const slabOpenings: SlabOpeningItem[] = [];

  const ents = readEntities(file.text).filter((e) => e.type === 'LWPOLYLINE');
  for (const e of ents) {
    const poly = cleanPoly(e);
    if (!poly) continue;
    const layer = e.layer;
    let m: RegExpExecArray | null;
    if ((m = WALL_RE.exec(layer))) {
      if (poly.pts.length < 2) { warnings.push(`${layer}: стена с менее чем 2 вершинами пропущена.`); continue; }
      walls.push({ layer, thicknessMm: num(m[1]), concrete: m[2]!.toUpperCase(), poly });
      continue;
    }
    if ((m = PYLON_RE.exec(layer))) {
      if (poly.pts.length < 2) { warnings.push(`${layer}: пилон с менее чем 2 вершинами пропущен.`); continue; }
      pylons.push({ layer, thicknessMm: num(m[1]), concrete: m[2]!.toUpperCase(), poly });
      continue;
    }
    if ((m = WOPEN_RE.exec(layer))) {
      if (poly.pts.length < 2) continue;
      const first = num(m[1]);
      const second = m[2] ? num(m[2]) : null;
      openings.push({
        layer,
        bottomMm: second === null ? 0 : first,
        heightMm: second === null ? first : second,
        poly,
      });
      continue;
    }
    if ((m = SLAB_RE.exec(layer))) {
      if (poly.pts.length < 3 || !poly.closed) { warnings.push(`${layer}: контур плиты должен быть замкнут.`); continue; }
      slabs.push({ layer, thicknessMm: num(m[1]), concrete: m[2]!.toUpperCase(), zOffsetMm: m[3] ? num(m[3]) : 0, poly });
      continue;
    }
    if ((m = FOUND_RE.exec(layer))) {
      if (poly.pts.length < 3 || !poly.closed) { warnings.push(`${layer}: контур фундаментной плиты должен быть замкнут.`); continue; }
      foundationSlabs.push({ layer, thicknessMm: num(m[1]), concrete: m[2]!.toUpperCase(), zOffsetMm: m[3] ? num(m[3]) : 0, poly });
      continue;
    }
    if ((m = SLAB_OPEN_RE.exec(layer))) {
      if (poly.pts.length < 3 || !poly.closed) { warnings.push(`${layer}: отверстие в плите должно быть замкнуто.`); continue; }
      slabOpenings.push({ layer, zOffsetMm: m[1] ? num(m[1]) : 0, poly, foundation: false });
      continue;
    }
    if ((m = FOUND_OPEN_RE.exec(layer))) {
      if (poly.pts.length < 3 || !poly.closed) { warnings.push(`${layer}: отверстие в фундаменте должно быть замкнуто.`); continue; }
      slabOpenings.push({ layer, zOffsetMm: m[1] ? num(m[1]) : 0, poly, foundation: true });
      continue;
    }
  }

  return {
    floor: {
      floor: info.floor,
      heightMm: info.heightMm,
      fileName: file.name,
      walls,
      pylons,
      openings,
      slabs,
      foundationSlabs,
      slabOpenings,
      warnings,
    },
  };
}

/** Разбор всех DXF из распакованного архива. */
export function parseBuildingFiles(files: readonly ArchiveDxfFile[]): ParsedBuilding {
  const warnings: string[] = [];
  const byFloor = new Map<number, FloorPlan>();
  for (const file of files) {
    if (!/\.dxf$/i.test(file.name)) continue;
    const parsed = parseFloorDxf(file);
    if (parsed.warning) warnings.push(parsed.warning);
    if (!parsed.floor) continue;
    if (byFloor.has(parsed.floor.floor)) {
      warnings.push(`Этаж ${parsed.floor.floor} встречается в нескольких файлах — использован ${parsed.floor.fileName}.`);
      continue;
    }
    byFloor.set(parsed.floor.floor, parsed.floor);
    warnings.push(...parsed.floor.warnings);
  }
  const floors = [...byFloor.values()].sort((a, b) => a.floor - b.floor);
  if (floors.length === 0) warnings.push('В архиве не найдено DXF-файлов с именами F<этаж>_H<высота>.dxf.');
  return { floors, warnings };
}

/** Разбор JSON с файлами из поля ZIP. */
export function parseArchiveJson(raw: string): ArchiveDxfFile[] {
  if (raw.trim() === '') return [];
  const data: unknown = JSON.parse(raw);
  if (!Array.isArray(data)) return [];
  const out: ArchiveDxfFile[] = [];
  for (const item of data) {
    if (item && typeof item === 'object' && 'name' in item && 'text' in item) {
      const obj = item as { name: unknown; text: unknown };
      if (typeof obj.name === 'string' && typeof obj.text === 'string') {
        out.push({ name: obj.name, text: obj.text });
      }
    }
  }
  return out;
}
