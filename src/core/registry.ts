/**
 * Реестр разделов и модулей расчётов.
 *
 * Единственное место, где сайт узнаёт, какие расчёты существуют.
 * Модуль регистрируется один раз при сборке реестра, страницы только читают.
 */

import type { CalcModule, CalcSection } from './types';

/** Ошибка регистрации: повторяющийся идентификатор или неизвестный раздел. */
export class RegistryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RegistryError';
  }
}

/** Хранилище разделов и модулей расчёта. */
export class CalcRegistry {
  private readonly sectionsById = new Map<string, CalcSection>();
  private readonly modulesById = new Map<string, CalcModule>();

  /**
   * Добавляет раздел.
   * @param section описание раздела
   */
  registerSection(section: CalcSection): void {
    if (this.sectionsById.has(section.id)) {
      throw new RegistryError(`Раздел «${section.id}» уже зарегистрирован`);
    }
    this.sectionsById.set(section.id, section);
  }

  /**
   * Добавляет модуль расчёта. Раздел должен быть зарегистрирован заранее.
   * @param module модуль расчёта
   */
  register(module: CalcModule): void {
    if (this.modulesById.has(module.id)) {
      throw new RegistryError(`Модуль «${module.id}» уже зарегистрирован`);
    }
    if (!this.sectionsById.has(module.sectionId)) {
      throw new RegistryError(
        `Модуль «${module.id}» ссылается на незарегистрированный раздел «${module.sectionId}»`,
      );
    }
    this.modulesById.set(module.id, module);
  }

  /**
   * Возвращает раздел по идентификатору.
   * @param id идентификатор раздела
   */
  section(id: string): CalcSection | undefined {
    return this.sectionsById.get(id);
  }

  /**
   * Возвращает модуль по идентификатору.
   * @param id идентификатор модуля
   */
  module(id: string): CalcModule | undefined {
    return this.modulesById.get(id);
  }

  /** Разделы в порядке вывода. */
  sections(): readonly CalcSection[] {
    return [...this.sectionsById.values()].sort((a, b) => a.order - b.order);
  }

  /** Все модули. */
  modules(): readonly CalcModule[] {
    return [...this.modulesById.values()];
  }

  /**
   * Модули одного раздела, в порядке регистрации.
   * @param sectionId идентификатор раздела
   */
  modulesOf(sectionId: string): readonly CalcModule[] {
    return this.modules().filter((module) => module.sectionId === sectionId);
  }

  /** Количество зарегистрированных модулей. */
  get size(): number {
    return this.modulesById.size;
  }

  /** true — ни одного модуля ещё нет. */
  isEmpty(): boolean {
    return this.modulesById.size === 0;
  }
}
