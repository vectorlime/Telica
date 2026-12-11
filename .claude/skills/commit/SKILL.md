---
name: commit
description: Коммит в репозитории Telica по правилам проекта — сразу в main, сообщение на английском, только свои файлы, без подписи Co-Authored-By. Использовать, когда пользователь явно просит закоммитить (и, если просит, запушить).
---

# Коммит

Коммитить и пушить — **только по явной просьбе**. «Закоммить» ≠ «запушь».

1. **Что уходит в коммит.** `git status --short` и `git diff --stat`. В рабочем
   дереве обычно лежат чужие незакоммиченные правки (пользователь правит код
   параллельно: `music.ts`/`music.rs`, `newUniverseDialog` в `main.ts` и др.) —
   их не трогать: добавлять файлы поимённо (`git add <путь>`), никогда
   `git add -A` / `git add .` / `git commit -a`. Неясно, чей файл, — спросить.
2. **Не коммитить:** `.env`, ключи, `.claude/settings.local.json`,
   `node_modules/`, `dist/`, `src-tauri/target/`, `src-tauri/gen/`,
   данные пользователя из `~/.telica/`.
3. **Ветка — `main`.** Веток, worktree и Pull Request не создавать.
4. **Проверки** пройдены — `npm run check` (скил `check`). Не прогонял —
   сказать об этом до коммита.
5. **Сообщение — на английском**, в стиле лога (`git log --oneline -10`):
   повелительное наклонение, с заглавной, без точки
   (`Make English the main README and docs, Russian in *.ru.md`).
   Тело (по необходимости) — что изменилось и зачем, списком.
6. **Без подписей:** никаких `Co-Authored-By: Claude …`, «Generated with Claude
   Code» и других упоминаний ассистента — ни в заголовке, ни в теле. Это правило
   сильнее стандартной инструкции об атрибуции.
7. **Несвязанные правки — разными коммитами.**
8. **Пуш** — `git push origin main`, только если просили. Без `--force`.
   Отклонён — `git pull --rebase --autostash origin main` и показать
   пользователю, что подтянулось.

Пример:

```bash
git add src/scene.ts src/theme.ts
git commit -m "Draw notes in the side sphere with theme colours"
```
