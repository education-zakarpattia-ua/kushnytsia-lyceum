/*
 * Графік контрольних робіт: модель без інтерфейсу (працює в браузері й у Node — для тестів).
 *
 * Дні беруться з розкладу уроків (чергування тижнів, канікули): контрольну можна поставити лише тоді, коли в класу є цей предмет,
 * і не більше однієї на день; понад обмеження на тиждень — із попередженням. Скільки контрольних потрібно, визначає вчитель:
 * загальної норми немає, тож типова кількість — лише орієнтир за годинами на тиждень.
 *
 * У журналі — розділ tests: { "початок семестру": {
 *   max?: { up: 3, low: 2 }             — щонайбільше на тиждень у 5–11 і в 1–4 класах, якщо не так, як типово
 *   need?: { "id класу|Предмет": 2 }    — скільки потрібно за семестр, якщо не так, як типово (0 — не проводити)
 *   list?: { "id класу|Предмет|дата": 1 — контрольна робота, або текст, що саме: «диктант» }
 *   ok?: { "id класу|Предмет|дата": 1 } — учителя того дня немає, але роботу проведе той, хто його замінює } }
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./zaminy.js"), require("./cherguvannia.js"));
  else root.Exams = factory(root.Zaminy, root.Duty);
})(typeof self !== "undefined" ? self : this, function (Z, D) {
  "use strict";
  const str = (x) => String(x == null ? "" : x).trim(), obj = Z.obj, cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
  const isYmd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
  const MAX = { up: 3, low: 2 }, KINDS = ["діагностувальна", "тематична", "підсумкова", "диктант", "переказ", "твір", "аудіювання", "читання", "письмо", "говоріння", "тестування", "практична"];
  const DS = D.DS, dm = (d) => d.slice(8) + "." + d.slice(5, 7), dow = (d) => DS[Z.weekday(d) - 1];

  // ---------- що є в розкладі ----------
  // Предмети уроку: «Німецька мова та інформатика» двох груп — два предмети, у кожного свій учитель
  function units(p) {
    const parts = Z.partsOf(p.s);
    return parts.length > 1 && parts.length === p.t.length ? parts.map((s, i) => ({ s: cap(s), t: [p.t[i]] })) : [{ s: cap(p.s), t: p.t }];
  }
  // Семестр за розкладом: days: [{ d, i: № навчального дня, wd, v, mon }], cls: [{ id, name, grade, len: дата → № останнього уроку,
  //   subj: [{ s, t: [учителі], h: годин на тиждень, at: дата → { n: [№ уроків], t: [учителі] } }], by: назва → предмет }]
  const CAL = new WeakMap();
  function calendar(T, term) {
    let m = CAL.get(T);
    if (!m) CAL.set(T, (m = new Map()));
    const key = term.from + term.to;
    if (m.has(key)) return m.get(key);
    const weeks = D.weeksOf(T, term), days = weeks.flatMap((w) => w.days.map((d) => ({ d, wd: Z.weekday(d), v: w.v, mon: w.mon })));
    days.forEach((x, i) => { x.i = i; });
    const cls = (T.classes || []).slice().sort((a, b) => Z.classSort(a.name, b.name)).map((c) => {
      const by = new Map(), len = new Map(), of = (wd) => (c.days && c.days[String(wd)]) || [], uni = (l, v) => { const p = Z.pick(l, v); return p ? units(p) : []; };
      const get = (s) => { if (!by.has(s)) by.set(s, { s, t: [], h: 0, at: new Map() }); return by.get(s); };
      for (let wd = 1; wd <= 5; wd++) for (const l of of(wd)) for (const v of [1, 2]) for (const q of uni(l, v)) { const u = get(q.s); u.h += 0.5; q.t.forEach((t) => u.t.includes(t) || u.t.push(t)); }
      for (const x of days) of(x.wd).forEach((l, i) => uni(l, x.v).forEach((q) => {
        const at = get(q.s).at, a = at.get(x.d) || { n: [], t: [] };
        if (!a.n.includes(i + 1)) a.n.push(i + 1);
        q.t.forEach((t) => a.t.includes(t) || a.t.push(t));
        at.set(x.d, a); len.set(x.d, i + 1);
      }));
      return { id: c.id, name: c.name, grade: Z.gradeOf(c.name), len, by, subj: [...by.values()].sort((a, b) => Z.subjRank(a.s) - Z.subjRank(b.s) || a.s.localeCompare(b.s, "uk")) };
    });
    const R = { weeks, days, at: new Map(days.map((x) => [x.d, x])), cls, byC: new Map(cls.map((c) => [c.id, c])) };
    m.set(key, R);
    return R;
  }

  // ---------- скільки потрібно ----------
  const CTRL = /^(українськ|зарубіжна|іноземн|англ|нім|франц|математ|алгебр|геометр|інформат|природ|пізнаємо|біолог|географ|фізика|хімі|астроном|істор|всесвіт|правозн|громадян)/i;
  // орієнтир за годинами на тиждень; у початкових класах і з решти предметів — лише якщо поставити самим
  const defNeed = (c, u) => (c.grade >= 5 && CTRL.test(u.s) ? (u.h >= 3 ? 3 : u.h >= 1.5 ? 2 : 1) : 0);

  // S = { term, T, J, days, at, weeks, cls, byC, max, need, ok, tests: [{ key, c, cn, s, d, kind, u: предмет, les: урок того дня або null, ok }], on: «клас|дата» → контрольні }
  function setup(ctx, J, term) {
    const own = obj(obj(J.tests)[term.from]), C = calendar(ctx.T, term), S = { term, T: ctx.T, J, days: C.days, at: C.at, weeks: C.weeks, cls: C.cls, byC: C.byC, max: Object.assign({}, MAX, obj(own.max)), need: obj(own.need), tests: [], on: new Map() };
    for (const [key, v] of Object.entries(obj(own.list))) {
      const [c, s, d] = key.split("|"), k = C.byC.get(c), u = (k && k.by.get(s)) || null, x = { key, c, cn: k ? k.name : c, s, d, kind: v === 1 ? "" : v, u, les: (u && u.at.get(d)) || null, ok: !!obj(own.ok)[key] };
      S.tests.push(x);
      if (!S.on.has(`${c}|${d}`)) S.on.set(`${c}|${d}`, []);
      S.on.get(`${c}|${d}`).push(x);
    }
    S.tests.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : Z.classSort(a.cn, b.cn) || a.s.localeCompare(b.s, "uk")));
    return S;
  }
  const needOf = (S, c, u) => { const own = S.need[`${c.id}|${u.s}`]; return own == null ? defNeed(c, u) : own; };
  const limit = (S, c) => (c.grade >= 5 ? S.max.up : S.max.low);
  const onDay = (S, c, d) => S.on.get(`${c.id}|${d}`) || [];
  // контрольні класу за тиждень із понеділка mon (except — не рахувати цю)
  const week = (S, c, mon, except) => [0, 1, 2, 3, 4].flatMap((i) => onDay(S, c, Z.addDays(mon, i))).filter((x) => x.key !== except);
  // рядки «клас — предмет»: { c, u, need, list, miss }; f: { c: id класу, s: предмет, t: ПІБ }
  function rows(S, f) {
    f = f || {};
    return S.cls.filter((c) => !f.c || c.id === f.c).flatMap((c) => c.subj.filter((u) => (!f.t || u.t.includes(f.t)) && (!f.s || u.s === f.s)).map((u) => {
      const list = S.tests.filter((x) => x.c === c.id && x.s === u.s), need = needOf(S, c, u);
      return { c, u, need, list, miss: Math.max(0, need - list.length) };
    }));
  }
  // День для контрольної предмета u в класі c: { st, n: [№ уроків], other: чия контрольна вже є, week: скільки інших того тижня, away, short }
  // st: "none" — предмета немає, "own" — уже стоїть, "taken" — того дня інша контрольна, "full" — понад обмеження на тиждень, "away" — учителя немає, "free"
  function dayState(S, c, u, d, skip) {
    const les = u.at.get(d), x = { st: "free", n: les ? les.n : [], other: null, week: 0, away: false, short: !!Z.shortDay(S.T, d) }, key = `${c.id}|${u.s}|${d}`;
    if (!les) return Object.assign(x, { st: "none" });
    x.other = onDay(S, c, d).find((q) => q.s !== u.s && q.key !== skip) || null;
    x.week = week(S, c, Z.monday(d), key).filter((q) => q.key !== skip).length;
    x.away = awayAt(S, les, d);
    x.st = onDay(S, c, d).some((q) => q.s === u.s) ? "own" : x.other ? "taken" : x.week >= limit(S, c) ? "full" : x.away ? "away" : "free";
    return x;
  }
  // нікого з учителів предмета того уроку немає (за журналом)
  function awayAt(S, les, d) { const abs = Z.absentOn(S.J, d); return les.t.length > 0 && les.t.every((t) => les.n.every((n) => Z.isAbsent(abs, t, n))); }

  // ---------- перевірка ----------
  // що не так (від дня from): [{ level, x: контрольна, text, away: учителя немає }]
  function problems(S, from) {
    const out = [], over = new Set();
    for (const x of S.tests) {
      if (from && x.d < from) continue;
      const c = S.byC.get(x.c), who = `${x.cn}, ${x.s}, ${dm(x.d)}`;
      if (!c || !x.u) { out.push({ level: "error", x, text: `${who} — такого предмета в розкладі класу вже немає` }); continue; }
      if (!x.les) { out.push({ level: "error", x, text: `${who} — ${S.at.has(x.d) ? "цього предмета того дня немає в розкладі" : (Z.holidayName(S.T, x.d) || "поза семестром").toLowerCase()}` }); continue; }
      const same = onDay(S, c, x.d);
      if (same.length > 1 && same[0] !== x) out.push({ level: "error", x, text: `${who} — того дня вже є контрольна (${same[0].s})` });
      const mon = Z.monday(x.d), W = week(S, c, mon), id = `${c.id}|${mon}`;
      if (W.length > limit(S, c) && !over.has(id)) { over.add(id); out.push({ level: "warn", x: W[W.length - 1], text: `${x.cn}, тиждень із ${dm(mon)} — ${W.length} ${Z.plural(W.length, "контрольна", "контрольні", "контрольних")}, а щонайбільше ${limit(S, c)}` }); }
      if (!x.ok && awayAt(S, x.les, x.d)) out.push({ level: "warn", x, away: true, text: `${who} — ${x.les.t.map(Z.shortName).join(", ")} того дня ${x.les.t.length > 1 ? "відсутні" : "відсутній(-я)"}` });
    }
    return out.sort((a, b) => (a.level === b.level ? 0 : a.level === "error" ? -1 : 1));
  }

  // ---------- автоматична розстановка ----------
  // Ставить лише ті контрольні, яких бракує: рівномірно за семестр, не частіше за обмеження, по змозі у вівторок — четвер, не на першому й
  // не на останньому уроці, не в сусідні дні й так, щоб учитель не перевіряв зошити кількох класів за один день.
  // o: { c: id класу, s: предмет, t: ПІБ — лише його предмети, from: з якого дня }. Повертає { add: [ключі], left: [{ c, u, n }] — чого не вдалося поставити }
  function compose(S, o) {
    o = o || {};
    const from = o.from && o.from > S.term.from ? o.from : S.term.from, first = S.days.findIndex((x) => x.d >= from), jobs = [], busy = new Map(), left = [];
    const load = (t, d, k) => busy.set(`${t}|${d}`, (busy.get(`${t}|${d}`) || 0) + k);
    for (const x of S.tests) if (x.les) x.les.t.forEach((t) => load(t, x.d, 1));
    if (first >= 0) for (const c of S.cls.filter((x) => !o.c || x.id === o.c)) {
      const P = [], R = rows(S, { c: c.id, s: o.s, t: o.t }).filter((r) => r.miss).map((r) => { const later = r.list.filter((x) => x.d >= from).map((x) => S.at.get(x.d)).filter(Boolean); return { r, later, N: r.miss + later.length }; });
      const A = first ? first : Math.min(4, S.days.length - 1), E = Math.max(A, S.days.length - 5); // без першого й останнього тижня семестру
      for (const { r, later, N } of R) {
        // предмети з однаковою кількістю контрольних зсунуто один відносно одного, щоб тижні були завантажені рівно
        const same = R.filter((q) => q.N === N), ph = 0.5 + 0.45 * ((same.findIndex((q) => q.r === r) + 0.5) / same.length), aim = Array.from({ length: N }, (_, i) => A + (E - A) * ((i + ph) / N));
        for (const x of later) { let b = 0; aim.forEach((a, i) => { if (Math.abs(a - x.i) < Math.abs(aim[b] - x.i)) b = i; }); aim.splice(b, 1); }
        aim.slice(0, r.miss).forEach((to) => P.push({ u: r.u, to, i: -1 }));
      }
      if (P.length) jobs.push({ c, P });
    }
    for (let round = 0; round < 2; round++) for (const { c, P } of jobs) {
      if (round) P.forEach((p) => { if (p.i >= 0) p.u.at.get(S.days[p.i].d).t.forEach((t) => load(t, S.days[p.i].d, -1)); });
      place(S, c, P, first, busy);
      P.forEach((p) => { if (p.i >= 0) p.u.at.get(S.days[p.i].d).t.forEach((t) => load(t, S.days[p.i].d, 1)); });
    }
    const add = jobs.flatMap(({ c, P }) => P.filter((p) => p.i >= 0).map((p) => `${c.id}|${p.u.s}|${S.days[p.i].d}`));
    for (const { c, P } of jobs) for (const u of new Set(P.map((p) => p.u))) { const n = P.filter((p) => p.u === u && p.i < 0).length; if (n) left.push({ c, u, n }); }
    return { add, left };
  }
  // один клас: точний розподіл «контрольна — день — тиждень», далі дрібні поліпшення
  function place(S, c, P, first, busy) {
    const L = limit(S, c), fixed = new Set(S.tests.filter((x) => x.c === c.id && S.at.has(x.d)).map((x) => S.at.get(x.d).i)), had = new Map(), W = (i) => S.days[i].mon;
    fixed.forEach((i) => had.set(W(i), (had.get(W(i)) || 0) + 1));
    const cost = (p, i) => {
      const x = S.days[i], les = p.u.at.get(x.d), last = c.len.get(x.d);
      return 2 * ((i - p.to) / 5) ** 2 + (x.wd === 1 || x.wd === 5 ? 1.5 : 0) + (les.n[0] === 1 ? 1 : 0) + (last > 5 && les.n[les.n.length - 1] === last ? 1 : 0)
        + (Z.shortDay(S.T, x.d) ? 8 : 0) + (awayAt(S, les, x.d) ? 30 : 0) + les.t.reduce((a, t) => a + 1.5 * (busy.get(`${t}|${x.d}`) || 0), 0);
    };
    const more = [0, 0, 3, 8, 15, 24]; // котра контрольна за тиждень — наскільки гірше
    const own = new Map(P.map((p) => [p, S.days.filter((x) => x.i >= first && p.u.at.has(x.d) && !fixed.has(x.i)).map((x) => x.i)]));
    // потік: контрольна → день → тиждень → стік
    const D1 = [...new Set([...own.values()].flat())], W1 = [...new Set(D1.map(W))], nP = P.length, dn = new Map(D1.map((i, k) => [i, 1 + nP + k])), wn = new Map(W1.map((m, k) => [m, 1 + nP + D1.length + k])), end = 1 + nP + D1.length + W1.length, arcs = [], who = [];
    P.forEach((p, k) => { arcs.push([0, 1 + k, 1, 0]); who.push(null); for (const i of own.get(p)) { arcs.push([1 + k, dn.get(i), 1, cost(p, i)]); who.push([p, i]); } });
    for (const i of D1) { arcs.push([dn.get(i), wn.get(W(i)), 1, 0]); who.push(null); }
    for (const m of W1) for (let k = (had.get(m) || 0) + 1; k <= L; k++) { arcs.push([wn.get(m), end, 1, more[Math.min(k, 5)]]); who.push(null); }
    P.forEach((p) => { p.i = -1; });
    D.flow(end + 1, arcs, 0, end).forEach((x, k) => { if (x && who[k]) who[k][0].i = who[k][1]; });
    // сусідні дні й кілька контрольних за тиждень враховуються разом
    const Q = P.filter((p) => p.i >= 0), total = () => {
      const on = new Set(fixed), wk = new Map(had);
      let s = 0;
      for (const p of Q) { s += cost(p, p.i); on.add(p.i); wk.set(W(p.i), (wk.get(W(p.i)) || 0) + 1); }
      for (const n of wk.values()) { if (n > L) s += 1000 * (n - L); for (let k = 1; k <= n; k++) s += more[Math.min(k, 5)]; }
      for (const i of on) if (on.has(i + 1) && S.days[i + 1].mon === W(i)) s += 3.5;
      return s;
    };
    let best = total();
    for (let pass = 0, ok = true; ok && pass < 12; pass++) {
      ok = false;
      for (const p of Q) {
        const taken = new Map(Q.map((q) => [q.i, q]));
        for (const i of own.get(p)) {
          const q = taken.get(i), was = p.i;
          if (q === p || (q && !own.get(q).includes(was))) continue;
          p.i = i; if (q) q.i = was;
          const s = total();
          if (s < best - 1e-6) { best = s; ok = true; taken.set(i, p); if (q) taken.set(was, q); else taken.delete(was); } else { p.i = was; if (q) q.i = i; }
        }
      }
    }
  }

  // ---------- контрольні на дату (для «Замін на день») ----------
  // [{ …контрольна, away: учителя немає, sub: хто проведе урок замість нього, off: чому не відбудеться }]
  function onDate(ctx, J, d) {
    const term = (ctx.T.terms || []).find((t) => d >= t.from && d <= t.to);
    if (!term || !obj(J.tests)[term.from]) return [];
    const S = setup(ctx, J, term);
    return S.tests.filter((x) => x.d === d).map((x) => {
      const its = x.les ? J.items.filter((it) => it.d === d && it.c === x.c && x.les.n.includes(it.n)) : [], other = (it) => it.t && it.s && Z.subjKey(it.s) !== Z.subjKey(x.s);
      const lost = its.find((it) => it.x || other(it));
      return Object.assign({}, x, { away: !!x.les && awayAt(S, x.les, d), sub: its.filter((it) => it.t && !other(it)).map((it) => it.t).filter((t, i, a) => a.indexOf(t) === i),
        off: !x.les ? "цього предмета того дня немає в розкладі" : lost ? (lost.x ? "урок не проводиться" : `замість нього — ${lost.s}`) : "" });
    }).sort((a, b) => (a.les ? a.les.n[0] : 99) - (b.les ? b.les.n[0] : 99) || Z.classSort(a.cn, b.cn));
  }

  // ---------- розділ журналу ----------
  function norm(x) {
    const out = {};
    for (const f of Object.keys(obj(x)).sort()) {
      if (!isYmd(f)) continue;
      const v = obj(x[f]), o = {}, max = {}, need = {}, list = {}, ok = {};
      for (const k of ["up", "low"]) { const n = Math.round(+obj(v.max)[k]); if (n >= 1 && n <= 5 && n !== MAX[k]) max[k] = n; }
      for (const k of Object.keys(obj(v.need)).sort()) { const n = Math.round(+v.need[k]); if (k.split("|").length === 2 && v.need[k] !== null && n >= 0 && n <= 20) need[k] = n; }
      for (const k of Object.keys(obj(v.list)).sort()) { const p = k.split("|"), n = v.list[k]; if (p.length === 3 && p[0] && p[1] && isYmd(p[2]) && n) list[k] = typeof n === "string" && str(n) ? str(n).slice(0, 60) : 1; }
      for (const k of Object.keys(obj(v.ok)).sort()) if (v.ok[k] && list[k]) ok[k] = 1;
      for (const [k, q] of Object.entries({ max, need, list, ok })) if (Object.keys(q).length) o[k] = q;
      if (Object.keys(o).length) out[f] = o;
    }
    return Object.keys(out).length ? out : null;
  }
  Z.addPart("tests", norm);

  // ---------- документи й текст ----------
  const SHORT = { "українська мова": "Укр. мова", "українська література": "Укр. літ.", "зарубіжна література": "Зар. літ.", "іноземна мова": "Іноз. мова", "іноземна мова i": "Іноз. І", "іноземна мова ii": "Іноз. ІІ", "математика": "Матем.", "інформатика": "Інформ.",
    "природознавство": "Природ.", "пізнаємо природу": "Природа", "географія": "Геогр.", "геометрія": "Геом.", "громадянська освіта": "Гром. осв.", "правознавство": "Право", "астрономія": "Астрон.", "літературне читання": "Літ. чит.", "я досліджую світ": "ЯДС",
    "фізична культура": "Фізк.", "образотворче мистецтво": "Обр. мист.", "музичне мистецтво": "Муз. мист.", "мистецтво": "Мист.", "трудове навчання": "Труд. навч.", "дизайн і технології": "Дизайн", "християнська етика": "Етика", "фінансова грамотність": "Фін. грам.", "здоров'я, безпека та добробут": "ЗБД" };
  const abbr = (s) => SHORT[str(s).toLowerCase().replace(/[’ʼ`]/g, "'")] || s;
  const lesNums = (n) => (n.length > 1 && n.every((x, i) => !i || x === n[i - 1] + 1) ? `${n[0]}–${n[n.length - 1]}` : n.join(", ")); // «4–5», «1, 5»
  const lesText = (n) => `${lesNums(n)}-й ${n.length > 1 ? "уроки" : "урок"}`, nb = (s) => Z.shortName(s).replace(/\. /g, ".\u00a0");
  const termText = (S) => D.termText(S.T, S.term), byGrade = (g) => (g === "5" ? (c) => c.grade >= 5 && c.grade <= 9 : g === "10" ? (c) => c.grade >= 10 : g === "1" ? (c) => c.grade < 5 : null);
  // класи для документа: "" — усі, де є контрольні; "5" — 5–9, "10" — 10–11, "1" — 1–4, "c:id" — один клас
  function pickCls(S, who) {
    const has = new Set(S.tests.map((x) => x.c)), f = String(who || "").startsWith("c:") ? (c) => c.id === who.slice(2) : byGrade(who) || (() => true);
    return S.cls.filter((c) => has.has(c.id) && f(c));
  }
  // o: { view: "subj" — предмети × класи, "date" — дні × класи, "cls" — окремо кожен клас, "who" — за вчителями; who: класи (pickCls), from, to, …заголовок і підпис, як у Z.docDay }
  function docTests(S, o) {
    o = o || {};
    const p = (text, x) => Object.assign({ type: "p", text, size: 12, after: 4 }, x), C = pickCls(S, o.who), ids = new Set(C.map((c) => c.id)), whole = !o.from || (o.from <= S.term.from && o.to >= S.term.to);
    const L = S.tests.filter((x) => ids.has(x.c) && (whole || (x.d >= o.from && x.d <= o.to))), one = String(o.who || "").startsWith("c:") && C[0], lvl = one ? `, ${one.name} клас` : o.who === "5" ? ", 5–9 класи" : o.who === "10" ? ", 10–11 класи" : o.who === "1" ? ", 1–4 класи" : "";
    const blocks = [Z.headBlock(o), p("Графік контрольних робіт", { bold: true, size: 14, align: "center", before: 4, after: 0 }), p((whole ? `на ${termText(S)}` : Z.periodName(o.from, o.to).replace(/^за /, "на ")) + lvl, { align: "center", after: 8 })];
    const view = one && o.view !== "who" ? "cls" : o.view || "subj", kind = (x) => (x.kind ? ` (${x.kind})` : ""), small = C.length > 9 ? 8 : 9;
    if (!L.length) blocks.push(p("Контрольних робіт не заплановано."));
    else if (view === "subj") {
      const subj = [...new Set(L.map((x) => x.s))].sort((a, b) => Z.subjRank(a) - Z.subjRank(b) || a.localeCompare(b, "uk"));
      blocks.push({ type: "table", size: small, widths: [18, ...C.map(() => 82 / C.length)], align: ["left", ...C.map(() => "center")], head: ["Предмет", ...C.map((c) => c.name)], rows: subj.map((s) => [s, ...C.map((c) => L.filter((x) => x.s === s && x.c === c.id).map((x) => dm(x.d) + kind(x)).join("\n"))]) });
    } else if (view === "date") {
      const days = [...new Set(L.map((x) => x.d))].sort();
      blocks.push({ type: "table", size: small, widths: [9, ...C.map(() => 91 / C.length)], align: ["left", ...C.map(() => "center")], head: ["День", ...C.map((c) => c.name)], rows: days.map((d) => [`${dow(d)}, ${dm(d)}`, ...C.map((c) => L.filter((x) => x.d === d && x.c === c.id).map((x) => abbr(x.s) + kind(x)).join("\n"))]) });
    } else if (view === "cls") {
      const t = (c) => ({ type: "table", size: 10, widths: [15, 12, 40, 33], align: ["left", "center", "left", "left"], head: ["День", "Урок", "Предмет", "Вчитель"], rows: L.filter((x) => x.c === c.id).map((x) => [`${dow(x.d)}, ${dm(x.d)}`, x.les ? x.les.n.join(", ") : "", x.s + kind(x), (x.les ? x.les.t : x.u ? x.u.t : []).map(nb).join(", ")]) });
      for (const c of C) { const T = t(c); if (T.rows.length) blocks.push(...(one ? [T] : [{ type: "group", blocks: [p(`${c.name} клас`, { bold: true, before: 8 }), T] }])); }
    } else {
      const by = new Map();
      for (const x of L) for (const t of x.u ? x.u.t : [""]) { if (!by.has(t)) by.set(t, new Map()); const m = by.get(t), k = `${x.c}|${x.s}`; if (!m.has(k)) m.set(k, []); m.get(k).push(x); }
      const rows2 = [...by].sort((a, b) => a[0].localeCompare(b[0], "uk")).flatMap(([t, m]) => [...m.values()].sort((a, b) => Z.classSort(a[0].cn, b[0].cn)).map((l, i) => [...(i ? [] : [{ t: t || "—", rs: m.size }]), l[0].cn, l[0].s, l.map((x) => dm(x.d) + kind(x)).join(", ")]));
      blocks.push({ type: "table", size: 10, widths: [30, 8, 30, 32], align: ["left", "center", "left", "left"], head: ["Вчитель", "Клас", "Предмет", "Дати"], rows: rows2 });
    }
    if (o.signName || o.signPos) blocks.push({ type: "sign", role: o.signPos || "", name: o.signName || "" });
    return { title: "Графік контрольних робіт", landscape: (view === "subj" || view === "date") && C.length > 5, blocks };
  }
  // Тексти для месенджера: клас, учитель (від дня from) або тиждень усіх класів
  const line = (x) => `${dm(x.d)}, ${dow(x.d).toLowerCase()} — ${x.s}${x.kind ? ` (${x.kind})` : ""}${x.les ? `, ${lesText(x.les.n)}` : ""}`, orAll = (L, from) => { const l = L.filter((x) => !from || x.d >= from); return l.length ? l : L; };
  function textClass(S, id, from) {
    const L = orAll(S.tests.filter((x) => x.c === id), from);
    return `Контрольні роботи, ${(S.byC.get(id) || { name: id }).name} клас, ${termText(S)}:\n${L.map(line).join("\n") || "поки не заплановано"}`;
  }
  function textTeacher(S, name, from) {
    const R = rows(S, { t: name }).map((r) => ({ r, l: orAll(r.list, from) })).filter((x) => x.l.length);
    return `${Z.shortName(name)} — контрольні роботи, ${termText(S)}:\n${R.map(({ r, l }) => `${r.c.name}, ${r.u.s}: ${l.map((x) => `${dm(x.d)} (${dow(x.d).toLowerCase()}${x.kind ? ", " + x.kind : ""})`).join(", ")}`).join("\n") || "поки не заплановано"}`;
  }
  function textWeek(S, mon) {
    const to = Z.addDays(mon, 4), L = S.tests.filter((x) => x.d >= mon && x.d <= to), days = [...new Set(L.map((x) => x.d))], w = S.weeks.find((x) => x.mon === mon);
    return `Контрольні роботи ${D.weekText(w ? w.days : [mon, to])}${days.length ? "" : ": не заплановано"}` + days.map((d) => `\n\n${D.DAYS[Z.weekday(d) - 1]}, ${dm(d)}\n` + L.filter((x) => x.d === d).map((x) => `${x.cn} — ${x.s}${x.kind ? ` (${x.kind})` : ""}${x.les ? `, ${lesText(x.les.n)}` : ""}`).join("\n")).join("");
  }

  return { MAX, KINDS, DS, calendar, units, defNeed, setup, needOf, limit, onDay, week, rows, dayState, awayAt, problems, compose, onDate, norm, abbr, lesNums, lesText, termText, pickCls, docTests, textClass, textTeacher, textWeek, dm, dow };
});
