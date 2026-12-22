// Усі новини ліцею в адмін-панелі («Новини»): кожна новина — окремий файл data/news/<назва>.json.
//   • новини з Facebook (файли <номер допису>.json, поле num) з'являються самі після синхронізації:
//     заголовок — перше речення допису, текст — решта (scripts/headline.mjs); якщо допис змінили у Facebook, а тут його не редагували,
//     текст оновлюється; видалений файл = прибрати новину (номер іде в data/fb-hidden.json,
//     наступна синхронізація прибирає допис і фото з posts.json);
//   • новини старого сайту (файли old-<номер>.json, поле old) — з news-archive.json, так само: правки зберігаються,
//     видалений файл = прибрати новину; новину, яка вже є з Facebook (той самий текст), окремо не додаємо;
//   • новини, створені в адмін-панелі (без num і old), збираються в posts-manual.json — його показує сайт
//     і читає scripts/notify-messengers.mjs;
//   • data/fb-edits.json — зведення правок новин з Facebook і старого сайту для сайту (лише змінене, сховані й видалені).
// data/fb-seen.json — службовий список дописів, для яких файл уже створювався (щоб відрізнити видалений файл від нового допису).
// Запуск: node scripts/news.mjs (автоматично — після синхронізації з Facebook і після збереження в адмін-панелі).

import { readFile, writeFile, readdir, mkdir, unlink } from "node:fs/promises";
import path from "node:path";
import { headline } from "./headline.mjs";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const dir = path.join(root, "data", "news");
const read = async (f, d) => { try { return JSON.parse(await readFile(path.join(root, f), "utf8")); } catch { return d; } };
const str = (x) => String(x ?? "").trim();
let changes = 0;
async function save(file, obj, indent = 1) {
  const text = JSON.stringify(obj, null, indent) + "\n";
  const old = await readFile(file, "utf8").catch(() => null);
  if (old === null || JSON.stringify(JSON.parse(old)) !== JSON.stringify(obj)) { await writeFile(file, text); changes++; }
}

// так само, як сайт ділить допис: перше речення — заголовок, решта — текст
function split(text) {
  const lines = str(text).split(/\n+/), h = headline(lines.shift());
  return { title: h.title, text: [h.rest, ...lines.map(str)].filter(Boolean).join("\n\n") };
}
const numOf = (id) => String(id).split("_").pop();
const photos = (x) => (Array.isArray(x) ? x : []).map((g) => str(g && typeof g === "object" ? g.photo : g)).filter(Boolean);
const docs = (x) => (Array.isArray(x) ? x : []).filter((d) => d && str(d.file)).map((d) => ({ title: str(d.title) || "Документ", file: str(d.file) }));

const archive = ((await read("news-archive.json", {})).posts || []).filter((a) => a && a.id && a.title);
const posts = ((await read("posts.json", {})).posts || []).filter((p) => p && p.id && !p.sample && !p.legacy);
const seen = new Set((await read("data/fb-seen.json", {})).items || []);
const hiddenDoc = await read("data/fb-hidden.json", { items: [] });
const overrides = await read("data/fb-overrides.json", { items: [] });
await mkdir(dir, { recursive: true });
// перенесення зі старої папки data/fb-news (до об'єднання новин)
const oldDir = path.join(root, "data", "fb-news");
for (const f of await readdir(oldDir).catch(() => [])) {
  if (f.endsWith(".json")) { await writeFile(path.join(dir, f), await readFile(path.join(oldDir, f))); changes++; }
  await unlink(path.join(oldDir, f));
}

const files = {};
for (const f of await readdir(dir)) {
  if (!f.endsWith(".json")) continue;
  try { files[f.slice(0, -5)] = JSON.parse(await readFile(path.join(dir, f), "utf8")); } catch { console.log(`Не вдалося прочитати ${f} — пропускаю.`); }
}

// перенесення старих правок FB-дописів (адмін-панель → «Редагування новин…») у файли
// (для новин старого сайту — за #post-old-N, old-N або адресою новини на старому сайті …-N)
const overFor = (o, num) => {
  const s = str(o && o.post);
  if (!s) return false;
  if (num.startsWith("old-")) { const m = /old-(\d+)/.exec(s) || (/ucoz/.test(s) ? /-(\d+)\/?(?:[?#].*)?$/.exec(s) : null); return !!m && "old-" + m[1] === num; }
  return num.length > 8 && s.includes(num);
};
const oldEdit = (num) => (overrides.items || []).find((o) => overFor(o, num));

const edits = [], hidden = [], deleted = [];
const present = new Set();
// одна новина з джерела (Facebook або старий сайт): src — як у джерелі, extra — службові поля
async function one(num, src, date, extra) {
  present.add(num);
  let f = files[num];
  if (!f) {
    if (seen.has(num)) { deleted.push(num); return; } // файл видалили в адмін-панелі
    f = { title: src.title, text: src.text, image: "", gallery: [], files: [], pinned: false, hide: false };
  } else {
    // новину змінили в джерелі: оновлюємо те, чого не редагували вручну
    const ot = extra.num ? f.fb_title : f.src_title, ox = extra.num ? f.fb_text : f.src_text;
    if (str(f.title) === str(ot)) f.title = src.title;
    if (str(f.text) === str(ox)) f.text = src.text;
  }
  // правка, зроблена через старий список «Редагування новин…», переноситься сюди
  const o = oldEdit(num);
  if (o) {
    if (str(o.title)) f.title = str(o.title);
    if (str(o.text)) f.text = str(o.text);
    if (str(o.image)) f.image = str(o.image);
    if (o.pinned) f.pinned = true;
    if (o.hide) f.hide = true;
  }
  f = { title: str(f.title), text: str(f.text), date: date || "", image: str(f.image), gallery: photos(f.gallery), files: docs(f.files), pinned: !!f.pinned, hide: !!f.hide, ...(f.nophoto ? { nophoto: true } : {}), ...(str(f.author) ? { author: str(f.author) } : {}), ...extra };
  await save(path.join(dir, num + ".json"), f, 2);
  seen.add(num);
  if (f.hide) { hidden.push(num); return; }
  const e = { num };
  if (f.title && f.title !== src.title) e.title = f.title;
  if (f.text !== src.text) e.text = f.text;
  if (f.nophoto) e.nophoto = true;
  if (f.image) e.image = f.image;
  if (f.gallery.length) e.gallery = f.gallery;
  if (f.files.length) e.files = f.files;
  if (f.pinned) e.pinned = true;
  if (f.author) e.author = f.author;
  if (Object.keys(e).length > 1) edits.push(e);
}

// ключі, за якими новина старого сайту вважається тією самою, що й допис з Facebook (як на сайті)
const norm = (t) => str(t).toLowerCase().replace(/[^0-9a-zа-яіїєґ]+/g, "");
const keys = new Set();
const addKeys = (date, title, text) => { keys.add(str(date).slice(0, 10) + "|" + norm(title).slice(0, 24)); const l = norm(text); if (l.length >= 30) keys.add("t|" + l.slice(0, 60)); };
const dup = (date, title, text) => { const l = norm(text); return keys.has(str(date).slice(0, 10) + "|" + norm(title).slice(0, 24)) || (l.length >= 30 && keys.has("t|" + l.slice(0, 60))); };

for (const p of posts) {
  const num = numOf(p.id), fb = split(p.text);
  addKeys(p.date, str(p.text).split(/\n+/)[0], p.text);
  await one(num, fb, p.date, { num, url: p.url || "", fb_title: fb.title, fb_text: fb.text });
}
// новини старого сайту; ті, що вже прийшли з Facebook, окремо не додаємо
let dups = 0;
for (const a of archive) {
  const src = { title: str(a.title), text: str(a.text) };
  if (dup(a.date, a.title, a.text) || dup(a.date, a.title, a.title + "\n" + a.text)) { dups++; continue; }
  await one(a.id, src, a.date, { old: a.id, src_title: src.title, src_text: src.text });
}

// файли дописів, яких уже немає в posts.json / news-archive.json (сховані, застарілі чи дублі), прибираємо
for (const [name, f] of Object.entries(files)) if ((f.num || f.old) && !present.has(String(f.num || f.old))) { await unlink(path.join(dir, name + ".json")); changes++; }

// новини, написані в адмін-панелі → posts-manual.json (id — з назви файлу, тож не змінюється після правок)
const manual = Object.entries(files).filter(([, f]) => !f.num && !f.old && str(f.title) && !f.hide)
  .map(([name, f]) => ({ id: name, title: str(f.title), date: str(f.date), text: str(f.text), image: str(f.image),
    gallery: photos(f.gallery), files: docs(f.files), pinned: !!f.pinned, ...(str(f.author) ? { author: str(f.author) } : {}) }))
  .sort((a, b) => new Date(b.date) - new Date(a.date));
await save(path.join(root, "posts-manual.json"), { posts: manual }, 2);

// видалені — у список прихованих, щоб синхронізація прибрала їх назовсім
if (deleted.length) {
  const items = (hiddenDoc.items || []).map(str).filter(Boolean);
  for (const num of deleted.filter((n) => !n.startsWith("old-"))) if (!items.some((h) => h === num || h.includes(num))) items.push(num);
  await save(path.join(root, "data", "fb-hidden.json"), { items });
}
// перенесені правки FB-дописів прибираємо зі старого списку
const left = (overrides.items || []).filter((o) => ![...present].some((num) => overFor(o, num)));
if (left.length !== (overrides.items || []).length) await save(path.join(root, "data", "fb-overrides.json"), { items: left }, 2);

await save(path.join(root, "data", "fb-seen.json"), { items: [...seen].filter((n) => present.has(n)).sort() });
await save(path.join(root, "data", "fb-edits.json"), { items: edits, hidden: [...hidden, ...deleted] });
console.log(`Новин, написаних вручну: ${manual.length}. Дописів з Facebook: ${posts.length}; зі старого сайту: ${archive.length} (з них уже є з Facebook: ${dups}); змінених: ${edits.length}; схованих: ${hidden.length}; видалених: ${deleted.length}; файлів змінено: ${changes}`);
