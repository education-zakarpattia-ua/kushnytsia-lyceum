// Спільне меню всіх сторінок адмін-панелі: звідси видно планувальник розкладу, роботу завуча, накази, довідки й листи секретаря, список «Що оновити» і статистику.
// В адмін-панелі відкритий запис перекриває меню, тож незбережене так не загубити.
// Підключається одразу після <body>: <script src="../menu.js" data-here="planner"></script> (і menu.css у <head>).
(function () {
  "use strict";
  const me = document.currentScript, here = me.dataset.here || "";
  const admin = new URL(".", me.src).href; // …/admin/
  const ITEMS = [
    { id: "admin", path: "", name: "Адмін-панель", short: "Панель", hint: "Новини, вчителі, документи та решта вмісту сайту", icon: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13 7 4 4"/>' },
    { id: "planner", path: "planner/", name: "Розклад", hint: "Скласти розклад уроків, зберегти, опублікувати на сайті й роздрукувати", icon: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9.3 10v10M14.7 10v10M4 15h16"/>' },
    { id: "zaminy", path: "zaminy/", name: "Завуч", hint: "Заміни вчителів, чергування, контрольні роботи, повідомлення колегам, виконання програм, табель", icon: '<path d="M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4"/>' },
    { id: "sekretar", path: "sekretar/", name: "Секретар", hint: "Накази, довідки, листи: скласти, записати в журнал, надрукувати", icon: '<path d="M6 3h8l4 4v14H6zM14 3v4h4M9 12h6M9 16h3"/>' },
    { id: "onovyty", path: "onovyty/", name: "Що оновити", short: "Оновити", hint: "Які документи й розділи сайту застаріли або порожні", icon: '<path d="M6 3h8l4 4v14H6zM14 3v4h4M12 11v4M12 18v.01"/>' },
    { id: "stats", path: "stats/", name: "Статистика", hint: "Скільки людей заходить на сайт і що дивляться", icon: '<path d="M4 20h16M7 20v-7M12 20V5M17 20v-10"/>' },
  ];
  const svg = (d) => '<svg viewBox="0 0 24 24" aria-hidden="true">' + d + "</svg>";
  const nav = document.createElement("nav");
  nav.className = "adm";
  nav.setAttribute("aria-label", "Керування сайтом ліцею");
  nav.innerHTML = '<a class="brand" href="' + admin + '../" title="Відкрити сайт ліцею" target="_blank" rel="noopener"><img src="' + admin + '../brand/logo-96.png" alt="" width="30" height="30"><span>Кушницький ліцей</span></a>'
    + ITEMS.map((x) => '<a class="adm-i" href="' + admin + x.path + '" title="' + x.hint + '" data-id="' + x.id + '"' + (x.id === here ? ' aria-current="page"' : "") + ">" + svg(x.icon) + '<span class="adm-t">' + x.name + '</span><span class="adm-s">' + (x.short || x.name) + "</span></a>").join(""); // adm-s — коротка назва для телефона
  // Sveltia відкриває посилання на інші сторінки в новій вкладці (ставить їм target на mousedown у <body>); меню — завжди в цій самій
  nav.addEventListener("mousedown", (e) => e.stopPropagation());
  me.after(nav);
  // на вузькому екрані меню може не вміститися: тоді воно гортається вбік, а відкрита сторінка — посередині
  const cur = nav.querySelector('[aria-current="page"]');
  if (cur && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = cur.offsetLeft - (nav.clientWidth - cur.offsetWidth) / 2;

  // Число біля «Що оновити» — скільки на сайті потрібно оновити. Рахуємо не частіше ніж раз на добу, з відкритих файлів сайту
  // за правилами onovyty/onovyty.js; сама сторінка «Що оновити» передає сюди свіже число (AdmBadge)
  const KEY = "kushnytsia-onovyty", DAY = 864e5;
  function paint(n) {
    const a = nav.querySelector('[data-id="onovyty"]');
    let b = a.querySelector(".adm-n");
    if (!n) { if (b) b.remove(); return; }
    if (!b) { b = document.createElement("b"); b.className = "adm-n"; a.append(b); }
    b.textContent = n;
  }
  window.AdmBadge = function (n) {
    paint(n);
    try { localStorage.setItem(KEY, JSON.stringify({ n: n, at: Date.now() })); } catch (e) { /* сховище недоступне: порахуємо наступного разу */ }
  };
  async function count() {
    await new Promise((ok, bad) => { const s = document.createElement("script"); s.src = admin + "onovyty/onovyty.js?v=1"; s.onload = ok; s.onerror = bad; document.head.append(s); });
    const O = window.Onovyty, day = O.todayKyiv(), D = {};
    const get = (f) => fetch(admin + "../" + f, { cache: "no-cache" }).then((r) => { if (r.ok) return r.json(); if (r.status === 404) return null; throw r.status; });
    const all = await Promise.all(O.FILES.concat(O.STATE).map(get));
    O.FILES.forEach((f, i) => { D[f.replace(/\.json$/, "")] = all[i]; });
    window.AdmBadge(O.count(O.split(O.check(D, { today: day }), all[O.FILES.length], day).shown));
  }
  let last = null;
  try { last = JSON.parse(localStorage.getItem(KEY)); } catch (e) { /* пошкоджений запис */ }
  if (last) paint(last.n);
  if (here !== "onovyty" && !(last && Date.now() - last.at < DAY)) setTimeout(() => count().catch(() => {}), 2500); // без зв'язку число просто не з'явиться
})();
