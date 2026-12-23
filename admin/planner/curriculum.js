/* Звірка навчального плану з типовими освітніми програмами й Державним стандартом.
 * Години кожного класу (вкладка «Навантаження») групуються за освітніми галузями й порівнюються з офіційними таблицями.
 * Таблиці взято з офіційних текстів на zakon.rada.gov.ua (джерела — у SOURCES); редакції змінюються, тож у звірці
 * завжди вказано, з якою редакцією порівнюємо.
 * Працює в браузері (window.Curriculum) і в Node (require) — для тестів.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Curriculum = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const SOURCES = {
    std14: { title: "Державний стандарт початкової освіти, додаток 12 «Базовий навчальний план» (постанова КМУ від 21.02.2018 № 87, ред. постанови від 06.08.2026 № 1000)", url: "https://zakon.rada.gov.ua/laws/show/87-2018-%D0%BF" },
    top59: { title: "Типова освітня програма для 5–9 класів, додатки 1 і 3 (наказ МОН від 19.02.2021 № 235 у редакції наказу від 09.08.2024 № 1120)", url: "https://zakon.rada.gov.ua/laws/show/v1120729-24" },
    san: { title: "Санітарний регламент для закладів загальної середньої освіти, додаток 8 (наказ МОЗ від 25.09.2020 № 2205)", url: "https://zakon.rada.gov.ua/laws/show/z1111-20" },
    law: { title: "Закон «Про повну загальну середню освіту», ст. 11 (години української мови — не менше, ніж у типовому плані); Закон «Про фізичну культуру і спорт», ст. 26 (фізкультура — не менше трьох разів на тиждень)", url: "https://zakon.rada.gov.ua/laws/show/463-20" },
  };
  // що змінилося після редакції, з якою звіряємо (не перевірено за текстом наказу — лише попередження)
  const NOTES = {
    top59: "У 2026 р. МОН затвердило нову редакцію типової програми для 5–9 класів (наказ № 1430; за повідомленнями — фізкультура 3–5 год, ширші межі для деяких галузей у 8–9 класах). Її таблиць тут ще немає: якщо галузь «понад максимум», звірте з новою редакцією.",
    top1011: "Таблиць типової програми для 10–11 класів тут немає: перевіряються лише граничне навантаження (санітарний регламент), фізкультура й «Захист України».",
  };

  // ---------- освітні галузі ----------
  const AREAS = {
    primary: [
      { k: "ukr", name: "Українська мова і література", re: /українськ|читання|навчання грамоти/i },
      { k: "for", name: "Іншомовна освіта", re: /іноземн|англійськ|німецьк|французьк|польськ|угорськ|словацьк|румунськ|іспанськ/i },
      { k: "math", name: "Математична", re: /математик/i },
      { k: "info", name: "Інформатична", re: /інформатик/i },
      { k: "integ", name: "Природнича, соціальна і здоров'язбережувальна, громадянська та історична, технологічна", re: /я досліджую світ|природ|дизайн|технолог|трудов|здоров|громадян|істор/i },
      { k: "art", name: "Мистецька", re: /мистецтв|музичн|образотвор|хореограф/i },
      { k: "pe", name: "Фізкультурна", re: /фізична культура|фізкультур/i },
    ],
    basic: [
      { k: "ml", name: "Мовно-літературна", re: /українська мова|українська література|зарубіжна література|література|іноземн|англійськ|німецьк|французьк|польськ|угорськ|словацьк|румунськ|іспанськ|мова/i },
      { k: "math", name: "Математична", re: /математик|алгебр|геометр/i },
      { k: "nat", name: "Природнича", re: /природ|біолог|географ|^фізика|хімі|астроном|довкілля/i },
      { k: "soc", name: "Соціальна і здоров'язбережувальна", re: /здоров|фінансов|підприємниц|безпек/i },
      { k: "hist", name: "Громадянська та історична", re: /істор|громадянськ|правознав|суспільств/i },
      { k: "info", name: "Інформатична", re: /інформатик/i },
      { k: "tech", name: "Технологічна", re: /технолог|трудов|креслен/i },
      { k: "art", name: "Мистецька", re: /мистецтв|музичн|образотвор|театр/i },
      { k: "pe", name: "Фізична культура", re: /фізична культура|фізкультур/i },
    ],
  };
  // вибіркові компоненти 5–9: години з резерву «для перерозподілу», до максимуму галузі не зараховуються
  const ELECTIVE = /іноземна мова\s*(ii|2)\b|друга іноземна|христ|етик|stem|робототех|драматург|за вибором|факультатив/i;

  // ---------- таблиці (години на тиждень) ----------
  // 1–4: інваріантний складник (мінімум галузі), варіативний — 1 год; ліміт — без фізкультури
  const T14 = {
    1: { ukr: 7, for: 2, math: 4, integ: 4, art: 2, pe: 3, var: 1, limit: 20, budget: 23 },
    2: { ukr: 7, for: 3, math: 4, integ: 5, art: 2, pe: 3, var: 1, limit: 22, budget: 25 },
    3: { ukr: 7, for: 3, math: 5, integ: 4, info: 1, art: 2, pe: 3, var: 1, limit: 23, budget: 26 },
    4: { ukr: 7, for: 3, math: 5, integ: 4, info: 1, art: 2, pe: 3, var: 1, limit: 23, budget: 26 },
  };
  // 5–9: діапазон годин галузі (мін–макс), години для перерозподілу, бюджет і ліміт без фізкультури
  const T59 = {
    5: { ml: [10, 13], math: [4, 6], nat: [1.5, 3], soc: [1, 3], hist: [1, 2], tech: [1, 3], info: [1, 2], art: [1, 3], pe: [3, 3], redis: 7.5, budget: 31, limit: 28, ukrLang: 4 },
    6: { ml: [10, 13], math: [4, 6], nat: [2, 5], soc: [1, 3], hist: [1.5, 3], tech: [1, 3], info: [1, 2], art: [1, 3], pe: [3, 3], redis: 9.5, budget: 34, limit: 31, ukrLang: 4 },
    7: { ml: [9, 12], math: [4, 6], nat: [7, 9], soc: [1, 3], hist: [1.5, 3], tech: [1, 2], info: [1, 2], art: [1, 3], pe: [3, 3], redis: 6.5, budget: 35, limit: 32, ukrLang: 3 },
    8: { ml: [8, 12], math: [4, 7], nat: [8, 10], soc: [1, 3], hist: [2, 3], tech: [1, 2], info: [1.5, 3], art: [1, 2], pe: [3, 3], redis: 6.5, budget: 36, limit: 33, ukrLang: 3 },
    9: { ml: [8, 12], math: [4, 7], nat: [8, 11], soc: [1, 3], hist: [2, 3], tech: [1, 2], info: [1.5, 3], art: [1, 2], pe: [3, 3], redis: 6.5, budget: 36, limit: 33, ukrLang: 3 },
  };
  // 10–11: граничне навантаження без фізкультури (санітарний регламент, 5-денний тиждень)
  const T1011 = { 10: { limit: 33 }, 11: { limit: 33 }, 12: { limit: 33 } };

  const str = (x) => (x == null ? "" : String(x)).trim();
  const r1 = (x) => Math.round(x * 100) / 100;
  const fmt = (x) => String(r1(x)).replace(".", ",");
  const gradeOf = (name) => { const m = /^\s*(\d{1,2})/.exec(str(name)); return m ? +m[1] : 0; };
  const levelOf = (g) => (g >= 1 && g <= 4 ? "primary" : g >= 5 && g <= 9 ? "basic" : g >= 10 ? "senior" : "");

  // години предметів класу за навантаженням планувальника: урок за групами — один раз;
  // блок (групи одночасно вчать різні предмети) — години блоку порівну між його предметами
  function classHours(p, classId) {
    const subj = new Map((p.subjects || []).map((s) => [s.id, s.name]));
    const rows = (p.load || []).filter((l) => (l.classes || []).includes(classId) && l.subject && Number(l.hours) > 0);
    const blocks = new Map();
    for (const l of rows) if (str(l.block)) { const k = (l.classes || []).slice().sort().join("+") + "|" + str(l.block).toLowerCase(); blocks.set(k, (blocks.get(k) || 0) + 1); }
    const out = new Map();
    for (const l of rows) {
      const name = subj.get(l.subject) || "";
      if (!name || /^—/.test(name)) continue;
      const k = str(l.block) ? (l.classes || []).slice().sort().join("+") + "|" + str(l.block).toLowerCase() : "";
      const h = Number(l.hours) / (k ? blocks.get(k) : 1);
      out.set(name, r1((out.get(name) || 0) + h));
    }
    return out;
  }
  // до якої галузі належить предмет
  function areaOf(level, name) {
    const list = AREAS[level === "primary" ? "primary" : "basic"];
    for (const a of list) if (a.re.test(name)) return a.k;
    return "";
  }

  // ---------- звірка одного класу ----------
  // → { cls, grade, level, rows: [{ k, name, have, min, max, subjects: [[назва, год]] }], total, noPe, issues: [{ level, text, src }] }
  function checkClass(p, c) {
    const g = gradeOf(c.name), level = levelOf(g), H = classHours(p, c.id);
    const total = r1([...H.values()].reduce((a, b) => a + b, 0));
    const pe = r1([...H.entries()].filter(([n]) => /фізична культура|фізкультур/i.test(n)).reduce((a, [, h]) => a + h, 0));
    const res = { cls: c.name, id: c.id, grade: g, level, rows: [], total, pe, noPe: r1(total - pe), issues: [], hours: H };
    const issue = (lvl, text, src) => res.issues.push({ level: lvl, text: `${c.name}: ${text}`, src });
    if (!level || !H.size) return res;

    if (level === "primary") {
      const t = T14[g];
      const sums = {}, subjects = {}, other = [];
      for (const [n, h] of H) {
        let k = areaOf("primary", n);
        if (k === "info" && g <= 2) k = "integ"; // в 1–2 класах інформатична — у спільному рядку стандарту
        if (!k) { other.push([n, h]); continue; }
        sums[k] = r1((sums[k] || 0) + h); (subjects[k] = subjects[k] || []).push([n, h]);
      }
      for (const a of AREAS.primary) {
        if (a.k === "info" && g <= 2) continue;
        const min = t[a.k] || 0;
        res.rows.push({ k: a.k, name: a.k === "integ" ? a.name + " (у 1–2 класах — і інформатична)" : a.name, have: sums[a.k] || 0, min, max: null, subjects: subjects[a.k] || [] });
        if ((sums[a.k] || 0) < min) issue("error", `${a.k === "ukr" ? "українська мова і література" : a.k === "for" ? "іншомовна освіта" : a.name.toLowerCase()} — ${fmt(sums[a.k] || 0)} год, а в базовому навчальному плані ${fmt(min)} (інваріантний складник зменшувати не можна).`, "std14");
      }
      if (other.length) res.rows.push({ k: "var", name: "Інші предмети (варіативний складник)", have: r1(other.reduce((a, x) => a + x[1], 0)), min: null, max: t.var, subjects: other });
      if (res.noPe > t.limit) issue("error", `${fmt(res.noPe)} год на тиждень без фізкультури — більше за граничні ${t.limit}.`, "std14");
      if (total > t.budget) issue("warn", `разом ${fmt(total)} год — більше, ніж фінансується з бюджету (${t.budget}).`, "std14");
      res.limit = t.limit; res.budget = t.budget;
      return res;
    }

    if (level === "basic") {
      const t = T59[g];
      const sums = {}, subjects = {}, elect = [], other = [];
      for (const [n, h] of H) {
        if (ELECTIVE.test(n)) { elect.push([n, h]); continue; }
        const k = areaOf("basic", n);
        if (!k) { other.push([n, h]); continue; }
        sums[k] = r1((sums[k] || 0) + h); (subjects[k] = subjects[k] || []).push([n, h]);
      }
      for (const a of AREAS.basic) {
        const [min, max] = t[a.k];
        const have = sums[a.k] || 0;
        res.rows.push({ k: a.k, name: a.name, have, min, max, subjects: subjects[a.k] || [] });
        if (a.k === "pe") {
          if (have < 3) issue("error", `фізкультура — ${fmt(have)} год, а має бути не менше 3 на тиждень.`, "law");
          else if (have > 3) issue("info", `фізкультура — ${fmt(have)} год (у редакції 2024 р. — 3; нова редакція 2026 р. дозволяє 3–5).`, "top59");
          continue;
        }
        if (have < min) issue("error", `${a.name.toLowerCase()} галузь — ${fmt(have)} год, менше за мінімум ${fmt(min)}.`, "top59");
        else if (have > max) issue("warn", `${a.name.toLowerCase()} галузь — ${fmt(have)} год, понад максимум ${fmt(max)} (без вибіркових курсів).`, "top59");
      }
      if (elect.length || other.length) res.rows.push({ k: "elect", name: "Вибіркові (друга іноземна, курси за вибором)", have: r1([...elect, ...other].reduce((a, x) => a + x[1], 0)), min: null, max: null, subjects: [...elect, ...other] });
      // обов'язкові компоненти
      const ukrLang = r1([...H.entries()].filter(([n]) => /^українська мова/i.test(n)).reduce((a, [, h]) => a + h, 0));
      if (ukrLang < t.ukrLang) issue("error", `українська мова — ${fmt(ukrLang)} год, а в типовому навчальному плані ${t.ukrLang}; менше не можна.`, "law");
      if (g >= 8 && ![...H.keys()].some((n) => /фінансов|підприємниц/i.test(n))) issue("warn", "немає курсу «Підприємництво і фінансова грамотність» (обов'язковий у 8–9 класах).", "top59");
      if (g === 9 && ![...H.keys()].some((n) => /правознав/i.test(n))) issue("warn", "немає правознавства (обов'язкове в 9 класі).", "top59");
      if (other.length) issue("info", `не вдалося визначити галузь: ${other.map((x) => x[0]).join(", ")} — пораховано як вибіркові.`, "top59");
      if (res.noPe > t.limit) issue("error", `${fmt(res.noPe)} год на тиждень без фізкультури — більше за граничні ${t.limit}.`, "san");
      if (total > t.budget) issue("warn", `разом ${fmt(total)} год — більше, ніж фінансується з бюджету (${t.budget}).`, "top59");
      res.limit = t.limit; res.budget = t.budget; res.redis = t.redis;
      return res;
    }

    // 10–11 (12)
    const t = T1011[g] || T1011[11];
    res.limit = t.limit;
    if (pe < 3) issue("error", `фізкультура — ${fmt(pe)} год, а має бути не менше 3 на тиждень.`, "law");
    if (res.noPe > t.limit) issue("error", `${fmt(res.noPe)} год на тиждень без фізкультури — більше за граничні ${t.limit}.`, "san");
    if (g <= 11 && ![...H.keys()].some((n) => /захист україни/i.test(n))) issue("warn", "немає предмета «Захист України» — у 10–11 класах він обов'язковий (з 2025/2026 н. р. — 2 год на тиждень).", "senior");
    return res;
  }

  // ---------- звірка всіх класів ----------
  function check(p) {
    const classes = (p.classes || []).slice().sort((a, b) => gradeOf(a.name) - gradeOf(b.name) || str(a.name).localeCompare(str(b.name), "uk"));
    const list = classes.map((c) => checkClass(p, c)).filter((r) => r.level);
    const issues = list.flatMap((r) => r.issues);
    const rank = { error: 0, warn: 1, info: 2 };
    issues.sort((a, b) => rank[a.level] - rank[b.level]);
    return { classes: list, issues, sources: SOURCES, notes: NOTES };
  }

  // навчальний рік за датою: з липня — новий («2026/2027» → 2026)
  const schoolYear = (d) => { d = d || new Date(); return d.getMonth() >= 6 ? d.getFullYear() : d.getFullYear() - 1; };

  return { SOURCES, NOTES, AREAS, ELECTIVE, T14, T59, T1011, gradeOf, levelOf, classHours, areaOf, checkClass, check, schoolYear, fmt };
});
