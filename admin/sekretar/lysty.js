/*
 * Листи секретаря: що надійшло, до якого числа відповісти, тексти вихідних листів, аркуш листа для друку й Word.
 * Самі журнали (номери, графи, пошук) і вигляд запису — у sekretar.js; тут — правила навколо них.
 *
 * KINDS   — що може надійти: у який журнал, які строки пропонувати
 * TERMS   — строки: 30 календарних днів для листа без строку (Правила № 1000/5), місяць або 15 днів для звернення (стаття 20 Закону «Про звернення громадян»),
 *           5 робочих днів для запиту на інформацію (стаття 20 Закону «Про доступ до публічної інформації») і для відповіді, чи є місце в класі (Порядок № 367, розділ III)
 * read    — вставлений текст листа → номер, дата, від кого, про що, строк, електронна адреса, чи просять щось зробити
 * waiting — документи на контролі: прострочені й найближчі вгорі
 * LETTERS — шаблони вихідних листів, як і шаблони наказів: { id, name, hint, init(C), fields(f, C), make(f, C, o) → { title, body: [рядки], tips? } }
 * compose, register, close, reopen — скласти, записати в журнал, зняти вхідний з контролю, повернути на контроль
 * reply, orderDraft — проєкт відповіді на записаний документ або наказу за заявою: хто, коли й про що — із журналу
 * docLetter, docControl — документи (блоки docx.js)
 * Працює в браузері й у Node (для тестів).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./sekretar.js"));
  else root.SekretarLysty = factory(root.Sekretar);
})(typeof self !== "undefined" ? self : this, function (M) {
  "use strict";
  const { V, GAP, END, text, isDate, dmy, addDays, lines, nb, plain, count } = M;

  // ---------- строки ----------
  const wday = (d) => new Date(Date.parse(d + "T00:00:00Z")).getUTCDay(), off = (d) => wday(d) === 0 || wday(d) === 6;
  const workday = (d, step) => { let x = d; while (off(x)) x = addDays(x, step); return x; };
  const addWork = (d, n) => { let x = d; for (let k = n; k > 0;) { x = addDays(x, 1); if (!off(x)) k--; } return x; };
  // «місяць від дня надходження»: те саме число, а якщо такого немає — останній день місяця
  function addMonth(d) { const y = Number(d.slice(0, 4)), m = Number(d.slice(5, 7)), last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(), t = new Date(Date.UTC(y, m, Math.min(Number(d.slice(8)), last))); return t.toISOString().slice(0, 10); }
  // якщо строк припав на вихідний: для листа — наступний робочий день (так велять Правила № 1000/5), для звернення — попередній: Закон каже «не більше», а про перенесення мовчить
  const TERMS = {
    d30: { l: "30 календарних днів", of: (d) => workday(addDays(d, 30), 1) },
    m1: { l: "місяць", of: (d) => workday(addMonth(d), -1) },
    d15: { l: "15 днів (не треба додатково вивчати)", of: (d) => workday(addDays(d, 15), -1) },
    w5: { l: "5 робочих днів", of: (d) => addWork(d, 5) },
    date: { l: "інша дата" },
    none: { l: "без строку, до відома", of: () => "" },
  };
  const dueOf = (term, date) => (isDate(date) && TERMS[term] && TERMS[term].of ? TERMS[term].of(date) : "");
  const left = (due, today) => M.days(today, due) - 1;                            // скільки днів лишилося; від'ємне — прострочено
  const leftText = (k) => (k < 0 ? `прострочено на ${count(-k, "день", "дні", "днів")}` : k === 0 ? "сьогодні" : k === 1 ? "завтра" : `через ${count(k, "день", "дні", "днів")}`);
  const SOON = 2;                                                                 // за скільки днів до строку нагадувати
  function waiting(J, today) {
    return J.letters.filter((r) => r.n > 0 && !r.off && !r.done && isDate(r.due)).map((r) => ({ r, left: left(r.due, today) })).sort((a, b) => a.left - b.left || (a.r.date < b.r.date ? -1 : a.r.date > b.r.date ? 1 : a.r.n - b.r.n));
  }
  const closed = (r) => (isDate(r.due) ? "знято з контролю" : "позначено виконаним"); // що сталося з документом після відповіді чи наказу
  const urgent = (J, today) => waiting(J, today).filter((x) => x.left <= SOON).length;

  // ---------- що надходить ----------
  const PLACE = "запит про місце в класі";
  const KINDS = {
    in: { name: "Лист", title: "Надійшов лист", who: "Від кого", terms: ["none", "d30"], about: [], tip: "Якщо в листі просять щось зробити, а строку не вказано, виконати треба за 30 календарних днів." },
    cit: { name: "Звернення, заява батьків", title: "Звернення чи заява батьків", who: "Хто звернувся", terms: ["m1", "d15", "w5", "none"], types: ["заява", "скарга", "пропозиція", PLACE], tip: "За Законом «Про звернення громадян» — не більше місяця, а якщо нічого додатково вивчати не треба — 15 днів.",
      about: ["про зарахування дитини до ліцею", "про переведення до іншого закладу освіти", "про навчання за індивідуальною формою", "про видачу документа"] },
    req: { name: "Запит на інформацію", title: "Запит на публічну інформацію", who: "Хто просить", terms: ["w5", "none"], about: ["Про кількість учнів і класів"], tip: "За Законом «Про доступ до публічної інформації» — 5 робочих днів." },
    own: { name: "Заява чи записка працівника", title: "Заява чи записка працівника", who: "Хто подав", terms: ["none", "d30"], types: ["заява", "доповідна записка", "пояснювальна записка", "службова записка", "акт", "документ"],
      about: ["про надання щорічної відпустки", "про відпустку без збереження заробітної плати", "про звільнення", "про прийняття на роботу", "про переведення на іншу посаду", "про допомогу на оздоровлення"] },
  };
  const term0 = (kind, tp) => (tp === PLACE ? "w5" : KINDS[kind].terms[0]);
  const WAYS = { email: "е-поштою, скан", edoc: "е-документ із підписом", post: "поштою", hand: "на папері, особисто", tel: "телефонограмою" };
  const waysOf = (kind) => Object.entries(WAYS).filter(([k]) => (kind === "out" ? k !== "tel" : kind !== "own" || !["post", "tel"].includes(k))); // листа телефонограмою не надсилають: її передають голосом
  // у який журнал: скан з електронної пошти — окремо, якщо так у налаштуваннях
  const book = (kind, way, S) => ((kind === "in" || kind === "out") && way === "email" && S.esep !== false ? `${kind}e` : kind);
  // «ВІДДІЛ ОСВІТИ» → «Відділ освіти», «ЛІСОВА ОЛЕНА ПЕТРІВНА» → «Лісова Олена Петрівна»; назву з малими літерами, як-от «Управління освіти ХМР», не чіпаємо
  const whoName = (s) => { const t = String(s || "").replace(/\s+/g, " ").trim(); return M.isPerson(t) ? V.proper(t) : calm(t); };
  const initial = (who) => { const c = String(who || "").trim().charAt(0).toLocaleUpperCase("uk-UA"); return /[А-ЯІЇЄҐ]/.test(c) ? c : ""; };

  // ---------- що вже відомо про кореспондента ----------
  const whoList = (r) => String(r.who || "").split(/;\s*/).map((x) => x.trim()).filter(Boolean);
  const isPost = (r) => ["in", "out"].includes(M.mailKind(r.g));
  // з ким листувалися: останні — першими; addr, adr — остання електронна й поштова адреса
  function contacts(J) {
    const seen = new Map();
    for (const r of J.letters.filter(isPost).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.at || 0) - (a.at || 0)))) for (const w of whoList(r)) {
      const k = plain(w), c = seen.get(k) || { name: w, addr: "", adr: "" }, one = !r.off && ((r.f && r.f.whom) || []).find((x) => plain(x.name) === k);
      seen.set(k, c);
      if (!c.addr && !r.off && /@/.test(r.addr || "") && whoList(r).length === 1) c.addr = r.addr;
      if (!c.adr && one && one.adr) c.adr = one.adr;
    }
    return [...seen.values()];
  }
  const correspondents = (J) => contacts(J).map((c) => c.name);
  // як надсилає, адреси, справа — з останніх листів до нього чи від нього; індекс справи — уже за номенклатурою року y
  function known(J, who, y) {
    const k = plain(who).trim(), out = {};
    if (!k) return out;
    for (const r of J.letters.filter((x) => isPost(x) && !x.off && whoList(x).some((w) => plain(w) === k)).sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : (b.at || 0) - (a.at || 0)))) {
      const w = ((r.f && r.f.whom) || []).find((x) => plain(x.name) === k);
      for (const [key, v] of [["way", r.way === "tel" ? "" : r.way], ["addr", /@/.test(r.addr || "") && whoList(r).length === 1 ? r.addr : ""], ["ix", y ? M.caseNow(J, r.ix, r.y, y) : r.ix], ["adr", w && w.adr]]) if (v && !out[key]) out[key] = v;
    }
    return out;
  }
  const lastOf = (J, test) => J.letters.filter((r) => r.n > 0 && test(r)).reduce((a, b) => (!a || b.date > a.date || (b.date === a.date && (b.at || 0) > (a.at || 0)) ? b : a), null);
  // справа для нового документа: як у цього кореспондента, інакше — як у попереднього документа в цьому журналі; немає й таких — куди їх підшивають за номенклатурою року y
  const caseFor = (J, kind, who, y) => { const r = lastOf(J, (x) => M.mailKind(x.g) === kind) || {}; return (who && known(J, who, y).ix) || (y ? M.caseNow(J, r.ix, r.y, y, kind) : r.ix) || ""; };
  const num = (s) => plain(s).replace(/\s|№/g, "");
  // той самий лист уже записано (надійшов і поштою, і електронною): той самий номер і дата
  const twin = (J, x) => (num((x.ref || {}).n) && J.letters.find((r) => r.id !== x.id && !r.off && M.mailKind(r.g) === "in" && num(r.ref.n) === num(x.ref.n) && (r.ref.d || "") === (x.ref.d || ""))) || null;

  // ---------- вставлений текст листа ----------
  const WORDS = "січня|лютого|березня|квітня|травня|червня|липня|серпня|вересня|жовтня|листопада|грудня".split("|"), LET = "А-ЯІЇЄҐа-яіїєґ";
  const DATE = `(?:[«"“]\\s?\\d{1,2}\\s?[»"”]|\\d{1,2})(?:\\.\\d{1,2}(?:\\.\\d{4})?(?!\\d)|\\s+(?:${WORDS.join("|")})(?:\\s+\\d{4})?)`;
  // «15.01.2027», «15 січня 2027», «15 січня» → РРРР-ММ-ДД; без року — найближча така дата не раніше from
  function day(s, from) {
    const m = /(\d{1,2})\s?[»"”]?(?:\.(\d{1,2})(?:\.(\d{4}))?|\s+([а-яіїєґ]+)(?:\s+(\d{4}))?)/i.exec(String(s || ""));
    if (!m) return "";
    const mo = m[2] ? Number(m[2]) : WORDS.indexOf(m[4].toLocaleLowerCase("uk-UA")) + 1, y = Number(m[3] || m[5]) || 0;
    const on = (yy) => { const d = `${yy}-${String(mo).padStart(2, "0")}-${m[1].padStart(2, "0")}`; return isDate(d) ? d : ""; };
    if (y || !from) return y ? on(y) : "";
    const a = on(Number(from.slice(0, 4)));
    return a >= from ? a : on(Number(from.slice(0, 4)) + 1);
  }
  // «ВІДДІЛ ОСВІТИ ЛИПІВСЬКОЇ СІЛЬСЬКОЇ РАДИ» → «Відділ освіти Липівської сільської ради»: з великої — лише перше слово й назви громад, районів, областей
  const COMMON = /^(сільськ|селищн|міськ|район|обласн|держ|військ|громадськ|дитяч|юнацьк|батьківськ|учнівськ|вчительськ|цивільн|людськ|господарськ|науков|спортивн|медичн)/;
  const calm = (s) => (s === s.toLocaleUpperCase("uk-UA") ? V.cap(s.toLocaleLowerCase("uk-UA").split(" ").map((w) => (/^[«"]/.test(w) ? w.slice(0, 1) + V.cap(w.slice(1)) : /^україн/.test(w) || (/(ськ|цьк|зьк)(ий|а|е|ого|ої|ому|ій|им|ою|і|их)[,.]?$/.test(w) && !COMMON.test(w)) ? V.cap(w) : w)).join(" ")) : s);
  const ORG = /^(міністерств|департамент|управлінн|відділ|служб|центр|інститут|академі|університет|коледж|ліцей|гімназі|школ|головне управлінн|територіальн|фонд|лікарн|амбулаторі|бібліотек|громадська|комунальн|[а-яіїєґ'-]+(ськ|цьк|зьк)[аеи]й? )/i;
  const BODY = /^(шановн|добр(ий|ого)|доводимо|відповідно|на виконання|на (ваш )?лист|з метою|у зв.язку|згідно|повідомля|просимо|надсила|інформу|керівник|директор|начальник|кому|копія|до відома|вельмишановн)/i;
  // { ref: { n, d }, who, what, due, addr, ask, mail } — лише те, що знайдено; ask — щось просять зробити, mail — це повідомлення з електронної пошти
  function read(src, J, C, date) {
    const t = String(src || "").replace(/\u00a0/g, " ").replace(/\r/g, "").replace(/[ \t]+/g, " "), L = t.split("\n").map((x) => x.trim()), out = {}, our = M.ourMail(C.S).toLowerCase();
    if (!t.trim()) return out;
    // заголовок: «Про …», з теми електронного листа або з окремого рядка; у бланку він займає вузьку колонку, тож буває в кілька рядків
    const SUBJ = /^(?:(?:тема|subject|re|fwd?)\s*:\s*)+/i, i = L.findIndex((x) => /^Про\s+\S/.test(x.replace(SUBJ, "")));
    if (i >= 0) {
      let s = L[i].replace(SUBJ, "").trim(), prev = s;
      if (!SUBJ.test(L[i])) for (let k = i + 1; k < L.length && k < i + 6; k++) {
        const x = L[k];
        if (!x || BODY.test(x) || /[.!:]$/.test(prev) || !(/^[а-яіїєґ\d(«"]/.test(x) || (x.length <= 45 && prev.length <= 45))) break;
        s = /[а-яіїєґ]-$/.test(s) ? s + x : `${s} ${x}`; prev = x;
      }
      out.what = s.replace(/[.\s]+$/, "");
    } else { const x = L.find((l) => SUBJ.test(l) && l.replace(SUBJ, "").trim()); if (x) out.what = x.replace(SUBJ, "").trim(); }
    // номер і дата — у шапці, до заголовка; «На № … від …» — це вже про наш лист
    const head = L.slice(0, i > 0 ? i : 14), H = head.join("\n");
    let at = -1;
    for (const m of H.matchAll(new RegExp(`(^|[^${LET}])(на\\s*)?№[ :]*([\\d${LET}A-Za-z][\\d${LET}A-Za-z./\\\\-]*)?`, "gi"))) {
      if (m[2] || !m[3] || !/\d/.test(m[3])) continue;
      const before = H.slice(Math.max(0, m.index - 40), m.index + m[1].length), after = H.slice(m.index + m[0].length, m.index + m[0].length + 40);
      const a = new RegExp(`^\\s*від\\s+(${DATE})`, "i").exec(after), b = new RegExp(`(${DATE})\\s*(?:р\\.|року|р)?\\s*$`, "i").exec(before);
      out.ref = { n: m[3].replace(/[./\\-]+$/, ""), d: (a && day(a[1])) || (b && day(b[1])) || "" };
      at = m.index;
      break;
    }
    if (!out.ref) { const m = new RegExp(`(?:^|\\n)\\s*(?:від\\s+)?(${DATE})`, "i").exec(H), d = m && day(m[1]); if (d) { out.ref = { n: "", d }; at = m.index; } }
    const mails = (t.match(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g) || []).filter((x) => x.toLowerCase() !== our);
    if (mails[0]) out.addr = mails[0];
    // від кого: знайомий кореспондент (за назвою в тексті або за електронною адресою), рядок «Від:» електронного листа або установа в шапці
    const flat = plain(t), all = correspondents(J), was = all.filter((n) => n.length > 5 && flat.includes(plain(n))).sort((a, b) => b.length - a.length)[0] || all.find((n) => { const a = known(J, n).addr; return a && mails.some((m) => m.toLowerCase() === a.toLowerCase()); });
    const from = L.map((x) => /^(?:від|from|відправник)\s*:\s*(.+)$/i.exec(x)).filter(Boolean)[0], fromName = from ? from[1].replace(/[<(].*$/, "").replace(/["«»]/g, "").trim() : "";
    if (was) out.who = was;
    else if (fromName && !/@/.test(fromName)) out.who = calm(fromName);
    else {
      const top = (at >= 0 ? H.slice(0, at) : H).split("\n").map((x) => x.trim()), own = [lines(C.S.head)[0], String(C.S.gen || "").split(" ").slice(0, 2).join(" ")].filter(Boolean).map((x) => plain(x));
      const isOrg = (x) => ORG.test(x) && !own.some((o) => plain(x).includes(o));
      let k = top.length - 1;
      while (k >= 0 && !isOrg(top[k])) k--;
      if (k >= 0) {
        const part = [top[k]];
        for (let n = k + 1; n < top.length && top[n] && !/\d|@|тел|вул\.|пл\.|просп|код|e-mail/i.test(top[n]) && part.length < 4; n++) part.push(top[n]);
        out.who = calm(part.join(" ").replace(/\s+/g, " ").replace(/[,;.\s]+$/, ""));
      }
    }
    if (from || L.some((x) => SUBJ.test(x))) out.mail = true;
    // «Відділ освіти» в листі — це «Відділ освіти Липівської сільської ради» з журналу, якщо такий кореспондент один
    const more = out.who && !was ? all.filter((n) => plain(n).startsWith(`${plain(out.who)} `)) : [];
    if (more.length === 1) out.who = more[0];
    // строк: «до 15 січня», «не пізніше 15.01.2027», «до 14.00 15.01.2027», «до кінця робочого дня 15 січня»; дата в одному реченні з «надіслати», «подати», «повідомити» певніша, а «з 10 до 20 січня» — це про захід, не про відповідь
    const found = [], one = t.replace(/\n/g, " "), stop = /[.!?;]\s+(?=[А-ЯІЇЄҐ«])/g;
    for (const m of one.matchAll(new RegExp(`(^|[^${LET}])(?:до|не\\s+пізніше(?:\\s+ніж)?)\\s+(?:кінця\\s+(?:робочого\\s+)?дня,?\\s+|\\d{1,2}(?:[.:]\\d{2})?\\s*(?:год(?:ини|\\.)?)?,?\\s+)?(${DATE})`, "gi"))) {
      const d = day(m[2], date), end = m.index + m[0].length, a = [...one.slice(0, m.index).matchAll(stop)].pop(), z = [...one.slice(end).matchAll(stop)][0], near = one.slice(a ? a.index : 0, z ? end + z.index : one.length);
      if (!d || d < date || d > addDays(date, 200)) continue;
      const span = /(^|[^А-ЯІЇЄҐа-яіїєґ])(з|від)\s+\S+(\s+\S+){0,2}\s*$/i.test(one.slice(Math.max(0, m.index - 30), m.index + m[1].length));
      found.push({ d, w: (/(надісл|надішл|надати|надайте|подати|подайте|повідом|інформ|направ|внести|заповн|зареєстр)/i.test(near) ? 2 : 0) - (span ? 3 : 0) });
    }
    found.sort((a, b) => b.w - a.w || (a.d < b.d ? -1 : 1));
    if (found[0] && found[0].w >= 0) out.due = found[0].d;
    if (/(просимо|просить|прошу|необхідно|надайте|надішліть|подайте|повідомте|забезпечити|(надіслати|надати|подати|повідомити|поінформувати|проінформувати|провести|організувати|взяти участь)[ ,.])/i.test(one)) out.ask = true;
    return out;
  }

  // ---------- вихідні листи ----------
  const WHOM = { k: "whom", t: "rows", l: "Кому", add: "Ще один адресат", cols: () => [{ k: "name", t: "corr", l: "Установа чи людина", ph: "Відділ освіти" }, { k: "adr", t: "area", l: "Адреса на листі", opt: true, ph: "вул. Лісова, 1, с. Липове, 90100", rows: 2 }] };
  const ABOUT = { k: "about", l: "Про що", ph: "надання інформації" };
  const ATT = { k: "att", t: "area", l: "Додатки, кожен з нового рядка", opt: true, ph: "список учнів на 2 арк. в 1 прим.", rows: 2 };
  const RN = (l, ph) => ({ k: "rn", l, ph, half: true, opt: true, fresh: true }), RD = (l) => ({ k: "rd", t: "date", l, half: true, opt: true });
  const whom0 = () => [{ name: "", adr: "" }], whom = (f) => (Array.isArray(f.whom) && f.whom.length ? f.whom : whom0());
  const titled = (s) => `Про ${text(String(s || "").trim().replace(/^про\s+/i, ""))}`;
  const body = (s) => lines(s).map((x) => END(V.cap(x)));                         // кілька абзаців тексту
  // продовження речення: «повідомляємо, що У ліцеї…» → «у ліцеї…»; ім'я чи назву з великої літери не чіпаємо
  const go = (s) => (/^((У|В|На|З|Із|За|До|Для|Ми|Ліцей|Станом|Цей|Ця|Це|Ці|Усі|Всі|Під|Про|Список|Звіт|Копі[юїя]|Інформаці[юя]|Нам|Наш\S*|Так\S*|Жод\S*|Дан\S*)|\S+(ти|тися))(\s|$)/.test(s) ? s.charAt(0).toLocaleLowerCase("uk-UA") + s.slice(1) : s);
  // «від 20.12.2026 № 123» — чужий лист; «, зареєстроване 05.01.2027 за № Л-12,» — звернення, якому номер дали ми
  const theirs = (f) => [isDate(f.rd) ? `від ${dmy(f.rd)}` : "", f.rn ? `№ ${text(f.rn)}` : ""].filter(Boolean).join(" ") || `від ${GAP}`;
  const ours = (f, word) => (f.rn || isDate(f.rd) ? `, ${word}${isDate(f.rd) ? ` ${dmy(f.rd)}` : ""}${f.rn ? ` за № ${text(f.rn)}` : ""},` : ` від ${GAP}`);
  const ON = { in: "лист", cit: "звернення", req: "запит на інформацію" };
  const LAW = {
    cit: "Це рішення Ви можете оскаржити до вищого органу чи посадової особи або до суду (стаття 16 Закону України «Про звернення громадян»).",
    req: "Відмову можна оскаржити до керівника закладу, вищого органу або суду (стаття 23 Закону України «Про доступ до публічної інформації»).",
  };
  const T = [
    { id: "re", name: "Відповідь", hint: "На лист, звернення чи запит на інформацію", init: () => ({ whom: whom0(), k: "in", rn: "", rd: "", about: "", how: "say", txt: "", att: "" }),
      fields: (f) => [{ k: "k", t: "select", l: "Відповідаємо на", half: true, opts: Object.entries(ON) }, { k: "how", t: "select", l: "Що відповідаємо", half: true, opts: [["say", "повідомляємо"], ["send", "надсилаємо"], ...(f.k === "in" ? [] : [["no", "відмовляємо"]])] },
        RN(f.k === "in" ? "Їхній номер" : "Наш номер звернення", f.k === "in" ? "123/01-12" : ""), RD(f.k === "in" ? "Дата їхнього листа" : "Коли зареєстровано"), WHOM, ABOUT,
        { k: "txt", t: "area", l: f.how === "send" ? "Надсилаємо…" : f.how === "no" ? "Чому відмовляємо" : "Повідомляємо, що…", ph: f.how === "send" ? "інформацію про кількість учнів" : f.how === "no" ? "" : "у ліцеї навчається 250 учнів", rows: 4 },
        ...(f.k === "req" && f.how === "no" ? [{ k: "rp", t: "person", nm: true, post: "rpp", l: "Хто відповідає за розгляд запиту" }, { k: "rpp", pick: "post", of: "rp", l: "Посада", ph: "секретар" }] : []), ATT],
      make: (f, C) => {
        const r = f.k === "in" ? ` ${theirs(f)}` : ours(f, f.k === "cit" ? "зареєстроване" : "зареєстрований"), on = f.k === "cit" ? "Ваше звернення" : f.k === "req" ? "Ваш запит на інформацію" : "Ваш лист", no = f.how === "no" && f.k !== "in", more = body(f.txt).slice(1), first = go(text(lines(f.txt)[0]));
        const about = f.about || (f.k === "cit" ? "розгляд звернення" : f.k === "req" ? (no ? "відмову в задоволенні запиту" : "надання інформації") : "");
        if (no) return { title: titled(about), body: [`На ${on}${r} повідомляємо, що задовольнити його не можемо: ${first}.`, ...more, ...(f.k === "req" ? [`За розгляд запиту відповідає ${C.n(f.rp)}, ${text(f.rpp)}.`] : []), LAW[f.k]],
          tips: [f.k === "req" ? "Підстави для відмови — лише зі статті 22 Закону «Про доступ до публічної інформації»: ліцей не має такої інформації й не мусить її мати, доступ до неї обмежено, не оплачено копіювання або запит складено не за вимогами." : "У відмові на звернення мають бути посилання на закон і причини (стаття 15 Закону «Про звернення громадян»)."] };
        return { title: titled(about), body: [f.how === "send" ? `На ${on}${r} надсилаємо ${first}.` : `На ${on}${r} повідомляємо, що ${first}.`, ...more], tips: f.how === "send" && !lines(f.att).length ? ["Впишіть додатки: скільки аркушів і примірників надсилаєте."] : [] };
      } },
    { id: "send", name: "Супровідний", hint: "Надсилаємо документи", init: () => ({ whom: whom0(), about: "", base: "", what: "", att: "" }),
      fields: () => [WHOM, Object.assign({}, ABOUT, { ph: "подання звіту", auto: "надсилання документів" }), { k: "base", l: "На виконання чого", opt: true, ph: "наказу відділу освіти від 12.01.2027 № 5" }, { k: "what", t: "area", l: "Надсилаємо…", ph: "звіт про харчування учнів за 2026 рік", rows: 2 }, ATT],
      make: (f) => ({ title: titled(f.about || "надсилання документів"), body: [`${f.base ? `На виконання ${text(f.base)} надсилаємо` : "Надсилаємо"} ${go(text(lines(f.what)[0]))}.`, ...body(f.what).slice(1)], tips: lines(f.att).length ? [] : ["Впишіть додатки: скільки аркушів і примірників надсилаєте."] }) },
    { id: "ask", name: "Прохання, клопотання", hint: "Просимо кошти, інформацію, дозвіл, нагородити", init: () => ({ whom: whom0(), about: "", why: "", what: "", att: "" }),
      fields: () => [WHOM, Object.assign({}, ABOUT, { ph: "виділення коштів на ремонт" }), { k: "why", t: "area", l: "Чому просимо", opt: true, ph: "Під час огляду виявлено, що дах спортивної зали протікає", rows: 3 }, { k: "what", t: "area", l: "Просимо…", ph: "виділити кошти на ремонт даху", rows: 2 }, ATT],
      make: (f) => ({ title: titled(f.about), body: [...body(f.why), `${lines(f.why).length ? "У зв'язку з цим просимо" : "Просимо"} ${go(text(lines(f.what)[0]))}.`, ...body(f.what).slice(1)] }) },
    { id: "place", name: "Чи є місце в класі", hint: "Відповідь батькам, які хочуть перевести дитину до ліцею", init: () => ({ whom: whom0(), rn: "", rd: "", kid: "", born: "", cls: "", ok: "yes", till: "", att: "" }),
      fields: (f) => [Object.assign({}, WHOM, { one: true, l: "Хто звернувся" }), RN("Наш номер звернення", ""), RD("Коли зареєстровано"), { k: "kid", nm: true, fresh: true, l: "Дитина: прізвище, ім'я, по батькові" }, { k: "cls", t: "class", l: "Клас", half: true }, { k: "born", t: "date", l: "Дата народження", half: true, opt: true },
        { k: "ok", t: "select", l: "Вільне місце", half: true, opts: [["yes", "є"], ["no", "немає"]] }, ...(f.ok === "no" ? [] : [{ k: "till", t: "date", l: "Документи подати до", half: true }])],
      make: (f, C) => {
        const kid = `${M.pupil(C, f.kid, "z")} ${C.n(f.kid, "z")}${M.bornText(f)}`, on = `На Ваше звернення${ours(f, "зареєстроване")} повідомляємо, що`, c = text(f.cls);
        return { title: titled("можливість зарахування"), body: f.ok === "no" ? [`${on} вільних місць у ${c} класі немає, тому зарахувати до нього ${kid}${f.born ? "," : ""} неможливо.`] : [`${on} у ${c} класі є вільне місце, і підтверджуємо можливість зарахувати до нього ${kid}.`, `Кінцевий термін для подання заяви про переведення та особової справи — ${dmy(f.till)}.`],
          tips: [`Відповісти треба за 5 робочих днів (Порядок № 367, розділ III).${f.ok === "no" ? "" : " Із цим листом батьки йдуть до закладу, де дитина навчається зараз: там видадуть наказ про відрахування й особову справу."}`] };
      } },
    { id: "free", name: "Інший лист", hint: "Свій текст", init: () => ({ whom: whom0(), about: "", txt: "", rn: "", rd: "", att: "" }),
      fields: () => [WHOM, ABOUT, { k: "txt", t: "area", l: "Текст, кожен абзац з нового рядка", rows: 7 }, RN("На їхній номер", ""), RD("від"), ATT], make: (f) => ({ title: titled(f.about), body: lines(f.txt).length ? lines(f.txt) : [`${GAP}.`] }) },
  ];
  const template = (id) => T.find((t) => t.id === id) || null;

  const phone = (S) => { const m = /тел\.?:?\s*([+\d()][\d()\s-]{4,}\d)/i.exec(S.info || ""); return m ? m[1].trim() : ""; };
  // хто готує лист: як у попередньому, інакше — секретар
  function executor(C) { const r = lastOf(C.J, (x) => M.mailKind(x.g) === "out" && x.ex); return r ? { n: r.ex, t: r.tel || phone(C.S) } : { n: C.sec ? C.sec.name : "", t: phone(C.S) }; }
  function create(tplId, C, more) {
    const t = template(tplId), r = lastOf(C.J, (x) => M.mailKind(x.g) === "out") || {};
    return compose(Object.assign({ id: M.newId(), kind: "letter", tpl: tplId, date: C.today, way: r.way || "email", addr: "", ix: caseFor(C.J, "out", "", Number(C.today.slice(0, 4))), title: "", body: "", man: false, note: "" }, more, { f: Object.assign(t.init(C), more && more.f) }), C);
  }
  // журнал, адресати, заголовок і текст — за полями; правлений вручну текст (man) не чіпаємо. was — запис, який виправляють: журнал міняємо, лише якщо надсилають інакше
  function compose(d, C) {
    const o = Object.assign({}, d), f = o.f || {}, t = template(o.tpl), e = executor(C);
    o.g = o.was && o.was.way === o.way ? o.was.g : book("out", o.way, C.S);
    if (t) o.who = whom(f).map((w) => whoName(w.name)).filter(Boolean).join("; ");
    o.ex = f.ex != null ? f.ex : o.was ? o.was.ex || "" : e.n;
    o.tel = f.tel != null ? f.tel : o.was ? o.was.tel || "" : e.t;
    o.sign = o.was && !("sg" in f) && o.was.sign ? o.was.sign : M.signOf(f, C);
    if (!t) return Object.assign(o, { tips: [] });
    const m = t.make(f, C, o);
    if (!o.man) { o.title = m.title; o.body = m.body.filter(Boolean).join("\n"); }
    return Object.assign(o, { tips: m.tips || [] });
  }
  // лист-відповідь на запис журналу: кому, «На № … від …», справа й спосіб — з нього; шаблон — за видом документа
  function reply(r, C) {
    const k = M.mailKind(r.g), person = k !== "in", mail = /@/.test(r.addr || "") ? r.addr : "", x = known(C.J, r.who);
    const f = { whom: [{ name: r.who, adr: person ? (mail ? "" : r.addr || "") : x.adr || "" }], rn: person ? M.index(r) : r.ref.n || "", rd: person ? r.date : r.ref.d || "" };
    if (r.tp !== PLACE) Object.assign(f, { k: ON[k] ? k : "in", about: person ? "" : String(r.what || "").replace(/^про\s+/i, "") });
    return create(r.tp === PLACE ? "place" : "re", C, Object.assign({ re: r.id, addr: mail || x.addr || "", way: r.way === "tel" || !r.way ? (mail ? "email" : "post") : r.way, f }, r.ix ? { ix: r.ix } : {}));
  }

  // накази, які складають за заявою: той, про який вона, а якщо не зрозуміло — усі можливі
  const ORDERS = { own: [["leave", /відпуст/i], ["fire", /звільн/i], ["hire", /прийн|працевлашт/i], ["move", /перевед/i]], cit: [["in", /зарах|прийн/i], ["out", /відрах|вибут|перевед/i], ["own", /індивідуал|патронаж|сімейн|екстерн/i]] };
  function ordersFor(r) {
    if (r.off || (r.tp && r.tp !== "заява")) return [];
    const l = ORDERS[M.mailKind(r.g)] || [], hit = l.filter(([, re]) => re.test(r.what || ""));
    return (hit.length ? hit : l).map(([id]) => M.template(id));
  }
  // хто подав заяву і коли — з журналу; після запису наказу заява знімається з контролю
  function orderDraft(r, tplId, C) {
    const d = M.create("order", tplId, C), f = d.f, row = f.who && f.who[0];
    if ("app" in f) f.app = r.date;
    if (row && "app" in row) row.app = r.date;
    if (M.mailKind(r.g) === "own" && row) { row.name = r.who; if ("post" in row) row.post = C.postOf(r.who); } else if ("par" in f) f.par = r.who;
    return Object.assign(M.compose(d, C), { re: r.id });
  }

  // ---------- запис у журнал ----------
  function register(J, d, C, at, n) {
    const o = compose(d, C), y = M.year(o), rec = { id: o.id, g: o.g, y, n: n > 0 ? n : M.nextNumber(J, o.g, y), sx: M.letter(C.S, o.g), ix: o.ix || "", date: o.date, who: o.who, title: o.title, body: o.body, tpl: o.tpl, f: o.f, man: o.man, sign: o.sign, ex: o.ex, tel: o.tel, way: o.way, addr: o.addr || "", note: o.note || "", ref: {}, done: null };
    if (o.re) rec.re = o.re;
    const out = M.put(J.drafts.some((x) => x.id === d.id) ? M.drop(J, "drafts", d.id, at) : J, "letters", rec, at);
    return { J: o.re ? close(out, o.re, { date: o.date, text: "", id: rec.id }, at) : out, recs: [rec] };
  }
  const patch = (J, id, x, at) => { const r = J.letters.find((q) => q.id === id); return r ? M.put(J, "letters", Object.assign({}, r, x), at) : J; };
  // зняти з контролю; якщо вже знято — не перезаписуємо
  const close = (J, id, done, at) => { const r = J.letters.find((q) => q.id === id); return r && !r.done ? patch(J, id, { done }, at) : J; };
  // лист-відповідь вилучили чи анулювали: документ, на який відповідали, знову на контролі
  const reopen = (J, outId, at) => J.letters.filter((r) => r.done && r.done.id === outId).reduce((j, r) => patch(j, r.id, { done: null }, at), J);

  // ---------- документи ----------
  const infoLine = (S) => lines(S.info).map((x) => x.replace(/,$/, "")).join(", ");
  function attBlocks(f, size) {
    const a = lines(f.att).map((x) => x.replace(/[.;]\s*$/, (m) => (/(арк|прим)\.\s*$/.test(x) ? m : ""))), p = (t, o) => Object.assign({ type: "p", text: nb(t), size, line: 1.15, keep: true }, o);
    if (!a.length) return [];
    return a.length === 1 ? [p(`Додаток: ${V.lowFirst(a[0])}`, { before: 12 })] : [p("Додатки:", { before: 12 }), ...a.map((x, i) => p(`${i + 1}. ${V.cap(x)}`))];
  }
  // лист; o без номера — проєкт. Бланк за Інструкцією № 676 (розділ III, пункт 7): засновник, назва закладу, довідкові дані; у листі не пишуть назву виду документа
  function docLetter(o, S) {
    const size = Number(S.size) || 14, s = o.sign || {}, f = o.f || {}, blank = [...lines(S.top), ...lines(S.head)], ref = f.rn || isDate(f.rd);
    const num = o.n ? `${dmy(o.date)} № ${M.index(o)}` : "____.____.________ № ______________", re = ref ? `\nНа № ${f.rn || "б/н"} від ${isDate(f.rd) ? dmy(f.rd) : "____.____.________"}` : "";
    const to = whom(f).map((w) => [w.name || GAP, ...lines(w.adr)].join("\n")).join("\n\n"), text1 = M.bodyBlocks(o.body, size);
    return { title: `Лист № ${o.n ? M.index(o) : GAP}`, margins: M.MARGINS, pageNum: true, blocks: [
      ...(S.lown ? [...blank, "", ""].map(() => ({ type: "p", text: "", size })) : [
        ...lines(S.top).map((t) => ({ type: "p", text: t, align: "center", size: 12 })), ...lines(S.head).map((t) => ({ type: "p", text: t, bold: true, align: "center", size: 14 })),
        { type: "p", text: nb(infoLine(S)), align: "center", size: 10, before: 3, rule: true }]),
      { type: "table", borders: false, widths: [51, 49], size, pad: 0, tight: true, gap: 10, marks: true, rows: [[nb(num + re), nb(to)]] },
      { type: "p", text: nb(o.title), bold: true, size, before: 16, after: 12, right: 70, role: "title" },
      ...text1.map((b, i) => Object.assign(b, { role: "body", keep: b.keep || i === text1.length - 1 })),
      ...attBlocks(f, size),
      { type: "sign", role: s.p || "Директор", name: nb(V.sign(s.n || "")), size, before: 28, end: true, keep: !!o.ex },
      ...(o.ex ? [{ type: "p", text: nb([V.sign(o.ex), o.tel].filter(Boolean).join(" ")), size: 11, before: 28 }] : [])] };
  }
  // список на контролі — на нараду чи виконавцям під підпис
  function docControl(J, today, S) {
    const list = waiting(J, today), title = `Документи на контролі станом на ${dmy(today)}`;
    return { title, landscape: true, blocks: [{ type: "p", text: lines(S.head).join(" "), align: "center", size: 11 }, { type: "p", text: title, bold: true, align: "center", size: 14, before: 6, after: 8 },
      { type: "table", widths: [12, 26, 28, 16, 10, 8], head: ["Індекс, дата", "Від кого", "Про що", "Виконавець", "Строк", "Підпис"], align: ["center", "left", "left", "left", "center"], size: 11,
        rows: (list.length ? list : [null]).map((x) => (x ? [`№ ${M.index(x.r)}\n${dmy(x.r.date)}`, [x.r.who, M.refText(x.r)].filter(Boolean).join("\n"), M.subject(x.r), M.names(x.r.to), `${dmy(x.r.due)}${x.left < 0 ? "\nпрострочено" : ""}`, ""].map(nb) : ["", "", "", "", "", ""])) }] };
  }

  return { KINDS, TERMS, WAYS, PLACE, LETTERS: T, SOON, dueOf, left, leftText, waiting, urgent, closed, term0, book, initial, addWork, addMonth, contacts, correspondents, known, caseFor, twin, read, calm, template, create, compose, reply, register, close, reopen, patch, phone, executor, whom, whoName, waysOf, ordersFor, orderDraft, docLetter, docControl };
});
