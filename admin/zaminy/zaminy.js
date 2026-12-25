/*
 * Заміни уроків: модель без інтерфейсу (працює в браузері й у Node — для тестів).
 *
 * Розклад — опублікований на сайті schedule.json (той самий, що бачать учні). Тиждень «Предмет 1 / Предмет 2»
 * рахується так само, як на сайті: від першого навчального тижня, тижні канікул не рахуються.
 *
 * Журнал замін — робочий документ завуча (у репозиторії зашифрований паролем варіантів розкладу):
 *   { format: "kushnytsia-zaminy", version: 1, settings: { site: показувати заміни на сайті (типово ні) },
 *     absences: [{ id, t: "ПІБ", from: "РРРР-ММ-ДД", to: "РРРР-ММ-ДД", n1?: перший урок, n2?: останній урок, why?: причина }],
 *     items:    [{ d: дата, c: id класу, n: № уроку, was: ПІБ відсутнього,
 *                  t?: ПІБ того, хто замінює | x?: 1 — урок не проводиться,
 *                  s0: предмет за розкладом, s?: предмет, який проведуть (якщо інший), cn: назва класу,
 *                  r?: кабінет, note?: примітка для учнів, auto?: 1 — підібрано автоматично }] }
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
      if (!people.has(name)) people.set(name, { name, role: "", staffSubj: "", staffKeys: new Set(), subjects: new Set(), subjNames: new Map(), subjGrades: new Map(), classes: new Set(), teaches: false, primary: false, support: false, ped: false, left: false });
      return people.get(name);
    };
    const walk = (x) => {
      if (Array.isArray(x)) x.forEach(walk);
      else if (x && typeof x === "object") {
        if (x.name && (x.role || x.position || x.subjects)) {
          const p = person(x.name);
          p.role = str(x.role || x.position); p.staffSubj = str(x.subjects); p.left = !!x.left;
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
  function normalize(j) {
    j = j && typeof j === "object" ? j : {};
    const abs = arr(j.absences).filter((a) => a && str(a.t) && isYmd(a.from)).map((a) => {
      const o = { id: str(a.id) || newId(), t: str(a.t), from: a.from, to: isYmd(a.to) && a.to >= a.from ? a.to : a.from };
      const n1 = +a.n1 || 0, n2 = +a.n2 || 0;
      if (n1 > 1) o.n1 = n1;
      if (n2 && n2 >= (n1 || 1)) o.n2 = n2;
      if (str(a.why)) o.why = str(a.why).slice(0, 100);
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
    return { format: "kushnytsia-zaminy", version: 1, settings: { site: st.site === true }, absences: abs, items };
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

  // текст для месенджера (група вчителів, батьківські чати)
  function shareText(ctx, J, ymd, url) {
    const rows = rowsFor(ctx, J, ymd).filter((r) => r.item);
    const lines = [`Заміни уроків на ${dateLong(ymd)}:`, ""];
    for (const r of rows) {
      const it = r.item, s = it.s || it.s0 || r.s;
      lines.push(it.x ? `${r.n} урок · ${r.cn} · ${r.part || r.s} — урок не проводиться (${shortName(r.was)})`
        : `${r.n} урок · ${r.cn} · ${s} — ${shortName(it.t)} (замість ${shortName(r.was)})${it.r ? ", каб. " + it.r : ""}${it.note ? "; " + it.note : ""}`);
    }
    if (!rows.length) lines.push("Замін немає.");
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
    const rows = rowsFor(ctx, J, ymd), bells = bellsOn(ctx.T, ymd), sd = shortDay(ctx.T, ymd);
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
        { type: "p", text: `на ${dateLong(ymd, true)}${sd ? " (скорочені уроки)" : ""}`, align: "center", after: 8 },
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
    return normalize({ settings, absences: list(base.absences, mine.absences, theirs.absences, (a) => a.id), items: list(base.items, mine.items, theirs.items, keyOf) });
  }

  return {
    KEEP_DAYS, addDays, weekday, monday, todayKyiv, minutesKyiv, isSchoolDay, holidayName, variantOf, hasVariants, nextSchoolDay, defaultDate, shortBells, shortDay, bellsOn,
    dateLong, dateShort, monthName, pick, roomOf, gradeOf, classSort, shortName, subjKey, partsOf, prepare, qualified, dayPlan,
    keyOf, newId, normalize, empty, absentOn, isAbsent, rowsFor, orphans, candidates, makeItem, setItem, autoAssign, check,
    publicData, samePublic, shareText, periodReport, monthReport, monthRange, periodName, freeAt, whyOf, docDay, docJournal, merge3, plural, clubAt,
  };
});
