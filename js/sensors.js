/* ==========================================================================
   js/sensors.js
   Real device sensors for "where am I?" and floor detection.

   1. Geolocation   navigator.geolocation.watchPosition
                    -> inside the facility circle (data.geo) or out of track
   2. Barometer     window.Barometer / window.PressureSensor (Generic Sensor API)
                    -> pressure -> relative height -> floor number
   3. Altitude      GPS altitude, used only if no barometer exists and the
                    device reports a usable altitudeAccuracy
   4. DeviceMotion  tells us the phone is really moving (stairs / lift /
                    escalator), so a still phone never triggers a floor change
   5. Live dot      GPS -> x / y on the floor plan (data.geo.bounds), smoothed,
                    sent to js/map-renderer.js as "user:position"
   6. Compass       iOS webkitCompassHeading, or Android deviceorientationabsolute
                    (alpha / beta / gamma) -> "user:heading". Only an ABSOLUTE
                    (north-referenced) reading is used; a relative one would
                    point the wrong way, so then the cone stays hidden.
   7. Demo mode     index.html?demo=1 (or AreaMap.sensors.demo(true)) walks a
                    fake user around the floor, to test the dot + cone on a
                    desktop. It feeds the SAME conversion code as real GPS.

   HONEST NOTE: in 2026 almost no mobile browser exposes a barometer to web
   pages, so on most phones this module will take the fallback path (manual
   floor selection). The detection code is real and works when the sensor or
   a usable GPS altitude exists.

   Floor detection is RELATIVE: the first stable reading is calibrated to the
   floor currently shown on the map (the user's own choice). After that, every
   ~floorHeightM of height change moves the estimate one floor.

   Events sent:   sensors:fallback {reason}, sensors:status {tracking, inside},
                  sensors:message (string), sensors:floor-suggest {floorId},
                  user:position {visible, x, y}   (x / y in % of the floor),
                  user:heading {deg}              (0 = north, clockwise; null = no compass)
   Events heard:  locate:request, floor:changed, sensors:floor-dismissed
   reasons:       unsupported | no-floor-sensor | denied | out-of-track
   ========================================================================== */
(function () {
  "use strict";

  const AM = window.AreaMap;
  const D = AM.data;
  const bus = AM.bus;
  const G = D.geo;
  const FLOOR_IDS = D.floors.map((f) => f.id);

  const BaroCtor = window.Barometer || window.PressureSensor || null;

  const st = {
    watchId: null,
    tracking: false,
    inside: false,
    firstFix: true,
    outsideCount: 0,
    sawAltitude: false,
    baro: null,            /* running sensor object */
    baroWorking: false,
    altBuf: [],            /* recent heights in metres */
    ref: null,             /* { alt, idx }: calibration point */
    cand: null, candCount: 0,
    dismissed: null,
    motionKnown: false,
    lastMotion: 0,
    prevMag: null,
    demo: false,           /* demo mode is on: real GPS / compass do not move the dot */
    shown: {}              /* fallback reasons already shown for this state */
  };

  const message = (m) => bus.emit("sensors:message", m);
  const status = () => bus.emit("sensors:status", { tracking: st.tracking, inside: st.inside });

  function fallback(reason, force) {
    if (st.shown[reason] && !force) return;
    st.shown[reason] = true;
    bus.emit("sensors:fallback", { reason });
  }

  /* ======================================================================
     1. GEOLOCATION: inside the facility boundary or out of track
     ====================================================================== */
  function distanceM(lat1, lng1, lat2, lng2) {          /* haversine */
    const R = 6371000, rad = Math.PI / 180;
    const dLat = (lat2 - lat1) * rad, dLng = (lng2 - lng1) * rad;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  }

  /* ----- real position -> x / y on the floor plan (percent, like every pin) -----
     data.geo.bounds = the plan as a real rectangle centred on geo.lat / geo.lng.
     Without bounds we use a square that fits inside the boundary circle.      */
  const RAD = Math.PI / 180;
  const M_PER_DEG = 111320;
  const B = Object.assign({ widthM: G.radiusM * 1.4, heightM: G.radiusM * 1.4, rotationDeg: 0 }, G.bounds);
  const cosR = Math.cos(B.rotationDeg * RAD), sinR = Math.sin(B.rotationDeg * RAD);
  const cosLat = Math.cos(G.lat * RAD);
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

  function geoToPlan(lat, lng) {
    const dN = (lat - G.lat) * M_PER_DEG, dE = (lng - G.lng) * M_PER_DEG * cosLat;   /* metres from centre */
    const right = dE * cosR - dN * sinR;               /* along the plan's left-to-right edge */
    const up = dE * sinR + dN * cosR;                  /* along the plan's bottom-to-top edge */
    return { x: 50 + (right / B.widthM) * 100, y: 50 - (up / B.heightM) * 100 };
  }
  function planToGeo(x, y) {                           /* the reverse, used by demo mode */
    const right = ((x - 50) / 100) * B.widthM, up = ((50 - y) / 100) * B.heightM;
    const dE = right * cosR + up * sinR, dN = -right * sinR + up * cosR;
    return { latitude: G.lat + dN / M_PER_DEG, longitude: G.lng + dE / (M_PER_DEG * cosLat) };
  }

  const last = { x: null, y: null };   /* last dot position sent */
  function publishPosition(lat, lng) {
    const p = geoToPlan(lat, lng);
    let x = clamp(p.x, 1, 99), y = clamp(p.y, 1, 99);            /* inside the circle but past the plan: park on the edge */
    if (last.x != null && Math.hypot(x - last.x, y - last.y) < 20) { /* light smoothing against GPS jitter; big jumps snap */
      x = last.x + (x - last.x) * 0.6;
      y = last.y + (y - last.y) * 0.6;
    }
    last.x = x; last.y = y;
    bus.emit("user:position", { visible: true, x, y });
  }
  function hidePosition() {
    last.x = last.y = null;
    bus.emit("user:position", { visible: false });
  }

  function onPosition(pos) {
    const c = pos.coords;
    const dist = distanceM(c.latitude, c.longitude, G.lat, G.lng);
    const goodFix = c.accuracy <= G.maxAccuracyM;
    const inside = goodFix && dist <= G.radiusM + c.accuracy * 0.25;   /* small tolerance */

    if (inside) {
      st.outsideCount = 0;
      st.shown["out-of-track"] = false;
      if (!st.inside) { st.inside = true; message("You are inside " + D.name); status(); }
      if (!st.demo) publishPosition(c.latitude, c.longitude);
    } else {
      st.outsideCount++;
      /* first fix reacts at once; later fixes need 2 in a row (GPS jitter) */
      if (st.firstFix || st.outsideCount >= 2) {
        if (st.inside || st.firstFix) { st.inside = false; status(); }
        if (!st.demo) hidePosition();                    /* out of track: no dot */
        fallback("out-of-track");
      }
    }

    /* GPS altitude is only a backup when there is no barometer */
    if (c.altitude != null && (c.altitudeAccuracy == null || c.altitudeAccuracy <= 10)) {
      st.sawAltitude = true;
      if (!st.baroWorking && st.inside) feedHeight(c.altitude);
    }
    if (st.firstFix && st.inside) checkFloorSensor();
    st.firstFix = false;
  }

  /* A barometer needs a moment to send its first reading, so wait a few
     seconds before deciding that this device cannot detect floors. */
  let sensorCheck;
  function checkFloorSensor() {
    clearTimeout(sensorCheck);
    sensorCheck = setTimeout(() => {
      if (st.inside && !st.baroWorking && !st.sawAltitude) fallback("no-floor-sensor");
    }, BaroCtor ? 5000 : 0);
  }

  function onGeoError(err) {
    if (err.code === 1) {                                 /* PERMISSION_DENIED */
      stopTracking();
      fallback("denied", true);
    } else {                                              /* unavailable / timeout */
      st.inside = false;
      status();
      if (!st.demo) hidePosition();
      fallback("out-of-track");
    }
  }

  function startTracking() {
    if (st.watchId != null || !("geolocation" in navigator)) return;
    st.watchId = navigator.geolocation.watchPosition(onPosition, onGeoError,
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 });
    st.tracking = true;
    status();
  }
  function stopTracking() {
    if (st.watchId != null) navigator.geolocation.clearWatch(st.watchId);
    st.watchId = null;
    st.tracking = false;
    st.inside = false;
    if (!st.demo) hidePosition();
    status();
  }

  /* ======================================================================
     2. BAROMETER (Generic Sensor API, where a browser offers it)
     ====================================================================== */
  function pressureToHeight(hPa) {                        /* standard atmosphere, metres */
    return 44330 * (1 - Math.pow(hPa / 1013.25, 0.1903));
  }

  function startBarometer() {
    if (!BaroCtor || st.baro) return;
    try {
      const s = new BaroCtor({ frequency: 1 });
      s.addEventListener("reading", () => {
        st.baroWorking = true;
        onPressure(s.pressure);
      });
      s.addEventListener("error", (e) => {
        st.baroWorking = false;
        st.baro = null;
        const name = e && e.error && e.error.name;
        fallback(name === "NotAllowedError" ? "denied" : "no-floor-sensor");
      });
      s.start();
      st.baro = s;
    } catch (_) {
      st.baro = null;
      fallback("no-floor-sensor");
    }
  }
  function onPressure(hPa) {
    if (typeof hPa === "number" && hPa > 300 && hPa < 1100) feedHeight(pressureToHeight(hPa));
  }

  /* ======================================================================
     3. DEVICE MOTION: is the phone really moving?
     ====================================================================== */
  function onMotion(e) {
    const a = e.accelerationIncludingGravity || e.acceleration;
    if (!a || a.x == null) return;
    st.motionKnown = true;
    const mag = Math.hypot(a.x, a.y || 0, a.z || 0);
    if (st.prevMag != null && Math.abs(mag - st.prevMag) > 0.6) st.lastMotion = Date.now();
    st.prevMag = mag;
  }

  async function startMotion() {
    if (!("DeviceMotionEvent" in window)) return;
    try {
      if (typeof DeviceMotionEvent.requestPermission === "function") {   /* iOS asks first */
        const r = await DeviceMotionEvent.requestPermission();
        if (r !== "granted") return;
      }
      window.addEventListener("devicemotion", onMotion);
    } catch (_) { /* motion is only a helper: ignore */ }
  }

  /* ======================================================================
     3b. COMPASS: which way is the user facing?
     ====================================================================== */
  const hd = { started: false, got: false, cur: null, sent: null };

  /* alpha / beta / gamma -> compass heading. The phone has two useful axes:
     held flat, its TOP edge shows the way; held upright (walking), its BACK
     (the camera side) does. We take whichever points more sideways. */
  function headingFromEuler(alpha, beta, gamma) {
    const a = alpha * RAD, b = beta * RAD, g = gamma * RAD;
    const cA = Math.cos(a), sA = Math.sin(a), cB = Math.cos(b), sB = Math.sin(b), cG = Math.cos(g), sG = Math.sin(g);
    const backE = -cA * sG - sA * sB * cG, backN = -sA * sG + cA * sB * cG;
    const topE = -sA * cB, topN = cA * cB;
    const useBack = Math.hypot(backE, backN) > Math.hypot(topE, topN);
    const e = useBack ? backE : topE, n = useBack ? backN : topN;
    return ((Math.atan2(e, n) / RAD) + 360) % 360;
  }

  /* smooth in a circle (359 -> 1 must not swing through 180), send only real changes */
  function feedHeading(deg, fromDemo) {
    if (st.demo !== !!fromDemo) return;                  /* demo mode ignores the real compass */
    hd.got = true;
    hd.cur = hd.cur == null ? deg : (hd.cur + ((deg - hd.cur + 540) % 360 - 180) * 0.3 + 360) % 360;
    if (hd.sent != null && Math.abs((hd.cur - hd.sent + 540) % 360 - 180) < 1) return;
    hd.sent = hd.cur;
    bus.emit("user:heading", { deg: hd.cur });
  }
  function clearHeading() {
    hd.cur = hd.sent = null;
    bus.emit("user:heading", { deg: null });
  }

  function onOrientation(e) {
    let deg = null;
    if (typeof e.webkitCompassHeading === "number" && isFinite(e.webkitCompassHeading)) {
      if (e.webkitCompassAccuracy != null && e.webkitCompassAccuracy < 0) return;   /* iOS: not calibrated yet */
      deg = e.webkitCompassHeading;                                                   /* iOS: already north-based */
    } else if ((e.type === "deviceorientationabsolute" || e.absolute === true) && e.alpha != null) {
      deg = headingFromEuler(e.alpha, e.beta || 0, e.gamma || 0);                     /* Android / others */
    }
    if (deg != null) feedHeading(deg, false);
  }

  function compassMissing() {
    if (st.demo || hd.got) return;
    clearHeading();
    message("Compass not available on this device. Your dot is shown without a direction cone.");
  }

  /* Must run inside the My Location tap: iOS asks for motion permission there. */
  async function startCompass() {
    if (hd.started || !("DeviceOrientationEvent" in window)) {
      if (!hd.started) compassMissing();
      return;
    }
    hd.started = true;
    try {
      if (typeof DeviceOrientationEvent.requestPermission === "function") {
        const r = await DeviceOrientationEvent.requestPermission();
        if (r !== "granted") { compassMissing(); return; }
      }
    } catch (_) { hd.started = false; compassMissing(); return; }   /* not a user tap: next tap can retry */
    window.addEventListener("deviceorientationabsolute", onOrientation, true);
    window.addEventListener("deviceorientation", onOrientation, true);
    setTimeout(compassMissing, 4000);                              /* no reading after 4 s = no usable compass */
  }

  /* ======================================================================
     3c. DEMO MODE: a fake walker, to test the dot + cone without a phone
     Walks the corridor ring around the atrium. GPS-like: one fix per second.
     The fix goes through planToGeo() -> geoToPlan(), so the real conversion
     is exercised too.
     ====================================================================== */
  const demo = { pos: null, seg: 0, posTimer: null, headTimer: null, t: 0 };
  const DEMO_PATH = [[27, 26], [73, 26], [73, 74], [27, 74]];     /* closed loop, percent */
  const DEMO_SPEED = 4.5;                                         /* percent per second */

  function demoDir() {
    const a = DEMO_PATH[demo.seg], b = DEMO_PATH[(demo.seg + 1) % DEMO_PATH.length];
    return [b[0] - a[0], b[1] - a[1]];
  }
  function demoStep() {
    let left = DEMO_SPEED;
    while (left > 0) {
      const b = DEMO_PATH[(demo.seg + 1) % DEMO_PATH.length];
      const dx = b[0] - demo.pos[0], dy = b[1] - demo.pos[1], d = Math.hypot(dx, dy);
      if (d <= left) { demo.pos = b.slice(); demo.seg = (demo.seg + 1) % DEMO_PATH.length; left -= d; }
      else { demo.pos[0] += dx / d * left; demo.pos[1] += dy / d * left; left = 0; }
    }
    const g = planToGeo(demo.pos[0], demo.pos[1]);
    publishPosition(g.latitude, g.longitude);
  }
  function demoHeading() {
    demo.t += 0.12;
    const [dx, dy] = demoDir();
    const plan = Math.atan2(dx, -dy) / RAD;                         /* 0 = plan up, clockwise */
    feedHeading((plan + B.rotationDeg + Math.sin(demo.t * 2) * 5 + 360) % 360, true);   /* small sway, like a hand */
  }
  function demoStart() {
    if (st.demo) return;
    st.demo = true;
    hd.cur = hd.sent = null;
    demo.seg = 0;
    demo.pos = DEMO_PATH[0].slice();
    const g = planToGeo(demo.pos[0], demo.pos[1]);
    last.x = last.y = null;
    publishPosition(g.latitude, g.longitude);
    demoHeading();
    demo.posTimer = setInterval(demoStep, 1000);
    demo.headTimer = setInterval(demoHeading, 120);
  }
  function demoStop() {
    if (!st.demo) return;
    clearInterval(demo.posTimer); clearInterval(demo.headTimer);
    st.demo = false;
    hidePosition();
    clearHeading();
  }

  /* ======================================================================
     4. FLOOR ESTIMATE
     ====================================================================== */
  function feedHeight(h) {
    st.altBuf.push(h);
    if (st.altBuf.length > 6) st.altBuf.shift();
    if (st.altBuf.length < 3) return;                     /* wait for a few readings */
    const avg = st.altBuf.reduce((a, b) => a + b, 0) / st.altBuf.length;

    /* calibrate to the floor the user is looking at */
    if (!st.ref) { st.ref = { alt: avg, idx: FLOOR_IDS.indexOf(AM.map.getFloorId()) }; return; }

    const dh = avg - st.ref.alt;
    const steps = Math.round(dh / G.floorHeightM);
    const residual = Math.abs(dh - steps * G.floorHeightM);
    const idx = Math.max(0, Math.min(FLOOR_IDS.length - 1, st.ref.idx + steps));
    const floorId = FLOOR_IDS[idx];

    /* only trust readings that sit near a floor level, not between two floors */
    const confident = residual < G.floorHeightM * 0.35;
    const moving = !st.motionKnown || Date.now() - st.lastMotion < 60000;

    if (!confident || floorId === AM.map.getFloorId()) { st.cand = null; st.candCount = 0; return; }
    if (floorId === st.dismissed) return;

    if (st.cand === floorId) st.candCount++; else { st.cand = floorId; st.candCount = 1; }
    if (st.candCount >= 3 && moving) {
      st.candCount = 0;
      bus.emit("sensors:floor-suggest", { floorId });
    }
  }

  /* user picked a floor (or accepted our suggestion): measure from here again */
  bus.on("floor:changed", () => { st.ref = null; st.altBuf = []; st.cand = null; st.candCount = 0; st.dismissed = null; });
  bus.on("sensors:floor-dismissed", (e) => { st.dismissed = e.floorId; });

  /* ======================================================================
     5. ENTRY POINTS
     ====================================================================== */
  /* My Location button */
  async function onLocateRequest() {
    if (!("geolocation" in navigator)) { fallback("unsupported", true); return; }

    startCompass();                                       /* first: iOS needs it inside the tap */
    await startMotion();
    startBarometer();

    if (!BaroCtor) fallback("unsupported", true);         /* tapped without sensor support */

    if (!st.tracking) {
      message("Finding your location...");
      st.firstFix = true;
      startTracking();
      return;
    }
    /* already tracking: report where we stand */
    if (!st.inside) fallback("out-of-track", true);
    else if (!BaroCtor && !st.sawAltitude) fallback("no-floor-sensor", true);
    else message("Tracking is on. You are inside " + D.name);
  }
  bus.on("locate:request", onLocateRequest);

  /* On load: look for sensor support without asking for any permission.
     If there is none, show the fallback notice once per browser session. */
  function probeSupport() {
    const supported = !!BaroCtor;
    if (supported) return;
    let seen = false;
    try { seen = sessionStorage.getItem("am-sensor-notice") === "1"; } catch (_) { /* private mode */ }
    if (seen) return;
    setTimeout(() => {
      try { sessionStorage.setItem("am-sensor-notice", "1"); } catch (_) { /* ignore */ }
      fallback("unsupported");
    }, 1500);
  }
  probeSupport();

  try { if (new URLSearchParams(window.location.search).get("demo") === "1") demoStart(); } catch (_) { /* old browser */ }

  /* Public API (also handy for testing without a phone) */
  AM.sensors = {
    isBarometerSupported: () => !!BaroCtor,
    start: onLocateRequest,
    stop: stopTracking,
    demo: (on) => (on === false ? demoStop() : demoStart()),   /* AreaMap.sensors.demo() / demo(false) */
    toPlan: geoToPlan,                                         /* lat, lng -> { x, y } in % */
    /* feed fake readings: _fix({latitude, longitude, accuracy, altitude}) / _pressure(hPa) */
    _fix: (coords) => onPosition({ coords }),
    _pressure: onPressure,
    _heading: (deg) => feedHeading(deg, st.demo),             /* fake a compass reading (0 = north) */
    _motion: () => { st.motionKnown = true; st.lastMotion = Date.now(); },
    _state: st
  };
})();
