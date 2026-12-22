// Заголовок допису з Facebook — його перше речення. Речення ніколи не розривається між заголовком і текстом:
//   • перший рядок до 110 знаків стає заголовком повністю;
//   • якщо рядок довший, заголовок — перше речення (до 200 знаків), а решта рядка починає текст;
//   • якщо довше й саме речення, заголовок — його початок із «…», а в тексті воно лишається цілим.
// Одна функція для скриптів (news.mjs) і для сайту: у src/page.html її вставляє scripts/build.py,
// тому вона написана без нового синтаксису, для старих браузерів.
export function headline(line) {
  var s = String(line || "").trim(), i, j, c, cut;
  if (s.length <= 110) return { title: s, rest: "" };
  function done(t, r) { return { title: t.trim().replace(/([^\s.!?…])\s*\.$/, "$1"), rest: r.trim() }; }
  // незакриті лапки чи дужка
  function open(t) { return t.split("«").length > t.split("»").length || t.split("(").length > t.split(")").length || t.split(/["„“”]/).length % 2 === 0; }
  // крапка скорочення: «с.», «ім.», «О.», «25.»; а «у 2026 р. Учні…» — кінець речення
  function abbr(t) {
    var w = /[^\s(«"„“.,\/-]*$/.exec(t)[0];
    return !/\d\s*(рр?|грн|год|хв|к?м|кг)$/.test(t) &&
      (/^(\d{1,3}|[A-Za-zА-Яа-яІіЇїЄєҐґ]|[БВГҐДЖЗЙКЛМНПРСТФХЦЧШЩбвгґджзйклмнпрстфхцчшщ][бвгґджзйклмнпрстфхцчшщ]{1,3})$/.test(w) ||
        /^(ім|вул|обл|тел|див|проф|акад|просп|пров|бульв|буд|каб|стор|напр|муз|худ|кер|дир|заст)$/i.test(w));
  }
  for (i = 25; i < s.length && i < 200; i++) {
    if (".!?…".indexOf(s.charAt(i)) < 0) continue;
    // «!!», закривні лапки й емодзі після знака лишаються в цьому ж реченні
    for (j = i + 1; j < s.length; j++) {
      c = s.charAt(j);
      if (/["“”]/.test(c) && open(s.slice(0, j))) continue;
      if (/[\d«„“"(\[•#@*№+—–-]/.test(c) || c.toLowerCase() !== c.toUpperCase()) break;
    }
    c = s.charAt(j);
    if (c) {
      if (/[—–-]/.test(c) || c !== c.toUpperCase()) continue; // речення триває: «Ура! — сказали діти»
      // без пробілу: «8.30», «О.І.», «сайт.ua» — не кінець, а «багато знань.Бажаємо» — кінець
      if (!/[^.!?…»”“")\]]/.test(s.slice(i + 1, j)) && !(/[А-ЯІЇЄҐ]/.test(c) && /[а-яіїєґ»)]/.test(s.charAt(i - 1)))) continue;
      if (s.charAt(i) === "." && abbr(s.slice(0, i))) continue;
      if (open(s.slice(0, j))) continue;
    }
    return done(s.slice(0, j), s.slice(j));
  }
  if (s.length <= 200) return done(s, "");
  // дуже довге речення: до останньої коми чи тире, інакше до цілого слова
  cut = s.slice(0, 111).replace(/\s+\S*$/, "");
  for (i = cut.length - 1; i >= 45; i--) if (/[,;:—–]/.test(cut.charAt(i)) && /\s/.test(s.charAt(i + 1)) && !open(cut.slice(0, i))) { cut = cut.slice(0, i); break; }
  return { title: cut.replace(/[\s.,;:—–-]+$/, "") + "…", rest: s };
}
