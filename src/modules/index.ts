/**
 * Сборка реестра: разделы и модули расчётов.
 *
 * Чтобы добавить расчёт, достаточно создать модуль в `src/modules/<id>/module.ts`
 * и зарегистрировать его здесь одним вызовом. Главная страница, маршруты,
 * авто-пересчёт, отчёт и сводная документация подхватят его сами.
 */

import { CalcRegistry } from '../core/registry';
import { SECTIONS } from '../core/sections';
import type { CalcModule } from '../core/types';
import { anchorage } from './anchorage/module';
import { beamForces } from './beam-forces/module';
import { building3d } from './building-3d/module';
import { ndmBending } from './ndm-bending/module';
import { ndmSelection } from './ndm-selection/module';
import { deflection } from './deflection/module';
import { floorLoads } from './floor-loads/module';
import { slabDxf } from './slab-dxf/module';
import { supportN } from './support-n/module';
import { shear } from './shear/module';
import { shearSelection } from './shear-selection/module';
import { rebarSmear } from './rebar-smear/module';

/**
 * Модули расчётов сайта.
 * Порядок массива — порядок вывода внутри раздела.
 */
export const MODULES: readonly CalcModule[] = [rebarSmear, anchorage, ndmBending, ndmSelection, shear, shearSelection, deflection, slabDxf, supportN, beamForces, building3d, floorLoads];

/**
 * Создаёт реестр с разделами и зарегистрированными модулями.
 * @returns готовый реестр для страниц и документации
 */
export function createRegistry(): CalcRegistry {
  const registry = new CalcRegistry();
  for (const section of SECTIONS) registry.registerSection(section);
  for (const module of MODULES) registry.register(module);
  return registry;
}
