import type { SoundEngine } from '../audio/synth.ts';
import { getAspectDef, getRelicDef, getSpellDef } from '../data/index.ts';
import type { AspectId, Difficulty, MetaProfile, RunState } from '../engine/types.ts';

export interface EndScreenCallbacks {
  onReturnToTitle: () => void;
  onNewDescent: (aspectId: AspectId, difficulty: Difficulty) => void;
}

export function renderEndScreen(
  container: HTMLElement,
  opts: {
    run: RunState;
    meta: MetaProfile;
    victory: boolean;
    defeatReason?: string;
    sound: SoundEngine;
    callbacks: EndScreenCallbacks;
  },
): void {
  const { run, meta, victory, defeatReason, sound, callbacks } = opts;
  const aspect = getAspectDef(run.aspectId);

  container.innerHTML = '';

  const screen = document.createElement('div');
  screen.className = 'end-screen';

  const card = document.createElement('div');
  card.className = 'end-card';

  const header = document.createElement('div');
  header.style.display = 'flex';
  header.style.flexDirection = 'column';
  header.style.gap = '0.35rem';
  header.innerHTML = `
    <span class="nb-dialog-kicker" style="color:${victory ? 'var(--gold-bright)' : 'var(--crimson-bright)'}">
      ${victory ? 'Dawn Crusade Broken' : 'Chalice Extinguished'}
    </span>
    <h1 class="font-display" style="font-size:2rem; color:${victory ? 'var(--gold-bright)' : 'var(--crimson-bright)'}">
      ${victory ? 'TOTAL NECROBREACH VICTORY' : 'PENITENCE ENDED'}
    </h1>
    <p class="inspector-sub" style="margin:0;">
      ${
        victory
          ? `The ${aspect.name} has shattered the Radiant Cathedral and raised an eternal dominion.`
          : defeatReason ?? `Your ascent fell in Act ${run.zoneIndex + 1} (${aspect.name}).`
      }
    </p>
  `;

  const runStats = document.createElement('div');
  runStats.className = 'end-stats-grid';
  runStats.innerHTML = `
    <div class="end-stat-box">
      <span class="spire-label">Act Reached</span>
      <strong class="spire-val text-gold">${run.zoneIndex + 1} / 3 (Fl ${run.floor})</strong>
    </div>
    <div class="end-stat-box">
      <span class="spire-label">Battles Won</span>
      <strong class="spire-val text-ivory">${run.stats.battlesWon}</strong>
    </div>
    <div class="end-stat-box">
      <span class="spire-label">Crusaders Slain</span>
      <strong class="spire-val">${run.stats.kills}</strong>
    </div>
    <div class="end-stat-box">
      <span class="spire-label">Vessels Raised</span>
      <strong class="spire-val text-gold">${run.stats.raised}</strong>
    </div>
    <div class="end-stat-box">
      <span class="spire-label">Detonations</span>
      <strong class="spire-val text-crimson">${run.stats.detonations}</strong>
    </div>
    <div class="end-stat-box">
      <span class="spire-label">Friendly Fire</span>
      <strong class="spire-val text-crimson">${run.stats.friendlyFireHits}</strong>
    </div>
  `;

  const kitSection = document.createElement('div');
  kitSection.className = 'inspector-section';
  const relicsHtml = run.relicIds
    .map((id) => `<span class="badge badge-gold">${getRelicDef(id).name}</span>`)
    .join('');
  const spellsHtml = run.spellIds
    .map((id) => {
      const upgraded = run.upgradedSpells.includes(id);
      return `<span class="badge badge-occult">${getSpellDef(id).name}${upgraded ? ' +' : ''}</span>`;
    })
    .join('');

  kitSection.innerHTML = `
    <div class="inspector-heading">Final Arsenal</div>
    <div style="display:flex; flex-wrap:wrap; gap:0.35rem;">${relicsHtml}</div>
    <div style="display:flex; flex-wrap:wrap; gap:0.35rem; margin-top:0.35rem;">${spellsHtml}</div>
  `;

  const metaSection = document.createElement('div');
  metaSection.className = 'inspector-section';
  metaSection.innerHTML = `
    <div class="inspector-heading">Archive Tally</div>
    <div style="display:flex; gap:0.45rem; flex-wrap:wrap;">
      <span class="badge">Total Runs: ${meta.totalRuns}</span>
      <span class="badge badge-gold">Victories: ${meta.victories}</span>
      <span class="badge badge-crimson">Best Act: ${meta.bestZoneReached}/3</span>
      <span class="badge badge-gold">Best Score: ${meta.bestScore}</span>
      <span class="badge">Essence Bank: ${meta.darkEssenceBank}</span>
    </div>
  `;

  const actions = document.createElement('div');
  actions.style.display = 'flex';
  actions.style.justifyContent = 'flex-end';
  actions.style.gap = '0.75rem';
  actions.style.flexWrap = 'wrap';

  const titleBtn = document.createElement('button');
  titleBtn.className = 'btn';
  titleBtn.textContent = 'Return to Gate';
  titleBtn.addEventListener('click', () => {
    sound.playClick();
    callbacks.onReturnToTitle();
  });

  const retryBtn = document.createElement('button');
  retryBtn.className = 'btn btn-crimson btn-lg';
  retryBtn.textContent = 'New Descent';
  retryBtn.addEventListener('click', () => {
    sound.playRaise();
    callbacks.onNewDescent(run.aspectId, run.difficulty);
  });

  actions.append(titleBtn, retryBtn);
  card.append(header, runStats, kitSection, metaSection, actions);
  screen.appendChild(card);
  container.appendChild(screen);
}
