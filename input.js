(() => {
  "use strict";

  function parseText(text) {
    const cards = [];
    const errors = [];
    text.split(/\r\n|\r|\n/).forEach((line, index) => {
      if (!line.trim()) return;
      const columns = line.split(line.includes("\t") ? "\t" : "｜");
      const row = index + 1;
      if (columns.length > 2) {
        errors.push(`${row}行目は3列以上あります。問題と答えの2列にしてください。`);
        return;
      }
      const question = columns[0].trim();
      const answer = (columns[1] || "").trim();
      if (!question) {
        if (answer) errors.push(`${row}行目に問題を入力してください。`);
        return;
      }
      cards.push({ question, answer });
    });
    return { cards, errors };
  }

  function spreadsheetRowText(columns) {
    if (columns.length === 1 && columns[0].includes("｜")) {
      return columns[0] + "\t";
    }
    return columns.join("\t");
  }

  function clipboardNodeText(node) {
    if (node.nodeType === 3) {
      const value = node.nodeValue;
      // Ignore indentation between formatting tags in spreadsheet HTML.
      return /[\r\n]/.test(value) && !value.trim() ? "" : value;
    }
    if (node.nodeType !== 1) return "";
    if (node.tagName === "BR") return "\n";
    if (["SCRIPT", "STYLE", "TEMPLATE"].includes(node.tagName)) return "";
    const value = Array.from(node.childNodes, clipboardNodeText).join("");
    return ["DIV", "P", "LI"].includes(node.tagName) ? "\n" + value + "\n" : value;
  }

  function readClipboard(dataTransfer) {
    const html = dataTransfer?.getData("text/html");
    if (!html) return null;
    // Template contents stay in an inert document and are never mounted.
    const template = document.createElement("template");
    template.innerHTML = html;
    const tables = template.content.querySelectorAll("table");
    if (!tables.length) return null;
    if (tables.length > 1) throw new Error("一度に1つの表を選んでコピーしてください。");
    const rows = Array.from(tables[0].rows);
    if (!rows.length) return null;
    return rows.map((row, rowIndex) => {
      const columns = Array.from(row.cells, (cell, columnIndex) => {
        const location = `コピー範囲の${rowIndex + 1}行${columnIndex + 1}列目`;
        if (cell.colSpan !== 1 || cell.rowSpan !== 1) {
          throw new Error(`${location}に結合セルがあります。結合を解除してコピーしてください。`);
        }
        const value = Array.from(cell.childNodes, clipboardNodeText).join("").trim();
        if (/[\r\n\t]/.test(value) || (value && cell.querySelector("br"))) {
          throw new Error(`${location}のセル内に改行またはタブがあります。1つの項目を1行で入力してください。`);
        }
        return value;
      });
      return spreadsheetRowText(columns);
    }).join("\n");
  }

  function sheetText(sheet, skipHeader, xlsx) {
    const rows = [];
    // Work from actual cells. Entire columns sometimes have formatting but no data.
    for (const [address, cell] of Object.entries(sheet)) {
      if (address.startsWith("!")) continue;
      const { r, c } = xlsx.utils.decode_cell(address);
      if (skipHeader && r === 0) continue;
      if (cell.t === "e") {
        throw new Error(`セル ${address} の計算エラーを直して、もう一度開いてください。`);
      }
      if (cell.f && (cell.v == null || cell.t === "z")) {
        throw new Error(`セル ${address} の計算結果がありません。Excelで再計算して保存するか、値として貼り付けてください。`);
      }
      if (cell.t === "z" || cell.v == null) continue;
      const value = cell.w ?? xlsx.utils.format_cell(cell);
      if (!value.trim()) continue;
      if (c > 1) {
        throw new Error(`セル ${address} にデータがあります。A列に問題、B列に答えを置き、C列以降を空にしてください。`);
      }
      if (/[\r\n\t]/.test(value)) {
        throw new Error(`セル ${address} の中に改行またはタブがあります。1つの項目を1行で入力してください。`);
      }
      if (!rows[r]) rows[r] = ["", ""];
      rows[r][c] = value;
    }

    // A literal "｜" in an Excel question needs a tab to retain its column boundary.
    // Sparse row indices, including an omitted header, keep diagnostics aligned with Excel.
    return rows.map(([question, answer]) =>
      spreadsheetRowText(answer ? [question, answer] : [question])
    ).join("\n");
  }

  function isWorkbook(bytes) {
    const zip = bytes[0] === 0x50 && bytes[1] === 0x4b;
    const ole = bytes[0] === 0xd0 && bytes[1] === 0xcf && bytes[2] === 0x11 && bytes[3] === 0xe0;
    const oldBiff = bytes[0] === 0x09 && [0, 2, 4, 8].includes(bytes[1]);
    return zip || ole || oldBiff;
  }

  async function openWorkbook(file) {
    if (!/\.xlsx?$/i.test(file.name)) {
      throw new Error("Excelブック（.xlsx または .xls）を選んでください。");
    }
    const xlsx = window.XLSX;
    if (!xlsx) throw new Error("Excelの読み込み機能を開けません。ページを読み込み直してください。");
    let book;
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (!isWorkbook(bytes)) throw new Error("Invalid workbook");
      book = xlsx.read(bytes, { type: "array", sheetStubs: true, cellHTML: false });
    } catch {
      throw new Error("Excelブックを読み込めません。Excelで開き、パスワードを解除した .xlsx または .xls 形式で保存してください。");
    }
    const sheetNames = book.SheetNames.filter((name, index) =>
      !book.Workbook?.Sheets?.[index]?.Hidden &&
      book.Sheets[name] && !book.Sheets[name]["!type"]
    );
    if (!sheetNames.length) throw new Error("表示中のワークシートがありません。Excelで教材のシートを表示して保存してください。");
    return {
      sheetNames,
      toText(name, skipHeader = false) {
        if (!sheetNames.includes(name)) throw new Error("教材が入っているシートを選んでください。");
        return sheetText(book.Sheets[name], skipHeader, xlsx);
      }
    };
  }

  window.CardInput = { parseText, readClipboard, openWorkbook };
})();
