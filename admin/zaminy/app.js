/*
 * Журнал замін — робочий інструмент завуча (сторінка /admin/zaminy/).
 * Розклад — той, що опублікований на сайті (schedule.json у main); підбір замін — Zaminy (zaminy.js);
 * журнал — у репозиторії, зашифрований паролем варіантів розкладу (PlannerVariants, ../planner/variants.js);
 * документи для друку й Word (docx.js) — з грифом «ЗАТВЕРДЖУЮ», місцем для печатки й підписом.
 * На сайт (zaminy.json у main) — лише якщо показ увімкнено (типово вимкнено).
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

  let T = null, ctx = null, staff = null;
  let J = Z.empty();                                              // робоча копія журналу
  let base = { sha: null, saved: "", by: "", data: Z.empty() };   // версія з репозиторію, від якої правимо
  let live = { sha: null, json: null };                           // zaminy.json на сайті
  let state = "loading", busy = false;
  const undoS = [], redoS = [];
  const ui = { view: "day", date: "", month: "", mode: "month", from: "", to: "", grid: false, freeN: 0 };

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
    try { await navigator.clipboard.writeText(text); toast("Скопійовано в буфер обміну"); }
    catch (e) { toast("Не вдалося скопіювати — виділіть текст і натисніть Ctrl+C"); }
  }
  function fail(e) {
    if (e && e.code) console.warn(e.message); else console.error(e);
    const m = (e && e.message) || String(e);
    if (e && e.code === "auth") openDialog("Потрібно увійти знову", `<p>${esc(m)}</p>`, [{ label: "Відкрити адмін-панель", action: () => { window.open("../", "_blank", "noopener"); } }, { label: "Гаразд", cls: "primary" }]);
    else toast(m, 6000);
  }
  function when(iso) {
    if (!iso) return "";
    const d = new Date(iso), today = Z.todayKyiv(), day = Z.todayKyiv(d);
    const t = d.toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Kyiv" });
    return day === today ? `сьогодні о ${t}` : day === Z.addDays(today, -1) ? `учора о ${t}` : `${Z.dateShort(day)} о ${t}`;
  }

  // ---------- завантаження ----------
  async function start() {
    state = "loading";
    renderHeader();
    main.innerHTML = `<p class="loading">Завантаження розкладу…</p>`;
    let res;
    try { res = await Promise.all(["schedule.json", "staff.json", "classes.json", PUBLIC].map((p) => VS.siteJson(p)).concat([VS.siteJson("clubs.json").catch(() => ({ json: null }))])); }
    catch (e) { showFail(e); return; }
    const [sch, st, cl, pub, cj] = res;
    if (!sch.json || !(sch.json.classes || []).length) {
      main.innerHTML = `<section class="panel gate"><h2>На сайті ще немає розкладу уроків</h2><p class="help">Заміни підбираються за розкладом, опублікованим на сайті. Спершу внесіть розклад: адмін-панель → «Розклад уроків» або <a href="../planner/">Планувальник розкладу</a>.</p></section>`;
      return;
    }
    T = sch.json; staff = st.json; live = pub;
    // гуртки й ГПД: хто їх веде в час уроку, того не пропонуємо на заміну
    let acts = [];
    try { if (window.Clubs && cj.json) acts = window.Clubs.activities(window.Clubs.normalize(cj.json), window.Clubs.busyOf(T)); } catch (e) { console.warn(e); }
    ctx = Z.prepare(T, st.json, cl.json, { acts });
    if (!ui.date) ui.date = Z.defaultDate(T);
    if (!ui.month) ui.month = ui.date.slice(0, 7);
    if (!ui.from) [ui.from, ui.to] = Z.monthRange(ui.month);
    await openJournal();
  }
  function showFail(e) {
    state = "error";
    renderHeader();
    main.innerHTML = `<section class="panel gate"><h2>Не вдалося завантажити дані</h2><p class="help">${esc((e && e.message) || e)}</p><div class="row"><button class="btn primary" type="button" data-act="retry">Спробувати ще раз</button></div></section>`;
    if (e && e.code === "auth") fail(e);
  }
  async function openJournal() {
    let st;
    try { st = await VS.status(); } catch (e) { showFail(e); return; }
    if (st === "new") { base = { sha: null, saved: "", by: "", data: Z.empty() }; ready(); return; }
    if (st === "locked" && !(await passwordDialog("unlock"))) { state = "locked"; render(); return; }
    main.innerHTML = `<p class="loading">Відкриття журналу замін…</p>`;
    try {
      const j = await VS.loadJournal();
      base = { sha: j.sha, saved: j.saved, by: j.by, data: Z.normalize(j.data) };
    } catch (e) {
      showFail(e.code === "oldkey" ? new Error("Журнал замін зашифровано іншим паролем, ніж теперішній, — його не вдалося відкрити.") : e);
      return;
    }
    ready();
  }
  function ready() { state = "ready"; restoreDraft(); render(); }

  // неопубліковані зміни — у цьому браузері
  const same = (a, b) => JSON.stringify(Z.normalize(a)) === JSON.stringify(Z.normalize(b));
  function restoreDraft() {
    J = Z.normalize(base.data);
    let d = null;
    try { d = JSON.parse(store.get(K_DRAFT) || "null"); } catch (e) { d = null; }
    if (!d || !d.data) return;
    const mine = Z.normalize(d.data), from = Z.normalize(d.base);
    if (same(mine, from)) { store.del(K_DRAFT); return; }
    if (d.baseSha === base.sha) { J = mine; toast("Відновлено незбережені зміни, зроблені на цьому комп'ютері", 5000); }
    else { J = Z.merge3(from, mine, base.data); toast("Ваші незбережені зміни об'єднано з новішою версією журналу", 6000); }
    saveDraft();
  }
  function saveDraft() {
    if (same(J, base.data)) store.del(K_DRAFT);
    else store.set(K_DRAFT, JSON.stringify({ baseSha: base.sha, base: base.data, data: J, at: new Date().toISOString() }));
  }
  const isDirty = () => state === "ready" && !same(J, base.data);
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
  function undo() { if (!undoS.length || busy || state !== "ready") return; redoS.push(JSON.stringify(J)); J = Z.normalize(JSON.parse(undoS.pop())); saveDraft(); render(); toast("Скасовано"); }
  function redo() { if (!redoS.length || busy || state !== "ready") return; undoS.push(JSON.stringify(J)); J = Z.normalize(JSON.parse(redoS.pop())); saveDraft(); render(); toast("Повторено"); }

  // ---------- пароль ----------
  // true — журнал можна читати й зберігати
  function passwordDialog(mode) {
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
            : `<p>Журнал замін зашифровано спільним паролем — тим самим, що й варіанти розкладу в планувальнику.</p>`) +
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
  function render() {
    renderHeader();
    if (state === "locked") {
      main.innerHTML = `<section class="panel gate"><h2>Журнал замін зашифровано</h2><p class="help">Щоб працювати з журналом, введіть спільний пароль — той самий, що для варіантів розкладу в планувальнику.</p><div class="row"><button class="btn primary" type="button" data-act="unlock">Ввести пароль</button></div></section>`;
      return;
    }
    if (state !== "ready") return;
    // фокус і прокрутка лишаються на місці після перемальовування
    const a = document.activeElement, focus = a && main.contains(a) && a.dataset ? { act: a.dataset.act, key: a.dataset.key, id: a.id } : null;
    const y = window.scrollY;
    main.innerHTML = topBar() + (ui.view === "journal" ? journalView() : dayView());
    window.scrollTo(0, y);
    if (focus) {
      const el = focus.id ? $("#" + CSS.escape(focus.id), main) : focus.act ? $(`[data-act="${focus.act}"]${focus.key ? `[data-key="${CSS.escape(focus.key)}"]` : ""}`, main) : null;
      if (el) el.focus({ preventScroll: true });
    }
  }

  function topBar() {
    const seg = `<div class="seg" role="group" aria-label="Розділ"><button type="button" data-act="view" data-view="day" aria-pressed="${ui.view === "day"}">Заміни на день</button><button type="button" data-act="view" data-view="journal" aria-pressed="${ui.view === "journal"}">Облік за місяць</button></div>`;
    if (ui.view === "journal") {
      const per = ui.mode === "month"
        ? `<div class="monthpick"><button class="btn icon" type="button" data-act="month-prev" aria-label="Попередній місяць">‹</button><b>${esc(cap(Z.monthName(ui.month)))}</b><button class="btn icon" type="button" data-act="month-next" aria-label="Наступний місяць">›</button></div>`
        : `<div class="datepick"><label class="small muted" for="jFrom">з</label><input type="date" id="jFrom" value="${ui.from}"><label class="small muted" for="jTo">по</label><input type="date" id="jTo" value="${ui.to}"></div>`;
      return `<section class="panel daybar"><div class="row">${seg}<div class="seg" role="group" aria-label="Період"><button type="button" data-act="mode" data-mode="month" aria-pressed="${ui.mode === "month"}">Місяць</button><button type="button" data-act="mode" data-mode="range" aria-pressed="${ui.mode === "range"}">Інший період</button></div>${per}</div></section>`;
    }
    const d = ui.date, school = Z.isSchoolDay(T, d), v = Z.variantOf(T, d), today = Z.todayKyiv();
    const rel = d === today ? "сьогодні" : d === Z.addDays(today, 1) ? "завтра" : d === Z.addDays(today, -1) ? "учора" : "";
    return `<section class="panel daybar"><div class="row">${seg}
      <div class="datepick"><button class="btn icon" type="button" data-act="prev" title="Попередній навчальний день" aria-label="Попередній навчальний день">‹</button><input type="date" id="date" value="${d}" aria-label="Дата"><button class="btn icon" type="button" data-act="next" title="Наступний навчальний день" aria-label="Наступний навчальний день">›</button></div>
      <div class="dinfo"><b>${esc(cap(Z.dateLong(d)))}</b>${rel ? ` <span class="tag blue">${rel}</span>` : ""}${school && v && Z.hasVariants(T) ? ` <span class="muted" title="Уроки, що чергуються через тиждень">· тиждень за варіантом ${v}</span>` : ""}${!school ? ` <span class="tag red">${esc(Z.holidayName(T, d) || "уроків немає")}</span>` : ""}</div>
      ${d !== today && Z.isSchoolDay(T, today) ? `<button class="btn small ghost" type="button" data-act="goto" data-date="${today}">Сьогодні</button>` : ""}
      ${school ? `<button class="btn small${Z.shortDay(T, d) ? " on" : ""}" type="button" data-act="short" aria-pressed="${!!Z.shortDay(T, d)}" title="Скорочені уроки цього дня: на сайті будуть скорочені дзвінки й попередження">⏱ ${Z.shortDay(T, d) ? "Уроки скорочені" : "Скорочені уроки…"}</button>` : ""}
    </div></section>`;
  }

  // День — три кроки: хто відсутній → хто замінить → зберегти й роздрукувати
  function dayView() {
    const d = ui.date;
    if (!Z.isSchoolDay(T, d)) {
      const nx = Z.nextSchoolDay(T, d, 1);
      return `<section class="panel"><p>${esc(Z.holidayName(T, d) || "Цього дня уроків немає")}: уроків за розкладом немає.${nx ? ` <button class="btn small" type="button" data-act="goto" data-date="${nx}">Найближчий навчальний день: ${esc(Z.dateLong(nx))}</button>` : ""}</p></section>${absencesPanel(d, null)}${isDirty() || sitePending() ? savePanel([], [], 0) : ""}`;
    }
    const plan = Z.dayPlan(T, d), rows = Z.rowsFor(ctx, J, d, plan), issues = Z.check(ctx, J, d, plan, rows);
    return `<div class="cols"><div>${absencesPanel(d, plan)}${rowsPanel(d, plan, rows)}${savePanel(rows, issues, 3)}${dayGridPanel(plan, rows)}</div><aside>${freePanel(d, plan, rows)}${monthMini(d)}</aside></div>`;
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
      <p class="state ${state[0]}"><i></i>${state[1]}</p>
      <div class="row"><button class="btn primary" type="button" data-act="save" ${busy || (!dirty && !pend) ? "disabled" : ""}>Зберегти</button>
        <button class="btn" type="button" data-act="doc-day" ${rows.length ? "" : "disabled"} title="Документ «Заміни уроків» на цей день: надрукувати або завантажити Word">Друк і Word…</button>
        <button class="btn" type="button" data-act="share" ${rows.some((r) => r.item) ? "" : "disabled"} title="Готовий список замін для групи вчителів у Viber чи Telegram">Текст для вчителів…</button></div>
      <p class="help small" style="margin:12px 0 0">Журнал бачать лише ті, хто знає спільний пароль. ${VS.isOpen() ? "" : "Під час першого збереження програма попросить придумати його. "}На сайті заміни <b>${J.settings.site ? "показуються" : "не показуються"}</b>. <button class="lnk" type="button" data-act="site">Змінити</button></p></section>`;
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
    return { school: (($(".adm .brand span") || {}).textContent || "").trim(), approve: true, dirPos: "Директор", dirName: signName(dir), seal: true, signPos: depPos, signName: signName(dep), sigCol: true };
  }
  function docSettings() { let s = null; try { s = JSON.parse(store.get(K_DOC) || "null"); } catch (e) { s = null; } return Object.assign(docDefaults(), s || {}); }
  function docDialog(kind) {
    const o = docSettings();
    const [from, to] = period();
    const what = kind === "day" ? `заміни на ${Z.dateLong(ui.date, true)}` : `журнал ${Z.periodName(from, to)}`;
    openDialog("Друк і Word", `<p class="help" style="margin-bottom:10px">Документ: <b>${esc(what)}</b>. Його можна надрукувати або завантажити як документ Word, щоб за потреби поправити.</p>
      <label class="field"><span>Назва закладу (угорі зліва)</span><input id="dcSchool" value="${esc(o.school)}"></label>
      <label class="chk" style="margin-top:10px"><input type="checkbox" id="dcApprove" ${o.approve ? "checked" : ""}> Гриф «ЗАТВЕРДЖУЮ» (угорі справа)</label>
      <div class="grid2" style="gap:10px" id="dcApr"><label class="field"><span>Посада</span><input id="dcDirPos" value="${esc(o.dirPos)}"></label><label class="field"><span>Ім'я та ПРІЗВИЩЕ</span><input id="dcDirName" value="${esc(o.dirName)}" placeholder="Яна СНЬОЗИК"></label></div>
      <label class="chk"><input type="checkbox" id="dcSeal" ${o.seal ? "checked" : ""}> Місце для печатки (М.П.)</label>
      <div class="grid2" style="gap:10px;margin-top:6px"><label class="field"><span>Підпис унизу: посада</span><input id="dcSignPos" value="${esc(o.signPos)}"></label><label class="field"><span>Ім'я та ПРІЗВИЩЕ</span><input id="dcSignName" value="${esc(o.signName)}"></label></div>
      <label class="chk" style="margin-top:6px"><input type="checkbox" id="dcSig" ${o.sigCol ? "checked" : ""}> Колонка для підписів учителів</label>
      <p class="help" style="margin-top:8px">Налаштування запам'ятовуються на цьому комп'ютері. Дату й підписи ставлять від руки.</p>`,
    [{ label: "Скасувати" }, { label: "Завантажити Word", action: () => { out("word"); } }, { label: "Друкувати", cls: "primary", action: () => { out("print"); } }],
    (d) => { const t = () => { $("#dcApr", d).hidden = !$("#dcApprove", d).checked; }; $("#dcApprove", d).addEventListener("change", t); t(); });
    function out(how) {
      const v = (id) => $(id).value.trim();
      const s = { school: v("#dcSchool"), approve: $("#dcApprove").checked, dirPos: v("#dcDirPos") || "Директор", dirName: v("#dcDirName"), seal: $("#dcSeal").checked, signPos: v("#dcSignPos"), signName: v("#dcSignName"), sigCol: $("#dcSig").checked };
      store.set(K_DOC, JSON.stringify(s));
      const doc = kind === "day" ? Z.docDay(ctx, J, ui.date, s) : Z.docJournal(ctx, J, from, to, s);
      const name = kind === "day" ? `Заміни уроків ${ui.date}` : `Журнал замін ${from} — ${to}`;
      if (how === "word") download(name + ".docx", window.ZaminyDocx.build(doc), "application/vnd.openxmlformats-officedocument.wordprocessingml.document");
      else setTimeout(() => printDoc(doc), 50);
    }
  }
  function blocksHTML(blocks) {
    const lines = (a) => (a || []).filter(Boolean).map((l) => (typeof l === "string" ? `<div>${esc(l)}</div>` : `<div class="${l.bold ? "b" : ""}">${esc(l.text)}</div>`)).join("");
    return blocks.map((b) => {
      if (b.type === "head") return `<div class="zh"><div class="zh-l">${lines(b.left)}</div><div class="zh-r">${lines(b.right)}</div></div>`;
      if (b.type === "sign") return `<div class="zs"><span>${esc(b.role)}</span><span>____________</span><span>${esc(b.name)}</span></div>`;
      if (b.type === "table") {
        const sum = b.widths.reduce((a, w) => a + w, 0), al = b.align || [];
        return `<table class="${b.size && b.size < 11 ? "sm" : ""}"><colgroup>${b.widths.map((w) => `<col style="width:${((w / sum) * 100).toFixed(2)}%">`).join("")}</colgroup><thead><tr>${b.head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead><tbody>${b.rows.map((r) => `<tr>${r.map((v, i) => `<td${al[i] && al[i] !== "left" ? ` style="text-align:${al[i]}"` : ""}>${esc(v).replace(/\n/g, "<br>")}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
      }
      return `<p class="${b.bold ? "b" : ""}" style="text-align:${b.align || "left"};${b.size ? `font-size:${b.size}pt;` : ""}margin:${b.before || 0}pt 0 ${b.after || 0}pt">${esc(b.text)}</p>`;
    }).join("");
  }
  function printDoc(doc) {
    let st = $("#pageSize");
    if (!st) { st = document.createElement("style"); st.id = "pageSize"; document.head.appendChild(st); }
    st.textContent = `@media print { @page { size: A4 ${doc.landscape ? "landscape" : "portrait"}; margin: 12mm 10mm 12mm 18mm; } }`;
    $("#print").innerHTML = `<div class="zp">${blocksHTML(doc.blocks)}</div>`;
    try { window.print(); } catch (e) { toast("Друк недоступний у цьому вікні"); }
  }

  // ---------- текст для месенджера ----------
  function shareDialog() {
    const text = Z.shareText(ctx, J, ui.date, J.settings.site ? SITE + "#rozklad" : "");
    const canShare = typeof navigator.share === "function";
    openDialog("Текст для месенджера", `<p class="help" style="margin-bottom:8px">Для групи вчителів у Viber чи Telegram: скопіюйте текст${canShare ? " або натисніть «Поділитися»" : ""}. Його можна поправити перед надсиланням.</p><textarea id="shareTa" rows="12">${esc(text)}</textarea>`,
      [{ label: "Закрити" }, ...(canShare ? [{ label: "Поділитися…", action: () => { navigator.share({ text: $("#shareTa").value }).catch(() => {}); return false; } }] : []), { label: "Скопіювати", cls: "primary", action: () => { copyText($("#shareTa").value); return false; } }]);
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
  const REASONS = ["лікарняний", "відрядження", "курси підвищення кваліфікації", "відпустка", "за власний рахунок", "інше"];
  // прибрати заміни, яким уже не відповідає відсутність (лише цього вчителя й лише в днях, яких стосувалася зміна)
  function pruneAbsent(j, name, from, to) {
    j = Z.normalize(j);
    const items = j.items.filter((i) => {
      if (i.was !== name || i.d < from || i.d > to) return true;
      return Z.isAbsent(Z.absentOn(j, i.d), name, i.n);
    });
    return Object.assign({}, j, { items });
  }
  function absenceDialog(id) {
    const a = id ? J.absences.find((x) => x.id === id) : null;
    const v = a || { t: "", from: ui.date, to: ui.date, why: "" };
    const people = [...ctx.people.values()].filter((p) => p.ped && !p.left).sort((x, y) => x.name.localeCompare(y.name, "uk"));
    const opt = (p) => `<option value="${esc(p.name)}" ${p.name === v.t ? "selected" : ""}>${esc(p.name)}</option>`;
    const maxN = lessonsMax();
    const nOpts = (sel) => Array.from({ length: maxN }, (_, i) => `<option value="${i + 1}" ${i + 1 === sel ? "selected" : ""}>${i + 1}${T.bells && T.bells[i] ? ` (${esc(T.bells[i][0])})` : ""}</option>`).join("");
    const part = !!(v.n1 || v.n2);
    const teach = people.filter((p) => p.teaches), other = people.filter((p) => !p.teaches);
    openDialog(a ? "Змінити відсутність" : "Відсутній вчитель", `
      <label class="field"><span>Хто відсутній</span><select id="absT"><option value="">— оберіть —</option><optgroup label="Вчителі">${teach.map(opt).join("")}</optgroup>${other.length ? `<optgroup label="Інші працівники">${other.map(opt).join("")}</optgroup>` : ""}</select></label>
      <div class="grid2" style="gap:10px;margin-top:10px"><label class="field"><span>З дати</span><input type="date" id="absFrom" value="${esc(v.from)}"></label><label class="field"><span>По дату включно</span><input type="date" id="absTo" value="${esc(v.to)}"></label></div>
      <label class="field" style="margin-top:10px"><span>Причина (необов'язково)</span><input id="absWhy" list="absWhyList" maxlength="100" value="${esc(v.why || "")}" placeholder="лікарняний, курси, відрядження…" autocomplete="off"></label>
      <datalist id="absWhyList">${REASONS.map((r) => `<option value="${esc(r)}">`).join("")}</datalist>
      <label class="chk" style="margin-top:8px"><input type="checkbox" id="absPart" ${part ? "checked" : ""}> Лише частину дня (наприклад, з 4-го уроку)</label>
      <div class="grid2" style="gap:10px" id="absLs" ${part ? "" : "hidden"}><label class="field"><span>З уроку</span><select id="absN1">${nOpts(v.n1 || 1)}</select></label><label class="field"><span>До уроку включно</span><select id="absN2">${nOpts(v.n2 || maxN)}</select></label></div>
      <p class="small" id="absInfo" style="margin-top:10px"></p>
      <p class="help" style="margin-top:6px">Причину видно лише в журналі для адміністраторів (у репозиторії він зашифрований) і в документах для друку.</p>
      <p id="dlgMsg" class="small" role="status"></p>`,
    [{ label: "Скасувати" }, { label: a ? "Зберегти" : "Додати", cls: "primary", action: () => submit() }],
    (d) => {
      const upd = () => { $("#absLs", d).hidden = !$("#absPart", d).checked; info(); };
      $$("select, input", $(".db", d)).forEach((x) => x.addEventListener("change", upd));
      $("#absFrom", d).addEventListener("change", () => { const f = $("#absFrom", d), t = $("#absTo", d); if (!t.value || t.value < f.value) t.value = f.value; info(); });
      info();
      if (!a) $("#absT", d).focus();
    });
    function read() {
      const part2 = $("#absPart").checked;
      return { t: $("#absT").value, from: $("#absFrom").value, to: $("#absTo").value || $("#absFrom").value, why: $("#absWhy").value.trim(), n1: part2 ? +$("#absN1").value : 0, n2: part2 ? +$("#absN2").value : 0 };
    }
    function info() {
      const r = read(), el = $("#absInfo");
      if (!el) return;
      if (!r.t || !r.from || r.to < r.from) { el.textContent = ""; return; }
      let days = 0, n = 0;
      for (let d = r.from, k = 0; d <= r.to && k < 200; d = Z.addDays(d, 1), k++) {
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
      if (Z.addDays(r.from, 186) < r.to) { dlgMsg("Задовгий проміжок: щонайбільше пів року."); return false; }
      if (r.n1 && r.n2 < r.n1) { dlgMsg("Останній урок не може бути раніше за перший."); return false; }
      const rec = { id: a ? a.id : Z.newId(), t: r.t, from: r.from, to: r.to };
      if (r.why) rec.why = r.why;
      if (r.n1 > 1) rec.n1 = r.n1;
      if (r.n2 && r.n2 < maxN) rec.n2 = r.n2;
      const from = a ? (a.from < rec.from ? a.from : rec.from) : rec.from, to = a ? (a.to > rec.to ? a.to : rec.to) : rec.to;
      change((j) => {
        let n = Object.assign({}, j, { absences: [...j.absences.filter((x) => x.id !== rec.id), rec] });
        if (a) n = pruneAbsent(n, a.t, from, to);
        if (a && a.t !== rec.t) n = pruneAbsent(n, rec.t, from, to);
        return n;
      }, a ? "Відсутність змінено" : `Додано: ${short(rec.t)}, ${rangeText(rec)}`);
      if (!(ui.date >= rec.from && ui.date <= rec.to)) { ui.date = Z.isSchoolDay(T, rec.from) ? rec.from : Z.nextSchoolDay(T, rec.from, 1) || rec.from; render(); }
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
  async function save() {
    if (busy || state !== "ready") return;
    const dirty = isDirty();
    if (!dirty && !sitePending()) return;
    if (dirty && !(await ensureOpen())) return;
    busy = true;
    renderHeader();
    busyDialog("Збереження журналу замін…");
    let merged = false;
    try {
      if (dirty) {
        let saved;
        try { saved = await VS.saveJournal(J, base.sha); }
        catch (e) {
          if (e.code !== "conflict") throw e;
          // колега тим часом теж зберіг журнал: об'єднуємо (ваші зміни — ваші, решта — його)
          const cur = await VS.loadJournal();
          const theirs = Z.normalize(cur.data);
          J = Z.merge3(base.data, J, theirs);
          base = { sha: cur.sha, saved: cur.saved, by: cur.by, data: theirs };
          saved = await VS.saveJournal(J, base.sha);
          merged = true;
        }
        base = { sha: saved.sha, saved: saved.saved, by: saved.by, data: Z.normalize(J) };
        saveDraft();
      }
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
    } catch (e) { endBusy(); fail(e); }
    busy = false;
    render();
  }

  function moreMenu(anchor) {
    if (state !== "ready") return;
    openMenu(anchor, [
      { label: `Показ замін на сайті: ${J.settings.site ? "увімкнено" : "вимкнено"}…`, action: siteDialog },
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
      ${cur ? `<p style="margin-top:6px">Цей день позначено як день зі скороченими уроками${cur.note ? ` (${esc(cur.note)})` : ""}. Якщо прибрати позначку, на сайті знову будуть звичайні дзвінки.</p>`
        : `<p style="margin-top:6px">На сайті цього дня будуть скорочені дзвінки, над розкладом і на головній сторінці — попередження, у календарях класів — уроки за скороченим часом. У документі «Заміни на день» теж буде скорочений час.</p>
      <label class="field" style="margin-top:10px"><span>Примітка для сайту (необов'язково)</span><input id="shNote" maxlength="80" placeholder="наприклад, педрада" autocomplete="off"></label>`}
      <p class="small muted" style="margin-top:10px">Скорочені дзвінки: ${esc(list || "не задано")}. Змінити їх можна в адмін-панелі: «Розклад уроків» → «Скорочені уроки — дзвінки».</p>
      <p class="help" style="margin-top:6px">Записується одразу, окремо від «Зберегти». Сайт оновиться за 1–2 хвилини. Дні наперед можна позначити й в адмін-панелі: «Розклад уроків» → «Дні зі скороченими уроками».</p>
      <p id="dlgMsg" class="small" role="status"></p>`,
    [{ label: "Скасувати" }, { label: cur ? "Прибрати скорочені уроки" : "Позначити скорочені уроки", cls: cur ? "danger" : "primary", action: () => { setShort(d, !cur, cur ? "" : ($("#shNote", dlg) || { value: "" }).value); return false; } }],
    (dl) => { const n = $("#shNote", dl); if (n) n.focus(); });
  }
  async function setShort(d, on, note) {
    const item = Object.assign({ date: d }, String(note || "").trim() ? { note: String(note).trim() } : {});
    dlgMsg("Записую на сайт…", true);
    try {
      for (let attempt = 0; ; attempt++) {
        const rz = await VS.siteJson(ROZKLAD);
        if (!rz.json) throw new Error("На сайті не знайдено файл розкладу data/rozklad.json.");
        const list = (Array.isArray(rz.json.shortDays) ? rz.json.shortDays : []).filter((x) => x && String(x.date || "").slice(0, 10) !== d);
        if (on) list.push(item);
        list.sort((a, b) => String(a.date).localeCompare(String(b.date)));
        try { await VS.putSiteJson(ROZKLAD, Object.assign({}, rz.json, { shortDays: list }), rz.sha, on ? `Скорочені уроки ${d}` : `Скорочені уроки ${d} скасовано`); break; }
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
    const act = b.dataset.act;
    switch (act) {
      case "retry": start(); break;
      case "unlock": openJournal(); break;
      case "view": ui.view = b.dataset.view; if (ui.view === "journal") toJournal(); render(); window.scrollTo(0, 0); break;
      case "journal-month": ui.view = "journal"; ui.mode = "month"; ui.month = ui.date.slice(0, 7); render(); window.scrollTo(0, 0); break;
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
      case "share": shareDialog(); break;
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
    const act = t.dataset && t.dataset.act;
    if (act === "pick") onPick(t.dataset.key, t.value);
    else if (act === "subj") onItemField(t.dataset.key, "s", t.value);
    else if (act === "note") onItemField(t.dataset.key, "note", t.value);
  });
  main.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.dataset && e.target.dataset.act === "note") e.target.blur(); });
  main.addEventListener("toggle", (e) => { if (e.target.classList && e.target.classList.contains("daygrid")) ui.grid = e.target.open; }, true);
  $("#undo").addEventListener("click", undo);
  $("#redo").addEventListener("click", redo);
  $("#more").addEventListener("click", (e) => moreMenu(e.currentTarget));
  $("#save").addEventListener("click", save);
  document.addEventListener("keydown", (e) => {
    if (!(e.ctrlKey || e.metaKey) || dlg.open) return;
    const k = e.key.toLowerCase();
    if (k === "s") { e.preventDefault(); save(); return; }
    if (/^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || "")) return;
    if (k === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
    else if ((k === "z" && e.shiftKey) || k === "y") { e.preventDefault(); redo(); }
  });
  window.addEventListener("beforeunload", (e) => { if (isDirty()) { e.preventDefault(); e.returnValue = ""; } });

  start();
})();
