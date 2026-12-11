# Telica

[Русский](README.md) · **English**

Telica is a desktop app for breaking down a goal: what you want to achieve, what gets in the way and what
can be done. You lay out a goal on a map — problems with their chance of breaking it and solutions that remove those
problems — and the app calculates the chance of success now and if the plan is carried out, and shows in which order
to do the solutions. The same breakdown works for checking a claim: arguments for and against → true or fake.
The AI assistant suggests problems and solutions you have missed. Data is stored locally.

![The “Переезд” (moving) map, Terminal theme](docs/screenshots/map-move-terminal.png)

## Example

The goal is “Move to a new city by summer”. What gets in the way:

- **No job in that city** — a 70% chance of breaking the goal;
- **No money for the deposit** — 50%.

The chance of success now is 0.3 × 0.5 = **15%**. Add solutions: “5 applications a week” removes half of the first
problem, “Sell the car” removes 80% of the second. If the plan is carried out, the chance is (1 − 0.35) × (1 − 0.1) ≈ **59%**.
You can see which solution gives the most and where to start. The “didn't work out” outcome can be broken down further —
with a new core (“Stay, look for remote work”), and the forecast is calculated along the whole chain.

## Features

- **Plan** — the chance of reaching the goal now and after the plan is done, and the order of actions; a solution's
  status (“planned”, “doing”, “done”) changes the chance right away.
- **Check** — the same breakdown for a claim: arguments for and against → true or fake.
- **Nested cores** — any problem or solution can be broken down as a separate map, and its chance is taken into account.
- **Guide** — the AI assistant suggests missed problems and solutions and writes a conclusion: Claude API,
  a Claude Code subscription or a local Ollama model.
- **Notes, files and links** on elements, Markdown descriptions, search across all maps that understands word forms.
- **12 themes**, the interface in Russian, English and Kazakh, background tracker music.
- **For advanced users** — control panels with Lua programs, consoles with zsh scripts and data stores right on the map.
- **Everything is local** — an SQLite database on your computer, export and import of maps as JSON.

## Installation

There are no ready-made builds yet — the app is built from source. You need [Node.js](https://nodejs.org/),
[Rust](https://rustup.rs/) and Tauri's system dependencies for your OS
([list](https://v2.tauri.app/start/prerequisites/)).

```sh
npm install
npm run tauri build   # the installer appears in src-tauri/target/release/bundle/
```

To look around on sample maps without touching your data: `TELICA_DEMO=1 npm run tauri dev` (the database is held in memory, `~/.telica/world.db` is not opened).

## How it works

A **map** is one situation laid out into **cores** from top to bottom. A **core** is what you want to achieve (in the
“Check” mode — what we are checking). Around the core is a **contour** (dashed frame) with elements. The contour feeds two **outcomes**:

- **Problems** (−) — what gets in the way. Each has a chance, in percent, that it will break the goal.
- **Solutions** (+) — actions. Each has the share of the problem it removes. A solution acts only through a vector
  to a problem (“weakens”); one aimed at nothing blinks and affects nothing.
- **Outcome +** — the probability that no problem fires; **Outcome −** — the rest (100% together).
- You set the **strength** yourself: five options (“trifle / noticeable / don't know / serious / almost impossible” for a problem,
  10–90%) or an exact percentage with the slider; it does not change by itself over time.
- **Notes** (0) — just information: context, a fact, files, links. They press on nothing, have no vectors,
  and stand in a separate contour to the right of the main one (connected to it by a dotted line; it can be dragged by the empty space inside the frame).

Each outcome is either a **finish** (■, nothing further) or a **new core** with its own contour. A finish can be ended
with a **control panel** or a **console** (something that runs at the end — it stands under the outcome and does not affect chances);
files and links can be attached to an outcome, just as to elements.
A problem or a solution can be broken down separately — with a **nested core** (the “◎ Nested core” button): it stands to the side
of the map (for problems — on the left, for solutions — on the right), and its chance sets what share of the element's strength acts.
The contour **mode**: “Plan”, “Check” (for/against, true/fake; the solution status is not taken into account), “Custom” (your own names).
The solutions plan is the unfinished solutions in the order they stand on the map: top to bottom, and at equal height
left to right. The **forecast** is the overall measure of a map on a −100%…+100% scale: the chance of reaching a good finish along the whole
chain of cores (core chance × what awaits after “Outcome +” + the remainder × what awaits after “Outcome −”; an outcome without a next core is an
end: good after “+”, bad after “−”). Next to it is the forecast “if the plan is done” (all solutions done).
While the map has no problems (and no “Check” or “Achieved” mark), the forecast is “no data”.
A “planned” solution does not remove the problem yet, “doing” removes half of its share, “done” removes all of it.
All maps are on the **Maps** screen (the main screen). The AI assistant is the **Guide** (the “✦ Suggest” button).

The full glossary of terms is [docs/TERMS.en.md](docs/TERMS.en.md).

### Guide

The Guide (the “✦ Suggest” button) works in one of three ways — chosen in its settings: Claude API (the key
is entered in the settings and stored encrypted with a password; the `ANTHROPIC_API_KEY` variable, if set, takes precedence),
a Claude Code subscription (`claude -p`) or Ollama on this computer (`localhost:11434`).

### Data, export and import

Data lives in the SQLite database `~/.telica/world.db`. Autosave every 15 s, in a single transaction.
“⬇ Export” JSON in the map panel — a full copy in “Downloads”. “Import” on the main screen adds maps from such a
copy (or from a whole `world.json`) as new maps next to the others, replacing nothing; if a title matches,
“(copy)” is appended to it. Attachment files and byte store folders are copied so that two maps do not share one file;
links to elements of maps that are not here are shown as “original deleted”. The app does not accept a copy from a newer
version.

### Themes

**Themes** — the “Theme” switch on the main screen and in the map panel; the logic is the same, only the look changes:

| Theme | Elements | Vectors | Contour | Running along vectors | Background |
|---|---|---|---|---|---|
| Space | glowing orbs | smooth curves | rotating ellipse | glowing dots | stars |
| Terminal | terminal windows (`core.md`, `problem.log`, `solution.sh`, `note.txt`, `exit 0/1`), monospace font | 90° tracks | frame `contour://core-N` | `0`/`1` packets | “rain” of code characters |
| Synthwave | neon windows | 90° tracks | neon frame | `0`/`1` packets | sun and a running grid |
| Forest | glowing orbs | smooth curves | rotating ellipse | glowing dots | fog, a spruce forest silhouette, fireflies |
| Paper (light) | outlined orbs on a cream background | smooth curves | rotating ellipse | dots | notebook ruling and margin |
| Blueprint | windows, monospace font | 90° tracks | frame | dots | blueprint paper grid |
| Deep | glowing orbs | smooth curves | rotating ellipse | glowing dots | rays from above, bubbles, plankton, schools of fish |
| Ink (light) | orbs, serif font | smooth curves | rotating ellipse | dots | ink hills, fog, a pale sun |
| Amber | amber terminal windows | 90° tracks | frame | `0`/`1` packets | a rare slow scan line |
| Aurora | glowing orbs (protons, electrons) | smooth curves | rotating ellipse | glowing dots | northern lights, magnetic field lines, stars |
| Formulas | glowing orbs, neon | smooth curves | rotating ellipse | glowing dots | algebra and physics formulas fly out of the depth; now and then a stream of symbols is pulled into a glowing point |
| Vector | neon windows, monospace font | 90° tracks | frame without rounded corners | `0`/`1` packets | a glowing corridor: the floor and ceiling grid converges to the horizon and slowly moves towards you |

“CRT” — scan lines and vignette of an old monitor (on by default in “Terminal”, “Synthwave” and “Amber”).
The music player and panels are recoloured together with the theme. The chosen theme is kept in the window settings (localStorage),
not in the database. Each theme is a folder `src/themes/<id>/`: `theme.ts` (colours and shapes), `backdrop.ts` (background), `style.css` (panels);
the list of themes is `src/themes/index.ts`.
How to make your own theme — [docs/THEMES.en.md](docs/THEMES.en.md).

### Interface language

**Interface language** — the “Language:” switch on the main screen next to the theme: Русский, English, Қазақша; switching
reloads the page. The Guide answers in the interface language. Search understands word forms for Russian
and English; Kazakh words are found by their beginning, but word endings are not always recognised.

### Search

**Search** (⌘F) — across all maps, via the FTS5 full-text index. SQLite itself does not understand Russian
(`LIKE`/`lower()` do not change the case of Cyrillic, FTS5 distinguishes ё/е and knows no word forms), so the text
and the query are normalized in Rust (`src-tauri/src/search.rs`): lowercase → ё→е → word stem by
Snowball (Russian/English). Both the stem and the whole word go into the index; words up to 3 letters (ИИ) are not cut;
if the stemmer cut off 3+ letters («колено» → «кол»), the query takes the beginning of the word («коле»). Each query word is a
prefix, all words are required. «МАШИНА» finds «Продать машину», «колени» — «Болит колено», «перее» — «Переезд».

### Music

Music (the player at the bottom right) — tracker modules from The Mod Archive: they are downloaded on first play
to `~/.telica/music/<id>.mod` and are not shipped with the app (their license allows only the archive itself to distribute the files).
The playlist is `src/music.ts` (40 tracks, originals only, no covers of game or film music).
On first launch the player asks: download everything at once (one file at a time with a pause; the ⤓ button in the player)
or as you listen (then the next track is downloaded in advance). Authors, track licenses and the licenses of the
playback libraries (libopenmpt — BSD, chiptune3 — MIT; texts in `src/licenses.ts`) — via the
“authors and licenses” link at the bottom of the player.

### Control panels, consoles, stores, terminal

**Control panel programs.** Each button of a control panel on the map (see below) runs a small Lua 5.4 program.
A program reads data from the notes of its map (lines `key: value` → `note("key")`,
`vars()`), marks solutions done (`done("text")`) and adds notes (`add_note`). `run(program, …)`
starts an external program or script (a name without “/” is looked up in `~/.telica/pult` first), without a shell;
it receives the variables from notes as `TELICA_VAR_KEY`. Files — `read/write/append/exists/list` — only
inside `~/.telica/pult`. A program runs in a sandbox: without the `io`, `os`, `package`, `debug` libraries,
with a 64 MB memory limit. Pattern search (`string.find`, `match`, `gmatch`, `gsub`) works
as in Lua 5.4, but is implemented in the program itself: a long search in a long text is stopped with the ■ button.

**Control panel and console on the map** — contour elements (“⌨” and “>_” in the corner of the side notes zone or “Add” at the core).
They stand next to the notes and do not affect chances. A control panel is a window with buttons: clicking a button runs its program,
buttons and code are edited in the side panel, which also has a run log for debugging. Vectors (drawn from the handle on the left
of the control panel/console): to a note — its `key: value` lines become data (`note`, `vars`, `$TELICA_VAR_…`;
if none is drawn, all notes of the map are used), from a control panel to a solution — `done()` without text marks
it done. A console is zsh scripts in the `~/.telica/pult` folder: a script is pasted into the side panel editor and run
as a whole with the “▶ Run” button (⌘↵), all output goes to the window that opens (it also has ■ “Stop”; closing the window
does not stop the script); the script text is stored separately for each console,
the last lines are visible right on the map. Keyboard input is not passed to the program itself (not interactive).

**Store on the map** — an element of its own “Data” frame under the core's notes zone (“Add” at the core or the cylinder
icon in the corner of the frame); the frame can be dragged separately (“Reset data” puts it back). It does not affect chances.
The type is chosen in the side panel while the store is empty: **“Records”** (on the map — a stack of disks and a list of records)
or **“Bytes”** (on the map — a chip and a hex dump of the beginning of the last modified file).

A **records** store holds “key → value” pairs that programs write and read: a vector is drawn from a control panel
or console to the store (data for). In Lua — `store.set("key", value)` (`nil` deletes), `store.get("key")`,
`store.all()`; a console appends `key=value` lines to the `$TELICA_STORE` file (an empty value deletes the key);
records get into the store after the command, even if it ended with an error. Store values are visible to programs
and commands just like note lines (`note`, `vars`, `$TELICA_VAR_…`; if keys match, the note wins).
Without vectors a control panel or console works with all stores of the map; a new key is written only if there is
a single store. Keys are converted to lowercase (up to 40 characters), a value is up to 4000 characters, records are
up to 500 per store: this is small data. Records are visible in the store window on the map,
edited in the side panel and found by search.

A **bytes** store holds files of any size and content (model weights, the result of processing bytes) in its own
folder `~/.telica/store/<map>-<element>/`; the map holds only their list (name, size, time). In Lua —
`store.write("name", data)`, `store.append`, `store.read("name", offset, length)` (up to 16 MB at a time),
`store.size`, `store.files()`, `store.remove`, `store.path("name")` — a path for an external program
(`run("python3", "train.py", store.path("w.bin"))`). A console and started programs get the folder in
`$TELICA_STORE_DIR` (if they have a single bytes store); after a run the file list is re-read. The side panel has
the file list (the “Open” button next to a file shows a hex view window: 16 bytes per line, 1 KB pages, jump to offset),
“Folder” (open the folder: you can put files there by hand) and “Refresh”.
When a store is deleted from the map, its folder is moved to `~/.telica/store/deleted/`.

**Terminal** (“>_” in the map panel) — a slide-out panel at the bottom: what programs and the processes they started print
(stdout, stderr, exit code). Running runs are shown in the header, ■ stops a run together with the
processes it started. The terminal is not kept between app launches.
Code — `src-tauri/src/pult.rs`, `src/device.ts`, `src/terminal.ts`.

## Screenshots

Demo data (`TELICA_DEMO=1`), themes Terminal, Synthwave and Blueprint.

|  | Terminal | Synthwave | Blueprint |
|---|---|---|---|
| Map list | ![Map list — Terminal](docs/screenshots/home-terminal.png) | ![Map list — Synthwave](docs/screenshots/home-synthwave.png) | ![Map list — Blueprint](docs/screenshots/home-blueprint.png) |
| “Переезд” (moving) map | ![“Переезд” (moving) map — Terminal](docs/screenshots/map-move-terminal.png) | ![“Переезд” (moving) map — Synthwave](docs/screenshots/map-move-synthwave.png) | ![“Переезд” (moving) map — Blueprint](docs/screenshots/map-move-blueprint.png) |
| “Здоровье” (health) map | ![“Здоровье” (health) map — Terminal](docs/screenshots/map-health-terminal.png) | ![“Здоровье” (health) map — Synthwave](docs/screenshots/map-health-synthwave.png) | ![“Здоровье” (health) map — Blueprint](docs/screenshots/map-health-blueprint.png) |

## Development

Stack: Tauri 2 — the core in Rust (`src-tauri/`: model, simulation, saving, AI),
the interface in TypeScript + PixiJS (`src/`).

```sh
npm install
npm run tauri dev              # development
npm run tauri build            # release build
cd src-tauri && cargo test     # simulation and migration tests
```

Tables: `universes`, `nodes`, `links`, `meta`. Search fields (`particle`, `text`, `type`) are columns,
the full record is JSON in the `data` column (format below), so new fields do not require reworking the tables.

Names in the code and the data format stayed the old (“physics”) ones and differ from the words of the interface:

| In the interface | In code and data |
|---|---|
| Maps | main screen, `World` |
| Map | `Universe` |
| Core | `goal` (`Particle::Goal`), stage — `stage` |
| Contour | orbit/sphere (`orbit`) |
| Mode | `kind` (`SphereKind`) |
| Solution (+) / for | `proton` |
| Problem (−) / against | `electron` |
| Note (0) | `neutron` |
| Outcome + / Outcome − | `outcome`, `branch: success / fail` |
| Finish | `final: true` |
| Vector | `link` |
| Strength | `energy` |
| Forecast | `health` |
| Guide | AI, `ai.rs` |

## JSON format (version 8)

> Field values are names from the code: `goal` = core, `electron` = problem, `proton` = solution, `neutron` = note,
> `outcome` = outcome, `orbit` = contour, `link` = vector, `universe` = map (see the table at the beginning).

Unknown fields are ignored, new ones have default values, so the format can be extended.
For arbitrary data, elements and maps have a `meta` field.
A control panel and a console on the map are `particle: "pult"` / `"console"` (control panel buttons are the element's `buttons` field:
`[{ "id": 1, "title": "Роутер", "code": "log(note('host'))" }]`), vectors `feeds` (note → control panel/console) and `runs` (control panel → solution).
A store is `particle: "store"`, its type is `store_kind`: `"records"` (default, not written) or `"bytes"`.
Records are the `records` field (`{ "key": "value" }`, keys in lowercase), files of a bytes store are the
`files` field (`[{ "name", "size", "modified" }]`, the bytes themselves are in the store folder); empty fields are not written. Vector
`feeds` (store → control panel/console). The offset of the “Data” frame is the core field `data_offset`, like `info_offset`.
A link to a note, console or store of another core (of this or another map) is an element with the field
`source: { "universe": map id, "node": element id }` and the same `particle` as the original; it has no text or data
of its own, its `orbit` is the core into whose “Linked” frame it was taken. Programs to which a link to a store
or note is drawn with a `feeds` vector read and write the original. The offset of the “Linked” frame is the core field
`linked_offset`. A deleted original does not touch the link.
A control panel or console under an outcome is an `ends` vector (outcome → control panel/console), `parent` = the outcome, no `orbit`; the outcome then
gets `final: true`. An outcome with a next core (`next`) gets no control panels, and vice versa.

```json
{
  "version": 8,
  "saved_at": 1765190000.0,
  "next_universe_id": 1,
  "universes": [{
    "id": 1, "title": "Переезд", "created": 1765190000.0, "next_id": 7,
    "nodes": [
      { "id": 1, "particle": "goal", "text": "Переехать к лету" },
      { "id": 2, "particle": "outcome", "branch": "success", "orbit": 1, "parent": 1, "text": "Итог +", "energy": 0.62 },
      { "id": 3, "particle": "outcome", "branch": "fail",    "orbit": 1, "parent": 1, "text": "Остаюсь", "final": true },
      { "id": 4, "particle": "electron", "orbit": 1, "parent": 1, "text": "Нет денег на залог",
        "body": "Нужно **две** месячные платы:\n- залог\n- первый месяц", "energy": 0.7 },
      { "id": 5, "particle": "proton", "orbit": 1, "parent": 4, "text": "Продать машину",
        "energy": 1.0, "status": "doing", "touched": 1765190000.0 },
      { "id": 6, "particle": "goal", "text": "Обустроиться на месте" }
    ],
    "links": [
      { "from": 1, "to": 4, "type": "orbit" },
      { "from": 5, "to": 4, "type": "weakens", "power": 1.0 },
      { "from": 2, "to": 6, "type": "next" }
    ]
  }]
}
```

| particle | energy | behaviour |
|---|---|---|
| `goal` | — | core |
| `electron` | chance of breaking the goal 0..1 (set by hand) | immediately weakened by the solutions aimed at it |
| `proton` | share of the problem it removes, 0..1 (set by hand); in `check` — how much the argument confirms | in the plan it is multiplied by the status strength |
| `neutron` | not used | neutral information, no links |
| `outcome` | probability 0..1 (calculated) | `branch`: `success`/`fail`; `final: true` — end of the branch |

Inside a contour problems stand on the left, solutions on the right; a solution is on the same row as the problem it weakens.
Notes are in their own contour at the side.

Dragging is saved in `offset`: for a problem/solution — the position relative to the core's axis, for a note — relative to
the top of its side contour, for a core and an outcome — the shift from the layout position (only the element itself moves).
`info_offset` of a core is the shift of the side notes contour.
`stage_offset` of a core is the shift of the whole contour (the core, its elements and notes) from the layout position; outcomes and next
cores stay in place.
Flow to an outcome: problems — to “Outcome −” (on the left), solutions — to “Outcome +” (on the right); a solution aimed at nothing
(in `plan`/`custom`) sends no flow.

**Description** (`body`, on any element; not written when empty) — a long text in Markdown. On the map only
`text` is visible plus a leaf icon to the right of the element; in the side panel the description is shown formatted and is edited on click. It goes into search
and into what the Guide sees.
Tables are ordinary Markdown tables (`| a | b |`). A hierarchy is a ```` ```diagram ```` block (a diagram: the root
at the top centre, children below, connected by lines) or ```` ```tree ```` (the same format, drawn as a list with
branches): one item per line, nesting by indentation, leading `-`/`*`/`+` are optional.
All of this can be edited with the mouse: the “Diagram” / “List” / “Table” buttons in the “Description” header and in the large description
window, or a click on an existing block, open a graphical editor (`src/treeEditor.ts`, `src/tableEditor.ts`);
it writes back the same Markdown.

**Full text** (`full`, on any element; not written when empty) — the description as it was before the Guide's
“Shorten” button: then `body` is the shortened one (up to 5 lines; `key: value` lines are kept),
and `full` is the original. Shortening again does not change `full`. “Restore full text” puts it back
into `body` and clears `full`. Found by search.

**Guide sections in the description.** “Conclusion” at a core writes a section `### Вывод Проводника, <date>` (the Guide's conclusion) into the `body` of the core
and both outcomes; “Ask the Guide” at a problem, solution, outcome and note (a chat: request, corrections, “Write to description”) writes `### Ответ Проводника, <date>` (the Guide's answer) into the `body` of that element. A section runs until the
next heading or the end; pressing again replaces it in place; it is not sent back to the Guide.

**Attachments** (`attachments`, only on a problem, solution, note and outcome; not written without attachments):

```json
"attachments": [
  { "id": 1, "kind": "document", "name": "договор.pdf", "file": "1765190000123-договор.pdf", "size": 48213, "added": 1765190000.1 },
  { "id": 2, "kind": "link", "name": "Объявление", "url": "https://example.com/flat", "size": 0, "added": 1765190001.0 }
]
```

`kind`: `image`, `document` (pdf, docx, txt, md…), `audio`, `video` (mp4, m4v, mov, webm), `link`, `other` — determined by the extension.
The file is copied to `~/.telica/files/` (the `file` field is the copy's name), so the attachment survives even if the original
was moved. When an attachment is removed (with the ✕ button, by deleting a branch or a map), the copy is not erased but
moved to `~/.telica/files/deleted/` — it can be retrieved from there by hand. A map's JSON export contains only links to files, not the files themselves.
Images and documents open in the default app, links in the browser (http/https only),
videos in the built-in player (a window over the map; the file is read in chunks by `Range` via the `telica://` scheme,
so seeking works right away; the music is paused meanwhile), other files are only shown
in their folder. Videos in avi, mkv and other containers that the built-in WebView does not play remain `other`.
Attachment names take part in search.

**Avatar** (`avatar`, on a core, problem, solution and note; not written without an avatar) — the name of an image copy
in `~/.telica/files/`, e.g. `"avatar": "1765190000123-face.png"`. On the map it is shown as a circle
to the left of the element, vertically centred — mirroring the description and attachment icons on the right (the image is cropped to a centred square). It is chosen and removed in the side
panel; a replaced or removed avatar, like an attachment, is moved to `~/.telica/files/deleted/`.

**Cover** (`cover`, on a map; not written without a cover) — the name of an image copy in `~/.telica/files/`,
e.g. `"cover": "1765190000123-sea.jpg"`. It is shown on the map tile in the maps list instead of the thumbnail
(it fills it completely, the excess is cropped). It is chosen and removed with a right click on the map tile in the maps list; a replaced or removed cover is moved to `~/.telica/files/deleted/`, as when a map is deleted.

**“About me”** (`profile`, on the world, a string; in the database — the `profile` row of the `meta` table, not included in a map export) —
what the user wrote about themselves in the Guide settings — shared by all maps: country, city, occupation, skills and experience, languages (money and deadlines belong to a specific task, they are in the map itself). The Guide receives this
together with the map and takes it into account only if the result depends on the person. **`no_profile`** (on a map, `true`; otherwise the field
is not written) — “About me” is not sent with this map (the “Use “About me”” checkbox at the core).

**Contour modes** (the `kind` field of a core):

| kind | + | − | 0 | outcomes | solution status |
|---|---|---|---|---|---|
| `plan` (default) | solution | problem | note | Outcome + / Outcome − | taken into account |
| `check` | for | against | note | True / Fake | not taken into account |
| `custom` | your own names in `names` | | | | taken into account |

`names` (only for `custom`): `{"plus", "minus", "neutral", "positive", "negative"}`.
An outcome's name is its `text`. The next core inherits the mode of the previous one.

Element fields: `orbit` — the core in whose contour it stands; `parent` — which element it grew from (for the layout).

Core deadline (only `plan` and `custom`): `deadline` — unix seconds of the end of the deadline (midnight after the chosen day, local
time); no field — no deadline. `achieved: true` — the user marked the core achieved, core chance = 1.
If the deadline has passed and there is no `achieved`, the core is marked overdue (a clock on the map and in the panel); the core chance does not change.
In `check` both fields have no effect.
A solution (`proton`, also only `plan` and `custom`) has its own `deadline`. If the deadline has passed and `status` is not `done`,
the solution is marked overdue (a clock on the map and in the plan), but its strength and chance do not change. The solutions plan goes like this:
overdue first, then those with a deadline within the next 7 days (earlier deadline — higher), then the rest by chance gain.

The core chance is the probability that no problem fires: `Π (1 − problem remainder)` over the problems of the contour;
no problems — 1. Problem remainder: `min(1, energy + Σ 0.3 × cause remainder) × Π (1 − solution charge × status strength)`
over the solutions aimed at it (`weakens`, including via a `leads_to` chain; each removes its share of what
the others left). Status strength: todo 0, doing 0.5, done 1; in `check` the status is not taken into account. A cause problem
passes on its remainder after weakening (a solution aimed at the cause also eases the effect); problems that cause each
other in a loop (directly or via others) pass each other only their set chance inside the loop. A solution aimed at nothing has no effect in `plan`/`custom`.
In `check` without arguments the chance is 0.5: `(1 − 0.5 × Π (1 − charge of a “for” argument)) × Π (1 − remainder of an “against” argument)`; a “for” argument
aimed at an “against” argument does not confirm the core itself, but weakens that argument. There is no time: everything is recalculated immediately.
A nested core (an `inner` vector) multiplies the strength of its element by a share: for a solution — the nested core's chance `p`,
for a problem — `1 − p` (how likely it is that the problem will not be dealt with); if the nested core is in `check` mode,
then `p` for both (how well the element is confirmed). The share is applied to the set strength before weakening and causes; the
`energy` field does not change. An empty nested core in `check` gives `p` = 0.5; a `plan`/`custom` core nested in a problem
with no problems inside does not change it (otherwise its chance of 1 would erase the problem).

| link `type` | from → to | effect |
|---|---|---|
| `orbit` | core → electron/proton | the element is in the core's contour |
| `weakens` | proton → electron | immediately removes the share “charge × status strength × power” from the problem remainder |
| `causes` | electron → electron, proton → electron | immediately +0.3 × cause remainder (for a solution — its strength), at most 1 |
| `leads_to` | proton → proton | “this first”; if a chain of solutions reaches a solution with `weakens`, each in it weakens the same problem as if it were aimed at it directly (with the strength of that `weakens` vector) |
| `next` | outcome → goal | the outcome became the next core |
| `inner` | electron/proton → goal | the element is broken down by a nested core; its chance scales the element's strength |
| `feeds` | neutron/store → pult/console | data for programs; they also write to a store; does not affect chances |
| `ends` | outcome → pult/console | the outcome ends with a control panel or console; does not affect chances |

## License

Telica is distributed under the MIT license (`LICENSE`). Licenses of third-party components are collected in
`THIRD-PARTY-LICENSES.txt` and are included in the app build; after dependencies change, the file is updated
with `npm run licenses` (`npm run check` verifies that it is up to date). Background music tracks are not part of the app:
they are downloaded from modarchive.org, the terms are on each track's page.
