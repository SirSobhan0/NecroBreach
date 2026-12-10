import type {
  BattleState,
  Coord,
  MinionBlueprintId,
  PlayerAction,
  PreviewDiff,
  UnitDelta,
} from './types.ts';
import {
  getConsumableDef,
  getMinionDef,
  getSovereignSpellDef,
  getSpellDef,
} from '../data/index.ts';
import {
  coordEq,
  getEffectiveMinionAbilityApCost,
  getEffectiveSovereignManaCost,
  getRaiseSoulCost,
  getReachableTileInfos,
  getTileAt,
  getUnitAt,
  getValidActionTargets,
  isFlanking,
  isUnitAirborne,
} from './board.ts';
import { applyAction } from './combat.ts';
import { computeLiveIntentTiles } from './intent.ts';

function emptyPreview(valid: boolean, reason?: string): PreviewDiff {
  return {
    valid,
    reason,
    affectedTiles: [],
    chainDetonationTiles: [],
    unitDeltas: [],
    anchorDeltas: [],
    soulDelta: 0,
    newCorpses: [],
    consumedCorpses: [],
    pushVectors: [],
    summaryLines: [],
  };
}

function dedupeCoords(coords: Coord[]): Coord[] {
  const seen = new Set<string>();
  const out: Coord[] = [];
  for (const c of coords) {
    const key = `${c.x},${c.y}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push({ ...c });
    }
  }
  return out;
}

function coordListsEqual(a: Coord[], b: Coord[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a.map((c) => `${c.x},${c.y}`));
  for (const c of b) {
    if (!setA.has(`${c.x},${c.y}`)) return false;
  }
  return true;
}

function validateAction(state: BattleState, action: PlayerAction): string | null {
  if (state.status !== 'playing') return 'Battle is already finished.';

  if (action.type === 'move') {
    const unit = state.units.find((u) => u.id === action.unitId);
    if (!unit || unit.hp <= 0 || unit.team !== 'player') return 'Invalid unit.';
    if (unit.defenseMode || unit.ap <= 0) return 'Unit has no AP left.';
    const info = getReachableTileInfos(state, unit).find((i) => coordEq(i.pos, action.dest));
    if (!info) {
      return 'Destination is not reachable with remaining AP.';
    }
    return null;
  }

  if (action.type === 'defense_mode') {
    const unit = state.units.find((u) => u.id === action.unitId);
    if (!unit || unit.hp <= 0 || unit.team !== 'player') return 'Invalid unit.';
    if (unit.defenseMode) return 'Already in Defense Mode.';
    if (unit.ap < 1) return 'Requires at least 1 AP.';
    return null;
  }

  if (action.type === 'cast_sovereign') {
    const necro = state.units.find((u) => u.kind === 'necromancer' && u.hp > 0);
    if (!necro) return 'Necromancer is incapacitated.';
    if (state.sovereignCastUsed) return 'Only 1 Sovereign Spell per turn.';
    const def = getSovereignSpellDef(action.spellId);
    const effMana = getEffectiveSovereignManaCost(state, action.spellId);
    if (state.mana < effMana) return `Requires ${effMana} Mana.`;
    if (def.targetKind !== 'global') {
      if (!action.target) return 'Select a target.';
      const valid = getValidActionTargets(state, { kind: 'sovereign', spellId: action.spellId });
      if (!valid.some((c) => coordEq(c, action.target!))) {
        return 'Target is invalid.';
      }
    }
    return null;
  }

  if (action.type === 'minion_ability') {
    const unit = state.units.find((u) => u.id === action.unitId);
    if (!unit || unit.hp <= 0 || unit.team !== 'player') return 'Invalid minion.';
    if (unit.defenseMode) return 'In Defense Mode.';
    const activeId = action.abilityId ?? unit.abilityId;
    const apCost = getEffectiveMinionAbilityApCost(
      state,
      unit.defId as MinionBlueprintId,
      activeId
    );
    if (unit.ap < apCost) return `Requires ${apCost} AP.`;
    const valid = getValidActionTargets(state, {
      kind: 'minion_ability',
      unitId: action.unitId,
      abilityId: activeId,
    });
    if (!valid.some((c) => coordEq(c, action.target))) {
      const bp = getMinionDef(unit.defId as MinionBlueprintId);
      const abilityMeta = bp.abilities?.find((a) => a.id === activeId);
      const targetUnit = getUnitAt(state, action.target);
      if (abilityMeta?.targetDomain === 'ground' && targetUnit && isUnitAirborne(targetUnit)) {
        return 'Airborne — needs Ranged or Anti-Air';
      }
      return 'Target out of range or invalid.';
    }
    return null;
  }

  if (action.type === 'use_consumable') {
    const necro = state.units.find((u) => u.kind === 'necromancer' && u.hp > 0);
    if (!necro) return 'Necromancer is incapacitated.';
    if (
      action.slotIndex < 0 ||
      action.slotIndex >= state.consumables.length ||
      state.consumables[action.slotIndex] !== action.consumableId
    ) {
      return 'Consumable is no longer in satchel.';
    }
    const def = getConsumableDef(action.consumableId);
    if (def.targetKind !== 'self') {
      if (!action.target) return 'Select a target.';
      const valid = getValidActionTargets(state, {
        kind: 'consumable',
        consumableId: action.consumableId,
      });
      if (!valid.some((c) => coordEq(c, action.target!))) {
        return 'Target out of range or invalid.';
      }
    }
    return null;
  }

  // cast_spell
  const necro = state.units.find((u) => u.kind === 'necromancer' && u.hp > 0);
  if (!necro) return 'Necromancer is incapacitated.';
  if (necro.defenseMode) return 'Necromancer is in Defense Mode.';

  const spell = getSpellDef(action.spellId);
  let cost = spell.soulCost;
  if (action.spellId === 'raise_dead') {
    cost = getRaiseSoulCost(state, action.minionBlueprintId ?? 'bone_vanguard');
  }
  if (state.souls < cost) {
    return `Requires ${cost} Soul${cost === 1 ? '' : 's'}.`;
  }

  const valid = getValidActionTargets(state, { kind: 'spell', spellId: action.spellId });
  if (!valid.some((c) => coordEq(c, action.target))) {
    const targetUnit = getUnitAt(state, action.target);
    if ((spell.targetDomain ?? 'both') === 'ground' && targetUnit && isUnitAirborne(targetUnit)) {
      return 'Airborne — needs Ranged or Anti-Air';
    }
    return 'Target out of range or invalid.';
  }

  if (spell.requiresSecondaryTarget) {
    if (!action.secondaryTarget) return 'Select a second target.';
    const valid2 = getValidActionTargets(state, {
      kind: 'spell',
      spellId: action.spellId,
      primaryTarget: action.target,
    });
    if (!valid2.some((c) => coordEq(c, action.secondaryTarget!))) {
      return 'Secondary target is invalid.';
    }
  }

  return null;
}

/**
 * Pure simulation of a PlayerAction returning exact PreviewDiff for HUD/canvas overlays.
 */
export function simulateActionPreview(
  state: BattleState,
  action: PlayerAction
): PreviewDiff {
  const err = validateAction(state, action);
  if (err) {
    const res = emptyPreview(false, err);
    if (err === 'Airborne — needs Ranged or Anti-Air') {
      res.summaryLines.push(err);
    }
    return res;
  }

  const { state: after, events } = applyAction(state, action);
  const summaryLines: string[] = [];

  if (action.type === 'move') {
    const mover = state.units.find((u) => u.id === action.unitId);
    const info = mover
      ? getReachableTileInfos(state, mover).find((i) => coordEq(i.pos, action.dest))
      : undefined;
    if (info) {
      summaryLines.push(`AP Cost: ${info.apCost} (${info.apRemaining} AP left)`);
    }
  } else if (action.type === 'minion_ability') {
    const unit = state.units.find((u) => u.id === action.unitId);
    if (unit) {
      const apCost = getEffectiveMinionAbilityApCost(
        state,
        unit.defId as MinionBlueprintId,
        action.abilityId ?? unit.abilityId
      );
      summaryLines.push(`AP Cost: ${apCost}`);
    }
  } else if (action.type === 'defense_mode') {
    summaryLines.push('DEFENSE MODE (+2 Armor, Push Immune)');
    if (state.unlockedSkills.includes('iron_vigil')) {
      summaryLines.push('Iron Vigil: +1 Shield');
    }
    if (state.unlockedSkills.includes('sov_shield_wall')) {
      summaryLines.push('Shield Wall: +1 Shield to adjacent allies');
    }
  } else if (action.type === 'cast_sovereign') {
    const sDef = getSovereignSpellDef(action.spellId);
    const effMana = getEffectiveSovereignManaCost(state, action.spellId);
    summaryLines.push(`Sovereign Spell: ${sDef.name} (0 AP)`);
    summaryLines.push(`-${effMana} Mana`);
  } else if (action.type === 'use_consumable') {
    const cDef = getConsumableDef(action.consumableId);
    summaryLines.push(`Consumable: ${cDef.name}`);
    if (action.consumableId === 'corpse_jar') {
      summaryLines.push('Drops Empowered Corpse');
    } else if (action.consumableId === 'chalice_wax') {
      summaryLines.push('Shields all living Soul Anchors');
      if (after.phylacteryIntegrity > state.phylacteryIntegrity) {
        summaryLines.push(
          `+${after.phylacteryIntegrity - state.phylacteryIntegrity} Phylactery Integrity`
        );
      }
    } else if (action.consumableId === 'reliquary_bell') {
      summaryLines.push('Refreshes Move & Action on allied minions');
    }
  }

  const affectedRaw: Coord[] = [];
  const chainRaw: Coord[] = [];

  for (const ev of events) {
    switch (ev.type) {
      case 'move':
        affectedRaw.push(ev.to);
        break;
      case 'leap':
        affectedRaw.push(ev.to);
        summaryLines.push('LEAP');
        break;
      case 'teleport':
        affectedRaw.push(ev.to);
        summaryLines.push('TELEPORT');
        break;
      case 'ground_slam':
        affectedRaw.push(ev.pos);
        summaryLines.push('GROUNDED (+1 Crash)');
        break;
      case 'defense_stance':
        affectedRaw.push(ev.pos);
        break;
      case 'sovereign_cast':
        if (ev.pos) affectedRaw.push(ev.pos);
        break;
      case 'attack':
        affectedRaw.push(ev.to);
        break;
      case 'projectile':
        affectedRaw.push(ev.to);
        break;
      case 'damage':
        affectedRaw.push(ev.pos);
        break;
      case 'push':
        affectedRaw.push(ev.to);
        break;
      case 'bump':
        affectedRaw.push(ev.pos);
        break;
      case 'chasm_fall':
        affectedRaw.push(ev.pos);
        break;
      case 'raise':
        affectedRaw.push(ev.pos);
        break;
      case 'harvest':
        affectedRaw.push(ev.pos);
        break;
      case 'status':
        affectedRaw.push(ev.pos);
        break;
      case 'detonate':
        if (ev.tiles) {
          affectedRaw.push(...ev.tiles);
          if (ev.chain) {
            chainRaw.push(...ev.tiles);
          }
        } else {
          affectedRaw.push(ev.pos);
          if (ev.chain) chainRaw.push(ev.pos);
        }
        break;
      default:
        break;
    }
  }

  const unitDeltas: UnitDelta[] = [];
  const pushVectors: PreviewDiff['pushVectors'] = [];

  for (const beforeUnit of state.units) {
    const afterUnit = after.units.find((u) => u.id === beforeUnit.id);
    const hpDelta = (afterUnit ? afterUnit.hp : 0) - beforeUnit.hp;
    const lethal = !afterUnit || afterUnit.hp <= 0;
    const moved =
      afterUnit && !coordEq(afterUnit.pos, beforeUnit.pos)
        ? { ...afterUnit.pos }
        : undefined;

    const bumpEv = events.find(
      (e) =>
        e.type === 'bump' &&
        (e.unitId === beforeUnit.id || e.otherUnitId === beforeUnit.id)
    );
    const chasmEv = events.find(
      (e) => e.type === 'chasm_fall' && e.unitId === beforeUnit.id
    );

    const beforeStatusTypes = new Set(beforeUnit.statuses.map((s) => s.type));
    const newStatuses = afterUnit
      ? afterUnit.statuses
          .filter((s) => !beforeStatusTypes.has(s.type))
          .map((s) => s.type)
      : [];

    let intentInterrupted = false;
    let intentRedirected = false;
    const intent = state.intents.find((i) => i.unitId === beforeUnit.id);

    if (intent && intent.affectedTiles.length > 0) {
      if (lethal) {
        intentInterrupted = true;
      } else if (afterUnit) {
        const liveTiles = computeLiveIntentTiles(after, afterUnit, intent);
        if (liveTiles.length === 0) {
          intentInterrupted = true;
        } else if (!coordListsEqual(liveTiles, intent.affectedTiles)) {
          intentRedirected = true;
          const hitsEnemy = liveTiles.some((c) => {
            const u = getUnitAt(after, c);
            return u && u.team === 'enemy' && u.id !== afterUnit.id;
          });
          summaryLines.push(
            hitsEnemy
              ? `Redirected ${beforeUnit.name}'s attack onto enemy!`
              : `Redirected ${beforeUnit.name}'s attack`
          );
        }
      }
    }

    if (
      hpDelta !== 0 ||
      lethal ||
      moved ||
      bumpEv ||
      chasmEv ||
      newStatuses.length > 0 ||
      intentInterrupted ||
      intentRedirected
    ) {
      unitDeltas.push({
        unitId: beforeUnit.id,
        hpDelta,
        lethal,
        newPos: moved,
        bumped: !!bumpEv,
        chasmKill: !!chasmEv,
        newStatuses: newStatuses.length > 0 ? newStatuses : undefined,
        intentInterrupted: intentInterrupted || undefined,
        intentRedirected: intentRedirected || undefined,
      });

      if (chasmEv) {
        const wasGrounded = events.some(
          (e) => e.type === 'ground_slam' && e.unitId === beforeUnit.id
        );
        summaryLines.push(
          wasGrounded
            ? `${beforeUnit.name}: CHASM PLUMMET (LETHAL)`
            : `${beforeUnit.name} falls into chasm (LETHAL)`
        );
      } else if (lethal && beforeUnit.team === 'enemy') {
        summaryLines.push(`${Math.abs(hpDelta)} dmg to ${beforeUnit.name} (LETHAL)`);
      } else if (hpDelta < 0) {
        const suffix = bumpEv ? ' (incl. bump)' : '';
        summaryLines.push(`${Math.abs(hpDelta)} dmg to ${beforeUnit.name}${suffix}`);
      } else if (hpDelta > 0) {
        summaryLines.push(`+${hpDelta} HP to ${beforeUnit.name}`);
      }

      if (intentInterrupted && beforeUnit.team === 'enemy') {
        summaryLines.push(`Interrupted ${beforeUnit.name}'s intent`);
      }
    }

    // Build push vector for pushed/chasm-fallen units
    const pushEv = events.find((e) => e.type === 'push' && e.unitId === beforeUnit.id);
    if (pushEv && pushEv.type === 'push') {
      pushVectors.push({
        from: { ...beforeUnit.pos },
        to: afterUnit ? { ...afterUnit.pos } : { ...pushEv.to },
        bumped: !!bumpEv,
        chasm: !!chasmEv,
      });
    } else if (bumpEv && bumpEv.type === 'bump' && bumpEv.unitId === beforeUnit.id) {
      pushVectors.push({
        from: { ...beforeUnit.pos },
        to: { ...bumpEv.pos },
        bumped: true,
        chasm: false,
      });
    }
  }

  // Anchor deltas
  const anchorDeltas: PreviewDiff['anchorDeltas'] = [];
  for (const beforeAnchor of state.anchors) {
    const afterAnchor = after.anchors.find((a) => a.id === beforeAnchor.id);
    const hpDelta = (afterAnchor ? afterAnchor.hp : 0) - beforeAnchor.hp;
    if (hpDelta !== 0) {
      anchorDeltas.push({ anchorId: beforeAnchor.id, hpDelta });
      summaryLines.push(`Soul Anchor takes ${Math.abs(hpDelta)} dmg`);
    }
  }

  // Corpse deltas
  const beforeCorpseIds = new Set(state.corpses.map((c) => c.id));
  const afterCorpseIds = new Set(after.corpses.map((c) => c.id));
  const newCorpses = after.corpses
    .filter((c) => !beforeCorpseIds.has(c.id))
    .map((c) => ({ ...c.pos }));
  const consumedCorpses = state.corpses
    .filter((c) => !afterCorpseIds.has(c.id))
    .map((c) => ({ ...c.pos }));

  const soulDelta = after.souls - state.souls;
  if (soulDelta !== 0) {
    summaryLines.push(soulDelta > 0 ? `+${soulDelta} Souls` : `${soulDelta} Souls`);
  }

  // Surface High Ground (+1) bonus when direct attack or targeted spell strikes a lower tile
  const directDamageSpells = new Set([
    'bone_spike',
    'blight_flask',
    'soul_hook',
    'wither_curse',
    'soul_lance',
    'bone_cage',
  ]);
  if (
    action.type === 'minion_ability' ||
    (action.type === 'cast_spell' && directDamageSpells.has(action.spellId))
  ) {
    let atkCoord: Coord | undefined;
    if (action.type === 'minion_ability') {
      const beforeAtk = state.units.find((u) => u.id === action.unitId);
      const afterAtk = after.units.find((u) => u.id === action.unitId);
      atkCoord =
        beforeAtk?.defId === 'plague_wraith'
          ? beforeAtk.pos
          : afterAtk?.pos ?? beforeAtk?.pos;
    } else if (action.spellId === 'bone_cage') {
      atkCoord = action.target;
    } else {
      atkCoord = state.units.find((u) => u.kind === 'necromancer' && u.hp > 0)?.pos;
    }

    const atkHeight = atkCoord ? getTileAt(state, atkCoord)?.height : undefined;
    if (atkHeight !== undefined) {
      const hitLowerTarget = unitDeltas.some((d) => {
        if (d.hpDelta >= 0) return false;
        const beforeTgt = state.units.find((u) => u.id === d.unitId);
        if (!beforeTgt || beforeTgt.team !== 'enemy') return false;
        const tgtHeight = getTileAt(state, beforeTgt.pos)?.height;
        return tgtHeight !== undefined && atkHeight > tgtHeight;
      });
      if (hitLowerTarget) {
        summaryLines.push('High Ground (+1)');
      }
    }

    if (atkCoord) {
      const flankHit = unitDeltas.some((d) => {
        if (d.hpDelta >= 0) return false;
        const beforeTgt = state.units.find((u) => u.id === d.unitId);
        if (!beforeTgt || beforeTgt.team !== 'enemy') return false;
        return isFlanking(state, atkCoord, beforeTgt);
      });
      if (flankHit) {
        const bonus = state.unlockedSkills.includes('flanking_cruelty') ? 2 : 1;
        summaryLines.push(`FLANK (+${bonus})`);
      }
    }
  }

  const chainCount = events.filter((e) => e.type === 'detonate' && e.chain).length;
  if (chainCount > 0) {
    summaryLines.push(`Chain detonation (${chainCount + 1} blasts)!`);
  }

  return {
    valid: true,
    affectedTiles: dedupeCoords(affectedRaw),
    chainDetonationTiles: dedupeCoords(chainRaw),
    unitDeltas,
    anchorDeltas,
    soulDelta,
    newCorpses,
    consumedCorpses,
    pushVectors,
    summaryLines,
  };
}
