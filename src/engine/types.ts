// ============================================================================
// NECROBREACH — Locked Domain & Engine Type Contract
// Single source of truth for sim-engine, content-data, iso-renderer, audio-ui
// ============================================================================

// ----------------------------------------------------------------------------
// 1. Grid & Terrain
// ----------------------------------------------------------------------------

export interface Coord {
  x: number;
  y: number;
}

export type Direction = 'N' | 'S' | 'E' | 'W';

export type TileType =
  | 'floor'
  | 'cracked'
  | 'chasm'
  | 'blight'
  | 'pillar'
  | 'brazier'
  | 'grave';

export interface TileState {
  x: number;
  y: number;
  type: TileType;
  height: number;
}

export interface CorpseNode {
  id: string;
  pos: Coord;
  empowered: boolean;
  sourceName: string;
}

export interface SoulAnchor {
  id: string;
  pos: Coord;
  hp: number;
  maxHp: number;
  shielded: boolean;
}

export interface SpawnRift {
  id: string;
  pos: Coord;
  enemyDefId: string;
  elite: boolean;
  turnsUntilSpawn: number;
}

export type GoreDecalKind = 'blood' | 'pool' | 'scorch' | 'bones';

export interface GoreDecal {
  pos: Coord;
  kind: GoreDecalKind;
  seed: number;
  intensity: number;
}

// ----------------------------------------------------------------------------
// 2. Units & Statuses
// ----------------------------------------------------------------------------

export type UnitTeam = 'player' | 'enemy';

export type UnitKind =
  | 'necromancer'
  | 'minion'
  | 'enemy'
  | 'boss'
  | 'bone_wall';

export type StatusType =
  | 'shield'
  | 'weakened'
  | 'blighted'
  | 'armored'
  | 'rooted'
  | 'empowered'
  | 'grounded';

export type TargetDomain = 'ground' | 'air' | 'both';

export interface StatusEffect {
  type: StatusType;
  value: number;
  duration?: number;
}

export interface Unit {
  id: string;
  defId: string;
  name: string;
  team: UnitTeam;
  kind: UnitKind;
  pos: Coord;
  hp: number;
  maxHp: number;
  moveRange: number;
  flying: boolean;
  hasMoved: boolean;
  hasActed: boolean;
  ap: number;
  maxAp: number;
  defenseMode: boolean;
  lastMoveApCost?: number;
  movedFrom?: Coord;
  statuses: StatusEffect[];
  elite?: boolean;
  bossPhase?: 1 | 2;
  facing: Direction;
  abilityId: string;
  secondaryAbilityId?: string;
}

// ----------------------------------------------------------------------------
// 3. Enemy Intents
// ----------------------------------------------------------------------------

export type IntentKind =
  | 'melee'
  | 'line'
  | 'lob'
  | 'charge'
  | 'aoe'
  | 'burn_corpse'
  | 'buff'
  | 'summon'
  | 'boss_beam';

export interface EnemyIntent {
  unitId: string;
  orderIndex: number;
  kind: IntentKind;
  label: string;
  targetPos: Coord;
  affectedTiles: Coord[];
  damage: number;
  pushDir?: Direction;
  pushDistance?: number;
  pull?: boolean;
  createsTile?: TileType;
  targetsCorpse?: boolean;
  summonsEnemyId?: string;
}

// ----------------------------------------------------------------------------
// 4. Content IDs & Definitions
// ----------------------------------------------------------------------------

export type BiomeId =
  | 'ash_crypts'
  | 'sunken_reliquary'
  | 'radiant_cathedral';

export type AspectId =
  | 'bone_sovereign'
  | 'corpse_alchemist'
  | 'soul_weaver';

export type MinionBlueprintId =
  | 'bone_vanguard'
  | 'ghoul_reaver'
  | 'plague_wraith'
  | 'ossuary_colossus'
  | 'bone_harpy'
  | 'chain_revenant'
  | 'shade_stalker';

export type Difficulty = 'acolyte' | 'torment';

export interface BiomeDef {
  id: BiomeId;
  name: string;
  subtitle: string;
  description: string;
  hazardTile: TileType;
  ambientNote: string;
  palette: {
    floorTop: string;
    floorSide: string;
    accent: string;
    fog: string;
    skyTop: string;
    skyBottom: string;
    chasm: string;
    hazard: string;
  };
}

export interface AspectDef {
  id: AspectId;
  name: string;
  title: string;
  description: string;
  passiveName: string;
  passiveDescription: string;
  startingHp: number;
  startingSouls: number;
  maxSouls: number;
  startingPhylactery: number;
  startingSpells: string[];
  startingRelicId: string;
  startingMinions: MinionBlueprintId[];
  startingSovereignSpells?: SovereignSpellId[];
  accentColor: string;
  portraitPath?: string;
}

export interface MinionAbilityDef {
  id: string;
  name: string;
  apCost: number;
  range: number;
  targetDomain: TargetDomain;
  tag: 'MELEE' | 'LEAP' | 'AIR' | 'ANTI-AIR' | 'TELEPORT' | 'AOE' | 'SWAP';
  description: string;
}

export interface MinionBlueprintDef {
  id: MinionBlueprintId;
  name: string;
  role: string;
  soulCost: number;
  hp: number;
  moveRange: number;
  flying: boolean;
  armored: boolean;
  abilityId: string;
  abilityName: string;
  abilityRange: number;
  abilityDescription: string;
  abilities: [MinionAbilityDef, MinionAbilityDef];
  tier2Bonus: string;
  tier2HpBonus: number;
  tier2DamageBonus: number;
}

export type SpellTargetKind =
  | 'corpse'
  | 'empty'
  | 'unit'
  | 'enemy'
  | 'ally'
  | 'any_tile'
  | 'line'
  | 'minion_or_corpse';

export interface SpellDef {
  id: string;
  name: string;
  apCost: number;
  soulCost: number;
  range: number;
  targetKind: SpellTargetKind;
  targetDomain?: TargetDomain;
  requiresSecondaryTarget?: boolean;
  secondaryTargetKind?: SpellTargetKind;
  description: string;
  upgradedDescription: string;
  hotkey?: string;
  isStarter?: boolean;
  tags?: string[];
}

export interface RelicDef {
  id: string;
  name: string;
  rarity: 'common' | 'uncommon' | 'rare' | 'aspect';
  description: string;
  flavor?: string;
  shopCost?: number;
}

export type ConsumableId =
  | 'ectoplasm_phial'
  | 'coagulated_blood'
  | 'bone_dust_grenade'
  | 'corpse_jar'
  | 'soul_blight_censer'
  | 'chalice_wax'
  | 'volatile_ichor'
  | 'reliquary_bell';

export type ConsumableTargetKind =
  | 'self'
  | 'empty'
  | 'enemy'
  | 'any_tile'
  | 'minion_or_corpse';

export interface ConsumableDef {
  id: ConsumableId;
  name: string;
  targetKind: ConsumableTargetKind;
  range: number;
  description: string;
  shopCost: number;
  accentColor: string;
}

export interface EnemyDef {
  id: string;
  name: string;
  hp: number;
  moveRange: number;
  flying: boolean;
  armored: boolean;
  role: string;
  intentKind: IntentKind;
  baseDamage: number;
  range: number;
  pushDistance: number;
  pull: boolean;
  isBoss: boolean;
  biomeIds: BiomeId[];
  description: string;
  targetDomain?: TargetDomain;
  createsTile?: TileType;
  targetsCorpse?: boolean;
  summonsEnemyId?: string;
}

export interface EventChoice {
  id: string;
  label: string;
  description: string;
  requiresSouls?: number;
  requiresHp?: number;
  outcomeText: string;
  effectKind:
    | 'gain_souls'
    | 'gain_relic'
    | 'gain_spell'
    | 'upgrade_spell'
    | 'upgrade_minion'
    | 'heal_phylactery'
    | 'lose_phylactery'
    | 'gain_essence'
    | 'heal_necromancer'
    | 'damage_necromancer'
    | 'gain_consumable'
    | 'gain_mana'
    | 'gain_skill_point'
    | 'gain_sovereign_spell'
    | 'mixed';
  hpDelta?: number;
  phylacteryDelta?: number;
  soulsDelta?: number;
  essenceDelta?: number;
  manaDelta?: number;
  skillPointsDelta?: number;
  consumableId?: ConsumableId;
  triggersAmbush?: boolean;
}

export interface EventDef {
  id: string;
  title: string;
  biomeIds?: BiomeId[];
  body: string;
  choices: EventChoice[];
}

export type ShrineTypeId =
  | 'bleeding_shrine'
  | 'ossuary_forge'
  | 'arcane_font'
  | 'penitent_reliquary';

export interface ShrineDef {
  id: ShrineTypeId;
  title: string;
  kicker: string;
  description: string;
  bannerImage: string;
  accentColor: string;
}

export type SovereignSpellId =
  | 'mass_resurrection'
  | 'eclipse_of_ossuary'
  | 'cataclysm_of_marrow'
  | 'awaken_bone_behemoth'
  | 'soul_tempest'
  | 'phylactery_aegis';

export interface SovereignSpellDef {
  id: SovereignSpellId;
  name: string;
  manaCost: number;
  targetKind: 'global' | 'empty' | 'area_3x3';
  description: string;
  accentColor: string;
}

export type SkillTreeId = 'shared' | AspectId;
export type SkillBranch = 'legion' | 'arcane' | 'tactics' | 'class';

export interface SkillNodeDef {
  id: string;
  treeId: SkillTreeId;
  branch: SkillBranch;
  tier: 1 | 2 | 3;
  name: string;
  cost: number;
  requires?: string[];
  description: string;
}

export interface CombatLogEntry {
  id: number;
  turn: number;
  tone: 'player' | 'enemy' | 'sovereign' | 'info' | 'gore';
  text: string;
}

export interface ReachableTileInfo {
  pos: Coord;
  distance: number;
  apCost: number;
  apRemaining: number;
  path: Coord[];
}

// ----------------------------------------------------------------------------
// 5. Actions, Events, Previews & BattleState
// ----------------------------------------------------------------------------

export type PlayerAction =
  | { type: 'move'; unitId: string; dest: Coord }
  | { type: 'minion_ability'; unitId: string; abilityId?: string; target: Coord }
  | {
      type: 'cast_spell';
      spellId: string;
      target: Coord;
      secondaryTarget?: Coord;
      minionBlueprintId?: MinionBlueprintId;
    }
  | { type: 'use_consumable'; slotIndex: number; consumableId: ConsumableId; target?: Coord }
  | { type: 'defense_mode'; unitId: string }
  | { type: 'cast_sovereign'; spellId: SovereignSpellId; target?: Coord };

export type AnimationEvent =
  | { type: 'move'; unitId: string; from: Coord; to: Coord }
  | { type: 'attack'; unitId: string; from: Coord; to: Coord; label?: string }
  | { type: 'projectile'; from: Coord; to: Coord; kind?: string; color?: string }
  | { type: 'damage'; unitId?: string; pos: Coord; amount: number; lethal?: boolean; kind?: string }
  | { type: 'push'; unitId: string; from: Coord; to: Coord; dir?: Direction }
  | { type: 'bump'; unitId: string; pos: Coord; otherUnitId?: string; damage?: number }
  | { type: 'chasm_fall'; unitId: string; pos: Coord }
  | { type: 'corpse_drop'; pos: Coord; corpseId?: string; sourceName?: string }
  | { type: 'raise'; unitId: string; pos: Coord; blueprintId?: MinionBlueprintId }
  | { type: 'detonate'; pos: Coord; radius?: number; tiles?: Coord[]; chain?: boolean }
  | { type: 'harvest'; pos: Coord; amount: number; corpseId?: string }
  | { type: 'anchor_hit'; anchorId: string; pos: Coord; amount: number; shielded?: boolean }
  | { type: 'heal'; unitId?: string; pos: Coord; amount: number }
  | { type: 'status'; unitId: string; pos: Coord; status: StatusType; value?: number }
  | { type: 'spawn'; unitId: string; pos: Coord; enemyDefId?: string; elite?: boolean }
  | { type: 'spawn_blocked'; pos: Coord; unitId?: string; damage?: number }
  | { type: 'boss_phase'; unitId: string; pos: Coord; phase: 1 | 2; label?: string }
  | { type: 'leap'; unitId: string; from: Coord; to: Coord }
  | { type: 'teleport'; unitId: string; from: Coord; to: Coord }
  | { type: 'ground_slam'; unitId: string; pos: Coord; crashDamage?: number }
  | { type: 'sovereign_cast'; spellId: SovereignSpellId; pos?: Coord; label: string }
  | { type: 'defense_stance'; unitId: string; pos: Coord }
  | {
      type: 'banner';
      label: string;
      tone?: 'player' | 'enemy' | 'warning' | 'victory' | 'defeat';
    };

export interface UnitDelta {
  unitId: string;
  hpDelta: number;
  lethal: boolean;
  newPos?: Coord;
  bumped?: boolean;
  chasmKill?: boolean;
  newStatuses?: string[];
  intentInterrupted?: boolean;
  intentRedirected?: boolean;
}

export interface PreviewDiff {
  valid: boolean;
  reason?: string;
  affectedTiles: Coord[];
  chainDetonationTiles: Coord[];
  unitDeltas: UnitDelta[];
  anchorDeltas: Array<{ anchorId: string; hpDelta: number }>;
  soulDelta: number;
  newCorpses: Coord[];
  consumedCorpses: Coord[];
  pushVectors: Array<{
    from: Coord;
    to: Coord;
    bumped?: boolean;
    chasm?: boolean;
  }>;
  summaryLines: string[];
}

export interface BattleStats {
  kills: number;
  raised: number;
  detonations: number;
  friendlyFireHits: number;
  anchorDamageTaken: number;
}

export interface BattleState {
  turn: number;
  maxTurns?: number;
  objective: 'purge' | 'survive' | 'boss';
  objectiveLabel: string;
  biomeId: BiomeId;
  width: 9;
  height: 9;
  tiles: TileState[][];
  units: Unit[];
  corpses: CorpseNode[];
  anchors: SoulAnchor[];
  rifts: SpawnRift[];
  goreDecals: GoreDecal[];
  intents: EnemyIntent[];
  souls: number;
  maxSouls: number;
  phylacteryIntegrity: number;
  maxPhylacteryIntegrity: number;
  resetsRemaining: number;
  turnStartSnapshot?: string;
  status: 'playing' | 'victory' | 'defeat';
  defeatReason?: string;
  aspectId: AspectId;
  relicIds: string[];
  spellIds: string[];
  upgradedSpells: string[];
  minionTiers: Record<MinionBlueprintId, 1 | 2>;
  consumables: ConsumableId[];
  maxConsumables: number;
  mana: number;
  maxMana: number;
  sovereignSpellIds: SovereignSpellId[];
  sovereignCastUsed: boolean;
  unlockedSkills: string[];
  combatLog: CombatLogEntry[];
  stats: BattleStats;
  rngSeed: number;
}

// ----------------------------------------------------------------------------
// 6. Run, Map, Shop, Shrine, Rewards, Meta
// ----------------------------------------------------------------------------

export type MapNodeType =
  | 'skirmish'
  | 'elite'
  | 'event'
  | 'shop'
  | 'shrine'
  | 'treasure'
  | 'altar'
  | 'boss';

export interface MapNode {
  id: string;
  row: number;
  col: number;
  type: MapNodeType;
  biomeId: BiomeId;
  nextIds: string[];
  completed: boolean;
  encounterTitle: string;
}

export interface ZoneMap {
  zoneIndex: 0 | 1 | 2;
  biomeId: BiomeId;
  nodes: MapNode[];
}

export interface RewardChoice {
  id: string;
  kind:
    | 'spell'
    | 'relic'
    | 'upgrade_spell'
    | 'upgrade_minion'
    | 'souls'
    | 'heal_phylactery'
    | 'consumable';
  title: string;
  description: string;
  spellId?: string;
  relicId?: string;
  minionBlueprintId?: MinionBlueprintId;
  consumableId?: ConsumableId;
  amount?: number;
}

export interface RewardBundle {
  choices: RewardChoice[];
  bonusEssence: number;
  bonusPhylacteryHeal?: number;
  bonusConsumableId?: ConsumableId;
  consumableClaimed?: boolean;
  pickedChoiceId?: string;
}

export interface ShopItem {
  id: string;
  kind:
    | 'spell'
    | 'relic'
    | 'upgrade_spell'
    | 'upgrade_minion'
    | 'heal_phylactery'
    | 'consumable';
  title: string;
  description: string;
  cost: number;
  purchased: boolean;
  spellId?: string;
  relicId?: string;
  minionBlueprintId?: MinionBlueprintId;
  consumableId?: ConsumableId;
  amount?: number;
}

export interface ShopInventory {
  items: ShopItem[];
  rerollCost: number;
}

export interface RunState {
  runId: string;
  seed: number;
  difficulty: Difficulty;
  aspectId: AspectId;
  zoneIndex: 0 | 1 | 2;
  floor: number;
  zones: ZoneMap[];
  currentNodeId: string | null;
  visitedNodeIds: string[];
  phylacteryIntegrity: number;
  maxPhylacteryIntegrity: number;
  necromancerMaxHp: number;
  essence: number;
  startingSouls: number;
  maxSouls: number;
  spellIds: string[];
  upgradedSpells: string[];
  relicIds: string[];
  minionTiers: Record<MinionBlueprintId, 1 | 2>;
  unlockedBlueprints: MinionBlueprintId[];
  consumables: ConsumableId[];
  maxConsumables: number;
  mana: number;
  maxMana: number;
  sovereignSpellIds: SovereignSpellId[];
  skillPoints: number;
  unlockedSkills: string[];
  startingRetinue: MinionBlueprintId[];
  maxRetinueSlots: number;
  stats: BattleStats & {
    battlesWon: number;
    zonesCleared: number;
  };
  pendingReward?: RewardBundle;
  pendingShop?: ShopInventory;
  pendingEventId?: string;
  pendingShrineType?: ShrineTypeId;
  pendingTreasure?: { relicId: string; essence: number; claimed: boolean };
  pendingAltar?: { id: string; offeredRelicId?: string; offeredSpellId?: string; resolved: boolean };
  status:
    | 'map'
    | 'battle'
    | 'reward'
    | 'shop'
    | 'shrine'
    | 'event'
    | 'treasure'
    | 'altar'
    | 'victory'
    | 'defeat';
}

export interface MetaProfile {
  version: number;
  totalRuns: number;
  victories: number;
  bestZoneReached: number;
  totalKills: number;
  totalRaised: number;
  totalDetonations: number;
  unlockedAspects: AspectId[];
  unlockedMinions: MinionBlueprintId[];
  unlockedDifficulties: Difficulty[];
  darkEssenceBank: number;
  bonusStartingSkillPoints?: number;
  seenEnemyIds: string[];
  seenRelicIds: string[];
  seenSpellIds: string[];
  bestScore: number;
  audioMuted: boolean;
  masterVolume: number;
  musicEnabled?: boolean;
}
