/* AI CONFIG  (loaded before js/ai-gemini.js)
   -----------------------------------------------------------------------
   The assistant works with NO key: it silently uses the built-in local engine
   (ai-mock + ai-nlu + ai-focus). Add a Gemini key only if you want the LLM.

   SECURITY (read this):
   * A key placed in browser code is PUBLIC. Anyone can open DevTools and copy it.
   * NEVER commit a real key to git. Keep this file's key empty in the repo and
     set the key only on the deployed copy, or use localStorage (see below).
   * In Google AI Studio / Cloud Console, restrict the key by HTTP referrer
     (your site's domain only) and by API (Generative Language API only),
     and set a low quota / budget alert.
   * Best practice for a public site: leave geminiApiKey empty and set `proxyUrl`
     to a tiny server endpoint of yours that holds the key and forwards the
     request (same JSON body as Gemini generateContent). Then no key is exposed.

   Ways to give the key (first one found wins):
     1. window.MALL_AI_CONFIG.geminiApiKey   (below)
     2. localStorage "MALL_GEMINI_KEY"       (for testing: set it in DevTools)
*/
window.MALL_AI_CONFIG = Object.assign({
  geminiApiKey: "",                 /* <-- leave empty in the repo */
  model: "gemini-2.5-flash",        /* any Gemini model id your key can use */
  proxyUrl: "",                     /* optional: your own endpoint instead of calling Google directly */
  timeoutMs: 8000,                  /* slower than this = silent fallback to local AI */
  cooldownMs: 120000,               /* after quota / auth errors, skip Gemini for this long */
  enabled: true                     /* false = always use the local engine */
}, window.MALL_AI_CONFIG || {});
