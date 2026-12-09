import type { Run, TimelineEvent } from '../../shared/engine.ts';
import type { HuntMode } from '../../shared/hunter.ts';
import { sameCoord } from '../../shared/maze.ts';
import type { Loadout } from '../../shared/arsenal.ts';
import type { Coord } from '../../shared/types.ts';
import foleyUrl from '../assets/foley.wav?url';
import { synthesizeAmbient } from './ambient.ts';
import { FOLEY, FOLEY_RATE } from './foley.ts';

const FOOTSTEPS: readonly (keyof typeof FOLEY)[] = ['stepA', 'stepB', 'stepC'];

export class MazeAudio {
  private context: AudioContext | null = null;
  private bus: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private foley: AudioBuffer | null = null;
  private foleyRequest: Promise<void> | null = null;
  private ambient: AudioBuffer | null = null;
  private ambientRequested = false;
  private music: {
    source: AudioBufferSourceNode;
    gain: GainNode;
    quiet: boolean;
    rate: number;
  } | null = null;
  private run: Run | null = null;
  private lastEvent = 0;
  private lastStep = 0;
  private lastHunter: Coord | null = null;
  private lastHuntMode: HuntMode | undefined;
  private lastCue: Loadout['cue'] | undefined;
  private wallAt = -Infinity;
  private heartbeat: { period: number; bucket: number } | null = null;

  unlock() {
    try {
      this.context ??= new AudioContext();
      if (this.context.state !== 'running')
        void this.context.resume().catch(() => {});
      const ctx = this.context;
      this.foleyRequest ??= fetch(foleyUrl)
        .then((response) => {
          if (!response.ok) throw new Error('Unable to load foley');
          return response.arrayBuffer();
        })
        .then((samples) => ctx.decodeAudioData(samples))
        .then((samples) => {
          if (this.context === ctx) this.foley = samples;
        })
        .catch(() => {
          if (this.context === ctx) this.foleyRequest = null;
        });
    } catch {
      // Visual warnings remain active when Web Audio is unavailable.
    }
  }

  stop() {
    this.stopMusic();
    this.bus?.disconnect();
    this.bus = null;
  }

  close() {
    this.stop();
    if (this.context) void this.context.close().catch(() => {});
    this.context = null;
    this.noise = null;
    this.foley = null;
    this.foleyRequest = null;
  }

  // Short square-wave selection cue adapted from the Jfxr Blip/select preset
  // (Copyright (c) 2014, Thomas ten Cate, BSD-3-Clause. See docs/licenses/Jfxr.txt).
  select() {
    if (!this.sample('latch', 0.15, 1.12))
      this.tone('square', 420, 520, 0.075, 0.08, 0, 1400);
  }

  private jitter(span = 0.06) {
    return 1 + (Math.random() * 2 - 1) * span;
  }

  bump() {
    const at = this.context?.currentTime;
    if (at === undefined || at - this.wallAt < 0.105) return;
    this.wallAt = at;
    if (
      !this.sample(
        'wall',
        0.24 * this.jitter(0.08),
        0.82 * this.jitter(0.06)
      )
    )
      this.hiss(0.08, 'lowpass', 550, 240, 0.19);
  }

  private sample(key: keyof typeof FOLEY, volume: number, rate = 1, pan = 0) {
    const { offset, frames } = FOLEY[key];
    if (!this.foley) return false;
    const envelope = this.envelope(
      0,
      frames / FOLEY_RATE / rate + 0.015,
      volume
    );
    if (!envelope) return false;
    const { ctx, gain, at } = envelope;
    const sample = ctx.createBufferSource();
    const stereo = ctx.createStereoPanner();
    stereo.pan.value = pan;
    sample.buffer = this.foley;
    sample.playbackRate.value = rate;
    sample.connect(stereo).connect(gain);
    sample.start(at, offset / FOLEY_RATE, frames / FOLEY_RATE);
    sample.onended = () => {
      sample.disconnect();
      stereo.disconnect();
      gain.disconnect();
    };
    return true;
  }

  private stopMusic() {
    if (!this.music) return;
    this.music.source.stop();
    this.music.source.disconnect();
    this.music.gain.disconnect();
    this.music = null;
  }

  private playMusic(run: Run, quiet: boolean) {
    const ctx = this.context;
    if (run.status !== 'playing' || !ctx || ctx.state !== 'running') {
      this.stopMusic();
      return;
    }
    if (!this.ambientRequested) {
      this.ambientRequested = true;
      void synthesizeAmbient()
        .then((buffer) => {
          this.ambient = buffer;
        })
        .catch(() => {});
    }
    if (!this.ambient) return;
    const frenzy =
      run.rules.EXIT_RELIC_GOAL > 0 && run.relics >= run.rules.EXIT_RELIC_GOAL;
    const enraged = run.timeMs < run.enrageUntil;
    const targetRate =
      enraged || (frenzy && run.relics >= 3) ? 1.2 : frenzy ? 1.12 : 1;
    if (!this.music) {
      const source = ctx.createBufferSource();
      const gain = ctx.createGain();
      source.buffer = this.ambient;
      source.loop = true;
      source.playbackRate.setValueAtTime(targetRate, ctx.currentTime);
      gain.gain.setValueAtTime(0, ctx.currentTime);
      gain.gain.setTargetAtTime(quiet ? 0.15 : 0.21, ctx.currentTime, 0.16);
      source.connect(gain);
      gain.connect(ctx.destination);
      source.start(0, (run.timeMs / 1000) % this.ambient.duration);
      this.music = { source, gain, quiet, rate: targetRate };
    } else {
      if (this.music.quiet !== quiet) {
        this.music.quiet = quiet;
        this.music.gain.gain.setTargetAtTime(
          quiet ? 0.15 : 0.21,
          ctx.currentTime,
          0.12
        );
      }
      if (this.music.rate !== targetRate) {
        this.music.rate = targetRate;
        this.music.source.playbackRate.setTargetAtTime(
          targetRate,
          ctx.currentTime,
          0.2
        );
      }
    }
  }

  update(run: Run | null, period: number | null, silent: boolean) {
    if (this.run !== run) {
      this.stop();
      this.run = run;
      this.lastEvent = run?.timeline.length ?? 0;
      this.lastStep = run?.moves.length ?? 0;
      this.lastHunter = run?.monster ?? null;
      this.lastHuntMode = run?.hunt?.mode;
      this.lastCue = run?.kit?.cue;
      this.heartbeat = null;
    }
    if (!run) return;
    const steps = run.moves.length;
    const additions =
      run.timeline.length > this.lastEvent
        ? run.timeline.slice(this.lastEvent)
        : null;
    const stepped = steps > this.lastStep;
    const cutoff =
      run.hunt?.mode === 'cutoff' && this.lastHuntMode !== 'cutoff';
    this.lastHuntMode = run.hunt?.mode;
    const cue = run.kit?.cue === this.lastCue ? null : run.kit?.cue;
    this.lastCue = run.kit?.cue;
    const hunterMoved =
      this.lastHunter &&
      run.monster &&
      !sameCoord(this.lastHunter, run.monster);
    this.lastHunter = run.monster;
    this.lastEvent = run.timeline.length;
    this.lastStep = steps;
    if (silent) {
      this.stop();
      return;
    }
    this.playMusic(run, period !== null);
    if (cutoff) {
      this.tone('triangle', 245, 165, 0.12, 0.19);
      this.tone('triangle', 290, 185, 0.16, 0.16, 0.11);
    }
    const comboScale = Math.pow(
      2,
      (Math.min(5, Math.max(1, run.kit?.combo ?? 1)) - 1) * (2 / 12)
    );
    if (cue?.kind === 'attack') {
      this.tone('sawtooth', 165, 82, 0.27, 0.19, 0, 740);
      this.tone('triangle', 240, 145, 0.18, 0.15, 0.06);
      this.tone('sine', 520, 390, 0.11, 0.13, 0.02);
    } else if (cue?.kind === 'block' || cue?.kind === 'interrupt') {
      this.sample('latch', 0.45, 0.92 * Math.min(1.25, comboScale));
      this.tone('sine', 115, 38, 0.14, 0.24);
      this.tone('triangle', 580 * comboScale, 920 * comboScale, 0.17, 0.17);
      this.tone('sine', 880 * comboScale, 1280 * comboScale, 0.2, 0.13, 0.055);
    } else if (cue?.kind === 'boon') {
      this.tone('triangle', 523.25, 659.25, 0.14, 0.14);
      this.tone('sine', 659.25, 1046.5, 0.22, 0.14, 0.06);
      this.tone('sine', 1046.5, 1318.5, 0.24, 0.11, 0.12);
    } else if (cue?.kind === 'cursed') {
      this.sample('coin', 0.36, 0.85);
      this.tone('sine', 115, 38, 0.14, 0.24);
      this.tone('sawtooth', 140, 70, 0.32, 0.18, 0, 520);
      this.tone('triangle', 784, 1175, 0.18, 0.14, 0.08);
    } else if (cue?.kind === 'breach') {
      this.sample('wall', 0.42, 0.72);
      this.tone('sine', 115, 38, 0.14, 0.24);
      this.hiss(0.14, 'bandpass', 620, 220, 0.24);
      this.tone('triangle', 260, 520, 0.18, 0.16, 0.03);
    } else if (cue?.kind === 'crash') {
      this.sample('wall', 0.44, 0.65);
      this.tone('sine', 115, 38, 0.14, 0.24);
      this.tone('triangle', 480 * comboScale, 840 * comboScale, 0.18, 0.15, 0.05);
    } else if (cue?.kind === 'expose') {
      this.tone('sine', 115, 38, 0.14, 0.24);
      this.hiss(0.16, 'bandpass', 400, 1800, 0.18);
      this.tone('sine', 784, 1318, 0.18, 0.15);
    } else if (cue?.kind === 'ward') {
      this.sample('latch', 0.3, 1.3);
      this.tone('sine', 987.77, 1479.98, 0.2, 0.14);
    } else if (cue?.kind === 'unlocked') {
      this.sample('gate', 0.36, 1.35);
      this.tone('sine', 115, 48, 0.16, 0.2);
      this.tone('triangle', 523, 784, 0.16, 0.17);
      this.tone('sine', 784, 1046, 0.22, 0.16, 0.07);
      this.tone('sine', 1046, 1318, 0.26, 0.14, 0.14);
      this.tone('sine', 1567.98, 1567.98, 0.28, 0.11, 0.2);
    } else if (cue?.kind === 'sealed') {
      this.sample('wall', 0.3, 0.65);
      this.tone('square', 170, 115, 0.14, 0.11, 0, 520);
    } else if (
      cue?.kind === 'dodge' ||
      cue?.kind === 'closeCall' ||
      cue?.kind === 'resist'
    ) {
      this.tone('sine', 520 * comboScale, 820 * comboScale, 0.13, 0.12);
      this.tone('triangle', 740 * comboScale, 990 * comboScale, 0.11, 0.08, 0.05);
    } else if (cue?.kind === 'skill') {
      const runner = run.kit?.cast.runner;
      if (runner === 'knight') {
        this.sample('latch', 0.28, 1.04);
        this.tone('triangle', 390, 580, 0.14, 0.13);
        this.tone('sine', 920, 1180, 0.12, 0.09, 0.03);
      } else {
        this.sample('mud', 0.22, 1.25);
        this.tone('triangle', 240, 410, 0.16, 0.14);
        this.tone('sine', 620, 780, 0.14, 0.1, 0.04);
      }
    } else if (cue?.kind === 'bash') {
      this.sample('latch', 0.44, 0.84);
      this.tone('sine', 110, 36, 0.16, 0.25);
      this.tone('triangle', 320, 610, 0.16, 0.17);
      this.tone('sine', 740, 980, 0.14, 0.12, 0.04);
    } else if (cue?.kind === 'bogged') {
      this.sample('mud', 0.32, 0.9);
      this.tone('triangle', 260, 520, 0.15, 0.15);
      this.tone('sine', 660, 880, 0.16, 0.12, 0.05);
    } else if (cue?.kind === 'scorch' || cue?.kind === 'purge') {
      this.hiss(0.18, 'bandpass', 480, 1700, 0.19);
      this.tone('triangle', 520, 840, 0.16, 0.14);
    } else if (cue?.kind === 'shock') {
      this.sample('latch', 0.36, 1.18);
      this.tone('sine', 120, 40, 0.15, 0.22);
      this.tone('sawtooth', 540, 220, 0.16, 0.14, 0, 1200);
    } else if (cue?.kind === 'flare' || cue?.kind === 'flash') {
      this.tone('triangle', 440, 710, 0.18, 0.14);
    }
    if (
      stepped &&
      !additions?.includes('mud') &&
      !this.sample(
        FOOTSTEPS[(steps - 1) % FOOTSTEPS.length]!,
        0.26 * this.jitter(0.08),
        (0.97 + (steps % 4) * 0.035) * this.jitter(0.055)
      )
    )
      this.hiss(0.068, 'lowpass', 750, 360, 0.23);
    if (additions) for (const event of additions) this.event(event, run);
    if (
      run.spawnedAt !== null &&
      stepped &&
      steps === run.rules.MONSTER_SPAWN_STEP
    ) {
      this.sample('gate', 0.44, 0.78);
      this.tone('sawtooth', 135, 47, 0.45, 0.23, 0, 480);
    }
    if (hunterMoved && run.monster && period && run.status === 'playing')
      this.sample(
        'stepC',
        0.18 * this.jitter(0.08),
        0.69 * this.jitter(0.06),
        Math.sign(run.monster.x - run.player.x) * 0.65
      );
    if (!period) this.heartbeat = null;
    else {
      const bucket = Math.floor(run.timeMs / period);
      if (
        this.heartbeat?.bucket !== bucket ||
        this.heartbeat.period !== period
      ) {
        this.heartbeat = { period, bucket };
        const closeBoost = period <= 360 ? 1.28 : 1;
        this.tone('sine', 58, 45, 0.095, 0.21 * closeBoost);
        this.tone(
          'sine',
          55,
          45,
          0.08,
          0.14 * closeBoost,
          Math.min(0.11, period / 4000)
        );
        this.tone('triangle', 110, 64, 0.085, 0.12 * closeBoost, 0, 280);
      }
    }
  }

  private event(event: TimelineEvent, run: Run) {
    const relicNotes = [523.25, 587.33, 659.25, 783.99, 1046.5];
    switch (event) {
      case 'relic': {
        const idx = Math.min(relicNotes.length - 1, Math.max(0, run.relics - 1));
        const base = relicNotes[idx] ?? 523.25;
        this.sample('coin', 0.32, 0.96 + idx * 0.07);
        this.tone('triangle', base, base * 1.5, 0.17, 0.15);
        this.tone('sine', base * 1.5, base * 2, 0.14, 0.09, 0.05);
        break;
      }
      case 'flare':
        this.hiss(0.18, 'bandpass', 300, 1600, 0.16);
        this.tone('triangle', 360, 760, 0.15, 0.11, 0, 1250);
        break;
      case 'stun':
        this.sample('latch', 0.24, 1.24);
        this.tone('triangle', 840, 370, 0.21, 0.13, 0, 1490);
        break;
      case 'mud':
        if (!this.sample('mud', 0.36, 0.78))
          this.hiss(0.16, 'lowpass', 360, 180, 0.34);
        break;
      case 'caught':
        this.sample('caught', 0.48, 0.8);
        this.tone('sawtooth', 72, 33, 0.36, 0.25, 0, 360);
        this.hiss(0.11, 'lowpass', 680, 130, 0.22);
        break;
      case 'escaped':
        this.sample('latch', 0.28, 1.15);
        this.tone('sine', 523.25, 523.25, 0.36, 0.13);
        this.tone('sine', 659.25, 659.25, 0.36, 0.11, 0.055);
        this.tone('sine', 783.99, 783.99, 0.38, 0.11, 0.11);
        this.tone('triangle', 1046.5, 1046.5, 0.46, 0.12, 0.17);
        this.tone('sine', 1318.5, 1318.5, 0.44, 0.1, 0.23);
        break;
    }
  }

  private envelope(delay: number, duration: number, volume: number) {
    const ctx = this.context;
    if (!ctx || ctx.state !== 'running') return null;
    if (!this.bus) {
      this.bus = ctx.createGain();
      this.bus.gain.value = 0.64;
      this.bus.connect(ctx.destination);
    }
    const at = ctx.currentTime + delay;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(
      volume,
      at + Math.min(0.012, duration / 4)
    );
    gain.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    gain.connect(this.bus);
    return { ctx, gain, at };
  }

  private tone(
    type: OscillatorType,
    start: number,
    end: number,
    duration: number,
    volume: number,
    delay = 0,
    cutoff?: number
  ) {
    const envelope = this.envelope(delay, duration, volume);
    if (!envelope) return;
    const { ctx, gain, at } = envelope;
    const oscillator = ctx.createOscillator();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(start, at);
    oscillator.frequency.exponentialRampToValueAtTime(end, at + duration);
    if (cutoff) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = cutoff;
      oscillator.connect(filter);
      filter.connect(gain);
    } else oscillator.connect(gain);
    oscillator.start(at);
    oscillator.stop(at + duration);
    oscillator.onended = () => gain.disconnect();
  }

  private hiss(
    duration: number,
    type: BiquadFilterType,
    start: number,
    end: number,
    volume: number
  ) {
    const envelope = this.envelope(0, duration, volume);
    if (!envelope) return;
    const { ctx, gain, at } = envelope;
    if (!this.noise) {
      this.noise = ctx.createBuffer(
        1,
        Math.ceil(ctx.sampleRate * 0.18),
        ctx.sampleRate
      );
      const channel = this.noise.getChannelData(0);
      for (let i = 0; i < channel.length; i++)
        channel[i] = Math.random() * 2 - 1;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(start, at);
    filter.frequency.exponentialRampToValueAtTime(end, at + duration);
    noise.connect(filter);
    filter.connect(gain);
    noise.start(at);
    noise.stop(at + duration);
    noise.onended = () => gain.disconnect();
  }
}
