// Імітація частини Telegram Bot API і Viber Channels Post API (у пам'яті) — для перевірок надсилання замін учителям
// без звернень до справжніх месенджерів. Відповіді — такі самі за будовою, як у справжніх сервісів.
// load(адреса) → Response: звідки месенджер бере зображення (типово нізвідки).
export function createFakeMessengers({ tgToken = "1234567890:AAFakeTokenForTests_0123456789abcdefgh", vbToken = "0123456789abcdef-0123456789abcdef-0123456789abcdef", github = {}, load } = {}) {
  const tg = { user: "zaminy_test_bot", updates: [], chats: new Map(), messages: [], next: 100, webhook: false, wait: 0 };
  const vb = { name: "Вчителі ліцею", members: [{ id: "vb-owner=", name: "Адміністратор", role: "superadmin" }], count: 41, hook: "", messages: [] };
  const calls = [];
  const bad = (code, description, parameters) => ({ ok: false, error_code: code, description, ...(parameters ? { parameters } : {}) });

  // зображення за посиланням: { type, bytes } або null, якщо не відкривається
  async function photo(url) {
    try { const r = await load(url); return r.ok ? { type: r.headers.get("content-type"), bytes: (await r.arrayBuffer()).byteLength } : null; } catch (e) { return null; }
  }
  // спільне для текстів і фото в Telegram: чи може бот писати в цю групу
  function refuse(b) {
    if (tg.wait) return bad(429, "Too Many Requests: retry after " + tg.wait, { retry_after: tg.wait });
    const c = tg.chats.get(String(b.chat_id));
    if (!c) return bad(400, "Bad Request: chat not found");
    if (c.kicked) return bad(403, "Forbidden: bot was kicked from the group chat");
    return c.to ? bad(400, "Bad Request: group chat was upgraded to a supergroup chat", { migrate_to_chat_id: Number(c.to) }) : null;
  }
  const boldOf = (text, list) => (list || []).filter((e) => e.type === "bold").map((e) => String(text).slice(e.offset, e.offset + e.length)).join("|");
  const put = (b, m) => { const x = { message_id: tg.next++, chat: String(b.chat_id), ...m }; tg.messages.push(x); return { message_id: x.message_id, chat: { id: b.chat_id } }; };

  const telegram = {
    getMe: () => ({ ok: true, result: { id: 1, is_bot: true, first_name: "Заміни", username: tg.user } }),
    getUpdates: () => (tg.webhook ? bad(409, "Conflict: can't use getUpdates method while webhook is active; use deleteWebhook to delete the webhook first") : { ok: true, result: tg.updates }),
    getChatMemberCount: (b) => { const c = tg.chats.get(String(b.chat_id)); return c && !c.kicked ? { ok: true, result: c.count || 46 } : bad(400, "Bad Request: chat not found"); },
    sendMessage(b) {
      const no = refuse(b);
      if (no) return no;
      if (!b.text) return bad(400, "Bad Request: message text is empty");
      if (b.text.length > 4096) return bad(400, "Bad Request: message is too long");
      return { ok: true, result: put(b, { text: b.text, preview: !(b.link_preview_options && b.link_preview_options.is_disabled), ...(b.entities ? { bold: boldOf(b.text, b.entities) } : {}) }) };
    },
    async sendPhoto(b) {
      const no = refuse(b);
      if (no) return no;
      if ((b.caption || "").length > 1024) return bad(400, "Bad Request: message caption is too long");
      const f = await photo(b.photo);
      if (!f || !/^image\//.test(f.type)) return bad(400, "Bad Request: failed to get HTTP URL content");
      return { ok: true, result: put(b, { photos: [b.photo], text: b.caption || "", bold: boldOf(b.caption, b.caption_entities) }) };
    },
    async sendMediaGroup(b) {
      const no = refuse(b), list = b.media || [];
      if (no) return no;
      if (list.length < 2 || list.length > 10) return bad(400, "Bad Request: wrong number of media in the album");
      if (list.some((x) => (x.caption || "").length > 1024)) return bad(400, "Bad Request: message caption is too long");
      for (const x of list) { const f = await photo(x.media); if (x.type !== "photo" || !f || !/^image\//.test(f.type)) return bad(400, "Bad Request: failed to send message #1 with the error message \"WEBPAGE_MEDIA_EMPTY\""); }
      return { ok: true, result: [put(b, { photos: list.map((x) => x.media), text: list[0].caption || "", bold: boldOf(list[0].caption, list[0].caption_entities) })] };
    },
    editMessageText(b) {
      const m = tg.messages.find((x) => x.message_id === b.message_id && x.chat === String(b.chat_id));
      if (!m) return bad(400, "Bad Request: message to edit not found");
      if (m.text === b.text) return bad(400, "Bad Request: message is not modified");
      m.text = b.text; m.edited = true;
      return { ok: true, result: { message_id: m.message_id } };
    },
  };
  const viber = {
    get_account_info: () => ({ status: 0, status_message: "ok", id: "pa:1", name: vb.name, uri: "teachers", subscribers_count: vb.count, members: vb.members }),
    set_webhook: (b) => { if (!/^https:\/\//.test(b.url || "")) return { status: 1, status_message: "invalidUrl" }; vb.hook = b.url; return { status: 0, status_message: "ok", event_types: b.event_types }; },
    async post(b) {
      if (!vb.hook) return { status: 10, status_message: "webhookNotSet" };
      if (!vb.members.some((m) => m.id === b.from)) return { status: 6, status_message: "receiverNotRegistered" };
      if (vb.fail && vb.messages.length >= vb.fail) return { status: 12, status_message: "tooManyRequests" };
      if (b.type === "picture") { // лише JPEG за посиланням на .jpeg, до 1 МБ; підпис обов'язковий, але може бути порожнім
        const f = /\.jpe?g$/.test(b.media || "") ? await photo(b.media) : null;
        if (!f || f.type !== "image/jpeg" || f.bytes > 1048576 || typeof b.text !== "string" || b.text.length > 768) return { status: 3, status_message: "badData" };
        vb.messages.push({ photo: b.media, text: b.text });
        return { status: 0, status_message: "ok", message_token: 5000 + vb.messages.length };
      }
      if (b.type !== "text" || !b.text || b.text.length > 7000) return { status: 3, status_message: "badData" };
      vb.messages.push(b.text);
      return { status: 0, status_message: "ok", message_token: 5000 + vb.messages.length };
    },
  };

  // замість справжнього fetch усередині Worker'а
  async function fetch(url, init = {}) {
    const u = new URL(url), h = new Headers(init.headers), body = init.body ? JSON.parse(init.body) : {};
    calls.push({ url: String(url), body });
    const json = (x, status = 200) => new Response(JSON.stringify(x), { status, headers: { "content-type": "application/json" } });
    if (u.host === "api.github.com") {
      const who = github[(h.get("authorization") || "").replace(/^Bearer /, "")];
      return who === undefined ? json({ message: "Bad credentials" }, 401) : who === null ? json({ message: "Not Found" }, 404) : json({ permissions: who });
    }
    if (u.host === "api.telegram.org") {
      const [, tok, method] = u.pathname.split("/"), r = tok !== "bot" + tgToken ? bad(401, "Unauthorized") : telegram[method] ? await telegram[method](body) : bad(404, "Not Found");
      return json(r, r.ok ? 200 : r.error_code);
    }
    if (u.host === "chatapi.viber.com") return json(h.get("x-viber-auth-token") !== vbToken ? { status: 2, status_message: "invalidAuthToken" } : await viber[u.pathname.replace("/pa/", "")](body));
    throw new TypeError("fetch failed: " + u.host);
  }
  return { fetch, calls, tg, vb, tgToken, vbToken };
}

// Worker як модуль: файл має export default, а поруч немає package.json, тому завантажуємо з тексту
export async function loadWorker(file) {
  const { readFile } = await import("node:fs/promises");
  return (await import("data:text/javascript;base64," + (await readFile(file)).toString("base64"))).default;
}
