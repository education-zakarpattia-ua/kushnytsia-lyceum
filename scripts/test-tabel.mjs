// Перевірка табеля обліку робочого часу й годин заміни (admin/zaminy/tabel.js, xlsx.js) на справжньому розкладі сайту:
// 1) явки й години кожного вчителя пораховано незалежно від моделі, день за днем, за весь навчальний рік;
// 2) робочі, святкові й перенесені вихідні дні; ручні зміни «для всіх»;
// 3) відсутності: позначки за причиною, лікарняний і відпустка — на всі календарні дні, решта — на робочі; частина дня;
// 4) посади й години на тиждень, неповний тиждень, прийняті й звільнені посеред місяця, додані вручну;
// 5) години заміни: спільні уроки, об'єднані групи, рівні освіти, відсутність понад два місяці;
// 6) журнал: упорядкування, злиття змін двох адміністраторів, розділи, яких сторінка не знає;
// 7) документи: табель у двох виглядах, відомість замін, книга Excel — файли цілі.
// Запуск: node scripts/test-tabel.mjs
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import assert from "node:assert/strict";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const mod = (f) => require(path.join(root, "admin", "zaminy", f));
const Z = mod("zaminy.js"), B = mod("tabel.js"), Docx = mod("docx.js"), Xlsx = mod("xlsx.js");
const json = async (f) => JSON.parse(await readFile(path.join(root, f), "utf8"));
const T = await json("schedule.json"), staff = await json("staff.json"), classesInfo = await json("classes.json");
const ctx = Z.prepare(T, staff, classesInfo), clone = (x) => JSON.parse(JSON.stringify(x));
const journal = (absences, tab, items) => Z.normalize({ absences: absences || [], tab: tab || {}, items: items || [] });

// ---------- 1. незалежний підрахунок: дати, канікули й текст розкладу ----------
const dayMs = 86400000, utc = (d) => Date.parse(d + "T00:00:00Z"), iso = (t) => new Date(t).toISOString().slice(0, 10), dow = (d) => (new Date(utc(d)).getUTCDay() + 6) % 7;
const inside = (d, rs) => rs.some((r) => d >= r.from && d <= (r.to || r.from));
const studies = (d) => dow(d) < 5 && !inside(d, T.holidays || []) && inside(d, T.terms);
const weeks = [];
for (let t = utc(T.terms[0].from); t <= utc(T.terms[T.terms.length - 1].to); t += dayMs) { const d = iso(t), m = iso(t - dow(d) * dayMs); if (studies(d) && !weeks.includes(m)) weeks.push(m); }
const second = (d) => (weeks.indexOf(iso(utc(d) - dow(d) * dayMs)) + (T.firstVariant === 2 ? 1 : 0)) % 2 === 1;
const list = (x) => (x == null || x === "" ? [] : Array.isArray(x) ? x : [x]);
// номери уроків учителя: спільний урок кількох класів — один
function lessonsOf(name, k, b) {
  const out = new Set();
  for (const c of T.classes) (c.days[k + 1] || []).forEach((l, i) => {
    if (!l || !l.s) return;
    const two = l.s.split(" / "), s = two.length === 2 ? two[b ? 1 : 0].trim() : l.s;
    if (s && s !== "—" && list(two.length === 2 && b && l.t2 ? l.t2 : l.t).includes(name)) out.add(i + 1);
  });
  return out;
}
const avg = (name, k) => (lessonsOf(name, k, false).size + lessonsOf(name, k, true).size) / 2;
const teachers = [...ctx.people.values()].filter((p) => p.teaches && !p.left).map((p) => p.name);
assert.ok(teachers.length > 20, "у розкладі є вчителі");
const months = [];
for (let t = utc(T.terms[0].from.slice(0, 7) + "-01"); iso(t) <= T.terms[T.terms.length - 1].to; t = Date.UTC(new Date(t).getUTCFullYear(), new Date(t).getUTCMonth() + 1, 1)) months.push(iso(t).slice(0, 7));
let seen = 0;
for (const ym of months) {
  const [from, to] = Z.monthRange(ym), R = B.report(ctx, journal(), from, to);
  for (const name of teachers) {
    const r = R.rows.find((x) => x.id === name + "|tt");
    assert.ok(r, `${name}: є рядок «за розкладом»`);
    let days = 0, sum = 0;
    R.days.forEach((x, i) => {
      const k = dow(x.d);
      if (k > 4) { assert.equal(r.cells[i].c, "", `${name} ${x.d}: вихідний`); return; }
      const h = studies(x.d) ? lessonsOf(name, k, second(x.d)).size : avg(name, k);
      assert.equal(r.cells[i].c, "Р"); assert.equal(r.cells[i].h, h, `${name}, ${x.d}: ${r.cells[i].h} ≠ ${h}`);
      assert.equal(B.cellText(r.cells[i]), h ? String(h).replace(".", ",") : "Р");
      days++; sum += h; seen++;
    });
    assert.equal(r.days, days); assert.equal(r.hours, Math.round(sum * 100) / 100);
  }
}
console.log(`Години за розкладом: ${teachers.length} учителів, ${months.length} місяців, ${seen} робочих днів — збігаються з незалежним підрахунком`);

const [M0, M1] = Z.monthRange(months[2]), name = teachers.find((n) => [0, 1, 2, 3, 4].filter((k) => lessonsOf(n, k, false).size).length >= 4);
const row = (R, id) => R.rows.find((r) => r.id === id), line = (r) => r.cells.map((c) => B.cellText(c) || "·").join(" ");
const at = (r, R, d) => r.cells[R.days.findIndex((x) => x.d === d)];
// порівну на 5 днів: тижневі години ÷ 5
{
  const R = B.report(ctx, journal([], { mode: "avg" }), M0, M1), week = [0, 1, 2, 3, 4].reduce((a, k) => a + avg(name, k), 0), r = row(R, name + "|tt");
  assert.equal(r.week, week);
  for (const [i, x] of R.days.entries()) assert.equal(r.cells[i].h, x.wd < 6 ? Math.round(week / 5 * 100) / 100 : null);
}

// ---------- 2. робочі, святкові й перенесені дні ----------
assert.deepEqual([2023, 2024, 2025, 2026, 2027, 2028].map(B.easter), ["2023-04-16", "2024-05-05", "2025-04-20", "2026-04-12", "2027-05-02", "2028-04-16"], "Великдень");
const H27 = B.holidays(2027);
assert.equal(H27.get("2027-06-20"), "Трійця"); assert.equal(H27.get("2027-01-01"), "Новий рік");
// у травні 2027 збіглися Великдень (нд, 2), День праці (сб, 1) і 8 травня (сб): три різні додаткові вихідні
assert.deepEqual([...H27.keys()].filter((d) => /^2027-05/.test(d)).sort(), ["2027-05-01", "2027-05-02", "2027-05-03", "2027-05-04", "2027-05-08", "2027-05-10"]);
assert.ok([...H27.keys()].filter((d) => H27.get(d).startsWith("вихідний за")).every((d) => Z.weekday(d) < 6));
const day = (tab, d) => B.dayInfo(tab, d);
assert.equal(day({}, "2026-12-25").work, true, "під час воєнного стану свято — робочий день");
assert.deepEqual([day({ hol: 1 }, "2026-12-25").work, day({ hol: 1 }, "2026-12-25").off], [false, "Різдво Христове"]);
assert.equal(day({ hol: 1, day: { "2026-12-25": 1 } }, "2026-12-25").work, true); assert.equal(day({}, "2026-12-26").work, false);
assert.equal(day({ day: { "2026-12-26": 1 } }, "2026-12-26").work, true, "робоча субота"); assert.equal(day({ day: { "2026-12-24": 0 } }, "2026-12-24").work, false);

// ---------- 3. відсутності ----------
for (const [why, code, sure] of [["лікарняний", "ТН", true], ["Хвороба", "ТН", true], ["відрядження до Ужгорода", "ВД", true], ["курси підвищення кваліфікації", "ІН", true], ["відпустка", "В", true], ["щорічна відпустка", "В", true], ["навчальна відпустка", "Н", true],
  ["сесія", "Н", true], ["за власний рахунок", "НА", true], ["відпустка без збереження зарплати", "НА", true], ["відпустка у зв'язку з вагітністю та пологами", "ВП", true], ["відпустка для догляду за дитиною до 3 років", "ВП", true], ["творча відпустка", "ТВ", true],
  ["військова служба", "ІН", true], ["донор", "ІН", true], ["простій", "П", true], ["прогул", "ПР", true], ["", "НЗ", false], ["до лікаря", "І", false], ["інше", "І", false]]) assert.deepEqual(B.guessCode(why), { c: code, sure }, `«${why}» → ${code}`);
assert.equal(B.codeOf({ why: "лікарняний", code: "НН" }).c, "НН", "позначка, вибрана вручну, — важливіша за причину");
assert.equal(new Set(B.CODES.map((x) => x.c)).size, B.CODES.length); assert.ok(B.CODES.filter((x) => x.n).every((x) => /^\d\d$/.test(x.n)));
const mon = (() => { let d = Z.addDays(M0, 7); while (dow(d)) d = Z.addDays(d, 1); return d; })(), on = (k) => Z.addDays(mon, k); // понеділок посеред місяця
{
  const base = B.report(ctx, journal(), M0, M1), b0 = row(base, name + "|tt");
  const test = (why, cal, o) => {
    const R = B.report(ctx, journal([Object.assign({ t: name, from: on(3), to: on(8), why }, o)]), M0, M1), r = row(R, name + "|tt"), c = B.guessCode(why).c;
    const marked = R.days.filter((x, i) => r.cells[i].c === c).map((x) => x.d), want = [3, 4, ...(cal ? [5, 6] : []), 7, 8].map(on);
    assert.deepEqual(marked, want, `${why}: дні`);
    return { R, r, want };
  };
  for (const [why, cal] of [["лікарняний", true], ["відпустка", true], ["навчальна відпустка", true], ["курси", false], ["інше", false]]) {
    const { R, r, want } = test(why, cal), lost = want.reduce((a, d) => a + (at(b0, base, d).h || 0), 0);
    assert.equal(r.hours, Math.round((b0.hours - lost) * 100) / 100, `${why}: години без днів відсутності`); assert.equal(r.days, b0.days - 4); assert.deepEqual(r.miss, [[B.guessCode(why).c, want.length]]); assert.equal(R.away, 1);
  }
  const trip = test("відрядження", false).r;
  assert.equal(trip.hours, b0.hours, "відрядження: години враховано"); assert.equal(trip.days, b0.days); assert.deepEqual(trip.miss, []);
  // частина дня: решту уроків проведено; якщо не лишилося жодного — це цілий день
  const k = [0, 1, 2, 3, 4].find((q) => lessonsOf(name, q, second(on(q))).size >= 2), d = on(k), ls = [...lessonsOf(name, k, second(d))].sort((a, b) => a - b);
  const P = B.report(ctx, journal([{ t: name, from: d, to: d, n1: ls[ls.length - 1], why: "лікарняний" }]), M0, M1);
  assert.deepEqual([at(row(P, name + "|tt"), P, d).c, at(row(P, name + "|tt"), P, d).h, at(row(P, name + "|tt"), P, d).part], ["Р", ls.length - 1, 1]);
  const A = B.report(ctx, journal([{ t: name, from: d, to: d, n1: ls[0], n2: ls[ls.length - 1], why: "лікарняний" }]), M0, M1);
  assert.equal(at(row(A, name + "|tt"), A, d).c, "ТН", "не провів жодного уроку — день відсутності");
  // свято не входить у щорічну відпустку, а в лікарняний входить
  const hol = (why) => { const R = B.report(ctx, journal([{ t: name, from: "2026-12-21", to: "2026-12-27", why }], { hol: 1 }), "2026-12-01", "2026-12-31"); return R.days.filter((x, i) => row(R, name + "|tt").cells[i].c === B.guessCode(why).c).length; };
  assert.deepEqual([hol("відпустка"), hol("лікарняний")], [6, 7]);
  // причини немає або її не розпізнано — питання до завуча
  const Q = B.report(ctx, journal([{ t: name, from: on(0), to: on(0) }, { t: teachers.find((x) => x !== name), from: on(1), to: on(1), why: "до лікаря" }, { t: teachers[2], from: on(1), to: on(1), why: "курси" }]), M0, M1);
  assert.deepEqual(Q.ask.why.map((a) => B.codeOf(a).c).sort(), ["І", "НЗ"].sort());
}
console.log("Відсутності: позначки за причиною, календарні й робочі дні, частина дня, відрядження з годинами");

// ---------- 4. посади й години ----------
const P = (role, teaches) => B.guessRows({ role, teaches: !!teaches });
assert.deepEqual(P("Директор ліцею"), [{ p: "директор ліцею", w: 40 }]); assert.deepEqual(P("Асистент вчителя"), [{ p: "асистент вчителя", w: 25 }]); assert.deepEqual(P("Вихователь ГПД"), [{ p: "вихователь ГПД", w: 30 }]);
assert.deepEqual(P("Заступник директора з виховної роботи, вчитель біології", true), [{ p: "заступник директора з виховної роботи", w: 40 }, { p: "вчитель біології", tt: 1 }]);
assert.deepEqual(P("Вчитель початкових класів, асистент вчителя", true), [{ p: "вчитель початкових класів", tt: 1 }, { p: "асистент вчителя" }], "дві посади: години другої невідомі");
assert.deepEqual(P("Асистент вчителя", true), [{ p: "асистент вчителя" }, { p: "вчитель", tt: 1 }], "уроки в розкладі — окремий рядок"); assert.deepEqual(P("Вчитель захисту України"), [{ p: "вчитель захисту України" }], "уроків немає — години невідомі");
assert.deepEqual(P("Вчитель хімії, вчитель біології", true), [{ p: "вчитель хімії", tt: 1 }]); assert.deepEqual(P(""), [{ p: "" }]);
{
  const other = [...ctx.people.values()].find((p) => !p.teaches && !p.left && p.role && !/директор/i.test(p.role)).name, tab = { who: {
    [other]: { no: "12", a: on(2), z: on(9), rows: [{ p: "Бібліотекар", w: 20 }, { p: "секретар", d: [4, 0, "4,5".replace(",", "."), 0, 0, 0, 0] }] },
    [teachers[3]]: { off: 1 }, "Тестовий Іван Іванович": { own: 1, rows: [{ p: "сторож", w: 40 }] } } };
  const J = journal([{ t: "Тестовий Іван Іванович", from: on(0), to: on(1), why: "відпустка" }], tab), R = B.report(ctx, J, M0, M1), a = row(R, other + "|бібліотекар"), b = row(R, other + "|секретар"), g = row(R, "Тестовий Іван Іванович|сторож");
  assert.deepEqual([a.no, a.first, b.first, a.week, b.week], ["12", true, false, 20, 8.5]);
  const span = R.days.filter((x) => x.d >= on(2) && x.d <= on(9) && x.wd < 6);
  assert.equal(a.days, span.length, "до прийняття й після звільнення — порожньо"); assert.equal(a.hours, 4 * span.length);
  assert.equal(b.days, span.filter((x) => x.wd === 1 || x.wd === 3).length, "неповний тиждень: лише свої дні"); assert.equal(at(b, R, on(2)).h, 4.5); assert.ok(at(b, R, on(3)).free);
  assert.ok(!row(R, teachers[3] + "|tt") && R.off.includes(teachers[3]), "не вести в табелі");
  assert.equal(R.rows[R.rows.length - 1], g, "доданий вручну — наприкінці"); assert.equal(at(g, R, on(0)).c, "В"); assert.equal(g.miss[0][1], 2);
  assert.ok(!R.ask.hours.includes(other) && !R.ask.guess.includes(other)); assert.ok(/^директор/i.test(R.rows[0].p), "першим — директор");
  // звільнений: у табелі не з'являється, а з явно записаними посадами — до дня звільнення
  const c2 = Z.prepare(T, staff, classesInfo); c2.people.get(other).left = true;
  assert.ok(!B.report(c2, journal(), M0, M1).rows.some((r) => r.name === other)); assert.ok(B.report(c2, J, M0, M1).rows.some((r) => r.name === other));
  assert.ok(!B.report(ctx, J, Z.addDays(M1, 1), Z.addDays(M1, 28)).rows.some((r) => r.name === other), "після звільнення — немає");
  // ручні зміни в клітинках
  const id = name + "|tt", F = journal([], { fix: { [on(0).slice(0, 7)]: { [id]: { [on(0).slice(8)]: "ТН", [on(1).slice(8)]: "6,5", [on(2).slice(8)]: "-", [on(3).slice(8)]: "ВД", [on(5).slice(8)]: "3" } } } });
  const f = B.report(ctx, F, M0, M1), r = row(f, id), base = row(B.report(ctx, journal(), M0, M1), id), idx = (q) => f.days.findIndex((x) => x.d === on(q));
  assert.deepEqual([0, 1, 2, 3, 5].map((q) => B.cellText(r.cells[idx(q)])), ["ТН", "6,5", "", "ВД", "3"]); assert.equal(r.cells[idx(5)].c, "РВ", "години у вихідний"); assert.equal(r.cells[idx(0)].was.c, "Р");
  assert.equal(r.hours, Math.round((base.hours - [0, 1, 2].reduce((s, q) => s + base.cells[idx(q)].h, 0) + 6.5 + 3) * 100) / 100); assert.equal(r.days, base.days - 2 + 1);
  assert.deepEqual(B.moveFix(F.tab, name, [[{ p: "вчитель", tt: 1 }, { p: "Викладач" }]])[on(0).slice(0, 7)][name + "|викладач"], F.tab.fix[on(0).slice(0, 7)][id], "перейменована посада: ручні позначки — за нею");
}
console.log("Посади: норми на ставку, поєднання посад, неповний тиждень, дати роботи, додані вручну, ручні клітинки");

// ---------- 5. години заміни ----------
{
  let J = journal([{ t: name, from: on(0), to: on(4), why: "лікарняний" }]);
  for (let k = 0; k < 5; k++) J = Z.autoAssign(ctx, J, on(k)).journal;
  const S = B.report(ctx, J, M0, M1).subs, by = {}, keys = new Set();
  for (const i of J.items.filter((x) => x.t)) {
    const k = [i.d, i.n, i.t].join(); if (keys.has(k)) continue; keys.add(k);
    const l = T.classes.find((c) => c.id === i.c).days[Z.weekday(i.d)][i.n - 1], who = l.s.includes(" / ") && second(i.d) && l.t2 ? l.t2 : l.t, merged = list(who).includes(i.t), g = parseInt(i.cn, 10);
    const o = (by[i.t] = by[i.t] || { lv: [0, 0, 0], merged: 0 }); if (merged) o.merged++; else o.lv[g < 5 ? 0 : g < 10 ? 1 : 2]++;
  }
  assert.ok(keys.size > 5, "замін достатньо для перевірки");
  assert.deepEqual(S.rows.map((r) => r.name), Object.keys(by).sort((a, b) => a.localeCompare(b, "uk")));
  for (const r of S.rows) { assert.deepEqual([r.lv, r.merged], [by[r.name].lv, by[r.name].merged], r.name); assert.equal(r.total, r.lv.reduce((a, b) => a + b, 0)); assert.equal(r.dates.reduce((a, x) => a + x.h, 0), r.total); assert.deepEqual(r.was, [name]); }
  assert.equal(S.total + S.merged, keys.size);
  // спільний урок двох класів — одна година
  const c0 = T.classes[0], c1 = T.classes[1], T2 = clone(T), L = { s: "Історія України", t: "Спільний Учитель Перший" };
  T2.classes.find((c) => c.id === c0.id).days["1"][0] = L; T2.classes.find((c) => c.id === c1.id).days["1"][0] = L;
  const x2 = Z.prepare(T2, staff, classesInfo), sub = teachers[1], it = (c) => ({ d: on(0), c: c.id, n: 1, was: L.t, t: sub, s0: L.s, cn: c.name });
  const s2 = B.subHours(x2, journal([{ t: L.t, from: on(0), to: on(0) }], null, [it(c0), it(c1)]), M0, M1);
  assert.deepEqual([s2.total, s2.rows.length], [1, 1], "спільний урок двох класів — одна година");
  // друга група класу: учитель провів урок з обома групами
  const T3 = clone(T), G = { s: "Англійська мова", t: ["Група Перша Перша", sub] };
  T3.classes.find((c) => c.id === c0.id).days["1"][0] = G;
  const s3 = B.subHours(Z.prepare(T3, staff, classesInfo), journal([{ t: G.t[0], from: on(0), to: on(0) }], null, [{ d: on(0), c: c0.id, n: 1, was: G.t[0], t: sub, s0: G.s, cn: c0.name }]), M0, M1);
  assert.deepEqual([s3.total, s3.merged], [0, 1], "об'єднані групи — окремо");
  // понад два місяці — за тарифікацією; кілька записів поспіль — одна відсутність
  const longJ = (list2) => B.subHours(ctx, Z.normalize({ absences: list2.map(([from, to]) => ({ t: name, from, to, why: "лікарняний" })), items: J.items }), M0, M1).long.length;
  assert.equal(B.plusMonths("2026-12-31", 2), "2027-02-28");
  assert.deepEqual([longJ([[Z.addDays(on(0), -70), on(4)]]), longJ([[Z.addDays(on(0), -50), on(4)]]), longJ([[Z.addDays(on(0), -70), Z.addDays(on(0), -30)], [Z.addDays(on(0), -28), on(4)]]), longJ([[Z.addDays(on(0), -70), Z.addDays(on(0), -30)], [Z.addDays(on(0), -20), on(4)]])], [1, 0, 1, 0]);
  console.log(`Години заміни: ${S.total} (і ${S.merged} в об'єднаних групах) за тиждень відсутності — збігаються з незалежним підрахунком`);

  // ---------- 7. документи ----------
  const J7 = Z.normalize(Object.assign(clone(J), { tab: { who: { "Тестовий <Іван> & Ко": { own: 1, no: "5", rows: [{ p: "сторож", w: 40 }] } } } })), R = B.report(ctx, J7, M0, M1), H = B.report(ctx, J7, M0, months[2] + "-15");
  const o = { school: "Кушницький ліцей", code: "22100096", signs: [{ role: "Заступник директора", name: "Ганна САМОЛЮК" }, { role: "", name: "" }] };
  // кожен рядок разом із клітинками, що звисають згори, заповнює всі колонки
  const gridOk = (t) => {
    const N = t.widths.length;
    assert.equal(t.align.length, N);
    for (const rows of [Array.isArray(t.head[0]) ? t.head : [t.head], t.rows]) { const open = Array(N).fill(0); for (const r of rows) { const q = [...r]; for (let i = 0; i < N; i++) { if (open[i]) { open[i]--; continue; } assert.ok(q.length, "бракує клітинки"); const c = q.shift(); if (c && c.rs > 1) open[i] = c.rs - 1; } assert.equal(q.length, 0, "зайва клітинка"); } assert.ok(open.every((x) => !x)); }
  };
  const xmlOk = (doc) => { const stack = []; for (const m of doc.matchAll(/<(\/?)([\w:]+)([^>]*?)(\/?)>/g)) { if (m[1]) assert.equal(stack.pop(), m[2]); else if (!m[4]) stack.push(m[2]); } assert.equal(stack.length, 0, "теги закрито"); };
  const unzip = (u8) => { const buf = Buffer.from(u8), out = {}; let p = 0; while (buf.readUInt32LE(p) === 0x04034b50) { const size = buf.readUInt32LE(p + 18), nl = buf.readUInt16LE(p + 26), xl = buf.readUInt16LE(p + 28), data = buf.subarray(p + 30 + nl + xl, p + 30 + nl + xl + size); assert.equal(Docx.crc32(data), buf.readUInt32LE(p + 14)); out[buf.toString("utf8", p + 30, p + 30 + nl)] = data.toString("utf8"); p += 30 + nl + xl + size; } return out; };
  for (const [d, rows] of [[B.docTabel(R, o), R.rows.length], [B.docTabel(R, { ...o, half: true }), R.rows.length * 2], [B.docTabel(H, { ...o, half: true }), H.rows.length], [B.docSubs(R, o), R.subs.rows.length + 1]]) {
    const t = d.blocks.find((x) => x.type === "table"); gridOk(t);
    assert.equal(t.rows.length, rows); assert.equal(d.blocks.filter((x) => x.type === "sign").length, 1, "порожній підпис не друкується");
    const f = unzip(Docx.build(d)); assert.equal(Object.keys(f).length, 6); xmlOk(f["word/document.xml"]);
    const tr = f["word/document.xml"].split("<w:tr>").slice(1); assert.ok(/<w:keepNext\/>/.test(tr[tr.length - 2]) && !/<w:keepNext\/>/.test(tr[tr.length - 5]), "підписи — разом із двома останніми рядками");
  }
  const xml = unzip(Docx.build(B.docTabel(R, o)))["word/document.xml"];
  for (const x of ["Табель обліку використання робочого часу", Z.shortName(name).split(" ")[0], "ТН — тимчасова непрацездатність", "число — відпрацьовано годин", "Код ЄДРПОУ 22100096", "Тестовий &lt;Іван&gt; &amp; Ко, сторож"]) assert.ok(xml.includes(x), x);
  assert.ok(!/ПР — прогул/.test(xml), "в умовних позначеннях — лише ті, що є в табелі");
  assert.equal(B.spanName(R), `за ${Z.monthName(months[2])} р.`); assert.ok(/ 15 /.test(B.spanName(H)));
  // Excel: числа — числами, аркуші й об'єднані клітинки на місці
  const book = B.book(R, o), f = unzip(Xlsx.build(book));
  assert.deepEqual(book.sheets.map((s) => s.name), ["Табель", "Години заміни"]); Object.values(f).forEach(xmlOk);
  for (const s of book.sheets) { const N = Math.max(...s.rows.map((r) => r.length)); assert.ok(s.rows.slice(s.repeat[0] - 1).filter((r) => r.length > 1).every((r) => r.length === N && N === s.widths.length), "колонок порівну"); assert.ok(s.merges.every(([a, b, c, d]) => a <= c && b <= d && d <= N)); }
  const first = R.rows[0], sheet = f["xl/worksheets/sheet1.xml"], r6 = sheet.match(/<row r="6">.*?<\/row>/)[0];
  assert.equal((r6.match(/<v>/g) || []).length, 1 + first.cells.filter((c) => c.h).length + 2, "№, години по днях, днів, годин — числа"); assert.ok(sheet.includes("Тестовий &lt;Іван&gt; &amp; Ко") && /<pane xSplit="3" ySplit="5" topLeftCell="D6"/.test(sheet));
  assert.ok(f["xl/workbook.xml"].includes("'Табель'!$4:$5")); assert.equal(B.book(B.report(ctx, journal(), M0, M1), o).sheets.length, 1, "замін немає — один аркуш");
  assert.ok(Xlsx.build({ sheets: [{ name: "а/б:в*" + "x".repeat(40), rows: [[1, "", null, { v: "т", br: 1 }]] }] }).length > 500);
  console.log(`Документи: табель — ${R.rows.length} рядків, відомість замін — ${R.subs.rows.length}; файли Word і Excel цілі`);
}

// ---------- 6. журнал ----------
{
  const dirty = { mode: "xx", hol: 5, day: { "2026-12-25": false, сміття: 1 }, who: { " ": { off: 1 }, "А Б В": {}, "Г Д Е": { no: 7, a: "колись", ok: "вчитель", rows: [{ p: "двірник", w: "12.345" }, { p: "Двірник", w: 3 }, null, { p: "сторож", d: [1, "x", 99] }, { p: "я", tt: 1, w: 9 }] } }, fix: { "2026-12": { "Г Д Е|двірник": { "01": "тн", "02": "ТН", "3": "ТН", "04": "7,25", "05": "25", "06": "-" }, "порожньо|я": {} }, колись: { x: { "01": "ТН" } } }, чуже: 1 };
  const N = B.norm(dirty);
  assert.deepEqual(N, { hol: 1, day: { "2026-12-25": 0 }, who: { "Г Д Е": { no: "7", ok: "вчитель", rows: [{ p: "двірник", w: 12.35 }, { p: "сторож", d: [1, 0, 24, 0, 0, 0, 0] }, { p: "я", tt: 1 }] } }, fix: { "2026-12": { "Г Д Е|двірник": { "02": "ТН", "04": "7.25", "06": "-" } } } });
  assert.deepEqual(B.norm(N), N, "повторне упорядкування нічого не змінює"); assert.equal(B.norm({}), null); assert.ok(!("tab" in Z.normalize({ tab: { fix: {} } })), "порожній розділ не зберігається");
  // два адміністратори змінили різні клітинки, посади й режим — усе лишається; той самий рядок — за тим, хто зберігає
  const base = journal([], { who: { "Г Д Е": { own: 1, rows: [{ p: "двірник", w: 40 }] } }, fix: { "2026-12": { "x|tt": { "01": "ТН", "02": "5" } } } });
  const mine = clone(base), theirs = clone(base);
  mine.tab.fix["2026-12"]["x|tt"]["03"] = "В"; delete mine.tab.fix["2026-12"]["x|tt"]["01"]; mine.tab.mode = "avg"; mine.tab.who["Г Д Е"].no = "9";
  theirs.tab.fix["2026-12"]["x|tt"]["04"] = "3"; theirs.tab.who["Г Д Е"].rows = [{ p: "двірник", w: 20 }]; theirs.tab.day = { "2026-12-25": 0 }; theirs.absences = [{ id: "a-1", t: name, from: on(0), to: on(0), code: "НН" }];
  const m = Z.merge3(base, mine, Z.normalize(theirs));
  assert.deepEqual(m.tab, { mode: "avg", day: { "2026-12-25": 0 }, who: { "Г Д Е": { own: 1, no: "9", rows: [{ p: "двірник", w: 20 }] } }, fix: { "2026-12": { "x|tt": { "02": "5", "03": "В", "04": "3" } } } });
  assert.equal(m.absences[0].code, "НН");
  // розділ, якого ця версія сторінки не знає, не губиться
  const strange = Z.normalize({ майбутнє: { a: { b: 1 } }, tab: { hol: 1 } });
  assert.deepEqual([strange["майбутнє"], strange.tab], [{ a: { b: 1 } }, { hol: 1 }]);
  assert.deepEqual(Z.merge3(strange, strange, Object.assign(clone(strange), { майбутнє: { a: { b: 1, c: 2 } } }))["майбутнє"], { a: { b: 1, c: 2 } });
  console.log("Журнал: упорядкування, злиття змін двох адміністраторів, невідомі розділи — на місці");
}
console.log("Усі перевірки табеля пройдено.");
