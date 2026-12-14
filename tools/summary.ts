/**
 * Генератор сводной документации `docs/MODULES.md`.
 *
 * Запуск: `npm run docs:summary`. Сборка markdown живёт в `src/core/summary.ts`
 * и покрыта тестами; здесь только чтение реестра и запись файла.
 */

import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { buildSummaryMarkdown } from '../src/core/summary';
import { createRegistry } from '../src/modules/index';

/** Корень проекта. */
const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const registry = createRegistry();
const markdown = buildSummaryMarkdown(registry.sections(), registry.modules());

const target = resolve(projectRoot, 'docs', 'MODULES.md');
writeFileSync(target, markdown, 'utf8');

console.log(
  `docs/MODULES.md обновлён: разделов ${registry.sections().length}, расчётов ${registry.size}`,
);
