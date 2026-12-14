import { beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildSummaryMarkdown } from '../../src/core/summary';
import { createRegistry } from '../../src/modules/index';

describe('docs/MODULES.md', () => {
  let onDisk: string;

  beforeAll(() => {
    onDisk = readFileSync(resolve(process.cwd(), 'docs', 'MODULES.md'), 'utf8');
  });

  it('совпадает с содержимым реестра', () => {
    const registry = createRegistry();
    const expected = buildSummaryMarkdown(registry.sections(), registry.modules());
    expect(onDisk).toBe(expected);
  });

  it('содержит пометку о генерации', () => {
    expect(onDisk).toContain('npm run docs:summary');
  });
});
