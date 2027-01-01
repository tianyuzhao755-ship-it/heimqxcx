const crypto = require('crypto');
const memberSystem = require('./member-system');
const db = require('./db');
const employmentType = require('./employment-type');
const appearanceTypes = require('./appearance-types');
const { profileCompleteness } = require('./profile-completeness');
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

const DEFAULT_CONFIG = {
  membershipDays: 90,
  defaultTier: '体验会员',
  adminPin: '8888',
  registrationEnabled: true,
  uiTheme: 'yellow',
  updatedAt: new Date().toISOString(),
};

function normalizeUiTheme(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'dark' || s === 'black') return 'dark';
  return 'yellow';
}

const PROFILE_REVIEW_STATUS = {
  pending: 'pending',
  approved: 'approved',
  rejected: 'rejected',
};

function normalizeProfileReviewStatus(status) {
  const s = String(status || '').trim();
  if (!s) return PROFILE_REVIEW_STATUS.approved;
  return Object.values(PROFILE_REVIEW_STATUS).includes(s) ? s : PROFILE_REVIEW_STATUS.pending;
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
    uiTheme: normalizeUiTheme(c.uiTheme),
    updatedAt: c.updatedAt || new Date().toISOString(),
  };
}

async function writeMemberConfig(config) {
  const out = await db.upsertMemberConfig({
    membershipDays: config.membershipDays,
    defaultTier: config.defaultTier,
    adminPin: config.adminPin,
    registrationEnabled: config.registrationEnabled,
    uiTheme: config.uiTheme,
  });
  return {
    membershipDays: out.membershipDays,
    defaultTier: out.defaultTier,
    adminPin: out.adminPin,
    registrationEnabled: out.registrationEnabled !== false,
    uiTheme: normalizeUiTheme(out.uiTheme),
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

let _membersListCache = null;
let _membersListCacheAt = 0;
const MEMBERS_LIST_CACHE_MS = 2500;

async function readMembers() {
  const now = Date.now();
  if (_membersListCache && now - _membersListCacheAt < MEMBERS_LIST_CACHE_MS) {
    return _membersListCache;
  }
  _membersListCache = await db.listMembersRaw();
  _membersListCacheAt = now;
  return _membersListCache;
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
  if (Array.isArray(val)) {
    const cleaned = val.map((t) => String(t || '').trim()).filter(Boolean);
    if (cleaned.length === 1 && cleaned[0] === '不限') return ['不限'];
    if (cleaned.includes('不限') && cleaned.every((t) => t === '不限')) return ['不限'];
  } else if (typeof val === 'string' && val.trim() === '不限') {
    return ['不限'];
  }
  return employmentType.parseOccupationPrefList(val);
}

function sanitizePhone(phone) {
  const s = sanitizeText(phone, 20).replace(/\s/g, '');
  if (!/^1\d{10}$/.test(s)) return null;
  return s;
}

function isQuickRegistration(body) {
  const b = body || {};
  return (
    String(b.registrationMode || '').trim().toLowerCase() === 'quick' ||
    String(b.source || '').trim() === 'quick_register'
  );
}

function validateRegistration(body) {
  const name = sanitizeText(body.name, 32);
  const phone = sanitizePhone(body.phone);
  const gender = sanitizeText(body.gender, 4);
  if (!name) return '请填写姓名';
  if (!phone) return '请填写正确的手机号';
  const isQuick = isQuickRegistration(body);
  if (isQuick) {
    // 快捷登记：昵称 + 性别必填；城市/频率/出生年份等资料可稍后补充
    const coalNickname = sanitizeText(body.coalNickname, 32);
    if (!coalNickname) return '请填写煤球昵称';
    if (!['男', '女'].includes(gender)) return '请选择性别';
    return null;
  }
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
};

function isPartnerTagFieldPresent(body, key) {
  const map = PARTNER_TAG_FIELD_KEYS[key];
  if (!map) return false;
  if (Object.prototype.hasOwnProperty.call(body, map.top)) return true;
  const pp = body.partnerPrefs;
  return pp && typeof pp === 'object' && Object.prototype.hasOwnProperty.call(pp, map.nested);
}

/** 表单是否显式提交了该择偶偏好字段（值为空也算「提交了」） */
function isPartnerFieldPresent(body, key) {
  if (!body || typeof body !== 'object') return false;
  const topLevelKeys = {
    ageMin: ['partnerAgeMin', 'ageRange'],
    ageMax: ['partnerAgeMax', 'ageRange'],
    heightMin: ['partnerHeightMin'],
    heightMax: ['partnerHeightMax'],
    educationMin: ['partnerEducationMin'],
    incomeMin: ['partnerIncomeMin', 'partnerIncomeMinWan'],
    cityPreference: ['partnerCityPref'],
    preferredCities: ['preferredCities'],
    acceptMarital: ['acceptMaritalHistory'],
    acceptPartnerChildren: ['acceptPartnerChildren'],
    smokingTolerance: ['smokingTolerance'],
    drinkingTolerance: ['drinkingTolerance'],
    housingPref: ['partnerHousingPref'],
    carPref: ['partnerCarPref'],
    sleepSchedulePref: ['sleepSchedulePref'],
    dietHabitPref: ['dietHabitPref'],
    fitnessHabitPref: ['fitnessHabitPref'],
    petAttitudePref: ['petAttitudePref'],
    socialHabitPref: ['socialHabitPref'],
  };
  const keys = topLevelKeys[key] || [];
  if (keys.some((k) => Object.prototype.hasOwnProperty.call(body, k))) return true;
  const pp = body.partnerPrefs;
  return !!(pp && typeof pp === 'object' && Object.prototype.hasOwnProperty.call(pp, key));
}

function mergePartnerPrefs(existing, body) {
  const { partnerPrefs: incoming } = parsePartnerPrefs(body);
  const prev = existing && typeof existing === 'object' ? existing : {};
  const merged = { ...prev };
  for (const k of REMOVED_PARTNER_PREF_FIELDS) delete merged[k];
  for (const [key, val] of Object.entries(incoming)) {
    if (val == null) continue;
    if (Array.isArray(val)) {
      if (val.length || isPartnerTagFieldPresent(body, key)) merged[key] = val;
      continue;
    }
    if (typeof val === 'number' && !isNaN(val)) {
      merged[key] = val;
      continue;
    }
    if (String(val).trim()) {
      merged[key] = val;
      continue;
    }
    // 字段随表单一起提交但值为空：代表用户主动清空，需同步删除旧值
    if (isPartnerFieldPresent(body, key)) delete merged[key];
  }
  return merged;
}

function parsePartnerPrefs(body) {
  const pp = body.partnerPrefs && typeof body.partnerPrefs === 'object'
    ? body.partnerPrefs
    : {};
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
    occupationPrefs: normalizeOccupationPrefField(
      body.partnerOccupationPrefs ?? body.occupationPrefs
        ?? body.partnerOccupationPref ?? pp.occupationPrefs ?? pp.occupationPref
    ),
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
  // 小程序新增/修改资料：上传参数带 pending 时写入待审核
  if (String(body.profileReviewStatus || '').trim().toLowerCase() === PROFILE_REVIEW_STATUS.pending) {
    markProfileReviewPending(member, '资料提交后待后台审核');
  }
  member.meta.updatedAt = new Date().toISOString();
  return member;
}

function buildMemberRecord(body, config, normalizedCities) {
  const now = new Date().toISOString();
  const memberId = generateMemberId();
  const token = generateToken();
  const defaultTier = memberSystem.normalizeTier(config.defaultTier) || '体验会员';
  const defaultPlan = memberSystem.DEFAULT_PLAN_FOR_TIER[defaultTier] || '单次体验';
  const defaultQuota = memberSystem.TIER_DATE_QUOTA[defaultTier] ?? 1;
  const expiresAt = addDays(now, config.membershipDays);
  const gender = sanitizeText(body.gender, 4);
  const { partnerPrefs } = parsePartnerPrefs(body);
  const city = normalizedCities?.city || sanitizeText(body.city, 32);
  const hometown = normalizedCities?.hometown || sanitizeText(body.hometown, 32);
  return {
    memberId,
    token,
    tier: defaultTier,
    status: 'active',
    registeredAt: now,
    expiresAt,
    profile: {
      name: sanitizeText(body.name, 32),
      coalNickname: sanitizeText(body.coalNickname, 32),
      gender,
      birthYear: sanitizeText(body.birthYear, 4),
      birthMonth: sanitizeText(body.birthMonth, 8),
      age: sanitizeText(body.age, 3),
      phone: sanitizePhone(body.phone),
      wechat: sanitizeText(body.wechat, 64),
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
      source: sanitizeText(body.source, 64) || '线上登记',
      planType: defaultPlan,
      dateQuotaTotal: defaultQuota,
      dateQuotaUsed: 0,
      slogan: sanitizeText(body.slogan, 100) || '让每一次相遇自然发生',
      followStatus: sanitizeText(body.followStatus, 16) || '新登记',
      adminNotes: sanitizeText(body.adminNotes, 2000),
      profileReviewStatus: PROFILE_REVIEW_STATUS.pending,
      profileReviewReason: '新登记资料待后台审核',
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

async function registerMember(body, opts = {}) {
  const err = validateRegistration(body);
  if (err) return { error: err };

  const cityCheck = validateProfileCities(body, { required: !isQuickRegistration(body) });
  if (!cityCheck.ok) return { error: cityCheck.error };

  const config = await readMemberConfig();
  const phone = sanitizePhone(body.phone);
  const memberIdRaw = sanitizeText(body.memberId, 32);
  // 本人凭证：由 jwt-auth 中间件解析出的会员身份（JWT / 旧版 token / 管理 PIN）。
  // 带上它时，即使前端没传 memberId，也能按手机号找到本人档案，
  // 避免把「本人修改」误判成「手机号已被占用」。
  const authMember = opts.authMember || null;
  const authMethod = String(opts.authMethod || '');
  const trustedAuth = !!authMember && /^(jwt|legacy_token|admin_pin)$/.test(authMethod);
  let existing = null;

  if (memberIdRaw && /^MQ/i.test(memberIdRaw)) {
    existing = await db.findMemberById(memberIdRaw);
    if (!existing) {
      return { error: '会员不存在，请重新打开登记页或联系主理人' };
    }
    if (phone) {
      const phoneOwner = await db.findMemberByPhone(phone);
      if (phoneOwner && phoneOwner.memberId !== existing.memberId) {
        return { error: '该手机号已被其他会员使用，请核对后重试' };
      }
    }
  } else if (phone) {
    existing = await db.findMemberByPhone(phone);
    if (
      existing &&
      trustedAuth &&
      authMember.memberId !== existing.memberId
    ) {
      // 已登录但不是该手机号档案的主人：说明手机号确实被别的会员占用
      return { error: '该手机号已被其他会员使用，请核对后重试' };
    }
  }

  if (!(await isRegistrationEnabled()) && !existing) {
    return { error: '客户登记已关闭，请联系现场工作人员', code: 'REGISTRATION_CLOSED' };
  }

  if (existing) {
    const updated = mergeRegistrationFields({ ...existing }, body, cityCheck);
    markProfileReviewPending(updated);
    await saveMemberRow(updated);
    const saved = await db.findMemberById(updated.memberId);
    if (!saved) {
      return { error: '资料保存失败，请稍后重试或联系主理人' };
    }
    return { ok: true, updated: true, member: publicMember(saved) };
  }

  const member = buildMemberRecord(body, config, cityCheck);
  member.memberNo = await db.allocateMemberNo();
  await saveMemberRow(member);
  const saved = await db.findMemberById(member.memberId);
  if (!saved) {
    return { error: '资料保存失败，请稍后重试或联系主理人' };
  }
  return { ok: true, updated: false, member: publicMember(saved) };
}

function publicMember(member, opts = {}) {
  if (!member) return null;
  const admin = !!opts.admin;
  const expired = isExpired(member.expiresAt);
  const values = stripRemovedValueFields(member.values);
  const match = stripRemovedMatchFields(member.match);
  return {
    memberId: member.memberId,
    memberNo:
      member.memberNo == null || member.memberNo === ''
        ? null
        : Number(member.memberNo) || null,
    completeness: profileCompleteness(member),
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
      ? getAssessmentModule().enrichAssessment(member.assessment, {
        admin,
        partnerPrefs: match?.partnerPrefs,
        member,
      })
      : null,
    meta: {
      ...member.meta,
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
    },
    qrPayload: {
      type: 'meiqiu-member',
      memberId: member.memberId,
      token: member.token,
    },
  };
}

async function findMember(memberId) {
  return db.findMemberById(memberId);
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
  if (token && member.token !== token) {
    return { valid: false, reason: 'invalid_token', message: '二维码无效或已失效' };
  }
  const expired = isExpired(member.expiresAt);
  return {
    valid: !expired,
    expired,
    reason: expired ? 'expired' : 'ok',
    message: expired ? '会员已过期' : '会员有效',
    member: publicMember(member),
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
    member: publicMember(member),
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

async function checkAdminPin(pin) {
  const config = await readMemberConfig();
  return String(pin || '') === config.adminPin;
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
  const ok = await db.deleteMemberById(memberId);
  if (!ok) return { error: '会员不存在' };
  invalidateMembersCache();
  try {
    const photos = require('./member-photos');
    await photos.deleteAllMemberPhotos(memberId);
  } catch (_) {}
  return { ok: true, memberId };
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
  saveMemberRow,
  readMemberConfig,
  writeMemberConfig,
  registerMember,
  adminImportMember,
  isRegistrationEnabled,
  setRegistrationGate,
  verifyMember,
  verifyMemberByPhone,
  lookupMemberByPhoneForSelf,
  sanitizePhone,
  findMember,
  recordMemberVerifyProfile,
  listMembers,
  readMembers,
  writeMembers,
  checkAdminPin,
  extendMembership,
  setMembershipExpiry,
  deleteMember,
  publicMember,
  parseExpiresAt,
  isExpired,
  PROFILE_REVIEW_STATUS,
  normalizeProfileReviewStatus,
  markProfileReviewPending,
};
