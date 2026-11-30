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
  const storagePrefix = "manabitane.flashcard-maker.deck.v1.";
  const fileFormat = "manabitane.flashcard-maker";
  const libraryFormat = fileFormat + ".library";
  const saveDialog = byId("save-dialog");
  const deckName = byId("deck-name");
  let openedDeck = null;
  const libraryStatus = byId("library-status");
  const syncStatus = byId("sync-status");
  let cloud = null;
  let cloudRecords = [];
  let migratedIds = new Set();
  let cloudReady = false;
  let stopWatching;
  let localDraft;
  let cloudBusy = false;

  function entriesToMigrate() {
    return readLibrary()
      .map(record => ({ id: "local-" + record.key.slice(storagePrefix.length), record }))
      .filter(({ id }) => !migratedIds.has(id));
  }

  function renderMigration() {
    const panel = byId("sync-migration");
    let count = 0;
    if (cloud && cloudReady) {
      try { count = entriesToMigrate().length; } catch { /* Local storage is unavailable. */ }
    }
    panel.hidden = !count;
    byId("migration-description").textContent =
      "このブラウザーにある教材 " + count + " 件を同期に追加できます。追加すると、名前・カード・再生設定がGoogleアカウントの保存先にコピーされます。";
    byId("migrate-decks").disabled = cloudBusy;
  }

  function showSession(session) {
    if (session === cloud) return;
    window.FlashPlayer.stop();
    if (!cloud && session) {
      localDraft = { text: source.value, settings: playbackSettings(), record: openedDeck };
    }
    stopWatching?.();
    cloud = session;
    cloudRecords = [];
    migratedIds = new Set();
    cloudReady = false;
    cloudBusy = false;
    const draft = session ? null : localDraft;
    if (!session) localDraft = null;
    if (saveDialog.open) saveDialog.close();
    openedDeck = draft?.record || null;
    source.value = draft?.text || "";
    applySettings(draft?.settings || { speed: "3", order: "input", answer: "manual" });
    fileVersion++;
    workbook = pending = null;
    byId("workbook-options").hidden = true;
    byId("file-name").textContent = "ここにファイルをドロップ";
    byId("excel-status").textContent = "";
    byId("paste-error").hidden = true;
    byId("saved-message").textContent = "";
    libraryStatus.textContent = "";
    byId("google-login").hidden = Boolean(session);
    byId("google-logout").hidden = !session;
    byId("sync-location").textContent = session
      ? (session.email ? session.email + " に同期します。" : "Googleアカウントに同期します。")
      : "このブラウザーに保存しています。ログインすると、教材をGoogleアカウントごとにクラウドへ保存します。";
    syncStatus.textContent = session ? "同期した教材を読み込んでいます…" : "";
    changeTab("text");
    renderLibrary();
    if (session) {
      stopWatching = session.watch((records, ids, online) => {
        if (cloud !== session) return;
        cloudRecords = records;
        migratedIds = ids;
        cloudReady = online;
        syncStatus.textContent = online ? "同期中" : "接続を待っています。クラウドへの保存は接続後にできます。";
        refresh();
        renderLibrary();
      }, () => {
        if (cloud !== session) return;
        cloudReady = false;
        syncStatus.textContent = "同期した教材を読み込めません。ログインし直してください。";
        refresh();
        renderLibrary();
      });
    }
  }

  async function enableSync() {
    const config = window.FlashcardFirebaseConfig;
    if (!config?.projectId || !config.apiKey || !config.authDomain ||
        !window.isSecureContext || location.protocol === "file:") return;
    byId("sync-panel").hidden = false;
    const login = byId("google-login");
    const logout = byId("google-logout");
    try {
      const { connect } = await import("./cloud-sync.mjs");
      const account = connect(config, showSession);
      login.disabled = false;
      login.onclick = async () => {
        login.disabled = true;
        syncStatus.textContent = "";
        try {
          await account.signIn();
        } catch (error) {
          if (error.code !== "auth/popup-closed-by-user") syncStatus.textContent = "Googleでログインできませんでした。もう一度お試しください。";
        } finally {
          login.disabled = false;
        }
      };
      logout.onclick = async () => {
        logout.disabled = true;
        try { await account.signOut(); }
        catch { syncStatus.textContent = "ログアウトできませんでした。もう一度お試しください。"; }
        finally { logout.disabled = false; }
      };
    } catch {
      syncStatus.textContent = "同期機能を読み込めません。このブラウザーへの保存は利用できます。";
    }
  }

  byId("migrate-decks").onclick = async () => {
    const session = cloud;
    if (!session || !cloudReady || cloudBusy) return;
    try {
      const entries = entriesToMigrate();
      if (!entries.length || !window.confirm(entries.length + "件の教材をこのGoogleアカウントにコピーして同期しますか？")) return;
      cloudBusy = true;
      renderMigration();
      await session.migrate(entries);
      if (cloud === session) libraryStatus.textContent = "このブラウザーの教材を同期に追加しました。";
    } catch (error) {
      if (cloud === session) libraryStatus.textContent = "教材の追加を完了できませんでした。残りの教材をもう一度追加できます。 " + error.message;
    } finally {
      if (cloud === session) {
        cloudBusy = false;
        renderMigration();
      }
    }
  };

  function playbackSettings() {
    return {
      speed: document.querySelector('input[name="speed"]:checked').value,
      order: document.querySelector('input[name="order"]:checked').value,
      answer: byId("answer-mode").value,
    };
  }

  function storeDeck(key, name, text, settings, count, updated = Date.now()) {
    const record = { name, text, settings, count, updated };
    const raw = JSON.stringify(record);
    localStorage.setItem(key, raw);
    return { ...record, key, raw };
  }

  function exportDeck(record) {
    const { name, text, settings } = record;
    const payload = { format: fileFormat, version: 1, name, text, settings };
    const filename = "教材-" + name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_") + ".flashcard.json";
    downloadFile(payload, filename);
  }

  function downloadFile(payload, filename) {
    const file = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(file);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function readDeckFile(text) {
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error("ファイルを読み取れません。書き出した .flashcard.json ファイルを選んでください。");
    }
    if (data?.format !== fileFormat && data?.format !== libraryFormat) {
      throw new Error("フラッシュ型教材メーカーで書き出したファイルを選んでください。");
    }
    if (data.version !== 1) {
      throw new Error("この形式には対応していません。書き出したブラウザーで教材を開き、もう一度書き出してください。");
    }
    if (data.format === fileFormat) return [validateDeck(data)];
    if (!Array.isArray(data.decks) || !data.decks.length) {
      throw new Error("このファイルには読み込める教材がありません。");
    }
    return data.decks.map((record, index) => {
      try {
        return validateDeck(record);
      } catch (error) {
        throw new Error("ファイル内の" + (index + 1) + "件目の教材を読み込めません。 " + error.message);
      }
    });
  }

  function validateDeck(data) {
    const name = typeof data?.name === "string" ? data.name.trim() : "";
    const { speed, order, answer } = data?.settings ?? {};
    if (!name || name.length > 80 || typeof data.text !== "string" ||
        !["manual", "2", "3", "5"].includes(speed) ||
        !["input", "random"].includes(order) ||
        !["manual", "1", "2", "3", "hidden"].includes(answer)) {
      throw new Error("ファイルの教材名や再生設定を読み取れません。元の教材をもう一度書き出してください。");
    }
    const { cards, errors } = window.CardInput.parseText(data.text);
    if (!cards.length || errors.length) {
      throw new Error("ファイルのカード一覧を読み取れません。元の教材をもう一度書き出してください。");
    }
    return { name, text: data.text, settings: { speed, order, answer }, count: cards.length };
  }

  function importDecks(records) {
    const addedKeys = [];
    const now = Date.now();
    try {
      for (const [index, { name, text, settings, count }] of records.entries()) {
        const key = storagePrefix + crypto.randomUUID();
        storeDeck(key, name, text, settings, count, now - index);
        addedKeys.push(key);
      }
    } catch (error) {
      // Undo this import if a later record exceeds the browser's storage quota.
      for (const key of addedKeys) localStorage.removeItem(key);
      throw error;
    }
  }

  byId("deck-file").addEventListener("change", async event => {
    const input = event.currentTarget;
    const file = input.files[0];
    if (!file) return;
    const session = cloud;
    input.disabled = true;
    libraryStatus.textContent = "教材ファイルを読み込んでいます…";
    try {
      const records = readDeckFile(await file.text());
      if (cloud !== session) return;
      if (session) {
        if (!cloudReady) throw new Error("接続が戻ってから教材を読み込んでください。");
        await session.addFiles(records);
      } else {
        importDecks(records);
      }
      if (cloud !== session) return;
      libraryStatus.textContent = records.length === 1
        ? "「" + records[0].name + "」を新しい教材として追加しました。"
        : records.length + "件の教材を追加しました。";
      renderLibrary();
    } catch (error) {
      if (cloud === session) libraryStatus.textContent = error instanceof DOMException
        ? "ファイルを保存できませんでした。ファイルの場所やブラウザーの保存設定を確認してください。"
        : error.message;
    } finally {
      input.value = "";
      input.disabled = false;
    }
  });

  function readLibrary() {
    const records = [];
    for (const key of Object.keys(localStorage)) {
      if (!key.startsWith(storagePrefix)) continue;
      const raw = localStorage.getItem(key);
      try {
        const record = JSON.parse(raw);
        if (typeof record?.name === "string" && typeof record.text === "string" && record.settings) {
          records.push({ ...record, key, raw });
        }
      } catch {
        // A single unreadable record should not hide the other decks.
      }
    }
    return records.sort((a, b) => b.updated - a.updated);
  }

  const exportLibrary = byId("export-library");
  exportLibrary.addEventListener("click", () => {
    try {
      const decks = (cloud ? cloudRecords : readLibrary()).map(({ name, text, settings }) => ({ name, text, settings }));
      if (!decks.length) {
        renderLibrary();
        return;
      }
      downloadFile({ format: libraryFormat, version: 1, decks }, "フラッシュ教材-一括バックアップ.flashcard.json");
    } catch {
      libraryStatus.textContent = "教材を書き出せませんでした。";
    }
  });

  function renderLibrary() {
    const list = byId("library-list");
    list.replaceChildren();
    let records = [];
    try {
      records = cloud ? cloudRecords : readLibrary();
    } catch {
      libraryStatus.textContent = "このブラウザーでは教材の保存領域を利用できません。";
    }
    exportLibrary.disabled = !records.length;
    renderMigration();
    byId("library-empty").hidden = records.length > 0;
    for (const record of records) {
      const item = document.createElement("li");
      const label = document.createElement("span");
      const name = document.createElement("strong");
      const count = document.createElement("span");
      name.textContent = record.name;
      count.className = "muted small";
      count.textContent = record.count + "枚";
      label.append(name, count);
      const open = document.createElement("button");
      open.type = "button";
      open.className = "secondary-action";
      open.textContent = "開く";
      open.setAttribute("aria-label", record.name + "を開く");
      open.onclick = () => openSavedDeck(record);
      const download = document.createElement("button");
      download.type = "button";
      download.className = "secondary-action";
      download.textContent = "書き出す";
      download.setAttribute("aria-label", record.name + "を書き出す");
      download.onclick = () => exportDeck(record);
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "secondary-action";
      remove.textContent = "削除";
      remove.setAttribute("aria-label", record.name + "を削除");
      const session = cloud;
      remove.disabled = Boolean(session && !cloudReady);
      remove.onclick = async () => {
        if (!window.confirm("「" + record.name + "」を保存した教材から削除しますか？")) return;
        try {
          if (session) {
            await session.remove(record);
            if (cloud !== session) return;
            if (openedDeck?.key === record.key) openedDeck = null;
            libraryStatus.textContent = "「" + record.name + "」を削除しました。";
          } else if (localStorage.getItem(record.key) !== record.raw) {
            libraryStatus.textContent = "別のタブで教材が変更されました。一覧を確認してください。";
          } else {
            localStorage.removeItem(record.key);
            if (openedDeck?.key === record.key) openedDeck = null;
            libraryStatus.textContent = "「" + record.name + "」を削除しました。";
          }
          renderLibrary();
          byId("library").focus({ preventScroll: true });
        } catch (error) {
          if (cloud === session) libraryStatus.textContent = session ? error.message : "教材を削除できませんでした。";
        }
      };
      const actions = document.createElement("div");
      actions.className = "deck-actions";
      actions.append(open, download, remove);
      item.append(label, actions);
      list.append(item);
    }
  }

  function openSavedDeck(record) {
    const changed = source.value.trim() && (source.value !== openedDeck?.text ||
      JSON.stringify(playbackSettings()) !== JSON.stringify(openedDeck?.settings));
    if (changed && !window.confirm("今の入力に保存していない変更があります。教材を開きますか？")) return;
    openedDeck = record;
    source.value = record.text;
    applySettings(record.settings);
    byId("paste-error").hidden = true;
    changeTab("text");
    libraryStatus.textContent = "「" + record.name + "」を開きました。";
    source.focus();
  }

  function applySettings(settings) {
    for (const setting of ["speed", "order"]) {
      const radio = Array.from(document.getElementsByName(setting)).find(input => input.value === settings[setting]);
      if (radio) radio.checked = true;
    }
    const answer = byId("answer-mode");
    if (Array.from(answer.options).some(option => option.value === settings.answer)) answer.value = settings.answer;
  }

  function updatingDeck() {
    return openedDeck && deckName.value.trim() === openedDeck.name;
  }

  function updateSaveLabel() {
    byId("confirm-save").textContent = updatingDeck() ? "上書き保存" : "新しく保存";
    byId("save-error").textContent = "";
  }

  byId("save-deck").onclick = () => {
    deckName.value = openedDeck?.name || "";
    updateSaveLabel();
    saveDialog.showModal();
    deckName.focus();
    deckName.select();
  };
  deckName.addEventListener("input", updateSaveLabel);
  byId("cancel-save").onclick = () => saveDialog.close();
  byId("save-form").addEventListener("submit", async event => {
    event.preventDefault();
    const name = deckName.value.trim();
    if (!name) {
      byId("save-error").textContent = "教材名を入力してください。";
      return;
    }
    const submit = byId("confirm-save");
    if (submit.disabled) return;
    const session = cloud;
    submit.disabled = true;
    try {
      const update = updatingDeck();
      const key = update ? openedDeck.key : storagePrefix + crypto.randomUUID();
      if (!session && update && localStorage.getItem(key) !== openedDeck.raw) {
        byId("save-error").textContent = "別のタブで教材が変更されました。別の名前で保存できます。";
        return;
      }
      const record = { name, text: source.value, settings: playbackSettings(), count: deck.cards.length };
      if (session && !cloudReady) throw new Error("接続が戻ってから教材を保存してください。");
      const saved = session ? await session.save(record, update ? openedDeck : null)
        : storeDeck(key, name, record.text, record.settings, record.count);
      if (cloud !== session) return;
      openedDeck = saved;
      saveDialog.close();
      byId("saved-message").textContent = "「" + name + "」を保存しました。";
      renderLibrary();
    } catch (error) {
      if (cloud === session) byId("save-error").textContent = session ? error.message
        : "教材を保存できませんでした。ブラウザーの保存設定や空き容量を確認してください。";
    } finally {
      submit.disabled = false;
    }
  });
  window.addEventListener("storage", event => {
    if (event.key === null || event.key.startsWith(storagePrefix)) renderLibrary();
  });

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
    byId("save-deck").disabled = start.disabled || Boolean(cloud && !cloudReady);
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
    window.FlashPlayer.start(deck.cards, playbackSettings(), () => {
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
  renderLibrary();
  enableSync();
})();
