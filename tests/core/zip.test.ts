import { deflateRawSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { extractZip } from '../../src/core/zip';

function makeStoredZip(files: Record<string, string>): ArrayBuffer {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const nameBytes = enc.encode(name);
    const data = enc.encode(content);
    const local = new Uint8Array(30 + nameBytes.length + data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, 0, true); // store
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(data, 30 + nameBytes.length);
    localParts.push(local);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(10, 0, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centralParts.push(central);
    offset += local.length;
  }
  const centralStart = offset;
  let centralSize = 0;
  for (const part of centralParts) centralSize += part.length;
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, centralParts.length, true);
  ev.setUint16(10, centralParts.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, centralStart, true);
  const total = new Uint8Array(centralStart + centralSize + 22);
  let pos = 0;
  for (const part of localParts) { total.set(part, pos); pos += part.length; }
  for (const part of centralParts) { total.set(part, pos); pos += part.length; }
  total.set(eocd, pos);
  return total.buffer;
}

function makeDeflatedZip(files: Record<string, string>): ArrayBuffer {
  const enc = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const nameBytes = enc.encode(name);
    const data = enc.encode(content);
    const compressed = new Uint8Array(deflateRawSync(data));
    const local = new Uint8Array(30 + nameBytes.length + compressed.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, 8, true); // deflate
    lv.setUint32(18, compressed.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(compressed, 30 + nameBytes.length);
    localParts.push(local);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(10, 8, true); // deflate
    cv.setUint32(20, compressed.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centralParts.push(central);
    offset += local.length;
  }
  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, centralParts.length, true);
  ev.setUint16(10, centralParts.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  const total = new Uint8Array(offset + centralSize + 22);
  let pos = 0;
  for (const part of [...localParts, ...centralParts, eocd]) {
    total.set(part, pos);
    pos += part.length;
  }
  return total.buffer;
}

describe('extractZip', () => {
  it('читает несжатые файлы из ZIP', async () => {
    const zip = makeStoredZip({ 'F01_H3000.dxf': 'DXF-TEXT', 'README.txt': 'ok' });
    const entries = await extractZip(zip);
    const names = entries.map((e) => e.name);
    expect(names).toEqual(['F01_H3000.dxf', 'README.txt']);
    const dxf = entries.find((e) => e.name === 'F01_H3000.dxf');
    expect(new TextDecoder().decode(dxf?.data)).toBe('DXF-TEXT');
  });

  it('распаковывает сжатые deflate файлы и сохраняет байты кириллицы', async () => {
    const text = 'Этаж 1 — плита Ø200 мм\n';
    const zip = makeDeflatedZip({ 'F01_H3000.dxf': text, 'README.txt': 'ok' });
    const entries = await extractZip(zip);
    expect(entries.map((e) => e.name)).toEqual(['F01_H3000.dxf', 'README.txt']);
    const dxf = entries.find((e) => e.name === 'F01_H3000.dxf');
    expect(dxf).toBeDefined();
    expect(new TextDecoder().decode(dxf?.data)).toBe(text);
    expect(Array.from(dxf?.data ?? [])).toEqual(Array.from(new TextEncoder().encode(text)));
  });

  it('отвергает не-ZIP', async () => {
    const bytes = new TextEncoder().encode('not a zip file at all');
    await expect(extractZip(bytes.buffer)).rejects.toThrow(/ZIP/i);
  });
});
