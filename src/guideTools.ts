// Windows of the guide's tools: estimated strengths to accept or not, a control panel button it writes
// (seen before it is added), a question to all maps. Modal; the caller keeps track of the open modal.

import { api } from "./api";
import { addButton } from "./device";
import { guideDetail, guideNote, guideRequest, thinkingHtml } from "./guide";
import { LOCALE, t } from "./i18n";
import { ICON, helpTip } from "./icons";
import type { ChatTurn, EstimateRow, GuideHint, GuideProposal, GuideQuestion, Names, PultButton, PultDraft, Snapshot } from "./types";

export interface ToolHost {
  snap: () => Snapshot | null;
  /** Run a command: errors become a toast, the snapshot is polled after; undefined on error. */
  act: <T>(f: () => Promise<T>) => Promise<T | undefined>;
  toast: (msg: string) => void;
  open: (el: HTMLElement) => void;
  close: () => void;
}

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const pct = (v: number) => `${Math.round(v * 100)}%`;

/** A modal window with `cls` on its dialog; Escape and a click outside close it. */
function modal(host: ToolHost, cls: string) {
  const el = document.createElement("div");
  el.className = "modal";
  el.innerHTML = `<div class="dialog guide-tool ${cls}" role="dialog"></div>`;
  const box = el.querySelector<HTMLElement>(".dialog")!;
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    e.preventDefault();
    e.stopPropagation();
    close();
  };
  const close = () => {
    window.removeEventListener("keydown", onKey, true);
    el.remove();
    host.close();
  };
  el.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t === el || t.closest("[data-no]")) close();
  });
  window.addEventListener("keydown", onKey, true);
  document.body.appendChild(el);
  host.open(el);
  return { box, close };
}

// ---------------- questions before a hint ----------------

const DONT_KNOW = t("не знаю");

/** The guide's questions about the situation: for each, any of the ready answers plus one's own, or "не знаю";
 * `done` gets the answers as note texts («тема: ответ, ответ»), unanswered ones left out. `again` — the second round. Closing the
 * window cancels the hint. */
export function questionsDialog(host: ToolHost, qs: GuideQuestion[], again: boolean, done: (answers: string[]) => void) {
  const { box, close } = modal(host, "questions-dialog");
  const list = qs
    .map((q, i) => {
      const opts = [...q.options, DONT_KNOW]
        .map(
          (o) =>
            `<label class="qa-opt"><input type="checkbox" name="qa${i}" value="${esc(o)}"${o === DONT_KNOW ? " data-dk" : ""}> ${esc(o)}</label>`,
        )
        .join("");
      return `<div class="qa">
        <b>${esc(q.text)}</b>
        <div class="qa-opts">${opts}</div>
        <input class="qa-own" data-i="${i}" placeholder="${t("Свой ответ")}">
      </div>`;
    })
    .join("");
  const title = again ? t("Ещё немного уточнений") : t("Сначала — исходные данные");
  box.innerHTML = `<div class="q">${ICON.sparkle} ${title}</div>
    <div class="muted">${t("Ответы станут заметками ядра, и Проводник будет на них опираться. Можно ответить не на все.")}</div>
    <div class="qa-list">${list}</div>
    <div class="row end"><button data-no>${t("Отмена")}</button><button class="ai" data-go>${ICON.sparkle} ${t("Дальше")}</button></div>`;
  // "не знаю" excludes everything else; ready answers and one's own add up
  const dontKnow = (i: string) => box.querySelector<HTMLInputElement>(`input[name="qa${i}"][data-dk]`);
  box.querySelectorAll<HTMLInputElement>(".qa-own").forEach((inp) =>
    inp.addEventListener("input", () => {
      const dk = dontKnow(inp.dataset.i!);
      if (inp.value.trim() && dk) dk.checked = false;
    }),
  );
  box.querySelectorAll<HTMLInputElement>(".qa-opt input").forEach((c) =>
    c.addEventListener("change", () => {
      if (!c.checked) return;
      const i = c.name.slice(2);
      if (c.dataset.dk === undefined) {
        const dk = dontKnow(i);
        if (dk) dk.checked = false;
        return;
      }
      box.querySelectorAll<HTMLInputElement>(`input[name="qa${i}"]`).forEach((o) => (o.checked = o === c));
      const own = box.querySelector<HTMLInputElement>(`.qa-own[data-i="${i}"]`);
      if (own) own.value = "";
    }),
  );
  box.querySelector("[data-go]")!.addEventListener("click", () => {
    const answers = qs.flatMap((q, i) => {
      const picked = [...box.querySelectorAll<HTMLInputElement>(`input[name="qa${i}"]:checked`)].map((c) => c.value);
      const own = box.querySelector<HTMLInputElement>(`.qa-own[data-i="${i}"]`)?.value.trim();
      const a = [...picked, ...(own ? [own] : [])].join(", ");
      return a ? [`${q.topic}: ${a}`] : [];
    });
    close();
    done(answers);
  });
  box.querySelector<HTMLButtonElement>("[data-go]")?.focus();
}

// ---------------- proposals ----------------

/** The guide's proposals for nucleus `focus`, each with why it holds. Nothing is on the map yet: the user asks
 * for corrections in the chat below (the guide sends the whole list again) and adds the checked ones. A solution
 * goes with its new problem: unchecking the problem unchecks it, checking it checks the problem. */
export function proposalsDialog(host: ToolHost, uid: number, focus: number, first: GuideHint, names: Names) {
  const { box, close } = modal(host, "estimate-dialog proposals-dialog");
  let items = first.items;
  let checked = items.map(() => true);
  const turns: ChatTurn[] = first.comment ? [{ user: false, text: first.comment }] : [];
  const remarks: string[] = [];
  let busy = false;
  let draft = "";

  const label = (p: GuideProposal) => {
    const pct = p.share === null ? "" : ` ${Math.round(p.share * 100)}%`;
    return `${esc(p.particle === "electron" ? names.minus : names.plus)}${pct}`;
  };
  const aim = (p: GuideProposal) => {
    const k = p.aims_new;
    return p.particle === "proton" && k !== null && items[k]?.particle === "electron" ? k : null;
  };

  const render = () => {
    const list = items
      .map((p, i) => {
        const to = aim(p);
        const target = to === null ? "" : `<span class="muted">→ ${esc(items[to].text)}</span>`;
        const fact = (k: string, v: string) => (v ? `<span><span class="muted">${k}:</span> ${esc(v)}</span>` : "");
        const plan =
          p.particle === "proton"
            ? fact(t("Стоимость"), p.cost) + fact(t("Срок"), p.time) + fact(t("Первый шаг"), p.first_step) + fact(t("Не сработало, если"), p.fail_sign)
            : "";
        const critic = p.critic ? `<span class="prop-critic">${t("Критик: {text}", { text: esc(p.critic) })}</span>` : "";
        return `<label class="est-row">
          <input type="checkbox" data-i="${i}" ${checked[i] ? "checked" : ""} ${busy ? "disabled" : ""}>
          <span class="est-text"><b>${esc(p.text)}</b>${target}<span class="muted">${esc(p.why)}</span>${plan}${critic}</span>
          <span class="est-val ${p.particle}">${label(p)}</span>
        </label>`;
      })
      .join("");
    const log = turns
      .map((t) => `<div class="chat-msg ${t.user ? "me" : "guide"}">${t.text.split("\n").map((l) => `<div>${esc(l)}</div>`).join("")}</div>`)
      .join("");
    box.innerHTML = `<div class="q">${ICON.sparkle} ${t("Предложения Проводника")}</div>
      <div class="muted">${t("На карте пока ничего не изменилось. Не нравится — напишите ниже, что поправить: Проводник пришлёт исправленный список. На карту попадут только отмеченные.")}</div>
      <div class="est-list ${busy ? "busy" : ""}">${list || `<div class="muted">${t("Список пуст.")}</div>`}</div>
      ${log ? `<div class="chat-log">${log}</div>` : ""}
      <textarea data-msg rows="3" ${busy ? "disabled" : ""} placeholder="${t("Что поправить? Например: у мелкого бизнеса нет денег на это — убери  (⌘↵ — отправить)")}">${esc(draft)}</textarea>
      <div class="row end">
        <button data-no>${t("Отмена")}</button>
        <button data-send ${busy ? "disabled" : ""}>${busy ? thinkingHtml(t("переделывает")) : t("Поправить")}</button>
        <button class="ai" data-apply ${busy || !items.length ? "disabled" : ""}>${ICON.check} ${t("Добавить отмеченные")}</button>
      </div>`;
    const ta = box.querySelector<HTMLTextAreaElement>("[data-msg]")!;
    ta.addEventListener("input", () => (draft = ta.value));
    ta.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        void send();
      }
    });
    const check = (i: number) => box.querySelector<HTMLInputElement>(`input[data-i="${i}"]`)!;
    box.querySelectorAll<HTMLInputElement>("input[data-i]").forEach((c) =>
      c.addEventListener("change", () => {
        const i = Number(c.dataset.i);
        checked[i] = c.checked;
        const to = aim(items[i]);
        if (c.checked) {
          if (to !== null) check(to).checked = checked[to] = true;
          return;
        }
        items.forEach((p, j) => {
          if (aim(p) === i) check(j).checked = checked[j] = false;
        });
      }),
    );
    box.querySelector("[data-send]")!.addEventListener("click", () => void send());
    box.querySelector("[data-apply]")!.addEventListener("click", () => void apply());
    const logEl = box.querySelector<HTMLElement>(".chat-log");
    if (logEl) logEl.scrollTop = logEl.scrollHeight;
    if (!busy) ta.focus();
  };

  const send = async () => {
    const snap = host.snap();
    const remark = draft.trim();
    if (busy || !snap || !remark) return;
    turns.push({ user: true, text: remark });
    remarks.push(remark);
    draft = "";
    busy = true;
    render();
    const h = await host.act(() => api.aiExpand(uid, focus, [], items, remarks, guideRequest(snap)));
    busy = false;
    if (h === undefined) {
      // failed: the remark goes back to the field
      turns.pop();
      draft = remarks.pop()!;
    } else {
      items = h.items;
      checked = items.map(() => true);
      turns.push({ user: false, text: h.comment || t("Список обновлён.") });
    }
    render();
  };

  const apply = async () => {
    if (busy) return;
    const picked = items.map((_, i) => i).filter((i) => checked[i]);
    // indexes of new problems change once the unchecked are left out
    const at = new Map(picked.map((i, k) => [i, k]));
    const send = picked.map((i) => {
      const to = aim(items[i]);
      return { ...items[i], aims_new: to === null ? null : (at.get(to) ?? null) };
    });
    const n = send.length ? await host.act(() => api.addProposals(uid, focus, send)) : 0;
    if (n === undefined) return;
    host.toast(n ? t("Добавлено элементов: {n}", { n }) : t("Ничего не добавлено"));
    close();
  };

  render();
}

// ---------------- strengths ----------------

/** The guide's estimates for the nucleus: each row checked when it differs noticeably; the checked are applied. */
export function estimateDialog(host: ToolHost, uid: number, rows: EstimateRow[]) {
  const { box, close } = modal(host, "estimate-dialog");
  const kind = (r: EstimateRow) => (r.particle === "electron" ? t("шанс сорвать") : t("снимает"));
  const list = rows
    .map((r, i) => {
      const changed = Math.abs(r.new - r.old) >= 0.05;
      return `<label class="est-row">
        <input type="checkbox" data-i="${i}" ${changed ? "checked" : ""}>
        <span class="est-text"><b>${esc(r.text || t("без названия"))}</b><span class="muted">${esc(r.why)}</span></span>
        <span class="est-val ${r.particle}"><span class="muted">${kind(r)}</span> ${pct(r.old)} → <b>${pct(r.new)}</b></span>
      </label>`;
    })
    .join("");
  box.innerHTML = `<div class="q">${ICON.sparkle} ${t("Оценка шансов")}</div>
    <div class="est-list">${list || `<div class="muted">${t("Предложений нет.")}</div>`}</div>
    <div class="row end"><button data-no>${t("Отмена")}</button><button class="ai" data-apply ${rows.length ? "" : "disabled"}>${ICON.check} ${t("Применить отмеченные")}</button></div>`;
  box.querySelector("[data-apply]")?.addEventListener("click", async () => {
    const picked = [...box.querySelectorAll<HTMLInputElement>("input[data-i]:checked")].map((c) => rows[Number(c.dataset.i)]);
    let n = 0;
    for (const r of picked) {
      if ((await host.act(() => api.updateNode(uid, r.id, { energy: r.new }))) !== undefined) n++;
    }
    host.toast(n ? t("Обновлено значений: {n}", { n }) : t("Ничего не изменено"));
    close();
  });
  box.querySelector<HTMLButtonElement>("[data-apply]")?.focus();
}

// ---------------- control panel button ----------------

/** Ask what the button should do, show the program the guide wrote, add it only on the user's word. */
export function pultDialog(host: ToolHost, uid: number, pult: number, saved: PultButton[]) {
  const { box, close } = modal(host, "pult-dialog");
  let request = "";
  let draft: PultDraft | null = null;
  let busy = false;

  const render = () => {
    if (!draft) {
      box.innerHTML = `<div class="q">${ICON.sparkle} ${t("Кнопка от Проводника")}</div>
        <textarea data-request rows="3" placeholder="${t("Что должна делать кнопка? Например: посчитать, сколько решений сделано, и напечатать")}">${esc(request)}</textarea>
        <div class="row end"><button data-no>${t("Отмена")}</button><button class="ai" data-write ${busy ? "disabled" : ""}>${busy ? thinkingHtml(t("пишет")) : `${ICON.sparkle} ${t("Написать")}`}</button></div>`;
      const ta = box.querySelector<HTMLTextAreaElement>("[data-request]")!;
      ta.addEventListener("input", () => (request = ta.value));
      ta.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void write();
      });
      box.querySelector("[data-write]")!.addEventListener("click", () => void write());
      if (!busy) ta.focus();
      return;
    }
    box.innerHTML = `<div class="q">${ICON.sparkle} ${t("Кнопка от Проводника")}</div>
      <input data-title value="${esc(draft.title)}" maxlength="60" placeholder="${t("Название кнопки")}">
      <pre class="pult-code">${esc(draft.code)}</pre>
      <div class="muted">${t("Ещё не запускалась")}${helpTip(t("После добавления программа запустится только по нажатию кнопки."))}</div>
      <div class="row end"><button data-back>${t("Назад")}</button><button data-no>${t("Отмена")}</button><button class="ai" data-add>${ICON.plus} ${t("Добавить кнопку")}</button></div>`;
    box.querySelector("[data-back]")!.addEventListener("click", () => {
      draft = null;
      render();
    });
    box.querySelector("[data-add]")!.addEventListener("click", async () => {
      const title = box.querySelector<HTMLInputElement>("[data-title]")!.value.trim() || draft!.title;
      try {
        await addButton(uid, pult, title, draft!.code, saved);
        host.toast(t("Кнопка «{title}» добавлена", { title }));
        close();
      } catch (e) {
        host.toast(String(e));
      }
    });
  };

  const write = async () => {
    const snap = host.snap();
    if (busy || !snap) return;
    if (!request.trim()) return host.toast(t("Напишите, что должна делать кнопка"));
    busy = true;
    render();
    const d = await host.act(() => api.aiPultButton(uid, pult, request, guideRequest(snap)));
    busy = false;
    if (d) draft = d;
    render();
  };

  render();
}

// ---------------- a question to all maps ----------------

/** A question over all maps; the short answer shows here and is not saved. */
export function askAllDialog(host: ToolHost) {
  const { box } = modal(host, "ask-dialog");
  const snap = host.snap();
  const where = snap ? `<div class="muted">${esc(guideNote(snap))}${helpTip(guideDetail(snap, true))}</div>` : "";
  box.innerHTML = `<div class="q">${ICON.sparkle} ${t("Спросить по всем картам")}</div>
    <form class="row" data-ask>
      <input name="q" placeholder="${t("Например: что горит на этой неделе?")}" autocomplete="off">
      <button type="submit" class="ai">${t("Спросить")}</button>
    </form>
    <div class="ask-answer" hidden></div>
    ${where}
    <div class="row end"><button data-no>${t("Закрыть")}</button></div>`;
  const form = box.querySelector<HTMLFormElement>("[data-ask]")!;
  const input = form.querySelector<HTMLInputElement>("input")!;
  const out = box.querySelector<HTMLElement>(".ask-answer")!;
  let busy = false;
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    const snap = host.snap();
    if (busy || !snap || !input.value.trim()) return;
    busy = true;
    out.hidden = false;
    out.innerHTML = thinkingHtml();
    const a = await host.act(() => api.aiAskAll(input.value, guideRequest(snap)));
    busy = false;
    if (a === undefined) out.hidden = true;
    else out.innerHTML = a.split("\n").map((l) => `<div>${esc(l)}</div>`).join("");
  });
  input.focus();
}

// ---------------- a chat from an element ----------------

/** Ask for data or a description from a problem, solution, outcome or note, correct it as many times as needed,
 * write the one that suits into the element's description. The chat itself is not kept. */
export function chatDialog(host: ToolHost, uid: number, id: number, title: string) {
  const { box, close } = modal(host, "chat-dialog");
  const turns: ChatTurn[] = [];
  let busy = false;
  let draft = "";

  const last = () => [...turns].reverse().find((t) => !t.user);
  const render = () => {
    const log = turns
      .map((t) => `<div class="chat-msg ${t.user ? "me" : "guide"}">${t.text.split("\n").map((l) => `<div>${esc(l)}</div>`).join("")}</div>`)
      .join("");
    const empty = `<div class="muted">${t("Попросите данные или описание — например «распиши, что делать» или «дай данные по теме». Не устроил ответ — напишите, что поправить. Подходящий ответ запишите в описание.")}</div>`;
    box.innerHTML = `<div class="q">${ICON.sparkle} ${t("Проводник — {title}", { title: esc(title || t("без названия")) })}</div>
      <div class="chat-log">${log || empty}${busy ? `<div class="chat-msg guide">${thinkingHtml()}</div>` : ""}</div>
      <textarea data-msg rows="2" placeholder="${turns.length ? t("Поправка или новый вопрос  (⌘↵ — отправить)") : t("Что нужно?  (⌘↵ — отправить)")}">${esc(draft)}</textarea>
      <div class="row end">
        <button data-no>${t("Отмена")}</button>
        <button data-send ${busy ? "disabled" : ""}>${t("Отправить")}</button>
        <button class="ai" data-take ${busy || !last() ? "disabled" : ""} title="${t("Последний ответ — в описание элемента")}">${ICON.check} ${t("Записать в описание")}</button>
      </div>`;
    const ta = box.querySelector<HTMLTextAreaElement>("[data-msg]")!;
    ta.addEventListener("input", () => (draft = ta.value));
    ta.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        void send();
      }
    });
    box.querySelector("[data-send]")!.addEventListener("click", () => void send());
    box.querySelector("[data-take]")!.addEventListener("click", () => void take());
    const logEl = box.querySelector<HTMLElement>(".chat-log")!;
    logEl.scrollTop = logEl.scrollHeight;
    if (!busy) ta.focus();
  };

  const send = async () => {
    const snap = host.snap();
    if (busy || !snap || !draft.trim()) return;
    turns.push({ user: true, text: draft.trim() });
    draft = "";
    busy = true;
    render();
    const a = await host.act(() => api.aiChat(uid, id, turns, guideRequest(snap)));
    busy = false;
    if (a === undefined) draft = turns.pop()!.text; // failed: the message goes back to the field
    else turns.push({ user: false, text: a });
    render();
  };

  const take = async () => {
    const a = last();
    if (busy || !a) return;
    const done = await host.act(() => api.setAnswer(uid, id, new Date().toLocaleDateString(LOCALE), a.text));
    if (done === undefined) return;
    host.toast(t("Ответ записан в описание"));
    close();
  };

  render();
}
