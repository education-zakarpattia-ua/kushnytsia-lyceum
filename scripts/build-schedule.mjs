// Збирає schedule.json (його читає сайт і scripts/make-calendars.mjs) з data/rozklad.json,
// який редагується в адмін-панелі («Розклад уроків»).
// Запуск: node scripts/build-schedule.mjs && node scripts/make-calendars.mjs
//
// data/rozklad.json:
//   classes:  [{ class: "7" або "5-А", mon|tue|wed|thu|fri: [{ subject, subject2, teacher: [ПІБ…], teacher2: [ПІБ…], room: [кабінет…], room2: [кабінет…] }] }]
//             порядок уроків у дні = номер уроку; урок без предмета = вікно;
//             subject2 — предмет на другому тижні, якщо уроки чергуються щотижня; teacher2 і room2 — його вчитель і кабінет, якщо інші;
//             кілька вчителів в уроці — заняття за групами (кожен веде свою групу); кабінети груп — у room
//             в тому ж порядку, що й вчителі (список кабінетів — data/rooms.json, scripts/rooms-list.mjs).
//             предмет, що починається з «—», означає «уроку немає» (для чергування).
//   bells:    [{ from: "08:00", to: "08:45" }]   дзвінки, по порядку уроків
//   terms:    [{ from: "2026-09-01", to: "2026-12-25" }]   навчальні періоди (для календарів)
//   holidays: [{ name, from, to }]   канікули й вихідні
//   firstVariant: 1 або 2 — з якого тижня починається перший навчальний тиждень
//   bellsShort: [{ from, to }]   дзвінки скорочених уроків; shortDays: [{ date }] — дні зі скороченими уроками (без приміток і минулих днів)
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
// вчителі уроку: список ПІБ (у старих даних — один рядок)
const names = (x) => [...new Set((Array.isArray(x) ? x : [x]).map(str).filter(Boolean))];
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
      // кабінети — список (за групами — кілька, у порядку вчителів); на сайті й у календарях — рядок через кому
      const rooms = (x) => (Array.isArray(x) ? x : [x]).map(str).filter(Boolean).join(", ");
      const t = names(l.teacher), r = rooms(l.room);
      // t2 — хто веде предмет другого тижня, якщо не ті самі вчителі (лише для уроків, що чергуються)
      const t2 = s.includes(" / ") ? names(l.teacher2) : [];
      // r2 — кабінет предмета другого тижня, якщо інший (напр. фізкультура в спортзалі)
      const r2 = s.includes(" / ") ? rooms(l.room2) : "";
      return { s, ...(t.length && { t }), ...(t2.length && t2.join() !== t.join() && { t2 }), ...(r && { r }), ...(r2 && r2 !== r && { r2 }) };
    });
    while (lessons.length && !lessons[lessons.length - 1]) lessons.pop();
    if (lessons.length) days[String(di + 1)] = lessons;
  });
  classes.push({ id, name, grade: p.grade, letter, days });
}
classes.sort((a, b) => a.grade - b.grade || a.letter.localeCompare(b.letter, "uk"));
classes.forEach((c) => { delete c.grade; delete c.letter; });

const bellList = (list) => (list || []).map((b) => [str(b.from), str(b.to)]).filter((b) => /^\d{1,2}:\d{2}$/.test(b[0]) && /^\d{1,2}:\d{2}$/.test(b[1]))
  .map((b) => b.map((t) => t.padStart(5, "0")));
const bells = bellList(src.bells);
// скорочені уроки: якщо дзвінків для них не задано — уроки по 35 хв з тими самими перервами
const hm = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; }, fmt = (x) => `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`;
let bellsShort = bellList(src.bellsShort);
if (!bellsShort.length && bells.length) {
  let t = hm(bells[0][0]);
  bellsShort = bells.map((b, i) => { const r = [fmt(t), fmt(t + 35)]; if (i + 1 < bells.length) t += 35 + hm(bells[i + 1][0]) - hm(b[1]); return r; });
}
const maxLessons = Math.max(0, ...classes.flatMap((c) => Object.values(c.days).map((d) => d.length)));
if (maxLessons > bells.length) problems.push(`у розкладі є ${maxLessons}-й урок, а дзвінків задано лише ${bells.length}`);
const date = (x) => str(x).slice(0, 10);

// вчителі, що є в розкладі: для вигляду «За вчителем» і календарів calendar/vchytel-<id>.ics
const TR = { а: "a", б: "b", в: "v", г: "h", ґ: "g", д: "d", е: "e", є: "ie", ж: "zh", з: "z", и: "y", і: "i", ї: "i", й: "i", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r", с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts", ч: "ch", ш: "sh", щ: "shch", ь: "", ю: "iu", я: "ia", "'": "", "’": "", "ʼ": "" };
const lat = (w) => [...w.toLowerCase()].map((ch) => (ch in TR ? TR[ch] : /[a-z0-9]/.test(ch) ? ch : "")).join("");
const tNames = [...new Set(classes.flatMap((c) => Object.values(c.days).flat().filter(Boolean).flatMap((l) => [...(l.t || []), ...(l.t2 || [])])))]
  .sort((a, b) => a.localeCompare(b, "uk"));
const usedIds = new Set();
const teachers = tNames.map((name) => {
  const [sur = "", ...rest] = name.split(/\s+/);
  let id = [lat(sur), rest.map((x) => lat(x).charAt(0)).join("")].filter(Boolean).join("-") || "vchytel";
  for (let k = 2; usedIds.has(id); k++) id = id.replace(/-\d+$/, "") + "-" + k;
  usedIds.add(id);
  return { id, name };
});

const out = {
  sample: false,
  updated: new Date().toISOString().slice(0, 10),
  days: DAYS,
  bells,
  terms: (src.terms || []).map((t) => ({ from: date(t.from), to: date(t.to) })).filter((t) => t.from && t.to),
  holidays: (src.holidays || []).map((h) => ({ from: date(h.from), to: date(h.to || h.from), ...(str(h.name) && { name: str(h.name) }) })).filter((h) => h.from),
  firstVariant: Number(src.firstVariant) === 2 ? 2 : 1,
  bellsShort,
  // лише дати й лише від сьогодні: у відкритому файлі не лишаються ні примітки, ні минулі дні
  shortDays: (src.shortDays || []).map((x) => ({ date: date(x.date) })).filter((x) => /^\d{4}-\d{2}-\d{2}$/.test(x.date) && x.date >= new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Kyiv" }))
    .sort((a, b) => a.date.localeCompare(b.date)).filter((x, i, a) => !i || a[i - 1].date !== x.date),
  calendars: true,
  classes,
  teachers,
};
await writeFile(path.join(root, "schedule.json"), JSON.stringify(out, null, 1) + "\n");
console.log(`Класів: ${classes.length}: ${classes.map((c) => c.name).join(", ")}`);
console.log(`Вчителів у розкладі: ${teachers.length}`);
if (problems.length) { console.log("Увага:\n  " + problems.join("\n  ")); }
