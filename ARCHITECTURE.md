# Area Map: architecture and extension points

Plain classic scripts, no bundler. Everything shares one global, `window.AreaMap`.
Modules talk through `AreaMap.bus` (`on` / `emit`) and publish their API as `AreaMap.<name>`.

| File | Owns | Public API |
|---|---|---|
| `data/mall-data.js` | bus, icons, engine, mall config | `bus`, `icon`, `engine`, `facilities` |
| `data/gym-data.js` | second facility (config only) | `facilities.gym` |
| `js/facility-loader.js` | picks `?facility=`, fills defaults | `data`, `facility` |
| `js/scene-3d.js` | loads `assets/grand-nexus.glb`, fountain, traffic, bloom, day/night, drone camera | `scene3d` |
| `vendor/three-addons.js` | Three r128 GLTFLoader + bloom passes (local copy, MIT) | adds to `THREE` |
| `assets/grand-nexus.glb` | the 3D building + site (Blender export) | file |
| `js/map-renderer.js` | floor map, view switch | `map` |
| `js/ui-modals.js` | sheet, search, theme, share, header buttons | `ui` |
| `js/sensors.js` | GPS dot, compass | `sensors` |
| `js/ambient-audio.js` | 5 generated layers (traffic, fountain, crowd, birds, breeze), OUTPUT_SCALE 0.33 | `audio` |
| `data/mall-knowledge.js` | SAMPLE knowledge base (`ai.kb`: typos, aliases, units, kinds, topics) | `ai.kb` |
| `js/ai-config.js` | `window.MALL_AI_CONFIG` (Gemini key / model / timeout). Keep the key EMPTY in git; restrict by HTTP referrer or use `proxyUrl` | `MALL_AI_CONFIG` |
| `js/ai-gemini.js` | primary LLM; grounded on mall data; any failure falls back silently to the local engine | `gemini` |
| `js/scene-life.js` | sea, ring road traffic, gates, visitor cars, people, guards, birds | `sceneLife` |
| `js/ai-nlu.js` | typo / fuzzy correction before intent matching | `nlu` |
| `js/ai-focus.js` | topic lock: stays on one shop for any number of follow-ups | `aiFocus` |
| `js/ai-mock.js` | demo assistant (uses ai-focus) | `ai`, `ai.topic` |
| `js/voice-input.js` | mic button, Web Speech API | `voice` |
| `js/unit-images.js` | carousel: brand shops = empty slots `assets/shops/<slug>-1..3.jpg` (enable with `imageReady:[slugs]` or `imageProbe:true`), services = drawn SVG slides | `images` |

## How to add things

- **New facility**: copy `data/gym-data.js`, register `AreaMap.facilities.<id>`, add its `<script>` before `facility-loader.js`. Open `?facility=<id>`. Add `exterior: {...}` to get the 3D view and sound.
- **New sensor / widget**: new `js/<name>.js` after `ui-modals.js`. Read `AreaMap.data`, listen to events (`view:changed`, `floor:changed`, `theme:changed`, `user:position`, `scene3d:status`, `audio:changed`), publish `AreaMap.<name>`. No core file needs editing. A header button goes in `index.html` and its click wiring in `ui-modals.js`.
- **Change the building**: put a new `.glb` in `assets/` and set `exterior.model` in the facility data. Needs a web server (not `file://`); if loading fails a plain fallback tower appears. Material names `Interior_Warm`, `Gold_Glow_Trim`, `Sign_Text_Glow`, `Lamp_Glow`, `City_Windows`, `Taillight` glow at night; nodes named `Lamp_*` get halos; `Car*` nodes at road height drive.
- **Extra models / custom 3D layer**: see "EXTENSION POINTS" in `js/scene-3d.js` (`addLayer`, `loadModel`, `exterior.models`).
- **Real sound files**: `AreaMap.audio.addLayer("traffic", "audio/traffic.mp3")` replaces the generated layer; any new name adds a layer.
- **Colours**: tokens only, in `css/variables.css` (`--ext-*` for the 3D scene).

## Events

`view:changed {mode}`, `floor:changed`, `filter:applied`, `pin:click`, `sheet:open|close`, `theme:changed {theme}`,
`user:position`, `user:heading`, `scene3d:status {orbiting, phase}`, `scene3d:model {state}`, `audio:changed {on, playing, blocked}`.


## Added in the latest update
- **Theme**: always Light by default (`am-theme-v2`); the toggle still works. 3D is fixed daylight; set `exterior.timeOfDay: "auto"` in facility data to follow the clock again.
- **Hours**: `schedule { open, close, days }` in facility data (close > 24 = next morning). A unit's own `hrs` wins. `always: true` / exits = 24 h. Test any time with `?now=mon-23:30` or `AreaMap.setNow("sat-23:30")` (`setNow(null)` = real clock).
- **Closed badge**: red "Closed" on pins, AI chips, topic bar and the sheet pill; refreshed on `clock:changed`.
- **WhatsApp**: only where `D.canWhatsApp(u)`; hidden for facilities, exits and units with `noWA: true`.
- **Notice**: `notice: "..."` on a unit shows a box in the sheet (used by the Cinema) and is added to its AI answers.
- **Photos**: `images: [url, url, url]` (or `{src, alt}`) on any unit. Missing or broken ones are drawn automatically.
- **Layout**: no fixed width. Phones full screen, tablets framed, 900px+ docks the sheet on the right.

## Final polish pass
- **Currency**: all sample prices are in `$` (SAR ÷ 3.75, rounded). Still labelled SAMPLE.
- **`about` topic** (`data/mall-knowledge.js`): "where is the mall / address / is it real / who made this" → demo-project pitch with Malik Zeeshan's email, WhatsApp, GitHub. Gemini must include these (`must` list in `ai-mock.js`), otherwise the local text is used.
- **Contacts**: `AreaMap.contactOf(unit)` (`data/mall-data.js`) returns a clearly fake sample number (`+966 50 000 0xxx`) only for commercial units; facilities return null. "Number for Nike" answers with number + opening hours (`contactAnswer` in `ai-mock.js`).
- **Step-by-step navigation**: `navSteps` in `ai-mock.js` (called from `ai-focus.js` directions and from "how do I get to X"). Switches the map to the destination floor/pin.
- **Typing placeholder**: texts in `MALL.ai.placeholders`; logic in `js/ui-modals.js` (section 6); styles at the end of `css/components.css`. Pauses on focus/typing/hidden tab/voice; static under reduced motion.
- **Welcome splash**: `#welcome` in `index.html`, CSS animation (~2.6 s) in `components.css`, removed by `ui-modals.js`. Never captures pointer events.
- **SEO**: meta, Open Graph, Twitter Card, canonical (placeholder `https://malikzeeshannb-art.github.io/city-center-mall-3d/`) and JSON-LD in `index.html` `<head>`.
