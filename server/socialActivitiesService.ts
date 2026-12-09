import type { Request } from "express";
import type { Express } from "express";
import { query as pgQuery } from "./db.js";
import {
  CATEGORIES,
  DEFAULT_CATEGORY,
  listCategoriesPayload,
  validateCategory,
} from "./socialActivityCategories.js";
import * as db from "./memberSocialDb.js";
import type { Member, SocialActivity } from "./memberSocialDb.js";
import * as imageStore from "./socialActivityImageStore.js";
import {
  enrichRegistrationGroups,
  normalizeRegistrationGroupsInput,
  parseStoredRegistrationGroups,
  resolveRegistrationGroup,
  stripLegacyRegistrationGroupsMarker,
  type GroupPreviewMember,
} from "./registrationGroups.js";
import * as socialActivityHosts from "./socialActivityHostsService.js";

const MANUAL_STATUSES = new Set(["draft", "cancelled", "pending_review"]);
const TIME_STATUSES = new Set(["upcoming", "ongoing", "ended"]);

const STATUS_LABELS: Record<string, string> = {
  draft: "草稿",
  cancelled: "已取消",
  pending_review: "审核中",
  upcoming: "报名中",
  ongoing: "进行中",
  ended: "活动结束",
  open: "报名中",
  closed: "活动结束",
};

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

function parseDate(raw: unknown, fieldName: string): string | null | { error: string } {
  if (raw === null || raw === "") return null;
  const d = new Date(String(raw));
  if (Number.isNaN(d.getTime())) {
    return { error: `${fieldName} 格式无效` };
  }
  return d.toISOString();
}

function suggestActivityId(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const suffix = String(Math.floor(Math.random() * 900) + 100);
  return `SA${y}${m}${d}-${suffix}`;
}

function normalizeStoredStatus(raw: unknown): string {
  const s = String(raw || "").trim();
  if (s === "open") return "upcoming";
  if (s === "closed") return "ended";
  if (s === "published") return "upcoming";
  return s;
}

function computeTimeStatus(startAt: string, endAt: string | null, now = new Date()): string {
  const start = new Date(startAt);
  if (Number.isNaN(start.getTime())) return "upcoming";
  const t = now.getTime();
  if (t < start.getTime()) return "upcoming";
  if (endAt) {
    const end = new Date(endAt);
    if (!Number.isNaN(end.getTime()) && t >= end.getTime()) return "ended";
  }
  return "ongoing";
}

function resolveActivityState(activity: SocialActivity, now = new Date()) {
  const stored = normalizeStoredStatus(activity.status);
  if (MANUAL_STATUSES.has(stored)) {
    return {
      status: stored,
      statusLabel: STATUS_LABELS[stored],
      phase: stored,
      canRegister: false,
    };
  }
  const timeStatus = computeTimeStatus(activity.startAt, activity.endAt, now);
  return {
    status: timeStatus,
    statusLabel: STATUS_LABELS[timeStatus],
    phase: timeStatus,
    canRegister: timeStatus === "upcoming",
  };
}

async function syncActivityTimeStatus(activity: SocialActivity | null): Promise<SocialActivity | null> {
  if (!activity) return activity;
  const stored = normalizeStoredStatus(activity.status);
  if (MANUAL_STATUSES.has(stored)) return activity;
  const timeStatus = computeTimeStatus(activity.startAt, activity.endAt);
  if (stored !== timeStatus && TIME_STATUSES.has(timeStatus)) {
    await db.updateSocialActivity(activity.activityId, { status: timeStatus });
    activity.status = timeStatus;
  }
  return activity;
}

function enrichActivity(activity: SocialActivity | null, _req?: Request) {
  if (!activity) return null;
  const state = resolveActivityState(activity);
  const isFull =
    activity.maxParticipants > 0 && activity.registrationCount >= activity.maxParticipants;
  return {
    ...activity,
    status: state.status,
    statusLabel: state.statusLabel,
    phase: state.phase,
    canRegister: state.canRegister && !isFull,
    isFull,
    coverUrl: null as string | null,
    imageItems: [] as Array<{ index: number; url: string }>,
    imageUrls: [] as string[],
  };
}

async function attachActivityImages<T extends { activityId: string; coverImage?: string }>(
  activity: T
) {
  const images = await db.listSocialActivityImages(activity.activityId);
  const imageItems = images.map((img) => ({
    index: img.imageIndex,
    url: imageStore.publicImageUrl(activity.activityId, img.fileName),
  }));
  let coverUrl: string | null = imageItems[0]?.url || null;
  if (!coverUrl) {
    const legacy = String(activity.coverImage || "").trim();
    if (legacy.startsWith("/")) coverUrl = legacy;
  }
  return {
    ...activity,
    coverUrl,
    imageItems,
    imageUrls: imageItems.map((item) => item.url),
  };
}

async function syncActivityCoverFromImages(activityId: string) {
  const images = await db.listSocialActivityImages(activityId);
  if (!images.length) {
    await db.updateSocialActivity(activityId, { cover_image: "", cover_mime: "" });
    return;
  }
  const first = images[0];
  await db.updateSocialActivity(activityId, {
    cover_image: imageStore.publicImageUrl(activityId, first.fileName),
    cover_mime: first.mimeType,
  });
}

async function enrichAndSync(activity: SocialActivity | null, req?: Request) {
  const synced = await syncActivityTimeStatus(activity);
  const enriched = enrichActivity(synced, req);
  if (!enriched) return null;
  const withImages = await attachActivityImages(enriched);
  await db.ensureSocialRegistrationColumns();
  const groups = parseStoredRegistrationGroups(
    withImages.registrationGroups,
    withImages.description
  );
  const counts = await db.countRegistrationsByGroup(withImages.activityId);
  const membersByGroup = await db.listRegistrationMembersByGroup(withImages.activityId, 20);
  const previewMembersByGroup: Record<string, GroupPreviewMember[]> = {};
  for (const [gid, members] of Object.entries(membersByGroup)) {
    previewMembersByGroup[gid] = members.map((m) => ({
      memberId: m.memberId,
      memberName: m.memberName,
      avatarColor: m.avatarColor,
      avatarUrl: m.avatarUrl,
      checkedIn: m.checkedIn,
    }));
  }
  const registrationGroups = enrichRegistrationGroups(
    groups,
    counts,
    withImages.maxParticipants,
    withImages.registrationCount,
    previewMembersByGroup
  );
  return {
    ...withImages,
    registrationGroups,
    description: stripLegacyRegistrationGroupsMarker(withImages.description),
  };
}

async function resolveMemberByPhone(phone: unknown) {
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

async function resolveMemberById(memberId: unknown) {
  const id = String(memberId || "").trim();
  if (!id) {
    return { error: "请先登录会员账号" };
  }
  const member = await db.findMemberById(id);
  if (!member) {
    return { error: "未找到该会员，请先完成资料登记", notFound: true, memberId: id };
  }
  const profilePhone = normalizePhone(
    (member.profile as Record<string, unknown>)?.phone || ""
  );
  return {
    member,
    memberId: member.memberId,
    phone: /^1\d{10}$/.test(profilePhone) ? profilePhone : "",
  };
}

async function resolveMember(phone: unknown, memberId: unknown) {
  const id = String(memberId || "").trim();
  if (id) return resolveMemberById(id);
  return resolveMemberByPhone(phone);
}

function memberPhoneForRegistration(member: Member, fallbackPhone: string): string {
  const fromProfile = normalizePhone(
    (member.profile as Record<string, unknown>)?.phone || ""
  );
  if (/^1\d{10}$/.test(fromProfile)) return fromProfile;
  const fallback = normalizePhone(fallbackPhone);
  if (/^1\d{10}$/.test(fallback)) return fallback;
  return `mid:${String(member.memberId || "").trim()}`;
}

function resolvePublishStatus(
  body: Record<string, unknown>,
  partial: boolean,
  existing: SocialActivity | null,
  { admin = false }: { admin?: boolean } = {}
): string | undefined {
  if (body.status === undefined && partial) return undefined;
  const raw = String(
    body.status || (partial ? existing?.status : "upcoming") || "upcoming"
  ).trim();
  if (raw === "draft" || raw === "cancelled") return raw;
  if (raw === "published" || raw === "open") {
    if (!admin) {
      if (!partial) return "pending_review";
      if (existing && normalizeStoredStatus(existing.status) === "pending_review") {
        return "pending_review";
      }
    }
    const startAt = body.startAt ?? body.start_at ?? existing?.startAt;
    const endAt = body.endAt ?? body.end_at ?? existing?.endAt;
    return computeTimeStatus(String(startAt), endAt ? String(endAt) : null);
  }
  const normalized = normalizeStoredStatus(raw);
  if (MANUAL_STATUSES.has(normalized)) return normalized;
  if (TIME_STATUSES.has(normalized)) return normalized;
  return computeTimeStatus(
    String(body.startAt ?? body.start_at ?? existing?.startAt),
    body.endAt ?? body.end_at ? String(body.endAt ?? body.end_at) : existing?.endAt ?? null
  );
}

function validateActivityPayload(
  body: Record<string, unknown>,
  {
    partial = false,
    existing = null,
    admin = false,
  }: { partial?: boolean; existing?: SocialActivity | null; admin?: boolean } = {}
) {
  const patch: Record<string, unknown> = {};
  if (!partial || body.title !== undefined) {
    const title = String(body.title || "").trim();
    if (!title) return { error: "请填写活动标题" };
    patch.title = title;
  }
  if (!partial || body.description !== undefined) {
    patch.description = String(body.description || "").trim();
  }
  if (!partial || body.location !== undefined) {
    patch.location = String(body.location || "").trim();
  }
  if (!partial || body.category !== undefined) {
    const cat = validateCategory(body.category, { keepLegacy: partial });
    if (typeof cat === "object" && cat.error) return cat;
    patch.category = cat;
  }
  if (!partial || body.startAt !== undefined || body.start_at !== undefined) {
    const parsed = parseDate(body.startAt ?? body.start_at, "开始时间");
    if (parsed && typeof parsed === "object" && "error" in parsed) return parsed;
    if (!parsed) return { error: "请填写活动开始时间" };
    patch.start_at = parsed;
  }
  if (body.endAt !== undefined || body.end_at !== undefined) {
    const raw = body.endAt ?? body.end_at;
    if (raw === null || raw === "") {
      patch.end_at = null;
    } else {
      const parsed = parseDate(raw, "结束时间");
      if (parsed && typeof parsed === "object" && "error" in parsed) return parsed;
      patch.end_at = parsed;
    }
  }
  if (!partial || body.maxParticipants !== undefined || body.max_participants !== undefined) {
    const max = parseInt(String(body.maxParticipants ?? body.max_participants), 10);
    patch.max_participants = Number.isFinite(max) && max >= 0 ? max : 0;
  }
  const publishStatus = resolvePublishStatus(body, partial, existing, { admin });
  if (publishStatus !== undefined) {
    patch.status = publishStatus;
  }
  if (!partial || body.contactInfo !== undefined || body.contact_info !== undefined) {
    patch.contact_info = String(body.contactInfo ?? body.contact_info ?? "").trim();
  }
  if (!partial || body.creatorName !== undefined || body.creator_name !== undefined) {
    patch.creator_name = String(body.creatorName ?? body.creator_name ?? "").trim();
  }
  if (!partial || body.creatorPhone !== undefined || body.creator_phone !== undefined) {
    patch.creator_phone = normalizePhone(body.creatorPhone ?? body.creator_phone);
  }
  if (body.creatorMemberId !== undefined || body.creator_member_id !== undefined) {
    patch.creator_member_id =
      String(body.creatorMemberId ?? body.creator_member_id ?? "").trim() || null;
  }
  if (
    !partial ||
    body.registrationGroups !== undefined ||
    body.registration_groups !== undefined
  ) {
    const normalized = normalizeRegistrationGroupsInput(
      body.registrationGroups ?? body.registration_groups
    );
    if ("error" in normalized) return normalized;
    patch.registration_groups = normalized;
  }
  return { patch };
}

export function listCategories() {
  return listCategoriesPayload();
}

function resolveWhenFilter(when: unknown): {
  overlapAfter?: string;
  overlapBefore?: string;
} {
  const key = String(when || "all").trim().toLowerCase();
  if (!key || key === "all") return {};
  const now = new Date();
  if (key === "today") {
    const start = new Date(now);
    start.setHours(0, 0, 0, 0);
    const end = new Date(start);
    end.setDate(end.getDate() + 1);
    return { overlapAfter: start.toISOString(), overlapBefore: end.toISOString() };
  }
  if (key === "week") {
    const end = new Date(now.getTime() + 7 * 86400000);
    return { overlapAfter: now.toISOString(), overlapBefore: end.toISOString() };
  }
  if (key === "weekend") {
    const day = now.getDay();
    const satStart = new Date(now);
    satStart.setHours(0, 0, 0, 0);
    if (day === 0) satStart.setDate(satStart.getDate() - 1);
    else if (day !== 6) satStart.setDate(satStart.getDate() + (6 - day));
    const monEnd = new Date(satStart);
    monEnd.setDate(monEnd.getDate() + 2);
    if (day >= 1 && day <= 5 && now.getTime() >= monEnd.getTime()) {
      satStart.setDate(satStart.getDate() + 7);
      monEnd.setDate(monEnd.getDate() + 7);
    }
    return { overlapAfter: satStart.toISOString(), overlapBefore: monEnd.toISOString() };
  }
  return {};
}

function mapPreviewParticipants(
  rows: Array<{
    memberId?: string;
    memberName: string;
    avatarColor?: string;
    avatarUrl?: string;
  }>
) {
  return (rows || []).map((row) => ({
    memberId: row.memberId || "",
    memberName: row.memberName,
    avatarColor: row.avatarColor || "",
    avatarUrl: row.avatarUrl || "",
  }));
}

async function buildParticipantPreview(activityId: string, registrationCount = 0) {
  const previews = await db.listRegistrationPreviewsByActivityIds([activityId], 3);
  const rows = previews.get(activityId) || [];
  return {
    count: registrationCount,
    participants: mapPreviewParticipants(rows),
  };
}

async function attachParticipantPreviews<T extends { activityId: string; registrationCount?: number }>(
  activities: T[]
) {
  if (!activities.length) return activities;
  const previewMap = await db.listRegistrationPreviewsByActivityIds(
    activities.map((item) => item.activityId),
    3
  );
  return activities.map((item) => {
    const rows = previewMap.get(item.activityId) || [];
    return {
      ...item,
      participantPreview: {
        count: item.registrationCount || 0,
        participants: mapPreviewParticipants(rows),
      },
    };
  });
}

export async function listPublicActivities(
  opts: Record<string, unknown> = {},
  req?: Request
) {
  await db.ensureSocialRegistrationColumns();
  const page = Math.max(1, parseInt(String(opts.page), 10) || 1);
  const pageSize = Math.min(50, Math.max(1, parseInt(String(opts.pageSize), 10) || 20));
  const whenRange = resolveWhenFilter(opts.when);
  const sort = String(opts.sort || "soon").trim().toLowerCase() === "latest" ? "latest" : "soon";
  const result = await db.listSocialActivities({
    excludeDraftCancelled: true,
    excludeEnded: true,
    category: opts.category ? String(opts.category) : undefined,
    q: opts.q ? String(opts.q) : undefined,
    overlapAfter: whenRange.overlapAfter,
    overlapBefore: whenRange.overlapBefore,
    sort,
    limit: pageSize,
    offset: (page - 1) * pageSize,
  });
  const phone = normalizePhone(opts.phone);
  const memberId = String(opts.memberId || opts.member_id || "").trim();
  let viewer: Awaited<ReturnType<typeof resolveMember>> | null = null;
  if (memberId || /^1\d{10}$/.test(phone)) {
    const resolved = await resolveMember(phone, memberId);
    if (!("error" in resolved)) viewer = resolved;
  }
  let myRegistrationMap = new Map<string, unknown>();
  if (viewer) {
    const regs = await db.listSocialActivityRegistrationsByMemberId(viewer.memberId);
    myRegistrationMap = new Map(regs.map((r) => [r.activityId, r]));
  } else if (/^1\d{10}$/.test(phone)) {
    const regs = await db.listSocialActivityRegistrationsByPhone(phone);
    myRegistrationMap = new Map(regs.map((r) => [r.activityId, r]));
  }
  const activities = [];
  for (const row of result.activities) {
    const enriched = await enrichAndSync(row, req);
    activities.push({
      ...enriched,
      myRegistration: myRegistrationMap.get(enriched!.activityId) || null,
      isCreator: viewer
        ? isActivityCreator(row, viewer.member, viewer.phone)
        : false,
    });
  }
  const withPreviews = await attachParticipantPreviews(activities);
  return {
    activities: withPreviews,
    categories: CATEGORIES,
    total: result.total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(result.total / pageSize)),
  };
}

function enrichJoinedRow(row: Record<string, unknown>, req?: Request) {
  const state = resolveActivityState({
    status: String(row.activityStatus || ""),
    startAt: String(row.activityStartAt || ""),
    endAt: row.activityEndAt ? String(row.activityEndAt) : null,
  } as SocialActivity);
  return {
    ...row,
    phase: state.phase,
    status: row.status || "registered",
    activityStatus: state.status,
    statusLabel: state.statusLabel,
    canCancel: state.phase === "upcoming" && row.status === "registered",
  };
}

async function enrichJoinedRowWithImages(row: Record<string, unknown>, req?: Request) {
  const base = enrichJoinedRow(row, req);
  const activityId = String(row.activity_id || row.activityId || "").trim();
  if (!activityId) return base;
  return attachActivityImages({
    ...base,
    activityId,
    coverImage: String(row.activityCoverImage || row.cover_image || ""),
  });
}

function computeMemberActivityStats(joined: Array<{ status?: string; registrationCount?: number }>) {
  const rows = joined || [];
  const registered = rows.filter((j) => j.status === "registered");
  const eventsJoined = registered.length;
  const peopleMet = registered.reduce(
    (sum, item) => sum + Math.max(0, (item.registrationCount || 0) - 1),
    0
  );
  return { eventsJoined, peopleMet };
}

export async function getMemberOverview(phone: unknown, req?: Request, memberId?: unknown) {
  const resolved = await resolveMember(phone, memberId);
  if ("error" in resolved) return resolved;
  const { member, phone: normalized, memberId: mid } = resolved;
  const [publishedByMember, publishedByPhone, joinedRows] = await Promise.all([
    mid ? db.listSocialActivitiesByCreatorMemberId(mid) : Promise.resolve([]),
    /^1\d{10}$/.test(normalized)
      ? db.listSocialActivitiesByCreatorPhone(normalized)
      : Promise.resolve([]),
    mid
      ? db.listSocialActivityRegistrationsByMemberId(mid)
      : db.listSocialActivityRegistrationsByPhone(normalized),
  ]);
  const publishedMap = new Map<string, SocialActivity>();
  for (const row of [...publishedByMember, ...publishedByPhone]) {
    if (isActivityCreator(row, member, normalized)) {
      publishedMap.set(row.activityId, row);
    }
  }
  const publishedRows = Array.from(publishedMap.values());
  const published = [];
  for (const row of publishedRows) {
    published.push(await enrichAndSync(row, req));
  }
  const joined = [];
  for (const row of joinedRows) {
    joined.push(await enrichJoinedRowWithImages(row as Record<string, unknown>, req));
  }
  const stats = computeMemberActivityStats(
    joined as Array<{ status?: string; registrationCount?: number }>
  );
  return {
    memberId: member.memberId,
    memberName: memberDisplayName(member),
    phone: normalized,
    published,
    joined,
    stats,
    categories: CATEGORIES,
  };
}

export async function createActivityByPhone(
  phone: unknown,
  body: Record<string, unknown>,
  req?: Request,
  memberId?: unknown
) {
  const resolved = await resolveMember(phone, memberId || body?.memberId || body?.member_id);
  if ("error" in resolved) return resolved;
  const { member, phone: normalized } = resolved;
  const access = await socialActivityHosts.canCreateActivity({
    memberId: member.memberId,
    phone: normalized,
  });
  if (!access.canCreate) {
    return {
      error: "暂无发起活动权限，请联系平台开通主理人资格",
      code: "NOT_HOST",
    };
  }
  const validated = validateActivityPayload(body);
  if ("error" in validated) return validated;
  const activityId =
    String(body.activityId || body.activity_id || "").trim() || suggestActivityId();
  const existing = await db.getSocialActivity(activityId);
  if (existing) return { error: "活动 ID 已存在，请重试" };
  const regPhone = memberPhoneForRegistration(member, normalized);
  const activity = await db.insertSocialActivity({
    activity_id: activityId,
    ...validated.patch,
    status: "pending_review",
    creator_member_id: member.memberId,
    creator_name: validated.patch.creator_name || memberDisplayName(member),
    creator_phone: /^1\d{10}$/.test(normalized) ? normalized : regPhone,
    contact_info:
      validated.patch.contact_info ||
      (/^1\d{10}$/.test(normalized) ? normalized : regPhone),
  });
  return { activity: await enrichAndSync(activity, req) };
}

function isActivityCreator(
  activity: SocialActivity,
  member: Member,
  phone: string
): boolean {
  const mid = String(member.memberId || "").trim();
  const creatorMid = String(activity.creatorMemberId || "").trim();
  if (mid && creatorMid && mid === creatorMid) return true;

  const storedCreator = String(activity.creatorPhone || "").trim();
  if (storedCreator.startsWith("mid:") && storedCreator.slice(4) === mid) return true;
  if (storedCreator && mid && storedCreator === mid) return true;

  const normalized = normalizePhone(phone);
  const creatorPhone = normalizePhone(activity.creatorPhone);
  if (/^1\d{10}$/.test(normalized) && creatorPhone && normalized === creatorPhone) return true;

  return false;
}

export async function updateActivityByPhone(
  activityId: string,
  phone: unknown,
  body: Record<string, unknown>,
  req?: Request,
  memberId?: unknown
) {
  const resolved = await resolveMember(phone, memberId || body?.memberId || body?.member_id);
  if ("error" in resolved) return resolved;
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: "活动不存在", notFound: true };
  if (!isActivityCreator(activity, resolved.member, resolved.phone)) {
    return { error: "仅发起人可编辑该活动" };
  }
  const enriched = await enrichAndSync(activity, req);
  const phase = enriched!.phase || enriched!.status;
  if (phase !== "upcoming" && enriched!.status !== "pending_review") {
    return { error: "活动已开始或已结束，无法编辑" };
  }
  const validated = validateActivityPayload(body, { partial: true, existing: activity });
  if ("error" in validated) return validated;
  const updated = await db.updateSocialActivity(activityId, validated.patch);
  return { activity: await enrichAndSync(updated, req) };
}

export async function revokeActivityByPhone(
  activityId: string,
  phone: unknown,
  req?: Request,
  memberId?: unknown
) {
  const resolved = await resolveMember(phone, memberId);
  if ("error" in resolved) return resolved;
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: "活动不存在", notFound: true };
  if (!isActivityCreator(activity, resolved.member, resolved.phone)) {
    return { error: "仅发起人可取消该活动" };
  }
  const enriched = await enrichAndSync(activity, req);
  const phase = enriched!.phase || enriched!.status;
  if (phase !== "upcoming" && enriched!.status !== "pending_review") {
    return { error: "活动已开始或已结束，无法取消" };
  }
  const stored = normalizeStoredStatus(activity.status);
  if (stored === "cancelled") {
    return { error: "活动已取消" };
  }
  const updated = await db.updateSocialActivity(activityId, { status: "cancelled" });
  return { activity: await enrichAndSync(updated, req) };
}

export async function registerByPhone(
  activityId: string,
  phone: unknown,
  body: Record<string, unknown> = {},
  req?: Request,
  memberId?: unknown
) {
  const resolved = await resolveMember(phone, memberId || body?.memberId || body?.member_id);
  if ("error" in resolved) return resolved;
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: "活动不存在", notFound: true };
  const enriched = await enrichAndSync(activity, req);
  if (!enriched!.canRegister) {
    if (enriched!.status === "pending_review") return { error: "活动审核中，暂不可报名" };
    if (enriched!.phase === "ongoing") return { error: "活动已开始，无法报名" };
    if (enriched!.phase === "ended") return { error: "活动已结束，无法报名" };
    if (enriched!.status === "cancelled") return { error: "活动已取消，无法报名" };
    if (enriched!.isFull) return { error: "活动名额已满" };
    return { error: "当前不可报名" };
  }
  const { member, phone: normalized } = resolved;
  if (isActivityCreator(activity, member, normalized)) {
    return { error: "不能报名自己发布的活动" };
  }
  const groups = parseStoredRegistrationGroups(
    activity.registrationGroups,
    activity.description
  );
  const selected = resolveRegistrationGroup(
    groups,
    body.groupId ?? body.group_id ?? body.registrationGroupId
  );
  if (!selected) {
    return { error: groups.length > 1 ? "请选择报名分组" : "报名分组无效" };
  }
  const counts = await db.countRegistrationsByGroup(activityId);
  const groupCount = counts[selected.id] || 0;
  if (selected.maxParticipants > 0 && groupCount >= selected.maxParticipants) {
    return { error: `「${selected.name}」名额已满` };
  }
  const registration = await db.upsertSocialActivityRegistration({
    activity_id: activityId,
    member_id: member.memberId,
    member_name: memberDisplayName(member),
    member_phone: memberPhoneForRegistration(member, normalized),
    note: String(body.note || "").trim(),
    group_id: selected.id,
    group_name: selected.name,
  });
  const updated = await enrichAndSync(await db.getSocialActivity(activityId), req);
  return { registration, activity: updated };
}

export async function cancelRegistrationByPhone(
  activityId: string,
  phone: unknown,
  req?: Request,
  memberId?: unknown
) {
  const resolved = await resolveMember(phone, memberId);
  if ("error" in resolved) return resolved;
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: "活动不存在", notFound: true };
  const enriched = await enrichAndSync(activity, req);
  if (enriched!.phase !== "upcoming") {
    return { error: "活动已开始或已结束，无法取消报名" };
  }
  let registration = null;
  const mid = String(memberId || resolved.memberId || "").trim();
  if (mid) {
    registration = await db.cancelSocialActivityRegistrationByMemberId(activityId, mid);
  } else {
    registration = await db.cancelSocialActivityRegistration(activityId, resolved.phone);
  }
  if (!registration) return { error: "您尚未报名该活动" };
  const updated = await enrichAndSync(await db.getSocialActivity(activityId), req);
  return { registration, activity: updated };
}

export async function getPublicActivity(
  activityId: string,
  phone: unknown,
  req?: Request,
  memberId?: unknown
) {
  await db.ensureSocialRegistrationColumns();
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: "活动不存在", notFound: true };
  const stored = normalizeStoredStatus(activity.status);
  if (stored === "draft" || stored === "cancelled") {
    return { error: "活动不可查看", notFound: true };
  }
  const resolved = await resolveMember(phone, memberId);
  if (stored === "pending_review") {
    if (
      "error" in resolved ||
      !isActivityCreator(activity, resolved.member, resolved.phone)
    ) {
      return { error: "活动不可查看", notFound: true };
    }
  }
  const enriched = await enrichAndSync(activity, req);
  const id = String(memberId || "").trim();
  const normalized = normalizePhone(phone);
  let myRegistration = null;
  if (id) {
    const regs = await db.listSocialActivityRegistrationsByMemberId(id);
    myRegistration = regs.find((r) => r.activityId === activityId) || null;
  } else if (/^1\d{10}$/.test(normalized)) {
    const regs = await db.listSocialActivityRegistrationsByPhone(normalized);
    myRegistration = regs.find((r) => r.activityId === activityId) || null;
  }
  if (myRegistration && (myRegistration as { status?: string }).status !== "registered") {
    myRegistration = null;
  }

  const participantPreview = await buildParticipantPreview(
    activityId,
    activity.registrationCount || 0
  );

  let participants: ReturnType<typeof mapParticipantRows> | undefined;
  let canViewFullParticipants = false;
  if (!("error" in resolved)) {
    const allowed = await canViewActivityParticipants(
      activity,
      resolved.member,
      resolved.phone
    );
    canViewFullParticipants = allowed;
    if (allowed) {
      const rows = await db.listActivityRegistrations(activityId);
      const selfId = resolved.member.memberId;
      const selfPhone = memberPhoneForRegistration(resolved.member, resolved.phone);
      const isCreator = isActivityCreator(
        activity,
        resolved.member,
        resolved.phone
      );
      participants = mapParticipantRows(rows, selfId, selfPhone, isCreator);
    }
  }

  const isCreator =
    !("error" in resolved) &&
    isActivityCreator(activity, resolved.member, resolved.phone);

  const joinedOrOwner =
    !("error" in resolved) &&
    (isActivityCreator(activity, resolved.member, resolved.phone) || !!myRegistration);
  const contactInfo = joinedOrOwner ? activity.contactInfo || "" : "";
  const { contactInfo: _hidden, ...activityRest } = enriched!;

  return {
    activity: {
      ...activityRest,
      myRegistration,
      contactInfo,
      contactHidden: !joinedOrOwner && !!activity.contactInfo,
      canViewFullParticipants,
      canViewParticipantPhones: isCreator,
      canViewCheckInStatus: isCreator,
      isCreator,
    },
    participantPreview,
    ...(participants !== undefined ? { participants } : {}),
  };
}

export async function listPendingReviewActivities() {
  const result = await db.listSocialActivities({
    status: "pending_review",
    limit: 100,
    offset: 0,
  });
  const activities = [];
  for (const row of result.activities) {
    activities.push(await enrichAndSync(row));
  }
  return { activities, total: result.total };
}

export async function approveActivityReview(activityId: string, req?: Request) {
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: "活动不存在", notFound: true };
  if (normalizeStoredStatus(activity.status) !== "pending_review") {
    return { error: "活动不在待审核状态" };
  }
  const status = computeTimeStatus(activity.startAt, activity.endAt);
  const updated = await db.updateSocialActivity(activityId, { status });
  return { activity: await enrichAndSync(updated, req) };
}

export async function rejectActivityReview(activityId: string, req?: Request) {
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: "活动不存在", notFound: true };
  if (normalizeStoredStatus(activity.status) !== "pending_review") {
    return { error: "活动不在待审核状态" };
  }
  const updated = await db.updateSocialActivity(activityId, { status: "cancelled" });
  return { activity: await enrichAndSync(updated, req) };
}

export async function uploadActivityImageByPhone(
  activityId: string,
  phone: unknown,
  memberId: unknown,
  file: Express.Multer.File | undefined,
  fieldName: "image" | "cover" = "image"
) {
  await imageStore.ensureUploadRoot();
  const validated = imageStore.validateImageFile(file);
  if ("error" in validated) return validated;

  const resolved = await resolveMember(phone, memberId);
  if ("error" in resolved) return resolved;

  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: "活动不存在", notFound: true };
  if (!isActivityCreator(activity, resolved.member, resolved.phone)) {
    return { error: "仅发起人可上传活动图片" };
  }

  const count = await db.countSocialActivityImages(activityId);
  if (count >= imageStore.socialActivityImageLimits.maxImages) {
    return { error: `最多上传 ${imageStore.socialActivityImageLimits.maxImages} 张图片` };
  }

  const imageIndex = await db.getNextSocialActivityImageIndex(activityId);
  const mime = String(file!.mimetype || "image/jpeg");
  const fileName = await imageStore.saveActivityImageFile(
    activityId,
    imageIndex,
    file!.buffer,
    mime
  );
  const row = await db.insertSocialActivityImage({
    activity_id: activityId,
    image_index: imageIndex,
    file_name: fileName,
    mime_type: mime,
  });
  if (!row) return { error: "图片保存失败" };

  if (imageIndex === 1 || fieldName === "cover" || count === 0) {
    await syncActivityCoverFromImages(activityId);
  }

  const updated = await db.getSocialActivity(activityId);
  return {
    ok: true,
    image: {
      index: row.imageIndex,
      url: imageStore.publicImageUrl(activityId, row.fileName),
    },
    activity: await enrichAndSync(updated),
  };
}

export async function deleteActivityImageByPhone(
  activityId: string,
  imageIndex: unknown,
  phone: unknown,
  memberId: unknown,
  req?: Request
) {
  const resolved = await resolveMember(phone, memberId);
  if ("error" in resolved) return resolved;

  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: "活动不存在", notFound: true };
  if (!isActivityCreator(activity, resolved.member, resolved.phone)) {
    return { error: "仅发起人可删除活动图片" };
  }

  const idx = parseInt(String(imageIndex), 10);
  if (!Number.isFinite(idx) || idx < 1) return { error: "图片序号无效" };

  const row = await db.getSocialActivityImage(activityId, idx);
  if (!row) return { error: "图片不存在", notFound: true };

  await imageStore.deleteActivityImageFile(activityId, row.fileName);
  await db.deleteSocialActivityImage(activityId, idx);
  await syncActivityCoverFromImages(activityId);

  const updated = await db.getSocialActivity(activityId);
  return { ok: true, activity: await enrichAndSync(updated, req) };
}

export async function reorderActivityImagesByPhone(
  activityId: string,
  phone: unknown,
  memberId: unknown,
  orderedIndices: unknown,
  req?: Request
) {
  const resolved = await resolveMember(phone, memberId);
  if ("error" in resolved) return resolved;

  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: "活动不存在", notFound: true };
  if (!isActivityCreator(activity, resolved.member, resolved.phone)) {
    return { error: "仅发起人可调整图片顺序" };
  }

  const raw = Array.isArray(orderedIndices)
    ? orderedIndices
    : Array.isArray((orderedIndices as { indices?: unknown })?.indices)
      ? (orderedIndices as { indices: unknown[] }).indices
      : [];
  const indices = raw
    .map((n) => parseInt(String(n), 10))
    .filter((n) => Number.isFinite(n) && n >= 1);
  if (!indices.length) return { error: "请提供图片顺序" };

  try {
    await db.reorderSocialActivityImages(activityId, indices);
  } catch (e) {
    const msg = e instanceof Error ? e.message : "图片顺序无效";
    return { error: msg };
  }

  await syncActivityCoverFromImages(activityId);
  const updated = await db.getSocialActivity(activityId);
  return { ok: true, activity: await enrichAndSync(updated, req) };
}

async function canViewActivityParticipants(
  activity: SocialActivity,
  member: Member,
  phone: string
): Promise<boolean> {
  if (isActivityCreator(activity, member, phone)) return true;
  const regPhone = memberPhoneForRegistration(member, phone);
  const reg = await db.getActivityRegistrationForMember(
    activity.activityId,
    member.memberId,
    regPhone
  );
  return !!reg;
}

type RegistrationRow = Awaited<
  ReturnType<typeof db.listActivityRegistrations>
>[number];

function mapParticipantRows(
  rows: RegistrationRow[],
  selfId: string,
  selfPhone: string,
  isCreator: boolean
) {
  return rows.map((p) => ({
    memberId: p.memberId,
    memberName: p.memberName,
    memberPhone: isCreator ? p.memberPhone : "",
    groupId: p.groupId || "",
    groupName: p.groupName || "",
    avatarColor: p.avatarColor || "",
    avatarUrl: p.avatarUrl || "",
    checkedIn: isCreator ? !!p.checkedInAt : false,
    checkedInAt: isCreator ? p.checkedInAt : null,
    isSelf:
      (p.memberId && p.memberId === selfId) ||
      normalizePhone(p.memberPhone) === normalizePhone(selfPhone),
  }));
}

export async function listActivityParticipants(
  activityId: string,
  phone: unknown,
  memberId?: unknown
) {
  await db.ensureSocialRegistrationColumns();
  const resolved = await resolveMember(phone, memberId);
  if ("error" in resolved) return resolved;
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: "活动不存在", notFound: true };
  const allowed = await canViewActivityParticipants(
    activity,
    resolved.member,
    resolved.phone
  );
  if (!allowed) {
    return { error: "仅发起人或已报名成员可查看报名人员" };
  }
  const participants = await db.listActivityRegistrations(activityId);
  const selfId = resolved.member.memberId;
  const selfPhone = memberPhoneForRegistration(resolved.member, resolved.phone);
  const isCreator = isActivityCreator(activity, resolved.member, resolved.phone);
  return {
    ok: true,
    activityId,
    canViewParticipantPhones: isCreator,
    canViewCheckInStatus: isCreator,
    participants: mapParticipantRows(participants, selfId, selfPhone, isCreator),
  };
}

export async function confirmActivityCheckInByPhone(
  activityId: string,
  phone: unknown,
  memberId?: unknown,
  req?: Request
) {
  await db.ensureSocialRegistrationColumns();
  const resolved = await resolveMember(phone, memberId);
  if ("error" in resolved) return resolved;
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: "活动不存在", notFound: true };
  const enriched = await enrichAndSync(activity, req);
  if (enriched!.phase !== "ongoing") {
    if (enriched!.phase === "ended") return { error: "活动已结束，无法确认到场" };
    if (enriched!.phase === "upcoming") return { error: "活动尚未开始" };
    return { error: "当前不可确认到场" };
  }
  const regPhone = memberPhoneForRegistration(resolved.member, resolved.phone);
  const existing = await db.getActivityRegistrationForMember(
    activityId,
    resolved.member.memberId,
    regPhone
  );
  if (!existing) {
    return { error: "您尚未报名该活动" };
  }
  if (existing.checkedInAt) {
    return { ok: true, alreadyCheckedIn: true, registration: existing };
  }
  const registration = await db.confirmActivityCheckIn(
    activityId,
    resolved.member.memberId,
    regPhone
  );
  if (!registration) return { error: "确认到场失败" };
  return { ok: true, registration };
}

export async function listAdminActivities(opts: Record<string, unknown> = {}, req?: Request) {
  const page = Math.max(1, parseInt(String(opts.page), 10) || 1);
  const pageSize = Math.min(100, Math.max(1, parseInt(String(opts.pageSize), 10) || 20));
  const when = resolveWhenFilter(opts.when);
  const sort =
    String(opts.sort || "latest").trim().toLowerCase() === "soon" ? "soon" : "latest";
  const result = await db.listSocialActivities({
    status: opts.status ? String(opts.status) : undefined,
    category: opts.category ? String(opts.category) : undefined,
    q: opts.q ? String(opts.q) : undefined,
    overlapAfter: when.overlapAfter,
    overlapBefore: when.overlapBefore,
    sort,
    limit: pageSize,
    offset: (page - 1) * pageSize,
  });
  const activities = [];
  for (const row of result.activities) {
    const enriched = await enrichAndSync(row, req);
    if (enriched) activities.push(enriched);
  }
  return {
    activities,
    categories: CATEGORIES,
    total: result.total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(result.total / pageSize)),
  };
}

export async function getAdminActivity(activityId: string, req?: Request) {
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: "活动不存在", notFound: true };
  const registrations = await db.listActivityRegistrations(activityId);
  return {
    activity: await enrichAndSync(activity, req),
    registrations,
    categories: CATEGORIES,
  };
}

export async function createAdminActivity(body: Record<string, unknown>, req?: Request) {
  const validated = validateActivityPayload(body, { admin: true });
  if ("error" in validated) return validated;
  const activityId =
    String(body.activityId || body.activity_id || "").trim() || suggestActivityId();
  const existing = await db.getSocialActivity(activityId);
  if (existing) return { error: "活动 ID 已存在" };
  let creatorMemberId = (validated.patch.creator_member_id as string) || null;
  let creatorName = String(validated.patch.creator_name || "");
  let creatorPhone = String(validated.patch.creator_phone || "");
  if (creatorPhone && /^1\d{10}$/.test(creatorPhone)) {
    const member = await db.findMemberByPhone(creatorPhone);
    if (member) {
      creatorMemberId = creatorMemberId || member.memberId;
      if (!creatorName) creatorName = memberDisplayName(member);
    }
  }
  const activity = await db.insertSocialActivity({
    activity_id: activityId,
    ...validated.patch,
    status:
      validated.patch.status ||
      computeTimeStatus(
        String(validated.patch.start_at),
        validated.patch.end_at ? String(validated.patch.end_at) : null
      ),
    creator_member_id: creatorMemberId,
    creator_name: creatorName,
    creator_phone: creatorPhone,
  });
  return { activity: await enrichAndSync(activity, req) };
}

export async function updateAdminActivity(
  activityId: string,
  body: Record<string, unknown>,
  req?: Request
) {
  const existing = await db.getSocialActivity(activityId);
  if (!existing) return { error: "活动不存在", notFound: true };
  const validated = validateActivityPayload(body, { partial: true, existing, admin: true });
  if ("error" in validated) return validated;
  if (!Object.keys(validated.patch).length) {
    return { activity: await enrichAndSync(existing, req) };
  }
  const activity = await db.updateSocialActivity(activityId, validated.patch);
  return { activity: await enrichAndSync(activity, req) };
}

export async function deleteAdminActivity(activityId: string) {
  const existing = await db.getSocialActivity(activityId);
  if (!existing) return { error: "活动不存在", notFound: true };
  const images = await db.listSocialActivityImages(activityId);
  for (const img of images) {
    await imageStore.deleteActivityImageFile(activityId, img.fileName);
  }
  await db.deleteSocialActivity(activityId);
  return { ok: true };
}

export async function uploadCoverAdmin(
  activityId: string,
  file: Express.Multer.File | undefined,
  req?: Request
) {
  await imageStore.ensureUploadRoot();
  const validated = imageStore.validateImageFile(file);
  if ("error" in validated) return validated;
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: "活动不存在", notFound: true };
  const imageIndex = 1;
  const mime = String(file!.mimetype || "image/jpeg");
  const fileName = await imageStore.saveActivityImageFile(
    activityId,
    imageIndex,
    file!.buffer,
    mime
  );
  const existing = await db.getSocialActivityImage(activityId, imageIndex);
  if (!existing) {
    await db.insertSocialActivityImage({
      activity_id: activityId,
      image_index: imageIndex,
      file_name: fileName,
      mime_type: mime,
    });
  }
  await syncActivityCoverFromImages(activityId);
  const updated = await db.getSocialActivity(activityId);
  return { activity: await enrichAndSync(updated, req) };
}

export async function adminConfirmCheckIn(
  activityId: string,
  memberPhone: unknown,
  memberId?: unknown
) {
  await db.ensureSocialRegistrationColumns();
  const activity = await db.getSocialActivity(activityId);
  if (!activity) return { error: "活动不存在", notFound: true };
  const phone = normalizePhone(memberPhone);
  const mid = String(memberId || "").trim();
  let registration = null;
  if (mid) {
    registration = await db.confirmActivityCheckIn(activityId, mid, phone || `mid:${mid}`);
  } else if (/^1\d{10}$/.test(phone)) {
    const member = await db.findMemberByPhone(phone);
    registration = await db.confirmActivityCheckIn(
      activityId,
      member?.memberId || "",
      phone
    );
  } else {
    return { error: "请提供有效手机号" };
  }
  if (!registration) return { error: "未找到报名记录" };
  return { ok: true, registration };
}

export async function getAdminActivityStats() {
  const [totalRow, pendingRow, todayRow, regRow] = await Promise.all([
    pgQuery<{ total: number }>(`SELECT COUNT(*)::int AS total FROM social_activities`),
    pgQuery<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM social_activities WHERE status = 'pending_review'`
    ),
    pgQuery<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM social_activities
       WHERE start_at >= date_trunc('day', NOW()) AND start_at < date_trunc('day', NOW()) + interval '1 day'`
    ),
    pgQuery<{ total: number }>(
      `SELECT COUNT(*)::int AS total FROM social_activity_registrations WHERE status = 'registered'`
    ),
  ]);
  return {
    totalActivities: totalRow.rows[0]?.total || 0,
    pendingReview: pendingRow.rows[0]?.total || 0,
    todayActivities: todayRow.rows[0]?.total || 0,
    totalRegistrations: regRow.rows[0]?.total || 0,
  };
}

export { DEFAULT_CATEGORY, CATEGORIES, enrichAndSync };
