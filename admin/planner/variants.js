/*
 * Варіанти розкладу в репозиторії сайту і публікація робочого розкладу — через GitHub API
 * з тим самим входом, що й адмін-панель.
 *
 * Варіант (чернетка) — увесь проєкт планувальника, зашифрований спільним паролем:
 * пароль → PBKDF2-SHA256 (600 000 повторів) → ключ AES-GCM 256. Варіанти лежать в окремій гілці
 * репозиторію (rozklad-varianty, без файлів сайту): збереження не перезбирає сайт і не потрапляє
 * в історію main. Репозиторій публічний, тому відкритими лишаються тільки службові поля: коли й ким
 * збережено та опубліковано. key.json у тій гілці зберігає сіль і контрольний блок для перевірки
 * пароля — самого пароля там немає.
 * Публікація записує data/rozklad.json у main; після цього сайт оновлюється сам (workflow «Оновлення розкладу»).
 *
 * Тут же — журнал замін уроків (сторінка /admin/zaminy/): зашифрований тим самим паролем файл у гілці варіантів
 * і відкритий zaminy.json у main (лише те, що бачать учні на сайті). Якщо ввімкнено базу завуча (../baza/), журнал живе в ній,
 * а у файлі лишається позначка moved.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.PlannerVariants = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const VBRANCH = "rozklad-varianty"; // гілка з варіантами
  const KEY_PATH = "key.json";
  const README_PATH = "README.md";
  const SITE_PATH = "data/rozklad.json";
  const JOURNAL_PATH = "zaminy-zhurnal.json"; // журнал замін (зашифровано), у гілці варіантів
  const CHECK = "kushnytsia-planner:key-check";
  const ITER = 600000;
  const API = "https://api.github.com";
  const VARIANT_RE = /^v-[a-z0-9-]+\.json$/;
  const enc = new TextEncoder(), dec = new TextDecoder();

  const b64 = (bytes) => {
    let s = "";
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  };
  const unb64 = (str) => {
    const s = atob(String(str).replace(/\s+/g, ""));
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  };
  const rand = (n) => crypto.getRandomValues(new Uint8Array(n));
  const newId = () => "v-" + Date.now().toString(36) + "-" + Array.from(rand(4), (x) => x.toString(36).padStart(2, "0")).join("").slice(0, 6);
  const canGzip = typeof CompressionStream === "function" && typeof DecompressionStream === "function";
  const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
  const README = `# Варіанти розкладу (планувальник)

Ця гілка — чернетки розкладу з планувальника сайту (\`/admin/planner/\`), зашифровані спільним паролем.
Сайт її не використовує: розклад на сайті — це \`data/rozklad.json\` у гілці \`main\`, він змінюється
лише кнопкою «Опублікувати на сайті» в планувальнику.

- Не видаляйте цю гілку і не зливайте (merge) її в \`main\`: без неї збережені варіанти зникнуть.
- \`key.json\` — сіль і перевірка пароля (самого пароля тут немає), \`v-….json\` — варіанти,
  \`zaminy-zhurnal.json\` — журнал замін уроків (сторінка \`/admin/zaminy/\`).
`;

  class VariantsError extends Error {
    constructor(code, message, extra) { super(message); this.code = code; Object.assign(this, extra || {}); }
  }

  async function deriveKey(password, salt, iterations) {
    const base = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveKey"]);
    return crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, base, { name: "AES-GCM", length: 256 }, true, ["encrypt", "decrypt"]);
  }
  async function encryptBytes(key, bytes) {
    const iv = rand(12);
    return { iv: b64(iv), data: b64(new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, bytes))) };
  }
  async function decryptBytes(key, iv, data) {
    return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: unb64(iv) }, key, unb64(data)));
  }
  async function checkKey(key, info) {
    try { return dec.decode(await decryptBytes(key, info.check.iv, info.check.data)) === CHECK; } catch (e) { return false; }
  }
  async function seal(key, salt, obj) {
    let bytes = enc.encode(JSON.stringify(obj));
    if (canGzip) bytes = await pipe(bytes, new CompressionStream("gzip"));
    const c = await encryptBytes(key, bytes);
    return { alg: "AES-GCM", gzip: canGzip, key: salt, iv: c.iv, data: c.data };
  }

  /**
   * opts: { repo: "owner/name", branch (гілка сайту), variantsBranch, token: () => string, login: () => string,
   *         store: { get, set, del } (для «запам'ятати пароль»), fetch (для тестів) }
   */
  function create(opts) {
    const repo = opts.repo, branch = opts.branch || "main", vbranch = opts.variantsBranch || VBRANCH;
    const token = opts.token, login = opts.login || (() => "");
    const store = opts.store || { get: () => null, set: () => {}, del: () => {} };
    const fetchFn = opts.fetch || ((url, init) => fetch(url, init));
    const K_KEY = "kushnytsia-planner:variants-key:" + repo;
    let key = null, keySalt = "", keyInfo = null;

    // запит до GitHub API; не довше за 30 с, щоб сторінка не «зависла» на записі
    async function api(method, path, body, raw) {
      const ctl = typeof AbortController === "function" ? new AbortController() : null;
      const timer = ctl ? setTimeout(() => ctl.abort(), 30000) : null;
      try {
        let r;
        try {
          r = await fetchFn(API + path, {
            method,
            cache: "no-store",
            signal: ctl ? ctl.signal : undefined,
            headers: Object.assign({ Accept: raw ? "application/vnd.github.raw+json" : "application/vnd.github+json", Authorization: "Bearer " + token() },
              body ? { "Content-Type": "application/json" } : {}),
            body: body ? JSON.stringify(body) : undefined,
          });
          if (r.ok) return r.status === 204 ? null : raw ? await r.text() : await r.json();
        } catch (e) {
          throw new VariantsError("network", "Немає зв'язку з GitHub. Перевірте інтернет і спробуйте ще раз.");
        }
        let msg = "";
        try { msg = (await r.json()).message || ""; } catch (e) { /* відповідь не JSON */ }
        if (r.status === 401) throw new VariantsError("auth", "Вхід в адмін-панель застарів. Увійдіть в адмін-панель ще раз (можна в іншій вкладці) і повторіть.");
        if (r.status === 429 || (r.status === 403 && /rate limit/i.test(msg))) throw new VariantsError("rate", "GitHub тимчасово обмежив кількість запитів. Спробуйте за кілька хвилин.");
        if (r.status === 403) throw new VariantsError("forbidden", "GitHub не дозволив цю дію: у вашого облікового запису немає права змінювати сайт.");
        if (r.status === 404) throw new VariantsError("notfound", "На GitHub не знайдено: " + path);
        if (r.status === 409 || (r.status === 422 && /sha|fast forward|already exists/i.test(msg))) throw new VariantsError("conflict", "Файл тим часом змінив хтось інший.");
        throw new VariantsError("http", `GitHub відповів помилкою ${r.status}${msg ? ": " + msg : ""}`);
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
    const cpath = (p) => `/repos/${repo}/contents` + (p ? "/" + p.split("/").map(encodeURIComponent).join("/") : "");
    const at = (ref) => "?ref=" + encodeURIComponent(ref);
    const heads = (b) => "heads/" + b.split("/").map(encodeURIComponent).join("/");

    // → { sha, text } або null, якщо файлу (чи гілки) немає
    async function getFile(p, ref) {
      let j;
      try { j = await api("GET", cpath(p) + at(ref)); } catch (e) { if (e.code === "notfound") return null; throw e; }
      if (Array.isArray(j) || j.type !== "file") throw new VariantsError("http", p + " — не файл");
      const text = j.encoding === "base64" && j.content ? dec.decode(unb64(j.content)) : await api("GET", cpath(p) + at(ref), null, true);
      return { sha: j.sha, text };
    }
    async function putFile(p, text, message, sha, ref) {
      const body = { message, content: b64(enc.encode(text)), branch: ref };
      if (sha) body.sha = sha;
      const j = await api("PUT", cpath(p), body);
      return { sha: j.content && j.content.sha, commit: j.commit || {} };
    }
    async function listDir(ref) {
      try { return (await api("GET", cpath("") + at(ref))).filter((x) => x.type === "file" && VARIANT_RE.test(x.name)); }
      catch (e) { if (e.code === "notfound") return []; throw e; }
    }
    async function branchHead(b) {
      try { return (await api("GET", `/repos/${repo}/git/ref/${heads(b)}`)).object.sha; }
      catch (e) { if (e.code === "notfound") return null; throw e; }
    }
    // гілка варіантів без історії сайту (orphan): лише README і key.json
    async function createVariantsBranch(files) {
      const tree = await api("POST", `/repos/${repo}/git/trees`, { tree: files.map((f) => ({ path: f.path, mode: "100644", type: "blob", content: f.content })) });
      const commit = await api("POST", `/repos/${repo}/git/commits`, { message: "Планувальник: гілка для варіантів розкладу", tree: tree.sha, parents: [] });
      await api("POST", `/repos/${repo}/git/refs`, { ref: "refs/heads/" + vbranch, sha: commit.sha });
    }

    // ---------- пароль ----------
    async function rememberKey() {
      try { store.set(K_KEY, JSON.stringify({ salt: keySalt, key: b64(new Uint8Array(await crypto.subtle.exportKey("raw", key))) })); } catch (e) { /* не вдалося — спитаємо пароль наступного разу */ }
    }
    async function rememberedKey(salt) {
      try {
        const j = JSON.parse(store.get(K_KEY) || "null");
        if (!j || j.salt !== salt) return null;
        return await crypto.subtle.importKey("raw", unb64(j.key), { name: "AES-GCM" }, true, ["encrypt", "decrypt"]);
      } catch (e) { return null; }
    }
    async function loadKeyInfo() {
      const f = await getFile(KEY_PATH, vbranch);
      keyInfo = f ? Object.assign(JSON.parse(f.text), { sha: f.sha }) : null;
      return keyInfo;
    }

    // "new" — пароля ще немає (перше збереження); "locked" — треба ввести пароль; "open" — можна працювати
    async function status() {
      const info = await loadKeyInfo();
      if (!info) { key = null; keySalt = ""; return "new"; }
      if (key && keySalt === info.kdf.salt) return "open";
      const k = await rememberedKey(info.kdf.salt);
      if (k && (await checkKey(k, info))) { key = k; keySalt = info.kdf.salt; return "open"; }
      key = null; keySalt = "";
      return "locked";
    }
    async function unlock(password, remember) {
      const info = keyInfo || (await loadKeyInfo());
      if (!info) throw new VariantsError("nokey", "Пароль для варіантів ще не створено.");
      const k = await deriveKey(password, unb64(info.kdf.salt), info.kdf.iterations || ITER);
      if (!(await checkKey(k, info))) throw new VariantsError("wrongpass", "Неправильний пароль.");
      key = k; keySalt = info.kdf.salt;
      if (remember) await rememberKey(); else store.del(K_KEY);
    }
    async function keyFileFor(password, by) {
      const salt = rand(16);
      const k = await deriveKey(password, salt, ITER);
      const info = {
        format: "kushnytsia-planner-key", version: 1,
        note: "Перевірка пароля для варіантів розкладу (data/rozklad-varianty). Самого пароля тут немає.",
        kdf: { name: "PBKDF2", hash: "SHA-256", iterations: ITER, salt: b64(salt) },
        check: await encryptBytes(k, enc.encode(CHECK)),
        created: new Date().toISOString(), by,
      };
      return { k, info, text: JSON.stringify(info, null, 2) + "\n" };
    }
    async function createPassword(password, remember) {
      const exists = () => new VariantsError("exists", "Пароль уже створив інший адміністратор — введіть його.");
      if (await loadKeyInfo()) throw exists();
      const n = await keyFileFor(password, login());
      try {
        if (await branchHead(vbranch)) await putFile(KEY_PATH, n.text, "Планувальник: пароль для варіантів розкладу", null, vbranch);
        else await createVariantsBranch([{ path: README_PATH, content: README }, { path: KEY_PATH, content: n.text }]);
      } catch (e) { if (e.code === "conflict") throw exists(); throw e; }
      keyInfo = n.info; key = n.k; keySalt = n.info.kdf.salt;
      if (remember) await rememberKey(); else store.del(K_KEY);
    }
    function forget() { key = null; keySalt = ""; store.del(K_KEY); }
    function need() { if (!key) throw new VariantsError("locked", "Спершу введіть пароль для варіантів."); }

    async function unseal(cipher, k, salt) {
      k = k || key; salt = salt || keySalt;
      if (!cipher || (cipher.key && cipher.key !== salt)) throw new VariantsError("oldkey", "зашифровано іншим паролем");
      let bytes;
      try { bytes = await decryptBytes(k, cipher.iv, cipher.data); } catch (e) { throw new VariantsError("oldkey", "не вдалося розшифрувати"); }
      if (cipher.gzip) bytes = await pipe(bytes, new DecompressionStream("gzip"));
      return JSON.parse(dec.decode(bytes));
    }

    // ---------- варіанти ----------
    // → [{ id, path, sha, saved, by, published, publishedBy, name, summary, project } | { id, path, sha, saved, by, error }]
    async function list() {
      need();
      const files = await listDir(vbranch);
      const out = await Promise.all(files.map(async (f) => {
        let v = {};
        try {
          v = JSON.parse(await api("GET", cpath(f.path) + at(vbranch), null, true));
          const s = await unseal(v.cipher);
          return { id: v.id, path: f.path, sha: f.sha, saved: v.saved || "", by: v.by || "", published: v.published || "", publishedBy: v.publishedBy || "", name: s.name || "", summary: s.summary || null, project: s.project };
        } catch (e) {
          if (e.code !== "oldkey" && e.name !== "SyntaxError") throw e;
          return { id: v.id || f.name.replace(/\.json$/, ""), path: f.path, sha: f.sha, saved: v.saved || "", by: v.by || "", error: e.code === "oldkey" ? e.message : "файл пошкоджено" };
        }
      }));
      return out.sort((a, b) => String(b.saved).localeCompare(String(a.saved)));
    }

    // meta: { id, sha, saved (версія, від якої продовжували роботу), name, summary, published, publishedBy }
    // Конфлікт (варіант тим часом зберіг хтось інший) → помилка code "conflict" з полем
    // current { sha, saved, by, published, publishedBy } або null (варіант видалено).
    // Якщо змінилися лише службові поля (позначка «опубліковано», перешифрування новим паролем),
    // це не чужа правка — зберігаємо поверх без питань.
    async function save(project, meta) {
      need();
      const id = meta.id || newId();
      const path = id + ".json";
      let sha = meta.id ? meta.sha : null, published = meta.published || "", publishedBy = meta.publishedBy || "";
      for (let attempt = 0; ; attempt++) {
        const file = {
          format: "kushnytsia-planner-variant", version: 1, id,
          saved: new Date().toISOString(), by: login(), published, publishedBy,
          cipher: await seal(key, keySalt, { name: meta.name || project.name || "", summary: meta.summary || null, project }),
        };
        try {
          const r = await putFile(path, JSON.stringify(file, null, 1) + "\n", meta.id ? "Планувальник: оновлено варіант розкладу" : "Планувальник: новий варіант розкладу", sha, vbranch);
          return { id, path, sha: r.sha, saved: file.saved, by: file.by, published, publishedBy };
        } catch (e) {
          if (!(e.code === "conflict" || (e.code === "notfound" && meta.id))) throw e;
          const cur = await getFile(path, vbranch);
          let current = null;
          if (cur) { const v = JSON.parse(cur.text); current = { sha: cur.sha, saved: v.saved || "", by: v.by || "", published: v.published || "", publishedBy: v.publishedBy || "" }; }
          if (current && meta.saved && current.saved === meta.saved && attempt < 2) { ({ sha, published, publishedBy } = current); continue; }
          throw new VariantsError("conflict", "Варіант тим часом змінив хтось інший.", { current });
        }
      }
    }
    async function remove(entry) {
      await api("DELETE", cpath(entry.path || entry.id + ".json"), { message: "Планувальник: видалено варіант розкладу", sha: entry.sha, branch: vbranch });
    }
    // позначка «опубліковано» (службове поле, без перешифрування)
    async function markPublished(entry) {
      const path = entry.path || entry.id + ".json";
      const cur = await getFile(path, vbranch);
      if (!cur) return null;
      const v = JSON.parse(cur.text);
      v.published = new Date().toISOString();
      v.publishedBy = login();
      const r = await putFile(path, JSON.stringify(v, null, 1) + "\n", "Планувальник: позначено опублікований варіант розкладу", cur.sha, vbranch);
      return { sha: r.sha, published: v.published, publishedBy: v.publishedBy };
    }

    // ---------- робочий розклад на сайті ----------
    async function siteFile() {
      const f = await getFile(SITE_PATH, branch);
      return f ? { sha: f.sha, json: JSON.parse(f.text) } : { sha: null, json: null };
    }
    async function lastSiteCommit() {
      try {
        const a = await api("GET", `/repos/${repo}/commits?path=${encodeURIComponent(SITE_PATH)}&sha=${encodeURIComponent(branch)}&per_page=1`);
        const c = a && a[0];
        return c ? { date: (c.commit.committer || c.commit.author || {}).date || "", by: (c.author && c.author.login) || (c.commit.author || {}).name || "", message: c.commit.message || "" } : null;
      } catch (e) { return null; }
    }
    // json — повний вміст data/rozklad.json; sha — версія, яку бачив користувач (захист від перезапису чужих змін)
    async function publish(json, sha, message) {
      const r = await putFile(SITE_PATH, JSON.stringify(json, null, 2) + "\n", message || "Розклад уроків із планувальника", sha, branch);
      return { sha: r.sha, url: r.commit.html_url || "" };
    }

    // ---------- журнал замін (сторінка «Робота завуча») ----------
    // без пароля → { sha, saved, by, moved: коли перенесли в базу або "" }; null — журналу ще немає
    async function journalFile() {
      const f = await getFile(JOURNAL_PATH, vbranch);
      if (!f) return null;
      const v = JSON.parse(f.text);
      return { sha: f.sha, saved: v.saved || "", by: v.by || "", moved: v.moved || "" };
    }
    // журнал уже в базі: тут лишаємо позначку, щоб сторінка, відкрита раніше, не повела сюди окремий журнал. Останній зашифрований — в історії гілки
    async function retireJournal(sha) {
      const file = { format: "kushnytsia-zaminy-journal", version: 2, moved: new Date().toISOString(), by: login(), note: "Журнал перенесено в базу ліцею (сторінка «Робота завуча» → «Ще» → «База даних»). Попередній, зашифрований, — в історії цього файла." };
      await putFile(JOURNAL_PATH, JSON.stringify(file, null, 1) + "\n", "Заміни уроків: журнал перенесено в базу", sha, vbranch);
    }
    // → { sha, saved, by, data } ; data — null, якщо журналу ще немає
    async function loadJournal() {
      need();
      const f = await getFile(JOURNAL_PATH, vbranch);
      if (!f) return { sha: null, saved: "", by: "", data: null };
      const v = JSON.parse(f.text);
      if (v.moved) throw new VariantsError("moved", "Журнал замін перенесено в базу ліцею. Оновіть сторінку: незбережені зміни не зникнуть.");
      return { sha: f.sha, saved: v.saved || "", by: v.by || "", data: await unseal(v.cipher) };
    }
    // sha — версія, від якої правили (null — журналу ще немає); конфлікт → помилка code "conflict"
    async function saveJournal(data, sha) {
      need();
      const file = { format: "kushnytsia-zaminy-journal", version: 1, saved: new Date().toISOString(), by: login(), cipher: await seal(key, keySalt, data) };
      try {
        const r = await putFile(JOURNAL_PATH, JSON.stringify(file, null, 1) + "\n", "Заміни уроків: оновлено журнал", sha, vbranch);
        return { sha: r.sha, saved: file.saved, by: file.by };
      } catch (e) {
        if (e.code === "conflict" || (e.code === "notfound" && sha)) throw new VariantsError("conflict", "Журнал замін тим часом змінив хтось інший.");
        throw e;
      }
    }
    // будь-який JSON-файл сайту в main: → { sha, json } (json — null, якщо файлу немає)
    async function siteJson(p) {
      const f = await getFile(p, branch);
      return f ? { sha: f.sha, json: JSON.parse(f.text) } : { sha: null, json: null };
    }
    // коміти, які змінювали файл сайту, новіші першими: [{ sha, at: ISO, by, message }]. o: { since, until: ISO; limit }
    async function siteHistory(p, o) {
      o = o || {};
      const out = [], limit = o.limit || 300;
      for (let page = 1; out.length < limit; page++) {
        const n = Math.min(100, limit);
        const a = await api("GET", `/repos/${repo}/commits?path=${encodeURIComponent(p)}&sha=${encodeURIComponent(branch)}&per_page=${n}&page=${page}${o.since ? "&since=" + encodeURIComponent(o.since) : ""}${o.until ? "&until=" + encodeURIComponent(o.until) : ""}`);
        for (const c of a) out.push({ sha: c.sha, at: (c.commit.committer || c.commit.author || {}).date || "", by: (c.commit.author || {}).name || (c.author && c.author.login) || "", message: String(c.commit.message || "").split("\n")[0] });
        if (a.length < n) break;
      }
      return out.slice(0, limit);
    }
    // файл сайту таким, яким він був після коміту sha (null — файлу тоді не було)
    async function siteJsonAt(p, sha) { const f = await getFile(p, sha); return f ? JSON.parse(f.text) : null; }
    async function putSiteJson(p, json, sha, message) {
      const r = await putFile(p, JSON.stringify(json, null, 2) + "\n", message, sha, branch);
      return { sha: r.sha, url: r.commit.html_url || "" };
    }

    // ---------- зміна пароля: усі варіанти перешифровуються одним комітом ----------
    async function changePassword(password, remember) {
      need();
      for (let attempt = 0; attempt < 3; attempt++) {
        const head = await branchHead(vbranch);
        if (!head) throw new VariantsError("notfound", "Гілку з варіантами не знайдено — оновіть сторінку.");
        const base = await api("GET", `/repos/${repo}/git/commits/${head}`);
        const n = await keyFileFor(password, login());
        const files = [];
        let skipped = 0;
        for (const f of await listDir(head)) {
          const v = JSON.parse(await api("GET", cpath(f.path) + at(head), null, true));
          let s;
          try { s = await unseal(v.cipher); } catch (e) { if (e.code === "oldkey") { skipped++; continue; } throw e; }
          v.cipher = await seal(n.k, n.info.kdf.salt, s);
          files.push({ path: f.path, content: JSON.stringify(v, null, 1) + "\n" });
        }
        const variants = files.length;
        const jf = await getFile(JOURNAL_PATH, head), jv = jf && JSON.parse(jf.text), journal = !!jv && !jv.moved;
        if (journal) {
          const v = jv;
          try { v.cipher = await seal(n.k, n.info.kdf.salt, await unseal(v.cipher)); files.push({ path: JOURNAL_PATH, content: JSON.stringify(v, null, 1) + "\n" }); }
          catch (e) { if (e.code === "oldkey") skipped++; else throw e; }
        }
        files.push({ path: KEY_PATH, content: n.text });
        const tree = await api("POST", `/repos/${repo}/git/trees`, { base_tree: base.tree.sha, tree: files.map((f) => ({ path: f.path, mode: "100644", type: "blob", content: f.content })) });
        const commit = await api("POST", `/repos/${repo}/git/commits`, { message: "Планувальник: змінено пароль варіантів розкладу", tree: tree.sha, parents: [head] });
        try { await api("PATCH", `/repos/${repo}/git/refs/${heads(vbranch)}`, { sha: commit.sha, force: false }); }
        catch (e) { if (e.code === "conflict") continue; throw e; }
        keyInfo = n.info; key = n.k; keySalt = n.info.kdf.salt;
        if (remember) await rememberKey(); else store.del(K_KEY);
        return { variants, journal, skipped };
      }
      throw new VariantsError("conflict", "Не вдалося змінити пароль: репозиторій саме змінювався. Спробуйте ще раз.");
    }

    return {
      repo, branch, variantsBranch: vbranch, status, unlock, createPassword, changePassword, forget, isOpen: () => !!key,
      list, save, remove, markPublished, siteFile, lastSiteCommit, publish,
      loadJournal, saveJournal, journalFile, retireJournal, siteJson, putSiteJson, siteHistory, siteJsonAt,
    };
  }

  return { create, VariantsError, VBRANCH, SITE_PATH, KEY_PATH, JOURNAL_PATH };
});
