/* ==========================================================================
   js/map-renderer.js
   Draws the 3D-like floor (blocks, atrium, round pins), switches floors,
   and handles pan / pinch / wheel zoom with a smooth easing loop.

   Public API (window.AreaMap.map):
     setFloor(id)            -> Promise, resolves when the new floor is drawn
     getFloorId()
     applyFilter({category, text})
     highlight(id, {also:[], y})   pulse a pin and move the camera to it
     flyTo(id, {y})          y = where on screen to put it (0 top ... 1 bottom)
     resetView(animate)
     showUser({x, y}) / hideUser() / setUserHeading(deg|null)
                             live "You are here" dot + compass cone (x, y in %)
     setView("exterior"|"floor") / getView()
                             3D exterior (js/scene-3d.js) <-> floor map. Any call
                             that needs the floor map (setFloor, highlight, flyTo)
                             switches to it by itself.
   Events sent:   floor:changed, filter:applied, pin:click, view:changed {mode}
   Events heard:  sheet:open, sheet:close,
                  user:position {visible, x, y}, user:heading {deg}   (from sensors.js)
   ========================================================================== */
(function () {
  "use strict";

  const AM = window.AreaMap;
  const D = AM.data;
  const bus = AM.bus;

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

  const el = {
    scene: $("#scene"),
    camera: $("#camera"),
    plane: $("#plane"),
    pinPlane: $("#pinPlane"),
    switcher: $("#floorSwitcher"),
    badge: $("#floorBadge")
  };

  const state = {
    floorId: D.defaultFloor,
    selectedId: null,
    filter: { category: "all", text: "" }
  };

  /* ======================================================================
     1. FLOOR DRAWING
     ====================================================================== */
  /* One 3D block = shadow + two side faces + lifted top */
  function blockHTML(cls, rect, bh, attrs) {
    const [x, y, w, h] = rect;
    return `<div class="${cls}" ${attrs || ""} style="--x:${x};--y:${y};--w:${w};--h:${h};--bh:${bh}px">
      <i class="u-shadow"></i><i class="u-face u-left"></i><i class="u-face u-front"></i><i class="u-top"></i></div>`;
  }

  function unitHTML(u) {
    return blockHTML("unit", u.rect, u.h, `data-id="${u.id}" data-cat="${u.cat}"`);
  }

  function vacantHTML(v) {
    return blockHTML("unit is-vacant", v.rect, 8, `data-slot="${v.slot}"`);
  }

  function atriumHTML() {
    const L = D.layout;
    if (!L || !L.atrium) return "";                      /* a facility may have no atrium */
    const rails = blockHTML("atrium", L.atrium, 8, "");
    const esc2 = (L.escalators || []).map(([x, y, w, h]) => `<i class="escalator" style="--x:${x};--y:${y};--w:${w};--h:${h}"></i>`).join("");
    return rails + esc2;
  }

  function spotHTML(u) {
    return `<i class="spot" data-id="${u.id}" data-cat="${u.cat}" style="--x:${u.center[0]};--y:${u.center[1]};--bh:${u.h}px"></i>`;
  }

  function pinHTML(u, i) {
    return `<div class="pin-anchor" data-id="${u.id}" data-cat="${u.cat}" data-fac="${u.isFacility ? 1 : 0}" data-open="1"
        style="left:${u.center[0]}%;top:${u.center[1]}%;--lift:${u.h + 32}px;--i:${i}">
      <button class="pin" type="button" aria-label="${esc(u.name)}, ${esc(u.kind)}">
        <span class="pin-badge">${AM.icon(u.icon)}<i class="pin-dot"></i><em class="pin-closed">Closed</em></span>
        <span class="pin-label">${esc(u.short)}</span>
      </button></div>`;
  }

  function floorHTML(floor) {
    return [
      `<i class="ground-shadow"></i>`,
      `<div class="slab"><i class="s-front"></i><i class="s-left"></i></div>`,
      `<i class="walkway"></i>`,
      atriumHTML(),
      floor.vacant.map(vacantHTML).join(""),
      floor.units.filter((u) => !u.isFacility).map(unitHTML).join(""),
      floor.units.map(spotHTML).join("")
    ].join("");
  }

  /* Pins go to their own layer. Back rows first, so front pins overlap back pins. */
  function pinsHTML(floor) {
    return floor.units.slice().sort((a, b) => a.center[1] - b.center[1]).map(pinHTML).join("");
  }

  /* ======================================================================
     2. FLOOR SWITCHING
     ====================================================================== */
  function renderSwitcher() {
    /* highest floor on top, like a lift panel */
    el.switcher.innerHTML = D.floors.slice().reverse().map((f) =>
      `<button class="floor-btn" type="button" data-floor="${f.id}" aria-label="${f.name}" aria-pressed="${f.id === state.floorId}">${f.id}</button>`
    ).join("");
  }

  function drawFloor() {
    const floor = D.getFloor(state.floorId);
    el.plane.innerHTML = floorHTML(floor);
    el.pinPlane.innerHTML = pinsHTML(floor);
    applyFilter();
    refreshStatus();
    setSelected(state.selectedId);
    resetView(false);
  }

  let drawn = false;
  function setFloor(id) {
    const floor = D.getFloor(id);
    if (!floor) return Promise.resolve();
    if (view === "exterior") setView("floor");           /* choosing a floor = go inside */
    const changed = id !== state.floorId || !drawn;

    state.floorId = id;
    $$(".floor-btn", el.switcher).forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.floor === id)));
    if (view !== "exterior") el.badge.textContent = floor.name;

    if (!changed) return Promise.resolve();
    bus.emit("floor:changed", { floorId: id });
    state.selectedId = null;

    if (!drawn) { drawFloor(); drawn = true; return Promise.resolve(); }

    /* fade out, swap, fade in */
    return new Promise((resolve) => {
      el.scene.classList.add("is-swapping");
      setTimeout(() => {
        drawFloor();
        el.scene.classList.remove("is-swapping");
        resolve();
      }, 170);
    });
  }

  /* ======================================================================
     3. FILTER, SELECTION, LIVE STATUS
     ====================================================================== */
  function applyFilter(filter) {
    if (filter) state.filter = { category: filter.category || "all", text: filter.text || "" };
    const floor = D.getFloor(state.floorId);
    const text = state.filter.text.trim().toLowerCase();
    const cat = state.filter.category;
    let visible = 0;

    floor.units.forEach((u) => {
      const match =
        (cat === "all" || u.cat === cat) &&
        (!text || u.name.toLowerCase().includes(text) || u.kind.toLowerCase().includes(text) || u.desc.toLowerCase().includes(text));
      if (match) visible++;
      $$(`[data-id="${u.id}"]`, el.camera).forEach((n) => {
        if (n.classList.contains("pin-anchor") || n.classList.contains("unit")) n.classList.toggle("is-dim", !match);
      });
    });

    const result = { visible, total: floor.units.length, floorName: floor.name, active: cat !== "all" || !!text };
    bus.emit("filter:applied", result);
    return result;
  }

  function setSelected(id) {
    state.selectedId = id;
    $$(".is-selected", el.camera).forEach((n) => n.classList.remove("is-selected"));
    if (id) $$(`[data-id="${id}"]`, el.camera).forEach((n) => {
      if (n.classList.contains("pin-anchor") || n.classList.contains("unit")) n.classList.add("is-selected");
    });
  }

  /* green / red dot on every pin, from the device clock */
  function refreshStatus() {
    D.getFloor(state.floorId).units.forEach((u) => {
      const a = $(`.pin-anchor[data-id="${u.id}"]`, el.camera);
      if (a) a.dataset.open = D.statusOf(u).open ? "1" : "0";
    });
  }
  setInterval(refreshStatus, 60000);
  AM.bus.on("clock:changed", refreshStatus);

  /* ======================================================================
     4. CAMERA: pan, pinch, wheel zoom, easing
     cur = what is on screen, tgt = where it is heading
     ====================================================================== */
  const cam = { cur: { x: 0, y: 0, z: 1 }, tgt: { x: 0, y: 0, z: 1 }, fit: 1, home: { x: 0, y: 0 }, centre: { x: 0, y: 0 }, size: { w: 1, h: 1 }, raf: 0 };

  /* Measure the real on-screen size of the tilted floor (perspective included)
     and pick the zoom that fits it in the free area of the map. */
  const RESERVE_RIGHT = 40;     /* room for the floor switcher */
  const EXTRA_TOP = 80;         /* blocks + pins stick out above the floor edge */

  function setCam(x, y, z) {
    const s = el.camera.style;
    s.setProperty("--cam-x", x + "px");
    s.setProperty("--cam-y", y + "px");
    s.setProperty("--cam-z", z);
  }

  function computeFit() {
    const vp = el.scene.getBoundingClientRect();
    /* tall narrow stage (phone) -> tall floor; wide stage (tablet / desktop card) -> wide floor */
    el.scene.classList.toggle("is-wide", vp.width / vp.height > 0.8);
    setCam(0, 0, 1);
    const r1 = el.plane.getBoundingClientRect();
    cam.size = { w: r1.width, h: r1.height + EXTRA_TOP };           /* content size at zoom 1 */
    cam.fit = clamp(Math.min((vp.width - RESERVE_RIGHT - 8) / cam.size.w, (vp.height - 24) / cam.size.h), 0.3, 1.6);

    /* second pass at the final zoom: where is the floor's centre? */
    setCam(0, 0, cam.fit);
    const r2 = el.plane.getBoundingClientRect();
    const cx = r2.left + r2.width / 2 - (vp.left + vp.width / 2);
    const cy = (r2.top - EXTRA_TOP * cam.fit + r2.bottom) / 2 - (vp.top + vp.height / 2);
    cam.centre = { x: cx, y: cy };                                  /* floor centre offset at fit zoom */
    cam.home = homeAt(cam.fit);
  }

  /* where the floor is centred in the free area, at zoom z */
  function homeAt(z) {
    const k = z / cam.fit;
    return { x: -RESERVE_RIGHT / 2 - cam.centre.x * k, y: -cam.centre.y * k };
  }

  /* Pan bounds: the floor may never leave the screen. When it is smaller than
     the screen it can only wiggle a little; when zoomed in, you can pan until
     its edge reaches the opposite edge, plus a small margin. */
  function clampTarget() {
    const vp = el.scene.getBoundingClientRect();
    cam.tgt.z = clamp(cam.tgt.z, cam.fit * 0.8, cam.fit * 3.2);
    const z = cam.tgt.z, home = homeAt(z), margin = 48;
    const slackX = Math.max(0, (cam.size.w * z - (vp.width - RESERVE_RIGHT)) / 2) + margin;
    const slackY = Math.max(0, (cam.size.h * z - vp.height) / 2) + margin;
    cam.tgt.x = clamp(cam.tgt.x, home.x - slackX, home.x + slackX);
    cam.tgt.y = clamp(cam.tgt.y, home.y - slackY, home.y + slackY);
  }

  function paint() {
    const c = cam.cur;
    const rel = c.z / cam.fit;
    /* pins grow a little when zooming in, but far less than the map does */
    const pinScreen = clamp(1 + (rel - 1) * 0.22, 1, 1.3);
    const s = el.camera.style;
    s.setProperty("--cam-x", c.x.toFixed(1) + "px");
    s.setProperty("--cam-y", c.y.toFixed(1) + "px");
    s.setProperty("--cam-z", c.z.toFixed(4));
    s.setProperty("--pin-scale", (pinScreen / c.z).toFixed(4));
    el.pinPlane.classList.toggle("is-zoomed", rel > 1.3);      /* show facility labels */
    el.pinPlane.classList.toggle("is-close", rel > 2.0);       /* show full names */
  }

  function tick() {
    const k = 0.2, c = cam.cur, t = cam.tgt;
    c.x += (t.x - c.x) * k;
    c.y += (t.y - c.y) * k;
    c.z += (t.z - c.z) * k;
    paint();
    const done = Math.abs(t.x - c.x) < .15 && Math.abs(t.y - c.y) < .15 && Math.abs(t.z - c.z) < .0008;
    if (done) { c.x = t.x; c.y = t.y; c.z = t.z; paint(); cam.raf = 0; }
    else cam.raf = requestAnimationFrame(tick);
  }
  const kick = () => { if (!cam.raf) cam.raf = requestAnimationFrame(tick); };

  function resetView(animate) {
    computeFit();
    cam.tgt = { x: cam.home.x, y: cam.home.y, z: cam.fit };
    if (!animate) cam.cur = { ...cam.tgt };
    paint();
    kick();
  }

  /* zoom keeping the point under (px, py) fixed; px/py are relative to the centre */
  function zoomAt(px, py, newZ) {
    const z0 = cam.tgt.z;
    const z1 = clamp(newZ, cam.fit * 0.8, cam.fit * 3.2);
    const r = z1 / z0;
    cam.tgt.x = px - (px - cam.tgt.x) * r;
    cam.tgt.y = py - (py - cam.tgt.y) * r;
    cam.tgt.z = z1;
    clampTarget();
    kick();
  }

  /* centre a unit on screen. yFrac: 0.5 = middle, 0.25 = upper quarter */
  function flyTo(id, opts) {
    if (view === "exterior") setView("floor");
    const spot = $(`.spot[data-id="${id}"]`, el.plane);
    if (!spot) return;
    const yFrac = (opts && opts.y) != null ? opts.y : 0.5;
    const vp = el.scene.getBoundingClientRect();
    const r = spot.getBoundingClientRect();
    const px = r.left + r.width / 2 - (vp.left + vp.width / 2);   /* where it is now */
    const py = r.top + r.height / 2 - (vp.top + vp.height / 2);
    const dx = 0;
    const dy = vp.height * (yFrac - 0.5);                          /* where we want it */
    const z1 = Math.max(cam.tgt.z, cam.fit * 1.35);
    const ratio = z1 / cam.cur.z;
    cam.tgt.z = z1;
    cam.tgt.x = dx - ratio * (px - cam.cur.x);
    cam.tgt.y = dy - ratio * (py - cam.cur.y);
    clampTarget();
    kick();
  }

  function highlight(id, opts) {
    const ids = [id].concat((opts && opts.also) || []);
    ids.forEach((pid) => {
      const a = $(`.pin-anchor[data-id="${pid}"]`, el.camera);
      if (!a) return;
      a.classList.remove("is-dim", "is-pulse");
      void a.offsetWidth;                         /* restart animation */
      a.classList.add("is-pulse");
      setTimeout(() => a.classList.remove("is-pulse"), 3600);
    });
    flyTo(id, { y: (opts && opts.y) != null ? opts.y : 0.55 });
  }

  /* ---------- pointer gestures ---------- */
  const pointers = new Map();
  let drag = null, pinch = null, suppressClick = false;

  const rel = (e) => {
    const r = el.scene.getBoundingClientRect();
    return { x: e.clientX - (r.left + r.width / 2), y: e.clientY - (r.top + r.height / 2) };
  };

  el.scene.addEventListener("pointerdown", (e) => {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) {
      drag = { sx: e.clientX, sy: e.clientY, px: cam.tgt.x, py: cam.tgt.y, moved: false };
    } else if (pointers.size === 2) {
      const [a, b] = Array.from(pointers.values());
      pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), z: cam.tgt.z };
      drag = null;
    }
  });

  el.scene.addEventListener("pointermove", (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointers.size === 2 && pinch) {
      const [a, b] = Array.from(pointers.values());
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const r = el.scene.getBoundingClientRect();
      const cx = (a.x + b.x) / 2 - (r.left + r.width / 2);
      const cy = (a.y + b.y) / 2 - (r.top + r.height / 2);
      zoomAt(cx, cy, pinch.z * (d / pinch.d));
      suppressClick = true;
      return;
    }
    if (drag) {
      const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
      if (!drag.moved && Math.hypot(dx, dy) > 6) {
        drag.moved = true;
        suppressClick = true;
        try { el.scene.setPointerCapture(e.pointerId); } catch (_) { /* ignore */ }
      }
      if (drag.moved) {
        cam.tgt.x = drag.px + dx;
        cam.tgt.y = drag.py + dy;
        clampTarget();
        cam.cur.x = cam.tgt.x; cam.cur.y = cam.tgt.y;     /* follow the finger instantly */
        paint();
        kick();
      }
    }
  });

  function endPointer(e) {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (pointers.size === 0) { drag = null; setTimeout(() => { suppressClick = false; }, 0); }
  }
  el.scene.addEventListener("pointerup", endPointer);
  el.scene.addEventListener("pointercancel", endPointer);

  el.scene.addEventListener("wheel", (e) => {
    e.preventDefault();
    const p = rel(e);
    zoomAt(p.x, p.y, cam.tgt.z * Math.exp(-e.deltaY * 0.0015));
  }, { passive: false });

  el.scene.addEventListener("dblclick", (e) => {
    if (e.target.closest(".pin")) return;
    resetView(true);                                          /* double-tap empty map = reset */
  });

  /* ---------- clicks ---------- */
  el.pinPlane.addEventListener("click", (e) => {
    if (suppressClick) return;
    const btn = e.target.closest(".pin");
    if (!btn) return;
    const unit = D.getUnit(btn.closest(".pin-anchor").dataset.id);
    if (!unit) return;
    flyTo(unit.id, { y: 0.24 });                              /* keep it above the bottom sheet */
    bus.emit("pin:click", unit);
  });

  el.switcher.addEventListener("click", (e) => {
    const b = e.target.closest(".floor-btn");
    if (b) setFloor(b.dataset.floor);
  });

  bus.on("sheet:open", (unit) => setSelected(unit.id));
  bus.on("sheet:close", () => setSelected(null));

  if ("ResizeObserver" in window) {
    let first = true;
    new ResizeObserver(() => { if (first) { first = false; return; } if (drawn) resetView(false); }).observe(el.scene);
  }

  /* ======================================================================
     5. LIVE USER DOT + COMPASS CONE
     Own layer (.me-plane) above the pins, so it survives floor changes and is
     never hidden by a pin. x / y are percent of the floor, like every pin.
     deg = compass heading (0 = north, clockwise); the plan itself may be
     turned away from north (geo.bounds.rotationDeg), so the cone is rotated
     by (deg - rotationDeg) on the floor.
     ====================================================================== */
  const CARDINAL = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  const CARDINAL_LONG = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];
  const planRot = (D.geo && D.geo.bounds && Number(D.geo.bounds.rotationDeg)) || 0;

  const me = { on: false, hasRot: false, rot: 0 };
  /* Two layers on purpose: a flat cone and an upright dot in ONE 3D layer get
     cut up by the browser's depth sorting. Cone layer first, dot layer above. */
  const meGround = document.createElement("div");
  meGround.className = "me-plane";
  meGround.setAttribute("aria-hidden", "true");
  meGround.innerHTML = `<div class="me-anchor"><i class="me-aim"><i class="me-cone"></i></i></div>`;
  const mePlane = document.createElement("div");
  mePlane.className = "me-plane";
  mePlane.innerHTML =
    `<div class="me-anchor" role="img" aria-label="You are here">
      <div class="me-lift"><div class="me-bb">
        <i class="me-pulse"></i><i class="me-pulse p2"></i><i class="me-dot"></i>
        <span class="me-chip">You are here</span><span class="me-dir"></span>
      </div></div>
    </div>`;
  el.camera.appendChild(meGround);
  el.camera.appendChild(mePlane);
  const meNode = mePlane.firstElementChild;
  const meNodes = [meGround.firstElementChild, meNode];          /* kept in step: position + state classes */
  const meDir = $(".me-dir", meNode);
  const meSet = (cls, on) => meNodes.forEach((n) => n.classList.toggle(cls, on));

  function showUser(p) {
    if (!p || !isFinite(p.x) || !isFinite(p.y)) return;
    const left = clamp(p.x, 0, 100).toFixed(2) + "%", top = clamp(p.y, 0, 100).toFixed(2) + "%";
    meNodes.forEach((n) => { n.style.left = left; n.style.top = top; });
    if (me.on) return;
    me.on = true;
    meSet("is-on", true);
    /* turn the smooth glide on only after the first placement, so the dot never slides in from the centre */
    requestAnimationFrame(() => requestAnimationFrame(() => { if (me.on) meSet("is-glide", true); }));
  }

  function hideUser() {
    me.on = false;
    meSet("is-on", false);
    meSet("is-glide", false);
  }

  function setUserHeading(deg) {
    if (typeof deg !== "number" || !isFinite(deg)) {
      meSet("has-heading", false);
      me.hasRot = false;
      meNode.setAttribute("aria-label", "You are here");
      return;
    }
    const plan = deg - planRot;
    if (!me.hasRot) me.rot = plan;
    else me.rot += ((plan - me.rot + 540) % 360) - 180;          /* shortest way round, never a full spin */
    me.hasRot = true;
    meGround.firstElementChild.style.setProperty("--me-rot", me.rot.toFixed(1) + "deg");
    const i = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
    if (meDir.textContent !== CARDINAL[i]) {
      meDir.textContent = CARDINAL[i];
      meNode.setAttribute("aria-label", "You are here, facing " + CARDINAL_LONG[i]);
    }
    meSet("has-heading", true);
  }

  bus.on("user:position", (p) => { if (p && p.visible) showUser(p); else hideUser(); });
  bus.on("user:heading", (h) => setUserHeading(h ? h.deg : null));

  /* ======================================================================
     6. VIEW MODES: 3D exterior <-> floor map
     The exterior is only offered when the facility has one AND Three.js +
     WebGL work. Otherwise the app stays on the floor map, as before.
     ====================================================================== */
  const S3 = AM.scene3d;
  const hasExterior = !!(D.exterior && S3 && S3.supported);
  const mapEl = $("#map");
  const viewBtns = $$("#viewToggle button");
  let view = "floor", stopTimer = 0;

  function setView(mode) {
    if (mode !== "exterior" || !hasExterior) mode = "floor";
    if (mode === view) return;
    view = mode;
    clearTimeout(stopTimer);
    mapEl.classList.toggle("is-exterior", mode === "exterior");
    viewBtns.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === mode)));
    if (mode === "exterior") {
      el.badge.textContent = "Exterior";
      S3.start();
    } else {
      el.badge.textContent = D.getFloor(state.floorId).name;
      stopTimer = setTimeout(() => { if (view === "floor") S3.stop(); }, 350);   /* after the fade-out */
    }
    bus.emit("view:changed", { mode });
  }

  /* ======================================================================
     7. INIT + PUBLIC API
     ====================================================================== */
  AM.map = {
    setFloor,
    getFloorId: () => state.floorId,
    applyFilter,
    highlight,
    flyTo,
    resetView,
    showUser,
    hideUser,
    setUserHeading,
    setView,
    getView: () => view
  };

  AM.hydrateIcons();
  renderSwitcher();
  setFloor(D.defaultFloor);
  if (hasExterior) {
    $("#viewToggle").hidden = false;
    $("#enterFloor").hidden = false;
    viewBtns.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.view === "floor")));
    setView("exterior");                                 /* luxury entry view first */
  }
})();
