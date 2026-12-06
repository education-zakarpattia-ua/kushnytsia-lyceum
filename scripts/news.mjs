// Усі новини ліцею в адмін-панелі («Новини»): кожна новина — окремий файл data/news/<назва>.json.
//   • новини з Facebook (файли <номер допису>.json, поле num) з'являються самі після синхронізації:
//     заголовок — перший рядок допису, текст — решта; якщо допис змінили у Facebook, а тут його не редагували,
//     текст оновлюється; видалений файл = прибрати новину (номер іде в data/fb-hidden.json,
//     наступна синхронізація прибирає допис і фото з posts.json);
//   • новини, створені в адмін-панелі (без num), збираються в posts-manual.json — його показує сайт
//     і читає scripts/notify-messengers.mjs;
//   • data/fb-edits.json — зведення правок новин з Facebook для сайту (лише змінене, сховані й видалені).
// data/fb-seen.json — службовий список дописів, для яких файл уже створювався (щоб відрізнити видалений файл від нового допису).
// Запуск: node scripts/news.mjs (автоматично — після синхронізації з Facebook і після збереження в адмін-панелі).

import { readFile, writeFile, readdir, mkdir, unlink } from "node:fs/promises";
import path from "node:path";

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

// так само, як сайт ділить допис: перший рядок — заголовок, решта — текст
function split(text) {
  const lines = str(text).split(/\n+/);
  return { title: str(lines.shift()), text: lines.map(str).filter(Boolean).join("\n\n") };
}
const numOf = (id) => String(id).split("_").pop();
const photos = (x) => (Array.isArray(x) ? x : []).map((g) => str(g && typeof g === "object" ? g.photo : g)).filter(Boolean);
const docs = (x) => (Array.isArray(x) ? x : []).filter((d) => d && str(d.file)).map((d) => ({ title: str(d.title) || "Документ", file: str(d.file) }));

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
const oldEdit = (num) => (overrides.items || []).find((o) => o && num.length > 8 && str(o.post).includes(num));

const edits = [], hidden = [], deleted = [];
const present = new Set();
for (const p of posts) {
  const num = numOf(p.id), fb = split(p.text);
  present.add(num);
  let f = files[num];
  if (!f) {
    if (seen.has(num)) { deleted.push(num); continue; } // файл видалили в адмін-панелі
    f = { title: fb.title, text: fb.text, image: "", gallery: [], files: [], pinned: false, hide: false };
  } else {
    // допис змінили у Facebook: оновлюємо те, чого не редагували вручну
    if (str(f.title) === str(f.fb_title)) f.title = fb.title;
    if (str(f.text) === str(f.fb_text)) f.text = fb.text;
  }
  // правка цього допису, зроблена через старий список «Редагування новин…», переноситься сюди
  const o = oldEdit(num);
  if (o) {
    if (str(o.title)) f.title = str(o.title);
    if (str(o.text)) f.text = str(o.text);
    if (str(o.image)) f.image = str(o.image);
    if (o.pinned) f.pinned = true;
    if (o.hide) f.hide = true;
  }
  f = { title: str(f.title), text: str(f.text), date: p.date || "", image: str(f.image), gallery: photos(f.gallery), files: docs(f.files), pinned: !!f.pinned, hide: !!f.hide,
    num, url: p.url || "", fb_title: fb.title, fb_text: fb.text };
  await save(path.join(dir, num + ".json"), f, 2);
  seen.add(num);
  if (f.hide) { hidden.push(num); continue; }
  const e = { num };
  if (f.title && f.title !== fb.title) e.title = f.title;
  if (f.text !== fb.text) e.text = f.text;
  if (f.image) e.image = f.image;
  if (f.gallery.length) e.gallery = f.gallery;
  if (f.files.length) e.files = f.files;
  if (f.pinned) e.pinned = true;
  if (Object.keys(e).length > 1) edits.push(e);
}

// файли дописів, яких уже немає в posts.json (сховані або застарілі), прибираємо
for (const [name, f] of Object.entries(files)) if (f.num && !present.has(String(f.num))) { await unlink(path.join(dir, name + ".json")); changes++; }

// новини, написані в адмін-панелі → posts-manual.json (id — з назви файлу, тож не змінюється після правок)
const manual = Object.entries(files).filter(([, f]) => !f.num && str(f.title) && !f.hide)
  .map(([name, f]) => ({ id: name, title: str(f.title), date: str(f.date), text: str(f.text), image: str(f.image),
    gallery: photos(f.gallery), files: docs(f.files), pinned: !!f.pinned }))
  .sort((a, b) => new Date(b.date) - new Date(a.date));
await save(path.join(root, "posts-manual.json"), { posts: manual }, 2);

// видалені — у список прихованих, щоб синхронізація прибрала їх назовсім
if (deleted.length) {
  const items = (hiddenDoc.items || []).map(str).filter(Boolean);
  for (const num of deleted) if (!items.some((h) => h === num || h.includes(num))) items.push(num);
  await save(path.join(root, "data", "fb-hidden.json"), { items });
}
// перенесені правки FB-дописів прибираємо зі старого списку
const left = (overrides.items || []).filter((o) => !(o && posts.some((p) => numOf(p.id).length > 8 && str(o.post).includes(numOf(p.id)))));
if (left.length !== (overrides.items || []).length) await save(path.join(root, "data", "fb-overrides.json"), { items: left }, 2);

await save(path.join(root, "data", "fb-seen.json"), { items: [...seen].filter((n) => present.has(n)).sort() });
await save(path.join(root, "data", "fb-edits.json"), { items: edits, hidden: [...hidden, ...deleted] });
console.log(`Новин, написаних вручну: ${manual.length}. Дописів з Facebook: ${posts.length}; змінених: ${edits.length}; схованих: ${hidden.length}; видалених: ${deleted.length}; файлів змінено: ${changes}`);
