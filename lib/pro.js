// lib/pro.js — Pro（有料）判定・7日トライアル・アップグレード導線（ExtensionPay）。
//
// ExtPay は静的 import で読み込む。MV3 のサービスワーカーは動的 import() を
// サポートしないため、動的 import にすると background 側の Pro 判定が
// 常に失敗する（popup では動くので気づきにくい）。
//
// 課金モデル: 7日間無料トライアル → 月580円 / 年5,800円 のハードペイウォール。
// EXT_ID がプレースホルダのままなら課金未接続扱いで全機能が無料で動く（開発用）。
// テストは  chrome.storage.local.set({devPro:true})  で一時的にPro扱いにできる。
import ExtPay from "./ExtPay.esm.js";

// TODO: extensionpay.com で "shueki-lens" を登録したら差し替える（要オーナー作業）。
const EXT_ID = "REPLACE_WITH_EXTENSIONPAY_ID";

const TRIAL_MS = 7 * 24 * 60 * 60 * 1000; // 7日間

let _extpay = null;

function getExtPay() {
  if (_extpay) return _extpay;
  if (EXT_ID === "REPLACE_WITH_EXTENSIONPAY_ID") return null;
  try { _extpay = ExtPay(EXT_ID); } catch (e) { _extpay = null; }
  return _extpay;
}

export function isBillingConfigured() {
  return EXT_ID !== "REPLACE_WITH_EXTENSIONPAY_ID";
}

export function startBackgroundBilling() {
  const ep = getExtPay();
  try { if (ep && ep.startBackground) ep.startBackground(); } catch (e) { /* noop */ }
}

// 課金状態の詳細。popup はこれで表示を出し分ける。
// unlocked = 全機能が使える状態（未接続 / 支払済み / トライアル中 / devPro）
export async function proState() {
  try {
    const ov = await chrome.storage.local.get("devPro");
    if (ov.devPro === true) {
      return { configured: isBillingConfigured(), paid: true, trialActive: false, trialDaysLeft: 0, unlocked: true };
    }
  } catch (e) { /* noop */ }

  const ep = getExtPay();
  if (!ep) return { configured: false, paid: false, trialActive: false, trialDaysLeft: 0, unlocked: true };

  try {
    const user = await ep.getUser();
    const paid = !!user.paid;
    let trialActive = false, trialDaysLeft = 0;
    if (!paid && user.trialStartedAt) {
      const remain = TRIAL_MS - (Date.now() - new Date(user.trialStartedAt).getTime());
      trialActive = remain > 0;
      trialDaysLeft = Math.max(0, Math.ceil(remain / (24 * 60 * 60 * 1000)));
    }
    return { configured: true, paid, trialActive, trialDaysLeft, unlocked: paid || trialActive };
  } catch (e) {
    // 通信失敗時は閉め出さない（既ユーザー保護）。次回判定で回復する
    return { configured: true, paid: false, trialActive: false, trialDaysLeft: 0, unlocked: true, error: true };
  }
}

export async function isPro() {
  const s = await proState();
  return s.unlocked;
}

export async function openUpgrade() {
  const ep = getExtPay();
  if (ep && ep.openPaymentPage) {
    try { ep.openPaymentPage(); return { ok: true }; }
    catch (e) { return { ok: false, reason: "ERROR" }; }
  }
  return { ok: false, reason: "NOT_CONFIGURED" };
}

export async function openTrial() {
  const ep = getExtPay();
  if (ep && ep.openTrialPage) {
    try { ep.openTrialPage("7日間"); return { ok: true }; }
    catch (e) { return { ok: false, reason: "ERROR" }; }
  }
  return { ok: false, reason: "NOT_CONFIGURED" };
}
