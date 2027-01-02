/*
 * Вкладка «Згоди» сторінки «Секретар»: надрукувати бланк згоди на оприлюднення даних і фото, позначити, хто підписав, що дозволив, а хто відмовився чи відкликав.
 * Тексти бланків, стани й реєстр — SekretarZgody (zgody.js). Журнал, вікна, меню й друк — ті самі, що в наказів: їх передає app.js.
 *
 * SekretarZgodyUI.create(A) → { view, input(поле), change(поле), doc — реєстр для Ctrl+P, due — скільки згод відкликано чи прострочено, а дані ще на сайті, ACT }
 */
(function () {
  "use strict";
  function create(A) {
    const M = window.Sekretar, V = M.V, Z = window.SekretarZgody, Sp = window.SekretarSpysky, { ui, main, dlg, $, $$, esc, opt, cnt, St } = A;
    const today = () => A.C.today, rec = (id) => A.J.zgody.find((r) => r.id === id), many = (n) => cnt(n, "бланк", "бланки", "бланків"), due = () => Z.toRemove(A.J.zgody, today()).length;
    const AWAY = "Цю згоду щойно вилучили в іншому місці.";
    // змінити запис: зміни накладаємо на той, що в журналі зараз
    const save = (id, more) => St.change((j) => { const r = j.zgody.find((x) => x.id === id); if (!r) throw new Error(AWAY); return M.put(j, "zgody", Object.assign({}, r, more), Date.now()); });

    // ---------- вкладка ----------
    function view() {
      main.innerHTML = `<div class="page">${A.tabs()}<section class="panel"><h2>Нова згода</h2><p class="lead">Бланк на дозвіл оприлюднити фото й дані на сайті ліцею. Надрукуйте, дайте підписати, а тоді позначте нижче, що дозволено.</p>
        <div class="tplb zk">${Z.KINDS.map((k) => `<button type="button" class="btn" data-a="zNew" data-k="${k.id}" title="${esc(k.hint)}">${esc(k.name)}</button>`).join("")}</div>
        <p class="help">За дитину до 18 років підписують батьки, бажано обоє. Дитина теж ставить підпис, що не заперечує. Із 18 років учень підписує сам.</p></section>
        <section class="panel" id="zreg"><div class="sechead"><h2>Реєстр згод</h2>${A.J.zgody.length ? `<label class="field inline"><span>Стан</span><select id="zst">${opt("all", "усі", ui.zs)}${Object.keys(Z.STATE).map((k) => opt(k, Z.STATE[k][0].toLowerCase(), ui.zs)).join("")}</select></label><input id="zq" type="search" placeholder="Пошук: прізвище, клас, подія" aria-label="Пошук у реєстрі згод" value="${esc(ui.zq)}"><div class="secacts"><button type="button" class="btn" data-a="zPrint">Друкувати реєстр</button><button type="button" class="btn" data-a="zExcel">Excel</button></div>` : ""}</div>
        ${issuesHTML()}<div id="zrows"></div></section></div>`;
      rows();
    }
    function issuesHTML() {
      const out = Z.toRemove(A.J.zgody, today()), no = Z.noConsent(A.J, A.D.staff, today()), names = (l) => `${l.slice(0, 5).map((n) => V.short(n)).join(", ")}${l.length > 5 ? ` і ще ${l.length - 5}` : ""}`, list = [];
      for (const r of out.slice(0, 4)) list.push(["error", `${V.short(r.name)}: ${Z.state(r, today()) === "off" ? "згоду відкликано" : "строк згоди минув"}. Приберіть (${Z.names(r.wh.filter((k) => !r.ex.includes(k)))}): ${Z.names(r.it.filter((k) => !r.ex.includes(k)))}.`, "zGone", r.id, "Уже прибрано"]);
      if (out.length > 4) list.push(["error", `Ще ${cnt(out.length - 4, "людина", "людини", "людей")}, чиї дані треба прибрати: виберіть вище стан «відкликано» або «строк минув».`]);
      if (no.length) list.push(["warn", `Фото на сайті є, а підписаної згоди в реєстрі немає: ${names(no)}.`, "zStaff", "", "Скласти згоду"]);
      return list.length ? `<div class="issues warns">${list.map(([c, t, a, id, l]) => `<div class="issue ${c}"><i class="dot"></i><div>${esc(t)}${a ? ` <button type="button" class="lnk" data-a="${a}" data-id="${id}">${l}</button>` : ""}</div></div>`).join("")}</div>` : "";
    }
    const shown = () => Z.sorted(Z.find(A.J.zgody.filter((r) => ui.zs === "all" || Z.state(r, today()) === ui.zs), ui.zq, today()));
    function rows() {
      const list = shown();
      $("#zrows").innerHTML = list.length ? `<table class="data jr zt"><thead><tr><th>Кому</th><th>Для чого</th><th>Стан</th><th></th></tr></thead><tbody>${list.slice(0, ui.shown).map(rowHTML).join("")}</tbody></table>${list.length > ui.shown ? `<div class="nextbar"><button type="button" class="btn" data-a="zMore">Показати ще ${Math.min(60, list.length - ui.shown)}</button></div>` : ""}`
        : `<p class="muted">${A.J.zgody.length ? "Нічого не знайдено." : "Тут з'являться люди, для яких ви надрукували бланк."}</p>`;
    }
    const link = (a, r, l) => `<button type="button" class="lnk small" data-a="${a}" data-id="${r.id}" aria-label="${l}: ${esc(r.name)}">${l}</button>`;
    function rowHTML(r) {
      const s = Z.state(r, today()), ok = Z.allowed(r, today()), ex = r.st === "yes" ? Z.names(r.ex) : "";
      return `<tr><td class="jt"><button type="button" class="lnk" data-a="zMark" data-id="${r.id}">${esc(r.name)}</button><small>${esc(r.sub ? (Z.kind(r.k).staff ? r.sub : `${r.sub} клас`) : "")}</small></td><td class="jt">${esc(Z.about(r))}<small>${esc(M.isDate(r.tm) ? `діє до ${M.dmy(r.tm)}` : Z.term(r))}${r.note ? `. ${esc(r.note)}` : ""}</small></td>
        <td class="jw"><span class="tag ${Z.STATE[s][1]}">${Z.STATE[s][0]}</span>${M.isDate(r.d) && s !== "wait" ? ` ${M.dmy(r.d)}` : ""}${ok.length ? `<small>Можна: ${esc(Z.names(ok))}</small>` : ""}${ex ? `<small class="err-text">Не можна: ${esc(ex)}</small>` : ""}${r.rm ? "<small>Дані прибрано</small>" : ""}<div class="zl">${link("zDoc", r, "Надрукувати бланк")}${r.st === "yes" ? link("zAgain", r, "Підписати знову") : r.st ? "" : link("zDrop", r, "Вилучити")}</div></td>
        <td class="ja"><button type="button" class="btn small ghost" data-a="zMenu" data-id="${r.id}" aria-haspopup="menu" aria-label="Дії зі згодою: ${esc(r.name)}">⋯</button></td></tr>`;
    }
    const input = (el) => { if (el.id !== "zq") return false; ui.zq = el.value; ui.shown = 60; rows(); return true; };
    function change(el) { if (el.id !== "zst") return false; ui.zs = el.value; ui.shown = 60; rows(); return true; }

    // ---------- новий бланк ----------
    const checks = (all, on, name) => all.map(([k, l]) => `<label class="chk"><input type="checkbox" data-${name}="${k}"${on.includes(k) ? " checked" : ""}> <span>${esc(l)}</span></label>`).join("");
    const picks = (name) => $$(`[data-${name}]`, dlg).filter((x) => x.checked).map((x) => x.dataset[name]);
    const typed = () => [...new Set($("#zwho", dlg).value.split("\n").map((s) => V.proper(s.trim())).filter(Boolean))];
    function newDialog(k, names) {
      const t = Z.kind(k), b = Z.create(k, A.C), kids = A.J.pupils, cls = [...new Set([...A.C.classes.map((c) => c.name), ...kids.map((p) => p.cls).filter(Boolean)])].sort(M.byClass);
      const area = `<textarea id="zwho" class="plainta" rows="3" placeholder="Порожньо — бланк, який заповнять від руки">${esc((names || []).join("\n"))}</textarea>`;
      // люди з поля: працівникові — посада, учневі — клас і чи є йому вже 18
      const people = () => typed().map((name) => { if (t.staff) return { name, sub: A.C.postOf(name) }; const p = kids.find((x) => V.proper(x.name) === name) || {}; return { name, sub: p.cls || $("#zcls", dlg).value, own: M.isDate(p.born) ? Z.adult(p.born, today()) : $("#zown", dlg).checked }; });
      function base() {
        const it = picks("it"), wh = picks("wh"), what = t.what ? Z.clean($("#zwhat", dlg).value) : "", tm = $("#ztm", dlg).value === "d" ? $("#ztd", dlg).value : "";
        if (!it.length) throw new Error("Позначте, які дані оприлюднювати.");
        if (!wh.length) throw new Error("Позначте, де їх оприлюднювати.");
        if (t.need && !what && typed().length) throw new Error(`Впишіть: ${t.what.toLowerCase()}. Людина має знати, на що погоджується.`);
        if ($("#ztm", dlg).value === "d" && !(M.isDate(tm) && tm >= today())) throw new Error("Дата, до якої діє згода, має бути не раніше сьогодні.");
        return Object.assign({}, b, { it, wh, what, tm });
      }
      // імен немає — порожній бланк, у реєстр нічого не пишемо
      async function make(out) {
        const x = base(), ppl = people();
        if (!ppl.length) { out([Object.assign({}, x, { name: "", sub: t.staff ? "" : $("#zcls", dlg).value, own: !t.staff && $("#zown", dlg).checked })], "Згода, бланк"); return true; }
        const short = ppl.find((q) => !q.name.includes(" "));
        if (short) throw new Error(`«${short.name}»: впишіть прізвище й ім'я повністю.`);
        let got;
        await St.change((j) => { got = Z.plan(j, x, ppl, today(), M.newId); const at = Date.now(); return got.list.reduce((y, r) => M.put(y, "zgody", r, at), j); });
        const skip = got.skip.map((r) => V.short(r.name)).join(", ");
        if (!got.list.length) throw new Error(`Згоду на це вже підписано: ${skip}.`);
        A.render();
        out(got.list, got.list.length === 1 ? `Згода ${V.short(got.list[0].name)}` : `Згоди, ${many(got.list.length)}`);
        A.toast(`У реєстрі: ${many(got.list.length)}, чекаємо підпису.${skip ? ` Пропущено, бо вже підписано: ${skip}.` : ""}`, 6000);
        return true;
      }
      A.dialog(`Згода: ${t.name.toLowerCase()}`, `<div class="fgrid"><label class="field"><span>${t.staff ? "Працівники" : "Учні"}, кожен з нового рядка</span>${A.picked(area, t.staff ? "people" : "pupils", { multi: "line" })}</label>
        ${t.staff ? "" : `<label class="field half"><span>Клас${kids.length ? ", якщо учня немає в списку" : ""}</span><select id="zcls">${opt("", "—", "")}${cls.map((c) => opt(c, c, "")).join("")}</select></label>${kids.length ? `<label class="field half"><span>Додати всіх учнів класу</span><select id="zall">${opt("", "—", "")}${[...new Set(kids.map((p) => p.cls).filter(Boolean))].sort(M.byClass).map((c) => opt(c, c, "")).join("")}</select></label>` : ""}
        <label class="chk"><input type="checkbox" id="zown"> <span>Учневі вже є 18, підписує сам</span></label>`}
        ${t.what ? `<label class="field"><span>${t.what}</span>${A.picked(`<input id="zwhat" autocomplete="off" placeholder="${esc(t.ph)}">`, "zwhat", { of: k, free: true })}</label>` : ""}</div><p class="tip" id="zhint" hidden></p>
        <div class="zcols"><fieldset><legend>Які дані</legend>${checks(Z.ITEMS.filter(([x]) => t.can.includes(x)), b.it, "it")}</fieldset><fieldset><legend>Де</legend>${checks(Z.WHERE, b.wh, "wh")}</fieldset></div>
        <div class="fgrid"><label class="field half"><span>Скільки діє</span><select id="ztm">${opt("", t.staff ? "поки працює в ліцеї" : "поки навчається в ліцеї", b.tm ? "d" : "")}${opt("d", "до дати", b.tm ? "d" : "")}</select></label><label class="field half" id="ztf"${b.tm ? "" : " hidden"}><span>Дата</span><input type="date" id="ztd" value="${b.tm || `${M.endYear(today())}-08-31`}"></label></div>
        <p class="help">У бланку біля кожного пункту людина сама позначить «так» або «ні».${t.staff ? " Ім'я й посаду працівника ліцей оприлюднює без згоди, за законом «Про освіту»." : " Не публікуйте того, що видає місце служби рідних дитини."}</p>`,
      [{ label: "Скасувати" }, { label: "Word", action: () => make((l, name) => A.word(Z.doc(l, A.S), name)) }, { label: "Друкувати", cls: "primary", action: () => make((l) => A.printDoc(Z.doc(l, A.S))) }], (d) => {
        const hint = () => {
          const l = people(), un = t.staff && A.C.staff.length ? l.filter((q) => !A.C.staff.some((p) => p.name === q.name)).map((q) => q.name) : [], own = l.filter((q) => q.own).length, none = t.staff ? 0 : l.filter((q) => !q.sub).length, h = $("#zhint", d);
          h.textContent = [un.length ? `Серед працівників на сайті немає: ${un.join(", ")}. Перевірте, чи правильно вписано.` : "", none ? `Без класу: ${none}. Його впишуть від руки.` : "", own ? `Уже є 18, підписують самі: ${own}.` : ""].filter(Boolean).join(" ");
          h.hidden = !h.textContent;
        };
        const box = $(".db", d);                                   // вікно спільне для всіх діалогів, а його вміст щоразу новий
        box.oninput = box.onchange = (e) => {
          if (e.target.id === "zall" && e.target.value) { const c = e.target.value; $("#zwho", d).value = [...new Set([...typed(), ...kids.filter((p) => p.cls === c).map((p) => p.name).sort((x, y) => x.localeCompare(y, "uk"))])].join("\n"); e.target.value = ""; }
          if (e.target.id === "ztm") $("#ztf", d).hidden = e.target.value !== "d";
          hint();
        };
        hint();
      });
    }

    // ---------- позначити, що підписано ----------
    function markDialog(id, st) {
      const r = rec(id), was = st || r.st || "yes", lab = new Map([...Z.ITEMS, ...Z.PLACES].map(([k, l]) => [k, l])), all = [...r.it, ...r.wh];
      A.dialog(r.name, `<p class="help">${esc(Z.about(r))}</p><div class="fgrid"><label class="field half"><span>Що сталося</span><select id="zms">${opt("", "чекаємо підпису", was)}${opt("yes", "підписали згоду", was)}${opt("no", "відмовилися", was)}${opt("off", "відкликали згоду", was)}</select></label><label class="field half" id="zmdf"><span>Дата</span><input type="date" id="zmd" value="${esc(r.st === was && r.d ? r.d : today())}"></label></div>
        <fieldset id="zmf"><legend>Що дозволили («так» у бланку)</legend>${all.map((k) => `<label class="chk"><input type="checkbox" data-ok="${k}"${r.ex.includes(k) ? "" : " checked"}> <span>${esc(lab.get(k) || k)}</span></label>`).join("")}</fieldset>
        <label class="chk" id="zmr" hidden><input type="checkbox" id="zrm"${r.rm ? " checked" : ""}> <span>Дані вже прибрано із сайту та інших місць</span></label>
        <label class="field"><span>Примітка</span><input id="zmn" autocomplete="off" placeholder="чому підпис один, де лежить бланк" value="${esc(r.note)}"></label>`,
      [{ label: "Скасувати" }, { label: "Зберегти", cls: "primary", action: async () => {
        const s = $("#zms", dlg).value, d = s ? $("#zmd", dlg).value : "", ex = s === "yes" ? all.filter((k) => !picks("ok").includes(k)) : s === "off" ? r.ex : [];
        if (s && !M.isDate(d)) throw new Error("Вкажіть дату.");
        if (d > today()) throw new Error("Ця дата ще не настала.");
        if (s === "yes" && r.it.every((k) => ex.includes(k))) throw new Error("Жодних даних не дозволено. Виберіть «відмовилися».");
        if (s === "yes" && r.wh.every((k) => ex.includes(k))) throw new Error("Не дозволено жодного місця. Виберіть «відмовилися».");
        await save(id, { st: s, d, ex, note: $("#zmn", dlg).value.trim(), rm: s === "off" && $("#zrm", dlg).checked ? 1 : 0 });
        A.render();
      } }], (d) => { const f = () => { const s = $("#zms", d).value; $("#zmf", d).hidden = s !== "yes"; $("#zmdf", d).hidden = !s; $("#zmr", d).hidden = s !== "off"; }; $("#zms", d).onchange = f; f(); });
    }
    async function again(id) {
      const r = rec(id);
      if (!(await A.ask("Підписати знову?", `<p>${esc(r.name)}: ${esc(Z.about(r))}.</p><p>Якщо підписаний бланк загубили чи зіпсували, сторінка надрукує такий самий. Запис у реєстрі лишиться той самий, але знову чекатиме підпису.</p>`, "Надрукувати"))) return;
      await save(id, Z.again(r)); A.render(); A.printDoc(Z.doc([rec(id)], A.S));
    }
    async function drop(id) {
      const r = rec(id);
      if (await A.ask("Вилучити згоду з реєстру?", `<p>${esc(r.name)}: ${esc(Z.about(r))}.</p>${r.st ? "<p>Підписаний бланк зберігайте далі: він доводить, що дозвіл був.</p>" : "<p>Якщо бланк уже роздали, заберіть його.</p>"}`, "Вилучити", "danger")) { await St.change((j) => M.drop(j, "zgody", id, Date.now())); A.render(); }
    }
    const doc = () => Z.regDoc(shown(), A.S, today());
    const ACT = {
      zNew: (b) => newDialog(b.dataset.k), zStaff: () => newDialog("staff", Z.noConsent(A.J, A.D.staff, today())), zMark: (b) => markDialog(b.dataset.id), zDoc: (b) => A.printDoc(Z.doc([rec(b.dataset.id)], A.S)), zAgain: (b) => again(b.dataset.id), zDrop: (b) => drop(b.dataset.id), zMore: () => { ui.shown += 60; rows(); },
      zGone: async (b) => { await save(b.dataset.id, { rm: 1 }); A.render(); }, zPrint: () => A.printDoc(doc()), zExcel: () => A.excel(Z.regSheet(shown(), today()), `Реєстр згод ${today()}`),
      zMenu: (b) => { const r = rec(b.dataset.id); A.openMenu(b, [["Позначити підпис", () => markDialog(r.id, "yes")], ["Відмовилися", () => markDialog(r.id, "no")], r.st === "yes" ? ["Відкликали згоду", () => markDialog(r.id, "off")] : null, r.st === "yes" ? ["Загубили: підписати знову", () => again(r.id)] : null, "-", ["Надрукувати бланк", () => A.printDoc(Z.doc([r], A.S))], ["Бланк у Word", () => A.word(Z.doc([r], A.S), `Згода ${V.short(r.name)}`)], "-", ["Вилучити з реєстру", () => drop(r.id)]]); },
    };
    return { view, input, change, doc, due, ACT };
  }
  window.SekretarZgodyUI = { create };
})();
