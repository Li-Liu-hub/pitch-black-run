import {
  AMBIENT_NOTES,
  LOOP_BEATS,
  SECONDS_PER_BEAT,
} from './ambient-score.ts';

// The score is low-passed at 420 Hz. Keep its dedicated mono buffer small.
const SAMPLE_RATE = 8_000;

export async function synthesizeAmbient() {
  const seconds = LOOP_BEATS * SECONDS_PER_BEAT;
  const ctx = new OfflineAudioContext(
    1,
    Math.ceil(seconds * SAMPLE_RATE),
    SAMPLE_RATE
  );
  const mix = ctx.createBiquadFilter();
  mix.type = 'lowpass';
  mix.frequency.value = 420;
  mix.connect(ctx.destination);

  for (const [start, beats, pitch, track] of AMBIENT_NOTES) {
    const at = start * SECONDS_PER_BEAT;
    const duration = beats * SECONDS_PER_BEAT;
    const tone = ctx.createOscillator();
    const envelope = ctx.createGain();
    const pad = track !== 3;
    tone.type = pad ? 'sine' : 'triangle';
    tone.frequency.value = 440 * 2 ** ((pitch - 69) / 12);
    envelope.gain.setValueAtTime(0, at);
    envelope.gain.linearRampToValueAtTime(
      pad ? 0.26 : 0.16,
      at + Math.min(pad ? 0.85 : 0.12, duration * 0.35)
    );
    envelope.gain.linearRampToValueAtTime(
      0,
      Math.min(seconds, at + duration + (pad ? 0.75 : 0.5))
    );
    tone.connect(envelope);
    envelope.connect(mix);
    tone.start(at);
    tone.stop(Math.min(seconds, at + duration + 0.85));
  }

  return ctx.startRendering();
}
