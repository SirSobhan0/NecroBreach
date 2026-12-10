import type { SoundEngine } from '../audio/synth.ts';
import {
  ASPECTS,
  CONSUMABLES,
  ENEMIES,
  MINIONS,
  RELICS,
  SOVEREIGN_SPELLS,
  SPELLS,
} from '../data/index.ts';
import type { RunState } from '../engine/types.ts';
import { getConsumableSvg } from './topBar.ts';

export type CodexTab =
  | 'spells'
  | 'sovereign'
  | 'minions'
  | 'consumables'
  | 'relics'
  | 'aspects'
  | 'enemies'
  | 'controls';

export function showCodexModal(opts: {
  run?: RunState | null;
  sound: SoundEngine;
  initialTab?: CodexTab;
}): void {
  const { run, sound, initialTab = 'spells' } = opts;
  let activeTab: CodexTab = initialTab;

  const dialog = document.createElement('dialog');
  dialog.className = 'nb-dialog';
  document.body.appendChild(dialog);

  const closeModal = () => {
    dialog.close();
    dialog.remove();
  };

  dialog.addEventListener('cancel', (ev) => {
    ev.preventDefault();
    sound.playClick();
    closeModal();
  });

  const tabs: Array<{ id: CodexTab; label: string }> = [
    { id: 'spells', label: 'Spells (14)' },
    { id: 'sovereign', label: 'Sovereign (6)' },
    { id: 'minions', label: 'Vessels (7)' },
    { id: 'consumables', label: 'Consumables (8)' },
    { id: 'relics', label: 'Relics (14)' },
    { id: 'aspects', label: 'Aspects (3)' },
    { id: 'enemies', label: 'Dawn Crusade' },
    { id: 'controls', label: 'Controls & Rules' },
  ];

  const render = () => {
    dialog.innerHTML = '';

    const header = document.createElement('div');
    header.className = 'nb-dialog-header';
    header.innerHTML = `
      <div class="nb-dialog-title-group">
        <span class="nb-dialog-kicker">Archive of Forbidden Lore</span>
        <h2 class="font-display">Grimoire Compendium</h2>
      </div>
    `;
    const closeTop = document.createElement('button');
    closeTop.type = 'button';
    closeTop.className = 'btn btn-sm btn-ghost';
    closeTop.textContent = 'Close [Esc]';
    closeTop.addEventListener('click', () => {
      sound.playClick();
      closeModal();
    });
    header.appendChild(closeTop);

    const body = document.createElement('div');
    body.className = 'nb-dialog-body';

    const tabRow = document.createElement('div');
    tabRow.className = 'codex-tabs';
    for (const tab of tabs) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `btn btn-sm${activeTab === tab.id ? ' is-active' : ' btn-ghost'}`;
      btn.textContent = tab.label;
      btn.addEventListener('click', () => {
        sound.playClick();
        activeTab = tab.id;
        render();
      });
      tabRow.appendChild(btn);
    }
    body.appendChild(tabRow);

    const list = document.createElement('div');
    list.className = 'codex-entry-list';

    if (activeTab === 'spells') {
      for (const spell of Object.values(SPELLS)) {
        const owned = run?.spellIds.includes(spell.id);
        const upgraded = run?.upgradedSpells.includes(spell.id);
        const card = document.createElement('div');
        card.className = 'modal-card';
        card.innerHTML = `
          <div style="display:flex; justify-content:space-between; align-items:center; gap:0.4rem;">
            <strong class="font-display">${spell.name}${upgraded ? ' +' : ''}</strong>
            <div style="display:flex; gap:0.3rem;">
              ${owned ? '<span class="badge badge-gold">Known</span>' : ''}
              <span class="badge badge-gold">0 AP</span>
              <span class="badge badge-soul">${spell.soulCost} Soul${spell.soulCost === 1 ? '' : 's'}</span>
            </div>
          </div>
          <div class="inspector-sub">Range ${spell.range} · Target: ${spell.targetKind.replace('_', ' ')}</div>
          <p class="inspector-sub" style="margin:0; color:var(--ink-ivory);">${spell.description}</p>
          <div class="inspector-sub" style="color:var(--gold-bright);">Empowered: ${spell.upgradedDescription}</div>
        `;
        list.appendChild(card);
      }
    } else if (activeTab === 'sovereign') {
      for (const sp of Object.values(SOVEREIGN_SPELLS)) {
        const unlocked = run?.sovereignSpellIds.includes(sp.id);
        const card = document.createElement('div');
        card.className = 'modal-card';
        card.innerHTML = `
          <div style="display:flex; justify-content:space-between; align-items:center; gap:0.4rem;">
            <strong class="font-display" style="color:${sp.accentColor};">${sp.name}</strong>
            <div style="display:flex; gap:0.3rem;">
              ${unlocked ? '<span class="badge badge-gold">In Tome</span>' : ''}
              <span class="badge badge-mana">${sp.manaCost} Mana</span>
            </div>
          </div>
          <div class="inspector-sub">0 AP · 1/Turn · Target: ${sp.targetKind.replace('_', ' ')}</div>
          <p class="inspector-sub" style="margin:0; color:var(--ink-ivory);">${sp.description}</p>
        `;
        list.appendChild(card);
      }
    } else if (activeTab === 'minions') {
      for (const m of Object.values(MINIONS)) {
        const tier = run?.minionTiers[m.id] ?? 1;
        const card = document.createElement('div');
        card.className = 'modal-card';
        const abilitiesHtml = m.abilities
          .map(
            (ab, idx) =>
              `<div class="inspector-sub"><strong class="text-gold">[${idx + 1}] ${ab.name}</strong> (${ab.tag} · ${ab.targetDomain === 'both' ? 'Air & Ground' : ab.targetDomain === 'air' ? 'Air' : 'Ground'} · Rng ${ab.range}): ${ab.description}</div>`,
          )
          .join('');
        card.innerHTML = `
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <strong class="font-display">${m.name}</strong>
            <span class="badge ${tier === 2 ? 'badge-gold' : 'badge-ivory'}">Tier ${tier}</span>
          </div>
          <div style="display:flex; gap:0.35rem; flex-wrap:wrap;">
            <span class="badge badge-soul">${m.soulCost} Soul${m.soulCost === 1 ? '' : 's'}</span>
            <span class="badge ${m.flying ? 'badge-soul' : 'badge-ivory'}">${m.flying ? 'Airborne' : 'Ground'}</span>
            <span class="badge badge-ivory">HP ${m.hp}</span>
            <span class="badge">Move ${m.moveRange}</span>
            ${m.armored ? '<span class="badge badge-gold">Armored</span>' : ''}
          </div>
          ${abilitiesHtml}
          <div class="inspector-sub" style="color:var(--gold-bright);">Tier II: ${m.tier2Bonus}</div>
        `;
        list.appendChild(card);
      }
    } else if (activeTab === 'consumables') {
      for (const c of Object.values(CONSUMABLES)) {
        const card = document.createElement('div');
        card.className = 'modal-card';
        card.innerHTML = `
          <div style="display:flex; justify-content:space-between; align-items:center; gap:0.4rem;">
            <div style="display:flex; align-items:center; gap:0.45rem;">
              <span style="color:${c.accentColor}; display:inline-flex;">${getConsumableSvg(c.id, 18)}</span>
              <strong class="font-display">${c.name}</strong>
            </div>
            <span class="badge badge-gold">${c.shopCost} Essence</span>
          </div>
          <div class="inspector-sub">Free Action · Target: ${c.targetKind.replace('_', ' ')}${c.range > 0 ? ` · Range ${c.range}` : ''}</div>
          <p class="inspector-sub" style="margin:0; color:var(--ink-ivory);">${c.description}</p>
        `;
        list.appendChild(card);
      }
    } else if (activeTab === 'relics') {
      for (const r of Object.values(RELICS)) {
        const owned = run?.relicIds.includes(r.id);
        const card = document.createElement('div');
        card.className = 'modal-card';
        card.innerHTML = `
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <strong class="font-display">${r.name}</strong>
            <div style="display:flex; gap:0.3rem;">
              ${owned ? '<span class="badge badge-crimson">Bound</span>' : ''}
              <span class="badge badge-gold">${r.rarity}</span>
            </div>
          </div>
          <p class="inspector-sub" style="margin:0; color:var(--ink-ivory);">${r.description}</p>
          ${r.flavor ? `<div class="inspector-sub" style="font-style:italic; color:var(--ink-muted);">"${r.flavor}"</div>` : ''}
        `;
        list.appendChild(card);
      }
    } else if (activeTab === 'aspects') {
      for (const a of Object.values(ASPECTS)) {
        const card = document.createElement('div');
        card.className = 'modal-card';
        card.innerHTML = `
          <strong class="font-display">${a.name}</strong>
          <div class="inspector-sub" style="color:var(--gold);">${a.title}</div>
          <div style="display:flex; gap:0.35rem; flex-wrap:wrap;">
            <span class="badge badge-ivory">HP ${a.startingHp}</span>
            <span class="badge badge-soul">Souls ${a.startingSouls}/${a.maxSouls}</span>
            <span class="badge badge-gold">Chalice ${a.startingPhylactery}</span>
          </div>
          <p class="inspector-sub" style="margin:0;">${a.description}</p>
          <div class="inspector-sub"><strong class="text-gold">${a.passiveName}:</strong> ${a.passiveDescription}</div>
        `;
        list.appendChild(card);
      }
    } else if (activeTab === 'enemies') {
      for (const e of Object.values(ENEMIES)) {
        const card = document.createElement('div');
        card.className = 'modal-card';
        card.innerHTML = `
          <div style="display:flex; justify-content:space-between; align-items:center;">
            <strong class="font-display">${e.name}</strong>
            <span class="badge ${e.isBoss ? 'badge-crimson' : ''}">${e.isBoss ? 'BOSS' : e.role}</span>
          </div>
          <div style="display:flex; gap:0.35rem; flex-wrap:wrap;">
            <span class="badge ${e.flying ? 'badge-soul' : 'badge-ivory'}">${e.flying ? 'Airborne' : 'Ground'}</span>
            <span class="badge badge-crimson">HP ${e.hp}</span>
            <span class="badge">Move ${e.moveRange}</span>
            <span class="badge badge-gold">Dmg ${e.baseDamage}</span>
            ${e.armored ? '<span class="badge badge-gold">Armored</span>' : ''}
          </div>
          <p class="inspector-sub" style="margin:0;">${e.description}</p>
        `;
        list.appendChild(card);
      }
    } else {
      const rules = [
        {
          title: 'AoW4 3-AP Combat & Movement',
          body: 'Every unit starts each turn with 3 AP. Moving 1–2 tiles costs 1 AP (2 AP for MV 2), 3–4 tiles costs 2 AP, and 5+ costs 3 AP. Minions spend AP on abilities, while Necromancer Grimoire Spells cost 0 AP (Souls only); Necromancer AP is for Movement & Defense Mode [D].',
        },
        {
          title: 'Flanking & Defense Mode [D]',
          body: 'Striking a foe from directly behind or opposite an adjacent ally triggers Flanking (+1 dmg, or +2 with skill). Entering Defense Mode [D] spends remaining AP (min 1) for +2 Armor and Push/Pull/Flank immunity.',
        },
        {
          title: 'Sovereign Mana Tome [Q]',
          body: 'Press Q (or click the amethyst crystal) to cast Sovereign Spells using persistent Mana (0 AP, once per turn). Mana regenerates between battles and at Bleeding Shrines.',
        },
        {
          title: 'Telegraphed Intents & Friendly Fire',
          body: 'Enemies lock intents at turn start with numbered order seals. Hover Enemy Turn Order to spotlight an enemy, and push/pull/swap foes to redirect their strikes onto other Crusaders!',
        },
        {
          title: 'Keyboard Shortcuts',
          body: '1–9: Sigil / Vessel · Q: Sovereign Tome · D: Defense Mode · Shift+D: Brace All & End · Z: Undo Move · R: Unbind · E / Space: End Turn · Tab: Cycle Unit · R-Click / Esc: Cancel.',
        },
      ];
      for (const r of rules) {
        const card = document.createElement('div');
        card.className = 'modal-card';
        card.innerHTML = `
          <strong class="font-display text-gold">${r.title}</strong>
          <p class="inspector-sub" style="margin:0; color:var(--ink-ivory); line-height:1.48;">${r.body}</p>
        `;
        list.appendChild(card);
      }
    }

    body.appendChild(list);

    const footer = document.createElement('div');
    footer.className = 'nb-dialog-footer';
    footer.innerHTML = `<span class="inspector-sub">Press <span class="kbd">Esc</span> to close the Grimoire.</span>`;
    const okBtn = document.createElement('button');
    okBtn.type = 'button';
    okBtn.className = 'btn btn-primary btn-sm';
    okBtn.textContent = 'Close';
    okBtn.addEventListener('click', () => {
      sound.playClick();
      closeModal();
    });
    footer.appendChild(okBtn);

    dialog.append(header, body, footer);
  };

  render();
  dialog.showModal();
}
