/* ============================================================
   零依赖 Excel / CSV 表格解析器（浏览器端）
   支持 .xlsx 与 .csv / .txt(UTF-8 BOM)，xlsx 使用原生解压
   ============================================================ */
(function (global) {
  "use strict";

  var enc = new TextDecoder("utf-8");

  function colIndex(ref) {
    var m = /^([A-Z]+)/i.exec(ref || "");
    if (!m) return -1;
    var n = 0;
    var s = m[1].toUpperCase();
    for (var i = 0; i < s.length; i++) n = n * 26 + (s.charCodeAt(i) - 64);
    return n - 1;
  }

  function parseCsv(text) {
    text = text.replace(/^\uFEFF/, "");
    var rows = [], row = [], field = "", quoted = false;
    for (var i = 0; i < text.length; i++) {
      var ch = text[i];
      if (quoted) {
        if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
        else if (ch === '"') quoted = false;
        else field += ch;
      } else if (ch === '"') {
        quoted = true;
      } else if (ch === "," || ch === "\t") {
        row.push(field.trim()); field = "";
      } else if (ch === "\r") {
        // ignore
      } else if (ch === "\n") {
        row.push(field.trim()); rows.push(row); row = []; field = "";
      } else {
        field += ch;
      }
    }
    if (field.length || row.length) { row.push(field.trim()); rows.push(row); }
    return rows.filter(function (r) { return r.some(function (v) { return v !== ""; }); });
  }

  async function inflateRaw(bytes) {
    if (typeof DecompressionStream === "undefined") {
      throw new Error("当前浏览器不支持解压 .xlsx，请将 Excel 另存为 CSV（UTF-8）后导入");
    }
    var ds = new DecompressionStream("deflate-raw");
    var stream = new Blob([bytes]).stream().pipeThrough(ds);
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  function readZipEntries(bytes) {
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var eocd = -1;
    for (var i = bytes.length - 22; i >= Math.max(0, bytes.length - 65558); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error("Excel 文件结构无效（未找到 ZIP 目录）");
    var count = dv.getUint16(eocd + 10, true);
    var cdOffset = dv.getUint32(eocd + 16, true);
    var entries = {};
    var p = cdOffset;
    for (var n = 0; n < count; n++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      var method = dv.getUint16(p + 10, true);
      var compSize = dv.getUint32(p + 20, true);
      var nameLen = dv.getUint16(p + 28, true);
      var extraLen = dv.getUint16(p + 30, true);
      var commentLen = dv.getUint16(p + 32, true);
      var localOff = dv.getUint32(p + 42, true);
      var name = enc.decode(bytes.subarray(p + 46, p + 46 + nameLen));
      var lNameLen = dv.getUint16(localOff + 26, true);
      var lExtraLen = dv.getUint16(localOff + 28, true);
      var dataStart = localOff + 30 + lNameLen + lExtraLen;
      entries[name] = {
        method: method,
        data: bytes.subarray(dataStart, dataStart + compSize)
      };
      p += 46 + nameLen + extraLen + commentLen;
    }
    return entries;
  }

  async function entryText(entries, name) {
    var e = entries[name];
    if (!e) return null;
    var data = e.method === 8 ? await inflateRaw(e.data) : e.data;
    return enc.decode(data);
  }

  function xmlNodes(xml, tag) {
    var doc = new DOMParser().parseFromString(xml, "application/xml");
    if (doc.querySelector("parsererror")) throw new Error("Excel XML 解析失败");
    return Array.prototype.slice.call(doc.getElementsByTagName(tag));
  }

  async function parseXlsx(bytes) {
    var entries = readZipEntries(bytes);
    var shared = [];
    var ssXml = await entryText(entries, "xl/sharedStrings.xml");
    if (ssXml) {
      xmlNodes(ssXml, "si").forEach(function (si) {
        var parts = Array.prototype.slice.call(si.getElementsByTagName("t"))
          .map(function (t) { return t.textContent || ""; });
        shared.push(parts.join(""));
      });
    }

    var sheetPath = "xl/worksheets/sheet1.xml";
    if (!entries[sheetPath]) {
      var wbXml = await entryText(entries, "xl/workbook.xml");
      var relsXml = await entryText(entries, "xl/_rels/workbook.xml.rels");
      if (wbXml && relsXml) {
        var firstSheet = xmlNodes(wbXml, "sheet")[0];
        var rid = firstSheet && firstSheet.getAttribute("r:id");
        var rels = xmlNodes(relsXml, "Relationship");
        for (var i = 0; i < rels.length; i++) {
          if (rels[i].getAttribute("Id") === rid) {
            var target = rels[i].getAttribute("Target") || "";
            sheetPath = target.charAt(0) === "/" ? target.slice(1) : "xl/" + target.replace(/^\.\//, "");
            break;
          }
        }
      }
    }
    var sheetXml = await entryText(entries, sheetPath);
    if (!sheetXml) throw new Error("未找到 Excel 工作表内容");

    var rows = [];
    xmlNodes(sheetXml, "row").forEach(function (rowEl) {
      var cells = Array.prototype.slice.call(rowEl.getElementsByTagName("c"));
      if (!cells.length) return;
      var arr = [];
      cells.forEach(function (c) {
        var idx = colIndex(c.getAttribute("r"));
        if (idx < 0) return;
        var t = c.getAttribute("t") || "";
        var val = "";
        if (t === "inlineStr") {
          var ts = Array.prototype.slice.call(c.getElementsByTagName("t"));
          val = ts.map(function (x) { return x.textContent || ""; }).join("");
        } else {
          var v = c.getElementsByTagName("v")[0];
          if (v) {
            val = v.textContent || "";
            if (t === "s") val = shared[Number(val)] != null ? shared[Number(val)] : "";
          }
        }
        arr[idx] = String(val).trim();
      });
      for (var k = 0; k < arr.length; k++) if (arr[k] == null) arr[k] = "";
      if (arr.some(function (v) { return v !== ""; })) rows.push(arr);
    });
    return rows;
  }

  async function parseFile(file) {
    var name = (file.name || "").toLowerCase();
    if (/\.(csv|txt)$/.test(name)) {
      return parseCsv(await file.text());
    }
    if (/\.xlsx$/.test(name)) {
      return parseXlsx(new Uint8Array(await file.arrayBuffer()));
    }
    throw new Error("仅支持 .xlsx 或 .csv 文件，请先下载 Excel 模板填写后上传");
  }

  global.PortalSheet = { parseFile: parseFile, parseCsv: parseCsv, parseXlsx: parseXlsx };
})(window);
