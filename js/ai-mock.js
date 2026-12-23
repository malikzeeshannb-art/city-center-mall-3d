/* ==========================================================================
   js/ai-mock.js
   Bottom AI bar: a friendly, human-sounding DEMO assistant.
   No API and no network: it reads the active facility (window.AreaMap.data,
   chosen by js/facility-loader.js) and writes natural replies from templates.
   Facility wording and extra vocabulary live in the config's `ai` block.

   What it does
   - understands everyday phrasing: greetings, "where is", "nearest", timings,
     "open now", floors ("what's on 2F"), amenities (Wi-Fi, baby care, ...)
   - remembers the last place you talked about ("what time does it close?")
   - switches floor, pulses the pin, and can open the detail card
   - off-topic questions (coding, welding, news ...): gives a short helpful
     thought (about half an answer), says why it is specialised, and points
     to ChatGPT, Claude, Google or Gemini for the full answer

   To go real later: replace reply() with an API call, keep the UI code.
   Events sent:   ai:open
   Events heard:  sheet:open, search:open
   ========================================================================== */
(function () {
  "use strict";

  const AM = window.AreaMap;
  const D = AM.data;
  const bus = AM.bus;
  const AI = D.ai;                                          /* wording + knowledge of this facility */

  const $ = (sel, root = document) => root.querySelector(sel);
  const el = {
    form: $("#aiForm"), input: $("#aiInput"), send: $("#sendBtn"), mic: $("#micBtn"),
    card: $("#aiCard"), thread: $("#aiThread"), close: $("#aiClose")
  };

  /* ======================================================================
     1. SMALL HELPERS
     ====================================================================== */
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const norm = (s) => " " + s.toLowerCase().replace(/[^a-z0-9é\s&'.\-+*/()%^×÷]/g, " ").replace(/\s+/g, " ").trim() + " ";
  const words = (q) => q.trim().split(" ").filter(Boolean);
  const hasWord = (q, w) => q.includes(" " + w + " ") || (w.length > 4 && q.includes(w));
  const test = (q, re) => re.test(q);

  function list(names) {                                   /* "A, B and C" */
    if (names.length <= 1) return names.join("");
    return names.slice(0, -1).join(", ") + " and " + names[names.length - 1];
  }
  function lev(a, b) {                                     /* typo tolerance */
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++)
      for (let j = 1; j <= b.length; j++)
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
  }

  const floorIdx = (id) => D.floors.findIndex((f) => f.id === id);
  const curFloor = () => AM.map.getFloorId();
  const floorName = (u) => D.getFloor(u.floorId).name;
  const onFloor = (f) => (f.id[0] === "B" ? "in " : "on the ") + f.name;   /* "on the 2nd Floor" / "in Basement 1" */
  const lcFirst = (s) => s.charAt(0).toLowerCase() + s.slice(1);

  /* ======================================================================
     2. WHAT WORDS MEAN
     ====================================================================== */
  const SYNONYMS = {
    washroom: ["washroom", "washrooms", "toilet", "toilets", "restroom", "bathroom", "wc", "loo"],
    food: ["food", "eat", "hungry", "lunch", "dinner", "restaurant", "restaurants", "meal", "ice cream", "dessert", "bakery", "bread", "starving", "bite"],
    burger: ["burger", "burgers", "fries", "fast food", "hungry", "eat"],
    coffee: ["coffee", "tea", "cafe", "café", "latte", "juice", "drink", "thirsty", "smoothie"],
    cinema: ["cinema", "movie", "movies", "film", "popcorn"],
    game: ["game", "games", "arcade", "gaming", "vr", "escape room"],
    ball: ["kids", "kid", "child", "children", "toy", "toys", "play", "bowling", "baby", "playground"],
    exit: ["exit", "leave", "way out", "entrance", "go out"],
    lift: ["lift", "elevator", "wheelchair"],
    escalator: ["escalator", "escalators", "stairs"],
    atm: ["atm", "cash", "money", "exchange", "bank", "withdraw"],
    parking: ["parking", "park my car", "car park"],
    car: ["car wash", "wash my car", "taxi", "pickup", "pick up"],
    bolt: ["ev", "charging", "charger", "electric car"],
    pharmacy: ["pharmacy", "medicine", "medicines", "doctor", "dentist", "dental", "clinic", "pills", "chemist"],
    mosque: ["mosque", "pray", "prayer", "salah", "masjid", "namaz", "wudu"],
    hanger: ["clothes", "clothing", "fashion", "dress", "shirt", "jeans", "tailor", "outfit"],
    shoe: ["shoes", "shoe", "sneakers", "trainers", "sports shoes", "boots"],
    phone: ["phone", "mobile", "iphone", "samsung", "galaxy", "phone repair"],
    laptop: ["laptop", "computer", "electronics", "tv", "workspace", "co-working", "coworking"],
    sparkle: ["makeup", "beauty", "perfume", "skincare", "salon", "hair", "nails", "cosmetics"],
    gem: ["jewellery", "jewelry", "gold", "diamond", "ring", "necklace", "bracelet"],
    bag: ["bag", "bags", "handbag", "handbags", "watch"],
    book: ["book", "books", "stationery", "school supplies", "notebook"],
    glasses: ["glasses", "optical", "eye test", "sunglasses", "spectacles"],
    cart: ["grocery", "groceries", "supermarket", "hypermarket", "vegetables", "fruit"],
    home: ["furniture", "decor", "kitchenware", "bedding", "home stuff"],
    gift: ["gift", "gifts", "present"],
    dumbbell: ["gym", "fitness", "workout", "exercise", "train"],
    info: ["lost and found", "lost something", "found something", "information desk"],
    shield: ["security", "police", "emergency", "first aid"],
    key: ["valet"],
    wrench: ["tyre", "tire", "battery", "jump start"]
  };

  /* the active facility can add words for any icon (config: ai.synonyms) */
  Object.keys(AI.synonyms || {}).forEach((k) => { SYNONYMS[k] = (SYNONYMS[k] || []).concat(AI.synonyms[k]); });

  /* phrases that need a smarter rule than a single keyword */
  const PHRASES = [
    { re: /\b(baby|diaper|nappy|nursing|changing room|baby care)\b.*\b(chang|care|room|feed)|\b(diaper|nappy)\b/, pick: (u) => u.kind === "Washroom" && /baby/i.test(u.desc), label: "places with baby care" },
    { re: /\b(wheelchair|disabled|accessible|handicap|step[- ]free)\b/, pick: (u) => u.kind === "Lift" || (u.kind === "Washroom" && /accessible|family/i.test(u.desc)), label: "places with step-free access" },
    { re: /\b(wi-?fi|internet|wifi|free wifi)\b/, pick: (u) => /wi-?fi/i.test(u.desc), label: "places with Wi-Fi" },
    { re: /\b(open late|late night|after midnight|stay(s)? open late|open until late)\b/, pick: (u) => !u.isFacility && D.hasHours(u) && Math.max(...[0,1,2,3,4,5,6].map((d) => D.spanFor(u, d)[1])) >= (AI.lateFrom || 25), label: "places that stay open late" },
    { re: /\b(open early|early morning|breakfast|before (9|8|7))\b/, pick: (u) => !u.isFacility && D.hasHours(u) && D.spanFor(u, 1)[0] <= 7, label: "places that open early" },
    { re: /\b(24 ?hours?|24\/7|all night|round the clock)\b/, pick: (u) => !u.isFacility && !D.hasHours(u), label: "places open 24 hours" }
  ];

  const FLOOR_WORDS = [
    ["B2", /\b(b2|basement 2|second basement|lower basement)\b/],
    ["B1", /\b(b1|basement 1|first basement|basement)\b/],
    ["GF", /\b(gf|g floor|ground|main floor|street level|entrance level)\b/],
    ["1F", /\b(1f|1st|first floor|floor 1|level 1|first level)\b/],
    ["2F", /\b(2f|2nd|second floor|floor 2|level 2|second level)\b/],
    ["3F", /\b(3f|3rd|third floor|floor 3|level 3|top floor|third level)\b/]
  ];
  const floorMention = (q) => {
    const m = FLOOR_WORDS.find(([id, re]) => floorIdx(id) >= 0 && re.test(q));    /* only floors this facility has */
    return m ? m[0] : null;
  };

  /* ======================================================================
     3. FINDING PLACES
     ====================================================================== */
  function findMatches(q) {
    const here = floorIdx(curFloor());
    const out = [];
    const toks = words(q).filter((t) => t.length >= 5);

    /* special phrases first */
    const phrase = PHRASES.find((p) => p.re.test(q));
    const phraseUnits = phrase ? D.allUnits().filter(phrase.pick) : [];

    D.allUnits().forEach((u) => {
      const name = norm(u.name), short = norm(u.short);
      let score = 0, how = "";
      const KB = AI.kb || {};
      const alias = ((KB.aliases || {})[u.name] || []).some((a) => q.includes(" " + a + " "));
      if (q.includes(name) || alias) { score = 30; how = "name"; }   /* the full name or a known nickname beats partial word hits */
      else if (q.includes(short)) { score = 10; how = "name"; }
      else {
        const nt = name.trim().split(" ").filter((t) => t.length >= 4);
        nt.forEach((w) => { if (hasWord(q, w)) { score = Math.max(score, 7); how = "name"; } });
        /* typos: "starbuks", "appel store" */
        if (!score) nt.filter((w) => w.length >= 5).forEach((w) =>
          toks.forEach((t) => { if (Math.abs(t.length - w.length) <= 2 && lev(t, w) <= (w.length >= 8 ? 2 : 1)) { score = 8; how = "name"; } }));
      }
      if ((SYNONYMS[u.icon] || []).some((w) => hasWord(q, w))) { score += 5; how = how || "type"; }
      if (hasWord(q, u.kind.toLowerCase())) { score += 4; how = how || "type"; }
      if (phrase && phraseUnits.includes(u)) { score = Math.max(score, 12); how = "phrase"; }
      if (!score) {                                         /* last chance: the description */
        const dt = toks.filter((t) => !STOP.has(t));
        if (dt.some((t) => u.desc.toLowerCase().includes(t))) { score = 3; how = "desc"; }
      }
      if (!score) return;
      const dist = Math.abs(floorIdx(u.floorId) - here);
      out.push({ u, score, how, dist });
    });
    out.sort((a, b) => b.score - a.score || a.dist - b.dist || a.u.name.localeCompare(b.u.name));
    return out;
  }
  const STOP = new Set(["where", "which", "there", "about", "would", "could", "should", "please", "thanks", "looking", "somewhere", "something", "anything", "mall", "shops", "stores", "place", "places", "floor", "nearest", "closest"]);

  STOP.add(AI.noun);

  /* where on the floor is it, in plain words */
  function spotWords(u) {
    const [x, y] = u.center;
    if (/escalator|stairs/.test(u.id)) return "right beside " + AI.centre;
    const h = x < 36 ? "left" : x > 64 ? "right" : "middle";
    const v = y < 35 ? "back" : y > 65 ? "front" : "middle";
    if (h === "middle" && v === "middle") return "around " + AI.centre;
    if (h === "middle") return v === "back" ? "along the back wall, in the middle" : "along the front, near the entrance side";
    if (v === "middle") return `on the ${h} side, about halfway along`;
    return `on the ${h} side, toward the ${v}`;
  }
  function neighbour(u) {                                    /* "right next to Nike" */
    if (u.isFacility) return null;
    let best = null, bd = 1e9;
    D.getFloor(u.floorId).units.forEach((o) => {
      if (o === u || o.isFacility) return;
      const d = Math.hypot((o.center[0] - u.center[0]) * 0.6, o.center[1] - u.center[1]);
      if (d < bd) { bd = d; best = o; }
    });
    return best && bd < 32 ? best.name : null;
  }
  /* how to get there from the floor the user is looking at */
  function route(u) {
    const diff = floorIdx(u.floorId) - floorIdx(curFloor());
    if (!diff) return "";
    const n = Math.abs(diff), dir = diff > 0 ? "up" : "down";
    return pick([
      `Take ${AI.via} ${n === 1 ? "one floor" : n + " floors"} ${dir}.`,
      `You will want to go ${n === 1 ? "one floor" : n + " floors"} ${dir}, ${AI.viaShort}.`
    ]);
  }
  function statusSentence(u) {
    const st = D.statusOf(u);
    if (!D.hasHours(u)) return "It's open 24 hours.";
    return st.open
      ? pick([`It's open right now, and ${lcFirst(st.detail)}.`, `It's open at the moment. ${st.detail}.`])
      : pick([`It's closed right now, and ${lcFirst(st.detail)}.`, `It's closed at the moment. ${st.detail}.`]);
  }

  /* ======================================================================
     4. FACILITY ANSWERS
     ====================================================================== */
  const bold = (s) => `**${s}**`;
  const mall = { last: null };                              /* remembers "it" */
  let F = null;                                             /* topic lock (js/ai-focus.js), created below */
  const lockOn = (u) => { mall.last = u; if (F) F.set(u); };

  function locPhrase(u) {                                    /* "unit G-06, on the right side, next to Pandora" */
    const nb = neighbour(u);
    return `unit ${u.no}, ${spotWords(u)}${nb ? ", next to " + nb : ""}`;
  }

  function describeWhere(u) {
    const same = u.floorId === curFloor();
    const f = D.getFloor(u.floorId);
    const head = same
      ? pick([`${bold(u.name)} is right here on this floor`, `Good news, ${bold(u.name)} is on the floor you're looking at`, `${bold(u.name)} is just on this floor`])
      : pick([`${bold(u.name)} is ${onFloor(f)}`, `You'll find ${bold(u.name)} ${onFloor(f)}`]);
    return `${head}, ${locPhrase(u)}.` + (same ? "" : ` ${route(u)} I've switched the map for you.`);
  }

  /* extra facts from data/mall-knowledge.js: unit first, then its kind */
  function info(u) {
    const KB = AI.kb || {};
    return Object.assign({}, (KB.kinds || {})[u.kind], (KB.units || {})[u.name]);
  }
  function kbExtra(u) {
    const i = info(u);
    return [i.tier, i.tips].filter(Boolean).map((t) => " " + t).join("");
  }

  function answerUnit(u, q, opts) {
    lockOn(u);
    const wantsTime = test(q, /\b(open|opens|opening|close|closes|closing|closed|timing|timings|hours|time|until|till|when)\b/);
    const wantsDetails = test(q, /\b(details|info|information|tell me (more )?about|show (me )?(the )?(card|details)|more about|what is it like|what's it like)\b/);
    let text;
    if (wantsTime && !wantsDetails) {
      text = `${bold(u.name)} runs ${D.fmtHours(u)}. ${statusSentence(u)} ` +
             (u.floorId === curFloor() ? `It's on this floor, unit ${u.no}.` : `It's ${onFloor(D.getFloor(u.floorId))}, unit ${u.no}.`) +
             (u.notice ? " " + u.notice : "");
    } else {
      text = `${describeWhere(u)} ${statusSentence(u)}`;
      if (wantsDetails) text += " " + u.desc + kbExtra(u);
    }
    return { text, primary: u, open: wantsDetails || (opts && opts.open) };
  }

  function answerGroup(matches, q, label) {
    const best = matches[0].u;
    mall.last = best; if (F) F.clear();                       /* a list of options is a new search: topic lock ends */
    const n = matches.length;
    const f = D.getFloor(best.floorId);
    const same = matches.filter((m) => m.u.floorId === best.floorId).slice(1).map((m) => m.u.id);
    const here = best.floorId === curFloor();
    const what = label || "places";
    const lead = pick([
      `Happy to help! I found ${n} ${label || "places that fit"}.`,
      `Sure thing, there are ${n} ${label || "options"}.`,
      `Good question, I can see ${n} ${what}.`
    ]);
    const nearest = `${here ? "The closest is" : "The nearest I'd suggest is"} ${bold(best.name)}, ${here ? "on this floor" : onFloor(f)}, ${locPhrase(best)}.` +
      (here ? "" : ` ${route(best)} I've switched the map for you.`);
    /* closest one is shut? point to one that is open */
    const alt = !D.statusOf(best).open ? matches.map((m) => m.u).find((u) => D.statusOf(u).open) : null;
    const others = matches.slice(1).map((m) => m.u).filter((u) => u !== alt).slice(0, 3);
    const altLine = alt ? ` If you can't wait, ${bold(alt.name)} (${alt.floorId}) is open now.` : "";
    return {
      text: `${lead} ${nearest} ${statusSentence(best)}${altLine}` + (others.length ? ` Other options: ${list(others.map((o) => o.name + " (" + o.floorId + ")"))}.` : ""),
      primary: best, others, also: same
    };
  }

  function answerFloor(fid) {
    if (F) F.clear();
    const f = D.getFloor(fid);
    const shops = f.units.filter((u) => !u.isFacility);
    const fac = Array.from(new Set(f.units.filter((u) => u.isFacility).map((u) => u.name)));
    const same = fid === curFloor();
    const text = `${same ? "On this floor you'll find" : `Here's the ${f.name}. You'll find`} ${list(shops.map((u) => u.name))}. ` +
      `Facilities: ${list(fac)}.` +
      (f.vacant.length ? ` ${f.vacant.length === 1 ? "One unit is" : f.vacant.length + " units are"} still coming soon.` : "");
    return { text, floor: fid, chips: shops.slice(0, 3).map((u) => ({ goto: u.id, label: u.short })) };
  }

  /* typical hours, taken from the data */
  function mallHoursText() {
    const sc = D.schedule;
    const cin = D.allUnits().find((u) => u.notice);
    if (!sc) {
      const count = {};
      D.allUnits().filter((u) => !u.isFacility && D.hasHours(u)).forEach((u) => { const k = D.fmtHours(u); count[k] = (count[k] || 0) + 1; });
      const top = Object.keys(count).sort((a, b) => count[b] - count[a])[0];
      return `Most places here run ${top || "all day"}. ${AI.hoursAlways ? AI.hoursAlways + " " : ""}Tell me a place and I will give you its exact hours.`;
    }
    const note = D.hoursNote({});
    return `${D.name} is open ${D.fmtHours({}, new Date(2026, 0, 5))} on weekdays${note ? ", and " + note.replace(/^(.*): open until (.*)$/, "$1 it stays open until $2") : ""}. ` +
      (cin ? `${cin.name} stays open until ${D.fmtHours(cin).split(" – ")[1]}. ` : "") +
      `${AI.hoursAlways ? AI.hoursAlways + " " : ""}Shops, restaurants, washrooms, lifts and escalators all follow these times. Tell me a place and I will give you its exact hours.`;
  }

  const SUGGEST = AI.suggest;

  /* ======================================================================
     5. SMALL TALK
     ====================================================================== */
  function smallTalk(q) {
    if (test(q, /\b(hi|hello|hey|hiya|salam|salaam|assalam o alaikum|assalamualaikum|good (morning|afternoon|evening))\b/) && words(q).length <= 6) {
      const h = new Date().getHours();
      const part = h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
      return { text: pick([`${part}! Welcome to ${D.name}. What are you looking for today?`, `Hey there! I can help you find a place, a washroom, anything. What do you need?`]), chips: SUGGEST };
    }
    if (test(q, /\bhow are you\b|\bhow('s| is) it going\b|\bwhat's up\b|\bwassup\b/))
      return { text: pick(["Doing great, thanks for asking! Ready to help you find your way around. What are you after?", "All good here! Where would you like to go?"]), chips: SUGGEST };
    if (test(q, /\b(who are you|what are you|your name|are you (a )?(robot|bot|human|real|ai|person))\b/))
      return { text: `I'm the Area Map assistant for ${D.name}. I'm a demo program, not a real person, but I know the places, floors, timings and facilities here and I'm happy to help you find things.`, chips: SUGGEST };
    if (test(q, /\b(thanks|thank you|thx|shukran|jazak|cheers|appreciate)\b/))
      return { text: pick(["You're very welcome! Shout if you need anything else.", "Anytime! Enjoy your visit.", "My pleasure! I'm right here if you need more help."]), chips: [] };
    if (test(q, /\b(bye|goodbye|see you|good night|take care)\b/))
      return { text: pick(["Take care, and enjoy the rest of your day!", "Bye for now! Come back anytime you need directions."]), chips: [] };
    if (test(q, /\b(help|what can you do|what do you do|how does this work)\b/))
      return { text: AI.help, chips: SUGGEST };
    return null;
  }

  /* ======================================================================
     6. OFF-TOPIC: about half an answer + why + where to go
     ====================================================================== */
  const AI_TOOLS = "ChatGPT, Claude, Google or Gemini";
  /* "If you need X, the Y is on the 2nd Floor": the sentence comes from the
     facility config (ai.ties). No tie for a topic = no extra sentence.      */
  function tie(key) {
    const t = (AI.ties || {})[key];
    if (!t) return "";
    const u = D.allUnits().find((x) => x.name === t[0]);
    if (!u) return "";
    return t[1].replace("{name}", u.name).replace("{where}", onFloor(D.getFloor(u.floorId)));
  }
  const TOPICS = [
    { re: /\b(code|coding|program|programming|javascript|python|html|css|bug|debug|react|api|function|algorithm|sql|java|compile|frontend|backend|git)\b/,
      thought: "A tip that works almost every time: read the very first line of the error message and shrink the problem to the smallest example that still fails. That alone solves a surprising number of bugs.",
      back: () => tie("code") },
    { re: /\b(weld|welding|welder|smaw|tig|mig|pipeline|fabricat|plumb|electrician|carpent)\b/,
      thought: "Speaking generally, most weld defects come down to preparation and consistency: clean base metal, a steady arc length and a steady travel speed fix a lot before you touch any settings.",
      back: () => "" },
    { re: /\b(news|headline|headlines|election|president|prime minister|breaking|stock market|current events|war)\b/,
      thought: "I can't see live news, so anything I said about what's happening right now would just be a guess, and I'd rather not do that to you.",
      back: () => "" },
    { re: /\b(weather|rain|raining|temperature|forecast|humid|sandstorm)\b/,
      thought: `I can't check live weather from here, but ${AI.place} is a pretty good plan when it's too hot, too cold or too wet outside.`,
      back: () => "" },
    { re: /\b(recipe|cook|cooking|bake|baking|ingredient|how to make|marinate)\b/,
      thought: "A general cooking rule I like: season a little at a time and taste as you go, because it's easy to add and almost impossible to take away.",
      back: () => tie("cook") },
    { re: /\b(invest|investing|crypto|bitcoin|loan|tax|taxes|lawyer|legal|mortgage|salary|insurance|visa)\b/,
      thought: "I can't give financial or legal advice, but a safe general rule is to compare a couple of reliable sources first and to be wary of anything that promises guaranteed returns.",
      back: () => tie("money") },
    { re: /\b(flight|hotel|trip|travel|tourist|booking|holiday|vacation)\b/,
      thought: "A good general rule for trips is to book early, compare a few sites, and check cancellation terms before you pay.",
      back: () => "" },
    { re: /\b(homework|essay|exam|study|studying|assignment|grammar|translate|poem|story|write (me )?an?|email draft)\b/,
      thought: "A reliable way to start writing anything: jot down three main points first, then build each into a paragraph. It makes the blank page much less scary.",
      back: () => tie("study") },
    { re: /\b(job|jobs|career|resume|cv|interview|hiring|promotion)\b/,
      thought: "One thing that helps most people: keep your CV to one or two pages and put measurable results (numbers, outcomes) rather than just job titles.",
      back: () => "" },
    { re: /\b(headache|fever|pain|symptom|symptoms|sick|diet|cough|injury|medical|anxiety)\b/,
      lead: "I'm sorry you're not feeling well.",
      thought: "I can't diagnose anything, but resting, drinking water, and not ignoring symptoms that keep getting worse is the safe general approach.",
      back: () => tie("health") },
    { re: /\b(sad|lonely|stressed|stress|anxious|upset|breakup|girlfriend|boyfriend|marriage|angry|tired|worried|overwhelmed)\b/,
      lead: "That sounds really tough, and I'm sorry you're dealing with it.",
      thought: "Talking it through with someone you trust and taking a short break or a walk can really take the edge off.",
      back: () => "" },
    { re: /\b(football|soccer|cricket|match|score|league|who won|celebrity|song|singer|lyrics|tv show|series)\b/,
      thought: "I can't see live scores or the latest entertainment news, so I'd only be guessing.",
      back: () => tie("fun") },
    { re: /\b(philosophy|meaning of life|history|science|physics|chemistry|biology|math|maths|geography|capital of|explain)\b/,
      thought: "That's a big topic, and a good starting point is usually to ask what, exactly, you want to understand, and then work outward from one simple example.",
      back: () => "" }
  ];

  const SELF_HARM = /\b(suicide|suicidal|kill myself|end my life|self[- ]?harm|hurt myself|want to die|don't want to live|dont want to live)\b/;

  function arithmetic(raw) {
    const m = raw.replace(/,/g, "").match(/(?:what(?:'s| is)?|calculate|compute|=)?\s*([-+]?\d[\d\s+\-*/().x×÷%^]*\d|\d)\s*\??$/i);
    if (!m) return null;
    const expr = m[1].replace(/[x×]/gi, "*").replace(/÷/g, "/").replace(/\^/g, "**");
    if (!/[+\-*/%]/.test(expr.replace(/^[-+]/, ""))) return null;
    if (!/^[\d\s+\-*/().%*]+$/.test(expr)) return null;
    try {
      const v = Function('"use strict"; return (' + expr + ")")();
      return Number.isFinite(v) ? { expr: m[1].trim(), value: Math.round(v * 1e6) / 1e6 } : null;
    } catch (_) { return null; }
  }

  function genericThought(raw) {
    const q = raw.toLowerCase();
    if (/^\s*(how|how do|how to|how can)/.test(q)) return "For most how-to questions, it helps to break the goal into two or three small steps and start with the easiest one.";
    if (/^\s*(why)/.test(q)) return "Why-questions usually have a few layers: a quick surface reason and a deeper one, so it's worth asking a follow-up or two.";
    if (/\b(should i|which is better|better than|vs\b|versus)/.test(q)) return "When it's a choice between options, write down the two or three things that matter most to you and score each option against them.";
    if (/^\s*(who|what|when|where)/.test(q)) return "That's a fair question, though checking a couple of trustworthy sources is the best way to be sure of the facts.";
    return "That sounds worth thinking through properly, and a good first move is to write down exactly what outcome you want.";
  }

  function offTopic(raw, q) {
    if (SELF_HARM.test(q)) {
      const sec = D.allUnits().find((u) => u.name === AI.safetyDesk);
      return { text: "I'm really sorry you're going through something this heavy, and I'm glad you said it out loud. Please reach out right now to someone you trust, or call your local emergency number or a crisis line. You don't have to carry this alone." +
          (sec ? ` If you're in ${AI.place}, the ${sec.name} is ${onFloor(D.getFloor(sec.floorId))} and staff there can get you help straight away.` : ""), chips: [] };
    }
    const calc = arithmetic(raw);
    if (calc) return { text: `That one I can do: ${calc.expr} = ${calc.value}. For anything harder than quick sums, ${AI_TOOLS} will go much further than I can. And if you need to find something here, I'm the one to ask!`, chips: SUGGEST };

    const topic = TOPICS.find((t) => t.re.test(q));
    const thought = topic ? topic.thought : genericThought(raw);
    const back = topic ? topic.back() : "";
    const lead = (topic && topic.lead) || pick(["Ha, that's a little outside my corner of the world!", "Good question, though it's a bit outside my lane.", "Interesting one! I can only give you a small piece of that."]);
    const why = pick([
      `I'm the Area Map assistant for ${D.name}, so everything I really know is this building: places, floors, opening hours and facilities.`,
      `I'm built just for this ${AI.noun}'s map, so I only know its places, floors, timings and facilities, and I can't go deep on other topics.`
    ]);
    const redirect = pick([
      `For the full answer, I'd try ${AI_TOOLS}. They'll do a much better job than I can.`,
      `${AI_TOOLS} are the right places for the complete answer.`
    ]);
    const home = back || `If there's anything you need inside ${AI.place} though, I'm all yours.`;
    return { text: [lead, thought, why, redirect, home].filter(Boolean).join(" "), chips: SUGGEST, off: true };
  }

  /* ======================================================================
     7. THE BRAIN: question -> reply object
     ====================================================================== */
  const MALL_INTENT = new RegExp("\\b(where|nearest|closest|find|looking for|need|want|take me|show|located|floor|open|close|timing|hours|mall|shop|store|buy|eat|hungry|go to|" + AI.noun + (AI.intent ? "|" + AI.intent : "") + ")\\b");

  const INTENT_LABEL = { opening: "opening hours", open: "opening hours", closing: "closing time", close: "closing time", timing: "opening hours", timings: "opening hours", hours: "opening hours", times: "opening hours", time: "opening hours" };

  function reply(raw) {
    const nl = AM.nlu ? AM.nlu.prepare(raw) : { q: norm(raw), fixes: [] };
    const res = reply0(raw, nl.q);
    /* spelling was fixed: say what we understood, then answer */
    if (nl.fixes.length && !res.off) {
      const ent = res.primary || res.focus || (res.topicUnit) || (F && F.get());
      const intent = nl.fixes.map((f) => INTENT_LABEL[f.to]).find(Boolean);
      const lead = ent ? `I think you're asking about ${bold(ent.name)}${intent ? "'s " + intent : ""}.`
                       : intent ? `I think you're asking about ${intent}.` : "";
      if (lead) res.text = lead + " " + res.text;
    }
    /* off-topic detour: answer it, but stay locked on the shop we were discussing */
    if (res.off && F && F.get()) res.text += ` Whenever you're ready, we can carry on with ${bold(F.get().name)}.`;
    return res;
  }

  /* ---- mall-wide knowledge (data/mall-knowledge.js) ---- */
  const unitByName = (n) => D.allUnits().find((u) => u.name === n);
  const kbCtx = {
    where: (n) => { const u = unitByName(n); return u ? `${bold(u.name)}, ${onFloor(D.getFloor(u.floorId))} (unit ${u.no})` : n; },
    hours: (explain) => mallHoursAnswer(explain)
  };
  const LOCKING = new Set(["lostitem", "lostchild", "valet", "valetvslost", "cinemagate", "foodcourt"]);
  const STRONG_TOPICS = new Set(["lostitem", "lostchild", "valetvslost", "cinemagate", "mallhours"]);      /* beat a plain shop-name hit */
  const FOCUS_FIRST = new Set(["refund", "access", "policies"]);
  const topics = () => (AI.kb && AI.kb.topics) || [];
  const topicFor = (q) => topics().find((t) => t.re.test(q));

  function mallHoursAnswer(explain) {
    const sc = D.schedule;
    if (!sc) return mallHoursText();
    const st = D.statusOf({ name: D.name });
    const cin = D.allUnits().find((u) => u.notice);
    const wk = D.fmtHours({}, new Date(2026, 0, 5)), we = D.fmtHours({}, new Date(2026, 0, 3));
    const always = AI.hoursAlways ? ` ${AI.hoursAlways}` : "";
    return (explain ? "No, the mall is not open 24 hours. " : "") +
      `${D.name} is open ${wk} on weekdays (Monday to Friday) and ${we} on Saturday and Sunday. ` +
      (st.open ? `It is open right now, and ${lcFirst(st.detail)}. ` : `It is closed right now, and ${lcFirst(st.detail)}. `) +
      (cin ? `${cin.name} stays open until ${D.fmtHours(cin).split(" – ")[1]}: ${cin.notice} ` : "") + always.trim();
  }

  const ABOUT_MUST = ["malikzeeshannb@gmail.com", "+966-578449807", "github.com/malikzeeshannb-art"];
  const CONTACT_Q = /\b(phone|telephone|mobile|whats ?app|whatsapp|contact|contacts|call (them|it|us)|number|numbers|landline)\b/;
  const NAV_Q = /\b(step by step|step-by-step|guide me|walk me|navigate|navigation|take me|directions?|route|way to|how (do|can|should) (i|we) (get|go|reach|walk)|how to (get|go|reach)|lead me|show me the way|get me to)\b/;

  function hoursLine(u) {
    return `Hours: ${D.fmtHours(u)}. ${statusSentence(u)}` + (u.notice ? " " + u.notice : "");
  }
  function contactAnswer(u) {
    lockOn(u);
    const ct = AM.contactOf && AM.contactOf(u);
    let text;
    if (ct) text = `${bold(u.name)} direct number (WhatsApp and calls, sample number): **${ct.pretty}**. ${hoursLine(u)}`;
    else text = `${bold(u.name)} is a mall facility, so it has no WhatsApp or direct phone line. ${hoursLine(u)} For help, ask at the ${bold(AI.safetyDesk)}.`;
    return { text, primary: u, must: ct ? [ct.pretty] : [], chips: ["Where is it?", "Guide me step by step"] };
  }

  /* ---- step-by-step navigation ---- */
  const NAV_STARTS = [
    [/\b(atrium|centre|center|lifts?|elevators?|main entrance|entrance|main exit|front door|main gate)\b/, "the central atrium / main entrance", "GF"],
    [/\b(parking|car park|basement|my car)\b/, "the parking level", "B2"],
    [/\b(food court)\b/, "the Food Court", "2F"],
    [/\b(cinema)\b/, "the cinema lobby", "3F"],
    [/\b(escalators?)\b/, "the escalators", null]
  ];
  const onFloorUnits = (fid, kind) => (D.getFloor(fid) ? D.getFloor(fid).units : []).filter((x) => x.kind === kind);
  function turnWords(from, to) {                              /* facing the back wall (away from the main entrance) */
    const dx = to[0] - from[0], dy = to[1] - from[1], dist = Math.hypot(dx, dy);
    const walk = dist < 22 ? "a short walk" : dist < 45 ? "a medium walk" : "a longer walk";
    let turn;
    if (Math.abs(dx) < 12) turn = dy < -8 ? "Walk straight ahead toward the back wall" : dy > 8 ? "Turn around and walk back toward the entrance side" : "It is right in front of you";
    else {
      const side = dx < 0 ? "left" : "right";
      turn = `Turn ${side}` + (dy < -15 ? ` and head toward the back ${side} corner` : dy > 15 ? ` and angle back toward the entrance side` : "");
    }
    return `${turn} (${walk}).`;
  }
  const fnm = (fid) => D.getFloor(fid).name;
  function navSteps(u, q) {
    lockOn(u);
    const m = q.match(/\bfrom (?:the |a |an |my )?(.{3,40}?)(?: (?:to|how|get|go|walk)\b|\?| $)/);
    const st = m && NAV_STARTS.find(([re]) => re.test(m[1]));
    const sf = st ? (st[2] || curFloor()) : curFloor();
    const startLabel = st ? st[1] : (sf === "GF" ? "the Main Entrance" : "where your map is now");
    const diff = floorIdx(u.floorId) - floorIdx(sf), n = Math.abs(diff), dir = diff > 0 ? "up" : "down";
    const accessible = test(q, /\b(wheelchair|stroller|pram|lift|elevator|disabled|elderly|accessible)\b/);
    const kind = !accessible && test(q, /\b(escalator|escalators|stairs)\b/) ? "Escalator" : "Lift";   /* lift by default: works for everyone */
    const nb = neighbour(u), fN = D.getFloor(u.floorId);
    const lines = [`Here is how to get to ${bold(u.name)} (${onFloor(fN)}, unit ${u.no}):`, `1. Start: ${startLabel}, ${fnm(sf)}.`];
    let ref;
    if (diff) {
      const a = onFloorUnits(sf, kind)[0] || onFloorUnits(sf, "Lift")[0], b = onFloorUnits(u.floorId, kind)[0] || onFloorUnits(u.floorId, "Lift")[0];
      const k2 = a ? a.kind : kind;
      lines.push(`2. Walk toward ${a ? `${a.name} (${spotWords(a)})` : AI.centre}.`);
      lines.push(`3. Take the ${k2.toLowerCase()} ${n === 1 ? "one floor" : n + " floors"} ${dir} to ${fnm(u.floorId)}${k2 === "Escalator" && n > 1 ? " (step off and follow the escalator at each level)" : ""}${k2 === "Lift" ? ". Lifts are step-free." : ". Prefer the lift? It is nearby."}`);
      ref = b ? b.center : [50, 50];
      lines.push(`4. ${turnWords(ref, u.center)}`);
    } else {
      const from = (st && st[2] === "GF" || (!st && sf === "GF")) ? [50, 92] : [50, 50];
      lines.push(`2. You are already on the right floor. ${sf === "GF" && !st ? "Face the shops, away from the entrance" : "Face the back wall"}.`);
      lines.push(`3. ${turnWords(from, u.center)}`);
      lines.push(`4. No lift or escalator needed.`);
    }
    lines.push(`5. Arrive: ${bold(u.name)} is ${spotWords(u)}${nb ? ", next to " + nb : ""}, unit ${u.no}. ${D.statusOf(u).open ? "" : "It is closed right now. "}I've switched the map to ${fnm(u.floorId)} and pinned it.`);
    return { text: lines.join("\n"), primary: u, focus: u, must: [u.no], chips: ["What time does it close?", "Nearest washroom"] };
  }

  function topicAnswer(t) {
    const units = (t.units || []).map(unitByName).filter(Boolean);
    const res = { text: t.a(kbCtx), chips: [], topicUnit: units[0] || null };
    if (units.length === 1) res.primary = units[0];
    else if (units.length > 1) res.others = units.slice(0, 4);
    if (LOCKING.has(t.id) && units[0]) {
      const lock = t.id === "valetvslost" ? unitByName("Lost & Found") : units[0];
      lockOn(lock); res.primary = lock; res.others = units.filter((u) => u !== lock);
    } else { if (F) F.clear(); if (units[0]) mall.last = units[0]; }
    return res;
  }

  function reply0(raw, q0) {
    const q = q0 || norm(raw);

    if (SELF_HARM.test(q)) return offTopic(raw, q);

    /* mall-wide questions ("is the mall open 24 hours?", "I lost my phone", "valet or lost and found?") */
    const T = topicFor(q);
    const top0 = findMatches(q)[0];
    const named = top0 && top0.score >= 10 && top0.how === "name";
    /* "where is this mall / who made this?" -> the demo + portfolio pitch (never changes the topic lock) */
    if (T && T.id === "about") { const keep = F && F.get(); return { text: T.a(kbCtx), must: ABOUT_MUST, chips: keep ? ["Is it open now?"] : SUGGEST, focus: keep || null }; }
    /* a shop's phone / WhatsApp number comes together with its opening hours */
    if (CONTACT_Q.test(q) && !/\b(unit|floor|shop|room|table|house) (number|no)\b/.test(q) && !/\b(lost|lose|losing|forgot|forgotten|left|found|missing)\b/.test(q)) {
      const who = named ? top0.u : (F && F.get()) || (mall.last && /\b(it|its|they|them|their|this|that|there)\b/.test(q) ? mall.last : null);
      if (who) return contactAnswer(who);
    }
    /* step-by-step guidance */
    if (NAV_Q.test(q) && !/\b(nearest|closest|nearby)\b/.test(q)) {
      const who = (F && F.get() && /\b(it|there|this|that|them)\b/.test(q) ? F.get() : null) || (named ? top0.u : null) || (!named && mall.last && /\b(it|there|this|that)\b/.test(q) ? mall.last : null);
      if (who) return navSteps(who, q);
    }
    if (T && T.id === "mallhours") {
      const keep = F && F.get();
      return { text: kbCtx.hours(test(q, /\b(24|round the clock|all night|all day|always)\b/)), chips: keep ? ["Is it open now?", "Where is it exactly?"] : SUGGEST, focus: keep || null };
    }
    const pointsBack = F && F.get() && /\b(it|its|this|that|there|here|they|them|their)\b/.test(q);
    const attribute = F && F.get() && FOCUS_FIRST.has(T && T.id);       /* "what is your return policy?" is about the shop we are on */
    const feeQ = !pointsBack && /\b(how much|fee|fees|cost|costs|charges?|rates?|price|prices|pay|free)\b/.test(q) && /^(parking|carservice|valet)$/.test(T ? T.id : "");
    if (T && (STRONG_TOPICS.has(T.id) || feeQ || (!named && !pointsBack && !attribute))) return topicAnswer(T);

    /* topic lock: stay on the active shop unless the user names another one or clearly switches */
    if (F && F.get()) {
      const top = findMatches(q)[0];
      const relative = top && F.isFac(q) && /\b(nearest|closest|near|nearby)\b/.test(q);   /* "nearest washroom" = nearest to this shop */
      const other = top && top.how === "name" && top.u !== F.get() && !relative && (top.score >= 30 || (top.score >= 10 && !pointsBack));   /* "how do I reach it from the parking" is not a switch */
      if (!other) { const r = F.handle(raw, q); if (r) return r; }
    }

    const talk = smallTalk(q);
    if (talk) return talk;

    let matches = findMatches(q);
    const nameHit = matches.length && matches[0].score >= 10 && matches[0].how === "name";
    const topicHit = TOPICS.some((t) => t.re.test(q)) || !!arithmetic(raw);

    /* an everyday question that is not about the mall */
    if (!nameHit && topicHit && !(matches.length && matches[0].score >= 5 && MALL_INTENT.test(q))) return offTopic(raw, q);

    /* "it" / "there" / "that place" -> the last place we talked about */
    if (!matches.length && mall.last && test(q, /\b(it|there|that|that place|that shop|that store|this place)\b/))
      return answerUnit(mall.last, q);

    const fid = floorMention(q);

    /* "what are the weekend timings?" with no place named: the mall's hours */
    if (AI.kb && !(F && F.get()) && !(matches.length && matches[0].how !== "desc") && test(q, /\b(open|opening|close|closing|hours|timing|timings|time)\b/) && test(q, /\b(weekend|saturday|sunday|friday|weekday|weekdays|today|tomorrow|when|what|timing|timings|hours)\b/))
      return { text: kbCtx.hours(false), chips: SUGGEST };

    /* a floor this facility does not have: "what is on 2F?" in a 2-floor gym */
    if (!fid && !nameHit && test(q, /\b(([0-9]|one|two|three|four|five)(st|nd|rd|th)? (floor|level)|[0-9]f|b[0-9]|basement)\b/))
      return { text: `${D.name} only has ${D.floors.length === 1 ? "one floor" : D.floors.length + " floors"}: ${list(D.floors.map((f) => f.name))}. Want to see what's on ${D.floors.length === 1 ? "it" : "one of them"}?`, chips: D.floors.slice(0, 3).map((f) => "What is on " + f.id + "?") };
    const wantsOpenNow = test(q, /\b(open now|currently open|still open|open right now|open today|open at the moment)\b/);

    /* floor + a kind of place: "coffee on 2F" */
    if (fid && matches.length && !nameHit) {
      const onThat = matches.filter((m) => m.u.floorId === fid);
      if (onThat.length) matches = onThat;
    }

    /* "what is on the 2nd floor?" */
    if (fid && (!matches.length || (!nameHit && matches.every((m) => m.how === "desc"))) &&
        test(q, /\b(what|which|anything|list|show|shops|stores|there|have|else|all|on|in)\b/))
      return answerFloor(fid);

    if (wantsOpenNow && matches.length) {
      const open = matches.filter((m) => D.statusOf(m.u).open && !m.u.isFacility);
      if (open.length) {
        const best = open[0].u;
        return open.length === 1 ? answerUnit(best, q) : answerGroup(open, q, "places open right now");
      }
      return { text: "Hmm, nothing matching that is open at the moment. Want me to check the opening times for it?", chips: SUGGEST };
    }

    if (!matches.length) {
      if (test(q, /\b(open|close|closing|timing|timings|hours|time)\b/) && !mall.last) return { text: mallHoursAnswer(false), chips: SUGGEST };
      if (test(q, /\b(open|close|closing|timing|timings|hours|time|until|till)\b/) && mall.last) return answerUnit(mall.last, q);
      /* asked for a specific thing we do not have: "where is McDonald's" */
      const want = raw.match(/(?:where(?:'s| is| can i find)?|find|looking for|is there (?:a |an )?|do you have (?:a |an )?)\s+(?:the |a |an )?([a-z0-9'&\- ]{3,30})\??$/i);
      if (want && !TOPICS.some((t) => t.re.test(q)) && MALL_INTENT.test(q))
        return { text: `I looked, but I can't see "${want[1].trim()}" in the directory. It may not be here, or it might be listed under a different name. I can show you what is on each floor, or help you find a place or service. What would be most useful?`, chips: SUGGEST };
      return offTopic(raw, q);
    }

    const best = matches[0];
    const strong = best.score >= 10 && best.how === "name";
    const group = strong ? [best] : matches.filter((m) => m.score >= best.score && m.how !== "desc").slice(0, 8);
    if (!group.length || group.length === 1) return answerUnit(best.u, q);
    const label = best.how === "phrase" ? PHRASES.find((p) => p.re.test(q)).label : null;
    return answerGroup(group, q, label);
  }

  /* topic lock helper (js/ai-focus.js) */
  F = AM.aiFocus.init({
    navSteps, contactAnswer, pick, bold, onFloor, describeWhere, neighbour, statusSentence, curFloor, floorName, spotWords, info, answerUnit,
    floorIdx, topicFor, unitByName, lockOn,
    suggest: () => SUGGEST,
    isOffTopic: (raw, q) => TOPICS.some((t) => t.re.test(q)) || !!arithmetic(raw)
  });

  /* ======================================================================
     8. CHAT CARD UI
     ====================================================================== */
  const thread = [];                                         /* {role, html, chips} */
  let timer, last = null;

  /* bold, line breaks, and tappable links / e-mail / phone numbers (text is escaped first, so this is safe) */
  const fmt = (s) => esc(s)
    .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
    .replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g, '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/([\w.+-]+@[\w-]+\.[\w.-]+[\w])/g, '<a href="mailto:$1">$1</a>')
    .replace(/(\+966-578449807)/g, '<a href="https://wa.me/966578449807" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/\n/g, "<br>");

  const closedTag = (u) => (D.statusOf(u).open ? "" : ` <em class="closed-badge">Closed</em>`);

  function chipsHTML(res) {
    const parts = [];
    if (res.primary) parts.push(`<button class="ai-action primary" type="button" data-details="${res.primary.id}">View details</button>`);
    (res.others || []).forEach((u) => parts.push(`<button class="ai-action" type="button" data-goto="${u.id}">${esc(u.short)} · ${u.floorId}${closedTag(u)}</button>`));
    (res.chips || []).forEach((c) => {
      if (typeof c === "string") parts.push(`<button class="ai-action" type="button" data-ask="${esc(c)}">${esc(c)}</button>`);
      else { const cu = D.getUnit(c.goto); parts.push(`<button class="ai-action" type="button" data-goto="${c.goto}">${esc(c.label)}${cu ? closedTag(cu) : ""}</button>`); }
    });
    return parts.length ? `<div class="ai-actions">${parts.join("")}</div>` : "";
  }

  function render(typing) {
    const items = thread.slice(-8).map((m, i, arr) => {
      if (m.role === "user") return `<div class="msg user"><p>${esc(m.text)}</p></div>`;
      const isLast = i === arr.length - 1 && !typing;
      return `<div class="msg bot"><p>${fmt(m.text)}</p>${isLast ? chipsHTML(m.res) : ""}</div>`;
    });
    if (typing) items.push(`<div class="msg bot"><div class="typing" aria-label="Typing"><i></i><i></i><i></i></div></div>`);
    el.thread.innerHTML = items.join("");
    el.thread.scrollTop = el.thread.scrollHeight;
  }

  function openCard() { bus.emit("ai:open"); el.card.classList.add("open"); }
  function closeCard() { el.card.classList.remove("open"); clearTimeout(timer); }

  /* switch floor if needed, then pulse the pin(s) */
  function showOnMap(u, also) {
    return AM.map.setFloor(u.floorId).then(() => AM.map.highlight(u.id, { also: also || [], y: 0.62 }));
  }

  function deliver(res) {
    last = res;
    thread.push({ role: "bot", text: res.text, res });
    render(false);
    if (res.floor) AM.map.setFloor(res.floor);
    if (res.primary) {
      showOnMap(res.primary, res.also).then(() => {
        if (res.open) setTimeout(() => AM.ui.openSheet(res.primary), 700);   /* "tell me about X" opens the card */
      });
    }
  }

  let seq = 0;
  function ask(text) {
    const q = text.trim();
    if (!q) return;
    clearTimeout(timer);
    const my = ++seq;
    const history = thread.slice(-6).map((m) => ({ role: m.role === "user" ? "user" : "bot", text: m.text }));
    thread.push({ role: "user", text: q });
    openCard();
    render(true);
    const res = reply(q);                                  /* local engine always runs: keeps lock, map pin, chips */
    const wait = Math.min(1700, 450 + res.text.length * 9);      /* longer answers take a moment, like typing */
    const t0 = Date.now();
    const G = AM.gemini;
    if (G && !res.off && G.enabled()) {
      /* Gemini first; any failure silently keeps the local text */
      G.ask(q, res, history).catch(() => null).then((t) => {
        if (my !== seq) return;                            /* a newer question replaced this one */
        if (t) res.text = t;
        timer = setTimeout(() => deliver(res), Math.max(0, wait - (Date.now() - t0)));
      });
    } else {
      timer = setTimeout(() => deliver(res), wait);
    }
  }

  el.input.addEventListener("input", () => { el.send.disabled = !el.input.value.trim(); });
  el.form.addEventListener("submit", (e) => {
    e.preventDefault();
    ask(el.input.value);
    el.input.value = "";
    el.send.disabled = true;
  });
  el.close.addEventListener("click", closeCard);

  el.thread.addEventListener("click", (e) => {
    const a = e.target.closest("[data-ask]");
    if (a) { ask(a.dataset.ask); return; }
    const d = e.target.closest("[data-details]");
    if (d) { const u = D.getUnit(d.dataset.details); if (u) AM.ui.openSheet(u); return; }
    const g = e.target.closest("[data-goto]");
    if (g) { const u = D.getUnit(g.dataset.goto); if (u) { lockOn(u); showOnMap(u, []); } }
  });

  bus.on("sheet:open", (u) => { if (u) lockOn(u); closeCard(); });
  bus.on("search:open", closeCard);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && el.card.classList.contains("open")) closeCard();
  });

  /* "Topic: Nike x" bar: shows what the assistant is locked on; x ends the lock */
  const topicBar = document.createElement("div");
  topicBar.className = "ai-topic"; topicBar.hidden = true;
  topicBar.innerHTML = `<span class="ai-topic-l">Topic</span><b class="ai-topic-n"></b><span class="ai-topic-s"></span><button type="button" class="ai-topic-x" aria-label="End this topic">&times;</button>`;
  el.thread.parentNode.insertBefore(topicBar, el.thread);
  function paintTopic() {
    const u = F.get();
    topicBar.hidden = !u;
    if (!u) return;
    $(".ai-topic-n", topicBar).textContent = u.name;
    $(".ai-topic-s", topicBar).innerHTML = D.statusOf(u).open ? "" : `<em class="closed-badge">Closed</em>`;
  }
  F.onChange(paintTopic);
  bus.on("clock:changed", paintTopic);
  $(".ai-topic-x", topicBar).addEventListener("click", () => { F.clear(); });

  /* exposed for testing */
  AM.ai = { reply, ask, _ctx: mall, topic: F };
})();
