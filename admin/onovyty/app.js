/*
 * Сторінка «Що оновити на сайті» (/admin/onovyty/): показує список, який складає onovyty.js.
 * Файли читаються з гілки сайту через GitHub API, тож щойно збережене в адмін-панелі вже враховано (сам сайт оновлюється за 1–2 хвилини).
 * Що сховали чи позначили «Готово» — у data/onovyty.json, спільне для всіх адміністраторів.
 */
(() => {
  "use strict";
  const O = window.Onovyty, GH = window.PlannerGH;
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const VS = window.PlannerVariants.create({ repo: GH.repo, branch: GH.branch, token: GH.token, login: GH.login });
  const main = $("#main"), dlg = $("#dlg"), menuEl = $("#menu"), statusEl = $("#status");
  const HELP = {
    need: "Документи вимагає ст. 30 Закону «Про освіту», решту помилок бачать відвідувачі. Назву без файла сайт не показує.",
    soon: "Час ще є, але вже варто готувати.",
    look: "Цього програма перевірити не може. Гляньте самі й натисніть «Готово».",
    add: "Необов'язкове, але сайт стане кориснішим.",
  };
  let D = null, S = null, list = [], who = "", at = 0, busy = false;

  // ---------- сповіщення, діалог, меню ----------
  let timer = 0;
  function toast(t, ms) {
    const el = $("#toast");
    el.textContent = t;
    el.classList.add("on");
    clearTimeout(timer);
    timer = setTimeout(() => el.classList.remove("on"), ms || 3500);
  }
  // ok — що зробити після кнопки label; поки триває, діалог заблоковано, помилка лишається в ньому
  function dialog(title, body, label, ok) {
    let wait = false;
    dlg.innerHTML = `<div class="dh"><h3>${esc(title)}</h3><button class="x" data-close type="button" aria-label="Закрити">×</button></div>
      <div class="db">${body}<p class="small" id="msg" role="status"></p></div>
      <div class="df"><button type="button" class="btn" data-close>Закрити</button><button type="button" class="btn primary" data-ok>${esc(label)}</button></div>`;
    dlg.oncancel = (e) => { if (wait) e.preventDefault(); };
    dlg.onclick = async (e) => {
      if (wait) return;
      if (e.target.closest("[data-close]")) { dlg.close(); return; }
      if (!e.target.closest("[data-ok]")) return;
      const msg = $("#msg", dlg), btns = dlg.querySelectorAll("button");
      wait = true;
      btns.forEach((b) => { b.disabled = true; });
      try { await ok(msg); wait = false; dlg.close(); }
      catch (err) { wait = false; btns.forEach((b) => { b.disabled = false; }); msg.className = "small err-text"; msg.textContent = text(err); }
    };
    if (!dlg.open) dlg.showModal();
  }
  let from = null, top = 0; // кнопка, яка відкрила меню (після Esc фокус повертається на неї), і де тоді була сторінка
  function openMenu(anchor, items) {
    from = anchor;
    top = window.scrollY;
    menuEl.innerHTML = items.map((it, i) => `<button type="button" role="menuitem" data-mi="${i}">${esc(it[0])}</button>`).join("");
    menuEl.hidden = false;
    const r = anchor.getBoundingClientRect();
    menuEl.style.left = Math.max(8, Math.min(window.innerWidth - menuEl.offsetWidth - 8, r.right - menuEl.offsetWidth)) + "px";
    menuEl.style.top = Math.max(8, Math.min(window.innerHeight - menuEl.offsetHeight - 8, r.bottom + 6)) + "px";
    menuEl.onclick = (e) => { const b = e.target.closest("[data-mi]"); if (b) { closeMenu(); items[+b.dataset.mi][1](); } };
    $("button", menuEl).focus({ preventScroll: true });
  }
  const closeMenu = () => { menuEl.hidden = true; };
  document.addEventListener("click", (e) => { if (!menuEl.hidden && !menuEl.contains(e.target) && !e.target.closest("[aria-haspopup]")) closeMenu(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !menuEl.hidden) { closeMenu(); from.focus(); } });
  window.addEventListener("scroll", () => { if (Math.abs(window.scrollY - top) > 40) closeMenu(); }, { passive: true });
  function text(e) { if (e && e.code) console.warn(e.message); else console.error(e); return (e && e.message) || String(e); }
  async function copy(t, done) {
    try { await navigator.clipboard.writeText(t); toast(done || "Скопійовано"); return true; }
    catch (e) { toast("Не вдалося скопіювати. Виділіть текст і натисніть Ctrl+C.", 5000); return false; }
  }

  // ---------- читання й запис ----------
  async function read(f) {
    try { return await VS.siteJson(f); }
    catch (e) { if (e instanceof SyntaxError) throw Object.assign(new Error(`Файл ${f} пошкоджено. Відкрийте його розділ в адмін-панелі й збережіть ще раз.`), { code: "broken" }); throw e; }
  }
  async function load() {
    if (busy) return;
    busy = true;
    $("#again").disabled = true;
    statusEl.textContent = "Перевіряю…";
    try {
      const got = await Promise.all([...O.FILES, O.STATE].map(read));
      D = {};
      O.FILES.forEach((f, i) => { D[f.replace(/\.json$/, "")] = got[i].json; });
      S = got[O.FILES.length].json;
      at = Date.now();
      show();
    } catch (e) {
      const m = text(e);
      statusEl.textContent = at ? "Не вдалося перевірити" : "";
      if (at) toast(m, 6000);
      else main.innerHTML = `<section class="panel gate"><h2>Не вдалося перевірити сайт</h2><p class="help">${esc(m)}</p><div class="row"><button class="btn primary" type="button" data-act="again">Спробувати ще раз</button><a class="btn" href="../" target="_blank" rel="noopener">Адмін-панель</a></div></section>`;
    } finally { busy = false; $("#again").disabled = false; }
  }
  // читає свіжі файли, змінює і записує по одному; якщо хтось саме зберіг свою версію, усе повторюється
  async function write(files, change, message) {
    for (let attempt = 0; ; attempt++) {
      const got = await Promise.all(files.map(read)), out = change(Object.fromEntries(files.map((f, i) => [f, got[i].json])));
      try {
        for (let i = 0; i < files.length; i++) {
          const f = files[i];
          if (out[f] && JSON.stringify(out[f]) !== JSON.stringify(got[i].json)) await VS.putSiteJson(f, out[f], got[i].sha, message);
          if (f === O.STATE) S = out[f]; else D[f.replace(/\.json$/, "")] = out[f] || got[i].json;
        }
        return;
      } catch (e) { if (e.code !== "conflict" || attempt >= 2) throw e; }
    }
  }
  async function setState(x, until, message, done) {
    if (busy) return;
    busy = true;
    statusEl.textContent = "Зберігаю…";
    try { await write([O.STATE], (F) => ({ [O.STATE]: O.remember(F[O.STATE], x.id, until, { today: O.todayKyiv(), by: GH.login() }) }), `Що оновити: ${message}`); toast(done); }
    catch (e) { toast(text(e), 6000); }
    finally { busy = false; show(); }
  }

  // ---------- вигляд ----------
  function show() {
    const today = O.todayKyiv(), P = O.split(O.check(D, { today }), S, today);
    list = P.shown.concat(P.hidden);
    const n = O.count(P.shown);
    if (window.AdmBadge) window.AdmBadge(n);
    statusEl.textContent = `Перевірено о ${new Date(at).toLocaleTimeString("uk-UA", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Kyiv" })}`;
    const mine = (l) => (who ? l.filter((x) => (x.who || "adm") === who) : l), urgent = (w) => P.shown.filter((x) => x.level === "need" && (!w || (x.who || "adm") === w)).length;
    const pill = (w, name) => `<button type="button" data-act="who" data-who="${w}" aria-pressed="${who === w}">${esc(name)}<b>${urgent(w)}</b></button>`;
    const part = (level) => {
      const l = mine(P.shown).filter((x) => x.level === level);
      if (!l.length) return level === "need" ? `<section class="panel"><div class="done"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/><path d="m7.5 12.5 3 3 6-7"/></svg><p>${who ? "Тут усе обов'язкове вже на місці." : "Усе обов'язкове на місці."}</p></div></section>` : "";
      return `<section class="panel ${level}"><h2>${O.LEVELS[level]}<span class="cnt">${l.length}</span></h2><p class="help">${HELP[level]}</p><ul class="its">${l.map(row).join("")}</ul></section>`;
    };
    const fold = (key, title, l, line, help) => (l.length ? `<details class="panel ${key}"${opened.has(key) ? " open" : ""} data-fold="${key}"><summary><h2>${title}<span class="cnt">${l.length}</span></h2></summary>${help ? `<p class="help">${help}</p>` : ""}<ul class="its">${l.map(line).join("")}</ul></details>` : "");
    main.innerHTML = `<p class="lead">Документи, які закон вимагає мати на сайті, і розділи, що застаріли або порожні. Виправлене зникає звідси саме.</p>
      <div class="who" role="group" aria-label="Хто готує">${pill("", "Усі")}${Object.keys(O.WHO).map((w) => pill(w, O.WHO[w])).join("")}</div>
      ${["need", "soon", "look"].map(part).join("")}
      ${fold("add", O.LEVELS.add, mine(P.shown).filter((x) => x.level === "add"), row, HELP.add)}${fold("compact", "Приховано", mine(P.hidden), hiddenRow)}${fold("compact good", O.LEVELS.ok, mine(P.shown).filter((x) => x.level === "ok"), (x) => `<li class="it"><i></i><div class="tx"><b>${esc(x.title)}</b> <span class="muted">${esc(x.text)}</span></div></li>`)}`;
  }
  const opened = new Set(window.matchMedia("(max-width: 760px)").matches ? [] : ["add"]); // розгорнуті розділи; на телефоні необов'язкове згорнуте
  const place = (x) => O.PLACES[x.place][0] + (x.where ? ` → ${x.where}` : "");
  const open = (x, cls) => `<a class="btn small ${cls || ""}" href="../#/collections/${O.PLACES[x.place][1]}" target="_blank" rel="noopener" title="Відкрити в адмін-панелі: ${esc(O.PLACES[x.place][0])}">Відкрити</a>`;
  function row(x) {
    const act = (a, label, cls) => `<button class="btn small ${cls || ""}" type="button" data-act="${a}">${esc(label)}</button>`;
    const own = `${x.fix ? act("fix", x.fix.label) : ""}${x.copy ? act("copy", "Скопіювати свіжі числа") : ""}${x.level === "look" ? act("done", "Готово") : ""}`;
    return `<li class="it" data-id="${esc(x.id)}"><i></i><div class="tx"><b>${esc(x.title)}</b>${x.when ? ` <span class="tag">${esc(x.when)}</span>` : ""}
      <p>${esc(x.text)}${x.note ? ` ${esc(x.note)}` : ""}${x.law ? ` <span class="muted">${esc(x.law)}.</span>` : ""}</p>${own ? `<div class="own">${own}</div>` : ""}</div>
      <div class="mt">${esc(O.WHO[x.who || "adm"])}<span>${esc(place(x))}</span></div>
      <div class="bt">${open(x)}
      <button class="btn small icon ghost" type="button" data-act="more" aria-haspopup="menu" aria-label="Нагадати пізніше чи сховати: ${esc(x.title)}" title="Нагадати пізніше чи сховати">⋯</button></div></li>`;
  }
  const hiddenRow = (x) => `<li class="it" data-id="${esc(x.id)}"><i></i><div class="tx"><b>${esc(x.title)}</b> <span class="muted">${x.state.until ? `до ${esc(O.dmy(x.state.until))}` : "не нагадувати"}${x.state.by ? `, ${esc(x.state.by)}` : ""}</span></div>
      <div class="bt"><button class="btn small" type="button" data-act="back">Показувати</button></div></li>`;

  // ---------- дії ----------
  function fixDialog(x) {
    const f = x.fix;
    dialog(x.title, `<p>${esc(f.ask)}</p>${f.value !== undefined ? `<textarea id="val" rows="6" aria-label="Текст">${esc(f.value)}</textarea>` : ""}`, f.label.replace(/…$/, "").replace(/ \d+ з \d+$/, ""), async (msg) => {
      const v = $("#val", dlg) ? $("#val", dlg).value.trim() : undefined;
      if (v === "") throw Object.assign(new Error("Впишіть текст."), { code: "empty" });
      msg.className = "small muted";
      msg.textContent = "Записую на сайт…";
      await write(f.files, (F) => f.apply(F, v), f.message);
      show();
      toast("Готово. Сайт оновиться за 1–2 хвилини.", 5000);
    });
  }
  function listDialog() {
    const l = list.filter((x) => !x.state && (!who || (x.who || "adm") === who)), t = O.asText(l, O.todayKyiv());
    dialog("Список для колег", `<p>Хто що зазвичай готує. Скопіюйте й надішліть${who ? "" : ", за потреби розділивши"}.</p><textarea id="val" rows="14" aria-label="Список">${esc(t)}</textarea>`, "Скопіювати", async () => {
      const el = $("#val", dlg);
      if (!(await copy(el.value))) { el.focus(); el.select(); throw Object.assign(new Error("Виділіть текст і натисніть Ctrl+C."), { code: "copy" }); }
    });
  }
  const later = (n) => { const d = O.todayKyiv().split("-").map(Number); return new Date(Date.UTC(d[0], d[1] - 1 + n, Math.min(d[2], 28))).toISOString().slice(0, 10); };
  main.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]");
    if (!b) return;
    const li = b.closest("[data-id]"), x = li && list.find((y) => y.id === li.dataset.id);
    switch (b.dataset.act) {
      case "again": load(); break;
      case "who": who = b.dataset.who; show(); $(`[data-who="${who}"]`).focus(); break;
      case "fix": fixDialog(x); break;
      case "copy": copy(x.copy, "Скопійовано. Вставте в текст сторінки замість старих чисел."); break;
      case "done": setState(x, x.next, `«${x.title}» перевірено`, `Нагадаю ${O.dmy(x.next)}.`); break;
      case "back": setState(x, null, `«${x.title}» знову в списку`, "Знову в списку."); break;
      case "more": openMenu(b, [
        ...[[1, "Нагадати за місяць"], [3, "Нагадати за 3 місяці"]].map(([n, label]) => [label, () => setState(x, later(n), `«${x.title}» відкладено`, `Нагадаю ${O.dmy(later(n))}.`)]),
        ["Не стосується ліцею", () => setState(x, "", `«${x.title}» не стосується ліцею`, "Сховано. Повернути можна в розділі «Приховано».")],
      ]); break;
    }
  });
  main.addEventListener("toggle", (e) => { const k = e.target.dataset && e.target.dataset.fold; if (k) { if (e.target.open) opened.add(k); else opened.delete(k); } }, true);
  $("#again").addEventListener("click", load);
  $("#copy").addEventListener("click", () => { if (D) listDialog(); });
  // повернулися з адмін-панелі — перевіряємо знову
  document.addEventListener("visibilitychange", () => { if (!document.hidden && at && Date.now() - at > 15000 && !dlg.open && menuEl.hidden) load(); });
  load();
})();
