/*
 * Вкладка «Табель» журналу замін: явки, відсутності й години за місяць, години заміни для бухгалтерії.
 * Розрахунки й документи — tabel.js, книга Excel — xlsx.js; спільні засоби сторінки (A) дає app.js.
 */
(window.ZaminyTabs = window.ZaminyTabs || []).push((A) => {
  "use strict";
  const { Z, ui, esc, cap, plural, $, $$ } = A, B = window.Tabel, num = Z.num;
  const st = (ui.tabel = { ym: "", part: 0, cur: "" }); // місяць, його частина (0 — увесь, 1 — до 15-го, 2 — з 16-го), клітинка з фокусом
  const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  const hours = (n) => `${num(n)} год`;
  const WD = B.WD, WD_LONG = ["понеділок", "вівторок", "середу", "четвер", "п'ятницю", "суботу", "неділю"];

  const span = () => { const [a, b] = Z.monthRange(st.ym); return st.part === 1 ? [a, st.ym + "-15"] : st.part === 2 ? [st.ym + "-16", b] : [a, b]; };
  const data = () => { const [a, b] = span(); return B.report(A.ctx, A.J, a, b, { at: A.timetableOn() }); };
  const people = () => B.people(A.ctx, A.J);
  const person = (name) => people().find((p) => p.name === name);

  // ---------- зміни в журналі ----------
  function setTab(fn, msg) { return A.change((j) => { const tab = JSON.parse(JSON.stringify(j.tab || {})); fn(tab); return Object.assign({}, j, { tab }); }, msg); }
  function setWho(name, fn, msg) { return setTab((t) => { const who = (t.who = t.who || {}), w = (who[name] = who[name] || {}); fn(w); if (!Object.keys(w).length) delete who[name]; }, msg); }
  function setFix(id, d, v) {
    return setTab((t) => { const m = d.slice(0, 7), k = d.slice(8), f = (t.fix = t.fix || {}), rows = (f[m] = f[m] || {}), r = (rows[id] = rows[id] || {}); if (v == null) delete r[k]; else r[k] = v; });
  }

  function open() {
    const today = Z.todayKyiv();
    if (!st.ym) st.ym = (+today.slice(8) <= 5 ? Z.addDays(today.slice(0, 7) + "-01", -1) : today).slice(0, 7); // перші дні місяця зазвичай ще потрібен попередній
    load();
  }
  // чи змінювався розклад протягом місяця: історія семестрів, які він зачіпає
  function load() { const [a, b] = Z.monthRange(st.ym); A.terms().forEach((t) => { if (t.from <= b && t.to >= a) A.loadHist(t); }); }
  function step(n) { const [y, m] = st.ym.split("-").map(Number), k = y * 12 + m - 1 + n; st.ym = `${Math.floor(k / 12)}-${String((k % 12) + 1).padStart(2, "0")}`; load(); A.render(); }

  function bar() {
    const b = (v, t) => `<button type="button" data-act="tb-part" data-key="${v}" aria-pressed="${st.part === v}">${t}</button>`;
    return `<div class="monthpick"><button class="btn icon" type="button" data-act="tb-prev" aria-label="Попередній місяць">‹</button><b>${esc(cap(Z.monthName(st.ym)))}</b><button class="btn icon" type="button" data-act="tb-next" aria-label="Наступний місяць">›</button></div>
      <div class="seg" role="group" aria-label="Частина місяця">${b(0, "Увесь місяць")}${b(1, "1–15")}${b(2, `16–${Z.monthRange(st.ym)[1].slice(8)}`)}</div>`;
  }

  // ---------- вигляд ----------
  function view() {
    const R = data(), S = R.subs, tab = A.J.tab || {}, today = Z.todayKyiv();
    const issue = (level, html) => `<div class="issue ${level}"><span class="dot"></span><span>${html}</span></div>`, lnk = (act, t, key) => `<button class="lnk" type="button" data-act="${act}"${key ? ` data-key="${esc(key)}"` : ""}>${t}</button>`, notes = [];
    const n = R.ask.hours.length;
    if (n) notes.push(issue("warn", `Програма не знає, скільки годин на тиждень ${n === 1 ? "працює" : "працюють"} ${n} ${plural(n, "людина", "людини", "людей")}: ${n > 1 ? "це ті, хто поєднує посади, або" : "людина поєднує посади, або"} уроків у розкладі немає. ${lnk("tb-need", "Впишіть години")}. Це роблять один раз.`));
    if (R.ask.guess.length) notes.push(issue("", `Для ${R.ask.guess.length} ${plural(R.ask.guess.length, "людини", "людей", "людей")} години взято з норми на ставку. Якщо хтось працює не на повну, виправте їх у «${lnk("tb-need", "Посадах і годинах")}», решту ${lnk("tb-ok", "підтвердьте")}.`));
    for (const a of R.ask.why) notes.push(issue("warn", `${esc(Z.shortName(a.t))}, ${esc(rangeText(a))}: ${a.why ? `причину «${esc(a.why)}» не розпізнано, у табелі стоїть «${B.codeOf(a).c}»` : `причини не вказано, тож у табелі стоїть «НЗ» (нез'ясована причина)`}. ${lnk("tb-abs", "Змінити", a.id)}`));
    for (const x of S.long) notes.push(issue("warn", `${esc(Z.shortName(x.t))}: відсутність понад два місяці. Такі заміни оплачують не погодинно, а за тарифікацією (п. 68 і 73 Інструкції № 102).`));
    if (!R.away && !S.rows.length) notes.push(issue("", `У журналі за цей час немає ні відсутніх, ні замін. Якщо хтось хворів, їздив у відрядження чи був у відпустці, додайте це: натисніть на клітинку дня або ${lnk("tb-abs-new", "позначте відсутність")}.`));
    const brk = R.days.filter((x) => x.brk);
    if (brk.length) notes.push(issue("", `${esc(cap(daysText(brk)))} уроків немає (${esc(low(brk[0].brk))}). Вчителям проставлено години за тижневим навантаженням.`));
    if (today >= R.from && today < R.to) notes.push(issue("", "Місяць ще триває: наступні дні проставлено за планом."));
    const hol = R.days.filter((x) => x.wd < 6 && B.holidayOn(x.d));
    if (hol.length) notes.push(issue("", `${esc(cap(hol.map((x) => `${Z.dateShort(x.d)} — ${B.holidayOn(x.d)}`).join(", ")))}: ${tab.hol ? "вихідний" : "робочий день, бо під час воєнного стану святкові дні не вихідні"}. ${lnk("tb-hol", tab.hol ? "Зробити робочим" : "Зробити вихідним")}.`));
    const staff = new Set(R.rows.map((r) => r.name)).size, total = S.total + S.merged;
    return `<section class="panel"><div class="ph2"><h2>Табель обліку робочого часу</h2><span class="muted">${esc(B.spanName(R))}</span><span class="spacer"></span>
        <button class="btn primary" type="button" data-act="tb-doc">Друк і Word…</button><button class="btn" type="button" data-act="tb-xlsx">Excel (.xlsx)</button></div>
      <p class="muted">Явки, відсутності й години для бухгалтерії. Відсутності програма бере з журналу замін, години вчителів — з розкладу уроків.</p>
      <div class="kpis" style="margin:12px 0"><span class="kpi"><b>${R.work}</b> ${plural(R.work, "робочий день", "робочі дні", "робочих днів")}</span><span class="kpi"><b>${staff}</b> ${plural(staff, "працівник", "працівники", "працівників")}</span><span class="kpi"><b>${R.away}</b> ${plural(R.away, "відсутній", "відсутні", "відсутніх")}</span><span class="kpi"><b>${total}</b> ${plural(total, "година заміни", "години заміни", "годин заміни")}</span></div>
      ${notes.length ? `<div class="issues">${notes.join("")}</div>` : ""}</section>
      <section class="panel"><div class="ph2"><h3>Явки за днями</h3><span class="spacer"></span>
        <label class="field inline"><span>Години вчителів</span><select data-act="tb-mode"><option value="">за розкладом уроків</option><option value="avg" ${tab.mode === "avg" ? "selected" : ""}>порівну на 5 днів</option></select></label>
        <button class="btn small" type="button" data-act="tb-add">+ Працівник</button></div>
        ${grid(R)}
        <p class="help small" style="margin-top:10px">${esc(cap(B.legendOf(R).join("; ")))}. Натисніть на клітинку, щоб змінити її, на прізвище — щоб змінити посади й години, на число місяця — щоб зробити день вихідним чи робочим для всіх.${R.off.length ? ` Не в табелі: ${R.off.map((x) => lnk("tb-who", esc(Z.shortName(x)), x)).join(", ")}.` : ""}</p></section>
      ${posPanel(R)}${subsPanel(R)}`;
  }
  const low = (s) => String(s).charAt(0).toLocaleLowerCase("uk-UA") + String(s).slice(1);
  const rangeText = (a) => (a.from === a.to ? Z.dateShort(a.from) : `${Z.dateShort(a.from)} – ${Z.dateShort(a.to)}`);
  function daysText(list) {
    const out = [];
    for (const x of list) { const l = out[out.length - 1]; if (l && Z.addDays(l[1], 1) === x.d) l[1] = x.d; else out.push([x.d, x.d]); }
    return out.map(([a, b]) => (a === b ? Z.dateShort(a) : `${+a.slice(8)}–${Z.dateShort(b)}`)).join(", ");
  }

  function cellTitle(c) {
    if (!c.c && !c.fix) return c.free ? "не його робочий день" : "";
    const t = [c.why, c.part ? `не проведено уроків: ${c.part}` : "", c.fix ? `змінено вручну, за розрахунком: ${B.cellText(c.was) || "порожньо"}` : "", c.c === "ВД" && c.h ? hours(c.h) : ""].filter(Boolean).join("; ");
    return (c.c && c.c !== "Р" ? `${c.c} — ${B.codeInfo(c.c).t}${t ? "; " : ""}` : "") + t;
  }
  function grid(R) {
    const sub = R.subs.rows.length > 0;
    if (!R.rows.some((r) => r.cells.some((_, i) => r.id + R.days[i].d === st.cur))) st.cur = R.rows.length ? R.rows[0].id + R.days[0].d : "";
    const day = (x) => `<th class="${x.work ? "" : "we"}"><button type="button" data-act="tb-day" data-key="${x.d}" aria-haspopup="menu" title="${esc(cap(Z.dateLong(x.d)) + (x.off ? ": " + x.off : ""))}"><b>${x.n}</b>${WD[x.wd - 1]}</button></th>`;
    const cell = (r, c, x) => {
      const cls = [x.work ? "" : "we", c.c && c.c !== "Р" && c.c !== "РВ" ? (B.codeInfo(c.c).w ? "trip" : "abs") : "", c.ask ? "ask" : "", c.fix ? "fix" : "", c.part ? "part" : ""].filter(Boolean).join(" "), t = cellTitle(c), id = r.id + x.d;
      return `<td data-act="tb-cell" data-key="${esc(r.id)}" data-d="${x.d}" tabindex="${id === st.cur ? 0 : -1}"${cls ? ` class="${cls}"` : ""}${t ? ` title="${esc(t)}"` : ""}>${esc(B.cellText(c))}</td>`;
    };
    const row = (r) => `<tr class="${r.first ? "p1" : "p2"}" data-key="${esc(r.id)}"><th class="who">${r.first ? `<button class="lnk" type="button" data-act="tb-who" data-key="${esc(r.name)}" title="${esc(r.name)}">${esc(Z.shortName(r.name))}</button>` : ""}<span>${esc(r.p || "посаду не вказано")}</span></th>${r.cells.map((c, i) => cell(r, c, R.days[i])).join("")}
      <td class="t">${r.days || "—"}</td><td class="t"><b>${r.hours ? num(r.hours) : r.tt || r.week ? "—" : `<button class="lnk hint" type="button" data-act="tb-need" data-key="${esc(r.id)}">?</button>`}</b></td><td class="t m">${esc(B.missText(r))}</td>${sub ? `<td class="t">${r.sub && r.sub.total ? num(r.sub.total) : ""}</td>` : ""}</tr>`;
    return `<div class="tbwrap"><table class="tb"><thead><tr><th class="who">Працівник і посада</th>${R.days.map(day).join("")}<th class="t">Днів</th><th class="t">Год</th><th class="t m">Неявки</th>${sub ? '<th class="t">Заміни</th>' : ""}</tr></thead><tbody>${R.rows.map(row).join("")}</tbody></table></div>`;
  }

  // Посади й години на тиждень: усе на одному екрані, заповнюється підряд
  function posPanel(R) {
    const list = people().filter((p) => !p.off), need = R.ask.hours.length + R.ask.guess.length > 0;
    const rows = list.flatMap((p) => p.rows.map((r, k) => ({ p, r, k, miss: !r.tt && B.weekOf(r) == null, guess: p.guess && !r.tt && r.w != null })));
    const shown = ui.tbAll || !need ? rows : rows.filter((x) => x.miss || x.guess || list.find((p) => p === x.p).rows.some((r) => !r.tt && B.weekOf(r) == null));
    const tt = new Map(R.rows.filter((r) => r.tt).map((r) => [r.name, r.week]));
    const line = ({ p, r, k, miss, guess }) => {
      const id = B.rowId(p.name, r), norm = B.normOf(r.p);
      return `<tr data-key="${esc(id)}" class="${miss ? "miss" : ""}"><td>${k === 0 || !shown.some((x) => x.p === p && x.k < k) ? `<button class="lnk" type="button" data-act="tb-who" data-key="${esc(p.name)}">${esc(p.name)}</button>` : ""}</td><td>${esc(r.p || "посаду не вказано")}</td>
        <td>${r.tt ? `<span class="muted">за розкладом: ${num(tt.get(p.name) || 0)}</span>` : r.d ? `<button class="lnk" type="button" data-act="tb-who" data-key="${esc(p.name)}">${num(B.weekOf(r))} (по днях)</button>` : `<input class="numin" type="text" inputmode="decimal" data-act="tb-w" data-key="${esc(id)}" value="${r.w == null ? "" : num(r.w)}" ${norm ? `placeholder="ставка ${norm}"` : ""} aria-label="Годин на тиждень: ${esc(p.name)}, ${esc(r.p)}">`}</td>
        <td class="small muted">${guess ? "за нормою на ставку, перевірте" : miss ? "впишіть години" : ""}</td></tr>`;
    };
    return `<details class="panel daygrid" data-keep="tbpos" ${ui.tbpos ? "open" : ""}><summary><h3>Посади й години на тиждень</h3><span class="muted small">${R.ask.hours.length ? `не вказано: ${R.ask.hours.length}` : R.ask.guess.length ? `перевірте: ${R.ask.guess.length}` : "усе заповнено"}</span></summary>
      <p class="help" style="margin:10px 0">Посади взято з розділу «Працівники» сайту. Впишіть, скільки годин на тиждень людина працює на кожній посаді: наприклад, пів ставки асистента вчителя — 12,5, вихователя ГПД — 15. Уроки в розкладі програма порахувала сама. Дані зберігаються разом із журналом і на сайт не потрапляють.</p>
      ${need ? `<label class="chk" style="margin-bottom:8px"><input type="checkbox" data-act="tb-all" ${ui.tbAll ? "checked" : ""}> показати всіх, а не лише тих, кого треба перевірити</label>` : ""}
      <div class="scroll"><table class="data rep tbpos"><thead><tr><th>Працівник</th><th>Посада</th><th>Годин на тиждень</th><th></th></tr></thead><tbody>${shown.map(line).join("")}</tbody></table></div>
      ${R.ask.guess.length ? `<div class="row" style="margin-top:10px"><button class="btn" type="button" data-act="tb-ok">Години за нормою правильні</button></div>` : ""}</details>`;
  }

  function subsPanel(R) {
    const S = R.subs, m = S.merged > 0;
    if (!S.rows.length) return "";
    return `<section class="panel"><div class="ph2"><h3>Години заміни</h3><span class="muted">${esc(B.spanName(R))}</span><span class="spacer"></span><button class="btn" type="button" data-act="tb-subs">Друк і Word…</button></div>
      <div class="scroll"><table class="data rep"><thead><tr><th>Вчитель</th><th>Категорія</th>${S.levels.map((x) => `<th class="num">${x}</th>`).join("")}<th class="num">Разом</th>${m ? '<th class="num">В об\'єднаних групах</th>' : ""}<th>Дати</th></tr></thead><tbody>
      ${S.rows.map((r) => `<tr><td class="nowrap" title="${esc(r.name)}">${esc(Z.shortName(r.name))}</td><td>${esc(B.catName(r.cat))}</td>${r.lv.map((x) => `<td class="num">${x || ""}</td>`).join("")}<td class="num"><b>${r.total || "—"}</b></td>${m ? `<td class="num">${r.merged || ""}</td>` : ""}<td class="small muted">${esc(B.datesText(r))}</td></tr>`).join("")}
      <tr><td><b>Разом</b></td><td></td>${S.lv.map((x) => `<td class="num"><b>${x || ""}</b></td>`).join("")}<td class="num"><b>${S.total}</b></td>${m ? `<td class="num"><b>${S.merged}</b></td>` : ""}<td></td></tr></tbody></table></div>
      <p class="help small" style="margin-top:8px">Один урок — одна година, навіть якщо це спільний урок кількох класів.${m ? " «В об'єднаних групах» — вчитель провів урок одразу з обома групами класу, своєю й відсутнього колеги. За роз'ясненням МОН і профспілки (лист від 16.02.2021 № 1/11-1004) таке заняття оплачують як в одній групі, тому до колонки «Разом» ці години не входять." : ""}</p></section>`;
  }

  // ---------- діалоги ----------
  function cellDialog(id, d, typed) {
    const R = data(), r = R.rows.find((x) => x.id === id), i = R.days.findIndex((x) => x.d === d);
    if (!r || i < 0) return;
    const c = r.cells[i], auto = c.fix ? c.was : c, a = A.J.absences.find((x) => x.t === r.name && d >= x.from && d <= x.to), f = c.fix ? (c.c === "" ? "-" : B.codeInfo(c.c).w && c.c !== "ВД" ? "h" : "c") : typed == null ? "" : /\d/.test(typed) ? "h" : "c";
    const autoText = !auto.c ? "порожньо" : auto.c === "Р" ? (auto.h ? hours(auto.h) : "робочий день без уроків") : `${auto.c} — ${B.codeInfo(auto.c).t}`;
    const code = typed && !/\d/.test(typed) ? (B.CODES.find((x) => x.c.startsWith(typed.toLocaleUpperCase("uk-UA"))) || {}).c : c.fix && f === "c" ? c.c : "";
    const rb = (v, html) => `<label class="chk"><input type="radio" name="tcK" value="${v}" ${f === v ? "checked" : ""}><span>${html}</span></label>`;
    A.openDialog(`${Z.shortName(r.name)}: ${Z.dateLong(d)}`, `<p class="small muted" style="margin-bottom:8px">${esc(r.p)}</p>
      <div class="tcell">${rb("", `за розрахунком: <b>${esc(autoText)}</b>${auto.why ? ` <span class="muted">(${esc(auto.why)})</span>` : ""}`)}
      ${rb("h", `інші години: <input class="numin" id="tcH" type="text" inputmode="decimal" value="${esc(typed && /\d/.test(typed) ? typed : c.fix && c.h != null ? num(c.h) : "")}" aria-label="Годин">`)}
      ${rb("c", `позначка: <select id="tcC" aria-label="Позначка">${B.CODES.filter((x) => x.c !== "РВ").map((x) => `<option value="${x.c}" ${x.c === code ? "selected" : ""}>${x.c} — ${esc(x.t)}</option>`).join("")}</select>`)}
      ${rb("-", "порожньо: цього дня не працює")}</div>
      <p class="help" style="margin-top:10px">Лікарняний, відпустку чи відрядження краще внести в журнал: тоді й заміни підберуться, і табель заповниться на всі дні. <button class="lnk" type="button" id="tcAbs">${a ? "Змінити відсутність" : "Позначити відсутність"}</button></p><p id="dlgMsg" class="small" role="status"></p>`,
    [{ label: "Скасувати" }, { label: "Зберегти", cls: "primary", action: submit }], (dl) => {
      const pick = (v) => { $(`input[name="tcK"][value="${v}"]`, dl).checked = true; };
      $("#tcH", dl).addEventListener("input", () => pick("h"));
      $("#tcC", dl).addEventListener("change", () => pick("c"));
      $("#tcH", dl).addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); if (submit() !== false) A.closeDialog(); } });
      $("#tcAbs", dl).addEventListener("click", () => { A.closeDialog(); setTimeout(() => A.absenceDialog(a ? a.id : null, { t: r.name, from: d, to: d }), 0); });
      if (typed && /\d/.test(typed)) { const x = $("#tcH", dl); x.focus(); x.setSelectionRange(x.value.length, x.value.length); }
    });
    function submit() {
      const k = $('input[name="tcK"]:checked').value, raw = $("#tcH").value.trim().replace(",", ".");
      if (k === "h" && !(raw !== "" && +raw >= 0 && +raw <= 24)) { A.dlgMsg("Впишіть число годин від 0 до 24."); return false; }
      setFix(id, d, k === "" ? null : k === "h" ? raw : k === "c" ? $("#tcC").value : "-");
      return true;
    }
  }

  // посади, години, дати роботи й табельний номер однієї людини; name: null — новий працівник, якого немає на сайті
  function personDialog(name) {
    const p = name ? person(name) : { name: "", own: true, off: false, no: "", a: "", z: "", rows: [{ p: "", w: 40 }] };
    if (!p) return;
    const teaches = !!(name && (A.ctx.people.get(name) || {}).teaches), old = p.rows.map((r) => Object.assign({}, r));
    let rows = p.rows.map((r) => Object.assign({}, r, { d: r.d ? r.d.slice() : undefined }));
    const kinds = (r) => [...(teaches ? [["tt", "за розкладом уроків"]] : []), ["w", "годин на тиждень"], ["d", "по днях тижня"]].map(([v, t]) => `<option value="${v}" ${(r.tt ? "tt" : r.d ? "d" : "w") === v ? "selected" : ""}>${t}</option>`).join("");
    const draw = () => {
      $("#pwRows").innerHTML = rows.map((r, i) => `<div class="pwrow" data-i="${i}"><input class="pp" value="${esc(r.p)}" placeholder="посада" maxlength="120" aria-label="Посада"><select class="pk" aria-label="Як рахувати години">${kinds(r)}</select>
        ${r.tt ? `<span class="small muted">уроки рахує програма</span>` : r.d ? `<span class="pd">${WD.map((t, k) => `<label>${t}<input class="numin" data-k="${k}" type="text" inputmode="decimal" value="${r.d[k] ? num(r.d[k]) : ""}" aria-label="Годин у ${WD_LONG[k]}"></label>`).join("")}</span>` : `<input class="numin pw" type="text" inputmode="decimal" value="${r.w == null ? "" : num(r.w)}" ${B.normOf(r.p) ? `placeholder="ставка ${B.normOf(r.p)}"` : ""} aria-label="Годин на тиждень">`}
        ${rows.length > 1 ? `<button class="btn icon ghost" type="button" data-del="${i}" aria-label="Прибрати посаду">×</button>` : ""}</div>`).join("");
    };
    const n = (v) => { const x = Number(String(v).trim().replace(",", ".")); return x > 0 ? x : 0; };
    const read = () => $$(".pwrow").forEach((el) => { const r = rows[+el.dataset.i]; r.p = $(".pp", el).value.trim(); if (r.d) r.d = $$(".pd input", el).map((x) => n(x.value)); else if (!r.tt) { const v = $(".pw", el).value.trim(); if (n(v)) r.w = n(v); else delete r.w; } });
    A.openDialog(name || "Новий працівник", `${name ? "" : `<label class="field"><span>Прізвище, ім'я, по батькові</span><input id="pwName" maxlength="120" autocomplete="off"></label>`}
      <div class="field" style="margin-top:${name ? 0 : 10}px"><span>Посади й години</span><div id="pwRows"></div></div>
      <div class="row" style="margin-top:6px"><button class="btn small" type="button" id="pwAdd">+ Посада</button></div>
      <div class="grid3" style="margin-top:12px"><label class="field"><span>Табельний №</span><input id="pwNo" maxlength="12" value="${esc(p.no)}"></label><label class="field"><span>Працює з</span><input type="date" id="pwA" value="${esc(p.a)}"></label><label class="field"><span>по</span><input type="date" id="pwZ" value="${esc(p.z)}"></label></div>
      <p class="help" style="margin-top:4px">Дати потрібні, лише якщо людину прийняли чи звільнили посеред місяця.</p>
      ${name ? `<label class="chk" style="margin-top:8px"><input type="checkbox" id="pwOff" ${p.off ? "checked" : ""}> не вести в табелі</label>` : `<p class="help" style="margin-top:8px">Тут додають тих, кого немає в розділі «Працівники» сайту: кухаря, техпрацівника, сторожа. На сайті вони не з'являться.</p>`}
      <p id="dlgMsg" class="small" role="status"></p>`,
    [{ label: "Скасувати" }, ...(name && (p.own || (A.J.tab && A.J.tab.who && A.J.tab.who[name])) ? [{ label: p.own ? "Прибрати з табеля" : "Як на сайті", action: () => { setTab((t) => { delete t.who[name]; if (p.own && t.fix) for (const m of Object.values(t.fix)) for (const k of Object.keys(m)) if (k.startsWith(name + "|")) delete m[k]; }, p.own ? "Працівника прибрано з табеля" : "Посади й години — як на сайті"); } }] : []), { label: "Зберегти", cls: "primary", action: submit }], (d) => {
      draw();
      $("#pwAdd", d).addEventListener("click", () => { read(); rows.push({ p: "" }); draw(); const l = $$(".pwrow .pp", d).pop(); l.focus(); });
      $("#pwRows", d).addEventListener("click", (e) => { const b = e.target.closest("[data-del]"); if (b) { e.stopPropagation(); read(); rows.splice(+b.dataset.del, 1); draw(); } });
      $("#pwRows", d).addEventListener("change", (e) => {
        if (!e.target.classList.contains("pk")) return;
        read();
        const r = rows[+e.target.closest(".pwrow").dataset.i], w = B.weekOf(r);
        delete r.tt; delete r.w; delete r.d;
        if (e.target.value === "tt") r.tt = 1; else if (e.target.value === "d") r.d = [0, 1, 2, 3, 4, 5, 6].map((k) => (k < 5 && w ? Math.round(w / 5 * 100) / 100 : 0)); else if (w) r.w = w;
        draw();
      });
      if (!name) $("#pwName", d).focus();
    });
    function submit() {
      read();
      const who = name || $("#pwName").value.trim().replace(/\s+/g, " "), a = $("#pwA").value, z = $("#pwZ").value;
      if (!who) { A.dlgMsg("Впишіть прізвище, ім'я та по батькові."); return false; }
      if (!name && person(who)) { A.dlgMsg("Така людина в табелі вже є."); return false; }
      if (rows.some((r) => !r.p)) { A.dlgMsg("Впишіть посаду."); return false; }
      if (new Set(rows.map((r) => B.rowId("", r))).size < rows.length) { A.dlgMsg("Дві посади названо однаково. Уточніть назву однієї з них."); return false; }
      if (a && z && z < a) { A.dlgMsg("Дата «по» не може бути раніше за «з»."); return false; }
      setTab((t) => {
        const all = (t.who = t.who || {}), w = (all[who] = all[who] || {});
        if (p.own) w.own = 1;
        const put = (k, v) => { if (v) w[k] = v; else delete w[k]; };
        put("no", $("#pwNo").value.trim()); put("a", a); put("z", z); put("off", name && $("#pwOff").checked ? 1 : 0);
        if (p.own || JSON.stringify(rows) !== JSON.stringify(old)) {
          w.rows = rows; delete w.ok;
          if (name && rows.length === old.length) t.fix = B.moveFix(t, name, old.map((r, i) => [r, rows[i]]));
        }
      }, name ? "" : `Додано в табель: ${Z.shortName(who)}`);
      return true;
    }
  }

  function dayMenu(btn, d) {
    const x = data().days.find((q) => q.d === d), own = ((A.J.tab || {}).day || {})[d];
    A.openMenu(btn, [{ label: x.work ? "Зробити вихідним для всіх" : "Зробити робочим для всіх", action: () => setTab((t) => { t.day = t.day || {}; if (own != null) delete t.day[d]; else t.day[d] = x.work ? 0 : 1; }, `${cap(Z.dateLong(d))}: ${x.work ? "вихідний" : "робочий день"} для всіх`) }]);
  }
  function needHours(key) {
    ui.tbpos = true;
    A.render();
    const list = $$("input[data-act='tb-w']", A.main), el = list.find((x) => x.dataset.key === key) || list.find((x) => !x.value) || list[0];
    if (el) { el.closest("details").scrollIntoView({ block: "start" }); el.focus({ preventScroll: false }); }
  }
  function onHours(el) {
    const [name] = el.dataset.key.split("|"), p = person(name), raw = el.value.trim().replace(",", "."), v = Number(raw);
    if (!p) return;
    if (raw && !(v > 0 && v <= 168)) { A.toast("Впишіть число годин на тиждень, напр. 25 або 12,5"); el.value = el.defaultValue; return; }
    setWho(name, (w) => { w.rows = p.rows.map((r) => (B.rowId(name, r) !== el.dataset.key ? r : raw ? { p: r.p, w: v } : { p: r.p })); delete w.ok; });
    el.value = el.defaultValue;
  }

  // ---------- документи ----------
  const fileName = (what, R) => `${what} ${B.spanName(R)}`.replace(/ р\.$/, "");
  const signs = (s) => [{ role: s.signPos, name: s.signName }, { role: s.sign2Pos, name: s.sign2Name }];
  const second = (o) => `<div class="grid2" style="gap:10px;margin-top:6px"><label class="field"><span>Другий підпис: посада (необов'язково)</span><input id="tbS2" value="${esc(o.sign2Pos == null ? "Працівник кадрової служби" : o.sign2Pos)}"></label><label class="field"><span>Ім'я та ПРІЗВИЩЕ</span><input id="tbS2n" value="${esc(o.sign2Name || "")}"></label></div>`;
  const readSecond = (s, v) => { s.sign2Pos = v("#tbS2"); s.sign2Name = v("#tbS2n"); };
  const warnHours = (R) => (R.ask.hours.length ? `<div class="issue warn" style="margin-bottom:10px"><span class="dot"></span><span>Для ${R.ask.hours.length} ${plural(R.ask.hours.length, "людини", "людей", "людей")} не вказано годин на тиждень: у документі буде лише «Р» без годин.</span></div>` : "");
  function docTabel() {
    const R = data(), two = R.days.length > 16;
    A.docDialog({ what: `табель ${B.spanName(R)}`, name: fileName("Табель", R),
      extra: (o) => `${warnHours(R)}${two ? `<fieldset class="pick" style="margin:0 0 10px"><legend>Вигляд</legend><label class="chk"><input type="radio" name="tbHalf" value="" ${o.half ? "" : "checked"}> один рядок на людину, усі дні поспіль</label><label class="chk"><input type="radio" name="tbHalf" value="1" ${o.half ? "checked" : ""}> дві половини місяця, позначки й години окремо, як у формі П-5</label></fieldset>` : ""}`,
      extra2: (o) => second(o) + `<label class="field" style="margin-top:8px"><span>Код ЄДРПОУ (під назвою закладу)</span><input id="tbCode" maxlength="10" value="${esc(o.code == null ? "22100096" : o.code)}"></label>`,
      read: (s, v) => { readSecond(s, v); s.code = v("#tbCode"); if (two) s.half = !!$('input[name="tbHalf"]:checked').value; },
      build: (s) => B.docTabel(R, Object.assign({}, s, { signs: signs(s) })) });
  }
  function docSubs() {
    const R = data();
    A.docDialog({ what: `години заміни ${B.spanName(R)}`, name: fileName("Години заміни", R), extra2: second, read: readSecond, build: (s) => B.docSubs(R, Object.assign({}, s, { signs: signs(s) })) });
  }
  function excel() { const R = data(); A.download(fileName("Табель", R) + ".xlsx", window.ZaminyXlsx.build(B.book(R, A.docSettings())), XLSX); }

  // клітинки табеля: стрілки — рух, Enter — змінити, цифра чи літера — одразу ввести, Delete — повернути розрахунок
  function keydown(e) {
    const c = e.target;
    if (c.dataset && c.dataset.act === "tb-w" && (e.key === "Enter" || e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      const list = $$("input[data-act='tb-w']", A.main), key = (list[list.indexOf(c) + (e.key === "ArrowUp" ? -1 : 1)] || c).dataset.key;
      c.blur();
      const to = $$("input[data-act='tb-w']", A.main).find((x) => x.dataset.key === key);
      if (to && key !== c.dataset.key) { to.focus(); to.select(); }
      return;
    }
    if (!c.dataset || c.dataset.act !== "tb-cell" || e.ctrlKey || e.metaKey || e.altKey) return;
    const tr = c.parentNode, cells = $$("td[data-act]", tr), i = cells.indexOf(c);
    const to = { ArrowRight: () => cells[i + 1], ArrowLeft: () => cells[i - 1], Home: () => cells[0], End: () => cells[cells.length - 1], ArrowDown: () => tr.nextElementSibling && $$("td[data-act]", tr.nextElementSibling)[i], ArrowUp: () => tr.previousElementSibling && $$("td[data-act]", tr.previousElementSibling)[i] }[e.key];
    if (to) { e.preventDefault(); const x = to(); if (x) { c.tabIndex = -1; x.tabIndex = 0; st.cur = x.dataset.key + x.dataset.d; x.focus(); } return; }
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); cellDialog(c.dataset.key, c.dataset.d); } else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); setFix(c.dataset.key, c.dataset.d, null); } else if (/^[\dА-ЯІЇЄҐа-яіїєґ]$/.test(e.key)) { e.preventDefault(); cellDialog(c.dataset.key, c.dataset.d, e.key); }
  }

  return {
    id: "tabel", label: "Табель", open, bar, view, keydown,
    people: () => Object.entries((A.J.tab || {}).who || {}).filter(([, w]) => w.own).map(([name]) => name),
    click: {
      "tb-prev": () => step(-1), "tb-next": () => step(1),
      "tb-part": (b) => { st.part = +b.dataset.key; A.render(); },
      "tb-cell": (b) => { st.cur = b.dataset.key + b.dataset.d; cellDialog(b.dataset.key, b.dataset.d); },
      "tb-day": (b) => dayMenu(b, b.dataset.key),
      "tb-who": (b) => personDialog(b.dataset.key), "tb-add": () => personDialog(null),
      "tb-need": (b) => needHours(b.dataset.key),
      "tb-ok": () => { const names = data().ask.guess; setTab((t) => { t.who = t.who || {}; for (const n of names) t.who[n] = Object.assign({}, t.who[n], { ok: person(n).role }); }, "Години за нормою підтверджено"); },
      "tb-abs": (b) => A.absenceDialog(b.dataset.key), "tb-abs-new": () => A.absenceDialog(null, { from: span()[0], to: span()[0] }),
      "tb-hol": () => setTab((t) => { if (t.hol) delete t.hol; else t.hol = 1; }),
      "tb-doc": docTabel, "tb-subs": docSubs, "tb-xlsx": excel,
    },
    change: {
      "tb-mode": (el) => setTab((t) => { if (el.value) t.mode = el.value; else delete t.mode; }),
      "tb-w": onHours, "tb-all": (el) => { ui.tbAll = el.checked; A.render(); },
    },
  };
});
