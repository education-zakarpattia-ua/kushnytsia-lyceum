// Перевірка звіту «Виконання програм за семестр» (admin/zaminy/zaminy.js, docx.js) на справжньому розкладі сайту:
// 1) уроки кожного класу, предмета й вчителя пораховано незалежно від моделі, день за днем;
// 2) план = годин на тиждень × навчальні тижні, рік = сума семестрів; семестр, що триває, — посеред тижня без хибних утрат;
// 3) журнал замін: не проведені уроки, інший предмет, заміна тим самим предметом, уроки без рішення, частина дня, групи;
// 4) розклад, що змінився посеред семестру: новий або виправлення; минулий семестр не залежить від теперішнього розкладу;
// 5) виправлення за класним журналом і злиття змін двох адміністраторів;
// 6) документи: повний, короткий, аркуші для звірки; файл Word цілий.
// Запуск: node scripts/test-prog.mjs
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import assert from "node:assert/strict";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const Z = require(path.join(root, "admin", "zaminy", "zaminy.js"));
const X = require(path.join(root, "admin", "zaminy", "docx.js"));
const json = async (f) => JSON.parse(await readFile(path.join(root, f), "utf8"));
const T = await json("schedule.json"), staff = await json("staff.json"), classesInfo = await json("classes.json");
const ctx = Z.prepare(T, staff, classesInfo);
const END = "2100-01-01", clone = (x) => JSON.parse(JSON.stringify(x));
const report = (J, term, o) => Z.progReport(ctx, J, term, Object.assign({ today: END }, o));
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1), gradeOf = (c) => parseInt(c.name, 10) || 0;

// ---------- 1. незалежний підрахунок: лише дати, канікули й текст розкладу ----------
const list = (x) => (x == null || x === "" ? [] : Array.isArray(x) ? x : [x]);
const dayMs = 86400000, utc = (d) => Date.parse(d + "T00:00:00Z"), iso = (t) => new Date(t).toISOString().slice(0, 10);
const inside = (d, rs) => rs.some((r) => d >= r.from && d <= (r.to || r.from));
const studies = (d) => { const w = new Date(utc(d)).getUTCDay(); return w >= 1 && w <= 5 && !inside(d, T.holidays || []) && inside(d, T.terms); };
const mondayOf = (d) => iso(utc(d) - ((new Date(utc(d)).getUTCDay() + 6) % 7) * dayMs);
// навчальні тижні року підряд: парність визначає перший чи другий предмет уроку «через тиждень»
const allWeeks = [];
for (let t = utc(T.terms[0].from); t <= utc(T.terms[T.terms.length - 1].to); t += dayMs) { const d = iso(t), m = mondayOf(d); if (studies(d) && !allWeeks.includes(m)) allWeeks.push(m); }
const second = (d) => (allWeeks.indexOf(mondayOf(d)) + (T.firstVariant === 2 ? 1 : 0)) % 2 === 1;
const SPLIT = /^(Німецька мова|Англійська мова) та (інформатика)$/;
// предмет і вчителі уроку: «Перший / Другий» — через тиждень (b — чи другий), «Німецька мова та інформатика» двох груп — кожному вчителю свій предмет
function units(l, b) {
  const two = l.s.split(" / "), pair = two.length === 2, s = pair ? two[b ? 1 : 0].trim() : l.s, who = list(pair && b && l.t2 ? l.t2 : l.t), parts = SPLIT.exec(s);
  return !s || s === "—" ? [] : (who.length ? who : [""]).map((w, i) => `${cap(parts && who.length === 2 ? parts[i + 1] : s)}|${w}`);
}
// годин на тиждень за днями: рядок → [понеділок … п'ятниця]; предмет через тиждень — 0,5
const perDay = new Map();
for (const c of T.classes) for (const k of Object.keys(c.days)) for (const l of c.days[k]) if (l) for (const b of [false, true]) for (const u of units(l, b)) {
  const key = c.id + "|" + u;
  if (!perDay.has(key)) perDay.set(key, [0, 0, 0, 0, 0]);
  perDay.get(key)[k - 1] += 0.5;
}
const hours = (key) => perDay.get(key).reduce((a, b) => a + b, 0);
function countLessons(from, to) {
  const m = new Map();
  for (let t = utc(from); t <= utc(to); t += dayMs) {
    const d = iso(t);
    if (!studies(d)) continue;
    for (const c of T.classes) for (const l of c.days[String(new Date(t).getUTCDay())] || []) if (l) for (const u of units(l, second(d))) { const k = c.id + "|" + u; m.set(k, (m.get(k) || 0) + 1); }
  }
  return m;
}
const reports = T.terms.map((term) => report(Z.empty(), term));
T.terms.forEach((term, i) => {
  const want = countLessons(term.from, term.to), R = reports[i];
  assert.equal(R.rows.length, want.size, `семестр ${i + 1}: рядків`);
  for (const r of R.rows) assert.equal(r.sched, want.get(r.key), `семестр ${i + 1}: ${r.key}`);
  const days = []; for (let t = utc(term.from); t <= utc(term.to); t += dayMs) if (studies(iso(t))) days.push(iso(t));
  assert.equal(R.days, days.length, "навчальних днів");
  assert.equal(R.weeks, new Set(days.map(mondayOf)).size, "навчальних тижнів");
  assert.ok(R.done && R.rows.every((r) => r.held === r.sched && !r.lost.length && !r.fixed), "без журналу проведено все за розкладом");
  // план = години на тиждень × тижні; за календарем бракує рівно стільки, скільки уроків випало на дні тижня, яких менше, ніж тижнів
  // (урок «через тиждень» може відхилитися ще на пів уроку: 19 тижнів × 0,5 = 9,5)
  const dows = [1, 2, 3, 4, 5].map((w) => days.filter((d) => new Date(utc(d)).getUTCDay() === w).length);
  for (const r of R.rows) {
    assert.equal(r.w, hours(r.key), `годин на тиждень ${r.key}`); assert.equal(r.plan, r.w * R.weeks, `план ${r.key}`);
    const wd = perDay.get(r.key), miss = wd.reduce((n, x, j) => n + x * (R.weeks - dows[j]), 0), half = wd.filter((x) => x % 1).length;
    assert.ok(Math.abs(r.diff + miss) <= half * 0.5 + (half ? miss : 0), `календар ${r.key}: ${r.diff}, ${miss}`);
  }
  assert.deepEqual(R.short, dows.map((n, j) => ({ n, i: j })).filter((x) => x.n < R.weeks), "яких днів тижня менше, ніж тижнів");
  // семестр ще триває: рахуємо до будь-якого дня; незакінчений тиждень — лише уроки, що вже мали бути
  for (let k = 0; k < days.length; k += 7) {
    const today = days[k], P = report(Z.empty(), term, { today }), mon = mondayOf(today), going = days.some((d) => d > today && mondayOf(d) === mon);
    const all = countLessons(term.from, today), part = going ? countLessons(mon < term.from ? term.from : mon, today) : new Map(), full = new Set(days.filter((d) => d <= today).map(mondayOf)).size - (going ? 1 : 0);
    assert.equal(P.done, today === term.to, "семестр триває");
    for (const r of P.rows) { assert.equal(r.sched, all.get(r.key) || 0, `${today}: ${r.key}`); assert.equal(r.plan, hours(r.key) * full + (part.get(r.key) || 0), `план станом на ${today}: ${r.key}`); }
    assert.ok(P.short.every((x) => R.short.some((y) => y.i === x.i)), "дні, що ще попереду, не вважаються пропущеними");
  }
});
const [R1, R2] = reports;
console.log(`Семестри: ${reports.map((R) => `${R.weeks} тижнів, ${R.days} днів, ${Z.big(R.sum.sched)} уроків за розкладом`).join("; ")} — збігається з незалежним підрахунком`);

// ---------- 2. план і рік ----------
assert.ok(R1.rows.some((r) => r.w % 1), "є предмети через тиждень");
const Y = Z.progYear(reports);
assert.equal(Y.weeks, reports.reduce((n, R) => n + R.weeks, 0));
for (const k of ["plan", "sched", "held"]) assert.equal(Y.sum[k], reports.reduce((n, R) => n + R.sum[k], 0), "рік: " + k);
for (const g of [R1.classes, R1.teachers, Y.classes, Y.teachers]) assert.equal(g.reduce((n, x) => n + x.held, 0), g === R1.classes || g === R1.teachers ? R1.sum.held : Y.sum.held, "підсумки груп");
assert.equal(R1.classes.length, T.classes.length);
const part = report(Z.empty(), T.terms[0], { today: Z.addDays(T.terms[0].from, 20) });
assert.ok(!part.done && part.weeks < R1.weeks && part.sum.held < R1.sum.held, "незавершений семестр — лише до сьогодні");

// ---------- 3. журнал замін ----------
const term = T.terms[0], school = []; for (let d = term.from; d <= term.to; d = Z.addDays(d, 1)) if (Z.isSchoolDay(T, d)) school.push(d);
const find = (f) => { for (const d of school) { const p = Z.dayPlan(T, d); for (const [t, ls] of p.byT) for (const x of ls) if (f(x, t, ls, p)) return { d, t, x, ls }; } throw new Error("немає такого уроку"); };
const row = (R, c, s, t) => R.rows.find((r) => r.key === Z.progKey(c, s, t));
// вчитель, у якого того дня щонайменше три уроки, усі без груп
const A = find((x, t, ls) => ls.length >= 3 && ls.every((y) => !y.grp.length) && new Set(ls.map((y) => y.c + y.s)).size >= 3);
let J = Z.normalize({ absences: [{ id: "a1", t: A.t, from: A.d, to: A.d, why: "лікарняний" }] });
const rows = Z.rowsFor(ctx, J, A.d);
assert.equal(rows.length, A.ls.length);
let R = report(J, term);
assert.equal(R.open, rows.length, "без рішення — не проведено");
assert.equal(R.sum.held, R1.sum.held - rows.length);
assert.match(row(R, rows[0].c, rows[0].part, A.t).auto, /не проведено \d+: \d\d\.\d\d.* \(лікарняний\)/);
// 1-й урок не проводиться, 2-й — заміна тим самим предметом, 3-й — замість нього інший предмет цього класу
const cls3 = T.classes.find((c) => c.id === rows[2].c), other = R1.rows.find((r) => r.c === cls3.id && !r.grp && r.s !== cap(rows[2].part) && r.t !== A.t);
J = Z.setItem(J, Z.makeItem(rows[0], { x: 1 }));
J = Z.setItem(J, Z.makeItem(rows[1], { t: other.t }));
J = Z.setItem(J, Z.makeItem(rows[2], { t: other.t, s: other.s }));
R = report(J, term);
assert.equal(R.open, rows.length - 3);
const cmp = (r) => row(R, r.c, r.part, A.t).held - row(R1, r.c, r.part, A.t).held;
assert.equal(cmp(rows[0]), -1, "не проводиться: мінус урок");
assert.equal(cmp(rows[1]), 0, "замінено тим самим предметом: проведено");
assert.equal(row(R, rows[1].c, rows[1].part, A.t).subbed, 1);
assert.equal(cmp(rows[2]), -1, "інший предмет: мінус урок");
assert.equal(row(R, other.c, other.s, other.t).held, row(R1, other.c, other.s, other.t).held + 1, "і плюс урок іншому предмету");
assert.match(row(R, rows[2].c, rows[2].part, A.t).auto, /проведено інший предмет 1: /);
assert.match(row(R, other.c, other.s, other.t).auto, /\+1 на заміні: /);
assert.equal(R.sum.held, R1.sum.held - 1 - 1 + 1 - (rows.length - 3));
// записи поза семестром і у вихідні не рахуються
const far = Z.normalize(Object.assign(clone(J), { items: clone(J.items).map((i) => Object.assign(i, { d: T.terms[1].from })) , absences: [] }));
assert.equal(report(far, term).sum.held, R1.sum.held, "записи іншого семестру не впливають");
// частина дня: відсутній лише на останньому уроці
const last = Math.max(...A.ls.map((x) => x.n)), J2 = Z.normalize({ absences: [{ id: "a2", t: A.t, from: A.d, to: A.d, n1: last }] });
assert.equal(report(J2, term).sum.held, R1.sum.held - A.ls.filter((x) => x.n === last).length, "відсутній лише на останньому уроці");
// групи: не проведено урок однієї групи — друга рахується далі
const G = find((x) => x.grp.length === 1 && x.part === x.s), J3 = Z.normalize({ items: [{ d: G.d, c: G.x.c, n: G.x.n, was: G.t, x: 1, s0: G.x.part }] }), RG = report(J3, term);
assert.equal(row(RG, G.x.c, G.x.s, G.t).held, row(R1, G.x.c, G.x.s, G.t).held - 1);
assert.equal(row(RG, G.x.c, G.x.s, G.x.grp[0]).held, row(R1, G.x.c, G.x.s, G.x.grp[0]).held);
assert.ok(row(RG, G.x.c, G.x.s, G.t).grp);
// групи з різними предметами («Німецька мова та інформатика») — два рядки, у кожного вчителя свій предмет
const S = find((x) => x.part !== x.s), J4 = Z.normalize({ items: [{ d: S.d, c: S.x.c, n: S.x.n, was: S.t, x: 1, s0: S.x.part }] });
assert.equal(row(report(J4, term), S.x.c, S.x.part, S.t).held, row(R1, S.x.c, S.x.part, S.t).held - 1, S.x.s);
// предмет у журналі названо по-старому — урок знаходиться за розкладом того дня
const J5 = Z.normalize({ items: [{ d: A.d, c: rows[0].c, n: rows[0].n, was: A.t, x: 1, s0: "Стара назва" }] });
assert.equal(row(report(J5, term), rows[0].c, rows[0].part, A.t).held, row(R1, rows[0].c, rows[0].part, A.t).held - 1);
console.log(`Журнал замін: ${Z.shortName(A.t)}, ${A.d}, ${rows.length} уроків — утрати, заміни й інший предмет пораховано; групи окремо`);

// ---------- 4. розклад змінився посеред семестру ----------
// у якогось класу перший урок вівторка — предмет без чергування; до середини семестру там був інший
const V1 = clone(T), c0 = V1.classes.find((c) => gradeOf(c) >= 5 && c.days["2"][0] && !c.days["2"][0].s.includes(" / ")), was0 = c0.days["2"][0], NEW = "Пробний предмет";
c0.days["2"][0] = { s: NEW, t: [A.t] };
const mid = school[Math.floor(school.length / 2)], tl = Z.ttTimeline([{ at: "", T: V1 }, { at: mid, T }]);
assert.deepEqual([tl.length, tl[1].from, tl[1].n, tl[1].cls], [2, mid, 1, [c0.name]], "знайдено одну зміну в одному класі");
const tue = (a, b) => school.filter((d) => d >= a && d < b && new Date(utc(d)).getUTCDay() === 2).length;
const real = report(Z.empty(), term, { timeline: tl, real: () => true }), corr = report(Z.empty(), term, { timeline: tl, real: () => false });
assert.equal(row(real, c0.id, NEW, A.t).sched, tue(term.from, mid), "новий розклад: до зміни — попередній");
assert.ok(row(real, c0.id, was0.s, list(was0.t)[0]).sched < row(R1, c0.id, was0.s, list(was0.t)[0]).sched);
assert.equal(real.sum.sched, R1.sum.sched + (list(was0.t).length > 1 ? tue(term.from, mid) * (1 - list(was0.t).length) : 0), "усього уроків не поменшало");
assert.deepEqual(corr.rows.map((r) => [r.key, r.held]), R1.rows.map((r) => [r.key, r.held]), "виправлення: правильний розклад діяв увесь час");
// теперішній розклад уже інший, а звіт за минулий семестр — за тим, що діяв тоді
const ctxNew = Z.prepare(V1, staff, classesInfo), old = Z.progReport(ctxNew, Z.empty(), term, { today: END, timeline: Z.ttTimeline([{ at: "", T }]) });
assert.deepEqual(old.rows.map((r) => [r.key, r.held]), R1.rows.map((r) => [r.key, r.held]), "минулий семестр не залежить від теперішнього розкладу");
assert.equal(Z.ttTimeline([{ at: "", T }, { at: mid, T: clone(T) }, { at: "", T: null }]).length, 1, "зміна без нових уроків не рахується");
// найдавніші версії файла — без вчителів, семестрів і частини класів, з іншими назвами («7-А» замість «7»)
const V0 = { sample: false, days: T.days, bells: T.bells, classes: [{ id: "7a", name: "7-А", days: { 1: [{ s: "Математика" }, null, { s: "Фізика" }] } }, { id: "0", name: "0" }] };
const raw = Z.ttTimeline([{ at: "", T: V0 }, { at: mid, T }]);
assert.equal(raw.length, 2);
assert.deepEqual(report(Z.empty(), term, { timeline: raw, real: () => false }).rows.map((r) => [r.key, r.held]), R1.rows.map((r) => [r.key, r.held]), "чернетка розкладу, позначена як виправлення, на звіт не впливає");
assert.equal(row(report(Z.empty(), term, { timeline: raw, real: () => true }), "7a", "Фізика", "").sched, school.filter((d) => d < mid && new Date(utc(d)).getUTCDay() === 1).length);
console.log(`Зміна розкладу з ${mid}: новий розклад чи виправлення — враховано`);

// ---------- 5. виправлення й злиття ----------
const k1 = R1.rows[0].key, k2 = R1.rows[5].key, k3 = R1.rows[9].key, prog = (x) => ({ prog: { [term.from]: x } });
const W = R1.weeks, W1 = W + 1;
let F = Z.normalize(prog({ weeks: W1, fix: { [k1]: { h: "61", note: "  хвороба  " }, [k2]: { h: 15.4 }, [k3]: { h: "", note: "" }, bad: { h: -4 } }, tt: { [mid]: true, "не дата": 1 } }));
assert.deepEqual(F.prog, prog({ fix: { [k1]: { h: 61, note: "хвороба" }, [k2]: { h: 15.5 } }, tt: { [mid]: 1 }, weeks: W1 }).prog, "нормалізація виправлень");
assert.equal(JSON.stringify(Z.normalize(F)), JSON.stringify(F), "нормалізація стала");
assert.ok(!("prog" in Z.empty()) && !("prog" in Z.normalize(prog({ fix: {} }))), "порожнє не зберігається");
R = report(F, term);
const f1 = R.rows.find((r) => r.key === k1), f2 = R.rows.find((r) => r.key === k2);
assert.ok(f1.held === 61 && f1.fixed && f1.note === "хвороба" && /виправлено вручну: за розрахунком/.test(f1.auto) && f2.held === 15.5);
assert.equal(R.planWeeks, W1); assert.equal(f1.plan, f1.w * W1); assert.ok(f1.auto.includes(`за розкладом тижнів ${W}, за планом ${W1}`), f1.auto);
// до кінця семестру виправлення (вони за весь семестр) не враховано; виправлення без рядка в розкладі не губиться мовчки
const early = report(F, term, { today: Z.addDays(term.from, 30) });
assert.ok(!early.done && early.planWeeks === early.weeks && early.rows.every((r) => !r.fixed && !r.note), "посеред семестру — без виправлень");
assert.deepEqual([R.stale, early.stale], [[], []]);
const gone = `${T.classes[0].id}|Старий предмет|${A.t}`, RS = report(Z.normalize(prog({ fix: { [gone]: { h: 12, note: "було" }, [k1]: { h: 61 } } })), term);
assert.deepEqual(RS.stale, [{ key: gone, cn: T.classes[0].name, s: "Старий предмет", t: A.t, h: 12, note: "було" }], "виправлення без рядка показано");
assert.equal(RS.sum.held, R1.sum.held - R1.rows[0].held + 61, "і не враховано в годинах");
const base = Z.normalize(prog({ fix: { [k1]: { h: 61 }, [k2]: { h: 10 } } }));
const mine = Z.normalize(prog({ weeks: W1, fix: { [k1]: { h: 60 }, [k2]: { h: 10 } } })), theirs = Z.normalize(prog({ fix: { [k1]: { h: 61 }, [k3]: { note: "їхня" } } }));
assert.deepEqual(Z.merge3(base, mine, theirs).prog, prog({ fix: { [k1]: { h: 60 }, [k3]: { note: "їхня" } }, weeks: W1 }).prog, "мої зміни — мої, решта — колеги");
assert.deepEqual(Z.merge3(base, base, base).prog, base.prog);
console.log("Виправлення за класним журналом зберігаються й об'єднуються");

// ---------- 6. документи ----------
const o = { school: "Кушницький ліцей", approve: true, dirName: "Яна СНЬОЗИК", seal: true, signPos: "Заступник директора", signName: "Ім'я ПРІЗВИЩЕ", period: `за ${Z.termName(T, 0)} ${Z.schoolYear(T)} навчального року`, lag: "матеріал ущільнено" };
const flat = (bs) => bs.flatMap((b) => (b.type === "group" ? flat(b.blocks) : [b])), tables = (d) => flat(d.blocks).filter((b) => b.type === "table"), RJ = report(J, term);
for (const by of ["class", "teacher"]) {
  const d = Z.docProgram(ctx, RJ, Object.assign({ by }, o)), t = tables(d), groups = by === "class" ? RJ.classes : RJ.teachers;
  assert.equal(t.length, groups.length + 1);
  assert.equal(t.slice(1).reduce((n, x) => n + x.rows.length, 0), RJ.rows.length, "у документі всі рядки");
  assert.equal(t[0].rows.length, groups.length + 1); assert.equal(t[0].rows[groups.length][0], "Разом");
  assert.ok(t.every((x) => x.rows.every((r) => r.length === x.head.length && x.widths.length === x.head.length && x.align.length === x.head.length)), "клітинок стільки, скільки колонок");
}
const text = (d) => flat(d.blocks).flatMap((b) => (b.type === "table" ? b.rows.flat() : [b.text || ""])).join("\n");
const full = text(Z.docProgram(ctx, RJ, o));
for (const x of [o.period, `Навчальних тижнів — ${W}, навчальних днів — ${R1.days}`, "матеріал ущільнено"]) assert.ok(full.includes(x), x);
const short = Z.docProgram(ctx, RJ, Object.assign({ short: true }, o));
assert.equal(tables(short)[1].rows.length, RJ.rows.filter((r) => r.lost.length || r.gain.length).length, "короткий: лише змінені предмети");
const chk = Z.docCheck(ctx, RJ, o), one = Z.docCheck(ctx, RJ, Object.assign({ only: [A.t] }, o));
assert.equal(chk.blocks.length, RJ.teachers.filter((g) => g.id).length); assert.equal(one.blocks.length, 1);
assert.ok(tables(chk).every((t) => t.rows.every((r) => r[5] === "")), "місце для годин із класного журналу порожнє");
// файл Word: ZIP без стиснення, контрольні суми частин збігаються, XML правильно вкладений, властивості абзацу — у порядку схеми
for (const d of [Z.docProgram(ctx, RJ, o), short, chk, Z.docProgram(ctx, Y, Object.assign({}, o, { period: `за ${Z.schoolYear(T)} навчальний рік` }))]) {
  const buf = Buffer.from(X.build(d)); let p = 0, doc = "", parts = 0;
  while (buf.readUInt32LE(p) === 0x04034b50) {
    const crc = buf.readUInt32LE(p + 14), size = buf.readUInt32LE(p + 18), nl = buf.readUInt16LE(p + 26), xl = buf.readUInt16LE(p + 28), data = buf.subarray(p + 30 + nl + xl, p + 30 + nl + xl + size);
    assert.equal(X.crc32(data), crc); parts++;
    if (buf.toString("utf8", p + 30, p + 30 + nl) === "word/document.xml") doc = data.toString("utf8");
    p += 30 + nl + xl + size;
  }
  assert.equal(parts, 6);
  const stack = [];
  for (const m of doc.matchAll(/<(\/?)([\w:]+)([^>]*?)(\/?)>/g)) { if (m[1]) assert.equal(stack.pop(), m[2]); else if (!m[4]) stack.push(m[2]); }
  assert.equal(stack.length, 0, "теги закрито");
  const order = ["w:keepNext", "w:tabs", "w:spacing", "w:jc", "w:rPr"];
  for (const m of doc.matchAll(/<w:pPr>(.*?)<\/w:pPr>/g)) { const at = order.map((t) => m[1].indexOf("<" + t)).filter((i) => i >= 0); assert.deepEqual(at, at.slice().sort((a, b) => a - b), "порядок властивостей абзацу: " + m[1].slice(0, 120)); }
  assert.ok(flat(d.blocks).filter((b) => b.type === "table").every((t) => doc.includes(t.rows[0][0].replace(/&/g, "&amp;"))));
}
console.log(`Документи: ${tables(Z.docProgram(ctx, RJ, o)).length} таблиць у повному, ${chk.blocks.length} аркушів для звірки; файли Word цілі`);
console.log("Усі перевірки звіту «Виконання програм» пройдено.");
