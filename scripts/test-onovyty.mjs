// Тест правил сторінки «Що оновити» (admin/onovyty/onovyty.js). Запуск: node scripts/test-onovyty.mjs
// Перевіряє роки в назвах документів, строки за календарем, їдальню, числа в текстах, старі закони, кнопки, які виправляють самі,
// приховані пункти, список для колег і те, що на справжніх даних сайту правила працюють будь-якого дня року.
import { createRequire } from "node:module";
import { readFileSync, existsSync } from "node:fs";
const require = createRequire(import.meta.url), O = require("../admin/onovyty/onovyty.js");
let failed = 0;
const eq = (name, got, want) => { const a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) console.log("  так  " + name); else { failed++; console.log(`  НІ   ${name}\n       отримано ${a}\n       треба    ${b}`); } };
const ok = (name, v) => eq(name, !!v, true);
const docs = (...links) => ({ groups: [{ title: "Публічна інформація", links: links.map(([title, url]) => ({ title, url: url === undefined ? "f.pdf" : url })) }] });
const run = (D, today) => Object.fromEntries(O.check(D, { today }).map((x) => [x.id, x]));
const at = (D, today, id) => { const x = run(D, today)[id]; return x && [x.level, x.title, x.text]; };
const DAY = "2026-12-10"; // звичайний навчальний день

console.log("Роки в назвах");
eq("навчальний рік", O.years("План на 2025–2026 н. р."), [2025, 2026]);
eq("скорочений другий рік", O.years("План на 2025/26 н.р."), [2025, 2026]);
eq("дефіс і пробіли", O.years("за 2016 - 2017"), [2016, 2017]);
eq("один рік", O.years("Кошторис на 2026 рік"), [2026, 2026]);
eq("кілька років", O.years("Стратегія на 2022–2027 роки"), [2022, 2027]);
eq("без року", O.years("Статут"), null);
eq("номер — не рік", O.years("Наказ № 120261 від 5 травня"), null);

console.log("За який час документ потрібен");
const per = (k, d) => { const p = O.period(k, d); return [p.tail, p.soon]; };
eq("на навчальний рік, серпень — незабаром", per("sy", "2026-08-10"), ["на 2026–2027 н. р.", "2026-09-01"]);
eq("на навчальний рік, вересень — уже потрібно", per("sy", "2026-09-01"), ["на 2026–2027 н. р.", ""]);
eq("на навчальний рік, липень — ще минулий", per("sy", "2027-07-31"), ["на 2026–2027 н. р.", ""]);
eq("за минулий навчальний рік, травень", per("py", "2027-05-31"), ["за 2025–2026 н. р.", ""]);
eq("за минулий навчальний рік, червень", per("py", "2027-06-01"), ["за 2026–2027 н. р.", "2027-09-01"]);
eq("кошторис, листопад", per("cy", "2026-11-30"), ["на 2026 рік", ""]);
eq("кошторис, кінець грудня", per("cy", "2026-12-20"), ["на 2027 рік", "2027-03-01"]);
eq("кошторис, лютий", per("cy", "2027-02-28"), ["на 2027 рік", "2027-03-01"]);
eq("кошторис, березень", per("cy", "2027-03-01"), ["на 2027 рік", ""]);
eq("фінансовий звіт, січень", per("pcy", "2027-01-15"), ["за 2026 рік", "2027-03-01"]);
eq("фінансовий звіт, квітень", per("pcy", "2027-04-15"), ["за 2026 рік", ""]);

console.log("Документи");
eq("немає зовсім", at({ docs: docs() }, DAY, "doc:programa"), ["need", "Освітня програма на 2026–2027 н. р.", "На сайті немає."]);
eq("є назва без файла", at({ docs: docs(["Освітня програма на 2026–2027 н. р.", ""]) }, DAY, "doc:programa")[2], "Назва є, файла немає.");
eq("торішня без файла", at({ docs: docs(["Освітня програма закладу на 2025–2026 н. р.", ""]) }, DAY, "doc:programa")[2], "Є лише на 2025–2026 н. р., і то без файла.");
eq("старий файл і новіша назва", at({ docs: docs(["Моніторинг за 2016–2017 н. р."], ["Результати моніторингу за 2024–2025 н. р.", ""]) }, DAY, "doc:monitoring")[2], "Найновіший файл — за 2016–2017 н. р. За 2024–2025 н. р. — назва без файла.");
eq("є чинна", at({ docs: docs(["Освітня програма на 2026–2027 н. р."], ["Освітня програма на 2025–2026 н. р."]) }, DAY, "doc:programa")[0], "ok");
eq("файл без року", at({ docs: docs(["Навчальний план"]) }, DAY, "doc:plan")[2], "Є «Навчальний план», але без року в назві. Допишіть його, щоб було видно, що документ чинний.");
eq("у серпні — незабаром", (() => { const x = run({ docs: docs(["Освітня програма на 2026–2027 н. р."]) }, "2027-08-10")["doc:programa"]; return [x.level, x.title, x.text, x.when]; })(), ["soon", "Освітня програма на 2027–2028 н. р.", "Найновіший файл — на 2026–2027 н. р.", "до 1 вересня"]);
eq("кошторис на кілька років наперед підходить", at({ docs: docs(["Кошторис на 2026–2027 роки"]) }, DAY, "doc:koshtorys")[0], "ok");
eq("чинний статут без файла, є лише старий", at({ docs: docs(["Статут школи (скан)"], ["Статут (чинна редакція)", ""]) }, DAY, "doc:statut"), ["need", "Статут, чинна редакція", "Назва є, файла немає. Відкрити можна лише «Статут школи (скан)»."]);
eq("сторінка замість файла", at({ docs: docs(["Мова освітнього процесу", "#page-mova"]), pages: { items: [{ id: "mova", title: "Мова", text: "Українська" }] } }, DAY, "doc:mova")[0], "ok");
eq("посилання на сторінку, якої немає", at({ docs: docs(["Мова освітнього процесу", "#page-mova"]), pages: { items: [] } }, DAY, "doc:mova")[2], "Посилання веде на сторінку, якої немає або яка порожня.");
eq("звіт у статтях не рахується", at({ docs: { groups: [{ title: "Статті та звіти гуртків", links: [{ title: "Річний звіт гуртка за 2025–2026 н. р.", url: "a.doc" }] }] } }, DAY, "doc:zvit")[2], "На сайті немає.");
eq("інший річний документ", at({ docs: docs(["Річний план роботи на 2024–2025 н. р."], ["Річний план роботи на 2025–2026 н. р.", ""]) }, DAY, "list:річний план роботи"), ["add", "Річний план роботи на 2026–2027 н. р.", "Найновіший у списку — на 2025–2026, і то без файла."]);
eq("інший річний документ на цей рік", at({ docs: docs(["Річний план роботи на 2026–2027 н. р."]) }, DAY, "list:річний план роботи"), undefined);
eq("решта назв без файлів", at({ docs: docs(["Виписка", ""], ["Наказ", ""]) }, DAY, "doc-blank"), ["add", "2 інші документи без файлів", "«Публічна інформація» — 2. Завантажте файли або приберіть зайві назви."]);

console.log("Тексти сторінок");
const classes = { asOf: "2026-12-01", items: [{ name: "1", students: 30, teacher: "А" }, { name: "2", students: 31, teacher: "Б" }] };
const page = (id, text, links) => ({ items: [{ id, title: "Візитка", text, links }] });
eq("застаріле число учнів", at({ pages: page("vizytka", "У ліцеї 246 учнів."), classes }, DAY, "page:vizytka"), ["need", "«Візитка»: застарілі числа", "У тексті «246 учнів», а в розділі «Класи» — 61."]);
eq("число близьке до справжнього", at({ pages: page("vizytka", "У ліцеї 60 учнів."), classes }, DAY, "page:vizytka"), undefined);
eq("статті не перевіряються", at({ pages: page("stattia-1", "У школі 246 учнів."), classes }, DAY, "page:stattia-1"), undefined);
eq("готовий текст зі свіжими числами", O.facts(17, 461, [{ category: "Спеціаліст вищої категорії", rank: "Старший учитель" }, { category: "Спеціаліст" }]), "У ліцеї 17 класів, 461 учень. Педагогів — 2: вищої категорії — 1, спеціалістів без категорії — 1; старших учителів — 1.");
const old = { pages: page("n", "1. Закон про освіту\n2. Закон «Про попередження насильства»\n3. Порядок", [{ title: "Закон про освіту", url: "https://zakon.rada.gov.ua/laws/show/1060-12#Text" }, { title: "Закон «Про попередження насильства»", url: "https://zakon.rada.gov.ua/laws/show/2789-14#Text" }, { title: "Порядок", url: "https://zakon.rada.gov.ua/laws/show/z0099-04" }, { title: "Конвенція", url: "https://zakon.rada.gov.ua/laws/show/995_021" }]) };
const law = run(old, DAY)["law:n"];
eq("старі закони знайдено", [law.level, law.fix.label], ["need", "Виправити 2 з 3"]);
const fixed = law.fix.apply({ "pages.json": old.pages })["pages.json"].items[0];
eq("посилання виправлено", fixed.links.map((l) => l.url), ["https://zakon.rada.gov.ua/laws/show/2145-19#Text", "https://zakon.rada.gov.ua/laws/show/2229-19#Text", "https://zakon.rada.gov.ua/laws/show/z0099-04", "https://zakon.rada.gov.ua/laws/show/995_021"]);
eq("назву замінено і в тексті", [fixed.links[1].title, fixed.text.split("\n")[1]], ["Закон України «Про запобігання та протидію домашньому насильству»", "2. Закон України «Про запобігання та протидію домашньому насильству»"]);
eq("вихідні дані не змінено", old.pages.items[0].links[0].url, "https://zakon.rada.gov.ua/laws/show/1060-12#Text");
eq("після виправлення лишається те, чого програма не знає", (() => { const x = run({ pages: { items: [fixed] } }, DAY)["law:n"]; return [x.text, x.fix]; })(), ["Посилання ведуть на Порядок розгляду звернень про жорстоке поводження з дітьми 2004 року.", null]);
const vac = { docs: docs(["Вакантні посади", "#page-vakansii"]), pages: page("vakansii", "Вакансій немає") };
eq("вакансії — перевірити самим", (() => { const x = run(vac, DAY)["doc:vakansii"]; return [x.level, x.next]; })(), ["look", "2027-03-10"]);
eq("вакансій немає в документах", at({ docs: docs(), pages: vac.pages }, DAY, "doc:vakansii")[0], "need");

console.log("Територія обслуговування");
const ter = { docs: docs(["Територія обслуговування", "#admission"]), pages: { items: [{ id: "mova", title: "Мова", text: "Українська" }] }, streets: ["Шкільна", "Гірська"] };
const t = run(ter, DAY)["doc:terytoria"];
eq("посилання веде не туди", [t.level, t.fix.value], ["need", "Вулиці села Кушниця: Шкільна, Гірська."]);
const F = t.fix.apply({ "pages.json": ter.pages, "docs.json": ter.docs }, "Вулиці: Шкільна."), F2 = t.fix.apply(F, "Вулиці: Шкільна.");
eq("сторінку створено, посилання змінено", [F["pages.json"].items.map((p) => p.id), F["docs.json"].groups[0].links[0].url, F["pages.json"].items[1].text], [["mova", "terytoria"], "#page-terytoria", "Вулиці: Шкільна."]);
eq("повторний запис нічого не подвоює", F2, F);
eq("після цього — гаразд", at({ docs: F["docs.json"], pages: F["pages.json"], streets: ter.streets }, DAY, "doc:terytoria")[0], "ok");

console.log("Їдальня, класи, новини, оголошення");
const D5 = ["Понеділок", "Вівторок", "Середа", "Четвер", "П’ятниця"], day = (week, d) => ({ week, day: d, first: ["Борщ"] });
eq("меню на тиждень", at({ menu: { days: D5.map((d) => day("1", d)) } }, DAY, "menu"), ["ok", "Меню їдальні", "Заповнено весь тиждень."]);
eq("другий тиждень — лише середа", at({ menu: { days: [...D5.map((d) => day("1", d)), day("2", "Середа")] } }, DAY, "menu"), ["need", "Меню їдальні", "Заповнено не повністю. Тиждень 2: є лише середа."]);
eq("бракує одного дня", at({ menu: { days: D5.slice(1).map((d) => day("1", d)) } }, DAY, "menu")[2], "Заповнено не повністю. Меню: немає — понеділок.");
eq("день без страв — не день", at({ menu: { days: [...D5.slice(1).map((d) => day("1", d)), { week: "1", day: "Понеділок", first: [] }] } }, DAY, "menu")[0], "need");
eq("дані класів свіжі", at({ classes }, DAY, "classes")[0], "ok");
eq("дані класів за минулий рік", at({ classes }, "2027-09-05", "classes"), ["need", "Наповнюваність класів", "Дані — станом на 1 грудня 2026 року, ще за минулий навчальний рік."]);
eq("клас без керівника й кількості", at({ classes: { asOf: "2026-12-01", items: [{ name: "1", students: 0, teacher: "А" }, { name: "2", students: 5 }] } }, DAY, "classes-gaps")[2], "Без класного керівника — 2; без кількості учнів — 1.");
const schedule = { terms: [{ from: "2026-09-01", to: "2026-12-25" }, { from: "2027-01-18", to: "2027-06-04" }], holidays: [{ from: "2026-10-26", to: "2026-10-30" }] };
eq("періоди внесено", at({ schedule }, DAY, "terms")[0], "ok");
eq("серпень: ще минулий рік", at({ schedule }, "2027-08-20", "terms").slice(0, 2), ["soon", "Навчальні періоди, канікули й дзвінки на 2027–2028 н. р."]);
eq("вересень: ще минулий рік", at({ schedule }, "2027-09-02", "terms")[0], "need");
const news = (d) => ({ schedule, posts: { posts: [{ date: d + "T08:00:00Z" }] }, "posts-manual": { posts: [] } });
eq("новин давно немає", at(news("2026-11-10"), DAY, "news"), ["add", "Новини", "Останній допис — 10 листопада, 30 днів тому."]);
eq("під час канікул не нагадуємо", at(news("2026-11-20"), "2026-12-31", "news")[0], "ok");
const banner = { announcement: { items: [{ active: true, title: "Свято", until: "2026-12-06" }, { active: true, title: "Канікули", from: "2026-12-26", until: "2027-01-17" }, { active: true, title: "Набір", from: "2026-09-01", until: "" }] } };
const b = run(banner, DAY);
eq("завершене оголошення прибирається", b.banner.fix.apply({ "announcement.json": banner.announcement })["announcement.json"].items.map((x) => x.title), ["Канікули", "Набір"]);
eq("оголошення без кінцевої дати", [b["banner:open"].level, b["banner:open"].next], ["look", "2027-01-09"]);
const cards = { achievements: { items: [{ title: "Приклад", sample: true }, { title: "Справжнє", student: "Х" }] } }, s = run(cards, DAY)["sample:achievements"];
eq("картка-приклад", [s.level, s.fix.apply({ "achievements.json": cards.achievements })["achievements.json"].items.length], ["need", 1]);
eq("гуртки без керівника", at({ clubs: { items: [{ title: "Квант", teacher: "", sessions: [] }, { title: "Хор", teacher: "А", sessions: [{}] }, { title: "Схований", show: false }] } }, DAY, "clubs")[2], "Без керівника чи розкладу занять: 1 з 2 — Квант.");

console.log("Календар");
eq("атестація в листопаді", at({ docs: docs() }, "2026-11-15", "cal:atest")[0], "look");
eq("атестацію вже оприлюднено", at({ docs: docs(["Атестація у 2026–2027 н. р."]) }, "2026-11-15", "cal:atest"), undefined);
eq("у вересні про атестацію рано", at({ docs: docs() }, "2026-09-15", "cal:atest"), undefined);
eq("перший клас — навесні", at({}, "2027-03-15", "cal:klas1")[1], "Прийом заяв до 1 класу");

console.log("Приховані пункти");
const list = O.check({ docs: docs() }, { today: DAY }), hide = (S) => { const p = O.split(list, S, DAY); return [p.hidden.map((x) => x.id), O.count(p.shown)]; }, all = O.count(list);
let S = O.remember(null, "doc:statut", "2027-01-10", { today: DAY, by: "a" });
eq("відкладено до дати", [S, hide(S)], [{ items: { "doc:statut": { until: "2027-01-10", d: DAY, by: "a" } } }, [["doc:statut"], all - 1]]);
eq("дата настала — знову в списку", O.split(list, S, "2027-01-10").hidden.length, 0);
S = O.remember(S, "doc:hurtozhytok", "", { today: DAY, by: "b" });
eq("не стосується — без строку", O.split(list, S, "2030-01-01").hidden.map((x) => x.id), ["doc:hurtozhytok"]);
eq("повернути", Object.keys(O.remember(S, "doc:statut", null, { today: DAY }).items), ["doc:hurtozhytok"]);
eq("старі записи прибираються", Object.keys(O.remember(S, "doc:mova", "2027-06-01", { today: "2027-03-01", by: "a" }).items), ["doc:hurtozhytok", "doc:mova"]);
eq("те, що гаразд, не ховається", O.split(O.check({ docs: docs(["Статут"]) }, { today: DAY }), { items: { "doc:statut": { until: "" } } }, DAY).hidden.length, 0);

console.log("Список для колег");
eq("за тими, хто готує", O.asText([{ id: "doc:a", level: "need", place: "docs", who: "buh", title: "Кошторис на 2027 рік", text: "…", when: "щойно затвердять" }, { id: "menu", level: "need", place: "menu", who: "adm", title: "Меню", text: "Немає середи." }, { id: "x", level: "add", place: "docs", title: "Зайве", text: "" }], DAY),
  "Що потрібно для сайту ліцею (станом на 10 грудня 2026 року)\n\nБухгалтер:\n1. Кошторис на 2027 рік (щойно затвердять)\n\nАдміністратор сайту:\n1. Меню. Немає середи.\n\nДокументи надішліть файлами PDF або Word.");

console.log("Справжні дані сайту, кожен день двох років");
const root = new URL("../", import.meta.url), D = {}, config = readFileSync(new URL("admin/config.yml", root), "utf8");
for (const f of O.FILES) if (existsSync(new URL(f, root))) D[f.replace(/\.json$/, "")] = JSON.parse(readFileSync(new URL(f, root), "utf8"));
eq("усі файли на місці", O.FILES.filter((f) => !D[f.replace(/\.json$/, "")]), []);
const bad = new Set();
for (let d = "2026-08-01"; d < "2028-08-01"; d = O.addDays(d, 1)) {
  const l = O.check(D, { today: d });
  if (new Set(l.map((x) => x.id)).size !== l.length) bad.add("однакові id");
  for (const x of l) {
    if (!O.LEVELS[x.level] || !O.PLACES[x.place] || (x.who && !O.WHO[x.who])) bad.add(d + " " + x.id);
    if (!x.title || !x.text || /undefined|null|NaN|\[object/.test(x.title + x.text + (x.when || "") + (x.copy || ""))) bad.add(`${d} ${x.id}: ${x.title} ${x.text}`);
    if (x.next && !(x.next > d)) bad.add(`${d} ${x.id}: next ${x.next}`);
  }
}
eq("немає порожніх чи зіпсованих текстів", [...bad].slice(0, 5), []);
for (const x of O.check(D, { today: DAY }).filter((y) => y.fix)) {
  const F0 = Object.fromEntries(x.fix.files.map((f) => [f, D[f.replace(/\.json$/, "")]])), before = JSON.stringify(F0), out = x.fix.apply(F0, x.fix.value), D2 = Object.assign({}, D);
  for (const f of x.fix.files) D2[f.replace(/\.json$/, "")] = out[f];
  const after = O.check(D2, { today: DAY }).find((y) => y.id === x.id);
  ok(`«${x.title}»: кнопка виправляє і не псує вихідних даних`, JSON.stringify(F0) === before && (!after || after.level === "ok" || !after.fix));
}
// посилання «Відкрити» ведуть у розділи, які справді є в адмін-панелі
const lost = Object.values(O.PLACES).filter(([, p]) => { const [c, , f] = p.split("/"), m = new RegExp(`^  - name: ${c}\\n([\\s\\S]*?)(?=^  - name: |(?![\\s\\S]))`, "m").exec(config); return !m || (f && !new RegExp(`^      - name: ${f}$`, "m").test(m[1])); });
eq("розділи адмін-панелі існують", lost, []);

console.log(failed ? `\nНЕ ПРОЙДЕНО: ${failed}` : "\nУсе пройдено");
process.exit(failed ? 1 : 0);
