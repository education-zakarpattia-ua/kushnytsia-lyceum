// Cloudflare Worker «lyceum-notify»: передає повідомлення для вчителів зі сторінки «Журнал замін» у Telegram і Viber.
// Браузер не може звертатися до цих сервісів напряму, тому між ними стоїть цей посередник.
//
//   POST /telegram/<метод>, POST /viber/<метод> — тіло { token, body }: токен бота (маркер каналу) і параметри методу.
//        У заголовку Authorization — токен входу в адмін-панель: Worker питає GitHub, чи може його власник змінювати сайт,
//        і лише тоді звертається до месенджера. Відповідь месенджера повертається як є.
//   /hook — адреса для службових подій каналу Viber: без неї Viber не дозволяє публікувати. Самих подій Worker не читає.
//
// Нічого не зберігає: токени лежать у журналі замін, зашифрованому спільним паролем. Секретів і прив'язок не потрібно.
// Адреса запиту до Telegram містить токен бота, тому трасування (Observability → Traces) для цього Worker'а не вмикайте.
// При зміні домену сайту: Settings → Variables → SITE = нова адреса (без / у кінці).

const REPO = "education-zakarpattia-ua/kushnytsia-lyceum";
const SITE = "https://kushnytsia-lyceum.education.zakarpattia.ua";
const MAX_BODY = 40000; // байтів

// які методи дозволено: лише те, що потрібно сторінці
const SERVICES = {
  telegram: {
    token: /^\d{5,16}:[\w-]{30,60}$/,
    methods: ["getMe", "getUpdates", "getChatMemberCount", "sendMessage", "editMessageText"],
    request: (method, token, body) => ({ url: `https://api.telegram.org/bot${token}/${method}`, headers: {}, body }),
  },
  viber: {
    token: /^[\w-]{30,100}$/,
    methods: ["get_account_info", "set_webhook", "post"],
    request: (method, token, body, hook) => ({
      url: `https://chatapi.viber.com/pa/${method}`, headers: { "X-Viber-Auth-Token": token },
      body: method === "set_webhook" ? { url: hook, event_types: ["failed"], send_name: false, send_photo: false } : body,
    }),
  },
};

// чи має власник токена право змінювати сайт; відповідь GitHub пам'ятаємо 10 хвилин (за відбитком токена)
const known = new Map();
async function access(req) {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  if (!token || token.length > 400) return 401;
  const hash = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)))].map((b) => b.toString(16).padStart(2, "0")).join("");
  if ((known.get(hash) || 0) > Date.now()) return 200;
  const r = await fetch("https://api.github.com/repos/" + REPO, {
    headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github+json", "User-Agent": "lyceum-notify-worker" },
    signal: AbortSignal.timeout(10000),
  });
  if (r.status === 401) return 401;
  if (r.status === 404) return 403;
  if (!r.ok) return 503;
  const p = (await r.json()).permissions || {};
  if (!(p.push || p.maintain || p.admin)) return 403;
  if (known.size > 100) known.clear();
  known.set(hash, Date.now() + 10 * 60 * 1000);
  return 200;
}

async function relay(req, url, reply) {
  const [, kind, method, extra] = url.pathname.split("/");
  const s = Object.hasOwn(SERVICES, kind) ? SERVICES[kind] : null;
  if (!s || extra !== undefined || !s.methods.includes(method)) return reply({ error: 404 }, 404);
  const code = await access(req);
  if (code !== 200) return reply({ error: code }, code);
  if (Number(req.headers.get("Content-Length") || 0) > MAX_BODY) return reply({ error: 413 }, 413);
  let data;
  try { data = JSON.parse((await req.text()).slice(0, MAX_BODY + 1)); } catch { return reply({ error: 400 }, 400); }
  const token = String((data && data.token) || ""), body = data && data.body && typeof data.body === "object" ? data.body : {};
  if (!s.token.test(token)) return reply({ error: 400 }, 400);
  const q = s.request(method, token, body, new URL("/hook", url).href);
  let answer;
  try {
    const r = await fetch(q.url, { method: "POST", headers: { "Content-Type": "application/json", ...q.headers }, body: JSON.stringify(q.body), signal: AbortSignal.timeout(20000) });
    answer = await r.json();
  } catch (e) {
    console.log(JSON.stringify({ event: "messenger_error", path: url.pathname, name: String(e && e.name) })); // без адреси запиту: у ній токен
    return reply({ error: 502 }, 502);
  }
  return reply(answer, 200);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const cors = { "Access-Control-Allow-Origin": env.SITE || SITE, "Access-Control-Allow-Headers": "Authorization, Content-Type", Vary: "Origin" };
    const reply = (json, status) => Response.json(json, { status, headers: { ...cors, "Cache-Control": "no-store" } });
    if (url.pathname === "/hook") return new Response("ok");
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...cors, "Access-Control-Allow-Methods": "POST", "Access-Control-Max-Age": "86400" } });
    if (req.method !== "POST") return new Response("Повідомлення для вчителів Кушницького ліцею.", { status: url.pathname === "/" ? 200 : 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
    try { return await relay(req, url, reply); } catch (e) {
      console.log(JSON.stringify({ event: "error", path: url.pathname, name: String(e && e.name) }));
      return reply({ error: 500 }, 500);
    }
  },
};
