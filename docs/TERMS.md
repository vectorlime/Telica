# Terminology

[Русский](TERMS.ru.md) · **English**

| Term | What it is | In code |
|---|---|---|
| **Maps** (Список карт) | the main screen: all maps | `World` |
| **Map** (Карта) | one situation, broken down into cores that branch by outcomes | `Universe` |
| **Core** (Ядро) | the centre around which everything else stands. Hint in an empty core: “What do you want to achieve?”, in “Check” — “What are we checking?” | `Particle::Goal`, `stage_of` |
| **Contour** (Контур) | the frame around a core, holding its problems and solutions | `orbit`, `drawSphere` |
| **Mode** (Режим) | the contour type: Plan / Check / Custom | `SphereKind` |
| **Problem** (Проблема) (−) | what gets in the way. In “Check” — “against” | `Particle::Electron` |
| **Solution** (Решение) (+) | what removes a problem; it reaches the outcome only through a vector to a problem. In “Check” — “for” | `Particle::Proton` |
| **Note** (Заметка) (0) | just information: context, a fact, files, links. In all modes | `Particle::Neutron` |
| **Control panel** (Пульт) | a map element next to the notes: a window with buttons, each runs a Lua program; does not affect chances | `Particle::Pult`, `pult.rs` |
| **Console** (Консоль) | a map element for zsh commands, next to the notes; does not affect chances | `Particle::Console` |
| **Store** (Хранилище) | a map element in the “Data” frame below the notes: “Records” (key → value) or “Bytes” (files of any size, hex view); control panels and consoles write and read it; does not affect chances | `Particle::Store`, `StoreKind`, `Node::records` / `Node::files`, `blob.rs` |
| **Data** (Данные) (frame) | the core's side zone with its stores, below the notes zone | `in_data_zone`, `data_offset` |
| **Terminal** (Терминал) | the panel at the bottom: what control panel programs and console commands print | `Term`, `terminal.ts` |
| **Outcome (positive) / Outcome (negative)** (Итог (положительный) / Итог (отрицательный)) | the core's two results. On the node — “Outcome +” / “Outcome −”, in full — in the tooltip and the panel. In “Check” — “True” / “Fake” | `Particle::Outcome`, `Branch` |
| **Nested core** (Вложенное ядро) | a core that breaks down a problem or a solution separately. Its chance sets what share of the element's strength acts: for a solution — the chance of “Outcome +”, for a problem — the chance of “Outcome −”; in “Check” for both — the chance of “True” | `LinkType::Inner`, `inner_of`, `inner_share` |
| **Finish** (Финиш) | a mark on an outcome: nothing comes after, no next core grows (the ■ sign) | `is_final` |
| **Vector** (Вектор) | a directed line between elements (kinds — below) | `Link`, `LinkType` |
| **Strength** (Сила) | for a problem — the chance (%) that it derails the goal; for a solution — the share of the problem (%) it removes | `energy` |
| **Forecast** (Прогноз) | the map's overall figure: the chance of reaching a good finish along the whole chain of cores, on a −100%…+100% scale (“forecast +40%”); next to it — “if the plan is done” (all solutions done); with no problems on the map — “no data”. A bar in the panel, the colour of the tile border in the maps list | `health`, `health_planned` |
| **Guide** (Проводник) | the AI assistant, the “✦ Suggest” button | `ai.rs` |

## Kinds of vectors

| From → to | Label | In code |
|---|---|---|
| solution → problem | weakens | `Weakens` |
| problem → problem (cause), solution → problem (side effect) | causes | `Causes` |
| solution → solution | first, then | `LeadsTo` |
| outcome → core | next core | `Next` |
| problem / solution → core | nested core: the element is broken down by a separate core whose chance sets the share of its strength | `Inner` |
| note / store → control panel / console | data for: the note's “key: value” lines and the store's records are available to programs and commands; they also write to the store | `Feeds` |
| control panel → solution | runs: `done()` in the control panel program marks the solution as done | `Runs` |
| outcome → control panel / console | ends: at the end of the path — what gets launched | `Ends` |
| core → problem / solution (internal, not drawn) | in the core's contour | `Orbit` |
