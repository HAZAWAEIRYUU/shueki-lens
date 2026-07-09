// collector.js — note.com 上でのデータ収集（content script）。
// ダッシュボードの記事別ビュー/コメント/スキと、プロフィールのフォロワー数を
// 1日1スナップショットとして chrome.storage.local に保存する。
//
// 設計方針:
// ・取得するのは「ログイン中のユーザー自身が画面上で見られる情報」のみ。外部送信はしない。
// ・クラス名は変わりやすいため、見出しテキスト・URL構造ベースの検出を優先する。
// ・note は SPA のため、ページ遷移を定期スキャンで追う（2秒間隔、変化がなければ何もしない）。

(function () {
  "use strict";
  if (window.__shuekiLens) return;
  window.__shuekiLens = true;

  // ---- 検出設定 -------------------------------------------------------------
  // ※セレクタは実画面での検証後に確定する（Phase 1 完了条件）。
  //   クラス名指定は使わず、テキスト/URL構造ベースのヒューリスティックで開始する。
  const DETECT = {
    // 記事別統計テーブル: ヘッダ行にこれらの語を含む table を探す
    statsHeaderWords: ["ビュー", "スキ"],
    // フォロワー数: /followers へのリンク周辺のテキストから抽出
    followerLinkSelector: 'a[href*="/followers"]',
    followerPattern: /([\d,.]+)\s*(万)?\s*フォロワー|フォロワー\s*([\d,.]+)\s*(万)?/
  };

  const SCAN_INTERVAL_MS = 2000;
  const LOG = (...a) => console.log("[収益レンズ]", ...a);

  // ---- ユーティリティ ---------------------------------------------------------
  const clean = (s) => (s || "").replace(/\s+/g, " ").trim();

  // "1,234" / "1.2万" / "12" → 数値。解釈できなければ null
  function parseNum(s) {
    const t = clean(String(s ?? "")).replace(/,/g, "");
    if (!t) return null;
    const man = t.match(/^([\d.]+)万$/);
    if (man) return Math.round(parseFloat(man[1]) * 10000);
    const n = t.match(/^[\d.]+$/);
    return n ? Number(t) : null;
  }

  // ローカル日付 YYYY-MM-DD（スナップショットのキー）
  function todayKey() {
    const d = new Date();
    const p = (x) => String(x).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  // ---- 収集: 記事別統計テーブル ------------------------------------------------
  // ヘッダ行のテキストで対象テーブルを特定し、列見出し→値のマップで行を読む。
  // クラス名に依存しないため、note 側のリニューアルにある程度耐える。
  function collectStatsTable() {
    for (const table of document.querySelectorAll("table")) {
      if (!table.rows || table.rows.length < 2) continue;
      const headerCells = [...table.rows[0].cells].map((c) => clean(c.innerText));
      const hasAll = DETECT.statsHeaderWords.every((w) => headerCells.some((h) => h.includes(w)));
      if (!hasAll) continue;

      const articles = [];
      for (let i = 1; i < table.rows.length; i++) {
        const cells = [...table.rows[i].cells].map((c) => clean(c.innerText));
        if (cells.length < 2) continue;
        const rec = { title: cells[0] };
        headerCells.forEach((h, ci) => {
          if (ci === 0) return;
          const v = parseNum(cells[ci]);
          if (h.includes("ビュー")) rec.views = v;
          else if (h.includes("コメント")) rec.comments = v;
          else if (h.includes("スキ")) rec.likes = v;
        });
        if (rec.title) articles.push(rec);
      }
      if (articles.length > 0) return { articles, headers: headerCells };
    }
    return null;
  }

  // ---- 収集: フォロワー数 ------------------------------------------------------
  function collectFollowers() {
    for (const a of document.querySelectorAll(DETECT.followerLinkSelector)) {
      const text = clean(a.innerText) + " " + clean(a.parentElement?.innerText);
      const m = text.match(DETECT.followerPattern);
      if (!m) continue;
      const raw = (m[1] || m[3] || "") + (m[2] || m[4] || "");
      const n = parseNum(raw);
      if (n != null) return n;
    }
    return null;
  }

  // ---- 保存 -------------------------------------------------------------------
  // 同日のスナップショットへマージ（フォロワーはプロフィール閲覧時、記事統計は
  // ダッシュボード閲覧時と、別々のタイミングで埋まるため上書きでなく統合する）。
  async function saveSnapshot(partial) {
    const date = todayKey();
    const key = "snap:" + date;
    const store = await chrome.storage.local.get([key, "snapDates"]);
    const prev = store[key] || { date };
    const next = { ...prev, ...partial, date, updatedAt: new Date().toISOString() };

    const dates = new Set(store.snapDates || []);
    dates.add(date);

    await chrome.storage.local.set({ [key]: next, snapDates: [...dates].sort() });
    LOG("スナップショット保存:", next);
    toast("収益レンズ: 本日のデータを記録しました");
    return next;
  }

  // ---- 記録済みチェック（同内容の再保存を避ける） -------------------------------
  let lastSavedSig = "";
  function signature(partial) {
    return JSON.stringify(partial);
  }

  // ---- スキャンループ ----------------------------------------------------------
  async function scan() {
    const partial = {};

    const stats = collectStatsTable();
    if (stats) {
      partial.articles = stats.articles;
      partial.statsHeaders = stats.headers;
      partial.statsUrl = location.href;
    }

    const followers = collectFollowers();
    if (followers != null) partial.followers = followers;

    if (Object.keys(partial).length === 0) return;

    const sig = todayKey() + "|" + signature(partial);
    if (sig === lastSavedSig) return; // 同日・同内容なら何もしない
    lastSavedSig = sig;
    await saveSnapshot(partial);
  }

  // ---- 記録通知トースト --------------------------------------------------------
  let toastEl = null, toastTimer = null;
  function toast(msg) {
    if (!toastEl) {
      toastEl = document.createElement("div");
      Object.assign(toastEl.style, {
        position: "fixed", bottom: "16px", right: "16px", zIndex: 2147483647,
        background: "#7c3aed", color: "#fff", padding: "8px 14px",
        borderRadius: "8px", fontSize: "13px", fontFamily: "system-ui, sans-serif",
        opacity: "0", transition: "opacity .2s", pointerEvents: "none"
      });
      document.documentElement.appendChild(toastEl);
    }
    toastEl.textContent = msg;
    toastEl.style.opacity = "1";
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastEl.style.opacity = "0"; }, 2500);
  }

  // ---- 起動 -------------------------------------------------------------------
  LOG("collector 起動:", location.href);
  scan();
  setInterval(scan, SCAN_INTERVAL_MS);
})();
