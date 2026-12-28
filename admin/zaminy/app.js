/*
 * Журнал замін — робочий інструмент завуча (сторінка /admin/zaminy/).
 * Розклад — той, що опублікований на сайті (schedule.json у main); підбір замін — Zaminy (zaminy.js);
 * журнал — у репозиторії, зашифрований паролем варіантів розкладу (PlannerVariants, ../planner/variants.js), а коли власник сайту ввімкне
 * базу завуча — у ній, з окремим паролем і списком людей (Baza, BazaUI, ../baza/): старий журнал сторінка переносить сама;
 * документи для друку й Word (docx.js) — з грифом «ЗАТВЕРДЖУЮ», місцем для печатки й підписом.
 * На сайт (zaminy.json у main) — лише якщо показ увімкнено (типово вимкнено).
 * Решта вкладок — в окремих файлах (tabel-ui.js…): кожна додає до window.ZaminyTabs функцію (A) => вкладка, де A — спільні засоби сторінки.
 * Вкладка може доповнити «Заміни на день»: day(дата) → { html, alert, issues } — блок (alert — показати його серед кроків), share(дата) — рядок у текст для вчителів.
 * Доповнення без label і view вкладкою не стає (nadsylannia-ui.js): state(дата) — рядок стану в третьому кроці, saved() — після «Зберегти»,
 * sender({ day? }) → { label, run(текст), note, bind } — кнопка в текстах для вчителів, menu() → пункти меню «Ще»; A.notify — підключення для вкладки «Повідомлення».
 * Незбережені зміни зберігаються в цьому браузері й відновлюються після перезавантаження.
 */
(() => {
  "use strict";
  const Z = window.Zaminy, GH = window.PlannerGH;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const cap = (s) => String(s).charAt(0).toUpperCase() + String(s).slice(1);
  const uniq = (a) => [...new Set(a)];
  const plural = Z.plural, short = Z.shortName;
  const PUBLIC = "zaminy.json";
  const SITE = new URL("../../", location.href).href; // сайт (сторінка — у /admin/zaminy/)
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* немає сховища */ } },
  };
  const VS = window.PlannerVariants.create({ repo: GH.repo, branch: GH.branch, token: GH.token, login: GH.login, store });
  const K_DRAFT = "kushnytsia-zaminy:draft:" + GH.repo;
  const main = $("#main");
  let TABS = []; // інші вкладки й доповнення (наприкінці файла)

  let T = null, ctx = null, staff = null;
  let J = Z.empty();                                              // робоча копія журналу
  let base = { sha: null, saved: "", by: "", data: Z.empty() };   // версія з репозиторію, від якої правимо
  let live = { sha: null, json: null };                           // zaminy.json на сайті
  let state = "loading", busy = false;                            // loading, ready, error; locked — потрібен пароль; denied — журнал у базі, а людини немає в її списку; move — старий журнал ще не перенесено в базу
  const undoS = [], redoS = [];
  const ui = { view: "day", date: "", month: "", mode: "month", from: "", to: "", grid: false, freeN: 0, term: null, whole: null, by: "class", pf: "all", open: new Set(), hist: false };

  // ---------- сповіщення, діалоги, меню (як у планувальнику) ----------
  let toastTimer = 0;
  function toast(t, ms) {
    const el = $("#toast");
    el.textContent = t;
    el.classList.add("on");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove("on"), ms || 3200);
  }
  const dlg = $("#dlg");
  function openDialog(title, body, buttons, onBind) {
    dlg.oncancel = null;
    dlg.innerHTML = `<div class="dh"><h3>${esc(title)}</h3><button class="x" data-close type="button" aria-label="Закрити">×</button></div>
      <div class="db">${body}</div>
      <div class="df">${(buttons || []).map((b, i) => `<button type="button" class="btn ${b.cls || ""}" data-btn="${i}">${esc(b.label)}</button>`).join("")}</div>`;
    dlg.onclick = (e) => {
      if (e.target.closest("[data-close]")) { closeDialog(); return; }
      const b = e.target.closest("[data-btn]");
      if (b) { const f = buttons[Number(b.dataset.btn)]; if (!f.action || f.action() !== false) closeDialog(); }
    };
    if (typeof dlg.showModal === "function") { if (!dlg.open) dlg.showModal(); } else dlg.setAttribute("open", "");
    if (onBind) onBind(dlg);
  }
  function closeDialog() { if (dlg.open) { if (typeof dlg.close === "function") dlg.close(); else dlg.removeAttribute("open"); } }
  // cb — коли користувач закрив діалог (хрестик, Esc); «запізнілу» подію від попереднього діалогу пропускаємо
  function onClosed(cb) {
    const h = () => { if (dlg.open) return; off(); cb(); };
    const off = () => dlg.removeEventListener("close", h);
    dlg.addEventListener("close", h);
    return off;
  }
  function ask(title, text, okLabel, cls) {
    return new Promise((res) => {
      let done = false;
      const fin = (v) => { if (done) return; done = true; off(); res(v); };
      openDialog(title, `<p>${text}</p>`, [{ label: "Скасувати", action: () => fin(false) }, { label: okLabel || "Так", cls: cls || "primary", action: () => fin(true) }]);
      const off = onClosed(() => fin(false));
    });
  }
  function busyDialog(text) {
    dlg.innerHTML = `<div class="db"><p class="busy">${esc(text)}</p></div>`;
    dlg.onclick = null;
    dlg.oncancel = (e) => e.preventDefault();
    if (typeof dlg.showModal === "function") { if (!dlg.open) dlg.showModal(); } else dlg.setAttribute("open", "");
  }
  function endBusy() { dlg.oncancel = null; closeDialog(); }
  function dlgMsg(text, isBusy) {
    $$(".df .btn", dlg).forEach((b) => { b.disabled = !!isBusy; });
    const el = $("#dlgMsg", dlg);
    if (el) { el.textContent = text || ""; el.className = "small " + (isBusy ? "muted" : "err-text"); }
  }
  const menuEl = $("#menu");
  function openMenu(anchor, items) {
    menuEl.innerHTML = items.map((it, i) => (it === "-" ? "<hr>" : `<button type="button" role="menuitem" data-mi="${i}">${esc(it.label)}</button>`)).join("");
    menuEl.hidden = false;
    const r = anchor.getBoundingClientRect();
    const w = Math.max(260, menuEl.offsetWidth);
    menuEl.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w)) + "px";
    menuEl.style.top = Math.min(window.innerHeight - menuEl.offsetHeight - 8, r.bottom + 6) + "px";
    menuEl.onclick = (e) => { const b = e.target.closest("[data-mi]"); if (!b) return; menuEl.hidden = true; items[Number(b.dataset.mi)].action(); };
    const f = menuEl.querySelector("button"); if (f) f.focus();
  }
  document.addEventListener("click", (e) => { if (!menuEl.hidden && !menuEl.contains(e.target) && !e.target.closest("[aria-haspopup]")) menuEl.hidden = true; });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !menuEl.hidden) menuEl.hidden = true; });
  function download(name, text, type) {
    try {
      const a = document.createElement("a");
      a.href = URL.createObjectURL(new Blob([text], { type: type || "text/plain" }));
      a.download = name;
      // поки відкрито модальне вікно, решта сторінки «неактивна» — посилання кладемо у вікно
      (dlg.open ? dlg : document.body).appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
      toast(`Файл «${name}» завантажено`);
    } catch (e) { toast("Не вдалося завантажити файл: " + e.message); }
  }
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); toast("Скопійовано в буфер обміну"); return true; }
    catch (e) { toast("Не вдалося скопіювати — виділіть текст і натисніть Ctrl+C"); return false; }
  }
  function fail(e) {
    if (e && e.code) console.warn(e.message); else console.error(e);
    const m = (e && e.message) || String(e);
    if (e && e.code === "auth") openDialog("Потрібно увійти знову", `<p>${esc(m)}</p>`, [{ label: "Відкрити адмін-панель", action: () => { window.open("../", "_blank", "noopener"); } }, { label: "Гаразд", cls: "primary" }]);
    else if (e && e.code === "moved") openDialog("Журнал перенесено в базу", "<p>Тим часом журнал завуча перенесли в захищену базу. Ваші незбережені зміни не зникнуть: сторінка додасть їх, щойно ви відкриєте журнал із бази.</p>", [{ label: "Закрити" }, { label: "Відкрити журнал", cls: "primary", action: () => { start(); } }]);
    else toast(m, 6000);
  }
  function when(iso) {
    if (!iso) return "";
    const d = new Date(iso), today = Z.todayKyiv(), day = Z.todayKyiv(d);
    const t = d.toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Kyiv" });
    return day === today ? `сьогодні о ${t}` : day === Z.addDays(today, -1) ? `учора о ${t}` : `${Z.dateShort(day)} о ${t}`;
  }

  // ---------- база завуча: журнал не в репозиторії, а в захищеній базі ліцею ----------
  const K_BASE = "kushnytsia-zaminy:baza:" + GH.repo;             // на цьому комп'ютері журнал уже відкривали з бази
  const B = window.Baza.create({ base: "zavuch", token: GH.token, store }), DOC = window.Baza.asDoc(B, "journal");
  let inBase = false;
  const BU = window.BazaUI.create({
    base: B, dlg, toast, print: (d) => printDoc(d),
    what: { of: "завуча", data: "причини відсутності вчителів, заміни й табель", now: ["Зараз журнал завуча лежить у репозиторії сайту, і відкрити його може кожен, хто знає спільний пароль варіантів розкладу.", "У базі в журналу буде свій пароль і свій список людей. Нинішній журнал сторінка перенесе сама."] },
    blank: () => false,
    onOpen: () => fromBase(),
    onLeave: () => store.del(K_DRAFT),
    stop: () => (isDirty() ? "Спершу збережіть зміни: кнопка «Зберегти» вгорі сторінки." : ""),
    about: () => (base.saved ? `Збережено ${when(base.saved)}${base.by ? `, @${base.by}` : ""}.` : ""),
    more: () => (state === "ready" ? { html: `<h4>Копії журналу</h4><p class="help">Сторінка сама зберігає, яким журнал був наприкінці кожного місяця.</p><p><button type="button" class="btn" data-act="copies">Відкрити копію…</button></p>`, acts: { copies: async () => { copiesDialog(await DOC.copies()); return false; } } } : null),
  });
  function copiesDialog(list) {
    openDialog("Копії журналу", `<p class="help">Журнал стане таким, яким був наприкінці вибраного місяця. Нічого не запишеться, поки не натиснете «Зберегти», а кнопка «Скасувати» вгорі поверне все назад.</p>
      <div class="bzc">${list.map((c, i) => `<button type="button" class="btn" data-copy="${i}">${esc(cap(Z.monthName(c.month)))} <span class="muted small">збережено ${esc(when(c.saved))}, @${esc(c.by)}</span></button>`).join("") || `<p class="muted">Копій ще немає: перша з'явиться після «Зберегти».</p>`}</div>`,
    [{ label: "Закрити", cls: "primary" }], (d) => $$("[data-copy]", d).forEach((b) => { b.onclick = () => { closeDialog(); const c = list[+b.dataset.copy]; if (!change(() => past(JSON.stringify(c.data)), `Відкрито копію: ${Z.monthName(c.month)}. Перевірте й натисніть «Зберегти» або скасуйте`)) toast("Журнал і зараз такий самий"); }; }));
  }

  // ---------- завантаження ----------
  let site = Promise.resolve(false);                              // чи є вже розклад: без нього журнал не показати
  async function start() {
    state = "loading";
    renderHeader();
    main.innerHTML = `<p class="loading">Завантаження розкладу…</p>`;
    let res, got;
    site = new Promise((done) => { got = done; });
    const asked = where();                                        // водночас питаємо, чи ввімкнено базу завуча
    try { res = await Promise.all(["schedule.json", "staff.json", "classes.json", PUBLIC].map((p) => VS.siteJson(p)).concat(["clubs.json", ROZKLAD].map((p) => VS.siteJson(p).catch(() => ({ json: null }))))); }
    catch (e) { got(false); showFail(e); return; }
    const [sch, st, cl, pub, cj, rz] = res;
    if (!sch.json || !(sch.json.classes || []).length) {
      got(false);
      main.innerHTML = `<section class="panel gate"><h2>На сайті ще немає розкладу уроків</h2><p class="help">Заміни підбираються за розкладом, опублікованим на сайті. Спершу внесіть розклад: адмін-панель → «Розклад уроків» або <a href="../planner/">Планувальник розкладу</a>.</p></section>`;
      return;
    }
    T = sch.json; staff = st.json; live = pub;
    // schedule.json не зберігає минулих днів зі скороченими уроками — повний список у розкладі адмін-панелі (потрібен для документів)
    if (rz.json && Array.isArray(rz.json.shortDays)) T.shortDays = rz.json.shortDays.map((x) => ({ date: String((x && x.date) || "").slice(0, 10) }));
    // гуртки й ГПД: хто їх веде в час уроку, того не пропонуємо на заміну
    let acts = [];
    try { if (window.Clubs && cj.json) acts = window.Clubs.activities(window.Clubs.normalize(cj.json), window.Clubs.busyOf(T)); } catch (e) { console.warn(e); }
    ctx = Z.prepare(T, st.json, cl.json, { acts });
    if (!ui.date) ui.date = Z.defaultDate(T);
    if (!ui.month) ui.month = ui.date.slice(0, 7);
    if (!ui.from) [ui.from, ui.to] = Z.monthRange(ui.month);
    got(true);
    await openJournal(asked);
  }
  function showFail(e) {
    state = "error";
    renderHeader();
    main.innerHTML = `<section class="panel gate"><h2>Не вдалося завантажити дані</h2><p class="help">${esc((e && e.message) || e)}</p><div class="row"><button class="btn primary" type="button" data-act="retry">Спробувати ще раз</button></div></section>`;
    if (e && e.code === "auth") fail(e);
  }
  // де журнал: у базі, якщо її ввімкнено, інакше в репозиторії. Якщо на цьому комп'ютері бази ще не відкривали, а сервер мовчить, довго не чекаємо:
  // перенесений журнал із репозиторію однаково не відкриється
  const where = () => Promise.race([BU.check(), ...(store.get(K_BASE) || B.kept() ? [] : [new Promise((res) => setTimeout(() => res("err"), 5000))])]);
  async function openJournal(asked) {
    const m = await (asked || where());
    if (m === "open") { if (state === "loading") await fromBase(); return; }
    if (m === "locked" || m === "denied") { closedBase(m); return; }
    if (m === "err" && store.get(K_BASE)) { showFail(BU.error()); return; }
    inBase = false;
    await fromRepo();
    if (m === "setup" && state === "ready") BU.open();            // пароля бази ще немає: працювати можна й так, а придумати його — коли зручно
  }
  // журнал у базі, але зараз його не видно: потрібен пароль або людини немає в списку
  function closedBase(m) {
    inBase = true;
    state = m === "locked" || m === "setup" ? "locked" : "denied";
    render();
    if (state === "locked") BU.open();
  }
  async function fromBase() {
    if (!(await site)) return;
    inBase = true;
    state = "loading";
    undoS.length = redoS.length = 0;                              // журнал міг змінитися: старі кроки «Скасувати» до нього не пасують
    renderHeader();
    main.innerHTML = `<p class="loading">Відкриття журналу замін…</p>`;
    try {
      const [j, old] = await Promise.all([DOC.load(), VS.journalFile().catch((e) => e)]);
      if (old instanceof Error && !j.data) throw old;             // журналу в базі ще немає, а чи є старий — не відомо
      store.set(K_BASE, "1");
      take(j);
      if (old && !(old instanceof Error) && !old.moved) { state = "move"; render(); await move(); return; }
    } catch (e) { showFail(e); return; }
    ready();
  }
  const take = (j) => { base = { sha: j.sha, saved: j.saved, by: j.by, data: Z.normalize(j.data) }; };
  // старий журнал із репозиторію → у базу: записати, прочитати назад, порівняти й лише тоді позначити старий перенесеним
  async function move() {
    let st;
    try { st = await VS.status(); } catch (e) { fail(e); return; }
    if (st !== "open" && !(await passwordDialog("unlock", "<p>Старий журнал зашифровано спільним паролем — тим самим, що й варіанти розкладу в планувальнику. Введіть його, щоб перенести журнал у базу. Це потрібно лише раз.</p>"))) return;
    busyDialog("Переношу журнал у базу…");
    try {
      for (let i = 0; ; i++) {
        try {
          const old = await VS.loadJournal(), now = await DOC.load(), next = Z.normalize(now.data ? Z.merge3(Z.empty(), now.data, old.data) : old.data);
          await DOC.save(next, now.sha);
          const back = await DOC.load();
          if (!same(back.data, next)) throw new Error("Журнал у базі не збігся зі старим. Спробуйте ще раз.");
          await VS.retireJournal(old.sha);
          take(back);
          break;
        } catch (e) { if (e.code !== "conflict" || i > 2) throw e; } // тим часом колега щось записав: переносимо ще раз
      }
    } catch (e) {
      endBusy();
      if (e.code === "moved") await fromBase();                   // колега вже переніс
      else fail(e.code === "oldkey" ? new Error("Старий журнал зашифровано іншим паролем, ніж теперішній, — його не вдалося відкрити.") : e);
      return;
    }
    endBusy();
    toast("Журнал перенесено в базу", 5000);
    ready();
  }
  async function moveSkip() {
    if (!(await ask("Почати порожній журнал?", "Старий журнал лишиться зашифрованим в історії репозиторію, але сторінка його вже не відкриє. Так роблять, лише коли спільний пароль забуто.", "Почати порожній", "danger"))) return;
    try { const f = await VS.journalFile(); if (f && !f.moved) await VS.retireJournal(f.sha); } catch (e) { fail(e); return; }
    ready();
  }
  async function fromRepo() {
    let st, f;
    try { [st, f] = await Promise.all([VS.status(), VS.journalFile()]); } catch (e) { showFail(e); return; }
    if (f && f.moved) {                                           // журнал уже в базі, а вона мовчить або в її списку нікого немає
      const m = BU.mode();
      if (!m || m === "err") showFail(BU.error() || new Error("Журнал завуча — у базі, а вона не відповідає. Перевірте інтернет."));
      else if (m !== "open") closedBase(m);
      return;
    }
    if (st === "new") { base = { sha: null, saved: "", by: "", data: Z.empty() }; ready(); return; }
    if (st === "locked" && !(await passwordDialog("unlock"))) { state = "locked"; render(); return; }
    main.innerHTML = `<p class="loading">Відкриття журналу замін…</p>`;
    try {
      take(await VS.loadJournal());
    } catch (e) {
      showFail(e.code === "oldkey" ? new Error("Журнал замін зашифровано іншим паролем, ніж теперішній, — його не вдалося відкрити.") : e);
      return;
    }
    ready();
  }
  function ready() { state = "ready"; restoreDraft(); openView(location.hash.slice(1) || ui.view); render(); }
  window.addEventListener("hashchange", () => { if (state === "ready") { openView(location.hash.slice(1)); render(); } });

  // неопубліковані зміни — у цьому браузері
  const same = (a, b) => JSON.stringify(Z.normalize(a)) === JSON.stringify(Z.normalize(b));
  const bare = (j) => Object.assign({}, j, { sent: null, messages: null }); // без того, що вже надіслано вчителям: це не правка журналу
  const sameWork = (a, b) => same(bare(a), bare(b));
  function restoreDraft() {
    J = Z.normalize(base.data);
    let d = null;
    try { d = JSON.parse(store.get(K_DRAFT) || "null"); } catch (e) { d = null; }
    if (!d || !d.data) return;
    const mine = Z.normalize(d.data), from = Z.normalize(d.base);
    if (same(mine, from)) { store.del(K_DRAFT); return; }
    const say = sameWork(mine, from) ? () => {} : toast;
    if (d.baseSha === base.sha) { J = mine; say("Відновлено незбережені зміни, зроблені на цьому комп'ютері", 5000); }
    else { J = Z.merge3(from, mine, base.data); say("Ваші незбережені зміни об'єднано з новішою версією журналу", 6000); }
    saveDraft();
  }
  function saveDraft() {
    if (same(J, base.data)) store.del(K_DRAFT);
    else store.set(K_DRAFT, JSON.stringify({ baseSha: base.sha, base: base.data, data: J, at: new Date().toISOString() }));
  }
  const isDirty = () => state === "ready" && !sameWork(J, base.data);
  // чи треба оновити zaminy.json на сайті: показ увімкнено — заміни з журналу, вимкнено — порожньо
  // (минулі дні, які вже прибрано з файла сайту, не рахуються)
  function sitePending() {
    const today = Z.todayKyiv(), cut = Z.addDays(today, -Z.KEEP_DAYS);
    const a = J.settings.site ? Z.publicData(J, today).items : [], b = ((live.json && live.json.items) || []).filter((i) => i && i.d >= cut);
    return JSON.stringify(a) !== JSON.stringify(b);
  }

  // ---------- зміни й скасування ----------
  function change(fn, msg) {
    const before = JSON.stringify(J);
    const next = Z.normalize(fn(J));
    if (JSON.stringify(next) === before) return false;
    undoS.push(before);
    if (undoS.length > 80) undoS.shift();
    redoS.length = 0;
    J = next;
    saveDraft();
    render();
    if (msg) toast(msg, 4500);
    return true;
  }
  const past = (json) => Z.normalize(Object.assign(JSON.parse(json), { sent: J.sent, messages: J.messages })); // що вже надіслано вчителям, скасувати не можна
  function undo() { if (!undoS.length || busy || state !== "ready") return; redoS.push(JSON.stringify(J)); J = past(undoS.pop()); saveDraft(); render(); toast("Скасовано"); }
  function redo() { if (!redoS.length || busy || state !== "ready") return; undoS.push(JSON.stringify(J)); J = past(redoS.pop()); saveDraft(); render(); toast("Повторено"); }
  // Позначки «надіслано вчителям» і надіслані повідомлення: без «Скасувати» й без «Є незбережені зміни». push — одразу записати їх, якщо іншого незбереженого немає
  async function quiet(fn, push) {
    const clean = !isDirty();
    J = Z.normalize(fn(J));
    saveDraft();
    render();
    if (push && clean && (inBase ? B : VS).isOpen()) { try { await commit(); } catch (e) { console.warn(e.message); } render(); }
  }

  // ---------- пароль ----------
  // true — журнал можна читати й зберігати
  function passwordDialog(mode, text) {
    return new Promise((resolve) => {
      let done = false;
      const fin = (v) => { if (done) return; done = true; off(); resolve(v); };
      show(mode);
      const off = onClosed(() => fin(false));
      function show(m) {
        const create = m === "create";
        openDialog(create ? "Пароль для журналу замін" : "Пароль журналу замін",
          (create
            ? `<p>Журнал замін зберігається в репозиторії сайту <b>зашифрованим</b> — тим самим спільним паролем, що й варіанти розкладу в планувальнику. Придумайте пароль для всіх, хто складає розклад і заміни, і передайте його колегам особисто.</p><p class="help">Якщо пароль забути, журнал не відкрити. Щонайменше 8 символів.</p>`
            : text || `<p>Журнал замін зашифровано спільним паролем — тим самим, що й варіанти розкладу в планувальнику.</p>`) +
          `<label class="field" style="margin-top:10px"><span>${create ? "Новий пароль" : "Пароль"}</span><input type="password" id="vp1" autocomplete="${create ? "new-password" : "current-password"}"></label>` +
          (create ? `<label class="field" style="margin-top:8px"><span>Ще раз</span><input type="password" id="vp2" autocomplete="new-password"></label>` : "") +
          `<label class="chk" style="margin-top:10px"><input type="checkbox" id="vpRem" checked> Запам'ятати на цьому комп'ютері</label><p id="dlgMsg" class="small" role="status"></p>`,
          [{ label: "Скасувати" }, { label: create ? "Створити пароль" : "Відкрити", cls: "primary", action: () => { submit(create); return false; } }],
          (d) => { $("#vp1", d).focus(); $$("input[type=password]", d).forEach((i) => i.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); submit(create); } })); });
      }
      async function submit(create) {
        const a = $("#vp1").value;
        if (create) {
          if (a.length < 8) { dlgMsg("Пароль має бути щонайменше з 8 символів."); return; }
          if (a !== $("#vp2").value) { dlgMsg("Паролі не збігаються."); return; }
        } else if (!a) return;
        dlgMsg(create ? "Створення пароля…" : "Перевірка пароля…", true);
        try {
          if (create) await VS.createPassword(a, $("#vpRem").checked); else await VS.unlock(a, $("#vpRem").checked);
          fin(true);
          closeDialog();
          if (create) toast("Пароль створено. Передайте його колегам, які складають розклад і заміни.", 5000);
        } catch (e) {
          if (e.code === "exists") { show("unlock"); toast(e.message, 5000); return; }
          dlgMsg(e.message);
          if (e.code === "wrongpass") { const i = $("#vp1"); i.select(); i.focus(); }
        }
      }
    });
  }
  async function ensureOpen() {
    if (inBase) return BU.ready();
    let st;
    try { st = await VS.status(); } catch (e) { fail(e); return false; }
    if (st === "open") return true;
    return passwordDialog(st === "new" ? "create" : "unlock");
  }

  // ---------- рендер ----------
  function renderHeader() {
    const st = $("#status"), sv = $("#save");
    $("#undo").disabled = !undoS.length || state !== "ready";
    $("#redo").disabled = !redoS.length || state !== "ready";
    if (state !== "ready") { st.textContent = ""; sv.disabled = true; return; }
    const dirty = isDirty(), pend = sitePending();
    st.textContent = dirty ? "Є незбережені зміни" : pend ? (J.settings.site ? "На сайті ще не оновлено" : "На сайті лишилися заміни") : base.saved ? "Збережено " + when(base.saved) : "";
    st.classList.toggle("warn", dirty || pend);
    sv.disabled = busy || (!dirty && !pend);
  }
  // Оновити сторінку, не замінюючи елементів, що лишилися: інакше після правки поля губиться натиск мишкою в інше поле чи кнопку
  function morph(a, b) {
    const id = (x) => (x.nodeType === 1 ? [x.nodeName, x.id, x.dataset.act, x.dataset.key].join() : x.nodeName);
    let at = a.firstChild;
    const drop = (end) => { while (at !== end) { const x = at; at = at.nextSibling; x.remove(); } };
    for (const n of [...b.childNodes]) {
      // той самий елемент — на своєму місці або далі, якщо перед ним щось прибрали
      let o = at;
      if (n.nodeType === 1) while (o && id(o) !== id(n)) o = o.nextSibling;
      if (!o || id(o) !== id(n)) { a.insertBefore(n, at); continue; }
      drop(o);
      at = o.nextSibling;
      if (n.nodeType !== 1) { if (o.data !== n.data) o.data = n.data; continue; }
      const typing = o === document.activeElement && o.nodeName === "INPUT" && o.type !== "checkbox" && o.value !== o.defaultValue; // щойно введене не затирати
      for (const t of [...o.attributes]) if (!n.hasAttribute(t.name)) o.removeAttribute(t.name);
      for (const t of n.attributes) if (o.getAttribute(t.name) !== t.value) o.setAttribute(t.name, t.value);
      const val = n.value, on = n.checked; // до перенесення вмісту: без варіантів список забуває вибране
      morph(o, n);
      if (/^(INPUT|SELECT|TEXTAREA)$/.test(o.nodeName)) { if (o.value !== val && !typing) o.value = val; if (o.checked !== on) o.checked = on; }
    }
    drop(null);
  }
  function render() {
    renderHeader();
    const gate = (h, text, ...btns) => { main.innerHTML = `<section class="panel gate"><h2>${h}</h2><p class="help">${text}</p><div class="row">${btns.map(([act, label, cls]) => `<button class="btn ${cls || ""}" type="button" data-act="${act}">${label}</button>`).join("")}</div></section>`; };
    if (state === "denied") { gate("Журнал завуча ведуть у базі", `${BU.mode() === "off" ? "У її списку зараз нікого немає." : "Вас у її списку немає."} ${BU.me().admin ? "Список можете змінити ви." : `Попросіть власника сайту додати ваш логін: <b>${esc(BU.me().login)}</b>.`}`, ["base", "База даних", BU.me().admin ? "primary" : ""]); return; }
    if (state === "move") { gate("Перенести журнал у базу", "Журнал, який ви вели досі, лежить у репозиторії сайту. Сторінка перенесе його сюди й перевірить, чи все на місці. Потрібен спільний пароль — той, що й для варіантів розкладу.", ["move", "Перенести журнал", "primary"], ["move-skip", "Почати порожній журнал", "ghost"]); return; }
    if (state === "locked" && inBase) { const s = BU.mode() === "setup"; gate(s ? "Базу завуча ввімкнено" : "Журнал завуча — у захищеній базі", s ? "Придумайте її пароль, і журнал відкриватиметься лише тим, хто його знає і є в списку бази." : "Щоб працювати з журналом, введіть пароль бази.", ["unlock", s ? "Створити пароль" : "Ввести пароль", "primary"]); return; }
    if (state === "locked") {
      main.innerHTML = `<section class="panel gate"><h2>Журнал замін зашифровано</h2><p class="help">Щоб працювати з журналом, введіть спільний пароль — той самий, що для варіантів розкладу в планувальнику.</p><div class="row"><button class="btn primary" type="button" data-act="unlock">Ввести пароль</button></div></section>`;
      return;
    }
    if (state !== "ready") return;
    // фокус і прокрутка лишаються на місці після перемальовування
    const a = document.activeElement, focus = a && main.contains(a) && a.dataset ? { act: a.dataset.act, key: a.dataset.key, id: a.id } : null;
    const y = window.scrollY;
    const tpl = document.createElement("template");
    tpl.innerHTML = topBar() + (tab() ? tab().view() : ui.view === "journal" ? journalView() : ui.view === "prog" ? progView() : dayView());
    morph(main, tpl.content);
    window.scrollTo(0, y);
    if (focus && !main.contains(document.activeElement)) {
      const el = focus.id ? $("#" + CSS.escape(focus.id), main) : focus.act ? $(`[data-act="${focus.act}"]${focus.key ? `[data-key="${CSS.escape(focus.key)}"]` : ""}`, main) : null;
      if (el) el.focus({ preventScroll: true });
    }
  }

  const views = () => [["day", "Заміни на день"], ["journal", "Облік за місяць"], ["prog", "Виконання програм"], ...TABS.filter((t) => t.label).map((t) => [t.id, t.label])];
  const tab = () => TABS.find((t) => t.label && t.id === ui.view);
  const hooks = (k, ...a) => TABS.map((t) => (t[k] ? t[k](...a) : null)).filter(Boolean);
  const handler = (kind, act) => TABS.map((t) => (t[kind] || {})[act]).find(Boolean);
  // вкладка — в адресі сторінки (#tabel): лишається після оновлення, на неї можна дати посилання
  function openView(id) {
    if (!views().some((v) => v[0] === id)) id = "day";
    ui.view = id;
    if (id === "journal") toJournal();
    if (id === "prog") openProg();
    if (tab() && tab().open) tab().open();
    const h = id === "day" ? "" : "#" + id;
    if (location.hash !== h) history.replaceState(null, "", location.pathname + location.search + h);
  }
  function topBar() {
    const seg = `<div class="seg vtabs" role="group" aria-label="Розділ">${views().map(([id, t]) => `<button type="button" data-act="view" data-view="${id}" aria-pressed="${ui.view === id}">${esc(t)}</button>`).join("")}</div>`;
    if (tab()) return `<section class="panel daybar"><div class="row">${seg}${tab().bar ? tab().bar() : ""}</div></section>`;
    if (ui.view === "journal") {
      const per = ui.mode === "month"
        ? `<div class="monthpick"><button class="btn icon" type="button" data-act="month-prev" aria-label="Попередній місяць">‹</button><b>${esc(cap(Z.monthName(ui.month)))}</b><button class="btn icon" type="button" data-act="month-next" aria-label="Наступний місяць">›</button></div>`
        : `<div class="datepick"><label class="small muted" for="jFrom">з</label><input type="date" id="jFrom" value="${ui.from}"><label class="small muted" for="jTo">по</label><input type="date" id="jTo" value="${ui.to}"></div>`;
      return `<section class="panel daybar"><div class="row">${seg}<div class="seg" role="group" aria-label="Період"><button type="button" data-act="mode" data-mode="month" aria-pressed="${ui.mode === "month"}">Місяць</button><button type="button" data-act="mode" data-mode="range" aria-pressed="${ui.mode === "range"}">Інший період</button></div>${per}</div></section>`;
    }
    if (ui.view === "prog") return `<section class="panel daybar"><div class="row">${seg}${termSeg()}</div></section>`;
    const d = ui.date, school = Z.isSchoolDay(T, d), v = Z.variantOf(T, d), today = Z.todayKyiv();
    const rel = d === today ? "сьогодні" : d === Z.addDays(today, 1) ? "завтра" : d === Z.addDays(today, -1) ? "учора" : "";
    return `<section class="panel daybar"><div class="row">${seg}
      <div class="datepick"><button class="btn icon" type="button" data-act="prev" title="Попередній навчальний день" aria-label="Попередній навчальний день">‹</button><input type="date" id="date" value="${d}" aria-label="Дата"><button class="btn icon" type="button" data-act="next" title="Наступний навчальний день" aria-label="Наступний навчальний день">›</button></div>
      <div class="dinfo"><b>${esc(cap(Z.dateLong(d)))}</b>${rel ? ` <span class="tag blue">${rel}</span>` : ""}${school && v && Z.hasVariants(T) ? ` <span class="muted" title="Уроки, що чергуються через тиждень">· тиждень за варіантом ${v}</span>` : ""}${!school ? ` <span class="tag red">${esc(Z.holidayName(T, d) || "уроків немає")}</span>` : ""}</div>
      ${d !== today && Z.isSchoolDay(T, today) ? `<button class="btn small ghost" type="button" data-act="goto" data-date="${today}">Сьогодні</button>` : ""}
      ${school ? `<button class="btn small${Z.shortDay(T, d) ? " on" : ""}" type="button" data-act="short" aria-pressed="${!!Z.shortDay(T, d)}" title="Скорочені уроки цього дня: на сайті зміниться лише час дзвінків">⏱ ${Z.shortDay(T, d) ? "Уроки скорочені" : "Скорочені уроки…"}</button>` : ""}
    </div></section>`;
  }

  // День — три кроки: хто відсутній → хто замінить → зберегти й роздрукувати
  function dayView() {
    const d = ui.date;
    if (!Z.isSchoolDay(T, d)) {
      const nx = Z.nextSchoolDay(T, d, 1);
      return `<section class="panel"><p>${esc(Z.holidayName(T, d) || "Цього дня уроків немає")}: уроків за розкладом немає.${nx ? ` <button class="btn small" type="button" data-act="goto" data-date="${nx}">Найближчий навчальний день: ${esc(Z.dateLong(nx))}</button>` : ""}</p></section>${absencesPanel(d, null)}${isDirty() || sitePending() ? savePanel([], [], 0) : ""}`;
    }
    const plan = Z.dayPlan(T, d), rows = Z.rowsFor(ctx, J, d, plan), more = hooks("day", d), blocks = (alert) => more.filter((x) => !!x.alert === alert).map((x) => x.html).join("");
    const issues = Z.check(ctx, J, d, plan, rows).concat(...more.map((x) => x.issues || []));
    return `<div class="cols"><div>${absencesPanel(d, plan)}${rowsPanel(d, plan, rows)}${blocks(true)}${savePanel(rows, issues, 3)}${dayGridPanel(plan, rows)}</div><aside>${blocks(false)}${freePanel(d, plan, rows)}${monthMini(d)}</aside></div>`;
  }
  // заголовок кроку: номер, що зробити, стан, кнопка
  const stepHead = (n, title, note, btn) => `<div class="ph2">${n ? `<i class="stepn">${n}</i>` : ""}<h2>${title}</h2>${note ? `<span class="muted">${note}</span>` : ""}<span class="spacer"></span>${btn || ""}</div>`;

  function rangeText(a) {
    const r = a.from === a.to ? Z.dateShort(a.from) : `${Z.dateShort(a.from)} – ${Z.dateShort(a.to)}`;
    return r + (a.n1 || a.n2 ? ` · уроки ${a.n1 || 1}–${a.n2 || "останній"}` : "");
  }
  function absencesPanel(d, plan) {
    const list = J.absences.filter((a) => d >= a.from && d <= a.to).sort((a, b) => a.t.localeCompare(b.t, "uk"));
    const rows = list.map((a) => {
      const n = plan ? (plan.byT.get(a.t) || []).filter((x) => x.n >= (a.n1 || 1) && x.n <= (a.n2 || 99)).length : 0;
      return `<div class="absrow"><div><b>${esc(a.t)}</b><div class="small muted">${esc(rangeText(a))}${a.why ? ` · ${esc(a.why)}` : ""}${plan ? ` · цього дня ${n ? `${n} ${plural(n, "урок", "уроки", "уроків")}` : "уроків за розкладом немає"}` : ""}</div></div>
        <span class="absbtns"><button class="btn small" type="button" data-act="edit-abs" data-id="${esc(a.id)}">Змінити</button><button class="btn small ghost" type="button" data-act="del-abs" data-id="${esc(a.id)}">Прибрати</button></span></div>`;
    }).join("");
    return `<section class="panel">${stepHead(plan ? 1 : 0, "Хто відсутній", "", `<button class="btn${list.length ? "" : " primary"}" type="button" data-act="add-abs">+ Відсутній вчитель</button>`)}
      ${list.length ? `<div class="abslist">${rows}</div>` : `<p class="muted">${plan ? "Додайте відсутніх, і нижче з'являться їхні уроки з підказками, хто може замінити." : "На цей день нікого не позначено."}</p>`}</section>`;
  }

  function rowsPanel(d, plan, rows) {
    const away = J.absences.some((a) => d >= a.from && d <= a.to);
    if (!rows.length) return `<section class="panel${away ? "" : " later"}">${stepHead(2, "Хто замінить")}<p class="muted">${away ? "У відсутніх цього дня уроків за розкладом немає." : "Тут будуть уроки відсутніх і вчителі, які вільні в цей час."}</p></section>`;
    const open = rows.filter((r) => !r.item).length;
    return `<section class="panel">${stepHead(2, "Хто замінить", open ? `залишилося ${open} з ${rows.length} ${plural(rows.length, "уроку", "уроків", "уроків")}` : `усі уроки розподілено (${rows.length})`,
      `<button class="btn${open ? " primary" : ""}" type="button" data-act="auto" ${open ? "" : "disabled"} title="Для кожного уроку без заміни програма вибере найкращого вільного вчителя">Підібрати автоматично</button>`)}
      <div class="srows">${rows.map((r) => rowHTML(r, plan)).join("")}</div></section>`;
  }
  function edgeHint(r, plan) {
    const c = plan.cls.find((x) => x.id === r.c);
    if (!c) return "";
    const idx = c.lessons.map((l, i) => (l ? i + 1 : 0)).filter(Boolean);
    if (r.n === idx[idx.length - 1]) return "Останній урок класу: учнів можна відпустити раніше («Урок не проводиться»).";
    if (r.n === idx[0]) return "Перший урок класу: учні можуть прийти пізніше («Урок не проводиться»).";
    return "";
  }
  function optText(c) {
    const some = (ok) => c.why.filter((w) => !!w.ok === ok).map((w) => w.t).slice(0, 2).join(", ");
    return `${short(c.t)} — ${some(true) || "вільний"}${some(false) ? ` (${some(false)})` : ""}`;
  }
  function rowHTML(r, plan) {
    const it = r.item, bell = Z.bellsOn(T, ui.date)[r.n - 1];
    const cs = Z.candidates(ctx, J, r, plan);
    const top = cs.slice(0, 6), rest = cs.slice(6);
    const val = it ? (it.x ? "__x" : it.t) : "";
    const cur = it && it.t ? cs.find((c) => c.t === it.t) : null;
    const opt = (c) => `<option value="${esc(c.t)}" ${c.t === val ? "selected" : ""}>${esc(optText(c))}</option>`;
    const options = `<option value="" ${val ? "" : "selected"}>— не призначено —</option>` +
      (it && it.t && !cur ? `<option value="${esc(it.t)}" selected>⚠ ${esc(short(it.t))} — зайнятий або відсутній</option>` : "") +
      (top.length ? `<optgroup label="Рекомендовано">${top.map(opt).join("")}</optgroup>` : "") +
      (rest.length ? `<optgroup label="Інші вільні (${rest.length})">${rest.map(opt).join("")}</optgroup>` : "") +
      `<optgroup label="Інше"><option value="__x" ${val === "__x" ? "selected" : ""}>Урок не проводиться</option></optgroup>`;
    const why = cur ? cur.why.map((w) => `<span class="tag ${w.ok ? "green" : ""}">${esc(w.t)}</span>`).join("") : "";
    const hint = !it ? edgeHint(r, plan) : "";
    const subj = it && it.t && (!cur || !["same", "fach"].includes(cur.q)) ? subjectSelect(r, it) : "";
    const label = `Хто замінює: ${r.n} урок, ${r.cn}, ${r.part || r.s}`;
    return `<div class="srow ${it ? (it.x ? "is-x" : "is-set") : "is-open"}" data-key="${esc(r.key)}">
      <div class="n"><b>${r.n}</b>${bell ? `<span class="small muted">${esc(bell[0])}–${esc(bell[1])}</span>` : ""}</div>
      <div class="info"><b>${esc(r.cn)}</b> · ${esc(r.part || r.s)}
        <div class="small muted">${esc(short(r.was))}${r.part && r.part !== r.s ? ` · ${esc(r.s)}` : ""}${r.grp.length ? ` · група; інша група — ${esc(r.grp.map(short).join(", "))}` : ""}${r.joint.length ? " · спільний урок кількох класів" : ""}${r.room ? ` · ${/^\d/.test(r.room) ? "каб. " : ""}${esc(r.room)}` : ""}</div>
        ${hint ? `<div class="small hint">${esc(hint)}</div>` : ""}</div>
      <div class="who"><select data-act="pick" data-key="${esc(r.key)}" aria-label="${esc(label)}">${options}</select>
        ${it && it.auto ? `<div><span class="tag blue">підібрано автоматично, перевірте</span></div>` : ""}
        ${why ? `<div class="why">${why}</div>` : ""}${subj}
        ${it ? `<input class="note" type="text" data-act="note" data-key="${esc(r.key)}" value="${esc(it.note || "")}" maxlength="200" placeholder="Примітка, напр. «у кабінеті 12»" aria-label="Примітка">` : ""}</div>
    </div>`;
  }
  // предмет, який проведе той, хто замінює (якщо він не веде предмет за розкладом)
  function subjectSelect(r, it) {
    const p = ctx.people.get(it.t);
    const s0 = r.part || r.s, cur = it.s || s0;
    const opts = uniq([s0, ...(p ? [...p.subjNames.values()] : []), cur]);
    return `<label class="subj small">Проведе:<select data-act="subj" data-key="${esc(r.key)}">${opts.map((s) => `<option value="${esc(s)}" ${s === cur ? "selected" : ""}>${esc(s)}${s === s0 ? " (за розкладом)" : ""}</option>`).join("")}</select></label>`;
  }

  function dayGridPanel(plan, rows) {
    const byKey = new Map(rows.map((r) => [`${r.c}|${r.n}|${r.was}`, r]));
    const maxN = Math.max(1, ...plan.cls.map((c) => c.lessons.length));
    const cls = plan.cls.slice().sort((a, b) => Z.classSort(a.name, b.name));
    let h = `<thead><tr><th class="n">№</th>${cls.map((c) => `<th>${esc(c.name)}</th>`).join("")}</tr></thead><tbody>`;
    for (let n = 1; n <= maxN; n++) {
      h += `<tr><th class="n">${n}</th>`;
      for (const c of cls) {
        const p = c.lessons[n - 1];
        if (!p) { h += "<td></td>"; continue; }
        const parts = p.t.map((name) => {
          const r = byKey.get(`${c.id}|${n}|${name}`);
          if (!r) return { k: "", t: short(name) };
          if (!r.item) return { k: "open", t: short(name) + " — без заміни" };
          if (r.item.x) return { k: "x", t: short(name) + " — не проводиться" };
          return { k: "sub", t: "→ " + short(r.item.t), s: r.item.s };
        });
        const k = parts.some((x) => x.k === "open") ? "c-open" : parts.some((x) => x.k === "sub") ? "c-sub" : parts.length && parts.every((x) => x.k === "x") ? "c-x" : "";
        const subj = parts.find((x) => x.s) ? parts.find((x) => x.s).s : p.s;
        h += `<td class="${k}"><span class="s">${esc(subj)}</span>${parts.map((x) => `<span class="t">${esc(x.t)}</span>`).join("")}</td>`;
      }
      h += "</tr>";
    }
    return `<details class="panel daygrid" ${ui.grid ? "open" : ""}><summary><h3>Розклад дня з замінами</h3><span class="muted small">усі класи</span></summary>
      <div class="legend" style="margin-top:10px"><span><i class="l-sub"></i>заміна</span><span><i class="l-x"></i>не проводиться</span><span><i class="l-open"></i>без заміни</span></div>
      <div class="dgwrap"><table class="dg">${h}</tbody></table></div></details>`;
  }
  function savePanel(rows, issues, n) {
    const dirty = isDirty(), pend = sitePending(), some = rows.length || issues.length;
    const state = dirty ? ["warn", "Є незбережені зміни."] : pend ? ["warn", "Журнал збережено, але сайт ще не оновлено. Натисніть «Зберегти» ще раз."] : base.saved ? ["ok", `Журнал збережено ${esc(when(base.saved))}.`] : ["", "У журналі ще немає записів."];
    const check = issues.length ? issues.map((x) => `<div class="issue ${x.level}"><span class="dot"></span><span>${esc(x.text)}${x.key ? ` <button class="lnk" type="button" data-act="rm-item" data-key="${esc(x.key)}">Прибрати</button>` : ""}</span></div>`).join("")
      : rows.length ? `<div class="issue ok"><span class="dot"></span><span>Накладок немає, усі уроки розподілено.</span></div>` : "";
    return `<section class="panel${some || dirty || pend ? "" : " later"}">${stepHead(n, "Зберегти й роздрукувати")}
      ${check ? `<div class="issues" style="margin-bottom:12px">${check}</div>` : ""}
      <p class="state ${state[0]}"><i></i>${state[1]}</p>${hooks("state", ui.date).join("")}
      <div class="row"><button class="btn primary" type="button" data-act="save" ${busy || (!dirty && !pend) ? "disabled" : ""}>Зберегти</button>
        <button class="btn" type="button" data-act="doc-day" ${rows.length ? "" : "disabled"} title="Документ «Заміни уроків» на цей день: надрукувати або завантажити Word">Друк і Word…</button>
        <button class="btn" type="button" data-act="share" ${rows.some((r) => r.item) ? "" : "disabled"} title="Готовий список замін для вчителів: скопіювати чи надіслати">Текст для вчителів…</button></div>
      <p class="help small" style="margin:12px 0 0">${inBase ? "Журнал — у захищеній базі, його бачать лише люди з її списку. " : `Журнал бачать лише ті, хто знає спільний пароль. ${VS.isOpen() ? "" : "Під час першого збереження програма попросить придумати його. "}`}На сайті заміни <b>${J.settings.site ? "показуються" : "не показуються"}</b>. <button class="lnk" type="button" data-act="site">Змінити</button></p></section>`;
  }
  // хто з вчителів вільний на вибраному уроці цього дня
  function freePanel(d, plan, rows) {
    const maxN = Math.max(1, ...plan.cls.map((c) => c.lessons.length));
    if (!ui.freeN || ui.freeN > maxN) ui.freeN = (rows.find((r) => !r.item) || rows[0] || { n: 1 }).n;
    const n = ui.freeN, bell = Z.bellsOn(T, d)[n - 1], list = Z.freeAt(ctx, J, d, n, plan);
    const li = (f) => `<li><span><b>${esc(short(f.t))}</b> <span class="muted small">${esc(f.subjects.slice(0, 2).join(", "))}</span></span>${f.win ? '<span class="tag green">вікно</span>' : f.here ? '<span class="tag blue">у ліцеї</span>' : '<span class="tag">уроків немає</span>'}</li>`;
    return `<section class="panel"><h3>Хто вільний</h3>
      <div class="seg wrap freeseg" role="group" aria-label="Урок">${Array.from({ length: maxN }, (_, i) => `<button type="button" data-act="free" data-n="${i + 1}" aria-pressed="${i + 1 === n}">${i + 1}</button>`).join("")}</div>
      <p class="small muted" style="margin:8px 0">${n}-й урок${bell ? ` (${esc(bell[0])}–${esc(bell[1])})` : ""}: вільних вчителів ${list.length}</p>
      <ul class="plain freelist">${list.map(li).join("")}</ul></section>`;
  }
  function monthMini(d) {
    const ym = d.slice(0, 7), its = J.items.filter((i) => i.d.slice(0, 7) === ym);
    const sub = its.filter((i) => i.t).length, x = its.filter((i) => i.x).length;
    return `<section class="panel"><h3>${esc(cap(Z.monthName(ym)))}</h3><p class="muted">${its.length ? `Замін: ${sub}${x ? `, уроків не проводилося: ${x}` : ""}.` : "Замін цього місяця ще немає."}</p><button class="btn small" type="button" data-act="journal-month">Облік за місяць</button></section>`;
  }

  // ---------- журнал за період ----------
  // з дня — на журнал місяця, у якому цей день
  function toJournal() { ui.month = ui.date.slice(0, 7); if (ui.mode === "month") [ui.from, ui.to] = Z.monthRange(ui.month); }
  function period() { if (ui.mode === "month") return Z.monthRange(ui.month); return ui.from <= ui.to ? [ui.from, ui.to] : [ui.to, ui.from]; }
  function journalView() {
    const [from, to] = period();
    const R = Z.periodReport(ctx, J, from, to);
    const tot = R.lines.reduce((a, l) => { if (l.x) a.x++; else if (l.open) a.open++; else a.sub += l.h; return a; }, { sub: 0, x: 0, open: 0 });
    const head = `<div class="ph2"><h2>Облік замін</h2><span class="muted">${esc(Z.periodName(from, to))}</span><span class="spacer"></span>
      <button class="btn primary" type="button" data-act="doc-journal" ${R.lines.length ? "" : "disabled"}>Друк і Word…</button><button class="btn" type="button" data-act="csv" ${R.lines.length ? "" : "disabled"}>Excel (.csv)</button></div>
      <p class="muted">Хто, коли й кого замінив, та скільки годин провів. Друкується як «Журнал обліку пропущених і заміщених уроків».</p>`;
    if (!R.lines.length) return `<section class="panel">${head}<p class="muted">За цей період записів немає.</p></section>`;
    const ppl = R.people.filter((p) => p.subbed || p.missed);
    return `<section class="panel">${head}
      <div class="kpis" style="margin-bottom:14px"><span class="kpi"><b>${tot.sub}</b> ${plural(tot.sub, "урок замінено", "уроки замінено", "уроків замінено")}</span><span class="kpi"><b>${tot.x}</b> не проводилося</span><span class="kpi ${tot.open ? "warn" : ""}"><b>${tot.open}</b> без заміни</span></div>
      <div class="scroll"><table class="data rep"><thead><tr><th class="num">№</th><th>Дата</th><th class="num">Урок</th><th>Клас</th><th>Предмет за розкладом</th><th>Відсутній</th><th>Причина</th><th>Хто замінив</th><th>Проведено</th><th class="num">Год.</th></tr></thead><tbody>
      ${R.lines.map((l, i) => `<tr><td class="num">${i + 1}</td><td class="nowrap">${esc(Z.dateShort(l.d))}</td><td class="num">${l.n}</td><td>${esc(l.cls.join(", "))}</td><td>${esc(l.s)}</td><td>${esc(short(l.was))}</td><td>${esc(l.why)}</td><td>${l.x ? '<span class="tag red">не проводився</span>' : l.open ? '<span class="tag">без заміни</span>' : esc(short(l.t))}</td><td>${l.x || l.open ? "" : esc(l.s1)}</td><td class="num">${l.h || "—"}</td></tr>`).join("")}
      </tbody></table></div></section>
      <section class="panel"><h3>Підсумок по вчителях</h3><div class="scroll"><table class="data rep"><thead><tr><th>Вчитель</th><th class="num">Замінив (уроків)</th><th class="num">Був відсутній (уроків)</th><th class="num">з них не проводилося</th><th class="num">без заміни</th></tr></thead>
      <tbody>${ppl.map((p) => `<tr><td>${esc(p.name)}</td><td class="num">${p.subbed || ""}</td><td class="num">${p.missed || ""}</td><td class="num">${p.cancelled || ""}</td><td class="num">${p.open || ""}</td></tr>`).join("")}</tbody></table></div>
      <p class="help small" style="margin-top:8px">«Замінив» — проведені уроки замість відсутніх колег, для обліку годин (спільний урок кількох класів — одна година). «Без заміни» — уроки відсутніх, для яких нічого не призначено (за теперішнім розкладом).</p></section>`;
  }
  function csvJournal() {
    const [from, to] = period(), R = Z.periodReport(ctx, J, from, to);
    const cell = (x) => { const s = String(x == null ? "" : x); return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const rows = [["№", "Дата", "Урок", "Клас", "Предмет за розкладом", "Відсутній вчитель", "Причина відсутності", "Хто замінив", "Проведено (предмет)", "Годин", "Примітка"]];
    R.lines.forEach((l, i) => rows.push([i + 1, l.d, l.n, l.cls.join(", "), l.s, l.was, l.why, l.x ? "урок не проводився" : l.open ? "без заміни" : l.t, l.x || l.open ? "" : l.s1, l.h, l.note]));
    rows.push([], ["Вчитель", "Замінив (уроків)", "Був відсутній (уроків)", "З них не проводилося", "Без заміни"]);
    for (const p of R.people) rows.push([p.name, p.subbed, p.missed, p.cancelled, p.open]);
    download(`Журнал замін ${from} — ${to}.csv`, "\ufeff" + rows.map((r) => r.map(cell).join(";")).join("\r\n") + "\r\n", "text/csv");
  }

  // ---------- виконання програм за семестр ----------
  // Історія розкладу на сайті: чи змінювалися уроки протягом семестру. Початок семестру → { state, tl: Z.ttTimeline, first: розклад з'явився на сайті вже в цьому семестрі, since }
  const hist = new Map();
  const terms = () => (T.terms || []).filter((t) => t && t.from <= Z.todayKyiv());
  // зміна розкладу: справді новий розклад з цього дня чи виправлення, яке діяло весь час. Якщо розклад лише заносили на сайт — виправлення.
  const isReal = (term, x) => { const tt = ((J.prog || {})[term.from] || {}).tt || {}; return x.from in tt ? !!tt[x.from] : !(hist.get(term.from) || {}).first; };
  async function loadHist(term) {
    if (hist.has(term.from)) return;
    hist.set(term.from, { state: "loading" });
    try {
      const F = "schedule.json";
      const [list, before] = await Promise.all([VS.siteHistory(F, { since: term.from + "T00:00:00Z", until: Z.addDays(term.to, 1) + "T00:00:00Z" }), VS.siteHistory(F, { until: term.from + "T00:00:00Z", limit: 1 })]);
      // зміна до 10-ї ранку навчального дня діє того ж дня, інша — з наступного навчального; з кількох змін за день береться остання (список — від новіших)
      const byDay = new Map();
      for (const c of list) {
        const at = new Date(c.at), d = Z.todayKyiv(at), eff = Z.minutesKyiv(at) < 600 && Z.isSchoolDay(T, d) ? d : Z.nextSchoolDay(T, d, 1) || Z.addDays(d, 1);
        if (!byDay.has(eff)) byDay.set(eff, c.sha);
      }
      const want = [...(before.length ? [{ at: "", sha: before[0].sha }] : []), ...[...byDay].sort((a, b) => a[0].localeCompare(b[0])).map(([at, sha]) => ({ at, sha }))], got = [];
      for (let i = 0; i < want.length; i += 6) got.push(...await Promise.all(want.slice(i, i + 6).map(async (w) => ({ at: w.at, T: await VS.siteJsonAt(F, w.sha) }))));
      const tl = Z.ttTimeline(got).filter((x) => x.from <= term.to);
      hist.set(term.from, { state: "ok", tl, first: !before.length, since: list.length ? Z.todayKyiv(new Date(list[list.length - 1].at)) : "" });
    } catch (e) { console.warn(e.message); hist.set(term.from, { state: "fail" }); }
    if (state === "ready" && (ui.view === "prog" || tab())) render();
  }
  // розклад, що діяв у день d (за історією змін відповідного семестру): функція (дата) => розклад
  function timetableOn() {
    const by = new Map();
    return (d) => {
      const term = terms().filter((t) => t.from <= d).pop();
      if (!term) return T;
      if (!by.has(term.from)) by.set(term.from, Z.ttOn(T, (hist.get(term.from) || {}).tl, (x) => isReal(term, x)));
      return by.get(term.from)(d);
    };
  }
  function openProg() {
    const list = terms(), last = list.length - 1;
    // перші два тижні семестру зазвичай ще потрібен звіт за попередній
    if (ui.term == null || (ui.term !== "year" && !list[ui.term])) ui.term = last > 0 && Z.addDays(list[last].from, 14) > Z.todayKyiv() ? last - 1 : Math.max(0, last);
    for (const t of ui.term === "year" ? list : [list[ui.term]]) if (t) loadHist(t);
  }
  // Семестр ще триває: рахувати до сьогодні чи до кінця семестру. Звіт готують за кілька днів до канікул, тож за два тижні до кінця типово — весь семестр
  const running = () => { const l = terms(), t = l[ui.term === "year" ? l.length - 1 : ui.term]; return t && Z.todayKyiv() < t.to ? t : null; };
  const whole = () => { const t = running(); return !t || (ui.whole == null ? Z.addDays(Z.todayKyiv(), 14) >= t.to : ui.whole); };
  function termSeg() {
    const list = terms(), b = (v, t) => `<button type="button" data-act="term" data-term="${v}" aria-pressed="${ui.term === v}">${t}</button>`;
    const w = (v, t) => `<button type="button" data-act="whole" data-key="${v}" aria-pressed="${whole() === !!v}">${t}</button>`;
    return list.length ? `<div class="seg" role="group" aria-label="Період">${list.map((t, i) => b(i, esc(Z.termName(T, i)))).join("")}${list.length > 1 ? b("year", "Навчальний рік") : ""}</div>${running() ? `<div class="seg" role="group" aria-label="До якого дня рахувати">${w(0, "до сьогодні")}${w(1, "до кінця семестру")}</div>` : ""}` : "";
  }
  const progName = () => (ui.term === "year" ? `за ${Z.schoolYear(T)} навчальний рік` : `за ${Z.termName(T, ui.term)} ${Z.schoolYear(T)} навчального року`);
  function progData() {
    const one = (term) => Z.progReport(ctx, J, term, { today: whole() ? "" : Z.todayKyiv(), timeline: (hist.get(term.from) || {}).tl || [], real: (x) => isReal(term, x) });
    return ui.term === "year" ? Z.progYear(terms().map(one)) : one(terms()[ui.term]);
  }
  const FILTERS = [["all", "усі рядки", () => true], ["lost", "з утратами, змінами й примітками", (r) => r.lost.length || r.gain.length || r.fixed || r.note], ["below", "де менше, ніж за планом", (r) => r.diff < 0]];
  function progView() {
    if (!terms().length) return `<section class="panel"><p>Навчальні періоди (семестри) не вказано або навчальний рік ще не почався. Їх задають в адмін-панелі: «Розклад уроків» → «Розклад, дзвінки й канікули».</p></section>`;
    const year = ui.term === "year", term = year ? null : terms()[ui.term], R = progData(), S = R.sum, h = term ? hist.get(term.from) || {} : {}, edit = !year && R.done;
    const issue = (level, html) => `<div class="issue ${level}"><span class="dot"></span><span>${html}</span></div>`, notes = [];
    const cal = R.rows.filter(Z.calOnly);
    if (!R.items && !R.open) notes.push(issue(R.rows.some((r) => r.fixed) ? "" : "warn", `У журналі замін за цей час немає записів, тому враховано лише розклад і канікули.${edit ? ` Щоб отримати справжні години, роздайте вчителям <button class="lnk" type="button" data-act="prog-check">аркуші для звірки</button>, а числа з класних журналів впишіть у колонку «Проведено».` : ""}`));
    if (running() && whole()) { let n = 0; for (let d = Z.addDays(Z.todayKyiv(), 1); d <= running().to; d = Z.addDays(d, 1)) n += Z.isSchoolDay(T, d); if (n) notes.push(issue("", `Семестр ще триває: ${n} ${plural(n, "навчальний день", "навчальні дні", "навчальних днів")} до його кінця пораховано за розкладом.`)); }
    if (R.stale.length) notes.push(issue("warn", `Для ${R.stale.length} ${plural(R.stale.length, "виправлення", "виправлень", "виправлень")} у розкладі вже немає рядка — змінилася назва предмета, вчитель чи клас: ${R.stale.map((x) => esc([`${x.cn} клас`, x.s, short(x.t), x.h == null ? "" : `проведено ${Z.num(x.h)}`, x.note].filter(Boolean).join(", "))).join("; ")}. Внесіть їх у потрібні рядки й <button class="lnk" type="button" data-act="prog-stale">приберіть старі</button>.`));
    if (R.open) notes.push(issue("warn", `${R.open} ${plural(R.open, "урок відсутніх вчителів", "уроки відсутніх вчителів", "уроків відсутніх вчителів")} без заміни пораховано як не проведені. Якщо їх хтось провів, призначте заміну в «Замінах на день».`));
    if (cal.length && R.short.length && R.weeks === R.planWeeks) notes.push(issue("", `${esc(Z.shortDows(R))}, а тижнів — ${R.weeks}, тому в ${cal.length} ${plural(cal.length, "рядку", "рядках", "рядках")} за розкладом менше годин, ніж за планом. Це через календар, а не через заміни.`));
    if (h.first && h.since) notes.push(issue("", `Розклад з'явився на сайті вже під час семестру, ${esc(Z.dateShort(h.since))}. ${h.tl.slice(1).some((x) => isReal(term, x)) ? "Раніші тижні пораховано за ним же." : "Увесь семестр пораховано за остаточним, виправленим розкладом."}`));
    if (h.state === "fail") notes.push(issue("warn", "Не вдалося прочитати історію змін розкладу. Увесь період пораховано за теперішнім розкладом."));
    const groups = (ui.by === "teacher" ? R.teachers : R.classes), f = FILTERS.find((x) => x[0] === ui.pf)[2];
    const shown = groups.map((g) => ({ g, rows: g.rows.filter(f) })).filter((x) => x.rows.length);
    return `<section class="panel"><div class="ph2"><h2>Виконання навчальних програм</h2><span class="muted">${esc(progName())}${R.done ? "" : `, станом на ${esc(Z.dateShort(R.to))}`}</span><span class="spacer"></span>
        <button class="btn primary" type="button" data-act="prog-doc">Друк і Word…</button>${edit ? `<button class="btn" type="button" data-act="prog-check">Аркуші для звірки…</button>` : ""}<button class="btn" type="button" data-act="prog-csv">Excel (.csv)</button></div>
      <p class="muted">Скільки уроків мало бути за навчальним планом і скільки проведено: за розкладом, канікулами, чергуванням тижнів і журналом замін.</p>
      <div class="kpis" style="margin:12px 0"><span class="kpi"><b>${!edit ? R.planWeeks : `<input class="wk" type="number" min="1" max="45" id="progWeeks" value="${R.planWeeks}" title="За планом. Якщо у вашому навчальному плані інше число тижнів, впишіть його" aria-label="Навчальних тижнів за планом">`}</b> ${plural(R.planWeeks, "тиждень", "тижні", "тижнів")}</span>
        <span class="kpi"><b>${R.days}</b> навчальних днів</span><span class="kpi"><b>${Z.big(S.plan)}</b> год за планом</span><span class="kpi"><b>${Z.big(S.held)}</b> год проведено</span><span class="kpi ${S.held / S.plan < 0.95 ? "warn" : "good"}"><b>${Z.pct(S)}&nbsp;%</b> плану</span>${S.lost ? `<span class="kpi warn"><b>${S.lost}</b> ${plural(S.lost, "урок утрачено", "уроки втрачено", "уроків утрачено")}</span>` : ""}</div>
      ${notes.length ? `<div class="issues">${notes.join("")}</div>` : ""}</section>
      ${term ? histPanel(term, h) : ""}
      <section class="panel"><div class="ph2"><div class="seg" role="group" aria-label="Групувати"><button type="button" data-act="prog-by" data-by="class" aria-pressed="${ui.by === "class"}">За класами</button><button type="button" data-act="prog-by" data-by="teacher" aria-pressed="${ui.by === "teacher"}">За вчителями</button></div>
        <label class="field inline"><span>Показати</span><select data-act="prog-filter">${FILTERS.map(([v, t]) => `<option value="${v}" ${v === ui.pf ? "selected" : ""}>${t}</option>`).join("")}</select></label><span class="spacer"></span>
        ${ui.pf === "all" ? `<button class="btn small" type="button" data-act="prog-all">${shown.every((x) => ui.open.has(ui.by + x.g.id)) ? "Згорнути всі" : "Розгорнути всі"}</button>` : ""}</div>
        ${shown.length ? shown.map((x) => progGroup(x.g, x.rows, edit)).join("") : `<p class="muted">Таких рядків немає.</p>`}
        <p class="help small" style="margin-top:10px">Групи пораховано окремо: у кожної свої сторінки класного журналу. ${edit ? "Число у «Проведено» можна виправити за класним журналом; порожнє поле поверне розрахунок. Примітка в документі замінює автоматичне пояснення. Усе це зберігається разом із журналом замін." : year ? "Години виправляють у звіті за семестр." : "Виправлення за класними журналами — у звіті до кінця семестру."}</p></section>`;
  }
  function progGroup(g, rows, edit) {
    const id = ui.by + g.id, open = ui.pf !== "all" || ui.open.has(id), byT = ui.by === "teacher", d = g.held - g.plan, n = new Set(g.rows.map((r) => (byT ? r.cn : r.s))).size;
    const head = `<button class="pgh" type="button" data-act="prog-open" data-key="${esc(id)}" aria-expanded="${open}"><b>${esc(byT ? g.name : g.name + " клас")}</b><span class="muted">${n} ${byT ? plural(n, "клас", "класи", "класів") : plural(n, "предмет", "предмети", "предметів")}</span><span class="spacer"></span><span>план ${Z.num(g.plan)}, проведено ${Z.num(g.held)}</span><span class="tag ${g.lost ? "red" : d ? "" : "green"}">${Z.signed(d) || "0"}</span></button>`;
    if (!open) return `<div class="pg" data-key="${esc(id)}">${head}</div>`;
    const row = (r) => {
      const who = `${r.cn}, ${r.s}, ${short(r.t)}`;
      return `<tr data-key="${esc(r.key)}" class="${r.fixed ? "is-fixed" : ""}"><td>${byT ? `<b>${esc(r.cn)}</b>` : esc(r.s) + (r.grp ? ' <span class="muted small">група</span>' : "")}</td><td${byT ? "" : ' class="nw"'}>${byT ? esc(r.s) + (r.grp ? ' <span class="muted small">група</span>' : "") : esc(short(r.t) || "—")}</td>
        <td class="num">${Z.num(r.w)}</td><td class="num">${Z.num(r.plan)}</td><td class="num">${Z.num(r.sched)}</td>
        <td class="num">${!edit ? Z.num(r.held) : `<input class="held" type="text" inputmode="decimal" data-act="held" data-key="${esc(r.key)}" value="${Z.num(r.held)}" aria-label="Проведено: ${esc(who)}">`}</td>
        <td class="num ${r.lost.length || r.diff < -2 ? "neg" : ""}">${Z.signed(r.diff) || "0"}</td>
        <td class="why2 small muted">${esc(r.auto)}</td><td class="nt">${!edit ? esc(r.note) : `<input class="note" type="text" maxlength="200" data-act="pnote" data-key="${esc(r.key)}" value="${esc(r.note)}" aria-label="Примітка: ${esc(who)}">`}</td></tr>`;
    };
    return `<div class="pg open" data-key="${esc(id)}">${head}<div class="scroll"><table class="data rep prog"><thead><tr><th>${byT ? "Клас" : "Предмет"}</th><th>${byT ? "Предмет" : "Вчитель"}</th><th class="num" title="Годин на тиждень за розкладом">Год/тиж</th><th class="num" title="Годин на тиждень × навчальні тижні">За планом</th><th class="num" title="Скільки уроків припало на навчальні дні">За розкладом</th><th class="num">Проведено</th><th class="num">+/−</th><th>Пояснення</th><th>Примітка</th></tr></thead><tbody>${rows.map(row).join("")}</tbody></table></div></div>`;
  }
  // зміни розкладу протягом семестру: нові чи виправлення
  function histPanel(term, h) {
    if (h.state === "loading") return `<p class="muted small" style="margin:0 4px 12px">Перевіряю, чи змінювався розклад протягом семестру…</p>`;
    const ch = (h.tl || []).slice(1);
    if (!ch.length) return "";
    const real = ch.filter((x) => isReal(term, x)).length;
    return `<details class="panel daygrid" data-keep="hist" ${ui.hist ? "open" : ""}><summary><h3>Зміни розкладу за семестр: ${ch.length}</h3><span class="muted small">${!real ? "усі враховано як виправлення" : real === ch.length ? "враховано як новий розклад" : `${real} — новий розклад, решта — виправлення`}</span></summary>
      <p class="help" style="margin:10px 0">Позначте зміни, після яких справді почав діяти новий розклад: до цього дня уроки рахуються за попереднім. Непозначені — виправлення: виправлений розклад діяв весь час.</p>
      <ul class="plain ttlist">${ch.map((x) => `<li><label class="chk"><input type="checkbox" data-act="tt" data-key="${x.from}" ${isReal(term, x) ? "checked" : ""}> з ${esc(Z.dateShort(x.from))}: змінено ${x.n} ${plural(x.n, "урок", "уроки", "уроків")} (${x.cls.length === 1 ? `${esc(x.cls[0])} клас` : x.cls.length > 6 ? `${x.cls.length} ${plural(x.cls.length, "клас", "класи", "класів")}` : esc(x.cls.join(", "))})</label></li>`).join("")}</ul></details>`;
  }
  // зміна даних звіту за поточний семестр у журналі
  function setProg(fn, msg) {
    const from = terms()[ui.term].from;
    return change((j) => { const prog = JSON.parse(JSON.stringify(j.prog || {})), p = (prog[from] = prog[from] || {}); fn(p); return Object.assign({}, j, { prog }); }, msg);
  }
  function setFix(key, patch) {
    return setProg((p) => { const fix = (p.fix = p.fix || {}), f = Object.assign({}, fix[key], patch); if (f.h == null) delete f.h; if (!f.note) delete f.note; if (Object.keys(f).length) fix[key] = f; else delete fix[key]; });
  }
  function onHeld(el) {
    const raw = el.value.trim().replace(",", "."), n = Number(raw), r = progData().rows.find((x) => x.key === el.dataset.key);
    if (!r) return;
    if (raw && !(n >= 0 && n <= 500)) toast("Впишіть число годин, напр. 62 або 15,5");
    else setFix(r.key, { h: raw === "" || n === r.calc ? null : Math.round(n * 2) / 2 });
    el.value = el.defaultValue; // «62,0» → «62», порожнє → розрахунок, не число → як було
  }
  function csvProgram() {
    const R = progData(), cell = (x) => { const s = String(x == null ? "" : x).replace(/^[=+@]/, " $&"); return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const rows = [["Клас", "Предмет", "Група", "Вчитель", "Годин на тиждень", "За планом", "За розкладом", "Проведено", "Різниця", "Пояснення", "Примітка"],
      ...R.rows.map((r) => [r.cn, r.s, r.grp ? "так" : "", r.t, Z.num(r.w), Z.num(r.plan), Z.num(r.sched), Z.num(r.held), Z.num(r.diff), r.auto, r.note])];
    for (const [t, g] of [["Клас", R.classes], ["Вчитель", R.teachers]]) { rows.push([], [t, "", "", "", "", "За планом", "За розкладом", "Проведено", "Різниця", "Виконано, %"]); for (const x of g) rows.push([x.name, "", "", "", "", Z.num(x.plan), Z.num(x.sched), Z.num(x.held), Z.num(x.held - x.plan), Z.pct(x)]); }
    download(`Виконання програм ${progName()}.csv`.replace("/", "-"), "\ufeff" + rows.map((r) => r.map(cell).join(";")).join("\r\n") + "\r\n", "text/csv");
  }
  function checkDialog() {
    const R = progData(), list = R.teachers.filter((g) => g.id), out = (how) => {
      const v = $("#ckWho").value, doc = Z.docCheck(ctx, R, { period: progName(), only: v ? [v] : null });
      if (how === "word") download(`Звірка годин ${progName()}${v ? ", " + short(v) : ""}.docx`.replace("/", "-"), window.ZaminyDocx.build(doc), "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
      else setTimeout(() => printDoc(doc), 50);
    };
    openDialog("Аркуші для звірки", `<p>Кожен вчитель отримує список своїх класів і предметів із розрахованими годинами. Поруч він вписує, скільки уроків проведено за класним журналом, і розписується. Потім ці числа вносять у колонку «Проведено».</p>
      <label class="field" style="margin-top:12px"><span>Для кого</span><select id="ckWho"><option value="">усі вчителі (${list.length})</option>${list.map((g) => `<option value="${esc(g.id)}">${esc(g.name)}</option>`).join("")}</select></label>
      <p class="help" style="margin-top:8px">На сторінці кілька вчителів, між ними — лінія відрізу.</p>`,
    [{ label: "Скасувати" }, { label: "Завантажити Word", action: () => { out("word"); } }, { label: "Друкувати", cls: "primary", action: () => { out("print"); } }]);
  }

  // ---------- документи: друк і Word з грифом «ЗАТВЕРДЖУЮ», печаткою й підписом ----------
  const K_DOC = "kushnytsia-zaminy:doc";
  const signName = (full) => { const w = String(full || "").trim().split(/\s+/); return w.length >= 2 ? `${w[1]} ${w[0].toLocaleUpperCase("uk-UA")}` : String(full || ""); };
  function docDefaults() {
    let dir = "", dep = "", depPos = "Заступник директора з навчально-виховної роботи";
    const walk = (x) => {
      if (Array.isArray(x)) x.forEach(walk);
      else if (x && typeof x === "object") {
        const role = String(x.role || "");
        if (x.name && !x.left && !dir && /^директор/i.test(role)) dir = String(x.name);
        if (x.name && !x.left && !dep && /^заступник директора з навчально/i.test(role)) { dep = String(x.name); depPos = role.split(",")[0].trim(); }
        Object.values(x).forEach((v) => { if (v && typeof v === "object") walk(v); });
      }
    };
    walk(staff || {});
    return { school: (($(".adm .brand span") || {}).textContent || "").trim(), approve: true, dirPos: "Директор", dirName: signName(dir), seal: true, signPos: depPos, signName: signName(dep), sigCol: true, short: false, lag: "" };
  }
  function docSettings() { let s = null; try { s = JSON.parse(store.get(K_DOC) || "null"); } catch (e) { s = null; } return Object.assign(docDefaults(), s || {}); }
  function docDialog(kind) {
    const o = docSettings();
    const [from, to] = period();
    const prog = kind === "prog", own = typeof kind === "object" ? kind : null; // own — документ вкладки: { what, name, build(налаштування), extra?, extra2?: HTML, read?(налаштування), bind?(вікно) }
    const what = own ? own.what : prog ? `виконання програм ${progName()}` : kind === "day" ? `заміни на ${Z.dateOn(ui.date, true)}` : `журнал ${Z.periodName(from, to)}`;
    openDialog("Друк і Word", `<p class="help" style="margin-bottom:10px">Документ: <b>${esc(what.replace(/\.$/, ""))}</b>. Його можна надрукувати або завантажити як документ Word, щоб за потреби поправити.</p>
      ${prog ? `<fieldset class="pick" style="margin:0 0 10px"><legend>Що в документі</legend><label class="chk"><input type="radio" name="dcShort" value="" ${o.short ? "" : "checked"}> підсумок і всі предмети ${ui.by === "teacher" ? "за вчителями" : "за класами"}</label>
        <label class="chk"><input type="radio" name="dcShort" value="1" ${o.short ? "checked" : ""}> коротко: підсумок і лише предмети з утратами, змінами й примітками</label></fieldset>
        <label class="field" style="margin-bottom:10px"><span>Примітка там, де годин менше через календар (необов'язково)</span><input id="dcLag" maxlength="120" value="${esc(o.lag)}" placeholder="напр. матеріал ущільнено"></label>` : ""}${own && own.extra ? own.extra(o) : ""}
      <label class="field"><span>Назва закладу (угорі зліва)</span><input id="dcSchool" value="${esc(o.school)}"></label>
      <label class="chk" style="margin-top:10px"><input type="checkbox" id="dcApprove" ${o.approve ? "checked" : ""}> Гриф «ЗАТВЕРДЖУЮ» (угорі справа)</label>
      <div class="grid2" style="gap:10px" id="dcApr"><label class="field"><span>Посада</span><input id="dcDirPos" value="${esc(o.dirPos)}"></label><label class="field"><span>Ім'я та ПРІЗВИЩЕ</span><input id="dcDirName" value="${esc(o.dirName)}" placeholder="Яна СНЬОЗИК"></label></div>
      <label class="chk"><input type="checkbox" id="dcSeal" ${o.seal ? "checked" : ""}> Місце для печатки (М.П.)</label>
      <div class="grid2" style="gap:10px;margin-top:6px"><label class="field"><span>Підпис унизу: посада</span><input id="dcSignPos" value="${esc(o.signPos)}"></label><label class="field"><span>Ім'я та ПРІЗВИЩЕ</span><input id="dcSignName" value="${esc(o.signName)}"></label></div>
      ${own && own.extra2 ? own.extra2(o) : ""}${prog || own ? "" : `<label class="chk" style="margin-top:6px"><input type="checkbox" id="dcSig" ${o.sigCol ? "checked" : ""}> Колонка для підписів учителів</label>`}
      <p class="help" style="margin-top:8px">Налаштування запам'ятовуються на цьому комп'ютері. Дату й підписи ставлять від руки.</p>`,
    [{ label: "Скасувати" }, { label: "Завантажити Word", action: () => { out("word"); } }, { label: "Друкувати", cls: "primary", action: () => { out("print"); } }],
    (d) => { const t = () => { $("#dcApr", d).hidden = !$("#dcApprove", d).checked; }; $("#dcApprove", d).addEventListener("change", t); t(); if (own && own.bind) own.bind(d); });
    function out(how) {
      const v = (id) => $(id).value.trim();
      const s = Object.assign({}, o, { school: v("#dcSchool"), approve: $("#dcApprove").checked, dirPos: v("#dcDirPos") || "Директор", dirName: v("#dcDirName"), seal: $("#dcSeal").checked, signPos: v("#dcSignPos"), signName: v("#dcSignName"), sigCol: prog || own ? o.sigCol : $("#dcSig").checked, short: prog ? !!$('input[name="dcShort"]:checked').value : o.short, lag: prog ? v("#dcLag") : o.lag });
      if (own && own.read) own.read(s, v);
      store.set(K_DOC, JSON.stringify(s));
      const doc = own ? own.build(s) : prog ? Z.docProgram(ctx, progData(), Object.assign({}, s, { period: progName(), by: ui.by })) : kind === "day" ? dayDoc(s) : Z.docJournal(ctx, J, from, to, s);
      const name = own ? own.name : prog ? `Виконання програм ${progName()}`.replace("/", "-") : kind === "day" ? `Заміни уроків ${ui.date}` : `Журнал замін ${from} — ${to}`;
      if (how === "word") wordFile(name, doc);
      else setTimeout(() => printDoc(doc), 50);
    }
  }
  // «Заміни уроків» і рядки інших вкладок (чергування) над підписом
  function dayDoc(s) {
    const doc = Z.docDay(ctx, J, ui.date, s), i = doc.blocks.findIndex((b) => b.type === "sign");
    doc.blocks.splice(i < 0 ? doc.blocks.length : i, 0, ...hooks("share", ui.date).map((text) => ({ type: "p", text, size: 12, before: 4, after: 4 })));
    return doc;
  }
  const wordFile = (name, doc) => download(name + ".docx", window.ZaminyDocx.build(doc), "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
  function blocksHTML(blocks) {
    const lines = (a) => (a || []).filter(Boolean).map((l) => (typeof l === "string" ? `<div>${esc(l)}</div>` : `<div class="${l.bold ? "b" : ""}">${esc(l.text)}</div>`)).join("");
    return blocks.map((b) => {
      if (b.type === "head") return `<div class="zh"><div class="zh-l">${lines(b.left)}</div><div class="zh-r">${lines(b.right)}</div></div>`;
      if (b.type === "group") return `<div class="zk${b.cut ? " cut" : ""}">${blocksHTML(b.blocks)}</div>`;
      if (b.type === "sign") return `<div class="zs${b.keep ? " kn" : ""}"><span>${esc(b.role)}</span><span>____________</span><span>${esc(b.name)}</span></div>`;
      if (b.type === "table") {
        const sum = b.widths.reduce((a, w) => a + w, 0), al = b.align || [], heads = Array.isArray(b.head[0]) ? b.head : [b.head];
        const cell = (tag, c, a) => {
          const o = c && typeof c === "object" ? c : { t: c }, st = [a && a !== "left" ? `text-align:${a}` : "", o.sh ? `background:#${o.sh}` : ""].filter(Boolean).join(";");
          return `<${tag}${st ? ` style="${st}"` : ""}${o.cs > 1 ? ` colspan="${o.cs}"` : ""}${o.rs > 1 ? ` rowspan="${o.rs}"` : ""}>${esc(o.t).replace(/\n/g, "<br>")}</${tag}>`;
        };
        // рядки, зв'язані об'єднаною клітинкою, — в одному <tbody>: їх не розриває кінець сторінки
        const bodies = [];
        let tied = 0;
        for (const r of b.rows) { if (!tied) bodies.push([]); const rs = Math.max(1, ...r.map((c) => (c && c.rs) || 1)); bodies[bodies.length - 1].push(r); tied = Math.max(tied, rs) - 1; }
        const span = bodies.some((x) => x.length > 1), tail = new Set(b.tail ? b.rows.slice(-b.tail) : []), tr = (r, first) => { let k = first ? 0 : al.length - r.length; return `<tr${tail.has(r) ? ' class="kn"' : ""}>${r.map((c) => { const h = cell("td", c, al[k]); k += (c && c.cs) || 1; return h; }).join("")}</tr>`; };
        return `<table class="${[b.size && b.size < 11 ? "sm" : "", b.va === "center" ? "mid" : "", b.tail ? "kn" : ""].filter(Boolean).join(" ")}"${b.pad == null && (!b.size || b.size > 9) ? "" : ` style="--fs:${b.size}pt;--pad:${b.pad == null ? 1 : b.pad}mm"`}><colgroup>${b.widths.map((w) => `<col style="width:${((w / sum) * 100).toFixed(2)}%">`).join("")}</colgroup><thead>${heads.map((h) => `<tr>${h.map((c) => cell("th", c)).join("")}</tr>`).join("")}</thead>${span ? bodies.map((x) => `<tbody class="zk${tail.has(x[0]) ? " kn" : ""}">${x.map((r, i) => tr(r, i === 0)).join("")}</tbody>`).join("") : `<tbody>${b.rows.map((r) => tr(r, true)).join("")}</tbody>`}</table>`;
      }
      return `<p class="${[b.bold ? "b" : "", b.keep ? "kn" : ""].filter(Boolean).join(" ")}" style="text-align:${b.align === "both" ? "justify" : b.align || "left"};${b.size ? `font-size:${b.size}pt;` : ""}margin:${b.before || 0}pt 0 ${b.after || 0}pt">${esc(b.text)}</p>`;
    }).join("");
  }
  function printDoc(doc) {
    let st = $("#pageSize");
    if (!st) { st = document.createElement("style"); st.id = "pageSize"; document.head.appendChild(st); }
    st.textContent = `@media print { @page { size: A4 ${doc.landscape ? "landscape" : "portrait"}; margin: 12mm 10mm 12mm 18mm; } }`;
    $("#print").innerHTML = `<div class="zp">${blocksHTML(window.ZaminyDocx.ending(doc.blocks))}</div>`;
    try { window.print(); } catch (e) { toast("Друк недоступний у цьому вікні"); }
  }

  // ---------- текст для месенджера ----------
  // Готовий текст, який можна поправити, скопіювати чи надіслати вчителям. o: { title, text, help?, extra?: HTML над текстом, bind?: (вікно, поставити інший текст),
  //   day?: дата замін, done?: (як: "copy" чи "share") — текст скопійовано або передано }
  function textDialog(o) {
    const canShare = typeof navigator.share === "function", S = hooks("sender", o)[0] || {}, text = () => $("#shareTa").value, done = (how) => { if (o.done) o.done(how); };
    openDialog(o.title, `<p class="help" style="margin-bottom:8px">${o.help || (S.run ? "Для вчителів" : "Для групи вчителів у Viber чи Telegram")}: ${S.run ? `натисніть «${esc(S.label)}» або скопіюйте текст` : `скопіюйте текст${canShare ? " або натисніть «Поділитися»" : ""}`}. Його можна поправити перед надсиланням.</p>${o.extra || ""}<textarea id="shareTa" rows="12" aria-label="Текст">${esc(o.text)}</textarea>${S.note || ""}<p id="dlgMsg" class="small" role="status"></p>`,
      [{ label: "Закрити" }, ...(canShare ? [{ label: "Поділитися…", action: () => { navigator.share({ text: text() }).then(() => done("share"), () => {}); return false; } }] : []),
        { label: "Скопіювати", cls: S.run ? "" : "primary", action: () => { copyText(text()).then((ok) => { if (ok) done("copy"); }); return false; } }, ...(S.run ? [{ label: S.label, cls: "primary", action: () => { S.run(text()); return false; } }] : [])],
      (d) => { if (o.bind) o.bind(d, (t) => { $("#shareTa", d).value = t; }); if (S.bind) S.bind(d); });
  }

  // ---------- показ на сайті (необов'язково) ----------
  function siteDialog() {
    const on = J.settings.site;
    openDialog("Показ замін на сайті", `<p>Зараз — <b>${on ? "увімкнено" : "вимкнено"}</b>. ${on ? "Учні й батьки бачать заміни в розкладі класу на сайті." : "Журнал бачать лише адміністратори, на сайті замін немає."}</p>
      <p class="help" style="margin-top:8px">Якщо ввімкнути, у розкладі на сайті з'явиться блок «Заміни уроків» на сьогодні й наступні дні, а уроки з заміною буде підсвічено: клас, урок, предмет, хто замінює і замість кого, примітка. Причин відсутності й самого журналу там не буде. Зміна набуде сили після «Зберегти»; вимкнення прибирає заміни з сайту.</p>`,
    [{ label: "Скасувати" }, { label: on ? "Вимкнути показ на сайті" : "Увімкнути показ на сайті", cls: on ? "danger" : "primary", action: () => {
      change((j) => Object.assign({}, j, { settings: Object.assign({}, j.settings, { site: !on }) }), on ? "Показ на сайті вимкнено. Натисніть «Зберегти» — заміни зникнуть із сайту." : "Показ на сайті ввімкнено. Натисніть «Зберегти» — заміни з'являться на сайті.");
    } }]);
  }

  // ---------- відсутні ----------
  const lessonsMax = () => Math.max((T.bells || []).length, ...(T.classes || []).map((c) => Math.max(0, ...Object.values(c.days || {}).map((a) => (a || []).length))), 1);
  const REASONS = ["лікарняний", "відрядження", "курси підвищення кваліфікації", "відпустка", "за власний рахунок", "навчальна відпустка", "відпустка у зв'язку з вагітністю та пологами", "відпустка для догляду за дитиною до 3 років", "військова служба", "інше"];
  // прибрати заміни, яким уже не відповідає відсутність (лише цього вчителя й лише в днях, яких стосувалася зміна)
  function pruneAbsent(j, name, from, to) {
    j = Z.normalize(j);
    const items = j.items.filter((i) => {
      if (i.was !== name || i.d < from || i.d > to) return true;
      return Z.isAbsent(Z.absentOn(j, i.d), name, i.n);
    });
    return Object.assign({}, j, { items });
  }
  function absenceDialog(id, preset) {
    const a = id ? J.absences.find((x) => x.id === id) : null;
    const v = a || Object.assign({ t: "", from: ui.date, to: ui.date, why: "" }, preset);
    const more = TABS.flatMap((t) => (t.people ? t.people() : [])).filter((n) => !ctx.people.has(n)).map((name) => ({ name })); // працівники, яких додано лише в табелі
    const people = [...ctx.people.values()].filter((p) => !p.left || p.name === v.t).concat(more).sort((x, y) => x.name.localeCompare(y.name, "uk"));
    const opt = (p) => `<option value="${esc(p.name)}" ${p.name === v.t ? "selected" : ""}>${esc(p.name)}</option>`;
    const maxN = lessonsMax();
    const nOpts = (sel) => Array.from({ length: maxN }, (_, i) => `<option value="${i + 1}" ${i + 1 === sel ? "selected" : ""}>${i + 1}${T.bells && T.bells[i] ? ` (${esc(T.bells[i][0])})` : ""}</option>`).join("");
    const part = !!(v.n1 || v.n2);
    const teach = people.filter((p) => p.teaches), other = people.filter((p) => !p.teaches);
    const B = window.Tabel, auto = (why) => { const g = B.guessCode(why), i = B.codeInfo(g.c); return `автоматично: ${g.c} — ${i.t}`; };
    openDialog(a ? "Змінити відсутність" : preset ? "Відсутність" : "Відсутній вчитель", `
      <label class="field"><span>Хто відсутній</span><select id="absT"><option value="">— оберіть —</option><optgroup label="Вчителі">${teach.map(opt).join("")}</optgroup>${other.length ? `<optgroup label="Інші працівники">${other.map(opt).join("")}</optgroup>` : ""}</select></label>
      <div class="grid2" style="gap:10px;margin-top:10px"><label class="field"><span>З дати</span><input type="date" id="absFrom" value="${esc(v.from)}"></label><label class="field"><span>По дату включно</span><input type="date" id="absTo" value="${esc(v.to)}"></label></div>
      <label class="field" style="margin-top:10px"><span>Причина (необов'язково)</span><input id="absWhy" list="absWhyList" maxlength="100" value="${esc(v.why || "")}" placeholder="лікарняний, курси, відрядження…" autocomplete="off"></label>
      <datalist id="absWhyList">${REASONS.map((r) => `<option value="${esc(r)}">`).join("")}</datalist>
      <label class="chk" style="margin-top:8px"><input type="checkbox" id="absPart" ${part ? "checked" : ""}> Лише частину дня (наприклад, з 4-го уроку)</label>
      <div class="grid2" style="gap:10px" id="absLs" ${part ? "" : "hidden"}><label class="field"><span>З уроку</span><select id="absN1">${nOpts(v.n1 || 1)}</select></label><label class="field"><span>До уроку включно</span><select id="absN2">${nOpts(v.n2 || maxN)}</select></label></div>
      ${B ? `<label class="field" style="margin-top:10px"><span>Позначка в табелі</span><select id="absCode"><option value="">${esc(auto(v.why))}</option>${B.CODES.filter((c) => !/^РВ?$/.test(c.c)).map((c) => `<option value="${c.c}" ${c.c === v.code ? "selected" : ""}>${c.c} — ${esc(c.t)}</option>`).join("")}</select></label>` : ""}
      <p class="small" id="absInfo" style="margin-top:10px"></p>
      <p class="help" style="margin-top:6px">Причину видно лише в журналі (він зашифрований) і в документах для друку.</p>
      <p id="dlgMsg" class="small" role="status"></p>`,
    [{ label: "Скасувати" }, { label: a ? "Зберегти" : "Додати", cls: "primary", action: () => submit() }],
    (d) => {
      const upd = () => { $("#absLs", d).hidden = !$("#absPart", d).checked; info(); };
      $$("select, input", $(".db", d)).forEach((x) => x.addEventListener("change", upd));
      if (B) $("#absWhy", d).addEventListener("input", () => { $("#absCode", d).options[0].textContent = auto($("#absWhy", d).value); });
      $("#absFrom", d).addEventListener("change", () => { const f = $("#absFrom", d), t = $("#absTo", d); if (!t.value || t.value < f.value) t.value = f.value; info(); });
      info();
      if (!a) $(preset ? "#absWhy" : "#absT", d).focus();
    });
    function read() {
      const part2 = $("#absPart").checked;
      return { t: $("#absT").value, from: $("#absFrom").value, to: $("#absTo").value || $("#absFrom").value, why: $("#absWhy").value.trim(), code: B ? $("#absCode").value : "", n1: part2 ? +$("#absN1").value : 0, n2: part2 ? +$("#absN2").value : 0 };
    }
    function info() {
      const r = read(), el = $("#absInfo");
      if (!el) return;
      if (!r.t || !r.from || r.to < r.from) { el.textContent = ""; return; }
      let days = 0, n = 0;
      for (let d = r.from, k = 0; d <= r.to && k < 1200; d = Z.addDays(d, 1), k++) {
        if (!Z.isSchoolDay(T, d)) continue;
        days++;
        n += (Z.dayPlan(T, d).byT.get(r.t) || []).filter((x) => x.n >= (r.n1 || 1) && x.n <= (r.n2 || 99)).length;
      }
      el.textContent = days ? `Навчальних днів: ${days}, уроків за розкладом: ${n}.` : "У ці дні навчання немає (вихідні або канікули).";
    }
    function submit() {
      const r = read();
      if (!r.t) { dlgMsg("Оберіть, хто відсутній."); return false; }
      if (!r.from) { dlgMsg("Вкажіть дату."); return false; }
      if (r.to < r.from) { dlgMsg("Дата «по» не може бути раніше за «з»."); return false; }
      if (Z.addDays(r.from, 1100) < r.to) { dlgMsg("Задовгий проміжок: щонайбільше три роки."); return false; }
      if (r.n1 && r.n2 < r.n1) { dlgMsg("Останній урок не може бути раніше за перший."); return false; }
      const rec = { id: a ? a.id : Z.newId(), t: r.t, from: r.from, to: r.to };
      if (r.why) rec.why = r.why;
      if (r.code && r.code !== B.guessCode(r.why).c) rec.code = r.code;
      if (r.n1 > 1) rec.n1 = r.n1;
      if (r.n2 && r.n2 < maxN) rec.n2 = r.n2;
      const from = a ? (a.from < rec.from ? a.from : rec.from) : rec.from, to = a ? (a.to > rec.to ? a.to : rec.to) : rec.to;
      change((j) => {
        let n = Object.assign({}, j, { absences: [...j.absences.filter((x) => x.id !== rec.id), rec] });
        if (a) n = pruneAbsent(n, a.t, from, to);
        if (a && a.t !== rec.t) n = pruneAbsent(n, rec.t, from, to);
        return n;
      }, a ? "Відсутність змінено" : `Додано: ${short(rec.t)}, ${rangeText(rec)}`);
      if (ui.view === "day" && !(ui.date >= rec.from && ui.date <= rec.to)) { ui.date = Z.isSchoolDay(T, rec.from) ? rec.from : Z.nextSchoolDay(T, rec.from, 1) || rec.from; render(); }
      return true;
    }
  }
  async function delAbsence(id) {
    const a = J.absences.find((x) => x.id === id);
    if (!a) return;
    const j2 = pruneAbsent(Object.assign({}, J, { absences: J.absences.filter((x) => x.id !== id) }), a.t, a.from, a.to);
    const lost = J.items.length - j2.items.length;
    if (lost && !(await ask("Прибрати відсутність?", `${esc(a.t)}, ${esc(rangeText(a))}. Разом із нею буде прибрано призначені заміни: ${lost}. Це можна скасувати кнопкою «Скасувати» вгорі.`, "Прибрати", "danger"))) return;
    change(() => j2, `Відсутність прибрано${lost ? `, замін прибрано: ${lost}` : ""}`);
  }

  // ---------- призначення ----------
  function rowByKey(key) {
    const plan = Z.dayPlan(T, ui.date), rows = Z.rowsFor(ctx, J, ui.date, plan);
    return { row: rows.find((r) => r.key === key), rows };
  }
  function onPick(key, value) {
    const { row, rows } = rowByKey(key);
    if (!row) return;
    const old = row.item || {};
    const joint = [];
    change((j) => {
      if (!value) return Z.setItem(j, Z.makeItem(row, { t: "" }));
      if (value === "__x") return Z.setItem(j, Z.makeItem(row, { x: 1, note: old.note }));
      let n = Z.setItem(j, Z.makeItem(row, { t: value, note: old.note, r: old.r, s: old.t === value ? old.s : "" }));
      // спільний урок кількох класів: та сама людина й на інші класи, якщо там ще нікого не призначено
      for (const k of row.joint) { const jr = rows.find((r) => r.key === k); if (jr && !jr.item) { n = Z.setItem(n, Z.makeItem(jr, { t: value })); joint.push(jr.cn); } }
      return n;
    });
    if (joint.length) toast(`${short(value)} — і в ${joint.join(", ")} (спільний урок)`, 4500);
  }
  function onItemField(key, field, value) {
    const { row } = rowByKey(key);
    if (!row || !row.item) return;
    change((j) => Z.setItem(j, Object.assign({}, row.item, { [field]: value.trim() })));
  }
  function auto() {
    const r = Z.autoAssign(ctx, J, ui.date);
    if (!r.added) { toast("Для решти уроків вільних вчителів немає. Виберіть вручну або «Урок не проводиться»", 5000); return; }
    change(() => r.journal, `Підібрано замін: ${r.added}. Перевірте й за потреби змініть.`);
  }

  // ---------- збереження ----------
  // Записати журнал у базу чи в репозиторій. Колега тим часом теж зберіг — об'єднуємо (ваші зміни — ваші, решта — його) → true.
  // Записи йдуть по черзі; збереженим вважається те, що було на початку запису: пізніші правки лишаються незбереженими.
  let queue = Promise.resolve();
  const commit = () => (queue = queue.catch(() => {}).then(async () => {
    const [load, put] = inBase ? [DOC.load, DOC.save] : [VS.loadJournal, VS.saveJournal];
    let mine = Z.normalize(J), saved, merged = false;
    try { saved = await put(mine, base.sha); }
    catch (e) {
      if (e.code !== "conflict") throw e;
      const cur = await load(), theirs = Z.normalize(cur.data);
      J = Z.merge3(base.data, J, theirs);
      base = { sha: cur.sha, saved: cur.saved, by: cur.by, data: theirs };
      mine = Z.normalize(J);
      saved = await put(mine, base.sha);
      merged = true;
    }
    base = { sha: saved.sha, saved: saved.saved, by: saved.by, data: mine };
    saveDraft();
    return merged;
  }));
  // o.quiet — не пропонувати надіслати заміни вчителям. → чи все збережено
  async function save(o) {
    if (busy || state !== "ready") return false;
    const dirty = isDirty();
    if (!dirty && !sitePending()) return true;
    if (dirty && !(await ensureOpen())) return false;
    busy = true;
    renderHeader();
    busyDialog("Збереження журналу замін…");
    let merged = false, ok = false;
    try {
      if (dirty) merged = await commit();
      // сайт: лише якщо показ увімкнено (а після вимкнення — прибрати те, що там лишилося)
      for (let attempt = 0; ; attempt++) {
        live = await VS.siteJson(PUBLIC);
        if (!sitePending()) break;
        const pub = Object.assign({ updated: new Date().toISOString() }, J.settings.site ? Z.publicData(J, Z.todayKyiv()) : { items: [] });
        try { const r = await VS.putSiteJson(PUBLIC, pub, live.sha, J.settings.site ? "Заміни уроків на сайті" : "Заміни уроків: прибрано з сайту"); live = { sha: r.sha, json: pub }; break; }
        catch (e) { if (e.code !== "conflict" || attempt >= 2) throw e; }
      }
      endBusy();
      toast(merged ? "Збережено. Колега тим часом теж змінював журнал — зміни об'єднано." : J.settings.site ? "Збережено. На сайті заміни з'являться за 1–2 хвилини." : "Журнал замін збережено.", 5000);
      ok = true;
    } catch (e) { endBusy(); fail(e); }
    busy = false;
    render();
    if (ok && !(o && o.quiet)) hooks("saved");
    return ok;
  }

  function moreMenu(anchor) {
    if (state !== "ready") return;
    openMenu(anchor, [
      { label: `Показ замін на сайті: ${J.settings.site ? "увімкнено" : "вимкнено"}…`, action: siteDialog },
      ...hooks("menu").flat(),
      { label: "База даних", action: () => BU.open() },
      { label: "Оновити розклад із сайту", action: () => start() },
    ]);
  }

  // ---------- події ----------
  // ---------- скорочені уроки одним перемикачем: запис у data/rozklad.json → сайт і календарі класів ----------
  const ROZKLAD = "data/rozklad.json";
  function shortDialog() {
    const d = ui.date, cur = Z.shortDay(T, d), B = Z.shortBells(T);
    const list = B.map((b, i) => `${i + 1}) ${b[0]}–${b[1]}`).join(" · ");
    openDialog(cur ? "Прибрати скорочені уроки?" : "Скорочені уроки", `<p><b>${esc(cap(Z.dateLong(d, true)))}</b></p>
      ${cur ? `<p style="margin-top:6px">Цей день позначено як день зі скороченими уроками. Якщо прибрати позначку, на сайті знову будуть звичайні дзвінки.</p>`
        : `<p style="margin-top:6px">Цього дня на сайті, у календарях класів і в документі «Заміни на день» зміниться лише час дзвінків. Про те, що уроки скорочені, ніде не написано.</p>`}
      <p class="small muted" style="margin-top:10px">Скорочені дзвінки: ${esc(list || "не задано")}. Змінити їх можна в адмін-панелі: «Розклад уроків» → «Скорочені уроки — дзвінки».</p>
      <p class="help" style="margin-top:6px">Записується одразу, окремо від «Зберегти». Сайт оновиться за 1–2 хвилини. Дні наперед можна позначити й в адмін-панелі: «Розклад уроків» → «Дні зі скороченими уроками».</p>
      <p id="dlgMsg" class="small" role="status"></p>`,
    [{ label: "Скасувати" }, { label: cur ? "Прибрати скорочені уроки" : "Позначити скорочені уроки", cls: cur ? "danger" : "primary", action: () => { setShort(d, !cur); return false; } }]);
  }
  async function setShort(d, on) {
    const item = { date: d };
    dlgMsg("Записую на сайт…", true);
    try {
      for (let attempt = 0; ; attempt++) {
        const rz = await VS.siteJson(ROZKLAD);
        if (!rz.json) throw new Error("На сайті не знайдено файл розкладу data/rozklad.json.");
        const list = (Array.isArray(rz.json.shortDays) ? rz.json.shortDays : []).filter((x) => x && String(x.date || "").slice(0, 10) !== d);
        if (on) list.push(item);
        list.sort((a, b) => String(a.date).localeCompare(String(b.date)));
        try { await VS.putSiteJson(ROZKLAD, Object.assign({}, rz.json, { shortDays: list }), rz.sha, `Дзвінки на ${d}`); break; }
        catch (e) { if (e.code !== "conflict" || attempt >= 2) throw e; }
      }
      T.shortDays = (T.shortDays || []).filter((x) => x.date !== d).concat(on ? [item] : []);
      closeDialog();
      toast(on ? "Позначено: скорочені уроки. Сайт оновиться за 1–2 хвилини." : "Скорочені уроки прибрано. Сайт оновиться за 1–2 хвилини.", 5000);
      render();
    } catch (e) {
      dlgMsg((e && e.message) || String(e));
      if (e && e.code === "auth") fail(e);
    }
  }

  main.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]");
    if (!b || b.tagName === "SELECT" || b.tagName === "INPUT") return;
    const act = b.dataset.act, own = handler("click", act);
    if (own) { own(b, e); return; }
    switch (act) {
      case "retry": start(); break;
      case "unlock": if (inBase) BU.open(); else openJournal(); break;
      case "base": BU.open(); break;
      case "move": move(); break;
      case "move-skip": moveSkip(); break;
      case "view": openView(b.dataset.view); render(); window.scrollTo(0, 0); break;
      case "term": ui.term = b.dataset.term === "year" ? "year" : +b.dataset.term; openProg(); render(); break;
      case "whole": ui.whole = b.dataset.key === "1"; render(); break;
      case "prog-by": ui.by = b.dataset.by; render(); break;
      case "prog-open": { const k = b.dataset.key; if (ui.pf !== "all") break; if (ui.open.has(k)) ui.open.delete(k); else ui.open.add(k); render(); break; }
      case "prog-all": { const R = progData(), ids = (ui.by === "teacher" ? R.teachers : R.classes).map((g) => ui.by + g.id), all = ids.every((k) => ui.open.has(k)); ids.forEach((k) => (all ? ui.open.delete(k) : ui.open.add(k))); render(); break; }
      case "prog-doc": docDialog("prog"); break;
      case "prog-check": checkDialog(); break;
      case "prog-csv": csvProgram(); break;
      case "prog-stale": { const old = progData().stale.map((x) => x.key); setProg((p) => { for (const k of old) delete p.fix[k]; }, "Старі виправлення прибрано"); break; }
      case "journal-month": ui.mode = "month"; openView("journal"); render(); window.scrollTo(0, 0); break;
      case "mode": ui.mode = b.dataset.mode; if (ui.mode === "range" && !ui.from) [ui.from, ui.to] = Z.monthRange(ui.month); render(); break;
      case "prev": case "next": { const d = Z.nextSchoolDay(T, ui.date, act === "prev" ? -1 : 1); if (d) { ui.date = d; render(); } break; }
      case "goto": ui.date = b.dataset.date; render(); break;
      case "month-prev": case "month-next": { const [y, m] = ui.month.split("-").map(Number), k = y * 12 + m - 1 + (act === "month-prev" ? -1 : 1); ui.month = `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, "0")}`; render(); break; }
      case "add-abs": absenceDialog(null); break;
      case "edit-abs": absenceDialog(b.dataset.id); break;
      case "del-abs": delAbsence(b.dataset.id); break;
      case "auto": auto(); break;
      case "free": ui.freeN = +b.dataset.n; render(); break;
      case "rm-item": change((j) => Object.assign({}, j, { items: j.items.filter((i) => Z.keyOf(i) !== b.dataset.key) }), "Заміну прибрано"); break;
      case "save": save(); break;
      case "site": siteDialog(); break;
      case "short": shortDialog(); break;
      case "doc-day": docDialog("day"); break;
      case "doc-journal": docDialog("journal"); break;
      case "csv": csvJournal(); break;
    }
  });
  main.addEventListener("change", (e) => {
    const t = e.target;
    if (t.id === "date") { if (/^\d{4}-\d{2}-\d{2}$/.test(t.value)) { ui.date = t.value; ui.freeN = 0; render(); } return; }
    if (t.id === "jFrom" || t.id === "jTo") { if (/^\d{4}-\d{2}-\d{2}$/.test(t.value)) { ui[t.id === "jFrom" ? "from" : "to"] = t.value; render(); } return; }
    if (t.id === "progWeeks") { const n = Math.round(+t.value), w = progData().weeks; setProg((p) => { if (n > 0 && n <= 45 && n !== w) p.weeks = n; else delete p.weeks; }); t.value = t.defaultValue; return; }
    const act = t.dataset && t.dataset.act, own = handler("change", act);
    if (own) own(t, e);
    else if (act === "held") onHeld(t);
    else if (act === "pnote") setFix(t.dataset.key, { note: t.value.trim() });
    else if (act === "prog-filter") { ui.pf = t.value; render(); }
    else if (act === "tt") setProg((p) => { (p.tt = p.tt || {})[t.dataset.key] = t.checked ? 1 : 0; });
    else if (act === "pick") onPick(t.dataset.key, t.value);
    else if (act === "subj") onItemField(t.dataset.key, "s", t.value);
    else if (act === "note") onItemField(t.dataset.key, "note", t.value);
  });
  // Звіт заповнюють підряд: Enter і стрілки — «Проведено» наступного (попереднього) рядка; клацнули в число — воно виділене, можна одразу вводити нове
  main.addEventListener("keydown", (e) => { if (tab() && tab().keydown) tab().keydown(e); });
  main.addEventListener("keydown", (e) => {
    const tr = e.target.closest("table.prog tr"), by = { Enter: 1, ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!tr || !by || e.target.nodeName !== "INPUT") return;
    e.preventDefault();
    const list = $$("input.held", main), to = list[list.indexOf($("input.held", tr)) + by];
    if (to) { to.focus(); to.select(); } else if (e.key === "Enter") e.target.blur();
  });
  let fresh = null;
  main.addEventListener("pointerdown", (e) => { fresh = e.target.matches("input.held, input.numin") && e.target !== document.activeElement ? e.target : null; });
  document.addEventListener("click", () => { if (fresh && fresh === document.activeElement) fresh.select(); fresh = null; });
  main.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.dataset && e.target.dataset.act === "note") e.target.blur(); });
  // розкривні панелі: стан запам'ятовується вже під час натискання (подія toggle приходить пізніше, і панель могла б закритися)
  const keepOpen = (d, open) => { if (d && d.classList && d.classList.contains("daygrid")) ui[d.dataset.keep || "grid"] = open; };
  main.addEventListener("click", (e) => { const s = e.target.closest("summary"); if (s) keepOpen(s.parentNode, !s.parentNode.open); });
  main.addEventListener("toggle", (e) => keepOpen(e.target, e.target.open), true);
  $("#undo").addEventListener("click", undo);
  $("#redo").addEventListener("click", redo);
  $("#more").addEventListener("click", (e) => moreMenu(e.currentTarget));
  $("#save").addEventListener("click", save);
  document.addEventListener("keydown", (e) => {
    if (!(e.ctrlKey || e.metaKey) || dlg.open) return;
    const k = e.key.toLowerCase();
    if (k === "s") { e.preventDefault(); if (main.contains(document.activeElement)) document.activeElement.blur(); save(); return; } // спершу взяти щойно введене
    if (/^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || "")) return;
    if (k === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
    else if ((k === "z" && e.shiftKey) || k === "y") { e.preventDefault(); redo(); }
  });
  window.addEventListener("beforeunload", (e) => { if (isDirty()) { e.preventDefault(); e.returnValue = ""; } });

  const A = { Z, VS, ui, main, store, SITE, $, $$, esc, cap, uniq, plural, short, toast, openDialog, closeDialog, dlgMsg, onClosed, ask, openMenu, download, copyText, when, fail, change, render, docDialog, textDialog, docSettings, signName, printDoc, wordFile, absenceDialog, terms, loadHist, timetableOn, openView, stepHead, save, quiet, isDirty, busyDialog, endBusy,
    extra: (d) => hooks("share", d).join("\n\n"), // рядки інших вкладок у текст для вчителів
    get T() { return T; }, get ctx() { return ctx; }, get staff() { return staff; }, get J() { return J; } };
  TABS = (window.ZaminyTabs || []).map((f) => f(A));
  start();
})();
