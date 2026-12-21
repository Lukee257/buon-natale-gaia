/**
 * Hybrid Spatial Audio & Dreamy Memory Engine:
 * - Streams CONFIG.audio.src (e.g. "audio/song.mp3") if present, otherwise
 *   synthesizes an ethereal Aurora Borealis ambient soundscape in pure WebAudio.
 * - Routes 3D memory videos through a real-time WebAudio spatial memory chain:
 *     * Far away: muffled low-pass + warm stereo reverb + directional panning
 *       ("ricordi confusi da lontano")
 *     * Close up: low-pass opens smoothly, reverb pulls back, voices become clear,
 *       and background music gently ducks via real-time sidechain RMS sensing.
 *
 * Anti-click design (the "pop" fixes):
 *   - every clip has its own envelope that fades out just before a loop point or
 *     the end of the clip and fades back in after the wrap (no hard cuts);
 *   - every on/off (audio toggle, inspector open/close) is a gain ramp, and the
 *     element is paused / muted only after the ramp has finished;
 *   - a soft limiter on the master bus prevents clipping when music, voices and
 *     reverb add up;
 *   - the AudioContext uses the "playback" latency hint (bigger buffers), so a
 *     busy GPU/main thread can't cause audio underruns (crackles).
 */

function createDreamReverbImpulse(ctx, duration = 2.4, decay = 2.8) {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * duration);
  const impulse = ctx.createBuffer(2, length, rate);

  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      // Soft pre-swell (first 25ms) + smooth exponential memory tail
      const attack = Math.min(1, i / (rate * 0.025));
      const env = attack * Math.pow(1 - t, decay);
      // Warm low-passed stereo noise so reverb feels silky & nostalgic, never harsh
      const white = Math.random() * 2 - 1;
      lp = lp * 0.72 + white * 0.28;
      data[i] = lp * env * 0.85;
    }
  }
  return impulse;
}

const CLIP_FADE = 0.32; // seconds of fade before a loop point / clip end

export function createAudioEngine(mp3Url) {
  let active = false;
  let mode = "unknown"; // "mp3" | "synth"

  let ctx = null;
  let masterOut = null;       // Global on/off fade for everything
  let musicMasterGain = null; // Music level
  let musicDuckGain = null;   // Smooth sidechain ducking gain when memory audio speaks
  let mp3El = null;
  let mp3Source = null;

  let videoMasterGain = null; // Master bus for all 3D memory videos
  let videoAnalyser = null;
  let analyserBuf = null;
  let dreamReverb = null;

  let synthStarted = false;
  let smoothedRms = 0;
  let inspectorDucked = false;
  let disableTimer = null;

  // Inspector (full-screen) video: routed through WebAudio too, so it fades instead of clicking
  let inspectorEl = null;
  let inspectorChain = null;
  let inspectorTimer = null;

  // Map<HTMLVideoElement, { source, clipEnv, dryHP, dryLP, dryGain, wetFilter, wetGain, panner }>
  const videoChains = new Map();

  async function checkMp3Exists(url) {
    if (!url) return false;
    try {
      const res = await fetch(url, { method: "HEAD" });
      return res.ok;
    } catch {
      return false;
    }
  }

  function ensureContext() {
    if (ctx) return ctx;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    try {
      ctx = new AudioCtx({ latencyHint: "playback" });
    } catch {
      ctx = new AudioCtx();
    }
    const t0 = ctx.currentTime;

    // Master: global fade -> soft limiter -> speakers
    masterOut = ctx.createGain();
    masterOut.gain.setValueAtTime(0.0001, t0);
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.setValueAtTime(-9, t0);
    limiter.knee.setValueAtTime(8, t0);
    limiter.ratio.setValueAtTime(12, t0);
    limiter.attack.setValueAtTime(0.004, t0);
    limiter.release.setValueAtTime(0.25, t0);
    masterOut.connect(limiter);
    limiter.connect(ctx.destination);

    // Background music bus (Master -> Duck -> Out)
    musicMasterGain = ctx.createGain();
    musicMasterGain.gain.setValueAtTime(0.0001, t0);
    musicDuckGain = ctx.createGain();
    musicDuckGain.gain.setValueAtTime(1.0, t0);
    musicMasterGain.connect(musicDuckGain);
    musicDuckGain.connect(masterOut);

    // 3D Video Memory bus + Sidechain RMS Analyser + Shared Dream Reverb
    videoMasterGain = ctx.createGain();
    videoMasterGain.gain.setValueAtTime(0.9, t0);

    videoAnalyser = ctx.createAnalyser();
    videoAnalyser.fftSize = 256;
    analyserBuf = new Float32Array(videoAnalyser.fftSize);

    videoMasterGain.connect(videoAnalyser);
    videoAnalyser.connect(masterOut);

    dreamReverb = ctx.createConvolver();
    dreamReverb.buffer = createDreamReverbImpulse(ctx);
    const reverbReturn = ctx.createGain();
    reverbReturn.gain.value = 0.6;
    dreamReverb.connect(reverbReturn);
    reverbReturn.connect(videoMasterGain);

    return ctx;
  }

  function startSynth() {
    if (synthStarted) return;
    synthStarted = true;

    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(680, ctx.currentTime);
    filter.Q.setValueAtTime(1.2, ctx.currentTime);
    filter.connect(musicMasterGain);

    // Slow LFO gently breathing the filter like aurora waves
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.frequency.value = 0.09;
    lfoGain.gain.value = 260;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);
    lfo.start();

    // Dreamy Maj9 lush chord pad (C3, G3, B3, D4, E4)
    const freqs = [130.81, 196.0, 246.94, 293.66, 329.63];
    freqs.forEach((f, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = i % 2 === 0 ? "sine" : "triangle";
      osc.frequency.value = f;
      osc.detune.value = (i - 2) * 5.5;
      gain.gain.value = i === 0 ? 0.14 : 0.065;
      osc.connect(gain);
      gain.connect(filter);
      osc.start();
    });

    // Delicate crystalline star chimes on a pentatonic scale
    const chimeScale = [523.25, 587.33, 659.25, 783.99, 987.77, 1046.5, 1174.66];
    function playChime() {
      if (!active || !ctx) return;
      const now = ctx.currentTime + 0.02;
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = chimeScale[(Math.random() * chimeScale.length) | 0];
      env.gain.setValueAtTime(0.0001, now);
      env.gain.exponentialRampToValueAtTime(0.05, now + 0.08);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 3.4);
      osc.connect(env);
      env.connect(musicMasterGain);
      osc.start(now);
      osc.stop(now + 3.5);
    }

    setInterval(() => {
      if (Math.random() < 0.72) playChime();
    }, 1900);
    setTimeout(playChime, 400);
  }

  /**
   * Per-clip envelope: fades the clip out just before its loop point / end and back
   * in after the wrap, so a looping or ending clip never produces a click.
   */
  function updateClipEnvelope(chain, videoEl, now) {
    const dur = videoEl.duration;
    if (!Number.isFinite(dur) || dur <= CLIP_FADE * 2) return;
    const rate = Math.max(0.1, videoEl.playbackRate || 1);
    const remaining = (dur - videoEl.currentTime) / rate;

    if (remaining < CLIP_FADE) {
      if (!chain.envDown) {
        chain.envDown = true;
        chain.clipEnv.gain.cancelScheduledValues(now);
        chain.clipEnv.gain.setTargetAtTime(0.0001, now, Math.max(0.012, remaining / 6));
      }
    } else if (chain.envDown && videoEl.currentTime > 0.1) {
      // Re-open only once the restarted clip is really playing: the restart edge
      // (sound starting mid-waveform after the loop seek) stays fully muted.
      chain.envDown = false;
      chain.clipEnv.gain.cancelScheduledValues(now);
      chain.clipEnv.gain.setTargetAtTime(1.0, now, 0.06);
    }
  }

  /**
   * Connects a 3D world <video> element into the spatial dreamy-memory audio graph.
   * Called lazily once audio is unlocked by the user.
   */
  function attachVideoChain(videoEl) {
    if (!ctx || !videoEl || videoChains.has(videoEl)) return videoChains.get(videoEl);

    try {
      const t0 = ctx.currentTime;
      const source = ctx.createMediaElementSource(videoEl);

      const clipEnv = ctx.createGain();
      clipEnv.gain.setValueAtTime(1.0, t0);
      source.connect(clipEnv);

      // Dry / Clarity path: sweeps from muffled (260 Hz) -> crystal clear (18.5 kHz)
      const dryHP = ctx.createBiquadFilter();
      dryHP.type = "highpass";
      dryHP.frequency.setValueAtTime(220, t0);

      const dryLP = ctx.createBiquadFilter();
      dryLP.type = "lowpass";
      dryLP.frequency.setValueAtTime(260, t0);
      dryLP.Q.setValueAtTime(0.7, t0);

      const dryGain = ctx.createGain();
      dryGain.gain.setValueAtTime(0.0001, t0);

      const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      if (panner) panner.pan.setValueAtTime(0, t0);

      clipEnv.connect(dryHP);
      dryHP.connect(dryLP);
      dryLP.connect(dryGain);
      if (panner) {
        dryGain.connect(panner);
        panner.connect(videoMasterGain);
      } else {
        dryGain.connect(videoMasterGain);
      }

      // Wet / Distant Confused Memory Reverb path
      const wetFilter = ctx.createBiquadFilter();
      wetFilter.type = "lowpass";
      wetFilter.frequency.setValueAtTime(620, t0);
      wetFilter.Q.setValueAtTime(0.7, t0);

      const wetGain = ctx.createGain();
      wetGain.gain.setValueAtTime(0.0001, t0);

      clipEnv.connect(wetFilter);
      wetFilter.connect(wetGain);
      wetGain.connect(dreamReverb);

      const chain = { source, clipEnv, envDown: false, dryHP, dryLP, dryGain, wetFilter, wetGain, panner };
      videoChains.set(videoEl, chain);
      return chain;
    } catch {
      return null;
    }
  }

  function attachInspectorChain() {
    if (!ctx || !inspectorEl || inspectorChain) return inspectorChain;
    try {
      const t0 = ctx.currentTime;
      const source = ctx.createMediaElementSource(inspectorEl);
      const clipEnv = ctx.createGain();
      clipEnv.gain.setValueAtTime(1.0, t0);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t0);
      source.connect(clipEnv);
      clipEnv.connect(gain);
      gain.connect(masterOut);
      inspectorChain = { source, clipEnv, envDown: false, gain };
    } catch {
      inspectorChain = null;
    }
    return inspectorChain;
  }

  async function enable() {
    if (active) return true;
    active = true;
    clearTimeout(disableTimer);

    ensureContext();
    if (ctx.state === "suspended") {
      await ctx.resume().catch(() => {});
    }

    if (mode === "unknown") {
      mode = (await checkMp3Exists(mp3Url)) ? "mp3" : "synth";
    }
    if (!active) return false; // toggled off while we were checking

    const now = ctx.currentTime;

    if (mode === "mp3") {
      if (!mp3El) {
        mp3El = new Audio(mp3Url);
        mp3El.crossOrigin = "anonymous";
        mp3El.loop = true;
        mp3Source = ctx.createMediaElementSource(mp3El);
        mp3Source.connect(musicMasterGain);
      }
      await mp3El.play().catch(() => {});
      musicMasterGain.gain.cancelScheduledValues(now);
      musicMasterGain.gain.setTargetAtTime(0.62, now, 0.7);
    } else {
      startSynth();
      musicMasterGain.gain.cancelScheduledValues(now);
      musicMasterGain.gain.setTargetAtTime(0.42, now, 0.7);
    }

    masterOut.gain.cancelScheduledValues(now);
    masterOut.gain.setTargetAtTime(1.0, now, 0.3);

    if (inspectorEl && inspectorDucked) setInspectorPlaying(true);
    return true;
  }

  function disable() {
    active = false;
    if (!ctx) return;
    const now = ctx.currentTime;
    masterOut.gain.cancelScheduledValues(now);
    masterOut.gain.setTargetAtTime(0.0001, now, 0.09);

    // Pause / mute only once the fade-out is inaudible (no hard cut = no click)
    clearTimeout(disableTimer);
    disableTimer = setTimeout(() => {
      if (active) return;
      if (mp3El) mp3El.pause();
      for (const videoEl of videoChains.keys()) videoEl.muted = true;
    }, 450);
  }

  async function toggle() {
    if (active) {
      disable();
      return false;
    }
    return enable();
  }

  /**
   * Called every animation frame to sculpt each 3D memory video's acoustics
   * based on distance & direction from the camera:
   *   - Far: distant echoing low-pass memory wash
   *   - Near: clear full-range voice/ambience + automatic music ducking
   */
  function updateVideoMemories(cameraPos, videoEntries, suppressWorldVideos = false) {
    if (!ctx || !active) return;

    const now = ctx.currentTime;
    const nearDist = 11.8; // Natural camera distance when framed in front of a memory
    const farDist = 20.6;  // Opens only after playbackRate is back at 1.0x (no pitch artifacts)

    for (const entry of videoEntries) {
      if (!entry.state.isVideo || !entry.state.source || !entry.state.hasAudio) continue;
      const videoEl = entry.state.source;
      const chain = attachVideoChain(videoEl);
      if (!chain) continue;

      if (suppressWorldVideos || videoEl.paused || videoEl.ended) {
        chain.dryGain.gain.setTargetAtTime(0.0001, now, 0.08);
        chain.wetGain.gain.setTargetAtTime(0.0001, now, 0.1);
        continue;
      }

      // Element is routed through WebAudio gains: unmute it (its gains start near zero)
      if (videoEl.muted) {
        videoEl.muted = false;
        videoEl.volume = 1.0;
      }

      updateClipEnvelope(chain, videoEl, now);

      const dx = entry.x - cameraPos.x;
      const dy = entry.y - cameraPos.y;
      const dz = cameraPos.z - entry.z; // positive when camera is in front of video
      const dist3D = Math.hypot(dx, dy, dz);

      // Normalized proximity p in [0..1]
      let p = Math.max(0, Math.min(1, 1 - (dist3D - nearDist) / (farDist - nearDist)));

      // As you fly past behind a video, let it drift gracefully back into echoing distance
      if (dz < 3.8) {
        const behindFade = Math.max(0, Math.min(1, (dz + 6.0) / 9.8));
        p *= behindFade;
      }

      // Nonlinear curves for cinematic "blurry distant memory -> clear present" transition
      const presence = Math.pow(p, 0.85); // Audible early from afar
      const clarity = Math.pow(p, 2.25);  // Opens into clarity right in front

      // Dry path: muffled memory -> full crisp voice/ambience
      const lpFreq = 250 * Math.pow(74, clarity);
      const hpFreq = 240 - 200 * clarity;
      const dryLevel = p < 0.01 ? 0.0001 : 0.04 * presence + 0.96 * clarity;

      // Wet reverb path: peaks in the dreamy approach zone, recedes right up close
      const wetLevel = p < 0.01 ? 0.0001 : presence * (0.8 - 0.66 * clarity);
      const wetCutoff = 520 + clarity * 1400;

      // Subtle stereo direction: from left/right afar, centered up close
      const pan = Math.max(-0.7, Math.min(0.7, (dx / 8.5) * (1.0 - clarity * 0.55)));

      chain.dryLP.frequency.setTargetAtTime(lpFreq, now, 0.08);
      chain.dryHP.frequency.setTargetAtTime(hpFreq, now, 0.08);
      chain.dryGain.gain.setTargetAtTime(dryLevel, now, 0.08);
      chain.wetFilter.frequency.setTargetAtTime(wetCutoff, now, 0.1);
      chain.wetGain.gain.setTargetAtTime(wetLevel, now, 0.09);
      if (chain.panner) {
        chain.panner.pan.setTargetAtTime(pan, now, 0.08);
      }
    }

    // Inspector video: same anti-click envelope on its loop point
    if (inspectorChain && inspectorEl && !inspectorEl.paused) {
      updateClipEnvelope(inspectorChain, inspectorEl, now);
    }

    // Real-time sidechain RMS sensing: gently duck background music ONLY when
    // an audible memory video (or the Inspector video) actually has sound
    let targetDuck = 1.0;
    if (inspectorDucked) {
      targetDuck = 0.24;
    } else if (videoAnalyser && analyserBuf) {
      videoAnalyser.getFloatTimeDomainData(analyserBuf);
      let sum = 0;
      for (let i = 0; i < analyserBuf.length; i++) sum += analyserBuf[i] * analyserBuf[i];
      const rms = Math.sqrt(sum / analyserBuf.length);
      smoothedRms += (rms - smoothedRms) * 0.12;
      const duckAmt = Math.max(0, Math.min(1, (smoothedRms - 0.005) / 0.065));
      targetDuck = 1.0 - duckAmt * 0.66;
    }

    musicDuckGain.gain.setTargetAtTime(targetDuck, now, 0.25);
  }

  /** Registers the Inspector's <video> element (once). */
  function registerInspectorVideo(videoEl) {
    inspectorEl = videoEl;
  }

  /**
   * Fades the Inspector video's sound in/out (and ducks the music).
   * Returns true if the video should be audible.
   */
  function setInspectorPlaying(isOn) {
    inspectorDucked = Boolean(isOn);
    clearTimeout(inspectorTimer);
    if (!inspectorEl) return false;

    if (!ctx || !active) {
      // Audio is off: keep the element silent
      inspectorEl.muted = true;
      return false;
    }

    const chain = attachInspectorChain();
    const now = ctx.currentTime;
    if (musicDuckGain) {
      musicDuckGain.gain.setTargetAtTime(inspectorDucked ? 0.24 : 1.0, now, 0.25);
    }
    if (!chain) {
      inspectorEl.muted = !isOn;
      return isOn;
    }

    chain.gain.gain.cancelScheduledValues(now);
    if (isOn) {
      inspectorEl.muted = false;
      inspectorEl.volume = 1.0;
      chain.envDown = false;
      chain.clipEnv.gain.cancelScheduledValues(now);
      chain.clipEnv.gain.setTargetAtTime(1.0, now, 0.03);
      chain.gain.gain.setTargetAtTime(1.0, now, 0.12);
    } else {
      chain.gain.gain.setTargetAtTime(0.0001, now, 0.06);
    }
    return isOn;
  }

  /** Fades the Inspector video out, then pauses it (no click on close). */
  function stopInspectorVideo() {
    const el = inspectorEl;
    setInspectorPlaying(false);
    if (!el) return;
    clearTimeout(inspectorTimer);
    if (!ctx || !inspectorChain) {
      el.pause();
      return;
    }
    inspectorTimer = setTimeout(() => {
      el.pause();
      el.muted = true;
    }, 320);
  }

  return {
    enable,
    disable,
    toggle,
    isActive: () => active,
    updateVideoMemories,
    registerInspectorVideo,
    setInspectorPlaying,
    stopInspectorVideo,
  };
}
