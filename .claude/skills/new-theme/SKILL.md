---
name: new-theme
description: Add a new visual theme to Telica (colours, particle shape, links, sphere look, background, page CSS). Use when the user asks for a new theme or style.
---

# Новая тема Telica

Полная инструкция для человека — `docs/THEMES.ru.md`. Здесь — порядок для агента.

1. Уточни одним вопросом только то, чего нельзя решить самому: настроение/палитру. Форму элементов
   (`orb`/`window`), каналы (`curve`/`circuit`), поле (`ellipse`/`frame`), фон выбери сам и назови в ответе.
2. Тема — папка `src/themes/<id>/` (скопируй ближайшую) и строка в `src/themes/index.ts` (импорт, id в `ThemeId`,
   имя в `THEMES`). Общие `src/theme.ts`, `src/backdrop.ts`, `src/style.css` не трогай.
3. `theme.ts` — объект `Theme`. Все поля обязательны — `npx tsc` подскажет пропуски.
   - `name: t("Русское название")` (`import { t } from "../../i18n"`) и строка в `src/i18n/theme.ts`:
     `"Русское название": ["English", "Қазақша"]`.
   - Держи смысл цветов: минус (`electron`, `branch.fail`) тревожный/тёплый, плюс (`proton`, `branch.success`)
     хороший/холодный, ноль (`neutron`) приглушённый. `electronLow` заметно отличается от `base.electron`.
   - Светлый фон: свечение аддитивное и на нём не видно — ставь `glow` ≈ 4, `light: true`; подключи `../light.css`
     и добавь id темы в его селекторы.
4. `style.css`: блок `body[data-theme="<id>"]` со всеми CSS-переменными (`--bg --panel --line --text --muted
   --accent --danger --warn --radius --font --text-glow --eq-1 --eq-2 --eq-3 --eq-peak`), иначе панели и плеер
   останутся «космическими». Подключается `import "./style.css";` в `theme.ts`.
   Оттенок ЭЛТ, если нужен, — `body.crt[data-theme="<id>"] #crt` там же.
5. `backdrop.ts` — `export const backdrop: MakeBackdrop` (`src/themes/kit.ts`): фабрика заводит своё состояние и
   возвращает рисование кадра в `g`/`glow`; цвета — из `look` (активная тема). Фон тусклый (alpha 0.1–0.4),
   анимации спокойные: пользователь просил, чтобы фон не перетягивал внимание. Уважай `reducedMotion()`.
6. Не копируй узнаваемый стиль конкретного фильма/игры один в один (названия, логотипы, фирменные шрифты
   и наборы символов) — бери общий приём и называй тему своим именем.
7. `npm run check`. Окно не запускай — у пользователя открыт `tauri dev`, тема подтянется сама.
8. Ответ: что выбрано и почему, одной таблицей; честно — что визуально не проверено.
