/*
 * Вкладка «Контрольні» журналу замін: графік контрольних робіт на семестр і контрольні того дня в «Замінах на день».
 * Перевірка дат, розстановка й документи — kontrolni.js; спільні засоби сторінки (A) дає app.js.
 */
(window.ZaminyTabs = window.ZaminyTabs || []).push((A) => {
  "use strict";
  const { Z, ui, esc, plural, short, $, $$ } = A, X = window.Exams, D = window.Duty;
  const st = (ui.exam = { term: null, show: "", low: false }); // семестр; що показано: "" — усі класи, "c:id" — клас, "t:ПІБ" — учитель; чи видно початкові класи
  const terms = () => A.T.terms || [], term = () => terms()[st.term], today = () => Z.todayKyiv(), setup = (J) => X.setup(A.ctx, J || A.J, term());
  const works = (n) => `${n} ${plural(n, "контрольна", "контрольні", "контрольних")}`, dates = (n) => `${n} ${plural(n, "дата", "дати", "дат")}`;
  const lnk = (act, t, key) => `<button class="lnk" type="button" data-act="${act}"${key ? ` data-key="${esc(key)}"` : ""}>${t}</button>`;
  const issue = (level, html) => `<div class="issue ${level}"><span class="dot"></span><span>${html}</span></div>`;

  // ---------- зміни в журналі ----------
  function applied(j, fn, from) { const tests = JSON.parse(JSON.stringify(j.tests || {})), v = (tests[from] = tests[from] || {}); fn(v); return Object.assign({}, j, { tests }); }
  const setTests = (fn, msg, from) => A.change((j) => applied(j, fn, from || term().from), msg);
  const put = (v, k, id, x) => { const m = (v[k] = v[k] || {}); if (x == null) delete m[id]; else m[id] = x; };
  // з якого дня програма ставить дати сама: у семестрі, що вже йде, — від завтра
  const startFrom = () => { const t = today(); return t >= term().from ? Z.addDays(t, 1) : ""; };

  function open() {
    if (st.term != null && term()) return;
    const i = terms().findIndex((t) => t.to >= today());
    st.term = i < 0 ? Math.max(0, terms().length - 1) : i;
  }
  function bar() {
    return terms().length ? `<div class="seg" role="group" aria-label="Семестр">${terms().map((t, i) => `<button type="button" data-act="kt-term" data-key="${i}" aria-pressed="${st.term === i}">${esc(Z.termName(A.T, i))}</button>`).join("")}</div>` : "";
  }

  // ---------- вигляд ----------
  const filter = () => (st.show.startsWith("c:") ? { c: st.show.slice(2) } : st.show.startsWith("t:") ? { t: st.show.slice(2) } : {});
  const shownCls = (S) => { const has = new Set(S.tests.map((x) => x.c)); return S.cls.filter((c) => c.grade >= 5 || st.low || has.has(c.id)); };
  function view() {
    if (!terms().length) return `<section class="panel"><p>Щоб скласти графік, потрібні дати семестрів. Їх задають в адмін-панелі: «Розклад уроків» → «Розклад, дзвінки й канікули».</p></section>`;
    const S = setup();
    if (st.show.startsWith("c:") && !S.byC.has(st.show.slice(2))) st.show = "";
    const t = today(), bad = X.problems(S, t), R = X.rows(S), F = X.rows(S, filter()), put2 = S.tests.length, miss = R.reduce((a, r) => a + r.miss, 0), missF = F.reduce((a, r) => a + r.miss, 0), peak = S.cls.reduce((a, c) => Math.max(a, ...S.weeks.map((w) => X.week(S, c, w.mon).length)), 0), over = term().to < t;
    const fix = (p) => (p.x.u ? `${lnk("kt-pick", "Перенести", `${p.x.c}|${p.x.s}`)}${p.away ? ` або ${lnk("kt-ok", "лишити: проведе той, хто замінює", p.x.key)}` : ""}` : lnk("kt-del", "Прибрати", p.x.key));
    const notes = bad.slice(0, 6).map((p) => issue(p.level, `${esc(p.text)}. ${fix(p)}`));
    if (bad.length > 6) notes.push(issue("warn", `і ще ${bad.length - 6}`));
    if (put2 && !bad.length) notes.push(issue("ok", `Накладок немає: щодня в класі не більше однієї контрольної, і предмет того дня є в розкладі.`));
    const who = st.show.startsWith("c:") ? ` для ${S.byC.get(st.show.slice(2)).name} класу` : st.show.startsWith("t:") ? ` для вчителя ${short(st.show.slice(2))}` : "";
    return `<section class="panel"><div class="ph2"><h2>Графік контрольних робіт</h2><span class="muted">${esc(X.termText(S))}</span><span class="spacer"></span>
        ${put2 ? `<button class="btn primary" type="button" data-act="kt-doc">Друк і Word…</button><button class="btn" type="button" data-act="kt-text">Текст для вчителів…</button>` : ""}</div>
      <p class="muted">Дати називають учителі, а програма стежить: контрольну можна поставити лише на день, коли в класу є цей предмет, не більше однієї на день, і попереджає, якщо за тиждень їх понад ${S.max.up}.${put2 ? "" : " Можна одразу скласти чернетку й віддати вчителям на погодження."}</p>
      ${put2 ? `<div class="kpis" style="margin:12px 0"><span class="kpi"><b>${put2}</b> ${plural(put2, "контрольна", "контрольні", "контрольних")}</span>${miss ? `<span class="kpi warn"><b>${miss}</b> ще без дати</span>` : `<span class="kpi good" style="align-items:center">усі дати є</span>`}<span class="kpi">щонайбільше <b>${peak}</b> на тиждень у класі</span></div>` : ""}
      ${notes.length ? `<div class="issues">${notes.join("")}</div>` : ""}
      <div class="row" style="margin-top:12px">${missF && !over ? `<button class="btn${put2 ? "" : " primary"}" type="button" data-act="kt-auto">${put2 ? `Поставити решту (${missF})` : "Скласти чернетку"}${esc(who)}</button>` : ""}${put2 && !over ? lnk("kt-clear", `Прибрати майбутні дати${esc(who)}`) : ""}</div></section>
      ${mainPanel(S, F, t, bad)}${setPanel(S)}`;
  }

  function mainPanel(S, F, t, bad) {
    const cls = shownCls(S), names = [...new Set(X.rows(S).filter((r) => r.need || r.list.length).flatMap((r) => r.u.t))].sort((a, b) => a.localeCompare(b, "uk"));
    if (st.show.startsWith("t:") && !names.includes(st.show.slice(2))) names.push(st.show.slice(2));
    const opt = (v, x) => `<option value="${esc(v)}" ${st.show === v ? "selected" : ""}>${esc(x)}</option>`, redo = new Set(bad.map((p) => p.x.key));
    const body = st.show ? listView(S, F, t, redo) : matrix(S, cls, t, redo);
    return `<section class="panel"><div class="ph2"><h2>Дати</h2><span class="spacer"></span><label class="field inline"><span>Показати</span><select data-act="kt-show">${opt("", "усі класи")}<optgroup label="Один клас">${cls.map((c) => opt("c:" + c.id, c.name + " клас")).join("")}</optgroup><optgroup label="Один учитель">${names.map((n) => opt("t:" + n, short(n))).join("")}</optgroup></select></label></div>${body}</section>`;
  }
  // Усі класи: предмети × класи, у клітинці — дати й скільки бракує
  function matrix(S, cls, t, redo) {
    const R = X.rows(S).filter((r) => cls.includes(r.c)), used = new Set(R.filter((r) => r.need || r.list.length).map((r) => r.u.s)), at = new Map(R.map((r) => [`${r.c.id}|${r.u.s}`, r]));
    const subj = [...used].sort((a, b) => Z.subjRank(a) - Z.subjRank(b) || a.localeCompare(b, "uk"));
    const cell = (c, s) => {
      const r = at.get(`${c.id}|${s}`);
      if (!r) return `<td></td>`;
      const lbl = `${c.name}, ${s}: ${r.list.length ? r.list.map((x) => X.dm(x.d)).join(", ") : "дат немає"}${r.miss ? `, бракує ${r.miss}` : ""}`;
      return `<td><button type="button" class="ktb${r.miss && S.tests.length ? " is-miss" : ""}" data-act="kt-pick" data-key="${esc(`${c.id}|${s}`)}" aria-label="${esc(lbl)}">${r.list.map((x) => `<span class="${redo.has(x.key) ? "bad" : x.d < t ? "past" : ""}">${X.dm(x.d)}</span>`).join("")}${r.miss ? `<i>+${r.miss}</i>` : r.list.length ? "" : "<i>—</i>"}</button></td>`;
    };
    const sum = (c) => { const L = R.filter((r) => r.c === c), n = L.reduce((a, r) => a + r.list.length, 0), m = L.reduce((a, r) => a + r.miss, 0); return `<td>${n}${m ? `<i>+${m}</i>` : ""}</td>`; };
    return `<p class="help" style="margin-bottom:10px">Натисніть на клітинку, щоб вибрати дати. «+2» — скільки контрольних ще без дати. Щоб побачити календар класу, виберіть клас угорі або натисніть на його назву.</p>
      <div class="scroll"><table class="ktm"><thead><tr><th class="s">Предмет</th>${cls.map((c) => `<th><button type="button" class="lnk" data-act="kt-cls" data-key="${esc(c.id)}">${esc(c.name)}</button></th>`).join("")}</tr></thead>
      <tbody>${subj.map((s) => `<tr data-key="${esc(s)}"><th class="s" scope="row">${esc(s)}</th>${cls.map((c) => cell(c, s)).join("")}</tr>`).join("")}</tbody>
      <tfoot><tr><th class="s" scope="row">Разом</th>${cls.map(sum).join("")}</tr></tfoot></table></div>`;
  }
  // Один клас або вчитель: рядки з датами; для класу — ще й календар
  function listView(S, F, t, redo) {
    const one = st.show.startsWith("c:") ? S.byC.get(st.show.slice(2)) : null, L = F.filter((r) => r.need || r.list.length), rest = F.filter((r) => !r.need && !r.list.length);
    const row = (r) => { const key = `${r.c.id}|${r.u.s}`; return `<li data-key="${esc(key)}"><div><b>${one ? esc(r.u.s) : `${esc(r.c.name)} · ${esc(r.u.s)}`}</b><div class="small muted">${one ? esc(r.u.t.map(short).join(", ")) + " · " : ""}${Z.num(r.u.h)} год на тиждень</div></div>
      <div class="ktds">${r.list.map((x) => `<button type="button" class="ktd${redo.has(x.key) ? " bad" : x.d < t ? " past" : ""}" data-act="kt-pick" data-key="${esc(key)}" title="${esc(Z.dateLong(x.d) + (x.les ? `, ${X.lesText(x.les.n)}` : ""))}">${X.dm(x.d)} <small>${X.dow(x.d).toLowerCase()}${x.kind ? `, ${esc(x.kind)}` : ""}</small></button>`).join("")}<button type="button" class="btn small${r.miss ? " primary" : " ghost"}" data-act="kt-pick" data-key="${esc(key)}">${r.miss ? `Вибрати ще ${r.miss}` : "Змінити"}</button></div>
      <label class="field inline small"><span>потрібно</span>${needSel(r.need, `data-act="kt-need" data-key="${esc(key)}" aria-label="Скільки контрольних потрібно: ${esc(r.c.name + ", " + r.u.s)}"`)}</label></li>`; };
    return `<div${one ? ' class="kt2"' : ""}><div>${one ? "" : `<p class="help" style="margin-bottom:6px">Усі класи й предмети вчителя.</p>`}<ul class="ktl">${L.map(row).join("") || `<li>Контрольних не заплановано.</li>`}</ul>
      ${rest.length ? `<p class="help" style="margin-top:10px">Без контрольних: ${rest.map((r) => lnk("kt-pick", esc((one ? "" : r.c.name + " · ") + r.u.s), `${r.c.id}|${r.u.s}`)).join(", ")}.</p>` : ""}</div>
      ${one ? `<div>${classCal(S, one, t, redo)}</div>` : ""}</div>`;
  }
  const needSel = (n, attrs) => `<select ${attrs}>${Array.from({ length: Math.max(9, n + 1) }, (_, i) => `<option value="${i}" ${i === n ? "selected" : ""}>${i}</option>`).join("")}</select>`;
  function classCal(S, c, t, redo) {
    const L = X.limit(S, c), cell = (d, w) => {
      if (!w.days.includes(d)) return `<span class="ktc off" title="${esc(Z.holidayName(S.T, d) || "")}"></span>`;
      const q = X.onDay(S, c, d);
      return `<button type="button" class="ktc${q.length ? " has" : ""}${q.some((x) => redo.has(x.key)) || q.length > 1 ? " bad" : ""}${d < t ? " past" : d === t ? " now" : ""}" data-act="kt-day" data-key="${esc(c.id)}|${d}" aria-label="${esc(Z.dateLong(d))}: ${q.length ? esc(q.map((x) => x.s).join(", ")) : "вільно"}"><small>${X.dm(d)}</small>${q.map((x) => `<b>${esc(X.abbr(x.s))}</b>`).join("")}</button>`;
    };
    return `<h3 style="margin:8px 0 4px">Календар ${esc(c.name)} класу</h3><p class="help" style="margin-bottom:8px">Натисніть на день, щоб поставити чи перенести контрольну.</p>
      <div class="ktcal"><div class="ktw hd"><span></span>${X.DS.map((x) => `<span>${x}</span>`).join("")}</div>${S.weeks.map((w) => { const n = X.week(S, c, w.mon).length; return `<div class="ktw" data-key="${w.mon}"><span class="ktn${n > L ? " bad" : ""}">${n || ""}</span>${[0, 1, 2, 3, 4].map((i) => cell(Z.addDays(w.mon, i), w)).join("")}</div>`; }).join("")}</div>
      <p class="help small" style="margin-top:6px">Ліворуч — скільки контрольних за тиждень (щонайбільше ${L}).</p>`;
  }

  // Скільки контрольних: обмеження на тиждень і кількість за предметами для всіх класів
  function setPanel(S) {
    const R = X.rows(S), rng = (L) => { const a = Math.min(...L), b = Math.max(...L); return a === b ? Z.num(a) : `${Z.num(a)}–${Z.num(b)}`; };
    const group = (lvl, title, ok) => {
      const by = new Map();
      for (const r of R) if (ok(r.c)) { if (!by.has(r.u.s)) by.set(r.u.s, []); by.get(r.u.s).push(r); }
      const subj = [...by].sort((a, b) => Z.subjRank(a[0]) - Z.subjRank(b[0]) || a[0].localeCompare(b[0], "uk"));
      return `<tr class="grp"><td colspan="3">${title} <label class="field inline small"><span class="muted">щонайбільше на тиждень</span><select data-act="kt-max" data-key="${lvl}">${[1, 2, 3, 4, 5].map((n) => `<option value="${n}" ${n === S.max[lvl] ? "selected" : ""}>${n}</option>`).join("")}</select></label></td></tr>` + subj.map(([s, L]) => {
        const defs = L.map((r) => X.defNeed(r.c, r.u)), own = L.map((r) => S.need[`${r.c.id}|${r.u.s}`]), auto = own.every((n) => n == null), same = new Set(L.map((r) => r.need)).size === 1, v = auto ? "auto" : same ? String(L[0].need) : "mix";
        return `<tr data-key="${lvl}|${esc(s)}"><td><b>${esc(s)}</b><div class="small muted">${esc(L.map((r) => r.c.name).join(", "))}</div></td><td class="num">${rng(L.map((r) => r.u.h))}</td><td><select data-act="kt-needs" data-key="${lvl}|${esc(s)}" aria-label="Скільки контрольних: ${esc(s)}"><option value="auto" ${v === "auto" ? "selected" : ""}>${defs.some((n) => n) ? `за годинами: ${rng(defs)}` : "не проводити"}</option>${v === "mix" ? `<option value="mix" selected>по-різному: ${rng(L.map((r) => r.need))}</option>` : ""}${Array.from({ length: 9 }, (_, i) => `<option value="${i}" ${v === String(i) ? "selected" : ""}>${i}</option>`).join("")}</select></td></tr>`;
      }).join("");
    };
    const open2 = ui.ktset == null ? !S.tests.length : ui.ktset;
    return `<details class="panel daygrid" data-keep="ktset" ${open2 ? "open" : ""}><summary><h3>Скільки контрольних</h3><span class="muted small">за предметами на семестр і щонайбільше на тиждень</span></summary>
      <p class="help" style="margin:10px 0">Міністерство кількості не встановлює: її визначає вчитель. Програма підставила орієнтовну за годинами на тиждень: 3 і більше годин — 3 контрольні, 1,5–2,5 — 2, менше — 1. Тут можна змінити її для всіх класів одразу, а для одного класу — у його списку.</p>
      <div class="scroll"><table class="data rep ktset"><thead><tr><th>Предмет і класи</th><th class="num">Годин</th><th>Контрольних за семестр</th></tr></thead><tbody>${group("up", "5–11 класи", (c) => c.grade >= 5)}${st.low ? group("low", "1–4 класи", (c) => c.grade < 5) : ""}</tbody></table></div>
      <label class="chk" style="margin-top:8px"><input type="checkbox" data-act="kt-low" ${st.low ? "checked" : ""}> показати й початкові класи</label></details>`;
  }

  // ---------- автоматична розстановка ----------
  function auto() {
    A.toast("Розставляю дати…", 20000);
    setTimeout(() => {
      const S = setup(), first = !S.tests.length, C = X.compose(S, Object.assign(filter(), { from: startFrom() })), left = C.left.reduce((a, x) => a + x.n, 0);
      if (first && C.add.length) ui.ktset = false;
      const ok = setTests((v) => C.add.forEach((k) => put(v, "list", k, 1)), `Поставлено ${dates(C.add.length)}.${left ? ` Не вистачило днів для ${left}: ${C.left.slice(0, 3).map((x) => `${x.c.name}, ${x.u.s}`).join("; ")}${C.left.length > 3 ? "…" : ""}` : ""}`);
      if (!ok) A.toast("Вільних днів для цих контрольних немає: збільште обмеження на тиждень або зменште кількість", 6000);
      if (first && ok) window.scrollTo(0, 0);
    }, 40);
  }
  function clear() {
    const f = filter(), S = setup(), from = startFrom() || term().from, keys = X.rows(S, f).flatMap((r) => r.list).concat(st.show ? [] : S.tests.filter((x) => !x.u)).filter((x) => x.d >= from).map((x) => x.key);
    if (!setTests((v) => keys.forEach((k) => put(v, "list", k, null)), `Прибрано ${dates(keys.length)}. Повернути — кнопка «Скасувати» вгорі.`)) A.toast("Майбутніх дат немає", 3000);
  }

  // ---------- вибір дат: клас і предмет ----------
  function pickDialog(key, t0) {
    const [cid, sn] = key.split("|"), T1 = t0 || term(), base = X.setup(A.ctx, A.J, T1), c = base.byC.get(cid), u = c && c.by.get(sn), t = today();
    if (!u) return;
    const sel = new Map(base.tests.filter((x) => x.c === cid && x.s === sn).map((x) => [x.d, x.kind])), L = X.limit(base, c);
    let need = X.needOf(base, c, u);
    const write = (v) => {
      for (const k of Object.keys(v.list || {})) if (k.startsWith(`${cid}|${sn}|`)) delete v.list[k];
      for (const [d, k] of sel) put(v, "list", `${cid}|${sn}|${d}`, k || 1);
      put(v, "need", `${cid}|${sn}`, need === X.defNeed(c, u) ? null : need);
    };
    const others = (d) => X.week(base, c, Z.monday(d)).filter((x) => x.s !== sn).length + [...sel.keys()].filter((q) => q !== d && Z.monday(q) === Z.monday(d)).length;
    const cell = (d, w) => {
      if (!w.days.includes(d)) return `<span class="ktc off" title="${esc(Z.holidayName(base.T, d) || "")}"></span>`;
      const x = X.dayState(base, c, u, d), on = sel.has(d), past = d < t ? " past" : d === t ? " now" : "";
      if (!x.n.length && !on) return `<span class="ktc none${past}" title="${esc(Z.dateLong(d))}: цього предмета немає${x.other || X.onDay(base, c, d).length ? `, контрольна — ${esc(X.onDay(base, c, d)[0].s)}` : ""}"><small>${X.dm(d)}</small></span>`;
      if (x.other && !on) return `<span class="ktc busy${past}" title="${esc(Z.dateLong(d))}: у класу вже є контрольна — ${esc(x.other.s)}"><small>${X.dm(d)}</small><b>${esc(X.abbr(x.other.s))}</b></span>`;
      const full = others(d) >= L, why = [x.n.length ? X.lesText(x.n) : "предмета того дня немає", full ? `на тижні вже ${works(others(d))}` : "", x.away ? "учителя немає" : "", x.short ? "скорочений день" : ""].filter(Boolean);
      return `<button type="button" class="ktc can${on ? " on" : ""}${(full || x.away || x.short || !x.n.length || (on && x.other)) ? " warn" : ""}${past}" data-d="${d}" aria-pressed="${on}" aria-label="${esc(Z.dateLong(d))}: ${esc(why.join(", "))}" title="${esc(why.join(", "))}"><small>${X.dm(d)}</small><b>${x.n.length ? X.lesNums(x.n) + " ур." : "—"}</b></button>`;
    };
    const cal = () => `${base.weeks.map((w) => { const n = X.week(base, c, w.mon).filter((x) => x.s !== sn).length + [...sel.keys()].filter((q) => Z.monday(q) === w.mon).length; return `<div class="ktw"><span class="ktn${n > L ? " bad" : ""}">${n || ""}</span>${[0, 1, 2, 3, 4].map((i) => cell(Z.addDays(w.mon, i), w)).join("")}</div>`; }).join("")}`;
    const list = () => [...sel.keys()].sort().map((d) => `<li><span>${esc(X.dow(d))}, ${esc(Z.dateShort(d))}</span><input type="text" list="ktKinds" data-k="${d}" value="${esc(sel.get(d))}" maxlength="60" placeholder="контрольна робота" aria-label="Що саме: ${esc(Z.dateShort(d))}"><button type="button" class="btn icon ghost" data-del="${d}" aria-label="Прибрати ${esc(Z.dateShort(d))}">×</button></li>`).join("");
    const paint = (dl) => { $("#ktCal", dl).innerHTML = cal(); $("#ktSel", dl).innerHTML = list(); $("#ktHow", dl).textContent = `Вибрано ${sel.size} з ${need}`; };
    const start = [...sel.keys()].sort().find((d) => d >= t) || (t > T1.from ? t : "");
    A.openDialog(`${c.name}: ${u.s}`, `<p class="help" style="margin-bottom:10px">${esc(u.t.map(short).join(", "))} · ${Z.num(u.h)} год на тиждень. Натисніть на день, щоб поставити або прибрати контрольну. Сірі дні закриті: уроку немає або в класу вже є інша контрольна. Жовті — з застереженням, наведіть чи натисніть, щоб побачити яким.</p>
      <div class="ktbar"><div class="row"><b id="ktHow" role="status"></b><span class="spacer"></span><label class="field inline small"><span>потрібно за семестр</span>${needSel(need, 'id="ktNeed"')}</label></div><div class="ktw hd"><span></span>${X.DS.map((x) => `<span>${x}</span>`).join("")}</div></div>
      <div class="ktcal pick" id="ktCal"></div><p id="dlgMsg" class="small" role="status"></p><ul class="ktsel" id="ktSel"></ul><datalist id="ktKinds">${X.KINDS.map((k) => `<option value="${esc(k)}"></option>`).join("")}</datalist>`,
    [{ label: "Скасувати" }, { label: "Підібрати дати", action: () => {
      const S2 = X.setup(A.ctx, Z.normalize(applied(A.J, write, T1.from)), T1), C = X.compose(S2, { c: cid, s: sn, from: t >= T1.from ? Z.addDays(t, 1) : "" });
      C.add.forEach((k) => sel.set(k.split("|")[2], "")); paint($("#dlg"));
      A.dlgMsg(C.add.length ? `Додано ${dates(C.add.length)}: ${C.add.map((k) => X.dm(k.split("|")[2])).sort().join(", ")}.` : sel.size >= need ? "Дат уже досить. Щоб додати ще, збільште «потрібно за семестр»." : "Вільних днів не лишилося: на всіх тижнях досить контрольних.");
      return false;
    } }, { label: "Зберегти", cls: "primary", action: () => { setTests(write, `${c.name}, ${u.s}: ${sel.size ? dates(sel.size) : "без контрольних"}`, T1.from); return true; } }], (dl) => {
      paint(dl);
      const first = start && $(`[data-d="${start}"]`, dl);
      if (first) first.scrollIntoView({ block: "center" });
      $("#ktCal", dl).addEventListener("click", (e) => {
        const b = e.target.closest("[data-d]");
        if (!b) { const q = e.target.closest(".ktc[title]"); if (q && q.title) A.dlgMsg(q.title); return; }
        const d = b.dataset.d;
        if (sel.has(d)) { sel.delete(d); A.dlgMsg(""); } else { sel.set(d, ""); if (sel.size > need) need = sel.size; A.dlgMsg(b.classList.contains("warn") ? `${Z.dateShort(d)}: ${b.title}.` : ""); }
        $("#ktNeed", dl).value = String(need); paint(dl); $(`[data-d="${d}"]`, dl).focus({ preventScroll: true });
      });
      $("#ktSel", dl).addEventListener("click", (e) => { const b = e.target.closest("[data-del]"); if (b) { sel.delete(b.dataset.del); paint(dl); } });
      $("#ktSel", dl).addEventListener("input", (e) => { if (e.target.dataset.k) sel.set(e.target.dataset.k, e.target.value.trim()); });
      $("#ktNeed", dl).addEventListener("change", (e) => { need = +e.target.value; paint(dl); });
    });
  }
  // день у календарі класу: що поставити або що вже є
  function dayDialog(key) {
    const [cid, d] = key.split("|"), S = setup(), c = S.byC.get(cid), q = X.onDay(S, c, d), t = today();
    if (q.length === 1 && q[0].u) { pickDialog(`${cid}|${q[0].s}`); return; }
    const R = X.rows(S, { c: cid }).filter((r) => r.u.at.has(d)).sort((a, b) => (b.miss > 0) - (a.miss > 0) || (b.need > 0) - (a.need > 0) || a.u.at.get(d).n[0] - b.u.at.get(d).n[0]), n = X.week(S, c, Z.monday(d)).length;
    if (q.length) { A.openDialog(`${c.name}: ${Z.dateLong(d)}`, `<p style="margin-bottom:8px">Того дня в класу дві контрольні. Лишіть одну:</p><div class="tcell">${q.map((x, i) => `<label class="chk"><input type="radio" name="ktQ" value="${esc(x.key)}" ${i ? "" : "checked"}> ${esc(x.s)}</label>`).join("")}</div>`, [{ label: "Скасувати" }, { label: "Лишити цю", cls: "primary", action: () => { const k = $('input[name="ktQ"]:checked').value; setTests((v) => q.forEach((x) => { if (x.key !== k) put(v, "list", x.key, null); }), "Зайву дату прибрано"); } }]); return; }
    A.openDialog(`${c.name}: ${Z.dateLong(d)}`, `<p class="help" style="margin-bottom:8px">Яку контрольну поставити цього дня?${n >= X.limit(S, c) ? ` На цьому тижні вже ${works(n)}.` : ""}${d < t ? " Цей день уже минув." : ""}</p>
      <div class="tcell">${R.map((r, i) => `<label class="chk"><input type="radio" name="ktQ" value="${esc(r.u.s)}" ${i ? "" : "checked"}><span>${esc(r.u.s)} <span class="small muted">— ${X.lesText(r.u.at.get(d).n)}, ${r.miss ? `бракує ${r.miss}` : r.need ? "дат досить" : "контрольні не передбачено"}</span></span></label>`).join("")}</div>`,
    [{ label: "Скасувати" }, { label: "Поставити", cls: "primary", action: () => { const s = $('input[name="ktQ"]:checked').value, r = R.find((x) => x.u.s === s); setTests((v) => { put(v, "list", `${cid}|${s}|${d}`, 1); if (!r.miss) put(v, "need", `${cid}|${s}`, r.list.length + 1 === X.defNeed(c, r.u) ? null : r.list.length + 1); }, `${c.name}, ${s}: ${X.dm(d)}`); } }]);
  }

  // ---------- документ і текст ----------
  function docTests() {
    const S = setup(), months = [...new Set(S.tests.map((x) => x.d.slice(0, 7)))], C = X.pickCls(S, ""), g = (lo, hi) => C.some((c) => c.grade >= lo && c.grade <= hi);
    const VIEWS = [["subj", "предмети й класи, у клітинках — дати (на затвердження)"], ["date", "дні й класи, у клітинках — предмети (на стенд)"], ["cls", "кожен клас окремо: дні, уроки, вчителі"], ["who", "за вчителями"]];
    A.docDialog({ what: `графік контрольних робіт, ${X.termText(S)}`, name: `Графік контрольних робіт ${Z.termName(A.T, st.term)} ${Z.schoolYear(A.T)}`.replace("/", "-"),
      extra: (o) => `<label class="field" style="margin-bottom:10px"><span>Вигляд</span><select id="ktV">${VIEWS.map(([v, x]) => `<option value="${v}" ${v === (o.testsView || "subj") ? "selected" : ""}>${x}</option>`).join("")}</select></label>
        <div class="grid2" style="gap:10px;margin-bottom:10px"><label class="field"><span>Класи</span><select id="ktC"><option value="">усі</option>${g(1, 4) ? `<option value="1">1–4</option>` : ""}${g(5, 9) ? `<option value="5">5–9</option>` : ""}${g(10, 12) ? `<option value="10">10–11</option>` : ""}<optgroup label="Один клас">${C.map((c) => `<option value="c:${esc(c.id)}" ${st.show === "c:" + c.id ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</optgroup></select></label>
        <label class="field"><span>За який час</span><select id="ktP"><option value="">увесь семестр</option>${months.map((m) => `<option value="${m}">${esc(Z.monthName(m))}</option>`).join("")}</select></label></div>`,
      read: (s) => { s.testsView = $("#ktV").value; s.who = $("#ktC").value; s.per = $("#ktP").value; },
      build: (s) => { const [from, to] = s.per ? Z.monthRange(s.per) : ["", ""]; return X.docTests(setup(), Object.assign({}, s, { view: s.testsView, from, to })); } });
  }
  function textDialog() {
    const S = setup(), t = today(), W = S.weeks.filter((w) => w.days[w.days.length - 1] >= t && S.tests.some((x) => x.d >= w.mon && x.d <= Z.addDays(w.mon, 4))), C = X.pickCls(S, ""), names = [...new Set(X.rows(S).filter((r) => r.list.length).flatMap((r) => r.u.t))].sort((a, b) => a.localeCompare(b, "uk"));
    const make = (v) => (v[0] === "w" ? X.textWeek(S, v.slice(1)) : v[0] === "c" ? X.textClass(S, v.slice(2), t) : X.textTeacher(S, v.slice(2), t)), first = st.show || (W.length ? "w" + W[0].mon : "c:" + C[0].id);
    const o = (v, x) => `<option value="${esc(v)}" ${v === first ? "selected" : ""}>${esc(x)}</option>`;
    A.textDialog({ title: "Текст про контрольні", text: make(first), help: "Для вчителів, класних керівників чи батьків",
      extra: `<label class="field" style="margin-bottom:10px"><span>Що надіслати</span><select id="ktT">${W.length ? `<optgroup label="Усі класи — на тиждень">${W.map((w) => o("w" + w.mon, D.weekText(w.days))).join("")}</optgroup>` : ""}<optgroup label="Один клас">${C.map((c) => o("c:" + c.id, c.name + " клас")).join("")}</optgroup><optgroup label="Один учитель">${names.map((n) => o("t:" + n, n)).join("")}</optgroup></select></label>`,
      bind: (d, set) => $("#ktT", d).addEventListener("change", (e) => set(make(e.target.value))) });
  }

  // ---------- контрольні в «Замінах на день» ----------
  const hurt = (x) => (x.off || (x.away && !x.ok)); // контрольна під загрозою: уроку не буде або вчителя немає
  function day(d) {
    const L = X.onDate(A.ctx, A.J, d);
    if (!L.length) return null;
    const bad = L.filter(hurt), li = (x) => `<li class="${hurt(x) ? "is-away" : ""}"><span class="small muted">${x.les ? X.lesText(x.les.n) : ""}</span><span><b>${esc(x.cn)}</b> · ${esc(x.s)}${x.kind ? ` (${esc(x.kind)})` : ""}<span class="small muted"> ${esc((x.les ? x.les.t : []).map(short).join(", "))}</span>
      ${x.off ? `<span class="tag red">${esc(x.off)}</span>` : x.away ? `<span class="tag ${x.ok ? "blue" : "red"}">${x.ok ? (x.sub.length ? `проведе ${esc(x.sub.map(short).join(", "))}` : "проведе той, хто замінює") : "відсутній(-я)"}</span>` : ""}</span>
      ${hurt(x) && x.u ? `<span class="row">${x.off ? "" : `<button class="btn small ghost" type="button" data-act="kt-ok" data-key="${esc(x.key)}">Лишити</button>`}<button class="btn small primary" type="button" data-act="kt-move" data-key="${esc(x.key)}">Перенести</button></span>` : x.ok && x.away ? `<button class="btn small ghost" type="button" data-act="kt-move" data-key="${esc(x.key)}">Перенести</button>` : ""}</li>`;
    return { alert: bad.length > 0,
      issues: bad.map((x) => ({ level: "warn", text: `${x.cn}: контрольна з предмета «${x.s}» — ${x.off || "учитель відсутній(-я)"}. Перенесіть її або позначте, що проведе той, хто замінює.` })),
      html: `<section class="panel"><div class="ph2"><h3>Контрольні роботи</h3><span class="muted small">${bad.length ? "вирішіть, чи переносити" : "цього дня"}</span></div><ul class="plain ktday">${L.map(li).join("")}</ul></section>` };
  }
  // у «Тексті для вчителів» — лише те, що стосується замін
  function share(d) {
    const L = X.onDate(A.ctx, A.J, d).filter((x) => x.away && x.ok && x.les);
    return L.length ? `Контрольні роботи, які проводять замість відсутніх: ${L.map((x) => `${x.cn}, ${X.lesText(x.les.n)}, ${x.s}${x.sub.length ? ` — ${x.sub.map(short).join(", ")}` : ""}`).join("; ")}.` : "";
  }
  const termOf = (d) => terms().find((t) => d >= t.from && d <= t.to);

  return {
    id: "kontrolni", label: "Контрольні", open, bar, view, day, share,
    click: {
      "kt-term": (b) => { st.term = +b.dataset.key; A.render(); },
      "kt-cls": (b) => { st.show = "c:" + b.dataset.key; A.render(); },
      "kt-pick": (b) => pickDialog(b.dataset.key), "kt-day": (b) => dayDialog(b.dataset.key),
      "kt-move": (b) => { const [c, s, d] = b.dataset.key.split("|"); pickDialog(`${c}|${s}`, termOf(d)); },
      "kt-ok": (b) => { const d = b.dataset.key.split("|")[2]; setTests((v) => put(v, "ok", b.dataset.key, 1), "Контрольну проведе той, хто замінює", (termOf(d) || term()).from); },
      "kt-del": (b) => setTests((v) => put(v, "list", b.dataset.key, null), "Дату прибрано"),
      "kt-auto": auto, "kt-clear": clear, "kt-doc": docTests, "kt-text": textDialog,
    },
    change: {
      "kt-show": (el) => { st.show = el.value; A.render(); },
      "kt-need": (el) => { const [c, s] = el.dataset.key.split("|"), S = setup(), k = S.byC.get(c), n = +el.value; setTests((v) => put(v, "need", el.dataset.key, n === X.defNeed(k, k.by.get(s)) ? null : n)); },
      "kt-needs": (el) => {
        const [lvl, s] = el.dataset.key.split("|"), v2 = el.value, L = X.rows(setup(), { s }).filter((r) => (lvl === "up") === r.c.grade >= 5);
        if (v2 !== "mix") setTests((v) => L.forEach((r) => put(v, "need", `${r.c.id}|${s}`, v2 === "auto" || +v2 === X.defNeed(r.c, r.u) ? null : +v2)), `${s}: ${v2 === "auto" ? "за годинами" : works(+v2)} у кожному класі`);
      },
      "kt-max": (el) => setTests((v) => put(v, "max", el.dataset.key, +el.value)),
      "kt-low": (el) => { st.low = el.checked; A.render(); },
    },
  };
});
