/**
 * Длина анкеровки арматуры по СП 63.13330.2018, п. 10.3.24–10.3.25.
 *
 * Базовая (основная) длина анкеровки — п. 10.3.24:
 *
 *   l0,an = Rs · As / (Rbond · us),            (10.1)
 *   Rbond = η1 · η2 · Rbt,                     (10.2)
 *
 * где As и us — площадь и периметр анкеруемого стержня (по номинальному диаметру);
 * η1 — влияние вида поверхности арматуры (1,5 гладкая; 2,5 горячекатаная
 * и термомеханически обработанная периодического профиля);
 * η2 — влияние диаметра (1,0 при ds ≤ 32 мм; 0,9 при 36 и 40 мм).
 *
 * Требуемая расчётная длина — п. 10.3.25:
 *
 *   l_an = α1 · l0,an · (As,cal / As,ef),      (10.3)
 *
 * где α1 = 1,0 для растянутых стержней периодического профиля с прямыми концами,
 * α1 = 0,75 для сжатых.
 *
 * Фактическая длина анкеровки принимается не менее 15·ds, 200 мм
 * и не менее 0,3·l0,an (для ненапрягаемых стержней).
 */

import { fmtNumber } from '../../core/format';
import { BAR_SIZES } from '../../core/rebar-sortament';
import type { CalcModule, CalcResult, ParamDef, ParamValues } from '../../core/types';
import { renderAnchorageDiagram } from './svg';

/**
 * Арматура: Rs (п. 6.2.10, табл. 6.14) и η1 (п. 10.3.24).
 * η1 = 1,5 — гладкая (A240); 2,5 — горячекатаная и термомеханически обработанная
 * периодического профиля (A400, A500, A600).
 */
const REBAR: Readonly<Record<string, { readonly rs: number; readonly eta1: number; readonly smooth: boolean }>> = {
  A240: { rs: 215, eta1: 1.5, smooth: true },
  A400: { rs: 350, eta1: 2.5, smooth: false },
  A500: { rs: 435, eta1: 2.5, smooth: false },
  A600: { rs: 520, eta1: 2.5, smooth: false },
};

/** Бетон: Rbt, МПа (табл. 6.8, тяжёлый бетон, γb1 = 1). */
const RBT: Readonly<Record<string, number>> = {
  B15: 0.75,
  B20: 0.9,
  B25: 1.05,
  B30: 1.15,
  B35: 1.3,
  B40: 1.4,
  B45: 1.5,
  B50: 1.6,
  B55: 1.7,
  B60: 1.8,
};

/** Минимальная длина анкеровки по п. 10.3.25, мм. */
const MIN_ABS_MM = 200;

/** Минимальное число диаметров по п. 10.3.25. */
const MIN_DIAMETERS = 15;

/** Доля базовой длины — нижняя граница по п. 10.3.25. */
const MIN_BASE_FRACTION = 0.3;

/**
 * Читает числовой параметр: принимает число или строку с запятой.
 * @param values значения параметров
 * @param id идентификатор параметра
 */
function toNumber(values: ParamValues, id: string): number {
  const raw = values[id];
  return typeof raw === 'number' ? raw : Number(String(raw).replace(',', '.'));
}

/**
 * Площадь поперечного сечения стержня по номинальному диаметру, мм².
 * @param d диаметр, мм
 */
export function barAreaMm2(d: number): number {
  return (Math.PI * d * d) / 4;
}

/**
 * Периметр сечения стержня, мм.
 * @param d диаметр, мм
 */
export function barPerimeterMm(d: number): number {
  return Math.PI * d;
}

/**
 * Базовая длина анкеровки l0,an по формуле (10.1), мм.
 * @param rs расчётное сопротивление арматуры, МПа
 * @param d диаметр стержня, мм
 * @param rbt расчётное сопротивление бетона растяжению, МПа
 * @param eta1 коэффициент поверхности арматуры
 * @param eta2 коэффициент диаметра
 */
export function basicAnchorageLength(
  rs: number,
  d: number,
  rbt: number,
  eta1: number,
  eta2: number,
): number {
  const rbond = eta1 * eta2 * rbt;
  if (!(rbond > 0)) return Number.NaN;
  return (rs * barAreaMm2(d)) / (rbond * barPerimeterMm(d));
}

/** Описание модуля расчёта. */
export const anchorage: CalcModule = {
  id: 'anchorage',
  sectionId: 'rc',
  title: 'Длина анкеровки арматуры',
  subtitle: 'Базовая и требуемая длина анкеровки по СП 63.13330, п. 10.3.24–10.3.25',
  standard: 'СП 63.13330.2018, п. 10.3.24–10.3.25',
  description:
    'Длина анкеровки стержня периодического профиля с прямыми концами: ' +
    'l0,an = Rs·As/(Rbond·us), l_an = α1·l0,an·(As,cal/As,ef), ' +
    'но не менее 15d, 200 мм и 0,3·l0,an.',
  tolerancePercent: 0.5,

  params: [
    {
      id: 'd',
      label: 'Диаметр стержня d',
      unit: 'мм',
      kind: 'select',
      default: '20',
      options: BAR_SIZES.map((size) => ({ value: String(size.d), label: `Ø${size.d}` })),
    },
    {
      id: 'rebar',
      label: 'Класс арматуры',
      kind: 'select',
      default: 'A500',
      options: Object.keys(REBAR).map((value) => ({ value, label: value })),
    },
    {
      id: 'concrete',
      label: 'Класс бетона',
      kind: 'select',
      default: 'B25',
      options: Object.keys(RBT).map((value) => ({ value, label: value })),
    },
    { id: 'asCal', label: 'Требуемая площадь As,cal', unit: 'см²', kind: 'number', default: 9.42, min: 0.01, max: 100, step: 0.1 },
    { id: 'asEf', label: 'Установленная площадь As,ef', unit: 'см²', kind: 'number', default: 9.42, min: 0.01, max: 100, step: 0.1 },
    {
      id: 'state',
      label: 'Состояние стержня',
      kind: 'select',
      default: 'tension',
      options: [
        { value: 'tension', label: 'Растянутый (α1 = 1,0)' },
        { value: 'compression', label: 'Сжатый (α1 = 0,75)' },
      ],
    },
  ],

  /**
   * Выполняет расчёт длины анкеровки.
   * @param values значения параметров
   */
  compute(values: ParamValues): CalcResult {
    const d = toNumber(values, 'd');
    const asCal = toNumber(values, 'asCal');
    const asEf = toNumber(values, 'asEf');
    const rebarKey = String(values.rebar ?? '');
    const concreteKey = String(values.concrete ?? '');
    const state = String(values.state ?? 'tension');

    const rebar = REBAR[rebarKey];
    const rbt = RBT[concreteKey];

    if (!rebar || rbt === undefined) {
      return {
        ok: false,
        groups: [],
        warnings: ['Неизвестный класс арматуры или бетона.'],
        notes: [],
      };
    }
    if (!Number.isFinite(d) || d <= 0) {
      return { ok: false, groups: [], warnings: ['Диаметр стержня должен быть положительным.'], notes: [] };
    }
    if (!Number.isFinite(asCal) || !Number.isFinite(asEf) || asCal <= 0 || asEf <= 0) {
      return {
        ok: false,
        groups: [],
        warnings: ['Площади As,cal и As,ef должны быть положительными числами.'],
        notes: [],
      };
    }

    const eta1 = rebar.eta1;
    const eta2 = d > 32 ? 0.9 : 1.0;
    const rbond = eta1 * eta2 * rbt;
    const as = barAreaMm2(d);
    const us = barPerimeterMm(d);
    const l0 = basicAnchorageLength(rebar.rs, d, rbt, eta1, eta2);

    const alpha1 = state === 'compression' ? 0.75 : 1.0;
    const ratio = asCal / asEf;
    const lanCalc = alpha1 * l0 * ratio;

    const minByDiameter = MIN_DIAMETERS * d;
    const minByBase = MIN_BASE_FRACTION * l0;
    const minimum = Math.max(minByDiameter, MIN_ABS_MM, minByBase);
    const lan = Math.max(lanCalc, minimum);

    const warnings: string[] = [];
    if (rebar.smooth) {
      warnings.push(
        'Прямая анкеровка допускается только для арматуры периодического профиля (п. 10.3.22): ' +
          'для гладких стержней предусматривают крюки, петли, приваренные поперечные стержни или специальные анкерные устройства.',
      );
    }
    if (asCal > asEf) {
      warnings.push(
        `Требуемая площадь больше установленной (As,cal/As,ef = ${fmtNumber(ratio, 2)}): ` +
          'длина анкеровки увеличена пропорционально — проверьте армирование.',
      );
    }
    if (lanCalc < minimum) {
      warnings.push(
        `Расчётная длина ${fmtNumber(lanCalc, 0)} мм меньше минимальной: принята по минимуму п. 10.3.25.`,
      );
    }
    if (eta2 < 1) {
      warnings.push(
        `Диаметр ${fmtNumber(d, 0)} мм больше 32: коэффициент η2 = 0,9 (п. 10.3.24).`,
      );
    }

    return {
      ok: true,
      warnings,
      figures: [
        {
          title: 'Схема анкеровки стержня в бетоне',
          placement: 'top',
          svg: renderAnchorageDiagram({
            d,
            rebar: rebarKey,
            rs: rebar.rs,
            concrete: concreteKey,
            rbt,
            l0,
            lan,
            alpha1,
            ratio,
            minByDiameter,
            minAbs: MIN_ABS_MM,
            minByBase,
            minimum,
          }),
        },
      ],
      notes: [
        'Базовая длина: l0,an = Rs·As/(Rbond·us), Rbond = η1·η2·Rbt (СП 63.13330.2018, п. 10.3.24).',
        'Требуемая длина: l_an = α1·l0,an·(As,cal/As,ef) (п. 10.3.25); принята не менее 15d, 200 мм и 0,3·l0,an.',
        'Уменьшение длины анкеровки за счёт поперечной арматуры, анкерных устройств или обжатия бетона допускается не более чем на 30 % (п. 10.3.25).',
        'Для мелкозернистого бетона группы А длину увеличивают на 10d для растянутого и на 5d для сжатого бетона.',
      ],
      groups: [
        {
          title: 'Результат',
          rows: [
            {
              label: 'Требуемая длина анкеровки l_an',
              value: lan,
              unit: 'мм',
              formula: 'l_an = max(α1·l0,an·As,cal/As,ef; 15d; 200; 0,3·l0,an)',
              emphasis: true,
              digits: 0,
            },
            {
              label: 'То же в диаметрах',
              value: lan / d,
              unit: 'd',
              formula: 'l_an / d',
              digits: 1,
            },
          ],
        },
        {
          title: 'Расчётные величины',
          rows: [
            { label: 'Площадь стержня As', value: as, unit: 'мм²', formula: 'πd²/4', digits: 1 },
            { label: 'Периметр стержня us', value: us, unit: 'мм', formula: 'πd', digits: 1 },
            { label: 'Сцепление Rbond', value: rbond, unit: 'МПа', formula: 'η1·η2·Rbt', digits: 3 },
            { label: 'Базовая длина l0,an', value: l0, unit: 'мм', formula: 'Rs·As/(Rbond·us)', digits: 0 },
            { label: 'Коэффициент α1', value: alpha1, formula: state === 'compression' ? 'сжатый' : 'растянутый', digits: 2 },
            { label: 'Отношение As,cal/As,ef', value: ratio, formula: 'As,cal / As,ef', digits: 3 },
          ],
        },
        {
          title: 'Минимальные значения',
          rows: [
            { label: '15d', value: minByDiameter, unit: 'мм', formula: '15·d', digits: 0 },
            { label: 'Абсолютный минимум', value: MIN_ABS_MM, unit: 'мм', digits: 0 },
            { label: '0,3·l0,an', value: minByBase, unit: 'мм', digits: 0 },
            { label: 'Принятый минимум', value: minimum, unit: 'мм', formula: 'max из трёх', digits: 0 },
          ],
        },
      ],
    };
  },
};

/** Список параметров для документации (экспорт для тестов). */
export const anchorageParams: readonly ParamDef[] = anchorage.params;
