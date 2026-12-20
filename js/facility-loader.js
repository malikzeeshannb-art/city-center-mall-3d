/* ==========================================================================
   js/facility-loader.js
   Picks the active facility from the address (?facility=mall | gym | ...),
   finishes its config and publishes it as window.AreaMap.data. Every other
   module only ever reads AreaMap.data, so nothing else knows which
   facility is running.

   Load order (index.html):  mall-data.js, gym-data.js, facility-loader.js,
                              then map-renderer, ui-modals, sensors, ai-mock.

   The loader
   - reads  ?facility=<id>  (default "mall", unknown ids fall back to mall)
   - builds the floors of a raw config (ids, unit numbers, rectangles)
   - fills missing settings with safe defaults and checks the config
   - sets the page title, header title and the assistant placeholder
   - exposes AreaMap.facility = { id, list, shareUrl(), urlFor(id) }
   ========================================================================== */
(function () {
  "use strict";

  const AM = window.AreaMap;
  const E = AM.engine;
  const registry = AM.facilities;
  const DEFAULT_ID = "mall";

  /* ------------------------------------------------------------------
     1. Which facility?
     ------------------------------------------------------------------ */
  function requestedId() {
    let id = "";
    try { id = (new URLSearchParams(window.location.search).get("facility") || "").trim().toLowerCase(); } catch (_) { /* old browser */ }
    return id;
  }

  /* ------------------------------------------------------------------
     2. Defaults + checks
     ------------------------------------------------------------------ */
  const DEFAULT_AI = {
    noun: "place", place: "this place", suggest: [], help: "I can help you find places, floors and opening hours.",
    hoursAlways: "", ties: {}, synonyms: {}, via: "the lift or the stairs", viaShort: "either by the lift or the stairs",
    centre: "the middle of the floor", safetyDesk: "", intent: ""
  };
  const DEFAULT_GEO = { lat: 0, lng: 0, radiusM: 100, maxAccuracyM: 100, floorHeightM: 4.5 };

  function problems(cfg) {
    const list = [];
    if (!cfg.name) list.push("missing name");
    if (!Array.isArray(cfg.floors) || !cfg.floors.length) { list.push("no floors"); return list; }
    const ids = new Set();
    cfg.floors.forEach((f) => {
      if (!f.id || !f.name || !f.prefix) list.push("floor needs id, name and prefix");
      if (ids.has(f.id)) list.push("duplicate floor id " + f.id);
      ids.add(f.id);
      const used = new Set();
      (f.units || []).forEach((u) => {
        if (!u.name) list.push("a unit on " + f.id + " has no name");
        if (!u.slot && !u.at) list.push(u.name + ": needs slot or at");
        if (u.slot) [].concat(u.slot).forEach((s) => {
          if (!E.slots[s]) list.push(u.name + ": unknown slot " + s);
          if (used.has(s)) list.push(f.id + ": slot " + s + " used twice");
          used.add(s);
        });
        if (typeof u.at === "string" && !E.at[u.at]) list.push(u.name + ": unknown spot " + u.at);
      });
    });
    if (!ids.has(cfg.defaultFloor)) list.push("defaultFloor " + cfg.defaultFloor + " is not a floor");
    return list;
  }

  /* ------------------------------------------------------------------
     3. Finish a raw config (the mall is already built, so it skips this)
     ------------------------------------------------------------------ */
  function finish(raw) {
    if (raw.built) return raw;

    Object.assign(E.icons, raw.icons || {});                    /* extra icons */
    raw.floors.forEach((f) => (f.units || []).forEach((u) => {
      if (typeof u.at === "string") u.at = E.at[u.at];          /* "lift" -> [27, 26] */
    }));
    E.build(raw.floors, { fillVacant: raw.showVacant !== false });

    const h = E.helpers(raw.floors);
    const cfg = Object.assign({
      categories: E.categories, layout: E.layout, slots: E.slots,
      whatsappDemo: "966500000000"
    }, raw, h, { statusOf: E.statusOf, fmtHours: E.fmtHours, fmtClock: E.fmtClock, spanFor: E.spanFor, hasHours: E.hasHours, hoursNote: E.hoursNote, canWhatsApp: E.canWhatsApp });
    cfg.geo = Object.assign({}, DEFAULT_GEO, raw.geo);
    cfg.built = true;
    return cfg;
  }

  /* ------------------------------------------------------------------
     4. Activate
     ------------------------------------------------------------------ */
  let id = requestedId();
  if (id && !registry[id]) {
    console.warn('[facility-loader] unknown facility "' + id + '", showing "' + DEFAULT_ID + '" instead.');
  }
  if (!id || !registry[id]) id = DEFAULT_ID;

  let cfg = registry[id];
  const issues = problems(cfg);
  if (issues.length && id !== DEFAULT_ID) {
    console.error('[facility-loader] "' + id + '" config problems: ' + issues.join("; ") + ". Showing the default facility.");
    id = DEFAULT_ID;
    cfg = registry[id];
  } else if (issues.length) {
    console.error("[facility-loader] config problems: " + issues.join("; "));
  }

  cfg = finish(cfg);
  cfg.ai = Object.assign({}, DEFAULT_AI, cfg.ai);
  registry[id] = cfg;
  AM.data = cfg;

  /* ------------------------------------------------------------------
     5. Apply the name to the page (no hard-coded titles in the UI)
     ------------------------------------------------------------------ */
  document.title = "Area Map – " + cfg.name;
  document.documentElement.dataset.facility = id;
  const h1 = document.querySelector(".header h1");
  if (h1) h1.textContent = cfg.name;
  const ask = document.getElementById("aiInput");
  if (ask) ask.placeholder = "Ask about " + cfg.ai.place + "...";
  if (cfg.themeColor) {
    const m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute("content", cfg.themeColor);
  }

  /* ------------------------------------------------------------------
     6. Public helper: addresses for the Share / QR modal
     ------------------------------------------------------------------ */
  function urlFor(facilityId) {
    const base = window.location.href.split("#")[0].split("?")[0];
    return base + "?facility=" + encodeURIComponent(facilityId);
  }
  AM.facility = {
    id,
    list: Object.keys(registry).map((k) => ({ id: k, name: registry[k].name })),
    urlFor,
    shareUrl: () => urlFor(id),
    problems: issues
  };
})();
