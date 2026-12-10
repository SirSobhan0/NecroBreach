import type { BiomeId, MapNode, MapNodeType, ZoneMap } from './types.ts';

function createLocalRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng: () => number, min: number, max: number): number {
  return Math.floor(rng() * (max - min + 1)) + min;
}

function shuffleInPlace<T>(rng: () => number, items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = items[i];
    items[i] = items[j];
    items[j] = tmp;
  }
  return items;
}

const ZONE_BIOMES: Record<0 | 1 | 2, BiomeId> = {
  0: 'ash_crypts',
  1: 'sunken_reliquary',
  2: 'radiant_cathedral',
};

const ENCOUNTER_TITLES: Record<BiomeId, Record<MapNodeType, string[]>> = {
  ash_crypts: {
    skirmish: [
      'Cinder Gatehouse',
      'Shattered Ossuary',
      'Ashen Nave',
      'Bone-Choked Gallery',
      'Hollowed Catacomb',
    ],
    elite: ['Shieldwall Bastion', 'The Iron Sepulchre', 'Crusader Vanguard'],
    event: ['Unmarked Reliquary', 'Whispering Alcove', 'Ashen Crossroads'],
    shop: ['Charon’s Peddler', 'Bonewright Stall'],
    shrine: ['Bleeding Shrine of Marrow', 'Ash-Caked Altar'],
    treasure: ['Chained Reliquary Chest', 'Sovereign’s Iron Coffer', 'Buried Casket'],
    altar: ['Penitent Blood Altar', 'Flagellant’s Stone', 'Ossuary Sacrificial Slab'],
    boss: ['Throne of the Reliquary Warden'],
  },
  sunken_reliquary: {
    skirmish: [
      'Flooded Cloister',
      'Weeping Undercroft',
      'Brine Catacomb',
      'Drowned Baptistery',
      'Ichor Cistern',
    ],
    elite: ['Purifier’s Vigil', 'Sunken Knight’s Lock', 'Choir of Miasma'],
    event: ['Misty Cistern', 'Drifting Relic', 'Sunken Chancel'],
    shop: ['Bog-Lantern Merchant', 'Alchemist’s Skiff'],
    shrine: ['Weeping Tarnished Font', 'Shrine of Still Blood'],
    treasure: ['Barnacled Reliquary Chest', 'Drowned Mitre Coffer', 'Silt-Bound Strongbox'],
    altar: ['Crimson Tide Altar', 'Drowned Penitent Slab', 'Charnel Basin'],
    boss: ['Sanctum of the Sunken Censer'],
  },
  radiant_cathedral: {
    skirmish: [
      'Sunlit Transept',
      'Gilded Choir',
      'Scorched Ambulatory',
      'Brazier Crossing',
      'Martyr’s Colonnade',
    ],
    elite: ['Templar Watchpost', 'Solar Bastion', 'Inquisitorial Tribunal'],
    event: ['Shattered Rose Window', 'High Reliquary', 'Silent Confessional'],
    shop: ['Heretic’s Vault', 'Fallen Quartermaster'],
    shrine: ['Inverted Sun Shrine', 'Bleeding Obsidian Lectern'],
    treasure: ['Gilded Reliquary Chest', 'Inquisitor’s Locked Vault', 'Cursed Treasury'],
    altar: ['Altar of Flayed Gold', 'Thorny Sanctuary Slab', 'Heresy’s Anvil'],
    boss: ['High Altar of Grand Inquisitor Solarius'],
  },
};

function pickTitle(
  rng: () => number,
  biomeId: BiomeId,
  type: MapNodeType,
  usedOffset: number,
): string {
  const pool = ENCOUNTER_TITLES[biomeId][type];
  const idx = (Math.floor(rng() * pool.length) + usedOffset) % pool.length;
  return pool[idx];
}

function assignLanes(rng: () => number, count: number): number[] {
  if (count === 1) return [2];
  const allLanes = shuffleInPlace(rng, [0, 1, 2, 3, 4, 5]);
  return allLanes.slice(0, count).sort((a, b) => a - b);
}

export function generateZoneMap(zoneIndex: 0 | 1 | 2, seed: number): ZoneMap {
  const rng = createLocalRng((seed ^ ((zoneIndex + 1) * 0x9e3779b9)) >>> 0);
  const biomeId = ZONE_BIOMES[zoneIndex];

  // 11-floor (row 0..10) x 5-6 lane Spire layout
  const rowCounts: number[] = [
    randInt(rng, 3, 4), // row 0: starting skirmishes
    randInt(rng, 4, 5), // row 1: mixed (no elite)
    randInt(rng, 4, 5), // row 2: mixed
    randInt(rng, 4, 5), // row 3: mixed
    randInt(rng, 4, 5), // row 4: mixed
    randInt(rng, 3, 4), // row 5: guaranteed Reliquary Chest (treasure)
    randInt(rng, 4, 5), // row 6: mixed
    randInt(rng, 4, 5), // row 7: mixed
    randInt(rng, 4, 5), // row 8: mixed
    randInt(rng, 3, 4), // row 9: guaranteed Bleeding Shrine (shrine)
    1,                  // row 10: single towering boss
  ];

  // Mixed rows: 1..4 (row 1 excludes elite) and 6..8
  const mixedSlots: Array<{ row: number; idx: number }> = [];
  for (const r of [1, 2, 3, 4, 6, 7, 8]) {
    for (let idx = 0; idx < rowCounts[r]; idx++) {
      mixedSlots.push({ row: r, idx });
    }
  }

  const slotTypeMap = new Map<string, MapNodeType>();
  const eliteEligible = shuffleInPlace(
    rng,
    mixedSlots.filter((s) => s.row >= 2),
  );
  const anyMixed = shuffleInPlace(rng, [...mixedSlots]);

  // Guarantee at least 1 elite in row 2+
  const guaranteedElite = eliteEligible[0];
  slotTypeMap.set(`${guaranteedElite.row}:${guaranteedElite.idx}`, 'elite');

  // Guarantee at least 1 event, shop, altar (treasure is row 5, shrine is row 9)
  const requiredRest: MapNodeType[] = ['event', 'shop', 'altar'];
  for (const req of requiredRest) {
    const slot = anyMixed.find((s) => !slotTypeMap.has(`${s.row}:${s.idx}`));
    if (slot) {
      slotTypeMap.set(`${slot.row}:${slot.idx}`, req);
    }
  }

  const row1Pool: MapNodeType[] = [
    'skirmish',
    'skirmish',
    'skirmish',
    'event',
    'event',
    'shop',
    'shrine',
    'altar',
  ];
  const latePool: MapNodeType[] = [
    'skirmish',
    'skirmish',
    'skirmish',
    'skirmish',
    'elite',
    'elite',
    'event',
    'event',
    'shop',
    'altar',
    'shrine',
  ];

  let shopCount = 1;
  let shrineCount = 0;
  let altarCount = 1;

  for (const slot of mixedSlots) {
    const key = `${slot.row}:${slot.idx}`;
    if (slotTypeMap.has(key)) continue;

    const pool = slot.row === 1 ? row1Pool : latePool;
    let picked = pool[randInt(rng, 0, pool.length - 1)];

    if (picked === 'shop' && shopCount >= 3) picked = 'skirmish';
    if (picked === 'shrine' && shrineCount >= 2) picked = 'event';
    if (picked === 'altar' && altarCount >= 3) picked = 'skirmish';

    if (picked === 'shop') shopCount++;
    if (picked === 'shrine') shrineCount++;
    if (picked === 'altar') altarCount++;

    slotTypeMap.set(key, picked);
  }

  const rows: MapNode[][] = [];
  for (let row = 0; row < 11; row++) {
    const count = rowCounts[row];
    const lanes = assignLanes(rng, count);
    const rowNodes: MapNode[] = [];

    for (let idx = 0; idx < count; idx++) {
      const col = lanes[idx];
      let type: MapNodeType;
      if (row === 0) {
        type = 'skirmish';
      } else if (row === 5) {
        type = 'treasure';
      } else if (row === 9) {
        type = 'shrine';
      } else if (row === 10) {
        type = 'boss';
      } else {
        type = slotTypeMap.get(`${row}:${idx}`) ?? 'skirmish';
      }

      rowNodes.push({
        id: `z${zoneIndex}_r${row}_c${col}`,
        row,
        col,
        type,
        biomeId,
        nextIds: [],
        completed: false,
        encounterTitle: pickTitle(rng, biomeId, type, row * 5 + idx),
      });
    }
    rows.push(rowNodes);
  }

  // Connect rows 0->1 .. 8->9 via monotone non-crossing walk from (0,0) to (nA-1, nB-1)
  for (let r = 0; r < 9; r++) {
    const curr = rows[r];
    const next = rows[r + 1];
    const nA = curr.length;
    const nB = next.length;

    let i = 0;
    let j = 0;
    const addEdge = (aIdx: number, bIdx: number) => {
      const targetId = next[bIdx].id;
      if (!curr[aIdx].nextIds.includes(targetId)) {
        curr[aIdx].nextIds.push(targetId);
      }
    };

    addEdge(0, 0);

    while (i < nA - 1 || j < nB - 1) {
      if (i === nA - 1) {
        j++;
      } else if (j === nB - 1) {
        i++;
      } else {
        const remA = nA - 1 - i;
        const remB = nB - 1 - j;
        const roll = rng();
        if (roll < 0.25) {
          i++;
          j++;
        } else if (roll < 0.25 + 0.75 * (remA / (remA + remB))) {
          i++;
        } else {
          j++;
        }
      }
      addEdge(i, j);
    }
  }

  // Row 9 connects to single Boss node in Row 10
  const bossId = rows[10][0].id;
  for (const node of rows[9]) {
    node.nextIds.push(bossId);
  }

  return {
    zoneIndex,
    biomeId,
    nodes: rows.flat(),
  };
}
