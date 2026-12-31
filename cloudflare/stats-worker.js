// Cloudflare Worker «lyceum-stats»: статистика відвідувань сайту ліцею.
//
//   POST /e     — події з сайту (надсилає stats.js): приймаються лише з адреси сайту
//   GET  /data?from=2026-12-01&to=2026-12-31 (або from=all — за весь час) — зведені дані для сторінки /admin/stats/:
//                 лише для тих, хто має право змінювати сайт
//                 (сторінка передає токен входу в адмін-панель, Worker питає GitHub, чи є доступ; токен не зберігається)
//
// Зберігаються лише суми за день («22 грудня розклад відкрили 40 разів»). Немає ні cookies, ні IP-адрес, ні номерів
// відвідувачів. IP використовується тільки в пам'яті, щоб обмежити кількість запитів за хвилину.
//
// Підключення (Workers & Pages → lyceum-stats → Settings → Bindings):
//   • DB — база D1 «lyceum-stats», таблиця hits (день, вид, значення, кількість):
//     CREATE TABLE hits (d TEXT NOT NULL, k TEXT NOT NULL, v TEXT NOT NULL, n INTEGER NOT NULL, PRIMARY KEY (d, k, v)) WITHOUT ROWID
//   • RL — обмеження частоти запитів (300 за хвилину з однієї адреси).
// При зміні домену сайту: допишіть нову адресу в SITES нижче або Settings → Variables → SITE = нова адреса (без / у кінці).

const REPO = "education-zakarpattia-ua/kushnytsia-lyceum";
// адреси сайту, яким відповідає Worker; остання — стара, на час переїзду
const SITES = ["https://kushnytsia-lyceum.education.in.ua", "https://kushnytsia-lyceum.education.zakarpattia.ua"];
// адреса сторінки, якщо вона наша, а чужій — головна адреса сайту: тоді браузер відповіді їй не покаже
const siteOf = (req, env) => { const all = env.SITE ? [env.SITE] : SITES, from = req.headers.get("Origin"); return all.includes(from) ? from : all[0]; };
// боти й перегляд посилань у месенджерах; Cubot — не бот, а марка телефонів
const BOT = /(?<!cu)bot|crawl|spider|preview|externalhit|headless|lighthouse|monitor/i;
// види подій і дозволені значення
const KINDS = {
  visit: /^$/, day: /^$/, month: /^$/, new: /^$/,
  dev: /^(phone|tablet|desktop)$/, lang: /^(uk|en)$/, src: /^[a-z0-9][a-z0-9.-]{1,59}$/,
  view: /^[a-z][a-z0-9-]{0,40}$/, cls: /^\d{1,2}[a-z]?$/, news: /^[\w-]{1,80}$/,
  doc: /^[^\n\/<>]{1,110}\.[a-z]{3,4}$/, act: /^[a-z]{2,20}$/,
};

const kyiv = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Kyiv", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" });
function kyivNow() {
  const p = Object.fromEntries(kyiv.formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { day: p.year + "-" + p.month + "-" + p.day, hour: p.hour };
}

async function collect(req, env, ctx) {
  if (req.headers.get("Origin") !== siteOf(req, env)) return new Response("Forbidden", { status: 403 });
  if (Number(req.headers.get("Content-Length") || 0) > 8000 || BOT.test(req.headers.get("User-Agent") || "")) return new Response(null, { status: 204 });
  if (env.RL && !(await env.RL.limit({ key: req.headers.get("CF-Connecting-IP") || "-" })).success) return new Response(null, { status: 429 });
  let list;
  try { list = JSON.parse((await req.text()).slice(0, 8000)).e; } catch { return new Response("Bad request", { status: 400 }); }
  if (!Array.isArray(list)) return new Response("Bad request", { status: 400 });

  const { day, hour } = kyivNow(), sum = new Map();
  const add = (k, v) => sum.set(k + "\n" + v, (sum.get(k + "\n" + v) || 0) + 1);
  for (const x of list.slice(0, 20)) {
    if (!Array.isArray(x)) continue;
    const k = String(x[0]), v = String(x[1] ?? "");
    if (!Object.hasOwn(KINDS, k) || !KINDS[k].test(v)) continue;
    add(k, v);
    if (k === "visit") add("hour", hour);
  }
  if (sum.size) {
    const rows = [...sum].map(([kv, n]) => [day, ...kv.split("\n"), n]);
    const sql = "INSERT INTO hits (d, k, v, n) VALUES " + rows.map(() => "(?, ?, ?, ?)").join(", ") + " ON CONFLICT (d, k, v) DO UPDATE SET n = n + excluded.n";
    ctx.waitUntil(env.DB.prepare(sql).bind(...rows.flat()).run().catch((e) => console.log(JSON.stringify({ event: "db_error", message: String(e && e.message) }))));
  }
  return new Response(null, { status: 204 });
}

// чи має власник токена право змінювати сайт; відповідь GitHub пам'ятаємо 10 хвилин (за відбитком токена)
const known = new Map();
async function access(req, env) {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token || token.length > 400) return 401;
  const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)))].map((b) => b.toString(16).padStart(2, "0")).join("");
  if ((known.get(hash) || 0) > Date.now()) return 200;
  const r = await fetch((env.GITHUB_API || "https://api.github.com") + "/repos/" + REPO, {
    headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json", "User-Agent": "lyceum-stats-worker" },
  });
  if (r.status === 401) return 401;
  if (r.status === 404) return 403;
  if (!r.ok) return 502;
  const p = (await r.json()).permissions || {};
  if (!(p.push || p.maintain || p.admin)) return 403;
  if (known.size > 100) known.clear();
  known.set(hash, Date.now() + 10 * 60 * 1000);
  return 200;
}

async function data(req, env, url, cors) {
  const code = await access(req, env);
  if (code !== 200) return Response.json({ error: code }, { status: code, headers: cors });
  const to = url.searchParams.get("to") || "", all = url.searchParams.get("from") === "all", D = /^\d{4}-\d{2}-\d{2}$/;
  const since = (await env.DB.prepare("SELECT MIN(d) AS d FROM hits").all()).results[0]?.d || null; // перший день збору даних
  const from = all ? (since && since < to ? since : to) : url.searchParams.get("from") || "";
  if (!D.test(from) || !D.test(to) || from > to) return Response.json({ error: 400 }, { status: 400, headers: cors });
  const days = Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1;
  if (!(days >= 1 && (all || days <= 800))) return Response.json({ error: 400 }, { status: 400, headers: cors });
  const shift = (s, n) => new Date(Date.parse(s) + n * 864e5).toISOString().slice(0, 10);
  // попередній період такої самої довжини; якщо «сьогодні» ще триває — без відповідного йому дня
  const pFrom = shift(from, -days), pTo = shift(to, -days - (to === kyivNow().day && days > 1 ? 1 : 0));
  const [line, sums, months] = await env.DB.batch([
    env.DB.prepare("SELECT d, k, SUM(n) AS n FROM hits WHERE d BETWEEN ? AND ? AND k IN ('visit', 'day', 'view') GROUP BY d, k").bind(pFrom, to),
    env.DB.prepare("SELECT k, v, SUM(n) AS n FROM hits WHERE d BETWEEN ? AND ? AND k NOT IN ('visit', 'day') GROUP BY k, v ORDER BY n DESC LIMIT 1200").bind(from, to),
    ...(all ? [env.DB.prepare("SELECT substr(d, 1, 7) AS m, k, SUM(n) AS n FROM hits WHERE k IN ('visit', 'month', 'view') GROUP BY m, k ORDER BY m DESC")] : []),
  ]);
  const byDay = {}, prev = { visit: 0, day: 0, view: 0 };
  for (const r of line.results) {
    if (r.d >= from) (byDay[r.d] ||= {})[r.k] = r.n; else if (r.d <= pTo) prev[r.k] += r.n;
  }
  const by = {};
  for (const r of sums.results) (by[r.k] ||= []).push([r.v, r.n]);
  const byMonth = {};
  for (const r of months ? months.results : []) (byMonth[r.m] ||= {})[r.k] = r.n;
  return Response.json({ from, to, since, today: kyivNow().day, days: byDay, prev, by, months: byMonth }, { headers: { ...cors, "Cache-Control": "no-store" } });
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url), cors = { "Access-Control-Allow-Origin": siteOf(req, env), "Access-Control-Allow-Headers": "Authorization", Vary: "Origin" };
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...cors, "Access-Control-Allow-Methods": "GET, POST", "Access-Control-Max-Age": "86400" } });
    try {
      if (url.pathname === "/e" && req.method === "POST") return await collect(req, env, ctx);
      if (url.pathname === "/data" && req.method === "GET") return await data(req, env, url, cors);
    } catch (e) {
      console.log(JSON.stringify({ event: "error", path: url.pathname, message: String(e && e.message) }));
      return Response.json({ error: 500 }, { status: 500, headers: cors });
    }
    return new Response("Статистика сайту Кушницького ліцею.", { status: url.pathname === "/" ? 200 : 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  },
};
