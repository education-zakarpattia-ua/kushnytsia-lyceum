// Тема «Рушник»: назва ліцею вишита хрестиком, а візерунок рушника вишивається разом зі шкільним днем — ромб за урок.
// Підключає src/page.html, коли тему обрано в адмін-панелі або в перегляді ?themes.
//
// Усе складається з клітинок канви: літери (GLYPHS), значки (ICONS) і орнамент (motif). Орнамент умовний, на основі ромба;
// якщо буде фото місцевої вишивки, досить переписати motif(). Кольори ниток і полотна — у стилях сторінки (--r0, --r1, --k0, --k1, --cloth).
(function () {
  "use strict";
  const f1 = (v) => +v.toFixed(1), rep = (s, n) => Array(n).fill(s);
  // літери: 13 рядків, штрих у дві клітинки
  const GLYPHS = {
    К: ["##....###", "##...###.", "##..###..", "##.###...", "#####....", "####.....", "####.....", "#####....", "##.###...", "##..###..", "##...###.", "##....###", "##.....##"],
    У: ["##.....##", "##.....##", "##.....##", "##.....##", ".##...##.", ".##...##.", "..#####..", "...####..", ".....##..", "....##...", "....##...", ".####....", ".###....."],
    Ш: rep("##..##..##", 11).concat(rep("##########", 2)),
    Н: rep("##....##", 5).concat(rep("########", 2), rep("##....##", 6)),
    И: ["##.....##", "##.....##", "##....###", "##....###", "##...####", "##..##.##", "##..##.##", "##.##..##", "####...##", "###....##", "###....##", "##.....##", "##.....##"],
    Ц: rep("##....##.", 11).concat(rep("#########", 2), rep(".......##", 2)),
    Ь: rep("##......", 5).concat(["######..", "#######."], rep("##....##", 4), ["#######.", "######.."]),
    Л: rep("...######", 2).concat(rep("...##..##", 2), rep("..##...##", 4), rep(".##....##", 3), rep("##.....##", 2)),
    І: rep("##", 13),
    Е: rep("#######", 2).concat(rep("##.....", 3), rep("######.", 2), rep("##.....", 4), rep("#######", 2)),
    // для англійської версії
    U: rep("##....##", 11).concat([".######.", "..####.."]),
    S: ["..####..", ".######.", "##....##", "##......", "###.....", ".####...", "..####..", "...####.", ".....###", "......##", "##....##", ".######.", "..####.."],
    N: ["##....##", "###...##", "###...##", "####..##", "####..##", "##.##.##", "##.##.##", "##..####", "##..####", "##...###", "##...###", "##....##", "##....##"],
    Y: rep("##....##", 2).concat(rep(".##..##.", 2), rep("..####..", 2), rep("...##...", 7)),
    T: rep("########", 2).concat(rep("...##...", 11)),
    A: rep("...##...", 2).concat(rep("..####..", 2), rep(".##..##.", 4), rep("########", 2), rep("##....##", 3)),
    L: rep("##.....", 11).concat(rep("#######", 2)),
    C: ["..####..", ".######.", "##....##"].concat(rep("##......", 7), ["##....##", ".######.", "..####.."]),
    M: ["##......##", "###....###", "###....###", "####..####", "####..####", "##.####.##", "##.####.##"].concat(rep("##..##..##", 2), rep("##......##", 4))
  };
  Object.assign(GLYPHS, { K: GLYPHS.К, H: GLYPHS.Н, I: GLYPHS.І, E: GLYPHS.Е });
  // значки 15 × 15: # — темна нитка, R — червона
  const ICONS = {
    "#rozklad": [".......#.......", ".......#.......", "..#....#....#..", "...#.......#...", "......RRR......", ".....RRRRR.....", "....RRR.RRR....", "###.RR...RR.###", "....RRR.RRR....", ".....RRRRR.....", "......RRR......", "...#.......#...", "..#....#....#..", ".......#.......", ".......#......."],
    "#canteen": ["...#...#...#...", "..#...#...#....", "...#...#...#...", "..#...#...#....", "...............", "RRRRRRRRRRRRRRR", ".R#R#R#R#R#R#R.", ".RR#R#R#R#R#RR.", ".R#R#R#R#R#R#R.", "..RRRRRRRRRRR..", "...RRRRRRRRR...", ".....RRRRR.....", "....#######....", "...............", "..............."],
    "#news": ["...............", "..........RR...", ".........RRRR..", ".........R#RR##", ".........RRRR..", "#.......RRRRR..", "##.....RRRRRR..", ".##...R##RRRR..", ".##RRR####RRR..", "..#RRRR##RRR...", "...RRRRRRRR....", ".....RRRRR.....", "......#.#......", ".....##.##.....", "..............."],
    "#admission": [".......R.......", "......RRR......", ".......#.......", "..RR...#...RR..", ".RRRR..#..RRRR.", "..RRRR.#.RRRR..", "....RR.#.RR....", "......###......", ".......#.......", "...RR..#..RR...", "..RRRR.#.RRRR..", "...RRRR#RRRR...", "......###......", ".......#.......", "....#######...."],
    "#docs": ["...............", ".#####...#####.", "##...##.##...##", "#..R..###..R..#", "#.RRR..#..RRR.#", "#..R...#...R..#", "#......#......#", "#.RRRR.#.RRRR.#", "#......#......#", "#.RRRR.#.RRRR.#", "#......#......#", "#.####.#.####.#", "##....###....##", ".......#.......", "..............."],
    "#contacts": [".......R.......", "......RRR......", ".....RRRRR.....", "....RRR#RRR....", "...RRR#R#RRR...", "..RRR#RRR#RRR..", ".RRRRRRRRRRRRR.", "...#.......#...", "...#.RR.##.#...", "...#.RR.##.#...", "...#....##.#...", "...#.RR.##.#...", "...#.RR.##.#...", "...#....##.#...", "..###########.."]
  };

  // хрестики: нижня нитка темніша, верхня світліша; m — мітка на полотні, де ще не вишито
  function stitch(cells, s) {
    const P = { R: ["", ""], K: ["", ""], m: "" }, a = s * 0.14, b = s * 0.86;
    for (const [x, y, c] of cells) {
      const X = x * s, Y = y * s;
      if (c === "m") P.m += `M${f1(X + s * 0.3)} ${f1(Y + s * 0.5)}h${f1(s * 0.4)}`;
      else { P[c][0] += `M${f1(X + a)} ${f1(Y + b)}L${f1(X + b)} ${f1(Y + a)}`; P[c][1] += `M${f1(X + a)} ${f1(Y + a)}L${f1(X + b)} ${f1(Y + b)}`; }
    }
    const w = f1(s * 0.4);
    return (P.m ? `<path class="ru-m" d="${P.m}" stroke-width="${w}"/>` : "") + ["R", "K"].map((k) => P[k][0] ? `<path class="ru-${k}0" d="${P[k][0]}" stroke-width="${w}"/><path class="ru-${k}1" d="${P[k][1]}" stroke-width="${w}"/>` : "").join("");
  }
  const art = (rows) => rows.flatMap((r, y) => [...r].map((q, x) => (q === "." ? 0 : [x, y, q === "R" ? "R" : "K"])).filter(Boolean));
  // слово: клітинки й ширина; Й — це И з трьома рядками дужки зверху
  function word(t) {
    const c = []; let x = 0;
    for (const ch of t) {
      if (ch === " ") { x += 5; continue; }
      const g = GLYPHS[ch === "Й" ? "И" : ch]; if (!g) return null;
      g.forEach((r, y) => [...r].forEach((q, i) => { if (q === "#") c.push([x + i, y + 4, "R"]); }));
      if (ch === "Й") [[2, 0], [6, 0], [2, 1], [6, 1], [3, 2], [4, 2], [5, 2]].forEach(([i, y]) => c.push([x + i, y, "R"]));
      x += g[0].length + 3;
    }
    return { c, w: x - 3 };
  }

  // орнамент: ромб завширшки 28 клітинок — один урок
  const C = 28, ROWS = 37;
  function motif(x, y) {
    const ax = Math.abs(x), ay = Math.abs(y), d = ax + ay;
    if (ay === 14) return "K";
    if (ay > 15) { const q = ((x + 14) % 4 + 4) % 4; return (ay === 16 && q === 0) || (ay === 17 && q % 2) || (ay === 18 && q === 2) ? "R" : 0; }
    if (ay > 12) return 0;
    if (d === 12 || d === 11) return "R";
    if (d === 9 && ax % 2) return "K";
    if (d === 7 || d === 6) return "R";
    if (d <= 4 && ax === ay) return "K";
    if (d <= 3 && (!ax || !ay)) return "R";
    if (d === 14 && ay) return ax % 2 ? "K" : 0;
    return d >= 17 && d <= 26 && d !== 20 && d !== 21 ? (d >= 22 ? "K" : "R") : 0;
  }
  const TILE = []; for (let x = 0; x < C; x++) for (let y = 0; y < ROWS; y++) { const v = motif(x - 14, y - 18); if (v) TILE.push([x, y, v]); }
  const NEEDLE = '<path class="ru-thread" d="M0 0C30-46 64 34 92-16 104-40 120-58 134-62"/><g transform="translate(134 -62) rotate(38)"><path d="M-10-2.800Q-14 0-10 2.800L74 1Q80 0 74-1Z" fill="#7d8590"/><path d="M-8 0H4" stroke="#f3f3f1" stroke-width="2.200" stroke-linecap="round"/></g>';

  const size = (c) => (c.W < 700 ? { m: 1, z: 3.5, s: Math.min(3.4, (c.W - 32) / 118), per: 4, icon: 4 } : { m: 0, z: 6, s: Math.min(6.4, (c.W - 32) / 175), per: 0, icon: 5 });
  const T = {
    top: "#f3f3f1",
    draw(box, c) {
      const z = size(c), e = c.esc, up = c.name.toUpperCase(), words = z.m ? up.split(" ") : [up], drawn = words.map(word);
      const name = drawn.every(Boolean) ? words.map((t, i) => { const q = drawn[i], s = f1(z.s * 20) / 20; return `<svg width="${f1(q.w * s)}" height="${f1(19 * s)}" viewBox="0 0 ${f1(q.w * s)} ${f1(19 * s)}">${stitch(q.c, s)}</svg>`; }).join("") : e(c.name);
      box.innerHTML = `<div class="ru-cloth"><img class="ru-logo" src="brand/logo-320.png" width="96" height="96" alt=""><h1${drawn.every(Boolean) ? ` role="img" aria-label="${e(c.name)}"` : ""}>${name}</h1><p class="ru-slogan"><span>${e(c.slogan)}</span></p>
<div class="ru-now"><a class="sc-now" id="scNow" href="#rozklad"><b></b> <span></span></a></div><div class="ru-band" aria-hidden="true"></div></div>
<nav class="ru-links sc-in" style="--n:${c.links.length}" aria-label="${e(window._t("Швидкий доступ"))}">${c.links.map((a) => `<a href="${e(a.href)}">${ICONS[a.href] ? `<svg width="${15 * z.icon}" height="${15 * z.icon}" viewBox="0 0 ${15 * z.icon} ${15 * z.icon}" aria-hidden="true">${stitch(art(ICONS[a.href]), z.icon)}</svg>` : ""}${e(a.text)}</a>`).join("")}</nav>`;
      this.band = "";
    },
    tick(box, c) {
      const s = c.day, z = size(c), W = c.W, a = box.querySelector(".sc-now"), n = s.bells.length, per = z.per || n, rows = Math.ceil(n / per), w = C * z.z, off = Math.round((W - per * w) / 2 / z.z) * z.z;
      a.children[0].textContent = s.title; a.children[1].textContent = s.note;
      // скільки вишито: уроки, що минули, і частина цього; у вихідні й уночі рушник готовий
      const b = s.bells[s.i], done = s.phase === "free" || s.phase === "after" || (s.phase === "before" && s.t < 360);
      const lessons = done ? n : s.phase === "before" ? 0 : s.phase === "break" ? s.i + 1 : s.i + (s.t - b[0]) / (b[1] - b[0]), row = Math.min(rows - 1, Math.floor(lessons / per)), at = (r) => off + Math.round((lessons - r * per) * C) * z.z;
      let h = "";
      for (let r = 0; r < rows; r++) {
        const edge = done || r < row ? W + 1 : r > row ? -1 : at(r), from = Math.floor(-off / w), to = Math.ceil((W - off) / w); let use = "";
        const line = (id) => { use = ""; for (let i = from; i < to; i++) use += `<use href="#${id}" x="${off + i * w}"/>`; return use; };
        h += `<svg width="${W}" height="${f1(ROWS * z.z)}" viewBox="0 0 ${W} ${f1(ROWS * z.z)}">${r ? "" : `<defs><g id="rus">${stitch(TILE, z.z)}</g><g id="rum">${stitch(TILE.map(([x, y]) => [x, y, "m"]), z.z)}</g></defs>`}<clipPath id="ruc${r}"><rect class="ru-done" width="${f1(Math.max(0, edge))}" height="${f1(ROWS * z.z)}"/></clipPath><clipPath id="rud${r}"><rect x="${f1(Math.max(0, edge))}" width="${W}" height="${f1(ROWS * z.z)}"/></clipPath>${edge < W ? `<g clip-path="url(#rud${r})">${line("rum")}</g>` : ""}${edge > 0 ? `<g clip-path="url(#ruc${r})">${line("rus")}</g>` : ""}${!done && r === row ? `<g class="ru-needle" transform="translate(${f1(edge)} ${f1(18.5 * z.z)})${z.m ? " scale(.62)" : ""}">${NEEDLE}</g>` : ""}</svg>`;
      }
      if (h !== this.band) { box.querySelector(".ru-band").innerHTML = h; this.band = h; }
      // підпис — над голкою; на вузькому екрані довгий — дрібнішим
      a.classList.remove("tight"); if (a.offsetWidth > W - 12) a.classList.add("tight");
      const half = a.offsetWidth / 2 + 14; a.style.left = f1(done ? W / 2 : Math.max(half, Math.min(W - half, at(row)))) + "px";
      T.top = getComputedStyle(document.documentElement).getPropertyValue("--cloth").trim() || "#f3f3f1";
    },
    // новина без фото — візерунок: тридцять різних, номер — із заголовка
    covers: 30,
    cover(h) {
      const a = 8 + h % 5, b = Math.floor(h / 5) % 3, e = h > 14, c = [];
      for (let y = 0; y < 36; y++) for (let x = 0; x < 64; x++) {
        const X = Math.abs((x + a) % (2 * a) - a), Y = Math.abs((y - 18 + 40 * a) % (2 * a) - a), d = X + Y;
        const v = d === a || d === a - 1 ? "R" : d === a - 3 && (X + b) % 2 ? "K" : d <= a - 5 && (X === Y || (e && (!X || !Y))) ? "K" : d >= a + 3 && d % 3 ? "R" : 0;
        if (v) c.push([x, y, v]);
      }
      return `<svg class="ru-cover" viewBox="0 0 400 225" preserveAspectRatio="xMidYMid slice">${stitch(c, 6.25)}</svg>`;
    }
  };
  (window.__themes = window.__themes || {}).rushnyk = T;
  if (window.__scene) window.__scene();
})();
