// База D1 для тестів: та сама SQLite, що й у Cloudflare, але в пам'яті (node:sqlite).
// Підтримує те, чим користуються Worker'и: prepare().bind(), first(), all(), run() і batch() — усе однією дією, як у D1.
import { DatabaseSync } from "node:sqlite";

export function createFakeD1() {
  const db = new DatabaseSync(":memory:");
  const count = { batches: 0, statements: 0 };
  let broken = null;                                               // помилка, яку база має повернути (перевірка збоїв)
  function exec(sql, args) {
    count.statements++;
    if (args.some((x) => x === undefined)) throw new Error("D1_TYPE_ERROR: Type 'undefined' not supported for value 'undefined'");
    try {
      const st = db.prepare(sql);
      if (/^\s*(select|with)\b/i.test(sql) || /\breturning\b/i.test(sql)) return { success: true, results: st.all(...args).map((r) => ({ ...r })), meta: { changes: 0 } };
      const r = st.run(...args);
      return { success: true, results: [], meta: { changes: Number(r.changes) } };
    } catch (e) { throw new Error("D1_ERROR: " + e.message + ": SQLITE_ERROR"); }
  }
  const prepare = (sql) => {
    const make = (args) => ({ sql, args, bind: (...a) => make(a), all: async () => one(sql, args), run: async () => one(sql, args), first: async (col) => { const r = (await one(sql, args)).results[0]; return r === undefined ? null : col ? r[col] : r; } });
    return make([]);
  };
  const one = async (sql, args) => { if (broken) throw new Error(broken); return exec(sql, args); };
  async function batch(list) {
    if (broken) throw new Error(broken);
    count.batches++;
    if (list.length > 50) throw new Error("D1_ERROR: too many queries (Workers Free: 50)");
    db.exec("BEGIN");
    try { const out = list.map((s) => exec(s.sql, s.args)); db.exec("COMMIT"); return out; } catch (e) { db.exec("ROLLBACK"); throw e; }
  }
  return { prepare, batch, count, raw: db, query: (sql, ...args) => db.prepare(sql).all(...args).map((r) => ({ ...r })), fail: (message) => { broken = message || null; } };
}
