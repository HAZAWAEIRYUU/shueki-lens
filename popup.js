// popup.js — 記録済みスナップショットの一覧表示と CSV 書き出し（PoC 版 UI）。
// グラフ表示は Phase 2 で実装する。

const $ = (id) => document.getElementById(id);

function csvEscape(v) {
  const s = String(v == null ? "" : v);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}
function toCSV(rows) {
  return rows.map((r) => r.map(csvEscape).join(",")).join("\r\n");
}
function downloadFile(name, content, mime) {
  const blob = new Blob(["﻿" + content], { type: mime + ";charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

async function loadSnapshots() {
  const { snapDates = [] } = await chrome.storage.local.get("snapDates");
  if (snapDates.length === 0) return [];
  const keys = snapDates.map((d) => "snap:" + d);
  const store = await chrome.storage.local.get(keys);
  return snapDates.map((d) => store["snap:" + d]).filter(Boolean);
}

function renderSummary(snaps) {
  const box = $("summary");
  if (snaps.length === 0) return; // 初期メッセージのまま
  const latest = snaps[snaps.length - 1];
  const ov = latest.overview || {};
  box.innerHTML = "";
  const stat = document.createElement("div");
  stat.className = "stat";
  const items = [
    [latest.followers ?? "—", "フォロワー"],
    [ov.views ?? "—", `ビュー${ov.period ? "(" + ov.period + ")" : ""}`],
    [ov.likes ?? "—", "スキ"]
  ];
  for (const [num, lbl] of items) {
    const d = document.createElement("div");
    const n = document.createElement("div"); n.className = "num"; n.textContent = num;
    const l = document.createElement("div"); l.className = "lbl"; l.textContent = lbl;
    d.appendChild(n); d.appendChild(l); stat.appendChild(d);
  }
  box.appendChild(stat);
}

function renderList(snaps) {
  const list = $("snapList");
  list.textContent = "";
  if (snaps.length === 0) {
    const p = document.createElement("p");
    p.className = "hint";
    p.textContent = "まだ記録がありません。note のダッシュボードかプロフィールを開いてください。";
    list.appendChild(p);
    return;
  }
  for (const s of [...snaps].reverse()) {
    const div = document.createElement("div");
    div.className = "snap";
    const date = document.createElement("div"); date.className = "date"; date.textContent = s.date;
    const kv = document.createElement("div"); kv.className = "kv";
    const parts = [];
    if (s.followers != null) parts.push(`フォロワー ${s.followers}`);
    if (s.overview) parts.push(`ビュー ${s.overview.views ?? "—"} / コメント ${s.overview.comments ?? "—"} / スキ ${s.overview.likes ?? "—"}${s.overview.period ? "（" + s.overview.period + "）" : ""}`);
    if (s.articles) parts.push(`記事 ${s.articles.length}件`);
    kv.textContent = parts.join(" ｜ ") || "(データなし)";
    div.appendChild(date); div.appendChild(kv);
    list.appendChild(div);
  }
}

// スナップショット→CSV（1行 = 日付×記事。記事がない日は日付行のみ）
function snapshotsToCSV(snaps) {
  const rows = [["日付", "フォロワー", "全体ビュー", "全体コメント", "全体スキ", "集計期間", "記事タイトル", "ビュー", "コメント", "スキ"]];
  for (const s of snaps) {
    const ov = s.overview || {};
    const base = [s.date, s.followers ?? "", ov.views ?? "", ov.comments ?? "", ov.likes ?? "", ov.period ?? ""];
    if (!s.articles || s.articles.length === 0) {
      rows.push([...base, "", "", "", ""]);
      continue;
    }
    for (const a of s.articles) {
      rows.push([...base, a.title, a.views ?? "", a.comments ?? "", a.likes ?? ""]);
    }
  }
  return toCSV(rows);
}

async function main() {
  const snaps = await loadSnapshots();
  renderSummary(snaps);
  renderList(snaps);

  $("exportCsv").addEventListener("click", () => {
    if (snaps.length === 0) return;
    downloadFile("shueki-lens.csv", snapshotsToCSV(snaps), "text/csv");
  });

  try {
    const res = await chrome.runtime.sendMessage({ type: "IS_PRO" });
    if (res?.ok && res.data.pro) $("proTag").textContent = "Pro";
  } catch (e) { /* noop */ }
}

main();
