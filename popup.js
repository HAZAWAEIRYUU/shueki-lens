// popup.js — サマリー・推移グラフ(SVG自前描画)・スナップショット一覧・CSV書き出し。
// 課金状態(PRO_STATE)により、グラフとCSVをトライアル/Pro限定にする(記録自体は常時無料)。

const $ = (id) => document.getElementById(id);
const SVG_NS = "http://www.w3.org/2000/svg";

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

// ---- サマリー -----------------------------------------------------------------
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

// ---- 推移グラフ(依存ライブラリなしのSVG折れ線) ---------------------------------
// points: [{x: "MM/DD", y: number}]
function svgLineChart(points, { width = 316, height = 90, color = "#7c3aed" } = {}) {
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", width);
  svg.setAttribute("height", height);
  if (points.length === 0) return svg;

  const pad = { l: 8, r: 8, t: 10, b: 16 };
  const w = width - pad.l - pad.r, h = height - pad.t - pad.b;
  const ys = points.map((p) => p.y);
  const yMin = Math.min(...ys), yMax = Math.max(...ys);
  const span = yMax - yMin || 1; // 全点同値でも描けるように
  const px = (i) => pad.l + (points.length === 1 ? w / 2 : (i / (points.length - 1)) * w);
  const py = (y) => pad.t + h - ((y - yMin) / span) * h;

  // 折れ線
  if (points.length > 1) {
    const line = document.createElementNS(SVG_NS, "polyline");
    line.setAttribute("points", points.map((p, i) => `${px(i)},${py(p.y)}`).join(" "));
    line.setAttribute("fill", "none");
    line.setAttribute("stroke", color);
    line.setAttribute("stroke-width", "2");
    svg.appendChild(line);
  }
  // 点
  points.forEach((p, i) => {
    const c = document.createElementNS(SVG_NS, "circle");
    c.setAttribute("cx", px(i)); c.setAttribute("cy", py(p.y));
    c.setAttribute("r", "2.5"); c.setAttribute("fill", color);
    svg.appendChild(c);
  });
  // 最大・最小値ラベルと日付(最初と最後のみ)
  const texts = [
    [px(0), height - 4, points[0].x, "start"],
    [px(points.length - 1), height - 4, points[points.length - 1].x, "end"],
    [pad.l, pad.t - 2, String(yMax), "start"]
  ];
  for (const [x, y, str, anchor] of texts) {
    const t = document.createElementNS(SVG_NS, "text");
    t.setAttribute("x", x); t.setAttribute("y", y);
    t.setAttribute("text-anchor", anchor);
    t.setAttribute("class", "axis");
    t.textContent = str;
    svg.appendChild(t);
  }
  return svg;
}

function renderCharts(snaps) {
  const box = $("charts");
  box.textContent = "";
  const md = (date) => date.slice(5).replace("-", "/");

  const series = [
    { label: "フォロワー", color: "#7c3aed", points: snaps.filter((s) => s.followers != null).map((s) => ({ x: md(s.date), y: s.followers })) },
    // ビューは期間タブによって意味が変わるため「全期間」のスナップショットのみ採用
    { label: "全体ビュー(全期間)", color: "#16a34a", points: snaps.filter((s) => s.overview?.views != null && s.overview.period === "全期間").map((s) => ({ x: md(s.date), y: s.overview.views })) }
  ];

  let drew = false;
  for (const s of series) {
    if (s.points.length === 0) continue;
    drew = true;
    const div = document.createElement("div");
    div.className = "chart";
    const label = document.createElement("div");
    label.className = "clabel";
    label.textContent = `${s.label}（${s.points.length}日分）`;
    div.appendChild(label);
    div.appendChild(svgLineChart(s.points, { color: s.color }));
    box.appendChild(div);
  }
  if (!drew) {
    const p = document.createElement("p");
    p.className = "hint";
    p.textContent = "データが貯まるとここに推移グラフが表示されます。";
    box.appendChild(p);
  }
}

// ---- スナップショット一覧 -------------------------------------------------------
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

// ---- CSV（1行 = 日付×記事。記事がない日は日付行のみ） ----------------------------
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

// ---- 課金状態による出し分け -----------------------------------------------------
async function getProState() {
  try {
    const res = await chrome.runtime.sendMessage({ type: "PRO_STATE" });
    if (res?.ok) return res.data;
  } catch (e) { /* noop */ }
  return { configured: false, unlocked: true, paid: false, trialActive: false, trialDaysLeft: 0 };
}

function applyProState(state) {
  const tag = $("proTag");
  if (state.paid) tag.textContent = "Pro";
  else if (state.trialActive) tag.textContent = `体験中 残${state.trialDaysLeft}日`;
  else tag.textContent = "無料";

  const locked = state.configured && !state.unlocked;
  $("paywall").hidden = !locked;
  $("chartsBox").hidden = locked;
  $("exportCsv").disabled = locked;
  return !locked;
}

async function main() {
  const [snaps, state] = await Promise.all([loadSnapshots(), getProState()]);
  const usable = applyProState(state);

  renderSummary(snaps);
  renderList(snaps);
  if (usable) renderCharts(snaps);

  $("exportCsv").addEventListener("click", () => {
    if (!usable || snaps.length === 0) return;
    downloadFile("shueki-lens.csv", snapshotsToCSV(snaps), "text/csv");
  });
  $("startTrial").addEventListener("click", () => chrome.runtime.sendMessage({ type: "OPEN_TRIAL" }));
  $("upgrade").addEventListener("click", () => chrome.runtime.sendMessage({ type: "OPEN_UPGRADE" }));
}

main();
