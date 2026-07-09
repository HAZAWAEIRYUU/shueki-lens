// lib/shared.js — background / popup 共有の定数・ヘルパ。
export const MSG = {
  IS_PRO: "IS_PRO",             // popup → background: Pro状態(真偽)を要求
  PRO_STATE: "PRO_STATE",       // popup → background: 課金状態の詳細を要求
  OPEN_UPGRADE: "OPEN_UPGRADE", // popup → background: 決済ページを開く
  OPEN_TRIAL: "OPEN_TRIAL"      // popup → background: 無料トライアル開始ページを開く
};

export function ok(data) { return { ok: true, data }; }
export function fail(code, message) { return { ok: false, error: { code, message } }; }
