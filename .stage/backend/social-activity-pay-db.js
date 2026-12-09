/**
 * 社交活动微信支付订单表（独立模块，避免改动巨大的 db.js）
 */
const { query } = require('./db');

function mapRegistrationRow(row) {
  if (!row) return null;
  const feeFen = row.fee_fen != null ? parseInt(row.fee_fen, 10) : 0;
  return {
    id: row.id,
    activityId: row.activity_id,
    memberId: row.member_id || null,
    memberName: row.member_name || '',
    memberPhone: row.member_phone || '',
    note: row.note || '',
    groupId: row.group_id || '',
    groupName: row.group_name || '',
    status: row.status || 'registered',
    feeFen: Number.isFinite(feeFen) ? feeFen : 0,
    feeYuan: Number.isFinite(feeFen) ? feeFen / 100 : 0,
    paymentStatus: row.payment_status || (feeFen > 0 ? 'pending' : 'none'),
    paymentNote: row.payment_note || '',
    paidAt: row.paid_at || null,
    registeredAt: row.registered_at,
    checkedInAt: row.checked_in_at || null,
    checkedIn: !!row.checked_in_at,
  };
}

function mapPayOrderRow(row) {
  if (!row) return null;
  return {
    outTradeNo: row.out_trade_no,
    activityId: row.activity_id,
    registrationId: row.registration_id,
    memberId: row.member_id || null,
    memberPhone: row.member_phone || '',
    openid: row.openid || '',
    feeFen: row.fee_fen != null ? parseInt(row.fee_fen, 10) || 0 : 0,
    status: row.status || 'created',
    prepayId: row.prepay_id || '',
    transactionId: row.transaction_id || '',
    description: row.description || '',
    rawNotify: row.raw_notify || null,
    createdAt: row.created_at,
    paidAt: row.paid_at || null,
    outRefundNo: row.out_refund_no || '',
    refundId: row.refund_id || '',
    refundFen: row.refund_fen != null ? parseInt(row.refund_fen, 10) || 0 : 0,
    refundedAt: row.refunded_at || null,
    platformFen: row.platform_fen != null ? parseInt(row.platform_fen, 10) || 0 : 0,
    hostFen: row.host_fen != null ? parseInt(row.host_fen, 10) || 0 : 0,
    settlementStatus: row.settlement_status || 'none',
    profitSharingNo: row.profit_sharing_no || '',
    profitSharingId: row.profit_sharing_id || '',
    settledAt: row.settled_at || null,
    hostOpenid: row.host_openid || '',
    profitSharing: !!row.profit_sharing,
  };
}

async function ensureSocialActivityPayOrdersTable() {
  await query(`
    CREATE TABLE IF NOT EXISTS social_activity_pay_orders (
      out_trade_no TEXT PRIMARY KEY,
      activity_id TEXT NOT NULL REFERENCES social_activities(activity_id) ON DELETE CASCADE,
      registration_id INTEGER NOT NULL REFERENCES social_activity_registrations(id) ON DELETE CASCADE,
      member_id TEXT,
      member_phone TEXT NOT NULL DEFAULT '',
      openid TEXT NOT NULL DEFAULT '',
      fee_fen INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'created',
      prepay_id TEXT NOT NULL DEFAULT '',
      transaction_id TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      raw_notify JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      paid_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS idx_sapo_registration ON social_activity_pay_orders (registration_id);
    CREATE INDEX IF NOT EXISTS idx_sapo_activity ON social_activity_pay_orders (activity_id);
    CREATE INDEX IF NOT EXISTS idx_sapo_status ON social_activity_pay_orders (status);
  `);
  await query(`
    ALTER TABLE social_activity_pay_orders
      ADD COLUMN IF NOT EXISTS out_refund_no TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS refund_id TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS refund_fen INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS refunded_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS platform_fen INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS host_fen INTEGER NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS settlement_status TEXT NOT NULL DEFAULT 'none',
      ADD COLUMN IF NOT EXISTS profit_sharing_no TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS profit_sharing_id TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS settled_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS host_openid TEXT NOT NULL DEFAULT '',
      ADD COLUMN IF NOT EXISTS profit_sharing BOOLEAN NOT NULL DEFAULT FALSE;
  `);
}

async function getSocialActivityRegistrationById(registrationId) {
  const id = parseInt(registrationId, 10);
  if (!Number.isFinite(id) || id <= 0) return null;
  const { rows } = await query(
    `SELECT * FROM social_activity_registrations WHERE id = $1`,
    [id]
  );
  return mapRegistrationRow(rows[0]);
}

async function createSocialActivityPayOrder(entry) {
  await ensureSocialActivityPayOrdersTable();
  const { rows } = await query(
    `INSERT INTO social_activity_pay_orders
      (out_trade_no, activity_id, registration_id, member_id, member_phone, openid,
       fee_fen, status, description, platform_fen, host_fen, profit_sharing, host_openid, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, 'created', $8, $9, $10, $11, $12, NOW())
     RETURNING *`,
    [
      entry.outTradeNo || entry.out_trade_no,
      entry.activityId || entry.activity_id,
      entry.registrationId || entry.registration_id,
      entry.memberId || entry.member_id || null,
      entry.memberPhone || entry.member_phone || '',
      entry.openid || '',
      Math.max(0, parseInt(entry.feeFen ?? entry.fee_fen ?? 0, 10) || 0),
      String(entry.description || '').slice(0, 120),
      Math.max(0, parseInt(entry.platformFen ?? entry.platform_fen ?? 0, 10) || 0),
      Math.max(0, parseInt(entry.hostFen ?? entry.host_fen ?? 0, 10) || 0),
      !!(entry.profitSharing ?? entry.profit_sharing),
      entry.hostOpenid || entry.host_openid || '',
    ]
  );
  return mapPayOrderRow(rows[0]);
}

async function updateSocialActivityPayOrder(outTradeNo, patch = {}) {
  await ensureSocialActivityPayOrdersTable();
  const fields = [];
  const params = [];
  const map = {
    prepayId: 'prepay_id',
    prepay_id: 'prepay_id',
    status: 'status',
    openid: 'openid',
    transactionId: 'transaction_id',
    transaction_id: 'transaction_id',
  };
  Object.entries(map).forEach(([key, col]) => {
    if (patch[key] !== undefined) {
      params.push(patch[key]);
      fields.push(`${col} = $${params.length}`);
    }
  });
  if (!fields.length) return getSocialActivityPayOrder(outTradeNo);
  params.push(outTradeNo);
  const { rows } = await query(
    `UPDATE social_activity_pay_orders SET ${fields.join(', ')}
     WHERE out_trade_no = $${params.length}
     RETURNING *`,
    params
  );
  return mapPayOrderRow(rows[0]);
}

async function getSocialActivityPayOrder(outTradeNo) {
  const no = String(outTradeNo || '').trim();
  if (!no) return null;
  await ensureSocialActivityPayOrdersTable();
  const { rows } = await query(
    `SELECT * FROM social_activity_pay_orders WHERE out_trade_no = $1`,
    [no]
  );
  return mapPayOrderRow(rows[0]);
}

async function findOpenPayOrderForRegistration(registrationId) {
  const id = parseInt(registrationId, 10);
  if (!Number.isFinite(id) || id <= 0) return null;
  await ensureSocialActivityPayOrdersTable();
  const { rows } = await query(
    `SELECT * FROM social_activity_pay_orders
     WHERE registration_id = $1 AND status IN ('created', 'paying')
     ORDER BY created_at DESC LIMIT 1`,
    [id]
  );
  return mapPayOrderRow(rows[0]);
}

async function markSocialActivityPayOrderPaid(outTradeNo, extras = {}) {
  await ensureSocialActivityPayOrdersTable();
  const { rows } = await query(
    `UPDATE social_activity_pay_orders
     SET status = 'paid',
         paid_at = COALESCE(paid_at, NOW()),
         transaction_id = COALESCE(NULLIF($2, ''), transaction_id),
         raw_notify = COALESCE($3::jsonb, raw_notify),
         settlement_status = CASE
           WHEN settlement_status = 'none' AND host_fen > 0 THEN 'pending'
           ELSE settlement_status
         END
     WHERE out_trade_no = $1
     RETURNING *`,
    [
      outTradeNo,
      String(extras.transactionId || extras.transaction_id || ''),
      extras.rawNotify ? JSON.stringify(extras.rawNotify) : null,
    ]
  );
  return mapPayOrderRow(rows[0]);
}

async function findPaidPayOrderForRegistration(registrationId) {
  const id = parseInt(registrationId, 10);
  if (!Number.isFinite(id) || id <= 0) return null;
  await ensureSocialActivityPayOrdersTable();
  const { rows } = await query(
    `SELECT * FROM social_activity_pay_orders
     WHERE registration_id = $1 AND status = 'paid'
     ORDER BY paid_at DESC NULLS LAST, created_at DESC
     LIMIT 1`,
    [id]
  );
  return mapPayOrderRow(rows[0]);
}

async function markSocialActivityPayOrderRefunding(outTradeNo, patch = {}) {
  await ensureSocialActivityPayOrdersTable();
  const { rows } = await query(
    `UPDATE social_activity_pay_orders
     SET status = 'refunding',
         out_refund_no = COALESCE(NULLIF($2, ''), out_refund_no),
         refund_fen = COALESCE($3, refund_fen),
         settlement_status = CASE
           WHEN settlement_status IN ('pending', 'processing') THEN 'cancelled'
           ELSE settlement_status
         END
     WHERE out_trade_no = $1 AND status IN ('paid', 'refunding')
     RETURNING *`,
    [
      outTradeNo,
      String(patch.outRefundNo || patch.out_refund_no || ''),
      patch.refundFen != null ? parseInt(patch.refundFen, 10) || 0 : null,
    ]
  );
  return mapPayOrderRow(rows[0]);
}

async function markSocialActivityPayOrderRefunded(outTradeNo, extras = {}) {
  await ensureSocialActivityPayOrdersTable();
  const { rows } = await query(
    `UPDATE social_activity_pay_orders
     SET status = 'refunded',
         refunded_at = COALESCE(refunded_at, NOW()),
         refund_id = COALESCE(NULLIF($2, ''), refund_id),
         out_refund_no = COALESCE(NULLIF($3, ''), out_refund_no),
         refund_fen = COALESCE($4, refund_fen),
         settlement_status = 'cancelled'
     WHERE out_trade_no = $1
     RETURNING *`,
    [
      outTradeNo,
      String(extras.refundId || extras.refund_id || ''),
      String(extras.outRefundNo || extras.out_refund_no || ''),
      extras.refundFen != null ? parseInt(extras.refundFen, 10) || 0 : null,
    ]
  );
  return mapPayOrderRow(rows[0]);
}

async function closeSocialActivityPayOrder(outTradeNo) {
  await ensureSocialActivityPayOrdersTable();
  const { rows } = await query(
    `UPDATE social_activity_pay_orders
     SET status = 'closed'
     WHERE out_trade_no = $1 AND status IN ('created', 'paying')
     RETURNING *`,
    [outTradeNo]
  );
  return mapPayOrderRow(rows[0]);
}

async function getSocialActivityPayOrderByRefundNo(outRefundNo) {
  const no = String(outRefundNo || '').trim();
  if (!no) return null;
  await ensureSocialActivityPayOrdersTable();
  const { rows } = await query(
    `SELECT * FROM social_activity_pay_orders WHERE out_refund_no = $1 LIMIT 1`,
    [no]
  );
  return mapPayOrderRow(rows[0]);
}

async function listPaidPayOrdersForSettlement(activityId) {
  await ensureSocialActivityPayOrdersTable();
  const { rows } = await query(
    `SELECT * FROM social_activity_pay_orders
     WHERE activity_id = $1
       AND status = 'paid'
       AND settlement_status IN ('pending', 'failed')
       AND host_fen > 0
     ORDER BY paid_at ASC NULLS LAST, created_at ASC`,
    [activityId]
  );
  return rows.map(mapPayOrderRow);
}

async function listPayOrdersByActivity(activityId) {
  await ensureSocialActivityPayOrdersTable();
  const { rows } = await query(
    `SELECT * FROM social_activity_pay_orders
     WHERE activity_id = $1
     ORDER BY created_at DESC`,
    [activityId]
  );
  return rows.map(mapPayOrderRow);
}

async function markSocialActivityPayOrderSettling(outTradeNo, patch = {}) {
  await ensureSocialActivityPayOrdersTable();
  const { rows } = await query(
    `UPDATE social_activity_pay_orders
     SET settlement_status = 'processing',
         profit_sharing_no = COALESCE(NULLIF($2, ''), profit_sharing_no),
         host_openid = COALESCE(NULLIF($3, ''), host_openid)
     WHERE out_trade_no = $1 AND status = 'paid'
     RETURNING *`,
    [
      outTradeNo,
      String(patch.profitSharingNo || patch.profit_sharing_no || ''),
      String(patch.hostOpenid || patch.host_openid || ''),
    ]
  );
  return mapPayOrderRow(rows[0]);
}

async function markSocialActivityPayOrderSettled(outTradeNo, extras = {}) {
  await ensureSocialActivityPayOrdersTable();
  const { rows } = await query(
    `UPDATE social_activity_pay_orders
     SET settlement_status = 'settled',
         settled_at = COALESCE(settled_at, NOW()),
         profit_sharing_id = COALESCE(NULLIF($2, ''), profit_sharing_id),
         profit_sharing_no = COALESCE(NULLIF($3, ''), profit_sharing_no)
     WHERE out_trade_no = $1
     RETURNING *`,
    [
      outTradeNo,
      String(extras.profitSharingId || extras.profit_sharing_id || ''),
      String(extras.profitSharingNo || extras.profit_sharing_no || ''),
    ]
  );
  return mapPayOrderRow(rows[0]);
}

async function markSocialActivityPayOrderSettleFailed(outTradeNo, note = '') {
  await ensureSocialActivityPayOrdersTable();
  const { rows } = await query(
    `UPDATE social_activity_pay_orders
     SET settlement_status = 'failed',
         description = CASE
           WHEN $2 <> '' THEN LEFT(description || ' |结算失败:' || $2, 200)
           ELSE description
         END
     WHERE out_trade_no = $1
     RETURNING *`,
    [outTradeNo, String(note || '').slice(0, 80)]
  );
  return mapPayOrderRow(rows[0]);
}

async function markSocialRegistrationRefunded(activityId, registrationId, note = '') {
  const { rows } = await query(
    `UPDATE social_activity_registrations
     SET status = 'cancelled',
         payment_status = 'refunded',
         payment_note = COALESCE(NULLIF($3, ''), payment_note)
     WHERE activity_id = $1 AND id = $2
     RETURNING *`,
    [activityId, registrationId, String(note || '').slice(0, 200)]
  );
  return mapRegistrationRow(rows[0]);
}

async function getActivitySettlementSummary(activityId) {
  await ensureSocialActivityPayOrdersTable();
  const { rows } = await query(
    `SELECT
       COUNT(*) FILTER (WHERE status = 'paid')::int AS paid_count,
       COALESCE(SUM(fee_fen) FILTER (WHERE status = 'paid'), 0)::int AS paid_fen,
       COALESCE(SUM(host_fen) FILTER (WHERE status = 'paid' AND settlement_status IN ('pending','failed')), 0)::int AS pending_host_fen,
       COALESCE(SUM(host_fen) FILTER (WHERE settlement_status = 'settled'), 0)::int AS settled_host_fen,
       COALESCE(SUM(platform_fen) FILTER (WHERE status = 'paid'), 0)::int AS platform_fen,
       COALESCE(SUM(refund_fen) FILTER (WHERE status = 'refunded'), 0)::int AS refunded_fen,
       COUNT(*) FILTER (WHERE settlement_status = 'pending')::int AS pending_count
     FROM social_activity_pay_orders
     WHERE activity_id = $1`,
    [activityId]
  );
  const row = rows[0] || {};
  return {
    paidCount: row.paid_count || 0,
    paidFen: row.paid_fen || 0,
    pendingHostFen: row.pending_host_fen || 0,
    settledHostFen: row.settled_host_fen || 0,
    platformFen: row.platform_fen || 0,
    refundedFen: row.refunded_fen || 0,
    pendingCount: row.pending_count || 0,
  };
}

module.exports = {
  ensureSocialActivityPayOrdersTable,
  getSocialActivityRegistrationById,
  createSocialActivityPayOrder,
  updateSocialActivityPayOrder,
  getSocialActivityPayOrder,
  findOpenPayOrderForRegistration,
  markSocialActivityPayOrderPaid,
  findPaidPayOrderForRegistration,
  markSocialActivityPayOrderRefunding,
  markSocialActivityPayOrderRefunded,
  closeSocialActivityPayOrder,
  getSocialActivityPayOrderByRefundNo,
  listPaidPayOrdersForSettlement,
  listPayOrdersByActivity,
  markSocialActivityPayOrderSettling,
  markSocialActivityPayOrderSettled,
  markSocialActivityPayOrderSettleFailed,
  markSocialRegistrationRefunded,
  getActivitySettlementSummary,
};
