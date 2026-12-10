import type { SoundEngine } from '../audio/synth.ts';
import {
  getConsumableDef,
  getMinionDef,
  getSovereignSpellDef,
  getSpellDef,
} from '../data/index.ts';
import {
  type ActionTargetContext,
  coordEq,
  getActionRangeTiles,
  getAnchorAt,
  getCorpseAt,
  getEffectiveMinionAbilityApCost,
  getEffectiveSovereignManaCost,
  getRaiseSoulCost,
  getReachableTileInfos,
  getUnitAt,
  getValidActionTargets,
  isUnitAirborne,
} from '../engine/board.ts';
import {
  applyAction,
  applyDefenseModeToAllReady,
  applyMove,
  initBattle,
  resetTurn,
  resolveEnemyPhase,
  undoMove,
} from '../engine/combat.ts';
import { simulateActionPreview } from '../engine/preview.ts';
import type {
  AnimationEvent,
  BattleState,
  ConsumableId,
  Coord,
  EnemyIntent,
  MapNode,
  MinionBlueprintId,
  PlayerAction,
  PreviewDiff,
  ReachableTileInfo,
  RunState,
  SovereignSpellId,
  SpellDef,
  TargetDomain,
  Unit,
} from '../engine/types.ts';
import { BattleRenderer } from '../render/renderer.ts';
import type { CodexTab } from './codexModal.ts';
import { createConsumableBeltElement, createSpireTopBar, getConsumableSvg } from './topBar.ts';

export interface BattleScreenCallbacks {
  onVictory: (finalBattleState: BattleState) => void;
  onDefeat: (finalBattleState: BattleState) => void;
  onOpenCodex: (tab?: CodexTab) => void;
  onAbandonRun: () => void;
  onAudioChanged?: () => void;
  onToggleSpeed?: () => 1 | 2;
}

export interface BattleController {
  destroy: () => void;
}

type TargetingMode =
  | null
  | { kind: 'minion_ability'; unitId: string; abilityId: string }
  | { kind: 'spell'; spellId: string; primaryTarget?: Coord }
  | { kind: 'consumable'; slotIndex: number; consumableId: ConsumableId }
  | { kind: 'sovereign'; spellId: SovereignSpellId };

const BLUEPRINT_ORDER: MinionBlueprintId[] = [
  'bone_vanguard',
  'ghoul_reaver',
  'plague_wraith',
  'ossuary_colossus',
  'bone_harpy',
  'chain_revenant',
  'shade_stalker',
];

function renderApPipsHtml(ap: number, maxAp: number): string {
  return Array.from({ length: maxAp }, (_, i) => {
    if (i >= ap) return `<span class="ap-pip"></span>`;
    const cls = ap >= 3 ? 'is-full' : ap === 2 ? 'is-mid' : 'is-low';
    return `<span class="ap-pip ${cls}"></span>`;
  }).join('');
}

function getUnitDomainInfo(u: Unit): { label: string; cls: string } {
  if (isUnitAirborne(u)) {
    return { label: 'AIRBORNE', cls: 'badge-soul' };
  }
  if (u.flying && u.statuses.some((s) => s.type === 'grounded')) {
    return { label: 'GROUNDED', cls: 'badge-crimson' };
  }
  return { label: 'GROUND', cls: 'badge-ivory' };
}

function getSpellTag(spell: SpellDef): { label: string; cls: string } {
  if (spell.id === 'grave_blink') return { label: 'BLINK', cls: 'is-air' };
  if (spell.id === 'chain_of_gravity') return { label: 'AA', cls: 'is-anti-air' };
  if (spell.targetDomain === 'ground') return { label: 'GND', cls: '' };
  if (spell.targetDomain === 'air') return { label: 'AIR', cls: 'is-air' };
  return { label: 'ALL', cls: 'is-air' };
}

function getDomainBadgeText(domain?: TargetDomain): string {
  if (domain === 'air') return 'Air Only';
  if (domain === 'ground') return 'Ground';
  return 'Air & Ground';
}

function getSigilSvg(id: string): string {
  switch (id) {
    case 'raise_dead':
    case 'risen_tide':
    case 'mass_resurrection':
      return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#7dd3fc" stroke-width="1.7"><path d="M12 3v9M8 7l4-4 4 4"/><path d="M7 16c0-2.5 2.2-4 5-4s5 1.5 5 4v4H7v-4z"/></svg>`;
    case 'corpse_detonation':
    case 'cataclysm_of_marrow':
      return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#ef4444" stroke-width="1.7"><circle cx="12" cy="13" r="5"/><path d="M12 3v3M5 6l2 2M19 6l-2 2M3 13h3M18 13h3"/></svg>`;
    case 'soul_harvest':
    case 'death_pact':
    case 'soul_tempest':
      return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#7dd3fc" stroke-width="1.7"><path d="M12 3c3 4 5 6.5 5 9.5a5 5 0 1 1-10 0C7 9.5 9 7 12 3z"/><path d="M12 9v7"/></svg>`;
    case 'eclipse_of_ossuary':
      return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#c084fc" stroke-width="1.7"><circle cx="12" cy="12" r="6"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2"/></svg>`;
    case 'awaken_bone_behemoth':
      return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#e5dcc8" stroke-width="1.7"><path d="M5 7h14l2 6-4 8H7L3 13l2-6z"/><path d="M9 12h6M12 7v14"/></svg>`;
    case 'phylactery_aegis':
    case 'defense_mode':
      return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#e5be73" stroke-width="1.7"><path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6l7-3z"/></svg>`;
    case 'bone_spike':
    case 'soul_lance':
    case 'grave_harpoon':
      return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#bae6fd" stroke-width="1.7"><path d="M4 20L20 4M13 4h7v7"/><path d="M7 13l4 4"/></svg>`;
    case 'blight_flask':
    case 'wither_curse':
    case 'blight_dive':
      return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#c89b4b" stroke-width="1.7"><path d="M9 3h6M10 3v4l-5 9a3 3 0 0 0 2.6 4.5h8.8A3 3 0 0 0 19 16l-5-9V3"/></svg>`;
    case 'transposition':
    case 'soul_hook':
    case 'soul_tether':
    case 'cursed_tether':
      return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#7dd3fc" stroke-width="1.7"><path d="M7 7h11l-3-3M17 17H6l3 3"/></svg>`;
    case 'bone_cage':
      return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#d8c6a8" stroke-width="1.7"><rect x="4" y="4" width="16" height="16" rx="1"/><path d="M9 4v16M15 4v16M4 10h16"/></svg>`;
    case 'grave_blink':
    case 'phase_step':
    case 'blink_strike':
    case 'shade_stalker':
      return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#7dd3fc" stroke-width="1.7"><path d="M13 2L4 14h7l-1 8 10-12h-7l0-8z"/></svg>`;
    case 'chain_of_gravity':
    case 'chain_revenant':
    case 'sky_snap':
      return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#fde68a" stroke-width="1.7"><path d="M12 3v14M7 12l5 5 5-5"/><path d="M5 20h14"/></svg>`;
    case 'bone_vanguard':
    case 'shield_bash':
    case 'phalanx_vault':
      return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#e6decb" stroke-width="1.7"><path d="M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6l7-3z"/></svg>`;
    case 'ghoul_reaver':
    case 'rending_leap':
      return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#ef4444" stroke-width="1.7"><path d="M5 19L15 9M9 19l9-9M13 19l6-6"/></svg>`;
    case 'plague_wraith':
      return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#7dd3fc" stroke-width="1.7"><path d="M12 3a6 6 0 0 1 6 6v9l-3-2-3 2-3-2-3 2V9a6 6 0 0 1 6-6z"/></svg>`;
    case 'ossuary_colossus':
    case 'seismic_slam':
    case 'bone_hurl':
      return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#e5be73" stroke-width="1.7"><path d="M6 7h12l2 5-3 8H7l-3-8 2-5z"/><path d="M9 12h6M12 7v13"/></svg>`;
    case 'bone_harpy':
    case 'talon_dive':
    case 'gale_screech':
      return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#bae6fd" stroke-width="1.7"><path d="M3 12c4-5 7-6 9-6s5 1 9 6c-4 2-6 4-9 8-3-4-5-6-9-8z"/></svg>`;
    default:
      return `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#e5be73" stroke-width="1.7"><path d="M5 19L19 5M14 5h5v5M6 12l6 6"/></svg>`;
  }
}

export function mountBattleScreen(
  container: HTMLElement,
  opts: {
    run: RunState;
    node: MapNode;
    seed: number;
    sound: SoundEngine;
    initialSpeed?: 1 | 2;
    callbacks: BattleScreenCallbacks;
  },
): BattleController {
  const { run, node, seed, sound, callbacks } = opts;
  const initResult = initBattle(run, node, seed);

  let state: BattleState = initResult.state;
  let selectedUnitId: string | null =
    state.units.find((u) => u.kind === 'necromancer' && u.hp > 0)?.id ?? null;
  let targetingMode: TargetingMode = null;
  let sovereignTomeOpen = false;
  let selectedBlueprint: MinionBlueprintId =
    BLUEPRINT_ORDER.find((id) => state.souls >= getRaiseSoulCost(state, id)) ?? 'bone_vanguard';
  let hoveredTile: Coord | null = null;
  let hoveredActionCtx: ActionTargetContext | null = null;
  let spotlightEnemyId: string | null = null;
  let sidebarTab: 'ledger' | 'chronicle' = 'ledger';
  let endTurnGuardOpen = false;
  let speedMultiplier: 1 | 2 = opts.initialSpeed ?? 1;
  let currentPreview: PreviewDiff | null = null;
  let isLocked = false;
  let bannerTimer: number | null = null;
  let destroyed = false;

  container.innerHTML = '';
  const screen = document.createElement('div');
  screen.className = 'battle-screen';

  const topbarSlot = document.createElement('div');

  const main = document.createElement('div');
  main.className = 'battle-main';

  const canvasWrap = document.createElement('div');
  canvasWrap.className = 'battle-canvas-wrap';

  const canvas = document.createElement('canvas');
  canvas.className = 'battle-canvas';

  const objectiveFloat = document.createElement('div');
  objectiveFloat.className = 'battle-objective-float';

  const bannerEl = document.createElement('div');
  bannerEl.className = 'battle-banner';

  const quickStrip = document.createElement('div');
  quickStrip.className = 'unit-quick-strip';

  const hintBar = document.createElement('div');
  hintBar.className = 'canvas-hint-bar';
  hintBar.innerHTML = `
    <span><span class="kbd">Click</span> Move / Target</span>
    <span><span class="kbd">R-Click</span> Cancel</span>
    <span><span class="kbd">Q</span> Tome</span>
    <span><span class="kbd">D</span> Brace</span>
    <span><span class="kbd">Z</span> Undo</span>
    <span><span class="kbd">E</span> End Turn</span>
  `;

  canvasWrap.append(canvas, objectiveFloat, bannerEl, quickStrip, hintBar);

  const inspector = document.createElement('aside');
  inspector.className = 'battle-inspector';

  main.append(canvasWrap, inspector);

  const dock = document.createElement('footer');
  dock.className = 'battle-dock';

  screen.append(topbarSlot, main, dock);
  container.appendChild(screen);

  const showBanner = (
    label: string,
    tone: 'player' | 'enemy' | 'warning' | 'victory' | 'defeat' = 'player',
  ) => {
    bannerEl.textContent = label;
    bannerEl.className = `battle-banner is-visible tone-${tone}`;
    if (bannerTimer !== null) {
      window.clearTimeout(bannerTimer);
    }
    bannerTimer = window.setTimeout(() => {
      bannerEl.classList.remove('is-visible');
    }, 2200);
  };

  const getSelectedUnit = (): Unit | undefined =>
    selectedUnitId ? state.units.find((u) => u.id === selectedUnitId && u.hp > 0) : undefined;

  const getNecromancer = (): Unit | undefined =>
    state.units.find((u) => u.kind === 'necromancer' && u.hp > 0);

  const getUndoableUnit = (): Unit | undefined => {
    const sel = getSelectedUnit();
    if (sel && sel.team === 'player' && sel.hasMoved && !sel.hasActed && sel.movedFrom) {
      return sel;
    }
    return state.units.find(
      (u) => u.team === 'player' && u.hp > 0 && u.hasMoved && !u.hasActed && Boolean(u.movedFrom),
    );
  };

  const getReadyUnbracedUnits = (): Unit[] =>
    state.units.filter(
      (u) =>
        u.team === 'player' &&
        u.hp > 0 &&
        u.kind !== 'bone_wall' &&
        u.ap >= 1 &&
        !u.defenseMode,
    );

  const getTargetingCtx = (): ActionTargetContext | null => {
    if (!targetingMode || isLocked || state.status !== 'playing') return null;
    if (targetingMode.kind === 'minion_ability') {
      return {
        kind: 'minion_ability',
        unitId: targetingMode.unitId,
        abilityId: targetingMode.abilityId,
      };
    }
    if (targetingMode.kind === 'consumable') {
      return {
        kind: 'consumable',
        consumableId: targetingMode.consumableId,
      };
    }
    if (targetingMode.kind === 'sovereign') {
      return {
        kind: 'sovereign',
        spellId: targetingMode.spellId,
      };
    }
    if (
      targetingMode.spellId === 'raise_dead' &&
      state.souls < getRaiseSoulCost(state, selectedBlueprint)
    ) {
      return null;
    }
    return {
      kind: 'spell',
      spellId: targetingMode.spellId,
      primaryTarget: targetingMode.primaryTarget,
    };
  };

  const getTargetableTiles = (): Coord[] => {
    const ctx = getTargetingCtx();
    return ctx ? getValidActionTargets(state, ctx) : [];
  };

  const buildCandidateAction = (tile: Coord): PlayerAction | null => {
    if (!targetingMode) return null;
    if (targetingMode.kind === 'minion_ability') {
      return {
        type: 'minion_ability',
        unitId: targetingMode.unitId,
        abilityId: targetingMode.abilityId,
        target: tile,
      };
    }
    if (targetingMode.kind === 'consumable') {
      return {
        type: 'use_consumable',
        slotIndex: targetingMode.slotIndex,
        consumableId: targetingMode.consumableId,
        target: tile,
      };
    }
    if (targetingMode.kind === 'sovereign') {
      return {
        type: 'cast_sovereign',
        spellId: targetingMode.spellId,
        target: tile,
      };
    }
    const spell = getSpellDef(targetingMode.spellId);
    if (spell.requiresSecondaryTarget) {
      if (!targetingMode.primaryTarget) return null;
      return {
        type: 'cast_spell',
        spellId: targetingMode.spellId,
        target: targetingMode.primaryTarget,
        secondaryTarget: tile,
      };
    }
    return {
      type: 'cast_spell',
      spellId: targetingMode.spellId,
      target: tile,
      minionBlueprintId: targetingMode.spellId === 'raise_dead' ? selectedBlueprint : undefined,
    };
  };

  const updatePreviewAndRenderer = () => {
    const sel = getSelectedUnit();
    const canMoveSel =
      !targetingMode && !isLocked && sel && sel.team === 'player' && !sel.defenseMode && sel.ap >= 1;
    const reachableInfos: ReachableTileInfo[] = canMoveSel ? getReachableTileInfos(state, sel!) : [];
    const reachable = reachableInfos.map((info) => info.pos);
    const targetingCtx = getTargetingCtx();
    const activeCtx =
      targetingCtx ?? (!isLocked && state.status === 'playing' ? hoveredActionCtx : null);
    const rangeTiles = activeCtx ? getActionRangeTiles(state, activeCtx) : [];
    const targetable = activeCtx ? getValidActionTargets(state, activeCtx) : [];

    let activeActionLabel: string | null = null;
    if (targetingMode) {
      if (targetingMode.kind === 'minion_ability') {
        const targetUnitId = targetingMode.unitId;
        const targetAbilityId = targetingMode.abilityId;
        const u = state.units.find((unit) => unit.id === targetUnitId);
        const def = u ? getMinionDef(u.defId as MinionBlueprintId) : null;
        const ab = def?.abilities.find((a) => a.id === targetAbilityId);
        activeActionLabel = ab?.name ?? def?.abilityName ?? 'Minion Ability';
      } else if (targetingMode.kind === 'consumable') {
        activeActionLabel = getConsumableDef(targetingMode.consumableId).name;
      } else if (targetingMode.kind === 'sovereign') {
        activeActionLabel = getSovereignSpellDef(targetingMode.spellId).name;
      } else {
        const spell = getSpellDef(targetingMode.spellId);
        activeActionLabel =
          targetingMode.spellId === 'raise_dead'
            ? `Raise ${getMinionDef(selectedBlueprint).name}`
            : spell.requiresSecondaryTarget && !targetingMode.primaryTarget
              ? `${spell.name} (Pick 1st Unit)`
              : spell.name;
      }
    }

    currentPreview = null;
    if (targetingMode && hoveredTile && targetable.some((t) => coordEq(t, hoveredTile!))) {
      const candidate = buildCandidateAction(hoveredTile);
      if (candidate) {
        currentPreview = simulateActionPreview(state, candidate);
      }
    }

    renderer.setState(state);
    renderer.setInteractionState({
      selectedUnitId,
      reachableTiles: reachable,
      reachableInfos,
      rangeTiles,
      targetableTiles: targetable,
      activeActionLabel,
      hoveredTile,
      spotlightEnemyId,
      preview: currentPreview,
    });
  };

  const setHoveredActionCtx = (ctx: ActionTargetContext | null) => {
    hoveredActionCtx = ctx;
    updatePreviewAndRenderer();
  };

  const checkBattleEnd = (): boolean => {
    if (state.status === 'victory') {
      isLocked = true;
      sound.playVictory();
      showBanner('SANCTUM PURGED — VICTORY', 'victory');
      window.setTimeout(() => {
        if (!destroyed) callbacks.onVictory(state);
      }, 450);
      return true;
    }
    if (state.status === 'defeat') {
      isLocked = true;
      sound.playDefeat();
      showBanner('CHALICE SHATTERED — DEFEAT', 'defeat');
      window.setTimeout(() => {
        if (!destroyed) callbacks.onDefeat(state);
      }, 450);
      return true;
    }
    return false;
  };

  const playEventsAndUnlock = async (events: AnimationEvent[]) => {
    isLocked = true;
    hoveredActionCtx = null;
    endTurnGuardOpen = false;
    renderAll();

    const bannerEvent = events.find((e) => e.type === 'banner');
    if (bannerEvent && bannerEvent.type === 'banner') {
      showBanner(bannerEvent.label, bannerEvent.tone ?? 'player');
    }

    sound.playEvents(events);
    await renderer.enqueueEvents(events);
    if (destroyed) return;

    isLocked = false;
    renderAll();
    checkBattleEnd();
  };

  const executePlayerAction = async (action: PlayerAction) => {
    if (isLocked || state.status !== 'playing') return;
    const result = applyAction(state, action);
    state = result.state;
    targetingMode = null;
    if (action.type === 'cast_sovereign') {
      sovereignTomeOpen = false;
    }
    currentPreview = null;
    await playEventsAndUnlock(result.events);
  };

  const handleUseConsumable = async (slotIndex: number, consumableId: ConsumableId) => {
    if (isLocked || state.status !== 'playing') return;
    const def = getConsumableDef(consumableId);
    if (def.targetKind === 'self') {
      sound.playSpell();
      await executePlayerAction({ type: 'use_consumable', slotIndex, consumableId });
      return;
    }
    sovereignTomeOpen = false;
    if (targetingMode?.kind === 'consumable' && targetingMode.slotIndex === slotIndex) {
      targetingMode = null;
    } else {
      targetingMode = { kind: 'consumable', slotIndex, consumableId };
      showBanner(`Target: ${def.name}`, 'warning');
    }
    renderAll();
  };

  const executeEnemyPhase = async () => {
    if (isLocked || state.status !== 'playing') return;
    sound.playBellToll();
    targetingMode = null;
    hoveredActionCtx = null;
    sovereignTomeOpen = false;
    endTurnGuardOpen = false;
    currentPreview = null;
    isLocked = true;
    renderAll();

    showBanner('Dawn Crusade Advances...', 'enemy');
    const result = resolveEnemyPhase(state);
    state = result.state;
    sound.playEvents(result.events);
    renderer.setState(state);
    await renderer.enqueueEvents(result.events);
    if (destroyed) return;

    isLocked = false;
    if (!getSelectedUnit()) {
      selectedUnitId = getNecromancer()?.id ?? null;
    }
    renderAll();
    checkBattleEnd();
  };

  const requestEndTurn = (force = false) => {
    if (isLocked || state.status !== 'playing') return;
    const ready = getReadyUnbracedUnits();
    if (!force && !endTurnGuardOpen && ready.length > 0) {
      sound.playClick();
      endTurnGuardOpen = true;
      renderDock();
      return;
    }
    void executeEnemyPhase();
  };

  const braceAllAndEndTurn = async () => {
    if (isLocked || state.status !== 'playing') return;
    sound.playDefenseStance();
    endTurnGuardOpen = false;
    const braceRes = applyDefenseModeToAllReady(state);
    state = braceRes.state;
    if (braceRes.events.length > 0) {
      await playEventsAndUnlock(braceRes.events);
      if (destroyed || state.status !== 'playing') return;
    }
    await executeEnemyPhase();
  };

  const handleDefenseMode = async (unit: Unit) => {
    if (isLocked || state.status !== 'playing' || unit.ap < 1 || unit.defenseMode) return;
    sound.playDefenseStance();
    await executePlayerAction({ type: 'defense_mode', unitId: unit.id });
  };

  const handleUndoMove = () => {
    if (isLocked || state.status !== 'playing') return;
    const unit = getUndoableUnit();
    if (!unit) return;
    sound.playClick();
    state = undoMove(state, unit.id);
    selectedUnitId = unit.id;
    targetingMode = null;
    renderAll();
  };

  const handleResetTurn = () => {
    if (isLocked || state.status !== 'playing' || state.resetsRemaining <= 0) return;
    sound.playSpell();
    state = resetTurn(state);
    targetingMode = null;
    sovereignTomeOpen = false;
    endTurnGuardOpen = false;
    currentPreview = null;
    selectedUnitId = getNecromancer()?.id ?? null;
    showBanner('Temporal Unbind — Turn Restored', 'warning');
    renderAll();
  };

  const selectSpell = (spellId: string) => {
    if (isLocked || state.status !== 'playing') return;
    const necro = getNecromancer();
    if (!necro || necro.defenseMode) return;
    const minSoulCost =
      spellId === 'raise_dead'
        ? Math.min(...BLUEPRINT_ORDER.map((id) => getRaiseSoulCost(state, id)))
        : spellId === 'transposition' && state.upgradedSpells.includes('transposition')
          ? 0
          : getSpellDef(spellId).soulCost;
    if (state.souls < minSoulCost) {
      showBanner('Insufficient Spectral Souls', 'warning');
      return;
    }
    hoveredActionCtx = null;
    sound.playClick();
    sovereignTomeOpen = false;
    if (targetingMode?.kind === 'spell' && targetingMode.spellId === spellId) {
      targetingMode = null;
    } else {
      targetingMode = { kind: 'spell', spellId };
      if (state.souls < getRaiseSoulCost(state, selectedBlueprint)) {
        const affordable = BLUEPRINT_ORDER.find(
          (id) => state.souls >= getRaiseSoulCost(state, id),
        );
        if (affordable) selectedBlueprint = affordable;
      }
    }
    renderAll();
  };

  const selectSovereignSpell = async (spellId: SovereignSpellId) => {
    if (isLocked || state.status !== 'playing' || state.sovereignCastUsed) return;
    const manaCost = getEffectiveSovereignManaCost(state, spellId);
    if (state.mana < manaCost) {
      showBanner(`Requires ${manaCost} Mana`, 'warning');
      return;
    }
    const def = getSovereignSpellDef(spellId);
    if (def.targetKind === 'global') {
      sound.playSovereignCast();
      await executePlayerAction({ type: 'cast_sovereign', spellId });
      return;
    }
    sound.playClick();
    if (targetingMode?.kind === 'sovereign' && targetingMode.spellId === spellId) {
      targetingMode = null;
    } else {
      targetingMode = { kind: 'sovereign', spellId };
    }
    renderAll();
  };

  const selectMinionAbility = (unit: Unit, abilityId: string) => {
    if (isLocked || state.status !== 'playing' || unit.defenseMode) return;
    const apCost = getEffectiveMinionAbilityApCost(
      state,
      unit.defId as MinionBlueprintId,
      abilityId,
    );
    if (unit.ap < apCost) {
      showBanner(`Requires ${apCost} AP`, 'warning');
      return;
    }
    sound.playClick();
    sovereignTomeOpen = false;
    if (
      targetingMode?.kind === 'minion_ability' &&
      targetingMode.unitId === unit.id &&
      targetingMode.abilityId === abilityId
    ) {
      targetingMode = null;
    } else {
      targetingMode = { kind: 'minion_ability', unitId: unit.id, abilityId };
    }
    renderAll();
  };

  const cycleReadyUnit = () => {
    if (isLocked || state.status !== 'playing') return;
    const readyUnits = state.units.filter(
      (u) => u.team === 'player' && u.hp > 0 && u.kind !== 'bone_wall' && u.ap >= 1 && !u.defenseMode,
    );
    if (readyUnits.length === 0) return;
    sound.playClick();
    targetingMode = null;
    sovereignTomeOpen = false;
    const curIdx = readyUnits.findIndex((u) => u.id === selectedUnitId);
    const nextUnit = readyUnits[(curIdx + 1) % readyUnits.length];
    selectedUnitId = nextUnit.id;
    renderAll();
  };

  const onTileHover = (coord: Coord | null) => {
    const same =
      (coord === null && hoveredTile === null) ||
      (coord !== null && hoveredTile !== null && coordEq(coord, hoveredTile));
    if (same) return;
    hoveredTile = coord;
    updatePreviewAndRenderer();
    if (sidebarTab === 'ledger') {
      renderInspector();
    }
  };

  const onTileClick = async (coord: Coord) => {
    if (isLocked || state.status !== 'playing') return;
    endTurnGuardOpen = false;

    if (targetingMode) {
      const validTargets = getTargetableTiles();
      if (validTargets.some((t) => coordEq(t, coord))) {
        if (targetingMode.kind === 'spell') {
          const spell = getSpellDef(targetingMode.spellId);
          if (spell.requiresSecondaryTarget && !targetingMode.primaryTarget) {
            sound.playClick();
            targetingMode = {
              kind: 'spell',
              spellId: targetingMode.spellId,
              primaryTarget: coord,
            };
            renderAll();
            return;
          }
        }
        const action = buildCandidateAction(coord);
        if (action) {
          sound.playClick();
          await executePlayerAction(action);
          return;
        }
      }
      const clickedUnit = getUnitAt(state, coord);
      targetingMode = null;
      if (clickedUnit && clickedUnit.team === 'player' && clickedUnit.kind !== 'bone_wall') {
        selectedUnitId = clickedUnit.id;
      }
      sound.playClick();
      renderAll();
      return;
    }

    const sel = getSelectedUnit();
    if (sel && sel.team === 'player' && !sel.defenseMode && sel.ap >= 1) {
      const infos = getReachableTileInfos(state, sel);
      if (infos.some((info) => coordEq(info.pos, coord))) {
        sound.playClick();
        const moveRes = applyMove(state, sel.id, coord);
        state = moveRes.state;
        await playEventsAndUnlock(moveRes.events);
        return;
      }
    }

    const clickedUnit = getUnitAt(state, coord);
    if (clickedUnit && clickedUnit.team === 'player' && clickedUnit.kind !== 'bone_wall') {
      sound.playClick();
      selectedUnitId = clickedUnit.id;
      sovereignTomeOpen = false;
      renderAll();
      return;
    }

    if (!clickedUnit) {
      selectedUnitId = getNecromancer()?.id ?? null;
      renderAll();
    }
  };

  // QoL #2: Right-click on canvas cancels targeting / deselects
  const onCanvasContextMenu = (ev: MouseEvent) => {
    ev.preventDefault();
    if (isLocked || state.status !== 'playing') return;
    if (endTurnGuardOpen) {
      endTurnGuardOpen = false;
      renderDock();
      return;
    }
    if (targetingMode || sovereignTomeOpen) {
      sound.playClick();
      targetingMode = null;
      sovereignTomeOpen = false;
      renderAll();
      return;
    }
    if (selectedUnitId) {
      sound.playClick();
      selectedUnitId = null;
      renderAll();
    }
  };
  canvas.addEventListener('contextmenu', onCanvasContextMenu);

  const renderer = new BattleRenderer(canvas, onTileHover, (c) => {
    void onTileClick(c);
  });
  renderer.setSpeedMultiplier(speedMultiplier);
  renderer.setState(state);
  renderer.start();

  const renderTopAndObjective = () => {
    const necro = getNecromancer();

    topbarSlot.innerHTML = '';
    topbarSlot.appendChild(
      createSpireTopBar({
        run,
        sound,
        inBattle: true,
        liveNecroHp: necro
          ? { hp: necro.hp, maxHp: necro.maxHp }
          : { hp: 0, maxHp: run.necromancerMaxHp },
        livePhylactery: { current: state.phylacteryIntegrity, max: state.maxPhylacteryIntegrity },
        liveMana: { mana: state.mana, maxMana: state.maxMana },
        speedMultiplier,
        onToggleSpeed: () => {
          speedMultiplier = callbacks.onToggleSpeed
            ? callbacks.onToggleSpeed()
            : speedMultiplier === 1
              ? 2
              : 1;
          renderer.setSpeedMultiplier(speedMultiplier);
          renderTopAndObjective();
        },
        onOpenCodex: callbacks.onOpenCodex,
        onAbandonRun: callbacks.onAbandonRun,
        onAudioChanged: callbacks.onAudioChanged,
      }),
    );

    const turnText = state.maxTurns ? `Turn ${state.turn}/${state.maxTurns}` : `Turn ${state.turn}`;
    let modeNote = '';
    if (targetingMode?.kind === 'consumable') {
      modeNote = ` · Using ${getConsumableDef(targetingMode.consumableId).name}`;
    } else if (targetingMode?.kind === 'sovereign') {
      modeNote = ` · Sovereign: ${getSovereignSpellDef(targetingMode.spellId).name}`;
    } else if (targetingMode?.kind === 'spell') {
      modeNote = ` · Casting ${getSpellDef(targetingMode.spellId).name}`;
    } else if (targetingMode?.kind === 'minion_ability') {
      const targetUnitId = targetingMode.unitId;
      const targetAbilityId = targetingMode.abilityId;
      const u = state.units.find((unit) => unit.id === targetUnitId);
      const def = u ? getMinionDef(u.defId as MinionBlueprintId) : null;
      const ab = def?.abilities.find((a) => a.id === targetAbilityId);
      modeNote = ` · ${ab?.name ?? 'Ability'}`;
    }

    objectiveFloat.innerHTML = `
      <span class="font-display" style="color:var(--ink-ivory); font-weight:700;">${state.objectiveLabel}</span>
      <span style="color:var(--gold-bright); font-family:var(--font-mono); font-weight:700;">${turnText}</span>
      ${modeNote ? `<span style="color:var(--soul); font-weight:600;">${modeNote}</span>` : ''}
    `;

    // QoL #3: Allied Unit AP-Pip Quick-Switch Strip
    quickStrip.innerHTML = '';
    const allies = state.units.filter(
      (u) => u.team === 'player' && u.hp > 0 && u.kind !== 'bone_wall',
    );
    for (const ally of allies) {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = `unit-quick-chip${ally.id === selectedUnitId ? ' is-selected' : ''}${ally.defenseMode ? ' is-defending' : ''}`;
      chip.title = `${ally.name} — ${ally.ap}/${ally.maxAp} AP${ally.defenseMode ? ' (Defense Mode)' : ''}`;
      const nameParts = ally.name.trim().split(/\s+/);
      const shortLabel = nameParts[nameParts.length - 1] ?? ally.name;
      chip.innerHTML = `
        <span style="overflow:hidden; text-overflow:ellipsis;">${ally.kind === 'necromancer' ? '★ ' : ''}${shortLabel}</span>
        <span class="ap-pips">${renderApPipsHtml(ally.ap, ally.maxAp)}</span>
        ${ally.defenseMode ? '<span style="color:#94a3b8; font-weight:700;">DEF</span>' : ''}
      `;
      chip.addEventListener('click', () => {
        if (isLocked) return;
        sound.playClick();
        targetingMode = null;
        sovereignTomeOpen = false;
        selectedUnitId = ally.id;
        renderAll();
      });
      quickStrip.appendChild(chip);
    }
  };

  const renderInspector = () => {
    inspector.innerHTML = '';

    // QoL #5: Collapsible Ledger | Chronicle Toggle
    const tabsRow = document.createElement('div');
    tabsRow.className = 'ledger-tabs';

    const ledgerBtn = document.createElement('button');
    ledgerBtn.type = 'button';
    ledgerBtn.className = `btn btn-sm${sidebarTab === 'ledger' ? ' is-active' : ' btn-ghost'}`;
    ledgerBtn.textContent = 'Ledger';
    ledgerBtn.addEventListener('click', () => {
      sound.playClick();
      sidebarTab = 'ledger';
      renderInspector();
    });

    const chronBtn = document.createElement('button');
    chronBtn.type = 'button';
    chronBtn.className = `btn btn-sm${sidebarTab === 'chronicle' ? ' is-active' : ' btn-ghost'}`;
    chronBtn.textContent = `Chronicle (${state.combatLog.length})`;
    chronBtn.addEventListener('click', () => {
      sound.playClick();
      sidebarTab = 'chronicle';
      renderInspector();
    });

    tabsRow.append(ledgerBtn, chronBtn);
    inspector.appendChild(tabsRow);

    if (sidebarTab === 'chronicle') {
      const logList = document.createElement('div');
      logList.className = 'chronicle-list';
      if (state.combatLog.length === 0) {
        logList.innerHTML = `<div class="inspector-sub">No battle deeds chronicled yet.</div>`;
      } else {
        const entries = [...state.combatLog].reverse();
        for (const entry of entries) {
          const item = document.createElement('div');
          item.className = `chronicle-entry tone-${entry.tone}`;
          item.innerHTML = `<strong style="color:var(--gold-bright);">T${entry.turn}</strong> ${entry.text}`;
          logList.appendChild(item);
        }
      }
      inspector.appendChild(logList);
      return;
    }

    // 1. Live PreviewDiff Card
    if (currentPreview && currentPreview.valid) {
      const previewSec = document.createElement('section');
      previewSec.className = 'inspector-section';

      const lethalCount = currentPreview.unitDeltas.filter((d) => d.lethal).length;
      const friendlyFire = currentPreview.unitDeltas.filter((d) => {
        const u = state.units.find((unit) => unit.id === d.unitId);
        return u && u.team === 'enemy' && d.intentRedirected;
      }).length;
      const allyHits = currentPreview.unitDeltas.filter((d) => {
        const u = state.units.find((unit) => unit.id === d.unitId);
        return u && u.team === 'player' && d.hpDelta < 0;
      }).length;
      const hasHighGround = currentPreview.summaryLines.some((l) =>
        l.toLowerCase().includes('high ground'),
      );
      const hasFlank = currentPreview.summaryLines.some((l) => l.toLowerCase().includes('flank'));

      let tagsHtml = '';
      if (lethalCount > 0) tagsHtml += `<span class="badge badge-gold">${lethalCount} LETHAL</span>`;
      if (hasFlank) tagsHtml += `<span class="badge badge-gold">FLANK BONUS</span>`;
      if (hasHighGround) tagsHtml += `<span class="badge badge-gold">HIGH GROUND +1</span>`;
      if (friendlyFire > 0) tagsHtml += `<span class="badge badge-gold">INTENT REDIRECTED</span>`;
      if (currentPreview.chainDetonationTiles.length > 0) {
        tagsHtml += `<span class="badge badge-crimson">${currentPreview.chainDetonationTiles.length} CHAIN BLAST</span>`;
      }
      if (allyHits > 0) tagsHtml += `<span class="badge badge-crimson">ALLY HIT WARNING</span>`;
      if (currentPreview.anchorDeltas.some((a) => a.hpDelta < 0)) {
        tagsHtml += `<span class="badge badge-crimson">ANCHOR AT RISK</span>`;
      }

      const linesHtml = currentPreview.summaryLines
        .map((line) => {
          const lower = line.toLowerCase();
          const cls =
            lower.includes('lethal') ||
            lower.includes('chasm') ||
            lower.includes('high ground') ||
            lower.includes('flank') ||
            lower.includes('grounded')
              ? 'preview-line is-lethal'
              : lower.includes('ally') || lower.includes('anchor')
                ? 'preview-line is-friendly'
                : 'preview-line';
          return `<div class="${cls}">${line}</div>`;
        })
        .join('');

      previewSec.innerHTML = `
        <div class="inspector-heading">
          <span>Tactical Preview</span>
          <span class="font-mono text-soul">Soul ${currentPreview.soulDelta >= 0 ? `+${currentPreview.soulDelta}` : currentPreview.soulDelta}</span>
        </div>
        ${tagsHtml ? `<div style="display:flex; flex-wrap:wrap; gap:0.28rem;">${tagsHtml}</div>` : ''}
        ${linesHtml || '<div class="preview-line">Action ready to resolve.</div>'}
      `;
      inspector.appendChild(previewSec);
    }

    // 2. Hovered / Selected Tile, Unit, Corpse, Anchor, Elevation & Gore
    const focusCoord = hoveredTile ?? getSelectedUnit()?.pos ?? null;
    if (focusCoord) {
      const tile = state.tiles[focusCoord.y]?.[focusCoord.x];
      const unit = getUnitAt(state, focusCoord);
      const corpse = getCorpseAt(state, focusCoord);
      const anchor = getAnchorAt(state, focusCoord);
      const rift = state.rifts.find((r) => coordEq(r.pos, focusCoord));
      const decalsHere = state.goreDecals.filter((g) => coordEq(g.pos, focusCoord));
      const intent: EnemyIntent | undefined = unit
        ? state.intents.find((i) => i.unitId === unit.id)
        : undefined;

      if (unit) {
        const unitSec = document.createElement('section');
        unitSec.className = 'inspector-section';
        const domain = getUnitDomainInfo(unit);
        const statusesHtml = unit.statuses.length
          ? unit.statuses
              .map((s) => `<span class="badge badge-gold">${s.type.toUpperCase()} ${s.value}</span>`)
              .join('')
          : '';

        let abilityDesc = '';
        if (unit.kind === 'minion') {
          const def = getMinionDef(unit.defId as MinionBlueprintId);
          abilityDesc = def.abilities
            .map(
              (ab, idx) =>
                `<div class="inspector-sub"><strong class="text-gold">[${idx + 1}] ${ab.name} (${ab.apCost} AP):</strong> ${ab.description}</div>`,
            )
            .join('');
        } else if (unit.kind === 'necromancer') {
          abilityDesc = `<div class="inspector-sub">Commands the Grimoire &amp; Sovereign Tome.</div>`;
        }

        unitSec.innerHTML = `
          <div class="inspector-heading">
            <span>${unit.team === 'player' ? 'Allied Unit' : unit.elite ? 'Elite Zealot' : unit.kind === 'boss' ? 'Sanctum Boss' : 'Dawn Crusade'}</span>
            <span class="badge ${domain.cls}">${domain.label}</span>
          </div>
          <div style="display:flex; justify-content:space-between; align-items:center; gap:0.4rem;">
            <div class="inspector-title">${unit.name}</div>
            ${unit.team === 'player' ? `<span class="ap-pips">${renderApPipsHtml(unit.ap, unit.maxAp)}</span>` : ''}
          </div>
          <div class="inspector-stat-grid">
            <div class="inspector-kv"><span>HP</span><strong class="font-mono ${unit.team === 'player' ? 'text-gold' : 'text-crimson'}">${unit.hp}/${unit.maxHp}</strong></div>
            <div class="inspector-kv"><span>Move</span><strong class="font-mono">${unit.moveRange}${isUnitAirborne(unit) ? ' Fly' : ''}</strong></div>
          </div>
          ${unit.defenseMode ? `<span class="badge badge-ivory">DEFENSE MODE (+2 Armor, Push-Immune)</span>` : ''}
          ${statusesHtml ? `<div style="display:flex; flex-wrap:wrap; gap:0.28rem;">${statusesHtml}</div>` : ''}
          ${abilityDesc}
          ${
            intent
              ? `<div class="preview-line is-friendly">
                   <strong>Intent #${intent.orderIndex}: ${intent.label}</strong><br/>
                   Dmg ${intent.damage}${intent.pushDistance ? ` · Push ${intent.pushDistance}` : ''}${intent.pull ? ' · Pull' : ''}
                 </div>`
              : ''
          }
        `;
        inspector.appendChild(unitSec);
      }

      if (anchor) {
        const anchorSec = document.createElement('section');
        anchorSec.className = 'inspector-section';
        anchorSec.innerHTML = `
          <div class="inspector-heading"><span>Penitent Obelisk</span><span class="font-mono">(${anchor.pos.x},${anchor.pos.y})</span></div>
          <div class="inspector-title text-soul">Soul Anchor · ${anchor.hp}/${anchor.maxHp}</div>
          <p class="inspector-sub" style="margin:0;">Generates +1 Soul per turn while intact. Damage drains Chalice Integrity.</p>
        `;
        inspector.appendChild(anchorSec);
      }

      if (corpse) {
        const corpseSec = document.createElement('section');
        corpseSec.className = 'inspector-section';
        corpseSec.innerHTML = `
          <div class="inspector-heading"><span>Fallen Remains</span>${corpse.empowered ? '<span class="badge badge-gold">Empowered</span>' : ''}</div>
          <div class="inspector-title">${corpse.sourceName}</div>
          <p class="inspector-sub" style="margin:0;">Target with <strong>Raise Dead</strong>, <strong>Soul Harvest</strong>, or <strong>Detonate</strong>.</p>
        `;
        inspector.appendChild(corpseSec);
      }

      if (rift) {
        const riftSec = document.createElement('section');
        riftSec.className = 'inspector-section';
        riftSec.innerHTML = `
          <div class="inspector-heading"><span>Crusade Breach</span><span class="badge badge-crimson">${rift.turnsUntilSpawn} Turn(s)</span></div>
          <p class="inspector-sub" style="margin:0;">Occupy this sigil at 0 turns to block reinforcement &amp; deal 1 damage.</p>
        `;
        inspector.appendChild(riftSec);
      }

      if (tile) {
        const tileSec = document.createElement('section');
        tileSec.className = 'inspector-section';
        const tileDesc: Record<string, string> = {
          floor: 'Carved crypt flagstone.',
          cracked: 'Fractured slate — collapses into a Chasm if slid onto.',
          chasm: 'Abyssal pit — non-flying units dropped here perish instantly.',
          blight: 'Blighted mire — 1 damage to ground units at turn end.',
          pillar: 'Stone column — blocks movement &amp; deals +1 bump damage.',
          brazier: 'Flame brazier — 1 fire damage at turn end; burns corpses.',
          grave: 'Ancient Grave — yields a starting corpse on Turn 1.',
        };
        const elevLabel =
          tile.height >= 2
            ? 'High Dais (+1 Dmg)'
            : tile.height === 1
              ? 'Stone (Ht 1)'
              : 'Trench (Ht 0)';
        const goreNote =
          decalsHere.length > 0
            ? `<div><span class="badge badge-crimson">Stained (${decalsHere.map((d) => d.kind).join(', ')})</span></div>`
            : '';

        tileSec.innerHTML = `
          <div class="inspector-heading"><span>Terrain</span><span class="font-mono">(${tile.x},${tile.y})</span></div>
          <div style="display:flex; justify-content:space-between; align-items:center; gap:0.4rem;">
            <strong style="text-transform:capitalize;">${tile.type}</strong>
            <span class="badge ${tile.height >= 2 ? 'badge-gold' : ''}">${elevLabel}</span>
          </div>
          <p class="inspector-sub" style="margin:0;">${tileDesc[tile.type] ?? ''}</p>
          ${goreNote}
        `;
        inspector.appendChild(tileSec);
      }
    }

    // 3. QoL #4: Living Enemy Turn Order Summary with Intent Spotlight hover
    const livingIntents = state.intents
      .filter((it) => state.units.some((u) => u.id === it.unitId && u.hp > 0))
      .sort((a, b) => a.orderIndex - b.orderIndex);
    if (livingIntents.length > 0) {
      const intentSec = document.createElement('section');
      intentSec.className = 'inspector-section';
      intentSec.innerHTML = `<div class="inspector-heading"><span>Enemy Turn Order</span><span>Hover</span></div>`;

      for (const it of livingIntents) {
        const enemy = state.units.find((u) => u.id === it.unitId && u.hp > 0);
        if (!enemy) continue;
        const domTag = isUnitAirborne(enemy) ? 'AIR' : 'GND';
        const row = document.createElement('div');
        row.className = 'inspector-kv enemy-intent-row';
        row.innerHTML = `<span>#${it.orderIndex} ${enemy.name} <small style="color:var(--ink-muted)">(${domTag})</small></span><span class="text-crimson font-mono">${it.damage > 0 ? `${it.damage} dmg` : it.kind}</span>`;
        row.addEventListener('mouseenter', () => {
          spotlightEnemyId = enemy.id;
          updatePreviewAndRenderer();
        });
        row.addEventListener('mouseleave', () => {
          spotlightEnemyId = null;
          updatePreviewAndRenderer();
        });
        intentSec.appendChild(row);
      }
      inspector.appendChild(intentSec);
    }
  };

  const renderDock = () => {
    dock.innerHTML = '';

    const sel = getSelectedUnit();
    const necro = getNecromancer();
    const undoUnit = getUndoableUnit();

    // Left: 58px Spectral Blue Soul Orb + Amethyst Sovereign Tome [Q] + Compact Unit Crest
    const orbCol = document.createElement('div');
    orbCol.className = 'dock-orb-column';

    const orb = document.createElement('div');
    orb.className = 'spectral-soul-orb';
    orb.title = 'Spectral Souls — Fuels Raise Dead and Grimoire Spells';
    orb.innerHTML = `
      <span class="spectral-soul-orb-val">${state.souls}/${state.maxSouls}</span>
      <span class="spectral-soul-orb-label">Souls</span>
    `;

    const tomeBtn = document.createElement('button');
    tomeBtn.type = 'button';
    tomeBtn.className = `sovereign-tome-btn${sovereignTomeOpen ? ' is-active' : ''}${state.sovereignCastUsed ? ' is-spent' : ''}`;
    tomeBtn.title = `Sovereign Tome [Q] — ${state.mana}/${state.maxMana} Mana (0 AP, 1/Turn)`;
    tomeBtn.innerHTML = `
      <span style="font-size:0.56rem; font-family:var(--font-mono); color:#e9d5ff;">[Q]</span>
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#e9d5ff" stroke-width="1.7"><path d="M12 2l6 6-6 14L6 8l6-6z"/><path d="M6 8h12"/></svg>
      <span style="font-size:0.55rem; font-family:var(--font-mono); font-weight:700;">${state.mana}M</span>
    `;
    tomeBtn.addEventListener('click', () => {
      if (isLocked) return;
      sound.playClick();
      targetingMode = null;
      hoveredActionCtx = null;
      sovereignTomeOpen = !sovereignTomeOpen;
      renderAll();
    });

    const crest = document.createElement('div');
    crest.className = 'dock-unit-crest';
    const displayUnit = sel ?? necro;
    if (displayUnit) {
      const domain = getUnitDomainInfo(displayUnit);
      crest.innerHTML = `
        <strong class="font-display" style="font-size:0.8rem; white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${displayUnit.name}</strong>
        <div style="display:flex; gap:0.25rem; flex-wrap:wrap; align-items:center;">
          <span class="badge ${domain.cls}">${domain.label === 'AIRBORNE' ? 'AIR' : domain.label === 'GROUNDED' ? 'GRND!' : 'GND'}</span>
          <span class="badge badge-crimson">HP ${displayUnit.hp}/${displayUnit.maxHp}</span>
          <span class="ap-pips">${renderApPipsHtml(displayUnit.ap, displayUnit.maxAp)}</span>
        </div>
      `;
    }

    orbCol.append(orb, tomeBtn, crest);

    // Center: Compact 58x58px Forged-Iron Square Rune/Sigil Hotbar
    const handArea = document.createElement('div');
    handArea.className = 'dock-hand-area';

    const hotbar = document.createElement('div');
    hotbar.className = 'sigil-hotbar-row';

    if (sovereignTomeOpen) {
      const backBtn = document.createElement('button');
      backBtn.type = 'button';
      backBtn.className = 'btn btn-sm btn-ghost';
      backBtn.innerHTML = `&larr; <span class="kbd">Q</span>`;
      backBtn.addEventListener('click', () => {
        sound.playClick();
        sovereignTomeOpen = false;
        targetingMode = null;
        renderAll();
      });
      hotbar.appendChild(backBtn);

      state.sovereignSpellIds.forEach((spId, idx) => {
        const def = getSovereignSpellDef(spId);
        const manaCost = getEffectiveSovereignManaCost(state, spId);
        const canAfford = !state.sovereignCastUsed && state.mana >= manaCost;
        const isSel = targetingMode?.kind === 'sovereign' && targetingMode.spellId === spId;

        const slot = document.createElement('button');
        slot.type = 'button';
        slot.className = `sigil-slot${isSel ? ' is-selected' : ''}`;
        slot.style.borderColor = 'rgba(192, 132, 252, 0.55)';
        slot.disabled = isLocked || !canAfford;
        slot.innerHTML = `
          <span class="sigil-mana-gem">${manaCost}M</span>
          <span class="sigil-hotkey">${idx + 1}</span>
          ${getSigilSvg(spId)}
          <span class="sigil-ap-badge" style="color:#e9d5ff;">0 AP</span>
          <div class="sigil-tooltip">
            <div class="sigil-tooltip-title" style="color:var(--mana);">${def.name}</div>
            <div class="sigil-tooltip-meta">
              <span class="badge badge-mana">${manaCost} Mana</span>
              <span class="badge">0 AP</span>
              <span class="badge">${state.sovereignCastUsed ? 'Cast Used This Turn' : '1/Turn Sovereign'}</span>
            </div>
            <div class="sigil-tooltip-desc">${def.description}</div>
          </div>
        `;
        slot.addEventListener('mouseenter', () => {
          sound.playHover();
          setHoveredActionCtx({ kind: 'sovereign', spellId: spId });
        });
        slot.addEventListener('mouseleave', () => setHoveredActionCtx(null));
        slot.addEventListener('click', () => {
          hoveredActionCtx = null;
          void selectSovereignSpell(spId);
        });
        hotbar.appendChild(slot);
      });
    } else if (targetingMode?.kind === 'spell' && targetingMode.spellId === 'raise_dead') {
      const backBtn = document.createElement('button');
      backBtn.type = 'button';
      backBtn.className = 'btn btn-sm btn-ghost';
      backBtn.innerHTML = `&larr; <span class="kbd">Esc</span>`;
      backBtn.addEventListener('click', () => {
        sound.playClick();
        targetingMode = null;
        renderAll();
      });
      hotbar.appendChild(backBtn);

      BLUEPRINT_ORDER.forEach((bpId, idx) => {
        const bp = getMinionDef(bpId);
        const soulCost = getRaiseSoulCost(state, bpId);
        const tier = state.minionTiers[bpId];
        const canAfford = state.souls >= soulCost;
        const isSel = selectedBlueprint === bpId;
        const hpTotal = bp.hp + (tier === 2 ? bp.tier2HpBonus : 0);

        const slot = document.createElement('button');
        slot.type = 'button';
        slot.className = `sigil-slot is-vessel${isSel ? ' is-selected' : ''}`;
        slot.disabled = !canAfford || isLocked;
        slot.innerHTML = `
          <span class="sigil-soul-gem">${soulCost}</span>
          <span class="sigil-hotkey">${idx + 1}</span>
          ${getSigilSvg(bpId)}
          <span class="sigil-tag ${bp.flying ? 'is-air' : ''}">${bp.flying ? 'AIR' : 'GND'}</span>
          <div class="sigil-tooltip">
            <div class="sigil-tooltip-title">${bp.name} (Tier ${tier})</div>
            <div class="sigil-tooltip-meta">
              <span class="badge badge-soul">${soulCost} Soul${soulCost === 1 ? '' : 's'}</span>
              <span class="badge ${bp.flying ? 'badge-soul' : 'badge-ivory'}">${bp.flying ? 'Airborne' : 'Ground'}</span>
              <span class="badge badge-crimson">HP ${hpTotal}</span>
              <span class="badge">MV ${bp.moveRange}</span>
            </div>
            <div class="sigil-tooltip-desc">
              <strong>[1] ${bp.abilities[0].name} (${bp.abilities[0].apCost} AP):</strong> ${bp.abilities[0].description}<br/>
              <strong>[2] ${bp.abilities[1].name} (${bp.abilities[1].apCost} AP):</strong> ${bp.abilities[1].description}
            </div>
          </div>
        `;
        slot.addEventListener('mouseenter', () => sound.playHover());
        slot.addEventListener('click', () => {
          sound.playClick();
          selectedBlueprint = bpId;
          renderAll();
        });
        hotbar.appendChild(slot);
      });
    } else if (sel && sel.kind === 'minion') {
      const def = getMinionDef(sel.defId as MinionBlueprintId);
      def.abilities.forEach((ab, idx) => {
        const apCost = getEffectiveMinionAbilityApCost(state, sel.defId as MinionBlueprintId, ab.id);
        const isSelected =
          targetingMode?.kind === 'minion_ability' &&
          targetingMode.unitId === sel.id &&
          targetingMode.abilityId === ab.id;
        const slot = document.createElement('button');
        slot.type = 'button';
        slot.className = `sigil-slot${isSelected ? ' is-selected' : ''}`;
        slot.disabled = isLocked || sel.defenseMode || sel.ap < apCost;

        const tagCls =
          ab.tag === 'AIR' ? 'is-air' : ab.tag === 'ANTI-AIR' ? 'is-anti-air' : '';

        slot.innerHTML = `
          <span class="sigil-hotkey">${idx + 1}</span>
          ${getSigilSvg(ab.id)}
          <span class="sigil-tag ${tagCls}">${ab.tag}</span>
          <span class="sigil-ap-badge">${apCost}AP</span>
          <div class="sigil-tooltip">
            <div class="sigil-tooltip-title">${ab.name}</div>
            <div class="sigil-tooltip-meta">
              <span class="badge badge-gold">${apCost} AP</span>
              <span class="badge badge-soul">${getDomainBadgeText(ab.targetDomain)}</span>
              <span class="badge">Rng ${ab.range}</span>
            </div>
            <div class="sigil-tooltip-desc">${sel.defenseMode ? 'Unit is in Defense Mode.' : sel.ap < apCost ? `Need ${apCost} AP.` : ab.description}</div>
          </div>
        `;
        slot.addEventListener('mouseenter', () => {
          sound.playHover();
          setHoveredActionCtx({ kind: 'minion_ability', unitId: sel.id, abilityId: ab.id });
        });
        slot.addEventListener('mouseleave', () => setHoveredActionCtx(null));
        slot.addEventListener('click', () => {
          hoveredActionCtx = null;
          selectMinionAbility(sel, ab.id);
        });
        hotbar.appendChild(slot);
      });

      // Defense Mode [D] Sigil
      const defSlot = document.createElement('button');
      defSlot.type = 'button';
      defSlot.className = `sigil-slot${sel.defenseMode ? ' is-selected' : ''}`;
      defSlot.disabled = isLocked || sel.defenseMode || sel.ap < 1;
      defSlot.innerHTML = `
        <span class="sigil-hotkey">D</span>
        ${getSigilSvg('defense_mode')}
        <span class="sigil-tag">DEF</span>
        <span class="sigil-ap-badge">1AP</span>
        <div class="sigil-tooltip">
          <div class="sigil-tooltip-title">Defense Mode [D]</div>
          <div class="sigil-tooltip-meta">
            <span class="badge badge-gold">Ends Unit Turn (min 1 AP)</span>
          </div>
          <div class="sigil-tooltip-desc">Gain +2 Armor, Flanking immunity, and Push/Pull immunity until next turn.</div>
        </div>
      `;
      defSlot.addEventListener('click', () => {
        void handleDefenseMode(sel);
      });
      hotbar.appendChild(defSlot);

      if (necro) {
        const switchBtn = document.createElement('button');
        switchBtn.type = 'button';
        switchBtn.className = 'btn btn-sm btn-occult';
        switchBtn.textContent = 'Grimoire [Tab]';
        switchBtn.addEventListener('click', () => {
          sound.playClick();
          targetingMode = null;
          selectedUnitId = necro.id;
          renderAll();
        });
        hotbar.appendChild(switchBtn);
      }
    } else {
      // Necromancer Grimoire Spell Sigil Slots (1-9, 0 AP) + Defense Mode [D]
      state.spellIds.forEach((spellId, index) => {
        const spell = getSpellDef(spellId);
        const cost =
          spellId === 'raise_dead'
            ? getRaiseSoulCost(state, selectedBlueprint)
            : spellId === 'transposition' && state.upgradedSpells.includes('transposition')
              ? 0
              : spell.soulCost;
        const minRaiseCost =
          spellId === 'raise_dead'
            ? Math.min(...BLUEPRINT_ORDER.map((id) => getRaiseSoulCost(state, id)))
            : cost;
        const isUpgraded = state.upgradedSpells.includes(spellId);
        const isActive = targetingMode?.kind === 'spell' && targetingMode.spellId === spellId;
        const tag = getSpellTag(spell);
        const hotkeyNum = index < 9 ? `${index + 1}` : '';
        const necroReady = Boolean(necro && !necro.defenseMode);

        const slot = document.createElement('button');
        slot.type = 'button';
        slot.className = `sigil-slot${isActive ? ' is-selected' : ''}`;
        slot.disabled = isLocked || !necroReady || state.souls < minRaiseCost;
        slot.innerHTML = `
          <span class="sigil-soul-gem">${spellId === 'raise_dead' ? '1-2' : cost}</span>
          ${hotkeyNum ? `<span class="sigil-hotkey">${hotkeyNum}</span>` : ''}
          ${getSigilSvg(spellId)}
          <span class="sigil-tag ${tag.cls}">${tag.label}</span>
          <div class="sigil-tooltip">
            <div class="sigil-tooltip-title">${spell.name}${isUpgraded ? ' +' : ''}</div>
            <div class="sigil-tooltip-meta">
              <span class="badge badge-gold">0 AP</span>
              <span class="badge badge-soul">${spellId === 'raise_dead' ? '1–2' : cost} Soul${cost === 1 ? '' : 's'}</span>
              <span class="badge">${getDomainBadgeText(spell.targetDomain)}</span>
              <span class="badge">Rng ${spell.range}</span>
            </div>
            <div class="sigil-tooltip-desc">${isUpgraded ? spell.upgradedDescription : spell.description}</div>
          </div>
        `;
        slot.addEventListener('mouseenter', () => {
          sound.playHover();
          setHoveredActionCtx({ kind: 'spell', spellId });
        });
        slot.addEventListener('mouseleave', () => setHoveredActionCtx(null));
        slot.addEventListener('click', () => {
          hoveredActionCtx = null;
          selectSpell(spellId);
        });
        hotbar.appendChild(slot);
      });

      if (necro) {
        const defSlot = document.createElement('button');
        defSlot.type = 'button';
        defSlot.className = `sigil-slot${necro.defenseMode ? ' is-selected' : ''}`;
        defSlot.disabled = isLocked || necro.defenseMode || necro.ap < 1;
        defSlot.innerHTML = `
          <span class="sigil-hotkey">D</span>
          ${getSigilSvg('defense_mode')}
          <span class="sigil-tag">DEF</span>
          <span class="sigil-ap-badge">1AP</span>
          <div class="sigil-tooltip">
            <div class="sigil-tooltip-title">Defense Mode [D]</div>
            <div class="sigil-tooltip-meta"><span class="badge badge-gold">Ends Unit Turn (min 1 AP)</span></div>
            <div class="sigil-tooltip-desc">Gain +2 Armor, Flanking immunity, and Push/Pull immunity until next turn.</div>
          </div>
        `;
        defSlot.addEventListener('click', () => {
          void handleDefenseMode(necro);
        });
        hotbar.appendChild(defSlot);
      }
    }

    handArea.appendChild(hotbar);

    // Right-Center & Right: 3-Slot Consumables Belt + Undo/Unbind + End Turn Guard
    const rightCluster = document.createElement('div');
    rightCluster.className = 'dock-right-cluster';

    const activeConsumableSlot = targetingMode?.kind === 'consumable' ? targetingMode.slotIndex : null;
    rightCluster.appendChild(
      createConsumableBeltElement({
        consumables: state.consumables,
        maxConsumables: state.maxConsumables,
        sound,
        inDock: true,
        activeConsumableSlot,
        onHoverConsumable: (cid) => {
          setHoveredActionCtx(cid ? { kind: 'consumable', consumableId: cid } : null);
        },
        onUseConsumable: (slotIdx, cid) => {
          hoveredActionCtx = null;
          void handleUseConsumable(slotIdx, cid);
        },
      }),
    );

    const endGroup = document.createElement('div');
    endGroup.className = 'dock-end-group';

    const utilCol = document.createElement('div');
    utilCol.className = 'dock-utility-col';

    const undoBtn = document.createElement('button');
    undoBtn.type = 'button';
    undoBtn.className = 'btn btn-sm btn-ghost';
    undoBtn.disabled = isLocked || !undoUnit;
    undoBtn.innerHTML = `Undo <span class="kbd">Z</span>`;
    undoBtn.addEventListener('click', handleUndoMove);

    const resetBtn = document.createElement('button');
    resetBtn.type = 'button';
    resetBtn.className = 'btn btn-sm btn-occult';
    resetBtn.disabled = isLocked || state.resetsRemaining <= 0;
    resetBtn.innerHTML = `Unbind (${state.resetsRemaining}) <span class="kbd">R</span>`;
    resetBtn.addEventListener('click', handleResetTurn);

    utilCol.append(undoBtn, resetBtn);

    const endWrap = document.createElement('div');
    endWrap.className = 'end-turn-wrap';

    const endBtn = document.createElement('button');
    endBtn.type = 'button';
    endBtn.className = 'end-turn-medallion';
    endBtn.disabled = isLocked || state.status !== 'playing';
    endBtn.innerHTML = `END TURN <span class="kbd">E</span>`;
    endBtn.addEventListener('mouseenter', () => sound.playHover());
    endBtn.addEventListener('click', () => requestEndTurn(false));
    endWrap.appendChild(endBtn);

    if (endTurnGuardOpen) {
      const readyCount = getReadyUnbracedUnits().length;
      const pop = document.createElement('div');
      pop.className = 'end-turn-guard-popover';
      pop.innerHTML = `
        <strong class="font-display text-gold" style="font-size:0.82rem;">${readyCount} Unit${readyCount === 1 ? '' : 's'} Have Unspent AP</strong>
        <span class="inspector-sub">Enter Defense Mode before ending the turn?</span>
      `;
      const braceBtn = document.createElement('button');
      braceBtn.type = 'button';
      braceBtn.className = 'btn btn-sm btn-gold';
      braceBtn.innerHTML = `Brace All &amp; End <span class="kbd">⇧D</span>`;
      braceBtn.addEventListener('click', () => {
        void braceAllAndEndTurn();
      });

      const endAnywayBtn = document.createElement('button');
      endAnywayBtn.type = 'button';
      endAnywayBtn.className = 'btn btn-sm btn-crimson';
      endAnywayBtn.innerHTML = `End Anyway <span class="kbd">E</span>`;
      endAnywayBtn.addEventListener('click', () => requestEndTurn(true));

      pop.append(braceBtn, endAnywayBtn);
      endWrap.appendChild(pop);
    }

    endGroup.append(utilCol, endWrap);
    rightCluster.appendChild(endGroup);

    dock.append(orbCol, handArea, rightCluster);
  };

  const renderAll = () => {
    hintBar.style.display = targetingMode ? 'none' : 'flex';
    renderTopAndObjective();
    updatePreviewAndRenderer();
    renderInspector();
    renderDock();
  };

  // Keyboard shortcuts
  const handleKeyDown = (ev: KeyboardEvent) => {
    if (destroyed) return;
    if (document.querySelector('dialog[open]')) return;
    if (
      ev.target instanceof HTMLInputElement ||
      ev.target instanceof HTMLTextAreaElement ||
      ev.target instanceof HTMLSelectElement
    ) {
      return;
    }

    if (ev.key === 'Escape') {
      if (endTurnGuardOpen) {
        ev.preventDefault();
        endTurnGuardOpen = false;
        renderDock();
        return;
      }
      if (targetingMode || sovereignTomeOpen) {
        ev.preventDefault();
        sound.playClick();
        targetingMode = null;
        sovereignTomeOpen = false;
        renderAll();
      } else if (selectedUnitId) {
        ev.preventDefault();
        selectedUnitId = null;
        renderAll();
      }
      return;
    }

    if (isLocked || state.status !== 'playing') return;

    if (ev.key === 'D' && ev.shiftKey) {
      ev.preventDefault();
      void braceAllAndEndTurn();
      return;
    }

    if (ev.key === 'd' || ev.key === 'D') {
      const target = getSelectedUnit() ?? getNecromancer();
      if (target && target.ap >= 1 && !target.defenseMode) {
        ev.preventDefault();
        void handleDefenseMode(target);
      }
      return;
    }

    if (ev.key === 'q' || ev.key === 'Q') {
      ev.preventDefault();
      sound.playClick();
      targetingMode = null;
      sovereignTomeOpen = !sovereignTomeOpen;
      renderAll();
      return;
    }

    if (ev.key === 'z' || ev.key === 'Z') {
      ev.preventDefault();
      handleUndoMove();
      return;
    }

    if (ev.key === 'r' || ev.key === 'R') {
      ev.preventDefault();
      handleResetTurn();
      return;
    }

    if (ev.key === 'e' || ev.key === 'E' || ev.key === ' ') {
      ev.preventDefault();
      requestEndTurn(endTurnGuardOpen);
      return;
    }

    if (ev.key === 'Tab') {
      ev.preventDefault();
      cycleReadyUnit();
      return;
    }

    if (ev.key === '?') {
      ev.preventDefault();
      sound.playClick();
      callbacks.onOpenCodex('controls');
      return;
    }

    if (ev.key >= '1' && ev.key <= '9') {
      const idx = Number(ev.key) - 1;
      if (sovereignTomeOpen) {
        const spId = state.sovereignSpellIds[idx];
        if (spId) {
          ev.preventDefault();
          void selectSovereignSpell(spId);
        }
        return;
      }
      if (targetingMode?.kind === 'spell' && targetingMode.spellId === 'raise_dead') {
        if (idx < BLUEPRINT_ORDER.length) {
          const bpId = BLUEPRINT_ORDER[idx];
          if (state.souls >= getRaiseSoulCost(state, bpId)) {
            ev.preventDefault();
            sound.playClick();
            selectedBlueprint = bpId;
            renderAll();
          }
        }
        return;
      }
      const sel = getSelectedUnit();
      if (sel && sel.kind === 'minion') {
        const def = getMinionDef(sel.defId as MinionBlueprintId);
        const ab = def.abilities[idx];
        if (ab) {
          ev.preventDefault();
          selectMinionAbility(sel, ab.id);
        }
      } else if (idx < state.spellIds.length) {
        ev.preventDefault();
        selectSpell(state.spellIds[idx]);
      }
    }
  };

  window.addEventListener('keydown', handleKeyDown);

  renderAll();
  if (initResult.events.length > 0) {
    void playEventsAndUnlock(initResult.events);
  }

  return {
    destroy: () => {
      destroyed = true;
      if (bannerTimer !== null) {
        window.clearTimeout(bannerTimer);
      }
      window.removeEventListener('keydown', handleKeyDown);
      canvas.removeEventListener('contextmenu', onCanvasContextMenu);
      renderer.destroy();
    },
  };
}
