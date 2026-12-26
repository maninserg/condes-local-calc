/**
 * Контракты ядра: раздел, модуль расчёта, параметры ввода, результат.
 *
 * Модуль расчёта не знает ни про DOM, ни про страницы: он принимает значения
 * параметров и возвращает структуру результата. Благодаря этому один и тот же
 * модуль обслуживает форму, автоматический пересчёт и отчёт для печати.
 */

/** Идентификатор параметра внутри модуля. */
export type ParamId = string;

/** Строка списка слоёв: толщина и удельный вес материала. */
export interface LayerValue {
  /** Название слоя (например, «Стяжка», «Покрытие»). */
  readonly name: string;
  /** Толщина слоя, мм. */
  readonly thicknessMm: number | string;
  /** Удельный вес материала, кг/м³. */
  readonly densityKgM3: number | string;
}

/** Значение параметра: число, строка или список слоёв. */
export type ParamValue = number | string | readonly LayerValue[];

/** Набор значений параметров, введённых пользователем. */
export type ParamValues = Record<ParamId, ParamValue>;

/** Вид поля ввода. */
export type ParamKind = 'number' | 'select' | 'text' | 'layers' | 'file' | 'zip';

/** Один вариант в выпадающем списке. */
export interface ParamOption {
  /** Значение, попадающее в расчёт. */
  readonly value: string;
  /** Подпись, которую видит человек. */
  readonly label: string;
}

/** Описание поля ввода, из которого строится форма. */
export interface ParamDef {
  /** Уникальный идентификатор внутри модуля. */
  readonly id: ParamId;
  /** Подпись поля. */
  readonly label: string;
  /** Единица измерения, выводится рядом с полем. */
  readonly unit?: string;
  /** Вид поля. */
  readonly kind: ParamKind;
  /** Значение по умолчанию. */
  readonly default: ParamValue;
  /** Минимальное допустимое значение (для `number`). */
  readonly min?: number;
  /** Максимальное допустимое значение (для `number`). */
  readonly max?: number;
  /** Шаг изменения (для `number`). */
  readonly step?: number;
  /** Варианты выбора (для `select`). */
  readonly options?: readonly ParamOption[];
  /** Ссылка на памятку по созданию файла (показывается рядом с загрузкой). */
  readonly memoHref?: string;
  /** Подпись ссылки на памятку. */
  readonly memoLabel?: string;
  /** Ссылка на пример файла для кнопки «Загрузить пример». */
  readonly exampleHref?: string;
  /** Подпись кнопки загрузки примера. */
  readonly exampleLabel?: string;
  /** Пояснение под полем. */
  readonly hint?: string;
  /**
   * Поле вычисляется модулем (normalize) и не редактируется человеком:
   * страница показывает значение и блокирует ввод.
   */
  readonly derived?: boolean;
}

/** Строка таблицы результатов. */
export interface ResultRow {
  /** Название величины. */
  readonly label: string;
  /** Значение: число или готовая строка. */
  readonly value: number | string;
  /** Единица измерения. */
  readonly unit?: string;
  /** Формула или ссылка на пункт норм. */
  readonly formula?: string;
  /** true — выводится крупной карточкой как ключевой результат. */
  readonly emphasis?: boolean;
  /** Число знаков после запятой для числового значения. */
  readonly digits?: number;
}

/** Группа результатов под общим заголовком. */
export interface ResultGroup {
  /** Заголовок группы. */
  readonly title: string;
  /** Строки группы. */
  readonly rows: readonly ResultRow[];
}

/** Иллюстрация результата: подпись и готовая SVG-разметка. */
export interface ResultFigure {
  /** Заголовок рисунка. */
  readonly title: string;
  /** SVG-разметка (собирается модулем, числа и подписи — только из расчёта). */
  readonly svg: string;
  /**
   * Где показать: `top` — в самом верху панели результатов сразу под заголовком
   * «Результаты»; `before` — перед карточками и таблицами (по умолчанию);
   * `after` — после таблиц групп.
   */
  readonly placement?: 'top' | 'before' | 'after';
}

/** Группа полей дополнительного блока (например, один из планов армирования). */
export interface ExtraGroupDef {
  /** Идентификатор группы. */
  readonly id: string;
  /** Заголовок группы. */
  readonly label: string;
  /** Поля группы в порядке вывода. */
  readonly params: readonly ParamDef[];
  /** Подпись под группой по её значениям (например, обеспеченная площадь арматуры). */
  readonly summary?: (values: ParamValues) => string;
}

/** Дополнительный блок под кнопкой «Рассчитать», раскрываемый чекбоксом. */
export interface ExtraBlockDef {
  /** Текст чекбокса и заголовок блока. */
  readonly label: string;
  /** Надпись на кнопке запуска построения дополнительных рисунков. */
  readonly actionLabel: string;
  /** Группы полей (для плиты — четыре плана армирования). */
  readonly groups: readonly ExtraGroupDef[];
}

/** Значения дополнительного блока по идентификаторам групп. */
export type ExtraValues = Record<string, ParamValues>;

/** Чекбокс дополнительного результата под основным блоком параметров. */
export interface ExtraCheckDef {
  readonly id: string;
  readonly label: string;
}

/** Результат, который строится по включённому чекбоксу. */
export interface ExtraCheckResult {
  readonly figures?: readonly ResultFigure[];
  readonly groups?: readonly ResultGroup[];
  readonly warnings?: readonly string[];
}

/** Результат расчёта, не зависящий от представления. */
export interface CalcResult {
  /** true — расчёт выполнен и результаты достоверны. */
  readonly ok: boolean;
  /** Группы результатов. */
  readonly groups: readonly ResultGroup[];
  /** Предупреждения: расчёт выполнен, но есть ограничения. */
  readonly warnings: readonly string[];
  /** Пояснения и ссылки на нормативные документы. */
  readonly notes: readonly string[];
  /** Рисунки (эпюры, схемы), если расчёт их строит. */
  readonly figures?: readonly ResultFigure[];
}

/** Раздел, объединяющий расчёты по теме. */
export interface CalcSection {
  /** Идентификатор раздела. */
  readonly id: string;
  /** Название раздела. */
  readonly title: string;
  /** Пояснение: что входит в раздел. */
  readonly description: string;
  /** Порядок вывода: меньшие значения выше. */
  readonly order: number;
}

/** Модуль расчёта — единственная точка расширения сайта. */
export interface CalcModule {
  /** Идентификатор модуля, используется в адресе `#/calc/<id>`. */
  readonly id: string;
  /** Идентификатор раздела, к которому относится расчёт. */
  readonly sectionId: string;
  /** Название расчёта. */
  readonly title: string;
  /** Короткое пояснение под названием. */
  readonly subtitle: string;
  /** Нормативная база, например «СП 63.13330.2018». */
  readonly standard: string;
  /** Описание расчёта для главной страницы и сводной документации. */
  readonly description: string;
  /** Поля ввода в порядке вывода. */
  readonly params: readonly ParamDef[];
  /** Допуск сверки с эталоном, % (для документации и тестов). */
  readonly tolerancePercent?: number;
  /** true — расчёт запускается только кнопкой «Рассчитать», без автопересчёта. */
  readonly manualCompute?: boolean;
  /** Дополнительный блок под кнопкой «Рассчитать» (сворачивается чекбоксом). */
  readonly extra?: ExtraBlockDef;
  /** Чекбоксы дополнительных результатов под блоком extra. */
  readonly extraChecks?: readonly ExtraCheckDef[];

  /** Выполняет расчёт по значениям параметров. */
  compute(values: ParamValues): CalcResult;

  /** Строит результаты по включённому чекбоксу (вызывается из страницы расчёта). */
  extraCheck?(values: ParamValues, checkId: string): ExtraCheckResult;

  /**
   * Монтирует интерактивное представление результата (например, 3D-просмотр)
   * в панель результатов. Возвращает функцию очистки.
   */
  mountResult?(host: HTMLElement, values: ParamValues, result: CalcResult): void | (() => void);

  /**
   * Строит дополнительные рисунки по значениям основного расчёта и блока `extra`.
   * Вызывается кнопкой дополнительного блока; при ошибке бросает исключение с понятным текстом.
   */
  extraFigures?(values: ParamValues, extra: ExtraValues): readonly ResultFigure[];

  /**
   * Приводит значения к расчётным: например, обнуляет поле, зависящее от другого.
   *
   * Страница применяет результат обратно в форму, поэтому зависимое поле
   * покажет вычисленное значение и станет недоступным для ввода. Расчёт
   * и отчёт всегда получают уже приведённые значения.
   */
  normalize?(values: ParamValues): ParamValues;

  /**
   * Дополнительные группы для подробного отчёта.
   * Если не задан, отчёт строится из результата `compute`.
   */
  report?(values: ParamValues, result: CalcResult): readonly ResultGroup[];
}
