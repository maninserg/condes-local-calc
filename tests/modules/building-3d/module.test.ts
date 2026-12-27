import { describe, expect, it } from 'vitest';
import { building3d } from '../../../src/modules/building-3d/module';
import { buildBuildingScene } from '../../../src/modules/building-3d/model';
import { parseArchiveJson, parseBuildingFiles, parseFloorFileName, parseFloorDxf } from '../../../src/modules/building-3d/parse';

function poly(layer: string, pts: [number, number][], closed = false): string {
  const out = [
    '0', 'LWPOLYLINE',
    '8', layer,
    '90', String(pts.length),
    '70', closed ? '1' : '0',
    '43', '0.0',
  ];
  for (const [x, y] of pts) out.push('10', String(x), '20', String(y));
  return out.join('\r\n');
}

function dxf(...entities: string[]): string {
  return ['0', 'SECTION', '2', 'ENTITIES', ...entities, '0', 'ENDSEC', '0', 'EOF'].join('\r\n') + '\r\n';
}

const TOP_FLOOR = dxf(
  poly('SLAB_200_B25', [[0, 0], [10000, 0], [10000, 8000], [0, 8000]], true),
  poly('SLAB_150_B25', [[0, -1500], [10000, -1500], [10000, 0], [0, 0]], true),
  poly('SLAB_OPEN', [[4000, 3000], [5000, 3000], [5000, 4000], [4000, 4000]], true),
  poly('WALL_200_B25', [[0, 0], [10000, 0]]),
  poly('WALL_200_B25', [[0, 8000], [10000, 8000]]),
  poly('PYLON_400_B30', [[4700, 5000], [5300, 5000]]),
  poly('WOPEN_0_2100', [[2000, 0], [3000, 0]]),
  poly('WOPEN_900_1500', [[6000, 0], [7000, 0]]),
);

const LOWER_FLOOR = dxf(
  poly('FOUND_600_B30', [[0, 0], [10000, 0], [10000, 8000], [0, 8000]], true),
  poly('FOUND_OPEN', [[4000, 3000], [5000, 3000], [5000, 4000], [4000, 4000]], true),
  poly('SLAB_200_B30', [[0, 0], [10000, 0], [10000, 8000], [0, 8000]], true),
  poly('WALL_300_B30', [[0, 0], [10000, 0]]),
  poly('WALL_300_B30', [[0, 8000], [10000, 8000]]),
  poly('PYLON_400_B30', [[4700, 5000], [5300, 5000]]),
  poly('WOPEN_0_2100', [[2000, 0], [3000, 0]]),
);

const FILES = [
  { name: 'F-1_H3500.dxf', text: LOWER_FLOOR },
  { name: 'F01_H3000.dxf', text: TOP_FLOOR },
  { name: 'README.txt', text: 'ignored' },
];

describe('3D-модель здания по поэтажным DXF', () => {
  it('разбирает имена файлов этажей, включая подземные', () => {
    expect(parseFloorFileName('F01_H3000.dxf')).toEqual({ floor: 1, heightMm: 3000 });
    expect(parseFloorFileName('F-2_H3500.dxf')).toEqual({ floor: -2, heightMm: 3500 });
    expect(parseFloorFileName('folder/F10_H3000.dxf')).toEqual({ floor: 10, heightMm: 3000 });
    expect(parseFloorFileName('slab.dxf')).toBeNull();
  });

  it('разбирает слои и строит сцену с балконом, фундаментом и проёмами', () => {
    const parsed = parseBuildingFiles(FILES);
    expect(parsed.floors.map((f) => f.floor)).toEqual([-1, 1]);
    expect(parsed.floors[0]?.foundationSlabs).toHaveLength(1);
    expect(parsed.floors[0]?.slabs).toHaveLength(1);
    const scene = buildBuildingScene(parsed);
    expect(scene.stats.floors).toBe(2);
    expect(scene.stats.slabs).toBe(3); // плиты перекрытий и балкон
    expect(scene.stats.foundation).toBe(1);
    expect(scene.stats.walls).toBe(4);
    expect(scene.stats.pylons).toBe(2);
    expect(scene.stats.openings).toBe(3);
    expect(scene.faces.length).toBeGreaterThan(20);
    expect(scene.floors.map((f) => f.label)).toEqual(['F-1', 'F01']);
    expect(scene.floors[1]?.baseZ).toBeCloseTo(3.5, 3);
    expect(scene.floors[1]?.topZ).toBeCloseTo(6.5, 3);
    expect(scene.bounds.minZ).toBeCloseTo(0, 3);
    expect(scene.bounds.maxZ).toBeCloseTo(6.5, 3);
    expect(scene.bounds.minY).toBeCloseTo(-1.5, 3);
    expect(scene.categories.map((c) => c.id)).toEqual(['slabs', 'foundation', 'slabOpenings', 'walls', 'pylons', 'openings']);
    expect(scene.categories.find((c) => c.id === 'foundation')?.color).toBe('#9C755F');
    expect(scene.faces.some((f) => f.category === 'slabs')).toBe(true);
    const foundationFaces = scene.faces.filter((f) => f.category === 'foundation');
    expect(foundationFaces.length).toBeGreaterThan(0);
    expect(foundationFaces.every((f) => f.color === '#9C755F')).toBe(true);
    expect(scene.faces.some((f) => f.category === 'slabOpenings')).toBe(true);
    expect(scene.faces.some((f) => f.category === 'openings')).toBe(true);
    expect(scene.concretes).toEqual(['B25', 'B30']);
    expect(scene.faces.every((f) => /^B\d+$/.test(f.concrete))).toBe(true);
    expect(foundationFaces.every((f) => f.concrete === 'B30')).toBe(true);
    expect(scene.faces.some((f) => f.category === 'walls' && f.concrete === 'B25')).toBe(true);
    expect(scene.faces.some((f) => f.category === 'walls' && f.concrete === 'B30')).toBe(true);
  });

  it('модуль выводит модель и этажи, принимает JSON распакованных файлов', () => {
    const res = building3d.compute({ archive: JSON.stringify(FILES) });
    expect(res.ok).toBe(true);
    const rows = res.groups.flatMap((g) => g.rows);
    expect(rows.find((r) => r.label === 'Этажей всего')?.value).toBe(2);
    expect(rows.find((r) => r.label === 'Плит')?.value).toBe(3);
    expect(rows.find((r) => r.label === 'Фундаментных плит')?.value).toBe(1);
    expect(rows.some((r) => String(r.label).includes('F01_H3000.dxf'))).toBe(true);
    expect(res.notes.join(' ')).toContain('вращение');
    expect(building3d.compute({ archive: '' }).ok).toBe(false);
  });

  it('сообщает об ошибке имени файла', () => {
    const parsed = parseFloorDxf({ name: 'bad.dxf', text: TOP_FLOOR });
    expect(parsed.floor).toBeUndefined();
    expect(parsed.warning).toContain('F<этаж>_H<высота>.dxf');
  });

  it('разбирает JSON распакованных файлов этажей', () => {
    expect(parseArchiveJson('')).toEqual([]);
    expect(parseArchiveJson('   ')).toEqual([]);
    expect(parseArchiveJson('{"name":"F01_H3000.dxf","text":"DXF"}')).toEqual([]);
    expect(
      parseArchiveJson(
        JSON.stringify([
          { name: 'F-1_H3500.dxf', text: LOWER_FLOOR, extra: 1 },
          { name: 1, text: 'bad-name' },
          { name: 'bad-text', text: 2 },
          null,
          'строка',
          { name: 'README.txt', text: 'ignored' },
        ]),
      ),
    ).toEqual([
      { name: 'F-1_H3500.dxf', text: LOWER_FLOOR },
      { name: 'README.txt', text: 'ignored' },
    ]);
    expect(() => parseArchiveJson('[{')).toThrow();
    expect(() => parseArchiveJson('[null, {"name":"F01_H3000.dxf","text":"DXF"}]')).not.toThrow();
  });
});
