// Перевірка збереження варіантів розкладу (зашифровано, у репозиторії) і публікації на сайт.
// Працює з імітацією GitHub API в пам'яті (scripts/fake-github.mjs), справжній репозиторій не чіпає.
// Запуск: node scripts/test-variants.mjs
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import assert from "node:assert/strict";
import { createFakeGitHub } from "./fake-github.mjs";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const M = require(path.join(root, "admin", "planner", "model.js"));
const V = require(path.join(root, "admin", "planner", "variants.js"));
const json = async (f) => JSON.parse(await readFile(path.join(root, f), "utf8"));
const REPO = "school/site";

const site = {
  rozklad: await json("data/rozklad.json"), subjects: await json("data/subjects.json"), teachers: await json("data/teachers.json"),
  rooms: await json("data/rooms.json"), staff: await json("staff.json"), classesInfo: await json("classes.json"),
};
const liveText = JSON.stringify(site.rozklad, null, 2) + "\n";
const gh = createFakeGitHub({ repo: REPO, files: { "data/rozklad.json": liveText, "index.html": "<!doctype html>" } });
const memStore = () => { const m = new Map(); return { get: (k) => (m.has(k) ? m.get(k) : null), set: (k, v) => m.set(k, v), del: (k) => m.delete(k), m }; };
// hook — щоб «втрутитися» між запитами (одночасні зміни від колег)
let hook = null;
const proxyFetch = async (url, init = {}) => { if (hook) await hook(url, init); return gh.fetch(url, init); };
const make = (login, store, token = "test-token") => V.create({ repo: REPO, branch: "main", token: () => token, login: () => login, store, fetch: proxyFetch });
const VB = V.VBRANCH;
const rejects = async (p, code, what) => { try { await p; } catch (e) { assert.equal(e.code, code, `${what}: ${e.message}`); return e; } assert.fail(what + ": мала бути помилка " + code); };
const PASS = "спільний-пароль-2027";

// ---------- пароль ----------
const mainBefore = gh.history("main");
const storeA = memStore();
const A = make("admin-a", storeA);
assert.equal(await A.status(), "new", "спершу пароля немає");
await rejects(A.list(), "locked", "без пароля варіанти не читаються");
await A.createPassword(PASS, true);
assert.equal(await A.status(), "open");
const keyText = gh.file("key.json", VB);
assert.ok(keyText && !keyText.includes(PASS), "у key.json немає пароля");
assert.deepEqual(gh.paths(VB).sort(), ["README.md", "key.json"], "гілка варіантів — без файлів сайту");
const B = make("admin-b", memStore());
assert.equal(await B.status(), "locked", "інший адміністратор має ввести пароль");
await rejects(B.unlock("не той пароль", false), "wrongpass", "неправильний пароль");
await B.unlock(PASS, false);
assert.equal(await B.status(), "open");
await rejects(make("admin-c", memStore()).createPassword("інший", false), "exists", "другий пароль не створюється");
assert.equal(await make("admin-a", storeA).status(), "open", "запам'ятований пароль відкриває без введення");
console.log("Пароль: створення, перевірка, запам'ятовування — гаразд");

// ---------- варіанти ----------
const p = M.fromSite(site);
M.suggestTeachers(p);
p.name = "Розклад 2027/2028 — чернетка";
const summary = { classes: p.classes.length, hard: 0, windows: 0 };
const s1 = await A.save(p, { name: p.name, summary });
const fileText = gh.file(s1.path, VB);
assert.ok(fileText, "варіант записано в репозиторій");
for (const secret of [p.name, "Будул", "Математика", "Гецко"]) assert.ok(!fileText.includes(secret), `у файлі варіанта немає відкритого тексту «${secret}»`);
const lb = await B.list();
assert.equal(lb.length, 1);
assert.equal(lb[0].name, p.name);
assert.equal(lb[0].by, "admin-a");
assert.deepEqual(lb[0].project, JSON.parse(JSON.stringify(p)), "розшифрований проєкт збігається зі збереженим");
console.log(`Варіант: ${fileText.length} байт у репозиторії (зашифровано, ${Math.round(fileText.length / JSON.stringify(p).length * 100)}% від відкритого)`);

// оновлення і конфлікт
p.load[0].hours += 1;
const s2 = await A.save(p, { id: s1.id, sha: s1.sha, name: p.name, summary });
assert.notEqual(s2.sha, s1.sha);
const pb = lb[0].project; pb.load[1].hours += 1;
const conflict = await rejects(B.save(pb, { id: lb[0].id, sha: lb[0].sha, name: lb[0].name }), "conflict", "застаріла версія не перезаписує нову");
assert.equal(conflict.current.by, "admin-a", "відомо, хто зберіг новішу версію");
await B.save(pb, { id: lb[0].id, sha: conflict.current.sha, name: lb[0].name });
assert.equal((await A.list())[0].project.load[1].hours, pb.load[1].hours, "свідомий перезапис спрацював");
const s3 = await B.save(p, { name: "Варіант Б" });
assert.equal((await A.list()).length, 2, "другий варіант");
assert.equal(gh.history("main"), mainBefore, "збереження варіантів не змінює гілку сайту");
console.log("Збереження, оновлення, конфлікт версій — гаразд");

// ---------- публікація ----------
const sf = await A.siteFile();
assert.deepEqual(sf.json, site.rozklad);
const out = Object.assign({}, sf.json, { classes: sf.json.classes.slice(0, 3) });
const pub = await A.publish(out, sf.sha);
assert.equal(gh.file("data/rozklad.json"), JSON.stringify(out, null, 2) + "\n", "data/rozklad.json записано в тому ж форматі");
assert.ok(pub.url.includes("/commit/"));
await rejects(A.publish(out, sf.sha), "conflict", "публікація зі старою версією сайту не перезаписує новішу");
const last = await A.lastSiteCommit();
assert.equal(last.by, "tester");
const mk = await A.markPublished({ id: s3.id });
const l2 = await A.list();
assert.equal(l2.find((x) => x.id === s3.id).published, mk.published, "позначка «опубліковано»");
console.log("Публікація data/rozklad.json — гаразд");

// ---------- журнал замін (сторінка «Заміни уроків») ----------
const j0 = await A.loadJournal();
assert.equal(j0.data, null, "журналу спершу немає");
const jdata = {
  format: "kushnytsia-zaminy", version: 1,
  absences: [{ id: "a-1", t: "Будул Мар'яна Іванівна", from: "2027-01-21", to: "2027-01-21" }],
  items: [{ d: "2027-01-21", c: "5b", n: 2, was: "Будул Мар'яна Іванівна", t: "Гецко Марія Михайлівна", cn: "5-Б", s0: "Математика" }],
};
const mainJ = gh.history("main");
const js1 = await A.saveJournal(jdata, null);
const jtext = gh.file(V.JOURNAL_PATH, VB);
for (const secret of ["Будул", "Гецко", "Математика", "5-Б"]) assert.ok(!jtext.includes(secret), `журнал замін зашифровано («${secret}»)`);
assert.deepEqual((await B.loadJournal()).data, jdata, "колега з паролем читає журнал");
assert.equal(gh.history("main"), mainJ, "журнал не змінює гілку сайту");
await rejects(A.saveJournal(jdata, null), "conflict", "наявний журнал без версії не перезаписується");
const js2 = await B.saveJournal(Object.assign({}, jdata, { items: [] }), js1.sha);
await rejects(A.saveJournal(jdata, js1.sha), "conflict", "застаріла версія журналу");
assert.equal((await A.loadJournal()).sha, js2.sha);
assert.equal((await A.list()).length, 2, "журнал не показується серед варіантів");
await rejects(make("admin-c", memStore()).loadJournal(), "locked", "без пароля журнал не читається");
// відкритий файл для сайту
assert.equal((await A.siteJson("zaminy.json")).json, null, "zaminy.json спершу немає");
const zp = await A.putSiteJson("zaminy.json", { items: [{ d: "2027-01-21", c: "5b", n: 2 }] }, null, "Заміни уроків на сайті");
assert.equal(gh.history("main"), mainJ + 1, "zaminy.json записано в main одним комітом");
assert.deepEqual((await B.siteJson("zaminy.json")).json, { items: [{ d: "2027-01-21", c: "5b", n: 2 }] });
await rejects(A.putSiteJson("zaminy.json", { items: [] }, null, "x"), "conflict", "zaminy.json без версії не перезаписується");
await A.putSiteJson("zaminy.json", { items: [] }, zp.sha, "Заміни уроків на сайті");
console.log("Журнал замін і zaminy.json для сайту — гаразд");

// ---------- журнал перенесено в базу ліцею: у репозиторії лишається позначка ----------
{
  const H = createFakeGitHub({ repo: REPO, files: { "index.html": "<!doctype html>" } }), mk = (login) => V.create({ repo: REPO, token: () => "test-token", login: () => login, store: memStore(), fetch: H.fetch }), P = mk("admin-a"), Q = mk("admin-b");
  assert.equal(await P.journalFile(), null, "журналу ще немає"); await P.createPassword(PASS, false); const v1 = await P.saveJournal(jdata, null);
  const f = await Q.journalFile(); assert.deepEqual([f.sha, f.by, f.moved, f.saved], [v1.sha, "admin-a", "", v1.saved], "службові поля видно й без пароля");
  await Q.status(); await Q.unlock(PASS, false); const seen = await Q.loadJournal(); const v2 = await P.saveJournal(jdata, v1.sha); await rejects(Q.retireJournal(seen.sha), "conflict", "тим часом у журнал дописали — позначку не ставимо");
  await P.retireJournal(v2.sha); const m = await Q.journalFile(); assert.ok(m.moved && m.by === "admin-a", "позначка: коли й хто"); assert.ok(!H.file(V.JOURNAL_PATH, VB).includes("cipher"));
  await rejects(Q.loadJournal(), "moved", "перенесений журнал звідси не відкривається"); await rejects(Q.saveJournal(jdata, seen.sha), "conflict", "сторінка, відкрита раніше, не заведе тут другого журналу");
  const r = await P.changePassword("новий-пароль-2028", false); assert.deepEqual([r.journal, r.skipped], [false, 0]); assert.equal((await Q.journalFile()).sha, m.sha, "зміна спільного пароля позначки не чіпає");
  console.log("Позначка «журнал перенесено в базу» — гаразд");
}

// ---------- зміна пароля ----------
const before = gh.history(VB), mainCommits = gh.history("main");
const ch = await A.changePassword("новий-пароль-2028", false);
assert.equal(ch.variants, 2);
assert.equal(ch.journal, true, "журнал замін перешифровано разом із варіантами");
assert.equal(gh.history(VB), before + 1, "усі варіанти перешифровано одним комітом");
assert.equal(gh.history("main"), mainCommits, "гілку сайту не зачеплено");
assert.equal((await A.list()).length, 2, "після зміни пароля варіанти відкриваються");
assert.equal(await B.status(), "locked", "у колеги старий пароль більше не діє");
await rejects(B.unlock(PASS, false), "wrongpass", "старий пароль не підходить");
await B.unlock("новий-пароль-2028", false);
assert.equal((await B.list()).length, 2);
assert.deepEqual((await B.loadJournal()).data.items, [], "журнал замін відкривається новим паролем");
// зміна пароля, коли гілку саме змінили: запис не проходить (не fast-forward) і повторюється
let injected = false;
hook = async (url, init) => { if (!injected && init.method === "PATCH") { injected = true; gh.putDirect("README.md", "# змінено\n", "other", VB); } };
await A.changePassword("ще-новіший-2029", true);
hook = null;
assert.ok(injected);
assert.equal(gh.file("README.md", VB), "# змінено\n", "чужі зміни не втрачено");
assert.equal(await make("admin-a", storeA).status(), "open", "новий пароль запам'ятовано");
// після перешифрування (і позначки «опубліковано») збереження від тієї ж версії — без конфлікту
const s4 = await A.save(p, { id: s3.id, sha: s3.sha, saved: s3.saved, name: "Варіант Б" });
assert.equal(s4.published, mk.published, "позначка «опубліковано» не загубилася");
assert.equal((await A.list()).find((x) => x.id === s3.id).published, mk.published);
// а справжня чужа правка — конфлікт
await rejects(A.save(p, { id: s3.id, sha: s3.sha, saved: s3.saved, name: "Варіант Б" }), "conflict", "збереження від застарілої версії");
console.log("Зміна пароля — гаразд");

// ---------- видалення, застарілий вхід ----------
const A2 = make("admin-a", storeA);
await A2.status();
const l3 = await A2.list();
await A2.remove(l3[0]);
assert.equal((await A2.list()).length, 1);
await rejects(make("admin-a", memStore(), "bad-token").status(), "auth", "застарілий вхід");

// двоє одночасно створюють пароль: гілку створює один, другому пропонується ввести пароль
const gh2 = createFakeGitHub({ repo: REPO, files: { "data/rozklad.json": liveText } });
let raced = false;
const racy2 = async (url, init = {}) => {
  if (!raced && init.method === "POST" && /\/git\/refs$/.test(url)) { raced = true; await V.create({ repo: REPO, token: () => "test-token", login: () => "d", fetch: gh2.fetch }).createPassword("пароль-колеги-1", false); }
  return gh2.fetch(url, init);
};
await rejects(V.create({ repo: REPO, token: () => "test-token", login: () => "c", fetch: racy2 }).createPassword("мій-пароль-123", false), "exists", "одночасне створення пароля");
// гілка є, але key.json хтось видалив — пароль створюється заново
gh2.putDirect("key.json", null, "other", VB);
const E = V.create({ repo: REPO, token: () => "test-token", login: () => "e", fetch: gh2.fetch });
assert.equal(await E.status(), "new");
await E.createPassword("новий-пароль-555", false);
assert.equal(await E.status(), "open");
// ---------- історія файла сайту (для звіту «Виконання програм»): дати, сторінки по 100, вміст на той час ----------
const gh3 = createFakeGitHub({ repo: REPO, files: { "index.html": "x" } }), H = V.create({ repo: REPO, token: () => "test-token", login: () => "h", fetch: gh3.fetch });
const stamp = (i) => new Date(Date.UTC(2026, 8, 1, 6, i * 60)).toISOString(); // щогодини від 1 вересня
for (let i = 0; i < 230; i++) { gh3.putDirect("schedule.json", JSON.stringify({ n: i }), "admin", "main", stamp(i)); if (i % 50 === 0) gh3.putDirect("index.html", "y" + i, "admin", "main", stamp(i)); }
const all = await H.siteHistory("schedule.json");
assert.deepEqual([all.length, all[0].at, all[229].at], [230, stamp(229), stamp(0)], "усі сторінки, новіші першими, без змін інших файлів");
const cut = await H.siteHistory("schedule.json", { since: stamp(20), until: stamp(150) });
assert.deepEqual([cut.length, cut[0].at, cut[cut.length - 1].at], [131, stamp(150), stamp(20)], "лише за вказаний час");
const one = await H.siteHistory("schedule.json", { until: stamp(41), limit: 1 });
assert.equal(one.length, 1);
assert.deepEqual(await H.siteJsonAt("schedule.json", one[0].sha), { n: 41 }, "файл таким, яким був тоді");
assert.deepEqual([await H.siteHistory("нема.json"), await H.siteHistory("schedule.json", { until: "2026-08-31T00:00:00Z" })], [[], []]);
console.log("Історія файла сайту — гаразд");
console.log("Усі перевірки варіантів пройдено.");
