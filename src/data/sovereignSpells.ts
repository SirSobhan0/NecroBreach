import type { SovereignSpellDef, SovereignSpellId } from '../engine/types.ts';

export const SOVEREIGN_SPELLS: Record<SovereignSpellId, SovereignSpellDef> = {
  mass_resurrection: {
    id: 'mass_resurrection',
    name: 'Mass Resurrection',
    manaCost: 25,
    targetKind: 'global',
    description: 'Raise ALL corpses on the battlefield into shielded Bone Vanguards simultaneously.',
    accentColor: '#c084fc',
  },
  eclipse_of_ossuary: {
    id: 'eclipse_of_ossuary',
    name: 'Eclipse of the Ossuary',
    manaCost: 30,
    targetKind: 'global',
    description:
      'Deal 2 dmg to ALL enemies, Ground every Airborne foe (+Crash/Chasm drop), and inflict Weakened (-2) for 2 turns.',
    accentColor: '#a855f7',
  },
  cataclysm_of_marrow: {
    id: 'cataclysm_of_marrow',
    name: 'Cataclysm of Marrow',
    manaCost: 25,
    targetKind: 'global',
    description:
      'Detonate EVERY corpse on the battlefield simultaneously with +2 bonus damage and push shockwaves.',
    accentColor: '#ef4444',
  },
  awaken_bone_behemoth: {
    id: 'awaken_bone_behemoth',
    name: 'Awaken Bone Behemoth',
    manaCost: 35,
    targetKind: 'empty',
    description:
      'Summon an Empowered Tier-2 Ossuary Colossus onto any empty tile (no corpse needed) with full 3 AP.',
    accentColor: '#e5dcc8',
  },
  soul_tempest: {
    id: 'soul_tempest',
    name: 'Soul Tempest',
    manaCost: 20,
    targetKind: 'area_3x3',
    description: 'Blast a 3×3 area for 4 dmg (Air & Ground) and siphon +1 Soul per enemy hit.',
    accentColor: '#7dd3fc',
  },
  phylactery_aegis: {
    id: 'phylactery_aegis',
    name: 'Phylactery Aegis',
    manaCost: 20,
    targetKind: 'global',
    description:
      'Grant +1 Shield to your Necromancer, all allied minions, and all Soul Anchors, and heal +2 Necro HP.',
    accentColor: '#c89b4b',
  },
};
