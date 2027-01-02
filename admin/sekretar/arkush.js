/*
 * Аркуш документа на екрані й на папері: ті самі блоки, з яких docx.js складає файл Word (опис блоків — у docx.js).
 * low — тісні рядки таблиці, як у Word. tail — стільки останніх рядків лишається на одній сторінці з групою за таблицею (підписи): Chrome тримає разом лише рядки, тож група стає останнім рядком без рамки
 * html(doc, { edit }) — розмітка аркуша; з edit заголовок (role: "title") і текст (role: "body") правлять просто на аркуші; незаповнене в них і в таблиці з marks — жовтим
 * read(елемент)       — правлений текст: рядок на абзац (заголовок — завжди один рядок)
 * print(doc)          — надрукувати: поля аркуша, номери сторінок із другої, без дати й адреси сайту, які браузер дописує на полях сам;
 *                       doc.one — кожен бланк (до наступного brk) рівно на одному аркуші
 */
(function () {
  "use strict";
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const text = (s) => esc(s).replace(/\n/g, "<br>");
  const gaps = (s) => text(s).replace(/_{4,}/g, (m) => `<mark>${m}</mark>`);   // незаповнені місця — жовтим (лише на екрані)
  const css = (list) => list.filter(Boolean).join(";");
  // інтервал рахуємо, як Word: від висоти рядка шрифту (у Times New Roman вона 1,15 розміру)
  const pStyle = (b) => css([`text-align:${b.align === "both" ? "justify" : b.align || "left"}`, b.size && `font-size:${b.size}pt`, b.line && `line-height:${(b.line * 1.15).toFixed(2)}`, b.first && `text-indent:${b.first}mm`, b.rule && "border-bottom:1pt solid #000;padding-bottom:4pt", `margin:${b.before || 0}pt ${b.right ? b.right + "mm" : 0} ${b.after || 0}pt 0`]);
  const para = (b, tag) => `<${tag || "p"} class="${[b.bold && "b", b.keep && "kn", b.brk && "brk"].filter(Boolean).join(" ")}" style="${pStyle(b)}">${(b.role ? gaps : text)(b.text) || "<br>"}</${tag || "p"}>`;

  function table(b, tail) {
    const sum = b.widths.reduce((a, w) => a + w, 0), al = b.align || [];
    const cell = (tag, c, i, bare) => {
      const o = c && typeof c === "object" ? c : { t: c }, inner = o.ps ? o.ps.map((q) => `<div${q.b ? ' class="b"' : ""} style="${css([q.size && `font-size:${q.size}pt`, q.before && `margin-top:${q.before}pt`])}">${text(q.t)}</div>`).join("") : (b.marks ? gaps : text)(o.t);
      return `<${tag}${o.cs > 1 ? ` colspan="${o.cs}"` : ""}${o.rs > 1 ? ` rowspan="${o.rs}"` : ""} style="${css([tag === "td" && al[i] && al[i] !== "left" && `text-align:${al[i]}`, o.size && `font-size:${o.size}pt`, o.sh && `background:#${o.sh}`, b.gap && tag === "td" && `padding-top:${b.gap}pt`])}"${o.b ? ' class="b"' : ""}>${inner || (bare ? "<br>" : "")}</${tag}>`;
    };
    // у якій колонці стоїть клітинка: ті, що закрито сусідніми, у рядку пропущено
    const lines = (rows, tag) => {
      const open = Array(b.widths.length).fill(0);
      return rows.map((r, k) => {
        let i = 0;
        const bare = r.every((c) => !c);        // порожній рядок — теж рядок: інакше він сплющиться
        const cells = r.map((c) => { while (open[i] > 0) open[i++]--; const at = i, cs = (c && c.cs) || 1, rs = (c && c.rs) || 1; for (let k = 0; k < cs; k++) open[i++] = rs - 1; return cell(tag, c, at, bare && !at); });
        for (; i < open.length; i++) if (open[i] > 0) open[i]--;
        return `<tr${(r[0] && r[0].keep) || (tail && tag === "td" && k >= rows.length - b.tail) ? ' class="kn"' : ""}>${cells.join("")}</tr>`;
      }).join("");
    };
    const heads = b.head ? (Array.isArray(b.head[0]) ? b.head : [b.head]) : [];
    return `<table class="${[b.borders === false ? "nt" : "bt", b.gap && "ak", b.low && "lo", b.brk && "brk"].filter(Boolean).join(" ")}" style="font-size:${b.size || 11}pt"><colgroup>${b.widths.map((w) => `<col style="width:${((w / sum) * 100).toFixed(2)}%">`).join("")}</colgroup>` +
      (heads.length ? `<thead>${lines(heads, "th")}</thead>` : "") + `<tbody>${lines(b.rows, "td")}${tail ? `<tr><td class="out" colspan="${b.widths.length}">${tail}</td></tr>` : ""}</tbody></table>`;
  }
  const field = (o, name, label) => (o.edit ? ` contenteditable="true" spellcheck="true" lang="uk" role="textbox" aria-multiline="true" aria-label="${label}" data-edit="${name}"` : "");
  function blocks(list, o) {
    let out = "", open = false;
    for (let i = 0; i < list.length; i++) {
      const b = list[i], next = list[i + 1];
      if (open && b.role !== "body") { out += "</div>"; open = false; }
      if (b.role === "body") { if (!open) { out += `<div class="pb"${field(o, "body", "Текст документа")}>`; open = true; } out += para(b, "div"); }
      else if (b.role === "title") out += `<div class="pt"${field(o, "title", "Заголовок наказу")}>${para(b, "div")}</div>`;
      else if (b.type === "table") {
        const gap = b.tight || !next ? "" : "<p><br></p>";              // за таблицею — порожній абзац, як у файлі Word
        if (b.tail && next && next.type === "group") { out += table(b, gap + blocks(next.blocks, o)); i++; } else out += table(b) + gap;
      }
      else if (b.type === "sign") out += `<div class="sg" style="font-size:${b.size || 12}pt;margin-top:${b.before == null ? 18 : b.before}pt"><span>${esc(b.role)}</span><span>____________</span><span>${esc(b.name)}</span></div>`;
      else if (b.type === "group") out += `<section class="${["hf", b.cut && "cut", b.brk && "brk"].filter(Boolean).join(" ")}">${blocks(b.blocks, o)}</section>`;
      else out += para(b);
    }
    return out + (open ? "</div>" : "");
  }
  const html = (doc, o) => blocks(doc.blocks, o || {});
  // правлений текст: нерозривні пробіли — звичайні, порожні рядки в кінці — геть
  const read = (el) => (el.dataset.edit === "title" ? el.innerText.replace(/\s*\n\s*/g, " ") : el.innerText).replace(/\u00a0/g, " ").replace(/\r/g, "").split("\n").map((s) => s.replace(/[ \t]+$/, "")).join("\n").replace(/^\n+|\n+$/g, "");

  // чи вміє браузер власні колонтитули сторінки (Chrome і Edge від 131). Якщо ні, на полях він друкує свої: дату, назву й адресу сторінки
  const boxes = () => { const s = document.createElement("style"); s.textContent = '@page { @top-center { content: ""; } }'; document.head.appendChild(s); try { const r = s.sheet.cssRules[0]; return !!(r && r.cssRules && r.cssRules.length); } catch (e) { return false; } finally { s.remove(); } };
  // doc.one: кожен бланк (від розриву до розриву) — рівно один аркуш. Не вміщається з запасом — зменшуємо. Запас потрібен, бо шрифти й поля в різних браузерах і принтерах трохи різні
  const TALL = 240;                                              // мм: висота тексту на аркуші A4, не рахуючи полів
  function single(el, doc, m) {
    const parts = doc.blocks.reduce((a, b) => { if (b.brk || !a.length) a.push([]); a[a.length - 1].push(b.brk ? Object.assign({}, b, { brk: false }) : b); return a; }, []);
    el.innerHTML = `<div class="doc">${parts.map((l) => `<section class="one" style="padding:${m}"><div>${blocks(l, {})}</div></section>`).join("")}</div>`;
    el.classList.add("measure");
    for (const x of el.querySelectorAll(".one > div")) for (let z = 1; z > 0.7 && x.getBoundingClientRect().height > (TALL * 96) / 25.4; z -= 0.02) x.style.zoom = (z - 0.02).toFixed(2);
    el.classList.remove("measure");
  }
  function prepare(doc) {
    let st = document.getElementById("pageSize");
    if (!st) { st = document.createElement("style"); st.id = "pageSize"; document.head.appendChild(st); }
    const mm = doc.margins || [12, 10, 12, 18], m = mm.map((x) => x + "mm").join(" "), size = `size: A4 ${doc.landscape ? "landscape" : "portrait"};`, el = document.getElementById("print");
    // без полів сторінки браузеру ніде друкувати дату й адресу: поля робимо самі
    if (doc.one) { st.textContent = `@media print { @page { ${size} margin: 0; } }`; single(el, doc, m); return; }
    if (!boxes()) {
      st.textContent = `@media print { @page { ${size} margin: 0; } }`;
      el.innerHTML = `<table class="pgs"><thead><tr><td style="height:${mm[0]}mm"></td></tr></thead><tfoot><tr><td style="height:${mm[2]}mm"></td></tr></tfoot><tbody><tr><td style="padding:0 ${mm[1]}mm 0 ${mm[3]}mm"><div class="doc">${html(doc)}</div></td></tr></tbody></table>`;
      return;
    }
    // порожній рядок угорі й унизу (саме "", а не none) — щоб Chrome не друкував там свою дату, назву сторінки й адресу
    st.textContent = `@media print { @page { ${size} margin: ${m}; @top-center { content: ${doc.pageNum ? "counter(page)" : '""'}; font: 12pt "Times New Roman", serif; } @bottom-center { content: ""; } } @page :first { @top-center { content: ""; } } }`;
    el.innerHTML = `<div class="doc">${html(doc)}</div>`;
  }
  function print(doc) { prepare(doc); window.print(); }

  window.SekretarArkush = { html, read, print, prepare };
})();
