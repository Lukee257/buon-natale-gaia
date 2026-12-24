import * as THREE from "../vendor/three.module.min.js";

/* ------------------------------------------------------------------ */
/*  Shared Helpers & Studio Chiaroscuro Fresnel Shader                */
/* ------------------------------------------------------------------ */

export function makeSoftParticleTexture() {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext("2d");
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, "rgba(255,255,255,1)");
  g.addColorStop(0.3, "rgba(255,255,255,0.72)");
  g.addColorStop(1, "rgba(255,255,255,0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

/**
 * Studio Chiaroscuro + Fresnel Contour Shader Material.
 * Designed specifically for Sobel edge-directional ASCII rendering:
 *  - Deep velvety shadows dissolve smoothly into pure black negative space
 *  - Smooth sculpted key-light gradient produces rich ASCII tonal ramps
 *  - Crisp Fresnel rim light gives Sobel razor-sharp directional contours
 */
export function createChiaroscuroMaterial({
  color = 0xff6b8b,
  rimColor = 0xffe4b5,
  shadowColor = 0x050208,
  rimPower = 2.3,
  rimStrength = 1.25,
  keyStrength = 1.05,
  fillStrength = 0.22,
  doubleSided = false,
  waveAmp = 0.0,
  waveFreq = 1.8,
} = {}) {
  const uniforms = {
    uColor: { value: new THREE.Color(color) },
    uRimColor: { value: new THREE.Color(rimColor) },
    uShadowColor: { value: new THREE.Color(shadowColor) },
    uRimPower: { value: rimPower },
    uRimStrength: { value: rimStrength },
    uKeyStrength: { value: keyStrength },
    uFillStrength: { value: fillStrength },
    uTime: { value: 0 },
    uWaveAmp: { value: waveAmp },
    uWaveFreq: { value: waveFreq },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: doubleSided ? THREE.DoubleSide : THREE.FrontSide,
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uWaveAmp;
      uniform float uWaveFreq;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying vec2 vUv;

      void main() {
        vUv = uv;
        vec3 pos = position;
        if (uWaveAmp > 0.0001) {
          float sway = sin(pos.y * uWaveFreq - uTime * 1.8 + pos.x * 1.2) * uWaveAmp;
          float weight = smoothstep(1.1, -1.3, pos.y);
          pos.z += sway * weight;
          pos.x += cos(pos.y * uWaveFreq * 0.7 - uTime * 1.3) * uWaveAmp * 0.25 * weight;
        }
        vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform vec3 uRimColor;
      uniform vec3 uShadowColor;
      uniform float uRimPower;
      uniform float uRimStrength;
      uniform float uKeyStrength;
      uniform float uFillStrength;

      varying vec3 vNormalView;
      varying vec3 vViewPos;
      varying vec2 vUv;

      void main() {
        vec3 N = normalize(vNormalView);
        if (!gl_FrontFacing) N = -N;
        vec3 V = normalize(vViewPos);

        // Studio three-point chiaroscuro lighting in view space
        vec3 keyDir = normalize(vec3(0.55, 0.72, 0.65));
        vec3 fillDir = normalize(vec3(-0.75, -0.25, 0.45));

        float ndl = max(dot(N, keyDir), 0.0);
        float diffuse = pow(ndl, 1.32) * uKeyStrength;
        float fill = max(dot(N, fillDir), 0.0) * uFillStrength;

        // Specular highlight for crisp bright ASCII crests
        vec3 H = normalize(keyDir + V);
        float spec = pow(max(dot(N, H), 0.0), 28.0) * 0.55;

        // Sharp Fresnel contour rim light (Sobel loves this!)
        float fresnel = pow(1.0 - clamp(abs(dot(N, V)), 0.0, 1.0), uRimPower) * uRimStrength;

        // Combine sculpted tone + smooth cinematic depth fade into pure black void
        vec3 col = mix(uShadowColor, uColor, clamp(diffuse + fill, 0.0, 1.0));
        col += uRimColor * (fresnel + spec);
        float depthFade = 1.0 - smoothstep(28.0, 52.0, length(vViewPos));
        col *= depthFade;

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  return mat;
}

function createRoundedRectShape(w, h, r) {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  const rad = Math.min(r, w * 0.48, h * 0.48);
  s.moveTo(x + rad, y);
  s.lineTo(x + w - rad, y);
  s.quadraticCurveTo(x + w, y, x + w, y + rad);
  s.lineTo(x + w, y + h - rad);
  s.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  s.lineTo(x + rad, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - rad);
  s.lineTo(x, y + rad);
  s.quadraticCurveTo(x, y, x + rad, y);
  return s;
}

export function createSculpturalHeartGeometry(scale = 0.22) {
  const uSegs = 80;
  const vSegs = 44;
  const positions = [];
  const uvs = [];
  const indices = [];

  for (let iv = 0; iv <= vSegs; iv++) {
    const vFrac = iv / vSegs;
    const phi = vFrac * Math.PI;
    const radial = Math.sin(phi);
    const zDepth = Math.cos(phi);

    for (let iu = 0; iu <= uSegs; iu++) {
      const u = (iu / uSegs) * Math.PI * 2;
      const sinU = Math.sin(u);
      const hx = 16 * sinU * sinU * sinU;
      const hy =
        13 * Math.cos(u) -
        5 * Math.cos(2 * u) -
        2 * Math.cos(3 * u) -
        Math.cos(4 * u);

      const x = hx * radial * scale;
      const y = (hy + 1.2) * radial * scale;
      const fullness = 0.65 + 0.35 * Math.sin(phi);
      const z = zDepth * 6.4 * fullness * scale;

      positions.push(x, y, z);
      uvs.push(iu / uSegs, vFrac);
    }
  }

  const stride = uSegs + 1;
  for (let iv = 0; iv < vSegs; iv++) {
    for (let iu = 0; iu < uSegs; iu++) {
      const a = iv * stride + iu;
      const b = a + stride;
      const c = b + 1;
      const d = a + 1;
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/* ------------------------------------------------------------------ */
/*  0. Subtle Silky Aurora Borealis Sky (Whisper-Soft Horizon Glow)   */
/* ------------------------------------------------------------------ */

export function buildAuroraSky(zStart, zEnd) {
  const group = new THREE.Group();
  const uniforms = { uTime: { value: 0 } };

  const auroraVert = /* glsl */ `
    uniform float uTime;
    varying vec2 vUv;
    void main() {
      vUv = uv;
      vec3 pos = position;
      pos.x += sin(pos.z * 0.03 + uTime * 0.28) * 2.8;
      pos.y += cos(pos.z * 0.02 - uTime * 0.18) * 1.2;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
    }
  `;

  const auroraFrag = /* glsl */ `
    uniform float uTime;
    varying vec2 vUv;
    void main() {
      float vFade = smoothstep(0.0, 0.38, vUv.y) * smoothstep(1.0, 0.22, vUv.y);
      float hFade = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.92, vUv.x);

      float ray = 0.5 + 0.5 * sin(vUv.x * 58.0 + uTime * 0.35 + sin(vUv.x * 14.0 - uTime * 0.2) * 2.0);
      ray = pow(ray, 2.8);

      vec3 teal   = vec3(0.12, 0.85, 0.72);
      vec3 violet = vec3(0.48, 0.28, 0.92);
      vec3 rose   = vec3(0.92, 0.38, 0.62);

      float shift = 0.5 + 0.5 * sin(vUv.x * 9.0 + uTime * 0.12);
      vec3 col = mix(teal, mix(violet, rose, shift), smoothstep(0.2, 0.85, vUv.y));

      // Ultra-restrained atmospheric horizon glow so foreground 3D stays razor clean
      float alpha = vFade * hFade * (0.05 + 0.32 * ray) * 0.19;
      gl_FragColor = vec4(col, alpha);
    }
  `;

  const span = Math.abs(zEnd - zStart) + 70;
  const centerZ = (zStart + zEnd) * 0.5;

  [
    { x: -19, y: 20.5, rotZ: 0.22, h: 10 },
    { x: 19, y: 21.5, rotZ: -0.22, h: 10 },
  ].forEach((spec, idx) => {
    const geo = new THREE.PlaneGeometry(span, spec.h, 120, 6);
    geo.rotateY(Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      vertexShader: auroraVert,
      fragmentShader: auroraFrag,
      uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(spec.x, spec.y, centerZ);
    mesh.rotation.z = spec.rotZ;
    mesh.rotation.y = (idx === 0 ? -1 : 1) * 0.04;
    group.add(mesh);
  });

  return { group, uniforms };
}

/* ------------------------------------------------------------------ */
/*  1. Hero: Generative Botanical Pine & Starlight Sculpture          */
/*     (Preserved intact — Luca's favorite!)                          */
/* ------------------------------------------------------------------ */

export function buildChristmasTree(particleTex) {
  const group = new THREE.Group();

  const goldenAngle = Math.PI * (3 - Math.sqrt(5));
  const boughCount = 115;

  const boughMat = createChiaroscuroMaterial({
    color: 0x1b6b58,
    rimColor: 0x7efce8,
    shadowColor: 0x020b09,
    rimPower: 2.0,
    rimStrength: 1.05,
    keyStrength: 0.9,
  });

  const needlePositions = [];
  const needleColors = [];
  const colEmerald = new THREE.Color(0x28b88a);
  const colFrost = new THREE.Color(0x9bf6ff);
  const colGold = new THREE.Color(0xffd97d);
  const colRose = new THREE.Color(0xff758f);

  for (let i = 0; i < boughCount; i++) {
    const f = i / (boughCount - 1);
    const yBase = -3.4 + f * 7.8;
    const reach = (1 - Math.pow(f, 0.88)) * 3.45 + 0.16;
    const angle = i * goldenAngle;
    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);

    const pts = [];
    const segs = 5;
    for (let s = 0; s <= segs; s++) {
      const u = s / segs;
      const r = u * reach;
      const droop = -Math.sin(u * Math.PI * 0.82) * (0.48 * (1 - f * 0.6)) + Math.pow(u, 3) * 0.22;
      pts.push(new THREE.Vector3(cosA * r, yBase + droop, sinA * r));
    }

    const curve = new THREE.CatmullRomCurve3(pts);
    const tubeR = 0.042 * (1 - f * 0.55) + 0.012;
    const boughGeo = new THREE.TubeGeometry(curve, 10, tubeR, 5, false);
    group.add(new THREE.Mesh(boughGeo, boughMat));

    const perBough = Math.round(52 * (1 - f * 0.6) + 12);
    for (let p = 0; p < perBough; p++) {
      const u = Math.random();
      const pt = curve.getPoint(u);
      const spread = (0.14 + u * 0.24) * (1 - f * 0.45);
      needlePositions.push(
        pt.x + (Math.random() - 0.5) * spread,
        pt.y + (Math.random() - 0.5) * spread * 0.85,
        pt.z + (Math.random() - 0.5) * spread
      );

      const rnd = Math.random();
      let c;
      if (rnd > 0.94) c = colRose;
      else if (rnd > 0.82) c = colGold;
      else c = colEmerald.clone().lerp(colFrost, u * 0.78);
      needleColors.push(c.r, c.g, c.b);
    }
  }

  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.34, 8.2, 12),
    createChiaroscuroMaterial({
      color: 0x3b2618,
      rimColor: 0x997352,
      shadowColor: 0x050302,
      rimStrength: 0.7,
    })
  );
  trunk.position.y = 0.3;
  group.add(trunk);

  const needleGeo = new THREE.BufferGeometry();
  needleGeo.setAttribute("position", new THREE.Float32BufferAttribute(needlePositions, 3));
  needleGeo.setAttribute("color", new THREE.Float32BufferAttribute(needleColors, 3));
  const needleCloud = new THREE.Points(
    needleGeo,
    new THREE.PointsMaterial({
      map: particleTex,
      size: 0.24,
      vertexColors: true,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  group.add(needleCloud);

  const ornaments = [];
  const ribbonSpecs = [
    { phase: 0, color: 0xffd97d, rim: 0xfff5cc },
    { phase: Math.PI, color: 0xff758f, rim: 0xffccd5 },
  ];

  ribbonSpecs.forEach((spec, rIdx) => {
    const spiralPts = [];
    const steps = 110;
    const turns = 3.8;
    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      const a = f * Math.PI * 2 * turns + spec.phase;
      const r = (1 - Math.pow(f, 0.9)) * 3.65 + 0.14;
      const y = -3.4 + f * 8.1;
      const pt = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
      spiralPts.push(pt);

      if (i % 7 === 0 && i > 4 && i < steps - 4) {
        const bulb = new THREE.Mesh(
          new THREE.SphereGeometry(0.11, 12, 12),
          new THREE.MeshBasicMaterial({ color: rIdx === 0 ? 0xffe49e : 0xff8fab })
        );
        bulb.position.copy(pt);
        bulb.userData.phase = i * 0.55 + rIdx * 2.0;
        group.add(bulb);
        ornaments.push(bulb);
      }
    }

    const ribbonGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(spiralPts), 120, 0.028, 6, false);
    const ribbonMat = new THREE.MeshBasicMaterial({
      color: spec.color,
      transparent: true,
      opacity: 0.78,
    });
    group.add(new THREE.Mesh(ribbonGeo, ribbonMat));
  });

  const starGroup = new THREE.Group();
  starGroup.position.y = 5.05;
  const starMat = createChiaroscuroMaterial({
    color: 0xffe49e,
    rimColor: 0xffffff,
    shadowColor: 0x332200,
    rimPower: 1.6,
    rimStrength: 1.5,
  });

  const coreStar = new THREE.Mesh(new THREE.OctahedronGeometry(0.42, 0), starMat);
  starGroup.add(coreStar);

  const spikeDirs = [
    [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
    [0.7, 0.7, 0], [-0.7, 0.7, 0], [0.7, -0.7, 0], [-0.7, -0.7, 0],
    [0, 0.7, 0.7], [0, 0.7, -0.7],
  ];
  spikeDirs.forEach((d, idx) => {
    const len = idx < 6 ? 1.15 : 0.72;
    const spike = new THREE.Mesh(new THREE.ConeGeometry(0.065, len, 6), starMat);
    const dir = new THREE.Vector3(...d).normalize();
    spike.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
    spike.position.copy(dir).multiplyScalar(len * 0.5);
    starGroup.add(spike);
  });
  group.add(starGroup);

  return { group, starGroup, ornaments };
}

/* ------------------------------------------------------------------ */
/*  2. Accurately Proportioned Studio 3D AirPod                       */
/* ------------------------------------------------------------------ */

function buildSculptedAirPod(side = 1, isPro = false) {
  const pod = new THREE.Group();

  const porcelainMat = createChiaroscuroMaterial({
    color: 0xdce6f5,
    rimColor: 0xffffff,
    shadowColor: 0x0b111c,
    rimPower: 2.1,
    rimStrength: 1.4,
    keyStrength: 1.15,
    fillStrength: 0.25,
  });

  const siliconeMat = createChiaroscuroMaterial({
    color: 0xb8ecf2,
    rimColor: 0xffffff,
    shadowColor: 0x091a20,
    rimPower: 1.9,
    rimStrength: 1.25,
  });

  const chromeMat = createChiaroscuroMaterial({
    color: 0x9aa8bf,
    rimColor: 0xffffff,
    shadowColor: 0x10141c,
    rimPower: 1.6,
    rimStrength: 1.4,
  });

  const grillMat = new THREE.MeshBasicMaterial({ color: 0x06080d });

  // Sleek, accurately proportioned ergonomic earbud chamber
  const headGeo = new THREE.SphereGeometry(0.35, 32, 24);
  const pos = headGeo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const towardEar = x * (-side);
    if (towardEar > 0) {
      x *= isPro ? 1.32 : 1.24;
      y *= 1.0 - towardEar * 0.36;
      z *= 0.86 - towardEar * 0.22;
    } else {
      x *= 0.92;
      z *= 0.88;
      y *= 1.02;
    }
    pos.setXYZ(i, x, y, z);
  }
  headGeo.computeVertexNormals();
  pod.add(new THREE.Mesh(headGeo, porcelainMat));

  // Tapered Apple stem emerging cleanly from outer-bottom of chamber
  const stemLen = isPro ? 0.92 : 1.32;
  const stemCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(side * 0.14, -0.08, 0.0),
    new THREE.Vector3(side * 0.21, -stemLen * 0.45, 0.04),
    new THREE.Vector3(side * 0.27, -stemLen, 0.07),
  ]);
  const stemR = isPro ? 0.082 : 0.078;
  pod.add(new THREE.Mesh(new THREE.TubeGeometry(stemCurve, 22, stemR, 16, false), porcelainMat));

  // Metallic bottom charging contact tip
  const cap = new THREE.Mesh(new THREE.SphereGeometry(stemR, 14, 14), chromeMat);
  cap.position.set(side * 0.27, -stemLen, 0.07);
  pod.add(cap);

  // Dark acoustic mesh vent on top/front face
  const vent = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.13, 6, 10), grillMat);
  vent.position.set(side * 0.02, 0.11, 0.30);
  vent.rotation.z = side * 0.28;
  pod.add(vent);

  // Silicone ear tip for AirPods Pro 3
  if (isPro) {
    const tipProfile = [
      new THREE.Vector2(0.07, 0.0),
      new THREE.Vector2(0.21, 0.03),
      new THREE.Vector2(0.25, 0.14),
      new THREE.Vector2(0.19, 0.27),
      new THREE.Vector2(0.11, 0.32),
    ];
    const tipGeo = new THREE.LatheGeometry(tipProfile, 26);
    tipGeo.rotateZ(side * (Math.PI / 2 - 0.18));
    const tip = new THREE.Mesh(tipGeo, siliconeMat);
    tip.position.set(-side * 0.36, -0.02, 0.0);
    pod.add(tip);
  }

  return pod;
}

/* ------------------------------------------------------------------ */
/*  3. Diorama 1: Walkthrough 3D Coach Bus (Pullman) Interior         */
/*     Enter through the front -> aisle -> close-up on the 2 LEFT     */
/*     seats -> exit out the rear straight onto the road to McDonald's*/
/* ------------------------------------------------------------------ */

export function buildBusDiorama() {
  const group = new THREE.Group();

  const bodyMat = createChiaroscuroMaterial({
    color: 0x3b6396,
    rimColor: 0xbce6ff,
    shadowColor: 0x050a14,
    rimPower: 1.9,
    rimStrength: 1.35,
    keyStrength: 1.15,
    fillStrength: 0.3,
    doubleSided: true,
  });

  const interiorShellMat = createChiaroscuroMaterial({
    color: 0x15253d,
    rimColor: 0x5c8ec2,
    shadowColor: 0x020408,
    rimPower: 2.3,
    rimStrength: 0.85,
    keyStrength: 0.55,
    fillStrength: 0.14,
    doubleSided: true,
  });

  const trimMat = createChiaroscuroMaterial({
    color: 0x8aaad1,
    rimColor: 0xffffff,
    shadowColor: 0x0c1522,
    rimPower: 1.75,
    rimStrength: 1.35,
    keyStrength: 1.2,
  });

  const seatCoolMat = createChiaroscuroMaterial({
    color: 0x2a4569,
    rimColor: 0x8cc8f5,
    shadowColor: 0x04080f,
    rimPower: 1.85,
    rimStrength: 1.25,
    keyStrength: 1.05,
  });

  const lucaSeatMat = createChiaroscuroMaterial({
    color: 0x4b74b0,
    rimColor: 0xffe4a8,
    shadowColor: 0x081020,
    rimPower: 1.75,
    rimStrength: 1.5,
    keyStrength: 1.25,
  });

  const gaiaSeatMat = createChiaroscuroMaterial({
    color: 0xc9496e,
    rimColor: 0xffe2b0,
    shadowColor: 0x1a060e,
    rimPower: 1.7,
    rimStrength: 1.55,
    keyStrength: 1.28,
  });

  const tireMat = createChiaroscuroMaterial({
    color: 0x262e3a,
    rimColor: 0x95adc9,
    shadowColor: 0x030406,
    rimPower: 1.8,
    rimStrength: 1.2,
  });

  const floorY = -1.65;
  const roofY = 3.45;
  const halfW = 3.0;
  const halfL = 12.5; // Front = +12.5 (faces incoming camera), Rear = -12.5 (opens onto road)

  // --- 1) Floor Deck + Subtle Illuminated Center Aisle Guide Strips ---
  const floor = new THREE.Mesh(new THREE.BoxGeometry(halfW * 2 - 0.1, 0.12, halfL * 2), interiorShellMat);
  floor.position.set(0, floorY - 0.06, 0);
  group.add(floor);

  const aisleStripMat = new THREE.MeshBasicMaterial({ color: 0xffd97d, transparent: true, opacity: 0.55 });
  [-0.72, 0.72].forEach((x) => {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.02, halfL * 2 - 2.4), aisleStripMat);
    strip.position.set(x, floorY + 0.015, -0.4);
    group.add(strip);
  });

  // --- 2) Roof Slab + Curved Aerodynamic Roof AC Pod ---
  const roof = new THREE.Mesh(new THREE.BoxGeometry(halfW * 2, 0.14, halfL * 2 - 1.4), interiorShellMat);
  roof.position.set(0, roofY, -0.5);
  group.add(roof);

  const acShape = createRoundedRectShape(3.2, 0.34, 0.12);
  const acGeo = new THREE.ExtrudeGeometry(acShape, {
    depth: 5.4,
    bevelEnabled: true,
    bevelSegments: 2,
    bevelSize: 0.06,
    bevelThickness: 0.06,
  });
  acGeo.center();
  const acPod = new THREE.Mesh(acGeo, trimMat);
  acPod.position.set(0, roofY + 0.28, -1.0);
  group.add(acPod);

  // --- 3) Left & Right Side Lower Panels + Window Pillars + Golden Coach Stripe ---
  [-1, 1].forEach((side) => {
    const xWall = side * halfW;

    // Lower fuselage side panel (on right side, leave open middle exit doorway between z = +1.4 and z = -2.2!)
    if (side === -1) {
      const lowerSide = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.95, halfL * 2 - 0.4), bodyMat);
      lowerSide.position.set(xWall, floorY + 0.98, 0);
      group.add(lowerSide);

      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(0.03, 0.09, halfL * 2 - 0.8),
        new THREE.MeshBasicMaterial({ color: 0xffd166 })
      );
      stripe.position.set(xWall - 0.09, floorY + 1.42, 0);
      group.add(stripe);
    } else {
      // Right side split around the authentic mid-bus exit doorway
      const frontSegLen = halfL - 1.4;
      const frontSeg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.95, frontSegLen), bodyMat);
      frontSeg.position.set(xWall, floorY + 0.98, 1.4 + frontSegLen / 2);
      group.add(frontSeg);

      const rearSegLen = halfL - 2.2;
      const rearSeg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.95, rearSegLen), bodyMat);
      rearSeg.position.set(xWall, floorY + 0.98, -2.2 - rearSegLen / 2);
      group.add(rearSeg);

      const stripeFront = new THREE.Mesh(
        new THREE.BoxGeometry(0.03, 0.09, frontSegLen - 0.4),
        new THREE.MeshBasicMaterial({ color: 0xffd166 })
      );
      stripeFront.position.set(xWall + 0.09, floorY + 1.42, 1.4 + frontSegLen / 2);
      group.add(stripeFront);

      const stripeRear = new THREE.Mesh(
        new THREE.BoxGeometry(0.03, 0.09, rearSegLen - 0.4),
        new THREE.MeshBasicMaterial({ color: 0xffd166 })
      );
      stripeRear.position.set(xWall + 0.09, floorY + 1.42, -2.2 - rearSegLen / 2);
      group.add(stripeRear);
    }

    // Window sill rail & top header beam
    const topRail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.28, halfL * 2 - 1.0), trimMat);
    topRail.position.set(xWall, roofY - 0.16, -0.4);
    group.add(topRail);

    // Panoramic window mullions (pillars connecting sill to roof)
    const pillarZs = [10.4, 6.2, 1.8, -2.4, -6.8, -11.8];
    pillarZs.forEach((pz) => {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.16, roofY - (floorY + 1.9), 0.18), trimMat);
      pillar.position.set(xWall, (roofY + floorY + 1.9) * 0.5, pz);
      group.add(pillar);
    });

    // Interior overhead luggage rack + chrome grab handrail running along cabin ceiling
    const rack = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.07, halfL * 2 - 4.2), interiorShellMat);
    rack.position.set(side * (halfW - 0.62), roofY - 0.85, -1.0);
    group.add(rack);

    const grabRail = new THREE.Mesh(
      new THREE.CylinderGeometry(0.03, 0.03, halfL * 2 - 4.4, 10),
      trimMat
    );
    grabRail.rotation.x = Math.PI / 2;
    grabRail.position.set(side * (halfW - 1.15), roofY - 0.88, -1.0);
    group.add(grabRail);
  });

  // --- 4) Front Face (z = +12.5): Open Panoramic Windshield Frame + Headlights + Mirrors ---
  // Lower front bumper / nose panel (well below camera entry height so zero clipping!)
  const frontNose = new THREE.Mesh(new THREE.BoxGeometry(halfW * 2, 1.9, 0.28), bodyMat);
  frontNose.position.set(0, floorY + 0.95, halfL);
  group.add(frontNose);

  // Sloped front A-pillars framing the open panoramic windshield
  [-1, 1].forEach((side) => {
    const aCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * (halfW - 0.05), floorY + 1.88, halfL),
      new THREE.Vector3(side * (halfW - 0.05), roofY - 0.12, halfL - 1.15),
    ]);
    group.add(new THREE.Mesh(new THREE.TubeGeometry(aCurve, 10, 0.11, 8, false), trimMat));

    // Sculpted side wing mirrors extending cleanly from front corners
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.72, 8), trimMat);
    arm.rotation.z = Math.PI / 2;
    arm.position.set(side * (halfW + 0.34), 1.85, halfL + 0.15);
    group.add(arm);

    const mirrorHead = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.68, 0.24), trimMat);
    mirrorHead.position.set(side * (halfW + 0.68), 1.62, halfL + 0.28);
    group.add(mirrorHead);

    // Twin warm glowing headlights + soft headlight cones on the road ahead
    const hl = new THREE.Mesh(
      new THREE.BoxGeometry(0.68, 0.28, 0.14),
      new THREE.MeshBasicMaterial({ color: 0xfff3cc })
    );
    hl.position.set(side * 2.15, floorY + 0.72, halfL + 0.16);
    group.add(hl);

    const beam = new THREE.Mesh(
      new THREE.ConeGeometry(1.4, 6.2, 16, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xffe8a8,
        transparent: true,
        opacity: 0.09,
        side: THREE.DoubleSide,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      })
    );
    beam.rotation.x = Math.PI / 2 + 0.12;
    beam.position.set(side * 2.15, floorY + 0.38, halfL + 3.2);
    group.add(beam);

    // Angled windshield wipers along the bottom windshield sill
    const wiper = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.045, 0.04), trimMat);
    wiper.position.set(side * 1.15, floorY + 2.02, halfL + 0.08);
    wiper.rotation.z = side * 0.14;
    group.add(wiper);
  });

  // Top front windshield header + warm amber LED route destination bar
  const frontHeader = new THREE.Mesh(new THREE.BoxGeometry(halfW * 2, 0.36, 0.24), bodyMat);
  frontHeader.position.set(0, roofY - 0.18, halfL - 1.15);
  group.add(frontHeader);

  const routeLed = new THREE.Mesh(
    new THREE.BoxGeometry(3.2, 0.22, 0.06),
    new THREE.MeshBasicMaterial({ color: 0xffc857 })
  );
  routeLed.position.set(0, roofY - 0.18, halfL - 1.0);
  group.add(routeLed);

  // --- 5) Rear Face (z = -12.5): Open Rear Exit Archway + Ruby Taillights ---
  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(halfW * 2, 0.92, 0.26), bodyMat);
  rearBumper.position.set(0, floorY + 0.46, -halfL);
  group.add(rearBumper);

  const rearHeader = new THREE.Mesh(new THREE.BoxGeometry(halfW * 2, 0.38, 0.26), bodyMat);
  rearHeader.position.set(0, roofY - 0.19, -halfL);
  group.add(rearHeader);

  [-1, 1].forEach((side) => {
    const rearPost = new THREE.Mesh(new THREE.BoxGeometry(0.45, roofY - floorY, 0.26), bodyMat);
    rearPost.position.set(side * (halfW - 0.22), (roofY + floorY) * 0.5, -halfL);
    group.add(rearPost);

    const tl = new THREE.Mesh(
      new THREE.BoxGeometry(0.65, 0.26, 0.12),
      new THREE.MeshBasicMaterial({ color: 0xff4d6d })
    );
    tl.position.set(side * 2.15, floorY + 0.55, -halfL - 0.15);
    group.add(tl);
  });

  // --- 6) Four Exterior Coach Wheels (Spoked rims that rotate gently) ---
  const wheels = [];
  [
    [halfW - 0.06, floorY - 0.08, 7.6],
    [-halfW + 0.06, floorY - 0.08, 7.6],
    [halfW - 0.06, floorY - 0.08, -7.4],
    [-halfW + 0.06, floorY - 0.08, -7.4],
  ].forEach(([wx, wy, wz]) => {
    const wGroup = new THREE.Group();
    wGroup.position.set(wx, wy, wz);

    const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.76, 0.76, 0.46, 24), tireMat);
    tire.rotation.z = Math.PI / 2;
    wGroup.add(tire);

    const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.44, 0.44, 0.49, 16), trimMat);
    rim.rotation.z = Math.PI / 2;
    wGroup.add(rim);

    for (let k = 0; k < 5; k++) {
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.72, 0.06), bodyMat);
      spoke.rotation.x = (k / 5) * Math.PI;
      wGroup.add(spoke);
    }

    group.add(wGroup);
    wheels.push(wGroup);
  });

  // --- 7) Interior Driver Cockpit (Front-Left at z = +9.8) ---
  const cockpit = new THREE.Group();
  cockpit.position.set(-1.75, floorY, 9.8);

  const dash = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.05, 0.85), trimMat);
  dash.position.set(0, 0.72, 1.25);
  cockpit.add(dash);

  // Steering column & tilted wheel
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 1.15, 10), trimMat);
  col.position.set(0.05, 1.05, 0.72);
  col.rotation.x = -0.58;
  cockpit.add(col);

  const wheelRim = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.05, 10, 28), trimMat);
  wheelRim.position.set(0.05, 1.52, 0.36);
  wheelRim.rotation.x = 0.95;
  cockpit.add(wheelRim);

  group.add(cockpit);

  // --- 8) Sculpted 3D Coach Seats Helper (Cushion + Contoured Backrest + Headrest + Armrests!) ---
  function buildCoachSeat(x, z, mat) {
    const s = new THREE.Group();
    s.position.set(x, floorY, z);

    // Tubular pedestal leg
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.68, 10), trimMat);
    leg.position.set(0, 0.34, 0);
    s.add(leg);

    // Sculpted rounded seat cushion
    const cushShape = createRoundedRectShape(0.88, 0.82, 0.16);
    const cushGeo = new THREE.ExtrudeGeometry(cushShape, {
      depth: 0.18,
      bevelEnabled: true,
      bevelSegments: 3,
      bevelSize: 0.04,
      bevelThickness: 0.04,
    });
    cushGeo.center();
    const cushion = new THREE.Mesh(cushGeo, mat);
    cushion.rotation.x = Math.PI / 2;
    cushion.position.set(0, 0.74, 0.08);
    s.add(cushion);

    // Contoured reclined backrest
    const backShape = createRoundedRectShape(0.86, 1.48, 0.22);
    const backGeo = new THREE.ExtrudeGeometry(backShape, {
      depth: 0.16,
      bevelEnabled: true,
      bevelSegments: 4,
      bevelSize: 0.05,
      bevelThickness: 0.05,
    });
    backGeo.center();
    const back = new THREE.Mesh(backGeo, mat);
    back.position.set(0, 1.54, -0.34);
    back.rotation.x = -0.15;
    s.add(back);

    // Soft sculpted headrest pillow bolster at top of backrest
    const headPillow = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.44, 6, 12), trimMat);
    headPillow.rotation.z = Math.PI / 2;
    headPillow.position.set(0, 2.24, -0.35);
    s.add(headPillow);

    // Side armrests
    [-0.46, 0.46].forEach((ax) => {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 0.66), trimMat);
      arm.position.set(ax, 1.12, 0.02);
      s.add(arm);
    });

    return s;
  }

  // Regular cool-blue passenger seat rows (both sides, leaving open mid-right doorway for unobstructed camera!)
  const regularLeftZs = [5.2, -5.6, -9.4];
  const regularRightZs = [8.6, 5.2, -5.6, -9.4];

  regularLeftZs.forEach((rz) => {
    group.add(buildCoachSeat(-2.3, rz, seatCoolMat));
    group.add(buildCoachSeat(-1.26, rz, seatCoolMat));
  });
  regularRightZs.forEach((rz) => {
    group.add(buildCoachSeat(1.26, rz, seatCoolMat));
    group.add(buildCoachSeat(2.3, rz, seatCoolMat));
  });

  // --- 9) THE HERO PAIR: The Two Seats on the LEFT at Mid-Bus (z = -0.8) ---
  // Left window seat = Luca (warm indigo-gold) with realistic-scale miniature AirPods on the armrest!
  // Left aisle seat = Gaia ("il posto accanto a me", warm inviting rose-gold!)
  const heroZ = -0.8;
  const lucaSeat = buildCoachSeat(-2.3, heroZ, lucaSeatMat);
  const gaiaSeat = buildCoachSeat(-1.26, heroZ, gaiaSeatMat);
  group.add(lucaSeat, gaiaSeat);

  // Subtle realistic-scale pair of AirPods resting on Luca's window seat cushion
  const miniPods = new THREE.Group();
  miniPods.position.set(-2.3, floorY + 1.04, heroZ + 0.14);
  const pL = buildSculptedAirPod(1, false);
  pL.position.set(-0.18, 0.06, 0.02);
  pL.rotation.set(0.35, 0.45, -0.2);
  pL.scale.setScalar(0.36);
  const pR = buildSculptedAirPod(-1, false);
  pR.position.set(0.18, 0.04, 0.04);
  pR.rotation.set(0.35, -0.4, 0.22);
  pR.scale.setScalar(0.36);
  miniPods.add(pL, pR);
  group.add(miniPods);

  // Subtle warm overhead reading light glowing softly down onto your two seats!
  const readingLamp = new THREE.Mesh(
    new THREE.CylinderGeometry(0.14, 0.18, 0.06, 16),
    new THREE.MeshBasicMaterial({ color: 0xffe9b0 })
  );
  readingLamp.position.set(-1.78, roofY - 0.12, heroZ + 0.1);
  group.add(readingLamp);

  const lightCone = new THREE.Mesh(
    new THREE.ConeGeometry(1.45, 4.4, 24, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xffd999,
      transparent: true,
      opacity: 0.085,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
  lightCone.position.set(-1.78, roofY - 2.35, heroZ + 0.1);
  group.add(lightCone);

  function updateBus(time, dt) {
    // Gentle rolling wheels + subtle living reading-light warmth
    for (const w of wheels) {
      w.rotation.x -= dt * 1.8;
    }
    lightCone.material.opacity = 0.072 + 0.022 * Math.sin(time * 1.6);
  }

  return { group, updateBus };
}

/* ------------------------------------------------------------------ */
/*  4. Minimal Perspective Night Road & Streetlamps (Bus -> McDonald's)*/
/*     Clean real-world geometry — ZERO rainbow arches or noodles!    */
/* ------------------------------------------------------------------ */

export function buildRoadTransition(zFrom, zTo) {
  const group = new THREE.Group();
  const len = Math.abs(zTo - zFrom);
  const roadY = -1.65;

  // Crisp parallel road edge curbs
  const curbMat = new THREE.MeshBasicMaterial({ color: 0x5677a6, transparent: true, opacity: 0.52 });
  [-2.65, 2.65].forEach((x) => {
    const curb = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.02, len), curbMat);
    curb.position.set(x, roadY, (zFrom + zTo) * 0.5);
    group.add(curb);
  });

  // Rhythmic dashed center highway markings
  const dashMat = new THREE.MeshBasicMaterial({ color: 0xffd166, transparent: true, opacity: 0.68 });
  const dashCount = 10;
  for (let i = 0; i < dashCount; i++) {
    const f = (i + 0.5) / dashCount;
    const z = zFrom - f * len;
    const dash = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.02, 1.35), dashMat);
    dash.position.set(0, roadY + 0.01, z);
    group.add(dash);
  }

  // Slender architectural streetlamp poles alternating cleanly along the avenue
  const poleMat = createChiaroscuroMaterial({
    color: 0x4b6282,
    rimColor: 0xb8d8ff,
    shadowColor: 0x05080f,
    rimPower: 1.9,
    rimStrength: 1.15,
  });

  const lampCount = 4;
  for (let i = 0; i < lampCount; i++) {
    const f = (i + 0.6) / (lampCount + 0.2);
    const z = zFrom - f * len;
    const side = i % 2 === 0 ? -1 : 1;

    const poleCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 3.15, roadY, z),
      new THREE.Vector3(side * 3.15, roadY + 3.4, z),
      new THREE.Vector3(side * 2.95, roadY + 4.1, z),
      new THREE.Vector3(side * 2.15, roadY + 4.18, z),
    ]);
    group.add(new THREE.Mesh(new THREE.TubeGeometry(poleCurve, 20, 0.045, 8, false), poleMat));

    // Warm sodium-amber lamp fixture
    const lamp = new THREE.Mesh(
      new THREE.BoxGeometry(0.36, 0.09, 0.16),
      new THREE.MeshBasicMaterial({ color: 0xffe299 })
    );
    lamp.position.set(side * 2.08, roadY + 4.14, z);
    group.add(lamp);
  }

  return { group };
}

/* ------------------------------------------------------------------ */
/*  5. Diorama 2: Iconic McDonald's Sign Pylon + Fries & 2 Drinks     */
/*     Grounded, recognizable, storytelling-first — ZERO sci-fi rings!*/
/* ------------------------------------------------------------------ */

export function buildMcDonaldsDiorama() {
  const group = new THREE.Group();

  const liquidGoldMat = createChiaroscuroMaterial({
    color: 0xf2ad00,
    rimColor: 0xfff4b8,
    shadowColor: 0x241100,
    rimPower: 1.8,
    rimStrength: 1.45,
    keyStrength: 1.15,
  });

  const crimsonMat = createChiaroscuroMaterial({
    color: 0xd92638,
    rimColor: 0xffa6b0,
    shadowColor: 0x1a0306,
    rimPower: 1.9,
    rimStrength: 1.35,
    keyStrength: 1.1,
  });

  const steelMat = createChiaroscuroMaterial({
    color: 0x5c7191,
    rimColor: 0xcfe4ff,
    shadowColor: 0x090d14,
    rimPower: 1.9,
    rimStrength: 1.2,
  });

  const cupMat = createChiaroscuroMaterial({
    color: 0xdce6f2,
    rimColor: 0xffffff,
    shadowColor: 0x101622,
    rimPower: 1.9,
    rimStrength: 1.3,
  });

  // --- LEFT-CENTER: Classic Roadside McDonald's Pylon Sign ---
  const signGroup = new THREE.Group();
  signGroup.position.set(-1.35, -1.65, -1.6);
  signGroup.rotation.y = 0.2;

  // Slender architectural steel pylon pole
  const pylon = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 5.2, 14), steelMat);
  pylon.position.set(0, 2.6, -0.15);
  signGroup.add(pylon);

  // Clean rounded crimson signboard frame behind the Golden Arches
  const boardShape = createRoundedRectShape(4.4, 3.65, 0.42);
  const boardGeo = new THREE.ExtrudeGeometry(boardShape, {
    depth: 0.24,
    bevelEnabled: true,
    bevelSegments: 4,
    bevelSize: 0.05,
    bevelThickness: 0.05,
  });
  boardGeo.center();
  const board = new THREE.Mesh(boardGeo, crimsonMat);
  board.position.set(0, 4.15, -0.2);
  signGroup.add(board);

  // Iconic sculpted 3D Golden Arches ("M") mounted cleanly on front of signboard
  function buildGoldenArch(xCenter, halfW, height) {
    const pts = [];
    const segs = 36;
    for (let i = 0; i <= segs; i++) {
      const s = (i / segs) * 2 - 1;
      const x = xCenter + s * halfW;
      const y = height * (1 - Math.pow(Math.abs(s), 2.15));
      pts.push(new THREE.Vector3(x, y, 0.06));
    }
    return new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, 0.18, 14, false),
      liquidGoldMat
    );
  }
  const mGroup = new THREE.Group();
  mGroup.position.set(0, 2.85, 0.08);
  mGroup.add(buildGoldenArch(-0.82, 0.84, 2.55));
  mGroup.add(buildGoldenArch(0.82, 0.84, 2.55));
  signGroup.add(mGroup);

  group.add(signGroup);

  // --- RIGHT FOREGROUND: Cozy First-Date Table with Iconic Fries + Two Drinks! ---
  const tableGroup = new THREE.Group();
  tableGroup.position.set(2.35, -0.55, 0.65);
  tableGroup.rotation.y = -0.28;

  // Clean round diner tabletop & slim pedestal
  const tableTop = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.22, 0.11, 36), steelMat);
  tableTop.position.y = -0.05;
  tableGroup.add(tableTop);

  const tableLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 1.15, 14), steelMat);
  tableLeg.position.y = -0.65;
  tableGroup.add(tableLeg);

  // 1) Iconic Sculpted Red McDonald's French Fries Box!
  const friesGroup = new THREE.Group();
  friesGroup.position.set(-0.88, 0.02, 0.18);
  friesGroup.rotation.y = 0.22;

  // Tapered flared fries carton via extruded scalloped shape
  const boxShape = new THREE.Shape();
  boxShape.moveTo(-0.42, 0.0);
  boxShape.lineTo(0.42, 0.0);
  boxShape.lineTo(0.62, 1.15);
  // Iconic curved scoop dip along the front top lip!
  boxShape.quadraticCurveTo(0.0, 0.82, -0.62, 1.15);
  boxShape.closePath();

  const cartonGeo = new THREE.ExtrudeGeometry(boxShape, {
    depth: 0.44,
    bevelEnabled: true,
    bevelSegments: 3,
    bevelSize: 0.03,
    bevelThickness: 0.03,
  });
  cartonGeo.translate(0, 0, -0.22);
  friesGroup.add(new THREE.Mesh(cartonGeo, crimsonMat));

  // Crisp golden mini-M accent on front of fries box
  const miniM = mGroup.clone();
  miniM.scale.setScalar(0.17);
  miniM.position.set(0, 0.25, 0.25);
  friesGroup.add(miniM);

  // 13 Individual golden sculpted French Fries peeking organically out of the box!
  const frySpecs = [
    [-0.36, 1.38, -0.04, 0.18, 0.08],
    [-0.24, 1.56, 0.06, 0.10, -0.06],
    [-0.12, 1.68, -0.05, 0.05, 0.05],
    [0.0, 1.72, 0.03, 0.0, -0.04],
    [0.13, 1.65, -0.04, -0.06, 0.06],
    [0.25, 1.54, 0.05, -0.12, -0.05],
    [0.37, 1.38, -0.03, -0.20, 0.07],
    [-0.29, 1.48, -0.12, 0.14, -0.1],
    [-0.08, 1.62, -0.13, 0.03, -0.08],
    [0.10, 1.60, -0.12, -0.04, -0.09],
    [0.29, 1.46, -0.11, -0.15, -0.08],
    [-0.16, 1.44, 0.12, 0.08, 0.12],
    [0.17, 1.45, 0.12, -0.09, 0.11],
  ];
  frySpecs.forEach(([fx, fh, fz, rz, rx]) => {
    const fry = new THREE.Mesh(new THREE.BoxGeometry(0.11, fh, 0.10), liquidGoldMat);
    fry.position.set(fx, fh * 0.5 + 0.12, fz);
    fry.rotation.set(rx, 0, rz);
    friesGroup.add(fry);
  });

  // 3 Delicate hairline rising warmth curls above the hot fries (subtle, clean, meaningful!)
  const steamRibbons = [];
  [-0.22, 0.02, 0.24].forEach((sx, idx) => {
    const pts = [];
    for (let i = 0; i <= 16; i++) {
      const f = i / 16;
      pts.push(new THREE.Vector3(sx + Math.sin(f * Math.PI * 2 + idx) * 0.09, 1.92 + f * 0.85, 0));
    }
    const r = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 18, 0.014, 6, false),
      new THREE.MeshBasicMaterial({ color: 0xffe8b0, transparent: true, opacity: 0.42 })
    );
    r.userData.phase = idx * 1.6;
    friesGroup.add(r);
    steamRibbons.push(r);
  });

  tableGroup.add(friesGroup);

  // 2) Two Diner Drink Cups with Domed Lids & Angled Straws (for Luca & Gaia!)
  function buildDrinkCup(x, z, strawTilt, bandCol) {
    const cup = new THREE.Group();
    cup.position.set(x, 0.02, z);

    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.25, 1.24, 24), cupMat);
    body.position.y = 0.62;
    cup.add(body);

    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.325, 0.295, 0.26, 24),
      createChiaroscuroMaterial({
        color: bandCol,
        rimColor: 0xfff0d4,
        shadowColor: 0x14060a,
        rimPower: 1.8,
        rimStrength: 1.2,
      })
    );
    band.position.y = 0.68;
    cup.add(band);

    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.39, 0.39, 0.08, 24), cupMat);
    lid.position.y = 1.26;
    cup.add(lid);

    // Classic angled drinking straw
    const strawCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 1.25, 0),
      new THREE.Vector3(0, 1.72, 0),
      new THREE.Vector3(strawTilt * 0.34, 1.92, 0.04),
    ]);
    cup.add(
      new THREE.Mesh(
        new THREE.TubeGeometry(strawCurve, 14, 0.032, 8, false),
        new THREE.MeshBasicMaterial({ color: 0xffd166 })
      )
    );
    return cup;
  }

  tableGroup.add(buildDrinkCup(0.32, -0.32, -1, 0xd92638));
  tableGroup.add(buildDrinkCup(1.24, 0.26, 1, 0x3b82b8));

  group.add(tableGroup);

  function updateMc(time) {
    // Subtle warm breeze sway on the 3 hairline steam curls above the fries
    for (const r of steamRibbons) {
      r.position.y = Math.sin(time * 1.4 + r.userData.phase) * 0.06;
      r.material.opacity = 0.22 + 0.28 * (0.5 + 0.5 * Math.sin(time * 1.8 + r.userData.phase));
    }
    // Very subtle showcase breathing on the tabletop
    tableGroup.rotation.y = -0.28 + Math.sin(time * 0.45) * 0.08;
  }

  return { group, updateMc };
}

/* ------------------------------------------------------------------ */
/*  6. Diorama 3: Gaudí's Sagrada Família — Master Architectural 3D   */
/*     Nativity Facade: 3 Catenary Portals, Crocketed Gables, Cypress */
/*     Tree of Life, 4 Perforated Bell Towers + Bridge, Central Tower */
/*     of Jesus Christ with 4-Armed Cross & Tower of the Virgin Mary  */
/* ------------------------------------------------------------------ */

export function buildSagradaFamilia() {
  const group = new THREE.Group();

  // Warm Montjuïc honey-sandstone (primary illuminated stonework)
  const stoneMat = createChiaroscuroMaterial({
    color: 0xd4a46a,
    rimColor: 0xfff0cc,
    shadowColor: 0x120902,
    rimPower: 1.9,
    rimStrength: 1.45,
    keyStrength: 1.15,
    fillStrength: 0.28,
  });

  // Deeper recessed sandstone for inner tower cores, nave & deep portal shadows
  const coreStoneMat = createChiaroscuroMaterial({
    color: 0x422d19,
    rimColor: 0xa67c4e,
    shadowColor: 0x060301,
    rimPower: 2.3,
    rimStrength: 0.72,
    keyStrength: 0.55,
  });

  // Sculpted stone ribs & filigree highlights
  const ribStoneMat = createChiaroscuroMaterial({
    color: 0xe6be8a,
    rimColor: 0xffffff,
    shadowColor: 0x1c1005,
    rimPower: 1.7,
    rimStrength: 1.5,
    keyStrength: 1.25,
  });

  const goldAccentMat = createChiaroscuroMaterial({
    color: 0xf5c451,
    rimColor: 0xfff9db,
    shadowColor: 0x261702,
    rimPower: 1.55,
    rimStrength: 1.6,
    keyStrength: 1.25,
  });

  const cypressMat = createChiaroscuroMaterial({
    color: 0x2d8a68,
    rimColor: 0x9ef5d4,
    shadowColor: 0x05140e,
    rimPower: 1.85,
    rimStrength: 1.35,
  });

  const baseY = -3.4;

  // --- 1) Stepped Cathedral Entrance Plinth & Recessed Basilica Nave ---
  [
    { w: 11.4, h: 0.24, d: 5.2, y: baseY - 0.12 },
    { w: 10.6, h: 0.24, d: 4.5, y: baseY + 0.12 },
    { w: 9.8, h: 0.24, d: 3.9, y: baseY + 0.36 },
  ].forEach((step) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(step.w, step.h, step.d), coreStoneMat);
    m.position.set(0, step.y, -0.35);
    group.add(m);
  });

  // Recessed cathedral nave body & upper clerestory behind the Nativity facade (gives real 3D depth!)
  const naveLower = new THREE.Mesh(new THREE.BoxGeometry(8.6, 4.4, 3.6), coreStoneMat);
  naveLower.position.set(0, baseY + 2.55, -1.2);
  group.add(naveLower);

  const naveUpper = new THREE.Mesh(new THREE.BoxGeometry(5.6, 3.2, 4.0), coreStoneMat);
  naveUpper.position.set(0, baseY + 5.8, -1.9);
  group.add(naveUpper);

  // Subtle side flying-buttress ribs along the nave flanks
  [-4.45, 4.45].forEach((bx) => {
    [-0.8, -2.4].forEach((bz) => {
      const but = new THREE.Mesh(new THREE.BoxGeometry(0.45, 4.2, 0.45), stoneMat);
      but.position.set(bx, baseY + 2.5, bz);
      group.add(but);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.32, 1.05, 6), ribStoneMat);
      cap.position.set(bx, baseY + 5.1, bz);
      group.add(cap);
    });
  });

  // --- 2) Three Sculpted Pointed Catenary Portals & Crocketed Nativity Gables ---
  const portalSpecs = [
    { x: -2.62, w: 2.25, h: 4.15, z: 1.48, archH: 2.35 }, // Portal of Hope
    { x: 0.0, w: 3.05, h: 6.05, z: 1.72, archH: 3.15 },   // Central Portal of Charity
    { x: 2.62, w: 2.25, h: 4.15, z: 1.48, archH: 2.35 },  // Portal of Faith
  ];

  portalSpecs.forEach((p, idx) => {
    // Deep recessed sculpted triangular gable with pointed gothic portal opening
    const gShape = new THREE.Shape();
    gShape.moveTo(-p.w / 2, 0);
    gShape.lineTo(-p.w * 0.46, p.h * 0.34);
    gShape.lineTo(0, p.h);
    gShape.lineTo(p.w * 0.46, p.h * 0.34);
    gShape.lineTo(p.w / 2, 0);
    gShape.closePath();

    // Pointed catenary doorway cutout
    const hole = new THREE.Path();
    const pw = p.w * 0.32;
    const ph = p.archH;
    hole.moveTo(-pw, 0);
    hole.lineTo(-pw, ph * 0.56);
    hole.quadraticCurveTo(-pw * 0.55, ph * 0.94, 0, ph);
    hole.quadraticCurveTo(pw * 0.55, ph * 0.94, pw, ph * 0.56);
    hole.lineTo(pw, 0);
    hole.closePath();
    gShape.holes.push(hole);

    const gGeo = new THREE.ExtrudeGeometry(gShape, {
      depth: 0.62,
      bevelEnabled: true,
      bevelSegments: 2,
      bevelSize: 0.05,
      bevelThickness: 0.05,
    });
    const gableMesh = new THREE.Mesh(gGeo, stoneMat);
    gableMesh.position.set(p.x, baseY + 0.45, p.z - 0.62);
    group.add(gableMesh);

    // Crisp nested pointed stone archivolt moldings framing each doorway
    [1.0, 0.84].forEach((sc, rIdx) => {
      const aPts = [];
      const aw = pw * sc;
      const ah = ph * sc;
      for (let i = 0; i <= 20; i++) {
        const u = (i / 20) * 2 - 1; // -1..1
        const ax = p.x + u * aw;
        const ay = baseY + 0.45 + ah * (1 - Math.pow(Math.abs(u), 1.65));
        aPts.push(new THREE.Vector3(ax, ay, p.z + 0.04 - rIdx * 0.14));
      }
      group.add(
        new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(aPts), 28, rIdx === 0 ? 0.085 : 0.06, 8, false),
          ribStoneMat
        )
      );
    });

    // Sculpted Gothic crockets / stepped stone pinnacles climbing both gable slopes!
    const steps = idx === 1 ? 6 : 4;
    for (let s = 1; s <= steps; s++) {
      const f = s / (steps + 0.6);
      const gx = p.w * 0.46 * (1 - f);
      const gy = baseY + 0.45 + p.h * 0.34 + (p.h * 0.66) * f;
      [-1, 1].forEach((side) => {
        const crock = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.34, 5), ribStoneMat);
        crock.position.set(p.x + side * gx, gy + 0.12, p.z - 0.15);
        group.add(crock);
      });
    }

    // Flanking portal pinnacle finial on side gables
    if (idx !== 1) {
      const fin = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.85, 6), goldAccentMat);
      fin.position.set(p.x, baseY + 0.45 + p.h + 0.38, p.z - 0.25);
      group.add(fin);
    }
  });

  // Four monumental clustered columns dividing the three Nativity portals
  [-3.82, -1.48, 1.48, 3.82].forEach((cx, i) => {
    const ch = i === 1 || i === 2 ? 3.5 : 2.9;
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.23, ch, 12), ribStoneMat);
    col.position.set(cx, baseY + 0.45 + ch * 0.5, 1.62);
    group.add(col);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.18, 0.26, 10), goldAccentMat);
    cap.position.set(cx, baseY + 0.45 + ch + 0.12, 1.62);
    group.add(cap);
  });

  // --- 3) Iconic Cypress Tree of Life & Tau Cross atop the Central Charity Gable ---
  const cypressGroup = new THREE.Group();
  cypressGroup.position.set(0, baseY + 6.55, 1.52);
  const cProfile = [
    new THREE.Vector2(0.06, 0.0),
    new THREE.Vector2(0.32, 0.35),
    new THREE.Vector2(0.28, 0.95),
    new THREE.Vector2(0.18, 1.55),
    new THREE.Vector2(0.04, 1.95),
  ];
  cypressGroup.add(new THREE.Mesh(new THREE.LatheGeometry(cProfile, 12), cypressMat));
  // Golden Tau Cross at summit of Cypress
  const tauV = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.42, 0.08), goldAccentMat);
  tauV.position.y = 2.12;
  const tauH = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.08, 0.08), goldAccentMat);
  tauH.position.y = 2.3;
  cypressGroup.add(tauV, tauH);
  group.add(cypressGroup);

  // --- 4) Recessed Stained-Glass Rose Window with 3D Stone Gothic Tracery ---
  const glassUniforms = { uTime: { value: 0 } };
  const roseZ = 1.82;
  const roseY = baseY + 4.05;
  const roseR = 0.88;

  const roseWindow = new THREE.Mesh(
    new THREE.CircleGeometry(roseR, 40),
    new THREE.ShaderMaterial({
      uniforms: glassUniforms,
      transparent: true,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv * 2.0 - 1.0;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          float r = length(vUv);
          if (r > 1.0) discard;
          float a = atan(vUv.y, vUv.x);

          float petals = abs(sin(a * 6.0));
          float rings = abs(sin(r * 9.5));
          float lead = smoothstep(0.08, 0.18, petals) * smoothstep(0.1, 0.22, rings);

          vec3 colWarm = mix(vec3(1.0, 0.34, 0.44), vec3(1.0, 0.84, 0.34), 0.5 + 0.5 * sin(a * 2.0 + r * 3.0));
          vec3 colCool = mix(vec3(0.16, 0.92, 0.82), vec3(0.45, 0.48, 1.0), 0.5 + 0.5 * cos(a * 3.0));
          vec3 glass = mix(colWarm, colCool, smoothstep(-0.6, 0.6, vUv.x));

          float shimmer = 0.90 + 0.10 * sin(uTime * 0.9 + r * 4.0);
          float glow = (1.0 - r * 0.24) * (0.28 + 0.72 * lead) * shimmer;
          gl_FragColor = vec4(glass * glow, 0.96);
        }
      `,
    })
  );
  roseWindow.position.set(0, roseY, roseZ);
  group.add(roseWindow);

  // Carved 3D stone tracery ring + 6 delicate radial spokes over the rose window
  const roseRing = new THREE.Mesh(new THREE.TorusGeometry(roseR + 0.03, 0.07, 10, 36), ribStoneMat);
  roseRing.position.set(0, roseY, roseZ + 0.02);
  group.add(roseRing);

  for (let k = 0; k < 6; k++) {
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(roseR * 1.96, 0.035, 0.04), ribStoneMat);
    spoke.position.set(0, roseY, roseZ + 0.025);
    spoke.rotation.z = (k / 6) * Math.PI;
    group.add(spoke);
  }

  // --- 5) Authentic Perforated Gaudí Parabolic Bell Towers ---
  // Dark recessed inner core + 8 tapered vertical stone ribs + rhythmic horizontal louver bands!
  function buildGaudiTower({
    x,
    z,
    height,
    baseR,
    topR,
    ribs = 8,
    bands = 12,
    pinnacleCol = 0xffd166,
    crownType = "nativity", // "nativity" | "jesus" | "mary"
  }) {
    const tGroup = new THREE.Group();
    tGroup.position.set(x, baseY + 0.4, z);

    // Square-to-octagonal solid plinth base (bottom 22% of tower)
    const plinthH = height * 0.22;
    const plinth = new THREE.Mesh(
      new THREE.CylinderGeometry(baseR * 0.98, baseR * 1.14, plinthH, 8),
      stoneMat
    );
    plinth.position.y = plinthH * 0.5;
    tGroup.add(plinth);

    // Shadowy recessed inner belfry shaft so gaps between ribs & louvers read as dark stone openings!
    const coreProfile = [];
    for (let i = 0; i <= 18; i++) {
      const f = i / 18;
      const r = THREE.MathUtils.lerp(baseR * 0.78, topR * 0.72, Math.pow(f, 0.76));
      coreProfile.push(new THREE.Vector2(r, plinthH * 0.85 + f * (height - plinthH * 0.85)));
    }
    tGroup.add(new THREE.Mesh(new THREE.LatheGeometry(coreProfile, 12), coreStoneMat));

    // Tapered vertical stone masonry ribs climbing the parabolic curve
    for (let k = 0; k < ribs; k++) {
      const a = (k / ribs) * Math.PI * 2;
      const pts = [];
      for (let s = 0; s <= 16; s++) {
        const f = s / 16;
        const y = plinthH * 0.8 + f * (height - plinthH * 0.8);
        const r = THREE.MathUtils.lerp(baseR * 0.96, topR * 0.96, Math.pow(f, 0.76));
        pts.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
      }
      tGroup.add(
        new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 20, crownType === "jesus" ? 0.055 : 0.042, 6, false),
          ribStoneMat
        )
      );
    }

    // Rhythmic horizontal louver bands (creates iconic perforated Sagrada Família stonework!)
    for (let b = 0; b < bands; b++) {
      const f = (b + 0.5) / bands;
      const y = plinthH + f * (height - plinthH);
      const r = THREE.MathUtils.lerp(baseR * 0.94, topR * 0.95, Math.pow(f, 0.76));
      const isGallery = b === bands - 1 || b === Math.floor(bands * 0.65);
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(r, isGallery ? 0.055 : 0.032, 6, 18),
        isGallery ? goldAccentMat : stoneMat
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = y;
      tGroup.add(ring);
    }

    // Authentic Gaudí Trencadís Crown / Finial at Summit
    const pinMat = createChiaroscuroMaterial({
      color: pinnacleCol,
      rimColor: 0xffffff,
      shadowColor: 0x10080c,
      rimPower: 1.55,
      rimStrength: 1.5,
    });

    if (crownType === "jesus") {
      // Flared octagonal lantern + monumental 4-armed 3D Gaudí Cross!
      const lantern = new THREE.Mesh(new THREE.CylinderGeometry(topR * 0.75, topR * 1.15, 1.5, 8), ribStoneMat);
      lantern.position.y = height + 0.75;
      tGroup.add(lantern);

      const spireBase = new THREE.Mesh(new THREE.ConeGeometry(topR * 0.85, 1.4, 8), goldAccentMat);
      spireBase.position.y = height + 2.15;
      tGroup.add(spireBase);

      const crossY = height + 3.45;
      const vBar = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.75, 0.18), goldAccentMat);
      const hBar1 = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.18, 0.18), goldAccentMat);
      const hBar2 = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.18, 1.32), goldAccentMat);
      const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.28, 0), goldAccentMat);
      vBar.position.y = crossY;
      hBar1.position.y = crossY + 0.12;
      hBar2.position.y = crossY + 0.12;
      core.position.y = crossY + 0.12;
      tGroup.add(vBar, hBar1, hBar2, core);
    } else if (crownType === "mary") {
      // Tower of the Virgin Mary crowned with the luminous 12-Pointed Star of Mary!
      const neck = new THREE.Mesh(new THREE.ConeGeometry(topR * 1.05, 1.45, 8), pinMat);
      neck.position.y = height + 0.72;
      tGroup.add(neck);

      const star = new THREE.Group();
      star.position.y = height + 1.82;
      const starCore = new THREE.Mesh(new THREE.OctahedronGeometry(0.32, 0), goldAccentMat);
      star.add(starCore);
      const dirs = [
        [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
        [0.7, 0.7, 0], [-0.7, 0.7, 0], [0.7, -0.7, 0], [-0.7, -0.7, 0],
      ];
      dirs.forEach((d, idx) => {
        const sp = new THREE.Mesh(new THREE.ConeGeometry(0.075, idx < 6 ? 0.72 : 0.52, 5), goldAccentMat);
        const v = new THREE.Vector3(...d).normalize();
        sp.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v);
        sp.position.copy(v).multiplyScalar(idx < 6 ? 0.36 : 0.26);
        star.add(sp);
      });
      tGroup.add(star);
      tGroup.userData.maryStar = star;
    } else {
      // Authentic multi-tiered Nativity Venetian-mosaic pinnacle (collar -> lantern -> finial -> mini cross)
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(topR * 1.24, topR * 0.96, 0.36, 8), goldAccentMat);
      collar.position.y = height + 0.18;
      tGroup.add(collar);

      const lantern = new THREE.Mesh(new THREE.ConeGeometry(topR * 1.05, 1.35, 8), pinMat);
      lantern.position.y = height + 1.02;
      tGroup.add(lantern);

      const orb = new THREE.Mesh(new THREE.OctahedronGeometry(topR * 0.62, 0), goldAccentMat);
      orb.position.y = height + 1.82;
      tGroup.add(orb);

      const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.42, 0.06), goldAccentMat);
      const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 0.06), goldAccentMat);
      crossV.position.y = height + 2.15;
      crossH.position.y = height + 2.2;
      tGroup.add(crossV, crossH);
    }

    return tGroup;
  }

  // 4 Nativity Facade Bell Towers (two taller inner, two outer)
  group.add(
    buildGaudiTower({ x: -3.72, z: 0.45, height: 8.6, baseR: 0.74, topR: 0.28, ribs: 8, bands: 11, pinnacleCol: 0x64dfdf })
  );
  group.add(
    buildGaudiTower({ x: -1.52, z: 0.82, height: 10.4, baseR: 0.82, topR: 0.30, ribs: 8, bands: 13, pinnacleCol: 0xffd166 })
  );
  group.add(
    buildGaudiTower({ x: 1.52, z: 0.82, height: 10.4, baseR: 0.82, topR: 0.30, ribs: 8, bands: 13, pinnacleCol: 0xff8fab })
  );
  group.add(
    buildGaudiTower({ x: 3.72, z: 0.45, height: 8.6, baseR: 0.74, topR: 0.28, ribs: 8, bands: 11, pinnacleCol: 0x64dfdf })
  );

  // Iconic Nativity Facade Stone Bridge connecting the two inner bell towers!
  const bridgeDeck = new THREE.Mesh(new THREE.BoxGeometry(2.35, 0.28, 0.56), ribStoneMat);
  bridgeDeck.position.set(0, baseY + 5.75, 0.82);
  group.add(bridgeDeck);

  // Pointed Gothic arch supporting the bridge underneath
  const bArchPts = [];
  for (let i = 0; i <= 14; i++) {
    const u = (i / 14) * 2 - 1;
    bArchPts.push(new THREE.Vector3(u * 0.95, baseY + 5.15 + 0.48 * (1 - Math.abs(u)), 0.82));
  }
  group.add(
    new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(bArchPts), 16, 0.065, 6, false), stoneMat)
  );

  // Soaring Central Tower of Jesus Christ (172.5m silhouette behind the facade!)
  group.add(
    buildGaudiTower({
      x: 0.0,
      z: -2.05,
      height: 11.8,
      baseR: 1.48,
      topR: 0.56,
      ribs: 10,
      bands: 14,
      pinnacleCol: 0xfff0b3,
      crownType: "jesus",
    })
  );

  // Flanking Tower of the Virgin Mary (with rotating 12-Pointed Star of Mary!) & Evangelist Tower
  const maryTower = buildGaudiTower({
    x: -2.55,
    z: -2.85,
    height: 9.4,
    baseR: 0.92,
    topR: 0.36,
    ribs: 8,
    bands: 11,
    pinnacleCol: 0x80e5ff,
    crownType: "mary",
  });
  group.add(maryTower);

  group.add(
    buildGaudiTower({
      x: 2.55,
      z: -2.85,
      height: 9.2,
      baseR: 0.90,
      topR: 0.34,
      ribs: 8,
      bands: 11,
      pinnacleCol: 0xffd166,
      crownType: "nativity",
    })
  );

  const maryStar = maryTower.userData.maryStar;

  function updateSagrada(time) {
    glassUniforms.uTime.value = time;
    if (maryStar) {
      maryStar.rotation.y = time * 0.42;
    }
  }

  return { group, updateSagrada };
}

/* ------------------------------------------------------------------ */
/*  7. Letter Sanctuary: Sculpted 40-Petal Blooming 3D Rose           */
/*     Clean botanical sculpture — zero noisy dust squares!           */
/* ------------------------------------------------------------------ */

export function buildSunflower() {
  const group = new THREE.Group();
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));

  // Seeded random so the flower looks the same on every visit
  let seed = 7;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  /**
   * Long narrow sunflower ray petal lying in XY, growing along +Y.
   * fold = raised central crease, droop = tip bending backwards (-Z).
   */
  function createRayPetalGeometry(width, length, fold, droop) {
    const segU = 8;
    const segV = 14;
    const positions = [];
    const indices = [];
    const uvs = [];
    for (let iv = 0; iv <= segV; iv++) {
      const v = iv / segV;
      const halfW = width * Math.pow(Math.sin(Math.PI * Math.pow(v, 0.72)), 0.85) * (0.45 + 0.55 * Math.min(1, v * 4));
      for (let iu = 0; iu <= segU; iu++) {
        const u = (iu / segU) * 2 - 1;
        const x = u * halfW;
        const y = v * length;
        const z = fold * (1 - Math.abs(u)) * Math.sin(v * Math.PI) - droop * v * v;
        positions.push(x, y, z);
        uvs.push((u + 1) * 0.5, v);
      }
    }
    const stride = segU + 1;
    for (let iv = 0; iv < segV; iv++) {
      for (let iu = 0; iu < segU; iu++) {
        const a = iv * stride + iu;
        const b = a + stride;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  /** Broad heart-shaped sunflower leaf with a soft serrated edge, growing along +Y. */
  function createLeafGeometry(width, length, fold, droop) {
    const segU = 12;
    const segV = 18;
    const positions = [];
    const indices = [];
    const uvs = [];
    for (let iv = 0; iv <= segV; iv++) {
      const v = iv / segV;
      // Cordate profile: wide rounded lobes near the base, long pointed tip
      const halfW = width * Math.pow(Math.sin(Math.PI * Math.pow(v, 0.5)), 1.1) * (1 - 0.15 * v);
      const serration = 1 + 0.06 * Math.abs(Math.sin(v * 26));
      for (let iu = 0; iu <= segU; iu++) {
        const u = (iu / segU) * 2 - 1;
        const x = u * halfW * serration;
        const y = v * length - 0.12 * (1 - Math.abs(u)) * (1 - v); // slight heart notch at the base
        const z = fold * (1 - u * u) * Math.sin(v * Math.PI) - droop * v * v - 0.08 * u * u;
        positions.push(x, y, z);
        uvs.push((u + 1) * 0.5, v);
      }
    }
    const stride = segU + 1;
    for (let iv = 0; iv < segV; iv++) {
      for (let iu = 0; iu < segU; iu++) {
        const a = iv * stride + iu;
        const b = a + stride;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();
    return geo;
  }

  // ---------- FLOWER HEAD (faces +Z, slowly turns towards the camera like towards the sun) ----------
  const headPivot = new THREE.Group();
  headPivot.position.set(0, 1.55, 0.1);
  group.add(headPivot);
  const head = new THREE.Group();
  head.scale.setScalar(1.0);
  headPivot.add(head);

  const diskR = 0.78;

  // Seed disk: a gently domed dark cushion
  const diskMat = createChiaroscuroMaterial({
    color: 0x24110a,
    rimColor: 0x8a4a14,
    shadowColor: 0x050201,
    rimPower: 2.6,
    rimStrength: 0.7,
    keyStrength: 0.8,
  });
  const disk = new THREE.Mesh(new THREE.SphereGeometry(diskR, 40, 20), diskMat);
  disk.scale.set(1, 1, 0.32);
  head.add(disk);

  // Seeds on the Fibonacci (Vogel) spiral, merged into one mesh: the real sunflower pattern
  const seedBase = new THREE.IcosahedronGeometry(1, 0);
  const basePos = seedBase.attributes.position.array;
  const baseNrm = seedBase.attributes.normal.array;
  const seedCount = 520;
  const seedPos = [];
  const seedNrm = [];
  for (let n = 1; n <= seedCount; n++) {
    const f = Math.sqrt(n / seedCount);
    const r = f * diskR * 0.96;
    const a = n * goldenAngle;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    const z = 0.32 * diskR * Math.sqrt(Math.max(0, 1 - (r / diskR) ** 2)) + 0.01;
    const size = 0.03 + f * 0.03;
    for (let i = 0; i < basePos.length; i += 3) {
      seedPos.push(x + basePos[i] * size, y + basePos[i + 1] * size, z + basePos[i + 2] * size * 0.6);
      seedNrm.push(baseNrm[i], baseNrm[i + 1], baseNrm[i + 2]);
    }
  }
  seedBase.dispose();
  const seedGeo = new THREE.BufferGeometry();
  seedGeo.setAttribute("position", new THREE.Float32BufferAttribute(seedPos, 3));
  seedGeo.setAttribute("normal", new THREE.Float32BufferAttribute(seedNrm, 3));
  const seedMat = createChiaroscuroMaterial({
    color: 0xa86a22,
    rimColor: 0xffc766,
    shadowColor: 0x140801,
    rimPower: 2.0,
    rimStrength: 0.6,
    keyStrength: 1.35,
    fillStrength: 0.35,
  });
  head.add(new THREE.Mesh(seedGeo, seedMat));

  // Ray petals: two staggered rings of long golden petals
  const petals = [];
  const rings = [
    { count: 18, length: 1.6, width: 0.19, z: -0.02, tilt: 0.08, hue: 0.125, light: 0.52, offset: 0 },
    { count: 16, length: 1.28, width: 0.16, z: 0.05, tilt: 0.22, hue: 0.1, light: 0.45, offset: 0.5 },
  ];
  rings.forEach((ring, ringIdx) => {
    for (let i = 0; i < ring.count; i++) {
      const angle = ((i + ring.offset) / ring.count) * Math.PI * 2 + (rand() - 0.5) * 0.08;
      const len = ring.length * (0.9 + rand() * 0.18);
      const mat = createChiaroscuroMaterial({
        color: new THREE.Color().setHSL(ring.hue + (rand() - 0.5) * 0.012, 0.95, ring.light),
        rimColor: 0xfff1b0,
        shadowColor: 0x2a1400,
        rimPower: 2.1,
        rimStrength: 1.1,
        keyStrength: 1.15,
        doubleSided: true,
      });
      const holder = new THREE.Group();
      holder.rotation.z = angle;
      const petal = new THREE.Mesh(createRayPetalGeometry(ring.width, len, 0.05, 0.22 + rand() * 0.18), mat);
      petal.position.set(0, diskR * 0.86, ring.z);
      const tilt = ring.tilt + (rand() - 0.5) * 0.12;
      petal.rotation.x = tilt;
      petal.rotation.y = (rand() - 0.5) * 0.3; // slight natural twist
      petal.userData = { tilt, phase: rand() * Math.PI * 2, ring: ringIdx };
      holder.add(petal);
      head.add(holder);
      petals.push(petal);
    }
  });

  // Green bracts behind the petals
  const greenMat = createChiaroscuroMaterial({
    color: 0x2f7a3a,
    rimColor: 0xb8f5a0,
    shadowColor: 0x031006,
    rimPower: 1.9,
    rimStrength: 1.0,
    doubleSided: true,
  });
  for (let i = 0; i < 18; i++) {
    const holder = new THREE.Group();
    holder.rotation.z = (i / 18) * Math.PI * 2 + 0.09;
    const bract = new THREE.Mesh(createRayPetalGeometry(0.16, 0.62, 0.03, 0.1), greenMat);
    bract.position.set(0, diskR * 0.72, -0.16);
    bract.rotation.x = -0.35;
    holder.add(bract);
    head.add(holder);
  }
  // Back of the head (calyx)
  const calyx = new THREE.Mesh(new THREE.SphereGeometry(diskR * 0.82, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), greenMat);
  calyx.rotation.x = -Math.PI / 2;
  calyx.scale.set(1, 0.42, 1);
  calyx.position.z = -0.06;
  head.add(calyx);

  // ---------- STEM + BROAD LEAVES ----------
  const stemCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 1.45, -0.3),
    new THREE.Vector3(0.05, 0.6, -0.32),
    new THREE.Vector3(0.2, -1.2, -0.05),
    new THREE.Vector3(-0.12, -3.1, 0.05),
    new THREE.Vector3(0.05, -4.9, 0),
  ]);
  const stemMat = createChiaroscuroMaterial({
    color: 0x3d8a3f,
    rimColor: 0xb6f7a8,
    shadowColor: 0x041206,
    rimPower: 1.7,
    rimStrength: 1.25,
    fillStrength: 0.4,
    doubleSided: true,
  });
  const leafMat = createChiaroscuroMaterial({
    color: 0x4aa24a,
    rimColor: 0xd2ffb8,
    shadowColor: 0x06180a,
    rimPower: 1.8,
    rimStrength: 1.1,
    keyStrength: 1.2,
    fillStrength: 0.45,
    doubleSided: true,
  });
  group.add(new THREE.Mesh(new THREE.TubeGeometry(stemCurve, 40, 0.1, 10, false), stemMat));

  const leaves = [];
  [
    { t: 0.42, side: -1, size: 1.0, droop: 0.55 },
    { t: 0.6, side: 1, size: 1.12, droop: 0.65 },
    { t: 0.8, side: -1, size: 0.85, droop: 0.5 },
  ].forEach((spec, idx) => {
    const base = stemCurve.getPoint(spec.t);
    const holder = new THREE.Group();
    holder.position.copy(base);
    holder.rotation.set(0.45, spec.side * 0.2, -spec.side * 1.0);
    // short petiole, then the leaf blade
    const petiole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.045, 0.45, 6), stemMat);
    petiole.position.y = 0.2;
    holder.add(petiole);
    const leaf = new THREE.Mesh(createLeafGeometry(0.62 * spec.size, 1.75 * spec.size, 0.12, spec.droop), leafMat);
    leaf.position.y = 0.38;
    holder.add(leaf);
    holder.userData = { baseRotZ: holder.rotation.z, phase: idx * 1.7 };
    group.add(holder);
    leaves.push(holder);
  });

  // ---------- ANIMATION ----------
  const tmpLocal = new THREE.Vector3();
  let yaw = -0.35;
  let pitch = 0.05;

  function updateSunflower(time, dt = 0.016, cameraPos = null) {
    // Gentle breeze
    group.rotation.z = Math.sin(time * 0.55) * 0.02;
    for (const lf of leaves) {
      lf.rotation.z = lf.userData.baseRotZ + Math.sin(time * 0.9 + lf.userData.phase) * 0.05;
    }

    // Heliotropism: the head slowly turns to face the camera (as a sunflower follows the sun)
    let targetYaw = -0.35;
    let targetPitch = 0.05;
    if (cameraPos) {
      tmpLocal.copy(cameraPos);
      headPivot.parent.worldToLocal(tmpLocal);
      tmpLocal.sub(headPivot.position);
      if (tmpLocal.z > 0.5) {
        targetYaw = Math.max(-0.75, Math.min(0.75, Math.atan2(tmpLocal.x, tmpLocal.z)));
        targetPitch = Math.max(-0.35, Math.min(0.35, -Math.atan2(tmpLocal.y, Math.hypot(tmpLocal.x, tmpLocal.z))));
      }
    }
    const k = 1 - Math.exp(-Math.max(0.001, dt) * 0.9);
    yaw += (targetYaw - yaw) * k;
    pitch += (targetPitch - pitch) * k;
    headPivot.rotation.set(pitch + Math.sin(time * 0.7) * 0.02, yaw, Math.sin(time * 0.45) * 0.03);

    // Petals breathe softly, a slow spin of the whole head feels alive without looking mechanical
    head.rotation.z = Math.sin(time * 0.18) * 0.08;
    for (const p of petals) {
      p.rotation.x = p.userData.tilt + Math.sin(time * 1.1 + p.userData.phase) * 0.035;
    }
  }

  return { group, updateSunflower };
}

/* ------------------------------------------------------------------ */
/*  8. Interactive Finale: Gift Box -> Heart + AirPods Pro 3 + Sweater*/
/*     Clean luxury product display — ZERO pointless halo rings!      */
/* ------------------------------------------------------------------ */

function buildAirPodsPro3Prop() {
  const prop = new THREE.Group();

  const caseMat = createChiaroscuroMaterial({
    color: 0xdce6f5,
    rimColor: 0xffffff,
    shadowColor: 0x090e18,
    rimPower: 1.95,
    rimStrength: 1.45,
    keyStrength: 1.15,
  });

  const innerWellMat = createChiaroscuroMaterial({
    color: 0x263245,
    rimColor: 0x99b8d9,
    shadowColor: 0x05080d,
    rimPower: 2.0,
    rimStrength: 0.9,
  });

  // Apple-style rounded-pebble AirPods Pro charging case lower body
  const bodyShape = createRoundedRectShape(2.15, 1.32, 0.42);
  const bodyGeo = new THREE.ExtrudeGeometry(bodyShape, {
    depth: 0.60,
    bevelEnabled: true,
    bevelSegments: 6,
    bevelSize: 0.15,
    bevelThickness: 0.15,
  });
  bodyGeo.center();
  const body = new THREE.Mesh(bodyGeo, caseMat);
  body.position.y = -0.58;
  prop.add(body);

  // Clean recessed dark top deck inside the open case
  const deck = new THREE.Mesh(new THREE.BoxGeometry(1.88, 0.08, 0.56), innerWellMat);
  deck.position.set(0, 0.21, 0);
  prop.add(deck);

  // Subtle emerald charging status LED on the front face
  const led = new THREE.Mesh(
    new THREE.SphereGeometry(0.055, 12, 12),
    new THREE.MeshBasicMaterial({ color: 0x52ff9a })
  );
  led.position.set(0, -0.38, 0.47);
  prop.add(led);

  // Hinged rounded top lid opened cleanly back at 105°
  const lidShape = createRoundedRectShape(2.15, 0.54, 0.26);
  const lidGeo = new THREE.ExtrudeGeometry(lidShape, {
    depth: 0.60,
    bevelEnabled: true,
    bevelSegments: 5,
    bevelSize: 0.14,
    bevelThickness: 0.14,
  });
  lidGeo.center();
  const lid = new THREE.Mesh(lidGeo, caseMat);
  lid.position.set(0, 0.52, -0.56);
  lid.rotation.x = -1.22;
  prop.add(lid);

  // Both studio-sculpted AirPods Pro 3 rising cleanly above the open case
  const left = buildSculptedAirPod(1, true);
  left.position.set(-0.62, 1.48, 0.14);
  left.rotation.set(0.1, 0.34, -0.14);
  left.scale.setScalar(1.08);

  const right = buildSculptedAirPod(-1, true);
  right.position.set(0.62, 1.48, 0.14);
  right.rotation.set(0.1, -0.34, 0.14);
  right.scale.setScalar(1.08);

  prop.add(left, right);
  return prop;
}

/**
 * Sculpted NAMED COLLECTIVE® "Midnight Studded Off-The-Shoulder Sweater" (Black)
 * on a sleek chrome hanger: wide Bardot off-the-shoulder fold collar, metallic silver studs,
 * relaxed sleeves & ribbed hem!
 */
function buildCoutureClothesProp() {
  const prop = new THREE.Group();

  const chromeMat = createChiaroscuroMaterial({
    color: 0xcfd8e6,
    rimColor: 0xffffff,
    shadowColor: 0x161b24,
    rimPower: 1.65,
    rimStrength: 1.55,
  });

  const studMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

  // Sleek chrome hanger hook & wide shoulder bar
  const hookCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 1.48, 0),
    new THREE.Vector3(0, 1.9, 0),
    new THREE.Vector3(0.24, 2.1, 0),
    new THREE.Vector3(0.4, 1.86, 0),
  ]);
  prop.add(new THREE.Mesh(new THREE.TubeGeometry(hookCurve, 22, 0.045, 10, false), chromeMat));

  const shoulderCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-1.38, 0.92, 0),
    new THREE.Vector3(-0.66, 1.28, 0.02),
    new THREE.Vector3(0, 1.5, 0),
    new THREE.Vector3(0.66, 1.28, 0.02),
    new THREE.Vector3(1.38, 0.92, 0),
  ]);
  prop.add(new THREE.Mesh(new THREE.TubeGeometry(shoulderCurve, 28, 0.052, 10, false), chromeMat));

  // Black knit fabric: deep charcoal body + silvery rim light so it still reads on the black void
  const fabricMat = createChiaroscuroMaterial({
    color: 0x34363e,
    rimColor: 0xdfe6f2,
    shadowColor: 0x07080b,
    rimPower: 1.85,
    rimStrength: 1.45,
    keyStrength: 1.12,
    doubleSided: true,
    waveAmp: 0.055,
    waveFreq: 1.8,
  });

  const ribTrimMat = createChiaroscuroMaterial({
    color: 0x26272d,
    rimColor: 0xc9d1de,
    shadowColor: 0x050608,
    rimPower: 1.75,
    rimStrength: 1.35,
  });

  // Relaxed off-the-shoulder sweater torso with wide Bardot scoop neckline!
  const torsoShape = new THREE.Shape();
  torsoShape.moveTo(-0.98, -1.28);                      // bottom-left hem
  torsoShape.lineTo(0.98, -1.28);                       // bottom-right hem
  torsoShape.quadraticCurveTo(0.92, -0.35, 1.06, 0.58); // relaxed right waist -> underarm
  torsoShape.lineTo(1.34, 0.84);                        // wide off-the-shoulder right edge
  // Wide signature off-the-shoulder Bardot curve across chest
  torsoShape.quadraticCurveTo(0.0, 0.56, -1.34, 0.84);
  torsoShape.lineTo(-1.06, 0.58);                       // left underarm
  torsoShape.quadraticCurveTo(-0.92, -0.35, -0.98, -1.28);

  const torsoGeo = new THREE.ExtrudeGeometry(torsoShape, {
    depth: 0.44,
    bevelEnabled: true,
    bevelSegments: 5,
    bevelSize: 0.12,
    bevelThickness: 0.14,
  });
  torsoGeo.translate(0, 0, -0.22);
  prop.add(new THREE.Mesh(torsoGeo, fabricMat));

  // Sculpted folded Bardot off-the-shoulder collar band draped cleanly across the top!
  const bardotPts = [
    new THREE.Vector3(-1.42, 0.82, 0.18),
    new THREE.Vector3(-0.75, 0.72, 0.34),
    new THREE.Vector3(0.0, 0.65, 0.38),
    new THREE.Vector3(0.75, 0.72, 0.34),
    new THREE.Vector3(1.42, 0.82, 0.18),
  ];
  const bardotCurve = new THREE.CatmullRomCurve3(bardotPts);
  prop.add(new THREE.Mesh(new THREE.TubeGeometry(bardotCurve, 32, 0.16, 12, false), ribTrimMat));

  // Ribbed bottom waistband hem
  const hem = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.22, 0.62), ribTrimMat);
  hem.position.set(0, -1.26, 0);
  prop.add(hem);

  // Two relaxed slouchy long sleeves with wide ribbed cuffs
  [-1, 1].forEach((side) => {
    const sleeveCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(side * 1.24, 0.78, 0.0),
      new THREE.Vector3(side * 1.56, 0.18, 0.04),
      new THREE.Vector3(side * 1.72, -0.52, 0.08),
      new THREE.Vector3(side * 1.74, -1.16, 0.06),
    ]);
    const sleeveGeo = new THREE.TubeGeometry(sleeveCurve, 24, 0.29, 14, false);
    const sPos = sleeveGeo.attributes.position;
    for (let i = 0; i < sPos.count; i++) {
      const y = sPos.getY(i);
      const t = THREE.MathUtils.clamp((0.78 - y) / 1.94, 0, 1);
      sPos.setZ(i, sPos.getZ(i) * (0.86 - t * 0.14));
    }
    sleeveGeo.computeVertexNormals();
    prop.add(new THREE.Mesh(sleeveGeo, fabricMat));

    const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.06, 10, 20), ribTrimMat);
    cuff.position.set(side * 1.74, -1.18, 0.06);
    cuff.rotation.x = Math.PI / 2;
    prop.add(cuff);
  });

  // Signature NAMED COLLECTIVE metallic silver studs along the Bardot fold, chest & cuffs!
  const studGeo = new THREE.OctahedronGeometry(0.052, 0);
  // 1) Row of gleaming silver studs across the off-the-shoulder fold
  for (let i = 0; i <= 10; i++) {
    const p = bardotCurve.getPoint(i / 10);
    const stud = new THREE.Mesh(studGeo, studMat);
    stud.position.set(p.x, p.y + 0.02, p.z + 0.17);
    prop.add(stud);
  }
  // 2) Gothic-chic studded cross / star motif on upper chest
  const motifCoords = [
    [0, 0.22], [0, 0.04], [0, -0.14], [0, -0.32], [0, -0.5],
    [-0.18, 0.04], [-0.34, 0.04], [0.18, 0.04], [0.34, 0.04],
    [-0.58, 0.34], [0.58, 0.34], [-0.46, -0.78], [0.46, -0.78],
  ];
  motifCoords.forEach(([sx, sy]) => {
    const stud = new THREE.Mesh(studGeo, studMat);
    stud.position.set(sx, sy, 0.37);
    stud.scale.setScalar(0.92);
    prop.add(stud);
  });
  // 3) Cuff studs on both wrists
  [-1, 1].forEach((side) => {
    for (let k = -1; k <= 1; k++) {
      const stud = new THREE.Mesh(studGeo, studMat);
      stud.position.set(side * 1.74 + k * 0.14, -1.12, 0.33);
      stud.scale.setScalar(0.8);
      prop.add(stud);
    }
  });

  return { prop, silkMat: fabricMat };
}

export function buildGiftFinale(particleTex) {
  const group = new THREE.Group();

  // --- Background Chiaroscuro Sculpted 3D Heart (Clean — zero sci-fi orbit rings!) ---
  const heartGroup = new THREE.Group();
  heartGroup.position.set(0, 2.35, -3.2);

  const heartMat = createChiaroscuroMaterial({
    color: 0xd92650,
    rimColor: 0xffd9a0,
    shadowColor: 0x120206,
    rimPower: 1.9,
    rimStrength: 1.55,
    keyStrength: 1.15,
  });
  const heartMesh = new THREE.Mesh(createSculpturalHeartGeometry(0.21), heartMat);
  heartGroup.add(heartMesh);
  group.add(heartGroup);

  // --- Interactive Foreground Sculpted Luxury Gift Box ---
  const boxGroup = new THREE.Group();
  boxGroup.position.set(0, 0.3, 3.0);

  const boxMat = createChiaroscuroMaterial({
    color: 0x1e2c52,
    rimColor: 0x99d6ff,
    shadowColor: 0x03050c,
    rimPower: 1.8,
    rimStrength: 1.4,
  });
  const ribbonMat = createChiaroscuroMaterial({
    color: 0xe6a82e,
    rimColor: 0xfff5cc,
    shadowColor: 0x1c0f00,
    rimPower: 1.65,
    rimStrength: 1.55,
  });

  const baseGroup = new THREE.Group();
  const baseMesh = new THREE.Mesh(new THREE.BoxGeometry(2.9, 2.3, 2.9), boxMat);
  baseMesh.userData.isGiftTrigger = true;
  const rib1 = new THREE.Mesh(new THREE.BoxGeometry(2.98, 2.34, 0.36), ribbonMat);
  const rib2 = new THREE.Mesh(new THREE.BoxGeometry(0.36, 2.34, 2.98), ribbonMat);
  rib1.userData.isGiftTrigger = true;
  rib2.userData.isGiftTrigger = true;
  baseGroup.add(baseMesh, rib1, rib2);
  boxGroup.add(baseGroup);

  const lidGroup = new THREE.Group();
  lidGroup.position.y = 1.4;
  const lidMesh = new THREE.Mesh(new THREE.BoxGeometry(3.16, 0.5, 3.16), boxMat);
  lidMesh.userData.isGiftTrigger = true;
  const lidRib1 = new THREE.Mesh(new THREE.BoxGeometry(3.22, 0.54, 0.38), ribbonMat);
  const lidRib2 = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.54, 3.22), ribbonMat);
  lidRib1.userData.isGiftTrigger = true;
  lidRib2.userData.isGiftTrigger = true;
  lidGroup.add(lidMesh, lidRib1, lidRib2);

  // Sculpted 4-loop satin bow + center knot
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 14), ribbonMat);
  knot.position.y = 0.38;
  knot.userData.isGiftTrigger = true;
  lidGroup.add(knot);

  for (let i = 0; i < 4; i++) {
    const loop = new THREE.Mesh(new THREE.TorusGeometry(0.52, 0.10, 14, 30), ribbonMat);
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    loop.position.set(Math.cos(a) * 0.42, 0.55, Math.sin(a) * 0.42);
    loop.rotation.set(0.45, -a, 0);
    loop.userData.isGiftTrigger = true;
    lidGroup.add(loop);
  }
  boxGroup.add(lidGroup);
  group.add(boxGroup);

  // --- Revealed Luxury 3D Gift Props (Cleanly framed left & right of the Heart!) ---
  const propsGroup = new THREE.Group();
  propsGroup.position.set(0, 0.5, 3.0);
  propsGroup.scale.setScalar(0.001);
  propsGroup.visible = false;

  const airpodsProp = buildAirPodsPro3Prop();
  airpodsProp.position.set(-4.35, 2.25, 0.25);

  const { prop: clothesProp, silkMat } = buildCoutureClothesProp();
  clothesProp.position.set(4.35, 2.3, 0.25);

  propsGroup.add(airpodsProp, clothesProp);
  group.add(propsGroup);

  // --- Brief Celebration Sparkle Burst on Unwrap ---
  const burstCount = 140;
  const burstPos = new Float32Array(burstCount * 3);
  const burstVel = [];
  for (let i = 0; i < burstCount; i++) {
    burstPos[i * 3] = 0;
    burstPos[i * 3 + 1] = 0.8;
    burstPos[i * 3 + 2] = 3.0;
    const theta = Math.random() * Math.PI * 2;
    const speed = 0.04 + Math.random() * 0.14;
    burstVel.push(
      new THREE.Vector3(Math.cos(theta) * speed, 0.06 + Math.random() * 0.16, Math.sin(theta) * speed)
    );
  }
  const burstGeo = new THREE.BufferGeometry();
  burstGeo.setAttribute("position", new THREE.BufferAttribute(burstPos, 3));
  const burstMat = new THREE.PointsMaterial({
    color: 0xffe49e,
    map: particleTex,
    size: 0.34,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  group.add(new THREE.Points(burstGeo, burstMat));

  const giftTriggers = [baseMesh, rib1, rib2, lidMesh, lidRib1, lidRib2, knot];

  let unwrapped = false;
  let unwrapT = 0;

  function triggerUnwrap() {
    if (unwrapped) return;
    unwrapped = true;
    propsGroup.visible = true;
    burstMat.opacity = 0.9;
  }

  function updateFinale(time, dt) {
    // Subtle lifelike double heartbeat on the sculpted Heart
    const b1 = Math.pow(Math.max(0, Math.sin(time * 2.4)), 8);
    const b2 = Math.pow(Math.max(0, Math.sin(time * 2.4 - 0.55)), 12) * 0.55;
    const hs = 1 + (b1 + b2) * 0.08;
    heartMesh.scale.setScalar(hs);
    heartMesh.rotation.y = Math.sin(time * 0.45) * 0.32;

    silkMat.uniforms.uTime.value = time;

    if (!unwrapped) {
      boxGroup.rotation.y = time * 0.32;
      boxGroup.position.y = 0.3 + Math.sin(time * 1.8) * 0.14;
      lidGroup.position.y = 1.4 + Math.max(0, Math.sin(time * 3.2)) * 0.09;
    } else {
      unwrapT = Math.min(1, unwrapT + dt * 0.85);
      const ease = 1 - Math.pow(1 - unwrapT, 3);

      lidGroup.position.y = 1.4 + ease * 7.2;
      lidGroup.rotation.x = ease * 1.1;
      lidGroup.rotation.z = ease * 0.7;
      boxGroup.scale.setScalar(Math.max(0.001, 1 - ease * 0.99));
      boxGroup.visible = ease < 0.96;

      propsGroup.scale.setScalar(Math.max(0.001, ease * 1.02));
      // Gentle showcase sway (±26°) so AirPods case & clothes hanger stay front-facing and crystal clear!
      airpodsProp.rotation.y = 0.22 + Math.sin(time * 0.65) * 0.34;
      airpodsProp.position.y = 2.25 + Math.sin(time * 1.4) * 0.14;
      clothesProp.rotation.y = -0.22 + Math.sin(time * 0.6 + 1.0) * 0.32;
      clothesProp.position.y = 2.3 + Math.cos(time * 1.4) * 0.14;

      const arr = burstGeo.attributes.position.array;
      for (let i = 0; i < burstCount; i++) {
        arr[i * 3] += burstVel[i].x;
        arr[i * 3 + 1] += burstVel[i].y;
        arr[i * 3 + 2] += burstVel[i].z;
        burstVel[i].y -= 0.0018;
      }
      burstGeo.attributes.position.needsUpdate = true;
      burstMat.opacity = Math.max(0, 0.9 * (1 - unwrapT));
    }
  }

  return { group, giftTriggers, triggerUnwrap, updateFinale, isUnwrapped: () => unwrapped };
}
