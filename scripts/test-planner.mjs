// Перевірка планувальника розкладу на справжніх даних сайту.
// Запуск: node scripts/test-planner.mjs [секунд_на_пошук]
// 1) імпортує навчальний план з data/rozklad.json, підказує вчителів за посадами (staff.json);
// 2) складає розклад і перевіряє жорсткі правила незалежно від оптимізатора;
// 3) перевіряє, що експорт у формат data/rozklad.json зберігає всі уроки кожного класу;
// 4) перевіряє профільні групи (блок двох класів) і чернетку наступного року;
// 5) заброньовані дні й уроки предмета («Захист України» лише у вівторок і четвер);
// 6) вставка навантаження з таблиці (Excel, Google Таблиці) відтворює ті самі уроки, разом з парами через тиждень.
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import assert from "node:assert/strict";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const M = require(path.join(root, "admin", "planner", "model.js"));
const Solver = require(path.join(root, "admin", "planner", "solver.js"));
const json = async (f) => JSON.parse(await readFile(path.join(root, f), "utf8"));
const seconds = Number(process.argv[2]) || 12;

const site = {
  rozklad: await json("data/rozklad.json"), subjects: await json("data/subjects.json"), teachers: await json("data/teachers.json"),
  rooms: await json("data/rooms.json"), staff: await json("staff.json"), classesInfo: await json("classes.json"),
};

// Незалежна перевірка розкладу: накладки, вікна в класах, години кожного рядка навантаження.
function check(p, comp, slots) {
  const { D, P, S, W } = comp;
  const problems = [];
  const busy = new Map(); // "ресурс|тиждень|слот" → кількість
  const inc = (k) => busy.set(k, (busy.get(k) || 0) + 1);
  comp.units.forEach((u, i) => {
    const s = slots[i];
    if (!(s >= 0 && s < S)) { problems.push(`урок ${u.key} не поставлено`); return; }
    for (let w = 0; w < W; w++) {
      const a = u.acts[w];
      if (a < 0) continue;
      const A = comp.acts[a];
      for (const c of A.classes) inc(`c:${c}|${w}|${s}`);
      for (const t of A.teachers) inc(`t:${t}|${w}|${s}`);
      for (const r of A.rooms) inc(`r:${r}|${w}|${s}`);
    }
  });
  for (const [k, n] of busy) if (n > 1) problems.push(`накладка ${k} ×${n}`);
  // вікна в класах і перевищення максимуму
  for (const c of p.classes) {
    for (let w = 0; w < W; w++) for (let d = 0; d < D; d++) {
      let last = -1, cnt = 0;
      for (let q = 0; q < P; q++) if (busy.get(`c:${c.id}|${w}|${d * P + q}`)) { last = q; cnt++; }
      const start = (c.start || 1) - 1;
      if (cnt && last + 1 - start !== cnt) problems.push(`вікно в класі ${c.name}, день ${d + 1}, тиждень ${w + 1}`);
      const max = c.maxDay || M.defaultMaxDay(p, c);
      if (cnt > max) problems.push(`${c.name}: ${cnt} уроків у день ${d + 1} > ${max}`);
    }
  }
  // години: кожна дисципліна має стільки уроків, скільки годин
  const got = new Map();
  comp.units.forEach((u) => {
    if (u.acts[0] === u.acts[1]) got.set(u.acts[0], (got.get(u.acts[0]) || 0) + 1);
    else for (const a of u.acts) if (a >= 0) got.set(a, (got.get(a) || 0) + 0.5);
  });
  comp.acts.forEach((A, a) => { if (Math.abs((got.get(a) || 0) - A.hours) > 1e-9) problems.push(`${A.name}: ${got.get(a)} замість ${A.hours} год`); });
  // заброньований час предметів
  const subj = new Map(p.subjects.map((x) => [x.id, x]));
  comp.units.forEach((u, i) => {
    const s = slots[i];
    if (!(s >= 0)) return;
    const d = Math.floor(s / P), q = s % P;
    for (const a of u.acts) {
      if (a < 0) continue;
      for (const sid of comp.acts[a].subjects) {
        const sb = subj.get(sid);
        if ((sb.days || []).length && !sb.days.includes(d)) problems.push(`${sb.name}: урок у день ${d + 1}, а заброньовано ${M.bookedLabel(sb)}`);
        if ((sb.periods || []).length && !sb.periods.includes(q)) problems.push(`${sb.name}: ${q + 1}-й урок, а заброньовано ${M.bookedLabel(sb)}`);
      }
    }
  });
  return problems;
}

function summary(rep) {
  return `накладок/порушень: ${rep.hard}; вікон у вчителів: ${rep.windows.toFixed(1)} (у ${rep.teachersWithWindows} вчителів, найдовше ${rep.maxWindow}); ` +
    `методичний день: ${rep.methodOk}/${rep.methodWanted}; предмет двічі на день: ${rep.repeats}; складні 1-м/пізно: ${rep.hardSubjBad.toFixed(1)}`;
}

// ---------- 1. імпорт ----------
const p = M.fromSite(site);
const suggested = M.suggestTeachers(p);
const hours = p.load.reduce((a, l) => a + l.hours, 0);
console.log(`Імпорт: класів ${p.classes.length}, предметів ${p.subjects.length}, вчителів ${p.teachers.length}, рядків навантаження ${p.load.length} (${hours} год), підказано вчителів у ${suggested} рядках`);
for (const v of M.validate(p)) console.log(`  [${v.level}] ${v.text}`);
assert.ok(p.classes.length >= 10, "класи імпортовано");
// години класу мають збігатися з кількістю уроків на сайті (половинки = 0,5)
for (const c of site.rozklad.classes) {
  let h = 0;
  for (const k of M.DAY_KEYS) for (const l of c[k] || []) {
    const a = String(l.subject || "").trim(), b = String(l.subject2 || "").trim();
    if (!b || b === a) { if (a && !/^[—–-]/.test(a)) h += 1; } else { if (a && !/^[—–-]/.test(a)) h += 0.5; if (b && !/^[—–-]/.test(b)) h += 0.5; }
  }
  const pc = p.classes.find((x) => x.name === M.normClassName(c.class));
  const ph = M.classSlots(p, pc.id).hours; // блок груп — один урок
  assert.equal(ph, h, `години класу ${c.class}`);
}

// ---------- 2. розклад ----------
const comp = M.compile(p);
console.log(`Задача: ${comp.units.length} уроків, ${comp.acts.length} дисциплін, ${comp.problem.res.length} ресурсів, тижнів у циклі: ${comp.W}`);
const t0 = Date.now();
const eng = new Solver.Engine(comp.problem);
eng.init(comp.init, 7);
const startRep = eng.report();
console.log(`Початковий (жадібний) розклад: ${summary(startRep)}`);
const st = eng.search({ timeLimit: seconds * 1000, seed: 7 });
let lastLog = 0;
while (!st.done) {
  st.run(5000);
  if (Date.now() - lastLog > 3000) { lastLog = Date.now(); console.log(`  … ${((Date.now() - t0) / 1000).toFixed(0)} с, ітерацій ${st.iter}, найкраще: hard ${st.bestH}, soft ${st.bestS.toFixed(1)}`); }
}
eng.load(st.best);
// інкрементальний підрахунок має збігатися з повним
const incH = eng.totH, incS = eng.totS;
eng.evalAll();
assert.ok(Math.abs(incH - eng.totH) < 1e-6 && Math.abs(incS - eng.totS) < 1e-6, "інкрементальна вартість = повна");
const rep = eng.report();
console.log(`Після оптимізації (${((Date.now() - t0) / 1000).toFixed(1)} с, ${st.iter} ітерацій): ${summary(rep)}`);
console.log(`  частини м'якої вартості: ${Object.entries(rep.parts).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(", ")}`);
const slots = Array.from(eng.slot);
const probs = check(p, comp, slots);
if (probs.length) console.log("  Проблеми:\n   " + probs.slice(0, 20).join("\n   "));
assert.equal(rep.conflicts.class, 0, "немає накладок у класах");
assert.equal(rep.classGaps, 0, "немає вікон у класах");
assert.equal(probs.length, 0, "незалежна перевірка без проблем");

// ---------- 3. експорт ----------
M.storeSlots(p, comp, slots);
const rz = M.toRozklad(p, comp, slots);
for (const c of rz.classes) {
  const pc = p.classes.find((x) => x.name === c.class);
  let h = 0;
  for (const k of M.DAY_KEYS.slice(0, 5)) for (const l of c[k] || []) {
    const a = l.subject, b = l.subject2;
    if (!b) { if (a) h += 1; } else { if (a && !/^[—]/.test(a)) h += 0.5; if (b && !/^[—]/.test(b)) h += 0.5; }
  }
  const ph = M.classSlots(p, pc.id).hours; // блок груп — один урок
  assert.equal(h, ph, `експорт: години класу ${c.class}`);
}
// повторна компіляція бере збережені слоти
const comp2 = M.compile(p);
assert.ok(comp2.init.every((s) => s >= 0), "збережені слоти знаходяться за ключами");
console.log(`Експорт у rozklad.json: ${rz.classes.length} класів, ок. CSV: ${M.toCSVClasses(p, comp, slots).length} байт, вчителі: ${M.toCSVTeachers(p, comp, slots).length} байт`);

// ---------- 4. профільні групи і наступний рік ----------
const promoted = M.promote(p, { lastGrade: 12 });
const q = promoted.project;
console.log(`Наступний рік: ${q.classes.map((c) => c.name).join(", ")}; рядків ${q.load.length}`);
assert.ok(q.classes.some((c) => c.name === "12"), "є 12 клас");
// кожен новий клас отримує власні рядки, навіть коли в паралелі стало більше класів (2-А, 2-Б → 3-А, 3-Б при одному 3 класі),
// а вчителі переходять разом із класом
if (!p.load.some((l) => l.classes.length > 1)) assert.ok(q.load.every((l) => l.classes.length === 1), "у чернетці немає випадкових спільних занять");
// перехід 4 → 5: вчитель початкових класів не йде в 5 клас, а набирає новий 1 клас (підказка), класні керівники — з класами
{
  const nm = (proj) => new Map(proj.teachers.map((t) => [t.id, t]));
  const Tq = nm(q), Tp = nm(p);
  const primary = (t) => /початков/i.test((t || {}).role || "");
  const rowsOf = (proj, name) => { const c = proj.classes.find((x) => x.name === name); return c ? proj.load.filter((l) => l.classes.includes(c.id)) : []; };
  for (const c of q.classes.filter((x) => M.parseClassName(x.name).grade === 5)) {
    assert.ok(rowsOf(q, c.name).every((l) => !l.teachers.some((t) => primary(Tq.get(t)))), `${c.name}: без вчителів початкових класів`);
    assert.equal(c.head, "", `${c.name}: класного керівника треба вибрати`);
  }
  const first = q.classes.find((x) => M.parseClassName(x.name).grade === 1);
  const old4 = p.classes.filter((x) => M.parseClassName(x.name).grade === 4).map((x) => x.head);
  assert.ok(old4.includes(first.head), "новий 1 клас: класний керівник — вчитель, що випускає 4 клас");
  assert.ok(rowsOf(q, first.name).every((l) => l.auto), "новий 1 клас — підказки");
  assert.ok(promoted.stats.kept > promoted.stats.guessed, "більшість вчителів переходить разом з класами");
  // навчальний план — з паралелі: інформатика в майбутньому 7 класі — як у теперішньому 7-му, вчителі — ті, що вели в 6-му
  const subjId = (proj) => (proj.subjects.find((x) => x.name === "Інформатика") || {}).id;
  const inf = (proj, name) => rowsOf(proj, name).find((l) => l.subject === subjId(proj));
  const now7 = inf(p, "7"), from6 = inf(p, "6-А"), next7 = q.classes.find((x) => /^7/.test(x.name) && x.name.endsWith("А")) || q.classes.find((x) => x.name === "7");
  if (now7 && from6 && next7) {
    const r = inf(q, next7.name);
    assert.equal(r.hours, now7.hours, "години — з навчального плану паралелі");
    assert.deepEqual(r.teachers.map((t) => Tq.get(t).name).sort(), from6.teachers.map((t) => Tp.get(t).name).sort(), "вчителі переходять з класом");
    assert.equal(r.auto, false, "той самий вчитель — не підказка");
  }
  console.log(`Перехід на наступний рік: вчителі з класом — ${promoted.stats.kept}, підказки — ${promoted.stats.guessed}, без вчителя — ${promoted.stats.empty}; класних керівників треба вибрати: ${promoted.stats.headsNeeded.join(", ") || "—"}`);
}
for (const [from, to] of [["2-А", "3-А"], ["2-Б", "3-Б"]]) {
  const a0 = p.classes.find((c) => c.name === from), a1 = q.classes.find((c) => c.name === to);
  if (!a0 || !a1) continue;
  const tOf = (proj, cid, sname) => { const sid = proj.subjects.find((x) => x.name === sname).id; const l = proj.load.find((x) => x.classes.includes(cid) && x.subject === sid); return l ? l.teachers.map((t) => proj.teachers.find((x) => x.id === t).name).join(", ") : null; };
  assert.equal(tOf(q, a1.id, "Українська мова"), tOf(p, a0.id, "Українська мова"), `${to}: вчитель переходить разом із класом ${from}`);
}
const tenth = q.classes.filter((c) => M.parseClassName(c.name).grade === 10).map((c) => c.id);
const ten = q.classes.find((c) => M.parseClassName(c.name).grade === 10);
// приклад: 10 клас ділиться на дві профільні групи — замінимо частину годин профільним блоком
q.load.push(...M.exampleProfileRows(q, tenth));
const mathT = M.findTeacher(q, "Гецко Марія Михайлівна", false), histT = M.findTeacher(q, "Чічур Вікторія Валеріївна", false);
const prof = q.load.filter((l) => l.block === "Профільні предмети");
prof[0].teachers = [mathT.id]; prof[1].teachers = [histT.id];
// профільний блок додає уроки: дозволимо 10-м класам до 9 уроків на день
for (const c of q.classes) if (tenth.includes(c.id)) c.maxDay = 9;
q.settings.periods = Math.max(q.settings.periods, 9);
if (q.site.bells.length < 9) q.site.bells.push({ from: "15:20", to: "16:05" });
const compQ = M.compile(q);
const engQ = new Solver.Engine(compQ.problem);
engQ.init(compQ.init, 3);
engQ.runSync({ timeLimit: Math.max(3, seconds / 2) * 1000, seed: 3 });
const repQ = engQ.report();
console.log(`Наступний рік з профільним блоком: ${summary(repQ)}`);
const slotsQ = Array.from(engQ.slot);
const pq = check(q, compQ, slotsQ);
if (pq.length) console.log("  Проблеми:\n   " + pq.slice(0, 20).join("\n   "));
assert.equal(pq.length, 0, "наступний рік: незалежна перевірка без проблем");
// блок: профільні уроки обох груп в одному слоті, і вчителі обох груп зайняті
const blockUnits = compQ.units.map((u, i) => [u, i]).filter(([u]) => compQ.acts[u.acts[0]].block === "Профільні предмети");
assert.equal(blockUnits.length, 4, "4 уроки профільного блоку");
const tg = M.teacherGrid(q, compQ, slotsQ);
for (const [, i] of blockUnits) {
  assert.ok(tg.get(mathT.id)[slotsQ[i]].some((x) => x.unit === i), "математик у профільному блоці");
  assert.ok(tg.get(histT.id)[slotsQ[i]].some((x) => x.unit === i), "історик у профільному блоці");
}
const rzQ = M.toRozklad(q, compQ, slotsQ);
const tenRz = rzQ.classes.find((c) => c.class === ten.name);
const profLessons = M.DAY_KEYS.flatMap((k) => tenRz[k] || []).filter((l) => l.subject === "Профільні предмети");
assert.equal(profLessons.length, 4, "у розкладі 10 класу 4 профільні уроки");
assert.deepEqual(profLessons[0].teacher.slice().sort(), [mathT.name, histT.name].sort(), "обидва вчителі груп в уроці");

// ---------- 5. заброньовані дні предмета ----------
// «Захист України» лише у вівторок і четвер; вчитель веде 16 год — тобто обидва дні по 8 уроків.
function withZU(rows, booked) {
  const z = M.fromSite(site);
  M.suggestTeachers(z);
  const zu = Object.assign(M.addSubject(z, "Захист України"), booked);
  const zt = M.findTeacher(z, "Вчитель Захисту України", true);
  for (const [cn, h] of Object.entries(rows)) {
    const c = z.classes.find((x) => x.name === cn);
    assert.ok(c, "клас " + cn);
    z.load.push({ id: M.newId("l"), classes: [c.id], subject: zu.id, teachers: [zt.id], hours: h, block: "", double: false, rooms: [], pair: "", auto: false });
  }
  return { z: M.normalize(z), zu, zt };
}
function solveZU(z, zu, label) {
  assert.equal(M.validate(z).filter((v) => v.level === "error").length, 0, label + ": перевірка без помилок");
  const comp = M.compile(z);
  const eng = new Solver.Engine(comp.problem);
  eng.init(comp.init, 5);
  eng.runSync({ timeLimit: Math.max(3, seconds / 2) * 1000, seed: 5 });
  const r = eng.report(), sl = Array.from(eng.slot);
  console.log(`${label}: ${summary(r)}; поза заброньованим: ${r.offBooked}`);
  const pr = check(z, comp, sl);
  if (pr.length) console.log("  Проблеми:\n   " + pr.slice(0, 20).join("\n   "));
  assert.equal(pr.length, 0, label + ": незалежна перевірка без проблем");
  assert.equal(r.offBooked, 0);
  return comp.units.map((u, i) => [u, i]).filter(([u]) => comp.acts[u.acts[0]].subjects.includes(zu.id)).map(([, i]) => sl[i]).map((s) => [Math.floor(s / comp.P), s % comp.P]);
}
const Z = withZU({ "8-А": 3, "9-А": 3, "9-Б": 3, "10": 3, "11": 4 }, { days: [1, 3] });
assert.equal(M.bookedLabel(Z.zu), "Вт, Чт");
const zuAt = solveZU(Z.z, Z.zu, "Захист України лише Вт і Чт, 16 год");
assert.equal(zuAt.length, 16);
assert.ok(zuAt.every(([d]) => d === 1 || d === 3), "усі уроки Захисту України — у вівторок і четвер");
// годин більше, ніж заброньованих уроків, — перевірка каже про це ще до складання
Z.z.load.find((l) => l.subject === Z.zu.id).hours += 1;
assert.ok(M.validate(Z.z).some((v) => v.level === "error" && /не вміщуються в заброньований час/.test(v.text)), "17 год у 16 уроків не вміщуються");
// заброньовано ще й урок: лише 8-м уроком
const Z8 = withZU({ "10": 1, "11": 1 }, { days: [1, 3], periods: [7] });
assert.equal(M.bookedLabel(Z8.zu), "Вт, Чт, 8-й урок");
const at8 = solveZU(Z8.z, Z8.zu, "Захист України Вт і Чт 8-м уроком");
assert.ok(at8.every(([d, q]) => (d === 1 || d === 3) && q === 7), "8-м уроком у вівторок і четвер");
Z8.z.classes.find((c) => c.name === "10").maxDay = 7;
assert.ok(M.validate(Z8.z).some((v) => v.level === "error" && /^10, Захист України/.test(v.text)), "клас до 7 уроків не має 8-го уроку");
// ---------- 6. вставка навантаження з таблиці ----------
// Так копіюється з Google Таблиці в українській локалі: табуляції, «1,5», порожні колонки й рядки.
{
  const nm = (arr) => new Map(arr.map((x) => [x.id, x.name]));
  const Ls = nm(p.subjects), Lt = nm(p.teachers), Lc = nm(p.classes), Lr = nm(p.rooms);
  const cols = ["Клас", "Предмет", "Вчитель", "Години", "Блок", "Спарені", "Кабінет", "Пара"];
  const cell = (l) => ({
    "Клас": l.classes.map((c) => Lc.get(c)).join(", "), "Предмет": Ls.get(l.subject), "Вчитель": l.teachers.map((t) => Lt.get(t)).join(", "),
    "Години": String(l.hours).replace(".", ","), "Блок": l.block, "Спарені": l.double ? "так" : "", "Кабінет": l.rooms.map((r) => Lr.get(r)).join(", "), "Пара": l.pair,
  });
  const table = (order) => [order, ...p.load.map((l) => order.map((k) => cell(l)[k]))].map((r) => [...r, "", ""].join("\t")).join("\n") + "\n\t\t\t\n";
  const sig = (q) => {
    const comp = M.compile(q), N = { s: nm(q.subjects), t: nm(q.teachers), c: nm(q.classes) };
    return comp.units.map((u) => u.acts.map((a) => (a < 0 ? "—" : `${comp.acts[a].classes.map((c) => N.c.get(c)).join("+")}:${comp.acts[a].subjects.map((x) => N.s.get(x)).join("/")}:${comp.acts[a].teachers.map((t) => N.t.get(t)).sort().join(",")}`)).join(" | ")).sort();
  };
  const want = sig(p);
  for (const order of [cols, ["Пара", "Години", "Клас", "Вчитель", "Предмет", "Кабінет", "Блок", "Спарені"]]) {
    const q2 = M.fromSite(site);
    const res = M.parsePaste(q2, table(order));
    assert.equal(res.errors.length, 0, "вставка без помилок");
    assert.equal(res.rows.length, p.load.length, "усі рядки вставлено");
    q2.load = res.rows;
    M.normalize(q2);
    assert.deepEqual(sig(q2), want, "з таблиці виходять ті самі уроки, разом з парами через тиждень (" + order.join(", ") + ")");
  }
  const halves = p.load.filter((l) => l.pair).length;
  console.log(`Вставка з таблиці: ${p.load.length} рядків, ${want.length} уроків, міток пар: ${halves} — ті самі уроки`);
  // таблиця «вчитель + предмет × класи»: рядок на вчителя й предмет, групи — той самий предмет у класі з тими самими годинами
  const cls = p.classes.slice().sort(M.classSort);
  const mrows = new Map();
  for (const l of p.load) for (const t of l.teachers) {
    const k = Lt.get(t) + "|" + Ls.get(l.subject) + "|" + l.block;
    if (!mrows.has(k)) mrows.set(k, [Lt.get(t), Ls.get(l.subject), l.block, ...cls.map(() => "")]);
    const r = mrows.get(k), i = 3 + cls.findIndex((c) => c.id === l.classes[0]);
    r[i] = String((Number(String(r[i]).replace(",", ".")) || 0) + l.hours).replace(".", ",");
  }
  const matrix = [["Вчитель", "Предмет", "Блок", ...cls.map((c) => c.name), "Разом"], ...[...mrows.values()].map((r) => [...r, "1"])].map((r) => r.join("\t")).join("\n");
  const q3 = M.fromSite(site);
  const res3 = M.parsePaste(q3, matrix);
  assert.equal(res3.errors.length, 0, "таблиця вчителів без помилок");
  q3.load = res3.rows;
  M.normalize(q3);
  // порядок рядків тут за вчителями, тож який предмет пари йде першим тижнем, може помінятися
  const unordered = (list) => list.map((x) => x.split(" | ").sort().join(" | ")).sort();
  assert.deepEqual(unordered(sig(q3)), unordered(want), "таблиця вчителів дає ті самі уроки (пари через тиждень беруться з планувальника)");
  console.log(`Таблиця «вчитель + предмет × класи»: ${mrows.size} рядків — ті самі ${want.length} уроків`);
  // «Німецька мова та інформатика»: групи розділено на предмети блоку, а на сайті урок той самий
  const blockRows = p.load.filter((l) => l.block);
  if (blockRows.length) {
    const b = blockRows[0], sameBlock = blockRows.filter((l) => l.block === b.block && l.classes[0] === b.classes[0]);
    assert.ok(sameBlock.length >= 2 && sameBlock.every((l) => l.teachers.length === 1), "кожна група — свій предмет і вчитель");
    const ci = rz.classes.find((c) => c.class === Lc.get(b.classes[0]));
    const lessons = M.DAY_KEYS.flatMap((k) => ci[k] || []).filter((l) => l.subject === b.block);
    assert.ok(lessons.length > 0 && lessons.every((l) => l.teacher.length === sameBlock.length), "на сайті — один урок з назвою блоку й обома вчителями");
    console.log(`Об'єднані уроки груп: ${new Set(blockRows.map((l) => l.block)).size} блоки, на сайті — «${b.block}»`);
  }
}
console.log("Усі перевірки пройдено.");
