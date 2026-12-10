import type { SoundEngine } from '../audio/synth.ts';
import { getConsumableDef } from '../data/index.ts';
import { buyShopItem, rerollShop } from '../engine/run.ts';
import type { RunState } from '../engine/types.ts';
import { getConsumableSvg } from './topBar.ts';

export function showShopModal(opts: {
  run: RunState;
  sound: SoundEngine;
  onUpdateRun: (nextRun: RunState) => void;
  onLeave: (finalRun: RunState) => void;
}): void {
  const { sound, onUpdateRun, onLeave } = opts;
  let currentRun = opts.run;

  const dialog = document.createElement('dialog');
  dialog.className = 'nb-dialog';
  document.body.appendChild(dialog);

  const leaveShop = () => {
    const exited: RunState = {
      ...currentRun,
      pendingShop: undefined,
      status: 'map',
    };
    dialog.close();
    dialog.remove();
    onLeave(exited);
  };

  dialog.addEventListener('cancel', (ev) => {
    ev.preventDefault();
    sound.playClick();
    leaveShop();
  });

  const render = () => {
    dialog.innerHTML = '';
    const shop = currentRun.pendingShop;
    if (!shop) {
      leaveShop();
      return;
    }

    const satchelFull = currentRun.consumables.length >= currentRun.maxConsumables;

    const banner = document.createElement('div');
    banner.className = 'nb-dialog-scene-banner';
    banner.style.backgroundImage = "url('/assets/scenes/scene_shop_event.jpg')";
    banner.innerHTML = `
      <div class="nb-dialog-scene-overlay">
        <div class="nb-dialog-title-group">
          <span class="nb-dialog-kicker">Merchant’s Rug &amp; Relic Hooks</span>
          <h2 class="font-display">The Bone Broker</h2>
        </div>
        <div style="display:flex; gap:0.45rem; align-items:center;">
          <span class="badge badge-gold">Essence: <strong class="font-mono">${currentRun.essence}</strong></span>
          <span class="badge badge-soul">Satchel ${currentRun.consumables.length}/${currentRun.maxConsumables}</span>
          <span class="badge badge-crimson">Chalice ${currentRun.phylacteryIntegrity}/${currentRun.maxPhylacteryIntegrity}</span>
        </div>
      </div>
    `;

    const body = document.createElement('div');
    body.className = 'nb-dialog-body';

    const grid = document.createElement('div');
    grid.className = 'modal-grid';

    for (const item of shop.items) {
      const canAfford = currentRun.essence >= item.cost;
      const isConsumable = item.kind === 'consumable' && item.consumableId;
      const blockedBySatchel = Boolean(isConsumable && satchelFull);
      const disabled = item.purchased || !canAfford || blockedBySatchel;

      const card = document.createElement('div');
      card.className = `modal-card${disabled ? ' is-disabled' : ''}`;

      const kindBadge =
        item.kind === 'relic' || item.kind === 'upgrade_minion'
          ? 'badge-gold'
          : item.kind === 'spell' || item.kind === 'upgrade_spell' || isConsumable
            ? 'badge-soul'
            : 'badge-crimson';

      const consDef = item.consumableId ? getConsumableDef(item.consumableId) : null;

      card.innerHTML = `
        <div style="display:flex; justify-content:space-between; align-items:center; gap:0.4rem;">
          <span class="badge ${kindBadge}">${item.kind.replace('_', ' ').toUpperCase()}</span>
          <span class="badge badge-gold font-mono">${item.cost} Essence</span>
        </div>
        <div style="display:flex; align-items:center; gap:0.45rem;">
          ${
            consDef
              ? `<span style="color:${consDef.accentColor}; display:inline-flex;">${getConsumableSvg(consDef.id, 18)}</span>`
              : ''
          }
          <strong class="font-display" style="font-size:0.96rem;">${item.title}</strong>
        </div>
        <p class="inspector-sub" style="margin:0; flex:1;">${item.description}</p>
      `;

      const buyBtn = document.createElement('button');
      buyBtn.type = 'button';
      buyBtn.className = item.purchased ? 'btn btn-sm btn-ghost' : 'btn btn-sm btn-gold';
      buyBtn.disabled = disabled;
      buyBtn.title = blockedBySatchel
        ? `Consumable satchel is full (${currentRun.consumables.length}/${currentRun.maxConsumables})`
        : item.description;
      buyBtn.textContent = item.purchased
        ? 'Purchased'
        : blockedBySatchel
          ? `Satchel Full (${currentRun.consumables.length}/${currentRun.maxConsumables})`
          : canAfford
            ? `Acquire (${item.cost})`
            : `Need ${item.cost} Essence`;

      buyBtn.addEventListener('click', () => {
        sound.playHarvest();
        currentRun = buyShopItem(currentRun, item.id);
        onUpdateRun(currentRun);
        render();
      });

      card.appendChild(buyBtn);
      grid.appendChild(card);
    }

    body.appendChild(grid);

    const footer = document.createElement('div');
    footer.className = 'nb-dialog-footer';

    const rerollBtn = document.createElement('button');
    rerollBtn.type = 'button';
    rerollBtn.className = 'btn btn-occult';
    rerollBtn.disabled = currentRun.essence < shop.rerollCost;
    rerollBtn.textContent = `Reroll Stock (${shop.rerollCost} Essence)`;
    rerollBtn.addEventListener('click', () => {
      sound.playSpell();
      currentRun = rerollShop(currentRun);
      onUpdateRun(currentRun);
      render();
    });

    const leaveBtn = document.createElement('button');
    leaveBtn.type = 'button';
    leaveBtn.className = 'btn btn-primary';
    leaveBtn.textContent = 'Leave Broker [Esc]';
    leaveBtn.addEventListener('click', () => {
      sound.playClick();
      leaveShop();
    });

    footer.append(rerollBtn, leaveBtn);
    dialog.append(banner, body, footer);
  };

  render();
  dialog.showModal();
}
