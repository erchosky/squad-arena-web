import { createSeededRandom } from '../utils/random';
import type { WorldThemeMeta } from './SceneMapLoader';

type Pen = CanvasRenderingContext2D;

function oval(ctx: Pen, x: number, y: number, a: number, b: number, color: string, angle = 0): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(x, y, a, b, angle, 0, Math.PI * 2);
  ctx.fill();
}

// Work in 32-pixel tile coordinates. All decoration is baked once, never during a frame.
export function paintSurface(
  ctx: Pen, theme: WorldThemeMeta, size: number, water: boolean[][], paths: boolean[][],
): void {
  const rand = createSeededRandom(21631);
  const meadow = theme.id === 'grasslands' || theme.id === 'spooky';
  const rock = theme.id === 'lava' || theme.id === 'citadel';
  ctx.save();
  ctx.scale(size / 32, size / 32);
  for (let y = 0; y < water.length; y++) {
    for (let x = 0; x < water[y].length; x++) {
      if (paths[y][x]) continue;
      ctx.save();
      ctx.translate(x * 32, y * 32);
      const cx = 6 + rand() * 20, cy = 6 + rand() * 20;
      if (water[y][x]) {
        const shallow = theme.id === 'lava' ? '#fff29f' : '#b0ffef';
        const deep = theme.id === 'lava' ? '#921337' : '#024fc0';
        const depth = 0.1 + 0.07 * Math.sin(x * 0.62 + y * 0.41);
        ctx.globalAlpha = depth;
        ctx.fillStyle = deep;
        ctx.fillRect(0, 0, 32, 32);
        for (const [i, land] of [water[y-1]?.[x], water[y]?.[x+1], water[y+1]?.[x], water[y]?.[x-1]].entries()) {
          if (land !== false) continue;
          ctx.save();
          ctx.translate(16, 16);
          ctx.rotate(i * Math.PI / 2);
          const edge = ctx.createLinearGradient(0,-16,0,9);
          edge.addColorStop(0, shallow);
          edge.addColorStop(1, shallow + '00');
          ctx.globalAlpha = 0.55;
          ctx.fillStyle = edge;
          ctx.fillRect(-16, -16, 32, 25);
          ctx.fillStyle = '#fffde8';
          ctx.fillRect(-16,-16,32,1.8);
          oval(ctx, rand()*18-9, -11, 3+rand()*4, .75, '#fffde8');
          ctx.restore();
        }
        ctx.globalAlpha = .26;
        oval(ctx, cx, cy, 2 + rand()*4, .7, shallow);
        oval(ctx, cx-3, cy+2.6, 2, .55, shallow);
      } else {
        const tint = Math.sin(.71*x+.31*y) + Math.cos(.55*y-.28*x);
        ctx.globalAlpha = 0.11 + 0.12 * Math.abs(tint);
        oval(ctx, cx, cy, 6 + rand()*10, 4 + rand()*6, theme.grassColors[tint > 0 ? 2 : 1], -.35);
        ctx.globalAlpha = 1;
        if (meadow && rand() < .44) {
          oval(ctx, cx, cy+1, 4.8, 1.4, '#114b342e');
          for (let i = -1; i <= 1; i++) {
            const h = 2.2 + rand()*1.7;
            oval(ctx, cx+2.2*i, cy-h*.56, 1.1, h, '#12583540', i*.55);
            oval(ctx, cx+2.2*i, cy-h*.56-.9, .8, h*.82, '#edff8d8c', i*.55);
          }
        } else if (rock && rand() < .32) {
          ctx.fillStyle = '#2c1a4233';
          ctx.beginPath();
          ctx.moveTo(cx-6,cy);
          ctx.lineTo(cx+2,cy-3);
          ctx.lineTo(cx+7,cy+1);
          ctx.lineTo(cx+3,cy+3);
          ctx.lineTo(cx-4,cy+2);
          ctx.fill();
          oval(ctx, cx-2,cy-1.6,3,.6,'#ffe9a54d',-.35);
        } else {
          oval(ctx, cx, cy, meadow ? 1.5 : 3.5, 1.3, '#3324591a', -.2);
          oval(ctx, cx+3, cy-2, 1.6, .9, '#fffde747', -.2);
        }
      }
      ctx.restore();
    }
  }
  ctx.restore();
}

export function paintPath(ctx: Pen, x: number, y: number, size: number, paths: boolean[][]): void {
  const rand = createSeededRandom(721*x + 6917*y);
  ctx.save();
  ctx.translate(x*size, y*size);
  ctx.scale(size / 32, size / 32);
  for (const [i, joined] of [paths[y-1]?.[x],paths[y]?.[x+1],paths[y+1]?.[x],paths[y]?.[x-1]].entries()) {
    if (joined) continue;
    ctx.save();
    ctx.translate(16,16);
    ctx.rotate(i * Math.PI / 2);
    ctx.fillStyle = i === 0 || i === 3 ? '#ffffff38' : '#79442621';
    ctx.fillRect(-15,-15,30,1.5);
    for (let j = 0; j < 3; j++) {
      const px = -11 + j*9 + rand()*4, py = -13 + rand()*3;
      oval(ctx, px, py+.7, 1.1+rand()*1.6, 1, '#85482045');
      oval(ctx, px, py, 1.25, .75, '#fff3b65e');
    }
    ctx.restore();
  }
  const cx = 9+rand()*14, cy = 8+rand()*16;
  oval(ctx,cx,cy,4.2,2.4,'#67352220',-.22);
  oval(ctx,cx,cy-1,4,2.1,'#ffefbf52',-.22);
  oval(ctx,cx+5,cy+2,1.6,1.1,'#91553133');
  ctx.restore();
}

// Concentric blocks, bevels and a faceted compass in the central square.
export function paintPlaza(ctx: Pen, center: number, radius: number): void {
  const rand = createSeededRandom(794);
  ctx.save();
  ctx.translate(center, center);
  ctx.scale(radius/500, radius/500);
  const tau = Math.PI*2;
  const disk = (r: number, color: string) => oval(ctx, 0, 0, r, r, color);
  disk(505, '#ad683f');
  disk(499, '#ffcb52');
  disk(490, '#cd915d');
  for (let row = 10; row > 0; row--) {
    const n = row*6, step = tau/n, r = row*48;
    ctx.rotate(step/2);
    for (let i = 0; i < n; i++) {
      ctx.rotate(step);
      const start = 1.2/r, end = step-start;
      ctx.beginPath();
      ctx.arc(0,0,r,start,end);
      ctx.arc(0,0,Math.max(1,r-45),end,start,true);
      ctx.closePath();
      ctx.fillStyle = row === 10 ? '#e5ad6c' : ['#f5d399','#f7d9a1','#f5d6a0','#f4ce90'][Math.floor(rand()*4)];
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ffefbeaa';
      ctx.stroke();
    }
  }
  disk(179, '#ad693d');
  disk(174, '#ffbc3e');
  disk(166, '#fff1aa');
  disk(161, '#d29355');
  disk(154, '#ecb66f');
  disk(143, '#f7d99d');
  for (let i=0;i<8;i++) {
    ctx.rotate(tau/8);
    const length = i%2 ? 132 : 98;
    for (const side of [-1,1]) {
      ctx.fillStyle = side === 1 ? '#f3b657' : '#ffe89c';
      ctx.beginPath();
      ctx.moveTo(0,-length);
      ctx.lineTo(26*side,-53);
      ctx.lineTo(0,-35);
      ctx.fill();
    }
  }
  disk(59,'#cb8239');
  disk(53,'#ffde72');
  disk(44,'#4caaba');
  disk(38,'#77dedb');
  ctx.restore();
}

/** Inlaid paving around the mine, baked into the ground even on low graphics. */
export function paintMine(ctx: Pen, x: number, y: number, tile: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(tile / 32, tile / 32);
  const disk = (r: number, color: string) => oval(ctx, 0, 0, r, r, color);
  oval(ctx, 0, 4, 132, 132, '#12253d4d');
  disk(129, '#925534');
  disk(126, '#ffb52e');
  disk(122, '#ffeb80');
  disk(118, '#8292a8');
  const step = Math.PI / 12;
  for (let i = 0; i < 24; i++) {
    ctx.rotate(step);
    ctx.beginPath();
    ctx.arc(0, 0, 116, -.12, .12);
    ctx.arc(0, 0, 83, .12, -.12, true);
    ctx.closePath();
    ctx.fillStyle = ['#fff0c8', '#e3e3da', '#f4e9d8'][i % 3];
    ctx.fill();
    ctx.strokeStyle = '#fff9e6';
    ctx.lineWidth = 1.6;
    ctx.stroke();
    if (i % 3) continue;
    // Two-tone emerald waypoints.
    ctx.beginPath();
    ctx.moveTo(112, 0);
    ctx.lineTo(99, 8);
    ctx.lineTo(86, 0);
    ctx.lineTo(99, -8);
    ctx.closePath();
    ctx.fillStyle = '#168c87';
    ctx.fill();
    ctx.strokeStyle = '#c28435';
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(109, 0);
    ctx.lineTo(89, 0);
    ctx.lineTo(99, -6);
    ctx.fillStyle = '#72ffcc';
    ctx.fill();
  }
  disk(81, '#24b596');
  disk(76, '#ffe58e');
  disk(72, '#9ccbb9');
  disk(65, '#709b95');
  disk(58, '#558780');
  ctx.restore();
}
