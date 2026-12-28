/*
 * Аркуш документа на екрані й на папері: ті самі блоки, з яких docx.js складає файл Word (опис блоків — у docx.js).
 * html(doc, { edit }) — розмітка аркуша; з edit заголовок (role: "title") і текст (role: "body") правлять просто на аркуші; незаповнене в них і в таблиці з marks — жовтим
 * read(елемент)       — правлений текст: рядок на абзац (заголовок — завжди один рядок)
 * print(doc)          — надрукувати: поля аркуша, номери сторінок із другої, без дати й адреси сайту, які браузер дописує на полях сам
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

  function table(b) {
    const sum = b.widths.reduce((a, w) => a + w, 0), al = b.align || [];
    const cell = (tag, c, i) => {
      const o = c && typeof c === "object" ? c : { t: c };
      return `<${tag} style="${css([tag === "td" && al[i] && al[i] !== "left" && `text-align:${al[i]}`, o.size && `font-size:${o.size}pt`, b.gap && tag === "td" && `padding-top:${b.gap}pt`])}"${o.b ? ' class="b"' : ""}>${(b.marks ? gaps : text)(o.t)}</${tag}>`;
    };
    return `<table class="${[b.borders === false ? "nt" : "bt", b.gap && "ak", b.brk && "brk"].filter(Boolean).join(" ")}" style="font-size:${b.size || 11}pt"><colgroup>${b.widths.map((w) => `<col style="width:${((w / sum) * 100).toFixed(2)}%">`).join("")}</colgroup>` +
      (b.head ? `<thead><tr>${b.head.map((c, i) => cell("th", c, i)).join("")}</tr></thead>` : "") + `<tbody>${b.rows.map((r) => `<tr>${r.map((c, i) => cell("td", c, i)).join("")}</tr>`).join("")}</tbody></table>`;
  }
  const field = (o, name, label) => (o.edit ? ` contenteditable="true" spellcheck="true" lang="uk" role="textbox" aria-multiline="true" aria-label="${label}" data-edit="${name}"` : "");
  function blocks(list, o) {
    let out = "", open = false;
    for (const b of list) {
      if (open && b.role !== "body") { out += "</div>"; open = false; }
      if (b.role === "body") { if (!open) { out += `<div class="pb"${field(o, "body", "Текст документа")}>`; open = true; } out += para(b, "div"); }
      else if (b.role === "title") out += `<div class="pt"${field(o, "title", "Заголовок наказу")}>${para(b, "div")}</div>`;
      else if (b.type === "table") out += table(b);
      else if (b.type === "sign") out += `<div class="sg" style="font-size:${b.size || 12}pt;margin-top:${b.before == null ? 18 : b.before}pt"><span>${esc(b.role)}</span><span>____________</span><span>${esc(b.name)}</span></div>`;
      else if (b.type === "group") out += `<section class="${["hf", b.cut && "cut", b.brk && "brk"].filter(Boolean).join(" ")}">${blocks(b.blocks, o)}</section>`;
      else out += para(b);
    }
    return out + (open ? "</div>" : "");
  }
  const html = (doc, o) => blocks(doc.blocks, o || {});
  // правлений текст: нерозривні пробіли — звичайні, порожні рядки в кінці — геть
  const read = (el) => (el.dataset.edit === "title" ? el.innerText.replace(/\s*\n\s*/g, " ") : el.innerText).replace(/\u00a0/g, " ").replace(/\r/g, "").split("\n").map((s) => s.replace(/[ \t]+$/, "")).join("\n").replace(/^\n+|\n+$/g, "");

  function prepare(doc) {
    let st = document.getElementById("pageSize");
    if (!st) { st = document.createElement("style"); st.id = "pageSize"; document.head.appendChild(st); }
    const m = (doc.margins || [12, 10, 12, 18]).map((x) => x + "mm").join(" ");
    // порожній рядок угорі й унизу (саме "", а не none) — щоб Chrome не друкував там свою дату, назву сторінки й адресу
    st.textContent = `@media print { @page { size: A4 ${doc.landscape ? "landscape" : "portrait"}; margin: ${m}; @top-center { content: ${doc.pageNum ? "counter(page)" : '""'}; font: 12pt "Times New Roman", serif; } @bottom-center { content: ""; } } @page :first { @top-center { content: ""; } } }`;
    document.getElementById("print").innerHTML = `<div class="doc">${html(doc)}</div>`;
  }
  function print(doc) { prepare(doc); window.print(); }

  window.SekretarArkush = { html, read, print, prepare };
})();
