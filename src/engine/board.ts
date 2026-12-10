import type {
  BattleState,
  BiomeId,
  ConsumableId,
  Coord,
  CorpseNode,
  Direction,
  MapNodeType,
  MinionBlueprintId,
  ReachableTileInfo,
  SoulAnchor,
  SovereignSpellId,
  StatusType,
  TargetDomain,
  TileState,
  TileType,
  Unit,
} from './types.ts';
import {
  getConsumableDef,
  getMinionDef,
  getSovereignSpellDef,
  getSpellDef,
} from '../data/index.ts';

export const BOARD_SIZE = 9;

export const CARDINAL_DIRS: readonly Direction[] = ['N', 'E', 'S', 'W'];

export function inBounds(c: Coord): boolean {
  return c.x >= 0 && c.x < BOARD_SIZE && c.y >= 0 && c.y < BOARD_SIZE;
}

export function coordEq(a: Coord, b: Coord): boolean {
  return a.x === b.x && a.y === b.y;
}

export function manhattan(a: Coord, b: Coord): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

export function getDirection(from: Coord, to: Coord): Direction {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (dx === 0 && dy === 0) return 'S';
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx > 0 ? 'E' : 'W';
  }
  return dy > 0 ? 'S' : 'N';
}

export function oppositeDirection(dir: Direction): Direction {
  switch (dir) {
    case 'N':
      return 'S';
    case 'S':
      return 'N';
    case 'E':
      return 'W';
    case 'W':
      return 'E';
  }
}

export function stepCoord(c: Coord, dir: Direction, dist = 1): Coord {
  switch (dir) {
    case 'N':
      return { x: c.x, y: c.y - dist };
    case 'S':
      return { x: c.x, y: c.y + dist };
    case 'E':
      return { x: c.x + dist, y: c.y };
    case 'W':
      return { x: c.x - dist, y: c.y };
  }
}

export function getAdjacentCoords(c: Coord): Coord[] {
  const out: Coord[] = [];
  for (const dir of CARDINAL_DIRS) {
    const next = stepCoord(c, dir, 1);
    if (inBounds(next)) out.push(next);
  }
  return out;
}

export function getNeighbors8(c: Coord): Coord[] {
  const out: Coord[] = [];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const next = { x: c.x + dx, y: c.y + dy };
      if (inBounds(next)) out.push(next);
    }
  }
  return out;
}

export function getTileAt(state: BattleState, pos: Coord): TileState | undefined {
  if (!inBounds(pos)) return undefined;
  return state.tiles[pos.y]?.[pos.x];
}

export function getUnitAt(state: BattleState, pos: Coord): Unit | undefined {
  return state.units.find((u) => u.hp > 0 && coordEq(u.pos, pos));
}

export function getCorpseAt(state: BattleState, pos: Coord): CorpseNode | undefined {
  return state.corpses.find((c) => coordEq(c.pos, pos));
}

export function getAnchorAt(state: BattleState, pos: Coord): SoulAnchor | undefined {
  return state.anchors.find((a) => a.hp > 0 && coordEq(a.pos, pos));
}

export function hasStatus(unit: Unit, type: StatusType): boolean {
  return unit.statuses.some((s) => s.type === type && s.value > 0);
}

export function getStatusValue(unit: Unit, type: StatusType): number {
  return unit.statuses
    .filter((s) => s.type === type && s.value > 0)
    .reduce((sum, s) => sum + s.value, 0);
}

export function isUnitAirborne(u: Unit): boolean {
  return u.flying && !u.statuses.some((s) => s.type === 'grounded' && s.value > 0);
}

export function matchesDomain(target: Unit, domain: TargetDomain): boolean {
  if (domain === 'both') return true;
  const airborne = isUnitAirborne(target);
  return domain === 'air' ? airborne : !airborne;
}

export function findLandingSpotBeside(
  state: BattleState,
  mover: Unit,
  targetPos: Coord,
  preferNear?: Coord
): Coord | null {
  if (manhattan(mover.pos, targetPos) === 1) {
    return { ...mover.pos };
  }
  const adj = getAdjacentCoords(targetPos).filter((c) => canUnitLandOn(state, mover, c));
  if (adj.length === 0) return null;
  if (preferNear) {
    adj.sort((a, b) => manhattan(a, preferNear) - manhattan(b, preferNear));
  }
  return adj[0]!;
}

export function canUnitLandOn(state: BattleState, unit: Unit, pos: Coord): boolean {
  const tile = getTileAt(state, pos);
  if (!tile) return false;
  if (tile.type === 'pillar') return false;
  if (tile.type === 'chasm' && !isUnitAirborne(unit)) return false;
  if (getAnchorAt(state, pos)) return false;
  const occupant = getUnitAt(state, pos);
  if (occupant && occupant.id !== unit.id) return false;
  return true;
}

export function canUnitTraverse(state: BattleState, unit: Unit, pos: Coord): boolean {
  const tile = getTileAt(state, pos);
  if (!tile) return false;
  if (tile.type === 'pillar') return false;
  if (isUnitAirborne(unit)) return true;
  if (tile.type === 'chasm') return false;
  if (getAnchorAt(state, pos)) return false;
  const occupant = getUnitAt(state, pos);
  if (occupant && occupant.id !== unit.id) return false;
  return true;
}

export function getMoveApCost(distance: number, moveRange: number): number {
  if (distance <= 0) return 0;
  if (distance <= 2) {
    return moveRange <= 2 && distance === 2 ? 2 : 1;
  }
  if (distance <= 4) return 2;
  return 3;
}

export function getEffectiveSovereignManaCost(
  state: BattleState,
  spellId: SovereignSpellId
): number {
  const def = getSovereignSpellDef(spellId);
  let cost = def.manaCost;
  if (state.unlockedSkills.includes('sovereign_mastery')) {
    cost -= 5;
  }
  if (spellId === 'awaken_bone_behemoth' && state.unlockedSkills.includes('sov_behemoth_rite')) {
    cost -= 10;
  }
  if (spellId === 'cataclysm_of_marrow' && state.unlockedSkills.includes('alc_cataclysm_rite')) {
    cost -= 10;
  }
  if (spellId === 'eclipse_of_ossuary' && state.unlockedSkills.includes('wea_eclipse_rite')) {
    cost -= 10;
  }
  return Math.max(5, cost);
}

export function getRaiseSoulCost(state: BattleState, bpId: MinionBlueprintId): number {
  if (bpId === 'ossuary_colossus' && state.unlockedSkills.includes('sov_colossus_discount')) {
    return 1;
  }
  return getMinionDef(bpId).soulCost;
}

export function getEffectiveMinionAbilityApCost(
  state: BattleState,
  bpId: MinionBlueprintId,
  abilityId: string
): number {
  const def = getMinionDef(bpId);
  const meta = def.abilities?.find((a) => a.id === abilityId);
  let apCost = meta?.apCost ?? 1;
  if (
    state.unlockedSkills.includes('wea_phase_swiftness') &&
    (meta?.tag === 'TELEPORT' || meta?.tag === 'SWAP')
  ) {
    apCost = Math.max(1, apCost - 1);
  }
  return apCost;
}

export function getEffectiveSpellApCost(_state: BattleState, _spellId: string): number {
  return 0;
}

export function isFlanking(
  state: BattleState,
  attackerPos: Coord,
  target: Unit
): boolean {
  if (target.defenseMode || coordEq(attackerPos, target.pos)) return false;

  const rearDir = oppositeDirection(target.facing);
  const atkDirFromTarget = getDirection(target.pos, attackerPos);
  const behindAdjacent = stepCoord(target.pos, rearDir, 1);

  // Directly behind target (adjacent or cardinal rear line)
  if (
    coordEq(attackerPos, behindAdjacent) ||
    ((attackerPos.x === target.pos.x || attackerPos.y === target.pos.y) &&
      atkDirFromTarget === rearDir)
  ) {
    return true;
  }

  // Or another living ally of the attacker is orthogonally adjacent on an opposite/non-adjacent side
  const attackerUnit = getUnitAt(state, attackerPos);
  const attackerTeam = attackerUnit?.team ?? (target.team === 'enemy' ? 'player' : 'enemy');
  const oppDir = oppositeDirection(atkDirFromTarget);

  for (const ally of state.units) {
    if (ally.hp <= 0 || ally.team !== attackerTeam || coordEq(ally.pos, attackerPos)) {
      continue;
    }
    if (manhattan(ally.pos, target.pos) !== 1) continue;
    const allyDirFromTarget = getDirection(target.pos, ally.pos);
    if (allyDirFromTarget === oppDir) {
      return true;
    }
    // If attacker is adjacent to target, non-adjacent means opposite (dx=0,dy=2 or dx=2,dy=0)
    if (manhattan(attackerPos, target.pos) > 1 && allyDirFromTarget !== atkDirFromTarget) {
      return true;
    }
  }

  return false;
}

/**
 * BFS reachable movement tiles with AP cost & shortest step path.
 */
export function getReachableTileInfos(
  state: BattleState,
  unit: Unit
): ReachableTileInfo[] {
  if (
    unit.hp <= 0 ||
    unit.moveRange <= 0 ||
    unit.ap <= 0 ||
    unit.defenseMode ||
    hasStatus(unit, 'rooted')
  ) {
    return [];
  }

  const spursBonus =
    state.turn === 1 &&
    unit.team === 'player' &&
    unit.kind === 'minion' &&
    state.relicIds.includes('rattling_spurs')
      ? 1
      : 0;
  const effectiveMove = unit.moveRange + spursBonus;

  const visited = new Set<string>();
  const startKey = `${unit.pos.x},${unit.pos.y}`;
  visited.add(startKey);

  const queue: Array<{ pos: Coord; dist: number; path: Coord[] }> = [
    { pos: unit.pos, dist: 0, path: [] },
  ];
  const infos: ReachableTileInfo[] = [];

  while (queue.length > 0) {
    const current = queue.shift()!;
    if (current.dist > 0 && canUnitLandOn(state, unit, current.pos)) {
      const apCost = getMoveApCost(current.dist, effectiveMove);
      if (apCost <= unit.ap) {
        infos.push({
          pos: current.pos,
          distance: current.dist,
          apCost,
          apRemaining: unit.ap - apCost,
          path: current.path,
        });
      }
    }
    if (current.dist >= effectiveMove) continue;

    for (const next of getAdjacentCoords(current.pos)) {
      const key = `${next.x},${next.y}`;
      if (visited.has(key)) continue;
      if (!canUnitTraverse(state, unit, next)) continue;
      visited.add(key);
      queue.push({
        pos: next,
        dist: current.dist + 1,
        path: [...current.path, next],
      });
    }
  }

  return infos;
}

/**
 * BFS reachable movement tiles up to unit.moveRange and remaining AP.
 */
export function getReachableTiles(state: BattleState, unit: Unit): Coord[] {
  return getReachableTileInfos(state, unit).map((info) => info.pos);
}

export type ActionTargetContext =
  | { kind: 'minion_ability'; unitId: string; abilityId?: string }
  | { kind: 'spell'; spellId: string; primaryTarget?: Coord }
  | { kind: 'consumable'; consumableId: ConsumableId }
  | { kind: 'sovereign'; spellId: SovereignSpellId };

function getCardinalLineTargets(origin: Coord, range: number): Coord[] {
  const out: Coord[] = [];
  for (const dir of CARDINAL_DIRS) {
    for (let d = 1; d <= range; d++) {
      const c = stepCoord(origin, dir, d);
      if (!inBounds(c)) break;
      out.push(c);
    }
  }
  return out;
}

export function getEffectiveSpellRange(state: BattleState, spellId: string): number {
  const def = getSpellDef(spellId);
  const isUpgraded = state.upgradedSpells.includes(spellId);
  if (isUpgraded && spellId === 'grave_blink') {
    return def.range + 2;
  }
  const upgradeBonus =
    isUpgraded &&
    (spellId === 'raise_dead' ||
      spellId === 'soul_harvest' ||
      spellId === 'bone_spike' ||
      spellId === 'transposition')
      ? 1
      : 0;
  return def.range + upgradeBonus;
}

function getAllTilesInRange(origin: Coord, range: number, includeSelf = false): Coord[] {
  const out: Coord[] = [];
  for (let y = 0; y < BOARD_SIZE; y++) {
    for (let x = 0; x < BOARD_SIZE; x++) {
      const c = { x, y };
      const d = manhattan(origin, c);
      if ((includeSelf || d > 0) && d <= range) {
        out.push(c);
      }
    }
  }
  return out;
}

export function getValidActionTargets(state: BattleState, ctx: ActionTargetContext): Coord[] {
  if (state.status !== 'playing') return [];

  if (ctx.kind === 'minion_ability') {
    const unit = state.units.find((u) => u.id === ctx.unitId);
    if (!unit || unit.hp <= 0 || unit.team !== 'player' || unit.defenseMode) {
      return [];
    }
    if (unit.kind !== 'minion') return [];
    const bpId = unit.defId as MinionBlueprintId;
    const def = getMinionDef(bpId);
    const activeAbilityId = ctx.abilityId ?? unit.abilityId;
    const apCost = getEffectiveMinionAbilityApCost(state, bpId, activeAbilityId);
    if (unit.ap < apCost) return [];
    const abilityMeta = def.abilities?.find((a) => a.id === activeAbilityId);
    const range = Math.max(1, abilityMeta?.range ?? def.abilityRange);

    switch (activeAbilityId) {
      case 'shield_bash': {
        return getAdjacentCoords(unit.pos).filter((c) => {
          const u = getUnitAt(state, c);
          return !u || !isUnitAirborne(u);
        });
      }
      case 'phalanx_vault':
      case 'phase_step': {
        return getAllTilesInRange(unit.pos, range).filter((c) => canUnitLandOn(state, unit, c));
      }
      case 'rending_leap': {
        return getAllTilesInRange(unit.pos, range).filter((c) => {
          const u = getUnitAt(state, c);
          if (!u || u.id === unit.id || isUnitAirborne(u)) return false;
          return manhattan(unit.pos, c) === 1 || findLandingSpotBeside(state, unit, c, unit.pos) !== null;
        });
      }
      case 'sky_snap': {
        return getAllTilesInRange(unit.pos, range).filter((c) => {
          const u = getUnitAt(state, c);
          return !!u && u.id !== unit.id && isUnitAirborne(u);
        });
      }
      case 'soul_tether': {
        return getAllTilesInRange(unit.pos, range).filter((c) => {
          const u = getUnitAt(state, c);
          return !!u && u.id !== unit.id && u.kind !== 'bone_wall';
        });
      }
      case 'blight_dive': {
        return getAllTilesInRange(unit.pos, range).filter((c) => {
          const tile = getTileAt(state, c);
          if (!tile || tile.type === 'pillar' || tile.type === 'chasm') return false;
          const u = getUnitAt(state, c);
          if (!u) return canUnitLandOn(state, unit, c);
          if (u.id === unit.id || isUnitAirborne(u)) return false;
          return findLandingSpotBeside(state, unit, c, unit.pos) !== null;
        });
      }
      case 'seismic_slam':
        return [unit.pos, ...getAdjacentCoords(unit.pos)];
      case 'bone_hurl':
      case 'grave_harpoon': {
        return getAllTilesInRange(unit.pos, range).filter((c) => {
          const u = getUnitAt(state, c);
          return !!u && u.id !== unit.id;
        });
      }
      case 'talon_dive': {
        return getAllTilesInRange(unit.pos, range).filter((c) => {
          const u = getUnitAt(state, c);
          if (!u || u.id === unit.id || isUnitAirborne(u)) return false;
          return findLandingSpotBeside(state, unit, c, unit.pos) !== null;
        });
      }
      case 'gale_screech':
        return [unit.pos, ...getAdjacentCoords(unit.pos)];
      case 'cursed_tether': {
        return getAllTilesInRange(unit.pos, range).filter((c) => {
          const u = getUnitAt(state, c);
          return !!u && u.team === 'enemy';
        });
      }
      case 'blink_strike': {
        return getAllTilesInRange(unit.pos, range).filter((c) => {
          const u = getUnitAt(state, c);
          if (!u || u.team !== 'enemy') return false;
          return findLandingSpotBeside(state, unit, c, unit.pos) !== null;
        });
      }
      default:
        return getAdjacentCoords(unit.pos);
    }
  }

  // Consumable targeting
  if (ctx.kind === 'consumable') {
    const necro = state.units.find((u) => u.kind === 'necromancer' && u.hp > 0);
    if (!necro) return [];
    const def = getConsumableDef(ctx.consumableId);
    if (def.targetKind === 'self') {
      return [{ ...necro.pos }];
    }
    const out: Coord[] = [];
    for (let y = 0; y < BOARD_SIZE; y++) {
      for (let x = 0; x < BOARD_SIZE; x++) {
        const c = { x, y };
        if (manhattan(necro.pos, c) > def.range) continue;
        const tile = getTileAt(state, c);
        if (!tile) continue;
        const unit = getUnitAt(state, c);
        const corpse = getCorpseAt(state, c);
        const anchor = getAnchorAt(state, c);

        switch (def.targetKind) {
          case 'empty':
            if (
              !unit &&
              !anchor &&
              !corpse &&
              tile.type !== 'pillar' &&
              tile.type !== 'chasm'
            ) {
              out.push(c);
            }
            break;
          case 'enemy':
            if (unit && unit.team === 'enemy') {
              out.push(c);
            }
            break;
          case 'any_tile':
            out.push(c);
            break;
          case 'minion_or_corpse':
            if (corpse || (unit && unit.team === 'player' && unit.kind === 'minion')) {
              out.push(c);
            }
            break;
        }
      }
    }
    return out;
  }

  // Sovereign Mana Spell targeting
  if (ctx.kind === 'sovereign') {
    const necro = state.units.find((u) => u.kind === 'necromancer' && u.hp > 0);
    if (!necro || state.sovereignCastUsed) return [];
    const def = getSovereignSpellDef(ctx.spellId);
    const effMana = getEffectiveSovereignManaCost(state, ctx.spellId);
    if (state.mana < effMana) return [];

    if (def.targetKind === 'global') {
      return [{ ...necro.pos }];
    }
    const out: Coord[] = [];
    for (let y = 0; y < BOARD_SIZE; y++) {
      for (let x = 0; x < BOARD_SIZE; x++) {
        const c = { x, y };
        if (def.targetKind === 'area_3x3') {
          out.push(c);
        } else {
          // 'empty'
          const tile = getTileAt(state, c);
          if (
            tile &&
            tile.type !== 'pillar' &&
            tile.type !== 'chasm' &&
            !getUnitAt(state, c) &&
            !getAnchorAt(state, c)
          ) {
            out.push(c);
          }
        }
      }
    }
    return out;
  }

  // Spell targeting
  const necro = state.units.find((u) => u.kind === 'necromancer' && u.hp > 0);
  if (!necro || necro.defenseMode) return [];

  const spellDef = getSpellDef(ctx.spellId);
  const spellAp = getEffectiveSpellApCost(state, ctx.spellId);
  if (necro.ap < spellAp) return [];
  if (state.souls < spellDef.soulCost) return [];

  const range = getEffectiveSpellRange(state, ctx.spellId);
  const domain = spellDef.targetDomain ?? 'both';

  if (ctx.spellId === 'grave_blink') {
    return getAllTilesInRange(necro.pos, range).filter((c) => {
      if (getUnitAt(state, c) || getAnchorAt(state, c)) return false;
      const t = getTileAt(state, c);
      if (!t || t.type === 'pillar' || t.type === 'chasm') return false;
      return true;
    });
  }

  if (ctx.spellId === 'chain_of_gravity') {
    return getAllTilesInRange(necro.pos, range, true);
  }

  if (ctx.spellId === 'transposition' && ctx.primaryTarget) {
    const out: Coord[] = [];
    for (let y = 0; y < BOARD_SIZE; y++) {
      for (let x = 0; x < BOARD_SIZE; x++) {
        const c = { x, y };
        if (coordEq(c, ctx.primaryTarget)) continue;
        if (manhattan(necro.pos, c) > range) continue;
        const u = getUnitAt(state, c);
        if (u && matchesDomain(u, domain)) out.push(c);
      }
    }
    return out;
  }

  if (spellDef.targetKind === 'line') {
    return getCardinalLineTargets(necro.pos, range);
  }

  const targets: Coord[] = [];
  for (let y = 0; y < BOARD_SIZE; y++) {
    for (let x = 0; x < BOARD_SIZE; x++) {
      const c = { x, y };
      if (manhattan(necro.pos, c) > range) continue;
      const tile = getTileAt(state, c);
      if (!tile) continue;
      const unit = getUnitAt(state, c);
      const corpse = getCorpseAt(state, c);
      const anchor = getAnchorAt(state, c);

      switch (spellDef.targetKind) {
        case 'corpse':
          if (ctx.spellId === 'raise_dead') {
            if (corpse && !unit && !anchor && tile.type !== 'pillar') {
              targets.push(c);
            }
          } else if (corpse) {
            targets.push(c);
          }
          break;
        case 'minion_or_corpse':
          if (corpse || (unit && unit.team === 'player' && unit.kind === 'minion')) {
            targets.push(c);
          }
          break;
        case 'empty':
          if (!unit && !anchor && tile.type !== 'pillar' && tile.type !== 'chasm') {
            targets.push(c);
          }
          break;
        case 'unit':
          if (unit && !coordEq(c, necro.pos) && matchesDomain(unit, domain)) {
            targets.push(c);
          }
          break;
        case 'enemy':
          if (unit && unit.team === 'enemy' && matchesDomain(unit, domain)) {
            targets.push(c);
          }
          break;
        case 'ally':
          if (unit && unit.team === 'player' && unit.kind === 'minion' && matchesDomain(unit, domain)) {
            targets.push(c);
          }
          break;
        case 'any_tile':
          targets.push(c);
          break;
      }
    }
  }
  return targets;
}

/**
 * Returns all in-bounds tiles within the outer range/pattern envelope of an action
 * (even when no valid target currently stands on them).
 */
export function getActionRangeTiles(state: BattleState, ctx: ActionTargetContext): Coord[] {
  if (state.status !== 'playing') return [];

  if (ctx.kind === 'minion_ability') {
    const unit = state.units.find((u) => u.id === ctx.unitId);
    if (!unit || unit.hp <= 0 || unit.team !== 'player' || unit.kind !== 'minion') {
      return [];
    }
    const def = getMinionDef(unit.defId as MinionBlueprintId);
    const activeId = ctx.abilityId ?? unit.abilityId;
    const abilityMeta = def.abilities?.find((a) => a.id === activeId);
    const range = Math.max(1, abilityMeta?.range ?? def.abilityRange);
    return getAllTilesInRange(unit.pos, range, false);
  }

  const necro = state.units.find((u) => u.kind === 'necromancer' && u.hp > 0);
  if (!necro) return [];

  if (ctx.kind === 'spell') {
    const spellDef = getSpellDef(ctx.spellId);
    const effectiveRange = getEffectiveSpellRange(state, ctx.spellId);
    if (spellDef.targetKind === 'line') {
      const out: Coord[] = [];
      for (const dir of CARDINAL_DIRS) {
        for (let d = 1; d <= effectiveRange; d++) {
          const c = stepCoord(necro.pos, dir, d);
          if (!inBounds(c)) break;
          const t = getTileAt(state, c);
          if (!t || t.type === 'pillar') break;
          out.push(c);
        }
      }
      return out;
    }
    return getAllTilesInRange(necro.pos, effectiveRange, false);
  }

  if (ctx.kind === 'consumable') {
    const def = getConsumableDef(ctx.consumableId);
    if (def.targetKind === 'self') {
      return [{ ...necro.pos }];
    }
    return getAllTilesInRange(necro.pos, def.range, false);
  }

  // Sovereign spell
  const sovDef = getSovereignSpellDef(ctx.spellId);
  if (sovDef.targetKind === 'global') {
    const seen = new Set<string>();
    const out: Coord[] = [];
    const pushUnique = (c: Coord) => {
      const k = `${c.x},${c.y}`;
      if (!seen.has(k)) {
        seen.add(k);
        out.push({ ...c });
      }
    };
    for (const u of state.units) {
      if (u.hp > 0) pushUnique(u.pos);
    }
    for (const c of state.corpses) {
      pushUnique(c.pos);
    }
    return out;
  }

  return getAllTilesInRange(necro.pos, BOARD_SIZE * 2, true);
}

/**
 * Generates a 9x9 multi-elevation gothic encounter board (`height` in 0 | 1 | 2)
 * with 2-3 Soul Anchors, 3-4 Ancient Graves, ruined pillar walls, flanking braziers,
 * raised platforms, and sunken chasm/blight trenches, guaranteeing full walkability
 * between player zone (y = 6..8) and enemy zone (y = 0..3).
 */
export function generateEncounterBoard(
  biomeId: BiomeId,
  nodeType: MapNodeType,
  rng: () => number
): { tiles: TileState[][]; anchors: SoulAnchor[]; graves: Coord[] } {
  const tiles: TileState[][] = [];
  for (let y = 0; y < BOARD_SIZE; y++) {
    const row: TileState[] = [];
    for (let x = 0; x < BOARD_SIZE; x++) {
      row.push({ x, y, type: 'floor', height: 1 });
    }
    tiles.push(row);
  }

  const reserved = new Set<string>();
  const reserve = (c: Coord) => reserved.add(`${c.x},${c.y}`);
  const isFree = (c: Coord) => inBounds(c) && !reserved.has(`${c.x},${c.y}`);

  // Reserve primary player spawn cluster (y = 6..8)
  const playerReserved: Coord[] = [
    { x: 4, y: 7 },
    { x: 3, y: 7 },
    { x: 5, y: 7 },
    { x: 4, y: 8 },
    { x: 3, y: 6 },
    { x: 5, y: 6 },
  ];
  for (const c of playerReserved) reserve(c);

  // Reserve primary enemy spawn cluster (y = 0..1)
  const enemyReserved: Coord[] = [
    { x: 4, y: 1 },
    { x: 2, y: 1 },
    { x: 6, y: 1 },
    { x: 3, y: 0 },
    { x: 5, y: 0 },
  ];
  for (const c of enemyReserved) reserve(c);

  // Raised crypt platforms / cathedral daises (2-4 clusters at height: 2)
  const platformCount = 2 + Math.floor(rng() * 3); // 2..4
  const platformSeeds: Coord[] = [
    { x: 1, y: 2 },
    { x: 6, y: 2 },
    { x: 3, y: 4 },
    { x: 0, y: 5 },
    { x: 7, y: 5 },
    { x: 2, y: 6 },
    { x: 6, y: 6 },
  ];
  let platformsPlaced = 0;
  for (const seedPos of platformSeeds) {
    if (platformsPlaced >= platformCount) break;
    if (rng() < 0.25 && platformSeeds.length - platformsPlaced > platformCount) continue;
    const w = rng() < 0.6 ? 2 : 1;
    const h = rng() < 0.6 ? 2 : 1;
    for (let dy = 0; dy < h; dy++) {
      for (let dx = 0; dx < w; dx++) {
        const c = { x: seedPos.x + dx, y: seedPos.y + dy };
        if (inBounds(c)) {
          tiles[c.y]![c.x]!.height = 2;
        }
      }
    }
    platformsPlaced++;
  }

  // Place 2-3 Soul Anchors in player/midfield rows (y = 5..7)
  const anchorCount = nodeType === 'skirmish' ? 2 : 3;
  const anchorCandidates: Coord[] = [
    { x: 1, y: 6 },
    { x: 7, y: 6 },
    { x: 4, y: 5 },
    { x: 2, y: 5 },
    { x: 6, y: 5 },
    { x: 1, y: 7 },
  ];
  const anchors: SoulAnchor[] = [];
  for (const cand of anchorCandidates) {
    if (anchors.length >= anchorCount) break;
    if (!isFree(cand)) continue;
    if (anchors.length > 0 && rng() < 0.25 && anchorCandidates.length > anchorCount) continue;
    reserve(cand);
    anchors.push({
      id: `anchor_${anchors.length + 1}`,
      pos: { ...cand },
      hp: 3,
      maxHp: 3,
      shielded: false,
    });
  }
  for (const cand of anchorCandidates) {
    if (anchors.length >= anchorCount) break;
    if (!isFree(cand)) continue;
    reserve(cand);
    anchors.push({
      id: `anchor_${anchors.length + 1}`,
      pos: { ...cand },
      hp: 3,
      maxHp: 3,
      shielded: false,
    });
  }

  // Place 3-4 Ancient Grave tiles for Turn 1 corpses (y = 3..6)
  const graveCount = 3 + (rng() < 0.5 ? 1 : 0);
  const graves: Coord[] = [];
  let graveAttempts = 0;
  while (graves.length < graveCount && graveAttempts < 80) {
    graveAttempts++;
    const x = 1 + Math.floor(rng() * 7);
    const y = 3 + Math.floor(rng() * 4);
    const c = { x, y };
    if (!isFree(c)) continue;
    reserve(c);
    tiles[y]![x]!.type = 'grave';
    graves.push(c);
  }

  // Place multi-tile ruined pillar wall segments (2 segments of 2 pillars)
  const wallCandidates: Array<[Coord, Coord]> = [
    [{ x: 2, y: 3 }, { x: 2, y: 4 }],
    [{ x: 6, y: 3 }, { x: 6, y: 4 }],
    [{ x: 3, y: 2 }, { x: 4, y: 2 }],
    [{ x: 5, y: 5 }, { x: 6, y: 5 }],
  ];
  let wallsPlaced = 0;
  for (const [a, b] of wallCandidates) {
    if (wallsPlaced >= 2) break;
    if (rng() < 0.3 && wallCandidates.length - wallsPlaced > 2) continue;
    if (!isFree(a) || !isFree(b)) continue;
    reserve(a);
    reserve(b);
    tiles[a.y]![a.x]!.type = 'pillar';
    tiles[b.y]![b.x]!.type = 'pillar';
    wallsPlaced++;
  }

  // Flanking brazier torch sconces
  const brazierCandidates: Coord[] = [
    { x: 0, y: 3 },
    { x: 8, y: 3 },
    { x: 0, y: 5 },
    { x: 8, y: 5 },
    { x: 1, y: 2 },
    { x: 7, y: 2 },
  ];
  const targetBraziers = biomeId === 'radiant_cathedral' ? 4 : 2;
  let braziersPlaced = 0;
  for (const bc of brazierCandidates) {
    if (braziersPlaced >= targetBraziers) break;
    if (!isFree(bc)) continue;
    reserve(bc);
    tiles[bc.y]![bc.x]!.type = 'brazier';
    braziersPlaced++;
  }

  // Biome terrain: sunken trenches (chasm / blight at height 0) & cracked flagstones
  const terrainPlan: Array<{ type: TileType; count: number; minY: number; maxY: number }> =
    biomeId === 'ash_crypts'
      ? [
          { type: 'cracked', count: 5, minY: 1, maxY: 6 },
          { type: 'chasm', count: 3, minY: 2, maxY: 5 },
          { type: 'blight', count: 2, minY: 2, maxY: 5 },
        ]
      : biomeId === 'sunken_reliquary'
        ? [
            { type: 'blight', count: 5, minY: 1, maxY: 6 },
            { type: 'chasm', count: 4, minY: 2, maxY: 5 },
            { type: 'cracked', count: 3, minY: 1, maxY: 6 },
          ]
        : [
            { type: 'cracked', count: 4, minY: 1, maxY: 6 },
            { type: 'chasm', count: 3, minY: 2, maxY: 5 },
            { type: 'pillar', count: 2, minY: 2, maxY: 5 },
          ];

  for (const item of terrainPlan) {
    let placed = 0;
    let tries = 0;
    while (placed < item.count && tries < 80) {
      tries++;
      const x = Math.floor(rng() * BOARD_SIZE);
      const y = item.minY + Math.floor(rng() * (item.maxY - item.minY + 1));
      const c = { x, y };
      if (!isFree(c)) continue;
      if ((item.type === 'pillar' || item.type === 'chasm') && y >= 6) continue;
      reserve(c);
      tiles[y]![x]!.type = item.type;
      if (item.type === 'chasm' || item.type === 'blight') {
        tiles[y]![x]!.height = 0;
      }
      placed++;
    }
  }

  // Guarantee full walkability between player zone (4,7) and enemy zone (y = 0..3)
  const anchorSet = new Set(anchors.map((a) => `${a.pos.x},${a.pos.y}`));
  const isWalkable = (c: Coord): boolean => {
    const t = tiles[c.y]?.[c.x];
    if (!t) return false;
    if (t.type === 'pillar' || t.type === 'chasm') return false;
    if (anchorSet.has(`${c.x},${c.y}`)) return false;
    return true;
  };

  const canReachEnemyZone = (): boolean => {
    const visited = new Set<string>(['4,7']);
    const queue: Coord[] = [{ x: 4, y: 7 }];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      if (cur.y <= 2) return true;
      for (const n of getAdjacentCoords(cur)) {
        const key = `${n.x},${n.y}`;
        if (visited.has(key) || !isWalkable(n)) continue;
        visited.add(key);
        queue.push(n);
      }
    }
    return false;
  };

  if (!canReachEnemyZone()) {
    for (let y = 1; y <= 7; y++) {
      const c = { x: 4, y };
      if (anchorSet.has(`${c.x},${c.y}`)) continue;
      const t = tiles[y]![4]!;
      if (t.type === 'pillar' || t.type === 'chasm') {
        t.type = 'floor';
        t.height = 1;
      }
    }
  }

  return { tiles, anchors, graves };
}
