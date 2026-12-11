// Dictionary: Russian text (the key, as written in the code) → [English, Kazakh]. See src/i18n.ts.
// Area: the static page, main.ts, the map canvas (scene.ts) and the small windows (terminal, output, hex view,
// tree editor, Markdown).
import type { Dict } from "./index";

export default {
  "Язык:": ["Language:", "Тіл:"],

  // static page (index.html)
  "Telica — список карт": ["Telica — maps", "Telica — карталар тізімі"],
  "Список карт": ["Maps", "Карталар тізімі"],
  "Создать": ["Create", "Құру"],
  "Добавить карту из копии JSON (её делает «Экспорт» в панели карты)": [
    "Add a map from a JSON copy (made by “Export” in the map panel)",
    "JSON көшірмесінен карта қосу (оны карта панеліндегі «Экспорт» жасайды)",
  ],
  "Импорт": ["Import", "Импорт"],
  "Размер плиток (или щипок / ⌘ + колесо)": ["Tile size (or pinch / ⌘ + wheel)", "Плиткалар өлшемі (немесе шымшу / ⌘ + дөңгелек)"],
  "Отдалить": ["Zoom out", "Алыстату"],
  "Масштаб": ["Zoom", "Масштаб"],
  "Приблизить": ["Zoom in", "Жақындату"],
  "Показать панель": ["Show panel", "Панельді көрсету"],
  "Тема оформления": ["Theme", "Безендіру тақырыбы"],
  "Полосы и виньетка старого монитора": ["Scan lines and vignette of an old monitor", "Ескі монитордың жолақтары мен виньеткасы"],
  "ЭЛТ": ["CRT", "CRT"],
  "Анимация": ["Animation", "Анимация"],
  "Движение на карте и фоне: выключенное, всё стоит и перерисовывается, только когда что-то меняется": [
    "Motion on the map and background: when off, everything stands still and is redrawn only when something changes",
    "Карта мен фондағы қозғалыс: өшірулі болса, бәрі тұрады және тек бірдеңе өзгергенде қайта сызылады",
  ],
  "Проводник: через что работает, ключ Claude API": ["Guide: what it runs through, Claude API key", "Жолбасшы: немен жұмыс істейді, Claude API кілті"],
  "Терминал": ["Terminal", "Терминал"],
  "Разложить карту: всё, что сдвинуто вручную, вернётся на свои места": [
    "Lay out the map: everything moved by hand goes back to its place",
    "Картаны реттеу: қолмен жылжытылғанның бәрі өз орнына оралады",
  ],
  "Показать всё": ["Show all", "Барлығын көрсету"],
  "Экспорт этой карты в JSON (папка «Загрузки»)": ["Export this map to JSON (Downloads folder)", "Осы картаны JSON-ға экспорттау («Жүктелгендер» қалтасы)"],
  "Удалить эту карту": ["Delete this map", "Осы картаны жою"],
  "Легенда и управление": ["Legend and controls", "Шартты белгілер және басқару"],
  "Поиск по всем картам  ⌘F": ["Search all maps  ⌘F", "Барлық карталардан іздеу  ⌘F"],

  // list of maps
  "Короткий ответ Проводника по всем картам": ["A short answer of the Guide across all maps", "Жолбасшының барлық карталар бойынша қысқа жауабы"],
  "Спросить": ["Ask", "Сұрау"],
  "Через что работает Проводник, ключ Claude API": ["What the Guide runs through, Claude API key", "Жолбасшы немен жұмыс істейді, Claude API кілті"],
  "Проводник": ["Guide", "Жолбасшы"],
  "Ядер на карте: {n}": ["Cores on the map: {n}", "Картадағы өзектер: {n}"],
  "Сильных проблем (сила от 70%): {n}": ["Strong problems (strength 70% and up): {n}", "Күшті мәселелер (күші 70%-дан бастап): {n}"],
  "Заменить обложку…": ["Replace cover…", "Мұқабаны ауыстыру…"],
  "Убрать обложку": ["Remove cover", "Мұқабаны алып тастау"],
  "Файл перенесётся в ~/.telica/files/deleted": ["The file will be moved to ~/.telica/files/deleted", "Файл ~/.telica/files/deleted ішіне көшіріледі"],
  "Обложка…": ["Cover…", "Мұқаба…"],
  "Картинка на плитке вместо миниатюры карты": ["A picture on the tile instead of the map thumbnail", "Плиткада карта нобайының орнына сурет"],
  "Карта «{title}» добавлена": ["Map “{title}” added", "«{title}» картасы қосылды"],
  "Карта добавлена": ["Map added", "Карта қосылды"],
  "Нет связи с программой: {e}": ["No connection to the app: {e}", "Бағдарламамен байланыс жоқ: {e}"],

  // map
  "Показать описание": ["Show description", "Сипаттаманы көрсету"],
  "Показать вложения": ["Show attachments", "Тіркемелерді көрсету"],
  "Показать аватар крупно": ["Show avatar large", "Аватарды үлкейтіп көрсету"],
  "Запустить: {name}": ["Run: {name}", "Іске қосу: {name}"],
  "Добавить: {what}": ["Add: {what}", "Қосу: {what}"],
  "Вектор: {label}": ["Vector: {label}", "Вектор: {label}"],
  "Вектор отменён": ["Vector cancelled", "Вектор болдырылмады"],
  "Кликни по элементу, с которым связать (Esc — отмена)": ["Click the element to link with (Esc to cancel)", "Байланыстыратын элементті бас (Esc — болдырмау)"],
  "«{name}» больше 200 МБ — не подходит": ["“{name}” is larger than 200 MB — not accepted", "«{name}» 200 МБ-тан үлкен — жарамайды"],
  "«{name}» больше 200 МБ — не прикреплён": ["“{name}” is larger than 200 MB — not attached", "«{name}» 200 МБ-тан үлкен — тіркелмеді"],
  "Прикрепляю «{name}»…": ["Attaching “{name}”…", "«{name}» тіркелуде…"],
  "Обычный размер (Esc)": ["Normal size (Esc)", "Қалыпты өлшем (Esc)"],
  "На весь экран": ["Full screen", "Толық экран"],
  "Закрыть (Esc)": ["Close (Esc)", "Жабу (Esc)"],
  "Править": ["Edit", "Өңдеу"],
  "Открываются только ссылки http/https": ["Only http/https links open", "Тек http/https сілтемелері ашылады"],
  "Аватар": ["Avatar", "Аватар"],

  // confirmations
  "Удалить": ["Delete", "Жою"],
  "Отмена": ["Cancel", "Болдырмау"],
  "без названия": ["untitled", "атаусыз"],
  "Удалить вектор?": ["Delete the vector?", "Векторды жою керек пе?"],
  "Вектор удалён": ["Vector deleted", "Вектор жойылды"],
  "Выгрузить карту в JSON?": ["Export the map to JSON?", "Картаны JSON-ға экспорттау керек пе?"],
  "Копия «{title}» появится в папке «Загрузки».": [
    "A copy of “{title}” will appear in the Downloads folder.",
    "«{title}» көшірмесі «Жүктелгендер» қалтасында пайда болады.",
  ],
  "Выгрузить": ["Export", "Экспорттау"],
  "Копия: {path}": ["Copy: {path}", "Көшірме: {path}"],
  "Удалить ядро?": ["Delete the core?", "Өзекті жою керек пе?"],
  "Удалить ветку?": ["Delete the branch?", "Тармақты жою керек пе?"],
  "{name} и всё, что из него выросло, вместе со следующими ядрами.": [
    "{name} and everything that grew out of it, together with the next cores.",
    "{name} және одан өскеннің бәрі, келесі өзектермен бірге.",
  ],
  "{name} и всё, что из неё выросло, вместе с вложенными ядрами.": [
    "{name} and everything that grew out of it, together with the nested cores.",
    "{name} және одан өскеннің бәрі, ішкі өзектермен бірге.",
  ],
  "На него ссылаются другие ядра ({n}) — там останется пометка «оригинал удалён».": [
    "Other cores link to it ({n}) — they will keep the mark “original deleted”.",
    "Оған басқа өзектер сілтеме жасайды ({n}) — оларда «түпнұсқа жойылды» белгісі қалады.",
  ],
  "Удалить карту?": ["Delete the map?", "Картаны жою керек пе?"],
  "«{title}» со всеми ядрами. Отменить будет нельзя.": [
    "“{title}” with all its cores. This cannot be undone.",
    "«{title}» барлық өзектерімен. Қайтару мүмкін болмайды.",
  ],
  "Убрать вложение?": ["Remove the attachment?", "Тіркемені алып тастау керек пе?"],
  "«{name}» — файл перенесётся в ~/.telica/files/deleted.": [
    "“{name}” — the file will be moved to ~/.telica/files/deleted.",
    "«{name}» — файл ~/.telica/files/deleted ішіне көшіріледі.",
  ],
  "Убрать": ["Remove", "Алып тастау"],

  // the Guide
  "Проводник думает…": ["The Guide is thinking…", "Жолбасшы ойлануда…"],
  "Проводнику нечего предложить": ["The Guide has nothing to suggest", "Жолбасшыда ұсынатын ештеңе жоқ"],
  "Проводник уточняет…": ["The Guide is clarifying…", "Жолбасшы нақтылауда…"],
  "Проводник собирает вопросы…": ["The Guide is gathering questions…", "Жолбасшы сұрақтар жинауда…"],
  "Проводник пишет вывод…": ["The Guide is writing a conclusion…", "Жолбасшы қорытынды жазуда…"],
  "Вывод Проводника — в описаниях ядра и его итогов": [
    "The Guide's conclusion is in the descriptions of the core and its outcomes",
    "Жолбасшының қорытындысы — өзек пен оның нәтижелерінің сипаттамаларында",
  ],
  "Проводник оценивает шансы…": ["The Guide is estimating chances…", "Жолбасшы мүмкіндіктерді бағалауда…"],
  "Проводник сокращает…": ["The Guide is shortening…", "Жолбасшы қысқартуда…"],
  "Сокращено; полный текст — под описанием": ["Shortened; the full text is under the description", "Қысқартылды; толық мәтін — сипаттаманың астында"],
  "Полный текст вернулся в описание": ["The full text is back in the description", "Толық мәтін сипаттамаға қайтарылды"],

  // description editor (Markdown)
  "Markdown · Esc или ⌘↵ — готово": ["Markdown · Esc or ⌘↵ — done", "Markdown · Esc немесе ⌘↵ — дайын"],
  "Вставить диаграмму-иерархию или править ту, в которой стоит курсор": [
    "Insert a hierarchy diagram or edit the one under the cursor",
    "Иерархия диаграммасын кірістіру немесе курсор тұрғанын өңдеу",
  ],
  "Диаграмма": ["Diagram", "Диаграмма"],
  "Вставить дерево-список или править то, в котором стоит курсор": [
    "Insert a tree list or edit the one under the cursor",
    "Ағаш-тізімді кірістіру немесе курсор тұрғанын өңдеу",
  ],
  "Список": ["List", "Тізім"],
  "Вставить таблицу или править ту, в которой стоит курсор": [
    "Insert a table or edit the one under the cursor",
    "Кесте кірістіру немесе курсор тұрғанын өңдеу",
  ],
  "Таблица": ["Table", "Кесте"],
  "Оформленный текст на весь экран (Esc — назад)": ["Formatted text full screen (Esc to go back)", "Безендірілген мәтін толық экранда (Esc — артқа)"],
  "Вернуть текст рядом (Esc)": ["Show the text alongside again (Esc)", "Мәтінді қатарына қайтару (Esc)"],
  "Готово": ["Done", "Дайын"],
  "Описание": ["Description", "Сипаттама"],
  "**жирный**, *курсив*, # заголовок, - список, - [ ] задача, [текст](https://…), `код`, | таблица |, ```tree — дерево по отступам": [
    "**bold**, *italic*, # heading, - list, - [ ] task, [text](https://…), `code`, | table |, ```tree — tree by indents",
    "**қалың**, *курсив*, # тақырып, - тізім, - [ ] тапсырма, [мәтін](https://…), `код`, | кесте |, ```tree — шегініс бойынша ағаш",
  ],
  "Здесь будет оформленный текст": ["The formatted text will be here", "Безендірілген мәтін осында болады"],
  "Этот блок внутри списка или цитаты — правьте его текстом": [
    "This block is inside a list or a quote — edit it as text",
    "Бұл блок тізім не дәйексөз ішінде — оны мәтін ретінде өңдеңіз",
  ],
  "картинка: {alt}": ["picture: {alt}", "сурет: {alt}"],
  "картинка": ["picture", "сурет"],

  // tree editor
  "Ещё корень": ["Another root", "Тағы түбір"],
  "Пункт верхнего уровня": ["Top-level item", "Жоғарғы деңгей тармағы"],
  "Enter — рядом · Tab / ⇧Tab — уровень · {keys} — порядок · тяните за ручку": [
    "Enter — next to · Tab / ⇧Tab — level · {keys} — order · drag by the handle",
    "Enter — қатарына · Tab / ⇧Tab — деңгей · {keys} — рет · тұтқасынан сүйреңіз",
  ],
  "В описание": ["To description", "Сипаттамаға"],
  "Перетащить": ["Drag", "Сүйреу"],
  "пункт": ["item", "тармақ"],
  "Добавить вложенный пункт": ["Add a nested item", "Ішкі тармақ қосу"],
  "Удалить вместе с вложенными": ["Delete with the nested ones", "Ішкілерімен бірге жою"],

  // link, new map, taking from other cores
  "Ссылка": ["Link", "Сілтеме"],
  "Подпись (необязательно)": ["Caption (optional)", "Атауы (міндетті емес)"],
  "Прикрепить": ["Attach", "Тіркеу"],
  "Нужна ссылка": ["A link is needed", "Сілтеме керек"],
  "Новая карта": ["New map", "Жаңа карта"],
  "Название": ["Title", "Атауы"],
  "Ядро — чего хотите добиться?": ["Core — what do you want to achieve?", "Өзек — неге жеткіңіз келеді?"],
  "Нужны название и ядро": ["A title and a core are needed", "Атауы мен өзек керек"],
  "Брать нечего: в других ядрах нет заметок, консолей и хранилищ": [
    "Nothing to take: other cores have no notes, consoles or stores",
    "Алатын ештеңе жоқ: басқа өзектерде жазбалар, консольдер мен қоймалар жоқ",
  ],
  "Эта карта": ["This map", "Осы карта"],
  "Взять из других ядер": ["Take from other cores", "Басқа өзектерден алу"],
  "Взять": ["Take", "Алу"],
  "Отметьте, что взять": ["Tick what to take", "Нені алатыныңызды белгілеңіз"],

  // search
  "Ничего не нашлось": ["Nothing found", "Ештеңе табылмады"],
  "карта": ["map", "карта"],

  // map canvas (scene.ts)
  "Связанное": ["Linked", "Байланысты"],
  "(ядро)": ["(core)", "(өзек)"],
  "(пусто)": ["(empty)", "(бос)"],
  "срок {day}": ["due {day}", "мерзімі {day}"],
  "срок вышел {day}": ["overdue {day}", "мерзімі өтті {day}"],
  "до {day}": ["by {day}", "{day} дейін"],
  "оригинал удалён": ["original deleted", "түпнұсқа жойылды"],
  "нет кнопок — добавьте в панели": ["no buttons — add them in the panel", "батырмалар жоқ — панельде қосыңыз"],
  "нет файлов": ["no files", "файлдар жоқ"],
  "… ещё {n}": ["… {n} more", "… тағы {n}"],
  "пусто": ["empty", "бос"],

  // terminal and the output of a run
  "Очистить терминал": ["Clear the terminal", "Терминалды тазалау"],
  "Очистить": ["Clear", "Тазалау"],
  "Скрыть терминал": ["Hide the terminal", "Терминалды жасыру"],
  "Остановить": ["Stop", "Тоқтату"],
  "Не удалось остановить «{title}»": ["Could not stop “{title}”", "«{title}» тоқтатылмады"],
  "Не удалось очистить терминал": ["Could not clear the terminal", "Терминал тазаланбады"],
  "Остановить скрипт и то, что он запустил": ["Stop the script and what it started", "Скриптті және ол іске қосқанды тоқтату"],
  "Закрыть (Esc). Скрипт продолжит работать": ["Close (Esc). The script keeps running", "Жабу (Esc). Скрипт жұмысын жалғастырады"],
  "выполняется…": ["running…", "орындалуда…"],
  "завершён": ["finished", "аяқталды"],

  // floating windows
  "Развернуть": ["Expand", "Жаю"],
  "Свернуть": ["Collapse", "Жию"],

  // hex view and sizes
  "В начало": ["To start", "Басына"],
  "Предыдущая страница (←)": ["Previous page (←)", "Алдыңғы бет (←)"],
  "Назад": ["Back", "Артқа"],
  "Смещение в hex — Enter, чтобы перейти": ["Offset in hex — Enter to go", "Hex ығысуы — өту үшін Enter"],
  "Следующая страница (→)": ["Next page (→)", "Келесі бет (→)"],
  "Дальше": ["Next", "Әрі қарай"],
  "В конец": ["To end", "Соңына"],
  "(пустой файл)": ["(empty file)", "(бос файл)"],
  "{n} Б": ["{n} B", "{n} Б"],
  "КБ": ["KB", "КБ"],
  "МБ": ["MB", "МБ"],
  "ГБ": ["GB", "ГБ"],
  "ТБ": ["TB", "ТБ"],
  "нет 2d-контекста": ["no 2D context", "2D контексті жоқ"],

  // about window (about.ts)
  "О программе": ["About", "Бағдарлама туралы"],
  "Версия, автор и лицензия": ["Version, author and license", "Нұсқа, автор және лицензия"],
  "Разбор цели на карте: что мешает, что можно сделать и каков шанс успеха.": [
    "Breaking a goal down on a map: what stands in the way, what can be done and what the chance of success is.",
    "Мақсатты картада талдау: не кедергі, не істеуге болады және сәттілік мүмкіндігі қандай.",
  ],
  "Автор: {author}": ["Author: {author}", "Авторы: {author}"],
  "Лицензия MIT — можно свободно использовать, изменять и распространять.": [
    "MIT License — free to use, change and share.",
    "MIT лицензиясы — еркін пайдалануға, өзгертуге және таратуға болады.",
  ],
  "Лицензии сторонних библиотек — в файле THIRD-PARTY-LICENSES.txt, который поставляется вместе с программой.": [
    "Licenses of third-party libraries are in THIRD-PARTY-LICENSES.txt, which ships with the app.",
    "Бөгде кітапханалардың лицензиялары бағдарламамен бірге келетін THIRD-PARTY-LICENSES.txt файлында.",
  ],
} satisfies Dict;
