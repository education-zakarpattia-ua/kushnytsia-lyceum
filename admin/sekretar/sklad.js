/*
 * Де лежить журнал секретаря: база цього браузера (IndexedDB) і, у Chrome та Edge, файл на комп'ютері, який вибрав секретар.
 * Мережі цей файл не торкається: ні на сайт, ні в репозиторій журнал не потрапляє.
 *
 * SekretarSklad.create({ model: Sekretar, onChange(журнал, звідки), onState(стан) }) →
 *   open()        — прочитати журнал (викликати першим)
 *   change(fn)    — змінити: fn(журнал) → новий журнал або null, якщо міняти нічого; усе в одній операції бази, тож дві вкладки не дадуть той самий номер
 *   createFile(), openFile() — новий файл журналу або наявний (його записи додаються до тих, що вже є); allow() — знову дозволити запис після перезапуску браузера
 *   forget()      — більше не писати у файл; sync() — звірити файл із базою; copied() — запам'ятати, що копію збережено; adopt(текст) — додати записи з копії
 *   state()       — { file: "none" | "ok" | "ask" | "lost" | "bad" | "error", name, at, error, can: чи вміє браузер писати у файл, copy, mem: база недоступна }
 * Файл завжди спершу читаємо й зводимо з базою (model.merge), а вже потім пишемо: на спільному диску чи після іншого комп'ютера нічого не губиться.
 */
(function () {
  "use strict";
  const DB = "kushnytsia-sekretar", STORE = "kv";
  const TYPES = [{ description: "Журнал секретаря", accept: { "application/json": [".json"] } }];
  // у назві — день, коли створено: інакше після чищення браузера новий порожній файл ліг би поверх старого журналу
  const fileName = () => `Журнал секретаря з ${new Date().toLocaleDateString("uk-UA", { day: "2-digit", month: "2-digit", year: "numeric" })}.json`;

  function create(o) {
    const M = o.model, st = { file: "none", name: "", at: 0, error: "", can: typeof window.showSaveFilePicker === "function" && typeof window.showOpenFilePicker === "function", copy: 0, mem: false };
    let db = null, handle = null, J = M.empty(), chain = Promise.resolve(), timer = 0, last = 0;
    const tell = (x) => { Object.assign(st, x || {}); if (o.onState) o.onState(Object.assign({}, st)); };
    const channel = typeof BroadcastChannel === "function" ? new BroadcastChannel(DB) : null;

    // ---------- база браузера ----------
    const openDb = () => new Promise((res, rej) => {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => { r.result.onversionchange = () => r.result.close(); res(r.result); };
      r.onerror = () => rej(r.error);
      r.onblocked = () => rej(new Error("Базу зайнято іншою вкладкою"));
    });
    const get = (k) => new Promise((res, rej) => { const r = db.transaction(STORE).objectStore(STORE).get(k); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    const set = (k, v) => new Promise((res, rej) => { const t = db.transaction(STORE, "readwrite"); if (v === undefined) t.objectStore(STORE).delete(k); else t.objectStore(STORE).put(v, k); t.oncomplete = () => res(); t.onerror = t.onabort = () => rej(t.error); });
    const keep = async (k, v) => { if (db) try { await set(k, v); } catch (e) { console.warn(e); } };

    async function open() {
      try {
        db = await openDb();
        const x = await get("journal");
        J = M.normalize(x);
        handle = (await get("handle")) || null;
        st.copy = (await get("copy")) || 0;
        st.name = handle ? handle.name : "";
      } catch (e) { console.warn(e); db = null; st.mem = true; }
      if (channel) channel.onmessage = async (e) => { if (e.data !== "changed" || !db) return; try { J = M.normalize(await get("journal")); if (o.onChange) o.onChange(J, "tab"); } catch (x) { console.warn(x); } };
      if (handle) await sync(); else tell();
      window.addEventListener("focus", () => { if (handle && st.file === "ok" && Date.now() - last > 5000) sync(); });
      document.addEventListener("visibilitychange", () => { if (document.hidden && timer) { clearTimeout(timer); timer = 0; sync(); } });
      window.addEventListener("beforeunload", (e) => { if (timer || st.busy) { e.preventDefault(); e.returnValue = ""; } });
      return J;
    }

    // читання, зміна й запис — в одній операції бази: інша вкладка в цей час чекає
    function change(fn, from) {
      if (!db) { const next = fn(J); if (next) { J = Object.assign({}, next, { rev: J.rev + 1, saved: Date.now() }); if (o.onChange) o.onChange(J, from || "me"); } return Promise.resolve(J); }
      return new Promise((res, rej) => {
        const t = db.transaction(STORE, "readwrite"), s = t.objectStore(STORE), r = s.get("journal");
        let next = null, err = null;
        r.onsuccess = () => {
          const cur = M.normalize(r.result);
          try { next = fn(cur); } catch (e) { err = e; t.abort(); return; }
          if (next) { next = Object.assign({}, next, { rev: (cur.rev || 0) + 1, saved: Date.now() }); s.put(next, "journal"); } else J = cur;
        };
        t.oncomplete = () => {
          if (next) { J = next; if (channel) channel.postMessage("changed"); if (o.onChange) o.onChange(J, from || "me"); if (from !== "file") later(); }
          res(J);
        };
        t.onabort = t.onerror = () => rej(err || t.error || new Error("Не вдалося зберегти журнал у браузері"));
      });
    }

    // ---------- файл на комп'ютері ----------
    const later = () => { if (!handle) return; clearTimeout(timer); timer = setTimeout(() => { timer = 0; sync(); }, 250); };
    const sync = (ask) => (chain = chain.then(() => run(ask), () => run(ask)));
    async function run(ask) {
      if (!handle) return;
      const h = handle;
      st.busy = true;
      try {
        const mode = { mode: "readwrite" }, q = h.queryPermission ? await h.queryPermission(mode) : "granted";
        if (q !== "granted" && !(ask && (await h.requestPermission(mode)) === "granted")) { tell({ file: "ask", name: h.name }); return; }
        const text = await (await h.getFile()).text();
        let theirs = null;
        if (text.trim()) {
          const c = M.check(text);
          if (!c.ok) { tell({ file: "bad", name: h.name, error: c.error }); return; }
          theirs = c.data;
          if (!M.same(M.merge(J, theirs), J)) await change((j) => M.merge(j, theirs), "file");
        }
        if (!theirs || !M.same(J, theirs)) {
          const w = await h.createWritable();
          try { await w.write(new Blob([JSON.stringify(J, null, 1)], { type: "application/json" })); await w.close(); } catch (e) { try { await w.abort(); } catch (x) { /* файл лишився попередній */ } throw e; }
        }
        last = Date.now();
        tell({ file: "ok", name: h.name, at: last, error: "" });
      } catch (e) {
        console.warn(e);
        tell(e && e.name === "NotFoundError" ? { file: "lost", name: h.name } : e && (e.name === "NotAllowedError" || e.name === "SecurityError") ? { file: "ask", name: h.name } : { file: "error", name: h.name, error: (e && e.message) || String(e) });
      } finally { st.busy = false; }
    }
    // false — вікно вибору закрито без вибору
    const pick = async (fn) => { try { return await fn(); } catch (e) { if (e && e.name === "AbortError") return null; throw e; } };
    async function createFile() {
      const h = await pick(() => window.showSaveFilePicker({ suggestedName: fileName(), types: TYPES }));
      if (!h) return false;
      return attach(h);
    }
    async function openFile() {
      const list = await pick(() => window.showOpenFilePicker({ types: TYPES, multiple: false }));
      if (!list || !list[0]) return false;
      const text = await (await list[0].getFile()).text(), c = text.trim() ? M.check(text) : { ok: true };
      if (!c.ok) throw new Error(c.error);
      return attach(list[0]);
    }
    async function attach(h) {
      handle = h;
      await keep("handle", h);
      persist();
      await sync(true);
      return st.file === "ok";
    }
    async function forget() { handle = null; await keep("handle", undefined); tell({ file: "none", name: "", at: 0, error: "" }); }

    // ---------- копії ----------
    async function copied() { st.copy = Date.now(); await keep("copy", st.copy); tell(); }
    async function adopt(text) {
      const c = M.check(text);
      if (!c.ok) throw new Error(c.error);
      const before = J;
      await change((j) => { const m = M.merge(j, c.data); return M.same(m, j) ? null : m; });
      if (M.same(J, c.data)) await copied();                                     // у копії — усе, що є в журналі
      return { orders: J.orders.length - before.orders.length, certs: J.certs.length - before.certs.length, pupils: J.pupils.length - before.pupils.length };
    }
    function persist() { try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch (e) { /* браузер вирішить сам */ } }

    return { open, change, createFile, openFile, allow: () => sync(true), forget, sync, copied, adopt, persist, get: () => J, state: () => Object.assign({}, st) };
  }
  window.SekretarSklad = { create };
})();
