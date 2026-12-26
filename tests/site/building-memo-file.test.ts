import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { extractZip } from '../../src/core/zip';

const root = process.cwd();
const html = readFileSync(resolve(root, 'public/building-memo.html'), 'utf8');

describe('памятка по DXF для 3D-модели здания', () => {
  it('описывает имена файлов, слои и формат', () => {
    for (const text of [
      'F&lt;этаж&gt;_H&lt;высота&gt;.dxf',
      'WALL_&lt;t&gt;_&lt;B&gt;',
      'PYLON_&lt;t&gt;_&lt;B&gt;',
      'WOPEN_&lt;низ&gt;_&lt;H&gt;',
      'SLAB_&lt;t&gt;_&lt;B&gt;[_Z±&lt;h&gt;]',
      'FOUND_&lt;t&gt;_&lt;B&gt;[_Z±&lt;h&gt;]',
      'SLAB_OPEN',
      'FOUND_OPEN',
      'LWPOLYLINE',
      'ASCII DXF',
      './building-example.zip?v=1',
      'Скачать пример архива',
    ]) {
      expect(html).toContain(text);
    }
    expect(html).not.toContain('Загрузить пример');
  });

  it('пример-архив лежит в public и содержит 12 этажных DXF', async () => {
    const buf = readFileSync(resolve(root, 'public/building-example.zip'));
    const entries = await extractZip(
      buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer,
    );
    const dxfs = entries.map((e) => e.name).filter((name) => /\.dxf$/i.test(name));
    expect(dxfs).toHaveLength(12);
    expect(dxfs).toContain('F-2_H3500.dxf');
    expect(dxfs).toContain('F-1_H3500.dxf');
    expect(dxfs).toContain('F01_H3000.dxf');
    expect(dxfs).toContain('F10_H3000.dxf');
  });
});
