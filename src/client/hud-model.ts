import type { DailyResponse, StartResponse } from '../shared/api.ts';
import { activeCombo, type Loadout } from '../shared/arsenal.ts';
import type { Run } from '../shared/engine.ts';
import type { HuntMode } from '../shared/hunter.ts';
import {
  HUD_TEXT,
  localizeBonusLabel,
  localizeImpactLabel,
  localizedBoon,
  localizedHunter,
  localizedRunner,
} from './locale.ts';
import type { Threat } from './renderer/model.ts';

export type HudState = Readonly<{
  steps: number;
  hunter: boolean;
  locked: boolean;
  stunned: boolean;
  enraged: boolean;
  flare: boolean;
  exitUnlocked: boolean;
  relicsNeeded: number;
  styleScore: number;
  combo: number;
  adrenaline: boolean;
  beaconLive: boolean;
  boonBadge: string | null;
  apexOverdrive: boolean;
  remaining: number;
  behavior: HuntMode | undefined;
  attack: NonNullable<Loadout['attack']> | null | false;
  urgentCounter: boolean;
  pressure: string;
  status: string;
  headline: string;
  mode: string;
}>;

export function deriveHudState(
  run: Run,
  daily: DailyResponse,
  start: StartResponse | null,
  phase: 'title' | 'playing' | 'result',
  danger: Threat | null
): HudState {
  const steps = run.moves.length;
  const hunter = run.monster !== null;
  const locked = run.timeMs < run.lockUntil;
  const stunned = hunter && run.timeMs < run.stunUntil;
  const enraged = hunter && run.timeMs < run.enrageUntil;
  const flare = run.timeMs < run.flareUntil;
  const exitUnlocked = run.relics >= run.rules.EXIT_RELIC_GOAL;
  const relicsNeeded = Math.max(0, run.rules.EXIT_RELIC_GOAL - run.relics);
  const kit = run.kit;
  const styleScore = kit?.styleScore ?? 0;
  const combo = activeCombo(run);
  const adrenaline = Boolean(kit && kit.adrenalineUntil > run.timeMs);
  const beaconLive = Boolean(kit && kit.beaconUntil > run.timeMs);
  const boonBadge =
    kit?.boon && (kit.boon !== 'frostward' || kit.frostWard)
      ? localizedBoon(kit.boon).badge
      : null;
  const apexOverdrive = Boolean(run.rules.CHASE_REBALANCE && run.relics >= 3);
  const remaining = Math.max(0, run.rules.MONSTER_SPAWN_STEP - steps);
  const behavior = run.hunt?.mode;
  const attack = !stunned && kit?.attack ? kit.attack : false;
  const urgentCounter = Boolean(
    !stunned && (attack || (danger && danger.steps <= 2))
  );
  const cue = kit?.cue;
  const bonus = kit?.lastBonus;
  const bonusLabel =
    bonus && run.timeMs - bonus.at < 950
      ? `${localizeBonusLabel(bonus.label)}! +${bonus.points}${bonus.combo > 1 ? ` ×${bonus.combo}` : ''}`
      : null;
  const impact =
    bonusLabel && cue && bonus && bonus.at >= cue.at
      ? bonusLabel
      : cue && run.timeMs - cue.at < 900
        ? (localizeImpactLabel(cue.kind) ??
          (cue.kind === 'skill' && kit
            ? localizedRunner(kit.cast.runner).skill
            : null))
        : bonusLabel;
  const pressure = stunned
    ? 'ice'
    : attack
      ? 'attack'
      : behavior === 'cutoff' || behavior === 'recover'
        ? behavior
        : hunter
          ? 'hunt'
          : 'ready';
  const status = attack
    ? HUD_TEXT.attackIncoming(localizedHunter(attack.kind).skill)
    : locked
      ? HUD_TEXT.locked
      : stunned
        ? HUD_TEXT.stunned
        : behavior === 'cutoff' || behavior === 'recover'
          ? HUD_TEXT.huntLabels[behavior]
          : danger
            ? HUD_TEXT.danger
            : enraged
              ? HUD_TEXT.enraged
              : behavior
                ? HUD_TEXT.huntLabels[behavior]
                : hunter
                  ? HUD_TEXT.huntLive
                  : steps
                    ? HUD_TEXT.headStart
                    : HUD_TEXT.readyToRun;
  const latest = run.timeline.at(-1);
  const flash =
    phase === 'playing' && run.timeMs - (run.moves.at(-1)?.timeMs ?? 0) < 720
      ? latest === 'relic'
        ? HUD_TEXT.relicFound
        : latest === 'flare'
          ? HUD_TEXT.flareLit
          : latest === 'stun'
            ? HUD_TEXT.hunterFrozen
            : null
      : null;
  const headline =
    attack || behavior === 'cutoff' ? status : ((kit ? impact : flash) ?? status);
  const mode =
    start?.mode === 'practice' || !daily.user.username
      ? HUD_TEXT.modes.practice
      : start?.mode === 'replay'
        ? HUD_TEXT.modes.replay
        : HUD_TEXT.modes.first;

  return {
    steps,
    hunter,
    locked,
    stunned,
    enraged,
    flare,
    exitUnlocked,
    relicsNeeded,
    styleScore,
    combo,
    adrenaline,
    beaconLive,
    boonBadge,
    apexOverdrive,
    remaining,
    behavior,
    attack,
    urgentCounter,
    pressure,
    status,
    headline,
    mode,
  };
}
