/*
 * Списки для полів «впиши або вибери» сторінки «Секретар» (vybir.js): кого й що можна вибрати, щоб не вписувати вручну.
 * Працівники, посади й предмети — із сайту ліцею (staff.json, data/rozklad.json), тож вони завжди нинішні: хто звільнився, того в списку немає.
 * Учні, адресати, справи з номенклатури й те, що вже писали в таких самих документах, — із журналу секретаря на його комп'ютері.
 *
 * Скрізь X — { J: журнал, C: дані для шаблонів (Sekretar.context), D: дані сайту { staff, classes, rozklad } }.
 * Список — [{ h: заголовок, items: [{ v: що впишеться, t: що показати, якщо не v, s: дрібний підпис }] }]; порожній список може мати пояснення: { note, act: [дія, назва кнопки] }.
 * Працює в браузері й у Node (для тестів).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./sekretar.js"), require("./lysty.js"), require("./spravy.js"));
  else root.SekretarSpysky = factory(root.Sekretar, root.SekretarLysty, root.SekretarSpravy);
})(typeof self !== "undefined" ? self : this, function (M, L, N) {
  "use strict";
  const { V, plain, dmy } = M;
  const uk = new Intl.Collator("uk").compare, byName = (a, b) => uk(a.v, b.v);
  // пошук у журналі повторюється після кожної натиснутої клавіші, тож пам'ятаємо його, поки журнал той самий
  const memo = new WeakMap();
  function once(J, k, fn) { if (!memo.has(J)) memo.set(J, new Map()); const m = memo.get(J); if (!m.has(k)) m.set(k, fn()); return m.get(k); }
  // групи списку: без порожніх і без повторів — те, що є вище, нижче вже не показуємо
  function groups(list) {
    const seen = new Set(), out = [];
    for (const [h, items] of list) {
      const l = items.map((x) => (typeof x === "string" ? { v: x } : x)).filter((x) => x.v && !seen.has(plain(x.v)) && seen.add(plain(x.v)));
      if (l.length) out.push({ h, items: l });
    }
    return out;
  }

  // ---------- предмети ----------
  // назва предмета → посада: «Алгебра» → «вчитель математики», «Зарубіжна література» → «вчитель зарубіжної літератури»; це не предмет або незрозуміло який — порожньо
  const NOT = /^$|немає|індивідуальн|виховна|година|мова та інформатика$/i;
  const RULES = [
    [/^([а-яіїєґ'-]+)а ([а-яіїєґ'-]+)ість$/, "$1ої $2ості"], [/^([а-яіїєґ'-]+)а ([а-яіїєґ'-]+)а$/, "$1ої $2и"], [/^([а-яіїєґ'-]+)е ([а-яіїєґ'-]+)о$/, "$1ого $2а"], [/^([а-яіїєґ'-]+)е ([а-яіїєґ'-]+ння)$/, "$1ого $2"],
    [/^основи (\S.*)$/, "основ $1"], [/^([а-яіїєґ'-]+ння)$/, "$1"], [/^([а-яіїєґ'-]+)ії$/, "$1ій"], [/^([а-яіїєґ'-]+)ія$/, "$1ії"], [/^([а-яіїєґ'-]+)а$/, "$1и"], [/^([а-яіїєґ'-]+в)о$/, "$1а"],
  ];
  function ofSubject(s) {
    if (/^(початкові класи|я досліджую світ|літературне читання|навчання грамоти)/i.test(s)) return "початкових класів";
    if (/^(алгебра|геометрія|математика)/.test(s)) return "математики";
    if (/^українська (мова|література)/.test(s)) return "української мови та літератури";
    if (/^(всесвітня )?історія/.test(s)) return "історії";
    if (/^захист /.test(s)) return "захисту України";
    if (/^(здоров'я, безпека|пізнаємо|досліджуємо|довкілля|природничі науки|вступ до)/.test(s)) return `інтегрованого курсу «${V.cap(s)}»`;
    const r = RULES.find(([re]) => re.test(s)), two = !r && /^(\S+)( і | й | та )(\S+)$/.exec(s), parts = two ? [two[1], two[3]].map((x) => RULES.find(([re]) => re.test(x))) : [];
    return r ? s.replace(r[0], r[1]) : parts[0] && parts[1] ? two[1].replace(parts[0][0], parts[0][1]) + two[2] + two[3].replace(parts[1][0], parts[1][1]) : `предмета «${V.cap(s)}»`;
  }
  function subjectPost(name) {
    const s = V.lowFirst(String(name || "").replace(/[’ʼ`´]/g, "'").replace(/\s+/g, " ").trim().replace(/ (I{1,3}|[1-3])$/, "")); // «Іноземна мова II» — друга іноземна мова
    return NOT.test(s) ? "" : /^гурток/.test(s) ? "керівник гуртка" : `вчитель ${ofSubject(s)}`;
  }
  // «Історія, правознавство» → окремі назви; кома буває й усередині назви: «Здоров'я, безпека та добробут»
  const subjectNames = (t) => String(t || "").replace(/[’ʼ`´]/g, "'").split(/[,;]\s*/).reduce((a, x) => { if (/^безпека та/i.test(x) && /^здоров'я$/i.test(a[a.length - 1] || "")) a[a.length - 1] += `, ${x}`; else if (x.trim()) a.push(x.trim()); return a; }, []);
  // хто чого вчить — з карток працівників і з розкладу уроків: ім'я → [«вчитель …»]
  let last = {};
  function taught(D) {
    if (last.staff === D.staff && last.rozklad === D.rozklad && last.out) return last.out;
    const out = new Map(M.people(D.staff).map((p) => [p.name, new Set(subjectNames(p.subjects).map(subjectPost))])), low = new Map();
    for (const c of (D.rozklad && D.rozklad.classes) || []) for (const d of ["mon", "tue", "wed", "thu", "fri"]) for (const l of c[d] || []) for (const [s, who] of [[l.subject, l.teacher], [l.subject2, l.teacher2]]) for (const n of (s && who) || []) {
      const p = V.proper(n);
      if (!out.has(p)) continue;
      if (M.grade(c.class) < 5) { if (!low.has(p)) low.set(p, new Set()); low.get(p).add(s); } else out.get(p).add(subjectPost(s));
    }
    // у 1–4 класах учитель веде майже все: це вчитель початкових класів, а не математики, мистецтва й далі за списком
    for (const [p, set] of low) { const main = [...set].map(subjectPost).includes("вчитель початкових класів"); for (const s of main ? ["Початкові класи"] : set) out.get(p).add(subjectPost(s)); }
    last = { staff: D.staff, rozklad: D.rozklad, out: new Map([...out].map(([p, set]) => [p, [...set].filter(Boolean)])) };
    return last.out;
  }
  // предмет уже названо в посаді: «вчитель математики» — це й алгебра, і геометрія
  function covered(post, posts) {
    const t = plain(posts.join(" ")), w = plain(post).replace(/^вчитель /, "").split(/[^а-яіїєґ']+/).filter((x) => x.length > 3);
    if (/ іноземної мови$/.test(post)) return /(іноземн|англійськ|німецьк|французьк|іспанськ|італійськ|польськ|угорськ|словацьк|чеськ|румунськ)/.test(t);
    return w.length > 0 && w.every((x) => t.includes(x.slice(0, -1)));
  }

  // ---------- працівники й посади ----------
  // кого на сайті зазвичай немає: назви посад — з Типових штатних нормативів закладів загальної середньої освіти (наказ МОН від 06.12.2010 № 1205)
  const HELPERS = ["бібліотекар", "бухгалтер", "водій автотранспортних засобів", "гардеробник", "двірник", "завідувач господарства", "комірник", "кухар", "лаборант", "машиніст (кочегар) котельні", "опалювач", "підсобний робітник", "прибиральник службових приміщень", "робітник з комплексного обслуговування й ремонту будівель", "сестра медична", "соціальний педагог", "сторож", "шеф-кухар"];
  const history = (X) => once(X.J, "history", () => M.history(X.J));
  function staffLists(X) {
    const site = X.C.staff.map((p) => ({ v: p.name, s: p.posts.join(", ") })).sort(byName), left = M.people(X.D.staff, true).map((p) => ({ v: p.name, s: p.posts.join(", ") })), seen = new Set([...site, ...left].map((x) => x.v)), more = [];
    for (const h of history(X)) if (!seen.has(h.name)) { seen.add(h.name); (h.out ? left : more).push({ v: h.name, s: h.post }); }
    return { site, more: more.sort(byName), left: left.sort(byName) };
  }
  function people(X, former) {
    const l = staffLists(X);
    return groups([["Працівники ліцею", l.site], ["Немає на сайті, є в попередніх документах", l.more], ...(former ? [["Уже не працюють", l.left]] : [])]);
  }
  // прізвище з ініціалами: для журналу
  const short = (X) => people(X).map((g) => ({ h: g.h, items: g.items.map((x) => ({ v: V.short(x.v), t: x.v, s: x.s })) }));
  // «мови і літератури» й «мови та літератури» — та сама посада: лишаємо так, як на сайті
  function everyPost(X) { const by = new Map(); for (const t of [...X.C.staff.flatMap((p) => p.posts), ...[...taught(X.D).values()].flat()]) { const k = plain(t).replace(/ (і|й|та) /g, " + "); if (!by.has(k)) by.set(k, t); } return [...by.values()].sort(uk); }
  // посади: спершу цієї людини — з її картки на сайті, за предметами, які викладає, з попередніх документів, — потім усі інші
  function posts(X, name) {
    const nm = V.proper(name || ""), p = nm && X.C.staff.find((x) => x.name === nm), was = history(X);
    return groups([
      ...(p ? [[`${V.short(p.name)}: посади на сайті`, [...p.posts, ...(p.posts.length > 1 ? [p.posts.join(", ")] : [])]], ["Предмети, які викладає", (taught(X.D).get(p.name) || []).filter((x) => !covered(x, p.posts))]] : []),
      ...(nm ? [["З попередніх документів", was.filter((x) => x.name === nm).map((x) => x.post)]] : []),
      ["Усі посади й предмети в ліцеї", everyPost(X)], ["Інші працівники", [...new Set([...was.map((x) => x.post), ...HELPERS])].sort(uk)],
    ]);
  }
  // «виконання обов'язків…»: директора, заступників, решти; підпис — чиї це обов'язки
  function duty(X) {
    const by = new Map(), order = (p) => (/^директор/.test(p) ? 0 : /^заступник/.test(p) ? 1 : 2);
    for (const p of X.C.staff) for (const t of p.posts) by.set(t, [...(by.get(t) || []), V.short(p.name)]);
    return groups([["", [...by.keys()].sort((a, b) => order(a) - order(b) || uk(a, b)).map((t) => ({ v: X.C.p(t, "r"), s: by.get(t).slice(0, 3).join(", ") + (by.get(t).length > 3 ? ` і ще ${by.get(t).length - 3}` : "") }))]]);
  }
  // «на час…»: чому немає того, чиї обов'язки покладають
  function why(X, d) {
    const who = X.C.staff.filter((p) => p.posts.some((t) => plain(X.C.p(t, "r")) === plain((d.f || {}).duty).trim())).slice(0, 3);
    return who.flatMap((p) => ["щорічної відпустки", "тимчасової непрацездатності", "відрядження"].map((t) => `${t} ${X.C.s(p.name, "r")}`));
  }

  // ---------- учні, адресати, справи ----------
  function pupils(X, cls) {
    const by = new Map();
    for (const p of X.J.pupils) by.set(p.cls || "", [...(by.get(p.cls || "") || []), { v: p.name, s: p.born ? dmy(p.born) : "" }]);
    const list = [...by.keys()].sort((a, b) => (b === cls) - (a === cls) || M.byClass(a, b)).map((c) => ({ h: c ? `${c} клас` : "Без класу", items: by.get(c).sort(byName) }));
    return list.length ? list : [{ note: "Списку учнів ще немає. Вставте його один раз, і далі імена, класи й дати народження можна буде вибирати.", act: ["paste", "Вставити список учнів"] }];
  }
  // учні, яких у списку вже немає: вибули чи випустилися, але є в попередніх наказах і довідках
  const pastKids = (X) => once(X.J, "past", () => {
    const now = new Set(X.J.pupils.map((p) => p.name)), out = new Map();
    for (const r of M.sorted([...X.J.orders, ...X.J.certs].filter((o) => !o.off && ["in", "out", "own", "study", "nmt", "enrol", "past"].includes(o.tpl)))) for (const k of (r.f && Array.isArray(r.f.who) && r.f.who) || []) {
      const n = V.proper(k.name);
      if (!n.includes(" ") || now.has(n)) continue;
      const p = out.get(n) || { v: n, born: "", cls: "" };
      out.set(n, Object.assign(p, { born: p.born || k.born || "", cls: p.cls || k.cls || "" }));
    }
    return [...out.values()].map((p) => Object.assign(p, { s: [p.cls && `${p.cls} клас`, p.born && dmy(p.born)].filter(Boolean).join(", ") })).sort(byName);
  });
  const any = (X) => [...pupils(X).filter((g) => g.items), ...people(X)];
  const letters = (X, test) => once(X.J, "letters", () => M.sorted(X.J.letters.filter((r) => r.n > 0 && !r.off))).filter(test);
  const contacts = (X) => once(X.J, "contacts", () => L.contacts(X.J).map((c) => ({ v: c.name, s: c.addr || c.adr.replace(/\s*\n\s*/g, ", ") })));
  const corr = (X) => groups([["З ким уже листувалися", contacts(X)], ["Хто звертався", asked(X, ["cit", "req"])]]);
  // справи для документа року y — за розділами номенклатури; номенклатури на цей рік немає — вписані вручну або з найближчої
  function cases(X, y) {
    const year = Number(y) || Number(X.C.today.slice(0, 4)), c = M.caseList(X.J, year), by = new Map(), far = c.y && c.y !== year ? `Номенклатура на ${c.y} рік. ` : "";
    for (const x of c.list) { const h = x.h || "Справи за номенклатурою"; by.set(h, [...(by.get(h) || []), { v: x.ix, t: `${x.ix} ${x.name}`.trim(), s: x.term ? V.lowFirst(x.term) : "" }]); }
    return groups([...by].map(([h, l], i) => [`${i ? "" : far}${h}`, l]));
  }
  // хто вже звертався чи подавав заяви; підпис — про що
  const asked = (X, kinds) => letters(X, (r) => kinds.includes(M.mailKind(r.g))).map((r) => ({ v: r.who, s: [r.what, dmy(r.date)].filter(Boolean).join(", ") }));
  // «від 31.08.2015 № 25-к»: накази цього виду, у яких є ця людина
  const refs = (X, tpl, name) => { const nm = V.proper(name || ""); return nm ? M.sorted(X.J.orders.filter((r) => r.n > 0 && !r.off && r.tpl === tpl && ((r.f || {}).who || []).some((x) => V.proper(x.name) === nm))).map((r) => ({ v: `від ${dmy(r.date)} № ${M.index(r)}`, s: r.title })) : []; };

  // ---------- те, що вже писали ----------
  const top = (list, n) => { const seen = new Set(), out = []; for (const v of list.map((x) => String(x || "").trim())) if (v.length > 3 && !seen.has(plain(v)) && seen.add(plain(v))) { out.push(v); if (out.length === n) break; } return out; };
  // що вписували в це саме поле в таких самих документах: останнє — першим. Старих дат і номерів не пропонуємо: у новому документі вони інші.
  // who — лише в документах про цю людину: наказ про її прийняття той самий, тож тут дата й номер потрібні
  function used(X, d, k, inRow, who) {
    const nm = who && V.proper(who), list = X.J[d.kind === "cert" ? "certs" : d.kind === "letter" ? "letters" : "orders"], old = (v) => !nm && /\d\.\d\d\.\d{4}|№\s*\d/.test(v);
    return once(X.J, `${d.kind} ${d.tpl} ${k} ${inRow || ""} ${nm || ""}`, () => top(M.sorted(list.filter((r) => r.tpl === d.tpl && !r.off && r.f && (!nm || (r.f.who || []).some((x) => V.proper(x.name) === nm)))).flatMap((r) => (inRow ? r.f[inRow] || [] : [r.f]).map((o) => (o && typeof o[k] === "string" && !old(o[k]) ? o[k] : ""))), 12));
  }

  // список для поля форми: d — документ, x — опис поля (sekretar.js, lysty.js), path — де воно лежить: «to» або «who.0.name»
  function field(X, d, x, path) {
    const [box, i] = path.split("."), inRow = path.includes("."), row = inRow ? (d.f[box] || [])[i] || {} : d.f, first = (d.f.who || [{}])[0] || {}, before = (who) => used(X, d, x.k, inRow && box, who), say = "Раніше писали";
    const kind = x.pick || x.t || "text";
    if (/^ref:/.test(kind)) return groups([["Накази в журналі", refs(X, kind.slice(4), first.name)], [say, first.name ? before(first.name) : []]]);
    switch (kind) {
      case "person": return people(X, x.former);
      case "pupil": return pupils(X, row.cls);
      case "any": return any(X);
      case "corr": return corr(X);
      case "post": return posts(X, x.of ? d.f[x.of] : row.name);
      case "posts": return posts(X, "");
      case "duty": return duty(X);
      case "why": return groups([["", why(X, d)], [say, before()]]);
      case "kids": return pupils(X).map((g) => (g.items && M.grade(g.h) === Number(d.f.gr) ? g : null)).filter(Boolean);
      case "past": return groups([["Навчалися раніше, є в попередніх документах", pastKids(X)]]);
      case "par": return groups([["Хто подавав заяви", asked(X, ["cit"])], [say, before()]]);
      case "text": return groups([["", x.list || []], [say, x.fresh ? [] : before()]]);
      default: return [];
    }
  }
  // чи є в полі з чого вибирати (без самого списку: форму перемальовують після кожної клавіші)
  function has(X, d, x, path) {
    const kind = x.pick || x.t || "text";
    return kind === "person" ? X.C.staff.length > 0 || history(X).length > 0 : ["pupil", "post", "posts"].includes(kind) || field(X, d, x, path).length > 0;
  }
  // список для полів, які не належать до тексту документа: що вибирати — за назвою; of — вид листа, рік документа (cases), «рік:розділ» номенклатури (titles), чия посада (posts)
  const DONE = ["взято до відома", "повідомлено телефоном", "інформацію надіслано", "ознайомлено працівників", "захід проведено"];
  function list(X, kind, of) {
    const say = "Раніше писали";
    switch (kind) {
      case "people": return people(X);
      case "short": return short(X);
      case "pupils": return X.J.pupils.length ? pupils(X) : [];
      case "zwhat": return groups([[say, [...new Set((X.J.zgody || []).filter((r) => r.k === of && r.what).sort((a, b) => b.at - a.at).map((r) => r.what))].slice(0, 12)]]);
      case "any": return any(X);
      case "corr": return corr(X);
      case "cases": return cases(X, of);
      case "titles": { const [y, si] = String(of || "").split(":").map(Number); return N.titles(M.nom(X.J, y), si); }
      case "terms": return groups([["", N.terms]]);
      case "notes": { const n = M.nom(X.J, of); return groups([["", N.notes], ["Уже є в номенклатурі", n ? N.flat(n).map((x) => x.r.note) : []]]); }
      case "agree": return groups([["", [N.EK, N.EPK]]]);
      case "posts": return posts(X, of);
      case "signer": return groups([["", ["Директор", "В. о. директора"]]]);
      case "asked": return groups([["Хто вже звертався", asked(X, [of])]]);
      case "via": return groups([["Раніше пересилали", top(letters(X, (r) => r.via).map((r) => r.via), 12)], ["З ким уже листувалися", contacts(X)]]);
      case "about": return groups([["", (L.KINDS[of] || {}).about || []], [say, top(letters(X, (r) => M.mailKind(r.g) === of).map((r) => r.title || r.what), 12)]]);
      case "done": return groups([["", DONE], [say, top(letters(X, (r) => r.done && r.done.text).map((r) => r.done.text), 12)]]);
      default: return [];
    }
  }

  // ---------- чи правильно вписано ім'я ----------
  // однакові на вигляд латинські й українські літери, малі й великі, різні апострофи — те саме
  const LAT = { a: "а", b: "в", c: "с", e: "е", h: "н", i: "і", k: "к", m: "м", o: "о", p: "р", t: "т", x: "х", y: "у" };
  const key = (s) => plain(s).trim().replace(/[a-z]/g, (c) => LAT[c] || c);
  // скільки літер не так: інша, зайва, пропущена, дві переставлено. whole = false — слово ще дописують, тож порівнюємо з початком назви
  function distance(a, b, whole) {
    let p2 = null, p = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const r = [i];
      for (let j = 1; j <= b.length; j++) {
        r[j] = Math.min(p[j] + 1, r[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) r[j] = Math.min(r[j], p2[j - 2] + 1);
      }
      p2 = p; p = r;
    }
    return whole ? p[b.length] : Math.min(...p);
  }
  // схожі назви, найближчі — першими: одна помилка в короткому слові, дві — у довшому
  function near(names, typed, whole) {
    const t = key(typed), max = t.length < 4 ? 0 : t.length < 8 ? 1 : 2;
    return max ? names.map((n) => [distance(t, key(n), whole), n]).filter(([k]) => k <= max).sort((a, b) => a[0] - b[0] || uk(a[1], b[1])).map((x) => x[1]).slice(0, 3) : [];
  }
  // ім'я, яке вписали, а не вибрали: null — усе гаразд; { same } — та сама людина, лише літери не ті; { near: [схожі] } — мабуть, помилка чи недописано; { gone } — вже не працює; { none } — такого в списку немає
  function check(names, typed, gone) {
    const t = key(typed), w = t.split(" ").filter(Boolean), nm = V.proper(typed);
    if (!t || names.includes(nm)) return t && nm !== typed ? { same: nm } : null;
    const turned = key(V.name(typed, "n")), same = names.find((n) => key(n) === t || key(n) === turned);
    if (same) return { same };
    const out = (gone || []).find((n) => key(n) === t || key(n) === turned);
    if (out) return { gone: out };
    const begin = t.length > 2 ? names.filter((n) => { const q = key(n).split(" "); return w.length <= q.length && w.every((x, i) => q[i].startsWith(x.replace(/\.$/, ""))); }) : [];
    const l = begin.length ? begin.slice(0, 3) : near(names, typed, true).slice(0, 2);
    return l.length ? { near: l } : w.length > 1 ? { none: true } : null;
  }
  const flat = (l) => l.flatMap((g) => (g.items || []).map((x) => x.v));
  // перевірка поля форми: працівника шукаємо серед працівників, учня — у списку учнів, якщо він є. Нової людини (fresh) у списках ще немає, це не помилка
  function checkField(X, x, v) {
    const staff = x.t !== "pupil" && X.C.staff.length ? flat(people(X, x.former)) : [], kids = x.t !== "person" ? X.J.pupils.map((p) => p.name) : [];
    if (x.fresh || !["person", "pupil", "any"].includes(x.t) || !(staff.length + kids.length)) return null;
    const c = check([...kids, ...staff], v, x.t === "person" ? staffLists(X).left.map((p) => p.v) : []);
    return c && c.none && x.t !== "person" ? null : c;
  }

  return { HELPERS, subjectPost, subjectNames, taught, covered, people, short, posts, duty, pupils, pastKids, any, corr, cases, refs, used, field, has, list, near, check, checkField, flat };
});
