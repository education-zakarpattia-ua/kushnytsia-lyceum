// Тест згод на оприлюднення даних (admin/sekretar/zgody.js, вкладка «Згоди»). Запуск: node scripts/test-zgody.mjs
// Перевіряє бланки для працівників, батьків і повнолітніх учнів, кому вже є 18, стан згоди й строк, що дозволено, кого пропустити, реєстр, журнал. Усі імена вигадані.
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
globalThis.location = { protocol: "https:", host: "litsei.example.ua" };   // адреса сайту в бланку — та, за якою відкрито сторінку
const M = require("../admin/sekretar/sekretar.js"), Z = require("../admin/sekretar/zgody.js"), Sp = require("../admin/sekretar/spysky.js"), Docx = require("../admin/zaminy/docx.js"), Xlsx = require("../admin/zaminy/xlsx.js");
let failed = 0;
const eq = (name, got, want) => { const a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) console.log("  так  " + name); else { failed++; console.log(`  НІ   ${name}\n       отримано ${a}\n       треба    ${b}`); } };
const ok = (name, v) => eq(name, !!v, true);
const T = "2026-12-30", C = { today: T }, S = M.DEFAULTS;
const text = (blocks) => blocks.map((b) => (b.type === "table" ? [b.head, ...b.rows].map((r) => r.map((c) => (c && c.t) || c).join("|")).join("\n") : b.text)).join("\n").replace(/\u00a0/g, " ");
const mk = (k, o) => Object.assign(Z.create(k, C), { id: "z" + Math.random().toString(36).slice(2) }, o);

console.log("Бланки");
{
  const kid = text(Z.form(mk("win", { name: "Лісова Олена Петрівна", sub: "9-А", what: "ІІ етап олімпіади з математики" }), S));
  ok("за дитину погоджуються батьки, і підписують троє", ["Ми, батьки (законні представники) дитини: Лісова Олена Петрівна, 9-А клас", "\nМати|", "\nБатько|", "\nДитина: знаю, що оприлюднять, і не заперечую|Лісова"].every((x) => kid.includes(x)));
  ok("мета, місце, сервіси, відкликання, права", ["результати дитини: ІІ етап олімпіади з математики.", "Сайт ліцею litsei.example.ua||", "GitHub (США)", "у Facebook, Viber і Telegram||", "іноземні компанії", "передати їм ці дані", "відкликати будь-коли", "листом на kyshnica-soh@ukr.net", "статтею 8 Закону", "Відмова не вплине на навчання"].every((x) => kid.includes(x)));
  ok("що оприлюднити, людина позначає сама", kid.includes("|Так|Ні\nЯкі дані\nПрізвище та ім'я||\nКлас||"));
  const own = text(Z.form(mk("board", { own: true, name: "Гай Іван Петрович", sub: "11" }), S));
  ok("повнолітній підписує сам", own.includes("Я, Гай Іван Петрович, 11 клас, мені виповнилося 18 років") && own.includes("Учень (учениця)|Гай") && !/Мати\||Батько|[Дд]итин/.test(own));
  ok("дошка пошани: до кінця навчального року, без Facebook", own.includes("до 31.08.2027") && !own.includes("Facebook") && own.includes("мої успіхи на дошці пошани."));
  const st = text(Z.form(mk("staff", { name: "Яворська Надія Степанівна", sub: "Директор" }), S));
  ok("працівник: ім'я й посаду — без згоди, решту — зі згодою", st.includes("статті 30 Закону «Про освіту»") && st.includes("Фото-портрет||") && !st.includes("Прізвище та ім'я||") && st.includes("не вплине на роботу") && !/Мати|дитин|навчаюся/.test(st));
  ok("порожній бланк: усе вписують від руки", /дитини: _{20,}, клас _{4,}/.test(text(Z.form(mk("event", {}), S))));
  for (const k of Z.KINDS) for (const own1 of [false, true]) { const x = text(Z.form(mk(k.id, { own: own1 }), S)); if (/undefined|null|NaN|\.\.(?!\.)|дитини.*мої/.test(x)) eq(`${k.id}: без сміття в тексті`, x, ""); }
  const d = Z.doc([mk("staff", { name: "Бук Іван Юрійович" }), mk("staff", { name: "Калина Марія Юріївна" })], S);
  eq("кожен бланк — із нової сторінки", d.blocks.filter((b) => b.brk).length, 1);
  ok("Word складається", Docx.build(d).length > 2000);
}

console.log("Кому є 18");
eq("день народження сьогодні — уже є, завтра — ще ні, дати немає — ні", [Z.adult("2008-12-30", T), Z.adult("2008-12-31", T), Z.adult("", T)], [true, false, false]);

console.log("Стан");
{
  const yes = { st: "yes", d: "2026-12-01" };
  eq("стани", [mk("win", {}), mk("win", yes), mk("win", { ...yes, ex: ["photo"] }), mk("board", { ...yes, tm: "2026-12-29" }), mk("board", { ...yes, tm: T }), mk("win", { st: "no" }), mk("win", { st: "off" })].map((r) => Z.state(r, T)), ["wait", "yes", "part", "late", "yes", "no", "off"]);
  eq("дозволено лише підписане", [Z.allowed(mk("board", { ...yes, ex: ["photo", "hall"] }), T), Z.allowed(mk("board", {}), T), Z.allowed(mk("board", { st: "off" }), T)], [["name", "cls", "wins", "site"], [], []]);
  eq("прибрати треба відкликане й прострочене, поки не прибрано", Z.toRemove([mk("win", { id: "a", st: "off" }), mk("win", { id: "b", st: "off", rm: 1 }), mk("board", { id: "c", ...yes, tm: "2026-01-01" }), mk("win", { id: "d", st: "no" }), mk("win", { id: "e", ...yes })], T).map((r) => r.id), ["a", "c"]);
  const staff = { groups: [{ people: [{ name: "Яворська Надія Степанівна", photo: "a.jpg" }, { name: "Бук Іван Юрійович", photo: "b.jpg" }, { name: "Калина Марія Юріївна" }, { name: "Дубчак Роман Іванович", photo: "c.jpg", left: true }] }] };
  const J = { zgody: [mk("staff", { name: "Бук Іван Юрійович", ...yes })] };
  eq("фото на сайті без згоди", [Z.noConsent(J, staff, T), Z.noConsent({ zgody: [mk("staff", { name: "Бук Іван Юрійович", ...yes, ex: ["photo"] })] }, staff, T).length, Z.noConsent(J, null, T)], [["Яворська Надія Степанівна"], 2, []]);
}

console.log("Кілька людей");
{
  let n = 0;
  const base = Z.create("win", C), J = { zgody: [mk("win", { id: "w", name: "Гай Іван Петрович", what: "Олімпіада" }), mk("win", { id: "y", name: "Лісова Олена Петрівна", what: "олімпіада", st: "yes" }), mk("win", { id: "o", name: "Бук Іван Юрійович", what: "Олімпіада", st: "no" })] };
  const p = Z.plan(J, Object.assign(base, { what: " «Олімпіада». " }), ["Гай Іван Петрович", "Лісова Олена Петрівна", "Бук Іван Юрійович"].map((name) => ({ name, sub: "9-А" })), T, () => "n" + ++n);
  eq("підписане пропускаємо, того, хто ще думає, не подвоюємо, після відмови — новий", [p.list.map((r) => r.id), p.skip.map((r) => r.id), p.list[0].what], [["w", "n1"], ["y"], "Олімпіада"]);
}

{
  const was = mk("win", { id: "f", name: "Гай Іван Петрович", what: "Олімпіада", st: "yes", wh: ["site", "fb"] }), old = text(Z.form(was, S));
  ok("старий бланк: лише Facebook", old.includes("Сторінка ліцею у Facebook||") && old.includes("Meta (США)") && !old.includes("Viber"));
  const p = Z.plan({ zgody: [was] }, Object.assign(Z.create("win", C), { what: "Олімпіада" }), [{ name: "Гай Іван Петрович", sub: "9-А" }], T, () => "n");
  eq("згода на Facebook не поширюється на Viber і Telegram: потрібен новий бланк", [p.list.length, p.skip.length, Z.names(Z.allowed(was, T).slice(-2))], [1, 0, "сайт, Facebook"]);
}

{
  const r = mk("staff", { id: "q", name: "Бук Іван Юрійович", st: "yes", d: "2026-12-01", ex: ["video"], wh: ["site", "fb"] }), n = Z.again(r);
  eq("загублений бланк: той самий запис знову чекає підпису", [n.id, Z.state(n, T), n.ex, n.wh, n.note], ["q", "wait", [], ["site", "soc"], "бланк від 01.12.2026 підписують знову"]);
}

console.log("Реєстр і журнал");
{
  const a = mk("win", { name: "Гай Іван Петрович", sub: "9-А", what: "Олімпіада", st: "yes", d: "2026-12-01", ex: ["photo"] }), b = mk("staff", { name: "Яворська Надія Степанівна", sub: "Директор" }), c = mk("board", { name: "Лісова Олена Петрівна", sub: "5-А" }), list = [b, a, c];
  eq("учні за класами, далі працівники", Z.sorted(list).map((r) => r.sub), ["5-А", "9-А", "Директор"]);
  eq("рядок", Z.regRows([a], T)[0], ["1", "Гай Іван Петрович", "9-А", "Олімпіада, конкурс: Олімпіада", "Підписано частково\n01.12.2026", "ім'я, клас, досягнення, грамота, сайт, Facebook, Viber, Telegram", "портрет", "поки навчається"]);
  eq("пошук", [Z.find(list, "гай олімп", T).length, Z.find(list, "чекаємо", T).length], [1, 2]);
  ok("друк, Word і Excel, навіть порожні", [list, []].every((l) => Docx.build(Z.regDoc(l, S, T)).length > 1500 && Xlsx.build(Z.regSheet(l, T)).length > 1500));
  const J = M.put(M.empty(), "zgody", a, 100), f = M.check(JSON.stringify(J));
  ok("файл журналу читається без втрат", f.ok && M.same(f.data, J));
  const old = M.check(JSON.stringify({ format: M.FORMAT, version: 3, orders: [], zgody: [{ id: "x", it: "?" }] })).data.zgody[0];
  eq("старий журнал і зіпсований запис не ламають сторінки", [old.it, old.name, Z.state(old, T), M.check(JSON.stringify({ format: M.FORMAT, version: 3, orders: [] })).data.zgody], [[], "", "wait", []]);
  eq("два комп'ютери: лишається пізніша зміна", M.merge(M.put(J, "zgody", { ...a, st: "off" }, 300), M.put(J, "zgody", { ...a, note: "?" }, 200)).zgody.map((r) => r.st), ["off"]);
  eq("події, які вже вписували", Sp.flat(Sp.list({ J, C: { staff: [] }, D: {} }, "zwhat", "win")), ["Олімпіада"]);
}
console.log(failed ? `\nПомилок: ${failed}` : "\nУсе гаразд");
process.exit(failed ? 1 : 0);
