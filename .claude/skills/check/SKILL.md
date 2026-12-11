---
name: check
description: Run every Telica check (TypeScript types, Vite build, Rust tests) after a change and report the result. Use after editing code in src/ or src-tauri/, before saying a change is done.
---

# Проверить Telica

1. Запусти `npm run check` из корня проекта. Скрипт `scripts/check.sh` по очереди делает:
   поиск `@ts-ignore`/`eslint-disable` в `src/` → `npx tsc` → `npx vite build` → `cargo clippy` →
   `cargo test` → `cargo audit` (RustSec). Предупреждения Rust — это ошибки (`[lints]` в `Cargo.toml`).
2. Если упало — покажи пользователю конкретную ошибку (файл:строка, текст), исправь, запусти снова.
   Предупреждения (warning) компилятора тоже исправляй, а не глуши: `#[allow]`, `@ts-ignore` и т.п. запрещены
   (см. «Качество кода — запреты» в CLAUDE.md).
3. `cargo audit` уже внутри проверки. Уязвимость — чинить; unmaintained/yanked (печатаются, но не валят
   проверку) — сообщить пользователю, если появилось новое.
4. Отчитывайся честно: «проверено типами/сборкой/тестами» ≠ «проверено в окне».
   Визуально ты приложение не видишь (скриншоты недоступны) — так и скажи, если правка про вид.

Чего не делать:
- Не запускай `npm run tauri dev` ради проверки: у пользователя он обычно уже запущен,
  второй экземпляр конфликтует по порту Vite (1420). Проверь, есть ли запущенный: `pgrep -fl "target/debug/telica"`.
- Никогда не останавливай процессы по имени (`pkill`, `killall` — запрещены в настройках):
  так уже закрывались окна пользователя. Останавливай только PID, который запустил сам.
