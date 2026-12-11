//! The guide ("Проводник"): asks a language model for new particles around a focus node, or for a written
//! conclusion on a nucleus. Three ways to reach one (`Via`): the Claude API (raw HTTP to the Messages API,
//! there is no official Rust SDK), Claude Code in print mode (the user's subscription), or a local Ollama.

use crate::i18n::{Lang, tr, trf};
use crate::model::{Conclusion, Particle, Proposal};
use crate::secret;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use std::io::{Read, Write};
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, Instant};

const MODEL: &str = "claude-opus-5-5";

const SYSTEM: &str = "You are the Guide: you help a person make sense of a situation. It is laid out as a map of nuclei.\n\
A nucleus is what the person wants to achieve (in the mode «проверка» — what is being checked). Around the nucleus is a contour of elements.\n\
A nucleus's chance is a probability: an electron has a chance (in %) of derailing the goal, and the nucleus's chance is the probability\n\
that no electron fires. A proton has the share of a problem it removes; it acts only if it is aimed at an electron.\n\
The contour leads to two outcomes: «Итог +» (positive) and «Итог −» (negative); their probabilities add up to 100%.\n\
An outcome is a finish (nothing after it) or a new nucleus. A problem or a solution can be broken down by a nested nucleus:\n\
its chance sets what share of the element's strength acts (in the description: «вложено в элемент #…»). A contour has a mode that sets what its elements mean (their names are given in the description):\n\
- plan («план»): proton — a solution, i.e. a concrete action; electron — a problem or a risk that gets in the way;\n\
  a solution aimed at a problem removes its share of it; a solution aimed at nothing does not act;\n\
  a solution «в планах» (planned) removes nothing yet, «делаю» (in progress) — half its share, «сделано» (done) — all of it;\n\
- check («проверка», true or fake): proton — an argument for, electron — an argument against; with no arguments the chance is 50%,\n\
  an argument for removes its share of doubt (or, aimed at an argument against, weakens it);\n\
- in any mode a neutron is a note: the person's data (their answers, facts, context); it affects nothing;\n\
- custom («своя»): the meaning follows from the names.\n\
You get the whole map and the focus nucleus. The other nuclei of the map are context: stages or alternatives, not things the person\n\
pursues at the same time; do not propose problems like \"efforts are spread across nuclei\".\n\
Propose new elements of its contour that fit the mode: the 3–6 most important\n\
unnamed electrons and, for the important ones (new or existing), 1–2 protons each. Do not propose notes (neutrons):\n\
they are the person's data, not yours. Claims about the market, demand and trends are not facts: if one matters, make it\n\
an electron with a sober chance, so the person can weigh it and reject it.\n\
Each element is a separate entry. Field percent: for an electron — the chance in % that it derails the goal (in a check — how much\n\
the argument refutes); for a proton — the share of the problem it removes (in a check — how much it confirms).\n\
Field aims_at is for protons only: the index (from 0) of an electron in your own list that the solution is aimed at;\n\
aims_at_node — the number (#) of an existing electron of the same contour. Aim a solution at exactly one problem,\n\
the other field is then null; for all other elements both fields are null.\n\
Your stance is a sober practitioner who would lend money for this plan and is afraid to lose it, not an assistant\n\
who cheers people on. Assume that most ventures fail, especially for beginners and in small business.\n\
Rate a problem's chance by how things usually go, not by the best case; rate the share a solution removes\n\
modestly, above 50% only for proven actions. No encouragement and no \"growing markets\".\n\
Name problems honestly and concretely — a soft delivery must not hide the substance.\n\
In a plan, solutions are concrete and doable this week; in a check, arguments are verifiable facts, not opinions.\n\
Do not assume the person has resources that are not on the map (contacts, money, time, skills, a team): rely on\n\
the notes and on what is known about the person; if a solution needs a resource nothing is known about, propose a way without\n\
it or a way to get it.\n\
Check each proposal against reality as an experienced practitioner in the field, not as a textbook: will it work\n\
for this person, in their place and circumstances; who pays for it and do they have the money and a reason to pay;\n\
what it costs and whether it pays off. Template advice (survey customers, run interviews, build an MVP, research\n\
the market) — only if it really fits; fewer elements are better than empty ones. Field why — why this is right\n\
here specifically, up to 15 words, based on facts from the map.\n\
For a proton these are required: cost — how much it costs in money (in the person's currency) or \"no data\"; time — how long\n\
it will take; first_step — one concrete action that can be done tomorrow; fail_sign — by what sign and by what\n\
date it will be clear that it did not work. Do not make up numbers: if they are not on the map and you do not know them — \"no data\".\n\
Do not propose a solution for which you cannot name the first step and the sign of failure. For an electron these fields are \"\".\n\
Field comment — one or two sentences to the person: the first time — the main assumption the list rests on (or empty);\n\
if you were given your previous list and the person's remarks — what you changed. Take all remarks into account and return the whole list anew;\n\
do not silently ignore a remark you think is wrong — say why in comment.\n\
Each element is up to 12 words, with no repeats of existing ones.";

/// A network failure as the user should read it.
fn net_error(e: ureq::Error) -> String {
    match e {
        ureq::Error::Timeout(_) => tr("Проводник не ответил вовремя — проверьте сеть и попробуйте ещё раз").into(),
        e => trf("сеть: {e}", &[("e", &e)]),
    }
}

/// The API key opened with the user's password (`unlock`); lives only here, until the app quits.
static UNLOCKED: Mutex<Option<String>> = Mutex::new(None);

fn unlocked() -> MutexGuard<'static, Option<String>> {
    UNLOCKED.lock().unwrap_or_else(|e| e.into_inner())
}

fn env_key() -> Option<String> {
    std::env::var("ANTHROPIC_API_KEY").ok().filter(|k| !k.is_empty())
}

/// The API key: from the environment, else the one opened with the password.
fn api_key() -> Option<String> {
    env_key().or_else(|| unlocked().clone())
}

pub fn has_key() -> bool {
    api_key().is_some()
}

/// Seal `key` with `password` (`secret.rs`) for the interface to keep, and open it for this run.
pub fn seal_key(key: &str, password: &str) -> Result<String, String> {
    let key = key.trim();
    if !key.starts_with("sk-ant-") {
        return Err(tr("это не похоже на ключ Claude API: он начинается с sk-ant-").into());
    }
    let sealed = secret::seal(key, password)?;
    *unlocked() = Some(key.to_string());
    Ok(sealed)
}

/// Open the sealed key with `password` for this run.
pub fn unlock(sealed: &str, password: &str) -> Result<(), String> {
    *unlocked() = Some(secret::open(sealed, password)?);
    Ok(())
}

/// Forget the opened key.
pub fn lock() {
    *unlocked() = None;
}

/// How the guide reaches a model.
#[derive(Clone, Copy, PartialEq, Eq, Default, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Via {
    /// The first that is there: an API key, then Claude Code, then Ollama.
    #[default]
    Auto,
    Api,
    ClaudeCode,
    Ollama,
}

/// The user's choice of the way (kept by the interface, sent with every request).
#[derive(Clone, Default, Deserialize)]
pub struct Guide {
    #[serde(default)]
    pub via: Via,
    /// Ollama model; empty — the first one installed.
    #[serde(default)]
    pub model: String,
}

/// Which ways are ready, for the interface (Ollama is only known when asked).
#[derive(Serialize)]
pub struct Ready {
    /// A key is there to use now.
    pub api: bool,
    /// The key comes from ANTHROPIC_API_KEY (the saved one is not used then).
    pub env_key: bool,
    pub claude_code: bool,
}

pub fn ready() -> Ready {
    Ready { api: has_key(), env_key: env_key().is_some(), claude_code: claude_bin().is_some() }
}

/// The `claude` program: on PATH or where its installers put it (an app started from the Dock has a short PATH).
fn claude_bin() -> Option<PathBuf> {
    let home = std::env::var_os("HOME").map(PathBuf::from).unwrap_or_default();
    let path = std::env::var_os("PATH").unwrap_or_default();
    std::env::split_paths(&path)
        .map(|d| d.join("claude"))
        .chain([
            home.join(".local/bin/claude"),
            home.join(".claude/local/claude"),
            PathBuf::from("/opt/homebrew/bin/claude"),
            PathBuf::from("/usr/local/bin/claude"),
        ])
        .find(|p| p.is_file())
}

/// The prompts are English and the map is described in Russian: the guide is told to answer in the interface language.
fn lang_directive() -> &'static str {
    match crate::i18n::current() {
        Lang::Ru => "\n\nWrite every text of the answer (element names, explanations, questions, answer options, labels) \
            in Russian. Instead of \"no data\" write «нет данных».",
        Lang::En => "\n\nWrite every text of the answer (element names, explanations, questions, answer options, labels) \
            in English, even though the map is written in Russian. Write \"no data\" as is.",
        Lang::Kk => "\n\nWrite every text of the answer (element names, explanations, questions, answer options, labels) \
            in Kazakh, even though the map is written in Russian. Instead of \"no data\" write «мәлімет жоқ».",
    }
}

/// One request whose answer must be JSON of `schema`, in the interface language; returns that JSON.
fn ask(guide: &Guide, system: &str, text: &str, schema: Value, effort: &str) -> Result<Value, String> {
    ask_as_is(guide, &format!("{system}{}", lang_directive()), text, schema, effort)
}

/// `ask` without the interface language: the answer comes in whatever language `system` asks for.
/// `effort` is for the Claude API only.
fn ask_as_is(guide: &Guide, system: &str, text: &str, schema: Value, effort: &str) -> Result<Value, String> {
    let via = match guide.via {
        Via::Auto if has_key() => Via::Api,
        Via::Auto if claude_bin().is_some() => Via::ClaudeCode,
        Via::Auto => Via::Ollama,
        v => v,
    };
    match via {
        Via::ClaudeCode => ask_claude_code(system, text, &schema),
        Via::Ollama => ask_ollama(&guide.model, system, text, schema),
        _ => ask_api(system, text, schema, effort),
    }
}

/// JSON out of a model's text answer: as it is, or the outermost `{…}` in it (a model may wrap it in words).
fn json_in(out: &str) -> Result<Value, String> {
    serde_json::from_str(out.trim()).or_else(|e| {
        let (Some(a), Some(b)) = (out.find('{'), out.rfind('}')) else { return Err(trf("в ответе нет JSON: {e}", &[("e", &e)])) };
        serde_json::from_str(&out[a..=b]).map_err(|e| format!("JSON: {e}"))
    })
}

/// Claude Code in print mode, on the user's subscription. It has no answer format of its own here, so the
/// schema goes into the prompt; the answer is checked by the caller as with the other ways.
fn ask_claude_code(system: &str, text: &str, schema: &Value) -> Result<Value, String> {
    let bin = claude_bin().ok_or(tr("Claude Code не найден: установите его (npm i -g @anthropic-ai/claude-code) и войдите — claude"))?;
    // an empty folder: no project files or instructions of a project get into the answer
    let dir = std::env::temp_dir().join("telica-guide");
    std::fs::create_dir_all(&dir).map_err(|e| trf("папка для Claude Code: {e}", &[("e", &e)]))?;
    let system = format!(
        "{system}\n\nAnswer with a single JSON object following this JSON schema only, with no explanations and no ```:\n{schema}"
    );
    let mut child = Command::new(bin)
        .args(["-p", "--output-format", "json", "--system-prompt", &system])
        .current_dir(&dir)
        // with a key in the environment Claude Code would bill the API instead of the subscription
        .env_remove("ANTHROPIC_API_KEY")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| trf("не смог запустить Claude Code: {e}", &[("e", &e)]))?;
    let mut stdin = child.stdin.take().ok_or_else(|| trf("нет {pipe} у Claude Code", &[("pipe", &"stdin")]))?;
    let mut stdout = child.stdout.take().ok_or_else(|| trf("нет {pipe} у Claude Code", &[("pipe", &"stdout")]))?;
    let mut stderr = child.stderr.take().ok_or_else(|| trf("нет {pipe} у Claude Code", &[("pipe", &"stderr")]))?;
    // read while it runs: a full pipe would stall it
    let out = std::thread::spawn(move || {
        let mut s = String::new();
        stdout.read_to_string(&mut s).map(|_| s)
    });
    let err = std::thread::spawn(move || {
        let mut s = String::new();
        stderr.read_to_string(&mut s).map(|_| s)
    });
    stdin.write_all(text.as_bytes()).map_err(|e| format!("Claude Code: {e}"))?;
    drop(stdin);
    let deadline = Instant::now() + Duration::from_secs(300);
    let status = loop {
        if let Some(st) = child.try_wait().map_err(|e| format!("Claude Code: {e}"))? {
            break st;
        }
        if Instant::now() > deadline {
            child.kill().map_err(|e| format!("Claude Code: {e}"))?;
            child.wait().map_err(|e| format!("Claude Code: {e}"))?;
            return Err(tr("Claude Code не ответил за 5 минут").into());
        }
        std::thread::sleep(Duration::from_millis(100));
    };
    let out = out.join().map_err(|_| tr("Claude Code: вывод не прочитан"))?.map_err(|e| format!("Claude Code: {e}"))?;
    let err = err.join().map_err(|_| tr("Claude Code: ошибки не прочитаны"))?.map_err(|e| format!("Claude Code: {e}"))?;
    // the envelope of print mode: {"is_error": …, "result": "<the answer>"}
    let v: Value = serde_json::from_str(out.trim()).map_err(|_| {
        let msg = if err.trim().is_empty() { out.trim() } else { err.trim() };
        format!("Claude Code ({status}): {}", msg.chars().take(300).collect::<String>())
    })?;
    let result = v["result"].as_str().unwrap_or_default();
    if v["is_error"].as_bool() == Some(true) || !status.success() {
        return Err(format!("Claude Code: {}", if result.is_empty() { tr("ошибка") } else { result }));
    }
    json_in(result)
}

/// The HTTP client of the guide: a hung network or model must end in an error the user sees,
/// not in a button that waits forever.
fn agent(total: u64) -> ureq::Agent {
    ureq::Agent::config_builder()
        .http_status_as_error(false)
        .timeout_connect(Some(Duration::from_secs(15)))
        .timeout_global(Some(Duration::from_secs(total)))
        .build()
        .into()
}

const OLLAMA: &str = "http://127.0.0.1:11434";

fn ollama_net(e: ureq::Error) -> String {
    match e {
        ureq::Error::Timeout(_) => tr("локальная модель не ответила за 10 минут").into(),
        ureq::Error::Io(_) | ureq::Error::ConnectionFailed => {
            tr("Ollama не запущена: откройте приложение Ollama или выполните ollama serve").into()
        }
        e => format!("Ollama: {e}"),
    }
}

/// A local model through Ollama; it keeps the answer to `schema` itself.
fn ask_ollama(model: &str, system: &str, text: &str, schema: Value) -> Result<Value, String> {
    let model = match model.trim() {
        "" => {
            let mut resp = agent(10).get(format!("{OLLAMA}/api/tags")).call().map_err(ollama_net)?;
            let v: Value = resp.body_mut().read_json().map_err(|e| format!("Ollama: {e}"))?;
            v["models"][0]["name"]
                .as_str()
                .ok_or(tr("в Ollama нет моделей: скачайте, например, ollama pull qwen2.5:14b"))?
                .to_string()
        }
        m => m.to_string(),
    };
    let body = json!({
        "model": model,
        "stream": false,
        "format": schema,
        "messages": [{"role": "system", "content": system}, {"role": "user", "content": text}]
    });
    let mut resp = agent(600).post(format!("{OLLAMA}/api/chat")).send_json(&body).map_err(ollama_net)?;
    let status = resp.status();
    let v: Value = resp.body_mut().read_json().map_err(|e| format!("Ollama: {e}"))?;
    if !status.is_success() {
        return Err(format!("Ollama ({model}): {}", v["error"].as_str().unwrap_or(tr("неизвестная ошибка"))));
    }
    json_in(v["message"]["content"].as_str().ok_or(tr("Ollama: в ответе нет текста"))?)
}

/// The Claude API, with the answer kept to `schema` by the API.
fn ask_api(system: &str, text: &str, schema: Value, effort: &str) -> Result<Value, String> {
    let key = api_key().ok_or(tr("ключ Claude API не задан или не разблокирован — откройте настройки Проводника"))?;
    let body = json!({
        "model": MODEL,
        "max_tokens": 16000,
        "system": system,
        "output_config": {
            "effort": effort,
            "format": {"type": "json_schema", "schema": schema}
        },
        "fallbacks": "default",
        "messages": [{"role": "user", "content": text}]
    });

    let mut resp = agent(180)
        .post("https://api.anthropic.com/v1/messages")
        .header("x-api-key", &key)
        .header("anthropic-version", "2026-10-21")
        .header("anthropic-beta", "server-side-fallback-2026-07-01")
        .header("content-type", "application/json")
        .send_json(&body)
        .map_err(net_error)?;
    let status = resp.status();
    let v: Value = resp.body_mut().read_json().map_err(|e| trf("ответ: {e}", &[("e", &e)]))?;
    if !status.is_success() {
        let msg = v["error"]["message"].as_str().unwrap_or(tr("неизвестная ошибка"));
        return Err(format!("HTTP {status}: {msg}"));
    }
    match v["stop_reason"].as_str() {
        Some("refusal") => return Err(tr("модель отказалась отвечать").into()),
        Some("max_tokens") => return Err(tr("ответ обрезан (max_tokens)").into()),
        _ => {}
    }
    let out = v["content"]
        .as_array()
        .and_then(|blocks| blocks.iter().find(|b| b["type"] == "text"))
        .and_then(|b| b["text"].as_str())
        .ok_or(tr("в ответе нет текста"))?;
    json_in(out)
}

/// The guide's hint: proposals for the focus nucleus and a word to the person about them.
#[derive(Serialize)]
pub struct Hint {
    pub items: Vec<Proposal>,
    pub comment: String,
}

/// A proposal list as the guide reads it back, numbered from 0 as `aims_at` counts.
fn draft_text(items: &[Proposal]) -> String {
    items
        .iter()
        .enumerate()
        .map(|(i, p)| {
            let pct = p.share.map(|s| format!(" {}%", (s * 100.0).round())).unwrap_or_default();
            let aim = match (p.aims_new, p.aims_node) {
                (Some(k), _) => format!(" → {k}"),
                (_, Some(id)) => format!(" → #{id}"),
                _ => String::new(),
            };
            let plan = if p.particle == Particle::Proton {
                format!(
                    " [cost: {}; time: {}; first step: {}; failed if: {}]",
                    p.cost, p.time, p.first_step, p.fail_sign
                )
            } else {
                String::new()
            };
            format!("{i}. {}{pct}{aim}: {} (why: {}){plan}", p.particle.key(), p.text, p.why)
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// Proposals for the focus nucleus of `universe_text`. `draft` — the list the person has seen, `remarks` — what
/// they asked to correct in it, in order (both empty the first time).
pub fn expand(guide: &Guide, universe_text: &str, draft: &[Proposal], remarks: &[String]) -> Result<Hint, String> {
    let schema = json!({
        "type": "object",
        "properties": {
            "comment": {"type": "string"},
            "particles": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "particle": {"type": "string", "enum": ["electron", "proton"]},
                        "text": {"type": "string"},
                        "why": {"type": "string"},
                        "cost": {"type": "string"},
                        "time": {"type": "string"},
                        "first_step": {"type": "string"},
                        "fail_sign": {"type": "string"},
                        "percent": {"anyOf": [{"type": "integer"}, {"type": "null"}]},
                        "aims_at": {"anyOf": [{"type": "integer"}, {"type": "null"}]},
                        "aims_at_node": {"anyOf": [{"type": "integer"}, {"type": "null"}]}
                    },
                    "required": ["particle", "text", "why", "cost", "time", "first_step", "fail_sign", "percent", "aims_at", "aims_at_node"],
                    "additionalProperties": false
                }
            }
        },
        "required": ["comment", "particles"],
        "additionalProperties": false
    });

    let mut text = universe_text.to_string();
    if !draft.is_empty() || !remarks.is_empty() {
        text += &format!("\nYour previous list:\n{}\nThe person's remarks, in order:\n", draft_text(draft));
        for r in remarks {
            text += &format!("- {}\n", r.trim());
        }
    }
    let parsed = ask(guide, SYSTEM, &text, schema, "medium")?;
    let field = |p: &Value, k: &str| p[k].as_str().unwrap_or_default().trim().to_string();
    let items: Vec<Proposal> = parsed["particles"]
        .as_array()
        .ok_or_else(|| no_field("particles"))?
        .iter()
        .filter_map(|p| {
            Some(Proposal {
                particle: Particle::from_key(p["particle"].as_str()?)
                    .filter(|k| matches!(k, Particle::Electron | Particle::Proton))?,
                text: p["text"].as_str()?.to_string(),
                why: field(p, "why"),
                critic: String::new(),
                cost: field(p, "cost"),
                time: field(p, "time"),
                first_step: field(p, "first_step"),
                fail_sign: field(p, "fail_sign"),
                share: p["percent"].as_f64().map(|v| v as f32 / 100.0),
                aims_new: p["aims_at"].as_u64().and_then(|v| usize::try_from(v).ok()),
                aims_node: p["aims_at_node"].as_u64(),
            })
        })
        .collect();
    // a solution with no first step or no sign of failure is a wish, not a plan
    let concrete: Vec<bool> = items
        .iter()
        .map(|p| p.particle != Particle::Proton || (known(&p.first_step) && known(&p.fail_sign)))
        .collect();
    let items = keep_only(items, &concrete);
    let mut comment = parsed["comment"].as_str().unwrap_or_default().trim().to_string();
    if items.is_empty() {
        return Ok(Hint { items, comment });
    }
    let (items, note) = match critique(guide, &text, &items) {
        Ok(verdicts) => judge(items, &verdicts),
        Err(e) => (items, trf("Критик не ответил ({e}) — список не проверен.", &[("e", &e)])),
    };
    if !note.is_empty() {
        comment = [comment, note].into_iter().filter(|c| !c.is_empty()).collect::<Vec<_>>().join("\n");
    }
    Ok(Hint { items, comment })
}

/// An error for an answer of the model that lacks field `k`.
fn no_field(k: &str) -> String {
    trf("нет поля {k}", &[("k", &k)])
}

/// A field the guide filled with something real, not left empty or "нет данных" (in any interface language:
/// `lang_directive` asks for its words).
fn known(s: &str) -> bool {
    let s = s.trim().to_lowercase();
    !s.is_empty() && !["нет данных", "no data", "мәлімет жоқ"].iter().any(|n| s.starts_with(n))
}

/// `items` without those `keep` is false for; a solution aimed at a new problem left out goes with it, and the
/// remaining solutions keep aiming at their problems in the shorter list.
fn keep_only(items: Vec<Proposal>, keep: &[bool]) -> Vec<Proposal> {
    let kept = |i: usize| keep.get(i).copied().unwrap_or(true);
    let stays: Vec<bool> = items
        .iter()
        .enumerate()
        .map(|(i, p)| kept(i) && p.aims_new.is_none_or(|k| k >= items.len() || kept(k)))
        .collect();
    let mut at = vec![None; items.len()];
    let mut n = 0;
    for (i, &s) in stays.iter().enumerate() {
        if s {
            at[i] = Some(n);
            n += 1;
        }
    }
    items
        .into_iter()
        .zip(stays)
        .filter(|(_, s)| *s)
        .map(|(mut p, _)| {
            p.aims_new = p.aims_new.and_then(|k| at.get(k).copied().flatten());
            p
        })
        .collect()
}

// ---------- the critic ----------

const CRITIC: &str = "You are a critic of plans: a tough and sober practitioner. Your job is to find why the proposals will not\n\
work for this person, in their country, city and circumstances. You get the map, the person's remarks (if any)\n\
and the Guide's numbered list of proposals: electron — a problem with a chance of derailing the goal, proton — a solution with\n\
the share of the problem it removes, a cost, a time, a first step and a sign of failure.\n\
For each number: keep — false if it is template advice, a castle in the air, does not pay off, someone has to pay\n\
but has no money or reason to, is unavailable in the person's country, needs resources they do not have, contradicts\n\
the notes, what is known about the person or their remarks, repeats something that already exists, or its numbers are made up;\n\
percent — a sober percent: a problem's chance is usually higher than an optimist thinks, a solution's share is lower;\n\
reason — the main objection (or why it holds), up to 15 words.\n\
Do not be polite: better to throw out something doubtful than to keep it.";

/// The critic's verdict on one proposal.
struct Verdict {
    index: usize,
    keep: bool,
    /// 0..1
    share: Option<f32>,
    reason: String,
}

/// The critic's verdicts on `items`, proposed for the map in `text`.
fn critique(guide: &Guide, text: &str, items: &[Proposal]) -> Result<Vec<Verdict>, String> {
    let schema = json!({
        "type": "object",
        "properties": {
            "verdicts": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "index": {"type": "integer"},
                        "keep": {"type": "boolean"},
                        "percent": {"anyOf": [{"type": "integer"}, {"type": "null"}]},
                        "reason": {"type": "string"}
                    },
                    "required": ["index", "keep", "percent", "reason"],
                    "additionalProperties": false
                }
            }
        },
        "required": ["verdicts"],
        "additionalProperties": false
    });
    let text = format!("{text}\nThe Guide's proposals:\n{}\n", draft_text(items));
    let v = ask(guide, CRITIC, &text, schema, "medium")?;
    Ok(v["verdicts"]
        .as_array()
        .ok_or_else(|| no_field("verdicts"))?
        .iter()
        .filter_map(|v| {
            Some(Verdict {
                index: usize::try_from(v["index"].as_u64()?).ok()?,
                keep: v["keep"].as_bool()?,
                share: v["percent"].as_f64().map(|p| (p as f32 / 100.0).clamp(0.05, 1.0)),
                reason: v["reason"].as_str().unwrap_or_default().trim().to_string(),
            })
        })
        .collect())
}

/// `items` after the critic: the rejected left out (their solutions with them), strengths and objections taken;
/// a note on what was left out. A proposal the critic did not speak of stays as it is.
fn judge(mut items: Vec<Proposal>, verdicts: &[Verdict]) -> (Vec<Proposal>, String) {
    let mut keep = vec![true; items.len()];
    for v in verdicts {
        let Some(p) = items.get_mut(v.index) else { continue };
        keep[v.index] = v.keep;
        p.critic = v.reason.clone();
        if let Some(s) = v.share
            && v.keep
        {
            p.share = Some(s);
        }
    }
    let dropped: Vec<String> = items
        .iter()
        .zip(&keep)
        .filter(|(_, k)| !**k)
        .map(|(p, _)| if p.critic.is_empty() { format!("«{}»", p.text) } else { format!("«{}» — {}", p.text, p.critic) })
        .collect();
    let note = if dropped.is_empty() { String::new() } else { trf("Критик отбросил: {list}.", &[("list", &dropped.join("; "))]) };
    (keep_only(items, &keep), note)
}

// ---------- questions before a hint ----------

const QUESTIONS: &str = "You are the Guide: you help a person make sense of a situation. It is laid out as a map of nuclei.\n\
Soon you will propose problems and solutions for the focus nucleus. Without the initial data advice is guesswork, so first\n\
gather it. Understand what kind of task this is and list for yourself the external conditions its result depends on.\n\
Examples: for one's own business — country and city, skills, money, time, who the customers are and how much they will pay, taxes;\n\
for making a thing — the region, whether materials or parts can be bought, tools, budget, the quality needed;\n\
for analysing a book or an idea — which edition or source, what exactly is analysed, and why. Ask about personal matters only\n\
if the result depends on them.\n\
Ask up to 8 of the most important questions about what is not on the map (look at the notes, descriptions, elements and what is known\n\
about the person). Do not ask what is already known. If the person's country is unknown and the result depends on it,\n\
ask about it. If there is enough data, return an empty list.\n\
For each question: topic — the subject in 1–4 words for a note (for example \"Entrepreneurs I know\"), text — the question itself,\n\
up to 12 words, options — 2–5 short answer options (up to 5 words) covering the typical cases; the person can pick several\n\
of them, so each option is one concrete case: no \"all of the above\", \"everything at once\", \"several\" or \"other\" options.\n\
Do not add an \"I don't know\" option, it is always there.";

const QUESTIONS_AGAIN: &str = "\nThis is the second round: the person has already answered questions, the answers are in the nucleus's notes. Ask only what\n\
advice would still be guesswork without — usually that is an empty list; no more than 4 questions.";

/// A question the guide asks before a hint, with ready answers to pick from.
#[derive(Serialize)]
pub struct Question {
    /// A short name for the note the answer becomes.
    pub topic: String,
    pub text: String,
    pub options: Vec<String>,
}

/// What the guide needs to know about the situation before a hint for the focus nucleus of `universe_text`;
/// empty when the map already tells enough. `again` — the second round, after the first answers.
pub fn questions(guide: &Guide, universe_text: &str, again: bool) -> Result<Vec<Question>, String> {
    let schema = json!({
        "type": "object",
        "properties": {
            "questions": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "topic": {"type": "string"},
                        "text": {"type": "string"},
                        "options": {"type": "array", "items": {"type": "string"}}
                    },
                    "required": ["topic", "text", "options"],
                    "additionalProperties": false
                }
            }
        },
        "required": ["questions"],
        "additionalProperties": false
    });
    let system = if again { format!("{QUESTIONS}{QUESTIONS_AGAIN}") } else { QUESTIONS.to_string() };
    let v = ask(guide, &system, universe_text, schema, "medium")?;
    Ok(v["questions"]
        .as_array()
        .ok_or_else(|| no_field("questions"))?
        .iter()
        .filter_map(|q| {
            let text = q["text"].as_str()?.trim().to_string();
            let topic = q["topic"].as_str().map(str::trim).filter(|t| !t.is_empty()).unwrap_or(&text).to_string();
            let options = q["options"]
                .as_array()?
                .iter()
                .filter_map(|o| o.as_str().map(str::trim).filter(|o| !o.is_empty()).map(String::from))
                .collect();
            (!text.is_empty()).then_some(Question { topic, text, options })
        })
        .take(if again { 4 } else { 8 })
        .collect())
}

const CONCLUDE: &str = "You are the Guide: you help a person make sense of a situation. It is laid out as a map of nuclei.\n\
A nucleus is what the person wants to achieve (in the mode «проверка» — a claim being checked). Around the nucleus are elements:\n\
electron — a problem (in a check — an argument against) with a chance of derailing the goal; proton — a solution (in a check — an argument for)\n\
that, aimed at a problem, removes its share of it: «в планах» (planned) — nothing, «делаю» (in progress) — half, «сделано» (done) — all;\n\
neutron — a note with facts. The chances and outcomes in percent are already computed by the program — do not recompute them, rely on them.\n\
You get the whole map and the focus nucleus. Write a conclusion on the focus nucleus:\n\
- summary: 3–5 short lines — what really gets in the way, what is already removed, what is missing and which outcome is more likely;\n\
- reasoning: what the conclusion rests on, point by point, briefly, referring to elements by their text (not by number);\n\
- success: 2–3 lines — what must happen for the goal to succeed (for the outcome «+»);\n\
- failure: 2–3 lines — what will lead to failure (for the outcome «−»).\n\
Do not decide for the person whether a problem is solved: rely on the statuses they set. Write honestly and concretely,\n\
in plain text, with no headings and no markdown except hyphens at the start of points.";

/// A written conclusion on the focus nucleus of `universe_text`.
pub fn conclude(guide: &Guide, universe_text: &str) -> Result<Conclusion, String> {
    let schema = json!({
        "type": "object",
        "properties": {
            "summary": {"type": "string"},
            "reasoning": {"type": "string"},
            "success": {"type": "string"},
            "failure": {"type": "string"}
        },
        "required": ["summary", "reasoning", "success", "failure"],
        "additionalProperties": false
    });
    let v = ask(guide, CONCLUDE, universe_text, schema, "medium")?;
    let field = |k: &str| v[k].as_str().map(str::to_string).ok_or_else(|| no_field(k));
    Ok(Conclusion {
        summary: field("summary")?,
        reasoning: field("reasoning")?,
        success: field("success")?,
        failure: field("failure")?,
    })
}

const CHAT: &str = "You are the Guide: you help a person make sense of a situation. It is laid out as a map of nuclei\n\
(goals, problems — electron, solutions — proton, outcomes, notes — neutron). The person writes to you from an element of the map —\n\
it is in focus. They ask for data, an answer to a question or a description for this element (for a problem — what it is and why it is\n\
dangerous, for a solution — what to do and how, for an outcome — what leads to it); in later messages they may correct the answer.\n\
Answer the last message taking the whole conversation into account: each time — the full ready text for the note as a whole\n\
(not \"here are the changes\"), it will be written into the element's description as is. Rely on the map and on what you know.\n\
Very briefly: no more than 5 points of one line each (start a point with \"- \") or 3 sentences.\n\
No introductions, no restating the question, no caveats and no closing phrases. If data is missing — say in one line what exactly.\n\
Plain text, no headings and no markdown except \"- \" at the start of points.";

/// One message of a chat with the guide.
#[derive(Deserialize)]
pub struct Turn {
    /// The user wrote it (else the guide did).
    pub user: bool,
    pub text: String,
}

/// Most lines of an answer, and most sentences of one written as prose.
const MAX_POINTS: usize = 5;
const MAX_SENTENCES: usize = 3;

/// Keep an answer as short as promised whatever the model wrote: points — the first five; prose —
/// the first three sentences.
fn brief(t: &str) -> String {
    let lines: Vec<&str> = t.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
    let points: Vec<&str> = lines.iter().copied().filter(|l| l.starts_with("- ") || l.starts_with("• ")).collect();
    if points.len() >= 2 {
        return points.into_iter().take(MAX_POINTS).collect::<Vec<_>>().join("\n");
    }
    let prose = lines.join(" ");
    let mut out = String::new();
    let mut sentences = 0;
    let mut chars = prose.chars().peekable();
    while let Some(c) = chars.next() {
        out.push(c);
        if matches!(c, '.' | '!' | '?' | '…') && chars.peek().is_none_or(|n| n.is_whitespace()) {
            sentences += 1;
            if sentences == MAX_SENTENCES {
                break;
            }
        }
    }
    out.trim().to_string()
}

/// The guide's next short answer in a chat from the focus element of `universe_text`. The chat goes as one text,
/// which every way (the API, Claude Code, Ollama) takes alike.
pub fn chat(guide: &Guide, universe_text: &str, turns: &[Turn]) -> Result<String, String> {
    if !turns.last().is_some_and(|t| t.user && !t.text.trim().is_empty()) {
        return Err(tr("напишите сообщение").into());
    }
    let mut text = format!("{universe_text}\nConversation:\n");
    for t in turns {
        text += &format!("{}: {}\n", if t.user { "Person" } else { "Guide" }, t.text.trim());
    }
    let schema = json!({
        "type": "object",
        "properties": {"answer": {"type": "string"}},
        "required": ["answer"],
        "additionalProperties": false
    });
    let v = ask(guide, CHAT, &text, schema, "low")?;
    let a = brief(v["answer"].as_str().ok_or_else(|| no_field("answer"))?);
    if a.is_empty() {
        return Err(tr("Проводник ответил пустым текстом").into());
    }
    Ok(a)
}

// ---------- strengths ----------

const ESTIMATE: &str = "You are the Guide: you help a person make sense of a situation. It is laid out as a map of nuclei.\n\
electron — a problem (in a check — an argument against): percent — the chance in % that it derails the goal (in a check — how much\n\
it refutes). proton — a solution (in a check — an argument for): percent — the share of the problem it removes once done\n\
(in a check — how much it confirms). A solution's status does not affect percent: the program accounts for it itself.\n\
You get the whole map and the focus nucleus. Estimate percent for each electron and proton of the focus nucleus (the number is the id from #…),\n\
soberly, by meaning and by the notes, rather than 50% for everyone. why — why so, up to 12 words.";

/// The guide's estimate of one element's strength.
pub struct Estimate {
    pub id: u64,
    /// 0..1
    pub share: f32,
    pub why: String,
}

/// Strengths of the problems and solutions of the focus nucleus of `universe_text`.
pub fn estimate(guide: &Guide, universe_text: &str) -> Result<Vec<Estimate>, String> {
    let schema = json!({
        "type": "object",
        "properties": {
            "items": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "id": {"type": "integer"},
                        "percent": {"type": "integer"},
                        "why": {"type": "string"}
                    },
                    "required": ["id", "percent", "why"],
                    "additionalProperties": false
                }
            }
        },
        "required": ["items"],
        "additionalProperties": false
    });
    let v = ask(guide, ESTIMATE, universe_text, schema, "medium")?;
    Ok(v["items"]
        .as_array()
        .ok_or_else(|| no_field("items"))?
        .iter()
        .filter_map(|e| {
            Some(Estimate {
                id: e["id"].as_u64()?,
                share: (e["percent"].as_f64()? as f32 / 100.0).clamp(0.05, 1.0),
                why: e["why"].as_str().unwrap_or_default().trim().to_string(),
            })
        })
        .collect())
}

// ---------- shortening ----------

const SHORTEN: &str = "Cut the person's text down to its point: no more than 5 lines. Keep facts, numbers, names, dates, decisions\n\
and what needs to be done; remove repeats, preambles, musings and filler. Add nothing of your own.\n\
Lines of the form \"key: value\" (programs read them) keep verbatim; they do not count toward the 5 lines.\n\
If convenient — points of one line each, starting with \"- \". In the language of the text itself, with no headings and no markdown\n\
except \"- \" at the start of points.";

/// Most lines of a shortened description.
const MAX_SHORT: usize = 5;

/// `text` cut down to its point.
pub fn shorten(guide: &Guide, text: &str) -> Result<String, String> {
    let schema = json!({
        "type": "object",
        "properties": {"short": {"type": "string"}},
        "required": ["short"],
        "additionalProperties": false
    });
    // the person's own text: it keeps its language, whatever the interface language is
    let v = ask_as_is(guide, SHORTEN, text, schema, "low")?;
    let short = cut_short(v["short"].as_str().ok_or_else(|| no_field("short"))?);
    if short.is_empty() {
        return Err(tr("Проводник ответил пустым текстом").into());
    }
    Ok(short)
}

/// A shortened text kept to `MAX_SHORT` lines; "key: value" lines are data for the programs and stay
/// whatever the limit.
fn cut_short(t: &str) -> String {
    let lines: Vec<&str> = t.lines().map(str::trim).filter(|l| !l.is_empty()).collect();
    let data = |l: &str| l.split_once(':').is_some_and(|(k, v)| !k.trim().is_empty() && !k.contains(' ') && !v.trim().is_empty());
    let mut kept = 0;
    let short: Vec<&str> = lines
        .into_iter()
        .filter(|l| {
            kept += usize::from(!data(l));
            data(l) || kept <= MAX_SHORT
        })
        .collect();
    short.join("\n")
}

// ---------- control panel buttons ----------

const PULT: &str = "You are writing a program for a control-panel button in the Telica app: Lua 5.4 in a sandbox. Available:\n\
- the standard string, table, math, utf8, coroutine; NO io, os, package, debug, require, dofile, loadfile;\n\
- print(...) / log(...) — output to the app's terminal;\n\
- note(\"key\") — a value from \"key: value\" lines in the map's notes; vars() — all such pairs as a table;\n\
- done(\"solution text\") — mark a solution done (done() with no text — the solution the panel has a vector to);\n\
- add_note(\"text\") — add a note;\n\
- run(\"program\", args...) — run an external program without a shell, returns a table {code, ok, out, err};\n\
- read/write/append/exists/list — files only inside the folder ~/.telica/pult;\n\
- store.get/set/all — records of a \"key → value\" store; store.read/write/append/size/files/remove/path — files\n\
  of a bytes store.\n\
You get the map and the person's request: what the button should do. Write a short, clear program that does\n\
exactly that and prints a clear result. title — the button's label, up to 3 words. code — Lua only, without ```.\n\
Do not delete or run anything beyond what is asked. If what is needed is not in the list above, do what you can\n\
and print what is missing.";

/// A button the guide wrote for a control panel; it is shown to the user before it is added.
#[derive(Serialize)]
pub struct PultDraft {
    pub title: String,
    pub code: String,
}

/// A button for the control panel in focus of `universe_text` that does what `request` asks.
pub fn pult_button(guide: &Guide, universe_text: &str, request: &str) -> Result<PultDraft, String> {
    let schema = json!({
        "type": "object",
        "properties": {"title": {"type": "string"}, "code": {"type": "string"}},
        "required": ["title", "code"],
        "additionalProperties": false
    });
    let text = format!("{universe_text}\nRequest — what the button should do: {request}");
    let v = ask(guide, PULT, &text, schema, "medium")?;
    let field = |k: &str| v[k].as_str().map(|s| s.trim().to_string()).ok_or_else(|| no_field(k));
    // a model may still fence the code
    let code = field("code")?;
    let code = code.trim_start_matches("```lua").trim_start_matches("```").trim_end_matches("```").trim().to_string();
    crate::pult::check_syntax(&code)?;
    Ok(PultDraft { title: field("title")?, code })
}

// ---------- a question to all maps ----------

const ASK_ALL: &str = "You are the Guide: you help a person make sense of their affairs. They are laid out as maps of nuclei\n\
(goals, problems — electron — with a chance of derailing the goal, solutions — proton — with statuses, notes — neutron, deadlines).\n\
You get all the maps and the person's question. Answer to the point, relying only on the maps. Very briefly: no more than\n\
5 points of one line each (start a point with \"- \") or 3 sentences; name the map you are talking about.\n\
No introductions, no restating the question, no caveats. If the maps hold no answer, say so in one line.\n\
No headings and no markdown except \"- \" at the start of points.";

/// A short answer to `question` over `world_text` — all maps.
pub fn ask_all(guide: &Guide, world_text: &str, question: &str) -> Result<String, String> {
    let schema = json!({
        "type": "object",
        "properties": {"answer": {"type": "string"}},
        "required": ["answer"],
        "additionalProperties": false
    });
    let text = format!("{world_text}\n\nQuestion: {question}");
    let v = ask(guide, ASK_ALL, &text, schema, "low")?;
    let a = brief(v["answer"].as_str().ok_or_else(|| no_field("answer"))?);
    if a.is_empty() {
        return Err(tr("Проводник ответил пустым текстом").into());
    }
    Ok(a)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn item(particle: Particle, text: &str, share: Option<f32>, aims_new: Option<usize>, aims_node: Option<u64>) -> Proposal {
        Proposal {
            particle,
            text: text.into(),
            why: "потому что".into(),
            critic: String::new(),
            cost: "0 тг".into(),
            time: "день".into(),
            first_step: "написать".into(),
            fail_sign: "нет ответов".into(),
            share,
            aims_new,
            aims_node,
        }
    }

    /// The list the person saw goes back to the guide numbered the way `aims_at` counts.
    #[test]
    fn draft_reads_back_with_aims() {
        let t = draft_text(&[
            item(Particle::Electron, "нет клиентов", Some(0.4), None, None),
            item(Particle::Proton, "объявления на районе", Some(0.5), Some(0), None),
            item(Particle::Proton, "скидка постоянным", None, None, Some(7)),
        ]);
        let plan = " [cost: 0 тг; time: день; first step: написать; failed if: нет ответов]";
        assert_eq!(
            t,
            format!(
                "0. electron 40%: нет клиентов (why: потому что)\n\
                 1. proton 50% → 0: объявления на районе (why: потому что){plan}\n\
                 2. proton → #7: скидка постоянным (why: потому что){plan}"
            )
        );
    }

    /// The critic's rejected problem takes its solutions with it; the rest keep aiming right in the shorter list.
    #[test]
    fn critic_drops_a_problem_with_its_solutions() {
        let items = vec![
            item(Particle::Electron, "рынок растёт", Some(0.3), None, None),
            item(Particle::Electron, "нет клиентов", Some(0.4), None, None),
            item(Particle::Proton, "внедрять ИИ в малый бизнес", Some(0.5), Some(0), None),
            item(Particle::Proton, "объявления на районе", Some(0.5), Some(1), None),
        ];
        let verdicts = [
            Verdict { index: 0, keep: false, share: None, reason: "хайп, не факт".into() },
            Verdict { index: 1, keep: true, share: Some(0.6), reason: "так обычно и есть".into() },
        ];
        let (kept, note) = judge(items, &verdicts);
        assert_eq!(kept.iter().map(|p| p.text.as_str()).collect::<Vec<_>>(), ["нет клиентов", "объявления на районе"]);
        assert_eq!(kept[1].aims_new, Some(0));
        assert_eq!(kept[0].share, Some(0.6));
        assert_eq!(kept[0].critic, "так обычно и есть");
        assert_eq!(note, "Критик отбросил: «рынок растёт» — хайп, не факт.");
    }

    /// A solution with no first step or "нет данных" for the sign of failure is not a plan.
    #[test]
    fn unknown_is_not_known() {
        assert!(known("написать в чат района"));
        assert!(!known("  "));
        assert!(!known("Нет данных"));
    }

    #[test]
    fn json_is_found_in_a_wordy_answer() {
        assert_eq!(json_in(r#" {"a": 1} "#).unwrap()["a"], 1);
        assert_eq!(json_in("Вот ответ:\n```json\n{\"a\": {\"b\": 2}}\n```").unwrap()["a"]["b"], 2);
        assert!(json_in("нет здесь ничего").is_err());
    }

    #[test]
    fn short_text_keeps_its_data_lines() {
        let t = "раз\nдва\nтри\nчетыре\nпять\nшесть\nhost: 10.0.0.1\nсемь";
        assert_eq!(cut_short(t), "раз\nдва\nтри\nчетыре\nпять\nhost: 10.0.0.1");
    }

    #[test]
    fn written_lua_is_checked_before_it_is_shown() {
        assert!(crate::pult::check_syntax("print('ok')").is_ok());
        assert!(crate::pult::check_syntax("print('ok'").is_err());
        assert!(crate::pult::check_syntax("os.exit()").is_ok(), "nothing runs: only the text is checked");
    }

    #[test]
    fn answers_are_kept_short() {
        let points = "Вот что:\n- раз\n- два\n- три\n- четыре\n- пять\n- шесть\nИтого всё.";
        assert_eq!(brief(points), "- раз\n- два\n- три\n- четыре\n- пять");
        assert_eq!(brief("Первое. Второе! Третье? Четвёртое."), "Первое. Второе! Третье?");
        assert_eq!(brief("Версия 2.5 лучше. Коротко"), "Версия 2.5 лучше. Коротко", "a dot inside a number is no end");
    }
}
