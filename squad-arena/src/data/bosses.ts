import type { WorldThemeId } from '../world/SceneMapLoader';

export const WORLD_BOSS_META: Record<WorldThemeId, { alias: string; name: string }> = {
  grasslands: { alias: 'boss_tree', name: '🌳 ÁRBOL GIGANTE' },
  desert: { alias: 'boss_dragon', name: '🐉 BEBÉ DRAGÓN' },
  beach: { alias: 'boss_kaiju', name: '🦖 KAIJU' },
  citadel: { alias: 'boss_megaknight', name: '⚔️ MEGACABALLERO' },
  snowpeak: { alias: 'boss_yeti', name: '❄️ YETI' },
  lava: { alias: 'boss_pekka', name: '🤖 P.E.K.K.A.' },
  spooky: { alias: 'boss_kaiju_spooky', name: '🎃 KAIJU TENEBROSO' },
};

export const HUNT_GOALS = {
  dodge: 'Sal de la zona roja antes del golpe',
  defeat: 'Derrota a un jefe con tu escuadrón',
  fusion: 'Abre un cofre con una llave de fusión',
} as const;
export type HuntGoal = keyof typeof HUNT_GOALS;
export const HUNT_REWARD = 25;
export const GOALS = Object.keys(HUNT_GOALS) as HuntGoal[];
export type HuntBook = Partial<Record<WorldThemeId, HuntGoal[]>>;

export function readHunts(saved?: HuntBook): HuntBook {
  const book: HuntBook = {};
  for (const id of Object.keys(WORLD_BOSS_META) as WorldThemeId[]) {
    const goals = saved?.[id];
    if (Array.isArray(goals)) book[id] = GOALS.filter(g => goals.includes(g));
  }
  return book;
}
