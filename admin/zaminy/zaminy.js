/*
 * Заміни уроків: модель без інтерфейсу (працює в браузері й у Node — для тестів).
 *
 * Розклад — опублікований на сайті schedule.json (той самий, що бачать учні). Тиждень «Предмет 1 / Предмет 2»
 * рахується так само, як на сайті: від першого навчального тижня, тижні канікул не рахуються.
 *
 * Журнал замін — робочий документ завуча (у репозиторії зашифрований паролем варіантів розкладу):
 *   { format: "kushnytsia-zaminy", version: 1, settings: { site: показувати заміни на сайті (типово ні) },
 *     absences: [{ id, t: "ПІБ", from: "РРРР-ММ-ДД", to: "РРРР-ММ-ДД", n1?: перший урок, n2?: останній урок, why?: причина, code?: позначка в табелі, якщо не та, що випливає з причини }],
 *     items:    [{ d: дата, c: id класу, n: № уроку, was: ПІБ відсутнього,
 *                  t?: ПІБ того, хто замінює | x?: 1 — урок не проводиться,
 *                  s0: предмет за розкладом, s?: предмет, який проведуть (якщо інший), cn: назва класу,
 *                  r?: кабінет, note?: примітка для учнів, auto?: 1 — підібрано автоматично }],
 *     prog?:    { "початок семестру": { weeks?: навчальних тижнів за планом, tt?: { "дата зміни розкладу": 1 — новий розклад з цієї дати, 0 — виправлення },
 *                  fix?: { "id класу|Предмет|ПІБ": { h?: проведено уроків за класним журналом, note?: примітка } } } } — звіт «Виконання програм»,
 *     …розділи інших вкладок (addPart): tab — табель (tabel.js) }
 * На сайт (zaminy.json) — лише якщо це ввімкнено: заміни від кількох днів тому і далі, без причин і журналу відсутностей.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Zaminy = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const TZ = "Europe/Kyiv";
  const KEEP_DAYS = 7; // скільки днів минулих замін лишати у файлі для сайту
  const arr = (x) => (x == null || x === "" ? [] : Array.isArray(x) ? x : [x]);
  const str = (x) => String(x == null ? "" : x).trim();
  const plural = (n, one, few, many) => { const a = Math.abs(n) % 100, b = a % 10; return a > 10 && a < 20 ? many : b === 1 ? one : b >= 2 && b <= 4 ? few : many; };

  // ---------- дати (дні — опівдні UTC, як на сайті, щоб не залежати від часового поясу) ----------
  const isYmd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
  function addDays(ymd, n) { const d = new Date(ymd + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  function weekday(ymd) { const w = new Date(ymd + "T12:00:00Z").getUTCDay(); return w === 0 ? 7 : w; } // 1 — понеділок
  const monday = (ymd) => addDays(ymd, 1 - weekday(ymd));
  const inRanges = (ymd, list) => (list || []).some((r) => r && ymd >= r.from && ymd <= (r.to || r.from));
  function todayKyiv(now) { return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(now || new Date()); }
  function minutesKyiv(now) {
    let h = 0, m = 0;
    new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(now || new Date())
      .forEach((x) => { if (x.type === "hour") h = +x.value % 24; if (x.type === "minute") m = +x.value; });
    return h * 60 + m;
  }
  const DOW = ["понеділок", "вівторок", "середа", "четвер", "п'ятниця", "субота", "неділя"];
  const MONTHS = ["січня", "лютого", "березня", "квітня", "травня", "червня", "липня", "серпня", "вересня", "жовтня", "листопада", "грудня"];
  const MONTHS_NOM = ["січень", "лютий", "березень", "квітень", "травень", "червень", "липень", "серпень", "вересень", "жовтень", "листопад", "грудень"];
  // «2026-12-24» → «четвер, 24 грудня»
  function dateLong(ymd, withYear) { const [y, m, d] = ymd.split("-").map(Number); return `${DOW[weekday(ymd) - 1]}, ${d} ${MONTHS[m - 1]}${withYear ? " " + y + " р." : ""}`; }
  const dateOn = (ymd, withYear) => dateLong(ymd, withYear).replace(/^(середа|субота)/, (x) => x.slice(0, -1) + "у").replace(/^(п'ятниця|неділя)/, (x) => x.slice(0, -1) + "ю"); // «на середу, 20 січня»
  function dateShort(ymd) { const [, m, d] = ymd.split("-").map(Number); return `${d} ${MONTHS[m - 1]}`; }
  function monthName(ym) { const [y, m] = ym.split("-").map(Number); return `${MONTHS_NOM[m - 1]} ${y}`; }

  // ---------- навчальні дні й тижні (той самий алгоритм, що на сайті) ----------
  function isSchoolDay(T, ymd) {
    const w = weekday(ymd);
    if (w > 5 || inRanges(ymd, T.holidays)) return false;
    return !(T.terms && T.terms.length) || inRanges(ymd, T.terms);
  }
  function holidayName(T, ymd) {
    const h = (T.holidays || []).find((r) => r && ymd >= r.from && ymd <= (r.to || r.from));
    if (h) return h.name || "Канікули";
    return weekday(ymd) > 5 ? "Вихідний" : T.terms && T.terms.length && !inRanges(ymd, T.terms) ? "Поза навчальним роком" : "";
  }
  function schoolWeek(T, mon) { for (let i = 0; i < 5; i++) if (isSchoolDay(T, addDays(mon, i))) return true; return false; }
  // номер варіанта тижня (1 чи 2) для дати; null — тиждень без навчання або семестри не вказано
  function variantOf(T, ymd) {
    if (!T.terms || !T.terms.length) return null;
    const start = monday(T.terms[0].from), target = monday(ymd);
    if (target < start || !schoolWeek(T, target)) return null;
    let n = 0;
    for (let m = start; m < target; m = addDays(m, 7)) if (schoolWeek(T, m)) n++;
    return ((n + (T.firstVariant === 2 ? 1 : 0)) % 2) + 1;
  }
  const hasVariants = (T) => (T.classes || []).some((c) => Object.keys(c.days || {}).some((k) => (c.days[k] || []).some((l) => l && String(l.s).split(" / ").length === 2)));
  // ---------- скорочені уроки (адмін-панель → «Розклад уроків» → «Дні зі скороченими уроками») ----------
  const hmMin = (t) => { const [h, m] = String(t).split(":").map(Number); return h * 60 + m; };
  const minHm = (x) => `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`;
  // дзвінки скорочених уроків; якщо не задано — уроки по 35 хв з тими самими перервами (як у збиранні розкладу)
  function shortBells(T) {
    if (T.bellsShort && T.bellsShort.length) return T.bellsShort;
    const B = T.bells || [];
    if (!B.length) return [];
    let t = hmMin(B[0][0]);
    return B.map((b, i) => { const r = [minHm(t), minHm(t + 35)]; if (i + 1 < B.length) t += 35 + hmMin(B[i + 1][0]) - hmMin(b[1]); return r; });
  }
  const shortDay = (T, ymd) => (T.shortDays || []).find((x) => x && x.date === ymd) || null;
  const bellsOn = (T, ymd) => (shortDay(T, ymd) && shortBells(T).length ? shortBells(T) : T.bells || []);
  function nextSchoolDay(T, ymd, dir) { let d = ymd; for (let i = 0; i < 400; i++) { d = addDays(d, dir || 1); if (isSchoolDay(T, d)) return d; } return null; }
  // з якого дня почати: сьогодні до 14:00 (якщо навчальний), інакше — наступний навчальний день
  function defaultDate(T, now) {
    const today = todayKyiv(now);
    if (isSchoolDay(T, today) && minutesKyiv(now) < 14 * 60) return today;
    return nextSchoolDay(T, today, 1) || today;
  }

  // ---------- уроки ----------
  // урок для тижня v: { s, t: [вчителі], room } або null (уроку немає)
  function pick(l, v) {
    if (!l) return null;
    const parts = String(l.s).split(" / "), two = parts.length === 2, vv = two ? v || 1 : 1;
    const s = (two ? parts[vv - 1] : String(l.s || "")).trim();
    if (!s || s === "—") return null;
    return { s, t: arr(vv === 2 && l.t2 ? l.t2 : l.t).map(str).filter(Boolean), room: str((vv === 2 && l.r2) || l.r) };
  }
  // кабінет групи вчителя, якщо групи в різних кабінетах («3, 12»)
  function roomOf(p, name) {
    const rooms = p.room.split(",").map(str).filter(Boolean);
    if (rooms.length < 2 || !name) return rooms.join(", ");
    return rooms[p.t.indexOf(name)] || rooms.join(", ");
  }
  const gradeOf = (name) => { const m = /^(\d{1,2})/.exec(str(name)); return m ? +m[1] : 0; };
  const classSort = (a, b) => gradeOf(a) - gradeOf(b) || String(a).localeCompare(String(b), "uk");
  // «Петренко Петро Петрович» → «Петренко П. П.»
  function shortName(full) { const w = str(full).split(/\s+/); return w.length < 2 ? str(full) : w[0] + " " + w.slice(1).map((x) => x[0] + ".").join(" "); }

  // предмети однієї галузі: хто має фах (посада чи предмети в розділі «Працівники»)
  const FAMILIES = [
    { subj: /^українськ/i, role: /україн/i },
    { subj: /^(математика|алгебра|геометрія)/i, role: /математ/i },
    { subj: /^(англійська|іноземна мова)/i, role: /англ|іноземн/i },
    { subj: /^(німецька|іноземна мова)/i, role: /німец|іноземн/i },
    { subj: /^французьк/i, role: /француз/i },
    { subj: /^зарубіжна/i, role: /зарубіж/i },
    { subj: /^інформатика/i, role: /інформатик/i },
    { subj: /^(фізика|астрономія)/i, role: /фізик/i },
    { subj: /^хімія/i, role: /хімі/i },
    { subj: /^(біологія|природознавство|пізнаємо природу)/i, role: /біолог|природ/i },
    { subj: /^географ/i, role: /географ/i },
    { subj: /^(історія|громадянська|правознавство|всесвітня історія)/i, role: /істор|правознав/i },
    { subj: /^(образотворче мистецтво|мистецтво)$/i, role: /образотвор|мистецтв/i },
    { subj: /^музичне/i, role: /музич/i },
    { subj: /^фізична культура/i, role: /фізичн(ого|ої)\s+(вихов|культур)|фізкульт/i },
    { subj: /^захист україни/i, role: /захист україни/i },
    { subj: /^(трудове навчання|технології|дизайн і технології)/i, role: /трудов|технолог/i },
    { subj: /^(християнська етика|етика)/i, role: /етик/i },
    { subj: /^(здоров|основи здоров)/i, role: /здоров/i },
    { subj: /^(літературне читання|я досліджую світ)/i, role: /початков/i },
  ];
  // ключ предмета для порівняння: «Іноземна мова II» → «іноземна мова»
  const subjKey = (s) => str(s).toLowerCase().replace(/[’ʼ`]/g, "'").replace(/\s+(?:i{1,3}|iv|\d)$/i, "").replace(/\s+/g, " ").trim();
  const famOf = (s) => { const k = subjKey(s); return FAMILIES.map((f, i) => (f.subj.test(k) ? i : -1)).filter((i) => i >= 0); };
  // «Німецька мова та інформатика» (групи на різних предметах) → ["Німецька мова", "інформатика"]
  function partsOf(s) {
    const m = /^(.+?)\s+(?:та|і|й)\s+(.+)$/i.exec(str(s));
    if (!m || !famOf(m[1]).length || !famOf(m[2]).length) return [str(s)];
    return [m[1].trim(), m[2].trim()];
  }

  // ---------- хто є в ліцеї ----------
  // ПІБ → { name, role, staffSubj, staffKeys, subjects (ключі предметів за розкладом), classes, teaches, primary, support, left }
  // extra: { acts } — заняття гуртків і ГПД (Clubs.activities з clubs.json): хто веде їх у цей час, той не вільний
  function prepare(T, staff, classesInfo, extra) {
    const people = new Map();
    const person = (name) => {
      name = str(name);
      if (!people.has(name)) people.set(name, { name, role: "", cat: "", staffSubj: "", staffKeys: new Set(), subjects: new Set(), subjNames: new Map(), subjGrades: new Map(), classes: new Set(), teaches: false, primary: false, support: false, ped: false, left: false });
      return people.get(name);
    };
    const walk = (x) => {
      if (Array.isArray(x)) x.forEach(walk);
      else if (x && typeof x === "object") {
        if (x.name && (x.role || x.position || x.subjects)) {
          const p = person(x.name);
          p.role = str(x.role || x.position); p.staffSubj = str(x.subjects); p.cat = str(x.category); p.left = !!x.left;
          p.staffSubj.split(/[,;]/).map(subjKey).filter(Boolean).forEach((k) => p.staffKeys.add(k));
        }
        Object.values(x).forEach((v) => { if (v && typeof v === "object") walk(v); });
      }
    };
    walk(staff || {});
    for (const t of T.teachers || []) person(t.name || t);
    for (const c of T.classes || []) for (const dk of Object.keys(c.days || {})) for (const l of c.days[dk] || []) for (const v of [1, 2]) {
      const p = pick(l, v);
      if (!p) continue;
      const parts = partsOf(p.s);
      p.t.forEach((name, i) => {
        const q = person(name);
        q.teaches = true; q.left = false; q.classes.add(c.id);
        const s = parts.length === p.t.length ? parts[i] : p.s;
        const k = subjKey(s);
        q.subjects.add(k); q.subjNames.set(k, s);
        if (!q.subjGrades.has(k)) q.subjGrades.set(k, new Set());
        q.subjGrades.get(k).add(gradeOf(c.name));
      });
    }
    for (const p of people.values()) {
      p.primary = /початков/i.test(p.role);
      p.support = !p.primary && /асистент|вихователь|психолог|організатор|бібліотекар|соціальн/i.test(p.role);
      // хто може замінити урок: ті, хто веде уроки, і педагогічні працівники
      p.ped = p.teaches || p.primary || p.support || /вчител|учител|директор|заступник|педагог|керівник гуртка/i.test(p.role);
    }
    const heads = new Map(), ids = new Map((T.classes || []).map((c) => [c.name, c.id]));
    for (const it of (classesInfo && classesInfo.items) || []) { const id = ids.get(str(it.name)); if (id && it.teacher) heads.set(id, str(it.teacher)); }
    return { T, people, heads, acts: (extra && extra.acts) || [] };
  }
  // чи може вчитель вести предмет у класі grade: "same" — веде за розкладом, "fach" — має фах,
  // "family" — веде суміжний предмет, "primary" — веде цей предмет лише в 1–4 класах (а клас старший), "" — ні
  function qualified(p, s, grade) {
    const k = subjKey(s), fams = famOf(s), upper = grade >= 5;
    // предмети, які вчитель веде в класах того ж рівня (для 5–11 класів не рахуємо уроки в початкових)
    const levelOk = (key) => !upper || [...(p.subjGrades.get(key) || [])].some((g) => !g || g >= 5);
    if (p.subjects.has(k) && levelOk(k)) return "same";
    const text = (p.role + ", " + p.staffSubj).toLowerCase();
    if (p.staffKeys.has(k) || fams.some((f) => FAMILIES[f].role.test(text) && !(upper && f === FAMILIES.length - 1))) return "fach";
    if (fams.some((f) => [...p.subjects].some((x) => levelOk(x) && FAMILIES[f].subj.test(x)))) return "family";
    return p.subjects.has(k) ? "primary" : "";
  }

  // ---------- день за розкладом ----------
  // { ymd, wd, v, school, holiday, cls: [{ id, name, lessons: [урок | null] }], byT: ПІБ → [{ n, c, cn, s, room, grp }] }
  function dayPlan(T, ymd) {
    const wd = weekday(ymd), school = isSchoolDay(T, ymd), v = variantOf(T, ymd) || 1;
    const out = { ymd, wd, v, school, holiday: school ? "" : holidayName(T, ymd), cls: [], byT: new Map() };
    if (!school) return out;
    for (const c of T.classes || []) {
      const lessons = ((c.days && c.days[String(wd)]) || []).map((l) => pick(l, v));
      out.cls.push({ id: c.id, name: c.name, lessons });
      lessons.forEach((p, i) => {
        if (!p) return;
        const parts = partsOf(p.s);
        p.t.forEach((name, k) => {
          if (!out.byT.has(name)) out.byT.set(name, []);
          out.byT.get(name).push({ n: i + 1, c: c.id, cn: c.name, s: p.s, part: parts.length === p.t.length ? parts[k] : p.s, room: roomOf(p, name), grp: p.t.filter((x) => x !== name) });
        });
      });
    }
    return out;
  }

  // ---------- журнал ----------
  const keyOf = (it) => `${it.d}|${it.c}|${it.n}|${it.was}`;
  const newId = () => "a-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 7);
  // Розділи журналу, які ведуть інші вкладки: ключ → функція, що перевіряє й упорядковує дані (порожнє — null).
  // Дані розділу — вкладені об'єкти; прості значення й списки в них зливаються окремо (merge3),
  // а з depth: 1 — цілими записами першого рівня (коли частини запису не мають змісту одна без одної).
  const PARTS = new Map(), KNOWN = ["format", "version", "settings", "absences", "items", "prog"];
  function addPart(key, norm, depth) { PARTS.set(key, { norm, depth: depth || Infinity }); }
  function normalize(j) {
    j = j && typeof j === "object" ? j : {};
    const abs = arr(j.absences).filter((a) => a && str(a.t) && isYmd(a.from)).map((a) => {
      const o = { id: str(a.id) || newId(), t: str(a.t), from: a.from, to: isYmd(a.to) && a.to >= a.from ? a.to : a.from };
      const n1 = +a.n1 || 0, n2 = +a.n2 || 0;
      if (n1 > 1) o.n1 = n1;
      if (n2 && n2 >= (n1 || 1)) o.n2 = n2;
      if (str(a.why)) o.why = str(a.why).slice(0, 100);
      if (/^[А-ЯІЇЄҐ]{1,3}$/.test(str(a.code))) o.code = str(a.code);
      return o;
    });
    const seen = new Set();
    const items = arr(j.items).filter((i) => i && isYmd(i.d) && str(i.c) && +i.n > 0 && str(i.was) && (i.x || str(i.t))).map((i) => {
      const o = { d: i.d, c: str(i.c), n: +i.n, was: str(i.was) };
      if (i.x) o.x = 1; else o.t = str(i.t);
      if (str(i.cn)) o.cn = str(i.cn);
      if (str(i.s0)) o.s0 = str(i.s0);
      if (!i.x && str(i.s) && str(i.s) !== str(i.s0)) o.s = str(i.s);
      if (str(i.r)) o.r = str(i.r);
      if (str(i.note)) o.note = str(i.note).slice(0, 200);
      if (i.auto && !i.x) o.auto = 1;
      return o;
    }).filter((i) => { const k = keyOf(i); if (seen.has(k)) return false; seen.add(k); return true; });
    // сталий порядок: однаковий журнал — однаковий JSON (порівняння «чи є зміни»)
    abs.sort((a, b) => a.from.localeCompare(b.from) || a.t.localeCompare(b.t, "uk") || a.id.localeCompare(b.id));
    items.sort((a, b) => a.d.localeCompare(b.d) || a.n - b.n || a.c.localeCompare(b.c) || a.was.localeCompare(b.was, "uk"));
    const st = j.settings && typeof j.settings === "object" ? j.settings : {};
    const out = { format: "kushnytsia-zaminy", version: 1, settings: { site: st.site === true }, absences: abs, items };
    const prog = normProg(j.prog);
    if (prog) out.prog = prog;
    // розділ, якого ця версія сторінки ще не знає, лишається як був: стара сторінка в браузері колеги його не зітре
    for (const k of Object.keys(j).filter((x) => !KNOWN.includes(x)).sort()) {
      const v = PARTS.has(k) ? PARTS.get(k).norm(obj(j[k])) : j[k];
      if (v != null && (typeof v !== "object" || Object.keys(v).length)) out[k] = v;
    }
    return out;
  }
  // виправлення до звіту «Виконання програм»; порожнє не зберігається
  const obj = (x) => (x && typeof x === "object" && !Array.isArray(x) ? x : {});
  function normProg(x) {
    const out = {};
    for (const k of Object.keys(obj(x)).sort()) {
      if (!isYmd(k)) continue;
      const v = obj(x[k]), o = {}, w = Math.round(+v.weeks), tt = {}, fix = {};
      if (w > 0 && w <= 45) o.weeks = w;
      for (const d of Object.keys(obj(v.tt)).sort()) if (isYmd(d)) tt[d] = v.tt[d] ? 1 : 0;
      for (const id of Object.keys(obj(v.fix)).sort()) {
        const f = obj(v.fix[id]), r = {}, h = f.h == null || f.h === "" ? NaN : Math.round(+f.h * 2) / 2;
        if (h >= 0 && h <= 500) r.h = h;
        if (str(f.note)) r.note = str(f.note).slice(0, 200);
        if (Object.keys(r).length) fix[id] = r;
      }
      if (Object.keys(tt).length) o.tt = tt;
      if (Object.keys(fix).length) o.fix = fix;
      if (Object.keys(o).length) out[k] = o;
    }
    return Object.keys(out).length ? out : null;
  }
  const empty = () => normalize({});
  // причина відсутності вчителя в цей день (з журналу відсутностей)
  function whyOf(J, name, ymd) { const a = J.absences.find((x) => x.t === name && ymd >= x.from && ymd <= x.to && x.why); return a ? a.why : ""; }

  // відсутні на дату: ПІБ → [від уроку, до уроку]
  function absentOn(J, ymd) {
    const m = new Map();
    for (const a of J.absences) if (ymd >= a.from && ymd <= a.to) {
      const r = m.get(a.t) || [99, 0];
      m.set(a.t, [Math.min(r[0], a.n1 || 1), Math.max(r[1], a.n2 || 99)]);
    }
    return m;
  }
  const isAbsent = (abs, name, n) => { const r = abs.get(name); return !!r && n >= r[0] && n <= r[1]; };

  // уроки, які треба замінити в цей день (з уже призначеним, якщо є)
  function rowsFor(ctx, J, ymd, plan) {
    plan = plan || dayPlan(ctx.T, ymd);
    const rows = [], seen = new Set();
    for (const a of J.absences) {
      if (ymd < a.from || ymd > a.to) continue;
      for (const x of plan.byT.get(a.t) || []) {
        if (x.n < (a.n1 || 1) || x.n > (a.n2 || 99)) continue;
        const key = keyOf({ d: ymd, c: x.c, n: x.n, was: a.t });
        if (seen.has(key)) continue;
        seen.add(key);
        rows.push({ key, d: ymd, n: x.n, c: x.c, cn: x.cn, s: x.s, part: x.part, was: a.t, room: x.room, grp: x.grp, aid: a.id, item: J.items.find((i) => keyOf(i) === key) || null });
      }
    }
    // той самий вчитель у двох класах на одному уроці (спільний урок) — замінювати теж разом
    rows.forEach((r) => { r.joint = rows.filter((q) => q !== r && q.was === r.was && q.n === r.n).map((q) => q.key); });
    return rows.sort((a, b) => a.n - b.n || classSort(a.cn, b.cn) || a.was.localeCompare(b.was, "uk"));
  }
  // записи журналу на дату, яким уже не відповідає жоден урок (розклад змінився або відсутність прибрали)
  function orphans(ctx, J, ymd, rows) {
    const keys = new Set((rows || rowsFor(ctx, J, ymd)).map((r) => r.key));
    return J.items.filter((i) => i.d === ymd && !keys.has(keyOf(i)));
  }

  // гурток чи ГПД, які людина веде під час уроку n цього дня (за дзвінками дня)
  const nameKey = (s) => str(s).toLowerCase().replace(/\s+/g, " ");
  function clubAt(ctx, name, ymd, n) {
    if (!ctx.acts || !ctx.acts.length) return null;
    const b = bellsOn(ctx.T, ymd)[n - 1];
    if (!b) return null;
    const f = hmMin(b[0]), t = hmMin(b[1]), wd = weekday(ymd), k = nameKey(name);
    return ctx.acts.find((a) => a.day === wd && a.teacher && nameKey(a.teacher) === k && a.from < t && f < a.to) || null;
  }

  // ---------- кандидати ----------
  // хто й на яких уроках зайнятий у цей день: власні уроки (крім часу відсутності) і вже призначені заміни
  function busyMap(plan, J, abs, skip) {
    const busy = new Map();
    const add = (name, n) => { if (!busy.has(name)) busy.set(name, new Set()); busy.get(name).add(n); };
    for (const [name, ls] of plan.byT) for (const x of ls) if (!isAbsent(abs, name, x.n)) add(name, x.n);
    for (const it of J.items) if (it.d === plan.ymd && it.t && !it.x && !skip.has(keyOf(it))) add(it.t, it.n);
    return busy;
  }
  // кандидати на урок row: [{ t, score, why: [{ t, ok }], q, merge, joint }] — найкращі першими
  function candidates(ctx, J, row, plan) {
    plan = plan || dayPlan(ctx.T, row.d);
    const abs = absentOn(J, row.d);
    const skip = new Set([row.key, ...(row.joint || [])]);
    const busy = busyMap(plan, J, abs, skip);
    const jointT = new Map(); // хто вже замінює цього ж вчителя на цьому ж уроці в іншому класі
    for (const k of row.joint || []) { const it = J.items.find((i) => keyOf(i) === k); if (it && it.t) jointT.set(it.t, it.cn || it.c); }
    const month = row.d.slice(0, 7), monthN = new Map();
    for (const it of J.items) if (it.t && !it.x && it.d.slice(0, 7) === month && !skip.has(keyOf(it))) monthN.set(it.t, (monthN.get(it.t) || 0) + 1);
    const grade = gradeOf(row.cn), subj = row.part || row.s, out = [];
    for (const p of ctx.people.values()) {
      if (p.left || !p.ped || p.name === row.was || isAbsent(abs, p.name, row.n)) continue;
      const mine = busy.get(p.name) || new Set();
      const merge = (row.grp || []).includes(p.name); // веде іншу групу цього ж уроку
      if (mine.has(row.n) && !merge) continue;
      if (!merge && clubAt(ctx, p.name, row.d, row.n)) continue; // у цей час веде гурток чи ГПД
      let score = 0;
      const why = [];
      const good = (t, w) => { score += w; why.push({ t, ok: true }); };
      const bad = (t, w) => { score -= w; why.push({ t, ok: false }); };
      if (jointT.has(p.name)) good(`разом з ${jointT.get(p.name)}, як за розкладом`, 60);
      if (merge) good("об'єднати групи", 45);
      const q = qualified(p, subj, grade);
      const taught = p.subjNames.get(subjKey(subj));
      if (q === "same") good(taught && taught !== subj ? `веде «${taught}»` : "веде цей предмет", 50);
      else if (q === "fach") good("має фах", 35);
      else if (q === "family") good("суміжний предмет", 18);
      else if (q === "primary") good("веде цей предмет у початкових класах", 8);
      if (ctx.heads.get(row.c) === p.name) good("класний керівник", 15);
      else if (p.classes.has(row.c)) good("веде уроки в цьому класі", 10);
      if (grade && grade <= 4) { if (p.primary) good("вчитель початкових класів", 25); else if (p.support) good("працює з молодшими", 5); }
      else if (p.primary && (!q || q === "primary")) bad("вчитель початкових класів", 10);
      if (!p.teaches) bad("немає уроків у розкладі", 15);
      if (!merge) {
        const ns = [...mine].sort((a, b) => a - b);
        if (!ns.length) bad("цього дня уроків немає", 20);
        else {
          const first = ns[0], last = ns[ns.length - 1];
          if (row.n > first && row.n < last) good("заповнить вікно", 20);
          else if (row.n === first - 1 || row.n === last + 1) good("без вікна", 12);
          else { const gap = row.n < first ? first - row.n - 1 : row.n - last - 1; bad(`буде вікно: ${gap} ${plural(gap, "урок", "уроки", "уроків")}`, 5 + 3 * gap); }
          const total = ns.length + 1;
          if (total >= 7) bad(`буде ${total} уроків за день`, total >= 8 ? 25 : 10);
        }
      }
      const mc = monthN.get(p.name) || 0;
      if (mc) bad(`замін цього місяця: ${mc}`, Math.min(15, 3 * mc));
      out.push({ t: p.name, score, why, q, merge, joint: jointT.has(p.name) });
    }
    return out.sort((a, b) => b.score - a.score || a.t.localeCompare(b.t, "uk"));
  }

  // запис журналу для уроку: { t } — хто замінює, { x: 1 } — урок не проводиться
  function makeItem(row, how) {
    const it = { d: row.d, c: row.c, n: row.n, was: row.was, cn: row.cn, s0: row.part || row.s };
    if (how.x) it.x = 1;
    else { it.t = how.t; if (how.s && how.s !== it.s0) it.s = how.s; if (how.auto) it.auto = 1; }
    if (how.r) it.r = how.r;
    if (how.note) it.note = how.note;
    return it;
  }
  function setItem(J, it) {
    const k = keyOf(it);
    const items = J.items.filter((i) => keyOf(i) !== k);
    if (it.x || it.t) items.push(it);
    return Object.assign({}, J, { items });
  }
  // підібрати заміни для всіх уроків без заміни на дату; спершу — ті, для яких найменше варіантів
  function autoAssign(ctx, J, ymd) {
    const plan = dayPlan(ctx.T, ymd);
    let pending = rowsFor(ctx, J, ymd, plan).filter((r) => !r.item);
    let added = 0;
    while (pending.length) {
      let best = null;
      for (const r of pending) {
        const cs = candidates(ctx, J, r, plan);
        if (!best || cs.length < best.cs.length || (cs.length === best.cs.length && (cs[0] ? cs[0].score : -1e9) < (best.cs[0] ? best.cs[0].score : -1e9))) best = { r, cs };
      }
      pending = pending.filter((r) => r !== best.r);
      const c = best.cs[0];
      if (!c) continue;
      const group = [best.r, ...pending.filter((r) => best.r.joint.includes(r.key))];
      for (const r of group) { J = setItem(J, makeItem(r, { t: c.t, auto: true })); added++; }
      pending = pending.filter((r) => !group.includes(r));
    }
    return { journal: J, added };
  }

  // ---------- перевірка дня ----------
  const lessonAt = (n, cn) => `${n}-й урок у ${cn} класі`;
  // [{ level: "error" | "warn", text, key? }]
  function check(ctx, J, ymd, plan, rows) {
    plan = plan || dayPlan(ctx.T, ymd);
    rows = rows || rowsFor(ctx, J, ymd, plan);
    const out = [], abs = absentOn(J, ymd);
    const open = rows.filter((r) => !r.item);
    if (open.length) out.push({ level: "warn", text: `Без заміни ${open.length} ${plural(open.length, "урок", "уроки", "уроків")}: ${open.map((r) => lessonAt(r.n, r.cn)).join(", ")}.${J.settings && J.settings.site ? ` На сайті ${open.length === 1 ? "він лишиться" : "вони лишаться"} як у розкладі.` : ""}` });
    const by = new Map();
    for (const r of rows) if (r.item && r.item.t) { const k = r.item.t + "|" + r.n; if (!by.has(k)) by.set(k, []); by.get(k).push(r); }
    for (const [k, rs] of by) {
      const [t, n] = k.split("|");
      const wasSet = new Set(rs.map((r) => r.was));
      if (wasSet.size > 1) out.push({ level: "error", text: `${shortName(t)} на ${n}-му уроці замінює одразу кількох: ${rs.map((r) => r.cn).join(", ")}.` });
      const own = (plan.byT.get(t) || []).filter((x) => x.n === +n && !isAbsent(abs, t, x.n) && !rs.some((r) => (r.grp || []).includes(t) && r.c === x.c));
      if (own.length) out.push({ level: "error", text: `${shortName(t)} на ${n}-му уроці має свій урок (${own.map((x) => x.cn).join(", ")}), а призначено заміну в ${rs.map((r) => r.cn).join(", ")}.` });
      if (isAbsent(abs, t, +n)) out.push({ level: "error", text: `${shortName(t)} позначено відсутнім, а призначено на заміну: ${rs.map((r) => lessonAt(n, r.cn)).join(", ")}.` });
    }
    for (const it of orphans(ctx, J, ymd, rows)) out.push({ level: "warn", key: keyOf(it), text: `${lessonAt(it.n, it.cn || it.c)}: заміна вже не відповідає розкладу або відсутності (${shortName(it.was)}). Її можна прибрати.` });
    return out;
  }

  // ---------- для сайту ----------
  function publicData(J, today) {
    const from = addDays(today, -KEEP_DAYS);
    const items = J.items.filter((i) => i.d >= from && (i.x || i.t)).map((i) => {
      const o = { d: i.d, c: i.c, n: i.n, was: i.was };
      if (i.x) o.x = 1; else o.t = i.t;
      const s = i.x ? i.s0 : i.s || i.s0;
      if (s) o.s = s;
      if (i.r) o.r = i.r;
      if (i.note) o.note = i.note;
      return o;
    }).sort((a, b) => a.d.localeCompare(b.d) || a.n - b.n || String(a.c).localeCompare(String(b.c)) || a.was.localeCompare(b.was, "uk"));
    return { items };
  }
  const samePublic = (a, b) => JSON.stringify((a && a.items) || []) === JSON.stringify((b && b.items) || []);

  // текст для месенджера (група вчителів, батьківські чати); o — для оновлення: { title, mark: (рядок) => позначка перед ним, after: [рядки після списку] }
  function shareText(ctx, J, ymd, url, o) {
    o = o || {};
    const rows = rowsFor(ctx, J, ymd).filter((r) => r.item);
    const lines = [o.title || `Заміни уроків на ${dateOn(ymd)}:`, ""];
    for (const r of rows) {
      const it = r.item, s = it.s || it.s0 || r.s;
      lines.push((o.mark ? o.mark(r) : "") + (it.x ? `${r.n} урок · ${r.cn} · ${r.part || r.s} — урок не проводиться (${shortName(r.was)})${it.note ? "; " + it.note : ""}`
        : `${r.n} урок · ${r.cn} · ${s} — ${shortName(it.t)} (замість ${shortName(r.was)})${it.r ? ", каб. " + it.r : ""}${it.note ? "; " + it.note : ""}`));
    }
    if (!rows.length) lines.push("Замін немає.");
    if (o.after && o.after.length) lines.push("", ...o.after);
    if (url) lines.push("", "Розклад з замінами: " + url);
    return lines.join("\n");
  }

  // ---------- журнал за період (місяць чи довільні дати) ----------
  // { from, to, lines: [{ d, n, cls: [класи], s: предмет за розкладом, s1: що провели, was, why, t, x, open, note, h: годин }],
  //   people: [{ name, subbed, missed, cancelled, open }] }
  // Спільний урок кількох класів (той самий відсутній, урок і рішення) — один рядок і одна година.
  function periodReport(ctx, J, from, to) {
    const raw = [], seen = new Set();
    for (const it of J.items) if (it.d >= from && it.d <= to) {
      seen.add(keyOf(it));
      raw.push({ d: it.d, n: it.n, cn: it.cn || it.c, s: it.s0 || "", s1: it.x ? "" : it.s || it.s0 || "", was: it.was, t: it.t || "", x: !!it.x, open: false, note: it.note || "" });
    }
    // уроки відсутніх без заміни — за теперішнім розкладом
    for (let d = from, k = 0; d <= to && k < 400; d = addDays(d, 1), k++) {
      if (!J.absences.some((a) => d >= a.from && d <= a.to) || !isSchoolDay(ctx.T, d)) continue;
      for (const r of rowsFor(ctx, J, d)) if (!r.item && !seen.has(r.key)) raw.push({ d, n: r.n, cn: r.cn, s: r.part || r.s, s1: "", was: r.was, t: "", x: false, open: true, note: "" });
    }
    const byKey = new Map();
    for (const l of raw) {
      const k = [l.d, l.n, l.was, l.t, l.x ? 1 : 0, l.open ? 1 : 0, l.s, l.s1, l.note].join("|");
      if (byKey.has(k)) byKey.get(k).cls.push(l.cn); else byKey.set(k, Object.assign(l, { cls: [l.cn] }));
    }
    const lines = [...byKey.values()].map((l) => { l.cls.sort(classSort); l.why = whyOf(J, l.was, l.d); delete l.cn; return l; })
      .sort((a, b) => a.d.localeCompare(b.d) || a.n - b.n || classSort(a.cls[0], b.cls[0]) || a.was.localeCompare(b.was, "uk"));
    const per = new Map(), once = new Set();
    const p = (name) => { if (!per.has(name)) per.set(name, { name, subbed: 0, missed: 0, cancelled: 0, open: 0 }); return per.get(name); };
    const first = (k) => (once.has(k) ? false : (once.add(k), true));
    for (const l of lines) {
      const w = p(l.was), at = l.d + "|" + l.n + "|";
      if (first("m|" + at + l.was)) w.missed++;
      if (l.x) { if (first("x|" + at + l.was)) w.cancelled++; l.h = 0; }
      else if (l.open) { if (first("o|" + at + l.was)) w.open++; l.h = 0; }
      else { l.h = first("s|" + at + l.t) ? 1 : 0; if (l.h) p(l.t).subbed++; }
    }
    return { from, to, people: [...per.values()].sort((a, b) => a.name.localeCompare(b.name, "uk")), lines };
  }
  const monthRange = (ym) => { const [y, m] = ym.split("-").map(Number); return [`${ym}-01`, `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`]; };
  function monthReport(ctx, J, ym) { const [a, b] = monthRange(ym); return periodReport(ctx, J, a, b); }

  // хто з вчителів вільний на уроці n цього дня: спершу ті, кому це «вікно», потім ті, хто того дня в ліцеї
  function freeAt(ctx, J, ymd, n, plan) {
    plan = plan || dayPlan(ctx.T, ymd);
    const abs = absentOn(J, ymd), busy = busyMap(plan, J, abs, new Set()), out = [];
    for (const p of ctx.people.values()) {
      if (p.left || !p.teaches || isAbsent(abs, p.name, n)) continue;
      const mine = busy.get(p.name) || new Set();
      if (mine.has(n) || clubAt(ctx, p.name, ymd, n)) continue;
      const ns = [...mine].sort((a, b) => a - b);
      out.push({ t: p.name, here: ns.length > 0, win: ns.length > 1 && n > ns[0] && n < ns[ns.length - 1], lessons: ns, subjects: [...new Set(p.subjNames.values())] });
    }
    return out.sort((a, b) => (b.win - a.win) || (b.here - a.here) || a.t.localeCompare(b.t, "uk"));
  }

  // ---------- виконання програм за семестр ----------
  // Скільки уроків мало бути за навчальним планом (годин на тиждень × навчальні тижні), скільки припало за розкладом
  // на навчальні дні й скільки проведено (мінус не проведені й заміщені іншим предметом, за журналом замін).
  // Рядок звіту — клас, предмет і вчитель: у кожної групи свої сторінки класного журналу, тому групи — окремо.
  const capFirst = (x) => str(x).charAt(0).toUpperCase() + str(x).slice(1);
  const SUBJ_ORDER = [/^українська мова/i, /^літературне|^навчання грамоти/i, /^українська літ/i, /^зарубіжна/i, /^іноземн|^англ|^нім|^франц/i, /^математ/i, /^алгебр/i, /^геометр/i, /^інформат/i, /досліджую світ|^природ|^пізнаємо/i,
    /^біолог/i, /^географ/i, /^фізика/i, /^хімі/i, /^астроном/i, /істор/i, /^правозн|^громадян/i, /^фінанс/i, /етик/i, /мистецтв|^музич/i, /^труд|технолог/i, /^здоров|^основи здоров/i, /^фізична/i, /^захист/i];
  const subjRank = (x) => { const i = SUBJ_ORDER.findIndex((r) => r.test(x)); return i < 0 ? 99 : i; };
  const progKey = (c, subj, t) => `${c}|${capFirst(subj)}|${str(t)}`;
  // предмети й вчителі уроку: «Німецька мова та інформатика» двох груп — два рядки, у кожного вчителя свій предмет
  function lessonUnits(p) {
    if (!p.t.length) return [{ s: capFirst(p.s), t: "", grp: 1 }];
    const parts = partsOf(p.s);
    return p.t.map((t, i) => ({ s: capFirst(parts.length === p.t.length ? parts[i] : p.s), t, grp: p.t.length }));
  }
  const lessonsSum = (c) => Object.keys(c.days || {}).sort().map((k) => k + ":" + (c.days[k] || []).map((l) => (l ? [l.s, arr(l.t).join("+"), arr(l.t2).join("+")].join("~") : "")).join("|")).join("/");
  // Зміни розкладу за історією файла сайту. list: [{ at: дата (з якого дня діє), T: schedule.json }], давніші першими.
  // → [{ from, n: скільки уроків змінилося, cls: [класи], T }]; перший елемент — розклад на початок (from: "")
  function ttTimeline(list) {
    const out = [];
    for (const v of list) {
      if (!v.T || !(v.T.classes || []).length) continue;
      const prev = out[out.length - 1];
      if (!prev) { out.push({ from: "", n: 0, cls: [], T: v.T }); continue; }
      const A = new Map(prev.T.classes.map((c) => [c.name, c])), B = new Map(v.T.classes.map((c) => [c.name, c]));
      let n = 0; const cls = [];
      for (const name of new Set([...A.keys(), ...B.keys()])) {
        const a = A.get(name) || { days: {} }, b = B.get(name) || { days: {} };
        if (lessonsSum(a) === lessonsSum(b)) continue;
        cls.push(name);
        for (const k of new Set([...Object.keys(a.days || {}), ...Object.keys(b.days || {})])) {
          const x = (a.days || {})[k] || [], y = (b.days || {})[k] || [];
          for (let i = 0; i < Math.max(x.length, y.length); i++) if (JSON.stringify([x[i] && x[i].s, arr(x[i] && x[i].t), arr(x[i] && x[i].t2)]) !== JSON.stringify([y[i] && y[i].s, arr(y[i] && y[i].t), arr(y[i] && y[i].t2)])) n++;
        }
      }
      if (!n) prev.T = v.T;
      else if (prev.from === v.at) out[out.length - 1] = { from: v.at, n: Math.max(n, prev.n), cls: [...new Set([...prev.cls, ...cls])].sort(classSort), T: v.T };
      else out.push({ from: v.at, n, cls: cls.sort(classSort), T: v.T });
    }
    return out;
  }
  // Який розклад діяв у який день (tl — ttTimeline, real(зміна) — чи це новий розклад): «виправлення» діяли весь час, тож замість
  // попереднього розкладу береться виправлений (без історії — теперішній). Останній у переліку — розклад на кінець періоду, а не
  // теперішній: відтоді він міг змінитися. → (дата) => розклад
  function ttOn(T, tl, real) {
    const seg = [];
    if (tl && tl.length) {
      const eff = tl.map((x) => x.T);
      for (let i = tl.length - 1; i > 0; i--) if (!(real ? real(tl[i]) : true)) eff[i - 1] = eff[i];
      tl.forEach((x, i) => seg.push({ from: i ? x.from : "", T: Object.assign({}, T, { classes: eff[i].classes }) }));
    } else seg.push({ from: "", T });
    return (d) => { let r = seg[0].T; for (const x of seg) if (x.from && x.from <= d) r = x.T; return r; };
  }
  const WD_MANY = ["понеділків", "вівторків", "серед", "четвергів", "п'ятниць"];
  const ddmm = (d) => d.slice(8) + "." + d.slice(5, 7);
  const signed = (x) => (x > 0 ? "+" : x < 0 ? "−" : "") + num(Math.abs(x));
  const num = (x) => String(Math.round(x * 100) / 100).replace(".", ",");
  const big = (x) => (Math.abs(x) >= 10000 ? num(x).replace(/\B(?=(\d{3})+(?!\d))/g, "\u00a0") : num(x)); // «10 248»
  function schoolYear(T) { const y = T.terms && T.terms.length ? +T.terms[0].from.slice(0, 4) : new Date().getFullYear(); return `${y}/${y + 1}`; }
  const TERM_NAMES = ["І семестр", "ІІ семестр"];
  const termName = (T, i) => (T.terms.length === 2 ? TERM_NAMES[i] : `${i + 1}-й період`);

  const progSort = (a, b) => classSort(a.cn, b.cn) || subjRank(a.s) - subjRank(b.s) || a.s.localeCompare(b.s, "uk") || a.t.localeCompare(b.t, "uk");
  const progSum = (rs) => rs.reduce((a, r) => { a.plan += r.plan; a.sched += r.sched; a.held += r.held; a.lost += r.lost.length; a.gain += r.gain.length; return a; }, { n: rs.length, plan: 0, sched: 0, held: 0, lost: 0, gain: 0 });
  // підсумки за класами й вчителями: [{ id, name, rows: [рядки], n, plan, sched, held, lost, gain }]
  function progGroups(rows) {
    const by = (key, name, sort) => {
      const m = new Map();
      for (const r of rows) { if (!m.has(r[key])) m.set(r[key], []); m.get(r[key]).push(r); }
      return [...m.entries()].map(([id, rs]) => Object.assign({ id, name: rs[0][name] || "Вчителя не вказано", rows: rs }, progSum(rs))).sort(sort);
    };
    return { sum: progSum(rows), classes: by("c", "cn", (a, b) => classSort(a.name, b.name)), teachers: by("t", "t", (a, b) => !a.id - !b.id || a.name.localeCompare(b.name, "uk")) };
  }

  // Звіт за семестр term ({ from, to } з розкладу). o: { today — рахувати не далі цього дня (без нього — весь семестр), timeline — ttTimeline, real: (зміна) => чи це новий розклад }
  function progReport(ctx, J, term, o) {
    o = o || {};
    const T = ctx.T, to = o.today && o.today < term.to ? o.today : term.to, done = to === term.to;
    // виправлення — числа за весь семестр, тож поки рахуємо лише до сьогодні, їх не враховано
    const P = (done && J.prog && J.prog[term.from]) || {}, fix = P.fix || {};
    // тиждень, що ще триває: за планом — лише ті уроки, які вже мали бути
    const now = !done && [1, 2, 3, 4].some((i) => addDays(to, i) < addDays(monday(to), 5) && isSchoolDay(T, addDays(to, i))) ? monday(to) : "";
    const at = ttOn(T, o.timeline, o.real);

    const rows = new Map(), names = new Map((T.classes || []).map((c) => [c.id, c.name]));
    const row = (c, cn, u) => {
      const key = progKey(c, u.s, u.t);
      if (!rows.has(key)) rows.set(key, { key, c, cn, s: capFirst(u.s), t: str(u.t), grp: false, w: 0, plan: 0, sched: 0, lost: [], gain: [], subbed: 0 });
      const r = rows.get(key);
      if (u.grp > 1) r.grp = true;
      return r;
    };
    // план: за кожен навчальний тиждень — тижневі години за розкладом, що діяв того тижня (урок через тиждень — 0,5)
    const weekly = new Map();
    const weeklyOf = (tt) => {
      if (weekly.has(tt)) return weekly.get(tt);
      const m = new Map();
      for (const c of tt.classes || []) for (const k of Object.keys(c.days || {})) for (const l of c.days[k] || []) for (const v of [1, 2]) {
        const p = pick(l, v);
        if (!p) continue;
        for (const u of lessonUnits(p)) {
          const r = row(c.id, c.name, u);
          if (!m.has(r.key)) m.set(r.key, { r, w: 0 });
          m.get(r.key).w += 0.5;
        }
      }
      weekly.set(tt, m);
      return m;
    };
    const wk = new Set(), dow = [0, 0, 0, 0, 0];
    let days = 0;
    for (let d = term.from; d <= to; d = addDays(d, 1)) {
      if (!isSchoolDay(T, d)) continue;
      days++; dow[weekday(d) - 1]++;
      const mon = monday(d), tt = at(d);
      if (!wk.has(mon)) { wk.add(mon); for (const x of weeklyOf(tt).values()) { if (mon !== now) x.r.plan += x.w; x.r.w = x.w; } }
      const plan = dayPlan(tt, d);
      for (const c of plan.cls) for (const p of c.lessons) if (p) for (const u of lessonUnits(p)) { const r = row(c.id, c.name, u); r.sched++; if (mon === now) r.plan++; }
    }
    // дні тижня, яких припало менше, ніж навчальних тижнів (решта днів теперішнього тижня ще попереду)
    const short = dow.map((n, i) => ({ n, i })).filter((x) => x.n < wk.size - (now && x.i >= weekday(to) ? 1 : 0));
    const weeks = wk.size, planWeeks = P.weeks || weeks;
    if (weeks && planWeeks !== weeks) for (const r of rows.values()) r.plan = Math.round(r.plan * planWeeks / weeks * 2) / 2;

    // журнал замін: що з розкладу не проведено, проведено інший предмет чи додатковий урок
    let items = 0, open = 0;
    const lostRow = (c, subj, was, d, n) => {
      const direct = rows.get(progKey(c, subj, was));
      if (direct) return direct;
      // предмет у журналі названо інакше (розклад відтоді змінився) — шукаємо урок цього вчителя за розкладом того дня
      const cl = dayPlan(at(d), d).cls.find((x) => x.id === c), p = cl && cl.lessons[n - 1];
      const u = p && lessonUnits(p).find((x) => x.t === was);
      return u ? rows.get(progKey(c, u.s, u.t)) || null : null;
    };
    for (const it of J.items || []) {
      if (it.d < term.from || it.d > to || !isSchoolDay(T, it.d)) continue;
      items++;
      const r = lostRow(it.c, it.s0, it.was, it.d, it.n);
      const other = !it.x && it.s && capFirst(it.s) !== capFirst(it.s0);
      if (it.x || other) { if (r) r.lost.push({ d: it.d, n: it.n, why: it.x ? whyOf(J, it.was, it.d) : "", s1: other ? it.s : "" }); }
      else if (r) r.subbed++;
      if (other) {
        // інший предмет того ж класу: урок додається вчителю, який його веде (або який замінював, якщо веде сам)
        const same = [...rows.values()].filter((x) => x.c === it.c && x.s === capFirst(it.s));
        const g = same.find((x) => x.t === it.t) || same[0] || row(it.c, it.cn || names.get(it.c) || it.c, { s: it.s, t: it.t, grp: 1 });
        g.gain.push({ d: it.d, n: it.n, t: it.t });
      }
    }
    // уроки відсутніх, для яких нічого не вирішено, — теж не проведені
    for (let d = term.from; d <= to; d = addDays(d, 1)) {
      if (!isSchoolDay(T, d) || !(J.absences || []).some((a) => d >= a.from && d <= a.to)) continue;
      for (const x of rowsFor(ctx, J, d, dayPlan(at(d), d))) if (!x.item) {
        const r = lostRow(x.c, x.part || x.s, x.was, d, x.n);
        if (r) { open++; r.lost.push({ d, n: x.n, why: whyOf(J, x.was, d), s1: "", open: true }); }
      }
    }

    const list = [...rows.values()].filter((r) => r.plan || r.sched || r.gain.length || fix[r.key]).map((r) => {
      const f = fix[r.key] || {};
      r.calc = r.sched - r.lost.length + r.gain.length;
      r.fixed = f.h != null && f.h !== r.calc;
      r.held = f.h != null ? f.h : r.calc;
      r.note = f.note || "";
      r.diff = r.held - r.plan;
      return progWhy(r, weeks, planWeeks);
    }).sort(progSort);
    // виправлення, для яких рядка вже немає: предмет у розкладі перейменовано, змінено вчителя чи клас
    const stale = Object.keys(fix).filter((k) => !rows.has(k)).map((key) => { const [c, s, t] = key.split("|"); return { key, cn: names.get(c) || c, s, t, h: fix[key].h, note: fix[key].note || "" }; });
    return Object.assign({ from: term.from, to, done, weeks, planWeeks, days, dow, short, rows: list, items, open, stale }, progGroups(list));
  }
  // чому проведено не стільки, скільки за планом. «За календарем» — на дні цього предмета припало менше (більше) навчальних днів, ніж тижнів
  function progWhy(r, weeks, planWeeks) {
    const out = [], cal = r.sched - r.plan;
    if (cal) out.push(planWeeks === weeks ? `${signed(cal)} за календарем` : `${signed(cal)}: за розкладом тижнів ${weeks}, за планом ${planWeeks}`);
    // «10.11, 13.11 ×2» — два уроки одного дня
    const dates = (a) => [...a.reduce((m, x) => m.set(x.d, (m.get(x.d) || 0) + 1), new Map())].map(([d, n]) => ddmm(d) + (n > 1 ? ` ×${n}` : "")).join(", ");
    const uniq = (a) => [...new Set(a.filter(Boolean))];
    const no = r.lost.filter((x) => !x.s1), other = r.lost.filter((x) => x.s1);
    if (no.length) { const why = uniq(no.map((x) => x.why)); out.push(`не проведено ${no.length}: ${dates(no)}${why.length ? ` (${why.join(", ")})` : ""}`); }
    if (other.length) out.push(`проведено інший предмет ${other.length}: ${other.map((x) => `${ddmm(x.d)} — ${x.s1}`).join(", ")}`);
    if (r.gain.length) out.push(`+${r.gain.length} на заміні: ${dates(r.gain)}`);
    r.why = out.join("; ");
    if (r.fixed) out.push(`виправлено вручну: за розрахунком ${num(r.calc)}`);
    r.auto = out.join("; ");
    return r;
  }
  // рік — сума семестрів
  function progYear(list) {
    const m = new Map(), join = (a, b) => [a, b].filter(Boolean).join("; ");
    for (const R of list) for (const r of R.rows) {
      const y = m.get(r.key);
      if (!y) { m.set(r.key, Object.assign({}, r)); continue; }
      for (const k of ["plan", "sched", "held", "calc"]) y[k] += r[k];
      Object.assign(y, { w: r.w || y.w, lost: y.lost.concat(r.lost), gain: y.gain.concat(r.gain), subbed: y.subbed + r.subbed, fixed: y.fixed || r.fixed, note: join(y.note, r.note) });
    }
    const add = (k) => list.reduce((n, R) => n + R[k], 0), dow = list[0].dow.map((_, i) => list.reduce((n, R) => n + R.dow[i], 0));
    const rows = [...m.values()].map((r) => progWhy(Object.assign(r, { diff: r.held - r.plan }), add("weeks"), add("planWeeks"))).sort(progSort);
    return Object.assign({ year: true, from: list[0].from, to: list[list.length - 1].to, done: list.every((R) => R.done), weeks: add("weeks"), planWeeks: add("planWeeks"), days: add("days"),
      dow, short: dow.map((n, i) => ({ n, i })).filter((x) => list.some((R) => R.short.some((y) => y.i === x.i))), rows, items: add("items"), open: add("open"), stale: [] }, progGroups(rows));
  }
  // «Понеділків — 15, вівторків — 14»: яких днів тижня припало менше, ніж навчальних тижнів
  const shortDows = (R) => capFirst(R.short.map((x) => `${WD_MANY[x.i]} — ${x.n}`).join(", "));

  // ---------- документи для друку й Word: заміни на день і журнал за період ----------
  // Блоки однакові для друку (HTML) і Word (docx.js): head — заклад і гриф «ЗАТВЕРДЖУЮ», p — абзац, table, sign — підпис.
  // o: { school, approve, dirPos, dirName, seal, signPos, signName, sigCol }
  function headBlock(o) {
    const right = o.approve ? [{ text: "ЗАТВЕРДЖУЮ", bold: true }, o.dirPos || "Директор", `____________ ${o.dirName || ""}`.trim(), "«____» ______________ 20____ р.", ...(o.seal ? ["М.П."] : [])] : [];
    return { type: "head", left: [{ text: o.school || "", bold: true }], right };
  }
  function periodName(from, to) {
    const [y1, m1, d1] = from.split("-").map(Number), [y2, m2, d2] = to.split("-").map(Number);
    const [mf, mt] = monthRange(from.slice(0, 7));
    if (from === mf && to === mt) return `за ${MONTHS_NOM[m1 - 1]} ${y1} р.`;
    if (from === to) return `за ${d1} ${MONTHS[m1 - 1]} ${y1} р.`;
    return `з ${d1} ${MONTHS[m1 - 1]}${y1 !== y2 ? " " + y1 + " р." : ""} по ${d2} ${MONTHS[m2 - 1]} ${y2} р.`;
  }
  function docDay(ctx, J, ymd, o) {
    o = o || {};
    const rows = rowsFor(ctx, J, ymd), bells = bellsOn(ctx.T, ymd);
    const head = ["Урок", "Клас", "Предмет за розкладом", "Відсутній вчитель", "Хто замінює", "Що проводить", "Примітка"];
    const widths = [8, 7, 17, 16, 16, 15, 14];
    if (o.sigCol) { head.push("Підпис"); widths.push(11); }
    const body = rows.map((r) => {
      const it = r.item, b = bells[r.n - 1];
      const line = [`${r.n}${b ? "\n" + b[0] + "–" + b[1] : ""}`, r.cn, r.part || r.s, shortName(r.was),
        it ? (it.x ? "урок не проводиться" : shortName(it.t)) : "не призначено", it && it.t ? it.s || it.s0 || r.part || r.s : "", (it && it.note) || ""];
      if (o.sigCol) line.push("");
      return line;
    });
    return {
      title: `Заміни уроків ${ymd}`, landscape: false,
      blocks: [headBlock(o), { type: "p", text: "Заміни уроків", bold: true, size: 14, align: "center", before: 6 },
        { type: "p", text: `на ${dateOn(ymd, true)}`, align: "center", after: 8 },
        body.length ? { type: "table", widths, head, rows: body, size: 11, align: ["center", "center"] } : { type: "p", text: "Замін немає.", after: 8 },
        ...(o.signName || o.signPos ? [{ type: "sign", role: o.signPos || "", name: o.signName || "" }] : [])],
    };
  }
  function docJournal(ctx, J, from, to, o) {
    o = o || {};
    const R = periodReport(ctx, J, from, to);
    const head = ["№ з/п", "Дата", "Урок", "Клас", "Предмет за розкладом", "Відсутній вчитель", "Причина відсутності", "Хто замінив", "Проведено (предмет)", "Год."];
    const widths = [4, 8, 5, 6, 13, 13, 11, 13, 12, 4];
    if (o.sigCol) { head.push("Підпис учителя, який замінив"); widths.push(11); }
    const rows = R.lines.map((l, i) => {
      const [, m, d] = l.d.split("-");
      const line = [String(i + 1), `${d}.${m}`, String(l.n), l.cls.join(", "), l.s, shortName(l.was), l.why || "",
        l.x ? "урок не проводився" : l.open ? "без заміни" : shortName(l.t), l.x || l.open ? "" : l.s1, l.h ? "1" : "—"];
      if (o.sigCol) line.push("");
      return line;
    });
    const ppl = R.people.filter((p) => p.subbed || p.missed);
    const sum = ppl.map((p) => [p.name, String(p.subbed || ""), String(p.missed || ""), String(p.cancelled || ""), String(p.open || "")]);
    return {
      title: `Журнал замін ${from} — ${to}`, landscape: true, report: R,
      blocks: [headBlock(o), { type: "p", text: "Журнал обліку пропущених і заміщених уроків", bold: true, size: 14, align: "center", before: 6 },
        { type: "p", text: periodName(from, to), align: "center", after: 8 },
        rows.length ? { type: "table", widths, head, rows, size: 10, align: ["center", "center", "center", "center", "left", "left", "left", "left", "left", "center"] } : { type: "p", text: "За цей період записів немає.", after: 8 },
        ...(sum.length ? [{ type: "p", text: "Підсумок по вчителях", bold: true, before: 10, after: 4, keep: true },
          { type: "table", widths: [40, 15, 15, 15, 15], head: ["Вчитель", "Замінив (уроків)", "Був відсутній (уроків)", "З них не проводилося", "Без заміни"], rows: sum, size: 10, align: ["left", "center", "center", "center", "center"] }] : []),
        ...(o.signName || o.signPos ? [{ type: "sign", role: o.signPos || "", name: o.signName || "" }] : [])],
    };
  }

  // «Виконання навчальних програм» R — progReport чи progYear.
  // o: { …як у docDay, period: «за І семестр 2026/2027 навчального року», by: "class" | "teacher", short: лише підсумок і рядки з утратами, lag: примітка до відставання за календарем }
  const pct = (x) => (x.plan ? num(Math.round(x.held / x.plan * 1000) / 10) : "—");
  const dateFull = (d) => { const [y, m, dd] = d.split("-").map(Number); return `${dd} ${MONTHS[m - 1]} ${y} р.`; };
  // лише за календарем (менше понеділків, ніж тижнів) — без утрачених уроків і виправлень
  const calOnly = (r) => r.diff < 0 && !r.lost.length && !r.gain.length && !r.fixed;
  function docProgram(ctx, R, o) {
    o = o || {};
    const S = R.sum, by = o.by === "teacher" ? "teacher" : "class", groups = by === "teacher" ? R.teachers : R.classes;
    const p = (text, x) => Object.assign({ type: "p", text, size: 12, after: 4, align: "both" }, x);
    const cal = R.rows.filter(calOnly);
    // календар пояснено на початку документа, тож у рядку — лише примітка до нього (або «за календарем»)
    const why = (r) => r.note || (calOnly(r) ? o.lag || "за календарем" : [r.why, r.fixed ? "за класним журналом" : ""].filter(Boolean).join("; "));
    const fixed = R.rows.filter((r) => r.fixed).length;
    const range = cal.length ? [...new Set(cal.map((r) => -r.diff))].sort((a, b) => a - b) : [];
    const intro = [
      p(`Навчальних тижнів — ${R.planWeeks}, навчальних днів — ${R.days} (з ${dateFull(R.from)} до ${dateFull(R.to)}).${R.done ? "" : " Семестр ще триває, дані на цю дату."}`),
      p(`За навчальним планом — ${big(S.plan)} год, за розкладом — ${big(S.sched)} год, проведено — ${big(S.held)} год (${pct(S)}\u00a0% плану). Години груп пораховано окремо.`),
      ...(cal.length && R.short.length && R.planWeeks === R.weeks ? [p(`${shortDows(R)}, а навчальних тижнів — ${R.weeks}, тому у ${cal.length} ${plural(cal.length, "випадку", "випадках", "випадках")} (клас і предмет) за розкладом на ${range.length > 1 ? `${num(range[0])}–${num(range[range.length - 1])}` : num(range[0])} год менше, ніж за планом${o.lag ? `; ${o.lag}` : ""}.`)] : []),
      ...(S.lost ? [p(`За журналом замін не проведено ${S.lost} ${plural(S.lost, "урок", "уроки", "уроків")}${S.gain ? `, додатково на замінах проведено ${S.gain}` : ""}.`)] : R.items ? [p("Уроки відсутніх учителів заміщено тими самими предметами.")] : []),
      ...(fixed ? [p(`У ${fixed} ${plural(fixed, "випадку", "випадках", "випадках")} години уточнено за класними журналами.`)] : []),
    ];
    const head1 = by === "teacher" ? "Вчитель" : "Клас";
    const total = { type: "table", keepHead: true, widths: [by === "teacher" ? 34 : 14, 15, 15, 15, 10, 11], size: 11, align: ["left", "center", "center", "center", "center", "center"],
      head: [head1, "За планом, год", "За розкладом", "Проведено", "+/−", "Виконано, %"],
      rows: [...groups.map((g) => [g.name, num(g.plan), num(g.sched), num(g.held), signed(g.held - g.plan) || "0", pct(g)]), ["Разом", big(S.plan), big(S.sched), big(S.held), signed(S.held - S.plan) || "0", pct(S)]] };
    const name = (r) => r.s + (r.grp ? " (група)" : ""), cells = (r) => [num(r.w), num(r.plan), num(r.sched), num(r.held), signed(r.diff) || "0", why(r)];
    const lost = R.rows.filter((r) => r.lost.length || r.gain.length || r.fixed || r.note);
    const body = o.short
      ? [p("Предмети з утратами уроків, змінами й примітками", { bold: true, before: 10, align: "left", keep: true }), lost.length ? { type: "table", size: 10, widths: [6, 18, 15, 8, 11, 11, 5, 26], align: ["center", "left", "left", "center", "center", "center", "center", "left"],
        head: ["Клас", "Предмет", "Вчитель", "За планом", "За розкладом", "Проведено", "+/−", "Пояснення"], rows: lost.map((r) => [r.cn, name(r), shortName(r.t), ...cells(r).slice(1)]) } : p("Немає.")]
      : groups.map((g) => ({ type: "group", blocks: [p(by === "teacher" ? g.name : `${g.name} клас`, { bold: true, before: 10, align: "left" }),
        { type: "table", size: 10, widths: by === "teacher" ? [6, 25, 6, 8, 11, 11, 5, 28] : [21, 17, 6, 8, 11, 11, 5, 21], align: [by === "teacher" ? "center" : "left", "left", "center", "center", "center", "center", "center", "left"],
          head: [by === "teacher" ? "Клас" : "Предмет", by === "teacher" ? "Предмет" : "Вчитель", "Год на тиж.", "За планом", "За розкладом", "Проведено", "+/−", "Пояснення"],
          rows: g.rows.map((r) => [...(by === "teacher" ? [r.cn, name(r)] : [name(r), shortName(r.t)]), ...cells(r)]) }] }));
    return { title: `Виконання програм ${R.from} — ${R.to}`, landscape: false,
      blocks: [headBlock(o), p("Виконання навчальних програм", { bold: true, size: 14, align: "center", before: 6, after: 0 }), p(o.period || periodName(R.from, R.to), { align: "center", after: 8 }), ...intro,
        p(by === "teacher" ? "Підсумок за вчителями" : "Підсумок за класами", { bold: true, before: 8, align: "left", keep: true }), total, ...body, ...(o.signName || o.signPos ? [{ type: "sign", role: o.signPos || "", name: o.signName || "" }] : [])] };
  }
  // Аркуші для звірки: кожному вчителю — його класи й предмети, місце для годин із класного журналу й підпису
  function docCheck(ctx, R, o) {
    o = o || {};
    const list = R.teachers.filter((g) => g.id && (!o.only || o.only.includes(g.id)));
    return { title: `Звірка годин ${R.from} — ${R.to}`, landscape: false,
      blocks: list.map((g) => ({ type: "group", cut: true, blocks: [
        { type: "p", text: g.name, bold: true, size: 13, after: 2 },
        { type: "p", text: `Проведені уроки ${o.period || periodName(R.from, R.to)} (${dateShort(R.from)} – ${dateShort(R.to)}). Звірте з класним журналом, впишіть, скільки уроків проведено, і поясніть різницю.`, size: 11, after: 4 },
        { type: "table", size: 11, widths: [7, 25, 7, 10, 13, 14, 24], align: ["center", "left", "center", "center", "center", "center", "left"],
          head: ["Клас", "Предмет", "Год на тиж.", "За планом", "Пораховано", "За класним журналом", "Чому відрізняється"], rows: g.rows.map((r) => [r.cn, r.s + (r.grp ? " (група)" : ""), num(r.w), num(r.plan), num(r.held), "", r.note]) },
        { type: "sign", role: "Дата «____» ______________ 20____ р.", name: shortName(g.name) }] })) };
  }

  // ---------- злиття змін двох адміністраторів ----------
  // base — версія, від якої почали правити; mine — мої зміни; theirs — те, що тим часом зберіг хтось інший.
  // Що змінив я (зокрема видалив) — беремо моє, решту — їхнє.
  function merge3(base, mine, theirs) {
    const list = (b, m, t, kf) => {
      const B = new Map(b.map((x) => [kf(x), JSON.stringify(x)])), Mm = new Map(m.map((x) => [kf(x), x])), Tm = new Map(t.map((x) => [kf(x), x]));
      const out = [];
      for (const k of new Set([...B.keys(), ...Mm.keys(), ...Tm.keys()])) {
        const mm = Mm.get(k), changed = (mm ? JSON.stringify(mm) : undefined) !== B.get(k);
        if (changed) { if (mm) out.push(mm); } else if (Tm.has(k)) out.push(Tm.get(k));
      }
      return out;
    };
    base = normalize(base); mine = normalize(mine); theirs = normalize(theirs);
    const settings = JSON.stringify(mine.settings) !== JSON.stringify(base.settings) ? mine.settings : theirs.settings;
    // виправлення звіту — за кожним рядком окремо
    const flat = (j) => Object.entries(j.prog || {}).flatMap(([t, v]) => [...(v.weeks ? [{ k: [t, "weeks"], v: v.weeks }] : []), ...["tt", "fix"].flatMap((p) => Object.entries(v[p] || {}).map(([k, x]) => ({ k: [t, p, k], v: x })))]);
    const prog = {};
    for (const { k: [t, p, k], v } of list(flat(base), flat(mine), flat(theirs), (x) => JSON.stringify(x.k))) { const o = (prog[t] = prog[t] || {}); if (p === "weeks") o.weeks = v; else (o[p] = o[p] || {})[k] = v; }
    // решта розділів — за кожним значенням окремо
    const parts = {}, isObj = (x) => x && typeof x === "object" && !Array.isArray(x);
    const leaves = (v, path) => (isObj(v) && path.length <= (PARTS.has(path[0]) ? PARTS.get(path[0]).depth : Infinity) ? Object.entries(v).flatMap(([k, x]) => leaves(x, path.concat(k))) : [{ k: path, v }]);
    for (const key of new Set([base, mine, theirs].flatMap((j) => Object.keys(j)).filter((k) => !KNOWN.includes(k)))) {
      const of = (j) => (j[key] === undefined ? [] : leaves(j[key], [key]));
      for (const { k, v } of list(of(base), of(mine), of(theirs), (x) => JSON.stringify(x.k))) {
        let o = parts;
        k.slice(0, -1).forEach((x) => { o = o[x] = isObj(o[x]) ? o[x] : {}; });
        o[k[k.length - 1]] = v;
      }
    }
    return normalize({ ...parts, settings, absences: list(base.absences, mine.absences, theirs.absences, (a) => a.id), items: list(base.items, mine.items, theirs.items, keyOf), prog });
  }

  return {
    KEEP_DAYS, addDays, weekday, monday, todayKyiv, minutesKyiv, isSchoolDay, holidayName, variantOf, hasVariants, nextSchoolDay, defaultDate, shortBells, shortDay, bellsOn,
    dateLong, dateOn, dateShort, monthName, pick, roomOf, gradeOf, classSort, shortName, subjKey, partsOf, prepare, qualified, dayPlan,
    keyOf, newId, normalize, empty, absentOn, isAbsent, rowsFor, orphans, candidates, makeItem, setItem, autoAssign, check,
    publicData, samePublic, shareText, periodReport, monthReport, monthRange, periodName, freeAt, whyOf, docDay, docJournal, merge3, plural, clubAt,
    progReport, progYear, progKey, ttTimeline, ttOn, termName, schoolYear, calOnly, shortDows, docProgram, docCheck, signed, num, big, pct,
    addPart, headBlock, obj, subjRank,
  };
});
