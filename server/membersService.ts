import {
  findMemberById,
  findMemberByPhone,
  generateMemberId,
  generateToken,
  getMemberConfig,
  upsertMember,
  type Member,
} from "./memberSocialDb.js";
import { syncUserProfilesFromMemberRegistration } from "./memberProfileSync.js";

function sanitizePhone(raw: unknown): string {
  return String(raw || "")
    .replace(/\s/g, "")
    .replace(/\D/g, "");
}

function sanitizeText(raw: unknown, maxLen: number): string {
  return String(raw || "")
    .trim()
    .slice(0, maxLen);
}

function addDays(isoDate: string, days: number): string {
  const d = new Date(isoDate);
  d.setDate(d.getDate() + days);
  return d.toISOString();
}

function isExpired(expiresAt: string): boolean {
  if (!expiresAt) return false;
  return new Date(expiresAt).getTime() < Date.now();
}

function isQuickRegister(body: Record<string, unknown>): boolean {
  const source = sanitizeText(body.source, 64);
  const mode = sanitizeText(body.registrationMode, 32);
  return source === "quick_register" || mode === "quick";
}

function computeAgeFromBirthYear(birthYearRaw: unknown): string {
  const y = parseInt(String(birthYearRaw || ""), 10);
  if (!y || y < 1950) return "";
  const age = new Date().getFullYear() - y;
  return age > 0 && age < 120 ? String(age) : "";
}

/** 快速登记：校验昵称、性别与手机号（其余资料稍后可在「我的」补充） */
function validateQuickRegistration(body: Record<string, unknown>): string | null {
  const name = sanitizeText(body.name, 32);
  const phone = sanitizePhone(body.phone);
  const coalNickname = sanitizeText(body.coalNickname, 32);
  const gender = sanitizeText(body.gender, 4);
  if (!name && !coalNickname) return "请填写煤球昵称";
  if (!/^1\d{10}$/.test(phone)) return "请输入正确的 11 位手机号";
  if (!["男", "女"].includes(gender)) return "请选择性别";
  return null;
}

function validateRegistration(body: Record<string, unknown>): string | null {
  if (isQuickRegister(body)) {
    return validateQuickRegistration(body);
  }
  const name = sanitizeText(body.name, 32);
  const phone = sanitizePhone(body.phone);
  const gender = sanitizeText(body.gender, 4);
  if (!name) return "请填写姓名";
  if (!/^1\d{10}$/.test(phone)) return "请填写正确的手机号";
  if (!["男", "女"].includes(gender)) return "请选择性别";
  return null;
}

function publicMember(member: Member | null) {
  if (!member) return null;
  const expired = isExpired(member.expiresAt);
  return {
    memberId: member.memberId,
    tier: member.tier,
    planType: (member.meta?.planType as string) || "",
    status: expired ? "expired" : member.status,
    registeredAt: member.registeredAt,
    expiresAt: member.expiresAt,
    expired,
    daysLeft: expired
      ? 0
      : Math.max(0, Math.ceil((new Date(member.expiresAt).getTime() - Date.now()) / 86400000)),
    profile: member.profile,
    values: member.values,
    match: member.match,
    assessment: member.assessment || null,
    meta: {
      ...member.meta,
      followStatus: (member.meta?.followStatus as string) || "新登记",
      planType: (member.meta?.planType as string) || "",
      profileReviewStatus: (member.meta?.profileReviewStatus as string) || "approved",
    },
    qrPayload: {
      type: "meiqiu-member",
      memberId: member.memberId,
      token: member.token,
    },
  };
}

function buildMemberRecord(body: Record<string, unknown>, config: Awaited<ReturnType<typeof getMemberConfig>>) {
  const now = new Date().toISOString();
  const memberId = generateMemberId();
  const token = generateToken();
  const defaultTier = String(config.defaultTier || "体验会员").slice(0, 32);
  const expiresAt = addDays(now, config.membershipDays);
  const gender = sanitizeText(body.gender, 4);
  const quick = isQuickRegister(body);
  const birthYear = sanitizeText(body.birthYear, 4);
  const birthMonth = sanitizeText(body.birthMonth, 8);
  const age =
    sanitizeText(body.age, 3) || (quick ? computeAgeFromBirthYear(birthYear) : "");
  const phone = sanitizePhone(body.phone);
  const wechat =
    sanitizeText(body.wechat, 64) || (quick && phone ? phone : "");
  return {
    memberId,
    token,
    tier: defaultTier,
    status: "active",
    registeredAt: now,
    expiresAt,
    profile: {
      name: sanitizeText(body.name, 32),
      coalNickname: sanitizeText(body.coalNickname, 32) || sanitizeText(body.name, 32),
      gender,
      birthYear,
      birthMonth,
      age,
      phone,
      wechat,
      city: quick ? "" : sanitizeText(body.city, 32),
      hometown: quick ? "" : sanitizeText(body.hometown, 32),
      mbti: quick ? "" : sanitizeText(body.mbti, 8).toUpperCase(),
    },
    values: {},
    match: quick
      ? { seekingType: sanitizeText(body.seekingType, 32) }
      : {},
    meta: {
      planType: "单次体验",
      followStatus: "新登记",
      profileReviewStatus: quick ? "approved" : "pending",
      profileReviewReason: quick ? "" : "新登记待后台审核",
      profileReviewUpdatedAt: now,
      source: sanitizeText(body.source, 64) || (quick ? "quick_register" : ""),
    },
  } satisfies Member;
}

function mergeRegistrationFields(existing: Member, body: Record<string, unknown>): Member {
  const profile = { ...(existing.profile as Record<string, unknown>) };
  const quick = isQuickRegister(body);
  if (body.name) profile.name = sanitizeText(body.name, 32);
  if (body.coalNickname !== undefined) {
    profile.coalNickname = sanitizeText(body.coalNickname, 32);
  }
  if (body.gender) profile.gender = sanitizeText(body.gender, 4);
  if (body.phone) profile.phone = sanitizePhone(body.phone);
  if (body.birthYear) {
    profile.birthYear = sanitizeText(body.birthYear, 4);
    const age = computeAgeFromBirthYear(profile.birthYear);
    if (age) profile.age = age;
  }
  if (body.birthMonth) {
    profile.birthMonth = sanitizeText(body.birthMonth, 8);
  }
  if (body.wechat) {
    profile.wechat = sanitizeText(body.wechat, 64);
  } else if (quick && body.phone && !profile.wechat) {
    profile.wechat = sanitizePhone(body.phone);
  }
  const match = { ...(existing.match as Record<string, unknown>) };
  if (body.seekingType) {
    match.seekingType = sanitizeText(body.seekingType, 32);
  }
  if (!quick) {
    if (body.city) profile.city = sanitizeText(body.city, 32);
    if (body.hometown) profile.hometown = sanitizeText(body.hometown, 32);
    if (body.mbti) profile.mbti = sanitizeText(body.mbti, 8).toUpperCase();
  }
  const now = new Date().toISOString();
  return {
    ...existing,
    profile,
    match,
    meta: {
      ...existing.meta,
      profileReviewStatus: quick ? "approved" : "pending",
      profileReviewReason: quick ? "" : "资料更新后待后台审核",
      profileReviewUpdatedAt: now,
      source: quick
        ? "quick_register"
        : sanitizeText(body.source, 64) || existing.meta?.source,
    },
  };
}

export async function registerMember(
  body: Record<string, unknown>,
  opts: { authToken?: string } = {}
) {
  const err = validateRegistration(body);
  if (err) return { error: err };

  const config = await getMemberConfig();
  const phone = sanitizePhone(body.phone);
  let existing: Member | null = null;

  const memberIdRaw = sanitizeText(body.memberId, 32);
  if (memberIdRaw && /^MQ/i.test(memberIdRaw)) {
    existing = await findMemberById(memberIdRaw);
    if (!existing) {
      return { error: "会员不存在，请重新打开登记页或联系主理人" };
    }
    const phoneOwner = await findMemberByPhone(phone);
    if (phoneOwner && phoneOwner.memberId !== existing.memberId) {
      return { error: "该手机号已被其他会员使用，请核对后重试" };
    }
  } else if (phone) {
    existing = await findMemberByPhone(phone);
  }

  if (!config.registrationEnabled && !existing) {
    return { error: "客户登记已关闭，请联系现场工作人员", code: "REGISTRATION_CLOSED" };
  }

  if (existing) {
    const updated = mergeRegistrationFields({ ...existing }, body);
    await upsertMember(updated);
    const saved = await findMemberById(updated.memberId);
    if (!saved) {
      return { error: "资料保存失败，请稍后重试或联系主理人" };
    }
    const sync = await syncUserProfilesFromMemberRegistration({
      authToken: opts.authToken,
      member: saved,
    });
    return {
      ok: true,
      updated: true,
      member: publicMember(saved),
      syncedUserId: sync.userId,
    };
  }

  const member = buildMemberRecord(body, config);
  await upsertMember(member);
  const saved = await findMemberById(member.memberId);
  if (!saved) {
    return { error: "资料保存失败，请稍后重试或联系主理人" };
  }
  const sync = await syncUserProfilesFromMemberRegistration({
    authToken: opts.authToken,
    member: saved,
  });
  return {
    ok: true,
    updated: false,
    member: publicMember(saved),
    syncedUserId: sync.userId,
  };
}

export async function lookupMemberByPhoneForSelf(phone: unknown) {
  const digits = sanitizePhone(phone);
  if (!/^1\d{10}$/.test(digits)) {
    return { error: "请输入正确的 11 位手机号" };
  }
  const member = await findMemberByPhone(digits);
  if (!member) {
    return { error: "未找到该手机号，请先完成资料登记" };
  }
  if (isExpired(member.expiresAt)) {
    return { error: "会员已过期，请联系主理人续期" };
  }
  const answerCount = Object.keys(
    ((member.assessment as Record<string, unknown>)?.answers as Record<string, unknown>) || {}
  ).length;
  return {
    ok: true,
    memberId: member.memberId,
    name: (member.profile as Record<string, unknown>)?.name || "",
    phone: digits,
    hasAssessment: answerCount >= 10,
  };
}

export async function findMember(memberId: string) {
  return findMemberById(memberId);
}

export async function getRegistrationStatus() {
  const config = await getMemberConfig();
  return {
    enabled: config.registrationEnabled !== false,
    registrationEnabled: config.registrationEnabled !== false,
  };
}

export { publicMember };
