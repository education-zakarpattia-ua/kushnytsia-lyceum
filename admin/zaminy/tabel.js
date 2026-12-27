/*
 * Табель обліку робочого часу й години заміни для бухгалтерії: модель без інтерфейсу (працює в браузері й у Node — для тестів).
 *
 * Явки й години за місяць: вчителям — за розкладом уроків, решті — за годинами на тиждень; відсутності й заміни — з журналу замін.
 * Позначки — як у типовій формі № П-5 (наказ Держкомстату від 05.12.2008 № 489). Форма рекомендована: заклад може додати свої.
 *
 * У журналі — розділ tab:
 *   { mode?: "avg" — години вчителів порівну на 5 днів (типово — за розкладом),
 *     hol?: 1 — святкові дні неробочі (типово робочі: під час воєнного стану ст. 73 КЗпП не діє),
 *     day?: { "дата": 1 — робочий день, 0 — неробочий }, — для всіх
 *     who?: { "ПІБ": { own?: 1 — доданий вручну, немає в розділі «Працівники», off?: 1 — не вести в табелі, no?: табельний номер,
 *                      a?: працює з дати, z?: працює по дату, ok?: посада на сайті, для якої години за нормою перевірено,
 *                      rows?: [{ p: посада, tt?: 1 — години за розкладом уроків | w?: годин на тиждень | d?: [години по днях, пн–нд] }] } },
 *     fix?: { "рррр-мм": { "ПІБ|посада": { "дд": "ТН" — позначка | "6" — години | "-" — порожня клітинка } } } }
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./zaminy.js"));
  else root.Tabel = factory(root.Zaminy);
})(typeof self !== "undefined" ? self : this, function (Z) {
  "use strict";
  const str = (x) => String(x == null ? "" : x).trim();
  const obj = Z.obj, num = Z.num;
  const isYmd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
  const low = (x) => str(x).charAt(0).toLocaleLowerCase("uk-UA") + str(x).slice(1);

  // ---------- позначки ----------
  // w — день відпрацьовано (коди 01–07); k — позначають усі календарні дні, зокрема вихідні (лікарняний, відпустки)
  const CODES = [
    { c: "Р", n: "01", t: "робочий день", w: 1 },
    { c: "РВ", n: "06", t: "робота у вихідний чи святковий день", w: 1 },
    { c: "ВД", n: "07", t: "відрядження", w: 1 },
    { c: "ТН", n: "26", t: "тимчасова непрацездатність (лікарняний)", k: 1 },
    { c: "НН", n: "27", t: "неоплачувана тимчасова непрацездатність", k: 1 },
    { c: "ІН", n: "22", t: "інший невідпрацьований час за законом (курси, донорство, військові збори)" },
    { c: "ПК", n: "", t: "підвищення кваліфікації (своя позначка закладу)" },
    { c: "В", n: "08", t: "основна щорічна відпустка", k: 1, y: 1 },
    { c: "Д", n: "09", t: "додаткова щорічна відпустка", k: 1, y: 1 },
    { c: "ДО", n: "15", t: "додаткова відпустка працівникам, які мають дітей", k: 1, y: 1 },
    { c: "Ч", n: "10", t: "додаткова відпустка постраждалим від Чорнобильської катастрофи", k: 1 },
    { c: "Н", n: "12", t: "відпустка у зв'язку з навчанням", k: 1 },
    { c: "ТВ", n: "11", t: "творча відпустка", k: 1 },
    { c: "НА", n: "18", t: "відпустка без збереження зарплати за згодою сторін", k: 1 },
    { c: "ДБ", n: "14", t: "відпустка без збереження зарплати, яку надають обов'язково", k: 1 },
    { c: "НБ", n: "13", t: "відпустка без збереження зарплати у зв'язку з навчанням", k: 1 },
    { c: "БЗ", n: "19", t: "інша відпустка без збереження зарплати", k: 1 },
    { c: "ВП", n: "16", t: "відпустка у зв'язку з вагітністю та пологами, для догляду за дитиною до 3 років", k: 1 },
    { c: "ДД", n: "17", t: "відпустка для догляду за дитиною до 6 років", k: 1 },
    { c: "П", n: "23", t: "простій" },
    { c: "ПР", n: "24", t: "прогул" },
    { c: "С", n: "25", t: "страйк" },
    { c: "НП", n: "21", t: "тимчасове переведення до іншого роботодавця" },
    { c: "НД", n: "20", t: "неповний робочий день (тиждень) з ініціативи роботодавця" },
    { c: "НЗ", n: "28", t: "неявка з нез'ясованих причин" },
    { c: "ІВ", n: "29", t: "інша неявка, передбачена колективним договором" },
    { c: "І", n: "30", t: "інша причина неявки" },
  ];
  const CODE = new Map(CODES.map((x) => [x.c, x]));
  const codeInfo = (c) => CODE.get(c) || { c, n: "", t: "позначка закладу" };
  // причина з журналу → позначка. Курси — ІН (лист Мінсоцполітики від 29.06.2016 № 813/13/84-16)
  const REASONS = [
    [/лікарн|хвор|непрацезд|травм/i, "ТН"], [/відрядж/i, "ВД"], [/курс|кваліф|семінар|тренінг/i, "ІН"],
    [/вагітн|полог|декрет|до (3|трьох)|догляд\S* за дит/i, "ВП"], [/без збереж|власний рах|за свій|неоплач/i, "НА"],
    [/навчальн|сесі/i, "Н"], [/творч/i, "ТВ"], [/маю\S* дітей|на дітей|соціальн\S* відпуст/i, "ДО"], [/додатков\S* відпуст/i, "Д"], [/відпуст/i, "В"],
    [/прості|просто[юї]/i, "П"], [/прогул/i, "ПР"], [/страйк/i, "С"], [/військ|мобіліз|збори|донор|суд|відгул|громадськ|державн/i, "ІН"],
  ];
  // { c, sure }: причини немає — «нез'ясовані причини», причину не розпізнано — «інша»
  function guessCode(why) {
    if (!str(why)) return { c: "НЗ", sure: false };
    const r = REASONS.find(([re]) => re.test(why));
    return r ? { c: r[1], sure: true } : { c: "І", sure: false };
  }
  const codeOf = (a) => (a.code ? { c: a.code, sure: true } : guessCode(a.why));

  // ---------- робочі дні ----------
  const D = (y, m, d) => new Date(Date.UTC(y, m - 1, d, 12)).toISOString().slice(0, 10);
  // Великдень за юліанською пасхалією (так святкують ПЦУ й УГКЦ)
  function easter(y) {
    const a = y % 4, b = y % 7, c = y % 19, d = (19 * c + 15) % 30, e = (2 * a + 4 * b - d + 34) % 7, k = d + e + 114;
    return Z.addDays(D(y, Math.floor(k / 31), (k % 31) + 1), 13);
  }
  // святкові й неробочі дні (ст. 73 КЗпП) та дні, на які з них переноситься вихідний (ст. 67)
  function holidays(y) {
    const E = easter(y), out = new Map([[D(y, 1, 1), "Новий рік"], [D(y, 3, 8), "Міжнародний жіночий день"], [E, "Великдень"], [D(y, 5, 1), "День праці"], [D(y, 5, 8), "День пам'яті та перемоги над нацизмом"], [Z.addDays(E, 49), "Трійця"],
      [D(y, 6, 28), "День Конституції України"], [D(y, 7, 15), "День Української Державності"], [D(y, 8, 24), "День Незалежності України"], [D(y, 10, 1), "День захисників і захисниць України"], [D(y, 12, 25), "Різдво Христове"]]);
    for (const [d, t] of [...out]) if (Z.weekday(d) > 5) { let x = Z.addDays(d, 1); while (Z.weekday(x) > 5 || out.has(x)) x = Z.addDays(x, 1); out.set(x, "вихідний за " + t); }
    return out;
  }
  const holMemo = new Map();
  const holidayOn = (d) => { const y = +d.slice(0, 4); if (!holMemo.has(y)) holMemo.set(y, holidays(y)); return holMemo.get(y).get(d) || ""; };
  // { work, off: чому неробочий }
  function dayInfo(P, d) {
    const own = obj(P.day)[d], hol = P.hol ? holidayOn(d) : "", we = Z.weekday(d) > 5;
    if (own != null) return { work: !!own, off: own ? "" : "неробочий день" };
    return hol ? { work: false, off: hol, hol: true } : { work: !we, off: we ? "вихідний" : "" };
  }

  // ---------- посади й години ----------
  // годин на тиждень на ставку: асистент вчителя — 25, вихователь — 30, керівник гуртка — 18, решта — 40
  const NORMS = [[/^асистент вчителя/i, 25], [/^вихователь/i, 30], [/^керівник (гуртка|секції|студії)/i, 18], [/^(директор|заступник|практичний психолог|психолог|соціальний педагог|педагог-організатор|бібліотекар|завідувач|секретар|діловод|інспектор|медична|сестра)/i, 40]];
  const normOf = (p) => { const n = NORMS.find(([re]) => re.test(p)); return n ? n[1] : null; };
  // Посади з розділу «Працівники» сайту; уроки в розкладі — завжди окремим рядком «за розкладом».
  // Години за нормою — лише коли посада одна (або керівна): хто поєднує кілька, зазвичай працює не на повну ставку, і скільки саме — знають у ліцеї
  function guessRows(p) {
    let rows = [];
    for (const x of str(p.role).split(/\s*[,;]\s*/).filter(Boolean)) {
      if (!/^(вчитель|учитель|викладач)/i.test(x)) rows.push({ p: low(x) });
      else if (!rows.some((r) => r.tt)) rows.push({ p: low(x), tt: 1 });
    }
    if (p.teaches && !rows.some((r) => r.tt)) rows.push({ p: "вчитель", tt: 1 });
    // уроків у розкладі немає: працює на іншій посаді, а якщо її не вказано — години невідомі
    if (!p.teaches) rows = rows.some((r) => !r.tt) ? rows.filter((r) => !r.tt) : rows.map((r) => ({ p: r.p }));
    if (!rows.length) return [{ p: "" }];
    return rows.map((r) => (!r.tt && normOf(r.p) && (rows.length === 1 || /^(директор|заступник)/i.test(r.p)) ? { p: r.p, w: normOf(r.p) } : r));
  }
  const weekOf = (r) => (r.d ? r.d.reduce((a, b) => a + (b || 0), 0) : r.w == null ? null : r.w);
  const rowId = (name, r) => name + "|" + (r.tt ? "tt" : str(r.p).toLocaleLowerCase("uk-UA"));
  const assumed = (r) => !r.tt && r.w != null; // години з норм на ставку, їх треба перевірити
  // люди в табелі: спершу адміністрація, далі за абеткою, наприкінці — додані вручну.
  // [{ name, own, off, no, a, z, role, cat, rows, guess: посади не підтверджено }]
  function people(ctx, J) {
    const who = obj(obj(J.tab).who), out = [];
    const rank = (x) => (x.own ? 3 : /^директор/i.test(x.role) ? 0 : /^заступник директора/i.test(x.role) ? 1 : 2);
    for (const p of ctx.people.values()) {
      const w = obj(who[p.name]);
      if (p.left && !(w.rows && !w.off)) continue;
      const rows = w.rows || guessRows(p);
      out.push({ name: p.name, own: false, off: !!w.off, no: w.no || "", a: w.a || "", z: w.z || "", role: p.role, cat: p.cat, rows, guess: !w.rows && w.ok !== p.role && rows.some(assumed) });
    }
    for (const [name, w] of Object.entries(who)) if (w.own && !ctx.people.has(name)) out.push({ name, own: true, off: !!w.off, no: w.no || "", a: w.a || "", z: w.z || "", role: "", cat: "", rows: w.rows || [{ p: "" }], guess: false });
    return out.sort((x, y) => rank(x) - rank(y) || x.name.localeCompare(y.name, "uk"));
  }

  // ---------- табель за період ----------
  // уроків учителя цього дня; спільний урок двох класів — один. skip — [від, до]: уроки, на яких його не було
  const lessons = (plan, name, skip) => new Set((plan.byT.get(name) || []).filter((x) => !skip || x.n < skip[0] || x.n > skip[1]).map((x) => x.n)).size;
  // середні години вчителя по днях тижня (уроки через тиждень — 0,5): для канікул і поділу порівну
  function weekHours(T) {
    const m = new Map(), seen = new Set();
    for (const c of T.classes || []) for (const k of Object.keys(c.days || {})) (c.days[k] || []).forEach((l, i) => {
      for (const v of [1, 2]) { const p = Z.pick(l, v); if (p) for (const t of p.t) { const id = [t, k, i, v].join("|"); if (seen.has(id)) continue; seen.add(id); if (!m.has(t)) m.set(t, [0, 0, 0, 0, 0]); m.get(t)[k - 1] += 0.5; } }
    });
    return m;
  }
  const r2 = (x) => Math.round(x * 100) / 100;
  // o: { at: (дата) => розклад того дня }
  // → { from, to, days: [{ d, n, wd, work, off, brk }], rows: [{ id, name, p, no, tt, week, guess, cells: [{ c, h, … }], days, hours, miss: [[позначка, днів]], sub }], subs, ask }
  function report(ctx, J, from, to, o) {
    o = o || {};
    const P = obj(J.tab), T = ctx.T, at = o.at || (() => T), days = [], plans = new Map(), weeks = new Map();
    const plan = (d) => { if (!plans.has(d)) plans.set(d, Z.dayPlan(at(d), d)); return plans.get(d); };
    const week = (d) => { const t = at(d); if (!weeks.has(t)) weeks.set(t, weekHours(t)); return weeks.get(t); };
    for (let d = from; d <= to; d = Z.addDays(d, 1)) { const i = dayInfo(P, d); days.push(Object.assign({ d, n: +d.slice(8), wd: Z.weekday(d), school: Z.isSchoolDay(T, d) }, i, { brk: i.work && !Z.isSchoolDay(T, d) ? Z.holidayName(T, d) : "" })); }
    const abs = new Map(), skips = days.map((x) => Z.absentOn(J, x.d));
    for (const a of J.absences) if (a.to >= from && a.from <= to) { if (!abs.has(a.t)) abs.set(a.t, []); abs.get(a.t).push(a); }
    const list = people(ctx, J), rows = [], ask = { hours: [], guess: [], why: [] };
    const subs = subHours(ctx, J, from, to, { at });
    for (const m of list) {
      if (m.off || (m.a && m.a > to) || (m.z && m.z < from)) continue;
      const mine = abs.get(m.name) || [];
      if (m.guess) ask.guess.push(m.name);
      m.rows.forEach((r, k) => {
        const id = rowId(m.name, r), wk = weekOf(r);
        if (!r.tt && wk == null) ask.hours.push(m.name);
        const fixes = days.map((x) => obj(obj(obj(P.fix)[x.d.slice(0, 7)])[id])[x.d.slice(8)]);
        const cells = days.map((x, i) => {
          const base = { c: "", h: null };
          if ((m.a && x.d < m.a) || (m.z && x.d > m.z)) return Object.assign(base, { out: true });
          // скільки годин мало бути цього дня
          const avg = r.tt ? (week(x.d).get(m.name) || [0, 0, 0, 0, 0]) : null, sum = avg ? avg.reduce((a, b) => a + b, 0) : 0;
          const should = () => (r.tt ? (P.mode === "avg" || x.wd > 5 ? r2(sum / 5) : x.school ? lessons(plan(x.d), m.name) : avg[x.wd - 1]) : r.d ? r.d[x.wd - 1] || 0 : wk == null ? 0 : r2(wk / 5));
          const calc = () => {
            const away = mine.filter((a) => x.d >= a.from && x.d <= a.to), whole = away.find((a) => !a.n1 && !a.n2);
            const h = should(), skip = !whole && away.length && r.tt && x.school ? skips[i].get(m.name) : null;
            const left = skip ? lessons(plan(x.d), m.name, skip) : 0, lost = skip ? lessons(plan(x.d), m.name) - left : 0;
            // відсутність на частину дня: решта уроків проведена; якщо не лишилося жодного — це цілий день
            const a = whole || (skip && lost && !left ? away[0] : null);
            if (a) {
              const g = codeOf(a), inf = codeInfo(g.c);
              if (!x.work && (!inf.k || (inf.y && x.hol))) return Object.assign(base, { off: true });
              return { c: g.c, h: inf.w ? h : null, ask: !g.sure, abs: a.id, why: a.why || "" };
            }
            if (!x.work) return Object.assign(base, { off: true });
            if (r.d && !r.d[x.wd - 1]) return Object.assign(base, { free: true }); // не його день: працює неповний тиждень
            return { c: "Р", h: skip ? Math.max(0, r2(h - lost)) : h, part: lost || 0 };
          };
          const f = fixes[i], own = calc();
          if (f == null) return own;
          const res = f === "-" ? { c: "", h: null } : CODE.has(f) || !/^\d/.test(f) ? { c: f, h: codeInfo(f).w ? should() : null } : { c: x.work ? "Р" : "РВ", h: +f };
          return Object.assign(res, { fix: true, was: own });
        });
        const miss = new Map(), work = cells.filter((c) => c.c && codeInfo(c.c).w);
        for (const c of cells) if (c.c && !codeInfo(c.c).w) miss.set(c.c, (miss.get(c.c) || 0) + 1);
        rows.push({ id, name: m.name, first: k === 0, p: r.p, no: m.no, own: m.own, cat: m.cat, tt: !!r.tt, week: r.tt ? r2((week(to).get(m.name) || []).reduce((a, b) => a + b, 0)) : wk, guess: m.guess && assumed(r), cells,
          days: work.length, hours: r2(work.reduce((a, c) => a + (c.h || 0), 0)), miss: [...miss], sub: k === 0 ? subs.rows.find((s) => s.name === m.name) || null : null });
      });
    }
    const ids = new Set(list.filter((m) => !m.off).map((m) => m.name));
    for (const a of J.absences) if (a.to >= from && a.from <= to && ids.has(a.t) && !codeOf(a).sure) ask.why.push(a);
    ask.hours = [...new Set(ask.hours)];
    return { from, to, days, rows, subs, ask, off: list.filter((m) => m.off).map((m) => m.name), work: days.filter((x) => x.work).length, away: new Set(rows.filter((r) => r.miss.length).map((r) => r.name)).size, codes: usedCodes(rows) };
  }
  // які позначки є в табелі (для умовних позначень під ним)
  function usedCodes(rows) {
    const s = new Set(rows.flatMap((r) => r.cells.filter((c) => c.c && (c.c !== "Р" || !c.h)).map((c) => c.c)));
    return [...CODES.filter((x) => s.has(x.c)), ...[...s].filter((c) => !CODE.has(c)).map(codeInfo)];
  }

  // ---------- години заміни ----------
  // Одна година — один урок, навіть якщо це спільний урок кількох класів. «Об'єднані групи» — учитель провів урок одразу з двома групами
  // класу, свою й відсутнього колеги: за роз'ясненням МОН і профспілки (лист від 16.02.2021 № 1/11-1004) це оплачують як заняття в одній групі.
  // → { levels: ["1–4 кл.", …], rows: [{ name, cat, lv: [годин за рівнями], total, merged, dates: [{ d, h }], was: [ПІБ] }], total, merged, long: [{ t, from, to }] }
  function subHours(ctx, J, from, to, o) {
    const at = (o && o.at) || (() => ctx.T), plans = new Map(), by = new Map(), once = new Set();
    const top = Math.max(11, ...(ctx.T.classes || []).map((c) => Z.gradeOf(c.name)));
    const items = J.items.filter((i) => i.t && !i.x && i.d >= from && i.d <= to).sort((a, b) => a.d.localeCompare(b.d) || a.n - b.n || Z.classSort(a.cn || a.c, b.cn || b.c));
    for (const it of items) {
      if (!plans.has(it.d)) plans.set(it.d, Z.dayPlan(at(it.d), it.d));
      const l = (plans.get(it.d).byT.get(it.was) || []).find((x) => x.c === it.c && x.n === it.n);
      if (!by.has(it.t)) by.set(it.t, { name: it.t, cat: (ctx.people.get(it.t) || {}).cat || "", lv: [0, 0, 0], total: 0, merged: 0, dates: [], was: [] });
      const r = by.get(it.t), k = [it.d, it.n, it.t].join("|");
      if (!r.was.includes(it.was)) r.was.push(it.was);
      if (once.has(k)) continue;
      once.add(k);
      if (l && l.grp.includes(it.t)) { r.merged++; continue; }
      const g = Z.gradeOf(it.cn || ((ctx.T.classes || []).find((c) => c.id === it.c) || {}).name);
      r.lv[g > 9 ? 2 : g > 4 ? 1 : 0]++; r.total++;
      const last = r.dates[r.dates.length - 1];
      if (last && last.d === it.d) last.h++; else r.dates.push({ d: it.d, h: 1 });
    }
    const rows = [...by.values()].sort((a, b) => a.name.localeCompare(b.name, "uk"));
    // відсутність понад два місяці (кілька записів поспіль — одна): таку заміну оплачують за тарифікацією, а не погодинно
    const long = [], who = new Set(items.map((i) => i.was));
    for (const t of who) {
      let cur = null;
      const push = () => { if (cur && cur.to > plusMonths(cur.from, 2) && cur.from <= to && cur.to >= from) long.push(cur); };
      for (const a of J.absences.filter((x) => x.t === t && !x.n1 && !x.n2).sort((x, y) => x.from.localeCompare(y.from))) {
        if (cur && a.from <= Z.addDays(cur.to, 3)) { if (a.to > cur.to) cur.to = a.to; } else { push(); cur = { t, from: a.from, to: a.to }; }
      }
      push();
    }
    const add = (f) => rows.reduce((n, r) => n + f(r), 0);
    return { from, to, levels: ["1–4 кл.", "5–9 кл.", `10–${top} кл.`], rows, lv: [0, 1, 2].map((i) => add((r) => r.lv[i])), total: add((r) => r.total), merged: add((r) => r.merged), long };
  }
  function plusMonths(d, n) { const [y, m, dd] = d.split("-").map(Number), k = y * 12 + m - 1 + n, last = new Date(Date.UTC(Math.floor(k / 12), (k % 12) + 1, 0)).getUTCDate(); return D(Math.floor(k / 12), (k % 12) + 1, Math.min(dd, last)); }

  // ---------- збереження в журналі ----------
  function norm(x) {
    const out = {}, day = {}, who = {}, fix = {};
    if (x.mode === "avg") out.mode = "avg";
    if (x.hol) out.hol = 1;
    for (const d of Object.keys(obj(x.day)).sort()) if (isYmd(d)) day[d] = x.day[d] ? 1 : 0;
    for (const name of Object.keys(obj(x.who)).sort((a, b) => a.localeCompare(b, "uk"))) {
      const v = obj(x.who[name]), o = {};
      if (!str(name)) continue;
      if (v.own) o.own = 1;
      if (v.off) o.off = 1;
      if (str(v.no)) o.no = str(v.no).slice(0, 12);
      if (isYmd(v.a)) o.a = v.a;
      if (isYmd(v.z)) o.z = v.z;
      if (str(v.ok)) o.ok = str(v.ok);
      if (Array.isArray(v.rows)) {
        const seen = new Set();
        o.rows = v.rows.filter((r) => r && typeof r === "object").map((r) => {
          const q = { p: str(r.p).slice(0, 120) }, h = (n) => Math.min(168, Math.max(0, Math.round(+n * 100) / 100 || 0));
          if (r.tt) q.tt = 1; else if (Array.isArray(r.d) && r.d.some((n) => +n > 0)) q.d = Array.from({ length: 7 }, (_, i) => Math.min(24, h(r.d[i]))); else if (r.w != null && r.w !== "" && +r.w > 0) q.w = h(r.w);
          return q;
        }).filter((r) => { const k = rowId("", r); if (seen.has(k)) return false; seen.add(k); return true; });
        if (!o.rows.length) delete o.rows;
      }
      if (Object.keys(o).length) who[str(name)] = o;
    }
    for (const m of Object.keys(obj(x.fix)).sort()) {
      if (!/^\d{4}-\d{2}$/.test(m)) continue;
      const rows = {};
      for (const id of Object.keys(obj(x.fix[m])).sort((a, b) => a.localeCompare(b, "uk"))) {
        const v = obj(x.fix[m][id]), o = {};
        for (const d of Object.keys(v).sort()) {
          const s = str(v[d]).replace(",", ".");
          if (!/^\d{2}$/.test(d)) continue;
          if (s === "-" || /^[А-ЯІЇЄҐ]{1,3}$/.test(s)) o[d] = s;
          else if (/^\d+(\.\d+)?$/.test(s) && +s <= 24) o[d] = String(r2(+s));
        }
        if (Object.keys(o).length) rows[id] = o;
      }
      if (Object.keys(rows).length) fix[m] = rows;
    }
    for (const [k, v] of [["day", day], ["who", who], ["fix", fix]]) if (Object.keys(v).length) out[k] = v;
    return Object.keys(out).length ? out : null;
  }
  Z.addPart("tab", norm);
  // посаду перейменовано: ручні позначки в клітинках — за нею. pairs: [[стара посада, нова]]
  function moveFix(tab, name, pairs) {
    const fix = JSON.parse(JSON.stringify(obj(tab.fix)));
    for (const m of Object.keys(fix)) for (const [a, b] of pairs) { const x = rowId(name, a), y = rowId(name, b); if (x !== y && fix[m][x]) { fix[m][y] = Object.assign({}, fix[m][x], fix[m][y]); delete fix[m][x]; } }
    return fix;
  }

  // ---------- документи ----------
  const MONTHS_LOC = ["січень", "лютий", "березень", "квітень", "травень", "червень", "липень", "серпень", "вересень", "жовтень", "листопад", "грудень"];
  const WD = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Нд"];
  const monthOf = (R) => `${MONTHS_LOC[+R.from.slice(5, 7) - 1]} ${R.from.slice(0, 4)} р.`;
  const lastDay = (R) => Z.monthRange(R.from.slice(0, 7))[1];
  const isMonth = (R) => R.from.endsWith("-01") && R.to === lastDay(R);
  const spanName = (R) => (isMonth(R) ? `за ${monthOf(R)}` : Z.periodName(R.from, R.to));
  const missText = (r, sep) => r.miss.map(([c, n]) => `${c}\u00a0${n}`).join(sep || ", ");
  // текст клітинки: години, а якщо уроків немає — «Р»; відсутність — її позначка
  const cellText = (c) => (!c.c ? "" : c.c === "Р" && c.h ? num(c.h) : c.c === "РВ" && c.h ? num(c.h) : c.c);
  const signs = (o) => (o.signs || []).filter((s) => s.role || s.name).map((s) => ({ type: "sign", role: s.role || "", name: s.name || "" }));
  const CATS = { "вищої": "вища", "першої": "перша", "другої": "друга" };
  const catName = (c) => str(c).replace(/^спеціаліст (вищої|першої|другої) категорії$/i, (_, x) => CATS[x.toLowerCase()]).replace(/^Спеціаліст$/, "спеціаліст");
  const wasText = (r) => r.was.map((x) => Z.shortName(x).replace(/ /g, "\u00a0")).join(", ");
  // «число — відпрацьовано годин; Р — …; ТН — …»: лише позначки, які є в табелі
  function legendOf(R, half) {
    const noTt = R.rows.some((r) => !r.tt && r.cells.some((c) => c.c === "Р" && !c.h));
    const list = R.codes.filter((x) => x.c !== "Р"), p = half || noTt ? "робочий день" : "робочий день без уроків за розкладом";
    return [...(half ? [] : ["число — відпрацьовано годин"]), ...(half || R.codes.length > list.length ? [`Р — ${p}`] : []), ...list.map((x) => `${x.c} — ${x.t}`)];
  }
  // Табель. o: { school, code: ЄДРПОУ, approve…, signs: [{ role, name }], half: дві половини місяця — позначки й години окремо, як у формі П-5 }
  function docTabel(R, o) {
    o = o || {};
    const no = R.rows.some((r) => r.no), sub = R.subs.total + R.subs.merged > 0, half = o.half && R.days.length > 16;
    const grey = (x) => (x.work ? "" : "EDEDED"), S = (t, x) => Object.assign({ t }, x);
    const name = (r) => `${r.name}${r.p ? ", " + r.p : ""}`, tail = (r, rs) => [S(r.days ? String(r.days) : "—", { rs }), S(r.hours ? num(r.hours) : "—", { rs }), S(missText(r, "\n"), { rs }), ...(sub ? [S(r.sub && r.sub.total ? num(r.sub.total) : "", { rs })] : [])];
    const cols = half ? 16 : R.days.length, lead = no ? [4.5, 8, 26] : [4.5, 30], tailW = sub ? [6, 7.5, 9.5, 8.8] : [6, 7.5, 9.5], one = half ? 6.6 : R.days.length > 20 ? 4.05 : 6.2;
    const head = (rs, cells) => [S("№", { rs }), ...(no ? [S("Таб. №", { rs })] : []), S("Прізвище, ім'я, по батькові, посада", { rs }), ...cells];
    const totals = (rs) => [S("Днів", { rs }), S("Годин", { rs }), S("Неявки,\nднів", { rs }), ...(sub ? [S("Заміни,\nгод", { rs })] : [])];
    const dayHead = (x) => S(`${x.n}\n${WD[x.wd - 1]}`, { sh: x.work ? "E7E7E7" : "D6D6D6" }), pair = (c) => (c.c ? c.c + (c.h ? "\n" + num(c.h) : "") : "");
    const a = R.days.filter((x) => x.n < 16), b = R.days.filter((x) => x.n > 15), pad = (list) => [...list, ...Array.from({ length: 16 - list.length }, () => null)];
    const table = half
      ? { head: [head(2, [...pad(a).map((x) => (x ? dayHead(x) : S("×"))), ...totals(2)]), pad(b).map((x) => (x ? dayHead(x) : S("")))],
        rows: R.rows.flatMap((r, i) => { const cell = (x) => (x ? S(pair(r.cells[x.n - R.days[0].n]), { sh: grey(x) }) : S("×")); return [[S(String(i + 1), { rs: 2 }), ...(no ? [S(r.no, { rs: 2 })] : []), S(name(r), { rs: 2 }), ...pad(a).map(cell), ...tail(r, 2)], pad(b).map((x) => (x ? cell(x) : S("")))]; }) }
      : { head: [head(1, [...R.days.map(dayHead), ...totals(1)])], rows: R.rows.map((r, i) => [String(i + 1), ...(no ? [r.no] : []), name(r), ...r.cells.map((c, k) => S(cellText(c), { sh: grey(R.days[k]) })), ...tail(r, 1)]) };
    const p = (text, x) => Object.assign({ type: "p", text, size: 11, after: 3 }, x);
    const legend = legendOf(R, half);
    return { title: `Табель ${R.from} — ${R.to}`, landscape: true,
      blocks: [Object.assign(Z.headBlock(o), o.code ? { left: [{ text: o.school || "", bold: true }, `Код ЄДРПОУ ${o.code}`] } : {}), p("Табель обліку використання робочого часу", { bold: true, size: 14, align: "center", before: 4, after: 0 }), p(spanName(R), { size: 12, align: "center", after: 6 }),
        Object.assign({ type: "table", size: half ? 9 : 8, pad: 0.35, va: "center", widths: [...lead, ...Array.from({ length: cols }, () => one), ...tailW], align: ["center", ...(no ? ["center"] : []), "left", ...Array.from({ length: cols + tailW.length }, () => "center")] }, table),
        p(`Умовні позначення: ${legend.join("; ")}.${sub ? " «Заміни» — години заміщення тимчасово відсутніх учителів, понад години за розкладом." : ""}`, { size: 9, before: 2 }),
        ...signs(o)] };
  }
  // Відомість годин заміни
  const datesText = (r) => r.dates.map((x) => x.d.slice(8) + "." + x.d.slice(5, 7) + (x.h > 1 ? `\u00a0×${x.h}` : "")).join(", ");
  function docSubs(R, o) {
    o = o || {};
    const s = R.subs, p = (text, x) => Object.assign({ type: "p", text, size: 12, after: 4 }, x), m = s.merged > 0, v = (n) => (n ? num(n) : "");
    const rows = s.rows.map((r, i) => [String(i + 1), r.name, catName(r.cat), ...r.lv.map(v), v(r.total) || "—", ...(m ? [v(r.merged)] : []), datesText(r), wasText(r)]);
    return { title: `Години заміни ${R.from} — ${R.to}`, landscape: true,
      blocks: [Z.headBlock(o), p("Відомість обліку годин заміщення тимчасово відсутніх учителів", { bold: true, size: 14, align: "center", before: 6, after: 0 }), p(spanName(R), { align: "center", after: 8 }),
        rows.length ? { type: "table", size: 10, widths: [4, 24, 10, 7, 7, 8, 7, ...(m ? [9] : []), 21, 17], align: ["center", "left", "left", "center", "center", "center", "center", ...(m ? ["center"] : []), "left", "left"],
          head: ["№", "Прізвище, ім'я, по батькові", "Категорія", ...s.levels, "Разом, год", ...(m ? ["В об'єднаних групах"] : []), "Дати", "Кого заміщено"],
          rows: [...rows, ["", "Разом", "", ...s.lv.map(v), num(s.total), ...(m ? [v(s.merged)] : []), "", ""]] } : p("За цей період замін немає."),
        ...(m ? [p("«В об'єднаних групах» — уроки, які вчитель провів одразу з двома групами класу. До колонки «Разом» їх не включено: такі заняття оплачують як заняття в одній групі.", { size: 10 })] : []),
        ...s.long.map((x) => p(`${x.t}: відсутність понад два місяці (з ${Z.dateShort(x.from)}). Такі години оплачують не погодинно, а за тарифікацією.`, { size: 10 })), ...signs(o)] };
  }
  // Книга Excel: табель і години заміни (числа — числами)
  function book(R, o) {
    o = o || {};
    const no = R.rows.some((r) => r.no), sub = R.subs.total + R.subs.merged > 0, H = (v) => ({ v, b: 1, a: "center", f: "E7E7E7", br: 1, w: 1 }), C = (v, x) => Object.assign({ v, br: 1, a: "center" }, x), L = (v) => ({ v, br: 1, w: 1 });
    const n = R.days.length, lead = no ? 3 : 2, width = lead + n + (sub ? 4 : 3), title = (v, sz) => [{ v, b: 1, sz, a: "center" }];
    const val = (c) => (c.c && codeInfo(c.c).w && c.h && c.c !== "ВД" ? c.h : c.c);
    const table = { name: "Табель", landscape: true, freeze: [5, lead], repeat: [4, 5], widths: [4, ...(no ? [8] : []), 38, ...R.days.map(() => 4.6), 7, 8, 10, ...(sub ? [9] : [])], merges: [[1, 1, 1, width], [2, 1, 2, width], [3, 1, 3, width], ...Array.from({ length: width }, (_, i) => i + 1).filter((i) => i <= lead || i > lead + n).map((i) => [4, i, 5, i])],
      rows: [[{ v: o.school || "", b: 1 }], title("Табель обліку використання робочого часу", 14), title(spanName(R), 12),
        [H("№"), ...(no ? [H("Таб. №")] : []), H("Прізвище, ім'я, по батькові, посада"), ...R.days.map((x) => H(x.n)), H("Днів"), H("Годин"), H("Неявки, днів"), ...(sub ? [H("Заміни, год")] : [])],
        [H(""), ...(no ? [H("")] : []), H(""), ...R.days.map((x) => H(WD[x.wd - 1])), H(""), H(""), H(""), ...(sub ? [H("")] : [])],
        ...R.rows.map((r, i) => [C(i + 1), ...(no ? [C(r.no)] : []), L(`${r.name}${r.p ? ", " + r.p : ""}`), ...r.cells.map((c, k) => C(val(c), R.days[k].work ? {} : { f: "EDEDED" })), C(r.days), C(r.hours, { b: 1 }), C(missText(r)), ...(sub ? [C((r.sub && r.sub.total) || "")] : [])]),
        [], [{ v: `Умовні позначення: ${legendOf(R).join("; ")}` }]] };
    const s = R.subs, m = s.merged > 0;
    const subs = { name: "Години заміни", landscape: true, repeat: [3, 3], widths: [4, 36, 15, 9, 9, 10, 9, ...(m ? [12] : []), 34, 34], merges: [[1, 1, 1, m ? 10 : 9], [2, 1, 2, m ? 10 : 9]],
      rows: [title("Години заміщення тимчасово відсутніх учителів", 14), title(spanName(R), 12), [H("№"), H("Прізвище, ім'я, по батькові"), H("Категорія"), ...s.levels.map(H), H("Разом, год"), ...(m ? [H("В об'єднаних групах")] : []), H("Дати"), H("Кого заміщено")],
        ...s.rows.map((r, i) => [C(i + 1), L(r.name), C(catName(r.cat)), ...r.lv.map((x) => C(x || "")), C(r.total, { b: 1 }), ...(m ? [C(r.merged || "")] : []), L(datesText(r)), L(wasText(r))]),
        ...(s.rows.length ? [[C(""), Object.assign(L("Разом"), { b: 1 }), L(""), ...s.lv.map((x) => C(x || "", { b: 1 })), C(s.total, { b: 1 }), ...(m ? [C(s.merged || "", { b: 1 })] : []), L(""), L("")]] : [])] };
    return { sheets: s.rows.length ? [table, subs] : [table] };
  }

  return { CODES, codeInfo, guessCode, codeOf, easter, holidays, holidayOn, dayInfo, guessRows, normOf, weekOf, rowId, people, weekHours, report, subHours, plusMonths, norm, moveFix, cellText, missText, legendOf, spanName, datesText, docTabel, docSubs, book, catName, WD };
});
