import { ArenaTraps, trapInfo, trapKind, type TrapKind } from './ArenaTraps';
import { cliffGeometry, instanceInCells, placeProps, plantPatches, staticModel } from './StaticModels';
import * as THREE from 'three';
import { paintMine, paintPath, paintPlaza, paintSurface } from './TerrainArt';
import { animateWater, stormRing, waterMask } from './Ambient';
import { AssetLibrary } from './AssetLibrary';

export type WorldThemeId =
  | 'grasslands'
  | 'desert'
  | 'beach'
  | 'citadel'
  | 'snowpeak'
  | 'lava'
  | 'spooky';

export interface WorldThemeMeta {
  id: WorldThemeId;
  name: string;
  sceneFile: string;
  icon: string;
  skyColor: string;
  fogColor: string;
  grassColors: [string, string, string];
  dirtColor: string;
  waterColor: string;
  cliffColor: string;
  darkCliffColor: string;
  treeLeafColors: [string, string];
  bridgeColor: string;
}

export const WORLD_THEMES: WorldThemeMeta[] = [
  {
    id: 'grasslands',
    name: 'Mundo Verde',
    sceneFile: 'world_grasslands_1.json',
    icon: '🌿',
    skyColor: '#67c8ff',
    fogColor: '#8ad8ff',
    grassColors: ['#70cc37', '#62be2e', '#7fd642'],
    dirtColor: '#e2bd78',
    waterColor: '#26b7e8',
    cliffColor: '#8a6b48',
    darkCliffColor: '#6b4f34',
    treeLeafColors: ['#2ea836', '#46c944'],
    bridgeColor: '#c27b38',
  },
  {
    id: 'desert',
    name: 'Mundo Desierto',
    sceneFile: 'world_desert_1.json',
    icon: '🏜️',
    skyColor: '#8cd3ff',
    fogColor: '#f6d69d',
    grassColors: ['#f0be67', '#e6b156', '#f7cb78'],
    dirtColor: '#d98a4b',
    waterColor: '#22b8cf',
    cliffColor: '#b45c32',
    darkCliffColor: '#8c4223',
    treeLeafColors: ['#4d9c38', '#68b847'],
    bridgeColor: '#a86531',
  },
  {
    id: 'beach',
    name: 'Mundo Playa',
    sceneFile: 'world_beach_1.json',
    icon: '🏖️',
    skyColor: '#56c2ff',
    fogColor: '#8ee2ff',
    grassColors: ['#f3d485', '#ebd074', '#69cc45'],
    dirtColor: '#d8b46d',
    waterColor: '#17c3e6',
    cliffColor: '#8f7d69',
    darkCliffColor: '#695c4e',
    treeLeafColors: ['#28b546', '#4ed459'],
    bridgeColor: '#ba7a3e',
  },
  {
    id: 'citadel',
    name: 'Mundo Real',
    sceneFile: 'world_citadel_1.json',
    icon: '🏰',
    skyColor: '#76c2ff',
    fogColor: '#a6d8ff',
    grassColors: ['#5cc24a', '#52b342', '#70cf58'],
    dirtColor: '#cbd5e1',
    waterColor: '#2596d8',
    cliffColor: '#7b8794',
    darkCliffColor: '#52606d',
    treeLeafColors: ['#258a3c', '#3db34d'],
    bridgeColor: '#b57b42',
  },
  {
    id: 'snowpeak',
    name: 'Mundo Helado',
    sceneFile: 'world_snowpeak_1.json',
    icon: '❄️',
    skyColor: '#7cc6fa',
    fogColor: '#cdeaff',
    grassColors: ['#e2f1fc', '#d1e8fa', '#eef7ff'],
    dirtColor: '#9dbbd4',
    waterColor: '#2292d6',
    cliffColor: '#64829c',
    darkCliffColor: '#48637a',
    treeLeafColors: ['#1e7a6d', '#34a393'],
    bridgeColor: '#8f6239',
  },
  {
    id: 'lava',
    name: 'Mundo de Lava',
    sceneFile: 'world_lava_1.json',
    icon: '🌋',
    skyColor: '#4b2135',
    fogColor: '#7c2d3a',
    grassColors: ['#57464f', '#4a3b44', '#66525d'],
    dirtColor: '#855346',
    waterColor: '#ff5e1a',
    cliffColor: '#3a2b34',
    darkCliffColor: '#271c24',
    treeLeafColors: ['#b93829', '#e25822'],
    bridgeColor: '#695757',
  },
  {
    id: 'spooky',
    name: 'Mundo Tenebroso',
    sceneFile: 'world_spooky_1.json',
    icon: '🎃',
    skyColor: '#2c1e4a',
    fogColor: '#4a326f',
    grassColors: ['#5b5d85', '#4c4e74', '#6d6f9a'],
    dirtColor: '#7b6f8a',
    waterColor: '#2ec48f',
    cliffColor: '#3f3856',
    darkCliffColor: '#2a243d',
    treeLeafColors: ['#3b2f63', '#5c4b8a'],
    bridgeColor: '#6e5245',
  },
];

export const WORLD_THEME_BY_ID: Record<WorldThemeId, WorldThemeMeta> = Object.fromEntries(
  WORLD_THEMES.map((w) => [w.id, w]),
) as Record<WorldThemeId, WorldThemeMeta>;

export const TILE_SIZE = 2.0;

export type ArenaLayout = '1' | '2' | '3' | 'showdown';

export function availableLayouts(world: WorldThemeId): ArenaLayout[] {
  return world === 'spooky' ? ['1', '2', 'showdown'] : ['1', '2', '3', 'showdown'];
}

export function layoutName(layout: ArenaLayout): string {
  return layout === 'showdown' ? 'Cerco' : 'Mapa ' + layout;
}

function sceneFor(theme: WorldThemeMeta, layout: ArenaLayout): string {
  return layout === '1' ? theme.sceneFile : `world_${theme.id}_${layout === 'showdown' ? 'showdown_1' : layout}.json`;
}

export interface ParsedWorldMap {
  layout: ArenaLayout;
  source: string | null;
  theme: WorldThemeMeta;
  width: number;
  height: number;
  worldSize: number;
  // Walkability grid (true = squad can walk here)
  walkable: boolean[][];
  waterGrid: boolean[][];
  pathGrid: boolean[][];
  // Tall grass grid (true = Jinete gets 3x turbo regen + speed!)
  tallGrass: boolean[][];
  // Key world coordinates converted to centered Three.js (x, z)
  minePos: { x: number; z: number };
  chestSlots: { x: number; z: number; isInner: boolean }[];
  treeSlots: { x: number; z: number }[];
  crateSlots: { x: number; z: number }[];
  outerSpawns: { x: number; z: number }[];
  innerSpawns: { x: number; z: number }[];
  playerSpawns: { x: number; z: number }[];
  // Rendered 3D static geometry group
  group: THREE.Group;
  mineModel: THREE.Group | null;
  mineMixer: THREE.AnimationMixer | null;
  traps: ArenaTraps | null;
  trapGrid: boolean[][];
  gemMineCrystal: THREE.Mesh;
  /** Resting height of the beacon crystal (above the real mine model or on the fallback plinth). */
  gemMineCrystalY: number;
  gemMineHalo: THREE.Mesh;
  vineWall: THREE.Mesh;
  setVineRadius: (radius: number) => void;
}

interface RawSceneLevel {
  width: number;
  height: number;
  tilesL: number[];
  data_terrain: string[];
  data_paths: string[];
  data_objects: string[];
  data_zones: string[];
}

const mapCache = new Map<string, RawSceneLevel>();

async function fetchSceneLevel(sceneFile: string): Promise<RawSceneLevel | null> {
  const cached = mapCache.get(sceneFile);
  if (cached) return cached;
  try {
    const res = await fetch(`/local-assets/scene/${sceneFile}`);
    if (!res.ok) return null;
    const json = (await res.json()) as { level?: RawSceneLevel };
    if (!json.level || !Array.isArray(json.level.tilesL)) return null;
    mapCache.set(sceneFile, json.level);
    return json.level;
  } catch {
    return null;
  }
}


export function tileToWorld(tx: number, ty: number, width: number, height: number): { x: number; z: number } {
  return {
    x: (tx - width / 2 + 0.5) * TILE_SIZE,
    z: (ty - height / 2 + 0.5) * TILE_SIZE,
  };
}

export function worldToTile(
  wx: number,
  wz: number,
  width: number,
  height: number,
): { tx: number; ty: number } {
  return {
    tx: Math.floor(wx / TILE_SIZE + width / 2),
    ty: Math.floor(wz / TILE_SIZE + height / 2),
  };
}

export function isWalkableWorldPos(map: ParsedWorldMap, wx: number, wz: number): boolean {
  const { tx, ty } = worldToTile(wx, wz, map.width, map.height);
  if (tx < 1 || ty < 1 || tx >= map.width - 1 || ty >= map.height - 1) return false;
  return map.walkable[ty][tx];
}

export function isTallGrassWorldPos(map: ParsedWorldMap, wx: number, wz: number): boolean {
  const { tx, ty } = worldToTile(wx, wz, map.width, map.height);
  if (tx < 0 || ty < 0 || tx >= map.width || ty >= map.height) return false;
  return map.tallGrass[ty][tx];
}

function createProceduralFallbackLevel(): RawSceneLevel {
  const W = 64;
  const H = 64;
  const tilesL = new Array<number>(W * H).fill(0);
  const data_terrain = ['Grassland Water', 'Grassland Dark Cliff 3', 'Grassland Grass 1', 'Grassland Cliff 3'];
  const data_paths = ['Grassland Dirt 1'];
  const data_objects = [
    'Generic Chest Slot Common 1',
    'Grasslands Mine Slot',
    'Grassland Bridge 3',
    'Grassland Deco Grass 4',
    'Grassland Pine 1',
  ];
  const data_zones = ['CommonChest', 'Box', 'Tree', 'Outer', 'Inner'];

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const dx = x - 31.5;
      const dy = y - 31.5;
      const dist = Math.hypot(dx, dy);
      let terrain = 3; // grass
      let path = 0;
      let obj = 0;
      let height = 2;

      if (x < 3 || y < 3 || x > 60 || y > 60) {
        terrain = 2; // dark cliff border
        height = 4;
      } else if (dist > 11.5 && dist < 14.5 && Math.abs(dx) > 2.5 && Math.abs(dy) > 2.5) {
        terrain = 1; // river moat around center island
        height = 1;
      } else if (Math.abs(dx) <= 2 || Math.abs(dy) <= 2) {
        path = 1;
        if (dist > 11.5 && dist < 14.5) obj = 3; // bridge
      }

      if (x === 31 && y === 31) obj = 2; // mine
      tilesL[y * W + x] = terrain | (path << 4) | (height << 9) | (obj << 12);
    }
  }
  return { width: W, height: H, tilesL, data_terrain, data_paths, data_objects, data_zones };
}

// Shared by the small selection previews and the playable level. Paint the actual decks,
// including the parts that cover tiles on either side of the bridge anchor.
function classify(raw: RawSceneLevel) {
  const { width, height, tilesL } = raw;
  const grid = () => Array.from({ length: height }, (): boolean[] => Array(width).fill(false));
  const waterGrid = grid(), pathGrid = grid(), walkable = grid();
  const trapGrid = grid();
  let hazard: TrapKind | null = null;
  const bridges: number[] = [];
  let mine = Math.floor(height / 2) * width + Math.floor(width / 2);
  tilesL.forEach((v, i) => {
    const x = i % width, y = Math.floor(i / width);
    const terrain = raw.data_terrain[(v & 15) - 1] ?? '';
    const obj = raw.data_objects[((v >> 12) & 255) - 1] ?? '';
    const elevation = (v >> 9) & 7;
    const water = elevation <= 1 || (/water|ocean|river/i.test(terrain) && !/floor|cliff/i.test(terrain));
    waterGrid[y][x] = water;
    pathGrid[y][x] = !water && !!raw.data_paths[((v >> 4) & 3) - 1];
    walkable[y][x] = !water && elevation === 2;
    const kind = trapKind(obj);
    if (kind) { hazard = kind; trapGrid[y][x] = true; }
    if (/bridge/i.test(obj)) bridges.push(i);
    if (/mine slot/i.test(obj)) mine = i;
  });
  for (const i of bridges) {
    const bx = i % width, by = Math.floor(i / width);
    for (let y = by - 1; y <= by + 1; y++) {
      for (let x = bx - 1; x <= bx + 1; x++) {
        if (waterGrid[y]?.[x]) walkable[y][x] = true;
      }
    }
  }

  // Some original islands are scenery. Only cells with a path to the mine can host
  // a spawn, a monster or a drop. Match the four-way flood used by Navigator.
  const connected = grid();
  const queue = [mine];
  for (let n = 0; n < queue.length; n++) {
    const i = queue[n], x = i % width, y = Math.floor(i / width);
    if (x <= 0 || y <= 0 || x >= width - 1 || y >= height - 1 || connected[y][x] || !walkable[y][x]) continue;
    connected[y][x] = true;
    queue.push(i - 1, i + 1, i - width, i + width);
  }
  return { waterGrid, pathGrid, walkable: connected, mine, trapGrid, hazard: hazard as TrapKind | null };
}

export async function paintArenaPreview(canvas: HTMLCanvasElement, world: WorldThemeId, layout: ArenaLayout): Promise<void> {
  const theme = WORLD_THEME_BY_ID[world];
  const raw = await fetchSceneLevel(sceneFor(theme, layout));
  if (!raw || !canvas.isConnected) return;
  const { waterGrid, pathGrid, walkable, mine, trapGrid, hazard } = classify(raw);
  const ctx = canvas.getContext('2d')!;
  const cell = canvas.width / raw.width;
  for (let y = 0; y < raw.height; y++) {
    for (let x = 0; x < raw.width; x++) {
      ctx.fillStyle = waterGrid[y][x] ? walkable[y][x] ? '#ffe994' : theme.waterColor :
        !walkable[y][x] ? theme.darkCliffColor : trapGrid[y][x] && hazard ? trapInfo[hazard].color : pathGrid[y][x] ? theme.dirtColor : theme.grassColors[0];
      ctx.fillRect(x * cell, y * cell, cell, cell);
    }
  }
  ctx.save();
  ctx.translate((mine % raw.width + .5) * cell, (Math.floor(mine / raw.width) + .5) * cell);
  ctx.rotate(Math.PI / 4);
  ctx.fillStyle = '#42ffdd';
  ctx.strokeStyle = '#172047';
  ctx.lineWidth = 4;
  ctx.fillRect(-10,-10,20,20);
  ctx.strokeRect(-10,-10,20,20);
  ctx.restore();
}

export async function loadWorldMap(themeId: WorldThemeId, layout: ArenaLayout = '1'): Promise<ParsedWorldMap> {
  const theme = WORLD_THEME_BY_ID[themeId] ?? WORLD_THEMES[0];
  const sceneFile = sceneFor(theme, layout);
  const [level] = await Promise.all([fetchSceneLevel(sceneFile), AssetLibrary.preloadWorldProps(theme.id), AssetLibrary.load('gemmine'), AssetLibrary.load('combat')]);
  const raw = level ?? createProceduralFallbackLevel();
  const W = raw.width;
  const H = raw.height;
  const { waterGrid, pathGrid, walkable, mine, trapGrid, hazard } = classify(raw);
  const tallGrass: boolean[][] = Array.from({ length: H }, () => Array(W).fill(false));
  const minePos = tileToWorld(mine % W, Math.floor(mine / W), W, H);
  const chestSlots: ParsedWorldMap['chestSlots'] = [];
  const treeSlots: ParsedWorldMap['treeSlots'] = [];
  const crateSlots: ParsedWorldMap['crateSlots'] = [];
  const outerSpawns: ParsedWorldMap['outerSpawns'] = [];
  const innerSpawns: ParsedWorldMap['innerSpawns'] = [];
  const plates: { x: number; z: number }[] = [];
  const texSize = 2048;
  const pxPerTile = texSize / W;
  const canvas = document.createElement('canvas');
  canvas.width = texSize;
  canvas.height = texSize;
  const ctx = canvas.getContext('2d')!;

  // Collect instanced 3D props from the exact map tiles
  const cliffTransforms: { x: number; z: number; sx: number; sy: number; sz: number; dark: boolean }[] = [];
  const bridgeTransforms: { x: number; z: number; rot: number }[] = [];
  const bushTransforms: { x: number; z: number }[] = [];
  const houseTransforms: { x: number; z: number; rot: number }[] = [];
  const decorFlowerTransforms: { x: number; z: number; color: string }[] = [];
  const waterPadTransforms: { x: number; z: number }[] = [];
  const decoTreeTransforms: { x: number; z: number; scale: number }[] = [];

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const v = raw.tilesL[y * W + x];
      const terrainIdx = v & 0xf;
      const elevation = (v >> 9) & 0x7;
      const objIdx = (v >> 12) & 0xff;
      const objRot = ((v >> 20) & 0x3) * (Math.PI / 2);

      const terrainName = terrainIdx >= 1 && terrainIdx <= raw.data_terrain.length ? raw.data_terrain[terrainIdx - 1] : '';
      const objName = objIdx >= 1 && objIdx <= raw.data_objects.length ? raw.data_objects[objIdx - 1] : '';

      const pos = tileToWorld(x, y, W, H);
      const isWater = waterGrid[y][x];
      const isCliff = !isWater && elevation >= 3;
      const isBridge = /bridge/i.test(objName);

      // Pass 1: Vibrant sunlit meadow / sand / snow base + rich coastal water
      const px = x * pxPerTile;
      const py = y * pxPerTile;

      ctx.fillStyle = isWater ? theme.waterColor : theme.grassColors[0];
      ctx.fillRect(px, py, pxPerTile + 0.75, pxPerTile + 0.75);

      // Build raised 3D cliffs for cliff tiles
      if (isCliff) {
        const h = elevation >= 4 ? 2.8 : 1.7;
        cliffTransforms.push({
          x: pos.x,
          z: pos.z,
          sx: TILE_SIZE * 1.02,
          sy: h,
          sz: TILE_SIZE * 1.02,
          dark: /dark/i.test(terrainName),
        });
      }

      if (isBridge) bridgeTransforms.push({ x: pos.x, z: pos.z, rot: objRot });

      // Key interactive gameplay objects from the real map!
      if (trapGrid[y][x] && walkable[y][x]) {
        plates.push(pos);
      } else if (/chest slot/i.test(objName) && walkable[y][x]) {
        const distC = Math.hypot(pos.x, pos.z);
        chestSlots.push({ x: pos.x, z: pos.z, isInner: distC < 24 });
      } else if (/deco grass 4$|snowpeak deco grass 10$|spooky deco grass 1$|beach deco grass 21$|bush/i.test(objName) && walkable[y][x]) {
        tallGrass[y][x] = true;
        bushTransforms.push({ x: pos.x, z: pos.z });
      } else if (/pine|tree/i.test(objName)) {
        if (walkable[y][x] && Math.hypot(pos.x, pos.z) > 10 && Math.hypot(pos.x, pos.z) < 52) {
          treeSlots.push(pos);
        } else {
          decoTreeTransforms.push({ x: pos.x, z: pos.z, scale: 0.95 + ((x + y) % 3) * 0.14 });
        }
      } else if (/house/i.test(objName)) {
        houseTransforms.push({ x: pos.x, z: pos.z, rot: objRot });
      } else if (/flower|tulip|mushroom/i.test(objName) && walkable[y][x]) {
        const color = /blue/i.test(objName)
          ? '#38bdf8'
          : /pink|purple/i.test(objName)
            ? '#f472b6'
            : /red|mushroom/i.test(objName)
              ? '#ef4444'
              : '#fef08a';
        decorFlowerTransforms.push({ x: pos.x, z: pos.z, color });
      } else if (/nenuphar|water plank/i.test(objName)) {
        waterPadTransforms.push({ x: pos.x, z: pos.z });
      }
    }
  }

  // Compute clean walkable spawn points (10 outer ring spawns for the 10 squads + crates + monster camps)
  const playerSpawns: { x: number; z: number }[] = [];
  const totalSquads = 10;
  for (let i = 0; i < totalSquads; i++) {
    const angle = (i / totalSquads) * Math.PI * 2 + Math.PI / 2;
    let found: { x: number; z: number } | undefined;
    for (let r = 46; r >= 24; r -= 2) {
      const cx = Math.cos(angle) * r;
      const cz = Math.sin(angle) * r;
      // Ensure 3x3 walkable pocket around spawn
      const { tx, ty } = worldToTile(cx, cz, W, H);
      let ok = true;
      for (let dy = -1; dy <= 1 && ok; dy++) {
        for (let dx = -1; dx <= 1 && ok; dx++) {
          if (ty + dy < 2 || tx + dx < 2 || ty + dy >= H - 2 || tx + dx >= W - 2 || !walkable[ty + dy][tx + dx] || trapGrid[ty + dy][tx + dx]) {
            ok = false;
          }
        }
      }
      if (ok) {
        found = { x: cx, z: cz };
        break;
      }
    }
    if (!found) {
      // Narrow islands may have no 3x3 pocket on this exact radial line.
      let best = Infinity;
      for (let y = 1; y < H-1; y++) {
        for (let x = 1; x < W-1; x++) {
          if (!walkable[y][x] || trapGrid[y][x]) continue;
          const pos = tileToWorld(x, y, W, H);
          const distance = Math.hypot(pos.x - Math.cos(angle)*40, pos.z - Math.sin(angle)*40);
          if (distance < best) { found = pos; best = distance; }
        }
      }
    }
    playerSpawns.push(found ?? minePos);
  }

  // Keep the actual starting squares visible without moving the squad into a wall.
  for (const spawn of playerSpawns) {
    const { tx, ty } = worldToTile(spawn.x, spawn.z, W, H);
    for (let y = ty-1; y <= ty+1; y++) {
      for (let x = tx-1; x <= tx+1; x++) {
        const point = tileToWorld(x, y, W, H);
        if (Math.hypot(point.x-spawn.x, point.z-spawn.z) < 1.65) tallGrass[y][x] = false;
      }
    }
  }

  for (let i = bushTransforms.length - 1; i >= 0; i--) {
    const b = bushTransforms[i];
    const { tx, ty } = worldToTile(b.x, b.z, W, H);
    if (!tallGrass[ty][tx]) bushTransforms.splice(i, 1);
  }

  paintSurface(ctx, theme, pxPerTile, waterGrid, pathGrid);

  // Pass 2: Smooth continuous auto-tiled Dirt/Stone Paths (only outer corners rounded, zero scalloped bubbles!)
  ctx.save();
  const drawAutoPathTile = (x: number, y: number, pad: number) => {
    const px = x * pxPerTile;
    const py = y * pxPerTile;
    const hasN = y > 0 && pathGrid[y - 1][x];
    const hasS = y < H - 1 && pathGrid[y + 1][x];
    const hasW = x > 0 && pathGrid[y][x - 1];
    const hasE = x < W - 1 && pathGrid[y][x + 1];
    const r = pxPerTile * 0.28;
    const tl = !hasN && !hasW ? r : 0;
    const tr = !hasN && !hasE ? r : 0;
    const br = !hasS && !hasE ? r : 0;
    const bl = !hasS && !hasW ? r : 0;
    ctx.beginPath();
    ctx.roundRect(
      px - (hasW ? 0.5 : pad),
      py - (hasN ? 0.5 : pad),
      pxPerTile + (hasW ? 0.5 : pad) + (hasE ? 0.5 : pad),
      pxPerTile + (hasN ? 0.5 : pad) + (hasS ? 0.5 : pad),
      [tl, tr, br, bl],
    );
    ctx.fill();
  };

  // Warm earth rim along exposed outer path edges
  ctx.fillStyle = 'rgba(84, 52, 18, 0.28)';
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (pathGrid[y][x]) drawAutoPathTile(x, y, 2.5);
    }
  }
  // Crisp sunlit dirt path fill + warm stepping stone speckles
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!pathGrid[y][x]) continue;
      ctx.fillStyle = theme.dirtColor;
      drawAutoPathTile(x, y, 0);
      paintPath(ctx, x, y, pxPerTile, pathGrid);
    }
  }

  // Baked contact shading keeps landmarks grounded even with real-time shadows off.
  const contact = (point: {x: number; z: number}, radius: number) => {
    const x = (point.x / TILE_SIZE + W / 2) * pxPerTile;
    const y = (point.z / TILE_SIZE + H / 2) * pxPerTile;
    const r = radius * pxPerTile;
    const fade = ctx.createRadialGradient(x, y, 0, x, y, r);
    fade.addColorStop(0, '#17233559');
    fade.addColorStop(.58, '#17233530');
    fade.addColorStop(1, '#17233500');
    ctx.fillStyle = fade;
    ctx.fillRect(x-r,y-r,2*r,2*r);
  };
  cliffTransforms.forEach(c => contact(c, 1.17));
  bushTransforms.forEach(b => contact(b, .76));
  houseTransforms.forEach(h => contact(h, 1.8));
  ctx.restore();

  // Pass 3: Bright carved stone Royal Inner Plaza ring around the Gem Mine
  const mpx = (minePos.x / TILE_SIZE + W / 2) * pxPerTile;
  const mpy = (minePos.z / TILE_SIZE + H / 2) * pxPerTile;
  paintMine(ctx, mpx, mpy, pxPerTile);

  // Collect walkable outer/inner monster & crate spots
  for (let y = 6; y < H - 6; y += 3) {
    for (let x = 6; x < W - 6; x += 3) {
      if (!walkable[y][x] || tallGrass[y][x] || trapGrid[y][x]) continue;
      const pos = tileToWorld(x, y, W, H);
      const d = Math.hypot(pos.x - minePos.x, pos.z - minePos.z);
      if (d > 8 && d < 22) innerSpawns.push(pos);
      else if (d >= 24 && d < 50) {
        if ((x + y) % 2 === 0) outerSpawns.push(pos);
        else crateSlots.push(pos);
      }
    }
  }

  // BUGFIX: the real level files only place pines on cliffs or on the outer border, so no choppable
  // tree ever qualified and every match had 0 trees (Greg's chopping and Bosque de Cristal did nothing).
  // Fall back to clear 3x3 ground patches, spaced 6 m apart and off the crate/monster grid.
  if (treeSlots.length < 8) {
    const clearPatch = (cx: number, cy: number) => {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!walkable[cy + dy][cx + dx] || tallGrass[cy + dy][cx + dx] || trapGrid[cy + dy][cx + dx]) return false;
        }
      }
      return true;
    };
    const farFrom = (p: { x: number; z: number }, list: { x: number; z: number }[], min: number) =>
      list.every((q) => Math.hypot(p.x - q.x, p.z - q.z) >= min);
    for (let y = 8; y < H - 8; y++) {
      for (let x = 8; x < W - 8; x++) {
        // Stay off the crate/monster spawn lattice (every 3rd tile from 6) on both axes: >= ~2.8 m apart.
        if ((x - 6) % 3 === 0 || (y - 6) % 3 === 0) continue;
        if (!clearPatch(x, y)) continue;
        const pos = tileToWorld(x, y, W, H);
        const d = Math.hypot(pos.x - minePos.x, pos.z - minePos.z);
        if (d < 14 || d > 46) continue;
        if (!farFrom(pos, chestSlots, 4.5) || !farFrom(pos, playerSpawns, 7) || !farFrom(pos, treeSlots, 6)) continue;
        treeSlots.push(pos);
      }
    }
  }

  // ===== Build 3D Group (Instanced for blazing 60fps!) =====
  const group = new THREE.Group();
  const worldSize = W * TILE_SIZE;

  // Ground plane
  const groundTex = new THREE.CanvasTexture(canvas);
  groundTex.colorSpace = THREE.SRGBColorSpace;
  groundTex.anisotropy = 8;
  const lava = theme.id === 'lava';
  const groundMat = new THREE.MeshStandardMaterial({ map: groundTex, roughness: 0.88, metalness: 0.02 });
  const mask = waterMask(waterGrid);
  groundMat.addEventListener('dispose', () => mask.dispose());
  animateWater(groundMat, { worldSize, mask, lava });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(worldSize, worldSize), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  group.add(ground);

  // Outer sunny backdrop plane
  const outerWater = new THREE.Mesh(
    new THREE.PlaneGeometry(worldSize * 2.5, worldSize * 2.5),
    new THREE.MeshStandardMaterial({ color: theme.waterColor, roughness: 0.4, metalness: 0.08 }),
  );
  animateWater(outerWater.material, { lava });
  outerWater.rotation.x = -Math.PI / 2;
  outerWater.position.y = -0.35;
  group.add(outerWater);

  // Rounded stylized terraced Cliffs (chamfered/organic cartoon rocks instead of harsh square boxes!)
  const dummy = new THREE.Object3D();
  if (cliffTransforms.length > 0) {
    for (const dark of [false, true]) {
      const rocks: THREE.Matrix4[] = [];
      for (const c of cliffTransforms) {
        if (c.dark !== dark) continue;
        dummy.position.set(c.x, 0, c.z);
        dummy.rotation.set(0, Math.PI / 8, 0);
        dummy.scale.set(c.sx, c.sy * .85 + .28, c.sz);
        dummy.updateMatrix();
        rocks.push(dummy.matrix.clone());
      }
      if (!rocks.length) continue;
      const color = dark ? theme.darkCliffColor : theme.cliffColor;
      const geo = cliffGeometry(color, theme.grassColors[0]);
      const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .82 });
      instanceInCells(group, geo, material, rocks, { cell: 18, castShadow: true });
    }
  }

  // World-specific REAL converted 3D props for ALL 6 worlds!
  const worldPropMap: Record<
    WorldThemeId,
    { bridge: string; bush: string; bushAlt?: string; trees: string[]; house: string; deco: string[] }
  > = {
    grasslands: {
      bridge: 'world_bridge',
      bush: 'world_bush',
      bushAlt: 'world_highgrass',
      trees: ['world_pine2', 'world_pine3'],
      house: 'world_house',
      deco: ['world_mushroom', 'world_flower1', 'world_flower2'],
    },
    desert: {
      bridge: 'desert_bridge',
      bush: 'desert_bush',
      trees: ['desert_cactus', 'desert_bigcactus'],
      house: 'desert_wagoon',
      deco: ['desert_rock', 'desert_bigrock'],
    },
    beach: {
      bridge: 'beach_bridge',
      bush: 'beach_bamboo',
      trees: ['beach_palm', 'beach_bigpalm'],
      house: 'beach_bungalow',
      deco: ['beach_rock', 'beach_statue'],
    },
    citadel: {
      bridge: 'citadel_bridge',
      bush: 'citadel_bushpot',
      trees: ['citadel_pine', 'citadel_banner'],
      house: 'citadel_fountain',
      deco: ['world_rock', 'citadel_bushpot'],
    },
    snowpeak: {
      bridge: 'snowpeak_bridge',
      bush: 'snowpeak_icecube',
      trees: ['snowpeak_pine'],
      house: 'snowpeak_castle',
      deco: ['snowpeak_bigrock', 'snowpeak_icecube'],
    },
    lava: {
      bridge: 'lava_bridge',
      bush: 'lava_firepot',
      trees: ['lava_bones', 'lava_bigrock'],
      house: 'lava_cauldron',
      deco: ['lava_firepot', 'lava_bones'],
    },
    spooky: {
      bridge: 'spooky_bridge',
      bush: 'spooky_firepot',
      trees: ['spooky_tree'],
      house: 'spooky_castle',
      deco: ['spooky_firepot', 'spooky_fence'],
    },
  };
  const wp = worldPropMap[theme.id];
  const traps = hazard && plates.length ? new ArenaTraps(hazard, plates) : null;
  if (traps) group.add(traps.group);

  // REAL World Bridges (all 6 worlds!)
  if (bridgeTransforms.length > 0) {
    const hasRealBridge = AssetLibrary.has(wp.bridge);
    const deckMat = new THREE.MeshStandardMaterial({ color: theme.bridgeColor, roughness: 0.68 });
    const railMat = new THREE.MeshStandardMaterial({ color: '#78350f', roughness: 0.75 });
    if (hasRealBridge) {
      placeProps(group, bridgeTransforms.map((b) => ({ alias: wp.bridge, size: 6.4, x: b.x, y: 0.02, z: b.z, rot: b.rot })));
    }
    for (const b of hasRealBridge ? [] : bridgeTransforms) {
      const bg = new THREE.Group();
      bg.position.set(b.x, 0.16, b.z);
      bg.rotation.y = b.rot;
      const deck = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.28, 4.6), deckMat);
      deck.receiveShadow = true;
      deck.castShadow = true;
      bg.add(deck);
      for (const s of [-1, 1]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(5.8, 0.55, 0.34), railMat);
        rail.position.set(0, 0.36, s * 2.2);
        rail.castShadow = true;
        bg.add(rail);
      }
      group.add(bg);
    }
  }

  // REAL Tall Grass / Bushes / Bamboo / Ice / Firepots (all 6 worlds!)
  if (bushTransforms.length > 0) {
    if (AssetLibrary.has(wp.bush)) {
      const patches = new Map<string, THREE.Vector3[]>();
      for (let i = 0; i < bushTransforms.length; i++) {
        const b = bushTransforms[i];
        const alias = i % 3 === 0 && wp.bushAlt && AssetLibrary.has(wp.bushAlt) ? wp.bushAlt : wp.bush;
        const patch = patches.get(alias) ?? [];
        patch.push(new THREE.Vector3(b.x, 0, b.z));
        patches.set(alias, patch);
      }
      for (const [alias, patch] of patches) {
        plantPatches(group, alias, theme.id === 'grasslands' ? .86 : 1.12, patch);
      }
    } else {
      const bushGeo = new THREE.ConeGeometry(0.85, 1.35, 6);
      const bushInst = new THREE.InstancedMesh(
        bushGeo,
        new THREE.MeshStandardMaterial({ color: '#22a638', roughness: 0.7 }),
        bushTransforms.length,
      );
      bushInst.receiveShadow = true;
      bushTransforms.forEach((b, i) => {
        dummy.position.set(b.x, 0.62, b.z);
        dummy.rotation.set(0, (i % 5) * 0.7, 0);
        dummy.scale.set(1.05, 0.9 + (i % 3) * 0.15, 1.05);
        dummy.updateMatrix();
        bushInst.setMatrixAt(i, dummy.matrix);
      });
      group.add(bushInst);
    }
  }

  // REAL World Trees / Cacti / Palms / Frozen Pines / Obsidian Rocks (all 6 worlds!)
  if (decoTreeTransforms.length > 0) {
    const availTrees = wp.trees.filter((a) => AssetLibrary.has(a));
    if (availTrees.length > 0) {
      placeProps(group, decoTreeTransforms.filter((_, i) => i % 3 === 0).map((t, n) => {
        const { tx, ty } = worldToTile(t.x, t.z, W, H);
        const height = (raw.tilesL[ty * W + tx] >> 9) & 7;
        return {
          alias: availTrees[(n * 3) % availTrees.length],
          size: 4.0 * t.scale,
          x: t.x,
          y: height >= 3 ? (height >= 4 ? 2.8 : 1.7)*.85 + .24 : 0,
          z: t.z,
          rot: n * 3 * 0.9,
        };
      }));
    } else {
      const trunkInst = new THREE.InstancedMesh(
        new THREE.CylinderGeometry(0.28, 0.4, 1.4, 7),
        new THREE.MeshStandardMaterial({ color: '#78350f', roughness: 0.85 }),
        decoTreeTransforms.length,
      );
      const leafInst = new THREE.InstancedMesh(
        new THREE.ConeGeometry(1.45, 2.8, 8),
        new THREE.MeshStandardMaterial({ color: theme.treeLeafColors[0], roughness: 0.7 }),
        decoTreeTransforms.length,
      );
      leafInst.castShadow = true;
      decoTreeTransforms.forEach((t, i) => {
        dummy.position.set(t.x, 2.6, t.z);
        dummy.rotation.set(0, i * 0.8, 0);
        dummy.scale.setScalar(t.scale);
        dummy.updateMatrix();
        trunkInst.setMatrixAt(i, dummy.matrix);

        dummy.position.set(t.x, 4.2, t.z);
        dummy.updateMatrix();
        leafInst.setMatrixAt(i, dummy.matrix);
      });
      group.add(trunkInst, leafInst);
    }
  }

  // REAL World Landmarks: Cottages, Desert Wagons, Beach Bungalows, Citadel Fountains, Snow Castles, Lava Cauldrons!
  if (houseTransforms.length > 0) {
    const hasRealHouse = AssetLibrary.has(wp.house);
    const wallMat = new THREE.MeshStandardMaterial({ color: '#fef3c7', roughness: 0.65 });
    const roofMat = new THREE.MeshStandardMaterial({ color: '#dc2626', roughness: 0.55 });
    const houses = houseTransforms.slice(0, 14);
    if (hasRealHouse) {
      placeProps(group, houses.map((h) => ({ alias: wp.house, size: 3.6, x: h.x, y: 2.35, z: h.z, rot: h.rot })));
    }
    for (const h of hasRealHouse ? [] : houses) {
      const hg = new THREE.Group();
      hg.position.set(h.x, 2.4, h.z);
      hg.rotation.y = h.rot;
      const body = new THREE.Mesh(new THREE.BoxGeometry(2.6, 2.0, 2.4), wallMat);
      body.position.y = 1.0;
      body.castShadow = true;
      hg.add(body);
      const roof = new THREE.Mesh(new THREE.ConeGeometry(2.3, 1.6, 4), roofMat);
      roof.position.y = 2.75;
      roof.rotation.y = Math.PI / 4;
      roof.castShadow = true;
      hg.add(roof);
      group.add(hg);
    }
  }

  // Water Lily Pads
  if (waterPadTransforms.length > 0) {
    const padInst = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.65, 0.65, 0.08, 10),
      new THREE.MeshStandardMaterial({ color: '#4ade80', roughness: 0.6 }),
      waterPadTransforms.length,
    );
    waterPadTransforms.forEach((p, i) => {
      dummy.position.set(p.x, 0.06, p.z);
      dummy.rotation.set(0, i, 0);
      dummy.scale.setScalar(0.85 + (i % 3) * 0.2);
      dummy.updateMatrix();
      padInst.setMatrixAt(i, dummy.matrix);
    });
    group.add(padInst);
  }

  // REAL Ground Props / Flowers / Mushrooms / Rocks / Statues / Firepots!
  if (decorFlowerTransforms.length > 0) {
    const availDeco = wp.deco.filter((a) => AssetLibrary.has(a));
    const fGeo = new THREE.SphereGeometry(0.24, 7, 6);
    const flowers = decorFlowerTransforms.slice(0, 48);
    if (availDeco.length > 0) {
      placeProps(group, flowers.map((f, idx) => ({
        alias: availDeco[idx % availDeco.length],
        size: theme.id === 'grasslands' ? (idx % 3 === 0 ? 0.72 : 0.62) : 1.15,
        x: f.x,
        z: f.z,
        rot: idx * 1.1,
      })));
    } else flowers.forEach((f) => {
      const m = new THREE.Mesh(fGeo, new THREE.MeshStandardMaterial({ color: f.color, roughness: 0.45 }));
      m.position.set(f.x, 0.2, f.z);
      group.add(m);
    });
  }

  // Central Gem Mine at exact minePos! (Uses REAL gemmine.glb when available!)
  const mineGroup = new THREE.Group();
  mineGroup.position.set(minePos.x, 0, minePos.z);

  const mineRig = AssetLibrary.instantiate('gemmine', 4.6);
  const realMine = mineRig?.root ?? null;
  const mineMixer = mineRig && new THREE.AnimationMixer(mineRig.clonedScene);
  let gemMineCrystal: THREE.Mesh;
  if (realMine) {
    mineGroup.add(realMine);
    // Floating emerald beacon crystal above the real Gem Mine
    gemMineCrystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(1.15, 0),
      new THREE.MeshStandardMaterial({
        color: '#10b981',
        emissive: '#34d399',
        emissiveIntensity: 0.26,
        roughness: 0.14,
        metalness: 0.25,
      }),
    );
    gemMineCrystal.scale.set(0.85, 1.5, 0.85);
    gemMineCrystal.position.y = 5.1;
    mineGroup.add(gemMineCrystal);
  } else {
    const plinth = new THREE.Mesh(
      new THREE.CylinderGeometry(3.5, 4.3, 0.75, 16),
      new THREE.MeshStandardMaterial({ color: '#64748b', roughness: 0.62, metalness: 0.2 }),
    );
    plinth.position.y = 0.38;
    plinth.receiveShadow = true;
    plinth.castShadow = true;
    mineGroup.add(plinth);

    const goldRim = new THREE.Mesh(
      new THREE.TorusGeometry(3.45, 0.3, 8, 24),
      new THREE.MeshStandardMaterial({ color: '#facc15', roughness: 0.25, metalness: 0.72 }),
    );
    goldRim.rotation.x = Math.PI / 2;
    goldRim.position.y = 0.78;
    mineGroup.add(goldRim);

    gemMineCrystal = new THREE.Mesh(
      new THREE.OctahedronGeometry(1.75, 0),
      new THREE.MeshStandardMaterial({
        color: '#10b981',
        emissive: '#34d399',
        emissiveIntensity: 0.26,
        roughness: 0.14,
        metalness: 0.25,
      }),
    );
    gemMineCrystal.scale.set(0.85, 1.65, 0.85);
    gemMineCrystal.position.y = 2.9;
    gemMineCrystal.castShadow = true;
    mineGroup.add(gemMineCrystal);
  }

  const gemMineHalo = new THREE.Mesh(
    new THREE.RingGeometry(4.6, 5.2, 36),
    new THREE.MeshBasicMaterial({
      color: '#34d399',
      transparent: true,
      opacity: 0.58,
      side: THREE.DoubleSide, forceSinglePass: true,
      depthWrite: false,
    }),
  );
  gemMineHalo.rotation.x = -Math.PI / 2;
  gemMineHalo.position.y = 0.08;
  mineGroup.add(gemMineHalo);
  group.add(mineGroup);

  const { vineWall, setVineRadius } = stormRing(worldSize);
  vineWall.position.set(minePos.x, 0.1, minePos.z);
  group.add(vineWall);

  // PERF: the arena is static (only the gem crystal bobs), so bake its local matrices once.
  group.updateMatrixWorld(true);
  group.traverse((obj) => {
    if (obj === gemMineCrystal || (obj as THREE.Bone).isBone) return;
    obj.matrixAutoUpdate = false;
  });

  return {
    theme, layout, source: level ? sceneFile : null,
    width: W,
    height: H,
    worldSize,
    walkable,
    waterGrid,
    pathGrid,
    tallGrass,
    minePos,
    chestSlots,
    treeSlots,
    crateSlots,
    outerSpawns,
    innerSpawns,
    playerSpawns,
    group,
    mineModel: realMine, mineMixer, traps, trapGrid,
    gemMineCrystal,
    gemMineCrystalY: gemMineCrystal.position.y,
    gemMineHalo,
    vineWall,
    setVineRadius,
  };
}

/** Models that loadPlazaScene() needs. */
export const PLAZA_SCENE_MODELS = ['plaza_castle', 'plaza_shop', 'plaza_arcade', 'plaza_campfire', 'plaza_balloon', 'world_pine2', 'tree'];

/**
 * Loads the REAL Squad Busters Plaza (`plaza.json`) + real 3D Plaza Castle,
 * Chicken Shop, Campfire, Balloon & Arcade buildings!
 */
export async function loadPlazaScene(): Promise<THREE.Group> {
  const group = new THREE.Group();
  const raw = await fetchSceneLevel('plaza.json');
  const W = raw?.width ?? 64;
  const H = raw?.height ?? 64;
  const worldSize = W * TILE_SIZE;

  const texSize = 2048;
  const pxPerTile = texSize / W;
  const canvas = document.createElement('canvas');
  canvas.width = texSize;
  canvas.height = texSize;
  const ctx = canvas.getContext('2d')!;
  const water = Array.from({ length: H }, () => Array<boolean>(W).fill(false));

  if (raw) {
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const v = raw.tilesL[y * W + x];
        const t = v & 0xf;
        const p = (v >> 4) & 0x3;
        const tName = t >= 1 && t <= raw.data_terrain.length ? raw.data_terrain[t - 1] : '';
        const px = x * pxPerTile;
        const py = y * pxPerTile;
        if (/water/i.test(tName)) {
          water[y][x] = true;
          ctx.fillStyle = '#29b6f6';
        } else if (/cliff/i.test(tName)) {
          ctx.fillStyle = '#5bb83c';
        } else if (p > 0) {
          ctx.fillStyle = '#7bd446';
        } else {
          ctx.fillStyle = (x + y) % 2 === 0 ? '#f3dfa8' : '#ebd293';
        }
        ctx.fillRect(px, py, pxPerTile + 0.5, pxPerTile + 0.5);
      }
    }
  } else {
    ctx.fillStyle = '#70cc37';
    ctx.fillRect(0, 0, texSize, texSize);
  }

  paintPlaza(ctx, texSize/2, texSize*.13);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const floorMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, metalness: 0.02 });
  animateWater(floorMat, { worldSize, mask: waterMask(water) });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(worldSize, worldSize), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  group.add(floor);

  // Place REAL 3D Plaza landmarks around the sunny center!
  const landmarks: { alias: string; size: number; x: number; z: number; rot: number }[] = [
    { alias: 'plaza_castle', size: 8.5, x: 0, z: -13.5, rot: 0 },
    { alias: 'plaza_shop', size: 4.8, x: -11.5, z: -6.5, rot: 0.65 },
    { alias: 'plaza_arcade', size: 4.4, x: 11.5, z: -6.5, rot: -0.65 },
    { alias: 'plaza_campfire', size: 2.3, x: -7.5, z: 5.5, rot: 0.4 },
    { alias: 'plaza_balloon', size: 5.5, x: 9.5, z: 5.5, rot: -0.4 },
  ];
  for (const lm of landmarks) {
    const model = staticModel(lm.alias, lm.size);
    if (model) {
      model.position.set(lm.x, 0, lm.z);
      model.rotation.y = lm.rot;
      group.add(model);
    }
  }

  // Ring of real Green World Pines framing the sunny Plaza!
  placeProps(group, Array.from({ length: 16 }, (_, i) => {
    const a = (i / 16) * Math.PI * 2;
    const r = 19 + (i % 3) * 2.2;
    return {
      alias: i % 2 === 0 ? 'world_pine2' : 'tree',
      size: 4.4 + (i % 2) * 0.6,
      x: Math.cos(a) * r,
      z: Math.sin(a) * r,
      rot: a,
    };
  }));
  group.updateMatrixWorld(true);
  group.traverse((obj) => { obj.matrixAutoUpdate = false; });

  return group;
}
