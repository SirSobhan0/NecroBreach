import type { SoundEngine } from '../audio/synth.ts';
import { getBiomeDef } from '../data/index.ts';
import { getReachableNodes } from '../engine/run.ts';
import type { MapNodeType, RunState } from '../engine/types.ts';
import type { CodexTab } from './codexModal.ts';
import { createSpireTopBar } from './topBar.ts';

export interface MapScreenCallbacks {
  onEnterNode: (nodeId: string) => void;
  onDiscardConsumable?: (slotIndex: number) => void;
  onOpenSkills: () => void;
  onOpenCodex: (initialTab?: CodexTab) => void;
  onAbandonRun: () => void;
  onAudioChanged?: () => void;
}

const NODE_META: Record<
  MapNodeType,
  { label: string; desc: string; color: string; svg: string }
> = {
  skirmish: {
    label: 'Skirmish',
    desc: 'Crusade patrol guarding the lower halls.',
    color: '#d8c6a8',
    svg: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 20L19 5M15 4h5v5M4 4l15 15M4 9V4h5"/></svg>`,
  },
  elite: {
    label: 'Elite Bastion',
    desc: 'Heavy Crusade champions. High essence & relic spoils.',
    color: '#e5be73',
    svg: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3l3 4 4-2-1 5H6L5 5l4 2 3-4z"/><path d="M7 14c0 3.5 2 6 5 6s5-2.5 5-6v-2H7v2z"/><circle cx="10" cy="14" r="1" fill="currentColor"/><circle cx="14" cy="14" r="1" fill="currentColor"/></svg>`,
  },
  event: {
    label: 'Curio & Omen',
    desc: 'Unmarked shrine, forbidden relic, or sudden ambush.',
    color: '#c084fc',
    svg: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="9"/><path d="M9.5 9a2.5 2.5 0 1 1 3.8 2.1c-.8.5-1.3 1-1.3 1.9v.5"/><circle cx="12" cy="17" r="1" fill="currentColor"/></svg>`,
  },
  shop: {
    label: 'Bone Broker',
    desc: 'Trade Bone Essence for spells, relics & upgrades.',
    color: '#c89b4b',
    svg: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3v18M5 7h14M7 7l-3 7h6L7 7zm10 0l-3 7h6l-3-7zM8 21h8"/></svg>`,
  },
  shrine: {
    label: 'Bleeding Shrine',
    desc: 'Mend Phylactery, empower spells, or ascend minions.',
    color: '#ef4444',
    svg: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 3c2 3.5 4 5.5 4 8a4 4 0 1 1-8 0c0-2.5 2-4.5 4-8z"/><path d="M6 17h12l-1 4H7l-1-4z"/></svg>`,
  },
  treasure: {
    label: 'Reliquary Chest',
    desc: 'Chained iron coffer holding a Relic & Bone Essence.',
    color: '#f59e0b',
    svg: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="8" width="18" height="12" rx="2"/><path d="M3 12h18M7 8V6a5 5 0 0 1 10 0v2"/><circle cx="12" cy="15" r="1.4" fill="currentColor"/></svg>`,
  },
  altar: {
    label: 'Penitent Altar',
    desc: 'Sacrifice blood or vitality for forbidden power.',
    color: '#dc2626',
    svg: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 2v11M9 6h6"/><path d="M5 14h14l-2 7H7l-2-7z"/></svg>`,
  },
  boss: {
    label: 'Sanctum Boss',
    desc: 'Overthrow the Basilica Guardian to advance.',
    color: '#f87171',
    svg: `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M12 2l2.5 4.5L19 4l-1.5 6H6.5L5 4l4.5 2.5L12 2z"/><path d="M6 10h12v5a6 6 0 0 1-12 0v-5z"/><path d="M9 15l1.5 1.5L12 15l1.5 1.5L15 15"/></svg>`,
  },
};

const NODE_TYPES_ORDER: MapNodeType[] = [
  'skirmish',
  'elite',
  'event',
  'shop',
  'shrine',
  'treasure',
  'altar',
  'boss',
];

export function renderMapScreen(
  container: HTMLElement,
  opts: {
    run: RunState;
    sound: SoundEngine;
    callbacks: MapScreenCallbacks;
  },
): void {
  const { run, sound, callbacks } = opts;
  const zone = run.zones[run.zoneIndex];
  const biome = getBiomeDef(zone.biomeId);
  const reachable = getReachableNodes(run);
  const reachableIds = new Set(reachable.map((n) => n.id));
  const actRoman = ['I', 'II', 'III'][run.zoneIndex] ?? 'I';

  container.innerHTML = '';

  const screen = document.createElement('div');
  screen.className = 'map-screen';

  const topBar = createSpireTopBar({
    run,
    sound,
    onDiscardConsumable: callbacks.onDiscardConsumable,
    onOpenSkills: callbacks.onOpenSkills,
    onOpenCodex: callbacks.onOpenCodex,
    onAbandonRun: callbacks.onAbandonRun,
    onAudioChanged: callbacks.onAudioChanged,
  });

  const bodyLayout = document.createElement('div');
  bodyLayout.className = 'map-body-layout';

  const scrollViewport = document.createElement('main');
  scrollViewport.className = 'map-scroll-viewport';

  const banner = document.createElement('div');
  banner.className = 'map-biome-banner';
  banner.innerHTML = `
    <span class="nb-dialog-kicker">Act ${actRoman} · 11-Floor Spire Ascent</span>
    <h2 class="font-display" style="font-size:1.45rem; color:var(--gold-bright);">${biome.name} — ${biome.subtitle}</h2>
    <p class="inspector-sub" style="margin:0.2rem 0 0;">${biome.description}</p>
  `;

  const dagWidth = 960;
  const dagHeight = 1220;
  const parchment = document.createElement('div');
  parchment.className = 'map-parchment-frame';

  // Compute node positions for rows 0..10 (bottom row 0 -> top row 10)
  const posMap = new Map<string, { x: number; y: number }>();
  const bottomY = 1142;
  const topY = 74;
  const rowStep = (bottomY - topY) / 10;

  for (let r = 0; r <= 10; r++) {
    const y = bottomY - r * rowStep;
    const floorTag = document.createElement('div');
    floorTag.className = 'map-floor-label';
    floorTag.style.top = `${(y / dagHeight) * 100}%`;
    floorTag.textContent = r === 10 ? 'BOSS' : `FL ${r + 1}`;
    parchment.appendChild(floorTag);
  }

  for (const node of zone.nodes) {
    const y = bottomY - node.row * rowStep;
    const x =
      node.type === 'boss'
        ? dagWidth * 0.52
        : 112 + (Math.max(0, Math.min(5, node.col)) / 5) * (dagWidth - 190);
    posMap.set(node.id, { x, y });
  }

  // Hand-inked SVG paths
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('class', 'map-dag-svg');
  svg.setAttribute('viewBox', `0 0 ${dagWidth} ${dagHeight}`);
  svg.setAttribute('preserveAspectRatio', 'none');

  for (const node of zone.nodes) {
    const from = posMap.get(node.id);
    if (!from) continue;

    for (const nextId of node.nextIds) {
      const to = posMap.get(nextId);
      if (!to) continue;

      const path = document.createElementNS(svgNS, 'path');
      const midY = (from.y + to.y) / 2;
      path.setAttribute(
        'd',
        `M ${from.x} ${from.y} C ${from.x} ${midY}, ${to.x} ${midY}, ${to.x} ${to.y}`,
      );

      const isActive =
        (run.currentNodeId === node.id && reachableIds.has(nextId)) ||
        (run.currentNodeId === null && node.row === 0 && reachableIds.has(node.id));
      const isTraversed = node.completed && run.visitedNodeIds.includes(nextId);

      let cls = 'map-edge';
      if (isActive) cls += ' is-active';
      else if (isTraversed) cls += ' is-traversed';
      path.setAttribute('class', cls);
      svg.appendChild(path);
    }
  }
  parchment.appendChild(svg);

  // Node cards
  for (const node of zone.nodes) {
    const pos = posMap.get(node.id);
    if (!pos) continue;

    const isReachable = reachableIds.has(node.id);
    const isCurrent = run.currentNodeId === node.id;
    const isCompleted = node.completed;
    const meta = NODE_META[node.type];

    const btn = document.createElement('button');
    btn.type = 'button';
    let cls = `map-node-card type-${node.type}`;
    if (isReachable) cls += ' is-reachable';
    else if (isCompleted) cls += ' is-completed';
    else if (isCurrent) cls += ' is-current';
    else cls += ' is-locked';

    btn.className = cls;
    btn.style.left = `${(pos.x / dagWidth) * 100}%`;
    btn.style.top = `${(pos.y / dagHeight) * 100}%`;
    btn.disabled = !isReachable;
    btn.title = `${meta.label}: ${node.encounterTitle} — ${meta.desc}`;

    btn.innerHTML = `
      <div class="map-node-emblem" style="color:${meta.color};">
        ${meta.svg}
      </div>
      <div class="map-node-title">${node.type === 'boss' ? node.encounterTitle : meta.label}</div>
    `;

    if (isReachable) {
      btn.addEventListener('mouseenter', () => sound.playHover());
      btn.addEventListener('click', () => {
        sound.playClick();
        callbacks.onEnterNode(node.id);
      });
    }

    parchment.appendChild(btn);
  }

  scrollViewport.append(banner, parchment);

  // Pinned Right-Side Map Legend
  const legend = document.createElement('aside');
  legend.className = 'map-legend-sidebar';
  legend.innerHTML = `
    <div class="inspector-heading"><span>Basilica Legend</span><span>Act ${actRoman}</span></div>
    <p class="inspector-sub" style="margin:0;">Select a glowing gold node to ascend toward the Sanctum Boss.</p>
  `;

  const skillsBannerBtn = document.createElement('button');
  skillsBannerBtn.type = 'button';
  skillsBannerBtn.className = `btn btn-sm ${run.skillPoints > 0 ? 'btn-gold sp-pulse' : 'btn-occult'}`;
  skillsBannerBtn.textContent = `Skill Tree & Retinue (${run.skillPoints} SP)`;
  skillsBannerBtn.addEventListener('click', () => {
    sound.playClick();
    callbacks.onOpenSkills();
  });
  legend.appendChild(skillsBannerBtn);

  for (const type of NODE_TYPES_ORDER) {
    const meta = NODE_META[type];
    const item = document.createElement('div');
    item.className = 'legend-item';
    item.innerHTML = `
      <span style="color:${meta.color}; display:inline-flex; flex-shrink:0;">${meta.svg}</span>
      <div>
        <div style="font-size:0.76rem; font-weight:700; color:${meta.color};">${meta.label}</div>
        <div style="font-size:0.68rem; color:var(--ink-muted); line-height:1.25;">${meta.desc}</div>
      </div>
    `;
    legend.appendChild(item);
  }

  bodyLayout.append(scrollViewport, legend);
  screen.append(topBar, bodyLayout);
  container.appendChild(screen);

  // Auto-scroll smoothly to current reachable floor
  requestAnimationFrame(() => {
    const targetNode = reachable[0] ?? zone.nodes.find((n) => n.id === run.currentNodeId);
    if (targetNode) {
      const targetPos = posMap.get(targetNode.id);
      if (targetPos) {
        const desiredScroll = targetPos.y - scrollViewport.clientHeight * 0.55;
        scrollViewport.scrollTop = Math.max(0, desiredScroll);
      }
    } else {
      scrollViewport.scrollTop = scrollViewport.scrollHeight;
    }
  });
}
