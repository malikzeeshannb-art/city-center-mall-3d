/* ==========================================================================
   data/mall-data.js
   Namespace + event bus + icons + mall data (6 floors) + small data helpers.
   Loaded first. Every other module reads from window.AreaMap.

   How a floor is described
   - The building has 12 shop "slots" (T1-T4 top row, R1-R2 right, B1-B4
     bottom row, L1-L2 left). A unit uses one slot, or an array of slots
     to merge them into one big anchor store.
   - Facilities (lift, washroom...) have no slot; they sit at a point
     { at: [x, y] } in the corridor. Coordinates are % of the floor.
   - Opening hours: every unit follows the MALL SCHEDULE (see `schedule` in the
     MALL object below: 9:30 AM to midnight, 2:00 AM on Saturday and Sunday).
       hrs: [open, close]   own hours, every day (24h clock; close > 24 = after midnight,
                            26 = 2 AM, 29 = 5 AM). Only the cinema uses it.
       always: true         never closed (security, parking zones). Exits are always open too.
       notice: "..."        a notice shown on the unit's card and in the assistant
       noWA: true           no WhatsApp inquiry button (non-commercial places)
   ========================================================================== */
(function (global) {
  "use strict";

  const AreaMap = (global.AreaMap = global.AreaMap || {});

  /* ------------------------------------------------------------------
     1. Tiny event bus (modules talk through events, not each other)
        Events: floor:changed, filter:applied, pin:click, sheet:open,
                sheet:close, search:open, ai:open
     ------------------------------------------------------------------ */
  const listeners = {};
  AreaMap.bus = {
    on(evt, fn) { (listeners[evt] = listeners[evt] || []).push(fn); },
    emit(evt, payload) { (listeners[evt] || []).forEach((fn) => fn(payload)); }
  };

  /* ------------------------------------------------------------------
     2. Icons: 24x24 stroke paths
     ------------------------------------------------------------------ */
  const ICONS = {
    /* interface */
    search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z M21 21l-4.3-4.3",
    locate: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M12 2v3 M12 19v3 M2 12h3 M19 12h3",
    mic: "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z M5 11a7 7 0 0 0 14 0 M12 18v3",
    send: "M12 19V5 M5 12l7-7 7 7",
    close: "M6 6l12 12 M18 6L6 18",
    sparkle: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z M19 16l.7 1.8 1.8.7-1.8.7L19 21l-.7-1.8-1.8-.7 1.8-.7z",
    warning: "M12 9v4 M12 17h.01 M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z",
    whatsapp: "M21 11.5a8.5 8.5 0 0 1-12.6 7.4L3 20l1.2-5.2A8.5 8.5 0 1 1 21 11.5z M9 9c0 3 3 6 6 6l1.5-1.5-2-1-1 .8c-.8-.3-1.7-1.2-2-2l.8-1-1-2z",
    /* shops + facilities */
    hanger: "M12 7a2 2 0 1 1 2-2 M12 7v2 M12 9L3 16a1.5 1.5 0 0 0 1 2.6h16a1.5 1.5 0 0 0 1-2.6z",
    shoe: "M3 17v-4c0-.8.5-1.4 1.2-1.7L9 9.5l2 2.5h3c1.5 0 2.6.7 3.6 1.7l2.4.8c1 .3 1.5.9 1.5 1.8V17z M9 9.5V7 M3 17h19",
    phone: "M8 2h8a1.5 1.5 0 0 1 1.5 1.5v17A1.5 1.5 0 0 1 16 22H8a1.5 1.5 0 0 1-1.5-1.5v-17A1.5 1.5 0 0 1 8 2z M11 18.5h2",
    laptop: "M5 5h14v10H5z M2 19h20",
    coffee: "M5 8h11v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4V8z M16 10h2a2 2 0 0 1 0 4h-2 M8 3v2 M12 3v2",
    burger: "M4 11a8 5 0 0 1 16 0z M3 14h18 M4 17h16a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z",
    food: "M7 3v8 M5 3v5a2 2 0 0 0 4 0V3 M7 11v10 M17 3c-2 1-3 4-3 7h3v11",
    cart: "M3 4h3l2 11h10l2-8H7 M10 20h.01 M17 20h.01",
    pharmacy: "M9 3h6v6h6v6h-6v6H9v-6H3V9h6z",
    book: "M4 5a2 2 0 0 1 2-2h12v16H6a2 2 0 0 0-2 2z M4 21h14 M8 7h6",
    glasses: "M5 11a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z M19 11a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z M8.5 14.5h7 M2 11l2-4 M22 11l-2-4",
    gem: "M6 3h12l4 6-10 12L2 9z M2 9h20 M9 3l-2 6 5 12 5-12-2-6",
    bag: "M5 8h14l1 13H4z M9 8V6a3 3 0 0 1 6 0v2",
    gift: "M3 8h18v4H3z M5 12v9h14v-9 M12 8v13 M12 8c-3 0-5-1-4.5-3S11 4 12 8c1-4 3.5-4 4.5-2S15 8 12 8z",
    home: "M3 12l9-8 9 8 M5 10v10h14V10 M10 20v-5h4v5",
    ball: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M3 12h18 M12 3c3 3 3 15 0 18 M12 3c-3 3-3 15 0 18",
    game: "M6 9h12a4 4 0 0 1 4 4v1a3 3 0 0 1-5.2 2L15 14H9l-1.8 2A3 3 0 0 1 2 14v-1a4 4 0 0 1 4-4z M8 11v2 M7 12h2 M16 12h.01 M18 13h.01",
    cinema: "M4 5h16v14H4z M10 9l5 3-5 3z",
    dumbbell: "M6 8v8 M3 10v4 M18 8v8 M21 10v4 M6 12h12",
    mosque: "M12 3c1 1.5 1 2.5 0 3.5 M5 21v-7a7 7 0 0 1 14 0v7 M3 21h18 M10 21v-4a2 2 0 0 1 4 0v4",
    washroom: "M12 3a2 2 0 1 0 0 4 2 2 0 0 0 0-4z M9 21v-6H7l2-7h6l2 7h-2v6",
    lift: "M5 3h14v18H5z M9 9l3-3 3 3 M9 15l3 3 3-3",
    escalator: "M3 20h5v-5h5v-5h5V5h3 M14 5l4 0 0 4",
    exit: "M10 4H5v16h5 M14 8l4 4-4 4 M18 12H9",
    atm: "M3 6h18v12H3z M7 10h4 M7 14h2 M15 12h2",
    info: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 11v5 M12 8h.01",
    parking: "M6 3h12a1 1 0 0 1 1 1v16a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z M10 17V8h3a2.5 2.5 0 0 1 0 5h-3",
    car: "M5 17h14v-5l-2-5H7l-2 5z M5 12h14 M7.5 17v2 M16.5 17v2 M8 14.5h.01 M16 14.5h.01",
    bolt: "M13 2L4 14h7l-1 8 9-12h-7z",
    shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z",
    key: "M8 15a4 4 0 1 1 3.9-5H21v3h-3v3h-3v-3h-3.1A4 4 0 0 1 8 15z",
    wrench: "M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z",
    /* extra UI */
    sun: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M12 2v2 M12 20v2 M4.9 4.9l1.4 1.4 M17.7 17.7l1.4 1.4 M2 12h2 M20 12h2 M4.9 19.1l1.4-1.4 M17.7 6.3l1.4-1.4",
    volume: "M4 9v6h4l5 4V5L8 9z M16.5 9a4 4 0 0 1 0 6 M19 6.5a8 8 0 0 1 0 11",
    "volume-off": "M4 9v6h4l5 4V5L8 9z M17 9.5l5 5 M22 9.5l-5 5",
    moon: "M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z",
    qr: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h3v3h-3z M20 14v3 M14 20h3 M20 20h1",
    copy: "M9 9h11v11H9z M5 15H4V4h11v1",
    download: "M12 4v12 M7 11l5 5 5-5 M5 20h14",
    clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M12 7v5l3 2",
    pin: "M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z M12 7a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"
  };

  AreaMap.icon = (name) =>
    `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICONS[name] || ICONS.info}"/></svg>`;

  /* Fill every <span data-icon="name"> with its SVG */
  AreaMap.hydrateIcons = (root = document) => {
    root.querySelectorAll("[data-icon]").forEach((el) => { el.innerHTML = AreaMap.icon(el.dataset.icon); });
  };

  /* ------------------------------------------------------------------
     3. Building geometry (shared by every floor, like a real mall)
     ------------------------------------------------------------------ */
  const r1 = (n) => Math.round(n * 10) / 10;
  const SLOTS = {};
  for (let i = 0; i < 4; i++) {
    SLOTS["T" + (i + 1)] = [r1(5 + i * 22.9), 5, 21.4, 17];
    SLOTS["B" + (i + 1)] = [r1(5 + i * 22.9), 78, 21.4, 17];
  }
  for (let i = 0; i < 2; i++) {
    SLOTS["L" + (i + 1)] = [5, r1(24 + i * 26.75), 17, 25.25];
    SLOTS["R" + (i + 1)] = [78, r1(24 + i * 26.75), 17, 25.25];
  }
  /* clockwise order, used to number units (G-01 ... G-12) */
  const SLOT_ORDER = ["T1", "T2", "T3", "T4", "R1", "R2", "B4", "B3", "B2", "B1", "L2", "L1"];

  const LAYOUT = {
    atrium: [32, 30, 36, 40],
    escalators: [[30.4, 36, 3.2, 28], [66.4, 36, 3.2, 28]]
  };

  /* Ready-made facility positions (corridor ring) */
  const AT = { lift: [27, 26], liftB: [73, 74], pickup: [73, 26], washroom: [27, 74], exit: [50, 72], esc: [69, 50] };

  /* ------------------------------------------------------------------
     4. Categories (filter chips + pin colours)
     ------------------------------------------------------------------ */
  const CATEGORIES = [
    { id: "all", label: "All" },
    { id: "shops", label: "Shops" },
    { id: "food", label: "Food" },
    { id: "services", label: "Services" },
    { id: "fun", label: "Fun" },
    { id: "exit", label: "Exits" }
  ];

  /* ------------------------------------------------------------------
     5. Floors + units
     ------------------------------------------------------------------ */
  const FLOORS = [
    { id: "B2", name: "Basement 2", prefix: "B2", units: [
      { slot: ["T1", "T2"], name: "Parking Zone A", always: true, noWA: true, short: "Parking A", icon: "parking", kind: "Parking", cat: "services", anchor: true, desc: "180 covered car spaces close to the west lifts. Pay at any kiosk before you return to your car." },
      { slot: ["T3", "T4"], name: "Parking Zone B", always: true, noWA: true, short: "Parking B", icon: "parking", kind: "Parking", cat: "services", anchor: true, desc: "200 car spaces including family bays and disabled parking next to the lift lobby." },
      { slot: ["B1", "B2"], name: "Parking Zone C", always: true, noWA: true, short: "Parking C", icon: "parking", kind: "Parking", cat: "services", anchor: true, desc: "150 spaces with direct access to the exit ramp. Usually the quietest zone on weekdays." },
      { slot: "B3", name: "EV Charging", noWA: true, icon: "bolt", kind: "Charging", cat: "services", desc: "8 fast chargers for electric cars. Use the mall app or a card at the charger to start." },
      { slot: "B4", name: "Car Wash", icon: "car", kind: "Car service", cat: "services", desc: "Hand wash and interior cleaning while you shop. Drop your keys at the counter." },
      { slot: "R1", name: "Valet Service", noWA: true, icon: "key", kind: "Parking service", cat: "services", desc: "Drop your car at the entrance and we park it for you. Pick it up here when you leave." },
      { slot: "R2", name: "Security Office", always: true, noWA: true, icon: "shield", kind: "Security", cat: "services", desc: "24-hour mall security, first aid and emergency help. Report any problem here." },
      { slot: "L1", name: "Tyre & Battery", icon: "wrench", kind: "Car service", cat: "services", desc: "Quick tyre checks, battery tests and jump-starts while you are in the mall." },
      { slot: "L2", name: "Lost & Found", noWA: true, icon: "info", kind: "Service", cat: "services", desc: "Lost something? Ask here. Found items are kept for 30 days." },
      { name: "Lift A", icon: "lift", kind: "Lift", cat: "services", at: AT.lift, desc: "West lift to every floor from B2 up to 3F." },
      { name: "Lift B", icon: "lift", kind: "Lift", cat: "services", at: AT.liftB, desc: "East lift to every floor. Large enough for trolleys and wheelchairs." },
      { name: "Washroom", icon: "washroom", kind: "Washroom", cat: "services", at: AT.washroom, desc: "Men's, women's and accessible washrooms next to the west lobby." },
      { name: "Exit Ramp", icon: "exit", kind: "Exit", cat: "exit", at: AT.exit, desc: "Car exit ramp to the main road. Pedestrians should use the lifts." }
    ]},

    { id: "B1", name: "Basement 1", prefix: "B1", units: [
      { slot: ["B1", "B2", "B3"], name: "Fresh Hypermarket", short: "Hypermarket", icon: "cart", kind: "Supermarket", cat: "shops", anchor: true, notice: "Shopping trolleys can be taken directly up the travelator/ramp to the car park levels. Express self-checkout lanes are available for 15 items or fewer.",
      desc: "Full-size anchor hypermarket offering daily groceries, farm-fresh fruits and vegetables, in-house bakery, butcher and seafood counters, dairy, frozen foods, household essentials, personal care, baby products, and a hot food deli counter with ready-to-eat meals and grilled favorites. Equipped with wide aisles, spacious trolley bays, and direct ramp/travelator access to the car park. Typical basket prices range from $2 (bakery/produce) to $120+ (weekly family grocery runs) (SAMPLE). Accepts cash, major cards, and contactless payments.",
        images: ["assets/services/hypermarket/img-1.webp", "assets/services/hypermarket/img-2.webp", "assets/services/hypermarket/img-3.webp"] },
      { slot: "B4", name: "Golden Crust Bakery", short: "Bakery", icon: "food", kind: "Bakery", cat: "food", notice: "Warm bread batches come straight out of the oven every hour from opening until 8:00 PM. Custom celebration cakes and Arabic sweet gift trays require 24 hours' advance order.",
      desc: "Artisan on-site bakery crafting fresh bread, golden croissants, flaky pastries, savory fatayer, and traditional Arabic sweets (baklava, kunafa, maamoul, and basbousa) baked every morning. Features a glowing pastry display, custom gift boxes for gatherings, grab-and-go coffee pairings, and warm pita/sourdough loaves. Typical prices range from $2 (fresh bread/pastries) to $45+ (assorted Arabic sweet gift trays and celebration cakes) (SAMPLE). Accepts cash, major cards, and contactless payments.",
        images: ["assets/services/bakery/img-1.webp", "assets/services/bakery/img-2.webp", "assets/services/bakery/img-3.webp"] },
      { slot: "T1", name: "Xcite Electronics", short: "Xcite", icon: "laptop", kind: "Electronics", cat: "shops", desc: "Laptops, TVs, gaming and home appliances with in-store installation." },
      { slot: ["T2", "T3"], name: "Home Centre", icon: "home", kind: "Home & furniture", cat: "shops", anchor: true, notice: "Free local home delivery and assembly on furniture orders over $250. 14-day return/exchange policy on unused decor, bedding, and kitchenware with original receipt.",
        desc: "Spacious home living and lifestyle showroom offering contemporary living room sofas, dining sets, bedroom furniture, luxury cotton bedding, cushions, rugs, tableware, cookware, and decorative accents for every room. Features curated room-setup inspirations, complimentary interior styling advice, and seasonal home refresh collections. Typical prices range from $12 (tableware, cushions, and candles) to $1,450+ (sofas and complete bedroom/dining suites) (SAMPLE). Accepts cash, major cards, and contactless payments.",
        images: ["assets/services/home-center/img-1.webp", "assets/services/home-center/img-2.webp", "assets/services/home-center/img-3.webp"] },
      { slot: "T4", name: "Tailor & Dry Clean", short: "Tailor", icon: "hanger", kind: "Clothing service", cat: "services", desc: "Same-day alterations, ironing and dry cleaning. Drop off before 2 PM." },
      { slot: "R1", name: "Money Exchange", icon: "atm", kind: "Finance", cat: "services", desc: "Currency exchange and international transfers at clear rates." },
      { slot: "R2", name: "Mobile Repair", icon: "phone", kind: "Repair", cat: "services", desc: "Screen replacement, battery swaps and phone accessories while you wait." },
      { slot: "L1", name: "Daiso Japan", icon: "gift", kind: "Gifts & home", cat: "shops", desc: "Thousands of small useful things at one low price. Great for gifts and stationery." },
      { slot: "L2", name: "Paws Pet Shop", short: "Pet Shop", icon: "ball", kind: "Pets", cat: "shops", desc: "Pet food, toys and grooming supplies for cats, dogs and birds." },
      { name: "Lift", icon: "lift", kind: "Lift", cat: "services", at: AT.lift, desc: "Lift to every floor, including the parking levels." },
      { name: "Escalator", icon: "escalator", kind: "Escalator", cat: "services", at: AT.esc, desc: "Escalators up to the Ground Floor and down to B2." },
      { name: "Washroom", icon: "washroom", kind: "Washroom", cat: "services", at: AT.washroom, desc: "Family washroom and baby-changing room available." },
      { name: "Parking Exit", icon: "exit", kind: "Exit", cat: "exit", at: AT.exit, desc: "Walk-out to the car park, with a pick-up point for the hypermarket." }
    ]},

    { id: "GF", name: "Ground Floor", prefix: "G", units: [
      { slot: "T1", name: "Zara", icon: "hanger", kind: "Fashion", cat: "shops", notice: "30-day return and exchange policy with original receipt and tags attached. Fitting rooms close 20 minutes before store closing time.",
        desc: "Two-level global fashion flagship store showcasing the latest seasonal collections in women's, men's, and children's apparel, outerwear, footwear, handbags, and accessories. Features dedicated sections for Zara Woman, TRF, Man, and Kids, along with an integrated Zara Beauty counter and footwear department. Fresh collections arrive twice a week with fast-fashion trend rotations. Typical pricing ranges from $20 (basics/accessories) to $180 (tailored coats and leather footwear) (SAMPLE). Features self-checkout kiosks, a dedicated online-order click-and-collect pickup counter, and spacious fitting room zones. Accepts cash, major cards, and contactless payments.",
          images: ["assets/services/zara/img-1.webp", "assets/services/zara/img-2.webp", "assets/services/zara/img-3.webp"] },
      { slot: "T2", name: "Nike", icon: "shoe", kind: "Sportswear", cat: "shops", notice: "14-day returns and exchanges with original receipt and unworn tags. Free in-store gait analysis available daily.", desc: "Official flagship Nike store offering running, basketball, football, training, and lifestyle footwear alongside athletic apparel, gym gear, hoodies, and accessories for men, women, and kids. Complimentary 3D gait check and shoe-fitting consultation available inside—no appointment needed. Typical sneaker prices range from $65 to $220 (SAMPLE). Accepts cash, cards, and contactless payments. Gift cards, member exclusives, and seasonal drops available at the main counter.",
        images: ["assets/services/nike/img-1.webp", "assets/services/nike/img-2.webp", "assets/services/nike/img-3.webp"] },
      { slot: "T3", name: "Apple Store", icon: "phone", kind: "Electronics", cat: "shops", anchor: true, notice: "14-day return and exchange policy with original packaging and receipt. Book Genius Bar hardware repairs and trade-ins online or at the rear service counter.",
        desc: "Authorized flagship Apple Store featuring hands-on demo tables for the latest iPhone, iPad, MacBook, iMac, Apple Watch, AirPods, and Apple Vision accessories. Includes a dedicated Genius Bar for diagnostics, screen and battery replacements, software troubleshooting, and AppleCare+ support. Offers trade-in evaluations, custom Mac configurations, free data transfer/setup assistance for new devices, and daily Today at Apple creative workshops. Accepts cash, major cards, and Apple Pay. Sample pricing ranges from $29 (accessories) to $2,499+ (Mac/iPhone flagship models) (SAMPLE).", images: ["assets/services/apple/img-1.webp", "assets/services/apple/img-2.webp", "assets/services/apple/img-3.webp"] },
      { slot: "T4", name: "H&M", icon: "hanger", kind: "Fashion", cat: "shops", notice: "30-day return and exchange policy with receipt and original tags. Drop off clean pre-loved textiles at the Garment Collecting bin near the checkout for a discount voucher.",
        desc: "Spacious family fashion flagship offering affordable everyday apparel, workwear, denim, loungewear, activewear, and footwear for women, men, teenagers, and kids, plus a dedicated H&M Home section with bedding, ceramics, cushions, candles, and seasonal decor. Features Conscious Collection sustainable fabrics, weekly new arrivals, and fitting rooms on site. Typical pricing ranges from $8 (basics/accessories) to $95 (outerwear and home sets) (SAMPLE). Accepts cash, major cards, and contactless payments, with H&M member rewards and gift cards available at the counter.",
        images: ["assets/services/hm/img-1.webp", "assets/services/hm/img-2.webp", "assets/services/hm/img-3.webp"]  },
      { slot: "R1", name: "Sephora", icon: "sparkle", kind: "Beauty", cat: "shops", notice: "Complimentary 15-minute mini makeovers and skin shade-matching are available daily at the Beauty Studio—no appointment required (first come, first served).",
        desc: "Premier beauty destination featuring prestige makeup, skincare, haircare, bath & body, beauty tools, and luxury fragrances from global brands alongside the Sephora Collection. Includes a lighted Beauty Studio for free mini makeovers, digital Color IQ foundation matching, skincare hydration checks, and a curated fragrance discovery wall. Typical pricing ranges from $12 (minis and lip care) to $240+ (luxury skincare sets and eau de parfum) (SAMPLE). Unopened returns/exchanges accepted within 30 days with receipt. Offers complimentary gift wrapping, Beauty Pass rewards, and travel-size minis near checkout.",
        images: ["assets/services/sephora/img-1.webp", "assets/services/sephora/img-2.webp", "assets/services/sephora/img-3.webp"] },
      { slot: "R2", name: "Starbucks", icon: "coffee", kind: "Café", cat: "food", notice: "Free high-speed Wi-Fi and power outlets available in the lounge seating area. Order ahead via app or at the main espresso bar; dairy-free milk options available.",
        desc: "Cozy modern coffeehouse serving freshly brewed espresso, lattes, cappuccinos, iced Frappuccinos, cold brew, signature teas, and seasonal drinks alongside fresh croissants, muffins, sandwiches, and pastries. Features comfortable lounge armchairs, communal wooden work tables with power outlets, free Wi-Fi, and retail shelves with whole-bean coffee, mugs, and tumblers. Typical prices range from $3.50 (pastries/drip coffee) to $8.50 (specialty cold drinks and sandwiches) (SAMPLE). Accepts cash, major cards, contactless payments, and Starbucks Rewards.",
        images: ["assets/services/starbucks/img-1.webp", "assets/services/starbucks/img-2.webp", "assets/services/starbucks/img-3.webp"] },
      { slot: "B4", name: "Pandora", icon: "gem", kind: "Jewellery", cat: "shops", notice: "Complimentary gift wrapping, velvet gift boxes, and free bracelet sizing are included with every purchase. 30-day exchange policy with original receipt and packaging.",
        desc: "Elegant jewelry boutique specializing in customizable sterling silver, 14k gold-plated, and rose-gold charm bracelets, rings, necklaces, earrings, and curated gift sets. Offers personalized engraving suggestions, complimentary charm styling consultations, free bracelet cleaning service, and signature ribboned gift wrapping. Typical prices range from $35 (individual charms and rings) to $280+ (complete bracelet sets and fine jewelry) (SAMPLE). Accepts cash, major cards, and contactless payments.",
        images: ["assets/services/pandora/img-1.webp", "assets/services/pandora/img-2.webp", "assets/services/pandora/img-3.webp"] },
      { slot: "B3", name: "Al Noor Pharmacy", short: "Pharmacy", icon: "pharmacy", kind: "Pharmacy", cat: "services", desc: "Prescriptions, vitamins and health essentials with a pharmacist always on duty." },
      { slot: "B2", name: "Toy Kingdom", icon: "ball", kind: "Toys", cat: "shops", notice: "Hands-on demo tables are open daily—try select board games, RC cars, and building sets before you buy. Complimentary gift wrapping available at the checkout desk.",
        desc: "Vibrant multi-zone toy superstore stocked with action figures, dolls, plush toys, educational STEM kits, board games, remote-control vehicles, and massive building-block sets for toddlers, kids, and collectors of every age. Features interactive play-and-test demo tables, a dedicated LEGO-style build corner, outdoor ride-ons, and seasonal collectibles. Typical prices range from $10 (card games/small toys) to $190+ (large building sets and motorized ride-ons) (SAMPLE). 30-day unopened return policy with receipt. Accepts cash, major cards, and contactless payments.",
        images: ["assets/services/toy-kingdom/img-1.webp", "assets/services/toy-kingdom/img-2.webp", "assets/services/toy-kingdom/img-3.webp"] },
      { slot: "B1", name: "Michael Kors", icon: "bag", kind: "Handbags", cat: "shops", notice: "Complimentary watch-link resizing and dust bags included with eligible leather handbags. 30-day return/exchange policy for unworn items with original tags and receipt.",
        desc: "Contemporary luxury fashion boutique showcasing signature leather handbags, totes, crossbody bags, wallets, watches, sunglasses, footwear, and travel accessories for both women and men. Features dedicated wall displays for seasonal MK monogram collections, stainless-steel and gold-tone chronographs, gift-ready small leather goods, and personalized styling advice. Typical prices range from $65 (wallets/small accessories) to $480+ (structured leather handbags and watches) (SAMPLE). Accepts cash, major cards, and contactless payments.",
        images: ["assets/services/michael-kors/img-1.webp", "assets/services/michael-kors/img-2.webp", "assets/services/michael-kors/img-3.webp"] },
      { slot: "L2", name: "Adidas", icon: "shoe", kind: "Sportswear", cat: "shops", notice: "14-day return and exchange policy with original tags and receipt. Custom jersey name and number printing available at the rear sports bar.",
        desc: "Official Adidas flagship store featuring performance football boots (Predator, Copa, F50), Ultraboost and Adizero running shoes, training apparel, Originals streetwear, and kids' sportswear for the whole family. Includes an in-store custom jersey printing station, digital foot-scan sizing assistance, and seasonal club kits. Typical prices range from $25 (accessories/socks) to $230 (flagship footwear and jerseys) (SAMPLE). Accepts cash, major cards, and contactless payments.", images: ["assets/services/adidas/img-1.webp", "assets/services/adidas/img-2.webp", "assets/services/adidas/img-3.webp"] },
      { name: "Lift", icon: "lift", kind: "Lift", cat: "services", at: AT.lift, desc: "Lift to all floors, with step-free access from the main entrance." },
      { name: "Escalator", icon: "escalator", kind: "Escalator", cat: "services", at: AT.esc, desc: "Escalators around the central atrium to 1F and down to B1." },
      { name: "Washroom", icon: "washroom", kind: "Washroom", cat: "services", at: AT.washroom, desc: "Washrooms near the main entrance, including a family room." },
      { name: "Main Exit", icon: "exit", kind: "Exit", cat: "exit", at: AT.exit, desc: "Main entrance and exit doors to the street and drop-off area." }
    ]},

    { id: "1F", name: "1st Floor", prefix: "1F", units: [
      { slot: "T1", name: "Mango", icon: "hanger", kind: "Fashion", cat: "shops", desc: "Modern Mediterranean fashion for women and men." },
      { slot: "T2", name: "Levi's", icon: "hanger", kind: "Fashion", cat: "shops", desc: "Jeans, jackets and denim essentials with free hemming." },
      { slot: "T3", name: "Skechers", icon: "shoe", kind: "Footwear", cat: "shops", desc: "Comfortable walking shoes, kids' sneakers and work footwear." },
      { slot: "T4", name: "Pull&Bear", icon: "hanger", kind: "Fashion", cat: "shops", desc: "Streetwear and casual style for teens and young adults." },
      { slot: "R1", name: "Samsung Experience", short: "Samsung", icon: "phone", kind: "Electronics", cat: "shops", anchor: true, desc: "Galaxy phones, tablets, TVs and smart-home devices to try in store." },
      { slot: "R2", name: "Jarir Bookstore", short: "Jarir", icon: "book", kind: "Books & stationery", cat: "shops", desc: "Books, school supplies, office products and gadgets." },
      { slot: "B4", name: "Optical Center", icon: "glasses", kind: "Optical", cat: "shops", desc: "Free eye test, designer frames and sunglasses. Most glasses ready in one hour." },
      { slot: "B3", name: "Mosque", noWA: true, icon: "mosque", kind: "Prayer hall", cat: "services", desc: "Large prayer hall with wudu area. Open for all five daily prayers." },
      { slot: "B2", name: "Bath & Body Works", short: "Bath & Body", icon: "sparkle", kind: "Beauty", cat: "shops", desc: "Body care, candles and home fragrance in seasonal scents." },
      { slot: "B1", name: "Pure Gold Jewellery", short: "Gold", icon: "gem", kind: "Jewellery", cat: "shops", desc: "18K and 21K gold, diamonds and wedding sets with certified quality." },
      { slot: "L1", name: "Home Essentials", icon: "home", kind: "Home", cat: "shops", desc: "Smart kitchen tools, storage solutions and décor for small spaces." },
      { name: "Lift", icon: "lift", kind: "Lift", cat: "services", at: AT.lift, desc: "Lift to every floor, next to the west escalator." },
      { name: "Escalator", icon: "escalator", kind: "Escalator", cat: "services", at: AT.esc, desc: "Escalators up to 2F and down to the Ground Floor." },
      { name: "Washroom", icon: "washroom", kind: "Washroom", cat: "services", at: AT.washroom, desc: "Washrooms and a baby care room on this level." }
    ]},

    { id: "2F", name: "2nd Floor", prefix: "2F", units: [
      { slot: ["T1", "T2"], name: "Food Court", icon: "food", kind: "Food court", cat: "food", anchor: true, desc: "Over 20 restaurants with a shared seating area for 600 guests: Arabic, Asian, Italian and fast food." },
      { slot: "T3", name: "Shake Shack", icon: "burger", kind: "Burgers", cat: "food", desc: "Burgers, fries and thick milkshakes. Vegetarian options available." },
      { slot: "T4", name: "Tim Hortons", icon: "coffee", kind: "Café", cat: "food", desc: "Fresh coffee, donuts and breakfast sandwiches all day." },
      { slot: "R1", name: "Fresh Juice Bar", short: "Juice Bar", icon: "coffee", kind: "Juice & smoothies", cat: "food", desc: "Fresh-squeezed juices, smoothies and healthy bowls." },
      { slot: "R2", name: "Baskin-Robbins", short: "Baskin", icon: "food", kind: "Ice cream", cat: "food", desc: "31 flavours of ice cream, sundaes and ice cream cakes." },
      { slot: ["L1", "L2"], name: "Kids Play Zone", icon: "ball", kind: "Kids entertainment", cat: "fun", anchor: true, notice: "Grip socks are required for all children inside the play arena (available at reception for $3). One accompanying parent enters free per child ticket.",
desc: "Supervised indoor soft-play adventure center designed for children ages 2 to 10, featuring multi-level padded climbing frames, spiral tube slides, a giant pastel ball pit, toddler sensory zone, and mini obstacle bridges. Trained staff monitor all play zones continuously with secure wrist-band check-in/check-out. Sample entry passes are $12 for 1 hour, $18 for 2 hours, or $25 for an all-day pass—one parent stays free with every child ticket (SAMPLE). Includes a comfortable parent lounge with seating, charging ports, stroller parking, and private birthday party rooms.",
        images: ["assets/services/kids-play/img-1.webp", "assets/services/kids-play/img-2.webp", "assets/services/kids-play/img-3.webp"] },
      { slot: "B1", name: "Mothercare", icon: "ball", kind: "Baby & kids", cat: "shops", desc: "Baby clothes, strollers, car seats and nursery furniture." },
      { slot: "B2", name: "Foot Locker", icon: "shoe", kind: "Footwear", cat: "shops", desc: "Limited edition sneakers and streetwear from top brands." },
      { slot: "B3", name: "Bershka", icon: "hanger", kind: "Fashion", cat: "shops", desc: "Trendy fashion and accessories for young shoppers." },
      { slot: "B4", name: "City Dental Clinic", short: "Dental", icon: "pharmacy", kind: "Clinic", cat: "services", desc: "Check-ups, cleaning and whitening. Walk-ins welcome, appointments preferred." },
      { name: "Lift", icon: "lift", kind: "Lift", cat: "services", at: AT.lift, desc: "Lift to all floors, close to the Kids Play Zone." },
      { name: "Escalator", icon: "escalator", kind: "Escalator", cat: "services", at: AT.esc, desc: "Escalators up to 3F and down to 1F." },
      { name: "Washroom", icon: "washroom", kind: "Washroom", cat: "services", at: AT.washroom, desc: "Washrooms and a baby care room near the food court." },
      { name: "Fire Exit", icon: "exit", kind: "Exit", cat: "exit", at: AT.exit, desc: "Emergency stairs to the Ground Floor." }
    ]},

    { id: "3F", name: "3rd Floor", prefix: "3F", units: [
      { slot: ["T1", "T2", "T3"], name: "Cinema", icon: "cinema", kind: "Cinema", cat: "fun", anchor: true, hrs: [9.5, 29], notice: "Cinema is opened till 05:00 am — to get ticket or entry use the main entry gate from 9:30am to 03:00am.", desc: "8-screen luxury multiplex featuring Standard, IMAX, 4DX motion seats, and a VIP recliner hall with in-seat food & beverage service. Open daily until 5:00 AM (last entry via Main Gate at 3:00 AM). Tickets start at $12 (Standard), $18 (4DX/IMAX), and $30 (VIP)—book online or at the box office. Includes full wheelchair seating, assisted listening devices, and a gourmet concession stand offering popcorn, nachos, burgers, and cold drinks. Nearest lift and escalator are right outside the foyer.", images: ["assets/services/cinema/img-1.webp", "assets/services/cinema/img-2.webp", "assets/services/cinema/img-3.webp"] },
      { slot: "T4", name: "Popcorn & Snacks", short: "Snacks", icon: "food", kind: "Snacks", cat: "food", desc: "Popcorn, nachos, drinks and sweets, right next to the cinema." },
      { slot: "R1", name: "Arcade Zone", icon: "game", kind: "Arcade", cat: "fun", desc: "200+ video games, racing simulators and prize machines." },
      { slot: "R2", name: "Bowling Lanes", short: "Bowling", icon: "ball", kind: "Bowling", cat: "fun", desc: "12 modern lanes with a snack bar. Shoes included." },
      { slot: "B4", name: "VR Zone", icon: "game", kind: "Virtual reality", cat: "fun", desc: "Virtual reality adventures and escape games for groups of up to 6." },
      { slot: "B3", name: "Luna Café", icon: "coffee", kind: "Café", cat: "food", desc: "Specialty coffee, desserts and light meals with a quiet seating area." },
      { slot: "B2", name: "Fitness Studio", icon: "dumbbell", kind: "Gym", cat: "services", desc: "Gym, group classes and personal training. Day passes available." },
      { slot: "B1", name: "Ladies Prayer Room", noWA: true, short: "Prayer Room", icon: "mosque", kind: "Prayer room", cat: "services", desc: "Clean, quiet prayer space with wudu area for women." },
      { name: "Men's Prayer Room", short: "Men's Prayer", noWA: true, icon: "mosque", kind: "Prayer room", cat: "services", at: [73, 74], desc: "Clean, quiet prayer space with wudu area for men, next to the cinema lobby washrooms." },
      { slot: "L1", name: "Beauty Salon", icon: "sparkle", kind: "Salon", cat: "services", desc: "Hair, nails and skincare treatments by appointment or walk-in." },
      { slot: "L2", name: "Co-working Lounge", short: "Co-working", icon: "laptop", kind: "Workspace", cat: "services", desc: "Quiet desks, fast Wi-Fi and meeting pods you can rent by the hour." },
      { name: "Lift", icon: "lift", kind: "Lift", cat: "services", at: AT.lift, desc: "Lift to every floor, near the cinema lobby." },
      { name: "Escalator", icon: "escalator", kind: "Escalator", cat: "services", at: AT.esc, desc: "Escalators down to 2F." },
      { name: "Washroom", icon: "washroom", kind: "Washroom", cat: "services", at: AT.washroom, desc: "Washrooms next to the cinema lobby." },
      { name: "Emergency Exit", short: "Exit", icon: "exit", kind: "Exit", cat: "exit", at: AT.exit, desc: "Emergency stairs and roof-level fire exit." }
    ]}
  ];

  /* ------------------------------------------------------------------
     6. Build step: add ids, numbers, rectangles, extrusion height
     ------------------------------------------------------------------ */
  const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

  function slotRect(slots) {                      /* bounding box of 1+ slots */
    const rs = [].concat(slots).map((s) => SLOTS[s]);
    const x1 = Math.min(...rs.map((r) => r[0]));
    const y1 = Math.min(...rs.map((r) => r[1]));
    const x2 = Math.max(...rs.map((r) => r[0] + r[2]));
    const y2 = Math.max(...rs.map((r) => r[1] + r[3]));
    return [r1(x1), r1(y1), r1(x2 - x1), r1(y2 - y1)];
  }

  /* Reusable: other facilities (data/gym-data.js) call AreaMap.engine.build().
     opts.fillVacant = false hides "Coming soon" blocks for unused slots.      */
  function buildFloors(floors, opts) {
    const fillVacant = !opts || opts.fillVacant !== false;
    floors.forEach((floor) => {
      const used = new Set();
      let svc = 0;
      floor.units.forEach((u) => {
        u.floorId = floor.id;
        u.id = floor.id.toLowerCase() + "-" + slug(u.name);
        u.short = u.short || u.name;
        u.isFacility = !u.slot;
        if (u.isFacility) {
          u.no = floor.prefix + "-S" + (++svc);
          u.center = u.at;
          u.rect = null;
          u.h = 0;
        } else {
          const slots = [].concat(u.slot);
          slots.forEach((s) => used.add(s));
          u.rect = slotRect(slots);
          u.center = [r1(u.rect[0] + u.rect[2] / 2), r1(u.rect[1] + u.rect[3] / 2)];
          u.no = floor.prefix + "-" + String(Math.min(...slots.map((s) => SLOT_ORDER.indexOf(s))) + 1).padStart(2, "0");
          u.h = u.anchor ? 36 : 24;
        }
      });
      /* slots nobody rents: drawn as low "Coming soon" blocks */
      floor.vacant = fillVacant ? Object.keys(SLOTS).filter((s) => !used.has(s)).map((s) => ({ slot: s, rect: SLOTS[s] })) : [];
    });
    return floors;
  }
  buildFloors(FLOORS);

  /* ------------------------------------------------------------------
     7. Public data + helpers
     ------------------------------------------------------------------ */
  /* helpers(floors) gives getFloor/allUnits/getUnit for any facility */
  function helpers(floors) {
    const getFloor = (id) => floors.find((f) => f.id === id);
    const allUnits = () => floors.reduce((list, f) => list.concat(f.units), []);
    const getUnit = (id) => allUnits().find((u) => u.id === id);
    return { getFloor, allUnits, getUnit };
  }
  const { getFloor, allUnits, getUnit } = helpers(FLOORS);

  /* 14 -> "2:00 PM", 24 -> "12:00 AM", 25.5 -> "1:30 AM", 9.5 -> "9:30 AM" */
  function fmtClock(h) {
    h = h % 24;
    let hh = Math.floor(h), mm = Math.round((h - hh) * 60);
    if (mm === 60) { hh = (hh + 1) % 24; mm = 0; }
    return (hh % 12 || 12) + ":" + String(mm).padStart(2, "0") + " " + (hh >= 12 ? "PM" : "AM");
  }

  /* ------------------------------------------------------------------
     Opening hours engine (shared by every facility)
     The facility may have a `schedule`:  { open: 9.5, close: 24, days: { 0: 26, 6: 26 } }
       open / close = normal hours; days = closing hour for given weekdays
       (0 = Sunday ... 6 = Saturday). A close above 24 runs into the next
       morning (26 = 2 AM), so Saturday 1 AM still counts as Friday night.
     A unit's own `hrs` beats the schedule; `always` / exits are never closed;
     a unit with no hrs and no facility schedule is open 24 hours.
     ------------------------------------------------------------------ */
  const sched = () => (AreaMap.data && AreaMap.data.schedule) || null;
  function spanFor(u, day) {                      /* [open, close] for that weekday, or null = open 24 hours */
    if (u.always || u.cat === "exit") return null;
    if (u.hrs) return u.hrs;
    const sc = sched();
    if (!sc) return null;
    return [sc.open, sc.days && sc.days[day] != null ? sc.days[day] : sc.close];
  }
  const hasHours = (u) => !!spanFor(u, 1);
  const hoursNow = (now) => now.getHours() + now.getMinutes() / 60;
  const fmtHours = (u, now) => {
    const sp = spanFor(u, (now || AreaMap.now()).getDay());
    return sp ? fmtClock(sp[0]) + " – " + fmtClock(sp[1]) : "Open 24 hours";
  };
  /* "Sat & Sun until 2:00 AM": only when the weekend differs from weekdays */
  function hoursNote(u) {
    const sc = sched();
    if (u.hrs || !hasHours(u) || !sc || !sc.days) return "";
    const diff = Object.keys(sc.days).filter((d) => sc.days[d] !== sc.close);
    if (!diff.length) return "";
    const names = diff.map(Number).sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d]);
    return names.join(" & ") + ": open until " + fmtClock(sc.days[diff[0]]);
  }

  /* Live open / closed from the visitor's clock (AreaMap.now(), which a test can override) */
  function statusOf(u, now) {
    now = now || AreaMap.now();
    const day = now.getDay(), t = hoursNow(now);
    const today = spanFor(u, day);
    if (!today) return { open: true, label: "Open now", detail: "Open 24 hours" };
    const yest = spanFor(u, (day + 6) % 7);
    const spill = yest && yest[1] > 24 ? yest[1] - 24 : 0;            /* yesterday's late night still running */
    let closeAt = null;
    if (t < spill) closeAt = spill;
    else if (t >= today[0] && t < today[1]) closeAt = today[1];
    if (closeAt == null) {
      const next = t < today[0] ? today[0] : (spanFor(u, (day + 1) % 7) || today)[0];
      return { open: false, label: "Closed", detail: (t < today[0] ? "Opens at " : "Opens tomorrow at ") + fmtClock(next) };
    }
    const left = Math.round((closeAt - t) * 60);
    return { open: true, label: "Open now", detail: left <= 60 ? "Closing in " + left + " min" : "Closes at " + fmtClock(closeAt) };
  }

  /* Clock for opening hours. Normally the real time. To TEST other times:
       AreaMap.setNow("2026-12-12T23:30")   or   ?now=2026-12-12T23:30  or  ?now=sat-23:30
       AreaMap.setNow(null)                 back to the real clock           */
  let clockOverride = null;
  const DAYS = { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 };
  function parseNow(v) {
    if (v == null || v === "") return null;
    if (v instanceof Date) return v;
    const m = String(v).trim().toLowerCase().match(/^([a-z]{3})[a-z]*[-\s]+(\d{1,2}):(\d{2})$/);
    if (m && DAYS[m[1]] != null) {                                    /* "sat-23:30" = that weekday this week */
      const d = new Date(); d.setDate(d.getDate() + ((DAYS[m[1]] - d.getDay() + 7) % 7)); d.setHours(+m[2], +m[3], 0, 0); return d;
    }
    const d = new Date(v);
    return isNaN(d) ? null : d;
  }
  AreaMap.now = () => (clockOverride ? new Date(clockOverride.getTime() + (Date.now() - clockOverride._set)) : new Date());
  AreaMap.setNow = (v) => {
    const d = parseNow(v);
    if (d) { clockOverride = new Date(d.getTime()); clockOverride._set = Date.now(); } else clockOverride = null;
    AreaMap.bus.emit("clock:changed", { now: AreaMap.now(), override: !!clockOverride });
  };
  try { const q = new URLSearchParams(location.search).get("now"); if (q) AreaMap.setNow(q); } catch (e) { /* no URL: real clock */ }

  /* WhatsApp inquiry only for commercial places: shops, restaurants, services.
     Not for washrooms, lifts, escalators, exits, parking, security, prayer rooms ... */
  const canWhatsApp = (u) => !u.isFacility && !u.noWA && u.cat !== "exit";
  /* SAMPLE contact: the one place shops get a number. A unit's own `wa` (digits with country code) wins; otherwise a clearly fake
     sample number (+966 50 000 0xxx) is derived from the unit id. Facilities (washrooms, prayer rooms, exits, parking, lifts...) get none. */
  AreaMap.contactOf = (u) => {
    if (!u || !canWhatsApp(u)) return null;
    let h = 0; for (let i = 0; i < u.id.length; i++) h = (h * 31 + u.id.charCodeAt(i)) % 997;
    const d = u.wa || ("966500000" + String(h + 1).padStart(3, "0"));
    return { digits: d, pretty: "+" + d.slice(0, 3) + " " + d.slice(3, 5) + " " + d.slice(5, 8) + " " + d.slice(8), sample: !u.wa };
  };

  const MALL = {
    id: "mall",
    built: true,                           /* already built by the engine below */
    name: "City Center Mall",
    defaultFloor: "GF",
    /* Wording + knowledge for the AI assistant (js/ai-mock.js) */
    ai: {
      noun: "mall",
      place: "the mall",
      suggest: ["Where is Nike?", "Nearest washroom", "I am hungry", "What is on 2F?"],
      help: "I can help you find any shop or facility, tell you which floor it is on, check opening hours, show what's on each floor, and point out things like washrooms, prayer rooms, Wi-Fi spots or baby care rooms. Just ask the way you would ask a friend.",
      hoursAlways: "Only the exits, the Security Office and the parking zones are open around the clock.",
      ties: {
        code: ["Co-working Lounge", "If you need a quiet place to work on it, the {name} is {where}."],
        cook: ["Food Court", "If you'd rather eat out, the {name} {where} has over 20 restaurants."],
        money: ["Money Exchange", "For currency exchange, the {name} is {where}."],
        study: ["Jarir Bookstore", "If you need supplies, {name} has books and stationery {where}."],
        health: ["Al Noor Pharmacy", "If you just need something over the counter, there's a pharmacy {where}."],
        fun: ["Cinema", "If you fancy a night out, the {name} is {where}."]
      },
      synonyms: {},
      via: "the lift or the escalators by the atrium",
      viaShort: "either by the lift or the escalators",
      centre: "the central atrium",
      safetyDesk: "Security Office",
      intent: ""
    },
    /* Demo number for the WhatsApp button. Give a unit its own `wa` field
       (digits only, with country code) to override it. */
    whatsappDemo: "966500000000",
    /* Mall hours: 9:30 AM to midnight; Saturday and Sunday until 2:00 AM (26 = 2 AM the next morning).
       Every unit follows this unless it has its own hrs / always. Change it here. */
    schedule: { open: 9.5, close: 24, days: { 6: 26, 0: 26 } },
    /* Real-location settings used by js/sensors.js.
       lat/lng/radiusM describe the facility boundary (a circle). The numbers
       below are PLACEHOLDERS (central Riyadh): replace them with your site.
       floorHeightM = average height between two floors in metres.
       bounds = the floor plan as a real-world rectangle centred on lat/lng
       (used for the live "You are here" dot): widthM = left to right,
       heightM = top to bottom, rotationDeg = which compass direction the TOP
       of the plan faces (0 = north, 90 = east). Keep it inside the circle.
       PLACEHOLDER size: measure your building and replace.                */
    geo: {
      lat: 24.7136, lng: 46.6753, radiusM: 150, maxAccuracyM: 100, floorHeightM: 4.5,
      bounds: { widthM: 130, heightM: 260, rotationDeg: 0 }
    },
    /* 3D luxury exterior (js/scene-3d.js). Leave this out and the facility
       opens straight on the floor plan (the gym does that).                */
    exterior: { style: "luxury", model: "assets/grand-nexus.glb" },
    categories: CATEGORIES,
    layout: LAYOUT,
    slots: SLOTS,
    floors: FLOORS,
    getFloor, getUnit, allUnits, statusOf, fmtHours, fmtClock, spanFor, hasHours, hoursNote, canWhatsApp
  };

  /* Facility registry + shared engine (used by data/gym-data.js and
     js/facility-loader.js). The loader decides which facility is active and
     sets AreaMap.data before any other module reads it.                    */
  AreaMap.facilities = AreaMap.facilities || {};
  AreaMap.facilities.mall = MALL;
  AreaMap.data = MALL;                      /* default facility (?facility=mall) */
  AreaMap.engine = {
    icons: ICONS, slots: SLOTS, slotOrder: SLOT_ORDER, at: AT,
    layout: LAYOUT, categories: CATEGORIES,
    build: buildFloors, helpers, statusOf, fmtHours, fmtClock, spanFor, hasHours, hoursNote, canWhatsApp
  };
})(window);
