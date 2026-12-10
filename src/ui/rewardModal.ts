import type { SoundEngine } from '../audio/synth.ts';
import { getConsumableDef } from '../data/index.ts';
import { advanceToNextZone, claimBonusConsumable, claimReward } from '../engine/run.ts';
import type { RunState } from '../engine/types.ts';
import { getConsumableSvg } from './topBar.ts';

export function showRewardModal(opts: {
  run: RunState;
  sound: SoundEngine;
  onClaimed: (nextRun: RunState) => void;
  onUpdateRun?: (nextRun: RunState) => void;
}): void {
  const { sound, onClaimed, onUpdateRun } = opts;
  let currentRun = opts.run;
  const bundle = currentRun.pendingReward;
  if (!bundle) {
    onClaimed(currentRun);
    return;
  }

  const currentNode = currentRun.zones[currentRun.zoneIndex]?.nodes.find(
    (n) => n.id === currentRun.currentNodeId,
  );
  const isBossAdvance = currentNode?.type === 'boss' && currentRun.zoneIndex < 2;

  const dialog = document.createElement('dialog');
  dialog.className = 'nb-dialog';
  document.body.appendChild(dialog);

  dialog.addEventListener('cancel', (ev) => {
    ev.preventDefault();
  });

  const render = () => {
    dialog.innerHTML = '';
    const activeBundle = currentRun.pendingReward ?? bundle;

    const banner = document.createElement('div');
    banner.className = 'nb-dialog-scene-banner';
    banner.style.backgroundImage = "url('/assets/scenes/scene_treasure_boss.jpg')";
    banner.innerHTML = `
      <div class="nb-dialog-scene-overlay">
        <div class="nb-dialog-title-group">
          <span class="nb-dialog-kicker">${isBossAdvance ? 'Sanctum Breached' : 'Spoils of Conquest'}</span>
          <h2 class="font-display">Claim Your Necromantic Spoils</h2>
        </div>
        <div style="display:flex; gap:0.45rem; align-items:center;">
          <span class="badge badge-gold">+${activeBundle.bonusEssence} Essence</span>
          ${
            activeBundle.bonusPhylacteryHeal
              ? `<span class="badge badge-crimson">+${activeBundle.bonusPhylacteryHeal} Chalice</span>`
              : ''
          }
        </div>
      </div>
    `;

    const body = document.createElement('div');
    body.className = 'nb-dialog-body';

    const sub = document.createElement('p');
    sub.className = 'inspector-sub';
    sub.style.margin = '0 0 1rem';
    sub.textContent = isBossAdvance
      ? 'Select one primary reward below before ascending to the next Basilica.'
      : 'Choose 1 of 3 primary rewards to empower your ascent.';
    body.appendChild(sub);

    // Optional Bonus Consumable Spoil
    if (activeBundle.bonusConsumableId) {
      const consDef = getConsumableDef(activeBundle.bonusConsumableId);
      const isClaimed = Boolean(activeBundle.consumableClaimed);
      const isFull = currentRun.consumables.length >= currentRun.maxConsumables;

      const consRow = document.createElement('div');
      consRow.className = 'modal-card';
      consRow.style.marginBottom = '1rem';
      consRow.style.flexDirection = 'row';
      consRow.style.alignItems = 'center';
      consRow.style.justifyContent = 'space-between';

      consRow.innerHTML = `
        <div style="display:flex; align-items:center; gap:0.75rem;">
          <span style="color:${consDef.accentColor}; display:inline-flex;">${getConsumableSvg(consDef.id, 24)}</span>
          <div>
            <div style="display:flex; align-items:center; gap:0.4rem;">
              <strong class="font-display">${consDef.name}</strong>
              <span class="badge badge-soul">Consumable Drop</span>
            </div>
            <div class="inspector-sub">${consDef.description}</div>
          </div>
        </div>
      `;

      const consBtn = document.createElement('button');
      consBtn.type = 'button';
      consBtn.className = isClaimed ? 'btn btn-sm btn-ghost' : 'btn btn-sm btn-gold';
      consBtn.disabled = isClaimed || isFull;
      consBtn.textContent = isClaimed
        ? 'Claimed'
        : isFull
          ? `Satchel Full (${currentRun.consumables.length}/${currentRun.maxConsumables})`
          : `Claim ${consDef.name}`;
      consBtn.addEventListener('click', () => {
        sound.playHarvest();
        currentRun = claimBonusConsumable(currentRun);
        onUpdateRun?.(currentRun);
        render();
      });

      consRow.appendChild(consBtn);
      body.appendChild(consRow);
    }

    const grid = document.createElement('div');
    grid.className = 'modal-grid';

    for (const choice of activeBundle.choices) {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'modal-card is-clickable';
      card.style.textAlign = 'left';
      card.style.color = 'var(--ink-ivory)';

      const kindBadge =
        choice.kind === 'relic' || choice.kind === 'upgrade_minion'
          ? 'badge-gold'
          : choice.kind === 'spell' || choice.kind === 'upgrade_spell' || choice.kind === 'souls'
            ? 'badge-soul'
            : 'badge-crimson';

      card.innerHTML = `
        <span class="badge ${kindBadge}">${choice.kind.replace('_', ' ').toUpperCase()}</span>
        <strong class="font-display" style="font-size:0.98rem;">${choice.title}</strong>
        <p class="inspector-sub" style="margin:0; flex:1;">${choice.description}</p>
        <span class="text-gold" style="font-size:0.78rem; font-weight:700; margin-top:0.35rem;">Claim Reward &rarr;</span>
      `;

      card.addEventListener('mouseenter', () => sound.playHover());
      card.addEventListener('click', () => {
        sound.playHarvest();
        let nextRun = claimReward(currentRun, choice.id);
        if (isBossAdvance) {
          nextRun = advanceToNextZone(nextRun);
        }
        dialog.close();
        dialog.remove();
        onClaimed(nextRun);
      });

      grid.appendChild(card);
    }

    body.appendChild(grid);

    const footer = document.createElement('div');
    footer.className = 'nb-dialog-footer';
    footer.innerHTML = `
      <span class="inspector-sub">Total Bone Essence: <strong class="text-gold font-mono">${currentRun.essence}</strong></span>
      <span class="inspector-sub">Satchel: <strong class="font-mono">${currentRun.consumables.length}/${currentRun.maxConsumables}</strong></span>
    `;

    dialog.append(banner, body, footer);
  };

  render();
  dialog.showModal();
}
