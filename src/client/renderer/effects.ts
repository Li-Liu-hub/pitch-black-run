import { flareRadius, type Cue } from '../../shared/arsenal.ts';
import type { Run } from '../../shared/engine.ts';
import type { Runner } from '../../shared/loadout.ts';
import { coordKey, sameCoord } from '../../shared/maze.ts';
import { relicValue } from '../../shared/share.ts';
import type { Coord } from '../../shared/types.ts';
import {
  CANVAS_TEXT,
  canvasFont,
  localizeBonusLabel,
  localizedBoon,
} from '../locale.ts';
import { drawActor, type DungeonArt } from './art.ts';
import {
  decayTraumaLevel,
  hunterDarkSense,
  stepZoomPunch,
  trimVfxPool,
  VFX_CAPS,
} from './model.ts';
import { glow } from './sprites.ts';

export type FloatingText = {
  text: string;
  color: string;
  x: number;
  y: number;
  born: number;
  life: number;
};

export type Particle = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  born: number;
  life: number;
};

export type PulseRing = {
  x: number;
  y: number;
  maxRadius: number;
  color: string;
  born: number;
  life: number;
};

export type Afterimage = {
  x: number;
  y: number;
  left: boolean;
  frame: number;
  tint: string;
  born: number;
};

export type CueVfxHandler = (vfx: VisualEffects, run: Run, now: number) => void;

export const CUE_VFX_HANDLERS: Partial<Record<Cue, CueVfxHandler>> = {
  flare: (vfx, run, now) => {
    vfx.flash(now, 'rgba(165, 243, 252, 0.22)', 170);
    vfx.addRing(run.player, flareRadius(run) * 0.9, '#67e8f9', now, 620);
    vfx.spawnBurst(run.player, '#a5f3fc', 12, now, 2.2);
    vfx.addFloat(CANVAS_TEXT.flareUse, '#a5f3fc', run.player, now, 900);
  },
  flash: (vfx, run, now) => {
    vfx.kick(now, 4, 160);
    vfx.flash(now, 'rgba(125, 211, 252, 0.28)', 180);
    vfx.addRing(run.player, 4.2, '#38bdf8', now, 520);
    vfx.spawnBurst(run.monster ?? run.player, '#7dd3fc', 14, now, 2.4);
    vfx.addFloat(CANVAS_TEXT.flashFrozen, '#7dd3fc', run.player, now, 1000);
  },
  flarePack: (vfx, run, now) => {
    vfx.spawnBurst(run.player, '#38bdf8', 7, now, 1.4);
    vfx.addFloat(CANVAS_TEXT.flarePack, '#67e8f9', run.player, now, 900);
  },
  flashPack: (vfx, run, now) => {
    vfx.spawnBurst(run.player, '#67e8f9', 7, now, 1.4);
    vfx.addFloat(CANVAS_TEXT.flashPack, '#7dd3fc', run.player, now, 900);
  },
  sealed: (vfx, run, now) => {
    const need = Math.max(1, run.rules.EXIT_RELIC_GOAL - run.relics);
    vfx.kick(now, 3.2, 130);
    vfx.spawnBurst(run.player, '#fbbf24', 8, now, 1.5);
    vfx.addFloat(
      CANVAS_TEXT.needMoreRelics(need),
      '#fcd34d',
      run.player,
      now,
      1250
    );
  },
  block: (vfx, run, now) => {
    vfx.kick(now, 6.8, 210);
    vfx.punchZoom(now, 0.06);
    vfx.triggerHitstop(now, 60, run.timeMs);
    vfx.flashActor(now, 'player', '#fef08a', 95);
    vfx.flash(now, 'rgba(255, 244, 180, 0.36)', 170);
    vfx.addRing(run.player, 3.0, '#fde047', now, 520);
    vfx.spawnBurst(run.player, '#fef08a', 18, now, 2.8);
  },
  interrupt: (vfx, run, now) => {
    vfx.kick(now, 6.8, 210);
    vfx.punchZoom(now, 0.06);
    vfx.triggerHitstop(now, 60, run.timeMs);
    vfx.flashActor(now, 'monster', '#fef08a', 95);
    vfx.flash(now, 'rgba(255, 244, 180, 0.36)', 170);
    vfx.addRing(run.player, 3.0, '#fde047', now, 520);
    vfx.spawnBurst(run.player, '#fef08a', 18, now, 2.8);
  },
  breach: (vfx, run, now) => {
    vfx.kick(now, 6.8, 230);
    vfx.punchZoom(now, 0.055);
    vfx.triggerHitstop(now, 55, run.timeMs);
    vfx.flash(now, 'rgba(251, 191, 36, 0.28)', 170);
    vfx.addRing(run.player, 3.2, '#fbbf24', now, 520);
    vfx.spawnBurst(run.player, '#d6d3d1', 18, now, 2.8);
  },
  crash: (vfx, run, now) => {
    vfx.kick(now, 6.4, 210);
    vfx.punchZoom(now, 0.055);
    vfx.triggerHitstop(now, 55, run.timeMs);
    vfx.flash(now, 'rgba(251, 191, 36, 0.26)', 160);
    if (run.monster) {
      vfx.flashActor(now, 'monster', '#fde047', 110);
      vfx.addRing(run.monster, 2.8, '#fbbf24', now, 500);
      vfx.spawnBurst(run.monster, '#fde047', 16, now, 2.6);
    }
  },
  expose: (vfx, run, now) => {
    vfx.kick(now, 5.5, 190);
    vfx.punchZoom(now, 0.055);
    vfx.triggerHitstop(now, 55, run.timeMs);
    if (run.monster) vfx.flashActor(now, 'monster', '#a5f3fc', 110);
    vfx.flash(now, 'rgba(165, 243, 252, 0.38)', 190);
    vfx.addRing(run.monster ?? run.player, 3.5, '#67e8f9', now, 540);
    vfx.spawnBurst(run.monster ?? run.player, '#a5f3fc', 18, now, 2.6);
  },
  ward: (vfx, run, now) => {
    vfx.kick(now, 4.8, 160);
    vfx.punchZoom(now, 0.04);
    vfx.flashActor(now, 'player', '#bae6fd', 95);
    vfx.flash(now, 'rgba(125, 211, 252, 0.3)', 170);
    vfx.addRing(run.player, 3.1, '#7dd3fc', now, 500);
    vfx.spawnBurst(run.player, '#bae6fd', 15, now, 2.5);
  },
  dodge: (vfx, run, now) => {
    vfx.kick(now, 3, 120);
    vfx.flash(now, 'rgba(134, 239, 172, 0.2)', 130);
    vfx.addRing(run.player, 2.2, '#6ee7b7', now, 460);
  },
  resist: (vfx, run, now) => {
    vfx.kick(now, 3, 120);
    vfx.flash(now, 'rgba(134, 239, 172, 0.2)', 130);
    vfx.addRing(run.player, 2.2, '#6ee7b7', now, 460);
  },
  roarHit: (vfx, run, now) => {
    vfx.kick(now, 5, 190);
    vfx.flashActor(now, 'player', '#fdba74', 100);
    vfx.flash(now, 'rgba(251, 146, 60, 0.25)', 170);
    vfx.addRing(run.player, 2.2, '#fb923c', now, 450);
    vfx.addFloat(CANVAS_TEXT.staggered, '#fdba74', run.player, now, 950);
  },
  skill: (vfx, run, now) => {
    vfx.addRing(run.player, 2.1, '#86efac', now, 440);
  },
  bash: (vfx, run, now) => {
    vfx.kick(now, 6.2, 200);
    vfx.punchZoom(now, 0.055);
    vfx.triggerHitstop(now, 55, run.timeMs);
    vfx.flashActor(now, 'player', '#fde047', 100);
    vfx.flash(now, 'rgba(251, 191, 36, 0.28)', 160);
    vfx.addRing(run.player, 3.4, '#fbbf24', now, 520);
    vfx.spawnBurst(run.player, '#fde047', 16, now, 2.7);
    if (!run.kit?.lastBonus || run.kit.lastBonus.at !== run.timeMs) {
      vfx.addFloat(CANVAS_TEXT.bashFloat, '#fde047', run.player, now, 950);
    }
  },
  bogged: (vfx, run, now) => {
    vfx.kick(now, 5.4, 180);
    vfx.punchZoom(now, 0.045);
    if (run.monster) {
      vfx.flashActor(now, 'monster', '#d8b4fe', 120);
      vfx.addRing(run.monster, 2.8, '#c084fc', now, 540);
      vfx.spawnBurst(run.monster, '#e879f9', 16, now, 2.4);
    }
    if (!run.kit?.lastBonus || run.kit.lastBonus.at !== run.timeMs) {
      vfx.addFloat(CANVAS_TEXT.boggedFloat, '#e879f9', run.monster ?? run.player, now, 1100);
    }
  },
  scorch: (vfx, run, now) => {
    vfx.kick(now, 5.0, 175);
    vfx.punchZoom(now, 0.045);
    vfx.flash(now, 'rgba(251, 146, 60, 0.28)', 170);
    vfx.addRing(run.player, 4.2, '#fb923c', now, 580);
    if (run.monster) {
      vfx.flashActor(now, 'monster', '#fed7aa', 110);
      vfx.spawnBurst(run.monster, '#fdba74', 16, now, 2.6);
    }
    if (!run.kit?.lastBonus || run.kit.lastBonus.at !== run.timeMs) {
      vfx.addFloat(CANVAS_TEXT.scorchFloat, '#fdba74', run.player, now, 1050);
    }
  },
  shock: (vfx, run, now) => {
    vfx.kick(now, 6.2, 200);
    vfx.punchZoom(now, 0.055);
    vfx.triggerHitstop(now, 55, run.timeMs);
    vfx.flash(now, 'rgba(56, 189, 248, 0.34)', 180);
    vfx.addRing(run.player, 4.4, '#38bdf8', now, 540);
    vfx.spawnBurst(run.monster ?? run.player, '#7dd3fc', 18, now, 2.8);
    vfx.addFloat(CANVAS_TEXT.shockFloat, '#7dd3fc', run.player, now, 1050);
  },
  purge: (vfx, run, now) => {
    vfx.flash(now, 'rgba(165, 243, 252, 0.2)', 150);
    vfx.addRing(run.player, 4.2, '#38bdf8', now, 560);
    vfx.spawnBurst(run.player, '#a5f3fc', 14, now, 2.3);
    if (!run.kit?.lastBonus || run.kit.lastBonus.at !== run.timeMs) {
      vfx.addFloat(CANVAS_TEXT.purgeFloat, '#67e8f9', run.player, now, 950);
    }
  },
};

export class VisualEffects {
  private lastRelics = 0;
  private lastTimeline = 0;
  private lastCueAt = -1;
  private lastCueKind = '';
  private lastBonusAt = -1;
  private lastSpawned = false;
  private lastStatus = 'idle';
  private lastMonsterCoord: Coord | null = null;
  private lastPlayerCoord: Coord | null = null;
  private trauma = 0;
  private lastTraumaAt = 0;
  private shakeMag = 0;
  private zoomPunch = 0;
  private lastZoomAt = 0;
  private hitstopUntil = 0;
  private hitstopFreezeTime = 0;
  private actorFlashUntil = 0;
  private actorFlashTarget: 'player' | 'monster' | null = null;
  private actorFlashColor = '#ffffff';
  private flashUntil = 0;
  private flashDuration = 1;
  private flashColor = '';
  private floats: FloatingText[] = [];
  private particles: Particle[] = [];
  private rings: PulseRing[] = [];
  private afterimages: Afterimage[] = [];

  reset(run: Run) {
    this.lastRelics = run.relics;
    this.lastTimeline = run.timeline.length;
    this.lastCueAt = run.kit?.cue?.at ?? -1;
    this.lastCueKind = run.kit?.cue?.kind ?? '';
    this.lastBonusAt = run.kit?.lastBonus?.at ?? -1;
    this.lastSpawned = run.monster !== null;
    this.lastStatus = run.status;
    this.lastMonsterCoord = run.monster;
    this.lastPlayerCoord = run.player;
    this.trauma = 0;
    this.lastTraumaAt = 0;
    this.shakeMag = 0;
    this.zoomPunch = 0;
    this.lastZoomAt = 0;
    this.hitstopUntil = 0;
    this.hitstopFreezeTime = 0;
    this.actorFlashUntil = 0;
    this.actorFlashTarget = null;
    this.flashUntil = 0;
    this.floats = [];
    this.particles = [];
    this.rings = [];
    this.afterimages = [];
  }

  spawnBurst(
    coord: Coord,
    color: string,
    count: number,
    now: number,
    speed = 1.8
  ) {
    for (let i = 0; i < count; i++) {
      const angle = (Math.PI * 2 * i) / count + ((i * 37) % 10) * 0.05;
      const mag = speed * (0.55 + ((i * 19) % 10) * 0.07);
      this.particles.push({
        x: coord.x,
        y: coord.y,
        vx: Math.cos(angle) * mag,
        vy: Math.sin(angle) * mag,
        size: 0.065 + (i % 3) * 0.025,
        color,
        born: now,
        life: 480 + (i % 4) * 90,
      });
    }
    trimVfxPool(this.particles, VFX_CAPS.particles);
  }

  addFloat(
    text: string,
    color: string,
    coord: Coord,
    now: number,
    life = 1050
  ) {
    // Stagger concurrent floating callouts vertically so simultaneous events stay legible.
    let y = coord.y - 0.42;
    const recent = this.floats.filter(
      (item) => now - item.born < 650 && Math.abs(item.x - coord.x) < 2.2
    );
    while (recent.some((item) => Math.abs(item.y - y) < 0.34)) {
      y -= 0.36;
    }
    this.floats.push({ text, color, x: coord.x, y, born: now, life });
    trimVfxPool(this.floats, VFX_CAPS.floats);
  }

  addRing(
    coord: Coord,
    maxRadius: number,
    color: string,
    now: number,
    life = 520
  ) {
    this.rings.push({
      x: coord.x,
      y: coord.y,
      maxRadius,
      color,
      born: now,
      life,
    });
    trimVfxPool(this.rings, VFX_CAPS.rings);
  }

  private decayTrauma(now: number) {
    if (this.lastTraumaAt > 0 && this.trauma > 0) {
      this.trauma = decayTraumaLevel(this.trauma, this.lastTraumaAt, now);
      if (this.trauma === 0) this.shakeMag = 0;
    }
    this.lastTraumaAt = now;
  }

  kick(now: number, mag: number, _duration: number) {
    this.decayTrauma(now);
    this.trauma = Math.min(1, this.trauma + Math.min(0.85, mag / 10));
    this.shakeMag = Math.max(this.shakeMag, mag);
  }

  punchZoom(now: number, amount: number) {
    if (this.lastZoomAt > 0) {
      this.zoomPunch = stepZoomPunch(this.zoomPunch, this.lastZoomAt, now);
    }
    this.lastZoomAt = now;
    this.zoomPunch = Math.min(0.11, this.zoomPunch + amount);
  }

  zoomScale(now: number, reduced: boolean): number {
    if (reduced) {
      this.zoomPunch = 0;
      this.lastZoomAt = now;
      return 1;
    }
    if (this.lastZoomAt > 0 && this.zoomPunch !== 0) {
      this.zoomPunch = stepZoomPunch(this.zoomPunch, this.lastZoomAt, now);
    }
    this.lastZoomAt = now;
    return 1 + this.zoomPunch;
  }

  triggerHitstop(now: number, ms: number, runTime: number) {
    this.hitstopUntil = Math.max(this.hitstopUntil, now + ms);
    this.hitstopFreezeTime = runTime;
  }

  effectiveTime(now: number, runTime: number) {
    return now < this.hitstopUntil
      ? Math.min(runTime, this.hitstopFreezeTime)
      : runTime;
  }

  flashActor(
    now: number,
    target: 'player' | 'monster',
    color = '#ffffff',
    duration = 95
  ) {
    this.actorFlashTarget = target;
    this.actorFlashColor = color;
    this.actorFlashUntil = now + duration;
  }

  actorFlash(now: number, target: 'player' | 'monster'): string | null {
    return now < this.actorFlashUntil && this.actorFlashTarget === target
      ? this.actorFlashColor
      : null;
  }

  flash(now: number, color: string, duration: number) {
    this.flashColor = color;
    this.flashDuration = duration;
    this.flashUntil = now + duration;
  }

  sync(run: Run, now: number, reduced: boolean, playerLeft: boolean) {
    if (reduced) {
      this.reset(run);
      return;
    }

    if (
      this.lastPlayerCoord &&
      !sameCoord(run.player, this.lastPlayerCoord) &&
      run.kit &&
      run.kit.adrenalineUntil > run.timeMs
    ) {
      this.afterimages.push({
        x: this.lastPlayerCoord.x,
        y: this.lastPlayerCoord.y,
        left: playerLeft,
        frame: 5,
        tint: 'rgba(253, 224, 71, 0.5)',
        born: now,
      });
      trimVfxPool(this.afterimages, VFX_CAPS.afterimages);
    }
    this.lastPlayerCoord = run.player;

    if (run.status !== this.lastStatus) {
      if (run.status === 'caught') {
        this.kick(now, 9.5, 290);
        this.punchZoom(now, 0.1);
        this.triggerHitstop(now, 75, run.timeMs);
        this.flashActor(now, 'player', '#ffffff', 140);
        this.flash(now, 'rgba(255, 38, 72, 0.48)', 280);
        this.spawnBurst(run.player, '#ff3b5c', 22, now, 3.0);
      } else if (run.status === 'escaped') {
        this.punchZoom(now, 0.05);
        this.flash(now, 'rgba(56, 232, 158, 0.34)', 280);
        this.spawnBurst(run.player, '#6ee7b7', 20, now, 2.8);
        this.spawnBurst(run.player, '#fde047', 16, now, 2.3);
      }
      this.lastStatus = run.status;
    }

    if (run.monster && !this.lastSpawned) {
      this.lastSpawned = true;
      this.kick(now, 4.8, 220);
      this.punchZoom(now, 0.045);
      this.flash(now, 'rgba(232, 34, 61, 0.24)', 180);
      this.addRing(run.monster, 3.2, '#ff3b5c', now, 620);
      this.addFloat(CANVAS_TEXT.hunterAwokeFloat, '#ff6b81', run.player, now, 1150);
    }

    if (
      run.monster &&
      this.lastMonsterCoord &&
      !sameCoord(run.monster, this.lastMonsterCoord) &&
      run.rules.TORCH_RADIUS_TILES > 1
    ) {
      const sense = hunterDarkSense(run);
      if (sense) {
        this.addRing(
          run.monster,
          sense.enraged ? 1.45 : 1.05,
          sense.enraged ? '#ff3b5c' : '#e05872',
          now,
          440
        );
      }
    }
    this.lastMonsterCoord = run.monster;

    if (run.relics > this.lastRelics) {
      const gained = relicValue(run.relics, run.rules);
      const tier = run.maze.relicTiers?.[coordKey(run.player)] ?? 'gold';
      const apex = Boolean(run.rules.APEX_EDITION);
      const burstColor =
        apex && tier === 'boon'
          ? '#38bdf8'
          : apex && tier === 'cursed'
            ? '#ff2a4b'
            : '#fbbf24';
      this.spawnBurst(run.player, burstColor, 14, now, 2.4);
      this.addRing(run.player, 2.4, burstColor, now, 520);
      if (
        run.rules.EXIT_RELIC_GOAL > 0 &&
        run.relics === run.rules.EXIT_RELIC_GOAL
      ) {
        this.kick(now, 6.2, 260);
        this.punchZoom(now, 0.065);
        this.triggerHitstop(now, 60, run.timeMs);
        this.flash(now, 'rgba(110, 231, 183, 0.34)', 240);
        this.spawnBurst(run.player, '#6ee7b7', 18, now, 2.9);
        this.addRing(run.player, 4.8, '#6ee7b7', now, 680);
        this.addFloat(
          CANVAS_TEXT.exitUnlockedFloat(gained),
          '#6ee7b7',
          run.player,
          now,
          1400
        );
      } else {
        this.kick(now, 2.8, 120);
        this.flash(
          now,
          apex && tier === 'boon'
            ? 'rgba(56, 189, 248, 0.22)'
            : apex && tier === 'cursed'
              ? 'rgba(255, 42, 75, 0.28)'
              : 'rgba(251, 191, 36, 0.16)',
          160
        );
        if (!apex || tier === 'gold') {
          this.addFloat(
            run.relics >= run.maze.totalRelics
              ? CANVAS_TEXT.allRelicsFloat(gained)
              : CANVAS_TEXT.relicFloat(gained),
            '#fde047',
            run.player,
            now,
            1150
          );
        }
      }
      if (apex && tier === 'boon' && run.kit?.boon) {
        this.addFloat(
          CANVAS_TEXT.boonFloat(localizedBoon(run.kit.boon).badge),
          '#7dd3fc',
          run.player,
          now,
          1350
        );
      } else if (apex && tier === 'cursed') {
        this.kick(now, 6.5, 240);
        this.punchZoom(now, 0.06);
        this.triggerHitstop(now, 55, run.timeMs);
        this.spawnBurst(run.player, '#fde047', 14, now, 2.7);
        this.addFloat(
          CANVAS_TEXT.cursedFloat(gained),
          '#fda4af',
          run.player,
          now,
          1450
        );
      }
      this.lastRelics = run.relics;
    }

    if (run.timeline.length > this.lastTimeline) {
      for (const item of run.timeline.slice(this.lastTimeline)) {
        if (item === 'mud') {
          const resisted =
            run.kit &&
            run.kit.sureFootUntil > run.timeMs &&
            run.lockUntil <= run.timeMs;
          this.spawnBurst(
            run.player,
            resisted ? '#6ee7b7' : '#c084fc',
            10,
            now,
            1.7
          );
          if (!resisted) {
            this.kick(now, 4, 170);
            this.flash(now, 'rgba(168, 85, 247, 0.2)', 150);
            this.addFloat(CANVAS_TEXT.mudTrapFloat, '#e879f9', run.player, now, 950);
          }
        } else if (item === 'flare' && !run.kit) {
          this.addRing(run.player, 4.5, '#67e8f9', now, 580);
          this.addFloat(CANVAS_TEXT.flareUse, '#67e8f9', run.player, now, 900);
        } else if (item === 'stun' && !run.kit) {
          this.addRing(run.player, 3.4, '#38bdf8', now, 520);
          this.addFloat(CANVAS_TEXT.flashFrozen, '#7dd3fc', run.player, now, 950);
        }
      }
      this.lastTimeline = run.timeline.length;
    }

    const cue = run.kit?.cue;
    if (
      cue &&
      (cue.at !== this.lastCueAt || cue.kind !== this.lastCueKind)
    ) {
      this.lastCueAt = cue.at;
      this.lastCueKind = cue.kind;
      CUE_VFX_HANDLERS[cue.kind]?.(this, run, now);
    }

    const bonus = run.kit?.lastBonus;
    if (bonus && bonus.at !== this.lastBonusAt) {
      this.lastBonusAt = bonus.at;
      this.spawnBurst(run.player, '#fde047', 10, now, 2.1);
      const comboSuffix = bonus.combo > 1 ? ` ×${bonus.combo}` : '';
      this.addFloat(
        `${localizeBonusLabel(bonus.label)} +${bonus.points}${comboSuffix}`,
        '#fef08a',
        run.player,
        now,
        1250
      );
    }

    this.floats = this.floats.filter((item) => now - item.born < item.life);
    this.particles = this.particles.filter(
      (item) => now - item.born < item.life
    );
    this.rings = this.rings.filter((item) => now - item.born < item.life);
    this.afterimages = this.afterimages.filter((item) => now - item.born < 220);
  }

  shakeOffset(now: number, reduced: boolean): Coord {
    this.decayTrauma(now);
    if (reduced || this.trauma <= 0.005) return { x: 0, y: 0 };
    const strength = this.trauma * this.trauma * this.shakeMag;
    return {
      x: Math.sin(now * 0.21) * strength,
      y: Math.cos(now * 0.29) * strength,
    };
  }

  drawAfterimages(
    ctx: CanvasRenderingContext2D,
    xFor: (x: number) => number,
    yFor: (y: number) => number,
    tile: number,
    unit: number,
    visualNow: number,
    art: DungeonArt | null,
    runner: Runner,
    reduced: boolean,
    finished: boolean
  ) {
    if (reduced || finished || !this.afterimages.length) return;
    for (const ghost of this.afterimages) {
      const ratio = 1 - (visualNow - ghost.born) / 220;
      if (ratio <= 0) continue;
      const gx = xFor(ghost.x);
      const gy = yFor(ghost.y) + tile * 0.31;
      ctx.save();
      ctx.globalAlpha = ratio * 0.48;
      glow(ctx, gx, gy - tile * 0.25, tile * 0.42, ghost.tint);
      if (art) drawActor(ctx, art, runner, ghost.frame, gx, gy, unit, ghost.left);
      ctx.restore();
    }
  }

  drawRings(
    ctx: CanvasRenderingContext2D,
    xFor: (x: number) => number,
    yFor: (y: number) => number,
    tile: number,
    visualNow: number
  ) {
    for (const ring of this.rings) {
      const progress = Math.min(1, (visualNow - ring.born) / ring.life);
      const radius = tile * ring.maxRadius * (0.2 + 0.8 * progress);
      ctx.save();
      ctx.globalAlpha = (1 - progress) * 0.72;
      ctx.strokeStyle = ring.color;
      ctx.lineWidth = Math.max(1.5, tile * 0.055 * (1 - progress * 0.5));
      ctx.beginPath();
      ctx.arc(xFor(ring.x), yFor(ring.y), radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  drawParticles(
    ctx: CanvasRenderingContext2D,
    xFor: (x: number) => number,
    yFor: (y: number) => number,
    tile: number,
    visualNow: number
  ) {
    for (const part of this.particles) {
      const age = (visualNow - part.born) / 1000;
      const progress = Math.min(1, (visualNow - part.born) / part.life);
      const px = xFor(part.x + part.vx * age);
      const py = yFor(part.y + part.vy * age);
      const size = tile * part.size * (1 - progress * 0.5);
      ctx.save();
      ctx.globalAlpha = 1 - progress;
      ctx.fillStyle = part.color;
      ctx.fillRect(px - size / 2, py - size / 2, size, size);
      ctx.restore();
    }
  }

  drawFloats(
    ctx: CanvasRenderingContext2D,
    xFor: (x: number) => number,
    yFor: (y: number) => number,
    tile: number,
    width: number,
    visualNow: number
  ) {
    const placedY: number[] = [];
    const fontSize = Math.max(10, Math.round(tile * 0.21));
    for (const label of this.floats) {
      const progress = Math.min(1, (visualNow - label.born) / label.life);
      const fx = Math.max(
        tile * 1.35,
        Math.min(width - tile * 1.35, xFor(label.x))
      );
      let fy = Math.max(
        tile * 0.45,
        yFor(label.y) - tile * 0.55 * progress
      );
      while (placedY.some((prev) => Math.abs(prev - fy) < fontSize * 1.25)) {
        fy += fontSize * 1.25;
      }
      placedY.push(fy);
      ctx.save();
      ctx.globalAlpha = progress < 0.72 ? 1 : (1 - progress) / 0.28;
      ctx.font = canvasFont(fontSize);
      ctx.textAlign = 'center';
      ctx.fillStyle = '#07060be6';
      ctx.fillText(label.text, fx + 1.5, fy + 1.5);
      ctx.fillStyle = label.color;
      ctx.fillText(label.text, fx, fy);
      ctx.restore();
    }
  }

  drawFlash(
    ctx: CanvasRenderingContext2D,
    width: number,
    visualNow: number,
    reduced: boolean
  ) {
    if (reduced || visualNow >= this.flashUntil) return;
    const ratio = (this.flashUntil - visualNow) / this.flashDuration;
    ctx.save();
    ctx.globalAlpha = ratio;
    ctx.fillStyle = this.flashColor;
    ctx.fillRect(0, 0, width, width);
    ctx.restore();
  }
}
