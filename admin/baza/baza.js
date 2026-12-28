/*
 * База ліцею в Cloudflare: клієнт для сторінок «Секретар» і «Робота завуча» (сервер — cloudflare/baza-worker.js, вікна — baza-ui.js).
 *
 * Усе шифрується тут, у браузері; у базу йде лише шифр:
 *   ключ бази     — 256 випадкових бітів; ним шифруються записи (AES-GCM) і ховаються їхні назви (HMAC), тож у базі не видно навіть, що це: наказ чи довідка;
 *   пароль        — PBKDF2-SHA256, 600 000 повторів; ним загорнуто ключ бази. Зміна пароля не перешифровує записи й не вимагає його на інших комп'ютерах;
 *   запасний ключ — 128 випадкових бітів, вісім груп по шість цифр; ним ключ бази загорнуто вдруге. Його друкують на випадок, якщо пароль забудуть.
 * Пароль, запасний ключ і ключ бази нікуди не надсилаються. Якщо забуто пароль і втрачено запасний ключ, записів у базі не прочитає ніхто.
 *
 * Baza.create({ base: "sekretar" | "zavuch", token(), store: { get, set, del }, url?, fetch? }) →
 *   state()                    → { mode, me: { login, admin, in }, people, seq }: off — базу не ввімкнено; setup — вас додано, пароля ще немає;
 *                                locked — потрібен пароль; open — можна працювати; denied — базу ввімкнено, але вас немає в списку
 *   createPassword(p, remember) → запасний ключ (текст); unlock(p, remember); unlockSpare(текст) — далі змінити пароль; changePassword(p, remember, новий запасний ключ?)
 *   pull(after, last?)         → { seq, last, rows: [{ k, v, id, seq, who, at }], bad: [id] } — що змінилося після after; bad — рядки, яких не вдалося прочитати;
 *                                last — id рядка з останньою відомою зміною. Якщо його в базі вже немає, базу повернули до давнішого стану: back = true
 *   push(after, [[k, v]])      → { seq, last, at, who } — одним запитом; код помилки conflict — тим часом записав хтось інший
 *   pushAll(after, [[k, v]], part(seq, [k], last)) — те саме частинами, коли записів багато
 *   add(логін), remove(uid)    — список людей (лише власник сайту); forget() — забути ключ на цьому комп'ютері
 * Працює в браузері й у Node (для тестів).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.Baza = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const SERVER = "https://lyceum-baza.ostolosh.workers.dev", ITER = 600000, PART = 250000; // PART — скільки шифру йде одним запитом, коли записів багато
  const enc = new TextEncoder(), dec = new TextDecoder(), C = crypto.subtle;
  const b64 = (u) => { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000)); return btoa(s); };
  const unb64 = (t) => { const s = atob(t), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; };
  const url64 = (u) => b64(u).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const rand = (n) => crypto.getRandomValues(new Uint8Array(n));
  const canZip = typeof CompressionStream === "function" && typeof DecompressionStream === "function";
  const pipe = async (u, stream) => new Uint8Array(await new Response(new Blob([u]).stream().pipeThrough(stream)).arrayBuffer());

  class BazaError extends Error { constructor(code, message, extra) { super(message); this.code = code; Object.assign(this, extra || {}); } }
  const TEXT = {
    network: "Немає зв'язку з базою. Перевірте інтернет.",
    auth: "Вхід в адмін-панель застарів. Увійдіть в адмін-панель ще раз (можна в іншій вкладці) і повторіть.",
    noperm: "Ваш обліковий запис GitHub не має права змінювати сайт ліцею.",
    denied: "Вас немає в списку людей, яким відкрито цю базу.",
    owner: "Список людей змінює лише власник сайту.",
    login: "На GitHub немає такого логіна. Перевірте, чи його вписано без помилок.",
    nopush: "Ця людина ще не може відкрити адмін-панель. Спершу додайте її до репозиторію сайту на GitHub: Settings → Collaborators.",
    conflict: "Тим часом базу змінив хтось інший.",
    exists: "Пароль тим часом створив або змінив хтось інший. Введіть новий.",
    nokey: "Для цієї бази ще не створено пароль. Оновіть сторінку.",
    key: "Базу створили наново, з іншим паролем. Оновіть сторінку й введіть його.",
    rate: "Забагато запитів. Спробуйте за хвилину.",
    limit: "На сьогодні вичерпано безкоштовну межу Cloudflare. База знову відкриється після третьої ночі.",
    github: "GitHub не відповідає, тому не вдалося перевірити вхід. Спробуйте за хвилину.",
    nobase: "Базу ще не підключено на сервері.",
    big: "Запис завеликий для бази.",
    server: "База тимчасово не відповідає. Спробуйте за хвилину.",
    locked: "Спершу введіть пароль бази.",
    wrongpass: "Неправильний пароль.",
    wrongspare: "Цей запасний ключ не підходить. Можливо, його вже замінили новим.",
    old: "Запис у базі зроблено новішою версією сторінки. Оновіть сторінку (Ctrl+F5).",
  };
  const fail = (code, extra) => new BazaError(code, TEXT[code] || TEXT.server, extra);

  // ---------- ключі ----------
  const aes = (raw) => C.importKey("raw", raw, "AES-GCM", false, ["encrypt", "decrypt"]);
  const hkdf = async (raw, info, bits) => new Uint8Array(await C.deriveBits({ name: "HKDF", hash: "SHA-256", salt: new Uint8Array(0), info: enc.encode(info) }, await C.importKey("raw", raw, "HKDF", false, ["deriveBits"]), bits));
  // з ключа бази — ключ для записів і ключ для їхніх назв
  async function keys(id, raw) {
    const [a, b] = await Promise.all([hkdf(raw, "kushnytsia-baza/records", 256), hkdf(raw, "kushnytsia-baza/names", 256)]);
    return { id, raw, rec: await aes(a), name: await C.importKey("raw", b, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]) };
  }
  // «й» та «ї» на різних пристроях можуть складатися з одного чи двох знаків: зводимо до одного вигляду
  async function passKey(password, salt, iterations) {
    const p = await C.importKey("raw", enc.encode(String(password).trim().normalize("NFC")), "PBKDF2", false, ["deriveBits"]);
    return aes(new Uint8Array(await C.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, p, 256)));
  }
  const spareKey = async (bytes) => aes(await hkdf(bytes, "kushnytsia-baza/spare", 256));
  async function wrap(k, id, raw) { const iv = rand(12); return { iv: b64(iv), data: b64(new Uint8Array(await C.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(id) }, k, raw))) }; }
  async function unwrap(k, id, x) { try { return new Uint8Array(await C.decrypt({ name: "AES-GCM", iv: unb64(x.iv), additionalData: enc.encode(id) }, k, unb64(x.data))); } catch (e) { return null; } }

  // запасний ключ як у BitLocker: вісім груп по шість цифр, кожна ділиться на 11 — помилку в групі видно одразу
  const spareText = (bytes) => Array.from({ length: 8 }, (_, i) => String((bytes[2 * i] * 256 + bytes[2 * i + 1]) * 11).padStart(6, "0")).join("-");
  function spareBytes(text) {
    const d = String(text).replace(/[\s\-–—.,]/g, "");
    if (!/^\d*$/.test(d)) throw new BazaError("spare", "У запасному ключі лише цифри.");
    if (d.length !== 48) throw new BazaError("spare", `У запасному ключі 48 цифр, а тут ${d.length}.`);
    const out = new Uint8Array(16);
    for (let i = 0; i < 8; i++) {
      const n = Number(d.slice(6 * i, 6 * i + 6)), v = n / 11;
      if (n % 11 || v > 65535) throw new BazaError("spare", `Помилка в групі ${i + 1}: ${d.slice(6 * i, 6 * i + 6)}. Звірте її з аркушем.`);
      out[2 * i] = v >> 8; out[2 * i + 1] = v & 255;
    }
    return out;
  }
  // чим поганий пароль; порожньо — годиться
  function weak(p) {
    const s = String(p).trim().normalize("NFC");
    if (s.length < 10) return "Пароль має бути щонайменше з 10 символів.";
    if (new Set(s.toLowerCase()).size < 5) return "Занадто простий пароль: у ньому мало різних символів.";
    if (/^[\d\s.\-/]+$/.test(s) && s.length < 16) return "Пароль із самих цифр легко підібрати. Додайте слова.";
    if (s.length < 16 && /^(pass|parol|пароль|qwerty|йцукен|admin|liceum|lyceum|ліцей|кушниц|kushn|sekretar|секретар)/i.test(s)) return "Такий пароль вгадають першим. Придумайте інший.";
    return "";
  }
  // три вигадані слова й число: приблизно 60 випадкових бітів, а записати й набрати легко
  function invent() {
    const a = "бвгдзклмнпрст", o = "аеиоу", pick = (s) => { for (;;) { const x = rand(1)[0]; if (x < 256 - (256 % s.length)) return s[x % s.length]; } }; // без перекосу до перших літер
    const word = () => Array.from({ length: 3 }, () => pick(a) + pick(o)).join("");
    return `${word()} ${word()} ${word()} ${pick("23456789")}${pick("0123456789")}`;
  }

  function create(o) {
    const base = o.base, server = o.url || SERVER, get = o.fetch || ((u, i) => fetch(u, i)), store = o.store || { get: () => null, set() {}, del() {} }, SLOT = `kushnytsia-baza:key:${base}`;
    let K = null, st = null;                                        // відкритий ключ бази; остання відповідь сервера про її стан

    async function api(method, what, data) {
      const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 20000);
      try {
        let r, j;
        try {
          r = await get(`${server}/${base}${what ? "/" + what : ""}`, { method, cache: "no-store", signal: ctl.signal, headers: Object.assign({ Authorization: "Bearer " + o.token() }, data ? { "Content-Type": "application/json" } : {}), body: data ? JSON.stringify(data) : undefined });
          j = await r.json();
        } catch (e) { throw r && r.status >= 400 ? fail("server") : fail("network"); }
        if (r.ok) return j;
        throw fail(j && j.error, { seq: j && j.seq });
      } finally { clearTimeout(timer); }
    }

    // ---------- записи ----------
    const name = async (k) => url64(new Uint8Array(await C.sign("HMAC", K.name, enc.encode(`${base}/${k}`))).subarray(0, 18));
    const bound = (id, how) => enc.encode(`${base}/${id}/${how}`);  // шифр прив'язано до свого рядка: переставити його в інший непомітно не вийде
    async function seal(k, v) {
      const id = await name(k), iv = rand(12);
      let how = 1, u = enc.encode(JSON.stringify({ k, v }));
      if (canZip && u.length > 400) { u = await pipe(u, new CompressionStream("gzip")); how = 2; }
      const c = new Uint8Array(await C.encrypt({ name: "AES-GCM", iv, additionalData: bound(id, how) }, K.rec, u)), out = new Uint8Array(13 + c.length);
      out[0] = how; out.set(iv, 1); out.set(c, 13);
      return [id, b64(out)];
    }
    async function open(id, data) {
      const u = unb64(data), how = u[0];
      if (how !== 1 && how !== 2) throw fail("old");
      let t = new Uint8Array(await C.decrypt({ name: "AES-GCM", iv: u.subarray(1, 13), additionalData: bound(id, how) }, K.rec, u.subarray(13)));
      if (how === 2) t = await pipe(t, new DecompressionStream("gzip"));
      return JSON.parse(dec.decode(t));
    }
    const need = () => { if (!K) throw fail("locked"); };
    async function pull(after = 0, last = "") {
      need();
      const rows = [], bad = [];
      let seq = after, tail = last, seen = !last;
      for (let more = true, from = last ? after - 1 : after; more; ) {   // останній відомий рядок просимо ще раз: чи він на місці
        const r = await api("GET", `rows?after=${from}&key=${K.id}`);
        const part = await Promise.all(r.rows.map(async ([n, id, data, who, at]) => {
          if (id === last) seen = true;
          if (n <= after) return null;
          try { return Object.assign(await open(id, data), { id, seq: n, who, at }); } catch (e) { if (e.code === "old") throw e; bad.push(id); return null; }
        }));
        rows.push(...part.filter(Boolean));
        more = r.more; seq = r.seq;
        if (r.rows.length) [from, tail] = r.rows[r.rows.length - 1];
      }
      return { seq, last: tail, rows, bad, back: !seen };
    }
    async function push(after, list) {
      need();
      const rows = await Promise.all(list.map(([k, v]) => seal(k, v)));
      return Object.assign(await api("POST", "rows", { after, key: K.id, rows }), { last: rows[rows.length - 1][0] });
    }
    async function pushAll(after, list, part) {
      need();
      let seq = after, rows = [], names = [], size = 0;
      const send = async () => { if (!rows.length) return; const last = rows[rows.length - 1][0]; seq = (await api("POST", "rows", { after: seq, key: K.id, rows })).seq; await part(seq, names, last); rows = []; names = []; size = 0; };
      for (const [k, v] of list) {
        const r = await seal(k, v);
        if (size && (size + r[1].length > PART || rows.length >= 300)) await send();
        rows.push(r); names.push(k); size += r[1].length;
      }
      await send();
      return seq;
    }

    // ---------- пароль ----------
    const remember = (yes) => { if (yes) store.set(SLOT, JSON.stringify({ id: K.id, key: b64(K.raw) })); else store.del(SLOT); };
    async function remembered(id) {
      try { const x = JSON.parse(store.get(SLOT) || "null"); return x && x.id === id ? await keys(id, unb64(x.key)) : null; } catch (e) { return null; }
    }
    async function state() {
      const s = await api("GET", "");
      if (s.key && K && K.id !== s.key.id) K = null;
      if (s.key && !K) K = await remembered(s.key.id);
      st = s;
      return Object.assign({ mode: !s.on ? "off" : !s.me.in ? "denied" : !s.key ? "setup" : K ? "open" : "locked", people: [] }, s);
    }
    async function lock(id, raw, password, spare) {
      const salt = rand(16);
      return { v: 1, id, kdf: { name: "PBKDF2", hash: "SHA-256", iterations: ITER, salt: b64(salt) }, pass: await wrap(await passKey(password, salt, ITER), id, raw), spare };
    }
    // новий запасний ключ: { text, box } — що надрукувати й що покласти в базу
    async function newSpare(id, raw) { const b = rand(16); return { text: spareText(b), box: await wrap(await spareKey(b), id, raw) }; }
    const putKey = async (key) => { const r = await api("POST", "key", { was: st.ver, key }); st.ver = r.ver; st.key = key; };
    async function createPassword(password, rem) {
      if (!st || st.key !== null) await state();
      if (st.key) throw fail("exists");
      const id = url64(rand(12)), raw = rand(32), s = await newSpare(id, raw);
      await putKey(await lock(id, raw, password, s.box));
      K = await keys(id, raw);
      remember(rem);
      return s.text;
    }
    async function unlock(password, rem) {
      await state();                                                // пароль могли змінити, поки сторінку відкрито
      if (!st.key) throw fail("nokey");
      const k = st.key, raw = await unwrap(await passKey(password, unb64(k.kdf.salt), k.kdf.iterations), k.id, k.pass);
      if (!raw) throw fail("wrongpass");
      K = await keys(k.id, raw);
      remember(rem);
    }
    async function unlockSpare(text) {
      const b = spareBytes(text);
      await state();                                                // запасний ключ могли замінити
      if (!st.key) throw fail("nokey");
      const raw = await unwrap(await spareKey(b), st.key.id, st.key.spare);
      if (!raw) throw fail("wrongspare");
      K = await keys(st.key.id, raw);
    }
    // новий пароль для того самого ключа бази; spare — ще й новий запасний ключ (старий аркуш більше не підійде) → його текст
    async function changePassword(password, rem, spare) {
      need();
      const { id, raw } = K;
      await state();
      if (!K || K.id !== id) throw fail("exists");
      const s = spare ? await newSpare(id, raw) : null;
      await putKey(await lock(id, raw, password, s ? s.box : st.key.spare));
      remember(rem);
      return s ? s.text : "";
    }
    // лише новий запасний ключ, пароль той самий
    async function changeSpare() {
      need();
      const { id, raw } = K;
      await state();
      if (!K || K.id !== id) throw fail("exists");
      const s = await newSpare(id, raw);
      await putKey(Object.assign({}, st.key, { spare: s.box }));
      return s.text;
    }
    return {
      base, state, pull, push, pushAll, createPassword, unlock, unlockSpare, changePassword, changeSpare,
      add: async (login) => (await api("POST", "people", { add: login })).people, remove: async (uid) => (await api("POST", "people", { del: uid })).people,
      forget: () => { K = null; store.del(SLOT); }, isOpen: () => !!K, keyId: () => (K ? K.id : ""), kept: () => !!store.get(SLOT),
    };
  }

  /*
   * Журнал одним записом (сторінка завуча): ті самі дії, що й у variants.js, тож сторінці однаково, де він лежить.
   * sha — номер зміни в базі, від якої правили журнал. Разом із журналом щоразу оновлюється копія цього місяця (рядок «журнал@2027-01»):
   * повернути всю базу назад можна лише на 7 днів, а копії місяців лишаються. Журнал — завжди останній рядок бази, тому решту щоразу не читаємо.
   */
  const asDoc = (B, k) => {
    const month = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Kyiv" }).slice(0, 7);
    async function load() {
      const s = await B.state(), find = (r) => r.rows.find((q) => q.k === k);
      let r = await B.pull(Math.max(0, (s.seq || 0) - 1)), x = find(r);
      if (!x && r.seq) { r = await B.pull(); x = find(r); }
      if (!x && r.bad.length) throw new BazaError("broken", "Журнал у базі пошкоджено. Власник сайту може повернути базу до стану за останні 7 днів.");
      return { sha: `b${r.seq}`, saved: x ? x.at : "", by: x ? x.who : "", data: x ? x.v : null };
    }
    async function save(v, sha) {
      const r = await B.push(Number(String(sha || "b0").slice(1)), [[`${k}@${month()}`, v], [k, v]]);
      return { sha: `b${r.seq}`, saved: r.at, by: r.who };
    }
    // → [{ month: "2027-01", saved, by, data }], новіші першими
    const copies = async () => (await B.pull()).rows.filter((q) => q.k.startsWith(k + "@")).map((q) => ({ month: q.k.slice(k.length + 1), saved: q.at, by: q.who, data: q.v })).sort((a, b) => b.month.localeCompare(a.month));
    return { load, save, copies };
  };

  return { create, asDoc, weak, invent, spareBytes, spareText, BazaError, SERVER };
});
