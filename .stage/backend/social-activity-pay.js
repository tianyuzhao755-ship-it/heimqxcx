const db = require('./db');
const payDb = require('./social-activity-pay-db');
const wechatPay = require('./wechat-pay');
const coalGrowth = require('./coal-growth');

// 将支付订单相关方法挂到 db，供本模块统一调用
Object.assign(db, payDb);

function normalizePhone(raw) {
  return String(raw || '').replace(/\s/g, '').replace(/\D/g, '');
}

function memberDisplayName(member) {
  const profile = member?.profile || {};
  return String(profile.nickname || profile.name || profile.realName || '').trim()
    || `会员${String(member?.memberId || '').slice(-4)}`;
}

async function resolveOpenidForMember(member, hints = {}) {
  const hinted = String(hints.openid || '').trim();
  if (hinted) return hinted;

  const fromMeta = String(member?.meta?.wechatOpenid || '').trim();
  if (fromMeta) return fromMeta;

  if (member?.memberId) {
    const byMember = await db.findAppUserByMemberId(member.memberId);
    const oid = String(byMember?.openid || '').trim();
    if (oid) return oid;
  }

  const phone = normalizePhone(hints.phone || member?.profile?.phone);
  if (/^1\d{10}$/.test(phone) && typeof db.findAppUserByPhone === 'function') {
    const byPhone = await db.findAppUserByPhone(phone);
    const oid = String(byPhone?.openid || '').trim();
    if (oid) return oid;
  }

  return '';
}

/** 将 openid 写回会员 meta / coal_app_users，避免下次支付再丢 */
async function ensureMemberOpenidBound(member, openid, phone) {
  const oid = String(openid || '').trim();
  if (!member?.memberId || !oid) return member;

  let changed = false;
  const meta = { ...(member.meta || {}) };
  if (meta.wechatOpenid !== oid) {
    meta.wechatOpenid = oid;
    meta.wechatBoundAt = meta.wechatBoundAt || new Date().toISOString();
    meta.wechatBindSource = meta.wechatBindSource || 'social-pay';
    member.meta = meta;
    changed = true;
  }

  try {
    if (changed && typeof db.upsertMember === 'function') {
      await db.upsertMember(member);
    }
  } catch (e) {
    console.warn('[social-pay] bind member openid meta:', e.message);
  }

  try {
    if (typeof db.upsertAppUser === 'function') {
      await db.upsertAppUser({
        memberId: member.memberId,
        phone: normalizePhone(phone || member.profile?.phone) || '',
        openid: oid,
        nickname: memberDisplayName(member),
        lastLoginAt: new Date().toISOString(),
      });
    }
  } catch (e) {
    console.warn('[social-pay] bind app user openid:', e.message);
  }

  return member;
}

function makeOutTradeNo(activityId, registrationId) {
  const ts = Date.now().toString(36);
  const rnd = Math.floor(Math.random() * 9000 + 1000).toString(36);
  const aid = String(activityId || '').replace(/[^a-zA-Z0-9]/g, '').slice(-8);
  return `SA${aid}${registrationId}${ts}${rnd}`.slice(0, 32);
}

function makeOutRefundNo(outTradeNo) {
  return `RF${String(outTradeNo || '').slice(-20)}${Date.now().toString(36)}`.slice(0, 32);
}

function makeProfitSharingNo(outTradeNo) {
  return `PS${String(outTradeNo || '').slice(-20)}${Date.now().toString(36)}`.slice(0, 32);
}

async function resolveHostOpenid(activity) {
  const creatorMemberId = String(activity?.creatorMemberId || '').trim();
  if (creatorMemberId) {
    const member = await db.findMemberById(creatorMemberId);
    if (member) {
      const oid = await resolveOpenidForMember(member);
      if (oid) return oid;
    }
  }
  const phone = normalizePhone(activity?.creatorPhone);
  if (/^1\d{10}$/.test(phone)) {
    const member = await db.findMemberByPhone(phone);
    if (member) return resolveOpenidForMember(member, { phone });
  }
  return '';
}

/**
 * 为待支付报名创建/复用微信支付单，返回 wx.requestPayment 参数
 */
async function createPaymentForRegistration(activityId, phone, body = {}) {
  let normalized = normalizePhone(phone || body.phone);
  let member = null;
  const memberId = String(body.memberId || body.member_id || '').trim();
  if (memberId) {
    member = await db.findMemberById(memberId);
    if (member) {
      const fromProfile = normalizePhone(member.profile?.phone);
      if (/^1\d{10}$/.test(fromProfile)) normalized = fromProfile;
    }
  }
  if (!member && /^1\d{10}$/.test(normalized)) {
    member = await db.findMemberByPhone(normalized);
  }
  if (!/^1\d{10}$/.test(normalized) && !member) {
    return { error: '请输入正确的 11 位手机号' };
  }
  if (!member) return { error: '未找到该手机号对应的会员', notFound: true };
  if (!/^1\d{10}$/.test(normalized)) {
    normalized = normalizePhone(member.profile?.phone);
  }
  if (!/^1\d{10}$/.test(normalized)) {
    return { error: '会员资料缺少有效手机号' };
  }

  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };

  let registration =
    (await db.getSocialActivityRegistration(activityId, normalized)) ||
    (member.memberId && typeof db.getSocialActivityRegistrationByMemberId === 'function'
      ? await db.getSocialActivityRegistrationByMemberId(activityId, member.memberId)
      : null);
  if (!registration) return { error: '请先报名活动' };
  if (registration.paymentStatus === 'paid' || registration.status === 'registered') {
    if (registration.feeFen <= 0 || registration.paymentStatus === 'paid') {
      return {
        alreadyPaid: true,
        registration,
        activity,
      };
    }
  }
  if (registration.status !== 'pending_payment' && registration.paymentStatus !== 'pending') {
    return { error: '当前报名无需支付' };
  }
  const feeFen = Math.max(0, parseInt(registration.feeFen, 10) || 0);
  if (feeFen <= 0) {
    return { error: '当前报名无需支付' };
  }

  if (!wechatPay.isConfigured()) {
    return {
      error: '微信支付尚未开通，请联系主办方线下收款后确认报名',
      code: 'PAY_NOT_CONFIGURED',
      needPay: true,
      payUnavailable: true,
      registration,
      feeFen,
      feeYuan: feeFen / 100,
    };
  }

  const hintOpenid = String(
    body.openid
    || body.wechatOpenid
    || body.wechat_openid
    || body.authOpenid
    || ''
  ).trim();
  let openid = await resolveOpenidForMember(member, {
    openid: hintOpenid,
    phone: normalized,
  });
  if (openid) {
    member = await ensureMemberOpenidBound(member, openid, normalized);
  }
  if (!openid && !wechatPay.isMockMode()) {
    return {
      error: '未绑定微信身份，请退出小程序后重新登录再支付',
      code: 'OPENID_REQUIRED',
      needPay: true,
    };
  }

  const split = wechatPay.splitFee(feeFen);
  const hostOpenid = await resolveHostOpenid(activity);
  const profitSharing = wechatPay.getConfig().profitSharing && split.hostFen > 0;

  const existing = await db.findOpenPayOrderForRegistration(registration.id);
  let order = existing;
  if (!order || order.status === 'closed') {
    const outTradeNo = makeOutTradeNo(activityId, registration.id);
    order = await db.createSocialActivityPayOrder({
      outTradeNo,
      activityId,
      registrationId: registration.id,
      memberId: member.memberId,
      memberPhone: normalized,
      openid: openid || '',
      feeFen,
      description: `${activity.title || '活动'}报名`.slice(0, 120),
      platformFen: split.platformFen,
      hostFen: split.hostFen,
      profitSharing,
      hostOpenid,
    });
  }

  const prepay = await wechatPay.createJsapiPrepay({
    outTradeNo: order.outTradeNo,
    description: order.description || `${activity.title || '活动'}报名`,
    feeFen,
    openid: openid || order.openid,
    profitSharing,
  });
  if (prepay.error) return prepay;

  order = await db.updateSocialActivityPayOrder(order.outTradeNo, {
    prepayId: prepay.prepayId,
    status: 'paying',
    openid: openid || order.openid,
  });

  const payment = wechatPay.buildMiniProgramPayParams(prepay.prepayId);
  return {
    needPay: true,
    mock: !!prepay.mock || !!payment.mock,
    outTradeNo: order.outTradeNo,
    feeFen,
    feeYuan: feeFen / 100,
    registration,
    payment,
  };
}

async function fulfillPaidOrder(outTradeNo, extras = {}) {
  const order = await db.getSocialActivityPayOrder(outTradeNo);
  if (!order) return { error: '订单不存在', notFound: true };
  if (order.status === 'paid') {
    const registration = await db.getSocialActivityRegistrationById(order.registrationId);
    return { alreadyPaid: true, order, registration };
  }

  const updatedOrder = await db.markSocialActivityPayOrderPaid(outTradeNo, {
    transactionId: extras.transactionId || '',
    rawNotify: extras.rawNotify || null,
  });
  const registration = await db.markSocialRegistrationPaid(
    order.activityId,
    order.registrationId,
    extras.note || `微信支付 ${extras.transactionId || outTradeNo}`
  );

  try {
    await coalGrowth.award({
      phone: order.memberPhone,
      memberId: order.memberId,
      eventType: 'activity_join',
      refId: order.activityId,
    });
  } catch (e) {
    console.warn('[coal-growth] activity_join after pay:', e.message);
  }

  return { ok: true, order: updatedOrder, registration };
}

async function handleWechatNotify(body) {
  if (wechatPay.isMockMode() && body?.mock === true && body?.out_trade_no) {
    return fulfillPaidOrder(String(body.out_trade_no), {
      transactionId: String(body.transaction_id || `mock_${Date.now()}`),
      note: '模拟支付',
      rawNotify: body,
    });
  }

  const resource = body?.resource;
  if (!resource) return { error: '通知缺少 resource' };
  const decrypted = wechatPay.decryptNotifyResource(resource);
  if (decrypted.error) return decrypted;
  const data = decrypted.data || {};
  const outTradeNo = String(data.out_trade_no || '').trim();
  const tradeState = String(data.trade_state || '').trim();
  if (!outTradeNo) return { error: '通知缺少 out_trade_no' };
  if (tradeState && tradeState !== 'SUCCESS') {
    return { ignored: true, tradeState };
  }
  return fulfillPaidOrder(outTradeNo, {
    transactionId: String(data.transaction_id || ''),
    rawNotify: data,
  });
}

/** 客户端支付成功后主动查询并同步（兜底，以回调为准） */
async function syncPaymentStatus(activityId, phone, outTradeNo) {
  const normalized = normalizePhone(phone);
  if (!/^1\d{10}$/.test(normalized)) {
    return { error: '请输入正确的 11 位手机号' };
  }
  const registration = await db.getSocialActivityRegistration(activityId, normalized);
  if (!registration) return { error: '未找到报名记录', notFound: true };

  if (registration.paymentStatus === 'paid' && registration.status === 'registered') {
    return { paid: true, registration };
  }

  const tradeNo = String(outTradeNo || '').trim();
  if (tradeNo && wechatPay.isMockMode()) {
    const fulfilled = await fulfillPaidOrder(tradeNo, {
      transactionId: `mock_sync_${Date.now()}`,
      note: '模拟支付同步',
    });
    if (fulfilled.error) return fulfilled;
    return { paid: true, registration: fulfilled.registration, mock: true };
  }

  if (tradeNo) {
    const order = await db.getSocialActivityPayOrder(tradeNo);
    if (order?.status === 'paid') {
      const reg = await db.getSocialActivityRegistrationById(order.registrationId);
      return { paid: true, registration: reg };
    }
  }

  return {
    paid: false,
    registration,
    message: '支付结果确认中，请稍后刷新',
  };
}

async function markRegistrationPaidByAdmin(activityId, registrationId, note) {
  const registration = await db.markSocialRegistrationPaid(
    activityId,
    registrationId,
    note || '管理员确认收款'
  );
  if (!registration) return { error: '报名记录不存在或状态无效', notFound: true };
  const openOrder = await db.findOpenPayOrderForRegistration(registrationId);
  if (openOrder && openOrder.status !== 'paid') {
    await db.markSocialActivityPayOrderPaid(openOrder.outTradeNo, {
      transactionId: '',
      note: note || '管理员确认收款',
    });
  }
  return { ok: true, registration };
}

/**
 * 取消报名前处理支付：待支付关单；已支付发起退款
 */
async function refundOrCloseOnCancel(activityId, registration) {
  if (!registration) return { refund: null };

  if (registration.status === 'pending_payment' || registration.paymentStatus === 'pending') {
    const openOrder = await db.findOpenPayOrderForRegistration(registration.id);
    if (openOrder) await db.closeSocialActivityPayOrder(openOrder.outTradeNo);
    return { refund: null, closed: !!openOrder };
  }

  if (registration.paymentStatus !== 'paid' || !(registration.feeFen > 0)) {
    return { refund: null };
  }

  const order = await db.findPaidPayOrderForRegistration(registration.id);
  if (!order) {
    // 线下确认收款等无微信支付单：仅标记退款状态，由主办方线下退
    await db.markSocialRegistrationRefunded(
      activityId,
      registration.id,
      '取消报名（无微信订单，请线下退款）'
    );
    return {
      refund: {
        offline: true,
        feeFen: registration.feeFen,
        feeYuan: registration.feeFen / 100,
        message: '已取消报名，费用请联系主办方线下退还',
      },
    };
  }

  if (order.status === 'refunded') {
    return {
      refund: {
        already: true,
        feeFen: order.refundFen || order.feeFen,
        feeYuan: (order.refundFen || order.feeFen) / 100,
      },
    };
  }

  if (!wechatPay.isConfigured()) {
    return { error: '微信支付未配置，无法自动退款，请联系客服' };
  }

  const outRefundNo = order.outRefundNo || makeOutRefundNo(order.outTradeNo);
  await db.markSocialActivityPayOrderRefunding(order.outTradeNo, {
    outRefundNo,
    refundFen: order.feeFen,
  });

  const refundRes = await wechatPay.createRefund({
    outTradeNo: order.outTradeNo,
    outRefundNo,
    totalFen: order.feeFen,
    refundFen: order.feeFen,
    reason: '用户取消活动报名',
  });
  if (refundRes.error) return refundRes;

  if (refundRes.mock || refundRes.status === 'SUCCESS') {
    await db.markSocialActivityPayOrderRefunded(order.outTradeNo, {
      refundId: refundRes.refundId || '',
      outRefundNo,
      refundFen: order.feeFen,
    });
    await db.markSocialRegistrationRefunded(
      activityId,
      registration.id,
      `微信退款 ${refundRes.refundId || outRefundNo}`
    );
    return {
      refund: {
        ok: true,
        mock: !!refundRes.mock,
        feeFen: order.feeFen,
        feeYuan: order.feeFen / 100,
        outRefundNo,
        message: '已取消报名，报名费将原路退回',
      },
    };
  }

  // PROCESSING：先取消报名，退款结果靠回调确认
  await db.markSocialRegistrationRefunded(
    activityId,
    registration.id,
    `退款处理中 ${outRefundNo}`
  );
  return {
    refund: {
      ok: true,
      processing: true,
      feeFen: order.feeFen,
      feeYuan: order.feeFen / 100,
      outRefundNo,
      message: '已取消报名，退款处理中，请留意微信退款通知',
    },
  };
}

async function handleRefundNotify(body) {
  if (wechatPay.isMockMode() && body?.mock === true && body?.out_refund_no) {
    const order = await db.getSocialActivityPayOrderByRefundNo(String(body.out_refund_no));
    if (!order) return { error: '退款单不存在', notFound: true };
    await db.markSocialActivityPayOrderRefunded(order.outTradeNo, {
      refundId: String(body.refund_id || `mock_${Date.now()}`),
      outRefundNo: String(body.out_refund_no),
      refundFen: order.feeFen,
    });
    await db.markSocialRegistrationRefunded(
      order.activityId,
      order.registrationId,
      '模拟退款成功'
    );
    return { ok: true };
  }

  const resource = body?.resource;
  if (!resource) return { error: '通知缺少 resource' };
  const decrypted = wechatPay.decryptNotifyResource(resource);
  if (decrypted.error) return decrypted;
  const data = decrypted.data || {};
  const outRefundNo = String(data.out_refund_no || '').trim();
  const refundStatus = String(data.refund_status || data.status || '').trim();
  if (!outRefundNo) return { error: '通知缺少 out_refund_no' };
  if (refundStatus && refundStatus !== 'SUCCESS') {
    return { ignored: true, refundStatus };
  }
  const order = await db.getSocialActivityPayOrderByRefundNo(outRefundNo)
    || (data.out_trade_no ? await db.getSocialActivityPayOrder(String(data.out_trade_no)) : null);
  if (!order) return { error: '退款对应订单不存在', notFound: true };

  await db.markSocialActivityPayOrderRefunded(order.outTradeNo, {
    refundId: String(data.refund_id || ''),
    outRefundNo,
    refundFen: data.amount?.refund != null ? parseInt(data.amount.refund, 10) : order.feeFen,
  });
  await db.markSocialRegistrationRefunded(
    order.activityId,
    order.registrationId,
    `微信退款成功 ${data.refund_id || outRefundNo}`
  );
  return { ok: true, order };
}

function resolveActivityPhase(activity) {
  if (!activity) return 'upcoming';
  const now = Date.now();
  const start = activity.startAt ? new Date(activity.startAt).getTime() : null;
  const end = activity.endAt ? new Date(activity.endAt).getTime() : null;
  if (end && !Number.isNaN(end) && now > end) return 'ended';
  if (start && !Number.isNaN(start) && now >= start) return 'ongoing';
  return 'upcoming';
}

async function getSettlementOverview(activityId, phone) {
  const normalized = normalizePhone(phone);
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };

  const creatorPhone = normalizePhone(activity.creatorPhone);
  if (!/^1\d{10}$/.test(normalized) || normalized !== creatorPhone) {
    // 也允许 creatorMemberId 匹配
    const member = await db.findMemberByPhone(normalized);
    const mid = member?.memberId || '';
    if (!mid || mid !== String(activity.creatorMemberId || '')) {
      return { error: '仅主办方可查看结算' };
    }
  }

  const summary = await db.getActivitySettlementSummary(activityId);
  const phase = resolveActivityPhase(activity);
  const cfg = wechatPay.getConfig();
  return {
    activityId,
    phase,
    canSettle: phase === 'ended' && summary.pendingHostFen > 0,
    profitSharingEnabled: cfg.profitSharing,
    platformFeeBps: cfg.platformFeeBps,
    summary: {
      ...summary,
      paidYuan: summary.paidFen / 100,
      pendingHostYuan: summary.pendingHostFen / 100,
      settledHostYuan: summary.settledHostFen / 100,
      platformYuan: summary.platformFen / 100,
      refundedYuan: summary.refundedFen / 100,
    },
  };
}

async function settleOneOrder(order, hostOpenid, activityTitle) {
  if (!order || order.status !== 'paid') return { skipped: true };
  if (order.settlementStatus === 'settled') return { already: true, order };
  if (!(order.hostFen > 0)) {
    await db.markSocialActivityPayOrderSettled(order.outTradeNo, {});
    return { skipped: true, order };
  }

  if (!order.transactionId && !wechatPay.isMockMode()) {
    await db.markSocialActivityPayOrderSettleFailed(order.outTradeNo, '缺少微信交易号');
    return { error: '缺少微信交易号，无法分账' };
  }

  if (!hostOpenid && !wechatPay.isMockMode()) {
    await db.markSocialActivityPayOrderSettleFailed(order.outTradeNo, '主办方未绑定微信');
    return { error: '主办方未绑定微信 openid，无法分账到账' };
  }

  if (!wechatPay.getConfig().profitSharing && !wechatPay.isMockMode()) {
    // 未开通分账：标记待人工打款
    await db.markSocialActivityPayOrderSettleFailed(order.outTradeNo, '未开通微信分账');
    return {
      error: '未开通微信分账（WECHAT_PAY_PROFIT_SHARING=1），请线下结算或开通后重试',
      code: 'PROFIT_SHARING_OFF',
    };
  }

  const outOrderNo = order.profitSharingNo || makeProfitSharingNo(order.outTradeNo);
  await db.markSocialActivityPayOrderSettling(order.outTradeNo, {
    profitSharingNo: outOrderNo,
    hostOpenid: hostOpenid || order.hostOpenid,
  });

  const ps = await wechatPay.createProfitSharingOrder({
    transactionId: order.transactionId || `mock_tx_${order.outTradeNo}`,
    outOrderNo,
    openid: hostOpenid || order.hostOpenid || 'mock_host_openid',
    amountFen: order.hostFen,
    description: `${activityTitle || '活动'}报名分成`.slice(0, 80),
  });
  if (ps.error) {
    await db.markSocialActivityPayOrderSettleFailed(order.outTradeNo, ps.error);
    return ps;
  }

  const settled = await db.markSocialActivityPayOrderSettled(order.outTradeNo, {
    profitSharingId: ps.orderId || '',
    profitSharingNo: outOrderNo,
  });
  return { ok: true, order: settled, mock: !!ps.mock };
}

/**
 * 主办方在活动结束后申请分账结算
 */
async function settleActivityByCreator(activityId, phone) {
  const normalized = normalizePhone(phone);
  if (!/^1\d{10}$/.test(normalized)) {
    return { error: '请输入正确的 11 位手机号' };
  }
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };

  const member = await db.findMemberByPhone(normalized);
  const isCreator =
    (member?.memberId && member.memberId === String(activity.creatorMemberId || ''))
    || normalizePhone(activity.creatorPhone) === normalized;
  if (!isCreator) return { error: '仅主办方可申请结算' };

  const phase = resolveActivityPhase(activity);
  if (phase !== 'ended') {
    return { error: '活动结束后才可申请分账结算' };
  }

  const hostOpenid = await resolveHostOpenid(activity);
  const orders = await db.listPaidPayOrdersForSettlement(activityId);
  if (!orders.length) {
    return { error: '暂无可结算订单', summary: await db.getActivitySettlementSummary(activityId) };
  }

  const results = [];
  let successFen = 0;
  let failCount = 0;
  for (const order of orders) {
    const r = await settleOneOrder(order, hostOpenid, activity.title);
    results.push({ outTradeNo: order.outTradeNo, ...r });
    if (r.ok) successFen += order.hostFen;
    if (r.error) failCount += 1;
  }

  const overview = await getSettlementOverview(activityId, normalized);
  return {
    ok: failCount === 0,
    settledHostFen: successFen,
    settledHostYuan: successFen / 100,
    failCount,
    results,
    ...overview,
  };
}

async function settleActivityByAdmin(activityId) {
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: '活动不存在', notFound: true };
  const hostOpenid = await resolveHostOpenid(activity);
  const orders = await db.listPaidPayOrdersForSettlement(activityId);
  const results = [];
  let successFen = 0;
  for (const order of orders) {
    const r = await settleOneOrder(order, hostOpenid, activity.title);
    results.push({ outTradeNo: order.outTradeNo, ...r });
    if (r.ok) successFen += order.hostFen;
  }
  const summary = await db.getActivitySettlementSummary(activityId);
  return {
    ok: true,
    settledHostFen: successFen,
    settledHostYuan: successFen / 100,
    results,
    summary,
  };
}

module.exports = {
  createPaymentForRegistration,
  handleWechatNotify,
  handleRefundNotify,
  syncPaymentStatus,
  markRegistrationPaidByAdmin,
  refundOrCloseOnCancel,
  getSettlementOverview,
  settleActivityByCreator,
  settleActivityByAdmin,
  memberDisplayName,
};
