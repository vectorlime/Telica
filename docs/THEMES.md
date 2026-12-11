# How to create your own theme

[Русский](THEMES.ru.md) · **English**

A theme changes only the look: colours, font, element shape, the look of vectors and contours, the background. The logic — strength, outcomes,
layout, search — is the same for all themes. A new theme appears by itself in the “Theme” drop-down on the main
screen and in the map panel.

Each theme is its own folder [`src/themes/<id>/`](../src/themes) of three files:

| File | What's inside |
|---|---|
| `theme.ts` | colours, font, shape of elements, vectors and contours |
| `backdrop.ts` | background: what is drawn behind the map |
| `style.css` | styling of panels, buttons, search and the player |

You don't need to touch the shared files. The easiest way is to copy the folder of a similar theme and change the values.
Steps 1–2 are the minimum; 3–5 make the theme differ from the original.

---

## Step 1. Give the theme an id

Copy the folder of a similar theme, e.g. `src/themes/deep` → `src/themes/ocean` (id — Latin letters, no spaces),
and register it in [`src/themes/index.ts`](../src/themes/index.ts) — the import, the id in the list and the name in `THEMES`:

```ts
import { ocean } from "./ocean/theme";
export type ThemeId = "space" | "terminal" | /* … */ | "ocean";
export const THEMES: Record<ThemeId, Theme> = { space, terminal, /* … */ ocean };
```

## Step 2. Describe the theme

In `src/themes/ocean/theme.ts` change the name and the values:

```ts
import "./style.css";
import { t } from "../../i18n";
import { SANS, type Theme } from "../types";
import { backdrop } from "./backdrop";

export const ocean: Theme = {
  id: "ocean",
  name: t("Океан"),              // the theme's name in the list (translation — see below)
  bg: 0x021018,                  // canvas background
  body: 0x06202c,                // fill inside elements
  base: {
    goal: 0xffe08a,              // core
    electron: 0xff6b6b,          // problem (−) / argument against
    proton: 0x4dd8ff,            // solution (+) / argument for
    neutron: 0x8fb3c4,           // zero: neutral information
    outcome: 0xa3f7ff,           // outcome without a branch (almost never seen)
  },
  branch: { success: 0x5cf2c0, fail: 0xff6b6b },  // outcomes: Outcome + and Outcome −
  done: 0x9dffd8,                // solution “done”
  faded: 0x1e3a48,               // removed problem, weak solution, frame with a zero forecast
  electronLow: 0xffb86b,         // weak problem (the stronger, the closer to base.electron)
  text: 0xe6f7ff,                // text on the canvas
  textDim: 0x5d8796,             // text of removed problems
  font: SANS,                    // SANS, MONO or SERIF (from ../types) or your own CSS font string
  shape: "orb",                  // "orb" — orbs, "window" — terminal windows
  link: "curve",                 // "curve" — smooth curves, "circuit" — 90° traces
  sphere: "ellipse",             // "ellipse" — rotating ellipse, "frame" — segment frame
  glyphs: false,                 // true — 0/1 run along vectors, false — glowing dots
  cursors: false,                // optional; with glyphs: true, blinking cursor blocks run instead of 0/1
  ants: false,                   // true — ants walk along vectors (overrides glyphs)
  backdrop,                      // background from ./backdrop.ts (step 4)
  glow: 16,                      // glow strength: 0 — none, 10 — faint, 22 — strong
  corner: 12,                    // corner rounding of the cards on the main screen
  avatar: "circle",              // avatar frame: "circle", "rounded", "square", "hex", "diamond"
  light: false,                  // true — light background: glow and elements blend normally, not additively
  mark: 0xffffff,                // selection colour (rings, selected vector); dark on a light theme
};
```

The background and styles are still those of the copied theme — you can already run `npm run tauri dev` (or, if it is already
running, it will update by itself) and pick “Ocean” in the list.

If you skip a field, TypeScript will not build the project and will point to the missing field: `npx tsc`.

The theme name is translated: texts in the code are Russian and serve as keys, so add a line to the dictionary
[`src/i18n/theme.ts`](../src/i18n/theme.ts): `"Океан": ["Ocean", "Мұхит"],` (Russian name → English, Kazakh).
Without it `npx tsc` reports an error.

### About colours

- In `theme.ts` a colour is a number `0xRRGGBB`: the same HEX as `#ff6b6b`, just `0x` instead of `#`.
- Colours carry meaning — keep it:
  - problem (`electron`, `branch.fail` — Outcome −) — “alarming”, warm/red;
  - solution (`proton`, `branch.success` — Outcome +) — “good”, cool/green;
  - note (`neutron`) — muted, it affects nothing.
- A problem's colour goes from `electronLow` (weak) to `base.electron` (strong) — make them clearly different.
- Glow is drawn by adding colours (additive blending). On a **light background it is invisible** — for a light
  theme set `light: true` (normal blending), `glow` around 4, a dark `mark` and contrasting frames,
  and in CSS — dark backgrounds for buttons and fields instead of white ones (example — `src/themes/light.css`, shared by “Paper” and “Ink”).

---

## Step 3 (optional). Recolour the interface

Panels, buttons, search, dialogs and the music player take their colours from CSS variables. Without this step they
stay as in “Space” (its values are `:root` in the shared `src/style.css`). Set your own in
`src/themes/ocean/style.css` — the file is included by the line `import "./style.css";` in `theme.ts`:

```css
body[data-theme="ocean"] {
  --bg: #021018;                         /* page background under the canvas */
  --panel: rgba(6, 32, 44, 0.82);        /* panels, player, drop-down lists */
  --line: rgba(77, 216, 255, 0.2);       /* borders and separators */
  --text: #e6f7ff;
  --muted: #6f97a6;                      /* secondary text */
  --accent: #4dd8ff;                     /* selected buttons, focus */
  --danger: #ff6b6b;                     /* delete buttons */
  --warn: #ff9a3c;                       /* warnings: a solution without a vector in the plan */
  --radius: 10px;                        /* corner rounding of buttons and fields */
  --font: Inter, -apple-system, system-ui, sans-serif;
  --text-glow: none;                     /* for example: 0 0 6px rgba(77, 216, 255, 0.4) */
  --eq-1: #0b4a63;                       /* player equalizer: bottom of the bars */
  --eq-2: #4dd8ff;                       /* middle */
  --eq-3: #a3f7ff;                       /* top */
  --eq-peak: rgba(255, 224, 138, 0.9);   /* peak marks */
  background: var(--bg);
}
```

You can add styles to individual elements — this is done for “Terminal” and “Synthwave”
(see `src/themes/terminal/style.css`): glowing panel borders, `> ` before headings,
the highlight colour in search (`#search mark`).

## Step 4 (optional). Your own background

The background is drawn by `src/themes/ocean/backdrop.ts` — in screen coordinates, behind everything. It exports a function
that is called once when the theme is switched on (this is where you set up your state: stars, drops…) and returns
the drawing of one frame:

```ts
import { makeStars, type MakeBackdrop } from "../kit";

export const backdrop: MakeBackdrop = ({ g }) => {
  const stars = makeStars(120);                       // a ready set of random points
  return ({ width, height, t, look }) => {
    for (const s of stars) {
      const y = (1 - ((s.y + t * 0.02 * s.speed) % 1)) * height;
      g.circle(s.x * width, y, s.size * 3).stroke({ width: 1, color: look.base.proton, alpha: 0.25 });
    }
  };
};
```

- `g` (PixiJS `Graphics`) and `glow` (a soft blurred glow) are cleared every frame.
- A frame has the screen size, the time `t` in seconds, `dt`, the view offset `cam` (for parallax) and `look` — the active theme.
- Helpers in [`src/themes/kit.ts`](../src/themes/kit.ts): `makeStars`, `rand`, `wrap`, `reducedMotion`.

Keep the background dim (alpha 0.1–0.4): text is read on top of it. If “reduce motion” is enabled in the system
(`reducedMotion()`), the background should freeze.

## Step 5 (for the brave). Your own shape of elements, vectors or contours

Shapes are drawn by [`src/scene.ts`](../src/scene.ts). To add, for example, `shape: "hex"`:

- `half(n)` — the element's size (half of its width and height); mouse hits, vector ends
  and labels are computed from it;
- `inside()` and `edge()` — whether a point hits the element, and a point on its outline;
- `drawOrb()` / `drawWindow()` — drawing samples; add your own method and the choice in `draw()`;
- `drawHandle()` and `outline()` — the vector handle and the highlight while dragging;
- `syncLabels()` — where the text, the icon and the percentage go.

Vectors — `route()` (the path shape), contours — `drawSphere()`. You don't need to touch the logic or the data.

---

## Checklist

- [ ] The theme is in the list and switches without a restart.
- [ ] Solution, problem and note look different; a weak and a strong problem can be told apart.
- [ ] Text in elements is readable on the background and in a selected element.
- [ ] The panel, search, the delete dialog and the player don't “fall out” of the theme (step 3).
- [ ] The “CRT” effect (the button next to the list) doesn't make it unreadable. By default it is on in all
      themes except “Space” (`crtOn()` in `src/main.ts`); the choice is remembered for each theme separately.
- [ ] `npx tsc` passes without errors.

The selected theme is stored in the window settings (`localStorage`, key `telica.theme`), not in the database.
If you delete the theme that is selected, the app opens in “Space”.
