// Збирає schedule.json (його читає сайт і scripts/make-calendars.mjs) з data/rozklad.json,
// який редагується в адмін-панелі («Розклад уроків»).
// Запуск: node scripts/build-schedule.mjs && node scripts/make-calendars.mjs
//
// data/rozklad.json:
//   classes:  [{ class: "7" або "5-А", mon|tue|wed|thu|fri: [{ subject, subject2, teacher, room }] }]
//             порядок уроків у дні = номер уроку; урок без предмета = вікно;
//             subject2 — предмет на другому тижні, якщо уроки чергуються щотижня;
//             предмет, що починається з «—», означає «уроку немає» (для чергування).
//   bells:    [{ from: "08:00", to: "08:45" }]   дзвінки, по порядку уроків
//   terms:    [{ from: "2026-09-01", to: "2026-12-25" }]   навчальні періоди (для календарів)
//   holidays: [{ name, from, to }]   канікули й вихідні
//   firstVariant: 1 або 2 — з якого тижня починається перший навчальний тиждень
//
// Якщо в паралелі один клас, він називається номером: «7» (адреса розкладу #rozklad-7, календар calendar/7.ics);
// якщо кілька — «7-А», «7-Б» (#rozklad-7a, calendar/7a.ics).

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const src = JSON.parse(await readFile(path.join(root, "data", "rozklad.json"), "utf8"));

const DAYS = ["Понеділок", "Вівторок", "Середа", "Четвер", "П'ятниця"];
const KEYS = ["mon", "tue", "wed", "thu", "fri"];
const LAT = { "А": "a", "Б": "b", "В": "v", "Г": "g", "Д": "d", "Е": "e", "Є": "ye" };
const str = (x) => String(x ?? "").trim();
const isNone = (s) => /^[—–-]/.test(s);
const problems = [];

// класи: номер паралелі й літера
const parsed = [];
for (const c of src.classes || []) {
  const raw = str(c.class);
  const m = /^(\d{1,2})\s*[-–]?\s*([А-ЯҐЄІЇа-яґєії]?)$/.exec(raw);
  if (!m) { problems.push(`клас «${raw}»: незрозуміла назва (пишіть 7 або 7-А)`); continue; }
  parsed.push({ grade: Number(m[1]), letter: m[2].toUpperCase(), c });
}
const perGrade = {};
parsed.forEach((p) => { perGrade[p.grade] = (perGrade[p.grade] || 0) + 1; });
const seen = new Set();
const classes = [];
for (const p of parsed) {
  const single = perGrade[p.grade] === 1;
  const letter = p.letter || "А";
  const name = single ? String(p.grade) : `${p.grade}-${letter}`;
  const id = single ? String(p.grade) : p.grade + (LAT[letter] || letter.toLowerCase());
  if (seen.has(id)) { problems.push(`клас ${name} записано двічі — використано перший`); continue; }
  seen.add(id);
  const days = {};
  KEYS.forEach((k, di) => {
    const lessons = (p.c[k] || []).map((l) => {
      if (!l) return null;
      const a = str(l.subject), b = str(l.subject2);
      let s;
      if (b && b !== a) s = `${a && !isNone(a) ? a : "—"} / ${isNone(b) ? "—" : b}`;
      else if (a && !isNone(a)) s = a;
      else return null; // вікно
      if (s === "— / —") return null;
      const t = str(l.teacher), r = str(l.room);
      return { s, ...(t && { t }), ...(r && { r }) };
    });
    while (lessons.length && !lessons[lessons.length - 1]) lessons.pop();
    if (lessons.length) days[String(di + 1)] = lessons;
  });
  classes.push({ id, name, grade: p.grade, letter, days });
}
classes.sort((a, b) => a.grade - b.grade || a.letter.localeCompare(b.letter, "uk"));
classes.forEach((c) => { delete c.grade; delete c.letter; });

const bells = (src.bells || []).map((b) => [str(b.from), str(b.to)]).filter((b) => /^\d{1,2}:\d{2}$/.test(b[0]) && /^\d{1,2}:\d{2}$/.test(b[1]))
  .map((b) => b.map((t) => t.padStart(5, "0")));
const maxLessons = Math.max(0, ...classes.flatMap((c) => Object.values(c.days).map((d) => d.length)));
if (maxLessons > bells.length) problems.push(`у розкладі є ${maxLessons}-й урок, а дзвінків задано лише ${bells.length}`);
const date = (x) => str(x).slice(0, 10);

const out = {
  sample: false,
  updated: new Date().toISOString().slice(0, 10),
  days: DAYS,
  bells,
  terms: (src.terms || []).map((t) => ({ from: date(t.from), to: date(t.to) })).filter((t) => t.from && t.to),
  holidays: (src.holidays || []).map((h) => ({ from: date(h.from), to: date(h.to || h.from), ...(str(h.name) && { name: str(h.name) }) })).filter((h) => h.from),
  firstVariant: Number(src.firstVariant) === 2 ? 2 : 1,
  calendars: true,
  classes,
};
await writeFile(path.join(root, "schedule.json"), JSON.stringify(out, null, 1) + "\n");
console.log(`Класів: ${classes.length}: ${classes.map((c) => c.name).join(", ")}`);
if (problems.length) { console.log("Увага:\n  " + problems.join("\n  ")); }
