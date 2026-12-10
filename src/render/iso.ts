import type { Coord, TileState } from '../engine/types.ts';

export const GRID_SIZE = 9;
export const ELEVATION_STEP_RATIO = 0.34;

export interface IsoViewport {
  originX: number;
  originY: number;
  tileW: number;
  tileH: number;
  tileDepth: number;
  elevationStep: number;
  width: number;
  height: number;
  dpr: number;
}

export interface ScreenPoint {
  x: number;
  y: number;
}

export function getElevationStep(vp: IsoViewport): number {
  return vp.elevationStep || Math.max(4, Math.round(vp.tileH * ELEVATION_STEP_RATIO));
}

/**
 * Computes an isometric viewport that fits the 9x9 multi-elevation board
 * cleanly inside the given CSS canvas dimensions with headroom for raised
 * platforms, Bosses, and Soul Anchors.
 */
export function computeViewport(
  cssWidth: number,
  cssHeight: number,
  dpr: number,
): IsoViewport {
  const safeW = Math.max(1, cssWidth);
  const safeH = Math.max(1, cssHeight);
  const safeDpr = Math.max(1, dpr || 1);

  const hMargin = Math.max(16, safeW * 0.025);
  const vMargin = Math.max(10, safeH * 0.02);

  const maxTileWByWidth = (safeW - hMargin) / GRID_SIZE;
  const maxTileWByHeight = (safeH - vMargin) / 5.35;

  let tileW = Math.floor(Math.min(maxTileWByWidth, maxTileWByHeight, 152));
  tileW = Math.max(22, tileW);
  if (tileW % 2 !== 0) {
    tileW -= 1;
  }

  const tileH = tileW * 0.5;
  const elevationStep = Math.max(4, Math.round(tileH * ELEVATION_STEP_RATIO));
  const tileDepth = Math.max(6, Math.round(tileH * 0.36));

  const headroom = tileH * 1.45;
  const boardSpan = GRID_SIZE * tileH + tileDepth + elevationStep;
  const footroom = tileH * 0.35;
  const totalHeight = headroom + boardSpan + footroom;
  const topY = (safeH - totalHeight) * 0.5;

  const originX = safeW * 0.5;
  const originY = topY + headroom + tileH * 0.5;

  return {
    originX,
    originY,
    tileW,
    tileH,
    tileDepth,
    elevationStep,
    width: safeW,
    height: safeH,
    dpr: safeDpr,
  };
}

/**
 * Projects a grid coordinate to the top-diamond center in CSS pixels.
 */
export function gridToScreen(
  coord: Coord,
  vp: IsoViewport,
  elevation = 0,
): ScreenPoint {
  const halfW = vp.tileW * 0.5;
  const halfH = vp.tileH * 0.5;
  const step = getElevationStep(vp);
  return {
    x: vp.originX + (coord.x - coord.y) * halfW,
    y: vp.originY + (coord.x + coord.y) * halfH - elevation * step,
  };
}

/**
 * Inverse isometric projection with exact diamond containment check.
 * When `tiles` is provided, tests tiles front-to-back (`x + y` descending)
 * against each tile's elevated top diamond (`tile.height`).
 */
export function screenToGrid(
  cssX: number,
  cssY: number,
  vp: IsoViewport,
  tiles?: TileState[][],
): Coord | null {
  const halfW = vp.tileW * 0.5;
  const halfH = vp.tileH * 0.5;
  if (halfW <= 0 || halfH <= 0) return null;

  if (tiles && tiles.length > 0) {
    const rows = tiles.length;
    const cols = tiles[0]?.length ?? 0;
    const maxDepth = rows + cols - 2;
    for (let d = maxDepth; d >= 0; d--) {
      for (let y = 0; y < rows; y++) {
        const x = d - y;
        if (x < 0 || x >= cols) continue;
        const tile = tiles[y]?.[x];
        if (!tile) continue;
        const center = gridToScreen({ x, y }, vp, tile.height);
        const nx = Math.abs(cssX - center.x) / halfW;
        const ny = Math.abs(cssY - center.y) / halfH;
        if (nx + ny <= 1.001) {
          return { x, y };
        }
      }
    }
    return null;
  }

  const dx = cssX - vp.originX;
  const dy = cssY - vp.originY;

  const a = dx / halfW;
  const b = dy / halfH;
  const gx = (a + b) * 0.5;
  const gy = (b - a) * 0.5;

  const ix = Math.round(gx);
  const iy = Math.round(gy);
  if (ix < 0 || ix >= GRID_SIZE || iy < 0 || iy >= GRID_SIZE) {
    return null;
  }

  const center = gridToScreen({ x: ix, y: iy }, vp, 0);
  const nx = Math.abs(cssX - center.x) / halfW;
  const ny = Math.abs(cssY - center.y) / halfH;
  if (nx + ny <= 1.001) {
    return { x: ix, y: iy };
  }
  return null;
}

/**
 * Returns the 4 diamond corner points [top, right, bottom, left] around a screen center.
 */
export function getDiamondVertices(
  center: ScreenPoint,
  vp: IsoViewport,
  insetRatio = 0,
): [ScreenPoint, ScreenPoint, ScreenPoint, ScreenPoint] {
  const scale = 1 - insetRatio;
  const hw = vp.tileW * 0.5 * scale;
  const hh = vp.tileH * 0.5 * scale;
  return [
    { x: center.x, y: center.y - hh },
    { x: center.x + hw, y: center.y },
    { x: center.x, y: center.y + hh },
    { x: center.x - hw, y: center.y },
  ];
}
