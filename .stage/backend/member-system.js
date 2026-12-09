/**
 * 会员体系：等级（tier）、有效天数、派对配额。
 * 等级定义存于 member_config.tier_definitions，可由后台「会员权益」页维护。
 */

const DEFAULT_TIER_DEFINITIONS = [
  {
    name: '体验会员',
    membershipDays: 90,
    dateQuota: 3,
    description: '初次体验，含 3 次派对安排',
    sort: 1,
    enabled: true,
  },
  {
    name: '正式会员',
    membershipDays: 90,
    dateQuota: 3,
    description: '季度服务，含 3 次派对安排',
    sort: 2,
    enabled: true,
  },
  {
    name: '年度会员',
    membershipDays: 365,
    dateQuota: 6,
    description: '年度服务，含 6 次派对安排',
    sort: 3,
    enabled: true,
  },
  {
    name: 'VIP会员',
    membershipDays: 365,
    dateQuota: 12,
    description: 'VIP 服务，含 12 次派对安排',
    sort: 4,
    enabled: true,
  },
];

const MEMBER_TIERS = DEFAULT_TIER_DEFINITIONS.map((d) => d.name);

const TIER_DATE_QUOTA = Object.fromEntries(
  DEFAULT_TIER_DEFINITIONS.map((d) => [d.name, d.dateQuota]),
);

function normalizeTier(val) {
  const s = String(val || '').trim();
  if (!s) return '';
  const aliases = {
    普通会员: '体验会员',
    银卡: '正式会员',
    金卡: '年度会员',
    VIP: 'VIP会员',
    vip: 'VIP会员',
  };
  const mapped = aliases[s] || s;
  return mapped.slice(0, 32);
}

function normalizeTierDefinition(raw, index = 0) {
  if (!raw || typeof raw !== 'object') return null;
  const name = normalizeTier(raw.name);
  if (!name) return null;
  const membershipDays = Math.min(3650, Math.max(7, parseInt(raw.membershipDays, 10) || 90));
  const dateQuota = Math.min(999, Math.max(0, parseInt(raw.dateQuota, 10) || 0));
  const description = String(raw.description || '').trim().slice(0, 200);
  const sort = Math.max(1, parseInt(raw.sort, 10) || index + 1);
  return {
    name,
    membershipDays,
    dateQuota,
    description,
    sort,
    enabled: raw.enabled !== false,
  };
}

function normalizeTierDefinitions(raw) {
  const list = Array.isArray(raw) ? raw : [];
  const normalized = list
    .map((item, i) => normalizeTierDefinition(item, i))
    .filter(Boolean)
    .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, 'zh'));
  if (!normalized.length) return DEFAULT_TIER_DEFINITIONS.map((d, i) => normalizeTierDefinition(d, i));
  const seen = new Set();
  const out = [];
  for (const item of normalized) {
    if (seen.has(item.name)) continue;
    seen.add(item.name);
    out.push(item);
  }
  return out.length ? out : DEFAULT_TIER_DEFINITIONS.map((d, i) => normalizeTierDefinition(d, i));
}

function getEnabledTierDefinitions(definitions) {
  return normalizeTierDefinitions(definitions).filter((d) => d.enabled !== false);
}

function getTierNames(definitions) {
  return getEnabledTierDefinitions(definitions).map((d) => d.name);
}

function getTierDateQuotaMap(definitions) {
  const defs = normalizeTierDefinitions(definitions);
  const map = { ...TIER_DATE_QUOTA };
  for (const d of defs) map[d.name] = d.dateQuota;
  return map;
}

function findTierDefinition(definitions, tierName) {
  const name = normalizeTier(tierName);
  if (!name) return null;
  return normalizeTierDefinitions(definitions).find((d) => d.name === name) || null;
}

function resolveNewMemberBenefits(definitions, defaultTier, fallbackDays) {
  const defs = normalizeTierDefinitions(definitions);
  const tier = normalizeTier(defaultTier) || defs[0]?.name || '体验会员';
  const def = findTierDefinition(defs, tier) || defs[0];
  const membershipDays = def?.membershipDays
    ?? Math.min(3650, Math.max(7, parseInt(fallbackDays, 10) || 90));
  const dateQuota = def?.dateQuota ?? (TIER_DATE_QUOTA[tier] ?? 1);
  return { tier, membershipDays, dateQuota };
}

function addDaysFrom(baseDate, days) {
  const d = new Date(baseDate);
  d.setDate(d.getDate() + Math.min(3650, Math.max(0, parseInt(days, 10) || 0)));
  d.setHours(23, 59, 59, 999);
  return d.toISOString();
}

/** 按等级写入派对配额（保留已用次数，超出新配额时压到上限） */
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

function applyTierDefaultQuotaFromDefs(member, tier, definitions, opts = {}) {
  member.meta = member.meta || {};
  const def = findTierDefinition(definitions, tier);
  const total = def?.dateQuota ?? (TIER_DATE_QUOTA[normalizeTier(tier)] ?? 1);
  member.meta.dateQuotaTotal = total;
  const used = Math.max(0, parseInt(member.meta.dateQuotaUsed, 10) || 0);
  if (opts.capUsed !== false && used > total) {
    member.meta.dateQuotaUsed = total;
  }
  if (def?.membershipDays && opts.applyMembershipDays) {
    member.expiresAt = addDaysFrom(new Date(), def.membershipDays);
    member.status = 'active';
  }
  return member;
}

function tierExists(definitions, tierName) {
  const name = normalizeTier(tierName);
  return !!findTierDefinition(definitions, name);
}

function getOptionsPayload(definitions) {
  const defs = normalizeTierDefinitions(definitions);
  return {
    tiers: getTierNames(defs),
    tierDefinitions: defs,
    tierDateQuota: getTierDateQuotaMap(defs),
    defaultTierDefinitions: DEFAULT_TIER_DEFINITIONS,
  };
}

module.exports = {
  DEFAULT_TIER_DEFINITIONS,
  MEMBER_TIERS,
  TIER_DATE_QUOTA,
  normalizeTier,
  normalizeTierDefinition,
  normalizeTierDefinitions,
  getEnabledTierDefinitions,
  getTierNames,
  getTierDateQuotaMap,
  findTierDefinition,
  resolveNewMemberBenefits,
  applyTierDefaultQuota,
  applyTierDefaultQuotaFromDefs,
  addDaysFrom,
  tierExists,
  getOptionsPayload,
};
