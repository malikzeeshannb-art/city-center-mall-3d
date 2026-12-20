/* ==========================================================================
   js/ai-focus.js
   Topic lock for the AI assistant: once you talk about one shop / brand, the
   assistant stays on it for as many follow-up questions as you like ("what
   time does it close?", "is it open on Sunday?", "what do they sell?",
   "where is the nearest washroom?" ...) and only moves when you clearly
   switch (you name another place, say "something else", "find me a ...",
   "never mind", or press the Topic chip's x).

   It does NOT call any API. It answers from the unit's own data (hours,
   position, description, WhatsApp rule) and is honest when it has no data
   (prices, offers, crowds, reviews).

   Used by js/ai-mock.js, which hands over its small helper functions:
     AreaMap.aiFocus.init(helpers)  -> { get, set, clear, handle(raw, q, ctx) }
   handle() returns a reply object, or null when the question is not about the
   locked topic and the normal assistant should answer instead.
   ========================================================================== */
(function () {
  "use strict";

  const AM = window.AreaMap;
  const D = AM.data;

  /* words that mean "I am changing topic" */
  const SWITCH = /\b(something else|another (shop|store|place|one|brand)|different (shop|store|place|brand)|other (shops|stores|places|options|brands)|new topic|change (the )?(topic|subject)|forget (it|that)|never ?mind|start over|reset|instead)\b/;
  /* a request that starts a fresh search (only counts when it does not point back at the locked place) */
  const FRESH = /^ ?(find|show me|take me|i('m| am) looking for|looking for|where can i (find|get|buy|eat)|where (is|are) (a|an|the) |is there (a|an) |do you have (a|an) |any )/;
  const POINTS_BACK = /\b(it|its|it's|this|that|there|here|they|them|their|theirs|the (shop|store|place|brand|outlet|branch))\b/;

  const FAC = [
    [/\b(wash ?rooms?|toilets?|rest ?rooms?|bath ?rooms?|wc|loo)\b/, "washroom", (u) => u.kind === "Washroom"],
    [/\b(lifts?|elevators?)\b/, "lift", (u) => u.kind === "Lift"],
    [/\b(escalators?)\b/, "escalator", (u) => u.kind === "Escalator"],
    [/\b(exits?|way out)\b/, "exit", (u) => u.kind === "Exit"],
    [/\b(parking|car park)\b/, "parking area", (u) => /^Parking/.test(u.kind)],
    [/\b(prayer|pray|mosque|musalla)\b/, "prayer area", (u) => /^Prayer/.test(u.kind)],
    [/\b(security|help desk|information)\b/, "security desk", (u) => u.kind === "Security"],
    [/\b(atm|money exchange|cash)\b/, "money exchange", (u) => u.kind === "Finance"],
    [/\b(baby care|baby|diaper|nappy)\b/, "baby care washroom", (u) => u.kind === "Washroom" && /baby/i.test(u.desc)],
    [/\b(pharmacy|chemist)\b/, "pharmacy", (u) => u.kind === "Pharmacy"],
    [/\b(food|eat|restaurant|coffee|cafe|snack|drink|hungry)\b/, "place to eat", (u) => u.cat === "food" && !u.isFacility]
  ];
  const DAYS = [["sunday", 0], ["monday", 1], ["tuesday", 2], ["wednesday", 3], ["thursday", 4], ["friday", 5], ["saturday", 6],
                ["sun", 0], ["mon", 1], ["tue", 2], ["wed", 3], ["thu", 4], ["fri", 5], ["sat", 6], ["weekend", 6]];

  function init(h) {
    const { pick, bold, onFloor, describeWhere, neighbour, statusSentence, curFloor, floorName } = h;
    let focus = null;
    const subs = [];
    const get = () => focus;
    const notify = () => subs.forEach((f) => f(focus));
    const set = (u) => { if (focus !== u) { focus = u || null; notify(); } };
    const clear = () => set(null);

    const names = (u) => [u.name, u.short].filter(Boolean).map((s) => s.toLowerCase());
    const mentionsFocus = (q) => !!focus && names(focus).some((n) => q.includes(" " + n + " ") || q.includes(n));

    function dateForDay(day) {                       /* next date with that weekday (today counts) */
      const d = new Date(AM.now()); d.setHours(12, 0, 0, 0);
      while (d.getDay() !== day) d.setDate(d.getDate() + 1);
      return d;
    }
    function dayAsked(q) {
      const hit = DAYS.find(([n]) => new RegExp("\\b" + n + "\\b").test(q));
      if (hit) return { day: hit[1], name: hit[0] === "weekend" ? "the weekend" : hit[0][0].toUpperCase() + hit[0].slice(1) };
      if (/\btomorrow\b/.test(q)) { const d = new Date(AM.now()); d.setDate(d.getDate() + 1); return { day: d.getDay(), name: "tomorrow" }; }
      return null;
    }

    const info = (u) => h.info(u);

    /* "what about the gents?" while on the Ladies Prayer Room (and the other way round) */
    function sibling(u, q) {
      const male = /\b(gents|gent|mens|men|male|man|boys)\b|men's/.test(q), female = /\b(ladies|lady|women|womens|female|woman|girls)\b/.test(q);
      const isF = /ladies|women/i.test(u.name), isM = /men's|gents/i.test(u.name);
      if (!(isF || isM) || (male && female) || !(male || female)) return null;
      if ((male && isM) || (female && isF)) return null;
      return D.allUnits().find((x) => x !== u && x.kind === u.kind && (male ? /men's/i.test(x.name) : /ladies/i.test(x.name))) || null;
    }

    const STARTS = [
      [/\b(atrium|centre|center|lifts?|elevators?|main entrance|entrance|main exit|front door|main gate)\b/, "the central atrium / main entrance", "GF"],
      [/\b(parking|car park|basement|my car)\b/, "the parking level", "B2"],
      [/\b(food court)\b/, "the Food Court", "2F"],
      [/\b(cinema)\b/, "the cinema lobby", "3F"],
      [/\b(escalators?)\b/, "the escalators", null]
    ];
    function fromDirections(u, q) {
      const m = q.match(/\bfrom (?:the |a |an |my )?(.{3,40}?)(?: (?:to|how|get|go|walk)\b|\?| $)/);
      if (!m) return null;
      const start = STARTS.find(([re]) => re.test(m[1]));
      if (!start) return null;
      if (h.navSteps) return h.navSteps(u, q);
      const sf = start[2] || h.curFloor();
      const diff = h.floorIdx(u.floorId) - h.floorIdx(sf), n = Math.abs(diff);
      const where = `${bold(u.name)} is ${h.spotWords(u)}${h.neighbour(u) ? ", next to " + h.neighbour(u) : ""} (unit ${u.no}).`;
      const step = !diff ? `You are on the same floor, so just walk across.`
        : `Take the lift or the escalators ${n === 1 ? "one floor" : n + " floors"} ${diff > 0 ? "up" : "down"} to ${onFloor(D.getFloor(u.floorId))}.`;
      return { text: `From ${start[1]}: ${step} ${where}`, primary: u, focus: u, chips: ["What time does it close?", "Nearest washroom"] };
    }

    const STOPW = new Set("what does this that with have from your about they them their there where which when will would could should please tell more also just like want need know]".split(" "));
    function snippet(u, q) {
      const i = info(u);
      const sentences = [u.desc, i.policy, i.tips, i.menu, i.access, i.tier].filter(Boolean).join(" ").split(/(?<=[.!?])\s+/);
      const toks = q.split(" ").filter((t) => t.length >= 4 && !STOPW.has(t)).map((t) => t.replace(/(ing|es|s)$/, ""));
      let best = null, bs = 0;
      sentences.forEach((sn) => { const l = sn.toLowerCase(); const sc = toks.filter((t) => t.length >= 3 && l.includes(t)).length; if (sc > bs) { bs = sc; best = sn; } });
      return bs ? best : null;
    }

    function kbAnswer(u, q) {
      const i = info(u), f = (i.faq || []).find((x) => x.re.test(q));
      if (f) return { text: f.a + (u.notice && /cinema/i.test(u.kind) ? "" : ""), focus: u, chips: more(u) };
      if (!/\b(contact|whats ?app|call|phone|reach|email)\b/.test(q) && /\b(policy|policies|rule|rules|allowed|permit|permitted|can i|can we|age|dress|condition|conditions|terms|refund|refunds|return|returns|exchange|warranty|receipt|book|booking|reserve|reservation|appointment|walk ?in|rent|how does it work|how do i)\b/.test(q)) {
        const t = [i.policy, i.tips].filter(Boolean).join(" ");
        return t ? { text: `${bold(u.name)}: ${t}`, focus: u, chips: more(u) } : honest(u, "its written rules", "Policies are set by the shop, so it's best to ask there.");
      }
      if (/\b(tier|budget|affordable|premium|luxury|range|fee|fees|charge|charges|membership|entry fee|per hour|per game|ticket price|how much|price|prices|cost|costs|pricing|rate|rates)\b/.test(q)) {
        return i.tier ? { text: `${bold(u.name)}: ${i.tier}`, focus: u, chips: more(u) } : honest(u, "its price range");
      }
      if (/\b(wheelchair|accessible|accessibility|step[- ]free|stroller|elderly|disabled|handicap|ramp|lift access|how (do i|to) get up)\b/.test(q)) {
        const t = i.access || (u.floorId === "GF" ? "It is on the Ground Floor, step-free from the main entrance." : `Use the lift to ${onFloor(D.getFloor(u.floorId))}: lifts are step-free.`);
        return { text: `${bold(u.name)}: ${t}`, focus: u, chips: more(u) };
      }
      if (/\b(menu|serve|serves|vegetarian|vegan|halal|breakfast|lunch|dinner|dessert|drinks|coffee|snacks)\b/.test(q) && (u.cat === "food" || i.menu)) {
        return { text: `${bold(u.name)}: ${i.menu || u.desc} The menu board at the counter lists every item and price.`, focus: u, chips: more(u) };
      }
      if (/\b(tips?|advice|best time|busiest|quiet|crowd)\b/.test(q) && i.tips) return { text: `${bold(u.name)}: ${i.tips}`, focus: u, chips: more(u) };
      return null;
    }

    const asks = (u) => [`Is it open now?`, `Where is it exactly?`, `What do they sell?`].slice(0, 3);
    const more = (u) => {
      const c = ["What time does it close?", "Where exactly is it?", "What do they sell?"];
      if (D.canWhatsApp(u)) c.push("How can I contact them?");
      return c;
    };

    /* ---------- individual answers ---------- */
    function hours(u, q) {
      const d = dayAsked(q);
      let text;
      if (d) {
        const sp = D.spanFor(u, d.day);
        text = sp ? `On ${d.name === "tomorrow" ? "tomorrow" : d.name}, ${bold(u.name)} is open ${D.fmtHours(u, dateForDay(d.day))}.`
                  : `${bold(u.name)} is open 24 hours.`;
        if (d.name === "the weekend") text = `At the weekend (Saturday and Sunday), ${bold(u.name)} is open ${D.fmtHours(u, dateForDay(6))}.`;
      } else {
        text = `${bold(u.name)} is open ${D.fmtHours(u)} today. ${statusSentence(u)}`;
        const note = D.hoursNote(u);
        if (note && /\b(weekend|week ?end|late|midnight|after)\b/.test(q)) text += ` (${note}.)`;
      }
      if (u.notice) text += " " + u.notice;
      return { text, focus: u, chips: ["Where is it exactly?", "What do they sell?"] };
    }
    function where(u, q) {
      const nb = /\b(next to|near|beside|close to|neighbou?rs?|around)\b/.test(q) && !/\b(nearest|closest)\b/.test(q);
      let text = describeWhere(u);
      if (nb) { const n = neighbour(u); text += n ? ` It is next to ${n}.` : ""; }
      return { text, primary: u, focus: u, chips: ["What time does it close?", "What do they sell?"] };
    }
    function sells(u, q) {
      const word = (q.match(/\b(?:have|sell|stock|carry|get|buy|offer)\s+(?:any\s+|some\s+|a\s+|an\s+)?([a-z]{3,})/) || [])[1];
      let text = `${bold(u.name)} (${u.kind}): ${u.desc}`;
      if (word && !/^(they|them|you|it|the|this|that|here|what|there)$/.test(word)) {
        const inList = u.desc.toLowerCase().includes(word.replace(/s$/, ""));
        text += inList ? ` Yes, "${word}" is part of what they list.`
                       : ` I can't confirm "${word}", because I only know the short description above, not live stock.` + (D.canWhatsApp(u) ? " You can ask them on WhatsApp from the details card." : "");
      }
      return { text, focus: u, chips: ["What time does it close?", "Where is it exactly?"] };
    }
    function contact(u) {
      if (D.canWhatsApp(u))
        return { text: `You can message ${bold(u.name)} on WhatsApp. Open the details card and tap the green WhatsApp button, and I'll pre-write the message for you.`, primary: u, focus: u, chips: ["What time does it close?"] };
      return { text: `${bold(u.name)} is a ${u.isFacility ? "mall facility" : "service point"}, so it has no WhatsApp line. For help, ask at the Security Office.`, focus: u, chips: ["Where is it exactly?"] };
    }
    function honest(u, what, alt) {
      return { text: `I don't have ${what} for ${bold(u.name)}. I only know what is in the directory: where it is, its hours and what it sells.${alt ? " " + alt : ""}`, focus: u, chips: ["What do they sell?", "What time does it close?"] };
    }
    function nearestFac(u, q) {
      const f = FAC.find(([re]) => re.test(q));
      if (!f) return null;
      const here = D.allUnits().filter((x) => f[2](x) && x !== u);
      if (!here.length) return { text: `I couldn't find a ${f[1]} listed near ${bold(u.name)}. I can show you what's on each floor if that helps.`, focus: u };
      const fi = (x) => D.floors.findIndex((fl) => fl.id === x.floorId);
      const dist = (x) => Math.abs(fi(x) - fi(u)) * 1000 + Math.hypot(x.center[0] - u.center[0], x.center[1] - u.center[1]);
      const best = here.slice().sort((a, b) => dist(a) - dist(b))[0];
      const same = best.floorId === u.floorId;
      return {
        text: `The nearest ${f[1]} to ${bold(u.name)} is ${bold(best.name)}, ${same ? "on the same floor" : onFloor(D.getFloor(best.floorId))}, unit ${best.no}.`,
        primary: best, focus: u, chips: ["Where is " + u.short + " exactly?"].map((s) => "Where is it exactly?")
      };
    }
    function unitNo(u) {
      return { text: `${bold(u.name)} is unit ${bold(u.no)} on the ${floorName(u)}.`, focus: u, chips: ["Where is it exactly?"] };
    }

    /* ---------- the router ---------- */
    function handle(raw, q) {
      if (!focus) return null;
      const u = focus;

      /* greetings / "what can you do" are answered by the normal small talk */
      if (/\b(hi|hello|hey|hiya|salam|salaam|assalam o alaikum|assalamualaikum|bye|goodbye|who are you|what can you do|how are you)\b/.test(q) && q.trim().split(" ").length <= 6) return null;
      if (SWITCH.test(q)) { clear(); return { text: pick(["No problem, we can switch. What would you like to look for now?", "Sure, let's move on. What are you after?"]), chips: h.suggest(), focus: null }; }

      /* thanks / ok */
      if (/\b(thanks|thank you|thx|shukran|jazak|cheers|great|perfect|awesome|nice|cool|ok|okay|alright|got it|good)\b/.test(q) && q.trim().split(" ").length <= 5)
        return { text: pick([`You're welcome! Anything else about ${bold(u.name)}?`, `Glad that helps. Want to know anything more about ${bold(u.name)}?`, `Anytime! I can still tell you more about ${bold(u.name)}, or we can look at something else.`]), focus: u, chips: more(u) };
      if (/^ ?(yes|yeah|yep|sure|please)( please)? ?$/.test(q)) return where(u, q);
      if (/^ ?(no|nope|nothing|that's all|thats all)( thanks| thank you)? ?$/.test(q)) return { text: `Alright! Just ask whenever you need anything. I'll stay on ${bold(u.name)} until you say otherwise.`, focus: u, chips: [] };

      const back = POINTS_BACK.test(q) || mentionsFocus(q);

      /* a contrast: "what about the gents?" */
      const sib = sibling(u, q);
      if (sib) return h.answerUnit(sib, q);

      /* clearly about something else entirely (news, coding, maths ...): the normal assistant answers, the lock stays */
      if (!back && h.isOffTopic(raw, q)) return null;

      /* a fresh search for something else */
      if (FRESH.test(q) && !back) return null;

      const dirs = /\bfrom\b/.test(q) ? fromDirections(u, q) : null;
      if (dirs) return dirs;
      const kbr = kbAnswer(u, q);
      if (kbr) return kbr;

      const fac = FAC.some(([re]) => re.test(q));
      if (/\b(nearest|closest|near|nearby)\b/.test(q) && fac) return nearestFac(u, q);

      if (/\b(open|opens|opening|close|closes|closing|closed|hours|timing|timings|time|times|till|until|late|midnight|weekend|today|tomorrow|schedule|now)\b/.test(q) || dayAsked(q)) return hours(u, q);
      if (/\b(contact|whats ?app|call|phone|number|message|text|reach|inquir|enquir|email|book|reserve|reservation|order)\b/.test(q) && !/\bunit\b/.test(q)) return contact(u);
      if (/\b(price|prices|cost|costs|expensive|cheap|cheaper|sale|sales|discount|discounts|offer|offers|deal|deals|promo|promotion|budget|how much|menu price)\b/.test(q))
        return honest(u, "prices or current offers", D.canWhatsApp(u) ? "The best way to check is to ask them on WhatsApp from the details card." : "");
      if (/\b(crowd|crowded|busy|queue|queues|wait|waiting|review|reviews|rating|ratings|rated|recommend|worth|popular|quality)\b/.test(q))
        return honest(u, "live crowd levels, ratings or reviews", `From the directory, ${lc(u.desc)}`);
      if (/\b(unit number|shop number|unit no|which unit|what unit|unit)\b/.test(q)) return unitNo(u);
      if (/\b(photo|photos|picture|pictures|image|images|pics?|details|detail|card|info|information|more about|tell me more|show me more)\b/.test(q))
        return { text: `Opening the details card for ${bold(u.name)}. It has photos, hours and ${D.canWhatsApp(u) ? "a WhatsApp button" : "its location"}.`, primary: u, open: true, focus: u, chips: more(u) };
      if (/\b(where|located|location|floor|level|find|reach|get there|directions?|way|walk|navigate|route|how do i get|show)\b/.test(q) || /\b(next to|near|beside|close to|neighbou?rs?)\b/.test(q)) return where(u, q);
      if (/\b(sell|sells|selling|offer|offers|have|has|stock|products?|items?|brands?|carry|what is|what's|whats|kind|type|category|about|special|famous|good for|food|wear|buy)\b/.test(q) || back) return sells(u, q);

      /* a different named place is handled by ai-mock before this is called; anything else
         that is not clearly outside the topic stays on the topic */
      if (h.isOffTopic(raw, q)) return null;
      /* any other detail: look for the sentence in what we know about it that shares the most words with the question */
      const hit = snippet(u, q);
      if (hit) return { text: `${bold(u.name)}: ${hit}`, focus: u, chips: more(u) };

      return {
        text: `I'm still on ${bold(u.name)}. I can tell you its hours, where exactly it is, what it sells, how to get there from the atrium or the lifts, its price range or rules, or the nearest washroom, lift, prayer room or exit to it. What would you like to know?`,
        focus: u, chips: more(u)
      };
    }
    const lc = (s) => s.charAt(0).toLowerCase() + s.slice(1);

    return { get, set, clear, handle, isFac: (q) => FAC.some(([re]) => re.test(q)), onChange: (f) => subs.push(f), more };
  }

  AM.aiFocus = { init };
})();
