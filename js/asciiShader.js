import * as THREE from "../vendor/three.module.min.js";

/**
 * High-definition, true-monospace GPU ASCII Post-Processor with Sobel
 * Edge-Directional Glyph Selection (inspired by high-res terminal art).
 *
 * Atlas layout (20 slots, true 0.56 monospace aspect ratio):
 *   0..15 : Curated tonal density ramp (" .':-~=+!*vxH#%@")
 *   16    : '-'  (horizontal contour edge)
 *   17    : '|'  (vertical contour edge)
 *   18    : '/'  (ascending diagonal edge)
 *   19    : '\'  (descending diagonal edge)
 */
function createGlyphAtlas() {
  const densityGlyphs = [
    " ", ".", "'", ":", "-", "~", "=", "+",
    "!", "*", "v", "x", "H", "#", "%", "@",
  ];
  const edgeGlyphs = ["-", "|", "/", "\\"];
  const allGlyphs = [...densityGlyphs, ...edgeGlyphs];

  const cellW = 64;
  const cellH = 112; // Exact ~0.57 monospace aspect ratio

  const atlas = document.createElement("canvas");
  atlas.width = cellW * allGlyphs.length;
  atlas.height = cellH;

  const ctx = atlas.getContext("2d");
  ctx.clearRect(0, 0, atlas.width, atlas.height);
  ctx.fillStyle = "#ffffff";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  allGlyphs.forEach((ch, i) => {
    const isEdge = i >= densityGlyphs.length;
    const weight = isEdge ? 500 : 600;
    const size = isEdge ? 90 : 86;
    ctx.font = `${weight} ${size}px "JetBrains Mono", Menlo, Consolas, monospace`;
    ctx.fillText(ch, i * cellW + cellW * 0.5, cellH * 0.52);
  });

  const tex = new THREE.CanvasTexture(atlas);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;

  return {
    texture: tex,
    totalCount: allGlyphs.length,
    densityCount: densityGlyphs.length,
  };
}

const VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const FRAG = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform sampler2D tAtlas;
  uniform vec2 uResolution;
  uniform float uCellHeight;
  uniform float uTotalGlyphs;
  uniform float uDensityCount;
  uniform float uTime;
  uniform float uAsciiMix;
  uniform float uPalette;
  uniform vec2 uMouse;
  uniform float uVelocity;
  uniform sampler2D tReveal;
  uniform float uRevealOn;
  uniform float uGlow;

  varying vec2 vUv;

  const float PI = 3.14159265359;

  // Crisp sample of the 3D scene (level 0: the target is mipmapped only for the soft glow)
  vec3 sceneAt(vec2 uv) {
    return textureLod(tDiffuse, uv, 0.0).rgb;
  }

  float hash12(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }

  vec3 linearToSrgb(vec3 c) {
    c = max(c, vec3(0.0));
    return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c));
  }

  // Perceptual BT.601 luminance (sharp, crisp terminal tone separation)
  float getLuma(vec3 c) {
    return dot(c, vec3(0.299, 0.587, 0.114));
  }

  vec3 applyPalette(vec3 col, float luma, float mode) {
    if (mode < 0.5) {
      // TRUE COLOR — Rich, vivid OLED terminal color fidelity on pitch black
      vec3 lifted = pow(max(col, vec3(0.0)), vec3(0.76)) * 1.42;
      vec3 grey = vec3(getLuma(lifted));
      lifted = mix(grey, lifted, 1.32);
      return clamp(lifted, 0.0, 1.5);
    } else if (mode < 1.5) {
      // AURORA — Deep indigo -> luminous emerald cyan -> soft lavender peaks
      vec3 c1 = vec3(0.16, 0.22, 0.56);
      vec3 c2 = vec3(0.18, 0.96, 0.80);
      vec3 c3 = vec3(0.86, 0.68, 1.00);
      return mix(mix(c1, c2, smoothstep(0.05, 0.55, luma)), c3, smoothstep(0.55, 1.0, luma));
    } else if (mode < 2.5) {
      // ROSE & GOLD — Velvety crimson -> rose petal -> warm champagne gold
      vec3 c1 = vec3(0.54, 0.10, 0.24);
      vec3 c2 = vec3(1.00, 0.42, 0.58);
      vec3 c3 = vec3(1.00, 0.88, 0.62);
      return mix(mix(c1, c2, smoothstep(0.05, 0.55, luma)), c3, smoothstep(0.55, 1.0, luma));
    } else {
      // IVORY — Crisp monochrome gallery print
      vec3 c1 = vec3(0.28, 0.31, 0.38);
      vec3 c2 = vec3(0.86, 0.87, 0.89);
      vec3 c3 = vec3(1.00, 0.96, 0.86);
      return mix(mix(c1, c2, smoothstep(0.04, 0.62, luma)), c3, smoothstep(0.62, 1.0, luma));
    }
  }

  void main() {
    vec2 frag = gl_FragCoord.xy;

    // True tall/narrow monospace character cell proportions (~0.56 : 1.0)
    vec2 targetCell = vec2(uCellHeight * 0.56, uCellHeight);
    vec2 cellCount = max(vec2(1.0), floor(uResolution / targetCell));
    vec2 cellSize = uResolution / cellCount;

    vec2 cellIndex = floor(frag / cellSize);
    vec2 cellUv = fract(frag / cellSize);
    vec2 sampleUv = (cellIndex + 0.5) / cellCount;
    vec2 stepUv = 1.0 / cellCount;

    // Sample center cell (plus subtle chromatic velocity dispersion during fast flight)
    vec3 colC = sceneAt(sampleUv);
    float shift = clamp(abs(uVelocity) * 0.009, 0.0, 0.0035);
    if (shift > 0.00025) {
      colC.r = mix(colC.r, sceneAt(sampleUv + vec2(shift, 0.0)).r, 0.6);
      colC.b = mix(colC.b, sceneAt(sampleUv - vec2(shift, 0.0)).b, 0.6);
    }

    // 3x3 Neighborhood luminance for GPU Sobel Edge Detection
    float lTL = getLuma(sceneAt(sampleUv + vec2(-stepUv.x,  stepUv.y)));
    float lTC = getLuma(sceneAt(sampleUv + vec2(     0.0,  stepUv.y)));
    float lTR = getLuma(sceneAt(sampleUv + vec2( stepUv.x,  stepUv.y)));
    float lML = getLuma(sceneAt(sampleUv + vec2(-stepUv.x,      0.0)));
    float lMC = getLuma(colC);
    float lMR = getLuma(sceneAt(sampleUv + vec2( stepUv.x,      0.0)));
    float lBL = getLuma(sceneAt(sampleUv + vec2(-stepUv.x, -stepUv.y)));
    float lBC = getLuma(sceneAt(sampleUv + vec2(     0.0, -stepUv.y)));
    float lBR = getLuma(sceneAt(sampleUv + vec2( stepUv.x, -stepUv.y)));

    // Sobel gradient components (gx = rightwards, gy = upwards)
    float gx = (lTR + 2.0 * lMR + lBR) - (lTL + 2.0 * lML + lBL);
    float gy = (lTL + 2.0 * lTC + lTR) - (lBL + 2.0 * lBC + lBR);
    float edgeMag = length(vec2(gx, gy));

    // Average color slightly with brightest neighbor on strong edges so dark edge pixels pick up object hue
    vec3 edgeCol = colC;
    if (edgeMag > 0.22 && lMC < 0.12) {
      vec3 n1 = sceneAt(sampleUv + vec2(stepUv.x, 0.0));
      vec3 n2 = sceneAt(sampleUv - vec2(stepUv.x, 0.0));
      vec3 n3 = sceneAt(sampleUv + vec2(0.0, stepUv.y));
      vec3 n4 = sceneAt(sampleUv - vec2(0.0, stepUv.y));
      edgeCol = max(max(colC, max(n1, n2)), max(n3, n4)) * 0.82;
    }

    // Smooth tonal luminance for lush interior shading (faces, petals, reflections)
    float luma = lMC * 0.74 + (lTC + lBC + lML + lMR) * 0.065;
    float shaped = pow(clamp(luma * 1.18, 0.0, 1.0), 0.78);

    // Decide between Sobel Directional Edge Glyph vs Tonal Density Glyph
    // Only crisp high-contrast silhouettes get directional glyphs; interiors stay silky tonal!
    float glyphIdx = 0.0;
    bool isEdge = (edgeMag > 0.68) && (max(lMC, getLuma(edgeCol)) > 0.09);

    if (isEdge) {
      // Quantize gradient angle into 4 clean contour directions
      float angle = atan(gy, gx); // -PI..PI
      float absA = abs(angle);
      if (absA < PI * 0.16 || absA > PI * 0.84) {
        glyphIdx = uDensityCount + 1.0; // '|' (vertical contour)
      } else if (absA > PI * 0.34 && absA < PI * 0.66) {
        glyphIdx = uDensityCount + 0.0; // '-' (horizontal contour)
      } else if (gx * gy > 0.0) {
        glyphIdx = uDensityCount + 3.0; // '\' (descending contour)
      } else {
        glyphIdx = uDensityCount + 2.0; // '/' (ascending contour)
      }
    } else if (luma < 0.036) {
      // Pure dark cutoff -> crisp negative space like real terminal ASCII!
      glyphIdx = 0.0;
    } else {
      float norm = clamp((shaped - 0.036) / 0.964, 0.0, 1.0);
      glyphIdx = 1.0 + floor(norm * (uDensityCount - 2.0) + 0.5);
      glyphIdx = clamp(glyphIdx, 1.0, uDensityCount - 1.0);
    }

    // Sample razor-sharp glyph mask from atlas
    vec2 atlasUv = vec2((glyphIdx + cellUv.x) / uTotalGlyphs, cellUv.y);
    float rawAlpha = texture2D(tAtlas, atlasUv).a;
    // Crisp high-DPI glyph strokes even at micro ULTRA resolution
    float glyphMask = smoothstep(0.16, 0.58, rawAlpha);

    // Final colorized typography on pure pitch-black void (zero muddy square boxes!)
    vec3 baseCol = isEdge ? mix(colC, edgeCol, 0.65) : colC;
    float colorLuma = isEdge ? max(shaped, 0.55) : shaped;
    vec3 inkColor = applyPalette(baseCol, colorLuma, uPalette);
    if (isEdge) inkColor *= 1.15;

    // Subtle interactive cursor luminance whisper (only illuminates existing glyphs)
    vec2 aspect = vec2(uResolution.x / uResolution.y, 1.0);
    float distMouse = length((vUv - uMouse) * aspect);
    float pointerBoost = 1.0 + exp(-distMouse * distMouse * 24.0) * 0.18;

    // Pure #000000 void + razor-sharp luminous characters
    vec3 asciiRgb = inkColor * glyphMask * pointerBoost;

    // Soft luminous halo: light gently bleeds around the glyphs (dreamy, not a terminal)
    vec3 halo = textureLod(tDiffuse, vUv, 4.0).rgb * 0.55 + textureLod(tDiffuse, vUv, 5.5).rgb * 0.45;
    float haloLuma = getLuma(halo);
    halo *= smoothstep(0.015, 0.22, haloLuma); // only light sources glow, flat areas stay crisp
    vec3 haloCol = uPalette < 0.5 ? halo : applyPalette(halo, haloLuma, uPalette) * haloLuma;
    asciiRgb += haloCol * uGlow;

    // Memory reveal: in front of a photo/video, the characters dissolve cell by cell
    // into the real picture (tReveal.rgb = sRGB photo, .a = reveal amount * soft edge)
    if (uRevealOn > 0.5) {
      float cellReveal = texture2D(tReveal, sampleUv).a;
      if (cellReveal > 0.002) {
        vec4 rv = texture2D(tReveal, vUv);
        float h = hash12(cellIndex);
        float on = smoothstep(h * 0.7, h * 0.7 + 0.3, cellReveal);
        // The picture first glows faintly behind the characters, then cell by cell becomes real
        vec3 underlay = rv.rgb * smoothstep(0.0, 0.8, cellReveal) * 0.5;
        asciiRgb = mix(asciiRgb + underlay, rv.rgb, on);
      }
    }

    // Real 3D image for smooth ASCII <-> Reality morph
    vec3 realRgb = sceneAt(vUv);
    vec3 finalRgb = mix(realRgb, asciiRgb, uAsciiMix);

    // Gentle radial vignette so edges stay deeply framed
    vec2 vigUv = vUv * 2.0 - 1.0;
    float vig = 1.0 - dot(vigUv, vigUv) * 0.18;
    finalRgb *= clamp(vig, 0.55, 1.0);

    gl_FragColor = vec4(finalRgb, 1.0);
  }
`;

export function createAsciiPostPass(renderer) {
  const { texture, totalCount, densityCount } = createGlyphAtlas();

  const postScene = new THREE.Scene();
  const postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10);
  postCamera.position.z = 1;

  const uniforms = {
    tDiffuse: { value: null },
    tAtlas: { value: texture },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uCellHeight: { value: 11.0 },
    uTotalGlyphs: { value: totalCount },
    uDensityCount: { value: densityCount },
    uTime: { value: 0 },
    uAsciiMix: { value: 1.0 },
    uPalette: { value: 0.0 },
    uMouse: { value: new THREE.Vector2(0.5, 0.5) },
    uVelocity: { value: 0 },
    tReveal: { value: null },
    uRevealOn: { value: 0 },
    uGlow: { value: 0.26 },
  };

  const material = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    uniforms,
    depthTest: false,
    depthWrite: false,
  });

  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  postScene.add(quad);

  // Scene target is mipmapped so the shader can read a cheap blurred version for the glow
  const target = new THREE.WebGLRenderTarget(1, 1, {
    minFilter: THREE.LinearMipmapLinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
    generateMipmaps: true,
  });

  // Reveal target: only the photo/video "reveal" meshes (layer 1) are drawn here
  const revealTarget = new THREE.WebGLRenderTarget(1, 1, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    format: THREE.RGBAFormat,
  });
  uniforms.tReveal.value = revealTarget.texture;
  const prevClear = new THREE.Color();

  function resize(width, height, dpr) {
    const pw = Math.max(1, Math.floor(width * dpr));
    const ph = Math.max(1, Math.floor(height * dpr));
    target.setSize(pw, ph);
    revealTarget.setSize(pw, ph);
    uniforms.uResolution.value.set(pw, ph);
  }

  function renderRevealPass(scene, camera) {
    const bg = scene.background;
    const prevAlpha = renderer.getClearAlpha();
    renderer.getClearColor(prevClear);

    scene.background = null;
    renderer.setClearColor(0x000000, 0);
    camera.layers.set(1);
    renderer.setRenderTarget(revealTarget);
    renderer.clear();
    renderer.render(scene, camera);
    camera.layers.set(0);

    scene.background = bg;
    renderer.setClearColor(prevClear, prevAlpha);
  }

  function render(scene, camera, revealActive = false) {
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    uniforms.tDiffuse.value = target.texture;

    if (revealActive) renderRevealPass(scene, camera);
    uniforms.uRevealOn.value = revealActive ? 1 : 0;

    renderer.setRenderTarget(null);
    renderer.render(postScene, postCamera);
  }

  return { uniforms, resize, render };
}
