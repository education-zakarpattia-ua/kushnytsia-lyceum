/*
 * Накази, довідки й журнали секретаря (сторінка /admin/sekretar/): шаблони текстів, нумерація, журнали реєстрації, документи для друку й Word.
 * Правила для листів (строки, тексти відповідей, бланк) — у lysty.js; їхні журнали — тут, поруч з іншими. Номенклатура справ — у spravy.js; тут лише її запис та індекси справ.
 * Журнал лежить у браузері й у файлі на комп'ютері секретаря (sklad.js), а коли власник сайту ввімкне базу — ще й у ній, зашифрований (zvirka.js). У репозиторій і на сайт він не потрапляє.
 *
 * Журнал: { format, version, rev, saved, settings, orders: [наказ], certs: [довідка], letters: [лист], drafts: [проєкт], pupils: [учень], noms: [номенклатура], zgody: [згода], gone: { "розділ:id": коли вилучено } }
 *   наказ    { id, at, g: група, y: рік, n: номер, sx: літера, date, tpl: шаблон, f: поля шаблона, title, body (рядки через \n), man: текст правлено вручну,
 *              sign: { p: посада, n: ім'я повністю }, ack: [кого ознайомити], ctl: контроль, resp: відповідальні, note, off: { date, text } — анульовано,
 *              re: id заяви в журналі листів, за якою складено }
 *   довідка  { id, at, y, n, px: індекс справи («02-04»), sx, date, tpl, f, body, man, sign, who, what, note, off }
 *   лист     { id, at, g: журнал (MAIL), y, n, sx, ix: індекс справи, lt: перша літера прізвища у зверненні, date, who: від кого чи кому, what: про що, tp: вид документа,
 *              ref: { n, d } — їхній номер і дата, via: хто переслав, way: як надійшло чи надіслано, addr: електронна чи поштова адреса, to: кому доручено,
 *              due: до якого числа, done: { date, text, id: лист-відповідь або наказ } — виконано, note, off;
 *              вихідний, складений тут: title замість what, tpl, f, body, man, sign, ex: виконавець, re: id вхідного, на який відповідаємо }
 *   проєкт   { id, at, kind: "order" | "cert" | "letter", …ті самі поля без номера }
 *   учень    { id, at, name, cls, born }
 *   номенклатура справ { id: «n2027», at, y: рік, naf: чи створює ліцей документи Національного архівного фонду, n, date: номер і дата затвердження, ek: { n, d } — протокол своєї експертної комісії,
 *              po: { t: хто погодив, n, d }, who, arh: { p: посада, n: ім'я } — відповідальні за діловодство й за архів, res: скільки резервних номерів друкувати в розділі,
 *              sec: [{ i: «01», t: назва розділу, rows: [{ n: номер у розділі, t: заголовок справи, term: строк, art: статті Переліку, note, k: [що сюди підшивають: група наказів, вид листа, «j…» — сам журнал],
 *              q: скільки справ заведено за рік, q2: скільки з них переходить на наступний }] }], lk: 1 — «Куди що підшивати» вже переглянули }
 *   згода на оприлюднення даних — опис у zgody.js
 * Кожен запис має час зміни at: два комп'ютери зводяться правилом «новіший запис перемагає» (merge). Тому нова зміна завжди має більший at, ніж попередня,
 * навіть якщо годинник комп'ютера відстає (put, drop, tune).
 *
 * Шаблон наказу: { id, g, name, hint, init(C) → поля, fields(f, C) → опис полів форми, make(f, C) → { title, body: [рядки], ack, resp, ctl, g?, tips? } }
 * C (context) — дані сайту й налаштування: працівники, класи, директор, відмінювання з виправленнями секретаря.
 * Працює в браузері й у Node (для тестів).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./vidminky.js"));
  else root.Sekretar = factory(root.Vidminky);
})(typeof self !== "undefined" ? self : this, function (V) {
  "use strict";
  const FORMAT = "kushnytsia-sekretar", VERSION = 4;                 // 2 — з листами, 3 — з номенклатурами, 4 — зі згодами: стара сторінка такого файлу не зачепить
  const GAP = "____________";                                     // незаповнене місце в тексті
  const uniq = (a) => [...new Set(a)];
  const plural = (n, one, few, many) => { const a = Math.abs(n) % 100, b = a % 10; return a > 10 && a < 20 ? many : b === 1 ? one : b >= 2 && b <= 4 ? few : many; };
  const count = (n, one, few, many) => `${n} ${plural(n, one, few, many)}`;

  // ---------- дати ----------
  const MONTHS = ["січня", "лютого", "березня", "квітня", "травня", "червня", "липня", "серпня", "вересня", "жовтня", "листопада", "грудня"];
  const utc = (s) => Date.parse(s + "T00:00:00Z"), iso = (t) => new Date(t).toISOString().slice(0, 10), DAY = 864e5;
  const isDate = (s) => /^\d{4}-\d\d-\d\d$/.test(s || "") && !isNaN(utc(s)) && iso(utc(s)) === s;
  const today = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Kyiv", year: "numeric", month: "2-digit", day: "2-digit" }).format(d || new Date());
  const addDays = (s, n) => iso(utc(s) + n * DAY);
  const addYears = (s, n) => { const d = new Date(utc(s)); d.setUTCFullYear(d.getUTCFullYear() + n); return iso(d.getTime()); };
  const days = (a, b) => Math.round((utc(b) - utc(a)) / DAY) + 1;                // від і до включно
  const dmy = (s) => (isDate(s) ? s.split("-").reverse().join(".") : GAP);
  const words = (s) => (isDate(s) ? `${Number(s.slice(8))} ${MONTHS[Number(s.slice(5, 7)) - 1]} ${s.slice(0, 4)} року` : GAP);
  const schoolYear = (s) => { const y = Number(s.slice(0, 4)), a = Number(s.slice(5, 7)) >= 8 ? y : y - 1; return `${a}/${a + 1}`; };
  const endYear = (s) => Number(schoolYear(s).slice(5));                         // рік, у якому закінчується навчальний рік
  // Великдень за юліанським календарем (дата — за григоріанським)
  function easter(y) { const a = y % 4, b = y % 7, c = y % 19, d = (19 * c + 15) % 30, e = (2 * a + 4 * b - d + 34) % 7, m = Math.floor((d + e + 114) / 31), k = ((d + e + 114) % 31) + 1; return iso(Date.UTC(y, m - 1, k) + 13 * DAY); }
  // святкові дні зі статті 73 КЗпП у проміжку
  function holidays(from, to) {
    if (!isDate(from) || !isDate(to)) return [];
    const out = [];
    for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) out.push(...["01-01", "03-08", "05-01", "05-08", "06-28", "07-15", "08-24", "10-01", "12-25"].map((d) => `${y}-${d}`), easter(y), addDays(easter(y), 49));
    return out.filter((d) => d >= from && d <= to).sort();
  }
  // останній день відпустки; ext — святкові дні подовжують її (поза воєнним станом)
  function leaveEnd(from, n, ext) {
    if (!isDate(from) || !(n > 0)) return "";
    let to = addDays(from, n - 1);
    if (ext) for (let k = 0; k < 5; k++) { const next = addDays(from, n - 1 + holidays(from, to).length); if (next === to) break; to = next; }
    return to;
  }

  // ---------- групи наказів ----------
  // Окремі журнали за Інструкцією з діловодства в закладах загальної середньої освіти (наказ МОН від 25.06.2018 № 676); нумерація — у межах календарного року.
  // Літери — з прикладів у розділі IV Інструкції: № 2-г, № 2-к, № 2-в, № 2-у; наказ з основної діяльності — без літери
  const GROUPS = [
    { id: "v", name: "Відпустки й відрядження", full: "з кадрових питань тимчасового строку зберігання", keep: "5 років", sx: "-в" },
    { id: "k", name: "Кадрові", full: "з кадрових питань тривалого зберігання", keep: "75 років", sx: "-к" },
    { id: "u", name: "Рух учнів", full: "з руху учнів", keep: "", sx: "-у" },
    { id: "o", name: "Основна діяльність", full: "з основної діяльності", keep: "", sx: "" },
    { id: "a", name: "Господарські", full: "з адміністративно-господарських питань", keep: "", sx: "-г" },
  ];
  const group = (id) => GROUPS.find((g) => g.id === id) || GROUPS[3];

  // ---------- журнали листів ----------
  // Окремі журнали й вигляд індексів — за пунктами 6–11 розділу IV тієї самої Інструкції, графи — за додатками 5–7 до Правил організації діловодства (наказ Мін'юсту № 1000/5).
  // Вхідний — № 89/02-04 (порядковий номер / справа), вихідний і внутрішній — № 02-04/176 (справа / номер), звернення — № Д-401 (перша літера прізвища й номер, постанова КМУ № 348).
  // Скани з електронної пошти без е-підпису реєструють окремо, з електронною адресою (пункт 8): журнали ine і oute, у номері — літера «е», щоб не сплутати
  const HEADS = {
    in: { head: ["Дата надходження та індекс документа", "Кореспондент, дата та індекс одержаного документа", "Короткий зміст", "Резолюція, відповідальний виконавець", "Підпис особи, яка отримала документ", "Відмітка про виконання документа"], widths: [13, 24, 24, 15, 10, 14] },
    out: { head: ["Дата та індекс документа", "Кореспондент", "Короткий зміст", "Прізвища, ініціали особи, яка підписала документ, та виконавця документа", "Примітка"], widths: [13, 27, 28, 18, 14] },
    own: { head: ["Дата та індекс документа", "Короткий зміст", "Резолюція або відповідальний виконавець", "Підпис особи, яка отримала документ, дата отримання", "Відмітка про виконання документа"], widths: [13, 36, 19, 14, 18] },
    cit: { head: ["Дата надходження, реєстраційний індекс", "Прізвище, ім'я, по батькові, адреса", "Звідки надійшло", "Вид звернення, порушені питання", "Резолюція, виконавець, строк", "Результат розгляду, дата й індекс відповіді", "Примітка"], widths: [12, 21, 12, 21, 14, 13, 7] },
    req: { head: ["Дата надходження, реєстраційний індекс", "Хто просить, куди відповісти", "Зміст запиту", "Виконавець, строк", "Дата й індекс відповіді", "Примітка"], widths: [13, 24, 27, 14, 13, 9] },
  };
  const MAIL = [
    { id: "in", name: "Вхідні", full: "вхідних документів", sx: "" },
    { id: "ine", name: "Вхідні е-поштою", full: "вхідних документів, отриманих електронною поштою", sx: "-е" },
    { id: "out", name: "Вихідні", full: "вихідних документів", sx: "", first: true },         // first — індекс справи перед номером
    { id: "oute", name: "Вихідні е-поштою", full: "вихідних документів, надісланих електронною поштою", sx: "-е", first: true },
    { id: "own", name: "Внутрішні", full: "внутрішніх документів", sx: "", first: true },
    { id: "cit", name: "Звернення", full: "звернень громадян", sx: "" },
    { id: "req", name: "Запити", full: "запитів на публічну інформацію", sx: "" },
  ].map((b) => Object.assign(b, HEADS[b.id.replace(/e$/, "")]));
  const mail = (id) => MAIL.find((b) => b.id === id) || null;
  const mailKind = (id) => String(id || "").replace(/e$/, "");                    // "ine" → "in": що це, незалежно від того, як надійшло

  // ---------- налаштування ----------
  const DEFAULTS = {
    head: "КУШНИЦЬКИЙ ЛІЦЕЙ\nКЕРЕЦЬКІВСЬКОЇ СІЛЬСЬКОЇ РАДИ",
    info: "вул. Шкільна, 29, с. Кушниця,\nХустський район, Закарпатська область, 90151\nтел. (031-44) 73-393\ne-mail: kyshnica-soh@ukr.net\nкод ЄДРПОУ 22100096",
    city: "с. Кушниця",
    gen: "Кушницького ліцею Керецьківської сільської ради", loc: "Кушницькому ліцеї Керецьківської сільської ради",
    post: "Директор", dir: "",                                    // dir — директор, якщо на сайті ще інший
    sx: {}, cpx: "", csx: "",                                    // літери груп, якщо не типові; довідки: індекс справи перед номером («02-04» → № 02-04/15) і літера після
    top: "КЕРЕЦЬКІВСЬКА СІЛЬСЬКА РАДА", cases: "", esep: true, lown: false,   // листи: засновник на бланку, справи («02-04 Листування з відділом освіти»), скани з е-пошти окремо, свій друкований бланк
    size: 14, own: false, mp: true, two: true,                   // розмір шрифту наказів; кутовий штамп ставлять свій; М.П.; дві довідки на аркуші
    forms: {},                                                   // виправлені відмінки: { "Прізвище Ім'я По батькові": { g, r, d, z, o } }
  };
  const settings = (J) => Object.assign({}, DEFAULTS, (J && J.settings) || {});
  const letter = (S, g) => (S.sx && S.sx[g] != null ? S.sx[g] : (mail(g) || group(g)).sx);
  const cases = (S) => lines(S.cases).map((t) => { const m = /^([\d][\w.-]*)\s*[-–—:]?\s*(.*)$/.exec(t); return m ? { ix: m[1], name: m[2] } : null; }).filter(Boolean);
  // ---------- справи за номенклатурою ----------
  const caseIx = (s, r) => `${s.i}-${String(r.n).padStart(2, "0")}`;                // розділ і номер у ньому: «01-05»
  const nom = (J, y) => ((J && J.noms) || []).find((N) => N.y === Number(y)) || null;
  const casesOf = (N) => N.sec.flatMap((s) => s.rows.map((r) => ({ ix: caseIx(s, r), name: r.t, h: `${s.i}. ${s.t}`, term: r.term, k: r.k || [] })));
  // справи, з яких вибирати індекс для документа року y: { y — чия це номенклатура (0 — вписані вручну), list }. Немає на цей рік — вписані вручну, немає й таких — найближча номенклатура
  function caseList(J, y) {
    const N = nom(J, y), typed = N ? [] : cases(settings(J)), near = N || (typed.length ? null : ((J && J.noms) || []).slice().sort((a, b) => Math.abs(a.y - y) - Math.abs(b.y - y) || b.y - a.y)[0]);
    return near ? { y: near.y, list: casesOf(near) } : { y: 0, list: typed };
  }
  // справа, куди в році y підшивають документи code: група наказів, вид листа, «j…» — журнал реєстрації
  const caseOf = (J, code, y) => { const N = nom(J, y); return (N && casesOf(N).find((c) => c.k.includes(code))) || null; };
  const inNom = (J, ix, y) => { const N = nom(J, y); return !N || casesOf(N).some((c) => c.ix === ix); };   // чи є така справа; номенклатури на цей рік немає — не заперечуємо
  // індекс справи з листа року from → індекс для листа року y. З нового року нумерація могла змінитися, тож шукаємо ту саму назву, а не знайшли — справу, куди підшивають документи code.
  // Про стару справу нічого не відомо — індекс лишається, якщо під ним і тепер листування
  function caseNow(J, ix, from, y, code) {
    const N = nom(J, y);
    if (!N || (ix && Number(from) === N.y)) return ix || "";
    const was = nom(J, from), list = casesOf(N), c = (was ? casesOf(was) : cases(settings(J))).find((x) => x.ix === ix), own = code && caseOf(J, code, y);
    const same = list.find((x) => (c ? plain(x.name) === plain(c.name) : !was && x.ix === ix && /^(листування|звернення|заяви|запити|скарги|доповідні|службові)/.test(plain(x.name))));
    return same ? same.ix : own ? own.ix : "";
  }
  const ourMail = (S) => (/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/.exec(S.info || "") || [""])[0];

  // ---------- дані сайту ----------
  // посади з картки працівника: «Вчитель хімії, асистент вчителя» — дві, «Вчитель фізики, математики» — теж дві: вчитель фізики, вчитель математики
  function postsOf(role) {
    const out = [];
    for (const x of String(role || "").replace(/\s*\([^)]*\)/g, "").split(V.COMMA).map((t) => V.lowFirst(t)).filter(Boolean)) out.push(/^[ву]читель\s/.test(out[out.length - 1] || "") && /^\S*(ого|[иіїу]|ння|[сц]тва)(\s|$)/.test(x) ? `${out[out.length - 1].split(" ")[0]} ${x}` : x);
    return out;
  }
  // працівники: [{ name, posts: ["вчитель математики", …], subjects: "Математика, фізика" }]; ті, хто більше не працює (left), — лише коли left = true
  function people(staff, left) {
    const out = [];
    for (const g of (staff && staff.groups) || []) for (const p of g.people || []) if (p.name && !!p.left === !!left) out.push({ name: V.proper(p.name), posts: postsOf(p.role), subjects: String(p.subjects || "") });
    return out;
  }
  const grade = (cls) => parseInt(cls, 10) || 0;
  const nextClass = (cls) => String(cls).replace(/^\d+/, (n) => String(Number(n) + 1));
  const byClass = (a, b) => grade(a) - grade(b) || String(a).localeCompare(String(b), "uk");
  function context(J, D) {
    const S = settings(J), fix = S.forms || {}, staff = people(D && D.staff), classes = ((D && D.classes && D.classes.items) || []).filter((c) => c.name);
    const dir = S.dir || (staff.find((p) => /^директор/.test(p.posts[0] || "")) || {}).name || "";
    const C = {
      S, J, staff, classes, fix, dir, today: (D && D.today) || today(),
      deps: staff.filter((p) => /^заступник директора/.test(p.posts[0] || "")).map((p) => ({ name: p.name, post: p.posts[0] })),
      sec: (() => { const p = staff.find((x) => x.posts.some((t) => /секретар/.test(t))); return p ? { name: p.name, post: p.posts.find((t) => /секретар/.test(t)) } : null; })(),
      n: (x, c) => (x ? V.name(x, c, fix) : GAP), N: (x, c) => (x ? V.caps(x, c, fix) : GAP), s: (x, c) => (x ? V.short(x, c, fix) : GAP), p: (x, c) => (x ? V.post(x, c, fix) : GAP),
      fem: (x) => V.gender(x, fix) === "f",
      postOf: (name) => { const p = staff.find((x) => x.name === V.proper(name)); return p ? p.posts[0] || "" : knownPost(J, name); },
      teacher: (cls) => { const c = classes.find((x) => x.name === cls); return c && c.teacher ? V.proper(c.teacher) : ""; },
    };
    return C;
  }
  // хто й на якій посаді був у попередніх наказах і довідках, нові — першими: [{ name, post, out: звільнено }].
  // Так сторінка пам'ятає працівників, яких на сайті немає (кухарі, прибиральниці…). Після наказу про переведення посада — нова
  function history(J) {
    const out = [], date = (r) => `${r.date || ""}${String(r.n || 0).padStart(6, "0")}`;
    for (const o of [...((J && J.orders) || []), ...((J && J.certs) || [])].filter((r) => !r.off).sort((a, b) => (date(a) < date(b) ? 1 : -1))) for (const r of (o.f && Array.isArray(o.f.who) && o.f.who) || []) if (r && r.post && String(r.name || "").trim().includes(" ")) out.push({ name: V.proper(r.name), post: (o.tpl === "move" && o.f.post) || r.post, out: o.tpl === "fire" });
    return out;
  }
  const knownPost = (J, name) => { const nm = V.proper(name); return (history(J).find((x) => x.name === nm) || {}).post || ""; };

  // ---------- складання тексту ----------
  const END = (s) => (/[.!?:;]$/.test(s) ? s : s + ".");
  const text = (s, gap) => String(s || "").trim().replace(/([а-яіїєґ\d)»]{2,})[.\s]+$/i, "$1") || gap || GAP; // крапку в кінці прибираємо, але не в «Лісової О. П.»
  const q = (s) => `«${text(s).replace(/^[«"]|[»"]$/g, "")}»`;
  const lines = (s) => String(s || "").split("\n").map((x) => x.trim()).filter(Boolean);
  // нумеровані пункти: рядок або [рядок, [підпункти]]; порожні пропускаємо
  function items(list) {
    const out = [];
    let i = 0;
    for (const it of list) {
      if (!it || (Array.isArray(it) && !it[0])) continue;
      i++;
      if (Array.isArray(it)) { out.push(`${i}. ${it[0]}`); it[1].filter(Boolean).forEach((s, k) => out.push(`${i}.${k + 1}. ${s}`)); } else out.push(`${i}. ${END(it)}`);
    }
    return out;
  }
  const controlLine = (f, C) => {
    if (f.ctl === "none") return "";
    if (!f.ctl || f.ctl === "self") return "Контроль за виконанням цього наказу залишаю за собою.";
    return `Контроль за виконанням цього наказу покласти на ${C.p(C.postOf(f.ctl) || "заступник директора", "z")} ${C.s(f.ctl, "z")}`;
  };
  const controlName = (f, C) => (f.ctl === "none" ? "" : !f.ctl || f.ctl === "self" ? (C.dir ? V.short(C.dir) : "") : V.short(f.ctl));
  const dep = (C, re) => (C.deps.find((d) => re.test(d.post)) || C.deps[0] || {}).name || "self";
  const order = (pre, list) => [text(pre), "НАКАЗУЮ:", ...items(list)];
  const PUPIL = { n: ["учень", "учениця"], r: ["учня", "учениці"], d: ["учню", "учениці"], z: ["учня", "ученицю"] };
  const pupil = (C, name, c) => PUPIL[c][C.fem(name) ? 1 : 0];
  const bornText = (r) => (r.born ? `, ${dmy(r.born)} року народження` : "");
  const cls = (x) => (x ? `${x} класу` : `${GAP} класу`);
  const intoText = (r, extra) => `${bornText(r)}${extra || ""}${r.born || extra ? "," : ""} до ${cls(r.cls)}`; // «…, 12.03.2016 року народження, до 5-А класу» або просто «… до 5-А класу»
  const appBase = (f, C) => (f.par ? `заяви ${C.s(f.par, "r")}` : who(f).length > 1 ? "заяв батьків" : "заяви одного з батьків") + ` від ${dmy(f.app)}`;
  // доручення класним керівникам: кожному класу — свій
  function toTeachers(C, classes, task) {
    const list = uniq(classes.filter(Boolean)), named = list.map((c) => { const t = C.teacher(c); return `${c} класу${t ? ` ${C.s(t, "d")}` : ""}`; });
    return list.length ? `${list.length > 1 ? "Класним керівникам" : "Класному керівнику"} ${named.join(", ")} ${task}` : "";
  }
  const toSecretary = (C, task) => `${C.sec ? `${V.cap(C.p(C.sec.post, "d"))} ${C.s(C.sec.name, "d")}` : "Секретарю"} ${task}`;

  const ACT = {
    move: "Порядку зарахування, відрахування та переведення учнів до державних та комунальних закладів освіти для здобуття повної загальної середньої освіти, затвердженого наказом Міністерства освіти і науки України від 16.04.2018 № 367, зареєстрованим у Міністерстві юстиції України 05.05.2018 за № 564/32016 (зі змінами)",
    next: "Порядку переведення учнів закладу загальної середньої освіти на наступний рік навчання, затвердженого наказом Міністерства освіти і науки України від 14.07.2015 № 762, зареєстрованим у Міністерстві юстиції України 30.07.2015 за № 924/27369 (зі змінами)",
    own: "Положення про індивідуальну форму здобуття повної загальної середньої освіти, затвердженого наказом Міністерства освіти і науки України від 12.01.2016 № 8, зареєстрованим у Міністерстві юстиції України 03.02.2016 за № 184/28314 (зі змінами)",
    dist: "Положення про дистанційну форму здобуття повної загальної середньої освіти, затвердженого наказом Міністерства освіти і науки України від 08.09.2020 № 1115, зареєстрованим у Міністерстві юстиції України 28.09.2020 за № 941/35224 (зі змінами)",
    trip: "Інструкції щодо організації та проведення екскурсій і подорожей з учнівською та студентською молоддю, затвердженої наказом Міністерства освіти і науки України від 02.10.2014 № 1124, зареєстрованої в Міністерстві юстиції України 27.10.2014 за № 1341/26118",
  };
  // накази про рух учнів видають в АІКОМ: зміни до Порядку № 367 (зарахування, переведення між закладами, відрахування) і до Порядку № 762 (наступний рік навчання)
  const aikom = (act) => `Такі накази видають в електронній формі в АІКОМ (наказ МОН ${act}). Тут можна взяти номер, записати наказ у журнал і надрукувати копію; номер і дата мають бути ті самі, що в АІКОМ.`;
  const AIKOM = aikom("від 20.05.2024 № 714"), AIKOM_NEXT = aikom("від 06.02.2025 № 154");

  // ---------- поля форм ----------
  // { k: ключ, t: вид (text за замовчуванням, area, date, num, select, chk, class, classes, person, pupil, any, rows), l: назва, ph, opts, half: пів рядка, tip, opt: можна не заповнювати, auto: значення, поки не вписали свого, nm: ім'я людини (можна виправити відмінки) }
  // що пропонує список біля поля — за видом (person, pupil, any) або pick: post — посади цієї людини, posts — усі, duty — чиї обов'язки, why — на який час, par — хто подавав заяви, kids — учні 9 чи 11 класу, past — колишні учні, ref:шаблон — накази про цю людину; list — готові варіанти. В інших полях — те, що вписували раніше (spysky.js)
  // fresh — щоразу нове: людини може ще не бути в списках, а раніше вписаного не пропонуємо; former — і ті, хто вже не працює, post: ключ — куди вписати її посаду, of: ключ — чия це посада, якщо ім'я не в тому самому рядку
  // rows — кілька людей: cols(рядок) → поля, add — кнопка, more — назва другого й далі, one — лише одна людина, copy — що новий рядок бере з попереднього, all — кнопка «Увесь клас»
  const PERSON = { k: "name", t: "person", nm: true, l: "Прізвище, ім'я, по батькові" }, POST = { k: "post", pick: "post", l: "Посада", ph: "вчитель математики" };
  const KID = { k: "name", t: "pupil", nm: true, l: "Прізвище, ім'я, по батькові" }, CLS = { k: "cls", t: "class", l: "Клас", half: true }, BORN = { k: "born", t: "date", l: "Дата народження", half: true, opt: true };
  const APP = { k: "app", t: "date", l: "Дата заяви", half: true };
  const PAR = { k: "par", pick: "par", nm: true, l: "Хто подав заяву", ph: "Прізвище, ім'я, по батькові", half: true, opt: true, tip: "порожньо — «одного з батьків»" };
  const control = (C) => ({ k: "ctl", t: "select", l: "Контроль за виконанням", opts: [["self", "залишає за собою директор"], ...C.deps.map((d) => [d.name, V.short(d.name) + ", " + d.post]), ["none", "без такого пункту"]] });
  const CHK_T = { k: "tch", t: "chk", l: "Пункт для класного керівника" }, CHK_S = { k: "sec", t: "chk", l: "Пункт для секретаря" };
  const person = (C, name) => ({ name: name || "", post: name ? C.postOf(name) : "" });

  // ---------- кадрові накази ----------
  const LEAVES = {
    main: { l: "щорічна основна", t: "щорічну основну відпустку", per: 1 },
    part: { l: "частина щорічної основної", t: "частину щорічної основної відпустки", per: 1 },
    add: { l: "щорічна додаткова", t: "щорічну додаткову відпустку", per: 1 },
    kids: { l: "додаткова на дітей (ст. 19)", t: "додаткову відпустку", law: (w) => `як ${w ? "працівниці, яка має дітей" : "працівнику, який має дітей"}, відповідно до статті 19 Закону України «Про відпустки»`, days: 10, year: 1 },
    study: { l: "у зв'язку з навчанням", t: "додаткову оплачувану відпустку у зв'язку з навчанням", base: "довідка-виклик" },
    own26: { l: "без збереження зарплати, за згодою (ст. 26)", t: "відпустку без збереження заробітної плати", law: "відповідно до статті 26 Закону України «Про відпустки»", g: "k" },
    own25: { l: "без збереження зарплати, обов'язкова (ст. 25)", t: "відпустку без збереження заробітної плати", law: "відповідно до статті 25 Закону України «Про відпустки»", g: "k" },
    birth: { l: "у зв'язку з вагітністю та пологами", t: "відпустку у зв'язку з вагітністю та пологами", base: "листок непрацездатності", g: "k", days: 126 },
    care: { l: "для догляду за дитиною до 3 років", t: "відпустку для догляду за дитиною до досягнення нею трирічного віку", g: "k", open: 1 },
  };
  const leaveDays = (r) => Number(r.days) || (LEAVES[r.kind] || LEAVES.main).days || 0;
  const each = (rows, line, base) => (rows.length > 1 ? rows.flatMap((r, i) => [`${i + 1}. ${END(line(r))}`, base ? END(`Підстава: ${base(r)}`) : ""]) : rows.flatMap((r) => [END(line(r)), base ? END(`Підстава: ${base(r)}`) : ""])).filter(Boolean);
  const who = (f) => (Array.isArray(f.who) && f.who.length ? f.who : [{}]);
  const named = (f) => who(f).map((r) => r.name).filter(Boolean);
  const app = (C, r, extra) => `заява ${C.s(r.name, "r")} від ${dmy(r.app)}${extra ? `, ${extra}` : ""}`;
  const about = (f, C, one, many) => (who(f).length > 1 ? many : `${one} ${C.s(who(f)[0].name, "d")}`);
  const nm = (r, C, c) => `${C.N(r.name, c)}, ${C.p(r.post, c)}`;                   // «ЛІСОВОМУ Івану Петровичу, вчителю математики»

  const T = [];
  T.push({ id: "leave", g: "v", name: "Відпустка", hint: "Щорічна, навчальна, на дітей, без збереження зарплати, для догляду за дитиною",
    init: (C) => ({ who: [{ name: "", post: "", kind: "main", days: "", from: "", app: "" }] }),
    fields: (f, C) => [{ k: "who", t: "rows", l: "Працівник", add: "Ще один працівник", copy: ["kind", "days", "from", "to", "ext", "pf", "pt", "yr", "app"], cols: (r) => {
      const L = LEAVES[r.kind] || LEAVES.main, hol = L.open ? [] : holidays(r.from, leaveEnd(r.from, leaveDays(r)));
      return [PERSON, POST, { k: "kind", t: "select", l: "Відпустка", opts: Object.entries(LEAVES).map(([k, x]) => [k, x.l]) },
        ...(L.open ? [] : [{ k: "days", t: "num", l: "Календарних днів", half: true, auto: L.days ? String(L.days) : undefined, tip: r.kind === "main" ? "вчителям — 56" : r.kind === "birth" ? "за листком непрацездатності" : "" }]),
        { k: "from", t: "date", l: "З якого дня", half: true }, ...(L.open ? [{ k: "to", t: "date", l: "По який день", half: true }] : [{ k: "to", t: "date", l: "По який день", half: true, auto: leaveEnd(r.from, leaveDays(r), r.ext) }]),
        APP, ...(hol.length ? [{ k: "ext", t: "chk", l: `Подовжити на святкові дні: ${hol.map((d) => dmy(d).slice(0, 5)).join(", ")}`, tip: "під час воєнного стану святкові дні відпустку не подовжують" }] : []),
        ...(L.per ? [{ k: "pf", t: "date", l: "За період роботи: з", half: true }, { k: "pt", t: "date", l: "по", half: true, auto: isDate(r.pf) ? addDays(addYears(r.pf, 1), -1) : "" }] : []),
        ...(L.year ? [{ k: "yr", l: "За який рік", half: true, fresh: true, auto: isDate(r.from) ? r.from.slice(0, 4) : "" }] : [])];
    } }],
    make: (f, C) => {
      const rows = who(f), gs = uniq(rows.map((r) => (LEAVES[r.kind] || LEAVES.main).g || "v")), tips = [];
      const line = (r) => {
        const L = LEAVES[r.kind] || LEAVES.main, n = leaveDays(r), law = typeof L.law === "function" ? L.law(C.fem(r.name)) : L.law;
        const to = r.to || (L.open ? "" : leaveEnd(r.from, n, r.ext));
        return `${nm(r, C, "d")}, ${L.t}${L.open ? "" : ` тривалістю ${n > 0 ? count(n, "календарний день", "календарні дні", "календарних днів") : `${GAP} календарних днів`}`} з ${dmy(r.from)} по ${dmy(to)}` +
          (L.per ? ` за період роботи з ${dmy(r.pf)} по ${dmy(r.pt || (isDate(r.pf) ? addDays(addYears(r.pf, 1), -1) : ""))}` : "") + (L.year ? ` за ${r.yr || (isDate(r.from) ? r.from.slice(0, 4) : GAP)} рік` : "") + (law ? ` ${law}` : "");
      };
      if (gs.length > 1) tips.push("Тут відпустки з різним строком зберігання наказів (5 і 75 років). Оформіть їх окремими наказами.");
      if (gs[0] === "k" && gs.length === 1) tips.push("Такий наказ зберігають 75 років, тож він іде до групи «Кадрові».");
      if (rows.some((r) => r.kind === "kids")) tips.push("Скільки зберігати наказ про відпустку на дітей, у Переліку Мін'юсту прямо не сказано: фахівці радять по-різному, 5 або 75 років. Якщо у вас такі накази серед кадрових, виберіть журнал «Кадрові».");
      if (rows.some((r) => r.kind === "part" && Number(r.days) > 0 && Number(r.days) < 14)) tips.push("Хоча б одна частина щорічної відпустки має бути не менша за 14 календарних днів.");
      if (rows.some((r) => C.dir && r.name && V.proper(r.name) === C.dir)) tips.push("Відпустку директорові зазвичай надає засновник. Перевірте, чи потрібен цей наказ у ліцеї.");
      return { g: gs.includes("k") ? "k" : "v", title: about(f, C, "Про надання відпустки", "Про надання відпусток"), body: ["НАДАТИ:", ...each(rows, line, (r) => app(C, r, (LEAVES[r.kind] || {}).base))], ack: named(f), tips };
    } });
  T.push({ id: "trip", g: "v", name: "Відрядження", hint: "Поїздка працівників на семінар, курси, нараду, змагання",
    init: (C) => ({ who: [{ name: "", post: "" }], to: "", from: "", till: "", aim: "", pay: "law", base: "" }),
    fields: () => [{ k: "who", t: "rows", l: "Працівник", add: "Ще один працівник", cols: () => [PERSON, POST] }, { k: "to", l: "Куди: до…", ph: "м. Ужгорода, обласного центру туризму" }, { k: "from", t: "date", l: "З якого дня", half: true }, { k: "till", t: "date", l: "По який день", half: true },
      { k: "aim", l: "Мета: для…", ph: "участі в семінарі для вчителів математики" }, { k: "pay", t: "select", l: "Витрати", opts: [["law", "відшкодувати за чинним законодавством"], ["host", "за рахунок сторони, яка приймає"], ["none", "не писати"]] }, { k: "base", l: "Підстава", ph: "лист відділу освіти від 10.01.2027 № 15" }],
    make: (f, C) => {
      const rows = who(f), n = isDate(f.from) && isDate(f.till) && f.till >= f.from ? days(f.from, f.till) : 0;
      const where = `до ${text(f.to)} з ${dmy(f.from)} по ${dmy(f.till)}${n ? ` (${count(n, "календарний день", "календарні дні", "календарних днів")})` : ""} для ${text(f.aim)}`;
      const pay = { law: "Витрати на відрядження відшкодувати згідно з чинним законодавством на підставі підтвердних документів.", host: "Витрати на відрядження — за рахунок сторони, яка приймає." }[f.pay];
      return { title: rows.length > 1 ? "Про відрядження працівників" : `Про відрядження ${C.s(rows[0].name, "r")}`, ack: named(f),
        body: rows.length > 1 ? [`ВІДРЯДИТИ ${where}:`, ...rows.map((r, i) => `${i + 1}. ${nm(r, C, "z")}${i < rows.length - 1 ? ";" : "."}`), pay, `Підстава: ${END(text(f.base))}`].filter(Boolean) : ["ВІДРЯДИТИ:", END(`${nm(rows[0], C, "z")}, ${where}`), pay, `Підстава: ${END(text(f.base))}`].filter(Boolean) };
    } });
  T.push({ id: "v-free", g: "v", name: "Інший", hint: "Свій текст; наказ, який зберігають 5 років", free: true });

  T.push({ id: "hire", g: "k", name: "Прийняття на роботу", hint: "Основна робота або сумісництво",
    init: () => ({ who: [{ name: "", post: "" }], from: "", work: "main", load: "", term: "", test: "", app: "" }),
    fields: () => [{ k: "who", t: "rows", one: true, l: "Працівник", cols: () => [Object.assign({}, PERSON, { fresh: true, ph: "Прізвище Ім'я По батькові" }), POST] }, { k: "from", t: "date", l: "З якого дня", half: true }, { k: "work", t: "select", l: "Робота", half: true, opts: [["main", "основна"], ["part", "за сумісництвом"]] },
      { k: "load", l: "Обсяг роботи: з…", ph: "педагогічним навантаженням 18 годин на тиждень" }, { k: "term", l: "Якщо не постійно", ph: "до 31.05.2027 або на час відпустки Лісової О. П.", opt: true }, { k: "test", l: "Випробування", ph: "2 місяці", half: true, opt: true, tip: "порожньо — без випробування" }, APP],
    make: (f, C) => {
      const r = who(f)[0];
      return { title: `Про прийняття на роботу ${C.s(r.name, "r")}`, ack: named(f), tips: ["До початку роботи надішліть повідомлення про прийняття працівника до податкової служби."],
        body: ["ПРИЙНЯТИ:", END([`${C.N(r.name, "z")} на посаду ${C.p(r.post, "r")} з ${dmy(f.from)}`, f.work === "part" ? "за сумісництвом" : "за основним місцем роботи", f.load ? `з ${text(f.load)}` : "", text(f.term, " ").trim(), f.test ? `з випробуванням ${text(f.test)}` : "", "з оплатою праці згідно зі штатним розписом"].filter(Boolean).join(", ")), END(`Підстава: заява ${C.s(r.name, "r")} від ${dmy(f.app)}`)] };
    } });
  const FIRE = {
    own: { l: "за власним бажанням (ст. 38)", t: "за власним бажанням, стаття 38 КЗпП України" },
    both: { l: "за угодою сторін (п. 1 ст. 36)", t: "за угодою сторін, пункт 1 частини першої статті 36 КЗпП України" },
    term: { l: "закінчився строк договору (п. 2 ст. 36)", t: "у зв'язку із закінченням строку трудового договору, пункт 2 частини першої статті 36 КЗпП України" },
    move: { l: "переведення до іншого роботодавця (п. 5 ст. 36)", t: "у зв'язку з переведенням до іншого роботодавця, пункт 5 частини першої статті 36 КЗпП України" },
    other: { l: "інша причина", t: "" },
  };
  T.push({ id: "fire", g: "k", name: "Звільнення",
    init: () => ({ who: [{ name: "", post: "" }], from: "", why: "own", whyText: "", comp: "", app: "" }),
    fields: (f) => [{ k: "who", t: "rows", one: true, l: "Працівник", cols: () => [Object.assign({}, PERSON, { former: true }), POST] }, { k: "from", t: "date", l: "Останній робочий день", half: true }, APP, { k: "why", t: "select", l: "Причина", opts: Object.entries(FIRE).map(([k, x]) => [k, x.l]) },
      ...(f.why === "other" ? [{ k: "whyText", l: "Причина і стаття закону", ph: "у зв'язку з…, стаття … КЗпП України" }] : []), { k: "comp", t: "num", l: "Компенсація: днів невикористаної відпустки", opt: true, tip: "порожньо — без цього пункту" }],
    make: (f, C) => {
      const r = who(f)[0], n = Number(f.comp);
      return { title: `Про звільнення ${C.s(r.name, "r")}`, ack: named(f), tips: ["У день звільнення працівник отримує копію наказу, повідомлення про нараховані суми й розрахунок (стаття 47 КЗпП)."],
        body: ["ЗВІЛЬНИТИ:", END(`${nm(r, C, "z")}, ${dmy(f.from)} ${f.why === "other" ? text(f.whyText) : (FIRE[f.why] || FIRE.own).t}`), n > 0 ? `Виплатити грошову компенсацію за ${count(n, "календарний день", "календарні дні", "календарних днів")} невикористаної щорічної відпустки.` : "", END(`Підстава: заява ${C.s(r.name, "r")} від ${dmy(f.app)}`)].filter(Boolean) };
    } });
  T.push({ id: "move", g: "k", name: "Переведення", hint: "На іншу посаду в ліцеї",
    init: () => ({ who: [{ name: "", post: "" }], post: "", from: "", term: "", app: "" }),
    fields: () => [{ k: "who", t: "rows", one: true, l: "Працівник", cols: () => [PERSON, Object.assign({}, POST, { l: "Теперішня посада" })] }, { k: "post", pick: "posts", l: "Нова посада", ph: "вчитель початкових класів" }, { k: "from", t: "date", l: "З якого дня", half: true }, APP, { k: "term", l: "Якщо не постійно", ph: "до 31.05.2027", opt: true }],
    make: (f, C) => { const r = who(f)[0]; return { title: `Про переведення ${C.s(r.name, "r")}`, ack: named(f), body: ["ПЕРЕВЕСТИ:", END(`${nm(r, C, "z")}, на посаду ${C.p(f.post, "r")} з ${dmy(f.from)}${f.term ? ` ${text(f.term)}` : ""}`), END(`Підстава: заява ${C.s(r.name, "r")} від ${dmy(f.app)}`)] }; } });
  T.push({ id: "extra", g: "k", name: "Доплата", hint: "Доплати й надбавки одному чи кільком працівникам",
    init: () => ({ who: [{ name: "", post: "", why: "", pct: "" }], from: "", to: "", base: "" }),
    fields: () => [{ k: "who", t: "rows", l: "Працівник", add: "Ще один працівник", copy: ["why", "pct"], cols: () => [PERSON, POST, { k: "why", l: "За що: за…", ph: "перевірку зошитів" }, { k: "pct", l: "Відсотків", t: "num", half: true }] }, { k: "from", t: "date", l: "З якого дня", half: true }, { k: "to", t: "date", l: "По який день", half: true, opt: true }, { k: "base", l: "Підстава", ph: "тарифікація, витяг із протоколу", opt: true }],
    make: (f, C) => ({ title: about(f, C, "Про встановлення доплати", "Про встановлення доплат"), ack: named(f),
      body: ["ВСТАНОВИТИ ДОПЛАТУ:", ...each(who(f), (r) => `${nm(r, C, "d")}, за ${text(r.why)} у розмірі ${Number(r.pct) > 0 ? count(Number(r.pct), "відсоток", "відсотки", "відсотків") : `${GAP} відсотків`} посадового окладу (ставки заробітної плати) з ${dmy(f.from)}${f.to ? ` по ${dmy(f.to)}` : ""}`), f.base ? `Підстава: ${END(text(f.base))}` : ""].filter(Boolean) }) });
  T.push({ id: "health", g: "k", name: "Допомога на оздоровлення", hint: "Педагогам до щорічної відпустки; окремим наказом, бо зберігають його 75 років",
    init: () => ({ who: [{ name: "", post: "", from: "" }] }),
    fields: () => [{ k: "who", t: "rows", l: "Працівник", add: "Ще один працівник", copy: ["from"], cols: () => [PERSON, POST, { k: "from", t: "date", l: "Відпустка з", half: true }] }],
    make: (f, C) => ({ title: about(f, C, "Про виплату допомоги на оздоровлення", "Про виплату допомоги на оздоровлення"), ack: named(f),
      body: ["ВИПЛАТИТИ:", ...each(who(f), (r) => `${nm(r, C, "d")}, допомогу на оздоровлення в розмірі місячного посадового окладу (ставки заробітної плати) у зв'язку з наданням щорічної відпустки з ${dmy(r.from)}`), "Підстава: стаття 57 Закону України «Про освіту», накази про надання відпусток."] }) });
  T.push({ id: "acting", g: "k", name: "Виконання обов'язків", hint: "За директора чи іншого працівника, поки його немає",
    init: () => ({ who: [{ name: "", post: "" }], duty: "директора ліцею", why: "", from: "", to: "", pay: "", base: "" }),
    fields: () => [{ k: "who", t: "rows", one: true, l: "На кого", cols: () => [PERSON, POST] }, { k: "duty", pick: "duty", l: "Чиї обов'язки", ph: "директора ліцею" }, { k: "why", pick: "why", l: "На час…", ph: "щорічної відпустки Лісової О. П." }, { k: "from", t: "date", l: "З якого дня", half: true }, { k: "to", t: "date", l: "По який день", half: true }, { k: "pay", l: "Доплата", ph: "у розмірі різниці в посадових окладах", opt: true }, { k: "base", l: "Підстава", ph: "наказ про відпустку від 01.06.2027 № 12-в", opt: true }],
    make: (f, C) => { const r = who(f)[0]; return { title: `Про покладання обов'язків на ${C.s(r.name, "z")}`, ack: named(f), body: ["ПОКЛАСТИ:", END(`на ${nm(r, C, "z")}, виконання обов'язків ${text(f.duty)} на час ${text(f.why)} з ${dmy(f.from)} по ${dmy(f.to)}${f.pay ? ` з доплатою ${text(f.pay)}` : ""}`), f.base ? END(`Підстава: ${text(f.base)}`) : ""].filter(Boolean) }; } });
  T.push({ id: "thanks", g: "k", name: "Подяка", hint: "Подяка чи грамота працівникам",
    init: () => ({ who: [{ name: "", post: "" }], kind: "thanks", why: "", base: "" }),
    fields: () => [{ k: "kind", t: "select", l: "Відзнака", opts: [["thanks", "подяка"], ["paper", "грамота ліцею"]] }, { k: "who", t: "rows", l: "Працівник", add: "Ще один працівник", cols: () => [PERSON, POST] }, { k: "why", l: "За що: за…", ph: "сумлінну працю та з нагоди Дня працівників освіти" }, { k: "base", l: "Підстава", ph: "рішення педагогічної ради від 01.10.2027 № 3", opt: true }],
    make: (f, C) => {
      const rows = who(f), paper = f.kind === "paper", c = paper ? "z" : "d";
      const list = rows.length > 1 ? rows.map((r, i) => `${i + 1}. ${nm(r, C, c)}${i < rows.length - 1 ? ";" : "."}`) : [END(nm(rows[0], C, c))];
      return { title: paper ? "Про нагородження грамотою" : "Про оголошення подяки", ack: named(f), body: [`${paper ? "НАГОРОДИТИ ГРАМОТОЮ" : "ОГОЛОСИТИ ПОДЯКУ"} за ${text(f.why)}:`, ...list, f.base ? END(`Підстава: ${text(f.base)}`) : ""].filter(Boolean) };
    } });
  T.push({ id: "courses", g: "k", name: "Підвищення кваліфікації", hint: "Направлення на курси",
    init: () => ({ who: [{ name: "", post: "" }], to: "", from: "", till: "", base: "" }),
    fields: () => [{ k: "who", t: "rows", l: "Працівник", add: "Ще один працівник", cols: () => [PERSON, POST] }, { k: "to", l: "Куди: до…", ph: "обласного інституту післядипломної освіти" }, { k: "from", t: "date", l: "З якого дня", half: true }, { k: "till", t: "date", l: "По який день", half: true }, { k: "base", l: "Підстава", ph: "план підвищення кваліфікації на 2027 рік" }],
    make: (f, C) => ({ title: "Про направлення на підвищення кваліфікації", ack: named(f), body: ["НАПРАВИТИ:", ...each(who(f), (r) => `${nm(r, C, "z")}, на підвищення кваліфікації до ${text(f.to)} з ${dmy(f.from)} по ${dmy(f.till)} зі збереженням середньої заробітної плати`), END(`Підстава: ${text(f.base)}`)] }) });
  T.push({ id: "k-free", g: "k", name: "Інший", hint: "Свій текст; наказ, який зберігають 75 років", free: true });

  // ---------- рух учнів ----------
  T.push({ id: "in", g: "u", name: "Зарахування", hint: "Одного чи кількох учнів",
    init: (C) => ({ who: [{ name: "", cls: "", born: "" }], from: C.today, out: "", par: "", app: "", tch: true, sec: true, ctl: dep(C, /навчально/) }),
    fields: (f, C) => [{ k: "who", t: "rows", l: "Учень", add: "Ще один учень", copy: ["cls"], cols: () => [Object.assign({}, KID, { fresh: true }), CLS, BORN] }, { k: "from", t: "date", l: "Зарахувати з", half: true }, APP, PAR, { k: "out", l: "Звідки прибув: з…", ph: "назва попереднього закладу", half: true, opt: true }, CHK_T, CHK_S, control(C)],
    make: (f, C) => {
      const rows = who(f), one = rows.length === 1, r = rows[0], t = C.teacher(r.cls);
      const from = f.out ? `, ${one ? (C.fem(r.name) ? "переведену" : "переведеного") : "переведених"} з ${text(f.out)}` : "";
      return { title: one ? `Про зарахування ${C.s(r.name, "r")} до ${cls(r.cls)}` : "Про зарахування учнів до ліцею", tips: [AIKOM],
        body: order(`Відповідно до ${ACT.move}, на підставі ${appBase(f, C)}`, [
          one ? `Зарахувати ${C.n(r.name, "z")}${intoText(r, from)} з ${dmy(f.from)}` : [`Зарахувати з ${dmy(f.from)}${from}:`, rows.map((x, i) => `${C.n(x.name, "z")}${intoText(x)}${i < rows.length - 1 ? ";" : "."}`)],
          f.tch && toTeachers(C, rows.map((x) => x.cls), `внести ${one ? pupil(C, r.name, "z") : "учнів"} до списку класу в класному журналі`), f.sec && toSecretary(C, `оформити ${one ? "особову справу" : "особові справи"}, внести відомості до алфавітної книги й АІКОМ`), controlLine(f, C)]),
        resp: [f.tch && t, f.sec && C.sec && C.sec.name], ctl: controlName(f, C) };
    } });
  const OUT = { move: { l: "переведення до іншого закладу", t: (f) => `у зв'язку з переведенням до ${text(f.to)}` }, college: { l: "зарахування до іншого закладу після 9 класу", t: (f) => `у зв'язку із зарахуванням до іншого закладу освіти: ${text(f.to)}` }, abroad: { l: "виїзд за кордон на постійне проживання", t: (f) => `у зв'язку з виїздом на постійне місце проживання за межі України${f.to ? ` (${text(f.to)})` : ""}` }, other: { l: "інша причина", t: (f) => text(f.to) } };
  T.push({ id: "out", g: "u", name: "Відрахування", hint: "Переведення до іншого закладу, виїзд, інша причина",
    init: (C) => ({ who: [{ name: "", cls: "", born: "" }], from: C.today, why: "move", to: "", par: "", app: "", doc: "", tch: true, sec: true, ctl: dep(C, /навчально/) }),
    fields: (f, C) => [{ k: "who", t: "rows", l: "Учень", add: "Ще один учень", copy: ["cls"], cols: () => [KID, CLS, BORN] }, { k: "from", t: "date", l: "Відрахувати з", half: true }, APP, { k: "why", t: "select", l: "Причина", opts: Object.entries(OUT).map(([k, x]) => [k, x.l]) },
      { k: "to", l: { move: "Куди: до…", college: "Назва закладу", abroad: "Країна", other: "Причина: у зв'язку з…" }[f.why] || "Куди", ph: { move: "назви закладу, населений пункт", other: "у зв'язку з…" }[f.why] || "", opt: f.why === "abroad" }, PAR, { k: "doc", l: "Ще підстава: та…", ph: "запиту нового закладу в АІКОМ від 12.01.2027", half: true, opt: true }, CHK_T, CHK_S, control(C)],
    make: (f, C) => {
      const rows = who(f), one = rows.length === 1, r = rows[0], t = C.teacher(r.cls), why = (OUT[f.why] || OUT.move).t(f);
      return { title: one ? `Про відрахування ${C.s(r.name, "r")} з ${cls(r.cls)}` : "Про відрахування учнів",
        tips: [AIKOM, f.why === "move" && "Запит на відрахування надсилає в АІКОМ новий заклад. Погодити його й відрахувати учня треба впродовж 5 робочих днів.", f.why === "abroad" && "Підстава для відрахування — виїзд саме на постійне проживання.",
          (f.why === "move" || f.why === "abroad") && "Якщо учень — сирота чи позбавлений батьківського піклування, не пізніше наступного робочого дня після наказу повідомте службу у справах дітей."].filter(Boolean),
        body: order(`Відповідно до ${ACT.move}, на підставі ${appBase(f, C)}${f.doc ? ` та ${text(f.doc)}` : ""}`, [
          one ? `Відрахувати ${C.n(r.name, "z")}${bornText(r)}, ${pupil(C, r.name, "z")} ${cls(r.cls)}, з ${dmy(f.from)} ${why}` : [`Відрахувати з ${dmy(f.from)} ${why}:`, rows.map((x, i) => `${C.n(x.name, "z")}${bornText(x)}, ${pupil(C, x.name, "z")} ${cls(x.cls)}${i < rows.length - 1 ? ";" : "."}`)],
          f.tch && toTeachers(C, rows.map((x) => x.cls), "зробити запис про вибуття в класному журналі"), f.sec && toSecretary(C, `передати ${one ? "особову справу" : "особові справи"} в установленому порядку, внести зміни до алфавітної книги й АІКОМ`), controlLine(f, C)]),
        resp: [f.tch && t, f.sec && C.sec && C.sec.name], ctl: controlName(f, C) };
    } });
  const protocol = [{ k: "pn", l: "Протокол педради №", half: true, fresh: true }, { k: "pd", t: "date", l: "від", half: true }];
  T.push({ id: "next", g: "u", name: "До наступного класу", hint: "Переведення всіх класів наприкінці навчального року",
    init: (C) => ({ pn: "", pd: "", from: "", tch: true, sec: true, ctl: dep(C, /навчально/) }),
    fields: (f, C) => [...protocol, { k: "from", t: "date", l: "Перевести з", half: true, tip: "класи й кількість учнів — із сайту, їх можна поправити на аркуші" }, CHK_T, CHK_S, control(C)],
    make: (f, C) => {
      const list = C.classes.filter((c) => ![9, 11].includes(grade(c.name))).sort((a, b) => byClass(a.name, b.name));
      return { title: "Про переведення учнів на наступний рік навчання",
        tips: [AIKOM_NEXT, "Рішення педагогічної ради впродовж п'яти робочих днів оприлюднюють на інформаційному стенді.", "9 клас — у наказі «Випуск 9 і 11 класів»: там можна й перевести до 10 класу тих, хто лишається."],
        body: order(`Відповідно до ${ACT.next}, на підставі результатів підсумкового оцінювання та рішення педагогічної ради (протокол від ${dmy(f.pd)} № ${text(f.pn)})`, [
          [`Перевести на наступний рік навчання з ${dmy(f.from)}:`, list.map((c, i) => `учнів ${c.name} класу — до ${nextClass(c.name)} класу (${count(Number(c.students) || 0, "учень", "учні", "учнів")})${i < list.length - 1 ? ";" : "."}`)],
          f.tch && "Класним керівникам 1–8, 10 класів повідомити учнів і батьків про переведення, видати свідоцтва досягнень (табелі) та оформити особові справи", f.sec && toSecretary(C, "внести зміни до алфавітної книги й АІКОМ"), controlLine(f, C)]),
        resp: [f.sec && C.sec && C.sec.name], ctl: controlName(f, C) };
    } });
  T.push({ id: "grad", g: "u", name: "Випуск 9 і 11 класів", hint: "Здобули базову чи повну загальну середню освіту",
    init: (C) => ({ gr: "9", pn: "", pd: "", from: "", names: "", ten: "", sec: true, ctl: dep(C, /навчально/) }),
    fields: (f, C) => [{ k: "gr", t: "select", l: "Випуск", opts: [["9", "9 клас — базова середня освіта"], ["11", "11 клас — повна загальна середня освіта"]] }, ...protocol, ...(f.gr === "11" ? [{ k: "from", t: "date", l: "Дата випуску", half: true }] : []),
      { k: "names", t: "area", l: "Випускники, кожен з нового рядка", ph: "Лісова Олена Петрівна", opt: true, tip: "порожньо — «згідно зі списком (додається)»", pick: "kids", fill: "pupils" },
      ...(f.gr === "11" ? [] : [{ k: "ten", t: "area", l: "Переходять до 10 класу ліцею, кожен з нового рядка", ph: "Лісова Олена Петрівна", opt: true, tip: "порожньо — без пункту про 10 клас", pick: "kids", fill: "pupils" }, ...(lines(f.ten).length ? [{ k: "from", t: "date", l: "Перевести до 10 класу з", half: true }] : [])]), CHK_S, control(C)],
    make: (f, C) => {
      const full = f.gr === "11", list = C.classes.filter((c) => grade(c.name) === Number(f.gr)).sort((a, b) => byClass(a.name, b.name)), names = lines(f.names).map(V.proper), ten = full ? [] : lines(f.ten).map(V.proper), n = names.length || list.reduce((s, c) => s + (Number(c.students) || 0), 0);
      const which = list.length ? `${list.map((c) => c.name).join(", ")} ${list.length > 1 ? "класів" : "класу"}` : `${f.gr} класу`, edu = full ? "повну загальну середню освіту" : "базову середню освіту", eduR = full ? "повної загальної середньої освіти" : "базової середньої освіти";
      return { title: `Про випуск учнів ${which}${ten.length ? " та переведення до 10 класу" : ""}`, tips: [full ? AIKOM : AIKOM_NEXT, !full && "Хто не лишається в ліцеї, того відраховують окремим наказом за заявою батьків."].filter(Boolean),
        body: order(`На підставі рішення педагогічної ради (протокол від ${dmy(f.pd)} № ${text(f.pn)}) та результатів навчання учнів`, [
          names.length ? [`Вважати такими, що здобули ${edu}, учнів ${which}:`, names.map((x, i) => `${C.n(x, "z")}${i < names.length - 1 ? ";" : "."}`)] : `Вважати такими, що здобули ${edu}, учнів ${which} (${count(n, "учень", "учні", "учнів")}) згідно зі списком (додається)`,
          `Видати випускникам свідоцтва про здобуття ${eduR} з додатками до них`, ten.length > 0 && [`Перевести до 10 класу ліцею з ${dmy(f.from)}:`, ten.map((x, i) => `${C.n(x, "z")}${i < ten.length - 1 ? ";" : "."}`)],
          full && `Відрахувати випускників зі складу учнів ліцею з ${dmy(f.from)}`, f.sec && toSecretary(C, `зробити записи в алфавітній книзі, книзі обліку виданих документів та АІКОМ`), controlLine(f, C)]),
        resp: [f.sec && C.sec && C.sec.name], ctl: controlName(f, C) };
    } });
  const OWNFORM = { home: { l: "педагогічний патронаж", t: "педагогічний патронаж", base: "медичного висновку" }, family: { l: "сімейна (домашня)", t: "сімейна (домашня) форма", base: "" }, ext: { l: "екстернат", t: "екстернатна форма", base: "" } };
  T.push({ id: "own", g: "u", name: "Індивідуальна форма", hint: "Педагогічний патронаж, сімейна форма, екстернат",
    init: (C) => ({ who: [{ name: "", cls: "", born: "" }], kind: "home", from: "", to: "", par: "", app: "", doc: "", pn: "", pd: "", tch: true, ctl: dep(C, /навчально/) }),
    fields: (f, C) => [{ k: "who", t: "rows", one: true, l: "Учень", cols: () => [KID, CLS, BORN] }, { k: "kind", t: "select", l: "Форма", opts: Object.entries(OWNFORM).map(([k, x]) => [k, x.l]) }, { k: "from", t: "date", l: "З якого дня", half: true }, { k: "to", t: "date", l: "По який день", half: true }, APP, PAR, ...(f.kind === "home" ? [{ k: "doc", l: "Медичний висновок", ph: "від 10.01.2027 № 15" }] : []), ...protocol.map((x) => Object.assign({}, x, { opt: true })), CHK_T, control(C)],
    make: (f, C) => {
      const r = who(f)[0], F = OWNFORM[f.kind] || OWNFORM.home, w = C.fem(r.name), t = C.teacher(r.cls);
      return { title: `Про організацію навчання ${C.s(r.name, "r")} за індивідуальною формою`,
        body: order(`Відповідно до ${ACT.own}, на підставі ${appBase(f, C)}${F.base ? `, ${F.base} ${text(f.doc)}` : ""}${f.pn ? `, рішення педагогічної ради (протокол від ${dmy(f.pd)} № ${text(f.pn)})` : ""}`, [
          `Організувати для ${C.n(r.name, "r")}${bornText(r)}, ${pupil(C, r.name, "r")} ${cls(r.cls)}, здобуття освіти за індивідуальною формою (${F.t}) з ${dmy(f.from)} по ${dmy(f.to)}`,
          f.kind === "home" ? "Затвердити індивідуальний навчальний план і розклад занять (додаються)" : "Затвердити індивідуальний навчальний план і графік оцінювання (додаються)",
          f.kind === "home" ? "Учителям-предметникам проводити заняття за розкладом і вести облік у журналі" : "Учителям-предметникам надавати консультації та проводити оцінювання за графіком",
          f.tch && toTeachers(C, [r.cls], `ознайомити батьків ${w ? "учениці" : "учня"} з індивідуальним навчальним планом`), controlLine(f, C)]),
        resp: [f.tch && t], ctl: controlName(f, C) };
    } });
  T.push({ id: "u-free", g: "u", name: "Інший", hint: "Свій текст", free: true });

  // ---------- основна діяльність і господарські ----------
  T.push({ id: "tour", g: "o", name: "Екскурсія", hint: "Поїздка чи екскурсія з учнями",
    init: (C) => ({ to: "", aim: "", from: "", till: "", cls: [], cnt: "", who: [{ name: "", post: "" }], route: "", out: "", back: "", car: "", ctl: dep(C, / виховної/) }),
    fields: (f, C) => [{ k: "to", l: "Куди: до…", ph: "м. Мукачева, замку «Паланок»" }, { k: "aim", l: "Мета: для…", ph: "ознайомлення з історією краю" }, { k: "from", t: "date", l: "Виїзд", half: true }, { k: "till", t: "date", l: "Повернення", half: true, auto: f.from }, { k: "cls", t: "classes", l: "Класи" }, { k: "cnt", t: "num", l: "Скільки учнів", half: true, auto: String(C.classes.filter((c) => (f.cls || []).includes(c.name)).reduce((s, c) => s + (Number(c.students) || 0), 0) || "") },
      { k: "who", t: "rows", l: "Керівник групи", more: "Заступник керівника", add: "Додати заступника", cols: () => [PERSON, POST] }, { k: "route", l: "Маршрут", ph: "с. Кушниця — м. Мукачево — с. Кушниця" }, { k: "out", l: "Виїзд о", ph: "08:00", half: true, fresh: true }, { k: "back", l: "Повернення о", ph: "18:00", half: true, fresh: true }, { k: "car", l: "Транспорт", ph: "шкільний автобус", opt: true }, control(C)],
    make: (f, C) => {
      const rows = who(f), lead = rows[0], till = f.till || f.from, sum = Number(f.cnt) || C.classes.filter((c) => (f.cls || []).includes(c.name)).reduce((s, c) => s + (Number(c.students) || 0), 0);
      const kids = `для учнів ${(f.cls || []).length ? `${f.cls.join(", ")} ${f.cls.length > 1 ? "класів" : "класу"}` : `${GAP} класу`}${sum ? ` (${count(sum, "учень", "учні", "учнів")})` : ""}`;
      return { title: `Про проведення екскурсії до ${text(f.to)}`, tips: ["До наказу додайте список учасників; письмову згоду батьків збирає керівник групи."],
        body: order(`Відповідно до ${ACT.trip}, для ${text(f.aim)}`, [
          `Провести ${f.from && till !== f.from ? `з ${dmy(f.from)} по ${dmy(till)}` : dmy(f.from)} екскурсію до ${text(f.to)} ${kids}`,
          `Призначити керівником групи ${C.n(lead.name, "z")}, ${C.p(lead.post, "z")}${rows.length > 1 ? `, ${rows.length > 2 ? "заступниками" : "заступником"} керівника групи — ${rows.slice(1).map((r) => `${C.n(r.name, "z")}, ${C.p(r.post, "z")}`).join("; ")}` : ""}. Покласти на ${rows.length > 1 ? "них" : C.fem(lead.name) ? "неї" : "нього"} відповідальність за життя і здоров'я учнів під час поїздки`,
          `Затвердити маршрут: ${text(f.route)}. Виїзд о ${text(f.out)}, повернення о ${text(f.back)}${f.car ? `. Транспорт — ${text(f.car)}` : ""}`,
          "Затвердити список учасників (додається)",
          [`Керівнику групи ${C.s(lead.name, "d")}:`, ["провести з учнями інструктаж із безпеки життєдіяльності й записати його в журналі;", "отримати письмову згоду батьків;", "мати із собою список учасників із телефонами батьків та аптечку."]], controlLine(f, C)]),
        resp: rows.map((r) => r.name), ctl: controlName(f, C) };
    } });
  // вид заходу: родовий і знахідний відмінки
  const EVENTS = { zakhid: ["захід", "заходу", "захід"], sviato: ["свято", "свята", "свято"], konkurs: ["конкурс", "конкурсу", "конкурс"], tyzhden: ["тиждень", "тижня", "тиждень"], kontsert: ["концерт", "концерту", "концерт"], vystavka: ["виставка", "виставки", "виставку"], zmahannia: ["змагання", "змагань", "змагання"], aktsiia: ["акція", "акції", "акцію"], olimp: ["олімпіада", "олімпіади", "олімпіаду"] };
  T.push({ id: "event", g: "o", name: "Захід", hint: "Свято, конкурс, концерт, змагання, акція",
    init: (C) => ({ kind: "zakhid", name: "", aim: "", from: "", till: "", place: "", kids: "", who: [{ name: "", post: "" }], tasks: "", ctl: dep(C, / виховної/) }),
    fields: (f, C) => [{ k: "kind", t: "select", l: "Що", half: true, opts: Object.entries(EVENTS).map(([k, x]) => [k, x[0]]) }, { k: "name", l: "Назва (без лапок)", ph: "День рідної мови", half: true }, { k: "aim", l: "Мета: з метою…", ph: "виховання любові до рідної мови" }, { k: "from", t: "date", l: "Дата", half: true }, { k: "till", t: "date", l: "По який день", half: true, opt: true }, { k: "place", l: "Де", ph: "в актовій залі ліцею", half: true, opt: true }, { k: "kids", l: "Для кого: для…", ph: "учнів 5–8 класів", half: true, opt: true },
      { k: "who", t: "rows", l: "Відповідальна особа", more: "Ще одна відповідальна особа", add: "Ще одна відповідальна особа", cols: () => [PERSON, POST] }, { k: "tasks", t: "area", l: "Доручення, кожне з нового рядка", ph: "Класним керівникам 5–8 класів забезпечити участь учнів", opt: true }, control(C)],
    make: (f, C) => {
      const E = EVENTS[f.kind] || EVENTS.zakhid, rows = who(f);
      return { title: `Про проведення ${E[1]} ${q(f.name)}`,
        body: order(`З метою ${text(f.aim)}`, [`Провести ${f.from && f.till && f.till !== f.from ? `з ${dmy(f.from)} по ${dmy(f.till)}` : dmy(f.from)}${f.place ? ` ${text(f.place)}` : ""} ${E[2]} ${q(f.name)}${f.kids ? ` для ${text(f.kids)}` : ""}`,
          `${rows.length > 1 ? "Відповідальними" : "Відповідальною особою"} за підготовку й проведення призначити ${rows.map((r) => `${C.n(r.name, "z")}, ${C.p(r.post, "z")}`).join("; ")}`, ...lines(f.tasks), controlLine(f, C)]),
        resp: rows.map((r) => r.name), ctl: controlName(f, C) };
    } });
  const commission = (id, g, ph) => T.push({ id, g, name: "Комісія", hint: g === "a" ? "Інвентаризація, списання, приймання" : "Комісія чи робоча група",
    init: (C) => ({ what: "", aim: "", who: [{ name: "", post: "" }, { name: "", post: "" }, { name: "", post: "" }], task: "", till: "", ctl: "self" }),
    fields: (f, C) => [{ k: "what", l: "Комісія…", ph }, { k: "aim", l: "Мета: з метою…", ph: "перевірки збереження майна", opt: true }, { k: "who", t: "rows", l: "Голова комісії", more: "Член комісії", add: "Ще один член комісії", cols: () => [PERSON, POST] }, { k: "task", l: "Завдання: комісії…", ph: "скласти акт і подати його директорові", opt: true }, { k: "till", t: "date", l: "До якого дня", half: true, opt: true }, control(C)],
    make: (f, C) => {
      const rows = who(f), line = (r) => `${C.n(r.name)}, ${C.p(r.post)}`;
      return { title: `Про створення комісії ${text(f.what)}`,
        body: order(f.aim ? `З метою ${text(f.aim)}` : `На виконання вимог чинного законодавства`, [
          [`Створити комісію ${text(f.what)} у складі:`, [`голова комісії — ${line(rows[0])}${rows.length > 1 ? ";" : "."}`, ...rows.slice(1).map((r, i) => `член комісії — ${line(r)}${i < rows.length - 2 ? ";" : "."}`)]], f.task && `Комісії ${text(f.task)}${f.till ? ` до ${dmy(f.till)}` : ""}`, controlLine(f, C)]),
        resp: [rows[0].name], ack: named(f), ctl: controlName(f, C) };
    } });
  const responsible = (id, g, ph) => T.push({ id, g, name: "Відповідальна особа", hint: "Призначити відповідального за ділянку роботи",
    init: (C) => ({ what: "", who: [{ name: "", post: "" }], from: C.today, tasks: "", ctl: "self" }),
    fields: (f, C) => [{ k: "what", l: "За що: за…", ph }, { k: "who", t: "rows", one: true, l: "Кого призначити", cols: () => [PERSON, POST] }, { k: "from", t: "date", l: "З якого дня", half: true }, { k: "tasks", t: "area", l: "Доручення, кожне з нового рядка", ph: "Провести інструктаж працівників до 15.09.2027", opt: true }, control(C)],
    make: (f, C) => { const r = who(f)[0]; return { title: `Про призначення відповідальної особи за ${text(f.what)}`, body: order("На виконання вимог чинного законодавства", [`Призначити відповідальною особою за ${text(f.what)} з ${dmy(f.from)} ${C.n(r.name, "z")}, ${C.p(r.post, "z")}`, ...lines(f.tasks), controlLine(f, C)]), resp: [r.name], ctl: controlName(f, C) }; } });
  commission("team", "o", "з питань академічної доброчесності");
  responsible("duty", "o", "роботу з електронним журналом");
  // документ: родовий і знахідний відмінки
  const DOCS = { plan: ["план", "плану", "план"], pol: ["положення", "положення", "положення"], prav: ["правила", "правил", "правила"], graf: ["графік", "графіка", "графік"], prog: ["програма", "програми", "програму"], instr: ["інструкція", "інструкції", "інструкцію"], por: ["порядок", "порядку", "порядок"], roz: ["розклад", "розкладу", "розклад"], spys: ["список", "списку", "список"] };
  T.push({ id: "doc", g: "o", name: "Затвердити документ", hint: "План, положення, правила, графік, розклад",
    init: (C) => ({ kind: "plan", name: "", aim: "", from: "", tasks: "", site: false, ctl: "self" }),
    fields: (f, C) => [{ k: "kind", t: "select", l: "Документ", half: true, opts: Object.entries(DOCS).map(([k, x]) => [k, x[0]]) }, { k: "from", t: "date", l: "Увести в дію з", half: true, opt: true }, { k: "name", l: "Назва далі", ph: "заходів із запобігання булінгу на 2027 рік" }, { k: "aim", l: "Мета: з метою…", ph: "створення безпечного освітнього середовища", opt: true }, { k: "tasks", t: "area", l: "Доручення, кожне з нового рядка", ph: "Класним керівникам ознайомити учнів і батьків", opt: true }, { k: "site", t: "chk", l: "Оприлюднити на сайті ліцею" }, control(C)],
    make: (f, C) => {
      const D = DOCS[f.kind] || DOCS.plan;
      return { title: `Про затвердження ${D[1]} ${text(f.name)}`, body: order(f.aim ? `З метою ${text(f.aim)}` : "Відповідно до Закону України «Про повну загальну середню освіту»", [`Затвердити ${D[2]} ${text(f.name)} (додається)${f.from ? ` та ввести в дію з ${dmy(f.from)}` : ""}`, ...lines(f.tasks), f.site && "Оприлюднити документ на офіційному вебсайті ліцею", controlLine(f, C)]), resp: [], ctl: controlName(f, C) };
    } });
  T.push({ id: "online", g: "o", name: "Дистанційне навчання", hint: "Тимчасовий перехід на дистанційну форму",
    init: (C) => ({ why: "", from: "", till: "", kids: "1–11 класів", pn: "", pd: "", ctl: dep(C, /навчально/) }),
    fields: (f, C) => [{ k: "why", l: "Причина: у зв'язку з…", ph: "відсутністю електропостачання" }, { k: "from", t: "date", l: "З якого дня", half: true }, { k: "till", t: "date", l: "По який день", half: true }, { k: "kids", l: "Для учнів…", ph: "1–11 класів" }, ...protocol.map((x) => Object.assign({}, x, { opt: true })), control(C)],
    make: (f, C) => ({ title: "Про організацію освітнього процесу з використанням технологій дистанційного навчання", tips: f.pn ? [] : ["Рішення про дистанційне навчання приймає педагогічна рада: впишіть її протокол, щоб наказ на нього посилався."],
      body: order(`Відповідно до ${ACT.dist}${f.pn ? `, рішення педагогічної ради (протокол від ${dmy(f.pd)} № ${text(f.pn)})` : ""}, у зв'язку з ${text(f.why)}`, [`Організувати освітній процес для учнів ${text(f.kids)} з використанням технологій дистанційного навчання з ${dmy(f.from)} по ${dmy(f.till)}`,
        "Педагогічним працівникам проводити навчальні заняття за затвердженим розкладом у синхронному та асинхронному режимах, вести облік роботи в електронному журналі", "Класним керівникам повідомити учнів і батьків про зміни в організації освітнього процесу", controlLine(f, C)]),
      resp: [], ctl: controlName(f, C) }) });
  T.push({ id: "o-free", g: "o", name: "Інший", hint: "Свій текст", free: true });
  commission("a-team", "a", "з проведення річної інвентаризації");
  responsible("a-duty", "a", "пожежну безпеку");
  T.push({ id: "a-free", g: "a", name: "Інший", hint: "Свій текст", free: true });

  // вільний наказ: тему й текст пишуть просто на аркуші
  for (const t of T) if (t.free) {
    const staffOne = t.g === "k" || t.g === "v";
    t.init = () => ({ about: "", ctl: "self" });
    t.fields = (f, C) => [{ k: "about", l: "Про що наказ: про…", ph: staffOne ? "надання додаткового дня відпочинку" : "підсумки навчального семестру" }, ...(staffOne ? [] : [control(C)])];
    t.make = (f, C) => ({ title: `Про ${text(f.about)}`, body: staffOne ? [`${GAP}:`, GAP, `Підстава: ${GAP}.`] : order(GAP, [GAP, GAP, controlLine(f, C)]), resp: [], ack: [], ctl: staffOne ? "" : controlName(f, C) });
  }
  const template = (id) => T.find((t) => t.id === id) || null;

  // ---------- довідки ----------
  const TO = ["за місцем вимоги", "до органів соціального захисту населення", "до Пенсійного фонду України", "за місцем роботи батьків"];
  const intoClass = (c) => `${grade(c) === 8 ? "у" : "в"} ${c || GAP} класі`;
  const he = (C, name) => (C.fem(name) ? "вона" : "він");
  const to = (f, d) => `Довідка видана для подання ${text(f.to, d || TO[0])}.`;
  const TOF = { k: "to", l: "Куди подають", opt: true, list: TO, tip: "порожньо — «за місцем вимоги»" };
  const issued = (r, C) => `Видана ${C.n(r.name, "d")}${bornText(r)}${r.born ? "," : ""}`;
  const kids = { k: "who", t: "rows", l: "Учень", add: "Ще один учень", copy: ["cls"], all: true, cols: () => [KID, CLS, BORN] };
  // довідка: { id, name, hint, to: куди подають, якщо не за місцем вимоги, tips, init, fields, make(рядок, поля, C, дата) → { what: для журналу, body } }
  const K = [
    { id: "study", name: "Про навчання", hint: "Учень навчається в ліцеї", init: () => ({ who: [{ name: "", cls: "", born: "" }], to: "", day: false, keep: false, more: "" }),
      fields: () => [kids, TOF, { k: "day", t: "chk", l: "Дописати: форма здобуття освіти — очна (денна)" }, { k: "keep", t: "chk", l: "Дописати: на повному державному утриманні не перебуває" }, { k: "more", l: "Дописати своє", opt: true }],
      make: (r, f, C, d) => ({ what: `про навчання ${intoClass(r.cls)}`, body: [`${issued(r, C)} про те, що ${he(C, r.name)} дійсно навчається ${intoClass(r.cls)} ${C.S.gen} у ${schoolYear(d)} навчальному році.${f.day ? " Форма здобуття освіти — очна (денна)." : ""}${f.keep ? " На повному державному утриманні не перебуває." : ""}`, f.more ? END(text(f.more)) : "", to(f)] }) },
    { id: "nmt", name: "Для НМТ", hint: "Одинадцятикласникам для реєстрації на національний мультипредметний тест", to: "до регіонального центру оцінювання якості освіти", init: () => ({ who: [{ name: "", cls: "11" }] }),
      tips: ["Текст — дослівно за зразком 2026 року. Перед видачею звірте його зі зразком цього року на testportal.gov.ua: через інший текст довідку можуть не прийняти.", "На довідці мають бути номер, дата, підпис директора, печатка й кутовий штамп або бланк закладу."],
      fields: () => [Object.assign({}, kids, { cols: () => [KID, CLS] })],
      make: (r, f, C, d) => ({ what: `для НМТ ${endYear(d)}`, body: [`Видана ${C.n(r.name, "d")} про те, що ${he(C, r.name)} у ${endYear(d)} році завершує здобуття повної загальної середньої освіти в ${C.S.loc}.`, "Довідка видана для подання до регіонального центру оцінювання якості освіти для реєстрації для участі в національному мультипредметному тесті."] }) },
    { id: "enrol", name: "Про зарахування", hint: "Для закладу, з якого учень переходить", to: "до закладу освіти за попереднім місцем навчання",
      tips: ["Між школами учнів переводять через АІКОМ (наказ МОН від 20.05.2024 № 714), тож зазвичай ця довідка не потрібна. Видавайте її, якщо просять: наприклад, для коледжу чи закладу за кордоном."], init: (C) => ({ who: [{ name: "", cls: "", born: "" }], done: "yes", from: C.today, ord: "", to: "" }),
      fields: (f) => [kids, { k: "done", t: "select", l: "Учня…", opts: [["yes", "уже зараховано, є наказ"], ["no", "буде зараховано після подання документів"]] }, ...(f.done === "no" ? [] : [{ k: "from", t: "date", l: "Зараховано з", half: true }, { k: "ord", pick: "ref:in", l: "Наказ", ph: "від 11.01.2027 № 5-у", half: true }]), Object.assign({}, TOF, { tip: "порожньо — «до закладу освіти за попереднім місцем навчання»" })],
      make: (r, f, C) => ({ what: `про зарахування до ${cls(r.cls)}`, body: [`${issued(r, C)} про те, що ${f.done === "no" ? `${he(C, r.name)} буде ${C.fem(r.name) ? "зарахована" : "зарахований"} до ${cls(r.cls)} ${C.S.gen} після подання документів про переведення` : `${C.fem(r.name) ? "її" : "його"} зараховано до ${cls(r.cls)} ${C.S.gen} з ${dmy(f.from)} (наказ ${text(f.ord)})`}.`, to(f, certKind("enrol").to)] }) },
    { id: "past", name: "Про навчання раніше", hint: "Колишнім учням, випускникам", init: () => ({ who: [{ name: "", born: "" }], from: "", till: "", done: "full", base: "алфавітна книга", to: "" }),
      fields: () => [{ k: "who", t: "rows", one: true, l: "Кому", cols: () => [Object.assign({}, PERSON, { t: "text", pick: "past", ph: "Прізвище Ім'я По батькові" }), BORN] }, { k: "from", t: "date", l: "Навчання з", half: true }, { k: "till", t: "date", l: "по", half: true }, { k: "done", t: "select", l: "Освіта", opts: [["full", "здобуто повну загальну середню"], ["base", "здобуто базову середню"], ["none", "навчання не завершено в ліцеї"]] }, { k: "base", l: "Підстава", ph: "алфавітна книга, наказ від 01.09.2010 № 5" }, TOF],
      make: (r, f, C) => { const w = C.fem(r.name); return { what: "про навчання в минулі роки", body: [`${issued(r, C)} про те, що ${he(C, r.name)} ${w ? "навчалася" : "навчався"} в ${C.S.loc} з ${dmy(f.from)} по ${dmy(f.till)}${f.done === "none" ? "" : ` та ${w ? "здобула" : "здобув"} ${f.done === "base" ? "базову" : "повну загальну"} середню освіту`}.`, END(`Підстава: ${text(f.base)}`), to(f)] }; } },
    { id: "work", name: "З місця роботи", hint: "Працівникам ліцею", init: () => ({ who: [{ name: "", post: "" }], now: "yes", from: "", till: "", ord: "", to: "" }),
      fields: (f) => [{ k: "who", t: "rows", one: true, l: "Працівник", cols: () => [Object.assign({}, PERSON, { former: true, fresh: f.now === "no" }), POST] }, { k: "now", t: "select", l: "Працівник…", half: true, opts: [["yes", "працює зараз"], ["no", "працював раніше"]] }, { k: "from", t: "date", l: "Працює з", half: true }, ...(f.now === "no" ? [{ k: "till", t: "date", l: "по", half: true }] : []), { k: "ord", pick: "ref:hire", l: "Наказ про прийняття", ph: "від 31.08.2015 № 25-к", opt: true }, TOF],
      make: (r, f, C) => ({ what: "з місця роботи", body: [`Видана ${C.n(r.name, "d")} про те, що ${he(C, r.name)} ${f.now === "no" ? (C.fem(r.name) ? "працювала" : "працював") : "дійсно працює"} в ${C.S.loc} на посаді ${C.p(r.post, "r")} з ${dmy(f.from)}${f.now === "no" ? ` по ${dmy(f.till)}` : ""}${f.ord ? ` (наказ про прийняття на роботу ${text(f.ord)})` : ""}.`, to(f)] }) },
    { id: "free", name: "Інша", hint: "Свій текст", init: () => ({ who: [{ name: "" }], what: "", to: "" }),
      fields: () => [{ k: "who", t: "rows", one: true, l: "Кому", cols: () => [Object.assign({}, PERSON, { t: "any" })] }, { k: "what", l: "Про що довідка", ph: "про склад сім'ї в особовій справі", tip: "для журналу" }, TOF],
      make: (r, f, C) => ({ what: text(f.what, "інша"), body: [`Видана ${C.n(r.name, "d")} про те, що ${GAP}.`, to(f)] }) },
  ];
  const certKind = (id) => K.find((k) => k.id === id) || null;

  // ---------- записи ----------
  const newId = () => { const a = new Uint32Array(2), g = typeof crypto !== "undefined" && crypto.getRandomValues ? crypto : null; if (g) g.getRandomValues(a); else { a[0] = Math.random() * 4294967296; a[1] = Math.random() * 4294967296; } return a[0].toString(36) + a[1].toString(36); };
  const signOf = (f, C) => (f.sg && f.sg !== C.dir ? { p: "В. о. директора", n: f.sg } : { p: C.S.post || "Директор", n: C.dir });
  // проєкт наказу чи довідки за шаблоном
  function create(kind, tplId, C) {
    const t = kind === "cert" ? certKind(tplId) : template(tplId);
    return compose({ id: newId(), kind, tpl: tplId, g: kind === "cert" ? "" : t.g, date: C.today, f: t.init(C), title: "", body: "", man: false, note: "" }, C);
  }
  // заголовок, текст, відповідальні — за полями; правлений вручну текст (man) не чіпаємо
  function compose(d, C) {
    const o = Object.assign({}, d), sign = signOf(o.f || {}, C);
    if (o.kind === "cert") {
      const k = certKind(o.tpl), rows = k ? who(o.f) : [{}];
      const list = k ? rows.map((r) => k.make(r, o.f, C, isDate(o.date) ? o.date : C.today)) : [];
      if (!o.man && list[0]) o.body = list[0].body.filter(Boolean).join("\n");
      if (list[0]) { o.what = list[0].what; o.who = rows.map((r) => r.name || "").filter(Boolean).join(", "); }
      o.tips = (k && k.tips) || [];
      return Object.assign(o, { sign });
    }
    const t = template(o.tpl);
    if (!t) return Object.assign(o, { sign: o.sign || sign, tips: [] });
    const m = t.make(o.f, C), names = uniq((m.resp || []).filter(Boolean).map(V.proper));
    if (!o.man) { o.title = m.title; o.body = m.body.join("\n"); }
    if (m.g && !o.gm) o.g = m.g;                                                 // група залежить від змісту (відпустка без зарплати — 75 років), якщо її не вибрали вручну (gm)
    o.resp = names.map((x) => V.short(x)).join(", ");
    o.ctl = m.ctl || "";
    o.ack = lines(o.f.ack != null ? o.f.ack : uniq([...(m.ack || []), ...names, ...(o.f.ctl && o.f.ctl !== "self" && o.f.ctl !== "none" ? [o.f.ctl] : [])].filter(Boolean).map(V.proper)).join("\n"));
    return Object.assign(o, { sign, tips: m.tips || [] });
  }
  const hasGaps = (o) => /_{4,}/.test(`${o.title || ""}\n${o.body || ""}`);
  // «15-к», довідка — «15» або «02-04/15», вхідний лист — «89/02-04», вихідний — «02-04/176», звернення — «Д-401»
  const index = (r) => {
    const b = mail(r.g), n = `${r.n}${r.sx || ""}`;
    if (!b) return `${r.px ? `${r.px}/` : ""}${n}`;
    if (b.id === "cit") return `${r.lt ? `${r.lt}-` : ""}${n}`;
    return !r.ix ? n : b.first ? `${r.ix}/${n}` : `${n}/${r.ix}`;
  };
  const year = (r) => (isDate(r.date) ? Number(r.date.slice(0, 4)) : 0);

  // ---------- журнал ----------
  const LISTS = ["orders", "certs", "letters", "drafts", "pupils", "noms", "zgody"];
  const empty = () => ({ format: FORMAT, version: VERSION, rev: 0, saved: 0, settings: {}, orders: [], certs: [], letters: [], drafts: [], pupils: [], noms: [], zgody: [], gone: {} });
  function normalize(x) {
    const J = Object.assign(empty(), x && typeof x === "object" && !Array.isArray(x) ? x : {});
    const obj = (o) => (o && typeof o === "object" && !Array.isArray(o) ? o : {});
    for (const k of LISTS) {
      const seen = new Set();
      J[k] = (Array.isArray(J[k]) ? J[k] : []).filter((r) => r && typeof r === "object" && /^[\w-]+$/.test(r.id || "") && !seen.has(r.id) && seen.add(r.id)).map((r) => (r.at > 0 ? r : Object.assign({}, r, { at: 1 })));
    }
    for (const k of ["orders", "certs"]) J[k] = J[k].map((r) => Object.assign({}, r, { n: Number(r.n) || 0, y: Number(r.y) || year(r), sx: String(r.sx || "") }, r.px == null ? {} : { px: String(r.px) }));
    for (const k of ["orders", "certs", "drafts"]) J[k] = J[k].map((r) => (r.f === obj(r.f) && (!r.ack || Array.isArray(r.ack)) ? r : Object.assign({}, r, { f: obj(r.f), ack: Array.isArray(r.ack) ? r.ack : [] })));
    J.letters = J.letters.map((r) => Object.assign({}, r, { n: Number(r.n) || 0, y: Number(r.y) || year(r), sx: String(r.sx || ""), ix: String(r.ix || ""), f: obj(r.f), ref: obj(r.ref), done: r.done ? obj(r.done) : null }));
    const list = (a) => (Array.isArray(a) ? a.filter((x) => x === obj(x)) : []);
    J.noms = J.noms.map((r) => Object.assign({}, r, { y: Number(r.y) || 0, ek: obj(r.ek), po: obj(r.po), who: obj(r.who), arh: obj(r.arh), sec: list(r.sec).map((s) => Object.assign({}, s, { i: String(s.i || ""), t: String(s.t || ""), rows: list(s.rows).filter((x) => x.n > 0).map((x) => Object.assign({}, x, { t: String(x.t || ""), term: String(x.term || ""), art: String(x.art || ""), k: Array.isArray(x.k) ? x.k : [] })) })) }));
    J.zgody = J.zgody.map((r) => Object.assign({}, r, Object.fromEntries(["k", "name", "sub", "what", "date", "tm", "st", "d", "note"].map((k) => [k, String(r[k] || "")])), Object.fromEntries(["it", "wh", "ex"].map((k) => [k, Array.isArray(r[k]) ? r[k].map(String) : []]))));
    J.settings = obj(J.settings);
    J.gone = obj(J.gone);
    J.format = FORMAT;
    J.version = Math.max(VERSION, Number(J.version) || 0);
    return J;
  }
  // чи це файл журналу: { ok, error }
  function check(text) {
    let x;
    try { x = JSON.parse(text); } catch (e) { return { ok: false, error: "Файл пошкоджено або це не журнал секретаря." }; }
    if (!x || x.format !== FORMAT) return { ok: false, error: "Це не журнал секретаря." };
    if (Number(x.version) > VERSION) return { ok: false, error: "Журнал збережено новішою версією сторінки. Оновіть сторінку (Ctrl+F5) і відкрийте файл ще раз." };
    return { ok: true, data: normalize(x) };
  }
  // два журнали → один: у кожного запису перемагає новіший; вилучене не повертається, якщо його потім не змінювали
  function merge(a, b) {
    a = normalize(a); b = normalize(b);
    const gone = Object.assign({}, a.gone);
    for (const k of Object.keys(b.gone)) gone[k] = Math.max(gone[k] || 0, b.gone[k]);
    const J = Object.assign({}, a, { gone, rev: Math.max(a.rev, b.rev), saved: Math.max(a.saved, b.saved) });
    for (const k of LISTS) {
      const m = new Map(a[k].map((r) => [r.id, r]));
      for (const r of b[k]) { const o = m.get(r.id); if (!o || (r.at || 0) > (o.at || 0)) m.set(r.id, r); }
      J[k] = [...m.values()].filter((r) => !(gone[`${k}:${r.id}`] >= (r.at || 0)));
    }
    J.settings = ((b.settings.at || 0) > (a.settings.at || 0) ? b : a).settings;
    return J;
  }
  const same = (a, b) => JSON.stringify([a.settings, ...LISTS.map((k) => a[k].slice().sort((x, y) => (x.id < y.id ? -1 : 1))), a.gone]) === JSON.stringify([b.settings, ...LISTS.map((k) => b[k].slice().sort((x, y) => (x.id < y.id ? -1 : 1))), b.gone]);
  const after = (at, was) => Math.max(at, (was || 0) + 1);          // час зміни: пізніший за попередній
  const put = (J, k, r, at) => { const i = J[k].findIndex((x) => x.id === r.id), list = J[k].slice(), rec = Object.assign({}, r, { at: after(at, Math.max(i < 0 ? 0 : list[i].at, J.gone[`${k}:${r.id}`] || 0)) }); if (i < 0) list.push(rec); else list[i] = rec; return Object.assign({}, J, { [k]: list }); };
  const drop = (J, k, id, at) => Object.assign({}, J, { [k]: J[k].filter((x) => x.id !== id), gone: Object.assign({}, J.gone, { [`${k}:${id}`]: Math.max(at, ...J[k].filter((x) => x.id === id).map((x) => x.at)) }) });
  const tune = (J, next, at) => Object.assign({}, J, { settings: Object.assign({}, J.settings, next, { at: after(at, J.settings.at) }) });
  const listOf = (g) => (g === "cert" ? "certs" : mail(g) ? "letters" : "orders");
  const inBook = (J, g, y) => J[listOf(g)].filter((r) => r.n > 0 && r.y === y && (g === "cert" || r.g === g));
  const nextNumber = (J, g, y) => inBook(J, g, y).reduce((m, r) => Math.max(m, r.n), 0) + 1;
  // запис до журналу: J → { J, recs }. Номер — наступний у групі або вказаний; кожному, для кого довідка, — окремий запис
  function register(J, d, C, at, n) {
    const o = compose(d, C), y = year(o), cert = o.kind === "cert";
    const base = { date: o.date, y, tpl: o.tpl, man: o.man, body: o.body, sign: o.sign, note: o.note || "" };
    let num = n > 0 ? n : nextNumber(J, cert ? "cert" : o.g, y);
    const recs = [];
    if (cert) {
      const k = certKind(o.tpl), rows = who(o.f);
      for (const r of rows) {
        const m = k ? k.make(r, o.f, C, o.date) : { body: [], what: "" }, f = Object.assign({}, o.f, { who: [r] });
        recs.push(Object.assign({ id: recs.length ? newId() : o.id }, base, { n: num++, px: C.S.cpx || "", sx: C.S.csx || "", f, body: o.man && rows.length === 1 ? o.body : m.body.filter(Boolean).join("\n"), man: o.man && rows.length === 1, who: r.name || "", cls: r.cls || "", what: m.what }));
      }
    } else recs.push(Object.assign({ id: o.id }, base, { g: o.g, gm: o.gm, n: num, sx: letter(C.S, o.g), f: o.f, title: o.title, ack: o.ack, ctl: o.ctl, resp: o.resp }, o.re ? { re: o.re } : {}));
    let out = J.drafts.some((x) => x.id === d.id) ? drop(J, "drafts", d.id, at) : J;
    for (const r of recs) out = put(out, cert ? "certs" : "orders", r, at);
    return { J: out, recs };
  }
  // на що звернути увагу в журналі: однакові номери, дата раніша, ніж у попереднього номера, пропущені номери
  function issues(J, g, y) {
    const list = inBook(J, g, y).slice().sort((a, b) => a.n - b.n), out = [], twin = (a, b) => (mail(g) ? a.n === b.n && a.sx === b.sx : index(a) === index(b)); // у листа справа в номері може бути інша, а порядковий номер — той самий
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1], b = list[i];
      if (twin(a, b)) out.push({ id: b.id, kind: "same", text: index(a) === index(b) ? `Номер ${index(b)} використано двічі` : `Однаковий порядковий номер: ${index(a)} і ${index(b)}` });
      else if (b.date < a.date) out.push({ id: b.id, kind: "date", text: `№ ${index(b)} від ${dmy(b.date)} — раніше, ніж № ${index(a)} від ${dmy(a.date)}` });
      if (b.n > a.n + 1) out.push({ id: b.id, kind: "gap", text: `Немає № ${index({ px: b.px, sx: b.sx, n: b.n === a.n + 2 ? a.n + 1 : `${a.n + 1}–${b.n - 1}` })}` });
    }
    return out;
  }
  const sorted = (list) => list.slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.n - a.n));
  const plain = (s) => String(s || "").toLocaleLowerCase("uk-UA").replace(/[’ʼ`´]/g, "'").replace(/\s+/g, " ");
  // пошук: кожне слово запиту є в номері, даті, заголовку, тексті чи серед відповідальних. Саме лише число — це номер або клас, а не частина дати чи пункт у тексті
  function find(list, query) {
    const w = plain(query).replace(/№/g, " ").trim().split(/\s+/).filter(Boolean);
    if (!w.length) return list;
    return list.filter((r) => {
      const main = plain([index(r), r.title, r.who, r.cls, r.what, r.resp, r.ctl, r.note, (r.ref || {}).n, r.to, r.ex, r.via].join(" ")), rest = plain([dmy(r.date), r.body, (r.ack || []).join(" "), r.addr, isDate((r.ref || {}).d) ? dmy(r.ref.d) : ""].join(" "));
      return w.every((x) => (/^\d{1,3}$/.test(x) ? new RegExp(`(^|\\D)${x}(\\D|$)`).test(main) : main.includes(x) || rest.includes(x)));
    });
  }
  const noteOf = (r) => [r.off ? `анульовано ${dmy(r.off.date)}${r.off.text ? `: ${r.off.text}` : ""}` : "", r.note || ""].filter(Boolean).join("; ");

  // ---------- учні ----------
  // вставлений зі сторінки АІКОМ чи Excel список: у рядку шукаємо ім'я (два чи більше слів), клас і дату народження, решту стовпців пропускаємо.
  // Клас без літери («11») — це число після імені або в стовпці із заголовком «Клас» (перед іменем — номер рядка); рядок «5-А клас» стосується всіх, хто під ним
  function parsePupils(textIn, defCls) {
    const out = [], bad = [];
    let col = -1, above = "";
    for (const raw of String(textIn || "").split(/\r?\n/)) {
      if (!raw.trim()) continue;
      const all = (raw.includes("\t") || raw.includes(";") ? raw.split(/[\t;]/) : raw.split(/\s{2,}|,\s*/)).map((x) => x.trim()), cells = all.filter(Boolean), head = all.findIndex((x) => /^клас/i.test(x));
      if (head >= 0 && !/\d/.test(raw)) { col = head; continue; }
      let name = "", c = "", born = "", word = false;
      for (const [at, cell] of all.entries()) {
        if (!cell) continue;
        const d = /(\d{1,2})[./-](\d{1,2})[./-](\d{4})/.exec(cell), i = /(\d{4})-(\d\d)-(\d\d)/.exec(cell), k = /^(\d{1,2})\s*[-–]?\s*([А-ЯІЇЄҐа-яіїєґ])?(?:\s*клас)?$/.exec(cell);
        const day = i ? i[0] : d ? `${d[3]}-${d[2].padStart(2, "0")}-${d[1].padStart(2, "0")}` : "";
        if (!born && isDate(day)) { born = day; continue; }
        if (k && Number(k[1]) >= 1 && Number(k[1]) <= 12 && (k[2] || /клас/.test(cell) || at === col || (word && !/^\d{1,2}$/.test(all[col] || "")))) { if (!c) c = k[1] + (k[2] ? "-" + k[2].toLocaleUpperCase("uk-UA") : ""); continue; }
        if (/^[А-ЯІЇЄҐ][а-яіїєґА-ЯІЇЄҐ'’ʼ`-]/.test(cell)) word = true;
        if (!name && /^[А-ЯІЇЄҐа-яіїєґ'’ʼ`\- .]+$/.test(cell) && cell.split(/\s+/).length >= 2 && !/прізвище|по батькові|^(клас|дата)/i.test(cell)) name = V.proper(cell);
      }
      // «Прізвище», «Ім'я», «По батькові» окремими стовпцями
      if (!name) { const w = cells.filter((x) => /^[А-ЯІЇЄҐ][а-яіїєґ'’ʼА-ЯІЇЄҐ-]+$/.test(x)); if (w.length >= 2 && !/^(прізвище|ім.я|№)/i.test(w[0])) name = V.proper(w.slice(0, 3).join(" ")); }
      // єдиний стовпець: «1. Лісовий Іван Петрович 5-А 12.03.2014»
      if (!name && cells.length === 1) { const m = /^(?:\d+[.)]?\s+)?([А-ЯІЇЄҐ][^\d]+?)(?:\s+(\d{1,2}(?:-[А-ЯІЇЄҐ])?))?(?:\s+(?:\d{1,2}\.\d{1,2}\.\d{4}|\d{4}-\d\d-\d\d))?$/.exec(cells[0]); if (m && m[1].trim().split(/\s+/).length >= 2) { name = V.proper(m[1]); if (m[2] && !c) c = m[2]; } }
      if (name) out.push({ name, cls: c || above || defCls || "", born }); else if (c && cells.length === 1) above = c; else if (!/прізвище|піб|п\.і\.б/i.test(raw)) bad.push(raw.trim());
    }
    return { list: out, bad };
  }
  // нові й змінені учні: за іменем; at — час зміни
  function addPupils(J, list, at) {
    let add = 0, upd = 0;
    const by = new Map(J.pupils.map((p) => [plain(p.name), p])), next = J.pupils.slice();
    for (const x of list) {
      const old = by.get(plain(x.name));
      if (!old) { const p = { id: newId(), at, name: x.name, cls: x.cls || "", born: x.born || "" }; next.push(p); by.set(plain(x.name), p); add++; continue; }
      const p = Object.assign({}, old, { cls: x.cls || old.cls, born: x.born || old.born });
      if (p.cls === old.cls && p.born === old.born) continue;
      p.at = after(at, old.at); upd++;
      next[next.indexOf(old)] = p; by.set(plain(x.name), p);
    }
    return { J: Object.assign({}, J, { pupils: next }), add, upd };
  }
  // що змінює зареєстрований наказ у списку учнів: [{ do: "add" | "del" | "up", … }]
  function pupilChanges(J, rec, classes) {
    if (!J.pupils.length) return [];
    const has = (n) => J.pupils.find((p) => plain(p.name) === plain(V.proper(n))), rows = who(rec.f || {}).filter((r) => r.name);
    if (rec.tpl === "in") return rows.filter((r) => { const p = has(r.name); return !p || p.cls !== r.cls; }).map((r) => ({ do: "add", name: V.proper(r.name), cls: r.cls, born: r.born || "" }));
    if (rec.tpl === "out") return rows.map((r) => has(r.name)).filter(Boolean).map((p) => ({ do: "del", id: p.id, name: p.name, cls: p.cls }));
    if (rec.tpl === "grad" && rec.f.gr === "11") return J.pupils.filter((p) => grade(p.cls) === 11).map((p) => ({ do: "del", id: p.id, name: p.name, cls: p.cls }));
    if (rec.tpl === "grad") {
      const tens = (classes || []).map((c) => c.name).filter((c) => grade(c) === 10), into = (c) => (tens.length === 1 ? tens[0] : nextClass(c));
      return lines(rec.f.ten).map(has).filter((p) => p && grade(p.cls) === 9).map((p) => ({ do: "up", id: p.id, name: p.name, cls: into(p.cls) }));
    }
    if (rec.tpl === "next") return J.pupils.filter((p) => grade(p.cls) >= 1 && ![9, 11].includes(grade(p.cls))).map((p) => ({ do: "up", id: p.id, name: p.name, cls: nextClass(p.cls) }));
    return [];
  }
  function applyPupils(J, list, at) {
    let out = J;
    for (const c of list) {
      if (c.do === "add") out = addPupils(out, [c], at).J;
      else if (c.do === "del") out = drop(out, "pupils", c.id, at);
      else { const p = out.pupils.find((x) => x.id === c.id); if (p) out = put(out, "pupils", Object.assign({}, p, { cls: c.cls }), at); }
    }
    return out;
  }

  // ---------- документи (блоки docx.js) ----------
  // нерозривні пробіли: «Лісовий І. П.», «№ 15», «2027 року»
  const nb = (s) => String(s || "").replace(/ {2,}/g, " ").replace(/№ /g, "№\u00a0").replace(/([А-ЯІЇЄҐ]\.) (?=[А-ЯІЇЄҐ]\.)/g, "$1\u00a0").replace(/([а-яіїєґА-ЯІЇЄҐ]) (?=[А-ЯІЇЄҐ]\.(?:\u00a0|[ ,;.]|$))/g, "$1\u00a0").replace(/(\d) (?=року|році|рік|р\.|клас|відсот|календарн)/g, "$1\u00a0").replace(/ —/g, "\u00a0—");
  const MARGINS = [20, 10, 20, 30];                                              // мм: угорі, праворуч, унизу, ліворуч
  const KEYWORD = /^(НАКАЗУЮ|[А-ЯІЇЄҐ'][А-ЯІЇЄҐ' ]{4,})( .*)?:$/;                  // «НАКАЗУЮ:», «НАДАТИ:», «ВІДРЯДИТИ до …:» — без абзацного відступу
  // рядок тексту наказу → абзац
  function bodyBlocks(body, size) {
    return String(body || "").split("\n").map((t) => {
      const s = t.trim(), key = KEYWORD.test(s) || new RegExp(`^${GAP}:$`).test(s);
      return Object.assign({ type: "p", text: nb(s), size, line: 1.15, align: "both" }, key ? { before: 6, after: 6, align: "left", keep: true, key: true } : { first: 12.5, after: /^Підстава:/.test(s) ? 4 : 0 });
    });
  }
  const ackLines = (o, size) => ((o.ack || []).length ? [{ type: "p", text: "З наказом ознайомлені:", size, before: 18, after: 2, keep: true }, { type: "table", borders: false, widths: [24, 38, 38], align: ["left", "left", "right"], size, gap: 4, rows: o.ack.map((n) => ["____________", nb(V.sign(n)), `«____» __________ ${year(o) || GAP} р.`]) }] : []);
  // наказ; o без номера — проєкт
  function docOrder(o, S) {
    const size = Number(S.size) || 14, s = o.sign || {};
    return { title: `Наказ № ${o.n ? index(o) : GAP}`, margins: MARGINS, pageNum: true, blocks: [
      ...lines(S.head).map((t) => ({ type: "p", text: t, bold: true, align: "center", size })),
      { type: "p", text: "НАКАЗ", bold: true, align: "center", size: size + 2, before: 14, after: 12 },
      { type: "table", borders: false, widths: [1, 1, 1], align: ["left", "center", "right"], size, pad: 0, tight: true, rows: [[o.n ? dmy(o.date) : "____.____.________", S.city, `№\u00a0${o.n ? index(o) : `______${o.sx || ""}`}`]] },
      { type: "p", text: nb(o.title), bold: true, size, before: 12, after: 12, right: 70, role: "title" },
      ...bodyBlocks(o.body, size).map((b, i, all) => Object.assign(b, { role: "body", keep: b.keep || i === all.length - 1 })), // підпис не лишається на новій сторінці сам
      { type: "sign", role: s.p || "Директор", name: nb(V.sign(s.n || "")), size, before: 26, end: true },
      ...ackLines(o, size)] };
  }
  // одна довідка: кутовий штамп, назва, текст, підпис
  function certBlocks(o, S, small) {
    const size = small ? 12 : 14, s = o.sign || {}, num = o.n ? `${dmy(o.date)} № ${index(o)}` : "____.____.________ № ______";
    const stamp = S.own ? ["", "", "", "", "", "", "", ""] : [...lines(S.head).map((t) => ({ t, b: true })), ...lines(S.info)];
    return [
      { type: "table", borders: false, widths: [46, 54], align: ["center", "left"], size: small ? 10 : 11, pad: 0, tight: true, rows: [...stamp.map((t) => [t, ""]), [{ t: nb(num), size: small ? 11 : 12 }, ""]] },
      { type: "p", text: "ДОВІДКА", bold: true, align: "center", size: size + 1, before: small ? 4 : 18, after: small ? 6 : 12 },
      ...String(o.body || "").split("\n").map((t) => ({ type: "p", text: nb(t.trim()), size, line: 1.15, align: "both", first: 12.5, role: "body" })),
      { type: "sign", role: s.p || "Директор", name: nb(V.sign(s.n || "")), size, before: small ? 16 : 28, end: true },
      ...(S.mp ? [{ type: "p", text: "М. П.", size: size - 1, before: 4 }] : [])];
  }
  // довідки разом: по дві на аркуш із лінією відрізу або кожна на своєму
  function docCerts(list, S) {
    const two = !!S.two && list.length > 0, blocks = [];
    list.forEach((o, i) => {
      const b = certBlocks(o, S, two);
      if (two) blocks.push({ type: "group", half: i % 2 ? 0 : 136, cut: i % 2 === 0, blocks: b, brk: i > 0 && i % 2 === 0 }); // 136 мм — половина висоти між полями
      else blocks.push(Object.assign({}, b[0], { brk: i > 0 }), ...b.slice(1));
    });
    return { title: list.length === 1 ? `Довідка № ${list[0].n ? index(list[0]) : GAP}` : "Довідки", margins: two ? [12, 12, 10, 24] : MARGINS, blocks };
  }
  // реєстраційний журнал наказів: графи — з додатка 4 до Інструкції № 676
  const BOOK = ["Реєстраційний індекс (номер) наказу", "Дата наказу", "Заголовок наказу", "Прізвище, ініціали працівника, на якого покладений контроль за виконанням наказу", "Прізвище, ініціали відповідальної особи (відповідальних осіб)", "Примітки"];
  const CBOOK = ["№", "Дата", "Кому видано", "Клас або посада", "Зміст довідки", "Куди подають", "Підпис про отримання", "Примітки"];
  const bookHead = (g) => (g === "cert" ? CBOOK : mail(g) ? mail(g).head : BOOK);
  const ordered = (J, g, y) => inBook(J, g, y).slice().sort((a, b) => a.n - b.n || (a.date < b.date ? -1 : 1));
  const bookRows = (J, g, y) => ordered(J, g, y).map((r) => (mail(g) ? mailRow(J, r) : g === "cert" ? [index(r), dmy(r.date), r.who || "", r.cls ? cls(r.cls) : ((r.f && r.f.who && r.f.who[0]) || {}).post || "", r.what || "", (r.f && r.f.to) || (certKind(r.tpl) || {}).to || (certKind(r.tpl) ? TO[0] : ""), "", noteOf(r)] : [index(r), dmy(r.date), r.title || "", r.ctl || "", r.resp || "", noteOf(r)]));

  // ---------- рядки журналів листів ----------
  const isPerson = (x) => { const w = String(x || "").trim().split(/\s+/); return w.length === 3 && V.isPatr(w[2]); };   // прізвище, ім'я й по батькові, а не назва установи з трьох слів
  const names = (s) => String(s || "").split(/[,;\n]/).map((x) => x.trim()).filter(Boolean).map((x) => (isPerson(x) ? V.short(x) : x)).join(", "); // «Лісова Олена Петрівна» → «Лісова О. П.»
  // про що документ: внутрішній — разом з автором («Заява Лісової О. П. про відпустку»), звернення — разом із видом
  function subject(r) {
    const t = String(r.title || r.what || "").trim(), k = mailKind(r.g);
    if (k === "own") return [V.cap(r.tp || "документ"), isPerson(r.who) ? V.short(r.who, "r") : r.who ? `(${r.who})` : "", V.lowFirst(t)].filter(Boolean).join(" ");
    if (k === "cit" && r.tp && !/^запит/.test(r.tp)) return `${V.cap(r.tp)}: ${V.lowFirst(t)}`; // «Скарга: про харчування»
    return V.cap(t);
  }
  const refText = (r) => { const x = r.ref || {}; return [x.n ? `№ ${x.n}` : "", isDate(x.d) ? `від ${dmy(x.d)}` : ""].filter(Boolean).join(" "); }; // їхній номер і дата
  // чим закінчилося: лист-відповідь, наказ або вписане секретарем
  function doneText(J, r) {
    if (!r.done) return "";
    const by = (k) => r.done.id && J[k].find((x) => x.id === r.done.id), a = by("letters"), o = a || by("orders");
    return [o ? `${a ? "відповідь" : "наказ"} № ${index(o)} від ${dmy(o.date)}` : "", r.done.text || "", !o && isDate(r.done.date) ? dmy(r.done.date) : ""].filter(Boolean).join(", ");
  }
  function mailRow(J, r) {
    const k = mailKind(r.g), when = `${dmy(r.date)}\n№ ${index(r)}`, dueT = isDate(r.due) ? `до ${dmy(r.due)}` : "", to = [names(r.to), dueT].filter(Boolean).join("\n"), done = [doneText(J, r), noteOf(r)].filter(Boolean).join("; "), who = (list) => list.filter(Boolean).join("\n");
    if (k === "out") return [when, who([r.who, r.addr]), subject(r), [r.sign && r.sign.n ? V.short(r.sign.n) : "", names(r.ex)].filter(Boolean).join("\n"), noteOf(r)];
    if (k === "own") return [when, subject(r), to, "", done];
    if (k === "cit") return [when, who([r.who, r.addr]), r.via || "від заявника", subject(r), to, doneText(J, r), noteOf(r)];
    if (k === "req") return [when, who([r.who, r.addr]), subject(r), to, doneText(J, r), noteOf(r)];
    return [when, who([r.who, r.addr, refText(r)]), subject(r), to, "", done];
  }
  // для Excel — одна форма на всі журнали листів, кожне значення у своїй графі: зручно сортувати й відбирати
  const XHEAD = ["Індекс", "Дата", "Від кого чи кому", "Їхній індекс", "Їхня дата", "Про що", "Виконавець", "Строк", "Виконано", "Адреса", "Примітка"], XW = [16, 12, 34, 14, 12, 46, 24, 12, 30, 26, 24];
  const xmailRow = (J, r) => [index(r), dmy(r.date), r.who || "", (r.ref || {}).n || "", isDate((r.ref || {}).d) ? dmy(r.ref.d) : "", subject(r), names(mailKind(r.g) === "out" ? r.ex : r.to), isDate(r.due) ? dmy(r.due) : "", doneText(J, r), r.addr || "", [r.via, noteOf(r)].filter(Boolean).join("; ")];

  const bookTitle = (g, y) => (g === "cert" ? `Журнал реєстрації довідок, ${y} рік` : mail(g) ? `Журнал реєстрації ${mail(g).full}, ${y} рік` : `Журнал реєстрації наказів ${group(g).full}, ${y} рік`);
  function docBook(J, g, y, S) {
    const rows = bookRows(J, g, y), cert = g === "cert", b = mail(g), head = bookHead(g), our = b && /e$/.test(g) && ourMail(S), c = caseOf(J, `j${g}`, y);
    return { title: bookTitle(g, y), landscape: true, blocks: [
      { type: "p", text: lines(S.head).join(" "), align: "center", size: 11 }, { type: "p", text: bookTitle(g, y), bold: true, align: "center", size: 14, before: 6, after: our || c ? 2 : 8 },
      ...(c ? [{ type: "p", text: `Справа № ${c.ix}`, align: "center", size: 11, after: our ? 0 : 8 }] : []),
      ...(our ? [{ type: "p", text: `Електронна адреса закладу: ${our}`, align: "center", size: 11, after: 8 }] : []),
      { type: "table", widths: b ? b.widths : cert ? [9, 9, 21, 13, 17, 16, 10, 11] : [11, 9, 36, 16, 16, 14], head, align: b ? ["center"] : ["center", "center"], size: 10, rows: rows.length ? rows.map((r) => r.map(nb)) : [head.map(() => "")] }] };
  }
  // книга Excel: аркуш на кожну групу, у якій є накази цього року, і довідки; only — лише цей журнал або перелік журналів
  function bookSheets(J, y, only) {
    const some = Array.isArray(only), list = some ? only : (only ? [only] : [...GROUPS.map((g) => g.id), "cert"]).filter((g) => only || inBook(J, g, y).length);
    return { sheets: (list.length ? list : ["o"]).map((g) => {
      const b = mail(g), head = b ? XHEAD : bookHead(g), rows = b ? ordered(J, g, y).map((r) => xmailRow(J, r)) : bookRows(J, g, y);
      return { name: g === "cert" ? "Довідки" : (b || group(g)).name, landscape: true, widths: b ? XW : g === "cert" ? [11, 12, 34, 22, 26, 28, 16, 24] : [14, 12, 60, 26, 30, 28], freeze: [3, 0], repeat: [3, 3], merges: [[1, 1, 1, head.length]],
        rows: [[{ v: bookTitle(g, y), b: true, sz: 14 }], [], head.map((v) => ({ v, b: true, a: "center", f: "E7E7E7", br: true, w: true })), ...rows.map((r) => r.map((v) => ({ v, br: true, w: true })))] };
    }) };
  }
  const safe = (s) => String(s || "").replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim();
  const fileName = (r) => safe(mail(r.g) ? `Лист ${r.n ? `${index(r)} від ${dmy(r.date)}` : "проєкт"} ${r.title || ""}` : r.kind === "cert" || r.who != null && r.title == null ? `Довідка ${r.n ? index(r) : "проєкт"} ${r.who ? V.short(String(r.who).split(",")[0]) : ""}` : `Наказ ${r.n ? `${index(r)} від ${dmy(r.date)}` : "проєкт"} ${r.title || ""}`).slice(0, 110).replace(/[. ]+$/, "");

  return { FORMAT, VERSION, LISTS, GAP, GROUPS, MAIL, XHEAD, DEFAULTS, TEMPLATES: T, CERTS: K, LEAVES, BOOK, CBOOK, TO, MARGINS, V, plural, count, isDate, today, addDays, addYears, days, dmy, words, schoolYear, endYear, easter, holidays, leaveEnd, group, mail, mailKind, listOf, settings, letter, cases, caseIx, nom, caseList, caseOf, caseNow, inNom, ourMail, END, text,
    people, grade, nextClass, byClass, context, history, template, certKind, newId, create, compose, hasGaps, index, year, empty, normalize, check, merge, same, put, drop, tune, inBook, nextNumber, register, issues, sorted, find, noteOf, parsePupils, addPupils, pupilChanges, applyPupils, plain, signOf, pupil, bornText,
    nb, bodyBlocks, docOrder, docCerts, docBook, bookHead, bookRows, bookTitle, bookSheets, fileName, lines, isPerson, names, subject, refText, doneText };
});
