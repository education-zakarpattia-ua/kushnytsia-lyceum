/*
 * Де лежить журнал секретаря: пам'ять цього браузера (IndexedDB), у Chrome та Edge — ще й файл на комп'ютері, який вибрав секретар,
 * а коли власник сайту ввімкне базу ліцею — і вона (звіряння — zvirka.js). Поки базу не під'єднано (connect), сторінка нікуди журнал не надсилає.
 *
 * SekretarSklad.create({ model: Sekretar, onChange(журнал, звідки), onState(стан) }) →
 *   open()        — прочитати журнал (викликати першим)
 *   change(fn)    — змінити: fn(журнал) → новий журнал або null, якщо міняти нічого; усе в одній операції бази браузера, тож дві вкладки не дадуть той самий номер
 *   connect(B, { guest, choose }) — під'єднати відкриту базу ліцею: далі журнал звіряється з нею сам. choose — див. join у zvirka.js.
 *                   guest — чужий комп'ютер: журнал лише в пам'яті сторінки, і після закриття тут нічого не лишиться
 *   book(fn)      — зміна, яка бере номер → порожньо або текст, чому номер узято без бази; fresh() — забрати з бази нове перед перевіркою номера; syncBase() — звірити зараз
 *   leave()       — прибрати журнал із цього комп'ютера
 *   createFile(), openFile() — новий файл журналу або наявний (його записи додаються до тих, що вже є); allow() — знову дозволити запис після перезапуску браузера
 *   forget()      — більше не писати у файл; sync() — звірити файл із базою; copied() — запам'ятати, що копію збережено; adopt(текст) — додати записи з копії
 *   state()       — { file: "none" | "ok" | "ask" | "lost" | "bad" | "error", name, at, error, can: чи вміє браузер писати у файл, copy, mem: пам'ять браузера недоступна,
 *                     base: "" — не під'єднано | "ok" | "join" — ще не поєднано | "err", baseAt, code, baseText — що сталося, wait — скільки змін чекають, bad — скільки записів у базі пошкоджено, was — раніше вже звіряли, guest }
 * Файл завжди спершу читаємо й зводимо з базою (model.merge), а вже потім пишемо: на спільному диску чи після іншого комп'ютера нічого не губиться.
 */
(function () {
  "use strict";
  const DB = "kushnytsia-sekretar", STORE = "kv";
  const TYPES = [{ description: "Журнал секретаря", accept: { "application/json": [".json"] } }];
  // у назві — день, коли створено: інакше після чищення браузера новий порожній файл ліг би поверх старого журналу
  const fileName = () => `Журнал секретаря з ${new Date().toLocaleDateString("uk-UA", { day: "2-digit", month: "2-digit", year: "numeric" })}.json`;

  function create(o) {
    const M = o.model, st = { file: "none", name: "", at: 0, error: "", can: typeof window.showSaveFilePicker === "function" && typeof window.showOpenFilePicker === "function", copy: 0, mem: false,
      base: "", baseAt: 0, code: "", baseText: "", wait: 0, bad: 0, was: false, guest: false };
    let db = null, handle = null, J = M.empty(), chain = Promise.resolve(), timer = 0, last = 0;
    let mirror = null, choose = null, memo = null, timerB = 0, dueB = 0, lastB = 0, run1 = null, again = false, edits = 0, sent = 0; // база ліцею: edits — скільки було змін, sent — скільки з них уже там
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
        st.was = !!(await get("base"));
        st.name = handle ? handle.name : "";
      } catch (e) { console.warn(e); db = null; st.mem = true; }
      if (channel) channel.onmessage = async (e) => { if (e.data === "left") { location.reload(); return; } if (e.data !== "changed" || !db) return; try { J = M.normalize(await get("journal")); if (o.onChange) o.onChange(J, "tab"); } catch (x) { console.warn(x); } };
      if (handle) await sync(); else tell();
      window.addEventListener("focus", () => { if (handle && st.file === "ok" && Date.now() - last > 5000) sync(); if (Date.now() - lastB > 8000) quiet(); });
      window.addEventListener("online", () => quiet());
      setInterval(() => { if (!document.hidden && Date.now() - lastB > 60000) quiet(); }, 15000);
      document.addEventListener("visibilitychange", () => { if (!document.hidden) return; if (timer) { clearTimeout(timer); timer = 0; sync(); } if (timerB) quiet(); });
      // без зв'язку зміни підуть у базу пізніше, тож не затримуємо; на чужому комп'ютері вони зникли б
      window.addEventListener("beforeunload", (e) => { if (timer || st.busy || (mirror && edits > sent && (st.guest || st.base === "ok"))) { e.preventDefault(); e.returnValue = ""; } });
      return J;
    }

    // читання, зміна й запис — в одній операції бази: інша вкладка в цей час чекає. from: "file" і "base" — прийшло звідти, "draft" — проєкт, який ще пишуть
    function change(fn, from) {
      if (!db) return Promise.resolve().then(() => { const next = fn(J); if (next) { J = Object.assign({}, next, { rev: J.rev + 1, saved: Date.now() }); changed(from); } return J; });
      return new Promise((res, rej) => {
        const t = db.transaction(STORE, "readwrite"), s = t.objectStore(STORE), r = s.get("journal");
        let next = null, err = null;
        r.onsuccess = () => {
          const cur = M.normalize(r.result);
          try { next = fn(cur); } catch (e) { err = e; t.abort(); return; }
          if (next) { next = Object.assign({}, next, { rev: (cur.rev || 0) + 1, saved: Date.now() }); s.put(next, "journal"); } else J = cur;
        };
        t.oncomplete = () => {
          if (next) { J = next; if (channel) channel.postMessage("changed"); changed(from); }
          res(J);
        };
        t.onabort = t.onerror = () => rej(err || t.error || new Error("Не вдалося зберегти журнал у браузері"));
      });
    }

    function changed(from) {
      if (from !== "base") edits++;
      if (o.onChange) o.onChange(J, from || "me");
      if (from !== "file") later();
      if (from !== "base") laterBase(from === "draft" ? 2500 : 1000);
    }

    // ---------- база ліцею ----------
    let line = Promise.resolve();
    const hold = (fn) => (navigator.locks ? navigator.locks.request(`${DB}:base`, fn) : (line = line.then(fn, fn)));
    const laterBase = (ms) => { if (!mirror || (timerB && dueB <= Date.now() + ms)) return; clearTimeout(timerB); dueB = Date.now() + ms; timerB = setTimeout(quiet, ms); };
    const quiet = () => (st.base === "join" ? null : syncBase());    // поки не вирішено, що робити з тутешніми записами, сама сторінка не перепитує
    // звіряння вже йде — ще раз одразу після нього
    function syncBase() {
      clearTimeout(timerB); timerB = 0;
      if (!mirror) return Promise.resolve();
      if (run1) { again = true; return run1; }
      return (run1 = (async () => { do { again = false; await once(); } while (again && st.base === "ok"); })().finally(() => { run1 = null; }));
    }
    async function once() {
      const n = edits;
      lastB = Date.now();
      try {
        let r;
        try { r = await mirror.sync(); } catch (e) { if (e.code !== "join") throw e; r = await mirror.join(choose); }
        if (r) await good(n); else tell({ base: "join" });
      } catch (e) { await failed(e); }
    }
    async function good(n) {
      sent = Math.max(sent, n);
      lastB = Date.now();
      const x = await state1();
      tell({ base: "ok", baseAt: lastB, code: "", baseText: "", wait: 0, bad: x ? x.bad.length : 0, was: true });
    }
    async function failed(e) {
      if (e.code === "join") { tell({ base: "join" }); return; }
      if (typeof e.code !== "string") console.error(e);
      tell({ base: "err", code: typeof e.code === "string" ? e.code : "", baseText: e.message || String(e), wait: await mirror.waiting().catch(() => 0) });
    }
    const state1 = async () => (db ? (await get("base")) || null : memo);
    async function connect(B, x) {
      choose = async (count) => { const how = await x.choose(count); if (how === "take") await forget(); return how; }; // інакше записи повернулися б із файла
      if ((x.guest || st.mem) && !st.guest) { if (!st.mem) J = M.empty(); db = null; handle = null; tell({ guest: true, file: "none", name: "" }); }
      if (!mirror) mirror = window.SekretarZvirka.create({ model: M, base: B, change, lock: hold, load: state1, save: async (s) => { if (db) await set("base", s || undefined); else memo = s; } });
      await syncBase();
    }
    async function book(fn) {
      if (!mirror) { await change(fn); return st.was ? "Базу не відкрито" : ""; }
      const n = edits;
      try {
        try { await mirror.book(fn); } catch (e) { if (e.code !== "join") throw e; await syncBase(); await mirror.book(fn); }
        await good(n);
        return "";
      } catch (e) {
        if (typeof e.code !== "string") throw e;                    // завадила сама зміна: такий номер уже є
        if (!e.applied) await change(fn);
        await failed(e);
        return e.code === "join" ? "Журнал цього комп'ютера ще не поєднано з базою" : e.message.replace(/\.\s.*$|\.$/, "");
      }
    }
    const fresh = () => st.base !== "join" && Promise.race([syncBase(), new Promise((res) => setTimeout(res, 4000))]);
    async function leave() {
      mirror = null; handle = null; J = M.empty();
      for (const k of ["journal", "handle", "copy", "base"]) await keep(k, undefined);
      if (channel) channel.postMessage("left");                    // інша вкладка повернула б журнал сюди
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
      return Object.fromEntries(["orders", "certs", "letters", "pupils", "noms", "zgody"].map((k) => [k, J[k].length - before[k].length]));
    }
    function persist() { try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {}); } catch (e) { /* браузер вирішить сам */ } }

    return { open, change, connect, book, fresh, syncBase, leave, createFile, openFile, allow: () => sync(true), forget, sync, copied, adopt, persist, get: () => J, state: () => Object.assign({}, st) };
  }
  window.SekretarSklad = { create };
})();
