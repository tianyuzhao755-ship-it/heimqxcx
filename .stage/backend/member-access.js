/**
 * 会员资料 / 照片访问控制
 */
const members = require('./members');
const adminAuth = require('./admin-auth');
const adminPermissions = require('./admin-permissions');
const jwtAuth = require('./jwt-auth');
const photoAccessToken = require('./photo-access-token');
const profileEditToken = require('./profile-edit-token');

async function canReadMember(req, memberId) {
  const target = String(memberId || '').trim();
  if (!target) {
    return { ok: false, status: 400, error: '会员 ID 无效' };
  }

  if (req.auth?.isAdmin) {
    const member = await members.findMember(target);
    if (!member) return { ok: false, status: 404, error: '会员不存在' };
    const user = req.auth.adminUser;
    if (user && !adminPermissions.hasPermission(user, adminPermissions.PERMISSION_KEYS.MEMBERS_VIEW)) {
      return { ok: false, status: 403, error: '无权查看会员', code: 'FORBIDDEN' };
    }
    if (user && !adminPermissions.canAccessMember(user, member)) {
      return { ok: false, status: 403, error: '无权查看该会员', code: 'FORBIDDEN' };
    }
    return { ok: true, member, isAdmin: true, isSelf: false };
  }

  const bearer = jwtAuth.parseBearer(req);
  if (bearer) {
    const admin = await adminAuth.resolveAdminFromToken(bearer);
    if (admin) {
      const member = await members.findMember(target);
      if (!member) return { ok: false, status: 404, error: '会员不存在' };
      if (!adminPermissions.hasPermission(admin, adminPermissions.PERMISSION_KEYS.MEMBERS_VIEW)) {
        return { ok: false, status: 403, error: '无权查看会员', code: 'FORBIDDEN' };
      }
      if (!adminPermissions.canAccessMember(admin, member)) {
        return { ok: false, status: 403, error: '无权查看该会员', code: 'FORBIDDEN' };
      }
      return { ok: true, member, isAdmin: true, isSelf: false };
    }
    const decoded = jwtAuth.verifyToken(bearer);
    if (decoded?.sub) {
      if (decoded.sub !== target) {
        return { ok: false, status: 403, error: '无权查看该会员', code: 'FORBIDDEN' };
      }
      const member = await members.findMember(target);
      if (!member) return { ok: false, status: 404, error: '会员不存在' };
      return { ok: true, member, isAdmin: false, isSelf: true };
    }
  }

  // 只接受请求头，不接受 ?pin=：URL 会进入访问日志、浏览器历史和 Referer
  const pin = req.headers['x-admin-pin'];
  if (pin && (await members.checkAdminPin(pin))) {
    const member = await members.findMember(target);
    if (!member) return { ok: false, status: 404, error: '会员不存在' };
    return { ok: true, member, isAdmin: true, isSelf: false };
  }

  const legacyId = String(
    req.headers['x-member-id'] || req.query?.memberId || ''
  ).trim();
  const legacyToken = String(
    req.headers['x-member-token'] || req.query?.token || ''
  ).trim();
  if (legacyId === target && legacyToken) {
    const member = await members.findMember(target);
    if (member && member.token === legacyToken) {
      return { ok: true, member, isAdmin: false, isSelf: true };
    }
  }

  if (req.auth?.member?.memberId === target) {
    return {
      ok: true,
      member: req.auth.member,
      isAdmin: false,
      isSelf: true,
    };
  }

  if (profileEditToken.reqHasAccess(req, target)) {
    const member = await members.findMember(target);
    if (!member) return { ok: false, status: 404, error: '会员不存在' };
    return { ok: true, member, isAdmin: false, isSelf: true, viaProfileEdit: true };
  }

  return {
    ok: false,
    status: 401,
    error: '请先登录',
    code: 'AUTH_REQUIRED',
  };
}

async function requireMemberRead(req, res, memberId) {
  const result = await canReadMember(req, memberId);
  if (!result.ok) {
    res.status(result.status || 401).json({
      error: result.error,
      code: result.code || 'AUTH_REQUIRED',
    });
    return null;
  }
  return result;
}

async function canReadPhotoFile(req, memberId, photoId) {
  const access = req.query?.access || req.query?.photoAccess;
  if (access && photoAccessToken.verify(access, memberId, photoId)) {
    return { ok: true, viaSignedUrl: true };
  }
  return canReadMember(req, memberId);
}

function shouldSignPhotoUrls(req) {
  // <img src> 无法带 Authorization / X-Profile-Edit-Token 等头，
  // 列表接口返回的照片 URL 一律签发短时 access，供编辑页/会员端直接展示。
  void req;
  return true;
}

module.exports = {
  canReadMember,
  requireMemberRead,
  canReadPhotoFile,
  shouldSignPhotoUrls,
  photoAccessToken,
};
