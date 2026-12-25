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
  rooms: await json("data/rooms.json"), staff: await json("staff.json"), classesInfo: await json("classes.json"), cabinets: await json("cabinets.json"),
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
  // кабінет може приймати кілька класів чи груп одночасно (місткість), решта ресурсів — по одному
  const roomCap = new Map(p.rooms.map((r) => [r.id, r.cap || 1]));
  for (const [k, n] of busy) { const cap = k.startsWith("r:") ? roomCap.get(k.slice(2).split("|")[0]) || 1 : 1; if (n > cap) problems.push(`накладка ${k} ×${n} (можна ${cap})`); }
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

// ---------- кабінети ----------
// з розкладу сайту взято кабінети груп, місткість і відповідальних; у новому розкладі кабінети не губляться
const roomLessons = (r) => { let n = 0; for (const c of r.classes) for (const k of M.DAY_KEYS.slice(0, 5)) for (const l of c[k] || []) if (l && ((l.room || []).length || (l.room2 || []).length)) n++; return n; };
const roomsBefore = roomLessons(site.rozklad), roomsAfter = roomLessons(rz);
assert.ok(roomsAfter >= roomsBefore, `уроків із кабінетом не поменшало: ${roomsBefore} → ${roomsAfter}`);
for (const c of rz.classes) for (const k of M.DAY_KEYS.slice(0, 5)) for (const l of c[k] || []) {
  if (l.teacher.length > 1 && l.room.length) assert.equal(l.room.length, l.teacher.length, `кабінети груп — по одному на вчителя: ${c.class} ${l.subject}`);
}
const autoR = M.autoRooms(p, comp, slots), roomUse = new Map(), capOf = new Map(p.rooms.map((r) => [r.id, r.cap || 1]));
comp.units.forEach((U, u) => {
  for (const w of [0, 1]) {
    const A = comp.acts[U.acts[w]];
    if (!A) continue;
    A.groups.forEach((g, gi) => {
      const ar = autoR.get(`${u}|${w}|${gi}`);
      if (ar) { assert.ok(!g.room, "автоматично — лише там, де кабінет не вказано"); assert.equal(p.rooms.find((x) => x.id === ar).owner, g.teacher, "автоматично — кабінет самого вчителя"); }
      const r = g.room || ar;
      if (r) { const k = `${r}|${w}|${slots[u]}`; roomUse.set(k, (roomUse.get(k) || 0) + 1); }
    });
  }
});
for (const [k, n] of roomUse) assert.ok(n <= capOf.get(k.split("|")[0]), `кабінет не понад місткість: ${k} ×${n}`);
const owners = p.rooms.filter((r) => r.owner).length;
assert.ok(owners >= 10, "відповідальні за кабінети — з розділу «Кабінети й напрями»");
assert.equal(p.rooms.find((r) => /спортзал/i.test(r.name)).cap >= 2, true, "спортзал — кілька класів одночасно, як у теперішньому розкладі");
// повторний імпорт експортованого розкладу дає ті самі кабінети в рядках навантаження
const back = M.fromSite(Object.assign({}, site, { rozklad: rz }));
const roomsOf = (pp) => new Set(pp.load.filter((l) => l.rooms.length).map((l) => `${pp.classes.find((c) => c.id === l.classes[0]).name}|${pp.subjects.find((x) => x.id === l.subject).name}|${l.rooms.map((r) => pp.rooms.find((x) => x.id === r).name).join("+")}`));
const r1 = roomsOf(p), r2 = roomsOf(back);
assert.ok([...r1].every((x) => r2.has(x)), "кабінети рядків зберігаються після публікації й повторного імпорту");
console.log(`Кабінети: уроків з кабінетом на сайті ${roomsBefore} → у новому розкладі ${roomsAfter}; у кабінеті відповідального вчителя автоматично — ${autoR.size}; відповідальних — ${owners}`);

// ---------- навантаження за днями (санітарний регламент) і тижневе навантаження ----------
// тижневе навантаження без фізичної культури — як у додатку 8; у ліцеї рівно за нормою, крім 6-х класів (31,5 з 31)
for (const c of p.classes) { const wl = M.weekLoad(p, c); assert.ok(wl.limit > 0, `є норма для ${c.name}`); }
const wlWarn = M.validate(p).filter((v) => /додаток 8/.test(v.text)).map((v) => v.text.split(":")[0]);
assert.deepEqual(wlWarn.sort(), p.classes.filter((c) => { const w = M.weekLoad(p, c); return w.hours > w.limit; }).map((c) => c.name).sort(), "попередження про тижневе навантаження — для тих класів, де його перевищено");
// форма тижня: маленька задача — 1 клас, 5 днів; складні уроки в понеділок дають штраф, у середу — ні
{
  const mk = (days) => {
    const prob = { D: 5, P: 6, W: 1, weights: { shape: 1, bal: 0, hardSubj: 0, gap: 0, method: 0, rep: 0, single: 0, undes: 0, tmax: 0, dbl: 0 },
      res: [{ kind: 0, cap: 1, maxDay: 6, name: "5-А" }], acts: [{ maxDay: 6, hard: true }, { maxDay: 6, hard: false }],
      units: days.map(([d, p, hard]) => ({ parts: [{ a: hard ? 0 : 1, res: [0] }], fixed: d * 6 + p })) };
    const e = new Solver.Engine(prob);
    e.load(prob.units.map((u) => u.fixed));
    return e;
  };
  // по 4 уроки щодня; два складні — у понеділок → понеділок важчий за вівторок і середу
  const base = [];
  for (let d = 0; d < 5; d++) for (let q = 0; q < 4; q++) base.push([d, q, false]);
  const heavyMon = base.map(([d, q], i) => [d, q, d === 0 && q < 2]);
  const heavyWed = base.map(([d, q]) => [d, q, d === 2 && q < 2]);
  const eMon = mk(heavyMon), eWed = mk(heavyWed), eEven = mk(base);
  assert.ok(eMon.shapeOf(0) > 0, "складний понеділок порушує правило «найбільше — вт і ср»");
  assert.equal(eWed.shapeOf(0), 0, "складна середа — за правилом");
  assert.equal(eEven.shapeOf(0), 0, "рівні дні — за правилом");
  const rMon = eMon.report();
  assert.equal(rMon.shapeBad, 1);
  assert.deepEqual(rMon.classes[0].load, [6, 4, 4, 4, 4], "навантаження дня: урок — 1, складний — 2");
  // складний предмет у 1–4 класах: 4-й урок гірший, ніж у 5–11 класах
  const pos = (primary, p) => { const e = new Solver.Engine({ D: 5, P: 6, W: 1, weights: { hardSubj: 1, bal: 0, shape: 0, gap: 0, method: 0, rep: 0, single: 0, undes: 0, tmax: 0, dbl: 0 }, res: [{ kind: 0, cap: 1, maxDay: 6 }], acts: [{ maxDay: 6, hard: true, primary }], units: [{ parts: [{ a: 0, res: [0] }], fixed: p }] }); e.load([p]); return e.report().parts.hardSubj; };
  assert.equal(pos(false, 3), 0, "5–11 класи: складний на 4-му уроці — добре");
  assert.ok(pos(true, 3) > 0, "1–4 класи: складний на 4-му уроці — гірше, ніж на 2–3-му");
  assert.equal(pos(true, 2), 0, "1–4 класи: 3-й урок — добре");
}
console.log(`Навантаження: класів з найважчим днем не у вт/ср — ${rep.shapeBad}; тижневе навантаження понад норму (додаток 8): ${wlWarn.join(", ") || "немає"}`);

// ---------- порівняння варіантів ----------
{
  const same = M.diffRozklad(rz, rz);
  assert.equal(same.total, 0, "однаковий розклад — без змін");
  const rz2 = JSON.parse(JSON.stringify(rz));
  const c0 = rz2.classes[5], dk = M.DAY_KEYS[0];
  const i0 = c0[dk].findIndex((l) => l.subject && !l.subject2), i1 = c0[dk].findIndex((l, i) => i > i0 && l.subject && !l.subject2 && l.subject !== c0[dk][i0].subject);
  [c0[dk][i0], c0[dk][i1]] = [c0[dk][i1], c0[dk][i0]];
  const df = M.diffRozklad(rz, rz2);
  assert.equal(df.total, 2, "переставлені два уроки — дві змінені клітинки");
  assert.equal(df.classes.length, 1);
  assert.equal(df.classes[0].name, c0.class);
  assert.ok(df.teachers.length >= 1 && df.teachers.every((t) => t.changed >= 1), "видно вчителів, у яких змінився розклад");
}
console.log("Порівняння варіантів: зміни клітинок і вчителів — гаразд");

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
// як «Покращити» в планувальнику: якщо за короткий пошук лишилися порушення — шукати далі від того самого розкладу
for (let k = 0; k < 3 && engQ.report().hard > 0; k++) engQ.runSync({ timeLimit: Math.max(3, seconds / 2) * 1000, seed: 11 + k });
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
  // назви колонок, як у планувальнику («Здвоєні», «Чергування»), і давніші («Спарені», «Пара»)
  for (const [dbl, pair] of [["Здвоєні", "Чергування"], ["Спарені", "Пара"]]) {
    const rows = [["Клас", "Предмет", "Годин на тиждень", dbl, pair], ["7", "Проба А", "0,5", "", "1"], ["7", "Проба Б", "0,5", "", "1"], ["7", "Проба В", "2", "так", ""]];
    const r = M.parsePaste(M.fromSite(site), rows.map((x) => x.join("\t")).join("\n"));
    assert.equal(r.errors.length, 0, `колонки «${dbl}» і «${pair}» без помилок`);
    assert.deepEqual(r.rows.map((l) => [l.hours, l.pair, l.double]), [[0.5, "1", false], [0.5, "1", false], [2, "", true]], `колонки «${dbl}» і «${pair}» розпізнано`);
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
// ---------- ланки школи для друку (1–4, 5–9, 10–12) і налаштування друку ----------
{
  assert.deepEqual(["1-А", "4", "5-Б", "9", "10-А", "11", "12", "ГПД"].map(M.levelOf), ["primary", "primary", "basic", "basic", "senior", "senior", "senior", ""], "ланки за номером класу");
  const lv = {};
  for (const c of p.classes) { const l = M.levelOf(c.name) || "other"; lv[l] = (lv[l] || 0) + 1; }
  assert.ok(lv.primary > 0 && lv.basic > 0 && lv.senior > 0 && !lv.other, "у ліцеї всі три ланки, класів без номера немає");
  const q = M.normalize({ settings: { print: { kinds: { teachers: { levels: ["basic", "x", "basic"], split: false, perPage: "4", paper: "a3", orient: "port" } } } } });
  assert.deepEqual(q.settings.print.kinds.teachers, { levels: ["basic"], split: false, perPage: 4, paper: "a3", orient: "port" }, "налаштування друку вчителів");
  assert.deepEqual(q.settings.print.kinds.overview, { levels: [], split: true, perPage: 1, paper: "a4", orient: "auto" }, "за замовчуванням: усі ланки, кожна окремо, A4, орієнтація сама");
  assert.equal(q.settings.print.teacher, true, "у зведеному розкладі — вчитель");
  assert.equal(M.subjectShort({ name: "Літературне читання" }), "Літ. читання", "скорочення без «…»");
  // плакат з аркушів A4: разом аркушів стільки, скільки обіцяно, розмір близький до справжнього, частини йдуть без пропусків
  const real = { a3x2: [420, 297], a2x4: [594, 420], a1x8: [841, 594] };
  for (const [key, x] of Object.entries(M.POSTERS)) {
    const a = M.posterGrid(key, "land"), b = M.posterGrid(key, "port");
    assert.deepEqual([a.W, a.H], [b.H, b.W], `${key}: книжковий — той самий плакат, повернутий`);
    for (const [g, size] of [[a, real[key]], [b, real[key].slice().reverse()]]) {
      assert.equal(g.cols * g.rows, x.sheets, `${key}: аркушів`);
      assert.ok(g.W / size[0] > 0.9 && g.W <= size[0] && g.H / size[1] > 0.9 && g.H <= size[1], `${key}: ${g.W}×${g.H} мм — близько до ${size.join("×")}`);
      for (const [n, i, whole] of [[g.cols, 0, g.w], [g.rows, 1, g.h]]) {
        assert.ok(g.sheet[i] - g.view[i] === 2 * M.TILE.edge && g.view[i] - g.step[i] === M.TILE.lap, `${key}: поля й смужка під сусіднім аркушем`);
        assert.equal((n - 1) * g.step[i] + g.view[i], whole, `${key}: частини складаються в цілий малюнок`);
      }
    }
  }
  const ps = M.normalize({ settings: { print: { kinds: { overview: { paper: "a1x8" }, matrix: { paper: "constructor" } } } } }).settings.print.kinds;
  assert.deepEqual([ps.overview.paper, ps.matrix.paper], ["a1x8", "a4"], "розмір плаката запам'ятовується, невідомий — A4");
  // кольори друку: кожен предмет сайту має групу, а в planner.css є кольори всіх груп, паралелей і днів
  const css = await readFile(path.join(root, "admin", "planner", "planner.css"), "utf8");
  const gr = Object.fromEntries([...site.subjects.subjects, ...p.subjects.map((s) => s.name)].filter((n) => n !== M.NONE_SUBJECT).map((n) => [n, (M.subjectGroup(n) || {}).id || ""]));
  assert.deepEqual(Object.entries(gr).filter(([, g]) => !g).map(([n]) => n), [], "предмети без групи кольору");
  assert.deepEqual(["Українська мова", "Зарубіжна література", "Іноземна мова II", "Німецька мова", "Геометрія", "Я досліджую світ", "Фізика", "Фінансова грамотність", "Дизайн і технології", "Інформатика", "Музичне мистецтво", "Фізична культура", "Здоров’я, безпека та добробут", "Захист України"].map((n) => M.subjectGroup(n).id),
    ["ukr", "ukr", "for", "for", "math", "nat", "nat", "soc", "tech", "tech", "art", "pe", "pe", "pe"], "групи предметів");
  assert.equal(M.subjectGroup("Невідомий курс"), null, "невідомий предмет — без кольору");
  for (const id of [...M.SUBJECT_GROUPS.map((g) => g.id), ...Array.from({ length: 12 }, (_, i) => `g${i + 1}`)]) assert.ok(new RegExp(`--${id}: #[0-9a-f]{6}; --${id}-t: #[0-9a-f]{6};`).test(css), `колір --${id} у planner.css`);
  for (let d = 1; d <= 6; d++) assert.ok(css.includes(`#print .pp .d${d} { --dc: #`), `колір дня d${d}`);
  assert.deepEqual([undefined, "days", "full", "rainbow"].map((c) => M.normalize({ settings: { print: { color: c } } }).settings.print.color), ["none", "days", "full", "none"], "колір друку: за замовчуванням вимкнено");
  console.log(`Кольори друку: ${Object.keys(gr).length} предметів у ${new Set(Object.values(gr)).size} групах`);
  console.log(`Плакати з A4: ${Object.entries(M.POSTERS).map(([k, x]) => { const g = M.posterGrid(k, "land"); return `≈${x.name} — ${x.sheets} арк., ${g.W / 10} × ${g.H / 10} см`; }).join("; ")}`);
  console.log(`Ланки для друку: 1–4 — ${lv.primary}, 5–9 — ${lv.basic}, 10–12 — ${lv.senior} класів`);
}
console.log("Усі перевірки пройдено.");
