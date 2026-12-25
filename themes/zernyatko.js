// Тема «Зернятко»: дуб, на якому листків стільки, скільки учнів, а гілок — скільки класів; коріння веде до розділів,
// а кожен урок дня — зернина, що проростає. Підключає src/page.html, коли тему обрано в адмін-панелі або в перегляді ?themes.
//
// Кількість учнів і класів — із розділу «Класи» адмін-панелі (classes.json): зміните число — зміниться й дерево.
// Кольори (пори року, темна тема) — у стилях сторінки: змінні --sky, --soil, --l0…--l3.
(function () {
  "use strict";
  const f1 = (v) => +v.toFixed(1), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const LEAF = "M0 0Q3-2 5-4 8-8.5 11-4.6 14.5-9.4 17.5-5.2 22-8.4 23-3 27-2.2 27.5 0 27 2.2 23 3 22 8.4 17.5 5.2 14.5 9.4 11 4.6 8 8.5 5 4 3 2 0 0Z";
  const seeded = (v) => () => { v = (v * 16807) % 2147483647; return v / 2147483647; };
  // форма слова за числом: 1 листок, 2 листки, 5 листків; англійською — однина або множина
  const form = (n, one, few, many) => (window.__lang === "en" ? (n === 1 ? one : many) : n % 10 === 1 && n % 100 !== 11 ? one : n % 10 > 1 && n % 10 < 5 && (n % 100 < 12 || n % 100 > 14) ? few : many);

  // розміри: комп'ютер — дерево праворуч від гасла; планшет і телефон — під назвою
  function plan(c) {
    const W = c.W, w = Math.min(1120, W - c.gl - c.gr), x0 = c.gl + (W - c.gl - c.gr - w) / 2, n = c.links.length;
    let p;
    if (W >= 1000) { const rx = W < 1200 ? 280 - (1200 - W) * 0.2 : 280; p = { m: 0, H: 836, G: 640, cx: Math.min(W / 2 + 312, W - rx * 1.1 - 20, W - 318), cy: 318, rx, tw: 25 }; }
    else if (W >= 700) p = { m: 0, t: 1, H: 916, G: 744, cx: W / 2, cy: 442, rx: 212, tw: 20 };
    // що ширша крона, то нижче земля: між листям і паростками лишається місце для підписів
    else { const rx = Math.min(190, w * 0.464), top = W < 350 ? 184 : 168, G = Math.max(572, Math.round(top + rx * 1.67 + 146)); p = { m: 1, H: G + 244, G, cx: W / 2, cy: top + rx * 0.86, rx, tw: 15 }; }
    Object.assign(p, { W, w, x0 });
    // кінці коренів: одним рядом, а на телефоні — двома (другий ряд іде між підписами першого)
    p.ends = c.links.map((_, i) => {
      if (!p.m) return [n < 2 ? x0 + w / 2 : x0 + 52 + (w - 106) * i / (n - 1), p.G + 122];
      const top = Math.min(3, n), k = i - 3, low = n - 3;
      return i < 3 ? [x0 + w * (0.5 + 0.33 * (i - (top - 1) / 2)), p.G + 84] : [x0 + w * (0.5 + (low > 2 ? 0.33 : 0.4) * (k - (low - 1) / 2)), p.G + 184, k / Math.max(1, low - 1) - 0.5];
    });
    // зернини уроків: на комп'ютері рядом ліворуч, на телефоні — обабіч стовбура
    p.seeds = (b) => { const L = Math.ceil(b / 2), st = 0.3 / (Math.max(4, L) - 1); return Array.from({ length: b }, (_, i) => p.m || p.t ? x0 + w * (i < L ? 0.055 + st * i : 0.645 + st * (i - L)) : x0 + 18 + i * Math.min(62, 440 / b)); };
    return p;
  }
  // гілка чи корінь, що тоншає до кінця
  function taper(f, w0, w1, k = 16) {
    const L = [], Q = [];
    for (let i = 0; i <= k; i++) { const u = i / k, a = f(u), b = f(Math.min(1, u + 0.02)), c = f(Math.max(0, u - 0.02)), dx = b[0] - c[0], dy = b[1] - c[1], d = Math.hypot(dx, dy) || 1, w = (w0 + (w1 - w0) * u) / 2; L.push([a[0] - dy / d * w, a[1] + dx / d * w]); Q.unshift([a[0] + dy / d * w, a[1] - dx / d * w]); }
    return "M" + L.concat(Q).map((q) => f1(q[0]) + " " + f1(q[1])).join("L") + "Z";
  }

  // Крона: рахуємо один раз для списку класів (в умовних розмірах RX × RY навколо нуля), далі лише масштабуємо.
  const RX = 280, RY = 222, FORK = RY * 0.7;
  const crown = { key: "", svg: "" };
  function leaves(cls) {
    const key = JSON.stringify(cls); if (crown.key === key) return crown.svg;
    const rnd = seeded(20261), n = cls.length, N = cls.reduce((s, x) => s + x[1], 0), ls = clamp(Math.sqrt(461 / N), 0.7, 1.3);
    const inside = (x, y) => { const a = Math.atan2(y / RY, x / RX), d = Math.hypot(x / RX, y / RY); return d < 1 + 0.055 * Math.sin(5 * a + 0.6) + 0.035 * Math.sin(9 * a + 1.9) && !(y > RY * 0.5 && Math.abs(x) < RX * 0.2); };
    // точки листків — рівномірно по кроні
    const pts = [];
    while (pts.length < N) { let best = null, far = -1; for (let k = 0; k < 26; k++) { let x, y; do { x = (rnd() * 2 - 1) * RX * 1.1; y = (rnd() * 2 - 1) * RY * 1.1; } while (!inside(x, y)); let m = 1e9; for (const q of pts) { const e = (q[0] - x) ** 2 + (q[1] - y) ** 2; if (e < m) m = e; } if (m > far) { far = m; best = [x, y]; } } pts.push(best); }
    // гілки класів: молодші нижче, старші ближче до верхівки
    let tip = cls.map((c, i) => { const l = n > 1 ? i / (n - 1) : 1, a = Math.PI * 0.98 * (1 - l) * (i % 2 ? 1 : -1) * 0.62, r = 0.56 + 0.05 * ((i * 7) % 3); return [Math.sin(a) * RX * r * 1.16, -Math.cos(a) * RY * r + RY * 0.05]; });
    // листок належить класу: у кожного рівно стільки, скільки учнів, і всі поруч — листки міняються місцями, доки гілочки коротшають
    const far2 = (q, t) => (q[0] - t[0]) ** 2 + (q[1] - t[1]) ** 2, own = Array(N).fill(-1);
    for (let round = 0; round < 9; round++) {
      if (!round) {
        const E = [], cap = cls.map((x) => x[1]); pts.forEach((q, i) => tip.forEach((t, j) => E.push([far2(q, t), i, j])));
        E.sort((a, b) => a[0] - b[0]); for (const [, i, j] of E) if (own[i] < 0 && cap[j] > 0) { own[i] = j; cap[j]--; }
      }
      const D = pts.map((q) => tip.map((t) => far2(q, t)));
      for (let pass = 0, moved = 1; moved && pass < 6; pass++) { moved = 0; for (let i = 0; i < N; i++) for (let k = i + 1; k < N; k++) { const a = own[i], b = own[k]; if (a !== b && D[i][b] + D[k][a] < D[i][a] + D[k][b] - 0.01) { own[i] = b; own[k] = a; moved = 1; } } }
      tip = tip.map((t, j) => { let x = 0, y = 0, m = 0; pts.forEach((q, i) => { if (own[i] === j) { x += q[0]; y += q[1]; m++; } }); return [x / m, y / m]; });
    }
    const br = tip.map(([x, y]) => { const y0 = clamp(y + Math.abs(x) * 0.32 + 22, -RY * 0.12, RY * 0.86); return [[x * 0.04, y0], [x * 0.12, y0 - (y0 - y) * 0.42], [x * 0.62, y + (y0 - y) * 0.28], [x * 1.12, y - (y0 - y) * 0.08]]; });
    const bz = (b, u) => { const v = 1 - u; return [0, 1].map((k) => v * v * v * b[0][k] + 3 * v * v * u * b[1][k] + 3 * v * u * u * b[2][k] + u * u * u * b[3][k]); };
    const twig = cls.map(() => ""), leaf = cls.map(() => "");
    pts.forEach((q, i) => {
      const j = own[i]; let m = 1e9, u = 1; for (let k = 8; k <= 20; k++) { const e = far2(q, bz(br[j], k / 20)); if (e < m) { m = e; u = k / 20; } }
      const t = bz(br[j], Math.max(0.3, u - 0.12)), dx = q[0] - t[0], dy = q[1] - t[1];
      twig[j] += `M${f1(t[0])} ${f1(t[1])}Q${f1(t[0] + dx * 0.35 + dy * 0.1)} ${f1(t[1] + dy * 0.6)} ${f1(q[0])} ${f1(q[1])}`;
      leaf[j] += `<use href="#zel" transform="translate(${f1(q[0])} ${f1(q[1])}) rotate(${Math.round(Math.atan2(dy, dx) * 180 / Math.PI + (rnd() - 0.5) * 50)}) scale(${(ls * (0.86 + rnd() * 0.24)).toFixed(2)}) translate(-9 0)" class="l${(j * 3 + (rnd() < 0.24 ? 1 : 0)) % 4}"/>`;
    });
    crown.key = key;
    return (crown.svg = `<g class="ze-bark">${br.map((b, j) => `<path d="${taper((u) => bz(b, u), 7 + 7 * clamp(cls[j][1] / 30, 0.4, 1.2), 2.2)}"/>`).join("")}</g><g class="ze-crown">${cls.map((x, j) => `<g data-c="${j}"><path class="ze-twig" d="${twig[j]}"/>${leaf[j]}</g>`).join("")}</g>`);
  }

  function tree(p, cls) {
    const { cx, cy, G, tw } = p, k = p.rx / RX, b = G + 4, fork = cy + FORK * k;
    return `<path class="ze-bark" d="M${f1(cx - tw * 2.3)} ${b}C${f1(cx - tw * 1.1)} ${b - 24} ${f1(cx - tw * 0.85)} ${G - 70} ${f1(cx - tw * 0.62)} ${f1(fork - 6)}L${f1(cx - tw * 0.3)} ${f1(cy)}L${f1(cx + tw * 0.3)} ${f1(cy)}L${f1(cx + tw * 0.62)} ${f1(fork - 6)}C${f1(cx + tw * 0.85)} ${G - 70} ${f1(cx + tw * 1.1)} ${b - 24} ${f1(cx + tw * 2.3)} ${b}Z"/><g transform="translate(${f1(cx)} ${f1(cy)}) scale(${k.toFixed(3)})">${leaves(cls)}</g>`;
  }

  function roots(p) {
    const rnd = seeded(77), { cx, G, w, x0 } = p, far = Math.max(...p.ends.map((e) => Math.abs(e[0] - cx)), 1);
    let root = "", hair = "", grain = "";
    p.ends.forEach((e) => {
      const low = e.length > 2, d = Math.abs(e[0] - cx) / far, yy = p.m ? 38 : e[0] > cx + 60 && !p.t ? 52 : 34 + 60 * (1 - d) * (1 - d * 0.25), gx = low ? x0 + w * (e[2] < 0 ? 0.336 : e[2] > 0 ? 0.69 : 0.666) : 0;
      const q = [[cx + (e[0] - cx) * 0.05, G + 2], low ? [gx, G + 34] : [cx + (e[0] - cx) * 0.18, G + yy], low ? [gx + (e[2] ? 0 : w * 0.045), e[1] - (e[2] ? 16 : 26)] : [e[0], G + yy + (p.m ? 6 : -6)], [e[0], e[1] - 16]];
      const f = (u) => { const v = 1 - u; return [0, 1].map((k) => v * v * v * q[0][k] + 3 * v * v * u * q[1][k] + 3 * v * u * u * q[2][k] + u * u * u * q[3][k]); };
      root += `<path d="${taper(f, p.m ? 8 : 12 + 3 * d, 2, 26)}"/>`;
      for (let k = 0; k < 9; k++) { const t = f(0.16 + k * 0.085), l = (p.m ? 14 : 26) + rnd() * (p.m ? 12 : 26); hair += `M${f1(t[0])} ${f1(t[1])}q${f1(l * 0.4)} ${f1(l * 0.15 * (k % 2 ? 1 : -1) + 4)} ${f1(l * 0.7 * (e[0] < cx ? -1 : 1))} ${f1(l * 0.72)}`; }
      grain += `<g transform="translate(${f1(e[0])} ${e[1]})"><path d="M0-15C9-9 10 6 0 15-10 6-9-9 0-15Z" fill="#ffd34d"/><path d="M0-11V12" stroke="#b97f10" stroke-width="1.8" stroke-linecap="round"/></g>`;
    });
    return `<g class="ze-root">${root}</g><path class="ze-hair" d="${hair}" stroke-width="${p.m ? 1.2 : 1.7}"/>${grain}`;
  }

  let P = null, said = "";
  const T = {
    top: "#ffd34d",
    draw(box, c) {
      const e = c.esc, t = window._t, tf = window._tf, cls = c.classes.length ? c.classes : [["", 260]].concat(Array.from({ length: 10 }, () => ["", 20])), N = cls.reduce((s, x) => s + x[1], 0), n = cls.length;
      P = plan(c); const p = P;
      box.style.setProperty("--ze-g", p.m ? p.G + "px" : "");
      const count = [tf(form(N, "{n} листок", "{n} листки", "{n} листків"), { n: N }), tf(form(n, "{n} гілка", "{n} гілки", "{n} гілок"), { n })].map((x) => x.replace(" ", "\u00a0")).join(", ");
      const cap = c.classes.length ? `<p class="ze-cap" style="${p.m ? `top:${p.G - 121}px` : p.t ? `top:${p.G - 106}px;left:${f1(p.cx - p.x0 + 56)}px` : `top:${p.G - 74}px;left:${f1(p.cx - p.x0 + 66)}px`}"><b>${count}</b><span>${e(t("стільки учнів і класів у ліцеї"))}</span></p>` : "";
      box.innerHTML = `<svg class="sc-art" viewBox="0 0 ${p.W} ${p.H}" preserveAspectRatio="xMidYMin slice" aria-hidden="true"><defs><path id="zel" d="${LEAF}"/><path id="zes" d="M0 0C4-12 16-15 24-12 23-3 14 3 0 0Z"/></defs><rect class="ze-soil" y="${p.G}" width="${p.W}" height="${p.H}"/>${roots(p)}<g class="ze-tree">${tree(p, cls)}</g><g class="ze-day"></g><path class="ze-snow" d="M0 ${p.G + 9}V${p.G - 5}Q${f1(p.W * 0.2)} ${p.G - 13} ${f1(p.W * 0.45)} ${p.G - 6}T${p.W} ${p.G - 9}V${p.G + 9}Z"/></svg>
<div class="sc-in ze-in"><div class="ze-name"><div class="ze-brand"><img src="brand/logo-320.png" width="78" height="78" alt=""><p>${e(c.name)}</p></div><h1>${e(c.slogan)}</h1></div>
<a class="sc-now" id="scNow" href="#rozklad" style="top:${p.m ? p.G - 140 : p.G - 164}px"><b></b> <span></span></a>${cap}
<nav class="ze-links" aria-label="${e(t("Швидкий доступ"))}">${c.links.map((a, i) => `<a href="${e(a.href)}" style="left:${f1(p.ends[i][0] - p.x0)}px;top:${p.ends[i][1] + 20}px">${e(a.text)}</a>`).join("")}</nav></div>`;
      // наведення на гілку: який це клас і скільки в ньому учнів
      const crown = box.querySelector(".ze-crown"), out = box.querySelector(".ze-cap"), base = out && out.innerHTML; said = "";
      if (out) ["pointerover", "pointerleave"].forEach((ev) => crown.addEventListener(ev, (x) => {
        const g = ev === "pointerover" && x.target.closest("[data-c]"), k = g ? g.dataset.c : ""; if (k === said) return; said = k;
        if (!g) { out.innerHTML = base; return; }
        const q = cls[k]; out.innerHTML = `<b>${e(tf("{c} клас", { c: window._tn(q[0]) }))}</b><span>${tf(form(q[1], "{n} учень", "{n} учні", "{n} учнів"), { n: q[1] })}</span>`;
      }));
    },
    tick(box, c) {
      const s = c.day, a = box.querySelector(".sc-now"), p = P, small = p.m || p.t, xs = p.seeds(s.bells.length);
      a.children[0].textContent = s.title; a.children[1].textContent = s.note;
      box.querySelector(".ze-day").innerHTML = s.bells.map((b, i) => {
        const g = s.phase === "after" || i < s.i || (s.phase === "break" && i === s.i) ? 1 : s.phase === "lesson" && i === s.i ? (s.t - b[0]) / (b[1] - b[0]) : 0;
        const h = (p.m ? 34 : p.t ? 44 : 74) * g * (g === 1 ? 1 - 0.05 * ((i * 5) % 3) : 1), k = (small ? 0.5 : 0.86) * Math.min(1, 0.45 + g * 0.6), leaf = (y, s) => `<use href="#zes" transform="translate(0 ${f1(y)}) scale(${f1(s * k * 10) / 10} ${f1(k * 10) / 10})"/>`;
        return `<g transform="translate(${f1(xs[i])} ${p.G + (c.season === "zyma" ? 6 : 0)})"><path class="ze-seed${g || s.phase === "lesson" && i === s.i ? " on" : ""}" d="M-9 13c4-8 14-8 18 0-4 7-14 7-18 0Z"/>${g ? `<g class="ze-grow" style="--i:${i}"><path d="M0 10V${f1(-h)}" stroke-width="${small ? 2.6 : 3.6}"/>${h > 10 ? leaf(6 - h, 1) + leaf((small ? 9 : 14) - h, -1) : ""}${h > 46 ? leaf(36 - h, 1) : ""}</g>` : ""}</g>`;
      }).join("");
      T.top = getComputedStyle(document.documentElement).getPropertyValue("--sky").trim() || "#ffd34d";
    },
    // новина без фото — колосок, дубове листя або паросток
    covers: 9,
    cover(h, c) {
      const day = [["#1f6db0", "#ffd34d", "#185a94"], ["#2f8a3a", "#ffe08a", "#24722d"], ["#ffd34d", "#7a4d10", "#efc233"]], night = [["#17426d", "#ffd34d", "#113457"], ["#1f5428", "#ffe08a", "#17411f"], ["#3d2817", "#ffd34d", "#2b1b0e"]];
      const [bg, f, low] = (c.dark ? night : day)[Math.floor(h / 3)], K = "M0 0C10-7 11-21 0-31-11-21-10-7 0 0Z"; let q = "";
      if (h % 3 === 0) {
        for (let i = 0; i < 7; i++) for (const s of [-1, 1]) q += `<path transform="translate(${200 + s * 4} ${176 - i * 17}) rotate(${s * 34}) scale(${f1((1.15 - i * 0.05) * 100) / 100})" d="${K}"/>`;
        for (let i = 0; i < 9; i++) q += `<path d="M${200 + (i - 4) * 7} ${60 - (4 - Math.abs(i - 4)) * 5}l${(i - 4) * 4}-${34 - Math.abs(i - 4) * 3}" stroke="${f}" stroke-width="1.6"/>`;
        q += `<path transform="translate(200 62) scale(.95)" d="${K}"/><rect x="198" y="66" width="4" height="160"/>`;
      } else if (h % 3 === 1) {
        for (const [r, k] of [[-90, 5.2], [-152, 4.4], [-28, 4.4]]) q += `<path transform="translate(200 164) rotate(${r}) scale(${k})" d="${LEAF}"/>`;
        for (const x of [-1, 1]) q += `<g transform="translate(${200 + x * 24} 172) rotate(${x * -16}) scale(1.15)"><path d="M-14 0C-14-13 14-13 14 0Z"/><path d="M-10 3H10C10 17 4 24 0 29-4 24-10 17-10 3Z"/></g>`;
      } else {
        q = `<rect y="168" width="400" height="60" fill="${low}"/><path d="M200 182V74" stroke="${f}" stroke-width="7" stroke-linecap="round"/><path transform="translate(200 182) scale(3)" d="M-9 0c4-8 14-8 18 0-4 7-14 7-18 0Z"/>` + [[80, 4.6, 1], [92, 4.6, -1], [128, 3.2, 1]].map(([y, k, x]) => `<path transform="translate(200 ${y}) scale(${x * k} ${k})" d="M0 0C4-12 16-15 24-12 23-3 14 3 0 0Z"/>`).join("");
      }
      return `<svg viewBox="0 0 400 225" preserveAspectRatio="xMidYMid slice"><rect width="400" height="225" fill="${bg}"/><g fill="${f}">${q}</g></svg>`;
    }
  };
  (window.__themes = window.__themes || {}).zernyatko = T;
  if (window.__scene) window.__scene();
})();
