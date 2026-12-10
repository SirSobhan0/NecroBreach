import { getAspectDef } from '../data/index.ts';
import type { MetaProfile, MinionBlueprintId, RunState, SovereignSpellId } from './types.ts';

const ALL_BLUEPRINT_IDS: MinionBlueprintId[] = [
  'bone_vanguard',
  'ghoul_reaver',
  'plague_wraith',
  'ossuary_colossus',
  'bone_harpy',
  'chain_revenant',
  'shade_stalker',
];

const RUN_STORAGE_KEY = 'necrobreach_run_v2';
const META_STORAGE_KEY = 'necrobreach_meta_profile_v1';

const memoryFallback = new Map<string, string>();

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function getSafeStorage(): StorageLike {
  try {
    if (
      typeof globalThis !== 'undefined' &&
      'localStorage' in globalThis &&
      globalThis.localStorage &&
      typeof globalThis.localStorage.getItem === 'function'
    ) {
      return globalThis.localStorage;
    }
  } catch {
    // Fall back to in-memory storage when localStorage is inaccessible.
  }

  return {
    getItem: (key: string) => memoryFallback.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memoryFallback.set(key, value);
    },
    removeItem: (key: string) => {
      memoryFallback.delete(key);
    },
  };
}

export function createDefaultMetaProfile(): MetaProfile {
  return {
    version: 1,
    totalRuns: 0,
    victories: 0,
    bestZoneReached: 1,
    totalKills: 0,
    totalRaised: 0,
    totalDetonations: 0,
    unlockedAspects: ['bone_sovereign', 'corpse_alchemist', 'soul_weaver'],
    unlockedMinions: [...ALL_BLUEPRINT_IDS],
    unlockedDifficulties: ['acolyte', 'torment'],
    darkEssenceBank: 0,
    seenEnemyIds: [],
    seenRelicIds: [],
    seenSpellIds: [],
    bestScore: 0,
    audioMuted: false,
    masterVolume: 0.7,
    musicEnabled: true,
    bonusStartingSkillPoints: 0,
  };
}

export function saveRun(run: RunState): void {
  try {
    const storage = getSafeStorage();
    storage.setItem(RUN_STORAGE_KEY, JSON.stringify(run));
  } catch {
    // Ignore storage quota or serialization errors gracefully.
  }
}

export function loadRun(): RunState | null {
  try {
    const storage = getSafeStorage();
    const raw = storage.getItem(RUN_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<RunState>;
    if (!parsed || typeof parsed.runId !== 'string' || !Array.isArray(parsed.zones)) {
      return null;
    }
    const zone = parsed.zones[parsed.zoneIndex ?? 0];
    if (!zone || !Array.isArray(zone.nodes) || !zone.nodes.some((n) => n.row >= 10)) {
      return null;
    }
    const rawTiers = (parsed.minionTiers ?? {}) as Partial<Record<MinionBlueprintId, 1 | 2>>;
    const minionTiers: Record<MinionBlueprintId, 1 | 2> = {
      bone_vanguard: rawTiers.bone_vanguard ?? 1,
      ghoul_reaver: rawTiers.ghoul_reaver ?? 1,
      plague_wraith: rawTiers.plague_wraith ?? 1,
      ossuary_colossus: rawTiers.ossuary_colossus ?? 1,
      bone_harpy: rawTiers.bone_harpy ?? 1,
      chain_revenant: rawTiers.chain_revenant ?? 1,
      shade_stalker: rawTiers.shade_stalker ?? 1,
    };
    const existingUnlocked = Array.isArray(parsed.unlockedBlueprints)
      ? parsed.unlockedBlueprints
      : [];
    const unlockedBlueprints = Array.from(
      new Set<MinionBlueprintId>([...existingUnlocked, ...ALL_BLUEPRINT_IDS]),
    );

    const aspectId = parsed.aspectId ?? 'bone_sovereign';
    const aspectDef = getAspectDef(aspectId);
    const defaultSovereignSpells: SovereignSpellId[] = [
      ...(aspectDef.startingSovereignSpells ?? ['mass_resurrection', 'soul_tempest']),
    ];

    return {
      ...(parsed as RunState),
      floor: typeof parsed.floor === 'number' ? parsed.floor : 0,
      visitedNodeIds: Array.isArray(parsed.visitedNodeIds) ? parsed.visitedNodeIds : [],
      spellIds: Array.isArray(parsed.spellIds) ? parsed.spellIds : [],
      upgradedSpells: Array.isArray(parsed.upgradedSpells) ? parsed.upgradedSpells : [],
      relicIds: Array.isArray(parsed.relicIds) ? parsed.relicIds : [],
      minionTiers,
      unlockedBlueprints,
      consumables: Array.isArray(parsed.consumables) ? parsed.consumables : [],
      maxConsumables: typeof parsed.maxConsumables === 'number' ? parsed.maxConsumables : 3,
      mana: typeof parsed.mana === 'number' ? parsed.mana : 60,
      maxMana: typeof parsed.maxMana === 'number' ? parsed.maxMana : 60,
      sovereignSpellIds: Array.isArray(parsed.sovereignSpellIds)
        ? parsed.sovereignSpellIds
        : defaultSovereignSpells,
      skillPoints: typeof parsed.skillPoints === 'number' ? parsed.skillPoints : 1,
      unlockedSkills: Array.isArray(parsed.unlockedSkills) ? parsed.unlockedSkills : [],
      startingRetinue: Array.isArray(parsed.startingRetinue)
        ? parsed.startingRetinue
        : [...aspectDef.startingMinions],
      maxRetinueSlots: typeof parsed.maxRetinueSlots === 'number' ? parsed.maxRetinueSlots : 1,
    };
  } catch {
    return null;
  }
}

export function clearSavedRun(): void {
  try {
    const storage = getSafeStorage();
    storage.removeItem(RUN_STORAGE_KEY);
  } catch {
    // Ignore errors in non-DOM or restricted environments.
  }
}

export function loadMetaProfile(): MetaProfile {
  const defaults = createDefaultMetaProfile();
  try {
    const storage = getSafeStorage();
    const raw = storage.getItem(META_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<MetaProfile>;
    if (!parsed || typeof parsed !== 'object') return defaults;
    return {
      ...defaults,
      ...parsed,
      unlockedAspects: Array.isArray(parsed.unlockedAspects)
        ? parsed.unlockedAspects
        : defaults.unlockedAspects,
      unlockedMinions: Array.isArray(parsed.unlockedMinions)
        ? parsed.unlockedMinions
        : defaults.unlockedMinions,
      unlockedDifficulties: Array.isArray(parsed.unlockedDifficulties)
        ? parsed.unlockedDifficulties
        : defaults.unlockedDifficulties,
      seenEnemyIds: Array.isArray(parsed.seenEnemyIds) ? parsed.seenEnemyIds : [],
      seenRelicIds: Array.isArray(parsed.seenRelicIds) ? parsed.seenRelicIds : [],
      seenSpellIds: Array.isArray(parsed.seenSpellIds) ? parsed.seenSpellIds : [],
      musicEnabled: typeof parsed.musicEnabled === 'boolean' ? parsed.musicEnabled : true,
    };
  } catch {
    return defaults;
  }
}

export function saveMetaProfile(profile: MetaProfile): void {
  try {
    const storage = getSafeStorage();
    storage.setItem(META_STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage errors gracefully.
  }
}

export function recordRunOutcome(
  profile: MetaProfile,
  run: RunState,
  victory: boolean,
): MetaProfile {
  const score =
    run.stats.battlesWon * 100 +
    run.stats.kills * 15 +
    run.stats.raised * 10 +
    run.stats.friendlyFireHits * 25 +
    run.stats.zonesCleared * 250 +
    run.essence +
    (victory ? 500 : 0);

  const seenRelics = Array.from(new Set([...profile.seenRelicIds, ...run.relicIds]));
  const seenSpells = Array.from(new Set([...profile.seenSpellIds, ...run.spellIds]));
  const earnedBonusSp = victory ? 2 : run.stats.zonesCleared >= 1 ? 1 : 0;

  return {
    ...profile,
    totalRuns: profile.totalRuns + 1,
    victories: profile.victories + (victory ? 1 : 0),
    bestZoneReached: Math.max(profile.bestZoneReached, run.zoneIndex + 1),
    totalKills: profile.totalKills + run.stats.kills,
    totalRaised: profile.totalRaised + run.stats.raised,
    totalDetonations: profile.totalDetonations + run.stats.detonations,
    darkEssenceBank:
      profile.darkEssenceBank + Math.floor(run.essence / 2) + (victory ? 100 : 20),
    seenRelicIds: seenRelics,
    seenSpellIds: seenSpells,
    bestScore: Math.max(profile.bestScore, score),
    bonusStartingSkillPoints: Math.max(
      profile.bonusStartingSkillPoints ?? 0,
      earnedBonusSp,
    ),
  };
}
