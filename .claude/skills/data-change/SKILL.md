---
name: data-change
description: Change the Telica data model or storage (new field on a particle/link/universe, new particle or link type, changed meaning of a field, storage format). Use before touching model.rs, store.rs or the saved data, so the user's ~/.telica data survives.
---

# Изменение модели данных Telica

Данные пользователя живут в `~/.telica/world.db` (SQLite). Их потеря — худшая ошибка в проекте.

## Порядок

1. **Сначала объясни пользователю** (по-русски): что меняется в формате, что станет со старыми данными.
   Жди согласия, если меняется смысл существующих данных (а не просто добавляется поле).
2. **Новое поле** (`src-tauri/src/model.rs`):
   - `#[serde(default)]` (и `skip_serializing_if`, если пустое — частый случай), чтобы старые записи читались;
   - то же поле в `src/types.ts`;
   - если поле меняется из интерфейса — `NodePatch` в `src-tauri/src/lib.rs` и `NodePatch` в `src/types.ts`.
   Таблицы SQLite менять не нужно: запись целиком лежит JSON в колонке `data` (`store.rs`).
3. **Изменился смысл или структура**:
   - подними `FORMAT_VERSION` в `model.rs`;
   - напиши `Universe::migrate_vN()` и вызов в `World::migrate()`;
   - тест миграции в `sim.rs` (`mod tests`) на маленьком JSON старой версии — по образцу `migrates_v1`,
     `neutrons_are_neutral`.
4. **Перед тем как что-то делать с реальными файлами** в `~/.telica/` — копия в scratchpad. Ничего там не удаляй
   и не переименовывай без явного «да» (исключение — то, что код делает сам при загрузке, и это описано в ответе).
   Проверить миграцию на реальных данных: `TELICA_FILE=~/.telica/world.json cargo test file_check -- --ignored --nocapture`
   (для JSON-выгрузки; база читается приложением при старте).
5. Поиск: если новое поле — текст, по которому нужно искать, добавь его в `store::reindex`.
   Нормализация русского — только через `search.rs` (`LIKE`/`lower()` в SQLite кириллицу не понимают).
6. Обнови раздел «Формат JSON» в `README.md` и `README.ru.md`.
7. `npm run check`.
