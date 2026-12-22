// Статистика сайту: лише для тих, хто увійшов в адмін-панель і може змінювати сайт (перевіряє Worker lyceum-stats
// через GitHub). Дані збирає stats.js на сайті; тут — лише показ. Назви новин, документів і класів — з даних сайту.
(function () {
  "use strict";
  const API = window.__statApi || "https://lyceum-stats.ostolosh.workers.dev/data";
  const USER_KEYS = ["sveltia-cms.user", "decap-cms-user", "netlify-cms-user"];
  const main = document.getElementById("main"), tip = document.getElementById("tip");
  const $ = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
  const S = (tag, at) => { const e = document.createElementNS("http://www.w3.org/2000/svg", tag); for (const k in at) e.setAttribute(k, at[k]); return e; };
  const num = (n) => Math.round(n).toLocaleString("uk-UA");
  const day = (iso, o) => new Date(iso + "T12:00:00Z").toLocaleDateString("uk-UA", { timeZone: "UTC", ...o });
  const short = (iso) => day(iso, { day: "numeric", month: "short" });
  const plus = (iso, n) => { const d = new Date(iso + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Kyiv" }).format(new Date());

  // ---------- вхід: той самий, що в адмін-панелі
  function token() {
    for (const k of USER_KEYS) { try { const v = JSON.parse(localStorage.getItem(k) || "null"); if (v && typeof v.token === "string" && v.token) return v.token; } catch (e) { /* пошкоджений запис */ } }
    return "";
  }
  function gate(state) {
    const v = {
      401: ["Статистика — для адміністраторів сайту", "Увійдіть в адмін-панель (той самий вхід через GitHub, що й для новин). Після входу ця сторінка відкриється сама.", "Увійти в адмін-панель"],
      403: ["Немає доступу", "Ваш обліковий запис GitHub не має права змінювати сайт ліцею, тому статистика для нього закрита. Попросіть адміністратора сайту додати вас до репозиторію.", "Адмін-панель"],
    }[state] || ["Не вдалося отримати статистику", "Сервіс статистики не відповідає або немає інтернету. Спробуйте ще раз за хвилину.", ""];
    main.textContent = "";
    const s = $("section", "gate"); s.setAttribute("aria-live", "polite"); s.append($("h2", "", v[0]), $("p", "", v[1]));
    const r = $("div", "row");
    if (v[2]) { const a = $("a", "btn primary", v[2]); a.href = "../"; a.target = "_blank"; a.rel = "noopener"; r.append(a); }
    const b = $("button", "btn", "Перевірити ще раз"); b.type = "button"; b.onclick = () => load(); r.append(b); s.append(r); main.append(s);
  }

  // ---------- назви
  const VIEW = { home: "Головна", "news-page": "Окремі сторінки новин", "news-all": "Архів усіх новин", news: "Новини", rozklad: "Розклад уроків", "rozklad-vchytel": "Розклад учителів", staff: "Вчителі", canteen: "Їдальня",
    navchannia: "Навчання", classes: "Наповнюваність класів", cabinets: "Кабінети", clubs: "Гуртки та секції", dosiahnennia: "Досягнення", achievements: "Досягнення учнів", honor: "Дошки пошани", vypusknyky: "Випускники", alumni: "Випускники",
    admission: "Вступ", docs: "Документи", contacts: "Контакти", about: "Про ліцей", events: "Найближчі події", gallery: "Фотогалерея", polls: "Опитування", links: "Корисні посилання" };
  const SRC = { direct: "Напряму: адреса, закладка, месенджер", facebook: "Facebook", google: "Google", search: "Інші пошуковики", telegram: "Telegram", viber: "Viber", instagram: "Instagram", app: "Додаток на телефоні" };
  const DEV = { phone: "Телефон", desktop: "Комп'ютер", tablet: "Планшет" };
  const ACT = { call: "Натиснули на телефон ліцею", mail: "Написали на пошту", map: "Відкрили карту чи маршрут", calendar: "Додали розклад у календар", facebook: "Перейшли у Facebook", telegram: "Перейшли в Telegram", viber: "Перейшли у Viber", share: "Поділилися новиною", install: "Встановили додаток", alumni: "Відкрили картку випуску" };
  const names = { news: {}, doc: {}, cls: {}, page: {} };
  async function loadNames() {
    const get = (f) => fetch("../../" + f).then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
    const [p, m, a, d, s, g] = await Promise.all(["posts.json", "posts-manual.json", "news-archive.json", "docs.json", "schedule.json", "pages.json"].map(get));
    const cut = (t) => { t = String(t || "").trim().split(/\n/)[0]; return t.length > 110 ? t.slice(0, 110).replace(/\s+\S*$/, "") + "…" : t; };
    (p.posts || []).forEach((x) => { names.news[String(x.id).split("_").pop()] = cut(x.text); });
    (m.posts || []).forEach((x) => { names.news[x.id] = cut(x.title); });
    (a.posts || []).forEach((x) => { names.news[x.id] = cut(x.title); });
    (d.groups || []).forEach((x) => (x.links || []).forEach((l) => { let f = String(l.url || "").split(/[?#]/)[0].split("/").pop(); try { f = decodeURIComponent(f); } catch (e) { /* лишаємо як є */ } if (f) names.doc[f.toLowerCase()] = l.title; }));
    (s.classes || []).forEach((x) => { names.cls[x.id] = x.name; });
    (g.items || []).forEach((x) => { names.page["page-" + x.id] = x.title; });
  }

  // ---------- підказка
  function showTip(x, y, head, rows) {
    tip.textContent = ""; tip.append($("small", "", head));
    rows.forEach(([v, label, color]) => { const d = $("div"); if (color) { const i = $("i"); i.style.background = color; d.append(i); } d.append($("b", "", v), document.createTextNode(label)); tip.append(d); });
    tip.hidden = false;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, x - w / 2)) + "px"; tip.style.top = (y - h - 14 < 8 ? y + 18 : y - h - 14) + "px";
  }
  const hideTip = () => { tip.hidden = true; };

  const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
  function ticks(max) { // зручні поділки осі
    const raw = Math.max(max, 4) / 4, p = Math.pow(10, Math.floor(Math.log10(raw))), step = Math.max(1, [1, 2, 2.5, 5, 10].map((m) => m * p).find((m) => m >= raw && m % 1 === 0) || Math.ceil(raw));
    const out = []; for (let v = 0; v < max + step; v += step) out.push(v); return out;
  }
  const watch = (box, draw) => { let w = 0; const ro = new ResizeObserver(() => { const n = Math.round(box.clientWidth); if (n && n !== w) { w = n; draw(n); } }); ro.observe(box); };
  function table(head, rows) {
    const d = $("details"), w = $("div", "tw"), t = $("table"), h = $("tr"); d.append($("summary", "", "Таблиця"), w); w.append(t);
    head.forEach((x) => h.append($("th", "", x))); t.append(h);
    rows.forEach((r) => { const tr = $("tr"); r.forEach((x) => tr.append($("td", "", x))); t.append(tr); });
    return d;
  }

  // ---------- лінії: відвідування й різні пристрої
  function lines(box, pts, series) {
    const plot = $("div", "plot"); box.append(plot);
    watch(plot, (W) => {
      plot.textContent = "";
      const H = W < 520 ? 210 : 260, L = 38, R = 12, T = 12, B = 28, yt = ticks(Math.max(...pts.flatMap((p) => p.v))), top = yt.at(-1);
      const X = (i) => (pts.length === 1 ? (L + W - R) / 2 : L + (i * (W - L - R)) / (pts.length - 1)), Y = (v) => H - B - (v / top) * (H - T - B);
      const svg = S("svg", { viewBox: `0 0 ${W} ${H}`, height: H, role: "img", tabindex: 0, "aria-label": "Графік відвідувань; ті самі числа — у таблиці під ним. Стрілки ліворуч і праворуч показують окремі дні." });
      yt.forEach((v) => { svg.append(S("line", { class: "g", x1: L, x2: W - R, y1: Y(v), y2: Y(v) })); const t = S("text", { x: L - 8, y: Y(v) + 4, "text-anchor": "end" }); t.textContent = num(v); svg.append(t); });
      const every = Math.max(1, Math.ceil(pts.length / Math.max(2, Math.floor((W - L - R) / 84))));
      pts.forEach((p, i) => { if (i % every || (i > pts.length - 1 - every / 2 && i !== pts.length - 1)) return; const t = S("text", { x: X(i), y: H - 8, "text-anchor": i === 0 && pts.length > 1 ? "start" : i === pts.length - 1 && pts.length > 1 ? "end" : "middle" }); t.textContent = p.short; svg.append(t); });
      const path = (k) => pts.map((p, i) => (i ? "L" : "M") + X(i).toFixed(1) + " " + Y(p.v[k]).toFixed(1)).join("");
      if (pts.length > 1) svg.append(S("path", { d: path(0) + `L${X(pts.length - 1)} ${Y(0)}L${X(0)} ${Y(0)}Z`, style: "fill:var(--s1)", opacity: .1 }));
      series.forEach((s, k) => svg.append(pts.length > 1 ? S("path", { d: path(k), style: `fill:none;stroke:var(${s.color})`, "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }) : S("circle", { cx: X(0), cy: Y(pts[0].v[k]), r: 5, style: `fill:var(${s.color})` })));
      const cross = S("g", { visibility: "hidden" }), ln = S("line", { class: "cross", y1: T, y2: H - B }); cross.append(ln);
      const dots = series.map((s) => { const c = S("circle", { r: 5, style: `fill:var(${s.color});stroke:var(--surface)`, "stroke-width": 2 }); cross.append(c); return c; }); svg.append(cross);
      let at = -1;
      const pick = (i) => {
        at = i; const p = pts[i], r = svg.getBoundingClientRect(), k = r.width / W;
        cross.setAttribute("visibility", "visible"); ln.setAttribute("x1", X(i)); ln.setAttribute("x2", X(i)); dots.forEach((c, j) => { c.setAttribute("cx", X(i)); c.setAttribute("cy", Y(p.v[j])); });
        showTip(r.left + X(i) * k, r.top + Y(Math.max(...p.v)) * k, p.long, series.map((s, j) => [num(p.v[j]), s.name, css(s.color)]));
      };
      const out = () => { at = -1; cross.setAttribute("visibility", "hidden"); hideTip(); };
      svg.addEventListener("pointermove", (e) => { const r = svg.getBoundingClientRect(), x = ((e.clientX - r.left) * W) / r.width; pick(Math.max(0, Math.min(pts.length - 1, Math.round(((x - L) / (W - L - R)) * (pts.length - 1)) || 0))); });
      svg.addEventListener("pointerleave", out); svg.addEventListener("blur", out);
      svg.addEventListener("keydown", (e) => { const s = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (!s) return; e.preventDefault(); pick(Math.max(0, Math.min(pts.length - 1, at < 0 ? pts.length - 1 : at + s))); });
      plot.append(svg);
    });
  }

  // ---------- стовпчики за годинами
  function hours(box, list) {
    const plot = $("div", "plot"); box.append(plot);
    watch(plot, (W) => {
      plot.textContent = "";
      const H = 210, L = 34, T = 22, B = 26, yt = ticks(Math.max(...list)), top = yt.at(-1), bw = (W - L) / 24, max = Math.max(...list), Y = (v) => H - B - (v / top) * (H - T - B);
      const svg = S("svg", { viewBox: `0 0 ${W} ${H}`, height: H, role: "group", "aria-label": "Відвідування за годинами доби" });
      yt.forEach((v) => { svg.append(S("line", { class: "g", x1: L, x2: W, y1: Y(v), y2: Y(v) })); const t = S("text", { x: L - 8, y: Y(v) + 4, "text-anchor": "end" }); t.textContent = num(v); svg.append(t); });
      list.forEach((v, h) => {
        const x = L + h * bw, w = Math.min(24, bw - 2), y = Y(v), hh = H - B - y, r = Math.min(4, hh, w / 2), cx = x + (bw - w) / 2;
        const hit = S("rect", { class: "colhit", x, y: T - 10, width: bw, height: H - B - T + 10, tabindex: 0, role: "img", "aria-label": `${h}:00–${h + 1}:00 — ${num(v)}` });
        const show = () => { const b = svg.getBoundingClientRect(), k = b.width / W; showTip(b.left + (x + bw / 2) * k, b.top + y * k, `${h}:00–${h + 1}:00`, [[num(v), "відвідувань"]]); };
        hit.addEventListener("pointerenter", show); hit.addEventListener("focus", show); hit.addEventListener("pointerleave", hideTip); hit.addEventListener("blur", hideTip); svg.append(hit);
        svg.append(S("path", { class: "col", "pointer-events": "none", d: hh > 0 ? `M${cx} ${H - B}V${y + r}Q${cx} ${y} ${cx + r} ${y}H${cx + w - r}Q${cx + w} ${y} ${cx + w} ${y + r}V${H - B}Z` : "" }));
        if (v === max && max && list.indexOf(max) === h) { const t = S("text", { class: "cap", x: x + bw / 2, y: y - 6, "text-anchor": "middle" }); t.textContent = num(v); svg.append(t); }
        if (h % (W < 460 ? 6 : 3) === 0) { const t = S("text", { x: x + bw / 2, y: H - 7, "text-anchor": "middle" }); t.textContent = h + ":00"; svg.append(t); }
      });
      plot.append(svg);
    });
    box.append(table(["Година", "Відвідувань"], list.map((v, h) => [`${h}:00–${h + 1}:00`, num(v)]).filter((r, h) => list[h])));
  }

  // ---------- рейтинг: смужки з числом
  function rank(box, rows, empty, link) {
    if (!rows.length) { box.append($("p", "none", empty)); return; }
    const ul = $("ul", "rank"), max = rows[0][1], sum = rows.reduce((a, r) => a + r[1], 0); box.append(ul);
    const add = (r) => {
      const li = $("li"), nm = $("span", "nm"), u = link && link(r[2]);
      if (u) { const a = $("a", "", r[0]); a.href = u; a.target = "_blank"; a.rel = "noopener"; nm.append(a); } else nm.textContent = r[0];
      const tr = $("span", "tr"), i = $("i"); i.style.width = (r[1] / max) * 100 + "%"; tr.append(i); li.append(nm, $("span", "vl", num(r[1])), tr); li.title = Math.round((r[1] / sum) * 100) + "% від усіх"; ul.append(li);
    };
    rows.slice(0, 7).forEach(add);
    if (rows.length > 7) { const b = $("button", "more", `Показати всі (${rows.length})`); b.type = "button"; b.onclick = () => { rows.slice(7).forEach(add); b.remove(); }; box.append(b); }
  }
  const card = (title, sub, fill) => { const c = $("section", "card"); c.append($("h2", "", title), $("p", "sub", sub)); fill(c); return c; };

  // ---------- сторінка
  const PERIODS = [[1, "Сьогодні"], [7, "7 днів"], [30, "30 днів"], [90, "90 днів"], [365, "Рік"], [0, "Весь час"]];
  let period = 30, seq = 0; // 0 — весь час
  try { const v = localStorage.getItem("lyceum-stats-period"); if (v !== null && PERIODS.some((x) => x[0] === +v)) period = +v; } catch (e) { /* приватний режим */ }

  function draw(d) {
    const board = document.getElementById("board"); board.textContent = ""; board.className = "";
    const first = d.since && d.since > d.from ? d.since : d.from, list = []; // дні до початку збору не показуємо як нулі
    for (let x = first; x <= d.to; x = plus(x, 1)) list.push({ d: x, visit: 0, day: 0, view: 0, ...(d.days[x] || {}) });
    const tot = (k) => list.reduce((a, x) => a + x[k], 0), V = tot("visit"), U = tot("day"), P = tot("view"), n = Math.max(1, list.length);
    if (!V && !P) { const c = $("section", "card"); c.append($("h2", "", "Даних за цей період ще немає"), $("p", "", d.since ? "Спробуйте довший період." : "Лічильник щойно увімкнено. Перші числа з'являться, коли хтось відкриє сайт. Ваші власні відвідування з цього браузера не рахуються, бо тут виконано вхід в адмін-панель.")); board.append(c); return; }

    // порівнюємо лише завершені дні: сьогодні ще триває, тож ні його, ні такий самий день минулого періоду не враховуємо
    const cmp = period && d.since && d.since <= plus(d.from, -period), done = (k) => list.reduce((a, x) => a + (x.d === d.today ? 0 : x[k]), 0);
    const delta = (k) => {
      const s = $("small"), was = d.prev[k];
      if (period === 1) { s.textContent = was ? `учора за весь день — ${num(was)}` : "учорашніх даних ще немає"; return s; }
      if (!cmp || !was) { // порівняти ще ні з чим — показуємо середнє чи рекорд
        const top = list.reduce((a, x) => (x[k] > a[k] ? x : a), list[0]);
        s.textContent = list.length < 2 ? "перший день збору даних" : k === "day" && period ? `найбільше за день — ${num(top[k])}, ${day(top.d, { day: "numeric", month: "long" })}` : `у середньому ${num(tot(k) / n)} на день`; return s;
      }
      const p = Math.round((done(k) / was - 1) * 100), b = $("b", p > 0 ? "up" : p < 0 ? "down" : "", p ? (p > 0 ? "▲ +" : "▼ −") + Math.abs(p) + "%" : "без змін");
      s.append(b, document.createTextNode(` проти попередніх ${period} днів`)); s.title = "Без сьогоднішнього дня, бо він ще не завершився"; return s;
    };
    const kpis = $("div", "kpis"), kpi = (label, value, foot) => { const c = $("div", "card kpi"); c.append($("span", "", label), $("b", "", value), foot); kpis.append(c); };
    kpi("Відвідувань", num(V), delta("visit"));
    const fresh = (d.by.new || []).reduce((a, x) => a + x[1], 0); // пристрої, що зайшли вперше, — за весь час це і є їхня загальна кількість
    if (period) kpi(period === 1 ? "Різних пристроїв" : "Різних пристроїв на день", num(U / n), delta("day")); else kpi("Різних пристроїв", num(fresh), delta("day"));
    kpi("Переглядів розділів", num(P), delta("view"));
    kpi("Розділів за одне відвідування", V ? (P / V).toLocaleString("uk-UA", { maximumFractionDigits: 1 }) : "—", $("small", "", `за ${n} ${n % 10 === 1 && n % 100 !== 11 ? "день" : "дн."} збору даних`));
    board.append(kpis);

    if (period !== 1 && list.length > 1) {
      let pts = list.map((x) => ({ v: [x.visit, x.day], short: short(x.d), long: day(x.d, { weekday: "long", day: "numeric", month: "long" }) + (x.d === d.today ? " (ще триває)" : "") }));
      const weekly = list.length > 120;
      if (weekly) { // тижні рахуємо від сьогодні назад, тож кожен повний; кілька зайвих днів на початку не показуємо
        pts = [];
        for (let i = list.length; i >= 7; i -= 7) { const p = list.slice(i - 7, i), sum = (k) => p.reduce((a, x) => a + x[k], 0); pts.unshift({ v: [sum("visit"), sum("day")], short: short(p[0].d), long: `${day(p[0].d, { day: "numeric", month: "long" })} – ${day(p[6].d, { day: "numeric", month: "long" })}` }); }
      }
      const ser = [{ name: "відвідувань", color: "--s1" }, { name: "різних пристроїв", color: "--s2" }];
      board.append(card(weekly ? "Відвідування за тижнями" : "Відвідування за днями", "Відвідування — окремий захід на сайт; один пристрій за день може зайти кілька разів.", (c) => {
        const l = $("div", "legend"); ser.forEach((s) => { const x = $("span"), i = $("i"); i.style.background = `var(${s.color})`; x.append(i, document.createTextNode(s.name[0].toUpperCase() + s.name.slice(1))); l.append(x); }); c.append(l);
        lines(c, pts, ser); c.append(table([weekly ? "Тиждень" : "День", "Відвідувань", "Різних пристроїв"], pts.map((p) => [p.long, num(p.v[0]), num(p.v[1])]).reverse()));
      }));
    }
    const months = Object.entries(d.months || {}).sort((a, b) => (a[0] < b[0] ? 1 : -1)); // лише для «Весь час»
    if (months.length) board.append(card("За місяцями", "Зручно для річного звіту. Різні пристрої тут рахуються раз на місяць.", (c) => {
      const name = (m) => { const t = new Date(m + "-15T12:00:00Z").toLocaleDateString("uk-UA", { timeZone: "UTC", month: "long", year: "numeric" }).replace(/\s*р\.$/, ""); return t[0].toUpperCase() + t.slice(1) + (d.today.startsWith(m) ? " (ще триває)" : ""); };
      const t = table(["Місяць", "Відвідувань", "Різних пристроїв", "Переглядів розділів"], months.map(([m, x]) => [name(m), num(x.visit || 0), num(x.month || 0), num(x.view || 0)]));
      c.append(t.querySelector(".tw"));
    }));
    const by = (k, map) => (d.by[k] || []).map(([v, c]) => [(map && (map[v] || (v in map ? "" : null))) || v, c, v]);
    const views = by("view", { ...names.page, ...VIEW }), g = $("div", "grid"), left = $("div", "colm"), right = $("div", "colm");
    left.append(
      card("Що дивляться", "Скільки разів відкрили кожен розділ.", (c) => rank(c, views, "Ще немає переглядів.")),
      card("Звідки приходять", "За кожне нове відвідування.", (c) => rank(c, by("src", SRC), "Ще немає даних.")),
      card("З чого дивляться", "Пристрої, з яких заходять.", (c) => rank(c, by("dev", DEV), "Ще немає даних.")),
      card("Які документи відкривають", "Натискання на файли на сайті.", (c) => rank(c, by("doc", names.doc), "Документів ще не відкривали.")),
    );
    right.append(
      card("Найпопулярніші новини", "Скільки разів відкрили новину на сайті чи за посиланням.", (c) => rank(c, by("news", names.news), "Новин ще не відкривали.", (k) => "../../news/" + encodeURIComponent(k) + "/")),
      card("О котрій годині заходять", "За київським часом, сума за весь період.", (c) => { const h = Array(24).fill(0); (d.by.hour || []).forEach(([v, k]) => { h[+v] = k; }); hours(c, h); }),
      card("Розклад яких класів дивляться", "Скільки разів відкрили розклад класу.", (c) => rank(c, by("cls", names.cls), "Розклад класів ще не відкривали.", (k) => "../../#rozklad-" + k)),
      card("Корисні дії", "Дзвінки, маршрути, підписки, поширення.", (c) => rank(c, by("act", ACT), "Таких дій ще не було.")),
    );
    g.append(left, right); board.append(g);
    board.append($("p", "note", `Дані збираються з ${day(d.since, { day: "numeric", month: "long", year: "numeric" })}` + (period && fresh ? ` За цей період уперше зайшли з ${num(fresh)} нових пристроїв.` : "") + (period ? "" : " Пристрій вважається новим, якщо його браузер не пам'ятає попередніх відвідувань, тому загальна кількість приблизна.") +
      " Сайт не використовує cookies для статистики й не зберігає IP-адрес чи будь-яких даних про людину — лише загальні суми за день. Боти та адміністратори (браузери, де виконано вхід в адмін-панель) не рахуються."));
  }

  async function load() {
    const t = token(); if (!t) return gate(401);
    const my = ++seq;
    if (!document.getElementById("board")) {
      main.textContent = ""; const f = $("div", "filters"); f.setAttribute("role", "group"); f.setAttribute("aria-label", "Період");
      PERIODS.forEach(([n, label]) => { const b = $("button", "", label); b.type = "button"; b.dataset.n = n; b.onclick = () => { period = n; try { localStorage.setItem("lyceum-stats-period", n); } catch (e) { /* приватний режим */ } load(); }; f.append(b); });
      f.append($("span", "", "")); const b = $("div"); b.id = "board"; b.append($("p", "loading", "Завантаження…")); main.append(f, b);
    }
    const to = today(), from = period ? plus(to, 1 - period) : "all", board = document.getElementById("board"); board.classList.add("busy"); hideTip();
    main.querySelectorAll(".filters button").forEach((b) => b.setAttribute("aria-pressed", String(+b.dataset.n === period)));
    const dates = (a) => { const o = { day: "numeric", month: "long", ...(a.slice(0, 4) !== to.slice(0, 4) ? { year: "numeric" } : {}) }; main.querySelector(".filters span").textContent = a === to ? day(to, o) : `${day(a, o)} – ${day(to, o)}`; };
    if (period) dates(from);
    let r;
    try { r = await fetch(`${API}?from=${from}&to=${to}`, { headers: { Authorization: "Bearer " + t }, cache: "no-store" }); } catch (e) { return my === seq && gate(0); }
    if (my !== seq) return;
    if (!r.ok) return gate(r.status);
    const d = await r.json(); if (my !== seq) return;
    if (!period) dates(d.from);
    draw(d);
  }
  // вхід в адмін-панель в іншій вкладці — відкриваємо без перезавантаження
  addEventListener("storage", (e) => { if (!e.key || USER_KEYS.includes(e.key)) load(); });
  addEventListener("scroll", hideTip, { passive: true });
  loadNames().finally(load);
})();
