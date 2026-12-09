const crypto = require('crypto');
const db = require('./db');
function getAssessmentModule() {
  return require('./assessment');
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

async function readMembers() {
  return db.listMembersRaw();
}

async function writeMembers(list) {
  await db.replaceAllMembers(list);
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

function sanitizePhone(phone) {
  const s = sanitizeText(phone, 20).replace(/\s/g, '');
  if (!/^1\d{10}$/.test(s)) return null;
  return s;
}

function validateRegistration(body) {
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

const PARTNER_TAG_FIELD_KEYS = {
  personalityPrefs: { top: 'partnerPersonalityPrefs', nested: 'personalityPrefs' },
  mustHave: { top: 'mustHaveTraits', nested: 'mustHave' },
  niceToHave: { top: 'niceToHaveTraits', nested: 'niceToHave' },
};

function isPartnerTagFieldPresent(body, key) {
  const map = PARTNER_TAG_FIELD_KEYS[key];
  if (!map) return false;
  if (Object.prototype.hasOwnProperty.call(body, map.top)) return true;
  const pp = body.partnerPrefs;
  return pp && typeof pp === 'object' && Object.prototype.hasOwnProperty.call(pp, map.nested);
}

function mergePartnerPrefs(existing, body) {
  const { partnerPrefs: incoming } = parsePartnerPrefs(body);
  const prev = existing && typeof existing === 'object' ? existing : {};
  const merged = { ...prev };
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
    if (String(val).trim()) merged[key] = val;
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
    occupationPref: sanitizeText(body.partnerOccupationPref ?? pp.occupationPref, 64),
    personalityPrefs: parseTagList(body.partnerPersonalityPrefs ?? pp.personalityPrefs),
    mustHave: parseTagList(body.mustHaveTraits ?? pp.mustHave),
    niceToHave: parseTagList(body.niceToHaveTraits ?? pp.niceToHave),
  };
  return { partnerPrefs };
}

function mergeRegistrationFields(member, body) {
  const gender = sanitizeText(body.gender, 4);
  member.profile = {
    ...member.profile,
    name: sanitizeText(body.name, 32) || member.profile?.name,
    gender: ['男', '女'].includes(gender) ? gender : member.profile?.gender,
    birthYear: sanitizeText(body.birthYear, 4),
    age: sanitizeText(body.age, 3),
    phone: sanitizePhone(body.phone) || member.profile?.phone,
    wechat: sanitizeText(body.wechat, 64),
    city: sanitizeText(body.city, 32),
    address: sanitizeText(body.address, 128) || member.profile?.address,
    hometown: sanitizeText(body.hometown, 32),
    height: sanitizeText(body.height, 8),
    weight: sanitizeText(body.weight, 8),
    education: sanitizeText(body.education, 16),
    school: sanitizeText(body.school, 64),
    occupation: sanitizeText(body.occupation, 64),
    industry: sanitizeText(body.industry, 64),
    income: sanitizeText(body.income, 32),
    housing: sanitizeText(body.housing, 32),
    car: sanitizeText(body.car, 32),
    marital: sanitizeText(body.marital, 16),
    children: sanitizeText(body.children, 32),
    smoking: sanitizeText(body.smoking, 16),
    drinking: sanitizeText(body.drinking, 16),
    photoNote: sanitizeText(body.photoNote, 200),
  };
  const partnerPrefs = mergePartnerPrefs(member.match?.partnerPrefs, body);
  member.values = {
    ...member.values,
    personalityTags: mergeTagList(member.values?.personalityTags, body.personalityTags),
    personalityDesc: sanitizeText(body.personalityDesc, 800),
    redLines: sanitizeText(body.redLines, 500),
    hobbies: sanitizeText(body.hobbies, 500),
  };
  member.match = {
    ...member.match,
    seekingType: sanitizeText(body.seekingType, 64),
    partnerTraits: sanitizeText(body.partnerTraits, 800),
    acceptLongDistance: sanitizeText(body.acceptLongDistance, 16),
    ageRange: sanitizeText(body.ageRange, 32),
    marriagePlan: sanitizeText(body.marriagePlan, 200),
    wantChildren: sanitizeText(body.wantChildren, 64),
    partnerPrefs,
  };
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
  member.meta.updatedAt = new Date().toISOString();
  return member;
}

function buildMemberRecord(body, config) {
  const now = new Date().toISOString();
  const memberId = generateMemberId();
  const token = generateToken();
  const expiresAt = addDays(now, config.membershipDays);
  const gender = sanitizeText(body.gender, 4);
  const { partnerPrefs } = parsePartnerPrefs(body);
  return {
    memberId,
    token,
    tier: config.defaultTier,
    status: 'active',
    registeredAt: now,
    expiresAt,
    profile: {
      name: sanitizeText(body.name, 32),
      gender,
      birthYear: sanitizeText(body.birthYear, 4),
      age: sanitizeText(body.age, 3),
      phone: sanitizePhone(body.phone),
      wechat: sanitizeText(body.wechat, 64),
      city: sanitizeText(body.city, 32),
      address: sanitizeText(body.address, 128),
      hometown: sanitizeText(body.hometown, 32),
      height: sanitizeText(body.height, 8),
      weight: sanitizeText(body.weight, 8),
      education: sanitizeText(body.education, 16),
      school: sanitizeText(body.school, 64),
      occupation: sanitizeText(body.occupation, 64),
      industry: sanitizeText(body.industry, 64),
      income: sanitizeText(body.income, 32),
      housing: sanitizeText(body.housing, 32),
      car: sanitizeText(body.car, 32),
      marital: sanitizeText(body.marital, 16),
      children: sanitizeText(body.children, 32),
      smoking: sanitizeText(body.smoking, 16),
      drinking: sanitizeText(body.drinking, 16),
      photoNote: sanitizeText(body.photoNote, 200),
    },
    values: {
      personalityTags: Array.isArray(body.personalityTags)
        ? body.personalityTags.map((t) => sanitizeText(t, 16)).filter(Boolean).slice(0, 12)
        : [],
      personalityDesc: sanitizeText(body.personalityDesc, 800),
      redLines: sanitizeText(body.redLines, 500),
      hobbies: sanitizeText(body.hobbies, 500),
    },
    match: {
      seekingType: sanitizeText(body.seekingType, 64),
      partnerTraits: sanitizeText(body.partnerTraits, 800),
      acceptLongDistance: sanitizeText(body.acceptLongDistance, 16),
      ageRange: sanitizeText(body.ageRange, 32),
      marriagePlan: sanitizeText(body.marriagePlan, 200),
      wantChildren: sanitizeText(body.wantChildren, 64),
      partnerPrefs,
    },
    meta: {
      source: sanitizeText(body.source, 64) || '线上登记',
      slogan: sanitizeText(body.slogan, 100) || '让每一次相遇自然发生',
      followStatus: sanitizeText(body.followStatus, 16) || '新登记',
      adminNotes: sanitizeText(body.adminNotes, 2000),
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

async function registerMember(body) {
  if (!(await isRegistrationEnabled())) {
    return { error: '客户登记已关闭，请联系现场工作人员', code: 'REGISTRATION_CLOSED' };
  }
  const err = validateRegistration(body);
  if (err) return { error: err };

  const config = await readMemberConfig();
  const phone = sanitizePhone(body.phone);
  const existing = await db.findMemberByPhone(phone);
  if (existing) {
    const updated = mergeRegistrationFields({ ...existing }, body);
    await db.upsertMember(updated);
    const saved = await db.findMemberById(updated.memberId);
    if (!saved) {
      return { error: '资料保存失败，请稍后重试或联系主理人' };
    }
    return { ok: true, updated: true, member: publicMember(saved) };
  }

  const member = buildMemberRecord(body, config);
  await db.upsertMember(member);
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
  return {
    memberId: member.memberId,
    tier: member.tier,
    status: expired ? 'expired' : member.status,
    registeredAt: member.registeredAt,
    expiresAt: member.expiresAt,
    expired,
    daysLeft: expired
      ? 0
      : Math.max(0, Math.ceil((new Date(member.expiresAt) - Date.now()) / 86400000)),
    profile: member.profile,
    values: member.values,
    match: member.match
      ? {
        ...member.match,
        traitTags: (() => {
          const fromTraits = parseTagList(member.match.partnerTraits);
          return fromTraits.length ? fromTraits : parseTagList(member.match.partnerPrefs?.mustHave);
        })(),
      }
      : member.match,
    assessment: member.assessment
      ? getAssessmentModule().enrichAssessment(member.assessment, {
        admin,
        partnerPrefs: member.match?.partnerPrefs,
      })
      : null,
    meta: {
      ...member.meta,
      followStatus: member.meta?.followStatus || '新登记',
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
  await db.upsertMember(member);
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
  await db.upsertMember(member);
  return { ok: true, member: publicMember(member) };
}

async function deleteMember(memberId) {
  const ok = await db.deleteMemberById(memberId);
  if (!ok) return { error: '会员不存在' };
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
    const updated = mergeRegistrationFields({ ...existing }, { ...body, phone, name, gender });
    if (body.tier) updated.tier = sanitizeText(body.tier, 32);
    if (body.expiresAt) {
      const exp = parseExpiresAt(body.expiresAt);
      if (exp) updated.expiresAt = exp.toISOString();
    }
    if (body.meta && typeof body.meta === 'object') {
      updated.meta = { ...updated.meta, ...body.meta };
    }
    if (body.assessment) updated.assessment = body.assessment;
    await db.upsertMember(updated);
    return { ok: true, updated: true, memberId: updated.memberId };
  }

  const member = buildMemberRecord({ ...body, phone, name, gender, source: body.source || '批量导入' }, config);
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
  await db.upsertMember(member);
  return { ok: true, updated: false, memberId: member.memberId };
}

module.exports = {
  readMemberConfig,
  writeMemberConfig,
  registerMember,
  adminImportMember,
  isRegistrationEnabled,
  setRegistrationGate,
  verifyMember,
  verifyMemberByPhone,
  sanitizePhone,
  findMember,
  listMembers,
  readMembers,
  writeMembers,
  checkAdminPin,
  extendMembership,
  setMembershipExpiry,
  deleteMember,
  publicMember,
};
