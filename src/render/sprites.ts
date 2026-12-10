import type {
  BiomeDef,
  CorpseNode,
  Direction,
  GoreDecal,
  SoulAnchor,
  SpawnRift,
  StatusEffect,
  TileState,
  Unit,
  UnitDelta,
} from '../engine/types.ts';
import {
  getDiamondVertices,
  getElevationStep,
  type IsoViewport,
  type ScreenPoint,
} from './iso.ts';
import {
  getBakedPropSprite,
  getBakedTileTop,
  getBakedUnitSprite,
  type BakedSprite,
} from './pixelSprites.ts';

export interface TileHighlight {
  reachable?: boolean;
  reachableAp?: number;
  rangeHighlight?: boolean;
  targetable?: boolean;
  hovered?: boolean;
  affected?: boolean;
  chainDetonation?: boolean;
  danger?: boolean;
  dangerDimmed?: boolean;
  selected?: boolean;
}

export interface UnitVisualOverride {
  elevationOffset?: number;
  scale?: number;
  alpha?: number;
  flashColor?: string;
}

// ----------------------------------------------------------------------------
// Color & Geometry Helpers
// ----------------------------------------------------------------------------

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
  if (Number.isNaN(num)) return [28, 24, 30];
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

export function shadeHex(hex: string, factor: number): string {
  const [r, g, b] = parseHex(hex);
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return `rgb(${clamp(r * factor)}, ${clamp(g * factor)}, ${clamp(b * factor)})`;
}

export function hexAlpha(hex: string, alpha: number): string {
  const [r, g, b] = parseHex(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function tracePolygon(ctx: CanvasRenderingContext2D, pts: ScreenPoint[]): void {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    ctx.lineTo(pts[i].x, pts[i].y);
  }
  ctx.closePath();
}

function normalizeHighlight(
  highlight?: TileHighlight | string,
): TileHighlight | undefined {
  if (!highlight) return undefined;
  if (typeof highlight !== 'string') return highlight;
  switch (highlight) {
    case 'reachable':
      return { reachable: true };
    case 'targetable':
      return { targetable: true };
    case 'hovered':
      return { hovered: true };
    case 'affected':
      return { affected: true };
    case 'chainDetonation':
      return { chainDetonation: true };
    case 'danger':
      return { danger: true };
    case 'selected':
      return { selected: true };
    default:
      return undefined;
  }
}

function facingSign(dir: Direction): 1 | -1 {
  return dir === 'N' || dir === 'E' ? 1 : -1;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w * 0.5, h * 0.5);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.quadraticCurveTo(x, y, x + rr, y);
  ctx.closePath();
}

function blitPixelSprite(
  ctx: CanvasRenderingContext2D,
  sprite: BakedSprite,
  cx: number,
  cy: number,
  targetH: number,
  flipX = false,
): void {
  const scale = targetH / sprite.h;
  const drawW = Math.round(sprite.w * scale);
  const drawH = Math.round(sprite.h * scale);
  const offX = Math.round(sprite.anchorX * scale);
  const offY = Math.round(sprite.anchorY * scale);

  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.translate(Math.round(cx), Math.round(cy));
  if (flipX) {
    ctx.scale(-1, 1);
  }
  ctx.drawImage(sprite.canvas, -offX, -offY, drawW, drawH);
  ctx.restore();
}

// ----------------------------------------------------------------------------
// 1. Multi-Elevation Pixel-Textured Isometric Tiles
// ----------------------------------------------------------------------------

export function drawIsoTile(
  ctx: CanvasRenderingContext2D,
  tile: TileState,
  center: ScreenPoint,
  vp: IsoViewport,
  biomePalette: BiomeDef['palette'],
  time: number,
  highlight?: TileHighlight | string,
  includeProp = true,
): void {
  const [top, right, bottom, left] = getDiamondVertices(center, vp);
  const checker = (tile.x + tile.y) % 2 === 0;
  const hl = normalizeHighlight(highlight);

  // Carved cliff wall depth scales cleanly with elevation height (0 | 1 | 2)
  const elevUnits = Math.max(0, tile.height);
  const wallDepth = vp.tileDepth + elevUnits * getElevationStep(vp);

  if (tile.type === 'chasm') {
    drawChasmTile(ctx, tile, center, vp, biomePalette, time, [top, right, bottom, left]);
  } else {
    // Left carved stone cliff wall
    tracePolygon(ctx, [
      left,
      bottom,
      { x: bottom.x, y: bottom.y + wallDepth },
      { x: left.x, y: left.y + wallDepth },
    ]);
    ctx.fillStyle = shadeHex(biomePalette.floorSide, checker ? 1.02 : 0.88);
    ctx.fill();
    ctx.strokeStyle = '#070508';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Right carved stone cliff wall (deeper shadow)
    tracePolygon(ctx, [
      bottom,
      right,
      { x: right.x, y: right.y + wallDepth },
      { x: bottom.x, y: bottom.y + wallDepth },
    ]);
    ctx.fillStyle = shadeHex(biomePalette.floorSide, checker ? 0.72 : 0.62);
    ctx.fill();
    ctx.strokeStyle = '#070508';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Masonry stone courses on cliff walls for multi-elevation platforms
    if (wallDepth > 10) {
      const courses = Math.max(1, Math.floor(wallDepth / 9));
      ctx.strokeStyle = 'rgba(0, 0, 0, 0.48)';
      ctx.lineWidth = 1;
      for (let c = 1; c <= courses; c++) {
        const yOff = (c / (courses + 1)) * wallDepth;
        ctx.beginPath();
        ctx.moveTo(left.x, left.y + yOff);
        ctx.lineTo(bottom.x, bottom.y + yOff);
        ctx.lineTo(right.x, right.y + yOff);
        ctx.stroke();
      }
      // Subtle warm top rim stone cap on elevated daises
      if (tile.height >= 2) {
        ctx.beginPath();
        ctx.moveTo(left.x, left.y + 2);
        ctx.lineTo(bottom.x, bottom.y + 2);
        ctx.lineTo(right.x, right.y + 2);
        ctx.strokeStyle = 'rgba(200, 155, 75, 0.22)';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    }

    // Blit pre-baked pixel-art isometric top slab
    const bakedTop = getBakedTileTop(
      tile.type,
      checker,
      biomePalette.floorTop,
      biomePalette.hazard,
      biomePalette.accent,
    );
    if (bakedTop) {
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(
        bakedTop,
        Math.round(center.x - vp.tileW * 0.5),
        Math.round(center.y - vp.tileH * 0.5),
        vp.tileW,
        vp.tileH,
      );
      ctx.restore();
    } else {
      tracePolygon(ctx, [top, right, bottom, left]);
      ctx.fillStyle = shadeHex(biomePalette.floorTop, checker ? 1.05 : 0.94);
      ctx.fill();
    }

    // Crisp dark ink outline & subtle upper-edge bevel
    tracePolygon(ctx, [top, right, bottom, left]);
    ctx.strokeStyle = 'rgba(7, 5, 8, 0.72)';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(left.x, left.y);
    ctx.lineTo(top.x, top.y);
    ctx.lineTo(right.x, right.y);
    ctx.strokeStyle =
      tile.height >= 2
        ? 'rgba(200, 155, 75, 0.24)'
        : 'rgba(230, 222, 203, 0.1)';
    ctx.lineWidth = 1;
    ctx.stroke();

    if (tile.type === 'blight') {
      // Subtle animated blood-bile bubble flicker
      const bPulse = 0.5 + 0.5 * Math.sin(time * 3.1 + tile.x * 1.4 + tile.y);
      ctx.fillStyle = `rgba(185, 28, 28, ${0.14 + bPulse * 0.12})`;
      ctx.beginPath();
      ctx.ellipse(center.x, center.y, vp.tileW * 0.22, vp.tileH * 0.22, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (tile.type === 'cracked') {
      const fPulse = 0.4 + 0.6 * Math.sin(time * 3.8 + tile.x);
      ctx.fillStyle = `rgba(220, 38, 38, ${0.12 + fPulse * 0.14})`;
      ctx.beginPath();
      ctx.ellipse(center.x, center.y, vp.tileW * 0.14, vp.tileH * 0.14, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Grimdark tile highlights (beneath decals/props/units)
  if (hl) {
    drawTileHighlight(ctx, center, vp, time, hl);
  }

  if (
    includeProp &&
    (tile.type === 'brazier' || tile.type === 'grave' || tile.type === 'pillar')
  ) {
    drawTileProp(ctx, tile, center, vp, biomePalette, time);
  }
}

function drawChasmTile(
  ctx: CanvasRenderingContext2D,
  tile: TileState,
  center: ScreenPoint,
  vp: IsoViewport,
  biomePalette: BiomeDef['palette'],
  time: number,
  verts: [ScreenPoint, ScreenPoint, ScreenPoint, ScreenPoint],
): void {
  const [top, right, bottom, left] = verts;
  const wallDrop = vp.tileDepth * 1.35;

  tracePolygon(ctx, verts);
  ctx.fillStyle = biomePalette.chasm || '#040306';
  ctx.fill();

  // Inner abyssal stone pit walls
  tracePolygon(ctx, [
    left,
    top,
    { x: top.x, y: top.y + wallDrop },
    { x: left.x, y: left.y + wallDrop * 0.55 },
  ]);
  ctx.fillStyle = shadeHex(biomePalette.floorSide, 0.45);
  ctx.fill();

  tracePolygon(ctx, [
    top,
    right,
    { x: right.x, y: right.y + wallDrop * 0.55 },
    { x: top.x, y: top.y + wallDrop },
  ]);
  ctx.fillStyle = shadeHex(biomePalette.floorSide, 0.32);
  ctx.fill();

  // Subtle drifting abyssal crimson/charcoal ash wisp inside void
  const pulse = 0.5 + 0.5 * Math.sin(time * 2.0 + tile.x * 1.3 + tile.y * 0.9);
  ctx.save();
  tracePolygon(ctx, verts);
  ctx.clip();
  const mist = ctx.createRadialGradient(
    center.x,
    center.y + vp.tileH * 0.12,
    1,
    center.x,
    center.y + vp.tileH * 0.05,
    vp.tileW * 0.35,
  );
  mist.addColorStop(0, `rgba(127, 29, 29, ${0.14 + pulse * 0.1})`);
  mist.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = mist;
  ctx.fillRect(
    center.x - vp.tileW * 0.5,
    center.y - vp.tileH * 0.5,
    vp.tileW,
    vp.tileH,
  );
  ctx.restore();

  tracePolygon(ctx, verts);
  ctx.strokeStyle = 'rgba(124, 92, 39, 0.28)';
  ctx.lineWidth = 1;
  ctx.stroke();
}

function drawTileHighlight(
  ctx: CanvasRenderingContext2D,
  center: ScreenPoint,
  vp: IsoViewport,
  time: number,
  hl: TileHighlight,
): void {
  const outer = getDiamondVertices(center, vp, 0.04);
  const inner = getDiamondVertices(center, vp, 0.13);
  const pulse = 0.5 + 0.5 * Math.sin(time * 5.0);

  if (hl.rangeHighlight && !hl.targetable && !hl.reachable) {
    tracePolygon(ctx, outer);
    ctx.fillStyle = 'rgba(200, 155, 75, 0.08)';
    ctx.fill();
    tracePolygon(ctx, inner);
    ctx.save();
    ctx.setLineDash([4, 3]);
    ctx.strokeStyle = 'rgba(200, 155, 75, 0.38)';
    ctx.lineWidth = 1.1;
    ctx.stroke();
    ctx.restore();
  }

  if (hl.reachable) {
    let fill = 'rgba(200, 155, 75, 0.16)';
    let stroke = 'rgba(230, 222, 203, 0.72)';
    if (hl.reachableAp !== undefined) {
      if (hl.reachableAp >= 2) {
        fill = 'rgba(74, 222, 128, 0.20)';
        stroke = 'rgba(74, 222, 128, 0.72)';
      } else if (hl.reachableAp === 1) {
        fill = 'rgba(245, 158, 11, 0.18)';
        stroke = 'rgba(245, 158, 11, 0.75)';
      } else {
        fill = 'rgba(234, 88, 12, 0.18)';
        stroke = 'rgba(234, 88, 12, 0.75)';
      }
    }
    tracePolygon(ctx, outer);
    ctx.fillStyle = fill;
    ctx.fill();
    tracePolygon(ctx, inner);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.4;
    ctx.stroke();
  }

  if (hl.targetable) {
    // Arterial crimson & antique gold targeting ring
    tracePolygon(ctx, outer);
    ctx.fillStyle = `rgba(185, 28, 28, ${0.18 + pulse * 0.1})`;
    ctx.fill();
    tracePolygon(ctx, inner);
    ctx.strokeStyle = 'rgba(200, 155, 75, 0.92)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }

  if (hl.danger) {
    const dim = hl.dangerDimmed ? 0.25 : 1;
    tracePolygon(ctx, outer);
    ctx.fillStyle = `rgba(153, 27, 27, ${(0.22 + pulse * 0.14) * dim})`;
    ctx.fill();
    tracePolygon(ctx, inner);
    ctx.strokeStyle = `rgba(239, 68, 68, ${(0.7 + pulse * 0.28) * dim})`;
    ctx.lineWidth = hl.dangerDimmed ? 1.1 : 1.7;
    ctx.stroke();
  }

  if (hl.affected) {
    tracePolygon(ctx, outer);
    ctx.fillStyle = 'rgba(220, 38, 38, 0.26)';
    ctx.fill();
    tracePolygon(ctx, inner);
    ctx.strokeStyle = 'rgba(248, 113, 113, 0.95)';
    ctx.lineWidth = 1.8;
    ctx.stroke();
  }

  if (hl.chainDetonation) {
    // Occult blood-violet chain detonation ring
    tracePolygon(ctx, outer);
    ctx.fillStyle = `rgba(107, 33, 168, ${0.26 + pulse * 0.15})`;
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(
      center.x,
      center.y,
      vp.tileW * 0.3,
      vp.tileH * 0.3,
      0,
      0,
      Math.PI * 2,
    );
    ctx.strokeStyle = `rgba(192, 132, 252, ${0.68 + pulse * 0.3})`;
    ctx.lineWidth = 1.8;
    ctx.stroke();
  }

  if (hl.selected) {
    tracePolygon(ctx, outer);
    ctx.strokeStyle = '#c89b4b';
    ctx.lineWidth = 2.2;
    ctx.stroke();
  }

  if (hl.hovered) {
    tracePolygon(ctx, outer);
    ctx.fillStyle = 'rgba(230, 222, 203, 0.11)';
    ctx.fill();
    ctx.strokeStyle = '#e6decb';
    ctx.lineWidth = 1.7;
    ctx.stroke();
  }
}

// ----------------------------------------------------------------------------
// 2. Persistent Battlefield Gore Decals
// ----------------------------------------------------------------------------

function seededFrac(seed: number, idx: number): number {
  const x = Math.sin(seed * 12.9898 + idx * 78.233) * 43758.5453;
  return x - Math.floor(x);
}

export function drawGoreDecal(
  ctx: CanvasRenderingContext2D,
  decal: GoreDecal,
  center: ScreenPoint,
  vp: IsoViewport,
): void {
  const rx = vp.tileW * 0.28;
  const ry = vp.tileH * 0.28;
  const count = Math.max(2, Math.min(8, decal.intensity * 2 + 2));

  ctx.save();
  if (decal.kind === 'pool') {
    const ox = (seededFrac(decal.seed, 0) - 0.5) * rx * 0.35;
    const oy = (seededFrac(decal.seed, 1) - 0.5) * ry * 0.35;
    ctx.beginPath();
    ctx.ellipse(
      center.x + ox,
      center.y + oy,
      rx * (0.45 + decal.intensity * 0.14),
      ry * (0.45 + decal.intensity * 0.14),
      0,
      0,
      Math.PI * 2,
    );
    ctx.fillStyle = 'rgba(82, 10, 14, 0.78)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(185, 28, 28, 0.5)';
    ctx.lineWidth = 1;
    ctx.stroke();
  } else if (decal.kind === 'scorch') {
    ctx.beginPath();
    ctx.ellipse(center.x, center.y, rx * 0.92, ry * 0.92, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(10, 8, 10, 0.62)';
    ctx.fill();
    for (let i = 0; i < count; i++) {
      const a = seededFrac(decal.seed, i * 2) * Math.PI * 2;
      const d = 0.2 + seededFrac(decal.seed, i * 2 + 1) * 0.65;
      const px = Math.round(center.x + Math.cos(a) * rx * d);
      const py = Math.round(center.y + Math.sin(a) * ry * d);
      ctx.fillStyle = i % 3 === 0 ? 'rgba(234, 88, 12, 0.55)' : 'rgba(20, 16, 18, 0.8)';
      ctx.fillRect(px, py, 2, 2);
    }
  } else if (decal.kind === 'bones') {
    for (let i = 0; i < count; i++) {
      const ox = (seededFrac(decal.seed, i * 3) - 0.5) * rx * 1.25;
      const oy = (seededFrac(decal.seed, i * 3 + 1) - 0.5) * ry * 1.15;
      const dx = (seededFrac(decal.seed, i * 3 + 2) - 0.5) * 6;
      ctx.strokeStyle = i % 2 === 0 ? '#cfc3aa' : '#8c806c';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(Math.round(center.x + ox), Math.round(center.y + oy));
      ctx.lineTo(Math.round(center.x + ox + dx), Math.round(center.y + oy + 2));
      ctx.stroke();
    }
  } else {
    // 'blood' arterial splatters
    for (let i = 0; i < count + 2; i++) {
      const a = seededFrac(decal.seed, i * 2) * Math.PI * 2;
      const d = seededFrac(decal.seed, i * 2 + 1) * 0.85;
      const px = Math.round(center.x + Math.cos(a) * rx * d);
      const py = Math.round(center.y + Math.sin(a) * ry * d);
      const sz = i % 3 === 0 ? 3 : 2;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(153, 27, 27, 0.85)' : 'rgba(91, 12, 16, 0.85)';
      ctx.fillRect(px, py, sz, sz);
    }
  }
  ctx.restore();
}

// ----------------------------------------------------------------------------
// 3. Visceral Props, Corpses, Soul Anchors, Spawn Rifts
// ----------------------------------------------------------------------------

export function drawTileProp(
  ctx: CanvasRenderingContext2D,
  tile: TileState,
  center: ScreenPoint,
  vp: IsoViewport,
  _biomePalette: BiomeDef['palette'],
  time: number,
): void {
  const frame: 0 | 1 = Math.floor(time * 5.5 + tile.x + tile.y) % 2 === 0 ? 0 : 1;

  if (tile.type === 'brazier') {
    // Warm flickering ember glow
    const flicker = 0.88 + 0.12 * Math.sin(time * 12 + tile.x * 2);
    const r = vp.tileW * 0.65 * flicker;
    const glow = ctx.createRadialGradient(center.x, center.y - vp.tileH * 0.3, 2, center.x, center.y, r);
    glow.addColorStop(0, 'rgba(245, 158, 11, 0.28)');
    glow.addColorStop(0.6, 'rgba(185, 28, 28, 0.12)');
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(center.x, center.y - vp.tileH * 0.2, r, 0, Math.PI * 2);
    ctx.fill();

    const spr = getBakedPropSprite('brazier', false, frame);
    if (spr) {
      blitPixelSprite(ctx, spr, center.x, center.y + vp.tileH * 0.1, vp.tileW * 0.62);
    }
  } else if (tile.type === 'grave') {
    const spr = getBakedPropSprite('grave', false, 0);
    if (spr) {
      blitPixelSprite(ctx, spr, center.x, center.y + vp.tileH * 0.12, vp.tileW * 0.6);
    }
  } else if (tile.type === 'pillar') {
    // Ground shadow
    ctx.beginPath();
    ctx.ellipse(center.x, center.y + 2, vp.tileW * 0.26, vp.tileH * 0.24, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.55)';
    ctx.fill();
    const spr = getBakedPropSprite('pillar', false, 0);
    if (spr) {
      blitPixelSprite(ctx, spr, center.x, center.y + vp.tileH * 0.14, vp.tileW * 0.92);
    }
  }
}

export function drawCorpseNode(
  ctx: CanvasRenderingContext2D,
  corpse: CorpseNode,
  center: ScreenPoint,
  vp: IsoViewport,
  time: number,
): void {
  const pulse = 0.5 + 0.5 * Math.sin(time * 3.4 + corpse.pos.x);

  ctx.save();
  if (corpse.empowered) {
    const grad = ctx.createRadialGradient(
      center.x,
      center.y,
      2,
      center.x,
      center.y,
      vp.tileW * 0.38,
    );
    grad.addColorStop(0, `rgba(200, 155, 75, ${0.32 + pulse * 0.18})`);
    grad.addColorStop(0.6, 'rgba(153, 27, 27, 0.2)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.ellipse(center.x, center.y, vp.tileW * 0.38, vp.tileH * 0.38, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const spr = getBakedPropSprite('corpse', corpse.empowered, 0);
  if (spr) {
    blitPixelSprite(ctx, spr, center.x, center.y + vp.tileH * 0.08, vp.tileW * 0.44);
  }

  // Ghostly moonlit-blue spirit mist wisps hovering above remains
  const wispCount = corpse.empowered ? 4 : 2;
  for (let i = 0; i < wispCount; i++) {
    const ph = (time * 0.8 + i * (1 / wispCount) + corpse.pos.y * 0.2) % 1;
    const wx = Math.round(center.x + Math.sin(time * 3 + i * 2.1) * vp.tileW * 0.12);
    const wy = Math.round(center.y - ph * vp.tileH * 0.72);
    ctx.fillStyle = corpse.empowered
      ? i % 2 === 0
        ? `rgba(224, 242, 254, ${1 - ph})`
        : `rgba(125, 211, 252, ${0.95 * (1 - ph)})`
      : `rgba(147, 197, 253, ${0.85 * (1 - ph)})`;
    ctx.fillRect(wx, wy, corpse.empowered && i % 2 === 0 ? 3 : 2, 2);
  }
  ctx.restore();
}

export function drawSoulAnchor(
  ctx: CanvasRenderingContext2D,
  anchor: SoulAnchor,
  center: ScreenPoint,
  vp: IsoViewport,
  time: number,
): void {
  const frame: 0 | 1 = Math.floor(time * 2.5 + anchor.pos.x) % 2 === 0 ? 0 : 1;
  const pulse = 0.5 + 0.5 * Math.sin(time * 3.4);

  ctx.save();
  // Ground shadow
  ctx.beginPath();
  ctx.ellipse(center.x, center.y + 2, vp.tileW * 0.28, vp.tileH * 0.26, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.58)';
  ctx.fill();

  // Eerie pale moonlit-blue/silver rune glow around spirit-core crystal
  const aura = ctx.createRadialGradient(
    center.x,
    center.y - vp.tileH * 0.6,
    2,
    center.x,
    center.y - vp.tileH * 0.6,
    vp.tileW * 0.52,
  );
  aura.addColorStop(0, `rgba(125, 211, 252, ${0.3 + pulse * 0.18})`);
  aura.addColorStop(0.55, 'rgba(30, 58, 95, 0.22)');
  aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(center.x, center.y - vp.tileH * 0.6, vp.tileW * 0.52, 0, Math.PI * 2);
  ctx.fill();

  const spr = getBakedPropSprite('soul_anchor', anchor.shielded, frame);
  if (spr) {
    blitPixelSprite(ctx, spr, center.x, center.y + vp.tileH * 0.12, vp.tileW * 0.94);
  }

  if (anchor.shielded) {
    ctx.beginPath();
    ctx.ellipse(
      center.x,
      center.y - vp.tileH * 0.65,
      vp.tileW * 0.3,
      vp.tileH * 0.68,
      0,
      0,
      Math.PI * 2,
    );
    ctx.strokeStyle = `rgba(200, 155, 75, ${0.55 + pulse * 0.3})`;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  drawHpPips(
    ctx,
    center.x,
    center.y - vp.tileW * 0.88,
    anchor.hp,
    anchor.maxHp,
    '#c89b4b',
    Math.max(26, vp.tileW * 0.42),
  );
  ctx.restore();
}

export function drawSpawnRift(
  ctx: CanvasRenderingContext2D,
  rift: SpawnRift,
  center: ScreenPoint,
  vp: IsoViewport,
  time: number,
): void {
  const rx = vp.tileW * 0.34;
  const ry = vp.tileH * 0.34;
  const urgent = rift.turnsUntilSpawn <= 1;
  const pulse = 0.5 + 0.5 * Math.sin(time * (urgent ? 6.5 : 3.5) + rift.pos.x);

  ctx.save();
  const grad = ctx.createRadialGradient(center.x, center.y, 2, center.x, center.y, rx);
  grad.addColorStop(0, `rgba(185, 28, 28, ${0.6 + pulse * 0.25})`);
  grad.addColorStop(0.65, 'rgba(69, 10, 10, 0.48)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.ellipse(center.x, center.y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.beginPath();
  ctx.ellipse(center.x, center.y, rx * 0.84, ry * 0.84, 0, 0, Math.PI * 2);
  ctx.strokeStyle = rift.elite
    ? `rgba(200, 155, 75, ${0.75 + pulse * 0.25})`
    : `rgba(220, 38, 38, ${0.65 + pulse * 0.3})`;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Jagged sigil fissures
  ctx.strokeStyle = '#dc2626';
  ctx.lineWidth = 1.1;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + time * 0.4;
    ctx.beginPath();
    ctx.moveTo(center.x + Math.cos(a) * rx * 0.22, center.y + Math.sin(a) * ry * 0.22);
    ctx.lineTo(center.x + Math.cos(a) * rx * 0.76, center.y + Math.sin(a) * ry * 0.76);
    ctx.stroke();
  }

  // Iron-rimmed countdown seal
  const badgeR = Math.max(8, vp.tileW * 0.11);
  const bx = center.x;
  const by = center.y - vp.tileH * 0.06;
  ctx.beginPath();
  ctx.arc(bx, by, badgeR, 0, Math.PI * 2);
  ctx.fillStyle = '#12080a';
  ctx.fill();
  ctx.strokeStyle = rift.elite ? '#c89b4b' : '#b91c1c';
  ctx.lineWidth = 1.6;
  ctx.stroke();

  ctx.fillStyle = urgent ? '#ebd083' : '#e6decb';
  ctx.font = `700 ${Math.round(badgeR * 1.25)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const label = rift.turnsUntilSpawn <= 0 ? '!' : String(rift.turnsUntilSpawn);
  ctx.fillText(label, bx, by + 0.5);
  ctx.restore();
}

// ----------------------------------------------------------------------------
// 4. Pixel-Art Units & Grimdark Overhead HUD
// ----------------------------------------------------------------------------

export function drawUnit(
  ctx: CanvasRenderingContext2D,
  unit: Unit,
  center: ScreenPoint,
  vp: IsoViewport,
  time: number,
  isSelected: boolean,
  previewDelta?: UnitDelta,
  override?: UnitVisualOverride,
): void {
  const isBoss = unit.kind === 'boss';
  const vScale = override?.scale ?? 1;
  const elevOffset = (override?.elevationOffset ?? 0) * getElevationStep(vp);
  const ap = unit.ap ?? (unit.hasActed ? 0 : 1);
  const maxAp = unit.maxAp ?? 3;
  const isExhausted =
    unit.team === 'player' &&
    unit.kind !== 'bone_wall' &&
    (ap <= 0 || unit.defenseMode || (unit.hasMoved && unit.hasActed));

  const isAirborne =
    unit.flying && !unit.statuses.some((s) => s.type === 'grounded');

  const frame: 0 | 1 =
    unit.kind === 'bone_wall'
      ? 0
      : Math.floor(time * (isAirborne ? 4.2 : 2.2) + unit.pos.x + unit.pos.y) % 2 === 0
        ? 0
        : 1;
  const hoverLift = isAirborne ? -Math.max(15, vp.tileH * 0.38) : 0;
  const floatY = isAirborne
    ? hoverLift + Math.sin(time * 3.2 + unit.pos.x + unit.pos.y) * (vp.tileH * 0.08)
    : 0;

  const anchorY = center.y - elevOffset;
  const drawY = anchorY + floatY + vp.tileH * 0.1;
  const flipX = facingSign(unit.facing) < 0;

  ctx.save();
  if (override?.alpha !== undefined) {
    ctx.globalAlpha = override.alpha;
  }

  // Clear dark ground drop-shadow on the tile surface beneath the unit
  ctx.beginPath();
  ctx.ellipse(
    center.x,
    anchorY + 2,
    vp.tileW * (isBoss ? 0.34 : isAirborne ? 0.21 : 0.24) * vScale,
    vp.tileH * (isBoss ? 0.32 : isAirborne ? 0.19 : 0.22) * vScale,
    0,
    0,
    Math.PI * 2,
  );
  ctx.fillStyle = isAirborne ? 'rgba(0, 0, 0, 0.46)' : 'rgba(0, 0, 0, 0.58)';
  ctx.fill();

  if (isAirborne) {
    // Subtle tile-occupancy ring beneath hovering unit so grid cell is unmistakable
    ctx.beginPath();
    ctx.ellipse(center.x, anchorY + 2, vp.tileW * 0.24, vp.tileH * 0.22, 0, 0, Math.PI * 2);
    ctx.strokeStyle =
      unit.team === 'player'
        ? 'rgba(125, 211, 252, 0.35)'
        : 'rgba(200, 155, 75, 0.32)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Defense Mode forged-iron shield aura around feet
  if (unit.defenseMode) {
    const defPulse = 0.65 + 0.35 * Math.sin(time * 3.5);
    ctx.beginPath();
    ctx.ellipse(
      center.x,
      anchorY + 1,
      vp.tileW * 0.31,
      vp.tileH * 0.29,
      0,
      0,
      Math.PI * 2,
    );
    ctx.fillStyle = 'rgba(158, 157, 174, 0.12)';
    ctx.fill();
    ctx.strokeStyle = `rgba(200, 155, 75, ${defPulse * 0.9})`;
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Player "ready" ring (tarnished gold / bone ivory — NO neon green/cyan)
  if (unit.team === 'player' && unit.kind !== 'bone_wall' && ap > 0 && !unit.defenseMode) {
    const readyPulse = 0.6 + 0.4 * Math.sin(time * 4.2);
    ctx.beginPath();
    ctx.ellipse(
      center.x,
      anchorY + 1,
      vp.tileW * 0.28,
      vp.tileH * 0.26,
      0,
      0,
      Math.PI * 2,
    );
    ctx.strokeStyle = ap >= 2
      ? `rgba(74, 222, 128, ${readyPulse * 0.85})`
      : `rgba(245, 158, 11, ${readyPulse * 0.9})`;
    ctx.lineWidth = isSelected ? 2.2 : 1.5;
    if (ap < maxAp) {
      ctx.setLineDash([4, 3]);
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }

  if (isSelected) {
    ctx.beginPath();
    ctx.ellipse(center.x, anchorY + 1, vp.tileW * 0.33, vp.tileH * 0.31, 0, 0, Math.PI * 2);
    ctx.strokeStyle = '#e6decb';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  // Boss Phase 2 blazing blood-gold aura
  if (isBoss && unit.bossPhase === 2) {
    const p2 = 0.5 + 0.5 * Math.sin(time * 6.5);
    const aura = ctx.createRadialGradient(
      center.x,
      drawY - vp.tileW * 0.45,
      2,
      center.x,
      drawY - vp.tileW * 0.45,
      vp.tileW * 0.68,
    );
    aura.addColorStop(0, `rgba(245, 158, 11, ${0.38 + p2 * 0.22})`);
    aura.addColorStop(0.6, `rgba(185, 28, 28, ${0.26 + p2 * 0.16})`);
    aura.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(center.x, drawY - vp.tileW * 0.45, vp.tileW * 0.68, 0, Math.PI * 2);
    ctx.fill();
  }

  // Elite tarnished-gold ground ring
  if (unit.elite) {
    ctx.beginPath();
    ctx.ellipse(center.x, anchorY + 1, vp.tileW * 0.27, vp.tileH * 0.25, 0, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(200, 155, 75, 0.85)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  // Blit chunky pixel-art unit sprite
  const sprite = getBakedUnitSprite(unit.kind, unit.defId, unit.bossPhase ?? 1, frame);
  const targetH =
    (isBoss ? vp.tileW * 1.18 : unit.defId === 'ossuary_colossus' ? vp.tileW * 0.94 : vp.tileW * 0.82) *
    vScale;

  if (sprite) {
    ctx.save();
    if (isExhausted) {
      ctx.globalAlpha *= 0.7;
    }
    blitPixelSprite(ctx, sprite, center.x, drawY, targetH, flipX);
    if (override?.flashColor) {
      ctx.fillStyle = override.flashColor;
      ctx.beginPath();
      ctx.ellipse(
        center.x,
        drawY - targetH * 0.45,
        vp.tileW * 0.22,
        targetH * 0.42,
        0,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
    ctx.restore();
  }

  // Overhead HP pips, elite crown, status badges, preview pills
  const hudY = drawY - targetH * 0.96 - Math.max(6, vp.tileH * 0.15);
  const barW = Math.max(isBoss ? 44 : 26, vp.tileW * (isBoss ? 0.56 : 0.36));

  drawHpPips(
    ctx,
    center.x,
    hudY,
    unit.hp,
    unit.maxHp,
    unit.team === 'player'
      ? '#c89b4b'
      : isBoss
        ? '#dc2626'
        : '#b91c1c',
    barW,
    previewDelta,
    time,
  );

  if (unit.elite) {
    drawCrownIcon(ctx, center.x - barW * 0.5 - 8, hudY);
  }

  if (unit.defenseMode) {
    drawDefenseCrest(ctx, center.x - barW * 0.5 - 8, hudY + 1);
  }

  const showApPips = unit.team === 'player' && unit.kind !== 'bone_wall';
  if (showApPips) {
    drawApPips(ctx, center.x, hudY - 8, ap, maxAp);
  }

  if (isAirborne) {
    drawAirBadge(ctx, center.x + barW * 0.5 + 12, hudY + 1);
  }

  if (unit.statuses.length > 0) {
    drawStatusBadges(ctx, center.x, hudY + 12, unit.statuses);
  }

  const previewTagY = showApPips ? hudY - 21 : hudY - 13;
  if (previewDelta) {
    if (previewDelta.lethal || previewDelta.chasmKill) {
      drawTagPill(
        ctx,
        center.x,
        previewTagY,
        previewDelta.chasmKill ? '☠ ABYSS' : '☠ LETHAL',
        '#2b090b',
        '#dc2626',
        '#efe8d8',
      );
    } else if (previewDelta.bumped) {
      drawTagPill(
        ctx,
        center.x,
        previewTagY,
        '+1 BUMP',
        '#2b1709',
        '#c89b4b',
        '#efe8d8',
      );
    } else if (previewDelta.hpDelta !== 0) {
      const sign = previewDelta.hpDelta > 0 ? '+' : '';
      const isHeal = previewDelta.hpDelta > 0;
      drawTagPill(
        ctx,
        center.x,
        previewTagY,
        `${sign}${previewDelta.hpDelta}`,
        isHeal ? '#1f2614' : '#2b090b',
        isHeal ? '#c89b4b' : '#b91c1c',
        '#efe8d8',
      );
    }
  }

  ctx.restore();
}

// ----------------------------------------------------------------------------
// 5. Overhead HP Pips, Statuses & Grimdark Parchment/Crimson Pills
// ----------------------------------------------------------------------------

function drawHpPips(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  hp: number,
  maxHp: number,
  color: string,
  totalWidth: number,
  previewDelta?: UnitDelta,
  time = 0,
): void {
  const safeMax = Math.max(1, maxHp);
  const gap = safeMax > 8 ? 1 : 2;
  const pipW = Math.max(2, (totalWidth - gap * (safeMax - 1)) / safeMax);
  const pipH = 4.5;
  const startX = cx - (pipW * safeMax + gap * (safeMax - 1)) * 0.5;

  drawRoundedRect(
    ctx,
    startX - 2,
    cy - 2,
    pipW * safeMax + gap * (safeMax - 1) + 4,
    pipH + 4,
    2,
  );
  ctx.fillStyle = 'rgba(7, 6, 8, 0.92)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(124, 92, 39, 0.7)';
  ctx.lineWidth = 0.9;
  ctx.stroke();

  const delta = previewDelta?.hpDelta ?? 0;
  const predictedHp = Math.max(0, Math.min(safeMax, hp + delta));
  const flash = 0.45 + 0.55 * Math.sin(time * 9);

  for (let i = 0; i < safeMax; i++) {
    const px = startX + i * (pipW + gap);
    if (delta < 0 && i >= predictedHp && i < hp) {
      ctx.fillStyle = `rgba(235, 226, 207, ${0.45 + flash * 0.55})`;
    } else if (delta > 0 && i >= hp && i < predictedHp) {
      ctx.fillStyle = `rgba(200, 155, 75, ${0.55 + flash * 0.45})`;
    } else if (i < hp) {
      ctx.fillStyle = color;
    } else {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
    }
    ctx.fillRect(px, cy, pipW, pipH);
  }
}

function drawCrownIcon(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x - 4, y + 4);
  ctx.lineTo(x - 5, y - 2);
  ctx.lineTo(x - 2, y + 1);
  ctx.lineTo(x, y - 4);
  ctx.lineTo(x + 2, y + 1);
  ctx.lineTo(x + 5, y - 2);
  ctx.lineTo(x + 4, y + 4);
  ctx.closePath();
  ctx.fillStyle = '#c89b4b';
  ctx.fill();
  ctx.strokeStyle = '#070508';
  ctx.lineWidth = 0.9;
  ctx.stroke();
}

function drawStatusBadges(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  statuses: StatusEffect[],
): void {
  const badgeW = 14;
  const totalW = statuses.length * (badgeW + 2) - 2;
  let x = cx - totalW * 0.5;

  ctx.font = '700 8px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (const st of statuses) {
    let bg = '#18141c';
    let border = '#7c5c27';
    let label = '?';
    switch (st.type) {
      case 'shield':
        bg = '#1c1b20';
        border = '#c89b4b';
        label = `S${st.value}`;
        break;
      case 'armored':
        bg = '#1a191e';
        border = '#9e9dae';
        label = `A${st.value}`;
        break;
      case 'weakened':
        bg = '#2e1042';
        border = '#7e22ce';
        label = 'W';
        break;
      case 'blighted':
        bg = '#1a2815';
        border = '#4d732c';
        label = 'B';
        break;
      case 'rooted':
        bg = '#3d1e16';
        border = '#8a4a33';
        label = 'R';
        break;
      case 'empowered':
        bg = '#3b0709';
        border = '#dc2626';
        label = `+${st.value}`;
        break;
      case 'grounded':
        bg = '#291c12';
        border = '#a67c37';
        label = 'GND';
        break;
    }
    drawRoundedRect(ctx, x, cy - 4, badgeW, 9, 2);
    ctx.fillStyle = bg;
    ctx.fill();
    ctx.strokeStyle = border;
    ctx.lineWidth = 0.9;
    ctx.stroke();
    ctx.fillStyle = '#e6decb';
    ctx.fillText(label, x + badgeW * 0.5, cy + 0.8);
    x += badgeW + 2;
  }
}

function drawApPips(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  ap: number,
  maxAp: number,
): void {
  const count = Math.max(3, maxAp);
  const gap = 7;
  const totalW = (count - 1) * gap;
  const startX = cx - totalW * 0.5;
  const fillCol =
    ap >= 2 ? '#4ade80' : ap === 1 ? '#f59e0b' : '#ea580c';

  drawRoundedRect(ctx, startX - 5, cy - 4, totalW + 10, 8, 3);
  ctx.fillStyle = 'rgba(7, 6, 8, 0.85)';
  ctx.fill();

  for (let i = 0; i < count; i++) {
    const px = startX + i * gap;
    ctx.beginPath();
    ctx.arc(px, cy, 2.2, 0, Math.PI * 2);
    if (i < ap) {
      ctx.fillStyle = fillCol;
      ctx.fill();
    } else {
      ctx.fillStyle = '#27272a';
      ctx.fill();
      ctx.strokeStyle = 'rgba(158, 157, 174, 0.35)';
      ctx.lineWidth = 0.7;
      ctx.stroke();
    }
  }
}

function drawDefenseCrest(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x - 4, y - 4);
  ctx.lineTo(x + 4, y - 4);
  ctx.lineTo(x + 4, y + 1);
  ctx.lineTo(x, y + 5);
  ctx.lineTo(x - 4, y + 1);
  ctx.closePath();
  ctx.fillStyle = '#52525b';
  ctx.fill();
  ctx.strokeStyle = '#c89b4b';
  ctx.lineWidth = 1.1;
  ctx.stroke();
}

function drawAirBadge(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
): void {
  const w = 18;
  const h = 9;
  drawRoundedRect(ctx, cx - w * 0.5, cy - h * 0.5, w, h, 2);
  ctx.fillStyle = '#132238';
  ctx.fill();
  ctx.strokeStyle = '#7dd3fc';
  ctx.lineWidth = 0.9;
  ctx.stroke();
  ctx.fillStyle = '#e0f2fe';
  ctx.font = '700 7.5px ui-monospace, SFMono-Regular, Menlo, monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('AIR', cx, cy + 0.5);
}

export function drawTagPill(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  text: string,
  bg: string,
  border: string,
  fg: string,
): void {
  ctx.save();
  ctx.font = '700 9px ui-monospace, SFMono-Regular, Menlo, monospace';
  const metrics = ctx.measureText(text);
  const w = Math.max(24, metrics.width + 10);
  const h = 13;
  drawRoundedRect(ctx, cx - w * 0.5, cy - h * 0.5, w, h, 2);
  ctx.fillStyle = bg;
  ctx.fill();
  ctx.strokeStyle = border;
  ctx.lineWidth = 1.1;
  ctx.stroke();
  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cx, cy + 0.5);
  ctx.restore();
}
