import type {
  AnimationEvent,
  BattleState,
  Coord,
  Direction,
  EnemyDef,
  EnemyIntent,
  TargetDomain,
  Unit,
} from './types.ts';
import { getEnemyDef } from '../data/index.ts';
import {
  BOARD_SIZE,
  CARDINAL_DIRS,
  coordEq,
  getAdjacentCoords,
  getAnchorAt,
  getDirection,
  getReachableTiles,
  getTileAt,
  getUnitAt,
  hasStatus,
  inBounds,
  isUnitAirborne,
  manhattan,
  matchesDomain,
  stepCoord,
} from './board.ts';

function isHazardTile(state: BattleState, pos: Coord, airborne: boolean): boolean {
  if (airborne) return false;
  const t = getTileAt(state, pos);
  if (!t) return true;
  return t.type === 'blight' || t.type === 'brazier' || t.type === 'chasm';
}

function raycastLine(
  state: BattleState,
  origin: Coord,
  dir: Direction,
  range: number,
  domain: TargetDomain = 'both'
): { tiles: Coord[]; hitPos?: Coord; hitKind?: 'unit' | 'anchor' | 'pillar' } {
  const tiles: Coord[] = [];
  for (let d = 1; d <= range; d++) {
    const c = stepCoord(origin, dir, d);
    if (!inBounds(c)) break;
    const tile = getTileAt(state, c);
    if (!tile || tile.type === 'pillar') {
      return { tiles, hitPos: c, hitKind: 'pillar' };
    }
    tiles.push(c);
    if (getAnchorAt(state, c)) {
      return { tiles, hitPos: c, hitKind: 'anchor' };
    }
    const u = getUnitAt(state, c);
    if (u && matchesDomain(u, domain)) {
      return { tiles, hitPos: c, hitKind: 'unit' };
    }
  }
  return { tiles };
}

function buildCrossTiles(center: Coord, exclude?: Coord): Coord[] {
  const out: Coord[] = [];
  for (let x = 0; x < BOARD_SIZE; x++) {
    const c = { x, y: center.y };
    if (exclude && coordEq(c, exclude)) continue;
    out.push(c);
  }
  for (let y = 0; y < BOARD_SIZE; y++) {
    if (y === center.y) continue;
    const c = { x: center.x, y };
    if (exclude && coordEq(c, exclude)) continue;
    out.push(c);
  }
  return out;
}

/**
 * Recomputes the effective tiles an intent hits given the enemy's live position & facing.
 * Used by both resolveEnemyPhase and simulateActionPreview so pushed/swapped enemies
 * redirect their melee/line/charge/self-aoe attacks!
 */
export function computeLiveIntentTiles(
  state: BattleState,
  enemy: Unit,
  intent: EnemyIntent
): Coord[] {
  if (enemy.hp <= 0) return [];
  const def = getEnemyDef(enemy.defId);

  switch (intent.kind) {
    case 'melee': {
      if (intent.affectedTiles.length === 0) return [];
      const front = stepCoord(enemy.pos, enemy.facing, 1);
      return inBounds(front) ? [front] : [];
    }
    case 'line':
    case 'charge': {
      const domain: TargetDomain = def.targetDomain ?? 'both';
      const ray = raycastLine(state, enemy.pos, enemy.facing, Math.max(1, def.range), domain);
      return ray.tiles;
    }
    case 'aoe': {
      if (def.range <= 1) {
        return getAdjacentCoords(enemy.pos);
      }
      return intent.affectedTiles.filter(inBounds);
    }
    case 'boss_beam': {
      // Cross beam stays anchored to targetPos, excluding enemy's own tile
      return buildCrossTiles(intent.targetPos, enemy.pos);
    }
    case 'lob':
    case 'burn_corpse':
    case 'buff':
    case 'summon':
    default:
      return intent.affectedTiles.filter(inBounds);
  }
}

function collectPlayerTargets(
  state: BattleState,
  domain: TargetDomain = 'both'
): Array<{ pos: Coord; weight: number; kind: 'unit' | 'anchor' }> {
  const targets: Array<{ pos: Coord; weight: number; kind: 'unit' | 'anchor' }> = [];
  for (const u of state.units) {
    if (u.hp <= 0 || u.team !== 'player') continue;
    if (!matchesDomain(u, domain)) continue;
    const weight = u.kind === 'necromancer' ? 12 : u.kind === 'minion' ? 10 : 7;
    targets.push({ pos: u.pos, weight, kind: 'unit' });
  }
  if (domain !== 'air') {
    for (const a of state.anchors) {
      if (a.hp <= 0) continue;
      targets.push({ pos: a.pos, weight: 11, kind: 'anchor' });
    }
  }
  return targets;
}

function chooseBestMoveAndTarget(
  state: BattleState,
  enemy: Unit,
  def: EnemyDef
): {
  dest: Coord;
  facing: Direction;
  intentKind: EnemyIntent['kind'];
  targetPos: Coord;
  affectedTiles: Coord[];
  label: string;
  targetsCorpse?: boolean;
  summonsEnemyId?: string;
} {
  const candidates: Coord[] = [enemy.pos, ...getReachableTiles(state, enemy)];
  const airborne = isUnitAirborne(enemy);
  const domain: TargetDomain = def.targetDomain ?? (def.intentKind === 'melee' ? 'ground' : 'both');
  const playerTargets = collectPlayerTargets(state, domain);

  // 1. Boss Grand Inquisitor Phase 2 -> dual crossing boss_beam
  if (enemy.defId === 'boss_grand_inquisitor' && enemy.bossPhase === 2) {
    const necro = state.units.find((u) => u.kind === 'necromancer' && u.hp > 0);
    const fallbackAnchor = state.anchors.find((a) => a.hp > 0);
    const focus = necro?.pos ?? fallbackAnchor?.pos ?? { x: 4, y: 6 };
    // Stay safe or step slightly closer
    let bestPos = enemy.pos;
    let bestScore = -Infinity;
    for (const c of candidates) {
      let score = isHazardTile(state, c, airborne) ? -50 : 0;
      if (c.x !== focus.x && c.y !== focus.y) score += 5;
      score -= Math.abs(manhattan(c, focus) - 3) * 0.5;
      if (score > bestScore) {
        bestScore = score;
        bestPos = c;
      }
    }
    return {
      dest: bestPos,
      facing: getDirection(bestPos, focus),
      intentKind: 'boss_beam',
      targetPos: { ...focus },
      affectedTiles: buildCrossTiles(focus, bestPos),
      label: 'Radiant Cross-Beam',
    };
  }

  // 2. Purifier / burn_corpse priority
  if ((def.targetsCorpse || def.intentKind === 'burn_corpse') && state.corpses.length > 0) {
    let bestPos = enemy.pos;
    let bestCorpse = state.corpses[0]!;
    let bestScore = -Infinity;
    const range = Math.max(1, def.range);

    for (const c of candidates) {
      for (const corpse of state.corpses) {
        const d = manhattan(c, corpse.pos);
        let score = 0;
        if (d <= range && d > 0) {
          score += 100 - d;
        } else {
          score -= d * 5;
        }
        if (corpse.empowered) score += 10;
        if (isHazardTile(state, c, airborne)) score -= 25;
        if (score > bestScore) {
          bestScore = score;
          bestPos = c;
          bestCorpse = corpse;
        }
      }
    }

    const distToCorpse = manhattan(bestPos, bestCorpse.pos);
    if (distToCorpse <= range) {
      return {
        dest: bestPos,
        facing: getDirection(bestPos, bestCorpse.pos),
        intentKind: 'burn_corpse',
        targetPos: { ...bestCorpse.pos },
        affectedTiles: [{ ...bestCorpse.pos }],
        label: 'Purify Corpse',
        targetsCorpse: true,
      };
    }
    // Even if couldn't reach corpse this turn, moved toward it; fall through if adjacent to player
  }

  // 3. Summon intent (e.g. Abbot / Summoner)
  if (def.intentKind === 'summon') {
    const enemyCount = state.units.filter((u) => u.team === 'enemy' && u.hp > 0).length;
    if (enemyCount + state.rifts.length < 7) {
      // Pick an empty tile in y = 2..6, x = 1..7
      let spawnTile: Coord | null = null;
      let bestDist = Infinity;
      for (let y = 2; y <= 6; y++) {
        for (let x = 1; x <= 7; x++) {
          const c = { x, y };
          const t = getTileAt(state, c);
          if (!t || t.type === 'pillar' || t.type === 'chasm') continue;
          if (getUnitAt(state, c) || getAnchorAt(state, c)) continue;
          if (state.rifts.some((r) => coordEq(r.pos, c))) continue;
          const d = manhattan(enemy.pos, c);
          if (d < bestDist && d >= 1) {
            bestDist = d;
            spawnTile = c;
          }
        }
      }
      if (spawnTile) {
        return {
          dest: enemy.pos,
          facing: getDirection(enemy.pos, spawnTile),
          intentKind: 'summon',
          targetPos: spawnTile,
          affectedTiles: [spawnTile],
          label: 'Open Spawn Rift',
          summonsEnemyId: def.summonsEnemyId ?? 'footman',
        };
      }
    }
  }

  // 4. Buff intent (e.g. Choir Cantor)
  if (def.intentKind === 'buff') {
    const allies = state.units.filter(
      (u) => u.team === 'enemy' && u.hp > 0 && u.id !== enemy.id
    );
    if (allies.length > 0) {
      let bestPos = enemy.pos;
      let bestAlly = allies[0]!;
      let bestScore = -Infinity;
      const range = Math.max(2, def.range);
      for (const c of candidates) {
        for (const ally of allies) {
          const d = manhattan(c, ally.pos);
          let score = d <= range ? 60 - d : -d * 3;
          if (isHazardTile(state, c, airborne)) score -= 25;
          if (score > bestScore) {
            bestScore = score;
            bestPos = c;
            bestAlly = ally;
          }
        }
      }
      if (manhattan(bestPos, bestAlly.pos) <= range) {
        return {
          dest: bestPos,
          facing: getDirection(bestPos, bestAlly.pos),
          intentKind: 'buff',
          targetPos: { ...bestAlly.pos },
          affectedTiles: [{ ...bestAlly.pos }],
          label: 'Hymn of Zeal',
        };
      }
    }
  }

  // 5. Line / Charge intent
  if (def.intentKind === 'line' || def.intentKind === 'charge') {
    const range = Math.max(2, def.range);
    let bestPos = enemy.pos;
    let bestDir: Direction = enemy.facing;
    let bestTiles: Coord[] = [];
    let bestTargetPos: Coord | null = null;
    let bestScore = -Infinity;

    for (const c of candidates) {
      for (const dir of CARDINAL_DIRS) {
        const tempState: BattleState = {
          ...state,
          units: state.units.map((u) => (u.id === enemy.id ? { ...u, pos: c } : u)),
        };
        const ray = raycastLine(tempState, c, dir, range, domain);
        const tileH = getTileAt(state, c)?.height ?? 1;
        let score = (isHazardTile(state, c, airborne) ? -30 : 0) + (tileH >= 2 ? 6 : 0);

        if (ray.hitPos && (ray.hitKind === 'unit' || ray.hitKind === 'anchor')) {
          const hitUnit = getUnitAt(tempState, ray.hitPos);
          const hitAnchor = getAnchorAt(tempState, ray.hitPos);
          if (hitAnchor) {
            score += 90 - manhattan(c, ray.hitPos);
          } else if (hitUnit && hitUnit.team === 'player' && matchesDomain(hitUnit, domain)) {
            score += (hitUnit.kind === 'necromancer' ? 100 : 80) - manhattan(c, ray.hitPos);
          } else if (hitUnit && hitUnit.team === 'enemy') {
            score -= 40;
          }
        } else {
          // Move closer to nearest player target
          let minD = Infinity;
          for (const t of playerTargets) {
            const d = manhattan(c, t.pos);
            if (d < minD) minD = d;
          }
          score -= minD * 4;
        }

        if (score > bestScore) {
          bestScore = score;
          bestPos = c;
          bestDir = dir;
          bestTiles = ray.tiles;
          bestTargetPos = ray.hitPos ?? ray.tiles[ray.tiles.length - 1] ?? stepCoord(c, dir, 1);
        }
      }
    }

    // Only telegraph line attack if it actually hits a player unit/anchor or has clear line toward one
    const hasHit = bestTiles.some((t) => {
      const u = getUnitAt(state, t);
      const a = getAnchorAt(state, t);
      return (u && u.team === 'player' && matchesDomain(u, domain)) || !!a;
    });

    return {
      dest: bestPos,
      facing: bestDir,
      intentKind: def.intentKind,
      targetPos: bestTargetPos ?? stepCoord(bestPos, bestDir, 1),
      affectedTiles: hasHit ? bestTiles : [],
      label: hasHit
        ? def.intentKind === 'charge'
          ? 'Crusade Charge'
          : 'Bolt Volley'
        : 'Advancing',
    };
  }

  // 6. Lob intent
  if (def.intentKind === 'lob') {
    const range = Math.max(2, def.range);
    let bestPos = enemy.pos;
    let bestTarget = playerTargets[0]?.pos ?? enemy.pos;
    let bestScore = -Infinity;

    for (const c of candidates) {
      for (const t of playerTargets) {
        const d = manhattan(c, t.pos);
        const tileH = getTileAt(state, c)?.height ?? 1;
        let score = (d <= range && d >= 1 ? 80 + t.weight - d : -d * 4) + (tileH >= 2 ? 6 : 0);
        if (isHazardTile(state, c, airborne)) score -= 25;
        if (score > bestScore) {
          bestScore = score;
          bestPos = c;
          bestTarget = t.pos;
        }
      }
    }

    const inRange = manhattan(bestPos, bestTarget) <= range;
    const affected = inRange
      ? def.isBoss
        ? [bestTarget, ...getAdjacentCoords(bestTarget)]
        : [bestTarget]
      : [];

    return {
      dest: bestPos,
      facing: getDirection(bestPos, bestTarget),
      intentKind: 'lob',
      targetPos: { ...bestTarget },
      affectedTiles: affected,
      label: inRange ? 'Solar Mortar' : 'Repositioning',
    };
  }

  // 7. AoE intent
  if (def.intentKind === 'aoe') {
    let bestPos = enemy.pos;
    let bestScore = -Infinity;
    let focus = playerTargets[0]?.pos ?? enemy.pos;

    for (const c of candidates) {
      let score = isHazardTile(state, c, airborne) ? -25 : 0;
      const adj = getAdjacentCoords(c);
      let hits = 0;
      for (const a of adj) {
        const u = getUnitAt(state, a);
        const anch = getAnchorAt(state, a);
        if ((u && u.team === 'player' && matchesDomain(u, domain)) || anch) {
          hits++;
          score += 50;
          focus = a;
        }
      }
      if (hits === 0) {
        let minD = Infinity;
        for (const t of playerTargets) {
          const d = manhattan(c, t.pos);
          if (d < minD) minD = d;
        }
        score -= minD * 5;
      }
      if (score > bestScore) {
        bestScore = score;
        bestPos = c;
      }
    }

    const adj = getAdjacentCoords(bestPos);
    const hasAdjacentTarget = adj.some((a) => {
      const u = getUnitAt(state, a);
      return (u && u.team === 'player' && matchesDomain(u, domain)) || !!getAnchorAt(state, a);
    });

    return {
      dest: bestPos,
      facing: getDirection(bestPos, focus),
      intentKind: 'aoe',
      targetPos: { ...bestPos },
      affectedTiles: hasAdjacentTarget ? adj : [],
      label: hasAdjacentTarget ? 'Sweeping Cleave' : 'Advancing',
    };
  }

  // 8. Default Melee intent (or fallback when purifier had no corpses)
  let bestPos = enemy.pos;
  let bestTarget: Coord | null = null;
  let bestScore = -Infinity;

  for (const c of candidates) {
    let score = isHazardTile(state, c, airborne) ? -25 : 0;
    let localBestTarget: Coord | null = null;
    let localTargetScore = -Infinity;

    for (const t of playerTargets) {
      const d = manhattan(c, t.pos);
      const tScore = d === 1 ? 100 + t.weight : -d * 6 + t.weight * 0.2;
      if (tScore > localTargetScore) {
        localTargetScore = tScore;
        localBestTarget = t.pos;
      }
    }

    score += localTargetScore;
    if (score > bestScore) {
      bestScore = score;
      bestPos = c;
      bestTarget = localBestTarget;
    }
  }

  if (bestTarget && manhattan(bestPos, bestTarget) === 1) {
    const dir = getDirection(bestPos, bestTarget);
    return {
      dest: bestPos,
      facing: dir,
      intentKind: 'melee',
      targetPos: { ...bestTarget },
      affectedTiles: [stepCoord(bestPos, dir, 1)],
      label: def.pushDistance > 0 ? 'Shield Bash' : 'Strike',
    };
  }

  const moveFacing = bestTarget ? getDirection(bestPos, bestTarget) : enemy.facing;
  return {
    dest: bestPos,
    facing: moveFacing,
    intentKind: 'melee',
    targetPos: bestTarget ?? stepCoord(bestPos, moveFacing, 1),
    affectedTiles: [],
    label: 'Advancing',
  };
}

/**
 * Moves enemies within their moveRange and locks sequential EnemyIntents (1..N).
 */
export function computeEnemyIntents(
  state: BattleState,
  _rng: () => number
): { units: Unit[]; intents: EnemyIntent[]; events: AnimationEvent[] } {
  const units = state.units.map((u) => ({
    ...u,
    pos: { ...u.pos },
    statuses: u.statuses.map((s) => ({ ...s })),
  }));
  const events: AnimationEvent[] = [];
  const intents: EnemyIntent[] = [];

  const enemies = units.filter((u) => u.team === 'enemy' && u.hp > 0);
  // Deterministic ordering: front-line first, then left-to-right
  enemies.sort((a, b) => b.pos.y - a.pos.y || a.pos.x - b.pos.x);

  let orderIndex = 1;
  for (const enemy of enemies) {
    const def = getEnemyDef(enemy.defId);

    // Ensure Boss Phase 2 transition if <= 50% HP
    if (
      enemy.defId === 'boss_grand_inquisitor' &&
      enemy.hp <= Math.floor(enemy.maxHp / 2) &&
      enemy.bossPhase !== 2
    ) {
      enemy.bossPhase = 2;
      events.push({
        type: 'boss_phase',
        unitId: enemy.id,
        pos: { ...enemy.pos },
        phase: 2,
        label: 'Radiant Wrath',
      });
    }

    const tempState: BattleState = { ...state, units };
    const plan = chooseBestMoveAndTarget(tempState, enemy, def);

    if (!coordEq(enemy.pos, plan.dest) && !hasStatus(enemy, 'rooted')) {
      const from = { ...enemy.pos };
      enemy.pos = { ...plan.dest };
      events.push({
        type: 'move',
        unitId: enemy.id,
        from,
        to: { ...plan.dest },
      });
    }

    enemy.facing = plan.facing;

    intents.push({
      unitId: enemy.id,
      orderIndex: orderIndex++,
      kind: plan.intentKind,
      label: plan.label,
      targetPos: plan.targetPos,
      affectedTiles: plan.affectedTiles,
      damage: def.baseDamage,
      pushDir: def.pushDistance > 0 ? plan.facing : undefined,
      pushDistance: def.pushDistance > 0 ? def.pushDistance : undefined,
      pull: def.pull || undefined,
      createsTile: def.createsTile,
      targetsCorpse: plan.targetsCorpse,
      summonsEnemyId: plan.summonsEnemyId,
    });
  }

  return { units, intents, events };
}
