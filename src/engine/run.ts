import {
  CONSUMABLES,
  EVENTS,
  MINIONS,
  RELICS,
  SOVEREIGN_SPELLS,
  SPELLS,
  getAspectDef,
  getConsumableDef,
  getEventDef,
  getMinionDef,
  getRelicDef,
  getSkillNodeDef,
  getSpellDef,
} from '../data/index.ts';
import { generateZoneMap } from './mapGen.ts';
import type {
  AspectId,
  BattleState,
  BattleStats,
  ConsumableId,
  Difficulty,
  MapNode,
  MinionBlueprintId,
  RewardBundle,
  RewardChoice,
  RunState,
  ShopInventory,
  ShopItem,
  ShrineTypeId,
  SovereignSpellId,
} from './types.ts';

export type ShrineChoice =
  | { kind: 'heal_phylactery' }
  | { kind: 'upgrade_spell'; spellId: string }
  | { kind: 'upgrade_minion'; minionBlueprintId: MinionBlueprintId }
  | { kind: 'brew_souls' }
  | { kind: 'channel_mana' }
  | { kind: 'craft_consumables' }
  | { kind: 'unlock_sovereign' }
  | { kind: 'full_mana' }
  | { kind: 'gain_relic_blood' }
  | { kind: 'purify_vessel' }
  | { kind: 'buy_skill_points' }
  | { kind: 'gain_skill_point' };

export type AltarChoice = 'blood_relic' | 'flay_upgrade' | 'dark_tithe' | 'leave';

function createLocalRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffleWithRng<T>(rng: () => number, items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

function cloneRun(run: RunState): RunState {
  return {
    ...run,
    zones: run.zones.map((z) => ({
      ...z,
      nodes: z.nodes.map((n) => ({ ...n, nextIds: [...n.nextIds] })),
    })),
    visitedNodeIds: [...run.visitedNodeIds],
    spellIds: [...run.spellIds],
    upgradedSpells: [...run.upgradedSpells],
    relicIds: [...run.relicIds],
    minionTiers: { ...run.minionTiers },
    unlockedBlueprints: [...run.unlockedBlueprints],
    consumables: [...run.consumables],
    sovereignSpellIds: [...run.sovereignSpellIds],
    unlockedSkills: [...run.unlockedSkills],
    startingRetinue: [...run.startingRetinue],
    stats: { ...run.stats },
    pendingReward: run.pendingReward
      ? {
          ...run.pendingReward,
          choices: run.pendingReward.choices.map((c) => ({ ...c })),
        }
      : undefined,
    pendingShop: run.pendingShop
      ? {
          ...run.pendingShop,
          items: run.pendingShop.items.map((item) => ({ ...item })),
        }
      : undefined,
    pendingTreasure: run.pendingTreasure ? { ...run.pendingTreasure } : undefined,
    pendingAltar: run.pendingAltar ? { ...run.pendingAltar } : undefined,
  };
}

function findNodeInCurrentZone(run: RunState, nodeId: string | null): MapNode | undefined {
  if (!nodeId) return undefined;
  return run.zones[run.zoneIndex]?.nodes.find((n) => n.id === nodeId);
}

function markCurrentNodeCompleted(run: RunState): void {
  const node = findNodeInCurrentZone(run, run.currentNodeId);
  if (node) {
    node.completed = true;
  }
}

function getUnownedSpellIds(run: RunState): string[] {
  return Object.keys(SPELLS).filter((id) => !run.spellIds.includes(id));
}

function getUpgradableSpellIds(run: RunState): string[] {
  return run.spellIds.filter((id) => !run.upgradedSpells.includes(id));
}

function getUpgradableMinionIds(run: RunState): MinionBlueprintId[] {
  return (Object.keys(MINIONS) as MinionBlueprintId[]).filter(
    (id) => run.minionTiers[id] === 1,
  );
}

function getAvailableRelicIds(run: RunState): string[] {
  return Object.values(RELICS)
    .filter((r) => r.rarity !== 'aspect' && !run.relicIds.includes(r.id))
    .map((r) => r.id);
}

function grantRelic(run: RunState, relicId: string): void {
  if (!relicId || run.relicIds.includes(relicId)) return;
  getRelicDef(relicId);
  run.relicIds.push(relicId);
  if (relicId === 'cracked_phylactery') {
    run.maxPhylacteryIntegrity += 2;
    run.phylacteryIntegrity = Math.min(
      run.maxPhylacteryIntegrity,
      run.phylacteryIntegrity + 2,
    );
  } else if (relicId === 'crown_of_ash') {
    run.maxSouls += 1;
  }
}

function grantSpell(run: RunState, spellId: string): void {
  getSpellDef(spellId);
  if (!run.spellIds.includes(spellId)) {
    run.spellIds.push(spellId);
  }
}

function upgradeSpell(run: RunState, spellId: string): void {
  getSpellDef(spellId);
  if (run.spellIds.includes(spellId) && !run.upgradedSpells.includes(spellId)) {
    run.upgradedSpells.push(spellId);
  }
}

function upgradeMinion(run: RunState, blueprintId: MinionBlueprintId): void {
  getMinionDef(blueprintId);
  run.minionTiers[blueprintId] = 2;
}

const STARTER_CONSUMABLE: Record<AspectId, ConsumableId> = {
  bone_sovereign: 'corpse_jar',
  corpse_alchemist: 'volatile_ichor',
  soul_weaver: 'ectoplasm_phial',
};

export function createNewRun(
  aspectId: AspectId,
  difficulty: Difficulty,
  seed?: number,
  bonusStartingSp = 0,
): RunState {
  const aspect = getAspectDef(aspectId);
  const resolvedSeed =
    seed !== undefined ? seed >>> 0 : (Math.floor(Math.random() * 0xffffffff) >>> 0) || 1;
  const maxPhylactery =
    difficulty === 'torment'
      ? Math.max(5, aspect.startingPhylactery - 1)
      : aspect.startingPhylactery;

  return {
    runId: `run_${resolvedSeed.toString(16)}`,
    seed: resolvedSeed,
    difficulty,
    aspectId,
    zoneIndex: 0,
    floor: 0,
    zones: [
      generateZoneMap(0, resolvedSeed + 101),
      generateZoneMap(1, resolvedSeed + 202),
      generateZoneMap(2, resolvedSeed + 303),
    ],
    currentNodeId: null,
    visitedNodeIds: [],
    phylacteryIntegrity: maxPhylactery,
    maxPhylacteryIntegrity: maxPhylactery,
    necromancerMaxHp: aspect.startingHp,
    essence: difficulty === 'torment' ? 30 : 40,
    startingSouls: aspect.startingSouls,
    maxSouls: aspect.maxSouls,
    spellIds: [...aspect.startingSpells],
    upgradedSpells: [],
    relicIds: [aspect.startingRelicId],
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
    consumables: [STARTER_CONSUMABLE[aspectId]],
    maxConsumables: 3,
    mana: 60,
    maxMana: 60,
    sovereignSpellIds: [
      ...(aspect.startingSovereignSpells ?? ['mass_resurrection', 'soul_tempest']),
    ],
    skillPoints: 1 + Math.max(0, bonusStartingSp),
    unlockedSkills: [],
    startingRetinue: [...aspect.startingMinions],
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
    status: 'map',
  };
}

export function getReachableNodes(run: RunState): MapNode[] {
  const zone = run.zones[run.zoneIndex];
  if (!zone) return [];
  if (run.currentNodeId === null) {
    return zone.nodes.filter((n) => n.row === 0);
  }
  const current = zone.nodes.find((n) => n.id === run.currentNodeId);
  if (!current) return [];
  return zone.nodes.filter((n) => current.nextIds.includes(n.id));
}

export function enterNode(run: RunState, nodeId: string): RunState {
  const reachable = getReachableNodes(run);
  const target = reachable.find((n) => n.id === nodeId);
  if (!target) {
    throw new Error(`Node ${nodeId} is not reachable from ${run.currentNodeId ?? 'start'}`);
  }

  const next = cloneRun(run);
  next.currentNodeId = nodeId;
  next.floor = next.zoneIndex * 11 + target.row + 1;
  if (!next.visitedNodeIds.includes(nodeId)) {
    next.visitedNodeIds.push(nodeId);
  }
  next.pendingReward = undefined;
  next.pendingShop = undefined;
  next.pendingEventId = undefined;
  next.pendingShrineType = undefined;
  next.pendingTreasure = undefined;
  next.pendingAltar = undefined;

  const nodeRng = createLocalRng(
    (next.seed ^ ((next.zoneIndex + 1) * 7919) ^ (next.visitedNodeIds.length * 104729) ^ target.row) >>>
      0,
  );

  switch (target.type) {
    case 'skirmish':
    case 'elite':
    case 'boss':
      next.status = 'battle';
      break;
    case 'shop': {
      const node = findNodeInCurrentZone(next, nodeId);
      if (node) node.completed = true;
      next.pendingShop = generateShopInventory(next);
      next.status = 'shop';
      break;
    }
    case 'shrine': {
      const shrineTypes: ShrineTypeId[] = [
        'bleeding_shrine',
        'ossuary_forge',
        'arcane_font',
        'penitent_reliquary',
      ];
      let hash = 2166136261 >>> 0;
      for (let i = 0; i < nodeId.length; i++) {
        hash ^= nodeId.charCodeAt(i);
        hash = Math.imul(hash, 16777619) >>> 0;
      }
      const idx = ((next.seed ^ hash) >>> 0) % shrineTypes.length;
      next.pendingShrineType = shrineTypes[idx];
      next.status = 'shrine';
      break;
    }
    case 'treasure': {
      const availableRelics = shuffleWithRng(nodeRng, getAvailableRelicIds(next));
      const relicId = availableRelics[0] ?? '';
      const essence = 25 + next.zoneIndex * 10 + Math.floor(nodeRng() * 16);
      next.pendingTreasure = {
        relicId,
        essence,
        claimed: false,
      };
      next.status = 'treasure';
      break;
    }
    case 'altar': {
      const rareOrUncommonRelics = shuffleWithRng(
        nodeRng,
        getAvailableRelicIds(next).filter((id) => {
          const r = getRelicDef(id);
          return r.rarity === 'rare' || r.rarity === 'uncommon';
        }),
      );
      const fallbackRelics = shuffleWithRng(nodeRng, getAvailableRelicIds(next));
      const offeredRelicId = rareOrUncommonRelics[0] ?? fallbackRelics[0];
      const unownedSpells = shuffleWithRng(nodeRng, getUnownedSpellIds(next));
      const offeredSpellId = unownedSpells[0];

      next.pendingAltar = {
        id: target.id,
        offeredRelicId,
        offeredSpellId,
        resolved: false,
      };
      next.status = 'altar';
      break;
    }
    case 'event': {
      const allEvents = Object.values(EVENTS);
      const biomeMatched = allEvents.filter(
        (ev) => !ev.biomeIds || ev.biomeIds.includes(target.biomeId),
      );
      const pool = biomeMatched.length > 0 ? biomeMatched : allEvents;
      const picked = pool[Math.floor(nodeRng() * pool.length)];
      next.pendingEventId = picked.id;
      next.status = 'event';
      break;
    }
  }

  return next;
}

export function claimTreasure(run: RunState): RunState {
  if (!run.pendingTreasure) {
    throw new Error('No pending treasure chest to claim');
  }
  const next = cloneRun(run);
  if (!next.pendingTreasure!.claimed) {
    if (next.pendingTreasure!.relicId) {
      grantRelic(next, next.pendingTreasure!.relicId);
    } else {
      next.essence += 40;
    }
    next.essence += next.pendingTreasure!.essence;
    next.pendingTreasure!.claimed = true;
  }
  markCurrentNodeCompleted(next);
  next.status = 'map';
  return next;
}

export function applyAltarChoice(
  run: RunState,
  choice: AltarChoice,
): { run: RunState; outcomeText: string } {
  const next = cloneRun(run);
  const rng = createLocalRng(
    (next.seed ^ ((next.zoneIndex + 1) * 6131) ^ (next.visitedNodeIds.length * 4099)) >>> 0,
  );
  let outcomeText = 'You step away from the cold stone slab without spilling a drop.';

  switch (choice) {
    case 'blood_relic': {
      next.phylacteryIntegrity = Math.max(1, next.phylacteryIntegrity - 2);
      const offered = next.pendingAltar?.offeredRelicId;
      const pool = shuffleWithRng(
        rng,
        getAvailableRelicIds(next).filter((id) => {
          const r = getRelicDef(id);
          return r.rarity === 'rare' || r.rarity === 'uncommon';
        }),
      );
      const chosenRelicId =
        offered && !next.relicIds.includes(offered)
          ? offered
          : pool[0] ?? getAvailableRelicIds(next)[0];
      if (chosenRelicId) {
        const relic = getRelicDef(chosenRelicId);
        grantRelic(next, chosenRelicId);
        outcomeText = `Blood pools in the altar basin (-2 Phylactery). From the crimson mirror rises ${relic.name}.`;
      } else {
        next.essence += 45;
        outcomeText =
          'Blood pools in the altar basin (-2 Phylactery). All relics already answer you; +45 Dark Essence remains.';
      }
      break;
    }
    case 'flay_upgrade': {
      next.necromancerMaxHp = Math.max(2, next.necromancerMaxHp - 1);
      const upgradableSpells = shuffleWithRng(rng, getUpgradableSpellIds(next));
      const upgradableMinions = shuffleWithRng(rng, getUpgradableMinionIds(next));
      const notes: string[] = [];

      if (upgradableSpells.length > 0) {
        const spellId = upgradableSpells[0];
        upgradeSpell(next, spellId);
        notes.push(`Empowered ${getSpellDef(spellId).name}`);
      } else if (next.pendingAltar?.offeredSpellId) {
        grantSpell(next, next.pendingAltar.offeredSpellId);
        notes.push(`Learned ${getSpellDef(next.pendingAltar.offeredSpellId).name}`);
      } else {
        next.essence += 25;
        notes.push('+25 Essence');
      }

      if (upgradableMinions.length > 0) {
        const minionId = upgradableMinions[0];
        upgradeMinion(next, minionId);
        notes.push(`Tier II ${getMinionDef(minionId).name}`);
      } else {
        next.essence += 25;
        notes.push('+25 Essence');
      }

      outcomeText = `You carve penitent sigils into your own marrow (-1 Max HP): ${notes.join(' & ')}.`;
      break;
    }
    case 'dark_tithe': {
      next.phylacteryIntegrity = Math.max(1, next.phylacteryIntegrity - 1);
      next.essence += 45;
      next.maxSouls += 1;
      outcomeText =
        'A fracture splits the Soul Anchor (-1 Phylactery), widening your reservoir (+1 Max Souls, +45 Dark Essence).';
      break;
    }
    case 'leave':
      break;
  }

  if (next.pendingAltar) {
    next.pendingAltar.resolved = true;
  }
  markCurrentNodeCompleted(next);
  next.status = 'map';
  return { run: next, outcomeText };
}

export function generateBattleRewards(
  run: RunState,
  node: MapNode,
  battleStats: BattleStats,
): RewardBundle {
  const rng = createLocalRng(
    (run.seed ^ ((run.zoneIndex + 1) * 4999) ^ (run.visitedNodeIds.length * 31337) ^ battleStats.kills) >>>
      0,
  );

  const unownedSpells = shuffleWithRng(rng, getUnownedSpellIds(run));
  const upgradableSpells = shuffleWithRng(rng, getUpgradableSpellIds(run));
  const availableRelics = shuffleWithRng(rng, getAvailableRelicIds(run));
  const upgradableMinions = shuffleWithRng(rng, getUpgradableMinionIds(run));

  const choices: RewardChoice[] = [];

  const pushSpellChoice = () => {
    if (unownedSpells.length > 0) {
      const spellId = unownedSpells.shift()!;
      const spell = getSpellDef(spellId);
      choices.push({
        id: `reward_${choices.length}`,
        kind: 'spell',
        title: `Learn ${spell.name}`,
        description: spell.description,
        spellId,
      });
      return true;
    }
    return false;
  };

  const pushRelicChoice = () => {
    if (availableRelics.length > 0) {
      const relicId = availableRelics.shift()!;
      const relic = getRelicDef(relicId);
      choices.push({
        id: `reward_${choices.length}`,
        kind: 'relic',
        title: relic.name,
        description: relic.description,
        relicId,
      });
      return true;
    }
    return false;
  };

  const pushUpgradeSpellChoice = () => {
    if (upgradableSpells.length > 0) {
      const spellId = upgradableSpells.shift()!;
      const spell = getSpellDef(spellId);
      choices.push({
        id: `reward_${choices.length}`,
        kind: 'upgrade_spell',
        title: `Empower ${spell.name}`,
        description: spell.upgradedDescription,
        spellId,
      });
      return true;
    }
    return false;
  };

  const pushUpgradeMinionChoice = () => {
    if (upgradableMinions.length > 0) {
      const minionId = upgradableMinions.shift()!;
      const minion = getMinionDef(minionId);
      choices.push({
        id: `reward_${choices.length}`,
        kind: 'upgrade_minion',
        title: `Tier II: ${minion.name}`,
        description: minion.tier2Bonus,
        minionBlueprintId: minionId,
      });
      return true;
    }
    return false;
  };

  if (node.type === 'boss' || node.type === 'elite') {
    pushRelicChoice();
    if (!pushSpellChoice()) pushUpgradeSpellChoice();
    if (!pushUpgradeMinionChoice()) pushUpgradeSpellChoice();
  } else {
    if (!pushSpellChoice()) pushUpgradeSpellChoice();
    if (!pushUpgradeMinionChoice()) pushRelicChoice();
    if (!pushUpgradeSpellChoice()) pushRelicChoice();
  }

  if (choices.length < 3) {
    choices.push({
      id: `reward_${choices.length}`,
      kind: 'heal_phylactery',
      title: 'Mend Phylactery',
      description: 'Restore +2 Phylactery Integrity.',
      amount: 2,
    });
  }
  while (choices.length < 3) {
    choices.push({
      id: `reward_${choices.length}`,
      kind: 'souls',
      title: 'Condense Soul Reservoir',
      description: 'Gain +1 Starting Soul per battle.',
      amount: 1,
    });
  }

  const baseEssence = node.type === 'boss' ? 75 : node.type === 'elite' ? 50 : 30;
  const perfectAnchorBonus = battleStats.anchorDamageTaken === 0 ? 10 : 0;
  const killBonus = Math.min(15, battleStats.kills * 2);

  const allConsumableIds = shuffleWithRng(rng, Object.keys(CONSUMABLES) as ConsumableId[]);
  const dropRoll = rng();
  const shouldDropConsumable =
    node.type === 'boss' || node.type === 'elite' || dropRoll < 0.65;
  const bonusConsumableId = shouldDropConsumable ? allConsumableIds[0] : undefined;

  return {
    choices: choices.slice(0, 3),
    bonusEssence: baseEssence + perfectAnchorBonus + killBonus,
    bonusPhylacteryHeal: node.type === 'boss' ? 2 : node.type === 'elite' ? 1 : 0,
    bonusConsumableId,
    consumableClaimed: bonusConsumableId ? false : undefined,
  };
}

export function applyBattleVictory(
  run: RunState,
  battleState: BattleState,
  rewards: RewardBundle,
): RunState {
  const next = cloneRun(run);
  markCurrentNodeCompleted(next);

  const heal = rewards.bonusPhylacteryHeal ?? 0;
  next.phylacteryIntegrity = Math.max(
    1,
    Math.min(next.maxPhylacteryIntegrity, battleState.phylacteryIntegrity + heal),
  );
  next.essence += rewards.bonusEssence;
  next.consumables = [...battleState.consumables];

  const manaRegen = next.unlockedSkills.includes('arcane_reservoir') ? 20 : 10;
  next.mana = Math.min(next.maxMana, Math.max(0, battleState.mana) + manaRegen);

  next.stats.kills += battleState.stats.kills;
  next.stats.raised += battleState.stats.raised;
  next.stats.detonations += battleState.stats.detonations;
  next.stats.friendlyFireHits += battleState.stats.friendlyFireHits;
  next.stats.anchorDamageTaken += battleState.stats.anchorDamageTaken;
  next.stats.battlesWon += 1;

  const currentNode = findNodeInCurrentZone(next, next.currentNodeId);
  const isEliteOrBoss = currentNode?.type === 'elite' || currentNode?.type === 'boss';
  next.skillPoints += isEliteOrBoss ? 2 : 1;

  if (
    isEliteOrBoss &&
    next.unlockedSkills.includes('alc_free_ichor') &&
    next.consumables.length < next.maxConsumables
  ) {
    next.consumables.push('volatile_ichor');
  }

  if (currentNode?.type === 'boss' && next.zoneIndex === 2) {
    next.stats.zonesCleared = 3;
    next.pendingReward = undefined;
    next.status = 'victory';
  } else {
    next.pendingReward = {
      ...rewards,
      choices: rewards.choices.map((c) => ({ ...c })),
    };
    next.status = 'reward';
  }

  return next;
}

export function claimReward(run: RunState, choiceId: string): RunState {
  if (!run.pendingReward) {
    throw new Error('No pending reward to claim');
  }
  const choice = run.pendingReward.choices.find((c) => c.id === choiceId);
  if (!choice) {
    throw new Error(`Invalid reward choice: ${choiceId}`);
  }

  const next = cloneRun(run);
  switch (choice.kind) {
    case 'spell':
      if (choice.spellId) grantSpell(next, choice.spellId);
      break;
    case 'relic':
      if (choice.relicId) grantRelic(next, choice.relicId);
      break;
    case 'upgrade_spell':
      if (choice.spellId) upgradeSpell(next, choice.spellId);
      break;
    case 'upgrade_minion':
      if (choice.minionBlueprintId) upgradeMinion(next, choice.minionBlueprintId);
      break;
    case 'souls': {
      const inc = choice.amount ?? 1;
      next.startingSouls += inc;
      if (next.startingSouls > next.maxSouls) {
        next.maxSouls = next.startingSouls;
      }
      break;
    }
    case 'heal_phylactery': {
      const heal = choice.amount ?? 2;
      next.phylacteryIntegrity = Math.min(
        next.maxPhylacteryIntegrity,
        next.phylacteryIntegrity + heal,
      );
      break;
    }
    case 'consumable': {
      if (choice.consumableId && next.consumables.length < next.maxConsumables) {
        getConsumableDef(choice.consumableId);
        next.consumables.push(choice.consumableId);
      }
      break;
    }
  }

  next.pendingReward = undefined;
  next.status = 'map';
  return next;
}

export function claimBonusConsumable(run: RunState): RunState {
  if (!run.pendingReward || !run.pendingReward.bonusConsumableId) {
    throw new Error('No bonus consumable available to claim');
  }
  if (run.pendingReward.consumableClaimed) {
    return cloneRun(run);
  }
  if (run.consumables.length >= run.maxConsumables) {
    throw new Error(`Consumable belt is full (${run.consumables.length}/${run.maxConsumables})`);
  }

  const next = cloneRun(run);
  const consumableId = next.pendingReward!.bonusConsumableId!;
  getConsumableDef(consumableId);
  next.consumables.push(consumableId);
  next.pendingReward!.consumableClaimed = true;
  return next;
}

export function discardConsumable(run: RunState, slotIndex: number): RunState {
  if (slotIndex < 0 || slotIndex >= run.consumables.length) {
    throw new Error(`Invalid consumable slot index: ${slotIndex}`);
  }
  const next = cloneRun(run);
  next.consumables.splice(slotIndex, 1);
  return next;
}

export function generateShopInventory(run: RunState): ShopInventory {
  const rerollSeed = run.pendingShop ? run.pendingShop.rerollCost * 131 : 17;
  const rng = createLocalRng(
    (run.seed ^ ((run.zoneIndex + 1) * 1999) ^ (run.visitedNodeIds.length * 8191) ^ rerollSeed) >>>
      0,
  );

  const items: ShopItem[] = [];
  const unownedSpells = shuffleWithRng(rng, getUnownedSpellIds(run));
  const availableRelics = shuffleWithRng(rng, getAvailableRelicIds(run));
  const upgradableMinions = shuffleWithRng(rng, getUpgradableMinionIds(run));
  const upgradableSpells = shuffleWithRng(rng, getUpgradableSpellIds(run));

  for (let i = 0; i < Math.min(2, unownedSpells.length); i++) {
    const spell = getSpellDef(unownedSpells[i]);
    items.push({
      id: `shop_spell_${spell.id}`,
      kind: 'spell',
      title: spell.name,
      description: spell.description,
      cost: 35 + spell.soulCost * 15,
      purchased: false,
      spellId: spell.id,
    });
  }

  for (let i = 0; i < Math.min(2, availableRelics.length); i++) {
    const relic = getRelicDef(availableRelics[i]);
    items.push({
      id: `shop_relic_${relic.id}`,
      kind: 'relic',
      title: relic.name,
      description: relic.description,
      cost: relic.shopCost ?? 55,
      purchased: false,
      relicId: relic.id,
    });
  }

  if (upgradableMinions.length > 0) {
    const minion = getMinionDef(upgradableMinions[0]);
    items.push({
      id: `shop_minion_${minion.id}`,
      kind: 'upgrade_minion',
      title: `Tier II: ${minion.name}`,
      description: minion.tier2Bonus,
      cost: 55,
      purchased: false,
      minionBlueprintId: minion.id,
    });
  } else if (upgradableSpells.length > 0) {
    const spell = getSpellDef(upgradableSpells[0]);
    items.push({
      id: `shop_uspell_${spell.id}`,
      kind: 'upgrade_spell',
      title: `Empower ${spell.name}`,
      description: spell.upgradedDescription,
      cost: 45,
      purchased: false,
      spellId: spell.id,
    });
  }

  items.push({
    id: 'shop_heal_phylactery',
    kind: 'heal_phylactery',
    title: 'Phylactery Seal',
    description: 'Restore +2 Phylactery Integrity.',
    cost: 30,
    purchased: false,
    amount: 2,
  });

  const consumablePool = shuffleWithRng(rng, Object.keys(CONSUMABLES) as ConsumableId[]);
  const consumableCount = rng() < 0.5 ? 2 : 3;
  for (let i = 0; i < Math.min(consumableCount, consumablePool.length); i++) {
    const def = getConsumableDef(consumablePool[i]);
    items.push({
      id: `shop_consumable_${def.id}`,
      kind: 'consumable',
      title: def.name,
      description: def.description,
      cost: def.shopCost,
      purchased: false,
      consumableId: def.id,
    });
  }

  return {
    items,
    rerollCost: run.pendingShop ? run.pendingShop.rerollCost + 10 : 25,
  };
}

export function buyShopItem(run: RunState, itemId: string): RunState {
  if (!run.pendingShop) {
    throw new Error('No active shop');
  }
  const targetItem = run.pendingShop.items.find((i) => i.id === itemId);
  if (!targetItem) {
    throw new Error(`Shop item not found: ${itemId}`);
  }
  if (targetItem.purchased) {
    throw new Error(`Shop item already purchased: ${itemId}`);
  }
  if (targetItem.kind === 'consumable' && run.consumables.length >= run.maxConsumables) {
    throw new Error(`Consumable belt is full (${run.consumables.length}/${run.maxConsumables})`);
  }
  if (run.essence < targetItem.cost) {
    throw new Error(`Insufficient essence (${run.essence} < ${targetItem.cost})`);
  }

  const next = cloneRun(run);
  next.essence -= targetItem.cost;

  const item = next.pendingShop!.items.find((i) => i.id === itemId)!;
  item.purchased = true;

  switch (item.kind) {
    case 'spell':
      if (item.spellId) grantSpell(next, item.spellId);
      break;
    case 'relic':
      if (item.relicId) grantRelic(next, item.relicId);
      break;
    case 'upgrade_spell':
      if (item.spellId) upgradeSpell(next, item.spellId);
      break;
    case 'upgrade_minion':
      if (item.minionBlueprintId) upgradeMinion(next, item.minionBlueprintId);
      break;
    case 'heal_phylactery': {
      const heal = item.amount ?? 2;
      next.phylacteryIntegrity = Math.min(
        next.maxPhylacteryIntegrity,
        next.phylacteryIntegrity + heal,
      );
      break;
    }
    case 'consumable': {
      if (item.consumableId) {
        getConsumableDef(item.consumableId);
        next.consumables.push(item.consumableId);
      }
      break;
    }
  }

  return next;
}

export function rerollShop(run: RunState): RunState {
  if (!run.pendingShop) {
    throw new Error('No active shop to reroll');
  }
  if (run.essence < run.pendingShop.rerollCost) {
    throw new Error(`Insufficient essence to reroll (${run.essence} < ${run.pendingShop.rerollCost})`);
  }

  const next = cloneRun(run);
  next.essence -= next.pendingShop!.rerollCost;
  next.pendingShop = generateShopInventory(next);
  next.status = 'shop';
  return next;
}

export function applyShrineChoice(run: RunState, choice: ShrineChoice): RunState {
  if (choice.kind === 'buy_skill_points' && run.essence < 35) {
    throw new Error(`Insufficient essence (${run.essence} < 35)`);
  }

  const next = cloneRun(run);
  const rng = createLocalRng(
    (next.seed ^ ((next.zoneIndex + 1) * 8291) ^ (next.visitedNodeIds.length * 4993) ^ next.floor) >>>
      0,
  );

  switch (choice.kind) {
    case 'heal_phylactery':
      next.phylacteryIntegrity = Math.min(
        next.maxPhylacteryIntegrity,
        next.phylacteryIntegrity + 2,
      );
      break;
    case 'upgrade_spell':
      upgradeSpell(next, choice.spellId);
      break;
    case 'upgrade_minion':
      upgradeMinion(next, choice.minionBlueprintId);
      break;
    case 'brew_souls':
      next.startingSouls += 1;
      if (next.startingSouls > next.maxSouls) {
        next.maxSouls = next.startingSouls;
      }
      next.essence += 15;
      break;
    case 'channel_mana':
      next.mana = Math.min(next.maxMana, next.mana + 25);
      next.skillPoints += 1;
      break;
    case 'craft_consumables': {
      const pool = shuffleWithRng(rng, Object.keys(CONSUMABLES) as ConsumableId[]);
      let crafted = 0;
      for (const consId of pool) {
        if (crafted >= 2 || next.consumables.length >= next.maxConsumables) break;
        next.consumables.push(consId);
        crafted++;
      }
      break;
    }
    case 'unlock_sovereign': {
      const unowned = shuffleWithRng(
        rng,
        (Object.keys(SOVEREIGN_SPELLS) as SovereignSpellId[]).filter(
          (id) => !next.sovereignSpellIds.includes(id),
        ),
      );
      if (unowned.length > 0) {
        next.sovereignSpellIds.push(unowned[0]);
      } else {
        next.maxMana += 15;
        next.mana = Math.min(next.maxMana, next.mana + 15);
      }
      break;
    }
    case 'full_mana':
      next.maxMana += 10;
      next.mana = next.maxMana;
      break;
    case 'gain_relic_blood': {
      next.phylacteryIntegrity = Math.max(1, next.phylacteryIntegrity - 2);
      const relics = shuffleWithRng(rng, getAvailableRelicIds(next));
      if (relics.length > 0) {
        grantRelic(next, relics[0]);
      } else {
        next.essence += 45;
      }
      break;
    }
    case 'purify_vessel':
      next.necromancerMaxHp += 2;
      next.startingSouls += 1;
      if (next.startingSouls > next.maxSouls) {
        next.maxSouls = next.startingSouls;
      }
      break;
    case 'buy_skill_points':
      next.essence -= 35;
      next.skillPoints += 1;
      break;
    case 'gain_skill_point':
      next.skillPoints += 1;
      break;
  }

  markCurrentNodeCompleted(next);
  next.pendingShrineType = undefined;
  next.status = 'map';
  return next;
}

export function unlockSkill(run: RunState, skillId: string): RunState {
  const node = getSkillNodeDef(skillId);
  if (run.unlockedSkills.includes(skillId)) {
    throw new Error(`Skill already unlocked: ${skillId}`);
  }
  if (node.treeId !== 'shared' && node.treeId !== run.aspectId) {
    throw new Error(`Skill ${skillId} belongs to ${node.treeId}, not ${run.aspectId}`);
  }
  if (node.requires) {
    for (const req of node.requires) {
      if (!run.unlockedSkills.includes(req)) {
        throw new Error(`Missing prerequisite skill ${req} for ${skillId}`);
      }
    }
  }
  if (run.skillPoints < node.cost) {
    throw new Error(`Insufficient Skill Points (${run.skillPoints} < ${node.cost})`);
  }

  const next = cloneRun(run);
  next.skillPoints -= node.cost;
  next.unlockedSkills.push(skillId);

  const defaultMinion = getAspectDef(next.aspectId).startingMinions[0] ?? 'bone_vanguard';

  switch (skillId) {
    case 'retinue_slot_2':
      next.maxRetinueSlots = Math.max(next.maxRetinueSlots, 2);
      while (next.startingRetinue.length < next.maxRetinueSlots) {
        next.startingRetinue.push(defaultMinion);
      }
      break;
    case 'retinue_slot_3':
      next.maxRetinueSlots = Math.max(next.maxRetinueSlots, 3);
      while (next.startingRetinue.length < next.maxRetinueSlots) {
        next.startingRetinue.push(defaultMinion);
      }
      break;
    case 'arcane_reservoir':
      next.maxMana += 20;
      next.mana = Math.min(next.maxMana, next.mana + 20);
      break;
    case 'soul_conduit':
      next.maxSouls += 1;
      next.startingSouls += 1;
      break;
    case 'sovereign_mastery': {
      const unowned = (Object.keys(SOVEREIGN_SPELLS) as SovereignSpellId[]).find(
        (id) => !next.sovereignSpellIds.includes(id),
      );
      if (unowned) {
        next.sovereignSpellIds.push(unowned);
      }
      break;
    }
    case 'blood_vitality':
      next.necromancerMaxHp += 2;
      next.maxPhylacteryIntegrity += 1;
      next.phylacteryIntegrity = Math.min(
        next.maxPhylacteryIntegrity,
        next.phylacteryIntegrity + 1,
      );
      break;
    case 'flanking_cruelty':
      next.maxConsumables += 1;
      break;
    default:
      break;
  }

  return next;
}

export function setRetinueSlot(
  run: RunState,
  slotIndex: number,
  bpId: MinionBlueprintId,
): RunState {
  if (slotIndex < 0 || slotIndex >= run.maxRetinueSlots) {
    throw new Error(
      `Retinue slot ${slotIndex} out of bounds (maxRetinueSlots=${run.maxRetinueSlots})`,
    );
  }
  getMinionDef(bpId);

  const next = cloneRun(run);
  const fallback = getAspectDef(next.aspectId).startingMinions[0] ?? 'bone_vanguard';
  while (next.startingRetinue.length <= slotIndex) {
    next.startingRetinue.push(fallback);
  }
  next.startingRetinue[slotIndex] = bpId;
  return next;
}

export function applyEventChoice(
  run: RunState,
  eventId: string,
  choiceIndex: number,
): { run: RunState; outcomeText: string; triggerAmbush?: boolean } {
  const eventDef = getEventDef(eventId);
  const choice = eventDef.choices[choiceIndex];
  if (!choice) {
    throw new Error(`Invalid choice index ${choiceIndex} for event ${eventId}`);
  }
  if (choice.requiresHp !== undefined && run.necromancerMaxHp < choice.requiresHp) {
    throw new Error(`Insufficient Necromancer Max HP for choice ${choice.id}`);
  }
  if (choice.requiresSouls !== undefined && run.startingSouls < choice.requiresSouls) {
    throw new Error(`Insufficient Starting Souls for choice ${choice.id}`);
  }

  const next = cloneRun(run);
  const rng = createLocalRng(
    (next.seed ^ ((next.zoneIndex + 1) * 3571) ^ (next.visitedNodeIds.length * 1013) ^ choiceIndex) >>>
      0,
  );

  if (choice.hpDelta) {
    next.necromancerMaxHp = Math.max(2, next.necromancerMaxHp + choice.hpDelta);
  }
  if (choice.phylacteryDelta) {
    next.phylacteryIntegrity = Math.max(
      1,
      Math.min(next.maxPhylacteryIntegrity, next.phylacteryIntegrity + choice.phylacteryDelta),
    );
  }
  if (choice.soulsDelta) {
    next.startingSouls += choice.soulsDelta;
    if (next.startingSouls > next.maxSouls) {
      next.maxSouls = next.startingSouls;
    }
  }
  if (choice.essenceDelta) {
    next.essence = Math.max(0, next.essence + choice.essenceDelta);
  }
  if (choice.manaDelta) {
    next.mana = Math.max(0, Math.min(next.maxMana, next.mana + choice.manaDelta));
  }
  if (choice.skillPointsDelta) {
    next.skillPoints = Math.max(0, next.skillPoints + choice.skillPointsDelta);
  }

  const pickAndApplyRelic = () => {
    const relics = getAvailableRelicIds(next);
    if (relics.length > 0) {
      grantRelic(next, relics[Math.floor(rng() * relics.length)]);
    } else {
      next.essence += 30;
    }
  };

  const pickAndApplySpell = () => {
    const spells = getUnownedSpellIds(next);
    if (spells.length > 0) {
      grantSpell(next, spells[Math.floor(rng() * spells.length)]);
    } else {
      next.essence += 30;
    }
  };

  const pickAndUpgradeSpell = () => {
    const upgradable = getUpgradableSpellIds(next);
    if (upgradable.length > 0) {
      upgradeSpell(next, upgradable[Math.floor(rng() * upgradable.length)]);
    } else {
      next.essence += 25;
    }
  };

  const pickAndUpgradeMinion = () => {
    const upgradable = getUpgradableMinionIds(next);
    if (upgradable.length > 0) {
      upgradeMinion(next, upgradable[Math.floor(rng() * upgradable.length)]);
    } else {
      next.essence += 25;
    }
  };

  switch (choice.effectKind) {
    case 'gain_relic':
      pickAndApplyRelic();
      break;
    case 'gain_spell':
      pickAndApplySpell();
      break;
    case 'upgrade_spell':
      pickAndUpgradeSpell();
      break;
    case 'upgrade_minion':
      pickAndUpgradeMinion();
      break;
    case 'gain_consumable': {
      const pool = shuffleWithRng(rng, Object.keys(CONSUMABLES) as ConsumableId[]);
      const consId = choice.consumableId ?? pool[0];
      if (consId && next.consumables.length < next.maxConsumables) {
        getConsumableDef(consId);
        next.consumables.push(consId);
      } else {
        next.essence += 25;
      }
      break;
    }
    case 'gain_mana':
      if (!choice.manaDelta) {
        next.mana = Math.min(next.maxMana, next.mana + 25);
      }
      break;
    case 'gain_skill_point':
      if (!choice.skillPointsDelta) {
        next.skillPoints += 1;
      }
      break;
    case 'gain_sovereign_spell': {
      const unownedSov = shuffleWithRng(
        rng,
        (Object.keys(SOVEREIGN_SPELLS) as SovereignSpellId[]).filter(
          (id) => !next.sovereignSpellIds.includes(id),
        ),
      );
      if (unownedSov.length > 0) {
        next.sovereignSpellIds.push(unownedSov[0]);
      } else {
        next.maxMana += 20;
        next.mana = Math.min(next.maxMana, next.mana + 20);
      }
      break;
    }
    case 'mixed':
      if (choice.id === 'sign_blood') {
        pickAndApplyRelic();
        pickAndUpgradeSpell();
      }
      if (choice.consumableId && next.consumables.length < next.maxConsumables) {
        getConsumableDef(choice.consumableId);
        next.consumables.push(choice.consumableId);
      }
      break;
    case 'gain_souls':
    case 'heal_phylactery':
    case 'lose_phylactery':
    case 'gain_essence':
    case 'heal_necromancer':
    case 'damage_necromancer':
      break;
  }

  const triggerAmbush = Boolean(choice.triggersAmbush) || choice.id === 'claim_purse';
  markCurrentNodeCompleted(next);
  next.pendingEventId = undefined;
  next.status = triggerAmbush ? 'battle' : 'map';

  return {
    run: next,
    outcomeText: choice.outcomeText,
    triggerAmbush: triggerAmbush || undefined,
  };
}

export function advanceToNextZone(run: RunState): RunState {
  const next = cloneRun(run);
  if (next.zoneIndex < 2) {
    next.zoneIndex = (next.zoneIndex + 1) as 0 | 1 | 2;
    next.currentNodeId = null;
    next.stats.zonesCleared = Math.max(next.stats.zonesCleared, next.zoneIndex);
    next.pendingReward = undefined;
    next.pendingShop = undefined;
    next.pendingEventId = undefined;
    next.pendingShrineType = undefined;
    next.pendingTreasure = undefined;
    next.pendingAltar = undefined;
    next.status = 'map';
  } else {
    next.stats.zonesCleared = 3;
    next.status = 'victory';
  }
  return next;
}
