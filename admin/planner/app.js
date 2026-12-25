/*
 * Планувальник розкладу: інтерфейс.
 * Дані й експорт — PlannerModel (model.js), оптимізація — PlannerSolver (solver.js, працює у Web Worker).
 * Робота йде кроками (STEPS): дані → навантаження → правила → перевірка → розклад → на сайт і друк.
 * Проєкт сам зберігається в браузері (localStorage); копія у файлі .json — крок «На сайт і друк» → «Excel і файли».
 */
(() => {
  "use strict";
  const M = window.PlannerModel, X = window.PlannerSolver, K = window.Clubs, CU = window.Curriculum;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const uniq = (a) => [...new Set(a)];
  const fmt = (x, d = 1) => (Math.round(x * 10 ** d) / 10 ** d).toLocaleString("uk-UA");
  // дробові числа (0,5; 1,5) — родовий відмінок однини: «1,5 вікна», «0,5 повтору»
  const plural = (n, one, few, many, frac) => {
    const r = Math.round(Math.abs(n) * 10) / 10;
    if (r % 1) return frac || few;
    const a = r % 100, b = a % 10;
    return a > 10 && a < 20 ? many : b === 1 ? one : b >= 2 && b <= 4 ? few : many;
  };
  const DAYS = M.DAY_NAMES, DSH = M.DAY_SHORT;
  const LOCK_SVG = '<svg class="lock" viewBox="0 0 24 24" aria-label="закріплено"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';

  // ---------- сховище ----------
  const K_LIST = "kushnytsia-planner:projects", K_CUR = "kushnytsia-planner:current", K_UI = "kushnytsia-planner:ui";
  const K_P = (id) => "kushnytsia-planner:p:" + id;
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); return true; } catch (e) { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* немає сховища */ } },
  };
  const listProjects = () => { try { return JSON.parse(store.get(K_LIST) || "[]"); } catch (e) { return []; } };
  // Варіанти в репозиторії сайту (зашифровано) і публікація — лише коли сторінку відкрито через адмін-панель (access.js).
  const GH = window.PlannerGH || null;
  const VS = GH && window.PlannerVariants ? window.PlannerVariants.create({ repo: GH.repo, branch: GH.branch, token: GH.token, login: GH.login, store }) : null;

  let P = null, curId = null, browserOk = true;
  let C = null, slots = null, eng = null, rep = null, sel = null, hints = null;
  let job = null, jobSeq = 0;
  // пошуки на кількох ядрах: кожен зі своїм випадковим «зерном», лишається найкращий результат
  const POOL = Math.max(1, Math.min(6, (navigator.hardwareConcurrency || 2) - 1));
  const workers = [];
  const undoS = [], redoS = [];
  const ui = Object.assign({ tab: "timetable", view: "classes", cls: "", teacher: "", time: 30, lf: { cls: "", teacher: "", q: "", none: false, auto: false }, loadView: "list", onlyLoaded: true, planPar: true }, (() => { try { return JSON.parse(store.get(K_UI) || "{}"); } catch (e) { return {}; } })());
  ui.lf = Object.assign({ cls: "", teacher: "", q: "", none: false, auto: false }, ui.lf || {});
  ui.help = ui.help && typeof ui.help === "object" ? ui.help : {}; // які пояснення розгорнуто

  // 75 → «1:15», 12 → «12 с»
  const clock = (sec) => { sec = Math.round(sec); return sec < 60 ? sec + " с" : Math.floor(sec / 60) + ":" + String(sec % 60).padStart(2, "0"); };
  function saveUi() { store.set(K_UI, JSON.stringify({ tab: ui.tab, help: ui.help, view: ui.view, cls: ui.cls, teacher: ui.teacher, time: ui.time, lf: ui.lf, loadView: ui.loadView, onlyLoaded: ui.onlyLoaded, planPar: ui.planPar })); }
  function setStatus(t) { const el = $("#status"); if (el) el.textContent = t; }
  const SOLVER = ($('script[src*="solver.js"]') || {}).src || "solver.js"; // та сама версія файлу (?v=), що й на сторінці

  function persist() {
    if (!P) return;
    P.updated = new Date().toISOString();
    const ok = store.set(K_P(curId), JSON.stringify(P));
    const l = listProjects().filter((x) => x.id !== curId);
    l.unshift({ id: curId, name: P.name, updated: P.updated });
    store.set(K_LIST, JSON.stringify(l));
    store.set(K_CUR, curId);
    browserOk = ok;
    renderSaveState();
  }

  // «Відбиток» даних проєкту: чи є зміни після останнього збереження варіанта
  function fingerprint(p) {
    const { updated, variant, ...rest } = p;
    const str = JSON.stringify(rest);
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36) + "." + str.length.toString(36);
  }
  const isDirty = () => !!P && (!P.variant || P.variant.fp !== fingerprint(P));
  function when(iso) {
    if (!iso) return "";
    const d = new Date(iso), now = new Date();
    const t = d.toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit" });
    return d.toDateString() === now.toDateString() ? "сьогодні о " + t : d.toLocaleDateString("uk-UA") + " о " + t;
  }
  function renderSaveState() {
    const sv = $("#savevar");
    if (!P) { setStatus(""); if (sv) sv.hidden = true; return; }
    const dirty = isDirty();
    setStatus(!browserOk ? "Браузер не зберігає дані — збережіть варіант або файл"
      : !P.variant ? "Лише в цьому браузері"
      : dirty ? "Є незбережені зміни" : "Збережено " + when(P.variant.saved));
    if (!sv) return;
    sv.hidden = !VS;
    sv.disabled = !!job;
    sv.classList.toggle("primary", dirty);
    sv.classList.toggle("ghost", !dirty);
    sv.textContent = dirty ? "Зберегти" : "Збережено";
    sv.title = (P.variant ? `Варіант «${P.name}»: збережено ${when(P.variant.saved)}${P.variant.by ? " (" + P.variant.by + ")" : ""}${P.variant.published ? "; опубліковано " + when(P.variant.published) : ""}. ` : "") + "Зберегти чернетку розкладу (Ctrl+S). На сайті нічого не зміниться";
  }

  function openProject(p, id) {
    stopSolve(true);
    P = M.normalize(p);
    if (P.variant && !P.variant.fp) P.variant.fp = fingerprint(P);
    curId = id || M.newId("p");
    undoS.length = 0; redoS.length = 0;
    invalidate();
    if (!P.classes.some((c) => c.id === ui.cls)) ui.cls = "";
    if (!P.teachers.some((t) => t.id === ui.teacher)) ui.teacher = "";
    persist();
    render();
  }

  function invalidate() { C = null; slots = null; eng = null; rep = null; sel = null; hints = null; }

  // Усі зміни даних ідуть через change(): відкат, збереження, перемальовування.
  function change(fn, kind) {
    if (job) stopSolve(true);
    undoS.push(JSON.stringify(P));
    if (undoS.length > 40) undoS.shift();
    redoS.length = 0;
    const r = fn();
    if (kind !== "tt") invalidate();
    persist();
    render();
    return r;
  }
  // відкат не чіпає прив'язку до збереженого варіанта (інакше наступне збереження вважалося б конфліктом)
  function restore(json) { const v = P.variant; P = M.normalize(JSON.parse(json)); if (v) P.variant = v; else delete P.variant; }
  function undo() { if (!undoS.length || job) return; redoS.push(JSON.stringify(P)); restore(undoS.pop()); invalidate(); persist(); render(); toast("Скасовано"); }
  function redo() { if (!redoS.length || job) return; undoS.push(JSON.stringify(P)); restore(redoS.pop()); invalidate(); persist(); render(); toast("Повторено"); }

  // ---------- задача і оцінка ----------
  function ensure(quiet) {
    if (!P) return false;
    try {
      if (!C) { C = M.compile(P); slots = C.init.slice(); }
      if (!eng) { eng = new X.Engine(C.problem); eng.load(slots); rep = eng.report(); }
      return true;
    } catch (e) {
      console.error(e);
      if (!quiet) toast("Помилка: " + e.message);
      return false;
    }
  }
  function lk() {
    return {
      s: new Map(P.subjects.map((x) => [x.id, x])), t: new Map(P.teachers.map((x) => [x.id, x])), c: new Map(P.classes.map((x) => [x.id, x])), r: new Map(P.rooms.map((x) => [x.id, x])),
      // кабінети, вибрані автоматично (кабінет відповідального вчителя), — для показу й друку
      ar: C && slots ? M.autoRooms(P, C, slots) : new Map(),
    };
  }
  // «Кабінет фізики» → «каб. фізики»
  const roomShort = (n) => String(n || "").replace(/^кабінет\s+/i, "каб. ");
  // кабінет, де вчитель tid веде урок e ({ unit, week }) — кабінет його групи
  function teacherRoom(e, tid, L) {
    const w = e.week === 1 ? 1 : 0, A = C.acts[C.units[e.unit].acts[w]];
    if (!A) return "";
    const rs = M.unitRooms(P, C, e.unit, w, L.ar);
    return uniq(A.groups.map((g, i) => (g.teacher === tid ? rs[i] : "")).filter(Boolean)).join(", ");
  }
  const hueCache = new Map();
  function hue(name) {
    let h = hueCache.get(name);
    if (h == null) { let x = 7; for (const ch of String(name)) x = (Math.imul(x, 31) + ch.charCodeAt(0)) >>> 0; h = (x % 36) * 10; hueCache.set(name, h); }
    return h;
  }
  const clsShort = (name) => String(name).replace("-", "");

  function partView(a, L) {
    if (a < 0) return null;
    const A = C.acts[a];
    const subjects = uniq(A.groups.map((g) => g.subject));
    const s0 = L.s.get(subjects[0]);
    const multi = subjects.length > 1;
    return {
      name: multi ? A.block : s0 ? s0.name : "?",
      short: multi ? A.block : M.subjectShort(s0),
      teachers: A.teachers.map((t) => (L.t.get(t) || {}).name || "?"),
      rooms: A.rooms.map((r) => (L.r.get(r) || {}).name || ""),
      classes: A.classes.map((c) => (L.c.get(c) || {}).name || "?"),
      hue: hue(multi ? A.block : s0 ? s0.name : "?"),
      act: A,
    };
  }
  function unitView(u, L) {
    const U = C.units[u];
    const a = partView(U.acts[0], L);
    const alt = U.acts[0] !== U.acts[1];
    const b = alt ? partView(U.acts[1], L) : a;
    // кабінети груп: з навантаження чи предмета, а ні — кабінет відповідального вчителя (якщо вільний)
    if (a) a.rooms = uniq(M.unitRooms(P, C, u, 0, L.ar).filter(Boolean));
    if (alt && b) b.rooms = uniq(M.unitRooms(P, C, u, 1, L.ar).filter(Boolean));
    return { a, b, alt, locked: C.problem.units[u].fixed >= 0, key: U.key };
  }
  const placedCount = () => (slots ? slots.filter((s) => s >= 0).length : 0);

  // ---------- сповіщення, діалоги, меню ----------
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
  function ask(title, text, okLabel, cls) {
    return new Promise((res) => openDialog(title, `<p>${text}</p>`, [{ label: "Скасувати", action: () => res(false) }, { label: okLabel || "Так", cls: cls || "primary", action: () => res(true) }]));
  }
  const menuEl = $("#menu");
  function openMenu(anchor, items) {
    menuEl.innerHTML = items.map((it, i) => (it === "-" ? "<hr>" : `<button type="button" role="menuitem" data-mi="${i}">${esc(it.label)}</button>`)).join("");
    menuEl.hidden = false;
    const r = anchor.getBoundingClientRect();
    const w = Math.max(260, menuEl.offsetWidth);
    menuEl.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.right - w)) + "px";
    menuEl.style.top = Math.min(window.innerHeight - menuEl.offsetHeight - 8, r.bottom + 6) + "px";
    menuEl.onclick = (e) => { const b = e.target.closest("[data-mi]"); if (!b) return; closeMenu(); items[Number(b.dataset.mi)].action(); };
    const f = menuEl.querySelector("button"); if (f) f.focus();
  }
  function closeMenu() { menuEl.hidden = true; }
  document.addEventListener("click", (e) => { if (!menuEl.hidden && !menuEl.contains(e.target) && !e.target.closest("[aria-haspopup]")) closeMenu(); });

  function download(name, text, type) {
    try {
      const blob = new Blob([text], { type: type || "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
      toast(`Файл «${name}» завантажено`);
    } catch (e) { toast("Не вдалося завантажити файл: " + e.message); }
  }
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); toast("Скопійовано в буфер обміну"); }
    catch (e) { toast("Не вдалося скопіювати — виділіть текст і натисніть Ctrl+C"); }
  }

  // ---------- рендер ----------
  const main = $("#main");
  function render() {
    renderHeader();
    if (!P) { main.innerHTML = viewStart(); return; }
    const ae = document.activeElement;
    const fk = ae && ae.dataset ? ae.dataset.fk : null;
    let selStart = null;
    try { selStart = fk && ae.selectionStart != null ? [ae.selectionStart, ae.selectionEnd] : null; } catch (e) { selStart = null; }
    const views = { timetable: viewTimetable, load: viewLoad, classes: viewClasses, teachers: viewTeachers, subjects: viewSubjects, clubs: viewClubs, curriculum: viewCurriculum, settings: viewSettings, check: viewCheck, publish: viewPublish };
    if (!views[ui.tab]) { ui.tab = "timetable"; renderSteps(); }
    main.innerHTML = views[ui.tab]() + nextBar();
    if (fk) {
      const el = main.querySelector(`[data-fk="${CSS.escape(fk)}"]`);
      if (el) { el.focus(); try { if (selStart) el.setSelectionRange(selStart[0], selStart[1]); } catch (e) { /* не текстове поле */ } }
    }
    saveUi();
  }

  function renderHeader() {
    $("#pname").textContent = P ? P.name : "";
    $("#pname").hidden = !P;
    $("#undo").hidden = $("#redo").hidden = !P;
    $("#undo").disabled = !undoS.length;
    $("#redo").disabled = !redoS.length;
    renderSaveState();
    renderSteps();
  }

  // перейти до розділу: з початку сторінки, фокус — на його заголовок (для читачів екрана)
  function goTab(tab) {
    ui.tab = tab; sel = null; hints = null;
    render();
    window.scrollTo(0, 0);
    const h = main.querySelector(".secintro h2");
    if (h && !$("#tabs").contains(document.activeElement)) { h.tabIndex = -1; h.focus({ preventScroll: true }); }
  }

  // ---------- кроки роботи ----------
  // Розділи стоять у тому порядку, у якому складають розклад; у кроці може бути кілька розділів.
  const STEPS = [
    { name: "Дані", about: "Класи, вчителі, предмети й кабінети.", tabs: [["classes", "Класи"], ["teachers", "Вчителі"], ["subjects", "Предмети й кабінети"]] },
    { name: "Навантаження", about: "Хто який предмет веде і скільки годин на тиждень.", tabs: [["load", "Навантаження"]] },
    { name: "Правила", about: "Методичний день, кількість уроків, дзвінки. Можна нічого не змінювати.", tabs: [["settings", "Правила"]] },
    { name: "Перевірка", about: "Що не сходиться, видно ще до складання розкладу.", tabs: [["check", "Зауваження"], ["curriculum", "Типова програма"]] },
    { name: "Розклад", about: "Кнопка «Скласти розклад» розставить уроки, потім їх можна переставляти вручну.", tabs: [["timetable", "Уроки"], ["clubs", "Гуртки й ГПД"]] },
    { name: "На сайт і друк", about: "Зберегти, опублікувати на сайті, роздрукувати або вивантажити в Excel.", tabs: [["publish", "На сайт і друк"]] },
  ];
  const TAB_NAME = { classes: "Класи", teachers: "Вчителі", subjects: "Предмети й кабінети", load: "Навантаження", settings: "Правила", check: "Перевірка", curriculum: "Типова програма", timetable: "Розклад", clubs: "Гуртки й ГПД", publish: "На сайт і друк" };
  // «Далі» і «Назад» ведуть головним шляхом, без необов'язкових розділів
  const NEXT = { classes: "teachers", teachers: "subjects", subjects: "load", load: "settings", settings: "check", check: "timetable", curriculum: "timetable", timetable: "publish", clubs: "publish" };
  const BACK = { teachers: "classes", subjects: "teachers", load: "subjects", settings: "load", check: "settings", curriculum: "check", timetable: "check", clubs: "timetable", publish: "timetable" };
  const stepOf = (tab) => Math.max(0, STEPS.findIndex((s) => s.tabs.some(([k]) => k === tab)));
  const count = (n, one, few, many) => `${fmt(n)} ${plural(n, one, few, many)}`;
  // чи є складений розклад (без зайвих обчислень, коли його ще немає)
  const composed = () => !!P && Object.keys(P.timetable.slots).length > 0 && ensure(true) && placedCount() > 0;

  // стан кроку одним рядком: [текст, "" | "ok" | "warn" | "err"]
  function stepState(i) {
    if (i === 0) {
      if (!P.classes.length) return ["ще порожньо", "warn"];
      const used = new Set(P.load.flatMap((l) => l.teachers)).size || P.teachers.length;
      return [`${count(P.classes.length, "клас", "класи", "класів")}, ${count(used, "вчитель", "вчителі", "вчителів")}`, "ok"];
    }
    if (i === 1) {
      if (!P.load.length) return ["ще порожньо", "warn"];
      const none = P.load.filter((l) => !l.teachers.length).length, auto = P.load.filter((l) => l.auto).length;
      if (none) return [`${count(none, "рядок", "рядки", "рядків")} без вчителя`, "warn"];
      if (auto) return [`перевірте ${count(auto, "підказку", "підказки", "підказок")}`, "warn"];
      return [`${fmt(P.load.reduce((a, l) => a + l.hours, 0))} год на тиждень`, "ok"];
    }
    if (i === 2) return [`${P.settings.days} днів, до ${P.settings.periods} уроків`, ""];
    if (i === 3) {
      const v = M.validate(P), e = v.filter((x) => x.level === "error").length, w = v.filter((x) => x.level === "warn").length;
      return e ? [count(e, "помилка", "помилки", "помилок"), "err"] : w ? [count(w, "зауваження", "зауваження", "зауважень"), "warn"] : ["усе гаразд", "ok"];
    }
    if (i === 4) {
      if (job) return ["іде пошук…", ""];
      if (!composed()) return ["ще не складено", ""];
      const left = C.units.length - placedCount(), hv = rep.hard > 0 ? Math.max(1, Math.round(rep.hard)) : 0;
      if (left) return [`${count(left, "урок", "уроки", "уроків")} не розставлено`, "err"];
      return hv ? [count(hv, "порушення", "порушення", "порушень"), "err"] : ["складено, без накладок", "ok"];
    }
    const v = P.variant;
    if (v && v.published) return v.saved > v.published || isDirty() ? ["є зміни після публікації", "warn"] : [`опубліковано ${new Date(v.published).toLocaleDateString("uk-UA", { day: "numeric", month: "long" })}`, "ok"];
    return [composed() ? "ще не опубліковано" : "коли розклад готовий", ""];
  }
  function renderSteps() {
    const nav = $("#tabs"), a = document.activeElement, back = nav.contains(a) ? a.dataset.fkey : null;
    nav.hidden = !P;
    if (!P) { nav.innerHTML = ""; return; }
    const cur = stepOf(ui.tab);
    nav.innerHTML = `<ol class="stepbar">${STEPS.map((s, i) => {
      const [text, cls] = stepState(i);
      return `<li><button type="button" data-tab="${i === cur ? ui.tab : s.tabs[0][0]}" data-fkey="s${i}" class="${cls}" title="${esc(s.about)}" ${i === cur ? 'aria-current="step"' : ""}><i>${i + 1}</i><b>${s.name}</b><small>${esc(text)}</small></button></li>`;
    }).join("")}</ol>`;
    if (back) { const el = nav.querySelector(`[data-fkey="${back}"]`); if (el) el.focus({ preventScroll: true }); }
  }
  // розділи всередині кроку («Дані»: класи, вчителі, предмети)
  function subBar() {
    const s = STEPS[stepOf(ui.tab)];
    return s.tabs.length > 1 ? `<div class="subtabs" role="group" aria-label="${s.name}: розділи">${s.tabs.map(([k, name]) => `<button type="button" data-act="tab" data-tab="${k}" data-fk="sub:${k}" ${k === ui.tab ? 'aria-current="page"' : ""}>${name}</button>`).join("")}</div>` : "";
  }
  function nextBar() {
    const b = BACK[ui.tab], n = ui.tab === "timetable" && (job || !composed()) ? "" : NEXT[ui.tab];
    return `<div class="nextbar">${b ? `<button class="btn" type="button" data-act="tab" data-tab="${b}">← ${TAB_NAME[b]}</button>` : ""}<span class="spacer"></span>${n ? `<button class="btn primary" type="button" data-act="tab" data-tab="${n}">Далі: ${TAB_NAME[n]} →</button>` : ""}</div>`;
  }
  // Заголовок розділу: що тут робити — одним реченням, подробиці згорнуто (що розгорнуто, пам'ятаємо)
  function secHead(key, title, lead, more, actions) {
    const subs = subBar(); // коли в кроці кілька розділів, назву видно на натиснутій кнопці
    return `<header class="secintro"><div class="sechead"><h2${subs ? ' class="vh"' : ""}>${title}</h2>${subs}${actions ? `<div class="secacts">${actions}</div>` : ""}</div>
      <p class="lead">${lead}</p>${more && more.length ? `<details class="more" data-help="${key}" ${ui.help[key] ? "open" : ""}><summary>Докладніше</summary><ul class="plain help">${more.map((x) => `<li>${x}</li>`).join("")}</ul></details>` : ""}</header>`;
  }

  // ---------- старт ----------
  function viewStart() {
    const list = listProjects();
    return `<div class="start">
      <section class="panel">
        <h2>Скласти розклад уроків</h2>
        <p class="lead">Планувальник сам розставить уроки: без накладок, без вікон у класах і з якомога меншою кількістю вікон у вчителів. ${VS ? "На сайті нічого не зміниться, доки ви не опублікуєте розклад." : "Готовий розклад можна одним файлом передати на сайт."}</p>
        ${list.length ? `<h3>Продовжити</h3><div class="choice">${list.map((x) => `<button class="btn" type="button" data-act="open-saved" data-id="${esc(x.id)}"><span>${esc(x.name)}<small>у цьому браузері, змінено ${esc(new Date(x.updated).toLocaleString("uk-UA", { dateStyle: "long", timeStyle: "short" }))}</small></span></button>`).join("")}</div><h3>Почати новий</h3>` : ""}
        <div class="choice">
          <button class="btn primary" type="button" data-act="import-site"><span>Взяти дані з сайту<small>Класи, вчителі, предмети й години з теперішнього розкладу. Найшвидший спосіб</small></span></button>
          ${VS ? `<button class="btn" type="button" data-act="open-variants"><span>Відкрити збережений варіант<small>Розклад, який ви або колеги зберегли раніше. Потрібен спільний пароль</small></span></button>` : ""}
        </div>
        <details class="more" data-help="start" ${ui.help.start ? "open" : ""}><summary>Інші способи</summary><div class="choice">
          <button class="btn" type="button" data-act="open-file"><span>Відкрити з файлу<small>Збережений раніше файл .json</small></span></button>
          <button class="btn" type="button" data-act="new-empty"><span>Почати з порожнього<small>Внести все самостійно або вставити з Excel</small></span></button>
        </div></details>
        <p class="note">Треба змінити лише кілька уроків у теперішньому розкладі? Планувальник для цього не потрібен: відкрийте <a href="../#/collections/schedule/entries/lessons">«Розклад уроків» в адмін-панелі</a>.</p>
      </section>
      <section class="panel">
        <h3>Шість кроків</h3>
        <ol class="steps">${STEPS.map((s) => `<li><span><b>${s.name}.</b> ${s.about}</span></li>`).join("")}</ol>
        <p class="help" style="margin-top:14px">Кроки видно вгорі, поруч із кожним — його стан. Повернутися до будь-якого можна будь-коли. Робота сама зберігається в цьому браузері.</p>
      </section>
    </div>`;
  }

  // ---------- розділ «Розклад» ----------
  function kpisHTML() {
    if (!rep) return "";
    const placed = placedCount(), total = C.units.length;
    const chip = (cls, v, t, title, act) => act
      ? `<button type="button" class="kpi ${cls}" data-act="${act}" title="${esc(title || "")}"><b>${v}</b><span>${t}</span></button>`
      : `<span class="kpi ${cls}" title="${esc(title || "")}"><b>${v}</b><span>${t}</span></span>`;
    const out = [];
    if (total - placed) out.push(chip("bad", total - placed, plural(total - placed, "урок не розставлено", "уроки не розставлено", "уроків не розставлено")));
    const hv = rep.hard > 0 ? Math.max(1, Math.round(rep.hard)) : 0;
    out.push(chip(hv ? "bad" : "good", String(hv), hv ? plural(hv, "порушення", "порушення", "порушень") + " правил" : "накладок і вікон у класах", "Накладки класів, вчителів і кабінетів, вікна в класах, заборонений час"));
    out.push(chip(rep.windows > 0.01 ? "warn" : "good", fmt(rep.windows), plural(rep.windows, "вікно", "вікна", "вікон") + " у вчителів", `Найдовше вікно: ${rep.maxWindow} ур.; вчителів з вікнами: ${rep.teachersWithWindows}${rep.windows > 0.01 ? ". Клацніть, щоб побачити, у кого саме й на яких уроках" : ""}`, rep.windows > 0.01 ? "goto-windows" : ""));
    if (P.settings.method) out.push(chip(rep.methodOk === rep.methodWanted ? "good" : "warn", `${rep.methodOk} з ${rep.methodWanted}`, plural(rep.methodOk, "має", "мають", "мають") + " методичний день", "Вчителі, яким потрібен методичний день (крок «Дані» → «Вчителі»), і скільки з них його отримали"));
    out.push(chip(rep.repeats > 0.01 ? "warn" : "good", fmt(rep.repeats), plural(rep.repeats, "повтор", "повтори", "повторів", "повтору") + " предмета за день", "Той самий предмет у класі більше разів на день, ніж дозволено (здвоєні уроки не рахуються)"));
    if (rep.shapeBad != null) out.push(chip(rep.shapeBad ? "warn" : "good", String(rep.shapeBad), plural(rep.shapeBad, "клас", "класи", "класів") + " з найважчим днем не у вт/ср", "Санітарний регламент: найбільше навантаження — у вівторок і середу, у понеділок і п'ятницю менше (складний урок рахується за два)"));
    const hs = Math.round(rep.hardSubjBad);
    out.push(chip("", String(hs), plural(hs, "урок", "уроки", "уроків") + " складних предметів на <span class=\"nowrap\">1-му</span> чи після <span class=\"nowrap\">6-го</span>", "Складні предмети (позначка у «Предмети й кабінети») краще ставити на 2–4 уроки"));
    return out.join("");
  }

  function viewTimetable() {
    if (!ensure()) return `${secHead("timetable", "Розклад уроків", "Не вдалося підготувати дані до складання. Перегляньте крок «Перевірка».")}`;
    const errs = M.validate(P).filter((v) => v.level === "error");
    const placed = placedCount();
    const running = !!job;
    const times = [[10, "10 с"], [30, "30 с"], [60, "1 хв"], [120, "2 хв"], [300, "5 хв"], [600, "10 хв"], [1200, "20 хв"]];
    const L = lk();
    const viewSeg = [["classes", "Усі класи"], ["class", "Клас"], ["teacher", "Вчитель"], ["teachers", "Усі вчителі"]];
    const sortedCls = P.classes.slice().sort(M.classSort);
    if (!ui.cls || !L.c.has(ui.cls)) ui.cls = sortedCls.length ? sortedCls[0].id : "";
    const tWith = P.teachers.filter((t) => C.tIdx.has(t.id)).sort((a, b) => a.name.localeCompare(b.name, "uk"));
    if (!ui.teacher || !C.tIdx.has(ui.teacher)) ui.teacher = tWith.length ? tWith[0].id : "";
    const off = running || errs.length ? "disabled" : "";
    const lead = running ? "Іде пошук. Найкращий знайдений розклад видно одразу, пошук можна зупинити будь-коли."
      : placed ? "Перетягніть урок на інше місце або клацніть його, щоб переставити чи закріпити. «Покращити» шукає далі від цього розкладу."
      : "Натисніть «Скласти розклад», і програма сама розставить уроки. Потім їх можна переставляти вручну.";
    const time = `<label class="field inline"><span>Шукати</span><select data-act="time" title="Що довше пошук, то кращий розклад">${times.map(([v, t]) => `<option value="${v}" ${ui.time === v ? "selected" : ""}>${t}</option>`).join("")}</select></label>`;
    const more = ["<b>Час пошуку.</b> Для проби вистачить 30 секунд, для остаточного розкладу поставте 5–20 хвилин.",
      "<b>Закріплений урок</b> не рухається, коли програма складає чи покращує розклад. Щоб закріпити одразу цілі класи, натисніть «Закріпити класи».",
      "<b>Помилилися?</b> «Скасувати» вгорі сторінки повертає крок назад, навіть після «Скласти заново».",
      "<b>Два рядки в клітинці</b> означають урок через тиждень: угорі перший тиждень, унизу другий."];
    const errBox = errs.length ? `<div class="issue error" style="margin-bottom:14px"><span class="dot"></span><span>Щоб скласти розклад, виправте: ${esc(errs[0].text)} <button class="lnk" type="button" data-act="tab" data-tab="check">Усі зауваження</button></span></div>` : "";
    if (!placed && !running) {
      return `${secHead("timetable", "Розклад уроків", lead, more)}
      <section class="panel">${errBox}
        <div class="row"><button class="btn primary big" type="button" data-act="solve" ${off}>Скласти розклад</button>${time}</div>
        <div class="rules">${rulesHTML()}</div></section>`;
    }
    const acts = running ? `<button class="btn big" type="button" data-act="stop">Зупинити</button>`
      : `${time}<button class="btn" type="button" data-act="solve" ${off} title="Розставити всі уроки з нуля; закріплені лишаться на місці">Скласти заново</button><button class="btn primary" type="button" data-act="improve" ${off} title="Шукати далі від теперішнього розкладу; закріплені уроки не рухаються">Покращити</button>`;
    return `${secHead("timetable", "Розклад уроків", lead, more, acts)}
    ${errBox}${running ? `<div class="row" style="margin-bottom:12px"><div class="progress" aria-label="Пошук розкладу"><i id="prog"></i></div><span class="small muted" id="progText">Пошук…</span></div>` : ""}
    <div class="kpis" id="kpis">${placed ? kpisHTML() : `<span class="muted">Перший варіант з'явиться за кілька секунд.</span>`}</div>
    <div class="cols">
      <div>
        <div class="row" style="margin-bottom:10px">
          <div class="seg" role="group" aria-label="Вигляд">${viewSeg.map(([v, t]) => `<button type="button" data-act="view" data-view="${v}" aria-pressed="${ui.view === v}">${t}</button>`).join("")}</div>
          ${ui.view === "class" ? `<select data-act="pick-class" style="width:auto">${sortedCls.map((c) => `<option value="${c.id}" ${c.id === ui.cls ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select>` : ""}
          ${ui.view === "teacher" ? `<select data-act="pick-teacher" style="width:auto;max-width:320px">${tWith.map((t) => `<option value="${t.id}" ${t.id === ui.teacher ? "selected" : ""}>${esc(t.name)}</option>`).join("")}</select>` : ""}
          <span class="spacer"></span>
          ${placed && !running ? `<button class="btn small" type="button" data-act="lock-classes" title="Закріпити або відкріпити всі уроки вибраних класів">Закріпити класи…</button>` : ""}
          ${sel ? `<span class="small">Вибрано урок: клацніть клітинку (або перетягніть урок), щоб поміняти місцями</span> <button class="btn small" type="button" data-act="lock">${C.problem.units[sel.u].fixed >= 0 ? "Відкріпити" : "Закріпити"}</button> <button class="btn small ghost" type="button" data-act="unsel">Скасувати</button>` : ""}
        </div>
        <div class="ttwrap" id="ttgrid">${gridHTML(L)}</div>
        <div class="legend" style="margin-top:8px">${legendHTML()}</div>
      </div>
      <aside class="panel" id="issues">${issuesHTML(L)}</aside>
    </div>`;
  }

  function legendHTML() {
    if (sel) return `<span><i style="background:var(--good)"></i>можна, стане краще або не гірше</span><span><i style="background:var(--warn)"></i>можна, але трохи гірше</span><span><i style="background:var(--bad)"></i>з'являться накладки чи вікна</span>`;
    return `<span><i style="background:repeating-linear-gradient(135deg,var(--hatch) 0 4px,transparent 4px 8px)"></i>вікно</span><span><i style="outline:3px solid var(--bad);outline-offset:-3px"></i>накладка</span><span>${LOCK_SVG.replace('class="lock"', 'class="ic" style="width:14px;height:14px"')} закріплено</span><span>два рядки в клітинці: перший і другий тиждень</span>`;
  }

  function gridHTML(L) {
    if (ui.view === "teachers") return teachersMatrixHTML(L);
    if (ui.view === "teacher") return teacherGridHTML(L);
    if (ui.view === "class") return classGridHTML(L);
    return overviewHTML(L);
  }

  function cellsByClass() { return M.grid(P, C, slots); }
  function dayLens(G, ci) {
    const D = C.D, Pn = C.P, out = [];
    for (let d = 0; d < D; d++) { let len = 0; for (let p = 0; p < Pn; p++) if (G[ci * C.S + d * Pn + p].length) len = p + 1; out.push(len); }
    return out;
  }
  function hintClass(s, ci) {
    if (!sel || !hints) return "";
    if (ci != null && !eng.ucls[sel.u].includes(ci)) return " dim";
    const h = hints.get(s);
    return h ? " h-" + h : "";
  }

  function lessonCell(G, ci, s, L, big) {
    const list = G[ci * C.S + s];
    const lens = dayLens(G, ci);
    const d = (s / C.P) | 0, p = s % C.P;
    if (!list.length) {
      const gap = p < lens[d] ? " gap" : "";
      const hc = hintClass(s, ci);
      return `<td class="cell empty${gap}${hc}${big ? " big" : ""}" data-ci="${ci}" data-s="${s}"${hc && !hc.includes("dim") ? ' style="cursor:pointer"' : ""}><div class="in"></div></td>`;
    }
    const v = unitView(list[0], L);
    const cls = ["cell"];
    if (big) cls.push("big");
    if (list.length > 1) cls.push("conflict");
    if (sel && list.includes(sel.u)) cls.push("sel");
    const hc = hintClass(s, ci);
    const tShort = (x) => x.teachers.map(M.shortName).join(", ");
    let inner;
    if (v.alt) {
      const part = (x) => (x ? `${esc(big ? x.name : x.short)}${big && x.teachers.length ? " · " + esc(tShort(x)) : ""}${big && x.rooms.length ? " · " + esc(x.rooms.map(roomShort).join(", ")) : ""}` : "—");
      inner = `<div class="alt"><span>${part(v.a)}</span><span>${part(v.b)}</span></div>`;
    } else {
      const x = v.a;
      const extra = big ? [tShort(x), x.rooms.filter(Boolean).map(roomShort).join(", ")].filter(Boolean).join(" · ") : x.teachers.map((t) => t.split(" ")[0]).join(", ");
      inner = `<span class="s">${esc(big ? x.name : x.short)}</span>${extra ? `<span class="t">${esc(extra)}</span>` : ""}`;
    }
    const title = [v.a ? `${v.a.name}${v.a.teachers.length ? " — " + v.a.teachers.join(", ") : ""}${v.a.rooms.length ? " (" + v.a.rooms.join(", ") + ")" : ""}` : "", v.alt ? `через тиждень: ${v.b ? v.b.name + (v.b.teachers.length ? " — " + v.b.teachers.join(", ") : "") + (v.b.rooms.length ? " (" + v.b.rooms.join(", ") + ")" : "") : "немає уроку"}` : "", v.a && v.a.classes.length > 1 ? "Разом: " + v.a.classes.join(", ") : "", list.length > 1 ? "НАКЛАДКА, у цей час також: " + list.slice(1).map((u) => { const w = unitView(u, L), x = w.a || w.b; return x ? `${x.name}${x.teachers.length ? " — " + x.teachers.join(", ") : ""}` : "?"; }).join("; ") : ""].filter(Boolean).join("\n");
    return `<td class="${cls.join(" ")}${hc}" data-ci="${ci}" data-s="${s}" data-u="${list[0]}" title="${esc(title)}" style="--h:${(v.a || v.b || { hue: 0 }).hue}"><div class="in">${inner}</div>${v.locked ? LOCK_SVG : ""}</td>`;
  }

  function overviewHTML(L) {
    const G = cellsByClass();
    const order = P.classes.map((c, i) => [c, i]).sort((a, b) => M.classSort(a[0], b[0]));
    const D = C.D, Pn = C.P;
    let h = `<table class="tt"><thead><tr><th class="corner day" style="writing-mode:horizontal-tb;transform:none"></th><th class="corner" style="left:30px">№</th>${order.map(([c]) => `<th><button type="button" data-act="open-class" data-id="${c.id}">${esc(c.name)}</button></th>`).join("")}</tr></thead><tbody>`;
    for (let d = 0; d < D; d++) {
      for (let p = 0; p < Pn; p++) {
        h += `<tr class="${p === 0 ? "dstart" : ""}">${p === 0 ? `<th class="day" rowspan="${Pn}">${DAYS[d]}</th>` : ""}<td class="n">${p + 1}</td>`;
        for (const [, ci] of order) h += lessonCell(G, ci, d * Pn + p, L, false);
        h += "</tr>";
      }
    }
    return h + "</tbody></table>";
  }

  function classGridHTML(L) {
    const G = cellsByClass();
    const ci = P.classes.findIndex((c) => c.id === ui.cls);
    if (ci < 0) return `<p class="loading">Немає класів.</p>`;
    const D = C.D, Pn = C.P;
    const lens = dayLens(G, ci);
    const bells = P.site.bells || [];
    const ld = dayLoads(ci);
    let h = `<table class="tt"><thead><tr><th class="corner" style="left:0">№</th>${Array.from({ length: D }, (_, d) => `<th class="${ld && ld.bad[d] ? "heavy" : ""}">${DAYS[d]}<span class="mark muted">${lens[d]} ${plural(lens[d], "урок", "уроки", "уроків")}${ld ? ` · навантаж. ${fmt(ld.load[d])}` : ""}</span>${ld && ld.bad[d] ? `<span class="mark" title="Санітарний регламент: найбільше навантаження — у вівторок і середу">важчий за вт/ср</span>` : ""}</th>`).join("")}</tr></thead><tbody>`;
    for (let p = 0; p < Pn; p++) {
      h += `<tr><td class="n" style="left:0;width:56px">${p + 1}${bells[p] ? `<span class="mark">${esc(bells[p].from)}</span>` : ""}</td>`;
      for (let d = 0; d < D; d++) h += lessonCell(G, ci, d * Pn + p, L, true);
      h += "</tr>";
    }
    return h + "</tbody></table>";
  }

  // навантаження класу за днями (урок — 1, складний — 2) і дні, важчі, ніж дозволяє правило «найбільше — вт і ср»
  function dayLoads(ci) {
    const c = rep && rep.classes.find((x) => C.res[x.r].id === P.classes[ci].id);
    if (!c || !c.load || C.D < 5) return null;
    const L = c.load, lo = Math.min(L[1], L[2]), hi = Math.max(L[1], L[2]);
    return { load: L, bad: L.map((v, d) => (d === 0 || d === 4 || d === 5 ? v > lo + 1e-9 : d === 3 ? v > hi + 1e-9 : false)) };
  }
  function teacherGridHTML(L) {
    const tid = ui.teacher;
    if (!tid) return `<p class="loading">У навантаженні ще немає вчителів.</p>`;
    const TG = M.teacherGrid(P, C, slots);
    const cells = TG.get(tid) || Array.from({ length: C.S }, () => []);
    const D = C.D, Pn = C.P;
    const t = L.t.get(tid);
    const tr = rep && rep.teachers.find((x) => C.res[x.r].id === tid);
    const bells = P.site.bells || [];
    const first = [], last = [];
    for (let d = 0; d < D; d++) {
      let f = -1, l = -1;
      for (let p = 0; p < Pn; p++) if (cells[d * Pn + p].length) { if (f < 0) f = p; l = p; }
      first.push(f); last.push(l);
    }
    const pref = t && t.method !== "auto" && t.method !== "none" ? Number(t.method) : -1;
    let h = `<table class="tt tview"><thead><tr><th class="corner" style="left:0">№</th>${Array.from({ length: D }, (_, d) => {
      const n = cells.slice(d * Pn, d * Pn + Pn).filter((x) => x.length).length;
      const free = first[d] < 0;
      return `<th class="${free ? "free" : ""}">${DAYS[d]}<span class="mark">${free ? (pref === d || (tr && tr.freeDay === d) ? "методичний день" : "вільний") : `${n} ${plural(n, "урок", "уроки", "уроків")}`}${!free && pref === d ? " · мав бути вільним" : ""}</span></th>`;
    }).join("")}</tr></thead><tbody>`;
    for (let p = 0; p < Pn; p++) {
      h += `<tr><td class="n" style="left:0;width:56px">${p + 1}${bells[p] ? `<span class="mark">${esc(bells[p].from)}</span>` : ""}</td>`;
      for (let d = 0; d < D; d++) {
        const s = d * Pn + p, list = cells[s];
        const hc = sel && hints ? (hints.get(s) ? " h-" + hints.get(s) : "") : "";
        if (!list.length) {
          const win = first[d] >= 0 && p > first[d] && p < last[d];
          h += `<td class="cell empty big${win ? " window" : ""}${hc}" data-s="${s}" data-tv="1">${win ? '<div class="in"><span class="t">вікно</span></div>' : '<div class="in"></div>'}</td>`;
          continue;
        }
        const e0 = list[0];
        const v = unitView(e0.unit, L);
        const part = e0.week === 1 ? v.b : v.a;
        const conflict = list.length > 1 && !(list.length === 2 && list[0].week >= 0 && list[1].week >= 0 && list[0].week !== list[1].week);
        const label = list.map((e) => {
          const vv = unitView(e.unit, L), pp = e.week === 1 ? vv.b : vv.a, rm = teacherRoom(e, tid, L);
          return `${pp ? pp.classes.join("+") : "?"} · ${pp ? pp.short : ""}${rm ? ` · ${roomShort(rm)}` : ""}${e.week >= 0 ? ` (тиж. ${e.week + 1})` : ""}`;
        });
        const isSel = sel && list.some((e) => e.unit === sel.u);
        h += `<td class="cell big${conflict ? " conflict" : ""}${isSel ? " sel" : ""}${hc}" data-s="${s}" data-u="${e0.unit}" data-tv="1" style="--h:${part ? part.hue : 0}" title="${esc(label.join("\n"))}"><div class="in"><span class="s">${esc(part ? part.classes.join("+") : "")}</span><span class="t">${esc(label.map((x) => x.split(" · ").slice(1).join(" · ")).join(" / "))}</span></div>${v.locked ? LOCK_SVG : ""}</td>`;
      }
      h += "</tr>";
    }
    h += "</tbody></table>";
    if (tr) h += `<p class="small muted" style="padding:8px 10px;margin:0">${esc(t.name)}: ${fmt(tr.lessons)} ${plural(tr.lessons, "урок", "уроки", "уроків")} на тиждень, вікон ${fmt(tr.windows)}${tr.methodWanted ? `, методичний день: ${tr.freeDay >= 0 ? DAYS[tr.freeDay].toLowerCase() : "немає"}` : ""}.</p>`;
    return h;
  }

  function teachersMatrixHTML(L) {
    const TG = M.teacherGrid(P, C, slots);
    const D = C.D, Pn = C.P;
    const list = P.teachers.filter((t) => TG.has(t.id)).sort((a, b) => a.name.localeCompare(b.name, "uk"));
    const repBy = new Map((rep ? rep.teachers : []).map((x) => [C.res[x.r].id, x]));
    let h = `<table class="tm"><thead><tr><th class="name" rowspan="2">Вчитель</th>${Array.from({ length: D }, (_, d) => `<th colspan="${Pn}" class="dsep">${DAYS[d]}</th>`).join("")}<th rowspan="2">Год</th><th rowspan="2">Вікна</th><th rowspan="2">Метод. день</th></tr><tr>`;
    for (let d = 0; d < D; d++) for (let p = 0; p < Pn; p++) h += `<th class="${p === 0 ? "dsep" : ""}">${p + 1}</th>`;
    h += `</tr></thead><tbody>`;
    for (const t of list) {
      const cells = TG.get(t.id);
      const r = repBy.get(t.id);
      h += `<tr><th class="name"><button type="button" data-act="open-teacher" data-id="${t.id}" title="${esc(t.name)}">${esc(M.shortName(t.name))}</button></th>`;
      for (let d = 0; d < D; d++) {
        let f = -1, l = -1;
        for (let p = 0; p < Pn; p++) if (cells[d * Pn + p].length) { if (f < 0) f = p; l = p; }
        for (let p = 0; p < Pn; p++) {
          const x = cells[d * Pn + p];
          const sep = p === 0 ? " dsep" : "";
          if (x.length) {
            const vv = unitView(x[0].unit, L), pp = x[0].week === 1 ? vv.b : vv.a;
            const conflict = x.length > 1 && !(x.length === 2 && x[0].week >= 0 && x[1].week >= 0 && x[0].week !== x[1].week);
            const txt = uniq(x.map((e) => { const v2 = unitView(e.unit, L), p2 = e.week === 1 ? v2.b : v2.a; return p2 ? p2.classes.map(clsShort).join("+") : "?"; })).join("/");
            h += `<td class="l${conflict ? " c2" : ""}${sep}" style="--h:${pp ? pp.hue : 0}" title="${esc(x.map((e) => { const v2 = unitView(e.unit, L), p2 = e.week === 1 ? v2.b : v2.a; return `${p2 ? p2.classes.join("+") + " — " + p2.name : ""}${e.week >= 0 ? " (тиж. " + (e.week + 1) + ")" : ""}`; }).join("\n"))}">${esc(txt)}</td>`;
          } else if (f >= 0 && p > f && p < l) h += `<td class="w${sep}" title="вікно"></td>`;
          else if (f < 0) h += `<td class="off${sep}"></td>`;
          else h += `<td class="${sep.trim()}"></td>`;
        }
      }
      h += `<td class="sum num">${r ? fmt(r.lessons) : ""}</td><td class="sum num">${r && r.windows ? `<b style="color:var(--bad)">${fmt(r.windows)}</b>` : "0"}</td><td class="sum">${r ? (r.methodWanted ? (r.freeDay >= 0 ? DSH[r.freeDay] : '<b style="color:var(--warn)">немає</b>') : '<span class="muted">не треба</span>') : ""}</td></tr>`;
    }
    return h + "</tbody></table>";
  }

  function rulesHTML() {
    return `<h3>Що врахує програма</h3><ul class="plain help">
      <li>Жодних накладок у класів, вчителів і кабінетів.</li>
      <li>У класів немає вікон, уроки рівномірно розкладені по днях.</li>
      <li>У вчителів якомога менше вікон, а довгих вікон програма уникає найбільше.</li>
      <li>Методичний день кожному, кому він потрібен.</li>
      <li>Той самий предмет не двічі на день, складні предмети на 2–4 уроках.</li>
      <li>Найбільше навантаження у вівторок і середу, як вимагає санітарний регламент.</li></ul>
      <p class="help">Що важливіше, а що менш важливо, можна змінити в кроці «Правила».</p>`;
  }
  // Де саме вікна вчителя: «Пн 3-й; Ср 4–5-й; Чт 2-й (1-й тиж.)» — уроки без заняття між першим і останнім уроком дня.
  // cells — рядок вчителя з M.teacherGrid; byDay — вікна за днями зі звіту (порожні дні пропускаються).
  function windowSpots(cells, byDay) {
    if (!cells) return "";
    const D = C.D, Pn = C.P, W = C.W;
    const nums = (a) => {
      const out = [];
      for (let i = 0; i < a.length; i++) {
        let j = i;
        while (j + 1 < a.length && a[j + 1] === a[j] + 1) j++;
        out.push(j > i ? `${a[i] + 1}–${a[j] + 1}-й` : `${a[i] + 1}-й`);
        i = j;
      }
      return out.join(", ");
    };
    const parts = [];
    for (let d = 0; d < D; d++) {
      if (byDay && !(byDay[d] > 0.01)) continue;
      const holes = [];
      for (let w = 0; w < W; w++) {
        const busy = [];
        for (let p = 0; p < Pn; p++) busy.push(cells[d * Pn + p].some((e) => e.week < 0 || e.week === w));
        const f = busy.indexOf(true), l = busy.lastIndexOf(true), h = [];
        if (f >= 0) for (let p = f + 1; p < l; p++) if (!busy[p]) h.push(p);
        holes.push(h);
      }
      const both = W === 1 ? holes[0] : holes[0].filter((p) => holes[1].includes(p));
      if (both.length) parts.push(`${DSH[d]} ${nums(both)}`);
      if (W === 2) holes.forEach((h, w) => {
        const only = h.filter((p) => !holes[1 - w].includes(p));
        if (only.length) parts.push(`${DSH[d]} ${nums(only)} (${w + 1}-й тиж.)`);
      });
    }
    return parts.join("; ");
  }
  // Деталі проблем для бічної панелі
  function issuesHTML(L) {
    if (!rep) return "";
    const placed = placedCount();
    if (!placed) return rulesHTML();
    const D = C.D, Pn = C.P, S = C.S, W = C.W;
    const items = [];
    const G = cellsByClass();
    const unplaced = C.units.length - placed;
    if (unplaced) items.push(`<div class="issue error"><span class="dot"></span><span>${unplaced} ${plural(unplaced, "урок не розставлено", "уроки не розставлено", "уроків не розставлено")} (навантаження змінилося). <button class="lnk" data-act="improve">Доставити й покращити</button></span></div>`);
    // накладки й вікна класів
    const hardList = [];
    P.classes.forEach((c, ci) => {
      const lens = dayLens(G, ci);
      for (let d = 0; d < D; d++) for (let p = 0; p < Pn; p++) {
        const x = G[ci * S + d * Pn + p];
        if (x.length > 1) hardList.push(`${c.name}: два уроки одночасно — ${DSH[d]}, ${p + 1}-й`);
        else if (!x.length && p < lens[d]) hardList.push(`${c.name}: вікно — ${DSH[d]}, ${p + 1}-й урок`);
      }
    });
    const TG = M.teacherGrid(P, C, slots);
    for (const [tid, cells] of TG) for (let s = 0; s < S; s++) {
      const x = cells[s];
      if (x.length > 1 && !(x.length === 2 && x[0].week >= 0 && x[1].week >= 0 && x[0].week !== x[1].week)) hardList.push(`${M.shortName((L.t.get(tid) || {}).name || "?")}: два уроки одночасно — ${DSH[(s / Pn) | 0]}, ${(s % Pn) + 1}-й`);
    }
    C.units.forEach((u, i) => {
      const al = C.problem.units[i].allow, s = slots[i];
      if (!al || !(s >= 0) || al[s]) return;
      const A = C.acts[u.acts.find((x) => x >= 0 && C.acts[x].allow)];
      if (!A) return;
      const sb = A.subjects.map((x) => L.s.get(x)).find((x) => M.isBooked(x));
      hardList.push(`${A.classes.map((c) => (L.c.get(c) || {}).name).join("+")}: ${A.name} — ${DSH[(s / Pn) | 0]}, ${(s % Pn) + 1}-й урок, а заброньовано ${sb ? M.bookedLabel(sb) : "інший час"}`);
    });
    if (rep.forbidden - rep.offBooked > 0) hardList.push(`уроків у заборонений для вчителя час: ${rep.forbidden - rep.offBooked}`);
    if (rep.classOver) hardList.push(`понад максимум уроків класу на день: ${rep.classOver}`);
    if (rep.conflicts.room) hardList.push(`накладок кабінетів: ${rep.conflicts.room}`);
    if (hardList.length) items.push(`<div class="issue error"><span class="dot"></span><span><b>Порушення</b><ul class="plain">${hardList.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>Натисніть «Покращити» або переставте вручну.</span></div>`);
    else items.push(`<div class="issue ok"><span class="dot"></span><span>Накладок немає, у класів немає вікон.</span></div>`);
    // вікна вчителів
    // усі вчителі з вікнами (більше вікон — вище) і де саме вікна: день і номери уроків
    const tw = rep.teachers.filter((x) => x.windows > 0.01).map((x) => { const id = C.res[x.r].id; return { x, id, t: L.t.get(id) || {} }; })
      .sort((a, b) => b.x.windows - a.x.windows || String(a.t.name || "").localeCompare(String(b.t.name || ""), "uk"));
    if (tw.length) items.push(`<div class="issue warn" id="twList"><span class="dot"></span><span><b>Вікна у ${count(tw.length, "вчителя", "вчителів", "вчителів")}</b><ul class="plain tw">${tw.map(({ x, id, t }) => { const spots = windowSpots(TG.get(id), x.windowsByDay); return `<li><button class="lnk" data-act="open-teacher" data-id="${id}" title="${esc(t.name || "")}: відкрити розклад">${esc(M.shortName(t.name))}</button> — ${fmt(x.windows)} ${plural(x.windows, "вікно", "вікна", "вікон", "вікна")}${spots ? `: ${esc(spots)}` : ""}</li>`; }).join("")}</ul><span class="small">Після дня — номери уроків, на яких вікно. Клацніть прізвище, щоб відкрити розклад вчителя.</span></span></div>`);
    else items.push(`<div class="issue ok"><span class="dot"></span><span>У жодного вчителя немає вікон.</span></div>`);
    // методичний день
    if (P.settings.method) {
      const nm = rep.teachers.filter((x) => x.methodWanted && x.freeDay < 0);
      if (nm.length) items.push(`<div class="issue warn"><span class="dot"></span><span><b>Без методичного дня</b><ul class="plain">${nm.map((x) => { const id = C.res[x.r].id; const t = L.t.get(id) || {}; return `<li><button class="lnk" data-act="open-teacher" data-id="${id}">${esc(M.shortName(t.name))}</button> — ${fmt(x.lessons)} год, по днях ${x.days.join("·")}</li>`; }).join("")}</ul><span class="small">Великому навантаженню вільний день може не вміститися: дозвольте більше уроків на день або зніміть вимогу у вкладці «Вчителі».</span></span></div>`);
      else if (rep.methodWanted) items.push(`<div class="issue ok"><span class="dot"></span><span>Методичний день мають усі ${rep.methodWanted}, кому він потрібен.</span></div>`);
    }
    // предмет двічі на день
    const reps = [];
    const per = new Int16Array(C.acts.length * 2 * D);
    C.units.forEach((u, i) => {
      if (!(slots[i] >= 0)) return;
      const d = (slots[i] / Pn) | 0;
      for (let w = 0; w < 2; w++) { const a = u.acts[Math.min(w, u.acts.length - 1)]; if (a >= 0) per[(a * 2 + w) * D + d]++; }
    });
    C.acts.forEach((A, a) => {
      const maxDay = C.problem.acts[a].maxDay;
      for (let d = 0; d < D; d++) {
        const n0 = per[(a * 2) * D + d], n1 = per[(a * 2 + 1) * D + d];
        const who = `${A.classes.map((c) => (L.c.get(c) || {}).name).join("+")}: ${A.name}`;
        if (n0 === n1) { if (n0 > maxDay) reps.push(`${who} ${n0} рази — ${DSH[d]}`); }
        else [n0, n1].forEach((n, w) => { if (n > maxDay) reps.push(`${who} ${n} рази — ${DSH[d]}, тиж. ${w + 1}`); });
      }
    });
    if (reps.length) items.push(`<div class="issue warn"><span class="dot"></span><span><b>Предмет кілька разів на день</b><ul class="plain">${uniq(reps).map((x) => `<li>${esc(x)}</li>`).join("")}</ul></span></div>`);
    // навантаження за днями: найбільше — у вівторок і середу (санітарний регламент, додаток 7)
    const shapeBad = P.classes.map((c, ci) => [c, dayLoads(ci)]).filter(([, x]) => x && x.bad.some(Boolean)).sort((a, b) => M.classSort(a[0], b[0]));
    if (shapeBad.length) items.push(`<div class="issue warn"><span class="dot"></span><span><b>Найважчий день не у вівторок чи середу</b><ul class="plain">${shapeBad.map(([c, x]) => `<li><button class="lnk" data-act="open-class" data-id="${c.id}">${esc(c.name)}</button> — ${x.load.map((v, d) => (x.bad[d] ? `<b>${DSH[d]} ${fmt(v)}</b>` : `${DSH[d]} ${fmt(v)}`)).join(" · ")}</li>`).join("")}</ul><span class="small">Навантаження дня: урок — 1, складний — 2. Санітарний регламент радить найбільше навантаження у вівторок і середу, у понеділок і п'ятницю — менше.</span></span></div>`);
    else if (rep.shapeBad != null) items.push(`<div class="issue ok"><span class="dot"></span><span>У всіх класів найбільше навантаження — у вівторок і середу.</span></div>`);
    // класи: уроків по днях
    const lensAll = P.classes.map((c, ci) => [c, dayLens(G, ci)]).sort((a, b) => M.classSort(a[0], b[0]));
    items.push(`<details class="more"><summary>Уроків на день у класах</summary><table class="data" style="margin-top:6px"><tbody>${lensAll.map(([c, l]) => `<tr><td>${esc(c.name)}</td><td class="num">${l.join(" · ")}</td></tr>`).join("")}</tbody></table></details>`);
    return `<h3>Якість розкладу</h3><div class="issues">${items.join("")}</div>`;
  }

  function computeHints() {
    hints = new Map();
    if (!sel || !eng) return;
    const seed = eng.ucls[sel.u];
    for (let s = 0; s < C.S; s++) {
      if (s === sel.x) continue;
      const r = eng.tryExchange(sel.x, s, seed);
      if (!r) continue;
      hints.set(s, r.dHard < -1e-9 ? "good" : r.dHard > 1e-9 ? "bad" : r.dSoft <= 0.01 ? "good" : "ok");
    }
  }

  function clickCell(td) {
    if (job || !eng) return;
    const s = Number(td.dataset.s);
    const u = td.dataset.u != null ? Number(td.dataset.u) : -1;
    const otherClass = sel && td.dataset.ci != null && !eng.ucls[sel.u].includes(Number(td.dataset.ci));
    if (sel && !otherClass && s !== sel.x && hints && hints.has(s)) {
      const seed = eng.ucls[sel.u];
      const r = eng.tryExchange(sel.x, s, seed);
      undoS.push(JSON.stringify(P)); redoS.length = 0;
      if (eng.doExchange(sel.x, s, seed)) {
        slots = Array.from(eng.slot);
        M.storeSlots(P, C, slots);
        rep = eng.report();
        persist();
        toast(r && r.dHard > 0 ? "Переставлено, але з'явилися порушення" : "Переставлено");
      }
      sel = null; hints = null;
      render();
      return;
    }
    if (u >= 0 && (!sel || sel.u !== u)) {
      sel = { u, x: slots[u] };
      computeHints();
    } else { sel = null; hints = null; }
    render();
  }

  // ---------- перетягування уроків (миша — одразу, дотик — після довгого натискання) ----------
  // Перетягнути урок на іншу клітинку = вибрати його й клацнути ту клітинку: та сама перевірка й підказки (зелене — краще).
  const dnd = { st: null, on: false, ghost: null, over: null, ended: 0, timer: 0 };
  function dndCell(x, y) {
    if (dnd.ghost) dnd.ghost.style.display = "none";
    const el = document.elementFromPoint(x, y);
    if (dnd.ghost) dnd.ghost.style.display = "";
    const td = el && el.closest ? el.closest("#ttgrid td.cell[data-s]") : null;
    return td;
  }
  // підказки на місці, без перемальовування сітки: клітинку під пальцем не можна прибирати з сторінки,
  // інакше браузер «губить» дотик і починає прокрутку
  function paintHints() {
    $$("#ttgrid td.cell[data-s]").forEach((td) => {
      td.classList.remove("h-good", "h-ok", "h-bad", "dim", "sel");
      const ci = td.dataset.ci != null ? Number(td.dataset.ci) : null, h = hintClass(Number(td.dataset.s), ci).trim();
      if (h) td.classList.add(h);
      if (sel && td.dataset.u != null && Number(td.dataset.u) === sel.u) td.classList.add("sel");
    });
  }
  function dndStart(e) {
    const st = dnd.st;
    if (!st || job || !eng) return;
    dnd.on = true;
    if (!sel || sel.u !== st.u) { sel = { u: st.u, x: slots[st.u] }; computeHints(); paintHints(); }
    const v = unitView(st.u, lk());
    const g = document.createElement("div");
    g.className = "dnd-ghost";
    g.textContent = v.a ? v.a.short : v.b ? v.b.short : "урок";
    document.body.appendChild(g);
    dnd.ghost = g;
    document.body.classList.add("dragging");
    dndMove(e);
  }
  function dndMove(e) {
    if (!dnd.on) return;
    const g = dnd.ghost;
    g.style.left = e.clientX + 12 + "px"; g.style.top = e.clientY + 12 + "px";
    const td = dndCell(e.clientX, e.clientY);
    if (dnd.over && dnd.over !== td) dnd.over.classList.remove("drop");
    dnd.over = td;
    const s = td ? Number(td.dataset.s) : -1;
    const h = td && hints && s !== sel.x ? hints.get(s) : "";
    g.dataset.h = h || "";
    g.textContent = g.textContent.split(" → ")[0] + (h ? ` → ${h === "good" ? "краще" : h === "bad" ? "гірше" : "можна"}` : "");
    if (td && h) td.classList.add("drop");
  }
  function dndEnd(e, cancel) {
    clearTimeout(dnd.timer);
    const was = dnd.on, td = was && !cancel ? dndCell(e.clientX, e.clientY) : null;
    if (dnd.ghost) dnd.ghost.remove();
    if (dnd.over) dnd.over.classList.remove("drop");
    document.body.classList.remove("dragging");
    Object.assign(dnd, { st: null, on: false, ghost: null, over: null });
    if (!was) return;
    dnd.ended = Date.now();
    if (td && sel && Number(td.dataset.s) !== sel.x) clickCell(td);
    else render(); // вибраний урок лишається вибраним (кнопки «Закріпити», «Скасувати»)
  }
  main.addEventListener("pointerdown", (e) => {
    if (ui.tab !== "timetable" || job || !eng || (e.pointerType === "mouse" && e.button !== 0)) return;
    const td = e.target.closest("#ttgrid td.cell[data-u]");
    if (!td) return;
    dnd.st = { u: Number(td.dataset.u), x: e.clientX, y: e.clientY, touch: e.pointerType !== "mouse" };
    // дотик: довге натискання (без руху) починає перетягування; рух одразу — звичайна прокрутка
    if (dnd.st.touch) dnd.timer = setTimeout(() => { if (dnd.st) { dndStart(e); if (navigator.vibrate) navigator.vibrate(15); } }, 350);
  });
  document.addEventListener("pointermove", (e) => {
    const st = dnd.st;
    if (!st) return;
    if (dnd.on) { e.preventDefault(); dndMove(e); return; }
    const far = Math.hypot(e.clientX - st.x, e.clientY - st.y) > (st.touch ? 10 : 6);
    if (!far) return;
    if (st.touch) { clearTimeout(dnd.timer); dnd.st = null; return; } // це прокрутка
    dndStart(e);
  });
  document.addEventListener("pointerup", (e) => { if (dnd.st || dnd.on) dndEnd(e, false); });
  document.addEventListener("pointercancel", (e) => { if (dnd.st || dnd.on) dndEnd(e, true); });
  // під час перетягування пальцем сторінка не прокручується
  document.addEventListener("touchmove", (e) => { if (dnd.on) e.preventDefault(); }, { passive: false });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && dnd.on) dndEnd(e, true); });

  function toggleLock() {
    if (!sel) return;
    const key = C.units[sel.u].key;
    undoS.push(JSON.stringify(P)); redoS.length = 0;
    const locked = new Set(P.timetable.locked);
    if (locked.has(key)) { locked.delete(key); C.problem.units[sel.u].fixed = -1; eng.fixed[sel.u] = -1; toast("Урок відкріплено"); }
    else { locked.add(key); C.problem.units[sel.u].fixed = slots[sel.u]; eng.fixed[sel.u] = slots[sel.u]; toast("Урок закріплено: пошук його не рухатиме"); }
    P.timetable.locked = [...locked];
    persist();
    computeHints();
    render();
  }

  // Закріпити (відкріпити) всі розставлені уроки вибраних класів, напр. 1–4 класи з паперового розкладу
  function lockClassesDialog() {
    if (!ensure()) return;
    const locked = new Set(P.timetable.locked);
    const unitsOf = (cid) => C.units.map((u, i) => i).filter((i) => C.units[i].acts.some((a) => a >= 0 && C.acts[a].classes.includes(cid)));
    const rows = P.classes.slice().sort(M.classSort).map((c) => {
      const us = unitsOf(c.id).filter((i) => slots[i] >= 0);
      const n = us.filter((i) => locked.has(C.units[i].key)).length;
      return { c, us, n, state: !us.length || !n ? "none" : n === us.length ? "all" : "some" };
    });
    openDialog("Закріпити класи", `<p class="help">Закріплені уроки пошук не рухає — ні «Скласти заново», ні «Покращити». Зручно, наприклад, для 1–4 класів, внесених з паперового розкладу: решта складається навколо них. Окремий урок закріплюють, клацнувши його в розкладі.</p>
      <div class="row" style="margin:8px 0">${[["prim", "1–4 класи"], ["all", "Усі"], ["none", "Жодного"]].map(([k, t]) => `<button class="btn small" type="button" data-lq="${k}">${t}</button>`).join("")}</div>
      <table class="data"><tbody>${rows.map((r, i) => `<tr><td><label class="chk"><input type="checkbox" class="lkc" data-i="${i}" ${r.state === "all" ? "checked" : ""}> ${esc(r.c.name)}</label></td><td class="small muted">${r.us.length ? `закріплено ${r.n} з ${r.us.length}` : "уроків ще немає"}</td></tr>`).join("")}</tbody></table>`,
    [{ label: "Скасувати" }, { label: "Застосувати", cls: "primary", action: () => {
      const boxes = $$(".lkc", dlg);
      let on = 0, off = 0;
      undoS.push(JSON.stringify(P)); redoS.length = 0;
      boxes.forEach((b) => {
        const r = rows[Number(b.dataset.i)];
        if (b.indeterminate) return; // клас не чіпали
        if (b.checked && r.state !== "all") r.us.forEach((i) => { if (!locked.has(C.units[i].key)) { locked.add(C.units[i].key); C.problem.units[i].fixed = slots[i]; eng.fixed[i] = slots[i]; on++; } });
        if (!b.checked && r.state !== "none") r.us.forEach((i) => { if (locked.delete(C.units[i].key)) { C.problem.units[i].fixed = -1; eng.fixed[i] = -1; off++; } });
      });
      P.timetable.locked = [...locked];
      M.storeSlots(P, C, slots);
      persist();
      computeHints();
      render();
      toast(on || off ? [on ? `Закріплено уроків: ${on}` : "", off ? `відкріплено: ${off}` : ""].filter(Boolean).join(", ") : "Нічого не змінено");
    } }], (d) => {
      $$(".lkc", d).forEach((b) => { if (rows[Number(b.dataset.i)].state === "some") b.indeterminate = true; });
      $(".db", d).addEventListener("click", (e) => {
        const q = e.target.closest("[data-lq]");
        if (!q) return;
        $$(".lkc", d).forEach((b) => {
          const g = M.parseClassName(rows[Number(b.dataset.i)].c.name).grade;
          if (q.dataset.lq === "prim" && !(g >= 1 && g <= 4)) return;
          b.indeterminate = false;
          b.checked = q.dataset.lq !== "none";
        });
      });
    });
  }

  // ---------- пошук розкладу ----------
  const better = (h, s, h0, s0) => h0 == null || h < h0 - 1e-9 || (h < h0 + 1e-9 && s < s0 - 1e-9);
  function ensureWorkers() {
    try {
      while (workers.length < POOL) {
        const i = workers.length;
        const w = new Worker(SOLVER);
        w.onmessage = (e) => job && job.onMsg && job.onMsg(e.data, i);
        w.onerror = (ev) => { if (ev && ev.preventDefault) ev.preventDefault(); if (job && job.onMsg) job.onMsg({ type: "error", id: job.id, message: "пошук не запустився" }, i); };
        workers.push(w);
      }
    } catch (e) { /* без Web Worker (напр. сторінка відкрита як файл) */ }
    return workers.length;
  }

  function solve(mode) {
    if (!ensure()) return;
    const errs = M.validate(P).filter((v) => v.level === "error");
    if (errs.length) { ui.tab = "check"; render(); toast("Спершу виправте помилки в даних"); return; }
    stopSolve(true);
    sel = null; hints = null;
    const init = mode === "improve" ? slots.slice() : C.units.map((u, i) => (C.problem.units[i].fixed >= 0 ? C.problem.units[i].fixed : -1));
    const n = ensureWorkers();
    const my = { id: ++jobSeq, mode, comp: C, t0: Date.now(), limit: ui.time * 1000, iter: 0, n: Math.max(1, n), st: [], bestH: null, bestS: null, err: "" };
    job = my;
    const seed = (Math.random() * 1e9) | 0;
    const finish = () => {
      const res = my.st.filter((x) => x && x.final).map((x) => x.final);
      if (!res.length) { job = null; render(); toast("Помилка пошуку: " + (my.err || "невідома"), 6000); return; }
      res.sort((a, b) => (better(a.report.hard, a.report.soft, b.report.hard, b.report.soft) ? -1 : 1));
      slots = res[0].slots.slice();
      eng.load(slots);
      rep = eng.report();
      undoS.push(JSON.stringify(P)); redoS.length = 0;
      M.storeSlots(P, C, slots);
      job = null;
      persist();
      render();
      toast(rep.hard ? `Готово, але лишилося порушень: ${Math.max(1, Math.round(rep.hard))}. Спробуйте «Покращити» або збільшити час.` : `Готово: накладок немає, вікон у вчителів ${fmt(rep.windows)}${res.length > 1 ? ` (найкращий з ${res.length} пошуків)` : ""}`, 5000);
    };
    my.onMsg = (m, i) => {
      if (job !== my || my.comp !== C || m.id !== my.id) return;
      const w = my.st[i] || (my.st[i] = { iter: 0 });
      if (m.type === "progress") {
        w.iter = m.iter;
        my.iter = my.st.reduce((a, x) => a + ((x && x.iter) || 0), 0);
        if (m.best && better(m.bestH, m.bestS, my.bestH, my.bestS)) {
          my.bestH = m.bestH; my.bestS = m.bestS;
          slots = m.best.slice(); eng.load(slots); rep = eng.report(); refreshLive();
        }
        updateProgress();
      } else if (m.type === "done" || m.type === "error") {
        if (m.type === "done") { w.final = m; w.iter = m.iter; } else my.err = m.message;
        w.done = true;
        if (my.st.filter((x) => x && x.done).length >= my.n) finish();
      }
    };
    if (n) workers.forEach((w, i) => w.postMessage({ cmd: "solve", id: my.id, problem: C.problem, init, timeLimit: my.limit, seed: (seed + i * 7919) | 0 }));
    else runInPage(my, init, seed);
    render();
  }

  // Запасний варіант без Web Worker (напр. сторінка відкрита як файл): пошук порціями в цій вкладці.
  function runInPage(my, init, seed) {
    const e2 = new X.Engine(C.problem);
    e2.init(init, seed);
    const st = e2.search({ timeLimit: my.limit, seed });
    my.stopFn = () => { st.done = true; };
    let lastBest = 0;
    const tick = () => {
      if (job !== my) return;
      st.run(3000);
      const now = Date.now();
      const msg = { type: "progress", id: my.id, iter: st.iter, bestH: st.bestH, bestS: st.bestS };
      if (now - lastBest > 1500) { msg.best = Array.from(st.best); lastBest = now; }
      if (st.done) { e2.load(st.best); my.onMsg({ type: "done", id: my.id, slots: Array.from(e2.slot), report: e2.report(), iter: st.iter }, 0); return; }
      my.onMsg(msg, 0);
      setTimeout(tick, 0);
    };
    setTimeout(tick, 0);
  }

  function stopSolve(discard) {
    if (!job) return;
    const j = job;
    if (discard) job = null;
    workers.forEach((w) => w.postMessage({ cmd: "stop" }));
    if (j.stopFn) j.stopFn();
  }

  function updateProgress() {
    if (!job) return;
    const f = Math.min(1, (Date.now() - job.t0) / job.limit);
    const bar = $("#prog"), txt = $("#progText");
    if (bar) bar.style.width = (f * 100).toFixed(1) + "%";
    if (txt) txt.textContent = `${clock((Date.now() - job.t0) / 1000)} з ${clock(job.limit / 1000)} · ${job.iter >= 1e6 ? (job.iter / 1e6).toLocaleString("uk-UA", { maximumFractionDigits: 1 }) + " млн" : Math.round(job.iter / 1000).toLocaleString("uk-UA") + " тис."} спроб${job.n > 1 ? ` · ${job.n} ${plural(job.n, "пошук", "пошуки", "пошуків")} одночасно` : ""}`;
  }
  function refreshLive() {
    const L = lk();
    const g = $("#ttgrid"), k = $("#kpis"), i = $("#issues");
    if (g) { const st = g.scrollTop, sl = g.scrollLeft; g.innerHTML = gridHTML(L); g.scrollTop = st; g.scrollLeft = sl; }
    if (k) k.innerHTML = kpisHTML();
    if (i) i.innerHTML = issuesHTML(L);
  }

  // ---------- розділ «Навантаження» ----------
  function viewLoad() {
    const L = lk();
    const f = ui.lf;
    const th = M.teacherHours(P);
    const sortedCls = P.classes.slice().sort(M.classSort);
    const tWithLoad = P.teachers.filter((t) => th.get(t.id)).sort((a, b) => a.name.localeCompare(b.name, "uk"));
    const q = f.q.trim().toLowerCase();
    const match = (l) => {
      if (f.cls && !l.classes.includes(f.cls)) return false;
      if (f.teacher && !l.teachers.includes(f.teacher)) return false;
      if (f.none && l.teachers.length) return false;
      if (f.auto && !l.auto) return false;
      if (q) {
        const txt = [(L.s.get(l.subject) || {}).name, ...l.teachers.map((t) => (L.t.get(t) || {}).name), ...l.classes.map((c) => (L.c.get(c) || {}).name), l.block].join(" ").toLowerCase();
        if (!txt.includes(q)) return false;
      }
      return true;
    };
    const autoN = P.load.filter((l) => l.auto).length;
    const noT = P.load.filter((l) => !l.teachers.length).length;
    const more = ["<b>0,5 години</b> означає урок через тиждень. Дві такі половинки в класі стають в один урок і чергуються: «Історія» одного тижня, «Громадянська освіта» іншого.",
      "<b>Кілька вчителів</b> у рядку: клас ділиться на групи, які вчаться одночасно (мови, інформатика). Додати вчителя можна кнопкою «+ група».",
      "<b>Кілька класів</b> через кому: спільний урок цих класів.",
      "<b>Блок</b> потрібен, коли групи одночасно вчать різні предмети: дві мови, профільні предмети й курси за вибором у 10–12 класах. Напишіть однакову назву блоку в рядках, що мають іти разом.",
      "<b>Чергування</b> (лише для 0,5 год): однакова мітка у двох рядках класу ставить ці предмети в пару. Порожньо: програма підбере пару сама. «—»: другого тижня уроку немає.",
      "<b>Здвоєні</b>: два уроки предмета поспіль.",
      "<b>Кабінет</b> вказуйте, лише якщо він обов'язковий (спортзал, інформатика). Решта уроків ідуть у класі або в кабінеті вчителя."];
    const head = `${secHead("load", "Навантаження", ui.loadView === "plan" ? "Скільки годин на тиждень має кожен предмет у кожному класі. Клацніть клітинку й змініть число." : "Один рядок означає один предмет у класі: хто його веде і скільки годин на тиждень.", more,
      `<div class="seg" role="group" aria-label="Вигляд"><button type="button" data-act="load-view" data-v="list" aria-pressed="${ui.loadView === "list"}">Список</button><button type="button" data-act="load-view" data-v="plan" aria-pressed="${ui.loadView === "plan"}">Години по класах</button></div>
        <button class="btn" type="button" data-act="paste">Вставити з Excel…</button>`)}
    <section class="panel">
      ${noT ? `<div class="issue warn" style="margin-bottom:10px"><span class="dot"></span><span>${count(noT, "рядок", "рядки", "рядків")} без вчителя. Впишіть вчителів самі або візьміть підказку за посадами. <button class="lnk" type="button" data-act="suggest">Підказати вчителів</button></span></div>` : ""}
      ${autoN ? `<div class="issue warn" style="margin-bottom:10px"><span class="dot"></span><span>${count(autoN, "рядок", "рядки", "рядків")} з підказаним вчителем (виділено жовтим). Перевірте їх. <button class="lnk" type="button" data-act="accept-auto">Усе правильно</button> <button class="lnk" type="button" data-act="clear-auto">Прибрати підказки</button></span></div>` : ""}
      <div class="row">
        <label class="field" style="width:150px"><span>Клас</span><select data-act="lf" data-k="cls"><option value="">усі</option>${sortedCls.map((c) => `<option value="${c.id}" ${f.cls === c.id ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></label>
        <label class="field" style="width:240px"><span>Вчитель</span><select data-act="lf" data-k="teacher"><option value="">усі</option>${tWithLoad.map((t) => `<option value="${t.id}" ${f.teacher === t.id ? "selected" : ""}>${esc(t.name)} · ${fmt(th.get(t.id))}</option>`).join("")}</select></label>
        <label class="field" style="width:220px"><span>Пошук</span><input type="text" data-act="lf" data-k="q" data-fk="lf-q" value="${esc(f.q)}" placeholder="предмет, вчитель, блок"></label>
        <label class="chk"><input type="checkbox" data-act="lf" data-k="none" ${f.none ? "checked" : ""}>без вчителя</label>
        <label class="chk"><input type="checkbox" data-act="lf" data-k="auto" ${f.auto ? "checked" : ""}>підказки</label>
        <span class="spacer"></span>
        <button class="btn primary" type="button" data-act="add-row">+ Рядок</button>
      </div>
    </section>`;
    const dl = `<datalist id="dl-subjects">${P.subjects.map((s) => `<option value="${esc(s.name)}">`).join("")}</datalist>
      <datalist id="dl-teachers">${P.teachers.slice().sort((a, b) => a.name.localeCompare(b.name, "uk")).map((t) => `<option value="${esc(t.name)}">${esc(t.role)}</option>`).join("")}</datalist>
      <datalist id="dl-classes">${sortedCls.map((c) => `<option value="${esc(c.name)}">`).join("")}</datalist>
      <datalist id="dl-blocks">${uniq(P.load.map((l) => l.block).filter(Boolean)).map((b) => `<option value="${esc(b)}">`).join("")}</datalist>
      <datalist id="dl-rooms">${P.rooms.map((r) => `<option value="${esc(r.name)}">`).join("")}</datalist>`;
    if (ui.loadView === "plan") return head + dl + planHTML(L, sortedCls);
    const rowHTML = (l) => {
      const tn = l.teachers.map((t) => (L.t.get(t) || {}).name || "");
      const rn = l.rooms.map((r) => (L.r.get(r) || {}).name || "").join(", ");
      return `<tr data-row="${l.id}" class="${l.auto ? "auto" : ""}">
        <td><input type="text" data-f="classes" data-fk="${l.id}:c" value="${esc(l.classes.map((c) => (L.c.get(c) || {}).name).join(", "))}" list="dl-classes" aria-label="Клас" style="width:110px"></td>
        <td><input type="text" data-f="subject" data-fk="${l.id}:s" value="${esc((L.s.get(l.subject) || {}).name || "")}" list="dl-subjects" aria-label="Предмет" style="min-width:190px"></td>
        <td><div class="tlist">${(tn.length ? tn : [""]).map((n, i) => `<input type="text" class="tch" data-f="teacher" data-i="${i}" data-fk="${l.id}:t${i}" value="${esc(n)}" list="dl-teachers" placeholder="вчитель" aria-label="Вчитель">`).join("")}<button class="btn small ghost" type="button" data-act="add-teacher" title="Додати вчителя другої групи (клас ділиться на групи)">+ група</button></div></td>
        <td><input type="number" class="w-h" data-f="hours" data-fk="${l.id}:h" value="${l.hours}" min="0.5" step="0.5" aria-label="Годин на тиждень"></td>
        <td><input type="text" data-f="block" data-fk="${l.id}:b" value="${esc(l.block)}" list="dl-blocks" placeholder="—" aria-label="Блок" style="width:140px"></td>
        <td><input type="text" class="w-s" data-f="pair" data-fk="${l.id}:p" value="${esc(l.pair)}" placeholder="${l.hours % 1 ? "авто" : ""}" ${l.hours % 1 ? "" : "disabled"} aria-label="Чергування" title="Однакова мітка у двох рядках класу: ці предмети чергуються в одному уроці. «—»: через тиждень уроку немає"></td>
        <td style="text-align:center"><input type="checkbox" data-f="double" ${l.double ? "checked" : ""} aria-label="Здвоєні уроки" title="Ставити два уроки поспіль"></td>
        <td><input type="text" data-f="room" data-fk="${l.id}:r" value="${esc(rn)}" list="dl-rooms" placeholder="—" aria-label="Кабінет" style="width:130px"></td>
        <td><button class="x" type="button" data-act="del-row" aria-label="Видалити рядок">×</button></td>
      </tr>`;
    };
    let body = "";
    const multi = P.load.filter((l) => l.classes.length !== 1 && match(l));
    for (const c of sortedCls) {
      const rows = P.load.filter((l) => l.classes.length === 1 && l.classes[0] === c.id && match(l));
      if (!rows.length && (f.cls ? f.cls !== c.id : true) && (f.teacher || f.q || f.none || f.auto || P.load.some((l) => l.classes.includes(c.id)))) continue;
      const s = M.classSlots(P, c.id);
      const max = c.maxDay || M.defaultMaxDay(P, c);
      const ok = s.slots <= max * P.settings.days;
      body += `<tr class="grp"><td colspan="9">${esc(c.name)} <span class="muted">· ${fmt(s.hours)} год · <span class="${ok ? "sum-ok" : "sum-bad"}">${s.slots} ${plural(s.slots, "урок", "уроки", "уроків")} на тиждень</span> · до ${max} на день (${fmt(s.slots / P.settings.days)} у середньому)</span> <button class="btn small ghost" type="button" data-act="add-row" data-cls="${c.id}">+ предмет</button></td></tr>`;
      body += rows.map(rowHTML).join("");
    }
    if (multi.length) {
      body += `<tr class="grp"><td colspan="9">Кілька класів разом <span class="muted">· потоки, профільні групи, вибіркові курси</span></td></tr>`;
      body += multi.map(rowHTML).join("");
    }
    const none = P.load.filter((l) => !l.classes.length);
    if (none.length) body += `<tr class="grp"><td colspan="9">Без класу</td></tr>` + none.map(rowHTML).join("");
    return head + dl + `<section class="panel"><div class="scroll"><table class="data loadt"><thead><tr><th>Клас</th><th>Предмет</th><th>Вчитель</th><th>Годин на тиждень</th><th title="Однакова назва блоку: групи з різними предметами вчаться одночасно">Блок</th><th title="Лише для 0,5 год: з яким предметом чергується через тиждень">Чергу&shy;вання</th><th title="Два уроки поспіль">Здвоєні</th><th title="Лише якщо кабінет обов'язковий">Кабінет</th><th></th></tr></thead><tbody>${body || `<tr><td colspan="9" class="muted" style="padding:16px">Нічого не знайдено.</td></tr>`}</tbody></table></div></section>`;
  }

  // Навчальний план: години предмета в кожному класі; клітинку можна змінити (для класу або всієї паралелі)
  let planExtra = []; // предмети, щойно додані в план (ще без годин)
  function planHTML(L, sortedCls) {
    planExtra = planExtra.filter((id) => P.subjects.some((s) => s.id === id));
    const subjects = P.subjects.filter((s) => P.load.some((l) => l.subject === s.id) || planExtra.includes(s.id));
    let h = `<section class="panel"><div class="row"><p class="help" style="margin:0 auto 0 0">0,5 означає урок через тиждень, порожньо: предмета в класі немає. Жовтим виділено години без вчителя, вписати його можна у «Списку».</p>
      <label class="chk"><input type="checkbox" data-act="plan-par" ${ui.planPar ? "checked" : ""}>однаково для всієї паралелі (5-А і 5-Б)</label></div>
      <div class="scroll" style="margin-top:8px"><table class="pivot"><thead><tr><th>Предмет</th>${sortedCls.map((c) => `<th>${esc(c.name)}</th>`).join("")}</tr></thead><tbody>`;
    for (const s of subjects) {
      h += `<tr><th>${esc(s.name)}</th>`;
      for (const c of sortedCls) {
        const rows = P.load.filter((l) => l.subject === s.id && l.classes.includes(c.id));
        const hrs = rows.reduce((a, l) => a + l.hours, 0);
        const miss = rows.some((l) => !l.teachers.length);
        const who = rows.map((l) => l.teachers.map((t) => (L.t.get(t) || {}).name).join(", ") || "без вчителя").join("; ");
        const editable = !rows.length || (rows.length === 1 && rows[0].classes.length === 1 && !rows[0].block);
        h += editable
          ? `<td class="${miss ? "miss" : ""}"><input class="ph" type="text" inputmode="decimal" data-pc="${c.id}" data-ps="${s.id}" data-fk="pc:${c.id}:${s.id}" value="${hrs ? fmt(hrs) : ""}" aria-label="${esc(s.name)}, ${esc(c.name)}: годин на тиждень" title="${esc(who || "немає в навантаженні")}"></td>`
          : `<td class="ro ${miss ? "miss" : ""}" title="${esc(who)}. Кілька рядків або спільне заняття — змінюйте у «Списку»">${fmt(hrs)}</td>`;
      }
      h += "</tr>";
    }
    h += `<tr><th>Разом годин</th>${sortedCls.map((c) => `<td><b>${fmt(M.classSlots(P, c.id).hours)}</b></td>`).join("")}</tr>`;
    h += `</tbody></table></div>
      <div class="row" style="margin-top:10px"><label class="field" style="width:320px"><span>Додати предмет у план</span><input type="text" data-act="plan-add" list="dl-subjects" placeholder="назва предмета"></label></div></section>`;
    return h;
  }

  function planEdit(t) {
    const cid = t.dataset.pc, sid = t.dataset.ps, raw = t.value.trim();
    const h = raw === "" ? 0 : Math.round((Number(raw.replace(",", ".")) || 0) * 2) / 2;
    if (raw !== "" && !(h > 0)) { toast("Години: число, кратне 0,5 (0,5 — урок через тиждень); порожньо — предмета немає"); render(); return; }
    const c0 = P.classes.find((c) => c.id === cid);
    if (!c0) return;
    const grade = (c) => M.parseClassName(c.name).grade;
    const g = grade(c0);
    const targets = ui.planPar && g ? P.classes.filter((c) => grade(c) === g).sort(M.classSort) : [c0];
    const done = [], skipped = [];
    let noTeacher = 0;
    change(() => {
      for (const c of targets) {
        const rows = P.load.filter((l) => l.subject === sid && l.classes.includes(c.id));
        if (rows.length > 1 || (rows[0] && (rows[0].classes.length > 1 || rows[0].block))) { skipped.push(c.name); continue; }
        const r = rows[0];
        if (!h) { if (r) { P.load = P.load.filter((l) => l !== r); done.push(c.name); } continue; }
        if (r) { if (r.hours !== h) { r.hours = h; if (!(h % 1)) r.pair = ""; done.push(c.name); } continue; }
        // вчитель-підказка: той, хто веде цей предмет у паралелі
        const near = P.load.find((l) => l.subject === sid && l.teachers.length && l.classes.some((x) => { const cc = P.classes.find((k) => k.id === x); return cc && grade(cc) === g; }));
        if (!near) noTeacher++;
        P.load.push({ id: M.newId("l"), classes: [c.id], subject: sid, teachers: near ? near.teachers.slice() : [], hours: h, block: "", double: false, rooms: [], pair: "", auto: !!near });
        done.push(c.name);
      }
    });
    const sname = (P.subjects.find((x) => x.id === sid) || {}).name || "";
    const msg = done.length ? `${sname}: ${done.join(", ")} — ${h ? fmt(h) + " год" : "прибрано"}` : "Нічого не змінено";
    toast(msg + (noTeacher ? `; без вчителя: ${noTeacher} — вкажіть у «Списку»` : "") + (skipped.length ? `; ${skipped.join(", ")}: кілька рядків — змінюйте у «Списку»` : ""), 5000);
  }

  function onLoadChange(t) {
    const tr = t.closest("tr[data-row]");
    if (!tr) return;
    const row = P.load.find((l) => l.id === tr.dataset.row);
    if (!row) return;
    const f = t.dataset.f, v = t.type === "checkbox" ? t.checked : t.value.trim();
    if (f === "classes") {
      const names = String(v).split(/[,;+]/).map((x) => x.trim()).filter(Boolean);
      const ids = [], miss = [];
      for (const n of names) {
        const k = M.normClassName(n).toLowerCase();
        const c = P.classes.find((x) => x.name.toLowerCase() === k || M.normClassName(x.name).toLowerCase() === k);
        if (c) ids.push(c.id); else miss.push(n);
      }
      if (miss.length) { toast(`Немає класу «${miss.join(", ")}» — додайте його в кроці «Дані» → «Класи»`); render(); return; }
      change(() => { row.classes = uniq(ids); });
    } else if (f === "subject") {
      if (!v) { render(); return; }
      change(() => { row.subject = M.addSubject(P, v).id; });
    } else if (f === "teacher") {
      const i = Number(t.dataset.i);
      change(() => {
        const list = row.teachers.slice();
        if (!v) list.splice(i, 1);
        else {
          let tt = M.findTeacher(P, v, false);
          if (!tt) { tt = M.findTeacher(P, v, true); toast(`Додано вчителя «${tt.name}»`); }
          list[i] = tt.id;
        }
        row.teachers = uniq(list.filter(Boolean));
        row.auto = false;
      });
    } else if (f === "hours") {
      const h = Math.round((Number(String(v).replace(",", ".")) || 0) * 2) / 2;
      if (!(h > 0)) { toast("Години: число, кратне 0,5 (0,5 — урок через тиждень)"); render(); return; }
      change(() => { row.hours = h; if (!(h % 1)) row.pair = ""; });
    } else if (f === "block") change(() => { row.block = v; });
    else if (f === "pair") change(() => { row.pair = v; });
    else if (f === "double") change(() => { row.double = !!v; });
    else if (f === "room") change(() => { row.rooms = String(v).split(/[,;+]/).map((x) => x.trim()).filter(Boolean).map((n) => M.addRoom(P, n).id); });
  }

  // ---------- розділ «Класи» ----------
  function viewClasses() {
    const L = lk();
    const sorted = P.classes.slice().sort(M.classSort);
    const D = P.settings.days;
    return `${secHead("classes", "Класи", "Які класи є в ліцеї, з якого уроку вони починають і скільки уроків можуть мати на день.",
      ["<b>Максимум на день</b> обмежує найдовший день. Дні вирівнюються самі: 35 уроків на тиждень дають по 7 на день.",
        "<b>Перший урок</b> змінюйте, лише якщо клас приходить пізніше (друга зміна).",
        "<b>Назва</b> така сама, як на сайті: <code>5-А</code> або просто <code>7</code>, якщо клас у паралелі один.",
        "<b>Наступний навчальний рік</b> створює окремий розклад, де класи вже перейшли на рік вище. Теперішній не змінюється.",
        "<b>Профільні групи</b> додають приклад для 10–12 класів, де частина уроків іде групами за профілем."],
      `<button class="btn" type="button" data-act="profile-block">Профільні групи…</button><button class="btn" type="button" data-act="next-year">Наступний навчальний рік…</button><button class="btn primary" type="button" data-act="add-class">+ Клас</button>`)}
    <section class="panel">
      <datalist id="dl-teachers">${P.teachers.map((t) => `<option value="${esc(t.name)}">`).join("")}</datalist>
      <div class="scroll"><table class="data"><thead><tr><th>Клас</th><th class="num">Годин</th><th class="num">Уроків на тиждень</th><th class="num">У середньому на день</th><th>Максимум на день</th><th>Перший урок</th><th>Класний керівник</th><th></th></tr></thead><tbody>
      ${sorted.map((c) => {
        const s = M.classSlots(P, c.id);
        const def = M.defaultMaxDay(P, c);
        const max = c.maxDay || def;
        const bad = s.slots > max * D;
        return `<tr data-cls="${c.id}">
          <td><input type="text" data-cf="name" data-fk="${c.id}:n" value="${esc(c.name)}" style="width:110px" aria-label="Назва класу"></td>
          <td class="num">${fmt(s.hours)}</td>
          <td class="num ${bad ? "sum-bad" : ""}">${s.slots}</td>
          <td class="num">${fmt(s.slots / D)}</td>
          <td><input type="number" data-cf="maxDay" data-fk="${c.id}:m" value="${c.maxDay || ""}" placeholder="${def}" min="1" max="${P.settings.periods}" style="width:90px" aria-label="Максимум уроків на день"></td>
          <td><input type="number" data-cf="start" data-fk="${c.id}:st" value="${c.start || 1}" min="1" max="${P.settings.periods}" style="width:80px" aria-label="Перший урок"></td>
          <td><input type="text" data-cf="head" data-fk="${c.id}:h" value="${esc(c.head)}" list="dl-teachers" style="min-width:220px" aria-label="Класний керівник"></td>
          <td><button class="x" type="button" data-act="del-class" aria-label="Видалити клас">×</button></td>
        </tr>`;
      }).join("") || `<tr><td colspan="8" class="muted" style="padding:16px">Класів ще немає.</td></tr>`}
      </tbody></table></div></section>`;
  }

  // ---------- розділ «Вчителі» ----------
  function availSummary(t) {
    const v = Object.values(t.avail || {}).map(Number);
    const n2 = v.filter((x) => x === 2).length, n1 = v.filter((x) => x === 1).length;
    if (!n2 && !n1) return "будь-коли";
    return [n2 ? `${n2} не може` : "", n1 ? `${n1} небажано` : ""].filter(Boolean).join(", ");
  }
  function viewTeachers() {
    const L = lk();
    const th = M.teacherHours(P);
    const classesOf = new Map();
    for (const l of P.load) for (const t of l.teachers) { if (!classesOf.has(t)) classesOf.set(t, new Set()); l.classes.forEach((c) => classesOf.get(t).add((L.c.get(c) || {}).name)); }
    const list = P.teachers.filter((t) => !ui.onlyLoaded || th.get(t.id)).sort((a, b) => a.name.localeCompare(b.name, "uk"));
    const D = P.settings.days;
    const mopts = (v) => [["auto", "будь-який"], ...Array.from({ length: D }, (_, d) => [String(d), DAYS[d]]), ["none", "не потрібен"]].map(([k, t]) => `<option value="${k}" ${v === k ? "selected" : ""}>${t}</option>`).join("");
    const off = P.teachers.length - P.teachers.filter((t) => th.get(t.id)).length;
    return `${secHead("teachers", "Вчителі", "Коли вчитель може працювати: методичний день, найбільше уроків на день, незручний час.",
      ["<b>Методичний день</b>. «Будь-який»: програма сама знайде вільний день. Можна вибрати конкретний день або «не потрібен».",
        `<b>Максимум на день</b> бажаний, а не суворий. Якщо порожньо, діє загальний: ${P.settings.teacherMax} (змінюється в кроці «Правила»).`,
        "<b>Час роботи</b>. Натисніть кнопку й позначте уроки, коли вчитель не може (сумісник, навчання) або коли небажано.",
        "Предмети й години вчителя вказують у кроці «Навантаження»."],
      `<label class="chk"><input type="checkbox" data-act="only-loaded" ${ui.onlyLoaded ? "checked" : ""}>лише з годинами${off ? ` (сховано ${off})` : ""}</label><button class="btn primary" type="button" data-act="add-teacher-row">+ Вчитель</button>`)}
    <section class="panel">
      ${P.settings.method ? "" : `<div class="issue warn" style="margin-bottom:10px"><span class="dot"></span><span>Методичні дні вимкнено в кроці «Правила».</span></div>`}
      <div class="scroll"><table class="data"><thead><tr><th>ПІБ</th><th>Посада</th><th class="num">Годин</th><th>Класи</th><th>Методичний день</th><th>Максимум на день</th><th>Час роботи</th><th></th></tr></thead><tbody>
      ${list.map((t) => `<tr data-t="${t.id}">
        <td><input type="text" data-tf="name" data-fk="${t.id}:n" value="${esc(t.name)}" style="min-width:250px" aria-label="ПІБ"></td>
        <td class="small muted" style="min-width:180px;max-width:220px">${esc(t.role)}</td>
        <td class="num">${fmt(th.get(t.id) || 0)}</td>
        <td class="small" style="max-width:200px">${esc([...(classesOf.get(t.id) || [])].sort((a, b) => M.classSort({ name: a }, { name: b })).join(", "))}</td>
        <td><select data-tf="method" aria-label="Методичний день" style="width:150px">${mopts(t.method)}</select></td>
        <td><input type="number" data-tf="maxDay" data-fk="${t.id}:m" value="${t.maxDay || ""}" placeholder="${P.settings.teacherMax}" min="1" max="${P.settings.periods}" style="width:80px" aria-label="Максимум уроків на день"></td>
        <td><button class="btn small" type="button" data-act="avail">${esc(availSummary(t))}</button></td>
        <td><button class="x" type="button" data-act="del-teacher" aria-label="Видалити вчителя">×</button></td>
      </tr>`).join("") || `<tr><td colspan="8" class="muted" style="padding:16px">Немає вчителів${ui.onlyLoaded ? " з навантаженням" : ""}.</td></tr>`}
      </tbody></table></div></section>`;
  }

  function availDialog(tid) {
    const t = P.teachers.find((x) => x.id === tid);
    if (!t) return;
    const D = P.settings.days, Pn = P.settings.periods;
    const av = Object.assign({}, t.avail);
    const label = ["", "небажано", "не може"];
    const draw = () => `<p class="help">Клацніть урок: <b>можна</b> → <b>небажано</b> → <b>не може</b>. Клік на назві дня змінює весь день. Розклад не поставить урок туди, де вчитель «не може», і уникатиме «небажано».</p>
      <div class="scroll"><table class="avail"><thead><tr><th></th>${Array.from({ length: D }, (_, d) => `<th><button type="button" data-day="${d}">${DSH[d]}</button></th>`).join("")}</tr></thead><tbody>
      ${Array.from({ length: Pn }, (_, p) => `<tr><th>${p + 1}</th>${Array.from({ length: D }, (_, d) => { const v = Number(av[d + "." + p]) || 0; return `<td><button type="button" class="v${v}" data-cell="${d}.${p}">${label[v] || "можна"}</button></td>`; }).join("")}</tr>`).join("")}
      </tbody></table></div>`;
    openDialog(`Коли може працювати: ${t.name}`, draw(), [
      { label: "Скасувати" },
      { label: "Зберегти", cls: "primary", action: () => { change(() => { t.avail = Object.fromEntries(Object.entries(av).filter(([, v]) => v)); }); } },
    ], (d) => {
      d.querySelector(".db").onclick = (e) => {
        const c = e.target.closest("[data-cell]"), dd = e.target.closest("[data-day]");
        if (c) { const k = c.dataset.cell; av[k] = ((Number(av[k]) || 0) + 1) % 3; }
        else if (dd) {
          const day = Number(dd.dataset.day);
          const keys = Array.from({ length: Pn }, (_, p) => day + "." + p);
          const nv = ((Number(av[keys[0]]) || 0) + 1) % 3;
          keys.forEach((k) => { av[k] = nv; });
        } else return;
        d.querySelector(".db").innerHTML = draw();
      };
    });
  }

  // ---------- розділ «Предмети й кабінети» ----------
  function viewSubjects() {
    const used = new Map();
    for (const l of P.load) used.set(l.subject, (used.get(l.subject) || 0) + 1);
    const ropts = (v) => `<option value="">—</option>` + P.rooms.map((r) => `<option value="${r.id}" ${v === r.id ? "selected" : ""}>${esc(r.name)}</option>`).join("");
    const towner = (v) => `<option value="">—</option>` + P.teachers.slice().sort((a, b) => a.name.localeCompare(b.name, "uk")).map((t) => `<option value="${t.id}" ${v === t.id ? "selected" : ""}>${esc(t.name)}</option>`).join("");
    const roomRows = new Map();
    for (const l of P.load) for (const r of uniq(l.rooms)) roomRows.set(r, (roomRows.get(r) || 0) + 1);
    const subs = P.subjects.slice().sort((a, b) => a.name.localeCompare(b.name, "uk"));
    return `${secHead("subjects", "Предмети й кабінети", "Які предмети складні, де вони йдуть і в які дні їх можна ставити. Хто за який кабінет відповідає.",
      ["<b>Складний</b> предмет краще ставити на 2–4 уроках, не першим і не останнім, як радить санітарний регламент.",
        "<b>Кабінет предмета</b> вказуйте, якщо предмет завжди йде там (спортзал, лабораторія). Два класи туди одночасно не потраплять.",
        "<b>Коли</b>: дні й уроки, у які дозволено ставити предмет. Наприклад, «Захист України» лише у вівторок і четвер.",
        "<b>Місткість кабінету</b>: скільки класів чи груп можуть бути там одночасно. У спортзалі їх може бути кілька.",
        "<b>Відповідальний</b> веде уроки у своєму кабінеті, коли там вільно. Решта уроків ідуть у класі."])}
    <div class="grid2">
      <section class="panel">
        <div class="row" style="margin-bottom:8px"><h3 style="margin-right:auto">Предмети</h3><button class="btn primary" type="button" data-act="add-subject">+ Предмет</button></div>
        <div class="scroll"><table class="data"><thead><tr><th>Назва</th><th>Скорочено</th><th>Складний</th><th>Кабінет</th><th>Коли</th><th class="num" title="У скількох рядках навантаження є цей предмет">Рядків</th><th></th></tr></thead><tbody>
        ${subs.map((s) => `<tr data-sub="${s.id}">
          <td><input type="text" data-sf="name" data-fk="${s.id}:n" value="${esc(s.name)}" style="min-width:200px" aria-label="Назва предмета"></td>
          <td><input type="text" data-sf="short" data-fk="${s.id}:s" value="${esc(s.short)}" placeholder="${esc(M.subjectShort(Object.assign({}, s, { short: "" })))}" style="width:120px" aria-label="Скорочено"></td>
          <td style="text-align:center"><input type="checkbox" data-sf="hard" ${s.hard ? "checked" : ""} aria-label="Складний предмет"></td>
          <td><select data-sf="room" aria-label="Кабінет">${ropts(s.room)}</select></td>
          <td><button class="btn small${M.isBooked(s) ? " booked" : ""}" type="button" data-act="booked" title="Заброньовані дні й уроки предмета">${esc(M.bookedLabel(s) || "будь-коли")}</button></td>
          <td class="num">${used.get(s.id) || 0}</td>
          <td><button class="x" type="button" data-act="del-subject" aria-label="Видалити предмет">×</button></td>
        </tr>`).join("")}
        </tbody></table></div>
      </section>
      <section class="panel">
        <div class="row" style="margin-bottom:8px"><h3 style="margin-right:auto">Кабінети</h3><button class="btn primary" type="button" data-act="add-room">+ Кабінет</button></div>
        <div class="scroll"><table class="data"><thead><tr><th>Назва</th><th>Місткість</th><th>Відповідальний</th><th class="num" title="У скількох рядках навантаження вказано цей кабінет">Рядків</th><th></th></tr></thead><tbody>
        ${P.rooms.map((r) => `<tr data-room="${r.id}"><td><input type="text" data-rf="name" data-fk="${r.id}:n" value="${esc(r.name)}" style="min-width:170px" aria-label="Назва кабінету"></td><td><input type="number" data-rf="cap" data-fk="${r.id}:c" value="${r.cap}" min="1" max="99" style="width:80px" aria-label="Місткість"></td><td><select data-rf="owner" aria-label="Відповідальний за кабінет">${towner(r.owner)}</select></td><td class="num">${roomRows.get(r.id) || 0}</td><td><button class="x" type="button" data-act="del-room" aria-label="Видалити кабінет">×</button></td></tr>`).join("") || `<tr><td colspan="5" class="muted" style="padding:16px">Кабінетів не вказано.</td></tr>`}
        </tbody></table></div>
      </section></div>`;
  }

  // заброньований час предмета: дні тижня і (необов'язково) номери уроків
  function bookedDialog(sid) {
    const sb = P.subjects.find((x) => x.id === sid);
    if (!sb) return;
    const D = P.settings.days, Pn = P.settings.periods;
    const days = new Set((sb.days || []).filter((d) => d < D)), periods = new Set((sb.periods || []).filter((q) => q < Pn));
    const L = lk();
    const rows = P.load.filter((l) => l.subject === sid && l.hours > 0);
    const seg = (kind, n, label) => `<div class="seg wrap" role="group" aria-label="${label}">${Array.from({ length: n }, (_, i) => `<button type="button" data-${kind}="${i}" aria-pressed="${(kind === "bd" ? days : periods).has(i)}">${kind === "bd" ? DSH[i] : i + 1}</button>`).join("")}</div>`;
    const info = () => {
      const tmp = { days: [...days].sort((a, b) => a - b), periods: [...periods].sort((a, b) => a - b) };
      const al = M.subjectAllow(P, tmp);
      const places = al ? al.filter(Boolean).length : D * Pn;
      const h = rows.reduce((a, l) => a + l.hours, 0);
      const who = rows.map((l) => `${l.classes.map((c) => (L.c.get(c) || {}).name).join("+")} — ${fmt(l.hours)} год${l.teachers.length ? " (" + l.teachers.map((t) => M.shortName((L.t.get(t) || {}).name || "")).join(", ") + ")" : ""}`);
      return `${al ? `<b>${esc(M.bookedLabel(tmp))}</b>: ${places} ${plural(places, "урок", "уроки", "уроків")} на тиждень.` : "<b>Будь-коли.</b>"} ${rows.length ? `Уроків предмета: ${fmt(h)} год — ${esc(who.join("; "))}.` : "Предмета ще немає в навантаженні."}`;
    };
    openDialog(`Коли йде предмет: ${sb.name}`, `<p class="help">Позначте дні, заброньовані під цей предмет: розклад ставитиме його уроки лише в ці дні. За потреби позначте й уроки (напр. лише 8-й). Нічого не позначено — будь-коли.</p>
      <fieldset class="pick"><legend>Дні</legend>${seg("bd", D, "Дні")}</fieldset>
      <fieldset class="pick"><legend>Уроки (необов'язково)</legend>${seg("bp", Pn, "Уроки")}</fieldset>
      <p class="small" id="bkInfo" style="margin-top:10px">${info()}</p>`,
    [
      { label: "Будь-коли", action: () => { change(() => { sb.days = []; sb.periods = []; }); } },
      { label: "Скасувати" },
      { label: "Зберегти", cls: "primary", action: () => { change(() => { sb.days = [...days].sort((a, b) => a - b); sb.periods = [...periods].sort((a, b) => a - b); }); } },
    ], (d) => {
      $(".db", d).onclick = (e) => {
        const b = e.target.closest("[data-bd],[data-bp]");
        if (!b) return;
        const set = b.dataset.bd != null ? days : periods, i = Number(b.dataset.bd != null ? b.dataset.bd : b.dataset.bp);
        if (set.has(i)) set.delete(i); else set.add(i);
        b.setAttribute("aria-pressed", String(set.has(i)));
        $("#bkInfo", d).innerHTML = info();
      };
    });
  }

  // ---------- розділ «Правила» ----------
  const WEIGHTS = [
    ["gap", "Вікна у вчителів", "Довге вікно (1-й і 7-й урок) рахується як кілька коротких."],
    ["method", "Методичний день", "Вільний від уроків день для кожного, кому він потрібен."],
    ["bal", "Рівномірність днів класу", "Щоб у класу не було 8 уроків одного дня і 5 іншого."],
    ["shape", "Найбільше навантаження — у вівторок і середу", "Санітарний регламент (додаток 7): у понеділок і п'ятницю — менше; складний урок рахується за два."],
    ["rep", "Предмет не двічі на день", "Крім предметів, у яких годин більше, ніж днів, і здвоєних."],
    ["hardSubj", "Складні предмети на 2–4 уроках", "Математика, мови, фізика, хімія тощо — не першим і не пізно; у 1–4 класах — на 2–3 уроках (санітарний регламент)."],
    ["single", "Не один урок на день у вчителя", "Щоб вчитель не приходив до школи заради одного уроку."],
    ["undes", "Небажаний час вчителя", "Позначки «небажано» в розділі «Вчителі»."],
    ["tmax", "Не більше уроків на день, ніж бажано", "Максимум уроків вчителя на день."],
    ["dbl", "Здвоєні уроки поруч", "Для рядків навантаження з позначкою «Здвоєні»."],
  ];
  const LEVELS = [[0, "вимкнено"], [0.5, "низька"], [1, "звичайна"], [2, "висока"], [4, "дуже висока"]];
  function viewSettings() {
    const s = P.settings;
    const bells = P.site.bells || [];
    return `${secHead("settings", "Правила", "Скільки днів і уроків на тиждень, що важливіше для вчителів і класів, час дзвінків. Якщо не впевнені, лишіть як є.",
      ["<b>Завжди виконується:</b> немає накладок, у класів немає вікон, уроків на день не більше, ніж дозволено, вчитель не стоїть у час, коли не може, предмет іде лише у дозволені дні.",
        "<b>Побажання</b> програма зважує за важливістю: що вища важливість, то рідше це правило порушується.",
        `<b>Навчальні періоди й канікули</b> (${(P.site.terms || []).length} і ${(P.site.holidays || []).length}) беруться з сайту, тут їх змінювати не треба.`])}
    <div class="grid2">
      <section class="panel">
        <h3>Тиждень і вчителі</h3>
        <div class="grid2" style="margin-top:12px;gap:12px">
          <label class="field"><span>Навчальних днів</span><select data-set="days"><option value="5" ${s.days === 5 ? "selected" : ""}>5 (пн–пт)</option><option value="6" ${s.days === 6 ? "selected" : ""}>6 (пн–сб)</option></select></label>
          <label class="field"><span>Найбільше уроків на день у школі</span><input type="number" data-set="periods" data-fk="set:p" value="${s.periods}" min="4" max="12"></label>
          <label class="field"><span>Бажаний максимум уроків вчителя на день</span><input type="number" data-set="teacherMax" data-fk="set:t" value="${s.teacherMax}" min="1" max="12"></label>
          <label class="chk"><input type="checkbox" data-set="method" ${s.method ? "checked" : ""}>Методичний день для вчителів</label>
        </div>
        <h3 style="margin:18px 0 6px">Що важливіше</h3>
        <table class="data"><tbody>${WEIGHTS.map(([k, t, h]) => `<tr><td><b>${t}</b><div class="small muted">${h}</div></td><td style="width:170px"><select data-w="${k}" aria-label="${esc(t)}">${LEVELS.map(([v, n]) => `<option value="${v}" ${Number(s.weights[k]) === v ? "selected" : ""}>${n}</option>`).join("")}</select></td></tr>`).join("")}</tbody></table>
      </section>
      <section class="panel">
        <h3>Дзвінки</h3>
        <table class="data"><thead><tr><th>Урок</th><th>Початок</th><th>Кінець</th><th></th></tr></thead><tbody>
        ${bells.map((b, i) => `<tr data-bell="${i}"><td>${i + 1}</td><td><input type="text" data-bf="from" data-fk="b${i}f" value="${esc(b.from)}" style="width:90px" aria-label="Початок"></td><td><input type="text" data-bf="to" data-fk="b${i}t" value="${esc(b.to)}" style="width:90px" aria-label="Кінець"></td><td><button class="x" type="button" data-act="del-bell" aria-label="Видалити">×</button></td></tr>`).join("")}
        </tbody></table>
        <div class="row" style="margin-top:8px"><button class="btn small" type="button" data-act="add-bell">+ Урок</button></div>
        <label class="field" style="margin-top:14px"><span>Перший навчальний тиждень (для уроків через тиждень)</span><select data-site="firstVariant"><option value="1" ${P.site.firstVariant !== 2 ? "selected" : ""}>Варіант 1 (верхній рядок у клітинці)</option><option value="2" ${P.site.firstVariant === 2 ? "selected" : ""}>Варіант 2 (нижній рядок)</option></select></label>
      </section></div>`;
  }

  // ---------- розділ «Гуртки й ГПД» ----------
  // Розклад уроків для перевірки: складений у планувальнику, а якщо його ще немає — опублікований на сайті
  let siteTT = null, siteTTp = null;
  function clubsSrc() {
    if (ensure() && placedCount()) {
      try { return { tt: K.fromRozklad(M.toRozklad(P, C, slots)), src: "plan" }; } catch (e) { console.error(e); }
    }
    if (siteTT) return { tt: siteTT, src: "site" };
    if (!siteTTp) siteTTp = fetch("../../schedule.json", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null))
      .then((j) => { siteTT = j && Array.isArray(j.classes) && j.classes.length && !j.sample ? j : null; if (siteTT && ui.tab === "clubs") render(); }).catch(() => null);
    return null;
  }
  const clubsTT = () => { const x = clubsSrc(); return x ? x.tt : null; };
  function viewClubs() {
    if (!P.clubs) {
      return `${secHead("clubs", "Гуртки й групи продовженого дня", "Програма знайде час після уроків, коли керівник вільний, а учні вже звільнилися. Це необов'язково: розклад уроків можна складати й без гуртків.")}
        <div class="row"><button class="btn primary" type="button" data-act="cl-import">Взяти гуртки з сайту</button><button class="btn" type="button" data-act="cl-empty">Почати з порожнього списку</button></div>`;
    }
    const D = P.clubs, src = clubsSrc(), tt = src ? src.tt : null, issues = tt ? K.check(D, tt) : K.check(D, { bells: [], classes: [] });
    const names = P.teachers.map((t) => t.name).sort((a, b) => a.localeCompare(b, "uk"));
    const byClub = (ci) => issues.filter((x) => x.ref && x.ref.club === ci && x.level !== "info");
    const byGpd = (gi) => issues.filter((x) => x.ref && x.ref.gpd === gi && x.level !== "info");
    const mark = (list) => (list.some((x) => x.level === "error") ? ' class="bad-row"' : list.length ? ' class="warn-row"' : "");
    const clubRows = D.items.map((c, ci) => `<tr data-ci="${ci}"${mark(byClub(ci))}>
        <td><input type="text" data-cl="title" data-fk="cl${ci}t" value="${esc(c.title)}" aria-label="Назва" style="min-width:150px"></td>
        <td><input type="text" data-cl="teacher" data-fk="cl${ci}k" list="clTeachers" value="${esc(c.teacher)}" aria-label="Керівник" placeholder="ПІБ" style="min-width:170px"></td>
        <td><input type="text" data-cl="grades" data-fk="cl${ci}g" value="${esc(c.grades)}" aria-label="Для яких класів" placeholder="усі" style="width:70px"></td>
        <td><input type="number" data-cl="perWeek" data-fk="cl${ci}n" value="${K.needOf(c)}" min="1" max="5" aria-label="Занять на тиждень" style="width:56px"></td>
        <td><input type="number" data-cl="minutes" data-fk="cl${ci}m" value="${c.minutes}" min="20" max="180" step="5" aria-label="Тривалість, хв" style="width:64px"></td>
        <td><input type="text" data-cl="place" data-fk="cl${ci}p" value="${esc(c.place)}" aria-label="Де" placeholder="кабінет, зала" style="width:120px"></td>
        <td class="sess">${c.sessions.map((s, si) => `<span class="chip"><button type="button" class="lnk" data-act="cl-sess" data-si="${si}" title="Змінити">${DSH[s.day - 1]} ${esc(s.from)}–${esc(s.to)}${s.place && s.place !== c.place ? ` · ${esc(s.place)}` : ""}</button><button type="button" class="x" data-act="cl-sess-del" data-si="${si}" aria-label="Прибрати заняття">×</button></span>`).join("")}<button type="button" class="btn small ghost" data-act="cl-sess" data-si="-1">+ час</button></td>
        <td><button class="x" type="button" data-act="cl-del" aria-label="Видалити гурток" title="Видалити гурток">×</button></td></tr>`).join("");
    const classNames = P.classes.map((c) => c.name);
    const gpdRows = D.gpd.map((g, gi) => `<tr data-gi="${gi}"${mark(byGpd(gi))}>
        <td><input type="text" data-gp="name" data-fk="gp${gi}n" value="${esc(g.name)}" aria-label="Назва групи" style="min-width:130px"></td>
        <td class="gcls">${classNames.map((n) => `<label class="tog"><input type="checkbox" data-gpc="${esc(n)}" ${g.classes.some((x) => K.normCls(x) === K.normCls(n)) ? "checked" : ""}><span>${esc(n)}</span></label>`).join("")}</td>
        <td><input type="text" data-gp="teacher" data-fk="gp${gi}k" list="clTeachers" value="${esc(g.teacher)}" aria-label="Вихователь" placeholder="ПІБ" style="min-width:160px"></td>
        <td class="gdays">${DSH.slice(0, 5).map((d, i) => `<label class="tog"><input type="checkbox" data-gpd="${i + 1}" ${g.days.includes(i + 1) ? "checked" : ""}><span>${d}</span></label>`).join("")}</td>
        <td><input type="time" data-gp="from" data-fk="gp${gi}f" value="${esc(g.from)}" aria-label="Початок (порожньо — одразу після уроків)" title="Порожньо — одразу після останнього уроку класів групи"></td>
        <td><input type="time" data-gp="to" data-fk="gp${gi}t" value="${esc(g.to)}" aria-label="Кінець"></td>
        <td><input type="text" data-gp="place" data-fk="gp${gi}p" value="${esc(g.place)}" aria-label="Де" placeholder="кабінет" style="width:110px"></td>
        <td><button class="x" type="button" data-act="gp-del" aria-label="Видалити групу" title="Видалити групу">×</button></td></tr>`).join("");
    const shown = issues.filter((x) => x.level !== "info");
    const noTime = shown.filter((x) => x.level === "warn" && x.ref && x.ref.club != null && /розставлено \d+ з/.test(x.text));
    const listed = noTime.length > 1 ? shown.filter((x) => !noTime.includes(x)) : shown;
    const noTimeHTML = noTime.length > 1 ? `<div class="issue warn"><span class="dot"></span><span>Ще не вистачає часу занять: ${noTime.map((x) => `«${esc(D.items[x.ref.club].title)}»`).join(", ")}. Натисніть «Розставити автоматично» або додайте час у таблиці.</span></div>` : "";
    const wk = tt ? K.week(D, tt) : null;
    const weekGrid = wk ? `<div class="clweek">${[1, 2, 3, 4, 5].map((d) => `<div><h4>${DAYS[d - 1]}</h4>${wk[d].length ? wk[d].map((a) => `<div class="clact ${a.kind}${shown.some((x) => (a.kind === "club" ? x.ref && x.ref.club === a.ci : x.ref && x.ref.gpd === a.gi) && x.level === "error") ? " bad" : ""}"><b>${a.fromHm}–${a.toHm}</b> ${esc(a.title)}<div class="small muted">${esc([a.teacher ? K.shortName(a.teacher) : "", a.kind === "gpd" ? a.classes.join(", ") : a.grades ? a.grades + " кл." : "", a.place].filter(Boolean).join(" · "))}${a.kind === "gpd" && a.auto ? " · одразу після уроків" : ""}</div></div>`).join("") : `<p class="small muted">—</p>`}</div>`).join("")}</div>` : "";
    return `<datalist id="clTeachers">${names.map((n) => `<option value="${esc(n)}">`).join("")}</datalist>
      ${secHead("clubs", "Гуртки й групи продовженого дня", "Час занять після уроків: коли керівник вільний, а учні вже звільнилися. На сайт гуртки публікуються окремою кнопкою.",
        ["<b>Розставити автоматично</b> знаходить час гурткам, яким його бракує. Уже вказаний час не змінюється.",
          "Перевіряється, чи керівник не має уроку, чи звільнилися учні класів «Для кого» і чи вільне приміщення.",
          "<b>Опублікувати гуртки</b> записує час і місце в картки гуртків на сайті. Фото й описи не змінюються."],
        `<button class="btn" type="button" data-act="cl-import">Оновити з сайту</button><button class="btn" type="button" data-act="cl-publish">Опублікувати гуртки…</button><button class="btn primary" type="button" data-act="cl-auto" ${tt ? "" : "disabled"}>Розставити автоматично</button>`)}
      <section class="panel"><label class="chk"><input type="checkbox" data-act="cl-site" ${D.inSchedule ? "checked" : ""}> Показувати блок гуртків на сайті в розділі «Розклад»</label>
        ${tt ? `<p class="small muted" style="margin-top:8px">Час занять звіряється з розкладом уроків, ${src.src === "plan" ? "складеним у планувальнику" : "який зараз на сайті: у планувальнику розклад ще не складено"}.</p>` : `<div class="issue warn" style="margin-top:10px"><span class="dot"></span><span>Розкладу уроків немає ні в планувальнику, ні на сайті — накладки з уроками не перевіряються. <button class="lnk" data-act="tab" data-tab="timetable">До розкладу</button></span></div>`}
        <div class="issues" style="margin-top:12px">${shown.length ? noTimeHTML + listed.map((x) => `<div class="issue ${x.level === "error" ? "error" : "warn"}"><span class="dot"></span><span>${esc(x.text)}</span></div>`).join("") : tt ? `<div class="issue ok"><span class="dot"></span><span>Накладок немає.</span></div>` : ""}</div></section>
      <section class="panel"><div class="row"><h3 style="margin:0">Гуртки й секції</h3><span class="spacer"></span><button class="btn small" type="button" data-act="cl-add">+ Гурток</button></div>
        <div class="tablewrap" style="margin-top:8px"><table class="data cltable"><thead><tr><th>Назва</th><th>Керівник</th><th title="Напр. 5–9 або 1-4, 6; порожньо — для всіх">Для кого (класи)</th><th>Занять на тиждень</th><th>Хв</th><th>Де</th><th>Час занять</th><th></th></tr></thead><tbody>${clubRows || `<tr><td colspan="8" class="muted">Гуртків ще немає.</td></tr>`}</tbody></table></div></section>
      <section class="panel"><div class="row"><h3 style="margin:0">Групи продовженого дня</h3><span class="spacer"></span><button class="btn small" type="button" data-act="gp-add">+ Група ГПД</button></div>
        <p class="help" style="margin-top:6px">Початок можна не вказувати: тоді група починається одразу після останнього уроку своїх класів — щодня свій час.</p>
        <div class="tablewrap" style="margin-top:8px"><table class="data gptable"><thead><tr><th>Назва</th><th>Класи</th><th>Вихователь</th><th>Дні</th><th>З</th><th>До</th><th>Де</th><th></th></tr></thead><tbody>${gpdRows || `<tr><td colspan="8" class="muted">Груп ГПД ще немає.</td></tr>`}</tbody></table></div></section>
      ${weekGrid ? `<section class="panel"><h3>Тиждень</h3>${weekGrid}</section>` : ""}`;
  }
  function clubsChange(fn, msg) { change(() => { fn(P.clubs); P.clubs = K.normalize(P.clubs); }, "tt"); if (msg) toast(msg); }
  async function clubsImport() {
    let json = null;
    try {
      if (VS && VS.siteJson) json = (await VS.siteJson("clubs.json")).json;
      else { const r = await fetch("../../clubs.json", { cache: "no-store" }); if (r.ok) json = await r.json(); }
    } catch (e) { fail(e); return; }
    const d = K.normalize(json || {});
    if (P.clubs && !(await choose("Оновити з сайту?", `<p>Гуртки й ГПД у планувальнику заміняться тими, що зараз на сайті (гуртків: ${d.items.length}, груп ГПД: ${d.gpd.length}).</p>`, [{ label: "Скасувати", value: null }, { label: "Оновити", cls: "primary", value: 1 }]))) return;
    change(() => { P.clubs = d; }, "tt");
    toast(`Гуртків: ${d.items.length}, груп ГПД: ${d.gpd.length}`);
  }
  function clubSessionDialog(ci, si) {
    const c = P.clubs.items[ci]; if (!c) return;
    const s = si >= 0 ? c.sessions[si] : null;
    const v = s || { day: 1, from: "14:30", to: "", place: c.place };
    openDialog(s ? "Змінити час заняття" : "Додати час заняття", `<p><b>${esc(c.title)}</b>${c.teacher ? ` · ${esc(K.shortName(c.teacher))}` : ""}</p>
      <div class="grid2" style="gap:10px;margin-top:10px;grid-template-columns:repeat(auto-fit,minmax(120px,1fr))">
        <label class="field"><span>День</span><select id="csDay">${DAYS.slice(0, 5).map((d, i) => `<option value="${i + 1}" ${v.day === i + 1 ? "selected" : ""}>${d}</option>`).join("")}</select></label>
        <label class="field"><span>Початок</span><input type="time" id="csFrom" value="${esc(v.from)}"></label>
        <label class="field"><span>Кінець</span><input type="time" id="csTo" value="${esc(v.to || K.toHm((K.toMin(v.from) || 870) + c.minutes))}"></label></div>
      <label class="field" style="margin-top:10px"><span>Де</span><input id="csPlace" value="${esc(v.place || "")}" placeholder="кабінет, спортзал"></label>
      <p class="small muted" id="csInfo" style="margin-top:10px"></p>`,
    [{ label: "Скасувати" }, { label: s ? "Зберегти" : "Додати", cls: "primary", action: () => {
      const n = { day: Number($("#csDay").value), from: $("#csFrom").value, to: $("#csTo").value, place: $("#csPlace").value.trim() };
      if (K.toMin(n.from) == null) { toast("Вкажіть час початку"); return false; }
      clubsChange((D) => { const cc = D.items[ci]; if (si >= 0) cc.sessions[si] = n; else cc.sessions.push(n); if (cc.sessions.length > (cc.perWeek || 0)) cc.perWeek = cc.sessions.length; });
    } }], (d) => {
      // підказка: що в цей час у керівника й учнів
      const tt = clubsTT();
      const upd = () => {
        if (!tt) return;
        const test = JSON.parse(JSON.stringify(P.clubs));
        const n = { day: Number($("#csDay", d).value), from: $("#csFrom", d).value, to: $("#csTo", d).value, place: $("#csPlace", d).value.trim() };
        if (si >= 0) test.items[ci].sessions[si] = n; else test.items[ci].sessions.push(n);
        const iss = K.check(test, tt).filter((x) => x.ref && x.ref.club === ci && x.level !== "info" && !/розставлено/.test(x.text));
        $("#csInfo", d).textContent = iss.length ? "⚠ " + iss.map((x) => x.text).join(" ") : "Накладок немає.";
        $("#csInfo", d).className = "small " + (iss.length ? "err-text" : "muted");
      };
      $$("input, select", d).forEach((x) => x.addEventListener("input", upd));
      $("#csFrom", d).addEventListener("change", () => { const f = K.toMin($("#csFrom", d).value); if (f != null) $("#csTo", d).value = K.toHm(f + c.minutes); upd(); });
      upd();
    });
  }
  async function clubsPublish() {
    if (!VS || !VS.siteJson) { toast("Опублікувати можна, коли планувальник відкрито з адмін-панелі сайту.", 5000); return; }
    const tt = clubsTT(), issues = K.check(P.clubs, tt || { bells: [], classes: [] }), errs = issues.filter((x) => x.level === "error");
    const withTime = P.clubs.items.filter((c) => c.sessions.length).length;
    openDialog("Опублікувати гуртки й ГПД на сайті", `<p>Гуртків із часом занять: <b>${withTime}</b> з ${P.clubs.items.length}, груп ГПД: <b>${P.clubs.gpd.length}</b>. Блок «Гуртки, секції та ГПД» у розділі «Розклад»: <b>${P.clubs.inSchedule ? "показувати" : "не показувати"}</b>.</p>
      ${errs.length ? `<div class="issue error" style="margin-top:10px"><span class="dot"></span><span>Є накладки (${errs.length}): ${esc(errs[0].text)}</span></div>` : ""}
      <p class="help" style="margin-top:10px">У картках гуртків на сайті з'являться час і місце занять. Фото, описи й досягнення лишаються як були. Гуртки, яких тут немає, на сайті теж лишаються — прибрати їх можна в адмін-панелі.</p>
      <p id="dlgMsg" class="small" role="status"></p>`,
    [{ label: "Скасувати" }, { label: errs.length ? "Опублікувати попри накладки" : "Опублікувати", cls: errs.length ? "danger" : "primary", action: () => { go(); return false; } }]);
    async function go() {
      dlgMsg("Публікую…", true);
      try {
        for (let attempt = 0; ; attempt++) {
          const live = await VS.siteJson("clubs.json");
          try { await VS.putSiteJson("clubs.json", K.toSite(live.json || { items: [] }, P.clubs), live.sha, "Гуртки й ГПД із планувальника"); break; }
          catch (e) { if (e.code !== "conflict" || attempt >= 2) throw e; }
        }
        closeDialog();
        toast("Опубліковано. Сайт оновиться за 1–2 хвилини.", 5000);
      } catch (e) { dlgMsg((e && e.message) || String(e)); if (e && e.code === "auth") fail(e); }
    }
  }

  // ---------- розділ «Типова програма»: звірка й підказки на новий навчальний рік ----------
  function viewCurriculum() {
    const R = CU.check(P);
    const lvl = (x) => (x.level === "error" ? "error" : x.level === "warn" ? "warn" : "");
    const srcLink = (k) => (CU.SOURCES[k] ? ` <a class="small" href="${esc(CU.SOURCES[k].url)}" target="_blank" rel="noopener" title="${esc(CU.SOURCES[k].title)}">джерело</a>` : "");
    const issues = R.issues.length ? R.issues.map((x) => `<div class="issue ${lvl(x)}"><span class="dot"></span><span>${esc(x.text)}${srcLink(x.src)}</span></div>`).join("") : `<div class="issue ok"><span class="dot"></span><span>Розбіжностей з типовими програмами не знайдено.</span></div>`;
    const by = (level) => R.classes.filter((c) => c.level === level);
    const cell = (row) => {
      const ok = (row.min == null || row.have >= row.min) && (row.max == null || row.have <= row.max || row.k === "var" || row.k === "elect");
      const over = row.max != null && row.have > row.max && row.k !== "pe";
      const cls = !ok ? (row.min != null && row.have < row.min ? "bad" : over ? (row.k === "var" ? "warn" : "warn") : "") : "";
      const tip = row.subjects.map(([n, h]) => `${n} — ${CU.fmt(h)}`).join("\n") || "немає предметів";
      const range = row.min == null && row.max == null ? "" : row.max == null ? `≥ ${CU.fmt(row.min)}` : row.min == null ? `≤ ${CU.fmt(row.max)}` : row.min === row.max ? CU.fmt(row.min) : `${CU.fmt(row.min)}–${CU.fmt(row.max)}`;
      return `<td class="cu ${cls}" title="${esc(tip)}"><b>${CU.fmt(row.have)}</b>${range ? `<small>${range}</small>` : ""}</td>`;
    };
    const table = (list, title, note) => {
      if (!list.length) return "";
      const keys = [], order = CU.AREAS[list[0].level === "primary" ? "primary" : "basic"].map((a) => a.k).concat(["var", "elect"]);
      for (const c of list) for (const r of c.rows) if (!keys.some((k) => k.k === r.k)) keys.push({ k: r.k, name: r.name });
      keys.sort((x, y) => order.indexOf(x.k) - order.indexOf(y.k));
      const body = keys.map((k) => `<tr><th scope="row">${esc(k.name)}</th>${list.map((c) => { const r = c.rows.find((x) => x.k === k.k); return r ? cell(r) : "<td></td>"; }).join("")}</tr>`).join("");
      const tot = `<tr class="sum"><th scope="row">Разом без фізкультури (граничне)</th>${list.map((c) => `<td class="cu ${c.limit && c.noPe > c.limit ? "bad" : ""}"><b>${CU.fmt(c.noPe)}</b>${c.limit ? `<small>≤ ${c.limit}</small>` : ""}</td>`).join("")}</tr>
        <tr class="sum"><th scope="row">Разом з фізкультурою (фінансується)</th>${list.map((c) => `<td class="cu ${c.budget && c.total > c.budget ? "warn" : ""}"><b>${CU.fmt(c.total)}</b>${c.budget ? `<small>≤ ${c.budget}</small>` : ""}</td>`).join("")}</tr>`;
      return `<section class="panel"><h3>${title}</h3>${note ? `<p class="help" style="margin:4px 0 8px">${note}</p>` : ""}
        <div class="tablewrap"><table class="data cutable"><thead><tr><th>Галузь</th>${list.map((c) => `<th>${esc(c.cls)}</th>`).join("")}</tr></thead><tbody>${body}${tot}</tbody></table></div></section>`;
    };
    const senior = by("senior");
    const seniorTable = senior.length ? `<section class="panel"><h3>10–11 класи</h3><p class="help" style="margin:4px 0 8px">${esc(CU.NOTES.top1011)}</p>
      <div class="tablewrap"><table class="data cutable"><thead><tr><th></th>${senior.map((c) => `<th>${esc(c.cls)}</th>`).join("")}</tr></thead><tbody>
      <tr><th scope="row">Разом без фізкультури (граничне)</th>${senior.map((c) => `<td class="cu ${c.noPe > c.limit ? "bad" : ""}"><b>${CU.fmt(c.noPe)}</b><small>≤ ${c.limit}</small></td>`).join("")}</tr>
      <tr><th scope="row">Фізична культура</th>${senior.map((c) => `<td class="cu ${c.pe < 3 ? "bad" : ""}"><b>${CU.fmt(c.pe)}</b><small>≥ 3</small></td>`).join("")}</tr>
      <tr><th scope="row">Захист України</th>${senior.map((c) => { const h = [...c.hours.entries()].filter(([n]) => /захист україни/i.test(n)).reduce((a, [, x]) => a + x, 0); return `<td class="cu ${h < 2 ? "warn" : ""}"><b>${CU.fmt(h)}</b><small>2</small></td>`; }).join("")}</tr>
      </tbody></table></div></section>` : "";
    const hints = yearHints(R);
    return `${secHead("curriculum", "Типова програма", "Чи відповідають години класів типовій освітній програмі та граничному навантаженню. На складання розкладу це не впливає.",
      ["Години з кроку «Навантаження» складаються за освітніми галузями й порівнюються з офіційними таблицями.",
        "Урок за групами рахується один раз. У блоці, де групи одночасно вчать різні предмети, години діляться порівну.",
        "Наведіть на клітинку, і побачите, з яких предметів складаються години."])}
      <section class="panel">
        <div class="issues">${issues}</div>
        <details class="srcs" style="margin-top:12px"><summary>Джерела й редакції</summary><ul class="plain small" style="margin-top:6px">${Object.values(CU.SOURCES).map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a></li>`).join("")}<li>${esc(CU.NOTES.top59)}</li></ul></details></section>
      ${table(by("primary"), "1–4 класи", "Мінімум — інваріантний складник базового навчального плану; понад нього — варіативний складник (1 год на тиждень).")}
      ${table(by("basic"), "5–9 класи", "Діапазон галузі — мінімум і максимум; друга іноземна мова й курси за вибором — з годин «для перерозподілу» і до максимуму галузі не зараховуються.")}
      ${seniorTable}
      <section class="panel"><h3>Що врахувати в ${hints.year}/${hints.year + 1} навчальному році</h3>
        <ol class="hints">${hints.list.map((h) => `<li class="${h.level || ""}"><b>${esc(h.title)}</b> ${h.html || esc(h.text)}</li>`).join("")}</ol>
        <div class="row" style="margin-top:10px"><button class="btn" type="button" data-act="next-year">Створити чернетку на ${hints.year}/${hints.year + 1}…</button><button class="btn ghost" type="button" data-act="load-plan">До годин по класах</button></div></section>`;
  }
  // підказки на наступний навчальний рік — за даними проєкту
  function yearHints(R) {
    const y = CU.schoolYear(), ny = y + 1, list = [];
    const grades = new Set(P.classes.map((c) => CU.gradeOf(c.name)));
    let next = null;
    try { next = CU.check(M.promote(P, { lastGrade: Math.max(11, ...grades) }).project); } catch (e) { console.warn(e); }
    if (ny >= 2027 && grades.has(9)) list.push({ level: "warn", title: `10 клас — профільна старша школа (з 1 вересня 2027 р.).`, text: `Учні, які у ${ny} р. переходять до 10 класу, навчатимуться за новими типовими освітніми програмами профільної середньої освіти (10–12 класи, академічний або професійний напрям). Профільну освіту здобувають в академічних ліцеях — уточніть у засновника, чи лишаються в ліцеї 10–12 класи. У чернетці навчальний план нового 10 класу взято з теперішнього 10-го: його треба заповнити за новою програмою.` });
    if (ny >= 2027 && grades.has(10)) list.push({ title: `11 клас ${ny}/${ny + 1}`, text: "доучується за чинною типовою програмою для 10–11 класів. «Захист України» — обов'язковий, 2 год на тиждень." });
    if (grades.has(4) || grades.has(5) || grades.has(8)) list.push({ title: "5–9 класи: нова редакція типової програми (2026 р.).", text: "Звірка вище — за редакцією 2024 р. (наказ № 1120). Навчальний план на новий рік перевірте за новою редакцією (наказ МОН № 1430): за повідомленнями, фізкультура — 3–5 год, у 8–9 класах ширші межі деяких галузей." });
    if (next) {
      const errs = next.issues.filter((x) => x.level === "error");
      if (errs.length) list.push({ level: "error", title: `Якщо лишити навчальний план паралелей як зараз, у ${ny}/${ny + 1}:`, text: errs.map((x) => x.text.replace(/\.$/, "")).join("; ") + ". Чернетка наступного року бере години з плану паралелей. Виправте їх у кроці «Навантаження» → «Години по класах» до складання розкладу." });
      else list.push({ title: `Навчальний план паралелей на ${ny}/${ny + 1}`, text: "за теперішніми годинами відповідає типовим програмам і граничному навантаженню." });
    }
    if (grades.has(4)) list.push({ title: "4 → 5 клас.", text: "Теперішні 4 класи переходять у базову школу: замість учительки початкових класів — предметники, нові предмети (природнича й громадянська та історична галузі, «Здоров'я, безпека та добробут», технології). Чернетка підказує вчителів — перевірте їх і навантаження." });
    if (grades.has(1)) list.push({ title: "Новий 1 клас.", text: `Базовий навчальний план — 23 год на тиждень (20 без фізкультури). У чернетці новий 1 клас отримує план теперішнього 1-го.` });
    const terms = (P.site && P.site.terms) || [], lastEnd = terms.map((t) => String(t.to || "")).sort().pop() || "";
    if (!lastEnd || lastEnd < `${ny}-09-01`) list.push({ title: "Семестри й канікули.", html: `Внесіть навчальні періоди й канікули ${ny}/${ny + 1} в адмін-панелі («Розклад уроків» → «Навчальні періоди», «Канікули й вихідні»)${lastEnd ? ` — зараз навчання на сайті закінчується ${esc(lastEnd.split("-").reverse().join("."))}` : ""}: без них сайт і календарі класів не покажуть уроків нового року.` });
    if (P.clubs && (P.clubs.items.length || P.clubs.gpd.length)) list.push({ title: "Гуртки й ГПД.", text: "Після нового розкладу перевірте час занять (крок «Розклад» → «Гуртки й ГПД»): накладки з уроками буде видно одразу." });
    list.push({ title: "Наповнюваність класів і класні керівники", text: "оновіть станом на 1 вересня (адмін-панель → «Класи»)." });
    return { year: ny, list };
  }

  // ---------- розділ «Перевірка» ----------
  function viewCheck() {
    const v = M.validate(P);
    const L = lk();
    const th = M.teacherHours(P);
    const totalH = P.load.reduce((a, l) => a + l.hours, 0);
    const blocks = uniq(P.load.filter((l) => l.block).map((l) => M.blockKey(l))).length;
    const multi = P.load.filter((l) => l.classes.length > 1 && !l.block).length;
    const groups = P.load.filter((l) => l.teachers.length > 1).length;
    const halves = P.load.filter((l) => l.hours % 1).length;
    return `${secHead("check", "Перевірка", v.some((x) => x.level === "error") ? "Червоне треба виправити, інакше розклад не складеться. Решту варто переглянути, але складати вона не заважає." : v.some((x) => x.level === "warn") ? "Розклад уже можна складати. Перегляньте зауваження: вони не заважають, але можуть вказувати на помилку в даних." : "Помилок немає, можна складати розклад.")}
    <div class="cols"><section class="panel">
      <div class="issues">${v.length ? v.map((x) => `<div class="issue ${x.level === "error" ? "error" : x.level === "warn" ? "warn" : ""}"><span class="dot"></span><span>${esc(x.text)}${x.ref && x.ref.tab ? ` <button class="lnk" data-act="goto" data-tab="${x.ref.tab}" data-cls="${esc(x.ref.cls || "")}" data-teacher="${esc(x.ref.teacher || "")}" data-filter="${esc(x.ref.filter || "")}">Перейти</button>` : ""}</span></div>`).join("") : `<div class="issue ok"><span class="dot"></span><span>Зауважень немає.</span></div>`}</div>
      ${(() => { const cu = CU ? CU.check(P).issues.filter((x) => x.level !== "info") : []; return cu.length ? `<div class="issue warn" style="margin-top:12px"><span class="dot"></span><span>Години й типова освітня програма: ${cu.length} ${plural(cu.length, "розбіжність", "розбіжності", "розбіжностей")}. <button class="lnk" data-act="tab" data-tab="curriculum">Переглянути</button></span></div>` : ""; })()}
    </section>
    <aside class="panel"><h3>Що внесено</h3><table class="data"><tbody>
      <tr><td>Класів</td><td class="num">${P.classes.length}</td></tr>
      <tr><td>Вчителів з годинами</td><td class="num">${P.teachers.filter((t) => th.get(t.id)).length}</td></tr>
            <tr><td>Годин на тиждень</td><td class="num">${fmt(totalH)}</td></tr>
      <tr><td>Предметів через тиждень</td><td class="num">${halves}</td></tr>
      <tr><td>Предметів з поділом на групи</td><td class="num">${groups}</td></tr>
      <tr><td>Спільних уроків кількох класів</td><td class="num">${multi}</td></tr>
      <tr><td>Блоків з різними предметами</td><td class="num">${blocks}</td></tr>
    </tbody></table></aside></div>`;
  }

  // ---------- крок «На сайт і друк» ----------
  function viewPublish() {
    const ready = composed(), v = P.variant, dirty = isDirty(), dis = ready ? "" : "disabled";
    const bad = ready ? (C.units.length - placedCount()) + (rep.hard > 0 ? 1 : 0) : 0;
    const line = (cls, text) => `<p class="state ${cls}"><i></i>${text}</p>`;
    const saved = !v ? line("", "Поки що розклад є лише в цьому браузері.")
      : dirty ? line("warn", `Є незбережені зміни. Попереднє збереження: ${esc(when(v.saved))}.`)
      : line("ok", `Збережено ${esc(when(v.saved))}${v.by ? ` (${esc(v.by)})` : ""}.`);
    const pub = !v || !v.published ? line("", "Цей розклад ще не публікували.")
      : v.saved > v.published || dirty ? line("warn", `Опубліковано ${esc(when(v.published))}, після того були зміни.`)
      : line("ok", `Опубліковано ${esc(when(v.published))}${v.publishedBy ? ` (${esc(v.publishedBy)})` : ""}.`);
    const act = (what, title, note, cls) => `<button class="btn ${cls || ""}" type="button" data-act="${what}" ${dis}><span>${title}<small>${note}</small></span></button>`;
    return `${secHead("publish", "На сайт і друк", ready ? "Збережіть розклад, опублікуйте його на сайті або роздрукуйте." : "Тут розклад зберігають, публікують на сайті й друкують. Спершу його треба скласти.")}
    ${ready ? "" : `<div class="issue warn" style="margin-bottom:16px"><span class="dot"></span><span>Розклад ще не складено. <button class="lnk" type="button" data-act="tab" data-tab="timetable">До кроку «Розклад»</button></span></div>`}
    <div class="grid2 outs">
      ${VS ? `<section class="panel"><h3>Зберегти</h3>${saved}
        <p class="help">Збережений розклад відкриється з будь-якого комп'ютера. Його бачать лише ті, хто знає спільний пароль. На сайті нічого не змінюється.</p>
        <div class="row"><button class="btn ${dirty ? "primary" : ""}" type="button" data-act="save" ${dirty ? "" : "disabled"}>${dirty ? "Зберегти" : "Збережено"}</button><button class="btn" type="button" data-act="save-as">Зберегти окремим варіантом…</button></div>
        <div class="row"><button class="btn ghost" type="button" data-act="open-variants">Збережені варіанти…</button><button class="btn ghost" type="button" data-act="compare">Порівняти два варіанти…</button></div></section>
      <section class="panel"><h3>Опублікувати на сайті</h3>${pub}
        <p class="help">Перед публікацією ви побачите, які уроки зміняться. Сайт оновиться за кілька хвилин: розклад класів, вчителів і календарі. Попередній розклад можна повернути.</p>
        ${bad ? `<div class="issue warn" style="margin-bottom:10px"><span class="dot"></span><span>У розкладі є нерозставлені уроки або накладки. Краще спершу виправити їх у кроці «Розклад».</span></div>` : ""}
        <div class="row"><button class="btn primary" type="button" data-act="publish" ${dis}>Опублікувати на сайті…</button></div></section>` : ""}
      <section class="panel"><h3>Роздрукувати</h3>
        <p class="help">Початкову (1–4), середню (5–9) і старшу (10–12) школу можна друкувати окремо, для різних учительських. Шрифт підбирається сам, щоб аркуш уміщався на сторінку. Немає принтера A3 — великий плакат (≈A3, ≈A2 чи ≈A1) можна надрукувати частинами на A4 і склеїти. Друкувати можна в кольорі або без, з грифом «ЗАТВЕРДЖУЮ» або без нього.</p>
        <div class="choice two">${act("print-overview", "Усі класи разом", "Зведений розклад для учительської")}${act("print-classes", "Кожен клас окремо", "Клас на аркуші, або по 2 чи 4")}${act("print-teachers", "Кожен вчитель окремо", "Вчитель на аркуші, або по 2 чи 4")}${act("print-matrix", "Усі вчителі разом", "Хто й коли має уроки, одна таблиця")}</div></section>
      <section class="panel"><h3>Excel і файли</h3>
        <p class="help">Таблиці для Excel (.csv).</p>
        <div class="row"><button class="btn" type="button" data-act="csv-classes" ${dis}>Розклад класів</button><button class="btn" type="button" data-act="csv-teachers" ${dis}>Розклад вчителів</button></div>
        <details class="more" data-help="files" ${ui.help.files ? "open" : ""}><summary>Резервна копія та файл для сайту</summary>
          <p class="help" style="margin-top:8px"><b>Резервна копія</b> містить усе: класи, вчителів, навантаження й розклад. Відкрити її можна через «Файл» → «Відкрити з файлу». Вона не зашифрована, тож не викладайте її у відкритий доступ.</p>
          <div class="row"><button class="btn" type="button" data-act="save-file">Завантажити копію</button><button class="btn ghost" type="button" data-act="site-file" ${dis}>Файл rozklad.json для сайту…</button></div></details></section>
    </div>`;
  }

  // ---------- діалоги дій ----------
  async function importSite() {
    const get = async (f) => { const r = await fetch("../../" + f, { cache: "no-store" }); if (!r.ok) throw new Error(f + ": " + r.status); return r.json(); };
    const opt = async (f) => { try { return await get(f); } catch (e) { return null; } };
    let rozklad;
    try { rozklad = await get("data/rozklad.json"); }
    catch (e) { toast("Не вдалося прочитати розклад сайту. Відкрийте планувальник на сайті ліцею (…/planner/).", 6000); return; }
    const data = { rozklad, subjects: await opt("data/subjects.json"), teachers: await opt("data/teachers.json"), rooms: await opt("data/rooms.json"), staff: await opt("staff.json"), classesInfo: await opt("classes.json"), cabinets: await opt("cabinets.json") };
    const p = M.fromSite(data);
    const clubsJson = await opt("clubs.json");
    if (clubsJson && K) p.clubs = K.normalize(clubsJson);
    const y = new Date().getMonth() >= 6 ? new Date().getFullYear() : new Date().getFullYear() - 1;
    p.name = `Розклад ${y}/${y + 1}`;
    const withT = p.load.filter((l) => l.teachers.length).length;
    openProject(p);
    ui.tab = "classes"; render(); window.scrollTo(0, 0);
    const left = p.load.length - withT, hours = fmt(p.load.reduce((a, l) => a + l.hours, 0));
    const errs = M.validate(P).filter((x) => x.level === "error").length;
    const go = (tab) => () => { ui.tab = tab; render(); window.scrollTo(0, 0); };
    openDialog("Дані з сайту взято", `<p>${count(p.classes.length, "клас", "класи", "класів")}, ${count(p.subjects.length, "предмет", "предмети", "предметів")}, ${hours} ${plural(p.load.reduce((a, l) => a + l.hours, 0), "година", "години", "годин", "години")} на тиждень. Усе з теперішнього розкладу, разом із групами, кабінетами й уроками через тиждень.</p>
      ${left ? `<p>Для ${count(left, "рядка", "рядків", "рядків")} навантаження вчителя не вказано. Програма може підказати його за посадою з розділу «Вчителі». Такі рядки буде виділено жовтим, їх треба перевірити.</p>`
        : errs ? `<p>Вчителі вказані всюди. Перед складанням треба виправити помилки в даних: ${errs}.</p>`
        : `<p>Вчителі вказані всюди, помилок у даних немає. Можна одразу складати розклад або спершу переглянути дані крок за кроком.</p>`}`,
    left ? [{ label: "Впишу самостійно", action: go("load") }, { label: "Підказати вчителів", cls: "primary", action: () => { ui.tab = "load"; const n = change(() => M.suggestTeachers(P)); toast(n ? `Підказано вчителів: ${count(n, "рядок", "рядки", "рядків")}` : "За посадами підказати не вдалося"); } }]
      : [{ label: "Переглянути дані" }, errs ? { label: "До помилок", cls: "primary", action: go("check") } : { label: "До складання розкладу", cls: "primary", action: go("timetable") }]);
  }

  function pasteDialog() {
    openDialog("Вставити навантаження з Excel", `<p class="help">Скопіюйте в Excel чи Google Таблиці колонки <b>Клас, Предмет, Вчитель, Години</b> (і за потреби <b>Блок, Здвоєні, Кабінет, Чергування</b>) і вставте сюди. Заголовок необов'язковий; з ним колонки можна ставити в будь-якому порядку. Кілька класів — через кому (<code>10-А, 10-Б</code>); групи — кілька вчителів через кому; години — <code>3</code>, <code>1,5</code>, <code>0,5</code>; чергування — однакова мітка (<code>ч1</code>) у двох половинках, що чергуються щотижня, або <code>—</code>, якщо другого тижня уроку немає. Нові класи, предмети й вчителі додадуться самі.</p>
      <p class="help">Можна вставити й таблицю <b>Вчитель, Предмет, Блок, 1, 2-А, … 11</b> (рядок — вчитель і його предмет, у колонці класу — години; блок необов'язковий). Той самий предмет у класі з однаковими годинами в кількох вчителів — урок за групами; однаковий блок — групи одночасно вчать різні предмети (напр. «Німецька мова та інформатика»); пари «через тиждень» лишаються такі, як налаштовані в планувальнику.</p>
      <textarea id="pasteText" placeholder="Клас&#9;Предмет&#9;Вчитель&#9;Години&#10;5-А&#9;Математика&#9;Гецко Марія Михайлівна&#9;4&#10;7&#9;Інформатика&#9;Остолош В. В., Калинич Л. Ю.&#9;1"></textarea>
      <label class="chk"><input type="checkbox" id="pasteReplace"> замінити все навантаження (інакше — додати)</label>
      <p id="pasteInfo" class="small muted"></p>`,
    [{ label: "Скасувати" }, { label: "Додати", cls: "primary", action: () => {
      const text = $("#pasteText").value;
      const replace = $("#pasteReplace").checked;
      let res;
      change(() => { res = M.parsePaste(P, text); if (replace) P.load = res.rows; else P.load.push(...res.rows); for (const c of P.classes) if (!c.maxDay) c.maxDay = M.defaultMaxDay(P, c); });
      toast(`Додано рядків: ${res.rows.length}${res.errors.length ? `, пропущено: ${res.errors.length}` : ""}. Нових: класів ${res.created.classes}, предметів ${res.created.subjects}, вчителів ${res.created.teachers}`, 6000);
      if (res.errors.length) setTimeout(() => openDialog("Пропущені рядки", `<ul class="plain">${res.errors.slice(0, 40).map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`, [{ label: "Зрозуміло", cls: "primary" }]), 50);
    } }], (d) => {
      const ta = d.querySelector("#pasteText");
      ta.oninput = () => {
        const n = ta.value.split("\n").filter((x) => x.trim()).length;
        d.querySelector("#pasteInfo").textContent = n ? `Рядків: ${n}` : "";
      };
      ta.focus();
    });
  }

  function nextYearDialog() {
    openDialog("Чернетка на наступний навчальний рік", `<p>Класи перейдуть на рік вище (5-А → 6-А …), випускники вибувають, додається новий 1 клас. Теперішній розклад лишиться без змін: чернетка відкриється окремо, і розклад у ній треба буде скласти заново.</p>
      <ul class="plain help" style="padding-left:1.2em;list-style:disc">
        <li><b>Вчителі</b> переходять разом зі своїми класами: хто вів предмет у 6-А, веде його в 7-А.</li>
        <li><b>Класні керівники</b> лишаються зі своїми класами.</li>
        <li><b>Години</b> беруться з навчального плану паралелі: майбутній 7 клас отримає предмети й години теперішнього 7-го (інформатика 1 год — як була). Змінити їх можна в кроці «Навантаження» → «Години по класах».</li>
        <li>Перехід <b>з 4 у 5 клас</b>: вчителька початкових класів лишається в початковій школі й набирає новий 1 клас (підказка), а 5 клас отримує предметників.</li>
        <li>Нові предмети класу (напр. хімія в 7-му) отримують вчителя з паралелі — це <b>підказки</b>, їх видно жовтим.</li>
      </ul>
      <label class="field" style="max-width:420px;margin-top:10px"><span>Останній клас школи</span><select id="lastGrade"><option value="11">11 — як зараз</option><option value="12">12 — повна загальна середня освіта (10–12 профільні)</option></select></label>
      <p class="help" style="margin-top:12px">Для профільних 10–12 класів предмети профілю й вибіркові курси вчаться групами — у планувальнику це <b>блоки</b> (крок «Дані» → «Класи» → «Профільні групи»).</p>`,
    [{ label: "Скасувати" }, { label: "Створити чернетку", cls: "primary", action: () => {
      const res = M.promote(P, { lastGrade: Number($("#lastGrade").value) });
      delete res.project.variant; // чернетка наступного року — новий проєкт, не той самий варіант
      openProject(res.project);
      ui.tab = "classes"; render();
      const st = res.stats || { kept: 0, guessed: 0, empty: 0, headsKept: 0, headsNeeded: [], headsSuggested: [] };
      const items = [
        `<li>Вчителі перейшли разом з класами: <b>${st.kept}</b> ${plural(st.kept, "рядок", "рядки", "рядків")} навантаження.</li>`,
        st.guessed ? `<li>Підказки (перевірте, видно жовтим): <b>${st.guessed}</b> — нові предмети класів, 5 клас, новий 1 клас.</li>` : "",
        st.empty ? `<li class="bad">Без вчителя: <b>${st.empty}</b>.</li>` : "",
        `<li>Класні керівники лишилися з класами: ${st.headsKept}.${st.headsSuggested.length ? ` Для ${esc(st.headsSuggested.join(", "))} — підказка.` : ""}${st.headsNeeded.length ? ` <b>Треба вибрати</b>: ${esc(st.headsNeeded.join(", "))} (розділ «Класи»).` : ""}</li>`,
        ...res.warnings.map((w) => `<li>${esc(w)}</li>`),
      ].filter(Boolean);
      setTimeout(() => openDialog("Чернетку створено", `<p>Класи: ${esc(res.project.classes.map((c) => c.name).join(", "))}.</p><ul class="changes">${items.join("")}</ul>
        <p class="help">Далі: перевірте години по класах, потім підказки вчителів у «Списку» і складайте розклад. Попередній розклад є в меню «Файл» → «Розклади в цьому браузері».</p>`,
      [{ label: "Що врахувати", action: () => { ui.tab = "curriculum"; saveUi(); render(); window.scrollTo(0, 0); } },
        { label: "Підказки вчителів", action: () => { ui.tab = "load"; ui.loadView = "list"; ui.lf = { cls: "", teacher: "", q: "", none: false, auto: true }; saveUi(); render(); } },
        { label: "Перевірити години", cls: "primary", action: () => { ui.tab = "load"; ui.loadView = "plan"; saveUi(); render(); } }]), 60);
    } }]);
  }

  function profileDialog() {
    const sorted = P.classes.slice().sort(M.classSort);
    const senior = sorted.filter((c) => M.parseClassName(c.name).grade >= 10);
    openDialog("Профільні групи і вибіркові курси", `<p>У профільній школі учні класу (або двох класів паралелі) на частині уроків розходяться в групи: хто на профільну математику, хто на профільну історію; на вибіркові курси — за власним вибором. Групи одного <b>блоку</b> вчаться одночасно, тож у розкладі це один урок для всіх його класів і всіх його вчителів.</p>
      <p>Буде додано приклад — 4 рядки, які можна змінити: блок «Профільні предмети» (2 групи по 4 год) і блок «Вибіркові курси» (2 групи по 2 год). Потім вкажіть вчителів і справжні предмети.</p>
      <div class="field"><span>Класи, з яких збираються групи</span><div class="row">${(senior.length ? senior : sorted).map((c) => `<label class="chk"><input type="checkbox" value="${c.id}" class="pcls" ${senior.length && M.parseClassName(c.name).grade === 10 ? "checked" : ""}>${esc(c.name)}</label>`).join("")}</div></div>`,
    [{ label: "Скасувати" }, { label: "Додати приклад", cls: "primary", action: () => {
      const ids = $$(".pcls:checked").map((x) => x.value);
      if (!ids.length) { toast("Виберіть хоча б один клас"); return false; }
      change(() => { P.load.push(...M.exampleProfileRows(P, ids)); });
      ui.tab = "load"; ui.lf = { cls: "", teacher: "", q: "", none: false, auto: false }; render();
      toast("Додано: рядки в групі «Кілька класів разом» унизу");
    } }]);
  }

  function projectsDialog() {
    const draw = () => {
      const list = listProjects();
      return `<label class="field"><span>Назва відкритого розкладу</span><input type="text" id="pnameInput" value="${esc(P.name)}"></label>
        <h3 style="margin:16px 0 8px">Усі розклади в цьому браузері</h3>
        <table class="data"><tbody>${list.map((x) => `<tr><td>${x.id === curId ? "<b>" + esc(x.name) + "</b> <span class='tag blue'>відкрито</span>" : esc(x.name)}<div class="small muted">${esc(new Date(x.updated).toLocaleString("uk-UA"))}</div></td><td class="nowrap" style="text-align:right">${x.id === curId ? "" : `<button class="btn small" type="button" data-pa="open" data-id="${esc(x.id)}">Відкрити</button> `}<button class="btn small" type="button" data-pa="copy" data-id="${esc(x.id)}">Копія</button> ${x.id === curId ? "" : `<button class="btn small danger" type="button" data-pa="del" data-id="${esc(x.id)}">Видалити</button>`}</td></tr>`).join("")}</tbody></table>
        <p class="help" style="margin-top:10px">Вони є лише на цьому комп'ютері. Щоб відкрити розклад деінде або показати колезі, натисніть «Зберегти» вгорі.</p>`;
    };
    openDialog("Розклади в цьому браузері", draw(), [{ label: "Готово", cls: "primary", action: () => { const v = $("#pnameInput").value.trim(); if (v && v !== P.name) change(() => { P.name = v; }, "tt"); } }], (d) => {
      d.querySelector(".db").onclick = (e) => {
        const b = e.target.closest("[data-pa]");
        if (!b) return;
        const id = b.dataset.id, raw = id === curId ? JSON.stringify(P) : store.get(K_P(id));
        if (!raw) { toast("Розклад не знайдено"); return; }
        if (b.dataset.pa === "open") { closeDialog(); openProject(JSON.parse(raw), id); }
        else if (b.dataset.pa === "copy") { const p = JSON.parse(raw); p.name += " (копія)"; delete p.variant; closeDialog(); openProject(p); toast("Створено копію"); }
        else if (b.dataset.pa === "del") { store.del(K_P(id)); store.set(K_LIST, JSON.stringify(listProjects().filter((x) => x.id !== id))); d.querySelector(".db").innerHTML = draw(); }
      };
    });
  }

  // ---------- варіанти в репозиторії сайту і публікація ----------
  function fail(e) {
    if (e && e.code) console.warn(e.message); else console.error(e);
    const m = (e && e.message) || String(e);
    if (e && e.code === "auth") openDialog("Потрібно увійти знову", `<p>${esc(m)}</p>`, [{ label: "Відкрити адмін-панель", action: () => { window.open("../", "_blank", "noopener"); } }, { label: "Гаразд", cls: "primary" }]);
    else toast(m, 6000);
  }
  // cb — коли користувач закрив діалог (хрестик, Esc). Подія close надходить асинхронно,
  // тож «запізнілу» подію від попереднього діалогу (а цей уже відкрито) пропускаємо.
  function onClosed(cb) {
    const h = () => { if (dlg.open) return; off(); cb(); };
    const off = () => dlg.removeEventListener("close", h);
    dlg.addEventListener("close", h);
    return off;
  }
  // діалог-вибір: повертає value натиснутої кнопки або null, якщо діалог закрили
  function choose(title, body, buttons, onBind) {
    return new Promise((resolve) => {
      let done = false, off = null;
      const fin = (v) => { if (done) return; done = true; if (off) off(); resolve(v); };
      openDialog(title, body, buttons.map((b) => ({ label: b.label, cls: b.cls, action: () => (b.check && !b.check() ? false : fin(b.value)) })), onBind);
      off = onClosed(() => fin(null));
    });
  }
  // поки йде запис у репозиторій, сторінку не можна змінювати
  function busyDialog(text) {
    dlg.innerHTML = `<div class="db"><p class="busy">${esc(text)}</p></div>`;
    dlg.onclick = null;
    dlg.oncancel = (e) => e.preventDefault();
    if (typeof dlg.showModal === "function") { if (!dlg.open) dlg.showModal(); } else dlg.setAttribute("open", "");
  }
  function endBusy() { dlg.oncancel = null; closeDialog(); }
  function dlgMsg(text, busy) {
    $$(".df .btn", dlg).forEach((b) => { b.disabled = !!busy; });
    const el = $("#dlgMsg", dlg);
    if (el) { el.textContent = text || ""; el.className = "small " + (busy ? "muted" : "err-text"); }
  }
  async function askName(title, value) {
    let v = null;
    const r = await choose(title, `<label class="field"><span>Назва варіанта</span><input id="askName" maxlength="120" value="${esc(value)}"></label><p class="help" style="margin-top:8px">Наприклад: «2027/2028 — профільні групи, варіант 2». Назву бачать лише ті, хто знає пароль варіантів.</p>`,
      [{ label: "Скасувати", value: null }, { label: "Зберегти", cls: "primary", value: "ok", check: () => { v = $("#askName").value.trim(); return !!v; } }],
      (d) => { const i = $("#askName", d); i.focus(); i.select(); i.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); $('.df [data-btn="1"]', d).click(); } }); });
    return r === "ok" ? v : null;
  }

  // пароль варіантів: true — можна працювати з варіантами
  async function ensureVariants() {
    if (!VS) return false;
    let st;
    try { st = await VS.status(); } catch (e) { fail(e); return false; }
    if (st === "open") return true;
    return new Promise((resolve) => {
      let done = false, off = null;
      const fin = (v) => { if (done) return; done = true; if (off) off(); resolve(v); };
      passwordDialog(st === "new" ? "create" : "unlock", fin);
      off = onClosed(() => fin(false));
    });
  }
  function passwordDialog(mode, fin) {
    const create = mode === "create";
    openDialog(create ? "Пароль для варіантів розкладу" : "Пароль варіантів розкладу",
      (create
        ? `<p>Варіанти розкладу зберігаються в репозиторії сайту <b>зашифрованими</b>. Придумайте спільний пароль для всіх, хто складає розклад, і передайте його колегам особисто.</p><p class="help">Якщо пароль забути, збережені варіанти не відкрити (розклад на сайті від цього не постраждає). Щонайменше 8 символів.</p>`
        : `<p>Варіанти розкладу зашифровано спільним паролем — його знають ті, хто складає розклад.</p>`) +
      `<label class="field" style="margin-top:10px"><span>${create ? "Новий пароль" : "Пароль"}</span><input type="password" id="vp1" autocomplete="${create ? "new-password" : "current-password"}"></label>` +
      (create ? `<label class="field" style="margin-top:8px"><span>Ще раз</span><input type="password" id="vp2" autocomplete="new-password"></label>` : "") +
      `<label class="chk" style="margin-top:10px"><input type="checkbox" id="vpRem" checked> Запам'ятати на цьому комп'ютері</label><p id="dlgMsg" class="small" role="status"></p>`,
      [{ label: "Скасувати" }, { label: create ? "Створити пароль" : "Відкрити", cls: "primary", action: () => { submit(); return false; } }],
      (d) => { $("#vp1", d).focus(); $$("input[type=password]", d).forEach((i) => i.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); submit(); } })); });
    async function submit() {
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
        if (create) toast("Пароль створено. Передайте його колегам, які складають розклад.", 5000);
      } catch (e) {
        if (e.code === "exists") { passwordDialog("unlock", fin); toast(e.message, 5000); return; }
        dlgMsg(e.message);
        if (e.code === "wrongpass") { const i = $("#vp1"); i.select(); i.focus(); }
      }
    }
  }

  function variantSummary() {
    const s = { classes: P.classes.length };
    if (ensure() && placedCount()) Object.assign(s, { units: C.units.length, placed: placedCount(), hard: rep.hard, windows: Math.round(rep.windows * 10) / 10, methodOk: rep.methodOk, methodWanted: rep.methodWanted });
    return s;
  }
  function summaryText(s) {
    if (!s) return "";
    const out = [`${s.classes} ${plural(s.classes, "клас", "класи", "класів")}`];
    if (s.placed == null) out.push("розклад ще не складено");
    else {
      if (s.placed < s.units) out.push(`${s.units - s.placed} ${plural(s.units - s.placed, "урок", "уроки", "уроків")} не розставлено`);
      const hv = s.hard > 0 ? Math.max(1, Math.round(s.hard)) : 0;
      out.push(hv ? `${hv} ${plural(hv, "порушення", "порушення", "порушень")}` : "без накладок");
      out.push(`${fmt(s.windows)} ${plural(s.windows, "вікно", "вікна", "вікон")} у вчителів`);
      if (s.methodWanted) out.push(`методичний день ${s.methodOk} з ${s.methodWanted}`);
    }
    return out.join(" · ");
  }

  // «Зберегти»: оновити відкритий варіант або створити новий (asNew)
  async function saveVariant(asNew) {
    if (!P || !VS) return false;
    if (job) { toast("Зачекайте, доки завершиться пошук розкладу"); return false; }
    if (!asNew && P.variant && !isDirty()) { toast("Змін немає — варіант уже збережено"); return true; }
    if (!(await ensureVariants())) return false;
    let name = P.name;
    if (asNew || !P.variant) {
      name = await askName(asNew ? "Зберегти як новий варіант" : "Зберегти варіант розкладу", asNew ? P.name + " (копія)" : P.name);
      if (!name) return false;
    }
    return storeVariant(name, asNew ? null : P.variant);
  }
  async function storeVariant(name, base) {
    const proj = JSON.parse(JSON.stringify(P));
    delete proj.variant;
    proj.name = name;
    const fp = fingerprint(proj);
    busyDialog(`Збереження варіанта «${name}»…`);
    try {
      const r = await VS.save(proj, base ? { id: base.id, sha: base.sha, saved: base.saved, name, summary: variantSummary(), published: base.published, publishedBy: base.publishedBy } : { name, summary: variantSummary() });
      endBusy();
      P.name = name;
      P.variant = { id: r.id, sha: r.sha, saved: r.saved, by: r.by, published: r.published || "", publishedBy: r.publishedBy || "", fp };
      relink();
      persist();
      render();
      toast(`Варіант «${name}» збережено`);
      return true;
    } catch (e) {
      endBusy();
      renderSaveState();
      if (e.code !== "conflict") { fail(e); return false; }
      const cur = e.current;
      const v = await choose("Варіант тим часом змінили", cur
        ? `<p>Поки ви працювали, варіант «${esc(name)}» зберіг(-ла) ${esc(cur.by || "інший адміністратор")} ${esc(when(cur.saved))}.</p><p>Якщо перезаписати, ті зміни зникнуть з варіанта (у історії репозиторію вони лишаться). Можна натомість зберегти вашу версію окремим варіантом.</p>`
        : `<p>Варіант «${esc(name)}» тим часом видалили. Вашу версію можна зберегти як новий варіант.</p>`,
        [{ label: "Скасувати", value: null }, { label: "Зберегти як новий", cls: cur ? "" : "primary", value: "new" }, ...(cur ? [{ label: "Перезаписати", cls: "danger", value: "over" }] : [])]);
      if (v === "new") return storeVariant(cur ? name + " (моя версія)" : name, null);
      if (v === "over") return storeVariant(name, Object.assign({}, base, { sha: cur.sha, saved: cur.saved, published: cur.published, publishedBy: cur.publishedBy }));
      return false;
    }
  }
  // копія в браузері відповідає варіанту: «pv-<id>» (щоб відкриття варіанта знайшло незбережені зміни)
  function relink() {
    const want = "pv-" + P.variant.id;
    if (curId === want) return;
    store.del(K_P(curId));
    store.set(K_LIST, JSON.stringify(listProjects().filter((x) => x.id !== curId)));
    curId = want;
  }

  async function variantsDialog() {
    if (!VS || !(await ensureVariants())) return;
    busyDialog("Завантаження варіантів…");
    let items;
    try { items = await VS.list(); } catch (e) { endBusy(); fail(e); return; }
    // службові поля відкритого варіанта (позначка «опубліковано», зміна пароля) — без зміни даних
    if (P && P.variant) {
      const x = items.find((v) => v.id === P.variant.id && !v.error);
      if (x && x.saved === P.variant.saved && x.sha !== P.variant.sha) { Object.assign(P.variant, { sha: x.sha, published: x.published, publishedBy: x.publishedBy }); persist(); }
    }
    showVariants(items);
  }
  function showVariants(items) {
    const cur = P && P.variant ? P.variant : null;
    const rows = items.map((x, i) => {
      const del = `<button class="btn small danger" type="button" data-va="del" data-i="${i}">Видалити</button>`;
      const meta = `<div class="small muted">збережено ${esc(when(x.saved))}${x.by ? " · " + esc(x.by) : ""}</div>`;
      if (x.error) return `<tr><td><b class="muted">Не вдалося відкрити</b> <span class="tag red">${esc(x.error)}</span>${meta}</td><td class="nowrap" style="text-align:right">${del}</td></tr>`;
      const isCur = cur && cur.id === x.id;
      const tags = [];
      if (isCur) tags.push(`<span class="tag blue">відкрито</span>`);
      if (x.published) tags.push(x.saved > x.published ? `<span class="tag">змінено після публікації</span>` : `<span class="tag green">опубліковано ${esc(new Date(x.published).toLocaleDateString("uk-UA"))}</span>`);
      const open = !isCur ? `<button class="btn small primary" type="button" data-va="open" data-i="${i}">Відкрити</button> `
        : x.saved !== cur.saved ? `<button class="btn small" type="button" data-va="open" data-i="${i}" title="Хтось зберіг новішу версію">Відкрити новішу</button> ` : "";
      return `<tr><td><b>${esc(x.name || "без назви")}</b> ${tags.join(" ")}${meta}<div class="small">${esc(summaryText(x.summary))}</div></td><td class="nowrap" style="text-align:right">${open}${del}</td></tr>`;
    }).join("");
    openDialog("Збережені варіанти", `<p class="help">Збережені розклади. Відкрити їх можуть лише ті, хто знає спільний пароль. На сайті розклад змінюється тільки після «Опублікувати на сайті».</p>
      ${items.length ? `<table class="data" style="margin-top:8px"><tbody>${rows}</tbody></table>` : `<p style="margin-top:10px">Збережених варіантів ще немає. Щоб зберегти перший, натисніть «Зберегти» вгорі сторінки.</p>`}`,
      [...(items.length + (P && placedCount() ? 1 : 0) >= 2 ? [{ label: "Порівняти…", action: () => { compareDialog(items); return false; } }] : []),
        { label: "Змінити пароль…", action: () => { changePasswordDialog(); return false; } },
        { label: "Забути пароль тут", action: () => { VS.forget(); toast("Пароль варіантів забуто на цьому комп'ютері"); } },
        { label: "Закрити", cls: "primary" }],
      (d) => {
        $(".db", d).onclick = (e) => {
          const b = e.target.closest("[data-va]");
          if (!b) return;
          const x = items[Number(b.dataset.i)];
          if (b.dataset.va === "open") openVariant(x);
          else deleteVariant(x, items);
        };
      });
  }
  // ---------- порівняння варіантів ----------
  // показники й розклад у форматі сайту для проєкту (як збережено)
  function analyze(p) {
    const q = M.normalize(JSON.parse(JSON.stringify(p)));
    const comp = M.compile(q), sl = comp.init.slice(), e = new X.Engine(comp.problem);
    e.load(sl);
    const placed = sl.filter((s) => s >= 0).length;
    return { rep: e.report(), placed, units: comp.units.length, rz: placed ? M.toRozklad(q, comp, sl) : null };
  }
  async function compareDialog(items) {
    if (!items) {
      if (!VS || !(await ensureVariants())) return;
      busyDialog("Завантаження варіантів…");
      try { items = await VS.list(); } catch (e) { endBusy(); fail(e); return; }
      endBusy();
    }
    const src = [];
    if (P && ensure() && placedCount()) src.push({ id: "cur", name: `Відкритий зараз: ${P.name}${isDirty() ? " (є незбережені зміни)" : ""}`, project: P });
    for (const x of items) if (!x.error && x.project && Object.keys((x.project.timetable || {}).slots || {}).length && !(P && P.variant && P.variant.id === x.id && !isDirty())) src.push({ id: x.id, name: `${x.name || "без назви"} — ${when(x.saved)}`, project: x.project });
    if (src.length < 2) { toast("Для порівняння потрібні два складені розклади: відкритий і збережений варіант або два збережені", 5000); return; }
    const cache = new Map();
    const get = (i) => { const x = src[i]; if (!cache.has(x.id)) cache.set(x.id, analyze(x.project)); return cache.get(x.id); };
    let ia = 0, ib = 1;
    const sel = (id, v) => `<select id="${id}">${src.map((x, i) => `<option value="${i}" ${i === v ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select>`;
    openDialog("Порівняння варіантів", `<div class="grid2" style="gap:10px"><label class="field"><span>Варіант А</span>${sel("cmpA", ia)}</label><label class="field"><span>Варіант Б</span>${sel("cmpB", ib)}</label></div><div id="cmpOut" style="margin-top:12px"></div>`,
      [{ label: "Закрити", cls: "primary" }],
      (d) => {
        const draw = () => {
          const A = get(ia), B = get(ib), ra = A.rep, rb = B.rep;
          // [назва, А, Б, як краще: -1 менше, 1 більше]
          const rows = [
            ["Не розставлено уроків", A.units - A.placed, B.units - B.placed, -1],
            ["Порушень (накладки, вікна в класах)", Math.round(ra.hard), Math.round(rb.hard), -1],
            ["Вікна у вчителів", ra.windows, rb.windows, -1],
            ["Найдовше вікно, уроків", ra.maxWindow, rb.maxWindow, -1],
            ["Мають методичний день", ra.methodOk, rb.methodOk, 1, `з ${ra.methodWanted}`, `з ${rb.methodWanted}`],
            ["Предмет кілька разів на день", ra.repeats, rb.repeats, -1],
            ["Складні предмети на 1-му чи після 6-го", ra.hardSubjBad, rb.hardSubjBad, -1],
            ["Класів з найважчим днем не у вт/ср", ra.shapeBad, rb.shapeBad, -1],
          ];
          const cell = (v, other, dir, extra) => `<td class="num${Math.abs(v - other) > 1e-9 && (dir < 0 ? v < other : v > other) ? " better" : ""}">${fmt(v)}${extra ? ` <span class="muted small">${esc(extra)}</span>` : ""}</td>`;
          let h = `<table class="data cmp"><thead><tr><th>Показник</th><th class="num">А</th><th class="num">Б</th></tr></thead><tbody>${rows.map(([t, a, b, dir, ea, eb]) => `<tr><td>${t}</td>${cell(a, b, dir, ea)}${cell(b, a, dir, eb)}</tr>`).join("")}</tbody></table>`;
          if (ia === ib) h += `<p class="muted" style="margin-top:10px">Виберіть два різні варіанти.</p>`;
          else if (A.rz && B.rz) {
            const df = M.diffRozklad(A.rz, B.rz);
            h += `<h4 style="margin:14px 0 6px">Що змінилося</h4>`;
            h += df.total ? `<p>${df.total} ${plural(df.total, "клітинка", "клітинки", "клітинок")} розкладу в ${df.classes.length} ${plural(df.classes.length, "класі", "класах", "класах")}; розклад змінився в ${df.teachers.length} ${plural(df.teachers.length, "вчителя", "вчителів", "вчителів")}.</p>` : `<p>Розклад однаковий.</p>`;
            if (df.onlyA.length) h += `<p class="small">Лише в А: ${esc(df.onlyA.join(", "))}</p>`;
            if (df.onlyB.length) h += `<p class="small">Лише в Б: ${esc(df.onlyB.join(", "))}</p>`;
            h += df.classes.map((c) => `<details class="more"><summary>${esc(c.name)} клас — ${c.cells.length} ${plural(c.cells.length, "зміна", "зміни", "змін")}</summary><table class="data small"><tbody>${c.cells.map((x) => `<tr><td class="nowrap">${DSH[x.d]}, ${x.n}</td><td>${esc(x.a || "—")}</td><td>→</td><td>${esc(x.b || "—")}</td></tr>`).join("")}</tbody></table></details>`).join("");
            if (df.teachers.length) h += `<details class="more"><summary>Вчителі, у яких змінився розклад (${df.teachers.length})</summary><table class="data small"><tbody>${df.teachers.map((t) => `<tr><td>${esc(t.name)}</td><td class="num">${fmt(t.changed)} ${plural(t.changed, "урок", "уроки", "уроків")}</td></tr>`).join("")}</tbody></table></details>`;
          }
          $("#cmpOut", d).innerHTML = h;
        };
        $("#cmpA", d).addEventListener("change", (e) => { ia = Number(e.target.value); draw(); });
        $("#cmpB", d).addEventListener("change", (e) => { ib = Number(e.target.value); draw(); });
        draw();
      });
  }
  async function openVariant(x) {
    const id = "pv-" + x.id;
    // незбережені зміни до цього ж варіанта в браузері
    let local = null;
    try {
      const raw = id === curId && P ? JSON.stringify(P) : store.get(K_P(id));
      if (raw) { const lp = M.normalize(JSON.parse(raw)); if (lp.variant && lp.variant.id === x.id && lp.variant.fp && lp.variant.fp !== fingerprint(lp)) local = lp; }
    } catch (e) { local = null; }
    if (local) {
      const v = await choose("Незбережені зміни", `<p>У цьому браузері є незбережені зміни до варіанта «${esc(x.name)}» (${esc(when(local.updated))}).</p>${local.variant.saved !== x.saved ? `<p class="help">Відтоді варіант зберіг(-ла) ${esc(x.by || "інший адміністратор")} ${esc(when(x.saved))} — якщо продовжити з вашими змінами, під час збереження буде запропоновано вибір.</p>` : ""}`,
        [{ label: "Відкрити збережений", value: "saved" }, { label: "Продовжити з моїми змінами", cls: "primary", value: "mine" }]);
      if (!v) return;
      if (v === "mine") { if (id !== curId) openProject(local, id); toast(`Відкрито «${local.name}» з незбереженими змінами`); return; }
    } else if (P && P.variant && isDirty() && curId !== id) {
      const v = await choose("Відкрити інший варіант?", `<p>У варіанті «${esc(P.name)}» є незбережені зміни. Вони лишаться в цьому браузері (продовжите, коли відкриєте його знову), але колеги їх не побачать.</p>`,
        [{ label: "Скасувати", value: null }, { label: "Зберегти й відкрити", value: "save" }, { label: "Відкрити без збереження", cls: "primary", value: "go" }]);
      if (!v) return;
      if (v === "save" && !(await saveVariant(false))) return;
    }
    const p = JSON.parse(JSON.stringify(x.project));
    p.variant = { id: x.id, sha: x.sha, saved: x.saved, by: x.by, published: x.published, publishedBy: x.publishedBy };
    closeDialog();
    openProject(p, id);
    toast(`Відкрито варіант «${x.name}»`);
  }
  async function deleteVariant(x, items) {
    const v = await choose("Видалити варіант?", `<p>Видалити варіант «${esc(x.name || x.id)}»${x.saved ? ` (збережено ${esc(when(x.saved))})` : ""}? Відновити його можна буде лише з історії репозиторію на GitHub.</p>`,
      [{ label: "Скасувати", value: null }, { label: "Видалити", cls: "danger", value: "del" }]);
    if (v !== "del") { showVariants(items); return; }
    busyDialog("Видалення…");
    try { await VS.remove(x); } catch (e) { endBusy(); fail(e); return; }
    if (P && P.variant && P.variant.id === x.id) { delete P.variant; persist(); render(); }
    showVariants(items.filter((y) => y !== x));
    toast("Варіант видалено");
  }
  function changePasswordDialog() {
    openDialog("Змінити пароль варіантів", `<p>Усі збережені варіанти буде перешифровано новим паролем одним записом у репозиторій. Старий пароль перестане діяти — передайте новий колегам.</p><p class="help">Попередні версії варіантів в історії репозиторію лишаються зашифрованими старим паролем.</p>
      <label class="field" style="margin-top:10px"><span>Новий пароль</span><input type="password" id="vp1" autocomplete="new-password"></label>
      <label class="field" style="margin-top:8px"><span>Ще раз</span><input type="password" id="vp2" autocomplete="new-password"></label>
      <label class="chk" style="margin-top:10px"><input type="checkbox" id="vpRem" checked> Запам'ятати на цьому комп'ютері</label><p id="dlgMsg" class="small" role="status"></p>`,
      [{ label: "Скасувати", action: () => { variantsDialog(); return false; } }, { label: "Змінити пароль", cls: "primary", action: () => { submit(); return false; } }],
      (d) => $("#vp1", d).focus());
    async function submit() {
      const a = $("#vp1").value;
      if (a.length < 8) { dlgMsg("Пароль має бути щонайменше з 8 символів."); return; }
      if (a !== $("#vp2").value) { dlgMsg("Паролі не збігаються."); return; }
      dlgMsg("Перешифрування варіантів…", true);
      try {
        const r = await VS.changePassword(a, $("#vpRem").checked);
        toast(`Пароль змінено, перешифровано варіантів: ${r.variants}${r.journal ? " і журнал замін" : ""}. Передайте новий пароль колегам.`, 6000);
        variantsDialog();
      } catch (e) { dlgMsg(e.message); }
    }
  }

  // що зміниться на сайті: уроки по класах, нові й зниклі класи
  function siteDiff(live, gen) {
    const key = (n) => M.normClassName(String(n));
    const L = new Map((live.classes || []).map((c) => [key(c.class), c]));
    const G = new Map(gen.classes.map((c) => [key(c.class), c]));
    const sig = (l) => (l ? [l.subject, l.subject2, (l.teacher || []).join(","), (l.teacher2 || []).join(","), (l.room || []).join(","), (l.room2 || []).join(",")].map((x) => x || "").join("|") : "|||||");
    const out = { added: [], removed: [], changedClasses: [], changedLessons: 0 };
    for (const [k, c] of L) if (!G.has(k)) out.removed.push(c.class);
    for (const [k, g] of G) {
      const l = L.get(k);
      if (!l) { out.added.push(g.class); continue; }
      let n = 0;
      for (const d of M.DAY_KEYS) { const a = l[d] || [], b = g[d] || []; for (let i = 0; i < Math.max(a.length, b.length); i++) if (sig(a[i]) !== sig(b[i])) n++; }
      if (n) { out.changedClasses.push([g.class, n]); out.changedLessons += n; }
    }
    return out;
  }

  // «Опублікувати на сайті»: лише збережений варіант, з переліком змін і підтвердженням
  async function publishDialog() {
    if (!P || !VS) return;
    if (job) { toast("Зачекайте, доки завершиться пошук розкладу"); return; }
    if (!ensure() || !placedCount()) { ui.tab = "timetable"; render(); toast("Спершу складіть розклад"); return; }
    if (M.validate(P).some((v) => v.level === "error")) { ui.tab = "check"; render(); toast("Спершу виправте помилки в даних"); return; }
    if (!P.variant || isDirty()) {
      const v = await choose("Спершу збережіть варіант", `<p>Опублікувати на сайті можна лише збережений варіант: так завжди відомо, що саме стоїть на сайті, і до нього можна повернутися.</p>${P.variant ? `<p>У варіанті «${esc(P.name)}» є незбережені зміни.</p>` : ""}`,
        [{ label: "Скасувати", value: null }, { label: "Зберегти й продовжити", cls: "primary", value: "save" }]);
      if (v !== "save" || !(await saveVariant(false))) return;
    }
    busyDialog("Перевірка розкладу на сайті…");
    let site, last;
    try { [site, last] = await Promise.all([VS.siteFile(), VS.lastSiteCommit()]); } catch (e) { endBusy(); fail(e); return; }
    const gen = M.toRozklad(P, C, slots);
    const live = site.json || {};
    const d = siteDiff(live, gen);
    const used = Math.max(0, ...gen.classes.flatMap((c) => M.DAY_KEYS.map((k) => (c[k] || []).length)));
    const liveBells = Array.isArray(live.bells) && live.bells.length ? live.bells : null;
    const bellsDiffer = !!liveBells && JSON.stringify(liveBells) !== JSON.stringify(gen.bells);
    const liveShort = !!liveBells && liveBells.length < used;
    const fvDiffer = live.firstVariant != null && Number(live.firstVariant) !== gen.firstVariant;
    const unplaced = C.units.length - placedCount();
    const hv = rep.hard > 0 ? Math.max(1, Math.round(rep.hard)) : 0;
    const risky = unplaced > 0 || hv > 0;
    const changes = [];
    if (d.changedLessons) changes.push(`<li>Зміниться ${d.changedLessons} ${plural(d.changedLessons, "урок", "уроки", "уроків")} у ${d.changedClasses.length} ${plural(d.changedClasses.length, "класі", "класах", "класах")}: ${d.changedClasses.map(([c, n]) => `${esc(c)} — ${n}`).join(", ")}.</li>`);
    if (d.added.length) changes.push(`<li>Нові класи: ${esc(d.added.join(", "))}.</li>`);
    if (d.removed.length) changes.push(`<li class="bad">Зникнуть із сайту: ${esc(d.removed.join(", "))} — цих класів у варіанті немає.</li>`);
    if (!changes.length) changes.push(`<li>Уроки на сайті вже такі самі.</li>`);
    changes.push(`<li>Семестри й канікули — без змін, як на сайті.</li>`);
    const bdesc = (b) => `${b.length} ${plural(b.length, "урок", "уроки", "уроків")}${b.length ? ", " + esc(b[0].from) + "–" + esc(b[b.length - 1].to) : ""}`;
    const bellsHtml = bellsDiffer ? `<fieldset class="pick"><legend>Дзвінки відрізняються</legend>
        <label class="chk"><input type="radio" name="pbells" value="site" ${liveShort ? "disabled" : "checked"}> як зараз на сайті (${bdesc(liveBells)})</label>
        <label class="chk"><input type="radio" name="pbells" value="plan" ${liveShort ? "checked" : ""}> з планувальника (${bdesc(gen.bells)})</label>
        ${liveShort ? `<p class="small muted">У варіанті є ${used}-й урок, а дзвінків на сайті лише ${liveBells.length}.</p>` : ""}</fieldset>` : "";
    const fvHtml = fvDiffer ? `<fieldset class="pick"><legend>Перший навчальний тиждень (уроки через тиждень)</legend>
        <label class="chk"><input type="radio" name="pfv" value="site" checked> як зараз на сайті: варіант ${Number(live.firstVariant) === 2 ? 2 : 1}</label>
        <label class="chk"><input type="radio" name="pfv" value="plan"> з планувальника: варіант ${gen.firstVariant}</label></fieldset>` : "";
    openDialog("Опублікувати на сайті", `<p>Опублікувати варіант <b>«${esc(P.name)}»</b> (збережено ${esc(when(P.variant.saved))}${P.variant.by ? ", " + esc(P.variant.by) : ""}) як робочий розклад на сайті?</p>
      <div class="kpis" style="margin:10px 0">${kpisHTML()}</div>
      ${risky ? `<div class="issue error"><span class="dot"></span><div>${unplaced ? `${unplaced} ${plural(unplaced, "урок не розставлено — його", "уроки не розставлено — їх", "уроків не розставлено — їх")} не буде в розкладі на сайті. ` : ""}${hv ? "У розкладі є порушення правил (накладки чи вікна в класах). " : ""}Краще спершу виправити.<br><label class="chk"><input type="checkbox" id="pubAck"> Розумію, опублікувати все одно</label></div></div>` : ""}
      <h4 style="margin:14px 0 6px">Що зміниться на сайті</h4>
      <ul class="changes">${changes.join("")}</ul>
      ${bellsHtml}${fvHtml}
      <p class="help" style="margin-top:12px">${last ? `Зараз на сайті розклад від ${esc(when(last.date))}${last.by ? " (" + esc(last.by) + ")" : ""}. ` : ""}Попередні версії лишаються в історії репозиторію на GitHub — повернути можна будь-коли. Сайт оновить розклад класів, вчителів і календарі за кілька хвилин.</p>
      <p id="dlgMsg" class="small" role="status"></p>`,
      [{ label: "Скасувати" }, { label: "Опублікувати на сайті", cls: "primary", action: () => { go(); return false; } }]);
    async function go() {
      if (risky && !($("#pubAck") || {}).checked) { dlgMsg("Поставте позначку «Розумію, опублікувати все одно» або спершу виправте розклад."); return; }
      const pick = (n) => ($(`input[name="${n}"]:checked`, dlg) || {}).value;
      const out = Object.assign({}, live, { classes: gen.classes });
      out.bells = !liveBells || pick("pbells") === "plan" ? gen.bells : liveBells;
      out.firstVariant = live.firstVariant == null || pick("pfv") === "plan" ? gen.firstVariant : live.firstVariant;
      if (!Array.isArray(live.terms)) out.terms = gen.terms;
      if (!Array.isArray(live.holidays)) out.holidays = gen.holidays;
      if (JSON.stringify(out) === JSON.stringify(live)) { dlgMsg("Розклад на сайті вже такий самий — публікувати нічого."); return; }
      dlgMsg("Публікація…", true);
      let r;
      try { r = await VS.publish(out, site.sha); }
      catch (e) {
        if (e.code === "conflict") { toast("Розклад на сайті щойно змінився — перевірте ще раз", 5000); publishDialog(); return; }
        dlgMsg(e.message);
        return;
      }
      try {
        const mk = await VS.markPublished(P.variant);
        if (mk && P.variant) { Object.assign(P.variant, { sha: mk.sha, published: mk.published, publishedBy: mk.publishedBy }); persist(); }
      } catch (e) { console.warn("Не вдалося позначити варіант опублікованим", e); }
      render();
      openDialog("Опубліковано", `<p>Розклад «${esc(P.name)}» записано на сайт. За кілька хвилин сайт сам оновить розклад класів, розклад вчителів і календарі.</p>${r.url ? `<p><a href="${esc(r.url)}" target="_blank" rel="noopener">Ця зміна на GitHub</a> — там же видно попередні версії.</p>` : ""}`, [{ label: "Гаразд", cls: "primary" }]);
    }
  }

  function fileMenu(anchor) {
    const items = [];
    if (P) items.push({ label: "На сайт і друк…", action: () => goTab("publish") }, "-");
    if (VS) items.push({ label: "Збережені варіанти…", action: variantsDialog });
    if (P) items.push({ label: "Розклади в цьому браузері…", action: projectsDialog });
    items.push({ label: "Відкрити з файлу…", action: () => $("#fileInput").click() }, "-",
      { label: "Новий розклад з даних сайту", action: importSite });
    if (P) items.push({ label: "Наступний навчальний рік…", action: nextYearDialog });
    items.push({ label: "Новий порожній розклад", action: () => { openProject(M.newProject("Новий розклад")); goTab("classes"); } });
    openMenu(anchor, items);
  }
  const saveFile = () => { const { variant, ...rest } = P; download(`${safeName(P.name)}.json`, JSON.stringify(rest, null, 1)); };
  const safeName = (s) => String(s).replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, " ").trim() || "rozklad";

  function exportSiteDialog() {
    const json = JSON.stringify(M.toRozklad(P, C, slots), null, 2) + "\n";
    openDialog("Файл розкладу для сайту", `<p>Зазвичай цей файл не потрібен: кнопка «Опублікувати на сайті» робить усе сама. Він знадобиться, якщо публікація не працює.</p><ol class="plain help" style="padding-left:1.3em">
        <li>Завантажте файл <code>rozklad.json</code> (кнопка нижче).</li>
        <li>На GitHub відкрийте репозиторій сайту → папка <code>data</code> → <b>Add file → Upload files</b>, перетягніть файл і натисніть <b>Commit changes</b> (старий файл заміниться). Або відкрийте <code>data/rozklad.json</code> → олівець ✎ → вставте скопійований текст → Commit.</li>
        <li>За кілька хвилин сайт сам оновить розклад класів, розклад кожного вчителя й календарі. Дрібні правки потім можна робити в адмін-панелі (Розклад уроків).</li>
      </ol>
      <p class="help">Дзвінки, семестри й канікули беруться з поточних даних сайту. Перед заміною розклад сайту варто зберегти (він лишиться в історії GitHub, тож повернути старий можна завжди).</p>
      <textarea readonly style="min-height:140px">${esc(json.slice(0, 4000))}${json.length > 4000 ? "\n…" : ""}</textarea>`,
    [{ label: "Копіювати текст", action: () => { copyText(json); return false; } }, { label: "Завантажити rozklad.json", cls: "primary", action: () => { download("rozklad.json", json); return false; } }]);
  }

  // «Сньозик Яна Іванівна» → «Яна СНЬОЗИК» (як підписують документи)
  const signName = (full) => { const w = String(full || "").trim().split(/\s+/); return w.length >= 2 ? `${w[1]} ${w[0].toLocaleUpperCase("uk-UA")}` : String(full || ""); };

  // ---------- друк ----------
  // Аркуш (розміри книжкового, мм; zoom — у скільки разів більші шапка й найбільший шрифт, ніж на A4) і поля.
  // Орієнтацію й шрифт кожного аркуша підбирає fitSheets: найбільший шрифт, з яким усе вміщується на одній сторінці.
  // Плакати з кількох аркушів A4 — M.POSTERS і M.posterGrid.
  const PAPER = { a4: { css: "A4", w: 210, h: 297, zoom: 1 }, a3: { css: "A3", w: 297, h: 420, zoom: Math.SQRT2 } };
  const PRINT_MARGIN = 10, MM = 96 / 25.4;
  // малюнок аркуша (чи цілого плаката) орієнтації o: ширина й висота, мм
  function layoutOf(paper, o) {
    if (M.POSTERS[paper]) { const g = M.posterGrid(paper, o); return { w: g.w, h: g.h, zoom: Math.sqrt(M.POSTERS[paper].sheets) }; }
    const x = PAPER[paper] || PAPER.a4, [w, h] = o === "land" ? [x.h, x.w] : [x.w, x.h];
    return { w: w - 2 * PRINT_MARGIN - 1, h: h - 2 * PRINT_MARGIN - 2, zoom: x.zoom };
  }
  const PRINT_KIND = { overview: "усі класи разом", classes: "кожен клас окремо", teachers: "кожен вчитель окремо", matrix: "усі вчителі разом" };

  // Ланки, які є в розкладі, у порядку 1–4, 5–9, 10–12, інші: [{ id, name, classes: [[клас, індекс]] }]
  function levelGroups() {
    const order = P.classes.map((c, i) => [c, i]).sort((a, b) => M.classSort(a[0], b[0]));
    return [...M.LEVELS, { id: "other", name: "Інші класи" }]
      .map((l) => ({ id: l.id, name: l.name, classes: order.filter(([c]) => (M.levelOf(c.name) || "other") === l.id) }))
      .filter((g) => g.classes.length);
  }
  // «1–4 класи», «11 клас», «1–4, 10–11 класи»; класи без номера — назвами
  function classesLabel(classes) {
    if (classes.some(([c]) => !M.parseClassName(c.name).grade)) return classes.map(([c]) => c.name).join(", ");
    const g = uniq(classes.map(([c]) => M.parseClassName(c.name).grade)).sort((a, b) => a - b), parts = [];
    for (let i = 0; i < g.length; i++) { let j = i; while (j + 1 < g.length && g[j + 1] === g[j] + 1) j++; parts.push(j > i ? `${g[i]}–${g[j]}` : `${g[i]}`); i = j; }
    return `${parts.join(", ")} ${classes.length === 1 ? "клас" : "класи"}`;
  }
  // Вчитель у зведеному розкладі — прізвищем; коли однакових прізвищ кілька — з ініціалом («Дочинець Я.»), а як і він збігається — з обома
  function surnameFn() {
    const words = (n) => String(n || "").trim().split(/\s+/);
    const by = new Map();
    for (const t of P.teachers) { const w = words(t.name); if (!by.has(w[0])) by.set(w[0], []); by.get(w[0]).push(w); }
    const i1 = (w) => (w[1] || "").charAt(0);
    return (n) => {
      const w = words(n), same = by.get(w[0]) || [];
      if (same.length <= 1) return w[0];
      return w[1] && same.filter((x) => i1(x) === i1(w)).length <= 1 ? `${w[0]} ${i1(w)}.` : M.shortName(n);
    };
  }

  // Набори аркушів за вибором ланок: кожна ланка окремо або всі вибрані класи разом. [{ name, label, classes: [[клас, індекс]] }]
  function printSets(k) {
    const all = levelGroups(), groups = all.filter((g) => !k.levels.length || k.levels.includes(g.id));
    if (!groups.length) return [];
    if (k.split && groups.length > 1) return groups.map((g) => ({ name: g.name, classes: g.classes, label: classesLabel(g.classes) }));
    const whole = groups.length === all.length, classes = groups.flatMap((g) => g.classes);
    return [{ name: groups.length === 1 && !whole ? groups[0].name : "", classes, label: whole ? "" : classesLabel(classes), whole, mixed: groups.length > 1 }];
  }
  // вчителі, які мають уроки в цих класах (за навантаженням)
  function teachersOf(classes) {
    const ids = new Set(classes.map(([c]) => c.id)), out = new Set();
    for (const l of P.load) if (l.classes.some((c) => ids.has(c))) for (const t of l.teachers) out.add(t);
    return out;
  }
  // вчителі з уроками в розкладі, за абеткою
  const printTeachers = (TG) => P.teachers.filter((x) => TG.has(x.id)).sort((a, b) => a.name.localeCompare(b.name, "uk"));
  // скільки вийде аркушів (для плаката — плакатів)
  function countSheets(kind, k) {
    const sets = printSets(k);
    if (kind === "overview" || kind === "matrix") return sets.length;
    const list = kind === "teachers" ? printTeachers(M.teacherGrid(P, C, slots)) : null;
    return sets.reduce((n, set) => {
      const ids = list && teachersOf(set.classes);
      return n + Math.ceil((list ? list.filter((t) => ids.has(t.id)).length : set.classes.length) / k.perPage);
    }, 0);
  }

  function printDialog(kind) {
    const pr = P.settings.print;
    const school = pr.school || ($(".adm .brand span") || {}).textContent || "";
    const director = pr.director || signName(P.site.director);
    const groups = levelGroups(), k = pr.kinds[kind];
    const on = (id) => !k.levels.length || k.levels.includes(id);
    const byClass = kind === "teachers" || kind === "matrix"; // у вчителів клітинки розрізняють за паралеллю, а не за предметом
    const radio = (name, def) => { const x = $(`input[name="${name}"]:checked`, dlg); return x ? x.value : def; };
    // вибір у діалозі: ланки й аркуш (null — жодної ланки не вибрано)
    const picked = () => {
      const lv = $$(".prLevel", dlg).filter((x) => x.checked).map((x) => x.value);
      if (groups.length > 1 && !lv.length) return null;
      return {
        levels: lv.length < groups.length ? lv : [], split: $("#prSplit") ? $("#prSplit").checked : k.split,
        perPage: Number(radio("prPer", k.perPage)), paper: radio("prPaper", k.paper), orient: radio("prOrient", k.orient),
      };
    };
    const radios = (name, opts, cur) => opts.map(([v, t]) => `<label class="chk"><input type="radio" name="${name}" value="${v}" ${String(cur) === String(v) ? "checked" : ""}> ${t}</label>`).join("");
    openDialog(`Друк: ${PRINT_KIND[kind]}`, `${groups.length > 1 ? `<fieldset class="pick" style="margin-top:0"><legend>Які класи</legend>
        ${groups.map((g) => `<label class="chk"><input type="checkbox" class="prLevel" value="${g.id}" ${on(g.id) ? "checked" : ""}> ${esc(g.name)}: ${esc(classesLabel(g.classes))}</label>`).join("")}
        <label class="chk"><input type="checkbox" id="prSplit" ${k.split ? "checked" : ""}> Кожна ланка на окремих аркушах — для різних учительських</label></fieldset>` : ""}
      ${kind === "overview" ? `<fieldset class="pick"><legend>У клітинках, крім предмета</legend><div class="row">
        <label class="chk"><input type="checkbox" id="prTeacher" ${pr.teacher ? "checked" : ""}> вчитель</label>
        <label class="chk"><input type="checkbox" id="prRoom" ${pr.room ? "checked" : ""}> кабінет</label></div></fieldset>` : ""}
      <fieldset class="pick"><legend>Кольори</legend><div class="row">${radios("prColor", [["none", "без кольору"], ["days", "кольорові дні"], ["full", `кольорові дні й ${byClass ? "класи" : "предмети"}`]], pr.color)}</div>
        <p class="help" id="prColorNote" aria-live="polite" style="margin:0"></p></fieldset>
      <fieldset class="pick"><legend>Аркуш</legend>
        <div class="row"><span class="muted">Розмір:</span>${radios("prPaper", [["a4", "A4"], ["a3", "A3"]], k.paper)}</div>
        <div class="row"><span class="muted">Плакат, склеєний з аркушів A4:</span>${radios("prPaper", Object.entries(M.POSTERS).map(([id, x]) => [id, `≈${x.name}, ${count(x.sheets, "аркуш", "аркуші", "аркушів")}`]), k.paper)}</div>
        <div class="row"><span class="muted">Орієнтація:</span>${radios("prOrient", [["auto", "сама, як краще вміщується"], ["land", "альбомна"], ["port", "книжкова"]], k.orient)}</div>
        ${kind === "classes" || kind === "teachers" ? `<div class="row"><span class="muted">На аркуші:</span>${radios("prPer", [[1, kind === "classes" ? "один клас" : "один вчитель"], [2, "по 2"], [4, "по 4"]], k.perPage)}</div>` : ""}
        <p class="help" id="prNote" aria-live="polite" style="margin:4px 0 0"></p></fieldset>
      <label class="chk" style="margin-top:6px"><input type="checkbox" id="prApprove" ${pr.approve ? "checked" : ""}> Гриф «ЗАТВЕРДЖУЮ» на кожному аркуші</label>
      <div class="grid2" style="gap:10px;margin-top:6px">
        <label class="field"><span>Назва закладу (угорі сторінки)</span><input id="prSchool" value="${esc(school)}"></label>
        <label class="field"><span>Заголовок</span><input id="prTitle" value="${esc(pr.title || P.name)}"></label>
        <label class="field"><span>Посада</span><input id="prPosition" value="${esc(pr.position)}"></label>
        <label class="field"><span>Ім'я та ПРІЗВИЩЕ</span><input id="prDirector" value="${esc(director)}" placeholder="Яна СНЬОЗИК"></label>
      </div>
      <p class="help" style="margin-top:10px">Шрифт (і орієнтація, якщо вибрано «сама») підбирається так, щоб кожен аркуш уміщався на одну сторінку. Дату й підпис ставлять від руки. Налаштування запам'ятаються для цього розкладу.</p>`,
    [{ label: "Скасувати" }, { label: "Друкувати", cls: "primary", action: () => {
      const v = (id) => $(id).value.trim();
      if (!picked()) { toast("Виберіть, які класи друкувати"); return false; }
      const next = {
        approve: $("#prApprove").checked, school: v("#prSchool"), position: v("#prPosition") || "Директор", director: v("#prDirector"), title: v("#prTitle") === P.name ? "" : v("#prTitle"),
        teacher: $("#prTeacher") ? $("#prTeacher").checked : pr.teacher,
        room: $("#prRoom") ? $("#prRoom").checked : pr.room,
        color: radio("prColor", pr.color),
        // ланки, аркуш і скільки на аркуші — окремо для кожного виду друку
        kinds: Object.assign({}, pr.kinds, { [kind]: picked() }),
      };
      if (JSON.stringify(next) !== JSON.stringify(P.settings.print)) change(() => { P.settings.print = next; }, "tt");
      setTimeout(() => printOut(kind), 50);
    } }], (d) => {
      // скільки вийде аркушів, а для плаката — його розмір і як склеювати
      const note = () => {
        $("#prColorNote").textContent = {
          none: "Чорно-білий друк.",
          days: "Кожен день має свій колір, непарні уроки темніші за парні.",
          full: byClass ? "Дні кольорові, а клітинки мають колір паралелі: 5-А і 5-Б однакові, 6-А вже інша."
            : `Дні кольорові, а клітинки мають колір групи предметів: мова, математика, природничі тощо.${kind === "overview" ? " Угорі друкується пояснення кольорів." : ""}`,
        }[radio("prColor", pr.color)];
        const x = picked(), el = $("#prNote");
        if (!x) { el.textContent = ""; return; }
        const m = countSheets(kind, x), post = M.POSTERS[x.paper];
        if (!post) { el.textContent = `Аркушів ${x.paper === "a3" ? "A3" : "A4"}: ${m}.${x.paper === "a3" ? " Потрібен принтер, який друкує на A3. Якщо його немає, виберіть плакат, склеєний з аркушів A4." : ""}`; return; }
        const g = M.posterGrid(x.paper, x.orient);
        el.innerHTML = `<b>Плакат близько ${Math.round(g.W / 10)} × ${Math.round(g.H / 10)} см</b> з ${post.sheets} аркушів A4${m > 1 ? `; плакатів — ${m}, разом ${count(m * post.sheets, "аркуш", "аркуші", "аркушів")}` : ""}. Як склеїти: де є пунктир, відріжте поле разом із ним. Кожен наступний аркуш клейте на біле поле попереднього, краєм по тонкій лінії. На полях підписано, де який аркуш; на готовому плакаті підписів не видно. У вікні друку лишіть масштаб 100 %.`;
      };
      d.querySelector(".db").addEventListener("change", note);
      note();
    });
  }

  // Складає аркуші для друку: ланки окремо (або разом), гриф угорі кожного аркуша; далі fitSheets,
  // для плаката — tileSheets, і вікно друку браузера
  async function printOut(kind) {
    const L = lk();
    const G = cellsByClass();
    const D = C.D, Pn = C.P, S = C.S;
    const bells = P.site.bells || [];
    const pr = P.settings.print;
    const title = esc(pr.title || P.name);
    const k = pr.kinds[kind], sets = printSets(k);
    if (!sets.length) { toast("Немає класів для друку"); return; }
    // шапка аркуша: заклад і гриф «ЗАТВЕРДЖУЮ» (дата й підпис — від руки)
    const head = pr.approve || pr.school ? `<div class="ph"><div class="ph-school">${esc(pr.school || ($(".adm .brand span") || {}).textContent || "")}</div>${pr.approve ? `<div class="ph-approve"><b>ЗАТВЕРДЖУЮ</b><br>${esc(pr.position || "Директор")}<br>_______________ ${esc(pr.director || signName(P.site.director))}<br>«____» _______________ 20____ р.</div>` : ""}</div>` : "";
    const sheets = [];
    // max — найбільший шрифт, px; group — аркуші з однаковим шрифтом (розклади класів чи вчителів однакові на вигляд)
    // alt — інший варіант розмітки, який fitSheets теж приміряє (inl: вчитель у рядок із предметом)
    // name — як підписати частини плаката на полях
    const sheet = (cls, max, inner, { group, alt, name } = {}) => sheets.push(`<section class="pp ${cls}${pr.color === "none" ? "" : ` color c-${pr.color}`}" data-max="${max}"${group ? ` data-group="${group}"` : ""}${alt ? ` data-alt="${alt}"` : ""}${name ? ` data-name="${esc(name)}"` : ""}>${head}${inner}</section>`);
    const levelLine = (set, what, legend) => `<div class="subr"><div class="sub">${set.name ? `${esc(set.name)} · ` : ""}${what}</div>${legend || ""}</div>`;
    // Кольори. day — клас дня (d1…d6) для назв днів і смуг; cell — клітинка уроку: d, p — день і урок з нуля, ids — групи предметів (ukr, math…)
    // чи паралелі (g5…) по порядку; "" — без кольору («через тиждень» без уроку). Кожна має свою частину фону й смужки ліворуч:
    // поруч, коли текст у рядок («А / Б»), або одна під одною (down), коли й уроки в клітинці один під одним.
    const day = (d) => `d${d + 1}`;
    const cell = (d, p, ids, inner, { cls = "", bar = true, down = false } = {}) => {
      const own = [cls, pr.color === "days" ? `dd ${day(d)}${p % 2 ? "" : " o"}` : "", pr.color === "full" && ids.some(Boolean) ? "g" : ""].filter(Boolean).join(" ");
      if (pr.color !== "full" || !ids.some(Boolean)) return `<td${own ? ` class="${own}"` : ""}>${inner}</td>`;
      const n = ids.length, pc = (x) => `${+(x * 100 / n).toFixed(2)}%`, bg = (id, t) => `background:${id ? `var(--${id}${t})` : "#fff"}`;
      return `<td class="${own}" style="${bg(ids[0], "-t")}">${ids.slice(1).map((id, i) => `<i style="${down ? `left:0;top:${pc(i + 1)};width:100%;height:${pc(1)}` : `left:${pc(i + 1)};top:0;width:${pc(1)};height:100%`};${bg(id, "-t")}"></i>`).join("")}${bar ? ids.map((id, i) => (id ? `<i class="bar" style="top:${pc(i)};height:${pc(1)};${bg(id, "")}"></i>` : "")).join("") : ""}${inner}</td>`;
    };
    // групи предметів уроку: «Історія / Хр. етика» — дві, блок із кількох предметів — групи кожного
    const groupId = (id) => (M.subjectGroup((L.s.get(id) || {}).name) || {}).id || "";
    const unitGroups = (us) => uniq(us.flatMap((u) => { const v = unitView(u, L); return (v.alt ? [v.a, v.b] : [v.a]).flatMap((x) => (x ? x.act.groups.map((g) => groupId(g.subject)) : [""])); }));
    const gradeId = (name) => { const g = M.parseClassName(name).grade; return g >= 1 && g <= 12 ? `g${g}` : ""; };
    const legendOf = (used) => (pr.color === "full" ? `<div class="lg">${M.SUBJECT_GROUPS.filter((g) => used.has(g.id)).map((g) => `<span><i style="background:var(--${g.id}-t);border-color:var(--${g.id})"></i>${esc(g.name)}</span>`).join("")}</div>` : "");
    // кілька розкладів на аркуші: нова ланка — з нового аркуша
    const per = kind === "classes" || kind === "teachers" ? k.perPage : 1;
    const pages = (blocks, group) => { for (let i = 0; i < blocks.length; i += per) { const part = blocks.slice(i, i + per); sheet(`grid g${per}`, { 1: 20, 2: 15, 4: 12 }[per], `<div class="blks">${part.map((x) => x.html).join("")}</div>`, { group, name: part.map((x) => x.name).join(", ") }); } };
    const lessonTd = (p, full) => `<td class="n${p % 2 ? "" : " o"}">${p + 1}${bells[p] ? `<small>${esc(bells[p].from)}${full ? `–${esc(bells[p].to)}` : ""}</small>` : ""}</td>`;
    const weekTable = (rows) => `<div class="tw"><table><colgroup><col class="cn2">${"<col>".repeat(D)}</colgroup><thead><tr><th>Урок</th>${Array.from({ length: D }, (_, d) => `<th class="dh ${day(d)}">${DAYS[d]}</th>`).join("")}</tr></thead><tbody>${rows}</tbody></table></div>`;
    // кабінети коротко («каб. фізики»); «свій клас або вільний кабінет» не пишемо
    const roomsTxt = (arr) => uniq(String(arr.join ? arr.join("\n") : arr).split(/\n|,\s*/).filter((r) => r && !M.GENERIC_ROOM.test(r)).map(roomShort)).join(", ");
    const lines = (x) => { const r = roomsTxt(x.rooms); return `${x.teachers.length ? `<span class="t">${esc(x.teachers.map(M.shortName).join(", "))}</span>` : ""}${r ? `<span class="r">${esc(r)}</span>` : ""}`; };
    if (kind === "overview") {
      const sur = surnameFn();
      // предмети блоку (до трьох) замість його назви: «Нім. / Інф.»
      const subj = (x) => { const ids = uniq(x.act.groups.map((g) => g.subject)); return ids.length > 1 && ids.length <= 3 ? ids.map((id) => M.subjectShort(L.s.get(id))).join(" / ") : x.short; };
      const unit = (u) => {
        const v = unitView(u, L), parts = v.alt ? [v.a, v.b] : [v.a];
        const line = (f) => (parts.some((x) => x && f(x)) ? parts.map((x) => (x && f(x)) || "—").join(" / ") : "");
        const t = pr.teacher ? line((x) => x.teachers.map(sur).join(", ")) : "", r = pr.room ? line((x) => roomsTxt(x.rooms)) : "";
        return `<div class="u"><b>${esc(line(subj))}</b>${t ? `<span class="t">${esc(t)}</span>` : ""}${r ? `<span class="r">${esc(r)}</span>` : ""}</div>`;
      };
      for (const set of sets) {
        const cls = set.classes, used = new Set();
        let body = "";
        for (let d = 0; d < D; d++) {
          const ps = [];
          for (let p = 0; p < Pn; p++) if (cls.some(([, ci]) => G[ci * S + d * Pn + p].length)) ps.push(p);
          if (!ps.length) continue;
          body += `<tbody class="${day(d)}">${ps.map((p, k) => `<tr${k ? "" : ' class="d0"'}>${k ? "" : `<th class="day" rowspan="${ps.length}">${ps.length >= 4 ? DAYS[d] : DSH[d]}</th>`}${lessonTd(p)}${cls.map(([, ci]) => {
            const us = G[ci * S + d * Pn + p], ids = unitGroups(us);
            ids.forEach((x) => used.add(x));
            return cell(d, p, ids, us.map(unit).join(""));
          }).join("")}</tr>`).join("")}</tbody>`;
        }
        sheet("ov", 16, `<h2>${title}${set.label ? `: ${esc(set.label)}` : ""}</h2>${levelLine(set, "зведений розклад", legendOf(used))}
          <table><colgroup><col class="cday"><col class="cn">${"<col>".repeat(cls.length)}</colgroup><thead><tr><th></th><th>№</th>${cls.map(([c]) => `<th>${esc(c.name)}</th>`).join("")}</tr></thead>${body}</table>`, { alt: "inl", name: set.label });
      }
    } else if (kind === "classes") {
      const unit = (u) => { const v = unitView(u, L), one = (x) => (x ? `<b>${esc(x.name)}</b>${lines(x)}` : "<b>—</b>"); return `<div class="u">${v.alt ? `${one(v.a)}<span class="alt">через тиждень:</span>${one(v.b)}` : one(v.a)}</div>`; };
      for (const set of sets) pages(set.classes.map(([c, ci]) => {
        const maxL = Math.max(...dayLens(G, ci), 1);
        let rows = "";
        for (let p = 0; p < maxL; p++) rows += `<tr>${lessonTd(p, true)}${Array.from({ length: D }, (_, d) => cell(d, p, unitGroups(G[ci * S + d * Pn + p]), G[ci * S + d * Pn + p].map(unit).join(""), { down: true })).join("")}</tr>`;
        return { name: c.name, html: `<div class="blk"><h3>${esc(c.name)} клас</h3><div class="sub">${title}</div>${weekTable(rows)}</div>` };
      }), "cls");
    } else if (kind === "teachers") {
      const TG = M.teacherGrid(P, C, slots);
      const list = printTeachers(TG);
      for (const set of sets) {
        const ids = teachersOf(set.classes);
        pages(list.filter((t) => ids.has(t.id)).map((t) => {
          const cells = TG.get(t.id);
          let maxL = 1;
          for (let s = 0; s < S; s++) if (cells[s].length) maxL = Math.max(maxL, (s % Pn) + 1);
          let rows = "";
          for (let p = 0; p < maxL; p++) rows += `<tr>${lessonTd(p, true)}${Array.from({ length: D }, (_, d) => { const ids = []; return cell(d, p, ids, cells[d * Pn + p].map((e) => {
            const v = unitView(e.unit, L), pp = e.week === 1 ? v.b : v.a, rm = roomsTxt(teacherRoom(e, t.id, L));
            if (pp) for (const x of pp.classes.map(gradeId)) if (!ids.includes(x)) ids.push(x);
            return pp ? `<div class="u"><b>${esc(pp.classes.join("+"))}</b> ${esc(pp.name)}${e.week >= 0 ? ` <span class="wk">(${e.week + 1}-й тиж.)</span>` : ""}${rm ? `<span class="r">${esc(rm)}</span>` : ""}</div>` : "";
          }).join(""), { down: true }); }).join("")}</tr>`;
          return { name: M.shortName(t.name), html: `<div class="blk"><h3>${esc(t.name)}</h3><div class="sub">${title}${set.name && sets.length > 1 ? ` · ${esc(set.name)}` : ""}</div>${weekTable(rows)}</div>` };
        }), "tch");
      }
    } else if (kind === "matrix") {
      for (const set of sets) sheet("mx", 13, `<h2>${title}: вчителі${set.label ? ` · ${esc(set.label)}` : ""}</h2>${levelLine(set, "хто й коли має уроки")}${matrixPrintHTML(L, set.whole ? null : teachersOf(set.classes), { day, cell, gradeId })}`, { name: `вчителі${set.label ? ` ${set.label}` : ""}` });
    }
    if (!sheets.length) { toast("Нічого друкувати: у вибраних класах немає уроків"); return; }
    const root = $("#print"), post = M.POSTERS[k.paper];
    root.innerHTML = sheets.join("");
    root.classList.add("measure");
    if (document.fonts) { void root.offsetHeight; await document.fonts.ready; } // ширину тексту міряємо, коли шрифт уже завантажено
    const flow = fitSheets(root, k);
    root.classList.remove("measure");
    // дрібний шрифт (менше 8 px ≈ 6 pt): підказка, як зробити більший (з'являється, коли вікно друку закриють)
    const tiny = [...root.querySelectorAll(".pp:not(.flow)")].map((x) => parseFloat(x.style.getPropertyValue("--fs"))).filter((x) => x < 8);
    const bigger = [!post ? "плакат, склеєний з аркушів A4" : post.sheets < 8 ? "більший плакат" : "", kind === "overview" && (pr.teacher || pr.room) ? "без вчителів чи кабінетів у клітинках" : "", per > 1 ? "менше розкладів на аркуші" : "", sets[0].mixed ? "кожна ланка окремо" : ""].filter(Boolean);
    if (post) {
      if (flow) { root.innerHTML = ""; toast(`На плакат ≈${post.name} розклад не вміщується навіть дрібним шрифтом, тому друк не почато.${bigger.length ? ` Виберіть: ${bigger.join(" або ")}.` : ""}`, 9000); return; }
      tileSheets(root, k.paper);
    }
    setPrintPage(root, k.paper);
    try { window.print(); } catch (e) { toast("Друк недоступний у цьому вікні"); return; }
    if (flow) toast(`${count(flow, "аркуш не вмістився", "аркуші не вмістилися", "аркушів не вмістилися")} на одну сторінку навіть дрібним шрифтом і займе кілька сторінок.${bigger.length ? ` Щоб умістився, виберіть: ${bigger.join(" або ")}.` : ""}`, 9000);
    else if (tiny.length && bigger.length) toast(`Шрифт вийшов дрібний (${fmt(Math.min(...tiny) * 0.75)} pt). Щоб був більший, виберіть: ${bigger.join(" або ")}.`, 9000);
  }

  // Таблиця «Усі вчителі разом» для друку: рядок — вчитель, колонка — урок дня; ids — лише ці вчителі (null — усі)
  // day, cell, gradeId — кольори з printOut
  function matrixPrintHTML(L, ids, { day, cell, gradeId }) {
    const TG = M.teacherGrid(P, C, slots);
    const D = C.D, Pn = C.P;
    const list = P.teachers.filter((t) => TG.has(t.id) && (!ids || ids.has(t.id))).sort((a, b) => a.name.localeCompare(b.name, "uk"));
    let np = 1; // уроків у дні — до останнього, на якому хтось має урок
    for (const t of list) TG.get(t.id).forEach((x, s) => { if (x.length) np = Math.max(np, (s % Pn) + 1); });
    const repBy = new Map((rep ? rep.teachers : []).map((x) => [C.res[x.r].id, x]));
    let h = `<table class="mx"><colgroup><col class="cname">${"<col>".repeat(D * np)}<col class="csum"><col class="csum"></colgroup>
      <thead><tr><th rowspan="2">Вчитель</th>${Array.from({ length: D }, (_, d) => `<th colspan="${np}" class="dsep dh ${day(d)}">${DAYS[d]}</th>`).join("")}<th rowspan="2">Год</th><th rowspan="2">Вікна</th></tr>
      <tr>${Array.from({ length: D }, (_, d) => Array.from({ length: np }, (_, p) => `<th class="${p ? "" : "dsep "}dn ${day(d)}">${p + 1}</th>`).join("")).join("")}</tr></thead><tbody>`;
    for (const t of list) {
      const cells = TG.get(t.id), r = repBy.get(t.id);
      h += `<tr><th class="nm">${esc(M.shortName(t.name))}</th>`;
      for (let d = 0; d < D; d++) {
        let f = -1, l = -1;
        for (let p = 0; p < Pn; p++) if (cells[d * Pn + p].length) { if (f < 0) f = p; l = p; }
        for (let p = 0; p < np; p++) {
          const x = cells[d * Pn + p];
          const sep = p ? "" : "dsep", win = !x.length && f >= 0 && p > f && p < l;
          if (win || f < 0) { h += `<td class="${[sep, win ? "w" : "off"].filter(Boolean).join(" ")}"></td>`; continue; }
          const parts = x.map((e) => { const v = unitView(e.unit, L); return e.week === 1 ? v.b : v.a; });
          const txt = uniq(parts.map((pp) => (pp ? pp.classes.map(clsShort).join("+") : "?"))).join("/");
          h += cell(d, p, uniq(parts.flatMap((pp) => (pp ? pp.classes.map(gradeId) : []))), `<span>${esc(txt).replace(/[+/]/g, "$&<wbr>")}</span>`, { cls: sep, bar: false });
        }
      }
      h += `<td class="num">${r ? fmt(r.lessons) : ""}</td><td class="num">${r && r.windows > 0.01 ? fmt(r.windows) : ""}</td></tr>`;
    }
    return h + "</tbody></table>";
  }

  // Підбирає орієнтацію, розмітку й шрифт аркушів (.pp): найбільший шрифт, з яким аркуш уміщується на сторінку, а слова — у клітинки.
  // Аркуші з однаковим data-group (розклади класів чи вчителів) отримують однакові орієнтацію й шрифт.
  // Орієнтація «сама»: кожен аркуш (група) — як вміщується більшим шрифтом; браузер без іменованих сторінок CSS
  // отримує одну орієнтацію на весь друк. data-alt — ще один варіант розмітки (береться, якщо шрифт більший на 10 %).
  // Повертає, скільки аркушів не вмістилося навіть найдрібнішим шрифтом (вони займуть кілька сторінок).
  // Перед викликом root має клас measure (аркуші розкладено, але не видно).
  const namedPages = () => !!(window.CSS && CSS.supports && CSS.supports("page", "land"));
  function fitSheets(root, k) {
    const MIN = 6.5, SAFE = 0.985; // SAFE — запас: у друці текст може бути на волосину ширший, ніж на екрані
    const orients = k.orient === "land" || k.orient === "port" ? [k.orient] : ["land", "port"];
    const lay = { land: layoutOf(k.paper, "land"), port: layoutOf(k.paper, "port") };
    const setV = (sh, v) => {
      sh.classList.remove("land", "port", "inl");
      sh.classList.add(v.o);
      if (v.a) sh.classList.add(v.a);
      sh.style.setProperty("--pw", (lay[v.o].w * MM).toFixed(1) + "px");
      sh.style.setProperty("--ph", (lay[v.o].h * MM).toFixed(1) + "px");
      sh.style.setProperty("--k", lay[v.o].zoom.toFixed(3));
    };
    // найбільший шрифт до cap, з яким аркуш уміщується; 0 — не вміщується навіть найдрібнішим
    const best = (sh, cap) => {
      const at = (fs) => { sh.style.setProperty("--fs", fs + "px"); return sheetFits(sh); };
      let lo = MIN, hi = Math.min(cap, (Number(sh.dataset.max) || 14) * lay.land.zoom);
      if (at(hi)) return hi;
      if (!at(lo)) return 0;
      while (hi - lo > 0.25) { const mid = (lo + hi) / 2; if (at(mid)) lo = mid; else hi = mid; }
      return lo;
    };
    const groups = new Map();
    [...root.querySelectorAll(".pp")].forEach((sh, i) => { const g = sh.dataset.group || "#" + i; if (!groups.has(g)) groups.set(g, []); groups.get(g).push(sh); });
    // для кожної групи — усі варіанти (орієнтація × розмітка): спільний шрифт і скільки аркушів не вміщується
    const plans = [...groups.values()].map((list) => {
      const res = [];
      for (const o of orients) for (const a of ["", ...(list[0].dataset.alt ? [list[0].dataset.alt] : [])]) {
        let fs = Infinity, flow = 0;
        for (const sh of list) { setV(sh, { o, a }); const f = best(sh, fs); if (f) fs = Math.min(fs, f); else flow++; }
        fs = fs === Infinity ? 0 : fs;
        res.push({ o, a, fs, flow, score: fs / (a ? 1.1 : 1) });
      }
      return { list, res };
    });
    const better = (x, y) => (x.flow !== y.flow ? x.flow < y.flow : x.score > y.score + 0.01);
    const pick = (p, o) => p.res.filter((v) => !o || v.o === o).reduce((a, b) => (better(b, a) ? b : a));
    let one = null; // без іменованих сторінок — орієнтація, з якою найдрібніший шрифт усього друку найбільший
    if (!namedPages() && orients.length > 1) {
      one = orients.map((o) => { const vs = plans.map((p) => pick(p, o)); return { o, flow: vs.reduce((n, v) => n + v.flow, 0), score: Math.min(...vs.map((v) => v.score || Infinity)) }; })
        .reduce((a, b) => (better(b, a) ? b : a)).o;
    }
    let flow = 0;
    for (const p of plans) {
      const v = pick(p, one);
      for (const sh of p.list) {
        setV(sh, v);
        sh.classList.remove("flow");
        sh.style.setProperty("--fs", (v.fs ? Math.max(MIN, v.fs * SAFE) : 9).toFixed(2) + "px");
        if (!v.fs || !sheetFits(sh)) { sh.classList.add("flow"); sh.style.setProperty("--fs", Math.max(v.fs, 9) + "px"); flow++; }
        else fillSheet(sh);
      }
    }
    return flow;
  }
  // Унизу лишилося місце — рядки таблиці стають вищими (не більше ніж на 35 %), щоб вона заповнила аркуш
  function fillSheet(sh) {
    const tb = sh.querySelector(":scope > table");
    if (!tb) return;
    const h = tb.offsetHeight, room = sh.getBoundingClientRect().bottom - tb.getBoundingClientRect().top - 2;
    const to = Math.min(room, h * 1.35);
    if (to < h + 4) return;
    tb.style.height = to.toFixed(1) + "px";
    if (!sheetFits(sh)) tb.style.height = "";
  }
  // Плакат: малюнок кожного аркуша (.pp) ріжеться на аркуші A4 (.tile) за сіткою M.posterGrid. Підписи й лінії — лише на полях,
  // які відріжуть (зліва, зверху) або заклеють наступним аркушем (праворуч, унизу), тож на готовому плакаті їх не видно.
  function tileSheets(root, paper) {
    const { edge } = M.TILE, mm = (x) => `${+x.toFixed(2)}mm`;
    for (const sh of [...root.children]) {
      const g = M.posterGrid(paper, sh.classList.contains("port") ? "port" : "land"), [w, h] = g.sheet, n = g.cols * g.rows;
      const tiles = [];
      for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) {
        const no = r * g.cols + c + 1, me = `${sh.dataset.name ? esc(sh.dataset.name) + " · " : ""}<b>аркуш ${no} з ${n}</b>`;
        const el = document.createElement("section");
        el.className = `tile ${g.tile}`;
        el.style.width = mm(w); el.style.height = mm(h - 0.5);
        const mark = (cls, side, at) => `<i class="${cls}" style="${side}:${mm(at)}"></i>`;
        const text = (side, t) => `<span class="tl ${side}"><span>${me} — ${t}</span></span>`;
        el.innerHTML = `<div class="tv" style="left:${mm(edge)};top:${mm(edge)};width:${mm(g.view[0])};height:${mm(g.view[1])}"></div>`
          + (c ? mark("cut v", "left", edge - 0.3) + text("l", "відріжте це поле разом із пунктиром") : "")
          + (r ? mark("cut h", "top", edge - 0.3) + text("t", "відріжте це поле разом із пунктиром") : "")
          + (c < g.cols - 1 ? mark("glue v", "left", edge + g.step[0]) + text("r", `сюди клейте аркуш ${no + 1}, краєм по лінії`) : "")
          + (r < g.rows - 1 ? mark("glue h", "top", edge + g.step[1]) + text("b", `сюди клейте аркуш ${no + g.cols}, краєм по лінії`) : "");
        const im = sh.cloneNode(true);
        im.style.left = mm(-c * g.step[0]); im.style.top = mm(-r * g.step[1]);
        el.firstChild.appendChild(im);
        tiles.push(el);
      }
      sh.replaceWith(...tiles);
    }
  }
  // Розмір сторінок для друку: у Chrome і Edge кожен аркуш — своєї орієнтації (іменовані сторінки CSS); у частин плаката поля свої, тож поле сторінки 0
  function setPrintPage(root, paper) {
    let st = $("#printPage");
    if (!st) { st = document.createElement("style"); st.id = "printPage"; document.head.appendChild(st); }
    const post = !!M.POSTERS[paper], css = post ? "A4" : (PAPER[paper] || PAPER.a4).css, sel = post ? ".tile" : ".pp";
    const pg = (o) => `{ size: ${css} ${o === "land" ? "landscape" : "portrait"}; margin: ${post ? 0 : PRINT_MARGIN}mm; }`;
    const first = root.querySelector(sel), o1 = first && first.classList.contains("port") ? "port" : "land";
    st.textContent = `@media print { @page ${pg(o1)} @page land ${pg("land")} @page port ${pg("port")} #print ${sel}.land { page: land; } #print ${sel}.port { page: port; } }`;
  }
  function sheetFits(sh) {
    if (sh.scrollHeight > sh.clientHeight + 1) return false;
    for (const b of sh.querySelectorAll(".tw")) if (b.scrollHeight > b.clientHeight + 1) return false;
    for (const c of sh.querySelectorAll("td, thead th, th.nm")) if (c.scrollWidth > c.clientWidth + 1) return false;
    return true;
  }

  // ---------- події ----------
  $("#tabs").addEventListener("click", (e) => {
    const b = e.target.closest("[data-tab]");
    if (!b) return;
    goTab(b.dataset.tab);
  });
  $("#filemenu").addEventListener("click", (e) => fileMenu(e.currentTarget));
  $("#pname").addEventListener("click", () => P && projectsDialog());
  $("#undo").addEventListener("click", undo);
  $("#savevar").addEventListener("click", () => saveVariant(false));
  $("#redo").addEventListener("click", redo);
  $("#fileInput").addEventListener("change", async (e) => {
    const f = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (data && data.format === "kushnytsia-planner") { delete data.variant; openProject(data); toast(`Відкрито «${P.name}»`); }
      else if (data && Array.isArray(data.classes) && data.classes.length && data.classes[0].mon !== undefined) {
        const p = M.fromSite({ rozklad: data });
        p.name = f.name.replace(/\.json$/i, "");
        openProject(p); ui.tab = "load"; render();
        toast("Це файл розкладу сайту: з нього взято класи, предмети й години");
      } else toast("Це не файл планувальника");
    } catch (err) { toast("Не вдалося прочитати файл: " + err.message); }
  });

  main.addEventListener("click", (e) => {
    const cell = e.target.closest("td.cell");
    if (cell && ui.tab === "timetable") { if (Date.now() - dnd.ended > 150) clickCell(cell); return; }
    const a = e.target.closest("[data-act]");
    if (!a || a.tagName === "SELECT" || (a.tagName === "INPUT" && a.type !== "button")) return;
    const act = a.dataset.act;
    const tr = a.closest("tr");
    switch (act) {
      case "import-site": importSite(); break;
      case "cl-import": clubsImport(); break;
      case "next-year": nextYearDialog(); break;
      case "cl-empty": change(() => { P.clubs = K.normalize({}); }, "tt"); break;
      case "cl-add": clubsChange((D) => { D.items.push({ title: "Новий гурток", perWeek: 1, minutes: 45, sessions: [], show: true }); }); { const n = P.clubs.items.length - 1; const el = main.querySelector(`[data-fk="cl${n}t"]`); if (el) { el.focus(); el.select(); } } break;
      case "cl-del": { const ci = Number(tr.dataset.ci), c = P.clubs.items[ci]; if (c) clubsChange((D) => { D.items.splice(ci, 1); }, `Гурток «${c.title}» прибрано з планувальника`); break; }
      case "cl-sess": clubSessionDialog(Number(tr.dataset.ci), Number(a.dataset.si)); break;
      case "cl-sess-del": { const ci = Number(tr.dataset.ci), si = Number(a.dataset.si); clubsChange((D) => { D.items[ci].sessions.splice(si, 1); }); break; }
      case "cl-auto": {
        const tt = clubsTT(); if (!tt) break;
        const r = K.place(P.clubs, tt);
        if (!r.placed.length && !r.failed.length) { toast("Усім гурткам час уже вказано"); break; }
        change(() => { P.clubs = r.data; }, "tt");
        toast(`Розставлено занять: ${r.placed.length}${r.failed.length ? `. Не вистачило часу: ${r.failed.map((x) => `«${x.club}» (${x.got} з ${x.need})`).join(", ")}` : ""}`, 6000);
        break;
      }
      case "cl-publish": clubsPublish(); break;
      case "gp-add": clubsChange((D) => { D.gpd.push({ name: `ГПД ${D.gpd.length + 1}`, classes: [], teacher: "", days: [1, 2, 3, 4, 5], from: "", to: "16:00", place: "", show: true }); }); break;
      case "gp-del": { const gi = Number(tr.dataset.gi); clubsChange((D) => { D.gpd.splice(gi, 1); }, "Групу ГПД прибрано"); break; }
      case "open-file": $("#fileInput").click(); break;
      case "open-variants": variantsDialog(); break;
      case "new-empty": openProject(M.newProject("Новий розклад")); ui.tab = "classes"; render(); break;
      case "open-saved": { const raw = store.get(K_P(a.dataset.id)); if (raw) openProject(JSON.parse(raw), a.dataset.id); else toast("Розклад не знайдено"); break; }
      case "solve":
        if (!placedCount()) solve("new");
        else ask("Скласти заново?", "Програма розставить усі уроки з нуля, на місці лишаться тільки закріплені. Якщо теперішній розклад загалом підходить, натисніть натомість «Покращити».", "Скласти заново").then((ok) => ok && solve("new"));
        break;
      case "improve": solve("improve"); break;
      case "stop": stopSolve(false); toast("Зупиняю… буде збережено найкраще знайдене"); break;
      case "view": ui.view = a.dataset.view; sel = null; hints = null; render(); break;
      case "open-class": ui.view = "class"; ui.cls = a.dataset.id; sel = null; render(); break;
      case "open-teacher": ui.tab = "timetable"; ui.view = "teacher"; ui.teacher = a.dataset.id; sel = null; render(); break;
      case "goto-windows": { const el = $("#twList"); if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash"); setTimeout(() => el.classList.remove("flash"), 1700); } break; }
      case "lock": toggleLock(); break;
      case "lock-classes": lockClassesDialog(); break;
      case "unsel": sel = null; hints = null; render(); break;
      case "tab": goTab(a.dataset.tab); break;
      case "load-plan": ui.loadView = "plan"; goTab("load"); break;
      case "save": saveVariant(false); break;
      case "save-as": saveVariant(true); break;
      case "compare": compareDialog(null); break;
      case "publish": publishDialog(); break;
      case "print-overview": case "print-classes": case "print-teachers": case "print-matrix": printDialog(act.slice(6)); break;
      case "csv-classes": download(`${safeName(P.name)} — класи.csv`, M.toCSVClasses(P, C, slots), "text/csv"); break;
      case "csv-teachers": download(`${safeName(P.name)} — вчителі.csv`, M.toCSVTeachers(P, C, slots), "text/csv"); break;
      case "save-file": saveFile(); break;
      case "site-file": exportSiteDialog(); break;
      case "goto": {
        ui.tab = a.dataset.tab;
        if (a.dataset.tab === "load") ui.lf = { cls: a.dataset.cls || "", teacher: "", q: "", none: a.dataset.filter === "noteacher", auto: false };
        render(); break;
      }
      case "load-view": ui.loadView = a.dataset.v; render(); break;
      case "paste": pasteDialog(); break;
      case "suggest": { const n = change(() => M.suggestTeachers(P)); toast(n ? `Підказано вчителів у ${n} рядках (виділено жовтим)` : "Немає рядків, яким можна підказати вчителя за посадою"); break; }
      case "accept-auto": change(() => { P.load.forEach((l) => { l.auto = false; }); }, "tt"); toast("Підказки прийнято"); break;
      case "clear-auto": change(() => { P.load.forEach((l) => { if (l.auto) { l.teachers = []; l.auto = false; } }); }); break;
      case "add-row": {
        const cid = a.dataset.cls || ui.lf.cls || (P.classes.slice().sort(M.classSort)[0] || {}).id;
        if (!cid) { toast("Спершу додайте клас"); break; }
        const id = M.newId("l");
        change(() => { P.load.push({ id, classes: [cid], subject: "", teachers: [], hours: 1, block: "", double: false, rooms: [], pair: "", auto: false }); });
        const el = main.querySelector(`[data-fk="${id}:s"]`); if (el) { el.focus(); el.scrollIntoView({ block: "center" }); }
        break;
      }
      case "add-teacher": {
        const row = P.load.find((l) => l.id === tr.dataset.row);
        const wrap = a.closest(".tlist");
        const i = wrap.querySelectorAll("input").length;
        const inp = document.createElement("input");
        Object.assign(inp, { type: "text", className: "tch", placeholder: "вчитель другої групи" });
        inp.dataset.f = "teacher"; inp.dataset.i = String(Math.max(i, row ? row.teachers.length : 0)); inp.dataset.fk = `${tr.dataset.row}:t${inp.dataset.i}`;
        inp.setAttribute("list", "dl-teachers");
        wrap.insertBefore(inp, a);
        inp.focus();
        break;
      }
      case "del-row": change(() => { P.load = P.load.filter((l) => l.id !== tr.dataset.row); }); break;
      case "add-class": {
        const id = M.newId("c");
        change(() => { P.classes.push({ id, name: "Новий клас", maxDay: 0, start: 1, head: "" }); });
        const el = main.querySelector(`[data-fk="${id}:n"]`); if (el) { el.focus(); el.select(); }
        break;
      }
      case "del-class": {
        const id = tr.dataset.cls, c = P.classes.find((x) => x.id === id);
        const n = P.load.filter((l) => l.classes.includes(id)).length;
        ask("Видалити клас?", `${esc(c.name)}: разом з ним приберуться ${n} рядків навантаження (у рядках кількох класів клас просто зникне).`, "Видалити", "danger").then((ok) => ok && change(() => {
          P.classes = P.classes.filter((x) => x.id !== id);
          P.load = P.load.filter((l) => !(l.classes.length === 1 && l.classes[0] === id));
          P.load.forEach((l) => { l.classes = l.classes.filter((x) => x !== id); });
        }));
        break;
      }
      case "next-year": nextYearDialog(); break;
      case "profile-block": profileDialog(); break;
      case "add-teacher-row": {
        const id = M.newId("t");
        ui.onlyLoaded = false;
        change(() => { P.teachers.push({ id, name: "Новий вчитель", role: "", method: "auto", maxDay: 0, avail: {} }); });
        const el = main.querySelector(`[data-fk="${id}:n"]`); if (el) { el.focus(); el.select(); }
        break;
      }
      case "del-teacher": {
        const id = tr.dataset.t, t = P.teachers.find((x) => x.id === id);
        const n = P.load.filter((l) => l.teachers.includes(id)).length;
        ask("Видалити вчителя?", `${esc(t.name)}${n ? `: у ${n} рядках навантаження поле «Вчитель» стане порожнім` : ""}.`, "Видалити", "danger").then((ok) => ok && change(() => {
          P.teachers = P.teachers.filter((x) => x.id !== id);
          P.load.forEach((l) => { l.teachers = l.teachers.filter((x) => x !== id); });
        }));
        break;
      }
      case "avail": availDialog(tr.dataset.t); break;
      case "booked": bookedDialog(tr.dataset.sub); break;
      case "add-subject": {
        const id = M.newId("s");
        change(() => { P.subjects.push({ id, name: "Новий предмет", short: "", hard: false, room: "" }); });
        const el = main.querySelector(`[data-fk="${id}:n"]`); if (el) { el.focus(); el.select(); }
        break;
      }
      case "del-subject": {
        const id = tr.dataset.sub, n = P.load.filter((l) => l.subject === id).length;
        if (n) { toast(`Предмет є в ${n} рядках навантаження — спершу змініть їх`); break; }
        change(() => { P.subjects = P.subjects.filter((x) => x.id !== id); });
        break;
      }
      case "add-room": change(() => { P.rooms.push({ id: M.newId("r"), name: "Новий кабінет", cap: 1 }); }); break;
      case "del-room": {
        const id = tr.dataset.room;
        change(() => { P.rooms = P.rooms.filter((x) => x.id !== id); P.subjects.forEach((s) => { if (s.room === id) s.room = ""; }); P.load.forEach((l) => { l.rooms = l.rooms.filter((x) => x !== id); }); });
        break;
      }
      case "add-bell": change(() => { const b = P.site.bells; const last = b[b.length - 1]; b.push({ from: last ? last.to : "08:00", to: "" }); }, "tt"); break;
      case "del-bell": change(() => { P.site.bells.splice(Number(tr.dataset.bell), 1); }, "tt"); break;
      default: break;
    }
  });

  main.addEventListener("toggle", (e) => { const k = e.target.dataset && e.target.dataset.help; if (k) { ui.help[k] = e.target.open; saveUi(); } }, true);

  main.addEventListener("change", (e) => {
    const t = e.target;
    const act = t.dataset.act;
    if (act === "time") { ui.time = Number(t.value) || 30; saveUi(); return; }
    if (act === "pick-class") { ui.cls = t.value; sel = null; render(); return; }
    if (act === "pick-teacher") { ui.teacher = t.value; sel = null; render(); return; }
    if (act === "lf") { const k = t.dataset.k; ui.lf[k] = t.type === "checkbox" ? t.checked : t.value; render(); return; }
    if (act === "only-loaded") { ui.onlyLoaded = t.checked; render(); return; }
    if (act === "plan-par") { ui.planPar = t.checked; saveUi(); return; }
    if (act === "plan-add") {
      const v = t.value.trim();
      if (!v) return;
      let sid = "";
      change(() => { sid = M.addSubject(P, v).id; }, "tt");
      if (!planExtra.includes(sid)) planExtra.push(sid);
      render();
      const el = main.querySelector(`[data-ps="${sid}"]`);
      if (el) el.focus();
      return;
    }
    if (t.dataset.pc) { planEdit(t); return; }
    if (act === "cl-site") { clubsChange((D) => { D.inSchedule = t.checked; }, t.checked ? "Блок з'явиться на сайті після «Опублікувати гуртки»" : "Блок зникне з сайту після «Опублікувати гуртки»"); return; }
    if (t.dataset.cl) {
      const ci = Number(t.closest("tr").dataset.ci), f = t.dataset.cl, v = t.value.trim();
      clubsChange((D) => { const c = D.items[ci]; if (!c) return; if (f === "perWeek" || f === "minutes") c[f] = Number(v) || 0; else if (f === "title") { if (v) c.title = v; } else c[f] = v; });
      return;
    }
    if (t.dataset.gp || t.dataset.gpc != null || t.dataset.gpd != null) {
      const gi = Number(t.closest("tr").dataset.gi);
      clubsChange((D) => {
        const g = D.gpd[gi]; if (!g) return;
        if (t.dataset.gp) g[t.dataset.gp] = t.value.trim();
        else if (t.dataset.gpc != null) { const n = t.dataset.gpc; g.classes = t.checked ? g.classes.concat([n]) : g.classes.filter((x) => K.normCls(x) !== K.normCls(n)); const order = P.classes.map((c) => K.normCls(c.name)); g.classes.sort((x, y) => order.indexOf(K.normCls(x)) - order.indexOf(K.normCls(y))); if (/^ГПД( \d+| \(.*\))?$/.test(g.name) || !g.name) g.name = g.classes.length ? `ГПД (${g.classes.join(", ")})` : g.name; }
        else { const dd = Number(t.dataset.gpd); g.days = t.checked ? g.days.concat([dd]) : g.days.filter((x) => x !== dd); if (!g.days.length) g.days = [dd]; }
      });
      return;
    }
    if (t.dataset.f) { onLoadChange(t); return; }
    const tr = t.closest("tr");
    if (t.dataset.cf) {
      const c = P.classes.find((x) => x.id === tr.dataset.cls);
      const f = t.dataset.cf, v = t.value.trim();
      if (f === "name") {
        if (!v) { render(); return; }
        const n = M.normClassName(v);
        if (P.classes.some((x) => x !== c && x.name.toLowerCase() === n.toLowerCase())) { toast(`Клас ${n} уже є`); render(); return; }
        change(() => { c.name = n; });
      } else if (f === "maxDay") change(() => { c.maxDay = Math.max(0, Math.min(P.settings.periods, Number(v) || 0)); });
      else if (f === "start") change(() => { c.start = Math.max(1, Math.min(P.settings.periods, Number(v) || 1)); });
      else if (f === "head") change(() => { c.head = v; }, "tt");
      return;
    }
    if (t.dataset.tf) {
      const tt = P.teachers.find((x) => x.id === tr.dataset.t);
      const f = t.dataset.tf, v = t.value.trim();
      if (f === "name") { if (v) change(() => { tt.name = v.replace(/\s+/g, " "); }); else render(); }
      else if (f === "method") change(() => { tt.method = v; });
      else if (f === "maxDay") change(() => { tt.maxDay = Math.max(0, Number(v) || 0); });
      return;
    }
    if (t.dataset.sf) {
      const s = P.subjects.find((x) => x.id === tr.dataset.sub);
      const f = t.dataset.sf;
      if (f === "name") { const v = t.value.trim(); if (v) change(() => { s.name = v; }); else render(); }
      else if (f === "short") change(() => { s.short = t.value.trim(); }, "tt");
      else if (f === "hard") change(() => { s.hard = t.checked; });
      else if (f === "room") change(() => { s.room = t.value; });
      return;
    }
    if (t.dataset.rf) {
      const r = P.rooms.find((x) => x.id === tr.dataset.room);
      if (t.dataset.rf === "name") { const v = t.value.trim(); if (v) change(() => { r.name = v; }); else render(); }
      else if (t.dataset.rf === "owner") change(() => { r.owner = t.value; }, "tt");
      else change(() => { r.cap = Math.max(1, Number(t.value) || 1); });
      return;
    }
    if (t.dataset.set) {
      const k = t.dataset.set;
      change(() => {
        if (k === "method") P.settings.method = t.checked;
        else P.settings[k] = Number(t.value) || P.settings[k];
        if (k === "periods") P.settings.periods = Math.max(4, Math.min(12, P.settings.periods));
      });
      return;
    }
    if (t.dataset.w) { change(() => { P.settings.weights[t.dataset.w] = Number(t.value); }); return; }
    if (t.dataset.bf) { const b = P.site.bells[Number(tr.dataset.bell)]; change(() => { b[t.dataset.bf] = t.value.trim(); }, "tt"); return; }
    if (t.dataset.site) { change(() => { P.site.firstVariant = Number(t.value) === 2 ? 2 : 1; }, "tt"); return; }
  });

  // пошук у навантаженні — одразу під час введення
  let qTimer = 0;
  main.addEventListener("input", (e) => {
    const t = e.target;
    if (t.dataset.act === "lf" && t.dataset.k === "q") { clearTimeout(qTimer); qTimer = setTimeout(() => { ui.lf.q = t.value; render(); }, 250); }
  });

  document.addEventListener("keydown", (e) => {
    const inField = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target || {}).tagName || "");
    // e.code — фізична клавіша: працює й в українській розкладці (Ctrl+Я, Ctrl+І)
    const k = (e.code || "").replace(/^Key/, "").toLowerCase() || e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && k === "s") { e.preventDefault(); if (VS && P && !dlg.open) saveVariant(false); }
    else if ((e.ctrlKey || e.metaKey) && !inField && k === "z") { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
    else if ((e.ctrlKey || e.metaKey) && !inField && k === "y") { e.preventDefault(); redo(); }
    else if (e.key === "Escape") { if (!menuEl.hidden) closeMenu(); else if (sel) { sel = null; hints = null; render(); } }
    else if (!inField && sel && (e.key === "l" || e.key === "д")) toggleLock();
  });
  window.addEventListener("beforeunload", () => { if (job) stopSolve(true); });

  // ---------- запуск ----------
  const cur = store.get(K_CUR);
  const raw = cur && store.get(K_P(cur));
  if (raw) { try { P = M.normalize(JSON.parse(raw)); curId = cur; setStatus("Відкрито з браузера"); } catch (e) { P = null; } }
  render();
  window.PlannerApp = { get project() { return P; }, get slots() { return slots; }, solve, openProject, render, ui };
})();
