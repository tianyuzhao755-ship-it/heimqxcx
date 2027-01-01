const { toAbsoluteUrl } = require("./media-url");
const { parseLocationGeo, buildMapMarkers } = require("./location");
const theme = require("./theme");
const { ensurePrivacyAuthorize } = require("./location");

const STATUS_LABELS = {
  draft: "草稿",
  cancelled: "已取消",
  pending_review: "审核中",
  upcoming: "即将开始",
  ongoing: "进行中",
  ended: "精彩回顾",
  open: "即将开始",
  closed: "精彩回顾"
};

/** 与后端 social-activity-categories.js 保持一致 */
const DEFAULT_CATEGORY = "饭搭子";

const DEFAULT_CATEGORIES = [
  "饭搭子",
  "微醺酒局",
  "咖啡下午茶",
  "户外露营",
  "运动健身",
  "剧本杀桌游",
  "看展打卡",
  "音乐Live",
  "电影观影",
  "KTV嗨唱",
  "City Walk",
  "宠物社交",
  "读书会",
  "交友脱单",
  "其他"
];

const DEFAULT_COVER = "/assets/coal-main.jpg";

const FALLBACK_COVERS = {
  饭搭子: DEFAULT_COVER,
  微醺酒局: DEFAULT_COVER,
  咖啡下午茶: DEFAULT_COVER,
  户外露营: DEFAULT_COVER,
  运动健身: DEFAULT_COVER,
  剧本杀桌游: DEFAULT_COVER,
  看展打卡: DEFAULT_COVER,
  音乐Live: DEFAULT_COVER,
  电影观影: DEFAULT_COVER,
  "KTV嗨唱": DEFAULT_COVER,
  "City Walk": DEFAULT_COVER,
  宠物社交: DEFAULT_COVER,
  读书会: DEFAULT_COVER,
  交友脱单: DEFAULT_COVER,
  其他: DEFAULT_COVER,
  // 旧分类封面兼容
  线下聚会: DEFAULT_COVER,
  户外运动: DEFAULT_COVER,
  咖啡聊天: DEFAULT_COVER,
  桌游电竞: DEFAULT_COVER,
  兴趣交友: DEFAULT_COVER
};

function formatDateTime(iso) {
  if (!iso) return "待定";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "待定";
  const pad = (n) => String(n).padStart(2, "0");
  const week = ["日", "一", "二", "三", "四", "五", "六"][d.getDay()];
  return `${pad(d.getMonth() + 1)}.${pad(d.getDate())} 周${week} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatListScheduleDate(iso) {
  if (!iso) return "时间待定";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "时间待定";
  const pad = (n) => String(n).padStart(2, "0");
  const time = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const now = new Date();
  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);
  const targetStart = new Date(d);
  targetStart.setHours(0, 0, 0, 0);
  const dayDiff = Math.round((targetStart - todayStart) / 86400000);
  if (dayDiff === 0) return `今天 ${time}`;
  if (dayDiff === 1) return `明天 ${time}`;
  if (dayDiff === 2) return `后天 ${time}`;
  const week = ["日", "一", "二", "三", "四", "五", "六"][d.getDay()];
  if (dayDiff > 0 && dayDiff < 7) return `周${week} ${time}`;
  return `${pad(d.getMonth() + 1)}.${pad(d.getDate())} 周${week} ${time}`;
}

function formatListDateBadge(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const todayStart = new Date(now);
  todayStart.setHours(0, 0, 0, 0);
  const targetStart = new Date(d);
  targetStart.setHours(0, 0, 0, 0);
  const dayDiff = Math.round((targetStart - todayStart) / 86400000);
  if (dayDiff === 0) return "今天";
  if (dayDiff === 1) return "明天";
  if (dayDiff === 2) return "后天";
  const week = ["日", "一", "二", "三", "四", "五", "六"][d.getDay()];
  if (dayDiff > 0 && dayDiff < 7) return `周${week}`;
  return `${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}`;
}

function hostDisplayName(activity) {
  const name = String(activity.creatorName || "").trim();
  if (name) return name;
  return "煤球主理人";
}

function buildParticipantPreview(activity) {
  const existing = activity && activity.participantPreview;
  if (existing && Array.isArray(existing.participants) && existing.participants.length) {
    return existing;
  }
  const groups = parseRegistrationGroupsFromActivity(activity || {});
  const seen = new Set();
  const participants = [];
  groups.forEach((g) => {
    (g.previewMembers || []).forEach((m) => {
      const key = String(m.memberId || m.memberName || "");
      if (!key || seen.has(key)) return;
      seen.add(key);
      participants.push({
        memberId: m.memberId,
        memberName: m.memberName,
        avatarColor: m.avatarColor,
        avatarUrl: m.avatarUrl
      });
    });
  });
  const count = activity.registrationCount || participants.length;
  return { count, participants: participants.slice(0, 5) };
}

function statusLabel(activity) {
  return activity.statusLabel || STATUS_LABELS[activity.status] || activity.status || "—";
}

function capacityLabel(activity) {
  const count = activity.registrationCount || 0;
  const max = activity.maxParticipants || 0;
  if (max > 0) return `${count}/${max} 人`;
  return `${count} 人报名`;
}

function spotsLeftLabel(activity) {
  const count = activity.registrationCount || 0;
  const max = activity.maxParticipants || 0;
  if (max > 0 && count < max) {
    const left = max - count;
    return left <= 3 ? `仅剩 ${left} 席` : `还剩 ${left} 席`;
  }
  return "";
}

function descriptionSnippet(text, maxLen) {
  const raw = String(text || "").trim().replace(/\s+/g, " ");
  if (!raw) return "";
  const limit = maxLen || 48;
  return raw.length > limit ? `${raw.slice(0, limit)}…` : raw;
}

function mapPreviewAvatars(preview, themeModule) {
  const themeRef = themeModule || theme;
  const list = (preview && preview.participants) || [];
  return list.map((item, index) => {
    const color = themeRef.normalizeColor(item.avatarColor || themeRef.DEFAULT_COLOR);
    const remote = toAbsoluteUrl(item.avatarUrl || "");
    return {
      key: item.memberId || `preview-${index}`,
      name: item.memberName || "煤",
      letter: (item.memberName && String(item.memberName).trim()[0]) || "煤",
      avatar: remote || themeRef.getCoalBallImage(color)
    };
  });
}

function urlFileKey(url) {
  const s = String(url || "").split("?")[0];
  const parts = s.split("/");
  return parts[parts.length - 1] || "img";
}

function imageItemIndex(item) {
  if (!item) return 0;
  const n = Number(item.index != null ? item.index : item.imageIndex);
  return Number.isFinite(n) ? n : 0;
}

function sortImageItems(items) {
  return (items || []).slice().sort((a, b) => imageItemIndex(a) - imageItemIndex(b));
}

function activityImageUrls(activity, opts) {
  const items = sortImageItems(activity.imageItems);
  let urls = [];
  if (items.length) {
    urls = items.map((item) => toAbsoluteUrl(item.url)).filter(Boolean);
  } else {
    urls = (activity.imageUrls || []).map((url) => toAbsoluteUrl(url)).filter(Boolean);
    if (!urls.length && activity.coverUrl) urls = [toAbsoluteUrl(activity.coverUrl)];
    if (!urls.length && activity.coverImage) urls = [toAbsoluteUrl(activity.coverImage)];
  }
  return urls.map((url) => appendCoverVersion(url, activity, opts));
}

function appendCoverVersion(url, activity, opts) {
  const base = String(url || "").trim();
  if (!base || base.startsWith("/assets/")) return base;
  const version =
    (opts && opts.coverVersion) ||
    (activity && (activity.coverVersion || activity.updatedAt || activity.coverImage)) ||
    "";
  if (!version) return base;
  const sep = base.includes("?") ? "&" : "?";
  return `${base}${sep}cv=${encodeURIComponent(String(version))}`;
}

function coverUrl(activity, opts) {
  const urls = activityImageUrls(activity, opts);
  let raw = urls.length ? urls[0] : "";
  if (!raw && activity && activity.coverUrl) raw = toAbsoluteUrl(activity.coverUrl);
  if (!raw && activity && activity.coverImage) raw = toAbsoluteUrl(activity.coverImage);
  if (!raw) {
    return FALLBACK_COVERS[(activity && activity.category) || "其他"] || FALLBACK_COVERS["其他"];
  }
  return appendCoverVersion(raw, activity, opts);
}

function mapActivityImagesForEdit(activity) {
  const activityId = (activity && activity.activityId) || "act";
  const version = (activity && (activity.updatedAt || activity.coverVersion)) || "";
  const items = sortImageItems(activity.imageItems);
  if (items.length) {
    return items.map((item, idx) => {
      const src = toAbsoluteUrl(item.url);
      const index = imageItemIndex(item);
      return {
        key: `img-${activityId}-${index}-${urlFileKey(src)}-${version || idx}`,
        src,
        local: false,
        imageIndex: index
      };
    });
  }
  return activityImageUrls(activity).map((src, idx) => ({
    key: `img-${activityId}-${idx + 1}-${urlFileKey(src)}-${version || idx}`,
    src,
    local: false,
    imageIndex: idx + 1
  }));
}

function mapActivityToForm(activity) {
  const geo = parseLocationGeo(activity.location || "");
  let locationName = geo.locationDisplay || "";
  let locationAddress = "";
  if (locationName.includes(" · ")) {
    const parts = locationName.split(" · ");
    locationName = parts[0];
    locationAddress = parts.slice(1).join(" · ");
  }
  const patch = {
    title: activity.title || "",
    category: activity.category || DEFAULT_CATEGORY,
    description: activity.description || "",
    contactInfo: activity.contactInfo || "",
    maxCount: activity.maxParticipants || 0,
    startDate: toPickerDate(activity.startAt),
    startTime: toPickerTime(activity.startAt),
    endDate: activity.endAt ? toPickerDate(activity.endAt) : "",
    endTime: activity.endAt ? toPickerTime(activity.endAt) : "15:00",
    images: mapActivityImagesForEdit(activity)
  };
  if (geo.hasMap) {
    Object.assign(patch, {
      locationName,
      locationAddress,
      latitude: geo.latitude,
      longitude: geo.longitude,
      hasLocation: true,
      locationMarkers: buildMapMarkers(geo.latitude, geo.longitude, activity.activityId || 1)
    });
  }
  return patch;
}

function normalizePhoneDigits(phone) {
  return String(phone || "")
    .replace(/\s/g, "")
    .replace(/\D/g, "");
}

function isActivityOwner(activity, memberId, phone) {
  const mid = String(memberId || "").trim();
  if (!mid && !phone) return false;

  const creatorMid = String(activity.creatorMemberId || "").trim();
  if (mid && creatorMid && mid === creatorMid) return true;

  const storedCreator = String(activity.creatorPhone || "").trim();
  if (storedCreator.startsWith("mid:") && mid && storedCreator.slice(4) === mid) return true;
  if (mid && storedCreator && storedCreator === mid) return true;

  const normalized = normalizePhoneDigits(phone);
  const creatorPhone = normalizePhoneDigits(activity.creatorPhone);
  if (/^1\d{10}$/.test(normalized) && creatorPhone && normalized === creatorPhone) return true;

  if (activity.isCreator !== undefined) return !!activity.isCreator;
  return false;
}

/** 仅活动开始前可报名/取消 */
function resolveRegistrationState(activity, opts) {
  opts = opts || {};
  const joined = !!opts.joined;
  const isOwner = isActivityOwner(activity, opts.memberId, opts.phone);
  const now = Date.now();
  const startMs = activity.startAt ? new Date(activity.startAt).getTime() : NaN;
  const endMs = activity.endAt ? new Date(activity.endAt).getTime() : NaN;
  const stored = String(activity.status || activity.phase || "").trim();
  const blocked = stored === "cancelled" || stored === "draft";
  const pendingReview = stored === "pending_review";

  if (pendingReview) {
    return {
      phase: "pending_review",
      statusLabel: STATUS_LABELS.pending_review,
      beforeStart: Number.isFinite(startMs) ? now < startMs : true,
      isOwner,
      canEdit: isOwner,
      canCancelActivity: isOwner,
      canRegister: false,
    canCancel: false,
    registrationClosedReason: "活动审核中，暂未开放报名",
    checkedIn: false,
    canCheckIn: false
  };
  }

  let phase = stored || "upcoming";
  let beforeStart = true;

  if (Number.isFinite(startMs)) {
    if (now < startMs) {
      phase = blocked ? stored : "upcoming";
      beforeStart = true;
    } else if (Number.isFinite(endMs) && now >= endMs) {
      phase = "ended";
      beforeStart = false;
    } else {
      phase = "ongoing";
      beforeStart = false;
    }
  }

  const isFull = !!activity.isFull;
  const serverAllowsRegister = activity.canRegister !== false && !blocked && !isFull;
  const checkedIn = !!(activity.checkedIn || activity.checkedInAt);
  const canCheckIn = joined && phase === "ongoing" && !checkedIn && !blocked;

  return {
    phase,
    statusLabel: STATUS_LABELS[phase] || activity.statusLabel || phase,
    beforeStart,
    isOwner,
    canEdit: isOwner && beforeStart && !blocked,
    canCancelActivity: isOwner && beforeStart && !blocked,
    canRegister: !isOwner && !joined && beforeStart && serverAllowsRegister,
    canCancel: !isOwner && joined && beforeStart && !blocked,
    checkedIn,
    canCheckIn,
    registrationClosedReason: beforeStart
      ? ""
      : phase === "ended"
        ? "活动已结束"
        : "活动已开始，无法报名或取消"
  };
}

function mapActivityForList(activity, opts) {
  opts = opts || {};
  const joined = !!(activity.myRegistration && activity.myRegistration.status === "registered");
  const pendingPayment = !!(
    activity.myRegistration && activity.myRegistration.status === "pending_payment"
  );
  const geo = parseLocationGeo(activity.location || "");
  const checkedIn = !!(
    activity.checkedIn ||
    activity.checkedInAt ||
    (activity.myRegistration && activity.myRegistration.checkedInAt)
  );
  const reg = resolveRegistrationState(
    { ...activity, checkedIn, isCreator: activity.isCreator },
    {
    joined: joined || pendingPayment,
    memberId: opts.memberId,
    phone: opts.phone
  }
  );
  const feeSummary = activityFeeSummary(activity);
  const preview = buildParticipantPreview(activity);
  const previewAvatars = mapPreviewAvatars(preview, opts.themeModule);
  const regCount = activity.registrationCount || preview.count || 0;
  const participationType = activity.participationType || "voting";
  const participantCount = activity.participantCount || 0;
  const voteCount = activity.voteCount || 0;
  const vote = activity.vote || null;
  const isHistory = reg.phase === "ended";
  return {
    activityId: activity.activityId,
    title: activity.title || "",
    category: activity.category || DEFAULT_CATEGORY,
    description: stripRegistrationGroupsMarker(activity.description || ""),
    location: activity.location || "",
    locationDisplay: geo.locationDisplay || activity.location || "",
    latitude: geo.latitude,
    longitude: geo.longitude,
    hasMap: geo.hasMap,
    mapMarkers: geo.hasMap ? buildMapMarkers(geo.latitude, geo.longitude, activity.activityId) : [],
    distanceText: "",
    distanceKm: null,
    startAt: activity.startAt,
    endAt: activity.endAt,
    date: formatDateTime(activity.startAt),
    scheduleText: formatListScheduleDate(activity.startAt),
    dateBadge: formatListDateBadge(activity.startAt),
    dateRange: activity.endAt
      ? `${formatDateTime(activity.startAt)} – ${formatDateTime(activity.endAt)}`
      : formatDateTime(activity.startAt),
    capacity: capacityLabel(activity),
    registrationCount: activity.registrationCount || 0,
    maxParticipants: activity.maxParticipants || 0,
    status: reg.phase,
    statusLabel: reg.statusLabel,
    phase: reg.phase,
    beforeStart: reg.beforeStart,
    canRegister: reg.canRegister,
    canCancel: reg.canCancel,
    checkedIn: reg.checkedIn,
    canCheckIn: reg.canCheckIn,
    registrationClosedReason: reg.registrationClosedReason,
    isFull: !!activity.isFull,
    joined,
    pendingPayment,
    isPaidActivity: feeSummary.isPaid,
    feeBadge: feeSummary.feeBadge,
    feeFen: activity.myRegistration ? activity.myRegistration.feeFen || 0 : 0,
    feeYuan: activity.myRegistration
      ? activity.myRegistration.feeYuan || (activity.myRegistration.feeFen || 0) / 100
      : feeSummary.minFeeYuan || 0,
    feeText: activity.myRegistration
      ? formatFeeText(activity.myRegistration.feeYuan || (activity.myRegistration.feeFen || 0) / 100)
      : feeSummary.feeText,
    registerCtaText: feeSummary.registerCtaText,
    myRegistration: activity.myRegistration || null,
    creatorMemberId: activity.creatorMemberId || "",
    creatorName: activity.creatorName || "",
    creatorPhone: activity.creatorPhone || "",
    createdAt: activity.createdAt,
    hostName: hostDisplayName(activity),
    hostInitial: (hostDisplayName(activity)[0] || "主"),
    isOwner: reg.isOwner,
    canEdit: reg.canEdit,
    canCancelActivity: reg.canCancelActivity,
    image: coverUrl(activity, opts),
    imageUrls: activityImageUrls(activity, opts),
    imageItems: sortImageItems(activity.imageItems),
    contactInfo: activity.contactInfo || "",
    contactHidden: !!activity.contactHidden,
    canViewFullParticipants: !!activity.canViewFullParticipants,
    canViewParticipantPhones:
      activity.canViewParticipantPhones !== undefined
        ? !!activity.canViewParticipantPhones
        : !!activity.isOwner,
    canViewCheckInStatus:
      activity.canViewCheckInStatus !== undefined
        ? !!activity.canViewCheckInStatus
        : !!activity.isOwner,
    descriptionSnippet: descriptionSnippet(
      stripRegistrationGroupsMarker(activity.description),
      56
    ),
    registrationGroups: mapRegistrationGroupsForDisplay(activity),
    spotsLeftText: spotsLeftLabel(activity),
    participantPreviewCount: preview.count || regCount,
    participantPreviewAvatars: previewAvatars,
    participantJoinText:
      regCount > 0 ? `${regCount} 人已报名` : "等你来第一个报名",
    participationType,
    participationLabel: activity.participationLabel || "投票活动",
    participantCount,
    voteCount,
    vote,
    entryCode: activity.entryCode || "",
    entryEnabled: activity.entryEnabled !== false,
    hasEntered: !!activity.hasEntered,
    isHistory,
    isLive: reg.phase === "ongoing",
    historyMetaText: `${participantCount} 人参与${voteCount ? ` · ${voteCount} 人投票` : ""}`,
    liveMetaText: `${participantCount} 人已进场${vote && vote.totalVoters ? ` · ${vote.totalVoters} 人投票` : ""}`
  };
}

const BROWSE_SORT_OPTIONS = [
  { id: "soon", label: "即将开始" },
  { id: "latest", label: "最新发布" },
  { id: "distance", label: "距离最近" }
];

function sortBrowseActivities(list, sortId, userLocation) {
  const items = (list || []).slice();
  const sort = String(sortId || "soon").trim();
  if (sort === "distance" && userLocation) {
    return items.sort((a, b) => {
      const da = Number.isFinite(a.distanceKm) ? a.distanceKm : Number.MAX_SAFE_INTEGER;
      const db = Number.isFinite(b.distanceKm) ? b.distanceKm : Number.MAX_SAFE_INTEGER;
      if (da !== db) return da - db;
      return activityStartMs(a) - activityStartMs(b);
    });
  }
  if (sort === "latest") {
    return items.sort((a, b) => {
      const ca = new Date(a.createdAt || a.startAt || 0).getTime();
      const cb = new Date(b.createdAt || b.startAt || 0).getTime();
      if (cb !== ca) return cb - ca;
      return activityStartMs(a) - activityStartMs(b);
    });
  }
  return items.sort((a, b) => activityStartMs(a) - activityStartMs(b));
}

function toPickerDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function toPickerTime(iso) {
  if (!iso) return "15:00";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "15:00";
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromPickerValues(dateStr, timeStr) {
  if (!dateStr) return null;
  const d = new Date(`${dateStr}T${timeStr || "00:00"}:00`);
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}

function mapJoinedRegistration(item, opts) {
  opts = opts || {};
  const checkedIn = !!(item.checkedInAt || item.checkedIn);
  const mapped = mapActivityForList({
    activityId: item.activityId,
    title: item.activityTitle,
    startAt: item.activityStartAt,
    endAt: item.activityEndAt,
    location: item.activityLocation,
    description: item.activityDescription || "",
    category: item.activityCategory || DEFAULT_CATEGORY,
    registrationCount: item.registrationCount || 0,
    maxParticipants: item.activityMaxParticipants || 0,
    status: item.activityStatus,
    statusLabel: item.statusLabel,
    phase: item.phase || item.activityStatus,
    canRegister: false,
    coverUrl: item.coverUrl || item.activityCoverImage || "",
    imageItems: item.imageItems || [],
    imageUrls: item.imageUrls || [],
    creatorMemberId: item.creatorMemberId || "",
    creatorName: item.creatorName || "",
    creatorPhone: item.creatorPhone || "",
    checkedIn,
    myRegistration: { ...item, status: item.status || "registered", checkedInAt: item.checkedInAt }
  }, opts);
  return {
    ...mapped,
    listType: "joined",
    joined: mapped.joined,
    pendingPayment: mapped.pendingPayment,
    checkedIn: mapped.checkedIn,
    canCheckIn: mapped.canCheckIn,
    canCancel: mapped.canCancel
  };
}

function mapPublishedActivity(item, opts) {
  opts = opts || {};
  const mapped = mapActivityForList(
    {
      ...item,
      myRegistration: null
    },
    { ...opts, memberId: opts.memberId, phone: opts.phone }
  );
  const owner = isActivityOwner(item, opts.memberId, opts.phone);
  return {
    ...mapped,
    listType: "published",
    joined: false,
    isOwner: owner,
    canEdit: owner && mapped.canEdit,
    canCancelActivity: owner && mapped.canCancelActivity
  };
}

/**
 * 接口没返回 stats 时的兜底估算（与后端 computeMemberActivityStats 口径一致）。
 * 正常情况以后端 /api/social-activities/mine 的 stats 为准（按会员去重）。
 */
function computeMemberActivityStats(joined) {
  const rows = joined || [];
  const attended = rows.filter((j) =>
    ["registered", "pending_payment"].includes(j.status || "registered")
  );
  const eventsJoined = attended.length;
  // 同一人会在多场活动重复出现，无法去重：取单场最多人数（不含自己）作为下限
  const peopleMet = attended.reduce(
    (max, item) => Math.max(max, Math.max(0, (item.registrationCount || 0) - 1)),
    0
  );
  return { eventsJoined, peopleMet };
}

const MY_ACTIVITY_PHASE_ORDER = {
  upcoming: 0,
  pending_review: 1,
  ongoing: 2,
  ended: 3,
  cancelled: 4,
  draft: 5
};

function activityStartMs(item) {
  const raw = item.startAt || item.activityStartAt || "";
  const ms = new Date(raw).getTime();
  return Number.isFinite(ms) ? ms : Number.MAX_SAFE_INTEGER;
}

/** 我的活动列表：未开始 → 进行中 → 已结束，同阶段按开始时间从早到晚 */
function sortMyActivities(list) {
  return (list || []).slice().sort((a, b) => {
    const pa = MY_ACTIVITY_PHASE_ORDER[a.phase] ?? MY_ACTIVITY_PHASE_ORDER[a.status] ?? 99;
    const pb = MY_ACTIVITY_PHASE_ORDER[b.phase] ?? MY_ACTIVITY_PHASE_ORDER[b.status] ?? 99;
    if (pa !== pb) return pa - pb;
    return activityStartMs(a) - activityStartMs(b);
  });
}

function formatDisplayPhone(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (digits.length === 11) {
    return `${digits.slice(0, 3)} ${digits.slice(3, 7)} ${digits.slice(7)}`;
  }
  return String(phone || "");
}

function mapActivityParticipant(item, ctx, index) {
  ctx = ctx || {};
  const isOwner = !!ctx.isOwner;
  const color = theme.normalizeColor(item.avatarColor || theme.DEFAULT_COLOR);
  const remoteAvatar = toAbsoluteUrl(item.avatarUrl || "");
  const avatar = remoteAvatar || theme.getCoalBallImage(color);
  const phone = isOwner ? String(item.memberPhone || item.phone || "") : "";
  const memberId = String(item.memberId || "").trim();
  const phoneKey = phone.replace(/\D/g, "") || "unknown";
  return {
    key: memberId ? `${memberId}-${index || 0}` : `phone-${phoneKey}-${index || 0}`,
    memberId,
    name: item.memberName || item.name || "煤球会员",
    phone,
    phoneDisplay: phone ? formatDisplayPhone(phone) : "",
    avatar,
    checkedIn: isOwner ? !!item.checkedIn : false,
    isSelf: !!item.isSelf,
    canViewPhone: isOwner,
    groupId: String(item.groupId || item.group_id || "").trim(),
    groupName: String(item.groupName || item.group_name || "").trim()
  };
}

const DEFAULT_REGISTRATION_GROUPS = [
  { id: "default", name: "全员", maxParticipants: 0, description: "", feeYuan: 0 }
];

const REGISTRATION_GROUPS_RE = /\[报名分组:([^\]]+)\]/;

function nextGroupId(seed) {
  const base = String(seed || "g")
    .replace(/[^a-zA-Z0-9_-]/g, "")
    .slice(0, 12);
  return base || `g${Date.now().toString(36)}`;
}

function parseLegacyRegistrationGroupLabels(description) {
  const match = String(description || "").match(REGISTRATION_GROUPS_RE);
  if (!match) return [];
  return match[1]
    .split(/[,，]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function stripRegistrationGroupsMarker(description) {
  return String(description || "")
    .replace(REGISTRATION_GROUPS_RE, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function formatFeeYuan(_feeYuan) {
  // 活动报名已取消收费：一律按免费处理
  return 0;
}

function formatFeeText(_feeYuan) {
  return "";
}

function activityFeeSummary(_activity) {
  return {
    isPaid: false,
    feeText: "",
    feeBadge: "",
    minFeeYuan: 0,
    registerCtaText: "立即报名"
  };
}

function normalizeRegistrationGroupsInput(groups) {
  const list = Array.isArray(groups) ? groups : [];
  const normalized = [];
  const seen = new Set();
  list.forEach((item, index) => {
    if (!item) return;
    if (typeof item === "string") {
      const name = item.trim();
      if (!name) return;
      let id = nextGroupId(name);
      while (seen.has(id)) id = `${id}_${index}`;
      seen.add(id);
      normalized.push({ id, name, maxParticipants: 0, description: "", feeYuan: 0 });
      return;
    }
    const name = String(item.name || item.label || "").trim();
    if (!name) return;
    let id = String(item.id || name).trim() || nextGroupId(name);
    while (seen.has(id)) id = `${id}_${index}`;
    seen.add(id);
    const maxRaw = parseInt(item.maxParticipants ?? item.max_participants ?? item.quota, 10);
    const maxParticipants =
      Number.isFinite(maxRaw) && maxRaw >= 0 ? Math.min(88, maxRaw) : 0;
    let feeYuan = formatFeeYuan(item.feeYuan ?? item.fee_yuan ?? item.fee);
    if (!feeYuan && item.feeFen != null) {
      feeYuan = formatFeeYuan((parseInt(item.feeFen, 10) || 0) / 100);
    }
    if (feeYuan > 5000) feeYuan = 5000;
    normalized.push({
      id,
      name,
      maxParticipants,
      description: String(item.description || "").trim(),
      feeYuan
    });
  });
  return normalized.length ? normalized.slice(0, 8) : DEFAULT_REGISTRATION_GROUPS.slice();
}

function parseRegistrationGroupsFromActivity(activity) {
  const raw = activity && activity.registrationGroups;
  if (Array.isArray(raw) && raw.length) {
    return raw
      .map((item, index) => {
        if (!item) return null;
        if (typeof item === "string") {
          const name = item.trim();
          if (!name) return null;
          return { id: nextGroupId(name), name, maxParticipants: 0, description: "", feeYuan: 0 };
        }
        const name = String(item.name || item.label || "").trim();
        if (!name) return null;
        const id = String(item.id || name).trim() || nextGroupId(name);
        const maxRaw = parseInt(item.maxParticipants ?? item.max_participants ?? item.quota, 10);
        const maxParticipants =
          Number.isFinite(maxRaw) && maxRaw >= 0 ? Math.min(88, maxRaw) : 0;
        const registrationCount = parseInt(item.registrationCount, 10) || 0;
        const remaining =
          item.remaining != null
            ? item.remaining
            : maxParticipants > 0
              ? Math.max(0, maxParticipants - registrationCount)
              : null;
        const groupFull = maxParticipants > 0 && registrationCount >= maxParticipants;
        let feeYuan = formatFeeYuan(item.feeYuan ?? item.fee_yuan ?? item.fee);
        if (!feeYuan && item.feeFen != null) {
          feeYuan = formatFeeYuan((parseInt(item.feeFen, 10) || 0) / 100);
        }
        return {
          id,
          name,
          maxParticipants,
          description: String(item.description || "").trim(),
          feeYuan,
          feeText: formatFeeText(feeYuan),
          registrationCount,
          remaining,
          isFull: groupFull || !!item.isFull,
          canSelect: item.canSelect !== false && !groupFull,
          previewMembers: Array.isArray(item.previewMembers) ? item.previewMembers : []
        };
      })
      .filter(Boolean)
      .slice(0, 8);
  }
  const legacy = parseLegacyRegistrationGroupLabels(activity && activity.description);
  if (legacy.length) {
    return legacy.map((name, index) => ({
      id: `legacy_${index + 1}`,
      name,
      maxParticipants: 0,
      description: ""
    }));
  }
  return DEFAULT_REGISTRATION_GROUPS.slice();
}

function formatGroupRemainingText(group) {
  const registrationCount = group.registrationCount || 0;
  const maxParticipants = group.maxParticipants || 0;
  const remaining =
    group.remaining != null
      ? group.remaining
      : maxParticipants > 0
        ? Math.max(0, maxParticipants - registrationCount)
        : null;
  const groupFull = maxParticipants > 0 && registrationCount >= maxParticipants;
  if (maxParticipants > 0) {
    if (groupFull || remaining <= 0) return "已满";
    return `剩余 ${remaining} 席`;
  }
  if (registrationCount > 0) return `${registrationCount} 人已报`;
  return "名额不限";
}

function formatGroupQuotaLabel(group) {
  const count = group.registrationCount || 0;
  if (group.maxParticipants > 0) {
    return `${count}/${group.maxParticipants}`;
  }
  return count > 0 ? `${count} 人` : "0 人";
}

function resolveParticipantGroupId(participant, groups) {
  const list = groups || [];
  const gid = String(participant.groupId || participant.group_id || "").trim();
  if (gid) {
    const found = list.find((g) => g.id === gid);
    if (found) return found.id;
  }
  const name = String(participant.groupName || participant.group_name || "").trim();
  if (name) {
    const byName = list.find((g) => g.name === name);
    if (byName) return byName.id;
  }
  if (list.length === 1) return list[0].id;
  const def = list.find((g) => g.id === "default");
  return def ? def.id : list[0] ? list[0].id : "";
}

function mapGroupMemberItem(item, ctx, index, options) {
  options = options || {};
  const isOwner = !!ctx.isOwner;
  const color = theme.normalizeColor(item.avatarColor || theme.DEFAULT_COLOR);
  const remoteAvatar = toAbsoluteUrl(item.avatarUrl || "");
  const avatar = remoteAvatar || theme.getCoalBallImage(color);
  const memberId = String(item.memberId || "").trim();
  const phone = isOwner ? String(item.memberPhone || item.phone || "") : "";
  const ctxMid = String(ctx.memberId || "").trim();
  return {
    key: memberId ? `${memberId}-${index || 0}` : `group-member-${index || 0}`,
    memberId,
    name: item.memberName || item.name || "煤球会员",
    phone,
    phoneDisplay: phone ? formatDisplayPhone(phone) : "",
    avatar,
    checkedIn: isOwner ? !!(item.checkedIn || item.checkedInAt) : false,
    isSelf: !!(ctxMid && memberId && ctxMid === memberId),
    previewOnly: !!options.previewOnly,
    canViewPhone: isOwner
  };
}

function mapRegistrationGroupsForDisplay(activity) {
  const groups = parseRegistrationGroupsFromActivity(activity || {});
  return groups.map((group) => {
    const registrationCount = group.registrationCount || 0;
    const maxParticipants = group.maxParticipants || 0;
    const remaining =
      maxParticipants > 0 ? Math.max(0, maxParticipants - registrationCount) : null;
    const groupFull = maxParticipants > 0 && registrationCount >= maxParticipants;
    const normalized = {
      ...group,
      registrationCount,
      maxParticipants,
      remaining,
      isFull: groupFull,
      previewMembers: Array.isArray(group.previewMembers) ? group.previewMembers : []
    };
    const progressPercent =
      maxParticipants > 0
        ? Math.min(100, Math.round((registrationCount / maxParticipants) * 100))
        : 0;
    return {
      id: group.id,
      name: group.name,
      maxParticipants,
      description: group.description || "",
      feeYuan: formatFeeYuan(group.feeYuan),
      feeText: formatFeeText(group.feeYuan),
      registrationCount,
      remaining,
      remainingText: formatGroupRemainingText(normalized),
      quotaLabel: formatGroupQuotaLabel(normalized),
      progressPercent,
      isFull: normalized.isFull,
      canSelect: group.canSelect !== false && !groupFull,
      previewMembers: normalized.previewMembers
    };
  });
}

function mapRegistrationGroupsForDetail(activity, participants, ctx, options) {
  options = options || {};
  const canViewAll = !!options.canViewAll;
  const canViewCheckIn = !!options.canViewCheckIn;
  const baseGroups = mapRegistrationGroupsForDisplay(activity);
  const membersByGroup = {};
  baseGroups.forEach((g) => {
    membersByGroup[g.id] = [];
  });

  if (canViewAll && (participants || []).length) {
    (participants || []).forEach((p, index) => {
      const gid = resolveParticipantGroupId(p, baseGroups);
      if (!gid) return;
      if (!membersByGroup[gid]) membersByGroup[gid] = [];
      membersByGroup[gid].push(p);
    });
  } else {
    baseGroups.forEach((g) => {
      const previews = g.previewMembers || [];
      membersByGroup[g.id] = previews.map((item, index) =>
        mapGroupMemberItem(item, ctx, index, { previewOnly: false })
      );
    });
  }

  return baseGroups.map((group) => {
    const members = membersByGroup[group.id] || [];
    const registrationCount = group.registrationCount || 0;
    const max = group.maxParticipants || 0;
    const remaining =
      max > 0 ? Math.max(0, max - registrationCount) : null;
    const groupFull = max > 0 && registrationCount >= max;
    const emptySlotCount =
      max > 0 && !groupFull && remaining > 0 ? Math.min(remaining, 8) : 0;
    const emptySlots = Array.from({ length: emptySlotCount }, (_, i) => i);
    return {
      ...group,
      remaining,
      remainingText: formatGroupRemainingText({
        ...group,
        remaining,
        isFull: groupFull
      }),
      isFull: groupFull,
      members,
      emptySlots
    };
  });
}

function parseRegistrationGroups(descriptionOrActivity) {
  if (descriptionOrActivity && typeof descriptionOrActivity === "object") {
    return mapRegistrationGroupsForDisplay(descriptionOrActivity).map((g) => g.name);
  }
  return parseLegacyRegistrationGroupLabels(descriptionOrActivity);
}

function createEmptyRegistrationGroup(name) {
  return {
    id: nextGroupId(name || "group"),
    name: name || "",
    maxParticipants: 0,
    description: "",
    feeYuan: 0
  };
}

function copyTextToClipboard(text, toastMessage) {
  const value = String(text || "").trim();
  if (!value) {
    wx.showToast({ title: "暂无可复制内容", icon: "none" });
    return Promise.resolve(false);
  }
  return ensurePrivacyAuthorize()
    .then(
      () =>
        new Promise((resolve) => {
          wx.setClipboardData({
            data: value,
            success: () => {
              wx.showToast({ title: toastMessage || "已复制", icon: "success" });
              resolve(true);
            },
            fail: () => {
              wx.showModal({
                title: "请长按复制",
                content: value,
                showCancel: false,
                confirmText: "知道了"
              });
              resolve(false);
            }
          });
        })
    )
    .catch(() => {
      wx.showModal({
        title: "请长按复制",
        content: value,
        showCancel: false,
        confirmText: "知道了"
      });
      return false;
    });
}

function copyPhoneToClipboard(phone, toastMessage) {
  const digits = String(phone || "").replace(/\s/g, "");
  if (!/^1\d{10}$/.test(digits)) {
    wx.showToast({ title: "暂无有效号码", icon: "none" });
    return Promise.resolve(false);
  }
  const display = formatDisplayPhone(digits);
  return ensurePrivacyAuthorize()
    .then(
      () =>
        new Promise((resolve) => {
          wx.setClipboardData({
            data: digits,
            success: () => {
              wx.showToast({ title: toastMessage || "已复制", icon: "success" });
              resolve(true);
            },
            fail: () => {
              wx.showModal({
                title: "请长按复制",
                content: display,
                showCancel: false,
                confirmText: "知道了"
              });
              resolve(false);
            }
          });
        })
    )
    .catch(() => {
      wx.showModal({
        title: "请长按复制",
        content: display,
        showCancel: false,
        confirmText: "知道了"
      });
      return false;
    });
}

function promptParticipantPhone(opts) {
  opts = opts || {};
  const previewOnly = !!opts.previewOnly;
  const isOwner = !!opts.isOwner;
  const phone = String(opts.phone || "").replace(/\s/g, "");
  const name = opts.name || "报名成员";

  if (previewOnly) {
    wx.showToast({ title: "报名后可查看搭子", icon: "none" });
    return;
  }
  if (!isOwner) {
    wx.showToast({ title: "仅主理人可查看手机号", icon: "none" });
    return;
  }
  if (!phone) {
    wx.showToast({ title: "暂无手机号", icon: "none" });
    return;
  }

  wx.showModal({
    title: name,
    content: formatDisplayPhone(phone),
    confirmText: "复制号码",
    cancelText: "关闭",
    complete: (res) => {
      if (!res.confirm) return;
      setTimeout(() => copyPhoneToClipboard(phone), 80);
    }
  });
}

function navigateToMemberProfile(opts) {
  opts = opts || {};
  const memberId = String(opts.memberId || "").trim();
  const phone = String(opts.phone || "").trim();
  const activityId = String(opts.activityId || "").trim();
  if (!memberId && !phone) {
    wx.showToast({ title: "暂无个人主页", icon: "none" });
    return;
  }
  const params = [];
  if (memberId) params.push(`id=${encodeURIComponent(memberId)}`);
  if (phone) params.push(`phone=${encodeURIComponent(phone)}`);
  if (activityId) params.push(`activityId=${encodeURIComponent(activityId)}`);
  wx.navigateTo({
    url: `/pages/host-profile/host-profile?${params.join("&")}`
  });
}

function mapActivityParticipants(list, ctx) {
  return (list || []).map((item, index) => mapActivityParticipant(item, ctx, index));
}

function mapPreviewParticipantsForDisplay(preview, mappedActivity) {
  const avatars =
    (mappedActivity && mappedActivity.participantPreviewAvatars) ||
    mapPreviewAvatars(preview);
  return avatars.map((item, index) => ({
    key: item.key || `preview-${index}`,
    memberId: item.memberId || "",
    name: item.name || item.letter || "煤球会员",
    phone: "",
    phoneDisplay: "",
    avatar: item.avatar,
    checkedIn: false,
    isSelf: false,
    previewOnly: true
  }));
}

function getFallbackCover(category) {
  const key = String(category || "").trim();
  return FALLBACK_COVERS[key] || FALLBACK_COVERS["其他"];
}

module.exports = {
  STATUS_LABELS,
  DEFAULT_CATEGORY,
  DEFAULT_CATEGORIES,
  formatDateTime,
  formatListScheduleDate,
  formatListDateBadge,
  hostDisplayName,
  BROWSE_SORT_OPTIONS,
  sortBrowseActivities,
  statusLabel,
  capacityLabel,
  spotsLeftLabel,
  descriptionSnippet,
  mapPreviewAvatars,
  coverUrl,
  getFallbackCover,
  activityImageUrls,
  mapActivityToForm,
  mapActivityForList,
  mapJoinedRegistration,
  mapPublishedActivity,
  isActivityOwner,
  computeMemberActivityStats,
  sortMyActivities,
  mapActivityParticipant,
  mapActivityParticipants,
  mapPreviewParticipantsForDisplay,
  promptParticipantPhone,
  copyPhoneToClipboard,
  copyTextToClipboard,
  navigateToMemberProfile,
  formatFeeText,
  formatFeeYuan,
  activityFeeSummary,
  DEFAULT_REGISTRATION_GROUPS,
  parseRegistrationGroups,
  parseRegistrationGroupsFromActivity,
  normalizeRegistrationGroupsInput,
  mapRegistrationGroupsForDisplay,
  mapRegistrationGroupsForDetail,
  createEmptyRegistrationGroup,
  stripRegistrationGroupsMarker,
  formatDisplayPhone,
  resolveRegistrationState,
  toPickerDate,
  toPickerTime,
  fromPickerValues
};
