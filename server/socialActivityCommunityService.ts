import type { Request } from "express";
import * as db from "./memberSocialDb.js";
import type { Member, SocialActivity } from "./memberSocialDb.js";
import * as imageStore from "./socialActivityImageStore.js";
import { enrichAndSync } from "./socialActivitiesService.js";

function normalizePhone(raw: unknown): string {
  return String(raw || "")
    .replace(/\s/g, "")
    .replace(/\D/g, "");
}

function memberDisplayName(member: Member | null | undefined): string {
  const profile = (member?.profile || {}) as Record<string, unknown>;
  return (
    String(profile.nickname || profile.name || profile.realName || "").trim() ||
    `会员${String(member?.memberId || "").slice(-4)}`
  );
}

async function resolveMember(phone: unknown, memberId?: unknown) {
  const id = String(memberId || "").trim();
  if (id) {
    const member = await db.findMemberById(id);
    if (!member) return { error: "未找到该会员，请先完成资料登记", notFound: true, memberId: id };
    const profilePhone = normalizePhone((member.profile as Record<string, unknown>)?.phone || "");
    return {
      member,
      memberId: member.memberId,
      phone: /^1\d{10}$/.test(profilePhone) ? profilePhone : "",
    };
  }
  const normalized = normalizePhone(phone);
  if (!/^1\d{10}$/.test(normalized)) {
    return { error: "请输入正确的 11 位手机号" };
  }
  const member = await db.findMemberByPhone(normalized);
  if (!member) {
    return {
      error: "未找到该手机号对应的会员，请先完成资料登记",
      notFound: true,
      phone: normalized,
    };
  }
  return { member, phone: normalized, memberId: member.memberId };
}

async function tryResolveMember(phone?: unknown, memberId?: unknown) {
  const id = String(memberId || "").trim();
  const normalized = normalizePhone(phone);
  if (!id && !/^1\d{10}$/.test(normalized)) return null;
  const result = await resolveMember(phone, memberId);
  if ("error" in result) return null;
  return result;
}

function memberPhoneFromResolved(resolved: { member: Member; phone: string }): string {
  const profilePhone = normalizePhone(
    (resolved.member.profile as Record<string, unknown>)?.phone || ""
  );
  return resolved.phone || profilePhone;
}

function isActivityCreator(activity: SocialActivity, member: Member, phone: string): boolean {
  const mid = String(member.memberId || "").trim();
  const creatorId = String(activity.creatorMemberId || "").trim();
  if (mid && creatorId && mid === creatorId) return true;

  const storedCreator = String(activity.creatorPhone || "").trim();
  if (storedCreator.startsWith("mid:") && mid && storedCreator.slice(4) === mid) return true;
  if (mid && storedCreator && storedCreator === mid) return true;

  const creatorPhone = normalizePhone(activity.creatorPhone);
  const selfPhone = normalizePhone(phone || (member.profile as Record<string, unknown>)?.phone || "");
  return !!creatorPhone && /^1\d{10}$/.test(selfPhone) && creatorPhone === selfPhone;
}

async function isRegisteredParticipant(
  activityId: string,
  member: Member,
  phone: string
): Promise<boolean> {
  const mid = String(member.memberId || "").trim();
  if (mid) {
    const regs = await db.listSocialActivityRegistrationsByMemberId(mid);
    return regs.some((r) => r.activityId === activityId && r.status === "registered");
  }
  const normalized = normalizePhone(phone);
  if (!/^1\d{10}$/.test(normalized)) return false;
  const regs = await db.listSocialActivityRegistrationsByPhone(normalized);
  return regs.some((r) => r.activityId === activityId && r.status === "registered");
}

function formatFeedTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = Date.now();
  const diff = now - d.getTime();
  if (diff < 60000) return "刚刚";
  if (diff < 3600000) return `${Math.floor(diff / 60000)} 分钟前`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)} 小时前`;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getMonth() + 1)}.${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function mapFeedItem(item: db.SocialActivityFeedItem, selfMemberId: string, selfPhone: string) {
  const phone = normalizePhone(item.memberPhone);
  const isSelf =
    (selfMemberId && item.memberId === selfMemberId) ||
    (selfPhone && phone && phone === normalizePhone(selfPhone));
  return {
    id: item.id,
    activityId: item.activityId,
    memberId: item.memberId,
    memberName: item.memberName,
    content: item.content,
    createdAt: item.createdAt,
    timeLabel: formatFeedTime(item.createdAt),
    isSelf,
  };
}

function mapAlbumItem(item: db.SocialActivityAlbumItem, selfMemberId: string, selfPhone: string) {
  const phone = normalizePhone(item.memberPhone);
  const isSelf =
    (selfMemberId && item.memberId === selfMemberId) ||
    (selfPhone && phone && phone === normalizePhone(selfPhone));
  return {
    id: item.id,
    activityId: item.activityId,
    memberId: item.memberId,
    memberName: item.memberName,
    caption: item.caption,
    url: imageStore.albumPublicUrl(item.activityId, item.fileName),
    createdAt: item.createdAt,
    timeLabel: formatFeedTime(item.createdAt),
    isSelf,
  };
}

async function canInteractWithCommunity(
  activity: SocialActivity,
  member: Member,
  phone: string
): Promise<boolean> {
  if (isActivityCreator(activity, member, phone)) return true;
  return isRegisteredParticipant(activity.activityId, member, phone);
}

export async function listActivityFeed(activityId: string, phone?: unknown, memberId?: unknown) {
  await db.ensureSocialCommunityTables();
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: "活动不存在", notFound: true };

  const stored = String(activity.status || "");
  if (stored === "draft" || stored === "cancelled") {
    return { error: "活动不可查看", notFound: true };
  }

  const resolved = await tryResolveMember(phone, memberId);
  const selfMemberId = resolved?.memberId || "";
  const selfPhone = resolved?.phone || "";

  const items = await db.listSocialActivityFeed(activityId, 50);
  return {
    feed: items.map((item) => mapFeedItem(item, selfMemberId, selfPhone)),
    canPost: resolved
      ? await canInteractWithCommunity(activity, resolved.member, resolved.phone)
      : false,
  };
}

export async function postActivityFeed(
  activityId: string,
  phone: unknown,
  body: Record<string, unknown>,
  memberId?: unknown
) {
  await db.ensureSocialCommunityTables();
  const resolved = await resolveMember(phone, memberId);
  if ("error" in resolved) return resolved;

  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: "活动不存在", notFound: true };

  const enriched = await enrichAndSync(activity);
  const phase = enriched?.phase || activity.status;
  if (phase === "draft" || phase === "cancelled" || phase === "pending_review") {
    return { error: "活动暂未开放互动" };
  }

  const allowed = await canInteractWithCommunity(activity, resolved.member, resolved.phone);
  if (!allowed) {
    return { error: "报名后可发布活动动态" };
  }

  const content = String(body.content || "").trim();
  if (!content) return { error: "请输入动态内容" };
  if (content.length > 200) return { error: "动态内容不能超过 200 字" };

  const item = await db.insertSocialActivityFeed({
    activity_id: activityId,
    member_id: resolved.memberId,
    member_name: memberDisplayName(resolved.member),
    member_phone: memberPhoneFromResolved(resolved),
    content,
  });
  if (!item) return { error: "发布失败" };
  return { item: mapFeedItem(item, resolved.memberId, resolved.phone) };
}

export async function deleteActivityFeed(
  activityId: string,
  feedId: unknown,
  phone: unknown,
  memberId?: unknown
) {
  await db.ensureSocialCommunityTables();
  const resolved = await resolveMember(phone, memberId);
  if ("error" in resolved) return resolved;

  const id = parseInt(String(feedId), 10);
  if (!Number.isFinite(id)) return { error: "无效动态" };

  const item = await db.getSocialActivityFeedItem(activityId, id);
  if (!item) return { error: "动态不存在", notFound: true };

  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: "活动不存在", notFound: true };

  const isOwner = isActivityCreator(activity, resolved.member, resolved.phone);
  const isAuthor =
    (item.memberId && item.memberId === resolved.memberId) ||
    (normalizePhone(item.memberPhone) && normalizePhone(item.memberPhone) === normalizePhone(resolved.phone));

  if (!isOwner && !isAuthor) return { error: "无权删除该动态" };

  const deleted = await db.deleteSocialActivityFeed(activityId, id);
  return { ok: true, deleted };
}

export async function listActivityAlbum(activityId: string, phone?: unknown, memberId?: unknown) {
  await db.ensureSocialCommunityTables();
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: "活动不存在", notFound: true };

  const stored = String(activity.status || "");
  if (stored === "draft" || stored === "cancelled") {
    return { error: "活动不可查看", notFound: true };
  }

  const resolved = await tryResolveMember(phone, memberId);
  const selfMemberId = resolved?.memberId || "";
  const selfPhone = resolved?.phone || "";

  const enriched = await enrichAndSync(activity);
  const phase = enriched?.phase || activity.status;
  const canUpload =
    resolved &&
    (phase === "ongoing" || phase === "ended") &&
    (await canInteractWithCommunity(activity, resolved.member, resolved.phone));

  const items = await db.listSocialActivityAlbum(activityId, 60);
  return {
    photos: items.map((item) => mapAlbumItem(item, selfMemberId, selfPhone)),
    canUpload,
    phase,
  };
}

export async function uploadActivityAlbumPhoto(
  activityId: string,
  phone: unknown,
  file: { buffer: Buffer; mimetype?: string; size?: number } | undefined,
  body: Record<string, unknown>,
  memberId?: unknown
) {
  await db.ensureSocialCommunityTables();
  const resolved = await resolveMember(phone, memberId);
  if ("error" in resolved) return resolved;

  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: "活动不存在", notFound: true };

  const enriched = await enrichAndSync(activity);
  const phase = enriched?.phase || activity.status;
  if (phase !== "ongoing" && phase !== "ended") {
    return { error: "活动开始后才可上传影集照片" };
  }

  const allowed = await canInteractWithCommunity(activity, resolved.member, resolved.phone);
  if (!allowed) return { error: "报名后可上传影集照片" };

  const validation = imageStore.validateImageFile(file);
  if ("error" in validation) return validation;

  const count = await db.countSocialActivityAlbum(activityId);
  if (count >= imageStore.socialActivityAlbumLimits.maxPhotos) {
    return { error: `影集最多 ${imageStore.socialActivityAlbumLimits.maxPhotos} 张` };
  }

  const mime = validation.mime || String(file!.mimetype || "image/jpeg");
  const fileName = await imageStore.saveAlbumImageFile(activityId, file!.buffer, mime);
  const caption = String(body.caption || "").trim().slice(0, 100);

  const item = await db.insertSocialActivityAlbum({
    activity_id: activityId,
    member_id: resolved.memberId,
    member_name: memberDisplayName(resolved.member),
    member_phone: memberPhoneFromResolved(resolved),
    file_name: fileName,
    mime_type: mime,
    caption,
  });
  if (!item) return { error: "上传失败" };
  return { photo: mapAlbumItem(item, resolved.memberId, resolved.phone) };
}

export async function deleteActivityAlbumPhoto(
  activityId: string,
  albumId: unknown,
  phone: unknown,
  memberId?: unknown
) {
  await db.ensureSocialCommunityTables();
  const resolved = await resolveMember(phone, memberId);
  if ("error" in resolved) return resolved;

  const id = parseInt(String(albumId), 10);
  if (!Number.isFinite(id)) return { error: "无效照片" };

  const item = await db.getSocialActivityAlbumItem(activityId, id);
  if (!item) return { error: "照片不存在", notFound: true };

  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: "活动不存在", notFound: true };

  const isHost = isActivityCreator(activity, resolved.member, resolved.phone);
  const isAuthor =
    (item.memberId && item.memberId === resolved.memberId) ||
    (normalizePhone(item.memberPhone) && normalizePhone(item.memberPhone) === normalizePhone(resolved.phone));

  if (!isHost && !isAuthor) return { error: "无权删除该照片" };

  await imageStore.deleteAlbumImageFile(activityId, item.fileName);
  await db.deleteSocialActivityAlbum(activityId, id);
  return { ok: true };
}

function memberAvatarUrl(member: Member | null | undefined): string {
  const profile = (member?.profile || {}) as Record<string, unknown>;
  const raw = String(profile.avatarUrl || "").trim();
  if (!raw) return "";
  return raw.startsWith("/") ? raw : raw;
}

async function resolveContactPermission(
  activityId: unknown,
  viewerPhone: unknown,
  viewerMemberId: unknown,
  targetMemberId: string
) {
  const actId = String(activityId || "").trim();
  const targetId = String(targetMemberId || "").trim();
  if (!actId || !targetId) return { canViewPhone: false, contactPhone: "" };

  const activity = await db.getSocialActivity(actId);
  if (!activity) return { canViewPhone: false, contactPhone: "" };

  const resolved = await resolveMember(viewerPhone, viewerMemberId);
  if ("error" in resolved) return { canViewPhone: false, contactPhone: "" };

  const viewerPhoneNorm = normalizePhone(
    resolved.phone || (resolved.member.profile as Record<string, unknown>)?.phone
  );
  if (!isActivityCreator(activity, resolved.member, viewerPhoneNorm)) {
    return { canViewPhone: false, contactPhone: "" };
  }

  const reg = await db.getActivityRegistrationForMember(actId, targetId, "");
  if (!reg) return { canViewPhone: false, contactPhone: "" };

  const contactPhone = normalizePhone(reg.memberPhone);
  if (!/^1\d{10}$/.test(contactPhone)) return { canViewPhone: false, contactPhone: "" };
  return { canViewPhone: true, contactPhone };
}

export async function getHostProfile(
  hostMemberId: unknown,
  hostPhone?: unknown,
  req?: Request,
  viewerContext: {
    activityId?: unknown;
    viewerPhone?: unknown;
    viewerMemberId?: unknown;
  } = {}
) {
  const memberId = String(hostMemberId || "").trim();
  const phone = normalizePhone(hostPhone);

  let member: Member | null = null;
  let hostName = "";
  let hostId = memberId;

  if (memberId) {
    member = await db.findMemberById(memberId);
    const statsPreview = await db.getHostActivityStats(memberId, "");
    if (!member) {
      if (!statsPreview.activities.length) {
        return { error: "用户不存在", notFound: true };
      }
      hostName = statsPreview.activities[0]?.creatorName || `会员${memberId.slice(-4)}`;
      hostId = memberId;
    } else {
      hostName = memberDisplayName(member);
      hostId = member.memberId;
    }
  } else if (/^1\d{10}$/.test(phone)) {
    member = await db.findMemberByPhone(phone);
    const stats = await db.getHostActivityStats("", phone);
    const first = stats.activities[0];
    hostName = first?.creatorName || (member ? memberDisplayName(member) : `会员${phone.slice(-4)}`);
    hostId = member?.memberId || "";
  } else {
    return { error: "无效用户信息" };
  }

  const stats = await db.getHostActivityStats(
    hostId || member?.memberId || "",
    phone || normalizePhone((member?.profile as Record<string, unknown>)?.phone)
  );
  const activities = [];
  for (const row of stats.activities) {
    const enriched = await enrichAndSync(row, req);
    if (enriched) activities.push(enriched);
  }

  const profile = (member?.profile || {}) as Record<string, unknown>;
  const values = (member?.values || {}) as Record<string, unknown>;

  const activityCount = stats.activityCount;
  const hostTag =
    activityCount >= 5 ? "资深主理人" : activityCount >= 1 ? "活动主理人" : "煤球会员";

  const contact = await resolveContactPermission(
    viewerContext.activityId,
    viewerContext.viewerPhone,
    viewerContext.viewerMemberId,
    hostId || member?.memberId || ""
  );

  return {
    host: {
      memberId: hostId || member?.memberId || "",
      name: hostName || stats.activities[0]?.creatorName || "煤球会员",
      city: String(profile.city || values.city || ""),
      bio: String(values.personalityDesc || "").slice(0, 120),
      activityCount,
      totalParticipants: stats.totalParticipants,
      hostTag,
      avatarUrl: memberAvatarUrl(member),
      isHost: activityCount >= 1,
    },
    activities,
    canViewPhone: contact.canViewPhone,
    contactPhone: contact.canViewPhone ? contact.contactPhone : "",
  };
}

export async function listActivityFeedAdmin(activityId: string) {
  await db.ensureSocialCommunityTables();
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: "活动不存在", notFound: true };
  const items = await db.listSocialActivityFeed(activityId, 100);
  return {
    feed: items.map((item) => ({
      id: item.id,
      memberId: item.memberId,
      memberName: item.memberName,
      memberPhone: item.memberPhone,
      content: item.content,
      createdAt: item.createdAt,
    })),
    total: items.length,
  };
}

export async function listActivityAlbumAdmin(activityId: string) {
  await db.ensureSocialCommunityTables();
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: "活动不存在", notFound: true };
  const items = await db.listSocialActivityAlbum(activityId, 100);
  return {
    photos: items.map((item) => ({
      id: item.id,
      memberId: item.memberId,
      memberName: item.memberName,
      memberPhone: item.memberPhone,
      caption: item.caption,
      url: imageStore.albumPublicUrl(item.activityId, item.fileName),
      createdAt: item.createdAt,
    })),
    total: items.length,
  };
}

export async function deleteActivityFeedAdmin(activityId: string, feedId: unknown) {
  await db.ensureSocialCommunityTables();
  const id = parseInt(String(feedId), 10);
  if (!Number.isFinite(id)) return { error: "无效动态" };
  const item = await db.getSocialActivityFeedItem(activityId, id);
  if (!item) return { error: "动态不存在", notFound: true };
  await db.deleteSocialActivityFeed(activityId, id);
  return { ok: true, deleted: id };
}

export async function deleteActivityAlbumAdmin(activityId: string, albumId: unknown) {
  await db.ensureSocialCommunityTables();
  const id = parseInt(String(albumId), 10);
  if (!Number.isFinite(id)) return { error: "无效照片" };
  const item = await db.getSocialActivityAlbumItem(activityId, id);
  if (!item) return { error: "照片不存在", notFound: true };
  await imageStore.deleteAlbumImageFile(activityId, item.fileName);
  await db.deleteSocialActivityAlbum(activityId, id);
  return { ok: true, deleted: id };
}

export async function getHostProfileAdmin(hostMemberId: string, phone?: string) {
  return getHostProfile(hostMemberId, phone);
}
