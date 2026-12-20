# City Center Mall — Interactive 3D Map & AI Wayfinding Assistant

An interactive 3D architectural web experience and intelligent indoor wayfinding assistant built for **City Center Mall** by **Malik Zeeshan**.

> **Note:** *City Center Mall* is a fictional showcase project created as an interactive frontend & 3D web portfolio piece. All sample prices (in USD), unit phone numbers, and store policies are illustrative demo data.

---

## Key Features

### Interactive 3D Exterior (`Three.js` + `scene-life.js`)
- **Custom 3D Mall Model:** Exterior showcase built around `grand-nexus.glb` with balanced lighting, Day/Light theme, and a responsive 3/4 default camera with smooth auto-orbit (pauses on drag, resumes after 2 seconds).
- **Living City World:**
  - **4-Sided Moving Traffic:** Multi-part animated cars (body, sloped cabin, wheels, headlights/taillights) flowing continuously around all four perimeter roads.
  - **Parking Entry & Exit System:** Dedicated driveway openings with barrier arms, guard booths, and animated cars entering to park and exiting back onto the main road.
  - **Pedestrians & Security Flow:** Guards stationed at the main entrance and car gates, with visitors walking along sidewalks, queuing briefly, entering the mall, and returning to parked cars with anti-pop off-screen/threshold spawn logic.
  - **Ocean Horizon & Flying Birds:** Animated sea shoreline blending into the horizon fog with flocks of gliding low-poly birds above the plaza and water.
- **5-Layer Ambient Soundscape (`ambient-audio.js`):** Subtle synthesized blend of distant traffic, water fountain, plaza crowd murmur, birds, and breeze.

### Hybrid AI Assistant (Gemini LLM + Local NLU Fallback)
- **Primary + Fallback Architecture:** Connects to **Google Gemini** (`js/ai-gemini.js`) as the primary language layer while silently falling back to a custom local rule/NLU engine (`js/ai-mock.js`, `js/ai-nlu.js`, `js/ai-focus.js`) if offline, rate-limited, or missing an API key — ensuring zero downtime.
- **Topic-Locked Conversations:** Maintains context on a single shop or facility across multi-turn follow-up questions, switches seamlessly when a new entity is requested, and distinguishes mall-wide questions from shop-specific ones.
- **Typo & Synonym Tolerance:** Understands misspellings and variations (e.g., *"jents prayer"*, *"walet"*, *"cinma"*) and responds naturally (*"I think you're asking about…"*).
- **Step-by-Step Navigation:** Guides users from their current floor to any destination with landmark directions, lift/escalator floor counts, turn instructions, unit numbers, and automatic floor-map switching.
- **Voice Input:** Built-in **Web Speech API** microphone support with live transcript preview and auto-submit.
- **Business Rules:** Enforces mall hours (9:30 AM–12:00 AM weekdays, 9:30 AM–2:00 AM Sat/Sun; Cinema open until 5:00 AM with main entry gate ticket/entry notice 9:30 AM–3:00 AM), USD pricing, and commercial-only WhatsApp contact display.

### Liquid Glass UI & Experience
- **Apple-Inspired Liquid Glass Design:** Frosted translucent popups, floating controls, floor switcher pill, AI chat window, and responsive detail sheets (`420px` mobile to `1920px` widescreen).
- **Smooth Welcome Splash Screen:** 2.6-second fade-in / fade-out intro screen respecting `prefers-reduced-motion`.
- **Auto-Typing Chat Bar Placeholder:** Cycles helpful example prompts when idle.
- **Swipeable Multi-Image Carousel:** Touch-friendly horizontal gallery with arrows, dots, and fallback artwork for every shop and service.
- **SEO Ready:** Complete meta tags, Open Graph, Twitter Card, canonical URL, and Schema.org JSON-LD (`WebApplication` + `Person`).

---

## Project Structure

```text
city-center-mall-3d/
├── index.html                 # App entry point, SEO/OG tags, splash screen, script wiring
├── css/
│   └── components.css         # Liquid Glass UI, responsive layout, carousel, badges
├── data/
│   ├── mall-data.js           # Floor layouts, shops, facilities, hours, image paths
│   └── mall-knowledge.js      # Grounded mall policies, sample pricing ($), FAQs
├── js/
│   ├── ai-config.js           # Optional Gemini API config & proxy URL hook
│   ├── ai-gemini.js           # Primary Gemini LLM router with silent fallback
│   ├── ai-mock.js             # Local fallback assistant & response templates
│   ├── ai-nlu.js              # Intent detection, fuzzy typo & synonym matching
│   ├── ai-focus.js            # Topic-lock state, navigation & UI chip sync
│   ├── ambient-audio.js       # 5-layer Web Audio ambient soundscape
│   ├── scene-3d.js            # Three.js exterior renderer, camera & skyline
│   ├── scene-life.js          # 4-sided traffic, parking gates, sea, birds & people
│   ├── ui-modals.js           # Shop sheets, Liquid Glass popups, carousel, chat UI
│   └── unit-images.js         # Brand placeholders & service SVG illustration handler
├── assets/
│   └── services/              # High-resolution WebP galleries per shop/service
├── ARCHITECTURE.md            # Internal architecture notes
└── .gitignore                 # Keeps OS files, zips, and secrets out of Git
