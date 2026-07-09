// collector.js — note.com 上でのデータ収集（content script）。
// ダッシュボード（アクセス状況）の集計・記事別統計と、自分のプロフィールの
// フォロワー数を、1日1スナップショットとして chrome.storage.local に保存する。
//
// 設計方針:
// ・取得するのは「ログイン中のユーザー自身が画面上で見られる情報」のみ。外部送信はしない。
// ・note は SPA のため、ページ遷移を定期スキャンで追う（2秒間隔、変化がなければ何もしない）。
// ・他人のプロフィールを自分のデータとして記録しないよう、所有者判定を必須にする。
//
// DOM検証メモ（2026-07-09 実画面確認）:
// ・ダッシュボードURL: https://note.com/sitesettings/stats
// ・集計タイル: div[class*="o-statsContent__overviewItem"] > .o-statsContent__overviewNum / __overviewLabel
//   （ラベル: 全体ビュー / コメント / スキ）
// ・期間タブ: button[aria-selected="true"]（週 / 月 / 年 / 全期間）
// ・記事テーブル: table.o-statsContent__table、ヘッダ行 = 記事 / ビュー / コメント / スキ
//   ※データ行のセル構造は記事0件のため未検証。初記事投稿後に要確認（README参照）
// ・フォロワー: 自分のプロフィール（note.com/{urlname}）の a[href$="/followers"]、テキスト例 "0フォロワー"
// ・所有者判定: 自分のプロフィールにのみ a[href*="/settings/profile"]（設定ボタン）が存在する

(function () {
  "use strict";
  if (window.__shuekiLens) return;
  window.__shuekiLens = true;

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
    return /^[\d.]+$/.test(t) ? Number(t) : null;
  }

  // ローカル日付 YYYY-MM-DD（スナップショットのキー）
  function todayKey() {
    const d = new Date();
    const p = (x) => String(x).padStart(2, "0");
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  // ---- 収集: ダッシュボード（/sitesettings/stats） -----------------------------
  function isDashboard() {
    return location.pathname.startsWith("/sitesettings/stats");
  }

  // 集計タイル（全体ビュー / コメント / スキ）。ラベルテキストでキーに対応付ける
  const OVERVIEW_LABELS = { "全体ビュー": "views", "コメント": "comments", "スキ": "likes" };
  function collectOverview() {
    const overview = {};
    for (const item of document.querySelectorAll('[class*="o-statsContent__overviewItem"]')) {
      const label = clean(item.querySelector('[class*="overviewLabel"]')?.textContent);
      const num = parseNum(item.querySelector('[class*="overviewNum"]')?.textContent);
      const key = OVERVIEW_LABELS[label];
      if (key && num != null) overview[key] = num;
    }
    if (Object.keys(overview).length === 0) return null;
    // 表示中の集計期間（週 / 月 / 年 / 全期間）
    const tab = [...document.querySelectorAll('button[aria-selected="true"]')]
      .map((b) => clean(b.textContent))
      .find((t) => ["週", "月", "年", "全期間"].includes(t));
    if (tab) overview.period = tab;
    return overview;
  }

  // 記事別統計テーブル。ヘッダ行のテキストで対象テーブルを特定する
  function collectStatsTable() {
    for (const table of document.querySelectorAll("table")) {
      if (!table.rows || table.rows.length < 2) continue; // ヘッダのみ（記事0件）は対象外
      const headerCells = [...table.rows[0].cells].map((c) => clean(c.innerText));
      if (!["ビュー", "スキ"].every((w) => headerCells.some((h) => h.includes(w)))) continue;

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
      if (articles.length > 0) return articles;
    }
    return null;
  }

  // ---- 収集: フォロワー数（自分のプロフィールのみ） -----------------------------
  // 所有者判定:
  //  1) 記憶済みの own urlname と一致する、または
  //  2) ページに「設定」ボタン（a[href*="/settings/profile"]）があり、かつ
  //     フォロワーリンクが現在のURLの urlname と一致する（このとき urlname を学習する）
  async function collectFollowers() {
    const seg = location.pathname.split("/").filter(Boolean);
    if (seg.length !== 1) return null; // プロフィールトップ以外は対象外
    const urlname = seg[0];

    const { ownUrlname } = await chrome.storage.local.get("ownUrlname");
    let isOwn = ownUrlname === urlname;
    if (!isOwn) {
      if (ownUrlname) return null; // 学習済みで不一致 = 他人のページ
      const hasSettings = !!document.querySelector('a[href*="/settings/profile"]');
      if (!hasSettings) return null;
      isOwn = true;
      await chrome.storage.local.set({ ownUrlname: urlname });
      LOG("自分のプロフィールを学習:", urlname);
    }

    const link = document.querySelector(`a[href$="/${urlname}/followers"], a[href$="/followers"]`);
    if (!link) return null;
    const m = clean(link.innerText).match(/([\d,.]+)\s*(万)?\s*フォロワー/);
    if (!m) return null;
    return parseNum(m[1] + (m[2] || ""));
  }

  // ---- 保存 -------------------------------------------------------------------
  // 同日のスナップショットへマージ(フォロワーはプロフィール閲覧時、統計は
  // ダッシュボード閲覧時と、別々のタイミングで埋まるため上書きでなく統合する)。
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

  // ---- スキャンループ ----------------------------------------------------------
  let lastSavedSig = "";
  let scanning = false;

  async function scan() {
    if (scanning) return;
    scanning = true;
    try {
      const partial = {};

      if (isDashboard()) {
        const overview = collectOverview();
        if (overview) partial.overview = overview;
        const articles = collectStatsTable();
        if (articles) partial.articles = articles;
      } else {
        const followers = await collectFollowers();
        if (followers != null) partial.followers = followers;
      }

      if (Object.keys(partial).length === 0) return;

      const sig = todayKey() + "|" + JSON.stringify(partial);
      if (sig === lastSavedSig) return; // 同日・同内容なら何もしない
      lastSavedSig = sig;
      await saveSnapshot(partial);
    } catch (e) {
      LOG("scan error:", e);
    } finally {
      scanning = false;
    }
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
