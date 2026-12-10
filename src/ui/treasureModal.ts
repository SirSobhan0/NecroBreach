import type { SoundEngine } from '../audio/synth.ts';
import { getRelicDef } from '../data/index.ts';
import { claimTreasure } from '../engine/run.ts';
import type { RunState } from '../engine/types.ts';

export function showTreasureModal(opts: {
  run: RunState;
  sound: SoundEngine;
  onClaimed: (nextRun: RunState) => void;
}): void {
  const { run, sound, onClaimed } = opts;
  const treasure = run.pendingTreasure;
  if (!treasure) {
    onClaimed({ ...run, status: 'map' });
    return;
  }

  const relic = treasure.relicId ? getRelicDef(treasure.relicId) : null;

  const dialog = document.createElement('dialog');
  dialog.className = 'nb-dialog';
  document.body.appendChild(dialog);

  let opened = false;

  dialog.addEventListener('cancel', (ev) => {
    ev.preventDefault();
  });

  const render = () => {
    dialog.innerHTML = '';

    const banner = document.createElement('div');
    banner.className = 'nb-dialog-scene-banner';
    banner.style.backgroundImage = "url('/assets/scenes/scene_treasure_boss.jpg')";
    banner.innerHTML = `
      <div class="nb-dialog-scene-overlay">
        <div class="nb-dialog-title-group">
          <span class="nb-dialog-kicker">Mid-Sanctum Vault</span>
          <h2 class="font-display">Chained Reliquary Chest</h2>
        </div>
        <span class="badge badge-gold">Essence ${run.essence}</span>
      </div>
    `;

    const body = document.createElement('div');
    body.className = 'nb-dialog-body';

    if (!opened) {
      body.innerHTML = `
        <p class="inspector-sub" style="margin:0 0 1.1rem; font-size:0.9rem;">
          Wrought-iron chains bind an ancient bone coffer amidst the ash. Break the seal to claim its forgotten relic.
        </p>
      `;
      const openBtn = document.createElement('button');
      openBtn.type = 'button';
      openBtn.className = 'btn btn-gold btn-lg';
      openBtn.textContent = 'Break the Iron Seal';
      openBtn.addEventListener('click', () => {
        sound.playRaise();
        opened = true;
        render();
      });
      body.appendChild(openBtn);
    } else {
      const spoils = document.createElement('div');
      spoils.className = 'modal-grid';
      spoils.innerHTML = `
        <div class="modal-card">
          <span class="badge badge-gold">${relic ? relic.rarity.toUpperCase() : 'ESSENCE'}</span>
          <strong class="font-display text-gold" style="font-size:1.05rem;">${relic ? relic.name : 'Sovereign Tribute'}</strong>
          <p class="inspector-sub" style="margin:0;">${relic ? relic.description : 'Every relic already answers your call. +40 extra Bone Essence.'}</p>
          ${relic?.flavor ? `<div class="inspector-sub" style="font-style:italic; color:var(--ink-muted);">"${relic.flavor}"</div>` : ''}
        </div>
        <div class="modal-card">
          <span class="badge badge-gold">BONE ESSENCE</span>
          <strong class="font-display text-gold" style="font-size:1.05rem;">+${treasure.essence} Bone Essence</strong>
          <p class="inspector-sub" style="margin:0;">Tarnished coins stamped with the sigil of fallen bone-smiths.</p>
        </div>
      `;
      body.appendChild(spoils);
    }

    const footer = document.createElement('div');
    footer.className = 'nb-dialog-footer';
    footer.innerHTML = `<span class="inspector-sub">${opened ? 'Claim the reliquary spoils to resume your ascent.' : 'An untouched coffer awaits.'}</span>`;

    if (opened) {
      const claimBtn = document.createElement('button');
      claimBtn.type = 'button';
      claimBtn.className = 'btn btn-primary';
      claimBtn.textContent = 'Claim Spoils & Ascend';
      claimBtn.addEventListener('click', () => {
        sound.playHarvest();
        const nextRun = claimTreasure(run);
        dialog.close();
        dialog.remove();
        onClaimed(nextRun);
      });
      footer.appendChild(claimBtn);
    }

    dialog.append(banner, body, footer);
  };

  render();
  dialog.showModal();
}
