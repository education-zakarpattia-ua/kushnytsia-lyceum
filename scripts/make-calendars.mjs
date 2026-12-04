// Створює файли календарів calendar/<клас>.ics з schedule.json.
// Календар можна підписати в Google Календарі та Apple Календарі: при зміні розкладу він оновиться сам.
// Запуск: node scripts/make-calendars.mjs

import { readFile, writeFile, mkdir, rm } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const data = JSON.parse(await readFile(path.join(root, "schedule.json"), "utf8"));
const outDir = path.join(root, "calendar");
await rm(outDir, { recursive: true, force: true });
if (data.sample) { console.log("Розклад позначено як зразок, календарі не створюються."); process.exit(0); }
await mkdir(outDir, { recursive: true });

const TZ = "Europe/Kyiv";
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}`;
const parse = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const hm = (s) => s.replace(":", "") + "00";
const esc = (t) => String(t).replace(/\\/g, "\\\\").replace(/;/g, "\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

// рядок iCalendar не довший за 75 байтів
function fold(line) {
  const enc = new TextEncoder(), dec = new TextDecoder();
  const bytes = enc.encode(line);
  if (bytes.length <= 75) return line;
  const parts = []; let i = 0, limit = 75;
  while (i < bytes.length) {
    let end = Math.min(i + limit, bytes.length);
    while (end < bytes.length && (bytes[end] & 0xc0) === 0x80) end--; // не різати символ навпіл
    parts.push(dec.decode(bytes.slice(i, end)));
    i = end; limit = 74;
  }
  return parts.join("\r\n ");
}

const holidayDays = new Set();
for (const h of data.holidays || []) {
  const from = parse(h.from), to = parse(h.to || h.from);
  for (let d = from; d <= to; d = new Date(d.getTime() + 86400000)) holidayDays.add(ymd(d));
}

const VTZ = [
  "BEGIN:VTIMEZONE", `TZID:${TZ}`,
  "BEGIN:STANDARD", "DTSTART:19701025T040000", "TZOFFSETFROM:+0300", "TZOFFSETTO:+0200", "RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU", "TZNAME:EET", "END:STANDARD",
  "BEGIN:DAYLIGHT", "DTSTART:19700329T030000", "TZOFFSETFROM:+0200", "TZOFFSETTO:+0300", "RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU", "TZNAME:EEST", "END:DAYLIGHT",
  "END:VTIMEZONE",
];
// ---- тижні за варіантами: «Предмет 1 / Предмет 2» чергуються щотижня, тижні канікул не рахуються
const DAY = 86400000;
const inTerm = (d) => (data.terms || []).some((t) => d >= parse(t.from) && d <= parse(t.to));
const isSchoolDay = (d) => { const w = d.getUTCDay(); return w >= 1 && w <= 5 && inTerm(d) && !holidayDays.has(ymd(d)); };
const mondayOf = (d) => new Date(d.getTime() - ((d.getUTCDay() + 6) % 7) * DAY);
const isSchoolWeek = (mon) => [0, 1, 2, 3, 4].some((i) => isSchoolDay(new Date(mon.getTime() + i * DAY)));
const weekVariant = new Map(); // понеділок → варіант
if ((data.terms || []).length) {
  const start = mondayOf(parse(data.terms[0].from)), end = parse(data.terms[data.terms.length - 1].to);
  let n = data.firstVariant === 2 ? 1 : 0;
  for (let m = start; m <= end; m = new Date(m.getTime() + 7 * DAY)) if (isSchoolWeek(m)) { weekVariant.set(ymd(m), (n % 2) + 1); n++; }
}
const variantsOf = (s) => { const p = String(s).split(" / "); return p.length === 2 ? p.map((x) => x.trim()) : null; };

const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
const BYDAY = ["", "MO", "TU", "WE", "TH", "FR"];
let files = 0;

// хто веде урок у тиждень варіанта v (t2 — вчитель предмета другого тижня, якщо інший)
const teacherOf = (l, v) => (v === 2 && l.t2 ? l.t2 : l.t) || "";

// Один календар. slots — уроки { cls, day, i, l }; who — ПІБ вчителя (календар вчителя) або null (календар класу).
async function writeCalendar(file, title, uidPrefix, slots, who) {
  const L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Кушницький ліцей//Розклад уроків//UK", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    `X-WR-CALNAME:${esc(title)}`, `X-WR-TIMEZONE:${TZ}`, "REFRESH-INTERVAL;VALUE=DURATION:PT12H", "X-PUBLISHED-TTL:PT12H", ...VTZ];
  const summary = (i, subj, cls) => `${i + 1}. ${subj}` + (who ? ` · ${cls.name}` : "");
  const extra = (l, v, cls) => {
    const out = [];
    if (l.r) out.push(`LOCATION:${esc("Кабінет " + l.r)}`);
    const t = teacherOf(l, v);
    if (!who && t) out.push(`DESCRIPTION:${esc(t)}`);
    if (who) out.push(`DESCRIPTION:${esc("Клас " + cls.name)}`);
    return out;
  };
  (data.terms || []).forEach((term, ti) => {
    const from = parse(term.from), to = parse(term.to);
    for (const { cls, day, i, l } of slots) {
      const bell = data.bells[i];
      if (!l || !bell) continue;
      // перша дата періоду з потрібним днем тижня
      let first = new Date(from);
      while (first.getUTCDay() !== day) first = new Date(first.getTime() + DAY);
      if (first > to) continue;
      const uid = `${uidPrefix}-${cls.id}-t${ti}-d${day}-l${i + 1}`;
      const vs = variantsOf(l.s);
      if (vs || (who && l.t2 && l.t2 !== l.t)) {
        // урок за варіантами: окрема подія на кожну дату з предметом (і вчителем) свого тижня
        for (let d = new Date(first); d <= to; d = new Date(d.getTime() + 7 * DAY)) {
          if (!isSchoolDay(d)) continue;
          const v = weekVariant.get(ymd(mondayOf(d))) || 1;
          const subj = vs ? vs[v - 1] : l.s;
          if (!subj || subj === "—") continue;
          if (who && teacherOf(l, v) !== who) continue;
          L.push("BEGIN:VEVENT", `UID:${uid}-${ymd(d)}@kushnytsia-lyceum`, `DTSTAMP:${stamp}`,
            `DTSTART;TZID=${TZ}:${ymd(d)}T${hm(bell[0])}`, `DTEND;TZID=${TZ}:${ymd(d)}T${hm(bell[1])}`,
            `SUMMARY:${esc(summary(i, subj, cls))}`, ...extra(l, v, cls), "END:VEVENT");
        }
        continue;
      }
      if (who && l.t !== who) continue;
      // виключаємо дні канікул та святкові
      const ex = [];
      for (let d = new Date(first); d <= to; d = new Date(d.getTime() + 7 * DAY)) if (holidayDays.has(ymd(d))) ex.push(ymd(d));
      L.push("BEGIN:VEVENT", `UID:${uid}@kushnytsia-lyceum`, `DTSTAMP:${stamp}`,
        `DTSTART;TZID=${TZ}:${ymd(first)}T${hm(bell[0])}`, `DTEND;TZID=${TZ}:${ymd(first)}T${hm(bell[1])}`,
        `RRULE:FREQ=WEEKLY;UNTIL=${ymd(to)}T215959Z;BYDAY=${BYDAY[day]}`);
      ex.forEach((e) => L.push(`EXDATE;TZID=${TZ}:${e}T${hm(bell[0])}`));
      L.push(`SUMMARY:${esc(summary(i, l.s, cls))}`, ...extra(l, 1, cls), "END:VEVENT");
    }
  });
  L.push("END:VCALENDAR");
  await writeFile(path.join(outDir, file), L.map(fold).join("\r\n") + "\r\n");
  files++;
}

const slotsOf = (cls) => [1, 2, 3, 4, 5].flatMap((day) => (cls.days[String(day)] || []).map((l, i) => ({ cls, day, i, l })));

// календарі класів: calendar/<клас>.ics
for (const cls of data.classes) await writeCalendar(`${cls.id}.ics`, "Розклад " + cls.name, "c", slotsOf(cls), null);

// календарі вчителів: calendar/vchytel-<id>.ics — усі уроки вчителя в усіх класах
for (const t of data.teachers || []) {
  const slots = data.classes.flatMap(slotsOf).filter(({ l }) => l && (l.t === t.name || l.t2 === t.name));
  await writeCalendar(`vchytel-${t.id}.ics`, "Уроки: " + t.name, "v-" + t.id, slots, t.name);
}
console.log(`Календарів створено: ${files}`);
