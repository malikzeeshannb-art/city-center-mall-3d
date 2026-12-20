/* ==========================================================================
   js/scene-3d.js
   The 3D luxury EXTERIOR of the building (Three.js r128, loaded from a CDN
   in index.html). Only used by facilities that set `exterior` in their data
   (the mall does, the gym does not).

   What is in the scene
   - the building and its whole site are loaded from  assets/grand-nexus.glb
     (Blender export: glass tower with gold trim, plaza, wall, palms, street
     lamps, parked cars, roads, city skyline). If that file cannot be loaded a
     simple fallback tower is shown instead.
   - added here: an animated FOUNTAIN (rising / falling water jets, falling
     drops and ripples) placed in the model's basin, moving road traffic with
     head / tail lights, lamp halos and light pools, sky, stars, sun / moon,
     fog, and a soft glow (bloom) so lit windows, gold trim and lamps shine
   - REAL TIME OF DAY: the device clock (plus the facility latitude and the
     date) gives the sun height, so the scene is day, dusk or night like
     outside. At dusk / night the facade, skyline windows, street lamps and
     car head / tail lights switch on. Colours come from the --ext-* tokens
     in css/variables.css; the Light / Dark UI theme only nudges brightness.
   - DRONE CAMERA: a slow orbit around the building. Touching the scene stops
     it at once; after 2 s without input it eases back in. Drag = rotate,
     pinch / wheel = zoom, two fingers / right mouse / Shift+drag = pan.

   Public API (window.AreaMap.scene3d):
     model()     "loading" | "ready" | "fallback"   (event scene3d:model {state})
     supported   true when Three.js + WebGL work (otherwise the app simply
                 stays on the floor map)
     reason      why it is not supported
     start() / stop()   run / pause the render loop (map-renderer.js calls
                 these when the view changes; nothing renders while hidden)
     resetView()        look at the building from the front again
     setHour(h|null)    pretend it is hour h (0-24); null = real clock
     mood()             { hour, phase, daylight, lit } right now
     camState()         { orbiting, idle, az, zoom } (for tests)
     Event sent:        scene3d:status {orbiting, phase}
     addLayer(layer) / removeLayer(id) / layers()   plug in your own 3D things
     loadModel(url, opts)   load an extra .glb (see EXTENSION POINTS)
     info()      { calls, triangles } for quick performance checks
   ========================================================================== */
(function () {
  "use strict";

  const AM = window.AreaMap;
  const D = AM.data;
  const bus = AM.bus;
  const host = document.getElementById("exterior");

  const api = { supported: false, reason: "", start() {}, stop() {}, resetView() {}, info: () => ({}) };
  AM.scene3d = api;

  if (!D.exterior || !host) { api.reason = "no exterior for this facility"; return; }
  if (!window.THREE) { api.reason = "Three.js did not load (offline?)"; return; }

  const T = window.THREE;
  const TAU = Math.PI * 2;

  /* ----- renderer (this is also the WebGL check) ----- */
  let renderer;
  try {
    renderer = new T.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  } catch (err) { api.reason = "WebGL is not available"; return; }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  host.appendChild(renderer.domElement);
  host.setAttribute("aria-label", "3D view of the " + D.name + " exterior. Drag to look around, pinch or scroll to zoom.");

  /* ----- glow (bloom) post-processing; falls back to a plain render if it cannot be set up ----- */
  let composer = null, bloom = null;
  function setupComposer() {
    if (!T.EffectComposer || !T.UnrealBloomPass || !T.RenderPass) return;
    try {
      const gl2 = renderer.capabilities.isWebGL2;
      const rt = new T.WebGLRenderTarget(256, 256, { type: T.HalfFloatType, format: T.RGBAFormat, samples: gl2 ? 4 : 0 });
      composer = new T.EffectComposer(renderer, rt);
      composer.addPass(new T.RenderPass(scene, camera));
      bloom = new T.UnrealBloomPass(new T.Vector2(256, 256), .5, .5, .8);
      composer.addPass(bloom);
    } catch (err) { composer = null; bloom = null; }
  }

  /* ----- small helpers ----- */
  const rootStyle = () => getComputedStyle(document.documentElement);
  const cssVar = (n) => rootStyle().getPropertyValue(n).trim();
  const cssColor = (n, fb) => new T.Color(cssVar(n) || fb);
  const cssNum = (n, fb) => { const v = parseFloat(cssVar(n)); return isFinite(v) ? v : fb; };
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const lerp = (a, b, t) => a + (b - a) * t;
  const frac = (n) => n - Math.floor(n);
  let seed = 20260;
  const rnd = () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const rr = (a, b) => a + (b - a) * rnd();

  const scene = new T.Scene();
  const camera = new T.PerspectiveCamera(38, 1, 1, 900);
  const dummy = new T.Object3D();
  const BASE = new T.Vector3(0, 18, 12);                                 /* the point the camera looks at (set from the model) */
  const tmpColor = new T.Color();
  setupComposer();

  /* every material that changes with the theme registers here */
  const themed = [];
  const std = (opts, theme) => { const m = new T.MeshStandardMaterial(opts); if (theme) themed.push([m, theme]); return m; };
  const basic = (opts, theme) => { const m = new T.MeshBasicMaterial(opts); if (theme) themed.push([m, theme]); return m; };

  /* ======================================================================
     1. TEXTURES (drawn with canvas; the building's own textures live in the .glb)
     ====================================================================== */
  function canvasTex(w, h, draw, repeat) {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    draw(c.getContext("2d"), w, h);
    const t = new T.CanvasTexture(c);
    t.anisotropy = 4;
    if (repeat) { t.wrapS = t.wrapT = T.RepeatWrapping; }
    return t;
  }

  /* ======================================================================
     2. MATERIALS
     ====================================================================== */
  /* generic materials: the fountain, vehicle / lamp glows and the emergency fallback building.
     (the building itself uses the materials stored in the .glb) */
  const M = {
    cream: std({ color: 0xece3cf, roughness: .55, metalness: .05 }),
    gold: std({ color: 0xd9a441, emissive: 0xffc255, roughness: .35, metalness: .7 }, (m, k) => { m.emissiveIntensity = .14 + .7 * k.glow; }),
    glass: std({ color: 0x0f1a28, roughness: .22, metalness: .55, emissive: 0xffc070 }, (m, k) => { m.emissiveIntensity = .2 + .9 * k.glow; m.color.setHex(0x0f1a28).lerp(new T.Color(0x4d7396), k.day); }),
    ground: std({ roughness: 1 }, (m, k) => m.color.copy(k.ground)),
    water: null,
    dropl: basic({ color: 0xdff6ff, transparent: true, opacity: .88 })
  };

  /* soft light shapes for the evening: halos, light pools, headlight beams */
  const glowTex = canvasTex(64, 64, (g) => {
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(.25, "rgba(255,255,255,.55)"); gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  });
  const beamTex = canvasTex(64, 128, (g, w, h) => {
    const gr = g.createLinearGradient(0, h, 0, 0);
    gr.addColorStop(0, "rgba(255,255,255,.95)"); gr.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    const gx = g.createLinearGradient(0, 0, w, 0);                       /* soft sides */
    gx.addColorStop(0, "rgba(0,0,0,0)"); gx.addColorStop(.5, "rgba(0,0,0,1)"); gx.addColorStop(1, "rgba(0,0,0,0)");
    g.globalCompositeOperation = "destination-in"; g.fillStyle = gx; g.fillRect(0, 0, w, h);
  });
  const glowMat = (Cls, extra, fn) => {
    const m = new Cls(Object.assign({ map: glowTex, transparent: true, blending: T.AdditiveBlending, depthWrite: false, opacity: 0 }, extra));
    themed.push([m, fn]); return m;
  };
  M.halo = glowMat(T.PointsMaterial, { color: 0xffd9a0, size: 5, sizeAttenuation: true }, (m, k) => { m.opacity = .6 * k.glow; });
  M.pool = glowMat(T.MeshBasicMaterial, { color: 0xffc878 }, (m, k) => { m.opacity = .32 * k.glow; });
  M.beam = glowMat(T.MeshBasicMaterial, { map: beamTex, color: 0xfff0c8, side: T.DoubleSide }, (m, k) => { m.opacity = .03 + .55 * k.glow; });
  M.carHalo = glowMat(T.SpriteMaterial, { color: 0xfff0c8 }, (m, k) => { m.opacity = .12 + .88 * k.glow; });
  M.tailHalo = glowMat(T.SpriteMaterial, { color: 0xff3a2a }, (m, k) => { m.opacity = .18 + .6 * k.glow; });

  /* ======================================================================
     3. SKY, LIGHTS, GROUND
     ====================================================================== */
  const sky = (() => {
    const geo = new T.SphereGeometry(520, 24, 16);
    const n = geo.attributes.position.count;
    geo.setAttribute("color", new T.BufferAttribute(new Float32Array(n * 3), 3));
    const m = new T.Mesh(geo, new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide, fog: false, depthWrite: false }));
    m.renderOrder = -10;
    scene.add(m);
    return m;
  })();

  const stars = (() => {
    const n = 380, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = rnd() * TAU, e = rr(.12, 1.25), r = 480;
      pos[i * 3] = Math.cos(a) * Math.cos(e) * r; pos[i * 3 + 1] = Math.sin(e) * r; pos[i * 3 + 2] = Math.sin(a) * Math.cos(e) * r;
    }
    const g = new T.BufferGeometry(); g.setAttribute("position", new T.BufferAttribute(pos, 3));
    const p = new T.Points(g, new T.PointsMaterial({ color: 0xffffff, size: 1.9, sizeAttenuation: false, transparent: true, fog: false, depthWrite: false }));
    scene.add(p);
    return p;
  })();

  const orb = new T.Mesh(new T.SphereGeometry(1, 20, 14), new T.MeshBasicMaterial({ fog: false }));   /* sun by day, moon by night */
  orb.position.set(-150, 150, -380);
  scene.add(orb);

  const hemi = new T.HemisphereLight(0xffffff, 0x445566, 1);
  const sun = new T.DirectionalLight(0xffffff, 1);
  sun.position.set(-60, 90, 80);
  const fountainLight = new T.PointLight(0xffd9a0, 1, 46, 2);
  fountainLight.position.set(0, 7, 25);
  scene.add(hemi, sun, fountainLight);

  const ground = new T.Mesh(new T.CircleGeometry(600, 48), M.ground);
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  const flat = (w, d, x, z, y, mat) => {                         /* flat floor patch */
    const m = new T.Mesh(new T.PlaneGeometry(w, d), mat);
    m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); scene.add(m); return m;
  };
  const box = (w, h, d, x, y, z, mat, parent) => {
    const m = new T.Mesh(new T.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z); (parent || scene).add(m); return m;
  };

  /* ======================================================================
     4. THE BUILDING = assets/grand-nexus.glb  (Blender export)
     The whole site comes from the file: tower, plaza, wall, palms, lamps,
     parked cars, roads and the city skyline. This module only adds
       - colour / glow handling for its materials (day <-> night),
       - the animated fountain (6.) and moving road traffic with head / tail lights,
       - glow halos + light pools on the street lamps.
     Swap the file with  exterior: { model: "assets/other.glb" }  in the facility data.
     If it cannot be loaded (offline, file://, bad file) a plain fallback tower is
     built instead, so the page never stays empty.
     ====================================================================== */
  const MODEL_URL = D.exterior.model || "assets/grand-nexus.glb";
  const model = { state: "loading", root: null, glows: [], envMats: [], focus: new T.Box3(new T.Box3().min, new T.Box3().max) };
  const traffic = [];                        /* moving road cars: { node, ax, dir, speed } */
  const FOCUS = { c: new T.Vector3(0, 20, 12), w: 52, h: 46 };   /* what the camera frames (set again once the model is in) */

  /* emissive materials of the .glb: [strength by day, extra strength at night].
     Result = emissiveIntensity (can pass 1: the bloom pass turns the hot parts into glow) */
  const GLOW = {
    Interior_Warm: [.2, .8], Gold_Glow_Trim: [.34, .85], Sign_Text_Glow: [.6, .9], Lamp_Glow: [.25, 1.5],
    City_Windows: [.08, .7], Taillight: [.7, 1.2], Water_Fountain: [0, 0]
  };

  const CAR_LIFT = { Car_Black: [0x2a313c, .9], Car_Glass: [0x23323f, .85], Car_Silver: [0xc4cad2, .35], Car_White: [0xf2f2ee, .4], Car_Red: [0xb3201f, .5], Car_Yellow: [0xf0b81c, .35] };

  /* the .glb stores LINEAR colours; this scene renders colours as authored (no gamma step),
     so convert once and keep textures as plain bytes. */
  function prepMaterial(m) {
    if (m.color && m.color.convertLinearToSRGB) m.color.convertLinearToSRGB();
    if (m.emissive && m.emissive.convertLinearToSRGB) m.emissive.convertLinearToSRGB();
    ["map", "emissiveMap", "roughnessMap", "metalnessMap"].forEach((k) => { if (m[k]) { m[k].encoding = T.LinearEncoding; m[k].anisotropy = 4; m[k].needsUpdate = true; } });
    if (m.color) m.userData.base = m.color.clone();               /* mood darkens / lightens it later */
    const lift = CAR_LIFT[m.name];                                /* near-black car paint reads as a hole: lift it to dark grey / navy */
    if (lift && m.color) { m.color.lerp(new T.Color(lift[0]), lift[1]); m.userData.base.copy(m.color); m.userData.shade = 1.15; }
    if (m.transparent) m.depthWrite = false;
    m.needsUpdate = true;
    const g = GLOW[m.name];
    if (g) model.glows.push({ m, base: g[0], gain: g[1] });
    if (m.isMeshStandardMaterial) model.envMats.push(m);
  }

  /* street lamp halos + light pools, found by name in the model */
  function lampLights(root) {
    const pts = [], pools = [];
    root.traverse((o) => { if (/^Lamp_\d+$/.test(o.name)) { const p = new T.Vector3(); o.getWorldPosition(p); pts.push(p.x, p.y + 6.8, p.z); pools.push([p.x, p.y, p.z]); } });
    if (!pts.length) return;
    const halo = new T.BufferGeometry(); halo.setAttribute("position", new T.Float32BufferAttribute(pts, 3));
    const pool = new T.InstancedMesh(new T.PlaneGeometry(1, 1), M.pool, pools.length);
    pools.forEach(([x, y, z], i) => { dummy.position.set(x, y + .32, z); dummy.rotation.set(-Math.PI / 2, 0, 0); dummy.scale.set(12, 12, 1); dummy.updateMatrix(); pool.setMatrixAt(i, dummy.matrix); });
    pool.frustumCulled = false;
    scene.add(pool, new T.Points(halo, M.halo));
  }

  /* ======================================================================
     4b. SKYLINE + CARS (built here, the .glb's blocky versions are hidden)
     - skyline: ~90 towers of different heights with window grids; every
       window is lit or dark at random (warm and cool whites), so the
       city looks lived in by day and glows at night.
     - cars: a body, a sloped cabin with glass, four wheels, head lights and
       tail lights. The parked cars keep their places from the .glb; the
       moving traffic is built here and drives on four lanes (two each way).
     ====================================================================== */
  const mkRng = (n) => () => { n |= 0; n = (n + 0x6d2b79f5) | 0; let t = Math.imul(n ^ (n >>> 15), 1 | n); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

  const TILE_COLS = 6, TILE_ROWS = 12, WIN_W = 3.4, WIN_H = 3.6;        /* one texture tile = 6 x 12 windows */
  function facadeTextures(kind, seedN) {
    const r = mkRng(seedN), CW = 40, W = TILE_COLS * CW, H = TILE_ROWS * CW;
    const wall = { sand: "#c9b89b", concrete: "#9aa3ad", glass: "#6f8ea8", brick: "#a8745c" }[kind];
    const glassC = { sand: "#3a4a5c", concrete: "#334456", glass: "#1f3447", brick: "#2f3d4c" }[kind];
    const d = document.createElement("canvas"); d.width = W; d.height = H;
    const e = document.createElement("canvas"); e.width = W; e.height = H;
    const g = d.getContext("2d"), ge = e.getContext("2d");
    g.fillStyle = wall; g.fillRect(0, 0, W, H);
    ge.fillStyle = "#000"; ge.fillRect(0, 0, W, H);
    for (let row = 0; row < TILE_ROWS; row++) {
      for (let col = 0; col < TILE_COLS; col++) {
        const x = col * CW + 6, y = row * CW + 7, w = CW - 12, h = CW - 16;
        g.fillStyle = glassC; g.fillRect(x, y, w, h);
        const gl = g.createLinearGradient(x, y, x, y + h);                  /* sky reflection on the glass */
        gl.addColorStop(0, "rgba(180,215,245,.28)"); gl.addColorStop(1, "rgba(180,215,245,0)");
        g.fillStyle = gl; g.fillRect(x, y, w, h);
        if (r() < .42) {                                                    /* this window is lit */
          const warm = r() < .78, c = warm ? ["#ffd48a", "#ffe3b0", "#ffc76a"][(r() * 3) | 0] : "#cfe6ff";
          g.fillStyle = c; g.globalAlpha = .55; g.fillRect(x, y, w, h); g.globalAlpha = 1;
          ge.fillStyle = c; ge.fillRect(x, y, w, h);
          if (r() < .35) { g.fillStyle = "rgba(0,0,0,.25)"; g.fillRect(x + w * .6, y, w * .4, h); ge.fillStyle = "rgba(0,0,0,.45)"; ge.fillRect(x + w * .6, y, w * .4, h); }   /* a curtain */
        }
      }
      if (row % 3 === 2) { g.fillStyle = "rgba(255,255,255,.14)"; g.fillRect(0, row * CW + CW - 4, W, 3); g.fillStyle = "rgba(0,0,0,.22)"; g.fillRect(0, row * CW + CW - 1, W, 2); }   /* floor slab line */
    }
    for (let col = 1; col < TILE_COLS; col++) { g.fillStyle = "rgba(0,0,0,.18)"; g.fillRect(col * CW - 1, 0, 2, H); }                    /* mullions */
    const tex = (c) => { const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 4; t.encoding = T.LinearEncoding; return t; };
    return { map: tex(d), emissiveMap: tex(e) };
  }

  function mergeGeos(list) {
    let n = 0; list.forEach((g) => { n += g.attributes.position.count; });
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), uv = new Float32Array(n * 2), idx = [];
    let o = 0;
    list.forEach((g) => {
      pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); uv.set(g.attributes.uv.array, o * 2);
      const gi = g.index.array; for (let i = 0; i < gi.length; i++) idx.push(gi[i] + o);
      o += g.attributes.position.count;
    });
    const m = new T.BufferGeometry();
    m.setAttribute("position", new T.BufferAttribute(pos, 3)); m.setAttribute("normal", new T.BufferAttribute(nor, 3)); m.setAttribute("uv", new T.BufferAttribute(uv, 2));
    m.setIndex(idx); return m;
  }

  function tower(w, h, d, x, z, r) {
    const g = new T.BoxGeometry(w, h, d); const uv = g.attributes.uv;
    const u0 = r(), v0 = r();
    for (let f = 0; f < 6; f++) {
      const fw = f < 2 ? d : w;                                                  /* px/nx faces are d wide, pz/nz are w wide */
      for (let i = 0; i < 4; i++) {
        const k = f * 4 + i, u = uv.getX(k), v = uv.getY(k);
        if (f === 2 || f === 3) uv.setXY(k, .02, .02);                           /* roof and floor: plain wall */
        else uv.setXY(k, u0 + u * fw / (TILE_COLS * WIN_W), v0 + v * h / (TILE_ROWS * WIN_H));
      }
    }
    g.translate(x, h / 2, z); return g;
  }

  function buildSkyline() {
    const r = mkRng(777), kinds = ["sand", "concrete", "glass", "brick"], parts = { sand: [], concrete: [], glass: [], brick: [] };
    for (let gx = -300; gx <= 300; gx += 34) for (let gz = -300; gz <= 140; gz += 34) {
      const x = gx + (r() - .5) * 20, z = gz + (r() - .5) * 20;
      if (Math.hypot(x, z - 25) < 175 || (Math.abs(x) < 150 && z > -80) || z > 118) continue;           /* keep the site and the camera's orbit clear */
      if (r() < .12) continue;                                                              /* a few gaps: parks and plazas */
      const kind = kinds[(r() * 4) | 0], w = 14 + r() * 20, d = 14 + r() * 16, far = Math.hypot(x, z - 25) / 300;
      const h = 26 + Math.pow(r(), 1.6) * 92 * (.6 + far * .7);
      parts[kind].push(tower(w, h, d, x, z, r));
      if (h > 55 && r() < .5) parts[kind].push(tower(w * .6, h * .22, d * .6, x, z, r).translate(0, h, 0));           /* stepped top */
      if (h > 80 && r() < .5) { const a = new T.BoxGeometry(.7, 14, .7); a.translate(x, h + 7, z); parts[kind].push(a); }  /* antenna */
    }
    const grp = new T.Group();
    kinds.forEach((kind, i) => {
      if (!parts[kind].length) return;
      const tx = facadeTextures(kind, 40 + i * 7);
      const mat = new T.MeshStandardMaterial({ map: tx.map, emissiveMap: tx.emissiveMap, emissive: 0xffffff, color: 0xffffff, roughness: .5, metalness: .18 });
      mat.userData.base = new T.Color(0xffffff);
      model.glows.push({ m: mat, base: .5, gain: .75 }); model.envMats.push(mat);
      const mesh = new T.Mesh(mergeGeos(parts[kind]), mat); mesh.frustumCulled = false; grp.add(mesh);
    });
    scene.add(grp); model.skyline = grp;
  }

  /* ---- a car, drawn as five small shapes merged into two pieces ---- */
  function prism(profile, zh, col) {                                                  /* side silhouette (x, y) pushed across the width */
    const pos = [], colr = [], n = profile.length;
    const tri = (a, b, c) => { [a, b, c].forEach((p) => { pos.push(p[0], p[1], p[2]); colr.push(col.r, col.g, col.b); }); };
    for (let i = 1; i < n - 1; i++) { tri([profile[0][0], profile[0][1], zh], [profile[i][0], profile[i][1], zh], [profile[i + 1][0], profile[i + 1][1], zh]); tri([profile[0][0], profile[0][1], -zh], [profile[i + 1][0], profile[i + 1][1], -zh], [profile[i][0], profile[i][1], -zh]); }
    for (let i = 0; i < n; i++) { const a = profile[i], b = profile[(i + 1) % n]; tri([a[0], a[1], zh], [a[0], a[1], -zh], [b[0], b[1], -zh]); tri([a[0], a[1], zh], [b[0], b[1], -zh], [b[0], b[1], zh]); }
    return { pos, colr };
  }
  function boxPart(x0, x1, y0, y1, z0, z1, col) {
    const p = [], c = []; const V = (x, y, z) => [x, y, z];
    const f = (a, b, cc, d) => { [a, b, cc, a, cc, d].forEach((q) => { p.push(...q); c.push(col.r, col.g, col.b); }); };
    f(V(x1, y0, z0), V(x1, y1, z0), V(x1, y1, z1), V(x1, y0, z1)); f(V(x0, y0, z1), V(x0, y1, z1), V(x0, y1, z0), V(x0, y0, z0));
    f(V(x0, y1, z0), V(x0, y1, z1), V(x1, y1, z1), V(x1, y1, z0)); f(V(x0, y0, z1), V(x0, y0, z0), V(x1, y0, z0), V(x1, y0, z1));
    f(V(x0, y0, z1), V(x1, y0, z1), V(x1, y1, z1), V(x0, y1, z1)); f(V(x1, y0, z0), V(x0, y0, z0), V(x0, y1, z0), V(x1, y1, z0));
    return { pos: p, colr: c };
  }
  function cylPart(cx, cy, cz, rad, wid, col) {                                       /* wheel axis along z */
    const p = [], c = [], seg = 10;
    for (let i = 0; i < seg; i++) {
      const a0 = i / seg * 6.2832, a1 = (i + 1) / seg * 6.2832, x0 = cx + Math.cos(a0) * rad, y0 = cy + Math.sin(a0) * rad, x1 = cx + Math.cos(a1) * rad, y1 = cy + Math.sin(a1) * rad;
      [[x0, y0, cz + wid], [x1, y1, cz + wid], [x1, y1, cz - wid], [x0, y0, cz + wid], [x1, y1, cz - wid], [x0, y0, cz - wid],
       [cx, cy, cz + wid], [x1, y1, cz + wid], [x0, y0, cz + wid], [cx, cy, cz - wid], [x0, y0, cz - wid], [x1, y1, cz - wid]].forEach((q) => { p.push(...q); c.push(col.r, col.g, col.b); });
    }
    return { pos: p, colr: c };
  }
  function joinParts(parts) {
    const pos = [], col = []; parts.forEach((q) => { for (let i = 0; i < q.pos.length; i++) pos.push(q.pos[i]); for (let i = 0; i < q.colr.length; i++) col.push(q.colr[i]); });
    const g = new T.BufferGeometry();
    g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setAttribute("color", new T.Float32BufferAttribute(col, 3)); g.computeVertexNormals(); return g;
  }
  const CAR_COLORS = [0xf1f1ee, 0xf1f1ee, 0xc3c9d1, 0xc3c9d1, 0x39414e, 0x2c3340, 0xb3201f, 0xb3201f, 0x1f4a8a, 0xf0b81c, 0x6b7280, 0xc9b27c];
  const carGeo = {};
  function carBody(hex) {
    if (carGeo[hex]) return carGeo[hex];
    const body = new T.Color(hex), glass = new T.Color(0x18222d), tyre = new T.Color(0x101113), rim = new T.Color(0xb9c0c8), dark = new T.Color(0x14161a);
    const parts = [
      prism([[-2.4, .25], [2.4, .25], [2.45, .55], [2.2, .74], [1.0, .82], [-1.8, .84], [-2.42, .72]], .95, body),     /* lower body: low nose, short tail */
      prism([[-1.55, .82], [-.9, 1.36], [.55, 1.36], [1.25, .82]], .82, glass),                                        /* cabin: sloped windscreen and rear window */
      boxPart(-.88, .5, 1.36, 1.42, -.8, .8, body),                                                                    /* roof */
      boxPart(-2.3, 2.3, .22, .32, -.9, .9, dark)                                                                      /* dark underbody, gives the car weight */
    ];
    [[1.55, .87], [1.55, -.87], [-1.5, .87], [-1.5, -.87]].forEach(([x, z]) => { parts.push(cylPart(x, .37, z, .37, .12, tyre)); parts.push(cylPart(x, .37, z + Math.sign(z) * .1, .22, .04, rim)); });
    return (carGeo[hex] = joinParts(parts));
  }
  let headGeo, tailGeo;
  function lightGeos() {
    if (headGeo) return;
    const w = new T.Color(1, 1, 1), rd = new T.Color(1, 1, 1);
    headGeo = joinParts([boxPart(2.38, 2.47, .55, .68, .55, .88, w), boxPart(2.38, 2.47, .55, .68, -.88, -.55, w)]);
    tailGeo = joinParts([boxPart(-2.47, -2.38, .62, .74, .55, .9, rd), boxPart(-2.47, -2.38, .62, .74, -.9, -.55, rd)]);
  }
  const carMat = new T.MeshStandardMaterial({ vertexColors: true, roughness: .32, metalness: .55 });
  carMat.userData.base = new T.Color(0xffffff);
  const headMat = new T.MeshStandardMaterial({ color: 0xfff4d6, emissive: 0xfff0c8, emissiveIntensity: 1 });
  const tailMat = new T.MeshStandardMaterial({ color: 0xff3328, emissive: 0xff2a1a, emissiveIntensity: 1 });

  function makeCar(hex, moving) {
    lightGeos();
    const c = new T.Group();
    c.add(new T.Mesh(carBody(hex), carMat), new T.Mesh(headGeo, headMat), new T.Mesh(tailGeo, tailMat));
    [-.62, .62].forEach((z) => {                                                    /* soft lamp halos (strongest after dark) */
      const hh = new T.Sprite(M.carHalo); hh.position.set(2.5, .62, z); hh.scale.set(moving ? 2.4 : 1.7, moving ? 2.4 : 1.7, 1);
      const th = new T.Sprite(M.tailHalo); th.position.set(-2.5, .68, z); th.scale.set(moving ? 1.9 : 1.4, moving ? 1.9 : 1.4, 1);
      c.add(hh, th);
    });
    return c;
  }

  /* four lanes: two drive one way, two the other (z, direction) */
  const LANES = [[91.5, 1, 9.5], [97.5, -1, 8], [103.5, 1, 11], [109.5, -1, 7.5]];
  function buildCars(root) {
    carMat.userData.shade = 1.1; model.envMats.push(carMat); model.glows.push({ m: headMat, base: .55, gain: 1.3 }, { m: tailMat, base: .7, gain: 1.1 });
    const beamG = new T.PlaneGeometry(3.4, 11), bp = beamG.attributes.position;
    for (let i = 0; i < bp.count; i++) bp.setX(i, bp.getX(i) * (.45 + .55 * (bp.getY(i) + 5.5) / 11));
    beamG.rotateX(Math.PI / 2); beamG.rotateY(Math.PI / 2);
    const r = mkRng(99), pick = () => CAR_COLORS[(r() * CAR_COLORS.length) | 0], old = [];
    root.traverse((o) => { if (/^Car(\.?\d+)?$/.test(o.name)) old.push(o); });
    const parked = new T.Group(); root.add(parked);
    old.forEach((o) => {                                                          /* same place, same direction, nicer car */
      if (o.position.z > 80) { o.visible = false; return; }                       /* the .glb's road cars are replaced by the lanes below */
      o.visible = false;
      const c = makeCar(pick(), false); c.position.copy(o.position); c.quaternion.copy(o.quaternion); c.scale.copy(o.scale);
      c.position.y = o.position.y; parked.add(c);
    });
    /* the living world (js/scene-life.js): ring road traffic, gates, people, birds, sea. Old straight lanes stay as a fallback. */
    if (AM.sceneLife && AM.sceneLife.build({ T, scene, camera, root, themed, M, orb, mkRng, makeCar, CAR_COLORS, env: () => model.env })) return;
    const span = 240, gap = 30;
    LANES.forEach(([z, dir, speed]) => {
      const n = Math.floor(span / gap);
      for (let i = 0; i < n; i++) {
        const c = makeCar(pick(), true);
        const x = -span / 2 + i * gap + (r() - .5) * 10;                         /* even spacing + small jitter: the same speed in one lane means no overlap, ever */
        c.position.set(x, .11, z + (r() - .5) * .8); c.rotation.y = dir > 0 ? 0 : Math.PI;
        const beam = new T.Mesh(beamG, M.beam); beam.position.set(2.5 + 5.5, -.04, 0); c.add(beam);
        root.add(c);
        traffic.push({ node: c, ax: "x", dir, speed: speed * (.96 + r() * .08), wrap: span / 2 });
      }
    });
  }

  function frameFocus(box) {
    const c = box.getCenter(new T.Vector3()), sz = box.getSize(new T.Vector3());
    FOCUS.c.copy(c); FOCUS.w = Math.max(sz.x, sz.z) * 1.02; FOCUS.h = sz.y;
    BASE.set(c.x, sz.y * .3, c.z);                                       /* look a bit below the middle: more plaza, less sky */
  }

  function buildFallback() {                                    /* plain stepped tower + plaza (only if the .glb fails) */
    const g = new T.Group();
    const levels = 7;
    for (let i = 0; i < levels; i++) {
      const w = 30 - i * 1.6, h = 5, y = i * (h + .6);
      const slab = new T.Mesh(new T.BoxGeometry(w + 1.4, .6, 24), M.cream); slab.position.y = y; g.add(slab);
      const body = new T.Mesh(new T.BoxGeometry(w, h, 22.6), M.glass); body.position.y = y + .3 + h / 2; g.add(body);
      const trim = new T.Mesh(new T.BoxGeometry(w + 1.6, .35, 24.2), M.gold); trim.position.y = y + .75; g.add(trim);
    }
    const plaza = new T.Mesh(new T.CylinderGeometry(24, 24, .5, 48), M.cream); plaza.position.set(0, .1, 26); g.add(plaza);
    scene.add(g); model.root = g; ground.visible = true;
    basinProps.forEach((m) => { m.visible = true; });
    frameFocus(new T.Box3(new T.Vector3(-16, 0, -12), new T.Vector3(16, 44, 36)));
  }

  /* The file has flat "fill" discs inside the fountain basin (gold rings + a stone lid, just under the rim).
     They look like a static yellow water blob, so cut those triangles out: only the stone basin wall, the
     gold rim and the real floor stay. The animated water (6.) shows instead. */
  function carveBasin(root, cx, cz, radius) {
    const v = new T.Vector3();
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      const mn = o.isMesh && o.material && o.material.name;
      if ((mn !== "Gold_Glow_Trim" && mn !== "Plaza_Stone") || !o.geometry.index) return;
      const pos = o.geometry.attributes.position, idx = o.geometry.index.array, keep = [];
      const cen = (i) => v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).clone();
      for (let k = 0; k < idx.length; k += 3) {
        const a = cen(idx[k]), b = cen(idx[k + 1]), c = cen(idx[k + 2]);
        const x = (a.x + b.x + c.x) / 3 - cx, z = (a.z + b.z + c.z) / 3 - cz, y = (a.y + b.y + c.y) / 3;
        const fill = Math.hypot(x, z) < radius && y > .55 && y < .95 && Math.max(a.y, b.y, c.y) - Math.min(a.y, b.y, c.y) < .05;   /* flat + inside + at rim height */
        if (!fill) keep.push(idx[k], idx[k + 1], idx[k + 2]);
      }
      if (keep.length !== idx.length) o.geometry.setIndex(keep);
    });
  }

  function setModelState(state, err) {
    model.state = state;
    if (err) console.warn("scene3d: could not load " + MODEL_URL + " - using the simple fallback building.", err);
    bus.emit("scene3d:model", { state });
  }

  function onModel(gltf) {
    const root = gltf.scene;
    const mats = new Set();
    root.traverse((o) => { if (o.isMesh) { (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => mats.add(m)); } });
    mats.forEach(prepMaterial);
    /* the file's static fountain water is replaced by the animated one (6.) */
    const water = [];
    root.traverse((o) => { if (o.isMesh && o.material && o.material.name === "Water_Fountain") water.push(o); });
    scene.add(root);
    root.updateMatrixWorld(true);
    /* centre + size: what the camera frames = tower + fountain plaza */
    const focus = new T.Box3();
    root.traverse((o) => { if (o.isMesh && o.material && /^(Gold_Metal|Glass_Reflective|Interior_Warm|Water_Fountain)$/.test(o.material.name)) focus.expandByObject(o); });
    if (focus.isEmpty()) focus.expandByObject(root);
    const size = focus.getSize(new T.Vector3());
    const fit = clamp(43 / Math.max(.001, size.y), .02, 50);       /* model is authored ~43 tall; rescale odd exports */
    if (Math.abs(fit - 1) > .05) { root.scale.setScalar(fit); root.updateMatrixWorld(true); focus.makeEmpty(); root.traverse((o) => { if (o.isMesh && o.material && /^(Gold_Metal|Glass_Reflective|Interior_Warm|Water_Fountain)$/.test(o.material.name)) focus.expandByObject(o); }); }
    if (water.length) {
      const wb = new T.Box3(); water.forEach((o) => wb.expandByObject(o));
      const wc = wb.getCenter(new T.Vector3()), ws = wb.getSize(new T.Vector3());
      water.forEach((o) => { o.visible = false; });
      carveBasin(root, wc.x, wc.z, Math.max(ws.x, ws.z) / 2 * 1.02);
      placeFountain(wc.x, wc.z, wb.min.y, Math.max(ws.x, ws.z) / 2);
    }
    ground.visible = false;
    model.root = root;
    focus.expandByPoint(new T.Vector3(-30, 0, 50)); focus.expandByPoint(new T.Vector3(30, 0, 50));   /* include the fountain plaza + first parking rows */
    frameFocus(focus);
    lampLights(root);
    root.traverse((o) => { if (o.isMesh && o.material && o.material.name === "City_Windows") o.visible = false; });     /* the .glb's flat skyline: replaced by buildSkyline() */
    buildSkyline();
    buildCars(root);
    setModelState("ready");
    applyMood();
  }

  (function load() {
    if (!T.GLTFLoader) { buildFallback(); setModelState("fallback", "GLTFLoader (vendor/three-addons.js) is missing"); return; }
    try {
      new T.GLTFLoader().load(MODEL_URL, (gltf) => { try { onModel(gltf); } catch (err) { if (!model.root) buildFallback(); setModelState("fallback", err); applyMood(); } },
        undefined, (err) => { buildFallback(); setModelState("fallback", err); applyMood(); });
    } catch (err) { buildFallback(); setModelState("fallback", err); }
  })();

  /* ======================================================================
     6. THE FOUNTAIN
     ====================================================================== */
  let FX = 0, FZ = 24, BASIN = 5.2, WATER_Y = .82, NOZZLE_Y = .95;
  const G = 14;
  const fountain = new T.Group();
  fountain.position.set(FX, 0, FZ);
  scene.add(fountain);
  let waterMesh;
  const basinProps = [];                       /* stone basin: only drawn when the .glb is not there */

  (function basin() {
    const add = (m) => { basinProps.push(m); fountain.add(m); return m; };
    const wall = add(new T.Mesh(new T.CylinderGeometry(BASIN + .4, BASIN + .55, .95, 56), M.cream)); wall.position.y = .47;
    const rim = add(new T.Mesh(new T.TorusGeometry(BASIN + .4, .13, 8, 72), M.gold)); rim.rotation.x = Math.PI / 2; rim.position.y = .96;
    const step = add(new T.Mesh(new T.CylinderGeometry(BASIN + 1.5, BASIN + 1.6, .3, 56), M.cream)); step.position.y = .15;
    const ped = add(new T.Mesh(new T.CylinderGeometry(.8, 1.1, .8, 20), M.cream)); ped.position.y = .85;
    const pr = add(new T.Mesh(new T.TorusGeometry(.85, .07, 6, 28), M.gold)); pr.rotation.x = Math.PI / 2; pr.position.y = 1.25;
    basinProps.forEach((m) => { m.visible = false; });

    /* water surface: shader draws the ripples */
    M.water = new T.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uDeep: { value: new T.Color(0x0b4c7c) }, uLite: { value: new T.Color(0x4fc6ff) }, uGlow: { value: 1 }, uR: { value: 1 } },
      vertexShader: "varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: [
        "varying vec2 vP; uniform float uTime, uGlow, uR; uniform vec3 uDeep, uLite;",
        "void main(){",
        "  float r = length(vP) / uR;",
        "  float w = sin(r*40.0 - uTime*3.3) * exp(-pow((r-0.80)*5.5, 2.0));",       /* where the arcs land */
        "  w += 0.8*sin(r*32.0 - uTime*2.7) * exp(-pow((r-0.43)*7.0, 2.0));",         /* inner ring */
        "  w += 0.9*sin(r*27.0 - uTime*4.2) * exp(-r*r*7.0);",                        /* centre jet */
        "  w += 0.22*sin(vP.x*2.9 + uTime*1.3) * sin(vP.y*2.6 - uTime*1.1);",         /* gentle swell */
        "  vec3 c = mix(uDeep, uLite, clamp(0.28 + 0.3*r + 0.22*w, 0.0, 1.0));",
        "  c += uLite * pow(max(w, 0.0), 3.0) * 0.45;",                                /* bright crests */
        "  c *= 0.55 + 0.6*uGlow;",
        "  gl_FragColor = vec4(c, 1.0);",
        "}"
      ].join("\n")
    });
    waterMesh = new T.Mesh(new T.CircleGeometry(1, 64), M.water);
    waterMesh.rotation.x = -Math.PI / 2; waterMesh.position.y = WATER_Y; waterMesh.scale.setScalar(BASIN); fountain.add(waterMesh);
  })();
  /* move / size the fountain (the .glb tells us where its basin is) */
  function placeFountain(x, z, y, radius) {
    FX = x; FZ = z; fountain.position.set(x, 0, z);
    BASIN = radius * 1.08; WATER_Y = y - .17; NOZZLE_Y = WATER_Y + .1;        /* fill the stone basin up to its wall, just under the rim */
    waterMesh.position.y = WATER_Y; waterMesh.scale.setScalar(BASIN);
    fountainLight.position.set(x, 7, z);
    basinProps.forEach((m) => { m.visible = false; });
  }

  /* jets: 1 tall centre + 8 inner + 12 outer arcs. Each jet is a stream of drops on a parabola */
  const jets = [{ n: 44, vy: 14.5, vh: 0, dx: 0, dz: 0, period: 5.4, amp: .42, size: .15, off: 0 }];
  for (let i = 0; i < 8; i++) { const a = i / 8 * TAU + .2; jets.push({ n: 28, vy: 11.2, vh: 1.9, dx: Math.cos(a), dz: Math.sin(a), period: 4.3, amp: .26, size: .11, off: i * .125 }); }
  for (let i = 0; i < 12; i++) { const a = i / 12 * TAU; jets.push({ n: 30, vy: 9.3, vh: 4.2, dx: Math.cos(a), dz: Math.sin(a), period: 3.6 + (i % 3) * .35, amp: .24, size: .11, off: i * .083 }); }
  const dropCount = jets.reduce((s, j) => s + j.n, 0);
  const drops = new T.InstancedMesh(new T.SphereGeometry(1, 6, 5), M.dropl, dropCount);
  drops.frustumCulled = false;
  fountain.add(drops);

  let reduceMotion = false;
  try { reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (_) { /* ignore */ }

  function updateFountain(time) {
    const speed = reduceMotion ? .5 : 1;
    let i = 0;
    for (let ji = 0; ji < jets.length; ji++) {
      const j = jets[ji];
      /* the jet breathes: it rises and falls on its own slow rhythm */
      const f = 1 - j.amp + j.amp * (.5 + .5 * Math.sin(TAU * (time * speed / j.period + ji * .137)));
      const vy = j.vy * f, vh = j.vh * f, T0 = 2 * vy / G, rate = G / (2 * j.vy);
      for (let k = 0; k < j.n; k++) {
        const s = frac(time * speed * rate + k / j.n + j.off);
        const t = s * T0;
        const y = NOZZLE_Y + vy * t - .5 * G * t * t;
        const sz = j.size * (s < .05 ? s / .05 : s > .92 ? (1 - s) / .08 : 1);
        dummy.position.set(j.dx * vh * t, Math.max(y, WATER_Y), j.dz * vh * t);
        dummy.scale.set(sz, sz * 1.5, sz); dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix(); drops.setMatrixAt(i++, dummy.matrix);
      }
    }
    drops.instanceMatrix.needsUpdate = true;
    M.water.uniforms.uTime.value = time * speed;
  }


  /* ======================================================================
     7. TIME OF DAY
     The device clock + the facility latitude + today's date give the sun
     height. From it: daylight (0 night .. 1 day), lit (how much the lights
     are on: they start in the late afternoon) and twilight (orange horizon).
     No clock? We assume bright daytime.
     ====================================================================== */
  const RAD = Math.PI / 180;
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  let hourOverride = null;

  function localHour() {
    if (hourOverride != null) return hourOverride;
    try {
      const n = new Date(), h = n.getHours() + n.getMinutes() / 60 + n.getSeconds() / 3600;
      if (isFinite(h)) return h;
    } catch (_) { /* fall through */ }
    return 12;
  }
  function dayOfYear() {
    try { const n = new Date(); return Math.floor((n - new Date(n.getFullYear(), 0, 0)) / 864e5); } catch (_) { return 172; }
  }
  function sunElevation(hour) {                                      /* degrees above the horizon */
    const lat = clamp(Number(D.geo && D.geo.lat) || 24, -65, 65) * RAD;
    const dec = 23.44 * RAD * Math.sin(TAU * (284 + dayOfYear()) / 365);
    const s = Math.sin(lat) * Math.sin(dec) + Math.cos(lat) * Math.cos(dec) * Math.cos((hour - 12) * 15 * RAD);
    return Math.asin(clamp(s, -1, 1)) / RAD;
  }
  /* Daylight is the default for every visitor (exterior.timeOfDay: "day"). Set "auto" in the facility
     data to follow the device clock again (dusk / night lights). setHour() always wins (for testing). */
  const AUTO_TIME = D.exterior.timeOfDay === "auto";
  function readClock() {
    if (!AUTO_TIME && hourOverride == null) return { hour: 13, e: 58, d: 1, lit: 0, tw: 0, phase: "Daytime" };
    const hour = localHour(), e = sunElevation(hour);
    const d = smooth(-6, 12, e), lit = 1 - smooth(2, 16, e), tw = Math.exp(-Math.pow((e - 2) / 8, 2));
    const phase = d > .85 ? "Daytime" : d < .12 ? "Night" : hour < 12 ? "Morning" : "Evening";
    return { hour, e, d, lit, tw, phase };
  }
  const tgt = readClock(), cur = Object.assign({}, tgt);
  let clockT = 0;

  /* palettes from css/variables.css (fallbacks keep the scene alive if a token is missing) */
  const FB = {
    day: { "sky-top": "#5fa8ec", "sky-hor": "#dcebf8", ground: "#a3b3a2", road: "#59606c", plaza: "#e6dcc6", hedge: "#2f6a35", "water-deep": "#2b93c8", "water-lite": "#a6e4f7", "sun-col": "#fff1cf" },
    night: { "sky-top": "#030818", "sky-hor": "#1d2e54", ground: "#101725", road: "#171d2a", plaza: "#2d2b2c", hedge: "#1f4d2c", "water-deep": "#0b4c7c", "water-lite": "#4fc6ff", "sun-col": "#c9d8ff" },
    dusk: { "sky-top": "#3b4f94", "sky-hor": "#f4a56c", "sun-col": "#ffb27d" }
  };
  const tok = { day: {}, night: {}, dusk: {}, n: {} };
  function readTokens() {
    Object.keys(FB.day).forEach((n) => { tok.day[n] = cssColor("--ext-day-" + n, FB.day[n]); tok.night[n] = cssColor("--ext-night-" + n, FB.night[n]); });
    Object.keys(FB.dusk).forEach((n) => { tok.dusk[n] = cssColor("--ext-dusk-" + n, FB.dusk[n]); });
    tok.n = {
      dayHemi: cssNum("--ext-day-hemi", .52), nightHemi: cssNum("--ext-night-hemi", .5),
      daySun: cssNum("--ext-day-sun", .72), nightSun: cssNum("--ext-night-sun", .42),
      exposure: cssNum("--ext-ui-exposure", 1), lift: cssNum("--ext-ui-lift", 0)
    };
  }

  /* ----- reflections: a small sky picture (drawn from the current colours) lit onto glass, gold and cars.
         Redrawn only when the mood has moved a noticeable step. ----- */
  let pmrem = null, envRT = null, envKey = "";
  function updateEnv(top, hor, gnd, sunCol, d, tw) {
    const key = [d, tw, cur.e > 0 ? 1 : 0].map((v) => Math.round(v * 10)).join("|");
    if (key === envKey) return; envKey = key;
    try {
      if (!pmrem) pmrem = new T.PMREMGenerator(renderer);
      const c = document.createElement("canvas"); c.width = 256; c.height = 128;
      const g = c.getContext("2d"), css = (col, a) => "rgba(" + Math.round(col.r * 255) + "," + Math.round(col.g * 255) + "," + Math.round(col.b * 255) + "," + (a == null ? 1 : a) + ")";
      const gr = g.createLinearGradient(0, 0, 0, 128);
      gr.addColorStop(0, css(top)); gr.addColorStop(.5, css(hor)); gr.addColorStop(.52, css(gnd)); gr.addColorStop(1, css(gnd));
      g.fillStyle = gr; g.fillRect(0, 0, 256, 128);
      const bl = g.createRadialGradient(150, 36, 0, 150, 36, 40);          /* sun / moon glow */
      bl.addColorStop(0, css(sunCol, .9)); bl.addColorStop(1, css(sunCol, 0));
      g.fillStyle = bl; g.fillRect(0, 0, 256, 128);
      const tex = new T.CanvasTexture(c); tex.mapping = T.EquirectangularReflectionMapping;
      const rt = pmrem.fromEquirectangular(tex); tex.dispose();
      if (envRT) envRT.dispose();
      envRT = rt; scene.environment = rt.texture;
    } catch (err) { scene.environment = null; envKey = "x"; }
  }

  const WHITE = new T.Color(0xffffff);
  const mixC = (n) => tok.night[n].clone().lerp(tok.day[n], cur.d);
  function applyMood() {
    const d = cur.d, lit = cur.lit, tw = cur.tw, N = tok.n;
    const top = mixC("sky-top").lerp(tok.dusk["sky-top"], tw * .5);
    const hor = mixC("sky-hor").lerp(tok.dusk["sky-hor"], tw * .85);
    const sunCol = mixC("sun-col").lerp(tok.dusk["sun-col"], tw * .7);
    const k = { sky: hor, ground: mixC("ground"), road: mixC("road"), plaza: mixC("plaza"), hedge: mixC("hedge"), glow: lit, day: d };
    themed.forEach(([m, fn]) => fn(m, k));

    const col = sky.geometry.attributes.color, pos = sky.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const t = clamp((pos.getY(i) / 520 + .02) / .6, 0, 1);              /* 0 at the horizon, 1 high up */
      tmpColor.copy(hor).lerp(top, Math.pow(t, .7));
      col.setXYZ(i, tmpColor.r, tmpColor.g, tmpColor.b);
    }
    col.needsUpdate = true;
    if (!scene.fog) scene.fog = new T.Fog(0, 260, 820);      /* thin haze only: the skyline stays crisp */
    scene.fog.color.copy(hor);

    hemi.color.copy(top).lerp(WHITE, .55);
    hemi.groundColor.copy(k.ground);
    hemi.intensity = lerp(N.nightHemi, N.dayHemi, d) * N.exposure + N.lift * (1 - d);
    sun.color.copy(sunCol);
    sun.intensity = lerp(N.nightSun, N.daySun, d) * N.exposure;
    fountainLight.intensity = lit * 1.3;
    stars.material.opacity = Math.pow(clamp((1 - d) * 1.15 - .05, 0, 1), 1.2);
    stars.visible = stars.material.opacity > .01;

    /* sun by day, moon by night, crossing the sky with the hour */
    const H = (tgt.hour - 12) * 15 * RAD, sunUp = cur.e > -2.5;
    const el = (sunUp ? clamp(cur.e, -4, 80) : clamp(-cur.e, -4, 70)) * RAD;
    orb.position.set((sunUp ? 1 : -1) * Math.sin(H) * 320, 30 + Math.sin(el) * 330, -270);
    orb.scale.setScalar(sunUp ? 17 * (1 + tw * .5) : 8);
    orb.material.color.copy(sunCol);

    /* the building (.glb): lamps, windows, trim and tail lights come on with the evening */
    model.glows.forEach((g) => { g.m.emissiveIntensity = g.base + g.gain * lit; });
    const envI = lerp(.3, .45, d) * N.exposure + .1 * lit, shade = lerp(.42, .74, d) * clamp(N.exposure, .8, 1.1);
    model.envMats.forEach((m) => { m.envMapIntensity = envI * (m.metalness > .5 ? 2.6 : 1); if (m.userData.base) m.color.copy(m.userData.base).multiplyScalar(m.userData.shade != null ? m.userData.shade * shade / .74 : shade); });
    if (bloom) {                                   /* glow: strong at night, only a hint in daylight */
      bloom.strength = lerp(.38, .08, d); bloom.threshold = lerp(.82, .98, d); bloom.radius = lerp(.45, .3, d);
    }
    updateEnv(top, hor, k.ground, sunCol, d, tw);
    model.env = { top: top.clone(), hor: hor.clone(), sunCol: sunCol.clone(), d, lit, tw };

    M.water.uniforms.uDeep.value.copy(mixC("water-deep"));
    M.water.uniforms.uLite.value.copy(mixC("water-lite"));
    M.water.uniforms.uGlow.value = .2 + .8 * lit;
    M.dropl.color.copy(M.water.uniforms.uLite.value).lerp(WHITE, .65);
    renderOnce();
  }

  function stepMood(dt) {
    clockT += dt;
    if (clockT > 15) { clockT = 0; Object.assign(tgt, readClock()); }   /* the real clock moves slowly */
    let moving = false;
    ["d", "lit", "tw", "e"].forEach((key) => {
      const diff = tgt[key] - cur[key];
      if (Math.abs(diff) > 1e-4) { cur[key] += diff * (1 - Math.exp(-dt * 1.4)); moving = true; }   /* eases, never jumps */
    });
    cur.hour = tgt.hour; cur.phase = tgt.phase;
    if (moving) applyMood();
  }

  function onTheme() { readTokens(); applyMood(); }                      /* UI Light / Dark toggled */
  new MutationObserver(onTheme).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  bus.on("theme:changed", onTheme);

  /* ======================================================================
     8. DRONE CAMERA
     Orbit around the building. User input always wins: the orbit stops the
     moment a finger / mouse / wheel touches the scene and eases back in after
     IDLE_RESUME seconds of quiet.
       one finger / left mouse   rotate (any angle) + tilt
       pinch / wheel             zoom
       two fingers / right mouse / Shift+drag   pan (kept inside safe bounds)
     ====================================================================== */
  const IDLE_RESUME = 2;                                                 /* seconds without input before the drone restarts */
  const ORBIT_SPEED = .1;                                                /* rad / s (one lap in about a minute) */
  const PAN_X = 24, PAN_Z = 24, PAN_Y_MIN = -12, PAN_Y_MAX = 14;
  const EL_MIN = .05, EL_MAX = .95, ZOOM_MIN = .45, ZOOM_MAX = 1.45;
  const DEF_AZ = .62, DEF_EL = .42;                                    /* start view: elevated 3/4 diagonal */
  const cam = { az: DEF_AZ, el: DEF_EL, zoom: 1, tAz: DEF_AZ, tEl: DEF_EL, tZoom: 1, idle: IDLE_RESUME, orb: 0, orbiting: false };
  const pan = new T.Vector3(), tPan = new T.Vector3();
  let orbitOn = true;

  function baseRadius() {                                                /* fit the building + fountain to the screen shape */
    const t = Math.tan(camera.fov * Math.PI / 360);
    return Math.max(FOCUS.w * .62 / (t * camera.aspect), FOCUS.h * 2.05 / 2 / t);
  }
  function placeCamera(time) {
    const o = cam.orb, calm = reduceMotion ? 0 : o;
    const el = clamp(cam.el + Math.sin(time * .31) * .035 * calm, EL_MIN, EL_MAX);     /* the drone bobs a little ... */
    const r = baseRadius() * cam.zoom * (1 + Math.sin(time * .17) * .04 * calm);       /* ... and breathes in and out */
    const tx = BASE.x + pan.x, ty = BASE.y + pan.y + Math.sin(time * .23) * .7 * calm, tz = BASE.z + pan.z;
    camera.position.set(
      tx + r * Math.sin(cam.az) * Math.cos(el),
      Math.max(1.5, ty + r * Math.sin(el)),                                             /* never below the ground */
      tz + r * Math.cos(cam.az) * Math.cos(el));
    camera.lookAt(tx, ty, tz);
  }
  function touch() { cam.idle = 0; cam.orb = 0; }                         /* user took over: stop the drone at once */
  function resetView() {
    cam.tAz = DEF_AZ + Math.round((cam.tAz - DEF_AZ) / TAU) * TAU;        /* nearest 3/4 view, no spin-back */
    cam.tEl = DEF_EL; cam.tZoom = 1; tPan.set(0, 0, 0); touch();
  }
  function panBy(dx, dy) {
    const h = Math.max(1, host.clientHeight), r = baseRadius() * cam.zoom;
    const s = 2 * r * Math.tan(camera.fov * Math.PI / 360) / h;
    tPan.x = clamp(tPan.x - Math.cos(cam.az) * dx * s, -PAN_X, PAN_X);
    tPan.z = clamp(tPan.z + Math.sin(cam.az) * dx * s, -PAN_Z, PAN_Z);
    tPan.y = clamp(tPan.y + dy * s * .8, PAN_Y_MIN, PAN_Y_MAX);
  }

  const ptrs = new Map();
  let pinch = null;
  host.addEventListener("contextmenu", (e) => e.preventDefault());
  host.addEventListener("pointerdown", (e) => {
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY, pan: e.button === 2 || e.button === 1 || e.shiftKey });
    touch();
    if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()];
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: cam.tZoom, mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2 };
    }
    try { host.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
  });
  host.addEventListener("pointermove", (e) => {
    const p = ptrs.get(e.pointerId); if (!p) return;
    touch();
    if (ptrs.size === 2 && pinch) {
      p.x = e.clientX; p.y = e.clientY;
      const [a, b] = [...ptrs.values()], mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      cam.tZoom = clamp(pinch.z * pinch.d / Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)), ZOOM_MIN, ZOOM_MAX);
      panBy(mx - pinch.mx, my - pinch.my); pinch.mx = mx; pinch.my = my;
      return;
    }
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    if (p.pan) panBy(dx, dy);
    else { cam.tAz -= dx * .006; cam.tEl = clamp(cam.tEl + dy * .004, EL_MIN, EL_MAX); }
    p.x = e.clientX; p.y = e.clientY;
  });
  const endPtr = (e) => { ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch = null; cam.idle = 0; };
  host.addEventListener("pointerup", endPtr);
  host.addEventListener("pointercancel", endPtr);
  host.addEventListener("wheel", (e) => { e.preventDefault(); touch(); cam.tZoom = clamp(cam.tZoom * Math.exp(e.deltaY * .0012), ZOOM_MIN, ZOOM_MAX); }, { passive: false });
  host.addEventListener("dblclick", resetView);

  /* ======================================================================
     9. LOOP
     ====================================================================== */
  let raf = 0, last = 0, time = 0, wanted = false, lastStatus = "";

  function resize() {
    const w = host.clientWidth, h = host.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    if (composer) { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); }
    camera.aspect = w / h; camera.updateProjectionMatrix();
  }
  function update(dt, raw) {                                        /* dt is capped for smooth maths, raw is real time (for the 2 s idle rule) */
    time += dt;
    /* drone: wants to orbit when nobody is touching the scene and 2 s have passed */
    if (ptrs.size) cam.idle = 0; else cam.idle += raw == null ? dt : raw;
    const want = orbitOn && !reduceMotion && ptrs.size === 0 && cam.idle >= IDLE_RESUME;
    cam.orb += ((want ? 1 : 0) - cam.orb) * (want ? 1 - Math.pow(.2, dt) : 1);       /* eases in over ~2 s, stops at once */
    cam.orbiting = want;
    cam.tAz += ORBIT_SPEED * cam.orb * cam.orb * (3 - 2 * cam.orb) * dt;
    if (Math.abs(cam.tAz) > 30) { const w = Math.round(cam.tAz / TAU) * TAU; cam.tAz -= w; cam.az -= w; }

    const k = 1 - Math.pow(.0015, dt);                                               /* smooth, frame-rate independent */
    cam.az += (cam.tAz - cam.az) * k; cam.el += (cam.tEl - cam.el) * k; cam.zoom += (cam.tZoom - cam.zoom) * k;
    pan.lerp(tPan, k);
    placeCamera(time);

    stepMood(dt);
    updateFountain(time);
    if (AM.sceneLife && AM.sceneLife.ready) AM.sceneLife.update(dt);
    for (let i = 0; i < layers.length; i++) if (layers[i].update) layers[i].update(dt, api.mood());   /* plug-in layers */
    traffic.forEach((c) => {                                      /* road cars of the model drive along their lane and loop around */
      const o = c.node;
      o.position[c.ax] += c.dir * c.speed * dt;
      const w = c.wrap || 115;
      if (o.position[c.ax] > w) o.position[c.ax] -= 2 * w;
      else if (o.position[c.ax] < -w) o.position[c.ax] += 2 * w;
    });

    const st = cam.orbiting + "|" + cur.phase;
    if (st !== lastStatus) { lastStatus = st; bus.emit("scene3d:status", { orbiting: cam.orbiting, phase: cur.phase }); }
  }
  function draw() { if (composer) composer.render(); else renderer.render(scene, camera); }
  function renderOnce() { if (wanted && !raf && host.clientWidth) draw(); }   /* e.g. after a theme change while paused */
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const raw = Math.min(1, Math.max(0, (now - last) / 1000)), dt = Math.min(.05, raw); last = now;
    update(dt, raw);
    draw();
  }
  function run() { if (!raf && wanted && !document.hidden) { last = performance.now(); raf = requestAnimationFrame(frame); } }
  function halt() { cancelAnimationFrame(raf); raf = 0; }

  api.start = () => { wanted = true; resize(); cam.idle = Math.max(cam.idle, IDLE_RESUME - .5); run(); };
  api.stop = () => { wanted = false; halt(); };
  api.resetView = resetView;
  api.setHour = (h) => { hourOverride = h == null || !isFinite(h) ? null : ((h % 24) + 24) % 24; Object.assign(tgt, readClock()); };
  api.mood = () => ({ hour: tgt.hour, phase: cur.phase, daylight: cur.d, lit: cur.lit, sunElevation: cur.e });
  /* set the camera by code: { az, el, zoom, pan:[x,y,z], snap:true } (az / el in radians) */
  api.view = (o) => { o = o || {}; if (o.az != null) cam.tAz = o.az; if (o.el != null) cam.tEl = clamp(o.el, EL_MIN, EL_MAX); if (o.zoom != null) cam.tZoom = clamp(o.zoom, ZOOM_MIN, ZOOM_MAX); if (o.pan) tPan.set(o.pan[0], o.pan[1], o.pan[2]); touch(); if (o.snap) { cam.az = cam.tAz; cam.el = cam.tEl; cam.zoom = cam.tZoom; pan.copy(tPan); placeCamera(0); renderOnce(); } };
  api.camState = () => ({ orbiting: cam.orbiting, orb: cam.orb, idle: cam.idle, az: cam.az, zoom: cam.zoom, pan: pan.toArray() });
  /* ----------------------------------------------------------------------
     EXTENSION POINTS  (add things to the scene without editing this file)

     1) A custom layer: anything with an optional build / update / dispose.
          AreaMap.scene3d.addLayer({
            id: "banner",
            build(ctx)   { this.mesh = new ctx.THREE.Mesh(...); ctx.scene.add(this.mesh); },
            update(dt, mood) { ... },       // every frame; mood = { phase, lit, daylight, ... }
            dispose()    { ... }            // when removed
          });
        ctx = { THREE, scene, camera, renderer, bus, mood }.  Or pass
        { id, object3d } and it is simply added to the scene.

     2) More .glb / .gltf models. The loader is bundled (vendor/three-addons.js):
          AreaMap.scene3d.loadModel("assets/statue.glb", { position:[x,y,z], scale:1, rotationY:0 })
        Or list them in the facility data and they load at start-up:
          exterior: { model: "assets/grand-nexus.glb", models: [ { url, position, scale, rotationY } ] }
        (The MAIN building file is  exterior.model ; the list is for extra pieces.)
        Scene units: the tower is about 30 wide at (0, 0, 0); the fountain plaza is around (0, 0, 28).
  ---------------------------------------------------------------------- */
  const layers = [];
  api.addLayer = (layer) => {
    if (!layer || !layer.id) return false;
    api.removeLayer(layer.id);
    try {
      if (layer.build) layer.build({ THREE: T, scene, camera, renderer, bus, mood: api.mood });
      if (layer.object3d) scene.add(layer.object3d);
      layers.push(layer); renderOnce(); return true;
    } catch (err) { console.warn("scene3d.addLayer(" + layer.id + ") failed", err); return false; }
  };
  api.removeLayer = (id) => {
    const i = layers.findIndex((l) => l.id === id); if (i < 0) return false;
    const l = layers.splice(i, 1)[0];
    if (l.object3d) scene.remove(l.object3d);
    if (l.dispose) { try { l.dispose(); } catch (err) { console.warn(err); } }
    renderOnce(); return true;
  };
  api.layers = () => layers.map((l) => l.id);
  api.loadModel = (url, o) => new Promise((resolve, reject) => {
    o = o || {};
    if (!T.GLTFLoader) { reject(new Error("GLTFLoader is not loaded: check vendor/three-addons.js in index.html")); return; }
    new T.GLTFLoader().load(url, (gltf) => {
      const m = gltf.scene, seen = new Set();
      m.traverse((n) => { if (n.isMesh) (Array.isArray(n.material) ? n.material : [n.material]).forEach((mat) => { if (!seen.has(mat)) { seen.add(mat); prepMaterial(mat); } }); });
      if (o.position) m.position.fromArray(o.position);
      if (o.scale != null) m.scale.setScalar(o.scale);
      if (o.rotationY) m.rotation.y = o.rotationY;
      scene.add(m); renderOnce(); resolve(m);
    }, undefined, reject);
  });
  api.model = () => model.state;
  api.traffic = () => traffic;
  api.life = () => (AM.sceneLife ? AM.sceneLife.stats() : null);                                   /* the moving road cars (for tests / extensions) */
  api.info = () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles });
  api.supported = true;

  document.addEventListener("visibilitychange", () => { document.hidden ? halt() : run(); });
  if ("ResizeObserver" in window) new ResizeObserver(() => { resize(); if (wanted) draw(); }).observe(host);
  window.addEventListener("resize", resize);

  renderer.domElement.addEventListener("webglcontextlost", (e) => { e.preventDefault(); halt(); });
  renderer.domElement.addEventListener("webglcontextrestored", () => { applyMood(); run(); });

  readTokens();
  applyMood();
  updateFountain(0);
  placeCamera(0);

  /* models listed in the facility data (only when a GLTF loader was added) */
  (D.exterior.models || []).forEach((m) => {
    if (!T.GLTFLoader) { console.info("scene3d: models listed but GLTFLoader is not loaded, skipped"); return; }
    api.loadModel(m.url, m).catch((err) => console.warn("scene3d: model failed", m.url, err));
  });
})();
