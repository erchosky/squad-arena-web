import * as THREE from 'three';

/** A point of the arena on screen, in CSS pixels. */
export interface ScreenPoint {
  sx: number;
  sy: number;
  visible: boolean;
}

const INK = '#1a1126';
const FONT = '"SquadLatin", "SupercellText", system-ui, sans-serif';

function sprite(src: string): HTMLImageElement {
  const image = new Image();
  image.src = src;
  return image;
}

function ready(image: HTMLImageElement): boolean {
  return image.complete && image.naturalWidth > 0;
}

/**
 * The 2D layer over the arena: chest prices, health bars, squad names, popups and the guide arrow.
 * It only draws; what to show and where is decided by the engine.
 */
export class WorldLabels {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly point = new THREE.Vector3();
  private readonly coin = sprite('/local-converted/ui/icon_coin.png');
  private readonly gem = sprite('/local-converted/ui/icon_gem.png');
  private readonly key = sprite('/local-converted/ui/icon_key.png');
  private readonly fusionKey = sprite('/local-converted/ui/icon_fusion_key.png');
  private width = 1;
  private height = 1;
  private blank = true;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Failed to get 2D overlay context');
    this.ctx = ctx;
  }

  /** Matches the 3D canvas: `pixelWidth`×`pixelHeight` backing pixels shown at `width`×`height` CSS pixels. */
  resize(pixelWidth: number, pixelHeight: number, width: number, height: number): void {
    if (this.canvas.width !== pixelWidth || this.canvas.height !== pixelHeight) {
      this.canvas.width = pixelWidth;
      this.canvas.height = pixelHeight;
      this.blank = true;
    }
    this.width = width;
    this.height = height;
    this.ctx.setTransform(pixelWidth / width, 0, 0, pixelHeight / height, 0, 0);
  }

  get viewWidth(): number {
    return this.width;
  }

  get viewHeight(): number {
    return this.height;
  }

  /** Empties the layer, skipping the work when it already is empty. */
  clear(): void {
    if (this.blank) return;
    this.blank = true;
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  /** Starts a new picture. */
  begin(): void {
    this.blank = false;
    this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }

  project(camera: THREE.Camera, x: number, y: number, z: number): ScreenPoint {
    const vec = this.point.set(x, y, z).project(camera);
    const w = this.width;
    const h = this.height;
    const sx = (vec.x * 0.5 + 0.5) * w;
    const sy = (-vec.y * 0.5 + 0.5) * h;
    // The margin leaves room for labels that are wider than their anchor point.
    const onScreen = sx > -160 && sx < w + 160 && sy > -60 && sy < h + 60;
    return { sx, sy, visible: onScreen && vec.z >= -1 && vec.z <= 1 };
  }

  /** Price bubble over a chest, with a coin or key icon. */
  chestPrice(p: ScreenPoint, o: { text: string; icon: 'coin' | 'key' | 'fusion-key'; fusion: boolean; free: boolean; affordable: boolean }): void {
    const { ctx } = this;
    const image = o.icon === 'coin' ? this.coin : o.icon === 'key' ? this.key : this.fusionKey;
    const icon = ready(image) ? image : null;
    ctx.save();
    ctx.font = `900 15px ${FONT}`;
    const icoSize = icon ? 18 : 0;
    const gap = icon ? 4 : 0;
    const textW = ctx.measureText(o.text).width;
    const tw = Math.max(46, textW + icoSize + gap + 18);
    const th = 27;
    const rx = p.sx - tw / 2;
    const ry = p.sy - th / 2;

    ctx.fillStyle = o.fusion ? '#9a34eb' : o.free ? '#f59e0b' : o.affordable ? '#22c55e' : 'rgba(30, 41, 59, 0.88)';
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.roundRect(rx, ry, tw, th, 11);
    ctx.fill();
    ctx.stroke();

    if (o.affordable) {
      ctx.strokeStyle = o.free ? '#fef08a' : '#86efac';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(rx + 2, ry + 2, tw - 4, th - 4, 9);
      ctx.stroke();
    }

    const contentW = icoSize + gap + textW;
    let cursorX = p.sx - contentW / 2;
    if (icon) {
      ctx.drawImage(icon, cursorX, p.sy - icoSize / 2, icoSize, icoSize);
      cursorX += icoSize + gap;
    }
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3.5;
    ctx.strokeStyle = INK;
    ctx.strokeText(o.text, cursorX, p.sy + 0.5);
    ctx.fillStyle = o.free ? '#ffffff' : o.affordable ? '#fef08a' : '#cbd5e1';
    ctx.fillText(o.text, cursorX, p.sy + 0.5);
    ctx.restore();
  }

  /** Health bar of a monster; bosses get a bigger one. */
  monsterBar(p: ScreenPoint, ratio: number, big: boolean, color: string): void {
    const { ctx } = this;
    const bw = big ? 88 : 50;
    const bh = big ? 10 : 7;
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.roundRect(p.sx - bw / 2 - 2, p.sy - 2, bw + 4, bh + 4, 5);
    ctx.fill();
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.roundRect(p.sx - bw / 2, p.sy, bw * ratio, bh, 3);
    ctx.fill();
  }

  /** Small bar over one injured hero. */
  unitBar(p: ScreenPoint, ratio: number, fused: boolean, friendly: boolean): void {
    const { ctx } = this;
    const w = fused ? 36 : 24;
    ctx.fillStyle = INK;
    ctx.fillRect(p.sx - w / 2 - 1, p.sy - 1, w + 2, 6);
    ctx.fillStyle = friendly ? '#4ade80' : '#fb7185';
    ctx.fillRect(p.sx - w / 2, p.sy, w * ratio, 4);
  }

  /** Squad name, gem count and health over the squad. */
  nameplate(p: ScreenPoint, o: { name: string; gems: number; health: number; mine: boolean; leader: boolean }): void {
    const { ctx } = this;
    const gemReady = ready(this.gem);
    const gemText = String(o.gems);
    ctx.save();
    // Floating Squad Name (crisp outlined SquadLatin, no bulky box!)
    ctx.font = `900 13px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 4;
    ctx.strokeStyle = INK;
    ctx.strokeText(o.name, p.sx, p.sy - 29);
    ctx.fillStyle = o.mine ? '#fef08a' : o.leader ? '#fde047' : '#ffffff';
    ctx.fillText(o.name, p.sx, p.sy - 29);

    // Green gem pill right below the name
    ctx.font = `900 13px ${FONT}`;
    const gIco = gemReady ? 16 : 0;
    const gGap = gemReady ? 4 : 0;
    const gW = ctx.measureText(gemText).width;
    const pillW = Math.max(46, gIco + gGap + gW + 16);
    const pillH = 21;
    const pillX = p.sx - pillW / 2;
    const pillY = p.sy - 19;

    ctx.fillStyle = o.mine ? '#16a34a' : '#0f766e';
    ctx.strokeStyle = o.leader ? '#fde047' : INK;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.roundRect(pillX, pillY, pillW, pillH, 9);
    ctx.fill();
    ctx.stroke();

    let gx = p.sx - (gIco + gGap + gW) / 2;
    if (gemReady) {
      ctx.drawImage(this.gem, gx, pillY + (pillH - gIco) / 2, gIco, gIco);
      gx += gIco + gGap;
    }
    ctx.textAlign = 'left';
    ctx.lineWidth = 3;
    ctx.strokeStyle = INK;
    ctx.strokeText(gemText, gx, pillY + pillH / 2 + 0.5);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(gemText, gx, pillY + pillH / 2 + 0.5);

    // Chunky outlined squad health bar
    ctx.fillStyle = INK;
    ctx.beginPath();
    ctx.roundRect(p.sx - 38, p.sy + 4, 76, 8, 4);
    ctx.fill();
    ctx.fillStyle = o.mine ? '#4ade80' : '#ef4444';
    ctx.beginPath();
    ctx.roundRect(p.sx - 36, p.sy + 5.5, 72 * o.health, 5, 2.5);
    ctx.fill();
    ctx.restore();
  }

  /** Comic popup: pops in a little oversized, stays readable and only then fades out. */
  popup(p: ScreenPoint, f: { text: string; color: string; age: number; lifetime: number; scale: number }): void {
    const { ctx } = this;
    const t = f.age / f.lifetime;
    const alpha = Math.min(1, Math.max(0, (1 - t) / 0.45));
    const pop = 1 + 0.45 * Math.max(0, 1 - f.age / 0.12);
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `900 ${Math.round(16 * f.scale * pop)}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.lineWidth = 4.5;
    ctx.strokeStyle = INK;
    ctx.strokeText(f.text, p.sx, p.sy);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, p.sx, p.sy);
    ctx.restore();
  }

  /** Card under a dig site with what to do and how far the digging is. */
  digCard(p: ScreenPoint, text: string, progress: number): void {
    const { ctx } = this;
    ctx.save();
    ctx.translate(Math.max(80, Math.min(this.width - 80, p.sx)), Math.min(this.height - 28, p.sy + 58));
    ctx.fillStyle = '#21142eed';
    ctx.beginPath();
    ctx.roundRect(-74, -15, 148, 34, 10);
    ctx.fill();
    ctx.font = '900 13px "SquadLatin", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff6b8';
    ctx.fillText(text, 0, 4);
    ctx.fillStyle = '#52ffb6';
    ctx.fillRect(-65, 10, 130 * progress, 4);
    ctx.restore();
  }

  /** Arrow around the squad pointing at a goal, with its distance and, unless escaping the vines, its name. */
  guideArrow(origin: ScreenPoint, angle: number, o: { distance: number; title?: string; color: string; escaping: boolean }): void {
    const { ctx } = this;
    const offset = Math.min(this.height * .27, 128);
    ctx.save();
    ctx.translate(origin.sx + Math.cos(angle) * offset, origin.sy + Math.sin(angle) * offset);
    ctx.strokeStyle = '#281532';
    ctx.lineWidth = 5;
    ctx.lineJoin = 'round';
    ctx.fillStyle = o.color;
    ctx.save();
    ctx.rotate(angle);
    if (!o.escaping) ctx.translate(17, 0);
    ctx.beginPath();
    ctx.moveTo(32, 0);
    ctx.lineTo(15, 15);
    ctx.lineTo(20, 0);
    ctx.lineTo(15, -15);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
    ctx.restore();
    ctx.font = '900 15px "SquadLatin", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const label = o.distance + ' m';
    ctx.strokeText(label, 0, 0);
    ctx.fillText(label, 0, 0);
    if (!o.escaping && o.title) {
      ctx.strokeText(o.title, 0, -17);
      ctx.fillText(o.title, 0, -17);
    }
    ctx.restore();
  }
}
