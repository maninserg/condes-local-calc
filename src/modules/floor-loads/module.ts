/**
 * Сбор нагрузок на 1 м² плиты перекрытия жилого дома по СП 20.13330.2016.
 *
 * Состав нагрузок:
 *  - постоянная: собственный вес железобетонной плиты (δ·ρ, ρ = 2500 кг/м³,
 *    γf = 1,1 по табл. 7.1) и вес слоёв пола (δ·γ, γf = 1,3 для слоёв,
 *    выполняемых на строительной площадке);
 *  - длительная: вес временных перегородок (не менее 0,5 кПа, п. 8.2.2;
 *    γf = 1,1) и пониженная полезная нагрузка (0,35·qполн, п. 8.2.3);
 *  - полезная (кратковременная): полное нормативное значение по табл. 8.3
 *    в зависимости от типа помещения; γf = 1,3 при qполн < 2,0 кПа и 1,2
 *    при qполн ≥ 2,0 кПа (п. 8.2.2).
 *
 * Сочетания (п. 6.3–6.4): для длительных нагрузок ψl1 = 1,0 (основная),
 * ψl2 = 0,95 (остальные); для кратковременных ψt1 = 1,0 (основная).
 * В сборке одна кратковременная нагрузка (полная полезная), поэтому ψt = 1,0.
 */

import { fmtNumber } from '../../core/format';
import type {
  CalcModule,
  CalcResult,
  LayerValue,
  ParamValues,
  ResultGroup,
  ResultRow,
} from '../../core/types';

/** 1 тс = 9,80665 кН. */
const KN_PER_TON = 9.80665;

/** 1 кПа = 1 кН/м² → тс/м². */
export const TFM2_PER_KPA = 1 / KN_PER_TON;

/** Плотность тяжёлого железобетона, кг/м³. */
export const SLAB_DENSITY_KG_M3 = 2500;

/** Коэффициент надёжности по нагрузке для ЖБ плиты (СП 20, табл. 7.1). */
export const SLAB_GAMMA_F = 1.1;

/** Коэффициент надёжности для слоёв пола на стройплощадке (табл. 7.1). */
export const LAYER_GAMMA_F = 1.3;

/** Минимальная нагрузка от перегородок по п. 8.2.2, кПа. */
export const PARTITION_MIN_KPA = 0.5;

/** Коэффициент надёжности для веса перегородок (табл. 7.1). */
export const PARTITION_GAMMA_F = 1.1;

/** Коэффициент сочетаний для остальных длительных нагрузок (п. 6.3). */
export const PSI_LONG_SECONDARY = 0.95;

/** Данные типа помещения по табл. 8.3 СП 20. */
export interface RoomType {
  readonly value: string;
  readonly label: string;
  /** Позиция в табл. 8.3. */
  readonly position: string;
  /** Полное нормативное значение, кПа. */
  readonly fullKpa: number;
  /** Пониженное нормативное значение, кПа. */
  readonly reducedKpa: number;
  /** Коэффициент надёжности по нагрузке γf. */
  readonly gammaF: number;
}

/** Типы помещений жилого здания по табл. 8.3 СП 20. */
export const RESIDENTIAL_ROOMS: readonly RoomType[] = [
  {
    value: 'apartment',
    label: 'Жилые помещения (квартиры) — 1,5 кПа',
    position: '1',
    fullKpa: 1.5,
    reducedKpa: 1.5 * 0.35,
    gammaF: 1.3,
  },
  {
    value: 'corridor',
    label: 'Коридоры, лестницы, вестибюли у квартир — 3,0 кПа',
    position: '12, а',
    fullKpa: 3.0,
    reducedKpa: 3.0 * 0.35,
    gammaF: 1.2,
  },
  {
    value: 'balcony',
    label: 'Балконы и лоджии (сплошная нагрузка) — 2,0 кПа',
    position: '10, б',
    fullKpa: 2.0,
    reducedKpa: 2.0 * 0.35,
    gammaF: 1.2,
  },
  {
    value: 'attic',
    label: 'Чердачные помещения — 0,7 кПа',
    position: '8',
    fullKpa: 0.7,
    reducedKpa: 0.7,
    gammaF: 1.3,
  },
];

/** Читает числовой параметр. */
function toNumber(values: ParamValues, id: string): number {
  const raw = values[id];
  if (typeof raw === 'number') return raw;
  if (typeof raw === 'string') return Number(raw.replace(',', '.'));
  return Number.NaN;
}

/** Читает число из поля слоя. */
function layerNumber(raw: number | string): number {
  return typeof raw === 'number' ? raw : Number(String(raw).replace(',', '.'));
}

/** Ошибка расчёта в формате результата. */
function failure(message: string): CalcResult {
  return { ok: false, groups: [], warnings: [message], notes: [] };
}

/** Строка таблицы результатов с нагрузкой в тс/м². */
function loadRow(
  label: string,
  value: number,
  formula: string,
  digits = 3,
): ResultRow {
  return { label, value, unit: 'тс/м²', formula, digits };
}

/** Описание модуля расчёта. */
export const floorLoads: CalcModule = {
  id: 'floor-loads',
  sectionId: 'loads',
  title: 'Сбор нагрузок на 1 м² плиты перекрытия жилого дома',
  subtitle: 'Постоянные, длительные и полезные нагрузки по СП 20.13330: плита, слои пола, перегородки и тип помещения',
  standard: 'СП 20.13330.2016, п. 5.4, 6.3–6.4, 7.2, 8.2.1–8.2.3; табл. 7.1, 8.3',
  description:
    'Сбор нагрузок на 1 м² плиты перекрытия жилого здания: собственный вес железобетонной плиты, ' +
    'слои пола (толщина и удельный вес каждого слоя), вес временных перегородок (по СП 20 не менее 0,5 кПа), ' +
    'полезная нагрузка по типу помещения (табл. 8.3). Внизу — итоговая расчётная, полная нормативная и ' +
    'постоянная длительная нагрузки с учётом коэффициентов сочетаний и понижающих коэффициентов.',
  tolerancePercent: 2,

  params: [
    {
      id: 'slabThickness',
      label: 'Толщина перекрытия δ',
      unit: 'мм',
      kind: 'number',
      default: 200,
      min: 40,
      max: 1000,
      step: 10,
      hint: 'Железобетонная плита, плотность 2500 кг/м³',
    },
    {
      id: 'floorLayers',
      label: 'Слои пола',
      kind: 'layers',
      default: [
        { thicknessMm: 50, densityKgM3: 1800 },
        { thicknessMm: 10, densityKgM3: 1000 },
      ],
      hint: 'Нагрузка слоя = толщина · удельный вес; слои можно добавлять и удалять',
    },
    {
      id: 'partitions',
      label: 'Нагрузка от веса перегородок (0 — по СП 20)',
      unit: 'тс/м²',
      kind: 'number',
      default: 0,
      min: 0,
      max: 10,
      step: 0.005,
      hint: 'Если не задана — принимается 0,5 кПа = 0,051 тс/м² (п. 8.2.2, минимум)',
    },
    {
      id: 'roomType',
      label: 'Тип помещения жилого здания',
      kind: 'select',
      default: 'apartment',
      options: RESIDENTIAL_ROOMS.map((room) => ({ value: room.value, label: room.label })),
    },
  ],

  /**
   * Выполняет сбор нагрузок на 1 м² перекрытия.
   * @param values значения параметров
   */
  compute(values: ParamValues): CalcResult {
    const thicknessMm = toNumber(values, 'slabThickness');
    const partitionsTm2 = toNumber(values, 'partitions');
    const roomValue = String(values.roomType ?? '');
    const room = RESIDENTIAL_ROOMS.find((item) => item.value === roomValue);

    if (!Number.isFinite(thicknessMm) || thicknessMm <= 0) {
      return failure('Толщина перекрытия должна быть положительной.');
    }
    if (!Number.isFinite(partitionsTm2) || partitionsTm2 < 0) {
      return failure('Нагрузка от перегородок не может быть отрицательной.');
    }
    if (!room) return failure('Неизвестный тип помещения.');

    const rawLayers = values.floorLayers;
    if (rawLayers !== undefined && !Array.isArray(rawLayers)) {
      return failure('Список слоёв пола задан некорректно.');
    }
    const layers = (rawLayers ?? []) as readonly LayerValue[];
    const layerLoads: { thicknessMm: number; densityKgM3: number; value: number }[] = [];
    for (let i = 0; i < layers.length; i += 1) {
      const layer = layers[i];
      if (!layer) return failure(`Слой ${i + 1}: нет данных.`);
      const thickness = layerNumber(layer.thicknessMm);
      const density = layerNumber(layer.densityKgM3);
      if (!Number.isFinite(thickness) || thickness <= 0) {
        return failure(`Слой ${i + 1}: толщина должна быть положительной.`);
      }
      if (!Number.isFinite(density) || density <= 0) {
        return failure(`Слой ${i + 1}: удельный вес должен быть положительным.`);
      }
      // δ (мм) · γ (кг/м³) / 10⁶ = тс/м² (1 тс = 1000 кгс, 1 кгс ≈ 1 кг под g)
      layerLoads.push({
        thicknessMm: thickness,
        densityKgM3: density,
        value: (thickness * density) / 1_000_000,
      });
    }

    // --- постоянные нагрузки ---
    const slabNorm = (thicknessMm * SLAB_DENSITY_KG_M3) / 1_000_000;
    const slabDesign = slabNorm * SLAB_GAMMA_F;
    const floorNorm = layerLoads.reduce((sum, layer) => sum + layer.value, 0);
    const floorDesign = floorNorm * LAYER_GAMMA_F;
    const permanentNorm = slabNorm + floorNorm;
    const permanentDesign = slabDesign + floorDesign;

    // --- длительная нагрузка: перегородки ---
    const partitionsDefaulted = partitionsTm2 <= 0;
    const partitionNorm = partitionsDefaulted
      ? PARTITION_MIN_KPA * TFM2_PER_KPA
      : partitionsTm2;
    const partitionDesign = partitionNorm * PARTITION_GAMMA_F;

    // --- полезная нагрузка ---
    const usefulFullNorm = room.fullKpa * TFM2_PER_KPA;
    const usefulReducedNorm = room.reducedKpa * TFM2_PER_KPA;
    const usefulFullDesign = usefulFullNorm * room.gammaF;
    const usefulReducedDesign = usefulReducedNorm * room.gammaF;
    const usefulShortNorm = usefulFullNorm - usefulReducedNorm;

    // --- сочетания нагрузок (СП 20, п. 6.3–6.4) ---
    // Основная длительная — наибольшая по значению из пониженной полезной
    // и перегородок; вторая учитывается с ψl = 0,95.
    const mainLongIsUseful = usefulReducedNorm >= partitionNorm;
    const psiUsefulLong = mainLongIsUseful ? 1.0 : PSI_LONG_SECONDARY;
    const psiPartitionLong = mainLongIsUseful ? PSI_LONG_SECONDARY : 1.0;
    // В полном сочетании одна кратковременная нагрузка (полная полезная) — ψt = 1,0;
    // одна длительная (перегородки) — ψl = 1,0.
    const fullNorm = permanentNorm + partitionNorm + usefulFullNorm;
    const fullDesign = permanentDesign + partitionDesign + usefulFullDesign;
    const longNorm = permanentNorm + psiUsefulLong * usefulReducedNorm + psiPartitionLong * partitionNorm;
    const longDesign =
      permanentDesign + psiUsefulLong * usefulReducedDesign + psiPartitionLong * partitionDesign;

    const warnings: string[] = [];
    if (layerLoads.length === 0) {
      warnings.push('Слои пола не заданы — нагрузка от пола принята равной нулю.');
    }

    const slabRows: ResultRow[] = [
      loadRow(
        'Собственный вес плиты (нормативная)',
        slabNorm,
        `δ·ρ = ${fmtNumber(thicknessMm, 0)} мм × ${fmtNumber(SLAB_DENSITY_KG_M3, 0)} кг/м³`,
      ),
      {
        label: 'Коэффициент надёжности γf плиты',
        value: SLAB_GAMMA_F,
        formula: 'СП 20, табл. 7.1 (ЖБ конструкции)',
        digits: 1,
      },
      loadRow(
        'Собственный вес плиты (расчётная)',
        slabDesign,
        `${fmtNumber(slabNorm, 3)} × ${fmtNumber(SLAB_GAMMA_F, 1)}`,
      ),
    ];

    const floorRows: ResultRow[] = [];
    if (layerLoads.length === 0) {
      floorRows.push(loadRow('Слои пола не заданы', 0, '—'));
    } else {
      layerLoads.forEach((layer, index) => {
        floorRows.push(
          loadRow(
            `Слой ${index + 1}`,
            layer.value,
            `δ = ${fmtNumber(layer.thicknessMm, 0)} мм · γ = ${fmtNumber(layer.densityKgM3, 0)} кг/м³`,
          ),
        );
      });
    }
    floorRows.push(
      loadRow('Итого пол (нормативная)', floorNorm, 'Σ δᵢ·γᵢ'),
      {
        label: 'Коэффициент надёжности γf пола',
        value: LAYER_GAMMA_F,
        formula: 'СП 20, табл. 7.1 (слои на строительной площадке)',
        digits: 1,
      },
      loadRow(
        'Итого пол (расчётная)',
        floorDesign,
        `${fmtNumber(floorNorm, 3)} × ${fmtNumber(LAYER_GAMMA_F, 1)}`,
      ),
    );

    const longRows: ResultRow[] = [
      loadRow(
        'Перегородки (нормативная)',
        partitionNorm,
        partitionsDefaulted
          ? `не задано — СП 20, п. 8.2.2: ${fmtNumber(PARTITION_MIN_KPA, 1)} кПа`
          : 'задано пользователем',
        4,
      ),
      {
        label: 'Коэффициент надёжности γf перегородок',
        value: PARTITION_GAMMA_F,
        formula: 'СП 20, п. 8.2.2, табл. 7.1',
        digits: 1,
      },
      loadRow(
        'Перегородки (расчётная)',
        partitionDesign,
        `${fmtNumber(partitionNorm, 4)} × ${fmtNumber(PARTITION_GAMMA_F, 1)}`,
        4,
      ),
      loadRow(
        'Пониженная полезная нагрузка (0,35·qполн)',
        usefulReducedNorm,
        room.reducedKpa === room.fullKpa
          ? 'СП 20, п. 8.2.3: без снижения (поз. 8)'
          : `0,35 × ${fmtNumber(usefulFullNorm, 4)} = ${fmtNumber(room.reducedKpa, 3)} кПа`,
        4,
      ),
      loadRow(
        'Итого длительная (нормативная)',
        partitionNorm + usefulReducedNorm,
        'перегородки + пониженная полезная (до сочетаний)',
        4,
      ),
      loadRow(
        'Итого длительная (расчётная)',
        partitionDesign + usefulReducedDesign,
        'перегородки + пониженная полезная, с γf',
        4,
      ),
    ];

    const usefulRows: ResultRow[] = [
      {
        label: 'Тип помещения',
        value: room.label,
        formula: `СП 20, табл. 8.3, поз. ${room.position}`,
      },
      loadRow(
        'Полная нормативная нагрузка qполн',
        usefulFullNorm,
        `${fmtNumber(room.fullKpa, 2)} кПа`,
        4,
      ),
      loadRow(
        'Пониженная нормативная нагрузка',
        usefulReducedNorm,
        room.reducedKpa === room.fullKpa
          ? 'равна полной (поз. 8)'
          : `0,35·qполн = ${fmtNumber(room.reducedKpa, 3)} кПа`,
        4,
      ),
      loadRow(
        'Кратковременная часть (qполн − пониженная)',
        usefulShortNorm,
        'полная − пониженная',
        4,
      ),
      {
        label: 'Коэффициент надёжности γf полезной нагрузки',
        value: room.gammaF,
        formula:
          room.fullKpa < 2
            ? 'полное значение менее 2,0 кПа (п. 8.2.2)'
            : 'полное значение 2,0 кПа и более (п. 8.2.2)',
        digits: 1,
      },
      loadRow(
        'Полная расчётная нагрузка',
        usefulFullDesign,
        `${fmtNumber(usefulFullNorm, 4)} × ${fmtNumber(room.gammaF, 1)}`,
        4,
      ),
    ];

    const summaryRows: ResultRow[] = [
      loadRow('Постоянная нагрузка (нормативная)', permanentNorm, 'плита + пол', 4),
      loadRow('Постоянная нагрузка (расчётная)', permanentDesign, 'плита + пол, с γf', 4),
      loadRow(
        'Итоговая расчётная нагрузка (I гр. ПС, основное сочетание)',
        fullDesign,
        'пост. расч. + γf·перегородки + γf·qполн; ψl = 1,0; ψt = 1,0',
        4,
      ),
      loadRow(
        'Полная нормативная нагрузка (II гр. ПС, основное сочетание)',
        fullNorm,
        'пост. норм. + ψl·перегородки + ψt·qполн; ψl = 1,0; ψt = 1,0',
        4,
      ),
      loadRow(
        'Постоянная и длительная нагрузка (II гр. ПС)',
        longNorm,
        `пост. норм. + ψl1·0,35·qполн (${fmtNumber(psiUsefulLong, 2)}) + ψl2·перегородки (${fmtNumber(psiPartitionLong, 2)})`,
        4,
      ),
      loadRow(
        'Постоянная и длительная нагрузка (расчётная)',
        longDesign,
        `пост. расч. + ψl1·0,35·qполн (${fmtNumber(psiUsefulLong, 2)}) + ψl2·перегородки (${fmtNumber(psiPartitionLong, 2)})`,
        4,
      ),
    ];

    const groups: ResultGroup[] = [
      { title: 'Постоянные нагрузки. Перекрытие', rows: slabRows },
      { title: 'Постоянные нагрузки. Пол по слоям', rows: floorRows },
      { title: 'Длительная нагрузка', rows: longRows },
      { title: 'Полезная нагрузка', rows: usefulRows },
      { title: 'Итоговые нагрузки', rows: summaryRows },
    ];

    return {
      ok: true,
      warnings,
      notes: [
        'Постоянные нагрузки: собственный вес железобетонной плиты δ·ρ при ρ = 2500 кг/м³, γf = 1,1 (СП 20.13330.2016, табл. 7.1); вес слоёв пола δ·γ с γf = 1,3 для слоёв, выполняемых на строительной площадке (табл. 7.1).',
        'Длительная нагрузка: вес временных перегородок принимается по заданию, но не менее 0,5 кПа (СП 20, п. 8.2.2); если значение не задано (0), принято 0,5 кПа = 0,05099 тс/м², γf = 1,1.',
        'Полезная нагрузка — по табл. 8.3 СП 20 для выбранного типа помещения; пониженное нормативное значение — умножением полного на 0,35 (п. 8.2.3), кроме чердачных помещений (поз. 8), для которых пониженное равно полному.',
        'γf полезной нагрузки: 1,3 при полном нормативном значении менее 2,0 кПа, 1,2 — при 2,0 кПа и более (п. 8.2.2).',
        'Сочетания нагрузок (СП 20, п. 6.3–6.4): для длительных ψl1 = 1,0 (основная), ψl2 = 0,95 (остальные); для кратковременных ψt1 = 1,0 (основная). В сборке одна кратковременная нагрузка (полная полезная) — ψt = 1,0; основная длительная — наибольшая из пониженной полезной и перегородок.',
        'Итоговая расчётная нагрузка — для I группы предельных состояний (основное сочетание, с γf); полная нормативная и постоянная длительная — для II группы предельных состояний (γf = 1,0).',
        'Единицы: 1 кПа = 1 кН/м² = 0,10197 тс/м²; 1 тс/м² = 9,80665 кПа; нагрузка слоя δ(мм)·γ(кг/м³)/10⁶ = тс/м².',
        'Полученные нагрузки можно использовать в модуле «Прогиб изгибаемого элемента по СП 63»: полная нормативная — как q, постоянная и длительная — как q_l.',
      ],
      groups,
    };
  },
};
