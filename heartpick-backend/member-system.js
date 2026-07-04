/**
 * 会员体系：等级（tier / 会员类型）、套餐（meta.planType）、到期与约会配额。
 * 与 member-register 成功页 tierBadge 文案一致。
 */

const MEMBER_TIERS = ['体验会员', '正式会员', '年度会员', 'VIP会员'];

const PLAN_TYPES = ['单次体验', '季度套餐', '年度套餐', '定制套餐'];

const TIER_DATE_QUOTA = {
  体验会员: 1,
  正式会员: 3,
  年度会员: 6,
  VIP会员: 12,
};

/** 选择套餐时可一键填充的天数 / 建议等级 */
const PLAN_PRESETS = {
  单次体验: { days: 90, tier: '体验会员' },
  季度套餐: { days: 90, tier: '正式会员' },
  年度套餐: { days: 365, tier: '年度会员' },
  定制套餐: null,
};

const DEFAULT_PLAN_FOR_TIER = {
  体验会员: '单次体验',
  正式会员: '季度套餐',
  年度会员: '年度套餐',
  VIP会员: '定制套餐',
};

function normalizeTier(val) {
  const s = String(val || '').trim();
  if (!s) return '';
  if (MEMBER_TIERS.includes(s)) return s;
  const aliases = {
    普通会员: '体验会员',
    银卡: '正式会员',
    金卡: '年度会员',
    VIP: 'VIP会员',
    vip: 'VIP会员',
  };
  return aliases[s] || s.slice(0, 32);
}

function normalizePlanType(val) {
  const s = String(val || '').trim();
  if (!s) return '';
  if (PLAN_TYPES.includes(s)) return s;
  const aliases = {
    单次: '单次体验',
    季度: '季度套餐',
    年度: '年度套餐',
    定制: '定制套餐',
  };
  return aliases[s] || s.slice(0, 32);
}

function addDaysFrom(baseDate, days) {
  const d = new Date(baseDate);
  d.setDate(d.getDate() + Math.min(3650, Math.max(0, parseInt(days, 10) || 0)));
  d.setHours(23, 59, 59, 999);
  return d.toISOString();
}

function applyPlanPreset(member, planType, opts = {}) {
  const plan = normalizePlanType(planType);
  if (!plan) return member;
  const preset = PLAN_PRESETS[plan];
  if (!preset) return member;
  member.meta = member.meta || {};
  const fromNow = opts.fromNow !== false;
  const base = fromNow ? new Date() : new Date(member.expiresAt || Date.now());
  if (preset.days != null && opts.applyExpiry !== false) {
    member.expiresAt = addDaysFrom(base, preset.days);
    member.status = 'active';
  }
  if (preset.tier && opts.applyTier !== false) {
    member.tier = preset.tier;
    if (opts.applyQuota !== false) {
      member.meta.dateQuotaTotal = TIER_DATE_QUOTA[preset.tier] ?? 1;
    }
  }
  return member;
}

/** 按等级写入约会配额（保留已用次数，超出新配额时压到上限） */
function applyTierDefaultQuota(member, tier, opts = {}) {
  member.meta = member.meta || {};
  const t = normalizeTier(tier) || tier;
  const total = TIER_DATE_QUOTA[t] ?? 1;
  member.meta.dateQuotaTotal = total;
  const used = Math.max(0, parseInt(member.meta.dateQuotaUsed, 10) || 0);
  if (opts.capUsed !== false && used > total) {
    member.meta.dateQuotaUsed = total;
  }
  return member;
}

function getOptionsPayload() {
  return {
    tiers: MEMBER_TIERS,
    planTypes: PLAN_TYPES,
    tierDateQuota: TIER_DATE_QUOTA,
    planPresets: PLAN_PRESETS,
    defaultPlanForTier: DEFAULT_PLAN_FOR_TIER,
  };
}

module.exports = {
  MEMBER_TIERS,
  PLAN_TYPES,
  TIER_DATE_QUOTA,
  PLAN_PRESETS,
  DEFAULT_PLAN_FOR_TIER,
  normalizeTier,
  normalizePlanType,
  applyPlanPreset,
  applyTierDefaultQuota,
  addDaysFrom,
  getOptionsPayload,
};
