import type {
  AspectDef,
  AspectId,
  BiomeDef,
  BiomeId,
  ConsumableDef,
  ConsumableId,
  EnemyDef,
  EventDef,
  MinionBlueprintDef,
  MinionBlueprintId,
  RelicDef,
  ShrineDef,
  ShrineTypeId,
  SkillNodeDef,
  SkillTreeId,
  SovereignSpellDef,
  SovereignSpellId,
  SpellDef,
} from '../engine/types.ts';
import { ASPECTS } from './aspects.ts';
import { BIOMES } from './biomes.ts';
import { CONSUMABLES } from './consumables.ts';
import { ENEMIES } from './enemies.ts';
import { EVENTS } from './events.ts';
import { MINIONS } from './minions.ts';
import { RELICS } from './relics.ts';
import { SHRINES, getShrineDef } from './shrines.ts';
import { SKILL_NODES } from './skillTrees.ts';
import { SOVEREIGN_SPELLS } from './sovereignSpells.ts';
import { SPELLS } from './spells.ts';

export {
  BIOMES,
  ASPECTS,
  MINIONS,
  SPELLS,
  RELICS,
  CONSUMABLES,
  ENEMIES,
  EVENTS,
  SHRINES,
  getShrineDef,
  SOVEREIGN_SPELLS,
  SKILL_NODES,
};

export function getBiomeDef(id: BiomeId): BiomeDef {
  const def = BIOMES[id];
  if (!def) {
    throw new Error(`Unknown BiomeId: ${id}`);
  }
  return def;
}

export function getAspectDef(id: AspectId): AspectDef {
  const def = ASPECTS[id];
  if (!def) {
    throw new Error(`Unknown AspectId: ${id}`);
  }
  return def;
}

export function getMinionDef(id: MinionBlueprintId): MinionBlueprintDef {
  const def = MINIONS[id];
  if (!def) {
    throw new Error(`Unknown MinionBlueprintId: ${id}`);
  }
  return def;
}

export function getSpellDef(id: string): SpellDef {
  const def = SPELLS[id];
  if (!def) {
    throw new Error(`Unknown SpellId: ${id}`);
  }
  return def;
}

export function getRelicDef(id: string): RelicDef {
  const def = RELICS[id];
  if (!def) {
    throw new Error(`Unknown RelicId: ${id}`);
  }
  return def;
}

export function getConsumableDef(id: ConsumableId): ConsumableDef {
  const def = CONSUMABLES[id];
  if (!def) {
    throw new Error(`Unknown ConsumableId: ${id}`);
  }
  return def;
}

export function getEnemyDef(id: string): EnemyDef {
  const def = ENEMIES[id];
  if (!def) {
    throw new Error(`Unknown EnemyId: ${id}`);
  }
  return def;
}

export function getEventDef(id: string): EventDef {
  const def = EVENTS[id];
  if (!def) {
    throw new Error(`Unknown EventId: ${id}`);
  }
  return def;
}

export function getSovereignSpellDef(id: SovereignSpellId): SovereignSpellDef {
  const def = SOVEREIGN_SPELLS[id];
  if (!def) {
    throw new Error(`Unknown SovereignSpellId: ${id}`);
  }
  return def;
}

export function getSkillNodeDef(id: string): SkillNodeDef {
  const def = SKILL_NODES[id];
  if (!def) {
    throw new Error(`Unknown SkillNodeId: ${id}`);
  }
  return def;
}

export function getSkillTreeNodes(treeId: SkillTreeId): SkillNodeDef[] {
  return Object.values(SKILL_NODES).filter((n) => n.treeId === treeId);
}
