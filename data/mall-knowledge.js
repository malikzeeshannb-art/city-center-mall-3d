/* ==========================================================================
   data/mall-knowledge.js
   What the assistant KNOWS about City Center Mall beyond the unit list:
   spelling fixes, nicknames, mall-wide topics (hours, parking, prayer, lost
   items ...) and a few facts per kind of shop or service.

   IMPORTANT: this is SAMPLE CONTENT for the demo mall. The fees (USD), rules,
   quantities and times below are DEMO VALUES written so the assistant can answer
   concretely and consistently. They are NOT real. Replace every figure with
   the real mall's facts before you go live. (Phone numbers are still not
   invented: the assistant points to the Security Office instead.)
   Search this file for "SAMPLE" to find them quickly. Each unit/topic is one place to edit.

   Loaded after mall-data.js. Everything hangs on AreaMap.facilities.mall.ai.kb
   (the assistant reads it as AreaMap.data.ai.kb).

   kb.typos     misspelling -> correct word          ("walet" -> "valet")
   kb.aliases   unit name  -> other names people use ("gents prayer")
   kb.units     unit name  -> { tier, policy, access, menu, tips, faq: [{re, a}] }
   kb.kinds     unit kind  -> same fields, used when the unit has none
   kb.topics    mall-wide questions: { id, re, units: [names], a(ctx) }
                ctx.where(name) -> "**Name**, on the 2nd Floor (unit 2F-01)"
                ctx.hours()     -> the mall hours sentence
   ========================================================================== */
(function () {
  "use strict";
  const MALL = window.AreaMap.facilities.mall;

  const kb = {
    /* ---------------- spelling ---------------- */
    typos: {
      washrom: "washroom", washroon: "washroom", washrooom: "washroom", wahsroom: "washroom", washrm: "washroom", wasroom: "washroom",
      toliet: "toilet", tolet: "toilet", toilit: "toilet", toilete: "toilet", restrom: "restroom", resroom: "restroom", bathrom: "bathroom", batroom: "bathroom",
      cinma: "cinema", cinemma: "cinema", cenima: "cinema", cenema: "cinema", sinema: "cinema", cinima: "cinema", cineme: "cinema", movei: "movie", moive: "movie", movis: "movies",
      opning: "opening", openning: "opening", oppening: "opening", openin: "opening", opeing: "opening", oepn: "open", opn: "open", opne: "open",
      closeing: "closing", closin: "closing", clsing: "closing", cloes: "close", colse: "close", clos: "close",
      timimg: "timing", timeing: "timing", timmings: "timings", timngs: "timings", timigs: "timings", timming: "timing", hourz: "hours", hrs: "hours", hurs: "hours",
      walet: "valet", vallet: "valet", valat: "valet", valit: "valet", vellet: "valet", valett: "valet", valat: "valet",
      jents: "gents", jent: "gents", gentz: "gents", gentes: "gents", jants: "gents", gnts: "gents", mans: "mens", menz: "mens",
      ladys: "ladies", ladeis: "ladies", laidies: "ladies", ladise: "ladies", womens: "ladies", womans: "ladies", femail: "female",
      prayr: "prayer", preyer: "prayer", prayar: "prayer", praer: "prayer", prair: "prayer", namaaz: "namaz", nmaz: "namaz", masjed: "mosque", mosk: "mosque", moqsue: "mosque", musala: "musalla",
      wuzu: "wudu", wozu: "wudu", wadu: "wudu", ablution: "wudu", wazu: "wudu",
      parkin: "parking", parkng: "parking", parkin: "parking", pakring: "parking", paking: "parking", prking: "parking",
      pharmcy: "pharmacy", farmacy: "pharmacy", pharmasy: "pharmacy", phramacy: "pharmacy", pharmacey: "pharmacy", farmasy: "pharmacy",
      resturant: "restaurant", restaraunt: "restaurant", restuarant: "restaurant", restarant: "restaurant", resteraunt: "restaurant", restorant: "restaurant",
      lifft: "lift", elavator: "elevator", elevater: "elevator", elevetor: "elevator", escalater: "escalator", escelator: "escalator", escaletor: "escalator", escalatr: "escalator", eskalator: "escalator",
      exsit: "exit", exitt: "exit", eixt: "exit", enterance: "entrance", entrence: "entrance",
      securty: "security", secuirty: "security", sekurity: "security", secrity: "security",
      loost: "lost", lsot: "lost", fond: "found", foud: "found", misplaed: "misplaced", forgoten: "forgotten", forgot: "forgot",
      wifii: "wifi", wi: "wi", wify: "wifi", wyfi: "wifi", internat: "internet",
      naik: "nike", nikee: "nike", nkie: "nike", adiddas: "adidas", addidas: "adidas", adidass: "adidas", adids: "adidas", adadas: "adidas",
      zarra: "zara", zaara: "zara", sefora: "sephora", sephra: "sephora", sepora: "sephora", seophora: "sephora",
      starbuks: "starbucks", starbcks: "starbucks", strabucks: "starbucks", starbuck: "starbucks", starbux: "starbucks",
      pandorra: "pandora", pndora: "pandora", pandoura: "pandora", michel: "michael", micheal: "michael", cors: "kors", korse: "kors", kores: "kors",
      aple: "apple", appel: "apple", appl: "apple", sumsung: "samsung", samsang: "samsung", samsug: "samsung",
      pharmacist: "pharmacist", chemest: "chemist", dentst: "dentist", dentel: "dental",
      bowlin: "bowling", boweling: "bowling", arcad: "arcade", arkade: "arcade", plasyground: "playground",
      babycare: "baby care", diper: "diaper", dipers: "diaper", nappies: "nappy",
      resturants: "restaurants", foodcourt: "food court", fooc: "food", fod: "food", cofee: "coffee", coffe: "coffee", cofe: "coffee", cafee: "cafe",
      atm: "atm", machin: "machine", withdrw: "withdraw", exchnge: "exchange", exhange: "exchange",
      wheelchiar: "wheelchair", wheelchar: "wheelchair", wheelcair: "wheelchair", strollar: "stroller", pram: "stroller",
      directon: "direction", directons: "directions", diretions: "directions", wher: "where", wheres: "where is", whre: "where", wat: "what", wht: "what", tym: "time", tmrw: "tomorrow", tomorow: "tomorrow",
      satarday: "saturday", saterday: "saturday", sturday: "saturday", suday: "sunday", sundey: "sunday", weekand: "weekend", weekned: "weekend", wekend: "weekend",
      midnite: "midnight", midnigth: "midnight", mid: "mid"
    },

    /* ---------------- other names for places ---------------- */
    aliases: {
      "Men's Prayer Room": ["gents prayer", "gents prayer room", "mens prayer", "mens prayer room", "men prayer", "male prayer", "musalla men", "gents musalla", "prayer room for men", "prayer room for gents", "men's prayer"],
      "Ladies Prayer Room": ["ladies prayer", "ladies prayer room", "women prayer", "womens prayer", "female prayer", "prayer room for women", "prayer room for ladies", "ladies musalla", "prayer room women"],
      "Mosque": ["mosque", "masjid", "main prayer hall", "prayer hall", "jamaat", "jummah", "friday prayer", "jumuah"],
      "Valet Service": ["valet", "valet parking", "car valet", "park my car for me", "valet service"],
      "Lost & Found": ["lost and found", "lost found", "lost n found", "lost property", "lost items", "found items"],
      "Security Office": ["security", "security desk", "first aid", "help desk", "information desk", "customer service", "police"],
      "Food Court": ["food court", "food hall", "restaurants area", "dining area", "eating area"],
      "Kids Play Zone": ["kids play", "play zone", "play area", "playground", "kids zone", "soft play", "ball pit", "kids area"],
      "Money Exchange": ["exchange", "money changer", "currency exchange", "atm", "cash machine", "cash point", "bank"],
      "EV Charging": ["ev charging", "electric car charging", "charging station", "tesla charger", "ev charger"],
      "Car Wash": ["car wash", "wash my car", "car cleaning"],
      "Tyre & Battery": ["tyre", "tire", "battery", "jump start", "flat tyre", "flat tire", "car battery"],
      "Apple Store": ["apple", "iphone shop", "mac shop", "genius bar"],
      "H&M": ["h and m", "hm", "h m", "hnm"],
      "Michael Kors": ["mk", "kors", "michael cors"],
      "Fresh Hypermarket": ["hypermarket", "supermarket", "grocery", "groceries"],
      "Co-working Lounge": ["coworking", "co working", "work space", "workspace", "meeting pods"],
      "Fitness Studio": ["gym", "fitness", "workout", "personal trainer"],
      "Cinema": ["cinema", "movies", "movie theatre", "movie theater", "film", "vox", "box office", "4dx"],
      "Starbucks": ["starbucks", "sbux"],
      "Al Noor Pharmacy": ["pharmacy", "chemist", "medicine shop", "drug store"],
      "City Dental Clinic": ["dentist", "dental", "teeth", "tooth"],
      "Optical Center": ["optical", "eye test", "glasses shop", "spectacles"],
      "Tailor & Dry Clean": ["tailor", "dry clean", "dry cleaning", "alterations", "laundry"],
      "Mobile Repair": ["phone repair", "screen repair", "mobile repair"],
      "Mothercare": ["baby shop", "baby store", "stroller shop"],
      "Main Exit": ["main entrance", "main gate", "main door", "front door", "main entry", "entry gate"]
    },

    /* ---------------- facts per unit (by name) ---------------- */
    units: {
      "Cinema": {
        tier: "SAMPLE: Standard $9.50, 4DX $15, VIP recliner $19. Tuesday is half price on standard.",
        policy: "Age ratings are shown at the box office and on each ticket; under-rated children are not admitted. Arrive 15 minutes before the show. Outside food is not allowed. Tickets can be changed up to 2 hours before the show (SAMPLE).",
        menu: "Popcorn, nachos and drinks are at Popcorn & Snacks next to the cinema entrance.",
        access: "Step-free by lift to the 3rd Floor; every hall has wheelchair spaces and companion seats. Tell the box office when you buy the ticket.",
        tips: "After midnight, tickets and entry are only through the main entry gate (9:30 AM to 3:00 AM). Then take the lift up.",
        faq: [
          { re: /\b(gate|entry|enter|entrance|ticket|tickets|box office|after midnight|late|night|midnight)\b/, a: "Cinema is open until 5:00 AM, but to get a ticket or enter, use the main entry gate between 9:30 AM and 3:00 AM." },
          { re: /\b(vip|4dx|screen|screens|hall|halls)\b/, a: "The cinema has 8 screens including a VIP hall and a 4DX hall." }
        ]
      },
      "Food Court": {
        tier: "SAMPLE: Most meals $6.50 to $16 per person; each restaurant sets its own prices.",
        policy: "Seating is shared: take any free table, there is no booking.",
        menu: "Over 20 restaurants: Arabic, Asian, Italian, Indian and more. All food on the floor is halal (SAMPLE); vegetarian dishes are marked on each menu board.",
        access: "Reached by lift or escalator; there is room for wheelchairs and baby chairs between the tables.",
        tips: "It gets busiest around lunch (12-2 PM) and from 7-9 PM, especially at weekends.",
        faq: [{ re: /\b(seat|seats|seating|tables?|sit)\b/, a: "There is shared seating for about 600 guests." }]
      },
      "Valet Service": {
        tier: "SAMPLE: $6.50 per visit, paid at the valet counter when you collect the car. No tip needed.",
        policy: "SAMPLE: Drop the car at the main entrance and collect it at the counter in Basement 2 (about 5 minutes). The counter works 10:00 AM to 1:00 AM, last drop-off 30 minutes before it closes. Keep your valet ticket: you need it, with ID, to get the car back. Take your valuables with you.",
        access: "Reached by the lifts down to Basement 2.",
        tips: "Valet only looks after your CAR. For a lost phone, wallet or bag, go to Lost & Found, not Valet.",
        faq: [{ re: /\b(lost|phone|wallet|bag|forgot|left)\b/, a: "Valet only handles cars. For anything you lost or left behind, Lost & Found is the right place." }]
      },
      "Lost & Found": {
        tier: "Free service.",
        policy: "SAMPLE: Open during mall hours. Found items are logged and kept for 30 days. Describe the item (colour, brand, where you lost it) and show your ID to collect it. Phones, wallets and documents are kept in the safe. After 30 days unclaimed items are handed to the authorities.",
        access: "Reached by the lifts down to Basement 2.",
        tips: "If you lost it inside a shop or restaurant, also ask that shop's staff first: staff often hand items over quickly.",
        faq: []
      },
      "Security Office": {
        tier: "Free service.",
        policy: "SAMPLE: Open 24 hours. Report anything unsafe, a lost child, or a medical problem here at once; first aid is available.",
        access: "Reached by the lifts down to Basement 2. In an emergency, any staff member can call them for you.",
        faq: [{ re: /\b(first aid|doctor|injur|hurt|faint|medical|ambulance)\b/, a: "The Security Office has first aid and can call an ambulance." }]
      },
      "Mosque": {
        policy: "Open for all five daily prayers. There is a wudu (ablution) area at the hall. Prayer times follow the local timetable. The wudu area is open whenever the mall is.",
        access: "Reached by lift or escalator to the 1st Floor; the wudu area is at the hall.",
        tips: "For a quieter men's prayer space on the 3rd Floor, see the Men's Prayer Room by the cinema lobby."
      },
      "Ladies Prayer Room": {
        policy: "Women only. There is a wudu (ablution) area inside. Prayer times follow the local timetable.",
        access: "Reached by lift to the 3rd Floor, next to the Fitness Studio.",
        tips: "Men's prayer: the Men's Prayer Room on the same floor, or the Mosque on the 1st Floor."
      },
      "Men's Prayer Room": {
        policy: "Men only. There is a wudu (ablution) area. Prayer times follow the local timetable.",
        access: "Reached by lift to the 3rd Floor, next to the cinema lobby washrooms.",
        tips: "For the big prayer hall, the Mosque is on the 1st Floor."
      },
      "EV Charging": { tier: "SAMPLE: $0.40 per kWh for fast chargers (about 30 to 40 minutes for 80%). Idle fee of $2.50 per hour after charging ends.", policy: "SAMPLE: 8 fast chargers (CCS and Type 2). Tap a bank card or use the charger app to start. Move the car within 15 minutes of finishing so others can charge.", access: "Basement 2, next to the car services." },
      "Car Wash": { tier: "SAMPLE: Exterior wash $8, hand wash with interior vacuum $16, full detail $40.", policy: "SAMPLE: Leave your keys at the counter and get a ticket. A wash takes 30 to 45 minutes, a full detail 2 hours. Open 10:00 AM to 11:00 PM.", access: "Basement 2." },
      "Tyre & Battery": { tier: "SAMPLE: Tyre pressure check and battery test are free. Jump-start $11, puncture repair $6.50, new battery from $75 fitted.", policy: "SAMPLE: Walk-ins welcome, no booking. Open 10:00 AM to 10:00 PM.", access: "Basement 2." },
      "Parking Zone A": { tier: "SAMPLE: First 3 hours free with a mall receipt over $27, otherwise $1.35 per hour. Maximum $11 per day.", policy: "Take a ticket at the gate and pay at any kiosk before you go back to your car. Lost ticket: $13 at the Security Office. Open 24 hours.", access: "Close to the west lifts. 180 covered spaces." },
      "Parking Zone B": { tier: "SAMPLE: Same as all zones: $1.35 per hour after the free period, $11 daily maximum.", policy: "Includes family bays and disabled parking next to the lifts. Open 24 hours.", access: "Disabled bays are next to the lifts; 200 spaces." },
      "Parking Zone C": { tier: "SAMPLE: Same as all zones: $1.35 per hour after the free period, $11 daily maximum.", policy: "Direct access to the exit ramp. Usually the quietest zone. Open 24 hours.", access: "150 spaces." },
      "Kids Play Zone": { tier: "SAMPLE: $11 per child for 2 hours; parents stay free.", policy: "For ages 2 to 10. A parent or guardian must stay in the zone.", access: "Step-free; lift is next to the zone." },
      "Fitness Studio": { tier: "SAMPLE: Day pass $16, monthly membership $95, group class $12.", policy: "Bring a towel and sports shoes. Group classes need a booking.", access: "Reached by lift to the 3rd Floor." },
      "Bowling Lanes": { tier: "SAMPLE: $8 per person per game; shoes are included. Lane by the hour $30.", policy: "12 lanes. Groups should book ahead on busy evenings.", access: "Step-free from the lift." },
      "Arcade Zone": { tier: "SAMPLE: Game card from $13; most games cost $0.80 to $2 per play.", policy: "200+ games, racing simulators and prize machines." },
      "VR Zone": { tier: "SAMPLE: $12 per 20-minute VR session; escape rooms $60 per group.", policy: "Groups of up to 6. Booking is recommended." },
      "Al Noor Pharmacy": { tier: "Medicine prices are printed on each pack; the pharmacist can suggest a cheaper generic.", policy: "A pharmacist is always on duty. Bring your prescription for prescription medicine.", access: "Ground Floor, step-free." },
      "City Dental Clinic": { tier: "SAMPLE: Check-up and consultation $27, cleaning $65. Treatment plans are quoted after the exam.", policy: "Walk-ins are welcome, appointments are preferred.", access: "Reached by lift to the 2nd Floor." },
      "Money Exchange": { tier: "SAMPLE: Rates are on the board at the counter; service fee is $2.50 per transaction.", policy: "Bring your ID for exchange and international transfers.", access: "Basement 1." },
      "Co-working Lounge": { tier: "SAMPLE: Hot desk $5.50 per hour ($24 per day); meeting pod $16 per hour.", policy: "Quiet area, so please take calls in the pods.", tips: "Fast Wi-Fi is included." },
      "Starbucks": { tier: "SAMPLE: Drinks $5 to $8.50, pastries $3 to $5.50.", menu: "Coffee, cold drinks and fresh pastries.", tips: "Free Wi-Fi and comfortable seating." },
      "Zara": { tier: "Mid-range fashion.", policy: "SAMPLE: Returns within 30 days with the receipt and tags; fitting rooms on the shop floor." }, "H&M": { tier: "Budget to mid-range fashion.", policy: "SAMPLE: Returns within 30 days with the receipt; members get early sale access." },
      "Nike": { tier: "Mid to premium sportswear.", policy: "SAMPLE: Unworn items can be returned or exchanged within 14 days with the receipt.", tips: "Free gait check in store: it helps pick the right running shoe." },
      "Adidas": { tier: "Mid to premium sportswear.", policy: "SAMPLE: Unworn items can be exchanged within 14 days with the receipt." },
      "Apple Store": { tier: "Premium electronics.", policy: "SAMPLE: Returns within 14 days if unopened or unused; warranty claims need the receipt and the box.", tips: "Hands-on demos and a Genius Bar for help with your device." },
      "Sephora": { tier: "Mid to premium beauty.", policy: "SAMPLE: Unopened products can be returned within 14 days with the receipt; opened makeup cannot be returned.", tips: "Free mini makeovers." },
      "Pandora": { tier: "Premium jewellery.", policy: "SAMPLE: Exchange within 14 days with the receipt and unworn piece; free cleaning.", tips: "Free gift wrapping." },
      "Michael Kors": { tier: "Premium handbags and watches.", policy: "SAMPLE: Exchange within 14 days with receipt and tags; watch warranty 2 years." },
      "Daiso Japan": { tier: "Very low fixed prices: SAMPLE: most items $2 to $4.", policy: "SAMPLE: Exchange within 7 days with the receipt." },
      "Fresh Hypermarket": { tier: "Budget to mid-range groceries.", tips: "Trolleys can go to the parking level through the lift." }
    },

    /* ---------------- fallback facts per kind ---------------- */
    kinds: {
      "Fashion": { tier: "Mid-range.", policy: "SAMPLE: Returns and exchanges within 14 days with the receipt, tags attached and item unworn. Sale items are exchange only." },
      "Sportswear": { tier: "Mid to premium.", policy: "SAMPLE: Unworn items can be exchanged within 14 days with the receipt." },
      "Footwear": { tier: "Mid-range.", policy: "SAMPLE: Try shoes on in store. Unworn pairs in the box can be exchanged within 14 days with the receipt." },
      "Electronics": { tier: "Mid to premium.", policy: "SAMPLE: 7-day return if unopened; warranty is 1 to 2 years from the brand. Keep your receipt and the box." },
      "Beauty": { tier: "Mid-range.", policy: "SAMPLE: Testers are free to try. Unopened products can be returned within 14 days with the receipt." },
      "Jewellery": { tier: "Premium.", policy: "SAMPLE: Every piece comes with a certificate. Free resizing within 30 days; exchange within 14 days with the receipt." },
      "Café": { tier: "SAMPLE: Drinks $4 to $8, light bites $3 to $6.50.", menu: "Coffee, drinks and light bites; the menu board at the counter lists everything." },
      "Burgers": { tier: "Mid-range.", menu: "Burgers, fries and shakes. Vegetarian options available." },
      "Ice cream": { tier: "Budget to mid-range.", menu: "31 flavours; sundaes and ice cream cakes." },
      "Bakery": { tier: "Budget.", menu: "Fresh bread, Arabic sweets and pastries baked each morning." },
      "Supermarket": { tier: "Budget to mid-range.", policy: "SAMPLE: Fresh produce can be exchanged the same day with the receipt." },
      "Pharmacy": { tier: "Prices are printed on each pack.", policy: "A pharmacist is on duty during opening hours." },
      "Lift": { access: "Step-free and big enough for wheelchairs and trolleys.", policy: "If a lift is busy, the other lifts serve the same floors." },
      "Escalator": { access: "Escalators are not step-free: wheelchair users and strollers should use the lift.", policy: "Hold the handrail and keep strollers off the escalator." },
      "Washroom": { access: "Accessible washrooms are on every floor, next to the lifts.", policy: "Free to use and cleaned every hour (SAMPLE). Baby-changing is available where the description says so." },
      "Exit": { policy: "Open at all times.", access: "Check the sign for step-free routes." },
      "Prayer room": { policy: "Quiet space: please keep voices low and remove shoes." },
      "Parking": { policy: "Pay at the kiosks before you return to your car." }
    },

    /* ---------------- mall-wide questions ---------------- */
    /* the pitch: where is this mall / who built it / contact */
    topics: [
      { id: "about", re: /\b(where is (this|the|city center)( city center)? mall|where('?s| is) city center|(location|address) of (this|the|city center)|(this|the|city center)( city center)? mall('?s)? (location|address)|mall address|what('?s| is) (the|your) address|where are you (located|situated)|where (is|are) (this|the) place|directions? to (this|the|city center)( city center)? mall|how (do i|can i|to) (get|reach|come|go) to (this|the|city center)( city center)? mall|is (this|it) a real (mall|place|shopping)|real (mall|shopping)|which (city|country|area) is (this|the) mall|(city|country) of (this )?mall|mall (is )?located|physically|who (made|built|designed|created|developed|owns?) (this|the) (app|website|site|project|mall|map)|who (is )?(the )?(designer|developer|creator))\b/,
        units: [],
        a: () => `This is a **sample (demo) interactive 3D project**, so it is not physically located anywhere. It was designed and built by **Malik Zeeshan**.\nIf you would like a similar project for your business, service or personal brand, such as an interactive web app, a Digital CV, a Portfolio or an E-commerce website, you can contact Malik Zeeshan:\nEmail: malikzeeshannb@gmail.com\nWhatsApp: +966-578449807\nGitHub: https://github.com/malikzeeshannb-art` },

      { id: "lostitem", re: /\b(lost|losing|forgot|forgotten|left|misplaced|missing|dropped|stolen)\b.*\b(phone|mobile|wallet|bag|keys?|key|purse|item|things?|stuff|passport|id|card|watch|laptop|glasses|jacket|bag)\b|\b(lost and found|lost found|lost property|lost something|found something|found a)\b/,
        units: ["Lost & Found", "Security Office"],
        a: (c) => `For something lost or left behind, go to ${c.where("Lost & Found")}. Describe the item and, to collect it, show your ID. Found items are kept for 30 days. Valet Service only looks after cars, so it is not the place for a lost phone. If it is urgent or valuable, the ${c.where("Security Office")} (open 24 hours) can also help, and you can ask staff in the shop where you last had it.` },
      { id: "lostchild", re: /\b(lost|missing|can't find|cant find)\b.*\b(child|kid|son|daughter|baby)\b/,
        units: ["Security Office"],
        a: (c) => `Please tell the nearest staff member right now, or go to the ${c.where("Security Office")}. They can alert every guard in the mall at once.` },
      { id: "valetvslost", re: /\b(valet)\b.*\b(lost|found)\b|\b(lost|found)\b.*\b(valet)\b|\bdifference\b.*\b(valet|lost)\b/,
        units: ["Lost & Found", "Valet Service"],
        a: (c) => `They do different jobs. ${c.where("Valet Service")} parks and returns your CAR. ${c.where("Lost & Found")} keeps things people lose or leave behind, like phones, wallets and bags (kept for 30 days). A lost phone is a Lost & Found matter.` },
      { id: "valet", re: /\b(valet)\b/, units: ["Valet Service"],
        a: (c) => `${c.where("Valet Service")} lets you drop your car at the entrance, and they park it for you. Pick it up from the valet counter in Basement 2 with your ticket and ID (about 5 minutes). SAMPLE fee: $6.50 per visit, counter open 10:00 AM to 1:00 AM.` },
      { id: "cinemagate", re: /\b(cinema|movie|movies|film|ticket|tickets)\b.*\b(gate|entry|enter|entrance|after midnight|late|night|till|until|3 ?am|5 ?am|midnight|close|closing|time|timing|hours)\b|\b(gate|entry|after midnight)\b.*\b(cinema|movie|ticket)\b/,
        units: ["Cinema"],
        a: (c) => `Cinema is opened till 05:00 am. To get a ticket or entry, use the main entry gate from 9:30am to 03:00am. ${c.where("Cinema")}.` },
      { id: "mallhours", re: /\b(mall|shopping (mall|centre|center)|whole mall|city center|complex)\b.*\b(open|opens|opening|close|closes|closing|hours|timing|timings|time|times|24|round the clock|all day|all night|late|midnight|weekend)\b|\b(open|opening|closing|hours|timings?|time)\b.*\b(of (the )?)?(mall|shopping mall|shopping centre|shopping center)\b|\bis the mall\b|\bmall (open|closed)\b/,
        units: [], a: (c) => c.hours(true) },
      { id: "prayer", re: /\b(prayer|pray|namaz|salah|musalla|wudu|masjid|mosque|ablution|jummah|friday prayer)\b/, units: ["Mosque", "Men's Prayer Room", "Ladies Prayer Room"],
        a: (c) => `There are three prayer places, each with a wudu (ablution) area: the ${c.where("Mosque")} (main prayer hall), the ${c.where("Men's Prayer Room")} and the ${c.where("Ladies Prayer Room")}. Prayer times follow the local timetable, and the wudu areas are open whenever the mall is. The prayer rooms are kept quiet: shoes off and phones on silent.` },
      { id: "washrooms", re: /\b(washroom|washrooms|toilet|toilets|restroom|bathroom|wc|loo)\b.*\b(all|every|floors?|list|where|how many)\b|\bhow many (washrooms|toilets)\b/, units: [],
        a: (c) => `There is a washroom on every floor from Basement 2 up to the 3rd Floor. Men's, women's and accessible washrooms are in the Basement 2 west lobby, and baby care rooms are on the 1st and 2nd Floors (and a family washroom in Basement 1). Ask me for the "nearest washroom" and I'll point to the closest one.` },
      { id: "babycare", re: /\b(baby|babies|infant|diaper|nappy|nursing|breastfeed|feeding room|changing room|stroller|pram|toddler)\b/, units: ["Mothercare", "Kids Play Zone"],
        a: (c) => `Baby care rooms are in the washrooms on the 1st Floor and 2nd Floor, and there is a family washroom with baby-changing in Basement 1. For baby clothes and strollers, ${c.where("Mothercare")}; for toddlers' playtime, ${c.where("Kids Play Zone")} (ages 2 to 10).` },
      { id: "wifi", re: /\b(wifi|wi fi|wi-fi|internet|hotspot|password)\b/, units: ["Starbucks", "Co-working Lounge"],
        a: (c) => `Free Wi-Fi covers the whole mall: join the network "CityCenter-Free" and sign in with your mobile number (SAMPLE: 2 free hours per device, per day). Speed is best at ${c.where("Starbucks")} and in the ${c.where("Co-working Lounge")}, which has fast Wi-Fi.` },
      { id: "atm", re: /\b(atm|cash machine|cash point|withdraw|bank|currency|exchange money|money exchange|transfer money)\b/, units: ["Money Exchange"],
        a: (c) => `For cash and currency, ${c.where("Money Exchange")}: currency exchange and international transfers. ATMs (SAMPLE locations): beside the Main Exit on the Ground Floor, and near the lifts in Basement 1. Foreign currency and international transfers are at the exchange counter.` },
      { id: "access", re: /\b(wheelchair|wheel chair|disabled|disability|accessible|accessibility|handicap|step[- ]free|elderly|walker|special needs)\b/, units: [],
        a: (c) => `The lifts are step-free and big enough for wheelchairs and trolleys, and every floor has one. Accessible washrooms are on most floors, and Parking Zone B has disabled bays next to the lifts. Escalators are not step-free, so use the lift. Cinema halls have wheelchair spaces; tell the box office when you buy the ticket.` },
      { id: "foodcourt", re: /\b(food court|dining|restaurants?|where (can i |to )?eat|something to eat|meal|halal|vegetarian|vegan|lunch|dinner|breakfast)\b/, units: ["Food Court"],
        a: (c) => `${c.where("Food Court")}: over 20 restaurants (Arabic, Asian, Italian, Indian and more) with shared seating for about 600. Also on that floor: Shake Shack, Tim Hortons, the Fresh Juice Bar and Baskin Robbins. Halal and vegetarian details are at each counter.` },
      { id: "fun", re: /\b(entertainment|fun|things to do|activities|bored|family day|date night|kids activities)\b/, units: ["Cinema", "Arcade Zone", "Bowling Lanes", "VR Zone", "Kids Play Zone"],
        a: (c) => `For fun: ${c.where("Cinema")} (8 screens, VIP and 4DX), Arcade Zone, Bowling Lanes and VR Zone are all on the 3rd Floor, and the Kids Play Zone is on the 2nd Floor.` },
      { id: "parking", re: /\b(parking|park|car park|zones?|where did i park|garage|basement parking)\b/, units: ["Parking Zone A", "Parking Zone B", "Parking Zone C", "Valet Service"],
        a: (c) => `Parking is in Basement 2, open 24 hours: Zone A (180 covered spaces, west lifts), Zone B (200 spaces with family and disabled bays) and Zone C (150 spaces, near the exit ramp, usually quietest). Pay at any kiosk before you return to the car. SAMPLE fees: first 3 hours free with a mall receipt over $27, otherwise $1.35 per hour, $11 maximum per day. Lost ticket: $13 at the Security Office. You can also use ${c.where("Valet Service")}.` },
      { id: "carservice", re: /\b(car service|car problem|flat|puncture|jump start|battery|tyre|tire|car wash|charging|ev|electric car)\b/, units: ["Car Wash", "Tyre & Battery", "EV Charging"],
        a: (c) => `In Basement 2: ${c.where("Car Wash")}, ${c.where("Tyre & Battery")} (checks, battery tests, jump-starts) and ${c.where("EV Charging")} (8 fast chargers).` },
      { id: "emergency", re: /\b(emergency|first aid|ambulance|fire|police|unsafe|harass|theft|thief|accident)\b/, units: ["Security Office"],
        a: (c) => `In an emergency, tell the nearest staff member or go to the ${c.where("Security Office")} (open 24 hours, with first aid). The exits are marked on every floor, and the Main Exit is on the Ground Floor.` },
      { id: "elevators", re: /\b(how (do i|to) (get|go) (up|down|to the (top|next|other) floor)|which (lift|escalator)|lifts? and escalators?|between floors|go upstairs|go downstairs|stairs)\b/, units: [],
        a: () => `Use the lift or the escalators by the central atrium. The lifts reach every floor from Basement 2 to the 3rd Floor, while the escalators join the floors one at a time. The escalators aren't step-free, so wheelchairs and strollers should use a lift.` },
      { id: "policies", re: /\b(smoking|smoke|vape|pets?|dogs?|photography|photos allowed|drone|dress code|rules|allowed|permitted|prohibited|ban(ned)?)\b/, units: ["Security Office"],
        a: (c) => `SAMPLE house rules: no smoking or vaping inside (use the outdoor area at the Main Exit), pets are not allowed except guide dogs, personal photos are fine but tripods, drones and commercial shoots need written permission from the ${c.where("Security Office")}, and modest dress is expected.` },
      { id: "refund", re: /\b(refund|return|returns|exchange policy|warranty|receipt)\b/, units: [],
        a: () => `SAMPLE standard: most shops accept returns or exchanges within 14 days with the receipt, unworn items with tags. Electronics: 7 days if unopened. Opened cosmetics and food cannot be returned. Sale items are exchange only. A shop can have its own rule, so tell me the shop and I'll check.` }
    ]
  };

  MALL.ai.kb = kb;
  /* rotating examples typed in the chat bar when it is idle (js/ui-modals.js) */
  MALL.ai.placeholders = [
    "I can tell you where Nike is…", "I can tell you where the Cinema is…", "I can tell you where Parking is…",
    "I can help you check Cinema ticket info…", "I can help you find your lost item…", "I can guide you step-by-step to Prayer Rooms…"
  ];
})();
