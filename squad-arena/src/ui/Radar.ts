import { FOODS, foodIcon, isFood, type Food } from '../game/Feast';
import { trapInfo } from '../world/ArenaTraps';
import type { ChestEntity, MonsterEntity, LootEntity } from '../game/MatchTypes';
import type { Squad } from '../game/SquadSystem';
import type { ParsedWorldMap } from '../world/SceneMapLoader';

const terrain = new WeakMap<ParsedWorldMap, HTMLCanvasElement>();
const tau = Math.PI * 2;
const ink = '#141329';
function icon(name: string) {
  const img = new Image();
  img.src = '/local-converted/ui/icon_' + name + '.png';
  return img;
}
const gardenIcons = { hive: icon('hive'), carrot: icon('carrot'), station: icon('station') };
const partyIcon = new Image();
const ringIcon = icon('power_ring');
const bossIcon = icon('boss'), mineIcon = icon('gemmine');
const foodIcons = new Map(FOODS.map(food => {
  const img = new Image();
  img.src = foodIcon(food);
  return [food, img] as const;
}));
const keys = { key: icon('key'), fusionKey: icon('fusion_key') };
const boxes = { common: icon('chest_common'), rare: icon('chest_rare'), epic: icon('chest_epic') };
type Point = { x: number; z: number };

function terrainLayer(map: ParsedWorldMap): HTMLCanvasElement {
  const cached = terrain.get(map);
  if (cached) return cached;
  const layer = document.createElement('canvas');
  const cell = 4;
  layer.width = map.width * cell;
  layer.height = map.height * cell;
  const ctx = layer.getContext('2d')!;
  // One sample per tile, including one-tile paths and the actual passable bridge decks.
  for (let y = 0; y < map.height; y++) {
    for (let x = 0; x < map.width; x++) {
      const open = map.walkable[y][x];
      const theme = map.theme;
      ctx.fillStyle = map.waterGrid[y][x] ? open ? '#ffdb92' : theme.waterColor
        : !open ? theme.darkCliffColor : map.trapGrid[y][x] && map.traps ? trapInfo[map.traps.kind].color
        : map.pathGrid[y][x] ? theme.dirtColor
        : map.tallGrass[y][x] ? theme.grassColors[1] : theme.grassColors[0];
      ctx.fillRect(x * cell, y * cell, cell, cell);
    }
  }
  ctx.fillStyle = 'rgba(11,22,47,0.38)';
  ctx.fillRect(0, 0, layer.width, layer.height);
  terrain.set(map, layer);
  return layer;
}

export function drawRadar(ctx: CanvasRenderingContext2D, map: ParsedWorldMap, radius: number,
  chests: ChestEntity[], squads: Squad[], bosses: MonsterEntity[], loot: LootEntity[],
  route: Point[] | undefined, treasure: Point | null | undefined, waypoint: Point | null, large: boolean,
  gardens: import('../game/Garden').GardenSite[], quarry?: Point, rings?: Point[], giants: MonsterEntity[] = []): void {
  // All layers use the same north-up projection, independent of CSS and device pixel ratio.
  const half = 64;
  const scale = 2 * half / map.worldSize;
  const mineX = map.minePos.x * scale;
  const mineY = map.minePos.z * scale;
  ctx.save();
  ctx.setTransform(ctx.canvas.width / 128, 0, 0, ctx.canvas.height / 128, 0, 0);
  ctx.translate(half, half);
  ctx.drawImage(terrainLayer(map), -half, -half, 128, 128);
  ctx.beginPath();
  ctx.rect(-half, -half, 128, 128);
  ctx.moveTo(mineX + radius * scale, mineY);
  ctx.arc(mineX, mineY, radius * scale, 0, tau);
  ctx.fillStyle = 'rgba(83, 15, 137, 0.53)';
  ctx.fill('evenodd');
  ctx.beginPath();
  ctx.arc(mineX, mineY, radius * scale, 0, tau);
  ctx.strokeStyle = '#edaaff';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.strokeStyle = ink;
  ctx.lineJoin = 'round';
  ctx.lineWidth = 1.3;
  for (const c of chests) {
    if (!c.ready) continue;
    if (large && boxes[c.rarity].naturalWidth) {
      ctx.drawImage(boxes[c.rarity], c.x * scale - 3.25, c.z * scale - 3.25, 6.5, 6.5);
      continue;
    }
    const x = c.x * scale - 2;
    const y = c.z * scale - 1.8;
    ctx.fillStyle = c.rarity === 'epic' ? '#fa62ff' : c.rarity === 'rare' ? '#ffad46' : '#6de9ff';
    ctx.fillRect(x, y, 4, 3.6);
    ctx.strokeRect(x, y, 4, 3.6);
  }
  if (mineIcon.naturalWidth) ctx.drawImage(mineIcon, mineX - 5, mineY - 5, 10, 10);
  else {
    ctx.save();
    ctx.translate(mineX, mineY);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = '#35ffba';
    ctx.fillRect(-3.7, -3.7, 7.4, 7.4);
    ctx.strokeRect(-3.7, -3.7, 7.4, 7.4);
    ctx.restore();
  }

  const local = squads.find(s => s.isPlayer);
  for (const site of gardens) {
    if (!local || !site.usable(local) || Math.hypot(site.x-map.minePos.x,site.z-map.minePos.z)>radius) continue;
    const art = gardenIcons[site.kind];
    if (art.naturalWidth) ctx.drawImage(art,site.x*scale-4,site.z*scale-4,8,8);
  }
  const nearest = new Map<Food, LootEntity>();
  for (const item of loot) {
    if (local && isFood(item.kind) && !item.collected && !local.menu.has(item.kind)
      && Math.hypot(item.x - map.minePos.x, item.z - map.minePos.z) < radius) {
      const prev = nearest.get(item.kind);
      if (!prev || Math.hypot(local.x - item.x, local.z - item.z) < Math.hypot(local.x - prev.x, local.z - prev.z)) {
        nearest.set(item.kind, item);
      }
    }
    if (item.collected || (item.kind !== 'key' && item.kind !== 'fusionKey')) continue;
    const sprite = keys[item.kind];
    if (sprite.naturalWidth) ctx.drawImage(sprite, item.x * scale - 4, item.z * scale - 4, 8, 8);
  }

  for (const [kind, item] of nearest) {
    const img = foodIcons.get(kind)!;
    if (!img.naturalWidth) continue;
    const x = item.x * scale, y = item.z * scale;
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, tau);
    ctx.fillStyle = '#532779';
    ctx.fill();
    ctx.strokeStyle = '#ffdf46';
    ctx.stroke();
    ctx.drawImage(img, x - 5, y - 5, 10, 10);
  }
  ctx.strokeStyle = ink;

  for (const boss of bosses) {
    if (!boss.alive) continue;
    const x = boss.x * scale, y = boss.z * scale;
    ctx.beginPath();
    ctx.arc(x, y, 6, 0, tau);
    ctx.fillStyle = boss.special?.remaining ? '#ff3749' : '#f5b534';
    ctx.fill();
    ctx.stroke();
    if (bossIcon.naturalWidth) ctx.drawImage(bossIcon, x - 5, y - 5, 10, 10);
  }
  if (giants.length && !partyIcon.src) partyIcon.src = '/local-converted/ui/mod_pinata_party.png';
  for (const m of giants) {
    if (!m.alive) continue;
    const x = m.x * scale, y = m.z * scale;
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, tau);
    ctx.fillStyle = '#ff4ab5';
    ctx.fill();
    ctx.stroke();
    if (partyIcon.naturalWidth) ctx.drawImage(partyIcon, x - 5, y - 5, 10, 10);
  }
  if (quarry) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(quarry.x * scale, quarry.z * scale, 6, 0, Math.PI * 2);
    ctx.strokeStyle = '#211335';
    ctx.lineWidth = 3.5;
    ctx.stroke();
    ctx.strokeStyle = '#fff155';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }


  const project = (point: Point, margin: number) => large ? scale : Math.min(scale, (64 - margin) / Math.hypot(point.x, point.z));
  if (route?.length && local) {
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(local.x * scale, local.z * scale);
    for (const p of route) ctx.lineTo(p.x * scale, p.z * scale);
    ctx.strokeStyle = '#21142ecc';
    ctx.lineWidth = large ? 2 : 4;
    ctx.stroke();
    ctx.setLineDash(large ? [2, .8] : [3, 1]);
    ctx.lineWidth = large ? 1.1 : 2.5;
    ctx.strokeStyle = local.inVines ? '#9affc4' : waypoint ? '#76ecff' : '#ffe340';
    ctx.stroke();
    ctx.restore();
  }

  if (rings) {
    for (const item of rings) {
      const x = item.x * scale, y = item.z * scale;
      ctx.beginPath();
      ctx.arc(x,y,6,0,tau);
      ctx.fillStyle = '#572f96';
      ctx.fill();
      ctx.stroke();
      if (ringIcon.naturalWidth) ctx.drawImage(ringIcon,x-6,y-6,12,12);
    }
  }

  // Draw the player last and keep the marker visible even in the corners of a square map.
  let player: Squad | undefined;
  for (const sq of squads) {
    if (!sq.alive) continue;
    if (sq.isPlayer) { player = sq; continue; }
    const k = project(sq, 5);
    if (sq.rings) {
      ctx.beginPath();
      ctx.arc(sq.x*k,sq.z*k,5,0,tau);
      ctx.fillStyle = '#ffe131';
      ctx.fill();
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(sq.x * k, sq.z * k, large ? 1.7 : 3.4, 0, tau);
    ctx.fillStyle = '#ff465b';
    ctx.fill();
    ctx.lineWidth = large ? .85 : 1.8;
    ctx.stroke();
  }
  function mark(point: Point, pin: boolean) {
    const k = project(point, 8);
    ctx.save();
    ctx.translate(point.x * k, point.z * k);
    if (large) ctx.scale(.68, .68);
    ctx.beginPath();
    ctx.arc(0, 0, 7, 0, tau);
    ctx.fillStyle = pin ? '#76ecff' : '#ffe340';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.beginPath();
    if (pin) ctx.arc(0, 0, 3, 0, tau);
    else {
      ctx.moveTo(-3, -3); ctx.lineTo(3, 3);
      ctx.moveTo(3, -3); ctx.lineTo(-3, 3);
    }
    ctx.lineWidth = 2.5;
    ctx.lineCap = 'round';
    ctx.strokeStyle = pin ? '#183576' : '#c12248';
    ctx.stroke();
    ctx.restore();
  }
  if (treasure) mark(treasure, false);
  if (waypoint) mark(waypoint, true);
  if (player) {
    const k = project(player, 9);
    ctx.translate(player.x * k, player.z * k);
    if (large) ctx.scale(.59, .59);
    ctx.rotate(Math.atan2(player.facingZ, player.facingX));
    ctx.beginPath();
    ctx.moveTo(8, 0);
    ctx.lineTo(-5, 6);
    ctx.lineTo(-3, 0);
    ctx.lineTo(-5, -6);
    ctx.closePath();
    ctx.strokeStyle = ink;
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#ffe320';
    ctx.fill();
  }
  ctx.restore();
}
