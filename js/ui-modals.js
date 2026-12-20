/* ==========================================================================
   js/ui-modals.js
   Everything that opens on top of the map:
     - shop detail bottom sheet (gallery, status pill, WhatsApp inquiry)
     - search / filter panel
     - "My Location / Device Unsupported" modal
     - toast messages
   Public API (window.AreaMap.ui): openSheet, closeSheet, closeSearch, toast
   Events sent:   sheet:open, sheet:close, search:open
   Events heard:  pin:click, floor:changed, filter:applied, ai:open, view:changed, audio:changed
   ========================================================================== */
(function () {
  "use strict";

  const AM = window.AreaMap;
  const D = AM.data;
  const bus = AM.bus;

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  const el = {
    sheet: $("#sheet"), backdrop: $("#backdrop"),
    gallery: $("#gallery"),
    hoursNote: $("#sheetHoursNote"), notice: $("#sheetNotice"), noticeText: $("#sheetNoticeText"),
    icon: $("#sheetIcon"), name: $("#sheetName"), cat: $("#sheetCat"), status: $("#sheetStatus"),
    floor: $("#sheetFloor"), unit: $("#sheetUnit"), hours: $("#sheetHours"), statusLine: $("#sheetStatusLine"),
    desc: $("#sheetDesc"), wa: $("#sheetWA"), note: $("#sheetNote"),
    searchPanel: $("#searchPanel"), searchToggle: $("#searchToggle"), searchInput: $("#searchInput"),
    chips: $("#chips"), hint: $("#filterHint"),
    locBtn: $("#locBtn"), locModal: $("#locModal"),
    toast: $("#toast")
  };

  let currentUnit = null;

  /* ======================================================================
     1. TOAST
     ====================================================================== */
  let toastTimer;
  function toast(message) {
    el.toast.textContent = message;
    el.toast.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.toast.classList.remove("show"), 2600);
  }

  /* ======================================================================
     2. SHOP DETAIL SHEET
     ====================================================================== */
  /* 3 photo slots (1 large + 2 small). Pictures and fallbacks: js/unit-images.js */
  function fillGallery(u) {
    if (!AM.images) return;
    el.gallery.innerHTML = AM.images.html(u);
    AM.images.mount(el.gallery, u);
  }

  /* Open/closed pill + "Closes at ..." line. Called again every 30 s. */
  function paintStatus() {
    if (!currentUnit) return;
    const st = D.statusOf(currentUnit);
    el.status.textContent = st.label;
    el.status.className = "status " + (st.open ? "open" : "closed");
    el.statusLine.textContent = st.detail;
    el.hours.textContent = D.fmtHours(currentUnit);                 /* today's hours (weekend differs) */
  }
  setInterval(() => { if (el.sheet.classList.contains("open")) paintStatus(); }, 30000);

  function openSheet(u) {
    const floor = D.getFloor(u.floorId);
    currentUnit = u;

    fillGallery(u);
    el.icon.innerHTML = AM.icon(u.icon);
    el.icon.style.setProperty("--c", `var(--c-${u.cat})`);
    el.name.textContent = u.name;
    el.cat.textContent = u.kind;
    el.floor.textContent = floor.name;
    el.unit.textContent = u.no;
    el.hours.textContent = D.fmtHours(u);
    const hn = D.hoursNote(u);
    el.hoursNote.textContent = hn; el.hoursNote.hidden = !hn;
    el.notice.hidden = !u.notice; el.noticeText.textContent = u.notice || "";
    el.desc.textContent = u.desc;
    const wa = D.canWhatsApp(u);                                   /* WhatsApp only on shops / restaurants / services */
    el.wa.hidden = !wa;
    el.note.hidden = wa;
    paintStatus();

    closeSearch();
    el.sheet.inert = false;
    el.sheet.classList.add("open");
    el.backdrop.classList.add("open");
    bus.emit("sheet:open", u);
  }

  function closeSheet() {
    if (!el.sheet.classList.contains("open")) return;
    el.sheet.classList.remove("open");
    el.backdrop.classList.remove("open");
    el.sheet.inert = true;
    currentUnit = null;
    bus.emit("sheet:close");
  }

  /* WhatsApp inquiry: opens wa.me with a ready-made message.
     D.whatsappDemo is a placeholder number; replace it (or set u.wa) later. */
  el.wa.addEventListener("click", () => {
    if (!currentUnit) return;
    const u = currentUnit;
    const floor = D.getFloor(u.floorId);
    const msg = `Hello ${u.name}, I found you on the ${D.name} map (${floor.name}, Unit ${u.no}). I would like to ask about your products and opening hours.`;
    const ct = AM.contactOf && AM.contactOf(u);
    const url = `https://wa.me/${(ct && ct.digits) || u.wa || D.whatsappDemo}?text=${encodeURIComponent(msg)}`;
    window.open(url, "_blank", "noopener");
    toast(ct && ct.sample ? "Opening WhatsApp (sample number)" : "Opening WhatsApp");
  });

  el.backdrop.addEventListener("click", closeSheet);
  $("#sheetHandle").addEventListener("click", closeSheet);
  $("#sheetClose").addEventListener("click", closeSheet);

  bus.on("pin:click", openSheet);
  bus.on("floor:changed", closeSheet);
  bus.on("ai:open", closeSheet);
  bus.on("ai:open", () => { if (typeof hidePrompt === "function") hidePrompt(); });

  /* ======================================================================
     3. SEARCH / FILTER PANEL
     ====================================================================== */
  const filter = { category: "all", text: "" };

  function renderChips() {
    el.chips.innerHTML = D.categories.map((c) =>
      `<button class="chip" type="button" data-cat="${c.id}" aria-pressed="${c.id === filter.category}">${c.label}</button>`
    ).join("");
  }

  function openSearch() {
    closeSheet();
    bus.emit("search:open");
    el.searchPanel.inert = false;
    el.searchPanel.classList.add("open");
    el.searchToggle.setAttribute("aria-expanded", "true");
    setTimeout(() => el.searchInput.focus(), 260);
  }
  function closeSearch() {
    el.searchPanel.classList.remove("open");
    el.searchPanel.inert = true;
    el.searchToggle.setAttribute("aria-expanded", "false");
  }

  el.searchToggle.addEventListener("click", () => {
    el.searchPanel.classList.contains("open") ? closeSearch() : openSearch();
  });
  el.searchInput.addEventListener("input", () => {
    filter.text = el.searchInput.value;
    AM.map.applyFilter(filter);
  });
  el.chips.addEventListener("click", (e) => {
    const chip = e.target.closest(".chip");
    if (!chip) return;
    filter.category = chip.dataset.cat;
    $$(".chip", el.chips).forEach((c) => c.setAttribute("aria-pressed", String(c === chip)));
    AM.map.applyFilter(filter);
  });
  bus.on("filter:applied", (r) => {
    el.hint.textContent = r.active ? `Showing ${r.visible} of ${r.total} places on ${r.floorName}` : "";
  });
  bus.on("ai:open", closeSearch);

  /* ======================================================================
     4. "MY LOCATION" UNSUPPORTED-DEVICE MODAL
     ====================================================================== */
  function toggleLocModal(force) {
    const open = typeof force === "boolean" ? force : !el.locModal.classList.contains("open");
    el.locModal.classList.toggle("open", open);
    el.locModal.inert = !open;
    el.locBtn.setAttribute("aria-pressed", String(open));
    if (open) { closeSheet(); closeSearch(); if (share.modal.classList.contains("open")) toggleShare(false); }
  }
  /* Tapping My Location asks the sensors module to start / check tracking.
     It answers with 'sensors:fallback' (shows this modal) or a toast.        */
  el.locBtn.addEventListener("click", () => {
    if (el.locModal.classList.contains("open")) toggleLocModal(false);
    else bus.emit("locate:request");
  });

  const FALLBACK_TAGS = {
    unsupported: "Sensors not supported",
    "no-floor-sensor": "No floor sensor",
    denied: "Location permission denied",
    "out-of-track": "GPS out of track"
  };
  function showFallback(reason) {
    $("#locTag").textContent = FALLBACK_TAGS[reason] || "GPS out of track";
    toggleLocModal(true);
  }
  bus.on("sensors:fallback", (e) => showFallback(e && e.reason));
  bus.on("sensors:message", (m) => toast(m));
  bus.on("sensors:status", (s) => el.locBtn.classList.toggle("is-tracking", !!(s.tracking && s.inside)));

  /* ---------- "you moved to another floor" prompt ---------- */
  const fp = { box: $("#floorPrompt"), text: $("#floorPromptText"), yes: $("#floorPromptYes"), no: $("#floorPromptNo") };
  let fpFloor = null, fpTimer;
  function hidePrompt() {
    fp.box.classList.remove("open");
    fp.box.inert = true;
    clearTimeout(fpTimer);
  }
  bus.on("sensors:floor-suggest", (e) => {
    fpFloor = e.floorId;
    fp.text.textContent = `Looks like you are on the ${D.getFloor(e.floorId).name}. Switch the map?`;
    fp.box.inert = false;
    fp.box.classList.add("open");
    clearTimeout(fpTimer);
    fpTimer = setTimeout(() => { hidePrompt(); bus.emit("sensors:floor-dismissed", { floorId: fpFloor }); }, 12000);
  });
  fp.yes.addEventListener("click", () => { hidePrompt(); AM.map.setFloor(fpFloor); });
  fp.no.addEventListener("click", () => { hidePrompt(); bus.emit("sensors:floor-dismissed", { floorId: fpFloor }); });
  bus.on("floor:changed", hidePrompt);
  $("#locOk").addEventListener("click", () => toggleLocModal(false));
  el.locModal.addEventListener("click", (e) => { if (e.target === el.locModal) toggleLocModal(false); });

  /* ======================================================================
     4b. SHARE / QR MODAL (direct link + QR code for the business owner)
     ====================================================================== */
  const share = {
    modal: $("#shareModal"), btn: $("#shareBtn"), close: $("#shareClose"), name: $("#shareName"),
    qr: $("#qrBox"), url: $("#shareUrl"), copy: $("#copyBtn"), copyLabel: $("#copyLabel"),
    note: $("#shareNote"), wa: $("#shareWA"), dl: $("#qrDownload")
  };
  let shareLink = "", copyTimer;

  function toggleShare(force) {
    const open = typeof force === "boolean" ? force : !share.modal.classList.contains("open");
    if (open) {
      closeSheet(); closeSearch(); toggleLocModal(false);
      shareLink = AM.facility.shareUrl();
      share.name.textContent = D.name;
      share.url.value = shareLink;
      share.note.hidden = window.location.protocol !== "file:";
      try { share.qr.innerHTML = AM.qr.svg(shareLink, { margin: 0, label: "QR code for " + D.name }); }
      catch (err) { share.qr.textContent = "QR code unavailable"; }
      share.wa.href = "https://wa.me/?text=" + encodeURIComponent(D.name + " map: " + shareLink);
      share.copyLabel.textContent = "Copy link";
      share.copy.classList.remove("is-done");
    }
    share.modal.classList.toggle("open", open);
    share.modal.inert = !open;
    if (!open) share.btn.focus({ preventScroll: true });
  }

  function copyLink() {
    const done = () => {
      share.copyLabel.textContent = "Copied!";
      share.copy.classList.add("is-done");
      toast("Link copied");
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => { share.copyLabel.textContent = "Copy link"; share.copy.classList.remove("is-done"); }, 2000);
    };
    const fallback = () => {                       /* file:// and older browsers */
      share.url.focus(); share.url.select();
      try { document.execCommand("copy") ? done() : toast("Press Ctrl+C to copy the link"); }
      catch (err) { toast("Press Ctrl+C to copy the link"); }
    };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(shareLink).then(done, fallback);
    else fallback();
  }

  function downloadQR() {
    const svg = AM.qr.svg(shareLink, { margin: 4, label: "QR code for " + D.name });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    a.download = (D.id || "facility") + "-map-qr.svg";
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  share.btn.addEventListener("click", () => toggleShare());
  share.close.addEventListener("click", () => toggleShare(false));
  share.modal.addEventListener("click", (e) => { if (e.target === share.modal) toggleShare(false); });
  share.copy.addEventListener("click", copyLink);
  share.dl.addEventListener("click", downloadQR);
  share.url.addEventListener("focus", () => share.url.select());

  /* ======================================================================
     4c. LIGHT / DARK THEME
     <html data-theme="light|dark"> switches the CSS tokens in variables.css.
     The app always starts in the Day / Light theme. It never changes by itself
     (no clock, no device setting). Only the toggle switches it, and that choice
     is saved in localStorage ("am-theme-v2"). The tiny script in the <head> of
     index.html applies the saved theme before the first paint.
     ====================================================================== */
  const THEME_KEY = "am-theme-v2";
  const themeBtn = $("#themeBtn");
  const themeMeta = document.querySelector('meta[name="theme-color"]');

  const savedTheme = () => { try { const t = localStorage.getItem(THEME_KEY); return t === "light" || t === "dark" ? t : null; } catch (e) { return null; } };
  const currentTheme = () => document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", theme);
    const dark = theme === "dark";
    themeBtn.setAttribute("aria-pressed", String(dark));
    themeBtn.setAttribute("aria-label", dark ? "Switch to light theme" : "Switch to dark theme");
    themeBtn.title = dark ? "Switch to light theme" : "Switch to dark theme";
    if (themeMeta) themeMeta.setAttribute("content", dark ? "#111a2b" : "#ffffff");   /* browser bar colour on phones */
    bus.emit("theme:changed", { theme });
  }
  function setTheme(theme, save) {
    applyTheme(theme);
    if (save) { try { localStorage.setItem(THEME_KEY, theme); } catch (e) { /* private mode: keep working without saving */ } }
  }

  themeBtn.addEventListener("click", () => setTheme(currentTheme() === "dark" ? "light" : "dark", true));
  applyTheme(savedTheme() || currentTheme());

  /* ======================================================================
     4d. VIEW SWITCH: 3D exterior <-> floor map
     (the switching itself lives in js/map-renderer.js)
     ====================================================================== */
  $("#viewToggle").addEventListener("click", (e) => {
    const b = e.target.closest("button[data-view]");
    if (b) AM.map.setView(b.dataset.view);
  });
  $("#enterFloor").addEventListener("click", () => AM.map.setView("floor"));
  bus.on("view:changed", () => { closeSheet(); hidePrompt(); });
  /* searching only makes sense on the floor map: show the results there */
  bus.on("filter:applied", (r) => { if (r.active && AM.map.getView() === "exterior") AM.map.setView("floor"); });

  /* ======================================================================
     4e. AMBIENT SOUND BUTTON (the sound itself lives in js/ambient-audio.js)
     Shown on the 3D exterior only. The tap is the user gesture browsers need.
     ====================================================================== */
  const soundBtn = $("#soundBtn");
  function syncSound(st) {
    const a = AM.audio;
    const show = !!(a && a.supported) && AM.map.getView() === "exterior";
    soundBtn.hidden = !show;
    const on = !!(st ? st.on : a && a.isOn());
    soundBtn.setAttribute("aria-pressed", String(on));
    const label = on ? "Turn ambient sound off" : "Turn ambient sound on";
    soundBtn.setAttribute("aria-label", label); soundBtn.title = label;
  }
  soundBtn.addEventListener("click", () => {
    AM.audio.toggle().then((playing) => {
      if (AM.audio.isOn() && !playing) toast("Sound is blocked by the browser. Tap the speaker again.");
      else if (playing) toast("Ambient sound on");
    });
  });
  bus.on("audio:changed", syncSound);
  bus.on("view:changed", () => syncSound());
  syncSound();

  /* ======================================================================
     5. KEYBOARD + INIT
     ====================================================================== */
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (share.modal.classList.contains("open")) toggleShare(false);
    else if (el.locModal.classList.contains("open")) toggleLocModal(false);
    else if (el.sheet.classList.contains("open")) closeSheet();
    else if (el.searchPanel.classList.contains("open")) closeSearch();
  });


  /* ======================================================================
     6. WELCOME SPLASH + TYPING PLACEHOLDER
     ====================================================================== */
  (function welcome() {
    const w = document.getElementById("welcome"); if (!w) return;
    const t = document.getElementById("welcomeTitle"); if (t && D.name) t.textContent = D.name;
    const end = () => { w.classList.add("is-done"); w.remove(); };
    w.addEventListener("animationend", (e) => { if (e.target === w) end(); });
    setTimeout(end, 3200);                                    // safety net if animationend never fires
  })();

  (function typingPlaceholder() {
    const input = document.getElementById("aiInput"); if (!input) return;
    const list = (D.ai && D.ai.placeholders && D.ai.placeholders.length) ? D.ai.placeholders
      : ["I can tell you where to go…", "I can help you find a place…", "I can guide you step-by-step…"];
    const base = input.placeholder;                           // static text (also used for reduced motion)
    const reduce = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) { input.placeholder = list[0]; return; }
    let i = 0, n = 0, dir = 1, timer = 0;
    const idle = () => !input.value && document.activeElement !== input && !document.hidden && !input.classList.contains("is-listening");
    function tick() {
      clearTimeout(timer);
      if (!idle()) { timer = setTimeout(tick, 600); return; }      // paused: focus / typing / hidden tab / voice
      const s = list[i];
      n += dir;
      input.placeholder = s.slice(0, n) || " ";
      let wait = dir > 0 ? 55 : 28;
      if (dir > 0 && n >= s.length) { dir = -1; wait = 1800; }
      else if (dir < 0 && n <= 0) { dir = 1; i = (i + 1) % list.length; wait = 400; }
      timer = setTimeout(tick, wait);
    }
    input.addEventListener("focus", () => { clearTimeout(timer); input.placeholder = base; timer = setTimeout(tick, 600); });
    input.addEventListener("blur", () => { n = 0; dir = 1; clearTimeout(timer); timer = setTimeout(tick, 800); });
    timer = setTimeout(tick, 1200);
  })();

  renderChips();
  /* open a detail card from an id (used by chat links) */
  function openSheetById(id) { const u = D.getUnit(id); if (u) openSheet(u); }
  AM.ui = { openSheet, openSheetById, closeSheet, closeSearch, toast, showFallback, toggleShare, setTheme, getTheme: currentTheme };
})();
