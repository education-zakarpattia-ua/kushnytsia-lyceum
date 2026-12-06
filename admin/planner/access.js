// Доступ до планувальника: лише для тих, хто увійшов в адмін-панель сайту (вхід через GitHub)
// і має право змінювати репозиторій сайту. Решта бачить лише запрошення увійти.
// Сам планувальник даних не містить: він бере відкриті дані сайту, а проєкти розкладу
// (з навантаженням вчителів) зберігаються тільки в браузері того, хто їх складає.
(function () {
  "use strict";
  const FALLBACK_REPO = "education-zakarpattia-ua/kushnytsia-lyceum";
  // де адмін-панель (Sveltia CMS, сумісна з Decap CMS) зберігає вхід
  const USER_KEYS = ["sveltia-cms.user", "decap-cms-user", "netlify-cms-user"];
  const SCRIPTS = ["model.js", "solver.js", "app.js"];
  const main = document.getElementById("main");
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  function account() {
    for (const k of USER_KEYS) {
      try {
        const v = JSON.parse(localStorage.getItem(k) || "null");
        if (v && typeof v.token === "string" && v.token && (!v.backendName || v.backendName === "github")) return v;
      } catch (e) { /* пошкоджений запис — пропускаємо */ }
    }
    return null;
  }

  // назва репозиторію — з налаштувань адмін-панелі, щоб не дублювати її тут
  async function repoName() {
    try {
      const r = await fetch("../config.yml", { cache: "no-store" });
      if (r.ok) {
        const m = /^\s*repo:\s*["']?([\w.-]+\/[\w.-]+)/m.exec(await r.text());
        if (m) return m[1];
      }
    } catch (e) { /* немає зв'язку — беремо типову назву */ }
    return FALLBACK_REPO;
  }

  async function check() {
    const acc = account();
    if (!acc) return { state: "signin" };
    const repo = await repoName();
    let r;
    try {
      r = await fetch("https://api.github.com/repos/" + repo, {
        headers: { Accept: "application/vnd.github+json", Authorization: "Bearer " + acc.token },
        cache: "no-store",
      });
    } catch (e) { return { state: "network" }; }
    if (r.status === 401) return { state: "expired", login: acc.login };
    if (r.status === 404) return { state: "noperm", login: acc.login };
    if (!r.ok) return { state: "network" };
    const p = (await r.json()).permissions || {};
    return p.push || p.maintain || p.admin ? { state: "ok", login: acc.login } : { state: "noperm", login: acc.login };
  }

  function show(res) {
    const who = res.login ? ` <b>@${esc(res.login)}</b>` : "";
    const admin = (cls, text) => `<a class="btn ${cls}" href="../" target="_blank" rel="noopener">${text}</a>`;
    const retry = (cls, text) => `<button class="btn ${cls}" type="button" data-gate="retry">${text}</button>`;
    const v = {
      checking: ["Перевірка доступу…", "", ""],
      signin: ["Планувальник розкладу — для адміністраторів сайту",
        "Увійдіть в адмін-панель сайту (той самий вхід через GitHub, що й для новин і розкладу). Щойно вхід виконано, ця сторінка відкриється сама.",
        admin("primary", "Увійти в адмін-панель") + retry("", "Я вже увійшов(-ла)")],
      expired: ["Вхід застарів",
        "Увійдіть в адмін-панель ще раз — після цього ця сторінка відкриється сама.",
        admin("primary", "Увійти в адмін-панель") + retry("", "Перевірити ще раз")],
      noperm: ["Немає доступу",
        `Обліковий запис GitHub${who} не має права змінювати сайт ліцею, тому планувальник для нього закритий. Попросіть адміністратора сайту додати вас до репозиторію або увійдіть іншим обліковим записом.`,
        admin("", "Адмін-панель") + retry("primary", "Перевірити ще раз")],
      network: ["Не вдалося перевірити доступ",
        "GitHub не відповідає або немає інтернету. Спробуйте ще раз за хвилину.",
        retry("primary", "Спробувати ще раз")],
    }[res.state];
    main.innerHTML = `<section class="panel gate" aria-live="polite"><h2>${v[0]}</h2>${v[1] ? `<p class="help">${v[1]}</p>` : ""}${v[2] ? `<div class="row">${v[2]}</div>` : ""}</section>`;
  }

  function load(i) {
    if (i >= SCRIPTS.length) return;
    const s = document.createElement("script");
    s.src = SCRIPTS[i];
    s.onload = () => load(i + 1);
    s.onerror = () => { main.innerHTML = `<p class="loading">Не вдалося завантажити ${esc(SCRIPTS[i])}. Оновіть сторінку.</p>`; };
    document.body.appendChild(s);
  }

  let busy = false, again = false, opened = false;
  async function run() {
    if (opened) return;
    if (busy) { again = true; return; }
    busy = true;
    show({ state: "checking" });
    let res;
    try { res = await check(); } catch (e) { res = { state: "network" }; }
    busy = false;
    if (res.state === "ok") {
      opened = true;
      window.removeEventListener("storage", onStorage);
      document.querySelector(".top .actions").hidden = false; // вкладки й назву проєкту показує app.js
      load(0);
      return;
    }
    show(res);
    if (again) { again = false; run(); }
  }
  // вхід в адмін-панель в іншій вкладці — перевіряємо знову без перезавантаження
  function onStorage(e) { if (!e.key || USER_KEYS.includes(e.key)) run(); }
  window.addEventListener("storage", onStorage);
  main.addEventListener("click", (e) => { if (e.target.closest("[data-gate='retry']")) run(); });
  run();
})();
