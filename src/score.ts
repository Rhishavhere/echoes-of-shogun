import { contact, replayStart } from "./rendering/replay.ts";
import { settings } from "./settings";
export function score(ctx: AudioContext) {
  const master = ctx.createGain();
  master.connect(ctx.destination);
  const noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  function envelope(
    source: AudioScheduledSourceNode,
    node: AudioNode,
    length: number,
    level: number,
    attack = 0.007,
  ) {
    const v = ctx.createGain(),
      now = ctx.currentTime;
    v.gain.setValueAtTime(0, now);
    v.gain.linearRampToValueAtTime(level, now + attack);
    v.gain.exponentialRampToValueAtTime(0.00001, now + length);
    node.connect(v).connect(master);
    source.start();
    source.stop(now + length);
  }
  function air(freq: number, length: number, level: number, attack = 0.007) {
    const source = ctx.createBufferSource(),
      filter = ctx.createBiquadFilter();
    source.buffer = noise;
    filter.type = "bandpass";
    filter.frequency.value = freq;
    source.connect(filter);
    envelope(source, filter, length, level, attack);
  }
  function tone(f: number, to: number, length: number, level = 0.16) {
    const o = ctx.createOscillator();
    o.frequency.setValueAtTime(f, ctx.currentTime);
    o.frequency.exponentialRampToValueAtTime(to, ctx.currentTime + length);
    envelope(o, o, length, level);
  }
  const melody = [0, 7, 10, 14, 12, 7, 5, 2, 0, 5, 7, 12, 14, 17, 10, 7];
  let beat = 0,
    next = 0,
    storm = -1;
  const phrase = [
    [0, 0],
    [0.48, 7],
    [replayStart, 12],
    [1.36, 14],
    [1.78, 19],
    [2.2, 14],
    [2.61, 12],
    [2.99, 7],
    [contact, 0],
    [contact + 0.42, 7],
    [contact + 0.83, 12],
  ];
  let lastCue = -1;
  function update(
    t: number,
    chapter: number,
    fight: boolean,
    active: boolean,
    muted: boolean,
    rush: boolean,
    finish: number | null = null,
  ) {
    master.gain.setTargetAtTime(
      muted ? 0 : settings.volume * (active || finish !== null ? 1 : 0.22),
      ctx.currentTime,
      0.035,
    );
    if (finish !== null) {
      // Use the film clock so a skipped replay cannot leave scheduled notes.
      const base = chapter === 1 ? 146.83 : 196;
      for (const [at, semitones] of phrase) {
        if (at <= lastCue || at > finish) continue;
        const n = base * 2 ** (semitones / 12);
        tone(n * 1.004, n, 1.7, 0.115);
        tone(n * 2, n * 2.001, 1.03, 0.044);
        if (at === 0 || at === replayStart || at === contact) {
          tone(base * 0.5, base * 0.498, 2.9, 0.17);
          tone(122, 42, 0.56, 0.23);
        }
      }
      lastCue = finish;
      return;
    }
    lastCue = -1;
    if (!active) return;
    if (chapter === 1 && t % 9 > 1.55 && Math.floor(t / 9) !== storm) {
      storm = Math.floor(t / 9);
      air(105, 2.9, 0.63, 0.15);
      tone(64, 25, 2.3, 0.2);
    }
    if (t < next) return;
    next = t + (fight ? (rush ? 0.245 : 0.34) : 0.57);
    beat = (beat + 1) % 32;
    if (beat % 4 === 0 || (fight && beat % 8 === 5))
      tone(124, 41, 0.35, fight ? 0.17 : 0.06);
    if (beat % 8 === 1 || (chapter === 1 && beat % 2 === 1))
      air(chapter === 1 ? 2400 : 520, 2.9, chapter === 1 ? 0.05 : 0.1, 0.6);
    if (chapter === 0 && !fight && beat === 11) {
      tone(1550, 2510, 0.2, 0.028);
      tone(2950, 2060, 0.31, 0.014);
    }
    if (beat % 2 === 0 || beat % 7 === 0) {
      const n =
        (chapter === 1 ? 146.83 : 196) *
        Math.pow(2, melody[(beat >> 1) % 16] / 12);
      tone(n * 1.008, n, 1.45, 0.065);
      tone(n * 2, n * 1.99, 0.46, 0.032);
      air(1800, 0.065, 0.045);
    }
  }
  return { tone, air, update };
}
