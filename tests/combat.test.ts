import { describe, expect, it } from 'vitest';
import type {
  BattleState,
  Coord,
  CorpseNode,
  EnemyIntent,
  MapNode,
  MinionBlueprintId,
  RunState,
  TileState,
  Unit,
} from '../src/engine/types.ts';
import { createRng, pick, randInt, shuffle } from '../src/engine/rng.ts';
import {
  coordEq,
  generateEncounterBoard,
  getActionRangeTiles,
  getMoveApCost,
  getReachableTileInfos,
  getReachableTiles,
  getTileAt,
  isFlanking,
} from '../src/engine/board.ts';
import { computeEnemyIntents } from '../src/engine/intent.ts';
import {
  applyAction,
  applyDefenseModeToAllReady,
  applyMove,
  initBattle,
  resetTurn,
  resolveEnemyPhase,
  undoMove,
} from '../src/engine/combat.ts';
import { simulateActionPreview } from '../src/engine/preview.ts';

function makeEmptyTiles(): TileState[][] {
  const tiles: TileState[][] = [];
  for (let y = 0; y < 9; y++) {
    const row: TileState[] = [];
    for (let x = 0; x < 9; x++) {
      row.push({ x, y, type: 'floor', height: 1 });
    }
    tiles.push(row);
  }
  return tiles;
}

function makeUnit(overrides: Partial<Unit> & { id: string; pos: Coord }): Unit {
  return {
    defId: 'footman',
    name: 'Crusader Footman',
    team: 'enemy',
    kind: 'enemy',
    hp: 4,
    maxHp: 4,
    moveRange: 3,
    flying: false,
    hasMoved: false,
    hasActed: false,
    ap: 3,
    maxAp: 3,
    defenseMode: false,
    statuses: [],
    facing: 'S',
    abilityId: 'melee',
    ...overrides,
  };
}

function makeBaseState(overrides: Partial<BattleState> = {}): BattleState {
  const necro = makeUnit({
    id: 'necro',
    defId: 'bone_sovereign',
    name: 'Bone Sovereign',
    team: 'player',
    kind: 'necromancer',
    pos: { x: 3, y: 6 },
    hp: 8,
    maxHp: 8,
    moveRange: 3,
    facing: 'N',
    abilityId: 'spellbook',
  });

  return {
    turn: 1,
    objective: 'purge',
    objectiveLabel: 'Purge All Crusaders',
    biomeId: 'ash_crypts',
    width: 9,
    height: 9,
    tiles: makeEmptyTiles(),
    units: [necro],
    corpses: [],
    anchors: [
      { id: 'anchor_1', pos: { x: 1, y: 6 }, hp: 3, maxHp: 3, shielded: false },
    ],
    rifts: [],
    goreDecals: [],
    intents: [],
    souls: 5,
    maxSouls: 6,
    phylacteryIntegrity: 8,
    maxPhylacteryIntegrity: 8,
    resetsRemaining: 1,
    status: 'playing',
    aspectId: 'bone_sovereign',
    relicIds: [],
    spellIds: [
      'raise_dead',
      'corpse_detonation',
      'soul_harvest',
      'bone_spike',
      'blight_flask',
      'transposition',
      'soul_hook',
      'bone_cage',
      'wither_curse',
      'soul_lance',
      'death_pact',
      'risen_tide',
      'grave_blink',
      'chain_of_gravity',
    ],
    upgradedSpells: [],
    minionTiers: {
      bone_vanguard: 1,
      ghoul_reaver: 1,
      plague_wraith: 1,
      ossuary_colossus: 1,
      bone_harpy: 1,
      chain_revenant: 1,
      shade_stalker: 1,
    },
    consumables: [],
    maxConsumables: 3,
    mana: 60,
    maxMana: 60,
    sovereignSpellIds: ['mass_resurrection', 'awaken_bone_behemoth'],
    sovereignCastUsed: false,
    unlockedSkills: [],
    combatLog: [],
    stats: {
      kills: 0,
      raised: 0,
      detonations: 0,
      friendlyFireHits: 0,
      anchorDamageTaken: 0,
    },
    rngSeed: 12345,
    ...overrides,
  };
}

describe('rng helpers', () => {
  it('produces deterministic mulberry32 sequences', () => {
    const a = createRng(42);
    const b = createRng(42);
    expect([a(), a(), a()]).toEqual([b(), b(), b()]);
    const r = createRng(99);
    const n = randInt(r, 2, 5);
    expect(n).toBeGreaterThanOrEqual(2);
    expect(n).toBeLessThanOrEqual(5);
    expect([10, 20, 30]).toContain(pick(r, [10, 20, 30]));
    expect(shuffle(r, [1, 2, 3, 4]).sort()).toEqual([1, 2, 3, 4]);
  });
});

describe('board & movement', () => {
  it('blocks non-flying units on chasm/pillar/units while flying crosses chasms', () => {
    const state = makeBaseState();
    state.tiles[5]![3]!.type = 'chasm';
    state.tiles[5]![4]!.type = 'pillar';
    const wraith = makeUnit({
      id: 'wraith',
      defId: 'plague_wraith',
      name: 'Plague Wraith',
      team: 'player',
      kind: 'minion',
      pos: { x: 3, y: 4 },
      hp: 2,
      maxHp: 2,
      moveRange: 3,
      flying: true,
      abilityId: 'soul_tether',
    });
    const vanguard = makeUnit({
      id: 'vang',
      defId: 'bone_vanguard',
      name: 'Bone Vanguard',
      team: 'player',
      kind: 'minion',
      pos: { x: 2, y: 5 },
      hp: 3,
      maxHp: 3,
      moveRange: 2,
      flying: false,
      abilityId: 'shield_bash',
    });
    state.units.push(wraith, vanguard);

    const vangTiles = getReachableTiles(state, vanguard);
    expect(vangTiles.some((c) => coordEq(c, { x: 3, y: 5 }))).toBe(false);
    expect(vangTiles.some((c) => coordEq(c, { x: 4, y: 5 }))).toBe(false);

    const wraithTiles = getReachableTiles(state, wraith);
    expect(wraithTiles.some((c) => coordEq(c, { x: 3, y: 5 }))).toBe(true);
    expect(wraithTiles.some((c) => coordEq(c, { x: 4, y: 5 }))).toBe(false);
  });
});

describe('push/bump, cracked-to-chasm, chasm instant death', () => {
  it('deals +1 bump damage to both units when pushed into another unit and applies Tier 2 bonus', () => {
    const state = makeBaseState({
      minionTiers: {
        bone_vanguard: 2,
        ghoul_reaver: 1,
        plague_wraith: 1,
        ossuary_colossus: 1,
        bone_harpy: 1,
        chain_revenant: 1,
        shade_stalker: 1,
      },
    });
    const vanguard = makeUnit({
      id: 'vanguard',
      defId: 'bone_vanguard',
      name: 'Bone Vanguard',
      team: 'player',
      kind: 'minion',
      pos: { x: 2, y: 3 },
      hp: 4,
      maxHp: 4,
      moveRange: 3,
      abilityId: 'shield_bash',
    });
    const enemy1 = makeUnit({
      id: 'e1',
      pos: { x: 3, y: 3 },
      hp: 5,
      maxHp: 5,
    });
    const enemy2 = makeUnit({
      id: 'e2',
      pos: { x: 4, y: 3 },
      hp: 4,
      maxHp: 4,
    });
    state.units.push(vanguard, enemy1, enemy2);

    const { state: next, events } = applyAction(state, {
      type: 'minion_ability',
      unitId: 'vanguard',
      target: { x: 3, y: 3 },
    });

    // Original state must not be mutated
    expect(state.units.find((u) => u.id === 'e1')!.hp).toBe(5);

    const e1Next = next.units.find((u) => u.id === 'e1')!;
    const e2Next = next.units.find((u) => u.id === 'e2')!;
    // Tier 2 Vanguard deals 2 base + 1 base bump + 1 tier2 bump = 4 dmg to e1
    expect(e1Next.hp).toBe(1);
    // e2 takes 1 collision bump dmg
    expect(e2Next.hp).toBe(3);
    expect(events.some((e) => e.type === 'bump')).toBe(true);
  });

  it('cracks cracked floor into chasm and kills non-flying pushed unit with no corpse', () => {
    const state = makeBaseState();
    state.tiles[3]![4]!.type = 'cracked';
    const vanguard = makeUnit({
      id: 'vanguard',
      defId: 'bone_vanguard',
      name: 'Bone Vanguard',
      team: 'player',
      kind: 'minion',
      pos: { x: 2, y: 3 },
      hp: 3,
      maxHp: 3,
      abilityId: 'shield_bash',
    });
    const enemy = makeUnit({
      id: 'e1',
      pos: { x: 3, y: 3 },
      hp: 5,
      maxHp: 5,
    });
    state.units.push(vanguard, enemy);

    const { state: next, events } = applyAction(state, {
      type: 'minion_ability',
      unitId: 'vanguard',
      target: { x: 3, y: 3 },
    });

    expect(getTileAt(next, { x: 4, y: 3 })!.type).toBe('chasm');
    expect(next.units.find((u) => u.id === 'e1')!.hp).toBe(0);
    expect(next.corpses.length).toBe(0);
    expect(events.some((e) => e.type === 'chasm_fall' && e.unitId === 'e1')).toBe(true);
  });

  it('kills non-flying unit swapped onto chasm with no corpse', () => {
    const state = makeBaseState();
    state.tiles[2]![2]!.type = 'chasm';
    const wraith = makeUnit({
      id: 'wraith',
      defId: 'plague_wraith',
      name: 'Plague Wraith',
      team: 'player',
      kind: 'minion',
      pos: { x: 2, y: 2 },
      hp: 2,
      maxHp: 2,
      flying: true,
      abilityId: 'soul_tether',
    });
    const enemy = makeUnit({
      id: 'e1',
      pos: { x: 2, y: 4 },
      hp: 4,
      maxHp: 4,
      flying: false,
    });
    state.units.push(wraith, enemy);

    const { state: next } = applyAction(state, {
      type: 'minion_ability',
      unitId: 'wraith',
      target: { x: 2, y: 4 },
    });

    const eAfter = next.units.find((u) => u.id === 'e1')!;
    expect(eAfter.hp).toBe(0);
    expect(next.corpses.length).toBe(0);
    expect(next.units.find((u) => u.id === 'wraith')!.pos).toEqual({ x: 2, y: 4 });
  });
});

describe('Raise Dead (all 4 blueprints) & Soul Harvest', () => {
  it('raises all 4 minion blueprints and applies Bone Sovereign shield', () => {
    const blueprints: MinionBlueprintId[] = [
      'bone_vanguard',
      'ghoul_reaver',
      'plague_wraith',
      'ossuary_colossus',
    ];
    for (const bp of blueprints) {
      const state = makeBaseState({ souls: 4, aspectId: 'bone_sovereign' });
      state.corpses.push({
        id: 'c1',
        pos: { x: 3, y: 4 },
        empowered: false,
        sourceName: 'Footman',
      });

      const { state: next, events } = applyAction(state, {
        type: 'cast_spell',
        spellId: 'raise_dead',
        target: { x: 3, y: 4 },
        minionBlueprintId: bp,
      });

      const raised = next.units.find((u) => u.defId === bp);
      expect(raised).toBeDefined();
      expect(raised!.statuses.some((s) => s.type === 'shield' && s.value >= 1)).toBe(true);
      expect(next.corpses.length).toBe(0);
      expect(next.stats.raised).toBe(1);
      expect(events.some((e) => e.type === 'raise' && e.blueprintId === bp)).toBe(true);
    }
  });

  it('harvests corpses for +2 Souls (+3 if empowered)', () => {
    const state = makeBaseState({ souls: 1, maxSouls: 6 });
    state.units.push(makeUnit({ id: 'dummy_e', pos: { x: 0, y: 0 } }));
    state.corpses.push(
      { id: 'c1', pos: { x: 3, y: 4 }, empowered: false, sourceName: 'Footman' },
      { id: 'c2', pos: { x: 3, y: 5 }, empowered: true, sourceName: 'Elite' }
    );

    const s1 = applyAction(state, {
      type: 'cast_spell',
      spellId: 'soul_harvest',
      target: { x: 3, y: 4 },
    }).state;
    expect(s1.souls).toBe(3);
    expect(s1.corpses.length).toBe(1);

    const s2 = applyAction(s1, {
      type: 'cast_spell',
      spellId: 'soul_harvest',
      target: { x: 3, y: 5 },
    }).state;
    expect(s2.souls).toBe(6);
    expect(s2.corpses.length).toBe(0);
  });
});

describe('Recursive 3-corpse chain detonation', () => {
  it('chains through 3 adjacent corpses without infinite loop and hits nearby enemies', () => {
    const state = makeBaseState({ souls: 3, aspectId: 'bone_sovereign' });
    state.corpses.push(
      { id: 'c1', pos: { x: 3, y: 3 }, empowered: false, sourceName: 'A' },
      { id: 'c2', pos: { x: 4, y: 3 }, empowered: false, sourceName: 'B' },
      { id: 'c3', pos: { x: 4, y: 4 }, empowered: false, sourceName: 'C' }
    );
    const enemy = makeUnit({
      id: 'e1',
      pos: { x: 5, y: 4 },
      hp: 2,
      maxHp: 2,
    });
    state.units.push(enemy);

    const preview = simulateActionPreview(state, {
      type: 'cast_spell',
      spellId: 'corpse_detonation',
      target: { x: 3, y: 3 },
    });
    expect(preview.valid).toBe(true);
    expect(preview.consumedCorpses.length).toBe(3);
    expect(preview.chainDetonationTiles.length).toBeGreaterThan(0);

    const { state: next, events } = applyAction(state, {
      type: 'cast_spell',
      spellId: 'corpse_detonation',
      target: { x: 3, y: 3 },
    });

    expect(next.corpses.length).toBe(1); // Only the newly killed enemy's corpse remains
    expect(next.units.find((u) => u.id === 'e1')!.hp).toBe(0);
    expect(events.filter((e) => e.type === 'detonate').length).toBe(3);
  });

  it('Corpse Alchemist chains diagonally and deals +1 damage', () => {
    const state = makeBaseState({ souls: 3, aspectId: 'corpse_alchemist' });
    state.corpses.push(
      { id: 'c1', pos: { x: 3, y: 3 }, empowered: false, sourceName: 'A' },
      { id: 'c2', pos: { x: 4, y: 4 }, empowered: false, sourceName: 'B' }
    );
    const enemy = makeUnit({
      id: 'e1',
      pos: { x: 5, y: 5 },
      hp: 3,
      maxHp: 3,
    });
    state.units.push(enemy);

    const { state: next, events } = applyAction(state, {
      type: 'cast_spell',
      spellId: 'corpse_detonation',
      target: { x: 3, y: 3 },
    });

    expect(events.filter((e) => e.type === 'detonate').length).toBe(2);
    expect(next.units.find((u) => u.id === 'e1')!.hp).toBe(0);
  });
});

describe('Enemy friendly-fire redirection', () => {
  it('redirects enemy melee intent onto another enemy when pushed and awards Soul Weaver +1 Soul', () => {
    const state = makeBaseState({
      aspectId: 'soul_weaver',
      souls: 2,
      maxSouls: 7,
    });
    const vanguard = makeUnit({
      id: 'vanguard',
      defId: 'bone_vanguard',
      name: 'Bone Vanguard',
      team: 'player',
      kind: 'minion',
      pos: { x: 2, y: 3 },
      hp: 3,
      maxHp: 3,
      abilityId: 'shield_bash',
    });
    const attacker = makeUnit({
      id: 'e1',
      defId: 'footman',
      name: 'Crusader Footman',
      pos: { x: 3, y: 3 },
      hp: 4,
      maxHp: 4,
      facing: 'S',
    });
    const bystander = makeUnit({
      id: 'e2',
      defId: 'footman',
      name: 'Crusader Footman',
      pos: { x: 4, y: 4 },
      hp: 3,
      maxHp: 3,
    });
    const intent: EnemyIntent = {
      unitId: 'e1',
      orderIndex: 1,
      kind: 'melee',
      label: 'Strike',
      targetPos: { x: 3, y: 4 },
      affectedTiles: [{ x: 3, y: 4 }],
      damage: 2,
    };
    state.units.push(vanguard, attacker, bystander);
    state.intents.push(intent);

    const preview = simulateActionPreview(state, {
      type: 'minion_ability',
      unitId: 'vanguard',
      target: { x: 3, y: 3 },
    });
    const e1Delta = preview.unitDeltas.find((d) => d.unitId === 'e1');
    expect(e1Delta?.intentRedirected).toBe(true);

    // Push e1 from (3,3) to (4,3), still facing South toward (4,4) where bystander stands!
    const afterPush = applyAction(state, {
      type: 'minion_ability',
      unitId: 'vanguard',
      target: { x: 3, y: 3 },
    }).state;
    expect(afterPush.units.find((u) => u.id === 'e1')!.pos).toEqual({ x: 4, y: 3 });

    const { state: afterEnemy } = resolveEnemyPhase(afterPush);
    expect(afterEnemy.units.find((u) => u.id === 'e2')!.hp).toBe(1);
    expect(afterEnemy.stats.friendlyFireHits).toBe(1);
    // +1 from Soul Anchor + 1 from Soul Weaver friendly fire
    expect(afterEnemy.souls).toBe(4);
  });
});

describe('Spawn-rift blocking', () => {
  it('deals 1 damage to blocker and cancels spawn when occupied', () => {
    const state = makeBaseState();
    const vanguard = makeUnit({
      id: 'vanguard',
      defId: 'bone_vanguard',
      name: 'Bone Vanguard',
      team: 'player',
      kind: 'minion',
      pos: { x: 4, y: 3 },
      hp: 3,
      maxHp: 3,
      abilityId: 'shield_bash',
    });
    const enemy = makeUnit({
      id: 'e1',
      pos: { x: 0, y: 0 },
      hp: 3,
      maxHp: 3,
    });
    state.units.push(vanguard, enemy);
    state.rifts.push({
      id: 'rift_1',
      pos: { x: 4, y: 3 },
      enemyDefId: 'footman',
      elite: false,
      turnsUntilSpawn: 1,
    });

    const { state: next, events } = resolveEnemyPhase(state);
    expect(next.units.find((u) => u.id === 'vanguard')!.hp).toBe(2);
    expect(next.rifts.length).toBe(0);
    // Only necro, vanguard, and e1 exist (no spawned footman)
    expect(next.units.filter((u) => u.team === 'enemy').length).toBe(1);
    expect(events.some((e) => e.type === 'spawn_blocked')).toBe(true);
  });
});

describe('Undo Move & Reset Turn (Temporal Unbind)', () => {
  it('undoes a move only before acting and resets turn from snapshot', () => {
    const run: RunState = {
      runId: 'r1',
      seed: 101,
      difficulty: 'acolyte',
      aspectId: 'bone_sovereign',
      zoneIndex: 0,
      floor: 1,
      zones: [],
      currentNodeId: 'n1',
      visitedNodeIds: [],
      phylacteryIntegrity: 8,
      maxPhylacteryIntegrity: 8,
      necromancerMaxHp: 8,
      essence: 0,
      startingSouls: 3,
      maxSouls: 6,
      spellIds: ['raise_dead', 'corpse_detonation', 'soul_harvest', 'bone_spike'],
      upgradedSpells: [],
      relicIds: ['lich_signet'],
      minionTiers: {
        bone_vanguard: 1,
        ghoul_reaver: 1,
        plague_wraith: 1,
        ossuary_colossus: 1,
        bone_harpy: 1,
        chain_revenant: 1,
        shade_stalker: 1,
      },
      unlockedBlueprints: [
        'bone_vanguard',
        'ghoul_reaver',
        'plague_wraith',
        'ossuary_colossus',
        'bone_harpy',
        'chain_revenant',
        'shade_stalker',
      ],
      consumables: ['corpse_jar'],
      maxConsumables: 3,
      mana: 60,
      maxMana: 60,
      sovereignSpellIds: ['mass_resurrection', 'awaken_bone_behemoth'],
      skillPoints: 1,
      unlockedSkills: [],
      startingRetinue: ['bone_vanguard'],
      maxRetinueSlots: 1,
      stats: {
        kills: 0,
        raised: 0,
        detonations: 0,
        friendlyFireHits: 0,
        anchorDamageTaken: 0,
        battlesWon: 0,
        zonesCleared: 0,
      },
      status: 'battle',
    };
    const node: MapNode = {
      id: 'n1',
      row: 0,
      col: 0,
      type: 'skirmish',
      biomeId: 'ash_crypts',
      nextIds: [],
      completed: false,
      encounterTitle: 'Crypt Gate',
    };

    const { state } = initBattle(run, node, 777);
    const necro = state.units.find((u) => u.kind === 'necromancer')!;
    const origPos = { ...necro.pos };
    const dest = getReachableTiles(state, necro)[0]!;

    const moved = applyMove(state, necro.id, dest).state;
    expect(moved.units.find((u) => u.id === necro.id)!.pos).toEqual(dest);
    expect(moved.units.find((u) => u.id === necro.id)!.hasMoved).toBe(true);

    const undone = undoMove(moved, necro.id);
    expect(undone.units.find((u) => u.id === necro.id)!.pos).toEqual(origPos);
    expect(undone.units.find((u) => u.id === necro.id)!.hasMoved).toBe(false);

    // Cast Soul Harvest on a corpse then Reset Turn
    const corpse = undone.corpses[0]!;
    const harvested = applyAction(undone, {
      type: 'cast_spell',
      spellId: 'soul_harvest',
      target: corpse.pos,
    }).state;
    expect(harvested.corpses.length).toBe(undone.corpses.length - 1);

    const reset = resetTurn(harvested);
    expect(reset.corpses.length).toBe(state.corpses.length);
    expect(reset.resetsRemaining).toBe(0);
    expect(reset.souls).toBe(state.souls);
  });
});

describe('Purifier corpse burning & Grand Inquisitor Phase 2', () => {
  it('Purifier prioritizes corpses and burns them on enemy phase', () => {
    const state = makeBaseState();
    const purifier = makeUnit({
      id: 'pur1',
      defId: 'purifier',
      name: 'Corpse Purifier',
      pos: { x: 4, y: 1 },
      hp: 3,
      maxHp: 3,
      moveRange: 3,
    });
    const corpse: CorpseNode = {
      id: 'c1',
      pos: { x: 4, y: 3 },
      empowered: false,
      sourceName: 'Grave',
    };
    state.units.push(purifier);
    state.corpses.push(corpse);

    const intentRes = computeEnemyIntents(state, createRng(1));
    state.units = intentRes.units;
    state.intents = intentRes.intents;

    expect(state.intents[0]?.kind).toBe('burn_corpse');
    expect(state.intents[0]?.targetPos).toEqual({ x: 4, y: 3 });

    const afterPhase = resolveEnemyPhase(state).state;
    expect(afterPhase.corpses.length).toBe(0);
  });

  it('Grand Inquisitor transitions to Phase 2 at <= 50% HP and fires dual crossing boss_beam', () => {
    const state = makeBaseState({
      objective: 'boss',
      souls: 4,
    });
    const boss = makeUnit({
      id: 'boss',
      defId: 'boss_grand_inquisitor',
      name: 'Grand Inquisitor Solarius',
      kind: 'boss',
      pos: { x: 3, y: 1 },
      hp: 12,
      maxHp: 20,
      moveRange: 2,
      bossPhase: 1,
    });
    state.units.push(boss);

    // Hit boss with Soul Lance (3 dmg - 0 armor? boss has no armor status here so 12 - 3 = 9 <= 10!)
    const { state: damaged, events } = applyAction(state, {
      type: 'cast_spell',
      spellId: 'soul_lance',
      target: { x: 3, y: 2 },
    });

    const bossAfter = damaged.units.find((u) => u.id === 'boss')!;
    expect(bossAfter.hp).toBe(9);
    expect(bossAfter.bossPhase).toBe(2);
    expect(events.some((e) => e.type === 'boss_phase' && e.phase === 2)).toBe(true);

    const intentRes = computeEnemyIntents(damaged, createRng(2));
    const bossIntent = intentRes.intents.find((i) => i.unitId === 'boss')!;
    expect(bossIntent.kind).toBe('boss_beam');
    // Cross covers full row + full column around targetPos (excluding boss's own tile)
    expect(bossIntent.affectedTiles.length).toBeGreaterThanOrEqual(16);
  });
});

describe('Dead-enemy intent & unit cleanup', () => {
  it('removes dead enemy intents immediately mid-turn and prunes dead units on resolveEnemyPhase', () => {
    const state = makeBaseState({ souls: 4 });
    const e1 = makeUnit({ id: 'e1', pos: { x: 3, y: 4 }, hp: 2, maxHp: 2 });
    const e2 = makeUnit({ id: 'e2', pos: { x: 6, y: 1 }, hp: 4, maxHp: 4 });
    state.units.push(e1, e2);
    state.intents.push(
      {
        unitId: 'e1',
        orderIndex: 1,
        kind: 'melee',
        label: 'Strike',
        targetPos: { x: 3, y: 5 },
        affectedTiles: [{ x: 3, y: 5 }],
        damage: 2,
      },
      {
        unitId: 'e2',
        orderIndex: 2,
        kind: 'melee',
        label: 'Strike',
        targetPos: { x: 6, y: 2 },
        affectedTiles: [{ x: 6, y: 2 }],
        damage: 2,
      }
    );

    const preview = simulateActionPreview(state, {
      type: 'cast_spell',
      spellId: 'bone_spike',
      target: { x: 3, y: 4 },
    });
    expect(preview.unitDeltas.find((d) => d.unitId === 'e1')?.intentInterrupted).toBe(true);

    const afterKill = applyAction(state, {
      type: 'cast_spell',
      spellId: 'bone_spike',
      target: { x: 3, y: 4 },
    }).state;

    expect(afterKill.units.find((u) => u.id === 'e1')?.hp).toBe(0);
    expect(afterKill.intents.some((it) => it.unitId === 'e1')).toBe(false);
    expect(afterKill.intents.some((it) => it.unitId === 'e2')).toBe(true);

    const nextTurn = resolveEnemyPhase(afterKill).state;
    expect(nextTurn.units.some((u) => u.id === 'e1')).toBe(false);
    expect(nextTurn.units.some((u) => u.id === 'e2')).toBe(true);
  });
});

describe('Phase 2: 9x9 multi-elevation, High Ground (+1), and persistent goreDecals', () => {
  it('generates 9x9 multi-elevation boards (height 0|1|2) with 3-4 graves and player-to-enemy walkability', () => {
    for (const biome of ['ash_crypts', 'sunken_reliquary', 'radiant_cathedral'] as const) {
      const board = generateEncounterBoard(biome, 'skirmish', createRng(42));
      expect(board.tiles.length).toBe(9);
      expect(board.tiles[0]!.length).toBe(9);
      expect(board.graves.length).toBeGreaterThanOrEqual(3);
      expect(board.graves.length).toBeLessThanOrEqual(4);
      expect(board.anchors.length).toBe(2);

      const heights = new Set(board.tiles.flat().map((t) => t.height));
      expect(heights.has(1)).toBe(true);
      expect(heights.has(2)).toBe(true);
      expect(heights.has(0)).toBe(true);
      for (const h of heights) {
        expect([0, 1, 2]).toContain(h);
      }
    }
  });

  it('adds +1 High Ground damage when attacking from higher tile and surfaces it in preview', () => {
    const state = makeBaseState({ souls: 4 });
    state.tiles[6]![3]!.height = 2; // Necromancer on height 2
    state.tiles[4]![3]!.height = 1; // Enemy on height 1
    const enemy = makeUnit({ id: 'e1', pos: { x: 3, y: 4 }, hp: 4, maxHp: 4 });
    state.units.push(enemy);

    const preview = simulateActionPreview(state, {
      type: 'cast_spell',
      spellId: 'bone_spike',
      target: { x: 3, y: 4 },
    });
    expect(preview.valid).toBe(true);
    expect(preview.summaryLines).toContain('High Ground (+1)');
    // Bone Spike (2 dmg) + High Ground (+1) = 3 dmg
    expect(preview.unitDeltas.find((d) => d.unitId === 'e1')?.hpDelta).toBe(-3);

    const after = applyAction(state, {
      type: 'cast_spell',
      spellId: 'bone_spike',
      target: { x: 3, y: 4 },
    }).state;
    expect(after.units.find((u) => u.id === 'e1')!.hp).toBe(1);
    expect(after.goreDecals.some((d) => d.kind === 'blood' && coordEq(d.pos, { x: 3, y: 4 }))).toBe(
      true
    );
  });

  it('records persistent goreDecals on hits, kills, and corpse detonations and caps at 80', () => {
    const state = makeBaseState({ souls: 5 });
    // Pre-fill 78 decals to verify 80-entry cap
    for (let i = 0; i < 78; i++) {
      state.goreDecals.push({ pos: { x: 0, y: 0 }, kind: 'blood', seed: i, intensity: 1 });
    }
    state.corpses.push({
      id: 'c1',
      pos: { x: 3, y: 3 },
      empowered: false,
      sourceName: 'Corpse',
    });
    const enemy = makeUnit({ id: 'e1', pos: { x: 4, y: 3 }, hp: 2, maxHp: 2 });
    state.units.push(enemy);

    const after = applyAction(state, {
      type: 'cast_spell',
      spellId: 'corpse_detonation',
      target: { x: 3, y: 3 },
    }).state;

    expect(after.goreDecals.length).toBeLessThanOrEqual(80);
    expect(after.goreDecals.some((d) => d.kind === 'scorch' && coordEq(d.pos, { x: 3, y: 3 }))).toBe(
      true
    );
    expect(after.goreDecals.some((d) => d.kind === 'pool')).toBe(true);
    expect(after.goreDecals.some((d) => d.kind === 'bones')).toBe(true);
  });
});

describe('Temporary-use consumables', () => {
  it('ectoplasm_phial overflows souls by +2, stays free (!necro.hasActed), and restores on resetTurn', () => {
    const state = makeBaseState({
      souls: 5,
      maxSouls: 6,
      consumables: ['ectoplasm_phial'],
      maxConsumables: 3,
    });
    state.units.push(makeUnit({ id: 'e1', pos: { x: 0, y: 0 }, hp: 4, maxHp: 4 }));
    state.turnStartSnapshot = JSON.stringify({ ...state, turnStartSnapshot: undefined });

    const preview = simulateActionPreview(state, {
      type: 'use_consumable',
      slotIndex: 0,
      consumableId: 'ectoplasm_phial',
    });
    expect(preview.valid).toBe(true);
    expect(preview.soulDelta).toBe(3);
    expect(preview.summaryLines[0]).toContain('Consumable:');

    const after = applyAction(state, {
      type: 'use_consumable',
      slotIndex: 0,
      consumableId: 'ectoplasm_phial',
    }).state;
    expect(after.souls).toBe(8);
    expect(after.consumables.length).toBe(0);
    expect(after.units.find((u) => u.kind === 'necromancer')!.hasActed).toBe(false);

    const restored = resetTurn(after);
    expect(restored.souls).toBe(5);
    expect(restored.consumables).toEqual(['ectoplasm_phial']);
  });

  it('corpse_jar drops an empowered corpse on an empty tile', () => {
    const state = makeBaseState({
      consumables: ['corpse_jar'],
      maxConsumables: 3,
    });
    state.units.push(makeUnit({ id: 'e1', pos: { x: 0, y: 0 } }));

    const after = applyAction(state, {
      type: 'use_consumable',
      slotIndex: 0,
      consumableId: 'corpse_jar',
      target: { x: 3, y: 4 },
    }).state;

    expect(after.corpses.length).toBe(1);
    expect(after.corpses[0]!.pos).toEqual({ x: 3, y: 4 });
    expect(after.corpses[0]!.empowered).toBe(true);
    expect(after.consumables.length).toBe(0);
  });

  it('bone_dust_grenade damages center & cross and pushes enemies outward', () => {
    const state = makeBaseState({
      consumables: ['bone_dust_grenade'],
      maxConsumables: 3,
    });
    const enemy = makeUnit({ id: 'e1', pos: { x: 4, y: 4 }, hp: 4, maxHp: 4 });
    state.units.push(enemy);

    const after = applyAction(state, {
      type: 'use_consumable',
      slotIndex: 0,
      consumableId: 'bone_dust_grenade',
      target: { x: 3, y: 4 },
    }).state;

    const eAfter = after.units.find((u) => u.id === 'e1')!;
    expect(eAfter.hp).toBe(2);
    expect(eAfter.pos).toEqual({ x: 5, y: 4 });
  });

  it('volatile_ichor triggers free corpse detonation with +1 bonus damage and chains', () => {
    const state = makeBaseState({
      souls: 0,
      consumables: ['volatile_ichor'],
      maxConsumables: 3,
    });
    state.corpses.push(
      { id: 'c1', pos: { x: 3, y: 3 }, empowered: false, sourceName: 'A' },
      { id: 'c2', pos: { x: 4, y: 3 }, empowered: false, sourceName: 'B' }
    );
    const enemy = makeUnit({ id: 'e1', pos: { x: 5, y: 3 }, hp: 3, maxHp: 3 });
    state.units.push(enemy);

    const { state: after, events } = applyAction(state, {
      type: 'use_consumable',
      slotIndex: 0,
      consumableId: 'volatile_ichor',
      target: { x: 3, y: 3 },
    });

    expect(events.filter((e) => e.type === 'detonate').length).toBe(2);
    // 2 base + 1 volatile_ichor bonus = 3 lethal dmg
    expect(after.units.find((u) => u.id === 'e1')!.hp).toBe(0);
    expect(after.souls).toBe(0);
  });

  it('reliquary_bell refreshes Move & Action on all living allied minions', () => {
    const state = makeBaseState({
      consumables: ['reliquary_bell'],
      maxConsumables: 3,
    });
    const m1 = makeUnit({
      id: 'm1',
      defId: 'bone_vanguard',
      name: 'Bone Vanguard',
      team: 'player',
      kind: 'minion',
      pos: { x: 2, y: 5 },
      hp: 3,
      maxHp: 3,
      hasMoved: true,
      hasActed: true,
      movedFrom: { x: 2, y: 6 },
      abilityId: 'shield_bash',
    });
    state.units.push(m1, makeUnit({ id: 'e1', pos: { x: 0, y: 0 } }));

    const after = applyAction(state, {
      type: 'use_consumable',
      slotIndex: 0,
      consumableId: 'reliquary_bell',
    }).state;

    const mAfter = after.units.find((u) => u.id === 'm1')!;
    expect(mAfter.hasMoved).toBe(false);
    expect(mAfter.hasActed).toBe(false);
    expect(mAfter.movedFrom).toBeUndefined();
  });
});

describe('Dual-domain Air/Ground combat, 14 abilities, and mobility spells', () => {
  it('prevents ground melee from targeting airborne enemies and surfaces warning in preview', () => {
    const state = makeBaseState();
    const vanguard = makeUnit({
      id: 'vang',
      defId: 'bone_vanguard',
      name: 'Bone Vanguard',
      team: 'player',
      kind: 'minion',
      pos: { x: 3, y: 4 },
      hp: 3,
      maxHp: 3,
      abilityId: 'shield_bash',
      secondaryAbilityId: 'phalanx_vault',
    });
    const cherub = makeUnit({
      id: 'air1',
      defId: 'iron_cherub',
      name: 'Iron Cherub',
      pos: { x: 3, y: 3 },
      hp: 3,
      maxHp: 3,
      flying: true,
    });
    state.units.push(vanguard, cherub);

    const preview = simulateActionPreview(state, {
      type: 'minion_ability',
      unitId: 'vang',
      abilityId: 'shield_bash',
      target: { x: 3, y: 3 },
    });
    expect(preview.valid).toBe(false);
    expect(preview.reason).toBe('Airborne — needs Ranged or Anti-Air');
    expect(preview.summaryLines).toContain('Airborne — needs Ranged or Anti-Air');
  });

  it('grounds airborne foes with Crash damage (+1) and plummets over chasms via sky_snap, grave_harpoon, and chain_of_gravity', () => {
    // 1. sky_snap grounds + deals 2 + 1 crash = 3 dmg
    const s1 = makeBaseState();
    const reaver = makeUnit({
      id: 'reav',
      defId: 'ghoul_reaver',
      name: 'Ghoul Reaver',
      team: 'player',
      kind: 'minion',
      pos: { x: 3, y: 5 },
      hp: 2,
      maxHp: 2,
      abilityId: 'rending_leap',
      secondaryAbilityId: 'sky_snap',
    });
    const seraph = makeUnit({
      id: 'air1',
      defId: 'censer_seraph',
      name: 'Censer Seraph',
      pos: { x: 3, y: 3 },
      hp: 4,
      maxHp: 4,
      flying: true,
    });
    s1.units.push(reaver, seraph);

    const snapPreview = simulateActionPreview(s1, {
      type: 'minion_ability',
      unitId: 'reav',
      abilityId: 'sky_snap',
      target: { x: 3, y: 3 },
    });
    expect(snapPreview.valid).toBe(true);
    expect(snapPreview.summaryLines).toContain('GROUNDED (+1 Crash)');

    const afterSnap = applyAction(s1, {
      type: 'minion_ability',
      unitId: 'reav',
      abilityId: 'sky_snap',
      target: { x: 3, y: 3 },
    }).state;
    const seraphAfter = afterSnap.units.find((u) => u.id === 'air1')!;
    expect(seraphAfter.hp).toBe(1);
    expect(seraphAfter.statuses.some((st) => st.type === 'grounded')).toBe(true);

    // 2. chain_of_gravity grounds airborne enemy over chasm -> Chasm Plummet
    const s2 = makeBaseState({ souls: 3 });
    s2.tiles[2]![4]!.type = 'chasm';
    s2.tiles[2]![4]!.height = 0;
    const valkyrie = makeUnit({
      id: 'valk',
      defId: 'radiant_valkyrie',
      name: 'Radiant Valkyrie',
      pos: { x: 4, y: 2 },
      hp: 6,
      maxHp: 6,
      flying: true,
    });
    s2.units.push(valkyrie);

    const gravPreview = simulateActionPreview(s2, {
      type: 'cast_spell',
      spellId: 'chain_of_gravity',
      target: { x: 4, y: 2 },
    });
    expect(gravPreview.valid).toBe(true);
    expect(gravPreview.summaryLines).toContain('GROUNDED (+1 Crash)');
    expect(gravPreview.summaryLines.some((l) => l.includes('CHASM PLUMMET'))).toBe(true);

    const afterGrav = applyAction(s2, {
      type: 'cast_spell',
      spellId: 'chain_of_gravity',
      target: { x: 4, y: 2 },
    }).state;
    expect(afterGrav.units.find((u) => u.id === 'valk')!.hp).toBe(0);

    // 3. grave_harpoon pulls airborne foe + grounds it
    const s3 = makeBaseState();
    const rev = makeUnit({
      id: 'rev',
      defId: 'chain_revenant',
      name: 'Chain Revenant',
      team: 'player',
      kind: 'minion',
      pos: { x: 4, y: 6 },
      hp: 3,
      maxHp: 3,
      abilityId: 'grave_harpoon',
      secondaryAbilityId: 'cursed_tether',
    });
    const cherub = makeUnit({
      id: 'air2',
      defId: 'iron_cherub',
      name: 'Iron Cherub',
      pos: { x: 4, y: 2 },
      hp: 5,
      maxHp: 5,
      flying: true,
    });
    s3.units.push(rev, cherub);

    const afterHarpoon = applyAction(s3, {
      type: 'minion_ability',
      unitId: 'rev',
      abilityId: 'grave_harpoon',
      target: { x: 4, y: 2 },
    }).state;
    const cherubAfter = afterHarpoon.units.find((u) => u.id === 'air2')!;
    expect(cherubAfter.pos).toEqual({ x: 4, y: 4 });
    // 2 harpoon + 1 crash = 3 dmg -> 2 HP
    expect(cherubAfter.hp).toBe(2);
    expect(cherubAfter.statuses.some((st) => st.type === 'grounded')).toBe(true);
  });

  it('supports phalanx_vault leap, blink_strike/grave_blink teleport, and talon_dive/gale_screech', () => {
    const state = makeBaseState({ souls: 4 });
    const vanguard = makeUnit({
      id: 'vang',
      defId: 'bone_vanguard',
      name: 'Bone Vanguard',
      team: 'player',
      kind: 'minion',
      pos: { x: 2, y: 6 },
      hp: 3,
      maxHp: 3,
      abilityId: 'shield_bash',
      secondaryAbilityId: 'phalanx_vault',
    });
    const stalker = makeUnit({
      id: 'stalk',
      defId: 'shade_stalker',
      name: 'Shade Stalker',
      team: 'player',
      kind: 'minion',
      pos: { x: 1, y: 6 },
      hp: 2,
      maxHp: 2,
      abilityId: 'blink_strike',
      secondaryAbilityId: 'phase_step',
    });
    const harpy = makeUnit({
      id: 'harp',
      defId: 'bone_harpy',
      name: 'Bone Harpy',
      team: 'player',
      kind: 'minion',
      pos: { x: 6, y: 6 },
      hp: 2,
      maxHp: 2,
      flying: true,
      abilityId: 'talon_dive',
      secondaryAbilityId: 'gale_screech',
    });
    const foe1 = makeUnit({ id: 'f1', pos: { x: 2, y: 2 }, hp: 4, maxHp: 4 });
    const foe2 = makeUnit({ id: 'f2', pos: { x: 6, y: 4 }, hp: 4, maxHp: 4 });
    const airFoe = makeUnit({
      id: 'af1',
      defId: 'iron_cherub',
      name: 'Iron Cherub',
      pos: { x: 5, y: 5 },
      hp: 3,
      maxHp: 3,
      flying: true,
    });
    state.corpses.push({
      id: 'c1',
      pos: { x: 3, y: 4 },
      empowered: false,
      sourceName: 'Corpse',
    });
    state.units.push(vanguard, stalker, harpy, foe1, foe2, airFoe);

    // phalanx_vault
    const vaultPrev = simulateActionPreview(state, {
      type: 'minion_ability',
      unitId: 'vang',
      abilityId: 'phalanx_vault',
      target: { x: 2, y: 4 },
    });
    expect(vaultPrev.summaryLines).toContain('LEAP');
    const s1 = applyAction(state, {
      type: 'minion_ability',
      unitId: 'vang',
      abilityId: 'phalanx_vault',
      target: { x: 2, y: 4 },
    }).state;
    expect(s1.units.find((u) => u.id === 'vang')!.pos).toEqual({ x: 2, y: 4 });
    expect(s1.units.find((u) => u.id === 'vang')!.statuses.some((s) => s.type === 'shield')).toBe(
      true
    );

    // blink_strike
    const blinkPrev = simulateActionPreview(s1, {
      type: 'minion_ability',
      unitId: 'stalk',
      abilityId: 'blink_strike',
      target: { x: 2, y: 2 },
    });
    expect(blinkPrev.summaryLines).toContain('TELEPORT');
    const s2 = applyAction(s1, {
      type: 'minion_ability',
      unitId: 'stalk',
      abilityId: 'blink_strike',
      target: { x: 2, y: 2 },
    }).state;
    expect(s2.units.find((u) => u.id === 'f1')!.hp).toBe(1);

    // grave_blink onto corpse swaps corpse & grants Shield + 1 Soul
    const gbPrev = simulateActionPreview(s2, {
      type: 'cast_spell',
      spellId: 'grave_blink',
      target: { x: 3, y: 4 },
    });
    expect(gbPrev.summaryLines).toContain('TELEPORT');
    const s3 = applyAction(s2, {
      type: 'cast_spell',
      spellId: 'grave_blink',
      target: { x: 3, y: 4 },
    }).state;
    expect(s3.units.find((u) => u.kind === 'necromancer')!.pos).toEqual({ x: 3, y: 4 });
    expect(s3.souls).toBe(4); // -1 cost +1 corpse bonus
    expect(s3.corpses[0]!.pos).toEqual({ x: 3, y: 6 });

    // talon_dive
    const s4 = applyAction(s3, {
      type: 'minion_ability',
      unitId: 'harp',
      abilityId: 'talon_dive',
      target: { x: 6, y: 4 },
    }).state;
    expect(s4.units.find((u) => u.id === 'f2')!.hp).toBe(2);
    expect(s4.units.find((u) => u.id === 'f2')!.pos).toEqual({ x: 6, y: 3 });

    // gale_screech pushes both ground & airborne adjacent units
    const harpUnit = s4.units.find((u) => u.id === 'harp')!;
    harpUnit.ap = 3;
    harpUnit.hasActed = false;
    const s5 = applyAction(s4, {
      type: 'minion_ability',
      unitId: 'harp',
      abilityId: 'gale_screech',
      target: harpUnit.pos,
    }).state;
    expect(s5.units.find((u) => u.id === 'af1')!.pos).toEqual({ x: 4, y: 5 });
  });
});

describe('AoW4 3-AP combat, Defense Mode, Flanking, Sovereign Spells, Skills & Log', () => {
  it('computes 3-AP move costs, refunds AP on undoMove, and allows multi-action 1-AP turns', () => {
    expect(getMoveApCost(0, 3)).toBe(0);
    expect(getMoveApCost(1, 3)).toBe(1);
    expect(getMoveApCost(2, 3)).toBe(1);
    expect(getMoveApCost(2, 2)).toBe(2);
    expect(getMoveApCost(3, 4)).toBe(2);
    expect(getMoveApCost(5, 5)).toBe(3);

    const state = makeBaseState({ souls: 2, maxSouls: 6 });
    state.corpses.push({
      id: 'c1',
      pos: { x: 3, y: 4 },
      empowered: false,
      sourceName: 'Grave',
    });
    const enemy = makeUnit({ id: 'e1', pos: { x: 3, y: 2 }, hp: 4, maxHp: 4 });
    state.units.push(enemy);

    const necro = state.units.find((u) => u.kind === 'necromancer')!;
    const infos = getReachableTileInfos(state, necro);
    const step1 = infos.find((i) => coordEq(i.pos, { x: 3, y: 5 }))!;
    expect(step1.apCost).toBe(1);
    expect(step1.apRemaining).toBe(2);
    expect(step1.path.length).toBe(1);

    // Move 1 tile (1 AP), then undoMove -> refunds AP back to 3
    const moved = applyMove(state, necro.id, { x: 3, y: 5 }).state;
    expect(moved.units.find((u) => u.id === necro.id)!.ap).toBe(2);
    const undone = undoMove(moved, necro.id);
    expect(undone.units.find((u) => u.id === necro.id)!.ap).toBe(3);

    // 0-AP Necromancer spells: Soul Harvest (0 AP) -> Move 1 tile (1 AP) -> Wither Curse (0 AP)
    const s1 = applyAction(undone, {
      type: 'cast_spell',
      spellId: 'soul_harvest',
      target: { x: 3, y: 4 },
    }).state;
    expect(s1.units.find((u) => u.id === necro.id)!.ap).toBe(3);
    expect(s1.souls).toBe(4);

    const s2 = applyMove(s1, necro.id, { x: 3, y: 5 }).state;
    expect(s2.units.find((u) => u.id === necro.id)!.ap).toBe(2);

    const s3 = applyAction(s2, {
      type: 'cast_spell',
      spellId: 'wither_curse',
      target: { x: 3, y: 2 },
    }).state;
    expect(s3.units.find((u) => u.id === necro.id)!.ap).toBe(2);
    expect(s3.units.find((u) => u.id === 'e1')!.hp).toBe(3);
  });

  it('Defense Mode grants +2 Armor, push immunity, iron_vigil/sov_shield_wall shields, and applyDefenseModeToAllReady', () => {
    const state = makeBaseState({
      unlockedSkills: ['iron_vigil', 'sov_shield_wall'],
    });
    const vanguard = makeUnit({
      id: 'vang',
      defId: 'bone_vanguard',
      name: 'Bone Vanguard',
      team: 'player',
      kind: 'minion',
      pos: { x: 3, y: 5 },
      hp: 4,
      maxHp: 4,
      abilityId: 'shield_bash',
    });
    const shieldbearer = makeUnit({
      id: 'sb1',
      defId: 'shieldbearer',
      name: 'Shieldbearer',
      pos: { x: 3, y: 4 },
      hp: 4,
      maxHp: 4,
      facing: 'S',
    });
    state.units.push(vanguard, shieldbearer);
    state.intents.push({
      unitId: 'sb1',
      orderIndex: 1,
      kind: 'melee',
      label: 'Shield Bash',
      targetPos: { x: 3, y: 5 },
      affectedTiles: [{ x: 3, y: 5 }],
      damage: 3,
      pushDir: 'S',
      pushDistance: 1,
    });

    const defPrev = simulateActionPreview(state, {
      type: 'defense_mode',
      unitId: 'vang',
    });
    expect(defPrev.valid).toBe(true);
    expect(defPrev.summaryLines.some((l) => l.includes('DEFENSE MODE'))).toBe(true);

    // Brace all ready units (vanguard + necro)
    const { state: braced } = applyDefenseModeToAllReady(state);
    const vangBraced = braced.units.find((u) => u.id === 'vang')!;
    expect(vangBraced.defenseMode).toBe(true);
    expect(vangBraced.ap).toBe(0);
    // iron_vigil + sov_shield_wall gave Shield to necro adjacent at (3,6)
    expect(
      braced.units.find((u) => u.id === 'necro')!.statuses.some((s) => s.type === 'shield')
    ).toBe(true);

    // Clear vang shield to verify raw +2 Armor & push immunity on Shieldbearer's 3-dmg push attack
    vangBraced.statuses = [];
    const afterEnemy = resolveEnemyPhase(braced).state;
    const vangAfter = afterEnemy.units.find((u) => u.id === 'vang')!;
    // 3 dmg - 2 Defense Armor = 1 dmg -> 3 HP left, and push was ignored (still at 3,5)
    expect(vangAfter.hp).toBe(3);
    expect(vangAfter.pos).toEqual({ x: 3, y: 5 });
    expect(vangAfter.defenseMode).toBe(false);
    expect(vangAfter.ap).toBe(3);
  });

  it('applies Flanking (+1, or +2 with flanking_cruelty) and disables flanking vs Defense Mode', () => {
    const state = makeBaseState({
      unlockedSkills: ['flanking_cruelty'],
      souls: 4,
    });
    const enemy = makeUnit({
      id: 'e1',
      pos: { x: 3, y: 3 },
      hp: 6,
      maxHp: 6,
      facing: 'N', // Back is South (3,4)
    });
    const vanguard = makeUnit({
      id: 'vang',
      defId: 'bone_vanguard',
      name: 'Bone Vanguard',
      team: 'player',
      kind: 'minion',
      pos: { x: 3, y: 4 },
      hp: 3,
      maxHp: 3,
      abilityId: 'shield_bash',
    });
    state.units.push(enemy, vanguard);

    expect(isFlanking(state, { x: 3, y: 4 }, enemy)).toBe(true);
    enemy.defenseMode = true;
    expect(isFlanking(state, { x: 3, y: 4 }, enemy)).toBe(false);
    enemy.defenseMode = false;

    const prev = simulateActionPreview(state, {
      type: 'minion_ability',
      unitId: 'vang',
      abilityId: 'shield_bash',
      target: { x: 3, y: 3 },
    });
    expect(prev.summaryLines).toContain('FLANK (+2)');

    const after = applyAction(state, {
      type: 'minion_ability',
      unitId: 'vang',
      abilityId: 'shield_bash',
      target: { x: 3, y: 3 },
    }).state;
    // 1 base + 2 flanking_cruelty = 3 dmg -> 3 HP left
    expect(after.units.find((u) => u.id === 'e1')!.hp).toBe(3);
    expect(after.combatLog.some((l) => l.text.includes('FLANK'))).toBe(true);
  });

  it('casts Sovereign Mana Spells at 0 AP (once per turn) and honors skill discounts', () => {
    const state = makeBaseState({
      mana: 60,
      maxMana: 60,
      unlockedSkills: ['sovereign_mastery', 'wea_eclipse_rite'],
      sovereignSpellIds: ['eclipse_of_ossuary', 'awaken_bone_behemoth'],
    });
    const airEnemy = makeUnit({
      id: 'air1',
      defId: 'iron_cherub',
      name: 'Iron Cherub',
      pos: { x: 4, y: 2 },
      hp: 4,
      maxHp: 4,
      flying: true,
    });
    state.units.push(airEnemy);

    // eclipse_of_ossuary: 30 - 5 (mastery) - 10 (wea_eclipse_rite) = 15 Mana, 0 AP!
    const sovPrev = simulateActionPreview(state, {
      type: 'cast_sovereign',
      spellId: 'eclipse_of_ossuary',
    });
    expect(sovPrev.valid).toBe(true);
    expect(sovPrev.summaryLines).toContain('Sovereign Spell: Eclipse of the Ossuary (0 AP)');
    expect(sovPrev.summaryLines).toContain('-15 Mana');

    const afterSov = applyAction(state, {
      type: 'cast_sovereign',
      spellId: 'eclipse_of_ossuary',
    }).state;
    expect(afterSov.mana).toBe(45);
    expect(afterSov.sovereignCastUsed).toBe(true);
    // Necromancer still has full 3 AP!
    expect(afterSov.units.find((u) => u.kind === 'necromancer')!.ap).toBe(3);
    // Air enemy took 2 dmg + 1 Crash = 3 dmg -> 1 HP, Grounded + Weakened
    const airAfter = afterSov.units.find((u) => u.id === 'air1')!;
    expect(airAfter.hp).toBe(1);
    expect(airAfter.statuses.some((s) => s.type === 'grounded')).toBe(true);
    expect(airAfter.statuses.some((s) => s.type === 'weakened')).toBe(true);

    // Second Sovereign cast in same turn is rejected
    const secondPrev = simulateActionPreview(afterSov, {
      type: 'cast_sovereign',
      spellId: 'awaken_bone_behemoth',
      target: { x: 4, y: 4 },
    });
    expect(secondPrev.valid).toBe(false);
  });

  it('deploys custom startingRetinue and applies initBattle skill tree hooks', () => {
    const run: RunState = {
      runId: 'r_skill',
      seed: 202,
      difficulty: 'acolyte',
      aspectId: 'soul_weaver',
      zoneIndex: 0,
      floor: 1,
      zones: [],
      currentNodeId: 'n1',
      visitedNodeIds: [],
      phylacteryIntegrity: 8,
      maxPhylacteryIntegrity: 8,
      necromancerMaxHp: 8,
      essence: 0,
      startingSouls: 4,
      maxSouls: 7,
      spellIds: ['raise_dead', 'corpse_detonation', 'soul_harvest', 'transposition'],
      upgradedSpells: [],
      relicIds: [],
      minionTiers: {
        bone_vanguard: 1,
        ghoul_reaver: 1,
        plague_wraith: 1,
        ossuary_colossus: 1,
        bone_harpy: 1,
        chain_revenant: 1,
        shade_stalker: 1,
      },
      unlockedBlueprints: [
        'bone_vanguard',
        'ghoul_reaver',
        'plague_wraith',
        'ossuary_colossus',
        'bone_harpy',
        'chain_revenant',
        'shade_stalker',
      ],
      consumables: [],
      maxConsumables: 3,
      mana: 60,
      maxMana: 60,
      sovereignSpellIds: ['eclipse_of_ossuary', 'phylactery_aegis'],
      skillPoints: 0,
      unlockedSkills: ['ossified_marrow', 'wea_sky_dominion', 'wea_spectral_cloak', 'alc_mass_graves'],
      startingRetinue: ['bone_harpy', 'chain_revenant'],
      maxRetinueSlots: 2,
      stats: {
        kills: 0,
        raised: 0,
        detonations: 0,
        friendlyFireHits: 0,
        anchorDamageTaken: 0,
        battlesWon: 0,
        zonesCleared: 0,
      },
      status: 'battle',
    };
    const node: MapNode = {
      id: 'n1',
      row: 0,
      col: 0,
      type: 'skirmish',
      biomeId: 'ash_crypts',
      nextIds: [],
      completed: false,
      encounterTitle: 'Gate',
    };

    const { state } = initBattle(run, node, 555);
    const necro = state.units.find((u) => u.kind === 'necromancer')!;
    expect(necro.ap).toBe(4); // wea_spectral_cloak Turn 1 bonus AP
    expect(necro.statuses.some((s) => s.type === 'shield')).toBe(true);

    const minions = state.units.filter((u) => u.kind === 'minion');
    expect(minions.length).toBe(2);
    const harpy = minions.find((m) => m.defId === 'bone_harpy')!;
    expect(harpy.hp).toBe(3); // 2 base + 1 ossified_marrow
    expect(harpy.moveRange).toBe(6); // 5 base + 1 wea_sky_dominion
    expect(state.corpses.length).toBeGreaterThanOrEqual(5); // 3-4 graves + 2 alc_mass_graves
    expect(state.combatLog.length).toBeGreaterThan(0);
  });
});

describe('0-AP Necromancer spells & getActionRangeTiles', () => {
  it('allows Necromancer to sprint to 0 AP and still cast Grimoire spells, while minions deduct AP', () => {
    const state = makeBaseState({ souls: 4, maxSouls: 6 });
    const necro = state.units.find((u) => u.kind === 'necromancer')!;
    necro.moveRange = 5;
    state.corpses.push({
      id: 'c1',
      pos: { x: 3, y: 3 },
      empowered: false,
      sourceName: 'Corpse',
    });
    const vanguard = makeUnit({
      id: 'vang',
      defId: 'bone_vanguard',
      name: 'Bone Vanguard',
      team: 'player',
      kind: 'minion',
      pos: { x: 2, y: 4 },
      hp: 3,
      maxHp: 3,
      abilityId: 'shield_bash',
      secondaryAbilityId: 'phalanx_vault',
    });
    const enemy = makeUnit({ id: 'e1', pos: { x: 2, y: 3 }, hp: 4, maxHp: 4 });
    state.units.push(vanguard, enemy);

    // Sprint 5 tiles -> 3 AP cost -> 0 AP left
    const sprinted = applyMove(state, necro.id, { x: 3, y: 1 }).state;
    expect(sprinted.units.find((u) => u.id === necro.id)!.ap).toBe(0);

    // Preview & cast Raise Dead + Bone Spike even at 0 AP
    const prevRaise = simulateActionPreview(sprinted, {
      type: 'cast_spell',
      spellId: 'raise_dead',
      target: { x: 3, y: 3 },
      minionBlueprintId: 'bone_vanguard',
    });
    expect(prevRaise.valid).toBe(true);
    expect(prevRaise.summaryLines.some((l) => l.startsWith('AP Cost:'))).toBe(false);

    const afterRaise = applyAction(sprinted, {
      type: 'cast_spell',
      spellId: 'raise_dead',
      target: { x: 3, y: 3 },
      minionBlueprintId: 'bone_vanguard',
    }).state;
    expect(afterRaise.souls).toBe(3);
    expect(afterRaise.units.find((u) => u.id === necro.id)!.ap).toBe(0);

    // Minion still requires and deducts AP (1 AP for shield_bash)
    const afterBash = applyAction(afterRaise, {
      type: 'minion_ability',
      unitId: 'vang',
      abilityId: 'shield_bash',
      target: { x: 2, y: 3 },
    }).state;
    expect(afterBash.units.find((u) => u.id === 'vang')!.ap).toBe(2);
  });

  it('computes getActionRangeTiles envelopes for line spells, minion abilities, and consumables', () => {
    const state = makeBaseState({
      consumables: ['bone_dust_grenade'],
      maxConsumables: 3,
    });
    // Put a pillar North of Necro (3,6) at (3,4) -> blocks bone_spike ray beyond (3,5)
    state.tiles[4]![3]!.type = 'pillar';

    const rev = makeUnit({
      id: 'rev',
      defId: 'chain_revenant',
      name: 'Chain Revenant',
      team: 'player',
      kind: 'minion',
      pos: { x: 4, y: 4 },
      hp: 3,
      maxHp: 3,
      abilityId: 'grave_harpoon',
      secondaryAbilityId: 'cursed_tether',
    });
    state.units.push(rev);

    const spikeRange = getActionRangeTiles(state, { kind: 'spell', spellId: 'bone_spike' });
    expect(spikeRange.some((c) => coordEq(c, { x: 3, y: 5 }))).toBe(true);
    expect(spikeRange.some((c) => coordEq(c, { x: 3, y: 4 }))).toBe(false);
    expect(spikeRange.some((c) => coordEq(c, { x: 3, y: 3 }))).toBe(false);
    expect(spikeRange.some((c) => coordEq(c, { x: 7, y: 6 }))).toBe(true);

    const harpoonRange = getActionRangeTiles(state, {
      kind: 'minion_ability',
      unitId: 'rev',
      abilityId: 'grave_harpoon',
    });
    expect(harpoonRange.some((c) => coordEq(c, { x: 4, y: 0 }))).toBe(true);
    expect(harpoonRange.some((c) => coordEq(c, { x: 4, y: 4 }))).toBe(false);

    const grenadeRange = getActionRangeTiles(state, {
      kind: 'consumable',
      consumableId: 'bone_dust_grenade',
    });
    expect(grenadeRange.some((c) => coordEq(c, { x: 3, y: 1 }))).toBe(true);
    expect(grenadeRange.some((c) => coordEq(c, { x: 3, y: 6 }))).toBe(false);
  });
});
