// Окрема сторінка для кожної новини: news/<новина>/index.html — щоб посилання в месенджерах показувало
// заголовок і фото саме цієї новини, а Google знаходив кожну новину окремо.
//
// Джерело — файли адмін-панелі data/news/*.json (з правками), фото й посилання — posts.json і news-archive.json.
// Також створює news/index.html (усі новини за роками), news/news.css, news/news.js і sitemap.xml.
// Адреса сайту — домен із файла CNAME. Коли його змінено (GitHub: Settings → Pages), ставить нову адресу й у index.html та robots.txt.
// Файли, що не змінилися, не переписуються; сторінки схованих і видалених новин прибираються.
// Запуск: node scripts/news-pages.mjs (автоматично — після синхронізацій і збереження новин в адмін-панелі).

import { readFile, writeFile, readdir, mkdir, rm } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const outDir = path.join(root, "news");
const read = async (f, d) => { try { return JSON.parse(await readFile(path.join(root, f), "utf8")); } catch { return d; } };
const str = (x) => String(x ?? "").trim();
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const SITE = "https://" + (str(await readFile(path.join(root, "CNAME"), "utf8").catch(() => "")) || "education-zakarpattia-ua.github.io/kushnytsia-lyceum");
const NAME = "Кушницький ліцей";
let changed = 0;
async function put(rel, text) {
  const f = path.join(root, rel);
  if ((await readFile(f, "utf8").catch(() => null)) === text) return;
  await mkdir(path.dirname(f), { recursive: true });
  await writeFile(f, text);
  changed++;
}

// ---------- підпис автора: так само, як на сайті (src/page.html)
const AUTHOR_RX = /^[^A-Za-zА-Яа-яІіЇїЄєҐґ0-9]{0,6}((?:автор(?:ка|и)?|фото(?:граф|графії)?|світлини|текст(?:\s+(?:і|та)\s+фото)?|фото\s+(?:і|та)\s+текст|підготува(?:в|ла|ли))\s*[:—–-]\s*\S.{0,78}?)\s*$/i;
function splitAuthor(text) {
  const by = [];
  const body = String(text || "").split("\n").filter((l) => {
    const m = AUTHOR_RX.exec(l);
    if (!m) return true;
    by.push(m[1].replace(/^([^:—–-]+?)\s*[:—–-]\s*/, "$1: ").replace(/^./, (c) => c.toUpperCase()));
    return false;
  }).join("\n").replace(/\n{3,}/g, "\n\n").trim();
  return { body, author: by.join(" · ") };
}

// ---------- новини
const posts = new Map(((await read("posts.json", {})).posts || []).map((p) => [String(p.id).split("_").pop(), p]));
const archive = new Map(((await read("news-archive.json", {})).posts || []).map((a) => [a.id, a]));
const abs = (u) => (/^https?:/.test(u) ? u : SITE + "/" + u.replace(/^\//, ""));
const items = [];
for (const f of (await readdir(path.join(root, "data", "news"))).filter((x) => x.endsWith(".json")).sort()) {
  const key = f.slice(0, -5), n = await read(path.join("data", "news", f), null);
  if (!n || n.hide || !str(n.title)) continue;
  const src = n.num ? posts.get(String(n.num)) : n.old ? archive.get(n.old) : null;
  const title = str(n.title);
  const a = splitAuthor(str(n.text)), own = str(n.author);
  const own0 = str(n.image), base = n.nophoto || (own0 && src?.cover) ? [] : (n.num ? src?.gallery || (src?.image ? [src.image] : []) : src?.images) || [];
  const pics = [...new Set([own0, ...base, ...(n.gallery || []).map(str)].filter(Boolean))];
  const links = [];
  if (n.num && n.url) links.push({ url: n.url, label: src?.video ? "Переглянути відео у Facebook" : src?.morePhotos ? "Усі фото у Facebook" : src?.shared ? "Фото й відео — у дописі на Facebook" : "Відкрити у Facebook" });
  for (const l of src?.links || []) if (/^https?:/.test(l?.url || "")) links.push({ url: l.url, label: /facebook|fb\.watch/.test(l.url) ? "Відео у Facebook" : str(l.title) || l.url });
  // на старому сайті під текстом повторювалась назва посилання
  const names = new Set((src?.links || []).map((l) => str(l?.title)).filter(Boolean));
  const paras = a.body.split(/\n{2,}/).map(str).filter(Boolean);
  while (n.old && paras.length > 1 && names.has(paras.at(-1))) paras.pop();
  items.push({
    key, title, paras, author: own ? (own.includes(":") ? own : "Автор: " + own) : a.author, date: new Date(n.date), pics, links,
    files: (n.files || []).filter((d) => str(d?.file)).map((d) => ({ title: str(d.title) || "Документ", file: str(d.file) })),
  });
}
items.sort((x, y) => (y.date - x.date) || (x.key < y.key ? 1 : -1));

// ---------- сторінка
const kyiv = (d, o) => (isNaN(d) ? "" : new Intl.DateTimeFormat("uk-UA", { timeZone: "Europe/Kyiv", ...o }).format(d));
const longDate = (d) => kyiv(d, { day: "numeric", month: "long", year: "numeric" });
const isoDate = (d) => (isNaN(d) ? "" : new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Kyiv" }).format(d));
const url = (it) => `${SITE}/news/${encodeURIComponent(it.key)}/`;
const linkify = (s) => esc(s).replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)»]/g, (u) => `<a href="${u}" rel="noopener">${u.replace(/^https?:\/\/(www\.)?/, "")}</a>`);
function para(p) {
  const lines = p.split("\n").map(str).filter(Boolean);
  if (lines.length > 1 && lines.every((l) => /^[•\-–]\s+/.test(l))) return `<ul>${lines.map((l) => `<li>${linkify(l.replace(/^[•\-–]\s+/, ""))}</li>`).join("")}</ul>`;
  return `<p>${lines.map(linkify).join("<br>")}</p>`;
}
function summary(it) {
  const t = it.paras.join(" ").replace(/\s+/g, " ").trim();
  if (!t) return `Новини: ${NAME}, с. Кушниця, Закарпаття.`;
  return t.length <= 200 ? t : t.slice(0, 200).replace(/\s+\S*$/, "") + "…";
}
const shell = ({ title, desc, canonical, up, body, extra = "", image }) => `<!doctype html>
<html lang="uk">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(title)} — ${NAME}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${canonical}">
<meta property="og:site_name" content="${NAME}">
<meta property="og:locale" content="uk_UA">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="${esc(image || SITE + "/brand/og-image.jpg")}">
<meta name="twitter:card" content="summary_large_image">
${extra}<link rel="icon" href="${up}brand/logo-192.png" type="image/png">
<link rel="apple-touch-icon" href="${up}brand/apple-touch-icon.png">
<link rel="stylesheet" href="${up}news/news.css">
<script src="${up}news/news.js"></script>
<script src="${up}stats.js" defer></script>
</head>
<body>
<header class="top"><a class="brand" href="${up}"><img src="${up}brand/logo-96.png" width="44" height="44" alt=""><b>${NAME}</b></a>
<nav aria-label="Розділи сайту"><a href="${up}#news">Новини</a><a href="${up}#rozklad">Розклад</a><a href="${up}#contacts">Контакти</a></nav></header>
<main>
${body}
</main>
<footer><b>${NAME}</b><span>90151, Закарпатська область, Хустський район, с. Кушниця, вул. Шкільна, 29</span><span><a href="${up}">Головна</a> · <a href="${up}news/">Усі новини</a> · <a href="tel:+380314473393">(031-44) 73-393</a></span></footer>
</body>
</html>
`;

const near = (it, label, cls) => (it ? `<a class="${cls}" href="../${encodeURIComponent(it.key)}/"><span>${label}</span><b>${esc(it.title)}</b></a>` : "<span></span>");
for (let i = 0; i < items.length; i++) {
  const it = items[i], link = url(it), up = "../../", desc = summary(it);
  const src = (u) => esc(/^https?:/.test(u) ? u : up + u.replace(/^\//, ""));
  const ld = {
    "@context": "https://schema.org", "@type": "NewsArticle", headline: it.title.length > 110 ? it.title.slice(0, 109).replace(/\s+\S*$/, "") + "…" : it.title, datePublished: isNaN(it.date) ? undefined : it.date.toISOString(),
    description: desc, image: it.pics.length ? it.pics.map(abs) : [SITE + "/brand/og-image.jpg"], mainEntityOfPage: link, inLanguage: "uk",
    author: it.author ? { "@type": "Person", name: it.author.split(" · ")[0].replace(/^[^:]*:\s*/, "") } : { "@type": "Organization", name: NAME, url: SITE + "/" },
    publisher: { "@type": "Organization", name: NAME, logo: { "@type": "ImageObject", url: SITE + "/brand/logo.png" } },
  };
  const share = encodeURIComponent(link), st = encodeURIComponent(it.title);
  const body = `<article>
<p class="back"><a href="${up}#news">← Усі новини</a></p>
<h1${it.title.length > 110 ? ' class="long"' : ""}>${esc(it.title)}</h1>
<p class="meta"><time datetime="${isoDate(it.date)}">${longDate(it.date)}</time>${it.author ? `<span>${esc(it.author)}</span>` : ""}</p>
${it.pics.length ? `<div class="pics n${Math.min(it.pics.length, 5)}">${it.pics.map((u, k) => `<a href="${src(u)}"><img src="${src(u)}" alt="${k ? "" : esc(it.title)}"${k ? ' loading="lazy"' : ""}></a>`).join("")}</div>\n` : ""}<div class="text">
${it.paras.map(para).join("\n")}
</div>
${it.links.length || it.files.length ? `<p class="links">${it.links.map((l) => `<a href="${esc(l.url)}" rel="noopener">${esc(l.label)}</a>`).join("")}${it.files.map((d) => `<a href="${src(d.file)}">Документ: ${esc(d.title)}</a>`).join("")}</p>\n` : ""}<div class="share"><span>Поділитися:</span><a href="viber://forward?text=${st}%20${share}">Viber</a><a href="https://t.me/share/url?url=${share}&amp;text=${st}" rel="noopener">Telegram</a><a href="https://www.facebook.com/sharer/sharer.php?u=${share}" rel="noopener">Facebook</a><button type="button" data-copy="${esc(link)}">Копіювати посилання</button></div>
</article>
<nav class="near" aria-label="Інші новини">${near(items[i + 1], "← Попередня", "prev")}${near(items[i - 1], "Наступна →", "next")}</nav>`;
  await put(path.join("news", it.key, "index.html"), shell({
    title: it.title, desc, canonical: link, up, body, image: it.pics.length ? abs(it.pics[0]) : "",
    extra: `<meta property="og:type" content="article">\n${isNaN(it.date) ? "" : `<meta property="article:published_time" content="${it.date.toISOString()}">\n`}<meta name="lyceum:news" content="${esc(it.key)}">\n<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, "\\u003c")}</script>\n`,
  }));
}

// ---------- усі новини за роками
const years = new Map();
for (const it of items) { const y = isNaN(it.date) ? "Без дати" : kyiv(it.date, { year: "numeric" }).replace(/\D/g, ""); if (!years.has(y)) years.set(y, []); years.get(y).push(it); }
await put(path.join("news", "index.html"), shell({
  title: "Усі новини", desc: `Усі новини Кушницького ліцею за роками: ${items.length} публікацій.`, canonical: SITE + "/news/", up: "../", extra: '<meta property="og:type" content="website">\n',
  body: `<div class="all"><p class="back"><a href="../#news">← На головну</a></p>
<h1>Усі новини</h1>
<p class="years">${[...years].map(([y, l]) => `<a href="#y${y}">${y} <small>${l.length}</small></a>`).join("")}</p>
${[...years].map(([y, l]) => `<section id="y${y}"><h2>${y}</h2><ul>${l.map((it) => `<li><time datetime="${isoDate(it.date)}">${kyiv(it.date, { day: "2-digit", month: "2-digit" })}</time><a href="${encodeURIComponent(it.key)}/">${esc(it.title)}</a></li>`).join("\n")}</ul></section>`).join("\n")}
</div>`,
}));

// ---------- вигляд: шрифти й кольорові теми — з головної сторінки, щоб не розходилися
const page = await readFile(path.join(root, "src", "page.html"), "utf8");
const a0 = page.indexOf("@font-face"), a1 = page.indexOf(".palpick {");
if (a0 < 0 || a1 < 0) throw new Error("У src/page.html не знайдено шрифтів або кольорових тем");
await put(path.join("news", "news.css"), "/* Створює scripts/news-pages.mjs. Шрифти й кольори — із src/page.html */\n" + page.slice(a0, a1).replace(/url\(fonts\//g, "url(../fonts/") + `
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--ink); font: 400 18px/1.65 var(--f-body); padding: 0 max(16px, env(safe-area-inset-right, 0px)) 0 max(16px, env(safe-area-inset-left, 0px)); }
a { color: inherit; }
:focus-visible { outline: 3px solid var(--accent); outline-offset: 3px; border-radius: 6px; }
h1, h2 { font-family: var(--f-display); line-height: 1.15; text-wrap: balance; margin: 0; }
.top { max-width: 1120px; margin: 0 auto; display: flex; align-items: center; justify-content: space-between; gap: 12px 24px; flex-wrap: wrap; padding: 14px 0; border-bottom: 1px solid var(--line); }
.brand { display: inline-flex; align-items: center; gap: 12px; text-decoration: none; line-height: 1.1; }
.top nav { display: flex; gap: 4px; margin-left: -10px; }
.top nav a { text-decoration: none; font-size: 15px; color: var(--muted); padding: 10px; border-radius: 999px; }
.top nav a:hover { color: var(--ink); background: var(--surface); }
main { max-width: 760px; margin: 0 auto; padding: 28px 0 48px; }
.back { margin: 0 0 18px; font-size: 15px; }
.back a { color: var(--accent); text-decoration: none; font-weight: 700; }
h1 { font-size: clamp(28px, 5vw, 44px); overflow-wrap: anywhere; }
h1.long { font-size: clamp(22px, 3.2vw, 32px); }
.meta { display: flex; flex-wrap: wrap; gap: 4px 18px; margin: 14px 0 24px; color: var(--muted); font-size: 16px; }
.pics { display: grid; gap: 8px; grid-template-columns: repeat(6, 1fr); margin: 0 0 26px; }
.pics a { grid-column: span 2; display: block; border-radius: var(--r); overflow: hidden; background: var(--line); aspect-ratio: 1; }
.pics a:first-child { grid-column: 1 / -1; aspect-ratio: auto; }
.pics.n2 a, .pics.n3 a, .pics.n5 a { grid-column: span 3; aspect-ratio: 4 / 3; }
.pics.n2 a:last-child, .pics a:first-child { grid-column: 1 / -1; }
.pics.n2 a:last-child { aspect-ratio: auto; }
.pics img { display: block; width: 100%; height: 100%; object-fit: cover; }
.pics a:first-child { background: none; }
.pics a:first-child img { width: auto; max-width: 100%; height: auto; max-height: 78vh; margin: 0 auto; border-radius: var(--r); }
.text p, .text ul { margin: 0 0 18px; }
.text { overflow-wrap: anywhere; }
.links { display: flex; flex-wrap: wrap; gap: 10px; margin: 26px 0 0; }
.links a, .share a, .share button { display: inline-flex; align-items: center; min-height: 44px; padding: 0 18px; border-radius: 999px; font: 700 16px var(--f-body); text-decoration: none; cursor: pointer; }
.links a { background: var(--accent); color: var(--accent-ink); }
.share { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 30px; padding-top: 22px; border-top: 1px solid var(--line); font-size: 16px; color: var(--muted); }
.share a, .share button { border: 1.5px solid var(--line); background: var(--surface); color: var(--ink); font-size: 15px; }
.share a:hover, .share button:hover { border-color: var(--accent); }
.near { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; margin-top: 30px; }
.near a { min-width: 0; padding: 16px 18px; border: 1px solid var(--line); border-radius: var(--r); background: var(--surface); text-decoration: none; }
.near a:hover { border-color: var(--accent); }
.near span { display: block; color: var(--muted); font-size: 14px; }
.near b { display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; line-height: 1.3; margin-top: 4px; }
.near .next { text-align: right; }
.years { display: flex; flex-wrap: wrap; gap: 8px; margin: 20px 0 8px; }
.years a { display: inline-flex; gap: 6px; align-items: baseline; padding: 9px 14px; border: 1px solid var(--line); border-radius: 999px; background: var(--surface); text-decoration: none; font-weight: 700; }
.years small { color: var(--muted); font-weight: 400; }
.all h2 { font-size: 28px; margin: 34px 0 10px; }
.all section { scroll-margin-top: 12px; }
.all ul { list-style: none; margin: 0; padding: 0; }
.all li { display: grid; grid-template-columns: 58px 1fr; gap: 10px; padding: 9px 0; border-top: 1px solid var(--line); line-height: 1.4; }
.all time { color: var(--muted); font-size: 15px; font-variant-numeric: tabular-nums; }
.all li a { text-decoration: none; overflow-wrap: anywhere; }
.all li a:hover { color: var(--accent); text-decoration: underline; }
footer { max-width: 1120px; margin: 0 auto; padding: 24px 0 36px; border-top: 1px solid var(--line); display: grid; gap: 4px; font-size: 15px; color: var(--muted); }
footer b { color: var(--ink); }
@media (max-width: 560px) { body { font-size: 17px; } .near { grid-template-columns: 1fr; } .near .next { text-align: left; } .near > span { display: none; } }
`);
const palette = str((await read("site.json", {})).palette) || "forest";
await put(path.join("news", "news.js"), `// Створює scripts/news-pages.mjs. Тема (світла/темна, кольори) — як на головній сторінці; кнопка «Копіювати посилання».
(function () {
  var d = document.documentElement, th = null, pal = ${JSON.stringify(palette)};
  try { th = localStorage.getItem("lyceum-theme"); pal = localStorage.getItem("lyceum-palette") || pal; } catch (e) {}
  if (th === "light" || th === "dark") d.setAttribute("data-theme", th);
  if (pal !== "forest") d.setAttribute("data-palette", pal);
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-copy]"); if (!b) return;
    var link = b.getAttribute("data-copy"), old = b.textContent;
    var done = function () { b.textContent = "Посилання скопійовано ✓"; setTimeout(function () { b.textContent = old; }, 2500); };
    try { navigator.clipboard.writeText(link).then(done, function () { window.prompt("Скопіюйте посилання:", link); }); } catch (err) { window.prompt("Скопіюйте посилання:", link); }
  });
})();
`);

// ---------- сторінки новин, яких більше немає
const keep = new Set(items.map((it) => it.key));
let removed = 0;
for (const d of await readdir(outDir, { withFileTypes: true })) if (d.isDirectory() && !keep.has(d.name)) { await rm(path.join(outDir, d.name), { recursive: true }); removed++; }

// ---------- карта сайту для Google і Bing
await put("sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${SITE}/</loc><changefreq>daily</changefreq><priority>1.0</priority></url>
  <url><loc>${SITE}/news/</loc>${items[0] ? `<lastmod>${isoDate(items[0].date)}</lastmod>` : ""}</url>
${items.map((it) => `  <url><loc>${url(it)}</loc>${isNaN(it.date) ? "" : `<lastmod>${isoDate(it.date)}</lastmod>`}</url>`).join("\n")}
</urlset>
`);

// ---------- адреса сайту на головній сторінці й у robots.txt: самі файли збирає scripts/build.py, тут лише міняємо домен
for (const [f, rx] of [["index.html", /<link rel="canonical" href="(https:[^"]+)\/">/], ["robots.txt", /^Sitemap: (https:\S+)\/sitemap\.xml$/m]]) {
  const text = await readFile(path.join(root, f), "utf8"), was = rx.exec(text)?.[1];
  if (was) await put(f, text.replaceAll(was, SITE));
  else console.log(`Увага: у ${f} не знайдено адреси сайту, її не змінено.`);
}
console.log(`Адреса сайту: ${SITE}. Сторінок новин: ${items.length}; файлів змінено: ${changed}; прибрано: ${removed}.`);
