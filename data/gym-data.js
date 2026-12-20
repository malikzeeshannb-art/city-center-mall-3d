/* ==========================================================================
   data/gym-data.js
   Sample second facility: "IronPulse Fitness Club" (2 floors).
   This file is only CONFIG. It has no build logic: js/facility-loader.js
   turns it into a working facility when you open index.html?facility=gym.

   Copy this file to start a new client (hospital, parking, office ...):
   1. change id / name / geo / floors / ai
   2. register it:  AreaMap.facilities.<id> = { ... }
   3. add one <script> line for it in index.html (before facility-loader.js)
   Open  index.html?facility=<id>

   Slots, facility spots and icons come from the shared engine
   (AreaMap.engine): slots T1-T4 / R1-R2 / B1-B4 / L1-L2, spots lift, liftB,
   pickup, washroom, exit, esc. Use a spot name as a string:  at: "lift".
   ========================================================================== */
(function (global) {
  "use strict";
  const AM = (global.AreaMap = global.AreaMap || {});
  AM.facilities = AM.facilities || {};

  AM.facilities.gym = {
    id: "gym",
    name: "IronPulse Fitness Club",
    defaultFloor: "GF",
    whatsappDemo: "966500000000",           /* placeholder: replace with the club's number */
    showVacant: false,                       /* a gym has no "Coming soon" units */
    themeColor: "#ffffff",

    /* PLACEHOLDER coordinates (north Riyadh): replace with the real site.
       A gym is small, so the boundary radius is small too. */
    /* bounds = floor plan as a real-world rectangle (metres) centred on lat/lng;
       rotationDeg = compass direction the TOP of the plan faces (0 = north). */
    geo: {
      lat: 24.7743, lng: 46.7386, radiusM: 70, maxAccuracyM: 60, floorHeightM: 4.2,
      bounds: { widthM: 40, heightM: 60, rotationDeg: 0 }
    },

    /* extra icons this facility needs (24x24 stroke paths) */
    icons: {
      heart: "M12 21s-8-5.2-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 5.8-8 11-8 11z",
      shower: "M4 21V7a3 3 0 0 1 3-3h2 M9 6h8a4 4 0 0 1-4 4H9z M10 13v1 M13 13v2 M16 13v1 M11.5 17v1 M14.5 18v1",
      locker: "M5 3h14v18H5z M12 3v18 M9 8h.01 M15 8h.01 M9 15h.01 M15 15h.01",
      mat: "M3 8h15a3 3 0 0 1 0 6H3z M3 8v6 M18 14v3a2 2 0 0 0 2 2",
      glove: "M6 11V7a2 2 0 0 1 4 0 M10 7a2 2 0 0 1 4 0v1 M14 8a2 2 0 0 1 4 0v6a6 6 0 0 1-6 6h-1a5 5 0 0 1-5-5v-4z"
    },

    /* filter chips. "fun" is the orange colour, so it is used for training zones */
    categories: [
      { id: "all", label: "All" },
      { id: "fun", label: "Training" },
      { id: "food", label: "Juice bar" },
      { id: "services", label: "Services" },
      { id: "shops", label: "Pro shop" },
      { id: "exit", label: "Exits" }
    ],

    floors: [
      { id: "GF", name: "Ground Floor", prefix: "G", units: [
        { slot: "T1", name: "Reception", icon: "info", kind: "Reception", cat: "services", hrs: [5, 24], desc: "Check in, join or renew a membership, book a trial session and ask anything about the club." },
        { slot: ["T2", "T3"], name: "Cardio Zone", icon: "heart", kind: "Cardio", cat: "fun", anchor: true, hrs: [5, 24], desc: "40 treadmills, bikes, rowers and cross-trainers with personal screens. Wipe your machine after use." },
        { slot: "T4", name: "Juice Bar", icon: "coffee", kind: "Juice & shakes", cat: "food", hrs: [7, 23], desc: "Fresh juice, protein shakes, smoothies and healthy snacks. Free Wi-Fi and comfortable seating." },
        { slot: ["R1", "R2"], name: "Free Weights Zone", short: "Free Weights", icon: "dumbbell", kind: "Strength", cat: "fun", anchor: true, hrs: [5, 24], desc: "Dumbbells up to 60 kg, barbells, benches and 6 squat racks. Please re-rack your weights." },
        { slot: "B4", name: "Pro Shop", icon: "bag", kind: "Gym gear", cat: "shops", hrs: [9, 22], desc: "IronPulse apparel, gloves, belts, shakers and supplements." },
        { slot: "B3", name: "Men's Locker Room", short: "Men's", icon: "locker", kind: "Locker room", cat: "services", hrs: [5, 24], desc: "Day lockers, benches and hair dryers. Bring your own padlock or rent one at reception." },
        { slot: "B2", name: "Women's Locker Room", short: "Women's", icon: "locker", kind: "Locker room", cat: "services", hrs: [5, 24], desc: "Private changing cabins, day lockers and hair dryers." },
        { slot: "B1", name: "Showers & Towels", short: "Showers", icon: "shower", kind: "Showers", cat: "services", hrs: [5, 24], desc: "Private shower cabins with free towels. Towel drop-off bins are by the exit." },
        { slot: ["L1", "L2"], name: "Functional Training", short: "Functional", icon: "dumbbell", kind: "Functional training", cat: "fun", anchor: true, hrs: [5, 24], desc: "Open turf area with sleds, kettlebells, battle ropes and a rig for circuit training." },
        { name: "Lift", icon: "lift", kind: "Lift", cat: "services", at: "lift", desc: "Step-free lift to the 1st Floor." },
        { name: "Stairs", icon: "escalator", kind: "Stairs", cat: "services", at: "esc", desc: "Main stairs to the 1st Floor, beside the training floor." },
        { name: "Washroom", icon: "washroom", kind: "Washroom", cat: "services", at: "washroom", desc: "Washrooms near reception, including an accessible one." },
        { name: "Main Entrance", icon: "exit", kind: "Exit", cat: "exit", at: "exit", desc: "Main entrance and exit with the member check-in gates." }
      ]},

      { id: "1F", name: "1st Floor", prefix: "1F", units: [
        { slot: ["T1", "T2"], name: "Group Class Studio", short: "Class Studio", icon: "mat", kind: "Group classes", cat: "fun", anchor: true, hrs: [6, 22], desc: "HIIT, Zumba, bootcamp and body-pump classes all day. Book your spot in the app." },
        { slot: "T3", name: "Yoga Room", icon: "mat", kind: "Yoga & pilates", cat: "fun", hrs: [6, 22], desc: "Calm studio for yoga and pilates. Mats and blocks are provided." },
        { slot: "T4", name: "Spin Studio", icon: "bolt", kind: "Indoor cycling", cat: "fun", hrs: [6, 22], desc: "30 bikes, music and live coaching. Classes run every hour." },
        { slot: "R1", name: "Boxing Ring", icon: "glove", kind: "Boxing & MMA", cat: "fun", hrs: [8, 23], desc: "Ring, heavy bags and a coach for boxing and MMA basics. Gloves can be rented." },
        { slot: "R2", name: "Personal Training Studio", short: "PT Studio", icon: "dumbbell", kind: "Personal training", cat: "fun", hrs: [6, 22], desc: "One-to-one coaching with your own trainer. Ask at reception for a free first session." },
        { slot: "B4", name: "Physio & Recovery", icon: "pharmacy", kind: "Physio", cat: "services", hrs: [9, 21], desc: "Physiotherapy, sports massage and foam-rolling area for sore muscles." },
        { slot: "B3", name: "Sauna & Steam", icon: "shower", kind: "Sauna", cat: "services", hrs: [8, 23], desc: "Separate sauna and steam rooms. Shower first and bring a towel." },
        { slot: "B2", name: "Body Scan & Nutrition", short: "Body Scan", icon: "heart", kind: "Health check", cat: "services", hrs: [10, 21], desc: "Body composition scan and meal-plan advice from a certified nutritionist." },
        { slot: "B1", name: "Members Lounge", icon: "laptop", kind: "Lounge", cat: "services", hrs: [6, 24], desc: "Quiet seating, fast Wi-Fi and phone charging for members." },
        { slot: ["L1", "L2"], name: "Mobility & Stretch Area", short: "Stretch Area", icon: "mat", kind: "Stretching", cat: "fun", anchor: true, hrs: [5, 24], desc: "Open mats, rollers and bands for warm-ups and cool-downs." },
        { name: "Lift", icon: "lift", kind: "Lift", cat: "services", at: "lift", desc: "Step-free lift back to the Ground Floor." },
        { name: "Stairs", icon: "escalator", kind: "Stairs", cat: "services", at: "esc", desc: "Main stairs down to the Ground Floor." },
        { name: "First Aid & AED", short: "First Aid", icon: "shield", kind: "First aid", cat: "services", at: "pickup", desc: "First-aid kit and defibrillator. Staff are trained to help right away." },
        { name: "Washroom", icon: "washroom", kind: "Washroom", cat: "services", at: "washroom", desc: "Washrooms on this level, next to the group studio." },
        { name: "Emergency Exit", short: "Exit", icon: "exit", kind: "Exit", cat: "exit", at: "exit", desc: "Emergency stairs to the Ground Floor and the street." }
      ]}
    ],

    /* Wording + knowledge for the AI assistant (js/ai-mock.js) */
    ai: {
      noun: "gym",
      lateFrom: 24,                          /* "open late" = closes at midnight or later */
      place: "the gym",
      suggest: ["Where are the free weights?", "Nearest washroom", "Where can I get a juice?", "What is on 1F?"],
      help: "I can help you find any training zone, locker room or facility, tell you which floor it is on, check opening hours, show what's on each floor, and point out things like showers, the sauna, Wi-Fi or the juice bar. Just ask the way you would ask a friend.",
      hoursAlways: "Cardio, free weights, functional training and the locker rooms are open from the early morning until midnight.",
      via: "the lift or the stairs",
      viaShort: "either by the lift or the stairs",
      centre: "the open training floor",
      safetyDesk: "Reception",
      intent: "train|workout|exercise|class|classes|locker|shower|membership|join",
      synonyms: {
        dumbbell: ["weights", "weight", "dumbbell", "dumbbells", "barbell", "strength", "lifting", "squat", "bench", "functional", "crossfit", "pt", "personal trainer", "trainer", "coach"],
        heart: ["cardio", "treadmill", "running", "bike", "cycling", "rowing", "rower", "body scan", "nutrition", "nutritionist", "diet plan"],
        locker: ["locker", "lockers", "changing room", "changing rooms", "store my bag", "lock"],
        shower: ["shower", "showers", "sauna", "steam", "towel", "towels"],
        mat: ["yoga", "stretch", "stretching", "pilates", "class", "classes", "mobility", "zumba", "hiit", "warm up", "cool down"],
        glove: ["boxing", "punching bag", "mma", "fight"],
        pharmacy: ["physio", "physiotherapy", "massage", "recovery", "injury", "sore", "pain"],
        info: ["reception", "front desk", "membership", "sign up", "join", "check in", "trial"],
        bolt: ["spin", "spinning", "indoor cycling"],
        bag: ["pro shop", "gloves", "supplements", "gear", "shaker", "apparel"],
        laptop: ["lounge", "members lounge", "charge", "charging my phone"]
      },
      ties: {
        cook: ["Juice Bar", "If you want something healthy instead, the {name} is {where}."],
        health: ["Physio & Recovery", "If it's a training niggle, the {name} is {where}."],
        study: ["Members Lounge", "If you need somewhere quiet to sit, the {name} is {where}."],
        code: ["Members Lounge", "If you need a quiet spot with Wi-Fi, the {name} is {where}."]
      }
    }
  };
})(window);
