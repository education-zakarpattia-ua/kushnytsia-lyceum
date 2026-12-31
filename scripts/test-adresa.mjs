// Адреса сайту. Коли домен змінюють у GitHub (Settings → Pages), GitHub записує його у файл CNAME, і за ним мають піти всі сторінки,
// карта сайту, посилання в Telegram і Viber, а служби Cloudflare — відповідати сторінкам за новою адресою.
// Домен міняємо в окремій копії сайту; справжній сайт, месенджери й Cloudflare не чіпаємо. Запуск: node scripts/test-adresa.mjs
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { createFakeD1 } from "./fake-d1.mjs";
import { loadWorker } from "./fake-messengers.mjs";
const root = path.resolve(new URL("../", import.meta.url).pathname), copy = mkdtempSync(path.join(tmpdir(), "adresa-"));
const test = async (name, fn) => { try { await fn(); console.log("✓ " + name); } catch (e) { console.error("✗ " + name + "\n  " + (e.stack || e)); process.exitCode = 1; } };
const read = (f) => readFileSync(path.join(copy, f), "utf8"), write = (f, t) => writeFileSync(path.join(copy, f), t);
const run = (cmd, args, env = {}) => execFileSync(cmd, args, { cwd: copy, encoding: "utf8", env: { PATH: process.env.PATH, ...env } });
const files = (dir, rx) => readdirSync(dir, { recursive: true }).filter((f) => rx.test(f)).map((f) => path.join(dir, f));

// now — адреса з CNAME, was — та, що на сторінках (щойно домен змінили, сторінки ще кілька хвилин мають стару)
const now = "https://" + readFileSync(path.join(root, "CNAME"), "utf8").trim(), was = /rel="canonical" href="(https:[^"]+)\/"/.exec(readFileSync(path.join(root, "index.html"), "utf8"))[1];
const NEXT = "https://litsei.example.ua", GITHUB = "https://education-zakarpattia-ua.github.io/kushnytsia-lyceum";
cpSync(root, copy, { recursive: true, filter: (f) => !/^(\.git|archive|uploads|calendar|fonts)$/.test(path.relative(root, f)) });
const pages = () => ["index.html", "robots.txt", "sitemap.xml", ...files(path.join(copy, "news"), /index\.html$/).map((f) => path.relative(copy, f))];
const moved = (from, to) => { for (const f of pages()) { const t = read(f); assert.ok(t.includes(to + "/"), f + ": нова адреса"); assert.ok(!t.includes(from + "/"), f + ": стара адреса"); } };

await test("зміна домену в GitHub міняє адресу на всіх сторінках, у robots.txt і sitemap.xml", () => {
  assert.ok(pages().length > 600);
  for (const f of pages()) assert.ok(read(f).includes(was + "/"), f + ": на різних сторінках різні адреси");
  write("CNAME", NEXT.slice(8));                                   // саме так, без нового рядка, його записує GitHub
  run("node", ["scripts/news-pages.mjs"]); moved(was, NEXT);
  assert.match(run("node", ["scripts/news-pages.mjs"]), /файлів змінено: 0;/, "удруге міняти нічого");
  run("python3", ["scripts/build.py"]); moved(was, NEXT);
});

await test("новина в Telegram і Viber веде на нову адресу, а старі новини вдруге не надсилаються", () => {
  write("posts-manual.json", JSON.stringify({ posts: [{ id: "pereizd", title: "Нова новина", text: "Текст", date: new Date().toISOString(), image: "uploads/files/foto.jpg" }] }));
  write("merezha.mjs", `globalThis.fetch = async (url, o = {}) => {
    const b = JSON.parse(o.body), to = new URL(url).host; if (b.text || b.caption) console.log("НАДІСЛАНО " + JSON.stringify([to, b.text || b.caption, b.photo || b.media]));
    return new Response(JSON.stringify({ ok: true, status: 0, name: "Тест", members: [{ id: "1", name: "Тест", role: "superadmin" }] })); };`);
  const out = run("node", ["--import", "./merezha.mjs", "scripts/notify-messengers.mjs"], { TELEGRAM_BOT_TOKEN: "test", TELEGRAM_CHAT_ID: "@test", VIBER_AUTH_TOKEN: "test", SITE_URL: "" });
  const sent = out.split("\n").filter((l) => l.startsWith("НАДІСЛАНО ")).map((l) => JSON.parse(l.slice(10)));
  assert.deepEqual(sent.map((x) => x[0]), ["api.telegram.org", "chatapi.viber.com"], "по одному повідомленню");
  for (const [, text, photo] of sent) { assert.ok(text.includes(NEXT + "/#post-m-pereizd"), text); assert.equal(photo, NEXT + "/uploads/files/foto.jpg"); }
});

await test("без власного домену сторінки ведуть на адресу GitHub", () => {
  rmSync(path.join(copy, "CNAME"));
  run("node", ["scripts/news-pages.mjs"]); moved(NEXT, GITHUB);
  run("python3", ["scripts/build.py"]); moved(NEXT, GITHUB);
});

await test("служби Cloudflare відповідають сторінкам сайту й не відповідають чужим", async () => {
  const code = {}; for (const w of ["stats", "notify", "baza"]) code[w] = await loadWorker(path.join(root, "cloudflare", w + "-worker.js"));
  const ask = (w, origin, env = {}) => code[w].fetch(new Request("https://w.example/data", { method: "OPTIONS", headers: { Origin: origin } }), env, {}).then((r) => r.headers.get("access-control-allow-origin"));
  for (const w in code) {
    assert.equal(await ask(w, now), now, `${w}: адресу з CNAME не дописано в SITES`);
    for (const bad of ["https://example.com", now.replace("https:", "http:"), now + ".example.com", "null"]) assert.notEqual(await ask(w, bad), bad, w + ": " + bad);
    assert.equal(await ask(w, NEXT, { SITE: NEXT }), NEXT, w + ": змінна SITE"); assert.equal(await ask(w, now, { SITE: NEXT }), NEXT, w + ": змінна SITE замінює список");
  }
  // відвідування рахуються лише з нашого сайту
  const DB = createFakeD1(); DB.raw.exec("CREATE TABLE hits (d TEXT, k TEXT, v TEXT, n INTEGER, PRIMARY KEY (d, k, v))");
  const visit = async (origin) => { const jobs = [], r = await code.stats.fetch(new Request("https://w.example/e", { method: "POST", headers: { Origin: origin, "User-Agent": "Mozilla/5.0" }, body: '{"e":[["visit",""]]}' }), { DB }, { waitUntil: (p) => jobs.push(p) }); await Promise.all(jobs); return r.status; };
  assert.equal(await visit("https://example.com"), 403); assert.equal(DB.query("SELECT * FROM hits").length, 0);
  assert.equal(await visit(now), 204); assert.equal(DB.query("SELECT n FROM hits WHERE k = 'visit'")[0].n, 1);
});

await test("адресу сайту не вписано в код: сторінки беруть ту, за якою їх відкрито", () => {
  const list = ["admin", "src", "scripts", "google", "themes"].flatMap((d) => files(path.join(root, d), /\.(js|mjs|py|html|yml|gs|css)$/)).concat(["sw.js", "stats.js"].map((f) => path.join(root, f)));
  assert.ok(list.length > 60);
  for (const f of list) assert.doesNotMatch(readFileSync(f, "utf8"), /kushnytsia-lyceum\.education\./, path.relative(root, f));
});

rmSync(copy, { recursive: true, force: true });
assert.ok(!existsSync(copy));
if (!process.exitCode) console.log("\nУсе гаразд");
