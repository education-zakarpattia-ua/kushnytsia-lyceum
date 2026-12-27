// Спільне меню всіх сторінок адмін-панелі: звідси видно планувальник розкладу, журнал замін і статистику.
// В адмін-панелі відкритий запис перекриває меню, тож незбережене так не загубити.
// Підключається одразу після <body>: <script src="../menu.js" data-here="planner"></script> (і menu.css у <head>).
(function () {
  "use strict";
  const me = document.currentScript, here = me.dataset.here || "";
  const admin = new URL(".", me.src).href; // …/admin/
  const ITEMS = [
    { id: "admin", path: "", name: "Адмін-панель", hint: "Новини, вчителі, документи та решта вмісту сайту", icon: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13 7 4 4"/>' },
    { id: "planner", path: "planner/", name: "Планувальник", full: " розкладу", hint: "Скласти розклад уроків, зберегти, опублікувати на сайті й роздрукувати", icon: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9.3 10v10M14.7 10v10M4 15h16"/>' },
    { id: "zaminy", path: "zaminy/", name: "Журнал замін", hint: "Хто замінить відсутнього вчителя, облік годин, виконання програм, табель", icon: '<path d="M4 8h14M14 4l4 4-4 4M20 16H6M10 12l-4 4 4 4"/>' },
    { id: "stats", path: "stats/", name: "Статистика", hint: "Скільки людей заходить на сайт і що дивляться", icon: '<path d="M4 20h16M7 20v-7M12 20V5M17 20v-10"/>' },
  ];
  const svg = (d) => '<svg viewBox="0 0 24 24" aria-hidden="true">' + d + "</svg>";
  const nav = document.createElement("nav");
  nav.className = "adm";
  nav.setAttribute("aria-label", "Керування сайтом ліцею");
  nav.innerHTML = '<a class="brand" href="' + admin + '../" title="Відкрити сайт ліцею" target="_blank" rel="noopener"><img src="' + admin + '../brand/logo-96.png" alt="" width="30" height="30"><span>Кушницький ліцей</span></a>'
    + ITEMS.map((x) => '<a class="adm-i" href="' + admin + x.path + '" title="' + x.hint + '"' + (x.id === here ? ' aria-current="page"' : "") + ">" + svg(x.icon) + "<span>" + x.name + (x.full ? '<span class="adm-full">' + x.full + "</span>" : "") + "</span></a>").join("");
  // Sveltia відкриває посилання на інші сторінки в новій вкладці (ставить їм target на mousedown у <body>); меню — завжди в цій самій
  nav.addEventListener("mousedown", (e) => e.stopPropagation());
  me.after(nav);
})();
