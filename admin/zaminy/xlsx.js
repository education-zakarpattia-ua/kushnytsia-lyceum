/*
 * Книга Excel (.xlsx) без бібліотек: кілька аркушів, рамки, заливка, об'єднані клітинки, готові налаштування друку на A4.
 * Архів пакує docx.js (ZaminyDocx.zip). Працює в браузері й у Node (для тестів).
 *
 * build({ sheets: [{
 *   name, landscape, widths: [ширина колонок у символах], rows: [[клітинки]],
 *   merges: [[рядок1, колонка1, рядок2, колонка2]] (з 1), freeze: [рядків, колонок] — не прокручувати, repeat: [рядок1, рядок2] — повторювати на кожній сторінці
 * }] }) → Uint8Array
 * Клітинка — число, текст або { v, b: жирний, a: "center" | "right", f: заливка «E7E7E7», br: рамка, w: переносити рядки, sz: розмір шрифту }.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./docx.js"));
  else root.ZaminyXlsx = factory(root.ZaminyDocx);
})(typeof self !== "undefined" ? self : this, function (Docx) {
  "use strict";
  const x = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
  const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n', MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main", REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", PKG = "http://schemas.openxmlformats.org/package/2006";
  const col = (n) => { let s = ""; for (; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s; return s; };
  // назва аркуша: до 31 символу, без \ / ? * [ ] :
  const sheetName = (s, i) => String(s || "").replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 31) || "Аркуш " + (i + 1);

  function build(book) {
    const fonts = [], fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'], xfs = [];
    const idx = (list, v) => { const i = list.indexOf(v); return i < 0 ? list.push(v) - 1 : i; };
    const font = (b, sz) => idx(fonts, `<font>${b ? "<b/>" : ""}<sz val="${sz || 11}"/><name val="Times New Roman"/><family val="1"/></font>`);
    const style = (c) => {
      const f = font(c.b, c.sz), fl = c.f ? idx(fills, `<fill><patternFill patternType="solid"><fgColor rgb="FF${c.f}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
      return idx(xfs, `<xf numFmtId="0" fontId="${f}" fillId="${fl}" borderId="${c.br ? 1 : 0}" xfId="0" applyFont="1"${fl ? ' applyFill="1"' : ""}${c.br ? ' applyBorder="1"' : ""} applyAlignment="1"><alignment${c.a ? ` horizontal="${c.a}"` : ""} vertical="center"${c.w ? ' wrapText="1"' : ""}/></xf>`);
    };
    font(false, 11);
    style({}); // стиль 0 — звичайна клітинка
    const sheet = (s) => {
      const rows = s.rows.map((r, i) => {
        const cells = r.map((c, k) => {
          const o = c && typeof c === "object" ? c : { v: c }, st = ` s="${style(o)}"`, at = `r="${col(k + 1)}${i + 1}"`;
          if (typeof o.v === "number" && isFinite(o.v)) return `<c ${at}${st}><v>${o.v}</v></c>`;
          return o.v == null || o.v === "" ? (o.br || o.f ? `<c ${at}${st}/>` : "") : `<c ${at}${st} t="inlineStr"><is><t xml:space="preserve">${x(o.v)}</t></is></c>`;
        }).join("");
        return cells ? `<row r="${i + 1}">${cells}</row>` : "";
      }).join("");
      const [fr, fc] = s.freeze || [0, 0], last = Math.max(1, ...s.rows.map((r) => r.length));
      const pane = fr || fc ? `<pane${fc ? ` xSplit="${fc}"` : ""}${fr ? ` ySplit="${fr}"` : ""} topLeftCell="${col(fc + 1)}${fr + 1}" activePane="${fr && fc ? "bottomRight" : fr ? "bottomLeft" : "topRight"}" state="frozen"/>` : "";
      return `${HEAD}<worksheet xmlns="${MAIN}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:${col(last)}${Math.max(1, s.rows.length)}"/><sheetViews><sheetView workbookViewId="0">${pane}</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>` +
        (s.widths ? `<cols>${s.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("")}</cols>` : "") + `<sheetData>${rows}</sheetData>` +
        ((s.merges || []).length ? `<mergeCells count="${s.merges.length}">${s.merges.map(([a, b, c, d]) => `<mergeCell ref="${col(b)}${a}:${col(d)}${c}"/>`).join("")}</mergeCells>` : "") +
        `<pageMargins left="0.7" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="${s.landscape ? "landscape" : "portrait"}" fitToWidth="1" fitToHeight="0"/></worksheet>`;
    };
    const names = book.sheets.map((s, i) => sheetName(s.name, i)), sheets = book.sheets.map(sheet);
    const titles = book.sheets.map((s, i) => (s.repeat ? `<definedName name="_xlnm.Print_Titles" localSheetId="${i}">'${x(names[i]).replace(/'/g, "''")}'!$${s.repeat[0]}:$${s.repeat[1]}</definedName>` : "")).join("");
    const line = (n) => `<${n} style="thin"><color indexed="64"/></${n}>`;
    return Docx.zip([
      { name: "[Content_Types].xml", data: `${HEAD}<Types xmlns="${PKG}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("")}</Types>` },
      { name: "_rels/.rels", data: `${HEAD}<Relationships xmlns="${PKG}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>` },
      { name: "xl/workbook.xml", data: `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>${names.map((n, i) => `<sheet name="${x(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets>${titles ? `<definedNames>${titles}</definedNames>` : ""}</workbook>` },
      { name: "xl/_rels/workbook.xml.rels", data: `${HEAD}<Relationships xmlns="${PKG}/relationships">${names.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}<Relationship Id="rId${names.length + 1}" Type="${REL}/styles" Target="styles.xml"/></Relationships>` },
      { name: "xl/styles.xml", data: `${HEAD}<styleSheet xmlns="${MAIN}"><fonts count="${fonts.length}">${fonts.join("")}</fonts><fills count="${fills.length}">${fills.join("")}</fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border>${["left", "right", "top", "bottom"].map(line).join("")}<diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join("")}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>` },
      ...sheets.map((data, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data })),
    ]);
  }

  return { build };
});
