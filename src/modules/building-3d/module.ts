/**
 * 3D-модель здания по поэтажным DXF из ZIP-архива.
 *
 * Формат файлов: F<этаж>_H<высота>.dxf (высота — от верха перекрытия
 * до верха перекрытия). Слои: WALL_<t>_<B>, PYLON_<t>_<B>, WOPEN_<низ>_<H>,
 * SLAB_<t>_<B>[_Z±], FOUND_<t>_<B>, SLAB_OPEN, FOUND_OPEN.
 */

import type { CalcModule, CalcResult, ParamValues, ResultFigure } from '../../core/types';
import { mountBuildingViewer } from '../../ui/building3d';
import { buildBuildingScene, type BuildingScene } from './model';
import { parseArchiveJson, parseBuildingFiles } from './parse';

const sceneCache = new WeakMap<ParamValues, BuildingScene>();

function failure(message: string): CalcResult {
  return { ok: false, groups: [], warnings: [message], notes: [] };
}

function getScene(values: ParamValues): BuildingScene | null {
  const cached = sceneCache.get(values);
  if (cached) return cached;
  try {
    const files = parseArchiveJson(String(values.archive ?? ''));
    if (files.length === 0) return null;
    const parsed = parseBuildingFiles(files);
    if (parsed.floors.length === 0) return null;
    const scene = buildBuildingScene(parsed);
    sceneCache.set(values, scene);
    return scene;
  } catch {
    return null;
  }
}

/** Описание модуля. */
export const building3d: CalcModule = {
  id: 'building-3d',
  sectionId: 'sm',
  title: '3D-модель здания по поэтажным DXF',
  subtitle:
    'Сборка пространственной модели из этажных DXF в ZIP-архиве: стены, пилоны, плиты, отверстия; вращение и переключение типов конструкций/этажей',
  standard: 'ASCII DXF (LWPOLYLINE) · ZIP',
  description:
    'Загрузка ZIP-архива с поэтажными DXF (F<этаж>_H<высота>.dxf) и интерактивный 3D-просмотр здания ' +
    'в браузере: стены, пилоны, плиты на разных отметках, отверстия; автоматическая привязка ' +
    'вертикальных конструкций к плитам, переключение типов конструкций и этажей, вращение мышью.',
  manualCompute: true,

  params: [
    {
      id: 'archive',
      label: 'ZIP-архив с DXF этажей',
      kind: 'zip',
      default: '',
      memoHref: './building-memo.html?v=1',
      memoLabel: 'Памятка по созданию DXF',
      exampleHref: './building-example.zip?v=1',
      exampleLabel: 'Загрузить пример',
      hint: 'Файлы F<этаж>_H<высота>.dxf (например, F01_H3000.dxf, F-1_H3500.dxf); после загрузки нажмите «Рассчитать»',
    },
  ],

  compute(values: ParamValues): CalcResult {
    const raw = String(values.archive ?? '');
    if (raw.trim() === '') return failure('Загрузите ZIP-архив с DXF этажей.');
    let files: ReturnType<typeof parseArchiveJson>;
    try {
      files = parseArchiveJson(raw);
    } catch {
      return failure('Не удалось прочитать данные архива — загрузите ZIP повторно.');
    }
    if (files.length === 0) return failure('В архиве нет DXF-файлов.');
    const parsed = parseBuildingFiles(files);
    if (parsed.floors.length === 0) {
      return failure(parsed.warnings.join(' ') || 'В архиве не найдено подходящих этажных DXF.');
    }
    const scene = buildBuildingScene(parsed);
    sceneCache.set(values, scene);

    const underground = parsed.floors.filter((f) => f.floor < 0).length;
    const above = parsed.floors.filter((f) => f.floor > 0).length;
    const floorRows = parsed.floors.map((f) => ({
      label: `${f.floor < 0 ? `F${f.floor}` : `F${String(f.floor).padStart(2, '0')}`} — ${f.fileName}`,
      value: f.heightMm / 1000,
      unit: 'м',
      formula: `этаж ${f.floor}; стены: ${f.walls.length}; пилоны: ${f.pylons.length}; плит: ${f.slabs.length}; фундаментных плит: ${f.foundationSlabs.length}`,
      digits: 2,
    }));

    const groups = [
      {
        title: 'Модель',
        rows: [
          { label: 'Этажей всего', value: scene.stats.floors, unit: 'шт.', digits: 0, emphasis: true },
          { label: 'Подземных этажей', value: underground, unit: 'шт.', digits: 0 },
          { label: 'Надземных этажей', value: above, unit: 'шт.', digits: 0 },
          { label: 'Стен', value: scene.stats.walls, unit: 'шт.', digits: 0 },
          { label: 'Пилонов', value: scene.stats.pylons, unit: 'шт.', digits: 0 },
          { label: 'Плит', value: scene.stats.slabs, unit: 'шт.', digits: 0 },
          { label: 'Фундаментных плит', value: scene.stats.foundation, unit: 'шт.', digits: 0 },
          { label: 'Проёмов в стенах', value: scene.stats.openings, unit: 'шт.', digits: 0 },
          { label: 'Высота модели', value: scene.bounds.maxZ - scene.bounds.minZ, unit: 'м', digits: 2 },
        ],
      },
      { title: 'Этажи', rows: floorRows },
    ];

    const notes = [
      'Управление 3D: ЛКМ — вращение; ПКМ или Shift+ЛКМ — перетаскивание вида (смещение вверх-вниз, вправо-влево); колесо — панорамирование вперёд-назад (приближение/удаление); двойной клик — сброс вида.',
      'Кнопки «Вид 3D», «Вид сверху», «Вид сбоку» устанавливают стандартные ракурсы модели.',
      'Формат файлов и слоёв описан в памятке по созданию DXF (кнопка рядом с загрузкой); кнопка «Загрузить пример» подставляет демонстрационный архив из 12 этажей.',
      'Переключатели под моделью позволяют скрывать/показывать типы конструкций, отдельные этажи и классы бетона (B25, B30, …).',
      'Слои: WALL_<t>_<B>, PYLON_<t>_<B>, WOPEN_<низ_от_плиты>_<H>, SLAB_<t>_<B>[_Z±], FOUND_<t>_<B>, SLAB_OPEN, FOUND_OPEN.',
      'Высота в имени файла — от верха нижней плиты до верха верхней плиты этого файла; фундаментная плита лежит в самом нижнем файле.',
      'Типы конструкций: Плиты (включая балконные), Фундаментная плита, Отверстия в плитах, Стены, Пилоны, Отверстия в стенах. Стены и пилоны автоматически подтягиваются к плитам.',
    ];
    if (scene.warnings.length > 0) notes.push(`Замечания: ${scene.warnings.slice(0, 5).join('; ')}`);

    return {
      ok: true,
      warnings: [],
      figures: [] as ResultFigure[],
      notes,
      groups,
    };
  },

  mountResult(host: HTMLElement, values: ParamValues): (() => void) | void {
    const scene = getScene(values);
    if (!scene) return;
    return mountBuildingViewer(host, scene);
  },
};
