import type { SoundEngine } from '../audio/synth.ts';
import {
  MINIONS,
  getMinionDef,
  getShrineDef,
  getSpellDef,
} from '../data/index.ts';
import { applyShrineChoice, type ShrineChoice } from '../engine/run.ts';
import type { MinionBlueprintId, RunState, ShrineTypeId } from '../engine/types.ts';

type ShrineCardKey =
  | 'heal_phylactery'
  | 'upgrade_spell'
  | 'upgrade_minion'
  | 'brew_souls'
  | 'channel_mana'
  | 'craft_consumables'
  | 'unlock_sovereign'
  | 'full_mana'
  | 'gain_relic_blood'
  | 'purify_vessel'
  | 'buy_skill_points'
  | 'gain_skill_point';

const SHRINE_LAYOUT: Record<ShrineTypeId, ShrineCardKey[]> = {
  bleeding_shrine: ['heal_phylactery', 'upgrade_spell', 'gain_skill_point', 'channel_mana'],
  ossuary_forge: ['upgrade_minion', 'craft_consumables', 'purify_vessel', 'heal_phylactery'],
  arcane_font: ['full_mana', 'unlock_sovereign', 'upgrade_spell', 'channel_mana'],
  penitent_reliquary: ['gain_relic_blood', 'buy_skill_points', 'upgrade_minion', 'brew_souls'],
};

function createSelect(
  items: Array<{ value: string; label: string }>,
  selectedValue: string,
  onChange: (val: string) => void,
): HTMLSelectElement {
  const select = document.createElement('select');
  select.style.padding = '0.35rem';
  select.style.borderRadius = '4px';
  select.style.background = '#0d0b0d';
  select.style.color = 'var(--ink-ivory)';
  select.style.border = '1px solid var(--gold-dark)';
  for (const item of items) {
    const opt = document.createElement('option');
    opt.value = item.value;
    opt.textContent = item.label;
    opt.selected = item.value === selectedValue;
    select.appendChild(opt);
  }
  select.addEventListener('change', () => onChange(select.value));
  return select;
}

export function showShrineModal(opts: {
  run: RunState;
  sound: SoundEngine;
  onComplete: (nextRun: RunState) => void;
}): void {
  const { run, sound, onComplete } = opts;
  const shrineType: ShrineTypeId = run.pendingShrineType ?? 'bleeding_shrine';
  const shrineDef = getShrineDef(shrineType);

  const dialog = document.createElement('dialog');
  dialog.className = 'nb-dialog';
  document.body.appendChild(dialog);

  dialog.addEventListener('cancel', (ev) => {
    ev.preventDefault();
  });

  const upgradableSpells = run.spellIds.filter((id) => !run.upgradedSpells.includes(id));
  const upgradableMinions = (Object.keys(MINIONS) as MinionBlueprintId[]).filter(
    (id) => run.minionTiers[id] === 1,
  );

  let selectedSpellId = upgradableSpells[0] ?? '';
  let selectedMinionId: MinionBlueprintId | '' = upgradableMinions[0] ?? '';

  const choose = (choice: ShrineChoice) => {
    sound.playRaise();
    const nextRun = applyShrineChoice(run, choice);
    dialog.close();
    dialog.remove();
    onComplete(nextRun);
  };

  const makeSimpleCard = (cfg: {
    badge: string;
    badgeCls: string;
    title: string;
    desc: string;
    btnLabel: string;
    btnCls: string;
    disabled?: boolean;
    onClick: () => void;
  }): HTMLElement => {
    const card = document.createElement('div');
    card.className = `modal-card${cfg.disabled ? ' is-disabled' : ''}`;
    card.innerHTML = `
      <span class="badge ${cfg.badgeCls}">${cfg.badge}</span>
      <strong class="font-display">${cfg.title}</strong>
      <p class="inspector-sub" style="margin:0; flex:1;">${cfg.desc}</p>
    `;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `btn ${cfg.btnCls} btn-sm`;
    btn.disabled = Boolean(cfg.disabled);
    btn.textContent = cfg.btnLabel;
    btn.addEventListener('mouseenter', () => sound.playHover());
    btn.addEventListener('click', cfg.onClick);
    card.appendChild(btn);
    return card;
  };

  const buildCard = (key: ShrineCardKey): HTMLElement => {
    switch (key) {
      case 'heal_phylactery':
        return makeSimpleCard({
          badge: 'Rest & Seal',
          badgeCls: 'badge-crimson',
          title: 'Mend Chalice',
          desc: `Restore +2 Chalice Integrity (${run.phylacteryIntegrity} &rarr; ${Math.min(run.maxPhylacteryIntegrity, run.phylacteryIntegrity + 2)}).`,
          btnLabel: 'Mend Chalice (+2)',
          btnCls: 'btn-crimson',
          onClick: () => choose({ kind: 'heal_phylactery' }),
        });

      case 'upgrade_spell': {
        const card = document.createElement('div');
        card.className = `modal-card${upgradableSpells.length === 0 ? ' is-disabled' : ''}`;
        card.innerHTML = `
          <span class="badge badge-occult">Grimoire Rite</span>
          <strong class="font-display">Empower Spell</strong>
          <p class="inspector-sub" style="margin:0; flex:1;">
            ${
              upgradableSpells.length > 0
                ? getSpellDef(selectedSpellId).upgradedDescription
                : 'All known spells are already empowered.'
            }
          </p>
        `;
        if (upgradableSpells.length > 0) {
          card.appendChild(
            createSelect(
              upgradableSpells.map((id) => ({ value: id, label: getSpellDef(id).name })),
              selectedSpellId,
              (val) => {
                selectedSpellId = val;
                render();
              },
            ),
          );
        }
        const spellBtn = document.createElement('button');
        spellBtn.type = 'button';
        spellBtn.className = 'btn btn-occult btn-sm';
        spellBtn.disabled = upgradableSpells.length === 0;
        spellBtn.textContent =
          upgradableSpells.length > 0 ? `Empower ${getSpellDef(selectedSpellId).name}` : 'None Available';
        spellBtn.addEventListener('click', () => {
          if (selectedSpellId) choose({ kind: 'upgrade_spell', spellId: selectedSpellId });
        });
        card.appendChild(spellBtn);
        return card;
      }

      case 'upgrade_minion': {
        const card = document.createElement('div');
        card.className = `modal-card${upgradableMinions.length === 0 ? ' is-disabled' : ''}`;
        card.innerHTML = `
          <span class="badge badge-gold">Ossuary Forge</span>
          <strong class="font-display">Ascend Vessel Tier II</strong>
          <p class="inspector-sub" style="margin:0; flex:1;">
            ${
              selectedMinionId
                ? getMinionDef(selectedMinionId).tier2Bonus
                : 'All minion vessels are already Tier II.'
            }
          </p>
        `;
        if (upgradableMinions.length > 0) {
          card.appendChild(
            createSelect(
              upgradableMinions.map((id) => ({ value: id, label: getMinionDef(id).name })),
              selectedMinionId,
              (val) => {
                selectedMinionId = val as MinionBlueprintId;
                render();
              },
            ),
          );
        }
        const minionBtn = document.createElement('button');
        minionBtn.type = 'button';
        minionBtn.className = 'btn btn-gold btn-sm';
        minionBtn.disabled = !selectedMinionId;
        minionBtn.textContent = selectedMinionId
          ? `Upgrade ${getMinionDef(selectedMinionId).name}`
          : 'All Tier II';
        minionBtn.addEventListener('click', () => {
          if (selectedMinionId) choose({ kind: 'upgrade_minion', minionBlueprintId: selectedMinionId });
        });
        card.appendChild(minionBtn);
        return card;
      }

      case 'brew_souls':
        return makeSimpleCard({
          badge: 'Soul Alembic',
          badgeCls: 'badge-gold',
          title: 'Brew Essence & Souls',
          desc: `Gain +1 Starting Soul per battle (${run.startingSouls} &rarr; ${run.startingSouls + 1}) and +15 Bone Essence.`,
          btnLabel: 'Brew (+1 Soul, +15 Essence)',
          btnCls: 'btn-gold',
          onClick: () => choose({ kind: 'brew_souls' }),
        });

      case 'channel_mana':
        return makeSimpleCard({
          badge: 'Sovereign Conduit',
          badgeCls: 'badge-mana',
          title: 'Channel Mana',
          desc: `Restore +25 Mana (${run.mana} &rarr; ${Math.min(run.maxMana, run.mana + 25)}/${run.maxMana}) and gain +1 Skill Point.`,
          btnLabel: 'Channel (+25 Mana, +1 SP)',
          btnCls: 'btn-occult',
          onClick: () => choose({ kind: 'channel_mana' }),
        });

      case 'craft_consumables': {
        const room = Math.max(0, run.maxConsumables - run.consumables.length);
        return makeSimpleCard({
          badge: 'Alchemical Bench',
          badgeCls: 'badge-soul',
          title: 'Craft Occult Phials',
          desc:
            room > 0
              ? `Distill up to ${Math.min(2, room)} random occult consumable(s) into your satchel (${run.consumables.length}/${run.maxConsumables}).`
              : `Your satchel is full (${run.consumables.length}/${run.maxConsumables}).`,
          btnLabel: room > 0 ? `Craft Phials (+${Math.min(2, room)})` : 'Satchel Full',
          btnCls: 'btn-gold',
          disabled: room === 0,
          onClick: () => choose({ kind: 'craft_consumables' }),
        });
      }

      case 'unlock_sovereign':
        return makeSimpleCard({
          badge: 'Sovereign Tome',
          badgeCls: 'badge-mana',
          title: 'Unlock Sovereign Spell',
          desc: 'Inscribe a new Sovereign Tome incantation (or +15 Max & Current Mana if all 6 are mastered).',
          btnLabel: 'Inscribe Sovereign Spell',
          btnCls: 'btn-occult',
          onClick: () => choose({ kind: 'unlock_sovereign' }),
        });

      case 'full_mana':
        return makeSimpleCard({
          badge: 'Amethyst Reservoir',
          badgeCls: 'badge-mana',
          title: 'Full Mana & Reservoir',
          desc: `Expand Max Mana by +10 (${run.maxMana} &rarr; ${run.maxMana + 10}) and refill Mana completely.`,
          btnLabel: 'Refill & Expand (+10 Max)',
          btnCls: 'btn-occult',
          onClick: () => choose({ kind: 'full_mana' }),
        });

      case 'gain_relic_blood':
        return makeSimpleCard({
          badge: 'Blood Pact',
          badgeCls: 'badge-crimson',
          title: 'Claim Relic for Blood',
          desc: `Sacrifice -2 Chalice Integrity (min 1) to bind a random Reliquary artifact.`,
          btnLabel: 'Pay Blood (-2 Chalice)',
          btnCls: 'btn-crimson',
          onClick: () => choose({ kind: 'gain_relic_blood' }),
        });

      case 'purify_vessel':
        return makeSimpleCard({
          badge: 'Marrow Rite',
          badgeCls: 'badge-gold',
          title: 'Purify Vessel Blood',
          desc: `Reinforce Necromancer Max HP by +2 (${run.necromancerMaxHp} &rarr; ${run.necromancerMaxHp + 2}) and +1 Starting Soul.`,
          btnLabel: 'Purify (+2 HP, +1 Soul)',
          btnCls: 'btn-gold',
          onClick: () => choose({ kind: 'purify_vessel' }),
        });

      case 'buy_skill_points': {
        const canAfford = run.essence >= 35;
        return makeSimpleCard({
          badge: 'Penitent Tithe',
          badgeCls: 'badge-gold',
          title: 'Purchase Skill Point',
          desc: `Offer 35 Bone Essence (you have ${run.essence}) in exchange for +1 Skill Point.`,
          btnLabel: canAfford ? 'Tithe 35 Essence (+1 SP)' : 'Need 35 Essence',
          btnCls: 'btn-gold',
          disabled: !canAfford,
          onClick: () => choose({ kind: 'buy_skill_points' }),
        });
      }

      case 'gain_skill_point':
        return makeSimpleCard({
          badge: 'Ossuary Wisdom',
          badgeCls: 'badge-crimson',
          title: 'Siphon Blood for Skill',
          desc: 'Commune with the crimson altar to claim +1 Skill Point immediately.',
          btnLabel: 'Claim Skill Point (+1 SP)',
          btnCls: 'btn-crimson',
          onClick: () => choose({ kind: 'gain_skill_point' }),
        });
    }
  };

  const render = () => {
    dialog.innerHTML = '';

    const banner = document.createElement('div');
    banner.className = 'nb-dialog-scene-banner';
    banner.style.backgroundImage = `url('${shrineDef.bannerImage}')`;
    banner.style.borderBottom = `1px solid ${shrineDef.accentColor}`;
    banner.innerHTML = `
      <div class="nb-dialog-scene-overlay">
        <div class="nb-dialog-title-group">
          <span class="nb-dialog-kicker" style="color:${shrineDef.accentColor};">${shrineDef.kicker}</span>
          <h2 class="font-display">${shrineDef.title}</h2>
        </div>
        <div style="display:flex; gap:0.4rem; flex-wrap:wrap; align-items:center;">
          <span class="badge badge-crimson">Chalice ${run.phylacteryIntegrity}/${run.maxPhylacteryIntegrity}</span>
          <span class="badge badge-mana">Mana ${run.mana}/${run.maxMana}</span>
          <span class="badge badge-gold">Essence ${run.essence} · SP ${run.skillPoints}</span>
        </div>
      </div>
    `;

    const body = document.createElement('div');
    body.className = 'nb-dialog-body';

    const intro = document.createElement('p');
    intro.className = 'inspector-sub';
    intro.style.margin = '0 0 1rem';
    intro.textContent = shrineDef.description;
    body.appendChild(intro);

    const grid = document.createElement('div');
    grid.className = 'modal-grid';
    for (const key of SHRINE_LAYOUT[shrineType]) {
      grid.appendChild(buildCard(key));
    }
    body.appendChild(grid);

    const footer = document.createElement('div');
    footer.className = 'nb-dialog-footer';
    footer.innerHTML = `<span class="inspector-sub">Select one shrine blessing to continue.</span>`;

    dialog.append(banner, body, footer);
  };

  render();
  dialog.showModal();
}
