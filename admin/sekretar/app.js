/*
 * Сторінка «Секретар» (/admin/sekretar/): скласти наказ, довідку чи лист, записати в журнал реєстрації, надрукувати або взяти документ Word; номенклатура справ.
 * Тексти, номери й журнали — Sekretar (sekretar.js), відмінювання — Vidminky, збереження — SekretarSklad (sklad.js), аркуш — SekretarArkush (arkush.js).
 * Спільна база ліцею (коли її ввімкнуть) — Baza і BazaUI (../baza/): пароль, список людей; журнал із нею звіряє SekretarZvirka (zvirka.js).
 * Листи: правила й тексти — SekretarLysty (lysty.js), вкладка «Листи» — SekretarLystyUI (lysty-ui.js); складають лист тут, як і наказ.
 * Номенклатура справ: строки, перевірка й документ — SekretarSpravy (spravy.js), вкладка «Справи» — SekretarSpravyUI (spravy-ui.js).
 * Поля зі стрілкою, де можна вписати або вибрати, — SekretarVybir (vybir.js), що саме в них пропонувати — SekretarSpysky (spysky.js).
 * Із сайту береться лише те, що там і так відкрите: працівники (staff.json), класи (classes.json) і розклад уроків (data/rozklad.json). Назад на сайт сторінка не надсилає нічого.
 * Адреси: #nakazy, #dovidky, #lysty, #spravy, #uchni — списки; #proiekt/id — складання; #nakaz/id, #dovidka/id, #lyst/id — записаний документ; …/pravka — виправлення.
 */
(() => {
  "use strict";
  const M = window.Sekretar, V = M.V, X = window.SekretarArkush, L = window.SekretarLysty, Sp = window.SekretarSpysky;
  const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const main = $("#main"), dlg = $("#dlg"), menuEl = $("#menu");
  const D = { staff: null, classes: null, rozklad: null };        // дані сайту
  let J = M.empty(), C = null, S = null;                          // журнал, дані для шаблонів, налаштування
  let cur = null;                                                 // відкритий документ: { mode: "draft" | "view" | "fix", kind, …поля запису }
  const fresh = new Map();                                        // нові проєкти, у яких ще нічого не змінили
  const ui = { year: 0, g: "all", q: "", cy: 0, cq: "", pq: "", ly: 0, lg: "all", lq: "", allCtl: false, ny: 0, nq: "", nall: false, zq: "", zs: "all", shown: 60, batch: null, just: "", said: "", open: new Set() };
  // документи: де лежать у журналі, їхні адреси й назви
  const KIND = {
    order: { list: "orders", hash: "nakaz", home: "#nakazy", tab: "Накази", one: "Наказ", make: (t, C, more) => Object.assign(M.create("order", t, C), more), compose: M.compose, register: M.register, tpl: M.template },
    cert: { list: "certs", hash: "dovidka", home: "#dovidky", tab: "Довідки", one: "Довідка", make: (t, C, more) => Object.assign(M.create("cert", t, C), more), compose: M.compose, register: M.register, tpl: M.certKind },
    letter: { list: "letters", hash: "lyst", home: "#lysty", tab: "Листи", one: "Лист", make: L.create, compose: L.compose, register: L.register, tpl: L.template },
  };
  const compose = (d) => KIND[d.kind].compose(d, C);
  const bookName = (g) => (M.mail(g) || M.group(g)).name;
  const clone = (x) => JSON.parse(JSON.stringify(x));
  const pl = M.plural, cnt = M.count;

  // ---------- сповіщення, діалог, меню ----------
  let toastT = 0;
  function toast(t, ms) { const el = $("#toast"); el.textContent = t; el.classList.add("on"); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove("on"), ms || 3500); }
  // кнопки: { label, cls, action } — action повертає false, якщо вікно має лишитися відкритим
  function dialog(title, body, buttons, bind) {
    P.close();
    dlg.innerHTML = `<div class="dh"><h3>${esc(title)}</h3><button class="x" data-close type="button" aria-label="Закрити">×</button></div><div class="db">${body}<p class="small err-text" id="msg" role="alert"></p></div>
      <div class="df">${buttons.map((b, i) => `<button type="button" class="btn ${b.cls || ""}" data-btn="${i}">${esc(b.label)}</button>`).join("")}</div>`;
    dlg.onclick = async (e) => {
      if (e.target.closest("[data-close]")) { dlg.close(); return; }
      const b = e.target.closest("[data-btn]");
      if (!b) return;
      const f = buttons[+b.dataset.btn], all = $$("[data-btn]", dlg);
      all.forEach((x) => { x.disabled = true; });                  // дія може чекати на базу: друге натискання не записало б документ двічі
      try { if (!f.action || (await f.action()) !== false) { if (b.isConnected) dlg.close(); } } catch (err) { if (b.isConnected) $("#msg", dlg).textContent = (err && err.message) || String(err); else fail(err); }
      all.forEach((x) => { x.disabled = false; });
    };
    if (!dlg.open) dlg.showModal();
    if (bind) bind(dlg);
  }
  // вікно закрито. Подія close запізнюється, особливо в неактивній вкладці: ту, що лишилася від попереднього вікна, пропускаємо
  const closed = () => new Promise((res) => { const f = () => { if (dlg.open) return; dlg.removeEventListener("close", f); res(); }; dlg.addEventListener("close", f); });
  async function ask(title, html, ok, cls) {
    let v = false;
    dialog(title, html, [{ label: "Скасувати" }, { label: ok, cls: cls || "primary", action: () => { v = true; } }]);
    await closed();
    return v;
  }
  let menuFrom = null;
  function openMenu(anchor, items) {
    menuFrom = anchor;
    menuEl.innerHTML = items.filter(Boolean).map((it, i) => (it === "-" ? "<hr>" : `<button type="button" role="menuitem" data-mi="${i}">${esc(it[0])}</button>`)).join("");
    menuEl.hidden = false;
    const r = anchor.getBoundingClientRect(), list = items.filter(Boolean);
    menuEl.style.left = Math.max(8, Math.min(window.innerWidth - menuEl.offsetWidth - 8, r.right - menuEl.offsetWidth)) + "px";
    menuEl.style.top = Math.max(8, Math.min(window.innerHeight - menuEl.offsetHeight - 8, r.bottom + 6)) + "px";
    menuEl.onclick = (e) => { const b = e.target.closest("[data-mi]"); if (b) { closeMenu(); list[+b.dataset.mi][1](); } };
    $("button", menuEl).focus({ preventScroll: true });
  }
  function closeMenu() { if (menuEl.hidden) return; menuEl.hidden = true; if (menuFrom && menuFrom.isConnected) menuFrom.focus({ preventScroll: true }); }
  document.addEventListener("click", (e) => { if (!menuEl.hidden && !menuEl.contains(e.target) && !e.target.closest("[aria-haspopup]")) menuEl.hidden = true; });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") closeMenu(); });
  function download(name, data, type) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([data], { type }));
    a.download = name;
    (dlg.open ? dlg : document.body).appendChild(a);              // поки відкрито діалог, решта сторінки неактивна
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
  }
  // ---------- поля «впиши або вибери» ----------
  const ctx = () => ({ J, C, D });
  const P = window.SekretarVybir.create({ near: Sp.near, groups: (el) => { const p = el.dataset.p, x = p && cur && fieldAt(p); return x ? Sp.field(ctx(), cur, x, p) : p ? [] : Sp.list(ctx(), el.dataset.pick, el.dataset.of); } });
  // додати до поля список pick; коли вибирати ще немає з чого, стрілки не буде
  const picked = (html, pick, o) => (Sp.list(ctx(), pick, o && o.of).length ? P.box(html.replace(/^<\w+/, (t) => `${t} ${P.attrs(pick, Object.assign({ area: t === "<textarea" }, o))}`)) : html);

  const fail = (e) => { console.error(e); toast((e && e.message) || String(e), 6000); };
  const clock = (t) => new Date(t).toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit" });
  const day = (t) => M.today(new Date(t));
  const when = (t) => (day(t) === M.today() ? `сьогодні о ${clock(t)}` : `${M.dmy(day(t))} о ${clock(t)}`);

  // ---------- журнал ----------
  const St = window.SekretarSklad.create({ model: M, onChange: (j) => { take(j); if (!cur) render(); else if (cur.mode === "view") { const r = recOf(cur); if (r && r.at !== cur.at) route(); } else refreshTop(); }, onState: () => notes() });
  function notes() { status(); const n = $("#note"), h = n && note(); if (n && n.dataset.h !== h) { n.dataset.h = h; n.innerHTML = h; } }
  // ---------- база ліцею: спільний журнал кількох комп'ютерів (../baza/) ----------
  const GH = window.PlannerGH;
  const B = window.Baza.create({ base: "sekretar", token: GH.token, store: {
    get: (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* спитаємо пароль ще раз */ } }, del: (k) => { try { localStorage.removeItem(k); } catch (e) { /* немає сховища */ } },
  } });
  const BU = window.BazaUI.create({
    base: B, dlg, toast, print: printDoc,
    what: { of: "секретаря", data: "імена учнів і працівників", now: ["Зараз журнал лежить на одному комп'ютері. З базою він відкриється на кожному, де введено пароль, і не зникне, якщо комп'ютер зламається.", "Номери стануть спільними: двоє не візьмуть той самий."] },
    blank: () => !busyWith() && !St.state().name,
    onMode: () => (cur || !ui.view ? notes() : render()),
    onOpen: async (x) => { await St.connect(B, Object.assign({ choose: joinDialog }, x)); if (!cur) render(); },
    onLeave: () => St.leave(),
    stop: () => (St.state().base === "ok" && !St.state().wait ? "" : "Спершу дочекайтеся, поки журнал звіриться з базою, інакше останні зміни пропадуть."),
    about: () => { const s = St.state(); return `${s.base === "ok" ? `Звірено ${when(s.baseAt)}.` : s.baseText}${s.guest ? " На цьому комп'ютері після закриття вкладки нічого не лишиться." : ""}`; },
  });
  // тут є записи, яких немає в базі: додати їх чи взяти лише те, що в базі
  async function joinDialog(count) {
    while (dlg.open) await closed();
    const what = [["orders", "наказ", "накази", "наказів"], ["certs", "довідка", "довідки", "довідок"], ["letters", "лист", "листи", "листів"], ["drafts", "проєкт", "проєкти", "проєктів"], ["pupils", "учень", "учні", "учнів"], ["noms", "номенклатура", "номенклатури", "номенклатур"], ["zgody", "згода", "згоди", "згод"]].filter(([k]) => count[k]).map(([k, ...w]) => cnt(count[k], ...w)).join(", ");
    let v = null;
    dialog("Записи цього комп'ютера", `<p>У цьому браузері є записи, яких немає в базі: <b>${what}</b>.</p><ul class="changes"><li>Це справжні записи — додайте їх у базу.</li><li>Це лише проби — візьміть журнал із бази. Копія тутешніх записів завантажиться на комп'ютер.</li></ul>`,
      [{ label: "Вирішу пізніше" }, { label: "Узяти журнал із бази", action: () => { saveCopy(); v = "take"; } }, { label: "Додати в базу", cls: "primary", action: () => { v = "add"; } }]);
    await closed();
    return v;
  }
  // поки чекаємо на базу, сторінку не чіпати
  async function hold(fn) {
    if (!inBase()) return fn();
    const el = document.activeElement;
    main.inert = true;
    try { return await fn(); } finally { main.inert = false; if (el && el.isConnected && document.activeElement === document.body) el.focus({ preventScroll: true }); }
  }
  // зміна, яка бере номер → чому його взято без бази (порожньо — усе гаразд)
  async function issue(fn) {
    if (!(await BU.ready())) throw new Error("Спершу введіть пароль бази: номер береться з неї.");
    return hold(() => St.book(fn));
  }
  const unsure = (why) => (why ? ` ${why}, тож номер узято з журналу цього комп'ютера. Коли журнал звіриться з базою, сторінка скаже, якщо такий номер уже є.` : "");
  const gate = (fn) => async (x) => { if (await BU.ready()) fn(x); };  // вікно, яке бере номер: пароль бази питаємо до нього, а не поверх

  function take(j) { J = j; D.today = M.today(); C = M.context(J, D); S = C.S; }
  function status() {
    const s = St.state(), m = BU.mode(), e = trouble();
    $("#status").textContent = s.base === "ok" ? `Журнал у базі, звірено о ${clock(s.baseAt)}` : s.base === "join" ? "Журнал ще не поєднано з базою" : m === "locked" || m === "setup" ? "База чекає пароля"
      : e ? `${e.code === "network" ? "Немає зв'язку з базою" : "База не приймає змін"}${s.wait ? `, ще не в ній: ${cnt(s.wait, "зміна", "зміни", "змін")}` : ""}` : m === "open" ? "Відкриваю журнал з бази…"
      : s.mem ? "Журнал не зберігається" : s.file === "ok" ? `Журнал: «${s.name}», записано о ${clock(s.at)}` : s.file === "ask" ? "Файл журналу чекає дозволу" : s.file === "none" ? (J.rev ? "Журнал — у цьому браузері" : "") : "Файл журналу недоступний";
  }
  const inBase = () => St.state().base !== "" || St.state().was || BU.mode() === "open"; // журнал звіряється з базою ліцею
  // чому журнал зараз не звіряється з базою: { code, text }
  const trouble = () => { const s = St.state(), e = BU.error(); return s.base === "err" ? { code: s.code, text: s.baseText } : s.base === "" && s.was && e ? { code: e.code, text: e.message } : null; };
  const recOf = (d) => J[KIND[d.kind].list].find((x) => x.id === d.id);
  const busyWith = () => J.orders.length + J.certs.length + J.letters.length + J.drafts.length + J.pupils.length + J.noms.length + J.zgody.length;
  // що потрібно зробити з файлом журналу
  function note() {
    const s = St.state(), b = BU.mode(), e = trouble(), box = (cls, text, btns) => `<div class="issue ${cls}"><i class="dot"></i><div>${text}<div class="row noteb">${btns.map(([a, l, c]) => `<button type="button" class="btn small ${c || ""}" data-a="${a}">${l}</button>`).join("")}</div></div></div>`;
    if (b === "setup") return box("ok", "<b>Базу секретаря ввімкнено.</b> Придумайте її пароль, і журнал відкриватиметься на всіх ваших комп'ютерах.", [["baza", "Створити пароль", "primary"]]);
    if (b === "locked") return box("warn", "<b>Журнал секретаря — у базі.</b> Щоб побачити всі записи й брати правильні номери, введіть її пароль.", [["baza", "Ввести пароль", "primary"]]);
    if (b === "denied" || s.code === "denied") return box("warn", `<b>Журнал секретаря ведуть у базі, а вас у її списку немає.</b> Попросіть власника сайту додати ваш логін${BU.me() ? `: ${esc(BU.me().login)}` : ""}. Що запишете тут, лишиться тільки в цьому браузері.`, [["baza", "База даних"]]);
    if (s.base === "join") return box("warn", "<b>У цьому браузері є записи, яких немає в базі.</b> Вирішіть, що з ними робити. До того журнал тут і журнал у базі — окремі.", [["joinB", "Вирішити", "primary"]]);
    if (e && ["old", "key", "nokey"].includes(e.code)) return box("error", esc(e.text), [["reload", "Оновити сторінку", "primary"]]);
    if (e && s.guest && s.wait) return box("error", `<b>Не закривайте вкладку.</b> ${esc(e.text)} На цьому комп'ютері журнал не зберігається, а в базі ще немає ${cnt(s.wait, "зміни", "змін", "змін")}.`, [["retryB", "Спробувати ще раз", "primary"]]);
    if (e && e.code !== "network") return box("warn", `${esc(e.text)} Записи цілі на цьому комп'ютері й підуть у базу, щойно вона відповість.`, [["retryB", "Спробувати ще раз", "primary"], ...(e.code === "auth" ? [["login", "Відкрити адмін-панель"]] : [])]);
    if (b === "err" && !s.was && !busyWith() && !s.name) return box("warn", `${esc(BU.error().message)} Якщо журнал секретаря вже ведуть у базі ліцею, спершу дочекайтеся зв'язку: тут поки що порожньо.`, [["retryB", "Спробувати ще раз", "primary"]]);
    if (s.bad) return box("error", `<b>У базі пошкоджено ${cnt(s.bad, "запис", "записи", "записів")}.</b> Відкрийте сторінку на комп'ютері, де журнал повний: він допише те, чого бракує. Не допоможе — власник сайту може повернути базу до стану за останні 7 днів.`, []);
    if (s.mem && !s.guest) return box("error", "<b>Цей браузер не зберігає журнал</b> (можливо, це приватне вікно). Відкрийте сторінку у звичайному вікні Chrome чи Edge, інакше записи зникнуть після закриття.", []);
    if (s.file === "ask") return box("warn", `Щоб записувати журнал у файл «${esc(s.name)}», дозвольте доступ до нього. Якщо браузер запропонує, виберіть «Дозволяти під час кожного відвідування».`, [["allow", "Дозволити", "primary"]]);
    if (s.file === "lost") return box("error", `Файл «${esc(s.name)}» не знайдено: його перенесли, перейменували чи вилучили. Усі записи цілі в цьому браузері.`, [["openFile", "Показати, де файл", "primary"], ["createFile", "Створити новий файл"]]);
    if (s.file === "bad") return box("error", `У файл «${esc(s.name)}» нічого не записано. ${esc(s.error)}`, [["openFile", "Вибрати інший файл", "primary"], ["createFile", "Створити новий файл"]]);
    if (s.file === "error") return box("error", `Не вдалося записати у файл «${esc(s.name)}»: ${esc(s.error)}. Записи цілі в цьому браузері.`, [["retry", "Спробувати ще раз", "primary"]]);
    if (s.guest) return "";
    if (s.file === "none" && s.can && !inBase()) return busyWith() ? box("warn", "Журнал лежить лише в цьому браузері й зникне, якщо очистити його дані. <b>Створіть файл журналу</b> на комп'ютері: сторінка сама записуватиме в нього кожну зміну.", [["createFile", "Створити файл", "primary"], ["openFile", "У мене вже є файл"]]) : "";
    const since = s.copy || Math.min(Date.now(), ...[...J.orders, ...J.certs, ...J.letters, ...J.pupils, ...J.noms, ...J.zgody].map((r) => r.at)), need = busyWith() && J.saved > s.copy && Date.now() - since > (s.base === "ok" ? 90 : s.can ? 30 : 7) * 864e5;
    return need ? box("warn", `${s.base === "ok" ? "Раз на три місяці зберігайте копію журналу на флешку: вона відкриється, навіть якщо забудуть пароль бази." : s.can ? "Раз на місяць копіюйте журнал на флешку: якщо зламається диск, файл на комп'ютері не допоможе." : "Збережіть копію журналу на диск чи флешку: у цьому браузері сторінка не вміє записувати файл сама."} ${s.copy ? `Остання копія — ${M.dmy(day(s.copy))}.` : "Копій ще не було."}`, [["copy", "Зберегти копію", "primary"]]) : "";
  }

  // ---------- адреси ----------
  const VIEWS = { nakazy: "orders", dovidky: "certs", lysty: "letters", spravy: "noms", zgody: "zgody", uchni: "pupils" };
  const go = (hash) => { if (location.hash === hash) route(); else location.hash = hash; };
  function route() {
    if (cur && cur.mode === "fix" && cur.dirty && location.hash !== cur.hash) {
      const to = location.hash;
      history.pushState(null, "", cur.hash);
      ask("Вийти без збереження?", `<p>Зміни в документі № ${esc(M.index(cur.was))} ще не збережено.</p>`, "Вийти без збереження", "danger").then((ok) => { if (ok && cur) { cur.dirty = false; go(to); } });
      return;
    }
    flush();
    const [a, id, b] = location.hash.replace(/^#/, "").split("/");
    menuEl.hidden = true;
    cur = null;
    if (a === "proiekt") {
      const d = fresh.get(id) || J.drafts.find((x) => x.id === id);
      if (d) cur = Object.assign(clone(d), { mode: "draft" });
    } else {
      const kind = Object.keys(KIND).find((k) => KIND[k].hash === a), r = kind && J[KIND[kind].list].find((x) => x.id === id);
      if (r && (kind !== "letter" || r.body)) cur = Object.assign(clone(r), { kind, mode: b === "pravka" ? "fix" : "view", was: r, hash: location.hash });
    }
    if (!cur && !VIEWS[a] && a) history.replaceState(null, "", "#nakazy");
    ui.said = "";
    ui.view = VIEWS[a] || (cur ? "" : "orders");
    render();
    window.scrollTo(0, 0);
    const h = $("h2[tabindex]", main);
    if (h && cur) h.focus({ preventScroll: true });
  }
  function render() {
    const el = document.activeElement, keep = !cur && el && main.contains(el) && el.id && el.tagName === "INPUT" ? [el.id, el.value, el.selectionStart] : null, was = !cur && $("#cwho") ? $("#cwho").value : "";
    draw();
    const n = keep && $("#" + keep[0]), name = $("#cwho");
    if (was && name) name.value = was;                             // вписане прізвище не губиться, коли сторінка оновилася, скажімо, після налаштувань
    if (n) { n.value = keep[1]; n.focus({ preventScroll: true }); try { n.setSelectionRange(keep[2], keep[2]); } catch (e) { /* поле без виділення */ } }
  }
  function draw() {
    P.close();
    if (cur) { if (cur.mode === "view") viewDoc(); else editor(); } else { $("#sheet") && watch(null); ({ orders: ordersView, certs: certsView, letters: LU.view, noms: NU.view, zgody: ZU.view, pupils: pupilsView })[ui.view](); }
    status();
  }
  // біля «Листи» — скільки документів чекають відповіді вже сьогодні чи найближчими днями, біля «Справи» взимку — що номенклатуру на новий рік ще не затверджено
  const mark = (v) => { const n = v === "letters" ? L.urgent(J, C.today) : v === "noms" && NU.late() ? "!" : v === "zgody" ? ZU.due() : 0; return n ? ` <span class="cnt" title="${v === "noms" ? NU.late() : v === "zgody" ? "Згоду відкликано або строк минув: дані треба прибрати" : "Строк минув або ось-ось мине"}">${n}</span>` : ""; };
  const tabs = () => { const h = note(); return `<nav class="subtabs" aria-label="Розділи">${[["nakazy", "Накази", "orders"], ["dovidky", "Довідки", "certs"], ["lysty", "Листи", "letters"], ["spravy", "Справи", "noms"], ["zgody", "Згоди", "zgody"], ["uchni", "Учні", "pupils"]].map(([h, l, v]) => `<button type="button" data-go="#${h}"${ui.view === v ? ' aria-current="page"' : ""}>${l}${mark(v)}</button>`).join("")}</nav><div id="note" class="issues" data-h="${esc(h)}">${h}</div>`; };

  // ---------- накази: новий, проєкти, журнал ----------
  const years = (list) => [...new Set([Number(C.today.slice(0, 4)), ...list.map((r) => r.y)])].filter(Boolean).sort((a, b) => b - a);
  const yearSelect = (id, list, v) => `<label class="field inline"><span>Рік</span><select id="${id}">${years(list).map((y) => `<option${y === v ? " selected" : ""}>${y}</option>`).join("")}</select></label>`;
  function draftsHTML(kind) {
    const list = J.drafts.filter((d) => d.kind === kind).sort((a, b) => b.at - a.at);
    return list.length ? `<section class="panel"><h3>Проєкти, ще без номера</h3><ul class="drafts">${list.map((d) => `<li><button type="button" class="lnk" data-go="#proiekt/${d.id}">${esc(kind === "cert" ? `Довідка ${d.what || ""}${d.who ? ` — ${d.who}` : ""}` : `${d.title || KIND[kind].one}${kind === "letter" && d.who ? ` — ${d.who}` : ""}`)}</button><span class="muted small">${when(d.at)}</span><button type="button" class="x" data-a="dropDraft" data-id="${d.id}" aria-label="Вилучити проєкт">×</button></li>`).join("")}</ul></section>` : "";
  }
  function startHTML() {
    const s = St.state(), on = s.base === "ok";
    if (J.orders.length || J.certs.length || J.letters.length || (!on && (inBase() || BU.mode() === "locked"))) return "";
    return `<section class="panel startp"><h2>Перш ніж почати</h2><ol class="steps3">
      <li><div>${on ? "<b>Журнал — у базі.</b> Кожна зміна записується в неї сама." : `<b>Файл журналу.</b> ${s.file === "ok" ? `Є: «${esc(s.name)}».` : s.can ? "Виберіть на комп'ютері місце, де лежатиме журнал. Кожна зміна запишеться в нього сама." : "Цей браузер не вміє записувати файл сам. Зручніше працювати в Chrome чи Edge, а тут щотижня зберігайте копію."}`}</div>${!on && s.file !== "ok" && s.can ? `<div class="row"><button type="button" class="btn" data-a="createFile">Створити файл</button><button type="button" class="btn ghost" data-a="openFile">У мене вже є файл</button></div>` : ""}</li>
      <li><div><b>Бланк і літери.</b> Назву ліцею, директора й літери в номерах уже вписано. Гляньте, чи все так, як на ваших наказах.</div><div class="row"><button type="button" class="btn" data-a="settings">Перевірити бланк</button></div></li>
      <li><div><b>Перший наказ.</b> Виберіть нижче, який потрібен. Номер першого наказу в кожній групі звірте з паперовим журналом, далі сторінка рахує сама.</div></li></ol>
      <p class="help">${on ? "Імена учнів і працівників на сайт не потрапляють. У базу вони йдуть зашифрованими: без пароля їх ніхто не прочитає." : "Імена учнів і працівників лишаються на цьому комп'ютері: на сайт чи в інтернет сторінка їх не надсилає."}</p></section>`;
  }
  const inCase = (g, y) => { const c = M.caseOf(J, g, y); return c ? ` · справа ${esc(c.ix)}` : ""; };   // у яку справу підшивають накази групи
  function ordersView() {
    ui.year = ui.year || Number(C.today.slice(0, 4));
    const now = Number(C.today.slice(0, 4));
    main.innerHTML = `<div class="page">${tabs()}${startHTML()}
      <section class="panel"><div class="sechead"><h2>Новий наказ</h2><button type="button" class="btn ghost" data-a="ready" title="Наказ уже складено деінде: записати лише номер, дату й назву">Записати готовий наказ</button></div>
        <div class="tpls">${M.GROUPS.map((g) => `<div class="tplg"><div class="tplh"><b>${g.name}</b><small>далі № ${M.nextNumber(J, g.id, now)}${esc(M.letter(S, g.id))}${g.keep ? ` · ${g.keep}` : ""}${inCase(g.id, now)}</small></div><div class="tplb">${M.TEMPLATES.filter((t) => t.g === g.id).map((t) => `<button type="button" class="btn" data-new="${t.id}"${t.hint ? ` title="${esc(t.hint)}"` : ""}>${esc(t.name)}</button>`).join("")}</div></div>`).join("")}</div></section>
      ${draftsHTML("order")}
      <section class="panel" id="book"></section></div>`;
    book();
  }
  function book() {
    const box = $("#book"), all = J.orders.filter((r) => r.n > 0 && r.y === ui.year && (ui.g === "all" || r.g === ui.g)), list = M.sorted(M.find(all, ui.q));
    const groups = M.GROUPS.filter((g) => ui.g === "all" || g.id === ui.g), iss = groups.flatMap((g) => M.issues(J, g.id, ui.year)), warn = iss.filter((x) => x.kind !== "gap"), gap = iss.filter((x) => x.kind === "gap");
    if (!$("#yr", box) || $("#yr", box).dataset.n !== String(J.orders.length)) box.innerHTML = `<div class="sechead"><h2>Журнал наказів</h2>${yearSelect("yr", J.orders, ui.year)}<label class="field inline"><span>Група</span><select id="gr"><option value="all">усі</option>${M.GROUPS.map((g) => `<option value="${g.id}"${ui.g === g.id ? " selected" : ""}>${g.name}</option>`).join("")}</select></label>
        <input id="q" type="search" placeholder="Пошук: прізвище, слово, номер" aria-label="Пошук у журналі" value="${esc(ui.q)}"><div class="secacts"><button type="button" class="btn" data-a="printBook">Друкувати журнал</button><button type="button" class="btn" data-a="xlsBook">Excel</button></div></div><div id="rows"></div>`;
    $("#yr", box).dataset.n = String(J.orders.length);
    $("#rows", box).innerHTML = `${warn.length ? `<div class="issues warns">${warn.slice(0, 4).map((x) => `<div class="issue warn"><i class="dot"></i><div>${esc(x.text)} <button type="button" class="lnk" data-go="#nakaz/${x.id}">відкрити</button></div></div>`).join("")}</div>` : ""}
      ${list.length ? `<table class="data jr"><thead><tr><th>№</th><th>Дата</th><th>Про що</th><th>Відповідальні</th><th></th></tr></thead><tbody>${list.slice(0, ui.shown).map((r) => `<tr class="${r.off ? "off" : ""}"><td class="jn">${esc(M.index(r))}</td><td class="jd">${M.dmy(r.date)}</td><td class="jt"><button type="button" class="lnk" data-go="#nakaz/${r.id}">${esc(r.title)}</button>${r.off ? ' <span class="tag red">анульовано</span>' : ""}</td><td class="jw">${esc(r.resp || "")}</td><td class="ja"><button type="button" class="btn small ghost" data-a="rowMenu" data-id="${r.id}" aria-haspopup="menu" aria-label="Дії з наказом № ${esc(M.index(r))}">⋯</button></td></tr>`).join("")}</tbody></table>${list.length > ui.shown ? `<div class="nextbar"><button type="button" class="btn" data-a="more">Показати ще ${Math.min(60, list.length - ui.shown)}</button></div>` : ""}`
        : `<p class="muted">${ui.q ? "Нічого не знайдено." : `Наказів за ${ui.year} рік ще немає.`}</p>`}${gap.length && !ui.q ? `<p class="small muted">${esc(gap.map((x) => x.text).join("; "))}</p>` : ""}`;
  }

  // ---------- довідки ----------
  function certsView() {
    ui.cy = ui.cy || Number(C.today.slice(0, 4));
    const b = ui.batch ? J.certs.filter((r) => ui.batch.includes(r.id)).sort((x, y) => x.n - y.n) : [];
    main.innerHTML = `<div class="page">${tabs()}
      ${b.length ? `<section class="panel done"><div class="issue ok"><i class="dot"></i><div><b>Записано ${cnt(b.length, "довідку", "довідки", "довідок")}: № ${esc(M.index(Object.assign({}, b[0], { n: `${b[0].n}–${b[b.length - 1].n}` })))}.</b><div class="row noteb"><button type="button" class="btn primary" data-a="printBatch">Друкувати всі</button><button type="button" class="btn" data-a="wordBatch">Word</button></div></div></div></section>` : ""}
      <section class="panel"><h2>Нова довідка</h2><div class="cnew"><label class="field"><span>Кому</span>${picked('<input id="cwho" placeholder="Прізвище учня чи працівника" autocomplete="off">', "any")}</label><div class="tplb">${M.CERTS.map((k) => `<button type="button" class="btn" data-cert="${k.id}" title="${esc(k.hint)}">${esc(k.name)}</button>`).join("")}</div></div><p class="help">Далі № ${esc(M.index({ px: S.cpx, n: M.nextNumber(J, "cert", Number(C.today.slice(0, 4))), sx: S.csx }))}. ${J.pupils.length ? "Клас і дату народження сторінка підставить зі списку учнів." : 'Щоб не вписувати клас і дату народження, <button type="button" class="lnk" data-go="#uchni">вставте список учнів</button>.'}</p></section>
      ${draftsHTML("cert")}
      <section class="panel" id="cbook"></section></div>`;
    cbook();
  }
  function cbook() {
    const box = $("#cbook"), list = M.sorted(M.find(J.certs.filter((r) => r.n > 0 && r.y === ui.cy), ui.cq)), warn = M.issues(J, "cert", ui.cy).filter((x) => x.kind !== "gap");
    if (!$("#cyr", box)) box.innerHTML = `<div class="sechead"><h2>Журнал довідок</h2>${yearSelect("cyr", J.certs, ui.cy)}<input id="cq" type="search" placeholder="Пошук: прізвище, клас, номер" aria-label="Пошук у журналі довідок" value="${esc(ui.cq)}"><div class="secacts"><button type="button" class="btn" data-a="printBook">Друкувати журнал</button><button type="button" class="btn" data-a="xlsBook">Excel</button></div></div><div id="crows"></div>`;
    $("#crows", box).innerHTML = `${warn.length ? `<div class="issues warns">${warn.slice(0, 4).map((x) => `<div class="issue warn"><i class="dot"></i><div>${esc(x.text)} <button type="button" class="lnk" data-go="#dovidka/${x.id}">відкрити</button></div></div>`).join("")}</div>` : ""}
      ${list.length ? `<table class="data jr"><thead><tr><th>№</th><th>Дата</th><th>Кому</th><th>Про що</th><th></th></tr></thead><tbody>${list.slice(0, ui.shown).map((r) => `<tr class="${r.off ? "off" : ""}"><td class="jn">${esc(M.index(r))}</td><td class="jd">${M.dmy(r.date)}</td><td class="jt"><button type="button" class="lnk" data-go="#dovidka/${r.id}">${esc(r.who || "Довідка")}</button>${r.cls ? ` <span class="muted">${esc(r.cls)}</span>` : ""}${r.off ? ' <span class="tag red">анульовано</span>' : ""}</td><td class="jw">${esc(r.what || "")}</td><td class="ja"><button type="button" class="btn small ghost" data-a="certMenu" data-id="${r.id}" aria-haspopup="menu" aria-label="Дії з довідкою № ${esc(M.index(r))}">⋯</button></td></tr>`).join("")}</tbody></table>${list.length > ui.shown ? `<div class="nextbar"><button type="button" class="btn" data-a="more">Показати ще</button></div>` : ""}`
        : `<p class="muted">${ui.cq ? "Нічого не знайдено." : `Довідок за ${ui.cy} рік ще немає.`}</p>`}`;
  }

  // ---------- учні ----------
  function pupilsView() {
    const by = new Map();
    for (const p of M.find(J.pupils.map((x) => Object.assign({ who: x.name, date: "", n: "" }, x)), ui.pq)) { const c = p.cls || "без класу"; if (!by.has(c)) by.set(c, []); by.get(c).push(p); }
    const site = new Map(C.classes.map((c) => [c.name, Number(c.students) || 0])), cl = [...by.keys()].sort(M.byClass);
    main.innerHTML = `<div class="page">${tabs()}<section class="panel"><div class="sechead"><h2>Учні${J.pupils.length ? ` <span class="muted">${J.pupils.length}</span>` : ""}</h2>${J.pupils.length ? `<input id="pq" type="search" placeholder="Пошук: прізвище чи клас" aria-label="Пошук учня" value="${esc(ui.pq)}">` : ""}<div class="secacts"><button type="button" class="btn ${J.pupils.length ? "" : "primary"}" data-a="paste">Вставити список</button><button type="button" class="btn" data-a="pupil">Додати учня</button></div></div>
      <p class="lead">${J.pupils.length ? "Звідси сторінка підставляє в накази й довідки клас і дату народження. Після наказу про зарахування чи відрахування запропонує оновити й цей список." : "Список не обов'язковий, але з ним довідка — це прізвище й одна кнопка. Скопіюйте з Excel чи АІКОМ стовпці з іменем, класом і датою народження та вставте тут. " + (inBase() ? "На сайті списку не буде, у базі він лежатиме зашифрованим." : "Список лишиться на цьому комп'ютері.")}</p>
      <div id="kids">${cl.map((c) => { const list = by.get(c).sort((a, b) => a.name.localeCompare(b.name, "uk")), n = site.get(c); return `<details class="kc" data-c="${esc(c)}"${ui.pq || ui.open.has(c) ? " open" : ""}><summary><b>${esc(c)}</b> <span class="muted">${list.length}${n && n !== list.length && !ui.pq ? ` (на сайті ${n})` : ""}</span></summary><ul>${list.map((p) => `<li><button type="button" class="lnk" data-a="kid" data-id="${p.id}" aria-haspopup="menu">${esc(p.name)}</button> <span class="muted small">${p.born ? M.dmy(p.born) : ""}</span></li>`).join("")}</ul></details>`; }).join("")}</div></section></div>`;
  }
  function pasteDialog() {
    let got = { list: [], bad: [] };
    dialog("Вставити список учнів", `<p class="help">Скопіюйте в Excel чи АІКОМ стовпці з прізвищем, іменем, по батькові, класом і датою народження та вставте сюди (Ctrl+V). Порядок стовпців будь-який, зайві не завадять.</p>
      <textarea id="ptext" class="plainta" rows="9" aria-label="Список учнів" placeholder="Лісова Олена Петрівна	5-А	12.03.2016"></textarea>
      <div class="row" style="margin-top:8px"><label class="field inline"><span>Клас, якщо його немає в рядку</span><select id="pcls"><option value="">—</option>${C.classes.map((c) => `<option>${esc(c.name)}</option>`).join("")}</select></label></div>
      ${J.pupils.length ? `<label class="chk"><input type="checkbox" id="pall"> Це весь список: хто в ньому відсутній, того вилучити</label>` : ""}<div id="pres" class="small" role="status"></div>`,
    [{ label: "Скасувати" }, { label: "Додати", cls: "primary", action: async () => {
      if (!got.list.length) throw new Error("Жодного учня не знайдено. Вставте рядки з прізвищем та ім'ям.");
      const all = $("#pall", dlg) && $("#pall", dlg).checked, at = Date.now(), names = new Set(got.list.map((p) => p.name));
      let res;
      await St.change((j) => { let x = j; if (all) for (const p of j.pupils) if (!names.has(p.name)) x = M.drop(x, "pupils", p.id, at); res = M.addPupils(x, got.list, at); return res.J; });
      toast(`Додано ${res.add}, оновлено ${res.upd}`);
    } }], (d) => {
      const show = () => {
        got = M.parsePupils($("#ptext", d).value, $("#pcls", d).value);
        const no = got.list.filter((p) => !p.cls).length, nb = got.list.filter((p) => !p.born).length;
        $("#pres", d).innerHTML = got.list.length || got.bad.length ? `<p><b>Знайдено ${cnt(got.list.length, "учня", "учнів", "учнів")}</b>${no ? `, без класу — ${no}` : ""}${nb ? `, без дати народження — ${nb}` : ""}.</p>${got.list.length ? `<p class="muted">Перший: ${esc([got.list[0].name, got.list[0].cls, got.list[0].born ? M.dmy(got.list[0].born) : ""].filter(Boolean).join(", "))}</p>` : ""}${got.bad.length ? `<p class="err-text">Не розібрано ${cnt(got.bad.length, "рядок", "рядки", "рядків")}: ${esc(got.bad.slice(0, 3).join(" / "))}</p>` : ""}` : "";
      };
      $("#ptext", d).addEventListener("input", show); $("#pcls", d).addEventListener("change", show);
      $("#ptext", d).focus();
    });
  }
  function pupilDialog(p) {
    const x = p || { name: "", cls: "", born: "" };
    dialog(p ? "Змінити дані учня" : "Додати учня", `<div class="fgrid"><label class="field full"><span>Прізвище, ім'я, по батькові</span><input id="kn" value="${esc(x.name)}"></label><label class="field half"><span>Клас</span><select id="kc"><option value="">—</option>${[...new Set([...C.classes.map((c) => c.name), x.cls])].filter(Boolean).map((c) => `<option${c === x.cls ? " selected" : ""}>${esc(c)}</option>`).join("")}</select></label><label class="field half"><span>Дата народження</span><input id="kb" type="date" value="${esc(x.born)}"></label></div>`,
      [{ label: "Скасувати" }, { label: "Зберегти", cls: "primary", action: async () => {
        const name = V.proper($("#kn", dlg).value), rec = { name, cls: $("#kc", dlg).value, born: $("#kb", dlg).value };
        if (name.split(" ").length < 2) throw new Error("Впишіть прізвище та ім'я.");
        await St.change((j) => (p ? M.put(j, "pupils", Object.assign({}, p, rec), Date.now()) : M.addPupils(j, [rec], Date.now()).J));
      } }]);
  }

  // ---------- складання документа: форма ліворуч, аркуш праворуч ----------
  const getp = (f, p) => p.split(".").reduce((o, k) => (o == null ? o : o[k]), f);
  function setp(f, p, v) { const k = p.split("."), last = k.pop(); let o = f; for (const x of k) o = o[x]; o[last] = v; }
  const tplOf = (d) => KIND[d.kind].tpl(d.tpl);
  const fieldsOf = (d) => { const t = tplOf(d); return t ? t.fields(d.f, C) : []; };
  // усі поля форми з їхніми адресами: { x: опис, p: «to» або «who.0.name» }
  const allFields = (d) => fieldsOf(d).flatMap((x) => (x.t === "rows" ? (d.f[x.k] || []).flatMap((r, i) => x.cols(r).map((c) => ({ x: c, p: `${x.k}.${i}.${c.k}` }))) : [{ x, p: x.k }]));
  const fieldAt = (p) => (allFields(cur).find((q) => q.p === p) || {}).x;
  const opt = (v, l, s) => `<option value="${esc(v)}"${v === s ? " selected" : ""}>${esc(l)}</option>`;
  function fieldBox(x, path) {
    const v = getp(cur.f, path), val = v === undefined || v === null || v === "" ? x.auto || "" : v, at = `data-p="${path}"${x.auto != null ? ` data-auto="${esc(x.auto)}"` : ""}`;
    const lab = `<span>${esc(x.l)}${x.opt ? ' <i class="opt">за потреби</i>' : ""}</span>`, tip = x.tip ? `<small class="tip">${esc(x.tip)}</small>` : "", ph = x.ph ? ` placeholder="${esc(x.ph)}"` : "";
    const kind = ["person", "pupil", "any", "corr", "text", undefined].includes(x.t) ? x.pick || x.t || "text" : (x.t === "area" && x.pick) || "", list = !!kind && Sp.has(ctx(), cur, x, path);
    let h;
    if (x.t === "chk") h = `<label class="chk"><input type="checkbox" ${at}${v ? " checked" : ""}> ${esc(x.l)}</label>${tip}`;
    else if (x.t === "classes") h = `<div class="field"><span>${esc(x.l)}</span><div class="togs">${C.classes.map((c) => `<label class="tog"><input type="checkbox" data-p="${path}" data-cls="${esc(c.name)}"${(v || []).includes(c.name) ? " checked" : ""}><span>${esc(c.name)}</span></label>`).join("")}</div></div>`;
    else {
      const inp = x.t === "select" ? `<select ${at}>${x.opts.map(([k, l]) => opt(k, l, val)).join("")}</select>`
        : x.t === "class" ? `<select ${at}>${opt("", "—", val)}${[...new Set([...C.classes.map((c) => c.name), val])].filter(Boolean).map((c) => opt(c, c, val)).join("")}</select>`
          : x.t === "area" ? `<textarea class="plainta" rows="${x.rows || 3}" ${at}${list ? ` ${P.attrs(kind, { multi: "line" })}` : ""}${ph}>${esc(val)}</textarea>`
            : `<input ${at} type="${x.t === "date" ? "date" : x.t === "num" ? "number" : "text"}"${x.t === "num" ? ' min="0" inputmode="numeric"' : ""}${list ? ` ${P.attrs(kind, { free: kind === "text" || kind === "why" })}` : ""}${ph} value="${esc(val)}">`;
      h = `<label class="field">${lab}${list ? P.box(inp) : inp}</label>${tip}`;
      if (x.nm) h += `<button type="button" class="lnk small fbtn" data-a="forms" data-path="${path}"${full(val) ? "" : " hidden"}>відмінки</button>`;
      if (x.fill && kidsOf(cur.f.gr).length) h += `<button type="button" class="lnk small" data-a="fillKids" data-k="${esc(x.k)}">взяти зі списку учнів (${kidsOf(cur.f.gr).length})</button>`;
    }
    return `<div class="fld${x.half ? " half" : ""}" data-key="${path}" data-sig="${esc(JSON.stringify([x, val, list]))}">${h}</div>${doubt(x, path, val)}`;
  }
  // вписане ім'я не збігається з жодним на сайті: підказка під полем. Поки в полі пишуть, не заважаємо — схожі імена показує список
  const checkName = (x, val) => (val && !(cur.mode === "fix" && JSON.stringify(cur.was.f || {}).includes(JSON.stringify(val))) ? Sp.checkField(ctx(), x, val) : null); // записане раніше вже не перевіряємо: люди могли звільнитися
  function doubt(x, path, val) {
    const el = document.activeElement, c = !(el && el.dataset && el.dataset.p === path) && checkName(x, val);
    if (!c || c.same) return "";
    const one = (n) => `<button type="button" class="lnk" data-a="setName" data-path="${path}" data-v="${esc(n)}">${esc(n)}</button>`;
    const t = c.gone ? "На сайті вказано, що ця людина вже не працює в ліцеї. Перевірте." : c.none ? "На сайті такого працівника немає. Перевірте, чи ім'я без помилок." : `Можливо, це ${c.near.map(one).join(" або ")}?`;
    return `<p class="doubt" data-key="${path}?" data-sig="${esc(t)}">${t}</p>`;
  }
  const full = (name) => String(name || "").trim().split(/\s+/).length > 1;
  const kidsOf = (gr) => J.pupils.filter((p) => String(M.grade(p.cls)) === String(gr)).sort((a, b) => M.byClass(a.cls, b.cls) || a.name.localeCompare(b.name, "uk"));
  function formHTML() {
    return fieldsOf(cur).map((x) => {
      if (x.t !== "rows") return fieldBox(x, x.k);
      const rows = cur.f[x.k] || [];
      return `<div class="rowsb" data-key="${x.k}" data-box>${rows.map((r, i) => `<div class="rowc${rows.length > 1 ? " many" : ""}" data-key="${x.k}.${i}" data-box>${rows.length > 1 || x.more ? `<div class="rowh" data-key="h" data-sig="${i}:${rows.length}"><b>${esc(i && x.more ? x.more : x.l)}${rows.length > 1 && !(x.more && !i) ? ` ${x.more ? (rows.length > 2 ? i : "") : i + 1}` : ""}</b>${rows.length > 1 && !(x.more && !i) ? `<button type="button" class="x" data-a="rowDel" data-k="${x.k}" data-i="${i}" aria-label="Прибрати">×</button>` : ""}</div>` : ""}${x.cols(r).map((c) => fieldBox(c, `${x.k}.${i}.${c.k}`)).join("")}</div>`).join("")}${x.one || (cur.mode === "fix" && cur.kind === "cert") ? "" : `<div class="rowadd" data-key="add" data-sig="${rows.length}:${J.pupils.length}"><button type="button" class="btn small" data-a="rowAdd" data-k="${x.k}">+ ${esc(x.add)}</button>${x.all && J.pupils.length ? `<button type="button" class="btn small" data-a="rowAll" data-k="${x.k}" aria-haspopup="menu">Увесь клас</button>` : ""}</div>`}</div>`;
    }).join("");
  }
  // оновити форму, не чіпаючи поле, у якому зараз пишуть: замінюємо лише ті поля, що змінилися
  function patch(o, n) {
    const old = new Map([...o.children].map((el) => [el.dataset.key, el])), typing = document.activeElement && document.activeElement.matches("input, select, textarea") ? document.activeElement : null; // кнопка у фокусі оновленню не заважає
    let prev = null;
    for (const el of [...n.children]) {
      const was = old.get(el.dataset.key);
      let use = el;
      if (was) {
        old.delete(el.dataset.key);
        if (was.hasAttribute("data-box") && el.hasAttribute("data-box")) { was.className = el.className; patch(was, el); use = was; } else if (was.dataset.sig === el.dataset.sig || was.contains(typing)) use = was;
      }
      const next = prev ? prev.nextElementSibling : o.firstElementChild;
      if (use !== next) o.insertBefore(use, next);
      if (was && use !== was) was.remove();
      prev = use;
    }
    old.forEach((el) => el.remove());
  }
  const bookOf = (d) => (d.kind === "cert" ? "cert" : d.g);
  const sxOf = (d) => (d.kind === "cert" ? S.csx || "" : M.letter(S, d.g)), pxOf = (d) => (d.kind === "cert" ? S.cpx || "" : ""); // після номера — літера, перед номером довідки — індекс справи
  const people = (d) => (d.kind === "cert" ? Math.max(1, (d.f.who || []).length) : 1);
  const numOf = (d) => Number(d.num) || M.nextNumber(J, bookOf(d), M.year(d) || Number(C.today.slice(0, 4)));
  function regLabel() {
    if (cur.mode === "fix") return "Зберегти зміни";
    const n = numOf(cur), k = people(cur);
    return `Зареєструвати № ${M.index(Object.assign(numbered(cur), { n: k > 1 ? `${n}–${n + k - 1}` : n }))}`;
  }
  function editor() {
    const t = tplOf(cur), fix = cur.mode === "fix", K = KIND[cur.kind], name = t ? `${K.one}: ${t.name.toLocaleLowerCase("uk-UA").replace("нмт", "НМТ")}` : K.one, re = cur.re && J.letters.find((r) => r.id === cur.re);
    Object.assign(cur, compose(cur));
    main.innerHTML = `<div class="page ed"><div class="edtop"><button type="button" class="btn ghost" data-a="back">← ${K.tab}</button><h2 tabindex="-1">${esc(fix ? `Виправити № ${M.index(cur)}` : name)}</h2>
      <div class="edacts"><button type="button" class="btn" data-a="word">Word</button><button type="button" class="btn" data-a="print">${fix ? "Друкувати" : "Надрукувати проєкт"}</button><button type="button" class="btn primary" data-a="reg" id="reg"></button></div></div>
      <div class="edcols"><form class="edform" autocomplete="off">
        ${fix ? `<div class="issue warn"><i class="dot"></i><div>Виправляйте, лише поки документ не підписано.${cur.kind === "order" ? " Підписаний наказ змінюють новим наказом." : ""}</div></div>` : ""}
        ${re && !fix ? `<div class="issue"><i class="dot"></i><div>${cur.kind === "letter" ? "Відповідь на" : "За документом"} № ${esc(M.index(re))} від ${M.dmy(re.date)}: «${esc(M.subject(re))}».${M.isDate(re.due) ? ` Строк — ${M.dmy(re.due)}.` : ""}${re.done ? "" : ` Після запису документ буде ${L.closed(re)}.`}</div></div>` : ""}
        <section class="panel"><div class="fgrid" id="meta"></div></section>
        ${t ? `<section class="panel"><div class="fgrid" id="form" data-box></div></section>` : ""}
        <div id="tips" class="issues"></div>
        <details class="panel moref"><summary>${cur.kind === "order" ? "Підпис, ознайомлення, примітка" : cur.kind === "letter" ? "Підпис, виконавець, примітка" : "Підпис, примітка"}</summary><div class="fgrid" id="extra"></div></details>
      </form><div class="edpaper pin"><div id="mbar"></div><p class="help" id="pnote"></p><div class="sheet" id="sheet"></div></div></div></div>`;
    metaHTML();
    extraHTML();
    refresh(true);
    watch($("#sheet"));
  }
  function metaHTML() {
    const letter = cur.kind === "letter", num = `<label class="field half"><span>Номер</span><span class="numf"><b id="mpx"></b><input type="number" id="mnum" min="1" inputmode="numeric" value="${esc(cur.mode === "fix" ? cur.n : cur.num || "")}"><b id="msx"></b></span></label>`;
    $("#meta").innerHTML = `<label class="field half"><span>Дата</span><input type="date" id="mdate" value="${esc(cur.date)}"></label>${letter ? "" : num}
      ${letter ? `<label class="field half"><span>Як надсилаємо</span><select id="mway">${L.waysOf("out").map(([k, l]) => opt(k, l, cur.way)).join("")}</select></label><label class="field half"><span>Індекс справи</span>${picked(`<input id="mix" autocomplete="off" placeholder="02-04" value="${esc(cur.ix || "")}">`, "cases", { of: String(M.year(cur) || "") })}</label>${num}<label class="field" id="maddrf"><span>Електронна адреса</span><input id="maddr" type="email" multiple autocomplete="off" value="${esc(cur.addr || "")}"></label>` : cur.kind === "cert" ? "" : `<label class="field"><span>Журнал</span><select id="mgr">${M.GROUPS.map((g) => opt(g.id, `${g.name}${g.keep ? ` (${g.keep})` : ""}`, cur.g)).join("")}</select></label>`}<p class="tip" id="mfirst" hidden></p>`;
  }
  function extraHTML() {
    const f = cur.f;
    $("#extra").innerHTML = `<label class="field"><span>Підписує</span><select id="esg">${opt("", `директор${C.dir ? `, ${V.short(C.dir)}` : ""}`, f.sg || "")}${C.deps.map((d) => opt(d.name, `в. о. директора, ${V.short(d.name)}`, f.sg || "")).join("")}</select></label>
      ${cur.kind === "order" ? `<label class="field"><span>Хто ознайомлюється з наказом (кожен з нового рядка)</span>${picked(`<textarea id="eack" class="plainta" rows="3">${esc((cur.ack || []).join("\n"))}</textarea>`, "people", { multi: "line" })}</label>` : ""}
      ${cur.kind === "letter" ? `<label class="field half"><span>Виконавець: хто готував лист</span>${picked(`<input id="eex" autocomplete="off" value="${esc(cur.ex || "")}">`, "people")}</label><label class="field half"><span>Його телефон</span><input id="etel" value="${esc(cur.tel || "")}"></label>` : ""}
      <label class="field"><span>Примітка в журналі</span><input id="enote" value="${esc(cur.note || "")}"></label>`;
  }
  // у записаному наказі змінили журнал (або вид відпустки, а з ним і журнал): номер і літера — за новим журналом; повернули назад — як було
  function moved() {
    const w = cur.was, back = cur.g === w.g;
    cur.sx = back ? w.sx : sxOf(cur);
    cur.n = back ? w.n : M.nextNumber(J, cur.g, M.year(cur) || w.y);
    if ($("#mnum")) $("#mnum").value = cur.n;
  }
  // перерахувати документ за полями й оновити форму, підказки та аркуш
  function refresh(all) {
    const g = cur.g;
    Object.assign(cur, compose(cur));
    if (cur.mode === "fix" && cur.g !== g) moved();
    const f = $("#form");
    if (f) { const t = document.createElement("div"); t.innerHTML = formHTML(); patch(f, t); }
    $("#tips").innerHTML = (cur.tips || []).map((x) => `<div class="issue"><i class="dot"></i><div>${esc(x)}</div></div>`).join("");
    const ack = $("#eack");
    if (ack && document.activeElement !== ack && cur.f.ack == null) ack.value = (cur.ack || []).join("\n");
    refreshTop();
    if (all || !document.activeElement || !document.activeElement.closest("[data-edit]")) paper();
  }
  function refreshTop() {
    const b = $("#reg");
    if (b) b.textContent = regLabel();
    if ($("#mnum")) {
      const y = M.year(cur) || Number(C.today.slice(0, 4)), hint = $("#mfirst");
      if (cur.mode === "draft") $("#mnum").placeholder = M.nextNumber(J, bookOf(cur), y);
      const px = cur.kind === "letter" ? cur.ix : cur.mode === "fix" ? cur.px : pxOf(cur);
      $("#msx").textContent = cur.mode === "fix" ? cur.sx : sxOf(cur);
      $("#mpx").textContent = px ? `${px}/` : "";
      if ($("#mgr")) $("#mgr").value = cur.g;
      if ($("#mix")) $("#mix").dataset.of = y;                      // справи — з номенклатури того року, що в даті
      if ($("#maddrf")) $("#maddrf").hidden = !["email", "edoc"].includes(cur.way);
      hint.hidden = cur.mode !== "draft" || M.inBook(J, bookOf(cur), y).length > 0;
      hint.textContent = `У цьому журналі за ${y} рік ще порожньо. Якщо в паперовому вже є записи, впишіть наступний номер.`;
    }
    const bar = $("#mbar");
    if (bar) { const h = !cur.man || !tplOf(cur) ? "" : `<div class="issue warn"><i class="dot"></i><div>${people(cur) > 1 ? "Для кількох людей текст складається за полями: зміни, зроблені на аркуші для однієї людини, тут не діють." : 'Текст змінено вручну, тож поля ліворуч на нього більше не впливають. <button type="button" class="lnk" data-a="again">Скласти заново за полями</button>'}</div></div>`; if (bar.dataset.on !== h) { bar.dataset.on = h; bar.innerHTML = h; } }
  }
  // документ для аркуша, друку й Word; довідки на кількох — усі разом
  function docOf(d, first) {
    if (d.kind !== "cert") return d.kind === "letter" ? L.docLetter(d, S) : M.docOrder(d, S);
    const rows = d.f && Array.isArray(d.f.who) && d.f.who.length > 1 && !d.n ? d.f.who : null, k = M.certKind(d.tpl), num = Number(d.num) || 0;
    const list = rows && k ? rows.map((r, i) => Object.assign({}, d, { n: num ? num + i : 0, px: pxOf(d), sx: sxOf(d), body: k.make(r, d.f, C, d.date).body.filter(Boolean).join("\n") })) : [d];
    return M.docCerts(first ? list.slice(0, 1) : list, S);
  }
  // проєкт показуємо вже з номером і датою, які він отримає, а друкуємо без них
  const numbered = (d) => (d.mode === "draft" ? Object.assign({}, d, { n: numOf(d), px: pxOf(d), sx: sxOf(d) }) : d);
  function paper() {
    const box = $("#sheet"), many = people(cur) > 1, edit = cur.mode !== "view" && !many;
    if (!box) return;
    const d = numbered(cur), doc = many && cur.mode === "draft" ? M.docCerts([Object.assign({}, d, { body: M.certKind(cur.tpl).make(cur.f.who[0], cur.f, C, cur.date).body.filter(Boolean).join("\n") })], S) : docOf(d, true);
    box.innerHTML = `<article class="paper doc" style="padding:${doc.margins.map((x) => x + "mm").join(" ")}">${X.html(doc, { edit })}</article>`;
    const p = $("#pnote");
    if (p) p.textContent = many ? `Так виглядатиме перша довідка, ще ${cnt(people(cur) - 1, "така сама", "такі самі", "таких самих")} — далі за списком.` : edit ? "Текст можна правити просто на аркуші. Жовтим позначено те, що ще не заповнено." : "";
  }
  // масштаб аркуша — за шириною колонки
  let ro = null;
  function watch(box) {
    if (ro) { ro.disconnect(); ro = null; }
    if (!box || typeof ResizeObserver !== "function") return;
    ro = new ResizeObserver(() => { if (box.isConnected) box.style.setProperty("--z", Math.min(1.15, box.clientWidth / 794).toFixed(4)); });
    ro.observe(box);
  }

  // ---------- проєкт зберігається сам ----------
  let saveT = 0;
  const booked = (j, d) => j[KIND[d.kind].list].some((r) => r.id === d.id);
  function touch() { cur.dirty = true; clearTimeout(saveT); saveT = setTimeout(flush, J.drafts.some((d) => d.id === cur.id) ? 400 : 0); } // новий проєкт — одразу
  const PICK = ["id", "kind", "tpl", "g", "gm", "date", "num", "f", "title", "body", "man", "note", "who", "what", "way", "ix", "addr", "re"];
  function flush() {
    clearTimeout(saveT); saveT = 0;
    if (!cur || cur.mode !== "draft" || !cur.dirty) return Promise.resolve();
    const rec = {};
    for (const k of PICK) if (cur[k] !== undefined) rec[k] = clone(cur[k]);
    cur.dirty = false;
    fresh.set(rec.id, rec);
    return St.change((j) => (booked(j, rec) ? null : M.put(j, "drafts", rec, Date.now())), "draft").then(() => { if (fresh.get(rec.id) === rec) fresh.delete(rec.id); }).catch(fail);
  }
  document.addEventListener("visibilitychange", () => { if (document.hidden) flush(); });
  function start(kind, tpl, more) {
    const d = KIND[kind].make(tpl, C, more || {});
    delete d.tips;
    fresh.set(d.id, d);
    go(`#proiekt/${d.id}`);
  }
  const has = (name) => J.pupils.find((p) => p.name === V.proper(name));
  // людину вписали чи вибрали: підставляємо її посаду, клас і дату народження, якщо їх не вписували самі (що підставлено, пам'ятає ak, для кого — of).
  // done — ім'я дописано: якщо це вже інша людина, міняємо все, що стояло для попередньої, — навіть вибране вручну
  function fillRow(o, done, key = "name", post = "post") {
    const name = V.proper(o[key]), was = o.of, listed = (n) => has(n) || C.staff.some((p) => p.name === n);
    const swap = done && was && full(name) && was !== name && ((listed(was) && listed(name)) || !(name.startsWith(was) || was.startsWith(name) || Sp.near([was], name, true).length)); // дописане чи виправлене ім'я — та сама людина
    const kid = has(name) || Object.assign({}, Sp.pastKids(ctx()).find((x) => x.v === name), { cls: "" }), auto = Object.assign({ post: o.ap }, o.ak); // хто вчився раніше, у того відома лише дата народження
    for (const [k, v] of [[post, C.postOf(name)], ["cls", kid.cls], ["born", kid.born]]) if (k in o && (v ? !o[k] || o[k] === auto[k] || swap : swap || (done && !name && o[k] === auto[k]))) { o[k] = v || ""; o.ak = Object.assign({}, o.ak, { [k]: o[k] }); }
    if (done && full(name)) o.of = name;
  }
  function fillFor(p, done) {
    const x = fieldAt(p) || {}, o = p.endsWith(".name") ? getp(cur.f, p.slice(0, -5)) : cur.f;
    if (x.t === "corr") fillCorr(o, done); else if (p.endsWith(".name")) fillRow(o, done); else if (x.post) fillRow(o, done, x.k, x.post);
  }
  // ім'я вписано, з поля вийшли: пишемо його так, як на сайті, й перевіряємо
  function settle(el) {
    const p = el.dataset.p, x = p && fieldAt(p), id = cur.id;
    if (!x || !["person", "pupil", "any", "corr"].includes(x.t)) return;
    const c = checkName(x, el.value);
    if (c && c.same) { setp(cur.f, p, c.same); el.value = c.same; }
    fillFor(p, true);
    touch();
    still(() => { if (cur && cur.id === id && cur.mode !== "view") refresh(); });
  }
  // форма не має зсунутися, поки натиснуто кнопку миші: клік не влучив би туди, куди цілили
  let down = false, later = [];
  const still = (fn) => { if (down) later.push(fn); else setTimeout(fn, 0); };
  document.addEventListener("pointerdown", () => { down = true; }, true);
  for (const t of ["pointerup", "pointercancel"]) document.addEventListener(t, () => { const l = later; down = false; later = []; if (l.length) setTimeout(() => l.forEach((fn) => fn()), 0); }, true);
  // вибрано адресата листа: адреси, справа й спосіб — як у попередньому листуванні з ним. Вписане самим секретарем (mine) не чіпаємо
  const mine = (k) => { cur.ak = Object.assign({}, cur.ak, { [k]: null }); };
  function fillCorr(row, done) {
    const x = L.known(J, row.name, M.year(cur) || Number(C.today.slice(0, 4))), a = cur.ak || {};
    if (x.adr ? !row.adr || row.adr === row.aa : done && row.aa && row.adr === row.aa) { row.adr = x.adr || ""; row.aa = row.adr; }
    if (cur.re || !cur.f.whom || row !== cur.f.whom[0]) return;
    if (done && !x.addr && a.addr && cur.addr === a.addr) { cur.addr = ""; if ($("#maddr")) $("#maddr").value = ""; } // адреса попереднього адресата новому не підходить
    for (const [k, id] of [["addr", "#maddr"], ["ix", "#mix"], ["way", "#mway"]]) if (x[k] && (!cur[k] || cur[k] === a[k] || (k !== "addr" && a[k] === undefined))) { cur[k] = x[k]; cur.ak = Object.assign({}, cur.ak, { [k]: x[k] }); if ($(id)) $(id).value = x[k]; }
  }
  main.addEventListener("input", (e) => {
    const el = e.target;
    if (!cur) {
      if (LU.input(el) || NU.input(el) || ZU.input(el)) return;
      if (el.id === "q") { ui.q = el.value; ui.shown = 60; book(); } else if (el.id === "cq") { ui.cq = el.value; ui.shown = 60; cbook(); } else if (el.id === "pq") { ui.pq = el.value; const at = el.selectionStart; pupilsView(); const n = $("#pq"); n.focus(); n.setSelectionRange(at, at); }
      return;
    }
    const ed = el.closest("[data-edit]");
    if (ed) { cur[ed.dataset.edit] = X.read(ed); cur.man = true; touch(); refreshTop(); return; }
    if (el.dataset.p) {
      const p = el.dataset.p, was = getp(cur.f, p), o = p.endsWith(".name") ? getp(cur.f, p.slice(0, -5)) : (fieldAt(p) || {}).post ? cur.f : null;
      if (o && o.of === undefined && full(was)) o.of = V.proper(was);
      if (el.dataset.cls) { const l = new Set(getp(cur.f, p) || []); if (el.checked) l.add(el.dataset.cls); else l.delete(el.dataset.cls); setp(cur.f, p, [...l].sort(M.byClass)); } else { const v = el.type === "checkbox" ? el.checked : el.value; setp(cur.f, p, el.dataset.auto != null && v === el.dataset.auto ? "" : v); }
      fillFor(p);
      const fb = $(".fbtn", el.closest(".fld")); if (fb) fb.hidden = !full(el.value);
      touch(); refresh();
    } else if (el.id === "mdate") { cur.date = el.value; touch(); refresh(); } else if (el.id === "mnum") { if (cur.mode === "fix") cur.n = Number(el.value) || 0; else cur.num = Number(el.value) || 0; touch(); refreshTop(); paper(); } else if (el.id === "mgr") { cur.g = el.value; cur.gm = true; if (cur.mode === "fix") moved(); touch(); refresh(); } else if (el.id === "esg") { cur.f.sg = el.value; touch(); refresh(); } else if (el.id === "eack") { cur.f.ack = el.value; touch(); refresh(); } else if (el.id === "enote") { cur.note = el.value; touch(); } else if (el.id === "mway") { cur.way = el.value; mine("way"); touch(); refresh(); } else if (el.id === "mix") { cur.ix = el.value.trim(); mine("ix"); touch(); refreshTop(); paper(); } else if (el.id === "maddr") { cur.addr = el.value.trim(); touch(); } else if (el.id === "eex") { cur.f.ex = el.value; touch(); refresh(); } else if (el.id === "etel") { cur.f.tel = el.value; touch(); refresh(); }
  });
  main.addEventListener("change", (e) => {
    const el = e.target;
    if (!cur && (LU.change(el) || NU.change(el) || ZU.change(el))) return;
    if (cur && el.dataset.p) settle(el);
    if (el.id === "yr") { ui.year = +el.value; ui.shown = 60; book(); } else if (el.id === "gr") { ui.g = el.value; ui.shown = 60; book(); } else if (el.id === "cyr") { ui.cy = +el.value; cbook(); }
  });
  main.addEventListener("submit", (e) => e.preventDefault());
  main.addEventListener("toggle", (e) => { const c = e.target.dataset && e.target.dataset.c; if (c && !ui.pq) { if (e.target.open) ui.open.add(c); else ui.open.delete(c); } }, true);
  // аркуш: вставляємо лише текст, без чужого оформлення; після правок абзаци знову стають рівними
  main.addEventListener("paste", (e) => { if (!e.target.closest || !e.target.closest("[data-edit]")) return; e.preventDefault(); const one = e.target.closest('[data-edit="title"]'), t = (e.clipboardData.getData("text/plain") || "").replace(/\r/g, ""); document.execCommand("insertText", false, one ? t.replace(/\s*\n\s*/g, " ") : t); });
  main.addEventListener("beforeinput", (e) => { if (/^format/.test(e.inputType) && e.target.closest("[data-edit]")) e.preventDefault(); });
  main.addEventListener("focusout", (e) => { const ed = e.target.closest && e.target.closest("[data-edit]"); if (ed && cur && cur.man) setTimeout(() => { if (cur && !(document.activeElement && document.activeElement.closest("[data-edit]"))) paper(); }, 0); });

  // ---------- запис у журнал ----------
  let writing = false;
  async function reg() {
    if (writing) return;
    const b = $("#reg");
    writing = b.disabled = true;
    try { await write(); } finally { writing = b.disabled = false; }
  }
  async function write() {
    const me = cur;
    if (!(await BU.ready())) { toast("Спершу введіть пароль бази: номер береться з неї", 5000); return; }
    await hold(() => St.fresh());                                 // тим часом хтось міг записати документ з іншого комп'ютера
    if (cur !== me) return;                                       // поки чекали, відкрили інший документ
    const o = compose(cur), K = KIND[o.kind], cert = o.kind === "cert", letter = o.kind === "letter", g = bookOf(o), y = M.year(o), bad = [];
    if (y < 2000 || y > Number(C.today.slice(0, 4)) + 1) { toast(y ? "Перевірте рік у даті" : "Вкажіть дату"); $("#mdate").focus(); return; }
    const texts = cert && people(o) > 1 ? o.f.who.map((r) => M.certKind(o.tpl).make(r, o.f, C, o.date).body.join("\n")) : [`${o.title || ""}\n${o.body}`];
    const holes = texts.filter((t) => /_{4,}/.test(t)).length;
    if (letter && !o.who) bad.push("Не вказано, кому лист.");
    if (letter && o.ix && !M.inNom(J, o.ix, y)) bad.push(`Справи ${esc(o.ix)} немає в номенклатурі на ${y} рік.`);
    if (holes) bad.push(texts.length > 1 ? `Не все заповнено: ${cnt(holes, "довідка", "довідки", "довідок")} з ${texts.length}.` : "У тексті є незаповнені місця, на аркуші їх видно жовтим.");
    for (const { x, p } of allFields(o)) { const v = getp(o.f, p), c = checkName(x, v); if (c && (c.gone || c.near)) bad.push(c.gone ? `${esc(v)}: на сайті вказано, що ця людина вже не працює в ліцеї.` : `Ім'я «${esc(v)}» схоже на «${esc(c.near[0])}», яке вже є ${x.t === "person" ? "в списку працівників" : "в списку"}. Чи немає помилки?`); }
    const n = cur.mode === "fix" ? Number(cur.n) : numOf(o), list = M.inBook(J, g, y).filter((r) => r.id !== o.id), sx = cur.mode === "fix" ? cur.sx : sxOf(o);
    if (!(n > 0)) { toast("Вкажіть номер"); $("#mnum").focus(); return; }
    const last = n + (cur.mode === "fix" ? 1 : people(o)) - 1, twin = list.find((r) => r.n >= n && r.n <= last), before = list.filter((r) => r.n < n).sort((a, b) => b.n - a.n)[0], after = list.filter((r) => r.n > last).sort((a, b) => a.n - b.n)[0];
    if (cur.mode === "fix" && !cert && g !== cur.was.g) {
      const w = cur.was, hole = M.inBook(J, w.g, w.y).some((r) => r.n > w.n);
      bad.push(`${K.one} перейде в журнал «${esc(bookName(g))}»: був № ${esc(M.index(w))}, буде № ${esc(M.index(Object.assign({}, o, { n, sx: sx || "" })))}.${hole ? ` У попередньому журналі лишиться пропуск на місці № ${esc(M.index(w))}.` : ""}`);
    }
    if (twin) bad.push(`Номер ${esc(M.index(twin))} уже є: «${esc(twin.title || twin.who || "")}» від ${M.dmy(twin.date)}.`);
    if (before && before.date > o.date) bad.push(`Дата раніша, ніж у № ${esc(M.index(before))} (${M.dmy(before.date)}).`);
    if (after && after.date < o.date) bad.push(`Дата пізніша, ніж у № ${esc(M.index(after))} (${M.dmy(after.date)}).`);
    if (bad.length && !(await ask("Перевірте перед записом", `<ul class="changes">${bad.map((x) => `<li>${x}</li>`).join("")}</ul>`, cur.mode === "fix" ? "Усе одно зберегти" : "Усе одно записати"))) return;
    // номер вписали самі, а його щойно взяли на іншому комп'ютері
    const free = (j) => { const t = !twin && M.inBook(j, g, y).find((r) => r.id !== o.id && r.n >= n && r.n <= last); if (t) throw new Error(`№ ${M.index(t)} щойно взяли для іншого документа: «${t.title || t.who || M.subject(t)}». Перевірте номер.`); };
    if (cur.mode === "fix") {
      const was = cur.was, r = Object.assign({}, was);
      for (const k of ["date", "g", "gm", "sx", "f", "title", "body", "man", "note", "ack", "ctl", "resp", "what", "who", "sign", ...(letter ? ["way", "ix", "addr", "ex", "tel"] : [])]) if (o[k] !== undefined) r[k] = clone(o[k]);
      r.n = n; r.y = y;
      if (cert) r.cls = (r.f.who && r.f.who[0] && r.f.who[0].cls) || "";
      cur.dirty = false;
      const same = n === was.n && y === was.y && (cert || g === was.g), put = (j) => { if (!same) free(j); return M.put(j, K.list, r, Date.now()); };
      let why = "";
      try { if (same) await St.change(put); else why = await issue(put); } catch (e) { cur.dirty = true; throw e; }
      ui.just = `Зміни збережено.${unsure(why)}`;
      go(`#${K.hash}/${r.id}`);
      return;
    }
    clearTimeout(saveT); saveT = 0;
    let recs = [], why;
    cur.dirty = false;
    try { why = await issue((j) => { if (booked(j, o)) throw new Error("Цей проєкт уже записано в журнал: в іншій вкладці чи на іншому комп'ютері."); if (Number(o.num) > 0) free(j); const at = Date.now(), r = K.register(j, clone(o), M.context(j, D), at, Number(o.num) || 0); recs = r.recs; return o.re && !letter ? L.close(r.J, o.re, { date: o.date, text: "", id: recs[0].id }, at) : r.J; }); } catch (e) { if (cur) touch(); throw e; }
    St.persist();
    fresh.delete(o.id);
    const one = recs.length === 1;
    ui.batch = one ? null : recs.map((r) => r.id);
    const scan = letter && o.way === "email" ? ` Підписаний скануйте й надішліть${o.addr ? ` на ${o.addr}` : ""}.` : "", src = o.re && J.letters.find((x) => x.id === o.re && x.done && x.done.id === recs[0].id);
    ui.just = one ? `Записано в журнал: ${K.one.toLocaleLowerCase("uk-UA")} № ${M.index(recs[0])}.${cert ? "" : " Роздрукуйте й дайте на підпис."}${scan}${src ? ` Документ № ${M.index(src)} ${L.closed(src)}.` : ""}${unsure(why)}` : "";
    if (!one && why) toast(unsure(why).trim(), 9000);
    history.replaceState(null, "", one ? `#${K.hash}/${recs[0].id}` : "#dovidky");
    route();
    if (o.kind === "order") kidsAfter(recs[0]);
  }
  async function kidsAfter(rec) {
    const ch = M.pupilChanges(J, rec, C.classes);
    if (!ch.length) return;
    const by = { add: "Додати або оновити", del: "Вилучити", up: rec.tpl === "grad" ? "Перевести до 10 класу" : "Перевести до наступного класу" }[ch[0].do];
    if (await ask("Оновити список учнів?", `<p>${by}: ${ch.length > 3 ? cnt(ch.length, "учня", "учнів", "учнів") : esc(ch.map((c) => `${c.name}${c.cls ? `, ${c.cls}` : ""}`).join("; "))}.</p>`, "Оновити список")) { await St.change((j) => M.applyPupils(j, ch, Date.now())); toast("Список учнів оновлено"); }
  }

  // ---------- записаний документ ----------
  const lastIn = (r, kind, j = J) => r.n > 0 && !M.inBook(j, kind === "cert" ? "cert" : r.g, r.y).some((x) => x.n > r.n);
  function viewDoc() {
    const r = cur, K = KIND[r.kind], text = !!r.body, dl = (l, v) => (v ? `<dt>${l}</dt><dd>${esc(v)}</dd>` : ""), box = r.kind === "order" ? M.caseOf(J, r.g, r.y) : r.kind === "letter" && r.ix ? M.caseList(J, r.y).list.find((c) => c.ix === r.ix) : null, src = J.letters.find((x) => x.done && x.done.id === r.id);
    const own = r.kind === "cert" ? dl("Кому", [r.who, r.cls].filter(Boolean).join(", ")) + dl("Про що", r.what)
      : r.kind === "letter" ? dl("Журнал", bookName(r.g)) + dl("Кому", r.who) + dl("Електронна адреса", r.addr) + dl("Заголовок", r.title) + dl("Як надсилаємо", L.WAYS[r.way]) + dl("Виконавець", M.names(r.ex))
        : dl("Журнал", bookName(r.g)) + dl("Заголовок", r.title) + dl("Контроль", r.ctl) + dl("Відповідальні", r.resp) + dl("Ознайомлюються", (r.ack || []).map((n) => V.short(n)).join(", "));
    main.innerHTML = `<div class="page ed"><div class="edtop"><button type="button" class="btn ghost" data-a="back">← ${K.tab}</button><h2 tabindex="-1">${K.one} № ${esc(M.index(r))}</h2>${r.off ? '<span class="tag red">анульовано</span>' : ""}
      <div class="edacts"><button type="button" class="btn" data-a="base">Взяти за основу</button>${text ? '<button type="button" class="btn" data-a="word">Word</button><button type="button" class="btn primary" data-a="print">Друкувати</button>' : ""}</div></div>
      <div class="edcols"><div class="edform">${ui.just ? `<div class="issue ok"><i class="dot"></i><div>${ui.just.split(/(?<=\.) (?=[А-ЯІЇЄҐ])/).map((x, i) => (i ? esc(x) : `<b>${esc(x)}</b>`)).join(" ")}</div></div>` : ""}
        <section class="panel"><dl class="facts">${dl("Дата", M.dmy(r.date))}${own}${src ? dl(r.kind === "letter" ? "Відповідь на" : "За документом", `№ ${M.index(src)} від ${M.dmy(src.date)}: ${M.subject(src)}`) : ""}${box ? dl("Підшити до справи", `${box.ix} ${box.name}`) : ""}${dl("Примітка", M.noteOf(r))}</dl>
        <div class="row"><button type="button" class="btn small" data-a="fix">Виправити</button>${r.off ? '<button type="button" class="btn small" data-a="offBack">Скасувати анулювання</button>' : '<button type="button" class="btn small" data-a="off">Анулювати</button>'}${lastIn(r, r.kind) ? '<button type="button" class="btn small danger" data-a="del">Вилучити запис</button>' : ""}</div></section></div>
      <div class="edpaper">${text ? '<div class="sheet" id="sheet"></div>' : `<p class="muted">Текст цього наказу складено не тут, у журналі лише запис.</p>`}</div></div></div>`;
    ui.just = "";
    if (text) { paper(); watch($("#sheet")); }
  }
  // документ анульовано чи вилучено: те, на що ним відповіли, знову на контролі; анулювання скасували — знову виконано
  const annul = (r, kind, off) => St.change((j) => { const at = Date.now(), x = Object.assign({}, r, { off }); if (!off) delete x.off; const n = M.put(j, KIND[kind].list, x, at); return off ? L.reopen(n, r.id, at) : r.re ? L.close(n, r.re, { date: r.date, text: "", id: r.id }, at) : n; });
  async function removeRec(r, kind) {
    if (!(await ask("Вилучити запис?", `<p>№ ${esc(M.index(r))} від ${M.dmy(r.date)} зникне з журналу, а номер звільниться. Це останній номер, тож пропуску не буде.</p>`, "Вилучити", "danger"))) return false;
    const why = await issue((j) => {
      const list = KIND[kind].list, q = j[list].find((x) => x.id === r.id), at = Date.now();
      if (!q) return null;
      if (!lastIn(q, kind, j)) throw new Error("Після цього запису вже є новіші, тож вилучати його не можна. Анулюйте: номер лишиться в журналі з позначкою.");
      return L.reopen(M.drop(j, list, r.id, at), r.id, at);
    });
    if (why) toast(`${why}, тож запис вилучено поки що лише на цьому комп'ютері.`, 7000);
    return true;
  }
  function offDialog(r, kind) {
    dialog(`Анулювати № ${M.index(r)}`, `<p class="help">Номер лишиться в журналі з позначкою «анульовано». Так роблять, коли документ не підписали або зіпсували. ${kind === "order" ? " Підписаний наказ скасовують новим наказом." : ""}</p><label class="field"><span>Причина</span><input id="ofw" placeholder="${kind === "letter" && M.mailKind(r.g) !== "out" ? "записано двічі" : "не підписано"}"></label>`,
      [{ label: "Скасувати" }, { label: "Анулювати", cls: "danger", action: async () => { await annul(r, kind, { date: C.today, text: $("#ofw", dlg).value.trim() }); if (cur) route(); else render(); } }]);
  }
  // готовий наказ: лише рядок журналу
  function readyDialog(r) {
    const x = r || { g: "o", date: C.today, title: "Про ", ctl: "", resp: "", note: "" };
    dialog(r ? `Виправити запис № ${M.index(r)}` : "Записати готовий наказ", `<p class="help">Для наказу, який уже складено деінде: у журналі буде лише запис, без тексту.</p><div class="fgrid"><label class="field"><span>Журнал</span><select id="rg">${M.GROUPS.map((g) => opt(g.id, g.name, x.g)).join("")}</select></label><label class="field half"><span>Номер</span><input id="rn" type="number" min="1" value="${esc(x.n || "")}"></label><label class="field half"><span>Дата</span><input id="rd" type="date" value="${esc(x.date)}"></label><label class="field"><span>Заголовок</span><input id="rt" value="${esc(x.title)}"></label><label class="field half"><span>Контроль</span>${picked(`<input id="rc" value="${esc(x.ctl)}" placeholder="Лісова О. П.">`, "short")}</label><label class="field half"><span>Відповідальні</span>${picked(`<input id="rr" value="${esc(x.resp)}">`, "short", { multi: "," })}</label><label class="field"><span>Примітка</span><input id="ro" value="${esc(x.note)}"></label></div>`,
      [{ label: "Скасувати" }, { label: r ? "Зберегти" : "Записати", cls: "primary", action: async () => {
        const v = (id) => $(id, dlg).value.trim(), g = v("#rg"), date = v("#rd"), y = Number(date.slice(0, 4));
        if (!M.isDate(date)) throw new Error("Вкажіть дату.");
        if (v("#rt").length < 5) throw new Error("Впишіть заголовок наказу.");
        const typed = Number(v("#rn")), rec = Object.assign({ id: M.newId(), tpl: "", f: {}, body: "", ack: [] }, r, { g, y, sx: r && r.g === g ? r.sx : M.letter(S, g), date, title: v("#rt"), ctl: v("#rc"), resp: v("#rr"), note: v("#ro") });
        const put = (j) => {
          rec.n = typed || M.nextNumber(j, g, y);
          if (M.inBook(j, g, y).some((o) => o.n === rec.n && o.id !== rec.id)) throw new Error(`Номер ${rec.n}${M.letter(S, g)} у цьому журналі вже є.`);
          return M.put(j, "orders", rec, Date.now());
        };
        const why = r && r.n === typed && r.g === g && r.y === y ? (await St.change(put), "") : await issue(put);
        toast(`${r ? "Запис виправлено" : `Записано № ${rec.n}${M.letter(S, g)}`}${why ? `.${unsure(why)}` : ""}`, why ? 9000 : 0);
        if (r) route();
      } }], (d) => { const s = () => { $("#rn", d).placeholder = M.nextNumber(J, $("#rg", d).value, Number($("#rd", d).value.slice(0, 4)) || 0); }; s(); $("#rg", d).onchange = s; $("#rd", d).onchange = s; });
  }
  function based(r, kind) {
    const f = clone(r.f || {}), t = KIND[kind].tpl(r.tpl), d = { id: M.newId(), kind, tpl: r.tpl, g: r.g || "", gm: r.gm, date: C.today, f, title: r.title || "", body: r.body || "", man: !!r.man || !t, note: "" };
    if (kind === "letter") Object.assign(d, { way: r.way, ix: r.ix, addr: r.addr }, r.man ? {} : { f: Object.assign(f, "rn" in f ? { rn: "", rd: "" } : {}) }); // відповідь на інший лист — інший і номер
    else if (!t) { d.tpl = kind === "cert" ? "free" : `${r.g === "o" || !r.g ? "o" : r.g}-free`; d.f = Object.assign((kind === "cert" ? M.certKind("free") : M.template(d.tpl)).init(C), { about: (r.title || "").replace(/^Про\s+/, "") }); if (!r.body) d.man = false; }
    fresh.set(d.id, Object.assign(d, { dirty: true }));
    go(`#proiekt/${d.id}`);
  }

  // ---------- друк, Word, Excel ----------
  const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document", XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  const printable = (d) => (d.mode === "draft" ? Object.assign({}, d, { n: 0, num: 0, px: pxOf(d), sx: sxOf(d) }) : d);
  const word = (doc, name) => { download(`${name}.docx`, window.ZaminyDocx.build(doc), DOCX); toast("Документ Word завантажено"); };
  const excel = (book, name) => { download(`${name}.xlsx`, window.ZaminyXlsx.build(book), XLSX); toast("Книгу Excel завантажено"); };
  function curBook() {
    if (ui.view === "certs") return { y: ui.cy, g: ["cert"], name: "довідок" };
    const l = ui.view === "letters", y = l ? ui.ly : ui.year, one = l ? ui.lg : ui.g;
    return { y, g: one === "all" ? (l ? M.MAIL : M.GROUPS).map((g) => g.id).filter((g) => M.inBook(J, g, y).length) : [one], name: l ? "листів" : "наказів" };
  }
  // журнали вибраних груп один за одним, кожен із нової сторінки
  function bookDoc() {
    const { y, g } = curBook(), docs = g.map((x) => M.docBook(J, x, y, S));
    return docs.length ? Object.assign({}, docs[0], { blocks: docs.flatMap((d, i) => d.blocks.map((b, k) => (i && !k ? Object.assign({}, b, { brk: true }) : b))) }) : null;
  }
  function printBook() { const d = bookDoc(); if (d) printDoc(d); else toast("Журнал порожній"); }
  function xlsBook() {
    const { y, g, name } = curBook(), book = M.bookSheets(J, y, ui.view === "letters" ? (g.length ? g : ["in"]) : ui.view === "certs" ? "cert" : ui.g === "all" ? "" : g[0]);
    excel(book, `Журнал ${name} ${y}`);
  }
  // Ctrl+P і друк із меню браузера — теж аркуш документа чи журнал, а не сторінка. Після кнопки «Друкувати» аркуш уже готовий
  let printed = -1e9;
  window.addEventListener("beforeprint", () => { const d = performance.now() - printed < 1500 ? null : cur ? cur.body && docOf(printable(cur)) : ui.view === "noms" ? NU.doc() : ui.view === "zgody" ? ZU.doc() : ui.view !== "pupils" && bookDoc(); if (d) X.prepare(d); });
  window.addEventListener("beforeunload", (e) => { if (saveT) flush(); else if (!(cur && cur.mode === "fix" && cur.dirty)) return; e.preventDefault(); e.returnValue = ""; });
  function printDoc(doc) { printed = performance.now(); X.print(doc); printed = performance.now(); }

  // ---------- налаштування, відмінки, файл журналу ----------
  function settingsDialog() {
    const val = (k) => esc(S[k]), dir = S.dir || C.dir;
    dialog("Бланк і нумерація", `<div class="fgrid"><label class="field"><span>Назва ліцею на бланку (рядками)</span><textarea id="sh" class="plainta" rows="2">${val("head")}</textarea></label>
      <label class="field half"><span>Місце складання</span><input id="scity" value="${val("city")}"></label><label class="field half"><span>Розмір шрифту наказів</span><select id="ssize">${[12, 13, 14].map((n) => `<option${Number(S.size) === n ? " selected" : ""}>${n}</option>`).join("")}</select></label>
      <label class="field half"><span>Хто підписує: посада</span>${picked(`<input id="spost" value="${val("post")}">`, "signer")}</label><label class="field half"><span>Прізвище, ім'я, по батькові</span>${picked(`<input id="sdir" value="${esc(dir)}">`, "people")}</label>
      <fieldset class="pick full"><legend>Літери в номерах наказів</legend><div class="letters">${M.GROUPS.map((g) => `<label class="field"><span>${g.name}</span><input data-sx="${g.id}" value="${esc(M.letter(S, g.id))}" placeholder="без літери"></label>`).join("")}<label class="field"><span>Довідки</span><input id="scsx" value="${val("csx")}" placeholder="без літери"></label></div></fieldset>
      <fieldset class="pick full"><legend>Довідки</legend><label class="field"><span>Індекс справи перед номером, за номенклатурою справ</span>${picked(`<input id="scpx" value="${val("cpx")}" placeholder="02-04">`, "cases")}</label><small class="tip">Тоді номер буде таким: 02-04/15. Порожньо — просто 15.</small><label class="field"><span>Кутовий штамп: рядки під назвою</span><textarea id="sinfo" class="plainta" rows="4">${val("info")}</textarea></label>
      <label class="chk"><input type="checkbox" id="sown"${S.own ? " checked" : ""}> Ставимо свій кутовий штамп — лишати для нього порожнє місце</label><label class="chk"><input type="checkbox" id="stwo"${S.two ? " checked" : ""}> Дві довідки на аркуші А4, з лінією відрізу</label><label class="chk"><input type="checkbox" id="smp"${S.mp ? " checked" : ""}> Місце для печатки (М. П.)</label></fieldset>
      <label class="field"><span>Ліцей у тексті: «навчається в класі…» (чого?)</span><input id="sgen" value="${val("gen")}"></label><label class="field"><span>«навчається в…» (чому?)</span><input id="sloc" value="${val("loc")}"></label></div>`,
    [{ label: "Скасувати" }, { label: "Зберегти", cls: "primary", action: async () => {
      const v = (id) => $(id, dlg).value.trim(), sx = lettersOf(dlg);
      const site = M.context(Object.assign({}, J, { settings: {} }), D).dir, d = V.proper(v("#sdir"));
      const next = { head: v("#sh"), info: v("#sinfo"), city: v("#scity"), post: v("#spost") || "Директор", dir: d === site ? "" : d, size: Number(v("#ssize")), sx, cpx: v("#scpx").replace(/[\s/]+$/, ""), csx: v("#scsx"), own: $("#sown", dlg).checked, two: $("#stwo", dlg).checked, mp: $("#smp", dlg).checked, gen: v("#sgen"), loc: v("#sloc") };
      await St.change((j) => M.tune(j, next, Date.now()));
      toast("Збережено");
      if (cur) { if (cur.mode === "view") render(); else { extraHTML(); refresh(true); } }
    } }]);
  }
  // літери в номерах з поля [data-sx]; літери журналів, яких у цьому вікні немає, лишаються; типові не записуємо
  function lettersOf(d) {
    const sx = Object.assign({}, S.sx);
    $$("[data-sx]", d).forEach((i) => { const g = i.dataset.sx, x = i.value.trim(); if (x === (M.mail(g) || M.group(g)).sx) delete sx[g]; else sx[g] = x; });
    return sx;
  }
  // відмінки імені й посади: виправлене запам'ятовується для всіх наступних документів
  function formsDialog(path) {
    const name = V.proper(getp(cur.f, path)), row = getp(cur.f, path.slice(0, -5)) || {}, post = V.lowFirst(row.post || ""), fix = S.forms || {}, F = [["r", "кого? чого?"], ["d", "кому? чому?"], ["z", "кого? що?"]];
    const cell = (k, c, v) => `<input data-f="${k}" data-c="${c}" value="${esc(v)}" aria-label="${k === "name" ? "Ім'я" : "Посада"}: ${F.find((x) => x[0] === c)[1]}">`;
    dialog("Відмінки", `<p class="help">Виправте, якщо програма помилилася. Форми запам'ятаються для всіх наступних наказів і довідок.</p><label class="field inline"><span>Рід</span><select id="fg">${opt("m", "чоловічий", V.gender(name, fix) || "m")}${opt("f", "жіночий", V.gender(name, fix) || "m")}</select></label><div class="formst">${F.map(([c, l]) => `<div class="field"><span>${l}</span>${cell("name", c, V.name(name, c, fix))}${post ? cell("post", c, V.post(post, c, fix)) : ""}</div>`).join("")}</div>`,
      [{ label: "Скасувати" }, { label: "Зберегти", cls: "primary", action: async () => {
        const g = $("#fg", dlg).value, clean = {}, base = (k, c) => (k === "name" ? V.name(name, c, { [name]: { g } }) : V.post(post, c)), forms = Object.assign({}, fix);
        for (const k of ["name", "post"]) { const o = {}; $$(`[data-f="${k}"]`, dlg).forEach((i) => { const x = i.value.trim().replace(/\s+/g, " "); if (x && x !== base(k, i.dataset.c)) o[i.dataset.c] = x; }); clean[k] = o; }
        if (V.gender(name) !== g) clean.name.g = g;
        const set = (key, o) => { if (Object.keys(o).length) forms[key] = o; else delete forms[key]; };
        set(name, clean.name); if (post) set(`посада: ${post}`, clean.post);
        await St.change((j) => M.tune(j, { forms }, Date.now()));
        if (cur) refresh();
      } }], (d) => { $("#fg", d).onchange = () => { const g = $("#fg", d).value; $$('[data-f="name"]', d).forEach((i) => { i.value = V.name(name, i.dataset.c, { [name]: { g } }); }); }; });
  }
  function saveCopy() { download(`Журнал секретаря ${C.today}.json`, JSON.stringify(J, null, 1), "application/json"); St.copied(); toast("Копію збережено в «Завантаження». Перенесіть її на флешку."); }
  function addCopy() {
    const i = document.createElement("input");
    i.type = "file"; i.accept = ".json,application/json";
    i.onchange = async () => { try { const f = i.files[0]; if (!f) return; const r = await St.adopt(await f.text()); render(); toast(`Додано: наказів ${Math.max(0, r.orders)}, довідок ${Math.max(0, r.certs)}, листів ${Math.max(0, r.letters)}, учнів ${Math.max(0, r.pupils)}${r.noms > 0 ? `, номенклатур ${r.noms}` : ""}${r.zgody > 0 ? `, згод ${r.zgody}` : ""}`, 5000); } catch (e) { fail(e); } };
    i.click();
  }
  function fileDialog() {
    const s = St.state(), ok = s.file === "ok", on = inBase();
    if (s.guest) { dialog("Де лежить журнал", "<p>Журнал — у базі секретаря. На цьому комп'ютері після закриття вкладки нічого не лишиться.</p>", [{ label: "Закрити", cls: "primary" }]); return; }
    dialog("Де лежить журнал", `<p>${on ? "Журнал — у базі секретаря й у цьому браузері." : ""} ${s.file === "none" ? (on ? "" : "Зараз журнал — у цьому браузері.") : `Файл журналу: <b>${esc(s.name)}</b>${ok ? `, записано ${when(s.at)}` : ""}.`} ${s.copy ? `Остання копія — ${when(s.copy)}.` : ""}</p>
      ${on ? `<p class="help">Кожна зміна записується всюди. У базі журнал зашифровано, а на цьому комп'ютері й у файлі — ні, тож і сам комп'ютер має відкриватися з паролем.</p>
      <p class="help">Щоб працювати на іншому комп'ютері, відкрийте там цю сторінку й введіть пароль бази. Файл і копія — на випадок, якщо з базою щось станеться.</p>` : `<p class="help">Сторінка записує кожну зміну і в браузер, і у файл. Дані учнів і працівників лишаються на комп'ютері: на сайт і в GitHub, де їх міг би знайти сторонній, вони не потрапляють. Тому копію раз на місяць варто класти на флешку й тримати її там, де й інші документи.</p>
      <p class="help">Щоб працювати на іншому комп'ютері, перенесіть туди файл і відкрийте його кнопкою «Відкрити файл». Записи з обох комп'ютерів зведуться.</p>`}
      ${s.can ? "" : '<p class="help">Записувати файл сам уміє лише Chrome чи Edge на комп\'ютері. Тут зберігайте копії вручну.</p>'}`,
    [...(s.can ? [{ label: "Відкрити файл", action: () => fileAct("openFile") }, { label: s.file === "none" ? "Створити файл" : "Новий файл", action: () => fileAct("createFile") }] : []), { label: "Зберегти копію", cls: "primary", action: saveCopy }]);
  }
  const fileAct = async (a) => { const ok = await St[a](); if (ok) { toast(`Журнал записується у файл «${St.state().name}»`, 5000); render(); } return ok ? undefined : false; };

  // ---------- дії ----------
  const word1 = (r, kind) => word(docOf(Object.assign({}, r, { kind })), M.fileName(Object.assign({ kind }, r)));
  const ACT = {
    back: () => go(KIND[cur.kind].home),
    more: () => { ui.shown += 60; ({ certs: cbook, letters: LU.book, orders: book })[ui.view](); },
    ready: gate(() => readyDialog()), baza: () => BU.open(), joinB: () => St.syncBase(), retryB: () => (BU.mode() === "open" ? St.syncBase() : BU.check({ ask: true })), reload: () => location.reload(), login: () => { window.open("../", "_blank", "noopener"); }, settings: settingsDialog, paste: pasteDialog, pupil: () => pupilDialog(),
    createFile: () => fileAct("createFile").catch(fail), openFile: () => fileAct("openFile").catch(fail), allow: () => St.allow(), retry: () => St.sync(), copy: saveCopy,
    printBook, xlsBook,
    dropDraft: async (b) => { const d = J.drafts.find((x) => x.id === b.dataset.id); if (d && (await ask("Вилучити проєкт?", `<p>${esc(d.title || d.what || "")}</p>`, "Вилучити", "danger"))) await St.change((j) => M.drop(j, "drafts", d.id, Date.now())); },
    rowMenu: (b) => { const r = J.orders.find((x) => x.id === b.dataset.id); openMenu(b, [["Відкрити", () => go(`#nakaz/${r.id}`)], r.body && ["Друкувати", () => printDoc(M.docOrder(r, S))], r.body && ["Завантажити Word", () => word1(r, "order")], ["Взяти за основу", () => based(r, "order")]]); },
    certMenu: (b) => { const r = J.certs.find((x) => x.id === b.dataset.id); openMenu(b, [["Відкрити", () => go(`#dovidka/${r.id}`)], ["Друкувати", () => printDoc(M.docCerts([r], S))], ["Завантажити Word", () => word1(r, "cert")], ["Взяти за основу", () => based(r, "cert")]]); },
    printBatch: () => printDoc(M.docCerts(J.certs.filter((r) => ui.batch.includes(r.id)).sort((a, b) => a.n - b.n), S)),
    wordBatch: () => word(M.docCerts(J.certs.filter((r) => ui.batch.includes(r.id)).sort((a, b) => a.n - b.n), S), "Довідки"),
    kid: (b) => { const p = J.pupils.find((x) => x.id === b.dataset.id), row = { name: p.name, cls: p.cls, born: p.born }, make = (kind, tpl) => { const d = M.create(kind, tpl, C); d.f.who = [Object.assign({}, d.f.who[0], row)]; fresh.set(d.id, Object.assign(d, { dirty: true })); go(`#proiekt/${d.id}`); };
      openMenu(b, [["Довідка про навчання", () => make("cert", "study")], M.grade(p.cls) === 11 && ["Довідка для НМТ", () => make("cert", "nmt")], ["Наказ про відрахування", () => make("order", "out")], ["Наказ про індивідуальну форму", () => make("order", "own")], "-", ["Змінити дані", () => pupilDialog(p)], ["Вилучити зі списку", async () => { if (await ask("Вилучити зі списку?", `<p>${esc(p.name)}</p>`, "Вилучити", "danger")) await St.change((j) => M.drop(j, "pupils", p.id, Date.now())); }]]); },
    rowAdd: (b) => { const k = b.dataset.k, x = fieldsOf(cur).find((q) => q.k === k), l = cur.f[k], was = l[l.length - 1] || {}, row = { name: "" }; for (const c of x.cols(was)) row[c.k] = (x.copy || []).includes(c.k) ? was[c.k] : ""; row.name = ""; row.ak = { cls: row.cls }; l.push(row); touch(); refresh(); const i = $(`[data-p="${k}.${l.length - 1}.name"]`); if (i) i.focus(); },
    rowDel: (b) => { cur.f[b.dataset.k].splice(+b.dataset.i, 1); touch(); refresh(); },
    rowAll: (b) => { const by = new Map(); J.pupils.forEach((p) => { if (p.cls) by.set(p.cls, (by.get(p.cls) || 0) + 1); }); openMenu(b, [...by.keys()].sort(M.byClass).map((c) => [`${c} — ${cnt(by.get(c), "учень", "учні", "учнів")}`, () => { const l = cur.f.who.filter((r) => r.name), names = new Set(l.map((r) => r.name)); for (const p of J.pupils.filter((q) => q.cls === c).sort((x, y) => x.name.localeCompare(y.name, "uk"))) if (!names.has(p.name)) l.push({ name: p.name, cls: p.cls, born: p.born }); cur.f.who = l; touch(); refresh(); }])); },
    fillKids: (b) => { const k = b.dataset.k; cur.f[k] = kidsOf(cur.f.gr).map((p) => p.name).join("\n"); touch(); refresh(); const n = $(`[data-a="fillKids"][data-k="${k}"]`); if (n) n.focus(); },
    forms: (b) => formsDialog(b.dataset.path),
    setName: (b) => { const p = b.dataset.path; setp(cur.f, p, b.dataset.v); fillFor(p, true); touch(); refresh(); const i = $(`[data-p="${p}"]`); if (i) i.focus({ preventScroll: true }); },
    again: () => { cur.man = false; touch(); refresh(true); },
    print: () => printDoc(docOf(printable(cur))),
    word: () => { const d = printable(cur); word(docOf(d), M.fileName(d)); },
    reg: () => reg().catch(fail),
    base: () => based(cur.was, cur.kind), fix: () => (cur.kind === "order" && !cur.body ? readyDialog(cur.was) : go(`${location.hash}/pravka`)), off: () => offDialog(cur.was, cur.kind),
    offBack: async () => { await annul(cur.was, cur.kind, null); route(); },
    del: async () => { const k = cur.kind; if (await removeRec(cur.was, k)) go(KIND[k].home); },
  };
  // вкладка «Листи»; їй потрібні ті самі журнал, вікна й друк
  const openDraft = (d) => { delete d.tips; fresh.set(d.id, Object.assign(d, { dirty: true })); go(`#proiekt/${d.id}`); };
  const LU = window.SekretarLystyUI.create({ get J() { return J; }, get C() { return C; }, get S() { return S; }, D, St, ui, main, dlg, $, $$, esc, opt, cnt, picked, dialog, ask, toast, openMenu, go, start, openDraft, render, tabs, draftsHTML, yearSelect, lettersOf, issue, unsure, gate, annul, offDialog, removeRec, based, lastIn, docOf, printDoc, word1, fail });
  // вкладка «Справи»: номенклатура справ на рік
  const NU = window.SekretarSpravyUI.create({ get J() { return J; }, get C() { return C; }, get S() { return S; }, St, ui, main, dlg, $, $$, esc, opt, cnt, picked, dialog, ask, toast, openMenu, render, tabs, printDoc, word, excel });
  const ZU = window.SekretarZgodyUI.create({ get J() { return J; }, get C() { return C; }, get S() { return S; }, D, St, ui, main, dlg, $, $$, esc, opt, cnt, picked, dialog, ask, toast, openMenu, render, tabs, printDoc, word, excel });
  Object.assign(ACT, LU.ACT, NU.ACT, ZU.ACT);
  // ім'я так, як воно записане в учня чи на сайті, хай би якими літерами його вписали
  const nameIn = (el) => { const c = Sp.check(Sp.flat(Sp.any(ctx())), el.value); return (c && c.same) || V.proper(el.value); };
  document.addEventListener("click", (e) => {
    const g = e.target.closest("[data-go]"), n = e.target.closest("[data-new]"), c = e.target.closest("[data-cert]"), a = e.target.closest("[data-a]");
    if (g && main.contains(g)) { ui.batch = null; go(g.dataset.go); } else if (n) start("order", n.dataset.new); else if (c) {
      const name = nameIn($("#cwho")), d = M.create("cert", c.dataset.cert, C), row = d.f.who[0];
      if (name) { row.name = name; fillRow(row); d.dirty = true; }
      fresh.set(d.id, d); ui.batch = null; go(`#proiekt/${d.id}`);
    } else if (a && ACT[a.dataset.a]) { const r = ACT[a.dataset.a](a); if (r && r.catch) r.catch(fail); }
  });
  document.addEventListener("keydown", (e) => { if ((e.ctrlKey || e.metaKey) && e.code === "KeyP" && cur && cur.body && !dlg.open) { e.preventDefault(); ACT.print(); } });
  main.addEventListener("keydown", (e) => { if (e.key !== "Enter" || e.target.id !== "cwho" || !full(e.target.value)) return; const n = nameIn(e.target); $(`[data-cert="${!has(n) && C.staff.some((p) => p.name === n) ? "work" : "study"}"]`).click(); });
  $("#more").onclick = (e) => openMenu(e.currentTarget, [["Бланк і нумерація", settingsDialog], ["Листи: справи, журнали, бланк", LU.settings], ["База даних", () => BU.open()], ["Де лежить журнал", fileDialog], ["Зберегти копію журналу", saveCopy], ["Додати записи з копії", addCopy]]);

  // ---------- початок ----------
  (async () => {
    main.innerHTML = '<p class="loading">Завантаження…</p>';
    const json = async (f) => { try { const r = await fetch(new URL(`../../${f}`, location.href), { cache: "no-cache" }); return r.ok ? await r.json() : null; } catch (e) { return null; } };
    [D.staff, D.classes] = await Promise.all([json("staff.json"), json("classes.json")]);
    take(await St.open());
    window.addEventListener("hashchange", route);
    route();
    BU.check({ ask: true });
    json("data/rozklad.json").then((x) => { D.rozklad = x; });      // потрібен лише в списку посад: хто що викладає
    if (!D.staff || !D.classes) toast("Не вдалося взяти із сайту список працівників чи класів. Імена й посади впишіть самі.", 6000);
  })().catch((e) => { main.innerHTML = `<p class="loading">Не вдалося відкрити сторінку: ${esc((e && e.message) || e)}</p>`; console.error(e); });
})();
