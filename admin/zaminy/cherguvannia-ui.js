/*
 * Вкладка «Чергування» журналу замін: графік чергування вчителів на семестр і чергові в «Замінах на день».
 * Складання, перевірка й документи — cherguvannia.js; спільні засоби сторінки (A) дає app.js.
 */
(window.ZaminyTabs = window.ZaminyTabs || []).push((A) => {
  "use strict";
  const { Z, ui, esc, cap, plural, short, $, $$ } = A, D = window.Duty;
  const st = (ui.duty = { term: null, past: false, all: false, mark: "", seed: 1 }); // семестр, чи показувати минулі тижні й усіх працівників, кого виділити
  const terms = () => A.T.terms || [], term = () => terms()[st.term], today = () => Z.todayKyiv();
  const setup = () => D.setup(A.ctx, A.J, term());
  const times = (n) => `${n} ${plural(n, "чергування", "чергування", "чергувань")}`, dm = (d) => d.slice(8) + "." + d.slice(5, 7);
  const lnk = (act, t, key) => `<button class="lnk" type="button" data-act="${act}"${key ? ` data-key="${esc(key)}"` : ""}>${t}</button>`;
  const REPS = [[0, "ні: кожен тиждень інші вчителі (найрівніше)"], [1, "щотижня той самий графік"], [2, "через 2 тижні"], [3, "через 3 тижні"], [4, "через 4 тижні"]];

  // ---------- зміни в журналі ----------
  function setDuty(fn, msg, from) {
    const f = from || term().from;
    return A.change((j) => { const duty = JSON.parse(JSON.stringify(j.duty || {})), v = (duty[f] = duty[f] || {}); fn(v); return Object.assign({}, j, { duty }); }, msg);
  }
  const put = (v, k, id, x) => { const m = (v[k] = v[k] || {}); if (x == null) delete m[id]; else m[id] = x; };

  function open() {
    if (st.term != null && term()) return;
    const i = terms().findIndex((t) => t.to >= today());
    st.term = i < 0 ? Math.max(0, terms().length - 1) : i;
  }
  function bar() {
    return terms().length ? `<div class="seg" role="group" aria-label="Семестр">${terms().map((t, i) => `<button type="button" data-act="dt-term" data-key="${i}" aria-pressed="${st.term === i}">${esc(Z.termName(A.T, i))}</button>`).join("")}</div>` : "";
  }

  // ---------- вигляд ----------
  function view() {
    if (!terms().length) return `<section class="panel"><p>Щоб скласти графік, потрібні дати семестрів. Їх задають в адмін-панелі: «Розклад уроків» → «Розклад, дзвінки й канікули».</p></section>`;
    const S = setup(), t = today(), bad = D.problems(S, t), tot = D.totals(S), team = S.people.filter((p) => p.share > 0);
    const empty = S.slots.filter((s) => !S.plan[s.key] && s.row.dates.some((d) => d >= t)), days = S.rows.reduce((a, r) => a + r.dates.length, 0), idle = tot.rows.filter((r) => !r.n && r.share > 0);
    const issue = (level, html) => `<div class="issue ${level}"><span class="dot"></span><span>${html}</span></div>`, notes = [];
    if (S.made) {
      if (bad.length) notes.push(issue("error", `${bad.length} ${plural(bad.length, "накладка", "накладки", "накладок")}: ${bad.slice(0, 4).map((x) => `${esc(short(x.name))} (${esc(x.when)}) — ${esc(x.text)}`).join("; ")}${bad.length > 4 ? " та інші" : ""}. ${lnk("dt-fix", "Виправити")} (решта графіка не зміниться)`));
      if (empty.length) notes.push(issue("warn", `${empty.length} ${plural(empty.length, "місце порожнє", "місця порожні", "місць порожні")}. ${lnk("dt-fix", "Заповнити порожні")}`));
      if (idle.length) notes.push(issue("warn", `Не чергують жодного разу: ${esc(idle.map((r) => short(r.name)).join(", "))}. ${S.rep && S.slots.length < team.length ? `Місць у графіку ${S.slots.length}, а вчителів ${team.length}: додайте місце чергування або виберіть довше повторення.` : `Щоб розподілити порівну від сьогодні, ${lnk("dt-make", "складіть заново")}.`}`));
      if (!bad.length && !empty.length) notes.push(issue("ok", "Накладок немає: усі чергують лише в дні, коли мають уроки або бувають у ліцеї."));
    }
    const range = tot.min === tot.max ? times(tot.max) : `по ${tot.min}–${tot.max} ${plural(tot.max, "чергуванню", "чергування", "чергувань")}`;
    return `<section class="panel"><div class="ph2"><h2>Графік чергування вчителів</h2><span class="muted">${esc(D.termText(A.T, S.term))}</span><span class="spacer"></span>
        ${S.made ? `<button class="btn primary" type="button" data-act="dt-doc">Друк і Word…</button><button class="btn" type="button" data-act="dt-text">Текст для вчителів…</button>` : ""}</div>
      <p class="muted">Хто, де й коли чергує на перервах. Програма розподіляє чергування порівну: лише в дні, коли в учителя є уроки, краще — від першого до останнього уроку, не двічі на тиждень і не під час відсутності.</p>
      <div class="kpis" style="margin:12px 0"><span class="kpi"><b>${team.length}</b> ${plural(team.length, "учитель", "учителі", "учителів")}</span><span class="kpi"><b>${days}</b> ${plural(days, "день", "дні", "днів")}</span>${S.made ? `<span class="kpi ${tot.max - tot.min > 1 && !S.rep ? "warn" : ""}"><b>${esc(range)}</b> на кожного</span>` : ""}</div>
      ${notes.length ? `<div class="issues">${notes.join("")}</div>` : ""}
      <div class="row" style="margin-top:12px">${S.made ? `<button class="btn" type="button" data-act="dt-make">Скласти заново</button>` : `<button class="btn primary" type="button" data-act="dt-make" ${team.length ? "" : "disabled"}>Скласти графік</button><span class="muted">Спершу перевірте нижче місця чергування й учасників.</span>`}</div></section>
      ${S.made ? gridPanel(S, t, new Set(bad.map((x) => x.key))) : ""}${postsPanel(S)}${whoPanel(S, tot)}${admPanel(S)}`;
  }

  // Графік: тиждень — рядок із п'яти днів; у клітинці дня — місця й чергові
  function gridPanel(S, t, bad) {
    const old = S.rep ? [] : S.groups.filter((g) => g.weeks[0].days.every((d) => d < t)), shown = S.groups.filter((g) => st.past || !old.includes(g)), names = D.totals(S).rows.filter((r) => r.n).map((r) => r.name);
    if (st.mark && !names.includes(st.mark)) st.mark = "";
    const cell = (s) => {
      const d = S.rep ? "" : s.row.id, w = d ? D.whoOn(S, s, d) : { name: S.plan[s.key] || "" }, cls = [w.name ? "" : "is-empty", w.x ? "is-x" : bad.has(s.key) ? "is-bad" : "", st.mark && w.name === st.mark ? "on" : ""].filter(Boolean).join(" ");
      return `<button type="button" class="dtc${cls ? " " + cls : ""}" data-act="dt-cell" data-key="${esc(s.key)}"${w.x ? ` title="Разова заміна. За графіком — ${esc(w.was || "нікого")}"` : ""}><span>${esc(s.post.n)}</span><b>${esc(w.name ? short(w.name) : "не призначено")}</b></button>`;
    };
    const day = (r) => `<div class="dtd" data-key="${r.id}"><div class="dth"><b>${S.rep ? D.DAYS[r.wd - 1] : `${D.DS[r.wd - 1]}, ${dm(r.id)}`}</b>${!S.rep && r.id === t ? ' <span class="tag blue">сьогодні</span>' : ""}</div>${S.slots.filter((s) => s.row === r).map(cell).join("")}</div>`;
    const week = (g) => {
      const c = S.rep ? null : S.cls.find((x) => x.mon === g.mons[0]);
      return `<div class="dtw" data-key="${g.w}"><div class="dtwh"><h3>${S.rep ? (S.rep > 1 ? `${g.w}-й тиждень` : "Щотижня") : D.weekText(g.weeks[0].days)}</h3>${S.rep > 1 ? `<span class="muted small">${g.weeks.map((w) => D.weekText(w.days)).join(", ")}</span>` : ""}${c ? clsSelect(S, c) : ""}</div><div class="dtg">${S.rows.filter((r) => r.w === g.w).map(day).join("")}</div></div>`;
    };
    const xs = Object.keys(S.x).filter((k) => S.rep).map((k) => { const [d, p, j] = k.split("|"), s = S.slots.find((q) => q.post.id === p && String(q.j) === j && q.row.dates.includes(d)); return s && { k, d, s, w: D.whoOn(S, s, d) }; }).filter((x) => x && x.w.x).sort((a, b) => a.k.localeCompare(b.k));
    return `<section class="panel"><div class="ph2"><h2>Графік</h2><span class="spacer"></span><label class="field inline"><span>Виділити</span><select data-act="dt-mark"><option value="">— учителя —</option>${names.map((n) => `<option value="${esc(n)}" ${n === st.mark ? "selected" : ""}>${esc(short(n))}</option>`).join("")}</select></label></div>
      <p class="help" style="margin-bottom:10px">Натисніть на прізвище, щоб поставити іншого вчителя або поміняти двох місцями.</p>
      ${Object.keys(S.adm).length ? `<p style="margin-bottom:10px"><span class="muted">Чергові адміністратори:</span> ${[1, 2, 3, 4, 5].filter((d) => S.adm[d]).map((d) => `${D.DS[d - 1]} — ${esc(short(S.adm[d]))}`).join(", ").replace(/\.?$/, ".")} ${lnk("dt-adm-open", "Змінити")}</p>` : ""}
      ${old.length ? `<p style="margin-bottom:8px">${lnk("dt-past", st.past ? "Сховати минулі тижні" : `Показати минулі тижні (${old.length})`)}</p>` : ""}
      ${shown.map(week).join("") || `<p class="muted">Семестр закінчився.</p>`}
      ${S.rep ? `<h3 style="margin-top:16px">Разові заміни</h3>${xs.length ? `<ul class="plain">${xs.map((x) => `<li>${esc(Z.dateLong(x.d))}, ${esc(x.s.post.n.toLowerCase())}: <b>${esc(x.w.name ? short(x.w.name) : "нікого")}</b>${x.w.was ? ` замість ${esc(short(x.w.was))}` : ""} ${lnk("dt-xdel", "прибрати", x.k)}</li>`).join("")}</ul>` : `<p class="muted">Поки немає.</p>`}<p class="help small" style="margin-top:6px">Щоб замінити чергового лише на один день, відкрийте цей день у «Замінах на день»: праворуч є список чергових.</p>` : ""}</section>`;
  }
  const clsSelect = (S, c) => `<label class="field inline small"><span>Черговий клас</span><select data-act="dt-cw" data-key="${c.mon}">${S.T.classes.filter((x) => Z.gradeOf(x.name) > 4).map((x) => `<option value="${esc(x.id)}" ${x.id === c.id ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label>`;

  const box = (keep, title, note, open2, html) => `<details class="panel daygrid" data-keep="${keep}" ${(ui[keep] == null ? open2 : ui[keep]) ? "open" : ""}><summary><h3>${title}</h3><span class="muted small">${note}</span></summary>${html}</details>`;
  function postsPanel(S) {
    const n = S.posts.reduce((a, p) => a + p.k, 0), rep = REPS.find((r) => r[0] === S.rep);
    return box("dtposts", "Місця чергування", `${esc(S.posts.map((p) => p.n + (p.k > 1 ? ` × ${p.k}` : "")).join(", "))}; повторення: ${esc(rep[1].split(":")[0])}`, !S.made, `
      <p class="help" style="margin:10px 0">Де чергують учителі й скільки їх там водночас. Зараз на день потрібно ${n} ${plural(n, "вчитель", "вчителі", "вчителів")}.</p>
      <div class="dtposts">${S.posts.map((p) => `<div class="dtpost" data-key="${esc(p.id)}"><input type="text" data-act="dt-pn" data-key="${esc(p.id)}" value="${esc(p.n)}" maxlength="60" aria-label="Назва місця"><select data-act="dt-pk" data-key="${esc(p.id)}" aria-label="Скільки вчителів: ${esc(p.n)}">${[1, 2, 3, 4].map((k) => `<option value="${k}" ${k === p.k ? "selected" : ""}>${k} ${plural(k, "учитель", "учителі", "учителів")}</option>`).join("")}</select>${S.posts.length > 1 ? `<button class="btn icon ghost" type="button" data-act="dt-pdel" data-key="${esc(p.id)}" aria-label="Прибрати: ${esc(p.n)}">×</button>` : ""}</div>`).join("")}</div>
      <div class="row" style="margin-top:8px"><button class="btn small" type="button" data-act="dt-padd">+ Місце чергування</button></div>
      <label class="field" style="margin-top:14px;max-width:460px"><span>Чи повторюється графік</span><select data-act="dt-rep">${REPS.map(([v, x]) => `<option value="${v}" ${v === S.rep ? "selected" : ""}>${x}</option>`).join("")}</select></label>`);
  }
  // хто чергує: частка, дні, коли може, і скільки разів вийшло
  function whoPanel(S, tot) {
    const n = new Map(tot.rows.map((r) => [r.name, r])), list = S.people.filter((p) => st.all || p.teaches || p.share > 0 || p.lead), on = S.people.filter((p) => p.share > 0).length;
    const days = (p) => [1, 2, 3, 4, 5].map((d) => {
      const rows = S.rows.filter((r) => r.wd === d), here = p.everyday || rows.some((r) => S.info(p.name, r).has), can = here && !p.no.includes(d);
      return `<button type="button" data-act="dt-no" data-key="${esc(p.name)}|${d}" aria-pressed="${can}" ${here ? "" : "disabled"} title="${here ? (can ? "може чергувати" : "не може чергувати") : "уроків немає"}">${D.DS[d - 1]}</button>`;
    }).join("");
    const row = (p) => `<tr data-key="${esc(p.name)}" class="${p.share ? "" : "off"}"><td><b>${esc(p.name)}</b><div class="small muted">${esc(p.role)}</div></td>
      <td><select data-act="dt-share" data-key="${esc(p.name)}" aria-label="Участь: ${esc(p.name)}">${[[1, "чергує"], [0.5, "удвічі рідше"], [0, "не чергує"]].map(([v, x]) => `<option value="${v}" ${v === p.share ? "selected" : ""}>${x}</option>`).join("")}</select></td>
      <td>${p.share ? `<span class="dtdays">${days(p)}</span>` : ""}</td><td class="num">${(n.get(p.name) || { n: 0 }).n || ""}</td></tr>`;
    return box("dtwho", "Хто чергує", `${on} ${plural(on, "учитель", "учителі", "учителів")}`, !S.made, `
      <p class="help" style="margin:10px 0">Типово чергують усі, хто веде уроки в 5–11 класах. Учителі початкових класів на перервах зі своїм класом, а керівництво — чергові адміністратори, тому їх не враховано. Натисніть на день, якщо вчитель тоді не може чергувати; сірий — уроків немає.</p>
      <div class="scroll"><table class="data rep dtwho"><thead><tr><th>Учитель</th><th>Участь</th><th>Коли може</th><th class="num">Разів</th></tr></thead><tbody>${list.map(row).join("")}</tbody></table></div>
      <label class="chk" style="margin-top:8px"><input type="checkbox" data-act="dt-all" ${st.all ? "checked" : ""}> показати й тих, хто уроків не веде</label>`);
  }
  function admPanel(S) {
    const L = D.leaders(S), note = [1, 2, 3, 4, 5].some((d) => S.adm[d]) ? "призначено" : "не призначено", ids = new Set(S.clsIds), cls = S.T.classes.filter((c) => Z.gradeOf(c.name) > 4).sort((a, b) => Z.classSort(a.name, b.name));
    const opts = (d) => [...new Set([...L, ...(S.adm[d] ? [S.adm[d]] : [])])].map((n) => `<option value="${esc(n)}" ${n === S.adm[d] ? "selected" : ""}>${esc(short(n))}</option>`).join("");
    return box("dtadm", "Чергові адміністратори й класи", `адміністраторів ${note}; ${ids.size ? `класи: ${esc(cls.filter((c) => ids.has(c.id)).map((c) => c.name).join(", "))}` : "чергових класів немає"}`, false, `
      <p class="help" style="margin:10px 0">Черговий адміністратор — однаковий на весь семестр за днями тижня. ${L.length ? lnk("dt-adm-auto", "Розподілити по черзі") : ""}</p>
      <div class="dtadm">${[1, 2, 3, 4, 5].map((d) => `<label class="field"><span>${D.DAYS[d - 1]}</span><select data-act="dt-adm" data-key="${d}"><option value="">— немає —</option>${opts(d)}</select></label>`).join("")}</div>
      <p class="help" style="margin:16px 0 8px">Чергові класи: щотижня інший, по черзі. Позначте, які класи чергують.</p>
      <div class="dtcls">${cls.map((c) => `<label class="chk"><input type="checkbox" data-act="dt-cls" data-key="${esc(c.id)}" ${ids.has(c.id) ? "checked" : ""}> ${esc(c.name)}</label>`).join("")}</div>
      ${S.rep && S.cls.length ? `<div class="dtadm" style="margin-top:12px">${S.cls.map((c, i) => `<label class="field"><span>${D.weekText(S.weeks[i].days)}</span><select data-act="dt-cw" data-key="${c.mon}">${cls.map((x) => `<option value="${esc(x.id)}" ${x.id === c.id ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select></label>`).join("")}</div>` : ""}`);
  }

  // ---------- складання ----------
  function make(o) {
    const S = setup(), t = today(), first = !S.made, going = S.made && !S.rep && t > S.term.from; // семестр уже йде — минулі дні лишаються
    A.toast("Складаю графік…", 20000);
    setTimeout(() => {
      const C = D.compose(S, Object.assign({ from: going ? t : "", seed: st.seed }, o)), empty = C.empty ? ` Порожніх місць: ${C.empty} — цих днів бракує вчителів.` : "";
      if (first) ui.dtposts = ui.dtwho = false; // налаштування згортаються: далі — сам графік
      const ok = setDuty((v) => { v.plan = C.plan; if (first && !v.adm) v.adm = D.suggestAdm(S); }, o && o.keep ? `Готово.${empty}` : `${first ? "Графік складено." : `Графік складено заново${going ? " від сьогодні" : ""}. Попередній поверне кнопка «Скасувати» вгорі.`}${empty}`);
      if (!ok) A.toast("Графік не змінився: краще розставити вже не вийшло", 4500);
      if (first) window.scrollTo(0, 0);
    }, 40);
  }
  // зміна місць чи повторення: графік одразу доповнюється або складається заново
  function setPosts(fn, msg) { return setDuty((v) => { v.posts = (v.posts && v.posts.length ? v.posts : D.POSTS).map((p) => Object.assign({}, p)); fn(v.posts); }, msg); }
  function onRep(v) {
    const S = setup(), J2 = Z.normalize(Object.assign({}, A.J, { duty: Object.assign({}, A.J.duty, { [term().from]: Object.assign({}, (A.J.duty || {})[term().from], { rep: v, plan: {}, x: {} }) }) }));
    const plan = S.made ? D.compose(D.setup(A.ctx, J2, term())).plan : {};
    setDuty((x) => { if (v) x.rep = v; else delete x.rep; x.plan = plan; delete x.x; }, S.made ? "Графік складено заново. Попередній поверне кнопка «Скасувати» вгорі." : "");
  }

  // ---------- діалоги ----------
  const optList = (list, cur) => {
    const o = (c) => `<option value="${esc(c.name)}" ${c.name === cur ? "selected" : ""}>${esc(short(c.name))} — ${esc([c.lessons === "уроків немає" ? "" : c.lessons, times(c.n), ...c.why].filter(Boolean).join(", "))}</option>`, ok = list.filter((c) => c.ok), no = list.filter((c) => !c.ok);
    return `<option value="">— нікого —</option>${ok.length ? `<optgroup label="Можуть цього дня">${ok.map(o).join("")}</optgroup>` : ""}${no.length ? `<optgroup label="Не підходять">${no.map(o).join("")}</optgroup>` : ""}`;
  };
  const rowText = (S, r) => (S.rep ? `${D.DS[r.wd - 1]}${S.rep > 1 ? `, ${r.w}-й тиждень` : ""}` : `${D.DS[r.wd - 1]}, ${dm(r.id)}`);
  // одне місце графіка: поставити іншого або поміняти двох місцями
  function cellDialog(key) {
    const S = setup(), s = S.slot.get(key);
    if (!s) return;
    const d = S.rep ? "" : s.row.id, w = d ? D.whoOn(S, s, d) : { name: S.plan[key] || "" };
    if (w.x) { subDialog(`${d}|${s.post.id}|${s.j}`); return; }
    const cur = S.plan[key] || "", i0 = S.rows.indexOf(s.row), t = today(), late = (r) => S.rep || r.id >= t || s.row.id < t;
    const swaps = S.slots.filter((x) => S.plan[x.key] && late(x.row) && D.canSwap(S, key, x.key)).sort((a, b) => Math.abs(S.rows.indexOf(a.row) - i0) - Math.abs(S.rows.indexOf(b.row) - i0)).slice(0, 60);
    const rb = (v, html) => `<label class="chk"><input type="radio" name="dtK" value="${v}" ${v === "set" ? "checked" : ""}><span>${html}</span></label>`;
    A.openDialog(`${s.post.n}: ${S.rep ? rowText(S, s.row) : Z.dateLong(d)}`, `${cur ? `<p style="margin-bottom:10px">Зараз чергує <b>${esc(cur)}</b>.</p>` : ""}
      <div class="tcell">${rb("set", `поставити вчителя<select id="dtWho" aria-label="Учитель">${optList(D.candidates(S, key), cur)}</select>`)}
      ${cur && swaps.length ? rb("swap", `поміняти місцями з<select id="dtSwap" aria-label="З ким поміняти"><option value="">— оберіть —</option>${swaps.map((x) => `<option value="${esc(x.key)}">${esc(`${rowText(S, x.row)}, ${x.post.n.toLowerCase()} — ${short(S.plan[x.key])}`)}</option>`).join("")}</select>`) : ""}</div>
      ${S.rep ? `<p class="help" style="margin-top:10px">Зміна стосується всіх таких днів семестру. Замінити чергового на один день можна в «Замінах на день».</p>` : ""}<p id="dlgMsg" class="small" role="status"></p>`,
    [{ label: "Скасувати" }, { label: "Зберегти", cls: "primary", action: () => {
      if ($('input[name="dtK"]:checked').value === "swap") {
        const k2 = $("#dtSwap").value;
        if (!k2) { A.dlgMsg("Оберіть, з ким поміняти."); return false; }
        setDuty((v) => { const a = v.plan[key], b = v.plan[k2]; put(v, "plan", key, b); put(v, "plan", k2, a); }, `Поміняли місцями: ${short(S.plan[key])} і ${short(S.plan[k2])}`);
      } else setDuty((v) => put(v, "plan", key, $("#dtWho").value || null));
      return true;
    } }], (dl) => { for (const [id, v] of [["#dtWho", "set"], ["#dtSwap", "swap"]]) if ($(id, dl)) $(id, dl).addEventListener("change", () => { $(`input[name="dtK"][value="${v}"]`, dl).checked = true; }); });
  }
  // заміна чергового на один день: ключ «дата|місце|номер»
  function subDialog(k) {
    const [d, p, j] = k.split("|"), T0 = terms().find((t) => d >= t.from && d <= t.to), S = T0 && D.setup(A.ctx, A.J, T0), s = S && S.slots.find((x) => x.post.id === p && String(x.j) === j && x.row.dates.includes(d));
    if (!s) return;
    const w = D.whoOn(S, s, d), gone = Z.absentOn(A.J, d).has(w.was), list = D.candidates(S, s.key, d).filter((c) => c.name !== w.was || !gone), best = gone && !w.x && list.find((c) => c.ok), back = { label: "Повернути за графіком", action: () => { setDuty((v) => put(v, "x", k, null), "Чергує за графіком", T0.from); } };
    A.openDialog(`${s.post.n}: ${Z.dateLong(d)}`, `<p style="margin-bottom:10px">За графіком чергує <b>${esc(w.was || "нікого")}</b>${gone ? " — відсутній(-я)" : ""}. Хто чергуватиме цього дня?</p>
      <label class="field"><span>Чергує лише цього дня</span><select id="dtSub">${optList(list, best ? best.name : w.name)}</select></label>
      <p class="help" style="margin-top:10px">Угорі ті, хто досі чергував рідше. Графік на інші дні не зміниться.</p>`,
    [{ label: "Скасувати" }, ...(w.x ? [back] : []), { label: "Зберегти", cls: "primary", action: () => { const n = $("#dtSub").value; setDuty((v) => put(v, "x", k, n === w.was ? null : n || "-"), n ? `Цього дня чергує ${short(n)}` : "Цього дня місце без чергового", T0.from); } }]);
  }

  // ---------- документ і текст ----------
  const fileTerm = () => `${Z.termName(A.T, st.term)} ${Z.schoolYear(A.T)}`.replace("/", "-");
  function docDuty() {
    const S = setup(), months = S.rep ? [] : [...new Set(S.rows.map((r) => r.id.slice(0, 7)))], t = today();
    A.docDialog({ what: `графік чергування вчителів, ${D.termText(A.T, S.term)}`, name: `Графік чергування ${fileTerm()}`,
      extra: (o) => `${months.length ? `<label class="field" style="margin-bottom:10px"><span>За який час</span><select id="ddPer"><option value="">увесь семестр (на затвердження)</option>${months.map((m) => `<option value="${m}">${esc(Z.monthName(m))} (на стенд)</option>`).join("")}</select></label>` : ""}
        <fieldset class="pick" style="margin:0 0 10px"><legend>Додати в документ</legend><label class="chk"><input type="checkbox" id="ddPpl" ${o.dutyPeople === false ? "" : "checked"}> перелік за вчителями: дати й місця кожного</label>
        <label class="chk"><input type="checkbox" id="ddMemo" ${o.dutyMemo ? "checked" : ""}> пам'ятку чергового вчителя</label><textarea id="ddMemoT" rows="6" aria-label="Текст пам'ятки" ${o.dutyMemo ? "" : "hidden"}>${esc(o.dutyMemoText || D.MEMO)}</textarea></fieldset>`,
      extra2: (o) => `<label class="chk" style="margin-top:8px"><input type="checkbox" id="ddUnion" ${o.dutyUnion === false ? "" : "checked"}> Гриф «ПОГОДЖЕНО» з профспілковим комітетом (угорі зліва)</label><label class="field" id="ddUnionL"><span>Голова профспілкового комітету: Ім'я та ПРІЗВИЩЕ</span><input id="ddUnionN" value="${esc(o.unionName || "")}"></label>`,
      bind: (d) => { const f = () => { $("#ddMemoT", d).hidden = !$("#ddMemo", d).checked; $("#ddUnionL", d).hidden = !$("#ddUnion", d).checked; }; $("#ddMemo", d).addEventListener("change", f); $("#ddUnion", d).addEventListener("change", f); f(); },
      read: (s, v) => { s.dutyPeople = $("#ddPpl").checked; s.dutyMemo = $("#ddMemo").checked; s.dutyMemoText = v("#ddMemoT") === D.MEMO ? "" : v("#ddMemoT"); s.dutyUnion = $("#ddUnion").checked; s.unionName = v("#ddUnionN"); s.per = months.length ? $("#ddPer").value : ""; },
      build: (s) => { const [from, to] = s.per ? Z.monthRange(s.per) : ["", ""]; return D.docDuty(setup(), Object.assign({}, s, { from, to, people: s.dutyPeople, memo: s.dutyMemo ? s.dutyMemoText || D.MEMO : "", union: s.dutyUnion })); } });
  }
  function textDialog() {
    const S = setup(), t = today(), weeks = S.weeks.filter((w) => w.days[w.days.length - 1] >= t), W = weeks.length ? weeks : S.weeks.slice(-1), names = D.totals(S).rows.filter((r) => r.n);
    const make2 = (v) => (v.startsWith("w") ? (() => { const w = S.weeks.find((x) => x.mon === v.slice(1)); return D.text(A.ctx, A.J, S, w.days[0], w.days[w.days.length - 1]); })() : D.textOne(S, v.slice(1), t));
    const first = "w" + W[0].mon;
    A.textDialog({ title: "Текст для вчителів", text: make2(first), extra: `<label class="field" style="margin-bottom:10px"><span>Що надіслати</span><select id="dtTxt"><optgroup label="Усім — графік на тиждень">${W.map((w) => `<option value="w${w.mon}">${D.weekText(w.days)}</option>`).join("")}</optgroup><optgroup label="Одному вчителю — усі його дати">${names.map((r) => `<option value="p${esc(r.name)}">${esc(r.name)}</option>`).join("")}</optgroup></select></label>`,
      bind: (d, set) => $("#dtTxt", d).addEventListener("change", (e) => set(make2(e.target.value))) });
  }

  // ---------- чергові в «Замінах на день» ----------
  function day(d) {
    const x = D.onDate(A.ctx, A.J, d);
    if (!x) return null;
    const away = x.list.filter((q) => q.away), li = (q) => `<li class="${q.away ? "is-away" : ""}"><span class="small muted">${esc(q.post)}</span><b>${esc(q.name ? short(q.name) : "нікого")}</b>${q.away ? '<span class="tag red">відсутній(-я)</span>' : q.x ? `<span class="tag blue" title="За графіком — ${esc(q.was || "нікого")}">заміна</span>` : ""}<button class="btn small${q.away ? " primary" : " ghost"}" type="button" data-act="dt-sub" data-key="${esc(q.xkey)}" aria-label="${q.away ? "Замінити" : "Змінити"}: ${esc(q.post)}">${q.away ? "Замінити" : "Змінити"}</button></li>`;
    return { alert: away.length > 0,
      issues: away.map((q) => ({ level: "warn", text: `${q.post}: черговий учитель ${short(q.name)} відсутній(-я). Призначте іншого в блоці «Чергування».` })),
      html: `<section class="panel"><div class="ph2"><h3>Чергування</h3>${x.cls ? `<span class="muted small">черговий клас — ${esc(x.cls.name)}</span>` : ""}</div><ul class="plain dtlist">${x.adm ? `<li class="${x.adm.away ? "is-away" : ""}"><span class="small muted">адміністратор</span><b>${esc(short(x.adm.name))}</b>${x.adm.away ? '<span class="tag red">відсутній(-я)</span>' : ""}</li>` : ""}${x.list.map(li).join("")}</ul></section>` };
  }
  // рядок у «Текст для вчителів» на день: лише коли хтось чергує замість іншого
  function share(d) {
    const x = D.onDate(A.ctx, A.J, d), L = x ? x.list.filter((q) => q.x && q.name) : [];
    return L.length ? `Чергування: ${L.map((q) => `${q.post.toLowerCase()} — ${short(q.name)}${q.was ? ` (замість ${short(q.was)})` : ""}`).join("; ")}.` : "";
  }

  return {
    id: "chergy", label: "Чергування", open, bar, view, day, share,
    click: {
      "dt-term": (b) => { st.term = +b.dataset.key; st.mark = ""; A.render(); },
      "dt-make": () => { const S = setup(); if (S.made) st.seed++; make(); },
      "dt-fix": () => make({ keep: true }),
      "dt-cell": (b) => cellDialog(b.dataset.key), "dt-sub": (b) => subDialog(b.dataset.key),
      "dt-xdel": (b) => setDuty((v) => put(v, "x", b.dataset.key, null), "Чергує за графіком"),
      "dt-past": () => { st.past = !st.past; A.render(); },
      "dt-padd": () => { setPosts((L) => { const id = String(Math.max(0, ...L.map((p) => +p.id || 0)) + 1); L.push({ id, n: "Нове місце" }); }); const i = $$("input[data-act='dt-pn']", A.main).pop(); if (i) { i.focus(); i.select(); } },
      "dt-pdel": (b) => setPosts((L) => L.splice(L.findIndex((p) => p.id === b.dataset.key), 1), "Місце прибрано"),
      "dt-no": (b) => { const [name, d] = b.dataset.key.split("|"); setDuty((v) => { const cur = ((v.no || {})[name] || []), n = cur.includes(+d) ? cur.filter((x) => x !== +d) : [...cur, +d]; put(v, "no", name, n.length ? n : null); }); },
      "dt-adm-open": () => { ui.dtadm = true; A.render(); const el = $("[data-keep='dtadm']", A.main); el.scrollIntoView({ block: "start" }); const f = $("select", el); if (f) f.focus({ preventScroll: true }); },
      "dt-adm-auto": () => setDuty((v) => { v.adm = D.suggestAdm(setup()); }, "Чергових адміністраторів розподілено"),
      "dt-doc": docDuty, "dt-text": textDialog,
    },
    change: {
      "dt-mark": (el) => { st.mark = el.value; A.render(); },
      "dt-pn": (el) => { const n = el.value.trim(); if (n) setPosts((L) => { L.find((p) => p.id === el.dataset.key).n = n; }); el.value = el.defaultValue; },
      "dt-pk": (el) => setPosts((L) => { L.find((p) => p.id === el.dataset.key).k = +el.value; }),
      "dt-rep": (el) => onRep(+el.value),
      "dt-share": (el) => { const p = setup().by.get(el.dataset.key), v2 = +el.value; setDuty((v) => put(v, "who", p.name, v2 === p.def ? null : v2)); },
      "dt-all": (el) => { st.all = el.checked; A.render(); },
      "dt-adm": (el) => setDuty((v) => put(v, "adm", el.dataset.key, el.value || null)),
      "dt-cls": (el) => { const ids = setup().clsIds, id = el.dataset.key, order = (A.T.classes || []).slice().sort((a, b) => Z.classSort(a.name, b.name)).map((c) => c.id); setDuty((v) => { const n = el.checked ? [...ids, id] : ids.filter((x) => x !== id); v.cls = order.filter((x) => n.includes(x)); }); },
      "dt-cw": (el) => { const S = setup(), auto = D.autoClass(S, el.dataset.key); setDuty((v) => put(v, "cw", el.dataset.key, el.value === auto ? null : el.value)); },
    },
  };
});
