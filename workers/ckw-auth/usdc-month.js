// AIKin USDC on Base: one payment = one month of the seat (Jacob, 2026-12-31 1:11 PM CT).
// A confirmed USDC payment grants the same seat a paid Stripe $33/month checkout grants (member_billing active, login row
// paid, one seat key), for one calendar month. The grant is a member_billing row whose stripe_subscription_id is
// "usdc:<application id>" and whose current_period_end is the end of that month. No new table or column is needed.
// After current_period_end the row stops counting as paid, on every read, so access ends by itself. Stripe rows are
// never touched by these checks: a row only counts as USDC when its subscription id starts with "usdc:".

export const USDC_SUB_PREFIX = "usdc:";
export const USDC_PRICE_ID = "usdc_base_month";

export function isUsdcBillingRow(row) {
  return !!row && typeof row.stripe_subscription_id === "string" && row.stripe_subscription_id.startsWith(USDC_SUB_PREFIX);
}

const PAID = new Set(["active", "trialing"]);

// True when this is a USDC month that has ended (or has no readable end, which fails closed).
export function usdcMonthOver(row, nowMs = Date.now()) {
  if (!isUsdcBillingRow(row)) return false;
  if (!PAID.has(String(row.status || ""))) return false;
  const end = Date.parse(row.current_period_end || "");
  return !Number.isFinite(end) || end <= nowMs;
}

// True when this row grants access right now.
export function billingRowPaidNow(row, nowMs = Date.now()) {
  return !!row && PAID.has(String(row.status || "")) && !usdcMonthOver(row, nowMs);
}

// One calendar month after `fromIso`, same day of the month (Jan 31 -> Feb 28/29), same time of day. UTC.
export function oneMonthAfter(fromIso) {
  const d = new Date(fromIso);
  const day = d.getUTCDate();
  const y = d.getUTCFullYear(), m = d.getUTCMonth();
  const lastDay = new Date(Date.UTC(y, m + 2, 0)).getUTCDate();
  return new Date(Date.UTC(y, m + 1, Math.min(day, lastDay), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds(), d.getUTCMilliseconds())).toISOString();
}

async function groupKeys(env, memberKey) {
  const keys = new Set([memberKey]);
  try {
    const a = await env.DB.prepare("SELECT alias_key, member_key FROM member_aliases WHERE alias_key = ? OR member_key = ?").bind(memberKey, memberKey).all();
    for (const r of (a && a.results) || []) { keys.add(r.alias_key); keys.add(r.member_key); }
    const roots = [...keys];
    for (const k of roots) {
      const b = await env.DB.prepare("SELECT alias_key FROM member_aliases WHERE member_key = ?").bind(k).all();
      for (const r of (b && b.results) || []) keys.add(r.alias_key);
    }
  } catch (_) { /* no alias table: just this key */ }
  return [...keys];
}

async function groupBillingRows(env, memberKey) {
  const rows = [];
  for (const k of await groupKeys(env, memberKey)) {
    try {
      const r = await env.DB.prepare("SELECT member_key, stripe_subscription_id, status, current_period_end FROM member_billing WHERE member_key = ?").bind(k).first();
      if (r) rows.push(r);
    } catch (err) {
      if (/no such table/i.test(String((err && err.message) || err))) return rows;
      throw err;
    }
  }
  return rows;
}

// For the login row's paid flag: true only when the linked group holds an ended USDC month and nothing else that is paid
// right now. A Stripe member, or a USDC month still running, is never affected. A read error leaves the flag as it is.
export async function usdcSeatEnded(env, memberKey, nowMs = Date.now()) {
  if (!memberKey) return false;
  try {
    const rows = await groupBillingRows(env, memberKey);
    if (rows.some((r) => billingRowPaidNow(r, nowMs))) return false;
    return rows.some((r) => usdcMonthOver(r, nowMs));
  } catch (_) {
    return false;
  }
}
