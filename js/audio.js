/**
 * Hybrid Spatial Audio & Dreamy Memory Engine:
 * - Streams CONFIG.audio.src (e.g. "audio/song.mp3") if present, otherwise
 *   synthesizes an ethereal Aurora Borealis ambient soundscape in pure WebAudio.
 * - Routes 3D memory videos through a real-time WebAudio spatial memory chain:
 *     * Far away: muffled low-pass + warm lush stereo reverb + directional panning
 *       ("ricordi confusi da lontano")
 *     * Close up: low-pass opens smoothly to 18.5 kHz, reverb pulls back, dry
 *       voices/ambience become crystal clear, and background music gently ducks
 *       via real-time sidechain RMS sensing (so silent drone clips never duck music!).
 */

function createDreamReverbImpulse(ctx, duration = 2.9, decay = 2.6) {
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

export function createAudioEngine(mp3Url) {
  let active = false;
  let mode = "unknown"; // "mp3" | "synth"

  let ctx = null;
  let musicMasterGain = null; // User-toggle on/off gain
  let musicDuckGain = null;   // Smooth sidechain ducking gain when memory audio speaks
  let mp3El = null;
  let mp3Source = null;

  let videoMasterGain = null; // Master bus for all 3D memory videos
  let videoAnalyser = null;
  let analyserBuf = null;
  let dreamReverb = null;

  let synthStarted = false;
  let chimeTimer = null;
  let smoothedRms = 0;
  let inspectorDucked = false;

  // Map<HTMLVideoElement, { source, dryLP, dryHP, dryGain, wetBP, wetGain, panner, connected }>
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
    ctx = new AudioCtx();

    // Background music bus (Master -> Duck -> Destination)
    musicMasterGain = ctx.createGain();
    musicMasterGain.gain.setValueAtTime(0.0001, ctx.currentTime);

    musicDuckGain = ctx.createGain();
    musicDuckGain.gain.setValueAtTime(1.0, ctx.currentTime);

    musicMasterGain.connect(musicDuckGain);
    musicDuckGain.connect(ctx.destination);

    // 3D Video Memory bus + Sidechain RMS Analyser + Shared Dream Reverb
    videoMasterGain = ctx.createGain();
    videoMasterGain.gain.setValueAtTime(0.0001, ctx.currentTime);

    videoAnalyser = ctx.createAnalyser();
    videoAnalyser.fftSize = 256;
    analyserBuf = new Float32Array(videoAnalyser.fftSize);

    videoMasterGain.connect(videoAnalyser);
    videoAnalyser.connect(ctx.destination);

    dreamReverb = ctx.createConvolver();
    dreamReverb.buffer = createDreamReverbImpulse(ctx, 2.9, 2.5);
    const reverbReturn = ctx.createGain();
    reverbReturn.gain.value = 0.85;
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
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = chimeScale[(Math.random() * chimeScale.length) | 0];
      env.gain.setValueAtTime(0.0001, now);
      env.gain.exponentialRampToValueAtTime(0.055, now + 0.06);
      env.gain.exponentialRampToValueAtTime(0.0001, now + 3.4);
      osc.connect(env);
      env.connect(musicMasterGain);
      osc.start(now);
      osc.stop(now + 3.5);
    }

    chimeTimer = setInterval(() => {
      if (Math.random() < 0.72) playChime();
    }, 1900);
    setTimeout(playChime, 400);
  }

  /**
   * Connects a 3D world <video> element into the spatial dreamy-memory audio graph.
   * Called lazily once audio is unlocked by the user.
   */
  function attachVideoChain(videoEl) {
    if (!ctx || !videoEl || videoChains.has(videoEl)) return videoChains.get(videoEl);

    try {
      const source = ctx.createMediaElementSource(videoEl);

      // Dry / Clarity path: sweeps from muffled (260 Hz) -> crystal clear (18.5 kHz)
      const dryHP = ctx.createBiquadFilter();
      dryHP.type = "highpass";
      dryHP.frequency.setValueAtTime(220, ctx.currentTime);

      const dryLP = ctx.createBiquadFilter();
      dryLP.type = "lowpass";
      dryLP.frequency.setValueAtTime(260, ctx.currentTime);
      dryLP.Q.setValueAtTime(0.9, ctx.currentTime);

      const dryGain = ctx.createGain();
      dryGain.gain.setValueAtTime(0.0001, ctx.currentTime);

      const panner = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      if (panner) panner.pan.setValueAtTime(0, ctx.currentTime);

      source.connect(dryHP);
      dryHP.connect(dryLP);
      dryLP.connect(dryGain);
      if (panner) {
        dryGain.connect(panner);
        panner.connect(videoMasterGain);
      } else {
        dryGain.connect(videoMasterGain);
      }

      // Wet / Distant Confused Memory Reverb path:
      // Warm muffled echo that blooms from afar and pulls back when up close!
      const wetFilter = ctx.createBiquadFilter();
      wetFilter.type = "lowpass";
      wetFilter.frequency.setValueAtTime(620, ctx.currentTime);
      wetFilter.Q.setValueAtTime(0.7, ctx.currentTime);

      const wetGain = ctx.createGain();
      wetGain.gain.setValueAtTime(0.0001, ctx.currentTime);

      source.connect(wetFilter);
      wetFilter.connect(wetGain);
      wetGain.connect(dreamReverb);

      const chain = { source, dryHP, dryLP, dryGain, wetFilter, wetGain, panner };
      videoChains.set(videoEl, chain);
      return chain;
    } catch {
      return null;
    }
  }

  async function enable() {
    if (active) return true;
    active = true;

    ensureContext();
    if (ctx.state === "suspended") {
      await ctx.resume().catch(() => {});
    }

    if (mode === "unknown") {
      mode = (await checkMp3Exists(mp3Url)) ? "mp3" : "synth";
    }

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

    // Smoothly unmute 3D video memory master bus
    videoMasterGain.gain.cancelScheduledValues(now);
    videoMasterGain.gain.setTargetAtTime(1.0, now, 0.35);

    return true;
  }

  function disable() {
    active = false;
    if (mp3El) mp3El.pause();
    if (ctx) {
      const now = ctx.currentTime;
      musicMasterGain.gain.cancelScheduledValues(now);
      musicMasterGain.gain.setTargetAtTime(0.0001, now, 0.25);
      videoMasterGain.gain.cancelScheduledValues(now);
      videoMasterGain.gain.setTargetAtTime(0.0001, now, 0.2);
    }
    // Re-mute attached video elements cleanly
    for (const videoEl of videoChains.keys()) {
      videoEl.muted = true;
    }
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
   *   - Near: crystal clear full-range voice/ambience + automatic music ducking
   */
  function updateVideoMemories(cameraPos, videoEntries, suppressWorldVideos = false) {
    if (!ctx || !active) return;

    const now = ctx.currentTime;
    const nearDist = 11.8; // Natural camera distance when framed in front of a memory
    const farDist = 20.6;  // Opens ONLY after playbackRate locks at 1.0x (dz <= 20.5) -> zero pitch artifact!

    for (const entry of videoEntries) {
      if (!entry.state.isVideo || !entry.state.source || !entry.state.hasAudio) continue;
      const videoEl = entry.state.source;
      const chain = attachVideoChain(videoEl);
      if (!chain) continue;

      if (suppressWorldVideos || videoEl.paused || videoEl.ended) {
        chain.dryGain.gain.setTargetAtTime(0.0001, now, 0.10);
        chain.wetGain.gain.setTargetAtTime(0.0001, now, 0.14);
        continue;
      }

      // Make sure element itself is unmuted once routed through WebAudio gains
      if (videoEl.muted) {
        videoEl.muted = false;
        videoEl.volume = 1.0;
      }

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

      // Soft clip-edge envelope: prevents any abrupt audio start pop or hard cutoff at clip end
      const fadeIn = Math.max(0, Math.min(1, videoEl.currentTime / 0.35));
      let fadeOut = 1.0;
      if (!videoEl.loop && Number.isFinite(videoEl.duration) && videoEl.duration > 1.0) {
        fadeOut = Math.max(0, Math.min(1, (videoEl.duration - videoEl.currentTime) / 0.45));
      }
      const env = fadeIn * fadeOut;

      // Nonlinear curves for cinematic "blurry distant memory -> clear present" transition
      const presence = Math.pow(p, 0.85) * env;  // Audible early from afar
      const clarity = Math.pow(p, 2.25) * env;   // Snaps into crystal clarity right in front

      // Dry path: 250 Hz muffled memory -> 18.5 kHz full crisp voice/ambience
      const lpFreq = 250 * Math.pow(74, clarity);
      const hpFreq = 240 - 200 * clarity;
      const dryLevel = p < 0.01 || env < 0.01 ? 0.0001 : (0.04 * presence + 0.96 * clarity);

      // Wet reverb path: peaks in the dreamy approach zone, recedes right up close
      const wetLevel = p < 0.01 || env < 0.01 ? 0.0001 : presence * (0.88 - 0.72 * clarity);
      const wetCutoff = 520 + clarity * 1400;

      // Subtle stereo direction: whispers from left/right afar, centers warmly up close
      const pan = Math.max(-0.78, Math.min(0.78, (dx / 8.5) * (1.0 - clarity * 0.55)));

      chain.dryLP.frequency.setTargetAtTime(lpFreq, now, 0.08);
      chain.dryHP.frequency.setTargetAtTime(hpFreq, now, 0.08);
      chain.dryGain.gain.setTargetAtTime(dryLevel, now, 0.08);
      chain.wetFilter.frequency.setTargetAtTime(wetCutoff, now, 0.1);
      chain.wetGain.gain.setTargetAtTime(wetLevel, now, 0.09);
      if (chain.panner) {
        chain.panner.pan.setTargetAtTime(pan, now, 0.08);
      }
    }

    // Real-time sidechain RMS sensing: gently duck background music ONLY when
    // an audible memory video (or Inspector video) actually has sound!
    let targetDuck = 1.0;
    if (inspectorDucked) {
      targetDuck = 0.24;
    } else if (videoAnalyser && analyserBuf) {
      videoAnalyser.getFloatTimeDomainData(analyserBuf);
      let sum = 0;
      for (let i = 0; i < analyserBuf.length; i++) sum += analyserBuf[i] * analyserBuf[i];
      const rms = Math.sqrt(sum / analyserBuf.length);
      smoothedRms += (rms - smoothedRms) * 0.12;
      // Map audible video energy (0.006 .. 0.09) -> gentle 1.0 -> 0.34 music duck
      const duckAmt = Math.max(0, Math.min(1, (smoothedRms - 0.005) / 0.065));
      targetDuck = 1.0 - duckAmt * 0.66;
    }

    musicDuckGain.gain.setTargetAtTime(targetDuck, now, 0.25);
  }

  function setInspectorDuck(isDucked) {
    inspectorDucked = Boolean(isDucked);
    if (ctx && active && musicDuckGain) {
      musicDuckGain.gain.setTargetAtTime(inspectorDucked ? 0.24 : 1.0, ctx.currentTime, 0.25);
    }
  }

  return {
    enable,
    disable,
    toggle,
    isActive: () => active,
    updateVideoMemories,
    setInspectorDuck,
  };
}
