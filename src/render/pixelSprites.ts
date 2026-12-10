import type { TileType, UnitKind } from '../engine/types.ts';

export interface BakedSprite {
  canvas: HTMLCanvasElement;
  w: number;
  h: number;
  anchorX: number;
  anchorY: number;
}

const spriteCache = new Map<string, BakedSprite>();
const tileTopCache = new Map<string, HTMLCanvasElement>();

// Blasphemous-inspired Grimdark Pixel Palette
const P = {
  ink: '#070508',
  void0: '#040306',
  cloth0: '#0d0b10',
  cloth1: '#18141c',
  cloth2: '#27202c',
  cloth3: '#3a2f40',

  iron0: '#1c1b20',
  iron1: '#32313a',
  iron2: '#4d4c58',
  iron3: '#737282',
  iron4: '#9e9dae',

  rust0: '#3d1e16',
  rust1: '#633324',
  rust2: '#8a4a33',

  bone0: '#786e5c',
  bone1: '#a89c84',
  bone2: '#cfc3aa',
  bone3: '#ebe2cf',

  blood0: '#3b0709',
  blood1: '#6b0f14',
  blood2: '#991b1b',
  blood3: '#dc2626',
  blood4: '#f87171',

  gold0: '#4a3210',
  gold1: '#7c5c27',
  gold2: '#a67c37',
  gold3: '#c89b4b',
  gold4: '#ebd083',

  bile0: '#1a2815',
  bile1: '#314a22',
  bile2: '#4d732c',
  bile3: '#7aa13e',

  flesh0: '#452727',
  flesh1: '#6b3b39',
  flesh2: '#8f524d',

  fire0: '#991b1b',
  fire1: '#ea580c',
  fire2: '#f59e0b',
  fire3: '#fde047',

  violet0: '#2e1042',
  violet1: '#581c87',
  violet2: '#7e22ce',
};

function parseHex(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16),
      parseInt(clean[1] + clean[1], 16),
      parseInt(clean[2] + clean[2], 16),
    ];
  }
  const num = parseInt(clean.slice(0, 6), 16);
  if (Number.isNaN(num)) return [30, 26, 32];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function shade(hex: string, f: number): string {
  const [r, g, b] = parseHex(hex);
  const c = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return `rgb(${c(r * f)},${c(g * f)},${c(b * f)})`;
}

class PixelBuffer {
  readonly w: number;
  readonly h: number;
  private data: Array<string | null>;

  constructor(w: number, h: number) {
    this.w = w;
    this.h = h;
    this.data = new Array<string | null>(w * h).fill(null);
  }

  px(x: number, y: number, color: string | null): void {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= this.w || iy < 0 || iy >= this.h) return;
    this.data[iy * this.w + ix] = color;
  }

  get(x: number, y: number): string | null {
    if (x < 0 || x >= this.w || y < 0 || y >= this.h) return null;
    return this.data[y * this.w + x];
  }

  rect(x: number, y: number, w: number, h: number, color: string): void {
    const x0 = Math.round(x);
    const y0 = Math.round(y);
    const x1 = Math.round(x + w);
    const y1 = Math.round(y + h);
    for (let yy = y0; yy < y1; yy++) {
      for (let xx = x0; xx < x1; xx++) {
        this.px(xx, yy, color);
      }
    }
  }

  ditherRect(
    x: number,
    y: number,
    w: number,
    h: number,
    c1: string,
    c2: string,
  ): void {
    const x0 = Math.round(x);
    const y0 = Math.round(y);
    const x1 = Math.round(x + w);
    const y1 = Math.round(y + h);
    for (let yy = y0; yy < y1; yy++) {
      for (let xx = x0; xx < x1; xx++) {
        this.px(xx, yy, (xx + yy) % 2 === 0 ? c1 : c2);
      }
    }
  }

  trap(
    topX: number,
    topY: number,
    topW: number,
    botX: number,
    botY: number,
    botW: number,
    c1: string,
    c2?: string,
  ): void {
    const y0 = Math.round(topY);
    const y1 = Math.round(botY);
    const span = Math.max(1, y1 - y0);
    for (let yy = y0; yy <= y1; yy++) {
      const t = (yy - y0) / span;
      const cx = topX + (botX - topX) * t;
      const hw = (topW + (botW - topW) * t) * 0.5;
      const lx = Math.round(cx - hw);
      const rx = Math.round(cx + hw);
      for (let xx = lx; xx <= rx; xx++) {
        const col =
          c2 && (xx + yy) % 2 === 0
            ? c2
            : c1;
        this.px(xx, yy, col);
      }
    }
  }

  line(x0: number, y0: number, x1: number, y1: number, color: string): void {
    let ix0 = Math.round(x0);
    let iy0 = Math.round(y0);
    const ix1 = Math.round(x1);
    const iy1 = Math.round(y1);
    const dx = Math.abs(ix1 - ix0);
    const dy = -Math.abs(iy1 - iy0);
    const sx = ix0 < ix1 ? 1 : -1;
    const sy = iy0 < iy1 ? 1 : -1;
    let err = dx + dy;
    while (true) {
      this.px(ix0, iy0, color);
      if (ix0 === ix1 && iy0 === iy1) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        ix0 += sx;
      }
      if (e2 <= dx) {
        err += dx;
        iy0 += sy;
      }
    }
  }

  disc(cx: number, cy: number, r: number, color: string): void {
    const r2 = r * r;
    for (let dy = -Math.ceil(r); dy <= Math.ceil(r); dy++) {
      for (let dx = -Math.ceil(r); dx <= Math.ceil(r); dx++) {
        if (dx * dx + dy * dy <= r2) {
          this.px(cx + dx, cy + dy, color);
        }
      }
    }
  }

  applyOutline(outlineColor: string = P.ink): void {
    const toOutline: Array<[number, number]> = [];
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        if (this.get(x, y) !== null) continue;
        if (
          this.get(x - 1, y) !== null ||
          this.get(x + 1, y) !== null ||
          this.get(x, y - 1) !== null ||
          this.get(x, y + 1) !== null
        ) {
          toOutline.push([x, y]);
        }
      }
    }
    for (const [x, y] of toOutline) {
      this.px(x, y, outlineColor);
    }
  }

  toCanvas(): HTMLCanvasElement | null {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = this.w;
    canvas.height = this.h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const c = this.data[y * this.w + x];
        if (!c) continue;
        ctx.fillStyle = c;
        ctx.fillRect(x, y, 1, 1);
      }
    }
    return canvas;
  }
}

// ============================================================================
// 1. Pre-Baked Pixel-Art Isometric Tile Top Textures (48 x 24 logical px)
// ============================================================================

export function getBakedTileTop(
  type: TileType,
  checker: boolean,
  floorTop: string,
  hazard: string,
  accent: string,
): HTMLCanvasElement | null {
  const key = `${type}|${checker ? 1 : 0}|${floorTop}|${hazard}|${accent}`;
  const existing = tileTopCache.get(key);
  if (existing) return existing;

  const W = 48;
  const H = 24;
  const buf = new PixelBuffer(W, H);

  const baseTone = shade(floorTop, checker ? 1.05 : 0.92);
  const darkTone = shade(floorTop, checker ? 0.85 : 0.74);
  const lightTone = shade(floorTop, checker ? 1.24 : 1.12);
  const mortarTone = shade(floorTop, 0.5);

  const cx = 23.5;
  const cy = 11.5;

  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const nx = Math.abs(x - cx) / 24;
      const ny = Math.abs(y - cy) / 12;
      if (nx + ny > 1.0) continue;

      if (type === 'chasm') {
        // Sunken abyssal pit with dark stone rim
        if (nx + ny > 0.86) {
          buf.px(x, y, darkTone);
        } else if (nx + ny > 0.72) {
          buf.px(x, y, P.cloth0);
        } else {
          const d = (x * 3 + y * 5) % 11 === 0 ? P.cloth1 : P.void0;
          buf.px(x, y, d);
        }
        continue;
      }

      // Base stone pixel dithering
      const hash = ((x * 73856093) ^ (y * 19349663)) & 31;
      let col = baseTone;
      if (hash < 6) col = darkTone;
      else if (hash === 17 || hash === 29) col = lightTone;

      // Crisp flagstone masonry seams along isometric axes
      const u = (x - cx) / 2 + (y - cy);
      const v = (y - cy) - (x - cx) / 2;
      if (Math.abs(Math.round(u) % 8) === 0 && hash < 20) {
        col = mortarTone;
      }
      if (Math.abs(Math.round(v) % 8) === 0 && hash < 18) {
        col = mortarTone;
      }

      // Top-left carved bevel highlight & bottom-right shadow
      if (nx + ny > 0.9) {
        col = y < cy ? lightTone : mortarTone;
      }

      buf.px(x, y, col);
    }
  }

  // Terrain-specific pixel overlays
  if (type === 'cracked') {
    buf.line(12, 10, 22, 13, P.ink);
    buf.line(22, 13, 34, 8, P.ink);
    buf.line(22, 13, 25, 19, P.ink);
    buf.line(18, 7, 23, 12, P.ink);
    // Faint ember/blood fissure peeking beneath cracks
    buf.px(21, 13, hazard);
    buf.px(22, 12, P.blood3);
    buf.px(24, 15, hazard);
  } else if (type === 'blight') {
    // Bubbling blood-bile mire in recessed depression
    for (let y = 5; y <= 18; y++) {
      for (let x = 11; x <= 36; x++) {
        const dx = (x - 23.5) / 12;
        const dy = (y - 11.5) / 6;
        const r2 = dx * dx + dy * dy;
        if (r2 <= 1.0) {
          if (r2 > 0.78) {
            buf.px(x, y, P.blood0);
          } else if (r2 > 0.45) {
            buf.px(x, y, (x + y) % 2 === 0 ? P.bile1 : P.blood1);
          } else {
            buf.px(x, y, (x + y) % 3 === 0 ? P.bile3 : P.bile2);
          }
        }
      }
    }
    buf.px(20, 10, P.bone2);
    buf.px(27, 13, P.blood3);
  } else if (type === 'grave') {
    // Dark upturned crypt soil
    for (let y = 8; y <= 17; y++) {
      for (let x = 15; x <= 33; x++) {
        const dx = (x - 24) / 9;
        const dy = (y - 12.5) / 4.5;
        if (dx * dx + dy * dy <= 1) {
          buf.px(x, y, (x + y) % 2 === 0 ? P.rust0 : P.cloth0);
        }
      }
    }
  } else if (type === 'brazier') {
    // Soot ring beneath brazier
    for (let y = 7; y <= 16; y++) {
      for (let x = 15; x <= 33; x++) {
        const dx = (x - 24) / 8;
        const dy = (y - 11.5) / 4;
        if (dx * dx + dy * dy <= 1) {
          buf.px(x, y, P.cloth0);
        }
      }
    }
  }

  const canvas = buf.toCanvas();
  if (canvas) {
    tileTopCache.set(key, canvas);
  }
  return canvas;
}

// ============================================================================
// 2. Baked Pixel-Art Units & Props
// ============================================================================

export function getBakedUnitSprite(
  kind: UnitKind,
  defId: string,
  bossPhase: 1 | 2 = 1,
  frame: 0 | 1 = 0,
): BakedSprite | null {
  const key = `unit|${kind}|${defId}|${bossPhase}|${frame}`;
  const cached = spriteCache.get(key);
  if (cached) return cached;

  let baked: BakedSprite | null = null;
  if (kind === 'necromancer') {
    baked = bakeNecromancer(defId, frame);
  } else if (kind === 'bone_wall' || defId === 'bone_wall') {
    baked = bakeBoneWall();
  } else if (kind === 'minion') {
    baked = bakeMinion(defId, frame);
  } else if (kind === 'boss') {
    baked = bakeBoss(defId, bossPhase, frame);
  } else {
    baked = bakeEnemy(defId, frame);
  }

  if (baked) {
    spriteCache.set(key, baked);
  }
  return baked;
}

export function getBakedPropSprite(
  kind: 'soul_anchor' | 'corpse' | 'grave' | 'brazier' | 'pillar',
  variant: boolean,
  frame: 0 | 1,
): BakedSprite | null {
  const key = `prop|${kind}|${variant ? 1 : 0}|${frame}`;
  const cached = spriteCache.get(key);
  if (cached) return cached;

  let baked: BakedSprite | null = null;
  switch (kind) {
    case 'soul_anchor':
      baked = bakeSoulAnchor(variant, frame);
      break;
    case 'corpse':
      baked = bakeCorpse(variant);
      break;
    case 'grave':
      baked = bakeGrave();
      break;
    case 'brazier':
      baked = bakeBrazier(frame);
      break;
    case 'pillar':
      baked = bakePillar();
      break;
  }

  if (baked) {
    spriteCache.set(key, baked);
  }
  return baked;
}

// --- 3 Dark Terrifying Necromancers (32 x 42) -------------------------------

function bakeNecromancer(defId: string, frame: 0 | 1): BakedSprite | null {
  if (
    defId === 'iron_cherub' ||
    defId === 'censer_seraph' ||
    defId === 'radiant_valkyrie' ||
    defId === 'astral_cantor'
  ) {
    return bakeAirEnemy(defId, frame);
  }

  const W = 32;
  const H = 42;
  const b = new PixelBuffer(W, H);
  const cx = 15;
  const bob = frame === 1 ? 1 : 0;

  // Flowing tattered dark reaper robe
  b.trap(cx, 16 + bob, 9, cx, 36, 17, P.cloth1, P.cloth2);
  // Dried blood trim along hem & inner stole
  b.trap(cx, 18 + bob, 4, cx, 35, 6, P.blood0, P.blood1);
  b.rect(cx - 8, 35, 3, 2, P.cloth0);
  b.rect(cx - 2, 36, 4, 2, P.blood0);
  b.rect(cx + 5, 35, 3, 2, P.cloth0);

  // Pale bone shoulder pauldrons & ribcage plate
  b.rect(cx - 6, 17 + bob, 4, 3, P.bone1);
  b.px(cx - 5, 17 + bob, P.bone3);
  b.rect(cx + 3, 17 + bob, 4, 3, P.bone1);
  b.px(cx + 4, 17 + bob, P.bone3);
  b.line(cx - 2, 20 + bob, cx + 2, 20 + bob, P.bone2);
  b.line(cx - 2, 22 + bob, cx + 2, 22 + bob, P.bone1);
  b.line(cx - 1, 24 + bob, cx + 1, 24 + bob, P.bone1);

  // Head: pitch-black hollow void inside hood + crimson pinprick eyes
  b.rect(cx - 3, 10 + bob, 6, 6, P.cloth0);
  b.rect(cx - 2, 12 + bob, 5, 4, P.void0);
  b.px(cx, 13 + bob, P.blood3);
  b.px(cx + 2, 13 + bob, P.blood4);

  if (defId === 'bone_sovereign') {
    // Tall pointed hood + jagged bone crown
    b.trap(cx, 4 + bob, 2, cx, 11 + bob, 8, P.cloth1, P.cloth2);
    b.px(cx - 3, 8 + bob, P.bone3);
    b.px(cx - 3, 9 + bob, P.bone2);
    b.px(cx, 6 + bob, P.bone3);
    b.px(cx, 7 + bob, P.bone2);
    b.px(cx + 3, 8 + bob, P.bone3);
    b.px(cx + 3, 9 + bob, P.bone2);

    // Tall skull-reliquary halberd staff
    b.line(23, 6, 23, 37, P.iron2);
    b.rect(21, 5, 5, 4, P.bone2);
    b.px(22, 5, P.bone3);
    b.px(24, 7, P.blood3);
    b.line(25, 4, 27, 9, P.iron3);
    // Dripping crimson ember
    b.px(22, 10 + frame, P.blood3);
  } else if (defId === 'corpse_alchemist') {
    // Tall plague hood + cracked iron plague-beak mask
    b.trap(cx, 3 + bob, 2, cx, 11 + bob, 8, P.cloth2, P.cloth1);
    b.rect(cx - 1, 12 + bob, 4, 3, P.bone2);
    b.line(cx + 2, 13 + bob, cx + 5, 14 + bob, P.bone1);
    b.px(cx + 1, 12 + bob, P.blood3);
    // Dripping belt blood vials
    b.rect(cx - 5, 25 + bob, 2, 3, P.blood3);
    b.rect(cx + 3, 25 + bob, 2, 3, P.bile3);

    // Crooked iron-and-bone censer staff
    b.line(23, 10, 23, 37, P.rust2);
    b.line(23, 10, 26, 8, P.iron2);
    b.rect(25, 10 + bob, 3, 4, P.iron3);
    b.px(26, 12 + bob, P.blood3);
    b.px(26, 15 + frame, P.blood2);
  } else {
    // soul_weaver: thorny iron penitent cage-helm + blood-soaked veil
    b.trap(cx, 2 + bob, 1, cx, 11 + bob, 9, P.iron1, P.iron2);
    b.line(cx - 5, 6 + bob, cx - 2, 8 + bob, P.iron3);
    b.line(cx + 5, 6 + bob, cx + 2, 8 + bob, P.iron3);
    b.line(cx, 1 + bob, cx, 5 + bob, P.iron4);
    b.rect(cx - 3, 15 + bob, 6, 4, P.blood2);

    // Twin-pronged iron reliquary loom staff with moonlit soul orb
    b.line(23, 9, 23, 37, P.iron2);
    b.line(23, 9, 21, 5, P.iron3);
    b.line(23, 9, 25, 5, P.iron3);
    b.disc(23, 6 + bob, 1.3, frame === 0 ? '#7dd3fc' : '#e0f2fe');
  }

  b.applyOutline(P.ink);
  const canvas = b.toCanvas();
  if (!canvas) return null;
  return { canvas, w: W, h: H, anchorX: cx, anchorY: 37 };
}

// --- 4 Gritty Undead Minions + Bone Wall ------------------------------------

function bakeBoneWall(): BakedSprite | null {
  const W = 32;
  const H = 36;
  const b = new PixelBuffer(W, H);
  // Jagged bloody ribcage & skull palisade bound in iron chains
  b.trap(8, 12, 2, 9, 31, 5, P.bone1, P.bone2);
  b.trap(16, 6, 2, 16, 32, 6, P.bone2, P.bone3);
  b.trap(23, 11, 2, 22, 31, 5, P.bone1, P.bone2);

  // Bloodied tips
  b.rect(15, 7, 2, 4, P.blood2);
  b.rect(8, 13, 2, 3, P.blood1);
  b.rect(22, 12, 2, 3, P.blood1);

  // Iron binding chain & central skull
  b.line(7, 24, 24, 24, P.iron2);
  b.line(7, 25, 24, 25, P.iron1);
  b.disc(16, 22, 3, P.bone3);
  b.px(15, 22, P.ink);
  b.px(17, 22, P.blood3);
  b.rect(10, 29, 12, 3, P.blood0);

  b.applyOutline(P.ink);
  const canvas = b.toCanvas();
  if (!canvas) return null;
  return { canvas, w: W, h: H, anchorX: 16, anchorY: 32 };
}

function bakeMinion(defId: string, frame: 0 | 1): BakedSprite | null {
  if (defId === 'ossuary_colossus') {
    const W = 38;
    const H = 44;
    const b = new PixelBuffer(W, H);
    const cx = 18;
    const bob = frame === 1 ? 1 : 0;

    // Massive stumpy iron-shod bone legs
    b.rect(cx - 7, 27, 5, 11, P.bone1);
    b.rect(cx + 2, 27, 5, 11, P.bone1);
    b.rect(cx - 8, 35, 6, 4, P.iron1);
    b.rect(cx + 2, 35, 6, 4, P.iron1);

    // Hulking stitched bone-and-iron torso
    b.trap(cx, 12 + bob, 16, cx, 28 + bob, 12, P.iron1, P.bone1);
    // Crimson furnace glow inside ribcage
    b.rect(cx - 3, 18 + bob, 6, 6, P.blood1);
    b.px(cx - 1, 20 + bob, P.blood3);
    b.px(cx + 1, 21 + bob, P.fire2);
    b.line(cx - 4, 19 + bob, cx + 4, 19 + bob, P.bone2);
    b.line(cx - 4, 22 + bob, cx + 4, 22 + bob, P.bone2);

    // Riveted iron pauldrons with fused skulls
    b.disc(cx - 9, 14 + bob, 4, P.iron2);
    b.disc(cx + 9, 14 + bob, 4, P.iron2);
    b.disc(cx - 9, 13 + bob, 2, P.bone3);
    b.disc(cx + 9, 13 + bob, 2, P.bone3);

    // Heavy bone-maul arms
    b.rect(cx - 13, 18 + bob, 4, 13, P.bone2);
    b.rect(cx + 9, 18 + bob, 4, 13, P.bone2);
    b.rect(cx - 14, 28 + bob, 5, 5, P.iron2);
    b.rect(cx + 9, 28 + bob, 5, 5, P.iron2);

    // Embedded horned skull head
    b.disc(cx, 9 + bob, 3.6, P.bone3);
    b.px(cx - 1, 9 + bob, P.blood3);
    b.px(cx + 1, 9 + bob, P.blood3);
    b.line(cx - 4, 6 + bob, cx - 2, 8 + bob, P.iron3);
    b.line(cx + 4, 6 + bob, cx + 2, 8 + bob, P.iron3);

    b.applyOutline(P.ink);
    const canvas = b.toCanvas();
    if (!canvas) return null;
    return { canvas, w: W, h: H, anchorX: cx, anchorY: 39 };
  }

  if (
    defId === 'iron_cherub' ||
    defId === 'censer_seraph' ||
    defId === 'radiant_valkyrie' ||
    defId === 'astral_cantor'
  ) {
    return bakeAirEnemy(defId, frame);
  }

  const W = 32;
  const H = 40;
  const b = new PixelBuffer(W, H);
  const cx = 15;
  const bob = frame === 1 ? 1 : 0;

  if (defId === 'bone_vanguard') {
    // Hunched rusted-iron/bleached-bone skeleton
    b.line(cx - 2, 24, cx - 3, 35, P.bone1);
    b.line(cx + 2, 24, cx + 3, 35, P.bone1);
    b.rect(cx - 4, 15 + bob, 7, 10, P.rust1);
    b.line(cx - 3, 17 + bob, cx + 2, 17 + bob, P.bone2);
    b.line(cx - 3, 20 + bob, cx + 2, 20 + bob, P.bone2);

    // Cracked iron sallet + skull jaw
    b.disc(cx, 11 + bob, 3.2, P.bone3);
    b.rect(cx - 4, 8 + bob, 8, 3, P.iron2);
    b.px(cx + 1, 11 + bob, P.blood3);

    // Cracked iron-banded tower shield in front
    b.rect(cx + 3, 13 + bob, 7, 17, P.iron1);
    b.rect(cx + 4, 14 + bob, 5, 15, P.rust1);
    b.line(cx + 6, 15 + bob, cx + 6, 27 + bob, P.blood2);
    b.line(cx + 4, 20 + bob, cx + 8, 20 + bob, P.blood2);

    // Spear angled upward
    b.line(cx - 6, 28, cx + 9, 6, P.rust2);
    b.line(cx + 8, 7, cx + 11, 3, P.iron4);
  } else if (defId === 'ghoul_reaver') {
    // Crouching blood-slick flesh ghoul with exposed spine & crimson claws
    b.line(cx - 4, 24, cx - 6, 35, P.flesh1);
    b.line(cx + 1, 24, cx + 2, 35, P.flesh1);
    b.trap(cx - 1, 16 + bob, 8, cx - 2, 25 + bob, 6, P.flesh1, P.flesh2);
    // Exposed spine vertebrae
    for (let i = 0; i < 4; i++) {
      b.px(cx - 4, 17 + bob + i * 2, P.bone3);
    }
    // Blood-slick hunched head thrust forward
    b.disc(cx + 4, 15 + bob, 3.2, P.flesh2);
    b.px(cx + 5, 14 + bob, P.blood3);
    b.rect(cx + 4, 17 + bob, 3, 2, P.blood2);
    // Elongated crimson bone claws
    b.line(cx + 3, 20 + bob, cx + 9, 25 + bob, P.bone3);
    b.line(cx + 7, 23 + bob, cx + 11, 26 + bob, P.blood3);
    b.line(cx + 3, 22 + bob, cx + 8, 28 + bob, P.bone2);
  } else {
    // plague_wraith: floating tattered burial shroud + chained iron censer
    b.trap(cx, 10 + bob, 5, cx, 32 + bob, 13, P.cloth2, P.cloth3);
    b.rect(cx - 6, 31 + bob, 3, 3, P.blood0);
    b.rect(cx - 1, 32 + bob, 2, 4, P.cloth1);
    b.rect(cx + 4, 30 + bob, 3, 3, P.blood0);
    // Hollow skull-mask hood
    b.disc(cx, 9 + bob, 3.5, P.cloth1);
    b.rect(cx - 2, 8 + bob, 4, 4, P.bone2);
    b.px(cx - 1, 9 + bob, P.blood3);
    b.px(cx + 1, 9 + bob, P.blood3);
    // Chained iron censer
    b.line(cx + 5, 18 + bob, cx + 8 + frame, 26 + bob, P.iron3);
    b.rect(cx + 7 + frame, 25 + bob, 4, 4, P.iron2);
    b.px(cx + 8 + frame, 27 + bob, P.bile3);
    b.px(cx + 9 + frame, 27 + bob, P.fire2);
  }

  if (defId === 'bone_harpy') {
    // Re-bake on a 34x40 buffer for wide ragged bone wings
    const HW = 34;
    const HH = 40;
    const hb = new PixelBuffer(HW, HH);
    const hcx = 16;
    const wingY = frame === 0 ? 10 : 14;
    // Ragged outstretched bone wings
    hb.line(hcx - 2, 16 + bob, hcx - 13, wingY, P.bone3);
    hb.line(hcx - 13, wingY, hcx - 11, wingY + 9, P.bone2);
    hb.trap(hcx - 8, wingY + 2, 6, hcx - 5, 22 + bob, 5, P.flesh1, P.cloth2);
    hb.line(hcx + 2, 16 + bob, hcx + 13, wingY - 1, P.bone3);
    hb.line(hcx + 13, wingY - 1, hcx + 12, wingY + 8, P.bone2);
    hb.trap(hcx + 8, wingY + 1, 6, hcx + 5, 22 + bob, 5, P.flesh1, P.cloth2);

    // Skeletal avian torso & pale skull crest
    hb.trap(hcx, 13 + bob, 6, hcx, 25 + bob, 4, P.bone1, P.flesh0);
    hb.disc(hcx + 1, 10 + bob, 3, P.bone3);
    hb.line(hcx + 3, 10 + bob, hcx + 6, 11 + bob, P.bone2);
    hb.px(hcx + 2, 9 + bob, P.blood3);

    // Bloodied talons hanging below
    hb.line(hcx - 2, 25 + bob, hcx - 3, 31 + bob, P.bone2);
    hb.line(hcx + 2, 25 + bob, hcx + 3, 31 + bob, P.bone2);
    hb.px(hcx - 3, 32 + bob, P.blood3);
    hb.px(hcx + 3, 32 + bob, P.blood3);

    hb.applyOutline(P.ink);
    const hc = hb.toCanvas();
    if (!hc) return null;
    return { canvas: hc, w: HW, h: HH, anchorX: hcx, anchorY: 34 };
  }

  if (defId === 'chain_revenant') {
    // Hooded rusted-chain executioner holding a hooked bone harpoon
    const rb = new PixelBuffer(W, H);
    rb.trap(cx, 15 + bob, 8, cx, 35, 14, P.cloth1, P.rust0);
    // Rusted iron chains criss-crossing chest & hanging
    rb.line(cx - 4, 17 + bob, cx + 4, 24 + bob, P.iron3);
    rb.line(cx + 4, 17 + bob, cx - 4, 24 + bob, P.iron3);
    rb.line(cx - 5, 25 + bob, cx - 6, 33 + bob, P.rust2);
    // Dark hood + crimson pinprick eye
    rb.trap(cx, 6 + bob, 3, cx, 15 + bob, 8, P.cloth2, P.cloth1);
    rb.rect(cx - 2, 11 + bob, 4, 4, P.void0);
    rb.px(cx + 1, 12 + bob, P.blood3);
    // Hooked bone-and-iron harpoon
    rb.line(cx + 6, 35, cx + 9, 5, P.rust2);
    rb.line(cx + 9, 5, cx + 12, 9, P.bone3);
    rb.line(cx + 9, 5, cx + 6, 8, P.iron4);
    rb.px(cx + 12, 10, P.blood3);

    rb.applyOutline(P.ink);
    const rc = rb.toCanvas();
    if (!rc) return null;
    return { canvas: rc, w: W, h: H, anchorX: cx, anchorY: 36 };
  }

  if (defId === 'shade_stalker') {
    // Pitch-black jagged shadow assassin wreathed in pale spectral-blue wisps & twin blades
    const sb = new PixelBuffer(W, H);
    sb.trap(cx, 13 + bob, 6, cx, 34, 14, P.void0, P.cloth1);
    sb.rect(cx - 7, 32, 3, 4, P.void0);
    sb.rect(cx + 4, 32, 3, 4, P.void0);
    // Jagged hood + spectral-blue assassin eyes
    sb.trap(cx, 5 + bob, 2, cx, 14 + bob, 7, P.cloth0, P.void0);
    sb.px(cx, 11 + bob, '#7dd3fc');
    sb.px(cx + 2, 11 + bob, '#e0f2fe');
    // Pale spectral-blue wisps curling off shoulders
    sb.px(cx - 6, 15 + frame, '#7dd3fc');
    sb.px(cx - 7, 13 - frame, '#e0f2fe');
    sb.px(cx + 6, 16 - frame, '#7dd3fc');
    // Twin curved shadow blades
    sb.line(cx + 4, 21 + bob, cx + 12, 14 + bob, P.iron4);
    sb.px(cx + 12, 14 + bob, '#7dd3fc');
    sb.line(cx - 4, 21 + bob, cx - 11, 15 + bob, P.iron4);
    sb.px(cx - 11, 15 + bob, '#7dd3fc');

    sb.applyOutline(P.ink);
    const sc = sb.toCanvas();
    if (!sc) return null;
    return { canvas: sc, w: W, h: H, anchorX: cx, anchorY: 36 };
  }

  b.applyOutline(P.ink);
  const canvas = b.toCanvas();
  if (!canvas) return null;
  return { canvas, w: W, h: H, anchorX: cx, anchorY: 36 };
}

// --- 10 Dawn Crusade Enemies (32 x 40) --------------------------------------

function bakeEnemy(defId: string, frame: 0 | 1): BakedSprite | null {
  if (
    defId === 'iron_cherub' ||
    defId === 'censer_seraph' ||
    defId === 'radiant_valkyrie' ||
    defId === 'astral_cantor'
  ) {
    return bakeAirEnemy(defId, frame);
  }

  const W = 32;
  const H = 40;
  const b = new PixelBuffer(W, H);
  const cx = 15;
  const bob = frame === 1 ? 1 : 0;

  const isRobed =
    defId === 'sun_acolyte' || defId === 'choir_cantor' || defId === 'purifier';

  if (isRobed) {
    const robeMain =
      defId === 'purifier'
        ? P.rust1
        : defId === 'choir_cantor'
          ? P.blood2
          : P.bone2;
    const robeShade =
      defId === 'purifier'
        ? P.rust0
        : defId === 'choir_cantor'
          ? P.blood1
          : P.bone1;
    b.trap(cx, 16 + bob, 7, cx, 35, 13, robeMain, robeShade);
    b.line(cx, 17 + bob, cx, 34, P.gold3);
  } else {
    // Legs
    b.rect(cx - 4, 26, 3, 10, P.iron1);
    b.rect(cx + 1, 26, 3, 10, P.iron1);
    // Torso
    const armor =
      defId === 'flagellant'
        ? P.flesh1
        : defId === 'paladin_lancer' || defId === 'templar_captain'
          ? P.gold2
          : P.bone2;
    const armorShade =
      defId === 'flagellant'
        ? P.flesh0
        : defId === 'paladin_lancer' || defId === 'templar_captain'
          ? P.gold1
          : P.iron2;
    b.rect(cx - 5, 16 + bob, 10, 11, armor);
    b.ditherRect(cx - 5, 21 + bob, 10, 6, armor, armorShade);
    // Blood-stained crusade cross on tabard
    b.line(cx, 17 + bob, cx, 26 + bob, P.blood2);
    b.line(cx - 3, 20 + bob, cx + 3, 20 + bob, P.blood2);
  }

  // Head & signature Blasphemous penitent/crusader headgear + weapon
  switch (defId) {
    case 'flagellant': {
      // Pointed crimson penitent capirote cone hood!
      b.trap(cx, 2 + bob, 1, cx, 15 + bob, 8, P.blood2, P.blood1);
      b.px(cx + 1, 12 + bob, P.ink);
      // Spiked iron scourge flail
      b.line(cx + 4, 21 + bob, cx + 9, 13 + bob, P.iron3);
      b.line(cx + 9, 13 + bob, cx + 11, 22 + bob, P.iron2);
      b.disc(cx + 11, 23 + bob, 2, P.blood3);
      break;
    }
    case 'arbalest': {
      b.trap(cx, 7 + bob, 3, cx, 15 + bob, 8, P.cloth2, P.iron2);
      b.rect(cx - 2, 12 + bob, 4, 3, P.flesh2);
      // Heavy oak & iron arbalest
      b.rect(cx + 2, 20 + bob, 9, 2, P.rust2);
      b.line(cx + 9, 15 + bob, cx + 11, 26 + bob, P.iron3);
      b.px(cx + 11, 20 + bob, P.gold3);
      break;
    }
    case 'shieldbearer': {
      b.trap(cx, 6 + bob, 2, cx, 15 + bob, 7, P.iron2, P.iron3);
      b.line(cx - 1, 12 + bob, cx + 2, 12 + bob, P.ink);
      // Ornate gold-rimmed ivory pavise shield
      b.rect(cx + 2, 14 + bob, 8, 19, P.bone2);
      b.rect(cx + 2, 14 + bob, 8, 2, P.gold3);
      b.rect(cx + 2, 31 + bob, 8, 2, P.gold3);
      b.line(cx + 6, 17 + bob, cx + 6, 29 + bob, P.blood2);
      b.line(cx + 4, 22 + bob, cx + 8, 22 + bob, P.blood2);
      break;
    }
    case 'sun_acolyte': {
      b.disc(cx, 12 + bob, 3.2, P.bone2);
      // Spiked solar crown
      b.line(cx - 4, 9 + bob, cx + 4, 9 + bob, P.gold3);
      b.px(cx - 3, 7 + bob, P.gold4);
      b.px(cx, 6 + bob, P.gold4);
      b.px(cx + 3, 7 + bob, P.gold4);
      // Sunburst reliquary staff
      b.line(cx + 6, 6, cx + 6, 35, P.gold2);
      b.disc(cx + 6, 7, 2.5, P.gold4);
      b.px(cx + 6, 7, P.fire1);
      break;
    }
    case 'purifier': {
      // Brass inquisitor mask + heavy brazier-flamethrower
      b.rect(cx - 3, 9 + bob, 6, 6, P.gold2);
      b.px(cx, 11 + bob, P.fire2);
      b.px(cx + 2, 11 + bob, P.fire2);
      b.rect(cx + 2, 20 + bob, 8, 4, P.gold1);
      b.disc(cx + 11, 21 + bob, 2.2, frame === 0 ? P.fire1 : P.fire2);
      b.px(cx + 12, 20 + bob, P.fire3);
      break;
    }
    case 'paladin_lancer': {
      b.rect(cx - 3, 8 + bob, 6, 7, P.gold3);
      b.line(cx - 2, 12 + bob, cx + 2, 12 + bob, P.ink);
      // Crimson plume
      b.rect(cx - 5, 6 + bob, 5, 3, P.blood2);
      // Long golden jousting lance
      b.line(cx - 5, 25, cx + 13, 10, P.gold3);
      b.px(cx + 14, 9, P.gold4);
      break;
    }
    case 'choir_cantor': {
      // Tall crimson-gold bishop miter
      b.trap(cx, 2 + bob, 1, cx, 11 + bob, 7, P.blood2, P.gold3);
      b.rect(cx - 2, 11 + bob, 5, 4, P.flesh2);
      // Open blood-script hymnal + handbell
      b.rect(cx + 3, 19 + bob, 5, 5, P.bone3);
      b.px(cx + 5, 21 + bob, P.blood3);
      b.rect(cx - 7, 21 + bob, 3, 4, P.gold3);
      break;
    }
    case 'zealot': {
      // Thorny iron crown + twin curved blood-stained blades
      b.disc(cx, 12 + bob, 3, P.flesh2);
      b.line(cx - 4, 9 + bob, cx + 4, 9 + bob, P.iron3);
      b.px(cx - 3, 7 + bob, P.iron4);
      b.px(cx + 2, 7 + bob, P.iron4);
      b.line(cx + 4, 21 + bob, cx + 11, 13 + bob, P.iron4);
      b.px(cx + 11, 13 + bob, P.blood3);
      b.line(cx - 4, 21 + bob, cx - 10, 14 + bob, P.iron4);
      b.px(cx - 10, 14 + bob, P.blood3);
      break;
    }
    case 'templar_captain': {
      // Flowing crimson cape + great helm + greatsword
      b.trap(cx - 4, 16 + bob, 4, cx - 7, 34, 8, P.blood1, P.blood2);
      b.rect(cx - 3, 8 + bob, 7, 7, P.gold3);
      b.line(cx - 1, 11 + bob, cx + 3, 11 + bob, P.ink);
      b.rect(cx - 1, 5 + bob, 3, 3, P.blood3);
      b.line(cx + 6, 26, cx + 9, 4, P.iron4);
      b.line(cx + 4, 22, cx + 9, 22, P.gold3);
      break;
    }
    default: {
      // footman
      b.rect(cx - 4, 10 + bob, 8, 5, P.iron3);
      b.rect(cx - 2, 12 + bob, 4, 3, P.flesh2);
      b.line(cx + 6, 5, cx + 6, 35, P.rust2);
      b.rect(cx + 6, 5, 4, 5, P.iron4);
      break;
    }
  }

  b.applyOutline(P.ink);
  const canvas = b.toCanvas();
  if (!canvas) return null;
  return { canvas, w: W, h: H, anchorX: cx, anchorY: 36 };
}

function bakeAirEnemy(defId: string, frame: 0 | 1): BakedSprite | null {
  const W = 36;
  const H = 42;
  const b = new PixelBuffer(W, H);
  const cx = 17;
  const bob = frame === 1 ? 1 : 0;
  const wingUp = frame === 0 ? 8 : 13;

  if (defId === 'iron_cherub') {
    // Winged iron-masked stone/flesh cherub dripping blood
    b.trap(cx - 7, wingUp, 8, cx - 3, 21 + bob, 4, P.iron3, P.gold2);
    b.trap(cx + 7, wingUp, 8, cx + 3, 21 + bob, 4, P.iron3, P.gold2);
    // Stone/flesh torso
    b.trap(cx, 15 + bob, 7, cx, 27 + bob, 6, P.flesh2, P.iron2);
    b.line(cx - 2, 27 + bob, cx - 3, 32 + bob, P.flesh1);
    b.line(cx + 2, 27 + bob, cx + 3, 32 + bob, P.flesh1);
    // Iron mask weeping blood streaks
    b.disc(cx, 12 + bob, 3.2, P.iron3);
    b.px(cx - 1, 12 + bob, P.blood3);
    b.px(cx + 1, 12 + bob, P.blood3);
    b.px(cx - 1, 13 + bob, P.blood2);
    b.px(cx + 1, 14 + bob, P.blood2);
    // Dripping bloodied iron spear
    b.line(cx + 5, 29 + bob, cx + 10, 12 + bob, P.iron4);
    b.px(cx + 10, 11 + bob, P.blood3);
    b.px(cx + 10, 30 + frame, P.blood2);
  } else if (defId === 'censer_seraph') {
    // Hooded winged zealot swinging a burning golden thurible
    b.trap(cx - 8, wingUp - 1, 8, cx - 3, 21 + bob, 4, P.bone2, P.gold2);
    b.trap(cx + 8, wingUp - 1, 8, cx + 3, 21 + bob, 4, P.bone2, P.gold2);
    b.trap(cx, 15 + bob, 7, cx, 32 + bob, 11, P.blood1, P.bone1);
    b.trap(cx, 7 + bob, 2, cx, 15 + bob, 7, P.blood2, P.gold3);
    b.rect(cx - 2, 12 + bob, 4, 3, P.void0);
    b.px(cx + 1, 13 + bob, P.fire2);
    // Swinging burning golden thurible
    const swing = frame === 1 ? 2 : -1;
    b.line(cx + 5, 21 + bob, cx + 11 + swing, 28 + bob, P.gold3);
    b.rect(cx + 9 + swing, 27 + bob, 4, 4, P.gold2);
    b.px(cx + 10 + swing, 28 + bob, P.fire3);
    b.px(cx + 11 + swing, 29 + bob, P.fire1);
  } else if (defId === 'radiant_valkyrie') {
    // Armored winged spear-knight with gilded halo
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      b.px(cx + Math.cos(a) * 6, 11 + bob + Math.sin(a) * 6, P.gold4);
    }
    b.trap(cx - 9, wingUp - 2, 9, cx - 3, 22 + bob, 5, P.bone3, P.gold3);
    b.trap(cx + 9, wingUp - 2, 9, cx + 3, 22 + bob, 5, P.bone3, P.gold3);
    b.trap(cx, 15 + bob, 8, cx, 32 + bob, 10, P.gold3, P.bone2);
    b.line(cx, 16 + bob, cx, 30 + bob, P.blood2);
    b.rect(cx - 3, 9 + bob, 6, 6, P.gold3);
    b.line(cx - 1, 12 + bob, cx + 2, 12 + bob, P.ink);
    // Long golden diving lance
    b.line(cx - 4, 24 + bob, cx + 14, 13 + bob, P.gold4);
    b.px(cx + 15, 12 + bob, P.blood3);
  } else {
    // astral_cantor: floating robed penitent with iron choir-ring
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      b.px(cx + Math.cos(a) * 8, 14 + bob + Math.sin(a) * 8, P.iron3);
    }
    b.trap(cx, 14 + bob, 6, cx, 33 + bob, 12, P.bone2, P.blood1);
    b.rect(cx - 5, 32 + bob, 2, 3, P.blood2);
    b.rect(cx + 3, 32 + bob, 2, 3, P.blood2);
    // Veiled miter head
    b.trap(cx, 4 + bob, 1, cx, 13 + bob, 7, P.blood2, P.gold3);
    b.rect(cx - 2, 10 + bob, 4, 4, P.bone1);
    // Floating choir bell & hymnal
    b.rect(cx + 5, 19 + bob, 4, 4, P.gold3);
    b.rect(cx - 8, 19 + bob, 4, 5, P.bone3);
  }

  b.applyOutline(P.ink);
  const canvas = b.toCanvas();
  if (!canvas) return null;
  return { canvas, w: W, h: H, anchorX: cx, anchorY: 36 };
}

// --- 3 Towering Oversized Bosses (44 x 54) ----------------------------------

function bakeBoss(
  defId: string,
  bossPhase: 1 | 2,
  frame: 0 | 1,
): BakedSprite | null {
  const W = 44;
  const H = 54;
  const b = new PixelBuffer(W, H);
  const cx = 21;
  const bob = frame === 1 ? 1 : 0;
  const p2 = bossPhase === 2;

  if (defId === 'boss_grand_inquisitor') {
    // Thorny iron-and-gold penitent halo behind head
    const haloCol = p2 ? P.fire2 : P.gold3;
    const thornCol = p2 ? P.blood3 : P.gold4;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      const hx = cx + Math.cos(a) * 10;
      const hy = 14 + bob + Math.sin(a) * 10;
      b.px(hx, hy, haloCol);
      if (i % 2 === 0) {
        b.line(
          hx,
          hy,
          cx + Math.cos(a) * 14,
          14 + bob + Math.sin(a) * 14,
          thornCol,
        );
      }
    }

    // Towering ivory & gold plate vestments
    b.trap(cx, 19 + bob, 14, cx, 47, 22, P.bone2, P.bone1);
    b.trap(cx, 20 + bob, 5, cx, 46, 8, P.blood2, P.blood1);
    b.rect(cx - 9, 19 + bob, 5, 5, P.gold3);
    b.rect(cx + 5, 19 + bob, 5, 5, P.gold3);

    // Tall inquisitor crown-helm
    b.rect(cx - 4, 11 + bob, 8, 8, P.gold3);
    b.line(cx - 2, 15 + bob, cx + 2, 15 + bob, P.ink);
    b.line(cx, 5 + bob, cx, 11 + bob, P.gold4);

    // Towering solar executioner greatsword
    b.line(33, 44, 35, 5, p2 ? P.fire3 : P.bone3);
    b.line(34, 44, 36, 6, p2 ? P.fire2 : P.iron4);
    b.line(30, 38, 37, 38, P.gold3);
  } else if (defId === 'boss_abbot_censer') {
    // Towering crimson-gold prelate vestments
    b.trap(cx, 19 + bob, 13, cx, 47, 22, P.blood1, P.blood2);
    b.trap(cx, 21 + bob, 4, cx, 46, 7, P.gold2, P.gold3);
    // Tall miter
    b.trap(cx, 3 + bob, 2, cx, 15 + bob, 10, P.blood2, P.gold3);
    b.rect(cx - 3, 14 + bob, 6, 5, P.bone1);
    b.px(cx - 1, 16 + bob, P.blood3);
    b.px(cx + 1, 16 + bob, P.blood3);
    // Huge swinging blazing iron censer on heavy chain
    const swing = frame === 1 ? 2 : -1;
    b.line(cx + 7, 23 + bob, cx + 13 + swing, 34 + bob, P.iron3);
    b.disc(cx + 13 + swing, 37 + bob, 4, P.iron2);
    b.disc(cx + 13 + swing, 37 + bob, 2.2, p2 ? P.fire3 : P.fire1);
  } else {
    // boss_reliquary_warden: massive bronze & bone cathedral sentinel
    b.trap(cx, 18 + bob, 16, cx, 47, 20, P.rust1, P.iron1);
    b.rect(cx - 10, 18 + bob, 6, 6, P.gold2);
    b.rect(cx + 4, 18 + bob, 6, 6, P.gold2);
    // Iron-barred reliquary chest with pulsing crimson heart
    b.rect(cx - 4, 24 + bob, 8, 9, P.blood1);
    b.px(cx, 28 + bob, p2 ? P.fire3 : P.blood4);
    b.line(cx - 2, 24 + bob, cx - 2, 32 + bob, P.iron3);
    b.line(cx + 2, 24 + bob, cx + 2, 32 + bob, P.iron3);
    // Bronze horned sentinel helm
    b.rect(cx - 4, 10 + bob, 8, 8, P.gold2);
    b.line(cx - 6, 8 + bob, cx - 3, 12 + bob, P.bone2);
    b.line(cx + 6, 8 + bob, cx + 3, 12 + bob, P.bone2);
    // Giant iron-barred cage shield + spiked cathedral mace
    b.rect(5, 20 + bob, 8, 22, P.iron1);
    b.rect(6, 21 + bob, 6, 20, P.gold1);
    b.line(33, 44, 35, 11, P.iron3);
    b.disc(35, 11, 4, P.iron2);
    b.px(35, 7, P.blood3);
    b.px(39, 11, P.blood3);
  }

  b.applyOutline(P.ink);
  const canvas = b.toCanvas();
  if (!canvas) return null;
  return { canvas, w: W, h: H, anchorX: cx, anchorY: 48 };
}

// --- Visceral Board Props ---------------------------------------------------

function bakeSoulAnchor(shielded: boolean, frame: 0 | 1): BakedSprite | null {
  const W = 32;
  const H = 44;
  const b = new PixelBuffer(W, H);
  const cx = 15;
  const bob = frame === 1 ? 1 : 0;

  // Stone blood-basin plinth at bottom
  b.trap(cx, 33, 12, cx, 39, 16, P.iron1, P.iron2);
  b.rect(cx - 5, 34, 10, 2, P.blood2);

  // Weathered carved stone penitent obelisk weeping crimson blood
  b.trap(cx, 6 + bob, 3, cx, 31 + bob, 10, P.iron2, P.iron1);
  // Carved blood channels weeping down
  b.line(cx, 21 + bob, cx, 32 + bob, P.blood2);
  b.line(cx - 2, 23 + bob, cx - 2, 31 + bob, P.blood1);
  b.line(cx + 2, 23 + bob, cx + 2, 31 + bob, P.blood1);

  // Eerie pale moonlit-blue/silver spirit-core crystal embedded in dark stone
  b.disc(cx, 17 + bob, 3.6, '#1e3a5f');
  b.disc(cx, 17 + bob, 2.5, frame === 0 ? '#7dd3fc' : '#93c5fd');
  b.px(cx - 1, 16 + bob, '#e0f2fe');
  b.px(cx, 17 + bob, '#e0f2fe');

  if (shielded) {
    // Tarnished gold/iron ward runes orbiting
    b.px(cx - 7, 17 + bob, P.gold4);
    b.px(cx + 7, 17 + bob, P.gold4);
    b.px(cx - 6, 12 + bob, P.gold3);
    b.px(cx + 6, 12 + bob, P.gold3);
  }

  b.applyOutline(P.ink);
  const canvas = b.toCanvas();
  if (!canvas) return null;
  return { canvas, w: W, h: H, anchorX: cx, anchorY: 39 };
}

function bakeCorpse(empowered: boolean): BakedSprite | null {
  const W = 30;
  const H = 22;
  const b = new PixelBuffer(W, H);
  const cx = 15;

  // Dark crimson viscera pool beneath remains
  for (let y = 11; y <= 18; y++) {
    for (let x = 5; x <= 25; x++) {
      const dx = (x - cx) / 10;
      const dy = (y - 14.5) / 3.5;
      if (dx * dx + dy * dy <= 1) {
        b.px(x, y, (x + y) % 3 === 0 ? P.blood2 : P.blood0);
      }
    }
  }

  // Mangled ribcage & shattered skull
  b.rect(cx - 2, 11, 8, 5, P.bone1);
  b.line(cx - 1, 11, cx + 4, 11, P.bone3);
  b.line(cx - 1, 13, cx + 4, 13, P.bone3);
  b.line(cx, 15, cx + 4, 15, P.blood2);
  b.disc(cx - 5, 12, 2.8, P.bone3);
  b.px(cx - 6, 12, P.ink);
  b.px(cx - 4, 12, empowered ? P.fire2 : P.blood2);

  if (empowered) {
    // Smoldering charred gold armor plates & ember sparks
    b.rect(cx + 2, 10, 4, 3, P.gold2);
    b.px(cx + 3, 9, P.fire3);
    b.px(cx - 6, 8, P.fire2);
    b.px(cx + 6, 11, P.fire1);
  }

  b.applyOutline(P.ink);
  const canvas = b.toCanvas();
  if (!canvas) return null;
  return { canvas, w: W, h: H, anchorX: cx, anchorY: 16 };
}

function bakeGrave(): BakedSprite | null {
  const W = 28;
  const H = 30;
  const b = new PixelBuffer(W, H);
  // Tilted weathered gothic tombstone + moss + emerging skeletal claw
  b.trap(12, 6, 4, 13, 24, 9, P.iron2, P.iron1);
  b.line(12, 9, 12, 17, P.cloth0);
  b.line(10, 12, 14, 12, P.cloth0);
  // Moss patches
  b.rect(9, 18, 3, 3, P.bile1);
  b.px(15, 10, P.bile2);
  // Tiny skull at base & skeletal claw emerging
  b.disc(19, 23, 2, P.bone2);
  b.line(17, 25, 22, 18, P.bone3);
  b.px(23, 17, P.bone3);
  b.px(21, 16, P.bone3);

  b.applyOutline(P.ink);
  const canvas = b.toCanvas();
  if (!canvas) return null;
  return { canvas, w: W, h: H, anchorX: 14, anchorY: 25 };
}

function bakeBrazier(frame: 0 | 1): BakedSprite | null {
  const W = 24;
  const H = 32;
  const b = new PixelBuffer(W, H);
  const cx = 12;

  // Rusted tripod legs & skull-cage basin
  b.line(cx - 5, 27, cx - 3, 20, P.iron1);
  b.line(cx + 5, 27, cx + 3, 20, P.iron1);
  b.line(cx, 28, cx, 21, P.iron1);
  b.trap(cx, 16, 11, cx, 21, 7, P.rust1, P.iron2);
  b.px(cx, 18, P.bone2);

  // Layered pixel fire
  b.trap(cx, 7 - frame, 3, cx, 16, 8, P.fire1, P.fire0);
  b.trap(cx + (frame === 1 ? 1 : -1), 9, 2, cx, 16, 5, P.fire2, P.fire1);
  b.rect(cx - 1, 13, 2, 3, P.fire3);

  b.applyOutline(P.ink);
  const canvas = b.toCanvas();
  if (!canvas) return null;
  return { canvas, w: W, h: H, anchorX: cx, anchorY: 27 };
}

function bakePillar(): BakedSprite | null {
  const W = 28;
  const H = 44;
  const b = new PixelBuffer(W, H);
  const cx = 14;

  // Stepped gothic plinth + cracked column + skull relief + chains
  b.rect(cx - 7, 35, 14, 5, P.iron1);
  b.rect(cx - 5, 8, 10, 27, P.iron2);
  b.ditherRect(cx + 1, 9, 4, 25, P.iron1, P.iron2);
  // Chipped capital
  b.rect(cx - 7, 5, 14, 4, P.iron3);
  b.px(cx + 6, 5, null);
  // Sculpted skull relief
  b.disc(cx, 19, 2.5, P.bone1);
  b.px(cx - 1, 19, P.ink);
  b.px(cx + 1, 19, P.ink);
  // Hanging rusted iron chain
  b.line(cx - 5, 23, cx - 7, 32, P.rust2);
  b.px(cx - 7, 33, P.iron3);

  b.applyOutline(P.ink);
  const canvas = b.toCanvas();
  if (!canvas) return null;
  return { canvas, w: W, h: H, anchorX: cx, anchorY: 39 };
}
