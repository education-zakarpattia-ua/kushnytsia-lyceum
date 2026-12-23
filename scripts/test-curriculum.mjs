// Перевірка звірки з типовими освітніми програмами (admin/planner/curriculum.js) на справжньому навантаженні сайту.
// Запуск: node scripts/test-curriculum.mjs
import { readFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const M = require(path.join(root, "admin/planner/model.js"));
const CU = require(path.join(root, "admin/planner/curriculum.js"));
const json = (f) => { try { return JSON.parse(readFileSync(path.join(root, f), "utf8")); } catch (e) { return null; } };

let failed = 0;
const ok = (cond, msg) => { if (!cond) { failed++; console.error("✗ " + msg); } };
const eq = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);

// ---------- таблиці узгоджені самі з собою й з офіційними підсумками ----------
// Державний стандарт початкової освіти (додаток 12): 805, 875, 910, 910 год на рік = 23, 25, 26, 26 на тиждень
for (const g of [1, 2, 3, 4]) {
  const t = CU.T14[g], sum = t.ukr + t.for + t.math + t.integ + (t.info || 0) + t.art + t.pe + t.var;
  eq(sum, t.budget, `${g} клас: інваріант + варіатив = бюджет`);
  eq(t.budget - t.pe, t.limit, `${g} клас: граничне = бюджет без фізкультури`);
}
eq([1, 2, 3, 4].map((g) => CU.T14[g].budget * 35), [805, 875, 910, 910], "річні години 1–4");
// типова програма 5–9 (додаток 1): мінімуми галузей + перерозподіл = бюджет
for (const g of [5, 6, 7, 8, 9]) {
  const t = CU.T59[g], mins = ["ml", "math", "nat", "soc", "hist", "tech", "info", "art", "pe"].reduce((a, k) => a + t[k][0], 0);
  eq(mins + t.redis, t.budget, `${g} клас: сума мінімумів + години для перерозподілу = бюджет`);
  eq(t.budget - 3, t.limit, `${g} клас: граничне = бюджет без фізкультури`);
}
// граничне навантаження — те саме, що в санітарному регламенті в model.js
eq([1, 2, 3, 4, 5, 6, 7, 8, 9].map((g) => (CU.T14[g] || CU.T59[g]).limit), M.WEEK_LIMIT[5].slice(1, 10), "ліміти збігаються з додатком 8 санітарного регламенту");

// ---------- галузі предметів ----------
const area = (lvl, n) => CU.areaOf(lvl, n);
eq(["Літературне читання", "Іноземна мова", "Я досліджую світ", "Дизайн і технології", "Інформатика", "Мистецтво"].map((n) => area("primary", n)), ["ukr", "for", "integ", "integ", "info", "art"], "галузі 1–4");
eq(["Зарубіжна література", "Алгебра", "Географія", "Фізика", "Фізична культура", "Фінансова грамотність", "Правознавство", "Трудове навчання", "Музичне мистецтво"].map((n) => area("basic", n)), ["ml", "math", "nat", "nat", "pe", "soc", "hist", "tech", "art"], "галузі 5–9");
ok(CU.ELECTIVE.test("Іноземна мова II") && CU.ELECTIVE.test("Християнська етика") && !CU.ELECTIVE.test("Іноземна мова I"), "вибіркові компоненти");

// ---------- звірка справжнього навантаження ----------
const p = M.fromSite({ rozklad: json("data/rozklad.json"), subjects: json("data/subjects.json"), teachers: json("data/teachers.json"), rooms: json("data/rooms.json"), staff: json("staff.json"), classesInfo: json("classes.json"), cabinets: json("cabinets.json") });
const R = CU.check(p);
eq(R.classes.length, p.classes.length, "звірено всі класи");
const byName = new Map(R.classes.map((c) => [c.cls, c]));
// блоки: у 4-А групи одночасно вчать іноземну й інформатику — кожен учень має 3 год іноземної й 1 інформатики
const h4 = byName.get("4-А");
eq([h4.rows.find((r) => r.k === "for").have, h4.rows.find((r) => r.k === "info").have, h4.total], [3, 1, 26], "4-А: блоки пораховано на учня");
// загальна кількість годин класу — як у санітарній перевірці планувальника
for (const c of p.classes) {
  const cr = byName.get(c.name);
  if (cr) ok(Math.abs(cr.noPe - M.weekLoad(p, c).hours) < 1e-9, `${c.name}: години без фізкультури ${cr.noPe} = weekLoad ${M.weekLoad(p, c).hours}`);
}
// вибіркові 5–9 до максимуму галузі не входять
const c5 = byName.get("5-А");
eq([c5.rows.find((r) => r.k === "ml").have, c5.rows.find((r) => r.k === "elect").have], [10.5, 2.5], "5-А: друга іноземна й християнська етика — вибіркові");
const txt = R.issues.map((x) => x.text).join("\n");
for (const re of [/6-А: 31,5 год на тиждень без фізкультури — більше за граничні 31/, /8-А: природнича галузь — 7,5 год, менше за мінімум 8/, /9-А: інформатична галузь — 1 год, менше за мінімум 1,5/, /10: немає предмета «Захист України»/]) ok(re.test(txt), "знайдено: " + re.source);
ok(!R.issues.some((x) => /^(1|2-А|2-Б|3|4-А|4-Б|5-А|5-Б|7):/.test(x.text) && x.level === "error"), "1–5 і 7 класи без помилок");
ok(R.issues.every((x) => !x.src || CU.SOURCES[x.src] || x.src === "senior"), "кожне зауваження має джерело");
ok(R.issues[0].level === "error", "помилки першими");

// ---------- окремі правила ----------
const mk = (cls, rows) => {
  const q = M.newProject("тест"); q.classes = [{ id: "c1", name: cls }];
  q.subjects = []; q.load = [];
  rows.forEach(([name, hours, block], i) => { const sid = "s" + i; q.subjects.push({ id: sid, name }); q.load.push({ id: "l" + i, classes: ["c1"], subject: sid, teachers: [], hours, block: block || "" }); });
  return CU.checkClass(q, q.classes[0]);
};
const t9 = mk("9-В", [["Українська мова", 2.5], ["Українська література", 2], ["Іноземна мова", 3], ["Алгебра", 3], ["Геометрія", 2], ["Біологія", 2], ["Фізика", 3], ["Хімія", 2], ["Географія", 1.5], ["Історія", 2.5], ["Здоров'я, безпека та добробут", 1], ["Інформатика", 2], ["Трудове навчання", 1], ["Мистецтво", 1], ["Фізична культура", 2]]);
const t9t = t9.issues.map((x) => x.text).join("\n");
ok(/українська мова — 2,5 год, а в типовому навчальному плані 3/.test(t9t), "українська мова менше за типовий план");
ok(/фізкультура — 2 год, а має бути не менше 3/.test(t9t), "фізкультура менше 3");
ok(/«Підприємництво і фінансова грамотність»/.test(t9t) && /правознавства/.test(t9t), "обов'язкові курси 8–9 класів");
const t1 = mk("1-А", [["Українська мова", 3], ["Літературне читання", 3], ["Іноземна мова", 2], ["Математика", 4], ["Я досліджую світ", 4], ["Мистецтво", 2], ["Фізична культура", 3]]);
ok(/1-А: українська мова і література — 6 год, а в базовому навчальному плані 7/.test(t1.issues.map((x) => x.text).join("\n")), "1 клас: менше за інваріант");
const tb = mk("6-В", [["Німецька мова", 2, "Б"], ["Інформатика", 2, "Б"]]);
eq(tb.hours.get("Німецька мова") + tb.hours.get("Інформатика"), 2, "блок: години блоку діляться між предметами");
eq(CU.schoolYear(new Date(2026, 11, 23)), 2026, "навчальний рік у грудні");
eq(CU.schoolYear(new Date(2027, 6, 1)), 2027, "навчальний рік з липня");

if (failed) { console.error(`\nПомилок: ${failed}`); process.exit(1); }
console.log(`Звірено класів: ${R.classes.length}; зауважень: ${R.issues.filter((x) => x.level === "error").length} помилок, ${R.issues.filter((x) => x.level === "warn").length} попереджень`);
console.log("Усі перевірки звірки з типовою програмою пройдено.");
