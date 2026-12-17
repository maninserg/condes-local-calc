import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const html = readFileSync(resolve(process.cwd(), 'public/dxf-memo.html'), 'utf8');

describe('страница памятки по DXF', () => {
  it('содержит все слои и формат нагрузок', () => {
    for (const layer of [
      'SLAB_CONTOUR',
      'SLAB_OPENING',
      'SUP_COLUMN',
      'SUP_PYLON',
      'SUP_WALL',
      'LOAD_P_',
      'LOAD_D_',
      'LOAD_V_',
    ]) {
      expect(html).toContain(layer);
    }
    expect(html).toContain('Пилоны');
    expect(html).not.toContain('Пилоны 1–3 м');
    expect(html).toContain('γf');
    expect(html).toContain('ASCII DXF');
    expect(html).toContain('sample-slab.dxf');
    expect(html).toContain('Скачать тестовый DXF');
  });
});
