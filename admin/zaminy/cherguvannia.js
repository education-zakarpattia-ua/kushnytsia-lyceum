/*
 * Графік чергування вчителів: модель без інтерфейсу (працює в браузері й у Node — для тестів).
 *
 * Складає графік на семестр порівну між учасниками й з огляду на розклад: лише в дні, коли вчитель має уроки, краще — коли він
 * у ліцеї з першого до останнього уроку; не двічі на тиждень, по змозі в той самий день тижня й на різних місцях.
 *
 * У журналі — розділ duty: { "початок семестру": {
 *   posts?: [{ id, n: "1 поверх", k?: скільки вчителів водночас }], — місця чергування (типово три поверхи та їдальня)
 *   rep?: 1–4 — графік повторюється через стільки тижнів; немає — кожна дата окремо, увесь семестр (так найрівніше)
 *   who?: { "ПІБ": 1 — чергує, 0.5 — удвічі рідше, 0 — ні },       — якщо не так, як типово
 *   no?: { "ПІБ": [1, 3] — у ці дні тижня не може },
 *   plan?: { "рядок|місце|номер": "ПІБ" },                         — рядок: дата або «тиждень-день» («1-3»), якщо графік повторюється
 *   x?: { "дата|місце|номер": "ПІБ" — того дня замість нього, "-" — нікого },
 *   adm?: { "1": "ПІБ" — черговий адміністратор по днях тижня },
 *   cls?: [id класу] — чергові класи по черзі, щотижня інший; [] — не вести, cw?: { "понеділок": "id класу" — виправлення } } }
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./zaminy.js"));
  else root.Duty = factory(root.Zaminy);
})(typeof self !== "undefined" ? self : this, function (Z) {
  "use strict";
  const str = (x) => String(x == null ? "" : x).trim(), obj = Z.obj;
  const isYmd = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ""));
  const POSTS = [{ id: "1", n: "1 поверх" }, { id: "2", n: "2 поверх" }, { id: "3", n: "3 поверх" }, { id: "4", n: "Їдальня" }];
  const DAYS = ["Понеділок", "Вівторок", "Середа", "Четвер", "П'ятниця"], DS = ["Пн", "Вт", "Ср", "Чт", "Пт"];
  const MEMO = ["Приходить на чергування за 20 хвилин до початку першого уроку.", "На перервах перебуває на своєму місці, стежить за порядком і безпекою учнів.",
    "Про відсутність учителя на уроці, травму, поломку чи сторонніх людей одразу повідомляє чергового адміністратора.", "Під час повітряної тривоги допомагає учням організовано перейти до укриття.",
    "Якщо не може чергувати, заздалегідь домовляється про заміну й повідомляє заступника директора."].map((t, i) => `${i + 1}. ${t}`).join("\n");

  // ---------- тижні й рядки графіка ----------
  // навчальні тижні семестру: [{ mon, days: [навчальні дні], v: варіант тижня }]
  function weeksOf(T, term) {
    const out = [];
    for (let m = Z.monday(term.from); m <= term.to; m = Z.addDays(m, 7)) {
      const days = [0, 1, 2, 3, 4].map((i) => Z.addDays(m, i)).filter((d) => d >= term.from && d <= term.to && Z.isSchoolDay(T, d));
      if (days.length) out.push({ mon: m, days, v: Z.variantOf(T, m) || 1 });
    }
    return out;
  }
  // рядки графіка: [{ id, w: № групи (тижня), wd: день тижня, dates: [дати] }], групи: [{ w, mons: [понеділки], from, to }]
  function rowsOf(T, term, rep) {
    const W = weeksOf(T, term), groups = [], rows = [];
    W.forEach((x, i) => {
      const w = rep ? (i % rep) + 1 : i + 1;
      if (!groups[w - 1]) groups[w - 1] = { w, mons: [], weeks: [] };
      groups[w - 1].mons.push(x.mon); groups[w - 1].weeks.push(x);
      for (const d of x.days) {
        const wd = Z.weekday(d), id = rep ? `${w}-${wd}` : d, r = rep && rows.find((q) => q.id === id);
        if (r) r.dates.push(d); else rows.push({ id, w, wd, dates: [d] });
      }
    });
    rows.sort((a, b) => a.w - b.w || a.wd - b.wd);
    return { weeks: W, groups, rows };
  }
  
  // ---------- налаштування семестру ----------
  const isLead = (p) => /^(директор|заступник директора)/i.test(p.role || "");
  // типово чергують учителі 5–11 класів; керівництво — чергові адміністратори, учителі початкових класів — зі своїм класом
  const defShare = (p) => (p.teaches && !p.primary && !isLead(p) ? 1 : 0);
  function setup(ctx, J, term) {
    const D = obj(obj(J.duty)[term.from]), T = ctx.T, rep = D.rep || 0, R = rowsOf(T, term, rep);
    const posts = (D.posts && D.posts.length ? D.posts : POSTS).map((p) => ({ id: p.id, n: p.n, k: p.k || 1 }));
    const people = [...ctx.people.values()].filter((p) => !p.left).map((p) => {
      const def = defShare(p), own = obj(D.who)[p.name];
      return { name: p.name, role: p.role, teaches: p.teaches, primary: p.primary, lead: isLead(p), everyday: p.support || (!p.teaches && !!p.role), def, share: own == null ? def : own, no: obj(D.no)[p.name] || [] };
    }).sort((a, b) => a.name.localeCompare(b.name, "uk"));
    const slots = R.rows.flatMap((r) => posts.flatMap((p) => Array.from({ length: p.k }, (_, j) => ({ key: `${r.id}|${p.id}|${j}`, row: r, post: p, j }))));
    const S = { term, T, J, rep, posts, people, by: new Map(people.map((p) => [p.name, p])), plan: obj(D.plan), x: obj(D.x), adm: obj(D.adm), rows: R.rows, groups: R.groups, weeks: R.weeks, slots, slot: new Map(slots.map((s) => [s.key, s])), cls: classWeeks(ctx, D, R.weeks, term), clsIds: clsList(T, D) };
    S.made = slots.some((s) => S.plan[s.key]);
    S.info = infoOf(S);
    return S;
  }
  // Учитель у день графіка (за теперішнім розкладом): { all: [[№ уроків]] — у кожному варіанті тижня, has: уроки є щоразу, ok: може чергувати,
  //   away: відсутній за журналом, early/late: скільки уроків чекати до першого чи після останнього, cost: незручність }
  function infoOf(S) {
    const plans = new Map(), ends = new Map(), memo = new Map(), abs = new Map();
    const plan = (d) => { const k = Z.weekday(d) + "." + Z.variantOf(S.T, d); if (!plans.has(k)) plans.set(k, Z.dayPlan(S.T, d)); return plans.get(k); };
    const absent = (d) => { if (!abs.has(d)) abs.set(d, Z.absentOn(S.J, d)); return abs.get(d); };
    // коли закінчуються уроки: останній урок більшості класів 5–11
    const end = (P) => { if (!ends.has(P)) { const L = P.cls.filter((c) => Z.gradeOf(c.name) > 4).map((c) => c.lessons.reduce((m, l, i) => (l ? i + 1 : m), 0)).filter(Boolean).sort((a, b) => a - b); ends.set(P, L.length ? L[Math.floor(L.length / 2)] : 7); } return ends.get(P); };
    return (name, row) => {
      const key = name + "|" + row.id;
      if (memo.has(key)) return memo.get(key);
      const P = [...new Set(row.dates.map(plan))], p = S.by.get(name) || {}, away = row.dates.filter((d) => absent(d).has(name)).length > row.dates.length / 2;
      const all = P.map((x) => [...new Set((x.byT.get(name) || []).map((l) => l.n))].sort((a, b) => a - b)), has = all.length > 0 && all.every((l) => l.length);
      const q = all.map((ls, i) => { const a = ls[0], z = ls[ls.length - 1]; return ls.length ? { early: a - 1, late: Math.max(0, end(P[i]) - z), win: z - a + 1 - ls.length } : { early: 0, late: 0, win: 0 }; });
      let cost = q.reduce((a, x) => a + 2 * x.early + x.late - 0.3 * Math.min(2, x.win), 0) / (q.length || 1);
      if (p.everyday) cost = has ? Math.min(cost, 3) : 3; // асистенти, вихователі, психолог у ліцеї щодня
      const r = { all, has, away, ok: !away && (has || !!p.everyday), cost, early: Math.max(0, ...q.map((x) => x.early)), late: Math.max(0, ...q.map((x) => x.late)) };
      memo.set(key, r);
      return r;
    };
  }
  const can = (S, name, row) => { const p = S.by.get(name); return !!p && S.info(name, row).ok && !p.no.includes(row.wd); };
  // «уроки 1–6», «уроки 2, 4–6», «уроків немає»
  function lessonsText(inf) {
    const one = (ls) => { const out = []; for (const n of ls) { const l = out[out.length - 1]; if (l && l[1] === n - 1) l[1] = n; else out.push([n, n]); } return out.map(([a, b]) => (a === b ? a : `${a}–${b}`)).join(", "); };
    const u = [...new Set(inf.all.map(one))];
    return u.every((x) => !x) ? "уроків немає" : `${/^\d+$/.test(u[0]) && u.length === 1 ? "урок" : "уроки"} ${u.map((x) => x || "немає").join(" або ")}`;
  }

  // ---------- складання ----------
  // найдешевший потік: вузли, дуги [від, до, місткість, ціна]; додає по одній одиниці, поки є шлях
  function flow(n, arcs, s, t) {
    const g = Array.from({ length: n }, () => []), E = [];
    for (const [a, b, cap, cost] of arcs) { g[a].push(E.length); E.push({ to: b, cap, cost }); g[b].push(E.length); E.push({ to: a, cap: 0, cost: -cost }); }
    for (;;) {
      const dist = Array(n).fill(Infinity), via = Array(n).fill(-1), inq = Array(n).fill(false), q = [s];
      dist[s] = 0;
      for (let i = 0; i < q.length; i++) {
        const u = q[i]; inq[u] = false;
        for (const e of g[u]) { const x = E[e]; if (x.cap > 0 && dist[u] + x.cost < dist[x.to] - 1e-9) { dist[x.to] = dist[u] + x.cost; via[x.to] = e; if (!inq[x.to]) { inq[x.to] = true; q.push(x.to); } } }
      }
      if (dist[t] === Infinity) break;
      for (let v = t; v !== s;) { const e = via[v]; E[e].cap--; E[e ^ 1].cap++; v = E[e ^ 1].to; }
    }
    return arcs.map((_, i) => E[2 * i + 1].cap); // скільки пройшло кожною дугою
  }
  function rng(seed) { let a = (seed >>> 0) + 0x6d2b79f5; return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  // Складає графік. o: { keep: true — лишити те, що вже стоїть і підходить, заповнити решту; from: дата — раніші дні не чіпати; seed — інший варіант }
  // → { plan, empty: скільки місць лишилося без людини }
  function compose(S, o) {
    o = o || {};
    const rnd = rng(o.seed || 1), team = S.people.filter((p) => p.share > 0), N = team.length, idx = new Map(team.map((p, i) => [p.name, i]));
    const at = new Map(), locked = new Set(), plan = {}, past = (s) => !!o.from && s.row.dates.every((d) => d < o.from); // at: місце → учасник
    for (const s of S.slots) {
      const n = S.plan[s.key];
      if (past(s)) { locked.add(s.key); if (n) plan[s.key] = n; }
      if (n && idx.has(n) && (past(s) || (o.keep && can(S, n, s.row)))) { at.set(s.key, idx.get(n)); locked.add(s.key); }
    }
    const done = () => ({ plan, empty: S.slots.filter((s) => !past(s) && !plan[s.key]).length });
    if (!N) return done();
    const noise = team.map(() => [0, 1, 2, 3, 4, 5].map(() => rnd() * 3));
    const cost = team.map((p) => new Map(S.rows.map((r) => [r.id, can(S, p.name, r) ? 10 * S.info(p.name, r).cost + noise[team.indexOf(p)][r.wd] : null])));
    const cnt = team.map(() => 0), postCnt = team.map(() => ({})), last = team.map(() => null), wdLast = team.map(() => 0);
    // Порівну — від сьогодні: хто досі чергував частіше чи рідше за інших, отримає щонайбільше на одне чергування менше чи більше
    const was = team.map(() => 0);
    for (const s of S.slots) if (at.has(s.key)) (past(s) ? was : cnt)[at.get(s.key)] += s.row.dates.length;
    const old = was.map((n, i) => n / team[i].share).filter(Boolean).sort((a, b) => a - b), mid = old[Math.floor(old.length / 2)];
    was.forEach((n, i) => { if (n) cnt[i] += team[i].share * Math.max(-1, Math.min(1, n / team[i].share - mid)); });
    const total = team.reduce((a, p) => a + p.share, 0), perWeek = S.slots.length / Math.max(1, S.groups.length);
    // раз на скільки тижнів має чергувати кожен
    const gap = team.map((p) => Math.max(1, Math.floor(total / (perWeek * p.share))));
    for (const g of S.groups) {
      const slots = S.slots.filter((s) => s.row.w === g.w), need = slots.filter((s) => !at.has(s.key) && !past(s));
      if (need.length) {
        const rows = S.rows.filter((r) => r.w === g.w), here = team.map(() => 0), onDay = new Set();
        for (const s of slots) if (at.has(s.key)) { here[at.get(s.key)]++; onDay.add(at.get(s.key) + "|" + s.row.id); }
        const w = rows.reduce((a, r) => a + r.dates.length, 0) / rows.length, free = team.filter((p, i) => rows.some((r) => cost[i].get(r.id) != null)).length;
        const U = Math.min(rows.length, Math.max(1, Math.ceil(slots.length / Math.max(1, free))) + 1);
        const groupsOf = new Map(); // рядок|місце → вільні ключі
        for (const s of need) { const k = s.row.id + "|" + s.post.id; if (!groupsOf.has(k)) groupsOf.set(k, []); groupsOf.get(k).push(s); }
        const G = [...groupsOf.keys()], base = 2 + N, dayNode = new Map(), arcs = [], tag = [];
        const add = (a, b, c, q, t) => { arcs.push([a, b, c, q]); tag.push(t || null); };
        let n = base;
        team.forEach((p, i) => {
          for (let u = 0; u < U; u++) add(0, 2 + i, 1, (1000 * (cnt[i] + (u + 1) * w)) / (p.share * w) + (here[i] + u ? 700 * (here[i] + u) : 0) + (last[i] != null && g.w - last[i] < gap[i] ? 60 * (gap[i] - (g.w - last[i])) : 0));
          for (const r of rows) {
            const c = cost[i].get(r.id);
            if (c == null || onDay.has(i + "|" + r.id)) continue;
            const v = n++;
            dayNode.set(i + "|" + r.id, v);
            add(2 + i, v, 1, c + (wdLast[i] && wdLast[i] !== r.wd ? 6 : 0));
          }
        });
        const first = n;
        G.forEach((k, q) => {
          const [rid, pid] = k.split("|");
          team.forEach((p, i) => { const v = dayNode.get(i + "|" + rid); if (v != null) add(v, first + q, 1, 4 * (postCnt[i][pid] || 0), { i, k }); });
          add(first + q, 1, groupsOf.get(k).length, 0);
        });
        const f = flow(first + G.length, arcs, 0, 1);
        f.forEach((x, e) => { if (x && tag[e]) { const s = groupsOf.get(tag[e].k).shift(); at.set(s.key, tag[e].i); cnt[tag[e].i] += s.row.dates.length; } });
      }
      for (const s of slots) if (at.has(s.key)) { const i = at.get(s.key); last[i] = g.w; wdLast[i] = s.row.wd; postCnt[i][s.post.id] = (postCnt[i][s.post.id] || 0) + 1; }
    }
    improve(S, team, at, locked, cost, gap, cnt);
    for (const s of S.slots) if (at.has(s.key)) plan[s.key] = team[at.get(s.key)].name;
    return done();
  }
  // Після складання по тижнях: вирівняти кількість чергувань і поміняти людей місцями, якщо так зручніше обом
  function improve(S, team, at, locked, cost, gap, cnt) {
    const mine = team.map(() => new Set()), bySlot = new Map(S.slots.map((s) => [s.key, s]));
    for (const [k, i] of at) mine[i].add(k);
    // наскільки незручний графік однієї людини
    const bad = (i, set) => {
      let c = 0; const L = [...set].map((k) => bySlot.get(k)).sort((a, b) => a.row.w - b.row.w || a.row.wd - b.row.wd), post = {};
      L.forEach((s, q) => {
        const e = cost[i].get(s.row.id);
        c += e == null ? 1e6 : e; post[s.post.id] = (post[s.post.id] || 0) + 1;
        if (q) { const p = L[q - 1], g = s.row.w - p.row.w; if (p.row.id === s.row.id) c += 1e6; else if (!g) c += 700; else if (g < gap[i]) c += 20 * (gap[i] - g); if (p.row.wd !== s.row.wd) c += 6; }
      });
      for (const n of Object.values(post)) c += 2 * n * n;
      return c;
    };
    const val = team.map((_, i) => bad(i, mine[i])), size = (s) => s.row.dates.length, per = S.rows.reduce((a, r) => a + r.dates.length, 0) / S.rows.length;
    const move = (k, a, b) => { mine[a].delete(k); mine[b].add(k); at.set(k, b); cnt[a] -= size(bySlot.get(k)); cnt[b] += size(bySlot.get(k)); val[a] = bad(a, mine[a]); val[b] = bad(b, mine[b]); };
    const wo = (set, k) => { const s = new Set(set); s.delete(k); return s; }, wi = (set, k) => new Set(set).add(k);
    for (let step = 0; step < 300; step++) {
      let best = null;
      const load = team.map((p, i) => cnt[i] / p.share);
      for (const [k, a] of at) {
        if (locked.has(k)) continue;
        const s = bySlot.get(k), z = size(s);
        team.forEach((p, b) => {
          if (b === a || cost[b].get(s.row.id) == null) return;
          // рівніше: після передачі найбільше навантаження пари меншає
          const gain = Math.max(load[a], load[b]) - Math.max((cnt[a] - z) / team[a].share, (cnt[b] + z) / p.share);
          if (gain < 1e-9) return;
          const q = bad(a, wo(mine[a], k)) + bad(b, wi(mine[b], k)) - val[a] - val[b] - (1000 * gain) / per;
          if (q < -1e-6 && (!best || q < best.q)) best = { k, a, b, q };
        });
      }
      if (!best) break;
      move(best.k, best.a, best.b);
    }
    const keys = [...at.keys()].filter((k) => !locked.has(k));
    for (let pass = 0; pass < 6; pass++) {
      let moved = false;
      for (let x = 0; x < keys.length; x++) for (let y = x + 1; y < keys.length; y++) {
        const k = keys[x], l = keys[y], a = at.get(k), b = at.get(l);
        if (a === b || size(bySlot.get(k)) !== size(bySlot.get(l)) || cost[a].get(bySlot.get(l).row.id) == null || cost[b].get(bySlot.get(k).row.id) == null) continue;
        const na = wi(wo(mine[a], k), l), nb = wi(wo(mine[b], l), k), va = bad(a, na), vb = bad(b, nb);
        if (va + vb < val[a] + val[b] - 1e-6) { mine[a] = na; mine[b] = nb; val[a] = va; val[b] = vb; at.set(k, b); at.set(l, a); moved = true; }
      }
      if (!moved) break;
    }
  }

  // ---------- підсумок і перевірка ----------
  // хто скільки чергує за семестр (з разовими замінами): { rows: [{ name, share, n, wd: [по днях], posts: { id: n }, list: [{ d, post, key }] }], min, max }
  function totals(S) {
    const by = new Map(S.people.filter((p) => p.share > 0).map((p) => [p.name, { name: p.name, share: p.share, n: 0, wd: [0, 0, 0, 0, 0], posts: {}, list: [] }]));
    for (const s of S.slots) for (const d of s.row.dates) {
      const name = whoOn(S, s, d).name;
      if (!name) continue;
      if (!by.has(name)) by.set(name, { name, share: 0, n: 0, wd: [0, 0, 0, 0, 0], posts: {}, list: [] });
      const r = by.get(name);
      r.n++; r.wd[s.row.wd - 1]++; r.posts[s.post.id] = (r.posts[s.post.id] || 0) + 1; r.list.push({ d, post: s.post, key: s.key });
    }
    const rows = [...by.values()].sort((a, b) => a.name.localeCompare(b.name, "uk")), full = rows.filter((r) => r.share === 1).map((r) => r.n);
    rows.forEach((r) => r.list.sort((a, b) => a.d.localeCompare(b.d)));
    return { rows, min: full.length ? Math.min(...full) : 0, max: full.length ? Math.max(...full) : 0 };
  }
  // хто на місці s у день d: { name, was: за графіком, x: разова заміна }
  function whoOn(S, s, d) { const was = S.plan[s.key] || "", x = S.x[`${d}|${s.post.id}|${s.j}`]; return x == null || x === was ? { name: was, was } : { name: x === "-" ? "" : x, was, x: true }; }
  // накладки в графіку від дня from: [{ key, name, text, when }]
  function problems(S, from) {
    const out = [], day = new Set();
    for (const s of S.slots) {
      const name = S.plan[s.key];
      if (!name || (from && s.row.dates.every((d) => d < from))) continue;
      const p = S.by.get(name), k = s.row.id + "|" + name, inf = p && S.info(name, s.row);
      const text = !p ? "уже не працює" : !p.share ? "не бере участі в чергуванні" : p.no.includes(s.row.wd) ? "цього дня не може" : inf.away ? "відсутній(-я) за журналом" : !inf.ok ? "уроків цього дня немає" : day.has(k) ? "того самого дня на двох місцях" : "";
      day.add(k);
      // відсутність, на яку вже є разова заміна, — не накладка
      if (text && !(inf && inf.away && s.row.dates.every((d) => whoOn(S, s, d).x))) out.push({ key: s.key, name, text, when: whenText(S, s.row) });
    }
    return out;
  }
  // «понеділок, 18 січня»; якщо графік повторюється — «понеділок, 2-й тиждень»
  const whenText = (S, r) => (S.rep ? DAYS[r.wd - 1].toLowerCase() + (S.rep > 1 ? `, ${r.w}-й тиждень` : "") : Z.dateLong(r.id));
  // Кого поставити на місце key (d — лише на цей день): [{ name, ok, n: чергує разів, lessons, why: [застереження] }], найкращі — вгорі
  function candidates(S, key, d) {
    const s = S.slot.get(key);
    if (!s) return [];
    const n = new Map(totals(S).rows.map((r) => [r.name, r.n])), now = d ? whoOn(S, s, d).name : S.plan[key], abs = d ? Z.absentOn(S.J, d) : null;
    const who = (x) => (d && x.row.id === s.row.id ? whoOn(S, x, d).name : S.plan[x.key]), week = S.slots.filter((x) => x.row.w === s.row.w && x.key !== key && who(x));
    return S.people.filter((p) => p.share > 0 || p.name === now).map((p) => {
      const inf = S.info(p.name, s.row), why = [], same = week.filter((x) => who(x) === p.name), twice = same.some((x) => x.row.id === s.row.id), away = abs ? abs.has(p.name) : inf.away, here = inf.has || (S.by.get(p.name) || {}).everyday;
      if (away) why.push("відсутній(-я)");
      else if (!here) why.push("уроків цього дня немає");
      else if (!inf.has) why.push("уроків немає, але в ліцеї щодня");
      else { if (inf.early) why.push(`перший урок — ${inf.early + 1}-й`); if (inf.late > 1) why.push("уроки закінчує раніше за інших"); }
      if (p.no.includes(s.row.wd)) why.push("цього дня не може");
      if (twice) why.push("цього дня вже чергує"); else if (same.length) why.push(`цього тижня вже чергує (${same.map((x) => DS[x.row.wd - 1]).join(", ")})`);
      return { name: p.name, ok: !away && here && !p.no.includes(s.row.wd) && !twice, cost: inf.cost + (same.length ? 20 : 0), n: n.get(p.name) || 0, load: (n.get(p.name) || 0) / (p.share || 1), lessons: lessonsText(inf), why };
    }).sort((a, b) => b.ok - a.ok || a.load - b.load || a.cost - b.cost || a.name.localeCompare(b.name, "uk"));
  }
  // чи можна поміняти місцями: { ok, why }
  function canSwap(S, k1, k2) {
    const a = S.slot.get(k1), b = S.slot.get(k2), x = a && S.plan[k1], y = b && S.plan[k2];
    if (!a || !b || k1 === k2 || (!x && !y) || x === y) return false;
    const fits = (name, s, from) => !name || (can(S, name, s.row) && !S.slots.some((q) => q.row.id === s.row.id && q.key !== s.key && q.key !== from && S.plan[q.key] === name));
    return fits(x, b, k1) && fits(y, a, k2);
  }

  // ---------- чергові класи й адміністратори ----------
  const clsList = (T, D) => (Array.isArray(D.cls) ? D.cls.filter((id) => (T.classes || []).some((c) => c.id === id)) : (T.classes || []).filter((c) => Z.gradeOf(c.name) >= 8).sort((a, b) => Z.classSort(a.name, b.name)).map((c) => c.id));
  // черговий клас кожного тижня; у ІІ семестрі черга продовжується
  function classWeeks(ctx, D, weeks, term) {
    const T = ctx.T, ids = clsList(T, D);
    if (!ids.length) return [];
    const before = (T.terms || []).filter((t) => t.to < term.from).reduce((n, t) => n + weeksOf(T, t).length, 0), own = obj(D.cw);
    return weeks.map((w, i) => { const auto = ids[(before + i) % ids.length], id = (T.classes || []).some((x) => x.id === own[w.mon]) ? own[w.mon] : auto, c = (T.classes || []).find((x) => x.id === id) || { name: "" }; return { mon: w.mon, id, auto, name: c.name, teacher: (ctx.heads && ctx.heads.get(id)) || "" }; });
  }
  const autoClass = (S, mon) => (S.cls.find((c) => c.mon === mon) || {}).auto;
  const leaders = (S) => S.people.filter((p) => p.lead || /педагог-організатор/i.test(p.role)).map((p) => p.name);
  // черговий адміністратор на кожен день тижня: по черзі, спершу той, хто цього дня має перший урок
  function suggestAdm(S) {
    const L = S.people.filter((p) => p.lead).map((p) => p.name), n = new Map(L.map((x) => [x, 0])), out = {};
    if (!L.length) return out;
    for (let wd = 1; wd <= 5; wd++) {
      const row = S.rows.find((r) => r.wd === wd), early = (x) => (row && S.info(x, row).all[0] && S.info(x, row).all[0][0] === 1 ? 0 : 1);
      const who = L.slice().sort((a, b) => n.get(a) - n.get(b) || early(a) - early(b) || a.localeCompare(b, "uk"))[0];
      out[wd] = who; n.set(who, n.get(who) + 1);
    }
    return out;
  }
  // Чергування в день d: { list: [{ key, xkey, post, name, was, x, away }], cls, adm } або null, якщо графіка немає
  function onDate(ctx, J, d, o) {
    const term = (ctx.T.terms || []).find((t) => d >= t.from && d <= t.to), D = term && obj(obj(J.duty)[term.from]);
    if (!term || !Object.keys(obj(D.plan)).length || !Z.isSchoolDay(ctx.T, d)) return null;
    const S = (o && o.S) || setup(ctx, J, term), abs = Z.absentOn(J, d), row = S.rows.find((r) => r.dates.includes(d));
    const list = S.slots.filter((s) => s.row === row).map((s) => { const w = whoOn(S, s, d), a = abs.get(w.name); return { key: s.key, xkey: `${d}|${s.post.id}|${s.j}`, post: s.post.n, name: w.name, was: w.was, x: !!w.x, away: !!(w.name && a) }; });
    const c = S.cls.find((x) => x.mon === Z.monday(d)), adm = S.adm[Z.weekday(d)] || "";
    return { S, row, list, cls: c || null, adm: adm ? { name: adm, away: abs.has(adm) } : null };
  }

  // ---------- збереження в журналі ----------
  function norm(x) {
    const out = {};
    for (const t of Object.keys(x).sort()) {
      if (!isYmd(t)) continue;
      const v = obj(x[t]), o = {}, ids = new Set();
      if (Array.isArray(v.posts)) {
        const P = v.posts.filter((p) => p && str(p.n) && str(p.id) && !/\|/.test(p.id) && !ids.has(str(p.id)) && ids.add(str(p.id))).map((p) => { const q = { id: str(p.id), n: str(p.n).slice(0, 60) }; if (+p.k > 1) q.k = Math.min(9, Math.round(+p.k)); return q; });
        if (P.length && JSON.stringify(P) !== JSON.stringify(POSTS)) o.posts = P;
      }
      const posts = new Map((o.posts || POSTS).map((p) => [p.id, p.k || 1]));
      if (v.rep >= 1 && v.rep <= 4) o.rep = Math.round(v.rep);
      const names = (y, f) => { const q = {}; for (const n of Object.keys(obj(y)).sort((a, b) => a.localeCompare(b, "uk"))) { const r = f(y[n]); if (str(n) && r != null) q[str(n)] = r; } return q; };
      const who = names(v.who, (s) => ([0, 0.5, 1].includes(s) ? s : null)), no = names(v.no, (l) => { const q = [...new Set((Array.isArray(l) ? l : []).filter((d) => d >= 1 && d <= 5))].sort(); return q.length ? q : null; });
      const keys = (y, re) => { const q = {}; for (const k of Object.keys(obj(y)).sort()) { const m = re.exec(k); if (m && posts.has(m[2]) && +m[3] < posts.get(m[2]) && str(y[k])) q[k] = str(y[k]); } return q; };
      // місця, яких уже немає, прибираються разом із людьми; графік — лише для вибраного способу повторення
      const plan = keys(v.plan, o.rep ? /^([1-4]-[1-5])\|([^|]+)\|(\d)$/ : /^(\d{4}-\d{2}-\d{2})\|([^|]+)\|(\d)$/), xx = keys(v.x, /^(\d{4}-\d{2}-\d{2})\|([^|]+)\|(\d)$/);
      const adm = {}, cw = {};
      for (let d = 1; d <= 5; d++) if (str(obj(v.adm)[d])) adm[d] = str(v.adm[d]);
      for (const m of Object.keys(obj(v.cw)).sort()) if (isYmd(m) && str(v.cw[m])) cw[m] = str(v.cw[m]);
      for (const [k, y] of [["who", who], ["no", no], ["plan", plan], ["x", xx], ["adm", adm]]) if (Object.keys(y).length) o[k] = y;
      if (Array.isArray(v.cls)) o.cls = [...new Set(v.cls.map(str).filter(Boolean))];
      if (Object.keys(cw).length) o.cw = cw;
      if (Object.keys(o).length) out[t] = o;
    }
    return Object.keys(out).length ? out : null;
  }
  Z.addPart("duty", norm);

  // ---------- документи й текст ----------
  const dm = (d) => d.slice(8) + "." + d.slice(5, 7);
  const weekText = (days) => (days.length > 1 ? `${dm(days[0])}–${dm(days[days.length - 1])}` : dm(days[0]));
  const termText = (T, term) => `${Z.termName(T, T.terms.findIndex((t) => t.from === term.from))} ${Z.schoolYear(T)} навчального року`;
  const nb = (s) => Z.shortName(s).replace(/\. /g, ".\u00a0"); // ініціали не розриваються
  // хто на місці: кілька людей — кожен з нового рядка
  const namesAt = (S, r, p, d) => S.slots.filter((s) => s.row.id === r.id && s.post.id === p.id).map((s) => (d ? whoOn(S, s, d).name : S.plan[s.key]) || "").filter(Boolean).map(nb).join("\n");
  // Графік. o: { from, to — лише ці дати (якщо графік без повторень), school, approve…, union: гриф «ПОГОДЖЕНО», unionName, people: додати перелік за вчителями, memo: текст пам'ятки, signs… }
  function docDuty(S, o) {
    o = o || {};
    const p = (text, x) => Object.assign({ type: "p", text, size: 12, after: 4 }, x), P = S.posts, adm = Object.keys(S.adm).length > 0, cls = S.cls.length > 0;
    const inRange = (d) => (!o.from || d >= o.from) && (!o.to || d <= o.to), S1 = (t, x) => Object.assign({ t }, x);
    const head = Z.headBlock(o);
    if (o.union) head.left = [{ text: o.school || "", bold: true }, "", { text: "ПОГОДЖЕНО", bold: true }, "Голова профспілкового комітету", `____________ ${o.unionName || "______________"}`, "«____» ______________ 20____ р."];
    const whole = !o.from || (o.from <= S.term.from && o.to >= S.term.to), blocks = [head, p("Графік чергування вчителів", { bold: true, size: 14, align: "center", before: 4, after: 0 }), p(S.rep || whole ? "на " + termText(S.T, S.term) : Z.periodName(o.from, o.to).replace(/^за /, "на "), { align: "center", after: 8 })];
    if (S.rep) {
      for (const g of S.groups) {
        const rows = S.rows.filter((r) => r.w === g.w), t = { type: "table", size: 11, widths: [14, ...(adm ? [18] : []), ...P.map(() => 20)], align: ["left", ...(adm ? ["left"] : []), ...P.map(() => "left")], head: ["День", ...(adm ? ["Черговий адміністратор"] : []), ...P.map((x) => x.n)],
          rows: rows.map((r) => [DAYS[r.wd - 1], ...(adm ? [nb(S.adm[r.wd] || "")] : []), ...P.map((x) => namesAt(S, r, x))]) };
        if (S.rep > 1) blocks.push({ type: "group", blocks: [p(`${g.w}-й тиждень: ${g.weeks.map((w) => weekText(w.days)).join(", ")}`, { bold: true, before: 6 }), t] }); else blocks.push(t);
      }
    } else {
      if (adm) blocks.push(p("Чергові адміністратори: " + [1, 2, 3, 4, 5].filter((d) => S.adm[d]).map((d) => `${DAYS[d - 1].toLowerCase()} — ${nb(S.adm[d])}`).join(", ").replace(/\.?$/, "."), { after: 6 }));
      const rows = [];
      for (const g of S.groups) {
        const R = S.rows.filter((r) => r.w === g.w && inRange(r.id)), c = S.cls.find((x) => x.mon === g.mons[0]);
        R.forEach((r, i) => rows.push([...(i ? [] : [S1(`${weekText(R.map((x) => x.id))}${c ? `\n${c.name} клас` : ""}`, { rs: R.length })]), `${DS[r.wd - 1]}, ${dm(r.id)}`, ...P.map((x) => namesAt(S, r, x, r.id))]));
      }
      blocks.push({ type: "table", size: P.length > 4 ? 9 : 10, widths: [13, 11, ...P.map(() => Math.max(16, 78 / P.length))], align: ["center", "center", ...P.map(() => "left")], head: [cls ? "Тиждень, черговий клас" : "Тиждень", "День", ...P.map((x) => x.n)], rows });
    }
    if (S.rep && cls) blocks.push({ type: "group", blocks: [p("Чергові класи", { bold: true, before: 10 }), { type: "table", size: 10, widths: [14, 7, 29, 14, 7, 29], align: ["left", "center", "left", "left", "center", "left"], head: ["Тиждень", "Клас", "Класний керівник", "Тиждень", "Клас", "Класний керівник"], rows: halves(S.cls.map((c, i) => [weekText(S.weeks[i].days), c.name, c.teacher])) }] });
    if (o.people) {
      const rows = totals(S).rows.map((r) => [r.name, r.list.filter((x) => inRange(x.d))]).filter((r) => r[1].length);
      blocks.push(p("Чергування за вчителями", { bold: true, before: 10, keep: true }), { type: "table", size: 10, widths: [28, 72], align: ["left", "left"], head: ["Вчитель", "Дні й місця чергування"], rows: rows.map(([n, l]) => [n, byPost(l, P)]) });
    }
    if (o.memo) blocks.push({ type: "group", blocks: [p("Пам'ятка чергового вчителя", { bold: true, before: 10 }), ...String(o.memo).split(/\n+/).filter(Boolean).map((t) => p(t, { size: 11, after: 2 }))] });
    if (o.signName || o.signPos) blocks.push({ type: "sign", role: o.signPos || "", name: o.signName || "" });
    return { title: "Графік чергування вчителів", landscape: P.length + (S.rep && adm ? 1 : 0) > 5, blocks };
  }
  // довгий список — у дві половини поруч
  const halves = (L) => { const h = Math.ceil(L.length / 2); return L.slice(0, h).map((r, i) => [...r, ...(L[h + i] || r.map(() => ""))]); };
  // «1 поверх — 02.09, 16.09; їдальня — 30.09»
  function byPost(list, posts) { const m = new Map((posts || []).filter((p) => list.some((x) => x.post.id === p.id)).map((p) => [p.n, []])); for (const x of list) { if (!m.has(x.post.n)) m.set(x.post.n, []); m.get(x.post.n).push(dm(x.d)); } return [...m].map(([n, l]) => `${n} — ${l.join(", ")}`).join("; "); }
  // Текст для групи вчителів: чергування за дні [від, до]; кожен черговий — з нового рядка, щоб зручно читати з телефона
  function text(ctx, J, S, from, to) {
    const out = [], days = S.rows.flatMap((r) => r.dates).filter((d) => d >= from && d <= to).sort();
    let mon = "";
    for (const d of days) {
      const x = onDate(ctx, J, d, { S });
      if (!x) continue;
      if (Z.monday(d) !== mon) { mon = Z.monday(d); out.push(...(out.length ? [""] : []), `Чергування ${weekText(days.filter((q) => Z.monday(q) === mon))}${x.cls ? `, черговий клас — ${x.cls.name}` : ""}`); }
      out.push("", `${DAYS[Z.weekday(d) - 1]}, ${dm(d)}`, ...x.list.filter((q) => q.name).map((q) => `${q.post} — ${Z.shortName(q.name)}${q.x ? " (заміна)" : ""}`), ...(x.adm ? [`Адміністратор — ${Z.shortName(x.adm.name)}`] : []));
    }
    return out.join("\n");
  }
  // Усі дати одного вчителя (від дня from, якщо вони ще є)
  function textOne(S, name, from) {
    const r = totals(S).rows.find((x) => x.name === name), all = r ? r.list : [], left = all.filter((x) => !from || x.d >= from), L = left.length ? left : all;
    return `${Z.shortName(name)} — чергування, ${termText(S.T, S.term)}:\n` + L.map((x) => `${dm(x.d)}, ${DS[Z.weekday(x.d) - 1].toLowerCase()} — ${x.post.n.toLowerCase()}`).join("\n");
  }

  return { POSTS, DAYS, DS, MEMO, weeksOf, rowsOf, setup, compose, totals, problems, candidates, canSwap, can, whoOn, lessonsText, leaders, suggestAdm, autoClass, onDate, norm, docDuty, text, textOne, termText, weekText, byPost, flow };
});
