import { describe, expect, it } from 'vitest';
import {
  ASPECTS,
  BIOMES,
  CONSUMABLES,
  ENEMIES,
  EVENTS,
  MINIONS,
  RELICS,
  SHRINES,
  SKILL_NODES,
  SOVEREIGN_SPELLS,
  SPELLS,
  getAspectDef,
  getBiomeDef,
  getConsumableDef,
  getEnemyDef,
  getEventDef,
  getMinionDef,
  getRelicDef,
  getShrineDef,
  getSkillNodeDef,
  getSkillTreeNodes,
  getSovereignSpellDef,
  getSpellDef,
} from '../src/data/index.ts';
import { generateZoneMap } from '../src/engine/mapGen.ts';
import {
  advanceToNextZone,
  applyAltarChoice,
  applyBattleVictory,
  applyEventChoice,
  applyShrineChoice,
  buyShopItem,
  claimBonusConsumable,
  claimReward,
  claimTreasure,
  createNewRun,
  discardConsumable,
  enterNode,
  generateBattleRewards,
  getReachableNodes,
  rerollShop,
  setRetinueSlot,
  unlockSkill,
} from '../src/engine/run.ts';
import {
  clearSavedRun,
  loadMetaProfile,
  loadRun,
  recordRunOutcome,
  saveMetaProfile,
  saveRun,
} from '../src/engine/storage.ts';
import type { BattleState, MapNode } from '../src/engine/types.ts';

describe('content catalogs', () => {
  it('contains all required biomes, aspects, minions, spells, relics, enemies, bosses, and events', () => {
    expect(Object.keys(BIOMES).sort()).toEqual([
      'ash_crypts',
      'radiant_cathedral',
      'sunken_reliquary',
    ]);
    expect(Object.keys(ASPECTS).sort()).toEqual([
      'bone_sovereign',
      'corpse_alchemist',
      'soul_weaver',
    ]);
    expect(Object.keys(MINIONS).sort()).toEqual([
      'bone_harpy',
      'bone_vanguard',
      'chain_revenant',
      'ghoul_reaver',
      'ossuary_colossus',
      'plague_wraith',
      'shade_stalker',
    ]);
    for (const bp of Object.values(MINIONS)) {
      expect(bp.abilities).toHaveLength(2);
      expect(bp.abilityId).toBe(bp.abilities[0].id);
      expect(bp.abilityName).toBe(bp.abilities[0].name);
      expect(bp.abilityRange).toBe(bp.abilities[0].range);
      expect(bp.abilities[0].apCost).toBeGreaterThanOrEqual(1);
      expect(bp.abilities[1].apCost).toBeGreaterThanOrEqual(1);
    }
    expect(Object.keys(SPELLS)).toHaveLength(14);
    for (const sp of Object.values(SPELLS)) {
      expect(sp.apCost).toBe(0);
    }
    expect(Object.keys(SOVEREIGN_SPELLS)).toHaveLength(6);
    expect(getSovereignSpellDef('mass_resurrection').manaCost).toBe(25);
    expect(Object.keys(SKILL_NODES)).toHaveLength(27);
    expect(getSkillTreeNodes('shared')).toHaveLength(9);
    expect(getSkillTreeNodes('bone_sovereign')).toHaveLength(6);
    expect(getSkillTreeNodes('corpse_alchemist')).toHaveLength(6);
    expect(getSkillTreeNodes('soul_weaver')).toHaveLength(6);
    expect(getSkillNodeDef('retinue_slot_2').tier).toBe(1);
    expect(getSpellDef('grave_blink').targetKind).toBe('any_tile');
    expect(getSpellDef('chain_of_gravity').targetDomain).toBe('both');
    expect(Object.keys(RELICS)).toHaveLength(14);
    expect(Object.keys(CONSUMABLES)).toHaveLength(8);
    expect(getConsumableDef('ectoplasm_phial').targetKind).toBe('self');
    expect(getConsumableDef('bone_dust_grenade').range).toBe(5);
    const allEnemies = Object.values(ENEMIES);
    const nonBossEnemies = allEnemies.filter((e) => !e.isBoss);
    expect(nonBossEnemies).toHaveLength(14);
    expect(nonBossEnemies.filter((e) => e.flying)).toHaveLength(4);
    expect(allEnemies.filter((e) => e.isBoss)).toHaveLength(3);
    const allEvents = Object.values(EVENTS);
    expect(allEvents).toHaveLength(18);
    for (const ev of allEvents) {
      expect(ev.choices.length).toBeGreaterThanOrEqual(2);
      expect(ev.choices.length).toBeLessThanOrEqual(3);
    }
    expect(Object.keys(SHRINES).sort()).toEqual([
      'arcane_font',
      'bleeding_shrine',
      'ossuary_forge',
      'penitent_reliquary',
    ]);
    expect(getShrineDef('ossuary_forge').title).toBe('Ossuary Forge of Marrow');

    expect(getBiomeDef('ash_crypts').hazardTile).toBe('cracked');
    expect(getAspectDef('bone_sovereign').startingRelicId).toBe('lich_signet');
    expect(getAspectDef('bone_sovereign').portraitPath).toBe(
      '/assets/portraits/aspect_bone_sovereign.jpg',
    );
    expect(getMinionDef('ossuary_colossus').armored).toBe(true);
    expect(getSpellDef('transposition').requiresSecondaryTarget).toBe(true);
    expect(getRelicDef('vampiric_chalice').rarity).toBe('rare');
    expect(getEnemyDef('boss_grand_inquisitor').isBoss).toBe(true);
    expect(getEventDef('bone_charter').title).toContain('Bonewright');
  });
});

describe('generateZoneMap (11-floor Spire DAG)', () => {
  it('produces valid non-crossing 11-floor x 5-6 lane DAGs with full connectivity and node variety across 50 seeds x 3 zones', () => {
    const zones: Array<0 | 1 | 2> = [0, 1, 2];

    for (let seed = 1; seed <= 50; seed++) {
      for (const zoneIndex of zones) {
        const map = generateZoneMap(zoneIndex, seed * 97 + zoneIndex);
        expect(map.zoneIndex).toBe(zoneIndex);

        const byId = new Map<string, MapNode>(map.nodes.map((n) => [n.id, n]));
        const rows = Array.from({ length: 11 }, (_, r) =>
          map.nodes.filter((n) => n.row === r).sort((a, b) => a.col - b.col),
        );

        // Row 0: 3-4 starting skirmishes
        expect(rows[0].length).toBeGreaterThanOrEqual(3);
        expect(rows[0].length).toBeLessThanOrEqual(4);
        for (const n of rows[0]) {
          expect(n.type).toBe('skirmish');
        }

        // Rows 1..4 and 6..8: 4-5 nodes/row, no elite on row 1
        for (const r of [1, 2, 3, 4, 6, 7, 8]) {
          expect(rows[r].length).toBeGreaterThanOrEqual(4);
          expect(rows[r].length).toBeLessThanOrEqual(5);
        }
        for (const n of rows[1]) {
          expect(n.type).not.toBe('elite');
        }

        // Row 5: 3-4 guaranteed Reliquary Chest (treasure) nodes
        expect(rows[5].length).toBeGreaterThanOrEqual(3);
        expect(rows[5].length).toBeLessThanOrEqual(4);
        for (const n of rows[5]) {
          expect(n.type).toBe('treasure');
        }

        // Row 9: 3-4 guaranteed Bleeding Shrine (shrine) nodes
        expect(rows[9].length).toBeGreaterThanOrEqual(3);
        expect(rows[9].length).toBeLessThanOrEqual(4);
        for (const n of rows[9]) {
          expect(n.type).toBe('shrine');
        }

        // Row 10: Single boss node
        expect(rows[10]).toHaveLength(1);
        expect(rows[10][0].type).toBe('boss');

        // Lanes within 0..5 and strictly unique per row
        for (let r = 0; r <= 10; r++) {
          const cols = rows[r].map((n) => n.col);
          expect(new Set(cols).size).toBe(cols.length);
          for (const c of cols) {
            expect(c).toBeGreaterThanOrEqual(0);
            expect(c).toBeLessThanOrEqual(5);
          }
        }

        // Guarantee event, shop, shrine, elite, treasure, altar all present
        const types = new Set(map.nodes.map((n) => n.type));
        expect(types.has('event')).toBe(true);
        expect(types.has('shop')).toBe(true);
        expect(types.has('shrine')).toBe(true);
        expect(types.has('elite')).toBe(true);
        expect(types.has('treasure')).toBe(true);
        expect(types.has('altar')).toBe(true);

        // Connectivity & non-crossing invariants
        const incomingCount = new Map<string, number>();
        for (const n of map.nodes) incomingCount.set(n.id, 0);

        for (let r = 0; r < 10; r++) {
          const edges: Array<{ uCol: number; vCol: number }> = [];
          for (const u of rows[r]) {
            expect(u.nextIds.length).toBeGreaterThanOrEqual(1);
            for (const targetId of u.nextIds) {
              const v = byId.get(targetId);
              expect(v).toBeDefined();
              expect(v!.row).toBe(r + 1);
              incomingCount.set(targetId, (incomingCount.get(targetId) ?? 0) + 1);
              edges.push({ uCol: u.col, vCol: v!.col });
            }
          }

          for (let a = 0; a < edges.length; a++) {
            for (let b = a + 1; b < edges.length; b++) {
              const e1 = edges[a];
              const e2 = edges[b];
              const crosses =
                (e1.uCol < e2.uCol && e1.vCol > e2.vCol) ||
                (e1.uCol > e2.uCol && e1.vCol < e2.vCol);
              expect(crosses).toBe(false);
            }
          }
        }

        for (let r = 1; r <= 10; r++) {
          for (const node of rows[r]) {
            expect(incomingCount.get(node.id)).toBeGreaterThanOrEqual(1);
          }
        }

        // Boss reachable from every row 0 node
        const bossId = rows[10][0].id;
        for (const start of rows[0]) {
          const visited = new Set<string>([start.id]);
          const queue = [start.id];
          while (queue.length > 0) {
            const cur = byId.get(queue.shift()!)!;
            for (const nxt of cur.nextIds) {
              if (!visited.has(nxt)) {
                visited.add(nxt);
                queue.push(nxt);
              }
            }
          }
          expect(visited.has(bossId)).toBe(true);
        }
      }
    }
  });
});

describe('run state transitions', () => {
  it('creates runs, advances through nodes, handles battle rewards, and advances zones', () => {
    let run = createNewRun('bone_sovereign', 'acolyte', 12345);
    expect(run.status).toBe('map');
    expect(run.zoneIndex).toBe(0);
    expect(run.floor).toBe(0);
    expect(Object.keys(run.minionTiers)).toHaveLength(7);
    expect(Object.values(run.minionTiers).every((t) => t === 1)).toBe(true);
    expect(run.unlockedBlueprints).toHaveLength(7);
    expect(run.relicIds).toEqual(['lich_signet']);
    expect(run.spellIds).toEqual([
      'raise_dead',
      'corpse_detonation',
      'soul_harvest',
      'bone_spike',
    ]);

    const row0 = getReachableNodes(run);
    expect(row0.length).toBeGreaterThanOrEqual(3);
    const firstNode = row0[0];

    run = enterNode(run, firstNode.id);
    expect(run.status).toBe('battle');
    expect(run.floor).toBe(1);
    expect(run.currentNodeId).toBe(firstNode.id);

    const mockBattleState: BattleState = {
      turn: 3,
      objective: 'purge',
      objectiveLabel: 'Purge All Crusaders',
      biomeId: 'ash_crypts',
      width: 9,
      height: 9,
      tiles: [],
      units: [],
      corpses: [],
      anchors: [],
      rifts: [],
      goreDecals: [],
      intents: [],
      souls: 2,
      maxSouls: 6,
      phylacteryIntegrity: 7,
      maxPhylacteryIntegrity: 8,
      resetsRemaining: 1,
      status: 'victory',
      aspectId: run.aspectId,
      relicIds: run.relicIds,
      spellIds: run.spellIds,
      upgradedSpells: run.upgradedSpells,
      minionTiers: run.minionTiers,
      consumables: [...run.consumables],
      maxConsumables: run.maxConsumables,
      mana: 30,
      maxMana: 60,
      sovereignSpellIds: [...run.sovereignSpellIds],
      sovereignCastUsed: false,
      unlockedSkills: [...run.unlockedSkills],
      combatLog: [],
      stats: {
        kills: 4,
        raised: 2,
        detonations: 1,
        friendlyFireHits: 1,
        anchorDamageTaken: 1,
      },
      rngSeed: 1,
    };

    const rewards = generateBattleRewards(run, firstNode, mockBattleState.stats);
    expect(rewards.choices).toHaveLength(3);
    expect(rewards.bonusEssence).toBeGreaterThan(0);

    const prevEssence = run.essence;
    run = applyBattleVictory(run, mockBattleState, rewards);
    expect(run.status).toBe('reward');
    expect(run.essence).toBe(prevEssence + rewards.bonusEssence);
    expect(run.phylacteryIntegrity).toBe(7);
    expect(run.mana).toBe(40); // 30 remaining + 10 post-battle regen
    expect(run.skillPoints).toBe(2); // 1 initial + 1 skirmish SP

    run = claimReward(run, rewards.choices[0].id);
    expect(run.status).toBe('map');
    expect(run.pendingReward).toBeUndefined();

    // Advance zones 0 -> 1 -> 2 -> victory
    run = advanceToNextZone(run);
    expect(run.zoneIndex).toBe(1);
    expect(run.currentNodeId).toBeNull();
    expect(run.status).toBe('map');

    run = advanceToNextZone(run);
    expect(run.zoneIndex).toBe(2);
    expect(run.currentNodeId).toBeNull();
    expect(run.status).toBe('map');

    run = advanceToNextZone(run);
    expect(run.status).toBe('victory');
    expect(run.stats.zonesCleared).toBe(3);
  });

  it('handles treasure, altar, shop, shrine, and event choices including ambush', () => {
    let run = createNewRun('corpse_alchemist', 'torment', 4242);
    const zone = run.zones[0];
    const startNode = zone.nodes.find((n) => n.row === 0)!;
    const treasureNode = zone.nodes.find((n) => n.type === 'treasure')!;
    const altarNode = zone.nodes.find((n) => n.type === 'altar')!;
    const shopNode = zone.nodes.find((n) => n.type === 'shop')!;
    const shrineNode = zone.nodes.find((n) => n.type === 'shrine')!;
    const eventNode = zone.nodes.find((n) => n.type === 'event')!;

    startNode.nextIds = [treasureNode.id];
    treasureNode.nextIds = [altarNode.id];
    altarNode.nextIds = [shopNode.id];
    shopNode.nextIds = [shrineNode.id];
    shrineNode.nextIds = [eventNode.id];

    run = enterNode(run, startNode.id);
    run.essence = 200;

    // Treasure
    run = enterNode(run, treasureNode.id);
    expect(run.status).toBe('treasure');
    expect(run.pendingTreasure).toBeDefined();
    expect(run.pendingTreasure!.claimed).toBe(false);
    const relicCountBeforeTreasure = run.relicIds.length;
    const essenceBeforeTreasure = run.essence;
    const treasureInfo = run.pendingTreasure!;
    run = claimTreasure(run);
    expect(run.status).toBe('map');
    expect(run.pendingTreasure?.claimed).toBe(true);
    expect(run.essence).toBe(essenceBeforeTreasure + treasureInfo.essence);
    if (treasureInfo.relicId) {
      expect(run.relicIds.length).toBe(relicCountBeforeTreasure + 1);
    }

    // Altar
    run = enterNode(run, altarNode.id);
    expect(run.status).toBe('altar');
    expect(run.pendingAltar).toBeDefined();
    const phylacteryBeforeAltar = run.phylacteryIntegrity;
    const relicsBeforeAltar = run.relicIds.length;
    const altarRes = applyAltarChoice(run, 'blood_relic');
    run = altarRes.run;
    expect(run.status).toBe('map');
    expect(altarRes.outcomeText.length).toBeGreaterThan(0);
    expect(run.phylacteryIntegrity).toBe(Math.max(1, phylacteryBeforeAltar - 2));
    expect(run.relicIds.length).toBe(relicsBeforeAltar + 1);

    // Also test dark_tithe and flay_upgrade branches
    const maxSoulsBefore = run.maxSouls;
    const titheRes = applyAltarChoice(run, 'dark_tithe');
    expect(titheRes.run.maxSouls).toBe(maxSoulsBefore + 1);
    const maxHpBefore = titheRes.run.necromancerMaxHp;
    const flayRes = applyAltarChoice(titheRes.run, 'flay_upgrade');
    expect(flayRes.run.necromancerMaxHp).toBe(maxHpBefore - 1);
    expect(flayRes.run.upgradedSpells.length).toBeGreaterThanOrEqual(1);

    // Shop
    run = enterNode(run, shopNode.id);
    expect(run.status).toBe('shop');
    expect(run.pendingShop).toBeDefined();
    const initialItems = run.pendingShop!.items;
    expect(initialItems.length).toBeGreaterThanOrEqual(4);

    const firstItem = initialItems[0];
    const essenceBeforeShop = run.essence;
    run = buyShopItem(run, firstItem.id);
    expect(run.pendingShop!.items.find((i) => i.id === firstItem.id)?.purchased).toBe(true);
    expect(run.essence).toBe(essenceBeforeShop - firstItem.cost);

    const oldRerollCost = run.pendingShop!.rerollCost;
    run = rerollShop(run);
    expect(run.pendingShop!.rerollCost).toBe(oldRerollCost + 10);

    // Shrine
    run = enterNode(run, shrineNode.id);
    expect(run.status).toBe('shrine');
    run = applyShrineChoice(run, { kind: 'upgrade_minion', minionBlueprintId: 'ghoul_reaver' });
    expect(run.minionTiers.ghoul_reaver).toBe(2);
    expect(run.status).toBe('map');

    run = applyShrineChoice(run, { kind: 'upgrade_spell', spellId: 'blight_flask' });
    expect(run.upgradedSpells).toContain('blight_flask');

    const prevStartingSouls = run.startingSouls;
    run = applyShrineChoice(run, { kind: 'brew_souls' });
    expect(run.startingSouls).toBe(prevStartingSouls + 1);

    // Event (including ambush choice)
    run = enterNode(run, eventNode.id);
    expect(run.status).toBe('event');
    expect(run.pendingEventId).toBeDefined();

    const ambushResult = applyEventChoice(run, 'crusader_deserter', 1);
    expect(ambushResult.triggerAmbush).toBe(true);
    expect(ambushResult.run.status).toBe('battle');
    expect(ambushResult.run.essence).toBe(run.essence + 45);
  });

  it('handles starter consumables, bonus consumable claims, discarding, battle preservation, and shop belt limits', () => {
    const sovereign = createNewRun('bone_sovereign', 'acolyte', 101);
    const alchemist = createNewRun('corpse_alchemist', 'acolyte', 102);
    const weaver = createNewRun('soul_weaver', 'acolyte', 103);

    expect(sovereign.maxConsumables).toBe(3);
    expect(sovereign.consumables).toEqual(['corpse_jar']);
    expect(alchemist.consumables).toEqual(['volatile_ichor']);
    expect(weaver.consumables).toEqual(['ectoplasm_phial']);

    // Elite guarantees a bonus consumable
    const zone = sovereign.zones[0];
    const startNode = zone.nodes.find((n) => n.row === 0)!;
    const eliteNode = zone.nodes.find((n) => n.type === 'elite')!;
    const shopNode = zone.nodes.find((n) => n.type === 'shop')!;
    startNode.nextIds = [eliteNode.id];
    eliteNode.nextIds = [shopNode.id];

    let run = enterNode(sovereign, startNode.id);
    run = enterNode(run, eliteNode.id);
    const battleState: BattleState = {
      turn: 2,
      objective: 'purge',
      objectiveLabel: 'Purge All Crusaders',
      biomeId: 'ash_crypts',
      width: 9,
      height: 9,
      tiles: [],
      units: [],
      corpses: [],
      anchors: [],
      rifts: [],
      goreDecals: [],
      intents: [],
      souls: 2,
      maxSouls: 6,
      phylacteryIntegrity: 7,
      maxPhylacteryIntegrity: 8,
      resetsRemaining: 1,
      status: 'victory',
      aspectId: run.aspectId,
      relicIds: run.relicIds,
      spellIds: run.spellIds,
      upgradedSpells: run.upgradedSpells,
      minionTiers: run.minionTiers,
      consumables: ['corpse_jar'],
      maxConsumables: 3,
      mana: 55,
      maxMana: 60,
      sovereignSpellIds: [...run.sovereignSpellIds],
      sovereignCastUsed: false,
      unlockedSkills: [...run.unlockedSkills],
      combatLog: [],
      stats: {
        kills: 3,
        raised: 1,
        detonations: 1,
        friendlyFireHits: 0,
        anchorDamageTaken: 0,
      },
      rngSeed: 1,
    };

    const rewards = generateBattleRewards(run, eliteNode, battleState.stats);
    expect(rewards.bonusConsumableId).toBeDefined();
    expect(rewards.consumableClaimed).toBe(false);

    run = applyBattleVictory(run, battleState, rewards);
    expect(run.consumables).toEqual(['corpse_jar']);

    run = claimBonusConsumable(run);
    expect(run.consumables).toHaveLength(2);
    expect(run.consumables[1]).toBe(rewards.bonusConsumableId);
    expect(run.pendingReward?.consumableClaimed).toBe(true);

    run = claimReward(run, rewards.choices[0].id);
    run.essence = 500;
    run = enterNode(run, shopNode.id);

    const shopConsumables = run.pendingShop!.items.filter((i) => i.kind === 'consumable');
    expect(shopConsumables.length).toBeGreaterThanOrEqual(2);
    expect(shopConsumables.length).toBeLessThanOrEqual(3);

    // Buy 1st shop consumable (fills belt to 3/3)
    run = buyShopItem(run, shopConsumables[0].id);
    expect(run.consumables).toHaveLength(3);

    // 2nd consumable purchase blocked when belt is full (3/3)
    expect(() => buyShopItem(run, shopConsumables[1].id)).toThrow(/belt is full/i);

    // Discard slot 0, then buying 2nd succeeds
    run = discardConsumable(run, 0);
    expect(run.consumables).toHaveLength(2);
    run = buyShopItem(run, shopConsumables[1].id);
    expect(run.consumables).toHaveLength(3);
  });

  it('handles skill tree unlocks, prerequisites, retinue customization, mana persistence, and shrine channel_mana', () => {
    let run = createNewRun('bone_sovereign', 'acolyte', 777, 2);
    expect(run.skillPoints).toBe(3); // 1 base + 2 bonus
    expect(run.mana).toBe(60);
    expect(run.maxMana).toBe(60);
    expect(run.maxRetinueSlots).toBe(1);
    expect(run.startingRetinue).toEqual(['bone_vanguard']);
    expect(run.sovereignSpellIds).toEqual(['mass_resurrection', 'awaken_bone_behemoth']);

    // Cannot unlock Tier 2 without Tier 1 prereq
    expect(() => unlockSkill(run, 'ossified_marrow')).toThrow(/prerequisite/i);
    // Cannot unlock another Aspect's class skill
    expect(() => unlockSkill(run, 'alc_mass_graves')).toThrow(/corpse_alchemist/i);
    // Cannot customize slot index >= maxRetinueSlots
    expect(() => setRetinueSlot(run, 1, 'shade_stalker')).toThrow(/out of bounds/i);

    // Unlock Legion T1 -> expands retinue to 2 slots
    run = unlockSkill(run, 'retinue_slot_2');
    expect(run.skillPoints).toBe(2);
    expect(run.maxRetinueSlots).toBe(2);
    expect(run.startingRetinue).toHaveLength(2);
    run = setRetinueSlot(run, 1, 'bone_harpy');
    expect(run.startingRetinue[1]).toBe('bone_harpy');

    // Unlock Arcane T1 -> +20 maxMana & +20 mana
    run = unlockSkill(run, 'arcane_reservoir');
    expect(run.maxMana).toBe(80);
    expect(run.mana).toBe(80);

    // Unlock Tactics T1 -> +2 necro HP & +1 phylactery
    const hpBefore = run.necromancerMaxHp;
    const phylBefore = run.maxPhylacteryIntegrity;
    run = unlockSkill(run, 'blood_vitality');
    expect(run.necromancerMaxHp).toBe(hpBefore + 2);
    expect(run.maxPhylacteryIntegrity).toBe(phylBefore + 1);
    expect(run.skillPoints).toBe(0);

    // Out of SP
    expect(() => unlockSkill(run, 'ossified_marrow')).toThrow(/Insufficient Skill Points/i);

    // Shrine channel_mana restores +25 mana up to maxMana & +1 SP
    run.mana = 35;
    run = applyShrineChoice(run, { kind: 'channel_mana' });
    expect(run.mana).toBe(60);
    expect(run.skillPoints).toBe(1);

    // Chain Arcane T2 -> T3 (sovereign_mastery unlocks a 3rd Sovereign Spell)
    run.skillPoints = 5;
    run = unlockSkill(run, 'soul_conduit');
    expect(run.maxSouls).toBe(7);
    expect(run.startingSouls).toBe(4);
    run = unlockSkill(run, 'sovereign_mastery');
    expect(run.sovereignSpellIds).toHaveLength(3);

    // Chain Tactics T2 (flanking_cruelty) -> +1 consumable belt slot
    run = unlockSkill(run, 'flanking_cruelty');
    expect(run.maxConsumables).toBe(4);
  });

  it('handles 4 distinct shrine types, extended shrine choices, and new event effects', () => {
    let run = createNewRun('bone_sovereign', 'acolyte', 2026);
    const zone = run.zones[0];
    const startNode = zone.nodes.find((n) => n.row === 0)!;
    const shrineNodes = zone.nodes.filter((n) => n.type === 'shrine');
    const eventNode = zone.nodes.find((n) => n.type === 'event')!;

    startNode.nextIds = [shrineNodes[0].id];
    shrineNodes[0].nextIds = [eventNode.id];

    run = enterNode(run, startNode.id);
    run.essence = 100;
    run = enterNode(run, shrineNodes[0].id);
    expect(run.status).toBe('shrine');
    expect(run.pendingShrineType).toBeDefined();
    expect(SHRINES[run.pendingShrineType!]).toBeDefined();

    // Test craft_consumables, full_mana, unlock_sovereign, purify_vessel, gain_relic_blood, buy_skill_points, gain_skill_point
    const beltBefore = run.consumables.length;
    run = applyShrineChoice(run, { kind: 'craft_consumables' });
    expect(run.consumables.length).toBe(Math.min(run.maxConsumables, beltBefore + 2));
    expect(run.pendingShrineType).toBeUndefined();

    run.mana = 15;
    const maxManaBefore = run.maxMana;
    run = applyShrineChoice(run, { kind: 'full_mana' });
    expect(run.maxMana).toBe(maxManaBefore + 10);
    expect(run.mana).toBe(run.maxMana);

    const sovBefore = run.sovereignSpellIds.length;
    run = applyShrineChoice(run, { kind: 'unlock_sovereign' });
    expect(run.sovereignSpellIds.length).toBe(sovBefore + 1);

    const hpBefore = run.necromancerMaxHp;
    const soulsBefore = run.startingSouls;
    run = applyShrineChoice(run, { kind: 'purify_vessel' });
    expect(run.necromancerMaxHp).toBe(hpBefore + 2);
    expect(run.startingSouls).toBe(soulsBefore + 1);

    const spBefore = run.skillPoints;
    run = applyShrineChoice(run, { kind: 'gain_skill_point' });
    expect(run.skillPoints).toBe(spBefore + 1);

    const essenceBefore = run.essence;
    run = applyShrineChoice(run, { kind: 'buy_skill_points' });
    expect(run.essence).toBe(essenceBefore - 35);
    expect(run.skillPoints).toBe(spBefore + 2);

    const relicsBefore = run.relicIds.length;
    const phylBefore = run.phylacteryIntegrity;
    run = applyShrineChoice(run, { kind: 'gain_relic_blood' });
    expect(run.phylacteryIntegrity).toBe(Math.max(1, phylBefore - 2));
    expect(run.relicIds.length).toBe(relicsBefore + 1);

    // New event effects: gain_consumable, gain_mana, gain_skill_point, gain_sovereign_spell, triggersAmbush
    run = enterNode(run, eventNode.id);
    const manaEvent = applyEventChoice(run, 'hollow_choir', 1); // +35 Mana
    expect(manaEvent.run.status).toBe('map');

    const spEvent = applyEventChoice(run, 'hanged_inquisitor', 1); // +1 SP
    expect(spEvent.run.skillPoints).toBe(run.skillPoints + 1);

    const ambushEvent = applyEventChoice(run, 'hanged_inquisitor', 0); // reliquary_bell + ambush
    expect(ambushEvent.triggerAmbush).toBe(true);
    expect(ambushEvent.run.status).toBe('battle');

    const sovEvent = applyEventChoice(run, 'astral_observatory', 0); // +1 sovereign spell + mana
    expect(sovEvent.run.sovereignSpellIds.length).toBe(run.sovereignSpellIds.length + 1);

    const consRun = createNewRun('corpse_alchemist', 'acolyte', 555);
    const consEvent = applyEventChoice(consRun, 'marrow_forge', 0); // bone_dust_grenade
    expect(consEvent.run.consumables).toContain('bone_dust_grenade');
  });
});

describe('storage', () => {
  it('safely saves, loads, clears runs, and records meta profile outcomes', () => {
    clearSavedRun();
    expect(loadRun()).toBeNull();

    const run = createNewRun('soul_weaver', 'acolyte', 999);
    saveRun(run);
    const loaded = loadRun();
    expect(loaded).not.toBeNull();
    expect(loaded!.runId).toBe(run.runId);
    expect(loaded!.aspectId).toBe('soul_weaver');
    expect(loaded!.floor).toBe(0);

    clearSavedRun();
    expect(loadRun()).toBeNull();

    const mockMap = new Map<string, string>();
    const prevStorage = (globalThis as { localStorage?: Storage }).localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => mockMap.get(k) ?? null,
        setItem: (k: string, v: string) => {
          mockMap.set(k, v);
        },
        removeItem: (k: string) => {
          mockMap.delete(k);
        },
      },
    });

    try {
      // Verify stale v1 saves or missing 11-row maps are safely ignored
      mockMap.set('necrobreach_run_v2', JSON.stringify({ runId: 'stale', zones: [{ nodes: [{ row: 4 }] }] }));
      expect(loadRun()).toBeNull();

      saveRun(run);
      expect(loadRun()?.runId).toBe(run.runId);

      // Verify missing blueprint tiers are backfilled on older v2 saves
      const partialRun = JSON.parse(JSON.stringify(run));
      delete partialRun.minionTiers.bone_harpy;
      delete partialRun.minionTiers.chain_revenant;
      delete partialRun.minionTiers.shade_stalker;
      partialRun.unlockedBlueprints = ['bone_vanguard'];
      mockMap.set('necrobreach_run_v2', JSON.stringify(partialRun));
      const backfilled = loadRun();
      expect(backfilled?.minionTiers.bone_harpy).toBe(1);
      expect(backfilled?.minionTiers.chain_revenant).toBe(1);
      expect(backfilled?.minionTiers.shade_stalker).toBe(1);
      expect(backfilled?.unlockedBlueprints).toHaveLength(7);

      const meta = loadMetaProfile();
      expect(meta.totalRuns).toBe(0);
      expect(meta.musicEnabled).toBe(true);
      const updated = recordRunOutcome(meta, { ...run, stats: { ...run.stats, kills: 10, battlesWon: 3 } }, true);
      saveMetaProfile(updated);

      const reloadedMeta = loadMetaProfile();
      expect(reloadedMeta.totalRuns).toBe(1);
      expect(reloadedMeta.victories).toBe(1);
      expect(reloadedMeta.totalKills).toBe(10);
      expect(reloadedMeta.seenSpellIds).toContain('transposition');
      expect(reloadedMeta.bestScore).toBeGreaterThan(0);
      expect(reloadedMeta.bonusStartingSkillPoints).toBe(2);

      // Backfill new AoW4/Mana/Skill fields on older v2 saves
      const legacyV2 = JSON.parse(JSON.stringify(run));
      delete legacyV2.mana;
      delete legacyV2.maxMana;
      delete legacyV2.sovereignSpellIds;
      delete legacyV2.skillPoints;
      delete legacyV2.unlockedSkills;
      delete legacyV2.startingRetinue;
      delete legacyV2.maxRetinueSlots;
      mockMap.set('necrobreach_run_v2', JSON.stringify(legacyV2));
      const backfilledAoW = loadRun();
      expect(backfilledAoW?.mana).toBe(60);
      expect(backfilledAoW?.maxMana).toBe(60);
      expect(backfilledAoW?.sovereignSpellIds).toHaveLength(2);
      expect(backfilledAoW?.skillPoints).toBe(1);
      expect(backfilledAoW?.unlockedSkills).toEqual([]);
      expect(backfilledAoW?.startingRetinue).toEqual(['plague_wraith']);
      expect(backfilledAoW?.maxRetinueSlots).toBe(1);

      clearSavedRun();
      expect(loadRun()).toBeNull();
    } finally {
      if (prevStorage === undefined) {
        delete (globalThis as { localStorage?: Storage }).localStorage;
      } else {
        Object.defineProperty(globalThis, 'localStorage', {
          configurable: true,
          value: prevStorage,
        });
      }
    }
  });
});
