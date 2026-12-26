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
      'LOAD_AR_P_',
      'LOAD_AR_D_',
      'LOAD_AR_V_',
      'LOAD_PT_P_',
      'LOAD_PT_D_',
      'LOAD_PT_V_',
      'LOAD_LN_P_',
      'LOAD_LN_D_',
      'LOAD_LN_V_',
      'BEAM_&lt;H&gt;',
    ]) {
      expect(html).toContain(layer);
    }
    expect(html).toContain('Пилоны');
    expect(html).not.toContain('Пилоны 1–3 м');
    expect(html).toContain('γf');
    expect(html).toContain('ASCII DXF');
    expect(html).toContain('./slab.dxf?v=9');
    expect(html).toContain('Скачать пример DXF');
  });
});
