/*
 * Планувальник розкладу: дані проєкту, імпорт з сайту, перевірка, підготовка задачі для solver.js,
 * експорт у data/rozklad.json (формат адмін-панелі сайту) і CSV, чернетка на наступний рік.
 * Працює і в браузері (window.PlannerModel), і в Node (require).
 *
 * Проєкт (JSON-файл, який зберігає планувальник):
 * {
 *   format: "kushnytsia-planner", version: 1, name,
 *   settings: { days, periods, teacherMax, method (true/false), timeLimit (с), weights: { gap, method, bal, shape, rep, hardSubj, single, undes, tmax, dbl } — множники 0…4,
 *               print: { approve, school, position, director, title — гриф «ЗАТВЕРДЖУЮ» на друкованому розкладі;
 *                        teacher, room — що писати в клітинках зведеного розкладу, крім предмета;
 *                        color: "none" | "days" — кольорові дні | "full" — ще й клітинки: за групою предметів (SUBJECT_GROUPS), у вчителів — за паралеллю;
 *                        kinds: { overview | classes | teachers | matrix: — окремо для кожного виду друку
 *                          { levels: ["primary"|"basic"|"senior"|"other"] — які ланки (порожньо — усі), split — кожна ланка на окремих аркушах,
 *                            perPage — розкладів на аркуші (1, 2, 4), paper: "a4" | "a3" | плакат з аркушів A4 (ключ POSTERS),
 *                            orient: "auto" (як краще вміщується) | "land" | "port" } } } },
 *   site:     { bells: [{from,to}], terms, holidays, firstVariant, director } — дзвінки тощо переносяться в експорт для сайту,
 *   classes:  [{ id, name, maxDay, start (номер першого уроку, 1), head (класний керівник) }],
 *   subjects: [{ id, name, short, hard (складний), room (id кабінету за замовчуванням),
 *                days: [день з нуля] — заброньовані дні: предмет ставиться лише в ці дні (порожньо — будь-який день),
 *                periods: [урок з нуля] — і лише на ці уроки (порожньо — будь-який урок) }],
 *   teachers: [{ id, name, role, method: "auto"|"none"|"0".."5", maxDay (бажаний максимум уроків на день), avail: { "день.урок": 1 небажано | 2 не може } }],
 *   rooms:    [{ id, name, cap (скільки класів чи груп одночасно), owner (id відповідального вчителя — туди його уроки) }],
 *   load:     [{ id, classes: [id], subject: id, teachers: [id], hours, block, double, rooms: [id], pair, auto }],
 *   timetable:{ slots: { ключ_уроку: слот }, locked: [ключ], at }
 * }
 * Рядок навантаження = предмет у класі (або кількох класах разом) з вчителем і годинами на тиждень.
 *  - Кілька вчителів у рядку — клас ділиться на групи, групи вчаться одночасно (напр. інформатика).
 *  - Однаковий «блок» у кількох рядках тих самих класів — уроки йдуть одночасно паралельними групами
 *    (англійська/німецька; профільні предмети 10–12 класів; вибіркові курси з кількох класів).
 *  - Кілька класів у рядку без блоку — об'єднані класи (потік): один вчитель для всіх.
 *  - Години 0,5 / 1,5 … — урок «через тиждень»: половинки в класі ставляться в пару (чергування тижнів).
 *    Поле pair: однакова мітка в двох рядках класу — ці половинки в парі; «—» — половинка без пари.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.PlannerModel = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const DAY_NAMES = ["Понеділок", "Вівторок", "Середа", "Четвер", "П'ятниця", "Субота"];
  const DAY_SHORT = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб"];
  const DAY_KEYS = ["mon", "tue", "wed", "thu", "fri", "sat"];
  const NONE_SUBJECT = "— немає уроку";
  const WEIGHT_KEYS = ["gap", "method", "bal", "shape", "rep", "hardSubj", "single", "undes", "tmax", "dbl"];
  const BASE_WEIGHTS = { gap: 6, method: 40, methodStep: 4, bal: 4, shape: 3, rep: 60, hardSubj: 1.5, single: 4, undes: 8, tmax: 10, dbl: 12 };
  // Допустиме тижневе навантаження (години без фізичної культури) за класами — санітарний регламент, додаток 8
  const WEEK_LIMIT = { 5: [0, 20, 22, 23, 23, 28, 31, 32, 33, 33, 33, 33, 33], 6: [0, 22.5, 23, 24, 24, 30, 32, 34, 35, 36, 36, 36, 36] };
  const PE_RE = /^фізична культура/i;
  const DEFAULT_BELLS = [["08:00", "08:45"], ["08:50", "09:35"], ["09:40", "10:25"], ["10:50", "11:35"], ["12:00", "12:45"], ["12:50", "13:35"], ["13:40", "14:25"], ["14:30", "15:15"]]
    .map(([from, to]) => ({ from, to }));
  // Предмети, які зазвичай вважають складними (їх краще ставити на 2–4 уроки).
  const HARD_RE = /^(математика|алгебра|геометрія|українська мова|англійська|німецька|французька|іноземна мова|фізика|хімія|інформатика)/i;
  const SHORT = {
    "українська мова": "Укр. мова", "українська література": "Укр. літ.", "зарубіжна література": "Зар. літ.",
    "математика": "Матем.", "алгебра": "Алгебра", "геометрія": "Геометр.", "англійська мова": "Англ. мова",
    "німецька мова": "Нім. мова", "іноземна мова": "Ін. мова", "іноземна мова i": "Ін. мова I", "іноземна мова ii": "Ін. мова II",
    "інформатика": "Інформ.", "фізична культура": "Фізк-ра", "я досліджую світ": "ЯДС", "дизайн і технології": "Диз. і техн.",
    "здоров'я, безпека та добробут": "ЗБД", "образотворче мистецтво": "Обр. мист.", "музичне мистецтво": "Муз. мист.",
    "мистецтво": "Мистецтво", "громадянська освіта": "Гром. осв.", "християнська етика": "Хр. етика",
    "фінансова грамотність": "Фін. грам.", "трудове навчання": "Труд. навч.", "природознавство": "Природозн.",
    "правознавство": "Правозн.", "історія": "Історія", "географія": "Географ.", "біологія": "Біологія",
    "фізика": "Фізика", "хімія": "Хімія", "астрономія": "Астрон.", "захист україни": "Захист Укр.",
    "технології": "Технол.", "історія україни": "Іст. Укр.", "всесвітня історія": "Всесв. іст.",
    "літературне читання": "Літ. читання", "навчання грамоти": "Навч. грам.", "пізнаємо природу": "Пізн. прир.",
    "досліджуємо історію і суспільство": "Іст. і сусп.", "вступ до історії україни та громадянської освіти": "Вступ до іст.",
    "основи здоров'я": "Осн. здор.", "етика": "Етика",
  };

  const str = (x) => String(x == null ? "" : x).trim();
  const low = (x) => str(x).toLowerCase().replace(/[’ʼ`]/g, "'");
  const isNone = (s) => /^[—–-]/.test(str(s));
  const uniq = (a) => [...new Set(a)];
  // 1 урок, 2 уроки, 5 уроків
  const plural = (n, one, few, many) => { const a = Math.abs(n) % 100, b = a % 10; return a > 10 && a < 20 ? many : b === 1 ? one : b >= 2 && b <= 4 ? few : many; };
  let idSeq = 0;
  const newId = (p) => p + Date.now().toString(36).slice(-4) + (idSeq++).toString(36) + Math.random().toString(36).slice(2, 5);

  // ---------- назви ----------
  // «5-А», «5 а», «5а» → { grade: 5, letter: "А" }
  function parseClassName(name) {
    const m = /^\s*(\d{1,2})\s*[-–— ]?\s*([А-ЯҐЄІЇа-яґєії]?)\s*(.*)$/.exec(str(name));
    if (!m) return { grade: 0, letter: "", rest: str(name) };
    return { grade: Number(m[1]), letter: m[2].toUpperCase(), rest: m[3] };
  }
  function normClassName(name) {
    const p = parseClassName(name);
    if (!p.grade) return str(name);
    return p.letter ? `${p.grade}-${p.letter}${p.rest ? " " + p.rest : ""}` : `${p.grade}${p.rest ? " " + p.rest : ""}`;
  }
  // Ланки школи: окремий друк для різних учительських. Клас без номера (не розпізнано) — "" (друкується як «Інші класи»).
  const PRINT_KINDS = ["overview", "classes", "teachers", "matrix"];
  const LEVELS = [
    { id: "primary", name: "Початкова школа", from: 1, to: 4 },
    { id: "basic", name: "Середня школа", from: 5, to: 9 },
    { id: "senior", name: "Старша профільна школа", from: 10, to: 12 },
  ];
  function levelOf(name) {
    const g = parseClassName(name).grade;
    const l = LEVELS.find((x) => g >= x.from && g <= x.to);
    return l ? l.id : "";
  }
  // ---------- групи предметів ----------
  // Для кольорів у друці: понад 30 предметів око за кольором не розрізнить, а 8 груп — так. Порядок — як у поясненні кольорів;
  // предмет потрапляє в першу групу, що підходить за назвою. Самі кольори — у planner.css (--ukr — смужка, --ukr-t — фон …).
  const SUBJECT_GROUPS = [
    { id: "ukr", name: "мова й література", re: /українська (мова|літ)|літератур|читання|навчання грамоти|письмо|риторик/i },
    { id: "for", name: "іноземні мови", re: /іноземн|англійськ|німецьк|французьк|польськ|угорськ|словацьк|румунськ|іспанськ/i },
    { id: "math", name: "математика", re: /математик|алгебр|геометр/i },
    { id: "nat", name: "природничі", re: /досліджую світ|природ|біолог|екологі|географ|^фізика|хімі|астроном|довкілля/i },
    { id: "soc", name: "історія, суспільство", re: /істор|громадянськ|суспільств|правознав|^право|фінансов|підприємниц|економік|етик|христ|філософ|психолог/i },
    { id: "tech", name: "технології, інформатика", re: /інформатик|технолог|трудов|креслен|робототех|програмуван/i },
    { id: "art", name: "мистецтво", re: /мистецтв|музичн|музика|образотвор|театр|драматург/i },
    { id: "pe", name: "спорт, здоров'я", re: /фізична культура|фізкультур|здоров|безпек|захист (україни|вітчизни)|хореограф/i },
  ];
  const subjectGroup = (name) => { const n = str(name).replace(/[’ʼ`]/g, "'"); return SUBJECT_GROUPS.find((g) => g.re.test(n)) || null; };

  // ---------- плакат з аркушів A4 ----------
  // Принтера A3 немає — великий розклад друкують частинами на A4 і склеюють. На кожному аркуші білі поля edge (до краю принтер не друкує).
  // Наступний аркуш (праворуч чи нижче) обрізають по пунктиру зліва (зверху) й клеять на біле поле попереднього, тож поля не зменшують плаката.
  // lap — смужка малюнка, що повторюється під наступним аркушем: неточний зріз не лишить білої щілини. Усе в міліметрах.
  const POSTERS = { a3x2: { name: "A3", sheets: 2 }, a2x4: { name: "A2", sheets: 4 }, a1x8: { name: "A1", sheets: 8 } };
  const TILE = { edge: 10, lap: 4 };
  // Сітка аркушів для плаката key орієнтації orient ("land" | "port"):
  // { cols, rows, tile — орієнтація аркушів A4, sheet: [ш, в] аркуша, view: [ш, в] — частина малюнка на аркуші,
  //   step: [x, y] — зсув малюнка від аркуша до аркуша, w, h — розмір малюнка, W, H — розмір склеєного плаката з полями }
  function posterGrid(key, orient) {
    const n = POSTERS[key].sheets, land = orient !== "port";
    const long = n === 8 ? 4 : 2, short = n / long; // довга сторона плаката — 2 чи 4 аркуші
    const cols = land ? long : short, rows = land ? short : long;
    // A2 (2 × 2) — з аркушів тієї ж орієнтації; A3 (2 × 1) і A1 (4 × 2) — протилежної
    const tile = (n === 4) === land ? "land" : "port";
    const sheet = tile === "land" ? [297, 210] : [210, 297];
    const view = sheet.map((x) => x - 2 * TILE.edge), step = view.map((x) => x - TILE.lap);
    const w = (cols - 1) * step[0] + view[0], h = (rows - 1) * step[1] + view[1];
    return { cols, rows, tile, sheet, view, step, w, h, W: w + 2 * TILE.edge, H: h + 2 * TILE.edge };
  }
  function classSort(a, b) {
    const x = parseClassName(a.name), y = parseClassName(b.name);
    return x.grade - y.grade || x.letter.localeCompare(y.letter, "uk") || a.name.localeCompare(b.name, "uk");
  }
  // «Гецко Марія Михайлівна» → «Гецко М. М.»
  function shortName(name) {
    const w = str(name).split(/\s+/).filter(Boolean);
    if (w.length < 2) return str(name);
    return w[0] + " " + w.slice(1).map((x) => x.charAt(0).toUpperCase() + ".").join(" ");
  }
  function subjectShort(subj) {
    if (!subj) return "";
    if (subj.short) return subj.short;
    const k = low(subj.name);
    if (SHORT[k]) return SHORT[k];
    if (subj.name.length <= 14) return subj.name;
    // «Основи природничих наук» → «Осн. прир. наук»: слова, крім останнього, — до трьох літер
    const w = subj.name.split(/\s+/);
    if (w.length > 1) { const s = w.slice(0, -1).map((x) => (x.length > 4 ? x.slice(0, 3) + "." : x)).concat(w[w.length - 1]).join(" "); if (s.length <= 16) return s; }
    return subj.name.slice(0, 12) + "…";
  }

  // ---------- проєкт ----------
  function newProject(name) {
    return {
      format: "kushnytsia-planner", version: 1, name: name || "Новий розклад",
      settings: { days: 5, periods: 8, teacherMax: 7, method: true, timeLimit: 30, weights: Object.fromEntries(WEIGHT_KEYS.map((k) => [k, 1])) },
      site: { bells: DEFAULT_BELLS.slice(), terms: [], holidays: [], firstVariant: 1 },
      classes: [], subjects: [], teachers: [], rooms: [], load: [],
      timetable: { slots: {}, locked: [], at: "" },
    };
  }

  // Доповнює відсутні поля, прибирає биті посилання. Повертає той самий об'єкт.
  function normalize(p) {
    const d = newProject();
    p.format = "kushnytsia-planner"; p.version = 1;
    p.name = str(p.name) || d.name;
    p.settings = Object.assign({}, d.settings, p.settings || {});
    p.settings.weights = Object.assign({}, d.settings.weights, (p.settings && p.settings.weights) || {});
    const pr = Object.assign({ approve: true, school: "", position: "Директор", director: "", title: "" }, p.settings.print || {});
    const kinds = {};
    for (const k of PRINT_KINDS) {
      const x = (pr.kinds && pr.kinds[k]) || {};
      kinds[k] = {
        levels: (Array.isArray(x.levels) ? x.levels : []).filter((v, i, a) => (v === "other" || LEVELS.some((l) => l.id === v)) && a.indexOf(v) === i),
        split: x.split !== false, perPage: [1, 2, 4].includes(Number(x.perPage)) ? Number(x.perPage) : 1,
        paper: x.paper === "a3" || Object.prototype.hasOwnProperty.call(POSTERS, x.paper) ? x.paper : "a4", orient: ["land", "port"].includes(x.orient) ? x.orient : "auto",
      };
    }
    p.settings.print = {
      approve: pr.approve !== false, school: str(pr.school), position: str(pr.position) || "Директор", director: str(pr.director), title: str(pr.title),
      teacher: pr.teacher !== false, room: !!pr.room, color: ["days", "full"].includes(pr.color) ? pr.color : "none", kinds,
    };
    p.settings.days = Math.min(6, Math.max(1, Number(p.settings.days) || 5));
    p.settings.periods = Math.min(12, Math.max(1, Number(p.settings.periods) || 8));
    p.site = Object.assign({}, d.site, p.site || {});
    for (const k of ["classes", "subjects", "teachers", "rooms", "load"]) if (!Array.isArray(p[k])) p[k] = [];
    const fix = (arr, pre) => { const seen = new Set(); for (const x of arr) { if (!x.id || seen.has(x.id)) x.id = newId(pre); seen.add(x.id); x.name = str(x.name); } };
    fix(p.classes, "c"); fix(p.subjects, "s"); fix(p.teachers, "t"); fix(p.rooms, "r");
    for (const c of p.classes) { c.maxDay = Number(c.maxDay) || 0; c.start = Number(c.start) || 1; c.head = str(c.head); }
    const idx = (a, n) => (Array.isArray(a) ? uniq(a.map(Number).filter((x) => Number.isInteger(x) && x >= 0 && x < n)).sort((x, y) => x - y) : []);
    for (const s of p.subjects) { s.hard = !!s.hard; s.short = str(s.short); s.room = str(s.room); s.days = idx(s.days, 6); s.periods = idx(s.periods, 12); }
    for (const t of p.teachers) { t.role = str(t.role); t.method = t.method == null || t.method === "" ? "auto" : String(t.method); t.maxDay = Number(t.maxDay) || 0; if (!t.avail || typeof t.avail !== "object") t.avail = {}; }
    for (const r of p.rooms) r.cap = Math.max(1, Number(r.cap) || 1);
    const cid = new Set(p.classes.map((x) => x.id)), sid = new Set(p.subjects.map((x) => x.id)), tid = new Set(p.teachers.map((x) => x.id)), rid = new Set(p.rooms.map((x) => x.id));
    for (const r of p.rooms) r.owner = r.owner && tid.has(r.owner) ? r.owner : "";
    const seen = new Set();
    for (const l of p.load) {
      if (!l.id || seen.has(l.id)) l.id = newId("l");
      seen.add(l.id);
      l.classes = uniq((l.classes || []).filter((x) => cid.has(x)));
      l.teachers = (l.teachers || []).filter((x) => tid.has(x));
      l.rooms = (l.rooms || []).filter((x) => rid.has(x));
      if (!sid.has(l.subject)) l.subject = "";
      l.hours = Math.round((Number(String(l.hours).replace(",", ".")) || 0) * 2) / 2;
      l.block = str(l.block); l.pair = str(l.pair); l.double = !!l.double; l.auto = !!l.auto;
    }
    p.timetable = Object.assign({ slots: {}, locked: [], at: "" }, p.timetable || {});
    if (!p.timetable.slots || typeof p.timetable.slots !== "object") p.timetable.slots = {};
    if (!Array.isArray(p.timetable.locked)) p.timetable.locked = [];
    return p;
  }

  const byId = (arr) => new Map(arr.map((x) => [x.id, x]));

  function findOrAdd(arr, name, pre, extra) {
    const n = str(name);
    const k = low(n);
    let x = arr.find((y) => low(y.name) === k);
    if (!x) { x = Object.assign({ id: newId(pre), name: n }, extra || {}); arr.push(x); }
    return x;
  }
  function addSubject(p, name) { return findOrAdd(p.subjects, name, "s", { hard: HARD_RE.test(str(name)), short: "", room: "", days: [], periods: [] }); }
  function addClass(p, name) {
    const n = normClassName(name);
    const k = low(n);
    let c = p.classes.find((y) => low(y.name) === k || low(normClassName(y.name)) === k);
    if (!c) { c = { id: newId("c"), name: n, maxDay: 0, start: 1, head: "" }; p.classes.push(c); }
    return c;
  }
  function addRoom(p, name) { return findOrAdd(p.rooms, name, "r", { cap: 1 }); }

  // Пошук вчителя за ПІБ або «Прізвище І. П.»; створює, якщо create.
  function findTeacher(p, name, create) {
    const n = str(name).replace(/\s+/g, " ");
    if (!n) return null;
    const k = low(n);
    let t = p.teachers.find((x) => low(x.name) === k);
    if (t) return t;
    const w = k.replace(/\./g, ". ").split(/\s+/).filter(Boolean);
    const sur = w[0], ini = w.slice(1).map((x) => x.charAt(0)).join("");
    const cands = p.teachers.filter((x) => {
      const y = low(x.name).split(/\s+/);
      if (y[0] !== sur) return false;
      const yi = y.slice(1).map((z) => z.charAt(0)).join("");
      return !ini || yi.startsWith(ini);
    });
    if (cands.length === 1) return cands[0];
    if (!create) return null;
    t = { id: newId("t"), name: n, role: "", method: "auto", maxDay: 0, avail: {} };
    p.teachers.push(t);
    return t;
  }

  // ---------- імпорт з сайту ----------
  // data: { rozklad (data/rozklad.json), subjects (data/subjects.json), teachers (data/teachers.json),
  //         rooms (data/rooms.json), staff (staff.json), classesInfo (classes.json), cabinets (cabinets.json) } — усе необов'язкове, крім rozklad.
  // Кабінети уроків беруться з теперішнього розкладу (кабінет кожної групи), місткість кабінету — скільки класів чи груп
  // там буває одночасно, відповідальні вчителі — з розділу «Кабінети й напрями».
  const GENERIC_ROOM = /свій клас|вільн/i;
  const arrOf = (v) => (Array.isArray(v) ? v : v ? [v] : []);
  const roomName = (x) => str(x).replace(/,/g, " ").replace(/\s+/g, " ");
  function fromSite(data) {
    const p = newProject("Розклад з сайту");
    const rz = data.rozklad || {};
    if (Array.isArray(rz.bells) && rz.bells.length) p.site.bells = rz.bells.map((b) => ({ from: str(b.from), to: str(b.to) }));
    p.site.terms = Array.isArray(rz.terms) ? rz.terms : [];
    p.site.holidays = Array.isArray(rz.holidays) ? rz.holidays : [];
    p.site.firstVariant = Number(rz.firstVariant) === 2 ? 2 : 1;
    p.settings.periods = Math.max(p.site.bells.length || 8, 6);

    const roles = new Map();
    const walk = (x) => {
      if (Array.isArray(x)) x.forEach(walk);
      else if (x && typeof x === "object") {
        if (x.name && (x.role || x.position)) roles.set(low(x.name), str(x.role || x.position) + (x.subjects ? ", " + str(x.subjects) : ""));
        // директор — для грифа «ЗАТВЕРДЖУЮ» на друкованому розкладі
        if (x.name && /^директор/i.test(str(x.role || x.position))) p.site.director = str(x.name);
        Object.values(x).forEach((v) => { if (v && typeof v === "object") walk(v); });
      }
    };
    if (data.staff) walk(data.staff);

    for (const n of (data.subjects && data.subjects.subjects) || []) if (str(n) && !isNone(n)) addSubject(p, n);
    for (const n of (data.teachers && data.teachers.teachers) || []) {
      if (!str(n)) continue;
      const t = findTeacher(p, n, true);
      t.role = roles.get(low(n)) || t.role || "";
      if (/початков/i.test(t.role)) t.method = "none";
    }
    if (data.rooms) for (const n of [...(data.rooms.rooms || []), ...(data.rooms.extra || [])]) if (str(n)) addRoom(p, n);
    for (const it of (data.cabinets && data.cabinets.items) || []) {
      const name = roomName(it.scheduleRoom) || roomName(it.title) || (roomName(it.room) ? "Кабінет " + roomName(it.room) : "");
      if (!name) continue;
      const r = addRoom(p, name), t = str(it.teacher) ? findTeacher(p, it.teacher, false) : null;
      if (t) r.owner = t.id;
    }

    const heads = new Map();
    for (const c of (data.classesInfo && data.classesInfo.items) || []) if (str(c.teacher)) heads.set(low(normClassName(c.name)), str(c.teacher));

    for (const c of rz.classes || []) {
      const cls = addClass(p, c.class);
      cls.head = heads.get(low(cls.name)) || "";
      const tally = new Map(); // предмет → { hours, teachers: Map(key → {list, n}) }
      const alt = [];
      const add = (subj, h, teachers, rooms) => {
        const s = addSubject(p, subj);
        let x = tally.get(s.id);
        if (!x) { x = { hours: 0, tk: new Map(), rk: new Map() }; tally.set(s.id, x); }
        x.hours += h;
        const ts = (teachers || []).map((n) => findTeacher(p, n, true)).filter(Boolean);
        const ids = uniq(ts.map((t) => t.id));
        if (ids.length) {
          const key = ids.join(",");
          const e = x.tk.get(key) || { ids, n: 0 };
          e.n += h; x.tk.set(key, e);
        }
        // кабінет кожного вчителя (кабінети груп — у тому самому порядку, що й учителі)
        const rs = arrOf(rooms).map(roomName).filter(Boolean);
        ts.forEach((t, i) => {
          const rn = rs.length === ts.length ? rs[i] : rs.length === 1 ? rs[0] : "";
          if (!rn) return;
          const m = x.rk.get(t.id) || new Map();
          m.set(rn, (m.get(rn) || 0) + h);
          x.rk.set(t.id, m);
        });
        return s.id;
      };
      for (const dk of DAY_KEYS) {
        for (const l of c[dk] || []) {
          if (!l) continue;
          const a = str(l.subject), b = str(l.subject2);
          const ta = Array.isArray(l.teacher) ? l.teacher : l.teacher ? [l.teacher] : [];
          const tb0 = Array.isArray(l.teacher2) ? l.teacher2 : l.teacher2 ? [l.teacher2] : [];
          const ra = arrOf(l.room), rb = arrOf(l.room2).length ? arrOf(l.room2) : ra;
          if (!b || b === a) { if (a && !isNone(a)) add(a, 1, ta, ra); continue; }
          const sa = a && !isNone(a) ? add(a, 0.5, ta, ra) : null;
          const sb = b && !isNone(b) ? add(b, 0.5, tb0.length ? tb0 : ta, rb) : null;
          alt.push([sa, sb]);
        }
      }
      const rows = new Map();
      for (const [sid, x] of tally) {
        if (x.hours <= 0) continue;
        let best = null;
        for (const e of x.tk.values()) if (!best || e.n > best.n) best = e;
        // кабінети — лише якщо відомі для всіх груп (інакше — свій клас)
        const rn = best ? best.ids.map((tid) => { let bn = "", bc = 0; for (const [n, c] of x.rk.get(tid) || []) if (c > bc) { bn = n; bc = c; } return bn; }) : [];
        const rooms = rn.length && rn.every(Boolean) ? rn.map((n) => addRoom(p, n).id) : [];
        const row = { id: newId("l"), classes: [cls.id], subject: sid, teachers: best ? best.ids.slice() : [], hours: x.hours, block: "", double: false, rooms, pair: "", auto: false };
        rows.set(sid, row);
        p.load.push(row);
      }
      // зберегти пари чергування такими, як на сайті
      let n = 0;
      for (const [sa, sb] of alt) {
        const ra = sa && rows.get(sa), rb = sb && rows.get(sb);
        const half = (r) => r && r.hours % 1 !== 0 && !r.pair;
        if (ra && rb && half(ra) && half(rb)) { n++; ra.pair = rb.pair = "ч" + n; }
        else if (ra && !sb && half(ra)) ra.pair = "—";
        else if (rb && !sa && half(rb)) rb.pair = "—";
      }
    }
    // місткість кабінетів: скільки класів чи груп бувають там одночасно (з урахуванням тижнів «через тиждень»)
    const seen = new Map();
    for (const c of rz.classes || []) DAY_KEYS.forEach((dk, d) => (c[dk] || []).forEach((l, i) => {
      if (!l) return;
      const s1 = str(l.subject), s2 = str(l.subject2);
      const w1 = s1 && !isNone(s1) ? arrOf(l.room).map(roomName).filter(Boolean) : [];
      const w2 = !s2 ? w1 : isNone(s2) ? [] : (arrOf(l.room2).length ? arrOf(l.room2) : arrOf(l.room)).map(roomName).filter(Boolean);
      [w1, w2].forEach((rs, w) => rs.forEach((n) => { const k = low(n) + "|" + d + "|" + i + "|" + w; seen.set(k, (seen.get(k) || 0) + 1); }));
    }));
    const maxUse = new Map();
    for (const [k, v] of seen) { const n = k.split("|")[0]; maxUse.set(n, Math.max(maxUse.get(n) || 0, v)); }
    for (const r of p.rooms) r.cap = GENERIC_ROOM.test(r.name) ? 99 : Math.max(r.cap || 1, maxUse.get(low(r.name)) || 1);
    splitCombined(p);
    for (const c of p.classes) c.maxDay = defaultMaxDay(p, c);
    p.classes.sort(classSort);
    normalize(p);
    return p;
  }

  // ---------- підказка вчителів за посадами ----------
  const FAMILIES = [
    { subj: /^українськ/i, role: /україн/i },
    { subj: /^(математика|алгебра|геометрія)/i, role: /математ/i },
    { subj: /^(англійська|іноземна мова( i| 1)?$)/i, role: /англ/i },
    { subj: /^(німецька|іноземна мова (ii|2))/i, role: /німец/i },
    { subj: /^французьк/i, role: /француз/i },
    { subj: /^зарубіжна/i, role: /зарубіж/i },
    { subj: /^інформатика/i, role: /інформатик/i },
    { subj: /^(фізика|астрономія)/i, role: /фізик/i },
    { subj: /^хімія/i, role: /хімі/i },
    { subj: /^(біологія|природознавство|пізнаємо природу)/i, role: /біолог/i },
    { subj: /^географ/i, role: /географ/i },
    { subj: /^(історія|громадянська|правознавство|всесвітня історія)/i, role: /істор/i },
    { subj: /^(образотворче мистецтво|мистецтво)$/i, role: /образотвор|мистецтва\b/i },
    { subj: /^музичне/i, role: /музич/i },
    { subj: /^фізична культура/i, role: /фізичн(ого|ої)\s+(вихов|культур)|фізкульт/i },
    { subj: /^захист україни/i, role: /захист україни/i },
    { subj: /^(трудове навчання|технології)/i, role: /трудов|технолог/i },
  ];

  // Заповнює рядки без вчителя: за посадами (staff.json → role). Позначає їх auto: true. Повертає кількість.
  function suggestTeachers(p) {
    const subj = byId(p.subjects), cls = byId(p.classes);
    const load = new Map(p.teachers.map((t) => [t.id, 0]));
    for (const l of p.load) for (const t of l.teachers) load.set(t, (load.get(t) || 0) + l.hours);
    const famOf = (sid) => { const s = subj.get(sid); return s ? FAMILIES.findIndex((f) => f.subj.test(s.name)) : -1; };
    const byFam = FAMILIES.map((f) => p.teachers.filter((t) => f.role.test(t.role)));
    const primary = p.teachers.filter((t) => /початков/i.test(t.role));
    const taken = new Map(); // "grade|fam" → teacher (паралельні класи часто веде той самий вчитель)
    const primaryOf = new Map();
    let n = 0;
    const pick = (cands, hours, key) => {
      let best = null, bs = Infinity;
      for (const t of cands) {
        let s = load.get(t.id) || 0;
        if (key && taken.get(key) === t.id) s -= 6;
        if ((load.get(t.id) || 0) + hours > 32) s += 100;
        if (s < bs) { bs = s; best = t; }
      }
      return best;
    };
    const groups = new Map(); // клас|сім'я → рядки
    for (const l of p.load) {
      if (l.teachers.length || l.classes.length !== 1) continue;
      const c = cls.get(l.classes[0]);
      if (!c) continue;
      const g = parseClassName(c.name).grade, f = famOf(l.subject);
      const s = subj.get(l.subject);
      const lang = s && /мова/i.test(s.name) && !/українськ/i.test(s.name);
      const key = g > 0 && g <= 4 && !lang ? `${c.id}|prim` : `${c.id}|${f}`;
      if (!groups.has(key)) groups.set(key, { c, g, f, prim: g > 0 && g <= 4 && !lang, rows: [] });
      groups.get(key).rows.push(l);
    }
    for (const x of groups.values()) {
      const hours = x.rows.reduce((a, l) => a + l.hours, 0);
      let t = null;
      if (x.prim) {
        const head = x.c.head && findTeacher(p, x.c.head, false);
        t = head || primaryOf.get(x.c.id) || pick(primary.filter((q) => ![...primaryOf.values()].includes(q)), hours) || pick(primary, hours);
        if (t) primaryOf.set(x.c.id, t);
      } else if (x.f >= 0) {
        t = pick(byFam[x.f], hours, `${x.g}|${x.f}`);
        if (t) taken.set(`${x.g}|${x.f}`, t.id);
      }
      if (!t) continue;
      for (const l of x.rows) { l.teachers = [t.id]; l.auto = true; n++; }
      load.set(t.id, (load.get(t.id) || 0) + hours);
    }
    return n;
  }

  // ---------- розрахунки ----------
  function gradeDefaultMax(grade) { return grade <= 1 ? 5 : grade <= 4 ? 5 : grade <= 9 ? 7 : 8; }

  // Скільки уроків (слотів) на тиждень у класі: цілі години + пари половинок.
  // тижневе навантаження класу без фізичної культури і допустиме за санітарним регламентом (додаток 8)
  function weekLoad(p, c) {
    const subj = byId(p.subjects);
    const pe = p.load.filter((l) => l.classes.includes(c.id) && !l.block && PE_RE.test((subj.get(l.subject) || {}).name || "")).reduce((a, l) => a + l.hours, 0);
    const g = parseClassName(c.name).grade, lim = (WEEK_LIMIT[p.settings.days === 6 ? 6 : 5] || [])[g] || 0;
    return { hours: classSlots(p, c.id).hours - pe, limit: lim };
  }
  function classSlots(p, classId) {
    let full = 0, half = 0;
    const seenBlocks = new Set();
    for (const l of p.load) {
      if (!l.classes.includes(classId)) continue;
      if (l.block) {
        const k = blockKey(l);
        if (seenBlocks.has(k)) continue;
        seenBlocks.add(k);
        const h = Math.max(...p.load.filter((x) => x.block && blockKey(x) === k).map((x) => x.hours));
        full += Math.floor(h); if (h % 1) half++;
      } else { full += Math.floor(l.hours); if (l.hours % 1) half++; }
    }
    return { full, half, slots: full + Math.ceil(half / 2), hours: full + half / 2 };
  }
  function defaultMaxDay(p, c) {
    const g = parseClassName(c.name).grade || 5;
    return Math.max(gradeDefaultMax(g), Math.ceil(classSlots(p, c.id).slots / (p.settings.days || 5)));
  }
  function blockKey(l) { return l.classes.slice().sort().join("+") + "|" + low(l.block); }

  // ---------- заброньований час предмета ----------
  const isBooked = (s) => !!s && !!((s.days && s.days.length) || (s.periods && s.periods.length));
  // Масив S (1 — можна ставити предмет у цей слот) або null, якщо предмет можна будь-коли.
  function subjectAllow(p, s) {
    if (!isBooked(s)) return null;
    const D = p.settings.days, P = p.settings.periods;
    const days = s.days || [], periods = s.periods || [];
    const out = new Array(D * P).fill(0);
    for (let d = 0; d < D; d++) {
      if (days.length && !days.includes(d)) continue;
      for (let q = 0; q < P; q++) if (!periods.length || periods.includes(q)) out[d * P + q] = 1;
    }
    return out;
  }
  // «Вт, Чт» / «Вт, Чт, 8-й урок» / «7–8-й уроки»
  function bookedLabel(s) {
    if (!isBooked(s)) return "";
    const parts = [], days = s.days || [], periods = s.periods || [];
    if (days.length) parts.push(days.map((d) => DAY_SHORT[d]).join(", "));
    if (periods.length) {
      const ps = periods.map((x) => x + 1);
      const runs = [];
      for (const x of ps) { const r = runs[runs.length - 1]; if (r && x === r[1] + 1) r[1] = x; else runs.push([x, x]); }
      parts.push(runs.map(([a, b]) => (a === b ? a : a + "–" + b)).join(", ") + (ps.length > 1 ? "-й уроки" : "-й урок"));
    }
    return parts.join(", ");
  }

  function teacherHours(p) {
    const m = new Map(p.teachers.map((t) => [t.id, 0]));
    for (const l of p.load) for (const t of l.teachers) m.set(t, (m.get(t) || 0) + l.hours);
    return m;
  }

  // ---------- перевірка ----------
  function validate(p) {
    const out = [];
    const D = p.settings.days, P = p.settings.periods;
    const subj = byId(p.subjects), cls = byId(p.classes), tch = byId(p.teachers);
    const add = (level, text, ref) => out.push({ level, text, ref: ref || null });
    if (!p.classes.length) add("error", "Немає жодного класу.");
    if (!p.load.length) add("error", "Немає навантаження: додайте предмети класам у кроці «Навантаження».");
    for (const c of p.classes) {
      const s = classSlots(p, c.id);
      const max = c.maxDay || defaultMaxDay(p, c);
      if (!s.slots) { add("warn", `${c.name}: немає жодного предмета.`, { tab: "load", cls: c.id }); continue; }
      if (s.slots > max * D) add("error", `${c.name}: ${s.slots} уроків на тиждень не вміщуються в ${max} × ${D} = ${max * D}. Збільште максимум уроків на день або зменште години.`, { tab: "classes", cls: c.id });
      if (max > P) add("error", `${c.name}: максимум ${max} уроків на день, а дзвінків/уроків у налаштуваннях ${P}.`, { tab: "settings" });
      if ((c.start || 1) - 1 + Math.ceil(s.slots / D) > P) add("error", `${c.name}: починає з ${c.start}-го уроку і не вміщується в ${P} уроків.`, { tab: "classes", cls: c.id });
      const wl = weekLoad(p, c);
      if (wl.limit && wl.hours > wl.limit + 1e-9) add("warn", `${c.name}: ${String(wl.hours).replace(".", ",")} год на тиждень без фізичної культури — більше за допустимі ${String(wl.limit).replace(".", ",")} (санітарний регламент, додаток 8).`, { tab: "load", cls: c.id });
    }
    let noTeacher = 0, noTeacherH = 0;
    const blockH = new Map();
    for (const l of p.load) {
      const names = l.classes.map((x) => (cls.get(x) || {}).name).join(", ") || "?";
      const sn = (subj.get(l.subject) || {}).name;
      if (!l.classes.length) add("error", `Рядок навантаження без класу (${sn || "предмет не вказано"}).`, { tab: "load", row: l.id });
      if (!sn) add("error", `${names}: рядок без предмета.`, { tab: "load", row: l.id });
      if (!(l.hours > 0)) add("error", `${names}, ${sn || "?"}: години мають бути більші за 0 (0,5 — раз на два тижні).`, { tab: "load", row: l.id });
      if (!l.teachers.length) { noTeacher++; noTeacherH += l.hours; }
      if (l.block) {
        const k = blockKey(l);
        if (!blockH.has(k)) blockH.set(k, []);
        blockH.get(k).push(l);
      }
    }
    for (const rows of blockH.values()) {
      const hs = uniq(rows.map((l) => l.hours));
      if (hs.length > 1) add("warn", `Блок «${rows[0].block}» (${rows[0].classes.map((x) => (cls.get(x) || {}).name).join(", ")}): у рядках різні години (${hs.join(" / ")}). Групи блоку вчаться одночасно, тому береться більше значення.`, { tab: "load", row: rows[0].id });
    }
    // заброньований час предметів: чи вміщуються уроки
    const allowOf = new Map(p.subjects.map((s) => [s.id, subjectAllow(p, s)]));
    const bookedRows = p.load.filter((l) => allowOf.get(l.subject) && l.classes.length && l.hours > 0);
    for (const s of p.subjects) {
      const al = allowOf.get(s.id);
      if (al && !al.some(Boolean) && bookedRows.some((l) => l.subject === s.id)) add("error", `${s.name}: заброньовано ${bookedLabel(s)}, а в розкладі ${D} ${plural(D, "день", "дні", "днів")} по ${P} ${plural(P, "урок", "уроки", "уроків")} — предмет нікуди поставити.`, { tab: "subjects" });
    }
    for (const l of bookedRows) {
      const s = subj.get(l.subject), al = allowOf.get(l.subject);
      if (!al.some(Boolean)) continue;
      const cs = l.classes.map((x) => cls.get(x)).filter(Boolean);
      const ts = l.teachers.map((x) => tch.get(x)).filter(Boolean);
      let room = 0;
      for (let d = 0; d < D; d++) for (let q = 0; q < P; q++) {
        if (!al[d * P + q]) continue;
        // клас без вікон: урок q можливий, якщо клас починає не пізніше й має досить уроків того дня
        if (cs.some((c) => q < (c.start || 1) - 1 || q >= (c.start || 1) - 1 + (c.maxDay || defaultMaxDay(p, c)))) continue;
        if (ts.some((t) => Number((t.avail || {})[d + "." + q]) === 2)) continue;
        room++;
      }
      const need = Math.ceil(l.hours - 1e-9);
      const names = cs.map((c) => c.name).join(", ");
      if (need > room) add("error", `${names}, ${s.name}: ${l.hours} год не вміщуються в заброньований час (${bookedLabel(s)}) — можливо лише ${room} ${plural(room, "урок", "уроки", "уроків")} з урахуванням максимуму уроків класу на день${ts.length ? " і часу вчителя" : ""}.`, { tab: "subjects" });
    }
    for (const t of p.teachers) {
      const rows = bookedRows.filter((l) => l.teachers.includes(t.id));
      if (!rows.length) continue;
      const free = new Set();
      for (const l of rows) allowOf.get(l.subject).forEach((v, k) => { if (v && Number((t.avail || {})[((k / P) | 0) + "." + (k % P)]) !== 2) free.add(k); });
      const seenB = new Set();
      let h = 0;
      for (const l of rows) { if (l.block) { const k = blockKey(l); if (seenB.has(k)) continue; seenB.add(k); } h += l.hours; }
      const need = Math.ceil(h - 1e-9);
      if (need > free.size) {
        const labels = uniq(rows.map((l) => `«${subj.get(l.subject).name}» (${bookedLabel(subj.get(l.subject))})`)).join(", ");
        add("error", `${t.name}: ${h} год ${labels} не вміщуються в заброньований час — там лише ${free.size} ${plural(free.size, "урок", "уроки", "уроків")}.`, { tab: "teachers", teacher: t.id });
      }
    }
    if (noTeacher) add("warn", `${noTeacher} рядків навантаження (${noTeacherH} год) без вчителя: розклад складеться, але накладки й вікна цих уроків у вчителів не враховано.`, { tab: "load", filter: "noteacher" });
    const th = teacherHours(p);
    for (const t of p.teachers) {
      const h = th.get(t.id) || 0;
      if (!h) continue;
      const mx = t.maxDay || p.settings.teacherMax || P;
      let forb = 0;
      for (const v of Object.values(t.avail || {})) if (Number(v) === 2) forb++;
      if (h > D * P - forb) add("error", `${t.name}: ${h} год не вміщуються у вільний час (${D * P - forb} уроків).`, { tab: "teachers", teacher: t.id });
      else if (h > mx * D) add("warn", `${t.name}: ${h} год — це більше ніж ${mx} уроків щодня; дозвольте більше уроків на день.`, { tab: "teachers", teacher: t.id });
      else if (p.settings.method && t.method !== "none" && h > mx * (D - 1)) add("info", `${t.name}: ${h} год — методичний день можливий лише понад ${mx} уроків на день.`, { tab: "teachers", teacher: t.id });
    }
    return out;
  }

  // ---------- підготовка задачі ----------
  // Повертає { problem, units: [{ key, acts: [a0, a1] }], acts: [...], res: [...], W }.
  function compile(p) {
    const D = p.settings.days, P = p.settings.periods, S = D * P;
    const subj = byId(p.subjects), tch = byId(p.teachers), rooms = byId(p.rooms), clsById = byId(p.classes);
    const res = [], resInfo = [];
    const clsIdx = new Map();
    for (const c of p.classes) {
      clsIdx.set(c.id, res.length);
      res.push({ kind: 0, cap: 1, maxDay: c.maxDay || defaultMaxDay(p, c), start: Math.max(0, (c.start || 1) - 1), name: c.name });
      resInfo.push({ kind: 0, id: c.id });
    }
    const usedT = new Set(), usedR = new Set();
    for (const l of p.load) {
      l.teachers.forEach((t) => usedT.add(t));
      (l.rooms.length ? l.rooms : [(subj.get(l.subject) || {}).room]).forEach((r) => r && rooms.has(r) && usedR.add(r));
    }
    const tIdx = new Map(), rIdx = new Map();
    for (const t of p.teachers) {
      if (!usedT.has(t.id)) continue;
      tIdx.set(t.id, res.length);
      const avail = new Array(S).fill(0);
      for (const [k, v] of Object.entries(t.avail || {})) {
        const [d, pp] = k.split(".").map(Number);
        if (d < D && pp < P) avail[d * P + pp] = Number(v) || 0;
      }
      let method = -2;
      if (p.settings.method && t.method !== "none") method = t.method === "auto" ? -1 : Number(t.method);
      if (method >= D) method = -1;
      res.push({ kind: 1, cap: 1, prefMax: t.maxDay || p.settings.teacherMax || P, method, avail, name: t.name });
      resInfo.push({ kind: 1, id: t.id });
    }
    for (const r of p.rooms) {
      if (!usedR.has(r.id)) continue;
      rIdx.set(r.id, res.length);
      res.push({ kind: 2, cap: r.cap || 1, name: r.name });
      resInfo.push({ kind: 2, id: r.id });
    }

    // дисципліни: рядок або блок рядків
    const acts = [];
    const blockAct = new Map();
    for (const l of p.load) {
      if (!l.classes.length || !l.subject || !(l.hours > 0)) continue;
      let a;
      if (l.block) {
        const k = blockKey(l);
        a = blockAct.get(k);
        if (!a) { a = { id: "b:" + k, rows: [], block: l.block, classes: l.classes.slice(), hours: 0, double: false }; blockAct.set(k, a); acts.push(a); }
      } else { a = { id: "r:" + l.id, rows: [], block: "", classes: l.classes.slice(), hours: 0, double: false }; acts.push(a); }
      a.rows.push(l);
      a.hours = Math.max(a.hours, l.hours);
      a.double = a.double || l.double;
    }
    for (const a of acts) {
      a.subjects = uniq(a.rows.map((l) => l.subject));
      a.teachers = uniq(a.rows.flatMap((l) => l.teachers));
      a.rooms = uniq(a.rows.flatMap((l) => (l.rooms.length ? l.rooms : [(subj.get(l.subject) || {}).room]).filter((r) => r && rIdx.has(r))));
      // учителі груп у порядку рядків — і кабінети в тому самому порядку (як у адмін-панелі)
      a.groups = a.rows.flatMap((l) => (l.teachers.length ? l.teachers : [""]).map((t, i) => ({ subject: l.subject, teacher: t, room: l.rooms[i] || l.rooms[0] || (subj.get(l.subject) || {}).room || "" })));
      const names = a.subjects.map((s) => (subj.get(s) || {}).name || "?");
      a.name = a.block && a.subjects.length > 1 ? a.block : names[0];
      a.hard = a.subjects.some((s) => (subj.get(s) || {}).hard);
      // 1–4 класи: складні предмети — на 2–3 уроках (а не 2–4)
      a.primary = a.classes.every((c) => { const g = parseClassName((clsById.get(c) || {}).name).grade; return g >= 1 && g <= 4; });
      a.res = [...a.classes.map((c) => clsIdx.get(c)), ...a.teachers.map((t) => tIdx.get(t)), ...a.rooms.map((r) => rIdx.get(r))].filter((x) => x != null);
      // заброньований час: перетин дозволених слотів усіх предметів дисципліни
      a.allow = null;
      for (const sid of a.subjects) {
        const al = subjectAllow(p, subj.get(sid));
        if (!al) continue;
        a.allow = a.allow ? a.allow.map((v, k) => (v && al[k] ? 1 : 0)) : al;
      }
      let days = D;
      if (a.allow) { days = 0; for (let d = 0; d < D; d++) if (a.allow.slice(d * P, d * P + P).some(Boolean)) days++; days = Math.max(1, days); }
      a.maxDay = a.double ? Math.max(2, Math.ceil(a.hours / days)) : a.hours <= days ? 1 : Math.ceil(a.hours / days);
    }

    // уроки
    const units = [];
    const halves = new Map(); // набір класів → [act]
    for (let i = 0; i < acts.length; i++) {
      const a = acts[i];
      const full = Math.floor(a.hours + 1e-9);
      for (let k = 0; k < full; k++) units.push({ key: `${a.id}#${k}`, acts: [i, i] });
      if (a.hours - full > 0.25) {
        const ck = a.classes.slice().sort().join("+");
        if (!halves.has(ck)) halves.set(ck, []);
        halves.get(ck).push(i);
      }
    }
    for (const list of halves.values()) {
      const left = list.slice();
      const take = (i) => left.splice(left.indexOf(i), 1);
      const pairLabel = (i) => {
        const ls = uniq(acts[i].rows.map((l) => low(l.pair)).filter(Boolean));
        return ls.length === 1 ? ls[0] : "";
      };
      const out = [];
      // 1) явні пари за міткою
      for (const i of list) {
        if (!left.includes(i)) continue;
        const lb = pairLabel(i);
        if (!lb) continue;
        if (isNone(lb)) { take(i); out.push([i, -1]); continue; }
        const j = left.find((x) => x !== i && pairLabel(x) === lb);
        if (j != null) { take(i); take(j); out.push([i, j]); }
      }
      // 2) той самий вчитель, 3) решта по черзі
      for (const i of left.slice()) {
        if (!left.includes(i)) continue;
        const ti = acts[i].teachers.join(",");
        const j = left.find((x) => x !== i && !pairLabel(x) && ti && acts[x].teachers.join(",") === ti);
        if (j != null && !pairLabel(i)) { take(i); take(j); out.push([i, j]); }
      }
      while (left.length > 1) { const i = left.shift(), j = left.shift(); out.push([i, j]); }
      if (left.length) out.push([left.shift(), -1]);
      for (const [i, j] of out) units.push({ key: `${acts[i].id}~${j >= 0 ? acts[j].id : "-"}`, acts: [i, j] });
    }
    const W = units.some((u) => u.acts[0] !== u.acts[1]) ? 2 : 1;

    const locked = new Set(p.timetable.locked || []);
    const slots = p.timetable.slots || {};
    const mult = p.settings.weights || {};
    const weights = {};
    for (const k of Object.keys(BASE_WEIGHTS)) {
      const m = k === "methodStep" ? mult.method : mult[k];
      weights[k] = BASE_WEIGHTS[k] * (m == null ? 1 : Number(m));
    }
    const problem = {
      D, P, W, weights,
      res,
      acts: acts.map((a) => ({ maxDay: a.maxDay, double: a.double, hard: a.hard, primary: a.primary })),
      units: units.map((u) => {
        const part = (i) => (i >= 0 ? { a: i, res: acts[i].res } : null);
        const parts = W === 2 ? [part(u.acts[0]), part(u.acts[1])] : [part(u.acts[0])];
        const s = slots[u.key];
        const out = { parts, fixed: locked.has(u.key) && s >= 0 && s < S ? s : -1 };
        // урок у слоті s можливий, лише якщо слот дозволено для предметів обох тижнів
        const al = u.acts.filter((i) => i >= 0 && acts[i].allow).map((i) => acts[i].allow);
        if (al.length) out.allow = al.reduce((x, y) => x.map((v, k) => (v && y[k] ? 1 : 0)));
        return out;
      }),
    };
    const init = units.map((u) => { const s = slots[u.key]; return s >= 0 && s < S ? s : -1; });
    return { problem, units, acts, res: resInfo, W, D, P, S, init, clsIdx, tIdx, rIdx };
  }

  // Зберегти слоти розв'язку в проєкт.
  function storeSlots(p, comp, slots) {
    const out = {};
    comp.units.forEach((u, i) => { if (slots[i] >= 0) out[u.key] = slots[i]; });
    p.timetable.slots = out;
    const keys = new Set(comp.units.map((u) => u.key));
    p.timetable.locked = (p.timetable.locked || []).filter((k) => keys.has(k));
    p.timetable.at = new Date().toISOString();
  }

  // Що стоїть у слоті класу: [{ unit, acts:[a0,a1] }]
  function grid(p, comp, slots) {
    const C = p.classes.length, S = comp.S;
    const g = new Array(C * S);
    for (let i = 0; i < g.length; i++) g[i] = [];
    const cpos = new Map(p.classes.map((c, i) => [c.id, i]));
    comp.units.forEach((u, i) => {
      const s = slots[i];
      if (!(s >= 0)) return;
      const cs = uniq(u.acts.filter((a) => a >= 0).flatMap((a) => comp.acts[a].classes));
      for (const c of cs) { const ci = cpos.get(c); if (ci != null) g[ci * S + s].push(i); }
    });
    return g;
  }

  // Уроки вчителя: Map teacherId → масив S (за тижнями) записів { unit, act, week }
  function teacherGrid(p, comp, slots) {
    const S = comp.S, W = comp.W, m = new Map();
    comp.units.forEach((u, i) => {
      const s = slots[i];
      if (!(s >= 0)) return;
      for (let w = 0; w < W; w++) {
        const a = u.acts[w];
        if (a < 0) continue;
        if (w === 1 && u.acts[0] === a) continue;
        for (const t of comp.acts[a].teachers) {
          if (!m.has(t)) m.set(t, Array.from({ length: S }, () => []));
          m.get(t)[s].push({ unit: i, act: a, week: u.acts[0] === u.acts[1] ? -1 : w });
        }
      }
    });
    return m;
  }

  // ---------- кабінети уроків ----------
  // Кабінет групи: з навантаження чи предмета (обов'язковий — пошук його враховує, як і місткість), а якщо його немає —
  // кабінет відповідального вчителя (розділ «Кабінети й напрями»), коли там вільно; інакше — свій клас (порожньо).
  // → Map("урок|тиждень|група" → id кабінету) — лише вибрані автоматично.
  function autoRooms(p, comp, slots) {
    const out = new Map(), own = new Map();
    for (const r of p.rooms) if (r.owner && !own.has(r.owner)) own.set(r.owner, r);
    if (!own.size || !slots) return out;
    const busy = new Map(), key = (w, s, r) => w + "|" + s + "|" + r;
    const take = (w, s, r) => busy.set(key(w, s, r), (busy.get(key(w, s, r)) || 0) + 1);
    const order = comp.units.map((_, u) => u).filter((u) => slots[u] >= 0).sort((a, b) => slots[a] - slots[b] || a - b);
    for (const u of order) {
      const U = comp.units[u];
      for (const w of [0, 1]) { const A = comp.acts[U.acts[w]]; if (A) A.groups.forEach((g) => { if (g.room) take(w, slots[u], g.room); }); }
    }
    for (const u of order) {
      const U = comp.units[u], s = slots[u], same = U.acts[0] === U.acts[1];
      for (const w of same ? [0] : [0, 1]) {
        const A = comp.acts[U.acts[w]];
        if (!A) continue;
        A.groups.forEach((g, gi) => {
          const r = !g.room && g.teacher ? own.get(g.teacher) : null;
          if (!r) return;
          const ws = same ? [0, 1] : [w];
          if (!ws.every((x) => (busy.get(key(x, s, r.id)) || 0) < (r.cap || 1))) return;
          ws.forEach((x) => { take(x, s, r.id); out.set(u + "|" + x + "|" + gi, r.id); });
        });
      }
    }
    return out;
  }
  // назви кабінетів груп уроку u в тиждень w (0 чи 1); порожньо — свій клас
  function unitRooms(p, comp, u, w, auto, rooms) {
    const A = comp.acts[comp.units[u].acts[w]];
    if (!A) return [];
    rooms = rooms || byId(p.rooms);
    return A.groups.map((g, gi) => (rooms.get(g.room || (auto && auto.get(u + "|" + w + "|" + gi)) || "") || {}).name || "");
  }

  // ---------- порівняння двох розкладів (у форматі сайту) ----------
  // → { total, classes: [{ name, cells: [{ d, n, a, b }] }], onlyA, onlyB, teachers: [{ name, changed }] }
  function diffRozklad(ra, rb) {
    const one = (s, t, r) => [str(s), (t || []).map(shortName).join(", "), (r || []).join(", ")].filter(Boolean).join(" · ");
    const text = (l) => {
      if (!l || !str(l.subject)) return "";
      if (!str(l.subject2)) return one(l.subject, l.teacher, l.room);
      return `${one(l.subject, l.teacher, l.room)} / ${one(l.subject2, (l.teacher2 || []).length ? l.teacher2 : l.teacher, (l.room2 || []).length ? l.room2 : l.room)}`;
    };
    const key = (c) => low(normClassName(c.class));
    const A = new Map((ra.classes || []).map((c) => [key(c), c])), B = new Map((rb.classes || []).map((c) => [key(c), c]));
    const out = { total: 0, classes: [], onlyA: [], onlyB: [], teachers: [] };
    for (const [k, ca] of A) {
      const cb = B.get(k);
      if (!cb) { out.onlyA.push(ca.class); continue; }
      const cells = [];
      DAY_KEYS.forEach((dk, d) => {
        const la = ca[dk] || [], lb = cb[dk] || [];
        for (let i = 0; i < Math.max(la.length, lb.length); i++) { const x = text(la[i]), y = text(lb[i]); if (x !== y) cells.push({ d, n: i + 1, a: x, b: y }); }
      });
      if (cells.length) out.classes.push({ name: ca.class, cells });
      out.total += cells.length;
    }
    for (const [k, cb] of B) if (!A.has(k)) out.onlyB.push(cb.class);
    // у кого з вчителів змінився розклад (скільки уроків переїхало чи змінилося)
    const tmap = (r) => {
      const m = new Map();
      for (const c of r.classes || []) DAY_KEYS.forEach((dk, d) => (c[dk] || []).forEach((l, i) => {
        if (!l || !str(l.subject)) return;
        const alt = !!str(l.subject2);
        [[l.teacher, l.subject, 0], [alt ? ((l.teacher2 || []).length ? l.teacher2 : l.teacher) : l.teacher, alt ? l.subject2 : l.subject, 1]].forEach(([ts, s, w]) => {
          for (const t of ts || []) { if (!m.has(t)) m.set(t, new Set()); m.get(t).add(`${d}|${i}|${w}|${c.class}|${s}`); }
        });
      }));
      return m;
    };
    const ta = tmap(ra), tb = tmap(rb);
    for (const name of new Set([...ta.keys(), ...tb.keys()])) {
      const x = ta.get(name) || new Set(), y = tb.get(name) || new Set();
      let n = 0;
      for (const v of x) if (!y.has(v)) n++;
      for (const v of y) if (!x.has(v)) n++;
      if (n) out.teachers.push({ name, changed: n / 2 });
    }
    out.teachers.sort((a, b) => b.changed - a.changed || a.name.localeCompare(b.name, "uk"));
    return out;
  }

  // ---------- експорт для сайту (data/rozklad.json) ----------
  function toRozklad(p, comp, slots) {
    const subj = byId(p.subjects), tch = byId(p.teachers), rooms = byId(p.rooms);
    const D = comp.D, P = comp.P, S = comp.S;
    const g = grid(p, comp, slots);
    const auto = autoRooms(p, comp, slots);
    // група без кабінету поруч із групою в кабінеті — «Свій клас або вільний кабінет», як у розкладі сайту
    const generic = (p.rooms.find((r) => GENERIC_ROOM.test(r.name)) || {}).name || "Свій клас або вільний кабінет";
    const actForClass = (a, cid, u, w) => {
      if (a < 0) return { subject: NONE_SUBJECT, teacher: [], room: [] };
      const A = comp.acts[a];
      const subjects = uniq(A.groups.map((x) => x.subject));
      const subject = subjects.length > 1 ? A.block : (subj.get(subjects[0]) || {}).name || "";
      const names = A.groups.map((x) => (tch.get(x.teacher) || {}).name || "");
      const teacher = names.filter(Boolean);
      let room = unitRooms(p, comp, u, w, auto, rooms).filter((r, i) => names[i]);
      if (teacher.length > 1) room = room.some(Boolean) ? room.map((r) => r || generic) : [];
      else room = uniq(room.filter(Boolean));
      return { subject, teacher: uniq(teacher), room };
    };
    const classes = p.classes.slice().sort(classSort).map((c) => {
      const ci = p.classes.indexOf(c);
      const out = { class: c.name };
      for (let d = 0; d < Math.min(D, 6); d++) {
        const lessons = [];
        for (let pp = 0; pp < P; pp++) {
          const list = g[ci * S + d * P + pp];
          if (!list.length) { lessons.push({ subject: "", subject2: "", teacher: [], teacher2: [], room: [], room2: [] }); continue; }
          const u = comp.units[list[0]];
          const x = actForClass(u.acts[0], c.id, list[0], 0), y = actForClass(u.acts[1], c.id, list[0], 1);
          const alt = u.acts[0] !== u.acts[1];
          lessons.push({
            subject: x.subject, subject2: alt ? y.subject : "",
            teacher: x.teacher, teacher2: alt && y.teacher.join() !== x.teacher.join() ? y.teacher : [],
            room: x.room, room2: alt && y.room.join() !== x.room.join() ? y.room : [],
          });
        }
        while (lessons.length && !lessons[lessons.length - 1].subject) lessons.pop();
        out[DAY_KEYS[d]] = lessons;
      }
      return out;
    });
    return {
      classes,
      bells: (p.site.bells || []).slice(0, Math.max(P, (p.site.bells || []).length)),
      terms: p.site.terms || [],
      holidays: p.site.holidays || [],
      firstVariant: p.site.firstVariant === 2 ? 2 : 1,
    };
  }

  // ---------- CSV (Excel) ----------
  const csvCell = (x) => { const s = String(x == null ? "" : x); return /[";\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const csv = (rows) => "﻿" + rows.map((r) => r.map(csvCell).join(";")).join("\r\n") + "\r\n";

  function lessonText(p, comp, unitIdx, opts) {
    const subj = byId(p.subjects), tch = byId(p.teachers);
    const u = comp.units[unitIdx];
    const one = (a) => {
      if (a < 0) return "—";
      const A = comp.acts[a];
      const subjects = uniq(A.groups.map((x) => x.subject));
      const name = subjects.length > 1 ? A.block : (subj.get(subjects[0]) || {}).name || "?";
      if (opts && opts.noTeacher) return name;
      const t = A.teachers.map((x) => shortName((tch.get(x) || {}).name || "")).filter(Boolean).join(", ");
      return t ? `${name} (${t})` : name;
    };
    return u.acts[0] === u.acts[1] ? one(u.acts[0]) : `${one(u.acts[0])} / ${one(u.acts[1])}`;
  }

  function toCSVClasses(p, comp, slots) {
    const D = comp.D, P = comp.P, S = comp.S;
    const g = grid(p, comp, slots);
    const order = p.classes.slice().sort(classSort);
    const rows = [["День", "Урок", ...order.map((c) => c.name)]];
    for (let d = 0; d < D; d++) for (let pp = 0; pp < P; pp++) {
      const row = [DAY_NAMES[d], pp + 1];
      let any = false;
      for (const c of order) {
        const list = g[p.classes.indexOf(c) * S + d * P + pp];
        row.push(list.map((i) => lessonText(p, comp, i)).join(" + "));
        if (list.length) any = true;
      }
      if (any) rows.push(row);
    }
    return csv(rows);
  }

  function toCSVTeachers(p, comp, slots) {
    const D = comp.D, P = comp.P;
    const cls = byId(p.classes), subj = byId(p.subjects);
    const tg = teacherGrid(p, comp, slots);
    const head = ["Вчитель"];
    for (let d = 0; d < D; d++) for (let pp = 0; pp < P; pp++) head.push(`${DAY_SHORT[d]} ${pp + 1}`);
    const rows = [head];
    for (const t of p.teachers.slice().sort((a, b) => a.name.localeCompare(b.name, "uk"))) {
      const cells = tg.get(t.id);
      if (!cells) continue;
      const row = [t.name];
      for (let s = 0; s < D * P; s++) row.push(cells[s].map((x) => {
        const A = comp.acts[x.act];
        const c = A.classes.map((id) => (cls.get(id) || {}).name).join("+");
        const sn = subjectShort(subj.get(A.subjects[0]));
        return `${c} ${sn}${x.week >= 0 ? ` (тиж. ${x.week + 1})` : ""}`;
      }).join(" / "));
      rows.push(row);
    }
    return csv(rows);
  }

  // ---------- вставка з Excel ----------
  // Колонки (за заголовком або по порядку): Клас; Предмет; Вчитель; Години; Блок; Здвоєні (або Спарені); Кабінет; Чергування (або Пара).
  function parsePaste(p, text) {
    const lines = String(text || "").replace(/\r/g, "").split("\n").filter((x) => x.trim());
    if (!lines.length) return { rows: [], errors: ["Порожньо."], created: { classes: 0, subjects: 0, teachers: 0 } };
    const delim = lines[0].includes("\t") ? "\t" : lines[0].includes(";") ? ";" : ",";
    const split = (line) => {
      if (delim === "\t") return line.split("\t");
      const out = []; let cur = "", q = false;
      for (let i = 0; i < line.length; i++) {
        const ch = line[i];
        if (q) { if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; }
        else if (ch === '"') q = true; else if (ch === delim) { out.push(cur); cur = ""; } else cur += ch;
      }
      out.push(cur); return out;
    };
    const head0 = split(lines[0]).map(low);
    if (!head0.some((x) => /^клас/.test(x)) && head0.some((x) => /предмет|дисципл/.test(x)) && head0.some(isClassName)) return parseMatrix(p, lines.map(split));
    let cols = { cls: 0, subj: 1, teach: 2, hours: 3, block: 4, dbl: 5, room: 6, pair: 7 };
    let start = 0;
    const h = split(lines[0]).map(low);
    if (h.some((x) => /клас/.test(x)) && h.some((x) => /предмет|дисципл/.test(x))) {
      const f = (re) => h.findIndex((x) => re.test(x));
      cols = { cls: f(/клас/), subj: f(/предмет|дисципл/), teach: f(/вчител|педагог|викладач/), hours: f(/год/), block: f(/блок|груп|паралел/), dbl: f(/спарен|здвоєн/), room: f(/кабінет|аудитор/), pair: f(/^пара(?!лел)|^чергуван/) };
      start = 1;
    }
    const before = { classes: p.classes.length, subjects: p.subjects.length, teachers: p.teachers.length };
    const rows = [], errors = [];
    for (let i = start; i < lines.length; i++) {
      const c = split(lines[i]).map(str);
      const get = (k) => (cols[k] >= 0 ? c[cols[k]] || "" : "");
      const clsNames = get("cls").split(/[,;+]/).map(str).filter(Boolean);
      const sname = get("subj");
      if (!clsNames.length && !sname) continue;
      if (!clsNames.length || !sname) { errors.push(`Рядок ${i + 1}: потрібні клас і предмет.`); continue; }
      const hours = Math.round((Number(get("hours").replace(",", ".")) || 0) * 2) / 2;
      if (!(hours > 0)) { errors.push(`Рядок ${i + 1} (${clsNames.join(", ")}, ${sname}): незрозумілі години «${get("hours")}».`); continue; }
      const teachers = get("teach").split(/[,;+]|\s\/\s/).map(str).filter(Boolean).map((n) => findTeacher(p, n, true).id);
      const roomsL = get("room").split(/[,;+]/).map(str).filter(Boolean).map((n) => addRoom(p, n).id);
      rows.push({
        id: newId("l"), classes: uniq(clsNames.map((n) => addClass(p, n).id)), subject: addSubject(p, sname).id,
        teachers: uniq(teachers), hours, block: get("block"), double: /^(так|1|\+|x|х|yes|true|спарені|здвоєні)$/i.test(get("dbl")),
        rooms: roomsL, pair: get("pair"), auto: false,
      });
    }
    for (const c of p.classes) if (!c.maxDay) c.maxDay = 0;
    return { rows, errors, created: { classes: p.classes.length - before.classes, subjects: p.subjects.length - before.subjects, teachers: p.teachers.length - before.teachers } };
  }

  // «Німецька мова та інформатика» з двома вчителями — дві групи одночасно з різними предметами.
  // Розділяємо на рядки зі своїм предметом і вчителем, об'єднані блоком з тією самою назвою
  // (на сайті урок виглядає так само). Вчитель — за посадою, решта — по черзі.
  function splitCombined(p) {
    const tch = byId(p.teachers), subj = byId(p.subjects);
    const famIdx = (name) => FAMILIES.findIndex((f) => f.subj.test(name));
    const cap = (x) => x.charAt(0).toUpperCase() + x.slice(1);
    const out = [];
    for (const l of p.load) {
      const name = (subj.get(l.subject) || {}).name || "";
      const m = /^(.+?)\s+(?:та|і|й)\s+(.+)$/.exec(name);
      const parts = m ? [cap(str(m[1])), cap(str(m[2]))] : [];
      if (!m || l.block || l.teachers.length !== 2 || parts.some((x) => famIdx(x) < 0)) { out.push(l); continue; }
      const fit = (t, x) => FAMILIES[famIdx(x)].role.test((tch.get(t) || {}).role || "");
      let order = l.teachers.slice();
      if (!fit(order[0], parts[0]) && (fit(order[0], parts[1]) || fit(order[1], parts[0]))) order = order.reverse();
      parts.forEach((x, i) => { const ri = l.teachers.indexOf(order[i]); out.push(Object.assign({}, l, { id: newId("l"), subject: addSubject(p, x).id, teachers: [order[i]], rooms: l.rooms.length === 2 ? [l.rooms[ri]] : l.rooms.slice(0, 1), block: name })); });
    }
    p.load = out;
  }

  // назва класу в заголовку таблиці: 7, 10-А, 2-Б
  const isClassName = (x) => /^(1[0-2]|[1-9])(\s*[-–]?\s*[а-яґєіїa-z])?$/i.test(str(x));

  // Таблиця «вчитель + предмет × класи» (рядок — вчитель і його предмет, у клітинці класу — години).
  // Без колонки «Вчитель» — навчальний план (предмет × класи) без вчителів.
  // Той самий предмет у класі з однаковими годинами в кількох вчителів — урок за групами (одночасно).
  function parseMatrix(p, rows) {
    const h = rows[0].map(low);
    const iS = h.findIndex((x) => /предмет|дисципл/.test(x)), iT = h.findIndex((x) => /вчител|педагог|викладач/.test(x)), iB = h.findIndex((x) => /^блок/.test(x));
    const clsCols = h.map((x, i) => (i !== iS && i !== iT && i !== iB && isClassName(rows[0][i]) ? i : -1)).filter((i) => i >= 0);
    const before = { classes: p.classes.length, subjects: p.subjects.length, teachers: p.teachers.length };
    const errors = [];
    const groups = new Map(); // клас|предмет → [{ teacher, hours }]
    const order = [];
    for (let r = 1; r < rows.length; r++) {
      const c = rows[r].map(str);
      const sname = c[iS] || "";
      const tname = iT >= 0 ? c[iT] || "" : "";
      const block = iB >= 0 ? c[iB] || "" : "";
      const filled = clsCols.filter((i) => c[i]);
      if (!sname) { if (filled.length || tname) errors.push(`Рядок ${r + 1}: немає предмета.`); continue; }
      for (const i of filled) {
        const hours = Math.round((Number(c[i].replace(",", ".")) || 0) * 2) / 2;
        if (!(hours > 0)) { errors.push(`Рядок ${r + 1} (${sname}, ${rows[0][i]}): незрозумілі години «${c[i]}».`); continue; }
        const key = low(normClassName(rows[0][i])) + "|" + low(sname) + "|" + low(block);
        if (!groups.has(key)) { groups.set(key, { cls: str(rows[0][i]), sname, block, list: [] }); order.push(key); }
        groups.get(key).list.push({ tnames: tname.split(/[,;+]|\s\/\s/).map(str).filter(Boolean), hours });
      }
    }
    // рядки — по класах у порядку колонок, у класі — у порядку таблиці (від нього залежать пари через тиждень)
    const colOrder = clsCols.map((i) => low(normClassName(rows[0][i])));
    order.sort((a, b) => colOrder.indexOf(a.split("|")[0]) - colOrder.indexOf(b.split("|")[0]));
    // пари «через тиждень» у таблиці не вказуються — беремо ті, що вже налаштовані в планувальнику
    const oldPair = new Map(p.load.filter((l) => l.pair && l.classes.length === 1).map((l) => [l.classes[0] + "|" + l.subject, l.pair]));
    const out = [];
    for (const key of order) {
      const g = groups.get(key);
      const byHours = new Map();
      for (const x of g.list) { if (!byHours.has(x.hours)) byHours.set(x.hours, []); byHours.get(x.hours).push(...x.tnames); }
      for (const [hours, tnames] of byHours) {
        const cid = addClass(p, g.cls).id, sid = addSubject(p, g.sname).id;
        out.push({
          id: newId("l"), classes: [cid], subject: sid,
          teachers: uniq(tnames.map((n) => findTeacher(p, n, true).id)), hours, block: g.block, double: false, rooms: [], pair: hours % 1 ? oldPair.get(cid + "|" + sid) || "" : "", auto: false,
        });
      }
    }
    return { rows: out, errors, created: { classes: p.classes.length - before.classes, subjects: p.subjects.length - before.subjects, teachers: p.teachers.length - before.teachers } };
  }

  // ---------- наступний навчальний рік ----------
  // Класи переходять на рік вище; випускники (lastGrade) вибувають; додається новий 1 клас.
  // Навчальний план (предмети й години) кожного класу береться з теперішнього класу тієї ж паралелі,
  // вчителі — ті, що вели предмет у цьому класі (наступність), інакше вчитель з того плану (підказка).
  // Класні керівники переходять разом із класами. Виняток — перехід з 4 у 5 клас: вчитель початкових
  // класів лишається в початковій школі й набирає новий 1 клас (підказка), а 5 клас отримує предметників.
  function promote(p, opts) {
    opts = opts || {};
    const lastGrade = opts.lastGrade || 11;
    const q = normalize(JSON.parse(JSON.stringify(p)));
    const subj = byId(q.subjects), tch = byId(q.teachers);
    const primaryT = (tid) => /початков/i.test((tch.get(tid) || {}).role || "");
    const primaryName = (name) => { const t = name ? findTeacher(q, name, false) : null; return !!t && primaryT(t.id); };
    const old = q.classes.map((c) => Object.assign({}, c, parseClassName(c.name)));
    const stats = { kept: 0, guessed: 0, empty: 0, headsKept: 0, headsNeeded: [], headsSuggested: [] };
    const fam = (sid) => { const s = subj.get(sid); return s ? FAMILIES.findIndex((f) => f.subj.test(s.name)) : -1; };
    const next = [];
    const mapOldToNew = new Map(); // старий клас → новий (той самий колектив)
    for (const c of old) {
      if (!c.grade || c.grade + 1 > lastGrade) continue;
      // з 4 у 5 клас класний керівник-«початківець» не переходить
      const head = c.grade + 1 >= 5 && c.grade < 5 && primaryName(c.head) ? "" : c.head;
      const n = { id: newId("c"), name: "", grade: c.grade + 1, letter: c.letter, maxDay: 0, start: c.start || 1, head, from: c.id };
      next.push(n); mapOldToNew.set(c.id, n);
    }
    const firstTpl = old.filter((c) => c.grade === 1);
    const firsts = (firstTpl.length ? firstTpl : [{ letter: "" }]).map((t) => ({ id: newId("c"), name: "", grade: 1, letter: t.letter, maxDay: 0, start: 1, head: "", from: null, tpl: t.id }));
    next.unshift(...firsts);
    // вчителі початкових класів, які випускають 4 клас, — підказка для нових 1 класів (за літерою, інакше по черзі)
    const freed = old.filter((c) => c.grade === 4).map((c) => {
      const h = new Map();
      for (const l of q.load) if (l.classes.includes(c.id)) for (const t of l.teachers) if (primaryT(t)) h.set(t, (h.get(t) || 0) + l.hours);
      const main = [...h].sort((a, b) => b[1] - a[1])[0];
      return { letter: c.letter, teacher: main ? main[0] : "" };
    }).filter((x) => x.teacher);
    firsts.forEach((n, i) => {
      const f = freed.find((x) => x.letter && x.letter === n.letter && !x.used) || freed.find((x) => !x.used);
      if (!f) return;
      f.used = true;
      n.freed = f.teacher;
      n.head = (tch.get(f.teacher) || {}).name || "";
    });
    const perGrade = {};
    next.forEach((n) => { perGrade[n.grade] = (perGrade[n.grade] || 0) + 1; });
    next.forEach((n) => { n.name = perGrade[n.grade] > 1 ? `${n.grade}-${n.letter || "А"}` : String(n.grade); });
    // шаблон: теперішній клас тієї ж паралелі (з тією ж літерою, якщо є)
    const tplOf = (n) => {
      if (n.tpl) return old.find((c) => c.id === n.tpl);
      const same = old.filter((c) => c.grade === n.grade);
      return same.find((c) => c.letter === n.letter) || same[0] || null;
    };
    const load = [];
    const done = new Set();
    const warnings = [];
    for (const n of next) {
      const t = tplOf(n);
      const own = n.from ? q.load.filter((l) => l.classes.includes(n.from)) : [];
      if (!t) {
        // такої паралелі ще немає (напр. 12 клас): лишаємо предмети класу як були
        warnings.push(`${n.name}: навчального плану цієї паралелі ще немає — скопійовано предмети класу з минулого року, перевірте години.`);
        for (const l of own) {
          const key = l.id + ">" + n.id;
          if (done.has(key)) continue;
          done.add(key);
          load.push(Object.assign({}, l, { id: newId("l"), classes: [n.id], auto: false }));
        }
        continue;
      }
      for (const l of q.load.filter((x) => x.classes.includes(t.id))) {
        // хто отримує рядок: спільне заняття кількох класів лишається спільним для їхніх наступників,
        // а звичайний рядок кожен новий клас отримує окремо (навіть якщо в паралелі стало більше класів)
        const targets = l.classes.length > 1 ? next.filter((m) => { const tm = tplOf(m); return tm && l.classes.includes(tm.id); }) : [n];
        const key = l.id + ">" + targets.map((m) => m.id).sort().join("+");
        if (done.has(key)) continue;
        done.add(key);
        let teachers = l.teachers.slice();
        let auto = l.auto || teachers.length > 0, kept = false;
        if (targets.length === 1 && own.length) {
          // вчитель початкових класів у 5 клас не переходить
          const usable = (x) => x.teachers.length && !(n.grade >= 5 && x.teachers.every(primaryT));
          const exact = own.find((x) => x.subject === l.subject && usable(x));
          const same = exact || own.find((x) => fam(x.subject) >= 0 && fam(x.subject) === fam(l.subject) && usable(x));
          if (same) {
            teachers = same.teachers.filter((t) => !(n.grade >= 5 && primaryT(t)));
            // груп у плані більше — решту вчителів беремо з плану паралелі
            for (const t of l.teachers) if (teachers.length < l.teachers.length && !teachers.includes(t)) teachers.push(t);
            // той самий предмет і ті самі вчителі — наступність; схожий предмет чи доповнені групи — підказка
            kept = !!exact && teachers.every((t) => same.teachers.includes(t));
            auto = kept ? same.auto : true;
          }
        }
        if (!n.from) {
          // новий 1 клас: замість теперішнього вчителя 1 класу (він іде з класом далі) — вчитель, що випускає 4 клас
          teachers = n.freed && teachers.length && teachers.every(primaryT) ? [n.freed] : teachers;
          auto = teachers.length > 0;
        }
        if (kept) stats.kept++; else if (teachers.length) stats.guessed++; else stats.empty++;
        load.push(Object.assign({}, l, { id: newId("l"), classes: targets.map((m) => m.id), teachers, auto, pair: l.pair }));
      }
    }
    q.classes = next.map((n) => ({ id: n.id, name: n.name, maxDay: 0, start: n.start, head: n.head || "" }));
    for (const n of next) {
      if (!n.from) { if (n.head) stats.headsSuggested.push(n.name); else stats.headsNeeded.push(n.name); }
      else if (n.head) stats.headsKept++;
      else stats.headsNeeded.push(n.name);
    }
    q.load = load;
    for (const c of q.classes) c.maxDay = defaultMaxDay(q, c);
    q.timetable = { slots: {}, locked: [], at: "" };
    q.name = opts.name || (p.name.replace(/(\d{4})\s*\/\s*(\d{4})/, (m, a, b) => `${+a + 1}/${+b + 1}`) + (/\d{4}\s*\/\s*\d{4}/.test(p.name) ? "" : " — наступний рік") + " (чернетка)");
    q.site = Object.assign({}, q.site, { terms: [], holidays: [] });
    normalize(q);
    return { project: q, warnings, stats };
  }

  // ---------- зразок для профільної школи ----------
  // Додає приклад профільних груп: два класи паралелі (або один) діляться на групи блоком.
  function exampleProfileRows(p, classIds) {
    const s1 = addSubject(p, "Математика (профільний рівень)"), s2 = addSubject(p, "Історія України (профільний рівень)");
    const e1 = addSubject(p, "Вибірковий курс: Програмування"), e2 = addSubject(p, "Вибірковий курс: Психологія");
    return [
      { id: newId("l"), classes: classIds.slice(), subject: s1.id, teachers: [], hours: 4, block: "Профільні предмети", double: false, rooms: [], pair: "", auto: false },
      { id: newId("l"), classes: classIds.slice(), subject: s2.id, teachers: [], hours: 4, block: "Профільні предмети", double: false, rooms: [], pair: "", auto: false },
      { id: newId("l"), classes: classIds.slice(), subject: e1.id, teachers: [], hours: 2, block: "Вибіркові курси", double: false, rooms: [], pair: "", auto: false },
      { id: newId("l"), classes: classIds.slice(), subject: e2.id, teachers: [], hours: 2, block: "Вибіркові курси", double: false, rooms: [], pair: "", auto: false },
    ];
  }

  return {
    DAY_NAMES, DAY_SHORT, DAY_KEYS, NONE_SUBJECT, WEIGHT_KEYS, BASE_WEIGHTS,
    newProject, normalize, fromSite, suggestTeachers, validate, compile, storeSlots, grid, teacherGrid, diffRozklad,
    toRozklad, toCSVClasses, toCSVTeachers, parsePaste, promote, exampleProfileRows, lessonText,
    parseClassName, normClassName, classSort, LEVELS, levelOf, POSTERS, TILE, posterGrid, SUBJECT_GROUPS, subjectGroup, shortName, subjectShort, classSlots, defaultMaxDay, teacherHours,
    addSubject, addClass, addRoom, findTeacher, newId, blockKey, subjectAllow, bookedLabel, isBooked, autoRooms, unitRooms, GENERIC_ROOM, weekLoad, WEEK_LIMIT,
  };
});
