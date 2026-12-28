/*
 * Відмінювання для наказів і довідок: імена («Лісовий Іван Петрович» → «Лісовому Івану Петровичу») і посади («практичний психолог» → «практичного психолога»).
 * Відмінки: r — родовий, d — давальний, z — знахідний, o — орудний (n — називний, без змін). Рід — за по батькові, а як його немає — за іменем.
 * Правила — за чинним правописом. Прізвища, які відмінюють по-різному, секретар виправляє сам: сторінка запам'ятовує форму (fix).
 * Працює в браузері й у Node (для тестів).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Vidminky = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const CASES = ["r", "d", "z", "o"];
  const VOWELS = "аеєиіїоуюя", HUSH = "жчшщ", UP = "А-ЯІЇЄҐ", LOW = "а-яіїєґ";
  const low = (s) => String(s).toLocaleLowerCase("uk-UA"), up = (s) => String(s).toLocaleUpperCase("uk-UA");
  const cap = (s) => up(s.charAt(0)) + s.slice(1);
  const has = (list, w) => list.includes(low(w));
  const set = (r, d, z, o) => ({ r, d, z, o });
  const same = (w) => set(w, w, w, w);

  // ---------- іменники ----------
  // -а, -я: Ганна, Марія, Ольга, Микола, Сорока
  function onA(w) {
    const b = w.slice(0, -1), p = low(b.slice(-1));
    if (low(w.slice(-1)) === "я") return VOWELS.includes(p) || "й'’ʼ".includes(p) ? set(b + "ї", b + "ї", b + "ю", b + "єю") : set(b + "і", b + "і", b + "ю", b + "ею");
    if (HUSH.includes(p)) return set(b + "і", b + "і", b + "у", b + "ею");
    const soft = { г: "з", к: "ц", х: "с", ґ: "дз" }[p];
    return set(b + "и", (soft ? b.slice(0, -1) + soft : b) + "і", b + "у", b + "ою");
  }
  // чоловічий рід на приголосний, -й, -ь, -о; b — основа непрямих відмінків (Кравець → Кравц, soft — м'яка група)
  function onCons(w, o) {
    o = o || {};
    const end = low(w.slice(-1));
    if (end === "о") { const b = w.slice(0, -1); return low(b.slice(-1)) === "ь" ? set(b.slice(0, -1) + "я", b.slice(0, -1) + "ю", b.slice(0, -1) + "я", b + "ом") : set(b + "а", b + "у", b + "а", b + "ом"); }
    const b = o.stem || (end === "й" || end === "ь" ? w.slice(0, -1) : w);
    if (end === "й") return set(b + "я", b + "ю", b + "я", b + "єм");
    if (end === "ь" || o.soft) return set(b + "я", b + "ю", b + "я", b + "ем");
    if (HUSH.includes(low(b.slice(-1))) || (/яр$/i.test(b) && !/столяр$/i.test(b))) return set(b + "а", b + "у", b + "а", b + "ем"); // мішана група: Лукашем, Малярем
    return set(b + "а", b + "у", b + "а", b + (o.im ? "им" : "ом"));
  }
  // прикметники: Чорний, Городній, практичний / Чорна, Городня, медична
  function adjM(w) {
    const b = w.slice(0, -2);
    return low(w.slice(-2)) === "ій" ? set(b + "ього", b + "ьому", b + "ього", b + "ім") : set(b + "ого", b + "ому", b + "ого", b + "им");
  }
  function adjF(w) {
    const b = w.slice(0, -1);
    return low(w.slice(-1)) === "я" ? set(b + "ьої", b + "ій", b + "ю", b + "ьою") : set(b + "ої", b + "ій", b + "у", b + "ою");
  }

  // ---------- імена й по батькові ----------
  const FIRST_STEM = { антін: "Антон", прокіп: "Прокоп", тиміш: "Тимош", яків: "Яков", федір: "Федор", сидір: "Сидор", нестір: "Нестор", ничипір: "Ничипор", никифір: "Никифор" };
  const FIRST_SOFT = ["ігор", "лазар"];
  const MEN_A = ["микола", "ілля", "лука", "сава", "хома", "кузьма", "фома", "микита", "нікіта", "данила", "гаврила", "мина", "йона", "саша", "женя", "мустафа", "муса", "алі"];
  const WOMEN_CONS = ["любов", "нінель", "адель", "рахіль", "ізабель", "юдіф", "рут", "естер", "ніколь", "жасмін", "едіт", "елізабет", "ассоль", "ірен", "катрін", "марлен", "аніель"];
  function first(w, g) {
    const l = low(w), end = l.slice(-1);
    if (end === "а" || end === "я") return onA(w);
    if (g === "f") {
      if (l === "любов") return set(w + "і", w + "і", w, w + "'ю");
      if (end === "ь") { const b = w.slice(0, -1); return set(b + "і", b + "і", w, b + b.slice(-1) + "ю"); }
      return same(w);
    }
    if ("еиіїуює".includes(end)) return same(w);
    const st = FIRST_STEM[l];
    return onCons(w, { stem: st && (w === up(w) ? up(st) : st), soft: FIRST_SOFT.includes(l) });
  }
  const patronymic = (w) => (/а$/i.test(w) ? onA(w) : /ч$/i.test(w) ? onCons(w) : same(w));

  // ---------- прізвища ----------
  // -ар із м'якими закінченнями (Бондаря); решта на -ар — тверді (Молнара, Гончара)
  const SOFT_AR = ["бондар", "боднар", "кобзар", "лікар", "писар", "пекар", "токар", "слюсар", "пушкар", "косар", "вівчар", "рибар", "золотар", "ключар", "бочкар", "винар", "крамар", "римар", "лимар", "шинкар", "чинбар", "бровар", "секретар", "аптекар", "лазар", "кухар", "друкар", "бібліотекар", "байдар", "ткачар", "штукар", "вугляр", "бунчужар", "паламар", "титар", "свинар", "ковальчар", "грабар", "миснар"];
  // чергування в основі, якого не видно з закінчення
  const LAST_STEM = {
    швець: "Шевц", заєць: "Зайц", орел: "Орл", козел: "Козл", осел: "Осл", сокіл: "Сокол", явір: "Явор", кіт: "Кот", віл: "Вол", кінь: "Кон", гребінь: "Гребен", камінь: "Камен", корінь: "Корен", ячмінь: "Ячмен",
    чобіт: "Чобот", ніс: "Нос", півень: "Півн", бубень: "Бубн", перстень: "Персн", хміль: "Хмел", соловей: "Солов'", воробей: "Вороб'", свекор: "Свекр", вітер: "Вітр", лев: "Лев", сон: "Сон", пес: "Пс", біб: "Боб", дід: "Дід", мороз: "Мороз",
  };
  const KEEP_OK = ["поток", "пророк", "урок", "сорок", "восток", "знаток", "росток", "оброк", "порок", "зарок"]; // -ок не випадає
  const FIXED = ["сабо", "балло", "гюго", "живаго", "дурново"];                  // не відмінюють ні чоловіки, ні жінки
  const cons = (c) => c && !VOWELS.includes(c) && !"ьй'’ʼ".includes(c);
  function lastStem(w) {
    const l = low(w), n = (l.match(new RegExp(`[${VOWELS}]`, "g")) || []).length;
    if (LAST_STEM[l]) return LAST_STEM[l];
    if (/[аеиіоуя]єць$/.test(l)) return w.slice(0, -3) + "йц";                   // Коломієць → Коломійця
    if (/ець$/.test(l) && n > 1) {
      const p = l.slice(-4, -3), q = l.slice(-5, -4);
      if (cons(q) && "рлмнвй".includes(p) && !"рлмнвй".includes(q)) return w.slice(0, -1); // Мудрець → Мудреця
      return w.slice(0, -3) + (p === "л" ? "ь" : "") + "ц";                      // Бабинець → Бабинця, Стрілець → Стрільця
    }
    if (/[^аеєиіїоуюя]ок$/.test(l) && n > 1 && !KEEP_OK.includes(l) && !/[рл]ок$/.test(l)) return w.slice(0, -2) + "к"; // Гайдучок → Гайдучка
    return "";
  }
  function lastM(w) {
    const l = low(w), end = l.slice(-1);
    if (FIXED.includes(l) || /(их|ых)$/.test(l) || "еєиіїую".includes(end) || /ово$|аго$/.test(l)) return same(w);
    if (/ий$/.test(l) || /[цс]ькой$|[тн]ой$/.test(l) || (/ній$/.test(l) && !/^(корній|онопрій)$/.test(l)) || l === "третій") return adjM(w);
    if (end === "а" || end === "я") return onA(w);
    if (end === "о") return onCons(w);
    if (/[оеє]в$|[иії]н$|[ії]в$/.test(l) && l.length > 3) {
      const own = ["мартин", "северин", "августин", "валентин", "константин", "костянтин", "мартін", "грін", "лев", "олін", "русин", "волошин", "угрин", "сербин", "литвин", "турчин", "грузин", "мадярин", "керечанин"]; // імена й назви людей: Мартином, Русином
      return onCons(w, { im: !own.includes(l) });
    }
    const st = lastStem(w);
    return onCons(w, { stem: st && (w === up(w) ? up(st) : st), soft: SOFT_AR.includes(l) || /[еє]ць$/.test(l) });
  }
  // жіночі прізвища: прикметникові відмінюють як прикметник, решту на -а, -я — як іменник, на приголосний і -о — не відмінюють
  const ADJ_NOT = ["барна", "серна", "весна", "десна", "сосна", "війна", "казна", "луна", "сова", "корова", "підкова", "дуброва", "діброва", "голова", "полова", "основа", "мова", "обнова", "жорна", "корчма", "верба", "вишня", "пісня", "кухня", "корчня", "сотня"];
  const ADJ_YES = ["біла", "руда", "суха", "глуха", "товста", "тиха", "лиса", "лиха", "дика", "швидка", "солодка", "гладка", "добра", "мала", "велика", "крива", "сива", "жива", "нова", "стара", "проста", "густа", "чиста", "німа", "сліпа", "хрома", "тверда", "молода", "мокра", "гостра", "бистра", "хитра", "довга", "строга", "убога", "легка", "різка", "зелена", "червона", "солона", "студена", "шалена", "вчена", "печена", "смаглява", "городня", "верхня", "середня", "нижня", "синя", "остання", "крайня", "третя", "лісна", "польова"];
  function lastF(w) {
    const l = low(w), end = l.slice(-1);
    if (end !== "а" && end !== "я") return same(w);
    if (FIXED.includes(l)) return same(w);
    if (!ADJ_NOT.includes(l) && (ADJ_YES.includes(l) || /[сцз]ька$/.test(l) || /[оеє]ва$/.test(l) || /[ії]на$/.test(l) || /ишина$/.test(l) || /[ґбвгджзклмпрстфхцчшщь]на$/.test(l) || /[уюаяи]та$/.test(l) || /ява$/.test(l) || /[уа]ча$/.test(l) && l.length > 6)) return adjF(w);
    return onA(w);
  }

  // ---------- повне ім'я ----------
  const PATR_M = /(ович|йович|[лкмв]ич|огли)$/i, PATR_F = /(івна|ївна|овна|евна|[кмл]інічна|ична|кизи)$/i;
  const isPatr = (w) => PATR_F.test(w || "") || (PATR_M.test(w || "") && /(ович|йович|огли)$/i.test(w)) || /^(ілліч|лукич|кузьмич|хомич|савич|фомич|микитич|яковлевич)$/i.test(w || "");
  // «ІВАНЕНКО ІВАН» → «Іваненко Іван»; зайві пробіли й різні апострофи — до одного вигляду
  const proper = (s) => String(s || "").replace(/[’ʼ`´]/g, "'").replace(/\s+/g, " ").trim().split(" ").map((w) => (w.length > 1 && w === up(w) && w !== low(w) && !/\./.test(w) ? w.split("-").map((x) => cap(low(x))).join("-") : w)).join(" ");
  // «Прізвище Ім'я По батькові»; «Ім'я По батькові Прізвище» впізнаємо за по батькові посередині
  function parse(full) {
    const w = proper(full).split(" ").filter(Boolean);
    if (w.length === 3 && isPatr(w[1]) && !isPatr(w[2])) return { last: w[2], first: w[0], patr: w[1] };
    return { last: w[0] || "", first: w[1] || "", patr: w.slice(2).join(" ") };
  }
  const join = (p) => [p.last, p.first, p.patr].filter(Boolean).join(" ");
  function gender(full, fix) {
    const f = fix && fix[proper(full)];
    if (f && f.g) return f.g;
    const p = parse(full), pt = p.patr, fn = low(p.first);
    if (pt && (PATR_F.test(pt) || /а$/i.test(pt))) return "f";
    if (pt && (PATR_M.test(pt) || /ч$/i.test(pt))) return "m";
    if (fn && !/^.\.$/.test(fn)) {
      if (MEN_A.includes(fn)) return "m";
      if (WOMEN_CONS.includes(fn) || /[ая]$/.test(fn)) return "f";
      if (/[бвгґджзйклмнпрстфхцчшщьо]$/.test(fn)) return "m";
    }
    const l = low(p.last);
    return /([сцз]ька|ова|ева|єва|іна|їна)$/.test(l) ? "f" : /(ий|ів|їв|ов|ев|єв|ін|їн)$/.test(l) ? "m" : "";
  }
  const byParts = (w, fn) => { const f = w.split("-").map((x) => (x ? fn(x) : same(x))); return CASES.reduce((o, c) => { o[c] = f.map((x) => x[c]).join("-"); return o; }, {}); };
  // усі відмінки імені: { last, first, patr } у кожному; жіночий рід — коли його не вдалося визначити, чоловічий
  function forms(full, fix) {
    const p = parse(full), g = gender(full, fix) || "m", own = fix && fix[proper(full)];
    const L = byParts(p.last, g === "f" ? lastF : lastM), F = byParts(p.first, (w) => first(w, g)), P = p.patr ? byParts(p.patr, patronymic) : same("");
    const out = { n: p };
    for (const c of CASES) out[c] = own && own[c] ? parse(own[c]) : { last: L[c], first: F[c], patr: P[c] };
    return out;
  }
  // name — повністю, caps — «ЛІСОВОГО Івана Петровича», short — «Лісового І. П.»
  const name = (full, c, fix) => join(forms(full, fix)[c || "n"]);
  const caps = (full, c, fix) => { const p = forms(full, fix)[c || "n"]; return join({ last: up(p.last), first: p.first, patr: p.patr }); };
  function short(full, c, fix) {
    const f = forms(full, fix), p = f[c || "n"], i = (w) => (w ? (/^.\./.test(w) ? w : w.charAt(0) + ".") : "");
    return [p.last, i(f.n.first), i(f.n.patr)].filter(Boolean).join(" ");
  }
  // для підпису: «Іван ЛІСОВИЙ»
  const sign = (full) => { const p = parse(full); return p.first ? `${p.first} ${up(p.last)}` : up(p.last) === p.last ? p.last : String(full || "").trim(); };

  // ---------- посади й назви ----------
  // кілька посад через кому; кома в назві предмета («Здоров'я, безпека та добробут») їх не ділить
  const COMMA = /,(?![^«]*»)/;
  const POST_ADJ_NOUN = /(ом|ем|єм|ою|ею|єю|ів|їв|их|іх|ах|ях|им|ими|у|ю|и|і|ї)$/;  // слово вже в непрямому відмінку — додаток, його не чіпаємо
  function postNoun(w, fem) {
    const l = low(w);
    if (l === "шеф") return same(w);                                             // шеф-кухар → шеф-кухаря
    if (/[ая]$/.test(l) && !/(ння|ття)$/.test(l)) return onA(w);
    if (fem) return same(w);
    if (l === "ліцей" || l === "заклад" || l === "гуртожиток") return l === "ліцей" ? set(w.slice(0, -1) + "ю", w.slice(0, -1) + "ю", w, w.slice(0, -1) + "єм") : same(w);
    if (/ий$/.test(l)) return adjM(w);
    if (/[бвгджзклмнпрстфхцчшщйьо]$/.test(l)) return onCons(w, { stem: lastStem(w), soft: SOFT_AR.includes(l) || /[еє]ць$/.test(l) });
    return same(w);
  }
  function postOne(t, c) {
    const m = /^(\s*)(.*)$/.exec(t), words = m[2].split(" ");
    if (!words[0] || /\./.test(words[0])) return t;                              // «в. о. директора» не відмінюємо
    const out = words.slice(), put = (i, fn) => { out[i] = byParts(words[i], fn)[c]; };
    if (/[иі]й$/i.test(words[0]) && !/^(водій|крутій)$/i.test(words[0])) {       // практичний психолог, головний бухгалтер
      let i = 0;
      for (; i < words.length && /(ий|ній)$/i.test(words[i]); i++) put(i, adjM);
      if (i < words.length && !POST_ADJ_NOUN.test(low(words[i])) && /[бвгґджзйклмнпрстфхцчшщьо]$/i.test(words[i])) put(i, postNoun);
    } else if (/а$/i.test(words[0]) && words[1] && /а$/i.test(words[1])) {       // медична сестра, сестра медична
      const a = /(на|ька)$/i.test(words[0]);
      put(0, a ? adjF : postNoun);
      let i = 1;
      if (a) for (; i < words.length - 1 && /(на|ька)$/i.test(words[i]) && /а$/i.test(words[i + 1]); i++) put(i, adjF);
      put(i, a ? postNoun : /(на|ька)$/i.test(words[1]) ? adjF : same);
    } else put(0, postNoun);
    // уточнення в дужках: машиніст (кочегар) котельні → машиніста (кочегара) котельні
    for (let i = 1; i < words.length; i++) { const p = /^\(([а-яіїєґ'-]*[бвгґджзйклмнпрстфхцчшщь])\)$/.exec(words[i]); if (p) out[i] = `(${byParts(p[1], postNoun)[c]})`; }
    return m[1] + out.join(" ");
  }
  // посада або кілька через кому: «Асистент вчителя, вчитель біології» → «асистенту вчителя, вчителю біології»
  const lowFirst = (s) => { const w = String(s || "").trim(); return new RegExp(`^[${UP}][${LOW}'-]`).test(w) ? low(w.charAt(0)) + w.slice(1) : w; };
  function post(text, c, fix) {
    const t = lowFirst(text), own = fix && fix["посада: " + t];
    if (!c || c === "n") return t;
    if (own && own[c]) return own[c];
    return t.split(COMMA).map((x) => postOne(x, c)).join(",");
  }

  return { CASES, COMMA, parse, proper, gender, forms, name, caps, short, sign, post, lowFirst, cap, isPatr };
});
