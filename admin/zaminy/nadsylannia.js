/*
 * Надсилання замін учителям: що вже надіслано, що відтоді змінилося, текст оновлення і звернення до Telegram та Viber.
 * Працює і в браузері, і в Node. Тест: node scripts/test-nadsylannia.mjs
 *
 * Розділи журналу (він увесь зашифрований спільним паролем):
 *   messenger: { telegram: { token, chat, title, bot, type: "channel" — якщо це канал }, viber: { token, from, title }, auto: 1 — надсилати після «Зберегти» без запитання }
 *   sent: { "<дата>": { at, by, via: "telegram", "viber", "telegram,viber", "copy" (скопійовано) чи "share" («Поділитися»),
 *            id: "група/повідомлення" в Telegram, k: { "клас|урок|відсутній": рішення }, x: рядки інших вкладок } }
 *   У k — що саме знають учителі: за цим видно зміни після надсилання. Для минулих днів лишається тільки коли й куди надіслано.
 *
 * Браузер не може звертатися до Telegram і Viber напряму, тому запити передає Cloudflare Worker lyceum-notify (cloudflare/notify-worker.js).
 * Вільні повідомлення колегам (вкладка «Повідомлення») — povidomlennia.js; надсилає їх той самий client.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./zaminy.js"));
  else root.Notify = factory(root.Zaminy);
})(typeof self !== "undefined" ? self : this, function (Z) {
  "use strict";
  const KINDS = { telegram: "Telegram", viber: "Viber" }, KEEP = 60; // скільки днів пам'ятати, коли надіслано
  const SIZE = { telegram: 4000, viber: 6500 }; // скільки знаків в одному повідомленні
  const TOKEN = { telegram: /^\d{5,16}:[\w-]{30,60}$/, viber: /^[\w-]{30,100}$/ };
  const obj = Z.obj, str = (x) => (typeof x === "string" ? x.trim() : ""), isYmd = (x) => /^\d{4}-\d{2}-\d{2}$/.test(x);
  const take = (x, keys) => Object.fromEntries(keys.filter((k) => str(x[k])).map((k) => [k, str(x[k])]));
  const sorted = (o) => Object.fromEntries(Object.entries(o).sort((a, b) => (a[0] < b[0] ? -1 : 1)));

  Z.addPart("messenger", (x) => {
    const tg = obj(x.telegram), vb = obj(x.viber), out = {};
    if (TOKEN.telegram.test(str(tg.token)) && /^-?\d+$/.test(str(tg.chat))) out.telegram = take(tg, ["token", "chat", "title", "bot", "type"]);
    if (TOKEN.viber.test(str(vb.token)) && str(vb.from)) out.viber = take(vb, ["token", "from", "title"]);
    if (x.auto && Object.keys(out).length) out.auto = 1;
    return out;
  }, 1);
  Z.addPart("sent", (x) => {
    const out = {};
    for (const d of Object.keys(x).filter((k) => isYmd(k) && str(obj(x[k]).at)).sort()) {
      const v = x[d];
      out[d] = take(v, ["at", "by", "via", "id", "x"]);
      if (v.k && typeof v.k === "object") out[d].k = sorted(Object.fromEntries(Object.entries(v.k).filter((e) => str(e[1]))));
    }
    return out;
  }, 1);

  const targets = (J) => Object.keys(KINDS).filter((k) => obj(J.messenger)[k]).map((kind) => Object.assign({ kind, name: KINDS[kind] }, J.messenger[kind]));

  // ---------- що знають учителі ----------
  const keyK = (r) => `${r.c}|${r.n}|${r.was}`;
  const sig = (it) => (it.x ? "x" : [it.t, it.s || "", it.r || ""].join("|")) + (it.note ? "#" + it.note : "");
  // Стан дня: { d, rows, n: рішень, open: уроків без заміни, mark: позначка про надсилання, k, x,
  //   isNew: ще не надсилали, fresh: нові й змінені уроки, gone: скасовані заміни, changed: скільки змін після надсилання }
  function stateOf(ctx, J, d, extra) {
    const rows = Z.isSchoolDay(ctx.T, d) ? Z.rowsFor(ctx, J, d) : [], set = rows.filter((r) => r.item), mark = obj(J.sent)[d] || null, old = mark && mark.k;
    const k = Object.fromEntries(set.map((r) => [keyK(r), sig(r.item)])), x = str(extra);
    const fresh = old ? set.filter((r) => old[keyK(r)] !== k[keyK(r)]) : [], gone = old ? Object.keys(old).filter((q) => !(q in k)) : [];
    return { d, rows, n: set.length, open: rows.length - set.length, mark, k, x, fresh, gone, isNew: !mark && set.length > 0, changed: fresh.length + gone.length + (old && x && x !== (mark.x || "") ? 1 : 0) };
  }
  // «3 урок · 5-А — заміни немає, урок за розкладом…»
  function goneLine(ctx, st, q) {
    const [c, n, was] = q.split("|"), cls = (ctx.T.classes || []).find((y) => y.id === c), sub = st.mark.k[q].split(/[|#]/)[0], who = sub === "x" ? "" : `${Z.shortName(sub)} не замінює, `;
    return `${n} урок · ${cls ? cls.name : c} — ${who}${st.rows.some((r) => keyK(r) === q) ? "нової заміни ще немає" : `урок за розкладом (${Z.shortName(was)})`}`;
  }
  // Текст на день. Якщо вчителі вже отримали заміни, а потім щось змінилося, — оновлення: увесь список, зміни позначено, скасоване — окремо.
  // o: { url: посилання на розклад, extra: рядки інших вкладок (чергування, контрольні), full: без позначок }
  function dayText(ctx, J, d, o) {
    o = o || {};
    const st = stateOf(ctx, J, d, o.extra), tail = str(o.extra) ? "\n\n" + str(o.extra) : "";
    if (!st.changed || o.full) return Z.shareText(ctx, J, d, o.url) + tail;
    const news = new Set(st.fresh.map(keyK)), after = st.gone.length ? ["Скасовано:", ...st.gone.map((q) => goneLine(ctx, st, q))] : [];
    if (!st.n) return [`Оновлено: замін на ${Z.dateOn(d)} більше немає.`, "", ...after].join("\n").trim() + tail;
    return Z.shareText(ctx, J, d, o.url, { title: `Оновлено: заміни уроків на ${Z.dateOn(d)}${news.size ? " (❗ — зміни)" : ""}:`, mark: (r) => (news.has(keyK(r)) ? "❗ " : ""), after }) + tail;
  }
  // Дні від сьогодні, про які вчителі ще не знають або де відтоді щось змінилося. on — надсилати: усі уроки розподілено й до дня не більше тижня.
  // o: { today, now: хвилини від півночі, extra: (дата) => рядки інших вкладок }
  function pending(ctx, J, o) {
    const out = [], end = (d) => { const b = Z.bellsOn(ctx.T, d), l = b[b.length - 1]; return l ? l[1].split(":").reduce((a, x) => a * 60 + +x, 0) : 1440; };
    for (const d of [...new Set([...J.items.map((i) => i.d), ...Object.keys(obj(J.sent))])].sort()) {
      if (d < o.today || !Z.isSchoolDay(ctx.T, d) || (d === o.today && o.now > end(d))) continue; // сьогоднішні уроки вже скінчилися
      const st = stateOf(ctx, J, d, o.extra ? o.extra(d) : "");
      if (st.isNew || st.changed) out.push(Object.assign(st, { on: !st.open && d <= Z.addDays(o.today, 7) }));
    }
    return out;
  }
  // журнал із позначкою «надіслано» для цих днів; m: { at, by, via, id? }
  function withMark(ctx, J, days, m, o) {
    const sent = Object.assign({}, J.sent);
    for (const d of days) { const st = stateOf(ctx, J, d, o.extra ? o.extra(d) : ""); sent[d] = Object.assign({}, m, { k: st.k, x: st.x }); }
    for (const d of Object.keys(sent)) if (d < Z.addDays(o.today, -KEEP)) delete sent[d]; else if (d < o.today) sent[d] = take(sent[d], ["at", "by", "via"]);
    return Object.assign({}, J, { sent });
  }
  // Попередні повідомлення в групі Telegram, які застаріли після оновлення цих днів: [{ id, text: чим їх замінити }].
  // Повідомлення про кілька днів лишаємо, якщо інший його день теж змінився, але зараз не надсилається.
  function outdated(ctx, J, days, o) {
    const sent = obj(J.sent), chat = (obj(obj(J.messenger).telegram).chat || "") + "/", ex = (d) => (o.extra ? o.extra(d) : ""), out = [];
    for (const id of new Set(days.map((d) => obj(sent[d]).id).filter((x) => x && x.startsWith(chat)))) {
      const all = Object.keys(sent).filter((d) => sent[d].id === id).sort();
      if (all.every((d) => days.includes(d) || (d >= o.today && !stateOf(ctx, J, d, ex(d)).changed))) out.push({ id, text: all.map((d) => (days.includes(d) ? `Заміни уроків на ${Z.dateOn(d)}: список змінено, дивіться новий нижче.` : dayText(ctx, J, d, { extra: ex(d), url: o.url }))).join("\n\n") });
    }
    return out;
  }
  // довгий текст — частинами, не розриваючи рядків
  function chunks(text, max) {
    const out = [];
    let cur = "";
    for (const l of String(text).split("\n").flatMap((x) => (x.length > max ? x.match(new RegExp(`[^]{1,${max}}`, "g")) : [x]))) {
      if (cur && cur.length + l.length + 1 > max) { out.push(cur.trim()); cur = l; } else cur = cur ? cur + "\n" + l : l;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  }

  // ---------- Telegram і Viber ----------
  // Групи й канали, у яких є бот: зі службових повідомлень, які Telegram зберігає добу. open — публічні (з власною назвою @…)
  function chatsOf(updates) {
    const by = new Map();
    for (const u of updates || []) {
      const m = u.message || u.edited_message || u.channel_post || u.edited_channel_post || u.my_chat_member;
      if (!m || !m.chat || !["group", "supergroup", "channel"].includes(m.chat.type)) continue;
      const id = String(m.chat.id), st = u.my_chat_member ? (u.my_chat_member.new_chat_member || {}).status : "", put = (i) => by.set(i, { id: i, title: m.chat.title || i, channel: m.chat.type === "channel", open: !!m.chat.username });
      if (m.migrate_to_chat_id) { by.delete(id); put(String(m.migrate_to_chat_id)); } else if (st === "left" || st === "kicked") by.delete(id); else put(id);
    }
    return [...by.values()];
  }
  const fail = (code, text, res) => Object.assign(new Error(text), { code, res });
  function tgError(r) {
    const t = String(r.description || ""), n = r.error_code;
    if (n === 401 || n === 404) return "Telegram не прийняв токен бота. Скопіюйте його ще раз із листування з @BotFather.";
    if (n === 409) return "Цього бота вже використовує інший сервіс. Створіть для замін окремого бота.";
    if (n === 429) return `Telegram просить зачекати ${obj(r.parameters).retry_after || 30} с і надіслати ще раз.`;
    if (n === 403 || /chat not found|not a member|kicked|rights|_FORBIDDEN|deactivated|CHAT_ADMIN_REQUIRED/i.test(t)) return "Бот не може писати в цю групу: його вилучено або йому не дозволено надсилати повідомлення.";
    if (/HTTP URL|web page content|PHOTO_|IMAGE_PROCESS|MEDIA_|WEBPAGE_/i.test(t)) return "Telegram не зміг узяти зображення. Спробуйте ще раз або надішліть без нього.";
    return "Telegram: " + (t || "невідома помилка");
  }
  function vbError(r, photo) {
    if (r.status === 2) return "Viber не прийняв маркер каналу. Скопіюйте його ще раз з інформації про канал.";
    if (r.status === 12) return "Viber просить зачекати: забагато повідомлень за короткий час.";
    if (photo && [1, 3, 4].includes(r.status)) return `Viber не прийняв зображення (${r.status_message || r.status}). Спробуйте інше або надішліть без нього.`;
    return "Viber: " + (r.status_message || r.status);
  }
  // o: { url: адреса Worker'а, token: () => токен входу в адмін-панель, fetch? }
  function client(o) {
    async function ask(path, type, body) {
      let r;
      try {
        r = await (o.fetch || fetch)(o.url + path, { method: "POST", headers: { Authorization: "Bearer " + o.token(), "Content-Type": type }, body });
      } catch (e) { throw fail("relay", "Сервіс надсилання недоступний. Перевірте інтернет. Якщо він є, адміністратору сайту варто перевірити Cloudflare Worker «lyceum-notify»."); }
      if (r.status === 401) throw fail("auth", "Вхід в адмін-панель застарів. Увійдіть ще раз і повторіть надсилання.");
      if (r.status === 403) throw fail("noperm", "Надсилати вчителям може лише той, хто має право змінювати сайт.");
      return r;
    }
    async function call(kind, method, token, body) {
      const r = await ask(`/${kind}/${method}`, "application/json", JSON.stringify({ token, body: body || {} }));
      if (!r.ok) throw fail("relay", r.status === 502 ? `${KINDS[kind]} зараз не відповідає. Спробуйте за хвилину.` : `Сервіс надсилання відповів помилкою ${r.status}.`);
      return r.json();
    }
    const tg = async (token, method, body) => { const r = await call("telegram", method, token, body); if (!r.ok) throw fail("telegram", tgError(r), r); return r.result; };
    const vb = async (token, method, body) => { const r = await call("viber", method, token, body); if (r.status !== 0) throw fail("viber", vbError(r, obj(body).type === "picture"), r); return r; };
    const calm = { link_preview_options: { is_disabled: true } }; // без картки сайту під текстом
    // одна частина повідомлення (див. post) мовою кожного месенджера
    async function vbPart(cfg, p) {
      const body = Object.assign({ from: cfg.from }, p.img ? { type: "picture", text: p.text || "", media: p.img[0] } : { type: "text", text: p.text }), post = () => vb(cfg.token, "post", body);
      try { await post(); } catch (e) { if (!e.res || e.res.status !== 10) throw e; await vb(cfg.token, "set_webhook"); await post(); } // Viber забув адресу для службових подій
      return {};
    }
    async function tgPart(cfg, p, chat) {
      const bold = p.bold ? [{ type: "bold", offset: 0, length: p.bold }] : [], cap = p.text ? { caption: p.text, caption_entities: bold } : {};
      const [method, body] = !p.img ? ["sendMessage", Object.assign({ text: p.text }, bold.length ? { entities: bold } : {}, p.card ? {} : calm)]
        : p.img.length === 1 ? ["sendPhoto", Object.assign({ photo: p.img[0] }, cap)] : ["sendMediaGroup", { media: p.img.map((media, i) => Object.assign({ type: "photo", media }, i ? {} : cap)) }];
      const post = () => tg(cfg.token, method, Object.assign({ chat_id: +chat }, body));
      let m;
      try { m = await post(); } catch (e) { const to = obj(obj(e.res).parameters).migrate_to_chat_id; if (!to) throw e; chat = String(to); m = await post(); }
      return { id: `${chat}/${(Array.isArray(m) ? m[0] : m).message_id}`, chat };
    }
    return {
      bot: async (token) => (await tg(token, "getMe")).username || "",
      chats: async (token) => chatsOf(await tg(token, "getUpdates", { allowed_updates: ["message", "channel_post", "my_chat_member"], limit: 100 })),
      members: (token, chat) => tg(token, "getChatMemberCount", { chat_id: +chat }),
      // Viber: канал за маркером. Публікувати дозволяє лише після hook — реєстрації адреси для службових подій (її дає сам Worker)
      async channel(token) {
        const r = await vb(token, "get_account_info"), a = (r.members || []).find((m) => m.role === "superadmin") || (r.members || []).find((m) => m.role === "admin");
        if (!a) throw fail("viber", "У каналі Viber не знайдено адміністратора, від імені якого публікувати.");
        return { title: r.name || "канал", from: a.id, count: r.subscribers_count || 0 };
      },
      hook: (token) => vb(token, "set_webhook"),
      // зображення (JPEG) → посилання на нього: Viber і Telegram беруть фото лише за посиланням
      async image(blob) {
        const r = await ask("/image", "image/jpeg", blob);
        if (r.status === 404 || r.status === 501) throw fail("noimage", "Сервіс надсилання ще не приймає зображень. Адміністратору сайту: оновіть Cloudflare Worker «lyceum-notify» і під'єднайте сховище (README, «Надсилання вчителям»). Без зображення повідомлення надійде.");
        if (!r.ok) throw fail("relay", r.status === 413 ? "Зображення завелике." : `Зображення не збереглося: помилка ${r.status}. Спробуйте ще раз.`);
        return (await r.json()).url;
      },
      // Надіслати частинами, кожна — окреме повідомлення: { text, bold: скільки перших знаків жирні (лише Telegram), img: [посилання], card: 1 — з карткою посилання }.
      // from — з якої частини почати. → { id: "група/повідомлення" першої частини, chat: адреса групи } (Telegram). Якщо перервалося, e.done — скільки частин уже надійшло.
      async post(kind, cfg, parts, from) {
        const out = kind === "viber" ? {} : { id: "", chat: cfg.chat };
        for (let i = from || 0; i < parts.length; i++) {
          try { const r = await (kind === "viber" ? vbPart(cfg, parts[i]) : tgPart(cfg, parts[i], out.chat)); if (r.chat) { out.chat = r.chat; out.id = out.id || r.id; } }
          catch (e) { throw Object.assign(e, { done: i }); }
        }
        return out;
      },
      // простий текст → { id: "група/повідомлення" (Telegram, якщо повідомлення одне), chat: нова адреса групи, якщо Telegram її змінив }
      async send(kind, cfg, text) {
        const parts = chunks(text, SIZE[kind]).map((t) => ({ text: t })), r = await this.post(kind, cfg, parts);
        return kind === "viber" ? r : { id: parts.length === 1 ? r.id : "", chat: r.chat };
      },
      edit: (cfg, id, text) => { const [chat, n] = id.split("/"); return tg(cfg.token, "editMessageText", Object.assign({ chat_id: +chat, message_id: +n, text: text.slice(0, 4000) }, calm)); },
    };
  }

  return { KINDS, SIZE, TOKEN, targets, stateOf, dayText, pending, withMark, outdated, chunks, chatsOf, client, tgError, vbError };
});
