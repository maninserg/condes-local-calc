/**
 * Проверка автономной сборки dist/ после `npm run build`.
 *
 * Убеждается, что готовый HTML не требует module-скриптов и сети:
 * у скрипта есть defer, нет type="module" и crossorigin, а все
 * локальные ресурсы существуют рядом с index.html. Выводит размеры
 * JS и CSS в байтах.
 */

import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const distDir = join(projectRoot, 'dist');
const indexPath = join(distDir, 'index.html');

if (!existsSync(indexPath)) {
  console.error('verify:dist: нет dist/index.html — сначала выполните npm run build.');
  process.exit(1);
}

const html = readFileSync(indexPath, 'utf8');
const errors = [];

const scriptTags = [...html.matchAll(/<script\b[^>]*>/gi)].map((match) => match[0]);
if (scriptTags.length === 0) errors.push('в index.html нет тега script');

for (const tag of scriptTags) {
  if (!/\bsrc\s*=\s*["'][^"']+["']/i.test(tag)) {
    errors.push(`скрипт без src: ${tag}`);
  }
  if (!/\bdefer\b/i.test(tag)) {
    errors.push(`скрипт без defer: ${tag}`);
  }
  if (/\btype\s*=\s*["']module["']/i.test(tag)) {
    errors.push(`скрипт с type="module": ${tag}`);
  }
  if (/\bcrossorigin\b/i.test(tag)) {
    errors.push(`скрипт с crossorigin: ${tag}`);
  }
}

const resources = [];
for (const match of html.matchAll(/<(script|link|img)\b[^>]*>/gi)) {
  const tag = match[0];
  const tagName = match[1].toLowerCase();
  const refMatch = /\b(?:src|href)\s*=\s*["']([^"']+)["']/i.exec(tag);
  if (!refMatch) continue;
  const ref = refMatch[1];
  if (ref.startsWith('#')) continue;

  if (/^[a-z][a-z0-9+.-]*:/i.test(ref) || ref.startsWith('//')) {
    errors.push(`внешний ресурс недопустим для автономной сборки: ${ref}`);
    continue;
  }
  if (ref.startsWith('/')) {
    errors.push(`абсолютный путь не работает по file://: ${ref}`);
    continue;
  }

  const clean = ref.split(/[?#]/)[0];
  const target = resolve(distDir, clean);
  const rel = relative(distDir, target);
  if (rel.startsWith('..') || isAbsolute(rel)) {
    errors.push(`путь выходит за dist/: ${ref}`);
    continue;
  }
  if (!existsSync(target) || !statSync(target).isFile()) {
    errors.push(`файл не найден: ${ref} (${target})`);
    continue;
  }

  const relAttr = /\brel\s*=\s*["']([^"']+)["']/i.exec(tag);
  const relValue = (relAttr?.[1] ?? '').toLowerCase();
  const kind =
    tagName === 'script'
      ? 'js'
      : tagName === 'link' && relValue.includes('stylesheet')
        ? 'css'
        : 'resource';
  resources.push({ kind, ref, size: statSync(target).size });
}

if (errors.length > 0) {
  for (const error of errors) console.error(`verify:dist: ${error}`);
  process.exit(1);
}

let jsBytes = 0;
let cssBytes = 0;
for (const item of resources) {
  if (item.kind === 'js') jsBytes += item.size;
  else if (item.kind === 'css') cssBytes += item.size;
  const label =
    item.kind === 'js' ? 'JS' : item.kind === 'css' ? 'CSS' : 'Ресурс';
  console.log(`verify:dist: ${label} ${item.ref} — ${item.size} байт`);
}
console.log(`verify:dist: OK — JS ${jsBytes} байт, CSS ${cssBytes} байт`);
