/* ==========================================================================
   js/ambient-audio.js
   A soft, warm ambient soundscape for the 3D exterior, five layers in one mix:
     1. city road traffic   smooth low-pass hum with soft car pass-bys (clearly there, never harsh)
     2. water fountain      gentle splash bed and trickle
     3. crowd murmur        people talking far away in the plaza
     4. birds               a few soft chirps now and then
     5. breeze              slow moving air
   No audio file is needed: every layer is generated
   once with the Web Audio API into 30-second STEREO loops that join
   seamlessly (equal-power cross-fade of the loop end into its start, and
   slow volume swells that repeat exactly every 30 s).

   Rules it follows
   - Browsers only allow sound after a tap / key press, so nothing starts on
     its own. The sound button (header, shown on the 3D exterior only) is the
     gesture. If the visitor left sound ON last time, it starts quietly on the
     first tap or key press anywhere. First visit = sound OFF.
   - Never a sudden jump: every start / stop is a slow volume fade, and the
     overall level is low (a background, not a feature).
   - It is only audible on the 3D exterior view (traffic and fountain belong
     there). It fades out on the floor map and when the tab is hidden, and
     the audio engine is suspended so it costs nothing.
   - The choice (on / off) is remembered in localStorage (key "am-sound").

   Public API (window.AreaMap.audio):
     supported            false when Web Audio, the exterior or WebGL is missing
     loopSeconds          30
     enable() / disable() / toggle()   Promise; call from a tap (user gesture)
     isOn()               the visitor wants sound
     isPlaying()          sound is on AND actually audible right now
     setVolume(0..1)      overall level (default 0.8; the output is then trimmed to 33%)
     setMix({traffic, water, ...})     level per layer (0..1)
     addLayer(name, src, gain)         add / REPLACE a layer. src = URL string
                                       (mp3 / ogg / wav, decoded and looped) or
                                       an AudioBuffer. Use it to swap in real
                                       recordings or add e.g. "birds", "crowd".
     removeLayer(name)
     layers()             names of the layers that exist now
     Event sent:  audio:changed { on, playing, blocked }
     Event heard: view:changed { mode }
   ========================================================================== */
(function () {
  "use strict";

  const AM = window.AreaMap;
  const D = AM.data;
  const bus = AM.bus;

  const KEY = "am-sound";
  const LOOP_S = 30;           /* length of one loop */
  const SR = 22050;            /* generated at 22 kHz: plenty for soft noise, half the work */
  const FADE_S = 2;            /* seam cross-fade */
  const MASTER_DEFAULT = 0.8;
const OUTPUT_SCALE = 0.33;   /* final trim: the whole mix plays 40% quieter than before (0.55 -> 0.33) */

  const AC = window.AudioContext || window.webkitAudioContext;
  const api = {
    supported: false, loopSeconds: LOOP_S,
    enable: () => Promise.resolve(false), disable: () => Promise.resolve(), toggle: () => Promise.resolve(false),
    isOn: () => false, isPlaying: () => false,
    setVolume() {}, setMix() {}, addLayer: () => Promise.resolve(false), removeLayer() {}, layers: () => []
  };
  AM.audio = api;

  if (!AC || !D.exterior || !AM.scene3d || !AM.scene3d.supported) return;
  api.supported = true;

  /* ======================================================================
     1. SOUND GENERATORS  (pure maths, no Web Audio objects)
     Each returns [left, right] Float32Arrays, exactly LOOP_S long.
     ====================================================================== */
  const TAU = Math.PI * 2;
  const N = LOOP_S * SR, F = FADE_S * SR, RAW = N + F;
  const rng = (seed) => () => {                     /* small seeded random: same sound every visit */
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const lpCoef = (hz) => 1 - Math.exp(-TAU * hz / SR);
  const swell = (t, k, ph) => Math.sin(TAU * k * t / LOOP_S + ph);   /* k whole turns per loop => seamless */

  /* raw (N + F) -> N samples whose end flows into its start */
  function seamless(raw) {
    const out = new Float32Array(N);
    out.set(raw.subarray(0, N));
    for (let i = 0; i < F; i++) {
      const a = (i / F) * Math.PI / 2;                              /* equal power: constant loudness */
      out[i] = raw[i] * Math.sin(a) + raw[N + i] * Math.cos(a);
    }
    return out;
  }
  /* set the average loudness (RMS), then round off any peak softly */
  function level(chs, rms) {
    let s = 0, c = 0;
    chs.forEach((a) => { for (let i = 0; i < a.length; i += 7) { s += a[i] * a[i]; c++; } });
    const g = rms / Math.sqrt(s / c || 1);
    chs.forEach((a) => { for (let i = 0; i < a.length; i++) a[i] = Math.tanh(a[i] * g * 1.2); });
    return chs;
  }

  function makeTraffic() {
    const r = rng(1207);
    const L = new Float32Array(RAW), R = new Float32Array(RAW);
    /* constant far-away murmur: low rumble + faint tyre hiss, drifting slowly */
    let b1 = 0, b2 = 0, h1 = 0, h2 = 0, hl1 = 0, hl2 = 0;
    const kLo = lpCoef(260), kHiLp = lpCoef(2200), kHiHp = lpCoef(700);
    for (let i = 0; i < RAW; i++) {
      const t = i / SR;
      const drift = 1 + .22 * swell(t, 3, 0) + .12 * swell(t, 7, 1.3);
      const wl = r() * 2 - 1, wr = r() * 2 - 1;
      b1 += (wl - b1) * kLo; b2 += (wr - b2) * kLo;                           /* rumble */
      hl1 += (wl - hl1) * kHiLp; hl2 += (wr - hl2) * kHiLp;                   /* hiss = band 700..2200 Hz */
      h1 += (hl1 - h1) * kHiHp; h2 += (hl2 - h2) * kHiHp;
      L[i] = (b1 * 2.8 + (hl1 - h1) * .3) * drift;                              /* mostly low rumble: smooth, not hissy */
      R[i] = (b2 * 2.8 + (hl2 - h2) * .3) * drift;
    }
    /* cars passing by: a soft swell that slides across the stereo field */
    const cars = 10;
    for (let c = 0; c < cars; c++) {
      const t0 = (c + .15 + r() * .7) * (LOOP_S / cars);                       /* spread evenly, never in a clump */
      const dur = 3.5 + r() * 2.5, dir = r() < .5 ? -1 : 1, amp = .8 + r() * .6;
      const f0 = 62 + r() * 40, sig = dur / 4.2;
      let lp = 0, ph = 0;
      const i0 = Math.max(0, Math.floor((t0 - dur) * SR)), i1 = Math.min(RAW, Math.floor((t0 + dur) * SR));
      for (let i = i0; i < i1; i++) {
        const x = (i / SR - t0) / sig, env = Math.exp(-.5 * x * x);
        if (env < .01) continue;
        lp += ((r() * 2 - 1) - lp) * lpCoef(350 + 1500 * env);                  /* brighter when closest */
        ph += TAU * (f0 * (1 - .06 * Math.tanh(x))) / SR;                       /* tiny Doppler-like glide */
        const s = (lp * 4 + Math.sin(ph) * .5 + Math.sin(ph * 2.01) * .18) * env * amp;
        const pan = Math.max(-1, Math.min(1, dir * Math.tanh(x * .9)));
        L[i] += s * Math.sqrt((1 - pan) / 2) * 1.4; R[i] += s * Math.sqrt((1 + pan) / 2) * 1.4;
      }
    }
    return level([seamless(L), seamless(R)], .055);
  }

  function makeWater() {
    const r = rng(4413);
    const L = new Float32Array(RAW), R = new Float32Array(RAW);
    /* splashing bed: band 900..5500 Hz, with a lively burble in its volume */
    const kLp = lpCoef(5500), kHp = lpCoef(900), kBurb = lpCoef(7), kDeep = lpCoef(380);
    let lA = 0, lB = 0, rA = 0, rB = 0, bu = 0, bv = 0, dp = 0;
    for (let i = 0; i < RAW; i++) {
      const t = i / SR, wl = r() * 2 - 1, wr = r() * 2 - 1;
      lA += (wl - lA) * kLp; lB += (lA - lB) * kHp; rA += (wr - rA) * kLp; rB += (rA - rB) * kHp;
      bu += ((r() * 2 - 1) - bu) * kBurb; bv += ((r() * 2 - 1) - bv) * kBurb;
      dp += ((wl + wr) * .5 - dp) * kDeep;
      const swl = 1 + .18 * swell(t, 4, .5) + .1 * swell(t, 9, 2);              /* the jets breathe */
      const gl = Math.max(0, .75 + 3.2 * bu) * swl, gr = Math.max(0, .75 + 3.2 * bv) * swl;
      L[i] = (lA - lB) * gl * 1.6 + dp * 1.1 * swl;
      R[i] = (rA - rB) * gr * 1.6 + dp * 1.1 * swl;
    }
    /* trickle: tiny rising "plip" bubbles */
    const drops = LOOP_S * 13;
    for (let d = 0; d < drops; d++) {
      const t0 = r() * LOOP_S, f = 1500 + r() * 2800, len = .03 + r() * .05, amp = .05 + r() * .14, pan = r() * 2 - 1;
      const i0 = Math.floor(t0 * SR), n = Math.floor(len * 5 * SR);
      let ph = 0;
      for (let k = 0; k < n && i0 + k < RAW; k++) {
        const u = k / SR, env = Math.exp(-u / len) * Math.min(1, u * 900);      /* 1 ms attack: no clicks */
        ph += TAU * f * (1 + u * 9) / SR;                                       /* pitch rises, like a bubble */
        const s = Math.sin(ph) * env * amp;
        L[i0 + k] += s * Math.sqrt((1 - pan) / 2); R[i0 + k] += s * Math.sqrt((1 + pan) / 2);
      }
    }
    return level([seamless(L), seamless(R)], .05);
  }

  /* far-away people talking: several "voices", each a band of noise that opens and closes like syllables */
  function makeCrowd() {
    const r = rng(8821);
    const L = new Float32Array(RAW), R = new Float32Array(RAW);
    const voices = 9;
    for (let v = 0; v < voices; v++) {
      const centre = 260 + r() * 650, pan = r() * 2 - 1, kLo = lpCoef(centre * 1.7), kHi = lpCoef(centre * .55);
      const gl = Math.sqrt((1 - pan) / 2), gr = Math.sqrt((1 + pan) / 2), kEnv = lpCoef(5 + r() * 3);
      let a = 0, b = 0, env = 0, target = 0, until = 0;
      for (let i = 0; i < RAW; i++) {
        if (i >= until) {                                                       /* next syllable or a short pause */
          const talking = swell(i / SR, 2 + (v % 3), v) > -.35;
          target = talking && r() < .72 ? .35 + r() * .65 : 0;
          until = i + Math.floor((.09 + r() * .2) * SR);
        }
        env += (target - env) * kEnv;
        const w = r() * 2 - 1;
        a += (w - a) * kLo; b += (a - b) * kHi;                                 /* band-pass: voice-like */
        const s = (a - b) * env * 2.4;
        L[i] += s * gl; R[i] += s * gr;
      }
    }
    return level([seamless(L), seamless(R)], .032);
  }

  /* a few soft birds: short chirps made of 1-5 quick rising or falling notes */
  function makeBirds() {
    const r = rng(5503);
    const L = new Float32Array(RAW), R = new Float32Array(RAW);
    const species = [[2600, 3600, 1], [3400, 4800, -1], [4200, 5600, 1]];        /* [low Hz, high Hz, glide direction] */
    for (let m = 0; m < 13; m++) {
      const sp = species[m % 3], pan = r() * 2 - 1, notes = 2 + ((r() * 4) | 0), amp = .06 + r() * .07;
      let t = (m + .2 + r() * .6) * (LOOP_S / 13);
      for (let n = 0; n < notes; n++) {
        const len = .045 + r() * .07, f = sp[0] + r() * (sp[1] - sp[0]), glide = sp[2] * (350 + r() * 900) * (r() < .25 ? -1 : 1);
        const i0 = Math.floor(t * SR), cnt = Math.floor(len * SR);
        let ph = 0;
        for (let k = 0; k < cnt && i0 + k < RAW; k++) {
          const u = k / cnt, env = Math.sin(Math.PI * u) ** 1.5;                  /* smooth in and out: no clicks */
          ph += TAU * (f + glide * u + 60 * Math.sin(u * 40)) / SR;               /* a little tremble */
          const x = Math.sin(ph) * env * amp;
          L[i0 + k] += x * Math.sqrt((1 - pan) / 2); R[i0 + k] += x * Math.sqrt((1 + pan) / 2);
        }
        t += len + .04 + r() * .06;
      }
    }
    const L2 = seamless(L), R2 = seamless(R);
    for (let i = 0; i < N; i++) { L2[i] = Math.tanh(L2[i] * 1.2); R2[i] = Math.tanh(R2[i] * 1.2); }
    return [L2, R2];
  }

  /* slow moving air: low whoosh that swells and fades, with a faint airy top */
  function makeBreeze() {
    const r = rng(3319);
    const L = new Float32Array(RAW), R = new Float32Array(RAW);
    const kLo = lpCoef(520), kTop = lpCoef(2600), kTopHp = lpCoef(1100);
    let a1 = 0, a2 = 0, t1 = 0, t2 = 0, h1 = 0, h2 = 0;
    for (let i = 0; i < RAW; i++) {
      const t = i / SR, wl = r() * 2 - 1, wr = r() * 2 - 1;
      a1 += (wl - a1) * kLo; a2 += (wr - a2) * kLo;
      t1 += (wl - t1) * kTop; t2 += (wr - t2) * kTop; h1 += (t1 - h1) * kTopHp; h2 += (t2 - h2) * kTopHp;
      const gl = Math.max(0, .55 + .45 * swell(t, 2, 0) + .2 * swell(t, 5, 1.7)), gr = Math.max(0, .55 + .45 * swell(t, 2, 1.3) + .2 * swell(t, 4, .4));
      L[i] = (a1 * 3.2 + (t1 - h1) * .9) * gl; R[i] = (a2 * 3.2 + (t2 - h2) * .9) * gr;
    }
    return level([seamless(L), seamless(R)], .03);
  }

  /* ======================================================================
     2. AUDIO ENGINE  (created on the first user gesture)
     source -> layer gain -> master gain -> soft low-pass -> speakers
     ====================================================================== */
  let ctx = null, master = null, volume = MASTER_DEFAULT, building = null;
  const mix = { traffic: 1, water: .8, crowd: .7, birds: .55, breeze: .6 };
  const stack = {};                                   /* name -> { gain, node, buffer } */
  let want = false;                                   /* the visitor wants sound */
  let blocked = false;                                /* browser refused to start */
  let view = "floor";
  const tick = () => new Promise((res) => setTimeout(res, 0));
  const save = (on) => { try { localStorage.setItem(KEY, on ? "on" : "off"); } catch (e) { /* private mode */ } };
  const saved = () => { try { return localStorage.getItem(KEY) === "on"; } catch (e) { return false; } };

  const audible = () => want && !blocked && view === "exterior" && !document.hidden && !!ctx && ctx.state === "running";
  const emit = () => bus.emit("audio:changed", { on: want, playing: audible(), blocked });

  function toBuffer(chs) {
    const b = ctx.createBuffer(2, N, SR);
    b.copyToChannel(chs[0], 0); b.copyToChannel(chs[1], 1);
    return b;
  }
  function playLayer(name, buffer, gain) {
    removeLayer(name);
    const g = ctx.createGain(); g.gain.value = gain;
    const src = ctx.createBufferSource(); src.buffer = buffer; src.loop = true;
    src.connect(g); g.connect(master); src.start();
    stack[name] = { gain: g, node: src, buffer };
  }
  function removeLayer(name) {
    const l = stack[name]; if (!l) return;
    try { l.node.stop(); } catch (e) { /* already stopped */ }
    l.node.disconnect(); l.gain.disconnect(); delete stack[name];
  }
  async function addLayer(name, src, gain) {
    if (!ctx) return false;
    let buffer = src;
    if (typeof src === "string") {
      try { buffer = await ctx.decodeAudioData(await (await fetch(src)).arrayBuffer()); }
      catch (e) { console.warn("ambient-audio: could not load " + src, e); return false; }
    }
    mix[name] = gain == null ? (mix[name] == null ? 1 : mix[name]) : gain;
    playLayer(name, buffer, mix[name]);
    return true;
  }

  function init() {
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0;                           /* silent until faded in */
    const soft = ctx.createBiquadFilter(); soft.type = "lowpass"; soft.frequency.value = 9000;
    master.connect(soft); soft.connect(ctx.destination);
    ctx.addEventListener("statechange", emit);
  }
  /* generate the five built-in loops (done in slices so the page never freezes) */
  function build() {
    if (building) return building;
    building = (async () => {
      await tick(); const t = makeTraffic();
      await tick(); const w = makeWater();
      await tick(); const c = makeCrowd();
      await tick(); const b = makeBirds();
      await tick(); const z = makeBreeze();
      await tick();
      playLayer("traffic", toBuffer(t), mix.traffic);
      playLayer("water", toBuffer(w), mix.water);
      playLayer("crowd", toBuffer(c), mix.crowd);
      playLayer("birds", toBuffer(b), mix.birds);
      playLayer("breeze", toBuffer(z), mix.breeze);
    })();
    return building;
  }

  /* one place decides the loudness: wanted + on the exterior + tab visible */
  function apply() {
    if (!ctx || !master) return;
    const up = want && !blocked && view === "exterior" && !document.hidden;
    const now = ctx.currentTime;
    const stamp = ++apply.n;                                                    /* a newer decision cancels a pending suspend */
    master.gain.cancelScheduledValues(now);
    master.gain.setTargetAtTime(up ? volume * OUTPUT_SCALE : 0, now, up ? .7 : .25);           /* ~2 s in, ~0.7 s out */
    if (up) { if (ctx.state !== "running") ctx.resume().catch(() => {}); }
    else if (ctx.state === "running") {                                         /* save battery: stop the engine after the fade */
      setTimeout(() => { if (stamp === apply.n && ctx.state === "running") ctx.suspend().catch(() => {}); }, 1200);
    }
    emit();
  }
  apply.n = 0;

  async function enable() {
    want = true; blocked = false; save(true);
    if (!ctx) init();
    try { await ctx.resume(); } catch (e) { /* checked below */ }
    if (ctx.state !== "running") { blocked = true; emit(); return false; }       /* not from a tap: the button asks again */
    await build();
    apply();
    return true;
  }
  async function disable() { want = false; save(false); apply(); }

  api.enable = enable;
  api.disable = disable;
  api.toggle = () => (want ? disable().then(() => false) : enable());
  api.isOn = () => want;
  api.isPlaying = audible;
  api.setVolume = (v) => { volume = Math.max(0, Math.min(1, +v || 0)); apply(); };
  api.setMix = (m) => {
    Object.keys(m || {}).forEach((k) => {
      mix[k] = Math.max(0, Math.min(1, +m[k] || 0));
      if (stack[k]) stack[k].gain.gain.setTargetAtTime(mix[k], ctx.currentTime, .3);
    });
  };
  api.addLayer = addLayer;
  api.removeLayer = removeLayer;
  api.layers = () => Object.keys(stack);

  /* ======================================================================
     3. WIRING
     ====================================================================== */
  bus.on("view:changed", (e) => { view = e && e.mode ? e.mode : (AM.map ? AM.map.getView() : view); apply(); });
  document.addEventListener("visibilitychange", apply);

  /* a remembered "on" starts with the first tap / key press (browser rule) */
  if (saved()) {
    want = true;
    const kick = () => {
      ["pointerdown", "touchend", "keydown"].forEach((t) => window.removeEventListener(t, kick, true));
      if (want && !ctx) enable();
    };
    ["pointerdown", "touchend", "keydown"].forEach((t) => window.addEventListener(t, kick, { capture: true, passive: true }));
  }
  view = AM.map ? AM.map.getView() : "floor";
  emit();
})();
