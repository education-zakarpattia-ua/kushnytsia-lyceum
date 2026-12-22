/* Лічильник відвідувань сайту ліцею (показує їх сторінка /admin/stats/).
   Без cookies і без даних про людину: на сервер ідуть лише події на кшталт «відкрили розклад 5-А», з телефона,
   прийшли з Facebook. IP-адреси, імена чи будь-які номери відвідувачів не зберігаються. «Уперше на
   сайті», «уперше сьогодні» і «уперше цього місяця» визначає сам браузер за датою останнього візиту, яка нікуди не
   передається.
   Не рахуються: адміністратори (де виконано вхід в адмін-панель), боти, ті, хто ввімкнув «Не відстежувати». */
(function () {
  "use strict";
  var API = window.__statApi || "https://lyceum-stats.ostolosh.workers.dev/e";
  var off = !window.__statApi && (navigator.webdriver || location.protocol !== "https:" || /\.github\.io$/.test(location.hostname));
  if (navigator.doNotTrack === "1" || navigator.globalPrivacyControl === true) off = true;
  try { if (localStorage.getItem("sveltia-cms.user")) off = true; } catch (e) {}

  var q = [], timer = 0;
  function flush() {
    clearTimeout(timer); timer = 0;
    if (!q.length) return;
    var body = JSON.stringify({ e: q.splice(0, 20) });
    try { if (navigator.sendBeacon && navigator.sendBeacon(API, body)) return; } catch (e) {}
    try { fetch(API, { method: "POST", body: body, keepalive: true, mode: "no-cors" }).catch(function () {}); } catch (e) {}
  }
  function stat(kind, value) {
    if (off) return;
    q.push([kind, String(value == null ? "" : value)]);
    if (!timer) timer = setTimeout(flush, 1200);
  }
  window.__stat = stat;
  if (off) return;

  // ---------- звідки прийшли
  function source() {
    var ua = navigator.userAgent || "", h = "";
    try { if (matchMedia("(display-mode: standalone)").matches || navigator.standalone || /[?&]source=app\b/.test(location.search)) return "app"; } catch (e) {}
    try { h = document.referrer ? new URL(document.referrer).hostname.replace(/^www\./, "") : ""; } catch (e) {}
    if (/FBAN|FBAV|FB_IAB/.test(ua) || /(^|\.)(facebook|fb)\.com$|(^|\.)fb\.me$/.test(h)) return "facebook";
    if (/Viber/i.test(ua) || /viber/.test(h)) return "viber";
    if (/Telegram/i.test(ua) || /(^|\.)(t\.me|telegram\.org)$/.test(h)) return "telegram";
    if (/Instagram/.test(ua) || /instagram/.test(h)) return "instagram";
    if (/(^|\.)google\.[a-z.]+$/.test(h)) return "google";
    if (/(^|\.)(bing\.com|duckduckgo\.com|yahoo\.com|ecosia\.org)$/.test(h)) return "search";
    if (!h || h === location.hostname) return "direct";
    return h.toLowerCase().slice(0, 60);
  }
  function device() {
    var w = Math.min(screen.width || 0, screen.height || 0), touch = navigator.maxTouchPoints > 0 && matchMedia("(pointer: coarse)").matches;
    return !touch ? "desktop" : w < 600 ? "phone" : "tablet";
  }

  // ---------- відвідування: нове, якщо минуло понад 30 хвилин без дій
  var KEY = "lyceum-visit", now = Date.now(), last = {};
  var today = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Kyiv" }).format(new Date());
  try { last = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) {}
  if (!last.t || now - last.t > 30 * 60 * 1000) {
    stat("visit"); stat("src", source()); stat("dev", device()); stat("lang", window.__lang === "en" ? "en" : "uk");
  }
  if (!last.d) stat("new"); // цей браузер на сайті вперше
  if (last.d !== today) stat("day");
  if (String(last.d || "").slice(0, 7) !== today.slice(0, 7)) stat("month");
  function touch() { try { localStorage.setItem(KEY, JSON.stringify({ t: Date.now(), d: today })); } catch (e) {} }
  touch();

  // ---------- що дивляться
  var prevHash = null, prevKey = null;
  function view() {
    var m = document.querySelector('meta[name="lyceum:news"]'), h = "";
    if (m) { if (prevKey) return; prevKey = "news-page"; stat("view", prevKey); stat("news", m.content); return; }
    if (/\/news\/(index\.html)?$/.test(location.pathname)) { if (!prevKey) stat("view", prevKey = "news-all"); return; }
    try { h = decodeURIComponent(location.hash.slice(1)); } catch (e) {}
    if (h === prevHash) return;
    prevHash = h;
    var c = /^rozklad-(\w{1,4})$/.exec(h), key;
    if (c) stat("cls", c[1]);
    key = !h || h === "top" || /^post-/.test(h) ? "home" : c || h === "schedule" ? "rozklad" : /^rozklad-vchytel-/.test(h) ? "rozklad-vchytel" : h;
    if (key === prevKey || !/^[a-z][a-z0-9-]{0,40}$/.test(key)) return;
    prevKey = key;
    stat("view", key);
    touch();
  }
  view();
  window.addEventListener("hashchange", view);
  // меню й вибір класу змінюють адресу через history.replaceState, а тоді події hashchange немає
  var replace = history.replaceState;
  history.replaceState = function () { var r = replace.apply(history, arguments); setTimeout(view, 0); return r; };

  // ---------- корисні дії: дзвінок, маршрут, календар, підписка, завантажені документи
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("a[href], button"); if (!b) return;
    if (b.id === "appBtn") return stat("act", "install");
    if (b.hasAttribute("data-copy")) return stat("act", "share");
    if (b.tagName !== "A") return;
    var u = b.getAttribute("href") || "", net = b.getAttribute("data-net");
    if (net) stat("act", net);
    else if (/^tel:/.test(u)) stat("act", "call");
    else if (/^mailto:/.test(u)) stat("act", "mail");
    else if (b.id === "mapRoute" || b.id === "mapOpen") stat("act", "map");
    else if (/calendar\.google\.com|^webcal:|\.ics(\?|$)/.test(u)) stat("act", "calendar");
    else if (b.closest(".share")) stat("act", "share");
    else {
      var f = u.split(/[?#]/)[0].split("/").pop(); try { f = decodeURIComponent(f); } catch (e2) {}
      if (/^[^/\n]{1,110}\.(pdf|docx?|pptx?|xlsx?|rar|zip|odt|rtf)$/i.test(f)) stat("doc", f.toLowerCase());
    }
  }, true);

  document.addEventListener("visibilitychange", function () { if (document.hidden) flush(); });
  window.addEventListener("pagehide", flush);
})();
