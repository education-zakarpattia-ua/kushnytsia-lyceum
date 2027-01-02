/*
 * Згоди на оприлюднення персональних даних і зображення (вкладка «Згоди» сторінки /admin/sekretar/): бланки для працівників, батьків і повнолітніх учнів, стан кожної згоди, реєстр.
 * Запис журналу (список zgody): { id, at, k: вид (KINDS), name, sub: клас або посада, own: учневі вже є 18, підписує сам, what: подія, дошка чи олімпіада, date: коли складено бланк,
 *   it: [які дані], wh: [де], tm: "" — поки навчається чи працює | дата, st: "" — чекаємо підпису | "yes" | "no" | "off" — відкликано, d: дата підпису, відмови чи відкликання,
 *   ex: [що з it і wh не дозволили], rm: 1 — дані вже прибрано із сайту, note }. Імен і підписів батьків сторінка не зберігає: вони лише на папері.
 *
 * Звідки правила. Згода — добровільна, поінформована, з названою метою (ст. 2 Закону «Про захист персональних даних»); що повідомити — ст. 12, права — ст. 8, передавання за кордон — за однозначною згодою, ст. 29.
 * Знімати й показувати фото можна лише за згодою (ст. 307, 308 Цивільного кодексу). За дитину до 18 років погоджуються законні представники, бажано обоє батьків, але й дитина має бути не проти:
 * роз'яснення освітнього омбудсмена (court.gov.ua/archive/1802384). Кадровий склад заклад оприлюднює без згоди: ч. 2 ст. 30 Закону «Про освіту».
 * Працює в браузері й у Node (для тестів).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./sekretar.js"));
  else root.SekretarZgody = factory(root.Sekretar);
})(typeof self !== "undefined" ? self : this, function (M) {
  "use strict";
  const V = M.V, { GAP, isDate, dmy, nb, lines } = M, LINE = "______________________________";
  // адреса сайту в бланках — та, за якою відкрито сторінку
  const SITE = typeof location === "object" && location.protocol === "https:" ? location.host : "";
  // які дані: [код, назва в бланку, назва в реєстрі]
  const ITEMS = [
    ["name", "Прізвище та ім'я", "ім'я"], ["cls", "Клас", "клас"],
    ["photo", "Фото-портрет", "портрет"], ["shots", "Фото з уроків, заходів і подій (знімати й оприлюднювати)", "фото"], ["video", "Відео з уроків, заходів і подій (знімати й оприлюднювати)", "відео"],
    ["wins", "Участь і результати в олімпіадах, конкурсах, змаганнях", "досягнення"], ["paper", "Скан чи фото грамоти, диплома, сертифіката", "грамота"],
    ["level", "Кваліфікаційна категорія, педагогічне звання, стаж", "категорія"], ["edu", "Освіта: що й коли закінчено", "освіта"], ["prize", "Нагороди й професійні досягнення", "нагороди"], ["about", "Розповідь про себе", "про себе"],
  ];
  const WHERE = [
    ["site", ("Сайт ліцею " + SITE).trim(), "сайт"], ["soc", "Сторінки й канали ліцею у Facebook, Viber і Telegram", "Facebook, Viber, Telegram"], ["hall", "Дошка пошани чи стенд у приміщенні ліцею", "стенд"],
  ];
  // у бланках до січня 2027 був лише Facebook: такий дозвіл на Viber і Telegram не поширюємо
  const OLD = [["fb", "Сторінка ліцею у Facebook", "Facebook"]], PLACES = [...WHERE, ...OLD];
  const label = new Map([...ITEMS, ...PLACES].map(([k, , s]) => [k, s])), PUPIL = ["name", "cls", "photo", "shots", "video", "wins", "paper"], STAFF = ["photo", "shots", "video", "level", "edu", "prize", "about"];
  // види: what — що вписати (need — без цього не друкуємо), it, wh — що позначено спочатку, can — що взагалі можна, goal — для чого, year — строк спочатку до кінця навчального року
  const KINDS = [
    { id: "staff", name: "Працівник", hint: "Фото й відомості на сторінці «Педагоги»", staff: true, can: STAFF, it: STAFF, wh: ["site", "soc"], goal: () => "познайомити учнів, батьків і громаду з працівниками ліцею та їхньою роботою" },
    { id: "board", name: "Дошка пошани", hint: "Учні, якими пишається ліцей", can: PUPIL, it: ["name", "cls", "photo", "wins"], wh: ["site", "hall"], year: true, what: "Яка дошка", ph: "Кращі учні 2026/2027 навчального року", goal: (w) => `відзначити успіхи дитини на дошці пошани${w ? ` «${w}»` : ""}` },
    { id: "win", name: "Олімпіада, конкурс", hint: "Новина й сторінка «Досягнення»", can: PUPIL, it: ["name", "cls", "photo", "wins", "paper"], wh: ["site", "soc"], what: "Яка олімпіада чи конкурс", ph: "ІІ етап Всеукраїнської олімпіади з математики", need: true, goal: (w) => `розповісти про участь і результати дитини: ${w || GAP}` },
    { id: "event", name: "Фото й відео з події", hint: "Свято, екскурсія, змагання", can: PUPIL, it: ["shots", "video"], wh: ["site", "soc"], what: "Яка подія, коли", ph: "свято Миколая, 04.12.2026", need: true, goal: (w) => `розповісти про подію в житті ліцею: ${w || GAP}` },
    { id: "free", name: "Інша", hint: "Своя мета", can: PUPIL, it: ["name", "cls"], wh: ["site"], what: "Для чого", ph: "опублікувати вірш у шкільній газеті", need: true, goal: (w) => w || GAP },
  ];
  const kind = (id) => KINDS.find((k) => k.id === id) || KINDS[KINDS.length - 1];
  const names = (keys) => (keys || []).map((k) => label.get(k)).filter(Boolean).join(", ");
  const clean = (s) => String(s || "").replace(/\s+/g, " ").trim().replace(/[.;,\s]+$/, "").replace(/^«([^«»]*)»$/, "$1");
  // чи є людині 18 на дату d
  const adult = (born, d) => isDate(born) && M.addYears(born, 18) <= d;
  const create = (k, C) => { const t = kind(k); return { k: t.id, name: "", sub: "", own: false, what: "", date: C.today, it: t.it.slice(), wh: t.wh.slice(), tm: t.year ? `${M.endYear(C.today)}-08-31` : "", st: "", d: "", ex: [], note: "" }; };

  // ---------- стан ----------
  const STATE = { wait: ["Чекаємо підпису", ""], yes: ["Підписано", "green"], part: ["Підписано частково", "blue"], late: ["Строк минув", "red"], no: ["Відмова", "red"], off: ["Відкликано", "red"] };
  function state(r, today) {
    if (r.st === "no" || r.st === "off") return r.st;
    if (r.st !== "yes") return "wait";
    return isDate(r.tm) && r.tm < today ? "late" : (r.ex || []).length ? "part" : "yes";
  }
  const allowed = (r, today) => (["yes", "part"].includes(state(r, today)) ? [...(r.it || []), ...(r.wh || [])].filter((k) => !(r.ex || []).includes(k)) : []);
  // дані треба прибрати: згоду відкликано або строк минув, а секретар ще не позначив, що прибрано
  const toRemove = (list, today) => list.filter((r) => !r.rm && ["late", "off"].includes(state(r, today)));
  const twin = (a, b) => a.k === b.k && V.proper(a.name) === V.proper(b.name) && M.plain(clean(a.what)) === M.plain(clean(b.what));
  // працівники, чиє фото вже є на сайті, а дійсної згоди на нього в реєстрі немає
  function noConsent(J, staff, today) {
    const shown = ((staff && staff.groups) || []).flatMap((g) => g.people || []).filter((p) => p && p.name && p.photo && p.show !== false && !p.left).map((p) => V.proper(p.name));
    return [...new Set(shown)].filter((n) => !J.zgody.some((r) => r.k === "staff" && V.proper(r.name) === n && allowed(r, today).includes("photo") && allowed(r, today).includes("site")));
  }
  // бланки для кількох людей: чию згоду на те саме вже підписано — пропускаємо, чию ще чекаємо — друкуємо той самий запис
  const full = (was, r) => [...r.it, ...r.wh].every((k) => [...was.it, ...was.wh].includes(k));   // про все це вже питали
  function plan(J, base, people, today, id) {
    const out = { list: [], skip: [] };
    for (const p of people) {
      const r = Object.assign({}, base, p, { name: V.proper(p.name), what: clean(base.what) }), was = J.zgody.find((x) => twin(x, r) && (state(x, today) === "wait" || (["yes", "part"].includes(state(x, today)) && full(x, r))));
      if (was && state(was, today) !== "wait") out.skip.push(was); else out.list.push(Object.assign({}, r, { id: was ? was.id : id() }));
    }
    return out;
  }

  // підписаний бланк загубили чи зіпсували: той самий запис знову чекає підпису. Бланк уже новий, тож і Facebook у ньому — разом із Viber і Telegram
  const again = (r) => Object.assign({}, r, { st: "", d: "", ex: [], rm: 0, wh: [...new Set((r.wh || []).map((k) => (k === "fb" ? "soc" : k)))], note: [r.note, `бланк${isDate(r.d) ? ` від ${dmy(r.d)}` : ""} підписують знову`].filter(Boolean).join("; ") });

  // ---------- бланк ----------
  const mail = (S) => (/[\w.+-]+@[\w.-]+\.\w+/.exec(S.info || "") || [""])[0];
  const p = (text, o) => Object.assign({ type: "p", text: nb(text), size: 11.5, align: "both", after: 4 }, o);
  function form(r, S) {
    const t = kind(r.k), kid = !t.staff && !r.own, wh = (r.wh || []).filter((k) => PLACES.some((x) => x[0] === k)), it = (r.it || []).filter((k) => t.can.includes(k)), w = clean(r.what), out = [];
    const goal = t.goal(w), aim = kid ? goal : goal.replace("успіхи дитини", "мої успіхи").replace("участь і результати дитини", "мою участь і результати"), who = r.name || LINE + "______________";
    const row = (list, keys) => list.filter(([k]) => keys.includes(k)).map(([, l]) => [nb(l), "", ""]), grp = (l) => [{ t: l, cs: 3, b: true, sh: "F3F3F3", keep: true }];
    out.push(p("ЗГОДА", { bold: true, align: "center", size: 14, after: 0 }), p(`на оприлюднення персональних даних і зображення ${kid ? "дитини" : t.staff ? "працівника" : "учня (учениці)"}`, { bold: true, align: "center", size: 12, after: 6 }));
    if (kid) out.push(p(`Ми, батьки (законні представники) дитини: ${who}${r.name ? ", " : ", клас "}${r.sub ? `${r.sub} клас` : r.name ? `клас ${GAP}` : GAP}, — дозволяємо оприлюднити ті дані й зображення дитини, біля яких позначено «так», і лише там, де позначено «так».`));
    else out.push(p(`Я, ${who}, ${t.staff ? r.sub || `посада ${LINE}` : `${r.sub ? `${r.sub} клас` : `клас ${GAP}`}, мені виповнилося 18 років`}, дозволяю оприлюднити ті мої дані й зображення, біля яких позначено «так», і лише там, де позначено «так».`));
    out.push(p(`1. Хто відповідає за дані: ${V.cap(S.loc.replace(/ліцеї/, "ліцей").replace(/^Кушницькому/, "Кушницький"))}, ${lines(S.info).map((x) => x.replace(/,$/, "")).join(", ")}.`), p(`2. Для чого: ${aim}.`), p("3. Що й де можна оприлюднити (біля кожного пункту позначте «так» або «ні»):", { keep: true }));
    out.push({ type: "table", widths: [78, 11, 11], align: ["left", "center", "center"], size: 11.5, gap: 2, tight: true, head: ["", "Так", "Ні"], rows: [grp("Які дані"), ...row(ITEMS, it), grp("Де"), ...row(PLACES, wh)] });
    out.push(p(`4. Що ліцей робитиме: збиратиме ці дані, зберігатиме, готуватиме до публікації й оприлюднюватиме.${wh.some((k) => k !== "hall") ? ` Оприлюднене в інтернеті може побачити, зберегти й поширити будь-хто.${wh.includes("site") ? " Файли сайту зберігає сервіс GitHub (США)." : ""}${wh.includes("soc") ? " Дані у Facebook, Viber і Telegram зберігають іноземні компанії, яким належать ці сервіси." : wh.includes("fb") ? " Дані у Facebook зберігає компанія Meta (США)." : ""} Згода дозволяє й передати їм ці дані.` : ""}`, { before: 5 }));
    out.push(p(`5. Скільки діє: ${isDate(r.tm) ? `до ${dmy(r.tm)}` : t.staff ? "поки я працюю в ліцеї" : kid ? "поки дитина навчається в ліцеї" : "поки я навчаюся в ліцеї"}. Згоду можна відкликати будь-коли, повністю або частково: письмовою заявою${mail(S) ? ` чи листом на ${mail(S)}` : ""}. Тоді ліцей прибере дані з названих місць. Копій, які вже зробили інші, він вилучити не зможе.`));
    out.push(p(`6. Згода добровільна. ${t.staff ? "Відмова не вплине на роботу й оплату праці. Прізвище, ім'я, по батькові й посаду ліцей оприлюднює без згоди: це відомості про кадровий склад (частина друга статті 30 Закону «Про освіту»)." : kid ? "Відмова не вплине на навчання, оцінки й ставлення до дитини." : "Відмова не вплине на навчання, оцінки й ставлення до мене."}`));
    out.push(p(`7. ${kid ? "Нам" : "Мені"} відомо про права за статтею 8 Закону «Про захист персональних даних»: знати, які дані й для чого обробляють, мати до них доступ, вимагати виправити або знищити їх, обмежити чи відкликати згоду, скаржитися Уповноваженому Верховної Ради України з прав людини або до суду.`, { after: 6 }));
    const sign = kid ? [["Мати", ""], ["Батько", ""], ["Дитина: знаю, що оприлюднять, і не заперечую", r.name || ""]] : [[t.staff ? "Працівник" : "Учень (учениця)", r.name || ""]];
    out.push({ type: "table", widths: kid ? [27, 37, 20, 16] : [22, 42, 20, 16], size: 11.5, gap: 9, tight: true, keep: true, head: ["Хто підписує", "Прізвище, ім'я, по батькові", "Підпис", "Дата"], rows: sign.map(([a, b]) => [a, nb(b) || "\n", "", ""]) });
    if (kid) out.push(p("Підписують обоє батьків. Замість них може підписати опікун або піклувальник. Якщо підпис один, поясніть чому: ______________________________________________________", { size: 10, before: 4, after: 0, align: "left" }));
    return out;
  }
  // бланки один за одним, кожен із нової сторінки
  const doc = (list, S) => ({ title: list.length === 1 && list[0].name ? `Згода ${V.short(list[0].name)}` : "Згоди", margins: [12, 12, 10, 22], one: true, blocks: list.flatMap((r, i) => form(r, S).map((b, k) => (i && !k ? Object.assign({}, b, { brk: true }) : b))) });

  // ---------- реєстр ----------
  const HEAD = ["№", "Кому", "Клас або посада", "Для чого", "Стан", "Що дозволено й де", "Не дозволено", "Діє до"], W = [5, 20, 12, 20, 11, 16, 9, 9];
  const about = (r) => [kind(r.k).name, clean(r.what)].filter(Boolean).join(": ");
  const term = (r) => (isDate(r.tm) ? dmy(r.tm) : kind(r.k).staff ? "поки працює" : "поки навчається");
  const sorted = (list) => list.slice().sort((a, b) => (kind(a.k).staff ? 1 : 0) - (kind(b.k).staff ? 1 : 0) || (kind(a.k).staff ? 0 : M.byClass(a.sub || "", b.sub || "")) || a.name.localeCompare(b.name, "uk") || (a.date < b.date ? 1 : -1));
  const regRows = (list, today) => sorted(list).map((r, i) => { const s = state(r, today); return [String(i + 1), r.name, r.sub || "", about(r), `${STATE[s][0]}${isDate(r.d) && s !== "wait" ? `\n${dmy(r.d)}` : ""}`, names(allowed(r, today)), r.st === "yes" ? names(r.ex) : "", [term(r), r.note || ""].filter(Boolean).join("\n")]; });
  const regDoc = (list, S, today) => ({ title: "Реєстр згод", landscape: true, blocks: [{ type: "p", text: lines(S.head).join(" "), align: "center", size: 11 }, { type: "p", text: `Реєстр згод на оприлюднення персональних даних, станом на ${dmy(today)}`, bold: true, align: "center", size: 14, before: 6, after: 8 },
    { type: "table", widths: W, head: HEAD, align: ["center"], size: 10, rows: list.length ? regRows(list, today).map((r) => r.map(nb)) : [HEAD.map(() => "")] }] });
  const regSheet = (list, today) => ({ sheets: [{ name: "Згоди", landscape: true, widths: [6, 34, 24, 40, 22, 34, 24, 20], freeze: [3, 0], repeat: [3, 3], merges: [[1, 1, 1, 8]], rows: [[{ v: `Реєстр згод, станом на ${dmy(today)}`, b: true, sz: 14 }], [], HEAD.map((v) => ({ v, b: true, a: "center", f: "E7E7E7", br: true, w: true })), ...regRows(list, today).map((r) => r.map((v) => ({ v, br: true, w: true })))] }] });
  // пошук: кожне слово — в імені, класі чи посаді, меті, стані або примітці
  function find(list, q, today) { const w = M.plain(q).trim().split(" ").filter(Boolean); return list.filter((r) => { const t = M.plain([r.name, r.sub, about(r), STATE[state(r, today)][0], r.note].join(" ")); return w.every((x) => t.includes(x)); }); }

  return { ITEMS, WHERE, PLACES, KINDS, STATE, kind, names, clean, adult, create, state, allowed, toRemove, twin, noConsent, plan, again, form, doc, about, term, sorted, regRows, regDoc, regSheet, find };
});
