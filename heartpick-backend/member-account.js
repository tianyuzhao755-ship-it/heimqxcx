/**
 * 会员账号 — 精简注册 / 登录 / 微信绑定
 */
const db = require('./db');
const members = require('./members');
const wechatOAuth = require('./wechat-oauth');
const jwtAuth = require('./jwt-auth');

const ACCOUNT_SOURCE = '账号注册';
const MINIPROGRAM_SOURCE = '小程序登录';

function generateAppUserId() {
  return `AU${members.generateMemberId().slice(2)}`;
}

function issueJwtForMember(member, appUser) {
  try {
    return jwtAuth.signMemberToken({
      memberId: member.memberId,
      userId: appUser?.userId || '',
      phone: member.profile?.phone || appUser?.phone || '',
      openid: appUser?.openid || member.meta?.wechatOpenid || '',
    });
  } catch (e) {
    console.warn('[auth] JWT sign failed:', e.message);
    return '';
  }
}

function enrichAuthPayload(payload, member, appUser) {
  const jwtToken = issueJwtForMember(member, appUser);
  if (jwtToken) {
    payload.token = jwtToken;
    payload.accessToken = jwtToken;
    payload.jwt = jwtToken;
  }
  if (appUser) {
    payload.user = {
      userId: appUser.userId,
      memberId: appUser.memberId,
      phone: appUser.phone || member.profile?.phone || '',
      openid: appUser.openid || '',
      unionid: appUser.unionid || '',
      nickname: appUser.nickname || member.profile?.coalNickname || member.profile?.name || '',
    };
  }
  return payload;
}

function sanitizeName(raw) {
  return String(raw || '').trim().slice(0, 32);
}

function validateMinimalRegistration(body) {
  const name = sanitizeName(body?.name);
  const phone = members.sanitizePhone(body?.phone);
  if (!name) return '请填写姓名';
  if (!phone || !/^1\d{10}$/.test(phone)) return '请填写正确的 11 位手机号';
  return null;
}

function wechatMetaFromSession(session) {
  if (!session?.openid) return null;
  return {
    wechatOpenid: session.openid,
    wechatUnionid: session.unionid || '',
    wechatBoundAt: new Date().toISOString(),
    wechatBindSource: session.source || 'unknown',
  };
}

function isWechatBound(member) {
  return !!member?.meta?.wechatOpenid;
}

function buildSessionPayload(member, appUser = null) {
  const pub = members.publicMember(member);
  const payload = {
    ok: true,
    member: pub,
    session: {
      memberId: member.memberId,
      token: member.token,
      phone: member.profile?.phone || '',
      name: member.profile?.name || '',
      wechatBound: isWechatBound(member),
      wechatId: member.profile?.wechat || '',
    },
  };
  return enrichAuthPayload(payload, member, appUser);
}

async function assertPhoneAvailable(phone, exceptMemberId) {
  const owner = await db.findMemberByPhone(phone);
  if (owner && owner.memberId !== exceptMemberId) {
    return { error: '该手机号已被其他账号使用' };
  }
  return null;
}

async function assertOpenidAvailable(openid, exceptMemberId) {
  if (!openid) return null;
  const owner = await db.findMemberByWechatOpenid(openid);
  if (owner && owner.memberId !== exceptMemberId) {
    return {
      error: '一个微信号只能绑定一个手机号，当前微信已绑定其他账号',
      code: 'OPENID_CONFLICT',
    };
  }
  return null;
}

/**
 * 一微信号一手机号：openid ↔ phone 互斥校验
 * @param {string} openid
 * @param {string} phone
 * @param {string} [exceptMemberId] 当前会员（登录本人）可放行
 */
async function assertWechatPhoneExclusive(openid, phone, exceptMemberId) {
  const oid = String(openid || '').trim();
  const normalizedPhone = members.sanitizePhone(phone);
  if (!oid || !/^1\d{10}$/.test(normalizedPhone)) return null;

  const memberByOpenid = await db.findMemberByWechatOpenid(oid);
  if (memberByOpenid) {
    if (!exceptMemberId || memberByOpenid.memberId !== exceptMemberId) {
      return {
        error: '一个微信号只能绑定一个手机号，当前微信已绑定其他账号',
        code: 'OPENID_CONFLICT',
      };
    }
    const boundPhone = members.sanitizePhone(memberByOpenid.profile?.phone);
    if (boundPhone && boundPhone !== normalizedPhone) {
      return {
        error: '一个微信号只能绑定一个手机号，请使用已绑定的手机号登录',
        code: 'OPENID_CONFLICT',
      };
    }
  }

  const appUserByOpenid = await db.findAppUserByOpenid(oid);
  if (appUserByOpenid) {
    const appPhone = members.sanitizePhone(appUserByOpenid.phone);
    if (appPhone && appPhone !== normalizedPhone) {
      return {
        error: '一个微信号只能绑定一个手机号，当前微信已绑定其他手机号',
        code: 'OPENID_CONFLICT',
      };
    }
    if (appUserByOpenid.memberId) {
      if (!exceptMemberId || appUserByOpenid.memberId !== exceptMemberId) {
        return {
          error: '一个微信号只能绑定一个手机号，当前微信已绑定其他账号',
          code: 'OPENID_CONFLICT',
        };
      }
    }
  }

  const memberByPhone = await db.findMemberByPhone(normalizedPhone);
  if (memberByPhone) {
    const boundOpenid = String(memberByPhone.meta?.wechatOpenid || '').trim();
    if (boundOpenid && boundOpenid !== oid) {
      return {
        error: '该手机号已绑定其他微信',
        code: 'WECHAT_CONFLICT',
      };
    }
  }

  return null;
}

async function applyWechatBinding(member, session, wechatId) {
  member.meta = member.meta || {};
  const wxMeta = wechatMetaFromSession(session);
  if (wxMeta) Object.assign(member.meta, wxMeta);
  if (wechatId) {
    member.profile = member.profile || {};
    member.profile.wechat = String(wechatId).trim().slice(0, 64);
  }
  member.meta.updatedAt = new Date().toISOString();
  await members.saveMemberRow(member);
  return db.findMemberById(member.memberId) || member;
}

async function buildMinimalMemberRecord(body, config, wechatSession) {
  const now = new Date().toISOString();
  const memberSystem = require('./member-system');
  const defaultTier = memberSystem.normalizeTier(config.defaultTier) || '体验会员';
  const defaultPlan = memberSystem.DEFAULT_PLAN_FOR_TIER[defaultTier] || '单次体验';
  const defaultQuota = memberSystem.TIER_DATE_QUOTA[defaultTier] ?? 1;
  const phone = members.sanitizePhone(body.phone);
  const wechatId = String(body.wechat || '').trim().slice(0, 64);

  const member = {
    memberId: members.generateMemberId(),
    token: members.generateToken(),
    tier: defaultTier,
    status: 'active',
    registeredAt: now,
    expiresAt: members.addDays(now, config.membershipDays),
    profile: {
      name: sanitizeName(body.name),
      phone,
      wechat: wechatId,
      gender: String(body.gender || '').trim().slice(0, 8),
      birthYear: String(body.birthYear || '').trim().slice(0, 4),
      birthMonth: String(body.birthMonth || '').trim().slice(0, 2),
      age: String(body.age || '').trim().slice(0, 3),
    },
    values: {},
    match: {
      seekingType: String(body.seekingType || '').trim().slice(0, 64),
    },
    meta: {
      source: ACCOUNT_SOURCE,
      planType: defaultPlan,
      dateQuotaTotal: defaultQuota,
      dateQuotaUsed: 0,
      followStatus: '新登记',
      profileReviewStatus: members.PROFILE_REVIEW_STATUS.pending,
      profileReviewReason: '资料提交后待后台审核',
      profileReviewUpdatedAt: now,
      updatedAt: now,
    },
    assessment: null,
  };

  if (wechatSession?.openid) {
    Object.assign(member.meta, wechatMetaFromSession(wechatSession));
  }

  return member;
}

async function upsertAppUserForMember(member, wxSession, phone, nickname) {
  const now = new Date().toISOString();
  const openid = String(wxSession?.openid || member.meta?.wechatOpenid || '').trim();
  const normalizedPhone = members.sanitizePhone(phone || member.profile?.phone || '');

  let appUser = await db.findAppUserByMemberId(member.memberId);
  if (!appUser && openid) {
    const openidOwner = await db.findAppUserByOpenid(openid);
    if (openidOwner && openidOwner.memberId && openidOwner.memberId !== member.memberId) {
      const err = new Error('一个微信号只能绑定一个手机号，当前微信已绑定其他账号');
      err.code = 'OPENID_CONFLICT';
      throw err;
    }
    if (openidOwner) appUser = openidOwner;
  }
  if (!appUser && normalizedPhone) {
    const phoneOwner = await db.findAppUserByPhone(normalizedPhone);
    if (phoneOwner && phoneOwner.memberId && phoneOwner.memberId !== member.memberId) {
      const err = new Error('该手机号已绑定其他微信账号');
      err.code = 'PHONE_CONFLICT';
      throw err;
    }
    if (phoneOwner) {
      const phoneOwnerOpenid = String(phoneOwner.openid || '').trim();
      if (phoneOwnerOpenid && openid && phoneOwnerOpenid !== openid) {
        const err = new Error('该手机号已绑定其他微信');
        err.code = 'WECHAT_CONFLICT';
        throw err;
      }
      appUser = phoneOwner;
    }
  }

  if (!appUser) {
    appUser = {
      userId: generateAppUserId(),
      memberId: member.memberId,
      phone: normalizedPhone,
      openid,
      unionid: wxSession?.unionid || member.meta?.wechatUnionid || '',
      nickname: nickname || member.profile?.coalNickname || member.profile?.name || '',
      createdAt: now,
      lastLoginAt: now,
    };
  } else {
    if (!appUser.userId) appUser.userId = generateAppUserId();
    appUser.memberId = member.memberId;
    appUser.phone = normalizedPhone || appUser.phone || member.profile?.phone || '';
    appUser.openid = openid || appUser.openid || member.meta?.wechatOpenid || '';
    appUser.unionid = wxSession?.unionid || appUser.unionid || member.meta?.wechatUnionid || '';
    appUser.nickname = nickname || appUser.nickname || member.profile?.coalNickname || member.profile?.name || '';
    appUser.lastLoginAt = now;
  }

  try {
    await db.upsertAppUser(appUser);
  } catch (e) {
    if (e && e.code !== '23505') throw e;
    const recovered =
      (openid ? await db.findAppUserByOpenid(openid) : null)
      || (normalizedPhone ? await db.findAppUserByPhone(normalizedPhone) : null)
      || await db.findAppUserByMemberId(member.memberId);
    if (!recovered) throw e;
    recovered.memberId = member.memberId;
    recovered.phone = normalizedPhone || recovered.phone;
    recovered.openid = openid || recovered.openid;
    recovered.nickname = nickname || recovered.nickname || member.profile?.coalNickname || member.profile?.name || '';
    recovered.lastLoginAt = now;
    await db.upsertAppUser(recovered);
    appUser = recovered;
  }

  return db.findAppUserByMemberId(member.memberId)
    || (openid ? await db.findAppUserByOpenid(openid) : null)
    || appUser;
}

/**
 * 小程序手机号验证（仅解密手机号并检查是否已登记，不自动注册）
 * @param {{ loginCode, phoneCode }} body
 */
async function miniprogramVerifyPhone(body = {}) {
  const loginCode = String(body.loginCode || body.wxCode || body.code || '').trim();
  const phoneCode = String(body.phoneCode || body.phoneNumberCode || '').trim();
  if (!loginCode) return { error: '缺少 loginCode（wx.login）' };
  if (!phoneCode) return { error: '缺少 phoneCode（getPhoneNumber）' };

  const wxSession = await wechatOAuth.exchangeMiniProgramCode(loginCode);
  if (wxSession.error) return wxSession;

  const phoneResult = await wechatOAuth.getPhoneNumber(phoneCode);
  if (phoneResult.error) return phoneResult;
  const phone = members.sanitizePhone(phoneResult.phone);

  const member = await db.findMemberByPhone(phone);
  const exclusive = await assertWechatPhoneExclusive(
    wxSession.openid,
    phone,
    member?.memberId || null
  );
  if (exclusive) return exclusive;

  const registered = !!(member && !members.isExpired(member.expiresAt));

  return {
    ok: true,
    phone,
    registered,
    needRegister: !registered,
    memberId: registered ? member.memberId : undefined,
    openid: wxSession.openid || '',
  };
}

function authErrorFromException(e, fallback) {
  if (e && e.code) {
    return { error: e.message || fallback, code: e.code };
  }
  return null;
}

/**
 * 小程序登录/注册：wx.login code + getPhoneNumber code
 * @param {{ loginCode, phoneCode, name?, wxCode?, code? }} body
 */
async function miniprogramLogin(body = {}) {
  const loginCode = String(body.loginCode || body.wxCode || body.code || '').trim();
  const phoneCode = String(body.phoneCode || body.phoneNumberCode || '').trim();
  const name = sanitizeName(body.name);

  if (!loginCode) return { error: '缺少 loginCode（wx.login）' };
  if (!phoneCode) return { error: '缺少 phoneCode（getPhoneNumber）' };

  const wxSession = await wechatOAuth.exchangeMiniProgramCode(loginCode);
  if (wxSession.error) return wxSession;

  const phoneResult = await wechatOAuth.getPhoneNumber(phoneCode);
  if (phoneResult.error) return phoneResult;
  const phone = members.sanitizePhone(phoneResult.phone);

  let member = await db.findMemberByPhone(phone);
  const exclusive = await assertWechatPhoneExclusive(
    wxSession.openid,
    phone,
    member?.memberId || null
  );
  if (exclusive) return exclusive;

  let appUser = null;
  let isNewUser = false;

  if (member) {
    if (members.isExpired(member.expiresAt)) {
      return { error: '会员已过期，请联系主理人续期', code: 'EXPIRED' };
    }
    member.profile = member.profile || {};
    member.profile.phone = phone;
    if (name) member.profile.name = name;
    await applyWechatBinding(member, wxSession, member.profile.wechat || '');
    member = await db.findMemberById(member.memberId);
    try {
      appUser = await upsertAppUserForMember(member, wxSession, phone, name);
    } catch (e) {
      const mapped = authErrorFromException(e, '登录失败，请稍后重试');
      if (mapped) return mapped;
      throw e;
    }
  } else {
    if (!name) {
      return {
        error: '该手机号尚未登记，请补充资料',
        code: 'NOT_REGISTERED',
        needRegister: true,
        phone,
      };
    }
    if (!(await members.isRegistrationEnabled())) {
      return { error: '新用户注册已关闭，请联系现场工作人员', code: 'REGISTRATION_CLOSED' };
    }
    isNewUser = true;
    const config = await members.readMemberConfig();
    member = await buildMinimalMemberRecord({
      name,
      phone,
      gender: body.gender,
      seekingType: body.seekingType,
      birthYear: body.birthYear,
      birthMonth: body.birthMonth,
      age: body.age,
    }, config, wxSession);
    member.meta.source = MINIPROGRAM_SOURCE;
    await members.saveMemberRow(member);
    member = await db.findMemberById(member.memberId);
    try {
      appUser = await upsertAppUserForMember(member, wxSession, phone, name);
    } catch (e) {
      const mapped = authErrorFromException(e, '注册失败，请稍后重试');
      if (mapped) return mapped;
      throw e;
    }
  }

  if (!member || !appUser) {
    return { error: '登录失败，请稍后重试' };
  }

  await db.touchAppUserLogin(appUser.userId);

  const payload = buildSessionPayload(member, appUser);
  payload.isNewUser = isNewUser;
  payload.message = isNewUser ? '注册成功' : '登录成功';
  return payload;
}

/**
 * 快速登记完成后：用新的 wx.login code 绑定微信并登录（phoneCode 已在首次验证时消耗）
 */
async function miniprogramBindAfterRegister(body = {}) {
  const loginCode = String(body.loginCode || body.wxCode || body.code || '').trim();
  const phone = members.sanitizePhone(body.phone);
  if (!loginCode) return { error: '缺少 loginCode（wx.login）' };
  if (!/^1\d{10}$/.test(phone)) return { error: '手机号无效' };

  const member = await db.findMemberByPhone(phone);
  if (!member) {
    return { error: '请先完成资料登记', code: 'NOT_REGISTERED', needRegister: true, phone };
  }
  if (members.isExpired(member.expiresAt)) {
    return { error: '会员已过期，请联系主理人续期', code: 'EXPIRED' };
  }

  const wxSession = await wechatOAuth.exchangeMiniProgramCode(loginCode);
  if (wxSession.error) return wxSession;

  const exclusive = await assertWechatPhoneExclusive(
    wxSession.openid,
    phone,
    member.memberId
  );
  if (exclusive) return exclusive;

  member.profile = member.profile || {};
  member.profile.phone = phone;

  let appUser;
  try {
    appUser = await upsertAppUserForMember(
      member,
      wxSession,
      phone,
      member.profile?.name || ''
    );
  } catch (e) {
    console.error('[auth/miniprogram/bind-after-register] upsert app user failed:', e);
    if (e && e.code) {
      return { error: e.message || '绑定失败', code: e.code };
    }
    return { error: '登录绑定失败，请稍后重试', code: 'APP_USER_UPSERT_FAILED' };
  }
  if (!appUser || !appUser.userId) {
    return { error: '登录绑定失败，请稍后重试', code: 'APP_USER_MISSING' };
  }

  try {
    await applyWechatBinding(member, wxSession, member.profile.wechat || '');
    member = await db.findMemberById(member.memberId);
    await db.touchAppUserLogin(appUser.userId);
  } catch (e) {
    console.error('[auth/miniprogram/bind-after-register] finalize binding failed:', e);
    return { error: '登录绑定失败，请稍后重试', code: 'BIND_FINALIZE_FAILED' };
  }

  const payload = buildSessionPayload(member, appUser);
  payload.message = '登记成功';
  return payload;
}

async function registerAccount(body = {}) {
  const err = validateMinimalRegistration(body);
  if (err) return { error: err };

  const phone = members.sanitizePhone(body.phone);
  const name = sanitizeName(body.name);
  const wechatId = String(body.wechat || '').trim().slice(0, 64);
  let wechatSession = null;

  if (body.wxCode) {
    wechatSession = await wechatOAuth.exchangeWechatCode(body.wxCode, {
      prefer: body.wxPrefer || 'auto',
    });
    if (wechatSession.error) return { error: wechatSession.error };
    const openidTaken = await assertOpenidAvailable(wechatSession.openid);
    if (openidTaken) return openidTaken;
  }

  const existing = await db.findMemberByPhone(phone);
  if (existing) {
    if (members.isExpired(existing.expiresAt)) {
      return { error: '会员已过期，请联系主理人续期', code: 'EXPIRED' };
    }
    existing.profile = existing.profile || {};
    if (name) existing.profile.name = name;
    if (wechatId) existing.profile.wechat = wechatId;
    if (wechatSession) {
      await applyWechatBinding(existing, wechatSession, wechatId);
    } else {
      existing.meta = existing.meta || {};
      existing.meta.updatedAt = new Date().toISOString();
      await members.saveMemberRow(existing);
    }
    const saved = await db.findMemberById(existing.memberId);
    const appUser = await upsertAppUserForMember(saved, wechatSession, phone, name);
    const payload = buildSessionPayload(saved, appUser);
    payload.updated = true;
    payload.message = '该手机号已注册，已为您登录';
    return payload;
  }

  if (!(await members.isRegistrationEnabled())) {
    return { error: '新用户注册已关闭，请联系现场工作人员', code: 'REGISTRATION_CLOSED' };
  }

  const config = await members.readMemberConfig();
  const member = await buildMinimalMemberRecord({ name, phone, wechat: wechatId }, config, wechatSession);
  await members.saveMemberRow(member);
  const saved = await db.findMemberById(member.memberId);
  if (!saved) return { error: '注册失败，请稍后重试' };

  const appUser = await upsertAppUserForMember(saved, wechatSession, phone, name);
  const payload = buildSessionPayload(saved, appUser);
  payload.updated = false;
  payload.message = '注册成功';
  return payload;
}

async function loginByPhone(phone) {
  const digits = members.sanitizePhone(phone);
  if (!/^1\d{10}$/.test(digits)) {
    return { error: '请输入正确的 11 位手机号' };
  }

  const member = await db.findMemberByPhone(digits);
  if (!member) {
    return {
      error: '该手机号尚未注册，请先注册',
      code: 'NOT_REGISTERED',
      notFound: true,
    };
  }
  if (members.isExpired(member.expiresAt)) {
    return { error: '会员已过期，请联系主理人续期', code: 'EXPIRED' };
  }

  const appUser = await db.findAppUserByMemberId(member.memberId);
  const payload = buildSessionPayload(member, appUser);
  payload.message = '登录成功';
  return payload;
}

async function loginByWechatCode(code, opts = {}) {
  const session = await wechatOAuth.exchangeWechatCode(code, opts);
  if (session.error) return session;

  const member = await db.findMemberByWechatOpenid(session.openid);
  if (!member) {
    return {
      error: '该微信尚未绑定账号，请先注册并绑定',
      code: 'NOT_BOUND',
      openidHint: session.openid.slice(0, 8),
      needRegister: true,
    };
  }
  if (members.isExpired(member.expiresAt)) {
    return { error: '会员已过期，请联系主理人续期', code: 'EXPIRED' };
  }

  const appUser = await db.findAppUserByMemberId(member.memberId);
  const payload = buildSessionPayload(member, appUser);
  payload.message = '微信登录成功';
  return payload;
}

async function bindWechat(body = {}) {
  const memberId = String(body.memberId || '').trim();
  const token = String(body.token || '').trim();
  const phone = members.sanitizePhone(body.phone);
  const wxCode = String(body.wxCode || body.code || '').trim();

  if (!wxCode) return { error: '缺少微信授权 code' };

  let member = null;
  if (memberId && token) {
    member = await db.findMemberById(memberId);
    if (!member || member.token !== token) {
      return { error: '登录状态无效，请重新登录', code: 'AUTH_REQUIRED' };
    }
  } else if (/^1\d{10}$/.test(phone)) {
    member = await db.findMemberByPhone(phone);
    if (!member) return { error: '未找到该手机号对应的账号', notFound: true };
  } else {
    return { error: '请先登录或提供手机号' };
  }

  const session = await wechatOAuth.exchangeWechatCode(wxCode, {
    prefer: body.wxPrefer || 'auto',
  });
  if (session.error) return session;

  const openidTaken = await assertOpenidAvailable(session.openid, member.memberId);
  if (openidTaken) return openidTaken;

  const wechatId = String(body.wechat || member.profile?.wechat || '').trim().slice(0, 64);
  const saved = await applyWechatBinding(member, session, wechatId);
  const appUser = await upsertAppUserForMember(saved, session, saved.profile?.phone, saved.profile?.coalNickname || saved.profile?.name);
  const payload = buildSessionPayload(saved, appUser);
  payload.message = '微信绑定成功';
  return payload;
}

async function getSession(body = {}) {
  const memberId = String(body.memberId || '').trim();
  const token = String(body.token || '').trim();
  const phone = members.sanitizePhone(body.phone);

  let member = null;
  if (memberId && token) {
    member = await db.findMemberById(memberId);
    if (!member || member.token !== token) {
      return { error: '登录已失效，请重新登录', code: 'AUTH_REQUIRED' };
    }
  } else if (/^1\d{10}$/.test(phone)) {
    member = await db.findMemberByPhone(phone);
    if (!member) return { error: '账号不存在', notFound: true };
  } else {
    return { error: '缺少登录信息' };
  }

  if (members.isExpired(member.expiresAt)) {
    return { error: '会员已过期', code: 'EXPIRED' };
  }

  const appUser = await db.findAppUserByMemberId(member.memberId);
  return buildSessionPayload(member, appUser);
}

async function getAuthConfig() {
  const mini = wechatOAuth.getMiniConfigStatus();
  return {
    jwt: {
      enabled: !!(process.env.JWT_SECRET || process.env.MEMBER_JWT_SECRET || process.env.NODE_ENV !== 'production'),
      expiresSec: jwtAuth.JWT_EXPIRES_SEC,
    },
    wechat: {
      configured: wechatOAuth.isAnyWechatConfigured(),
      miniprogram: wechatOAuth.isMiniProgramConfigured(),
      oauth: wechatOAuth.isOAuthConfigured(),
      jssdk: wechatOAuth.isJssdkConfigured(),
      hasAppId: mini.hasAppId,
      hasSecret: mini.hasSecret,
      appId: mini.appId,
    },
    wechatReady: mini.ready,
    registrationEnabled: await members.isRegistrationEnabled(),
  };
}

module.exports = {
  validateMinimalRegistration,
  registerAccount,
  loginByPhone,
  loginByWechatCode,
  miniprogramVerifyPhone,
  miniprogramLogin,
  miniprogramBindAfterRegister,
  bindWechat,
  getSession,
  getAuthConfig,
  buildSessionPayload,
  isWechatBound,
  upsertAppUserForMember,
};
