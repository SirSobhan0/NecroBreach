import type { AnimationEvent, Coord, TileState } from '../engine/types.ts';
import { gridToScreen, type IsoViewport, type ScreenPoint } from './iso.ts';
import type { UnitVisualOverride } from './sprites.ts';

interface Particle {
  gridX: number;
  gridY: number;
  vx: number;
  vy: number;
  vz: number;
  z: number;
  gravity: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  shape: 'blood' | 'bone' | 'ash' | 'ember';
  rot: number;
  vRot: number;
}

interface ShockwaveRing {
  pos: Coord;
  life: number;
  maxLife: number;
  maxRadiusTiles: number;
  color: string;
  fillColor?: string;
}

interface LightPillar {
  pos: Coord;
  life: number;
  maxLife: number;
  color: string;
  secondaryColor: string;
}

interface ProjectileArc {
  from: Coord;
  to: Coord;
  life: number;
  maxLife: number;
  color: string;
  arcHeight: number;
}

interface SoulOrb {
  pos: Coord;
  life: number;
  maxLife: number;
  offsetX: number;
  color: string;
}

interface FloatingText {
  pos: Coord;
  text: string;
  color: string;
  life: number;
  maxLife: number;
  risePx: number;
  scale: number;
}

interface BannerOverlay {
  label: string;
  tone: 'player' | 'enemy' | 'warning' | 'victory' | 'defeat';
  life: number;
  maxLife: number;
}

interface AshMote {
  nx: number;
  ny: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  ember: boolean;
  phase: number;
}

interface VfxStep {
  event: AnimationEvent;
  elapsed: number;
  duration: number;
  started: boolean;
  onBatchComplete?: () => void;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - c, 3);
}

function easeInOutQuad(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
}

function tileElev(pos: Coord, tiles?: TileState[][]): number {
  if (!tiles) return 0;
  const gx = Math.max(0, Math.min(tiles[0]?.length ? tiles[0].length - 1 : 0, Math.round(pos.x)));
  const gy = Math.max(0, Math.min(tiles.length - 1, Math.round(pos.y)));
  return tiles[gy]?.[gx]?.height ?? 0;
}

export class VfxManager {
  private steps: VfxStep[] = [];
  private pendingResolvers: Array<() => void> = [];

  private particles: Particle[] = [];
  private rings: ShockwaveRing[] = [];
  private pillars: LightPillar[] = [];
  private arcs: ProjectileArc[] = [];
  private orbs: SoulOrb[] = [];
  private floatingTexts: FloatingText[] = [];
  private banner: BannerOverlay | null = null;
  private ashMotes: AshMote[] = [];

  private eclipseFlashTimer = 0;
  private eclipseFlashDuration = 0.55;
  private speedMultiplier: 1 | 2 = 1;

  private shakeIntensity = 0;
  private shakeTimer = 0;
  private timeAccum = 0;

  constructor() {
    for (let i = 0; i < 26; i++) {
      this.ashMotes.push({
        nx: Math.random(),
        ny: Math.random(),
        vx: 0.008 + Math.random() * 0.015,
        vy: -0.014 - Math.random() * 0.022,
        size: i % 5 === 0 ? 2.2 : 1.5,
        alpha: 0.25 + Math.random() * 0.4,
        ember: i % 4 === 0,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  setSpeedMultiplier(mult: 1 | 2): void {
    this.speedMultiplier = mult === 2 ? 2 : 1;
  }

  enqueue(events: AnimationEvent[]): Promise<void> {
    if (!events || events.length === 0) {
      return Promise.resolve();
    }

    return new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (!settled) {
          settled = true;
          const idx = this.pendingResolvers.indexOf(done);
          if (idx >= 0) this.pendingResolvers.splice(idx, 1);
          resolve();
        }
      };
      this.pendingResolvers.push(done);

      for (let i = 0; i < events.length; i++) {
        const ev = events[i];
        const isLast = i === events.length - 1;
        this.steps.push({
          event: ev,
          elapsed: 0,
          duration: this.getStepDuration(ev),
          started: false,
          onBatchComplete: isLast ? done : undefined,
        });
      }
    });
  }

  flushAndResolveAll(): void {
    this.steps = [];
    const resolvers = [...this.pendingResolvers];
    this.pendingResolvers = [];
    for (const resolve of resolvers) {
      resolve();
    }
  }

  hasActiveAnimations(): boolean {
    return (
      this.steps.length > 0 ||
      this.particles.length > 0 ||
      this.rings.length > 0 ||
      this.pillars.length > 0 ||
      this.arcs.length > 0 ||
      this.orbs.length > 0 ||
      this.floatingTexts.length > 0 ||
      this.banner !== null ||
      this.shakeTimer > 0
    );
  }

  update(rawDt: number): void {
    const dt = Math.min(Math.max(rawDt, 0), 0.05) * this.speedMultiplier;
    this.timeAccum += dt;

    if (this.eclipseFlashTimer > 0) {
      this.eclipseFlashTimer = Math.max(0, this.eclipseFlashTimer - dt);
    }

    // Drifting crypt ash & dim embers
    for (const m of this.ashMotes) {
      m.nx += (m.vx + Math.sin(this.timeAccum * 1.4 + m.phase) * 0.008) * dt;
      m.ny += m.vy * dt;
      if (m.ny < -0.02) m.ny = 1.02;
      if (m.nx > 1.02) m.nx = -0.02;
      if (m.nx < -0.02) m.nx = 1.02;
    }

    while (this.steps.length > 0) {
      const current = this.steps[0];
      if (!current.started) {
        current.started = true;
        this.onStepStart(current.event);
      }
      current.elapsed += dt;
      if (current.elapsed >= current.duration) {
        this.steps.shift();
        if (current.onBatchComplete) {
          current.onBatchComplete();
        }
      } else {
        break;
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      p.gridX += p.vx * dt;
      p.gridY += p.vy * dt;
      p.z += p.vz * dt;
      p.vz -= p.gravity * dt;
      p.rot += p.vRot * dt;
      if (p.z < 0) {
        p.z = 0;
        p.vx *= 0.45;
        p.vy *= 0.45;
        p.vz = 0;
      }
    }

    for (let i = this.rings.length - 1; i >= 0; i--) {
      this.rings[i].life += dt;
      if (this.rings[i].life >= this.rings[i].maxLife) {
        this.rings.splice(i, 1);
      }
    }

    for (let i = this.pillars.length - 1; i >= 0; i--) {
      this.pillars[i].life += dt;
      if (this.pillars[i].life >= this.pillars[i].maxLife) {
        this.pillars.splice(i, 1);
      }
    }

    for (let i = this.arcs.length - 1; i >= 0; i--) {
      this.arcs[i].life += dt;
      if (this.arcs[i].life >= this.arcs[i].maxLife) {
        this.arcs.splice(i, 1);
      }
    }

    for (let i = this.orbs.length - 1; i >= 0; i--) {
      this.orbs[i].life += dt;
      if (this.orbs[i].life >= this.orbs[i].maxLife) {
        this.orbs.splice(i, 1);
      }
    }

    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      this.floatingTexts[i].life += dt;
      if (this.floatingTexts[i].life >= this.floatingTexts[i].maxLife) {
        this.floatingTexts.splice(i, 1);
      }
    }

    if (this.banner) {
      this.banner.life += dt;
      if (this.banner.life >= this.banner.maxLife) {
        this.banner = null;
      }
    }

    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - dt);
      if (this.shakeTimer === 0) {
        this.shakeIntensity = 0;
      }
    }
  }

  getScreenShakeOffset(): ScreenPoint {
    if (this.shakeTimer <= 0 || this.shakeIntensity <= 0) {
      return { x: 0, y: 0 };
    }
    const decay = Math.min(1, this.shakeTimer / 0.25);
    const amp = this.shakeIntensity * decay;
    return {
      x: Math.sin(this.timeAccum * 62) * amp,
      y: Math.cos(this.timeAccum * 54) * amp * 0.7,
    };
  }

  getUnitVisualState(unitId: string): {
    pos?: Coord;
    override?: UnitVisualOverride;
  } | null {
    const active = this.steps[0];
    if (!active) return null;

    const t = Math.min(1, active.elapsed / Math.max(0.001, active.duration));
    const ev = active.event;

    if (ev.type === 'move' && ev.unitId === unitId) {
      const k = easeInOutQuad(t);
      return {
        pos: {
          x: lerp(ev.from.x, ev.to.x, k),
          y: lerp(ev.from.y, ev.to.y, k),
        },
        override: {
          elevationOffset: Math.sin(t * Math.PI) * 0.55,
        },
      };
    }

    if (ev.type === 'push' && ev.unitId === unitId) {
      const k = easeOutCubic(t);
      return {
        pos: {
          x: lerp(ev.from.x, ev.to.x, k),
          y: lerp(ev.from.y, ev.to.y, k),
        },
        override: {
          elevationOffset: Math.sin(t * Math.PI) * 0.25,
        },
      };
    }

    if (ev.type === 'attack' && ev.unitId === unitId) {
      const lunge = t < 0.45 ? t / 0.45 : (1 - t) / 0.55;
      const amt = Math.max(0, lunge) * 0.44;
      return {
        pos: {
          x: lerp(ev.from.x, ev.to.x, amt),
          y: lerp(ev.from.y, ev.to.y, amt),
        },
      };
    }

    if (ev.type === 'chasm_fall' && ev.unitId === unitId) {
      const k = easeInOutQuad(t);
      return {
        pos: { x: ev.pos.x, y: ev.pos.y },
        override: {
          elevationOffset: -k * 3.2,
          scale: Math.max(0.15, 1 - k * 0.75),
          alpha: Math.max(0, 1 - k),
        },
      };
    }

    if (ev.type === 'raise' && ev.unitId === unitId) {
      const k = easeOutCubic(t);
      return {
        override: {
          elevationOffset: -(1 - k) * 1.1,
          alpha: k,
          flashColor: t < 0.45 ? 'rgba(125, 211, 252, 0.48)' : undefined,
        },
      };
    }

    if (ev.type === 'damage' && ev.unitId === unitId) {
      return {
        override: {
          flashColor: 'rgba(220, 38, 38, 0.55)',
        },
      };
    }

    if (ev.type === 'heal' && ev.unitId === unitId) {
      return {
        override: {
          flashColor: 'rgba(200, 155, 75, 0.42)',
        },
      };
    }

    if (ev.type === 'leap' && ev.unitId === unitId) {
      const k = easeInOutQuad(t);
      return {
        pos: {
          x: lerp(ev.from.x, ev.to.x, k),
          y: lerp(ev.from.y, ev.to.y, k),
        },
        override: {
          elevationOffset: Math.sin(t * Math.PI) * 2.1,
        },
      };
    }

    if (ev.type === 'teleport' && ev.unitId === unitId) {
      if (t < 0.45) {
        const k = t / 0.45;
        return {
          pos: { ...ev.from },
          override: {
            alpha: Math.max(0, 1 - k),
            flashColor: 'rgba(125, 211, 252, 0.5)',
          },
        };
      }
      const k = (t - 0.45) / 0.55;
      return {
        pos: { ...ev.to },
        override: {
          alpha: Math.min(1, k),
          flashColor: k < 0.5 ? 'rgba(125, 211, 252, 0.5)' : undefined,
        },
      };
    }

    if (ev.type === 'ground_slam' && ev.unitId === unitId) {
      const k = easeOutCubic(t);
      return {
        override: {
          elevationOffset: (1 - k) * 0.65,
          flashColor: t < 0.4 ? 'rgba(200, 155, 75, 0.5)' : undefined,
        },
      };
    }

    if (ev.type === 'defense_stance' && ev.unitId === unitId) {
      return {
        override: {
          flashColor: t < 0.6 ? 'rgba(200, 155, 75, 0.48)' : undefined,
        },
      };
    }

    return null;
  }

  getActiveFallingUnit(): { unitId: string; pos: Coord } | null {
    const active = this.steps[0];
    if (active && active.event.type === 'chasm_fall') {
      return { unitId: active.event.unitId, pos: active.event.pos };
    }
    return null;
  }

  render(
    ctx: CanvasRenderingContext2D,
    vp: IsoViewport,
    tiles?: TileState[][],
  ): void {
    ctx.save();

    // 0. Subtle drifting ash & crypt embers across the screen
    for (const m of this.ashMotes) {
      const px = Math.round(m.nx * vp.width);
      const py = Math.round(m.ny * vp.height);
      const flicker = m.ember
        ? 0.5 + 0.5 * Math.sin(this.timeAccum * 6 + m.phase)
        : 1;
      ctx.globalAlpha = Math.max(0, Math.min(1, m.alpha * flicker));
      ctx.fillStyle = m.ember ? '#ea580c' : '#78716c';
      ctx.fillRect(px, py, m.size, m.size);
    }
    ctx.globalAlpha = 1;

    // 1. Shockwave rings
    for (const r of this.rings) {
      if (r.life < 0) continue;
      const t = Math.max(0, Math.min(1, r.life / r.maxLife));
      const alpha = Math.max(0, 1 - easeOutCubic(t));
      const c = gridToScreen(r.pos, vp, tileElev(r.pos, tiles));
      const rx = vp.tileW * (0.2 + r.maxRadiusTiles * easeOutCubic(t) * 0.7);
      const ry = vp.tileH * (0.2 + r.maxRadiusTiles * easeOutCubic(t) * 0.7);

      ctx.beginPath();
      ctx.ellipse(c.x, c.y, rx, ry, 0, 0, Math.PI * 2);
      if (r.fillColor) {
        ctx.fillStyle = r.fillColor;
        ctx.globalAlpha = alpha * 0.35;
        ctx.fill();
      }
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = Math.max(1.5, (1 - t) * 4);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // 2. Dark ash & blood-geyser pillars
    for (const p of this.pillars) {
      if (p.life < 0) continue;
      const t = Math.max(0, Math.min(1, p.life / p.maxLife));
      const alpha = Math.max(0, Math.sin(t * Math.PI));
      const c = gridToScreen(p.pos, vp, tileElev(p.pos, tiles));
      const w = vp.tileW * 0.32 * (1 - t * 0.25);
      const h = vp.tileH * 2.9;

      const grad = ctx.createLinearGradient(c.x, c.y, c.x, c.y - h);
      grad.addColorStop(0, p.color);
      grad.addColorStop(0.55, p.secondaryColor);
      grad.addColorStop(1, 'rgba(0,0,0,0)');

      ctx.globalAlpha = alpha * 0.82;
      ctx.fillStyle = grad;
      ctx.fillRect(c.x - w * 0.5, c.y - h, w, h);

      ctx.globalAlpha = alpha * 0.9;
      ctx.beginPath();
      ctx.ellipse(c.x, c.y, w * 0.85, vp.tileH * 0.28, 0, 0, Math.PI * 2);
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // 3. Projectile arcs
    for (const a of this.arcs) {
      const t = Math.max(0, Math.min(1, a.life / a.maxLife));
      const eFrom = tileElev(a.from, tiles) + 0.8;
      const eTo = tileElev(a.to, tiles) + 0.8;
      const p0 = gridToScreen(a.from, vp, eFrom);
      const p2 = gridToScreen(a.to, vp, eTo);
      const ctrl = {
        x: (p0.x + p2.x) * 0.5,
        y: (p0.y + p2.y) * 0.5 - vp.tileH * a.arcHeight,
      };

      ctx.beginPath();
      ctx.moveTo(p0.x, p0.y);
      ctx.quadraticCurveTo(ctrl.x, ctrl.y, p2.x, p2.y);
      ctx.strokeStyle = a.color;
      ctx.globalAlpha = 0.28 * (1 - t * 0.5);
      ctx.lineWidth = 2.5;
      ctx.stroke();

      const omt = 1 - t;
      const px = omt * omt * p0.x + 2 * omt * t * ctrl.x + t * t * p2.x;
      const py = omt * omt * p0.y + 2 * omt * t * ctrl.y + t * t * p2.y;

      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(px, py, Math.max(4, vp.tileW * 0.06), 0, Math.PI * 2);
      ctx.fillStyle = a.color;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(px, py, Math.max(2, vp.tileW * 0.028), 0, Math.PI * 2);
      ctx.fillStyle = '#efe8d8';
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 4. Gore particles (blood droplets, bone splinters, ash & embers)
    for (const pt of this.particles) {
      const t = Math.max(0, Math.min(1, pt.life / pt.maxLife));
      const baseElev = tileElev({ x: pt.gridX, y: pt.gridY }, tiles);
      const c = gridToScreen({ x: pt.gridX, y: pt.gridY }, vp, baseElev + pt.z);
      ctx.globalAlpha = Math.max(0, 1 - t * t);
      ctx.fillStyle = pt.color;
      if (pt.shape === 'bone') {
        ctx.save();
        ctx.translate(Math.round(c.x), Math.round(c.y));
        ctx.rotate(pt.rot);
        ctx.fillRect(-pt.size, -1.2, pt.size * 2, 2.4);
        ctx.restore();
      } else {
        const s = Math.max(1.5, pt.size * (1 - t * 0.35));
        ctx.fillRect(Math.round(c.x - s * 0.5), Math.round(c.y - s * 0.5), s, s);
      }
    }
    ctx.globalAlpha = 1;

    // 5. Rising blood-soul wisps (harvest)
    for (const orb of this.orbs) {
      if (orb.life < 0) continue;
      const t = Math.max(0, Math.min(1, orb.life / orb.maxLife));
      const c = gridToScreen(orb.pos, vp, tileElev(orb.pos, tiles) + 0.4);
      const ox = c.x + Math.sin(t * 9 + orb.offsetX) * vp.tileW * 0.14 + orb.offsetX;
      const oy = c.y - easeOutCubic(t) * vp.tileH * 1.9;
      const r = Math.max(3, vp.tileW * 0.05) * (1 - t * 0.35);

      ctx.globalAlpha = Math.max(0, Math.sin(t * Math.PI));
      ctx.beginPath();
      ctx.arc(ox, oy, r * 1.6, 0, Math.PI * 2);
      ctx.fillStyle = orb.color;
      ctx.fill();
      ctx.beginPath();
      ctx.arc(ox, oy, r * 0.65, 0, Math.PI * 2);
      ctx.fillStyle = '#efe8d8';
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 6. Floating combat numbers
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const ft of this.floatingTexts) {
      const t = Math.max(0, Math.min(1, ft.life / ft.maxLife));
      const c = gridToScreen(ft.pos, vp, tileElev(ft.pos, tiles) + 1.4);
      const y = c.y - vp.tileH * 0.65 - easeOutCubic(t) * ft.risePx;
      const alpha = t < 0.75 ? 1 : (1 - t) / 0.25;
      const fontSize = Math.round(Math.max(12, vp.tileW * 0.16) * ft.scale);

      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      ctx.font = `800 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = '#070508';
      ctx.strokeText(ft.text, c.x, y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, c.x, y);
    }
    ctx.globalAlpha = 1;

    // 7. Eclipse / Sovereign arcane screen flash
    if (this.eclipseFlashTimer > 0) {
      const t = this.eclipseFlashTimer / this.eclipseFlashDuration;
      const flashAlpha = Math.sin(t * Math.PI) * 0.28;
      const grad = ctx.createRadialGradient(
        vp.width * 0.5,
        vp.height * 0.5,
        vp.width * 0.08,
        vp.width * 0.5,
        vp.height * 0.5,
        vp.width * 0.65,
      );
      grad.addColorStop(0, `rgba(192, 132, 252, ${flashAlpha})`);
      grad.addColorStop(0.55, `rgba(107, 33, 168, ${flashAlpha * 0.7})`);
      grad.addColorStop(1, 'rgba(7, 5, 8, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, vp.width, vp.height);
    }

    // 8. Gothic Banner overlay
    if (this.banner) {
      const t = Math.max(0, Math.min(1, this.banner.life / this.banner.maxLife));
      const alpha = t < 0.15 ? t / 0.15 : t > 0.75 ? (1 - t) / 0.25 : 1;
      const cx = vp.width * 0.5;
      const cy = Math.max(46, vp.height * 0.12);
      const bg =
        this.banner.tone === 'victory'
          ? 'rgba(26, 22, 16, 0.94)'
          : this.banner.tone === 'defeat' || this.banner.tone === 'enemy'
            ? 'rgba(43, 9, 11, 0.94)'
            : 'rgba(18, 16, 19, 0.94)';
      const border =
        this.banner.tone === 'enemy' || this.banner.tone === 'defeat'
          ? '#b91c1c'
          : '#c89b4b';

      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      ctx.font = '700 15px Cinzel, Georgia, serif';
      const tw = ctx.measureText(this.banner.label).width;
      const bw = Math.max(220, tw + 48);
      const bh = 36;

      ctx.fillStyle = bg;
      ctx.fillRect(cx - bw * 0.5, cy - bh * 0.5, bw, bh);
      ctx.strokeStyle = border;
      ctx.lineWidth = 1.6;
      ctx.strokeRect(cx - bw * 0.5, cy - bh * 0.5, bw, bh);
      ctx.strokeStyle = 'rgba(7, 5, 8, 0.9)';
      ctx.lineWidth = 1;
      ctx.strokeRect(cx - bw * 0.5 + 3, cy - bh * 0.5 + 3, bw - 6, bh - 6);

      ctx.fillStyle = '#e6decb';
      ctx.fillText(this.banner.label, cx, cy + 1);
    }

    ctx.restore();
  }

  private getStepDuration(ev: AnimationEvent): number {
    switch (ev.type) {
      case 'move':
        return 0.21;
      case 'attack':
        return 0.17;
      case 'projectile':
        return 0.20;
      case 'push':
        return 0.17;
      case 'bump':
        return 0.14;
      case 'chasm_fall':
        return 0.30;
      case 'raise':
        return 0.28;
      case 'detonate':
        return 0.24;
      case 'harvest':
        return 0.22;
      case 'boss_phase':
        return 0.36;
      case 'leap':
        return 0.26;
      case 'teleport':
        return 0.24;
      case 'ground_slam':
        return 0.20;
      case 'sovereign_cast':
        return 0.48;
      case 'defense_stance':
        return 0.18;
      case 'banner':
        return 0.28;
      case 'damage':
      case 'heal':
      case 'anchor_hit':
      case 'status':
      case 'spawn':
      case 'spawn_blocked':
        return 0.08;
      case 'corpse_drop':
        return 0.04;
      default:
        return 0.08;
    }
  }

  private onStepStart(ev: AnimationEvent): void {
    switch (ev.type) {
      case 'attack': {
        this.spawnBloodSpray(ev.to, 5);
        if (ev.label) {
          this.floatingTexts.push({
            pos: ev.from,
            text: ev.label,
            color: '#e6decb',
            life: 0,
            maxLife: 0.6,
            risePx: 22,
            scale: 0.85,
          });
        }
        break;
      }
      case 'projectile': {
        const isSoul =
          ev.kind === 'soul' ||
          ev.kind === 'spectral' ||
          ev.kind === 'soul_lance' ||
          ev.kind === 'soul_hook' ||
          ev.kind === 'transposition';
        this.arcs.push({
          from: ev.from,
          to: ev.to,
          life: 0,
          maxLife: 0.22,
          color: ev.color ?? (isSoul ? '#7dd3fc' : '#c89b4b'),
          arcHeight: isSoul ? 0.5 : 1.5,
        });
        break;
      }
      case 'damage': {
        this.spawnBloodSpray(ev.pos, ev.lethal ? 18 : 10);
        if (ev.lethal) {
          this.spawnBoneGibs(ev.pos, 7);
        }
        this.floatingTexts.push({
          pos: ev.pos,
          text: `-${ev.amount}`,
          color: ev.lethal ? '#ebd083' : '#f87171',
          life: 0,
          maxLife: 0.72,
          risePx: 28,
          scale: ev.lethal ? 1.25 : 1.0,
        });
        this.triggerShake(ev.lethal ? 6 : 3.2);
        break;
      }
      case 'heal': {
        this.spawnBurst(ev.pos, 7, '#c89b4b', 'ember');
        this.floatingTexts.push({
          pos: ev.pos,
          text: `+${ev.amount}`,
          color: '#ebd083',
          life: 0,
          maxLife: 0.7,
          risePx: 26,
          scale: 1.0,
        });
        break;
      }
      case 'bump': {
        this.rings.push({
          pos: ev.pos,
          life: 0,
          maxLife: 0.26,
          maxRadiusTiles: 0.85,
          color: '#c89b4b',
        });
        this.spawnBloodSpray(ev.pos, 8);
        this.spawnBoneGibs(ev.pos, 4);
        this.floatingTexts.push({
          pos: ev.pos,
          text: ev.damage ? `BUMP -${ev.damage}` : 'BUMP!',
          color: '#ebd083',
          life: 0,
          maxLife: 0.72,
          risePx: 28,
          scale: 0.95,
        });
        this.triggerShake(4.8);
        break;
      }
      case 'chasm_fall': {
        this.rings.push({
          pos: ev.pos,
          life: 0,
          maxLife: 0.36,
          maxRadiusTiles: 0.9,
          color: '#7e22ce',
        });
        this.spawnBurst(ev.pos, 10, '#27202c', 'ash');
        this.floatingTexts.push({
          pos: ev.pos,
          text: 'ABYSS!',
          color: '#d8b4fe',
          life: 0,
          maxLife: 0.8,
          risePx: 30,
          scale: 1.05,
        });
        this.triggerShake(4);
        break;
      }
      case 'corpse_drop': {
        this.spawnBoneGibs(ev.pos, 4);
        this.spawnBloodSpray(ev.pos, 6);
        break;
      }
      case 'raise': {
        this.pillars.push({
          pos: ev.pos,
          life: 0,
          maxLife: 0.46,
          color: '#7dd3fc',
          secondaryColor: 'rgba(30, 58, 95, 0.72)',
        });
        this.rings.push({
          pos: ev.pos,
          life: 0,
          maxLife: 0.4,
          maxRadiusTiles: 1.1,
          color: '#bae6fd',
        });
        this.spawnBurst(ev.pos, 10, '#93c5fd', 'ash');
        this.spawnBurst(ev.pos, 6, '#e0f2fe', 'ember');
        break;
      }
      case 'detonate': {
        const centers = ev.tiles && ev.tiles.length > 0 ? ev.tiles : [ev.pos];
        this.pillars.push({
          pos: ev.pos,
          life: 0,
          maxLife: 0.36,
          color: ev.chain ? '#7e22ce' : '#dc2626',
          secondaryColor: 'rgba(24, 16, 18, 0.72)',
        });
        this.rings.push({
          pos: ev.pos,
          life: 0,
          maxLife: 0.38,
          maxRadiusTiles: (ev.radius ?? 1) + 0.65,
          color: ev.chain ? '#9333ea' : '#dc2626',
          fillColor: ev.chain ? '#581c87' : '#7f1d1d',
        });
        for (const c of centers) {
          this.spawnBloodSpray(c, 10);
          this.spawnBoneGibs(c, 5);
          this.spawnBurst(c, 6, '#ea580c', 'ember');
        }
        this.triggerShake(ev.chain ? 7.5 : 5.8);
        break;
      }
      case 'harvest': {
        const count = Math.max(2, Math.min(5, ev.amount + 1));
        for (let i = 0; i < count; i++) {
          this.orbs.push({
            pos: ev.pos,
            life: -i * 0.04,
            maxLife: 0.44,
            offsetX: (i - (count - 1) * 0.5) * 6,
            color: i % 2 === 0 ? '#7dd3fc' : '#bae6fd',
          });
        }
        this.floatingTexts.push({
          pos: ev.pos,
          text: `+${ev.amount} SOUL`,
          color: '#e0f2fe',
          life: 0,
          maxLife: 0.78,
          risePx: 30,
          scale: 0.95,
        });
        break;
      }
      case 'anchor_hit': {
        this.rings.push({
          pos: ev.pos,
          life: 0,
          maxLife: 0.34,
          maxRadiusTiles: 1.0,
          color: ev.shielded ? '#c89b4b' : '#dc2626',
        });
        this.spawnBurst(ev.pos, 10, ev.shielded ? '#ebd083' : '#b91c1c', 'ember');
        this.floatingTexts.push({
          pos: ev.pos,
          text: ev.shielded ? 'WARDED' : `-${ev.amount} PHYLACTERY`,
          color: ev.shielded ? '#ebd083' : '#f87171',
          life: 0,
          maxLife: 0.85,
          risePx: 32,
          scale: 0.92,
        });
        this.triggerShake(ev.shielded ? 2.5 : 5.5);
        break;
      }
      case 'status': {
        const color =
          ev.status === 'shield'
            ? '#c89b4b'
            : ev.status === 'blighted'
              ? '#65a30d'
              : ev.status === 'weakened'
                ? '#a855f7'
                : '#dc2626';
        this.rings.push({
          pos: ev.pos,
          life: 0,
          maxLife: 0.3,
          maxRadiusTiles: 0.75,
          color,
        });
        this.floatingTexts.push({
          pos: ev.pos,
          text: ev.status.toUpperCase(),
          color,
          life: 0,
          maxLife: 0.65,
          risePx: 24,
          scale: 0.85,
        });
        break;
      }
      case 'spawn': {
        this.pillars.push({
          pos: ev.pos,
          life: 0,
          maxLife: 0.38,
          color: ev.elite ? '#c89b4b' : '#b91c1c',
          secondaryColor: 'rgba(69, 10, 10, 0.55)',
        });
        this.spawnBurst(ev.pos, 10, '#b91c1c', 'ember');
        break;
      }
      case 'spawn_blocked': {
        this.rings.push({
          pos: ev.pos,
          life: 0,
          maxLife: 0.34,
          maxRadiusTiles: 0.9,
          color: '#c89b4b',
        });
        this.floatingTexts.push({
          pos: ev.pos,
          text: ev.damage ? `BLOCKED -${ev.damage}` : 'BLOCKED!',
          color: '#ebd083',
          life: 0,
          maxLife: 0.75,
          risePx: 26,
          scale: 0.9,
        });
        break;
      }
      case 'boss_phase': {
        this.pillars.push({
          pos: ev.pos,
          life: 0,
          maxLife: 0.62,
          color: '#c89b4b',
          secondaryColor: 'rgba(153, 27, 27, 0.7)',
        });
        this.rings.push({
          pos: ev.pos,
          life: 0,
          maxLife: 0.55,
          maxRadiusTiles: 2.2,
          color: '#c89b4b',
          fillColor: '#991b1b',
        });
        this.spawnBurst(ev.pos, 18, '#f59e0b', 'ember');
        this.triggerShake(7.5);
        this.banner = {
          label: ev.label ?? `PHASE ${ev.phase}`,
          tone: 'warning',
          life: 0,
          maxLife: 0.95,
        };
        break;
      }
      case 'banner': {
        this.banner = {
          label: ev.label,
          tone: ev.tone ?? 'player',
          life: 0,
          maxLife: 0.85,
        };
        break;
      }
      case 'leap': {
        this.rings.push({
          pos: ev.from,
          life: 0,
          maxLife: 0.26,
          maxRadiusTiles: 0.75,
          color: '#a89c84',
        });
        this.rings.push({
          pos: ev.to,
          life: -0.14,
          maxLife: 0.32,
          maxRadiusTiles: 0.95,
          color: '#c89b4b',
        });
        this.spawnBurst(ev.to, 8, '#78716c', 'ash');
        this.spawnBloodSpray(ev.to, 5);
        break;
      }
      case 'teleport': {
        this.pillars.push({
          pos: ev.from,
          life: 0,
          maxLife: 0.28,
          color: '#7dd3fc',
          secondaryColor: 'rgba(13, 11, 16, 0.85)',
        });
        this.pillars.push({
          pos: ev.to,
          life: -0.08,
          maxLife: 0.34,
          color: '#e0f2fe',
          secondaryColor: 'rgba(30, 58, 95, 0.8)',
        });
        this.rings.push({
          pos: ev.to,
          life: -0.08,
          maxLife: 0.32,
          maxRadiusTiles: 1.0,
          color: '#7dd3fc',
        });
        this.spawnBurst(ev.from, 8, '#18141c', 'ash');
        this.spawnBurst(ev.to, 10, '#7dd3fc', 'ember');
        break;
      }
      case 'ground_slam': {
        this.rings.push({
          pos: ev.pos,
          life: 0,
          maxLife: 0.36,
          maxRadiusTiles: 1.15,
          color: '#c89b4b',
          fillColor: '#7f1d1d',
        });
        this.spawnBoneGibs(ev.pos, 5);
        this.spawnBurst(ev.pos, 10, '#78716c', 'ash');
        this.floatingTexts.push({
          pos: ev.pos,
          text: ev.crashDamage ? `GROUNDED -${ev.crashDamage}` : 'GROUNDED',
          color: '#ebd083',
          life: 0,
          maxLife: 0.8,
          risePx: 28,
          scale: 0.95,
        });
        this.triggerShake(5.0);
        break;
      }
      case 'sovereign_cast': {
        const origin = ev.pos ?? { x: 4, y: 4 };
        this.eclipseFlashDuration = 0.55;
        this.eclipseFlashTimer = 0.55;
        this.pillars.push({
          pos: origin,
          life: 0,
          maxLife: 0.62,
          color: '#c084fc',
          secondaryColor: 'rgba(200, 155, 75, 0.75)',
        });
        this.rings.push({
          pos: origin,
          life: 0,
          maxLife: 0.55,
          maxRadiusTiles: 3.4,
          color: '#c084fc',
          fillColor: '#581c87',
        });
        this.rings.push({
          pos: origin,
          life: -0.08,
          maxLife: 0.48,
          maxRadiusTiles: 2.2,
          color: '#c89b4b',
        });
        this.spawnBurst(origin, 18, '#c084fc', 'ember');
        this.spawnBurst(origin, 12, '#ebd083', 'ember');
        this.triggerShake(6.5);
        this.banner = {
          label: ev.label,
          tone: 'player',
          life: 0,
          maxLife: 1.05,
        };
        break;
      }
      case 'defense_stance': {
        this.rings.push({
          pos: ev.pos,
          life: 0,
          maxLife: 0.34,
          maxRadiusTiles: 0.9,
          color: '#c89b4b',
          fillColor: '#3f3f46',
        });
        this.spawnBurst(ev.pos, 8, '#c89b4b', 'ember');
        this.floatingTexts.push({
          pos: ev.pos,
          text: 'BRACED',
          color: '#ebd083',
          life: 0,
          maxLife: 0.68,
          risePx: 24,
          scale: 0.9,
        });
        break;
      }
      default:
        break;
    }
  }

  private spawnBloodSpray(pos: Coord, count: number): void {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 0.9 + Math.random() * 2.2;
      this.particles.push({
        gridX: pos.x,
        gridY: pos.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        vz: 1.6 + Math.random() * 2.6,
        z: 0.55,
        gravity: 6.5,
        life: 0,
        maxLife: 0.32 + Math.random() * 0.24,
        size: i % 3 === 0 ? 3.2 : 2.2,
        color: i % 2 === 0 ? '#b91c1c' : '#7f1d1d',
        shape: 'blood',
        rot: 0,
        vRot: 0,
      });
    }
  }

  private spawnBoneGibs(pos: Coord, count: number): void {
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 1.0 + Math.random() * 2.0;
      this.particles.push({
        gridX: pos.x,
        gridY: pos.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        vz: 2.1 + Math.random() * 2.4,
        z: 0.5,
        gravity: 7.2,
        life: 0,
        maxLife: 0.38 + Math.random() * 0.22,
        size: 2.5 + Math.random() * 1.4,
        color: i % 2 === 0 ? '#dfd5c0' : '#a89c84',
        shape: 'bone',
        rot: Math.random() * Math.PI,
        vRot: (Math.random() - 0.5) * 14,
      });
    }
  }

  private spawnBurst(
    pos: Coord,
    count: number,
    color: string,
    shape: 'ash' | 'ember',
  ): void {
    for (let i = 0; i < count; i++) {
      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const speed = 1.1 + Math.random() * 2.1;
      this.particles.push({
        gridX: pos.x,
        gridY: pos.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        vz: 1.4 + Math.random() * 2.0,
        z: 0.4,
        gravity: shape === 'ash' ? 1.5 : 3.2,
        life: 0,
        maxLife: 0.28 + Math.random() * 0.25,
        size: 2.2 + Math.random() * 2.0,
        color,
        shape,
        rot: 0,
        vRot: 0,
      });
    }
  }

  private triggerShake(intensity: number): void {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    this.shakeTimer = Math.max(this.shakeTimer, 0.24);
  }
}
