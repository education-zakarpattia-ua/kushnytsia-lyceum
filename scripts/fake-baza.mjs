// Бази ліцею для тестів: справжній код Worker'а (cloudflare/baza-worker.js), дві бази SQLite у пам'яті й імітація GitHub.
// users: { токен: { id, login, perm: "admin" | "write" | "read" | "none" } } — хто є на GitHub і що йому можна в репозиторії сайту.
import { createFakeD1 } from "./fake-d1.mjs";
import { loadWorker } from "./fake-messengers.mjs";

export const REPO = "education-zakarpattia-ua/kushnytsia-lyceum", URL_BAZA = "https://lyceum-baza.example.workers.dev";

export async function createFakeBaza(users, o = {}) {
  const worker = await loadWorker(new URL("../cloudflare/baza-worker.js", import.meta.url).pathname);
  const env = { SEKRETAR: createFakeD1(), ZAVUCH: createFakeD1(), ...o.env };
  // down — немає інтернету; github — код відповіді GitHub замість звичайної; untold — GitHub не каже, хто що може в репозиторії; lost — скільки відповідей на запис загубити
  const net = { down: false, github: 0, untold: false, asked: [], log: [], lost: 0 };
  const json = (x, status = 200) => new Response(JSON.stringify(x), { status, headers: { "content-type": "application/json" } });
  const rights = (perm) => ({ admin: perm === "admin", maintain: perm === "admin", push: perm === "admin" || perm === "write", triage: false, pull: true });
  function github(url, init = {}) {
    const u = new URL(url), h = new Headers(init.headers), token = (h.get("authorization") || "").replace("Bearer ", ""), me = Object.hasOwn(users, token) ? users[token] : null;
    net.asked.push(u.pathname);
    if (net.github) return json({ message: "збій" }, net.github);
    if (!h.get("user-agent")) return json({ message: "Request forbidden by administrative rules" }, 403);   // GitHub відмовляє без User-Agent
    if (!me) return json({ message: "Bad credentials" }, 401);
    if (u.pathname === "/user") return json({ id: me.id, login: me.login });
    if (me.perm === "none") return json({ message: "Not Found" }, 404);
    if (u.pathname === "/repos/" + REPO) return json({ permissions: rights(me.perm) });
    const m = /^\/repos\/[^/]+\/[^/]+\/collaborators\/([^/]+)\/permission$/.exec(u.pathname), n = /^\/users\/([^/]+)$/.exec(u.pathname), login = ((m || n || [])[1] || "").toLowerCase(), who = Object.values(users).find((x) => x.login.toLowerCase() === login);
    if (m && net.untold) return json({ message: "Must have push access to view collaborator permission." }, 403);
    if (n && login === REPO.split("/")[0]) return json({ id: 100, login: n[1], type: "Organization" });
    return who ? json(m ? { permission: who.perm, user: { id: who.id, login: who.login } } : { id: who.id, login: who.login, type: "User" }) : json({ message: "Not Found" }, 404);
  }
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => (String(url).startsWith("https://api.github.com/") ? github(String(url), init) : real(url, init));
  // запит до Worker'а так, як його шле браузер
  async function call(url, init = {}) {
    if (net.down) throw new TypeError("Failed to fetch");
    const headers = new Headers(init.headers);
    if (init.body != null && !headers.has("content-length")) headers.set("content-length", String(Buffer.byteLength(init.body)));
    const u = new URL(url);
    net.log.push(`${init.method || "GET"} ${u.pathname}`);
    const r = await worker.fetch(new Request(URL_BAZA + u.pathname + u.search, { method: init.method || "GET", headers, body: init.body }), env);
    if (net.lost && init.method === "POST" && u.pathname.endsWith("/rows") && r.ok) { net.lost--; throw new TypeError("Failed to fetch"); } // записалося, а відповідь не дійшла
    return r;
  }
  return { env, net, users, fetch: call, close: () => { globalThis.fetch = real; } };
}
