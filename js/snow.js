// Soft snowfall drawn on a 2D canvas between the 3D world and the UI.
// Three depth layers: far flakes are small, slow and crisp; near ones are bigger,
// faster and blurred. Moving through the story (scroll / AUTO) makes the flakes
// stream outward from the centre, as if the camera were flying through the snow.

function makeFlakeSprite(size, core) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d");
  const r = size / 2;
  const grad = g.createRadialGradient(r, r, 0, r, r, r);
  grad.addColorStop(0, "rgba(255, 252, 246, 1)");
  grad.addColorStop(core, "rgba(255, 250, 240, 0.85)");
  grad.addColorStop(Math.min(0.98, core + 0.35), "rgba(240, 244, 255, 0.22)");
  grad.addColorStop(1, "rgba(240, 244, 255, 0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

export function createSnow(canvas) {
  const ctx = canvas.getContext("2d");
  const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  const crisp = makeFlakeSprite(32, 0.32);
  const soft = makeFlakeSprite(64, 0.08);

  let w = 0;
  let h = 0;
  let dpr = 1;
  let flakes = [];
  let intensity = 1;
  let intensityTarget = 1;
  let time = 0;

  const lerp = (a, b, t) => a + (b - a) * t;

  function spawn(f, fromTop) {
    f.z = Math.pow(Math.random(), 1.7); // most flakes far away, a few close
    f.r = lerp(0.9, 4.6, Math.pow(f.z, 1.5));
    f.speed = lerp(16, 66, f.z) * (0.8 + Math.random() * 0.4) * (reduceMotion ? 0.6 : 1);
    f.sway = lerp(5, 28, f.z) * (0.6 + Math.random() * 0.8);
    f.swayFreq = 0.18 + Math.random() * 0.45;
    f.phase = Math.random() * Math.PI * 2;
    f.alpha = lerp(0.35, 0.85, f.z) * (0.7 + Math.random() * 0.3);
    f.x = Math.random() * w;
    f.y = fromTop ? -f.r * 3 - Math.random() * 40 : Math.random() * h;
    f.fade = fromTop ? 1 : 0;
    return f;
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    const count = Math.round(Math.min(200, Math.max(60, (w * h) / 8500)) * (reduceMotion ? 0.5 : 1));
    while (flakes.length < count) {
      const f = spawn({ rank: Math.random() }, false);
      f.fade = 1;
      flakes.push(f);
    }
    flakes.length = count;
  }

  // 0..1: share of flakes that are falling (lighter during the memories, full at the start/end)
  function setIntensity(v) {
    intensityTarget = Math.max(0, Math.min(1, v));
  }

  // velocity: story progress per second (camera flying forward when > 0)
  function update(dt, velocity = 0) {
    time += dt;
    intensity += (intensityTarget - intensity) * Math.min(1, dt * 1.5);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    if (intensity < 0.003) return;

    const wind = (Math.sin(time * 0.07) * 9 + Math.sin(time * 0.23 + 1.3) * 4) * (reduceMotion ? 0.5 : 1);
    const fly = reduceMotion ? 0 : Math.max(-0.06, Math.min(0.06, velocity)) * 22;
    const cx = w * 0.5;
    const cy = h * 0.46;

    for (const f of flakes) {
      // Gentle fall with sway and a slow breeze
      f.y += f.speed * dt;
      f.x += (Math.sin(time * f.swayFreq * Math.PI * 2 + f.phase) * f.sway * 0.9 + wind * f.z) * dt;
      // Fly-through: flakes drift away from the centre while moving forward
      if (fly !== 0) {
        const k = fly * lerp(0.15, 1.0, f.z) * dt;
        f.x += (f.x - cx) * k;
        f.y += (f.y - cy) * k;
      }
      f.fade = Math.min(1, f.fade + dt * 1.6);

      const m = f.r * 3;
      if (f.y > h + m) spawn(f, true);
      else if (f.x < -m || f.x > w + m || f.y < -m * 12) spawn(f, false);

      const visible = Math.max(0, Math.min(1, (intensity - f.rank) * 6));
      if (visible <= 0) continue;
      const a = f.alpha * f.fade * visible;
      const near = f.z > 0.72;
      const size = f.r * (near ? 4.2 : 2.6);
      ctx.globalAlpha = near ? a * 0.75 : a;
      ctx.drawImage(near ? soft : crisp, f.x - size / 2, f.y - size / 2, size, size);
    }
    ctx.globalAlpha = 1;
  }

  resize();
  window.addEventListener("resize", resize);
  return { update, setIntensity };
}
