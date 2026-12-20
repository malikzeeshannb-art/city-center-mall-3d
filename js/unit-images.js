/* ==========================================================================
   js/unit-images.js
   The photo carousel of every shop / facility card (swipe sideways).

   Two kinds of places
   1. BRANDS (Nike, Zara, Apple Store, Starbucks, Cinema, every shop and
      restaurant): 3 neat EMPTY slots, each showing the file name it wants:
          assets/shops/<brand-slug>-1.jpg   -2.jpg   -3.jpg      (nike-1.jpg ...)
      Drop your own photos into assets/shops/ and tell the app they exist, in
      the facility data:   imageReady: ["nike", "zara"]
      (or give one unit its own list:  images: ["a.jpg", "b.jpg", "c.jpg"]).
      They fill the frame with object-fit: cover (never stretched).
      Why a list? A missing file makes the browser print a red 404 in the
      console. Set  imageProbe: true  to skip the list and try every file
      (a missing one then falls back to the neat empty slot).
   2. MALL SERVICES (escalators, lifts, washrooms, prayer rooms, parking,
      valet, security, lost and found, food court, exits ...): 4 drawn
      pictures that match the service and are different from each other
      (wide view, close-up, signage, "how to find it"). No files needed.

   Public API (window.AreaMap.images):
     isBrand(u)        true for shops / restaurants / entertainment brands
     slug(u)           "nike", "h-m", "apple-store" ... (the file name key)
     slides(u)         [{ kind: "img" | "slot" | "art", src, path, caption }]
     html(u)           carousel markup
     mount(root, u)    arrows, dots, drag and keyboard (called by ui-modals.js)
   ========================================================================== */
(function () {
  "use strict";

  const AM = window.AreaMap;
  const D = AM.data;
  const DIR = (D.imageDir || "assets/shops").replace(/\/$/, "");
  const READY = new Set(D.imageReady || []);
  const PROBE = !!D.imageProbe;

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  const slug = (u) => u.name.toLowerCase().replace(/&/g, " ").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const SERVICE_NAMES = /^(food court)$/i;
  const isBrand = (u) => !u.isFacility && !SERVICE_NAMES.test(u.name) && (u.cat === "shops" || u.cat === "food" || u.cat === "fun" || /cinema/i.test(u.kind));

  /* ---------- colours ---------- */
  const COLORS = { shops: "#2563eb", food: "#ea580c", services: "#0d9488", fun: "#7c3aed", exit: "#dc2626" };
  function shade(hex, amt) {
    const n = parseInt(hex.slice(1), 16), f = (c) => Math.round(amt < 0 ? c * (1 + amt) : c + (255 - c) * amt);
    return "#" + [n >> 16, (n >> 8) & 255, n & 255].map((c) => f(c).toString(16).padStart(2, "0")).join("");
  }
  const icon = (u, x, y, size, op, col) => {
    const d = AM.engine.icons[u.icon] || AM.engine.icons.info, k = size / 24;
    return `<g transform="translate(${x - size / 2} ${y - size / 2}) scale(${k})" fill="none" stroke="${col || "#fff"}" stroke-opacity="${op}" stroke-width="${(2 / k * 1.5).toFixed(2)}" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></g>`;
  };

  /* ======================================================================
     DRAWN SCENES for mall services (400 x 300)
     ====================================================================== */
  const car = (x, y, s, col) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-26 0v-9l6-3 8-9h22l9 9 8 3v9z" fill="${col}"/><path d="M-13-12l6-8h16l7 8z" fill="#18222d" opacity=".75"/><circle cx="-14" cy="0" r="5" fill="#111"/><circle cx="14" cy="0" r="5" fill="#111"/><rect x="21" y="-8" width="4" height="3" fill="#fff6c8"/></g>`;
  const room = (a, b) => `<defs><linearGradient id="w" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient><linearGradient id="f" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c9c0b2"/><stop offset="1" stop-color="#a99f90"/></linearGradient><radialGradient id="l" cx=".5" cy="0" r=".9"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient></defs>
    <rect width="400" height="300" fill="url(#w)"/><rect y="215" width="400" height="85" fill="url(#f)"/><path d="M0 215H400" stroke="#0002"/>${[60, 160, 260, 360].map((x) => `<rect x="${x - 25}" y="8" width="50" height="6" rx="3" fill="#fff"/>`).join("")}<rect width="400" height="300" fill="url(#l)"/>`;
  const SCENES = {
    escalator: () => room("#e8ecf1", "#cdd4dd") + `<path d="M40 270L330 90" stroke="#222a33" stroke-width="64" opacity=".92"/>` +
      Array.from({ length: 22 }, (_, i) => `<path d="M${52 + i * 13} ${262 - i * 7.9}l8-5" stroke="#9aa5b1" stroke-width="3"/>`).join("") +
      `<path d="M30 238L322 62" stroke="#bfc8d2" stroke-width="8"/><path d="M62 296L354 118" stroke="#bfc8d2" stroke-width="8"/><rect x="300" y="30" width="100" height="70" fill="#aab4bf"/><rect x="60" y="150" width="46" height="60" rx="6" fill="#e7bb52"/>`,
    lift: () => room("#e9e5dc", "#d3ccbf") + `<rect x="120" y="40" width="160" height="178" fill="#8e98a3" stroke="#59626c" stroke-width="6"/><rect x="124" y="44" width="76" height="170" fill="#c6cdd5"/><rect x="200" y="44" width="76" height="170" fill="#b4bcc6"/><path d="M200 44v170" stroke="#59626c" stroke-width="3"/><rect x="170" y="14" width="60" height="20" rx="4" fill="#111"/><text x="200" y="29" text-anchor="middle" font-size="13" font-family="monospace" fill="#ffb347">G ▲</text><rect x="300" y="110" width="26" height="54" rx="8" fill="#59626c"/><circle cx="313" cy="128" r="5" fill="#ffb347"/><circle cx="313" cy="148" r="5" fill="#cfd6de"/>`,
    washroom: () => room("#dff0f1", "#bfd9dc") + Array.from({ length: 10 }, (_, i) => `<path d="M${i * 40} 0v215" stroke="#fff6" stroke-width="2"/>`).join("") + [40, 150, 260].map((x) => `<rect x="${x}" y="40" width="100" height="84" rx="6" fill="#e8f4f8" stroke="#9fb8c0" stroke-width="4"/><rect x="${x + 20}" y="132" width="60" height="30" rx="8" fill="#fff" stroke="#b7c6cc" stroke-width="3"/><path d="M${x + 50} 132v-14h10" stroke="#aab" stroke-width="4" fill="none"/>`).join("") + `<rect x="0" y="170" width="400" height="12" fill="#7aa5aa" opacity=".35"/>`,
    exit: () => room("#f2f2f0", "#dcdcd8") + `<rect x="95" y="50" width="210" height="168" fill="#bfe3ff" stroke="#5f6b76" stroke-width="7"/><rect x="95" y="50" width="105" height="168" fill="#fff" opacity=".18"/><path d="M200 50v168" stroke="#5f6b76" stroke-width="5"/><rect x="150" y="18" width="100" height="26" rx="5" fill="#16a34a"/><text x="200" y="37" text-anchor="middle" font-size="16" font-weight="800" font-family="Arial" fill="#fff">EXIT →</text><rect x="110" y="222" width="180" height="20" fill="#454d56"/>`,
    prayer: () => `<defs><linearGradient id="w" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#efe8d8"/><stop offset="1" stop-color="#d8cdb4"/></linearGradient></defs><rect width="400" height="300" fill="url(#w)"/><path d="M130 200V90a70 70 0 0 1 140 0v110z" fill="#f8f3e6" stroke="#b79a54" stroke-width="6"/><path d="M155 200V95a45 45 0 0 1 90 0v105z" fill="#3b6b57"/><rect y="200" width="400" height="100" fill="#7a2b32"/>` + [0, 1, 2].map((r) => Array.from({ length: 5 }, (_, i) => `<rect x="${40 + i * 70 - r * 6}" y="${214 + r * 24}" width="52" height="18" rx="3" fill="#c9a84c" opacity=".85"/><path d="M${44 + i * 70 - r * 6} ${220 + r * 24}h44" stroke="#7a2b32" stroke-width="2"/>`).join("")).join("") + `<circle cx="200" cy="40" r="22" fill="#fff" opacity=".4"/>`,
    parking: () => `<rect width="400" height="300" fill="#6b7078"/><rect width="400" height="90" fill="#50555c"/>` + [50, 150, 250, 350].map((x) => `<rect x="${x - 12}" y="10" width="24" height="200" fill="#9aa0a7"/><path d="M${x - 12} 60l24-18v22l-24 18zM${x - 12} 120l24-18v22l-24 18z" fill="#f5c542"/>`).join("") + `<rect x="0" y="215" width="400" height="85" fill="#40444a"/>` + [20, 110, 200, 290].map((x) => `<path d="M${x} 300V230" stroke="#fff" stroke-width="4"/>`).join("") + car(70, 276, 1.7, "#c33") + car(250, 270, 1.7, "#cfd5dc") + `<rect x="160" y="40" width="80" height="44" rx="6" fill="#1d4ed8"/><text x="200" y="74" text-anchor="middle" font-size="36" font-weight="800" font-family="Arial" fill="#fff">P</text>`,
    valet: () => room("#efe6d9", "#d8cbb8") + `<rect x="40" y="60" width="320" height="90" fill="#5b4636"/>` + Array.from({ length: 14 }, (_, i) => `<circle cx="${62 + i * 22}" cy="${80 + (i % 2) * 28}" r="4" fill="#d9b25e"/><path d="M${62 + i * 22} ${84 + (i % 2) * 28}v10" stroke="#d9b25e" stroke-width="2"/>`).join("") + `<rect x="30" y="160" width="340" height="40" rx="6" fill="#2d3a4a"/><rect x="170" y="164" width="60" height="16" rx="3" fill="#d9b25e"/>` + car(310, 262, 2, "#1f4a8a") + `<text x="200" y="40" text-anchor="middle" font-size="22" font-weight="800" font-family="Georgia" fill="#5b4636">VALET</text>`,
    security: () => room("#e6e9ee", "#cdd2da") + `<rect x="50" y="40" width="300" height="86" fill="#1b232d"/>` + Array.from({ length: 6 }, (_, i) => `<rect x="${60 + (i % 3) * 96}" y="${48 + Math.floor(i / 3) * 38}" width="88" height="32" fill="${i % 2 ? "#2c6b8a" : "#356f4d"}"/>`).join("") + `<rect x="30" y="150" width="340" height="52" rx="6" fill="#33405a"/><rect x="40" y="136" width="70" height="18" fill="#222"/><path d="M330 150v-26h22v26z" fill="#fff"/><path d="M336 137h10M341 132v10" stroke="#16a34a" stroke-width="4"/>`,
    lostfound: () => room("#efe9e0", "#d9d0c2") + [0, 1, 2].map((r) => `<rect x="40" y="${48 + r * 52}" width="320" height="6" fill="#6b5a4a"/>` + Array.from({ length: 6 }, (_, i) => `<rect x="${52 + i * 52}" y="${20 + r * 52}" width="40" height="${26 + ((i + r) % 3) * 4}" rx="4" fill="${["#b45309", "#1d4ed8", "#be123c", "#047857", "#7c3aed", "#475569"][(i + r * 2) % 6]}"/><rect x="${60 + i * 52}" y="${30 + r * 52}" width="24" height="9" fill="#fff" opacity=".85"/>`).join("")).join("") + `<rect x="30" y="172" width="340" height="40" rx="6" fill="#3c4c63"/><rect x="60" y="160" width="40" height="14" rx="3" fill="#222"/><rect x="250" y="158" width="52" height="16" rx="6" fill="#a16207"/>`,
    foodcourt: () => room("#f3e9dd", "#e0cdb6") + [70, 200, 330].map((x) => `<path d="M${x} 0v36" stroke="#444"/><path d="M${x - 22} 36h44l-8 20h-28z" fill="#f59e0b"/>`).join("") + [0, 1, 2].map((i) => `<rect x="${24 + i * 128}" y="62" width="112" height="46" fill="${["#dc2626", "#16a34a", "#2563eb"][i]}"/><rect x="${34 + i * 128}" y="72" width="92" height="12" fill="#fff" opacity=".85"/>`).join("") + [60, 170, 280].map((x) => [0, 1].map((r) => `<ellipse cx="${x + r * 40}" cy="${210 + r * 42}" rx="34" ry="12" fill="#f3f4f6" stroke="#9ca3af"/><rect x="${x + r * 40 - 14}" y="${216 + r * 42}" width="28" height="3" fill="#6b7280"/><circle cx="${x + r * 40 - 44}" cy="${214 + r * 42}" r="8" fill="#b45309"/><circle cx="${x + r * 40 + 44}" cy="${214 + r * 42}" r="8" fill="#b45309"/>`).join("")).join(""),
    charging: () => `<rect width="400" height="300" fill="#555b63"/><rect y="215" width="400" height="85" fill="#3f444b"/>` + [90, 250].map((x) => `<rect x="${x}" y="70" width="46" height="112" rx="10" fill="#e5e7eb"/><rect x="${x + 8}" y="82" width="30" height="24" rx="4" fill="#111"/><rect x="${x + 12}" y="88" width="22" height="3" fill="#22c55e"/><circle cx="${x + 23}" cy="126" r="9" fill="#22c55e"/><path d="M${x + 46} 140c30 0 40 30 66 40" stroke="#222" stroke-width="5" fill="none"/>`).join("") + car(300, 262, 2.1, "#e5e7eb") + `<path d="M60 40l14-20v14h12l-14 20v-14z" fill="#22c55e"/>`,
    carservice: () => `<rect width="400" height="300" fill="#e5e7eb"/><rect y="215" width="400" height="85" fill="#9ca3af"/>` + car(200, 220, 3.4, "#2563eb") + Array.from({ length: 16 }, (_, i) => `<circle cx="${70 + (i * 53) % 270}" cy="${70 + (i * 37) % 120}" r="${5 + i % 4 * 3}" fill="#fff" stroke="#93c5fd"/>`).join("") + `<rect x="20" y="226" width="40" height="44" rx="6" fill="#111"/><rect x="26" y="238" width="28" height="20" rx="6" fill="#444"/>`,
    counter: (u) => room("#ebeef2", "#d2d8e0") + `<rect x="30" y="150" width="340" height="52" rx="6" fill="#33405a"/><rect x="50" y="46" width="300" height="88" rx="6" fill="#fff" stroke="#cbd2da" stroke-width="3"/>` + icon(u, 200, 90, 50, 1, shade(COLORS[u.cat] || COLORS.services, -.2)) + `<rect x="60" y="136" width="48" height="16" fill="#222"/>`
  };
  function sceneKey(u) {
    const k = u.kind, n = u.name;
    if (/escalator/i.test(k)) return "escalator"; if (/^lift/i.test(k)) return "lift"; if (/washroom/i.test(k)) return "washroom";
    if (/^exit/i.test(k) || u.cat === "exit") return "exit"; if (/prayer/i.test(k)) return "prayer";
    if (/^parking$/i.test(k)) return "parking"; if (/parking service|valet/i.test(k + n)) return "valet";
    if (/security/i.test(k)) return "security"; if (/lost/i.test(n)) return "lostfound"; if (/food court/i.test(n)) return "foodcourt";
    if (/charging/i.test(k)) return "charging"; if (/car service|car wash/i.test(k)) return "carservice";
    return "counter";
  }
  const FOCUS = { escalator: [220, 150], lift: [200, 130], washroom: [150, 110], exit: [200, 130], prayer: [200, 150], parking: [150, 230], valet: [200, 150], security: [200, 90], lostfound: [200, 100], foodcourt: [200, 150], charging: [170, 150], carservice: [200, 190], counter: [200, 120] };
  const KIND_TXT = { escalator: "Escalators", lift: "Lifts", washroom: "Washrooms", exit: "Exit", prayer: "Prayer area", parking: "Parking", valet: "Valet", security: "Security", lostfound: "Lost & Found", foodcourt: "Food Court", charging: "EV charging", carservice: "Car services", counter: "Service" };

  function art(u, n) {
    const key = sceneKey(u), base = COLORS[u.cat] || COLORS.services, h = hash(u.id);
    const f = FOCUS[key] || [200, 150], scene = (SCENES[key] || SCENES.counter)(u);
    let svg;
    if (n === 0) svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice">${scene}</svg>`;
    else if (n === 1) {                                            /* close-up: the same place, zoomed and warmer */
      const w = 200, hh = 150;
      svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${f[0] - w / 2} ${f[1] - hh / 2} ${w} ${hh}" preserveAspectRatio="xMidYMid slice">${scene}<rect x="0" y="0" width="400" height="300" fill="#ffb347" opacity=".08"/></svg>`;
    } else if (n === 2) {                                          /* signage */
      const c1 = shade(base, .1), c2 = shade(base, -.45);
      svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs><rect width="400" height="300" fill="url(#g)"/><rect x="40" y="70" width="320" height="160" rx="18" fill="#0b1220" fill-opacity=".55" stroke="#fff" stroke-opacity=".4" stroke-width="3"/>${icon(u, 110, 150, 70, 1)}<text x="160" y="140" font-family="Arial,sans-serif" font-size="${u.name.length > 16 ? 22 : 28}" font-weight="800" fill="#fff">${esc(u.name.length > 22 ? u.short : u.name)}</text><text x="160" y="172" font-family="Arial,sans-serif" font-size="17" fill="#fff" fill-opacity=".8">${esc(KIND_TXT[key] || u.kind)} · ${esc(D.getFloor(u.floorId).name)}</text><path d="M160 195h150" stroke="#fff" stroke-opacity=".5" stroke-width="3"/><path d="M290 186l16 9-16 9" fill="none" stroke="#fff" stroke-width="4"/></svg>`;
    } else {                                                       /* how to find it */
      const fl = D.floors, idx = fl.findIndex((x) => x.id === u.floorId);
      const bars = fl.slice().reverse().map((x, i) => `<rect x="30" y="${28 + i * 40}" width="${x.id === u.floorId ? 150 : 110}" height="30" rx="8" fill="${x.id === u.floorId ? base : "#e2e8f0"}"/><text x="${x.id === u.floorId ? 105 : 85}" y="${48 + i * 40}" text-anchor="middle" font-family="Arial" font-size="15" font-weight="700" fill="${x.id === u.floorId ? "#fff" : "#64748b"}">${esc(x.id)}</text>`).join("");
      svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300" preserveAspectRatio="xMidYMid slice"><rect width="400" height="300" fill="#f8fafc"/>${bars}<text x="215" y="80" font-family="Arial" font-size="15" fill="#64748b">UNIT</text><text x="215" y="118" font-family="Arial" font-size="34" font-weight="800" fill="#0f172a">${esc(u.no)}</text><text x="215" y="160" font-family="Arial" font-size="15" fill="#64748b">TAKE</text><text x="215" y="186" font-family="Arial" font-size="19" font-weight="700" fill="#0f172a">${idx > 0 || u.floorId !== "GF" ? "Lift or escalator" : "Main entrance"}</text>${icon(u, 330, 240, 44, 1, base)}</svg>`;
    }
    return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg.replace(/id="(w|f|l|g)"/g, `id="$1${h % 97}"`).replace(/url\(#(w|f|l|g)\)/g, `url(#$1${h % 97})`));
  }

  /* ======================================================================
     SLIDES
     ====================================================================== */
  const CAPS_BRAND = ["Storefront", "Inside the store", "Featured items"];
  const CAPS_SVC = ["The place", "Close-up", "Signage", "How to find it"];

  function slides(u) {
    if (isBrand(u)) {
      const own = Array.isArray(u.images) ? u.images : null, ready = READY.has(slug(u)) || READY.has(u.id);
      return CAPS_BRAND.map((caption, i) => {
        const path = `${DIR}/${slug(u)}-${i + 1}.jpg`, o = own && own[i], src = typeof o === "string" ? o : o && o.src;
        return { kind: src || ready || PROBE ? "img" : "slot", src: src || path, path, caption, alt: (o && o.alt) || `${u.name} - ${caption.toLowerCase()}` };
      });
    }
    const own = Array.isArray(u.images) ? u.images : [];
    return CAPS_SVC.map((caption, i) => {
      const o = own[i], src = typeof o === "string" ? o : o && o.src;
      return { kind: src ? "img" : "art", src: src || art(u, i), fallback: art(u, i), caption, alt: `${u.name} - ${caption.toLowerCase()}` };
    });
  }

  function slotHTML(u, s, i) {
    const base = COLORS[u.cat] || COLORS.shops;
    return `<div class="slot" style="--sc:${base}">${AM.icon(u.icon)}<b>${esc(u.name)}</b><span>Photo ${i + 1} of 3 · ${esc(s.caption)}</span><code>${esc(s.path)}</code></div>`;
  }

  function html(u) {
    const sl = slides(u);
    const items = sl.map((s, i) => {
      const inner = s.kind === "slot" ? slotHTML(u, s, i)
        : `<img src="${esc(s.src)}" alt="${esc(s.alt)}" loading="${i ? "lazy" : "eager"}" decoding="async" draggable="false"${s.fallback ? ` data-fallback="${esc(s.fallback)}"` : ` data-slot="${i}"`}>`;
      return `<figure class="slide" role="group" aria-roledescription="slide" aria-label="${i + 1} of ${sl.length}" data-i="${i}">${inner}<figcaption>${esc(s.caption)}</figcaption></figure>`;
    }).join("");
    const dots = sl.map((_, i) => `<button type="button" class="dot${i ? "" : " on"}" data-go="${i}" aria-label="Photo ${i + 1}"></button>`).join("");
    return `<div class="track" tabindex="0" aria-label="Photos of ${esc(u.name)}">${items}</div>` +
      `<button type="button" class="nav prev" aria-label="Previous photo" disabled>&#8249;</button><button type="button" class="nav next" aria-label="Next photo">&#8250;</button>` +
      `<div class="dots">${dots}</div><span class="count">1 / ${sl.length}</span>`;
  }

  /* a real photo that fails to load turns into the neat empty slot (brands) or the drawn picture (services) */
  document.addEventListener("error", (e) => {
    const img = e.target;
    if (!img || img.tagName !== "IMG" || !img.dataset) return;
    if (img.dataset.fallback && img.src !== img.dataset.fallback) { img.src = img.dataset.fallback; return; }
    if (img.dataset.slot != null) {
      const fig = img.closest(".slide"), u = AM.images._unit;
      if (fig && u) { const s = slides(u)[+img.dataset.slot]; img.outerHTML = slotHTML(u, s, +img.dataset.slot); }
    }
  }, true);

  /* ---------- behaviour: arrows, dots, drag with the mouse, arrow keys ---------- */
  function mount(root, u) {
    AM.images._unit = u;
    const track = root.querySelector(".track"), prev = root.querySelector(".prev"), next = root.querySelector(".next");
    const dots = Array.from(root.querySelectorAll(".dot")), count = root.querySelector(".count"), n = dots.length;
    const idx = () => Math.max(0, Math.min(n - 1, Math.round(track.scrollLeft / Math.max(1, track.clientWidth))));
    const go = (i) => track.scrollTo({ left: Math.max(0, Math.min(n - 1, i)) * track.clientWidth, behavior: "smooth" });
    const paint = () => {
      const i = idx();
      dots.forEach((d, k) => d.classList.toggle("on", k === i));
      prev.disabled = i === 0; next.disabled = i === n - 1; count.textContent = `${i + 1} / ${n}`;
    };
    track.addEventListener("scroll", () => requestAnimationFrame(paint), { passive: true });
    prev.addEventListener("click", () => go(idx() - 1));
    next.addEventListener("click", () => go(idx() + 1));
    dots.forEach((d) => d.addEventListener("click", () => go(+d.dataset.go)));
    track.addEventListener("keydown", (e) => { if (e.key === "ArrowRight") { e.preventDefault(); go(idx() + 1); } else if (e.key === "ArrowLeft") { e.preventDefault(); go(idx() - 1); } });
    let drag = null;                                              /* touch swipes natively; the mouse needs help */
    track.addEventListener("pointerdown", (e) => { if (e.pointerType === "mouse") drag = { x: e.clientX, s: track.scrollLeft, moved: false }; });
    window.addEventListener("pointermove", (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x;
      if (Math.abs(dx) > 4 && !drag.moved) { drag.moved = true; track.classList.add("dragging"); }
      if (drag.moved) track.scrollLeft = drag.s - dx;
    });
    window.addEventListener("pointerup", () => {
      if (!drag) return;
      const moved = drag.moved; drag = null;
      if (moved) { track.classList.remove("dragging"); go(idx()); }
    });
    paint();
  }

  AM.images = { isBrand, slug, slides, html, mount, art, _unit: null };
})();
