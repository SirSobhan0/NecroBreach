import type { ShrineDef, ShrineTypeId } from '../engine/types.ts';

export const SHRINES: Record<ShrineTypeId, ShrineDef> = {
  bleeding_shrine: {
    id: 'bleeding_shrine',
    title: 'Bleeding Shrine of Binding',
    kicker: 'Forgotten Sanctuary',
    description:
      'An obsidian pietà weeps coagulated blood down fluted stone channels. Penitents once knelt here to stitch cracked phylacteries with crimson thread.',
    bannerImage: '/assets/scenes/scene_shrine_altar.jpg',
    accentColor: '#b91c1c',
  },
  ossuary_forge: {
    id: 'ossuary_forge',
    title: 'Ossuary Forge of Marrow',
    kicker: 'Charnel Foundry',
    description:
      'A cold iron brazier-anvil where ancient bonewrights tempered femur-plates and sealed volatile phials of preserved viscera.',
    bannerImage: '/assets/scenes/scene_treasure_boss.jpg',
    accentColor: '#c89b4b',
  },
  arcane_font: {
    id: 'arcane_font',
    title: 'Font of Eldritch Fervour',
    kicker: 'Amethyst Reliquary',
    description:
      'Suspended violet flame turns silently above a cracked silver basin, humming with Sovereign decrees banned since the First Purge.',
    bannerImage: '/assets/scenes/scene_shrine_altar.jpg',
    accentColor: '#a855f7',
  },
  penitent_reliquary: {
    id: 'penitent_reliquary',
    title: 'Penitent Reliquary',
    kicker: 'Sacred Ossuary',
    description:
      'Gilded iron cages hold the uncorrupted hands of fallen heretics, still offering relics and forgotten discipline to those who pay in blood or ash.',
    bannerImage: '/assets/scenes/scene_shop_event.jpg',
    accentColor: '#d97706',
  },
};

export function getShrineDef(id: ShrineTypeId): ShrineDef {
  const def = SHRINES[id];
  if (!def) {
    throw new Error(`Unknown ShrineTypeId: ${id}`);
  }
  return def;
}
