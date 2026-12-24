import * as THREE from "../vendor/three.module.min.js";
import { createAsciiPostPass } from "./asciiShader.js";
import { createWorld } from "./world.js";
import { createSnow } from "./snow.js";
import { createAudioEngine } from "./audio.js";

const CONFIG = window.CONFIG;
const $ = (sel) => document.querySelector(sel);

const DETAIL_MODES = [
  { id: "ultra", label: "ULTRA", cellH: 7.0 },
  { id: "fine", label: "FINE", cellH: 9.8 },
  { id: "bold", label: "BOLD", cellH: 13.8 },
];

const PALETTE_MODES = [
  { id: "color", label: "COLOR", uniform: 0 },
  { id: "aurora", label: "AURORA", uniform: 1 },
  { id: "warm", label: "WARM", uniform: 2 },
  { id: "ivory", label: "IVORY", uniform: 3 },
];

function computeDaysTogether(isoDate) {
  const parts = String(isoDate || "").split("-").map(Number);
  if (parts.length !== 3 || parts.some(Number.isNaN)) return null;
  const [y, m, d] = parts;
  const now = new Date();
  const startUtc = Date.UTC(y, m - 1, d);
  const todayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.max(0, Math.round((todayUtc - startUtc) / 86400000));
}

/* ------------------------------------------------------------------ */
/*  Photo & Video Inspector (Interactive Real <-> ASCII Split)        */
/* ------------------------------------------------------------------ */

function createInspector(audio) {
  const modal = $("#inspector");
  const imgEl = $("#inspector-img");
  const vidEl = $("#inspector-video");
  const asciiCanvas = $("#inspector-ascii");
  const divider = $("#inspector-divider");
  const slider = $("#inspector-slider");
  const dateEl = $("#inspector-date");
  const titleEl = $("#inspector-title");
  const textEl = $("#inspector-text");

  const RAMP = " .':-~=+!*vxH#%@";
  let videoRaf = null;
  const sample = document.createElement("canvas");
  const sctx = sample.getContext("2d", { willReadFrequently: true });

  // The inspector video is routed through WebAudio (fades instead of clicks)
  vidEl.crossOrigin = "anonymous";
  if (audio) audio.registerInspectorVideo(vidEl);

  function drawAsciiFrame(source) {
    const sw = source.videoWidth || source.naturalWidth || source.width || 768;
    const sh = source.videoHeight || source.naturalHeight || source.height || 960;
    const w = 960;
    const h = Math.round((w * sh) / sw);

    if (asciiCanvas.width !== w || asciiCanvas.height !== h) {
      asciiCanvas.width = w;
      asciiCanvas.height = h;
    }
    const ctx = asciiCanvas.getContext("2d");

    const cols = 136;
    const rows = Math.max(20, Math.round(cols * (sh / sw) * 0.56));
    if (sample.width !== cols || sample.height !== rows) {
      sample.width = cols;
      sample.height = rows;
    }
    sctx.drawImage(source, 0, 0, cols, rows);

    let data;
    try {
      data = sctx.getImageData(0, 0, cols, rows).data;
    } catch {
      ctx.fillStyle = "#000000";
      ctx.fillRect(0, 0, w, h);
      return;
    }

    // Precompute luminance grid for Sobel edge-directional glyphs
    const lumGrid = new Float32Array(cols * rows);
    for (let i = 0; i < cols * rows; i++) {
      const p = i * 4;
      lumGrid[i] = (0.299 * data[p] + 0.587 * data[p + 1] + 0.114 * data[p + 2]) / 255;
    }

    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, w, h);

    const cellW = w / cols;
    const cellH = h / rows;
    ctx.font = `600 ${Math.ceil(cellH * 1.02)}px "JetBrains Mono", Menlo, monospace`;
    ctx.textBaseline = "top";

    for (let y = 0; y < rows; y++) {
      const ym = Math.max(0, y - 1);
      const yp = Math.min(rows - 1, y + 1);
      for (let x = 0; x < cols; x++) {
        const xm = Math.max(0, x - 1);
        const xp = Math.min(cols - 1, x + 1);
        const i = y * cols + x;
        const luma = lumGrid[i];

        // 3x3 Sobel gradient
        const gx =
          (lumGrid[ym * cols + xp] + 2 * lumGrid[y * cols + xp] + lumGrid[yp * cols + xp]) -
          (lumGrid[ym * cols + xm] + 2 * lumGrid[y * cols + xm] + lumGrid[yp * cols + xm]);
        const gy =
          (lumGrid[yp * cols + xm] + 2 * lumGrid[yp * cols + x] + lumGrid[yp * cols + xp]) -
          (lumGrid[ym * cols + xm] + 2 * lumGrid[ym * cols + x] + lumGrid[ym * cols + xp]);
        const mag = Math.hypot(gx, gy);

        let ch = " ";
        if (mag > 0.34 && luma > 0.06) {
          const absA = Math.abs(Math.atan2(gy, gx));
          if (absA < Math.PI * 0.16 || absA > Math.PI * 0.84) ch = "|";
          else if (absA > Math.PI * 0.34 && absA < Math.PI * 0.66) ch = "-";
          else if (gx * gy > 0) ch = "/";
          else ch = "\\";
        } else if (luma >= 0.045) {
          const shaped = Math.pow(Math.min(1, luma * 1.08), 0.86);
          ch = RAMP[Math.min(RAMP.length - 1, Math.max(1, Math.floor(shaped * RAMP.length)))];
        }
        if (ch === " ") continue;

        const p = i * 4;
        const boost = mag > 0.34 ? 1.32 : 1.18;
        const r = Math.min(255, data[p] * boost) | 0;
        const g = Math.min(255, data[p + 1] * boost) | 0;
        const b = Math.min(255, data[p + 2] * boost) | 0;
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillText(ch, x * cellW, y * cellH);
      }
    }
  }

  function applySplit(pct) {
    asciiCanvas.style.clipPath = `inset(0 ${100 - pct}% 0 0)`;
    divider.style.left = `${pct}%`;
    divider.style.opacity = pct <= 1 || pct >= 99 ? "0" : "1";
  }

  slider.addEventListener("input", () => applySplit(Number(slider.value)));

  function close() {
    if (videoRaf) cancelAnimationFrame(videoRaf);
    videoRaf = null;
    // Fade the sound out, then pause (an instant pause/mute is what made the "pop")
    if (audio) audio.stopInspectorVideo();
    else vidEl.pause();
    modal.hidden = true;
  }

  $("#inspector-close").addEventListener("click", close);
  modal.querySelector(".inspector-backdrop").addEventListener("click", close);
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !modal.hidden) close();
  });

  function open(photoCard) {
    if (videoRaf) cancelAnimationFrame(videoRaf);
    dateEl.textContent = photoCard.date || "";
    titleEl.textContent = photoCard.title || "";
    textEl.textContent = photoCard.text || "";

    if (photoCard.photoState.isVideo) {
      imgEl.hidden = true;
      vidEl.hidden = false;
      if (!vidEl.src.endsWith(photoCard.photoState.src)) vidEl.src = photoCard.photoState.src;
      try {
        vidEl.currentTime = 0;
      } catch {
        // ignore seek errors before metadata
      }
      // Sound fades in through WebAudio (only if audio is on)
      if (audio) audio.setInspectorPlaying(photoCard.photoState.hasAudio !== false);
      else vidEl.muted = true;
      vidEl.play().catch(() => {});
      const tickVideo = () => {
        if (modal.hidden) return;
        if (vidEl.readyState >= 2 && Number(slider.value) > 0) {
          drawAsciiFrame(vidEl);
        }
        videoRaf = requestAnimationFrame(tickVideo);
      };
      drawAsciiFrame(photoCard.photoState.source);
      videoRaf = requestAnimationFrame(tickVideo);
    } else {
      vidEl.hidden = true;
      if (audio) audio.stopInspectorVideo();
      else vidEl.pause();
      imgEl.hidden = false;
      imgEl.src = photoCard.photoState.isReal
        ? photoCard.photoState.src
        : photoCard.photoState.source.toDataURL("image/jpeg", 0.92);
      imgEl.alt = photoCard.title || "";
      drawAsciiFrame(photoCard.photoState.source);
    }

    slider.value = "0";
    applySplit(0);
    modal.hidden = false;
  }

  function syncAudio(isOn) {
    if (!modal.hidden && !vidEl.hidden && audio) {
      audio.setInspectorPlaying(Boolean(isOn));
    }
  }

  return { open, close, syncAudio, isOpen: () => !modal.hidden };
}

/* ------------------------------------------------------------------ */
/*  Main App                                                          */
/* ------------------------------------------------------------------ */

async function init() {
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }

  const days = computeDaysTogether(CONFIG.startDate);
  document.title = `${CONFIG.name.toUpperCase()} // Natale ${CONFIG.year}`;
  $("#hud-name").textContent = CONFIG.name.toUpperCase();
  $("#hud-days").textContent = days ? `${days} GIORNI INSIEME` : `NATALE ${CONFIG.year}`;

  $("#hero-eyebrow").textContent = CONFIG.hero.eyebrow;
  $("#hero-title").textContent = CONFIG.hero.title;
  $("#hero-sub").textContent = CONFIG.hero.subtitle;

  $("#letter-heading").textContent = CONFIG.letter.heading;
  // Letter: one <p> per paragraph (blank line = new paragraph, single newlines kept)
  const letterBody = $("#letter-body");
  String(CONFIG.letter.body || "")
    .split(/\n\s*\n/)
    .forEach((para) => {
      const p = document.createElement("p");
      p.textContent = para.trim();
      letterBody.append(p);
    });
  const letterGlass = document.querySelector(".letter-glass");
  const syncLetterFade = () => {
    const more = letterGlass.scrollHeight - letterGlass.clientHeight - letterGlass.scrollTop > 8;
    letterGlass.classList.toggle("has-more", more);
  };
  letterGlass.addEventListener("scroll", syncLetterFade, { passive: true });
  window.addEventListener("resize", syncLetterFade);
  requestAnimationFrame(syncLetterFade);

  // Populate Finale Gift overlay (starts wrapped!)
  $("#gift-eyebrow").textContent = CONFIG.gift.eyebrow;
  $("#finale-title").textContent = CONFIG.gift.lockedTitle;
  $("#finale-sub").textContent = CONFIG.gift.lockedSubtitle;
  $("#finale-meta").textContent =
    (days ? `INSIEME DA ${days} GIORNI · ` : "") +
    `FATTO CON AMORE DA ${CONFIG.from.toUpperCase()} · ${CONFIG.year}`;

  const giftCardsEl = $("#gift-cards");
  (CONFIG.gift.items || []).forEach((item, idx) => {
    const card = document.createElement("div");
    card.className = "gift-card";
    card.style.animationDelay = `${idx * 0.16}s`;
    const detailsHtml =
      Array.isArray(item.details) && item.details.length > 0
        ? `<ul class="gift-list">${item.details.map((d) => `<li>${d}</li>`).join("")}</ul>`
        : "";
    card.innerHTML = `
      <span class="gift-tag">${item.tag}</span>
      <h3 class="gift-name">${item.name}</h3>
      <p class="gift-note">${item.note}</p>
      ${detailsHtml}
    `;
    giftCardsEl.append(card);
  });

  // Setup Three.js Renderer + GPU ASCII Shader + World + Audio
  const canvas = $("#world");
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: false,
    powerPreference: "high-performance",
  });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  const post = createAsciiPostPass(renderer);
  const world = createWorld(CONFIG);
  const snow = createSnow($("#snow"));
  const audio = createAudioEngine(CONFIG.audio?.src);
  const inspector = createInspector(audio);
  let userMutedAudio = false;

  async function ensureAudioOnInteraction() {
    if (userMutedAudio || audio.isActive()) return;
    const on = await audio.enable();
    $("#btn-audio").classList.toggle("on", on);
    inspector.syncAudio(on);
  }

  // State
  let detailIdx = Math.max(0, DETAIL_MODES.findIndex((m) => m.id === (CONFIG.visuals?.detail || "ultra")));
  let paletteIdx = Math.max(0, PALETTE_MODES.findIndex((m) => m.id === (CONFIG.visuals?.palette || "color")));
  let realityMode = false;
  let asciiMixCurrent = 1.0;
  let autopilot = false;

  // Smooth continuous Autopilot state (slows down smoothly on memories, faster on silent clips, never hard-stops!)
  let autoSpeed = 0.0125;

  function stopAutopilot() {
    autopilot = false;
    $("#btn-autopilot").classList.remove("on");
  }

  function computeAutopilotSpeed(t) {
    const CRUISE = 0.0125;
    let desired = CRUISE;

    for (const s of world.stations) {
      const d = Math.abs(t - s.t);
      const ps = s.photoCard && s.photoCard.photoState;
      // Reading time of the story card (~200 words/minute + a breath)
      if (s.readSeconds === undefined) {
        const words = String(s.text || "").trim().split(/\s+/).filter(Boolean).length;
        s.readSeconds = 2.5 + words * 0.3;
      }
      // Text chapters (bus, McDonald's, Sagrada): linger as long as the text needs
      let plateau = 0.0065;
      let radius = 0.02;
      let minSpeed = Math.max(0.0009, Math.min(0.0046, (2 * plateau) / (s.readSeconds * 0.5)));
      let power = 0.85;

      if (ps && ps.isVideo) {
        if (ps.hasAudio) {
          // Video with audio: drifts in dreamy slow-mo afar, accelerates to 1.0x at dz=21,
          // and paces the autopilot glide to its remaining passDuration so it stays alive
          // right until exiting frame without ever freezing or jumping back to 00:00!
          const fullDur =
            (ps.source && Number.isFinite(ps.source.duration) && ps.source.duration > 0
              ? ps.source.duration
              : ps.duration) || 8;
          const effDur = ps.passDuration > 0 ? ps.passDuration : fullDur;
          const clampedDur = Math.max(2.5, Math.min(22, effDur));
          const targetFrontSec = Math.max(2.6, Math.min(14.2, -1.0 + clampedDur * 0.80));
          minSpeed = Math.max(0.00048, Math.min(0.0034, 0.0072 / targetFrontSec));
          plateau = 0.0023;
          radius = 0.0106;
          power = 0.82;
        } else {
          // Silent video (drone shots): linger a bit longer than a photo (~5.5 s on the card)
          minSpeed = 0.0024;
          radius = 0.0125;
          plateau = 0.003;
          power = 1.0;
        }
      } else if (ps) {
        // Static photo: a little time to watch it "develop" and read the caption
        minSpeed = Math.max(0.0034, Math.min(0.0056, (0.0056 * 3.6) / s.readSeconds));
        radius = 0.0125;
        plateau = 0.0015;
        power = 1.0;
      }

      if (d < radius) {
        let w;
        if (plateau > 0 && d <= plateau) {
          w = 1.0;
        } else {
          const u = (d - plateau) / Math.max(0.0001, radius - plateau);
          w = Math.pow(0.5 + 0.5 * Math.cos(Math.PI * u), power);
        }
        const localSpeed = CRUISE - (CRUISE - minSpeed) * w;
        if (localSpeed < desired) desired = localSpeed;
      }
    }

    // Calm slow-glide through the Letter Sanctuary
    const dLetter = Math.abs(t - letterChapterT);
    if (dLetter < 0.022) {
      const w = Math.pow(0.5 + 0.5 * Math.cos((Math.PI * dLetter) / 0.022), 0.8);
      const letterSpeed = CRUISE - (CRUISE - 0.0024) * w;
      if (letterSpeed < desired) desired = letterSpeed;
    }

    return desired;
  }

  let targetProgress = 0;
  let smoothProgress = 0;
  let velocity = 0;

  const pointerTarget = { x: 0, y: 0 };
  const pointerSmooth = { x: 0, y: 0 };
  const ndcMouse = new THREE.Vector2(-10, -10);

  let currentStation = null;
  let hoveredMesh = null;

  // Build chapter rail
  const railList = $("#rail-list");
  const railButtons = world.chapters.map((ch) => {
    const li = document.createElement("li");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "rail-btn";
    btn.textContent = ch.short;
    btn.addEventListener("click", () => scrollToProgress(ch.t));
    li.append(btn);
    railList.append(li);
    return btn;
  });

  function scrollToProgress(t) {
    ensureAudioOnInteraction();
    stopAutopilot();
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    window.scrollTo({ top: t * maxScroll, behavior: "smooth" });
  }

  function unwrapGift() {
    if (world.isGiftUnwrapped()) return;
    world.triggerGiftUnwrap();
    $("#finale-title").textContent = CONFIG.gift.revealTitle;
    $("#finale-sub").textContent = CONFIG.gift.revealSubtitle;
    $("#gift-cards").hidden = !(CONFIG.gift.items || []).length;
    $("#btn-unwrap").hidden = true;
    $("#btn-replay").hidden = false;
  }

  function onResize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    world.camera.aspect = w / h;
    world.camera.updateProjectionMatrix();
    post.resize(w, h, dpr);

    const mobileScale = w < 640 ? 0.88 : 1.0;
    post.uniforms.uCellHeight.value = DETAIL_MODES[detailIdx].cellH * dpr * mobileScale;
  }

  function syncControlLabels() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const mobileScale = window.innerWidth < 640 ? 0.88 : 1.0;
    const detail = DETAIL_MODES[detailIdx];
    const pal = PALETTE_MODES[paletteIdx];

    if ($("#btn-detail")) $("#btn-detail").textContent = detail.label;
    post.uniforms.uCellHeight.value = detail.cellH * dpr * mobileScale;

    if ($("#btn-palette")) $("#btn-palette").textContent = pal.label;
    post.uniforms.uPalette.value = pal.uniform;

    const realBtn = $("#btn-reality");
    realBtn.textContent = realityMode ? "REALE" : "ASCII";
    realBtn.classList.toggle("real", realityMode);
  }

  // Controls
  $("#btn-audio").addEventListener("click", async () => {
    const on = await audio.toggle();
    userMutedAudio = !on;
    $("#btn-audio").classList.toggle("on", on);
    inspector.syncAudio(on);
  });

  $("#btn-detail")?.addEventListener("click", () => {
    detailIdx = (detailIdx + 1) % DETAIL_MODES.length;
    syncControlLabels();
  });

  $("#btn-palette")?.addEventListener("click", () => {
    paletteIdx = (paletteIdx + 1) % PALETTE_MODES.length;
    syncControlLabels();
  });

  $("#btn-reality").addEventListener("click", () => {
    realityMode = !realityMode;
    syncControlLabels();
  });

  $("#btn-autopilot").addEventListener("click", () => {
    if (autopilot) {
      stopAutopilot();
    } else {
      ensureAudioOnInteraction();
      // Reset paused videos further ahead to 00:00 so they start cleanly as we approach
      for (const s of world.stations) {
        const ps = s.photoCard && s.photoCard.photoState;
        if (ps && ps.isVideo && ps.source && s.t > targetProgress + 0.05 && ps.source.paused) {
          try {
            ps.source.currentTime = 0;
          } catch {
            // ignore seek errors before metadata
          }
        }
      }
      autoSpeed = computeAutopilotSpeed(targetProgress);
      autopilot = true;
      $("#btn-autopilot").classList.add("on");
    }
  });

  $("#btn-start").addEventListener("click", async () => {
    userMutedAudio = false;
    await ensureAudioOnInteraction();
    scrollToProgress(world.chapters[1].t);
  });

  $("#btn-unwrap").addEventListener("click", unwrapGift);
  $("#btn-replay").addEventListener("click", () => scrollToProgress(0));

  $("#card-inspect").addEventListener("click", async () => {
    await ensureAudioOnInteraction();
    if (currentStation && currentStation.photoCard) {
      inspector.open(currentStation.photoCard);
    }
  });

  // Unlock spatial audio gracefully on first pointer/key gesture (unless user muted)
  const unlockOnce = (e) => {
    if (e.target && e.target.closest && e.target.closest("#btn-audio")) return;
    ensureAudioOnInteraction();
  };
  window.addEventListener("pointerdown", unlockOnce, { passive: true });
  window.addEventListener("keydown", unlockOnce, { passive: true });

  // iOS counts only a completed tap (not pointerdown, not a scroll) as permission for media
  let mediaUnlocked = false;
  window.addEventListener("click", () => {
    audio.resumeFromGesture();
    if (mediaUnlocked || !window.matchMedia("(pointer: coarse)").matches) return;
    mediaUnlocked = true;
    world.unlockVideos();
  }, { capture: true, passive: true });

  // Scroll tracking (ignore programmatic scrollTo pixel-rounding while autopilot drives float progress)
  function readScroll() {
    if (autopilot) return;
    const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    targetProgress = Math.max(0, Math.min(1, window.scrollY / maxScroll));
  }

  window.addEventListener("scroll", readScroll, { passive: true });
  window.addEventListener(
    "wheel",
    () => {
      if (autopilot) stopAutopilot();
    },
    { passive: true }
  );
  window.addEventListener(
    "touchstart",
    () => {
      if (autopilot) stopAutopilot();
    },
    { passive: true }
  );

  // Mouse parallax + raycasting (photos + 3D gift box)
  window.addEventListener("pointermove", (e) => {
    const nx = e.clientX / window.innerWidth;
    const ny = e.clientY / window.innerHeight;
    pointerTarget.x = (nx - 0.5) * 2;
    pointerTarget.y = -(ny - 0.5) * 2;
    ndcMouse.set(nx * 2 - 1, -(ny * 2 - 1));
    post.uniforms.uMouse.value.set(nx, 1.0 - ny);
  });

  const raycaster = new THREE.Raycaster();
  const clickableObjects = [...world.interactiveMeshes, ...world.giftTriggers];

  canvas.addEventListener("click", () => {
    if (inspector.isOpen()) return;
    raycaster.setFromCamera(ndcMouse, world.camera);
    const hits = raycaster.intersectObjects(clickableObjects, false);
    if (hits.length === 0 || hits[0].distance > 36) return;

    const hit = hits[0].object;
    if (hit.userData.isGiftTrigger) {
      unwrapGift();
    } else if (hit.userData.photoCard) {
      inspector.open(hit.userData.photoCard);
    }
  });

  window.addEventListener("resize", onResize);
  onResize();
  syncControlLabels();
  readScroll();

  // HUD DOM refs
  const overlayHero = $("#overlay-hero");
  const overlayLetter = $("#overlay-letter");
  const overlayFinale = $("#overlay-finale");
  const storyCard = $("#story-card");
  const cardIndex = $("#card-index");
  const cardDate = $("#card-date");
  const cardTitle = $("#card-title");
  const cardText = $("#card-text");
  const cardInspect = $("#card-inspect");
  const railFill = $("#rail-fill");
  const hudChapter = $("#hud-chapter");

  const letterChapterT = world.chapters.find((c) => c.id === "letter").t;
  let letterPauseDone = false;
  if (new URLSearchParams(location.search).has("debug")) {
    window.__gaia = { world, audio, stations: world.stations.map((s) => ({ id: s.id, t: s.t })) };
  }
  let lastTime = performance.now();

  function updateHUD(t) {
    railFill.style.height = `${(t * 100).toFixed(1)}%`;

    let activeChapIdx = 0;
    for (let i = 0; i < world.chapters.length; i++) {
      if (t >= world.chapters[i].t - 0.04) activeChapIdx = i;
    }
    railButtons.forEach((btn, i) => btn.classList.toggle("active", i === activeChapIdx));
    hudChapter.textContent = world.chapters[activeChapIdx].label;

    overlayHero.classList.toggle("active", t < 0.032);
    const inLetter = Math.abs(t - letterChapterT) < 0.026;
    overlayLetter.classList.toggle("active", inLetter);
    overlayFinale.classList.toggle("active", t > 0.968);

    let nearest = null;
    let bestDist = Infinity;
    if (t >= 0.03 && !inLetter && t <= 0.955) {
      for (const s of world.stations) {
        const d = Math.abs(t - s.t);
        if (d < bestDist) {
          bestDist = d;
          nearest = s;
        }
      }
    }

    if (nearest && bestDist < 0.022) {
      if (currentStation !== nearest) {
        currentStation = nearest;
        cardIndex.textContent = nearest.index;
        cardDate.textContent = nearest.date;
        cardTitle.textContent = nearest.title;
        cardText.textContent = nearest.text;
        cardInspect.hidden = !nearest.photoCard;
      }
      storyCard.classList.add("visible");
    } else {
      storyCard.classList.remove("visible");
    }
  }

  function animate(now) {
    requestAnimationFrame(animate);
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    const elapsed = now * 0.001;

    if (autopilot && !inspector.isOpen()) {
      const maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
      const desiredSpeed = computeAutopilotSpeed(targetProgress);
      autoSpeed += (desiredSpeed - autoSpeed) * Math.min(1, dt * 4.2);

      let nextT = targetProgress + dt * autoSpeed;
      // Pause on the letter so it can be read calmly (scroll or AUTO again to continue)
      if (!letterPauseDone && targetProgress < letterChapterT && nextT >= letterChapterT) {
        nextT = letterChapterT;
        letterPauseDone = true;
        autopilot = false;
        $("#btn-autopilot").classList.remove("on");
      }
      if (nextT >= 1) {
        window.scrollTo(0, maxScroll);
        targetProgress = 1;
        stopAutopilot();
      } else {
        window.scrollTo(0, nextT * maxScroll);
        targetProgress = nextT;
      }
    }

    if (letterPauseDone && targetProgress < letterChapterT - 0.06) letterPauseDone = false;

    const prev = smoothProgress;
    smoothProgress += (targetProgress - smoothProgress) * Math.min(1, dt * 5.2);
    const rawVel = (smoothProgress - prev) / Math.max(0.001, dt);
    velocity += (rawVel - velocity) * Math.min(1, dt * 8);

    pointerSmooth.x += (pointerTarget.x - pointerSmooth.x) * Math.min(1, dt * 4.5);
    pointerSmooth.y += (pointerTarget.y - pointerSmooth.y) * Math.min(1, dt * 4.5);

    const targetMix = realityMode ? 0.0 : 1.0;
    asciiMixCurrent += (targetMix - asciiMixCurrent) * Math.min(1, dt * 6.0);

    const { revealActive } = world.update(elapsed, dt, smoothProgress, pointerSmooth);

    // Spatial dreamy-memory audio sculpting for 3D videos
    audio.updateVideoMemories(world.camera.position, world.videoEntries, inspector.isOpen());

    // Raycast hover highlights
    if (!inspector.isOpen()) {
      raycaster.setFromCamera(ndcMouse, world.camera);
      const hits = raycaster.intersectObjects(clickableObjects, false);
      const hitObj = hits.length > 0 && hits[0].distance < 36 ? hits[0].object : null;

      if (hoveredMesh && hoveredMesh !== hitObj && hoveredMesh.userData.photoCard) {
        hoveredMesh.userData.photoCard.rimMat.color.setHex(0x64dfdf);
        hoveredMesh.userData.photoCard.rimMat.opacity = 0.45;
        if (hoveredMesh.userData.photoCard.uniforms) {
          hoveredMesh.userData.photoCard.uniforms.uHover.value = 0;
        }
      }
      hoveredMesh = hitObj;
      if (hoveredMesh && hoveredMesh.userData.photoCard) {
        hoveredMesh.userData.photoCard.rimMat.color.setHex(0xff758f);
        hoveredMesh.userData.photoCard.rimMat.opacity = 0.95;
        if (hoveredMesh.userData.photoCard.uniforms) {
          hoveredMesh.userData.photoCard.uniforms.uHover.value = 1;
        }
      }
      canvas.classList.toggle("interactive", Boolean(hoveredMesh));
    }

    post.uniforms.uTime.value = elapsed;
    post.uniforms.uAsciiMix.value = asciiMixCurrent;
    post.uniforms.uVelocity.value = velocity;
    post.render(world.scene, world.camera, revealActive && asciiMixCurrent > 0.01);

    // Snow: full at the opening, lighter among the memories, thicker again for letter and gift
    const sp = smoothProgress;
    const near = (c, r) => Math.max(0, 1 - Math.abs(sp - c) / r);
    let snowAmount = 0.42;
    snowAmount = Math.max(snowAmount, 1 - Math.min(1, Math.max(0, (sp - 0.04) / 0.05)) * 0.58);
    snowAmount = Math.max(snowAmount, 0.42 + near(letterChapterT, 0.05) * 0.4);
    if (sp > 0.95) snowAmount = Math.max(snowAmount, 0.82 + Math.min(1, (sp - 0.95) / 0.04) * 0.18);
    snow.setIntensity(inspector.isOpen() ? 0 : snowAmount);
    snow.update(dt, velocity);

    updateHUD(smoothProgress);
  }

  requestAnimationFrame(animate);
}

init();
