import type { SoundEngine } from '../audio/synth.ts';
import { ASPECTS, getMinionDef, getRelicDef, getSpellDef } from '../data/index.ts';
import type { AspectDef, AspectId, Difficulty } from '../engine/types.ts';

export interface AspectSelectCallbacks {
  onBack: () => void;
  onEmbark: (aspectId: AspectId, difficulty: Difficulty) => void;
}

function getPortraitSrc(aspect: AspectDef): string {
  return aspect.portraitPath ?? `/assets/portraits/aspect_${aspect.id}.jpg`;
}

export function renderAspectSelectScreen(
  container: HTMLElement,
  opts: {
    sound: SoundEngine;
    initialAspect?: AspectId;
    initialDifficulty?: Difficulty;
    callbacks: AspectSelectCallbacks;
  },
): void {
  const { sound, callbacks } = opts;
  const aspects: AspectDef[] = Object.values(ASPECTS);

  let selectedAspectId: AspectId = opts.initialAspect ?? aspects[0]?.id ?? 'bone_sovereign';
  let selectedDifficulty: Difficulty = opts.initialDifficulty ?? 'acolyte';

  const draw = () => {
    container.innerHTML = '';
    const active = ASPECTS[selectedAspectId] ?? aspects[0];
    const relic = getRelicDef(active.startingRelicId);
    const startingMinions = active.startingMinions.map((id) => getMinionDef(id));
    const startingSpells = active.startingSpells.map((id) => getSpellDef(id));

    const screen = document.createElement('div');
    screen.className = 'aspect-select-screen';

    // Top Header
    const header = document.createElement('header');
    header.className = 'aspect-select-header';
    header.innerHTML = `
      <div>
        <span class="nb-dialog-kicker">Rite of Embodiment</span>
        <h2 class="font-display" style="font-size:1.35rem;">Choose Your Necromantic Aspect</h2>
      </div>
    `;
    const backBtn = document.createElement('button');
    backBtn.type = 'button';
    backBtn.className = 'btn btn-ghost';
    backBtn.textContent = '← Return to Gate';
    backBtn.addEventListener('click', () => {
      sound.playClick();
      callbacks.onBack();
    });
    header.appendChild(backBtn);

    // Center Stage: Left Lore Plaque + Right Framed Portrait
    const stage = document.createElement('main');
    stage.className = 'aspect-select-stage';

    const plaque = document.createElement('section');
    plaque.className = 'iron-panel aspect-lore-plaque';
    plaque.innerHTML = `
      <div>
        <span class="nb-dialog-kicker">${active.title}</span>
        <h1 class="font-display" style="font-size:1.75rem; color:var(--gold-bright);">${active.name}</h1>
      </div>
      <p class="inspector-sub" style="margin:0; font-size:0.86rem; line-height:1.55;">${active.description}</p>

      <div style="display:flex; gap:0.45rem; flex-wrap:wrap;">
        <span class="badge badge-ivory">Max HP ${active.startingHp}</span>
        <span class="badge badge-soul">Spectral Souls ${active.startingSouls}/${active.maxSouls}</span>
        <span class="badge badge-gold">Chalice ${active.startingPhylactery}</span>
      </div>

      <div class="inspector-section">
        <div class="inspector-heading"><span>Covenant Passive</span></div>
        <strong class="text-gold">${active.passiveName}</strong>
        <p class="inspector-sub" style="margin:0;">${active.passiveDescription}</p>
      </div>

      <div class="inspector-section">
        <div class="inspector-heading"><span>Starting Relic</span></div>
        <strong class="text-gold">${relic.name}</strong>
        <p class="inspector-sub" style="margin:0;">${relic.description}</p>
      </div>

      <div class="inspector-section">
        <div class="inspector-heading"><span>Starting Retinue &amp; Grimoire</span></div>
        <div style="font-size:0.78rem; color:var(--ink-parchment);">
          <strong>Vessel:</strong> ${startingMinions
            .map((m) => `${m.name} (${m.hp} HP, ${m.abilities.map((a) => a.name).join(' / ')})`)
            .join(', ')}
        </div>
        <div style="display:flex; flex-wrap:wrap; gap:0.35rem; margin-top:0.25rem;">
          ${startingSpells.map((s) => `<span class="badge badge-soul">${s.name} (${s.soulCost}S)</span>`).join('')}
        </div>
      </div>
    `;

    const portraitFrame = document.createElement('div');
    portraitFrame.className = 'aspect-portrait-frame';
    portraitFrame.innerHTML = `
      <img class="aspect-portrait-img" src="${getPortraitSrc(active)}" alt="${active.name}" />
      <div class="aspect-portrait-vignette">
        <div>
          <span class="badge badge-crimson" style="margin-bottom:0.35rem;">${active.title}</span>
          <h2 class="font-display" style="font-size:1.65rem;">${active.name}</h2>
        </div>
      </div>
    `;

    stage.append(plaque, portraitFrame);

    // Bottom Footer: 3 Medallions + Difficulty + Embark CTA
    const footer = document.createElement('footer');
    footer.className = 'aspect-select-footer';

    const medallions = document.createElement('div');
    medallions.className = 'aspect-medallion-row';
    for (const asp of aspects) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `aspect-medallion${asp.id === selectedAspectId ? ' is-selected' : ''}`;
      btn.innerHTML = `
        <img class="aspect-medallion-thumb" src="${getPortraitSrc(asp)}" alt="${asp.name}" />
        <div style="text-align:left;">
          <div class="font-display" style="font-size:0.84rem; font-weight:700;">${asp.name}</div>
          <div style="font-size:0.69rem; color:var(--ink-muted);">${asp.title}</div>
        </div>
      `;
      btn.addEventListener('mouseenter', () => sound.playHover());
      btn.addEventListener('click', () => {
        sound.playClick();
        selectedAspectId = asp.id;
        draw();
      });
      medallions.appendChild(btn);
    }

    const embarkGroup = document.createElement('div');
    embarkGroup.style.display = 'flex';
    embarkGroup.style.alignItems = 'center';
    embarkGroup.style.gap = '0.85rem';
    embarkGroup.style.flexWrap = 'wrap';

    const toggle = document.createElement('div');
    toggle.className = 'difficulty-toggle';

    const acolyteBtn = document.createElement('button');
    acolyteBtn.type = 'button';
    acolyteBtn.className = `diff-btn${selectedDifficulty === 'acolyte' ? ' is-selected' : ''}`;
    acolyteBtn.textContent = 'Acolyte';
    acolyteBtn.addEventListener('click', () => {
      sound.playClick();
      selectedDifficulty = 'acolyte';
      draw();
    });

    const tormentBtn = document.createElement('button');
    tormentBtn.type = 'button';
    tormentBtn.className = `diff-btn is-torment${selectedDifficulty === 'torment' ? ' is-selected' : ''}`;
    tormentBtn.textContent = 'Torment';
    tormentBtn.title = 'Harsher spawns & tighter Chalice Integrity';
    tormentBtn.addEventListener('click', () => {
      sound.playClick();
      selectedDifficulty = 'torment';
      draw();
    });

    toggle.append(acolyteBtn, tormentBtn);

    const embarkBtn = document.createElement('button');
    embarkBtn.type = 'button';
    embarkBtn.className = 'btn btn-crimson btn-lg';
    embarkBtn.textContent = 'Embark →';
    embarkBtn.addEventListener('mouseenter', () => sound.playHover());
    embarkBtn.addEventListener('click', () => {
      sound.playRaise();
      callbacks.onEmbark(selectedAspectId, selectedDifficulty);
    });

    embarkGroup.append(toggle, embarkBtn);
    footer.append(medallions, embarkGroup);

    screen.append(header, stage, footer);
    container.appendChild(screen);
  };

  draw();
}
