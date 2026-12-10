import { BIOMES } from '../data/biomes.ts';
import type {
  AnimationEvent,
  BattleState,
  BiomeDef,
  Coord,
  Direction,
  EnemyIntent,
  GoreDecal,
  PreviewDiff,
  ReachableTileInfo,
  TileState,
  Unit,
  UnitDelta,
} from '../engine/types.ts';
import {
  computeViewport,
  getDiamondVertices,
  gridToScreen,
  screenToGrid,
  type IsoViewport,
  type ScreenPoint,
} from './iso.ts';
import {
  drawCorpseNode,
  drawGoreDecal,
  drawIsoTile,
  drawSoulAnchor,
  drawSpawnRift,
  drawTagPill,
  drawTileProp,
  drawUnit,
  type TileHighlight,
} from './sprites.ts';
import { VfxManager } from './vfx.ts';

export interface InteractionState {
  selectedUnitId: string | null;
  reachableTiles: Coord[];
  reachableInfos?: ReachableTileInfo[];
  rangeTiles?: Coord[];
  targetableTiles: Coord[];
  activeActionLabel: string | null;
  hoveredTile: Coord | null;
  spotlightEnemyId?: string | null;
  preview: PreviewDiff | null;
}

const FALLBACK_PALETTE: BiomeDef['palette'] = {
  floorTop: '#241e22',
  floorSide: '#120f13',
  accent: '#c89b4b',
  fog: '#070608',
  skyTop: '#050406',
  skyBottom: '#140e12',
  chasm: '#040306',
  hazard: '#991b1b',
};

function coordKey(c: Coord): string {
  return `${c.x},${c.y}`;
}

function coordEq(a: Coord | null, b: Coord | null): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return a.x === b.x && a.y === b.y;
}

function directionOffset(dir: Direction): Coord {
  switch (dir) {
    case 'N':
      return { x: 0, y: -1 };
    case 'S':
      return { x: 0, y: 1 };
    case 'E':
      return { x: 1, y: 0 };
    case 'W':
      return { x: -1, y: 0 };
  }
}

function tileHeightAt(state: BattleState, pos: Coord): number {
  const rows = state.tiles.length;
  const cols = state.tiles[0]?.length ?? 0;
  if (rows === 0 || cols === 0) return 0;
  const gx = Math.max(0, Math.min(cols - 1, Math.round(pos.x)));
  const gy = Math.max(0, Math.min(rows - 1, Math.round(pos.y)));
  return state.tiles[gy]?.[gx]?.height ?? 0;
}

export class BattleRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D | null;
  private onTileHover: (coord: Coord | null) => void;
  private onTileClick: (coord: Coord) => void;

  private state: BattleState | null = null;
  private cachedUnitsById = new Map<string, Unit>();
  private interaction: InteractionState = {
    selectedUnitId: null,
    reachableTiles: [],
    targetableTiles: [],
    activeActionLabel: null,
    hoveredTile: null,
    preview: null,
  };

  private vp: IsoViewport;
  private vfx = new VfxManager();
  private rafId: number | null = null;
  private running = false;
  private destroyed = false;
  private lastTimestamp = 0;
  private elapsedTime = 0;
  private lastReportedHover: Coord | null = null;

  private resizeObserver: ResizeObserver | null = null;
  private handleMouseMoveBound: (e: MouseEvent) => void;
  private handleMouseLeaveBound: () => void;
  private handleClickBound: (e: MouseEvent) => void;

  constructor(
    canvas: HTMLCanvasElement,
    onTileHover: (coord: Coord | null) => void,
    onTileClick: (coord: Coord) => void,
  ) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onTileHover = onTileHover;
    this.onTileClick = onTileClick;

    this.vp = computeViewport(800, 600, 1);
    this.syncCanvasSize();

    this.handleMouseMoveBound = this.onMouseMove.bind(this);
    this.handleMouseLeaveBound = this.onMouseLeave.bind(this);
    this.handleClickBound = this.onClick.bind(this);

    this.canvas.addEventListener('mousemove', this.handleMouseMoveBound);
    this.canvas.addEventListener('mouseleave', this.handleMouseLeaveBound);
    this.canvas.addEventListener('click', this.handleClickBound);

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        this.syncCanvasSize();
      });
      this.resizeObserver.observe(this.canvas);
    }
  }

  setState(state: BattleState): void {
    if (this.state) {
      for (const u of this.state.units) {
        this.cachedUnitsById.set(u.id, u);
      }
    }
    this.state = state;
    for (const u of state.units) {
      this.cachedUnitsById.set(u.id, u);
    }
  }

  setInteractionState(opts: InteractionState): void {
    this.interaction = opts;
  }

  setSpeedMultiplier(mult: 1 | 2): void {
    this.vfx.setSpeedMultiplier(mult);
  }

  enqueueEvents(events: AnimationEvent[]): Promise<void> {
    if (this.destroyed || !this.running) {
      return Promise.resolve();
    }
    return this.vfx.enqueue(events);
  }

  start(): void {
    if (this.destroyed || this.running) return;
    this.running = true;
    this.lastTimestamp =
      typeof performance !== 'undefined' ? performance.now() : Date.now();

    const tick = (now: number) => {
      if (!this.running || this.destroyed) return;
      const rawDt = Math.max(0, (now - this.lastTimestamp) / 1000);
      this.lastTimestamp = now;
      const clampedDt = Math.min(rawDt, 0.05);
      this.elapsedTime += clampedDt;

      this.vfx.update(clampedDt);
      this.renderFrame();

      this.rafId = requestAnimationFrame(tick);
    };

    this.rafId = requestAnimationFrame(tick);
  }

  destroy(): void {
    this.destroyed = true;
    this.running = false;
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    this.canvas.removeEventListener('mousemove', this.handleMouseMoveBound);
    this.canvas.removeEventListener('mouseleave', this.handleMouseLeaveBound);
    this.canvas.removeEventListener('click', this.handleClickBound);
    this.vfx.flushAndResolveAll();
  }

  // --------------------------------------------------------------------------
  // Sizing & Multi-Elevation Pointer Mapping
  // --------------------------------------------------------------------------

  private syncCanvasSize(): void {
    const dpr =
      typeof window !== 'undefined'
        ? Math.min(window.devicePixelRatio || 1, 2.5)
        : 1;
    const rect = this.canvas.getBoundingClientRect
      ? this.canvas.getBoundingClientRect()
      : { width: 0, height: 0 };
    const cssWidth = Math.max(
      1,
      this.canvas.clientWidth || rect.width || this.canvas.width || 800,
    );
    const cssHeight = Math.max(
      1,
      this.canvas.clientHeight || rect.height || this.canvas.height || 600,
    );

    const targetW = Math.round(cssWidth * dpr);
    const targetH = Math.round(cssHeight * dpr);
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }
    this.vp = computeViewport(cssWidth, cssHeight, dpr);
  }

  private pointerToGrid(e: MouseEvent): Coord | null {
    const rect = this.canvas.getBoundingClientRect();
    const cssX = e.clientX - rect.left;
    const cssY = e.clientY - rect.top;
    return screenToGrid(cssX, cssY, this.vp, this.state?.tiles);
  }

  private onMouseMove(e: MouseEvent): void {
    const coord = this.pointerToGrid(e);
    this.canvas.style.cursor = coord ? 'pointer' : 'default';
    if (!coordEq(coord, this.lastReportedHover)) {
      this.lastReportedHover = coord;
      this.onTileHover(coord);
    }
  }

  private onMouseLeave(): void {
    this.canvas.style.cursor = 'default';
    if (this.lastReportedHover !== null) {
      this.lastReportedHover = null;
      this.onTileHover(null);
    }
  }

  private onClick(e: MouseEvent): void {
    const coord = this.pointerToGrid(e);
    if (coord) {
      this.onTileClick(coord);
    }
  }

  // --------------------------------------------------------------------------
  // Frame Render Pipeline
  // --------------------------------------------------------------------------

  private renderFrame(): void {
    const ctx = this.ctx;
    if (!ctx) return;

    const vp = this.vp;
    ctx.save();
    ctx.setTransform(vp.dpr, 0, 0, vp.dpr, 0, 0);

    const state = this.state;
    const palette =
      (state ? BIOMES[state.biomeId]?.palette : undefined) ?? FALLBACK_PALETTE;

    // Deep dark crypt background & vignette
    const bgGrad = ctx.createLinearGradient(0, 0, 0, vp.height);
    bgGrad.addColorStop(0, palette.skyTop);
    bgGrad.addColorStop(1, palette.skyBottom);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, vp.width, vp.height);

    const boardCenter = gridToScreen({ x: 4, y: 4 }, vp, 1);
    const ambient = ctx.createRadialGradient(
      boardCenter.x,
      boardCenter.y,
      vp.tileW * 0.8,
      boardCenter.x,
      boardCenter.y,
      vp.tileW * 6.2,
    );
    ambient.addColorStop(0, 'rgba(185, 28, 28, 0.04)');
    ambient.addColorStop(0.55, 'rgba(0, 0, 0, 0)');
    ambient.addColorStop(1, 'rgba(3, 2, 4, 0.72)');
    ctx.fillStyle = ambient;
    ctx.fillRect(0, 0, vp.width, vp.height);

    this.renderCryptPerimeter(ctx, vp, palette);

    if (!state) {
      ctx.restore();
      return;
    }

    // Apply subtle screen shake
    const shake = this.vfx.getScreenShakeOffset();
    ctx.translate(shake.x, shake.y);

    // Precompute highlight sets & preview maps
    const reachableSet = new Set(this.interaction.reachableTiles.map(coordKey));
    const reachableInfoMap = new Map<string, ReachableTileInfo>();
    if (this.interaction.reachableInfos) {
      for (const info of this.interaction.reachableInfos) {
        reachableInfoMap.set(coordKey(info.pos), info);
      }
    }
    const rangeSet = new Set(
      (this.interaction.rangeTiles ?? []).map(coordKey),
    );
    const targetableSet = new Set(this.interaction.targetableTiles.map(coordKey));
    const hoveredTile = this.interaction.hoveredTile;
    const hoveredKey = hoveredTile ? coordKey(hoveredTile) : null;

    const preview = this.interaction.preview;
    const affectedSet = new Set(
      preview ? preview.affectedTiles.map(coordKey) : [],
    );
    const chainSet = new Set(
      preview ? preview.chainDetonationTiles.map(coordKey) : [],
    );
    const unitDeltaMap = new Map<string, UnitDelta>();
    if (preview) {
      for (const ud of preview.unitDeltas) {
        unitDeltaMap.set(ud.unitId, ud);
      }
    }

    const livingUnitIds = new Set<string>();
    for (const u of state.units) {
      if (u.hp > 0) livingUnitIds.add(u.id);
    }

    const hoveredEnemyId = hoveredTile
      ? state.units.find(
          (u) =>
            u.team === 'enemy' &&
            u.hp > 0 &&
            coordEq(u.pos, hoveredTile),
        )?.id ?? null
      : null;
    const activeSpotlightId =
      this.interaction.spotlightEnemyId ?? hoveredEnemyId;

    const dangerSet = new Set<string>();
    const spotlightDangerSet = new Set<string>();
    for (const intent of state.intents) {
      if (!livingUnitIds.has(intent.unitId)) continue;
      const ud = unitDeltaMap.get(intent.unitId);
      if (!ud?.intentInterrupted) {
        for (const c of intent.affectedTiles) {
          const ck = coordKey(c);
          dangerSet.add(ck);
          if (activeSpotlightId && intent.unitId === activeSpotlightId) {
            spotlightDangerSet.add(ck);
          }
        }
      }
    }

    const selectedUnit = this.interaction.selectedUnitId
      ? state.units.find(
          (u) => u.id === this.interaction.selectedUnitId && u.hp > 0,
        )
      : undefined;
    const selectedPosKey = selectedUnit ? coordKey(selectedUnit.pos) : null;

    // Group persistent gore decals by tile coordinate for clean occlusion
    const decalsByTile = new Map<string, GoreDecal[]>();
    if (state.goreDecals) {
      for (const decal of state.goreDecals) {
        const dk = coordKey(decal.pos);
        let list = decalsByTile.get(dk);
        if (!list) {
          list = [];
          decalsByTile.set(dk, list);
        }
        list.push(decal);
      }
    }

    // 1. Depth-sorted multi-elevation tiles + persistent gore decals
    const flatTiles: TileState[] = [];
    for (let y = 0; y < state.tiles.length; y++) {
      for (let x = 0; x < state.tiles[y].length; x++) {
        flatTiles.push(state.tiles[y][x]);
      }
    }
    flatTiles.sort((a, b) => a.x + a.y - (b.x + b.y) || a.x - b.x);

    for (const tile of flatTiles) {
      const k = `${tile.x},${tile.y}`;
      const rInfo = reachableInfoMap.get(k);
      const isReachable = !!rInfo || reachableSet.has(k);
      const isTargetable = targetableSet.has(k);
      const isDanger = dangerSet.has(k);
      const isSpotlightDanger = spotlightDangerSet.has(k);
      const hl: TileHighlight = {
        reachable: isReachable,
        reachableAp: rInfo?.apRemaining,
        rangeHighlight: rangeSet.has(k) && !isTargetable && !isReachable,
        targetable: isTargetable,
        hovered: hoveredKey === k,
        affected: affectedSet.has(k),
        chainDetonation: chainSet.has(k),
        danger: isDanger,
        dangerDimmed:
          isDanger && activeSpotlightId !== null && !isSpotlightDanger,
        selected: selectedPosKey === k,
      };
      const center = gridToScreen(tile, vp, tile.height);
      drawIsoTile(
        ctx,
        tile,
        center,
        vp,
        palette,
        this.elapsedTime,
        hl,
        false,
      );

      // Draw gore decals accurately on this tile's elevated top surface
      if (tile.type !== 'chasm') {
        const decals = decalsByTile.get(k);
        if (decals) {
          for (const decal of decals) {
            drawGoreDecal(ctx, decal, center, vp);
          }
        }
      }
    }

    // 2. Depth-sorted Spawn Rifts
    const sortedRifts = [...state.rifts].sort(
      (a, b) => a.pos.x + a.pos.y - (b.pos.x + b.pos.y),
    );
    for (const rift of sortedRifts) {
      const center = gridToScreen(rift.pos, vp, tileHeightAt(state, rift.pos));
      drawSpawnRift(ctx, rift, center, vp, this.elapsedTime);
    }

    // 3. Depth-sorted Corpses + Preview corpse markers
    const sortedCorpses = [...state.corpses].sort(
      (a, b) => a.pos.x + a.pos.y - (b.pos.x + b.pos.y),
    );
    const consumedSet = new Set(
      preview ? preview.consumedCorpses.map(coordKey) : [],
    );
    for (const corpse of sortedCorpses) {
      const center = gridToScreen(
        corpse.pos,
        vp,
        tileHeightAt(state, corpse.pos),
      );
      drawCorpseNode(ctx, corpse, center, vp, this.elapsedTime);
      if (consumedSet.has(coordKey(corpse.pos))) {
        this.drawCorpseConsumeMarker(ctx, center, vp);
      }
    }
    if (preview && preview.newCorpses.length > 0) {
      for (const nc of preview.newCorpses) {
        const center = gridToScreen(nc, vp, tileHeightAt(state, nc));
        drawTagPill(
          ctx,
          center.x,
          center.y - 4,
          '+CORPSE',
          '#1f1612',
          '#c89b4b',
          '#efe8d8',
        );
      }
    }

    // 4. Depth-sorted Tall Props + Soul Anchors + Units
    type RenderItem =
      | { kind: 'prop'; depth: number; order: number; tile: TileState }
      | { kind: 'anchor'; depth: number; order: number; idx: number }
      | {
          kind: 'unit';
          depth: number;
          order: number;
          unit: Unit;
          drawPos: Coord;
          override?: ReturnType<VfxManager['getUnitVisualState']>;
        };

    const items: RenderItem[] = [];

    for (const tile of flatTiles) {
      if (
        tile.type === 'brazier' ||
        tile.type === 'grave' ||
        tile.type === 'pillar'
      ) {
        items.push({
          kind: 'prop',
          depth: tile.x + tile.y,
          order: 0,
          tile,
        });
      }
    }

    for (let i = 0; i < state.anchors.length; i++) {
      const anchor = state.anchors[i];
      items.push({
        kind: 'anchor',
        depth: anchor.pos.x + anchor.pos.y,
        order: 1,
        idx: i,
      });
    }

    const activeUnitIds = new Set<string>();
    for (const unit of state.units) {
      if (unit.hp <= 0) continue;
      activeUnitIds.add(unit.id);
      const vis = this.vfx.getUnitVisualState(unit.id);
      const drawPos = vis?.pos ?? unit.pos;
      items.push({
        kind: 'unit',
        depth: drawPos.x + drawPos.y,
        order: 2,
        unit,
        drawPos,
        override: vis,
      });
    }

    const fallingGhost = this.vfx.getActiveFallingUnit();
    if (fallingGhost && !activeUnitIds.has(fallingGhost.unitId)) {
      const ghostUnit = this.cachedUnitsById.get(fallingGhost.unitId);
      if (ghostUnit) {
        const vis = this.vfx.getUnitVisualState(ghostUnit.id);
        items.push({
          kind: 'unit',
          depth: fallingGhost.pos.x + fallingGhost.pos.y,
          order: 2,
          unit: ghostUnit,
          drawPos: vis?.pos ?? fallingGhost.pos,
          override: vis,
        });
      }
    }

    items.sort((a, b) => a.depth - b.depth || a.order - b.order);

    const anchorDeltaMap = new Map<string, number>();
    if (preview) {
      for (const ad of preview.anchorDeltas) {
        anchorDeltaMap.set(ad.anchorId, ad.hpDelta);
      }
    }

    for (const item of items) {
      if (item.kind === 'prop') {
        const center = gridToScreen(item.tile, vp, item.tile.height);
        drawTileProp(ctx, item.tile, center, vp, palette, this.elapsedTime);
      } else if (item.kind === 'anchor') {
        const anchor = state.anchors[item.idx];
        const center = gridToScreen(
          anchor.pos,
          vp,
          tileHeightAt(state, anchor.pos),
        );
        drawSoulAnchor(ctx, anchor, center, vp, this.elapsedTime);
        const aDelta = anchorDeltaMap.get(anchor.id);
        if (aDelta && aDelta !== 0) {
          drawTagPill(
            ctx,
            center.x,
            center.y - vp.tileW * 1.05,
            `${aDelta > 0 ? '+' : ''}${aDelta} ANCHOR`,
            '#2b090b',
            '#dc2626',
            '#efe8d8',
          );
        }
      } else {
        const { unit, drawPos, override } = item;
        const center = gridToScreen(
          drawPos,
          vp,
          tileHeightAt(state, drawPos),
        );
        drawUnit(
          ctx,
          unit,
          center,
          vp,
          this.elapsedTime,
          unit.id === this.interaction.selectedUnitId,
          unitDeltaMap.get(unit.id),
          override?.override,
        );
      }
    }

    // 5. Flickering radial torchlight pools around Braziers & Soul Anchors
    this.renderTorchlightPools(ctx, state, flatTiles, vp);

    // 5.5 Dashed AoW4 Move Path Preview along hovered ReachableTileInfo
    if (selectedUnit && hoveredKey) {
      const hoveredReach = reachableInfoMap.get(hoveredKey);
      if (hoveredReach && hoveredReach.path.length > 0) {
        this.renderMovePathPreview(ctx, state, vp, selectedUnit.pos, hoveredReach);
      }
    }

    // 6. Telegraphed Enemy Intents (with Enemy Intent Spotlight)
    this.renderEnemyIntents(ctx, state, vp, unitDeltaMap, activeSpotlightId);

    // 7. Live PreviewDiff Overlays (push vectors, high ground, chain rings)
    if (preview) {
      this.renderPreviewOverlays(ctx, state, vp, preview);
    }

    // 8. Visceral VFX particles, gibs, floating combat text & banners
    this.vfx.render(ctx, vp, state.tiles);

    // 9. Pulsing crimson heartbeat vignette when Phylactery Integrity <= 3
    if (state.phylacteryIntegrity <= 3 && state.phylacteryIntegrity > 0) {
      this.renderHeartbeatVignette(ctx, vp);
    }

    ctx.restore();
  }

  // --------------------------------------------------------------------------
  // Torchlight & Low-Phylactery Heartbeat Vignette
  // --------------------------------------------------------------------------

  private renderCryptPerimeter(
    ctx: CanvasRenderingContext2D,
    vp: IsoViewport,
    palette: BiomeDef['palette'],
  ): void {
    const w = vp.width;
    const h = vp.height;
    ctx.save();

    // Subtle biome-tinted distant silhouette pillars flanking left & right edges
    const pillarPositions = [0.05, 0.14, 0.86, 0.95];
    for (let i = 0; i < pillarPositions.length; i++) {
      const px = w * pillarPositions[i];
      const pw = Math.max(18, w * (i === 0 || i === 3 ? 0.045 : 0.032));
      ctx.fillStyle = i === 0 || i === 3 ? 'rgba(10, 8, 12, 0.72)' : 'rgba(14, 11, 16, 0.52)';
      ctx.fillRect(px - pw * 0.5, 0, pw, h);
      ctx.strokeStyle = 'rgba(124, 92, 39, 0.08)';
      ctx.lineWidth = 1;
      ctx.strokeRect(px - pw * 0.5, 0, pw, h);
    }

    // Shadowed pointed gothic archways along the top vault
    const archCount = 3;
    const archSpan = w / archCount;
    ctx.strokeStyle = 'rgba(124, 92, 39, 0.1)';
    ctx.lineWidth = 2;
    ctx.fillStyle = 'rgba(5, 4, 7, 0.48)';
    for (let i = 0; i < archCount; i++) {
      const x0 = i * archSpan;
      const xm = x0 + archSpan * 0.5;
      const x1 = x0 + archSpan;
      ctx.beginPath();
      ctx.moveTo(x0, 0);
      ctx.lineTo(x0, h * 0.16);
      ctx.quadraticCurveTo(x0 + archSpan * 0.15, h * 0.05, xm, h * 0.02);
      ctx.quadraticCurveTo(x1 - archSpan * 0.15, h * 0.05, x1, h * 0.16);
      ctx.lineTo(x1, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Subtle wall-sconce torch glow in the upper & lower corners
    const flicker = 0.86 + 0.14 * Math.sin(this.elapsedTime * 7.5);
    const sconces: Array<[number, number]> = [
      [w * 0.09, h * 0.2],
      [w * 0.91, h * 0.2],
      [w * 0.07, h * 0.78],
      [w * 0.93, h * 0.78],
    ];
    for (let i = 0; i < sconces.length; i++) {
      const [sx, sy] = sconces[i];
      const rad = Math.max(70, Math.min(w, h) * 0.22) * flicker;
      const g = ctx.createRadialGradient(sx, sy, 2, sx, sy, rad);
      g.addColorStop(0, 'rgba(234, 88, 12, 0.11)');
      g.addColorStop(0.45, 'rgba(153, 27, 27, 0.05)');
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(sx, sy, rad, 0, Math.PI * 2);
      ctx.fill();

      // Tiny distant ember sconce core
      ctx.fillStyle = 'rgba(245, 158, 11, 0.35)';
      ctx.fillRect(Math.round(sx) - 1, Math.round(sy) - 2, 3, 4);
    }

    // Subtle biome fog band at bottom horizon
    const fogGrad = ctx.createLinearGradient(0, h * 0.72, 0, h);
    fogGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    fogGrad.addColorStop(1, palette.fog || 'rgba(7, 6, 8, 0.55)');
    ctx.globalAlpha = 0.45;
    ctx.fillStyle = fogGrad;
    ctx.fillRect(0, h * 0.72, w, h * 0.28);

    ctx.restore();
  }

  private renderTorchlightPools(
    ctx: CanvasRenderingContext2D,
    state: BattleState,
    flatTiles: TileState[],
    vp: IsoViewport,
  ): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    for (const tile of flatTiles) {
      if (tile.type !== 'brazier') continue;
      const flicker =
        0.85 +
        0.15 * Math.sin(this.elapsedTime * 11 + tile.x * 2.1 + tile.y * 1.7);
      const c = gridToScreen(tile, vp, tile.height);
      const r = vp.tileW * 1.45 * flicker;
      const grad = ctx.createRadialGradient(
        c.x,
        c.y - vp.tileH * 0.25,
        2,
        c.x,
        c.y,
        r,
      );
      grad.addColorStop(0, 'rgba(234, 88, 12, 0.16)');
      grad.addColorStop(0.45, 'rgba(185, 28, 28, 0.08)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(c.x, c.y, r, r * 0.65, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const anchor of state.anchors) {
      if (anchor.hp <= 0) continue;
      const pulse =
        0.88 + 0.12 * Math.sin(this.elapsedTime * 3.6 + anchor.pos.x);
      const c = gridToScreen(
        anchor.pos,
        vp,
        tileHeightAt(state, anchor.pos),
      );
      const r = vp.tileW * 1.15 * pulse;
      const grad = ctx.createRadialGradient(
        c.x,
        c.y - vp.tileH * 0.35,
        2,
        c.x,
        c.y,
        r,
      );
      grad.addColorStop(0, 'rgba(125, 211, 252, 0.12)');
      grad.addColorStop(0.55, 'rgba(30, 58, 95, 0.08)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(c.x, c.y, r, r * 0.65, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private renderHeartbeatVignette(
    ctx: CanvasRenderingContext2D,
    vp: IsoViewport,
  ): void {
    // Double-beat lub-dub pulse
    const cycle = (this.elapsedTime * 1.3) % 1;
    const beat1 = Math.exp(-Math.pow((cycle - 0.15) * 14, 2));
    const beat2 = Math.exp(-Math.pow((cycle - 0.34) * 16, 2)) * 0.72;
    const pulse = Math.max(beat1, beat2);
    const edgeAlpha = 0.22 + pulse * 0.26;

    ctx.save();
    const grad = ctx.createRadialGradient(
      vp.width * 0.5,
      vp.height * 0.5,
      Math.min(vp.width, vp.height) * 0.32,
      vp.width * 0.5,
      vp.height * 0.5,
      Math.max(vp.width, vp.height) * 0.72,
    );
    grad.addColorStop(0, 'rgba(0, 0, 0, 0)');
    grad.addColorStop(0.68, `rgba(127, 29, 29, ${edgeAlpha * 0.45})`);
    grad.addColorStop(1, `rgba(153, 27, 27, ${edgeAlpha})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, vp.width, vp.height);
    ctx.restore();
  }

  // --------------------------------------------------------------------------
  // Telegraphed Enemy Intents
  // --------------------------------------------------------------------------

  private renderMovePathPreview(
    ctx: CanvasRenderingContext2D,
    state: BattleState,
    vp: IsoViewport,
    startCoord: Coord,
    info: ReachableTileInfo,
  ): void {
    const color =
      info.apRemaining >= 2
        ? '#4ade80'
        : info.apRemaining === 1
          ? '#f59e0b'
          : '#ea580c';

    const points: ScreenPoint[] = [];
    const first = info.path[0];
    if (!first || !coordEq(first, startCoord)) {
      points.push(
        gridToScreen(startCoord, vp, tileHeightAt(state, startCoord) + 0.12),
      );
    }
    for (const c of info.path) {
      points.push(gridToScreen(c, vp, tileHeightAt(state, c) + 0.12));
    }
    if (points.length < 2) return;

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);
    for (let i = 1; i < points.length; i++) {
      ctx.lineTo(points[i].x, points[i].y);
    }
    ctx.setLineDash([5, 4]);
    ctx.lineDashOffset = -this.elapsedTime * 22;
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.4;
    ctx.stroke();
    ctx.setLineDash([]);

    // Step dots at intermediate path tiles
    for (let i = 1; i < points.length - 1; i++) {
      ctx.beginPath();
      ctx.arc(points[i].x, points[i].y, 2.8, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    }

    // Destination ring + floating AP remaining pill
    const endPt = points[points.length - 1];
    ctx.beginPath();
    ctx.arc(endPt.x, endPt.y, 4.2, 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.strokeStyle = '#070508';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    drawTagPill(
      ctx,
      endPt.x,
      endPt.y - vp.tileH * 0.45,
      `${info.apRemaining} AP LEFT`,
      '#121013',
      color,
      '#efe8d8',
    );
    ctx.restore();
  }

  private renderEnemyIntents(
    ctx: CanvasRenderingContext2D,
    state: BattleState,
    vp: IsoViewport,
    unitDeltaMap: Map<string, UnitDelta>,
    activeSpotlightId: string | null = null,
  ): void {
    const unitById = new Map<string, Unit>();
    for (const u of state.units) {
      if (u.hp > 0) {
        unitById.set(u.id, u);
      }
    }

    const sortedIntents = [...state.intents].sort(
      (a, b) => a.orderIndex - b.orderIndex,
    );

    for (const intent of sortedIntents) {
      const attacker = unitById.get(intent.unitId);
      if (!attacker || attacker.hp <= 0) continue;

      const isSpotlighted =
        activeSpotlightId !== null && intent.unitId === activeSpotlightId;
      const isDimmed =
        activeSpotlightId !== null && intent.unitId !== activeSpotlightId;

      const delta = unitDeltaMap.get(intent.unitId);
      const interrupted = !!delta?.intentInterrupted;
      const redirected = !!delta?.intentRedirected;

      const originCoord = delta?.newPos ?? attacker.pos;
      const isAirborne =
        attacker.flying && !attacker.statuses.some((s) => s.type === 'grounded');
      const originElev =
        tileHeightAt(state, originCoord) + (isAirborne ? 1.55 : 0.85);
      const targetElev = tileHeightAt(state, intent.targetPos) + 0.35;
      const startPt = gridToScreen(originCoord, vp, originElev);
      const targetPt = gridToScreen(intent.targetPos, vp, targetElev);

      const primaryColor = interrupted
        ? 'rgba(120, 113, 108, 0.45)'
        : redirected
          ? '#c89b4b'
          : intent.kind === 'buff' || intent.kind === 'summon'
            ? '#c89b4b'
            : isSpotlighted
              ? '#ef4444'
              : '#b91c1c';

      ctx.save();
      if (isDimmed) {
        ctx.globalAlpha = 0.18;
      }

      if (
        originCoord.x !== intent.targetPos.x ||
        originCoord.y !== intent.targetPos.y
      ) {
        ctx.beginPath();
        ctx.setLineDash([6, 4]);
        ctx.lineDashOffset = -this.elapsedTime * 26;
        ctx.strokeStyle = primaryColor;
        ctx.lineWidth = interrupted ? 1.4 : isSpotlighted ? 2.8 : 2.1;

        if (intent.kind === 'lob' || intent.kind === 'summon') {
          const ctrlX = (startPt.x + targetPt.x) * 0.5;
          const ctrlY = Math.min(startPt.y, targetPt.y) - vp.tileH * 1.4;
          ctx.moveTo(startPt.x, startPt.y);
          ctx.quadraticCurveTo(ctrlX, ctrlY, targetPt.x, targetPt.y);
        } else {
          ctx.moveTo(startPt.x, startPt.y);
          ctx.lineTo(targetPt.x, targetPt.y);
        }
        ctx.stroke();
        ctx.setLineDash([]);

        this.drawArrowHead(ctx, startPt, targetPt, primaryColor, 7);
      }

      if (!interrupted && (intent.pushDir || intent.pull)) {
        for (const tileCoord of intent.affectedTiles) {
          const e = tileHeightAt(state, tileCoord) + 0.1;
          const fromPt = gridToScreen(tileCoord, vp, e);
          let toCoord: Coord;
          if (intent.pushDir) {
            const off = directionOffset(intent.pushDir);
            toCoord = { x: tileCoord.x + off.x, y: tileCoord.y + off.y };
          } else {
            const dx = Math.sign(originCoord.x - tileCoord.x);
            const dy = Math.sign(originCoord.y - tileCoord.y);
            toCoord = { x: tileCoord.x + dx, y: tileCoord.y + dy };
          }
          const toPt = gridToScreen(toCoord, vp, e);
          const midPt = {
            x: fromPt.x + (toPt.x - fromPt.x) * 0.48,
            y: fromPt.y + (toPt.y - fromPt.y) * 0.48,
          };
          ctx.beginPath();
          ctx.moveTo(fromPt.x, fromPt.y);
          ctx.lineTo(midPt.x, midPt.y);
          ctx.strokeStyle = '#c89b4b';
          ctx.lineWidth = 2;
          ctx.stroke();
          this.drawArrowHead(ctx, fromPt, midPt, '#c89b4b', 6);
        }
      }

      // Iron-rimmed circular order seal (1, 2, 3...)
      this.drawOrderBadge(
        ctx,
        startPt.x + vp.tileW * 0.16,
        startPt.y - vp.tileH * 0.55,
        intent,
        interrupted,
        redirected,
      );

      ctx.restore();
    }
  }

  private drawOrderBadge(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    intent: EnemyIntent,
    interrupted: boolean,
    redirected: boolean,
  ): void {
    const r = 9.5;
    ctx.save();
    // Outer iron rim
    ctx.beginPath();
    ctx.arc(x, y, r + 1.5, 0, Math.PI * 2);
    ctx.fillStyle = '#070508';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = interrupted
      ? '#18141c'
      : redirected
        ? '#3d280c'
        : '#450a0a';
    ctx.fill();
    ctx.strokeStyle = interrupted
      ? '#52525b'
      : redirected
        ? '#c89b4b'
        : '#9e9dae';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = interrupted ? '#71717a' : '#efe8d8';
    ctx.font = '800 10px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(intent.orderIndex), x, y + 0.5);

    if (interrupted) {
      ctx.strokeStyle = '#c89b4b';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(x - r, y - r);
      ctx.lineTo(x + r, y + r);
      ctx.moveTo(x + r, y - r);
      ctx.lineTo(x - r, y + r);
      ctx.stroke();
    } else if (redirected) {
      ctx.beginPath();
      ctx.arc(x + r * 0.85, y - r * 0.75, 4.5, 0, Math.PI * 2);
      ctx.fillStyle = '#c89b4b';
      ctx.fill();
    }
    ctx.restore();
  }

  // --------------------------------------------------------------------------
  // Live PreviewDiff Overlays
  // --------------------------------------------------------------------------

  private renderPreviewOverlays(
    ctx: CanvasRenderingContext2D,
    state: BattleState,
    vp: IsoViewport,
    preview: PreviewDiff,
  ): void {
    ctx.save();

    // 1. Knockback / Pull Trajectory Arrows
    for (const vec of preview.pushVectors) {
      const fromPt = gridToScreen(
        vec.from,
        vp,
        tileHeightAt(state, vec.from) + 0.45,
      );
      const toPt = gridToScreen(
        vec.to,
        vp,
        tileHeightAt(state, vec.to) + 0.45,
      );
      const color = vec.chasm
        ? '#9333ea'
        : vec.bumped
          ? '#c89b4b'
          : '#e6decb';

      ctx.beginPath();
      ctx.moveTo(fromPt.x, fromPt.y);
      ctx.lineTo(toPt.x, toPt.y);
      ctx.strokeStyle = color;
      ctx.lineWidth = 2.8;
      ctx.stroke();

      this.drawArrowHead(ctx, fromPt, toPt, color, 8);

      if (vec.bumped) {
        drawTagPill(
          ctx,
          toPt.x,
          toPt.y - vp.tileH * 0.45,
          '+1 BUMP',
          '#2b1709',
          '#c89b4b',
          '#efe8d8',
        );
      } else if (vec.chasm) {
        drawTagPill(
          ctx,
          toPt.x,
          toPt.y - vp.tileH * 0.45,
          'ABYSS KILL',
          '#2e1042',
          '#7e22ce',
          '#efe8d8',
        );
      }
    }

    // 2. Unit newPos ghost markers (swaps / leaps)
    for (const ud of preview.unitDeltas) {
      if (!ud.newPos) continue;
      const alreadyDrawn = preview.pushVectors.some((v) =>
        coordEq(v.to, ud.newPos!),
      );
      if (alreadyDrawn) continue;

      const u = state.units.find((unit) => unit.id === ud.unitId && unit.hp > 0);
      if (!u || coordEq(u.pos, ud.newPos)) continue;

      const fromPt = gridToScreen(u.pos, vp, tileHeightAt(state, u.pos) + 0.5);
      const toPt = gridToScreen(
        ud.newPos,
        vp,
        tileHeightAt(state, ud.newPos) + 0.5,
      );
      ctx.beginPath();
      ctx.setLineDash([5, 4]);
      ctx.moveTo(fromPt.x, fromPt.y);
      ctx.quadraticCurveTo(
        (fromPt.x + toPt.x) * 0.5,
        Math.min(fromPt.y, toPt.y) - vp.tileH * 0.85,
        toPt.x,
        toPt.y,
      );
      ctx.strokeStyle = '#c89b4b';
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.setLineDash([]);
      this.drawArrowHead(ctx, fromPt, toPt, '#c89b4b', 7);
    }

    // 3. High Ground bonus indicator when preview summary includes High Ground
    const hasHighGround = preview.summaryLines.some((l) =>
      l.toLowerCase().includes('high ground'),
    );
    if (hasHighGround && this.interaction.hoveredTile) {
      const hPos = this.interaction.hoveredTile;
      const hPt = gridToScreen(hPos, vp, tileHeightAt(state, hPos) + 0.15);
      drawTagPill(
        ctx,
        hPt.x,
        hPt.y + vp.tileH * 0.42,
        '▲ HIGH GROUND +1',
        '#1a1510',
        '#c89b4b',
        '#ebd083',
      );
    }

    // 4. Violet chain-detonation tile rings
    if (preview.chainDetonationTiles.length > 0) {
      const pulse = 0.55 + 0.45 * Math.sin(this.elapsedTime * 7);
      for (const c of preview.chainDetonationTiles) {
        const pt = gridToScreen(c, vp, tileHeightAt(state, c) + 0.05);
        const verts = getDiamondVertices(pt, vp, 0.06);
        ctx.beginPath();
        ctx.moveTo(verts[0].x, verts[0].y);
        for (let i = 1; i < verts.length; i++) {
          ctx.lineTo(verts[i].x, verts[i].y);
        }
        ctx.closePath();
        ctx.strokeStyle = `rgba(147, 51, 234, ${pulse})`;
        ctx.lineWidth = 2.4;
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  private drawCorpseConsumeMarker(
    ctx: CanvasRenderingContext2D,
    center: ScreenPoint,
    vp: IsoViewport,
  ): void {
    const pulse = 0.55 + 0.45 * Math.sin(this.elapsedTime * 6);
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(
      center.x,
      center.y,
      vp.tileW * 0.25,
      vp.tileH * 0.25,
      0,
      0,
      Math.PI * 2,
    );
    ctx.strokeStyle = `rgba(125, 211, 252, ${pulse})`;
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  private drawArrowHead(
    ctx: CanvasRenderingContext2D,
    from: ScreenPoint,
    to: ScreenPoint,
    color: string,
    size: number,
  ): void {
    const angle = Math.atan2(to.y - from.y, to.x - from.x);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(to.x, to.y);
    ctx.lineTo(
      to.x - size * Math.cos(angle - Math.PI / 6),
      to.y - size * Math.sin(angle - Math.PI / 6),
    );
    ctx.lineTo(
      to.x - size * Math.cos(angle + Math.PI / 6),
      to.y - size * Math.sin(angle + Math.PI / 6),
    );
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.restore();
  }
}
