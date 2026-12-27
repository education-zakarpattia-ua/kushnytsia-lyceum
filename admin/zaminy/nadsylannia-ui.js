/*
 * Надсилання замін учителям у Telegram чи Viber — доповнення до «Замін на день», без окремої вкладки:
 * підключення групи чи каналу (меню «Ще»), запитання після «Зберегти», стан у третьому кроці й кнопка «Надіслати» в усіх текстах для вчителів.
 * Без підключення програма все одно пам'ятає, який текст скопійовано, і після змін готує оновлення.
 * Що надіслано й що змінилося — nadsylannia.js; запити до месенджерів передає Cloudflare Worker (cloudflare/notify-worker.js).
 * Вкладка «Повідомлення» (povidomlennia-ui.js) бере звідси A.notify: те саме підключення й ті самі назви груп.
 */
(window.ZaminyTabs = window.ZaminyTabs || []).push((A) => {
  "use strict";
  const { Z, $, $$, esc, plural } = A, N = window.Notify, GH = window.PlannerGH;
  const api = N.client({ url: window.__notifyApi || "https://lyceum-notify.ostolosh.workers.dev", token: GH.token });
  const asked = new Map(); // дата → стан замін, про який уже питали: про те саме двічі не питаємо (до наступного надсилання)
  const opts = () => ({ today: Z.todayKyiv(), now: Z.minutesKyiv(), extra: A.extra, url: A.J.settings.site ? A.SITE + "#rozklad" : "" });
  const to = () => N.targets(A.J), names = (k) => k.map((x) => N.KINDS[x]).join(" і "), label = () => "Надіслати в " + names(to().map((t) => t.kind));
  const stateOf = (d) => N.stateOf(A.ctx, A.J, d, A.extra(d)), stamp = (x) => JSON.stringify([x.k, x.x]);
  const channel = (t) => t.kind === "viber" || t.type === "channel", where = (t) => `${channel(t) ? "каналі" : "групі"} «${t.title || t.name}» (${t.name})`;

  // Telegram дав групі нову адресу — запам'ятати її
  const moved = (j, chat) => (chat ? Object.assign({}, j, { messenger: Object.assign({}, j.messenger, { telegram: Object.assign({}, j.messenger.telegram, { chat }) }) }) : j);

  // ---------- надсилання ----------
  // days — дні, заміни на які є в тексті; kinds — куди (типово всюди, що підключено); sent — куди цей текст уже надійшов
  async function deliver(text, days, kinds, sent) {
    const o = opts(), list = to().filter((t) => !kinds || kinds.includes(t.kind)), old = days.length ? N.outdated(A.ctx, A.J, days, o) : [], via = [], bad = [];
    let id = "", chat = "";
    A.busyDialog("Надсилання вчителям…");
    for (const t of list) {
      try { const r = await api.send(t.kind, t, text); via.push(t.kind); if (r.id) id = r.id; if (r.chat && r.chat !== t.chat) chat = r.chat; }
      catch (e) { bad.push({ t, e }); }
    }
    // попереднє повідомлення в групі коротшає до «список змінено, дивіться новий нижче»; якщо його вже видалили — нічого страшного
    if (via.includes("telegram")) for (const x of old) { try { await api.edit(list.find((t) => t.kind === "telegram"), x.id, x.text); } catch (e) { console.warn(e.message); } }
    A.endBusy();
    if (via.length) {
      A.quiet((j) => {
        if (days.length) j = N.withMark(A.ctx, j, days, { at: new Date().toISOString(), by: GH.login(), via: [...(sent || []), ...via].join(","), id }, o);
        return moved(j, chat);
      }, true);
    }
    days.forEach((d) => asked.delete(d));
    if (!bad.length) { A.toast(`Надіслано вчителям у ${names(via)}`, 4500); return; }
    A.openDialog(via.length ? "Надіслано не всюди" : "Не надіслано", `${via.length ? `<p>У ${names(via)} текст надійшов.</p>` : ""}${bad.map((x) => `<p class="err-text">${esc(x.e.message)}</p>`).join("")}
      <p class="help" style="margin:10px 0 8px">Текст можна скопіювати й надіслати вручну.</p><textarea id="shareTa" rows="9" aria-label="Текст">${esc(text)}</textarea>`,
    [{ label: "Закрити" }, { label: "Скопіювати", action: () => { A.copyText($("#shareTa").value); return false; } }, { label: "Спробувати ще раз", cls: "primary", action: () => { deliver($("#shareTa").value, days, bad.map((x) => x.t.kind), [...(sent || []), ...via]); return false; } }]);
  }
  // кнопка в кожному тексті для вчителів; заміни надсилаються лише збереженими
  function sender(o) {
    const L = to();
    if (!L.length) return o.day ? { note: `<p class="help small" style="margin-top:8px">Щоб не копіювати вручну, <button class="lnk" type="button" id="ntSet">підключіть групу в Telegram чи канал у Viber</button>.</p>`, bind: (d) => { $("#ntSet", d).onclick = () => settings(); } } : null;
    const save = !!o.day && A.isDirty();
    return { label: save ? "Зберегти й надіслати" : label(), note: `<p class="help small" style="margin-top:8px">Отримають усі в ${esc(L.map(where).join(" і в "))}.</p>`,
      run: async (text) => {
        if (!text.trim()) { A.dlgMsg("Текст порожній."); return; }
        if (save && !(await A.save({ quiet: true }))) return;
        deliver(text, o.day ? [o.day] : []);
      } };
  }
  // «Текст для вчителів» на день: перший раз — увесь список, після змін — оновлення з позначками
  function dayText(d, full) { return N.dayText(A.ctx, A.J, d, { extra: A.extra(d), url: opts().url, full }); }
  function shareDialog() {
    const d = A.ui.date, upd = stateOf(d).changed > 0;
    A.textDialog({ title: upd ? "Оновлення для вчителів" : "Текст для вчителів", day: d, text: dayText(d),
      extra: upd ? `<label class="chk" style="margin-bottom:8px"><input type="checkbox" id="ntFull"> Звичайний список, без позначок про зміни</label>` : "",
      bind: (dlg, set) => { const c = $("#ntFull", dlg); if (c) c.addEventListener("change", () => set(dayText(d, c.checked))); },
      done: (via) => { asked.delete(d); A.quiet((j) => N.withMark(A.ctx, j, [d], { at: new Date().toISOString(), by: GH.login(), via }, opts())); } });
  }

  // ---------- після «Зберегти» ----------
  const textOf = (days) => (days.length === 1 ? dayText(days[0]) : days.map((d) => N.dayText(A.ctx, A.J, d, { extra: A.extra(d) })).concat(opts().url ? "Розклад з замінами: " + opts().url : []).join("\n\n"));
  function saved() {
    if (!to().length) return;
    const auto = A.J.messenger.auto, list = N.pending(A.ctx, A.J, opts()), fresh = list.filter((x) => x.on && (auto || asked.get(x.d) !== stamp(x)));
    if (!fresh.length) return;
    if (auto) { const days = fresh.map((x) => x.d); deliver(textOf(days), days); return; }
    const lessons = (n) => `${n} ${plural(n, "урок", "уроки", "уроків")}`;
    const row = (x) => `<div class="ntday"><div class="nth"><label class="chk"><input type="checkbox" data-d="${x.d}" ${fresh.includes(x) ? "checked" : ""}> <b>${esc(A.cap(Z.dateLong(x.d)))}</b></label>
      <span class="tag ${x.changed ? "" : "blue"}">${x.changed ? `зміни: ${x.changed}` : lessons(x.n)}</span>${x.open ? `<span class="tag red">${lessons(x.open)} без заміни</span>` : ""}</div>
      <details ${list.length === 1 ? "open" : ""}><summary class="small">Текст</summary><pre>${esc(dayText(x.d))}</pre></details></div>`;
    fresh.forEach((x) => asked.set(x.d, stamp(x)));
    A.openDialog("Надіслати вчителям?", `<p class="help" style="margin-bottom:10px">Журнал збережено. Про ці заміни вчителі ще не знають. Отримають усі в ${esc(to().map(where).join(" і в "))}.</p>${list.map(row).join("")}
      <label class="chk" style="margin-top:10px"><input type="checkbox" id="ntAuto"> Надалі надсилати одразу після «Зберегти», без запитання</label><p id="dlgMsg" class="small" role="status"></p>`,
    [{ label: "Не зараз" }, { label: label(), cls: "primary", action: () => {
      const days = $$("[data-d]:checked").map((c) => c.dataset.d);
      if (!days.length) { A.dlgMsg("Виберіть хоча б один день."); return false; }
      const text = textOf(days), go = () => deliver(text, days);
      if ($("#ntAuto").checked) A.quiet((j) => Object.assign({}, j, { messenger: Object.assign({}, j.messenger, { auto: 1 }) }), true).then(go); else go();
      return false;
    } }]);
  }
  // рядок у третьому кроці: чи знають учителі про ці заміни
  function state(d) {
    const m = (A.J.sent || {})[d], future = d >= Z.todayKyiv(), p = (cls, html) => `<p class="state ${cls}"><i></i><span>${html}</span></p>`;
    if (!m && !(future && to().length)) return "";
    const x = stateOf(d);
    if (!m) return x.n ? p("warn", `Вчителям ще не надіслано${x.open ? `: ${x.open} ${plural(x.open, "урок", "уроки", "уроків")} без заміни` : ""}.`) : "";
    const how = m.via === "copy" ? "Текст для вчителів скопійовано" : m.via === "share" ? "Текст для вчителів передано" : `Вчителям надіслано в ${names(m.via.split(",").filter((k) => N.KINDS[k]))}`, at = esc(A.when(m.at));
    return future && x.changed ? p("warn", `${how} ${at}, але потім заміни змінилися. <button class="lnk" type="button" data-act="share">${to().length ? "Надіслати оновлення" : "Скопіювати оновлення"}</button>`) : p("ok", `${how} ${at}.`);
  }

  // ---------- підключення ----------
  const TEST = "Це пробне повідомлення з журналу замін. Сюди надходитимуть списки замін уроків.";
  const link = (url, t) => `<a href="${url}" target="_blank" rel="noopener">${t}</a>`;
  const people = () => [...A.ctx.people.values()].filter((p) => !p.left).length, many = (n) => n > Math.max(80, people() * 1.5);
  function settings(kind) {
    const s = { kind: kind || (to()[0] || {}).kind || "telegram", token: "", bot: "", chats: null, chat: "", sure: "" };
    const setM = (fn, msg) => A.change((j) => { const m = JSON.parse(JSON.stringify(j.messenger || {})); fn(m); return Object.assign({}, j, { messenger: m }); }, msg);
    // поки месенджер відповідає — кнопки вимкнено; помилку видно в тому самому вікні
    async function run(text, fn) {
      A.dlgMsg(text, true);
      $$("button, input", $("#dlg .db")).forEach((x) => { x.disabled = true; });
      try { const msg = await fn(); draw(msg); } catch (e) { draw(e.message, true); if (!e.code) console.error(e); }
    }
    const token = () => { const v = $("#ntTok").value.trim(); if (!N.TOKEN[s.kind].test(v)) { A.dlgMsg(v ? `Це не схоже на ${s.kind === "viber" ? "маркер каналу" : "токен бота"}. Скопіюйте його повністю.` : `Вставте ${s.kind === "viber" ? "маркер каналу" : "токен бота"}.`); $("#ntTok").focus(); return ""; } return (s.token = v); };
    const find = () => { if (!token()) return; run("Шукаю групи…", async () => {
      s.bot = await api.bot(s.token);
      s.chats = await api.chats(s.token);
      await Promise.all(s.chats.map(async (c) => { try { c.count = await api.members(s.token, c.id); } catch (e) { c.gone = true; } }));
      s.chats = s.chats.filter((c) => !c.gone);
      s.chat = s.chats.length === 1 ? s.chats[0].id : "";
      return s.chats.length ? "" : `Бот @${s.bot} ще не бачить жодної групи. Додайте його в групу вчителів і натисніть «Знайти групу» ще раз. Якщо він там давно, напишіть у групі /start@${s.bot}.`;
    }); };
    function connect() {
      if (s.kind === "viber") {
        if (token()) run("Перевіряю канал…", async () => {
          const c = await api.channel(s.token);
          if (many(c.count) && s.sure !== s.token) { s.sure = s.token; return `У каналі «${c.title}» підписників: ${c.count}, це більше, ніж працівників. Заміни побачать усі вони. Якщо канал справді лише для вчителів, натисніть «Підключити» ще раз.`; }
          await api.hook(s.token);
          setM((m) => { m.viber = { token: s.token, from: c.from, title: c.title }; });
          return "";
        });
        return;
      }
      const c = (s.chats || []).find((x) => x.id === s.chat);
      if (!c) { A.dlgMsg(s.chats && s.chats.length ? "Виберіть групу вчителів." : "Спершу вставте токен бота й натисніть «Знайти групу»."); return; }
      if ((c.open || many(c.count)) && s.sure !== c.id) { s.sure = c.id; draw(`«${c.title}» — ${c.open ? "публічна: її може відкрити будь-хто" : `учасників: ${c.count}, це більше, ніж працівників`}. Якщо заміни справді треба надсилати сюди, натисніть «Підключити» ще раз.`, true); return; }
      setM((m) => { m.telegram = Object.assign({ token: s.token, chat: c.id, title: c.title, bot: s.bot }, c.channel ? { type: "channel" } : {}); });
      draw();
    }
    function draw(msg, bad) {
      const M = A.J.messenger || {}, on = M[s.kind], tok = (ph) => `<input id="ntTok" type="text" autocomplete="off" spellcheck="false" value="${esc(s.token)}" placeholder="${ph}" aria-label="${s.kind === "viber" ? "Маркер каналу" : "Токен бота"}">`;
      const tgSteps = () => `<ol class="ntsteps"><li>У Telegram відкрийте ${link("https://t.me/BotFather", "@BotFather")}, надішліть <b>/newbot</b> і дайте боту ім'я, напр. «Заміни уроків». Скопіюйте токен, який він надішле:${tok("1234567890:AAF…")}</li>
        <li>Додайте цього бота в групу вчителів як звичайного учасника.</li>
        <li><button class="btn small" type="button" id="ntFind">Знайти групу</button>${s.chats && s.chats.length ? `<div class="ntchats" role="radiogroup" aria-label="Група">${s.chats.map((c) => `<label class="chk"><input type="radio" name="ntChat" value="${esc(c.id)}" ${c.id === s.chat ? "checked" : ""}> <b>${esc(c.title)}</b> <span class="muted small">${c.channel ? "канал, підписників" : "учасників"}: ${c.count}</span>${c.open ? ' <span class="tag red">публічна</span>' : ""}</label>`).join("")}</div>` : ""}</li></ol>`;
      const vbSteps = () => `<ol class="ntsteps"><li>У Viber створіть окремий <b>канал</b> для вчителів (не загальний канал ліцею) і надішліть їм запрошення. У звичайну групу Viber боти писати не можуть.</li>
        <li>В інформації про канал відкрийте «Інструменти розробника» й скопіюйте маркер:${tok("44d9f3a1b2c3d4e5-…")}</li></ol>`;
      const ready = () => `<p class="state ok" style="margin-top:14px"><i></i><span>Підключено ${channel(Object.assign({ kind: s.kind }, on)) ? "канал" : "групу"} «${esc(on.title || "")}»${on.bot ? `, пише бот @${esc(on.bot)}` : ""}.</span></p>
        <div class="row"><button class="btn small" type="button" id="ntTest">Надіслати пробне повідомлення</button><button class="btn small ghost" type="button" id="ntOff">Від'єднати</button></div>`;
      const dirty = A.isDirty();
      A.openDialog("Надсилання вчителям", `<p class="help" style="margin-bottom:10px">Сюди надходитимуть і заміни (після «Зберегти»), і те, що ви напишете у вкладці «Повідомлення». У замінах — лише уроки й хто кого замінює, причин відсутності немає.</p>
        <div class="seg" role="group" aria-label="Месенджер">${Object.entries(N.KINDS).map(([k, t]) => `<button type="button" data-k="${k}" aria-pressed="${k === s.kind}">${t}${M[k] ? " ✓" : ""}</button>`).join("")}</div>
        ${on ? ready() : s.kind === "viber" ? vbSteps() : tgSteps()}
        ${to().length ? `<label class="chk" style="margin-top:12px"><input type="checkbox" id="ntAuto" ${M.auto ? "checked" : ""}> Надсилати заміни одразу після «Зберегти», без запитання</label>` : ""}
        <p id="dlgMsg" class="small" role="status"></p>
        <p class="help small" style="margin-top:8px">${on && dirty ? "Щоб підключення запам'яталося, збережіть журнал." : `${s.kind === "viber" ? "Маркер" : "Токен"} зберігається в журналі замін, зашифрованому спільним паролем.`}</p>`,
      on ? (dirty ? [{ label: "Закрити" }, { label: "Зберегти журнал", cls: "primary", action: () => { A.save(); return false; } }] : [{ label: "Гаразд", cls: "primary" }]) : [{ label: "Закрити" }, { label: "Підключити", cls: "primary", action: () => { connect(); return false; } }], (d) => {
        $$("[data-k]", d).forEach((b) => { b.onclick = () => { if (b.dataset.k === s.kind) return; Object.assign(s, { kind: b.dataset.k, token: "", chats: null, chat: "", sure: "" }); draw(); }; });
        const by = (id, fn) => { const el = $(id, d); if (el) el.onclick = fn; };
        by("#ntFind", find);
        by("#ntTest", () => run("Надсилаю…", async () => { await api.send(s.kind, on, TEST); return `Надіслано. Перевірте в ${N.KINDS[s.kind]}.`; }));
        by("#ntOff", () => { setM((m) => { delete m[s.kind]; }); draw(); });
        $$('[name="ntChat"]', d).forEach((r) => { r.onchange = () => { s.chat = r.value; A.dlgMsg(""); }; });
        const t = $("#ntTok", d), a = $("#ntAuto", d);
        if (t) t.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); if (s.kind === "viber") connect(); else find(); } };
        if (a) a.onchange = () => { setM((m) => { if (a.checked) m.auto = 1; else delete m.auto; }); draw(); };
      });
      if (msg) { A.dlgMsg(msg); if (!bad && !/ще раз/.test(msg)) $("#dlgMsg").className = "small muted"; }
    }
    draw();
  }

  A.notify = { api, to, names, where, moved, connect: (kind) => settings(kind) };
  return {
    state, sender, saved: () => { saved(); }, click: { share: shareDialog },
    menu: () => [{ label: `Надсилання вчителям: ${to().length ? names(to().map((t) => t.kind)) : "не підключено"}…`, action: () => settings() }],
  };
});
