//! Translations of the texts made in Rust (see `i18n.rs`): Russian → (English, Kazakh).

pub(super) const TABLE: super::Table = &[
    // ai.rs: errors of the guide
    (
        "Проводник не ответил вовремя — проверьте сеть и попробуйте ещё раз",
        "The Guide did not answer in time — check the network and try again",
        "Жолбасшы уақытында жауап бермеді — желіні тексеріп, қайталап көріңіз",
    ),
    ("сеть: {e}", "network: {e}", "желі: {e}"),
    (
        "это не похоже на ключ Claude API: он начинается с sk-ant-",
        "this does not look like a Claude API key: it starts with sk-ant-",
        "бұл Claude API кілтіне ұқсамайды: ол sk-ant- деп басталады",
    ),
    ("в ответе нет JSON: {e}", "no JSON in the answer: {e}", "жауапта JSON жоқ: {e}"),
    (
        "Claude Code не найден: установите его (npm i -g @anthropic-ai/claude-code) и войдите — claude",
        "Claude Code not found: install it (npm i -g @anthropic-ai/claude-code) and sign in — claude",
        "Claude Code табылмады: оны орнатып (npm i -g @anthropic-ai/claude-code), кіріңіз — claude",
    ),
    ("папка для Claude Code: {e}", "folder for Claude Code: {e}", "Claude Code қалтасы: {e}"),
    ("не смог запустить Claude Code: {e}", "could not start Claude Code: {e}", "Claude Code іске қосылмады: {e}"),
    ("нет {pipe} у Claude Code", "Claude Code has no {pipe}", "Claude Code-та {pipe} жоқ"),
    ("Claude Code не ответил за 5 минут", "Claude Code did not answer within 5 minutes", "Claude Code 5 минут ішінде жауап бермеді"),
    ("Claude Code: вывод не прочитан", "Claude Code: output not read", "Claude Code: шығыс оқылмады"),
    ("Claude Code: ошибки не прочитаны", "Claude Code: errors not read", "Claude Code: қателер оқылмады"),
    ("ошибка", "error", "қате"),
    ("локальная модель не ответила за 10 минут", "the local model did not answer within 10 minutes", "жергілікті модель 10 минут ішінде жауап бермеді"),
    (
        "Ollama не запущена: откройте приложение Ollama или выполните ollama serve",
        "Ollama is not running: open the Ollama app or run ollama serve",
        "Ollama іске қосылмаған: Ollama қолданбасын ашыңыз немесе ollama serve орындаңыз",
    ),
    (
        "в Ollama нет моделей: скачайте, например, ollama pull qwen2.5:14b",
        "Ollama has no models: download one, e.g. ollama pull qwen2.5:14b",
        "Ollama-да модельдер жоқ: жүктеп алыңыз, мысалы, ollama pull qwen2.5:14b",
    ),
    ("неизвестная ошибка", "unknown error", "белгісіз қате"),
    ("Ollama: в ответе нет текста", "Ollama: no text in the answer", "Ollama: жауапта мәтін жоқ"),
    (
        "ключ Claude API не задан или не разблокирован — откройте настройки Проводника",
        "the Claude API key is not set or not unlocked — open the Guide settings",
        "Claude API кілті берілмеген немесе құлпы ашылмаған — Жолбасшы баптауларын ашыңыз",
    ),
    ("ответ: {e}", "answer: {e}", "жауап: {e}"),
    ("модель отказалась отвечать", "the model refused to answer", "модель жауап беруден бас тартты"),
    ("ответ обрезан (max_tokens)", "the answer was cut off (max_tokens)", "жауап қысқартылды (max_tokens)"),
    ("в ответе нет текста", "no text in the answer", "жауапта мәтін жоқ"),
    ("нет поля {k}", "no field {k}", "{k} өрісі жоқ"),
    (
        "Критик не ответил ({e}) — список не проверен.",
        "The critic did not answer ({e}) — the list is not checked.",
        "Сыншы жауап бермеді ({e}) — тізім тексерілмеді.",
    ),
    ("Критик отбросил: {list}.", "The critic dropped: {list}.", "Сыншы алып тастады: {list}."),
    ("напишите сообщение", "write a message", "хабарлама жазыңыз"),
    ("Проводник ответил пустым текстом", "The Guide answered with empty text", "Жолбасшы бос мәтінмен жауап берді"),
];
