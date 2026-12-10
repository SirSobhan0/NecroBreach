import type { BiomeDef, BiomeId } from '../engine/types.ts';

export const BIOMES: Record<BiomeId, BiomeDef> = {
  ash_crypts: {
    id: 'ash_crypts',
    name: 'The Ash Crypts',
    subtitle: 'Act I — Ossuaries of the Unforgiven',
    description:
      'Soot-choked sepulchres beneath the Siege Wall where splintered flagstones groan above bottomless bone-pits and rusted iron cages weep dried blood.',
    hazardTile: 'cracked',
    ambientNote: 'Cold funerary ash drifts across carved basalt; fractured slabs tremble over abyssal vaults.',
    palette: {
      floorTop: '#1d181b',
      floorSide: '#110d10',
      accent: '#c89b4b',
      fog: '#090709',
      skyTop: '#050406',
      skyBottom: '#140e11',
      chasm: '#040305',
      hazard: '#991b1b',
    },
  },
  sunken_reliquary: {
    id: 'sunken_reliquary',
    name: 'The Sunken Reliquary',
    subtitle: 'Act II — Drowned Charnel Nave',
    description:
      'A flooded undercroft of tarnished bronze caskets and weeping masonry, where stagnant blood-bile festers beside consecrated incense.',
    hazardTile: 'blight',
    ambientNote: 'Dark ichor laps against mossy plinths; sickly crimson mist clings to sunken tombstones.',
    palette: {
      floorTop: '#19171a',
      floorSide: '#0e0c0f',
      accent: '#a16207',
      fog: '#0a0709',
      skyTop: '#050406',
      skyBottom: '#160d10',
      chasm: '#040305',
      hazard: '#7f1d1d',
    },
  },
  radiant_cathedral: {
    id: 'radiant_cathedral',
    name: 'The Radiant Cathedral',
    subtitle: 'Act III — Sanctum of Scorched Gold',
    description:
      'The high penitential basilica of the Dawn Crusade. Blood-red stained glass casts merciless glare across gilded marble and roaring iron braziers.',
    hazardTile: 'brazier',
    ambientNote: 'Bronze bells toll above molten braziers; every shadow burns thin against consecrated stone.',
    palette: {
      floorTop: '#231b1d',
      floorSide: '#140e10',
      accent: '#d9a441',
      fog: '#0d0708',
      skyTop: '#070405',
      skyBottom: '#1d0d0f',
      chasm: '#050304',
      hazard: '#b91c1c',
    },
  },
};
