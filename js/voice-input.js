/* ==========================================================================
   js/voice-input.js
   Real voice input for the assistant bar (the mic button, #micBtn).

   How it works
   - Uses the browser's Web Speech API (SpeechRecognition / webkitSpeechRecognition).
   - Tap the mic: it listens. What you say appears live in the input box. When
     you stop talking, the text is sent to the assistant automatically.
     Tap again while listening to stop and send what was heard.
   - Shows a red pulsing mic while listening, and a short status in the input.
   - Language: ai.voiceLang in the facility data, otherwise the browser language.

   Good to know
   - Chrome / Edge / Safari support it. Firefox does not: the button then shows a
     friendly message instead of breaking. A MediaRecorder fallback cannot turn
     speech into text without a server, so it is deliberately not used.
   - Chrome sends the audio to Google for recognition and needs a secure page
     (https:// or http://localhost / 127.0.0.1). A plain http:// address on a
     phone will be refused by the browser: that is a browser rule, not a bug.
   Events heard: sheet:open, search:open (stops listening)
   ========================================================================== */
(function () {
  "use strict";

  const AM = window.AreaMap;
  const D = AM.data;
  const $ = (s) => document.querySelector(s);
  const mic = $("#micBtn"), input = $("#aiInput"), send = $("#sendBtn");
  if (!mic || !input) return;

  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const toast = (m) => AM.ui && AM.ui.toast ? AM.ui.toast(m) : null;
  const idle = input.placeholder;

  let rec = null, listening = false, heard = "", sentByUs = false;

  function paint(on, hint) {
    listening = on;
    mic.classList.toggle("is-listening", on);
    mic.setAttribute("aria-pressed", on ? "true" : "false");
    mic.setAttribute("aria-label", on ? "Stop listening" : "Voice input");
    input.classList.toggle("is-listening", on);
    input.placeholder = on ? (hint || "Listening… speak now") : idle;
  }

  const ERRORS = {
    "not-allowed": "Microphone access is blocked. Allow it in your browser's site settings.",
    "service-not-allowed": "Voice input is not allowed on this page or browser.",
    "no-speech": "I didn't hear anything. Tap the mic and try again.",
    "audio-capture": "No microphone found.",
    "network": "Voice recognition needs an internet connection.",
    "language-not-supported": "This language is not supported for voice input."
  };

  function finish() {
    const text = heard.trim();
    paint(false);
    rec = null;
    if (text && !sentByUs) {
      sentByUs = true;
      input.value = text;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      if (AM.ai && AM.ai.ask) { AM.ai.ask(text); input.value = ""; send.disabled = true; }
    }
    sentByUs = false;
    heard = "";
  }

  function start() {
    if (!SR) {
      mic.dataset.unsupported = "1";
      toast("Voice input isn't supported in this browser. Try Chrome, Edge or Safari, or type your question.");
      return;
    }
    if (window.isSecureContext === false) {
      toast("Voice input needs a secure page (https or localhost).");
      return;
    }
    try {
      rec = new SR();
      rec.lang = (D.ai && D.ai.voiceLang) || navigator.language || "en-US";
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;
      heard = ""; sentByUs = false;

      rec.onstart = () => paint(true);
      rec.onresult = (e) => {
        let text = "";
        for (let i = 0; i < e.results.length; i++) text += e.results[i][0].transcript;
        heard = text;
        input.value = text;
        send.disabled = !text.trim();
      };
      rec.onerror = (e) => {
        const msg = ERRORS[e.error];
        if (e.error !== "aborted" && msg) toast(msg);
        if (e.error === "not-allowed" || e.error === "service-not-allowed") heard = "";
      };
      rec.onend = finish;
      paint(true, "Starting microphone…");
      rec.start();
    } catch (err) {
      paint(false);
      rec = null;
      toast("Couldn't start voice input. Please type your question.");
    }
  }

  function stop(discard) {
    if (!rec) return;
    if (discard) { heard = ""; sentByUs = true; }
    try { rec.stop(); } catch (_) { finish(); }
  }

  mic.addEventListener("click", () => (listening ? stop(false) : start()));
  if (!SR) mic.dataset.unsupported = "1";

  /* stop quietly when something else takes over the screen */
  AM.bus.on("sheet:open", () => stop(true));
  AM.bus.on("search:open", () => stop(true));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") stop(true); });

  AM.voice = { supported: !!SR, start, stop: () => stop(false), isListening: () => listening };
})();
