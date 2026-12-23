// Синхронізація публікацій зі сторінки Facebook у posts.json.
// Запуск: FB_PAGE_ID=... FB_PAGE_TOKEN=... node scripts/sync-facebook.mjs
// Потрібен Node.js 20+ (вбудований fetch). Залежностей немає.
//
// Необов'язкові змінні:
//   FB_API_VERSION  версія Graph API, напр. v23.0 (без неї береться версія за замовчуванням застосунку)
//   FB_LIMIT        скільки публікацій на сторінку запиту (25)
//   FB_PAGES        скільки сторінок запиту гортати за один запуск (2; для першого заповнення можна 20)
//   FB_KEEP         скільки публікацій зберігати в posts.json (0 або порожньо — усі, без обмеження)
//   FB_PHOTOS       скільки фото зберігати з однієї публікації (5; решта — у Facebook)
//   FB_COVERS       для скількох репостів із групи за один запуск шукати обкладинку (6; 0 — вимкнути)
//   MEDIA_URL       адреса сховища фото — Worker'а lyceum-media у Cloudflare (README, «Фото новин у Cloudflare R2 і копія на Google Диску»).
//                   Якщо задано, фото кладуться туди, а не в репозиторій. Паролів немає: GitHub Actions
//                   сам підтверджує, що запит іде з цього репозиторію (потрібне право id-token: write)

import { readFile, writeFile, mkdir, readdir, unlink } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { findCover, isBlank } from "./fb-cover.mjs";

const PAGE_ID = (process.env.FB_PAGE_ID || "").trim();
const TOKEN = (process.env.FB_PAGE_TOKEN || "").trim();
const VERSION = (process.env.FB_API_VERSION || "").trim();
const LIMIT = Number(process.env.FB_LIMIT || 25);
const PAGES = Number(process.env.FB_PAGES || 2);
const KEEP = Number(process.env.FB_KEEP || 0); // 0 — без обмеження
const PHOTOS = Math.max(1, Number(process.env.FB_PHOTOS || 5));
const COVERS = Number(process.env.FB_COVERS || 6);
const MEDIA_URL = (process.env.MEDIA_URL || "").trim().replace(/\/$/, "");
const OIDC_URL = process.env.ACTIONS_ID_TOKEN_REQUEST_URL || "", OIDC_KEY = process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN || "";
const CLOUD = !!(MEDIA_URL && OIDC_URL && OIDC_KEY);
if (MEDIA_URL && !CLOUD) console.log("MEDIA_URL задано, але GitHub не видав підтвердження (id-token: write): фото лишаються в репозиторії.");

if (!PAGE_ID || !TOKEN) {
  // Без ключів просто пропускаємо, щоб щоденний запуск не «падав», доки їх не додано.
  console.log("FB_PAGE_ID або FB_PAGE_TOKEN не задано: синхронізацію пропущено. Див. README, розділ «Підключення Facebook».");
  process.exit(0);
}

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const postsFile = path.join(root, "posts.json");
const imagesDir = path.join(root, "images");
const base = (process.env.FB_GRAPH_URL || "https://graph.facebook.com/") + (VERSION ? VERSION + "/" : "");

async function graph(url) {
  const res = await fetch(url);
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.error) {
    const e = json.error || {};
    let hint = "";
    if (e.code === 190) hint = " Токен недійсний або прострочений: створіть новий (README, «Підключення Facebook»).";
    else if (e.code === 10 || e.code === 200) hint = " Бракує дозволу pages_read_engagement або токен не від цієї сторінки.";
    else if (e.code === 100) hint = " Перевірте FB_PAGE_ID.";
    throw new Error("Graph API: " + (e.message || res.status) + hint);
  }
  return json;
}

// запит до сховища фото з підтвердженням від GitHub; токен живе кілька хвилин, тому оновлюється
let oidc = { at: 0, value: "" };
async function media(pathname, opt = {}) {
  if (Date.now() - oidc.at > 3 * 60 * 1000) {
    const r = await fetch(`${OIDC_URL}&audience=lyceum-media`, { headers: { Authorization: `Bearer ${OIDC_KEY}` } });
    if (!r.ok) throw new Error("GitHub не видав токен: " + r.status);
    oidc = { at: Date.now(), value: (await r.json()).value };
  }
  return fetch(MEDIA_URL + pathname, { ...opt, headers: { ...opt.headers, Authorization: `Bearer ${oidc.value}` } });
}
async function upload(buf, file, type) {
  try {
    const r = await media(`/fb/${file}`, { method: "PUT", headers: { "Content-Type": type }, body: buf });
    if (r.ok) return `${MEDIA_URL}/fb/${file}`;
    console.log(`Не вдалося зберегти фото в Cloudflare (${r.status} ${(await r.text()).slice(0, 80)}): ${file}`);
  } catch (e) { console.log(`Не вдалося зберегти фото в Cloudflare (${e.message}): ${file}`); }
  return "";
}
const TYPE = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };

async function download(url, name, reject) {
  try {
    const res = await fetch(url);
    const type = res.headers.get("content-type") || "";
    if (!res.ok || !type.startsWith("image/")) return "";
    const ext = type.includes("png") ? "png" : type.includes("webp") ? "webp" : "jpg";
    const file = `${name}.${ext}`;
    const buf = Buffer.from(await res.arrayBuffer());
    if (reject?.(buf)) return "";
    if (CLOUD) { // у posts.json — повна адреса
      const u = await upload(buf, file, TYPE[ext]);
      if (u) return u;
    }
    // сховища немає або воно не відповідає: поки в репозиторій, наступна синхронізація перенесе
    await writeFile(path.join(imagesDir, file), buf);
    return `images/${file}`;
  } catch {
    return "";
  }
}

// усі фото публікації: альбом (subattachments) або одне фото
function photoUrls(p) {
  const out = [];
  const add = (m) => { const src = m?.image?.src; if (src && !out.includes(src)) out.push(src); };
  for (const a of p.attachments?.data || []) {
    if (a.subattachments?.data?.length) a.subattachments.data.forEach((s) => add(s.media));
    else add(a.media);
  }
  if (!out.length && p.full_picture) out.push(p.full_picture);
  return out;
}

// Посилання на допис. permalink_url від Graph API для сторінок нового типу має вигляд
// facebook.com/<ID профілю>/posts/<номер> і без входу у Facebook показує «Цей матеріал недоступний».
// Надійно відкривається facebook.com/<ID сторінки>/posts/<номер> — будуємо його з ID допису (сторінка_номер).
function postUrl(id, fallback) {
  const m = /^(\d+)_(\d+)$/.exec(String(id || ""));
  return m ? `https://www.facebook.com/${m[1]}/posts/${m[2]}` : (fallback || "");
}

// Репост допису з групи: Graph API не віддає сторінці вміст груп (навіть публічних) і замість нього
// повертає заглушку «Цей матеріал недоступний». Такий допис показуємо з нейтральним заголовком і посиланням.
const SHARED_TITLE = "Нова публікація на сторінці ліцею у Facebook";
const UNAVAILABLE = /матеріал недоступний|content isn't available|content is not available|this content isn.t available/i;
function textOf(p) {
  const t = (p.message || "").trim();
  if (t) return t;
  const a = p.attachments?.data?.[0];
  const x = [a?.title, a?.description].filter(Boolean).join("\n").trim();
  return UNAVAILABLE.test(x) ? SHARED_TITLE : x;
}

async function main() {
  await mkdir(imagesDir, { recursive: true });

  let existing = { posts: [] }, before = "";
  if (existsSync(postsFile)) {
    try { before = await readFile(postsFile, "utf8"); existing = JSON.parse(before); } catch {}
  }
  // приклади й записи старого сайту прибираємо: старий сайт тепер в news-archive.json
  // приховані дописи (тестові чи небажані): список посилань або ID у data/fb-hidden.json, редагується в адмін-панелі
  let hiddenList = [];
  try { hiddenList = (JSON.parse(await readFile(path.join(root, "data", "fb-hidden.json"), "utf8")).items || []).map((x) => String(x || "").trim()).filter(Boolean); } catch {}
  // збіг за повним ID, за номером допису (частина після «_») або за посиланням
  const isHidden = (q) => {
    const num = String(q.id).split("_").pop();
    return hiddenList.some((h) => h === q.id || h === num || h === q.url || (num.length > 8 && h.includes(num)) || (q.url && h.length > 20 && q.url.startsWith(h)));
  };
  // правки з адмін-панелі (збирає scripts/news.mjs): де фото з Facebook не потрібні, де новину сховано або є своє головне фото
  const numOf = (id) => String(id).split("_").pop();
  let edits = {};
  try { edits = JSON.parse(await readFile(path.join(root, "data", "fb-edits.json"), "utf8")); } catch {}
  const noPhoto = new Set((edits.items || []).filter((e) => e.nophoto).map((e) => e.num));
  const noCover = new Set([...(edits.hidden || []), ...(edits.items || []).filter((e) => e.nophoto || e.image).map((e) => e.num)]);
  const known = new Map(
    (existing.posts || []).filter((p) => !p.sample && !p.legacy && !isHidden(p)).map((p) => [p.id, { ...p, text: UNAVAILABLE.test(p.text || "") ? SHARED_TITLE : p.text, url: postUrl(p.id, p.url) }])
  );

  const fields = "id,message,created_time,permalink_url,full_picture,status_type," +
    "attachments{media_type,title,description,media,url,subattachments.limit(20){media_type,media}}";
  // ---- діагностика токена (самі токени ніколи не виводяться)
  let token = TOKEN, pageId = PAGE_ID;
  // поле category є лише в сторінок: якщо запит з ним вдався — токен сторінки
  let me, isPage = true, pages = [];
  try { me = await graph(`${base}me?fields=id,name,category&access_token=${encodeURIComponent(token)}`); }
  catch { isPage = false; me = await graph(`${base}me?fields=id,name&access_token=${encodeURIComponent(token)}`); }
  if (isPage) {
    console.log(`Токен належить сторінці «${me.name}» — добре.`);
    if (me.id !== PAGE_ID) { console.log(`Увага: FB_PAGE_ID не збігається з ID цієї сторінки (${me.id}). Використовую ${me.id}.`); pageId = me.id; }
  } else {
    console.log(`Увага: токен належить не сторінці, а користувачу «${me.name}» (id ${me.id}).` + (me.id === PAGE_ID ? " У FB_PAGE_ID записано ID цього користувача, а не сторінки." : ""));
    // сторінки, до яких цей користувач має доступ
    try { pages = (await graph(`${base}me/accounts?fields=id,name,access_token&limit=100&access_token=${encodeURIComponent(token)}`)).data || []; }
    catch (e) { console.log("Не вдалося отримати список сторінок: " + e.message); }
    console.log(pages.length ? "Доступні сторінки: " + pages.map((p) => `«${p.name}» (ID ${p.id})`).join(", ") : "Цей користувач не має доступу до жодної сторінки: призначте йому сторінку в бізнес-налаштуваннях.");
    const pick = pages.find((p) => p.id === PAGE_ID) || (pages.length === 1 ? pages[0] : pages.find((p) => /кушниц/i.test(p.name)));
    if (pick && pick.access_token) {
      token = pick.access_token; pageId = pick.id;
      console.log(`Використовую сторінку «${pick.name}» (ID ${pick.id}). Порада: запишіть цей ID у FB_PAGE_ID.`);
    }
  }

  // ---- дописи. Ендпоінт posts віддає не все: дописи інших авторів на сторінці, частина репостів
  // і відео (reels) там бувають відсутні. Тому збираємо posts + feed + video_reels і об'єднуємо за ID.
  const pageName = isPage ? me.name : (pages.find((p) => p.id === pageId)?.name || "");
  const fetchEdge = async (edge, flds) => {
    let url = `${base}${encodeURIComponent(pageId)}/${edge}?fields=${encodeURIComponent(flds)}&limit=${LIMIT}&access_token=${encodeURIComponent(token)}`;
    const got = [];
    try {
      for (let i = 0; i < PAGES && url; i++) {
        const page = await graph(url);
        got.push(...(page.data || []));
        url = page.paging?.next || "";
      }
    } catch (e) { console.log(`${edge}: помилка — ${e.message}`); return []; }
    console.log(`${edge}: отримано ${got.length}` + (got.length ? ` (${got[got.length - 1].created_time?.slice(0, 10)} … ${got[0].created_time?.slice(0, 10)})` : ""));
    return got;
  };
  const data = [], ids = new Set();
  const take = (p) => { if (p && p.id && !ids.has(p.id)) { ids.add(p.id); data.push(p); } };
  (await fetchEdge("posts", fields)).forEach(take);
  // feed — ще й дописи, яких немає в posts; чужі дописи (відвідувачів) не публікуємо, лише пишемо в журнал
  let extra = 0;
  for (const p of await fetchEdge("feed", fields + ",from{id,name}")) {
    if (ids.has(p.id)) continue;
    const own = !p.from || p.from.id === pageId || p.from.id === me.id || (pageName && p.from.name === pageName);
    if (own) { take(p); extra++; }
    else console.log(`  пропущено допис іншого автора «${p.from.name}» від ${String(p.created_time).slice(0, 10)}: ${String(p.message || "").slice(0, 60).replace(/\s+/g, " ")}`);
  }
  if (extra) console.log(`  з feed додано дописів, яких немає в posts: ${extra}`);
  // відео й рілси: окремі ендпоінти, бо в posts їх часто немає (допис-відео, рілс)
  let vids = 0;
  for (const edge of ["video_reels", "videos"]) {
    for (const v of await fetchEdge(edge, "id,title,description,created_time,permalink_url,picture")) {
      if (ids.has(`video_${v.id}`) || data.some((p) => JSON.stringify(p).includes(v.id))) continue; // це відео вже є як допис
      const link = v.permalink_url ? new URL(v.permalink_url, "https://www.facebook.com").href : `https://www.facebook.com/watch/?v=${v.id}`;
      take({ id: `video_${v.id}`, message: v.description || v.title || "", created_time: v.created_time, permalink_url: link, full_picture: v.picture, status_type: "added_video" });
      vids++;
    }
  }
  if (vids) console.log(`  з video_reels / videos додано відео: ${vids}`);
  data.sort((a, b) => new Date(b.created_time) - new Date(a.created_time));
  if (!data.length) console.log("Facebook не повернув жодного допису. Якщо на сторінці дописи є, перевірте, що застосунок у режимі Live, а токен — від сторінки (див. README).");

  let added = 0, updated = 0, skipped = 0, fetched = 0, local = 0;
  const remote = {}; // id → посилання на головне фото у Facebook, для Viber (у репозиторій не зберігається)
  for (const p of data) {
    if (isHidden({ id: p.id, url: p.permalink_url || "" })) continue;
    const text = textOf(p);
    const all = photoUrls(p), plain = noPhoto.has(numOf(p.id)), urls = plain ? [] : all.slice(0, PHOTOS);
    if (!text && !all.length) { skipped++; continue; } // порожні службові події пропускаємо
    const prev = known.get(p.id);
    const safeId = p.id.replace(/[^\w-]/g, "_");
    // фото тягнемо лише раз: посилання Facebook CDN з часом протухають. Якщо збережено менше,
    // ніж дозволяє FB_PHOTOS (напр. раніше брали одне фото), дотягуємо решту
    // (обкладинка репосту — не фото допису: якщо з'явилися справжні, вона поступається їм)
    let gallery = plain || (prev?.cover && urls.length) ? [] : [...(prev?.gallery || (prev?.image ? [prev.image] : []))];
    for (let k = gallery.length; k < urls.length; k++) {
      const f = await download(urls[k], k ? `${safeId}-${k + 1}` : safeId);
      if (!f) break;
      gallery.push(f); fetched++;
      if (!/^https?:/.test(f)) local++;
    }
    const video = (p.attachments?.data || []).some((a) => /video/.test(a.media_type || "")) || /video/.test(p.status_type || "");
    const item = { id: p.id, date: p.created_time, text, image: gallery[0] || "", gallery, url: postUrl(p.id, p.permalink_url) };
    if (video) item.video = true;
    // репост допису з групи: Facebook віддає замість вкладення заглушку «матеріал недоступний», без фото.
    // Сайт покаже обкладинку й посилання «Фото й відео — у дописі на Facebook».
    if (!all.length && (p.attachments?.data || []).some((a) => UNAVAILABLE.test(`${a.title || ""} ${a.description || ""}`) || /facebook\.com\/groups\//.test(a.url || ""))) item.shared = true;
    if (all.length > gallery.length) item.morePhotos = all.length; // решта фото лише у Facebook
    if (prev?.cover && gallery.length && !urls.length) item.cover = true;
    if (prev?.coverTry && !gallery.length) item.coverTry = prev.coverTry;
    if (urls[0]) remote["fb:" + p.id] = urls[0];
    if (!prev) added++;
    else if (prev.text !== text) updated++;
    known.set(p.id, item);
  }

  // «Без фото з Facebook» в адмін-панелі: фото прибираються і з давніх дописів (файли зникнуть нижче)
  for (const q of known.values()) if (noPhoto.has(numOf(q.id)) && (q.image || q.gallery?.length)) { q.image = ""; q.gallery = []; delete q.cover; }

  // обкладинки для репостів із групи (scripts/fb-cover.mjs): потроху за один запуск, спершу новіші й ті, яких ще
  // не пробували. Якщо зображення не знайшлося, пробуємо ще тричі: наступного запуску, через 12 і через 48 годин,
  // а далі лишається тематична обкладинка
  // Новини про дітей з особливими освітніми потребами обкладинки не отримують: кадр показав би саме цих дітей
  const SENSITIVE = /(?<!\p{L})ООП(?!\p{L})|особлив\p{L}*\s+освітн\p{L}*\s+потреб|інклюз|інвалід/iu;
  const RETRY = [0, 1, 12, 48], bare = (q) => q.shared && !q.gallery?.length, tries = (q) => q.coverTry?.n || 0;
  const due = [...known.values()]
    .filter((q) => bare(q) && !SENSITIVE.test(q.text) && !noCover.has(numOf(q.id)) && tries(q) < RETRY.length && Date.now() - new Date(q.coverTry?.at || 0) >= RETRY[tries(q)] * 36e5)
    .sort((a, b) => tries(a) - tries(b) || new Date(b.date) - new Date(a.date)).slice(0, Math.max(0, COVERS));
  let covers = 0, blanks = 0;
  for (const q of due) {
    if (q !== due[0]) await new Promise((ok) => setTimeout(ok, 3000));
    let refused = false, blank = false;
    try {
      const src = await findCover(q.url), f = src && await download(src, q.id.replace(/[^\w-]/g, "_") + "-cover", (b) => (blank = isBlank(b)));
      if (f) { q.image = f; q.gallery = [f]; q.cover = true; delete q.coverTry; remote["fb:" + q.id] = src; covers++; continue; }
    } catch (e) { refused = true; console.log(`Обкладинки репостів: ${e.message}. Решту спробую наступного разу.`); }
    if (blank) blanks++; // кадр уже не зміниться, тому більше не пробуємо
    q.coverTry = { n: blank ? RETRY.length : tries(q) + 1, at: new Date().toISOString() };
    if (refused) break;
  }

  // фото, збережені раніше в репозиторії, переїжджають у Cloudflare (файл з images/ прибирається нижче)
  let moved = 0;
  if (CLOUD) for (const q of known.values()) {
    const g = q.gallery || (q.image ? [q.image] : []);
    for (let k = 0; k < g.length; k++) {
      const m = /^images\/([\w-]+\.(jpe?g|png|webp))$/i.exec(g[k]);
      if (!m || !existsSync(path.join(root, g[k]))) continue;
      const u = await upload(await readFile(path.join(root, g[k])), m[1], TYPE[m[2].toLowerCase()]);
      if (u) { g[k] = u; moved++; }
    }
    q.gallery = g; q.image = g[0] || "";
  }
  if (moved) console.log(`Перенесено фото з репозиторію в Cloudflare: ${moved}.`);

  const posts = [...known.values()]
    .sort((a, b) => new Date(b.date) - new Date(a.date))
    .slice(0, KEEP > 0 ? KEEP : undefined);

  const file = (updated) => JSON.stringify({ updated, source: "facebook", pageUrl: `https://www.facebook.com/${pageId}`, posts }, null, 2) + "\n";
  // Коли нового немає, час оновлення міняємо лише раз на день (сайт показує тільки дату):
  // інакше кожен запуск робив би порожній коміт і зайве збирання сайту
  const now = new Date().toISOString(), day = (t) => new Date(t).toLocaleDateString("en-CA", { timeZone: "Europe/Kyiv" });
  if (before === file(existing.updated) && day(existing.updated) === day(now)) console.log("Нового немає, posts.json без змін.");
  else await writeFile(postsFile, file(now));
  await writeFile(path.join(root, ".remote-images.json"), JSON.stringify(remote));

  // прибираємо фото публікацій, які вже випали зі списку або більше не використовуються
  const used = new Set(posts.flatMap((q) => q.gallery || [q.image]).filter((f) => f && !/^https?:/.test(f)).map((f) => path.basename(f)));
  let removed = 0;
  for (const f of await readdir(imagesDir)) {
    if (!used.has(f) && /\.(jpe?g|png|webp)$/i.test(f)) { await unlink(path.join(imagesDir, f)); removed++; }
  }
  if (removed) console.log(`Видалено фото, які більше не потрібні: ${removed}.`);
  if (fetched) console.log(`Збережено нових фото: ${fetched}` + (!CLOUD ? "." : local ? `, з них ${local} поки в репозиторії.` : " (у Cloudflare)."));
  if (CLOUD) await cleanCloud(posts);
  const shares = posts.filter((q) => q.shared), left = shares.filter(bare).length;
  if (shares.length) console.log(`Репостів із групи: ${shares.length}, нових обкладинок: ${covers}` + (blanks ? `, пропущено порожніх кадрів: ${blanks}` : "") + (left ? `, без зображення: ${left} — на сайті вони з тематичною обкладинкою (README, «Репости з групи Facebook»)` : "") + ".");
  console.log(`Готово: ${posts.length} публікацій, нових: ${added}, змінених: ${updated}` + (skipped ? `, пропущено без тексту й фото: ${skipped}` : "") + ".");
}

// фото в Cloudflare від дописів, яких більше немає (сховані чи видалені). Обережно: якщо зникає підозріло
// багато, нічого не видаляємо — це радше помилка, ніж справжнє прибирання (копія все одно є на Google Диску)
async function cleanCloud(posts) {
  try {
    const used = new Set(posts.flatMap((q) => q.gallery || [q.image]).filter((f) => f && f.startsWith(MEDIA_URL + "/")).map((f) => f.slice(MEDIA_URL.length + 1)));
    const r = await media("/_list?prefix=fb/");
    if (!r.ok) throw new Error("список фото: " + r.status);
    const keys = (await r.json()).objects.map((o) => o.key), extra = keys.filter((k) => !used.has(k));
    console.log(`У Cloudflare фото: ${keys.length}.`);
    if (!extra.length) return;
    if (!used.size || extra.length > Math.max(10, keys.length * 0.3)) { console.log(`Не використовуються ${extra.length} з ${keys.length} фото — забагато, нічого не видаляю.`); return; }
    for (const k of extra) await media("/" + k, { method: "DELETE" });
    console.log(`Видалено з Cloudflare фото, які більше не потрібні: ${extra.length}.`);
  } catch (e) { console.log("Прибирання фото в Cloudflare пропущено — " + e.message); }
}

main().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
