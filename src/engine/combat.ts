import type {
  AnimationEvent,
  BattleState,
  BiomeId,
  CombatLogEntry,
  Coord,
  CorpseNode,
  Direction,
  GoreDecal,
  MapNode,
  MinionBlueprintId,
  PlayerAction,
  RunState,
  SovereignSpellId,
  StatusEffect,
  StatusType,
  Unit,
} from './types.ts';
import {
  getAspectDef,
  getConsumableDef,
  getEnemyDef,
  getMinionDef,
  getSovereignSpellDef,
  getSpellDef,
} from '../data/index.ts';
import {
  BOARD_SIZE,
  canUnitLandOn,
  coordEq,
  findLandingSpotBeside,
  getAdjacentCoords,
  getAnchorAt,
  getCorpseAt,
  getDirection,
  getEffectiveMinionAbilityApCost,
  getEffectiveSovereignManaCost,
  getEffectiveSpellRange,
  getNeighbors8,
  getRaiseSoulCost,
  getReachableTileInfos,
  getStatusValue,
  getTileAt,
  getUnitAt,
  getValidActionTargets,
  hasStatus,
  inBounds,
  isFlanking,
  isUnitAirborne,
  manhattan,
  matchesDomain,
  oppositeDirection,
  stepCoord,
} from './board.ts';
import { computeEnemyIntents, computeLiveIntentTiles } from './intent.ts';
import { createRng, pick } from './rng.ts';
import { generateEncounterBoard } from './board.ts';

let idCounter = 1;
function nextId(prefix: string): string {
  idCounter += 1;
  return `${prefix}_${idCounter}`;
}

export function cloneBattleState(state: BattleState): BattleState {
  return structuredClone(state);
}

function serializeSnapshot(state: BattleState): string {
  const copy = { ...state, turnStartSnapshot: undefined };
  return JSON.stringify(copy);
}

export function addStatus(unit: Unit, status: StatusEffect): void {
  const existing = unit.statuses.find((s) => s.type === status.type);
  if (existing) {
    existing.value = Math.max(existing.value, status.value);
    if (status.duration !== undefined) {
      existing.duration = Math.max(existing.duration ?? 0, status.duration);
    }
  } else {
    unit.statuses.push({ ...status });
  }
}

function consumeOneStatus(unit: Unit, type: StatusType): boolean {
  const idx = unit.statuses.findIndex((s) => s.type === type && s.value > 0);
  if (idx === -1) return false;
  const s = unit.statuses[idx]!;
  s.value -= 1;
  if (s.value <= 0) {
    unit.statuses.splice(idx, 1);
  }
  return true;
}

function addGoreDecal(state: BattleState, decal: Omit<GoreDecal, 'seed'>): void {
  const seed =
    (state.rngSeed +
      state.turn * 97 +
      decal.pos.x * 13 +
      decal.pos.y * 31 +
      state.goreDecals.length * 7) >>>
    0;
  state.goreDecals.push({ ...decal, seed });
  if (state.goreDecals.length > 80) {
    state.goreDecals.splice(0, state.goreDecals.length - 80);
  }
}

function addCombatLog(
  state: BattleState,
  tone: CombatLogEntry['tone'],
  text: string
): void {
  if (!state.combatLog) state.combatLog = [];
  const nextIdVal = (state.combatLog[state.combatLog.length - 1]?.id ?? 0) + 1;
  state.combatLog.push({ id: nextIdVal, turn: state.turn, tone, text });
  if (state.combatLog.length > 60) {
    state.combatLog.splice(0, state.combatLog.length - 60);
  }
}

function spawnCorpseIfValid(
  state: BattleState,
  events: AnimationEvent[],
  pos: Coord,
  sourceName: string,
  empowered: boolean
): void {
  const tile = getTileAt(state, pos);
  if (!tile || tile.type === 'chasm' || tile.type === 'brazier') return;
  if (getCorpseAt(state, pos)) return;
  const corpse: CorpseNode = {
    id: nextId('corpse'),
    pos: { ...pos },
    empowered,
    sourceName,
  };
  state.corpses.push(corpse);
  events.push({
    type: 'corpse_drop',
    pos: { ...pos },
    corpseId: corpse.id,
    sourceName,
  });
}

function killUnit(
  state: BattleState,
  events: AnimationEvent[],
  unit: Unit,
  opts: {
    chasm?: boolean;
    noCorpse?: boolean;
    viaSpell?: boolean;
    viaDetonate?: boolean;
    viaEnv?: boolean;
    empoweredCorpse?: boolean;
  } = {}
): void {
  unit.hp = 0;
  state.intents = state.intents.filter((it) => it.unitId !== unit.id);

  if (opts.chasm) {
    events.push({ type: 'chasm_fall', unitId: unit.id, pos: { ...unit.pos } });
    addCombatLog(state, 'gore', `${unit.name} plummeted into a chasm!`);
  } else if (unit.kind !== 'bone_wall') {
    addCombatLog(state, unit.team === 'enemy' ? 'player' : 'enemy', `${unit.name} was slain.`);
  }

  if (unit.team === 'enemy') {
    state.stats.kills += 1;
    // Vampiric Chalice: first enemy killed each battle heals the Necromancer for 1 HP
    if (state.stats.kills === 1 && state.relicIds.includes('vampiric_chalice')) {
      const necro = state.units.find((u) => u.kind === 'necromancer' && u.hp > 0);
      if (necro && necro.hp < necro.maxHp) {
        necro.hp = Math.min(necro.maxHp, necro.hp + 1);
        events.push({ type: 'heal', unitId: necro.id, pos: { ...necro.pos }, amount: 1 });
      }
    }
    if (opts.viaDetonate && state.unlockedSkills.includes('alc_volatile_brew')) {
      state.souls = Math.max(state.souls, Math.min(state.maxSouls, state.souls + 1));
    }
    if (state.unlockedSkills.includes('alc_sanguine_distill')) {
      state.mana = Math.min(state.maxMana, state.mana + 4);
    }
  } else if (unit.team === 'player' && unit.kind === 'minion') {
    // Ossuary Bell: gain +1 Soul whenever an allied minion is destroyed
    if (state.relicIds.includes('ossuary_bell')) {
      state.souls = Math.max(state.souls, Math.min(state.maxSouls, state.souls + 1));
    }
  }

  if (!opts.chasm && !opts.noCorpse && unit.kind !== 'bone_wall') {
    addGoreDecal(state, { pos: { ...unit.pos }, kind: 'pool', intensity: 3 });
    addGoreDecal(state, { pos: { ...unit.pos }, kind: 'bones', intensity: 2 });
    spawnCorpseIfValid(
      state,
      events,
      unit.pos,
      unit.name,
      opts.empoweredCorpse ?? !!unit.elite
    );
  }
}

function damageAnchor(
  state: BattleState,
  events: AnimationEvent[],
  anchorId: string,
  amount: number
): void {
  const anchor = state.anchors.find((a) => a.id === anchorId && a.hp > 0);
  if (!anchor || amount <= 0) return;
  if (anchor.shielded) {
    anchor.shielded = false;
    events.push({
      type: 'anchor_hit',
      anchorId: anchor.id,
      pos: { ...anchor.pos },
      amount: 0,
      shielded: true,
    });
    return;
  }
  const actual = Math.min(anchor.hp, amount);
  anchor.hp = Math.max(0, anchor.hp - actual);
  state.phylacteryIntegrity = Math.max(0, state.phylacteryIntegrity - amount);
  state.stats.anchorDamageTaken += amount;
  events.push({
    type: 'anchor_hit',
    anchorId: anchor.id,
    pos: { ...anchor.pos },
    amount,
    shielded: false,
  });
}

export function applyDamageToUnit(
  state: BattleState,
  events: AnimationEvent[],
  target: Unit,
  rawAmount: number,
  opts: {
    sourceTeam?: 'player' | 'enemy';
    attackerPos?: Coord;
    isDirectAttack?: boolean;
    fromMinion?: boolean;
    viaSpell?: boolean;
    viaDetonate?: boolean;
    viaEnv?: boolean;
    kind?: string;
  } = {}
): number {
  if (target.hp <= 0 || rawAmount <= 0) return 0;

  if (consumeOneStatus(target, 'shield')) {
    events.push({
      type: 'damage',
      unitId: target.id,
      pos: { ...target.pos },
      amount: 0,
      lethal: false,
      kind: 'shield_blocked',
    });
    return 0;
  }

  let dmg = rawAmount;
  let flanked = false;
  if (opts.attackerPos) {
    const atkTile = getTileAt(state, opts.attackerPos);
    const tgtTile = getTileAt(state, target.pos);
    if (atkTile && tgtTile && atkTile.height > tgtTile.height) {
      dmg += 1;
    }
    if (opts.isDirectAttack && isFlanking(state, opts.attackerPos, target)) {
      flanked = true;
      const flankBonus =
        opts.sourceTeam === 'player' && state.unlockedSkills.includes('flanking_cruelty') ? 2 : 1;
      dmg += flankBonus;
    }
  }
  const armor = getStatusValue(target, 'armored') + (target.defenseMode ? 2 : 0);
  if (armor > 0) {
    dmg = Math.max(0, dmg - armor);
  }
  if (opts.kind === 'detonate' && armor > 0 && state.relicIds.includes('volatile_marrow')) {
    dmg += 1;
  }

  const actual = Math.min(target.hp, dmg);
  target.hp -= actual;
  const lethal = target.hp <= 0;

  if (actual > 0) {
    addGoreDecal(state, {
      pos: { ...target.pos },
      kind: 'blood',
      intensity: Math.min(3, actual),
    });
    if (flanked) {
      addCombatLog(state, 'gore', `FLANK! ${target.name} takes ${actual} dmg.`);
    }
  }

  events.push({
    type: 'damage',
    unitId: target.id,
    pos: { ...target.pos },
    amount: actual,
    lethal,
    kind: opts.kind,
  });

  if (
    !lethal &&
    target.defId === 'boss_grand_inquisitor' &&
    target.hp <= Math.floor(target.maxHp / 2) &&
    target.bossPhase !== 2
  ) {
    target.bossPhase = 2;
    events.push({
      type: 'boss_phase',
      unitId: target.id,
      pos: { ...target.pos },
      phase: 2,
      label: 'Radiant Wrath',
    });
    addCombatLog(state, 'enemy', `${target.name} enters Phase 2: Radiant Wrath!`);
  }

  if (lethal) {
    killUnit(state, events, target, {
      chasm: false,
      viaSpell: opts.viaSpell,
      viaDetonate: opts.viaDetonate,
      viaEnv: opts.viaEnv,
    });
  } else if (
    opts.fromMinion &&
    opts.sourceTeam === 'player' &&
    target.team === 'enemy' &&
    state.unlockedSkills.includes('alc_plague_touch')
  ) {
    addStatus(target, { type: 'blighted', value: 1, duration: 2 });
    events.push({
      type: 'status',
      unitId: target.id,
      pos: { ...target.pos },
      status: 'blighted',
      value: 1,
    });
  }

  return actual;
}

export function pushUnit(
  state: BattleState,
  events: AnimationEvent[],
  unit: Unit,
  dir: Direction,
  distance: number,
  opts: {
    sourceTeam?: 'player' | 'enemy';
    bumpBonus?: number;
    viaSpell?: boolean;
  } = {}
): void {
  if (unit.hp <= 0 || distance <= 0 || unit.defenseMode) return;

  const brandBonus = state.relicIds.includes('inquisitor_brand') ? 1 : 0;
  const extraBump = (opts.bumpBonus ?? 0) + brandBonus;

  for (let step = 0; step < distance; step++) {
    if (unit.hp <= 0) break;
    const from = { ...unit.pos };
    const next = stepCoord(from, dir, 1);

    if (!inBounds(next)) {
      break;
    }

    const tile = getTileAt(state, next);
    if (!tile || tile.type === 'pillar') {
      const bumpDmg = 1 + extraBump;
      events.push({ type: 'bump', unitId: unit.id, pos: next, damage: bumpDmg });
      applyDamageToUnit(state, events, unit, bumpDmg, {
        sourceTeam: opts.sourceTeam,
        viaEnv: true,
        viaSpell: opts.viaSpell,
        kind: 'bump',
      });
      break;
    }

    const anchor = getAnchorAt(state, next);
    if (anchor) {
      const bumpDmg = 1 + extraBump;
      events.push({ type: 'bump', unitId: unit.id, pos: next, damage: bumpDmg });
      applyDamageToUnit(state, events, unit, bumpDmg, {
        sourceTeam: opts.sourceTeam,
        viaEnv: true,
        viaSpell: opts.viaSpell,
        kind: 'bump',
      });
      damageAnchor(state, events, anchor.id, 1);
      break;
    }

    const blocker = getUnitAt(state, next);
    if (blocker) {
      const pushedBump = 1 + extraBump;
      const blockerBump = 1 + brandBonus;
      events.push({
        type: 'bump',
        unitId: unit.id,
        pos: next,
        otherUnitId: blocker.id,
        damage: pushedBump,
      });
      applyDamageToUnit(state, events, unit, pushedBump, {
        sourceTeam: opts.sourceTeam,
        viaEnv: true,
        viaSpell: opts.viaSpell,
        kind: 'bump',
      });
      applyDamageToUnit(state, events, blocker, blockerBump, {
        sourceTeam: opts.sourceTeam,
        viaEnv: true,
        viaSpell: opts.viaSpell,
        kind: 'bump',
      });
      break;
    }

    // Tile is open: move unit
    unit.pos = { ...next };
    events.push({ type: 'push', unitId: unit.id, from, to: { ...next }, dir });

    if (tile.type === 'cracked') {
      tile.type = 'chasm';
      tile.height = 0;
    }

    if (tile.type === 'chasm' && !isUnitAirborne(unit)) {
      killUnit(state, events, unit, {
        chasm: true,
        viaSpell: opts.viaSpell,
        viaEnv: true,
      });
      break;
    }
  }
}

export function groundUnit(
  state: BattleState,
  events: AnimationEvent[],
  target: Unit,
  duration = 2
): void {
  if (target.hp <= 0 || !isUnitAirborne(target)) return;

  const crashDmg = 1 + (state.unlockedSkills.includes('wea_anti_air_chains') ? 2 : 0);

  addStatus(target, { type: 'grounded', value: 1, duration });
  events.push({
    type: 'status',
    unitId: target.id,
    pos: { ...target.pos },
    status: 'grounded',
    value: 1,
  });
  events.push({
    type: 'ground_slam',
    unitId: target.id,
    pos: { ...target.pos },
    crashDamage: crashDmg,
  });
  addCombatLog(state, 'player', `${target.name} GROUNDED (+${crashDmg} Crash)!`);

  const tile = getTileAt(state, target.pos);
  if (tile && tile.type === 'chasm') {
    killUnit(state, events, target, { chasm: true, viaEnv: true });
    return;
  }

  applyDamageToUnit(state, events, target, crashDmg, {
    sourceTeam: 'player',
    viaEnv: true,
    kind: 'ground_slam',
  });
}

function createMinionUnit(
  state: BattleState,
  blueprintId: MinionBlueprintId,
  pos: Coord,
  empoweredCorpse: boolean,
  forceTier?: 1 | 2
): Unit {
  const def = getMinionDef(blueprintId);
  const tier = forceTier ?? state.minionTiers[blueprintId] ?? 1;
  const tierHp = tier === 2 ? def.tier2HpBonus : 0;
  const lichHp =
    blueprintId === 'bone_vanguard' && state.relicIds.includes('lich_signet') ? 1 : 0;
  const ossifiedHp = state.unlockedSkills.includes('ossified_marrow') ? 1 : 0;
  const empoweredHp = empoweredCorpse ? 1 : 0;
  const totalHp = def.hp + tierHp + lichHp + ossifiedHp + empoweredHp;
  const skyMove =
    def.flying && state.unlockedSkills.includes('wea_sky_dominion') ? 1 : 0;

  const statuses: StatusEffect[] = [];
  if (def.armored) {
    statuses.push({ type: 'armored', value: 1 });
  }
  if (
    (blueprintId === 'bone_vanguard' || blueprintId === 'ossuary_colossus') &&
    state.unlockedSkills.includes('sov_armored_vanguard')
  ) {
    statuses.push({ type: 'armored', value: 1 });
  }
  if (empoweredCorpse) {
    statuses.push({ type: 'empowered', value: 1 });
  }
  if (
    state.aspectId === 'bone_sovereign' ||
    state.upgradedSpells.includes('raise_dead')
  ) {
    statuses.push({ type: 'shield', value: 1 });
  }

  return {
    id: nextId('minion'),
    defId: blueprintId,
    name: def.name,
    team: 'player',
    kind: 'minion',
    pos: { ...pos },
    hp: totalHp,
    maxHp: totalHp,
    moveRange: def.moveRange + skyMove,
    flying: def.flying,
    hasMoved: false,
    hasActed: false,
    ap: 3,
    maxAp: 3,
    defenseMode: false,
    statuses,
    facing: 'N',
    abilityId: def.abilities?.[0]?.id ?? def.abilityId,
    secondaryAbilityId: def.abilities?.[1]?.id,
  };
}

function createEnemyUnit(
  _state: BattleState,
  enemyDefId: string,
  pos: Coord,
  elite: boolean,
  difficulty: RunState['difficulty']
): Unit {
  const def = getEnemyDef(enemyDefId);
  const hpBonus = (elite ? 2 : 0) + (difficulty === 'torment' ? 1 : 0);
  const totalHp = def.hp + hpBonus;
  const statuses: StatusEffect[] = [];
  if (def.armored) {
    statuses.push({ type: 'armored', value: 1 });
  }

  return {
    id: nextId('enemy'),
    defId: def.id,
    name: elite ? `Elite ${def.name}` : def.name,
    team: 'enemy',
    kind: def.isBoss ? 'boss' : 'enemy',
    pos: { ...pos },
    hp: totalHp,
    maxHp: totalHp,
    moveRange: def.moveRange,
    flying: def.flying,
    hasMoved: false,
    hasActed: false,
    ap: 3,
    maxAp: 3,
    defenseMode: false,
    statuses,
    elite,
    bossPhase: def.isBoss ? 1 : undefined,
    facing: 'S',
    abilityId: def.intentKind,
  };
}

function detonateAt(
  state: BattleState,
  events: AnimationEvent[],
  pos: Coord,
  opts: { isChain?: boolean; sacrificeMinionId?: string; bonusDamage?: number } = {}
): void {
  const corpseIdx = state.corpses.findIndex((c) => coordEq(c.pos, pos));
  const corpse = corpseIdx >= 0 ? state.corpses[corpseIdx] : undefined;

  // CRITICAL: Remove detonating corpse BEFORE recursing to prevent infinite loops
  if (corpseIdx >= 0) {
    state.corpses.splice(corpseIdx, 1);
  }

  if (opts.sacrificeMinionId) {
    const sacrificed = state.units.find((u) => u.id === opts.sacrificeMinionId);
    if (sacrificed && sacrificed.hp > 0) {
      sacrificed.hp = 0;
    }
  }

  const isAlchemist = state.aspectId === 'corpse_alchemist';
  const isUpgraded = state.upgradedSpells.includes('corpse_detonation');
  const alcBrewBonus = state.unlockedSkills.includes('alc_volatile_brew') ? 1 : 0;
  const dmg =
    2 +
    (isAlchemist ? 1 : 0) +
    (isUpgraded ? 1 : 0) +
    (corpse?.empowered ? 1 : 0) +
    alcBrewBonus +
    (opts.bonusDamage ?? 0);

  const neighbors = isAlchemist ? getNeighbors8(pos) : getAdjacentCoords(pos);
  const blastTiles = [{ ...pos }, ...neighbors];

  state.stats.detonations += 1;
  events.push({
    type: 'detonate',
    pos: { ...pos },
    radius: 1,
    tiles: blastTiles,
    chain: opts.isChain,
  });
  addCombatLog(
    state,
    'gore',
    opts.isChain ? `Chain detonation at (${pos.x},${pos.y})!` : `Corpse detonated for ${dmg} dmg.`
  );

  addGoreDecal(state, { pos: { ...pos }, kind: 'scorch', intensity: 3 });
  addGoreDecal(state, { pos: { ...pos }, kind: 'pool', intensity: 3 });
  for (const nc of neighbors) {
    addGoreDecal(state, { pos: { ...nc }, kind: 'blood', intensity: 2 });
  }

  if (state.relicIds.includes('volatile_marrow')) {
    for (const tc of blastTiles) {
      const tile = getTileAt(state, tc);
      if (tile && (tile.type === 'floor' || tile.type === 'grave')) {
        tile.type = 'blight';
      }
    }
  }

  // Snapshot adjacent corpses to chain onto (all existing corpses on blastTiles)
  const chainTargets: Coord[] = [];
  for (const tileCoord of neighbors) {
    if (getCorpseAt(state, tileCoord)) {
      chainTargets.push({ ...tileCoord });
    }
  }

  // Damage all living units in blast area & push neighbors outward
  const toPush: Array<{ unit: Unit; dir: Direction }> = [];
  for (const tileCoord of blastTiles) {
    const u = getUnitAt(state, tileCoord);
    if (u && u.hp > 0) {
      applyDamageToUnit(state, events, u, dmg, {
        sourceTeam: 'player',
        viaSpell: true,
        viaDetonate: true,
        kind: 'detonate',
      });
      if (u.hp > 0 && !coordEq(tileCoord, pos)) {
        toPush.push({ unit: u, dir: getDirection(pos, tileCoord) });
      }
    }
  }

  for (const item of toPush) {
    if (item.unit.hp > 0) {
      pushUnit(state, events, item.unit, item.dir, 1, {
        sourceTeam: 'player',
        viaSpell: true,
      });
    }
  }

  // Recurse onto adjacent corpses (checking they still exist in state.corpses)
  for (const chainPos of chainTargets) {
    if (getCorpseAt(state, chainPos)) {
      detonateAt(state, events, chainPos, {
        isChain: true,
        bonusDamage: opts.bonusDamage,
      });
    }
  }
}

export function evaluateBattleOutcome(state: BattleState, events: AnimationEvent[]): void {
  if (state.status !== 'playing') return;

  const necro = state.units.find((u) => u.kind === 'necromancer');
  if (!necro || necro.hp <= 0) {
    state.status = 'defeat';
    state.defeatReason = 'The Necromancer has fallen.';
    events.push({ type: 'banner', label: 'DEFEAT — Necromancer Fallen', tone: 'defeat' });
    return;
  }

  if (state.phylacteryIntegrity <= 0) {
    state.status = 'defeat';
    state.defeatReason = 'Phylactery Integrity shattered.';
    events.push({ type: 'banner', label: 'DEFEAT — Phylactery Shattered', tone: 'defeat' });
    return;
  }

  if (state.objective === 'boss') {
    const livingBoss = state.units.some((u) => u.kind === 'boss' && u.hp > 0);
    if (!livingBoss) {
      state.status = 'victory';
      events.push({ type: 'banner', label: 'BOSS VANQUISHED', tone: 'victory' });
    }
    return;
  }

  const livingEnemies = state.units.some((u) => u.team === 'enemy' && u.hp > 0);
  if (!livingEnemies && state.rifts.length === 0) {
    state.status = 'victory';
    events.push({ type: 'banner', label: 'VICTORY', tone: 'victory' });
  }
}

function findFreeTileNear(
  state: BattleState,
  candidates: Coord[],
  flying = false
): Coord | null {
  for (const c of candidates) {
    if (!inBounds(c)) continue;
    const t = getTileAt(state, c);
    if (!t || t.type === 'pillar') continue;
    if (t.type === 'chasm' && !flying) continue;
    if (getAnchorAt(state, c) || getUnitAt(state, c)) continue;
    return c;
  }
  return null;
}

function getBiomeEnemyPool(biomeId: BiomeId): string[] {
  switch (biomeId) {
    case 'ash_crypts':
      return [
        'footman',
        'arbalest',
        'flagellant',
        'shieldbearer',
        'purifier',
        'iron_cherub',
        'censer_seraph',
      ];
    case 'sunken_reliquary':
      return [
        'footman',
        'arbalest',
        'shieldbearer',
        'purifier',
        'sun_acolyte',
        'paladin_lancer',
        'choir_cantor',
        'iron_cherub',
        'censer_seraph',
        'radiant_valkyrie',
        'astral_cantor',
      ];
    case 'radiant_cathedral':
      return [
        'shieldbearer',
        'purifier',
        'sun_acolyte',
        'paladin_lancer',
        'choir_cantor',
        'zealot',
        'templar_captain',
        'radiant_valkyrie',
        'astral_cantor',
      ];
  }
}

function getBossIdForBiome(biomeId: BiomeId): string {
  switch (biomeId) {
    case 'ash_crypts':
      return 'boss_reliquary_warden';
    case 'sunken_reliquary':
      return 'boss_abbot_censer';
    case 'radiant_cathedral':
      return 'boss_grand_inquisitor';
  }
}

/**
 * Initializes a fresh BattleState from RunState, MapNode, and seed.
 */
export function initBattle(
  run: RunState,
  node: MapNode,
  seed: number
): { state: BattleState; events: AnimationEvent[] } {
  const rng = createRng(seed);
  const aspect = getAspectDef(run.aspectId);
  const { tiles, anchors, graves } = generateEncounterBoard(node.biomeId, node.type, rng);

  if (run.relicIds.includes('anchor_ward') && anchors[0]) {
    anchors[0].shielded = true;
  }

  const maxSouls = run.maxSouls + (run.relicIds.includes('crown_of_ash') ? 1 : 0);
  const startingSouls = Math.min(
    maxSouls,
    run.startingSouls +
      (run.relicIds.includes('lich_signet') ? 1 : 0) +
      (run.relicIds.includes('crown_of_ash') ? 1 : 0)
  );

  const state: BattleState = {
    turn: 1,
    objective: node.type === 'boss' ? 'boss' : 'purge',
    objectiveLabel:
      node.type === 'boss'
        ? `Slay ${getEnemyDef(getBossIdForBiome(node.biomeId)).name}`
        : 'Purge All Crusaders',
    biomeId: node.biomeId,
    width: 9,
    height: 9,
    tiles,
    units: [],
    corpses: [],
    anchors,
    rifts: [],
    goreDecals: [],
    intents: [],
    souls: startingSouls,
    maxSouls,
    phylacteryIntegrity: run.phylacteryIntegrity,
    maxPhylacteryIntegrity: run.maxPhylacteryIntegrity,
    resetsRemaining: 1 + (run.relicIds.includes('whispering_skull') ? 1 : 0),
    status: 'playing',
    aspectId: run.aspectId,
    relicIds: [...run.relicIds],
    spellIds: [...run.spellIds],
    upgradedSpells: [...run.upgradedSpells],
    minionTiers: { ...run.minionTiers },
    consumables: [...(run.consumables ?? [])],
    maxConsumables: run.maxConsumables ?? 3,
    mana: run.mana ?? 60,
    maxMana: run.maxMana ?? 60,
    sovereignSpellIds: [...(run.sovereignSpellIds ?? [])],
    sovereignCastUsed: false,
    unlockedSkills: [...(run.unlockedSkills ?? [])],
    combatLog: [],
    stats: {
      kills: 0,
      raised: 0,
      detonations: 0,
      friendlyFireHits: 0,
      anchorDamageTaken: 0,
    },
    rngSeed: seed,
  };

  const events: AnimationEvent[] = [];

  // Spawn Necromancer (9x9 player backline y = 7..8)
  const necroPos =
    findFreeTileNear(state, [
      { x: 4, y: 7 },
      { x: 4, y: 8 },
      { x: 3, y: 7 },
      { x: 5, y: 7 },
      { x: 3, y: 8 },
    ]) ?? { x: 4, y: 7 };

  const spectralCloak = state.unlockedSkills.includes('wea_spectral_cloak');
  state.units.push({
    id: 'necro',
    defId: aspect.id,
    name: aspect.name,
    team: 'player',
    kind: 'necromancer',
    pos: necroPos,
    hp: run.necromancerMaxHp,
    maxHp: run.necromancerMaxHp,
    moveRange: 3,
    flying: false,
    hasMoved: false,
    hasActed: false,
    ap: spectralCloak ? 4 : 3,
    maxAp: 3,
    defenseMode: false,
    statuses: spectralCloak ? [{ type: 'shield', value: 1 }] : [],
    facing: 'N',
    abilityId: 'spellbook',
  });

  // Spawn starting retinue
  const minionSpots: Coord[] = [
    { x: 3, y: 7 },
    { x: 5, y: 7 },
    { x: 3, y: 6 },
    { x: 5, y: 6 },
    { x: 4, y: 6 },
    { x: 2, y: 7 },
  ];
  const retinueList =
    run.startingRetinue && run.startingRetinue.length > 0
      ? run.startingRetinue
      : aspect.startingMinions;
  const forceStartTier2 = state.unlockedSkills.includes('retinue_slot_3') ? 2 : undefined;
  const undyingGuard = state.unlockedSkills.includes('sov_undying_guard');

  for (const bpId of retinueList) {
    const def = getMinionDef(bpId);
    const spot = findFreeTileNear(state, minionSpots, def.flying);
    if (spot) {
      const m = createMinionUnit(state, bpId, spot, false, forceStartTier2);
      if (undyingGuard && (bpId === 'bone_vanguard' || bpId === 'ossuary_colossus')) {
        m.maxHp += 2;
        m.hp += 2;
        addStatus(m, { type: 'shield', value: 1 });
      }
      state.units.push(m);
    }
  }

  // Spawn Ancient Grave corpses
  for (const g of graves) {
    if (!getCorpseAt(state, g)) {
      state.corpses.push({
        id: nextId('corpse'),
        pos: { ...g },
        empowered: false,
        sourceName: 'Ancient Grave',
      });
    }
  }
  if (state.unlockedSkills.includes('alc_mass_graves')) {
    const extraGravePool: Coord[] = [
      { x: 2, y: 4 },
      { x: 6, y: 4 },
      { x: 3, y: 5 },
      { x: 5, y: 5 },
      { x: 1, y: 4 },
      { x: 7, y: 4 },
    ];
    let added = 0;
    for (const c of extraGravePool) {
      if (added >= 2) break;
      const t = getTileAt(state, c);
      if (
        t &&
        t.type !== 'pillar' &&
        t.type !== 'chasm' &&
        !getUnitAt(state, c) &&
        !getAnchorAt(state, c) &&
        !getCorpseAt(state, c)
      ) {
        state.corpses.push({
          id: nextId('corpse'),
          pos: { ...c },
          empowered: false,
          sourceName: 'Mass Grave',
        });
        added++;
      }
    }
  }
  if (run.relicIds.includes('graveyard_soil')) {
    const extraPos = findFreeTileNear(state, [
      { x: 4, y: 4 },
      { x: 3, y: 4 },
      { x: 5, y: 4 },
      { x: 4, y: 5 },
    ]);
    if (extraPos && !getCorpseAt(state, extraPos)) {
      state.corpses.push({
        id: nextId('corpse'),
        pos: extraPos,
        empowered: false,
        sourceName: 'Graveyard Soil',
      });
    }
  }

  // Spawn Enemies (scaled for 9x9 + 11-floor spire progression)
  const pool = getBiomeEnemyPool(node.biomeId);
  const enemySpots: Coord[] = [
    { x: 2, y: 1 },
    { x: 4, y: 1 },
    { x: 6, y: 1 },
    { x: 1, y: 1 },
    { x: 7, y: 1 },
    { x: 3, y: 0 },
    { x: 5, y: 0 },
    { x: 0, y: 1 },
    { x: 8, y: 1 },
  ];
  const riftSpots: Coord[] = [
    { x: 1, y: 2 },
    { x: 7, y: 2 },
    { x: 4, y: 2 },
    { x: 2, y: 3 },
    { x: 6, y: 3 },
  ];

  const floorRow = node.row ?? 0;

  if (node.type === 'boss') {
    const bossId = getBossIdForBiome(node.biomeId);
    const bossPos = findFreeTileNear(state, [{ x: 4, y: 1 }, { x: 4, y: 0 }, { x: 3, y: 1 }]);
    if (bossPos) {
      state.units.push(createEnemyUnit(state, bossId, bossPos, false, run.difficulty));
    }
    const escortCount = 2 + (run.zoneIndex >= 1 ? 1 : 0);
    for (let i = 0; i < escortCount; i++) {
      const eId = pick(rng, pool);
      const def = getEnemyDef(eId);
      const pos = findFreeTileNear(state, enemySpots, def.flying);
      if (pos) {
        state.units.push(createEnemyUnit(state, eId, pos, false, run.difficulty));
      }
    }
    if (run.zoneIndex >= 1) {
      const rPos = findFreeTileNear(state, riftSpots);
      if (rPos) {
        state.rifts.push({
          id: nextId('rift'),
          pos: rPos,
          enemyDefId: pick(rng, pool),
          elite: false,
          turnsUntilSpawn: 2,
        });
      }
    }
  } else {
    const isLateFloor = floorRow >= 7 || node.type === 'elite';
    const isMidFloor = floorRow >= 4 && floorRow <= 6;
    const baseCount = isLateFloor ? 4 + (run.zoneIndex >= 1 ? 1 : 0) : isMidFloor ? 4 : 3;
    const count = Math.min(5, baseCount + (run.difficulty === 'torment' ? 1 : 0));

    for (let i = 0; i < count; i++) {
      const eId = i === 0 ? pool[0]! : pick(rng, pool);
      const def = getEnemyDef(eId);
      const pos = findFreeTileNear(state, enemySpots, def.flying);
      if (pos) {
        const isElite =
          (node.type === 'elite' && i < 2) || (floorRow >= 7 && run.zoneIndex >= 1 && i === 0);
        state.units.push(createEnemyUnit(state, eId, pos, isElite, run.difficulty));
      }
    }

    // Starting Spawn Rifts on mid/late/elite floors
    const riftCount =
      node.type === 'elite' || floorRow >= 7 ? (run.zoneIndex >= 1 ? 2 : 1) : isMidFloor ? 1 : 0;
    for (let r = 0; r < riftCount; r++) {
      const rPos = findFreeTileNear(
        state,
        riftSpots.filter((c) => !state.rifts.some((rf) => coordEq(rf.pos, c)))
      );
      if (rPos) {
        state.rifts.push({
          id: nextId('rift'),
          pos: rPos,
          enemyDefId: pick(rng, pool),
          elite: false,
          turnsUntilSpawn: r === 0 && isLateFloor ? 1 : 2,
        });
      }
    }

    // Occasional starting bone_wall barricades in midfield on mid/late floors
    if ((isMidFloor || isLateFloor) && rng() < 0.6) {
      const barricadeSpots: Coord[] = [
        { x: 3, y: 5 },
        { x: 5, y: 5 },
        { x: 4, y: 5 },
      ];
      const wallCount = isLateFloor && rng() < 0.5 ? 2 : 1;
      for (let w = 0; w < wallCount; w++) {
        const wPos = findFreeTileNear(state, barricadeSpots);
        if (wPos && !getCorpseAt(state, wPos)) {
          state.units.push({
            id: nextId('wall'),
            defId: 'bone_wall',
            name: 'Ossuary Barricade',
            team: 'player',
            kind: 'bone_wall',
            pos: wPos,
            hp: 3,
            maxHp: 3,
            moveRange: 0,
            flying: false,
            hasMoved: true,
            hasActed: true,
            ap: 0,
            maxAp: 0,
            defenseMode: false,
            statuses: [],
            facing: 'N',
            abilityId: 'none',
          });
        }
      }
    }
  }

  // Cursed Censer: At start of Turn 1, inflict Weakened (1) on a random enemy
  if (run.relicIds.includes('cursed_censer')) {
    const enemies = state.units.filter((u) => u.team === 'enemy' && u.hp > 0);
    if (enemies.length > 0) {
      const targetEnemy = pick(rng, enemies);
      addStatus(targetEnemy, { type: 'weakened', value: 1, duration: 2 });
    }
  }

  // Compute Turn 1 Intents
  const intentResult = computeEnemyIntents(state, rng);
  state.units = intentResult.units;
  state.intents = intentResult.intents;
  events.push(...intentResult.events);

  addCombatLog(state, 'info', `Battle begun: ${state.objectiveLabel}.`);
  state.turnStartSnapshot = serializeSnapshot(state);
  return { state, events };
}

export function applyMove(
  state: BattleState,
  unitId: string,
  dest: Coord
): { state: BattleState; events: AnimationEvent[] } {
  const next = cloneBattleState(state);
  if (next.status !== 'playing') return { state: next, events: [] };

  const unit = next.units.find((u) => u.id === unitId);
  if (!unit || unit.hp <= 0 || unit.team !== 'player' || unit.defenseMode || unit.ap <= 0) {
    return { state: next, events: [] };
  }

  const info = getReachableTileInfos(next, unit).find((i) => coordEq(i.pos, dest));
  if (!info || unit.ap < info.apCost) {
    return { state: next, events: [] };
  }

  const from = { ...unit.pos };
  unit.movedFrom = from;
  unit.lastMoveApCost = info.apCost;
  unit.ap -= info.apCost;
  unit.pos = { ...dest };
  unit.hasMoved = true;
  unit.hasActed = unit.ap <= 0;
  unit.facing = getDirection(from, dest);

  return {
    state: next,
    events: [{ type: 'move', unitId: unit.id, from, to: { ...dest } }],
  };
}

export function undoMove(state: BattleState, unitId: string): BattleState {
  const next = cloneBattleState(state);
  if (next.status !== 'playing') return next;
  const unit = next.units.find((u) => u.id === unitId);
  if (
    !unit ||
    unit.team !== 'player' ||
    !unit.hasMoved ||
    !unit.movedFrom ||
    unit.lastMoveApCost === undefined
  ) {
    return next;
  }
  unit.pos = { ...unit.movedFrom };
  unit.ap = Math.min(unit.maxAp, unit.ap + unit.lastMoveApCost);
  unit.movedFrom = undefined;
  unit.lastMoveApCost = undefined;
  unit.hasMoved = false;
  unit.hasActed = unit.ap <= 0;
  return next;
}

export function resetTurn(state: BattleState): BattleState {
  if (state.resetsRemaining <= 0 || !state.turnStartSnapshot) {
    return cloneBattleState(state);
  }
  const restored = JSON.parse(state.turnStartSnapshot) as BattleState;
  restored.resetsRemaining = state.resetsRemaining - 1;
  restored.turnStartSnapshot = state.turnStartSnapshot;
  return restored;
}

function executeMinionAbility(
  state: BattleState,
  events: AnimationEvent[],
  unit: Unit,
  target: Coord,
  abilityIdOverride?: string
): boolean {
  if (unit.hp <= 0 || unit.team !== 'player' || unit.defenseMode || unit.kind !== 'minion') {
    return false;
  }

  const bpId = unit.defId as MinionBlueprintId;
  const activeAbilityId = abilityIdOverride ?? unit.abilityId;
  const apCost = getEffectiveMinionAbilityApCost(state, bpId, activeAbilityId);
  if (unit.ap < apCost) {
    return false;
  }

  const valid = getValidActionTargets(state, {
    kind: 'minion_ability',
    unitId: unit.id,
    abilityId: activeAbilityId,
  });
  if (!valid.some((c) => coordEq(c, target))) {
    return false;
  }

  const def = getMinionDef(bpId);
  const abilityMeta = def.abilities?.find((a) => a.id === activeAbilityId);
  const abilityLabel = abilityMeta?.name ?? def.abilityName;
  const tier = state.minionTiers[bpId] ?? 1;
  const tierBonus = tier === 2 ? def.tier2DamageBonus : 0;
  const skyDmgBonus =
    def.flying && state.unlockedSkills.includes('wea_sky_dominion') ? 1 : 0;
  const empoweredBonus = getStatusValue(unit, 'empowered') + skyDmgBonus;
  const hookBonus = state.relicIds.includes('executioner_hook') ? 1 : 0;

  unit.ap = Math.max(0, unit.ap - apCost);
  unit.hasActed = unit.ap <= 0;
  unit.movedFrom = undefined;
  unit.lastMoveApCost = undefined;
  unit.facing = coordEq(unit.pos, target) ? unit.facing : getDirection(unit.pos, target);
  addCombatLog(state, 'player', `${unit.name} uses ${abilityLabel}.`);

  switch (activeAbilityId) {
    case 'shield_bash': {
      events.push({
        type: 'attack',
        unitId: unit.id,
        from: { ...unit.pos },
        to: { ...target },
        label: abilityLabel,
      });
      const hitUnit = getUnitAt(state, target);
      const heavyBash = state.unlockedSkills.includes('sov_heavy_bash');
      if (hitUnit && matchesDomain(hitUnit, 'ground')) {
        const dir = getDirection(unit.pos, target);
        applyDamageToUnit(
          state,
          events,
          hitUnit,
          1 + tierBonus + empoweredBonus + (heavyBash ? 1 : 0),
          {
            sourceTeam: 'player',
            attackerPos: unit.pos,
            isDirectAttack: true,
            fromMinion: true,
            kind: 'melee',
          }
        );
        if (hitUnit.hp > 0) {
          pushUnit(state, events, hitUnit, dir, heavyBash ? 2 : 1, {
            sourceTeam: 'player',
            bumpBonus: tierBonus,
          });
        }
      } else if (!hitUnit) {
        const hitAnchor = getAnchorAt(state, target);
        if (hitAnchor) {
          damageAnchor(state, events, hitAnchor.id, 1);
        }
      }
      return true;
    }

    case 'phalanx_vault': {
      const from = { ...unit.pos };
      unit.pos = { ...target };
      events.push({ type: 'leap', unitId: unit.id, from, to: { ...target } });
      addStatus(unit, { type: 'shield', value: 1 });
      events.push({
        type: 'status',
        unitId: unit.id,
        pos: { ...unit.pos },
        status: 'shield',
        value: 1,
      });
      return true;
    }

    case 'rending_leap': {
      const hitUnit = getUnitAt(state, target);
      if (!hitUnit || isUnitAirborne(hitUnit)) return false;

      const origPos = { ...unit.pos };
      const dist = manhattan(origPos, target);
      const dir = getDirection(origPos, target);

      if (dist >= 3) {
        const idealGap = stepCoord(origPos, dir, dist - 2);
        const dest = canUnitLandOn(state, unit, idealGap)
          ? idealGap
          : findLandingSpotBeside(state, unit, target, origPos);
        if (dest && !coordEq(unit.pos, dest)) {
          unit.pos = { ...dest };
          events.push({ type: 'leap', unitId: unit.id, from: origPos, to: { ...dest } });
        }
      }

      events.push({
        type: 'attack',
        unitId: unit.id,
        from: { ...unit.pos },
        to: { ...target },
        label: abilityLabel,
      });

      const dmg = 2 + tierBonus + empoweredBonus + hookBonus;
      applyDamageToUnit(state, events, hitUnit, dmg, {
        sourceTeam: 'player',
        attackerPos: unit.pos,
        isDirectAttack: true,
        fromMinion: true,
        kind: 'melee',
      });
      if (hitUnit.hp > 0) {
        pushUnit(state, events, hitUnit, oppositeDirection(dir), 1, {
          sourceTeam: 'player',
        });
      }
      return true;
    }

    case 'sky_snap': {
      const hitUnit = getUnitAt(state, target);
      if (!hitUnit || !isUnitAirborne(hitUnit)) return false;
      events.push({
        type: 'attack',
        unitId: unit.id,
        from: { ...unit.pos },
        to: { ...target },
        label: abilityLabel,
      });
      const dmg = 2 + tierBonus + empoweredBonus;
      applyDamageToUnit(state, events, hitUnit, dmg, {
        sourceTeam: 'player',
        attackerPos: unit.pos,
        isDirectAttack: true,
        fromMinion: true,
        kind: 'melee',
      });
      if (hitUnit.hp > 0) {
        groundUnit(state, events, hitUnit, 2);
      }
      return true;
    }

    case 'soul_tether': {
      const other = getUnitAt(state, target);
      if (!other || other.id === unit.id) return false;
      events.push({
        type: 'attack',
        unitId: unit.id,
        from: { ...unit.pos },
        to: { ...target },
        label: abilityLabel,
      });

      const posA = { ...unit.pos };
      const posB = { ...other.pos };
      unit.pos = posB;
      other.pos = posA;
      events.push({ type: 'move', unitId: unit.id, from: posA, to: posB });
      events.push({ type: 'move', unitId: other.id, from: posB, to: posA });

      const mirrorState = state as BattleState & { _mirrorUsed?: boolean };
      if (!mirrorState._mirrorUsed && state.relicIds.includes('mirror_of_souls')) {
        mirrorState._mirrorUsed = true;
        state.souls = Math.min(state.maxSouls, state.souls + 1);
      }

      if (other.team === 'enemy') {
        applyDamageToUnit(state, events, other, 1 + tierBonus + empoweredBonus, {
          sourceTeam: 'player',
          attackerPos: posA,
          isDirectAttack: true,
          fromMinion: true,
          kind: 'spell',
        });
      }

      const tileForOther = getTileAt(state, other.pos);
      if (other.hp > 0 && tileForOther?.type === 'chasm' && !isUnitAirborne(other)) {
        killUnit(state, events, other, { chasm: true, viaEnv: true });
      }
      const tileForUnit = getTileAt(state, unit.pos);
      if (unit.hp > 0 && tileForUnit?.type === 'chasm' && !isUnitAirborne(unit)) {
        killUnit(state, events, unit, { chasm: true, viaEnv: true });
      }
      return true;
    }

    case 'blight_dive': {
      const targetUnit = getUnitAt(state, target);
      const from = { ...unit.pos };
      let landing = target;
      if (targetUnit) {
        const beside = findLandingSpotBeside(state, unit, target, from);
        if (!beside) return false;
        landing = beside;
      }
      if (!coordEq(from, landing)) {
        unit.pos = { ...landing };
        events.push({ type: 'leap', unitId: unit.id, from, to: { ...landing } });
      }

      const blightTile = getTileAt(state, target);
      if (blightTile && (blightTile.type === 'floor' || blightTile.type === 'grave')) {
        blightTile.type = 'blight';
      }

      const dmg = 1 + tierBonus + empoweredBonus;
      const victims = targetUnit
        ? [targetUnit]
        : getAdjacentCoords(landing)
            .map((c) => getUnitAt(state, c))
            .filter((u): u is Unit => !!u && u.team === 'enemy' && !isUnitAirborne(u));

      for (const v of victims) {
        applyDamageToUnit(state, events, v, dmg, {
          sourceTeam: 'player',
          attackerPos: unit.pos,
          isDirectAttack: true,
          fromMinion: true,
          kind: 'blight',
        });
        if (v.hp > 0) {
          addStatus(v, { type: 'weakened', value: 1, duration: 2 });
          events.push({
            type: 'status',
            unitId: v.id,
            pos: { ...v.pos },
            status: 'weakened',
            value: 1,
          });
        }
      }
      return true;
    }

    case 'seismic_slam': {
      events.push({
        type: 'attack',
        unitId: unit.id,
        from: { ...unit.pos },
        to: { ...unit.pos },
        label: abilityLabel,
      });
      const dmg = 2 + tierBonus + empoweredBonus;
      const adj = getAdjacentCoords(unit.pos);
      for (const c of adj) {
        const adjUnit = getUnitAt(state, c);
        if (adjUnit && matchesDomain(adjUnit, 'ground')) {
          const dir = getDirection(unit.pos, c);
          applyDamageToUnit(state, events, adjUnit, dmg, {
            sourceTeam: 'player',
            attackerPos: unit.pos,
            isDirectAttack: true,
            fromMinion: true,
            kind: 'melee',
          });
          if (adjUnit.hp > 0) {
            pushUnit(state, events, adjUnit, dir, 1, { sourceTeam: 'player' });
          }
        }
      }
      return true;
    }

    case 'bone_hurl': {
      const hitUnit = getUnitAt(state, target);
      if (!hitUnit) return false;
      events.push({
        type: 'projectile',
        from: { ...unit.pos },
        to: { ...target },
        kind: 'bone_spike',
      });
      const dmg = 2 + tierBonus + empoweredBonus;
      applyDamageToUnit(state, events, hitUnit, dmg, {
        sourceTeam: 'player',
        attackerPos: unit.pos,
        isDirectAttack: true,
        fromMinion: true,
        kind: 'spell',
      });
      if (hitUnit.hp > 0) {
        groundUnit(state, events, hitUnit, 2);
      }
      return true;
    }

    case 'talon_dive': {
      const hitUnit = getUnitAt(state, target);
      if (!hitUnit || isUnitAirborne(hitUnit)) return false;
      const from = { ...unit.pos };
      const landing = findLandingSpotBeside(state, unit, target, from);
      if (!landing) return false;
      if (!coordEq(from, landing)) {
        unit.pos = { ...landing };
        events.push({ type: 'leap', unitId: unit.id, from, to: { ...landing } });
      }
      events.push({
        type: 'attack',
        unitId: unit.id,
        from: { ...unit.pos },
        to: { ...target },
        label: abilityLabel,
      });
      const dir = getDirection(unit.pos, target);
      applyDamageToUnit(state, events, hitUnit, 2 + tierBonus + empoweredBonus, {
        sourceTeam: 'player',
        attackerPos: unit.pos,
        isDirectAttack: true,
        fromMinion: true,
        kind: 'melee',
      });
      addGoreDecal(state, { pos: { ...target }, kind: 'blood', intensity: 2 });
      if (hitUnit.hp > 0) {
        pushUnit(state, events, hitUnit, dir, 1, { sourceTeam: 'player' });
      }
      return true;
    }

    case 'gale_screech': {
      events.push({
        type: 'attack',
        unitId: unit.id,
        from: { ...unit.pos },
        to: { ...unit.pos },
        label: abilityLabel,
      });
      for (const c of getAdjacentCoords(unit.pos)) {
        const adjUnit = getUnitAt(state, c);
        if (adjUnit) {
          const dir = getDirection(unit.pos, c);
          pushUnit(state, events, adjUnit, dir, 1, { sourceTeam: 'player' });
        }
      }
      return true;
    }

    case 'grave_harpoon': {
      const hitUnit = getUnitAt(state, target);
      if (!hitUnit) return false;
      events.push({
        type: 'projectile',
        from: { ...unit.pos },
        to: { ...target },
        kind: 'soul_hook',
      });
      const dmg = 2 + tierBonus + empoweredBonus + hookBonus;
      applyDamageToUnit(state, events, hitUnit, dmg, {
        sourceTeam: 'player',
        attackerPos: unit.pos,
        isDirectAttack: true,
        fromMinion: true,
        kind: 'spell',
      });
      if (hitUnit.hp > 0) {
        const pullDir = getDirection(hitUnit.pos, unit.pos);
        const pullDist = 2 + (tier === 2 ? 1 : 0);
        pushUnit(state, events, hitUnit, pullDir, pullDist, { sourceTeam: 'player' });
      }
      if (hitUnit.hp > 0) {
        groundUnit(state, events, hitUnit, 2);
      }
      return true;
    }

    case 'cursed_tether': {
      const hitUnit = getUnitAt(state, target);
      if (!hitUnit || hitUnit.team !== 'enemy') return false;
      events.push({
        type: 'projectile',
        from: { ...unit.pos },
        to: { ...target },
        kind: 'wither_curse',
      });
      addStatus(hitUnit, { type: 'weakened', value: 2, duration: 2 });
      events.push({
        type: 'status',
        unitId: hitUnit.id,
        pos: { ...hitUnit.pos },
        status: 'weakened',
        value: 2,
      });
      addStatus(hitUnit, { type: 'rooted', value: 1, duration: 2 });
      events.push({
        type: 'status',
        unitId: hitUnit.id,
        pos: { ...hitUnit.pos },
        status: 'rooted',
        value: 1,
      });
      return true;
    }

    case 'blink_strike': {
      const hitUnit = getUnitAt(state, target);
      if (!hitUnit || hitUnit.team !== 'enemy') return false;
      const from = { ...unit.pos };
      const landing = findLandingSpotBeside(state, unit, target, from);
      if (!landing) return false;
      if (!coordEq(from, landing)) {
        unit.pos = { ...landing };
        events.push({ type: 'teleport', unitId: unit.id, from, to: { ...landing } });
      }
      events.push({
        type: 'attack',
        unitId: unit.id,
        from: { ...unit.pos },
        to: { ...target },
        label: abilityLabel,
      });
      applyDamageToUnit(state, events, hitUnit, 3 + tierBonus + empoweredBonus, {
        sourceTeam: 'player',
        attackerPos: unit.pos,
        isDirectAttack: true,
        fromMinion: true,
        kind: 'melee',
      });
      return true;
    }

    case 'phase_step': {
      const from = { ...unit.pos };
      unit.pos = { ...target };
      events.push({ type: 'teleport', unitId: unit.id, from, to: { ...target } });
      addStatus(unit, { type: 'shield', value: 1 });
      events.push({
        type: 'status',
        unitId: unit.id,
        pos: { ...unit.pos },
        status: 'shield',
        value: 1,
      });
      return true;
    }

    default:
      return false;
  }
}

function executeSpell(
  state: BattleState,
  events: AnimationEvent[],
  action: Extract<PlayerAction, { type: 'cast_spell' }>
): boolean {
  const necro = state.units.find((u) => u.kind === 'necromancer' && u.hp > 0);
  if (!necro || necro.defenseMode) return false;

  const spellDef = getSpellDef(action.spellId);
  const isUpgraded = state.upgradedSpells.includes(action.spellId);

  let soulCost = spellDef.soulCost;
  if (action.spellId === 'raise_dead') {
    const bpId = action.minionBlueprintId ?? 'bone_vanguard';
    soulCost = getRaiseSoulCost(state, bpId);
  }

  if (state.souls < soulCost) return false;

  const valid = getValidActionTargets(state, { kind: 'spell', spellId: action.spellId });
  if (!valid.some((c) => coordEq(c, action.target))) {
    return false;
  }

  if (spellDef.requiresSecondaryTarget) {
    if (!action.secondaryTarget) return false;
    const valid2 = getValidActionTargets(state, {
      kind: 'spell',
      spellId: action.spellId,
      primaryTarget: action.target,
    });
    if (!valid2.some((c) => coordEq(c, action.secondaryTarget!))) {
      return false;
    }
  }

  state.souls -= soulCost;
  necro.movedFrom = undefined;
  necro.lastMoveApCost = undefined;
  if (!coordEq(necro.pos, action.target)) {
    necro.facing = getDirection(necro.pos, action.target);
  }
  addCombatLog(state, 'player', `${necro.name} casts ${spellDef.name}.`);

  switch (action.spellId) {
    case 'raise_dead': {
      const bpId = action.minionBlueprintId ?? 'bone_vanguard';
      const idx = state.corpses.findIndex((c) => coordEq(c.pos, action.target));
      if (idx === -1) {
        state.souls += soulCost;
        return false;
      }
      const corpse = state.corpses[idx]!;
      state.corpses.splice(idx, 1);

      const minion = createMinionUnit(state, bpId, action.target, corpse.empowered);
      state.units.push(minion);
      state.stats.raised += 1;
      events.push({
        type: 'raise',
        unitId: minion.id,
        pos: { ...action.target },
        blueprintId: bpId,
      });
      return true;
    }

    case 'corpse_detonation': {
      const targetUnit = getUnitAt(state, action.target);
      const sacrificeId =
        targetUnit && targetUnit.team === 'player' && targetUnit.kind === 'minion'
          ? targetUnit.id
          : undefined;
      detonateAt(state, events, action.target, { sacrificeMinionId: sacrificeId });
      return true;
    }

    case 'soul_harvest': {
      const idx = state.corpses.findIndex((c) => coordEq(c.pos, action.target));
      if (idx === -1) return false;
      const corpse = state.corpses[idx]!;
      state.corpses.splice(idx, 1);

      const amount = 2 + (corpse.empowered ? 1 : 0) + (isUpgraded ? 1 : 0);
      state.souls = Math.max(state.souls, Math.min(state.maxSouls, state.souls + amount));
      events.push({
        type: 'harvest',
        pos: { ...action.target },
        amount,
        corpseId: corpse.id,
      });
      return true;
    }

    case 'bone_spike': {
      const dir = getDirection(necro.pos, action.target);
      const range = getEffectiveSpellRange(state, 'bone_spike');
      let hitPos = stepCoord(necro.pos, dir, range);
      let hitUnit: Unit | undefined;

      for (let d = 1; d <= range; d++) {
        const c = stepCoord(necro.pos, dir, d);
        if (!inBounds(c)) break;
        hitPos = c;
        const t = getTileAt(state, c);
        if (!t || t.type === 'pillar') break;
        const anch = getAnchorAt(state, c);
        if (anch) {
          damageAnchor(state, events, anch.id, 1);
          break;
        }
        const u = getUnitAt(state, c);
        if (u && matchesDomain(u, spellDef.targetDomain ?? 'ground')) {
          hitUnit = u;
          break;
        }
      }

      events.push({
        type: 'projectile',
        from: { ...necro.pos },
        to: { ...hitPos },
        kind: 'bone_spike',
      });

      if (hitUnit) {
        const dmg = isUpgraded ? 3 : 2;
        applyDamageToUnit(state, events, hitUnit, dmg, {
          sourceTeam: 'player',
          attackerPos: necro.pos,
          isDirectAttack: true,
          viaSpell: true,
          kind: 'spell',
        });
        if (hitUnit.hp > 0) {
          pushUnit(state, events, hitUnit, dir, isUpgraded ? 2 : 1, {
            sourceTeam: 'player',
            viaSpell: true,
          });
        }
      }
      return true;
    }

    case 'blight_flask': {
      events.push({
        type: 'projectile',
        from: { ...necro.pos },
        to: { ...action.target },
        kind: 'blight_flask',
      });
      const dmg =
        (isUpgraded ? 2 : 1) + (state.aspectId === 'corpse_alchemist' ? 1 : 0);
      const affected = isUpgraded
        ? [{ ...action.target }, ...getAdjacentCoords(action.target)]
        : [{ ...action.target }];

      for (const c of affected) {
        const tile = getTileAt(state, c);
        if (tile && (tile.type === 'floor' || tile.type === 'grave')) {
          tile.type = 'blight';
        }
        const u = getUnitAt(state, c);
        if (u) {
          applyDamageToUnit(state, events, u, dmg, {
            sourceTeam: 'player',
            attackerPos: necro.pos,
            isDirectAttack: true,
            viaSpell: true,
            kind: 'blight',
          });
          if (u.hp > 0) {
            addStatus(u, { type: 'blighted', value: 1, duration: 2 });
            events.push({
              type: 'status',
              unitId: u.id,
              pos: { ...u.pos },
              status: 'blighted',
              value: 1,
            });
          }
        }
      }
      return true;
    }

    case 'transposition': {
      const u1 = getUnitAt(state, action.target);
      const u2 = action.secondaryTarget ? getUnitAt(state, action.secondaryTarget) : undefined;
      if (!u1 || !u2 || u1.id === u2.id) return false;

      const p1 = { ...u1.pos };
      const p2 = { ...u2.pos };
      u1.pos = p2;
      u2.pos = p1;
      events.push({ type: 'move', unitId: u1.id, from: p1, to: p2 });
      events.push({ type: 'move', unitId: u2.id, from: p2, to: p1 });

      const mirrorState = state as BattleState & { _mirrorUsed?: boolean };
      if (!mirrorState._mirrorUsed && state.relicIds.includes('mirror_of_souls')) {
        mirrorState._mirrorUsed = true;
        state.souls = Math.min(state.maxSouls, state.souls + 1);
      }

      for (const u of [u1, u2]) {
        if (isUpgraded && u.team === 'player') {
          addStatus(u, { type: 'shield', value: 1 });
          events.push({
            type: 'status',
            unitId: u.id,
            pos: { ...u.pos },
            status: 'shield',
            value: 1,
          });
        }
        const t = getTileAt(state, u.pos);
        if (u.hp > 0 && t?.type === 'chasm' && !isUnitAirborne(u)) {
          killUnit(state, events, u, { chasm: true, viaSpell: true, viaEnv: true });
        }
      }
      return true;
    }

    case 'soul_hook': {
      const targetUnit = getUnitAt(state, action.target);
      if (!targetUnit) return false;
      events.push({
        type: 'projectile',
        from: { ...necro.pos },
        to: { ...action.target },
        kind: 'soul_hook',
      });
      if (targetUnit.team === 'enemy') {
        const hookBonus = state.relicIds.includes('executioner_hook') ? 1 : 0;
        applyDamageToUnit(
          state,
          events,
          targetUnit,
          (isUpgraded ? 2 : 1) + hookBonus,
          {
            sourceTeam: 'player',
            attackerPos: necro.pos,
            isDirectAttack: true,
            viaSpell: true,
            kind: 'spell',
          }
        );
      }
      if (targetUnit.hp > 0) {
        const pullDir = getDirection(targetUnit.pos, necro.pos);
        pushUnit(state, events, targetUnit, pullDir, isUpgraded ? 3 : 2, {
          sourceTeam: 'player',
          viaSpell: true,
        });
      }
      return true;
    }

    case 'bone_cage': {
      const tile = getTileAt(state, action.target);
      if (!tile || tile.type === 'pillar' || tile.type === 'chasm') return false;
      if (getUnitAt(state, action.target) || getAnchorAt(state, action.target)) return false;

      const wallHp = isUpgraded ? 4 : 3;
      const wall: Unit = {
        id: nextId('wall'),
        defId: 'bone_wall',
        name: 'Bone Cage',
        team: 'player',
        kind: 'bone_wall',
        pos: { ...action.target },
        hp: wallHp,
        maxHp: wallHp,
        moveRange: 0,
        flying: false,
        hasMoved: true,
        hasActed: true,
        ap: 0,
        maxAp: 0,
        defenseMode: false,
        statuses: isUpgraded ? [{ type: 'armored', value: 1 }] : [],
        facing: 'N',
        abilityId: 'none',
      };
      state.units.push(wall);
      events.push({ type: 'raise', unitId: wall.id, pos: { ...action.target } });
      if (isUpgraded) {
        for (const adj of getAdjacentCoords(action.target)) {
          const u = getUnitAt(state, adj);
          if (u && u.team === 'enemy') {
            applyDamageToUnit(state, events, u, 1, {
              sourceTeam: 'player',
              attackerPos: action.target,
              viaSpell: true,
              kind: 'spell',
            });
          }
        }
      }
      return true;
    }

    case 'wither_curse': {
      const targetUnit = getUnitAt(state, action.target);
      if (!targetUnit) return false;
      events.push({
        type: 'projectile',
        from: { ...necro.pos },
        to: { ...action.target },
        kind: 'wither_curse',
      });
      applyDamageToUnit(state, events, targetUnit, isUpgraded ? 2 : 1, {
        sourceTeam: 'player',
        attackerPos: necro.pos,
        isDirectAttack: true,
        viaSpell: true,
        kind: 'spell',
      });
      if (targetUnit.hp > 0) {
        const weakVal = isUpgraded ? 2 : 1;
        addStatus(targetUnit, { type: 'weakened', value: weakVal, duration: 2 });
        events.push({
          type: 'status',
          unitId: targetUnit.id,
          pos: { ...targetUnit.pos },
          status: 'weakened',
          value: weakVal,
        });
        addStatus(targetUnit, { type: 'rooted', value: 1, duration: 1 });
        events.push({
          type: 'status',
          unitId: targetUnit.id,
          pos: { ...targetUnit.pos },
          status: 'rooted',
          value: 1,
        });
      }
      return true;
    }

    case 'soul_lance': {
      const dir = getDirection(necro.pos, action.target);
      const range = getEffectiveSpellRange(state, 'soul_lance');
      const lineTargets: Unit[] = [];
      let endPos = necro.pos;

      for (let d = 1; d <= range; d++) {
        const c = stepCoord(necro.pos, dir, d);
        if (!inBounds(c)) break;
        const t = getTileAt(state, c);
        if (!t || t.type === 'pillar') break;
        endPos = c;
        const u = getUnitAt(state, c);
        if (u) lineTargets.push(u);
      }

      events.push({
        type: 'projectile',
        from: { ...necro.pos },
        to: { ...endPos },
        kind: 'soul_lance',
      });

      const dmg = isUpgraded ? 4 : 3;
      let lastLivingHit: Unit | undefined;
      for (const u of lineTargets) {
        if (u.hp <= 0) continue;
        applyDamageToUnit(state, events, u, dmg, {
          sourceTeam: 'player',
          attackerPos: necro.pos,
          isDirectAttack: true,
          viaSpell: true,
          kind: 'spell',
        });
        if (u.hp > 0) {
          lastLivingHit = u;
        }
      }
      if (isUpgraded && lastLivingHit && lastLivingHit.hp > 0) {
        pushUnit(state, events, lastLivingHit, dir, 1, {
          sourceTeam: 'player',
          viaSpell: true,
        });
      }
      return true;
    }

    case 'death_pact': {
      const ally = getUnitAt(state, action.target);
      if (!ally || ally.team !== 'player' || ally.kind !== 'minion') return false;
      killUnit(state, events, ally, {
        viaSpell: true,
        empoweredCorpse: isUpgraded,
      });
      const gained = isUpgraded ? 3 : 2;
      state.souls = Math.max(state.souls, Math.min(state.maxSouls, state.souls + gained));
      events.push({ type: 'harvest', pos: { ...action.target }, amount: gained });
      const healAmt = isUpgraded ? 2 : 1;
      if (necro.hp < necro.maxHp) {
        const actualHeal = Math.min(necro.maxHp - necro.hp, healAmt);
        necro.hp += actualHeal;
        events.push({ type: 'heal', unitId: necro.id, pos: { ...necro.pos }, amount: actualHeal });
      }
      return true;
    }

    case 'risen_tide': {
      const primaryCorpseIdx = state.corpses.findIndex((c) => coordEq(c.pos, action.target));
      if (primaryCorpseIdx === -1) return false;

      const maxRaises = isUpgraded ? 3 : 2;
      const toRaise = [...state.corpses]
        .filter((c) => {
          const t = getTileAt(state, c.pos);
          return (
            t &&
            t.type !== 'pillar' &&
            t.type !== 'chasm' &&
            !getUnitAt(state, c.pos) &&
            !getAnchorAt(state, c.pos)
          );
        })
        .sort((a, b) => manhattan(a.pos, action.target) - manhattan(b.pos, action.target))
        .slice(0, maxRaises);

      for (const corpse of toRaise) {
        const idx = state.corpses.findIndex((c) => c.id === corpse.id);
        if (idx >= 0) state.corpses.splice(idx, 1);
        const minion = createMinionUnit(state, 'bone_vanguard', corpse.pos, corpse.empowered);
        if (isUpgraded) {
          addStatus(minion, { type: 'shield', value: 1 });
        }
        state.units.push(minion);
        state.stats.raised += 1;
        events.push({
          type: 'raise',
          unitId: minion.id,
          pos: { ...corpse.pos },
          blueprintId: 'bone_vanguard',
        });
      }
      return true;
    }

    case 'grave_blink': {
      const from = { ...necro.pos };
      const corpse = getCorpseAt(state, action.target);
      necro.pos = { ...action.target };
      events.push({ type: 'teleport', unitId: necro.id, from, to: { ...action.target } });

      if (corpse) {
        corpse.pos = { ...from };
        addStatus(necro, { type: 'shield', value: 1 });
        events.push({
          type: 'status',
          unitId: necro.id,
          pos: { ...necro.pos },
          status: 'shield',
          value: 1,
        });
        const soulBonus = isUpgraded ? 2 : 1;
        state.souls = Math.max(state.souls, Math.min(state.maxSouls, state.souls + soulBonus));
        events.push({
          type: 'harvest',
          pos: { ...necro.pos },
          amount: soulBonus,
          corpseId: corpse.id,
        });
      }
      return true;
    }

    case 'chain_of_gravity': {
      events.push({
        type: 'projectile',
        from: { ...necro.pos },
        to: { ...action.target },
        kind: 'chain_of_gravity',
      });
      const area = [{ ...action.target }, ...getNeighbors8(action.target)];
      events.push({
        type: 'detonate',
        pos: { ...action.target },
        radius: 1,
        tiles: area,
      });

      const affectedFoes: Unit[] = [];
      for (const c of area) {
        const u = getUnitAt(state, c);
        if (!u || u.team !== 'enemy' || u.hp <= 0) continue;
        const airborne = isUnitAirborne(u);
        const dmg = (airborne ? 3 : 1) + (isUpgraded ? 1 : 0);
        applyDamageToUnit(state, events, u, dmg, {
          sourceTeam: 'player',
          attackerPos: necro.pos,
          isDirectAttack: true,
          viaSpell: true,
          kind: 'spell',
        });
        if (u.hp > 0) {
          if (airborne) {
            groundUnit(state, events, u, 2);
          }
          if (u.hp > 0) {
            affectedFoes.push(u);
          }
        }
      }

      if (isUpgraded) {
        for (const foe of affectedFoes) {
          if (foe.hp > 0 && !coordEq(foe.pos, action.target)) {
            const pullDir = getDirection(foe.pos, action.target);
            pushUnit(state, events, foe, pullDir, 1, {
              sourceTeam: 'player',
              viaSpell: true,
            });
          }
        }
      }
      return true;
    }

    default:
      return false;
  }
}

function executeConsumable(
  state: BattleState,
  events: AnimationEvent[],
  action: Extract<PlayerAction, { type: 'use_consumable' }>
): boolean {
  const necro = state.units.find((u) => u.kind === 'necromancer' && u.hp > 0);
  if (!necro) return false;
  if (
    action.slotIndex < 0 ||
    action.slotIndex >= state.consumables.length ||
    state.consumables[action.slotIndex] !== action.consumableId
  ) {
    return false;
  }

  const def = getConsumableDef(action.consumableId);
  const target =
    def.targetKind === 'self' ? action.target ?? { ...necro.pos } : action.target;
  if (!target) return false;

  const valid = getValidActionTargets(state, {
    kind: 'consumable',
    consumableId: action.consumableId,
  });
  if (!valid.some((c) => coordEq(c, target))) {
    return false;
  }

  // Consume slot; does NOT consume necro.hasMoved or necro.hasActed
  state.consumables.splice(action.slotIndex, 1);

  switch (action.consumableId) {
    case 'ectoplasm_phial': {
      const prev = state.souls;
      state.souls = Math.min(state.maxSouls + 2, state.souls + 3);
      events.push({
        type: 'harvest',
        pos: { ...necro.pos },
        amount: Math.max(0, state.souls - prev),
      });
      return true;
    }

    case 'coagulated_blood': {
      const healed = Math.min(necro.maxHp - necro.hp, 3);
      if (healed > 0) {
        necro.hp += healed;
        events.push({ type: 'heal', unitId: necro.id, pos: { ...necro.pos }, amount: healed });
      }
      addStatus(necro, { type: 'shield', value: 1 });
      events.push({
        type: 'status',
        unitId: necro.id,
        pos: { ...necro.pos },
        status: 'shield',
        value: 1,
      });
      return true;
    }

    case 'bone_dust_grenade': {
      events.push({
        type: 'projectile',
        from: { ...necro.pos },
        to: { ...target },
        kind: 'bone_dust_grenade',
      });
      const neighbors = getAdjacentCoords(target);
      const blastTiles = [{ ...target }, ...neighbors];
      events.push({
        type: 'detonate',
        pos: { ...target },
        radius: 1,
        tiles: blastTiles,
      });
      addGoreDecal(state, { pos: { ...target }, kind: 'scorch', intensity: 2 });
      for (const nc of neighbors) {
        addGoreDecal(state, { pos: { ...nc }, kind: 'blood', intensity: 1 });
      }

      const toPush: Array<{ unit: Unit; dir: Direction }> = [];
      for (const tc of blastTiles) {
        const u = getUnitAt(state, tc);
        if (u && u.hp > 0) {
          applyDamageToUnit(state, events, u, 2, {
            sourceTeam: 'player',
            kind: 'detonate',
          });
          if (u.hp > 0 && u.team === 'enemy' && !coordEq(tc, target)) {
            toPush.push({ unit: u, dir: getDirection(target, tc) });
          }
        }
      }
      for (const item of toPush) {
        if (item.unit.hp > 0) {
          pushUnit(state, events, item.unit, item.dir, 1, {
            sourceTeam: 'player',
          });
        }
      }
      return true;
    }

    case 'corpse_jar': {
      events.push({
        type: 'projectile',
        from: { ...necro.pos },
        to: { ...target },
        kind: 'corpse_jar',
      });
      spawnCorpseIfValid(state, events, target, 'Preserved Marrow', true);
      return true;
    }

    case 'soul_blight_censer': {
      const targetEnemy = getUnitAt(state, target);
      if (!targetEnemy || targetEnemy.team !== 'enemy') return false;
      events.push({
        type: 'projectile',
        from: { ...necro.pos },
        to: { ...target },
        kind: 'soul_blight_censer',
      });
      addStatus(targetEnemy, { type: 'weakened', value: 2, duration: 2 });
      events.push({
        type: 'status',
        unitId: targetEnemy.id,
        pos: { ...targetEnemy.pos },
        status: 'weakened',
        value: 2,
      });
      addStatus(targetEnemy, { type: 'rooted', value: 1, duration: 2 });
      events.push({
        type: 'status',
        unitId: targetEnemy.id,
        pos: { ...targetEnemy.pos },
        status: 'rooted',
        value: 1,
      });
      return true;
    }

    case 'chalice_wax': {
      for (const anchor of state.anchors) {
        if (anchor.hp > 0) {
          anchor.shielded = true;
          events.push({
            type: 'anchor_hit',
            anchorId: anchor.id,
            pos: { ...anchor.pos },
            amount: 0,
            shielded: true,
          });
        }
      }
      const mended = Math.min(
        state.maxPhylacteryIntegrity - state.phylacteryIntegrity,
        1
      );
      if (mended > 0) {
        state.phylacteryIntegrity += mended;
        events.push({
          type: 'heal',
          unitId: necro.id,
          pos: { ...necro.pos },
          amount: mended,
        });
      }
      return true;
    }

    case 'volatile_ichor': {
      const targetUnit = getUnitAt(state, target);
      const sacrificeId =
        targetUnit && targetUnit.team === 'player' && targetUnit.kind === 'minion'
          ? targetUnit.id
          : undefined;
      detonateAt(state, events, target, {
        sacrificeMinionId: sacrificeId,
        bonusDamage: 1,
      });
      return true;
    }

    case 'reliquary_bell': {
      for (const u of state.units) {
        if (u.team === 'player' && u.kind === 'minion' && u.hp > 0) {
          u.ap = u.maxAp;
          u.defenseMode = false;
          u.hasMoved = false;
          u.hasActed = false;
          u.movedFrom = undefined;
          u.lastMoveApCost = undefined;
          events.push({
            type: 'heal',
            unitId: u.id,
            pos: { ...u.pos },
            amount: 0,
          });
        }
      }
      events.push({
        type: 'banner',
        label: 'Reliquary Bell — Minions Refreshed',
        tone: 'player',
      });
      return true;
    }

    default:
      return false;
  }
}

function executeDefenseMode(
  state: BattleState,
  events: AnimationEvent[],
  unitId: string
): boolean {
  const unit = state.units.find((u) => u.id === unitId);
  if (!unit || unit.hp <= 0 || unit.team !== 'player' || unit.ap < 1 || unit.defenseMode) {
    return false;
  }
  unit.defenseMode = true;
  unit.ap = 0;
  unit.hasActed = true;
  unit.movedFrom = undefined;
  unit.lastMoveApCost = undefined;

  events.push({ type: 'defense_stance', unitId: unit.id, pos: { ...unit.pos } });
  addCombatLog(state, 'player', `${unit.name} enters Defense Mode (+2 Armor).`);

  if (state.unlockedSkills.includes('iron_vigil')) {
    addStatus(unit, { type: 'shield', value: 1 });
    events.push({
      type: 'status',
      unitId: unit.id,
      pos: { ...unit.pos },
      status: 'shield',
      value: 1,
    });
  }

  if (state.unlockedSkills.includes('sov_shield_wall')) {
    for (const adj of getAdjacentCoords(unit.pos)) {
      const ally = getUnitAt(state, adj);
      if (ally && ally.team === 'player' && ally.hp > 0) {
        addStatus(ally, { type: 'shield', value: 1 });
        events.push({
          type: 'status',
          unitId: ally.id,
          pos: { ...ally.pos },
          status: 'shield',
          value: 1,
        });
      }
    }
  }

  return true;
}

export function applyDefenseModeToAllReady(
  state: BattleState
): { state: BattleState; events: AnimationEvent[] } {
  const next = cloneBattleState(state);
  if (next.status !== 'playing') return { state: next, events: [] };
  const events: AnimationEvent[] = [];
  for (const u of next.units) {
    if (u.team === 'player' && u.hp > 0 && u.ap >= 1 && !u.defenseMode) {
      executeDefenseMode(next, events, u.id);
    }
  }
  return { state: next, events };
}

function executeSovereignSpell(
  state: BattleState,
  events: AnimationEvent[],
  spellId: SovereignSpellId,
  target?: Coord
): boolean {
  const necro = state.units.find((u) => u.kind === 'necromancer' && u.hp > 0);
  if (!necro || state.sovereignCastUsed) return false;

  const def = getSovereignSpellDef(spellId);
  const effMana = getEffectiveSovereignManaCost(state, spellId);
  if (state.mana < effMana) return false;

  const valid = getValidActionTargets(state, { kind: 'sovereign', spellId });
  if (def.targetKind !== 'global') {
    if (!target || !valid.some((c) => coordEq(c, target))) {
      return false;
    }
  }

  state.mana -= effMana;
  state.sovereignCastUsed = true;
  events.push({
    type: 'sovereign_cast',
    spellId,
    pos: target ? { ...target } : { ...necro.pos },
    label: def.name,
  });
  addCombatLog(state, 'sovereign', `SOVEREIGN SPELL: ${def.name} (-${effMana} Mana)!`);

  switch (spellId) {
    case 'mass_resurrection': {
      const candidates = [...state.corpses];
      for (const corpse of candidates) {
        const t = getTileAt(state, corpse.pos);
        if (
          !t ||
          t.type === 'pillar' ||
          t.type === 'chasm' ||
          getUnitAt(state, corpse.pos) ||
          getAnchorAt(state, corpse.pos)
        ) {
          continue;
        }
        const idx = state.corpses.findIndex((c) => c.id === corpse.id);
        if (idx >= 0) state.corpses.splice(idx, 1);
        const minion = createMinionUnit(state, 'bone_vanguard', corpse.pos, corpse.empowered);
        addStatus(minion, { type: 'shield', value: 1 });
        state.units.push(minion);
        state.stats.raised += 1;
        events.push({
          type: 'raise',
          unitId: minion.id,
          pos: { ...corpse.pos },
          blueprintId: 'bone_vanguard',
        });
      }
      return true;
    }

    case 'eclipse_of_ossuary': {
      const enemies = state.units.filter((u) => u.team === 'enemy' && u.hp > 0);
      for (const enemy of enemies) {
        if (enemy.hp <= 0) continue;
        applyDamageToUnit(state, events, enemy, 2, {
          sourceTeam: 'player',
          viaSpell: true,
          kind: 'spell',
        });
        if (enemy.hp > 0 && isUnitAirborne(enemy)) {
          groundUnit(state, events, enemy, 2);
        }
        if (enemy.hp > 0) {
          addStatus(enemy, { type: 'weakened', value: 2, duration: 2 });
          events.push({
            type: 'status',
            unitId: enemy.id,
            pos: { ...enemy.pos },
            status: 'weakened',
            value: 2,
          });
        }
      }
      return true;
    }

    case 'cataclysm_of_marrow': {
      const positions = state.corpses.map((c) => ({ ...c.pos }));
      for (const cPos of positions) {
        if (getCorpseAt(state, cPos)) {
          detonateAt(state, events, cPos, { bonusDamage: 2 });
        }
      }
      return true;
    }

    case 'awaken_bone_behemoth': {
      if (!target) return false;
      const behemoth = createMinionUnit(state, 'ossuary_colossus', target, true, 2);
      behemoth.name = 'Awakened Bone Behemoth';
      behemoth.ap = 3;
      behemoth.maxAp = 3;
      state.units.push(behemoth);
      state.stats.raised += 1;
      events.push({
        type: 'raise',
        unitId: behemoth.id,
        pos: { ...target },
        blueprintId: 'ossuary_colossus',
      });
      return true;
    }

    case 'soul_tempest': {
      if (!target) return false;
      const area = [{ ...target }, ...getNeighbors8(target)];
      events.push({
        type: 'detonate',
        pos: { ...target },
        radius: 1,
        tiles: area,
      });
      let enemiesHit = 0;
      for (const c of area) {
        const u = getUnitAt(state, c);
        if (u && u.team === 'enemy' && u.hp > 0) {
          enemiesHit += 1;
          applyDamageToUnit(state, events, u, 4, {
            sourceTeam: 'player',
            viaSpell: true,
            kind: 'spell',
          });
        }
      }
      if (enemiesHit > 0) {
        state.souls = Math.max(
          state.souls,
          Math.min(state.maxSouls, state.souls + enemiesHit)
        );
        events.push({ type: 'harvest', pos: { ...target }, amount: enemiesHit });
      }
      return true;
    }

    case 'phylactery_aegis': {
      const healed = Math.min(necro.maxHp - necro.hp, 2);
      if (healed > 0) {
        necro.hp += healed;
        events.push({ type: 'heal', unitId: necro.id, pos: { ...necro.pos }, amount: healed });
      }
      for (const u of state.units) {
        if (u.team === 'player' && u.hp > 0 && u.kind !== 'bone_wall') {
          addStatus(u, { type: 'shield', value: 1 });
          events.push({
            type: 'status',
            unitId: u.id,
            pos: { ...u.pos },
            status: 'shield',
            value: 1,
          });
        }
      }
      for (const a of state.anchors) {
        if (a.hp > 0) {
          a.shielded = true;
          events.push({
            type: 'anchor_hit',
            anchorId: a.id,
            pos: { ...a.pos },
            amount: 0,
            shielded: true,
          });
        }
      }
      return true;
    }

    default:
      return false;
  }
}

/**
 * Pure function applying a PlayerAction to a cloned BattleState.
 */
export function applyAction(
  state: BattleState,
  action: PlayerAction
): { state: BattleState; events: AnimationEvent[] } {
  if (action.type === 'move') {
    return applyMove(state, action.unitId, action.dest);
  }

  const next = cloneBattleState(state);
  if (next.status !== 'playing') {
    return { state: next, events: [] };
  }

  const events: AnimationEvent[] = [];
  let applied = false;

  if (action.type === 'minion_ability') {
    const unit = next.units.find((u) => u.id === action.unitId);
    if (unit) {
      applied = executeMinionAbility(next, events, unit, action.target, action.abilityId);
    }
  } else if (action.type === 'cast_spell') {
    applied = executeSpell(next, events, action);
  } else if (action.type === 'use_consumable') {
    applied = executeConsumable(next, events, action);
  } else if (action.type === 'defense_mode') {
    applied = executeDefenseMode(next, events, action.unitId);
  } else if (action.type === 'cast_sovereign') {
    applied = executeSovereignSpell(next, events, action.spellId, action.target);
  }

  if (applied) {
    evaluateBattleOutcome(next, events);
  }

  return { state: next, events };
}

/**
 * Resolves all locked enemy intents in orderIndex order using live unit positions/facings,
 * ticks hazards & spawn rifts, replenishes Souls, advances turn, and locks next turn's intents.
 */
export function resolveEnemyPhase(
  state: BattleState
): { state: BattleState; events: AnimationEvent[] } {
  const next = cloneBattleState(state);
  if (next.status !== 'playing') {
    return { state: next, events: [] };
  }

  const events: AnimationEvent[] = [];
  const sortedIntents = [...next.intents].sort((a, b) => a.orderIndex - b.orderIndex);

  for (const intent of sortedIntents) {
    const attacker = next.units.find((u) => u.id === intent.unitId);
    if (!attacker || attacker.hp <= 0) continue;

    const liveTiles = computeLiveIntentTiles(next, attacker, intent);
    if (liveTiles.length === 0 && intent.kind !== 'summon' && intent.kind !== 'buff') {
      continue;
    }

    const weakened = getStatusValue(attacker, 'weakened');
    const empowered = getStatusValue(attacker, 'empowered');
    const effDamage = Math.max(0, intent.damage - weakened + empowered);

    // Handle charge movement toward first hit or end of ray
    if (intent.kind === 'charge' && liveTiles.length > 0 && !hasStatus(attacker, 'rooted')) {
      let dashDest: Coord | null = null;
      for (const c of liveTiles) {
        if (getUnitAt(next, c) || getAnchorAt(next, c)) break;
        if (canUnitLandOn(next, attacker, c)) {
          dashDest = c;
        }
      }
      if (dashDest && !coordEq(attacker.pos, dashDest)) {
        const from = { ...attacker.pos };
        attacker.pos = { ...dashDest };
        events.push({ type: 'move', unitId: attacker.id, from, to: { ...dashDest } });
      }
    }

    if (intent.kind === 'burn_corpse') {
      const targetCoord = liveTiles[0] ?? intent.targetPos;
      events.push({
        type: 'attack',
        unitId: attacker.id,
        from: { ...attacker.pos },
        to: { ...targetCoord },
        label: intent.label,
      });
      const cIdx = next.corpses.findIndex((c) => coordEq(c.pos, targetCoord));
      if (cIdx >= 0) {
        next.corpses.splice(cIdx, 1);
        events.push({ type: 'detonate', pos: { ...targetCoord }, tiles: [targetCoord] });
      }
      const victim = getUnitAt(next, targetCoord);
      if (victim && effDamage > 0) {
        if (victim.team === 'enemy' && victim.id !== attacker.id) {
          next.stats.friendlyFireHits += 1;
          if (next.aspectId === 'soul_weaver') {
            next.souls = Math.min(next.maxSouls, next.souls + 1);
          }
        }
        applyDamageToUnit(next, events, victim, effDamage, {
          sourceTeam: 'enemy',
          attackerPos: attacker.pos,
          kind: 'burn',
        });
      }
      continue;
    }

    if (intent.kind === 'summon') {
      const summonId = intent.summonsEnemyId ?? 'footman';
      let spawnPos: Coord | null = intent.targetPos;
      const t = getTileAt(next, spawnPos);
      if (
        !t ||
        t.type === 'pillar' ||
        t.type === 'chasm' ||
        getUnitAt(next, spawnPos) ||
        getAnchorAt(next, spawnPos) ||
        next.rifts.some((r) => coordEq(r.pos, spawnPos!))
      ) {
        spawnPos = findFreeTileNear(next, [
          { x: 2, y: 3 },
          { x: 6, y: 3 },
          { x: 4, y: 2 },
          { x: 3, y: 2 },
          { x: 5, y: 2 },
        ]);
      }
      if (spawnPos) {
        next.rifts.push({
          id: nextId('rift'),
          pos: { ...spawnPos },
          enemyDefId: summonId,
          elite: false,
          turnsUntilSpawn: 1,
        });
        events.push({
          type: 'attack',
          unitId: attacker.id,
          from: { ...attacker.pos },
          to: { ...spawnPos },
          label: intent.label,
        });
      }
      continue;
    }

    if (intent.kind === 'buff') {
      events.push({
        type: 'attack',
        unitId: attacker.id,
        from: { ...attacker.pos },
        to: { ...intent.targetPos },
        label: intent.label,
      });
      for (const c of liveTiles) {
        const ally = getUnitAt(next, c);
        if (ally && ally.team === 'enemy') {
          addStatus(ally, { type: 'empowered', value: 1, duration: 2 });
          events.push({
            type: 'status',
            unitId: ally.id,
            pos: { ...ally.pos },
            status: 'empowered',
            value: 1,
          });
          if (attacker.defId === 'astral_cantor') {
            addStatus(ally, { type: 'shield', value: 1 });
            events.push({
              type: 'status',
              unitId: ally.id,
              pos: { ...ally.pos },
              status: 'shield',
              value: 1,
            });
          }
        }
      }
      continue;
    }

    // Standard damaging intents: melee, line, lob, charge, aoe, boss_beam
    const attackerDef = getEnemyDef(attacker.defId);
    const attackerDomain =
      attackerDef.targetDomain ?? (intent.kind === 'melee' ? 'ground' : 'both');

    events.push({
      type: 'attack',
      unitId: attacker.id,
      from: { ...attacker.pos },
      to: { ...(liveTiles[0] ?? intent.targetPos) },
      label: intent.label,
    });

    for (const c of liveTiles) {
      const anchor = getAnchorAt(next, c);
      if (anchor && effDamage > 0 && attackerDomain !== 'air') {
        damageAnchor(next, events, anchor.id, effDamage);
      }

      const victim = getUnitAt(next, c);
      if (victim && victim.hp > 0 && effDamage > 0 && matchesDomain(victim, attackerDomain)) {
        const isFriendlyFire = victim.team === 'enemy' && victim.id !== attacker.id;
        const dealt = applyDamageToUnit(next, events, victim, effDamage, {
          sourceTeam: 'enemy',
          attackerPos: attacker.pos,
          kind: intent.kind,
        });
        if (isFriendlyFire && dealt > 0) {
          next.stats.friendlyFireHits += 1;
          addCombatLog(next, 'player', `FRIENDLY FIRE! ${attacker.name} struck ${victim.name} for ${dealt}!`);
          if (next.aspectId === 'soul_weaver') {
            next.souls = Math.min(next.maxSouls, next.souls + 1);
          }
          if (next.unlockedSkills.includes('wea_siphon_chaos')) {
            next.souls = Math.min(next.maxSouls, next.souls + 1);
            next.mana = Math.min(next.maxMana, next.mana + 6);
          }
        } else if (dealt > 0) {
          addCombatLog(next, 'enemy', `${attacker.name} hits ${victim.name} for ${dealt}.`);
        }
        if (victim.hp > 0 && intent.pushDistance && intent.pushDistance > 0) {
          const pushDir = intent.pull
            ? getDirection(victim.pos, attacker.pos)
            : intent.pushDir ?? attacker.facing;
          pushUnit(next, events, victim, pushDir, intent.pushDistance, {
            sourceTeam: 'enemy',
          });
        }
      }

      if (intent.createsTile) {
        const tile = getTileAt(next, c);
        if (tile && (tile.type === 'floor' || tile.type === 'grave')) {
          tile.type = intent.createsTile;
        }
      }
    }
  }

  // Tick terrain hazards (blight, brazier) & status durations
  for (const unit of next.units) {
    if (unit.hp <= 0) continue;
    const tile = getTileAt(next, unit.pos);
    if (tile && !isUnitAirborne(unit)) {
      if (tile.type === 'blight') {
        const immune = unit.team === 'player' && next.relicIds.includes('crown_of_ash');
        if (!immune) {
          applyDamageToUnit(next, events, unit, 1, { viaEnv: true, kind: 'blight' });
        }
      } else if (tile.type === 'brazier') {
        applyDamageToUnit(next, events, unit, 1, { viaEnv: true, kind: 'fire' });
      }
    }

    if (unit.hp > 0) {
      const blightedVal = getStatusValue(unit, 'blighted');
      if (blightedVal > 0) {
        applyDamageToUnit(next, events, unit, blightedVal, { viaEnv: true, kind: 'blight' });
      }
    }

    // Decrement timed statuses
    if (unit.hp > 0) {
      unit.statuses = unit.statuses
        .map((s) => (s.duration !== undefined ? { ...s, duration: s.duration - 1 } : s))
        .filter((s) => s.duration === undefined || s.duration > 0);
    }
  }

  // Process Spawn Rifts
  const remainingRifts: typeof next.rifts = [];
  for (const rift of next.rifts) {
    rift.turnsUntilSpawn -= 1;
    if (rift.turnsUntilSpawn > 0) {
      remainingRifts.push(rift);
      continue;
    }

    const blocker = getUnitAt(next, rift.pos);
    const anchor = getAnchorAt(next, rift.pos);
    if (blocker) {
      events.push({
        type: 'spawn_blocked',
        pos: { ...rift.pos },
        unitId: blocker.id,
        damage: 1,
      });
      applyDamageToUnit(next, events, blocker, 1, { viaEnv: true, kind: 'rift_block' });
    } else if (anchor) {
      events.push({
        type: 'spawn_blocked',
        pos: { ...rift.pos },
        damage: 1,
      });
      damageAnchor(next, events, anchor.id, 1);
    } else {
      const def = getEnemyDef(rift.enemyDefId);
      const riftTile = getTileAt(next, rift.pos);
      if (riftTile && riftTile.type !== 'pillar' && (riftTile.type !== 'chasm' || def.flying)) {
        const spawned = createEnemyUnit(next, rift.enemyDefId, rift.pos, rift.elite, 'acolyte');
        next.units.push(spawned);
        events.push({
          type: 'spawn',
          unitId: spawned.id,
          pos: { ...rift.pos },
          enemyDefId: rift.enemyDefId,
          elite: rift.elite,
        });
      }
    }
  }
  next.rifts = remainingRifts;

  evaluateBattleOutcome(next, events);
  if (next.status !== 'playing') {
    return { state: next, events };
  }

  // Replenish Souls from living Soul Anchors
  const livingAnchors = next.anchors.filter((a) => a.hp > 0).length;
  next.souls = Math.min(next.maxSouls, next.souls + livingAnchors);

  // Reset player & enemy AP and actions for new turn
  next.sovereignCastUsed = false;
  for (const u of next.units) {
    if (u.hp <= 0) continue;
    if (u.team === 'player') {
      u.ap = u.maxAp;
      u.defenseMode = false;
      u.hasMoved = false;
      u.hasActed = false;
      u.movedFrom = undefined;
      u.lastMoveApCost = undefined;
    } else {
      u.ap = u.maxAp;
      u.defenseMode = false;
    }
  }

  // Prune dead units before advancing to the next turn
  next.units = next.units.filter((u) => u.hp > 0);

  next.turn += 1;
  const rng = createRng((next.rngSeed + next.turn * 7919) >>> 0);
  const intentResult = computeEnemyIntents(next, rng);
  next.units = intentResult.units;
  next.intents = intentResult.intents;
  events.push(...intentResult.events);

  next.turnStartSnapshot = serializeSnapshot(next);
  return { state: next, events };
}

export function getBoardBounds(): number {
  return BOARD_SIZE;
}
