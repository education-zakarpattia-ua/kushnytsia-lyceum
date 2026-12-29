/*
 * Документ Word (.docx) без бібліотек: шапка з грифом «ЗАТВЕРДЖУЮ», заголовок, таблиці, підписи.
 * .docx — це ZIP-архів із кількох XML-файлів; тут архів без стиснення, цього досить для Word, LibreOffice і Google Документів.
 * Працює в браузері й у Node (для тестів).
 *
 * build({ landscape, margins: [угорі, праворуч, унизу, ліворуч] у мм (необов'язково), pageNum: true — номери сторінок із другої, угорі посередині, blocks: [
 *   { type: "head", left: [рядки], right: [рядки] }        — дві колонки без рамок (заклад | гриф «ЗАТВЕРДЖУЮ»)
 *   { type: "p", text, bold, size (пт), align: "left|center|right", before, after (пт), first — абзацний відступ, right — відступ праворуч (мм), line — міжрядковий інтервал, brk — з нової сторінки, rule — лінія під абзацом (бланк листа) }
 *   { type: "table", widths: [частки], head: [клітинки] | [[клітинки]] — кілька рядків, rows: [[клітинки]], size (пт), align: [вирівнювання колонок],
 *     pad (мм) — поля клітинок ліворуч і праворуч, va: "center" — посередині рядка, borders: false — без рамок, gap (пт) — відступ над рядками, tight — без порожнього абзацу після таблиці, brk }
 *     клітинка — текст або { t: текст, cs: на скільки колонок, rs: на скільки рядків, sh: заливка «EDEDED», b: жирний, size, keep: true — рядок лишається на одній сторінці з наступним } або { ps: [{ t, b, size, before }] } — кілька різних абзаців; клітинок, які закрито сусідніми, у рядку немає
 *   { type: "sign", role, name, size, before, end }         — «Посада ____________ Ім'я ПРІЗВИЩЕ»; end — ім'я біля правого поля (довге не перейде на новий рядок)
 *   { type: "group", blocks: [блоки], cut, half, brk }      — не ділити між сторінками (заголовок із таблицею); cut — лінія відрізу під ним; half — заввишки щонайменше стільки мм (пів аркуша)
 * ] }) → Uint8Array
 * Підписи наприкінці документа не лишаються на сторінці самі: разом із ними переходять два останні рядки таблиці (ending).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.ZaminyDocx = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const enc = new TextEncoder();
  const x = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");

  // ---------- ZIP (без стиснення) ----------
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
  function zip(files, when) {
    const d = when || new Date();
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    const parts = [], central = [];
    let offset = 0;
    for (const f of files) {
      const name = enc.encode(f.name), data = typeof f.data === "string" ? enc.encode(f.data) : f.data, crc = crc32(data);
      const lh = new Uint8Array(30 + name.length), v = new DataView(lh.buffer);
      v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint16(6, 0x0800, true); v.setUint16(8, 0, true);
      v.setUint16(10, time, true); v.setUint16(12, date, true); v.setUint32(14, crc, true); v.setUint32(18, data.length, true); v.setUint32(22, data.length, true);
      v.setUint16(26, name.length, true); v.setUint16(28, 0, true); lh.set(name, 30);
      const ch = new Uint8Array(46 + name.length), w = new DataView(ch.buffer);
      w.setUint32(0, 0x02014b50, true); w.setUint16(4, 20, true); w.setUint16(6, 20, true); w.setUint16(8, 0x0800, true); w.setUint16(10, 0, true);
      w.setUint16(12, time, true); w.setUint16(14, date, true); w.setUint32(16, crc, true); w.setUint32(20, data.length, true); w.setUint32(24, data.length, true);
      w.setUint16(28, name.length, true); w.setUint32(42, offset, true); ch.set(name, 46);
      parts.push(lh, data); central.push(ch);
      offset += lh.length + data.length;
    }
    const cd = central.reduce((s, c) => s + c.length, 0), end = new Uint8Array(22), e = new DataView(end.buffer);
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, cd, true); e.setUint32(16, offset, true);
    const out = new Uint8Array(offset + cd + 22);
    let p = 0;
    for (const a of [...parts, ...central, end]) { out.set(a, p); p += a.length; }
    return out;
  }

  // ---------- WordprocessingML ----------
  const tw = (pt) => Math.round(pt * 20), mm = (v) => Math.round(v * 56.693);
  function runs(text, o) {
    const pr = (o.bold ? "<w:b/><w:bCs/>" : "") + (o.italic ? "<w:i/>" : "") + (o.size ? `<w:sz w:val="${Math.round(o.size * 2)}"/><w:szCs w:val="${Math.round(o.size * 2)}"/>` : "");
    return `<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ""}${String(text == null ? "" : text).split("\n").map((line, i) => (i ? "<w:br/>" : "") + `<w:t xml:space="preserve">${x(line)}</w:t>`).join("")}</w:r>`;
  }
  function para(text, o) {
    o = o || {};
    // порядок — як вимагає схема Word: keepNext, pageBreakBefore, pBdr, tabs, spacing, ind, jc, rPr (шрифт порожнього абзацу — інакше рядок таблиці вищий)
    const sz = o.size ? Math.round(o.size * 2) : 0;
    const ppr = (o.keep ? "<w:keepNext/>" : "") + (o.brk ? "<w:pageBreakBefore/>" : "") + (o.rule ? '<w:pBdr><w:bottom w:val="single" w:sz="8" w:space="4" w:color="000000"/></w:pBdr>' : "") + (o.tabs || "") + (o.before || o.after || o.line ? `<w:spacing w:before="${tw(o.before || 0)}" w:after="${tw(o.after || 0)}"${o.line ? ` w:line="${Math.round(o.line * 240)}" w:lineRule="auto"` : ""}/>` : "") +
      (o.first || o.right ? `<w:ind${o.right ? ` w:right="${mm(o.right)}"` : ""}${o.first ? ` w:firstLine="${mm(o.first)}"` : ""}/>` : "") +
      (o.align && o.align !== "left" ? `<w:jc w:val="${o.align === "right" ? "right" : o.align === "center" ? "center" : "both"}"/>` : "") + (sz ? `<w:rPr><w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/></w:rPr>` : "");
    return `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ""}${o.raw || runs(text, o)}</w:p>`;
  }
  const BORDERS = (sz) => `<w:tblBorders>${["top", "left", "bottom", "right", "insideH", "insideV"].map((b) => `<w:${b} w:val="${sz ? "single" : "nil"}" w:sz="${sz || 0}" w:space="0" w:color="000000"/>`).join("")}</w:tblBorders>`;
  function table(t, width) {
    const sum = t.widths.reduce((a, b) => a + b, 0), cols = t.widths.map((w) => Math.floor((w / sum) * width));
    const size = t.size || 10, al = t.align || [], pad = t.pad == null ? 57 : Math.round(t.pad * 56.7), N = cols.length;
    const cell = (c, i, cs, vm, head, keep, brk) => {
      const o = c && typeof c === "object" ? c : { t: c }, sh = o.sh || (head ? "E7E7E7" : "");
      return `<w:tc><w:tcPr><w:tcW w:w="${cols.slice(i, i + cs).reduce((a, b) => a + b, 0)}" w:type="dxa"/>${cs > 1 ? `<w:gridSpan w:val="${cs}"/>` : ""}${vm ? `<w:vMerge${vm === "start" ? ' w:val="restart"' : ""}/>` : ""}${sh ? `<w:shd w:val="clear" w:color="auto" w:fill="${sh}"/>` : ""}<w:vAlign w:val="${head || t.va === "center" ? "center" : "top"}"/></w:tcPr>${(o.ps || [o]).map((q, k) => para(vm === "go" ? "" : q.t, { size: q.size || size, bold: head || q.b, align: head ? "center" : al[i], keep, before: head ? 0 : k || o.ps ? q.before : t.gap, brk: brk && !k })).join("")}</w:tc>`;
    };
    // рядки з об'єднаними клітинками: у Word закриті зверху клітинки пишуть окремо (vMerge)
    const lines = (rows, head, keep) => {
      const open = Array(N).fill(null); // { left: скільки ще рядків, cs }
      return rows.map((r, k) => {
        const cells = [], q = [...r];
        let tied = false;
        for (let i = 0; i < N;) {
          if (open[i]) { const x = open[i]; if (--x.left) tied = true; else open[i] = null; cells.push([null, i, x.cs, "go"]); i += x.cs; continue; }
          const c = q.length ? q.shift() : "", cs = (c && c.cs) || 1, rs = (c && c.rs) || 1;
          if (rs > 1) { open[i] = { left: rs - 1, cs }; tied = true; }
          if (c && c.keep) tied = true;
          cells.push([c, i, cs, rs > 1 ? "start" : ""]);
          i += cs;
        }
        return `<w:tr><w:trPr><w:cantSplit/>${head ? "<w:tblHeader/>" : ""}</w:trPr>${cells.map(([c, i, cs, vm], j) => cell(c, i, cs, vm, head, tied || keep(k), t.brk && !k && !j && (head || !t.head))).join("")}</w:tr>`;
      }).join("");
    };
    const heads = t.head ? (Array.isArray(t.head[0]) ? t.head : [t.head]) : [];
    return `<w:tbl><w:tblPr><w:tblW w:w="${width}" w:type="dxa"/>${BORDERS(t.borders === false ? 0 : 4)}<w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="${pad}" w:type="dxa"/><w:right w:w="${pad}" w:type="dxa"/></w:tblCellMar></w:tblPr>` +
      `<w:tblGrid>${cols.map((c) => `<w:gridCol w:w="${c}"/>`).join("")}</w:tblGrid>${lines(heads, true, () => t.keep)}${lines(t.rows, false, (i) => (t.keep && (i < t.rows.length - 1 || !t.last)) || i >= t.rows.length - (t.tail || 0))}</w:tbl>`;
  }
  function head(h, width) {
    const left = Math.round(width * 0.55), right = width - left;
    const col = (lines, w, al) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/></w:tcPr>${(lines.length ? lines : [""]).map((l, i) => para(typeof l === "string" ? l : l.text, { bold: typeof l === "object" && l.bold, size: 12, align: al, after: i === lines.length - 1 ? 0 : 1 })).join("")}</w:tc>`;
    return `<w:tbl><w:tblPr><w:tblW w:w="${width}" w:type="dxa"/>${BORDERS(0)}<w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid><w:gridCol w:w="${left}"/><w:gridCol w:w="${right}"/></w:tblGrid>` +
      `<w:tr>${col(h.left || [], left, "left")}${col(h.right || [], right, "left")}</w:tr></w:tbl>`;
  }
  function sign(sg, width) {
    // посада зліва, риска для підпису й ім'я — на табуляціях праворуч
    const p1 = Math.round(width * (sg.end ? 0.45 : 0.62)), p2 = sg.end ? width : Math.round(width * 0.8);
    const size = sg.size || 12;
    return para("", { before: sg.before == null ? 18 : sg.before, keep: sg.keep, tabs: `<w:tabs><w:tab w:val="left" w:pos="${p1}"/><w:tab w:val="${sg.end ? "right" : "left"}" w:pos="${p2}"/></w:tabs>`,
      raw: runs(sg.role || "", { size }) + "<w:r><w:tab/></w:r>" + runs("____________", { size }) + "<w:r><w:tab/></w:r>" + runs(sg.name || "", { size }) });
  }

  // останні блоки — підписи й примітки перед ними — тримаються разом (keep), а з таблиці перед ними — два останні рядки (tail)
  function ending(blocks) {
    const out = blocks.slice();
    let i = out.length - 1;
    if (i < 0 || out[i].type !== "sign") return out;
    for (; i >= 0 && (out[i].type === "sign" || out[i].type === "p"); i--) if (i < out.length - 1) out[i] = Object.assign({}, out[i], { keep: true });
    if (i >= 0 && out[i].type === "table") out[i] = Object.assign({}, out[i], { tail: 2 });
    return out;
  }
  function build(doc) {
    const land = !!doc.landscape;
    const W = land ? 16838 : 11906, H = land ? 11906 : 16838, [MT, MR, MB, ML] = doc.margins ? doc.margins.map(mm) : [850, 567, 850, 1134];
    const width = W - ML - MR;
    // пів аркуша — рядок таблиці з найменшою висотою, тож лінія відрізу завжди посередині
    const half = (b) => (b.brk ? para("", { size: 1, brk: true }) : "") + `<w:tbl><w:tblPr><w:tblW w:w="${width}" w:type="dxa"/>${BORDERS(0)}<w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid><w:gridCol w:w="${width}"/></w:tblGrid>` +
      `<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="${mm(b.half)}" w:hRule="atLeast"/></w:trPr><w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/>${b.cut ? '<w:tcBorders><w:bottom w:val="dashed" w:sz="4" w:space="0" w:color="777777"/></w:tcBorders>' : ""}</w:tcPr>${b.blocks.map(block).join("")}</w:tc></w:tr></w:tbl>${para("", { size: 6 })}`;
    const block = (b) => {
      if (b.type === "head") return head(b, width) + para("", { after: 4 });
      if (b.type === "table") return table(b, width) + (b.tight ? "" : para("", { keep: (b.keep && !b.last) || b.tail }));
      if (b.type === "sign") return sign(b, width);
      if (b.type === "group" && b.half) return half(b);
      // «не відривати від наступного» в усіх рядках групи, крім останнього
      if (b.type === "group") return b.blocks.map((x, i) => block(Object.assign({}, x, { keep: true, last: i === b.blocks.length - 1 }, b.brk && !i ? { brk: true } : {}))).join("") + (b.cut ? para("- ".repeat(66).trim(), { size: 9, align: "center", before: 6, after: 10 }) : "");
      return para(b.text, b);
    };
    const body = ending(doc.blocks || []).map(block).join("");
    const num = doc.pageNum ? { ref: '<w:headerReference w:type="default" r:id="rId2"/>', first: "<w:titlePg/>" } : { ref: "", first: "" }; // на першій сторінці номера немає
    const sect = `<w:sectPr>${num.ref}<w:pgSz w:w="${W}" w:h="${H}"${land ? ' w:orient="landscape"' : ""}/><w:pgMar w:top="${MT}" w:right="${MR}" w:bottom="${MB}" w:left="${ML}" w:header="425" w:footer="425" w:gutter="0"/>${num.first}</w:sectPr>`;
    const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
    const document = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document ${NS}${doc.pageNum ? ' xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"' : ""}><w:body>${body}${sect}</w:body></w:document>`;
    const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman" w:eastAsia="Times New Roman" w:cs="Times New Roman"/><w:sz w:val="24"/><w:szCs w:val="24"/><w:lang w:val="uk-UA" w:eastAsia="uk-UA" w:bidi="ar-SA"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>` +
      `<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style><w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style></w:styles>`;
    const header = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:hdr ${NS}><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>2</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:hdr>`;
    const now = new Date().toISOString().replace(/\.\d+Z$/, "Z");
    const core = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${x(doc.title || "")}</dc:title><dc:language>uk-UA</dc:language><dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified></cp:coreProperties>`;
    return zip([
      { name: "[Content_Types].xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>${doc.pageNum ? '<Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/>' : ""}<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>` },
      { name: "_rels/.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>` },
      { name: "word/_rels/document.xml.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>${doc.pageNum ? '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>' : ""}</Relationships>` },
      { name: "word/document.xml", data: document },
      { name: "word/styles.xml", data: styles },
      ...(doc.pageNum ? [{ name: "word/header1.xml", data: header }] : []),
      { name: "docProps/core.xml", data: core },
    ]);
  }

  return { build, ending, zip, crc32 };
});
