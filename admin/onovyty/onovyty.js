/*
 * «Що оновити»: що на сайті застаріло, чого бракує і що незабаром знадобиться. Дані — відкриті файли сайту, календар — навчальний рік.
 * Працює на сторінці /admin/onovyty/, у меню адмін-панелі (число поруч із назвою) і в Node. Тест: node scripts/test-onovyty.mjs
 *
 * check(D, { today }) → [{ id, level, place, title, text, who?, law?, note?, copy?, fix? }]
 *   D — файли з FILES без «.json»: { docs, pages, menu, … }; якого файлу немає, те не перевіряється.
 *   level: need — потрібно зараз, soon — незабаром, look — програма перевірити не може, гляньте самі, add — варто доповнити, ok — гаразд
 *   place — розділ адмін-панелі (PLACES); who — хто зазвичай готує (WHO); law — підстава, якщо це не ст. 30 Закону «Про освіту»; copy — готовий текст, який можна скопіювати
 *   next — для look і soon: до якої дати не нагадувати після «Готово»
 *   fix — що програма може виправити сама: { label, ask, value?, files, message, apply(файли, value) → змінені файли }
 * split(list, state, today) → { shown, hidden }: state — data/onovyty.json, що сховано й до якої дати
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Onovyty = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const FILES = ["docs", "pages", "menu", "classes", "staff", "clubs", "cabinets", "achievements", "announcement", "events", "streets", "schedule", "posts", "posts-manual"].map((x) => x + ".json");
  const STATE = "data/onovyty.json";
  const PLACES = {
    docs: ["Документи", "documents/entries/docs"], pages: ["Сторінки", "pages/entries/pages"], menu: ["Їдальня", "canteen/entries/menu"], schedule: ["Розклад уроків", "schedule/entries/lessons"],
    classes: ["Класи", "classes/entries/classes"], staff: ["Вчителі", "people/entries/staff"], clubs: ["Гуртки, секції та ГПД", "clubs/entries/list"], cabinets: ["Кабінети й напрями", "cabinets/entries/list"],
    achievements: ["Досягнення учнів", "achievements/entries/list"], announcement: ["Оголошення на сайті", "announcement/entries/banner"], events: ["Події", "events/entries/events"], posts: ["Новини", "posts"],
  };
  const WHO = { dir: "Директор", zav: "Завуч", buh: "Бухгалтер", adm: "Адміністратор сайту" };
  const LEVELS = { need: "Потрібно оновити", soon: "Незабаром", look: "Перевірте самі", add: "Варто доповнити", ok: "Гаразд" };

  const arr = (x) => (Array.isArray(x) ? x : []), str = (x) => (typeof x === "string" ? x.trim() : ""), items = (x) => arr(x && x.items);
  const MONTHS = ["січня", "лютого", "березня", "квітня", "травня", "червня", "липня", "серпня", "вересня", "жовтня", "листопада", "грудня"];
  const addDays = (d, n) => new Date(Date.parse(d + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10), between = (a, b) => Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 864e5);
  const dm = (d) => `${+d.slice(8, 10)} ${MONTHS[+d.slice(5, 7) - 1]}`, dmy = (d) => `${dm(d)} ${d.slice(0, 4)} року`;
  const plural = (n, a, b, c) => (n % 10 === 1 && n % 100 !== 11 ? a : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? b : c), many = (n, a, b, c) => `${n} ${plural(n, a, b, c)}`;
  const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1), some = (list, n) => list.slice(0, n).join(", ") + (list.length > n ? ` та ще ${list.length - n}` : "");
  const todayKyiv = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Kyiv" }).format(d || new Date());
  const yearOf = (d) => (d.slice(5) >= "09-01" ? +d.slice(0, 4) : +d.slice(0, 4) - 1); // навчальний рік: 2026 — це 2026–2027

  // ---------- документи ----------
  // Що закон вимагає мати на сайті. kind: на який час документ — sy: на навчальний рік, py: за минулий навчальний рік, cy: на календарний рік, pcy: за минулий календарний рік;
  // без kind — один раз. Перелік — ст. 30 Закону «Про освіту» (редакція 2026 року) і нові вимоги 2026 року: правила доступу, академічна доброчесність.
  const REQ = [
    { id: "statut", name: "Статут, чинна редакція", re: /статут/i, who: "dir" },
    { id: "licenzija", name: "Ліцензія", re: /ліцензія на/i, who: "dir" },
    { id: "struktura", name: "Структура та органи управління", re: /структура.*управлін/i, who: "dir" },
    { id: "kadry", name: "Кадровий склад", re: /кадров/i, who: "dir" },
    { id: "programa", name: "Освітня програма", re: /^освітня програма/i, kind: "sy", who: "zav" },
    { id: "plan", name: "Навчальний план", re: /навчальний план/i, kind: "sy", who: "zav", note: "За законом разом з освітньою програмою має бути перелік її освітніх компонентів." },
    { id: "terytoria", name: "Територія обслуговування", re: /територія обслуг/i, who: "dir" },
    { id: "obsiah", name: "Ліцензований обсяг і кількість учнів", re: /кількість учнів|наповнюваність/i, who: "zav" },
    { id: "mova", name: "Мова освітнього процесу", re: /мова освітнього/i, who: "dir" },
    { id: "vakansii", name: "Вакантні посади", re: /вакан/i, who: "dir" },
    { id: "baza", name: "Матеріально-технічне забезпечення", re: /матеріально-техн/i, who: "dir" },
    { id: "hurtozhytok", name: "Гуртожитки", re: /гуртожит/i, who: "dir" },
    { id: "monitoring", name: "Результати моніторингу якості освіти", re: /моніторинг/i, kind: "py", who: "zav" },
    { id: "zvit", name: "Річний звіт про діяльність", re: /річний звіт|звіт (директора|керівника)/i, kind: "py", who: "dir" },
    { id: "pryiom", name: "Правила прийому", re: /правила прийому/i, who: "dir" },
    { id: "dostupnist", name: "Умови доступності для осіб з особливими потребами", re: /умови доступності/i, who: "dir" },
    { id: "posluhy", name: "Перелік додаткових послуг", re: /додатков\S* .*послуг/i, who: "dir" },
    { id: "povedinka", name: "Правила поведінки учнів", re: /правила поведінки/i, who: "zav" },
    { id: "bulinh", name: "План заходів проти булінгу", re: /план заход.*(булінг|цькуван)/i, kind: "sy", who: "zav" },
    { id: "nasylstvo", name: "Положення про запобігання і протидію насильству", re: /положення.*(насильств|жорсток)/i, who: "zav", note: "З 2024 року заміняє два окремі порядки щодо заяв і випадків булінгу." },
    { id: "dostup", name: "Правила доступу до ліцею", re: /правила (доступу|перебування)|доступ\S* (і|та|й) перебування/i, who: "dir", law: "Закон № 4609-IX, типові правила — наказ МОН № 243", note: "Нова вимога: кожен заклад складає власні правила за типовими, які діють з 17 квітня 2026 року." },
    { id: "dobro", name: "Положення про академічну доброчесність", re: /доброчесн/i, who: "zav", law: "Закон «Про академічну доброчесність»", note: "Нова вимога: закон діє з 31 липня 2026 року." },
    { id: "koshtorys", name: "Кошторис", re: /кошторис/i, kind: "cy", who: "buh" },
    { id: "finzvit", name: "Фінансовий звіт", re: /фінансов\S* звіт|надходження та використання/i, kind: "pcy", who: "buh" },
    { id: "blahodiina", name: "Благодійна допомога: перелік і вартість", re: /благодійн/i, who: "buh" },
    { id: "inshi", name: "Кошти з інших джерел", re: /інших джерел/i, who: "buh" },
  ];
  // роки в назві: «на 2025–2026 н. р.» → [2025, 2026], «за 2025 рік» → [2025, 2025]
  function years(title) {
    const m = /(20\d\d)\s*[–—\/-]\s*(20\d\d|\d\d)(?!\d)/.exec(title);
    if (m) { const a = +m[1], b = m[2].length === 2 ? 2000 + +m[2] : +m[2]; if (b >= a) return [a, b]; }
    const all = [...String(title).matchAll(/(^|\D)(20\d\d)(?!\d)/g)].map((x) => +x[2]);
    return all.length ? [Math.min(...all), Math.max(...all)] : null;
  }
  const span = (y) => (y[1] > y[0] ? `${y[0]}–${y[1]}` : String(y[0]));
  // За який час документ потрібен сьогодні: { y: [з, по], tail: «на 2026–2027 н. р.», soon: до цієї дати ще «незабаром» }
  function period(kind, today) {
    const y = +today.slice(0, 4), md = today.slice(5);
    if (kind === "sy") { const s = md >= "08-01" ? y : y - 1; return { y: [s, s + 1], tail: `на ${s}–${s + 1} н. р.`, soon: md >= "08-01" && md < "09-01" ? `${y}-09-01` : "", when: "до 1 вересня" }; }
    if (kind === "py") { const e = md >= "06-01" ? y : y - 1; return { y: [e - 1, e], tail: `за ${e - 1}–${e} н. р.`, soon: md >= "06-01" && md < "09-01" ? `${y}-09-01` : "", when: "до 1 вересня" }; }
    const next = md >= "12-15", early = next || md < "03-01", c = (next ? y + 1 : y) - (kind === "pcy" ? 1 : 0); // кошторис і звіт з'являються в січні–лютому
    return { y: [c, c], tail: `${kind === "pcy" ? "за" : "на"} ${c} рік`, soon: early ? `${next ? y + 1 : y}-03-01` : "", when: "щойно затвердять" };
  }
  // рядки розділу «Документи»: { title, url, group, y: роки, file: чи є що відкрити }
  function rowsOf(D) {
    const pages = new Map(items(D.pages).map((p) => [p.id, p]));
    const opens = (u) => { const m = /^#page-(.+)$/.exec(u); return m ? !!pages.get(m[1]) && !!(str(pages.get(m[1]).text) || arr(pages.get(m[1]).files).length) : !!u; };
    return arr(D.docs && D.docs.groups).flatMap((g) => arr(g.links).filter((l) => l && str(l.title)).map((l) => ({ title: str(l.title), url: str(l.url), group: str(g.title), y: years(str(l.title)), file: opens(str(l.url)) })));
  }
  const newest = (rows) => rows.filter((r) => r.y).sort((a, b) => b.y[1] - a.y[1] || b.y[0] - a.y[0])[0];
  function documents(D, today, put) {
    if (!D.docs) return;
    const rows = rowsOf(D), used = new Set(), blank = (r) => (r.url ? "Посилання веде на сторінку, якої немає або яка порожня." : "Назва є, файла немає.");
    for (const q of REQ) {
      const own = rows.filter((r) => q.re.test(r.title) && !/статті|уроки/i.test(r.group)), P = q.kind ? period(q.kind, today) : null, more = { who: q.who, law: q.law, note: q.note, where: (own[0] || { group: "Публічна інформація" }).group };
      own.forEach((r) => used.add(r));
      const title = P ? `${q.name} ${P.tail}` : q.name, withFile = own.filter((r) => r.file);
      let text = "";
      if (P) {
        const fits = own.filter((r) => r.y && r.y[0] <= P.y[0] && r.y[1] >= P.y[1]), last = newest(withFile), empty = newest(own.filter((r) => !r.file)), noYear = withFile.find((r) => !r.y), per = (r) => `${P.tail.slice(0, 2)} ${span(r.y)}${q.kind.endsWith("cy") ? " рік" : " н. р."}`;
        if (fits.some((r) => r.file)) { put("doc:" + q.id, "ok", "docs", title, `Є: «${fits.find((r) => r.file).title}».`); continue; }
        if (fits.length) text = blank(fits[0]);
        else if (last) text = `Найновіший файл — ${per(last)}${empty && empty.y[1] > last.y[1] ? ` ${cap(per(empty))} — назва без файла.` : ""}`;
        else if (noYear) text = `Є «${noYear.title}», але без року в назві. Допишіть його, щоб було видно, що документ чинний.`;
        else text = empty ? `Є лише ${per(empty)}, і то без файла.` : own.length ? blank(own[0]) : "На сайті немає.";
        put("doc:" + q.id, P.soon ? "soon" : "need", "docs", title, text, Object.assign(more, P.soon ? { when: P.when } : {}));
        continue;
      }
      const now = own.find((r) => !r.file && /чинн/i.test(r.title));
      if (withFile.length && !now) { put("doc:" + q.id, "ok", "docs", title, withFile[0].url.startsWith("#") ? "Є на сайті." : `Є: «${withFile[0].title}».`); continue; }
      put("doc:" + q.id, "need", "docs", title, withFile.length ? `Назва є, файла немає. Відкрити можна лише «${withFile[0].title}».` : own.length ? blank(own[0]) : "На сайті немає.", more);
    }
    // інші річні документи зі списку: найновіший рядок старіший за цей навчальний рік
    const s = yearOf(today), stems = new Map();
    for (const r of rows) {
      if (used.has(r) || !r.y || /статті|уроки|програми/i.test(r.group) || !/план|графік|режим|перелік|список|стратегі|положення|звіт/i.test(r.title)) continue;
      const stem = r.title.replace(/\s*(на|за)?\s*20\d\d.*$/i, "").trim();
      stems.set(stem, [...(stems.get(stem) || []), r]);
    }
    for (const [stem, list] of stems) {
      const top = newest(list);
      list.forEach((r) => used.add(r));
      if (top.y[1] >= s + 1 && top.file) continue;
      put("list:" + stem.toLowerCase(), "add", "docs", top.y[1] >= s + 1 ? top.title : `${stem} на ${s}–${s + 1} н. р.`, top.y[1] >= s + 1 ? blank(top) : `Найновіший у списку — на ${span(top.y)}${top.file ? "" : ", і то без файла"}.`, { who: "zav", where: top.group });
    }
    const rest = rows.filter((r) => !used.has(r) && !r.file), by = new Map();
    rest.forEach((r) => by.set(r.group, (by.get(r.group) || 0) + 1));
    if (rest.length) put("doc-blank", "add", "docs", `${many(rest.length, "інший документ", "інші документи", "інших документів")} без файлів`, `${[...by].sort((a, b) => b[1] - a[1]).map(([g, n]) => `«${g}» — ${n}`).join(", ")}. Завантажте файли або приберіть зайві назви.`, { who: "adm" });
  }
  // «Територія обслуговування» колись була в розділі «Вступ»; якщо посилання досі веде туди, пропонуємо сторінку з переліком вулиць
  function territory(D, put) {
    const r = rowsOf(D).find((x) => /територія обслуг/i.test(x.title)), streets = arr(D.streets).filter((x) => str(x));
    if (!r || r.url !== "#admission") return;
    put("doc:terytoria", "need", "docs", "Територія обслуговування", "Посилання веде в розділ «Вступ», а переліку вулиць там немає.", { who: "dir", where: r.group, fix: {
      label: "Створити сторінку…", ask: "Текст сторінки «Територія обслуговування». Перевірте назви вулиць: деякі громада могла перейменувати. Посилання в «Документах» зміниться саме.", value: streets.length ? `Вулиці села Кушниця: ${streets.join(", ")}.` : "",
      files: ["pages.json", "docs.json"], message: "Сторінка «Територія обслуговування»",
      apply: (F, value) => ({
        "pages.json": Object.assign({}, F["pages.json"], { items: items(F["pages.json"]).filter((p) => p.id !== "terytoria").concat({ id: "terytoria", title: "Територія обслуговування", text: value, group: "info" }) }),
        "docs.json": Object.assign({}, F["docs.json"], { groups: arr(F["docs.json"].groups).map((g) => Object.assign({}, g, { links: arr(g.links).map((l) => (/територія обслуг/i.test(l.title || "") && l.url === "#admission" ? Object.assign({}, l, { url: "#page-terytoria" }) : l)) })) }),
      }),
    } });
  }

  // ---------- тексти сторінок ----------
  // Закони, які втратили чинність, а посилання на них лишилися. to — чинний закон, на який посилання можна переставити одразу; title — його назва, якщо вона інша
  const OLD_LAWS = {
    "1060-12": { was: "Закон «Про освіту» 1991 року", to: "2145-19" },
    "651-14": { was: "Закон «Про загальну середню освіту» 1999 року", to: "463-20" },
    "2789-14": { was: "Закон «Про попередження насильства в сім'ї» 2001 року", to: "2229-19", title: "Закон України «Про запобігання та протидію домашньому насильству»" },
    "z0099-04": { was: "Порядок розгляду звернень про жорстоке поводження з дітьми 2004 року" },
  };
  const LAW = /(zakon\d*\.rada\.gov\.ua\/(?:laws|rada)\/show\/)([^#?\s"/]+)/, lawOf = (u) => { const m = LAW.exec(str(u)); return m ? OLD_LAWS[m[2]] : null; };
  function texts(D, today, put, level) {
    if (!D.pages) return;
    const total = items(D.classes).reduce((s, c) => s + (+c.students || 0), 0), people = staffOf(D);
    for (const p of items(D.pages)) {
      if (/^stattia/.test(p.id)) continue; // статті — архів
      const m = total ? [...str(p.text).matchAll(/(\d{2,4})\s+(?:учн|здобувач)[а-яіїєґ']*/gi)].find((x) => Math.abs(+x[1] - total) > total * 0.05) : null;
      if (m) put("page:" + p.id, "need", "pages", `«${p.title}»: застарілі числа`, `У тексті «${m[0]}», а в розділі «Класи» — ${total}.`, { who: "zav", copy: facts(items(D.classes).length, total, people) });
      const old = arr(p.links).filter((l) => lawOf(l.url)), direct = old.filter((l) => lawOf(l.url).to), rest = old.filter((l) => !lawOf(l.url).to);
      if (old.length) put("law:" + p.id, "need", "pages", `«${p.title}»: закони, які вже не діють`, `Посилання ведуть на ${old.map((l) => lawOf(l.url).was).join("; ")}.`, { who: "adm", fix: direct.length ? {
        label: rest.length ? `Виправити ${direct.length} з ${old.length}` : "Виправити", files: ["pages.json"], message: "Посилання на чинні закони",
        ask: `Посилання поведуть на чинні закони: ${direct.map((l) => lawOf(l.url).title || str(l.title)).join("; ")}.${rest.length ? ` ${rest.map((l) => `«${str(l.title)}»`).join(", ")} приберіть зі сторінки самі.` : ""}`,
        apply: (F) => ({ "pages.json": Object.assign({}, F["pages.json"], { items: items(F["pages.json"]).map((x) => (x.id === p.id ? newLaws(x) : x)) }) }),
      } : null });
    }
    // програма бачить текст, але не знає, чи він ще правдивий
    const v = items(D.pages).find((p) => p.id === "vakansii");
    if (v && str(v.text) && level("doc:vakansii") !== "need") put("doc:vakansii", "look", "pages", "Вакантні посади", `На сайті: «${str(v.text).split("\n")[0]}». Чи досі так? Варто дописати «станом на…».`, { who: "dir", next: addDays(today, 90) });
  }
  // сторінка, у якій посилання на старі закони замінено на чинні (разом із назвою в тексті, якщо закон зветься інакше)
  function newLaws(p) {
    let text = p.text;
    const links = arr(p.links).map((l) => {
      const q = lawOf(l.url);
      if (!q || !q.to) return l;
      if (q.title) text = String(text || "").split(str(l.title)).join(q.title);
      return Object.assign({}, l, { title: q.title || l.title, url: l.url.replace(LAW, (_, a) => a + q.to) });
    });
    return Object.assign({}, p, { text, links });
  }
  // працівники, яких показує сайт
  const staffOf = (D) => { const seen = new Map(); arr(D.staff && D.staff.groups).forEach((g) => arr(g.people).forEach((p) => { if (p && str(p.name) && !p.left && p.show !== false) seen.set(str(p.name), p); })); return [...seen.values()]; };
  function facts(classes, total, people) {
    const cat = (re) => people.filter((p) => re.test(str(p.category))).length, rank = (re) => people.filter((p) => re.test(str(p.rank))).length;
    const list = [["вищої категорії", cat(/вищої/i)], ["першої", cat(/першої/i)], ["другої", cat(/другої/i)], ["спеціалістів без категорії", cat(/^спеціаліст$/i)]].filter((x) => x[1]), ranks = [["методистів", rank(/методист/i)], ["старших учителів", rank(/старший/i)]].filter((x) => x[1]);
    return `У ліцеї ${many(classes, "клас", "класи", "класів")}, ${many(total, "учень", "учні", "учнів")}.` + (people.length ? ` Педагогів — ${people.length}: ${list.map(([a, n]) => `${a} — ${n}`).join(", ")}${ranks.length ? `; ${ranks.map(([a, n]) => `${a} — ${n}`).join(", ")}` : ""}.` : "");
  }

  // ---------- решта розділів ----------
  const WEEK = ["Понеділок", "Вівторок", "Середа", "Четвер", "П'ятниця"], DISH = ["first", "second", "garnish", "salad", "porridge", "bakery", "drinks", "other", "items"], norm = (x) => str(x).toLowerCase().replace(/[’ʼ`]/g, "'");
  function sections(D, today, put) {
    const s = yearOf(today), T = D.schedule || {}, terms = arr(T.terms), inside = (d, list) => arr(list).some((r) => d >= str(r.from).slice(0, 10) && d <= (str(r.to) || str(r.from)).slice(0, 10));
    // їдальня: кожен день тижня (або двох) має мати страви
    if (D.menu && arr(D.menu.days).length) {
      const days = arr(D.menu.days).filter((d) => DISH.some((k) => arr(d[k]).length)), two = days.some((d) => String(d.week || 1) === "2");
      const gaps = (two ? ["1", "2"] : ["1"]).map((w) => [w, WEEK.filter((n) => !days.some((d) => String(d.week || 1) === w && norm(d.day) === norm(n)))]).filter((x) => x[1].length);
      const line = ([w, no]) => `${two ? `тиждень ${w}` : "меню"}: ${no.length > 2 && no.length < 5 ? `є лише ${WEEK.filter((n) => !no.includes(n)).map((n) => n.toLowerCase()).join(" і ")}` : `немає — ${no.map((n) => n.toLowerCase()).join(", ")}`}`;
      put("menu", gaps.length ? "need" : "ok", "menu", "Меню їдальні", gaps.length ? `Заповнено не повністю. ${gaps.map(line).join("; ").replace(/^./, cap)}.` : `Заповнено ${two ? "обидва тижні" : "весь тиждень"}.`, { who: "adm" });
    }
    // картки-приклади, які досі видно відвідувачам
    for (const [file, place, what] of [["achievements", "achievements", "«Досягненнях учнів»"], ["clubs", "clubs", "«Гуртках»"], ["cabinets", "cabinets", "«Кабінетах»"], ["events", "events", "«Подіях»"]]) {
      const list = items(D[file]).filter((x) => x && x.sample);
      if (list.length) put("sample:" + file, "need", place, `Картка-приклад у ${what}`, `Відвідувачі бачать «${str(list[0].title)}»${str(list[0].student) ? `, ${str(list[0].student)}` : ""} з позначкою «Приклад».`, { who: "adm", fix: {
        label: "Прибрати", ask: `Прибрати з сайту ${list.map((x) => `«${str(x.title)}»`).join(", ")}? Справжні записи лишаться.`, files: [file + ".json"], message: "Прибрано картку-приклад",
        apply: (F) => ({ [file + ".json"]: Object.assign({}, F[file + ".json"], { items: items(F[file + ".json"]).filter((x) => !(x && x.sample)) }) }),
      } });
    }
    // класи
    if (D.classes && items(D.classes).length) {
      const at = str(D.classes.asOf).slice(0, 10), list = items(D.classes), no = list.filter((c) => !str(c.teacher)).map((c) => c.name), zero = list.filter((c) => !+c.students).map((c) => c.name);
      const bad = !at ? "Не вказано, станом на яку дату." : at < `${s}-09-01` ? `Дані — станом на ${dmy(at)}, ще за минулий навчальний рік.` : "";
      put("classes", bad ? "need" : "ok", "classes", "Наповнюваність класів", bad || `Станом на ${dmy(at)}.`, { who: "zav" });
      if (no.length || zero.length) put("classes-gaps", "need", "classes", "Класи: не все заповнено", [no.length ? `без класного керівника — ${no.join(", ")}` : "", zero.length ? `без кількості учнів — ${zero.join(", ")}` : ""].filter(Boolean).join("; ").replace(/^./, cap) + ".", { who: "zav" });
    }
    // навчальні періоди: з серпня потрібні вже на новий рік
    if (terms.length) {
      const y = today.slice(5) >= "08-01" && today.slice(5) < "09-01" ? s + 1 : s, has = terms.some((t) => str(t.from).slice(0, 10) >= `${y}-08-15` && str(t.from).slice(0, 10) <= `${y}-10-15`);
      put("terms", has ? "ok" : y > s ? "soon" : "need", "schedule", `Навчальні періоди, канікули й дзвінки на ${y}–${y + 1} н. р.`, has ? "Внесено." : "У розкладі ще минулий рік: сайт не знає, коли починаються уроки й канікули.", { who: "zav", when: "до 1 вересня" });
    }
    // новини
    const last = [...arr(D.posts && D.posts.posts), ...arr(D["posts-manual"] && D["posts-manual"].posts)].map((p) => str(p.date).slice(0, 10)).filter((d) => /^\d{4}-/.test(d)).sort().pop();
    if (last) {
      const n = between(last, today), study = !terms.length || (inside(today, terms) && !inside(today, T.holidays));
      put("news", n > 21 && study ? "add" : "ok", "posts", "Новини", n > 21 && study ? `Останній допис — ${dm(last)}, ${many(n, "день", "дні", "днів")} тому.` : `Останній допис — ${dm(last)}.`, { who: "adm" });
    }
    // оголошення, строк яких минув: на сайті їх уже не видно, але вони займають місце в списку
    const gone = items(D.announcement).filter((x) => str(x.until) && str(x.until).slice(0, 10) < today), ended = (x) => str(x.until) && str(x.until).slice(0, 10) < today;
    if (gone.length) put("banner", "add", "announcement", "Завершені оголошення", `${gone.map((x) => `«${str(x.title) || str(x.text).slice(0, 40)}» (до ${dm(str(x.until))})`).join(", ")}. На сайті вже не показуються, зі списку можна прибрати.`, { who: "adm", fix: {
      label: "Прибрати", ask: `Прибрати зі списку ${gone.map((x) => `«${str(x.title) || "без назви"}»`).join(", ")}?`, files: ["announcement.json"], message: "Прибрано завершені оголошення",
      apply: (F) => ({ "announcement.json": Object.assign({}, F["announcement.json"], { items: items(F["announcement.json"]).filter((x) => !ended(x)) }) }),
    } });
    const open = items(D.announcement).filter((x) => x && x.active !== false && !str(x.until) && (!str(x.from) || str(x.from).slice(0, 10) <= addDays(today, -30)));
    if (open.length) put("banner:open", "look", "announcement", "Оголошення без кінцевої дати", `${open.map((x) => `«${str(x.title) || str(x.text).slice(0, 40)}»`).join(", ")} — показується вгорі сайту без строку. Чи ще актуально?`, { who: "adm", next: addDays(today, 30) });
    const clubs = items(D.clubs).filter((c) => c && c.show !== false && !c.sample), dry = clubs.filter((c) => !str(c.teacher) || !(arr(c.sessions).length || str(c.when)));
    if (clubs.length) put("clubs", dry.length ? "add" : "ok", "clubs", "Гуртки", dry.length ? `Без керівника чи розкладу занять: ${dry.length} з ${clubs.length} — ${some(dry.map((c) => str(c.title)), 4)}.` : "У всіх є керівник і розклад.", { who: "zav" });
    const cabs = items(D.cabinets).filter((c) => c && !c.sample), bare = cabs.filter((c) => !arr(c.equipment).length), shy = cabs.filter((c) => !str(c.photo));
    if (cabs.length && bare.length) put("cabinets", "add", "cabinets", "Кабінети", `Обладнання не вказано в ${bare.length} з ${cabs.length}${shy.length ? `, фото немає в ${shy.length}` : ""}. Це і є «матеріально-технічне забезпечення», про яке говорить закон.`, { who: "zav" });
    const people = staffOf(D), plain = people.filter((p) => !str(p.category)).map((p) => str(p.name)), photo = people.filter((p) => str(p.photo)).length;
    if (plain.length) put("category", "add", "staff", "Вчителі без кваліфікаційної категорії", `Не вказано: ${some(plain, 4)}.`, { who: "zav" });
    if (people.length && photo < people.length) put("photo", "add", "staff", "Фото вчителів", `Є в ${photo} з ${people.length}. Публікуйте за згодою.`, { who: "adm" });
    if (D.events && !items(D.events).some((x) => str(x.date).slice(0, 10) >= today || str(x.endDate).slice(0, 10) >= today)) put("events", "add", "events", "Календар подій", "Жодної майбутньої події. Додайте збори, свята, олімпіади.", { who: "adm" });
  }

  // ---------- нагадування за календарем ----------
  // from–to — коли показувати (ММ-ДД), found — чи вже видно на сайті
  const CAL = [
    { id: "klas1", from: "02-15", to: "05-31", place: "announcement", who: "zav", title: "Прийом заяв до 1 класу", text: "Заяви зазвичай приймають до 31 травня. Дайте оголошення: з якого дня, скільки місць і які потрібні документи." },
    { id: "pidruch", from: "03-01", to: "06-30", place: "docs", who: "zav", title: "Вибір підручників", text: "Протокол педради про вибір підручників розміщують на сайті наступного дня після оголошення підсумків." },
    { id: "kategorii", from: "04-01", to: "05-31", place: "staff", who: "zav", title: "Категорії після атестації", text: "Оновіть категорії та звання тих, кого атестували цієї весни." },
    { id: "zbory", from: "05-01", to: "06-15", place: "announcement", who: "dir", title: "Загальні збори і звіт директора", text: "Час і місце зборів оголошують на сайті не пізніше ніж за місяць." },
    { id: "start", from: "08-20", to: "09-20", place: "classes", who: "zav", title: "Початок навчального року", text: "Перегляньте класних керівників, гуртки, кабінети, меню й працівників, які прийшли чи звільнилися." },
    { id: "atest", from: "10-10", to: "12-31", place: "docs", who: "zav", title: "Атестація вчителів", law: "Положення про атестацію, наказ МОН № 805", text: "Список, строки й графік засідань комісії оприлюднюють протягом 5 робочих днів після рішення (його ухвалюють до 20 жовтня).",
      found: (D, s) => rowsOf(D).some((r) => r.file && /атестац/i.test(r.title) && r.y && r.y[1] >= s + 1) || [...arr(D.posts && D.posts.posts), ...arr(D["posts-manual"] && D["posts-manual"].posts)].some((p) => /атестац/i.test(str(p.title) + str(p.text)) && str(p.date) >= `${s}-09-01`) },
  ];
  function calendar(D, today, put) {
    const y = today.slice(0, 4), md = today.slice(5);
    for (const c of CAL) {
      if (md < c.from || md > c.to || (c.found && c.found(D, yearOf(today)))) continue;
      put("cal:" + c.id, "look", c.place, c.title, c.text, { who: c.who, law: c.law, next: `${+y + 1}-${c.from}` });
    }
  }

  const ORDER = ["need", "soon", "look", "add", "ok"];
  function check(D, o) {
    const today = (o && o.today) || todayKyiv(), by = new Map();
    const put = (id, level, place, title, text, more) => by.set(id, Object.assign({ id, level, place, title, text }, more)); // пізніша перевірка того самого уточнює попередню
    documents(D, today, put); territory(D, put); texts(D, today, put, (id) => (by.get(id) || {}).level); sections(D, today, put); calendar(D, today, put);
    return [...by.values()].sort((a, b) => ORDER.indexOf(a.level) - ORDER.indexOf(b.level));
  }
  const states = (S) => (S && S.items && typeof S.items === "object" ? S.items : {});
  function split(list, S, today) {
    const st = states(S), hid = (x) => { const v = st[x.id]; return x.level !== "ok" && !!v && (v.until === "" || str(v.until) > today); };
    return { shown: list.filter((x) => !hid(x)), hidden: list.filter(hid).map((x) => Object.assign({ state: st[x.id] }, x)) };
  }
  // стан із новим записом; until: дата, "" — не нагадувати, null — знову показувати. Записи, строк яких давно минув, прибираються
  function remember(S, id, until, m) {
    const out = Object.assign({}, states(S));
    if (until === null) delete out[id]; else out[id] = { until, d: m.today, by: m.by };
    for (const k of Object.keys(out)) if (out[k].until && out[k].until < addDays(m.today, -30)) delete out[k];
    return { items: Object.fromEntries(Object.entries(out).sort((a, b) => (a[0] < b[0] ? -1 : 1))) };
  }
  const count = (list) => list.filter((x) => x.level === "need").length;
  // список, який можна надіслати: за тими, хто зазвичай готує
  function asText(list, today) {
    const need = list.filter((x) => x.level === "need" || x.level === "soon"), docs = need.some((x) => /^doc:/.test(x.id));
    return [`Що потрібно для сайту ліцею (станом на ${dmy(today)})`, ...Object.keys(WHO).map((w) => [w, need.filter((x) => (x.who || "adm") === w)]).filter((x) => x[1].length)
      .map(([w, l]) => `${WHO[w]}:\n${l.map((x, i) => `${i + 1}. ${x.title}${x.when ? ` (${x.when})` : ""}${x.place === "docs" ? "" : ". " + x.text}`).join("\n")}`), docs ? "Документи надішліть файлами PDF або Word." : ""].filter(Boolean).join("\n\n");
  }
  return { FILES, STATE, PLACES, WHO, LEVELS, REQ, OLD_LAWS, CAL, check, split, remember, count, asText, facts, years, period, rowsOf, todayKyiv, addDays, dm, dmy, plural };
});
