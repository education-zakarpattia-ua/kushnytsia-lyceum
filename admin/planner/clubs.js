/* Гуртки, секції та групи продовженого дня (ГПД): заняття після уроків, перевірка накладок, автоматична розстановка.
 * Формат — як у clubs.json сайту (адмін-панель → «Гуртки, секції та ГПД»):
 *   { inSchedule: true,                                   // показувати блок у розділі «Розклад» на сайті
 *     items: [{ title, teacher, grades: "5–9", perWeek: 2, minutes: 45,
 *               sessions: [{ day: 1..5, from: "14:30", to: "15:15", place }], …інші поля сайту }],
 *     gpd: [{ name, classes: ["1", "2-А"], teacher, days: [1..5], from: "" (одразу після уроків), to: "16:00", place, show }] }
 * Розклад уроків — у форматі schedule.json сайту ({ bells, classes: [{ name, days: { "1": [{ s, t, t2 }] } }] });
 * розклад із планувальника перетворює fromRozklad(toRozklad(…)).
 * Працює в браузері (window.Clubs) і в Node (require) — для тестів.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Clubs = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const DAYS = ["понеділок", "вівторок", "середа", "четвер", "п'ятниця"];
  const DAYS_SHORT = ["Пн", "Вт", "Ср", "Чт", "Пт"];
  const DAY_KEYS = ["mon", "tue", "wed", "thu", "fri"];
  const str = (x) => (x == null ? "" : String(x)).trim();
  const arr = (x) => (Array.isArray(x) ? x : x == null || x === "" ? [] : [x]);
  const norm = (s) => str(s).toLowerCase().replace(/[’`ʼ]/g, "'").replace(/\s+/g, " ");
  // «2 А», «2а», «2–А» → «2-а»
  const normCls = (s) => str(s).toLowerCase().replace(/\s+/g, "").replace(/[‐‑‒–—―−]/g, "-").replace(/^(\d+)([^\d-])/, "$1-$2");
  const toMin = (t) => { const m = /^(\d{1,2})[:.](\d{2})$/.exec(str(t)); return m && +m[1] < 24 && +m[2] < 60 ? +m[1] * 60 + +m[2] : null; };
  const toHm = (x) => `${String(Math.floor(x / 60)).padStart(2, "0")}:${String(x % 60).padStart(2, "0")}`;
  const overlap = (a1, a2, b1, b2) => a1 < b2 && b1 < a2;
  // «Петришинець Руслана Михайлівна» → «Петришинець Р. М.»
  const shortName = (n) => { const p = str(n).split(/\s+/); return p.length > 1 ? `${p[0]} ${p.slice(1).map((x) => x.charAt(0) + ".").join(" ")}` : str(n); };
  const gradeOfClass = (name) => { const m = /^\s*(\d{1,2})/.exec(str(name)); return m ? +m[1] : 0; };
  const isNone = (s) => !str(s) || /^—/.test(str(s));

  // «5–9» → {5,…,9}; «1-4, 6» → {1,2,3,4,6}; «усі» чи порожньо → null (для всіх класів)
  function gradesOf(s) {
    const t = str(s).toLowerCase();
    if (!t || /(^|\s)(ус[іi]|всі|all)\b/.test(t)) return null;
    const out = new Set();
    for (const part of t.split(/[,;/]+/)) {
      const m = /(\d{1,2})\s*(?:[‐‑‒–—―−-]|до|\.\.)\s*(\d{1,2})/.exec(part);
      if (m) { for (let g = Math.min(+m[1], +m[2]); g <= Math.max(+m[1], +m[2]); g++) out.add(g); continue; }
      for (const one of part.match(/\d{1,2}/g) || []) out.add(+one);
    }
    return out.size ? out : null;
  }

  // ---------- нормалізація даних ----------
  const bySess = (a, b) => a.day - b.day || a.from.localeCompare(b.from);
  function normSession(x, minutes) {
    const day = Number(x && x.day), f = toMin(x && x.from), t = toMin(x && x.to);
    if (!(day >= 1 && day <= 5) || f == null) return null;
    return { day, from: toHm(f), to: toHm(t != null && t > f ? t : f + (minutes || 45)), place: str(x.place) };
  }
  function normalize(src) {
    const d = src && typeof src === "object" ? src : {};
    const items = arr(d.items).filter((c) => c && str(c.title)).map((c) => {
      const minutes = Math.max(20, Math.min(180, Math.round(Number(c.minutes) || 45)));
      return Object.assign({}, c, {
        title: str(c.title), teacher: str(c.teacher), grades: str(c.grades), place: str(c.place),
        perWeek: Math.max(0, Math.min(5, Math.round(Number(c.perWeek) || 0))), minutes,
        sessions: arr(c.sessions).map((s) => normSession(s, minutes)).filter(Boolean).sort(bySess),
      });
    });
    const gpd = arr(d.gpd).filter((g) => g && typeof g === "object").map((g, i) => {
      const days = [...new Set(arr(g.days).map(Number).filter((x) => x >= 1 && x <= 5))].sort();
      const f = toMin(g.from), t = toMin(g.to);
      return Object.assign({}, g, {
        name: str(g.name) || (arr(g.classes).length ? `ГПД (${arr(g.classes).map(str).join(", ")})` : `ГПД ${i + 1}`),
        classes: arr(g.classes).map(str).filter(Boolean), teacher: str(g.teacher),
        days: days.length ? days : [1, 2, 3, 4, 5], from: f != null ? toHm(f) : "", to: t != null ? toHm(t) : "16:00",
        place: str(g.place), show: g.show !== false,
      });
    });
    return { inSchedule: d.inSchedule !== false, items, gpd };
  }
  // скільки занять на тиждень потрібно гуртку
  const needOf = (c) => c.perWeek || Math.max(1, c.sessions.length);

  // ---------- розклад уроків ----------
  // розклад планувальника (формат data/rozklad.json) → формат schedule.json
  function fromRozklad(rz) {
    const bells = arr(rz && rz.bells).map((b) => (Array.isArray(b) ? [str(b[0]), str(b[1])] : [str(b && b.from), str(b && b.to)]));
    const classes = arr(rz && rz.classes).map((c) => {
      const days = {};
      DAY_KEYS.forEach((k, i) => {
        days[String(i + 1)] = arr(c[k]).map((l) => {
          if (!l || isNone(l.subject) && isNone(l.subject2)) return null;
          const s2 = str(l.subject2);
          return { s: s2 && s2 !== str(l.subject) ? `${isNone(l.subject) ? "—" : str(l.subject)} / ${isNone(s2) ? "—" : s2}` : str(l.subject),
            t: arr(l.teacher).map(str).filter(Boolean), t2: arr(l.teacher2).map(str).filter(Boolean) };
        });
      });
      return { name: str(c.class || c.name), days };
    });
    return { bells, classes };
  }
  // хто й коли зайнятий уроками: клас / вчитель → [день 1..5] → [{ from, to, n, cls, s }]
  function busyOf(T) {
    const bells = arr(T && T.bells), cls = new Map(), tch = new Map();
    const add = (m, k, day, iv) => { if (!m.has(k)) m.set(k, [[], [], [], [], [], []]); m.get(k)[day].push(iv); };
    for (const c of arr(T && T.classes)) {
      for (let day = 1; day <= 5; day++) {
        arr(c.days && c.days[String(day)]).forEach((l, i) => {
          const b = bells[i];
          if (!l || !b) return;
          const f = toMin(b[0]), t = toMin(b[1]);
          if (f == null || t == null) return;
          const parts = String(l.s || "").split(" / ");
          const iv = { from: f, to: t, n: i + 1, cls: c.name, s: str(l.s) };
          if (parts.some((x) => !isNone(x))) add(cls, normCls(c.name), day, iv);
          for (const name of new Set([...arr(l.t), ...arr(l.t2)])) if (str(name)) add(tch, norm(name), day, iv);
        });
      }
    }
    return { cls, tch, classes: arr(T && T.classes).map((c) => c.name) };
  }
  const lessonsOf = (map, key, day) => ((map.get(key) || [])[day] || []);
  // коли в класу закінчуються уроки цього дня (хв) або null — уроків немає
  function lastEnd(busy, className, day) {
    const L = lessonsOf(busy.cls, normCls(className), day);
    return L.length ? Math.max(...L.map((x) => x.to)) : null;
  }
  // початок ГПД цього дня: заданий час або одразу після останнього уроку класів групи
  function gpdStart(g, busy, day) {
    if (toMin(g.from) != null) return toMin(g.from);
    const ends = g.classes.map((c) => lastEnd(busy, c, day)).filter((x) => x != null);
    return ends.length ? Math.max(...ends) : null;
  }

  // ---------- усі заняття тижня ----------
  function activities(d, busy) {
    const out = [];
    d.items.forEach((c, ci) => c.sessions.forEach((s, si) => out.push({
      kind: "club", ci, si, day: s.day, from: toMin(s.from), to: toMin(s.to), title: c.title, teacher: c.teacher,
      place: s.place || c.place, grades: c.grades, show: c.show !== false,
    })));
    d.gpd.forEach((g, gi) => g.days.forEach((day) => {
      const f = gpdStart(g, busy, day), t = toMin(g.to);
      if (f != null && t != null) out.push({ kind: "gpd", gi, day, from: f, to: t, auto: !g.from, title: g.name, teacher: g.teacher, place: g.place, classes: g.classes, show: g.show });
    }));
    return out.sort((a, b) => a.day - b.day || a.from - b.from || a.title.localeCompare(b.title, "uk"));
  }
  // чиє це заняття: клас (за gradesOf / класами ГПД) чи керівник
  function forClass(a, className) {
    if (a.kind === "gpd") return a.classes.some((c) => normCls(c) === normCls(className));
    const g = gradesOf(a.grades);
    return !g || g.has(gradeOfClass(className));
  }
  const forTeacher = (a, name) => !!a.teacher && norm(a.teacher) === norm(name);
  // заняття по днях для перегляду: filter — { cls } або { teacher }; days[1..5]
  function week(d, T, filter) {
    const busy = busyOf(T), days = [[], [], [], [], [], []];
    for (const a of activities(d, busy)) {
      if (filter && filter.cls && !forClass(a, filter.cls)) continue;
      if (filter && filter.teacher && !forTeacher(a, filter.teacher)) continue;
      days[a.day].push(Object.assign({}, a, { fromHm: toHm(a.from), toHm: toHm(a.to) }));
    }
    return days;
  }

  // ---------- перевірка ----------
  function check(src, T) {
    const d = normalize(src), busy = busyOf(T), acts = activities(d, busy), issues = [];
    const when = (a) => `${DAYS[a.day - 1]}, ${toHm(a.from)}–${toHm(a.to)}`;
    const what = (a) => (a.kind === "club" ? `Гурток «${a.title}»` : a.title);
    const ref = (a) => (a.kind === "club" ? { club: a.ci } : { gpd: a.gi });
    for (const a of acts) {
      if (a.to <= a.from) { issues.push({ level: "error", text: `${what(a)} (${when(a)}): кінець не пізніше за початок.`, ref: ref(a) }); continue; }
      // керівник у цей час веде урок
      if (a.teacher) for (const l of lessonsOf(busy.tch, norm(a.teacher), a.day)) {
        if (overlap(a.from, a.to, l.from, l.to)) issues.push({ level: "error", text: `${what(a)} (${when(a)}): ${shortName(a.teacher)} у цей час веде ${l.n}-й урок у ${l.cls} (${toHm(l.from)}–${toHm(l.to)}).`, ref: ref(a) });
      }
      // учні ще на уроках
      if (a.kind === "club") {
        const g = gradesOf(a.grades);
        if (g) {
          const late = busy.classes.filter((c) => g.has(gradeOfClass(c))).map((c) => ({ c, end: lastEnd(busy, c, a.day) })).filter((x) => x.end != null && x.end > a.from);
          if (late.length) issues.push({ level: "warn", text: `${what(a)} (${when(a)}): у ${late.map((x) => x.c).join(", ")} ще уроки (до ${toHm(Math.max(...late.map((x) => x.end)))}).`, ref: ref(a) });
        }
      } else if (!a.auto) {
        const late = a.classes.map((c) => ({ c, end: lastEnd(busy, c, a.day) })).filter((x) => x.end != null && x.end > a.from);
        if (late.length) issues.push({ level: "warn", text: `${what(a)} з ${toHm(a.from)}, а в ${late.map((x) => x.c).join(", ")} у ${DAYS[a.day - 1]} уроки до ${toHm(Math.max(...late.map((x) => x.end)))}. Можна залишити «З» порожнім — ГПД почнеться одразу після уроків.`, ref: ref(a) });
      }
    }
    // накладки між заняттями: той самий керівник чи те саме приміщення
    for (let i = 0; i < acts.length; i++) for (let j = i + 1; j < acts.length; j++) {
      const a = acts[i], b = acts[j];
      if (a.day !== b.day || !overlap(a.from, a.to, b.from, b.to)) continue;
      if (a.teacher && b.teacher && norm(a.teacher) === norm(b.teacher)) issues.push({ level: "error", text: `${shortName(a.teacher)}: «${a.title}» і «${b.title}» одночасно (${DAYS[a.day - 1]}, ${toHm(Math.max(a.from, b.from))}–${toHm(Math.min(a.to, b.to))}).`, ref: ref(b) });
      else if (a.place && b.place && norm(a.place) === norm(b.place)) issues.push({ level: "warn", text: `${a.place}: «${a.title}» і «${b.title}» одночасно (${DAYS[a.day - 1]}, ${toHm(Math.max(a.from, b.from))}–${toHm(Math.min(a.to, b.to))}).`, ref: ref(b) });
    }
    d.items.forEach((c, ci) => {
      const need = needOf(c);
      if (c.sessions.length < need) issues.push({ level: "warn", text: `Гурток «${c.title}»: розставлено ${c.sessions.length} з ${need} ${need === 1 ? "заняття" : "занять"} на тиждень.`, ref: { club: ci } });
      const days = c.sessions.map((s) => s.day);
      if (new Set(days).size < days.length) issues.push({ level: "info", text: `Гурток «${c.title}»: кілька занять в один день.`, ref: { club: ci } });
      if (!c.teacher) issues.push({ level: "info", text: `Гурток «${c.title}»: не вказано керівника — накладки з його уроками не перевіряються.`, ref: { club: ci } });
    });
    d.gpd.forEach((g, gi) => {
      if (!g.classes.length) issues.push({ level: "warn", text: `${g.name}: не вибрано класів.`, ref: { gpd: gi } });
      if (!g.teacher) issues.push({ level: "info", text: `${g.name}: не вказано вихователя.`, ref: { gpd: gi } });
      for (const day of g.days) if (g.classes.length && gpdStart(g, busy, day) == null) issues.push({ level: "info", text: `${g.name}: у ${DAYS[day - 1]} у класів групи немає уроків — вкажіть час початку.`, ref: { gpd: gi } });
    });
    const rank = { error: 0, warn: 1, info: 2 };
    return issues.sort((a, b) => rank[a.level] - rank[b.level]);
  }

  // ---------- автоматична розстановка ----------
  // Гурткам, яким бракує занять, добирає час: після уроків учасників (класи з «Для кого»), без накладок з уроками й іншими
  // заняттями керівника та з іншими заняттями в тому самому приміщенні; дні — не підряд, якщо можна.
  // o: { earliest: "12:00", latest: "18:00", gap: 10 (хв перерви), step: 5, only: [індекси гуртків] }
  function place(src, T, o) {
    o = Object.assign({ earliest: "12:00", latest: "18:00", gap: 10, step: 5 }, o || {});
    const d = normalize(src), busy = busyOf(T), placed = [], failed = [];
    const E = toMin(o.earliest) || 720, LT = toMin(o.latest) || 1080, gap = o.gap, step = Math.max(1, o.step);
    d.items.forEach((c, ci) => {
      if (o.only && !o.only.includes(ci)) return;
      const need = needOf(c) - c.sessions.length;
      if (need <= 0) return;
      const g = gradesOf(c.grades);
      const classes = busy.classes.filter((k) => !g || g.has(gradeOfClass(k)));
      const tl = (day) => (c.teacher ? lessonsOf(busy.tch, norm(c.teacher), day) : []);
      const opts = [];
      for (let day = 1; day <= 5; day++) {
        if (c.sessions.some((s) => s.day === day)) continue;
        const acts = activities(d, busy).filter((a) => a.day === day);
        let s = Math.max(E, ...classes.map((k) => (lastEnd(busy, k, day) || 0) + gap));
        s = Math.ceil(s / step) * step;
        for (; s + c.minutes <= LT; s += step) {
          const e = s + c.minutes;
          if (tl(day).some((l) => overlap(s - gap, e + gap, l.from, l.to))) continue;
          if (acts.some((a) => overlap(s, e, a.from, a.to) && ((c.teacher && a.teacher && norm(a.teacher) === norm(c.teacher)) || (c.place && a.place && norm(a.place) === norm(c.place))))) continue;
          opts.push({ day, s });
          break;
        }
      }
      // скільки занять уже стоїть цього дня в тих самих класів — щоб гуртки розходилися по різних днях
      const crowd = (day) => activities(d, busy).filter((a) => a.day === day && a.kind === "club" && (() => { const h = gradesOf(a.grades); return !g || !h || [...g].some((x) => h.has(x)); })()).length;
      // найкращий набір днів: раніше закінчитися, не підряд і не там, де вже багато гуртків
      let best = null;
      const taken = c.sessions.map((x) => x.day);
      const combos = (list, k, start, cur, out) => { if (cur.length === k) { out.push(cur.slice()); return; } for (let i = start; i < list.length; i++) { cur.push(list[i]); combos(list, k, i + 1, cur, out); cur.pop(); } return out; };
      for (const set of combos(opts, Math.min(need, opts.length), 0, [], [])) {
        const days = set.map((x) => x.day).concat(taken).sort();
        let adj = 0;
        for (let i = 1; i < days.length; i++) if (days[i] - days[i - 1] === 1) adj++;
        const score = set.reduce((a, x) => a + x.s + crowd(x.day) * 40, 0) + adj * 90;
        if (!best || score < best.score) best = { set, score };
      }
      const got = best ? best.set : [];
      for (const x of got) {
        const sess = { day: x.day, from: toHm(x.s), to: toHm(x.s + c.minutes), place: c.place };
        c.sessions.push(sess);
        placed.push({ club: c.title, day: x.day, from: sess.from, to: sess.to });
      }
      c.sessions.sort(bySess);
      if (got.length < need) failed.push({ club: c.title, need, got: got.length });
    });
    return { data: d, placed, failed };
  }

  // ---------- запис у clubs.json сайту ----------
  // base — теперішній clubs.json (фото, описи, досягнення лишаються); гуртки зіставляються за назвою.
  // Гуртки, яких немає в d, на сайті лишаються (прибрати їх можна в адмін-панелі).
  function toSite(base, src) {
    const b = base && typeof base === "object" ? base : {}, d = normalize(src);
    const sess = (s) => ({ day: s.day, from: s.from, to: s.to, place: s.place });
    const mine = new Map(d.items.map((c) => [norm(c.title), c]));
    const items = arr(b.items).map((c) => {
      const m = c && mine.get(norm(c.title));
      if (!m) return c;
      mine.delete(norm(c.title));
      return Object.assign({}, c, { teacher: m.teacher, grades: m.grades, perWeek: m.perWeek, minutes: m.minutes, sessions: m.sessions.map(sess) });
    });
    for (const m of mine.values()) items.push({ title: m.title, area: str(m.area), short: str(m.short), teacher: m.teacher, grades: m.grades, when: "", place: m.place, description: str(m.description), photo: "", gallery: [], achievements: [], show: m.show !== false, perWeek: m.perWeek, minutes: m.minutes, sessions: m.sessions.map(sess) });
    const gpd = d.gpd.map((g) => ({ name: g.name, classes: g.classes, teacher: g.teacher, days: g.days, from: g.from, to: g.to, place: g.place, show: g.show }));
    return Object.assign({}, b, { inSchedule: d.inSchedule, items, gpd });
  }

  // «вівторок, четвер · 14:30–15:15» / «Пн 14:30–15:15, Ср 15:00–15:45»
  function sessionsText(sessions, short) {
    const S = arr(sessions).map((s) => normSession(s)).filter(Boolean).sort(bySess);
    if (!S.length) return "";
    const names = short ? DAYS_SHORT : DAYS;
    if (S.every((s) => s.from === S[0].from && s.to === S[0].to)) return `${S.map((s) => names[s.day - 1]).join(", ")} · ${S[0].from}–${S[0].to}`;
    return S.map((s) => `${names[s.day - 1]} ${s.from}–${s.to}`).join(", ");
  }

  return { DAYS, DAYS_SHORT, norm, normCls, toMin, toHm, gradesOf, gradeOfClass, shortName, normalize, needOf, fromRozklad, busyOf, lastEnd, gpdStart, activities, forClass, forTeacher, week, check, place, toSite, sessionsText };
});
