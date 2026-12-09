const crypto = require('crypto');
const memberSystem = require('./member-system');
const matchPolicy = require('./match-policy');
const db = require('./db');
const employmentType = require('./employment-type');
const appearanceTypes = require('./appearance-types');
const { validateProfileCities } = require('./china-cities');
function getAssessmentModule() {
  return require('./assessment');
}

const REMOVED_VALUE_FIELDS = ['weekendStyle', 'selfIntro', 'idealMoment', 'worldView', 'lifePhilosophy', 'loveView', 'redLines'];
const REMOVED_MATCH_FIELDS = ['partnerTraits'];
const REMOVED_PARTNER_PREF_FIELDS = ['mustHave', 'occupationPref'];

function stripRemovedValueFields(values) {
  if (!values || typeof values !== 'object') return {};
  const out = { ...values };
  for (const k of REMOVED_VALUE_FIELDS) delete out[k];
  return out;
}

function stripRemovedMatchFields(match) {
  if (!match || typeof match !== 'object') return {};
  const out = { ...match };
  for (const k of REMOVED_MATCH_FIELDS) delete out[k];
  if (out.partnerPrefs && typeof out.partnerPrefs === 'object') {
    out.partnerPrefs = { ...out.partnerPrefs };
    for (const k of REMOVED_PARTNER_PREF_FIELDS) delete out.partnerPrefs[k];
  }
  return out;
}

const DEFAULT_INSECURE_PIN = '8888';

let adminPinCache = { pin: null, at: 0 };
const ADMIN_PIN_CACHE_MS = 30_000;

function invalidateAdminPinCache() {
  adminPinCache = { pin: null, at: 0 };
}

const DEFAULT_CONFIG = {
  membershipDays: 90,
  defaultTier: '体验会员',
  adminPin: DEFAULT_INSECURE_PIN,
  registrationEnabled: true,
  updatedAt: new Date().toISOString(),
};

const PROFILE_REVIEW_STATUS = {
  pending: 'pending',
  approved: 'approved',
  rejected: 'rejected',
};

function normalizeProfileReviewStatus(status) {
  const s = String(status || '').trim();
  if (!s) return PROFILE_REVIEW_STATUS.pending;
  return Object.values(PROFILE_REVIEW_STATUS).includes(s) ? s : PROFILE_REVIEW_STATUS.pending;
}

function isMemberArchived(member) {
  const v = member?.meta?.archived;
  return v === true || v === 'true' || v === 1 || v === '1';
}

function markProfileReviewPending(member, reason = '资料更新后待后台审核') {
  member.meta = member.meta || {};
  member.meta.profileReviewStatus = PROFILE_REVIEW_STATUS.pending;
  member.meta.profileReviewReason = reason;
  member.meta.profileReviewUpdatedAt = new Date().toISOString();
  delete member.meta.profileReviewedAt;
  delete member.meta.profileReviewedBy;
}

async function readMemberConfig() {
  const c = await db.getMemberConfig();
  if (!c) {
    await db.ensureDefaultMemberConfig();
    return readMemberConfig();
  }
  return {
    membershipDays: Math.min(3650, Math.max(7, parseInt(c.membershipDays, 10) || 90)),
    defaultTier: String(c.defaultTier || '体验会员').slice(0, 32),
    adminPin: String(c.adminPin || '8888').slice(0, 16),
    registrationEnabled: c.registrationEnabled !== false,
    tierDefinitions: memberSystem.normalizeTierDefinitions(c.tierDefinitions),
    matchPolicy: matchPolicy.normalizeMatchPolicy(c.matchPolicy),
    updatedAt: c.updatedAt || new Date().toISOString(),
  };
}

async function writeMemberConfig(config) {
  if (config.adminPin != null) {
    const validated = validateAdminPin(config.adminPin, { allowDefault: false });
    if (validated.error) return validated;
    config.adminPin = validated.pin;
  }
  const existing = await readMemberConfig();
  const patch = {
    membershipDays: config.membershipDays != null ? config.membershipDays : existing.membershipDays,
    defaultTier: config.defaultTier != null ? config.defaultTier : existing.defaultTier,
    adminPin: config.adminPin != null ? config.adminPin : existing.adminPin,
  };
  if (config.registrationEnabled !== undefined) {
    patch.registrationEnabled = config.registrationEnabled;
  }
  if (config.tierDefinitions != null) {
    patch.tierDefinitions = config.tierDefinitions;
  }
  const out = await db.upsertMemberConfig(patch);
  invalidateAdminPinCache();
  if (config.matchPolicy != null) {
    await db.updateMemberConfigMatchPolicy(matchPolicy.normalizeMatchPolicy(config.matchPolicy));
    const refreshed = await db.getMemberConfig();
    return {
      membershipDays: refreshed.membershipDays,
      defaultTier: refreshed.defaultTier,
      adminPin: refreshed.adminPin,
      registrationEnabled: refreshed.registrationEnabled !== false,
      tierDefinitions: memberSystem.normalizeTierDefinitions(refreshed.tierDefinitions),
      matchPolicy: matchPolicy.normalizeMatchPolicy(refreshed.matchPolicy),
      updatedAt: refreshed.updatedAt,
    };
  }
  return {
    membershipDays: out.membershipDays,
    defaultTier: out.defaultTier,
    adminPin: out.adminPin,
    registrationEnabled: out.registrationEnabled !== false,
    tierDefinitions: memberSystem.normalizeTierDefinitions(out.tierDefinitions),
    matchPolicy: matchPolicy.normalizeMatchPolicy(out.matchPolicy),
    updatedAt: out.updatedAt,
  };
}

async function isRegistrationEnabled() {
  const config = await readMemberConfig();
  return config.registrationEnabled !== false;
}

async function setRegistrationGate(enabled) {
  const out = await db.setRegistrationEnabled(!!enabled);
  return {
    registrationEnabled: out.registrationEnabled !== false,
    updatedAt: out.updatedAt,
  };
}

async function isAdminRegistrationLinkEnabled(adminId) {
  return db.isAdminRegistrationEnabled(adminId);
}

async function setAdminRegistrationLinkGate(adminId, enabled) {
  const row = await db.setAdminRegistrationEnabled(adminId, enabled);
  if (!row) return { error: '管理员不存在或已停用' };
  return {
    registrationEnabled: row.registration_enabled !== false,
    updatedAt: row.updated_at?.toISOString?.() || row.updated_at,
  };
}

async function getAdminDefaultTier(adminId) {
  return db.getAdminDefaultTier(adminId);
}

async function setAdminDefaultTier(adminId, tier) {
  const memberSystem = require('./member-system');
  const normalized = memberSystem.normalizeTier(tier);
  if (!normalized) return { error: '请选择有效的会员等级' };
  const config = await readMemberConfig();
  if (!memberSystem.tierExists(config.tierDefinitions, normalized)) {
    return { error: '该等级未在会员权益中启用' };
  }
  const row = await db.setAdminDefaultTier(adminId, normalized);
  if (!row) return { error: '管理员不存在或已停用' };
  return {
    defaultTier: row.default_tier || normalized,
    updatedAt: row.updated_at?.toISOString?.() || row.updated_at,
  };
}

async function resolveRegistrationConfig(body) {
  const config = await readMemberConfig();
  const adminId = sanitizeText(body?.registeredByAdminId || body?.ref, 64);
  if (!adminId || adminId === 'legacy-pin') return config;
  const adminTier = await db.getAdminDefaultTier(adminId);
  if (adminTier) {
    return { ...config, defaultTier: adminTier };
  }
  return config;
}

function buildAdminRegisterUrl(publicBaseUrl, adminId) {
  const base = String(publicBaseUrl || '').replace(/\/$/, '');
  if (!base || !adminId) return '';
  return `${base}/member-register.html?ref=${encodeURIComponent(adminId)}`;
}

let _membersListCache = null;
let _membersListCacheAt = 0;
let _membersListPromise = null;
const MEMBERS_LIST_CACHE_MS = 30000;

async function readMembers() {
  const now = Date.now();
  if (_membersListCache && now - _membersListCacheAt < MEMBERS_LIST_CACHE_MS) {
    return _membersListCache;
  }
  // 单飞：缓存过期的瞬间可能有多并发请求同时触发全表加载（316 行≈1.6MB）
  if (_membersListPromise) return _membersListPromise;
  _membersListPromise = (async () => {
    const list = await db.listMembersRaw();
    _membersListCache = list;
    _membersListCacheAt = Date.now();
    return list;
  })();
  try {
    return await _membersListPromise;
  } finally {
    _membersListPromise = null;
  }
}

function invalidateMembersCache() {
  _membersListCache = null;
  _membersListCacheAt = 0;
}

async function saveMemberRow(member) {
  await db.upsertMember(member);
  invalidateMembersCache();
}

async function writeMembers(list) {
  await db.replaceAllMembers(list);
  invalidateMembersCache();
}

function generateMemberId() {
  const date = new Date();
  const ymd = [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0'),
  ].join('');
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `MQ${ymd}${rand}`;
}

function generateToken() {
  return crypto.randomBytes(16).toString('hex');
}

function addDays(isoDate, days) {
  const d = new Date(isoDate);
  d.setDate(d.getDate() + days);
  return d.toISOString();
}

function isExpired(expiresAt) {
  return new Date(expiresAt).getTime() < Date.now();
}

function sanitizeText(val, maxLen = 500) {
  if (val == null) return '';
  return String(val).trim().slice(0, maxLen);
}

function normalizeAppearanceType(type, gender) {
  const t = sanitizeText(type, 32);
  if (!t) return '';
  return appearanceTypes.isValidAppearanceType(t, gender) ? t : '';
}

function normalizeIndustryField(val) {
  const raw = sanitizeText(val, 64);
  if (!raw) return '';
  return employmentType.normalizeEmploymentType(raw) || raw;
}

function normalizeOccupationPrefField(val) {
  return employmentType.parseOccupationPrefList(val);
}

function sanitizePhone(phone) {
  const s = sanitizeText(phone, 20).replace(/\s/g, '');
  if (!/^1\d{10}$/.test(s)) return null;
  return s;
}

function isOnsiteAdminQuickRegister(body) {
  if (!body || !body.skipRegistrationLinkCheck) return false;
  const source = sanitizeText(body.source, 64);
  const mode = sanitizeText(body.registrationMode, 32);
  return source === '现场录入' || mode === 'onsite' || mode === 'quick';
}

/** 小程序自助登记（无需现场工作人员登记链接 / 二维码） */
function isMiniprogramRegistration(body) {
  if (!body || typeof body !== 'object') return false;
  const channel = sanitizeText(
    body.channel || body.client || body.platform || body.from || body.clientChannel,
    32
  ).toLowerCase();
  if (
    channel === 'miniprogram'
    || channel === 'mini_program'
    || channel === 'mini-program'
    || channel === 'wx_miniprogram'
    || channel === 'wechat_mp'
    || channel === 'wxmp'
  ) {
    return true;
  }
  const source = sanitizeText(body.source, 64);
  if (/小程序/.test(source) || /^miniprogram/i.test(source) || /^mini[_-]?program/i.test(source)) {
    return true;
  }
  const mode = sanitizeText(body.registrationMode, 32).toLowerCase();
  return mode === 'miniprogram' || mode === 'mini_program' || mode === 'mini-program';
}

function isQuickRegister(body) {
  const source = sanitizeText(body && body.source, 64);
  const mode = sanitizeText(body && body.registrationMode, 32);
  return (
    source === 'quick_register'
    || source === '小程序快速登记'
    || mode === 'quick'
    || isOnsiteAdminQuickRegister(body)
  );
}

/** 新用户登记是否可跳过「现场工作人员链接/二维码」要求 */
function skipsStaffRegistrationLink(body) {
  if (!body) return false;
  if (body.skipRegistrationLinkCheck) return true;
  if (isQuickRegister(body)) return true;
  if (isMiniprogramRegistration(body)) return true;
  return false;
}

function quickRegistrationSourceLabel(body) {
  const src = sanitizeText(body && body.source, 64);
  if (src) return src;
  return isOnsiteAdminQuickRegister(body) ? '现场录入' : '小程序快速登记';
}

function computeAgeFromBirthYear(birthYearRaw) {
  const y = parseInt(String(birthYearRaw || ''), 10);
  if (!y || y < 1950) return '';
  const age = new Date().getFullYear() - y;
  return age > 0 && age < 120 ? String(age) : '';
}

function validateQuickRegistration(body) {
  const name = sanitizeText(body.name, 32);
  const phone = sanitizePhone(body.phone);
  const coalNickname = sanitizeText(body.coalNickname, 32);
  const gender = sanitizeText(body.gender, 4);
  // 小程序快捷登记：昵称 + 性别必填；出生年份等其余资料稍后可在「我的」补充
  if (!name && !coalNickname) return '请填写煤球昵称';
  if (!phone) return '请填写正确的手机号';
  if (!['男', '女'].includes(gender)) return '请选择性别';
  return null;
}

function validateOnsiteQuickRegistration(body) {
  const name = sanitizeText(body.name, 32);
  const phone = sanitizePhone(body.phone);
  const gender = sanitizeText(body.gender, 4);
  const birthYear = parseInt(String(body.birthYear || ''), 10);
  if (!name) return '请填写姓名';
  if (!phone) return '请填写正确的手机号';
  if (!['男', '女'].includes(gender)) return '请选择性别';
  if (body.birthYear && birthYear && birthYear < 1950) return '出生年份不正确';
  return null;
}

function validateRegistration(body) {
  if (isQuickRegister(body)) {
    if (isOnsiteAdminQuickRegister(body)) return validateOnsiteQuickRegistration(body);
    return validateQuickRegistration(body);
  }
  const name = sanitizeText(body.name, 32);
  const phone = sanitizePhone(body.phone);
  const gender = sanitizeText(body.gender, 4);
  if (!name) return '请填写姓名';
  if (!phone) return '请填写正确的手机号';
  if (!['男', '女'].includes(gender)) return '请选择性别';
  return null;
}

function parseTagList(val) {
  if (Array.isArray(val)) return val.map((t) => sanitizeText(t, 16)).filter(Boolean).slice(0, 12);
  if (typeof val === 'string' && val.trim()) {
    return val.split(/[,，、\s]+/).map((t) => sanitizeText(t, 16)).filter(Boolean).slice(0, 12);
  }
  return [];
}

function mergeTagList(existing, incoming) {
  const prev = parseTagList(existing);
  if (!Array.isArray(incoming)) return prev;
  const next = incoming.map((t) => sanitizeText(t, 16)).filter(Boolean).slice(0, 12);
  if (next.length) return next;
  return prev;
}

function mergeText(existing, incoming, maxLen) {
  const v = sanitizeText(incoming, maxLen);
  if (v) return v;
  return existing != null && existing !== undefined ? String(existing) : '';
}

const PARTNER_TAG_FIELD_KEYS = {
  personalityPrefs: { top: 'partnerPersonalityPrefs', nested: 'personalityPrefs' },
  niceToHave: { top: 'niceToHaveTraits', nested: 'niceToHave' },
  occupationPrefs: { top: 'partnerOccupationPrefs', nested: 'occupationPrefs' },
  appearanceTypePrefs: { top: 'appearanceTypePrefs', nested: 'appearanceTypePrefs' },
  occupationPrefOpen: { top: 'partnerOccupationPrefOpen', nested: 'occupationPrefOpen' },
};

/** 顶层字段 / partnerPrefs 嵌套字段映射（用于判断「显式提交空值」应清空旧值） */
const PARTNER_SCALAR_FIELD_KEYS = {
  ageMin: { top: 'partnerAgeMin', nested: 'ageMin' },
  ageMax: { top: 'partnerAgeMax', nested: 'ageMax' },
  heightMin: { top: 'partnerHeightMin', nested: 'heightMin' },
  heightMax: { top: 'partnerHeightMax', nested: 'heightMax' },
  educationMin: { top: 'partnerEducationMin', nested: 'educationMin' },
  incomeMin: { top: 'partnerIncomeMin', nested: 'incomeMin' },
  cityPreference: { top: 'partnerCityPref', nested: 'cityPreference' },
  preferredCities: { top: 'preferredCities', nested: 'preferredCities' },
  acceptMarital: { top: 'acceptMaritalHistory', nested: 'acceptMarital' },
  acceptPartnerChildren: { top: 'acceptPartnerChildren', nested: 'acceptPartnerChildren' },
  smokingTolerance: { top: 'smokingTolerance', nested: 'smokingTolerance' },
  drinkingTolerance: { top: 'drinkingTolerance', nested: 'drinkingTolerance' },
  housingPref: { top: 'partnerHousingPref', nested: 'housingPref' },
  carPref: { top: 'partnerCarPref', nested: 'carPref' },
  sleepSchedulePref: { top: 'sleepSchedulePref', nested: 'sleepSchedulePref' },
  dietHabitPref: { top: 'dietHabitPref', nested: 'dietHabitPref' },
  fitnessHabitPref: { top: 'fitnessHabitPref', nested: 'fitnessHabitPref' },
  petAttitudePref: { top: 'petAttitudePref', nested: 'petAttitudePref' },
  socialHabitPref: { top: 'socialHabitPref', nested: 'socialHabitPref' },
};

function isPartnerPrefFieldPresent(body, key) {
  const map = PARTNER_TAG_FIELD_KEYS[key] || PARTNER_SCALAR_FIELD_KEYS[key];
  if (!map) return false;
  if (Object.prototype.hasOwnProperty.call(body, map.top)) return true;
  const pp = body.partnerPrefs;
  return pp && typeof pp === 'object' && Object.prototype.hasOwnProperty.call(pp, map.nested);
}

function isPartnerTagFieldPresent(body, key) {
  return isPartnerPrefFieldPresent(body, key);
}

function mergePartnerPrefs(existing, body) {
  const { partnerPrefs: incoming } = parsePartnerPrefs(body);
  const prev = existing && typeof existing === 'object' ? existing : {};
  const merged = { ...prev };
  for (const k of REMOVED_PARTNER_PREF_FIELDS) delete merged[k];
  for (const [key, val] of Object.entries(incoming)) {
    const present = isPartnerPrefFieldPresent(body, key);
    if (val == null) {
      // 表单显式清空年龄/身高等数值字段时，不要保留旧值
      if (present) merged[key] = null;
      continue;
    }
    if (Array.isArray(val)) {
      if (val.length || present) merged[key] = val;
      continue;
    }
    if (typeof val === 'number' && !isNaN(val)) {
      merged[key] = val;
      continue;
    }
    if (typeof val === 'boolean') {
      // occupationPrefOpen 随单位性质字段一并提交时也要写入（兼容仅顶层 partnerOccupationPrefs）
      if (
        present
        || (key === 'occupationPrefOpen' && isPartnerPrefFieldPresent(body, 'occupationPrefs'))
      ) {
        merged[key] = val;
      }
      continue;
    }
    if (String(val).trim()) {
      merged[key] = val;
    } else if (present) {
      // 对方收入底线等文本字段留空提交时，清空旧值
      merged[key] = '';
    }
  }
  return merged;
}

function isOccupationPrefOpenInput(body, pp) {
  if (body.partnerOccupationPrefOpen === true || body.occupationPrefOpen === true) return true;
  if (pp?.occupationPrefOpen === true) return true;
  const rawList = body.partnerOccupationPrefs ?? body.occupationPrefs ?? pp?.occupationPrefs;
  if (Array.isArray(rawList) && rawList.some((x) => String(x).trim() === '不限')) return true;
  const rawSingle = body.partnerOccupationPref ?? pp?.occupationPref;
  const single = String(rawSingle || '').trim();
  return single === '不限';
}

function resolveOccupationPrefs(body, pp) {
  if (isOccupationPrefOpenInput(body, pp)) {
    // 保留 ['不限'] 便于展示与完整度判定；匹配侧会过滤开放式选项
    return { occupationPrefs: ['不限'], occupationPrefOpen: true };
  }
  const rawList = body.partnerOccupationPrefs ?? body.occupationPrefs;
  const rawSingle = body.partnerOccupationPref ?? pp?.occupationPref;
  const source = rawList != null ? rawList : (rawSingle ?? pp?.occupationPrefs ?? pp?.occupationPref);
  return {
    occupationPrefs: normalizeOccupationPrefField(source),
    occupationPrefOpen: false,
  };
}

function parsePartnerPrefs(body) {
  const pp = body.partnerPrefs && typeof body.partnerPrefs === 'object'
    ? body.partnerPrefs
    : {};
  const occupationResolved = resolveOccupationPrefs(body, pp);
  const ageMin = parseInt(body.partnerAgeMin ?? pp.ageMin, 10);
  const ageMax = parseInt(body.partnerAgeMax ?? pp.ageMax, 10);
  const heightMin = parseInt(body.partnerHeightMin ?? pp.heightMin, 10);
  const heightMax = parseInt(body.partnerHeightMax ?? pp.heightMax, 10);
  const partnerPrefs = {
    ageMin: !isNaN(ageMin) && ageMin >= 18 ? ageMin : null,
    ageMax: !isNaN(ageMax) && ageMax >= 18 ? ageMax : null,
    heightMin: !isNaN(heightMin) && heightMin >= 140 ? heightMin : null,
    heightMax: !isNaN(heightMax) && heightMax <= 220 ? heightMax : null,
    educationMin: sanitizeText(body.partnerEducationMin ?? pp.educationMin, 16),
    incomeMin: sanitizeText(body.partnerIncomeMin ?? pp.incomeMin, 32),
    cityPreference: sanitizeText(body.partnerCityPref ?? pp.cityPreference, 16),
    preferredCities: sanitizeText(body.preferredCities ?? pp.preferredCities, 128),
    acceptMarital: sanitizeText(body.acceptMaritalHistory ?? pp.acceptMarital, 16),
    acceptPartnerChildren: sanitizeText(body.acceptPartnerChildren ?? pp.acceptPartnerChildren, 16),
    smokingTolerance: sanitizeText(body.smokingTolerance ?? pp.smokingTolerance, 16),
    drinkingTolerance: sanitizeText(body.drinkingTolerance ?? pp.drinkingTolerance, 16),
    housingPref: sanitizeText(body.partnerHousingPref ?? pp.housingPref, 24),
    carPref: sanitizeText(body.partnerCarPref ?? pp.carPref, 16),
    occupationPrefs: occupationResolved.occupationPrefs,
    occupationPrefOpen: occupationResolved.occupationPrefOpen,
    personalityPrefs: parseTagList(body.partnerPersonalityPrefs ?? pp.personalityPrefs),
    niceToHave: parseTagList(body.niceToHaveTraits ?? pp.niceToHave),
    appearanceTypePrefs: parseTagList(body.appearanceTypePrefs ?? pp.appearanceTypePrefs),
    sleepSchedulePref: sanitizeText(body.sleepSchedulePref ?? pp.sleepSchedulePref, 16),
    dietHabitPref: sanitizeText(body.dietHabitPref ?? pp.dietHabitPref, 16),
    fitnessHabitPref: sanitizeText(body.fitnessHabitPref ?? pp.fitnessHabitPref, 16),
    petAttitudePref: sanitizeText(body.petAttitudePref ?? pp.petAttitudePref, 16),
    socialHabitPref: sanitizeText(body.socialHabitPref ?? pp.socialHabitPref, 16),
  };
  return { partnerPrefs };
}

function mergeRegistrationFields(member, body, normalizedCities) {
  const gender = sanitizeText(body.gender, 4) || member.profile?.gender || '';
  const p = member.profile || {};
  const city = normalizedCities?.city || mergeText(p.city, body.city, 32);
  const hometown = normalizedCities?.hometown || mergeText(p.hometown, body.hometown, 32);
  const incomingAppearanceType = sanitizeText(body.appearanceType, 32);
  member.profile = {
    ...p,
    name: sanitizeText(body.name, 32) || p.name,
    coalNickname:
      body.coalNickname !== undefined
        ? sanitizeText(body.coalNickname, 32) || p.coalNickname || ''
        : p.coalNickname || '',
    gender: ['男', '女'].includes(gender) ? gender : p.gender,
    birthYear: mergeText(p.birthYear, body.birthYear, 4),
    birthMonth: mergeText(p.birthMonth, body.birthMonth, 8),
    age: mergeText(p.age, body.age, 3),
    phone: sanitizePhone(body.phone) || p.phone,
    wechat: mergeText(p.wechat, body.wechat, 64),
    city,
    address: mergeText(p.address, body.address, 128),
    hometown,
    height: mergeText(p.height, body.height, 8),
    weight: mergeText(p.weight, body.weight, 8),
    education: mergeText(p.education, body.education, 16),
    school: mergeText(p.school, body.school, 64),
    occupation: mergeText(p.occupation, body.occupation, 64),
    industry: normalizeIndustryField(mergeText(p.industry, body.industry, 64)),
    income: mergeText(p.income, body.income, 32),
    workPace: mergeText(p.workPace, body.workPace, 32),
    careerLovePriority: mergeText(p.careerLovePriority, body.careerLovePriority, 32),
    nearTermFocus: mergeText(p.nearTermFocus, body.nearTermFocus, 32),
    housing: mergeText(p.housing, body.housing, 32),
    car: mergeText(p.car, body.car, 32),
    marital: mergeText(p.marital, body.marital, 16),
    children: mergeText(p.children, body.children, 32),
    smoking: mergeText(p.smoking, body.smoking, 16),
    drinking: mergeText(p.drinking, body.drinking, 16),
    sleepSchedule: mergeText(p.sleepSchedule, body.sleepSchedule, 16),
    dietHabit: mergeText(p.dietHabit, body.dietHabit, 16),
    fitnessHabit: mergeText(p.fitnessHabit, body.fitnessHabit, 16),
    petAttitude: mergeText(p.petAttitude, body.petAttitude, 16),
    socialHabit: mergeText(p.socialHabit, body.socialHabit, 16),
    mbti: mergeText(p.mbti, body.mbti, 8).toUpperCase(),
    photoNote: mergeText(p.photoNote, body.photoNote, 200),
    appearanceType: body.appearanceType !== undefined
      ? (incomingAppearanceType ? (normalizeAppearanceType(incomingAppearanceType, gender) || p.appearanceType || '') : '')
      : (p.appearanceType || ''),
  };
  const partnerPrefs = mergePartnerPrefs(member.match?.partnerPrefs, body);
  const v = member.values || {};
  member.values = {
    ...v,
    personalityTags: mergeTagList(v.personalityTags, body.personalityTags),
    personalityDesc: mergeText(v.personalityDesc, body.personalityDesc, 800),
    feelsLovedDesc: mergeText(v.feelsLovedDesc, body.feelsLovedDesc, 800),
    feelsInsecureDesc: mergeText(v.feelsInsecureDesc, body.feelsInsecureDesc, 800),
    loveExperience: mergeText(v.loveExperience, body.loveExperience, 32),
    sincerityStyle: mergeText(v.sincerityStyle, body.sincerityStyle, 32),
    relationshipInsight: mergeText(v.relationshipInsight, body.relationshipInsight, 800),
    idealRelationship: mergeText(v.idealRelationship, body.idealRelationship, 800),
    hobbies: mergeText(v.hobbies, body.hobbies, 500),
    socialPrefStyle: mergeText(v.socialPrefStyle, body.socialPrefStyle, 64),
    socialMeetupPref: mergeText(v.socialMeetupPref, body.socialMeetupPref, 32),
    favoriteOfflineActivities: mergeText(v.favoriteOfflineActivities, body.favoriteOfflineActivities, 500),
    onlineSocialStyle: mergeText(v.onlineSocialStyle, body.onlineSocialStyle, 64),
    duoCommModes: mergeText(v.duoCommModes, body.duoCommModes, 240),
    datingSpendStyle: mergeText(v.datingSpendStyle, body.datingSpendStyle, 32),
    socialAvoidPrefs: mergeText(v.socialAvoidPrefs, body.socialAvoidPrefs, 128),
    loveLanguage: mergeText(v.loveLanguage, body.loveLanguage, 64),
    conflictStyle: mergeText(v.conflictStyle, body.conflictStyle, 48),
    communicationPace: mergeText(v.communicationPace, body.communicationPace, 48),
    familyBoundary: mergeText(v.familyBoundary, body.familyBoundary, 32),
    moneyStyle: mergeText(v.moneyStyle, body.moneyStyle, 32),
  };
  member.values = stripRemovedValueFields(member.values);
  const m = member.match || {};
  member.match = stripRemovedMatchFields({
    ...m,
    seekingType: mergeText(m.seekingType, body.seekingType, 64),
    acceptLongDistance: mergeText(m.acceptLongDistance, body.acceptLongDistance, 16),
    ageRange: mergeText(m.ageRange, body.ageRange, 32),
    marriagePlan: mergeText(m.marriagePlan, body.marriagePlan, 200),
    wantChildren: mergeText(m.wantChildren, body.wantChildren, 64),
    partnerPrefs,
  });
  member.meta = member.meta || {};
  if (body.source) member.meta.source = sanitizeText(body.source, 64) || member.meta.source;
  if (body.registeredByAdminId) {
    member.meta.registeredByAdminId = sanitizeText(body.registeredByAdminId, 64);
    if (body.registeredByAdminName) {
      member.meta.registeredByAdminName = sanitizeText(body.registeredByAdminName, 64);
    }
    if (!member.meta.source || member.meta.source === '线上登记') {
      member.meta.source = sanitizeText(body.source, 64) || '现场录入';
    }
  }
  if (body.eventId && body.eventNumber != null) {
    const num = parseInt(body.eventNumber, 10);
    if (!isNaN(num) && num >= 1) {
      member.meta.eventBinding = {
        eventId: sanitizeText(body.eventId, 64),
        number: num,
        linkedAt: new Date().toISOString(),
      };
    }
  }
  member.meta.updatedAt = new Date().toISOString();
  return member;
}

function buildMemberRecord(body, config, normalizedCities) {
  const now = new Date().toISOString();
  const memberId = generateMemberId();
  const token = generateToken();
  const defaultTier = memberSystem.normalizeTier(config.defaultTier) || '体验会员';
  const benefits = memberSystem.resolveNewMemberBenefits(
    config.tierDefinitions,
    defaultTier,
    config.membershipDays,
  );
  const defaultQuota = benefits.dateQuota;
  const expiresAt = addDays(now, benefits.membershipDays);
  const gender = sanitizeText(body.gender, 4);
  const quick = isQuickRegister(body);
  const onsiteAdmin = isOnsiteAdminQuickRegister(body);
  const birthYear = sanitizeText(body.birthYear, 4);
  const age = sanitizeText(body.age, 3) || (quick ? computeAgeFromBirthYear(birthYear) : '');
  const city = normalizedCities?.city || sanitizeText(body.city, 32);
  const hometown = normalizedCities?.hometown || sanitizeText(body.hometown, 32);
  const { partnerPrefs } = parsePartnerPrefs(body);
  return {
    memberId,
    token,
    tier: benefits.tier,
    status: 'active',
    registeredAt: now,
    expiresAt,
    profile: {
      name: sanitizeText(body.name, 32),
      coalNickname: sanitizeText(body.coalNickname, 32) || sanitizeText(body.name, 32),
      gender,
      birthYear,
      birthMonth: quick ? '' : sanitizeText(body.birthMonth, 8),
      age,
      phone: sanitizePhone(body.phone),
      wechat: (quick && !onsiteAdmin) ? '' : sanitizeText(body.wechat, 64),
      city,
      address: sanitizeText(body.address, 128),
      hometown,
      height: sanitizeText(body.height, 8),
      weight: sanitizeText(body.weight, 8),
      education: sanitizeText(body.education, 16),
      school: sanitizeText(body.school, 64),
      occupation: sanitizeText(body.occupation, 64),
      industry: normalizeIndustryField(body.industry),
      income: sanitizeText(body.income, 32),
      workPace: sanitizeText(body.workPace, 32),
      careerLovePriority: sanitizeText(body.careerLovePriority, 32),
      nearTermFocus: sanitizeText(body.nearTermFocus, 32),
      housing: sanitizeText(body.housing, 32),
      car: sanitizeText(body.car, 32),
      marital: sanitizeText(body.marital, 16),
      children: sanitizeText(body.children, 32),
      smoking: sanitizeText(body.smoking, 16),
      drinking: sanitizeText(body.drinking, 16),
      sleepSchedule: sanitizeText(body.sleepSchedule, 16),
      dietHabit: sanitizeText(body.dietHabit, 16),
      fitnessHabit: sanitizeText(body.fitnessHabit, 16),
      petAttitude: sanitizeText(body.petAttitude, 16),
      socialHabit: sanitizeText(body.socialHabit, 16),
      mbti: sanitizeText(body.mbti, 8).toUpperCase(),
      photoNote: sanitizeText(body.photoNote, 200),
      appearanceType: normalizeAppearanceType(body.appearanceType, gender),
    },
    values: {
      personalityTags: Array.isArray(body.personalityTags)
        ? body.personalityTags.map((t) => sanitizeText(t, 16)).filter(Boolean).slice(0, 12)
        : [],
      personalityDesc: sanitizeText(body.personalityDesc, 800),
      feelsLovedDesc: sanitizeText(body.feelsLovedDesc, 800),
      feelsInsecureDesc: sanitizeText(body.feelsInsecureDesc, 800),
      loveExperience: sanitizeText(body.loveExperience, 32),
      sincerityStyle: sanitizeText(body.sincerityStyle, 32),
      relationshipInsight: sanitizeText(body.relationshipInsight, 800),
      idealRelationship: sanitizeText(body.idealRelationship, 800),
      hobbies: sanitizeText(body.hobbies, 500),
      socialPrefStyle: sanitizeText(body.socialPrefStyle, 64),
      socialMeetupPref: sanitizeText(body.socialMeetupPref, 32),
      favoriteOfflineActivities: sanitizeText(body.favoriteOfflineActivities, 500),
      onlineSocialStyle: sanitizeText(body.onlineSocialStyle, 64),
      duoCommModes: sanitizeText(body.duoCommModes, 240),
      datingSpendStyle: sanitizeText(body.datingSpendStyle, 32),
      socialAvoidPrefs: sanitizeText(body.socialAvoidPrefs, 128),
      loveLanguage: sanitizeText(body.loveLanguage, 64),
      conflictStyle: sanitizeText(body.conflictStyle, 48),
      communicationPace: sanitizeText(body.communicationPace, 48),
      familyBoundary: sanitizeText(body.familyBoundary, 32),
      moneyStyle: sanitizeText(body.moneyStyle, 32),
    },
    match: {
      seekingType: sanitizeText(body.seekingType, 64),
      acceptLongDistance: sanitizeText(body.acceptLongDistance, 16),
      ageRange: sanitizeText(body.ageRange, 32),
      marriagePlan: sanitizeText(body.marriagePlan, 200),
      wantChildren: sanitizeText(body.wantChildren, 64),
      partnerPrefs,
    },
    meta: {
      source: quick
        ? quickRegistrationSourceLabel(body)
        : (sanitizeText(body.source, 64)
          || (isMiniprogramRegistration(body) ? '小程序登记' : '线上登记')),
      registeredByAdminId: sanitizeText(body.registeredByAdminId, 64) || undefined,
      registeredByAdminName: sanitizeText(body.registeredByAdminName, 64) || undefined,
      dateQuotaTotal: defaultQuota,
      dateQuotaUsed: 0,
      slogan: sanitizeText(body.slogan, 100) || '让每一次相遇自然发生',
      followStatus: sanitizeText(body.followStatus, 16) || '新登记',
      adminNotes: sanitizeText(body.adminNotes, 2000),
      profileReviewStatus: quick ? PROFILE_REVIEW_STATUS.approved : PROFILE_REVIEW_STATUS.pending,
      profileReviewReason: quick ? '' : '新登记资料待后台审核',
      profileReviewUpdatedAt: now,
      eventBinding: (() => {
        const num = parseInt(body.eventNumber, 10);
        const eid = sanitizeText(body.eventId, 64);
        if (eid && !isNaN(num) && num >= 1) {
          return { eventId: eid, number: num, linkedAt: now };
        }
        return undefined;
      })(),
      updatedAt: now,
    },
  };
}

const profileEditToken = require('./profile-edit-token');

const AI_PROFILE_REFRESH_KEYS = [
  'personalityTags', 'personalityDesc', 'feelsLovedDesc', 'feelsInsecureDesc',
  'loveExperience', 'sincerityStyle', 'relationshipInsight', 'idealRelationship',
  'mbti', 'hobbies', 'loveLanguage', 'conflictStyle', 'communicationPace', 'familyBoundary', 'moneyStyle',
];

function shouldRefreshAiProfile(body) {
  return AI_PROFILE_REFRESH_KEYS.some((key) => Object.prototype.hasOwnProperty.call(body || {}, key));
}

function scheduleAiProfileRefresh(memberId, body) {
  if (!shouldRefreshAiProfile(body)) return;
  setImmediate(() => {
    try {
      const aiService = require('./ai-service');
      if (!aiService.isConfigured()) return;
      const memberAiProfile = require('./member-ai-profile');
      memberAiProfile.generateMemberAiProfile(memberId, { force: true }).catch((err) => {
        console.warn(`[members] ai profile refresh failed member=${memberId}:`, err.message);
      });
    } catch (err) {
      console.warn('[members] ai profile refresh skipped:', err.message);
    }
  });
}

function scheduleServicePriorityRefresh(memberId) {
  setImmediate(() => {
    try {
      const svc = require('./member-service-priority');
      svc.generateMemberServicePriority(memberId).catch((err) => {
        console.warn(`[members] service priority refresh failed member=${memberId}:`, err.message);
      });
    } catch (err) {
      console.warn('[members] service priority refresh skipped:', err.message);
    }
  });
}

async function applyRegistrationAttribution(body) {
  const next = { ...(body || {}) };
  const refId = sanitizeText(next.registeredByAdminId || next.ref, 64);
  if (!refId) return next;
  if (refId === 'legacy-pin') {
    next.registeredByAdminId = 'legacy-pin';
    next.registeredByAdminName = 'PIN 登录';
    if (!next.source || next.source === '线上登记') next.source = '现场录入';
    delete next.ref;
    return next;
  }
  const row = await db.findAdminUserById(refId);
  if (!row || row.status !== 'active') {
    delete next.registeredByAdminId;
    delete next.registeredByAdminName;
    delete next.ref;
    return next;
  }
  next.registeredByAdminId = row.admin_id;
  next.registeredByAdminName = String(row.display_name || row.username || '').trim();
  if (!next.source || next.source === '线上登记') next.source = '现场录入';
  delete next.ref;
  return next;
}

function formatMemberSourceLabel(meta) {
  const src = sanitizeText(meta?.source, 64) || '—';
  const by = sanitizeText(meta?.registeredByAdminName, 64);
  return by ? `${src} · ${by}` : src;
}

async function registerMember(body) {
  body = await applyRegistrationAttribution(body || {});
  const err = validateRegistration(body);
  if (err) return { error: err };

  const quick = isQuickRegister(body);
  const onsiteAdmin = isOnsiteAdminQuickRegister(body);
  let cityCheck = validateProfileCities(body, { required: !quick });
  if (!cityCheck.ok && onsiteAdmin) {
    cityCheck = {
      ok: true,
      city: sanitizeText(body.city, 32),
      hometown: sanitizeText(body.hometown, 32),
    };
  }
  if (!cityCheck.ok) return { error: cityCheck.error };

  const config = await resolveRegistrationConfig(body);
  const phone = sanitizePhone(body.phone);
  let memberIdRaw = sanitizeText(body.memberId, 32);
  const editTok = sanitizeText(body.editToken, 512);
  if (!memberIdRaw && editTok) {
    const resolved = profileEditToken.resolve(editTok);
    if (resolved?.memberId) memberIdRaw = resolved.memberId;
  }
  let existing = null;

  if (memberIdRaw && /^MQ/i.test(memberIdRaw)) {
    existing = await db.findMemberById(memberIdRaw);
    if (!existing) {
      return { error: '会员不存在，请重新打开登记页或联系主理人' };
    }
    const legacyTok = sanitizeText(body.token, 64);
    const hasLegacy = legacyTok && existing.token === legacyTok;
    const hasEdit = editTok && profileEditToken.verify(editTok, memberIdRaw);
    if (!hasLegacy && !hasEdit) {
      return {
        error: '编辑链接无效或已过期，请联系主理人重新获取',
        code: 'EDIT_LINK_EXPIRED',
      };
    }
    if (phone) {
      const phoneOwner = await db.findMemberByPhone(phone);
      if (phoneOwner && phoneOwner.memberId !== existing.memberId) {
        return { error: '该手机号已被其他会员使用，请核对后重试' };
      }
    }
  } else if (phone) {
    existing = await db.findMemberByPhone(phone);
    if (existing) {
      // 仅凭手机号不能接管已有档案：必须持有原 token 或有效编辑链接
      const legacyTok = sanitizeText(body.token, 64);
      const hasLegacy = legacyTok && existing.token === legacyTok;
      const hasEdit = editTok && profileEditToken.verify(editTok, existing.memberId);
      if (!hasLegacy && !hasEdit) {
        return {
          error: '该手机号已登记，请通过原登记链接编辑，或在会员登录页登录后修改',
          code: 'PHONE_ALREADY_REGISTERED',
        };
      }
    }
  }

  if (!(await isRegistrationEnabled()) && !existing && !body.skipRegistrationLinkCheck) {
    return { error: '客户登记已关闭，请联系现场工作人员', code: 'REGISTRATION_CLOSED' };
  }

  const isNewPublicRegistration = !existing && !skipsStaffRegistrationLink(body);
  if (isNewPublicRegistration) {
    const adminId = sanitizeText(body.registeredByAdminId, 64);
    if (!adminId) {
      return {
        error: '请通过现场工作人员提供的登记链接或二维码进入',
        code: 'REGISTRATION_LINK_REQUIRED',
      };
    }
    if (!(await isAdminRegistrationLinkEnabled(adminId))) {
      return {
        error: '该登记链接已关闭，请联系现场工作人员重新获取',
        code: 'REGISTRATION_CLOSED',
      };
    }
  }

  if (isMiniprogramRegistration(body) && !sanitizeText(body.source, 64)) {
    body.source = '小程序登记';
  }

  if (existing) {
    const updated = mergeRegistrationFields({ ...existing }, body, cityCheck);
    if (quick) {
      updated.meta = updated.meta || {};
      updated.meta.source = quickRegistrationSourceLabel(body);
      updated.meta.profileReviewStatus = PROFILE_REVIEW_STATUS.approved;
      updated.meta.profileReviewReason = '';
      updated.meta.profileReviewUpdatedAt = new Date().toISOString();
    } else {
      markProfileReviewPending(updated);
    }
    await saveMemberRow(updated);
    const saved = await db.findMemberById(updated.memberId);
    if (!saved) {
      return { error: '资料保存失败，请稍后重试或联系主理人' };
    }
    try {
      const behaviorLoop = require('./member-ai-behavior-loop');
      behaviorLoop.trackMemberBodyChanges(saved.memberId, body, { source: 'h5' });
    } catch (_) {}
    scheduleAiProfileRefresh(saved.memberId, body);
    scheduleServicePriorityRefresh(saved.memberId);
    return { ok: true, updated: true, member: publicMember(saved, { self: true }) };
  }

  const member = buildMemberRecord(body, config, cityCheck);
  await saveMemberRow(member);
  const saved = await db.findMemberById(member.memberId);
  if (!saved) {
    return { error: '资料保存失败，请稍后重试或联系主理人' };
  }
  try {
    const behaviorLoop = require('./member-ai-behavior-loop');
    behaviorLoop.trackMemberBodyChanges(saved.memberId, body, { source: 'h5', firstRegistration: true });
  } catch (_) {}
  scheduleAiProfileRefresh(saved.memberId, body);
  scheduleServicePriorityRefresh(saved.memberId);
  return { ok: true, updated: false, member: publicMember(saved, { self: true }) };
}

function publicMember(member, opts = {}) {
  if (!member) return null;
  const admin = !!opts.admin;
  const expired = isExpired(member.expiresAt);
  const values = stripRemovedValueFields(member.values);
  const match = stripRemovedMatchFields(member.match);
  const rawMeta = member.meta && typeof member.meta === 'object' ? member.meta : {};
  const { experience, ...metaRest } = rawMeta;
  return {
    memberId: member.memberId,
    tier: member.tier,
    planType: member.meta?.planType || '',
    status: expired ? 'expired' : member.status,
    registeredAt: member.registeredAt,
    expiresAt: member.expiresAt,
    expired,
    daysLeft: expired
      ? 0
      : Math.max(0, Math.ceil((new Date(member.expiresAt) - Date.now()) / 86400000)),
    profile: member.profile,
    values,
    match: match
      ? {
        ...match,
        traitTags: (() => {
          return parseTagList(match.partnerPrefs?.personalityPrefs);
        })(),
      }
      : match,
    assessment: member.assessment
      ? (opts.listView
        ? {
          completedAt: member.assessment.completedAt || null,
          dimensions: member.assessment.dimensions || null,
          meiqiuType: member.assessment.meiqiuType || null,
          reliability: member.assessment.reliability || null,
        }
        : getAssessmentModule().enrichAssessment(member.assessment, {
          admin,
          partnerPrefs: match?.partnerPrefs,
          member,
        }))
      : null,
    meta: {
      ...metaRest,
      followStatus: member.meta?.followStatus || '新登记',
      planType: member.meta?.planType || '',
      verifyCount: Math.max(0, parseInt(member.meta?.verifyCount, 10) || 0),
      lastVerifiedAt: member.meta?.lastVerifiedAt || null,
      profileReviewStatus: normalizeProfileReviewStatus(member.meta?.profileReviewStatus),
      profileReviewReason: member.meta?.profileReviewReason || '',
      profileReviewNote: member.meta?.profileReviewNote || '',
      profileReviewUpdatedAt: member.meta?.profileReviewUpdatedAt || null,
      profileReviewedAt: member.meta?.profileReviewedAt || null,
      profileReviewedBy: member.meta?.profileReviewedBy || '',
      archived: isMemberArchived(member),
      archivedAt: member.meta?.archivedAt || null,
    },
    qrPayload: (admin || opts.self)
      ? { type: 'meiqiu-member', memberId: member.memberId, token: member.token }
      : { type: 'meiqiu-member', memberId: member.memberId },
  };
}

async function findMember(memberId) {
  return db.findMemberById(memberId);
}

async function findMembersByIds(memberIds) {
  return db.findMembersByIds(memberIds);
}

async function recordMemberVerifyProfile(memberId, verifiedAt) {
  const member = await findMember(memberId);
  if (!member) return { error: '会员不存在' };
  const at = verifiedAt || new Date().toISOString();
  member.meta = member.meta || {};
  member.meta.verifyCount = Math.max(0, parseInt(member.meta.verifyCount, 10) || 0) + 1;
  member.meta.lastVerifiedAt = at;
  member.meta.updatedAt = new Date().toISOString();
  await saveMemberRow(member);
  return { ok: true, member };
}

async function verifyMember(memberId, token) {
  const member = await findMember(memberId);
  if (!member) {
    return { valid: false, reason: 'not_found', message: '未找到该会员' };
  }
  if (!token || member.token !== token) {
    return { valid: false, reason: 'invalid_token', message: '二维码无效或已失效' };
  }
  const expired = isExpired(member.expiresAt);
  return {
    valid: !expired,
    expired,
    reason: expired ? 'expired' : 'ok',
    message: expired ? '会员已过期' : '会员有效',
    member: publicMember(member, { self: !!(token && member.token === token) }),
  };
}

function maskPhoneForPick(phone) {
  const s = String(phone || '').replace(/\s/g, '');
  if (/^1\d{10}$/.test(s)) return `${s.slice(0, 3)}****${s.slice(7)}`;
  if (s.length >= 7) return `${s.slice(0, 2)}****${s.slice(-2)}`;
  return s ? '***' : '—';
}

function memberPickSummary(member) {
  const p = member.profile || {};
  const pub = publicMember(member);
  return {
    memberId: member.memberId,
    name: p.name || '—',
    gender: p.gender || '—',
    phoneMasked: maskPhoneForPick(p.phone),
    registeredAt: member.registeredAt,
    expired: pub.expired,
    tier: member.tier,
  };
}

function buildPhoneVerifyResult(member, verifiedBy = 'phone') {
  const expired = isExpired(member.expiresAt);
  return {
    valid: !expired,
    expired,
    reason: expired ? 'expired' : 'ok',
    message: expired ? '会员已过期' : '会员有效',
    member: publicMember(member, { self: true }),
    verifiedBy,
  };
}

async function lookupMemberByPhoneForSelf(phone) {
  const digits = sanitizePhone(phone);
  if (!/^1\d{10}$/.test(digits)) {
    return { error: '请输入正确的 11 位手机号' };
  }
  const member = await db.findMemberByPhone(digits);
  if (!member) {
    return { error: '未找到该手机号，请先完成资料登记' };
  }
  if (isExpired(member.expiresAt)) {
    return { error: '会员已过期，请联系主理人续期' };
  }
  const answerCount = Object.keys(member.assessment?.answers || {}).length;
  return {
    ok: true,
    memberId: member.memberId,
    name: member.profile?.name || '',
    phone: digits,
    hasAssessment: answerCount >= 10,
  };
}

async function verifyMemberByPhone(phone) {
  const digits = String(phone || '').replace(/\s/g, '').replace(/\D/g, '');

  if (/^1\d{10}$/.test(digits)) {
    const member = await db.findMemberByPhone(digits);
    if (!member) {
      return { valid: false, reason: 'not_found', message: '未找到该手机号对应的会员' };
    }
    return buildPhoneVerifyResult(member, 'phone');
  }

  if (/^\d{4}$/.test(digits)) {
    const list = await db.findMembersByPhoneSuffix(digits);
    if (!list.length) {
      return {
        valid: false,
        reason: 'not_found',
        message: `未找到手机号后四位为「${digits}」的会员`,
      };
    }
    if (list.length === 1) {
      return buildPhoneVerifyResult(list[0], 'phone_suffix');
    }
    return {
      needPick: true,
      count: list.length,
      phoneSuffix: digits,
      members: list.map(memberPickSummary),
    };
  }

  return {
    valid: false,
    reason: 'invalid_phone',
    message: '请输入 11 位全手机号或 4 位后四位',
  };
}

async function listMembers() {
  const list = await readMembers();
  return list.map(publicMember);
}

function isDefaultPinBlocked() {
  return process.env.DISABLE_DEFAULT_ADMIN_PIN === '1'
    || process.env.DISABLE_DEFAULT_ADMIN_PIN === 'true';
}

function validateAdminPin(pin, { allowDefault = false } = {}) {
  const p = String(pin || '').trim();
  if (p.length < 4) return { error: 'PIN 至少 4 位' };
  if (p.length > 16) return { error: 'PIN 最多 16 位' };
  if (p === DEFAULT_INSECURE_PIN && !allowDefault && isDefaultPinBlocked()) {
    return { error: '默认 PIN 8888 已禁用，请使用新 PIN' };
  }
  if (p === DEFAULT_INSECURE_PIN && !allowDefault) {
    return { error: '请更换默认 PIN 8888，不可继续使用' };
  }
  return { ok: true, pin: p };
}

async function getAdminSecurityStatus() {
  const config = await readMemberConfig();
  const defaultPinActive = config.adminPin === DEFAULT_INSECURE_PIN;
  return {
    defaultPinActive,
    pinChangeRequired: defaultPinActive,
    defaultPinBlocked: isDefaultPinBlocked(),
    minPinLength: 4,
  };
}

async function changeAdminPin(oldPin, newPin) {
  const config = await readMemberConfig();
  if (String(oldPin || '') !== config.adminPin) {
    return { error: '当前 PIN 不正确' };
  }
  const validated = validateAdminPin(newPin, { allowDefault: false });
  if (validated.error) return validated;
  const out = await writeMemberConfig({ adminPin: validated.pin });
  if (out.error) return out;
  return {
    ok: true,
    updatedAt: out.updatedAt,
    defaultPinActive: false,
  };
}

/** 启动时若 .env 设置了 ADMIN_PIN，同步到 member_config（便于 Docker→原生切换） */
async function syncAdminPinFromEnv() {
  const raw = String(process.env.ADMIN_PIN || '').trim();
  if (!raw) return { skipped: true };
  const validated = validateAdminPin(raw, { allowDefault: !isDefaultPinBlocked() });
  if (validated.error) {
    console.warn('[config] ADMIN_PIN 未同步:', validated.error);
    return validated;
  }
  const config = await readMemberConfig();
  if (config.adminPin === validated.pin) return { ok: true, unchanged: true };
  const out = await writeMemberConfig({ adminPin: validated.pin });
  if (out.error) return out;
  console.log('[config] ADMIN_PIN 已从环境变量同步');
  return { ok: true, updated: true };
}

async function checkAdminPin(pin) {
  const now = Date.now();
  if (!adminPinCache.pin || now - adminPinCache.at > ADMIN_PIN_CACHE_MS) {
    const config = await readMemberConfig();
    adminPinCache = { pin: config.adminPin, at: now };
  }
  const p = String(pin || '');
  if (p !== adminPinCache.pin) return false;
  if (p === DEFAULT_INSECURE_PIN && isDefaultPinBlocked()) return false;
  return true;
}

function parseExpiresAt(value) {
  if (value == null || value === '') return null;
  const raw = String(value).trim();
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    d.setHours(23, 59, 59, 999);
  }
  return d;
}

async function extendMembership(memberId, days) {
  const member = await findMember(memberId);
  if (!member) return { error: '会员不存在' };

  const base = isExpired(member.expiresAt) ? new Date() : new Date(member.expiresAt);
  base.setDate(base.getDate() + Math.min(3650, Math.max(1, parseInt(days, 10) || 30)));
  member.expiresAt = base.toISOString();
  member.status = 'active';
  member.meta = member.meta || {};
  member.meta.updatedAt = new Date().toISOString();
  await saveMemberRow(member);
  return { ok: true, member: publicMember(member) };
}

async function setMembershipExpiry(memberId, expiresAt) {
  const member = await findMember(memberId);
  if (!member) return { error: '会员不存在' };

  const date = parseExpiresAt(expiresAt);
  if (!date) return { error: '到期时间无效，请填写有效日期' };

  member.expiresAt = date.toISOString();
  member.status = isExpired(member.expiresAt) ? 'expired' : 'active';
  member.meta = member.meta || {};
  member.meta.updatedAt = new Date().toISOString();
  await saveMemberRow(member);
  return { ok: true, member: publicMember(member) };
}

async function deleteMember(memberId) {
  const member = await db.findMemberById(memberId);
  if (!member) return { error: '会员不存在' };
  try {
    const photos = require('./member-photos');
    await photos.deleteAllMemberPhotos(memberId);
  } catch (_) {}
  try {
    const materials = require('./member-materials');
    await materials.deleteAllMemberMaterials(memberId);
  } catch (_) {}
  const ok = await db.purgeMemberCompletely(memberId);
  if (!ok) return { error: '删除失败' };
  invalidateMembersCache();
  return { ok: true, memberId, purged: true };
}

async function purgeMemberPermanently(memberId, opts = {}) {
  const member = await db.findMemberById(memberId);
  if (!member) return { error: '会员不存在' };
  const confirm = String(opts.confirmText || '').trim();
  const name = String(member.profile?.name || '').trim();
  if (!confirm || (confirm !== name && confirm.toUpperCase() !== String(memberId).trim().toUpperCase())) {
    return { error: '请输入正确的会员姓名或会员ID以确认删除' };
  }
  return deleteMember(memberId);
}

async function adminImportMember(body) {
  const phone = sanitizePhone(body.phone || body.profile?.phone);
  if (!phone) return { error: '手机号无效', row: body };
  const name = sanitizeText(body.name || body.profile?.name, 32);
  if (!name) return { error: '姓名为空', row: body };
  const gender = sanitizeText(body.gender || body.profile?.gender, 4);
  if (!['男', '女'].includes(gender)) return { error: '性别无效（需为男/女）', row: body };

  const config = await readMemberConfig();
  const existing = await db.findMemberByPhone(phone);
  if (existing) {
    const cityCheck = validateProfileCities(body, { required: false });
    if (!cityCheck.ok) return { error: cityCheck.error, row: body };
    const normalized = cityCheck.city || cityCheck.hometown ? cityCheck : null;
    const updated = mergeRegistrationFields({ ...existing }, { ...body, phone, name, gender }, normalized);
    if (body.tier) updated.tier = sanitizeText(body.tier, 32);
    if (body.expiresAt) {
      const exp = parseExpiresAt(body.expiresAt);
      if (exp) updated.expiresAt = exp.toISOString();
    }
    if (body.meta && typeof body.meta === 'object') {
      updated.meta = { ...updated.meta, ...body.meta };
    }
    if (body.assessment) updated.assessment = body.assessment;
    await saveMemberRow(updated);
    return { ok: true, updated: true, memberId: updated.memberId };
  }

  const cityCheck = validateProfileCities(body, { required: false });
  if (!cityCheck.ok) return { error: cityCheck.error, row: body };
  const normalized = cityCheck.city || cityCheck.hometown ? cityCheck : null;
  const member = buildMemberRecord({ ...body, phone, name, gender, source: body.source || '批量导入' }, config, normalized);
  if (body.memberId && /^MQ/i.test(String(body.memberId))) {
    member.memberId = sanitizeText(body.memberId, 32);
  }
  if (body.tier) member.tier = sanitizeText(body.tier, 32);
  if (body.expiresAt) {
    const exp = parseExpiresAt(body.expiresAt);
    if (exp) member.expiresAt = exp.toISOString();
  }
  if (body.meta && typeof body.meta === 'object') {
    member.meta = { ...member.meta, ...body.meta };
  }
  if (body.assessment) member.assessment = body.assessment;
  await saveMemberRow(member);
  return { ok: true, updated: false, memberId: member.memberId };
}

module.exports = {
  generateMemberId,
  generateToken,
  addDays,
  isExpired,
  saveMemberRow,
  readMemberConfig,
  writeMemberConfig,
  registerMember,
  adminImportMember,
  isRegistrationEnabled,
  isMiniprogramRegistration,
  skipsStaffRegistrationLink,
  setRegistrationGate,
  isAdminRegistrationLinkEnabled,
  setAdminRegistrationLinkGate,
  getAdminDefaultTier,
  setAdminDefaultTier,
  resolveRegistrationConfig,
  buildAdminRegisterUrl,
  verifyMember,
  verifyMemberByPhone,
  lookupMemberByPhoneForSelf,
  sanitizePhone,
  findMember,
  findMembersByIds,
  recordMemberVerifyProfile,
  listMembers,
  readMembers,
  writeMembers,
  checkAdminPin,
  validateAdminPin,
  getAdminSecurityStatus,
  changeAdminPin,
  syncAdminPinFromEnv,
  isDefaultPinBlocked,
  DEFAULT_INSECURE_PIN,
  extendMembership,
  setMembershipExpiry,
  deleteMember,
  purgeMemberPermanently,
  publicMember,
  formatMemberSourceLabel,
  parseExpiresAt,
  PROFILE_REVIEW_STATUS,
  normalizeProfileReviewStatus,
  isMemberArchived,
  markProfileReviewPending,
  scheduleServicePriorityRefresh,
};
