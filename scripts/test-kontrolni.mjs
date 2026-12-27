// Перевірка графіка контрольних робіт (admin/zaminy/kontrolni.js) на справжньому розкладі ліцею.
// Навчальні дні, уроки класів і кількість контрольних рахуються тут ще раз, окремим способом.
// Запуск: node scripts/test-kontrolni.mjs
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const Z = require("../admin/zaminy/zaminy.js"), X = require("../admin/zaminy/kontrolni.js"), Docx = require("../admin/zaminy/docx.js");
const T = require("../schedule.json"), staff = require("../staff.json"), classes = require("../classes.json");
let fails = 0;
const ok = (name, cond, extra) => { console.log((cond ? "✓ " : "✗ ") + name + (cond || extra === undefined ? "" : " — " + extra)); if (!cond) fails++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const ctx = Z.prepare(T, staff, classes);
const J0 = (term, tests, rest) => Z.normalize({ ...rest, tests: { [term.from]: tests || {} } });
const setup = (term, tests, rest) => X.setup(ctx, J0(term, tests, rest), term);
const listOf = (keys) => Object.fromEntries(keys.map((k) => [k, 1]));

// ---------- незалежний календар і уроки ----------
const pad = (n) => String(n).padStart(2, "0"), ymd = (t) => { const d = new Date(t); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
const mondayOf = (d) => ymd(Date.parse(d) - ((new Date(d).getUTCDay() + 6) % 7) * 864e5);
function schoolDays(term) {
  const out = [];
  for (let t = Date.parse(term.from); t <= Date.parse(term.to); t += 864e5) { const d = ymd(t), w = new Date(t).getUTCDay(); if (w % 6 && !T.holidays.some((h) => d >= h.from && d <= h.to)) out.push(d); }
  return out;
}
const mondays = [...new Set(T.terms.flatMap(schoolDays).map(mondayOf))].sort();
const variant = (d) => ((mondays.indexOf(mondayOf(d)) + (T.firstVariant === 2 ? 1 : 0)) % 2) + 1;
// уроки класу того дня: [{ n, s, t }]
function lessons(c, d) {
  const v = variant(d), out = [];
  (c.days[String(new Date(d).getUTCDay())] || []).forEach((l, i) => {
    if (!l) return;
    const p = l.s.split(" / "), s = (p.length === 2 ? p[v - 1] : l.s).trim(), t = [].concat((p.length === 2 && v === 2 && l.t2 ? l.t2 : l.t) || []);
    if (s && s !== "—") out.push({ n: i + 1, s, t });
  });
  return out;
}
const byId = new Map(T.classes.map((c) => [c.id, c])), grade = (c) => parseInt(c.name, 10);
// годин на тиждень: середнє за двома варіантами
function hours(c) {
  const h = new Map();
  for (const l of Object.values(c.days).flat()) { if (!l) continue; const p = l.s.split(" / "); for (const s of p) if (s.trim() !== "—") h.set(s.trim(), (h.get(s.trim()) || 0) + 1 / p.length); }
  return h;
}
const NONE = /культура|мистецтв|навчання|технолог|етика|безпека|грамотність/i;
const wanted = (c) => (grade(c) < 5 ? [] : [...hours(c)].filter(([s]) => !NONE.test(s)).map(([s, h]) => [s, h >= 3 ? 3 : h >= 1.5 ? 2 : 1]));

// ---------- чернетка на весь семестр ----------
const drafts = [];
for (const [i, term] of T.terms.entries()) {
  const name = Z.termName(T, i), t0 = Date.now(), C = X.compose(setup(term)), ms = Date.now() - t0, days = new Set(schoolDays(term)), L = C.add.map((k) => { const [c, s, d] = k.split("|"); return { c: byId.get(c), s, d, k }; });
  drafts.push(C.add);
  const need = T.classes.reduce((a, c) => a + wanted(c).reduce((x, [, n]) => x + n, 0), 0);
  ok(`${name}: поставлено всі контрольні за орієнтиром (${need}, ${ms} мс)`, L.length === need && !C.left.length && new Set(C.add).size === need, `${L.length}, лишилося ${C.left.length}`);
  const cnt = {}; for (const x of L) cnt[`${x.c.id}|${x.s}`] = (cnt[`${x.c.id}|${x.s}`] || 0) + 1;
  const wrong = T.classes.flatMap((c) => wanted(c).filter(([s, n]) => cnt[`${c.id}|${s}`] !== n).map(([s, n]) => `${c.name} ${s} ${cnt[`${c.id}|${s}`]}≠${n}`));
  ok(`${name}: кожному предмету — стільки, скільки за годинами на тиждень`, !wrong.length, wrong.slice(0, 3).join("; "));
  const off = L.filter((x) => !days.has(x.d) || !lessons(x.c, x.d).some((l) => l.s === x.s));
  ok(`${name}: лише в навчальні дні, коли в класу є цей предмет`, !off.length, off.slice(0, 3).map((x) => x.k).join("; "));
  const perDay = {}, perWeek = {}, perT = {};
  for (const x of L) { const a = x.c.id + x.d, b = `${x.c.id}|${mondayOf(x.d)}`; perDay[a] = (perDay[a] || 0) + 1; perWeek[b] = (perWeek[b] || 0) + 1; for (const t of new Set(lessons(x.c, x.d).filter((l) => l.s === x.s).flatMap((l) => l.t))) perT[t + x.d] = (perT[t + x.d] || 0) + 1; }
  ok(`${name}: не більше однієї на день у класі`, Math.max(...Object.values(perDay)) === 1);
  ok(`${name}: не більше трьох на тиждень у класі`, Math.max(...Object.values(perWeek)) <= 3);
  ok(`${name}: в учителя не більше трьох класів за день, і то рідко`, Math.max(...Object.values(perT)) <= 3 && Object.values(perT).filter((n) => n > 1).length < need * 0.1, JSON.stringify(Object.values(perT).filter((n) => n > 1).length));
  const near = [], g = new Map();
  for (const x of L) { const k = x.c.id + x.s; if (!g.has(k)) g.set(k, []); g.get(k).push(x.d); }
  for (const [k, l] of g) { l.sort(); l.forEach((d, j) => { if (j && Date.parse(d) - Date.parse(l[j - 1]) < 21 * 864e5) near.push(k + d); }); }
  ok(`${name}: контрольні з одного предмета — щонайменше через три тижні`, !near.length, near.join("; "));
  const mons = [...new Set([...days].map(mondayOf))].sort().slice(4, -1), flat = T.classes.filter((c) => grade(c) > 4).map((c) => { const w = mons.map((m) => perWeek[`${c.id}|${m}`] || 0); return Math.max(...w) - Math.min(...w); });
  ok(`${name}: тижні завантажені рівно (різниця не більше двох)`, Math.max(...flat) <= 2, flat.join(" "));
  const wd = L.filter((x) => [2, 3, 4].includes(new Date(x.d).getUTCDay())).length;
  ok(`${name}: переважно вівторок — четвер (${Math.round(wd / L.length * 100)} %)`, wd / L.length > 0.62);
  const S = setup(term, { list: listOf(C.add) });
  ok(`${name}: перевірка накладок нічого не знаходить`, X.problems(S).length === 0);
  ok(`${name}: у рядках усі дати й нічого не бракує`, X.rows(S).every((r) => !r.miss) && X.rows(S).reduce((a, r) => a + r.list.length, 0) === need);
}
const term = T.terms[1], draft = drafts[1], c8 = T.classes.find((c) => c.name === "8-А"), days = schoolDays(term);

// ---------- стан кожного дня ----------
{
  const S = setup(term, { list: listOf(draft) }), c = S.byC.get(c8.id), mine = new Map(draft.filter((k) => k.startsWith(c8.id + "|")).map((k) => [k.split("|")[2], k.split("|")[1]])), bad = [];
  let n = 0;
  for (const u of c.subj) for (const d of days) {
    const x = X.dayState(S, c, u, d), les = lessons(c8, d).filter((l) => l.s === u.s), wk = days.filter((q) => mondayOf(q) === mondayOf(d) && q !== d && mine.has(q)).length;
    const want = !les.length ? "none" : mine.get(d) === u.s ? "own" : mine.has(d) ? "taken" : wk >= 3 ? "full" : "free";
    n++;
    if (x.st !== want || !same(x.n, les.map((l) => l.n))) bad.push(`${u.s} ${d}: ${x.st}, має бути ${want}`);
  }
  ok(`8-А: стан кожного дня для кожного предмета збігається з незалежним (${n})`, !bad.length, bad.slice(0, 3).join("; "));
  const hrs = hours(c8);
  ok("8-А: години на тиждень і вчителі предметів — за розкладом", c.subj.length === hrs.size && c.subj.every((u) => u.h === hrs.get(u.s) && u.t.length > 0));
}

// ---------- доповнення, обмеження, відбір ----------
{
  const keep = draft.filter((k, i) => i % 3), S = setup(term, { list: listOf(keep) }), C = X.compose(S);
  ok("Доповнення: ставить лише те, чого бракує, а поставлених дат не чіпає", C.add.length === draft.length - keep.length && C.add.every((k) => !keep.includes(k)) && !X.problems(setup(term, { list: listOf([...keep, ...C.add]) })).length);
  const from = "2027-03-10", E = X.compose(setup(term, { list: listOf(draft.filter((k) => k.split("|")[2] < from)) }), { from });
  ok("Посеред семестру: нові дати — лише від указаного дня", E.add.length > 100 && E.add.every((k) => k.split("|")[2] >= from) && !X.problems(setup(term, { list: listOf([...draft.filter((k) => k.split("|")[2] < from), ...E.add]) })).length, `${E.add.length}, лишилося ${E.left.length}`);
  const one = X.compose(setup(term), { c: c8.id }), subj = X.compose(setup(term), { c: c8.id, s: "Алгебра" }), t = days.flatMap((d) => lessons(c8, d)).find((l) => l.s === "Алгебра").t[0], byT = X.compose(setup(term), { t });
  ok("Лише один клас, предмет або вчитель", one.add.every((k) => k.startsWith(c8.id + "|")) && one.add.length === wanted(c8).reduce((a, x) => a + x[1], 0) && subj.add.length === 3 && subj.add.every((k) => k.startsWith(`${c8.id}|Алгебра|`))
    && byT.add.length > 0 && byT.add.every((k) => { const [c, s, d] = k.split("|"); return lessons(byId.get(c), d).some((l) => l.s === s && l.t.includes(t)); }));
  const S1 = setup(term, { max: { up: 1 } }), C1 = X.compose(S1), w = {};
  C1.add.forEach((k) => { const [c, , d] = k.split("|"), q = `${c}|${mondayOf(d)}`; w[q] = (w[q] || 0) + 1; });
  const all = T.classes.reduce((a, c) => a + wanted(c).reduce((x, q) => x + q[1], 0), 0);
  ok("Обмеження «одна на тиждень» дотримано, решту названо", Math.max(...Object.values(w)) === 1 && C1.left.length > 0 && C1.add.length + C1.left.reduce((a, x) => a + x.n, 0) === all, `${C1.add.length} + ${C1.left.reduce((a, x) => a + x.n, 0)} ≠ ${all}`);
  ok("За одну на тиждень зайняті майже всі тижні", Object.keys(w).length >= 11 * (new Set(days.map(mondayOf)).size - 1), Object.keys(w).length);
  const N = X.compose(setup(term, { need: { [`${c8.id}|Алгебра`]: 0, [`${c8.id}|Фізична культура`]: 1, [`${c8.id}|Хімія`]: 5 } }), { c: c8.id }), q = (s) => N.add.filter((k) => k.split("|")[1] === s).length;
  ok("Змінена кількість: 0 — не ставити, більше — теж працює", q("Алгебра") === 0 && q("Фізична культура") === 1 && q("Хімія") === 5);
  const p4 = T.classes.find((c) => c.name === "4-А"), low = X.compose(setup(term, { need: { [`${p4.id}|Математика`]: 4, [`${p4.id}|Українська мова`]: 4, [`${p4.id}|Літературне читання`]: 3, [`${p4.id}|Німецька мова`]: 1 } }), { c: p4.id }), lw = {};
  low.add.forEach((k) => { const m = mondayOf(k.split("|")[2]); lw[m] = (lw[m] || 0) + 1; });
  ok("Початкові класи: не більше двох на тиждень; предмет однієї з двох груп теж можна поставити", low.add.length === 12 && Math.max(...Object.values(lw)) <= 2, `${low.add.length}, ${Math.max(...Object.values(lw))}`);
  ok("Семестр скінчився — ставити нікуди, помилки немає", X.compose(setup(term), { from: "2027-06-05" }).add.length === 0);
}

// ---------- відсутність учителя й перевірка ----------
{
  const S = setup(term, { list: listOf(draft) }), x = S.tests.find((q) => q.c === c8.id && q.s === "Біологія"), abs = [{ t: x.les.t[0], from: x.d, to: x.d, why: "лікарняний" }];
  const A = setup(term, { list: listOf(draft) }, { absences: abs }), P = X.problems(A), mine = P.filter((p) => p.x.key === x.key);
  ok("Учителя немає — попередження саме про його контрольні", mine.length === 1 && mine[0].away && P.every((p) => p.x.d === x.d && p.x.les.t.includes(x.les.t[0])));
  ok("«Проведе той, хто замінює» — попередження зникає", !X.problems(setup(term, { list: listOf(draft), ok: { [x.key]: 1 } }, { absences: abs })).some((p) => p.x.key === x.key));
  ok("Минулі дні не перевіряються", !X.problems(A, Z.addDays(x.d, 1)).length);
  const long = [{ t: x.les.t[0], from: "2027-02-01", to: "2027-03-31", why: "відпустка" }], C = X.compose(setup(term, {}, { absences: long })), hit = C.add.filter((k) => { const [c, s, d] = k.split("|"); return d <= "2027-03-31" && d >= "2027-02-01" && lessons(byId.get(c), d).some((l) => l.s === s && same(l.t, [x.les.t[0]])); });
  ok("Тривала відсутність: на ці дні контрольних у вчителя не ставиться", !hit.length && C.add.length === draft.length, hit.join("; "));
  const grp = S.tests.find((q) => q.les.t.length === 2);
  ok("Предмет двох груп: немає одного з двох учителів — ще не накладка", !X.problems(setup(term, { list: listOf(draft) }, { absences: [{ t: grp.les.t[0], from: grp.d, to: grp.d }] })).some((p) => p.x.key === grp.key)
    && X.problems(setup(term, { list: listOf(draft) }, { absences: grp.les.t.map((t) => ({ t, from: grp.d, to: grp.d })) })).some((p) => p.x.key === grp.key && /відсутні$/.test(p.text)));
  const alg = c8.id + "|Алгебра|", noDay = days.find((d) => !lessons(c8, d).some((l) => l.s === "Алгебра")), two = days.find((d) => lessons(c8, d).some((l) => l.s === "Алгебра") && lessons(c8, d).some((l) => l.s === "Хімія"));
  const B = (list) => X.problems(setup(term, { list: listOf(list) })).map((p) => p.level + ": " + p.text);
  ok("Предмета того дня немає", same(B([alg + noDay]).length, 1) && /error.*немає в розкладі/.test(B([alg + noDay])[0]));
  ok("Канікули й дні поза семестром", /канікули/.test(B([alg + "2027-03-30"])[0]) && /вихідний/.test(B([alg + "2027-02-06"])[0]) && /поза навчальним роком/.test(B([alg + "2027-06-10"])[0]), B([alg + "2027-03-30", alg + "2027-02-06", alg + "2027-06-10"]).join(" | "));
  ok("Дві в один день — одна накладка", B([alg + two, `${c8.id}|Хімія|${two}`]).filter((x) => /вже є контрольна/.test(x)).length === 1);
  const wk = days.filter((d) => mondayOf(d) === "2027-02-08"), four = wk.slice(0, 4).map((d, i) => `${c8.id}|${lessons(c8, d).find((l) => !lessons(c8, d).slice(0, 0).includes(l) && l.n === i + 2).s}|${d}`);
  ok("Чотири на тиждень — одне попередження", B(four).filter((x) => /warn.*4 контрольні, а щонайбільше 3/.test(x)).length === 1 && B(four).length === 1, B(four).join(" | "));
  ok("Предмет або клас зник із розкладу — накладка, програма не падає", B(["нема|Алгебра|2027-02-10", `${c8.id}|Логіка|2027-02-10`]).every((x) => /вже немає/.test(x)));
}

// ---------- «Заміни на день» ----------
{
  const S = setup(term, { list: listOf(draft) }), x = S.tests.find((q) => q.c === c8.id && q.s === "Біологія"), who = x.les.t[0], list = { list: listOf(draft) }, day = draft.filter((k) => k.endsWith("|" + x.d));
  const base = X.onDate(ctx, J0(term, list), x.d);
  ok("На дату — усі контрольні цього дня за уроками", base.length === day.length && base.every((q) => day.includes(q.key) && !q.away && !q.off) && base.every((q, i) => !i || q.les.n[0] >= base[i - 1].les.n[0]));
  const it = (o) => ({ d: x.d, c: x.c, n: x.les.n[0], was: who, ...o }), at = (items, more) => X.onDate(ctx, J0(term, { ...list, ...more }, { absences: [{ t: who, from: x.d, to: x.d }], items }), x.d).find((q) => q.key === x.key);
  ok("Учитель відсутній, заміни ще немає", at([]).away && !at([]).off && !at([]).sub.length);
  ok("Замінює той, хто веде той самий предмет, — контрольна можлива", at([it({ t: "Інший Учитель", s: "Біологія" })]).sub[0] === "Інший Учитель" && !at([it({ t: "Інший Учитель", s: "Біологія" })]).off);
  ok("Замість уроку інший предмет — контрольна не відбудеться", /замість нього — Хімія/.test(at([it({ t: "Інший Учитель", s: "Хімія" })]).off));
  ok("Урок не проводиться — контрольна не відбудеться", /не проводиться/.test(at([it({ x: 1 })]).off));
  ok("Поза семестром і без графіка — порожньо", !X.onDate(ctx, J0(term, list), "2027-06-20").length && !X.onDate(ctx, Z.normalize({}), x.d).length);
}

// ---------- дані в журналі ----------
{
  const k = `${c8.id}|Алгебра|2027-02-10`, N = (v) => Z.normalize({ tests: { [term.from]: v } }).tests;
  ok("Зайве відкидається", same(N({ list: { [k]: 1, "a|b": 1, "a|b|завтра": 1, [`${c8.id}|Хімія|2027-02-11`]: "  диктант ", x: 0 }, need: { [`${c8.id}|Алгебра`]: "4", bad: 2, [`${c8.id}|Хімія`]: null }, max: { up: 3, low: 1, z: 9 }, ok: { [k]: 1, "нема|а|2027-02-10": 1 } }),
    { [term.from]: { max: { low: 1 }, need: { [`${c8.id}|Алгебра`]: 4 }, list: { [k]: 1, [`${c8.id}|Хімія|2027-02-11`]: "диктант" }, ok: { [k]: 1 } } }), JSON.stringify(N({ list: { [k]: 1 } })));
  ok("Порожній розділ не зберігається; повторне впорядкування нічого не міняє", N({}) === undefined && N(null) === undefined && same(N({ list: listOf(draft) }), Z.normalize({ tests: N({ list: listOf(draft) }) }).tests));
  const base = J0(term, { list: { [k]: 1 }, need: { [`${c8.id}|Алгебра`]: 3 } }), a = J0(term, { list: { [k]: 1, [`${c8.id}|Хімія|2027-02-11`]: 1 }, need: { [`${c8.id}|Алгебра`]: 4 } }), b = J0(term, { list: { [`${c8.id}|Фізика|2027-02-12`]: "тематична" }, need: { [`${c8.id}|Алгебра`]: 3 }, max: { up: 2 } });
  ok("Зміни двох людей зливаються: додане лишається, прибране зникає", same(Z.merge3(base, a, b).tests, { [term.from]: { max: { up: 2 }, need: { [`${c8.id}|Алгебра`]: 4 }, list: { [`${c8.id}|Фізика|2027-02-12`]: "тематична", [`${c8.id}|Хімія|2027-02-11`]: 1 } } }), JSON.stringify(Z.merge3(base, a, b).tests));
}

// ---------- документи й тексти ----------
{
  const list = listOf(draft), kk = draft.filter((k) => k.startsWith(c8.id + "|")); list[kk[0]] = "диктант";
  const S = setup(term, { list }), o = { school: "Ліцей", approve: true, dirName: "Ім'я ПРІЗВИЩЕ", signPos: "Заступник", signName: "Ім'я ПРІЗВИЩЕ" };
  const tables = (d) => { const L = [], go = (B) => B.forEach((b) => { if (b.type === "group") go(b.blocks); else if (b.type === "table") L.push(b); }); go(d.blocks); return L; }, dm = /\d\d\.\d\d/g;
  // ширина рядків таблиці з урахуванням об'єднаних по висоті клітинок
  const grid = (t) => { const hold = Array(t.widths.length).fill(0); return t.rows.every((r) => { let i = 0; for (const c of r) { while (hold[i]) { hold[i]--; i++; } if (c && c.rs > 1) hold[i] = c.rs - 1; i++; } while (i < hold.length && hold[i]) { hold[i]--; i++; } return i === t.widths.length; }) && hold.every((x) => !x) && t.head.length === t.widths.length && Math.abs(t.widths.reduce((a, b) => a + b, 0) - 100) < 0.01; };
  const D = { subj: X.docTests(S, { ...o, view: "subj" }), date: X.docTests(S, { ...o, view: "date" }), cls: X.docTests(S, { ...o, view: "cls" }), who: X.docTests(S, { ...o, view: "who" }), one: X.docTests(S, { ...o, view: "subj", who: "c:" + c8.id }), feb: X.docTests(S, { ...o, view: "date", from: "2027-02-01", to: "2027-02-28", who: "10" }) };
  const txt = (d) => JSON.stringify(tables(d).map((t) => t.rows)), count = (d) => (txt(d).match(dm) || []).length;
  ok("«Предмети й класи»: кожна дата — у своїй клітинці", count(D.subj) === draft.length && (() => { const t = tables(D.subj)[0]; return draft.every((k) => { const [c, s, d] = k.split("|"), row = t.rows.find((r) => r[0] === s), i = t.head.indexOf(byId.get(c).name); return row[i].split("\n").some((x) => x.startsWith(d.slice(8) + "." + d.slice(5, 7))); }); })());
  ok("«Дні й класи»: дні по порядку, предметів стільки ж, скільки контрольних", (() => { const t = tables(D.date)[0]; return same(t.rows.map((r) => r[0].slice(4)), [...new Set(draft.map((k) => k.split("|")[2]))].sort().map((d) => d.slice(8) + "." + d.slice(5, 7))) && t.rows.reduce((a, r) => a + r.slice(1).filter(Boolean).length, 0) === draft.length; })());
  ok("«Кожен клас окремо» й «За вчителями»: усі контрольні на місці", tables(D.cls).length === 11 && tables(D.cls).reduce((a, t) => a + t.rows.length, 0) === draft.length && count(D.who) === S.tests.reduce((a, x) => a + x.u.t.length, 0));
  ok("Один клас — завжди перелік із уроками й учителями", tables(D.one).length === 1 && tables(D.one)[0].rows.length === kk.length && /8-А клас/.test(JSON.stringify(D.one.blocks)) && /диктант/.test(txt(D.one)));
  ok("Місяць і рівень класів відбираються", same(tables(D.feb)[0].head, ["День", "10", "11"]) && tables(D.feb)[0].rows.every((r) => r[0].endsWith(".02")) && /на лютий 2027 р\., 10–11 класи/.test(JSON.stringify(D.feb.blocks)));
  ok("Таблиці рівні, широкі — на альбомному аркуші", Object.values(D).every((d) => tables(d).every(grid)) && D.subj.landscape && D.date.landscape && !D.cls.landscape && !D.who.landscape && !D.feb.landscape);
  const xml = Object.values(D).map((d) => new TextDecoder().decode(Docx.build(d)));
  ok("Файли Word складаються", xml.every((x) => x.startsWith("PK") && x.includes("word/document.xml")));
  ok("Порожній графік — документ без таблиці", !tables(X.docTests(setup(term), o)).length && /не заплановано/.test(JSON.stringify(X.docTests(setup(term), o).blocks)));
  const a = X.textClass(S, c8.id), w = X.textWeek(S, "2027-02-22"), n = draft.filter((k) => { const d = k.split("|")[2]; return d >= "2027-02-22" && d <= "2027-02-26"; }).length, t = S.tests.find((x) => x.c === c8.id && x.s === "Алгебра").u.t[0];
  ok("Тексти: клас, тиждень, учитель", a.split("\n").length === kk.length + 1 && (w.match(/ — /g) || []).length === n && X.rows(S, { t }).reduce((q, r) => q + r.list.length, 0) === (X.textTeacher(S, t).split(":\n")[1].match(dm) || []).length, w);
  ok("Текст від дня: минулі дати не потрапляють", !X.textClass(S, c8.id, "2027-05-01").includes(".02,") && X.textClass(S, c8.id, "2027-07-01").split("\n").length === kk.length + 1);
  ok("Номери уроків: «4–5», «1, 5»", X.lesText([4, 5]) === "4–5-й уроки" && X.lesText([1, 5]) === "1, 5-й уроки" && X.lesText([3]) === "3-й урок");
}

console.log(fails ? `\nНе пройдено: ${fails}` : "\nУсі перевірки графіка контрольних пройдено.");
process.exit(fails ? 1 : 0);
