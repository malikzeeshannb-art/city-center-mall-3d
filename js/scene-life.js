/* ======================================================================
   SCENE LIFE  -  the living world around the mall (used by js/scene-3d.js)

   Built once the .glb is in. Everything here is added to the 3D scene:
     1. SEA        animated sea + beach on the open (front) side, blended into
                   the horizon fog.
     2. RING ROAD  the front road, both side roads and a NEW back road form a
                   loop. Four lanes of multi-part cars (two each way, right-hand
                   traffic) circle it for ever. A closed loop = no car is ever
                   created or removed, so nothing pops or overlaps.
     3. GATES      two driveway openings cut into the perimeter wall (entry on
                   the left, exit on the right), pillars, barrier arms, a guard
                   booth and a "MAIN ENTRANCE" pedestrian gate.
     4. VISITORS   some cars of the inner lane turn in at the entry gate, park in
                   a free bay, a driver walks to the mall, later walks back and the
                   car drives out through the exit gate and merges into the traffic.
     5. PEOPLE     guards at the gates (wave / check) and walkers on the pavement.
                   Visitors queue at the gate, are checked, enter the mall door.
     6. BIRDS      a flock gliding over the plaza and a flock over the sea.

   ANTI-POP RULE: people only appear / disappear (a) at the mall door, (b) inside
   a car, or (c) outside the camera view. Every spawn / despawn is logged in
   AreaMap.sceneLife.events with `vis` (was it on screen?) for the tests.
   PERFORMANCE: capped counts, shared geometry / materials, frustum culling, and
   a "lite" level on phones (fewer cars, people and birds).
   ====================================================================== */
(function () {
  "use strict";
  const AM = (window.AreaMap = window.AreaMap || {});

  /* ---------------------------------------------------------------- state */
  let T, ctx, scene, camera;
  let ready = false, clock = 0;
  const events = [];
  const S = { lanes: [], visitors: [], slots: [], people: [], guards: [], gates: [], birds: [], sea: null, lite: false, lot: null, spawnT: 2 };

  const TAU = Math.PI * 2;
  const rnd = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const lerpAngle = (a, b, t) => { let d = ((b - a + Math.PI) % TAU + TAU) % TAU - Math.PI; return a + d * t; };
  const log = (kind, who, x, z, vis, why) => { events.push({ t: +clock.toFixed(2), kind, who, x: +x.toFixed(1), z: +z.toFixed(1), vis: !!vis, why: why || "" }); if (events.length > 600) events.shift(); };

  /* ------------------------------------------------------- camera frustum */
  const fr = new (window.THREE ? THREE.Frustum : function () {})();
  const pm = window.THREE ? new THREE.Matrix4() : null;
  const sph = window.THREE ? new THREE.Sphere(new THREE.Vector3(), 4) : null;
  function updFrustum() {
    camera.updateMatrixWorld();
    pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    fr.setFromProjectionMatrix(pm);
  }
  const vis = (x, y, z, r) => { sph.center.set(x, y, z); sph.radius = r || 4; return fr.intersectsSphere(sph); };

  /* ------------------------------------------------------------- paths */
  /* open or closed polyline with rounded corners -> dense points with a cumulative length */
  function rounded(pts, radii, closed) {
    const n = pts.length, out = [];
    const nrm = (ax, az, bx, bz) => { const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l, l]; };
    for (let i = 0; i < n; i++) {
      const P = pts[i];
      const edge = !closed && (i === 0 || i === n - 1);
      if (edge) { out.push([P[0], P[1]]); continue; }
      const A = pts[(i - 1 + n) % n], B = pts[(i + 1) % n], r = Array.isArray(radii) ? radii[i] : radii;
      const [ux, uz, l1] = nrm(A[0], A[1], P[0], P[1]), [vx, vz, l2] = nrm(P[0], P[1], B[0], B[1]);
      const phi = Math.acos(clamp(ux * vx + uz * vz, -1, 1));
      if (phi < 1e-3 || !r) { out.push([P[0], P[1]]); continue; }
      const t = Math.min(r * Math.tan(phi / 2), l1 * .48, l2 * .48);
      const E = [P[0] - ux * t, P[1] - uz * t], X = [P[0] + vx * t, P[1] + vz * t], steps = 10;
      for (let k = 0; k <= steps; k++) {
        const u = k / steps, a = (1 - u) * (1 - u), b = 2 * u * (1 - u), c = u * u;
        out.push([a * E[0] + b * P[0] + c * X[0], a * E[1] + b * P[1] + c * X[1]]);
      }
    }
    return new Path(out, closed);
  }
  function Path(pts, closed) {
    const clean = [pts[0]];
    for (let i = 1; i < pts.length; i++) if (Math.hypot(pts[i][0] - clean[clean.length - 1][0], pts[i][1] - clean[clean.length - 1][1]) > 1e-4) clean.push(pts[i]);
    if (closed && Math.hypot(clean[0][0] - clean[clean.length - 1][0], clean[0][1] - clean[clean.length - 1][1]) < 1e-4) clean.pop();
    this.pts = clean; this.closed = !!closed;
    const n = clean.length, m = closed ? n : n - 1;
    this.cum = [0]; this.dx = []; this.dz = []; this.sl = [];
    for (let i = 0; i < m; i++) {
      const a = clean[i], b = clean[(i + 1) % n], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1e-6;
      this.dx.push(dx / l); this.dz.push(dz / l); this.sl.push(l); this.cum.push(this.cum[i] + l);
    }
    this.len = this.cum[m]; this.m = m;
    this.f = [];                                                              /* speed factor from curvature */
    for (let i = 0; i < m; i++) {
      const j = (i + 1) % m, h = (i - 1 + m) % m;
      const ang = (p, q) => Math.abs(Math.atan2(this.dx[p] * this.dz[q] - this.dz[p] * this.dx[q], this.dx[p] * this.dx[q] + this.dz[p] * this.dz[q]));
      const k = (ang(h, i) + ang(i, j)) / (2 * this.sl[i]);
      this.f.push(clamp(1 - 4.6 * k, .58, 1));
    }
  }
  const P0 = { x: 0, z: 0, dx: 1, dz: 0, f: 1, i: 0 };
  Path.prototype.at = function (s, out) {
    out = out || P0;
    if (this.closed) s = ((s % this.len) + this.len) % this.len; else s = clamp(s, 0, this.len);
    let lo = 0, hi = this.m - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (this.cum[mid] <= s) lo = mid; else hi = mid - 1; }
    const i = lo, t = (s - this.cum[i]) / this.sl[i], a = this.pts[i], b = this.pts[(i + 1) % this.pts.length];
    out.x = a[0] + (b[0] - a[0]) * t; out.z = a[1] + (b[1] - a[1]) * t; out.i = i; out.f = this.f[i];
    /* direction: blend between the middles of neighbouring segments (smooth turning) */
    let p, q, u;
    if (t < .5) { p = this.closed ? (i - 1 + this.m) % this.m : Math.max(i - 1, 0); q = i; u = .5 + t; } else { p = i; q = this.closed ? (i + 1) % this.m : Math.min(i + 1, this.m - 1); u = t - .5; }
    let dx = lerp(this.dx[p], this.dx[q], u), dz = lerp(this.dz[p], this.dz[q], u); const l = Math.hypot(dx, dz) || 1;
    out.dx = dx / l; out.dz = dz / l;
    return out;
  };
  Path.prototype.nearestS = function (x, z) {
    let best = 1e9, bs = 0;
    for (let i = 0; i < this.m; i++) {
      const a = this.pts[i], dx = this.dx[i], dz = this.dz[i];
      const u = clamp((x - a[0]) * dx + (z - a[1]) * dz, 0, this.sl[i]), px = a[0] + dx * u, pz = a[1] + dz * u, d = Math.hypot(px - x, pz - z);
      if (d < best) { best = d; bs = this.cum[i] + u; }
    }
    return bs;
  };
  const headingOf = (dx, dz) => Math.atan2(-dz, dx);                         /* car nose is +x: rotation.y */

  /* ------------------------------------------------------------ helpers */
  function matByName(name) {
    let found = null;
    ctx.root.traverse((o) => { if (!found && o.isMesh && o.material && !Array.isArray(o.material) && o.material.name === name) found = o.material; });
    return found;
  }
  function boxMesh(w, h, d, x, y, z, mat, parent) {
    const m = new T.Mesh(new T.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); (parent || scene).add(m); return m;
  }
  function stripeTex() {
    const c = document.createElement("canvas"); c.width = 64; c.height = 8; const g = c.getContext("2d");
    for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? "#f4f4f0" : "#c8281e"; g.fillRect(i * 8, 0, 8, 8); }
    const t = new T.CanvasTexture(c); t.encoding = T.LinearEncoding; return t;
  }
  function textTex(text) {
    const c = document.createElement("canvas"); c.width = 512; c.height = 72; const g = c.getContext("2d");
    g.fillStyle = "#1a2030"; g.fillRect(0, 0, 512, 72); g.strokeStyle = "#d9a441"; g.lineWidth = 3; g.strokeRect(3, 3, 506, 66);
    g.fillStyle = "#f1cf79"; g.font = "700 38px system-ui, Arial, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(text, 256, 38);
    const t = new T.CanvasTexture(c); t.encoding = T.LinearEncoding; t.anisotropy = 4; return t;
  }

  /* ======================================================================
     1. SEA + BEACH
     ====================================================================== */
  const SHORE = 142;
  function buildSea() {
    const U = T.UniformsUtils.merge([T.UniformsLib.fog, {
      uTime: { value: 0 }, uDeep: { value: new T.Color(0x0e5a78) }, uShallow: { value: new T.Color(0x3fb0c6) }, uHor: { value: new T.Color(0xdcebf8) },
      uTop: { value: new T.Color(0x5fa8ec) }, uSunCol: { value: new T.Color(0xfff2d0) }, uSunDir: { value: new T.Vector3(0, .5, -1).normalize() }, uDay: { value: 1 }
    }]);
    const mat = new T.ShaderMaterial({
      uniforms: U, fog: true,
      vertexShader: ["varying vec3 vW;", T.ShaderChunk.fog_pars_vertex,
        "void main(){ vec4 wp = modelMatrix * vec4(position, 1.0); vW = wp.xyz; vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;", T.ShaderChunk.fog_vertex, "}"].join("\n"),
      fragmentShader: ["uniform float uTime, uDay; uniform vec3 uDeep, uShallow, uHor, uTop, uSunCol, uSunDir; varying vec3 vW;", T.ShaderChunk.fog_pars_fragment,
        "float hgt(vec2 p, float t, float lod){ return sin(p.x*.09 + t*.8)*.5 + sin(p.y*.13 - t*.6)*.4 + lod*(sin((p.x+p.y)*.21 + t*1.3)*.25 + sin((p.x*1.7 - p.y)*.37 - t*1.9)*.12*lod + sin((p.x - p.y*1.3)*.8 + t*2.4)*.05*lod); }",
        "void main(){",
        "  float dist = length(cameraPosition - vW); float lod = clamp(1.0 - dist/260.0, 0.0, 1.0);",
        "  vec2 p = vW.xz; float e = .5, h0 = hgt(p, uTime, lod), hx = hgt(p + vec2(e, 0.), uTime, lod), hz = hgt(p + vec2(0., e), uTime, lod);",
        "  vec3 n = normalize(vec3(-(hx - h0)*1.4*(.35 + .65*lod), 1.0, -(hz - h0)*1.4*(.35 + .65*lod)));",
        "  vec3 V = normalize(cameraPosition - vW);",
        "  float fres = pow(1.0 - max(dot(n, V), 0.0), 3.0);",
        "  vec3 R = reflect(-V, n);",
        "  vec3 sky = mix(uHor, uTop, clamp(R.y*1.5, 0.0, 1.0));",
        "  float sd = vW.z - " + SHORE.toFixed(1) + ";",
        "  vec3 base = mix(uShallow, uDeep, clamp(sd/60.0, 0.0, 1.0)) * (.9 + .12*h0);",
        "  vec3 col = mix(base, sky, clamp(.16 + .7*fres, 0.0, 1.0));",
        "  float sp = pow(max(dot(R, normalize(uSunDir)), 0.0), 140.0);",
        "  col += uSunCol * sp * (.25 + 1.1*uDay);",
        "  float tw = pow(max(sin(p.x*1.9 + uTime*3.0)*sin(p.y*2.3 - uTime*2.4), 0.0), 18.0);",     /* tiny sparkles */
        "  col += uSunCol * tw * .22 * (.3 + uDay) * smoothstep(8.0, 60.0, sd) * lod * lod;",
        "  float foam = smoothstep(6.5, 0.0, sd + sin(p.x*.22 + uTime*.9)*1.4 + sin(p.x*.7 - uTime*1.7)*.45*lod);",
        "  col = mix(col, vec3(.96), foam*.6);",
        "  gl_FragColor = vec4(col, 1.0);", T.ShaderChunk.fog_fragment, "}"].join("\n")
    });
    const geo = new T.PlaneGeometry(2600, 900, 52, 18); geo.rotateX(-Math.PI / 2);
    const sea = new T.Mesh(geo, mat); sea.position.set(0, .6, SHORE + 450); sea.frustumCulled = false; sea.renderOrder = -2; scene.add(sea);
    /* beach / promenade between the road and the sea */
    const sand = std({ color: 0x8f7f5c, roughness: 1 }, (m, k) => { m.color.setHex(0x8f7f5c).lerp(new T.Color(0x24231f), 1 - k.day * .93); });
    const bh = SHORE + 6 - 131, g2 = new T.PlaneGeometry(2600, bh, 52, 2); g2.rotateX(-Math.PI / 2);
    const beach = new T.Mesh(g2, sand); beach.position.set(0, .55, 131 + bh / 2); scene.add(beach);
    S.sea = { mat, mesh: sea };
  }
  function std(opts, theme) { const m = new T.MeshStandardMaterial(opts); if (theme) ctx.themed.push([m, theme]); return m; }
  let C = null;
  function updateSea(dt) {
    if (!C) C = { deepN: new T.Color(0x030c18), deepD: new T.Color(0x0e5a78), shalN: new T.Color(0x0b2a40), shalD: new T.Color(0x3fb0c6) };
    if (!S.sea) return;
    const u = S.sea.mat.uniforms, e = ctx.env();
    u.uTime.value += dt;
    if (!e) return;
    const d = e.d;
    u.uDeep.value.copy(C.deepN).lerp(C.deepD, d);
    u.uShallow.value.copy(C.shalN).lerp(C.shalD, d);
    u.uHor.value.copy(e.hor); u.uTop.value.copy(e.top); u.uSunCol.value.copy(e.sunCol); u.uDay.value = d;
    const o = ctx.orb; u.uSunDir.value.set(o.position.x, o.position.y - 0, o.position.z - 130).normalize();
  }

  /* ======================================================================
     2. RING ROAD + TRAFFIC
     ====================================================================== */
  const ROAD = { cx: 82, zf: 100.5, zb: -102 };
  const LANE_DEFS = [{ o: -9, cw: true, v: 7.5 }, { o: -3, cw: true, v: 9 }, { o: 3, cw: false, v: 10.5 }, { o: 9, cw: false, v: 8.5 }];
  const laneZ0 = ROAD.zf - 9;                                   /* z of the inner lane on the front road = 91.5 */

  function buildBackRoad() {
    const asp = matByName("Asphalt"); if (!asp) return;
    const m = new T.Mesh(new T.PlaneGeometry(188, 24), asp); m.rotation.x = -Math.PI / 2; m.position.set(0, .112, -102); scene.add(m);
  }
  function ringPath(o, cw) {
    const xr = ROAD.cx + o, zf = ROAD.zf + o, zb = ROAD.zb - o, r = 13 + (o + 9) * .55;
    const pts = cw ? [[xr, zf], [-xr, zf], [-xr, zb], [xr, zb]] : [[-xr, zf], [xr, zf], [xr, zb], [-xr, zb]];
    return rounded(pts, r, true);
  }
  let beamGeo = null;
  function ringCar(hex) {
    const c = ctx.makeCar(hex, true);
    if (!beamGeo) {
      beamGeo = new T.PlaneGeometry(3.4, 11); const bp = beamGeo.attributes.position;
      for (let i = 0; i < bp.count; i++) bp.setX(i, bp.getX(i) * (.45 + .55 * (bp.getY(i) + 5.5) / 11));
      beamGeo.rotateX(Math.PI / 2); beamGeo.rotateY(Math.PI / 2);
    }
    const beam = new T.Mesh(beamGeo, ctx.M.beam); beam.position.set(8, -.04, 0); c.add(beam);
    return c;
  }
  function buildRing() {
    const spacing = S.lite ? 96 : 56, r = ctx.mkRng(4242);
    LANE_DEFS.forEach((d, li) => {
      const path = ringPath(d.o, d.cw), n = Math.max(3, Math.floor(path.len / spacing));
      const lane = { o: d.o, v: d.v, path, cars: [], n };
      for (let i = 0; i < n; i++) {
        const node = ringCar(ctx.CAR_COLORS[(r() * ctx.CAR_COLORS.length) | 0]);
        const car = { node, s: i * (path.len / n) + (r() - .5) * 8, lane, visitor: li === 0 && i % 3 === 1, st: "RING", id: "L" + li + "-" + i };
        node.position.y = .11; scene.add(node); lane.cars.push(car);
        placeCar(car, path.at(car.s));
      }
      S.lanes.push(lane);
    });
    S.mergeS = S.lanes[0].path.nearestS(38, laneZ0);
  }
  function placeCar(car, p, rev) {
    const n = car.node; n.position.x = p.x; n.position.z = p.z;
    const h = headingOf(p.dx, p.dz) + (rev ? Math.PI : 0);
    if (car.h == null) car.h = h; else car.h = lerpAngle(car.h, h, .35);
    n.rotation.y = car.h;
  }
  function nothingBehind(lane, me, gap) {
    const L = lane.path.len;
    return !lane.cars.some((c) => c !== me && (((me.s - c.s) % L) + L) % L < gap);
  }
  function stepRing(dt) {
    S.lanes.forEach((lane) => {
      for (let i = 0; i < lane.cars.length; i++) {
        const c = lane.cars[i], p = lane.path.at(c.s);
        c.f = c.f == null ? p.f : c.f + (p.f - c.f) * Math.min(1, dt * 4);
        c.s += lane.v * c.f * dt;
        const q = lane.path.at(c.s); placeCar(c, q);
        if (c.visitor && lane === S.lanes[0] && !S.lot && q.z > 89 && q.x < -29.5 && q.x > -34 && Math.random() < .85 && nothingBehind(lane, c, 48) && !pedNear(GATE.carIn)) startEnter(c, lane, i, q);
      }
    });
  }

  /* ======================================================================
     3. GATES, PILLARS, BOOTH, BARRIERS
     ====================================================================== */
  const GATE = { carIn: -44, carOut: 44, half: 4.5 };
  function buildGates() {
    const wallMat = matByName("Perimeter_Wall"), stone = matByName("Plaza_Stone"), gold = matByName("Gold_Metal"), asp = matByName("Asphalt"), glass = matByName("Glass_Reflective");
    if (!wallMat || !stone) return;
    /* cut the long front wall (one box x -59..59, z 76.6..77) and rebuild it with openings */
    let cut = false;
    ctx.root.traverse((o) => {
      if (cut || !o.isMesh || o.material !== wallMat || !o.geometry.index) return;
      const pos = o.geometry.attributes.position, idx = o.geometry.index.array, keep = [];
      for (let i = 0; i < idx.length; i += 3) {
        let inside = true;
        for (let k = 0; k < 3; k++) { const v = idx[i + k]; if (!(pos.getZ(v) >= 76.5 && Math.abs(pos.getX(v)) <= 59.01)) inside = false; }
        if (!inside) keep.push(idx[i], idx[i + 1], idx[i + 2]);
      }
      if (keep.length < idx.length) { o.geometry.setIndex(keep); cut = true; }
    });
    if (!cut) return;
    const gaps = [[-48.5, -39.5], [-4, 4], [39.5, 48.5]], segs = [];
    let x0 = -59; gaps.forEach(([a, b]) => { segs.push([x0, a]); x0 = b; }); segs.push([x0, 59]);
    segs.forEach(([a, b]) => boxMesh(b - a, 1.9, .4, (a + b) / 2, .95, 76.8, wallMat));
    const pillar = (x, h) => { boxMesh(1.1, h, 1.3, x, h / 2, 76.8, stone); if (gold) boxMesh(1.3, .16, 1.5, x, h + .08, 76.8, gold); };
    [-48.5, -39.5, 39.5, 48.5].forEach((x) => pillar(x, 2.5));
    [-4, 4].forEach((x) => pillar(x, 3.3));
    /* pavement continues beyond the plaza strip, and the driveways cross it */
    if (stone) { boxMesh(125, .15, 6, 127.5, .075, 85.5, stone); boxMesh(125, .15, 6, -127.5, .075, 85.5, stone); }
    if (asp) [GATE.carIn, GATE.carOut].forEach((x) => boxMesh(9, .165, 11.8, x, .0825, 82.8, asp));
    /* "MAIN ENTRANCE" over the pedestrian gate */
    boxMesh(9.6, .5, .7, 0, 3.55, 76.8, stone);
    const sign = new T.Mesh(new T.PlaneGeometry(7.2, 1.02), new T.MeshBasicMaterial({ map: textTex("MAIN ENTRANCE"), fog: false })); sign.position.set(0, 3.55, 77.17); scene.add(sign);
    /* guard booth beside the entry gate */
    boxMesh(2.4, 2.7, 2.2, -52.2, 1.35, 79.6, stone);
    if (glass) boxMesh(2.0, 1.1, .06, -52.2, 1.75, 80.72, glass);
    boxMesh(2.9, .16, 2.7, -52.2, 2.78, 79.6, gold || stone);
    /* barrier arms (lift when a car is close) */
    const stripes = stripeTex(), armMat = new T.MeshLambertMaterial({ map: stripes });
    [[GATE.carIn, -1], [GATE.carOut, 1]].forEach(([cx, side]) => {
      const hingeX = side < 0 ? cx - 3.85 : cx + 3.85;                         /* hinge on the outer edge of the opening */
      const pivot = new T.Group(); pivot.position.set(hingeX, .95, 79.4); if (side > 0) pivot.rotation.y = Math.PI;
      const arm = new T.Mesh(new T.BoxGeometry(8.5, .13, .13), armMat); arm.position.set(4.25, 0, 0); pivot.add(arm);
      boxMesh(.35, .95, .35, hingeX, .475, 79.4, gold || stone);
      scene.add(pivot); S.gates.push({ x: cx, pivot, open: 0 });
    });
  }
  function stepGates(dt) {
    S.gates.forEach((g) => {
      let near = false;
      S.visitors.forEach((v) => { if ((v.st === "ENTER" || v.st === "LEAVE") && Math.abs(v.node.position.x - g.x) < 6 && v.node.position.z > 70 && v.node.position.z < 100) near = true; });
      g.open += ((near ? 1 : 0) - g.open) * Math.min(1, dt * 3);
      g.pivot.rotation.z = g.open * 1.25;
    });
  }

  /* ======================================================================
     4. VISITOR CARS  (inner lane -> entry gate -> bay -> exit gate -> inner lane)
     ====================================================================== */
  function buildSlots() {
    const taken = [];
    ctx.root.traverse((o) => { if (/^Car(\.?\d+)?$/.test(o.name) && Math.abs(o.position.z - 60) < .5) taken.push(o.position.x); });
    for (let i = 0; i < 12; i++) {
      [-1, 1].forEach((sg) => {
        const x = +(sg * (22 + 3.4 * i)).toFixed(2);
        if (x < -40 || x > 40 || Math.abs(x) < 21) return;
        if (taken.some((t) => Math.abs(t - x) < 1)) return;
        S.slots.push({ x, busy: false });
      });
    }
  }
  const pedNear = (x) => S.people.some((p) => p.shown && Math.abs(p.x - x) < 5 && Math.abs(p.z - 85.6) < 3.2);
  function startEnter(c, lane, idx, q) {
    const free = S.slots.filter((s) => !s.busy); if (!free.length) return;
    const slot = free[(Math.random() * free.length) | 0];
    slot.busy = true; S.lot = c; lane.cars.splice(idx, 1);
    c.st = "ENTER"; c.slot = slot; c.rev = false;
    c.path = rounded([[q.x, laneZ0], [GATE.carIn, laneZ0], [GATE.carIn, 70], [slot.x + 4, 70]], [0, 6, 4, 0], false);
    c.pathS = 0; c.v = lane.v * q.f; c.cruise = 7; c.dec = 2.6; c.stopEnd = true;
    c.holds = [{ s: c.path.nearestS(GATE.carIn, 87.9), cond: () => pedNear(GATE.carIn) }];
    S.visitors.push(c); log("car-turn-in", c.id, q.x, q.z, true, "leaves ring at the entry gate");
  }
  function startLeave(c) {
    const slot = c.slot;
    c.st = "LEAVE"; S.lot = c; c.rev = false;
    c.path = rounded([[slot.x, 60], [slot.x, 70], [GATE.carOut, 70], [GATE.carOut, laneZ0], [36.5, laneZ0]], [0, 4, 5, 6, 0], false);
    c.pathS = 0; c.v = 0; c.cruise = 4.6; c.dec = 2.6; c.stopEnd = false;
    const lane = S.lanes[0];
    c.holds = [{ s: c.path.nearestS(GATE.carOut, 79.2), cond: () => pedNear(GATE.carOut) || !mergeClear(lane) }];
    c.h = null;
  }
  function mergeClear(lane) {                                         /* no lane car arriving at the merge point within ~8 s, none just past it */
    const L = lane.path.len, reach = lane.v * 8.5 + 14;
    for (let i = 0; i < lane.cars.length; i++) {
      const d = ((lane.cars[i].s - S.mergeS + L / 2) % L + L) % L - L / 2;       /* + = already past, - = still coming */
      if (d > -reach && d < 16) return false;
    }
    return true;
  }
  function stepVisitor(c, dt) {
    if (c.st === "ENTER" || c.st === "REVERSE" || c.st === "LEAVE") {
      let target = c.cruise; const rem = c.path.len - c.pathS;
      if (c.stopEnd) target = Math.min(target, Math.sqrt(2 * c.dec * Math.max(0, rem - .05)) + .25);
      if (c.st === "LEAVE" && c.path) { const hl = S.lanes[0].v; if (c.pathS > c.path.len - 20) target = Math.max(target, hl); }
      c.holds.forEach((h) => {
        if (h.s > c.pathS - .05 && h.cond()) { const d = h.s - c.pathS; target = Math.min(target, d < .4 ? 0 : Math.sqrt(2 * c.dec * (d - .3))); }
      });
      const acc = target > c.v ? 2.4 : 5.5;
      c.v += clamp(target - c.v, -acc * dt, acc * dt);
      const p = c.path.at(c.pathS, P0);
      c.pathS += c.v * (c.rev ? 1 : Math.max(.7, p.f)) * dt;
      const q = c.path.at(c.pathS, P0); placeCar(c, q, c.rev);
      if (c.stopEnd && c.path.len - c.pathS < .12 && c.v < .6) arrived(c);
      if (!c.stopEnd && c.pathS >= c.path.len - .05) merged(c);
    } else if (c.st === "PARK") {
      c.wait -= dt;
      if (c.wait <= 0 && (c.driverBack || !c.driver) && !S.lot) startLeave(c);
    }
  }
  function arrived(c) {
    if (c.st === "ENTER") {                                           /* at the aisle: back into the bay */
      c.st = "REVERSE"; c.rev = true; c.v = 0; c.cruise = 2.6; c.dec = 1.6; c.stopEnd = true;
      c.path = rounded([[c.slot.x + 4, 70], [c.slot.x, 70], [c.slot.x, 60]], [0, 4, 0], false); c.pathS = 0; c.holds = [];
    } else if (c.st === "REVERSE") {
      c.st = "PARK"; c.rev = false; c.v = 0; c.node.position.set(c.slot.x, .11, 60); c.node.rotation.y = -Math.PI / 2; c.h = -Math.PI / 2;
      S.lot = null; c.wait = rnd(25, 50); c.driver = null; c.driverBack = false;
      sendDriver(c);
    }
  }
  function merged(c) {
    const lane = S.lanes[0];
    c.st = "RING"; c.slot.busy = false; c.slot = null; S.lot = null;
    c.s = lane.path.nearestS(c.node.position.x, c.node.position.z); c.f = null;
    lane.cars.push(c); S.visitors.splice(S.visitors.indexOf(c), 1);
    log("car-merged", c.id, c.node.position.x, c.node.position.z, true, "back on the road");
  }

  /* ======================================================================
     5. PEOPLE
     ====================================================================== */
  const SKIN = [0xf0c8a0, 0xd9a577, 0xb8814f, 0x8a5a34, 0xe5b88e];
  const OUTFIT = [0x2d5f8a, 0xb5482f, 0x3b7a57, 0xd8d3c4, 0x6a4a8a, 0x23252b, 0xc79b2d, 0xe4e0d6, 0x8a2f3a];
  const PANTS = [0x23262e, 0x3a4256, 0x5b4a3a, 0x2a3a2f, 0x6b6e75];
  const matCache = {};
  const lam = (hex) => matCache[hex] || (matCache[hex] = new T.MeshLambertMaterial({ color: hex }));
  let G = null;
  function geos() {
    if (G) return G;
    const leg = new T.BoxGeometry(.14, .82, .16); leg.translate(0, -.41, 0);
    const arm = new T.BoxGeometry(.1, .6, .11); arm.translate(0, -.28, 0);
    G = { torso: new T.CylinderGeometry(.21, .25, .64, 8), head: new T.SphereGeometry(.14, 8, 6), leg, arm, hat: new T.CylinderGeometry(.155, .155, .08, 8) };
    return G;
  }
  function makePerson(guard) {
    const g = geos(), grp = new T.Group();
    const outfit = guard ? 0x1d2a47 : OUTFIT[(Math.random() * OUTFIT.length) | 0], pants = guard ? 0x14161a : PANTS[(Math.random() * PANTS.length) | 0], skin = SKIN[(Math.random() * SKIN.length) | 0];
    const sc = guard ? 1.04 : rnd(.92, 1.06);
    const torso = new T.Mesh(g.torso, lam(outfit)); torso.position.y = 1.12;
    const head = new T.Mesh(g.head, lam(skin)); head.position.y = 1.58;
    const mk = (geo, m, x, y) => { const p = new T.Group(); p.position.set(x, y, 0); const me = new T.Mesh(geo, m); p.add(me); grp.add(p); return p; };
    const legL = mk(g.leg, lam(pants), -.09, .82), legR = mk(g.leg, lam(pants), .09, .82);
    const armL = mk(g.arm, lam(outfit), -.3, 1.4), armR = mk(g.arm, lam(outfit), .3, 1.4);
    grp.add(torso, head);
    if (guard) { const hat = new T.Mesh(g.hat, lam(0xf0c230)); hat.position.y = 1.7; grp.add(hat); }
    grp.scale.setScalar(sc);
    scene.add(grp);
    return { g: grp, legL, legR, armL, armR, head, ph: Math.random() * 6 };
  }
  function addPerson(o) {
    const m = makePerson(false);
    const p = Object.assign(m, { path: o.path, s: o.s || 0, speed: rnd(1.15, 1.6), kind: o.kind, stage: o.stage, shown: true, x: 0, z: 0, pauses: o.pauses || [], pausing: 0, car: o.car || null, dwell: 0, id: "P" + (S.people.length + Math.random().toFixed(3)) });
    S.people.push(p); placePerson(p); return p;
  }
  function placePerson(p, dt) {
    const q = p.path.at(p.s, P0);
    p.x = q.x; p.z = q.z; p.g.position.set(q.x, p.yy || 0, q.z);
    if (p.dir == null) p.dir = Math.atan2(q.dx, q.dz); else p.dir = lerpAngle(p.dir, Math.atan2(q.dx, q.dz), dt ? Math.min(1, dt * 8) : 1);
    p.g.rotation.y = p.dir;
  }
  function swing(p, dt, moving, sp) {
    if (moving) p.ph += dt * sp * 4.6;
    const a = moving ? Math.sin(p.ph) * .6 : 0;
    p.legL.rotation.x = a; p.legR.rotation.x = -a; p.armL.rotation.x = -a * .8; p.armR.rotation.x = a * .8;
  }
  function pathTo(points, radii) { return rounded(points, radii, false); }
  const reversePts = (pts) => pts.slice().reverse();
  const SW = 85.6;

  function visitRoute(side) {                                                 /* sidewalk end -> gate -> mall door */
    const e = side * 178;
    const pts = [[e, SW], [0, SW], [0, 66], [0, 52], [side * 17, 46], [side * 17, 14], [side * 4, 11.4]];
    return { pts, in: pathTo(pts, [0, 3, 2, 3, 6, 5, 0]), out: null, e };
  }
  function spawnVisitor(preseed) {
    const side = Math.random() < .5 ? -1 : 1, r = visitRoute(side);
    if (!preseed && vis(r.e, 1, SW, 6)) { S.spawnT = 1; return; }
    const path = r.in, s0 = preseed ? rnd(0, path.len * .7) : 0;
    const gateS = path.nearestS(0, 80.8);
    const p = addPerson({ path, s: s0, kind: "visit", stage: "in", pauses: [{ s: gateS, dur: rnd(2.2, 3.6), done: s0 > gateS }] });
    p.route = r; if (!preseed) log("spawn", p.id, r.e, SW, false, "pavement end, off camera");
  }
  function spawnWalker(preseed) {
    const dir = Math.random() < .5 ? -1 : 1, e = -dir * 178, z = SW + rnd(-1.4, 1.4);
    if (!preseed && vis(e, 1, z, 6)) { S.spawnT = 1; return; }
    const path = pathTo([[e, z], [-e, z]], 0), s0 = preseed ? rnd(0, path.len * .8) : 0;
    const p = addPerson({ path, s: s0, kind: "pass", stage: "walk" });
    if (!preseed) log("spawn", p.id, e, z, false, "pavement end, off camera");
  }
  function sendDriver(car) {                                                    /* park -> person gets out */
    if (S.people.length >= S.maxPeople) return;
    const sx = car.slot.x, side = sx < 0 ? -1 : 1;
    const pts = [[sx + 1.7, 64.4], [side * 6, 64.4], [side * 2, 56], [side * 17, 46], [side * 17, 14], [side * 4, 11.4]];
    const path = pathTo(pts, [0, 3, 4, 6, 5, 0]);
    const p = addPerson({ path, s: 0, kind: "driver", stage: "in", car }); p.carPts = pts;
    p.g.scale.setScalar(.01); p.emerge = 0; car.driver = p; car.driverBack = false;
    log("person-out-of-car", p.id, sx, 64, vis(sx, 1, 64, 3), "steps out beside the parked car (hidden by the car)");
  }
  function endOfRoute(p) {
    if (p.kind === "pass") { p.shown = false; return true; }
    return false;
  }
  function carCommitted(x) {
    return S.visitors.some((v) => (v.st === "ENTER" || v.st === "LEAVE") && Math.abs(v.node.position.x - x) < 2.8 && v.node.position.z > 81.4 && v.node.position.z < 88.7 && v.v > .2);
  }
  function stepPerson(p, dt) {
    if (!p.shown) return;
    if (p.emerge != null && p.emerge < 1) { p.emerge = Math.min(1, p.emerge + dt * 3); p.g.scale.setScalar(.01 + p.emerge * .99); }
    if (p.stage === "dwell") {
      p.dwell -= dt; p.g.visible = false;
      if (p.dwell <= 0) {                                                      /* steps out of the mall door */
        p.g.visible = true; p.stage = "out"; p.s = 0;
        const rev = reversePts(p.pts), rr = p.rad.slice().reverse();
        if (p.kind === "visit") { const far = Math.sign(p.pts[0][0]) * 182; rev.push([far, SW]); rr.push(0); rr[rr.length - 2] = 0; }
        p.path = pathTo(rev, rr); p.pauses = [];
        log("person-out-of-door", p.id, p.x, p.z, true, "leaves the mall door (interior threshold)");
      }
      return;
    }
    let moving = true, sp = p.speed;
    if (p.pausing > 0) { p.pausing -= dt; moving = false; }
    else {
      for (let i = 0; i < p.pauses.length; i++) { const q = p.pauses[i]; if (!q.done && p.s >= q.s) { q.done = true; p.pausing = q.dur; moving = false; } }
      /* wait for a car on the driveway crossing */
      if (moving && (p.kind === "pass" || (p.kind === "visit" && p.stage === "in" && p.z > 82)) && Math.abs(p.z - SW) < 2.6) {
        [GATE.carIn, GATE.carOut].forEach((cx) => { const dx = Math.abs(p.x - cx); if (dx < 7 && carCommitted(cx)) moving = false; });
      }
      /* queue: do not walk into the person ahead */
      if (moving) {
        const hx = Math.sin(p.dir), hz = Math.cos(p.dir);
        for (let i = 0; i < S.people.length; i++) {
          const o = S.people[i]; if (o === p || !o.shown || o.stage === "dwell") continue;
          const dx = o.x - p.x, dz = o.z - p.z, d = Math.hypot(dx, dz);
          if (d < 1.05 && (dx * hx + dz * hz) / (d || 1) > .55 && Math.cos(o.dir - p.dir) > .5) { moving = false; break; }
        }
      }
    }
    if (moving) p.s += sp * dt;
    placePerson(p, dt); swing(p, dt, moving && !p.hold, sp);
    if (p.s >= p.path.len - .02) finishPerson(p);
  }
  function finishPerson(p) {
    if (p.kind === "pass" || (p.kind === "visit" && p.stage === "out")) {                 /* far end of the pavement: only vanish when nobody can see it */
      if (vis(p.x, 1, p.z, 3)) { p.s = p.path.len - .02; p.hold = true; return; }
      despawn(p, "walked off the pavement, off camera"); return;
    }
    if (p.stage === "in") {                                                              /* reached the mall door */
      p.rad = p.kind === "driver" ? [0, 3, 4, 6, 5, 0] : [0, 3, 2, 3, 6, 5, 0]; p.pts = p.kind === "driver" ? p.carPts : p.route.pts;
      p.stage = "dwell"; p.dwell = rnd(14, 34); p.g.visible = false;
      log("person-into-door", p.id, p.x, p.z, true, "enters the mall door (interior threshold)");
      return;
    }
    if (p.stage === "out" && p.kind === "driver") {                                      /* back at the car: gets in */
      const car = p.car; if (car) { car.driverBack = true; car.driver = null; }
      despawn(p, "gets into the car (hidden by the car)", true);
    }
  }
  function despawn(p, why, hidden) {
    p.shown = false; const v = vis(p.x, 1, p.z, 2);
    log("despawn", p.id, p.x, p.z, hidden ? false : v, why);
    p.g.visible = false;
  }
  function stepPeople(dt) {
    S.people.forEach((p) => stepPerson(p, dt));
    for (let i = S.people.length - 1; i >= 0; i--) if (!S.people[i].shown) { scene.remove(S.people[i].g); S.people.splice(i, 1); }
    S.spawnT -= dt;
    if (S.spawnT <= 0 && S.people.length < S.maxPeople) { S.spawnT = rnd(3, 6.5); Math.random() < .5 ? spawnVisitor(false) : spawnWalker(false); }
  }

  /* guards: wave / check */
  function buildGuards() {
    [[-2.3, 79.8, 0], [2.3, 79.8, 1], [-46.9, 81.6, 2], [47.6, 81.6, 3]].forEach(([x, z, k]) => {
      const m = makePerson(true); m.g.position.set(x, 0, z); m.g.rotation.y = k === 2 ? .5 : (k === 3 ? -.5 : 0); m.k = k; m.t = Math.random() * 6; S.guards.push(m);
    });
  }
  function stepGuards(dt) {
    S.guards.forEach((m) => {
      m.t += dt;
      if (m.k === 0) {                                                       /* waves visitors in */
        m.armR.rotation.x = -2.3 + Math.sin(m.t * 3.2) * .35; m.armR.rotation.z = -.25; m.armL.rotation.x = 0;
        m.head.rotation.y = Math.sin(m.t * .6) * .35;
      } else if (m.k === 1) {                                                /* checks: arm forward, glances */
        m.armR.rotation.x = -1.2 + Math.sin(m.t * 1.3) * .08; m.armL.rotation.x = -.15 + Math.sin(m.t * .8) * .06;
        m.head.rotation.y = Math.sin(m.t * .45 + 1) * .5;
      } else {                                                               /* car gate: waves when the barrier is open */
        const g = S.gates[m.k - 2], o = g ? g.open : 0;
        m.armR.rotation.x = -.1 + o * (-2.0 + Math.sin(m.t * 4) * .4); m.head.rotation.y = Math.sin(m.t * .5) * .4;
      }
      m.legL.rotation.x = m.legR.rotation.x = 0;
    });
  }

  /* ======================================================================
     6. BIRDS
     ====================================================================== */
  function buildBirds() {
    const n = S.lite ? 6 : 12, bodyG = new T.SphereGeometry(.28, 6, 4); bodyG.scale(2.0, .7, .8);
    const wingG = new T.BufferGeometry();
    wingG.setAttribute("position", new T.Float32BufferAttribute([.45, 0, .05, -.4, 0, .05, -.15, 0, -1.3, .45, 0, .05, -.15, 0, -1.3, .2, 0, -.7], 3));   /* a swept wing, pointing along -z */
    wingG.computeVertexNormals();
    const mat = new T.MeshLambertMaterial({ color: 0xf2f4f6, side: T.DoubleSide, transparent: true, opacity: 1 });
    ctx.themed.push([mat, (m, k) => { m.opacity = clamp((k.day - .12) / .35, 0, 1); m.color.setHex(0xf2f4f6).lerp(new T.Color(0x5d6a80), 1 - k.day); }]);
    S.birdMat = mat;
    const r = ctx.mkRng(31);
    for (let i = 0; i < n; i++) {
      const sea = i % 3 === 2, g = new T.Group();
      const body = new T.Mesh(bodyG, mat), wl = new T.Mesh(wingG, mat), wr = new T.Mesh(wingG, mat); wr.scale.z = -1;
      g.rotation.order = "YXZ"; g.add(body, wl, wr); g.scale.setScalar(1.5 + r() * .6); scene.add(g);
      S.birds.push({ g, wl, wr, cx: sea ? (r() - .5) * 120 : (r() - .5) * 50, cz: sea ? 190 + r() * 40 : 72 + r() * 14, a0: r() * TAU, w: (.07 + r() * .05) * (r() < .5 ? 1 : -1),
        r0: sea ? 50 + r() * 40 : 30 + r() * 22, r1: 6 + r() * 8, nu: .13 + r() * .1, y0: sea ? 26 + r() * 14 : 36 + r() * 16, y1: 4 + r() * 5, mu: .09 + r() * .08, ph: r() * TAU, fl: 3.6 + r() * 1.8, sw: r() * TAU, last: null, bank: 0 });
    }
  }
  function stepBirds(dt) {
    const t = clock;
    S.birds.forEach((b) => {
      const a = b.a0 + b.w * t, rad = b.r0 + b.r1 * Math.sin(b.nu * t + b.ph);
      const x = b.cx + Math.cos(a) * rad * 1.25, z = b.cz + Math.sin(a) * rad * .8, y = b.y0 + b.y1 * Math.sin(b.mu * t + b.ph * 2);
      if (b.last) {
        const dx = x - b.last[0], dz = z - b.last[2];
        if (dx * dx + dz * dz > 1e-8) {
          const yaw = Math.atan2(-dz, dx), turn = Math.sign(b.w) * .5;
          b.g.rotation.y = yaw; b.bank += (turn * (.45 + .25 * Math.sin(t * .4 + b.sw)) - b.bank) * Math.min(1, dt * 2);
          b.g.rotation.x = b.bank; b.g.rotation.z = clamp((y - b.last[1]) * 2, -.5, .5) * .6;
        }
      }
      b.last = [x, y, z]; b.g.position.set(x, y, z);
      const glide = Math.max(0, Math.sin(t * .35 + b.sw)), amp = .12 + .75 * (1 - glide), f = Math.sin(t * b.fl * (1 + .2 * (1 - glide)) + b.sw) * amp;
      b.wl.rotation.x = f; b.wr.rotation.x = -f;
    });
  }

  /* ======================================================================
     BUILD / UPDATE
     ====================================================================== */
  function build(c) {
    if (!c || !c.T) return false;
    ctx = c; T = c.T; scene = c.scene; camera = c.camera;
    S.lite = Math.min(window.innerWidth || 1200, window.innerHeight || 800) < 600 || (navigator.hardwareConcurrency || 8) <= 4;
    S.maxPeople = S.lite ? 8 : 15;
    const tryDo = (name, fn) => { try { fn(); return true; } catch (e) { console.warn("scene-life: " + name + " skipped", e && e.message); return false; } };
    updFrustumSafe();
    tryDo("sea", buildSea);
    tryDo("back road", buildBackRoad);
    const gates = tryDo("gates", buildGates);
    const ring = tryDo("traffic", buildRing);
    tryDo("slots", buildSlots);
    if (gates) tryDo("guards", buildGuards);
    if (gates) tryDo("people", () => { for (let i = 0; i < (S.lite ? 4 : 8); i++) Math.random() < .5 ? spawnVisitor(true) : spawnWalker(true); });
    tryDo("birds", buildBirds);
    ready = ring;
    return ring;
  }
  function updFrustumSafe() { try { updFrustum(); } catch (e) { /* camera not ready */ } }
  function step(dt) {
    if (!ready) return;
    dt = Math.min(dt, .1); clock += dt;
    updFrustumSafe();
    stepRing(dt);
    for (let i = S.visitors.length - 1; i >= 0; i--) if (S.visitors[i]) stepVisitor(S.visitors[i], dt);
    stepGates(dt); stepPeople(dt); stepGuards(dt); stepBirds(dt); updateSea(dt);
  }
  function stats() {
    return {
      ready, lite: S.lite, lanes: S.lanes.map((l) => ({ o: l.o, cars: l.cars.length, v: l.v, len: Math.round(l.path.len) })),
      visitors: S.visitors.map((v) => ({ id: v.id, st: v.st, x: +v.node.position.x.toFixed(1), z: +v.node.position.z.toFixed(1) })), slots: S.slots.map((s) => ({ x: s.x, busy: s.busy })),
      people: S.people.length, guards: S.guards.length, birds: S.birds.length, gates: S.gates.length, sea: !!S.sea, events: events.length
    };
  }
  AM.sceneLife = {
    build, update: step, step, stats, events, get ready() { return ready; },
    _s: S, _allCars() { const a = []; S.lanes.forEach((l) => l.cars.forEach((c) => a.push(c))); S.visitors.forEach((c) => a.push(c)); return a; },
    _people() { return S.people; }, _vis: vis
  };
})();
