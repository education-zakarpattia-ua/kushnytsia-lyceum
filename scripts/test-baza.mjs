// Перевірка захищених баз ліцею: справжній код Worker'а (cloudflare/baza-worker.js) на SQLite в пам'яті та імітації GitHub,
// клієнт із шифруванням (admin/baza/baza.js) і звіряння журналу секретаря (admin/sekretar/zvirka.js) на кількох «комп'ютерах».
// Хто відкриває базу й хто ні; у базі лежить лише шифр; двоє не беруть той самий номер; загублені відповіді, збої, повернення бази назад;
// журнал завуча одним записом і його копії за місяцями; сторінки не мають куди надсилати дані, крім GitHub і бази.
// Справжню базу не чіпає, люди вигадані. Запуск: node scripts/test-baza.mjs
import { readFileSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import assert from "node:assert/strict";
import { createFakeBaza, URL_BAZA } from "./fake-baza.mjs";

const require = createRequire(import.meta.url), root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const read = (f) => readFileSync(path.join(root, f), "utf8"), mod = (f) => require(path.join(root, "admin", f));
const Baza = mod("baza/baza.js"), Zvirka = mod("sekretar/zvirka.js"), M = mod("sekretar/sekretar.js"), Z = mod("zaminy/zaminy.js");
const USERS = {
  boss: { id: 1, login: "vlasnyk", perm: "admin" }, sec: { id: 2, login: "sekretar-l", perm: "write" }, dep: { id: 3, login: "zastupnyk", perm: "write" },
  other: { id: 4, login: "inshyi", perm: "write" }, reader: { id: 5, login: "hist", perm: "read" }, stranger: { id: 6, login: "chuzhyi", perm: "none" },
};
const mem = () => { const m = new Map(); return { m, get: (k) => m.get(k) ?? null, set: (k, v) => m.set(k, v), del: (k) => m.delete(k) }; };
const rejects = async (p, code, what) => { try { await p; } catch (e) { assert.equal(e.code, code, `${what}: ${e.message}`); return e; } assert.fail(`${what}: мала бути помилка ${code}`); };
const PASS = "смерека над річкою 7";

// ---------- сервер: хто відкриває базу ----------
{
  const F = await createFakeBaza(USERS), db = F.env.SEKRETAR;
  const ask = async (who, p, body) => { const r = await F.fetch(URL_BAZA + p, { method: body ? "POST" : "GET", headers: who ? { Authorization: "Bearer " + who } : {}, body: body && JSON.stringify(body) }), j = await r.json(); return r.ok ? j : `${r.status} ${j.error}`; };
  for (const [who, no] of [["", "401 auth"], ["nemaie", "401 auth"], ["reader", "403 noperm"], ["stranger", "403 noperm"]]) assert.equal(await ask(who, "/sekretar"), no, `без права змінювати сайт бази не видно: «${who}»`);
  assert.deepEqual(await ask("boss", "/sekretar"), { me: { login: "vlasnyk", admin: true, in: false }, on: false, ready: false, people: [] }, "спершу базу не ввімкнено; таблиці створилися самі");
  // список людей веде лише власник сайту
  assert.equal(await ask("sec", "/sekretar/people", { add: "sekretar-l" }), "403 owner");
  assert.equal(await ask("boss", "/sekretar/people", { add: "nemaie" }), "422 login"); assert.equal(await ask("boss", "/sekretar/people", { add: "../x" }), "422 login");
  assert.equal(await ask("boss", "/sekretar/people", { add: "hist" }), "422 nopush", "хто не відкриє адмін-панель, того не додаємо");
  assert.deepEqual((await ask("boss", "/sekretar/people", { add: "@Sekretar-L" })).people.map((p) => [p.uid, p.login, p.who]), [[2, "sekretar-l", "vlasnyk"]]);
  // GitHub не сказав, що кому можна: людину все одно можна додати, а право змінювати сайт перевіриться, коли вона звернеться
  F.net.untold = true; assert.equal(await ask("boss", "/sekretar/people", { add: "nemaie" }), "422 login"); assert.equal(await ask("boss", "/sekretar/people", { add: "education-zakarpattia-ua" }), "422 login", "організація — не людина");
  assert.deepEqual((await ask("boss", "/sekretar/people", { add: "hist" })).people.map((p) => p.login), ["sekretar-l", "hist"]); assert.equal(await ask("reader", "/sekretar"), "403 noperm"); assert.equal((await ask("boss", "/sekretar/people", { del: 5 })).people.length, 1); F.net.untold = false;
  const mine = await ask("sec", "/sekretar"); assert.deepEqual([mine.me.in, mine.on, mine.ready, mine.seq, mine.key], [true, true, false, 0, null]);
  const his = await ask("other", "/sekretar"); assert.deepEqual([his.me.in, his.on, "key" in his, "people" in his, "seq" in his], [false, true, false, false, false], "кого немає в списку, той бачить лише те, що базу ввімкнено");
  // ключ
  const all = () => JSON.stringify([db.query("SELECT * FROM head"), db.query("SELECT * FROM people"), db.query("SELECT * FROM records")]); // відмовили — отже, і в базі нічого не змінилося
  const D = (c) => c.repeat(40), id = (n) => "id" + String(n).padStart(20, "0"), row = (n, c = "A") => [id(n), D(c)];
  assert.equal(await ask("sec", "/sekretar/rows", { after: 0, key: "kkkkkkkk", rows: [row(1)] }), "409 nokey", "без пароля нічого не запишеш");
  assert.deepEqual(await ask("sec", "/sekretar/key", { was: 0, key: { id: "kkkkkkkk" } }), { ver: 1 });
  assert.equal(await ask("sec", "/sekretar/key", { was: 0, key: { id: "kkkkkkk2" } }), "409 exists", "двоє водночас придумали пароль — лишився перший");
  let was = all(); assert.equal(await ask("boss", "/sekretar/key", { was: 1, key: { id: "kkkkkkkk" } }), "403 denied", "власник сайту без списку ключа не змінить"); assert.equal(all(), was); assert.equal(await ask("sec", "/sekretar/key", { was: 1, key: { id: "k" } }), "400 bad");
  // записи: лише поверх того, що вже бачив
  assert.equal((await ask("sec", "/sekretar/rows", { after: 0, key: "kkkkkkkk", rows: [row(1), row(2), row(3)] })).seq, 3);
  assert.equal(await ask("sec", "/sekretar/rows", { after: 0, key: "kkkkkkkk", rows: [row(4)] }), "409 conflict", "хтось записав раніше");
  assert.equal((await ask("sec", "/sekretar/rows", { after: 3, key: "kkkkkkkk", rows: [row(2, "B"), row(4)] })).seq, 5);
  assert.deepEqual((await ask("sec", "/sekretar/rows?after=0&key=kkkkkkkk")).rows.map((r) => [r[0], Number(r[1].slice(2)), r[2][0], r[3]]), [[1, 1, "A", "sekretar-l"], [3, 3, "A", "sekretar-l"], [4, 2, "B", "sekretar-l"], [5, 4, "A", "sekretar-l"]], "виправлений рядок іде в кінець");
  assert.deepEqual((await ask("sec", "/sekretar/rows?after=5&key=kkkkkkkk")), { seq: 5, rows: [], more: false });
  was = all(); for (const who of ["other", "boss"]) { assert.equal(await ask(who, "/sekretar/rows?after=0&key=kkkkkkkk"), "403 denied"); assert.equal(await ask(who, "/sekretar/rows", { after: 5, key: "kkkkkkkk", rows: [row(9)] }), "403 denied", "записів не видно навіть власникові сайту"); }
  assert.equal(await ask("other", "/sekretar/people", { add: "inshyi" }), "403 owner"); assert.equal(await ask("sec", "/sekretar/people", { del: 2 }), "403 owner");
  for (const bad of [{ after: 5, key: "kkkkkkkk", rows: [] }, { after: 5, key: "kkkkkkkk", rows: [["x", D("A")]] }, { after: 5, key: "kkkkkkkk", rows: [[id(9), "<script>"]] }, { after: 5, key: "kkkkkkkk", rows: [row(9), row(9)] }, { after: -1, key: "kkkkkkkk", rows: [row(9)] }, { after: 5, rows: [row(9)] }, [1]]) assert.equal(await ask("sec", "/sekretar/rows", bad), "400 bad");
  assert.equal(all(), was, "відмови нічого не змінили");
  assert.equal(await ask("sec", "/sekretar/rows", { after: 5, key: "kkkkkkkk", rows: [[id(9), "A".repeat(1900000)]] }), "413 big");
  // поки в базі є записи, ключа не підмінити; порожню базу можна почати наново, і старі записи в неї не потраплять
  assert.equal(await ask("sec", "/sekretar/key", { was: 1, key: { id: "zzzzzzzz" } }), "409 exists"); assert.deepEqual(await ask("sec", "/sekretar/key", { was: 1, key: { id: "kkkkkkkk", x: 2 } }), { ver: 2 });
  db.raw.exec("DELETE FROM records; UPDATE head SET lock = NULL, seq = 0"); assert.deepEqual(await ask("sec", "/sekretar/key", { was: 2, key: { id: "novyi-klyuch" } }), { ver: 3 });
  assert.equal(await ask("sec", "/sekretar/rows", { after: 0, key: "kkkkkkkk", rows: [row(1)] }), "409 key"); assert.equal(await ask("sec", "/sekretar/rows?after=0&key=kkkkkkkk"), "409 key"); assert.equal(db.query("SELECT COUNT(*) n FROM records")[0].n, 0);
  // бази окремі; чужих адрес немає
  assert.equal((await ask("sec", "/zavuch")).on, false, "база завуча — окрема"); for (const p of ["/insha", "/sekretar/rows/1", "/constructor", "/sekretar/nema"]) assert.equal(await ask("sec", p), "404 notfound");
  // прибрали зі списку — діє одразу
  assert.deepEqual((await ask("boss", "/sekretar/people", { del: 2 })).people, []); assert.equal(await ask("sec", "/sekretar/rows?after=0&key=novyi-klyuch"), "403 denied");
  // сторінка іншого сайту відповіді не прочитає; збої GitHub і бази не видають нічого зайвого
  const cors = await F.fetch(URL_BAZA + "/sekretar", { headers: { Authorization: "Bearer sec", Origin: "https://example.com" } }); assert.equal(cors.headers.get("access-control-allow-origin"), "https://" + read("CNAME").trim()); assert.equal(cors.headers.get("cache-control"), "no-store");
  F.net.github = 502; const u2 = Object.assign(F.users, { fresh: { id: 9, login: "novyi", perm: "write" } }); assert.ok(u2.fresh); assert.equal(await ask("fresh", "/sekretar"), "503 github", "GitHub не відповідає — нікого не пускаємо"); F.net.github = 0;
  const quiet = console.log; console.log = () => {}; db.fail("D1_ERROR: таємниця"); assert.equal(await ask("sec", "/sekretar"), "500 server"); db.fail("D1_ERROR: Your account has exceeded D1's free tier daily row write limit"); assert.equal(await ask("sec", "/sekretar"), "503 limit"); db.fail(null); console.log = quiet;
  F.env.RL = { limit: async () => ({ success: false }) }; assert.equal(await ask("sec", "/sekretar"), "429 rate"); delete F.env.RL; F.env.ZAVUCH = null; assert.equal(await ask("sec", "/zavuch"), "501 nobase");
  F.close();
  console.log("Сервер: список людей, ключ, записи поверх побаченого, відмови — гаразд");
}

// ---------- шифр, пароль, запасний ключ ----------
{
  const F = await createFakeBaza(USERS), db = F.env.SEKRETAR, pc = (who, s = mem()) => Object.assign(Baza.create({ base: "sekretar", token: () => who, store: s, fetch: F.fetch }), { s });
  const boss = pc("boss"), sec = pc("sec"), dep = pc("dep");
  assert.equal((await sec.state()).mode, "off"); await boss.add("sekretar-l"); await boss.add("zastupnyk");
  assert.deepEqual([(await sec.state()).mode, (await boss.state()).mode, (await pc("other").state()).mode], ["setup", "denied", "denied"]);
  await rejects(sec.pull(0), "locked", "без пароля");
  const spare = await sec.createPassword("  Їжак і йод у лісі ", true); assert.match(spare, /^(\d{6}-){7}\d{6}$/);
  const secret = { title: "Про зарахування Горобець Ганни", note: "Наказую ".repeat(200) };
  await sec.push(0, [["orders:a", { at: 5, r: secret }], ["orders:b", { at: 6, r: { n: 1 } }]]);
  // у базі — лише шифр: ні слова з запису, ні того, що це наказ, ні пароля, ні запасного ключа
  const dump = JSON.stringify([db.query("SELECT * FROM records"), db.query("SELECT * FROM head"), db.query("SELECT * FROM people")]), raw = db.query("SELECT data FROM records").map((r) => Buffer.from(r.data, "base64").toString("utf8")).join();
  for (const t of ["Горобець", "Наказую", "orders", "Їжак", spare.slice(0, 6)]) assert.ok(!dump.includes(t) && !raw.includes(t), `у базі немає «${t}»`);
  // інший комп'ютер: пароль, «й» та «ї» з двох знаків, зайві пробіли
  assert.equal((await dep.state()).mode, "locked"); await rejects(dep.unlock("Їжак і йод у ліс", true), "wrongpass", "неправильний пароль"); await dep.unlock("Їжак і йод у лісі".normalize("NFD"), true);
  assert.deepEqual((await dep.pull(0)).rows.map((r) => [r.k, r.v, r.who]), [["orders:a", { at: 5, r: secret }, "sekretar-l"], ["orders:b", { at: 6, r: { n: 1 } }, "sekretar-l"]]);
  await rejects(dep.push(0, [["orders:c", 1]]), "conflict", "застаріла версія");
  assert.equal((await pc("dep", dep.s).state()).mode, "open", "запам'ятований ключ"); assert.equal((await pc("dep").state()).mode, "locked", "на іншому комп'ютері питає");
  // забули пароль: запасний ключ; описку в ньому видно за групою
  const d2 = pc("dep"); assert.match((await rejects(d2.unlockSpare("123"), "spare", "закороткий")).message, /48 цифр, а тут 3/); assert.match((await rejects(d2.unlockSpare(spare.replace(/^\d/, (x) => (Number(x) + 1) % 10)), "spare", "описка")).message, /групі 1/);
  await rejects(d2.unlockSpare(Baza.spareText(new Uint8Array(16))), "wrongspare", "чужий ключ"); await d2.unlockSpare(spare.replace(/-/g, " ")); await d2.changePassword("новий довгий пароль 7", false);
  assert.equal(d2.s.m.size, 0, "без «Запам'ятати» на комп'ютері нічого не лишилося"); assert.equal((await pc("sec", sec.s).state()).mode, "open", "де ключ запам'ятали, новий пароль не потрібен");
  const s2 = pc("sec"); await s2.state(); await rejects(s2.unlock("Їжак і йод у лісі", false), "wrongpass", "старий пароль не діє"); await s2.unlock("новий довгий пароль 7", false);
  const spare2 = await s2.changeSpare(); await rejects(pc("dep").unlockSpare(spare), "wrongspare", "старий аркуш не діє"); await pc("dep").unlockSpare(spare2);
  // сторінку відкрито ще до зміни пароля: старим уже не ввійдеш
  const late = pc("dep"); await late.state(); await s2.changePassword("третій довгий пароль", false); await rejects(late.unlock("новий довгий пароль 7", false), "wrongpass", "пароль змінили, поки сторінку відкрито"); await late.unlock("третій довгий пароль", false);
  // багато записів — частинами; прочитане таке саме
  let parts = 0; const many = Array.from({ length: 700 }, (_, i) => [`pupils:${i}`, { at: 1, r: { name: "Вигаданий Учень " + i, cls: "5-А", x: i % 50 ? "" : Buffer.from(crypto.getRandomValues(new Uint8Array(30000))).toString("hex") } }]);
  assert.equal(await s2.pushAll(2, many, async () => { parts++; }), 702); assert.ok(parts > 2, "кількома запитами"); F.net.log.length = 0;
  const all = await s2.pull(0); assert.ok(F.net.log.length > 2, "і читається кількома"); assert.deepEqual(all.rows.slice(2).map((r) => [r.k, r.v]), many); assert.deepEqual(all.bad, []);
  // рядок підмінили чи переставили в базі — видно; решта читається
  db.raw.exec("UPDATE records SET data = (SELECT data FROM records WHERE seq = 1) WHERE seq = 2"); const cut = await s2.pull(0); assert.deepEqual([cut.bad.length, cut.rows.length], [1, 701]);
  // чужим ключем не прочитати
  for (const p of ["коротко", "1111111111", "12.03.1978 5", "ліцей2027кушн", "вввввввввввввв"]) assert.ok(Baza.weak(p), `слабкий пароль «${p}»`); for (const p of ["три довгі слова", PASS, Baza.invent()]) assert.equal(Baza.weak(p), "", `«${p}» годиться`); assert.notEqual(Baza.invent(), Baza.invent());
  for (let i = 0; i < 50; i++) { const b = crypto.getRandomValues(new Uint8Array(16)); assert.deepEqual(Baza.spareBytes(Baza.spareText(b)), b); }
  // прибрали людину, немає зв'язку, вичерпано межу
  await boss.remove(3); assert.equal((await dep.state()).mode, "denied"); await rejects(dep.pull(0), "denied", "прибрали зі списку");
  F.net.down = true; await rejects(sec.pull(0), "network", "без зв'язку"); F.net.down = false;
  F.close();
  console.log("Шифр, пароль і запасний ключ — гаразд");
}

// ---------- журнал завуча: одним записом ----------
{
  const F = await createFakeBaza(USERS), pc = (who) => Baza.create({ base: "zavuch", token: () => who, store: mem(), fetch: F.fetch }), boss = pc("boss"), a = pc("dep"), b = pc("sec");
  await boss.add("zastupnyk"); await boss.add("sekretar-l"); await a.state(); await a.createPassword(PASS, false); await b.state(); await b.unlock(PASS, false);
  const A = Baza.asDoc(a, "journal"), B = Baza.asDoc(b, "journal"), J = (n) => Z.normalize({ absences: Array.from({ length: n }, (_, i) => ({ id: "a" + i, t: "Вигадана Людина Іванівна", from: "2027-01-21", to: "2027-01-21", why: "Курси" })), items: [] });
  const j0 = await A.load(); assert.deepEqual([j0.data, j0.saved], [null, ""], "спершу журналу немає");
  const s1 = await A.save(J(1), j0.sha), j1 = await B.load(); assert.deepEqual([j1.data, j1.sha, j1.by, j1.saved], [J(1), s1.sha, "zastupnyk", s1.saved], "колега бачить той самий журнал");
  const s2 = await B.save(J(2), j1.sha); await rejects(A.save(J(3), s1.sha), "conflict", "застаріла версія"); assert.equal((await A.load()).sha, s2.sha);
  // копії: одна на місяць, решту журналу щоразу не читаємо
  let seq = Number(s2.sha.slice(1)); for (const m of ["2025-11", "2025-12"]) seq = (await a.push(seq, [[`journal@${m}`, J(m === "2025-11" ? 5 : 6)]])).seq; await A.save(J(7), `b${seq}`);
  const copies = await A.copies(); assert.deepEqual(copies.slice(1).map((c) => [c.month, c.data.absences.length]), [["2025-12", 6], ["2025-11", 5]]); assert.deepEqual([copies.length, copies[0].data.absences.length], [3, 7]);
  F.net.log.length = 0; assert.equal((await A.load()).data.absences.length, 7); assert.equal(F.net.log.length, 2, "стан і один рядок");
  assert.equal(F.env.ZAVUCH.query("SELECT COUNT(*) n FROM records")[0].n, 4); assert.equal((await pc("dep").state()).mode, "locked");
  F.env.ZAVUCH.raw.exec("UPDATE records SET data = 'AbcdefghAbcdefghAbcdefgh' WHERE seq = (SELECT MAX(seq) FROM records)"); await rejects(A.load(), "broken", "зіпсований журнал не стає порожнім");
  F.close();
  console.log("Журнал завуча: одночасні зміни, копії за місяцями — гаразд");
}

// ---------- журнал секретаря: кілька комп'ютерів ----------
{
  const F = await createFakeBaza(USERS), db = F.env.SEKRETAR;
  let clock = 1000;
  function pc(who, store = mem()) {
    const B = Baza.create({ base: "sekretar", token: () => who, store, fetch: F.fetch }), me = { B, J: M.empty(), st: null };
    let line = Promise.resolve();
    me.change = async (fn) => { const n = fn(me.J); if (n) me.J = Object.assign({}, n, { rev: me.J.rev + 1 }); return me.J; };
    me.Z = Zvirka.create({ model: M, base: B, change: me.change, lock: (fn) => (line = line.then(fn, fn)), load: async () => structuredClone(me.st), save: async (s) => { me.st = structuredClone(s); } });
    me.open = async () => { await B.state(); await B.unlock(PASS, false); return me; };
    return me;
  }
  const never = () => assert.fail("не мало питати"), Y = 2027;
  const order = (id) => (j) => { const at = ++clock; return M.put(j, "orders", { id, g: "o", y: Y, n: M.nextNumber(j, "o", Y), sx: "", date: "2027-01-12", title: `Наказ ${id}`, f: {}, body: "" }, at); };
  const pupil = (name, cls) => (j) => M.addPupils(j, [{ name, cls, born: "" }], ++clock).J, has = (p, id) => p.J.orders.some((r) => r.id === id);
  const boss = pc("boss"), A = pc("sec"), B = pc("dep"); await boss.B.add("sekretar-l"); await boss.B.add("zastupnyk"); await A.B.state(); await A.B.createPassword(PASS, false);
  // перше знайомство: журнал іде в порожню базу, на другому комп'ютері з'являється сам
  for (const f of [order("a1"), order("a2"), pupil("Горобець Іван Петрович", "5-А"), (j) => M.tune(j, { city: "с. Липове" }, ++clock)]) await A.change(f);
  await rejects(A.Z.sync(), "join", "ще не знайомі"); await A.Z.join(never); assert.equal(await A.Z.waiting(), 0); await B.open(); await B.Z.join(never); assert.ok(M.same(A.J, B.J)); assert.equal(B.J.settings.city, "с. Липове");
  // обоє водночас беруть номери: жодного повтору й жодної дірки
  await Promise.all(Array.from({ length: 8 }, (_, i) => [A.Z.book(order(`A${i}`)), B.Z.book(order(`B${i}`))]).flat()); await A.Z.sync(); await B.Z.sync();
  assert.deepEqual(A.J.orders.map((r) => r.n).sort((x, y) => x - y), Array.from({ length: 18 }, (_, i) => i + 1), "номери 1–18 без повторів"); assert.ok(M.same(A.J, B.J), "журнали однакові");
  // відповідь на запис загубилася: номер лишається за тим самим наказом
  F.net.lost = 1; const e1 = await rejects(A.Z.book(order("lost")), "network", "загублена відповідь"); assert.ok(e1.applied && has(A, "lost")); await A.Z.sync(); await B.Z.sync(); assert.ok(M.same(A.J, B.J)); assert.equal(B.J.orders.filter((r) => r.n === 19).length, 1);
  // без інтернету записали, а колега тим часом узяв той самий номер: обидва записи є, повтор видно
  F.net.down = true; await rejects(A.Z.book(order("off")), "network", "без інтернету"); await A.change(order("off")); F.net.down = false; await B.Z.book(order("meanwhile")); await A.Z.sync(); await B.Z.sync();
  assert.ok(M.same(A.J, B.J) && has(B, "off") && has(A, "meanwhile")); assert.equal(M.issues(A.J, "o", Y).length, 1, "однаковий номер видно в журналі");
  // відсталий годинник не заважає; вилучене зникає всюди
  await B.change((j) => M.put(j, "orders", { ...j.orders.find((r) => r.id === "a1"), title: "Виправлено" }, 5)); await B.Z.sync(); await A.change((j) => M.drop(j, "orders", "meanwhile", ++clock)); await A.Z.sync(); await B.Z.sync();
  assert.equal(A.J.orders.find((r) => r.id === "a1").title, "Виправлено"); assert.ok(!has(B, "meanwhile"));
  // третій комп'ютер зі своїми записами: не зараз, додати, узяти з бази
  const C = await (async () => { const p = pc("sec"); for (const f of [order("own1"), pupil("Горобець  Іван Петрович", "6-А"), pupil("Смерека Юрій Іванович", "5-А"), (j) => M.tune(j, { city: "с. Інше" }, ++clock)]) await p.change(f); return p.open(); })();
  let q = null; await C.Z.join((c) => { q = c; return null; }); assert.deepEqual(q, { orders: 1, pupils: 1 }, "той самий учень удруге не рахується"); assert.equal(C.J.orders.length, 1, "передумали — нічого не змінилося");
  await C.Z.join(() => "add"); await A.Z.sync(); assert.ok(has(A, "own1") && M.same(A.J, C.J)); assert.deepEqual(A.J.pupils.map((p) => `${p.name} ${p.cls}`).sort(), ["Горобець Іван Петрович 5-А", "Смерека Юрій Іванович 5-А"]); assert.equal(C.J.settings.city, "с. Липове", "бланк — той, що в базі");
  const D = pc("dep"); await D.change(order("test1")); await D.open(); await D.Z.join(() => "take"); assert.ok(!has(D, "test1") && M.same(A.J, D.J));
  // базу повернули до давнішого стану: сторінка помічає й нічого не губить мовчки
  const snap = db.query("SELECT * FROM records"), seq = db.query("SELECT seq FROM head")[0].seq; await A.Z.book(order("later1")); await A.Z.book(order("later2"));
  db.raw.exec("DELETE FROM records"); for (const x of snap) db.query("INSERT INTO records VALUES (?, ?, ?, ?, ?)", x.seq, x.id, x.data, x.who, x.at); db.raw.exec(`UPDATE head SET seq = ${seq}`); for (const id of ["n1", "n2", "n3"]) await D.Z.book(order(id));
  await rejects(A.Z.sync(), "join", "базу повернули назад"); await A.Z.join((c) => { assert.equal(c.orders, 2); return "add"; }); assert.ok(has(A, "later2") && has(A, "n3")); assert.equal(M.issues(A.J, "o", Y).length, 1 + 2, "повтори номерів видно");
  // зіпсований рядок рахується, решта читається; новішої версії стара сторінка не псує
  db.raw.exec("UPDATE records SET data = 'AbcdefghAbcdefghAbcdefgh' WHERE seq = 5"); const E = await pc("sec").open(); await E.Z.join(never); assert.deepEqual([E.st.bad.length, E.J.orders.length], [1, A.J.orders.length - 1]);
  await A.B.push(A.st.seq, [["orders:new", { v: M.VERSION + 1, at: 1, r: {} }]]); await rejects(E.Z.sync(), "old", "новіша версія сторінки");
  F.close();
  console.log("Журнал секретаря: номери без повторів, загублені відповіді, повернення бази — гаразд");
}

// ---------- сторінки ----------
{
  const host = new URL(Baza.SERVER).origin, worker = read("cloudflare/baza-worker.js");
  assert.ok(worker.includes(`const SITE = "https://${read("CNAME").trim()}"`), "Worker відповідає сторінкам цього сайту");
  for (const p of ["sekretar", "zaminy"]) {
    const html = read(`admin/${p}/index.html`), list = /data-scripts="([^"]+)"/.exec(html)[1].split(" "), at = (s) => list.findIndex((x) => x.startsWith(s));
    for (const f of list.concat([...html.matchAll(/(?:href|src)="([^"]+\?v=\d+)"/g)].map((m) => m[1]))) assert.ok(existsSync(path.join(root, "admin", p, f.replace(/\?.*/, ""))), `${p}: ${f}`);
    assert.ok(at("../baza/baza.js") >= 0 && at("../baza/baza.js") < at("../baza/baza-ui.js") && at("../baza/baza-ui.js") < at("app.js"), `${p}: скрипти бази — до app.js`);
  }
  assert.ok(read("admin/sekretar/index.html").includes(`connect-src 'self' https://api.github.com ${host};`), "секретар: дані можуть іти лише в GitHub (вхід) і в базу");
  const ver = (f) => ["sekretar", "zaminy"].map((p) => new RegExp(`${f}\\?v=(\\d+)`).exec(read(`admin/${p}/index.html`))[1]); for (const f of ["baza.js", "baza-ui.js", "baza.css"]) assert.equal(new Set(ver(f)).size, 1, `${f}: та сама версія на обох сторінках`);
  console.log("Сторінки під'єднано до бази — гаразд");
}
console.log("\nУсе гаразд");
