/*
 * Спільний журнал секретаря: звіряє журнал цього комп'ютера з базою ліцею (../baza/baza.js).
 *
 * Кожен запис журналу — окремий рядок бази: ключ «розділ:id» → { v: версія журналу, at: час зміни, r: запис }; без r — запис вилучено. Налаштування — ключ settings.
 * Працюють завжди з тутешнім журналом: сторінка відкривається й без інтернету, а зміни йдуть у базу, щойно з'явиться зв'язок. Два записи зводить Sekretar.merge.
 * Номер видає book(): бере з бази все нове, складає запис і кладе його з умовою «якщо після того ніхто нічого не записав». Хтось устиг раніше — усе спочатку, вже з новим номером.
 *
 * SekretarZvirka.create({ model: Sekretar, base: база з Baza.create, change(fn, звідки) → журнал, load() і save(стан), lock(fn) — щоб дві вкладки не звіряли водночас }) →
 *   sync()       — забрати чуже, віддати своє → { got, sent }. Код помилки join — журнал і база ще не знайомі або базу повернули до давнішого стану: потрібен join
 *   book(fn)     — зміна, яка бере номер: fn(журнал) → новий журнал. fn може викликатися кілька разів, кожного разу для новішого журналу; її помилка скасовує все.
 *                  Не вийшло через базу — помилка з кодом. applied: відповідь загубилася, тож запис, можливо, вже в базі; той самий лишається й тут
 *   join(choose) — познайомити: якщо тут є записи, яких немає в базі, choose({ orders: 2, certs: 5… }) → "add" — додати їх, "take" — узяти лише те, що в базі, null — не зараз
 *   waiting()    — скільки змін ще не в базі
 * Стан: { id: ключ бази, seq: остання відома зміна, last: її рядок, known: { ключ: at }, bad: [рядки бази, яких не вдалося прочитати] }
 * Працює в браузері й у Node (для тестів).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.SekretarZvirka = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const TRIES = 8;                                                // скільки разів пробувати, коли хтось записує водночас
  const fail = (code, text) => Object.assign(new Error(text), { code });

  function create(o) {
    const M = o.model, B = o.base, lock = o.lock || ((fn) => fn());
    const now = () => o.change(() => null);                       // журнал, яким він є зараз
    const mine = new RegExp(`^(${M.LISTS.join("|")}):[\\w-]+$`);

    // журнал → ключ: { at, r }; вилучене — без r
    function items(J) {
      const m = new Map();
      for (const k of Object.keys(J.gone)) if (mine.test(k) && J.gone[k] > 0) m.set(k, { at: J.gone[k] });
      for (const k of M.LISTS) for (const r of J[k]) m.set(`${k}:${r.id}`, { at: r.at, r });
      if (J.settings.at > 0) m.set("settings", { at: J.settings.at, r: J.settings });
      return m;
    }
    // рядки бази → частина журналу, яку зводимо з тутешнім
    function part(rows) {
      const P = M.empty();
      for (const { k, v } of rows) {
        if (v.v > M.VERSION) throw fail("old", "Журнал у базі ведуть у новішій версії сторінки. Оновіть сторінку (Ctrl+F5).");
        if (k === "settings") P.settings = v.r || {}; else if (mine.test(k)) { if (v.r) P[k.split(":")[0]].push(v.r); else P.gone[k] = v.at; }
      }
      return P;
    }
    const ahead = (all, st) => [...all].filter(([k, x]) => x.at > (st.known[k] || 0));
    const rows = (list) => list.map(([k, x]) => [k, Object.assign({ v: M.VERSION, at: x.at }, x.r ? { r: x.r } : {})]);
    async function known() {
      const st = await o.load();
      if (!st || st.id !== B.keyId()) throw fail("join", "Журнал цього комп'ютера ще не звірено з базою.");
      return st;
    }
    // спершу журнал, потім стан: якщо сторінку закриють між ними, те саме просто прийде ще раз
    async function pull(st) {
      const r = await B.pull(st.seq, st.last);
      if (r.back) { await o.save(null); throw fail("join", "Базу повернули до давнішого стану."); }
      if (r.rows.length) { const P = part(r.rows); await o.change((j) => { const m = M.merge(j, P); return M.same(m, j) ? null : m; }, "base"); }
      if (r.seq === st.seq) return 0;
      note(st, r);
      await o.save(st);
      return r.rows.length;
    }
    function note(st, r) {
      const ok = new Set(r.rows.map((x) => x.id));
      for (const x of r.rows) st.known[x.k] = x.v.at;
      Object.assign(st, { seq: r.seq, last: r.last, bad: [...new Set([...st.bad, ...r.bad])].filter((id) => !ok.has(id)) });
    }
    async function run(st) {
      for (let i = 0, got = 0, sent = 0; ; i++) {
        got += await pull(st);
        const all = items(await now()), list = ahead(all, st);
        if (!list.length) return { got, sent };
        try {
          await B.pushAll(st.seq, rows(list), async (seq, keys, last) => { for (const k of keys) st.known[k] = all.get(k).at; Object.assign(st, { seq, last }); sent += keys.length; await o.save(st); });
          return { got, sent };
        } catch (e) { if (e.code !== "conflict" || i >= TRIES) throw e; }
      }
    }
    const sync = () => lock(async () => run(await known()));

    const book = (fn) => lock(async () => {
      const st = await known();
      for (let i = 0; ; i++) {
        await run(st);
        const next = fn(await now());
        if (!next) return;
        const all = items(next), list = ahead(all, st), take = (from) => o.change((j) => M.merge(j, next), from);
        let r;
        try { r = await B.push(st.seq, rows(list)); } catch (e) {
          if (e.code === "conflict" && i < TRIES) continue;
          if (e.code === "network") { await take(); e.applied = true; }
          throw e;
        }
        await take("base");
        for (const [k, x] of list) st.known[k] = x.at;
        await o.save(Object.assign(st, { seq: r.seq, last: r.last }));
        return;
      }
    });

    const join = (choose) => lock(async () => {
      let st = await known().catch(() => null);
      if (st) return run(st);                                     // тим часом познайомила інша вкладка
      const r = await B.pull(), P = part(r.rows), base = items(P), names = new Set(P.pupils.map((p) => M.plain(p.name)));
      const twin = (p) => names.has(M.plain(p.name)) && !base.has(`pupils:${p.id}`); // той самий учень, лише вписаний на двох комп'ютерах
      const count = {};
      for (const [k, x] of items(await now())) { const l = k.split(":")[0]; if (x.r && k !== "settings" && x.at > ((base.get(k) || {}).at || 0) && !(l === "pupils" && twin(x.r))) count[l] = (count[l] || 0) + 1; }
      const how = r.rows.length && Object.keys(count).length ? await choose(count) : "add";
      if (!how) return null;
      if (how === "take") await o.change(() => P, "base");
      else if (r.rows.length) await o.change((j) => M.merge(Object.assign({}, j, { pupils: j.pupils.filter((p) => !twin(p)) }, base.has("settings") ? { settings: {} } : {}), P), "base"); // бланк і нумерація — ті, що вже в базі
      st = { id: B.keyId(), seq: 0, last: "", known: {}, bad: [] };
      note(st, r);
      await o.save(st);
      return run(st);
    });
    const waiting = async () => { const st = await o.load(); return st ? ahead(items(await now()), st).length : 0; };
    return { sync, book, join, waiting };
  }
  return { create };
});
