import type { SoundEngine } from '../audio/synth.ts';
import { ASPECTS } from '../data/index.ts';
import type { MetaProfile, RunState } from '../engine/types.ts';

export interface TitleScreenCallbacks {
  onOpenAspectSelect: () => void;
  onContinueRun: () => void;
  onOpenCodex: () => void;
  onAudioChanged?: () => void;
}

export function renderTitleScreen(
  container: HTMLElement,
  opts: {
    savedRun: RunState | null;
    meta: MetaProfile;
    sound: SoundEngine;
    callbacks: TitleScreenCallbacks;
  },
): void {
  const { savedRun, meta, sound, callbacks } = opts;

  const draw = () => {
    container.innerHTML = '';

    const screen = document.createElement('div');
    screen.className = 'title-screen';

    // Drifting ash embers canvas
    const emberCanvas = document.createElement('canvas');
    emberCanvas.className = 'title-embers-canvas';
    screen.appendChild(emberCanvas);

    const wrap = document.createElement('div');
    wrap.className = 'title-container';

    const crest = document.createElement('header');
    crest.className = 'title-crest';
    crest.innerHTML = `
      <span class="title-kicker">Tactical Necromantic Penitence</span>
      <h1 class="title-logo">NECROBREACH</h1>
      <p class="title-subtitle">
        Ascend three crimson basilicas of the Dawn Crusade. Raise mangled corpses, detonate the fallen,
        and turn telegraphed crusade wrath against its own zealots.
      </p>
    `;

    const menuStack = document.createElement('nav');
    menuStack.className = 'title-menu-stack';

    if (savedRun && savedRun.status !== 'victory' && savedRun.status !== 'defeat') {
      const savedAspect = ASPECTS[savedRun.aspectId];
      const floorInZone = savedRun.floor > 0 ? ((savedRun.floor - 1) % 11) + 1 : 0;
      const contBtn = document.createElement('button');
      contBtn.type = 'button';
      contBtn.className = 'btn btn-crimson title-menu-btn title-continue-btn';
      contBtn.innerHTML = `
        <span>Continue Descent</span>
        <span class="title-continue-sub">${savedAspect?.name ?? savedRun.aspectId} · Act ${savedRun.zoneIndex + 1} · ${floorInZone > 0 ? `Fl ${floorInZone}/11` : 'Gate'}</span>
      `;
      contBtn.addEventListener('mouseenter', () => sound.playHover());
      contBtn.addEventListener('click', () => {
        sound.playClick();
        callbacks.onContinueRun();
      });
      menuStack.appendChild(contBtn);
    }

    const newBtn = document.createElement('button');
    newBtn.type = 'button';
    newBtn.className = 'btn btn-gold title-menu-btn';
    newBtn.textContent = 'New Descent';
    newBtn.addEventListener('mouseenter', () => sound.playHover());
    newBtn.addEventListener('click', () => {
      sound.playClick();
      callbacks.onOpenAspectSelect();
    });
    menuStack.appendChild(newBtn);

    const codexBtn = document.createElement('button');
    codexBtn.type = 'button';
    codexBtn.className = 'btn title-menu-btn';
    codexBtn.textContent = 'Grimoire Compendium';
    codexBtn.addEventListener('mouseenter', () => sound.playHover());
    codexBtn.addEventListener('click', () => {
      sound.playClick();
      callbacks.onOpenCodex();
    });
    menuStack.appendChild(codexBtn);

    const audioRow = document.createElement('div');
    audioRow.style.display = 'grid';
    audioRow.style.gridTemplateColumns = '1fr 1fr';
    audioRow.style.gap = '0.5rem';

    const muteBtn = document.createElement('button');
    muteBtn.type = 'button';
    muteBtn.className = 'btn btn-ghost';
    muteBtn.textContent = sound.isMuted() ? 'Audio: Muted' : 'Audio: On';
    muteBtn.addEventListener('click', () => {
      sound.toggleMute();
      sound.playClick();
      callbacks.onAudioChanged?.();
      draw();
    });

    const musicBtn = document.createElement('button');
    musicBtn.type = 'button';
    musicBtn.className = 'btn btn-ghost';
    musicBtn.textContent = sound.isMusicOn() ? 'Music: On' : 'Music: Off';
    musicBtn.addEventListener('click', () => {
      sound.toggleMusic();
      sound.playClick();
      callbacks.onAudioChanged?.();
      draw();
    });

    audioRow.append(muteBtn, musicBtn);
    menuStack.appendChild(audioRow);

    const metaTally = document.createElement('div');
    metaTally.className = 'title-meta-tally';
    metaTally.innerHTML = `
      <span class="badge">Runs: <strong class="font-mono">${meta.totalRuns}</strong></span>
      <span class="badge badge-gold">Victories: <strong class="font-mono">${meta.victories}</strong></span>
      <span class="badge badge-crimson">Best Act: <strong class="font-mono">${meta.bestZoneReached}/3</strong></span>
      <span class="badge badge-gold">Best Score: <strong class="font-mono">${meta.bestScore}</strong></span>
      <span class="badge">Slain: <strong class="font-mono">${meta.totalKills}</strong></span>
    `;

    wrap.append(crest, menuStack, metaTally);
    screen.appendChild(wrap);
    container.appendChild(screen);

    // Animate drifting ash embers while screen is mounted
    const ctx = emberCanvas.getContext('2d');
    if (ctx && typeof requestAnimationFrame !== 'undefined') {
      const resize = () => {
        emberCanvas.width = screen.clientWidth || window.innerWidth;
        emberCanvas.height = screen.clientHeight || window.innerHeight;
      };
      resize();

      const embers = Array.from({ length: 48 }, () => ({
        x: Math.random() * emberCanvas.width,
        y: Math.random() * emberCanvas.height,
        vx: (Math.random() - 0.5) * 18,
        vy: -14 - Math.random() * 28,
        size: 1.2 + Math.random() * 2.4,
        alpha: 0.25 + Math.random() * 0.55,
        crimson: Math.random() < 0.45,
      }));

      let last = performance.now();
      const tick = (now: number) => {
        if (!screen.isConnected) return;
        const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
        last = now;
        if (emberCanvas.width !== screen.clientWidth || emberCanvas.height !== screen.clientHeight) {
          resize();
        }
        ctx.clearRect(0, 0, emberCanvas.width, emberCanvas.height);
        for (const e of embers) {
          e.x += e.vx * dt + Math.sin(now * 0.001 + e.y * 0.02) * 8 * dt;
          e.y += e.vy * dt;
          if (e.y < -8) {
            e.y = emberCanvas.height + 8;
            e.x = Math.random() * emberCanvas.width;
          }
          ctx.fillStyle = e.crimson
            ? `rgba(220, 68, 56, ${e.alpha})`
            : `rgba(218, 175, 110, ${e.alpha * 0.7})`;
          ctx.fillRect(Math.round(e.x), Math.round(e.y), e.size, e.size);
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }
  };

  draw();
}
