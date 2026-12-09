const session = require("./session");
const memberCache = require("./member-cache");

/**
 * 判定是否为「该手机号尚未登记会员档案」类错误。
 * 后端 /api/tuesday-match/* 在 members 表查不到该手机号时返回
 * { error: '未找到该手机号' }（400）或 { error: '未找到该手机号会员' }（404）。
 */
function isPhoneNotRegisteredError(err) {
  const msg = String((err && err.message) || "");
  const code = err && err.statusCode;
  if (code !== 400 && code !== 404) return false;
  return /未找到.{0,6}手机号|手机号.{0,6}未找到|该手机号尚未登记|未登记|请先完成资料登记/.test(msg);
}

function isMemberNotFoundError(err) {
  const msg = String((err && err.message) || "");
  const code = err && err.statusCode;
  return code === 404 || /不存在|未找到|not_found/i.test(msg);
}

function isValidMember(member) {
  return !!(member && member.memberId);
}

function persistMember(member) {
  if (!isValidMember(member)) return member;
  session.persistMemberSession(member);
  memberCache.saveMember(member);
  if (member.profile && member.profile.phone) {
    session.savePhone(member.profile.phone);
  }
  return member;
}

/**
 * 解析当前登录会员：本地 memberId → 拉取资料；失败则用手机号 lookup 再拉取。
 * @returns {Promise<{ member: object, memberId: string } | null>}
 */
async function resolveMember(api) {
  const tryLoad = async (memberId) => {
    const member = await api.getMember(memberId);
    if (!isValidMember(member)) {
      throw new Error("会员不存在");
    }
    persistMember(member);
    return {
      member,
      memberId: member.memberId || memberId
    };
  };

  const cachedId = session.getMemberId();
  if (cachedId) {
    try {
      return await tryLoad(cachedId);
    } catch (err) {
      if (isMemberNotFoundError(err)) {
        session.clearMemberSession();
      } else {
        throw err;
      }
    }
  }

  const phone = session.getPhone();
  if (!phone) return null;

  try {
    const lookup = await api.memberLookupByPhone(phone);
    if (!lookup || !lookup.memberId) return null;
    session.saveMemberId(lookup.memberId);
    if (lookup.phone) session.savePhone(lookup.phone);
    return await tryLoad(lookup.memberId);
  } catch (err) {
    if (isMemberNotFoundError(err)) return null;
    throw err;
  }
}

module.exports = {
  isMemberNotFoundError,
  isPhoneNotRegisteredError,
  isValidMember,
  persistMember,
  resolveMember
};
