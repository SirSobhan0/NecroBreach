import type { SpellDef } from '../engine/types.ts';

export const SPELLS: Record<string, SpellDef> = {
  raise_dead: {
    id: 'raise_dead',
    name: 'Raise Dead',
    apCost: 0,
    soulCost: 0,
    range: 4,
    targetKind: 'corpse',
    targetDomain: 'both',
    description:
      'Consume a corpse within range 4 to raise a chosen Minion Blueprint (costs the blueprint’s Soul cost).',
    upgradedDescription:
      'Consume a corpse within range 5 to raise a chosen Minion Blueprint with +1 Shield.',
    hotkey: '1',
    isStarter: true,
    tags: ['summon', 'corpse'],
  },
  corpse_detonation: {
    id: 'corpse_detonation',
    name: 'Corpse Detonation',
    apCost: 0,
    soulCost: 1,
    range: 5,
    targetKind: 'minion_or_corpse',
    targetDomain: 'both',
    description:
      'Rupture a corpse or allied minion, dealing 2 damage in a cross and pushing units outward. Chains to adjacent corpses.',
    upgradedDescription:
      'Rupture a corpse or allied minion for 3 damage in a cross, pushing units outward and chaining to adjacent corpses.',
    hotkey: '2',
    isStarter: true,
    tags: ['damage', 'push', 'corpse'],
  },
  soul_harvest: {
    id: 'soul_harvest',
    name: 'Soul Harvest',
    apCost: 0,
    soulCost: 0,
    range: 5,
    targetKind: 'corpse',
    targetDomain: 'both',
    description: 'Reap a corpse within range 5 to gain +2 Souls (+3 if empowered).',
    upgradedDescription: 'Reap a corpse within range 6 to gain +3 Souls (+4 if empowered).',
    hotkey: '3',
    isStarter: true,
    tags: ['souls', 'corpse'],
  },
  bone_spike: {
    id: 'bone_spike',
    name: 'Bone Spike',
    apCost: 0,
    soulCost: 1,
    range: 4,
    targetKind: 'line',
    targetDomain: 'ground',
    description:
      'Impale the first ground unit in a cardinal line within range 4 for 2 damage and push it 1 tile.',
    upgradedDescription:
      'Impale the first ground unit in a cardinal line within range 5 for 3 damage and push it 2 tiles.',
    hotkey: '4',
    isStarter: true,
    tags: ['damage', 'push', 'line'],
  },
  blight_flask: {
    id: 'blight_flask',
    name: 'Blight Flask',
    apCost: 0,
    soulCost: 1,
    range: 4,
    targetKind: 'any_tile',
    targetDomain: 'both',
    description:
      'Hurl necrotic ichor onto a tile, dealing 1 damage, inflicting Blighted, and creating a Blight tile.',
    upgradedDescription:
      'Hurl necrotic ichor onto a tile and its orthogonal cross, dealing 2 damage, inflicting Blighted, and creating Blight tiles.',
    hotkey: '5',
    isStarter: true,
    tags: ['damage', 'status', 'terrain'],
  },
  transposition: {
    id: 'transposition',
    name: 'Transposition',
    apCost: 0,
    soulCost: 1,
    range: 5,
    targetKind: 'unit',
    targetDomain: 'both',
    requiresSecondaryTarget: true,
    secondaryTargetKind: 'unit',
    description:
      'Select any two Air or Ground units within range 5 of the Necromancer and instantaneously swap their positions.',
    upgradedDescription:
      'Swap any two Air or Ground units within range 6 and grant an allied unit +1 Shield.',
    hotkey: '6',
    isStarter: true,
    tags: ['control', 'swap'],
  },
  soul_hook: {
    id: 'soul_hook',
    name: 'Soul Hook',
    apCost: 0,
    soulCost: 1,
    range: 5,
    targetKind: 'unit',
    targetDomain: 'both',
    description:
      'Pull an Air or Ground unit up to 2 tiles toward the Necromancer and deal 1 damage if enemy.',
    upgradedDescription:
      'Pull an Air or Ground unit up to 3 tiles toward the Necromancer and deal 2 damage if enemy.',
    tags: ['control', 'pull'],
  },
  bone_cage: {
    id: 'bone_cage',
    name: 'Bone Cage',
    apCost: 0,
    soulCost: 1,
    range: 4,
    targetKind: 'empty',
    targetDomain: 'ground',
    description:
      'Erect an impassable 3-HP Bone Wall on an empty ground tile, blocking movement, charges, and line attacks.',
    upgradedDescription:
      'Erect a 4-HP Armored Bone Wall on an empty ground tile and deal 1 damage to adjacent ground enemies.',
    tags: ['summon', 'control'],
  },
  wither_curse: {
    id: 'wither_curse',
    name: 'Wither Curse',
    apCost: 0,
    soulCost: 1,
    range: 5,
    targetKind: 'enemy',
    targetDomain: 'both',
    description:
      'Afflict an Air or Ground enemy with Weakened (-1 attack damage) and Rooted (cannot move next turn), dealing 1 damage.',
    upgradedDescription:
      'Afflict an Air or Ground enemy with Weakened (-2 attack damage) and Rooted, dealing 2 damage.',
    tags: ['status', 'control'],
  },
  soul_lance: {
    id: 'soul_lance',
    name: 'Soul Lance',
    apCost: 0,
    soulCost: 2,
    range: 6,
    targetKind: 'line',
    targetDomain: 'both',
    description:
      'Fire a piercing spectral bolt down a cardinal line, dealing 3 damage to every Air or Ground unit in its path.',
    upgradedDescription:
      'Fire a piercing spectral bolt down a cardinal line, dealing 4 damage to every unit and pushing the last hit 1 tile.',
    tags: ['damage', 'line', 'pierce'],
  },
  death_pact: {
    id: 'death_pact',
    name: 'Death Pact',
    apCost: 0,
    soulCost: 0,
    range: 4,
    targetKind: 'ally',
    targetDomain: 'both',
    description:
      'Sacrifice an allied minion to restore +2 Souls and heal the Necromancer for 1 HP.',
    upgradedDescription:
      'Sacrifice an allied minion to restore +3 Souls, heal 2 HP, and drop an Empowered corpse.',
    tags: ['souls', 'heal', 'sacrifice'],
  },
  risen_tide: {
    id: 'risen_tide',
    name: 'Risen Tide',
    apCost: 0,
    soulCost: 2,
    range: 5,
    targetKind: 'corpse',
    targetDomain: 'both',
    description:
      'Raise the targeted corpse and up to 1 adjacent corpse as Bone Vanguards simultaneously.',
    upgradedDescription:
      'Raise the targeted corpse and up to 2 nearby corpses as Bone Vanguards with +1 Shield.',
    tags: ['summon', 'corpse'],
  },
  grave_blink: {
    id: 'grave_blink',
    name: 'Grave Blink',
    apCost: 0,
    soulCost: 1,
    range: 5,
    targetKind: 'any_tile',
    targetDomain: 'both',
    description:
      'Teleport Necromancer to any empty tile or swap onto a Corpse (+1 Shield & +1 Soul on Corpse).',
    upgradedDescription:
      'Teleport Necromancer within range 7 to any empty tile or swap onto a Corpse (+1 Shield & +2 Souls on Corpse).',
    tags: ['mobility', 'teleport', 'souls'],
  },
  chain_of_gravity: {
    id: 'chain_of_gravity',
    name: 'Chain of Gravity',
    apCost: 0,
    soulCost: 1,
    range: 5,
    targetKind: 'any_tile',
    targetDomain: 'both',
    description: '3×3 gravity slam: 1 dmg to ground foes, 3 dmg + Grounded 2t to Airborne foes.',
    upgradedDescription:
      '3×3 gravity slam: +1 dmg (2 ground / 4 Airborne + Grounded 2t) and pulls affected foes 1 tile inward.',
    tags: ['damage', 'anti-air', 'control'],
  },
};
