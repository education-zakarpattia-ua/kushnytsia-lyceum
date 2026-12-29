/*
 * Вкладка «Справи» сторінки «Секретар»: номенклатура справ на рік — скласти, змінити, надрукувати, наприкінці року вписати, скільки справ заведено.
 * Готовий перелік, строки, перевірка й документи — SekretarSpravy (spravy.js). Журнал, вікна, меню й друк — ті самі, що в наказів і листів: їх передає app.js.
 *
 * SekretarSpravyUI.create(A) → { view, input(поле), change(поле), doc — номенклатура для Ctrl+P, late — про що нагадати біля назви вкладки, ACT }
 */
(function () {
  "use strict";
  function create(A) {
    const M = window.Sekretar, V = M.V, N = window.SekretarSpravy, { ui, main, dlg, $, $$, esc, opt, cnt, St } = A;
    const LAW = '<a href="https://zakon.rada.gov.ua/laws/show/z0571-12" target="_blank" rel="noopener">Переліком № 578/5</a>';
    const rec = () => M.nom(A.J, ui.ny), one = (s) => String(s || "").replace(/\s+/g, " ").trim(), val = (id) => { const el = $(id, dlg); return el ? one(el.value) : ""; };
    const many = (n) => cnt(n, "справа", "справи", "справ"), name = () => `Номенклатура справ ${ui.ny}`;
    // змінити номенклатуру вибраного року: fn(запис) → новий запис
    const AWAY = "Номенклатуру щойно змінили в іншому місці. Закрийте вікно й відкрийте ще раз.";
    async function save(fn) { const y = ui.ny; let out = null; await St.change((j) => { const n = M.nom(j, y); if (!n) throw new Error(AWAY); return M.put(j, "noms", (out = fn(n)), Date.now()); }); return out; }
    // запис q з іншої вкладки чи комп'ютера: чи та сама в ньому справа c і той самий розділ si, що їх показано у вікні
    function still(q, R, c, si) { const x = c && N.at(q, c.ix); if ((c && !(x && x.r.t === c.r.t)) || (si != null && (q.sec[si] || {}).i !== R.sec[si].i)) throw new Error(AWAY); return q; }
    const inp = (id, l, v, o = {}) => { const h = `<input id="${id}" type="${o.type || "text"}" autocomplete="off"${o.ph ? ` placeholder="${esc(o.ph)}"` : ""} value="${esc(v || "")}">`; return `<label class="field${o.half ? " half" : ""}"${o.box ? ` id="${o.box}"${o.off ? " hidden" : ""}` : ""}><span>${l}</span>${o.pick ? A.picked(h, o.pick, o) : h}</label>`; };
    const nafHTML = (v) => `<label class="field"><span>Чи передаєте ви документи в державний архів (Національний архівний фонд)?</span><select id="nnaf">${opt("", "ні", v ? "1" : "")}${opt("1", "так", v ? "1" : "")}</select></label><small class="tip">Гляньте в торішню номенклатуру: якщо протоколи педради там зберігають «постійно», виберіть «так». Від цього залежать строки.</small>`;

    // ---------- вкладка ----------
    function view() {
      ui.ny = ui.ny || N.yearFor(A.C.today);
      const R = rec();
      main.innerHTML = `<div class="page">${A.tabs()}<section class="panel" id="nom">${R ? listHTML(R) : startHTML()}</section></div>`;
      if (R) rows();
    }
    const yearHTML = () => `<label class="field inline"><span>Рік</span><select id="nyr">${[...new Set([...A.J.noms.map((r) => r.y), N.yearFor(A.C.today), Number(A.C.today.slice(0, 4)), ui.ny])].sort((a, b) => b - a).map((y) => opt(y, y, ui.ny)).join("")}</select></label>`;
    // найближча номенклатура іншого року: з неї найпростіше почати
    const nearest = () => A.J.noms.filter((r) => r.y !== ui.ny).sort((a, b) => Math.abs(a.y - ui.ny) - Math.abs(b.y - ui.ny) || b.y - a.y)[0];
    function startHTML() {
      const was = nearest(), btn = (a, t, s, cls) => `<button type="button" class="btn ${cls || ""}" data-a="${a}"><span>${t}<small>${s}</small></span></button>`;
      return `<div class="sechead"><h2>Номенклатура справ</h2>${yearHTML()}</div>
        <p class="lead">Це перелік справ ліцею: індекс, заголовок, скільки зберігати. На ${ui.ny} рік його ще немає. Складіть тут, надрукуйте, а індекси сторінка сама підставлятиме в листи й журнали.</p>
        <div class="choice">${was ? btn("nomNext", `Взяти за основу ${was.y} рік`, `${V.cap(many(N.size(was)))}. Індекси й заголовки ті самі, схвалити й затвердити треба наново.`, "primary") : ""}
        ${btn("nomPaste", "Вставити свою з Word чи Excel", "Індекси, заголовки й строки лишаться ваші. Сторінка звірить строки з Переліком.", was ? "" : "primary")}
        ${btn("nomMake", "Скласти з готового переліку", "Справи, які є майже в кожному ліцеї, зі строками зберігання й статтями. Зайві знімете.")}</div>
        <p class="help" style="margin-top:14px">За Інструкцією з діловодства № 676 директор затверджує номенклатуру до 20 грудня, а діє вона з 1 січня.</p>`;
    }
    function listHTML(R) {
      const mark = (l, d, n) => `<span>${l}: ${M.isDate(d) ? `<b>${M.dmy(d)}</b>${n ? `, № ${esc(n)}` : ""}` : "<b>ще ні</b>"}</span>`;
      return `<div class="sechead"><h2>Номенклатура справ</h2>${yearHTML()}<div class="secacts"><button type="button" class="btn" data-a="nomPrint">Друкувати</button><button type="button" class="btn" data-a="nomWord">Word</button><button type="button" class="btn" data-a="nomMore" aria-haspopup="menu">Ще дії</button></div></div>
        <p class="nst"><span>${V.cap(many(N.size(R)))}</span>${mark("Схвалила комісія ліцею", R.ek.d, R.ek.n)}${mark("Погоджено", R.po.d, R.po.n)}${mark("Затверджено", R.date, R.n)}<button type="button" class="lnk" data-a="nomSet">${M.isDate(R.date) ? "Реквізити" : "Вписати дати"}</button></p>
        ${M.isDate(R.date) ? "" : `<p class="help">Далі: надрукуйте, схваліть на засіданні експертної комісії ліцею, погодьте (раз на п'ять років), дайте директорові на затвердження і впишіть дати сюди.</p>`}
        ${issuesHTML(R)}
        <div class="nfind"><input id="nq" type="search" placeholder="Пошук: слово, індекс, стаття" aria-label="Пошук справи" value="${esc(ui.nq)}"><button type="button" class="btn" data-a="nomAdd">Додати справу</button></div>
        <div id="nrows"></div>`;
    }
    function issuesHTML(R) {
      const today = A.C.today, sum = N.summary(R), list = N.check(R, today).map((x) => [x.kind === "gap" ? "" : "warn", x.text, x.act || (x.ix ? ["nomRow", "Відкрити", x.ix] : null)]), miss = R.lk ? [] : N.missing(R), own = N.flat(R).filter((x) => N.commission(x.r)).map((x) => x.ix);
      if (sum.odd.length) list.push(["warn", `У підсумок не ${sum.odd.length > 1 ? `ввійшли справи ${sum.odd.join(", ")}` : `ввійшла справа ${sum.odd[0]}`}: зі строку не видно, скільки років ${sum.odd.length > 1 ? "їх" : "її"} зберігати.`, ["nomRow", "Відкрити", sum.odd[0]]]);
      if (today >= `${R.y}-12-15` && !sum.some) list.unshift(["", "Рік закінчується. Впишіть, скільки справ заведено: це підсумковий запис номенклатури.", ["nomCount", "Вписати"]]);
      if (miss.length) list.push(["", `Не вказано, куди підшивати: ${miss.join("; ")}.`, ["nomLinks", "Вказати"]]);
      if (own.length && !M.isDate(R.po.d)) list.push(["", `У Переліку немає строку для ${own.length > 1 ? "справ" : "справи"} ${own.slice(0, 6).join(", ")}${own.length > 6 ? ` і ще ${own.length - 6}` : ""}. Його встановлює комісія, яка погоджує номенклатуру.`, null]);
      const show = ui.nall ? list : list.slice(0, 4);
      return list.length ? `<div class="issues warns">${show.map(([c, t, a]) => `<div class="issue ${c}"><i class="dot"></i><div>${esc(t)}${a ? ` <button type="button" class="lnk" data-a="${a[0]}"${a[2] ? ` data-ix="${esc(a[2])}"` : ""}>${a[1]}</button>` : ""}</div></div>`).join("")}${list.length > show.length ? `<button type="button" class="lnk small" data-a="nomAll">Показати ще ${list.length - show.length}</button>` : ""}</div>` : "";
    }
    function rows() {
      const R = rec(), w = M.plain(ui.nq).trim().split(" ").filter(Boolean), out = [];
      R.sec.forEach((s, si) => {
        const l = s.rows.map((r) => ({ r, ix: M.caseIx(s, r) })).filter(({ r, ix }) => { const t = M.plain(`${ix} ${r.t} ${N.termText(r)} ${r.note}`); return w.every((x) => t.includes(x)); });
        if (l.length) out.push(`<tr class="grp"><td colspan="3">${esc(`${s.i}. ${s.t}`)} <span class="muted">${l.length}</span></td><td class="ja"><button type="button" class="btn small ghost" data-a="nomSec" data-i="${si}" aria-haspopup="menu" aria-label="Дії з розділом ${esc(s.i)}">⋯</button></td></tr>`, ...l.map(({ r, ix }) => rowHTML(r, ix)));
      });
      $("#nrows").innerHTML = out.length ? `<table class="data jr nomt"><thead><tr><th>Індекс</th><th>Справа</th><th>Скільки зберігати</th><th></th></tr></thead><tbody>${out.join("")}</tbody></table>` : '<p class="muted">Нічого не знайдено.</p>';
    }
    function rowHTML(r, ix) {
      const here = (r.k || []).filter((k) => k[0] !== "j").map((k) => N.nameOf.get(k)).filter(Boolean), q = r.q == null ? "" : `заведено ${r.q}${r.q2 ? `, переходить ${r.q2}` : ""}`;
      return `<tr data-ix="${esc(ix)}"><td class="jn">${esc(ix)}</td><td class="jt"><button type="button" class="lnk" data-a="nomRow" data-ix="${esc(ix)}">${esc(r.t)}</button>${here.length ? `<small>Сюди: ${esc(here.join(", "))}</small>` : ""}${r.note ? `<small>${esc(r.note)}</small>` : ""}</td><td class="jw">${esc(r.term || "не вказано")}<small>${esc([N.artText(r) || (N.commission(r) ? "строк установлює комісія" : ""), q].filter(Boolean).join(" · "))}</small></td><td class="ja"><button type="button" class="btn small ghost" data-a="nomMenu" data-ix="${esc(ix)}" aria-haspopup="menu" aria-label="Дії зі справою ${esc(ix)}">⋯</button></td></tr>`;
    }
    // показати справу, яку щойно додали чи змінили
    function flash(ix) {
      const tr = $$("tr[data-ix]", main).find((x) => x.dataset.ix === ix), b = tr && tr.getBoundingClientRect();
      if (!tr) return;
      tr.classList.add("hl");
      if (b.top < 60 || b.bottom > window.innerHeight - 20) tr.scrollIntoView({ block: "center" });
      setTimeout(() => tr.classList.remove("hl"), 3000);
    }
    const input = (el) => { if (el.id !== "nq") return false; ui.nq = el.value; rows(); return true; };
    function change(el) { if (el.id !== "nyr") return false; ui.ny = Number(el.value); ui.nq = ""; ui.nall = false; A.render(); return true; }

    // ---------- справа ----------
    // o — { ix }: змінити; { si, n }: нова в цьому розділі, n — після якої вона стоїть
    function caseDialog(o) {
      const R = rec(), c = o.ix ? N.at(R, o.ix) : null, r = c ? c.r : {}, auto = {}, si0 = c ? c.si : o.si || 0, done = M.isDate(R.date);
      const sec = () => { const v = $("#nsec", dlg).value; return v === "new" ? null : Number(v); };
      A.dialog(c ? `Справа ${o.ix}` : "Нова справа", `<div class="fgrid"><label class="field"><span>Заголовок справи</span>${A.picked(`<textarea id="nt" class="plainta" rows="2">${esc(r.t || "")}</textarea>`, "titles", { of: `${R.y}:${si0}`, free: true })}</label>
        <label class="field half"><span>Розділ</span><select id="nsec">${R.sec.map((s, i) => opt(String(i), `${s.i}. ${s.t}`, String(si0))).join("")}${opt("new", "новий розділ…", "")}</select></label>
        <label class="field half"><span>Номер у розділі</span><span class="numf"><b id="npx"></b><input type="number" id="nnum" min="1" max="999" inputmode="numeric" value="${c ? r.n : o.n || ""}"></span></label>
        ${inp("nname", "Назва нового розділу", "", { box: "nnamef", off: true })}<p class="tip" id="nhn" hidden></p>
        ${inp("nterm", "Скільки зберігати", r.term, { pick: "terms", free: true, half: true })}${inp("nart", "Статті Переліку", r.art, { half: true, ph: "16-а" })}<p class="tip" id="nha"></p>
        ${inp("nnote", "Примітка", r.note, { pick: "notes", of: String(R.y), free: true })}</div>`,
      [{ label: "Скасувати" }, { label: c ? "Зберегти" : "Додати", cls: "primary", action: ok }], bind);

      // підказку переписуємо, лише коли вона змінилася: інакше кнопка в ній зникне під мишкою, щойно поле втратить фокус
      function hint(id, h) { const el = $(id, dlg); if (el.was !== h) el.innerHTML = el.was = h; }
      function sync() {
        const i = sec(), s = i == null ? null : R.sec[i], n = Number(val("#nnum")), free = s ? N.lastN(s) + 1 : 1, art = N.tidyArt(val("#nart")), term = val("#nterm"), need = N.termOf(art, R.naf), low = need && N.short({ t: val("#nt"), term, art, k: r.k }, R.naf);
        $("#nnamef", dlg).hidden = i != null;
        $("#npx", dlg).textContent = `${s ? s.i : N.newSec(R)}-`;
        $("#nnum", dlg).placeholder = free;
        const busy = s && n > 0 && s.rows.some((x) => x.n === n && !(c && x === r));
        $("#nhn", dlg).hidden = !busy;
        hint("#nhn", busy ? `Справа ${esc(M.caseIx(s, { n }))} уже є: вона й ті, що за нею, зсунуться на один номер.${done ? ` <b class="err-text">Номенклатуру вже затверджено</b>, тож краще взяти вільний номер ${free}.` : ""}` : "");
        const fix = need && term !== need ? ` <button type="button" class="lnk" data-put="${esc(need)}">Підставити</button>` : "";
        hint("#nha", need ? `${low ? '<b class="err-text">Строк замалий.</b> ' : ""}За ${esc(N.artText({ art }))} Переліку: ${esc(V.lowFirst(need))}.${fix}`
          : art ? `Цієї статті сторінка не знає. Звірте строк із ${LAW}.` : term && N.commission({ term, art: "" }) ? `Статті не вказано, тож строк установлює комісія, яка погоджує номенклатуру: про це буде в примітці. Знайти статтю можна за ${LAW}.` : "");
      }
      function bind(d) {
        const fill = (id, v) => { const el = $(id, d); if (!el.value || el.value === auto[id]) el.value = auto[id] = v; }, box = $(".fgrid", d);
        box.oninput = (e) => {
          const k = e.target.id === "nt" && N.byTitle(e.target.value);
          if (k) { fill("#nterm", N.rowTerm(k, R.naf)); fill("#nart", k.art); fill("#nnote", k.note); }
          $("#msg", d).textContent = "";
          if (e.target.id === "nsec") { $("#nnum", d).value = c && sec() === c.si ? r.n : ""; const t = $("#nt", d); t.dataset.of = `${R.y}:${sec() == null ? "" : sec()}`; }
          sync();
        };
        box.onchange = sync;
        $("#nha", d).onclick = (e) => { const b = e.target.closest("[data-put]"); if (b) { $("#nterm", d).value = b.dataset.put; sync(); } };
        sync();
        if (!c) $("#nt", d).focus();
      }
      async function ok() {
        const i = sec(), t = V.cap(val("#nt").replace(/[.\s]+$/, "")), title = val("#nname"), n = Number(val("#nnum")) || 0;
        if (t.length < 4) throw new Error("Впишіть заголовок справи.");
        if (i == null && title.length < 3) throw new Error("Впишіть назву нового розділу.");
        const known = !c && N.byTitle(t), row = { t, term: V.cap(val("#nterm")), art: N.tidyArt(val("#nart")), note: val("#nnote") }, to = i == null ? title : i;
        const taken = new Set(N.flat(R).flatMap((x) => x.r.k || []));
        if (known) row.k = known.k.filter((k) => !taken.has(k));      // справа з готового переліку: сюди ж і документи, яким місця ще не вказано
        const x = await save((q) => (still(q, R, c, i), c ? N.edit(q, o.ix, row, { si: to, n: n || (i === c.si ? r.n : 0) }) : N.insert(q, to, Object.assign({ k: [] }, row), n)));
        const got = x && N.flat(x).filter((y) => y.r.t === t && (i == null || y.si === i));
        if (got && got.length) flash(got[got.length - 1].ix);
      }
    }
    function menu(b) {
      const R = rec(), c = N.at(R, b.dataset.ix);
      A.openMenu(b, [["Змінити", () => caseDialog({ ix: c.ix })], ["Додати справу після неї", () => caseDialog({ si: c.si, n: c.r.n + 1 })], ["Наліпка на папку", () => A.printDoc(N.labels(rec(), A.S, [c]))], "-", ["Вилучити", async () => {
        if (await A.ask(`Вилучити справу ${c.ix}?`, `<p>${esc(c.r.t)}</p><p class="help">Індекси решти справ не зміняться.</p>`, "Вилучити", "danger")) await save((n) => N.remove(still(n, R, c), c.ix));
      }]]);
    }
    function secMenu(b) {
      const si = Number(b.dataset.i), s = rec().sec[si];
      A.openMenu(b, [["Додати справу", () => caseDialog({ si })], ["Перейменувати розділ", () => A.dialog(`Розділ ${s.i}`, inp("nst", "Назва розділу", s.t), [{ label: "Скасувати" }, { label: "Зберегти", cls: "primary", action: async () => { const t = val("#nst"); if (t.length < 3) throw new Error("Впишіть назву розділу."); await save((n) => N.rename(n, s.i, t)); } }])]]);
    }

    // ---------- нова номенклатура ----------
    // те, що від складу справ не залежить, лишається, коли таблицю замінюють іншою
    const keep = (R) => { const was = rec() || nearest(), sec = A.C.sec || {}; return Object.assign(R, was ? { who: was.who, arh: was.arh, res: was.res } : { who: { p: sec.post || "", n: sec.name || "" } }, rec() ? { n: was.n, date: was.date, ek: was.ek, po: was.po } : {}); };
    async function put(R) { await St.change((j) => M.put(j, "noms", R, Date.now())); St.persist(); window.scrollTo(0, 0); }
    async function takeLast() { const was = nearest(); await put(N.next(was, ui.ny)); A.toast(`Номенклатуру на ${ui.ny} рік складено за ${was.y} роком`); }
    function makeDialog() {
      const mine = new Map(), all = N.CATALOG.flatMap((s) => s.rows);
      let naf = false;
      const shown = (r) => !r.naf || naf, on = (r) => shown(r) && (mine.has(r.id) ? mine.get(r.id) : N.usual(r, naf, A.S)), of = (s) => `${s.rows.filter(on).length} із ${s.rows.filter(shown).length}`;
      A.dialog(`Номенклатура справ на ${ui.ny} рік`, `<div class="fgrid">${nafHTML(naf)}</div><p class="help" style="margin:12px 0 4px">Позначено справи, які є майже в кожному ліцеї. Відкрийте розділ, щоб зняти зайві чи додати ще. Свої справи впишете потім.</p><div id="npick">${N.CATALOG.map((s, i) => `<details class="kc"><summary><b>${esc(s.t)}</b> <span class="muted" data-n="${i}"></span></summary><div class="nchk"></div></details>`).join("")}</div>`,
        [{ label: "Скасувати" }, { label: "Скласти", cls: "primary", action: async () => { if (!all.some(on)) throw new Error("Позначте хоч одну справу."); await put(keep(N.create(ui.ny, { naf, S: A.S, pick: on }))); A.toast(`Складено: ${many(all.filter(on).length)}`); } }], (d) => {
          const boxes = $$(".nchk", d), count = () => { $$("[data-n]", d).forEach((x) => { x.textContent = of(N.CATALOG[+x.dataset.n]); }); $('[data-btn="1"]', d).textContent = `Скласти: ${many(all.filter(on).length)}`; };
          const draw = () => { N.CATALOG.forEach((s, i) => { boxes[i].innerHTML = s.rows.filter(shown).map((r) => `<label class="chk"><input type="checkbox" data-id="${r.id}"${on(r) ? " checked" : ""}><span>${esc(r.t)} <small class="muted">${esc(N.termText({ term: N.rowTerm(r, naf), art: r.art }))}</small></span></label>`).join(""); }); count(); };
          $("#npick", d).onchange = (e) => { if (e.target.dataset.id) { mine.set(e.target.dataset.id, e.target.checked); count(); } };
          $("#nnaf", d).onchange = (e) => { naf = !!e.target.value; draw(); };
          draw();
        });
    }
    // таблиця з буфера обміну: Word і Excel кладуть туди HTML, у якому видно межі клітинок; клітинка на кілька колонок чи рядків займає свої місця
    function cellsOf(html) {
      const d = new DOMParser().parseFromString(html, "text/html"), out = [];
      $$("sup", d).forEach((x) => { if (/^[\d*\s)]+$/.test(x.textContent)) x.remove(); });                        // виноски
      $$("br, p, div, li", d).forEach((x) => x.after(" "));
      for (const t of $$("table", d).filter((x) => !$("table", x))) {
        const open = [];
        for (const tr of t.rows) {
          const row = [];
          let i = 0;
          const past = () => { while (open[i] > 0) { open[i]--; row[i++] = ""; } };
          for (const c of tr.cells) { past(); for (let k = 0; k < c.colSpan; k++, i++) { row[i] = k ? "" : c.textContent; open[i] = c.rowSpan - 1; } }
          past();
          out.push(row);
        }
      }
      return out;
    }
    function pasteDialog() {
      const was = rec();
      let got = { sec: [], got: 0, bad: [] }, html = null, mine = false;
      A.dialog("Вставити номенклатуру", `<p class="help">Відкрийте свою номенклатуру у Word чи Excel, виділіть таблицю, скопіюйте (Ctrl+C) і вставте сюди (Ctrl+V). У першій графі має бути індекс, наприклад 01-05.</p>
        <textarea id="ntext" class="plainta" rows="6" aria-label="Таблиця номенклатури"></textarea><div id="nres" role="status"></div><div class="fgrid" id="nnaff" hidden style="margin-top:12px">${nafHTML(was && was.naf)}</div>
        ${was ? `<div class="issue warn" style="margin-top:12px"><i class="dot"></i><div>Теперішній перелік справ на ${ui.ny} рік буде замінено.</div></div>` : ""}`,
      [{ label: "Скасувати" }, { label: was ? "Замінити" : "Додати", cls: "primary", action: async () => {
        if (!got.got) throw new Error("Жодної справи не знайдено. Скопіюйте саму таблицю: у першій графі має бути індекс, наприклад 01-05.");
        await put(keep(Object.assign(N.blank(ui.ny, $("#nnaf", dlg).value), { sec: got.sec })));
        A.toast(`Додано ${cnt(got.got, "справу", "справи", "справ")}`);
      } }], (d) => {
        const show = (list) => {
          const l = list.filter((r) => r.length), first = () => got.sec[0].rows[0];
          got = N.read(l);
          $("#msg", d).textContent = "";
          $("#nnaff", d).hidden = !got.got;
          if (got.got && !mine) $("#nnaf", d).value = got.naf ? "1" : "";
          $("#nres", d).innerHTML = got.got ? `<p><b>Знайдено ${cnt(got.got, "справу", "справи", "справ")}</b> у ${cnt(got.sec.length, "розділі", "розділах", "розділах")}.</p><p class="muted small">Перша: ${esc(`${M.caseIx(got.sec[0], first())} ${first().t} — ${N.termText(first()) || "строку не видно"}`)}</p>${got.bad.length ? `<p class="err-text small">Не розібрано ${cnt(got.bad.length, "рядок", "рядки", "рядків")}: ${esc(got.bad.slice(0, 4).join(" / "))}. Додайте ці справи потім.</p>` : ""}`
            : $("#ntext", d).value.trim() ? '<p class="err-text">Справ не видно. Скопіюйте саму таблицю, з індексами в першій графі.</p>' : "";
        };
        $("#ntext", d).addEventListener("paste", (e) => { const h = e.clipboardData && e.clipboardData.getData("text/html"), l = h ? cellsOf(h) : []; html = l.length && N.read(l).got ? l : null; });
        $("#ntext", d).addEventListener("input", (e) => { const l = html; html = null; show(l || N.table(e.target.value)); });
        $("#nnaf", d).onchange = () => { mine = true; };
        $("#ntext", d).focus();
      });
    }

    // ---------- реквізити, куди що підшивати, кількість справ ----------
    function setDialog() {
      const R = rec(), sec = A.C.sec || {}, who = R.who.n ? R.who : { p: sec.post, n: sec.name }, three = (k, l, x) => `${inp(`${k}n`, l, x.n, { pick: "people", half: true })}${inp(`${k}p`, "Посада", V.cap(x.p || ""), { pick: "posts", of: x.n, free: true, half: true })}`;
      A.dialog("Реквізити номенклатури", `<div class="fgrid"><fieldset class="pick full"><legend>Схвалила експертна комісія ліцею</legend><div class="fgrid">${inp("ned", "Дата протоколу", R.ek.d, { type: "date", half: true })}${inp("nen", "Номер протоколу", R.ek.n, { half: true })}</div></fieldset>
        <fieldset class="pick full"><legend>Погоджено</legend><div class="fgrid">${inp("npt", "Ким", R.po.t, { pick: "agree", free: true })}${inp("npd", "Дата протоколу", R.po.d, { type: "date", half: true })}${inp("npn", "Номер протоколу", R.po.n, { half: true })}</div><small class="tip">Погоджують раз на п'ять років або коли перелік справ суттєво змінився. Якщо погодження ще діє, впишіть його дату й номер.</small></fieldset>
        <fieldset class="pick full"><legend>Затвердив директор</legend><div class="fgrid">${inp("nd", "Дата", R.date, { type: "date", half: true })}${inp("nn", "Номер", R.n, { half: true })}</div></fieldset>
        <fieldset class="pick full"><legend>Хто підписує</legend><div class="fgrid">${three("nw", "Відповідальний за діловодство", who)}${three("na", "Відповідальний за архів", R.arh)}</div></fieldset>
        ${nafHTML(R.naf)}<label class="field"><span>Скільки вільних номерів лишати в кінці кожного розділу</span><input type="number" id="nres" min="0" max="9" value="${Number(R.res) || 0}"></label></div>`,
      [{ label: "Скасувати" }, { label: "Зберегти", cls: "primary", action: async () => {
        const naf = !!$("#nnaf", dlg).value, p = (k) => ({ p: V.lowFirst(val(`#${k}p`)), n: V.proper(val(`#${k}n`)) }), num = (id) => val(id).replace(/^№\s*/, "");
        const next = { ek: { d: val("#ned"), n: num("#nen") }, po: { t: val("#npt") || R.po.t, d: val("#npd"), n: num("#npn") }, date: val("#nd"), n: num("#nn"), who: p("nw"), arh: p("na"), res: Math.max(0, Math.min(9, Number(val("#nres")) || 0)) };
        await save((n) => { const x = Object.assign({}, n, next); return naf === x.naf ? x : N.setNaf(x, naf); });
        A.toast("Збережено");
      } }], (d) => { for (const k of ["nw", "na"]) $(`#${k}n`, d).addEventListener("change", (e) => { const n = V.proper(e.target.value), el = $(`#${k}p`, d), post = A.C.postOf(n); el.dataset.of = n; if (post) el.value = V.cap(post); }); });
    }
    function linksDialog() {
      const R = rec(), all = N.flat(R), of = (k) => (all.find((x) => (x.r.k || []).includes(k)) || {}).ix || "", list = all.map((x) => [x.ix, `${x.ix} ${x.r.t}`.slice(0, 110)]);
      const sel = (x) => `<label class="field"><span>${esc(x.name)}</span><select data-k="${x.id}">${opt("", "—", of(x.id))}${list.map(([v, l]) => opt(v, l, of(x.id))).join("")}</select></label>`;
      A.dialog("Куди що підшивати", `<p class="help">Індекс цієї справи сторінка підставлятиме в листи, а в журналах наказів нагадуватиме, у яку папку покласти документ.</p>${N.LINKS.map((g) => (g.h === "Журнали" ? `<details class="kc"><summary><b>Самі журнали реєстрації</b></summary><div class="fgrid">${g.items.map(sel).join("")}</div></details>` : `<fieldset class="pick full" style="margin-top:12px"><legend>${g.h}</legend>${g.items.map(sel).join("")}</fieldset>`)).join("")}`,
        [{ label: "Скасувати" }, { label: "Зберегти", cls: "primary", action: async () => { const v = $$("[data-k]", dlg).map((el) => [el.dataset.k, el.value]).filter(([k, ix]) => ix !== of(k)); await save((n) => Object.assign({}, v.reduce((x, [k, ix]) => N.link(x, k, ix), n), { lk: 1 })); A.toast("Збережено"); } }]);
    }
    function countDialog() {
      const R = rec(), fresh = !N.summary(R).some, y = R.y, num = (k, ix, v, l) => `<input type="number" min="0" max="999" inputmode="numeric" data-${k}="${esc(ix)}" value="${v == null ? "" : v}" aria-label="${l}: ${esc(ix)}">`;
      A.dialog(`Скільки справ заведено, ${y} рік`, `<p class="help">Наприкінці року впишіть, скільки папок, томів чи журналів заведено в кожній справі, і скільки з них ведете далі. Не заводили — 0. Із цього складається підсумковий запис.</p>${fresh ? `<div class="issue"><i class="dot"></i><div>Для початку всюди стоїть 1, а де журнал на цій сторінці за ${y} рік порожній — 0. Перевірте.</div></div>` : ""}
        <table class="data ncnt"><thead><tr><th>Індекс</th><th>Справа</th><th>Заведено</th><th>Переходить</th></tr></thead><tbody>${N.flat(R).map(({ r, ix }) => `<tr><td><b>${esc(ix)}</b></td><td>${esc(r.t)}</td><td>${num("q", ix, r.q == null && fresh ? N.likely(A.J, r, y) : r.q, "Заведено")}</td><td>${num("r", ix, r.q2, "Переходить на наступний рік")}</td></tr>`).join("")}</tbody></table>`,
      [{ label: "Скасувати" }, { label: "Зберегти", cls: "primary", action: async () => {
        const by = {}, v = (el) => (el.value.trim() === "" ? null : Math.max(0, Math.round(Number(el.value)) || 0));
        $$("[data-q]", dlg).forEach((el) => { by[el.dataset.q] = { q: v(el), q2: 0 }; });
        $$("[data-r]", dlg).forEach((el) => { by[el.dataset.r].q2 = v(el) || 0; });
        const bad = Object.keys(by).find((ix) => by[ix].q2 > (by[ix].q || 0));
        if (bad) throw new Error(`${bad}: переходить більше, ніж заведено.`);
        const x = await save((n) => N.setCounts(n, by)), all = x && N.summary(x).rows[3];
        if (all) A.toast(`Усього справ: ${all.all}${all.go ? `, переходить ${all.go}` : ""}. Підсумковий запис — в кінці номенклатури.`, 6000);
      } }]);
    }
    function labelsDialog() {
      const R = rec(), all = N.flat(R), list = () => { const v = $("#nls", dlg).value; return v === "all" ? all : all.filter((x) => String(x.si) === v); };
      A.dialog("Наліпки на папки", `<p class="help">По дві в ряд, розрізати за лініями. Одну наліпку можна надрукувати з меню справи.</p><label class="field"><span>Для яких справ</span><select id="nls">${opt("all", `усі, ${all.length}`, "all")}${R.sec.map((s, i) => opt(String(i), `${s.i}. ${s.t}, ${s.rows.length}`, "all")).join("")}</select></label>`,
        [{ label: "Скасувати" }, { label: "Word", action: () => A.word(N.labels(R, A.S, list()), `Наліпки ${ui.ny}`) }, { label: "Друкувати", cls: "primary", action: () => A.printDoc(N.labels(R, A.S, list())) }]);
    }
    async function renumber() {
      const R = rec(), n = N.moved(R), used = A.J.letters.filter((r) => r.y === R.y && r.ix).length;
      if (!n) { A.toast("Номери вже йдуть підряд"); return; }
      if (await A.ask("Перенумерувати підряд?", `<p>Індекс зміниться у ${cnt(n, "справи", "справ", "справ")}.${M.isDate(R.date) ? " <b>Номенклатуру вже затверджено.</b>" : ""}${used ? ` У журналі листів уже є ${cnt(used, "документ", "документи", "документів")} за ${R.y} рік з індексами справ: у них лишаться старі.` : ""}</p>`, "Перенумерувати")) await save(N.renumber);
    }
    async function dropAll() {
      const R = rec();
      if (await A.ask(`Вилучити номенклатуру на ${R.y} рік?`, `<p>Зникне весь перелік: ${many(N.size(R))}. Накази й листи лишаться.</p>`, "Вилучити", "danger")) await St.change((j) => M.drop(j, "noms", R.id, Date.now()));
    }
    const doc = () => (rec() ? N.doc(rec(), A.S, A.C) : null);
    // з грудня до кінця лютого нагадуємо, поки номенклатури на новий рік не затверджено
    function late() {
      const day = A.C.today.slice(5), dec = day >= "12-01", y = Number(A.C.today.slice(0, 4)) + (dec ? 1 : 0), n = M.nom(A.J, y);
      return (dec || day < "03-01") && A.J.noms.length && !(n && M.isDate(n.date)) ? (dec ? `Номенклатуру на ${y} рік затверджують до 20 грудня` : `Номенклатуру на ${y} рік ще не затверджено`) : "";
    }

    const ACT = {
      nomPrint: () => A.printDoc(doc()), nomWord: () => A.word(doc(), name()), nomAdd: () => caseDialog({ si: 0 }), nomRow: (b) => caseDialog({ ix: b.dataset.ix }), nomMenu: menu, nomSec: secMenu,
      nomSet: setDialog, nomLinks: linksDialog, nomCount: countDialog, nomNum: renumber, nomAll: () => { ui.nall = true; A.render(); },
      nomArts: async () => { const n = N.oldArts(rec()).length; await save(N.fixArts); A.toast(`Номери статей виправлено: ${many(n)}`); },
      nomMake: makeDialog, nomPaste: pasteDialog, nomNext: takeLast,
      nomMore: (b) => A.openMenu(b, [["Реквізити: хто й коли затвердив", setDialog], ["Куди що підшивати", linksDialog], ["Скільки справ заведено", countDialog], ["Наліпки на папки", labelsDialog], ["Завантажити Excel", () => A.excel(N.sheets(rec(), A.S), name())], ["Перенумерувати підряд", renumber], "-", ["Вставити іншу замість цієї", pasteDialog], ["Вилучити номенклатуру", dropAll]]),
    };
    return { view, input, change, doc, late, ACT };
  }
  window.SekretarSpravyUI = { create };
})();
