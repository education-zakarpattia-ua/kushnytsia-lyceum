// Перевірка журналу замін (admin/zaminy/zaminy.js, docx.js) на справжньому розкладі сайту (schedule.json):
// тижні «варіант 1/2» — так само, як на сайті; уроки відсутніх; хто вільний; автопідбір без накладок;
// спільні уроки й групи; журнал за період (спільний урок — одна година); документи з грифом і підписом
// (друк і Word); файл для сайту без зайвого; злиття змін двох адміністраторів.
// Запуск: node scripts/test-zaminy.mjs
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import assert from "node:assert/strict";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const Z = require(path.join(root, "admin", "zaminy", "zaminy.js"));
const X = require(path.join(root, "admin", "zaminy", "docx.js"));
const json = async (f) => JSON.parse(await readFile(path.join(root, f), "utf8"));
const T = await json("schedule.json"), staff = await json("staff.json"), classesInfo = await json("classes.json");
const ctx = Z.prepare(T, staff, classesInfo);
assert.ok(T.terms && T.terms.length, "у schedule.json є семестри");

// ---------- тижні: той самий алгоритм, що на сайті (код береться прямо зі сторінки сайту) ----------
const page = await readFile(path.join(root, "src", "page.html"), "utf8");
const b = page.indexOf("  // найближчий навчальний тиждень від сьогодні"), a = page.lastIndexOf("  function ymdKyiv(d)", b);
assert.ok(a > 0 && b > a, "у src/page.html знайдено код тижнів");
const site = new Function("data", "TZ", page.slice(a, b) + "\nreturn { variantOf: variantOf, schoolDay: schoolDay };")(T, "Europe/Kyiv");
const from = Z.addDays(T.terms[0].from, -10), to = Z.addDays(T.terms[T.terms.length - 1].to, 10);
let days = 0, schoolDays = 0;
for (let d = from; d <= to; d = Z.addDays(d, 1)) {
  days++;
  assert.equal(Z.isSchoolDay(T, d), site.schoolDay(d), `навчальний день ${d}`);
  assert.equal(Z.variantOf(T, d), site.variantOf(d), `варіант тижня ${d}`);
  if (Z.isSchoolDay(T, d)) schoolDays++;
}
assert.ok(Z.hasVariants(T), "у розкладі ліцею є уроки «через тиждень»");
assert.equal(Z.weekday("2026-12-24"), 4);
assert.equal(Z.nextSchoolDay(T, "2026-12-25", 1), T.terms[1].from, "після першого семестру — початок другого");
console.log(`Тижні й навчальні дні збігаються з сайтом: ${days} днів, навчальних ${schoolDays}`);

// ---------- уроки дня ----------
// урок класу за сайтом: предмет і вчителі тижня v
const sitePick = (l, v) => { if (!l) return null; const p = String(l.s).split(" / "), two = p.length === 2, s = (two ? p[v - 1] : String(l.s)).trim(); return !s || s === "—" ? null : { s, t: (two && v === 2 && l.t2 ? l.t2 : l.t) || [] }; };
for (const d of ["2026-12-23", "2026-12-24", "2027-01-21", "2027-01-28"]) {
  const plan = Z.dayPlan(T, d);
  assert.ok(plan.school);
  for (const c of plan.cls) {
    const src = T.classes.find((x) => x.id === c.id).days[String(plan.wd)] || [];
    src.forEach((l, i) => { const e = sitePick(l, plan.v), g = c.lessons[i]; assert.deepEqual(g && { s: g.s, t: g.t }, e && { s: e.s, t: [].concat(e.t) }, `${d} ${c.name} ${i + 1} урок`); });
  }
}
console.log("Уроки дня (з тижнями й групами) — як на сайті");

// ---------- уроки відсутніх і кандидати ----------
const D = "2027-01-21";
const plan = Z.dayPlan(T, D);
const busyAt = (name, n, J) => (plan.byT.get(name) || []).some((x) => x.n === n && !Z.isAbsent(Z.absentOn(J, D), name, n));
let J = Z.normalize({ absences: [{ id: "a1", t: "Будул Мар'яна Іванівна", from: D, to: "2027-01-22" }, { id: "a2", t: "Калинич Людмила Юріївна", from: D, n1: 3 }] });
let rows = Z.rowsFor(ctx, J, D, plan);
const expected = (plan.byT.get("Будул Мар'яна Іванівна") || []).length + (plan.byT.get("Калинич Людмила Юріївна") || []).filter((x) => x.n >= 3).length;
assert.equal(rows.length, expected, "усі уроки відсутніх (у другої — з 3-го уроку)");
assert.ok(rows.length >= 4);
for (const r of rows) {
  const cs = Z.candidates(ctx, J, r, plan);
  assert.ok(cs.length > 5, `є кого поставити: ${r.n} урок ${r.cn}`);
  for (const c of cs) {
    assert.notEqual(c.t, r.was);
    assert.ok(!Z.isAbsent(Z.absentOn(J, D), c.t, r.n), `${c.t} не відсутній`);
    if (!c.merge) assert.ok(!busyAt(c.t, r.n, J), `${c.t} вільний на ${r.n} уроці`);
  }
  for (let i = 1; i < cs.length; i++) assert.ok(cs[i - 1].score >= cs[i].score, "кандидати від найкращого");
}
// хто веде той самий предмет і вільний без вікна — вище за випадкового вільного
const math = rows.find((r) => r.s === "Математика");
const top = Z.candidates(ctx, J, math, plan)[0];
assert.ok(["same", "fach"].includes(top.q), `на математику першим пропонується той, хто її веде або має фах (${top.t}: ${top.why.map((w) => w.t).join(", ")})`);
console.log(`Відсутні: ${rows.length} уроків; на ${math.n} урок ${math.cn} першим — ${Z.shortName(top.t)} (${top.why.filter((w) => w.ok).map((w) => w.t).join(", ")})`);

// автопідбір: усе розв'язано, накладок немає
const auto = Z.autoAssign(ctx, J, D);
assert.equal(auto.added, rows.length, "автопідбір знайшов заміну на кожен урок");
J = auto.journal;
rows = Z.rowsFor(ctx, J, D, plan);
assert.ok(rows.every((r) => r.item && r.item.t && r.item.auto), "усім урокам призначено");
assert.deepEqual(Z.check(ctx, J, D, plan, rows).filter((x) => x.level === "error"), [], "після автопідбору накладок немає");
const seen = new Set();
for (const r of rows) { const k = r.item.t + "|" + r.n; assert.ok(!seen.has(k), `${r.item.t} не в двох місцях на ${r.n} уроці`); seen.add(k); }
// навмисна накладка: той, хто має свій урок, і двічі на одному уроці
const r0 = rows[0], busyOne = [...plan.byT.keys()].find((n) => busyAt(n, r0.n, J) && n !== r0.was && !(r0.grp || []).includes(n));
const bad = Z.setItem(J, Z.makeItem(r0, { t: busyOne }));
assert.ok(Z.check(ctx, bad, D).some((x) => x.level === "error" && x.text.includes("має свій урок")), "перевірка бачить зайнятого");
console.log(`Автопідбір: ${auto.added} замін без накладок; перевірка ловить зайнятого вчителя`);

// ---------- спільний урок (той самий вчитель у двох класах одночасно) і групи ----------
let joint = null;
outer: for (let d = "2027-01-18"; d <= "2027-01-29"; d = Z.addDays(d, 1)) {
  const p = Z.dayPlan(T, d);
  if (!p.school) continue;
  for (const [name, ls] of p.byT) for (const x of ls) if (ls.some((y) => y !== x && y.n === x.n)) { joint = { d, name, n: x.n, p }; break outer; }
}
assert.ok(joint, "у розкладі є спільні уроки");
let JJ = Z.normalize({ absences: [{ id: "j", t: joint.name, from: joint.d }] });
const jr = Z.rowsFor(ctx, JJ, joint.d, joint.p).filter((r) => r.n === joint.n);
assert.ok(jr.length >= 2 && jr.every((r) => r.joint.length === jr.length - 1), "спільний урок позначено");
const pick1 = Z.candidates(ctx, JJ, jr[0], joint.p)[0].t;
JJ = Z.setItem(JJ, Z.makeItem(jr[0], { t: pick1 }));
const c2 = Z.candidates(ctx, JJ, Z.rowsFor(ctx, JJ, joint.d, joint.p).find((r) => r.key === jr[1].key), joint.p);
assert.equal(c2[0].t, pick1, "на другий клас спільного уроку першим пропонується той самий вчитель");
assert.ok(c2[0].joint);
const autoJ = Z.autoAssign(ctx, Z.normalize({ absences: [{ id: "j", t: joint.name, from: joint.d }] }), joint.d);
const tj = Z.rowsFor(ctx, autoJ.journal, joint.d, joint.p).filter((r) => r.n === joint.n).map((r) => r.item.t);
assert.equal(new Set(tj).size, 1, "автопідбір ставить на спільний урок одну людину");
assert.deepEqual(Z.check(ctx, autoJ.journal, joint.d).filter((x) => x.level === "error"), [], "спільний урок — не накладка");
// групи: відсутня вчителька однієї групи — вчителька іншої групи може об'єднати групи
let grp = null;
for (const [name, ls] of plan.byT) { const x = ls.find((y) => y.grp.length === 1); if (x) { grp = { name, x }; break; } }
assert.ok(grp, "у розкладі є уроки за групами");
const JG = Z.normalize({ absences: [{ id: "g", t: grp.name, from: D, n1: grp.x.n, n2: grp.x.n }] });
const gr = Z.rowsFor(ctx, JG, D, plan).find((r) => r.c === grp.x.c);
const merge = Z.candidates(ctx, JG, gr, plan).find((c) => c.merge);
assert.ok(merge && merge.t === grp.x.grp[0], "серед кандидатів — об'єднати групи");
// у журналі спільний урок — один рядок з кількома класами й одна година
const jrep = Z.periodReport(ctx, autoJ.journal, joint.d, joint.d);
const jline = jrep.lines.find((l) => l.n === joint.n);
assert.equal(jline.cls.length, jr.length, "спільний урок — один рядок журналу з усіма класами");
assert.equal(jline.h, 1, "і одна година тому, хто замінив");
assert.equal(jrep.people.find((p) => p.name === jline.t).subbed, jrep.lines.filter((l) => l.t === jline.t).length, "години того, хто замінив, без подвоєння");
assert.equal(jrep.people.find((p) => p.name === joint.name).missed, new Set(jrep.lines.map((l) => l.n)).size, "пропущені уроки — без подвоєння");
console.log(`Спільний урок (${Z.shortName(joint.name)}, ${joint.n} урок: ${jline.cls.join(" і ")}) і групи (${Z.shortName(grp.name)} → ${Z.shortName(merge.t)}) — гаразд`);

// хто вільний на уроці
for (const n of [1, 3, 6]) {
  const fr = Z.freeAt(ctx, J, D, n, plan);
  assert.ok(fr.length > 3, `на ${n} уроці є вільні`);
  for (const f of fr) { assert.ok(!busyAt(f.t, n, J), `${f.t} вільний на ${n} уроці`); assert.ok(!Z.isAbsent(Z.absentOn(J, D), f.t, n)); }
  for (let i = 1; i < fr.length; i++) assert.ok(fr[i - 1].win >= fr[i].win, "спершу ті, кому це вікно");
}

// ---------- урок не проводиться, файл для сайту ----------
const rx = rows[rows.length - 1];
J = Z.setItem(J, Z.makeItem(rx, { x: 1, note: "учні йдуть додому раніше" }));
const old = { d: "2026-12-01", c: rows[0].c, n: 1, was: rows[0].was, t: rows[0].item.t, cn: rows[0].cn, s0: "Математика" };
J = Z.normalize({ ...J, items: [...J.items, old] });
const pub = Z.publicData(J, D);
assert.ok(!pub.items.some((i) => i.d === "2026-12-01"), "давні заміни на сайт не йдуть");
assert.equal(pub.items.length, rows.length);
const px = pub.items.find((i) => i.x);
assert.deepEqual(Object.keys(px).sort(), ["c", "d", "n", "note", "s", "was", "x"].sort(), "скасований урок: без зайвих полів");
for (const i of pub.items) { assert.ok(i.s, "предмет є"); assert.ok(!("auto" in i) && !("cn" in i) && !("s0" in i), "службових полів журналу немає"); }
assert.ok(!JSON.stringify(pub).includes("absences"), "журнал відсутностей на сайт не потрапляє");
assert.ok(Z.samePublic(pub, JSON.parse(JSON.stringify(pub))));
const text = Z.shareText(ctx, J, D, "https://site/#rozklad");
assert.ok(text.startsWith("Заміни уроків на четвер, 21 січня:") && text.includes("урок не проводиться") && text.includes("https://site/#rozklad"));
console.log(`Файл для сайту: ${pub.items.length} записів, ${JSON.stringify(pub).length} байт`);

// ---------- журнал: перевірка даних, злиття змін двох адміністраторів ----------
const dirty = Z.normalize({ absences: [{ t: "", from: D }, { t: "X", from: "bad" }, { t: "Y", from: D, to: "2027-01-01", n1: 3, n2: 2, why: "  " + "л".repeat(150) }], items: [{ d: D, c: "5a", n: 1, was: "Y", t: "Z" }, { d: D, c: "5a", n: 1, was: "Y", t: "W" }, { d: D, c: "5a", n: 2, was: "Y" }] });
assert.equal(dirty.absences.length, 1, "неповні відсутності відкинуто");
assert.equal(dirty.absences[0].to, D, "дата «по» не раніше за «з»");
assert.equal(dirty.absences[0].n2, undefined, "останній урок не раніше за перший");
assert.equal(dirty.items.length, 1, "повтори й порожні записи відкинуто");
assert.equal(dirty.absences[0].why.length, 100, "причина — не довша за 100 символів");
assert.deepEqual(dirty.settings, { site: false }, "показ на сайті типово вимкнено");
assert.deepEqual(Z.normalize({ settings: { site: true } }).settings, { site: true });
assert.equal(JSON.stringify(Z.normalize(JSON.parse(JSON.stringify(J)))), JSON.stringify(J), "нормалізація стала");
const base = J;
const mine = Z.setItem(base, Z.makeItem(rows[0], { t: rows[1].item.t }));                  // я змінив перший урок
const theirs = Z.normalize({ ...base, absences: [...base.absences, { id: "a3", t: "Бабець Марина Іванівна", from: D }] }); // колега додав відсутню
const theirs2 = Z.normalize({ ...theirs, items: theirs.items.filter((i) => Z.keyOf(i) !== rows[2].key) });             // і прибрав заміну
const merged = Z.merge3(base, mine, theirs2);
assert.equal(merged.items.find((i) => Z.keyOf(i) === rows[0].key).t, rows[1].item.t, "моя зміна збереглася");
assert.ok(merged.absences.some((x) => x.id === "a3"), "відсутність, додана колегою, є");
assert.ok(!merged.items.some((i) => Z.keyOf(i) === rows[2].key), "прибране колегою прибрано");
const onBase = Z.normalize({ ...base, settings: { site: true } });
assert.equal(Z.merge3(base, onBase, theirs2).settings.site, true, "моє налаштування показу на сайті збереглося");
assert.equal(Z.merge3(base, mine, onBase).settings.site, true, "налаштування колеги — теж");
console.log("Журнал: перевірка даних і злиття змін — гаразд");

// ---------- звіт за місяць ----------
const rep = Z.monthReport(ctx, J, "2027-01");
const budul = rep.people.find((p) => p.name === "Будул Мар'яна Іванівна");
const budulLessons = [D, "2027-01-22"].reduce((s, d) => s + (Z.dayPlan(T, d).byT.get("Будул Мар'яна Іванівна") || []).length, 0);
assert.equal(budul.missed, budulLessons, "пропущені уроки відсутньої за два дні");
assert.equal(budul.open, (Z.dayPlan(T, "2027-01-22").byT.get("Будул Мар'яна Іванівна") || []).length, "наступного дня — без заміни");
const subbed = rep.people.reduce((s, p) => s + p.subbed, 0);
assert.equal(subbed, J.items.filter((i) => i.t && i.d.startsWith("2027-01")).length, "замін стільки, скільки записів");
assert.ok(rep.lines.some((l) => l.x), "скасований урок у звіті");
assert.equal(Z.monthReport(ctx, J, "2026-12").lines.length, 1, "грудневий запис — у грудневому звіті");
assert.deepEqual(Z.monthReport(ctx, J, "2027-01"), Z.periodReport(ctx, J, "2027-01-01", "2027-01-31"), "місяць — це період з 1 по останнє число");
assert.equal(Z.periodName("2027-01-01", "2027-01-31"), "за січень 2027 р.");
assert.equal(Z.periodName("2027-01-18", "2027-01-22"), "з 18 січня по 22 січня 2027 р.");
console.log(`Журнал за січень: ${rep.lines.length} рядків, замін ${subbed}`);

// ---------- документи (друк і Word): гриф «ЗАТВЕРДЖУЮ», печатка, підпис, причина ----------
J = Z.normalize({ ...J, absences: J.absences.map((a) => (a.t === "Будул Мар'яна Іванівна" ? { ...a, why: "лікарняний" } : a)) });
const o = { school: "Кушницький ліцей", approve: true, dirPos: "Директор", dirName: "Яна СНЬОЗИК", seal: true, signPos: "Заступник директора з навчально-виховної роботи", signName: "Ганна САМОЛЮК", sigCol: true };
const dd = Z.docDay(ctx, J, D, o), dj = Z.docJournal(ctx, J, "2027-01-01", "2027-01-31", o);
for (const doc of [dd, dj]) {
  const head = doc.blocks.find((b) => b.type === "head");
  assert.deepEqual(head.right.map((l) => (typeof l === "string" ? l : l.text)), ["ЗАТВЕРДЖУЮ", "Директор", "____________ Яна СНЬОЗИК", "«____» ______________ 20____ р.", "М.П."], "гриф із місцем для печатки");
  assert.deepEqual(doc.blocks[doc.blocks.length - 1], { type: "sign", role: o.signPos, name: o.signName }, "підпис завуча внизу");
}
const tday = dd.blocks.find((b) => b.type === "table"), tjr = dj.blocks.find((b) => b.type === "table");
assert.equal(tday.rows.length, Z.rowsFor(ctx, J, D).length, "у документі дня — усі уроки відсутніх");
assert.equal(tday.head[tday.head.length - 1], "Підпис", "колонка для підписів");
assert.ok(tjr.rows.every((r) => r.length === tjr.head.length));
assert.ok(tjr.rows.some((r) => r[6] === "лікарняний"), "причина відсутності — у журналі");
assert.equal(dj.landscape, true, "журнал — на альбомному аркуші");
const plain = Z.docDay(ctx, J, D, { school: "Ліцей" });
assert.equal(plain.blocks[0].right.length, 0, "без грифа — нічого праворуч");
assert.ok(!plain.blocks.some((b) => b.type === "sign"), "без підпису");
assert.ok(!plain.blocks.find((b) => b.type === "table").head.includes("Підпис"));
// Word: ZIP без стиснення — перевіряємо заголовки, контрольні суми й вміст
function unzip(buf) {
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength), out = {};
  let e = buf.length - 22;
  assert.equal(v.getUint32(e, true), 0x06054b50, "кінець ZIP-архіву");
  const n = v.getUint16(e + 10, true);
  let p = v.getUint32(e + 16, true);
  for (let i = 0; i < n; i++) {
    assert.equal(v.getUint32(p, true), 0x02014b50, "запис у змісті архіву");
    const crc = v.getUint32(p + 16, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), off = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(buf.subarray(p + 46, p + 46 + nl));
    assert.equal(v.getUint32(off, true), 0x04034b50, "локальний заголовок " + name);
    const data = buf.subarray(off + 30 + v.getUint16(off + 26, true), off + 30 + v.getUint16(off + 26, true) + size);
    assert.equal(X.crc32(data), crc, "контрольна сума " + name);
    out[name] = new TextDecoder().decode(data);
    p += 46 + nl;
  }
  return out;
}
for (const [doc, texts] of [[dd, ["Заміни уроків", "ЗАТВЕРДЖУЮ", "М.П.", "Ганна САМОЛЮК", "Будул М. І."]], [dj, ["Журнал обліку пропущених і заміщених уроків", "лікарняний", "Підсумок по вчителях", 'w:orient="landscape"']]]) {
  const files = unzip(X.build(doc));
  for (const f of ["[Content_Types].xml", "_rels/.rels", "word/document.xml", "word/styles.xml", "word/_rels/document.xml.rels", "docProps/core.xml"]) assert.ok(files[f], "у документі є " + f);
  const xml = files["word/document.xml"];
  for (const t of texts) assert.ok(xml.includes(t), `у документі Word є «${t}»`);
  for (const tag of ["w:tbl", "w:tr", "w:tc", "w:p"]) assert.equal((xml.match(new RegExp(`<${tag}[ >]`, "g")) || []).length, (xml.match(new RegExp(`</${tag}>`, "g")) || []).length, `теги ${tag} закрито`);
}
assert.equal(X.crc32(new TextEncoder().encode("123456789")), 0xcbf43926, "CRC-32 за стандартом");
console.log(`Документи: заміни на день (${tday.rows.length} уроків) і журнал (${tjr.rows.length} рядків) — з грифом, М.П. і підписом; Word-файли цілі`);

// скорочені уроки: дзвінки за замовчуванням (по 35 хв, ті самі перерви) і в документі на день
{
  const sb = Z.shortBells(Object.assign({}, T, { bellsShort: undefined }));
  assert.equal(sb.length, T.bells.length, "скорочених дзвінків стільки ж, скільки звичайних");
  const m = (t) => { const [h, mi] = t.split(":").map(Number); return h * 60 + mi; };
  sb.forEach((b, i) => {
    assert.equal(m(b[1]) - m(b[0]), 35, `${i + 1}-й скорочений урок — 35 хв`);
    if (i) assert.equal(m(b[0]) - m(sb[i - 1][1]), m(T.bells[i][0]) - m(T.bells[i - 1][1]), `перерва перед ${i + 1}-м уроком та сама`);
  });
  assert.equal(sb[0][0], T.bells[0][0], "початок той самий");
  const T2 = Object.assign({}, T, { shortDays: [{ date: "2027-01-21", note: "педрада" }] });
  assert.deepEqual(Z.bellsOn(T2, "2027-01-21"), Z.shortBells(T2), "у скорочений день — скорочені дзвінки");
  assert.deepEqual(Z.bellsOn(T2, "2027-01-22"), T.bells, "наступного дня — звичайні");
  const c2 = Z.prepare(T2, staff, classesInfo);
  const J2 = Z.normalize({ absences: [{ t: "Будул Мар'яна Іванівна", from: "2027-01-21", to: "2027-01-21" }], items: [] });
  const doc = Z.docDay(c2, J2, "2027-01-21", {});
  const tbl = doc.blocks.find((x) => x.type === "table"), sub = doc.blocks.find((x) => x.type === "p" && /^на /.test(x.text));
  assert.ok(/\(скорочені уроки\)/.test(sub.text), "у документі позначено скорочені уроки");
  assert.ok(tbl.rows.every((r) => { const n = Number(r[0].split("\n")[0]); return r[0].includes(Z.shortBells(T2)[n - 1].join("–")); }), "у документі скорочений час уроків");
  console.log(`Скорочені уроки: ${sb.map((b) => b.join("–")).slice(0, 3).join(", ")}…; документ на день — зі скороченим часом`);
}

console.log("Усі перевірки замін пройдено.");
