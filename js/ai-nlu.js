/* ==========================================================================
   js/ai-nlu.js
   Understands messy typing before the assistant thinks about it.

     AreaMap.nlu.prepare(raw) -> { q, fixes }
       q      the lower-cased, cleaned text with spelling fixed
              (" where is the cinma " -> " where is the cinema ")
       fixes  what was changed: [{ from, to }]   (empty when nothing was wrong)

   How a word gets fixed
     1. the facility's typo list    kb.typos   ("walet" -> "valet")
     2. fuzzy match against the words this mall really uses (shop names,
        kinds, synonyms, question words), allowing 1 slip in a short word and
        2 in a long one (a swap of two letters counts as one slip)
   Common English words are never "fixed", so normal sentences stay as typed.

   js/ai-mock.js calls prepare() first, then (if `fixes` is not empty) starts
   its answer with "I think you're asking about ...".
   ========================================================================== */
(function () {
  "use strict";

  const AM = window.AreaMap;
  const D = AM.data;
  const kb = (D.ai && D.ai.kb) || {};
  const TYPOS = kb.typos || {};

  const norm = (s) => " " + s.toLowerCase().replace(/[^a-z0-9é\s&'.\-+*/()%^×÷]/g, " ").replace(/\s+/g, " ").trim() + " ";

  /* question words the assistant understands (so "opning" can become "opening") */
  const BASE = ("open opens opening close closes closing closed hours timing timings time times today tomorrow weekend saturday sunday monday tuesday wednesday thursday friday " +
    "where which what when floor floors level location located direction directions route nearest closest near nearby find looking show take " +
    "washroom washrooms toilet toilets restroom bathroom lift lifts elevator escalator escalators stairs exit exits entrance parking prayer mosque wudu valet lost found " +
    "security pharmacy restaurant restaurants coffee food court cinema movie movies tickets ticket price prices cost cheap expensive menu sell sells wifi internet " +
    "contact whatsapp phone number call photos pictures details baby stroller wheelchair accessible policy refund return midnight gents ladies mens women men").split(" ");

  /* ordinary words that must never be "corrected" into mall words */
  const COMMON = new Set(("about above after again also always another any around because been before being below between both bring built buy can come could does done down during each else enough every " +
    "from give going good great have here into just keep know like little long look made make many maybe more most much must need never next nothing once only other over please really right same shall " +
    "should since some something still such sure take tell than thank thanks that their them then there these they thing think this those though three through today together under until upon very want " +
    "were what when where whether which while whole will with within without would your yours mall shops store stores place places there their these those tomorrow tonight morning evening afternoon " +
    "first second third fourth ground basement building center centre street light white black green small large early later right left front back side upstairs downstairs please nearby around inside outside " +
    "changing change changes changed room rooms rest charge charged charges close closer closed hello hallo salam shop shopping kids kid child children help helps hungry thirsty tired family friend friends order orders").split(" "));

  let vocab = null;
  function buildVocab() {
    const set = new Set(BASE);
    D.allUnits().forEach((u) => {
      [u.name, u.short, u.kind].forEach((s) => s && norm(s).trim().split(" ").forEach((w) => { if (w.length >= 4) set.add(w.replace(/'s$/, "")); }));
    });
    Object.values(kb.aliases || {}).forEach((l) => l.forEach((a) => a.split(" ").forEach((w) => { if (w.length >= 4) set.add(w); })));
    (AM.nlu._extra || []).forEach((w) => w.length >= 4 && set.add(w));
    vocab = Array.from(set).filter((w) => !COMMON.has(w));
  }

  /* Damerau-Levenshtein: a swap of two neighbouring letters counts as one slip */
  function dist(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    const d = [];
    for (let i = 0; i <= a.length; i++) { d[i] = [i]; }
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++)
      for (let j = 1; j <= b.length; j++) {
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    return d[a.length][b.length];
  }

  function fuzzy(tok) {
    if (tok.length < 5 || COMMON.has(tok) || /\d/.test(tok)) return null;
    if (vocab.includes(tok)) return null;
    const max = tok.length >= 8 ? 2 : 1;
    let best = null, bd = 9, tie = false;
    for (const w of vocab) {
      const d = dist(tok, w, max);
      if (d > max) continue;
      if (d < bd) { bd = d; best = w; tie = false; } else if (d === bd && w !== best) tie = true;
    }
    return best && !tie ? best : null;
  }

  function prepare(raw) {
    if (!vocab) buildVocab();
    const fixes = [];
    const out = norm(raw).trim().split(" ").map((tok) => {
      const bare = tok.replace(/^['.\-]+|['.\-]+$/g, "");
      if (!bare) return tok;
      const t = Object.prototype.hasOwnProperty.call(TYPOS, bare) ? TYPOS[bare] : fuzzy(bare);
      if (t && t !== bare) { fixes.push({ from: bare, to: t }); return t; }
      return tok;
    });
    return { q: " " + out.join(" ").replace(/\s+/g, " ").trim() + " ", fixes };
  }

  AM.nlu = { prepare, norm, dist, _extra: [] };
})();
