/*
 * Вкладка «Листи» сторінки «Секретар»: що надійшло, що на контролі, проєкти відповідей і журнали листів.
 * Правила, тексти й строки — SekretarLysty (lysty.js). Журнал, вікна, меню й друк — ті самі, що в наказів і довідок: їх передає app.js.
 * Лист, який складають тут, відкривається в app.js, як і наказ; записи про те, що надійшло, й готові листи — у вікні form().
 *
 * SekretarLystyUI.create(A) → { view, book, input(поле), change(поле), settings, ACT }
 */
(function () {
  "use strict";
  function create(A) {
    const M = window.Sekretar, V = M.V, L = window.SekretarLysty, { ui, main, dlg, $, $$, esc, opt, St } = A;
    const at = (id) => A.J.letters.find((r) => r.id === id), year = () => Number(A.C.today.slice(0, 4)), num = (r) => `№ ${M.index(r)}`;
    const tone = (left) => (left < 0 ? "red" : left <= L.SOON ? "" : "blue"), dueTag = (due) => { const k = L.left(due, A.C.today); return `<span class="tag ${tone(k)}">до ${M.dmy(due).slice(0, 5)} · ${L.leftText(k)}</span>`; };

    // ---------- вкладка ----------
    function view() {
      ui.ly = ui.ly || year();
      main.innerHTML = `<div class="page">${A.tabs()}${startHTML()}${saidHTML()}
        <section class="panel"><div class="sechead"><h2>Новий документ</h2><button type="button" class="btn ghost" data-a="letterReady" title="Лист уже складено деінде: записати лише номер, дату, кому й про що">Записати готовий лист</button></div>
          <div class="tpls"><div class="tplg"><div class="tplh"><b>Надійшло</b><small>записати в журнал</small></div><div class="tplb">${Object.entries(L.KINDS).map(([k, x]) => `<button type="button" class="btn${k === "in" ? " primary" : ""}" data-a="letterIn" data-k="${k}">${x.name}</button>`).join("")}</div></div>
          <div class="tplg"><div class="tplh"><b>Написати</b><small>текст, номер, друк</small></div><div class="tplb">${L.LETTERS.map((t) => `<button type="button" class="btn" data-a="letterNew" data-k="${t.id}" title="${esc(t.hint)}"${asked(t.id).length ? ' aria-haspopup="menu"' : ""}>${t.name}</button>`).join("")}</div></div></div></section>
        ${controlHTML()}
        ${A.draftsHTML("letter")}
        <section class="panel" id="lbook"></section></div>`;
      book();
    }
    function startHTML() {
      if (A.J.letters.length) return "";
      return `<section class="panel startp"><h2>Перш ніж почати</h2><ol class="steps3">
        <li><div><b>Справи.</b> У номері листа стоїть індекс справи: № 89/02-04. ${M.nom(A.J, year()) ? "Сторінка бере його з номенклатури справ." : "Складіть номенклатуру справ, і сторінка підставлятиме індекс сама, або впишіть лише справи для листів."}</div>${M.nom(A.J, year()) ? "" : `<div class="row"><button type="button" class="btn" data-go="#spravy">Номенклатура</button><button type="button" class="btn ghost" data-a="letterSet">Вписати справи</button></div>`}</li>
        <li><div><b>Електронна пошта.</b> Скани, що надійшли без електронного підпису, йдуть в окремий журнал, у номері — літера «е»: так велить Інструкція з діловодства № 676. Якщо у вас один журнал на все, змініть це.</div><div class="row"><button type="button" class="btn" data-a="letterSet">Змінити</button></div></li>
        <li><div><b>Перший лист.</b> Натисніть «Лист» і вставте його текст: номер, дату, від кого, про що й строк сторінка знайде сама. Далі вона нагадуватиме, коли відповісти.</div></li></ol></section>`;
    }
    // щойно записали те, що надійшло
    function saidHTML() {
      const r = ui.said && at(ui.said);
      if (!r) return "";
      const k = M.mailKind(r.g);
      return `<section class="panel done"><div class="issue ok"><i class="dot"></i><div><b>Записано: ${esc(num(r))} від ${M.dmy(r.date)}.</b> ${k === "out" ? "Цей номер має стояти на листі." : "Напишіть цей номер на документі."}${M.isDate(r.due) ? ` Строк — ${M.dmy(r.due)}, сторінка нагадає.` : ""}<div class="row noteb"><button type="button" class="btn" data-a="letterMore" data-id="${r.id}">Записати ще один</button>${next(r).slice(0, 1).map(([l, a, x]) => `<button type="button" class="btn" data-a="${a}" data-id="${r.id}" data-k="${x || ""}">${l}</button>`).join("")}</div></div></div></section>`;
    }
    // на що ще не відповіли: спершу з найближчим строком, потім найновіші
    function asked(tpl) {
      if (tpl !== "re" && tpl !== "place") return [];
      return A.J.letters.filter((r) => r.n > 0 && !r.off && !r.done && ["in", "cit", "req"].includes(M.mailKind(r.g)) && (r.tp === L.PLACE) === (tpl === "place") && r.date >= M.addDays(A.C.today, -90)).sort((a, b) => ((a.due || "9") < (b.due || "9") ? -1 : (a.due || "9") > (b.due || "9") ? 1 : a.date < b.date ? 1 : -1)).slice(0, 7);
    }
    // що робити із записаним документом далі: наказ за заявою, відповідь
    function next(r) {
      const k = M.mailKind(r.g);
      if (k === "out" || r.off || r.done) return [];
      return [...L.ordersFor(r).map((t) => [`Наказ: ${t.name.toLocaleLowerCase("uk-UA")}`, "letterOrder", t.id]), ...(k === "own" ? [] : [["Відповісти", "letterReply"]])];
    }
    function controlHTML() {
      const list = L.waiting(A.J, A.C.today);
      if (!list.length) return "";
      const show = ui.allCtl ? list : list.slice(0, 7);
      return `<section class="panel"><div class="sechead"><h2>На контролі <span class="muted">${list.length}</span></h2><div class="secacts"><button type="button" class="btn" data-a="letterCtl">Друкувати список</button></div></div>
        <ul class="ctl">${show.map(({ r }) => { const k = M.mailKind(r.g), o = next(r)[0], to = M.names(r.to); return `<li>${dueTag(r.due)}<div><button type="button" class="lnk" data-a="letterOpen" data-id="${r.id}">${esc(M.subject(r))}</button> <span class="muted">${esc([k === "own" ? "" : r.who, num(r), to && `виконує ${to}`].filter(Boolean).join(" · "))}</span></div><div class="row">${o ? `<button type="button" class="btn small" data-a="${o[1]}" data-id="${r.id}" data-k="${o[2] || ""}">${o[0]}</button>` : ""}<button type="button" class="btn small" data-a="letterDone" data-id="${r.id}">Виконано</button></div></li>`; }).join("")}</ul>
        ${list.length > show.length ? `<div class="nextbar"><button type="button" class="btn" data-a="letterCtlAll">Показати всі ${list.length}</button></div>` : ""}</section>`;
    }

    // ---------- журнали ----------
    function state(r) {
      const k = M.mailKind(r.g);
      if (r.off) return '<span class="tag red">анульовано</span>';
      if (r.done) return esc(M.doneText(A.J, r) || "виконано");
      if (M.isDate(r.due)) return dueTag(r.due);
      const src = k === "out" && A.J.letters.find((x) => x.done && x.done.id === r.id);
      return src ? esc(`відповідь на ${num(src)}`) : "";
    }
    function book() {
      const box = $("#lbook"), J = A.J, all = J.letters.filter((r) => r.n > 0 && r.y === ui.ly && (ui.lg === "all" || r.g === ui.lg)), list = M.sorted(M.find(all, ui.lq)), used = M.MAIL.filter((b) => ui.lg === b.id || M.inBook(J, b.id, ui.ly).length || (A.S.esep !== false || !/e$/.test(b.id)));
      const iss = M.MAIL.filter((b) => ui.lg === "all" || b.id === ui.lg).flatMap((b) => M.issues(J, b.id, ui.ly)), warn = iss.filter((x) => x.kind !== "gap"), gap = iss.filter((x) => x.kind === "gap");
      if (!$("#lyr", box) || $("#lyr", box).dataset.n !== String(J.letters.length)) box.innerHTML = `<div class="sechead"><h2>Журнали листів</h2>${A.yearSelect("lyr", J.letters, ui.ly)}<label class="field inline"><span>Журнал</span><select id="lgr"><option value="all">усі</option>${used.map((b) => opt(b.id, b.name, ui.lg)).join("")}</select></label>
          <input id="lq" type="search" placeholder="Пошук: від кого, слово, номер" aria-label="Пошук у журналах листів" value="${esc(ui.lq)}"><div class="secacts"><button type="button" class="btn" data-a="printBook">Друкувати журнал</button><button type="button" class="btn" data-a="xlsBook">Excel</button></div></div><div id="lrows"></div>`;
      $("#lyr", box).dataset.n = String(J.letters.length);
      $("#lrows", box).innerHTML = `${warn.length ? `<div class="issues warns">${warn.slice(0, 4).map((x) => `<div class="issue warn"><i class="dot"></i><div>${esc(x.text)} <button type="button" class="lnk" data-a="letterOpen" data-id="${x.id}">відкрити</button></div></div>`).join("")}</div>` : ""}
        ${list.length ? `<table class="data jr"><thead><tr><th>№</th><th>Дата</th><th>Про що</th><th>Стан</th><th></th></tr></thead><tbody>${list.slice(0, ui.shown).map((r) => `<tr class="${r.off ? "off" : ""}"><td class="jn">${esc(M.index(r))}</td><td class="jd">${M.dmy(r.date)}</td><td class="jt"><button type="button" class="lnk" data-a="letterOpen" data-id="${r.id}">${esc(M.subject(r) || "Без назви")}</button>${M.mailKind(r.g) === "own" ? "" : `<small>${M.mailKind(r.g) === "out" ? "кому" : "від"}: ${esc([r.who, M.refText(r)].filter(Boolean).join(", "))}</small>`}</td><td class="jw">${state(r)}</td><td class="ja"><button type="button" class="btn small ghost" data-a="letterMenu" data-id="${r.id}" aria-haspopup="menu" aria-label="Дії з документом ${esc(num(r))}">⋯</button></td></tr>`).join("")}</tbody></table>${list.length > ui.shown ? `<div class="nextbar"><button type="button" class="btn" data-a="more">Показати ще ${Math.min(60, list.length - ui.shown)}</button></div>` : ""}`
          : `<p class="muted">${ui.lq ? "Нічого не знайдено." : `Записів за ${ui.ly} рік ще немає.`}</p>`}${gap.length && !ui.lq ? `<p class="small muted">${esc(gap.map((x) => x.text).join("; "))}</p>` : ""}`;
    }
    const input = (el) => { if (el.id !== "lq") return false; ui.lq = el.value; ui.shown = 60; book(); return true; };
    function change(el) {
      if (el.id === "lyr") ui.ly = +el.value; else if (el.id === "lgr") ui.lg = el.value; else return false;
      ui.shown = 60; book();
      return true;
    }
    function menu(b) {
      const r = at(b.dataset.id), k = M.mailKind(r.g), out = k === "out", text = !!r.body, reload = (p) => p.then(() => A.render()).catch(A.fail);
      A.openMenu(b, [
        ...(text ? [["Відкрити", () => A.go(`#lyst/${r.id}`)], ["Друкувати", () => A.printDoc(L.docLetter(r, A.S))], ["Завантажити Word", () => A.word1(r, "letter")], ["Взяти за основу", () => A.based(r, "letter")]] : []),
        ...next(r).map(([l, a, x]) => [l, () => ACT[a]({ dataset: { id: r.id, k: x || "" } })]),
        !out && !r.off && (r.done ? ["Скасувати позначку «виконано»", () => reload(St.change((j) => L.patch(j, r.id, { done: null }, Date.now())))] : ["Виконано", () => done(r)]),
        "-",
        ["Виправити", () => edit(r)],
        r.off ? ["Скасувати анулювання", () => reload(A.annul(r, "letter", null))] : ["Анулювати", () => A.offDialog(r, "letter")],
        A.lastIn(r, "letter") && ["Вилучити запис", () => reload(A.removeRec(r, "letter"))],
      ]);
    }
    const edit = (r) => (r.body ? A.go(`#lyst/${r.id}/pravka`) : form(M.mailKind(r.g), r));

    // ---------- вікно запису: що надійшло або готовий лист ----------
    // r — запис, який виправляють; more — з чого почати новий
    function form(kind, r, more) {
      const auto = {}, mine = {};                                   // auto — що вписала сторінка: таке поле вона може замінити, вписане секретарем — ні; mine — спосіб (way) і строк (term) секретар вибрав сам
      const J = A.J, C = A.C, S = A.S, K = L.KINDS[kind] || { title: "Записати готовий лист", who: "Кому", terms: [] }, out = kind === "out", inc = kind === "in";
      const last = J.letters.filter((x) => x.n > 0 && M.mailKind(x.g) === kind).sort((a, b) => b.at - a.at)[0] || {};
      const x = r || Object.assign({ way: last.way && last.way !== "tel" ? last.way : inc || out ? "email" : "hand", date: C.today, ix: L.caseFor(J, kind, "", year()), tp: K.types ? K.types[0] : "" }, more), ref = x.ref || {};
      const inp = (id, l, v, o = {}) => { const h = `<input id="${id}" type="${o.type || "text"}" autocomplete="off"${o.ph ? ` placeholder="${esc(o.ph)}"` : ""} value="${esc(v || "")}">`; return `<label class="field${o.half ? " half" : ""}"${o.box ? ` id="${o.box}"` : ""}><span>${l}</span>${o.pick ? A.picked(h, o.pick, o) : h}</label>`; };
      const term0 = r ? (M.isDate(x.due) ? "date" : "none") : L.term0(kind in L.KINDS ? kind : "in", x.tp), wait = out && !r ? L.waiting(J, C.today).filter((w) => M.mailKind(w.r.g) !== "own") : [];
      A.dialog(r ? `Виправити запис ${num(r)}` : K.title, `${inc && !r ? '<label class="field"><span>Вставте текст листа чи повідомлення з пошти (Ctrl+V): решту полів сторінка заповнить сама</span><textarea id="ltext" class="plainta" rows="4"></textarea></label><p class="small" id="lfound" role="status"></p>' : ""}
        <div class="fgrid"><label class="field half"><span>${out ? "Як надіслано" : "Як надійшло"}</span><select id="lway">${L.waysOf(kind).map(([k, l]) => opt(k, l, x.way)).join("")}</select></label>${inp("ldate", out ? "Дата листа" : "Коли надійшло", x.date, { type: "date", half: true })}
        ${K.types ? `<label class="field half"><span>Вид</span><select id="ltp">${[...new Set([...K.types, x.tp])].filter(Boolean).map((t) => opt(t, t, x.tp)).join("")}</select></label>` : ""}${inp("lwho", K.who, x.who, { pick: kind === "own" ? "people" : inc || out ? "corr" : "asked", of: kind, ph: inc || out ? "Відділ освіти" : "Прізвище, ім'я, по батькові", half: !!K.types })}
        ${inc ? inp("lrn", "Їхній номер", ref.n, { half: true, ph: "123/01-12" }) + inp("lrd", "Їхня дата", ref.d, { type: "date", half: true }) : ""}
        ${kind === "cit" || kind === "req" ? inp("laddr", "Адреса", x.addr, { ph: "вул. Лісова, 3, с. Липове або електронна" }) : ""}
        ${inp("lwhat", "Про що", x.title || x.what, { pick: "about", of: kind, free: true, ph: (K.about && K.about[0]) || "Про надання інформації" })}
        ${out ? inp("lex", "Виконавець", r ? x.ex : L.executor(C).n, { pick: "people", half: true }) + (wait.length ? `<label class="field half"><span>Відповідь на</span><select id="lre"><option value="">—</option>${wait.map((w) => opt(w.r.id, `${num(w.r)}, ${w.r.who || ""}`.slice(0, 70), "")).join("")}</select></label>` : "")
          : inp("lto", "Кому доручено", x.to, { pick: "people", multi: ",", half: true }) + `<label class="field half"><span>Строк</span><select id="lterm">${[...K.terms, "date"].map((t) => opt(t, L.TERMS[t].l, term0)).join("")}</select></label>${inp("ldue", "Виконати до", x.due, { type: "date", half: true, box: "lduef" })}`}
        ${inp("lix", "Індекс справи", x.ix, { pick: "cases", ph: "02-04", half: true })}<label class="field half"><span>Номер</span><span class="numf"><b id="lpx"></b><input type="number" id="lnum" min="1" inputmode="numeric" value="${r ? r.n : ""}"><b id="lsx"></b></span></label>
        ${inc || out ? inp("laddr", "Електронна адреса", x.addr) : ""}${kind === "cit" ? inp("lvia", "Хто переслав звернення", x.via, { pick: "via", ph: "якщо не сам заявник" }) : ""}
        ${inp("lnote", "Примітка", x.note)}</div>${K.tip ? `<p class="tip" id="ltip">${K.tip}</p>` : ""}<p class="tip" id="lhint"></p>`,
      [{ label: "Скасувати" }, { label: "Записати", cls: "primary", action: save }], bind);

      function fill(id, v) { const el = $("#" + id, dlg); if (!el || !v || (el.value && el.value !== auto[id])) return false; el.value = v; auto[id] = v; return true; }
      function get() {
        const v = (id) => { const el = $("#" + id, dlg); return el ? el.value.trim() : ""; }, way = v("lway"), date = v("ldate"), g = r && r.way === way ? r.g : L.book(kind, way, S), y = Number(date.slice(0, 4)) || 0, who = L.whoName(v("lwho")), what = v("lwhat").replace(/[.\s]+$/, "");
        const o = Object.assign({}, r, { g, y, date, way, who, ix: v("lix").replace(/[\s/]+$/, ""), sx: r && r.g === g ? r.sx : M.letter(S, g), addr: v("laddr"), note: v("lnote") });
        if (out) Object.assign(o, { title: what && !/^про\s/i.test(what) ? `Про ${V.lowFirst(what)}` : V.cap(what), ex: V.proper(v("lex")), ref: {}, done: null, body: "", tpl: "", f: {} }, r ? {} : { sign: M.signOf({}, C) });
        else Object.assign(o, { what, to: v("lto"), due: v("lterm") === "none" ? "" : v("ldue"), ref: inc ? { n: v("lrn").replace(/^№\s*/, ""), d: v("lrd") } : {}, done: (r && r.done) || null, f: {} });
        if (K.types) o.tp = v("ltp");
        if (kind === "cit") Object.assign(o, { lt: L.initial(who), via: v("lvia") });
        o.n = Number(v("lnum")) || (r && r.g === g && r.y === y ? r.n : M.nextNumber(J, g, y));
        return o;
      }
      function sync(why) {
        const o = get(), term = $("#lterm", dlg), due = $("#ldue", dlg), [px, sx] = M.index(Object.assign({}, o, { n: "#" })).split("#");
        if (term) {
          if (why !== "due" && term.value !== "date") due.value = L.dueOf(term.value, o.date);
          $("#lduef", dlg).hidden = term.value === "none";
        }
        $("#lpx", dlg).textContent = px; $("#lsx", dlg).textContent = sx;
        $("#lix", dlg).dataset.of = o.y || "";
        const moved = r && (r.g !== o.g || r.y !== o.y);
        if (moved && $("#lnum", dlg).value === String(r.n)) { $("#lnum", dlg).value = ""; sync(why); return; }
        $("#lnum", dlg).placeholder = M.nextNumber(J, o.g, o.y);
        const same = inc && L.twin(J, Object.assign({ id: "" }, get())), empty = !r && o.y && !M.inBook(J, o.g, o.y).length;
        $("#lhint", dlg).innerHTML = [same ? `<b class="err-text">Такий лист уже записано: ${esc(num(same))} від ${M.dmy(same.date)}.</b>` : "", moved ? `Запис перейде в журнал «${M.mail(o.g).name}».` : "", empty ? `У журналі «${M.mail(o.g).name}» за ${o.y} рік ще порожньо. Якщо в паперовому вже є записи, впишіть наступний номер.` : "", o.ix && !M.inNom(J, o.ix, o.y) ? `Справи ${esc(o.ix)} немає в номенклатурі на ${o.y} рік.` : ""].filter(Boolean).join(" ");
        $('[data-btn="1"]', dlg).textContent = r ? "Зберегти" : `Записати ${num(get())}`;
      }
      let theirs = "";                                              // адреса з попереднього листування: іншому кореспонденту вона не підходить
      function known(changed) {
        const w = L.known(J, L.whoName($("#lwho", dlg).value), Number($("#ldate", dlg).value.slice(0, 4)) || year()), a = $("#laddr", dlg);
        if (changed && theirs && !w.addr && a.value === theirs) { a.value = ""; theirs = ""; }
        if (fill("laddr", w.addr)) theirs = w.addr;
        fill("lix", w.ix);
        if (w.way && !mine.way && (inc || out) && $(`#lway option[value="${w.way}"]`, dlg)) $("#lway", dlg).value = w.way;
      }
      function paste() {
        const t = $("#ltext", dlg).value, g = L.read(t, J, C, $("#ldate", dlg).value || C.today), got = [];
        const put = (id, v, l) => { if (fill(id, v)) got.push(l); };
        // вставили інший лист поверх попереднього: вписане з попереднього прибираємо, щоб дані двох листів не змішалися
        for (const id of ["lwho", "lrn", "lrd", "lwhat", "laddr", "lix"]) { const el = $("#" + id, dlg); if (auto[id] && el.value === auto[id]) { el.value = id === "lix" ? x.ix || "" : ""; auto[id] = el.value; } }
        if (!mine.way) $("#lway", dlg).value = x.way;
        put("lwho", g.who, "від кого");
        known();
        if (g.mail && !mine.way && $("#lway", dlg).value !== "edoc") $("#lway", dlg).value = "email";
        if (g.ref) { put("lrn", g.ref.n, "номер"); put("lrd", g.ref.d, "дату"); }
        put("lwhat", g.what, "про що");
        put("laddr", g.addr, "електронну адресу");
        if (!mine.term) {
          $("#lterm", dlg).value = g.due ? "date" : g.ask ? "d30" : "none";
          if (g.due) { $("#ldue", dlg).value = g.due; got.push(`строк — до ${M.dmy(g.due)}`); }
        }
        $("#lfound", dlg).textContent = !t.trim() ? "" : got.length ? `Знайдено: ${got.join(", ")}. Перевірте.` : "Нічого не впізнано, впишіть самі.";
        sync();
      }
      function bind(d) {
        $$(".fgrid input, .fgrid select", d).forEach((el) => { el.oninput = () => {
          if (auto[el.id] !== el.value) auto[el.id] = null;
          if (el.id === "lwho") known();
          if (el.id === "lway") mine.way = true;
          if (el.id === "lterm" || el.id === "ldue") mine.term = true;
          if (el.id === "ldue") $("#lterm", d).value = "date";
          if (el.id === "ltp" && !mine.term) $("#lterm", d).value = L.term0(kind, el.value);
          if (el.id === "ltp" && el.value === L.PLACE) fill("lwhat", "про можливість зарахування");
          sync(el.id === "ldue" ? "due" : "");
        }; });
        $("#lwho", d).onchange = () => known(true);
        if ($("#ltext", d)) $("#ltext", d).oninput = paste;
        if (!r) auto.lix = $("#lix", d).value;
        if ($("#lre", d)) $("#lre", d).addEventListener("input", (e) => { const w = at(e.target.value); if (w) { fill("lwho", w.who); fill("lwhat", M.mailKind(w.g) === "in" ? w.what : ""); known(); sync(); } });
        sync(r ? "due" : "");
        ($("#ltext", d) || $("#lwho", d)).focus();
      }
      async function save() {
        const o = get(), re = $("#lre", dlg) && $("#lre", dlg).value;
        if (!M.isDate(o.date) || o.y < 2000 || o.y > year() + 1) throw new Error("Перевірте дату.");
        if (!o.who) throw new Error(out ? "Впишіть, кому лист." : inc ? "Впишіть, від кого лист." : "Впишіть, хто звернувся.");
        if ((out ? o.title : o.what).length < 3) throw new Error("Впишіть, про що документ.");
        if (!out && $("#lterm", dlg).value === "date" && !M.isDate(o.due)) throw new Error("Впишіть, до якого числа виконати, або виберіть «без строку».");
        const typed = $("#lnum", dlg).value.trim(), id = r ? r.id : M.newId();
        let rec;
        const put = (j) => {
          const t = Date.now(), n = typed ? Number(typed) : r && r.g === o.g && r.y === o.y ? r.n : M.nextNumber(j, o.g, o.y), was = M.inBook(j, o.g, o.y).find((q) => q.n === n && q.sx === o.sx && q.id !== id);
          if (!(n > 0)) throw new Error("Перевірте номер.");
          if (was) throw new Error(`Номер ${M.index(was)} уже є: ${was.who || M.subject(was)}, ${M.dmy(was.date)}.`);
          rec = Object.assign(o, { id, n }, re ? { re } : {});
          const k = M.put(j, "letters", rec, t);
          return re ? L.close(k, re, { date: o.date, text: "", id }, t) : k;
        };
        const why = r && r.g === o.g && r.y === o.y && (!typed || Number(typed) === r.n) ? (await St.change(put), "") : await A.issue(put);
        St.persist();
        if (why) A.toast(`Записано.${A.unsure(why)}`, 9000);
        if (r) { if (!why) A.toast("Запис виправлено"); } else { ui.said = id; ui.ly = o.y; if (ui.lg !== "all") ui.lg = o.g; }
        A.render();
        if (!r) window.scrollTo(0, 0);
      }
    }

    // ---------- виконано ----------
    function done(r) {
      const J = A.J, same = (x) => M.plain(x.who).includes(M.plain(r.who)), from = M.addDays(A.C.today, -90);
      const outs = [...J.letters.filter((x) => x.n > 0 && !x.off && M.mailKind(x.g) === "out" && x.date >= from), ...J.orders.filter((x) => x.n > 0 && !x.off && x.date >= from)].sort((a, b) => (!!b.who && same(b)) - (!!a.who && same(a)) || (a.date < b.date ? 1 : a.date > b.date ? -1 : b.at - a.at)).slice(0, 40);
      A.dialog(`Виконано: ${num(r)}`, `<p>${esc(M.subject(r))}</p><div class="fgrid"><label class="field half"><span>Коли</span><input type="date" id="dd" value="${A.C.today}"></label><label class="field half"><span>Як виконано</span>${A.picked('<input id="dt" autocomplete="off" placeholder="повідомлено телефоном">', "done", { free: true })}</label>
        ${outs.length ? `<label class="field"><span>Або документ, яким виконано</span><select id="do"><option value="">—</option>${outs.map((x) => opt(x.id, `${x.who != null ? "Лист" : "Наказ"} ${num(x)} від ${M.dmy(x.date)}, ${x.title || ""}${x.who ? ` — ${x.who}` : ""}`.slice(0, 120), "")).join("")}</select></label>` : ""}</div>`,
      [{ label: "Скасувати" }, { label: "Зберегти", cls: "primary", action: async () => {
        const date = $("#dd", dlg).value, id = $("#do", dlg) ? $("#do", dlg).value : "";
        if (!M.isDate(date)) throw new Error("Вкажіть дату.");
        await St.change((j) => L.patch(j, r.id, { done: Object.assign({ date, text: $("#dt", dlg).value.trim() }, id ? { id } : {}) }, Date.now()));
        A.toast(`${num(r)} ${L.closed(r)}`);
        A.render();
      } }], (d) => $("#dt", d).focus());
    }

    // ---------- налаштування ----------
    function settings() {
      const S = A.S, v = (id) => $(id, dlg).value.trim(), own = !M.nom(A.J, year());
      A.dialog("Листи: справи, журнали, бланк", `<div class="fgrid">${own ? `<label class="field"><span>Справи за номенклатурою, для яких пишете чи отримуєте листи: індекс і назва, кожна з нового рядка</span><textarea id="gcases" class="plainta" rows="5" placeholder="02-04 Листування з відділом освіти\n02-07 Звернення громадян">${esc(S.cases)}</textarea></label><small class="tip">Не вписуйте, якщо складете номенклатуру у вкладці «Справи»: сторінка візьме їх звідти.</small>` : `<p class="help">Справи для листів сторінка бере з номенклатури на ${year()} рік: вкладка «Справи».</p>`}
        <fieldset class="pick full"><legend>Журнали</legend><label class="chk"><input type="checkbox" id="gsep"${S.esep !== false ? " checked" : ""}> Скани з електронної пошти реєструємо окремо від паперових листів</label><small class="tip">Так велить пункт 8 розділу IV Інструкції № 676. Електронні документи з е-підписом реєструють разом із паперовими.</small>
          <div class="letters">${M.MAIL.map((b) => `<label class="field" data-book="${b.id}"><span>${b.name}</span><input data-sx="${b.id}" value="${esc(M.letter(S, b.id))}" placeholder="без літери"></label>`).join("")}</div><small class="tip">Літера стоїть після порядкового номера: 12-е/02-04.</small></fieldset>
        <fieldset class="pick full"><legend>Бланк листа</legend><label class="field"><span>Засновник, перший рядок бланка</span><input id="gtop" value="${esc(S.top)}"></label><label class="chk"><input type="checkbox" id="gown"${S.lown ? " checked" : ""}> Друкуємо на своєму бланку — лишати для нього порожнє місце</label><small class="tip">Назва ліцею, адреса й підпис — ті самі, що в наказах і довідках: «Ще» → «Бланк і нумерація».</small></fieldset></div>`,
      [{ label: "Скасувати" }, { label: "Зберегти", cls: "primary", action: async () => {
        const bad = own && M.lines($("#gcases", dlg).value).find((t) => !/^\d/.test(t));
        if (bad) throw new Error(`Рядок «${bad.slice(0, 40)}» має починатися з індексу справи, наприклад 02-04.`);
        const next = Object.assign({ esep: $("#gsep", dlg).checked, sx: A.lettersOf(dlg), top: v("#gtop"), lown: $("#gown", dlg).checked }, own ? { cases: $("#gcases", dlg).value.trim() } : {});
        await St.change((j) => M.tune(j, next, Date.now()));
        A.toast("Збережено");
        A.render();
      } }], (d) => { const f = () => $$("[data-book]", d).forEach((el) => { el.hidden = /e$/.test(el.dataset.book) && !$("#gsep", d).checked; }); $("#gsep", d).onchange = f; f(); });
    }

    // ---------- дії ----------
    const ACT = {
      letterIn: A.gate((b) => form(b.dataset.k)), letterReady: A.gate(() => form("out")), letterSet: settings, letterMenu: menu,
      letterNew: (b) => {
        const list = asked(b.dataset.k), blank = () => A.start("letter", b.dataset.k), cut = (t) => (t.length > 64 ? `${t.slice(0, 62).trim()}…` : t);
        if (list.length) A.openMenu(b, [...list.map((r) => [cut(`${num(r)}: ${V.lowFirst(M.subject(r))} — ${r.who}`), () => A.openDraft(L.reply(r, A.C))]), "-", ["На документ, якого немає в журналі", blank]]); else blank();
      },
      letterOpen: (b) => { const r = at(b.dataset.id); if (r.body) A.go(`#lyst/${r.id}`); else form(M.mailKind(r.g), r); },
      letterMore: (b) => { const r = at(b.dataset.id); form(M.mailKind(r.g), null, { way: r.way, date: r.date }); },
      letterReply: (b) => A.openDraft(L.reply(at(b.dataset.id), A.C)),
      letterOrder: (b) => A.openDraft(L.orderDraft(at(b.dataset.id), b.dataset.k, A.C)),
      letterDone: (b) => done(at(b.dataset.id)),
      letterCtl: () => A.printDoc(L.docControl(A.J, A.C.today, A.S)),
      letterCtlAll: () => { ui.allCtl = true; A.render(); },
    };
    return { view, book, input, change, settings, ACT };
  }
  window.SekretarLystyUI = { create };
})();
