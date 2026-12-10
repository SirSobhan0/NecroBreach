import type { SoundEngine } from '../audio/synth.ts';
import {
  MINIONS,
  getAspectDef,
  getMinionDef,
  getSkillTreeNodes,
} from '../data/index.ts';
import { setRetinueSlot, unlockSkill } from '../engine/run.ts';
import type { MinionBlueprintId, RunState, SkillNodeDef } from '../engine/types.ts';

const BLUEPRINTS_LIST: MinionBlueprintId[] = [
  'bone_vanguard',
  'ghoul_reaver',
  'plague_wraith',
  'ossuary_colossus',
  'bone_harpy',
  'chain_revenant',
  'shade_stalker',
];

export function showSkillTreeModal(opts: {
  run: RunState;
  sound: SoundEngine;
  onUpdateRun: (nextRun: RunState) => void;
  onClose?: (finalRun: RunState) => void;
}): void {
  const { sound, onUpdateRun, onClose } = opts;
  let currentRun = opts.run;
  let activeTree: 'shared' | 'class' = 'shared';
  let editingSlotIdx: number | null = null;

  const dialog = document.createElement('dialog');
  dialog.className = 'nb-dialog';
  document.body.appendChild(dialog);

  const closeModal = () => {
    dialog.close();
    dialog.remove();
    onClose?.(currentRun);
  };

  dialog.addEventListener('cancel', (ev) => {
    ev.preventDefault();
    sound.playClick();
    closeModal();
  });

  const isNodeAvailable = (node: SkillNodeDef): boolean => {
    if (currentRun.unlockedSkills.includes(node.id)) return false;
    if (currentRun.skillPoints < node.cost) return false;
    if (node.requires && node.requires.length > 0) {
      return node.requires.every((req) => currentRun.unlockedSkills.includes(req));
    }
    return true;
  };

  const renderNodeCard = (node: SkillNodeDef): HTMLElement => {
    const unlocked = currentRun.unlockedSkills.includes(node.id);
    const available = isNodeAvailable(node);
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `skill-node-card ${unlocked ? 'is-unlocked' : available ? 'is-available' : 'is-locked'}`;
    btn.disabled = unlocked || !available;

    btn.innerHTML = `
      <div style="display:flex; justify-content:space-between; align-items:center; gap:0.35rem;">
        <span class="badge ${unlocked ? 'badge-gold' : available ? 'badge-mana' : ''}">Tier ${node.tier}</span>
        <span class="badge ${unlocked ? 'badge-gold' : ''}">${unlocked ? 'UNLOCKED' : `${node.cost} SP`}</span>
      </div>
      <strong class="font-display" style="font-size:0.86rem;">${node.name}</strong>
      <span class="inspector-sub">${node.description}</span>
    `;

    if (available) {
      btn.addEventListener('mouseenter', () => sound.playHover());
      btn.addEventListener('click', () => {
        sound.playRaise();
        currentRun = unlockSkill(currentRun, node.id);
        onUpdateRun(currentRun);
        render();
      });
    }

    return btn;
  };

  const render = () => {
    dialog.innerHTML = '';
    const aspect = getAspectDef(currentRun.aspectId);

    const header = document.createElement('div');
    header.className = 'nb-dialog-header';
    header.innerHTML = `
      <div class="nb-dialog-title-group">
        <span class="nb-dialog-kicker">Covenant Mastery &amp; Starting Retinue</span>
        <h2 class="font-display">Ossuary Skill Trees</h2>
      </div>
      <div style="display:flex; gap:0.45rem; align-items:center;">
        <span class="badge badge-gold">Skill Points: <strong class="font-mono">${currentRun.skillPoints}</strong></span>
        <span class="badge badge-mana">Mana: <strong class="font-mono">${currentRun.mana}/${currentRun.maxMana}</strong></span>
      </div>
    `;
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.className = 'btn btn-sm btn-ghost';
    closeBtn.textContent = 'Close [Esc]';
    closeBtn.addEventListener('click', () => {
      sound.playClick();
      closeModal();
    });
    header.appendChild(closeBtn);

    const body = document.createElement('div');
    body.className = 'nb-dialog-body';

    // Starting Retinue Slots Customizer
    const retinueTitle = document.createElement('div');
    retinueTitle.className = 'inspector-heading';
    retinueTitle.style.marginBottom = '0.5rem';
    retinueTitle.innerHTML = `<span>Starting Battle Retinue (${currentRun.startingRetinue.length}/${currentRun.maxRetinueSlots} Slots)</span><span>Deploy at Turn 1</span>`;
    body.appendChild(retinueTitle);

    const retinueRow = document.createElement('div');
    retinueRow.className = 'retinue-slots-row';

    for (let i = 0; i < 3; i++) {
      const unlockedSlot = i < currentRun.maxRetinueSlots;
      const bpId = currentRun.startingRetinue[i];
      const card = document.createElement('div');
      card.className = `modal-card${!unlockedSlot ? ' is-disabled' : ' is-clickable'}`;
      if (editingSlotIdx === i) {
        card.style.borderColor = 'var(--gold-bright)';
      }

      if (!unlockedSlot) {
        card.innerHTML = `
          <span class="badge">Slot ${i + 1} Locked</span>
          <strong class="font-display">Locked Retinue Slot</strong>
          <p class="inspector-sub" style="margin:0;">Unlock <em>${i === 1 ? 'Legion Slot II' : 'Legion Slot III'}</em> in the Shared Legion branch.</p>
        `;
      } else if (bpId) {
        const bp = getMinionDef(bpId);
        const tier = currentRun.minionTiers[bpId];
        card.innerHTML = `
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <span class="badge badge-gold">Slot ${i + 1}</span>
            <span class="badge ${bp.flying ? 'badge-soul' : 'badge-ivory'}">${bp.flying ? 'Airborne' : 'Ground'} · T${tier}</span>
          </div>
          <strong class="font-display">${bp.name}</strong>
          <div class="inspector-sub">${bp.abilities[0].name} / ${bp.abilities[1].name}</div>
          <span class="text-gold" style="font-size:0.72rem;">${editingSlotIdx === i ? 'Select Vessel Below...' : 'Click to Swap Vessel'}</span>
        `;
        card.addEventListener('click', () => {
          sound.playClick();
          editingSlotIdx = editingSlotIdx === i ? null : i;
          render();
        });
      }
      retinueRow.appendChild(card);
    }
    body.appendChild(retinueRow);

    // Inline Vessel Picker when a Retinue Slot is clicked
    if (editingSlotIdx !== null && editingSlotIdx < currentRun.maxRetinueSlots) {
      const pickerWrap = document.createElement('div');
      pickerWrap.className = 'iron-panel';
      pickerWrap.style.padding = '0.75rem';
      pickerWrap.style.marginBottom = '1rem';
      pickerWrap.innerHTML = `<div class="inspector-heading" style="margin-bottom:0.5rem;"><span>Assign Vessel to Slot ${editingSlotIdx + 1}</span></div>`;

      const grid = document.createElement('div');
      grid.className = 'codex-entry-list';

      for (const bpId of BLUEPRINTS_LIST) {
        const bp = MINIONS[bpId];
        const tier = currentRun.minionTiers[bpId];
        const optBtn = document.createElement('button');
        optBtn.type = 'button';
        optBtn.className = 'skill-node-card is-available';
        optBtn.innerHTML = `
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <strong class="font-display" style="font-size:0.84rem;">${bp.name}</strong>
            <span class="badge ${bp.flying ? 'badge-soul' : 'badge-ivory'}">${bp.flying ? 'AIR' : 'GND'} · T${tier}</span>
          </div>
          <span class="inspector-sub">HP ${bp.hp} · MV ${bp.moveRange} · ${bp.abilities.map((a) => a.name).join(' / ')}</span>
        `;
        optBtn.addEventListener('click', () => {
          sound.playClick();
          currentRun = setRetinueSlot(currentRun, editingSlotIdx!, bpId);
          editingSlotIdx = null;
          onUpdateRun(currentRun);
          render();
        });
        grid.appendChild(optBtn);
      }

      pickerWrap.appendChild(grid);
      body.appendChild(pickerWrap);
    }

    // Tree Tabs
    const tabRow = document.createElement('div');
    tabRow.className = 'codex-tabs';

    const sharedBtn = document.createElement('button');
    sharedBtn.type = 'button';
    sharedBtn.className = `btn btn-sm${activeTree === 'shared' ? ' is-active' : ' btn-ghost'}`;
    sharedBtn.textContent = 'Shared — Path of the Ossuary (9)';
    sharedBtn.addEventListener('click', () => {
      sound.playClick();
      activeTree = 'shared';
      render();
    });

    const classBtn = document.createElement('button');
    classBtn.type = 'button';
    classBtn.className = `btn btn-sm${activeTree === 'class' ? ' is-active' : ' btn-ghost'}`;
    classBtn.textContent = `${aspect.name} Class Tree (6)`;
    classBtn.addEventListener('click', () => {
      sound.playClick();
      activeTree = 'class';
      render();
    });

    tabRow.append(sharedBtn, classBtn);
    body.appendChild(tabRow);

    if (activeTree === 'shared') {
      const nodes = getSkillTreeNodes('shared');
      const branches: Array<{ id: 'legion' | 'arcane' | 'tactics'; label: string }> = [
        { id: 'legion', label: 'Legion & Retinue' },
        { id: 'arcane', label: 'Arcane Mana & Souls' },
        { id: 'tactics', label: 'Blood & Vigilance' },
      ];
      const grid = document.createElement('div');
      grid.className = 'skill-tree-grid';

      for (const b of branches) {
        const col = document.createElement('div');
        col.className = 'skill-branch-col';
        col.innerHTML = `<div class="inspector-heading"><span>${b.label}</span></div>`;
        const branchNodes = nodes
          .filter((n) => n.branch === b.id)
          .sort((a, bNode) => a.tier - bNode.tier);
        branchNodes.forEach((node, idx) => {
          if (idx > 0) {
            const arrow = document.createElement('div');
            arrow.style.textAlign = 'center';
            arrow.style.color = 'var(--gold-dark)';
            arrow.style.fontSize = '0.72rem';
            arrow.textContent = '↓';
            col.appendChild(arrow);
          }
          col.appendChild(renderNodeCard(node));
        });
        grid.appendChild(col);
      }
      body.appendChild(grid);
    } else {
      const nodes = getSkillTreeNodes(currentRun.aspectId);
      const roots = nodes.filter((n) => !n.requires || n.requires.length === 0);
      const grid = document.createElement('div');
      grid.className = 'skill-tree-grid';

      for (const root of roots) {
        const col = document.createElement('div');
        col.className = 'skill-branch-col';
        col.innerHTML = `<div class="inspector-heading"><span>${root.name} Path</span></div>`;

        // Traverse chain from root
        const chain: SkillNodeDef[] = [root];
        let curr: SkillNodeDef | undefined = root;
        while (curr) {
          const parentId: string = curr.id;
          const next: SkillNodeDef | undefined = nodes.find((n) => n.requires?.includes(parentId));
          if (next) chain.push(next);
          curr = next;
        }

        chain.forEach((node, idx) => {
          if (idx > 0) {
            const arrow = document.createElement('div');
            arrow.style.textAlign = 'center';
            arrow.style.color = 'var(--gold-dark)';
            arrow.style.fontSize = '0.72rem';
            arrow.textContent = '↓';
            col.appendChild(arrow);
          }
          col.appendChild(renderNodeCard(node));
        });
        grid.appendChild(col);
      }
      body.appendChild(grid);
    }

    const footer = document.createElement('div');
    footer.className = 'nb-dialog-footer';
    footer.innerHTML = `<span class="inspector-sub">Earn Skill Points from Battles, Shrines, and Act Clearances.</span>`;
    const doneBtn = document.createElement('button');
    doneBtn.type = 'button';
    doneBtn.className = 'btn btn-primary btn-sm';
    doneBtn.textContent = 'Done';
    doneBtn.addEventListener('click', () => {
      sound.playClick();
      closeModal();
    });
    footer.appendChild(doneBtn);

    dialog.append(header, body, footer);
  };

  render();
  dialog.showModal();
}
