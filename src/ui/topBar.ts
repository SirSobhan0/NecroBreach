import type { SoundEngine } from '../audio/synth.ts';
import { getAspectDef, getBiomeDef, getConsumableDef, getRelicDef } from '../data/index.ts';
import type { ConsumableId, RunState } from '../engine/types.ts';
import type { CodexTab } from './codexModal.ts';

const ACT_NUMERALS = ['I', 'II', 'III'] as const;

export function getConsumableSvg(id: ConsumableId, size = 16): string {
  switch (id) {
    case 'ectoplasm_phial':
      return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M9 3h6M10 3v4l-4 7a4 4 0 0 0 3.5 6h5A4 4 0 0 0 18 14l-4-7V3"/><path d="M8.5 14.5h7"/></svg>`;
    case 'coagulated_blood':
      return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3c3.5 4.5 6 7.5 6 11a6 6 0 1 1-12 0c0-3.5 2.5-6.5 6-11z"/></svg>`;
    case 'bone_dust_grenade':
      return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="14" r="6"/><path d="M12 8V5l3-2M9 5h4"/></svg>`;
    case 'corpse_jar':
      return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="7" y="6" width="10" height="14" rx="2"/><path d="M9 3h6v3H9z"/><circle cx="10.5" cy="12" r="1" fill="currentColor"/><circle cx="13.5" cy="12" r="1" fill="currentColor"/></svg>`;
    case 'soul_blight_censer':
      return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3v4M7 11h10l-2 8H9l-2-8z"/><path d="M8 7h8"/></svg>`;
    case 'chalice_wax':
      return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 5h12v4a6 6 0 0 1-12 0V5z"/><path d="M12 15v5M8 20h8"/></svg>`;
    case 'volatile_ichor':
      return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M10 3h4v4l5 9a3 3 0 0 1-2.6 4.5H7.6A3 3 0 0 1 5 16l5-9V3z"/><path d="M12 12v4M10 14h4"/></svg>`;
    case 'reliquary_bell':
      return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M18 16H6l1.5-7a4.5 4.5 0 0 1 9 0L18 16z"/><path d="M12 3v2M10 19a2 2 0 0 0 4 0"/></svg>`;
  }
}

export function createConsumableBeltElement(opts: {
  consumables: ConsumableId[];
  maxConsumables: number;
  sound: SoundEngine;
  inDock?: boolean;
  activeConsumableSlot?: number | null;
  onUseConsumable?: (slotIndex: number, consumableId: ConsumableId) => void;
  onDiscardConsumable?: (slotIndex: number) => void;
  onHoverConsumable?: (consumableId: ConsumableId | null) => void;
}): HTMLElement {
  const {
    consumables,
    maxConsumables,
    sound,
    inDock = false,
    activeConsumableSlot = null,
    onUseConsumable,
    onDiscardConsumable,
    onHoverConsumable,
  } = opts;

  const belt = document.createElement('div');
  belt.className = `consumable-belt${inDock ? ' is-dock-belt' : ''}`;

  for (let i = 0; i < maxConsumables; i++) {
    const cid = consumables[i];
    if (!cid) {
      const empty = document.createElement('div');
      empty.className = 'consumable-slot is-empty';
      empty.title = 'Empty Satchel Slot';
      empty.innerHTML = `<span style="font-size:0.65rem; color:var(--ink-dim);">·</span>`;
      belt.appendChild(empty);
      continue;
    }

    const def = getConsumableDef(cid);
    const slotBtn = document.createElement('button');
    slotBtn.type = 'button';
    slotBtn.className = `consumable-slot${activeConsumableSlot === i ? ' is-active' : ''}`;
    slotBtn.style.color = def.accentColor;

    const iconSize = inDock ? 19 : 15;
    if (inDock) {
      slotBtn.innerHTML = `
        ${getConsumableSvg(cid, iconSize)}
        <div class="sigil-tooltip">
          <div class="sigil-tooltip-title" style="color:${def.accentColor};">${def.name}</div>
          <div class="sigil-tooltip-meta">
            <span class="badge badge-soul">Free Action</span>
            <span class="badge">${def.targetKind.replace('_', ' ')}</span>
            ${def.range > 0 ? `<span class="badge">Rng ${def.range}</span>` : ''}
          </div>
          <div class="sigil-tooltip-desc">${def.description}</div>
        </div>
      `;
    } else {
      slotBtn.title = `${def.name} — ${def.description}`;
      slotBtn.innerHTML = getConsumableSvg(cid, iconSize);
    }

    if (onUseConsumable) {
      slotBtn.addEventListener('mouseenter', () => {
        sound.playHover();
        onHoverConsumable?.(cid);
      });
      slotBtn.addEventListener('mouseleave', () => {
        onHoverConsumable?.(null);
      });
      slotBtn.addEventListener('click', () => {
        onHoverConsumable?.(null);
        sound.playClick();
        onUseConsumable(i, cid);
      });
    }

    if (onDiscardConsumable) {
      const disc = document.createElement('span');
      disc.className = 'consumable-discard';
      disc.textContent = '×';
      disc.title = `Discard ${def.name}`;
      disc.addEventListener('click', (ev) => {
        ev.stopPropagation();
        sound.playClick();
        onDiscardConsumable(i);
      });
      slotBtn.appendChild(disc);
    }

    belt.appendChild(slotBtn);
  }

  return belt;
}

export function createSpireTopBar(opts: {
  run: RunState;
  sound: SoundEngine;
  inBattle?: boolean;
  liveNecroHp?: { hp: number; maxHp: number };
  livePhylactery?: { current: number; max: number };
  liveMana?: { mana: number; maxMana: number };
  liveConsumables?: ConsumableId[];
  activeConsumableSlot?: number | null;
  speedMultiplier?: 1 | 2;
  onToggleSpeed?: () => void;
  onUseConsumable?: (slotIndex: number, consumableId: ConsumableId) => void;
  onDiscardConsumable?: (slotIndex: number) => void;
  onOpenSkills?: () => void;
  onOpenCodex: (tab?: CodexTab) => void;
  onAbandonRun?: () => void;
  onAudioChanged?: () => void;
}): HTMLElement {
  const {
    run,
    sound,
    inBattle = false,
    liveNecroHp,
    livePhylactery,
    liveMana,
    liveConsumables,
    activeConsumableSlot = null,
    speedMultiplier = 1,
    onToggleSpeed,
    onUseConsumable,
    onDiscardConsumable,
    onOpenSkills,
    onOpenCodex,
    onAbandonRun,
    onAudioChanged,
  } = opts;

  const aspect = getAspectDef(run.aspectId);
  const biome = getBiomeDef(run.zones[run.zoneIndex].biomeId);
  const actRoman = ACT_NUMERALS[run.zoneIndex] ?? 'I';
  const floorInZone = run.floor > 0 ? ((run.floor - 1) % 11) + 1 : 0;

  const phylCurr = livePhylactery?.current ?? run.phylacteryIntegrity;
  const phylMax = livePhylactery?.max ?? run.maxPhylacteryIntegrity;
  const manaCurr = liveMana?.mana ?? run.mana;
  const manaMax = liveMana?.maxMana ?? run.maxMana;
  const necroHpText = liveNecroHp ? `${liveNecroHp.hp}/${liveNecroHp.maxHp}` : `${run.necromancerMaxHp}`;
  const beltItems = liveConsumables ?? run.consumables ?? [];
  const maxSlots = run.maxConsumables ?? 3;

  let confirmAbandon = false;

  const bar = document.createElement('header');
  bar.className = 'spire-topbar';

  const render = () => {
    bar.innerHTML = '';

    const left = document.createElement('div');
    left.className = 'spire-topbar-group is-left';

    const actItem = document.createElement('div');
    actItem.className = 'spire-stat-item is-zone-item';
    actItem.innerHTML = `
      <span class="badge badge-gold">Act ${actRoman} · ${floorInZone > 0 ? `Fl ${floorInZone}/11` : 'Gate'}</span>
      <strong class="font-display topbar-zone-name" title="${biome.name} (${aspect.name})">${biome.name}</strong>
    `;

    const phylItem = document.createElement('div');
    phylItem.className = 'spire-stat-item';
    phylItem.title = 'Blood-Chalice Phylactery Integrity — Shatters at 0';
    const pipsHtml = Array.from({ length: phylMax }, (_, i) => {
      return `<span class="pip${i < phylCurr ? ' is-filled-blood' : ''}"></span>`;
    }).join('');
    phylItem.innerHTML = `
      <span class="spire-label">Chalice</span>
      <span class="pip-row">${pipsHtml}</span>
      <span class="spire-val text-crimson">${phylCurr}/${phylMax}</span>
    `;

    const hpEssenceItem = document.createElement('div');
    hpEssenceItem.className = 'spire-stat-item';
    hpEssenceItem.innerHTML = `
      <span class="spire-label">HP</span>
      <span class="spire-val text-ivory">${necroHpText}</span>
      <span class="spire-label" style="margin-left:0.24rem;">Mana</span>
      <span class="spire-val text-mana">${manaCurr}/${manaMax}</span>
      <span class="spire-label" style="margin-left:0.24rem;">Essence</span>
      <span class="spire-val text-gold">${run.essence}</span>
    `;

    left.append(actItem, phylItem, hpEssenceItem);

    if (!inBattle) {
      left.appendChild(
        createConsumableBeltElement({
          consumables: beltItems,
          maxConsumables: maxSlots,
          sound,
          inDock: false,
          activeConsumableSlot,
          onUseConsumable,
          onDiscardConsumable,
        }),
      );
    }

    const relicTray = document.createElement('div');
    relicTray.className = 'spire-relic-tray';
    for (const relicId of run.relicIds) {
      const relic = getRelicDef(relicId);
      const chip = document.createElement('span');
      chip.className = 'relic-chip';
      chip.textContent = relic.name;
      chip.title = `${relic.name} (${relic.rarity}): ${relic.description}`;
      relicTray.appendChild(chip);
    }

    left.appendChild(relicTray);

    const right = document.createElement('div');
    right.className = 'spire-topbar-group is-right';

    if (onOpenSkills) {
      const skillsBtn = document.createElement('button');
      skillsBtn.type = 'button';
      skillsBtn.className = `btn btn-sm btn-ghost${run.skillPoints > 0 ? ' sp-pulse' : ''}`;
      skillsBtn.textContent = `Skills (${run.skillPoints})`;
      skillsBtn.title = 'Open Ossuary Skill Trees & Customize Starting Retinue';
      skillsBtn.addEventListener('click', () => {
        sound.playClick();
        onOpenSkills();
      });
      right.appendChild(skillsBtn);
    }

    if (onToggleSpeed) {
      const spdBtn = document.createElement('button');
      spdBtn.type = 'button';
      spdBtn.className = 'btn btn-sm btn-ghost';
      spdBtn.textContent = `${speedMultiplier}×`;
      spdBtn.title = 'Toggle Combat Animation Speed (1× / 2×)';
      spdBtn.addEventListener('click', () => {
        sound.playClick();
        onToggleSpeed();
      });
      right.appendChild(spdBtn);
    }

    const deckBtn = document.createElement('button');
    deckBtn.type = 'button';
    deckBtn.className = 'btn btn-sm btn-ghost';
    deckBtn.textContent = `Grimoire (${run.spellIds.length})`;
    deckBtn.addEventListener('click', () => {
      sound.playClick();
      onOpenCodex('spells');
    });

    const codexBtn = document.createElement('button');
    codexBtn.type = 'button';
    codexBtn.className = 'btn btn-sm btn-ghost';
    codexBtn.innerHTML = `Codex <span class="kbd">?</span>`;
    codexBtn.addEventListener('click', () => {
      sound.playClick();
      onOpenCodex('controls');
    });

    const muteBtn = document.createElement('button');
    muteBtn.type = 'button';
    muteBtn.className = 'btn btn-sm btn-ghost';
    muteBtn.textContent = sound.isMuted() ? 'Muted' : 'Audio';
    muteBtn.addEventListener('click', () => {
      sound.toggleMute();
      sound.playClick();
      onAudioChanged?.();
      render();
    });

    const musicBtn = document.createElement('button');
    musicBtn.type = 'button';
    musicBtn.className = 'btn btn-sm btn-ghost';
    musicBtn.textContent = sound.isMusicOn() ? 'Music: On' : 'Music: Off';
    musicBtn.addEventListener('click', () => {
      sound.toggleMusic();
      sound.playClick();
      onAudioChanged?.();
      render();
    });

    right.append(deckBtn, codexBtn, muteBtn, musicBtn);

    if (onAbandonRun) {
      const abandonBtn = document.createElement('button');
      abandonBtn.type = 'button';
      abandonBtn.className = confirmAbandon ? 'btn btn-sm btn-crimson' : 'btn btn-sm btn-ghost';
      abandonBtn.textContent = confirmAbandon ? 'Confirm?' : 'Menu';
      abandonBtn.addEventListener('click', () => {
        sound.playClick();
        if (!confirmAbandon) {
          confirmAbandon = true;
          render();
          return;
        }
        onAbandonRun();
      });
      right.appendChild(abandonBtn);
    }

    bar.append(left, right);
  };

  render();
  return bar;
}
