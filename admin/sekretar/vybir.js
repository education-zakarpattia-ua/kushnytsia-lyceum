/*
 * Поле «впиши або вибери» сторінки «Секретар»: писати можна що завгодно, а стрілка праворуч показує список — працівників, посади, учнів, те, що вже писали раніше.
 * Список відкривають стрілка, клік у порожньому полі й клавіша ↓. Поки пишуть, у ньому лишається те, що підходить, а якщо нічого — схожі назви: так видно помилку.
 * ↑ ↓ — рухатися, Enter — узяти підсвічене, Esc — сховати. Що саме пропонувати, вирішує сторінка (spysky.js), вибране приходить у поле подією input, ніби його вписали.
 *
 * SekretarVybir.create({ groups(поле) → список, near(назви, текст) → схожі }) → { box(поле), attrs(що, як), close }
 *   attrs(pick, { of, multi, free }) — атрибути поля: pick — який список, of — уточнення; multi — у полі кілька імен: "," через кому, "line" — кожне з нового рядка;
 *   free — вільний текст: Enter не бере першого, що підійшло, поки його не вибрали стрілками; area — поле на кілька рядків (textarea)
 */
(function () {
  "use strict";
  const M = window.Sekretar, plain = (s) => M.plain(s).trim();
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const MAX = 300;                                                // більше рядків не показуємо: допишіть, щоб знайти
  function create(A) {
    const box = document.createElement("div");
    box.className = "pkl"; box.id = "pkl"; box.setAttribute("role", "listbox"); box.setAttribute("aria-label", "Вибрати зі списку");
    let el = null, all = [], items = [], at = -1, typing = false, own = false, touch = false;   // el — поле, біля якого відкрито список; typing — показано те, що підходить до написаного; own — подія від вибору, а не від клавіатури

    const attrs = (pick, o = {}) => `data-pick="${esc(pick)}"${o.of ? ` data-of="${esc(o.of)}"` : ""}${o.multi ? ` data-multi="${o.multi}"` : ""}${o.free ? " data-free" : ""}${o.multi === "line" || o.area ? "" : ' role="combobox" aria-autocomplete="list" aria-expanded="false"'} autocomplete="off"`;
    const boxed = (input) => `<span class="pk">${input}<button type="button" class="pkb" tabindex="-1" aria-hidden="true"><svg viewBox="0 0 12 8"><path d="M1 1.5 6 6.5l5-5"/></svg></button></span>`;

    // ---------- що написано ----------
    const SEP = { ",": /[,;]/, line: /\n/ };
    const parts = () => (el.dataset.multi ? el.value.split(SEP[el.dataset.multi]) : [el.value]).map((x) => x.trim()).filter(Boolean);
    // те, що зараз пишуть: у полі на кілька імен — лише ім'я, на якому стоїть курсор
    function token(f) {
      const v = f.value, re = SEP[f.dataset.multi];
      if (!re) return { a: 0, b: v.length, q: v.trim() };
      let a = document.activeElement === f ? f.selectionStart : v.length, b = a;
      while (a > 0 && !re.test(v[a - 1])) a--;
      while (b < v.length && !re.test(v[b])) b++;
      return { a, b, q: v.slice(a, b).trim() };
    }
    const says = (x) => plain(x.t || x.v);
    // кожне написане слово — початок якогось слова назви; спершу ті, що з нього починаються
    function fit(list, q) {
      const w = q.split(" ").filter(Boolean), hit = [[], []];
      for (const x of list) { const t = `${says(x)} ${plain(x.s || "")}`.split(/[^а-яіїєґa-z0-9'.№-]+/).flatMap((z) => [z, ...z.split("-").slice(1)]); if (w.every((y) => t.some((z) => z.startsWith(y)))) hit[says(x).startsWith(w[0]) ? 0 : 1].push(x); }
      return [...hit[0], ...hit[1]];
    }

    // ---------- список ----------
    function draw() {
      const q = typing ? plain(token(el).q) : "", now = new Set(parts().map(plain)), show = [];
      items = [];
      for (const g of all) { const l = (q ? fit(g.items || [], q) : g.items || []).slice(0, Math.max(0, MAX - items.length)); if (l.length) { show.push([g.h, l]); items.push(...l); } }
      if (q && items.length === 1 && [says(items[0]), plain(items[0].v)].includes(q)) return false;      // уже написано саме те, що в списку
      if (q && !items.length && A.near) {
        const names = all.flatMap((g) => g.items || []), l = A.near(names.map((x) => x.t || x.v), token(el).q).map((n) => names.find((x) => (x.t || x.v) === n));
        if (l.length) { show.push(["Можливо, це", l]); items = l; }
      }
      const note = !q && !items.length && all.find((g) => g.note);
      if (!items.length && !note) return false;
      let i = 0;
      box.innerHTML = note ? `<div class="pkn"><p>${esc(note.note)}</p>${note.act ? `<button type="button" class="btn small" data-a="${note.act[0]}">${esc(note.act[1])}</button>` : ""}</div>`
        : show.map(([h, l]) => `<div role="group"${h ? ` aria-label="${esc(h)}"` : ""}>${h ? `<div class="pkh" aria-hidden="true">${esc(h)}</div>` : ""}${l.map((x) => `<div class="pko${now.has(plain(x.v)) || now.has(says(x)) ? " now" : ""}" role="option" id="pko${i}" data-i="${i++}" aria-selected="false"><span>${esc(x.t || x.v)}</span>${x.s ? `<small>${esc(x.s)}</small>` : ""}</div>`).join("")}</div>`).join("") + (items.length >= MAX ? `<div class="pkh">Показано перші ${MAX}. Допишіть, щоб знайти.</div>` : "");
      return true;
    }
    function open(input, type) {
      if (el && el !== input) close();
      el = input; typing = type; all = A.groups(input) || [];
      if (!draw()) { close(); return false; }
      const home = input.closest("dialog") || document.body;      // поки відкрито вікно, усе поза ним неактивне
      if (box.parentNode !== home) home.appendChild(box);
      input.closest(".pk").classList.add("on");
      if (input.tagName === "INPUT") { input.setAttribute("aria-expanded", "true"); input.setAttribute("aria-controls", "pkl"); }
      box.scrollTop = 0;
      place();
      const cur = [...box.querySelectorAll(".pko")].findIndex((o) => o.classList.contains("now"));
      mark(typing && !("free" in input.dataset) ? Math.max(0, cur) : typing ? -1 : cur);
      return true;
    }
    function close() {
      if (!el) return;
      const p = el.closest(".pk");
      if (p) p.classList.remove("on");
      if (el.tagName === "INPUT") { el.setAttribute("aria-expanded", "false"); el.removeAttribute("aria-controls"); el.removeAttribute("aria-activedescendant"); }
      el = null; all = []; items = []; at = -1;
      box.remove();
    }
    function mark(i, still) {
      const was = box.querySelector(".pko.on"), o = box.querySelector(`[data-i="${i}"]`);
      if (was) { was.classList.remove("on"); was.setAttribute("aria-selected", "false"); }
      at = o ? i : -1;
      if (!o) { el.removeAttribute("aria-activedescendant"); return; }
      o.classList.add("on"); o.setAttribute("aria-selected", "true");
      if (el.tagName === "INPUT") el.setAttribute("aria-activedescendant", o.id);
      if (still) return;
      const b = box.getBoundingClientRect(), r = o.getBoundingClientRect(), head = i ? 34 : 60;                   // над рядком видно й заголовок групи
      if (r.top - head < b.top + 4) box.scrollTop -= b.top + 4 + head - r.top; else if (r.bottom > b.bottom - 4) box.scrollTop += r.bottom - b.bottom + 4;
    }
    // під полем, а коли там мало місця — над ним; на телефоні враховуємо клавіатуру
    function place() {
      if (!el) return;
      if (!el.isConnected) { close(); return; }
      const r = el.getBoundingClientRect(), v = window.visualViewport, top = v ? v.offsetTop : 0, left = v ? v.offsetLeft : 0, h = v ? v.height : window.innerHeight, w = v ? v.width : window.innerWidth;
      if (r.bottom < top || r.top > top + h) { close(); return; }
      const down = top + h - r.bottom - 12, up = r.top - top - 12, width = Math.min(Math.max(r.width, 340), w - 16);
      box.style.width = `${width}px`;
      const need = Math.min(box.scrollHeight + 2, 240), under = down >= need || down >= up;       // вгору — лише коли внизу зовсім тісно: там список закриває назву поля
      box.style.maxHeight = `${Math.max(90, Math.min(380, under ? down : up))}px`;
      box.style.left = `${Math.max(left + 8, Math.min(r.left, left + w - 8 - width))}px`;
      box.style.top = `${under ? r.bottom + 4 : r.top - 4 - box.offsetHeight}px`;
    }

    // ---------- вибір ----------
    function take(x) {
      const input = el, multi = input.dataset.multi, sep = multi === "line" ? "\n" : ", ";
      let v = x.v, pos = -1;
      if (multi) {
        const list = parts(), k = list.findIndex((y) => plain(y) === plain(x.v));
        if (typing) { const t = token(input), before = input.value.slice(0, t.a).trimEnd(), after = input.value.slice(t.b); v = `${before}${before ? (multi === "line" ? "\n" : " ") : ""}${x.v}`; pos = v.length; v += after; } else { if (k < 0) list.push(x.v); else list.splice(k, 1); v = list.join(sep); }
      }
      const stay = multi && !typing;                              // вибирають кількох поспіль — список лишається
      if (!stay) close();
      input.value = v;
      own = true;
      try { for (const t of ["input", "change"]) input.dispatchEvent(new Event(t, { bubbles: true })); } finally { own = false; }
      if (document.activeElement === input) { const p = pos < 0 ? input.value.length : pos; input.setSelectionRange(p, p); }
      if (!stay || !el) return;
      const f = input.isConnected ? input : document.querySelector(`[data-p="${input.dataset.p}"]`), top = box.scrollTop, i = at;     // форму могли перемалювати
      if (f && open(f, false)) { box.scrollTop = top; mark(i, true); } else close();
    }

    // ---------- миша, дотик, клавіатура ----------
    const field = (t) => (t && t.matches && t.matches("input[data-pick], textarea[data-pick]") ? t : null);
    document.addEventListener("pointerdown", (e) => { touch = e.pointerType === "touch"; if (el && !box.contains(e.target) && !(e.target.closest && e.target.closest(".pk") === el.closest(".pk"))) close(); }, true);
    // курсор лишається в полі, коли натискають стрілку чи рядок списку
    document.addEventListener("mousedown", (e) => { if (e.target.closest && (e.target.closest(".pkb") || box.contains(e.target))) e.preventDefault(); });
    document.addEventListener("click", (e) => {
      const b = e.target.closest && e.target.closest(".pkb"), o = e.target.closest && e.target.closest(".pko"), f = field(e.target);
      if (b) {
        const i = field(b.previousElementSibling);
        e.preventDefault();
        if (el === i && !typing) { close(); return; }
        if (!touch) i.focus({ preventScroll: true });             // на телефоні клавіатура закрила б список
        if (!open(i, false)) i.focus();
      } else if (o && box.contains(o)) { const x = items[Number(o.dataset.i)]; if (x) take(x); } else if (el && box.contains(e.target) && e.target.closest("[data-a]")) close(); else if (f && !f.value && !touch && el !== f) open(f, false);
    });
    box.addEventListener("mousemove", (e) => { const o = e.target.closest(".pko"); if (el && o && Number(o.dataset.i) !== at) mark(Number(o.dataset.i), true); });
    document.addEventListener("input", (e) => {
      const f = field(e.target);
      if (!f || own || f !== document.activeElement) return;
      const q = token(f).q;
      if (q || (!touch && !f.dataset.multi)) open(f, !!q); else close();
    });
    document.addEventListener("keydown", (e) => {
      const f = field(e.target), on = f && el === f, stop = () => { e.preventDefault(); e.stopPropagation(); };
      if (!f || e.isComposing) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "PageDown" || e.key === "PageUp") {
        if (e.ctrlKey || e.metaKey || e.shiftKey || (!on && (f.tagName === "TEXTAREA" || !e.key.startsWith("Arrow")))) return; // у кількох рядках стрілки рухають курсор
        if (!on) { if (open(f, false)) { stop(); if (at < 0 && items.length) mark(0); } return; }
        stop();
        const step = { ArrowDown: 1, ArrowUp: -1, PageDown: 8, PageUp: -8 }[e.key], n = items.length;
        if (n) mark(at < 0 ? (step > 0 ? 0 : n - 1) : Math.abs(step) === 1 ? (at + step + n) % n : Math.max(0, Math.min(n - 1, at + step)));
      } else if (!on) return;
      else if (e.key === "Enter") { const x = items[at]; if (x && !(typing && plain(token(f).q) === plain(x.v))) { stop(); take(x); } else close(); } else if (e.key === "Escape") { stop(); close(); } else if (e.key === "Tab") close();
    }, true);
    document.addEventListener("focusout", (e) => { if (el && e.target === el) close(); });
    document.addEventListener("close", close, true);              // закрили вікно
    document.addEventListener("scroll", (e) => { if (el && !box.contains(e.target)) place(); }, true);
    window.addEventListener("resize", place);
    if (window.visualViewport) for (const t of ["resize", "scroll"]) window.visualViewport.addEventListener(t, place);

    return { box: boxed, attrs, close };
  }
  window.SekretarVybir = { create };
})();
