// Перевірка гуртків і ГПД (admin/planner/clubs.js) на справжньому розкладі сайту.
// Запуск: node scripts/test-clubs.mjs
import { readFileSync } from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const K = require(path.join(root, "admin/planner/clubs.js"));
const Z = require(path.join(root, "admin/zaminy/zaminy.js"));
const json = (f) => JSON.parse(readFileSync(path.join(root, f), "utf8"));
const T = json("schedule.json"), RZ = json("data/rozklad.json"), SITE = json("clubs.json");

let failed = 0;
const ok = (cond, msg) => { if (!cond) { failed++; console.error("✗ " + msg); } };
const eq = (a, b, msg) => ok(JSON.stringify(a) === JSON.stringify(b), `${msg}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);

// ---------- розбір «для кого» і часу ----------
eq([...K.gradesOf("5–9")], [5, 6, 7, 8, 9], "5–9");
eq([...K.gradesOf("1-4, 6")], [1, 2, 3, 4, 6], "1-4, 6");
eq([...K.gradesOf("10 - 11 класи")], [10, 11], "10 - 11 класи");
eq(K.gradesOf("усі"), null, "усі");
eq(K.gradesOf(""), null, "порожньо");
eq([K.toMin("08:05"), K.toMin("8.30"), K.toMin("25:00"), K.toMin("")], [485, 510, null, null], "час");
eq(K.normCls("2 а"), K.normCls("2-А"), "назва класу");

// ---------- нормалізація ----------
const n = K.normalize({ items: [{ title: " Гурток ", sessions: [{ day: "3", from: "15:00" }, { day: 9, from: "10:00" }, { day: 1, from: "14:00", to: "13:00" }], minutes: 60 }], gpd: [{ classes: ["1"], days: [] }] });
eq(n.items[0].sessions, [{ day: 1, from: "14:00", to: "15:00", place: "" }, { day: 3, from: "15:00", to: "16:00", place: "" }], "заняття: день 9 відкинуто, кінець за тривалістю");
eq([n.inSchedule, n.gpd[0].name, n.gpd[0].days, n.gpd[0].to, n.gpd[0].from], [true, "ГПД (1)", [1, 2, 3, 4, 5], "16:00", ""], "ГПД за замовчуванням");
eq(K.normalize({ inSchedule: false }).inSchedule, false, "блок вимкнено");

// ---------- розклад уроків: schedule.json і data/rozklad.json дають ту саму зайнятість ----------
const b1 = K.busyOf(T), b2 = K.busyOf(K.fromRozklad(RZ));
const dump = (b) => JSON.stringify([...b.cls.entries()].map(([k, v]) => [k, v.map((d) => d.map((x) => [x.from, x.to, x.n]))]).sort());
ok(dump(b1) === dump(b2), "зайнятість класів за schedule.json і data/rozklad.json однакова");
ok(b1.tch.size > 20, "вчителів у зайнятості: " + b1.tch.size);
const end1 = K.lastEnd(b1, "1", 1);
ok(end1 && end1 > 600 && end1 < 900, "1 клас у понеділок закінчує о " + (end1 && K.toHm(end1)));

// ---------- автоматична розстановка ----------
const src = K.normalize(SITE);
src.items[0].teacher = "Райда Михайло Михайлович"; src.items[0].grades = "5–11"; src.items[0].perWeek = 2;
src.items[2].teacher = "Будул Мар'яна Іванівна"; src.items[2].grades = "1–4"; src.items[2].perWeek = 2; src.items[2].place = "актова зала";
src.gpd = [{ classes: ["1", "2-А", "2-Б"], teacher: "Павлович Марія Дмитрівна", to: "16:00", place: "кабінет 3" }];
const before = JSON.stringify(src);
const r = K.place(src, T);
ok(JSON.stringify(src) === before, "розстановка не змінює вхідні дані");
ok(r.failed.length === 0, "усім гурткам вистачило часу: " + JSON.stringify(r.failed));
eq(r.data.items.map((c) => c.sessions.length), r.data.items.map((c) => K.needOf(c)), "розставлено стільки занять, скільки потрібно");
const errs = K.check(r.data, T).filter((x) => x.level !== "info");
ok(errs.length === 0, "після розстановки немає накладок: " + errs.map((x) => x.text).join(" | "));
const days0 = r.data.items[0].sessions.map((s) => s.day);
ok(days0.length === 2 && Math.abs(days0[0] - days0[1]) > 1, "2 заняття — не підряд: " + days0);
// гуртки без керівника розходяться по днях
const solo = r.data.items.filter((c) => !c.teacher).map((c) => c.sessions[0].day);
ok(new Set(solo).size >= 2 && solo.every((d) => solo.filter((x) => x === d).length <= 2), "гуртки без керівника не скупчуються в один день: " + solo);
// заняття після уроків учасників і не під час уроків керівника
for (const c of r.data.items) for (const s of c.sessions) {
  const g = K.gradesOf(c.grades);
  for (const cl of T.classes) if (!g || g.has(K.gradeOfClass(cl.name))) {
    const e = K.lastEnd(b1, cl.name, s.day);
    ok(e == null || e <= K.toMin(s.from), `«${c.title}» ${K.DAYS[s.day - 1]} ${s.from}: у ${cl.name} уроки до ${e && K.toHm(e)}`);
  }
}
// уже вказаний час не змінюється
const fixed = K.normalize(src); fixed.items[1].sessions = [{ day: 2, from: "15:00", to: "15:45" }]; fixed.items[1].perWeek = 1;
eq(K.place(fixed, T).data.items[1].sessions, [{ day: 2, from: "15:00", to: "15:45", place: "" }], "вказаний час лишається");

// ---------- перевірка накладок ----------
const bad = K.normalize(src);
// керівник веде урок: Райда — четвер 1-й урок 5-А (08:00–08:45)
bad.items[0].sessions = [{ day: 4, from: "08:00", to: "08:45" }];
// той самий керівник — два гуртки одночасно; те саме приміщення
bad.items[1].teacher = "Райда Михайло Михайлович"; bad.items[1].sessions = [{ day: 2, from: "15:00", to: "15:45" }];
bad.items[3].sessions = [{ day: 2, from: "15:30", to: "16:15" }]; bad.items[3].teacher = "Райда Михайло Михайлович";
bad.items[4].sessions = [{ day: 5, from: "15:00", to: "15:45", place: "актова зала" }];
bad.items[2].sessions = [{ day: 5, from: "15:30", to: "16:15" }];
// ГПД з 11:00 — у класів ще уроки, вихователька веде урок
bad.gpd[0].from = "11:00";
const iss = K.check(bad, T), text = iss.map((x) => x.text).join("\n");
ok(/Патріотично-військовий.*Райда М\. М\. у цей час веде 1-й урок у 5-А/.test(text), "урок керівника");
ok(/у 5-А, 5-Б.*ще уроки/.test(text), "учні ще на уроках");
ok(/Райда М\. М\.: «Козацько-лицарський» і «Чирлідинг і дизайн» одночасно/.test(text), "керівник у двох гуртках одночасно");
ok(/актова зала: «Вокал і фольклор» і «Християнська етика» одночасно|актова зала: «Християнська етика» і «Вокал і фольклор» одночасно/.test(text), "те саме приміщення");
ok(/ГПД \(1, 2-А, 2-Б\) з 11:00, а в 1, 2-А, 2-Б/.test(text), "ГПД раніше за кінець уроків");
ok(/ГПД \(1, 2-А, 2-Б\) \(.*\): Павлович М\. Д\. у цей час веде/.test(text), "вихователька ГПД веде урок");
ok(iss[0].level === "error", "помилки першими");
ok(K.check({ items: [{ title: "X", perWeek: 2 }] }, T).some((x) => /розставлено 0 з 2/.test(x.text)), "нерозставлені заняття");

// ---------- перегляд за класом і вчителем ----------
const w2a = K.week(r.data, T, { cls: "2-А" });
ok(w2a.slice(1).every((d) => d.some((a) => a.kind === "gpd")), "2-А: ГПД щодня");
ok(!w2a.flat().some((a) => a.title === src.items[0].title), "2-А: гуртка для 5–11 немає");
ok(K.week(r.data, T, { teacher: "Райда Михайло Михайлович" }).flat().every((a) => a.teacher === "Райда Михайло Михайлович"), "вигляд вчителя");
eq(K.sessionsText([{ day: 2, from: "14:30", to: "15:15" }, { day: 4, from: "14:30", to: "15:15" }]), "вівторок, четвер · 14:30–15:15", "текст занять");
eq(K.sessionsText([{ day: 1, from: "14:30", to: "15:15" }, { day: 3, from: "15:00", to: "15:45" }], true), "Пн 14:30–15:15, Ср 15:00–15:45", "текст занять (різний час)");

// ---------- запис у clubs.json ----------
const site = K.toSite(SITE, Object.assign({}, r.data, { items: r.data.items.concat([{ title: "Шахи", teacher: "Х", sessions: [{ day: 5, from: "15:00", to: "15:45" }] }]) }));
eq(site.items.length, SITE.items.length + 1, "новий гурток додано в кінець");
eq([site.items[0].short, site.items[0].area, site.items[0].photo, site.items[0].show], [SITE.items[0].short, SITE.items[0].area, SITE.items[0].photo, SITE.items[0].show], "поля сайту лишаються");
eq(site.items[0].sessions, r.data.items[0].sessions.map((s) => ({ day: s.day, from: s.from, to: s.to, place: s.place })), "заняття записано");
eq([site.inSchedule, site.gpd.length, site.gpd[0].classes], [true, 1, ["1", "2-А", "2-Б"]], "ГПД і показ у розкладі");
const keep = K.toSite(SITE, { items: [] });
eq(keep.items.length, SITE.items.length, "гуртки, яких немає в планувальнику, лишаються на сайті");
eq(K.normalize(site).items.map((c) => c.sessions.length), r.data.items.map((c) => c.sessions.length).concat([1]), "clubs.json читається назад");

// ---------- журнал замін: хто веде ГПД, того не пропонуємо на заміну ----------
const acts = K.activities(K.normalize({ gpd: [{ classes: ["2-А"], teacher: "Павлович Марія Дмитрівна", to: "16:00" }] }), b1);
const ctx = Z.prepare(T, json("staff.json"), json("classes.json"), { acts });
const wed = "2027-01-20", start = K.lastEnd(b1, "2-А", 3);
const nAfter = T.bells.findIndex((b) => K.toMin(b[0]) >= start) + 1;
ok(nAfter > 0 && !!Z.clubAt(ctx, "Павлович Марія Дмитрівна", wed, nAfter), `ГПД з ${K.toHm(start)}: зайнята на ${nAfter}-му уроці`);
ok(!Z.clubAt(ctx, "Павлович Марія Дмитрівна", wed, 1), "на 1-му уроці ГПД ще немає");
ok(!Z.freeAt(ctx, Z.empty(), wed, nAfter).some((f) => f.t === "Павлович Марія Дмитрівна"), "у «Хто вільний» її немає під час ГПД");

if (failed) { console.error(`\nПомилок: ${failed}`); process.exit(1); }
console.log(`Розставлено занять: ${r.placed.length} (${r.data.items.length} гуртків), ГПД щодня з ${K.toHm(K.gpdStart(r.data.gpd[0], b1, 1))} до 16:00`);
console.log("Усі перевірки гуртків і ГПД пройдено.");
