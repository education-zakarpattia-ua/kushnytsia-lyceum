// Cloudflare Worker «lyceum-media»: сховище фото новин.
//
//   GET    /fb/123_456.jpg   — віддає фото (публічно; так його показує сайт)
//   PUT    /fb/123_456.jpg   — зберігає фото   ┐ лише для workflow цього репозиторію на GitHub (гілка main):
//   DELETE /fb/123_456.jpg   — видаляє фото    ├ запит підписує сам GitHub (OIDC-токен на кілька хвилин),
//   GET    /_list?prefix=fb/ — список фото     ┘ тож жодних паролів чи ключів зберігати не треба
//
// Фото лежать у R2, bucket «lyceum-media» (Workers & Pages → lyceum-media → Settings → Bindings: MEDIA_R2).
// Опис: README.md, розділ «Фото новин у Cloudflare R2 і копія на Google Диску».

const REPO = "education-zakarpattia-ua/kushnytsia-lyceum";
const REF = "refs/heads/main";
const AUDIENCE = "lyceum-media";
const ISSUER = "https://token.actions.githubusercontent.com";
const CACHE = "public, max-age=31536000, immutable";
const TYPES = /^image\/(jpeg|png|webp|gif|avif)$/;
const KEY = /^[a-z0-9][\w-]*(?:\/[\w-][\w.-]*)+$/i;
const MAX_BYTES = 20 * 1024 * 1024;

// відкриті ключі GitHub для перевірки підпису; однакові для всіх запитів, тому тримаються в пам'яті
let jwks = { at: 0, keys: [] };

async function publicKey(kid, issuer) {
  let k = jwks.keys.find((x) => x.kid === kid);
  if (!k && Date.now() - jwks.at > 30_000) {
    const r = await fetch(issuer + "/.well-known/jwks");
    if (!r.ok) throw new Error("jwks " + r.status);
    jwks = { at: Date.now(), keys: (await r.json()).keys || [] };
    k = jwks.keys.find((x) => x.kid === kid);
  }
  if (!k) throw new Error("невідомий ключ підпису");
  return crypto.subtle.importKey("jwk", { kty: k.kty, n: k.n, e: k.e, alg: "RS256", ext: true }, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
}

const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const json = (s) => JSON.parse(new TextDecoder().decode(bytes(s)));

// чи запит справді від workflow цього репозиторію з гілки main
async function allowed(req, env) {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const p = token.split(".");
  if (p.length !== 3) return false;
  const issuer = env.OIDC_ISSUER || ISSUER; // змінна потрібна лише для перевірки коду локально
  try {
    const head = json(p[0]), c = json(p[1]), now = Date.now() / 1000;
    if (head.alg !== "RS256" || c.iss !== issuer || c.aud !== AUDIENCE || c.repository !== REPO || c.ref !== REF) return false;
    if (!(c.exp > now - 30) || (c.nbf && c.nbf > now + 60)) return false;
    const key = await publicKey(head.kid, issuer);
    return await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, bytes(p[2]), new TextEncoder().encode(p[0] + "." + p[1]));
  } catch (e) {
    console.log(JSON.stringify({ event: "auth_error", message: String(e && e.message) }));
    return false;
  }
}

async function list(env, prefix) {
  const out = [];
  let cursor;
  do {
    const r = await env.MEDIA_R2.list({ prefix, cursor });
    out.push(...r.objects.map((o) => ({ key: o.key, size: o.size })));
    cursor = r.truncated ? r.cursor : undefined;
  } while (cursor);
  return out;
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const text = (s, status) => new Response(s, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Access-Control-Allow-Origin": "*" } });

    if (url.pathname === "/") return text("Фото новин Кушницького ліцею.", 200);
    if (url.pathname === "/_list") {
      if (!(await allowed(req, env))) return text("Forbidden", 403);
      return Response.json({ objects: await list(env, url.searchParams.get("prefix") || "") });
    }

    let key = "";
    try { key = decodeURIComponent(url.pathname.slice(1)); } catch { /* хибна адреса — 404 нижче */ }
    if (!KEY.test(key) || key.includes("..") || key.length > 300) return text("Not found", 404);

    if (req.method === "PUT") {
      if (!(await allowed(req, env))) return text("Forbidden", 403);
      const type = (req.headers.get("Content-Type") || "").split(";")[0].trim().toLowerCase();
      if (!TYPES.test(type)) return text("Лише зображення", 415);
      if (Number(req.headers.get("Content-Length") || 0) > MAX_BYTES) return text("Завеликий файл", 413);
      const data = await req.arrayBuffer();
      if (!data.byteLength || data.byteLength > MAX_BYTES) return text("Порожній або завеликий файл", 413);
      await env.MEDIA_R2.put(key, data, { httpMetadata: { contentType: type, cacheControl: CACHE } });
      return text("saved", 200);
    }
    if (req.method === "DELETE") {
      if (!(await allowed(req, env))) return text("Forbidden", 403);
      await env.MEDIA_R2.delete(key);
      return text("deleted", 200);
    }
    if (req.method !== "GET" && req.method !== "HEAD") return text("Method not allowed", 405);

    const f = req.method === "HEAD" ? await env.MEDIA_R2.head(key) : await env.MEDIA_R2.get(key);
    if (!f) return text("Not found", 404);
    const headers = {
      "Content-Type": f.httpMetadata?.contentType || "application/octet-stream", "Cache-Control": CACHE, ETag: f.httpEtag,
      "Access-Control-Allow-Origin": "*", "X-Content-Type-Options": "nosniff",
    };
    if (req.method === "HEAD") return new Response(null, { headers });
    if (req.headers.get("If-None-Match") === f.httpEtag) {
      await f.body.cancel();
      return new Response(null, { status: 304, headers });
    }
    return new Response(f.body, { headers });
  },
};
