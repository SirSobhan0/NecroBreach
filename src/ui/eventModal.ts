import type { SoundEngine } from '../audio/synth.ts';
import { getEventDef } from '../data/index.ts';
import { applyEventChoice } from '../engine/run.ts';
import type { RunState } from '../engine/types.ts';

export function showEventModal(opts: {
  run: RunState;
  eventId: string;
  sound: SoundEngine;
  onComplete: (nextRun: RunState, triggerAmbush: boolean) => void;
}): void {
  const { run, eventId, sound, onComplete } = opts;
  const eventDef = getEventDef(eventId);

  const dialog = document.createElement('dialog');
  dialog.className = 'nb-dialog';
  document.body.appendChild(dialog);

  let resolvedOutcome: { run: RunState; outcomeText: string; triggerAmbush: boolean } | null = null;

  dialog.addEventListener('cancel', (ev) => {
    ev.preventDefault();
    if (resolvedOutcome) finish();
  });

  const finish = () => {
    if (!resolvedOutcome) return;
    dialog.close();
    dialog.remove();
    onComplete(resolvedOutcome.run, resolvedOutcome.triggerAmbush);
  };

  const render = () => {
    dialog.innerHTML = '';

    const banner = document.createElement('div');
    banner.className = 'nb-dialog-scene-banner';
    banner.style.backgroundImage = "url('/assets/scenes/scene_shop_event.jpg')";
    banner.innerHTML = `
      <div class="nb-dialog-scene-overlay">
        <div class="nb-dialog-title-group">
          <span class="nb-dialog-kicker">Curio &amp; Omen</span>
          <h2 class="font-display">${eventDef.title}</h2>
        </div>
        <div style="display:flex; gap:0.4rem; align-items:center;">
          <span class="badge badge-crimson">Chalice ${run.phylacteryIntegrity}/${run.maxPhylacteryIntegrity}</span>
          <span class="badge badge-gold">Essence ${run.essence}</span>
          <span class="badge badge-occult">Souls ${run.startingSouls}/${run.maxSouls}</span>
        </div>
      </div>
    `;

    const body = document.createElement('div');
    body.className = 'nb-dialog-body';

    const story = document.createElement('p');
    story.style.margin = '0 0 1.1rem';
    story.style.lineHeight = '1.6';
    story.style.color = 'var(--ink-ivory)';
    story.textContent = resolvedOutcome ? resolvedOutcome.outcomeText : eventDef.body;
    body.appendChild(story);

    if (!resolvedOutcome) {
      const choicesWrap = document.createElement('div');
      choicesWrap.style.display = 'flex';
      choicesWrap.style.flexDirection = 'column';
      choicesWrap.style.gap = '0.6rem';

      eventDef.choices.forEach((choice, idx) => {
        const lacksHp = choice.requiresHp !== undefined && run.necromancerMaxHp < choice.requiresHp;
        const lacksSouls =
          choice.requiresSouls !== undefined && run.startingSouls < choice.requiresSouls;
        const disabled = lacksHp || lacksSouls;

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `modal-card ${disabled ? 'is-disabled' : 'is-clickable'}`;
        btn.style.textAlign = 'left';
        btn.style.color = 'var(--ink-ivory)';
        btn.disabled = disabled;

        const reqParts: string[] = [];
        if (choice.requiresHp !== undefined) reqParts.push(`Requires Max HP ${choice.requiresHp}`);
        if (choice.requiresSouls !== undefined) reqParts.push(`Requires ${choice.requiresSouls} Starting Souls`);

        btn.innerHTML = `
          <div style="display:flex; align-items:center; justify-content:space-between; gap:0.5rem;">
            <strong class="font-display" style="font-size:0.94rem;">${choice.label}</strong>
            ${reqParts.length ? `<span class="badge badge-crimson">${reqParts.join(' · ')}</span>` : ''}
          </div>
          <span class="inspector-sub">${choice.description}</span>
        `;

        if (!disabled) {
          btn.addEventListener('mouseenter', () => sound.playHover());
          btn.addEventListener('click', () => {
            sound.playSpell();
            const result = applyEventChoice(run, eventId, idx);
            resolvedOutcome = {
              run: result.run,
              outcomeText: result.outcomeText,
              triggerAmbush: Boolean(result.triggerAmbush),
            };
            render();
          });
        }

        choicesWrap.appendChild(btn);
      });

      body.appendChild(choicesWrap);
    } else {
      const tag = document.createElement('div');
      tag.className = `badge ${resolvedOutcome.triggerAmbush ? 'badge-crimson' : 'badge-gold'}`;
      tag.textContent = resolvedOutcome.triggerAmbush
        ? 'Ambush Triggered — Prepare for Battle!'
        : 'Omen Sealed';
      body.appendChild(tag);
    }

    const footer = document.createElement('div');
    footer.className = 'nb-dialog-footer';
    const hint = document.createElement('span');
    hint.className = 'inspector-sub';
    hint.textContent = resolvedOutcome
      ? resolvedOutcome.triggerAmbush
        ? 'Crusade zealots close in around you.'
        : 'Return to the sanctum map.'
      : 'Choose your pact carefully.';
    footer.appendChild(hint);

    if (resolvedOutcome) {
      const contBtn = document.createElement('button');
      contBtn.type = 'button';
      contBtn.className = resolvedOutcome.triggerAmbush ? 'btn btn-crimson' : 'btn btn-primary';
      contBtn.textContent = resolvedOutcome.triggerAmbush ? 'Enter Ambush Battle' : 'Continue';
      contBtn.addEventListener('click', () => {
        sound.playClick();
        finish();
      });
      footer.appendChild(contBtn);
    }

    dialog.append(banner, body, footer);
  };

  render();
  dialog.showModal();
}
