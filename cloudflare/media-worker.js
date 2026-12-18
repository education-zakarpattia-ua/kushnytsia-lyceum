// Cloudflare Worker «lyceum-media»: сховище фото сайту в Cloudflare R2.
//
//   GET  /fb/123_456.jpg          — віддає файл (публічно; так сайт показує фото)
//   PUT  /fb/123_456.jpg          — зберігає файл (лише з ключем UPLOAD_TOKEN; так робить синхронізація з Facebook)
//   DELETE /fb/123_456.jpg        — видаляє файл (лише з ключем UPLOAD_TOKEN)
//   GET  /_list?cursor=…          — список файлів для резервної копії (з ключем BACKUP_TOKEN або UPLOAD_TOKEN)
//
// Налаштування в Cloudflare (Workers & Pages → lyceum-media → Settings):
//   • Bindings → R2 bucket: змінна MEDIA → сховище lyceum-media;
//   • Variables and Secrets: секрети UPLOAD_TOKEN і BACKUP_TOKEN — два різні довгі випадкові рядки.
// Інструкція: README.md, розділ «Фото новин у Cloudflare R2 і копія на Google Диску».

const CACHE = "public, max-age=31536000, immutable";

function bearer(req) {
  return (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const cors = { "Access-Control-Allow-Origin": "*" };
    if (!env.MEDIA) return new Response("Не підключено сховище R2 (binding MEDIA).", { status: 500 });
    const token = bearer(req);
    const canWrite = !!env.UPLOAD_TOKEN && token === env.UPLOAD_TOKEN;

    if (url.pathname === "/_list") {
      if (!(canWrite || (env.BACKUP_TOKEN && token === env.BACKUP_TOKEN))) return new Response("Forbidden", { status: 403 });
      const page = await env.MEDIA.list({
        cursor: url.searchParams.get("cursor") || undefined,
        prefix: url.searchParams.get("prefix") || undefined,
        limit: 1000,
      });
      const body = { objects: page.objects.map((o) => ({ key: o.key, size: o.size, uploaded: o.uploaded })), cursor: page.truncated ? page.cursor : "" };
      return new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json; charset=utf-8" } });
    }

    const key = decodeURIComponent(url.pathname.slice(1));
    if (!key || key.startsWith("_") || key.includes("..") || key.endsWith("/")) return new Response("Not found", { status: 404, headers: cors });

    if (req.method === "PUT" || req.method === "DELETE") {
      if (!canWrite) return new Response("Forbidden", { status: 403 });
      if (req.method === "DELETE") { await env.MEDIA.delete(key); return new Response("deleted"); }
      await env.MEDIA.put(key, req.body, {
        httpMetadata: { contentType: req.headers.get("Content-Type") || "application/octet-stream", cacheControl: CACHE },
      });
      return new Response("saved");
    }

    if (req.method === "GET" || req.method === "HEAD") {
      const obj = await env.MEDIA.get(key);
      if (!obj) return new Response("Not found", { status: 404, headers: cors });
      const headers = new Headers(cors);
      obj.writeHttpMetadata(headers);
      headers.set("ETag", obj.httpEtag);
      if (!headers.get("Cache-Control")) headers.set("Cache-Control", CACHE);
      return new Response(req.method === "HEAD" ? null : obj.body, { headers });
    }
    return new Response("Method not allowed", { status: 405 });
  },
};
