// Christmas music box, synthesized live in WebAudio (used when audio/song.mp3 is missing).
//
// One loop (~53 s):
//   1) "Astro del ciel" (Silent Night, F. X. Gruber 1818, public domain) on a music box,
//      over a warm pad that follows the carol's harmony;
//   2) a lullaby interlude: music-box arpeggios on C - Am - F - G with a few high twinkles.
// Everything is enveloped (no hard starts/stops) so it never clicks.

const EIGHTH = 0.44; // seconds per eighth note (6/8, very calm)
const BAR = EIGHTH * 6;

const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);

// [midi, length in eighths]: played one octave up on the music box
const MELODY = [
  [67, 1.5], [69, 0.5], [67, 1], [64, 3],
  [67, 1.5], [69, 0.5], [67, 1], [64, 3],
  [74, 2], [74, 1], [71, 3],
  [72, 2], [72, 1], [67, 3],
  [69, 2], [69, 1], [72, 1.5], [71, 0.5], [69, 1],
  [67, 1.5], [69, 0.5], [67, 1], [64, 3],
  [69, 2], [69, 1], [72, 1.5], [71, 0.5], [69, 1],
  [67, 1.5], [69, 0.5], [67, 1], [64, 3],
  [74, 2], [74, 1], [77, 1.5], [74, 0.5], [71, 1],
  [72, 3], [76, 3],
  [72, 1.5], [67, 0.5], [64, 1], [67, 1.5], [65, 0.5], [62, 1],
  [60, 6],
];

const CHORDS = {
  C: [48, 55, 60, 64],
  G: [43, 55, 59, 62],
  G7: [43, 53, 59, 62],
  F: [41, 53, 57, 60],
  Am: [45, 52, 57, 60],
};
// One entry per bar of the carol ("C|G7" = half bar each)
const CAROL_HARMONY = ["C", "C", "G", "C", "F", "C", "F", "C", "G", "C", "C|G7", "C"];

// Interlude: arpeggio per bar (absolute midi, played one octave up)
const ARPS = {
  C: [60, 67, 72, 76, 72, 67],
  Am: [57, 64, 69, 72, 69, 64],
  F: [53, 60, 65, 69, 65, 60],
  G: [55, 62, 67, 71, 67, 62],
};
const INTERLUDE = ["C", "Am", "F", "G", "C", "Am", "F", "G"];

function buildEvents() {
  const events = [];
  // Seeded jitter so every loop sounds the same (and human, not robotic)
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

  // 1) The carol
  let t = 0;
  for (const [m, len] of MELODY) {
    const e = t / EIGHTH;
    const accent = Math.abs(e - Math.round(e / 3) * 3) < 0.01 ? 0.08 : 0; // strong beats of 6/8
    events.push({ t: t + (rnd() - 0.5) * 0.016, type: "box", midi: m + 12, vel: 0.78 + accent + (rnd() - 0.5) * 0.1 });
    t += len * EIGHTH;
  }
  CAROL_HARMONY.forEach((name, bar) => {
    const parts = name.split("|");
    const dur = BAR / parts.length;
    parts.forEach((p, i) => events.push({ t: bar * BAR + i * dur, type: "pad", notes: CHORDS[p], dur }));
  });
  const carolEnd = CAROL_HARMONY.length * BAR;

  // 2) The lullaby interlude
  INTERLUDE.forEach((name, bar) => {
    const t0 = carolEnd + bar * BAR;
    events.push({ t: t0, type: "pad", notes: CHORDS[name], dur: BAR });
    ARPS[name].forEach((m, i) => {
      events.push({
        t: t0 + i * EIGHTH + (rnd() - 0.5) * 0.014,
        type: "box",
        midi: m + 12,
        vel: (i === 0 ? 0.5 : 0.36) + (rnd() - 0.5) * 0.08,
      });
    });
    if (bar % 2 === 1) {
      const top = ARPS[name][3] + 24;
      events.push({ t: t0 + 3.5 * EIGHTH, type: "box", midi: top, vel: 0.2 });
      events.push({ t: t0 + 4.0 * EIGHTH, type: "box", midi: top + 7, vel: 0.14 });
    }
  });

  events.sort((a, b) => a.t - b.t);
  return { events, loopLength: carolEnd + INTERLUDE.length * BAR };
}

function createHallImpulse(ctx, duration = 3.4, decay = 2.3) {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * duration);
  const impulse = ctx.createBuffer(2, length, rate);
  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const env = Math.min(1, i / (rate * 0.02)) * Math.pow(1 - i / length, decay);
      lp = lp * 0.6 + (Math.random() * 2 - 1) * 0.4;
      data[i] = lp * env * 0.7;
    }
  }
  return impulse;
}

/**
 * @param {BaseAudioContext} ctx   (works with an OfflineAudioContext too)
 * @param {AudioNode} destination
 */
export function createChristmasMusic(ctx, destination) {
  const { events, loopLength } = buildEvents();

  // Bus: dry + hall reverb
  const input = ctx.createGain();
  input.gain.value = 1;
  input.connect(destination);
  const reverb = ctx.createConvolver();
  reverb.buffer = createHallImpulse(ctx);
  const wet = ctx.createGain();
  wet.gain.value = 0.36;
  input.connect(reverb);
  reverb.connect(wet);
  wet.connect(destination);

  // Pad gets its own soft low-pass so it stays a warm bed under the music box
  const padBus = ctx.createBiquadFilter();
  padBus.type = "lowpass";
  padBus.frequency.value = 820;
  padBus.Q.value = 0.4;
  padBus.connect(input);

  function playBox(midi, when, vel) {
    const f = midiToFreq(midi);
    const out = ctx.createGain();
    out.gain.value = 0.2 * vel;
    let node = out;
    if (ctx.createStereoPanner) {
      const pan = ctx.createStereoPanner();
      pan.pan.value = Math.max(-0.35, Math.min(0.35, (midi - 79) / 22));
      out.connect(pan);
      node = pan;
    }
    node.connect(input);

    const shorten = Math.pow(880 / f, 0.35); // high tines ring shorter
    // [ratio, amplitude, decay time constant]: a slightly inharmonic metal tine
    const partials = [
      [1, 1.0, 0.95],
      [2.0, 0.28, 0.32],
      [3.01, 0.09, 0.15],
      [4.17, 0.05, 0.07],
    ];
    let end = when;
    for (const [ratio, amp, tau0] of partials) {
      const pf = f * ratio;
      if (pf > 11000) continue;
      const tau = tau0 * shorten;
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = pf;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, when);
      g.gain.linearRampToValueAtTime(amp, when + 0.006);
      g.gain.setTargetAtTime(0, when + 0.006, tau);
      osc.connect(g);
      g.connect(out);
      osc.start(when);
      const stopAt = when + 0.006 + tau * 9;
      osc.stop(stopAt);
      end = Math.max(end, stopAt);
    }
    return end;
  }

  function playPad(notes, when, dur) {
    notes.forEach((m, i) => {
      const osc = ctx.createOscillator();
      osc.type = i === 0 ? "sine" : "triangle";
      osc.frequency.value = midiToFreq(m);
      osc.detune.value = i === 0 ? 0 : (i % 2 ? 4 : -4);
      const g = ctx.createGain();
      const level = i === 0 ? 0.085 : 0.042;
      g.gain.setValueAtTime(0, when);
      g.gain.setTargetAtTime(level, when, 0.35);
      g.gain.setTargetAtTime(0, when + dur, 0.55);
      osc.connect(g);
      g.connect(padBus);
      osc.start(when);
      osc.stop(when + dur + 4);
    });
    return when + dur + 4;
  }

  function play(ev, when) {
    if (ev.type === "box") return playBox(ev.midi, when, ev.vel);
    return playPad(ev.notes, when, ev.dur);
  }

  // ---- Real-time scheduler (look-ahead, survives background-tab throttling) ----
  let running = false;
  let timer = null;
  let loopStart = 0;
  let idx = 0;
  let lastScheduled = 0;

  function tick() {
    if (!running) return;
    const horizon = ctx.currentTime + 1.4;
    for (;;) {
      const ev = events[idx];
      const when = loopStart + ev.t;
      if (when > horizon) break;
      if (when > ctx.currentTime - 0.05) {
        play(ev, Math.max(when, ctx.currentTime + 0.01));
        lastScheduled = when;
      }
      idx++;
      if (idx >= events.length) {
        idx = 0;
        loopStart += loopLength;
      }
    }
  }

  function start() {
    if (running) return;
    running = true;
    // Back within the already-scheduled window: just carry on. Otherwise start the carol again.
    if (ctx.currentTime > lastScheduled) {
      loopStart = ctx.currentTime + 0.35;
      idx = 0;
    }
    tick();
    timer = setInterval(tick, 120);
  }

  function stop() {
    running = false;
    clearInterval(timer);
  }

  // For offline rendering / tests: schedule `loops` full loops starting at `time`
  function scheduleLoops(time, loops = 1) {
    for (let l = 0; l < loops; l++) for (const ev of events) play(ev, time + l * loopLength + ev.t);
  }

  return { start, stop, scheduleLoops, loopLength };
}
