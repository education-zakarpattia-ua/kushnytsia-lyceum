// Створює scripts/news-pages.mjs. Тема (світла/темна, кольори) — як на головній сторінці; кнопка «Копіювати посилання».
(function () {
  var d = document.documentElement, th = null, pal = "obriy";
  try { th = localStorage.getItem("lyceum-theme"); pal = localStorage.getItem("lyceum-palette") || pal; } catch (e) {}
  if (th === "light" || th === "dark") d.setAttribute("data-theme", th);
  if (pal !== "forest") d.setAttribute("data-palette", pal);
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-copy]"); if (!b) return;
    var link = b.getAttribute("data-copy"), old = b.textContent;
    var done = function () { b.textContent = "Посилання скопійовано ✓"; setTimeout(function () { b.textContent = old; }, 2500); };
    try { navigator.clipboard.writeText(link).then(done, function () { window.prompt("Скопіюйте посилання:", link); }); } catch (err) { window.prompt("Скопіюйте посилання:", link); }
  });
})();
