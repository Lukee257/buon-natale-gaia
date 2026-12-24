import * as THREE from "../vendor/three.module.min.js";
import {
  makeSoftParticleTexture,
  buildAuroraSky,
  buildChristmasTree,
  buildBusDiorama,
  buildRoadTransition,
  buildMcDonaldsDiorama,
  buildSagradaFamilia,
  buildSunflower,
  buildGiftFinale,
} from "./sculptures.js";

const VIDEO_EXT = /\.(mp4|mov|webm|m4v)(\?|$)/i;

function makeProceduralArtwork(index, title = "", date = "") {
  const w = 768;
  const h = 960;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");

  const palettes = [
    ["#040a16", "#1a3554", "#64dfdf", "#ffd166"],
    ["#12061e", "#4d175c", "#ff758f", "#ffe5a3"],
    ["#04121c", "#124266", "#52b788", "#f9dcc4"],
    ["#16081a", "#5c1840", "#f8a5c2", "#ffd166"],
  ];
  const pal = palettes[index % palettes.length];

  const bg = ctx.createLinearGradient(0, 0, w * 0.25, h);
  bg.addColorStop(0, pal[0]);
  bg.addColorStop(0.55, pal[1]);
  bg.addColorStop(1, "#000000");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const cx = w * 0.5;
  const cy = h * 0.38;
  const glow = ctx.createRadialGradient(cx, cy, 24, cx, cy, 300);
  glow.addColorStop(0, pal[3]);
  glow.addColorStop(0.4, pal[2]);
  glow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = "rgba(255,255,255,0.85)";
  ctx.font = '600 24px "JetBrains Mono", monospace';
  ctx.fillText(date || `RICORDO // 0${index + 1}`, 54, h - 108);
  if (title) {
    ctx.font = "600 38px Georgia, serif";
    ctx.fillText(title.slice(0, 26), 54, h - 56);
  }
  return c;
}

function loadMediaTexture(src, index, title, date, onLoaded, hasAudioHint) {
  const fallbackCanvas = makeProceduralArtwork(index, title, date);
  const texture = new THREE.CanvasTexture(fallbackCanvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;

  const state = {
    texture,
    isReal: false,
    isVideo: false,
    hasAudio: hasAudioHint !== false,
    hasAudioExplicit: typeof hasAudioHint === "boolean",
    duration: 0,
    passDuration: 0,
    source: fallbackCanvas,
    src,
  };

  if (!src) return state;

  if (VIDEO_EXT.test(src)) {
    const video = document.createElement("video");
    // Attributes must be in place before src: iOS only allows inline muted playback
    video.crossOrigin = "anonymous";
    video.muted = true;
    video.defaultMuted = true;
    video.playsInline = true;
    video.setAttribute("muted", "");
    video.setAttribute("playsinline", "");
    video.loop = true;
    video.preload = "auto";
    video.src = src;
    state.video = video;

    const syncDurationMeta = () => {
      if (Number.isFinite(video.duration) && video.duration > 0) {
        state.duration = video.duration;
      }
    };

    video.addEventListener("loadedmetadata", syncDurationMeta, { once: true });
    video.addEventListener("seeked", () => {
      if (state.texture) state.texture.needsUpdate = true;
    });
    video.addEventListener(
      "loadeddata",
      () => {
        syncDurationMeta();
        const vTex = new THREE.VideoTexture(video);
        vTex.colorSpace = THREE.SRGBColorSpace;
        vTex.minFilter = THREE.LinearFilter;
        vTex.magFilter = THREE.LinearFilter;
        vTex.needsUpdate = true;
        state.texture = vTex;
        state.isReal = true;
        state.isVideo = true;
        state.source = video;
        // Auto-detect silent videos when not explicitly configured
        if (!state.hasAudioExplicit) {
          if (typeof video.mozHasAudio === "boolean") {
            state.hasAudio = video.mozHasAudio;
          } else if (video.audioTracks && video.audioTracks.length === 0) {
            state.hasAudio = false;
          }
        }
        // Start paused far away (saves decode CPU); wakes in dreamy 0.10x slow-mo when approaching!
        video.playbackRate = 0.1;
        video.pause();
        const aspect = (video.videoWidth || 4) / (video.videoHeight || 3);
        if (onLoaded) onLoaded(aspect, vTex);
      },
      { once: true }
    );
  } else {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      const realTex = new THREE.Texture(img);
      realTex.colorSpace = THREE.SRGBColorSpace;
      realTex.needsUpdate = true;
      realTex.anisotropy = 4;
      state.texture = realTex;
      state.isReal = true;
      state.isVideo = false;
      state.source = img;
      if (onLoaded) onLoaded(img.naturalWidth / img.naturalHeight, realTex);
    };
    img.src = src;
  }

  return state;
}

/**
 * Borderless Feathered-Vignette Cinema Canvas for real photos & videos.
 * Dissolves edges smoothly into pure black void so people, landscapes & motion
 * emerge organically out of pure Sobel ASCII text (zero chunky 3D slab frames!).
 */
function buildMediaCanvas({ src, hasAudio, index, title, date, text, width = 6.2, height = 7.4 }) {
  const group = new THREE.Group();

  const uniforms = {
    uMap: { value: null },
    uHover: { value: 0 },
  };

  const mediaState = loadMediaTexture(
    src,
    index,
    title,
    date,
    (aspect, liveTex) => {
      uniforms.uMap.value = liveTex;
      const clamped = Math.max(0.6, Math.min(1.68, aspect));
      const scaleX = (height * clamped) / width;
      mediaMesh.scale.x = scaleX;
      brackets.scale.x = scaleX;
    },
    hasAudio
  );
  uniforms.uMap.value = mediaState.texture;

  const mediaMat = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    depthWrite: true,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying float vDist;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vDist = length(mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uHover;
      varying vec2 vUv;
      varying float vDist;

      void main() {
        vec4 tex = texture2D(uMap, vUv);
        vec3 col = tex.rgb;

        // Crisp photographic tone shaping so Sobel catches faces & details cleanly
        col = pow(max(col, vec3(0.0)), vec3(1.06));
        float luma = dot(col, vec3(0.299, 0.587, 0.114));
        col = mix(vec3(luma), col, 1.16);
        col *= (1.06 + uHover * 0.14);

        // Soft super-elliptical edge feathering into pure #000000 black void
        vec2 p = abs(vUv * 2.0 - 1.0);
        float edgeX = smoothstep(1.0, 0.80, p.x);
        float edgeY = smoothstep(1.0, 0.80, p.y);
        float corner = smoothstep(1.36, 0.94, length(p));
        // Balanced depth fade: next 1-2 memories preview atmospherically ahead without distant clutter
        float depthFade = 1.0 - smoothstep(26.0, 56.0, vDist);
        float mask = edgeX * edgeY * corner * depthFade;

        gl_FragColor = vec4(col * mask, mask);
      }
    `,
  });

  const mediaMesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mediaMat);

  // "Reveal" twin: drawn only in the reveal pass (layer 1). When the camera reaches the
  // memory, the post shader dissolves the ASCII characters into this real, sharp image.
  const revealUniforms = {
    uMap: uniforms.uMap, // shared: follows the live photo/video texture
    uReveal: { value: 0 },
  };
  const revealMat = new THREE.ShaderMaterial({
    uniforms: revealUniforms,
    transparent: false,
    blending: THREE.NoBlending,
    depthTest: true, // the nearest memory wins where two overlap
    depthWrite: true,
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform float uReveal;
      varying vec2 vUv;

      vec3 linearToSrgb(vec3 c) {
        c = max(c, vec3(0.0));
        return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
      }

      void main() {
        vec3 col = linearToSrgb(texture2D(uMap, vUv).rgb);
        // Same soft feathered edge as the ASCII version, so the photo melts into the characters
        vec2 p = abs(vUv * 2.0 - 1.0);
        float edge = smoothstep(1.0, 0.78, p.x) * smoothstep(1.0, 0.78, p.y) * smoothstep(1.36, 0.92, length(p));
        gl_FragColor = vec4(col * edge, uReveal * edge);
      }
    `,
  });
  const revealMesh = new THREE.Mesh(mediaMesh.geometry, revealMat);
  revealMesh.layers.set(1);
  revealMesh.visible = false; // drawn only while it is being revealed
  revealMesh.raycast = () => {};
  mediaMesh.add(revealMesh);

  mediaMesh.userData.photoCard = {
    index,
    title,
    date,
    text,
    photoState: mediaState,
    group,
    rimMat: null,
    uniforms,
    revealUniforms,
    revealMesh,
    reveal: 0,
  };
  group.add(mediaMesh);

  // Ultra-minimal gallery viewfinder corner brackets (┌ ┐ └ ┘)
  const hw = width * 0.51;
  const hh = height * 0.51;
  const bLen = 0.42;
  const bPts = [
    // Top-left
    -hw, hh - bLen, 0.04, -hw, hh, 0.04,
    -hw, hh, 0.04, -hw + bLen, hh, 0.04,
    // Top-right
    hw - bLen, hh, 0.04, hw, hh, 0.04,
    hw, hh, 0.04, hw, hh - bLen, 0.04,
    // Bottom-left
    -hw, -hh + bLen, 0.04, -hw, -hh, 0.04,
    -hw, -hh, 0.04, -hw + bLen, -hh, 0.04,
    // Bottom-right
    hw - bLen, -hh, 0.04, hw, -hh, 0.04,
    hw, -hh, 0.04, hw, -hh + bLen, 0.04,
  ];
  const bGeo = new THREE.BufferGeometry();
  bGeo.setAttribute("position", new THREE.Float32BufferAttribute(bPts, 3));
  const rimMat = new THREE.LineBasicMaterial({
    color: 0x64dfdf,
    transparent: true,
    opacity: 0.45,
  });
  const brackets = new THREE.LineSegments(bGeo, rimMat);
  group.add(brackets);
  mediaMesh.userData.photoCard.rimMat = rimMat;

  return { group, mediaMesh, rimMat };
}

export function createWorld(config) {
  const scene = new THREE.Scene();
  // Pure pitch black void -> razor-sharp ASCII typography with zero fog haze
  scene.background = new THREE.Color(0x000000);
  scene.fog = new THREE.FogExp2(0x000000, 0.0195);

  const camera = new THREE.PerspectiveCamera(46, window.innerWidth / window.innerHeight, 0.1, 150);
  const particleTex = makeSoftParticleTexture();

  const interactiveMeshes = [];
  const storyStops = [];
  const videoElements = [];

  // ---------- LANDMARK 0: GENERATIVE BOTANICAL PINE (z = 0) ----------
  const tree = buildChristmasTree(particleTex);
  tree.group.position.set(0, 0.35, 0);
  scene.add(tree.group);

  // ---------- LANDMARK 1: WALKTHROUGH 3D COACH BUS (z = -46; front -33.5, rear -58.5) ----------
  const busZ = -46;
  const busScene = buildBusDiorama();
  busScene.group.position.set(0, 0.0, busZ);
  scene.add(busScene.group);

  storyStops.push({
    id: "bus",
    index: "01",
    date: config.memories.bus.date,
    title: config.memories.bus.title,
    text: config.memories.bus.text,
    z: busZ + 2.3, // Story card & gentle slowdown right at the mid-bus close-up on the 2 left seats!
    photoCard: null,
  });

  // ---------- LANDMARK 2: NIGHT ROAD + MCDONALD'S PYLON & TABLE (z = -100) ----------
  const mcZ = -100;
  const road = buildRoadTransition(busZ - 12.5, mcZ + 7);
  scene.add(road.group);

  const mcScene = buildMcDonaldsDiorama();
  mcScene.group.position.set(0, 0.25, mcZ);
  scene.add(mcScene.group);

  storyStops.push({
    id: "mcdonalds",
    index: "02",
    date: config.memories.mcdonalds.date,
    title: config.memories.mcdonalds.title,
    text: config.memories.mcdonalds.text,
    z: mcZ,
    photoCard: null,
  });

  // ---------- LANDMARK 3: SPRING & SUMMER 2026 CINEMA GALLERY ----------
  const summerItems = config.summerMedia || [];
  const summerStartZ = mcZ - 42;
  const summerSpacing = 15.5;

  summerItems.forEach((item, i) => {
    const z = summerStartZ - i * summerSpacing;
    const side = i % 2 === 0 ? -1 : 1;
    const x = side * 3.8;
    const y = 0.55 + Math.sin(i * 1.2) * 0.45;

    const canvasObj = buildMediaCanvas({
      src: item.src,
      hasAudio: item.hasAudio,
      index: i,
      title: item.title || `Ricordo #${i + 1}`,
      date: item.date || "ESTATE 2026",
      text: item.text || "",
      width: 6.2,
      height: 7.4,
    });
    canvasObj.group.position.set(x, y, z);
    canvasObj.group.rotation.y = -side * 0.24;
    canvasObj.group.userData.baseY = y;
    canvasObj.group.userData.phase = i * 1.1;
    scene.add(canvasObj.group);

    interactiveMeshes.push(canvasObj.mediaMesh);
    videoElements.push({ state: canvasObj.mediaMesh.userData.photoCard.photoState, x, y, z });

    storyStops.push({
      id: `sum-${i}`,
      index: `03.${i + 1}`,
      date: item.date || "ESTATE 2026",
      title: item.title || `Ricordo #${i + 1}`,
      text: item.text || "",
      z,
      photoCard: canvasObj.mediaMesh.userData.photoCard,
    });
  });

  const afterSummerZ = summerStartZ - Math.max(0, summerItems.length) * summerSpacing - 18;

  // ---------- LANDMARK 4: BARCELONA — SAGRADA FAMÍLIA + PHOTOS/VIDEOS ----------
  const sagradaZ = afterSummerZ - 26;
  const sagrada = buildSagradaFamilia();
  sagrada.group.position.set(0, -0.8, sagradaZ);
  scene.add(sagrada.group);

  storyStops.push({
    id: "sagrada",
    index: "04",
    date: config.memories.barcelona.date,
    title: config.memories.barcelona.title,
    text: config.memories.barcelona.text,
    z: sagradaZ + 2,
    photoCard: null,
  });

  const barcaItems = config.barcelonaMedia || [];
  const barcaStartZ = sagradaZ - 32;
  const barcaSpacing = 15.5;

  barcaItems.forEach((item, i) => {
    const z = barcaStartZ - i * barcaSpacing;
    const side = i % 2 === 0 ? -1 : 1;
    const x = side * 3.9;
    const y = 0.55 + Math.sin(i * 1.3) * 0.45;

    const canvasObj = buildMediaCanvas({
      src: item.src,
      hasAudio: item.hasAudio,
      index: summerItems.length + i,
      title: item.title || `Barcellona #${i + 1}`,
      date: item.date || "BARCELLONA",
      text: item.text || "",
      width: 6.2,
      height: 7.4,
    });
    canvasObj.group.position.set(x, y, z);
    canvasObj.group.rotation.y = -side * 0.24;
    canvasObj.group.userData.baseY = y;
    canvasObj.group.userData.phase = (i + 7) * 1.3;
    scene.add(canvasObj.group);

    interactiveMeshes.push(canvasObj.mediaMesh);
    videoElements.push({ state: canvasObj.mediaMesh.userData.photoCard.photoState, x, y, z });

    storyStops.push({
      id: `barca-${i}`,
      index: `04.${i + 1}`,
      date: item.date || "BARCELLONA",
      title: item.title || `Barcellona #${i + 1}`,
      text: item.text || "Clicca sulla cornice per vederla nitida.",
      z,
      photoCard: canvasObj.mediaMesh.userData.photoCard,
    });
  });

  const afterBarcaZ = barcaStartZ - Math.max(1, barcaItems.length) * barcaSpacing - 18;

  // ---------- LANDMARK 5: LETTER SANCTUARY — SUNFLOWER ----------
  const letterZ = afterBarcaZ - 22;
  const sunflower = buildSunflower();
  const letterCamDist = 10.8; // camera distance in front of the letter scene
  sunflower.group.position.set(3.3, 0.1, letterZ);
  scene.add(sunflower.group);

  // ---------- LANDMARK 6: FINALE GIFT BOX + HEART + AIRPODS PRO 3 + CLOTHES ----------
  const finaleZ = letterZ - 48;
  const finale = buildGiftFinale(particleTex);
  finale.group.position.set(0, 0, finaleZ);
  scene.add(finale.group);

  // ---------- SUBTLE AURORA SKY CURTAINS ----------
  const aurora = buildAuroraSky(20, finaleZ - 35);
  scene.add(aurora.group);

  // ---------- CINEMATIC CAMERA FLIGHT SPLINE (Walkthrough Coach Bus -> Road -> McDonald's!) ----------
  // Using centripetal Catmull-Rom + phase-locked spline parameter u so ZERO kinks, loops, or whips!
  const camPoints = [
    new THREE.Vector3(0.0, 1.2, 21.0),                  // Hero Botanical Pine
    new THREE.Vector3(4.4, 1.35, -3.5),                 // Smooth arc around the right side of the Tree
    new THREE.Vector3(2.1, 1.28, busZ + 22.5),          // Approach front 3/4 exterior of the Coach Bus
    new THREE.Vector3(0.32, 1.06, busZ + 11.4),         // Enter smoothly through front panoramic windshield
    new THREE.Vector3(1.12, 0.66, busZ + 2.2),          // Mid-bus doorway vantage for close-up on 2 LEFT seats
    new THREE.Vector3(0.08, 0.96, busZ - 11.5),         // Back to center aisle & exit cleanly out the rear
    new THREE.Vector3(0.0, 0.85, (busZ - 12.5 + mcZ) * 0.5), // Gliding down streetlamp-lit road to McDonald's
    new THREE.Vector3(0.35, 1.25, mcZ + 11.4),          // Framing McDonald's Pylon Sign + First-Date Table
  ];

  const lookPoints = [
    new THREE.Vector3(0.0, -1.5, 0.0),                  // Framing Botanical Pine (tree sits above the title)
    new THREE.Vector3(0.6, 0.9, -18.0),                 // Turning smoothly ahead toward the bus
    new THREE.Vector3(0.0, 0.72, busZ + 10.5),          // Looking at sculpted bus front & headlights
    new THREE.Vector3(-0.22, 0.72, busZ + 1.2),         // Gliding down center aisle past driver cockpit
    new THREE.Vector3(-0.65, 0.35, busZ - 6.5),         // Base aisle gaze (smoothly rotated onto 2 LEFT seats below!)
    new THREE.Vector3(0.0, 0.55, busZ - 26.0),          // Looking straight out the rear exit onto the road
    new THREE.Vector3(0.1, 0.65, mcZ),                  // Road leading directly to McDonald's
    new THREE.Vector3(0.35, 0.95, mcZ),
  ];

  summerItems.forEach((_, i) => {
    const z = summerStartZ - i * summerSpacing;
    const side = i % 2 === 0 ? -1 : 1;
    camPoints.push(new THREE.Vector3(-side * 1.1, 0.65, z + 10.6));
    lookPoints.push(new THREE.Vector3(side * 2.5, 0.55, z));
  });

  // Rising majestically to frame the Sagrada Família Nativity Facade
  camPoints.push(new THREE.Vector3(0.35, 2.3, sagradaZ + 20.5));
  lookPoints.push(new THREE.Vector3(0, 3.3, sagradaZ));

  barcaItems.forEach((_, i) => {
    const z = barcaStartZ - i * barcaSpacing;
    const side = i % 2 === 0 ? -1 : 1;
    camPoints.push(new THREE.Vector3(-side * 1.1, 0.65, z + 10.6));
    lookPoints.push(new THREE.Vector3(side * 2.6, 0.55, z));
  });

  // Letter Sanctuary: Sunflower on the right, translucent glass letter on the left
  camPoints.push(new THREE.Vector3(0.2, 0.85, letterZ + letterCamDist));
  lookPoints.push(new THREE.Vector3(0.8, 0.55, letterZ));

  // Finale Gift Box + Beating Heart
  // (framed high so the heart & gift sit above the finale text and gift cards)
  camPoints.push(new THREE.Vector3(0, 2.0, finaleZ + 19.0));
  lookPoints.push(new THREE.Vector3(0, -0.3, finaleZ + 0.8));

  const camCurve = new THREE.CatmullRomCurve3(camPoints, false, "centripetal");
  const lookCurve = new THREE.CatmullRomCurve3(lookPoints, false, "centripetal");

  function findBestTForZ(targetZ) {
    let bestT = 0;
    let bestDist = Infinity;
    const samples = 900;
    for (let i = 0; i <= samples; i++) {
      const t = i / samples;
      const d = Math.abs(camCurve.getPointAt(t).z - targetZ);
      if (d < bestDist) {
        bestDist = d;
        bestT = t;
      }
    }
    return bestT;
  }

  storyStops.forEach((s) => {
    const offset =
      s.id === "bus" ? 0.0 : s.id === "sagrada" ? 19.5 : s.photoCard ? 10.2 : 11.4;
    s.t = findBestTForZ(s.z + offset);
  });

  const chapters = [
    { id: "tree", label: "01 · L'ALBERO", short: "ALBERO", t: 0.0 },
    { id: "bus", label: "02 · IL PULLMAN", short: "PULLMAN", t: findBestTForZ(busZ + 22.8) },
    { id: "mcdonalds", label: "03 · PRIMA USCITA", short: "MCDONALD'S", t: findBestTForZ(mcZ + 11.4) },
    { id: "summer", label: "04 · ESTATE 2026", short: "ESTATE", t: findBestTForZ(summerStartZ + 10.6) },
    { id: "barcelona", label: "05 · BARCELLONA", short: "BARCELLONA", t: findBestTForZ(sagradaZ + 20.5) },
    { id: "letter", label: "06 · LETTERA", short: "LETTERA", t: findBestTForZ(letterZ + letterCamDist) },
    { id: "gift", label: "07 · IL REGALO", short: "REGALO", t: 0.99 },
  ];

  // ---------- RESTRAINED WINTER SNOWFALL (Clean, zero background clutter) ----------
  const zMin = finaleZ - 40;
  const zMax = 30;
  const snowCount = 720;
  const snowPos = new Float32Array(snowCount * 3);
  const snowSpeed = new Float32Array(snowCount);
  const snowPhase = new Float32Array(snowCount);

  for (let i = 0; i < snowCount; i++) {
    snowPos[i * 3] = (Math.random() - 0.5) * 52;
    snowPos[i * 3 + 1] = (Math.random() - 0.5) * 28;
    snowPos[i * 3 + 2] = zMin + Math.random() * (zMax - zMin);
    snowSpeed[i] = 0.010 + Math.random() * 0.022;
    snowPhase[i] = Math.random() * Math.PI * 2;
  }

  const snowGeo = new THREE.BufferGeometry();
  snowGeo.setAttribute("position", new THREE.BufferAttribute(snowPos, 3));
  scene.add(
    new THREE.Points(
      snowGeo,
      new THREE.PointsMaterial({
        color: 0xd8ecff,
        map: particleTex,
        size: 0.16,
        transparent: true,
        opacity: 0.52,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    )
  );

  // ---------- UPDATE LOOP ----------
  const tmpPos = new THREE.Vector3();
  const tmpLook = new THREE.Vector3();
  const dirBase = new THREE.Vector3();
  const dirSeat = new THREE.Vector3();
  const desiredCam = new THREE.Vector3();
  const desiredLook = new THREE.Vector3();
  const smoothCam = new THREE.Vector3();
  const smoothLook = new THREE.Vector3();
  let camInitialized = false;
  const busSeatTarget = new THREE.Vector3(-2.02, -0.20, busZ - 0.85);

  function smoothstep01(edge0, edge1, x) {
    const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
  }

  function update(time, dt, progress, pointer) {
    const clampedT = Math.max(0, Math.min(1, progress));
    // Phase-locked spline parameter u guarantees camPoints[i] & lookPoints[i] ALWAYS stay in sync!
    const u = camCurve.getUtoTmapping(clampedT);
    camCurve.getPoint(u, tmpPos);
    lookCurve.getPoint(u, tmpLook);

    // Always normalize look direction to constant radius (12.0) so angular damping is 100% uniform!
    dirBase.copy(tmpLook).sub(tmpPos).normalize();

    // Smooth unit-vector angular turn onto the two LEFT hero seats during mid-bus close-up!
    const busFocusZ = busZ + 2.2;
    const busFocusDist = Math.abs(tmpPos.z - busFocusZ);
    if (busFocusDist < 7.8) {
      const rawW = 0.5 + 0.5 * Math.cos((Math.PI * busFocusDist) / 7.8);
      const focusW = rawW * rawW * (3 - 2 * rawW); // C2 smooth bell (zero jerk!)
      dirSeat.copy(busSeatTarget).sub(tmpPos).normalize();
      dirBase.lerp(dirSeat, focusW * 0.94).normalize();
    }
    tmpLook.copy(tmpPos).addScaledVector(dirBase, 12.0);

    // Continuous smoothstep dampening of mouse parallax inside the bus cabin (ZERO hard jump!)
    const enterBus = smoothstep01(busZ + 20.0, busZ + 12.0, tmpPos.z);
    const exitBus = smoothstep01(busZ - 20.0, busZ - 12.0, tmpPos.z);
    const inBusSmooth = enterBus * exitBus; // 0 outside -> smoothly 1 inside -> smoothly 0 after exit

    const pxScale = THREE.MathUtils.lerp(0.75, 0.24, inBusSmooth);
    const pyScale = THREE.MathUtils.lerp(0.42, 0.16, inBusSmooth);
    const bobAmp = THREE.MathUtils.lerp(0.07, 0.025, inBusSmooth);

    desiredCam.set(
      tmpPos.x + pointer.x * pxScale,
      tmpPos.y + pointer.y * pyScale + Math.sin(time * 0.65) * bobAmp,
      tmpPos.z
    );
    desiredLook.set(
      tmpLook.x + pointer.x * THREE.MathUtils.lerp(0.3, 0.14, inBusSmooth),
      tmpLook.y + pointer.y * THREE.MathUtils.lerp(0.22, 0.1, inBusSmooth),
      tmpLook.z
    );

    if (!camInitialized) {
      smoothCam.copy(desiredCam);
      smoothLook.copy(desiredLook);
      camInitialized = true;
    } else {
      // Silky Steadicam exponential damping removes any remaining micro-jolt
      const kPos = 1 - Math.exp(-Math.max(0.001, dt) * 10.5);
      const kLook = 1 - Math.exp(-Math.max(0.001, dt) * 8.5);
      smoothCam.lerp(desiredCam, kPos);
      smoothLook.lerp(desiredLook, kLook);
    }

    camera.position.copy(smoothCam);
    camera.lookAt(smoothLook);

    aurora.uniforms.uTime.value = time;

    // 1. Botanical Pine
    tree.group.rotation.y = time * 0.12;
    tree.starGroup.rotation.y = -time * 0.65;
    tree.starGroup.scale.setScalar(1 + Math.sin(time * 2.6) * 0.08);
    for (const bulb of tree.ornaments) {
      bulb.scale.setScalar(0.7 + 0.45 * (0.5 + 0.5 * Math.sin(time * 2.5 + bulb.userData.phase)));
    }

    // 2. Nocturnal Bus Window + Studio AirPods + Harmonic Waves
    busScene.updateBus(time, dt);

    // 3. Chiaroscuro Golden Arches + Wet Reflection
    mcScene.updateMc(time, dt);

    // 4. Gaudí Sagrada Família
    sagrada.updateSagrada(time);

    // 5. Real Photos & Videos levitation + proximity playback
    let revealActive = false;
    const revealK = 1 - Math.exp(-Math.max(0.001, dt) * 2.6);
    for (const mesh of interactiveMeshes) {
      const card = mesh.userData.photoCard;
      const g = card.group;
      g.position.y = g.userData.baseY + Math.sin(time * 0.9 + g.userData.phase) * 0.2;

      // The memory "comes into focus" while the camera is framed in front of it
      const dzCam = camera.position.z - g.position.z;
      const target = card.photoState.isReal
        ? smoothstep01(19.5, 14.0, dzCam) * (1 - smoothstep01(8.5, 5.0, dzCam))
        : 0;
      card.reveal += (target - card.reveal) * revealK;
      if (card.reveal < 0.002 && target === 0) card.reveal = 0;
      card.revealUniforms.uReveal.value = card.reveal;
      card.revealMesh.visible = card.reveal > 0;
      if (card.reveal > 0) revealActive = true;
    }
    for (const v of videoElements) {
      const dz = camera.position.z - v.z; // > 0 in front of video, < 0 past behind it
      if (!v.state.isVideo) {
        // iPhone/iPad ignore preload: the first frame only arrives after play().
        // Wake the video while it is still ahead ("loadeddata" then pauses it again).
        const pending = v.state.video;
        if (pending && dz <= 75 && dz >= -8 && time >= (v.nextKick || 0)) {
          v.nextKick = time + 1.5;
          if (pending.paused) {
            pending.muted = true;
            pending.play().catch(() => {});
          }
        }
        continue;
      }
      const vid = v.state.source;

      // Dreamy Living-Memory Choreography:
      //  - Visible ahead (dz 31.5 -> 23.5): alive in ultra-gentle 0.10x slow-motion, so even after
      //    lingering on a long previous video it barely advances (~0.8-1.3s) and never looks frozen!
      //  - Approaching (dz 23.5 -> 20.5): smoothly ramps from 0.10x -> 1.0x BEFORE spatial audio opens
      //  - Passing in front (dz 20.5 -> -8): plays cleanly at 1.0x (~90-97% of every clip heard at 1x!);
      //    short clips (<=6s) loop gently, longer clips finish smoothly right as the camera exits!
      const inVisibleCorridor = dz <= 31.5 && dz >= -8.0;
      const inResetZone = dz > 36.0 || dz < -12.0;

      if (inVisibleCorridor) {
        let targetRate = 1.0;
        if (dz > 23.5) {
          targetRate = 0.1;
          if (!v.entered && !vid.loop) vid.loop = true;
        } else if (dz > 20.5) {
          const u = (23.5 - dz) / 3.0;
          targetRate = 0.1 + (1.0 - 0.1) * (u * u * (3 - 2 * u));
        } else {
          targetRate = 1.0;
          if (!v.entered) {
            v.entered = true;
            const dur =
              (Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : v.state.duration) || 8;
            const rem = Math.max(0, dur - vid.currentTime);
            const shouldLoop = dur <= 6.0 || rem < 4.5;
            vid.loop = shouldLoop;
            v.state.passDuration = shouldLoop ? dur : rem;
          }
        }

        // Only update playbackRate when changed meaningfully (avoids decoder flush stutter)
        if (targetRate === 1.0) {
          if (vid.playbackRate !== 1.0) vid.playbackRate = 1.0;
        } else if (Math.abs(vid.playbackRate - targetRate) > 0.03) {
          vid.playbackRate = targetRate;
        }

        if (vid.paused && !vid.ended && !v.starting) {
          v.starting = true;
          vid.play().then(
            () => { v.starting = false; },
            (err) => {
              v.starting = false;
              // Sound not allowed yet (iOS, before a tap): a silent video beats a frozen one
              if (err && err.name === "NotAllowedError") {
                v.state.soundBlocked = true;
                vid.muted = true;
              }
            }
          );
        }
      } else if (inResetZone) {
        if (!vid.paused) vid.pause();
        if (v.entered || vid.currentTime > 0.05) {
          v.entered = false;
          v.state.passDuration = 0;
          vid.loop = true;
          if (vid.playbackRate !== 0.1) vid.playbackRate = 0.1;
          try {
            vid.currentTime = 0;
          } catch {
            // ignore seek error
          }
        }
      }

      // Chrome/Chromium fallback: detect videos with no audio track once playback starts
      if (
        !v.state.hasAudioExplicit &&
        v.state.hasAudio &&
        typeof vid.webkitAudioDecodedByteCount === "number" &&
        vid.currentTime > 0.6 &&
        vid.webkitAudioDecodedByteCount === 0
      ) {
        v.state.hasAudio = false;
      }
    }

    // 6. Sunflower (its head slowly turns towards the camera, like towards the sun)
    sunflower.updateSunflower(time, dt, camera.position);

    // 7. Interactive Gift Box + Heart + Revealed Props
    finale.updateFinale(time, dt);

    // 8. Snowfall
    const posArr = snowGeo.attributes.position.array;
    for (let i = 0; i < snowCount; i++) {
      let y = posArr[i * 3 + 1] - snowSpeed[i];
      if (y < -16) y = 16;
      posArr[i * 3 + 1] = y;
      posArr[i * 3] += Math.sin(time * 0.55 + snowPhase[i]) * 0.007;
    }
    snowGeo.attributes.position.needsUpdate = true;

    return { cameraZ: camera.position.z, revealActive };
  }

  // Call inside a tap: iOS then lets these videos load, play and be un-muted from code
  function unlockVideos() {
    for (const v of videoElements) {
      const vid = v.state.video;
      if (!vid) continue;
      v.state.soundBlocked = false;
      if (!v.state.isVideo) {
        vid.load();
        v.nextKick = 0;
      } else {
        const wasPaused = vid.paused;
        vid.play().then(() => { if (wasPaused) vid.pause(); }, () => {});
      }
    }
  }

  return {
    unlockVideos,
    scene,
    camera,
    chapters,
    stations: storyStops,
    interactiveMeshes,
    videoEntries: videoElements,
    giftTriggers: finale.giftTriggers,
    triggerGiftUnwrap: finale.triggerUnwrap,
    isGiftUnwrapped: finale.isUnwrapped,
    update,
  };
}
