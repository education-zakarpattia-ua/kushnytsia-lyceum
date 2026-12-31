// Повідомлення колегам: зображення в Cloudflare Worker (доступ, розмір, вид, адреси), з яких частин складається повідомлення в Telegram і Viber,
// надсилання на імітації з такими самими обмеженнями, як у справжніх месенджерів, повтор після обриву, список надісланого в журналі й злиття двох версій.
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { createFakeMessengers, loadWorker } from "./fake-messengers.mjs";
const require = createRequire(import.meta.url), root = new URL("../", import.meta.url).pathname;
const Z = require("../admin/zaminy/zaminy.js"), N = require("../admin/zaminy/nadsylannia.js"), M = require("../admin/zaminy/povidomlennia.js");
const test = async (name, fn) => { try { await fn(); console.log("✓ " + name); } catch (e) { console.error("✗ " + name + "\n  " + (e.stack || e)); process.exitCode = 1; } };
const fails = async (p, re) => { try { await p; } catch (e) { assert.match(e.message, re); return e; } assert.fail("мала бути помилка " + re); };

const BASE = "https://lyceum-notify.example.workers.dev", SITE = "https://" + readFileSync(root + "CNAME", "utf8").trim();
const worker = await loadWorker(root + "cloudflare/notify-worker.js");
// сховище R2 у пам'яті
const files = new Map(), env = { IMAGES: { put: async (k, v, o) => { files.set(k, { bytes: new Uint8Array(v), type: o.httpMetadata.contentType }); }, get: async (k) => (files.has(k) ? { arrayBuffer: async () => files.get(k).bytes.slice().buffer } : null) } };
const F = createFakeMessengers({ github: { boss: { push: true }, reader: { pull: true }, stranger: null }, load: (u) => worker.fetch(new Request(u), env) });
globalThis.fetch = F.fetch;
const client = (who = "boss", e = env) => N.client({ url: BASE, token: () => who, fetch: (u, init) => worker.fetch(new Request(u, init), e) });
const jpeg = (n = 5000) => { const b = new Uint8Array(n); b.set([0xff, 0xd8, 0xff, 0xe0]); return new Blob([b], { type: "image/jpeg" }); };
const image = (body, o = {}) => worker.fetch(new Request(BASE + (o.path || "/image"), { method: o.method || "POST", headers: { "Content-Type": "image/jpeg", Origin: SITE, ...(o.who === "" ? {} : { Authorization: "Bearer " + (o.who || "boss") }), ...o.headers }, ...(body ? { body } : {}) }), o.env || env);

await test("Worker: зображення кладе лише той, хто може змінювати сайт", async () => {
  for (const [who, code] of [["", 401], ["unknown", 401], ["reader", 403], ["stranger", 403]]) assert.equal((await image(jpeg(), { who })).status, code, who);
  assert.equal(files.size, 0);
  const r = await image(jpeg());
  assert.equal(r.status, 200); assert.equal(r.headers.get("access-control-allow-origin"), SITE);
  const { url } = await r.json();
  assert.match(url, new RegExp("^" + BASE.replaceAll(".", "\\.") + "/image/[0-9a-f]{32}\\.jpeg$"), "Viber вимагає адресу на .jpeg");
  assert.notEqual((await (await image(jpeg())).json()).url, url, "адреса щоразу інша");
  assert.equal(files.size, 2);
});
await test("Worker: лише JPEG до 1 МБ; без сховища — окрема відповідь", async () => {
  const before = files.size;
  assert.equal((await image(new Blob([new Uint8Array(100)]))).status, 415);
  assert.equal((await image(new Blob(["<svg onload=alert(1)>"]))).status, 415);
  assert.equal((await image(new Blob([]))).status, 415);
  assert.equal((await image(jpeg(1048576))).status, 200);
  assert.equal((await image(jpeg(1048577))).status, 413);
  assert.equal((await image(jpeg(10), { headers: { "Content-Length": "5000000" } })).status, 413);
  assert.equal((await image(jpeg(), { env: {} })).status, 501);
  assert.equal(files.size, before + 1);
  assert.equal((await image(jpeg(), { path: "/image/x" })).status, 404); assert.equal((await image(jpeg(), { path: "/image/" + "0".repeat(32) + ".jpeg" })).status, 404, "у чужу адресу не запишеш");
});
await test("Worker: зображення відкривається за адресою без входу, інше — ні", async () => {
  const { url } = await (await image(jpeg(777))).json(), get = (u, method = "GET", e = env) => worker.fetch(new Request(u, { method }), e);
  const r = await get(url);
  assert.equal(r.status, 200); assert.equal(r.headers.get("content-type"), "image/jpeg"); assert.equal((await r.arrayBuffer()).byteLength, 777);
  assert.equal(r.headers.get("x-content-type-options"), "nosniff"); assert.equal(r.headers.get("x-robots-tag"), "noindex");
  const h = await get(url, "HEAD"); assert.equal(h.status, 200); assert.equal(h.headers.get("content-length"), "777"); assert.equal(h.headers.get("content-type"), "image/jpeg"); assert.equal(await h.text(), "");
  assert.equal((await get(BASE + "/image/" + "0".repeat(32) + ".jpeg")).status, 404);
  assert.equal((await get(url, "GET", {})).status, 404, "сховище від'єднали");
  for (const p of ["/image", "/image/", "/image/../x.jpeg", "/image/list", "/image/" + "A".repeat(32) + ".jpeg"]) { const x = await get(BASE + p); assert.equal(x.status, 404, p); }
  const real = env.IMAGES.get; env.IMAGES.get = () => Promise.reject(new Error("R2")); const log = console.log; console.log = () => {};
  try { assert.equal((await get(url)).status, 500); } finally { env.IMAGES.get = real; console.log = log; }
});

const img = ["a", "b", "c"].map((x) => `https://x.example/${x}.jpeg`), text = (n) => "слово ".repeat(Math.ceil(n / 6)).slice(0, n - 1) + "я";
await test("частини: підпис до зображення, коли текст уміщується; довший — окремо й перед зображенням", async () => {
  assert.deepEqual(M.parts("viber", { title: " Тема ", text: " Текст\n" }), [{ text: "Тема\n\nТекст", bold: 4, card: 1 }]);
  assert.deepEqual(M.parts("viber", { text: "Лише текст" }), [{ text: "Лише текст", bold: 0, card: 1 }]);
  assert.deepEqual(M.parts("viber", { title: "Лише тема" }), [{ text: "Лише тема", bold: 9, card: 1 }]);
  assert.deepEqual(M.parts("viber", { title: "Т", img: img.slice(0, 1) }), [{ text: "Т", bold: 1, img: [img[0]] }]);
  assert.deepEqual(M.parts("viber", { img }), img.map((x) => ({ img: [x] })), "Viber — по одному");
  assert.deepEqual(M.parts("telegram", { img }), [{ img }], "Telegram — разом");
  assert.deepEqual(M.parts("telegram", { title: "", text: "" }), []);
  for (const [kind, cap] of [["viber", 768], ["telegram", 1024]]) {
    const fit = M.parts(kind, { text: text(cap), img: img.slice(0, 1) }), over = M.parts(kind, { text: text(cap + 1), img: img.slice(0, 1) });
    assert.equal(fit.length, 1, kind); assert.equal(fit[0].text.length, cap);
    assert.equal(over.length, 2, kind); assert.equal(over[0].text.length, cap + 1); assert.ok(!over[0].img && !over[1].text);
  }
  const lines = Array.from({ length: 400 }, (_, i) => `${i + 1}. рядок довгого повідомлення`).join("\n"), tg = M.parts("telegram", { title: "Довге", text: lines });
  assert.ok(tg.length > 1 && tg.every((p) => p.text.length <= 4096)); assert.equal(tg.map((p) => p.text).join("\n"), "Довге\n\n" + lines); assert.deepEqual(tg.map((p) => p.bold), [5, ...tg.slice(1).map(() => 0)]);
});
await test("що не можна надіслати", async () => {
  assert.match(M.problem({ title: " ", text: "\n" }), /Напишіть текст або додайте зображення/);
  for (const ok of [{ title: "Т" }, { text: "Т" }, { img: img.slice(0, 1) }, { title: "т".repeat(M.MAX.title), text: "т".repeat(M.MAX.text), img: Array(M.MAX.images).fill(img[0]) }]) assert.equal(M.problem(ok), "");
  assert.match(M.problem({ title: "т".repeat(151) }), /Тема задовга: 151/); assert.match(M.problem({ text: "т".repeat(10001) }), /Текст задовгий: 10001/); assert.match(M.problem({ img: Array(6).fill(img[0]) }), /до 5/);
});

const vb = { token: F.vbToken, from: "vb-owner=" }, tg = { token: F.tgToken, chat: "-100111", title: "Вчителі" };
F.tg.chats.set("-100111", {});
await test("Viber: зображення з підписом, решта — без; довгий текст; канал забув адресу", async () => {
  const urls = [await client().image(jpeg()), await client().image(jpeg())];
  await client().post("viber", vb, M.parts("viber", { title: "Тема", text: "Текст", img: urls }));
  assert.deepEqual(F.vb.messages, [{ photo: urls[0], text: "Тема\n\nТекст" }, { photo: urls[1], text: "" }]);
  assert.equal(F.vb.hook, BASE + "/hook", "адресу зареєстровано саму");
  F.vb.hook = ""; F.vb.messages.length = 0;
  await client().post("viber", vb, M.parts("viber", { title: "Тема", text: text(2000), img: urls.slice(0, 1) }));
  assert.deepEqual(F.vb.messages, ["Тема\n\n" + text(2000), { photo: urls[0], text: "" }]);
  await fails(client().post("viber", vb, [{ text: "х", img: ["https://x.example/немає.jpeg"] }]), /Viber не прийняв зображення/);
  await fails(client().post("viber", vb, [{ text: "х", img: [urls[0].replace(".jpeg", ".png")] }]), /Viber не прийняв зображення/);
});
await test("Telegram: тема жирна, фото з підписом, альбом, картка посилання", async () => {
  const urls = [await client().image(jpeg()), await client().image(jpeg()), await client().image(jpeg())], send = (m) => client().post("telegram", tg, M.parts("telegram", m)), last = () => F.tg.messages.at(-1);
  const r = await send({ title: "Нарада 🎓", text: "О 14:30 <b>*_" });
  assert.equal(r.id, "-100111/" + last().message_id); assert.equal(last().text, "Нарада 🎓\n\nО 14:30 <b>*_"); assert.equal(last().bold, "Нарада 🎓"); assert.equal(last().preview, true);
  await send({ title: "Фото", text: "підпис", img: urls.slice(0, 1) }); assert.deepEqual([last().photos, last().text, last().bold], [urls.slice(0, 1), "Фото\n\nпідпис", "Фото"]);
  await send({ img: urls }); assert.deepEqual([last().photos, last().text], [urls, ""]);
  const n = F.tg.messages.length; await send({ title: "Довге", text: text(1500), img: urls }); assert.equal(F.tg.messages.length, n + 2); assert.deepEqual([last().photos, last().text], [urls, ""]); assert.equal(F.tg.messages.at(-2).bold, "Довге");
  await fails(client().post("telegram", tg, [{ img: ["https://x.example/немає.jpeg"] }]), /не зміг узяти зображення/); await fails(client().post("telegram", tg, [{ img: ["https://x.example/1.jpeg", urls[0]] }]), /не зміг узяти зображення/);
  F.tg.chats.set("-5", { to: "-100555" }); F.tg.chats.set("-100555", {});
  assert.equal((await client().post("telegram", { ...tg, chat: "-5" }, M.parts("telegram", { title: "Т", text: text(1500), img: urls.slice(0, 1) }))).chat, "-100555", "група стала супергрупою"); assert.equal(last().chat, "-100555");
});
await test("обрив посередині: відомо, скільки надійшло; повтор надсилає лише решту", async () => {
  const urls = [await client().image(jpeg()), await client().image(jpeg())], P = M.parts("viber", { title: "Т", text: "х", img: urls });
  F.vb.messages.length = 0; F.vb.fail = 1;
  const e = await fails(client().post("viber", vb, P), /забагато повідомлень/); assert.equal(e.done, 1);
  F.vb.fail = 0; await client().post("viber", vb, P, e.done);
  assert.deepEqual(F.vb.messages.map((m) => m.photo), urls);
  assert.equal((await fails(client("reader").post("viber", vb, P), /право змінювати сайт/)).done, 0);
});
await test("зображення: стара служба, немає сховища, немає входу, завелике", async () => {
  assert.equal((await fails(client("boss", {}).image(jpeg()), /ще не приймає зображень/)).code, "noimage");
  const old = N.client({ url: BASE, token: () => "boss", fetch: async () => new Response('{"error":404}', { status: 404 }) }); await fails(old.image(jpeg()), /ще не приймає зображень/);
  assert.equal((await fails(client("").image(jpeg()), /Увійдіть ще раз/)).code, "auth"); await fails(client("reader").image(jpeg()), /право змінювати сайт/); await fails(client().image(jpeg(2e6)), /завелике/);
});

const at = (n) => new Date(Date.UTC(2027, 0, 20, 8, n)).toISOString(), rec = (t) => ({ by: "zavuch", via: "viber", title: t });
await test("журнал: порядок, сміття відкидається, останні 50, на сайт не потрапляє", async () => {
  let J = Z.normalize(M.add(Z.empty(), at(1), { by: "zavuch", via: "viber", title: "Тема", text: " Текст ", img: [img[0], "javascript:alert(1)", 5] }));
  assert.deepEqual(J.messages, { [at(1)]: { by: "zavuch", via: "viber", title: "Тема", text: "Текст", img: [img[0]] } });
  J = Z.normalize({ ...J, messages: { ...J.messages, вчора: rec("х"), [at(2)]: { via: "viber" }, [at(3)]: { title: "без адресата" }, [at(4)]: "рядок", [at(0)]: rec("Раніше") } });
  assert.deepEqual(Object.keys(J.messages), [at(0), at(1)]); assert.deepEqual(M.list(J).map((x) => x.title), ["Тема", "Раніше"]); assert.equal(M.list(J)[0].at, at(1));
  assert.deepEqual(M.list(Z.empty()), []); assert.equal(Z.normalize({ messages: null }).messages, undefined);
  for (let i = 10; i < 70; i++) J = M.add(J, at(i), rec("№ " + i)); J = Z.normalize(J);
  assert.equal(Object.keys(J.messages).length, M.KEEP); assert.equal(M.list(J)[0].title, "№ 69"); assert.equal(M.list(J).at(-1).title, "№ 20");
  assert.ok(!JSON.stringify(Z.publicData(J, "2027-01-20")).includes("№"));
});
await test("журнал: двоє надсилали одночасно — лишаються обидва записи", async () => {
  const base = Z.normalize(M.add(Z.empty(), at(1), rec("Спільне"))), mine = M.add(base, at(2), rec("Моє")), theirs = M.add(base, at(3), rec("Колеги"));
  assert.deepEqual(M.list(Z.merge3(base, mine, theirs)).map((x) => x.title), ["Колеги", "Моє", "Спільне"]);
  const again = M.add(mine, at(2), { ...rec("Моє"), via: "telegram,viber" }); assert.deepEqual(Z.merge3(mine, again, theirs).messages[at(2)], again.messages[at(2)], "запис не розпадається на частини");
});
console.log(process.exitCode ? "\nЄ помилки." : "\nУсі перевірки повідомлень колегам пройдено.");
