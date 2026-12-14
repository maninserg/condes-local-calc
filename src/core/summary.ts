/**
 * Сводная документация: markdown-описание всех разделов и расчётов.
 *
 * Функция чистые: получает разделы и модули, возвращает текст. Поэтому
 * сводку проверяют тестами, а не глазами после каждой сборки.
 */

import type { CalcModule, CalcSection } from './types';

/**
 * Строит markdown сводной документации.
 * @param sections разделы в порядке вывода
 * @param modules модули расчётов
 */
export function buildSummaryMarkdown(
  sections: readonly CalcSection[],
  modules: readonly CalcModule[],
): string {
  const lines: string[] = [];

  lines.push('# Сводная документация');
  lines.push('');
  lines.push('Файл генерируется из реестра модулей: `npm run docs:summary`.');
  lines.push('Вручную не правьте — изменения будут перезаписаны.');
  lines.push('');
  lines.push(`Разделов: **${sections.length}**, расчётов: **${modules.length}**.`);
  lines.push('');

  if (modules.length === 0) {
    lines.push('> Модулей расчётов пока нет. Каркас сайта собран, расчёты добавляются');
    lines.push('> отдельными модулями в `src/modules/`.');
    lines.push('');
  }

  for (const section of sections) {
    const sectionModules = modules.filter((module) => module.sectionId === section.id);
    lines.push(`## ${section.title}`);
    lines.push('');
    lines.push(section.description);
    lines.push('');

    if (sectionModules.length === 0) {
      lines.push('_Расчётов в разделе пока нет._');
      lines.push('');
      continue;
    }

    lines.push('| Расчёт | Идентификатор | Стандарт | Допуск | Параметров |');
    lines.push('|---|---|---|---|---|');
    for (const module of sectionModules) {
      const tolerance =
        module.tolerancePercent === undefined ? '—' : `${module.tolerancePercent} %`;
      lines.push(
        `| ${escapeCell(module.title)} | \`${module.id}\` | ${escapeCell(module.standard)} | ` +
          `${tolerance} | ${module.params.length} |`,
      );
    }
    lines.push('');

    for (const module of sectionModules) {
      lines.push(...describeModule(module));
    }
  }

  lines.push('---');
  lines.push('');
  lines.push('Нормативные документы, на которые опираются расчёты, указываются в поле');
  lines.push('`standard` каждого модуля. Каждая формула в коде снабжена ссылкой на пункт норм.');
  lines.push('');

  return lines.join('\n');
}

/**
 * Описывает один модуль: назначение, параметры, допуск.
 * @param module модуль расчёта
 */
function describeModule(module: CalcModule): string[] {
  const lines: string[] = [];
  lines.push(`### ${module.title}`);
  lines.push('');
  lines.push(module.description);
  lines.push('');
  lines.push(`- Идентификатор: \`${module.id}\``);
  lines.push(`- Адрес: \`#/calc/${module.id}\``);
  lines.push(`- Стандарт: ${module.standard}`);
  if (module.tolerancePercent !== undefined) {
    lines.push(`- Допуск сверки с эталоном: ${module.tolerancePercent} %`);
  }
  lines.push('');
  lines.push('| Параметр | Обозначение | Тип | По умолчанию | Единица |');
  lines.push('|---|---|---|---|---|');
  for (const param of module.params) {
    const defaultValue = Array.isArray(param.default)
      ? `слои: ${param.default.length}`
      : String(param.default);
    lines.push(
      `| ${escapeCell(param.label)} | \`${param.id}\` | ${param.kind} | ` +
        `${defaultValue} | ${param.unit ?? '—'} |`,
    );
  }
  lines.push('');
  return lines;
}

/**
 * Экранирует вертикальную черту в ячейке таблицы.
 * @param text текст ячейки
 */
function escapeCell(text: string): string {
  return text.replace(/\|/g, '\\|');
}
