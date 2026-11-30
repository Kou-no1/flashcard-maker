(() => {
  "use strict";

  const byId = id => document.getElementById(id);
  const source = byId("source-input");
  const start = byId("start");
  const sheet = byId("sheet");
  const skipHeader = byId("skip-header");
  const importButton = byId("import-sheet");
  const tabs = [byId("text-tab"), byId("excel-tab")];
  const samples = {
    kanji: "湖｜みずうみ\n港｜みなと\n泳ぐ｜およぐ",
    math: "7 × 6｜42\n7 × 7｜49\n7 × 8｜56\n7 × 9｜63",
    places: "北海道\n青森県\n岩手県\n宮城県",
    science: "水が氷になる温度は？｜0℃\n植物が根から吸い上げるものは？｜水\n方位磁針のN極が指す方位は？｜北",
  };
  let deck = { cards: [], errors: [] };
  let previewIndex = 0;
  let mode = "text";
  let workbook = null;
  let pending = null;
  let fileVersion = 0;
  let excelLibrary;

  function renderPreview() {
    const cards = mode === "excel" ? pending?.parsed.cards || [] : deck.cards;
    previewIndex = Math.min(Math.max(previewIndex, 0), Math.max(0, cards.length - 1));
    const card = cards[previewIndex] || { question: "湖", answer: "みずうみ" };
    const question = byId("preview-question");
    question.textContent = card.question;
    question.title = card.question;
    const length = Array.from(card.question).length;
    question.style.fontSize = length < 4 ? "clamp(2.7rem, 4.8vw, 4rem)"
      : length < 10 ? "1.95rem" : length < 22 ? "1.35rem" : "1.03rem";
    byId("preview-answer").textContent = card.answer;
    byId("preview-answer").title = card.answer;
    byId("preview-answer").hidden = !card.answer;
    byId("preview-type").textContent = cards.length ? "問題" : "入力例";
    byId("preview-position").textContent = cards.length ? (previewIndex + 1) + " / " + cards.length : "入力例を表示中";
    byId("preview-prev").disabled = previewIndex < 1;
    byId("preview-next").disabled = previewIndex >= cards.length - 1;
  }

  function refresh() {
    deck = window.CardInput.parseText(source.value);
    const answers = deck.cards.filter(card => card.answer).length;
    byId("counts").textContent = deck.cards.length + " 枚";
    byId("answer-count").textContent = "答え付き " + answers + " 枚";
    byId("answer-mode").disabled = !answers;
    byId("answer-hint").hidden = Boolean(answers);
    const list = byId("input-errors");
    list.replaceChildren();
    list.hidden = !deck.errors.length || mode !== "text";
    source.setAttribute("aria-invalid", String(Boolean(deck.errors.length)));
    if (!list.hidden) {
      const items = document.createElement("ul");
      for (const message of deck.errors) {
        const li = document.createElement("li");
        li.textContent = message;
        items.append(li);
      }
      list.append(items);
    }
    start.disabled = mode !== "text" || !deck.cards.length || Boolean(deck.errors.length);
    renderPreview();
  }

  function changeTab(next, focus = false) {
    mode = next;
    tabs.forEach((tab, index) => {
      const selected = (index === 0) === (mode === "text");
      tab.setAttribute("aria-selected", String(selected));
      tab.tabIndex = selected ? 0 : -1;
      byId(tab.getAttribute("aria-controls")).hidden = !selected;
      if (selected && focus) tab.focus();
    });
    previewIndex = 0;
    refresh();
  }

  function addRows(text) {
    const previous = source.value;
    const firstNewCard = deck.cards.length;
    byId("paste-error").hidden = true;
    source.value = previous.trim() ? previous + (previous.endsWith("\n") ? "" : "\n") + text : text;
    changeTab("text");
    previewIndex = firstNewCard;
    renderPreview();
  }

  tabs.forEach((tab, index) => {
    tab.addEventListener("click", () => changeTab(index === 0 ? "text" : "excel"));
    tab.addEventListener("keydown", event => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      event.preventDefault();
      changeTab(event.key === "Home" ? "text" : event.key === "End" ? "excel" : index === 0 ? "excel" : "text", true);
    });
  });
  source.addEventListener("input", () => {
    byId("paste-error").hidden = true;
    previewIndex = 0;
    refresh();
  });
  source.addEventListener("paste", event => {
    if (!event.clipboardData) return;
    const notice = byId("paste-error");
    notice.hidden = true;
    try {
      const text = window.CardInput.readClipboard(event.clipboardData);
      if (text === null || text === event.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n")) return;
      event.preventDefault();
      source.setRangeText(text, source.selectionStart, source.selectionEnd, "end");
      source.dispatchEvent(new Event("input", { bubbles: true }));
    } catch (error) {
      event.preventDefault();
      notice.textContent = error.message;
      notice.hidden = false;
    }
  });
  document.querySelectorAll("[data-sample]").forEach(button => {
    button.title = "入力例を一覧に追加";
    button.addEventListener("click", () => addRows(samples[button.dataset.sample]));
  });
  byId("preview-prev").addEventListener("click", () => { previewIndex--; renderPreview(); });
  byId("preview-next").addEventListener("click", () => { previewIndex++; renderPreview(); });

  function loadExcelLibrary() {
    if (!excelLibrary) {
      excelLibrary = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "vendor/xlsx.full.min.js";
        script.onload = resolve;
        script.onerror = () => {
          script.remove();
          excelLibrary = null;
          reject(new Error("Excelの読み込み機能を開けません。もう一度ファイルを選んでください。"));
        };
        document.head.append(script);
      });
    }
    return excelLibrary;
  }

  function updateSheet() {
    pending = null;
    previewIndex = 0;
    const summary = byId("import-summary");
    try {
      const text = workbook.toText(sheet.value, skipHeader.checked);
      const parsed = window.CardInput.parseText(text);
      pending = { text, parsed };
      const count = parsed.cards.length;
      if (parsed.errors.length) summary.textContent = parsed.errors.join(" ") + " 一覧に取り込んで修正できます。";
      else if (!count) summary.textContent = "このシートには取り込めるカードがありません。";
      else summary.textContent = count + "枚を" + (source.value.trim() ? "現在の一覧の末尾に追加します。" : "一覧に取り込みます。");
    } catch (error) {
      summary.textContent = error.message;
    }
    importButton.disabled = !pending || !pending.text.trim();
    renderPreview();
  }

  async function selectFile(file) {
    if (!file) return;
    const version = ++fileVersion;
    workbook = null;
    pending = null;
    byId("file-name").textContent = file.name;
    byId("excel-status").textContent = "ファイルを読み込んでいます…";
    byId("workbook-options").hidden = true;
    renderPreview();
    try {
      await loadExcelLibrary();
      const nextWorkbook = await window.CardInput.openWorkbook(file);
      if (fileVersion !== version) return;
      workbook = nextWorkbook;
      sheet.replaceChildren(...workbook.sheetNames.map(name => new Option(name, name)));
      skipHeader.checked = false;
      byId("workbook-options").hidden = false;
      byId("excel-status").textContent = "";
      updateSheet();
    } catch (error) {
      if (fileVersion === version) byId("excel-status").textContent = error.message;
    }
  }
  byId("excel-file").addEventListener("change", event => {
    selectFile(event.target.files[0]);
    event.target.value = "";
  });
  const dropArea = byId("drop-area");
  dropArea.addEventListener("dragover", event => {
    event.preventDefault();
    dropArea.classList.add("dragging");
  });
  dropArea.addEventListener("dragleave", () => dropArea.classList.remove("dragging"));
  dropArea.addEventListener("drop", event => {
    event.preventDefault();
    dropArea.classList.remove("dragging");
    selectFile(event.dataTransfer.files[0]);
  });
  sheet.addEventListener("change", updateSheet);
  skipHeader.addEventListener("change", updateSheet);
  importButton.addEventListener("click", () => {
    if (!pending) return;
    addRows(pending.text);
    source.focus();
    workbook = null;
    pending = null;
    byId("file-name").textContent = "ここにファイルをドロップ";
    byId("workbook-options").hidden = true;
  });
  start.addEventListener("click", () => {
    if (start.disabled) return;
    byId("editor").hidden = true;
    window.FlashPlayer.start(deck.cards, {
      speed: document.querySelector('input[name="speed"]:checked').value,
      order: document.querySelector('input[name="order"]:checked').value,
      answer: byId("answer-mode").value,
    }, () => {
      byId("editor").hidden = false;
      start.focus({ preventScroll: true });
    });
  });
  const guide = byId("guide");
  byId("help").addEventListener("click", () => guide.showModal());
  byId("close-help").addEventListener("click", () => guide.close());
  guide.addEventListener("click", event => {
    if (event.target !== guide) return;
    const bounds = guide.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) guide.close();
  });
  refresh();
})();
