// Cloudflare Worker «lyceum-baza»: захищені бази для сторінок «Секретар» і «Робота завуча». Клієнт — admin/baza/baza.js.
//
// Три замки:
//   1. Список людей. Базу відкриває лише той, хто є в її списку (таблиця people), навіть якщо інші теж можуть змінювати сайт.
//      Хто звертається, Worker питає в GitHub за токеном входу в адмін-панель; самого токена не зберігає.
//      Список веде власник сайту (адміністратор репозиторію). Записів він не отримає, поки не додасть себе.
//   2. Шифр. Записи сторінка шифрує паролем ще в браузері. Сюди потрапляє лише шифр: прочитати його не може
//      ні Worker, ні Cloudflare, ні власник облікового запису. Видно тільки, скільки записів, коли й ким їх змінено.
//   3. Повернення назад. Базу можна відновити станом на будь-яку хвилину за останні 7 днів (D1 Time Travel, команда — у README).
//
//   GET  /<розділ>               → { me: { login, admin, in }, on, ready, seq?, key?, ver?, people? } — ключ і номер зміни лише людям зі списку
//   GET  /<розділ>/rows?after=N&key=K → { seq, rows: [[номер зміни, id, шифр, хто, коли]], more } — що змінилося після N
//   POST /<розділ>/rows          ← { after: N, key: K, rows: [[id, шифр]] } → { seq, at, who } або 409 { seq }: тим часом записав хтось інший, спершу візьміть його зміни
//                                  K — який ключ бази має сторінка: якщо базу створили наново, записи зі старим ключем у неї не потраплять
//   POST /<розділ>/key           ← { was: ver, key } → { ver } — загорнутий паролем ключ бази; сам пароль сюди не потрапляє
//   POST /<розділ>/people        ← { add: "логін" } або { del: номер } → { people }
//
// Підключення (Workers & Pages → lyceum-baza → Settings → Bindings):
//   • SEKRETAR — база D1 «lyceum-sekretar», ZAVUCH — база D1 «lyceum-zavuch». Обидві створено з Data location → Specify jurisdiction → EU:
//     такі бази працюють і зберігаються лише в Європейському Союзі. Таблиці Worker створює сам.
//   • RL — обмеження частоти запитів (300 за хвилину з однієї адреси), як у lyceum-stats.
// При зміні домену сайту: допишіть нову адресу в SITES нижче або Settings → Variables → SITE = нова адреса (без / у кінці).

const REPO = "education-zakarpattia-ua/kushnytsia-lyceum";
// адреси сайту, яким відповідає Worker; остання — стара, на час переїзду
const SITES = ["https://kushnytsia-lyceum.education.in.ua", "https://kushnytsia-lyceum.education.zakarpattia.ua"];
// адреса сторінки, якщо вона наша, а чужій — головна адреса сайту: тоді браузер відповіді їй не покаже
const siteOf = (req, env) => { const all = env.SITE ? [env.SITE] : SITES, from = req.headers.get("Origin"); return all.includes(from) ? from : all[0]; };
const BASES = { sekretar: "SEKRETAR", zavuch: "ZAVUCH" };          // розділ → ім'я підключеної бази
const MAX_BODY = 1900000, MAX_ROWS = 500, PAGE = 300000;           // рядок у D1 — до 2 МБ; відповідь — частинами приблизно по 300 КБ (на безкоштовному плані Worker має 10 мс процесора на запит)

const SCHEMA = [
  // seq — номер останньої зміни в базі, lock — загорнутий ключ, ver — котрий він за ліком
  "CREATE TABLE IF NOT EXISTS head (one INTEGER PRIMARY KEY CHECK (one = 1), seq INTEGER NOT NULL DEFAULT 0, ver INTEGER NOT NULL DEFAULT 0, lock TEXT)",
  "INSERT OR IGNORE INTO head (one) VALUES (1)",
  "CREATE TABLE IF NOT EXISTS people (uid INTEGER PRIMARY KEY, login TEXT NOT NULL, at TEXT NOT NULL, who TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS records (seq INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, data TEXT NOT NULL, who TEXT NOT NULL, at TEXT NOT NULL)",
];
const MEMBER = "EXISTS (SELECT 1 FROM people WHERE uid = ?1)";

class Fail extends Error { constructor(status, error, extra) { super(error); this.status = status; this.body = { error, ...extra }; } }

const github = (path, token) => fetch("https://api.github.com" + path, {
  headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json", "User-Agent": "lyceum-baza-worker" },
  signal: AbortSignal.timeout(10000),
}).catch(() => { throw new Fail(503, "github"); });

// хто звертається: { uid, login, admin, token }. Відповідь GitHub пам'ятаємо 5 хвилин (за відбитком токена); список людей перевіряємо щоразу
const known = new Map();
async function caller(req) {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token || token.length > 400) throw new Fail(401, "auth");
  const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const was = known.get(hash);
  if (was && was.until > Date.now()) return { ...was, token };
  const [repo, user] = await Promise.all([github("/repos/" + REPO, token), github("/user", token)]);
  if (repo.status === 401 || user.status === 401) throw new Fail(401, "auth");
  if (repo.status === 404) throw new Fail(403, "noperm");
  if (!repo.ok || !user.ok) throw new Fail(503, "github");
  const p = (await repo.json()).permissions || {}, u = await user.json();
  if (!(p.push || p.maintain || p.admin)) throw new Fail(403, "noperm");
  if (!Number.isSafeInteger(u.id) || !u.login) throw new Fail(503, "github");
  const me = { uid: u.id, login: String(u.login), admin: !!p.admin, until: Date.now() + 5 * 60 * 1000 };
  if (known.size > 100) known.clear();
  known.set(hash, me);
  return { ...me, token };
}

// кілька запитів до бази однією дією; у щойно створеній базі спершу робимо таблиці
async function batch(db, list) {
  const run = () => db.batch(list.map(([sql, ...args]) => (args.length ? db.prepare(sql).bind(...args) : db.prepare(sql))));
  try { return await run(); } catch (e) {
    if (!/no such table/i.test(String(e && e.message))) throw e;
    await db.batch(SCHEMA.map((sql) => db.prepare(sql)));
    return run();
  }
}

async function body(req) {
  const n = Number(req.headers.get("Content-Length") || 0);
  if (!(n > 0)) throw new Fail(400, "bad");
  if (n > MAX_BODY) throw new Fail(413, "big");
  let x;
  try { x = JSON.parse(await req.text()); } catch { throw new Fail(400, "bad"); }
  if (!x || typeof x !== "object") throw new Fail(400, "bad");
  return x;
}

const PEOPLE = ["SELECT uid, login, at, who FROM people ORDER BY at, uid"];

async function state(db, me) {
  const [h, p] = await batch(db, [["SELECT seq, ver, lock FROM head"], PEOPLE]);
  const { seq, ver, lock } = h.results[0], people = p.results, mine = people.some((x) => x.uid === me.uid);
  return {
    me: { login: me.login, admin: me.admin, in: mine }, on: people.length > 0, ready: !!lock,
    ...(mine ? { seq, ver, key: lock ? JSON.parse(lock) : null } : {}),
    ...(mine || me.admin ? { people } : {}),
  };
}

const HEAD = ["SELECT seq, lock ->> '$.id' AS key FROM head"];
function check(mine, head, key) {
  if (!mine.results[0].ok) throw new Fail(403, "denied");
  if (!head.results[0].key) throw new Fail(409, "nokey");
  if (head.results[0].key !== key) throw new Fail(409, "key");
  return head.results[0].seq;
}

async function rows(db, me, q) {
  const after = Number(q.get("after") || 0);
  if (!(Number.isSafeInteger(after) && after >= 0)) throw new Fail(400, "bad");
  const [mine, h, r] = await batch(db, [
    [`SELECT ${MEMBER} AS ok`, me.uid],
    HEAD,
    [`SELECT seq, id, data, who, at FROM (SELECT *, SUM(LENGTH(data)) OVER (ORDER BY seq) - LENGTH(data) AS sofar FROM (SELECT * FROM records WHERE seq > ?2 AND ${MEMBER} ORDER BY seq LIMIT ${MAX_ROWS})) WHERE sofar < ${PAGE} ORDER BY seq`, me.uid, after],
  ]);
  const seq = check(mine, h, q.get("key")), list = r.results.map((x) => [x.seq, x.id, x.data, x.who, x.at]);
  return { seq, rows: list, more: list.length > 0 && list[list.length - 1][0] < seq };
}

// Записати можна лише поверх того, що вже бачив: after — номер останньої відомої зміни. Інакше двоє видали б однаковий номер наказу
async function write(db, me, x) {
  const { after, key: k, rows: list } = x;
  if (!(Number.isSafeInteger(after) && after >= 0) || typeof k !== "string" || !Array.isArray(list) || !list.length || list.length > MAX_ROWS) throw new Fail(400, "bad");
  const ids = new Set();
  for (const r of list) {
    if (!Array.isArray(r) || r.length !== 2 || !/^[\w-]{16,64}$/.test(r[0]) || typeof r[1] !== "string" || !/^[A-Za-z0-9+/]{16,}={0,2}$/.test(r[1]) || ids.has(r[0])) throw new Fail(400, "bad");
    ids.add(r[0]);
  }
  const free = `(SELECT seq FROM head) = ?2 AND (SELECT lock ->> '$.id' FROM head) = ?3 AND ${MEMBER}`, at = new Date().toISOString();
  const [mine, , up, h] = await batch(db, [
    [`SELECT ${MEMBER} AS ok`, me.uid],
    [`INSERT INTO records (seq, id, data, who, at) SELECT CAST(?2 AS INTEGER) + j.key + 1, j.value ->> 0, j.value ->> 1, ?4, ?5 FROM json_each(?6) AS j WHERE ${free}
      ON CONFLICT (id) DO UPDATE SET seq = excluded.seq, data = excluded.data, who = excluded.who, at = excluded.at`, me.uid, after, k, me.login, at, JSON.stringify(list)],
    [`UPDATE head SET seq = seq + CAST(?4 AS INTEGER) WHERE ${free}`, me.uid, after, k, list.length],
    HEAD,
  ]);
  const seq = check(mine, h, k);
  if (!up.meta.changes) throw new Fail(409, "conflict", { seq });
  return { seq, at, who: me.login };
}

// Ключ бази, загорнутий паролем. Поки в базі є записи, підмінити сам ключ (key.id) не можна: інакше їх уже ніхто не прочитає
async function key(db, me, x) {
  const { was, key: k } = x, text = JSON.stringify(k || null);
  if (!(Number.isSafeInteger(was) && was >= 0) || !k || typeof k !== "object" || !/^[\w-]{8,64}$/.test(k.id || "") || text.length > 4000) throw new Fail(400, "bad");
  const [mine, up, h] = await batch(db, [
    [`SELECT ${MEMBER} AS ok`, me.uid],
    [`UPDATE head SET lock = ?2, ver = ver + 1 WHERE ver = ?3 AND (lock IS NULL OR seq = 0 OR lock ->> '$.id' = ?4) AND ${MEMBER}`, me.uid, text, was, k.id],
    ["SELECT ver FROM head"],
  ]);
  if (!mine.results[0].ok) throw new Fail(403, "denied");
  if (!up.meta.changes) throw new Fail(409, "exists");
  return { ver: h.results[0].ver };
}

async function people(db, me, x) {
  if (!me.admin) throw new Fail(403, "owner");
  if (x.del !== undefined) {
    if (!Number.isSafeInteger(x.del)) throw new Fail(400, "bad");
    const r = await batch(db, [["DELETE FROM people WHERE uid = ?1", x.del], PEOPLE]);
    return { people: r[1].results };
  }
  const login = String(x.add || "").trim().replace(/^@/, "");
  if (!/^[a-z\d](?:-?[a-z\d]){0,38}$/i.test(login)) throw new Fail(422, "login");
  // Чи відкриє ця людина адмін-панель. Не сказав GitHub (403) — додаємо за самим логіном: право змінювати сайт однаково перевіряється, коли вона звертається
  let r = await github(`/repos/${REPO}/collaborators/${login}/permission`, me.token);
  const untold = r.status === 403;
  if (untold) r = await github("/users/" + login, me.token);
  if (r.status === 401) throw new Fail(401, "auth");
  if (r.status === 404) throw new Fail(422, "login");
  if (!r.ok) throw new Fail(503, "github");
  const p = await r.json(), u = (untold ? p : p.user) || {};
  if (untold ? u.type !== "User" : !["admin", "maintain", "write"].includes(p.permission)) throw new Fail(422, untold ? "login" : "nopush");
  if (!Number.isSafeInteger(u.id)) throw new Fail(503, "github");
  // номер, а не логін: логін на GitHub можна змінити, і його може взяти хтось інший
  const out = await batch(db, [["INSERT INTO people (uid, login, at, who) VALUES (?1, ?2, ?3, ?4) ON CONFLICT (uid) DO UPDATE SET login = excluded.login", u.id, String(u.login), new Date().toISOString(), me.login], PEOPLE]);
  return { people: out[1].results };
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url), [, base, what = "", extra] = url.pathname.split("/");
    const cors = { "Access-Control-Allow-Origin": siteOf(req, env), "Access-Control-Allow-Headers": "Authorization, Content-Type", Vary: "Origin" };
    const reply = (json, status = 200) => Response.json(json, { status, headers: { ...cors, "Cache-Control": "no-store" } });
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...cors, "Access-Control-Allow-Methods": "GET, POST", "Access-Control-Max-Age": "86400" } });
    if (url.pathname === "/") return new Response("Захищені бази Кушницького ліцею.", { headers: { "Content-Type": "text/plain; charset=utf-8" } });
    const act = Object.hasOwn(BASES, base) && extra === undefined ? { "GET ": state, "GET rows": rows, "POST rows": write, "POST key": key, "POST people": people }[`${req.method} ${what}`] : null;
    if (!act) return reply({ error: "notfound" }, 404);
    try {
      const db = env[BASES[base]];
      if (!db) throw new Fail(501, "nobase");                     // базу ще не підключено
      if (env.RL && !(await env.RL.limit({ key: req.headers.get("CF-Connecting-IP") || "-" })).success) throw new Fail(429, "rate");
      const me = await caller(req);
      return reply(await act(db, me, req.method === "POST" ? await body(req) : url.searchParams));
    } catch (e) {
      if (e instanceof Fail) return reply(e.body, e.status);
      const message = String(e && e.message);
      console.log(JSON.stringify({ event: "error", path: url.pathname, message: message.slice(0, 300) })); // без вмісту запиту
      return /exceeded.*(limit|quota)|daily.*limit/i.test(message) ? reply({ error: "limit" }, 503) : reply({ error: "server" }, 500);
    }
  },
};
