// Надсилання замін учителям: доступ і заборони в Cloudflare Worker, звернення до Telegram і Viber (на імітації), що вважається зміною
// після надсилання, текст оновлення, застарілі повідомлення, злиття двох версій журналу. Очікуване рахується окремо від програми.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { createFakeMessengers, loadWorker } from "./fake-messengers.mjs";
const require = createRequire(import.meta.url), root = new URL("../", import.meta.url).pathname;
const Z = require("../admin/zaminy/zaminy.js"), N = require("../admin/zaminy/nadsylannia.js");
const read = (f) => JSON.parse(readFileSync(root + f, "utf8"));
const T = read("schedule.json"), ctx = Z.prepare(T, read("staff.json"), read("classes.json"));
const test = async (name, fn) => { try { await fn(); console.log("✓ " + name); } catch (e) { console.error("✗ " + name + "\n  " + (e.stack || e)); process.exitCode = 1; } };

const SITE = "https://" + readFileSync(root + "CNAME", "utf8").trim(), BASE = "https://lyceum-notify.example.workers.dev";
const F = createFakeMessengers({ github: { boss: { push: true }, reader: { push: false, pull: true }, stranger: null } });
const worker = await loadWorker(root + "cloudflare/notify-worker.js");
globalThis.fetch = F.fetch;
const logs = [], realLog = console.log;
const go = async (path, o = {}) => {
  console.log = (...a) => logs.push(a.join(" "));
  try { return await worker.fetch(new Request(BASE + path, { method: o.method || "POST", headers: { "Content-Type": "application/json", Origin: o.origin || SITE, ...(o.who === undefined ? { Authorization: "Bearer boss" } : o.who ? { Authorization: "Bearer " + o.who } : {}) }, ...(o.method && o.method !== "POST" ? {} : { body: o.raw === undefined ? JSON.stringify({ token: o.token || F.tgToken, body: o.body || {} }) : o.raw }) }), {}); }
  finally { console.log = realLog; }
};
const client = (who = "boss") => N.client({ url: BASE, token: () => who, fetch: (u, init) => worker.fetch(new Request(u, init), {}) });
const fails = async (p, re) => { try { await p; } catch (e) { assert.match(e.message, re); return e; } assert.fail("мала бути помилка " + re); };

await test("Worker: пускає лише тих, хто може змінювати сайт", async () => {
  assert.equal((await go("/telegram/getMe", { who: "" })).status, 401);
  assert.equal((await go("/telegram/getMe", { who: "unknown" })).status, 401);
  assert.equal((await go("/telegram/getMe", { who: "reader" })).status, 403);
  assert.equal((await go("/telegram/getMe", { who: "stranger" })).status, 403);
  assert.ok(!F.calls.some((c) => /telegram|viber/.test(c.url)), "без доступу до месенджера звернень не було");
  const r = await go("/telegram/getMe");
  assert.equal(r.status, 200);
  assert.equal(r.headers.get("access-control-allow-origin"), SITE);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.equal((await r.json()).result.username, "zaminy_test_bot");
  const n = F.calls.filter((c) => /github/.test(c.url)).length;
  await go("/telegram/getMe");
  assert.equal(F.calls.filter((c) => /github/.test(c.url)).length, n, "доступ пам'ятається 10 хвилин");
});
await test("Worker: лише потрібні методи, правильні токени й розумний розмір", async () => {
  const before = F.calls.length;
  for (const p of ["/telegram/deleteWebhook", "/telegram/setWebhook", "/telegram/getMe/x", "/viber/broadcast_message", "/facebook/post", "/__proto__/x", "/constructor/name", "/"]) assert.equal((await go(p)).status, 404, p);
  for (const token of ["", "abc", F.tgToken + "/../x", F.tgToken + "?a=1"]) assert.equal((await go("/telegram/getMe", { raw: JSON.stringify({ token, body: {} }) })).status, 400, token);
  for (const raw of ["", "{", "null", "[]"]) assert.equal((await go("/telegram/getMe", { raw })).status, 400, raw);
  assert.ok([400, 413].includes((await go("/telegram/sendMessage", { body: { text: "x".repeat(50000) } })).status));
  assert.equal(F.calls.length, before, "жодного зайвого звернення");
  assert.equal((await go("/telegram/getMe", { method: "GET" })).status, 404);
  assert.equal((await go("/", { method: "GET" })).status, 200);
  assert.equal((await go("/hook")).status, 200);
  const o = await go("/telegram/getMe", { method: "OPTIONS", who: "" });
  assert.equal(o.status, 204);
  assert.match(o.headers.get("access-control-allow-headers"), /Authorization, Content-Type/);
});
await test("Worker: відмову Telegram не плутає з відмовою в доступі, токен не потрапляє в журнал", async () => {
  const r = await go("/telegram/getMe", { token: "9999999999:" + "A".repeat(35) });
  assert.equal(r.status, 200);
  assert.equal((await r.json()).error_code, 401);
  const real = globalThis.fetch;
  globalThis.fetch = (u, i) => (/telegram/.test(u) ? Promise.reject(new TypeError("не вдалося з'єднатися з " + u)) : real(u, i));
  const down = await go("/telegram/sendMessage", { body: { chat_id: -1, text: "x" } });
  globalThis.fetch = real;
  assert.equal(down.status, 502);
  assert.ok(logs.length && !logs.join("\n").includes(F.tgToken), logs.join("\n"));
});

// ---------- Telegram і Viber ----------
const up = (chat, more = {}) => ({ update_id: 1, message: { message_id: 1, chat, ...more } }), member = (chat, status) => ({ update_id: 2, my_chat_member: { chat, new_chat_member: { status } } });
await test("Telegram: групи, у яких є бот", async () => {
  F.tg.updates = [up({ id: 5, type: "private", first_name: "Хтось" }), member({ id: -100111, type: "supergroup", title: "Вчителі ліцею" }, "member"), member({ id: -7, type: "group", title: "Старша школа" }, "member"),
    member({ id: -8, type: "group", title: "Колишня" }, "member"), member({ id: -8, type: "group", title: "Колишня" }, "kicked"), up({ id: -7, type: "group", title: "Старша школа" }, { migrate_to_chat_id: -100777 }),
    { update_id: 9, channel_post: { chat: { id: -100222, type: "channel", title: "Новини", username: "news" } } }];
  assert.deepEqual(await client().chats(F.tgToken), [{ id: "-100111", title: "Вчителі ліцею", channel: false, open: false }, { id: "-100777", title: "Старша школа", channel: false, open: false }, { id: "-100222", title: "Новини", channel: true, open: true }]);
  assert.equal(await client().bot(F.tgToken), "zaminy_test_bot");
  F.tg.chats.set("-100111", { count: 46 });
  assert.equal(await client().members(F.tgToken, "-100111"), 46);
  F.tg.webhook = true; await fails(client().chats(F.tgToken), /окремого бота/); F.tg.webhook = false;
});
const tgCfg = { token: F.tgToken, chat: "-100111", title: "Вчителі ліцею" };
await test("Telegram: надсилання, довгий текст, група стала супергрупою, зрозумілі помилки", async () => {
  const r = await client().send("telegram", tgCfg, "Текст\nдругий рядок");
  assert.deepEqual(r, { id: "-100111/100", chat: "-100111" });
  assert.deepEqual(F.tg.messages.at(-1), { message_id: 100, chat: "-100111", text: "Текст\nдругий рядок", preview: false });
  const long = Array.from({ length: 300 }, (_, i) => `${i + 1}) рядок із замінами на урок у класі`).join("\n"), n = F.tg.messages.length;
  assert.equal((await client().send("telegram", tgCfg, long)).id, "");
  const parts = F.tg.messages.slice(n).map((m) => m.text);
  assert.ok(parts.length > 1 && parts.every((p) => p.length <= 4096));
  assert.equal(parts.join("\n"), long);
  F.tg.chats.set("-5", { to: "-100555" }); F.tg.chats.set("-100555", {});
  assert.equal((await client().send("telegram", { ...tgCfg, chat: "-5" }, "Після перетворення")).chat, "-100555");
  assert.equal(F.tg.messages.at(-1).chat, "-100555");
  F.tg.chats.set("-9", { kicked: true });
  await fails(client().send("telegram", { ...tgCfg, chat: "-9" }, "х"), /вилучено/);
  await fails(client().send("telegram", { ...tgCfg, chat: "-404" }, "х"), /не може писати/);
  await fails(client().send("telegram", { ...tgCfg, token: "1111111111:" + "B".repeat(35) }, "х"), /не прийняв токен/);
  F.tg.wait = 17; await fails(client().send("telegram", tgCfg, "х"), /зачекати 17 с/); F.tg.wait = 0;
  await fails(client("reader").send("telegram", tgCfg, "х"), /право змінювати сайт/);
  assert.equal((await fails(client("").send("telegram", tgCfg, "х"), /Увійдіть ще раз/)).code, "auth");
  await fails(N.client({ url: BASE, token: () => "boss", fetch: () => Promise.reject(new TypeError("x")) }).send("telegram", tgCfg, "х"), /Сервіс надсилання недоступний/);
});
await test("Viber: канал, реєстрація адреси, надсилання", async () => {
  const c = await client().channel(F.vbToken);
  assert.deepEqual(c, { title: "Вчителі ліцею", from: "vb-owner=", count: 41 });
  assert.equal(F.vb.hook, "", "сама перевірка маркера в каналі нічого не змінює");
  await client().hook(F.vbToken);
  assert.equal(F.vb.hook, BASE + "/hook");
  await client().send("viber", { token: F.vbToken, from: c.from }, "Заміни");
  F.vb.hook = ""; // Viber забув адресу — реєструємо знову й повторюємо
  await client().send("viber", { token: F.vbToken, from: c.from }, "Ще раз");
  assert.deepEqual(F.vb.messages, ["Заміни", "Ще раз"]);
  await fails(client().channel("x".repeat(50)), /не прийняв маркер/);
  const m = F.vb.members; F.vb.members = [{ id: "1", role: "participant" }]; await fails(client().channel(F.vbToken), /не знайдено адміністратора/); F.vb.members = m;
});

// ---------- що змінилося після надсилання ----------
const D = "2027-01-21", D2 = "2027-01-22", today = "2027-01-20", now = 14 * 60, plan = Z.dayPlan(T, D);
const busy = [...plan.byT.entries()].filter(([t, l]) => l.length >= 4 && !l.some((x) => x.joint && x.joint.length)).map(([t]) => t).sort((a, b) => a.localeCompare(b, "uk"));
const [A1, A2] = busy, base = (() => { let j = Z.normalize({ absences: [{ id: "a1", t: A1, from: D, to: D2, why: "лікарняний" }, { id: "a2", t: A2, from: D, to: D }] }); for (const d of [D, D2]) j = Z.autoAssign(ctx, j, d).journal; return Z.normalize(j); })();
const o = { today, now }, keyOf = (r) => `${r.c}|${r.n}|${r.was}`, rowsOf = (J, d) => Z.rowsFor(ctx, J, d), mark = (J, days, m) => Z.normalize(N.withMark(ctx, J, days, { at: "2027-01-20T12:00:00.000Z", by: "zavuch", via: "telegram", id: "-100111/50", ...m }, o));
const reason = (t) => assert.ok(!/лікарняний/.test(t), "причини відсутності в тексті немає");
await test("перше надсилання: повний список без позначок", () => {
  const st = N.stateOf(ctx, base, D), t = N.dayText(ctx, base, D);
  assert.ok(st.isNew && st.n >= 8 && !st.open && !st.changed);
  assert.equal(t, Z.shareText(ctx, base, D)); reason(t);
  assert.ok(!/❗|Оновлено/.test(t));
  assert.equal(N.dayText(ctx, base, D, { extra: "Чергування: вхід — Хтось." }), t + "\n\nЧергування: вхід — Хтось.");
  const sent = mark(base, [D]);
  assert.equal(N.stateOf(ctx, sent, D).changed, 0);
  assert.equal(N.stateOf(ctx, sent, D).isNew, false);
  assert.equal(N.dayText(ctx, sent, D), t, "без змін — той самий список");
});
await test("оновлення: позначено саме змінені уроки, скасоване — окремо", () => {
  const sent = mark(base, [D]), rows = rowsOf(sent, D), [r1, r2, r3] = [rows.find((r) => r.was === A1), rows.filter((r) => r.was === A1)[1], rows.filter((r) => r.was === A1)[2]];
  // r1 — інший вчитель, r2 — урок не проводиться, r3 — заміну знято; другий відсутній повернувся
  const other = Z.candidates(ctx, sent, r1, Z.dayPlan(T, D)).find((c) => c.t !== r1.item.t).t;
  let j = Z.setItem(sent, Z.makeItem(r1, { t: other })); j = Z.setItem(j, Z.makeItem(r2, { x: 1 })); j = Z.setItem(j, Z.makeItem(r3, { t: "" }));
  j = Z.normalize({ ...j, absences: j.absences.filter((a) => a.t !== A2), items: j.items.filter((i) => i.was !== A2) });
  const back = rows.filter((r) => r.was === A2), st = N.stateOf(ctx, j, D), t = N.dayText(ctx, j, D), lines = t.split("\n");
  assert.equal(st.changed, 2 + 1 + back.length);
  assert.equal(lines[0], "Оновлено: заміни уроків на четвер, 21 січня (❗ — зміни):");
  const hot = lines.filter((l) => l.startsWith("❗ "));
  assert.equal(hot.length, 2);
  assert.ok(hot.some((l) => l.startsWith(`❗ ${r1.n} урок · ${r1.cn}`) && l.includes(Z.shortName(other))), hot.join("|"));
  assert.ok(hot.some((l) => l.startsWith(`❗ ${r2.n} урок · ${r2.cn}`) && /не проводиться/.test(l)));
  assert.ok(N.dayText(ctx, Z.setItem(sent, Z.makeItem(r2, { x: 1, note: "клас відпустити" })), D).includes(`урок не проводиться (${Z.shortName(A1)}); клас відпустити`), "примітка до непроведеного уроку теж у тексті");
  const at = lines.indexOf("Скасовано:"), gone = lines.slice(at + 1).filter(Boolean);
  assert.ok(at > 0 && gone.length === 1 + back.length);
  assert.ok(gone.includes(`${r3.n} урок · ${r3.cn} — ${Z.shortName(r3.item.t)} не замінює, нової заміни ще немає`), gone.join("|"));
  for (const r of back) assert.ok(gone.includes(`${r.n} урок · ${r.cn} — ${Z.shortName(r.item.t)} не замінює, урок за розкладом (${Z.shortName(A2)})`), gone.join("|"));
  // усі уроки, що лишилися із замінами, — у списку рівно по разу
  assert.equal(lines.filter((l) => /^(❗ )?\d+ урок · /.test(l)).length - gone.length, rowsOf(j, D).filter((r) => r.item).length);
  assert.equal(N.dayText(ctx, j, D, { full: true }), Z.shareText(ctx, j, D));
  reason(t);
});
await test("усі заміни скасовано; змінився лише рядок про чергування; примітка — теж зміна", () => {
  const sent = mark(base, [D]), none = Z.normalize({ ...sent, absences: [], items: [] }), t = N.dayText(ctx, none, D);
  assert.match(t, /^Оновлено: замін на четвер, 21 січня більше немає\.\n\nСкасовано:\n/);
  assert.equal(t.split("\n").length, 3 + rowsOf(base, D).length);
  assert.equal(N.stateOf(ctx, sent, D, "Чергування: вхід — Хтось.").changed, 1);
  const r = rowsOf(sent, D)[0];
  assert.equal(N.stateOf(ctx, Z.setItem(sent, { ...r.item, note: "у кабінеті 12" }), D).changed, 1);
  assert.equal(N.stateOf(ctx, Z.setItem(sent, { ...r.item, auto: 1 }), D).changed, 0, "спосіб підбору вчителів не цікавить");
});
await test("які дні пропонувати: нові й змінені, без минулих, канікул і недороблених", () => {
  const days = (J, x) => N.pending(ctx, J, { ...o, ...x }).map((p) => p.d + (p.on ? "+" : "-"));
  assert.deepEqual(days(base), [D + "+", D2 + "+"]);
  assert.deepEqual(days(mark(base, [D])), [D2 + "+"]);
  assert.deepEqual(days(mark(base, [D, D2])), []);
  assert.deepEqual(days(base, { today: "2027-01-10" }), [D + "-", D2 + "-"], "до дня більше тижня — лише показати");
  const r = rowsOf(base, D)[0], open = Z.setItem(base, Z.makeItem(r, { t: "" }));
  assert.deepEqual(days(open), [D + "-", D2 + "+"], "є урок без заміни");
  const end = Z.bellsOn(T, D).at(-1)[1].split(":").reduce((a, x) => a * 60 + +x, 0);
  assert.deepEqual(days(base, { today: D, now: end }), [D + "+", D2 + "+"]);
  assert.deepEqual(days(base, { today: D, now: end + 1 }), [D2 + "+"], "сьогоднішні уроки скінчилися");
  assert.deepEqual(days(base, { today: "2027-01-23" }), []);
  const cleared = Z.normalize({ ...mark(base, [D, D2]), absences: [], items: [] });
  assert.deepEqual(days(cleared), [D + "+", D2 + "+"], "про скасування теж треба повідомити");
  const hol = Z.normalize({ ...base, items: [{ ...base.items[0], d: "2027-03-30" }] });
  assert.deepEqual(days(hol), []);
});
await test("застарілі повідомлення в групі", () => {
  const J0 = Z.normalize({ ...base, messenger: { telegram: tgCfg } }), two = mark(J0, [D, D2]), r = rowsOf(two, D)[0], ch = Z.setItem(two, Z.makeItem(r, { x: 1 }));
  assert.deepEqual(N.outdated(ctx, mark(J0, [D]), [D], o), [{ id: "-100111/50", text: "Заміни уроків на четвер, 21 січня: список змінено, дивіться новий нижче." }]);
  assert.deepEqual(N.outdated(ctx, ch, [D], o), [{ id: "-100111/50", text: `Заміни уроків на четвер, 21 січня: список змінено, дивіться новий нижче.\n\n${Z.shareText(ctx, two, D2)}` }]);
  const r2 = rowsOf(two, D2)[0], both = Z.setItem(ch, Z.makeItem(r2, { x: 1 }));
  assert.deepEqual(N.outdated(ctx, both, [D], o), [], "другий день теж змінився, але не надсилається — повідомлення лишаємо");
  assert.equal(N.outdated(ctx, both, [D, D2], o).length, 1);
  assert.deepEqual(N.outdated(ctx, mark(J0, [D], { id: "-7/50" }), [D], o), [], "повідомлення в іншій групі не чіпаємо");
  assert.deepEqual(N.outdated(ctx, mark(J0, [D], { id: "", via: "copy" }), [D], o), []);
});
await test("журнал: розділи зберігаються, сміття відкидається, минуле стискається, злиття — цілими записами", () => {
  const J = mark(Z.normalize({ ...base, messenger: { telegram: { ...tgCfg, bot: "b", zzz: 1 }, viber: { token: F.vbToken, from: "vb-owner=", title: "К" }, auto: true } }), [D]);
  assert.deepEqual(J.messenger, { telegram: { token: F.tgToken, chat: "-100111", title: "Вчителі ліцею", bot: "b" }, viber: { token: F.vbToken, from: "vb-owner=", title: "К" }, auto: 1 });
  assert.equal(JSON.stringify(Z.normalize(JSON.parse(JSON.stringify(J)))), JSON.stringify(J));
  assert.equal(Z.normalize({ messenger: { telegram: { token: "x", chat: "1" }, viber: {}, auto: 1 } }).messenger, undefined);
  assert.equal(Z.normalize({ sent: { "2027-01-21": { by: "x" }, "сміття": { at: "1" } } }).sent, undefined);
  assert.ok(!("messenger" in base) && !("sent" in base), "без налаштування журнал не змінюється");
  const later = Z.normalize(N.withMark(ctx, J, [D2], { at: "2027-01-22T06:00:00.000Z", by: "zavuch", via: "copy" }, { today: D2 }));
  assert.deepEqual(later.sent[D], { at: "2027-01-20T12:00:00.000Z", by: "zavuch", via: "telegram" });
  assert.ok(later.sent[D2].k && later.sent[D2].via === "copy");
  assert.equal(N.withMark(ctx, J, [], {}, { today: "2027-03-23" }).sent[D], undefined, "через 60 днів запис прибирається");
  // двоє одночасно: я надіслав день D, колега — змінив заміну й підключив іншу групу
  const mine = mark(J, [D2], { id: "-100111/77" }), r = rowsOf(J, D)[0], theirs = Z.normalize({ ...Z.setItem(J, Z.makeItem(r, { x: 1 })), messenger: { ...J.messenger, telegram: { token: "2222222222:" + "C".repeat(35), chat: "-3", title: "Інша" } } }), m = Z.merge3(J, mine, theirs);
  assert.deepEqual(m.sent[D2], mine.sent[D2]); assert.deepEqual(m.sent[D], J.sent[D]);
  assert.deepEqual(m.messenger.telegram, theirs.messenger.telegram); assert.deepEqual(m.messenger.viber, J.messenger.viber);
  assert.equal(N.stateOf(ctx, m, D).changed, 1, "зміну колеги після надсилання видно");
  const a = mark(J, [D], { id: "-1/1" }), b = Z.normalize(N.withMark(ctx, theirs, [D], { at: "2027-01-20T13:00:00.000Z", by: "other", via: "viber" }, o));
  assert.deepEqual(Z.merge3(J, a, b).sent[D], a.sent[D], "запис про день не змішується з чужим");
});
await test("день тижня після «на» — у знахідному відмінку", () => {
  assert.deepEqual(["18", "19", "20", "21", "22", "23", "24"].map((x) => Z.dateOn("2027-01-" + x).split(",")[0]), ["понеділок", "вівторок", "середу", "четвер", "п'ятницю", "суботу", "неділю"]);
  assert.equal(Z.dateOn("2027-01-20", true), "середу, 20 січня 2027 р.");
  assert.match(Z.shareText(ctx, base, "2027-01-20"), /^Заміни уроків на середу, 20 січня:/);
  assert.ok(JSON.stringify(Z.docDay(ctx, base, D2, { school: "Ліцей" })).includes("на п'ятницю, 22 січня 2027 р."));
});
console.log(process.exitCode ? "\nЄ помилки." : "\nУсі перевірки надсилання вчителям пройдено.");
