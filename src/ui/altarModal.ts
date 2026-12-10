import type { SoundEngine } from '../audio/synth.ts';
import { getRelicDef, getSpellDef } from '../data/index.ts';
import { applyAltarChoice, type AltarChoice } from '../engine/run.ts';
import type { RunState } from '../engine/types.ts';

export function showAltarModal(opts: {
  run: RunState;
  sound: SoundEngine;
  onComplete: (nextRun: RunState) => void;
}): void {
  const { run, sound, onComplete } = opts;
  const altar = run.pendingAltar;

  const dialog = document.createElement('dialog');
  dialog.className = 'nb-dialog';
  document.body.appendChild(dialog);

  let resolved: { run: RunState; outcomeText: string } | null = null;

  dialog.addEventListener('cancel', (ev) => {
    ev.preventDefault();
    if (resolved) {
      finish();
    }
  });

  const finish = () => {
    if (!resolved) return;
    dialog.close();
    dialog.remove();
    onComplete(resolved.run);
  };

  const offeredRelic = altar?.offeredRelicId ? getRelicDef(altar.offeredRelicId) : null;
  const offeredSpell = altar?.offeredSpellId ? getSpellDef(altar.offeredSpellId) : null;

  const render = () => {
    dialog.innerHTML = '';

    const banner = document.createElement('div');
    banner.className = 'nb-dialog-scene-banner';
    banner.style.backgroundImage = "url('/assets/scenes/scene_shrine_altar.jpg')";
    banner.innerHTML = `
      <div class="nb-dialog-scene-overlay">
        <div class="nb-dialog-title-group">
          <span class="nb-dialog-kicker">Sacrificial Slab</span>
          <h2 class="font-display">Penitent Blood Altar</h2>
        </div>
        <div style="display:flex; gap:0.4rem;">
          <span class="badge badge-crimson">Chalice ${run.phylacteryIntegrity}/${run.maxPhylacteryIntegrity}</span>
          <span class="badge badge-ivory">Max HP ${run.necromancerMaxHp}</span>
        </div>
      </div>
    `;

    const body = document.createElement('div');
    body.className = 'nb-dialog-body';

    if (resolved) {
      body.innerHTML = `
        <p style="margin:0 0 1rem; line-height:1.6; font-size:0.94rem;">${resolved.outcomeText}</p>
        <span class="badge badge-gold">Sacrifice Recorded</span>
      `;
    } else {
      const intro = document.createElement('p');
      intro.className = 'inspector-sub';
      intro.style.margin = '0 0 1rem';
      intro.textContent =
        'A jagged iron dagger rests beside an obsidian basin stained dark with centuries of penance. Pay in blood or marrow to bend fate.';
      body.appendChild(intro);

      const grid = document.createElement('div');
      grid.className = 'modal-grid';

      const choices: Array<{
        id: AltarChoice;
        tag: string;
        tagCls: string;
        title: string;
        desc: string;
        disabled: boolean;
      }> = [
        {
          id: 'blood_relic',
          tag: '-2 CHALICE',
          tagCls: 'badge-crimson',
          title: offeredRelic ? `Claim ${offeredRelic.name}` : 'Blood-Forged Relic',
          desc: offeredRelic
            ? `Shatter 2 Chalice Integrity to claim ${offeredRelic.name} (${offeredRelic.description}).`
            : 'Shatter 2 Chalice Integrity for a rare relic (or +45 Essence).',
          disabled: run.phylacteryIntegrity <= 2,
        },
        {
          id: 'flay_upgrade',
          tag: '-1 MAX HP',
          tagCls: 'badge-crimson',
          title: 'Carve Sigils in Marrow',
          desc: `Sacrifice 1 Necromancer Max HP to empower 1 spell${offeredSpell ? ` (or learn ${offeredSpell.name})` : ''} & ascend 1 minion blueprint to Tier II.`,
          disabled: run.necromancerMaxHp <= 2,
        },
        {
          id: 'dark_tithe',
          tag: '-1 CHALICE',
          tagCls: 'badge-gold',
          title: 'Widen the Soul Reservoir',
          desc: 'Spend 1 Chalice Integrity to gain +1 Max Souls and +45 Bone Essence.',
          disabled: run.phylacteryIntegrity <= 1,
        },
        {
          id: 'leave',
          tag: 'NO COST',
          tagCls: 'badge-ivory',
          title: 'Walk Past Unblooded',
          desc: 'Leave the altar untouched and preserve your vitality.',
          disabled: false,
        },
      ];

      for (const c of choices) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = `modal-card ${c.disabled ? 'is-disabled' : 'is-clickable'}`;
        card.style.textAlign = 'left';
        card.style.color = 'var(--ink-ivory)';
        card.disabled = c.disabled;
        card.innerHTML = `
          <span class="badge ${c.tagCls}">${c.tag}</span>
          <strong class="font-display" style="font-size:0.96rem;">${c.title}</strong>
          <p class="inspector-sub" style="margin:0;">${c.desc}</p>
        `;
        if (!c.disabled) {
          card.addEventListener('mouseenter', () => sound.playHover());
          card.addEventListener('click', () => {
            if (c.id === 'leave') sound.playClick();
            else sound.playHit();
            resolved = applyAltarChoice(run, c.id);
            render();
          });
        }
        grid.appendChild(card);
      }

      body.appendChild(grid);
    }

    const footer = document.createElement('div');
    footer.className = 'nb-dialog-footer';
    footer.innerHTML = `<span class="inspector-sub">${resolved ? 'Step away from the slab.' : 'Blood demands a steeper price than gold.'}</span>`;

    if (resolved) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-primary';
      btn.textContent = 'Continue Ascent';
      btn.addEventListener('click', () => {
        sound.playClick();
        finish();
      });
      footer.appendChild(btn);
    }

    dialog.append(banner, body, footer);
  };

  render();
  dialog.showModal();
}
