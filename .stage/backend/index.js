require('./load-env');

const express = require('express');
const multer = require('multer');
const QRCode = require('qrcode');
const db = require('./db');
const migrate = require('./migrate');
const members = require('./members');
const manage = require('./member-manage');
const assessment = require('./assessment');
const memberPhotos = require('./member-photos');
const memberMaterials = require('./member-materials');
const heartpickTags = require('./heartpick-tags');
const heartpickHistory = require('./heartpick-history');
const verifications = require('./member-verifications');
const wechatJssdk = require('./wechat-jssdk');
const dateDropMatch = require('./date-drop-match');
const tuesdaySchedule = require('./tuesday-match-schedule');
const tuesdayMatchEntry = require('./services/tuesday-match-entry');
const learningEngineV3 = require('./services/tuesday-v3/learning-engine-v3');
const matchOrchestrator = require('./services/match_orchestrator_v2');
const matchConsumeLayer = require('./services/match-consume-layer-v2');
const tuesdayMiniprogramCompat = require('./services/tuesday-miniprogram-compat');
const tuesdayMatchJobs = require('./tuesday-match-jobs');
const coalAppUsers = require('./coal-app-users');
const socialActivities = require('./social-activities');
const socialActivityVoting = require('./social-activity-voting');
const socialActivityPay = require('./social-activity-pay');
const socialActivityHost = require('./social-activity-host');
const socialCommunityAdmin = require('./social-activity-community-admin');
const socialActivityCommunity = require('./social-activity-community');
const activityImages = require('./social-activity-images');
const placeSearch = require('./place-search');
const memberAuth = require('./member-auth');
const memberAccount = require('./member-account');
const wechatOAuth = require('./wechat-oauth');
const jwtAuth = require('./jwt-auth');
const rateLimit = require('./rate-limit');
const adminAuth = require('./admin-auth');
const adminUsers = require('./admin-users');
const adminPermissions = require('./admin-permissions');
const rbac = require('./rbac');
const rbacRolesApi = require('./rbac/roles-api');
const securityHeaders = require('./security-headers');
const securityBoot = require('./security-boot');
const expressMiddleware = require('./express-middleware');
const memberAccess = require('./member-access');
const astrology = require('./astrology');
const profileEditToken = require('./profile-edit-token');
const publicBaseUrlUtil = require('./public-base-url');
const coalAiChat = require('./coal-ai-chat');
const coalChatInsights = require('./coal-chat-insights');
const coalSuggestions = require('./coal-suggestions');
const coalChatHistory = require('./coal-chat-history');
const coalFortune = require('./coal-fortune');
const coalUsageLimits = require('./coal-usage-limits');
const coalMatchPool = require('./coal-match-pool');
const coalMemberTimeline = require('./coal-member-timeline');
const memberExperience = require('./member-experience');
const coalGrowth = require('./coal-growth');

const SELECT_DURATION_HOURS_DEFAULT = 4;
const SELECT_DURATION_HOURS_MIN = 0.05;

function normalizeSelectDurationHours(raw) {
  const n = parseFloat(raw);
  if (!Number.isFinite(n)) return SELECT_DURATION_HOURS_DEFAULT;
  return Math.min(24, Math.max(SELECT_DURATION_HOURS_MIN, Math.round(n * 100) / 100));
}

function parseSelectDeadline(raw) {
  if (raw === null || raw === '') return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return undefined;
  return d.toISOString();
}

function computeSelectWindow(status, openedAt, hours, selectDeadline) {
  const h = normalizeSelectDurationHours(hours);
  if (status !== 'open') {
    return {
      selectOpen: false,
      canSelect: false,
      selectClosesAt: null,
      selectMsLeft: 0,
      selectDeadline: selectDeadline || null,
      closedReason: null,
    };
  }
  const now = Date.now();
  const start = new Date(openedAt || Date.now()).getTime();
  const windowEnd = start + h * 3600000;
  const candidates = [{ end: windowEnd, reason: 'window' }];
  if (selectDeadline) {
    const dl = new Date(selectDeadline).getTime();
    if (!Number.isNaN(dl)) candidates.push({ end: dl, reason: 'deadline' });
  }
  const effective = candidates.reduce((min, c) => (!min || c.end < min.end ? c : min), null);
  const end = effective?.end ?? windowEnd;
  const left = Math.max(0, end - now);
  const closedReason = left <= 0 ? (effective?.reason || 'window') : null;
  return {
    selectOpen: left > 0,
    canSelect: left > 0,
    selectClosesAt: new Date(end).toISOString(),
    selectMsLeft: left,
    selectDeadline: selectDeadline || null,
    closedReason,
  };
}

function attachSelectWindow(config) {
  if (!config) return null;
  const openedAt = config.openedAt || config.createdAt || config.updatedAt;
  return {
    ...config,
    ...computeSelectWindow(
      config.status,
      openedAt,
      config.selectDurationHours,
      config.selectDeadline
    ),
  };
}

function isSubmissionSelectOpen(config) {
  const c = attachSelectWindow(config);
  return !!(c && c.status === 'open' && c.canSelect);
}

const app = express();
const PORT = process.env.PORT || 3457;
const PUBLIC_BASE_URL = publicBaseUrlUtil.PUBLIC_BASE_URL;
const PRODUCTION_DOMAIN = publicBaseUrlUtil.PRODUCTION_DOMAIN;

app.use(expressMiddleware.createCorsMiddleware());
app.use(securityHeaders.securityHeaders());
app.use(express.json({ limit: '5mb' }));
app.use('/api/auth/admin/session', rateLimit.adminSessionLimiter());
app.use('/api/auth/admin/login', rateLimit.adminLoginLimiter());
app.use('/api/auth', rateLimit.authLimiter());
app.use('/api', rateLimit.apiLimiter());
app.use(jwtAuth.attachAuthContext());

const importUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

app.get('/health', (req, res) => {
  const { ASSESSMENT_VERSION, REPORT_COPY_REVISION } = require('./assessment-modules');
  const fs = require('fs');
  const uploadsDir = memberPhotos.UPLOADS_DIR;
  let memberPhotoDirs = 0;
  try {
    const membersRoot = require('path').join(uploadsDir, 'members');
    if (fs.existsSync(membersRoot)) {
      memberPhotoDirs = fs.readdirSync(membersRoot).filter((n) => {
        try { return fs.statSync(require('path').join(membersRoot, n)).isDirectory(); } catch { return false; }
      }).length;
    }
  } catch (_) {}
  res.json({
    ok: true,
    service: 'meiqiu-backend',
    assessmentVersion: ASSESSMENT_VERSION,
    reportCopyRevision: REPORT_COPY_REVISION,
    uploadsDir,
    uploadsExists: fs.existsSync(uploadsDir),
    memberPhotoDirs,
  });
});

/** 小程序 /api/* 路径兼容 */
app.get('/api/health', (req, res) => {
  const { ASSESSMENT_VERSION, REPORT_COPY_REVISION } = require('./assessment-modules');
  const fs = require('fs');
  const uploadsDir = memberPhotos.UPLOADS_DIR;
  let memberPhotoDirs = 0;
  try {
    const membersRoot = require('path').join(uploadsDir, 'members');
    if (fs.existsSync(membersRoot)) {
      memberPhotoDirs = fs.readdirSync(membersRoot).filter((n) => {
        try { return fs.statSync(require('path').join(membersRoot, n)).isDirectory(); } catch { return false; }
      }).length;
    }
  } catch (_) {}
  res.json({
    ok: true,
    service: 'meiqiu-backend',
    assessmentVersion: ASSESSMENT_VERSION,
    reportCopyRevision: REPORT_COPY_REVISION,
    uploadsDir,
    uploadsExists: fs.existsSync(uploadsDir),
    memberPhotoDirs,
  });
});

app.get('/api/meta', (req, res) => {
  res.json({
    publicBaseUrl: getPublicBaseUrl(req),
    registerUrl: buildRegisterUrl(req),
    wechatJssdk: wechatJssdk.isConfigured(),
    faceVerify: {
      mode: 'disabled',
      configured: false,
      required: false,
      provider: 'none',
    },
  });
});

app.get('/api/config', (req, res) => {
  res.json({
    publicBaseUrl: getPublicBaseUrl(req),
    registerUrl: buildRegisterUrl(req),
    wechatJssdk: wechatJssdk.isConfigured(),
    faceVerify: {
      mode: 'disabled',
      configured: false,
      required: false,
      provider: 'none',
    },
  });
});

app.get('/api/wechat/jssdk-config', async (req, res) => {
  const pageUrl = req.query.url;
  if (!pageUrl) {
    return res.status(400).json({ error: '缺少 url 参数', configured: false });
  }
  try {
    const cfg = await wechatJssdk.buildConfig(pageUrl);
    res.json(cfg);
  } catch (e) {
    res.status(500).json({
      configured: false,
      error: e.message || '微信 JSSDK 签名失败',
    });
  }
});

function parseEventId(raw) {
  if (raw == null || raw === '') return null;
  const s = String(raw)
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xFEE0))
    .trim();
  if (s.length < 2 || s.length > 64) return null;
  // 允许中文等任意内容，仅禁止路径/控制类字符
  if (/[\\/:*?"<>|\x00-\x1F\x7F]/.test(s)) return null;
  return s;
}

function requireEventQuery(req, res) {
  const id = parseEventId(req.query.event);
  if (!id) {
    res.status(400).json({ error: '缺少或无效的活动 ID' });
    return null;
  }
  return id;
}

function normalizeStatus(raw, fallback) {
  if (raw === 'open' || raw === 'closed') return raw;
  return fallback;
}

function buildSelectUrl(eventId, req) {
  const base = req ? getPublicBaseUrl(req) : PUBLIC_BASE_URL;
  return `${base}/select.html?event=${encodeURIComponent(eventId)}`;
}

function getRequestBaseUrl(req) {
  return publicBaseUrlUtil.getRequestBaseUrl(req);
}

function getLanIp() {
  return publicBaseUrlUtil.getLanIp();
}

function getRegisterPublicBaseUrl(req) {
  return publicBaseUrlUtil.resolvePublicBaseUrl(req);
}

function getPublicBaseUrl(req) {
  return publicBaseUrlUtil.resolvePublicBaseUrl(req);
}

function buildRegisterUrl(req) {
  return `${getPublicBaseUrl(req)}/member-register.html`;
}

function genderOfNumber(num, config) {
  return num <= config.maleCount ? '男' : '女';
}

function validateSubmission(submission, config) {
  const num = submission.from;
  if (num < 1 || num > config.maxPeople) {
    return `编号需在 1～${config.maxPeople} 之间`;
  }
  const expectedGender = genderOfNumber(num, config);
  if (submission.gender !== expectedGender) {
    return `编号 ${num} 应为${expectedGender}生，请核对胸牌与性别`;
  }
  for (const pick of submission.picks) {
    if (pick < 1 || pick > config.maxPeople) return '心动编号无效';
    const pickGender = genderOfNumber(pick, config);
    if (pickGender === submission.gender) {
      return submission.gender === '男'
        ? '男生只能选择女生编号'
        : '女生只能选择男生编号';
    }
  }
  if (submission.picks.length > config.maxPick) {
    return `最多选择 ${config.maxPick} 个`;
  }
  return null;
}

async function requireAdminPin(req, res, options) {
  return adminAuth.requireAdminAuth(req, res, options);
}

function requireAdminPermission(req, res, key) {
  if (!adminAuth.hasPermission(req.auth?.adminUser, key)) {
    res.status(403).json({ error: '权限不足', code: 'FORBIDDEN' });
    return false;
  }
  return true;
}

async function requireAdminMemberAccess(req, res, memberId, permKey) {
  if (!requireAdminPermission(req, res, permKey)) return null;
  const member = await members.findMember(memberId);
  if (!member) {
    res.status(404).json({ error: '会员不存在' });
    return null;
  }
  if (!adminPermissions.canAccessMember(req.auth?.adminUser, member)) {
    res.status(403).json({ error: '无权访问该会员', code: 'FORBIDDEN' });
    return null;
  }
  return member;
}

/** 后台访问会员敏感数据：先完成管理员认证，再校验细粒度权限与数据范围 */
async function requireMemberAdminAccess(req, res, memberId, permKey, minRole = adminAuth.ROLES.STAFF) {
  if (!(await requireAdminPin(req, res, { minRole }))) return null;
  if (!requireAdminPermission(req, res, permKey)) return null;
  const member = await members.findMember(memberId);
  if (!member) {
    res.status(404).json({ error: '会员不存在' });
    return null;
  }
  if (!adminPermissions.canAccessMember(req.auth?.adminUser, member)) {
    res.status(403).json({ error: '无权访问该会员', code: 'FORBIDDEN' });
    return null;
  }
  return member;
}

app.get('/api/server-info', async (req, res) => {
  try {
    const eventId = parseEventId(req.query.event);
    const config = eventId ? attachSelectWindow(await db.getEventConfig(eventId)) : null;
    res.json({
      port: PORT,
      publicBaseUrl: PUBLIC_BASE_URL,
      eventId: eventId || null,
      active: !!(eventId && config && config.status === 'open'),
      status: config?.status || null,
      config,
      selectUrl: eventId ? buildSelectUrl(eventId, req) : null,
      adminUrl: eventId
        ? `${PUBLIC_BASE_URL}/index.html?event=${encodeURIComponent(eventId)}`
        : `${PUBLIC_BASE_URL}/index.html?event=E20250602-01`,
      registerUrl: buildRegisterUrl(req),
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/events/recent', async (req, res) => {
  try {
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 10));
    const { rows } = await db.query(
      `SELECT event_id, title, status, created_at, updated_at
       FROM events
       ORDER BY CASE WHEN status = 'open' THEN 0 ELSE 1 END,
                COALESCE(created_at, updated_at) DESC NULLS LAST
       LIMIT $1`,
      [limit]
    );
    res.json({
      events: rows.map((r) => ({
        eventId: r.event_id,
        title: r.title,
        status: r.status,
        createdAt: r.created_at?.toISOString?.() || r.created_at,
        updatedAt: r.updated_at?.toISOString?.() || r.updated_at,
      })),
    });
  } catch (e) {
    res.status(500).json({ error: e.message || '加载活动列表失败' });
  }
});

app.get('/api/events/verify', async (req, res) => {
  const eventId = requireEventQuery(req, res);
  if (!eventId) return;
  const config = attachSelectWindow(await db.getEventConfig(eventId));
  res.json({
    eventId,
    hasConfig: !!config,
    status: config?.status || null,
    active: !!(config && config.status === 'open'),
    selectOpen: !!config?.selectOpen,
    canSelect: !!config?.canSelect,
    selectClosesAt: config?.selectClosesAt || null,
    selectDeadline: config?.selectDeadline || null,
    selectDurationHours: config?.selectDurationHours || SELECT_DURATION_HOURS_DEFAULT,
    selectMsLeft: config?.selectMsLeft ?? 0,
    closedReason: config?.closedReason || null,
  });
});

app.get('/api/heartpick/tags', (req, res) => {
  res.json({ tags: heartpickTags.HEARTPICK_TAGS });
});

app.get('/api/events/config', async (req, res) => {
  const eventId = requireEventQuery(req, res);
  if (!eventId) return;
  const config = attachSelectWindow(await db.getEventConfig(eventId));
  if (!config) {
    return res.status(404).json({ error: '活动未配置，请主理人先在后台保存', active: false });
  }
  res.json({
    config,
    active: config.status === 'open',
    selectOpen: config.selectOpen,
    canSelect: config.canSelect,
    selectClosesAt: config.selectClosesAt,
    selectDeadline: config.selectDeadline,
    selectDurationHours: config.selectDurationHours,
    selectMsLeft: config.selectMsLeft,
    closedReason: config.closedReason,
  });
});

app.put('/api/events/config', async (req, res) => {
  if (!(await requireAdminPin(req, res, { minRole: adminAuth.ROLES.STAFF }))) return;
  try {
    const {
      eventId: rawId,
      title,
      maxPeople,
      maxPick,
      maleCount,
      previousEventId: rawPrev,
      status: rawStatus,
      selectDurationHours: rawDuration,
      selectDeadline: rawDeadline,
    } = req.body || {};
    const eventId = parseEventId(rawId);
    if (!eventId) {
      return res.status(400).json({ error: '无效的活动 ID（2～64 位，勿含 \\ / : * ? " < > | 等特殊符号）' });
    }
    const previousEventId = parseEventId(rawPrev);
    const existing = await db.getEventConfig(eventId);
    let selectDeadline;
    if (rawDeadline !== undefined) {
      const parsed = parseSelectDeadline(rawDeadline);
      if (parsed === undefined) {
        return res.status(400).json({ error: '活动截止时间格式无效' });
      }
      selectDeadline = parsed;
    }
    const upsertPayload = {
      eventId,
      title: title || eventId,
      maxPeople: parseInt(maxPeople, 10),
      maxPick: parseInt(maxPick, 10),
      maleCount: parseInt(maleCount, 10),
      status: rawStatus != null ? normalizeStatus(rawStatus, 'closed') : (existing?.status || 'closed'),
    };
    if (rawDuration !== undefined) {
      upsertPayload.selectDurationHours = normalizeSelectDurationHours(rawDuration);
    }
    if (rawDeadline !== undefined) {
      upsertPayload.selectDeadline = selectDeadline;
    }
    const nextStatus = upsertPayload.status;
    if (nextStatus === 'open' && (rawDeadline !== undefined || rawDuration !== undefined)) {
      upsertPayload.resetPickWindow = true;
    }
    const config = attachSelectWindow(await db.upsertEventConfig(upsertPayload));
    res.json({
      ok: true,
      config,
      selectUrl: buildSelectUrl(eventId, req),
      previousEventId: previousEventId && previousEventId !== eventId ? previousEventId : null,
      createdAsNew: !!(previousEventId && previousEventId !== eventId && !existing),
    });
  } catch (e) {
    res.status(500).json({ error: e.message || '保存失败' });
  }
});

async function handleEventStatus(req, res) {
  if (!(await requireAdminPin(req, res, { minRole: adminAuth.ROLES.STAFF }))) return;
  const { eventId: rawId, status } = req.body || {};
  const eventId = parseEventId(rawId);
  if (!eventId) return res.status(400).json({ error: '无效的活动 ID' });
  if (!(await db.hasEventConfig(eventId))) {
    return res.status(404).json({ error: '请先保存活动配置' });
  }
  const next = normalizeStatus(status, null);
  if (!next) return res.status(400).json({ error: 'status 须为 open 或 closed' });
  const raw = await db.setEventStatus(eventId, next);
  if (!raw) return res.status(500).json({ error: '更新活动状态失败' });
  const config = attachSelectWindow(raw);
  res.json({
    ok: true,
    config,
    selectUrl: buildSelectUrl(eventId, req),
    active: config.status === 'open',
  });
}

app.put('/api/events/status', handleEventStatus);
app.post('/api/events/status', handleEventStatus);

app.get('/api/events/qrcode', async (req, res) => {
  const eventId = requireEventQuery(req, res);
  if (!eventId) return;
  if (!(await db.hasEventConfig(eventId))) {
    return res.status(404).json({ error: '活动未配置' });
  }
  try {
    const url = buildSelectUrl(eventId, req);
    const png = await QRCode.toBuffer(url, {
      width: Math.min(512, Math.max(200, parseInt(req.query.size, 10) || 280)),
      margin: 2,
      color: { dark: '#111111', light: '#ffffff' },
    });
    res.set('Cache-Control', 'no-store');
    res.type('png').send(png);
  } catch (e) {
    res.status(500).json({ error: e.message || '生成二维码失败' });
  }
});

function normalizePresetPhone(phone) {
  return String(phone || '').replace(/\s/g, '');
}

function validatePresetEntry(entry, config) {
  const from = parseInt(entry?.from ?? entry?.number, 10);
  if (isNaN(from) || from < 1 || from > config.maxPeople) {
    return `编号 ${entry?.from ?? entry?.number ?? '—'} 需在 1～${config.maxPeople} 之间`;
  }
  const phone = normalizePresetPhone(entry?.phone);
  if (!/^1\d{10}$/.test(phone)) {
    return `编号 ${from} 的手机号格式无效（需 11 位）`;
  }
  const gender = entry?.gender;
  if (!gender || !['男', '女'].includes(gender)) {
    return `编号 ${from} 的性别无效（需为 男/女）`;
  }
  return null;
}

function normalizePresetEntries(rawList, config) {
  const out = [];
  const seenFrom = new Set();
  const seenPhone = new Set();
  for (const entry of rawList || []) {
    const err = validatePresetEntry(entry, config);
    if (err) return { error: err };
    const from = parseInt(entry.from ?? entry.number, 10);
    if (seenFrom.has(from)) return { error: `编号 ${from} 重复` };
    const phone = normalizePresetPhone(entry.phone);
    if (seenPhone.has(phone)) return { error: `手机号 ${phone} 重复绑定多个编号` };
    seenFrom.add(from);
    seenPhone.add(phone);
    out.push({ from, phone, gender: entry.gender });
  }
  out.sort((a, b) => a.from - b.from);
  return { presets: out };
}

app.get('/api/events/number-presets', async (req, res) => {
  if (!(await requireAdminPin(req, res, { minRole: adminAuth.ROLES.STAFF }))) return;
  const eventId = requireEventQuery(req, res);
  if (!eventId) return;
  if (!(await db.hasEventConfig(eventId))) {
    return res.status(403).json({ error: '活动未配置', code: 'NOT_CONFIGURED' });
  }
  const config = await db.getEventConfig(eventId);
  const presets = await db.listEventNumberPresets(eventId);
  const filled = new Set(presets.map((p) => p.from));
  const emptyNumbers = [];
  for (let i = 1; i <= config.maxPeople; i++) {
    if (!filled.has(i)) emptyNumbers.push(i);
  }
  res.json({
    eventId,
    maxPeople: config.maxPeople,
    maleCount: config.maleCount,
    presets,
    presetCount: presets.length,
    filledNumbers: presets.map((p) => p.from),
    emptyNumbers,
  });
});

app.put('/api/events/number-presets', async (req, res) => {
  if (!(await requireAdminPin(req, res, { minRole: adminAuth.ROLES.STAFF }))) return;
  try {
    const { eventId: rawEventId, presets: rawPresets } = req.body || {};
    const eventId = parseEventId(rawEventId) || parseEventId(req.query.event);
    if (!eventId) return res.status(400).json({ error: '缺少或无效的活动 ID' });
    if (!(await db.hasEventConfig(eventId))) {
      return res.status(403).json({ error: '活动未配置', code: 'NOT_CONFIGURED' });
    }
    const config = await db.getEventConfig(eventId);
    const normalized = normalizePresetEntries(rawPresets, config);
    if (normalized.error) return res.status(400).json({ error: normalized.error });
    const saved = await db.replaceEventNumberPresets(eventId, normalized.presets);
    res.json({
      ok: true,
      eventId,
      presetCount: saved.length,
      presets: saved,
    });
  } catch (e) {
    if (e.code === '23505') {
      return res.status(400).json({ error: '同一手机号不能绑定多个编号' });
    }
    res.status(500).json({ error: e.message || '保存预设失败' });
  }
});

app.get('/api/events/number-presets/lookup', async (req, res) => {
  const eventId = requireEventQuery(req, res);
  if (!eventId) return;
  if (!(await db.hasEventConfig(eventId))) {
    return res.status(403).json({ error: '活动未配置', code: 'NOT_CONFIGURED' });
  }
  const from = parseInt(req.query.from, 10);
  if (isNaN(from) || from < 1) return res.status(400).json({ error: '无效编号' });
  const preset = await db.getEventNumberPreset(eventId, from);
  if (!preset) return res.json({ eventId, from, preset: null });
  // 只回传尾号，避免任何人都能按编号批量反查完整手机号
  const phone = String(preset.phone || '');
  res.json({
    eventId,
    from,
    preset: {
      from: preset.from,
      gender: preset.gender,
      phoneSuffix: /^1\d{10}$/.test(phone) ? phone.slice(-4) : '',
    },
  });
});

async function applyNumberPresetRules(eventId, num, phone, gender, config) {
  const preset = await db.getEventNumberPreset(eventId, num);
  const normalizedPhone = normalizeParticipantPhone(phone);
  const expectedGender = genderOfNumber(num, config);
  let formGender = gender || expectedGender;

  if (preset) {
    if (preset.phone !== normalizedPhone) {
      return {
        error: `该编号预设手机尾号 ${preset.phone.slice(-4)}，请核对`,
        code: 'PRESET_PHONE_MISMATCH',
      };
    }
    if (gender && gender !== preset.gender) {
      return {
        error: `该编号预设性别为【${preset.gender}】，请核对`,
        code: 'PRESET_GENDER_MISMATCH',
      };
    }
    formGender = preset.gender;
  }

  if (formGender !== expectedGender) {
    return {
      error: `编号 ${num} 应为${expectedGender}生，请核对`,
      code: 'GENDER_RANGE_MISMATCH',
    };
  }

  return { ok: true, formGender, preset: preset || null };
}

function profileToMemberLink(profile, linkedAt) {
  return {
    name: profile?.name || '',
    wechat: profile?.wechat || '',
    phone: profile?.phone || '',
    linkedAt: linkedAt || new Date().toISOString(),
  };
}

function hasMemberContact(link) {
  return !!(link && (link.wechat || link.phone || link.name));
}

function normalizeParticipantPhone(phone) {
  return String(phone || '').replace(/\s/g, '');
}

function validateMemberGenderMatch(member, formGender) {
  const profileGender = member?.profile?.gender;
  if (!profileGender || !formGender) return null;
  if (!['男', '女'].includes(profileGender)) return null;
  if (profileGender !== formGender) {
    return `您登记的资料性别为【${profileGender}】，与所选【${formGender}】不一致，请核对编号或联系主理人`;
  }
  return null;
}

async function verifyParticipantAccess(eventId, fromNum, phone) {
  return db.verifyEventNumberPhone(eventId, fromNum, phone);
}

async function applyClaimToSubmission(eventId, fromNum, phone) {
  const normalized = normalizeParticipantPhone(phone);
  if (!/^1\d{10}$/.test(normalized)) return null;
  const member = await db.findMemberByPhone(normalized);
  if (member) {
    const link = await db.linkSubmissionMember(eventId, fromNum, member);
    if (!link.error) {
      const full = await db.findMemberById(member.memberId);
      if (full) {
        full.meta = full.meta || {};
        full.meta.eventBinding = {
          eventId,
          number: fromNum,
          linkedAt: new Date().toISOString(),
        };
        full.meta.updatedAt = new Date().toISOString();
        await db.upsertMember(full);
      }
      return link.submission;
    }
  }
  const phoneLink = await db.linkSubmissionPhoneOnly(eventId, fromNum, normalized);
  if (phoneLink.error) return null;
  return phoneLink.submission;
}

async function enrichSubmissionsWithMembers(eventId, list) {
  const boundMembers = await db.findMembersByEventBinding(eventId);
  const boundByNumber = new Map(
    boundMembers
      .filter((m) => m.meta?.eventBinding?.number != null)
      .map((m) => [Number(m.meta.eventBinding.number), m])
  );
  const memberCache = new Map();
  const out = [];
  for (const s of list) {
    const sub = { ...s };
    if (sub.memberId) {
      let m = memberCache.get(sub.memberId);
      if (!m) {
        m = await db.findMemberById(sub.memberId);
        if (m) memberCache.set(sub.memberId, m);
      }
      if (m) {
        if (!hasMemberContact(sub.memberLink)) {
          sub.memberLink = profileToMemberLink(m.profile, sub.memberLink?.linkedAt);
        } else if (m.profile?.phone && !sub.memberLink?.phone) {
          sub.memberLink = { ...sub.memberLink, phone: m.profile.phone };
        }
      }
      out.push(sub);
      continue;
    }
    const bound = boundByNumber.get(sub.from);
    if (bound) {
      sub.memberId = bound.memberId;
      sub.memberLink = profileToMemberLink(bound.profile, bound.meta?.eventBinding?.linkedAt);
      if (!s.memberId) {
        await db.linkSubmissionMember(eventId, sub.from, bound);
      }
      out.push(sub);
      continue;
    }
    const phone = String(sub.memberLink?.phone || '').replace(/\s/g, '');
    if (/^1\d{10}$/.test(phone)) {
      let byPhone = memberCache.get(`phone:${phone}`);
      if (!byPhone) {
        byPhone = await db.findMemberByPhone(phone);
        if (byPhone) memberCache.set(`phone:${byPhone.memberId}`, byPhone);
        memberCache.set(`phone:${phone}`, byPhone);
      }
      if (byPhone) {
        sub.memberId = byPhone.memberId;
        sub.memberLink = profileToMemberLink(byPhone.profile, sub.memberLink?.linkedAt);
        if (!s.memberId) {
          await db.linkSubmissionMember(eventId, sub.from, byPhone);
        }
      }
    }
    out.push(sub);
  }
  return out;
}

app.get('/api/submissions', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const eventId = requireEventQuery(req, res);
  if (!eventId) return;
  if (!(await db.hasEventConfig(eventId))) {
    return res.status(403).json({ error: '活动未配置', code: 'NOT_CONFIGURED' });
  }
  const list = await enrichSubmissionsWithMembers(eventId, await db.listSubmissions(eventId));
  const config = await db.getEventConfig(eventId);
  const pickCount = list.reduce((n, s) => n + (s.picks?.length || 0), 0);
  res.json({
    eventId,
    count: list.length,
    pickCount,
    linkedCount: list.filter((s) => hasMemberContact(s.memberLink)).length,
    submissions: list,
    config,
  });
});

app.get('/api/submissions/status', async (req, res) => {
  const eventId = requireEventQuery(req, res);
  if (!eventId) return;
  if (!(await db.hasEventConfig(eventId))) {
    return res.status(403).json({ error: '活动未配置', code: 'NOT_CONFIGURED' });
  }
  const from = parseInt(req.query.from, 10);
  if (isNaN(from) || from < 1) return res.status(400).json({ error: '无效编号' });
  const phone = normalizeParticipantPhone(req.query.phone);
  if (!/^1\d{10}$/.test(phone)) {
    return res.status(400).json({ error: '请先绑定手机号', code: 'PHONE_REQUIRED' });
  }
  const access = await verifyParticipantAccess(eventId, from, phone);
  if (!access.ok) {
    return res.status(access.code === 'PHONE_MISMATCH' ? 403 : 400).json({
      error: access.error,
      code: access.code || 'ACCESS_DENIED',
    });
  }
  const list = await enrichSubmissionsWithMembers(eventId, await db.listSubmissions(eventId));
  const found = list.find((s) => s.from === from);
  const foundPhone = normalizeParticipantPhone(found?.memberLink?.phone);
  const submitted = !!found && (!foundPhone || foundPhone === phone);
  res.json({
    submitted,
    submission: submitted ? found : null,
    verified: true,
  });
});

app.post('/api/submissions/claim-number', async (req, res) => {
  const { eventId: rawEventId, from, phone, gender } = req.body || {};
  const eventId = parseEventId(rawEventId);
  if (!eventId) return res.status(400).json({ error: '缺少或无效的活动 ID' });
  if (!(await db.hasEventConfig(eventId))) {
    return res.status(403).json({ error: '活动未配置', code: 'NOT_CONFIGURED' });
  }
  const num = parseInt(from, 10);
  if (isNaN(num) || num < 1) return res.status(400).json({ error: '无效编号' });
  if (gender && !['男', '女'].includes(gender)) {
    return res.status(400).json({ error: '请选择性别' });
  }
  const config = attachSelectWindow(await db.getEventConfig(eventId));
  const presetRules = await applyNumberPresetRules(eventId, num, phone, gender, config);
  if (presetRules.error) {
    return res.status(400).json({ error: presetRules.error, code: presetRules.code });
  }
  const formGender = presetRules.formGender;
  const normalizedPhone = normalizeParticipantPhone(phone);
  const memberByPhone = await db.findMemberByPhone(normalizedPhone);
  const genderErr = validateMemberGenderMatch(memberByPhone, formGender);
  if (genderErr) {
    return res.status(400).json({ error: genderErr, code: 'GENDER_MISMATCH' });
  }
  const result = await db.claimEventNumber(eventId, num, phone, formGender);
  if (result.error) return res.status(400).json({ error: result.error });

  const member = result.member;
  if (member) {
    const full = await db.findMemberById(member.memberId);
    if (full) {
      full.meta = full.meta || {};
      full.meta.eventBinding = {
        eventId,
        number: num,
        linkedAt: new Date().toISOString(),
      };
      full.meta.updatedAt = new Date().toISOString();
      await db.upsertMember(full);
    }
  }

  const list = await db.listSubmissions(eventId);
  const sub = list.find((s) => s.from === num);
  const subPhone = normalizeParticipantPhone(sub?.memberLink?.phone);
  const submitted = !!sub && (!subPhone || subPhone === normalizedPhone);
  let submission = null;
  if (submitted) {
    submission = await applyClaimToSubmission(eventId, num, phone);
    if (submission) {
      const enriched = await enrichSubmissionsWithMembers(eventId, [submission]);
      submission = enriched[0] || submission;
    }
  }

  res.json({
    ok: true,
    claim: result.claim,
    submitted,
    submission,
    preset: presetRules.preset,
    member: member ? {
      name: member.profile?.name,
      wechat: member.profile?.wechat,
      phone: member.profile?.phone,
    } : null,
  });
});

app.post('/api/submissions/bind-by-phone', async (req, res) => {
  const { eventId: rawEventId, from, phone } = req.body || {};
  const eventId = parseEventId(rawEventId);
  if (!eventId) return res.status(400).json({ error: '缺少或无效的活动 ID' });
  if (!(await db.hasEventConfig(eventId))) {
    return res.status(403).json({ error: '活动未配置', code: 'NOT_CONFIGURED' });
  }
  const num = parseInt(from, 10);
  if (isNaN(num) || num < 1) return res.status(400).json({ error: '无效编号' });
  const normalized = String(phone || '').replace(/\s/g, '');
  if (!/^1\d{10}$/.test(normalized)) {
    return res.status(400).json({ error: '请填写正确的 11 位手机号' });
  }
  const member = await db.findMemberByPhone(normalized);
  if (member) {
    const link = await db.linkSubmissionMember(eventId, num, member);
    if (link.error) return res.status(400).json(link);
    const full = await db.findMemberById(member.memberId);
    if (full) {
      full.meta = full.meta || {};
      full.meta.eventBinding = {
        eventId,
        number: num,
        linkedAt: new Date().toISOString(),
      };
      full.meta.updatedAt = new Date().toISOString();
      await db.upsertMember(full);
    }
    return res.json({
      ok: true,
      bound: 'full',
      submission: link.submission,
      member: {
        name: member.profile?.name,
        wechat: member.profile?.wechat,
        phone: member.profile?.phone,
      },
    });
  }
  const phoneLink = await db.linkSubmissionPhoneOnly(eventId, num, normalized);
  if (phoneLink.error) return res.status(400).json(phoneLink);
  res.json({
    ok: true,
    bound: 'phone',
    needsProfile: true,
    submission: phoneLink.submission,
    message: '手机号已绑定，请补充会员资料（姓名、微信）',
  });
});

async function buildRecommendationsPayload(eventId, mySub, list, options) {
  const config = options?.config || attachSelectWindow(await db.getEventConfig(eventId));
  const allMembers = Array.isArray(options?.members) ? options.members : await members.readMembers();
  const limit = options?.limit || 3;
  return heartpickTags.buildRecommendations({
    mySub,
    eventSubs: list,
    members: allMembers,
    config,
    limit: Math.max(limit, 12),
    randomPick: options?.randomPick !== false,
    blurAll: options?.blurAll !== false,
  });
}

app.post('/api/submissions/vibe', async (req, res) => {
  const { eventId: rawEventId, from, phone, vibeTags } = req.body || {};
  const eventId = parseEventId(rawEventId);
  if (!eventId) return res.status(400).json({ error: '缺少或无效的活动 ID' });
  if (!(await db.hasEventConfig(eventId))) {
    return res.status(403).json({ error: '活动未配置', code: 'NOT_CONFIGURED' });
  }
  const num = parseInt(from, 10);
  if (isNaN(num) || num < 1) return res.status(400).json({ error: '无效编号' });
  const list = await enrichSubmissionsWithMembers(eventId, await db.listSubmissions(eventId));
  const sub = list.find((s) => s.from === num);
  if (!sub) return res.status(404).json({ error: '请先完成心动互选提交' });
  const tags = heartpickTags.sanitizeVibeTags(vibeTags);
  await db.updateSubmissionVibeTags(eventId, num, tags);
  sub.vibeTags = tags;
  if (phone) {
    const normalized = String(phone || '').replace(/\s/g, '');
    if (!/^1\d{10}$/.test(normalized)) {
      return res.status(400).json({ error: '请填写正确的手机号' });
    }
    const member = await db.findMemberByPhone(normalized);
    if (member) {
      const link = await db.linkSubmissionMember(eventId, num, member);
      if (!link.error) {
        const full = await db.findMemberById(member.memberId);
        if (full) {
          full.meta = full.meta || {};
          full.meta.eventBinding = { eventId, number: num, linkedAt: new Date().toISOString() };
          full.meta.updatedAt = new Date().toISOString();
          await db.upsertMember(full);
        }
        return res.json({ ok: true, submission: { ...link.submission, vibeTags: tags } });
      }
      return res.status(400).json(link);
    }
    const phoneLink = await db.linkSubmissionPhoneOnly(eventId, num, normalized);
    if (phoneLink.error) return res.status(400).json(phoneLink);
    return res.json({ ok: true, submission: { ...phoneLink.submission, vibeTags: tags } });
  }
  res.json({ ok: true, submission: sub });
});

app.get('/api/submissions/recommendations', async (req, res) => {
  const eventId = requireEventQuery(req, res);
  if (!eventId) return;
  if (!(await db.hasEventConfig(eventId))) {
    return res.status(403).json({ error: '活动未配置', code: 'NOT_CONFIGURED' });
  }
  const from = parseInt(req.query.from, 10);
  if (isNaN(from) || from < 1) return res.status(400).json({ error: '无效编号' });
  const phone = normalizeParticipantPhone(req.query.phone);
  if (!/^1\d{10}$/.test(phone)) {
    return res.status(400).json({ error: '请先绑定手机号', code: 'PHONE_REQUIRED' });
  }
  const access = await verifyParticipantAccess(eventId, from, phone);
  if (!access.ok) {
    return res.status(access.code === 'PHONE_MISMATCH' ? 403 : 400).json({
      error: access.error,
      code: access.code || 'ACCESS_DENIED',
    });
  }
  const list = await enrichSubmissionsWithMembers(eventId, await db.listSubmissions(eventId));
  const mySub = list.find((s) => s.from === from);
  if (!mySub) return res.status(404).json({ error: '未找到该编号的提交记录' });
  const limit = Math.min(6, Math.max(2, parseInt(req.query.limit, 10) || 3));
  const stage = String(req.query.stage || 'phone').slice(0, 16);
  const randomPick = req.query.random !== '0';
  const rec = await buildRecommendationsPayload(eventId, mySub, list, {
    limit,
    randomPick,
    blurAll: stage !== 'full',
  });
  const items = rec.items.slice(0, limit);
  const hints = {
    phone: '根据你的标签，随机匹配几位同频异性（信息已模糊处理）',
    profile: '资料已保存 · 完成煤球测评后可看更准的契合推荐',
    assessment: '结合测评结果，为你匹配的契合对象（仍做隐私模糊）',
    full: '完整推荐列表',
  };
  res.json({
    ok: true,
    eventId,
    from,
    stage,
    myTags: rec.myTags,
    myTagLabels: heartpickTags.labelsForTags(rec.myTags),
    items,
    hint: hints[stage] || hints.phone,
    nextStep: stage === 'phone'
      ? { action: 'profile', label: '填写详细资料，看更多契合度' }
      : stage === 'profile'
        ? { action: 'assessment', label: '完成煤球测评，解锁更准推荐' }
        : null,
  });
});

app.get('/api/submissions/recommendations-batch', async (req, res) => {
  if (!(await requireAdminPin(req, res, { minRole: adminAuth.ROLES.STAFF }))) return;
  const eventId = requireEventQuery(req, res);
  if (!eventId) return;
  if (!(await db.hasEventConfig(eventId))) {
    return res.status(403).json({ error: '活动未配置', code: 'NOT_CONFIGURED' });
  }
  const list = await enrichSubmissionsWithMembers(eventId, await db.listSubmissions(eventId));
  const limit = Math.min(6, Math.max(2, parseInt(req.query.limit, 10) || 3));
  const config = attachSelectWindow(await db.getEventConfig(eventId));
  const allMembers = await members.readMembers();
  const map = {};
  for (const mySub of list) {
    const rec = await buildRecommendationsPayload(eventId, mySub, list, {
      limit,
      randomPick: false,
      blurAll: false,
      config,
      members: allMembers,
    });
    map[mySub.from] = {
      myTags: rec.myTags,
      myTagLabels: heartpickTags.labelsForTags(rec.myTags),
      items: rec.items,
    };
  }
  res.json({ ok: true, eventId, limit, map });
});

app.post('/api/submissions', async (req, res) => {
  const { eventId: rawEventId, from, gender, picks, vibeTags, phone } = req.body || {};
  const eventId = parseEventId(rawEventId);
  if (!eventId) return res.status(400).json({ error: '缺少或无效的活动 ID' });
  if (!(await db.hasEventConfig(eventId))) {
    return res.status(403).json({ error: '活动未配置', code: 'NOT_CONFIGURED' });
  }
  const config = attachSelectWindow(await db.getEventConfig(eventId));
  if (!isSubmissionSelectOpen(config)) {
    const closedByDeadline = config.closedReason === 'deadline';
    return res.status(403).json({
      error: closedByDeadline
        ? '活动填写已截止，无法再提交心动互选'
        : `心动互选挑选已开放 ${config.selectDurationHours || SELECT_DURATION_HOURS_DEFAULT} 小时，挑选已截止`,
      code: closedByDeadline ? 'SELECT_DEADLINE_PASSED' : 'SELECT_WINDOW_CLOSED',
      selectDeadline: config.selectDeadline || null,
      selectClosesAt: config.selectClosesAt || null,
    });
  }
  if (config.status !== 'open') {
    return res.status(403).json({ error: '互选已结束，无法提交', code: 'EVENT_CLOSED' });
  }
  const num = parseInt(from, 10);
  if (isNaN(num) || num < 1) return res.status(400).json({ error: '无效编号' });
  const normalizedPhone = normalizeParticipantPhone(phone);
  if (!/^1\d{10}$/.test(normalizedPhone)) {
    return res.status(400).json({ error: '请先完成编号与手机号绑定', code: 'PHONE_REQUIRED' });
  }
  const access = await verifyParticipantAccess(eventId, num, normalizedPhone);
  if (!access.ok) {
    return res.status(access.code === 'PHONE_MISMATCH' ? 403 : 400).json({
      error: access.error,
      code: access.code || 'ACCESS_DENIED',
    });
  }
  const claim = await db.getEventNumberClaim(eventId, num);
  if (!claim || claim.phone !== normalizedPhone) {
    return res.status(403).json({ error: '请先完成编号与手机号绑定', code: 'CLAIM_REQUIRED' });
  }
  if (!gender || !['男', '女'].includes(gender)) {
    return res.status(400).json({ error: '请选择性别' });
  }
  const preset = await db.getEventNumberPreset(eventId, num);
  if (preset) {
    if (preset.phone !== normalizedPhone) {
      return res.status(403).json({ error: '手机号与编号预设不匹配', code: 'PHONE_MISMATCH' });
    }
    if (gender !== preset.gender) {
      return res.status(400).json({
        error: `该编号预设性别为【${preset.gender}】，请核对`,
        code: 'PRESET_GENDER_MISMATCH',
      });
    }
  }
  let boundMember = null;
  if (claim.memberId) {
    boundMember = await db.findMemberById(claim.memberId);
  }
  if (!boundMember) {
    boundMember = await db.findMemberByPhone(normalizedPhone);
  }
  const submitGenderErr = validateMemberGenderMatch(boundMember, gender);
  if (submitGenderErr) {
    return res.status(400).json({ error: submitGenderErr, code: 'GENDER_MISMATCH' });
  }
  if (!Array.isArray(picks) || picks.length === 0) {
    return res.status(400).json({ error: '请至少选择 1 个心动编号' });
  }
  const cleanPicks = [...new Set(
    picks.map((p) => parseInt(p, 10)).filter((p) => !isNaN(p) && p !== num)
  )].sort((a, b) => a - b);
  if (cleanPicks.length === 0) return res.status(400).json({ error: '无效的心动编号' });

  const list = await db.listSubmissions(eventId);
  if (list.some((s) => s.from === num)) {
    return res.status(409).json({
      error: '该编号已完成互选，不可重复提交',
      submission: list.find((s) => s.from === num),
    });
  }

  const submission = {
    eventId,
    from: num,
    gender,
    picks: cleanPicks,
    vibeTags: heartpickTags.sanitizeVibeTags(vibeTags),
    timestamp: new Date().toISOString(),
  };
  const err = validateSubmission(submission, config);
  if (err) return res.status(400).json({ error: err });

  await db.insertSubmission(submission);
  const linked = await applyClaimToSubmission(eventId, num, normalizedPhone);
  const total = (await db.listSubmissions(eventId)).length;
  res.json({
    ok: true,
    submission: linked ? { ...submission, ...linked } : submission,
    total,
  });
});

async function clearMemberEventBindingForNumber(eventId, fromNum) {
  const num = parseInt(fromNum, 10);
  if (isNaN(num) || num < 1) return false;
  const allMembers = await members.readMembers();
  let changed = false;
  for (const member of allMembers) {
    const binding = member.meta?.eventBinding;
    if (!binding || binding.eventId !== eventId || Number(binding.number) !== num) continue;
    member.meta = member.meta || {};
    delete member.meta.eventBinding;
    member.meta.updatedAt = new Date().toISOString();
    await db.upsertMember(member);
    changed = true;
  }
  return changed;
}

app.delete('/api/submissions', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const eventId = requireEventQuery(req, res);
  if (!eventId) return;
  if (!(await db.hasEventConfig(eventId))) {
    return res.status(403).json({ error: '活动未配置', code: 'NOT_CONFIGURED' });
  }
  const from = parseInt(req.query.from, 10);
  if (!isNaN(from) && from >= 1) {
    const result = await db.deleteSubmission(eventId, from);
    if (!result.deleted) {
      return res.status(404).json({ error: `编号 ${from} 暂无记录` });
    }
    await clearMemberEventBindingForNumber(eventId, from);
    const total = (await db.listSubmissions(eventId)).length;
    return res.json({
      ok: true,
      eventId,
      from,
      total,
      submissionRemoved: result.submissionRemoved,
      claimReleased: result.claimRemoved,
    });
  }
  await db.clearSubmissions(eventId);
  res.json({ ok: true, eventId, cleared: true });
});

app.get('/api/members/config', async (req, res) => {
  const config = await members.readMemberConfig();
  res.json({
    membershipDays: config.membershipDays,
    defaultTier: config.defaultTier,
    registrationEnabled: config.registrationEnabled !== false,
  });
});

app.put('/api/members/config', async (req, res) => {
  const { membershipDays, defaultTier, adminPin, registrationEnabled } = req.body || {};
  // 修改全局 ADMIN_PIN 等于发放后台万能钥匙，必须超管；普通配置至少 admin
  const changingPin = adminPin != null && String(adminPin).trim() !== '';
  if (!(await requireAdminPin(req, res, {
    minRole: changingPin ? adminAuth.ROLES.SUPER_ADMIN : adminAuth.ROLES.ADMIN,
  }))) return;
  const config = await members.writeMemberConfig({
    membershipDays,
    defaultTier,
    adminPin,
    registrationEnabled,
  });
  if (config.error) return res.status(400).json(config);
  res.json({
    ok: true,
    config: {
      membershipDays: config.membershipDays,
      defaultTier: config.defaultTier,
      registrationEnabled: config.registrationEnabled !== false,
    },
  });
});

app.get('/api/manage/security/status', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  res.json(await members.getAdminSecurityStatus());
});

app.post('/api/manage/security/change-pin', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  if (!requireAdminPermission(req, res, adminPermissions.PERMISSION_KEYS.SYSTEM_SECURITY)) return;
  const { oldPin, newPin } = req.body || {};
  const result = await members.changeAdminPin(oldPin, newPin);
  if (result.error) return res.status(400).json(result);
  await adminAuth.writeAudit(req, 'change_admin_pin', 'security');
  res.json(result);
});

app.post('/api/auth/admin/login', async (req, res) => {
  try {
    const { username, password } = req.body || {};
    const result = await adminAuth.login(username, password, req);
    if (result.error) {
      const status = result.code === 'RATE_LIMITED' || result.code === 'ACCOUNT_LOCKED' ? 429 : 401;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '登录失败' });
  }
});

app.get('/api/auth/admin/session', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const user = req.auth.adminUser;
  res.json({
    ok: true,
    user,
    method: req.auth.method,
    expiresIn: adminAuth.ADMIN_SESSION_TTL_SEC,
  });
});

app.post('/api/auth/admin/change-password', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const { oldPassword, newPassword } = req.body || {};
  const result = await adminUsers.changeOwnPassword(req.auth.adminUser, oldPassword, newPassword);
  if (result.error) return res.status(400).json(result);
  await adminAuth.writeAudit(req, 'change_password', 'admin');
  res.json(result);
});

app.get('/api/manage/security/overview', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  if (!requireAdminPermission(req, res, adminPermissions.PERMISSION_KEYS.SYSTEM_SECURITY)) return;
  const [pinStatus, overview] = await Promise.all([
    members.getAdminSecurityStatus(),
    adminAuth.getSecurityOverview(),
  ]);
  res.json({ ...overview, pinStatus });
});

app.get('/api/manage/security/audit-log', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  if (!requireAdminPermission(req, res, adminPermissions.PERMISSION_KEYS.SYSTEM_AUDIT)) return;
  const filters = {
    page: req.query.page,
    pageSize: req.query.pageSize,
    q: req.query.q,
    action: req.query.action,
  };
  const pageSize = Math.min(50, Math.max(1, parseInt(filters.pageSize, 10) || 10));
  const page = Math.max(1, parseInt(filters.page, 10) || 1);
  const [rows, total] = await Promise.all([
    db.listAdminAuditLog(filters),
    db.countAdminAuditLog(filters),
  ]);
  res.json({
    ok: true,
    rows,
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  });
});

app.get('/api/manage/admin-users/picker', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  res.json(await adminUsers.listAdminPicker());
});

app.get('/api/manage/admin-users', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  if (!requireAdminPermission(req, res, adminPermissions.PERMISSION_KEYS.SYSTEM_USERS)) return;
  const result = await adminUsers.listUsers(req.auth.adminUser);
  if (result.error) return res.status(403).json(result);
  res.json(result);
});

app.get('/api/manage/admin-permissions/catalog', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  res.json({ ok: true, catalog: adminUsers.getPermissionCatalog() });
});

app.post('/api/manage/admin-users', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  if (!requireAdminPermission(req, res, adminPermissions.PERMISSION_KEYS.SYSTEM_USERS)) return;
  const result = await adminUsers.createUser(req.auth.adminUser, req.body || {});
  if (result.error) return res.status(400).json(result);
  await adminAuth.writeAudit(req, 'create_admin_user', 'admin', { username: result.user?.username });
  res.json(result);
});

app.patch('/api/manage/admin-users/:adminId', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  if (!requireAdminPermission(req, res, adminPermissions.PERMISSION_KEYS.SYSTEM_USERS)) return;
  const result = await adminUsers.updateUser(req.auth.adminUser, req.params.adminId, req.body || {});
  if (result.error) return res.status(400).json(result);
  await adminAuth.writeAudit(req, 'update_admin_user', 'admin', {
    adminId: req.params.adminId,
    username: result.user?.username,
  });
  res.json(result);
});

app.put('/api/manage/admin-users/:adminId/roles', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const roleIds = Array.isArray(req.body?.roleIds) ? req.body.roleIds : [];
  const result = await rbacRolesApi.assignUserRoles(req.auth.adminUser, req.params.adminId, roleIds);
  if (result.error) return res.status(result.code === 'FORBIDDEN' ? 403 : 400).json(result);
  const row = await db.findAdminUserById(req.params.adminId);
  res.json({ ok: true, user: row ? await adminUsers.mapUserAsync(row) : null });
});

app.get('/api/manage/rbac/roles', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await rbacRolesApi.listRoles(req.auth.adminUser);
  if (result.error) return res.status(result.code === 'FORBIDDEN' ? 403 : 400).json(result);
  res.json(result);
});

app.get('/api/manage/rbac/roles/:roleId', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await rbacRolesApi.getRole(req.params.roleId, req.auth.adminUser);
  if (result.error) return res.status(result.code === 'FORBIDDEN' ? 403 : 404).json(result);
  res.json(result);
});

app.post('/api/manage/rbac/roles', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await rbacRolesApi.createRole(req.auth.adminUser, req.body || {});
  if (result.error) return res.status(result.code === 'FORBIDDEN' ? 403 : 400).json(result);
  res.json(result);
});

app.patch('/api/manage/rbac/roles/:roleId', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await rbacRolesApi.updateRole(req.auth.adminUser, req.params.roleId, req.body || {});
  if (result.error) return res.status(result.code === 'FORBIDDEN' ? 403 : 400).json(result);
  res.json(result);
});

app.delete('/api/manage/rbac/roles/:roleId', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await rbacRolesApi.deleteRole(req.auth.adminUser, req.params.roleId);
  if (result.error) return res.status(result.code === 'FORBIDDEN' ? 403 : 400).json(result);
  res.json(result);
});

app.post('/api/manage/rbac/roles/:roleId/copy', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await rbacRolesApi.copyRole(req.auth.adminUser, req.params.roleId, req.body || {});
  if (result.error) return res.status(result.code === 'FORBIDDEN' ? 403 : 400).json(result);
  res.json(result);
});

app.get('/api/manage/rbac/roles/:roleId/users', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await rbacRolesApi.listRoleUsers(req.auth.adminUser, req.params.roleId);
  if (result.error) return res.status(result.code === 'FORBIDDEN' ? 403 : 400).json(result);
  res.json(result);
});

app.get('/api/manage/rbac/permissions/tree', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await rbacRolesApi.getPermissionTree(req.auth.adminUser);
  if (result.error) return res.status(result.code === 'FORBIDDEN' ? 403 : 400).json(result);
  res.json(result);
});

app.get('/api/manage/rbac/nav-menus', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await rbacRolesApi.getNavMenus(req.auth.adminUser);
  if (result.error) return res.status(result.code === 'FORBIDDEN' ? 403 : 400).json(result);
  res.json(result);
});

app.get('/api/manage/rbac/permissions', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await rbacRolesApi.listPermissions(req.auth.adminUser);
  if (result.error) return res.status(result.code === 'FORBIDDEN' ? 403 : 400).json(result);
  res.json(result);
});

app.patch('/api/manage/rbac/permissions/:code', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await rbacRolesApi.updatePermission(req.auth.adminUser, req.params.code, req.body || {});
  if (result.error) return res.status(result.code === 'FORBIDDEN' ? 403 : 400).json(result);
  res.json(result);
});

function buildRegisterUrlWithRef(req, adminId) {
  return members.buildAdminRegisterUrl(getRegisterPublicBaseUrl(req), adminId);
}

app.get('/api/members/register/status', async (req, res) => {
  try {
    const ref = String(req.query.ref || '').trim();
    const channel = String(req.query.channel || req.query.client || req.query.platform || '')
      .trim()
      .toLowerCase();
    const isMiniChannel =
      channel === 'miniprogram'
      || channel === 'mini_program'
      || channel === 'mini-program'
      || channel === 'wx_miniprogram'
      || channel === 'wechat_mp';
    const base = getPublicBaseUrl(req);
    const registerBase = getRegisterPublicBaseUrl(req);

    // 小程序自助登记：只看全局开关，不要求工作人员专属链接
    if (!ref && isMiniChannel) {
      const enabled = await members.isRegistrationEnabled();
      return res.json({
        enabled,
        registrationEnabled: enabled,
        linkRequired: false,
        channel: 'miniprogram',
        registerUrl: buildRegisterUrl(req),
        loginUrl: `${base}/member-login.html`,
        publicBaseUrl: registerBase,
      });
    }

    if (!ref) {
      return res.json({
        enabled: false,
        registrationEnabled: false,
        linkRequired: true,
        registerUrl: buildRegisterUrl(req),
        loginUrl: `${base}/member-login.html`,
        publicBaseUrl: registerBase,
      });
    }
    const row = await db.findAdminUserById(ref);
    if (!row || row.status !== 'active') {
      return res.json({
        enabled: false,
        registrationEnabled: false,
        invalidRef: true,
        registerUrl: buildRegisterUrl(req),
        loginUrl: `${base}/member-login.html`,
        publicBaseUrl: registerBase,
      });
    }
    const enabled = await members.isAdminRegistrationLinkEnabled(ref);
    res.json({
      enabled,
      registrationEnabled: enabled,
      registerUrl: buildRegisterUrlWithRef(req, ref),
      loginUrl: `${base}/member-login.html`,
      publicBaseUrl: registerBase,
      ref,
      adminName: row.display_name || row.username || '',
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/auth/config', async (req, res) => {
  try {
    const config = await memberAccount.getAuthConfig();
    const base = getPublicBaseUrl(req);
    const redirectUri = `${base}/member-login.html`;
    const oauth = wechatOAuth.buildOAuthAuthorizeUrl(redirectUri, 'meiqiu_login');
    res.json({
      ...config,
      loginUrl: `${base}/member-login.html`,
      registerUrl: buildRegisterUrl(req),
      publicBaseUrl: base,
      wechatOAuthUrl: oauth.ok ? oauth.url : '',
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/auth/register', async (req, res) => {
  try {
    const result = await memberAccount.registerAccount(req.body || {});
    if (result.error) {
      const status = result.code === 'REGISTRATION_CLOSED' ? 403
        : result.notFound ? 404
          : 400;
      return res.status(status).json(result);
    }
    console.log(`[auth/register] ${result.updated ? 'existing' : 'new'} ${result.session?.memberId} phone=${req.body?.phone || ''}`);
    res.json(result);
  } catch (e) {
    console.error('[auth/register] failed:', e);
    res.status(500).json({ error: '注册失败，请稍后重试' });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const result = await memberAccount.loginByPhone(req.body?.phone);
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    console.error('[auth/login] failed:', e);
    res.status(500).json({ error: '登录失败，请稍后重试' });
  }
});

const phoneSmsAuth = require('./phone-sms-auth');

app.post('/api/auth/sms/send', async (req, res) => {
  try {
    const result = await phoneSmsAuth.sendSmsCode(req.body?.phone);
    if (result.error) {
      return res.status(429).json(result);
    }
    res.json(result);
  } catch (e) {
    console.error('[auth/sms/send] failed:', e);
    res.status(500).json({ error: '验证码发送失败' });
  }
});

app.post('/api/auth/sms/verify', async (req, res) => {
  try {
    const result = await phoneSmsAuth.verifySmsCode(req.body?.phone, req.body?.code);
    if (result.error) {
      return res.status(400).json(result);
    }
    res.json(result);
  } catch (e) {
    console.error('[auth/sms/verify] failed:', e);
    res.status(500).json({ error: '验证码校验失败' });
  }
});

app.post('/api/auth/sms/check-token', async (req, res) => {
  try {
    const result = phoneSmsAuth.assertVerifyToken(req.body?.phone, req.body?.verifyToken);
    if (result.error) {
      return res.status(400).json(result);
    }
    const member = await require('./db').findMemberByPhone(result.phone);
    const membersMod = require('./members');
    const registered = !!(member && !membersMod.isExpired(member.expiresAt));
    res.json({
      ok: true,
      phone: result.phone,
      registered,
      needRegister: !registered,
    });
  } catch (e) {
    res.status(500).json({ error: '验证状态无效' });
  }
});

/**
 * 小程序登录/注册
 * Body: { loginCode, phoneCode, name? }
 * - loginCode: wx.login 返回
 * - phoneCode: button getPhoneNumber 返回
 */
app.post('/api/auth/miniprogram/verify-phone', async (req, res) => {
  try {
    const result = await memberAccount.miniprogramVerifyPhone(req.body || {});
    if (result.error) {
      const status = result.errcode ? 502 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    console.error('[auth/miniprogram/verify-phone] failed:', e);
    res.status(500).json({ error: '手机号验证失败，请稍后重试' });
  }
});

app.post('/api/auth/miniprogram/bind-after-register', async (req, res) => {
  try {
    const result = await memberAccount.miniprogramBindAfterRegister(req.body || {});
    if (result.error) {
      const status = result.code === 'NOT_REGISTERED' ? 404
        : /CONFLICT|EXPIRED/.test(result.code || '') ? 409
          : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    console.error('[auth/miniprogram/bind-after-register] failed:', e);
    res.status(500).json({ error: '登录绑定失败，请稍后重试' });
  }
});

/** 仅用 wx.login code 换 openid（支付前补绑，不强制完整登录态） */
app.post('/api/auth/miniprogram/openid', async (req, res) => {
  try {
    const code = req.body?.loginCode || req.body?.code || req.body?.wxCode;
    const session = await wechatOAuth.exchangeMiniProgramCode(code);
    if (session.error) {
      return res.status(400).json(session);
    }
    const openid = String(session.openid || '').trim();
    if (!openid) return res.status(400).json({ error: '未获取到微信 openid' });

    const memberId = String(req.body?.memberId || req.body?.member_id || '').trim();
    const phone = String(req.body?.phone || '').replace(/\D/g, '');
    try {
      if (memberId || phone) {
        let member = memberId ? await db.findMemberById(memberId) : null;
        if (!member && /^1\d{10}$/.test(phone)) member = await db.findMemberByPhone(phone);
        if (member) {
          member.meta = member.meta || {};
          if (!member.meta.wechatOpenid) {
            member.meta.wechatOpenid = openid;
            member.meta.wechatBoundAt = new Date().toISOString();
            member.meta.wechatBindSource = 'pay-openid';
            await db.upsertMember(member);
          }
          await db.upsertAppUser({
            memberId: member.memberId,
            phone: member.profile?.phone || phone || '',
            openid,
            nickname: member.profile?.name || member.profile?.nickname || '嘿！煤球君',
            lastLoginAt: new Date().toISOString(),
          });
        }
      }
    } catch (e) {
      console.warn('[auth/miniprogram/openid] bind skip:', e.message);
    }

    res.json({ ok: true, openid, unionid: session.unionid || '' });
  } catch (e) {
    console.error('[auth/miniprogram/openid] failed:', e);
    res.status(500).json({ error: '获取微信身份失败，请稍后重试' });
  }
});

app.post('/api/auth/miniprogram/login', async (req, res) => {
  try {
    const result = await memberAccount.miniprogramLogin(req.body || {});
    if (result.error) {
      const status = result.code === 'REGISTRATION_CLOSED' ? 403
        : result.code === 'NOT_REGISTERED' || result.needRegister ? 404
          : /CONFLICT|ORPHAN/.test(result.code || '') ? 409
            : result.errcode ? 502
              : 400;
      return res.status(status).json(result);
    }
    console.log(`[auth/miniprogram] ${result.isNewUser ? 'register' : 'login'} ${result.session?.memberId} openid=${result.user?.openid?.slice(0, 8) || ''}`);
    res.json(result);
  } catch (e) {
    console.error('[auth/miniprogram/login] failed:', e);
    if (e && e.code) {
      const status = /CONFLICT|EXPIRED/.test(String(e.code)) ? 409 : 400;
      return res.status(status).json({ error: e.message || '登录失败', code: e.code });
    }
    res.status(500).json({ error: '小程序登录失败，请稍后重试' });
  }
});

app.post('/api/auth/session', async (req, res) => {
  try {
    const body = req.body || {};
    const auth = await memberAuth.resolveAuthenticatedMember(req, body);
    if (auth.error) {
      return res.status(auth.status || 401).json({ error: auth.error, code: auth.code });
    }
    const result = await memberAccount.getSession({
      memberId: auth.member.memberId,
      token: auth.member.token,
      phone: auth.member.profile?.phone,
    });
    if (result.error) return res.status(401).json(result);
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: '获取登录状态失败' });
  }
});

app.post('/api/auth/wechat/login', async (req, res) => {
  try {
    const body = req.body || {};
    const result = await memberAccount.loginByWechatCode(body.code || body.wxCode, {
      prefer: body.wxPrefer || 'auto',
    });
    if (result.error) {
      const status = result.needRegister ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    console.error('[auth/wechat/login] failed:', e);
    res.status(500).json({ error: '微信登录失败' });
  }
});

app.post('/api/auth/wechat/bind', async (req, res) => {
  try {
    const body = req.body || {};
    let memberId = body.memberId;
    let token = body.token;
    let phone = body.phone;

    if (!memberId || !token) {
      const auth = await memberAuth.resolveAuthenticatedMember(req, body);
      if (auth.member) {
        memberId = auth.member.memberId;
        token = auth.member.token;
        phone = phone || auth.member.profile?.phone;
      }
    }

    const result = await memberAccount.bindWechat({
      ...body,
      memberId,
      token,
      phone,
    });
    if (result.error) {
      const status = result.notFound ? 404 : result.code === 'AUTH_REQUIRED' ? 401 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    console.error('[auth/wechat/bind] failed:', e);
    res.status(500).json({ error: '微信绑定失败' });
  }
});

app.get('/api/auth/wechat/authorize-url', (req, res) => {
  const base = getPublicBaseUrl(req);
  const redirect = String(req.query.redirect || `${base}/member-login.html`).trim();
  const result = wechatOAuth.buildOAuthAuthorizeUrl(redirect, req.query.state || 'meiqiu_login');
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

app.put('/api/members/register/gate', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const admin = req.auth?.adminUser;
  if (!admin?.adminId || admin.adminId === 'legacy-pin') {
    return res.status(403).json({ error: '请使用账号密码登录后再管理登记链接' });
  }
  const { enabled, registrationEnabled } = req.body || {};
  const raw = enabled != null ? enabled : registrationEnabled;
  if (typeof raw !== 'boolean') {
    return res.status(400).json({ error: '请提供 enabled（true/false）' });
  }
  const out = await members.setAdminRegistrationLinkGate(admin.adminId, raw);
  if (out.error) return res.status(400).json(out);
  const registerBase = getRegisterPublicBaseUrl(req);
  res.json({
    ok: true,
    enabled: out.registrationEnabled,
    registrationEnabled: out.registrationEnabled,
    registerUrl: buildRegisterUrlWithRef(req, admin.adminId),
    ref: admin.adminId,
    adminName: admin.displayName || admin.username || '',
    publicBaseUrl: registerBase,
    lanIp: getLanIp() || undefined,
    updatedAt: out.updatedAt,
  });
});

app.patch('/api/members/register/gate', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const admin = req.auth?.adminUser;
  if (!admin?.adminId || admin.adminId === 'legacy-pin') {
    return res.status(403).json({ error: '请使用账号密码登录后再管理登记链接' });
  }
  const { enabled, registrationEnabled } = req.body || {};
  const raw = enabled != null ? enabled : registrationEnabled;
  if (typeof raw !== 'boolean') {
    return res.status(400).json({ error: '请提供 enabled（true/false）' });
  }
  const out = await members.setAdminRegistrationLinkGate(admin.adminId, raw);
  if (out.error) return res.status(400).json(out);
  const registerBase = getRegisterPublicBaseUrl(req);
  res.json({
    ok: true,
    enabled: out.registrationEnabled,
    registrationEnabled: out.registrationEnabled,
    registerUrl: buildRegisterUrlWithRef(req, admin.adminId),
    ref: admin.adminId,
    adminName: admin.displayName || admin.username || '',
    publicBaseUrl: registerBase,
    lanIp: getLanIp() || undefined,
    updatedAt: out.updatedAt,
  });
});

app.get('/api/manage/members/register/gate', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const admin = req.auth?.adminUser;
  if (!admin?.adminId || admin.adminId === 'legacy-pin') {
    return res.status(403).json({ error: '请使用账号密码登录后再管理登记链接' });
  }
  const enabled = await members.isAdminRegistrationLinkEnabled(admin.adminId);
  const globalConfig = await members.readMemberConfig();
  const adminTier = await members.getAdminDefaultTier(admin.adminId);
  const registerBase = getRegisterPublicBaseUrl(req);
  res.json({
    enabled,
    registrationEnabled: enabled,
    registerUrl: buildRegisterUrlWithRef(req, admin.adminId),
    ref: admin.adminId,
    adminName: admin.displayName || admin.username || '',
    defaultTier: adminTier || globalConfig.defaultTier,
    publicBaseUrl: registerBase,
    lanIp: getLanIp() || undefined,
  });
});

app.get('/api/manage/members/register/config', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const admin = req.auth?.adminUser;
  if (!admin?.adminId || admin.adminId === 'legacy-pin') {
    return res.status(403).json({ error: '请使用账号密码登录后再配置默认等级' });
  }
  const globalConfig = await members.readMemberConfig();
  const adminTier = await members.getAdminDefaultTier(admin.adminId);
  res.json({
    defaultTier: adminTier || globalConfig.defaultTier,
    globalDefaultTier: globalConfig.defaultTier,
  });
});

app.put('/api/manage/members/register/config', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const admin = req.auth?.adminUser;
  if (!admin?.adminId || admin.adminId === 'legacy-pin') {
    return res.status(403).json({ error: '请使用账号密码登录后再配置默认等级' });
  }
  const { defaultTier } = req.body || {};
  const out = await members.setAdminDefaultTier(admin.adminId, defaultTier);
  if (out.error) return res.status(400).json(out);
  res.json({ ok: true, defaultTier: out.defaultTier, updatedAt: out.updatedAt });
});

app.get('/api/members/register/qrcode', async (req, res) => {
  try {
    const rawUrl = req.query.url != null ? String(req.query.url).trim() : '';
    const url = rawUrl || buildRegisterUrl(req);
    const png = await QRCode.toBuffer(url, {
      width: Math.min(512, Math.max(200, parseInt(req.query.size, 10) || 280)),
      margin: 2,
      color: { dark: '#111111', light: '#ffffff' },
    });
    res.set('Cache-Control', 'no-store');
    res.type('png').send(png);
  } catch (e) {
    res.status(500).json({ error: e.message || '生成二维码失败' });
  }
});

app.post('/api/members/register', async (req, res) => {
  try {
    const body = { ...(req.body || {}) };
    const clientHint = String(
      req.get('x-client')
      || req.get('x-meiqiu-client')
      || req.get('x-requested-with')
      || ''
    ).toLowerCase();
    if (
      !body.channel
      && (/miniprogram|mini[_-]?program|wechat[_-]?mp|wx[_-]?mp/.test(clientHint)
        || clientHint === 'miniprogram')
    ) {
      body.channel = 'miniprogram';
    }
    const result = await members.registerMember(body);
    if (result.error) {
      if (result.code === 'REGISTRATION_CLOSED' || result.code === 'REGISTRATION_LINK_REQUIRED') {
        return res.status(403).json(result);
      }
      const status = result.member ? 409 : 400;
      return res.status(status).json(result);
    }
    const eventId = parseEventId(body.eventId);
    const eventNumber = parseInt(body.eventNumber, 10);
    if (eventId && !isNaN(eventNumber) && eventNumber >= 1) {
      if (!(await db.hasEventConfig(eventId))) {
        result.linkWarning = '活动未配置，未能绑定编号';
      } else {
        const full = await members.findMember(result.member.memberId);
        const link = await db.linkSubmissionMember(eventId, eventNumber, full);
        if (link.error) {
          result.linkWarning = link.error;
        } else {
          result.linkedSubmission = link.submission;
        }
      }
    }
    console.log(`[register] ${result.updated ? 'updated' : 'new'} ${result.member.memberId} phone=${body.phone || ''}`);
    res.json(result);
  } catch (e) {
    console.error('[register] failed:', e);
    res.status(500).json({ error: '资料保存失败，请稍后重试或联系主理人' });
  }
});

app.post('/api/members/verify', async (req, res) => {
  const { memberId, token, phone } = req.body || {};
  const phoneRaw = phone || req.body?.profile?.phone;
  if (phoneRaw != null && String(phoneRaw).trim() !== '') {
    if (!(await requireAdminPin(req, res))) return;
    return res.json(await members.verifyMemberByPhone(phoneRaw));
  }
  if (!memberId) return res.status(400).json({ error: '缺少会员 ID 或手机号' });
  const id = String(memberId).trim();
  let proof = String(token || '').trim();
  if (!proof) {
    // 现场按编号核验属于后台操作，必须有管理员身份，不能匿名拿完整资料
    if (!(await requireAdminPin(req, res))) return;
    const member = await members.findMember(id);
    if (!member) return res.status(404).json({ valid: false, reason: 'not_found', message: '未找到该会员' });
    proof = member.token;
  }
  res.json(await members.verifyMember(id, proof));
});

app.post('/api/manage/members/verify-by-phone', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const phone = req.body?.phone || req.body?.profile?.phone;
  if (phone == null || !String(phone).trim()) {
    return res.status(400).json({ error: '请提供手机号' });
  }
  res.json(await members.verifyMemberByPhone(phone));
});

app.get('/api/members/verify/:memberId', async (req, res) => {
  const token = String(req.query.token || '').trim();
  if (!token) {
    return res.status(401).json({ error: '缺少会员凭证', code: 'AUTH_REQUIRED' });
  }
  res.json(await members.verifyMember(req.params.memberId, token));
});

app.post('/api/manage/verifications', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await verifications.recordVerification(req.body || {}, req);
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

app.get('/api/manage/verifications/stats', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  res.json(await verifications.getStats());
});

app.get('/api/manage/verifications', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  res.json(await verifications.listVerifications(req, {
    page: req.query.page,
    pageSize: req.query.pageSize,
    q: req.query.q || req.query.search,
    memberId: req.query.memberId,
  }));
});

app.delete('/api/manage/verifications/:verificationId', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await verifications.deleteVerification(req.params.verificationId);
  if (result.error) return res.status(404).json(result);
  res.json(result);
});

app.get('/api/members', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await manage.listMembersEnriched(req, {
    page: req.query.page,
    pageSize: req.query.pageSize,
    q: req.query.q || req.query.search,
    status: req.query.status,
    gender: req.query.gender,
    follow: req.query.follow,
    city: req.query.city,
    hometown: req.query.hometown,
    address: req.query.address,
    occupation: req.query.occupation,
    phone: req.query.phone,
    wechat: req.query.wechat,
    mbti: req.query.mbti,
    housing: req.query.housing,
    education: req.query.education,
    income: req.query.income,
    source: req.query.source,
    sourceKeyword: req.query.sourceKeyword,
    registeredByAdminId: req.query.registeredByAdminId,
    seeking: req.query.seeking,
    loveExperience: req.query.loveExperience,
    sincerityStyle: req.query.sincerityStyle,
    workPace: req.query.workPace,
    careerLovePriority: req.query.careerLovePriority,
    nearTermFocus: req.query.nearTermFocus,
    ageMin: req.query.ageMin,
    ageMax: req.query.ageMax,
    heightMin: req.query.heightMin,
    heightMax: req.query.heightMax,
    registeredFrom: req.query.registeredFrom,
    registeredTo: req.query.registeredTo,
    expiresFrom: req.query.expiresFrom,
    expiresTo: req.query.expiresTo,
    marital: req.query.marital,
    children: req.query.children,
    appearanceType: req.query.appearanceType,
    appearanceScoreMin: req.query.appearanceScoreMin,
    appearanceScoreMax: req.query.appearanceScoreMax,
    complete: req.query.complete,
    tier: req.query.tier,
    planType: req.query.planType,
    chip: req.query.chip || (req.query.filter === 'noAssessment' ? 'noAssessment' : undefined),
    chips: req.query.chips || req.query.chip || (req.query.filter === 'noAssessment' ? 'noAssessment' : undefined),
    assessed: req.query.assessed,
    materials: req.query.materials,
    profileReview: req.query.profileReview,
    archived: req.query.archived,
    sort: req.query.sort,
    lite: req.query.lite,
    full: req.query.full,
  });
  if (result.error) {
    return res.status(result.code === 'FORBIDDEN' ? 403 : 400).json(result);
  }
  res.json(result);
});

app.post('/api/members/:memberId/follow-log', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await manage.addFollowLog(req.params.memberId, req.body || {}, req);
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

app.post('/api/members/:memberId/follow-log/:logId/ai-suggestions', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await manage.generateFollowLogAiSuggestions(
    req.params.memberId,
    req.params.logId,
    req
  );
  if (result.error) {
    const status = result.code === 'FORBIDDEN' ? 403 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

app.post('/api/manage/members/:memberId/follow-log/:logId/ai-suggestions', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await manage.generateFollowLogAiSuggestions(
    req.params.memberId,
    req.params.logId,
    req
  );
  if (result.error) {
    const status = result.code === 'FORBIDDEN' ? 403 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

/** 跟进 AI 红娘 · 配置状态与传参摘要（管理端调试） */
app.get('/api/manage/members/:memberId/follow-log/:logId/ai-suggestions/preview', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const followAi = require('./member-ai-follow-suggestions');
  const db = require('./db');
  const member = await db.findMemberById(req.params.memberId);
  if (!member) return res.status(404).json({ error: '会员不存在' });
  const logId = String(req.params.logId || '').trim();
  const followLog = (member.meta?.followLogs || []).find((l) => l.id === logId);
  if (!followLog) return res.status(404).json({ error: '跟进记录不存在' });
  const context = await followAi.buildFollowGrowthContext(req.params.memberId, member, followLog);
  res.json({
    ok: true,
    status: followAi.getFollowAiStatus(),
    contextSummary: followAi.summarizeContextForDebug(context),
    userPromptPreview: require('./ai-prompt/member-follow-growth-suggestions').buildUserPrompt(context).slice(0, 2000),
  });
});

async function handleProfileEditVerify(req, res) {
  try {
    const editToken = String(
      req.body?.editToken
      || req.query.editToken
      || req.headers['x-profile-edit-token']
      || ''
    ).trim().replace(/ /g, '+');
    if (!editToken) {
      return res.status(400).json({ error: '缺少编辑链接参数', code: 'EDIT_TOKEN_MISSING' });
    }
    const hintedId = String(
      req.body?.memberId || req.query.memberId || ''
    ).trim();
    const resolved = profileEditToken.resolve(editToken);
    if (!resolved) {
      return res.status(403).json({
        error: '编辑链接无效或已过期，请联系主理人重新获取',
        code: 'EDIT_LINK_EXPIRED',
      });
    }
    if (hintedId && hintedId !== resolved.memberId) {
      return res.status(403).json({
        error: '编辑链接无效或已过期，请联系主理人重新获取',
        code: 'EDIT_LINK_EXPIRED',
      });
    }
    const member = await members.findMember(resolved.memberId);
    if (!member) return res.status(404).json({ error: '会员不存在', code: 'MEMBER_NOT_FOUND' });
    // 编辑页用 <img src> 拉文件，必须带短时 access 签名
    const photos = await memberPhotos.listPhotos(resolved.memberId, req, { signedAccess: true });
    res.json({
      ok: true,
      member: members.publicMember(member, { self: true }),
      photos,
      expiresAt: profileEditToken.expiresAtIso(editToken),
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
}

// 必须写在 /api/members/:memberId 之前，避免被当成 memberId=profile-edit
app.get('/api/members/profile-edit/verify', handleProfileEditVerify);
app.post('/api/members/profile-edit/verify', handleProfileEditVerify);

app.get('/api/members/:memberId', async (req, res) => {
  const auth = await memberAccess.requireMemberRead(req, res, req.params.memberId);
  if (!auth) return;
  const member = auth.isAdmin
    ? await manage.enrichMemberWithAssets(req, auth.member)
    : members.publicMember(auth.member, { admin: false, self: auth.isSelf });
  res.json({ member });
});

app.post('/api/manage/members/:memberId/profile-edit-link', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    const memberId = String(req.params.memberId || '').trim();
    const member = await members.findMember(memberId);
    if (!member) return res.status(404).json({ error: '会员不存在' });
    const editToken = profileEditToken.sign(memberId, profileEditToken.DEFAULT_TTL_SEC);
    if (!editToken) return res.status(500).json({ error: '无法生成编辑链接，请检查服务器配置' });
    const expiresAt = profileEditToken.expiresAtIso(editToken);
    const url = `${getPublicBaseUrl(req)}/member-register.html?edit=1&editToken=${encodeURIComponent(editToken)}`;
    res.json({ ok: true, editToken, expiresAt, url });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/assessment/questions', (req, res) => {
  res.json(assessment.getQuestions());
});

app.post('/api/members/lookup-by-phone', async (req, res) => {
  const result = await members.lookupMemberByPhoneForSelf(req.body?.phone);
  if (result.error) {
    const status = result.error.includes('未找到') ? 404 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

app.post('/api/tuesday-match/enroll', async (req, res) => {
  const body = req.body || {};
  const enrollOpts = tuesdayMiniprogramCompat.buildEnrollOptionsFromBody(body);
  const result = await dateDropMatch.enrollByPhone(body.phone, enrollOpts);
  if (result.needMicroQuestions) {
    return res.json(result);
  }
  if (result.error) {
    const status = result.notFound ? 404 : 400;
    return res.status(status).json(result);
  }
  res.json(tuesdayMiniprogramCompat.enrichTuesdayApiResponse(result));
});

app.get('/api/tuesday-match/micro-questions', async (req, res) => {
  const phone = String(req.query.phone || '').trim();
  const digits = phone.replace(/\D/g, '');
  if (!/^1\d{10}$/.test(digits)) {
    return res.status(400).json({ error: '请输入正确的 11 位手机号' });
  }
  const member = await db.findMemberByPhone(digits);
  if (!member) return res.status(404).json({ error: '未找到该手机号' });
  const enrollmentService = require('./services/tuesday-match-enrollment.service');
  const result = await enrollmentService.getMicroQuestionPreview(member.memberId, { member });
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

app.post('/api/tuesday-match/micro-questions/submit', async (req, res) => {
  const body = req.body || {};
  const digits = String(body.phone || '').replace(/\D/g, '');
  if (!/^1\d{10}$/.test(digits)) {
    return res.status(400).json({ error: '请输入正确的 11 位手机号' });
  }
  const member = await db.findMemberByPhone(digits);
  if (!member) return res.status(404).json({ error: '未找到该手机号' });
  const enrollmentService = require('./services/tuesday-match-enrollment.service');
  const result = await enrollmentService.submitMicroAnswersOnly(member.memberId, body.answers);
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

app.post('/api/tuesday-match/learning-questions/skip', async (req, res) => {
  const body = req.body || {};
  const digits = String(body.phone || '').replace(/\D/g, '');
  if (!/^1\d{10}$/.test(digits)) {
    return res.status(400).json({ error: '请输入正确的 11 位手机号' });
  }
  const member = await db.findMemberByPhone(digits);
  if (!member) return res.status(404).json({ error: '未找到该手机号' });
  const evolutionFlags = require('./services/tuesday-v3/feature-flags-v3');
  if (!evolutionFlags.isLearningEvolutionEnabled()) {
    return res.json({ ok: true, skipped: true, legacy: true });
  }
  const evolution = require('./services/tuesday-v3/learning/learning-evolution-orchestrator');
  const weekKey = body.weekKey || require('./date-drop-match').resolveDefaultWeekKey();
  const result = await evolution.skipQuestions(member.memberId, weekKey);
  res.json(result);
});

/**
 * 给会员侧响应补上周期时间快照（schedule / scheduleCustom）。
 *
 * 小程序 utils/tuesday-schedule.js 会吸收这个快照，
 * 从而在接口响应里就直接拿到「报名 / 匹配 / 意向确认 / 见面」四段时间，
 * 不必再单独请求 /api/tuesday-match/schedule。
 */
function attachScheduleSnapshot(payload) {
  if (!payload || !payload.ok || !payload.weekKey) return payload;
  try {
    const schedule = tuesdaySchedule.buildSchedulePayload(payload.weekKey);
    if (!schedule) return payload;
    return { ...payload, schedule, scheduleCustom: false };
  } catch (e) {
    return payload;
  }
}

app.get('/api/tuesday-match/schedule', (req, res) => {
  try {
    // 小程序 utils/tuesday-schedule.js 拉取四段时间（报名 / 匹配 / 意向确认 / 见面）
    const weekKey = String(req.query.weekKey || '').slice(0, 10);
    const schedule = tuesdaySchedule.buildSchedulePayload(weekKey);
    if (!schedule) {
      return res.status(400).json({ error: '周次参数无效' });
    }
    const phase = tuesdaySchedule.getWeekPhase(weekKey);
    res.json({
      ok: true,
      weekKey: schedule.weekKey,
      custom: false,
      phase: phase.phase,
      schedule,
    });
  } catch (e) {
    console.error('[tuesday-match/schedule]', e);
    res.status(500).json({ error: e.message || '加载周期时间失败' });
  }
});

app.post('/api/tuesday-match/preferences', async (req, res) => {
  const body = req.body || {};
  const result = await dateDropMatch.savePreferencesByPhone(body.phone, {
    autoEnroll: Object.prototype.hasOwnProperty.call(body, 'autoEnroll')
      ? body.autoEnroll
      : undefined,
    weeklyMood: Object.prototype.hasOwnProperty.call(body, 'weeklyMood')
      ? body.weeklyMood
      : undefined,
  });
  if (result.error) return res.status(400).json(result);
  res.json(tuesdayMiniprogramCompat.enrichTuesdayApiResponse(attachScheduleSnapshot(result)));
});

app.post('/api/tuesday-match/cancel-enrollment', async (req, res) => {
  const result = await dateDropMatch.cancelEnrollmentByPhone(req.body?.phone);
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

app.get('/api/tuesday-match/result', async (req, res) => {
  const result = await matchConsumeLayer.getResultByPhoneWithOrchestrator(req.query.phone);
  if (result.error) return res.status(400).json(result);
  res.json(tuesdayMiniprogramCompat.enrichTuesdayApiResponse(attachScheduleSnapshot(result)));
});

app.get('/api/tuesday-match/v2.2/learning', async (req, res) => {
  const weekKey = req.query.weekKey ? String(req.query.weekKey).slice(0, 16) : null;
  const phone = req.query.phone ? String(req.query.phone).trim() : '';
  let memberId = null;
  if (phone) {
    const member = await db.findMemberByPhone(phone);
    if (!member) return res.status(400).json({ error: '未找到该手机号会员' });
    memberId = member.memberId;
  }
  const result = await dateDropMatch.getLearningV22Report(weekKey, {
    topLimit: req.query.limit != null ? parseInt(req.query.limit, 10) : undefined,
    memberId,
  });
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

app.post('/api/tuesday-match/consent', async (req, res) => {
  const result = await dateDropMatch.submitMatchConsent(req.body?.phone, req.body);
  if (result.error) return res.status(400).json(result);
  res.json(tuesdayMiniprogramCompat.enrichTuesdayApiResponse(result));
});

app.post('/api/tuesday-match/arrival', async (req, res) => {
  const result = await dateDropMatch.submitMatchArrival(req.body?.phone, req.body);
  if (result.error) return res.status(400).json(result);
  res.json(tuesdayMiniprogramCompat.enrichTuesdayApiResponse(result));
});

app.post('/api/tuesday-match/feedback', async (req, res) => {
  const result = await dateDropMatch.submitMatchFeedback(req.body?.phone, req.body);
  if (result.error) return res.status(400).json(result);

  if (result.weekKey && result.memberId) {
    try {
      const row = await db.findTuesdayMatchResultForMember(result.memberId, result.weekKey);
      const partnerId = row
        ? (row.member_a_id === result.memberId ? row.member_b_id : row.member_a_id)
        : result.partnerId;
      const learn = await learningEngineV3.onDateFeedback({
        memberId: result.memberId,
        partnerId,
        weekKey: result.weekKey,
        feedback: req.body || {},
        resultRow: row,
      });
      if (learn.microQuestions) {
        result.postFeedbackMicroQuestions = learn.microQuestions;
      }
    } catch (err) {
      console.warn('[tuesday-v3] feedback learning failed:', err.message);
    }
    setImmediate(() => {
      matchOrchestrator.computeFeedbackMetrics(result.weekKey).catch(() => {});
    });
  }
  res.json(tuesdayMiniprogramCompat.enrichTuesdayApiResponse(result));
});

app.get('/api/manage/tuesday-match/overview', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const weekKey = req.query.weekKey ? String(req.query.weekKey).slice(0, 16) : null;
  res.json(await dateDropMatch.getAdminOverview(weekKey));
});

app.get('/api/manage/tuesday-match/enroll-limits', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  res.json({ ok: true, enrollLimits: await dateDropMatch.getTuesdayEnrollLimits() });
});

app.post('/api/manage/tuesday-match/enroll-limits', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    const result = await dateDropMatch.setTuesdayEnrollLimits(req.body || {});
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '保存报名人数限制失败' });
  }
});

app.get('/api/manage/tuesday-match/score-config', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  res.json({ ok: true, scoreConfig: await dateDropMatch.getTuesdayMatchScoreConfig() });
});

app.post('/api/manage/tuesday-match/score-config', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    const result = await dateDropMatch.setTuesdayMatchScoreConfig(req.body || {});
    res.json(result);
  } catch (e) {
    const status = e?.code === 'SCORE_WEIGHT_SUM' ? 400 : 500;
    res.status(status).json({
      error: e.message || '保存评分配置失败',
      code: e.code || undefined,
      weightSum: e.weightSum,
      scoreConfig: e.config,
    });
  }
});

app.get('/api/manage/tuesday-match/ai-dashboard', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const weekKey = req.query.weekKey ? String(req.query.weekKey).slice(0, 16) : null;
  const topLimit = req.query.limit != null ? parseInt(req.query.limit, 10) : undefined;
  const result = await dateDropMatch.getAdminAiDashboard(weekKey, { topLimit });
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

app.get('/api/manage/tuesday-match/ai-intelligence', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const weekKey = req.query.weekKey ? String(req.query.weekKey).slice(0, 16) : null;
  const topLimit = req.query.limit != null ? parseInt(req.query.limit, 10) : undefined;
  const result = await dateDropMatch.getAdminAiIntelligence(weekKey, { topLimit });
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

app.get('/api/manage/tuesday-match/orchestrator-v2', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const weekKey = req.query.weekKey ? String(req.query.weekKey).slice(0, 16) : dateDropMatch.resolveDefaultWeekKey();
  res.json(await matchOrchestrator.getOrchestratorStatus(weekKey));
});

app.get('/api/manage/tuesday-match/v2.2/learning', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const weekKey = req.query.weekKey ? String(req.query.weekKey).slice(0, 16) : null;
  const topLimit = req.query.limit != null ? parseInt(req.query.limit, 10) : undefined;
  const result = await dateDropMatch.getAdminLearningV22Report(weekKey, { topLimit });
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

app.post('/api/manage/tuesday-match/v2.2/learning/regenerate', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const body = req.body || {};
  const weekKey = body.weekKey || req.query.weekKey || null;
  const result = await dateDropMatch.regenerateAdminLearningV22(weekKey, {
    clearCache: body.clearCache !== false,
  });
  res.json(result);
});

app.get('/api/manage/tuesday-match/preference-vector', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const memberId = req.query.memberId ? String(req.query.memberId).trim() : '';
  if (!memberId) return res.status(400).json({ error: '请提供 memberId' });
  const preferenceVector = require('./tuesday-ai/preference-vector-service');
  const result = await preferenceVector.getPreferenceVector(memberId);
  res.json({ ok: true, memberId, ...result });
});

app.get('/api/manage/tuesday-match/learning-bias-rank', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const learningBiasRanking = require('./tuesday-ai/learning-bias-ranking-service');
  const memberId = req.query.memberId ? String(req.query.memberId).trim() : '';
  const weekKey = req.query.weekKey ? String(req.query.weekKey).slice(0, 10) : '';
  const pinnedPartnerId = req.query.pinnedPartnerId ? String(req.query.pinnedPartnerId).trim() : '';
  if (!memberId || !weekKey) {
    return res.status(400).json({ error: '请提供 memberId 与 weekKey' });
  }
  const result = await learningBiasRanking.buildLearningRankedCandidatesForMember({
    memberId,
    weekKey,
    pinnedPartnerId: pinnedPartnerId || undefined,
    limit: req.query.limit != null ? parseInt(req.query.limit, 10) : 15,
  });
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

app.get('/api/manage/tuesday-match/ai-reason', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const weekKey = req.query.weekKey ? String(req.query.weekKey).slice(0, 16) : null;
  const memberA = req.query.memberA ? String(req.query.memberA).trim() : '';
  const memberB = req.query.memberB ? String(req.query.memberB).trim() : '';
  const result = await dateDropMatch.getAdminTuesdayAiReason(weekKey, memberA, memberB);
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

app.post('/api/manage/tuesday-match/ai-reason/regenerate', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const body = req.body || {};
  const weekKey = body.weekKey || req.query.weekKey || null;
  const memberA = body.memberA || req.query.memberA || '';
  const memberB = body.memberB || req.query.memberB || '';
  const result = await dateDropMatch.regenerateAdminTuesdayAiReason(weekKey, memberA, memberB, {
    force: body.force !== false,
    isRetry: !!body.isRetry || !!body.retry,
    fullRecalc: !!body.fullRecalc || !!body.full_recalc,
  });
  if (result.error && !result.ai_reason && !result.interpretation) {
    const status = result.code === 'NOT_CONFIGURED' ? 503 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

app.post('/api/manage/tuesday-match/fit-reasons/generate', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const body = req.body || {};
  const weekKey = body.weekKey || req.query.weekKey || dateDropMatch.resolveDefaultWeekKey();
  const result = await dateDropMatch.regenerateAdminFitReasons(weekKey, {
    force: body.force !== false,
  });
  if (result.error || result.ok === false) {
    const status = result.code === 'NOT_CONFIGURED' ? 503 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

app.post('/api/manage/tuesday-match/run', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const weekKey = req.body?.weekKey || dateDropMatch.resolveDefaultWeekKey();
  const scoreConfig = req.body?.scoreConfig && typeof req.body.scoreConfig === 'object'
    ? req.body.scoreConfig
    : null;
  const result = await tuesdayMatchEntry.runTuesdayWeeklyMatch(weekKey, {
    force: true,
    scoreConfig,
  });
  res.json(result);
});

app.get('/api/manage/tuesday-match/v3/status', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const weekKey = req.query.weekKey ? String(req.query.weekKey).slice(0, 16) : dateDropMatch.resolveDefaultWeekKey();
  res.json(await tuesdayMatchEntry.getStatus(weekKey));
});

app.get('/api/manage/tuesday-match/learning-dashboard', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const weekKey = req.query.weekKey ? String(req.query.weekKey).slice(0, 16) : dateDropMatch.resolveDefaultWeekKey();
  const learningDashboard = require('./services/tuesday-v3/learning/learning-dashboard');
  res.json(await learningDashboard.buildLearningDashboard(weekKey, {
    limit: req.query.limit,
  }));
});

app.get('/api/manage/tuesday-match/learning-dashboard/:memberId', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const learningDashboard = require('./services/tuesday-v3/learning/learning-dashboard');
  res.json(await learningDashboard.getMemberDashboard(req.params.memberId));
});

app.get('/api/manage/tuesday-match/candidates', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const weekKey = req.query.weekKey ? String(req.query.weekKey).slice(0, 16) : null;
  const q = req.query.q ? String(req.query.q).trim() : '';
  res.json(await dateDropMatch.getAdminCandidates(weekKey, q));
});

app.get('/api/manage/tuesday-match/abnormal-members', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const weekKey = req.query.weekKey ? String(req.query.weekKey).slice(0, 16) : null;
  res.json(await dateDropMatch.listAdminAbnormalMembers(weekKey, {
    q: req.query.q || '',
    page: req.query.page,
    pageSize: req.query.pageSize,
  }));
});

app.post('/api/manage/tuesday-match/enroll', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const weekKey = req.body?.weekKey || dateDropMatch.resolveDefaultWeekKey();
  const result = await dateDropMatch.adminEnrollMembers(weekKey, req.body?.memberIds);
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

app.post('/api/manage/tuesday-match/cancel', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const weekKey = req.body?.weekKey || dateDropMatch.resolveDefaultWeekKey();
  const result = await dateDropMatch.adminCancelEnrollments(weekKey, req.body?.memberIds);
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

app.post('/api/manage/tuesday-match/delete-pairs', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const weekKey = req.body?.weekKey || dateDropMatch.resolveDefaultWeekKey();
  const result = await dateDropMatch.adminDeletePairs(weekKey, req.body?.pairIds);
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

app.post('/api/manage/tuesday-match/ban', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const weekKey = req.body?.weekKey || dateDropMatch.resolveDefaultWeekKey();
  const result = await dateDropMatch.adminBanMemberFromWeek(
    weekKey,
    req.body?.memberId,
    req.body?.note,
  );
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

app.post('/api/manage/tuesday-match/restore-normal', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const weekKey = req.body?.weekKey || dateDropMatch.resolveDefaultWeekKey();
  const result = await dateDropMatch.adminRestoreMemberNormal(
    weekKey,
    req.body?.memberId,
    req.body?.note,
  );
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

app.get('/api/manage/tuesday-match/applications', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const weekKey = req.query.weekKey ? String(req.query.weekKey).slice(0, 16) : null;
  const limit = req.query.limit ? parseInt(req.query.limit, 10) : 100;
  res.json(await dateDropMatch.getAdminApplicationLogs(weekKey, limit));
});

app.post('/api/manage/tuesday-match/mood-status', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const weekKey = req.body?.weekKey || dateDropMatch.resolveDefaultWeekKey();
  const result = await dateDropMatch.adminSetEnrollmentMoodStatus(
    weekKey,
    req.body?.memberId,
    req.body?.moodStatus,
    req.body?.note,
  );
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

app.post('/api/manage/tuesday-match/complaint-status', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const weekKey = req.body?.weekKey || dateDropMatch.resolveDefaultWeekKey();
  const result = await dateDropMatch.adminSetComplaintStatus(
    weekKey,
    req.body?.feedbackId,
    req.body?.status,
    req.body?.note,
  );
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

app.get('/api/places/search', async (req, res) => {
  try {
    res.json(await placeSearch.searchPlaces(req.query));
  } catch (err) {
    res.status(500).json({
      places: [],
      error: err.message || '地点搜索失败',
    });
  }
});

app.get('/api/social-activities', async (req, res) => {
  try {
    res.json(await socialActivities.listPublicActivities(req.query, req));
  } catch (e) {
    console.error('[social-activities] list failed:', e);
    res.status(500).json({ error: String(e.message || e) });
  }
});

app.get('/api/social-activities/categories', (_req, res) => {
  res.json(socialActivities.listCategories());
});

app.get('/api/social-activities/mine', async (req, res) => {
  const result = await socialActivities.getMemberOverview(
    req.query.phone,
    req,
    req.query.memberId || req.query.member_id
  );
  if (result.error) {
    const status = result.notFound ? 404 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

async function respondSocialActivityHostCapability(req, res) {
  try {
    const result = await socialActivityHost.getHostCapability(
      req.query.phone || req.body?.phone,
      req.query.memberId || req.query.member_id
    );
    if (result.error && result.notFound) {
      return res.status(404).json(result);
    }
    if (result.error) return res.status(400).json(result);
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '查询主理人权限失败' });
  }
}

app.get('/api/social-activities/host-capability', respondSocialActivityHostCapability);
/** 兼容小程序 create-access 别名（与 host-capability 相同，受活动主理人授权控制） */
app.get('/api/social-activities/create-access', respondSocialActivityHostCapability);

app.get('/api/social-activities/hosts/by-phone/:phone', async (req, res) => {
  try {
    const result = await socialActivityHost.getHostProfile('', req.params.phone, req);
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '加载主理人失败' });
  }
});

app.get('/api/social-activities/hosts/:hostMemberId', async (req, res) => {
  try {
    const result = await socialActivityHost.getHostProfile(
      req.params.hostMemberId,
      req.query.phone,
      req
    );
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '加载主理人失败' });
  }
});

app.get('/api/social-activities/:activityId/participants', async (req, res) => {
  try {
    const result = await socialActivities.getActivityParticipants(
      req.params.activityId,
      req.query.phone,
      req,
      req.query.memberId || req.query.member_id
    );
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '加载报名人员失败' });
  }
});

app.get('/api/social-activities/:activityId/feed', async (req, res) => {
  try {
    const result = await socialActivityCommunity.listActivityFeed(
      req.params.activityId,
      req.query.phone,
      req.query.memberId || req.query.member_id
    );
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '加载动态失败' });
  }
});

app.post('/api/social-activities/:activityId/feed', async (req, res) => {
  try {
    const result = await socialActivityCommunity.postActivityFeed(
      req.params.activityId,
      req.body?.phone,
      req.body || {},
      req.body?.memberId || req.body?.member_id
    );
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.status(201).json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '发布动态失败' });
  }
});

app.delete('/api/social-activities/:activityId/feed/:feedId', async (req, res) => {
  try {
    const result = await socialActivityCommunity.deleteActivityFeed(
      req.params.activityId,
      req.params.feedId,
      req.query.phone,
      req.query.memberId || req.query.member_id
    );
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '删除动态失败' });
  }
});

app.get('/api/social-activities/:activityId/album', async (req, res) => {
  try {
    const result = await socialActivityCommunity.listActivityAlbum(
      req.params.activityId,
      req.query.phone,
      req.query.memberId || req.query.member_id,
      req
    );
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '加载影集失败' });
  }
});

app.post(
  '/api/social-activities/:activityId/album',
  activityImages.uploadImageMiddleware(),
  async (req, res) => {
    try {
      const body = req.body || {};
      const result = await socialActivityCommunity.uploadActivityAlbumPhoto(
        req.params.activityId,
        body.phone,
        req.file,
        body,
        body.memberId || body.member_id,
        req
      );
      if (result.error) {
        const status = result.notFound ? 404 : 400;
        return res.status(status).json(result);
      }
      res.status(201).json(result);
    } catch (e) {
      res.status(500).json({ error: e.message || '上传影集失败' });
    }
  }
);

app.delete('/api/social-activities/:activityId/album/:albumId', async (req, res) => {
  try {
    const result = await socialActivityCommunity.deleteActivityAlbumPhoto(
      req.params.activityId,
      req.params.albumId,
      req.query.phone,
      req.query.memberId || req.query.member_id
    );
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '删除影集失败' });
  }
});

app.get('/api/social-activities/:activityId/album-file/:fileName', async (req, res) => {
  try {
    const result = socialActivityCommunity.serveAlbumFile(
      req.params.activityId,
      req.params.fileName,
      res
    );
    if (result.error) {
      return res.status(result.status || 404).json({ error: result.error });
    }
  } catch (e) {
    res.status(500).json({ error: e.message || '加载照片失败' });
  }
});

app.get('/api/social-activities/:activityId/cover', async (req, res) => {
  const result = activityImages.serveCover(req.params.activityId, res);
  if (result.error) {
    return res.status(result.status || 404).json({ error: result.error });
  }
});

app.get('/api/social-activities/:activityId/images/:imageIndex', async (req, res) => {
  const result = activityImages.serveGalleryImage(
    req.params.activityId,
    req.params.imageIndex,
    res
  );
  if (result.error) {
    return res.status(result.status || 404).json({ error: result.error });
  }
});

app.post(
  '/api/social-activities/:activityId/images',
  activityImages.uploadImageMiddleware(),
  async (req, res) => {
    const body = req.body || {};
    const result = await socialActivities.uploadGalleryImageByPhone(
      req.params.activityId,
      body.phone,
      req.file,
      req,
      body.memberId || body.member_id
    );
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.status(201).json(result);
  }
);

app.put('/api/social-activities/:activityId/images/reorder', async (req, res) => {
  const body = req.body || {};
  const indices = Array.isArray(body.indices) ? body.indices : [];
  const result = await socialActivities.reorderGalleryImagesByPhone(
    req.params.activityId,
    body.phone,
    indices,
    req,
    body.memberId || body.member_id
  );
  if (result.error) {
    const status = result.notFound ? 404 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

app.post(
  '/api/social-activities/:activityId/cover',
  activityImages.uploadMiddleware(),
  async (req, res) => {
    const body = req.body || {};
    const result = await socialActivities.uploadCoverByPhone(
      req.params.activityId,
      body.phone,
      req.file,
      req,
      body.memberId || body.member_id
    );
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.status(201).json(result);
  }
);

app.delete('/api/social-activities/:activityId/images/:imageIndex', async (req, res) => {
  const result = await socialActivities.deleteGalleryImageByPhone(
    req.params.activityId,
    req.params.imageIndex,
    req.query.phone,
    req,
    req.query.memberId || req.query.member_id
  );
  if (result.error) {
    const status = result.notFound ? 404 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

app.post('/api/social-activities/:activityId/check-in', async (req, res) => {
  const result = await socialActivities.confirmCheckInByPhone(
    req.params.activityId,
    req.body?.phone,
    req,
    req.body?.memberId || req.body?.member_id
  );
  if (result.error) {
    const status = result.notFound ? 404 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

app.post('/api/social-activities/:activityId/revoke', async (req, res) => {
  const result = await socialActivities.revokeActivityByPhone(
    req.params.activityId,
    req.body?.phone,
    req,
    req.body?.memberId || req.body?.member_id
  );
  if (result.error) {
    const status = result.notFound ? 404 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

app.get('/api/social-activities/:activityId/live', async (req, res) => {
  try {
    const result = await socialActivityVoting.getLiveState(
      req.params.activityId,
      req.query.phone,
      req.query.memberId || req.query.member_id
    );
    if (result.error) {
      return res.status(result.notFound ? 404 : 400).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '加载现场状态失败' });
  }
});

app.post('/api/social-activities/:activityId/enter', async (req, res) => {
  try {
    const body = req.body || {};
    const result = await socialActivityVoting.enterActivity(req.params.activityId, body);
    if (result.error) {
      return res.status(result.notFound ? 404 : 400).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '进入活动失败' });
  }
});

app.get('/api/social-activities/:activityId/vote', async (req, res) => {
  try {
    const result = await socialActivityVoting.getLiveState(
      req.params.activityId,
      req.query.phone,
      req.query.memberId || req.query.member_id
    );
    if (result.error) {
      return res.status(result.notFound ? 404 : 400).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '加载投票失败' });
  }
});

app.post('/api/social-activities/:activityId/vote', async (req, res) => {
  try {
    const body = req.body || {};
    const result = await socialActivityVoting.castVote(req.params.activityId, body);
    if (result.error) {
      return res.status(result.notFound ? 404 : 400).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '投票失败' });
  }
});

app.get('/api/social-activities/:activityId', async (req, res) => {
  const result = await socialActivities.getPublicActivity(
    req.params.activityId,
    req.query.phone,
    req,
    req.query.memberId || req.query.member_id
  );
  if (result.error) {
    const status = result.notFound ? 404 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

app.post('/api/social-activities', async (req, res) => {
  const result = await socialActivities.createActivityByPhone(
    req.body?.phone,
    req.body,
    req,
    req.body?.memberId || req.body?.member_id
  );
  if (result.error) {
    const status = result.notFound ? 404 : 400;
    return res.status(status).json(result);
  }
  res.status(201).json(result);
});

app.put('/api/social-activities/:activityId', async (req, res) => {
  const result = await socialActivities.updateActivityByPhone(
    req.params.activityId,
    req.body?.phone,
    req.body,
    req,
    req.body?.memberId || req.body?.member_id
  );
  if (result.error) {
    const status = result.notFound ? 404 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

app.post('/api/social-activities/:activityId/register', async (req, res) => {
  const result = await socialActivities.registerByPhone(
    req.params.activityId,
    req.body?.phone,
    req.body,
    req,
    req.body?.memberId || req.body?.member_id
  );
  if (result.error) {
    const status = result.notFound ? 404 : 400;
    return res.status(status).json(result);
  }
  if (result.needPay || result.paymentRequired) {
    try {
      const payBody = {
        ...(req.body || {}),
        openid:
          req.body?.openid
          || req.auth?.jwt?.openid
          || '',
      };
      const pay = await socialActivityPay.createPaymentForRegistration(
        req.params.activityId,
        req.body?.phone,
        payBody
      );
      if (pay.error && pay.code === 'PAY_NOT_CONFIGURED') {
        return res.json({
          ...result,
          needPay: true,
          payUnavailable: true,
          message: pay.error,
        });
      }
      if (pay.error) {
        return res.status(400).json({ ...result, ...pay });
      }
      return res.json({ ...result, ...pay, needPay: true });
    } catch (e) {
      console.error('[social-pay] create after register:', e);
      return res.status(500).json({
        ...result,
        needPay: true,
        error: e.message || '发起支付失败',
      });
    }
  }
  try {
    result.growth = await coalGrowth.award({
      phone: req.body?.phone,
      memberId: req.body?.memberId || req.body?.member_id,
      eventType: 'activity_join',
      refId: req.params.activityId,
    });
  } catch (e) {
    console.warn('[coal-growth] activity_join:', e.message);
  }
  res.json(result);
});

app.post('/api/social-activities/:activityId/pay', async (req, res) => {
  try {
    const payBody = {
      ...(req.body || {}),
      openid:
        req.body?.openid
        || req.auth?.jwt?.openid
        || '',
    };
    const result = await socialActivityPay.createPaymentForRegistration(
      req.params.activityId,
      req.body?.phone,
      payBody
    );
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '发起支付失败' });
  }
});

app.post('/api/social-activities/:activityId/pay/sync', async (req, res) => {
  try {
    const result = await socialActivityPay.syncPaymentStatus(
      req.params.activityId,
      req.body?.phone,
      req.body?.outTradeNo || req.body?.out_trade_no
    );
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '同步支付状态失败' });
  }
});

app.post('/api/social-activities/:activityId/pay/mock-complete', async (req, res) => {
  try {
    if (!require('./wechat-pay').isMockMode()) {
      return res.status(403).json({ error: '仅模拟支付模式可用' });
    }
    const outTradeNo = req.body?.outTradeNo || req.body?.out_trade_no;
    const result = await socialActivityPay.handleWechatNotify({
      mock: true,
      out_trade_no: outTradeNo,
      transaction_id: `mock_${Date.now()}`,
    });
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '模拟支付失败' });
  }
});

app.post('/api/pay/wechat/notify', async (req, res) => {
  try {
    const result = await socialActivityPay.handleWechatNotify(req.body || {});
    if (result.error) {
      console.error('[wechat-pay] notify error:', result.error);
      return res.status(400).json({ code: 'FAIL', message: result.error });
    }
    res.json({ code: 'SUCCESS', message: '成功' });
  } catch (e) {
    console.error('[wechat-pay] notify exception:', e);
    res.status(500).json({ code: 'FAIL', message: e.message || '处理失败' });
  }
});

app.post('/api/pay/wechat/refund-notify', async (req, res) => {
  try {
    const result = await socialActivityPay.handleRefundNotify(req.body || {});
    if (result.error) {
      console.error('[wechat-pay] refund notify error:', result.error);
      return res.status(400).json({ code: 'FAIL', message: result.error });
    }
    res.json({ code: 'SUCCESS', message: '成功' });
  } catch (e) {
    console.error('[wechat-pay] refund notify exception:', e);
    res.status(500).json({ code: 'FAIL', message: e.message || '处理失败' });
  }
});

app.post('/api/social-activities/:activityId/cancel', async (req, res) => {
  const result = await socialActivities.cancelRegistrationByPhone(
    req.params.activityId,
    req.body?.phone,
    req,
    req.body?.memberId || req.body?.member_id
  );
  if (result.error) {
    const status = result.notFound ? 404 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

app.get('/api/manage/social-activities/stats', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    res.json(await socialActivities.getAdminActivityStats());
  } catch (e) {
    res.status(500).json({ error: e.message || '加载统计失败' });
  }
});

app.get('/api/manage/social-activity-hosts', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    res.json(await socialActivityHost.listAdminHosts(req.query));
  } catch (e) {
    res.status(500).json({ error: e.message || '加载主理人失败' });
  }
});

app.get('/api/manage/social-activity-hosts/candidates', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    res.json(
      await socialActivityHost.searchHostCandidates(req.query.q || req.query.search, {
        limit: req.query.limit || req.query.pageSize,
      })
    );
  } catch (e) {
    res.status(500).json({ error: e.message || '搜索会员失败' });
  }
});

app.post('/api/manage/social-activity-hosts', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    const createdBy =
      req.adminUser?.username || req.adminUser?.displayName || req.admin?.username || 'admin';
    const result = await socialActivityHost.addAdminHost(req.body, createdBy);
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.status(201).json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '添加主理人失败' });
  }
});

app.put('/api/manage/social-activity-hosts/:memberId', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    const result = await socialActivityHost.updateAdminHost(req.params.memberId, req.body);
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '更新主理人失败' });
  }
});

app.delete('/api/manage/social-activity-hosts/:memberId', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    const result = await socialActivityHost.removeAdminHost(req.params.memberId);
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '移除主理人失败' });
  }
});

app.get('/api/manage/social-activities/pending', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    res.json(await socialActivities.listPendingReviewActivities(req.query, req));
  } catch (e) {
    res.status(500).json({ error: e.message || '加载待审核失败' });
  }
});

app.get('/api/manage/social-activities', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  res.json(await socialActivities.listAdminActivities(req.query, req));
});

app.get('/api/manage/social-activities/:activityId', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await socialActivities.getAdminActivity(req.params.activityId, req);
  if (result.error) {
    const status = result.notFound ? 404 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

app.post('/api/manage/social-activities', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await socialActivities.createAdminActivity(req.body, req);
  if (result.error) return res.status(400).json(result);
  res.status(201).json(result);
});

app.put('/api/manage/social-activities/:activityId', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await socialActivities.updateAdminActivity(req.params.activityId, req.body, req);
  if (result.error) {
    const status = result.notFound ? 404 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

app.put('/api/manage/social-activities/:activityId/participation', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    const result = await socialActivityVoting.updateParticipation(
      req.params.activityId,
      req.body || {}
    );
    if (result.error) {
      return res.status(result.notFound ? 404 : 400).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '保存活动玩法失败' });
  }
});

app.post(
  '/api/manage/social-activities/:activityId/entry-code/regenerate',
  async (req, res) => {
    if (!(await requireAdminPin(req, res))) return;
    try {
      const result = await socialActivityVoting.regenerateEntryCode(req.params.activityId);
      if (result.error) {
        return res.status(result.notFound ? 404 : 400).json(result);
      }
      res.json(result);
    } catch (e) {
      res.status(500).json({ error: e.message || '重新生成现场码失败' });
    }
  }
);

app.put('/api/manage/social-activities/:activityId/entry-enabled', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    const enabled = !!(req.body?.entryEnabled ?? req.body?.entry_enabled);
    const result = await socialActivityVoting.setEntryEnabled(req.params.activityId, enabled);
    if (result.error) {
      return res.status(result.notFound ? 404 : 400).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '更新现场通道失败' });
  }
});

app.get('/api/manage/social-activities/:activityId/vote', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    const result = await socialActivityVoting.getAdminVote(req.params.activityId);
    if (result.error) {
      return res.status(result.notFound ? 404 : 400).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '加载投票结果失败' });
  }
});

app.delete('/api/manage/social-activities/:activityId', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await socialActivities.deleteAdminActivity(req.params.activityId);
  if (result.error) {
    const status = result.notFound ? 404 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

app.post('/api/manage/social-activities/:activityId/approve', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await socialActivities.approveActivityReview(req.params.activityId, req);
  if (result.error) {
    const status = result.notFound ? 404 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

app.post('/api/manage/social-activities/:activityId/reject', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await socialActivities.rejectActivityReview(req.params.activityId, req);
  if (result.error) {
    const status = result.notFound ? 404 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

app.post(
  '/api/manage/social-activities/:activityId/cover',
  (req, res, next) => {
    activityImages.uploadMiddleware()(req, res, (err) => {
      if (!err) return next();
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: '图片请控制在 5MB 以内' });
      }
      return res.status(400).json({ error: err.message || '封面上传失败' });
    });
  },
  async (req, res) => {
    if (!(await requireAdminPin(req, res))) return;
    try {
      const result = await socialActivities.uploadCoverAdmin(req.params.activityId, req.file, req);
      if (result.error) {
        const status = result.notFound ? 404 : 400;
        return res.status(status).json(result);
      }
      res.json(result);
    } catch (e) {
      res.status(500).json({ error: e.message || '封面上传失败' });
    }
  }
);

app.post(
  '/api/manage/social-activities/:activityId/images',
  (req, res, next) => {
    activityImages.uploadImageMiddleware()(req, res, (err) => {
      if (!err) return next();
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: '图片请控制在 5MB 以内' });
      }
      return res.status(400).json({ error: err.message || '图片上传失败' });
    });
  },
  async (req, res) => {
    if (!(await requireAdminPin(req, res))) return;
    try {
      const result = await socialActivities.uploadGalleryImageAdmin(
        req.params.activityId,
        req.file,
        req
      );
      if (result.error) {
        const status = result.notFound ? 404 : 400;
        return res.status(status).json(result);
      }
      res.status(201).json(result);
    } catch (e) {
      res.status(500).json({ error: e.message || '图片上传失败' });
    }
  }
);

app.delete('/api/manage/social-activities/:activityId/images/:imageIndex', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    const result = await socialActivities.deleteGalleryImageAdmin(
      req.params.activityId,
      req.params.imageIndex,
      req
    );
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '图片删除失败' });
  }
});

app.put('/api/manage/social-activities/:activityId/images/reorder', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    const indices = Array.isArray(req.body?.indices) ? req.body.indices : [];
    const result = await socialActivities.reorderGalleryImagesAdmin(
      req.params.activityId,
      indices,
      req
    );
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '图片排序失败' });
  }
});

app.post('/api/manage/social-activities/:activityId/images/:imageIndex/set-cover', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    const result = await socialActivities.setGalleryCoverAdmin(
      req.params.activityId,
      req.params.imageIndex,
      req
    );
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '设置封面失败' });
  }
});

app.get('/api/manage/social-activities/:activityId/feed', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    const result = await socialCommunityAdmin.listActivityFeedAdmin(req.params.activityId);
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '加载动态失败' });
  }
});

app.delete('/api/manage/social-activities/:activityId/feed/:feedId', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    const result = await socialCommunityAdmin.deleteActivityFeedAdmin(
      req.params.activityId,
      req.params.feedId
    );
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '删除动态失败' });
  }
});

app.get('/api/manage/social-activities/:activityId/album', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    const result = await socialCommunityAdmin.listActivityAlbumAdmin(req.params.activityId, req);
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '加载影集失败' });
  }
});

app.post(
  '/api/manage/social-activities/:activityId/album',
  (req, res, next) => {
    activityImages.uploadImageMiddleware()(req, res, (err) => {
      if (!err) return next();
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({ error: '图片请控制在 5MB 以内' });
      }
      return res.status(400).json({ error: err.message || '上传影集失败' });
    });
  },
  async (req, res) => {
    if (!(await requireAdminPin(req, res))) return;
    try {
      const result = await socialCommunityAdmin.uploadActivityAlbumAdmin(
        req.params.activityId,
        req.file,
        req.body || {},
        req
      );
      if (result.error) {
        const status = result.notFound ? 404 : 400;
        return res.status(status).json(result);
      }
      res.status(201).json(result);
    } catch (e) {
      res.status(500).json({ error: e.message || '上传影集失败' });
    }
  }
);

app.delete('/api/manage/social-activities/:activityId/album/:albumId', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    const result = await socialCommunityAdmin.deleteActivityAlbumAdmin(
      req.params.activityId,
      req.params.albumId
    );
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '删除照片失败' });
  }
});

app.get('/api/manage/social-activities/:activityId/host', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    const detail = await socialActivities.getAdminActivity(req.params.activityId, req);
    if (detail.error) {
      const status = detail.notFound ? 404 : 400;
      return res.status(status).json(detail);
    }
    const hostId = String(detail.activity?.creatorMemberId || '').trim();
    const hostPhone = String(detail.activity?.creatorPhone || '').trim();
    if (!hostId && !hostPhone) {
      return res.json({ host: null, activities: [] });
    }
    const result = await socialActivityHost.getHostProfile(hostId, hostPhone, req);
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '加载主理人失败' });
  }
});

app.post('/api/manage/social-activities/:activityId/check-in', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    const result = await socialActivities.adminConfirmCheckIn(
      req.params.activityId,
      req.body?.memberPhone || req.body?.phone,
      req.body?.memberId
    );
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '签到失败' });
  }
});

app.post('/api/manage/social-activities/:activityId/registrations/:registrationId/mark-paid', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await socialActivities.markRegistrationPaidAdmin(
    req.params.activityId,
    req.params.registrationId,
    req.body || {}
  );
  if (result.error) {
    const status = result.notFound ? 404 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

app.get('/api/members/:memberId/assessment', async (req, res) => {
  const auth = await memberAuth.requireMemberOrAdmin(req, res, req.params.memberId);
  if (!auth) return;
  const result = await assessment.getAssessment(req.params.memberId);
  if (result.error) return res.status(404).json(result);
  res.json(result);
});

app.post('/api/members/:memberId/assessment', async (req, res) => {
  const auth = await memberAuth.requireMemberOrAdmin(req, res, req.params.memberId);
  if (!auth) return;
  const result = await assessment.submitAssessment(
    req.params.memberId,
    req.body?.answers || req.body
  );
  if (result.error) {
    const status = result.error === '会员不存在' ? 404 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

/** 会员经验值 / 成长等级（小程序同步，不在 H5/管理端展示） */
app.get('/api/members/:memberId/experience', async (req, res) => {
  const auth = await memberAuth.requireMemberOrAdmin(req, res, req.params.memberId);
  if (!auth) return;
  const result = await memberExperience.getMemberExperience(req.params.memberId);
  if (result.error) return res.status(result.status || 404).json(result);
  res.json(result);
});

async function handleMemberExperienceUpdate(req, res) {
  const auth = await memberAuth.requireMemberOrAdmin(req, res, req.params.memberId);
  if (!auth) return;
  const result = await memberExperience.updateMemberExperience(
    req.params.memberId,
    req.body || {},
    { source: req.body?.source || 'miniprogram' },
  );
  if (result.error) return res.status(result.status || 400).json(result);
  res.json(result);
}

app.put('/api/members/:memberId/experience', handleMemberExperienceUpdate);
app.patch('/api/members/:memberId/experience', handleMemberExperienceUpdate);

/** 煤球小屋每日用量（聊天不限次；占卜 1 次按早 9 点） */
app.get('/api/coal/usage', async (req, res) => {
  try {
    const memberId = req.query.memberId || req.headers['x-member-id'];
    const phone = req.query.phone || req.headers['x-member-phone'];
    const result = await coalUsageLimits.getUsageSummary({ memberId, phone });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

/** 煤球小屋 — 库内择偶匹配池脱敏统计（软/强 + 同城/全国） */
app.get('/api/coal/match-pool-summary', async (req, res) => {
  try {
    const memberId = req.query.memberId || req.headers['x-member-id'];
    const phone = req.query.phone || req.headers['x-member-phone'] || req.headers['x-coal-phone'];
    const result = await coalMatchPool.computeMatchPoolSummary({ memberId, phone });
    if (!result.ok) {
      const status =
        result.error === 'IDENTITY_REQUIRED' ? 401 : result.error === 'GENDER_REQUIRED' ? 400 : 400;
      return res.status(status).json(coalMatchPool.toClientPayload(result));
    }
    res.json(coalMatchPool.toClientPayload(result));
  } catch (err) {
    console.warn('[coal/match-pool-summary]', err.message || err);
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.post('/api/coal/match-pool-summary', async (req, res) => {
  try {
    const body = req.body || {};
    const memberId = body.memberId || req.headers['x-member-id'];
    const phone =
      body.phone || req.headers['x-member-phone'] || req.headers['x-coal-phone'];
    const result = await coalMatchPool.computeMatchPoolSummary({ memberId, phone });
    if (!result.ok) {
      const status =
        result.error === 'IDENTITY_REQUIRED' ? 401 : result.error === 'GENDER_REQUIRED' ? 400 : 400;
      return res.status(status).json(coalMatchPool.toClientPayload(result));
    }
    res.json(coalMatchPool.toClientPayload(result));
  } catch (err) {
    console.warn('[coal/match-pool-summary]', err.message || err);
    res.status(500).json({ error: String(err.message || err) });
  }
});

/** 煤球小屋成长经验（等级 / 经验值） */
app.get('/api/coal/growth', async (req, res) => {
  try {
    const memberId = req.query.memberId || req.headers['x-member-id'];
    const phone = req.query.phone || req.headers['x-member-phone'];
    const result = await coalGrowth.getGrowth({ memberId, phone });
    if (result.error) return res.status(result.status || 400).json(result);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.post('/api/coal/growth', async (req, res) => {
  try {
    const body = req.body || {};
    const memberId = body.memberId || req.headers['x-member-id'];
    const phone = body.phone || req.headers['x-member-phone'];
    const result = await coalGrowth.award({
      memberId,
      phone,
      eventType: body.eventType || body.type,
      refId: body.refId || body.ref,
      xp: body.xp,
    });
    if (result.error) return res.status(result.status || 400).json(result);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

/** 小程序本地发经验后，同步等级/经验绝对值（只升不降） */
app.post('/api/coal/growth/sync', async (req, res) => {
  try {
    const body = req.body || {};
    const memberId = body.memberId || req.headers['x-member-id'];
    const phone = body.phone || req.headers['x-member-phone'] || req.headers['x-coal-phone'];
    const result = await coalGrowth.syncFromClient({
      memberId,
      phone,
      coalLevel: body.coalLevel != null ? body.coalLevel : body.level,
      coalXp: body.coalXp != null ? body.coalXp : body.xp,
    });
    if (result.error) return res.status(result.status || 400).json(result);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

/** 煤球小屋 — 标记本周期已使用话题提示条 */
app.post('/api/coal/chat-prompt/used', async (req, res) => {
  try {
    const body = req.body || {};
    const memberId = body.memberId || req.headers['x-member-id'];
    const phone = body.phone || req.headers['x-member-phone'];
    const dayKey = body.dayKey || coalUsageLimits.getFortuneDayKey();
    const result = await db.markChatPromptUsed({ memberId, phone, dayKey });
    if (result.error) {
      return res.status(400).json(result);
    }
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

/** 煤球聊天历史（按会员独立） */
app.get('/api/chat/history', async (req, res) => {
  try {
    const result = await coalChatHistory.getHistory({
      memberId: req.query.memberId,
      phone: req.query.phone,
      limit: req.query.limit,
    });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

/** 同步一轮对话（小程序本地发经验；此处入库 + 同步等级，不重复发奖） */
app.post('/api/chat/turn', async (req, res) => {
  const {
    memberId,
    phone,
    userMessage,
    assistantMessage,
    sessionId,
    skipGrowthAward,
    coalLevel,
    coalXp,
    level,
    xp,
  } = req.body || {};
  try {
    const saved = await coalChatHistory.appendTurn({
      memberId,
      phone,
      userMessage,
      assistantMessage,
      sessionId,
    });
    if (saved.error) {
      return res.status(400).json(saved);
    }
    let growth = null;
    const hasClientGrowth =
      coalLevel != null || coalXp != null || level != null || xp != null;
    try {
      if (hasClientGrowth || skipGrowthAward) {
        growth = await coalGrowth.syncFromClient({
          memberId: saved.memberId || memberId,
          phone: saved.phone || phone,
          coalLevel: coalLevel != null ? coalLevel : level,
          coalXp: coalXp != null ? coalXp : xp,
        });
      } else {
        growth = await coalGrowth.award({
          memberId: saved.memberId || memberId,
          phone: saved.phone || phone,
          eventType: 'chat_turn',
          refId: saved.assistantMessageId
            ? `chat:${saved.assistantMessageId}`
            : `chat:${Date.now()}`,
        });
      }
    } catch (growthErr) {
      console.warn('[coal-growth] chat/turn growth failed:', growthErr.message || growthErr);
    }
    res.json({
      ok: true,
      memberId: saved.memberId,
      assistantMessageId: saved.assistantMessageId,
      growth: growth && !growth.error ? growth : null,
    });
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

/** 煤球 AI 人设（含会员个性化上下文） */
app.get('/api/chat/persona', async (req, res) => {
  try {
    const payload = await coalAiChat.getPersonaPayload({
      memberId: req.query.memberId,
      phone: req.query.phone,
      level: req.query.level,
      levelTitle: req.query.levelTitle,
    });
    res.json(payload);
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

/** 煤球 AI 聊天 */
app.post('/api/chat', async (req, res) => {
  const { message, history, level, levelTitle, memberId, phone } = req.body || {};
  if (!message) {
    return res.status(400).json({ error: 'Message is required' });
  }
  try {
    const gate = await coalUsageLimits.assertChatAllowed({ memberId, phone });
    if (!gate.ok) {
      return res.status(gate.error === 'CHAT_DAILY_LIMIT' ? 429 : 400).json(gate);
    }
    const result = await coalAiChat.chat({ message, history, level, levelTitle, memberId, phone });
    if (result.error) {
      return res.status(400).json(result);
    }
    let growth = null;
    try {
      growth = await coalGrowth.award({
        memberId,
        phone,
        eventType: 'chat_turn',
        refId: `chat:${memberId || phone}:${Date.now()}`,
      });
    } catch (growthErr) {
      console.warn('[coal-growth] chat award failed:', growthErr.message || growthErr);
    }
    res.json({
      text: result.text,
      fallback: result.fallback,
      reason: result.reason,
      personalized: result.personalized,
      provider: result.provider || null,
      growth: growth && !growth.error ? growth : null,
      quota: {
        limit: 0,
        used: gate.used || 0,
        remaining: null,
        unlimited: true,
      },
    });
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

/** 煤球聊后标签提取 — 严格准入（离开聊天页/主动触发，基于库内完整对话） */
app.post('/api/chat/extract-insights', async (req, res) => {
  const { memberId, phone, sessionId } = req.body || {};
  let resolvedId = memberId;
  if (!resolvedId && phone) {
    const member = await db.findMemberByPhone(String(phone).trim());
    resolvedId = member && member.memberId;
  }
  if (!resolvedId) {
    return res.status(400).json({ error: 'memberId or phone required' });
  }
  try {
    const result = await coalChatInsights.tryExtractForMember(resolvedId, { sessionId });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

/** 煤球标签提取进度 */
app.get('/api/chat/extract-progress', async (req, res) => {
  let memberId = req.query.memberId;
  if (!memberId && req.query.phone) {
    const member = await db.findMemberByPhone(String(req.query.phone).trim());
    memberId = member && member.memberId;
  }
  if (!memberId) {
    return res.status(400).json({ error: 'memberId or phone required' });
  }
  try {
    const result = await coalChatInsights.assessMemberEligibility(memberId);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

/** 小程序「提个建议」 */
app.post('/api/suggest', async (req, res) => {
  const { suggestion, memberId, phone } = req.body || {};
  const result = await coalSuggestions.submit({ suggestion, memberId, phone });
  if (result.error) {
    return res.status(400).json(result);
  }
  res.json({ ok: true, id: result.id });
});

/** 今日运势 — 大模型 + 入库 */
app.post('/api/fortune', async (req, res) => {
  const mood = req.body?.mood;
  const phone = req.body?.phone || req.headers['x-member-phone'];
  const memberId = req.body?.memberId || req.headers['x-member-id'];
  try {
    const result = await coalFortune.draw({ mood, memberId, phone });
    if (result.error) {
      return res.status(400).json(result);
    }
    let growth = null;
    if (!result.alreadyDrawn) {
      try {
        const dayKey = coalUsageLimits.getFortuneDayKey();
        growth = await coalGrowth.award({
          memberId,
          phone,
          eventType: 'fortune_draw',
          refId: result.id ? `fortune:${result.id}` : `fortune:${dayKey}`,
        });
      } catch (growthErr) {
        console.warn('[coal-growth] fortune award failed:', growthErr.message || growthErr);
      }
    }
    res.json({
      ...result,
      growth: growth && !growth.error ? growth : null,
    });
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.get('/api/members/:memberId/assessment-matches', async (req, res) => {
  const auth = await memberAuth.requireMemberOrAdmin(req, res, req.params.memberId);
  if (!auth) return;
  const eventId = req.query.event ? String(req.query.event).slice(0, 64) : null;
  const eventNumber = req.query.number != null ? parseInt(req.query.number, 10) : null;
  const result = await manage.getAssessmentMatchPreview(req.params.memberId, {
    eventId,
    eventNumber: !isNaN(eventNumber) ? eventNumber : null,
    req,
  });
  if (result.error) {
    const status = result.error === '会员不存在' ? 404 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

app.post('/api/members/:memberId/assessment-match-interest', async (req, res) => {
  const auth = await memberAuth.requireMemberOrAdmin(req, res, req.params.memberId);
  if (!auth) return;
  const result = await manage.recordAssessmentMatchInterest(
    req.params.memberId,
    req.body || {}
  );
  if (result.error) {
    const status = result.error === '会员不存在' ? 404 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

app.get('/api/members/:memberId/qrcode', async (req, res) => {
  const member = await members.findMember(req.params.memberId);
  if (!member) return res.status(404).json({ error: '会员不存在' });
  // 二维码内含会员永久 token，必须持有该 token 才能生成，否则知道 memberId 即可接管账号
  const token = String(req.query.token || '');
  if (!token || token !== member.token) {
    return res.status(403).json({ error: '二维码无效或已失效', code: 'INVALID_TOKEN' });
  }
  try {
    const payload = JSON.stringify({
      type: 'meiqiu-member',
      memberId: member.memberId,
      token: member.token,
    });
    const png = await QRCode.toBuffer(payload, {
      width: Math.min(512, Math.max(160, parseInt(req.query.size, 10) || 220)),
      margin: 3,
      errorCorrectionLevel: 'L',
      color: { dark: '#111111', light: '#ffffff' },
    });
    res.set('Cache-Control', 'no-store');
    res.type('png').send(png);
  } catch (e) {
    res.status(500).json({ error: e.message || '生成二维码失败' });
  }
});

app.post('/api/members/:memberId/extend', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await members.extendMembership(req.params.memberId, req.body?.days || 30);
  if (result.error) return res.status(404).json(result);
  res.json(result);
});

app.post('/api/members/:memberId/set-expiry', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await members.setMembershipExpiry(req.params.memberId, req.body?.expiresAt);
  if (result.error) {
    const status = result.error === '会员不存在' ? 404 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

app.delete('/api/members/:memberId', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  if (!(await requireAdminMemberAccess(req, res, req.params.memberId, adminPermissions.PERMISSION_KEYS.MEMBERS_DELETE))) return;
  const result = await members.deleteMember(req.params.memberId);
  if (result.error) return res.status(404).json(result);
  res.json(result);
});

app.post('/api/manage/members/:memberId/purge', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  if (!requireAdminPermission(req, res, adminPermissions.PERMISSION_KEYS.MEMBERS_PURGE)) return;
  if (!(await requireAdminMemberAccess(req, res, req.params.memberId, adminPermissions.PERMISSION_KEYS.MEMBERS_PURGE))) return;
  try {
    const result = await members.purgeMemberPermanently(req.params.memberId, req.body || {});
    if (result.error) {
      const status = result.error === '会员不存在' ? 404 : 400;
      return res.status(status).json(result);
    }
    await adminAuth.writeAudit(req, 'purge_member', req.params.memberId);
    res.json(result);
  } catch (e) {
    console.error('[purge]', req.params.memberId, e);
    res.status(500).json({ error: e.message || '永久删除失败' });
  }
});

app.get('/api/members/:memberId/photos', async (req, res) => {
  try {
    const auth = await memberAccess.requireMemberRead(req, res, req.params.memberId);
    if (!auth) return;
    const photos = await memberPhotos.listPhotos(req.params.memberId, req);
    res.json({ memberId: req.params.memberId, count: photos.length, photos });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/members/:memberId/photos', (req, res, next) => {
  memberPhotos.uploadMiddleware()(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: '单张照片过大，请换一张或稍后重试（系统会自动压缩至 5MB 以内）' });
    }
    if (err.code === 'LIMIT_FILE_COUNT') {
      return res.status(400).json({ error: '一次选择的照片太多啦，最多上传 6 张' });
    }
    return res.status(400).json({ error: err.message || '照片上传失败，请换一张再试' });
  });
}, async (req, res) => {
  try {
    const pin = req.headers['x-admin-pin'];
    const member = await members.findMember(req.params.memberId);
    if (!member) return res.status(404).json({ error: '会员不存在' });

    const pinOk = !!(pin && (await members.checkAdminPin(pin)));
    const adminUser = req.auth?.adminUser || (pinOk ? adminAuth.legacyPinAdminUser() : null);
    const isAdmin = !!adminUser
      && adminPermissions.hasPermission(adminUser, adminPermissions.PERMISSION_KEYS.MEMBERS_EDIT)
      && adminPermissions.canAccessMember(adminUser, member);
    const token = req.body?.token || req.query.token || req.headers['x-member-token'];
    const authMember = req.auth?.member;
    // 手机号不是凭证：知道手机号即可上传照片/拿到签名 URL 属于越权
    const isOwner = (token && member.token === token)
      || (authMember?.memberId === member.memberId)
      || profileEditToken.reqHasAccess(req, req.params.memberId);
    if (!isAdmin && !isOwner) {
      if (adminUser) return res.status(403).json({ error: '无权操作该会员照片', code: 'FORBIDDEN' });
      return res.status(401).json({ error: '无权上传照片' });
    }

    const result = await memberPhotos.addPhotos(req.params.memberId, req.files, { isAdmin });
    if (result.error) {
      const status = result.error === '会员不存在' ? 404 : 400;
      return res.status(status).json(result);
    }
    const photos = await memberPhotos.listPhotos(req.params.memberId, req);
    res.json({ ok: true, count: photos.length, photos });
  } catch (e) {
    if (e.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: '单张照片过大，请换一张或稍后重试（系统会自动压缩至 5MB 以内）' });
    }
    res.status(500).json({ error: e.message || '上传失败' });
  }
});

app.patch('/api/members/:memberId/photos/:photoId', async (req, res) => {
  try {
    const member = await requireMemberAdminAccess(
      req, res, req.params.memberId, adminPermissions.PERMISSION_KEYS.MEMBERS_EDIT,
    );
    if (!member) return;
    const { faceVerified, verifyScore, appearanceScore } = req.body || {};
    const result = await memberPhotos.updatePhotoMeta(req.params.memberId, req.params.photoId, {
      faceVerified,
      verifyScore,
      appearanceScore,
    });
    if (result.error) return res.status(400).json(result);
    const photos = await memberPhotos.listPhotos(req.params.memberId, req);
    res.json({ ok: true, photo: memberPhotos.mapPhotoRow(result.photo, req), photos });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/members/:memberId/photos/:photoId/score', async (req, res) => {
  try {
    const member = await requireMemberAdminAccess(
      req, res, req.params.memberId, adminPermissions.PERMISSION_KEYS.MEMBERS_EDIT,
    );
    if (!member) return;
    const force = String(req.query.force || req.body?.force || '').trim() === '1'
      || req.body?.force === true;
    const result = await memberPhotos.scorePhotoFromDisk(
      req.params.memberId,
      req.params.photoId,
      { force }
    );
    if (result.error) return res.status(400).json(result);
    const photos = await memberPhotos.listPhotos(req.params.memberId, req);
    res.json({
      ok: true,
      score: result.score,
      beautyScore: result.beautyScore,
      details: result.details,
      provider: result.provider,
      fromCache: !!result.fromCache,
      photo: memberPhotos.mapPhotoRow(result.photo, req),
      photos,
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/members/:memberId/photos/:photoId/beauty', async (req, res) => {
  try {
    const member = await requireMemberAdminAccess(
      req, res, req.params.memberId, adminPermissions.PERMISSION_KEYS.MEMBERS_VIEW,
    );
    if (!member) return;
    const beautyScore = require('./beauty-score');
    const result = await beautyScore.getPhotoAnalysis(
      req.params.memberId,
      req.params.photoId
    );
    if (!result.ok) return res.status(result.code === 'NOT_ANALYZED' ? 404 : 400).json(result);
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/members/:memberId/beauty-analysis', async (req, res) => {
  try {
    const member = await requireMemberAdminAccess(
      req, res, req.params.memberId, adminPermissions.PERMISSION_KEYS.MEMBERS_VIEW,
    );
    if (!member) return;
    const engine = require('./beauty-engine-v2');
    const summary = await engine.getMemberBeautySummary(req.params.memberId);
    if (!summary) return res.status(404).json({ ok: false, error: '尚未分析', code: 'NOT_ANALYZED' });
    const photos = await db.listBeautyAnalysisForMember(req.params.memberId);
    res.json({
      ok: true,
      summary,
      photos: photos.map((r) => engine.service.formatPhotoRow(r, { fromCache: true })),
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/members/:memberId/beauty/analyze-all', async (req, res) => {
  try {
    const member = await requireMemberAdminAccess(
      req, res, req.params.memberId, adminPermissions.PERMISSION_KEYS.MEMBERS_EDIT,
    );
    if (!member) return;
    const engine = require('./beauty-engine-v2');
    const force = !!req.body?.force;
    const result = await engine.analyzeAllMemberPhotos(req.params.memberId, { force });
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/beauty-score/analyze', async (req, res) => {
  try {
    if (!(await requireAdminPin(req, res))) return;
    const engine = require('./beauty-engine-v2');
    const { memberId, photoId, force } = req.body || {};
    if (memberId && photoId) {
      const result = await engine.analyzeMemberPhoto(memberId, photoId, { force: !!force });
      if (!result.ok) return res.status(400).json(result);
      return res.json(result);
    }
    return res.status(400).json({
      error: '请提供 memberId 与 photoId；或直接对照片调用 POST .../photos/:photoId/score',
      code: 'MISSING_PARAMS',
    });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/members/:memberId/photos/auto-score', async (req, res) => {
  try {
    if (!(await requireAdminPin(req, res))) return;
    const result = await memberPhotos.scoreUnscoredPhotos(req.params.memberId);
    const photos = await memberPhotos.listPhotos(req.params.memberId, req);
    res.json({ ...result, photos });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

/** AI Service 状态与 Token 统计（管理端） */
app.get('/api/ai-service/status', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const aiService = require('./ai-service');
  const followAi = require('./member-ai-follow-suggestions');
  const matchAiRuntime = require('./match-ai-runtime');
  res.json({
    ok: true,
    ...aiService.getStatus(),
    followAiSuggestions: followAi.getFollowAiStatus(),
    matchAi: matchAiRuntime.getMatchAiStatus(),
    statsDetail: aiService.getStats(),
    recentLogs: aiService.getRecentLogs(20),
  });
});

app.get('/api/appearance-types', (req, res) => {
  const appearanceTypes = require('./appearance-types');
  const lifestyleFields = require('./lifestyle-fields');
  const gender = req.query.gender;
  res.json({
    femaleTypes: appearanceTypes.FEMALE_APPEARANCE_TYPES,
    maleTypes: appearanceTypes.MALE_APPEARANCE_TYPES,
    prefOptions: appearanceTypes.appearancePrefOptionsForGender(gender),
    memberTagOptions: appearanceTypes.appearanceTypeOptionsForMember(gender),
    lifestyleFields: lifestyleFields.LIFESTYLE_FIELDS,
  });
});

app.delete('/api/members/:memberId/photos/:photoId', async (req, res) => {
  try {
    const pin = req.headers['x-admin-pin'];
    const token = req.query.token || req.body?.token;
    const member = await members.findMember(req.params.memberId);
    if (!member) return res.status(404).json({ error: '会员不存在' });

    const pinOk = !!(pin && (await members.checkAdminPin(pin)));
    const adminUser = req.auth?.adminUser || (pinOk ? adminAuth.legacyPinAdminUser() : null);
    const isAdmin = !!adminUser
      && adminPermissions.hasPermission(adminUser, adminPermissions.PERMISSION_KEYS.MEMBERS_EDIT)
      && adminPermissions.canAccessMember(adminUser, member);
    const isOwner = (token && member.token === token)
      || profileEditToken.reqHasAccess(req, req.params.memberId);
    if (!isAdmin && !isOwner) {
      if (adminUser) return res.status(403).json({ error: '无权删除该会员照片', code: 'FORBIDDEN' });
      return res.status(401).json({ error: '无权删除照片' });
    }

    const result = await memberPhotos.deletePhoto(req.params.memberId, req.params.photoId);
    if (result.error) return res.status(404).json(result);
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/members/:memberId/photos/:photoId/file', async (req, res) => {
  try {
    const result = await memberPhotos.servePhotoFile(
      req.params.memberId,
      req.params.photoId,
      req,
      res
    );
    if (result.error) {
      return res.status(result.status || 404).json({
        error: result.error,
        code: result.code,
      });
    }
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/members/:memberId/materials', async (req, res) => {
  try {
    const member = await requireMemberAdminAccess(
      req, res, req.params.memberId, adminPermissions.PERMISSION_KEYS.MEMBERS_VIEW,
    );
    if (!member) return;
    const data = await memberMaterials.listMaterials(req.params.memberId, req);
    res.json(data);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/members/:memberId/materials/:kind', (req, res, next) => {
  memberMaterials.uploadMiddleware()(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: '单个文件请控制在 8MB 以内' });
    }
    return res.status(400).json({ error: err.message || '材料上传失败' });
  });
}, async (req, res) => {
  try {
    const member = await requireMemberAdminAccess(
      req, res, req.params.memberId, adminPermissions.PERMISSION_KEYS.MEMBERS_EDIT,
    );
    if (!member) return;
    const result = await memberMaterials.upsertMaterial(
      req.params.memberId,
      req.params.kind,
      req.file,
      { uploadedBy: 'admin' }
    );
    if (result.error) return res.status(400).json(result);
    const data = await memberMaterials.listMaterials(req.params.memberId, req);
    res.json({ ok: true, material: result.material, ...data });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.delete('/api/members/:memberId/materials/:kind', async (req, res) => {
  try {
    const member = await requireMemberAdminAccess(
      req, res, req.params.memberId, adminPermissions.PERMISSION_KEYS.MEMBERS_EDIT,
    );
    if (!member) return;
    const result = await memberMaterials.deleteMaterial(req.params.memberId, req.params.kind);
    if (result.error) return res.status(404).json(result);
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/members/:memberId/materials/:kind/file', async (req, res) => {
  try {
    const member = await requireMemberAdminAccess(
      req, res, req.params.memberId, adminPermissions.PERMISSION_KEYS.MEMBERS_VIEW,
    );
    if (!member) return;
    const result = await memberMaterials.serveMaterialFile(
      req.params.memberId,
      req.params.kind,
      res
    );
    if (result.error) return res.status(result.status || 404).json({ error: result.error });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/manage/stats', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await manage.getStats(req);
  if (result?.error) {
    return res.status(result.code === 'FORBIDDEN' ? 403 : 400).json(result);
  }
  res.json(result);
});

app.get('/api/manage/nav-badges', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    const heartpickEvent = parseEventId(req.query.heartpickEvent);
    res.json(await manage.getNavBadges({
      sinceInterests: req.query.sinceInterests || null,
      heartpickEvent,
      heartpickSeenCount: req.query.heartpickSeenCount,
      sinceHeartpickHistory: req.query.sinceHeartpickHistory || null,
    }, req));
  } catch (e) {
    res.status(500).json({ error: e.message || '加载提醒失败' });
  }
});

app.get('/api/manage/match-policy', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  res.json({ policy: await manage.getMatchPolicy() });
});

app.put('/api/manage/match-policy', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  if (!requireAdminPermission(req, res, adminPermissions.PERMISSION_KEYS.MEMBERS_MATCH)) return;
  try {
    const policy = await manage.updateMatchPolicy(req.body || {});
    res.json({ ok: true, policy });
  } catch (e) {
    res.status(400).json({ error: e.message || '保存失败' });
  }
});

app.get('/api/manage/members/:memberId/match-eligibility', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const role = req.query.role === 'candidate' ? 'candidate' : 'seeker';
  const result = await manage.getMemberMatchEligibility(req.params.memberId, role);
  if (result.error) return res.status(404).json(result);
  res.json(result);
});

app.get('/api/manage/member-system', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const memberSystem = require('./member-system');
  const config = await members.readMemberConfig();
  res.json(memberSystem.getOptionsPayload(config.tierDefinitions));
});

app.get('/api/manage/member-tiers', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const memberSystem = require('./member-system');
  const config = await members.readMemberConfig();
  res.json({
    defaultTier: config.defaultTier,
    tierDefinitions: config.tierDefinitions,
    membershipDays: config.membershipDays,
  });
});

app.put('/api/manage/member-tiers', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const memberSystem = require('./member-system');
  const body = req.body || {};
  const tierDefinitions = memberSystem.normalizeTierDefinitions(body.tierDefinitions);
  if (!tierDefinitions.length) {
    return res.status(400).json({ error: '请至少保留一个会员等级' });
  }
  const defaultTier = memberSystem.normalizeTier(body.defaultTier);
  if (defaultTier && !memberSystem.tierExists(tierDefinitions, defaultTier)) {
    return res.status(400).json({ error: '默认登记等级必须在等级列表中' });
  }
  const existing = await members.readMemberConfig();
  const out = await members.writeMemberConfig({
    tierDefinitions,
    defaultTier: defaultTier || existing.defaultTier,
    membershipDays: existing.membershipDays,
    adminPin: existing.adminPin,
    registrationEnabled: existing.registrationEnabled,
  });
  if (out.error) return res.status(400).json(out);
  res.json({
    ok: true,
    defaultTier: out.defaultTier,
    tierDefinitions: out.tierDefinitions,
  });
});

app.get('/api/manage/members/recent', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const since = req.query.since || null;
  const limit = parseInt(req.query.limit, 10) || 50;
  const result = await manage.listRecentMembers(since, limit, req);
  if (result?.error) {
    return res.status(result.code === 'FORBIDDEN' ? 403 : 400).json(result);
  }
  res.json(result);
});

app.get('/api/manage/members/search', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const q = String(req.query.q || req.query.suffix || req.query.phone || '').trim();
  const qPhone = q.replace(/\s/g, '');
  if (/^1\d{10}$/.test(qPhone)) {
    const result = await manage.searchMembersByPhone(qPhone);
    if (result.error) return res.status(400).json(result);
    return res.json(result);
  }
  const qDigits = qPhone.replace(/\D/g, '');
  if (/^\d{4}$/.test(qDigits)) {
    const result = await manage.searchMembersByPhoneSuffix(qDigits);
    if (result.error) return res.status(400).json(result);
    return res.json(result);
  }
  if (/^MQ/i.test(q) && q.length > 5) {
    const member = await members.findMember(q);
    if (member) {
      const p = member.profile || {};
      const pub = members.publicMember(member);
      return res.json({
        count: 1,
        suffix: q.slice(-5).toUpperCase(),
        members: [{
          memberId: member.memberId,
          name: p.name || '—',
          gender: p.gender || '—',
          phoneMasked: (() => {
            const s = String(p.phone || '').replace(/\s/g, '');
            if (/^1\d{10}$/.test(s)) return `${s.slice(0, 3)}****${s.slice(7)}`;
            return s ? '***' : '—';
          })(),
          registeredAt: member.registeredAt,
          expired: pub.expired,
          tier: member.tier,
        }],
      });
    }
  }
  if (q.length >= 2) {
    const result = await manage.listMembersEnriched(req, { q, page: 1, pageSize: 50 });
    const members = (result.members || []).map((m) => ({
      memberId: m.memberId,
      name: m.name || m.profile?.name || '—',
      gender: m.gender || m.profile?.gender || '—',
      phoneMasked: m.phoneMasked || '—',
      registeredAt: m.registeredAt,
      expired: m.expired,
      tier: m.tier,
    }));
    return res.json({ count: members.length, suffix: q.slice(-5).toUpperCase(), members });
  }
  const result = await manage.searchMembersByIdSuffix(q.length > 5 ? q.slice(-5) : q);
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

app.post('/api/manage/members/batch-archive', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const body = req.body || {};
  const result = await manage.batchSetMembersArchived(body.memberIds, body.archived !== false, req);
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

app.post('/api/manage/members/export', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await manage.exportMembers(req.body || {}, req);
  if (result.error) return res.status(result.code === 'FORBIDDEN' ? 403 : 400).json(result);
  if (result.format === 'csv' && req.body?.download !== false) {
    const date = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="meiqiu-members_${date}.csv"`);
    return res.send(result.csv);
  }
  res.json(result);
});

app.post('/api/manage/members/import', importUpload.single('file'), async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  let payload = req.body || {};
  if (req.file) {
    const text = req.file.buffer.toString('utf8');
    const name = (req.file.originalname || '').toLowerCase();
    if (name.endsWith('.json')) {
      try {
        const parsed = JSON.parse(text);
        payload = { ...payload, members: parsed.members || parsed };
      } catch (e) {
        return res.status(400).json({ error: 'JSON 文件格式无效' });
      }
    } else {
      payload = { ...payload, csv: text };
    }
  } else if (typeof payload.data === 'string') {
    payload.csv = payload.data;
  }
  if (payload.dryRun === 'true' || payload.dryRun === true) payload.dryRun = true;
  const result = await manage.importMembers(payload, req);
  if (result.error) return res.status(result.code === 'FORBIDDEN' ? 403 : 400).json(result);
  res.json(result);
});

app.post('/api/manage/members/quick', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await manage.quickRegister(req.body || {}, req);
  if (result.error) {
    const status = result.code === 'FORBIDDEN' ? 403 : (result.member ? 409 : 400);
    return res.status(status).json(result);
  }
  res.json(result);
});

app.patch('/api/members/:memberId', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await manage.updateMember(req.params.memberId, req.body || {}, req);
  if (result.error) {
    const status = result.code === 'FORBIDDEN' ? 403
      : /不存在|未找到|找不到/.test(String(result.error || '')) ? 404
      : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

app.patch('/api/manage/members/:memberId/profile-review', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await manage.reviewMemberProfile(req.params.memberId, req.body || {}, req);
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

app.get('/api/manage/members/:memberId/astrology-profile', async (req, res) => {
  const member = await requireMemberAdminAccess(
    req, res, req.params.memberId, adminPermissions.PERMISSION_KEYS.MEMBERS_VIEW,
  );
  if (!member) return;
  const profile = await db.getAstrologyProfile(req.params.memberId);
  res.json({ ok: true, memberId: req.params.memberId, profile: profile || null });
});

app.put('/api/manage/members/:memberId/astrology-profile', async (req, res) => {
  const member = await requireMemberAdminAccess(
    req, res, req.params.memberId, adminPermissions.PERMISSION_KEYS.MEMBERS_EDIT,
  );
  if (!member) return;
  const body = req.body || {};
  const birthDate = String(body.birthDate || '').trim();
  if (!astrology.parseBirthDate(birthDate)) {
    return res.status(400).json({ error: '出生日期格式应为 YYYY-MM-DD，且必须是有效日期' });
  }
  const birthTime = String(body.birthTime || '').trim();
  if (birthTime && !astrology.parseBirthTime(birthTime)) {
    return res.status(400).json({ error: '出生时间格式应为 HH:mm，或留空' });
  }
  const birthPlace = String(body.birthPlace || '').trim().slice(0, 64);
  const profile = await db.upsertAstrologyProfile(req.params.memberId, {
    birthDate,
    birthTime,
    birthPlace,
    updatedBy: req.auth?.adminUser?.username || 'admin',
  });
  res.json({ ok: true, memberId: req.params.memberId, profile });
});

app.get('/api/manage/matches/:memberId', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    const limit = parseInt(req.query.limit, 10) || 8;
    const force = req.query.force === '1' || req.query.force === 'true';
    const skipAi = req.query.skipAi === '1' || req.query.skipAi === 'true';
    const aiTopN = parseInt(req.query.aiTopN, 10) || 3;
    const result = await manage.suggestMatches(req.params.memberId, limit, { force, skipAi, aiTopN });
    if (result.error) {
      const status = result.code === 'MATCH_PROFILE_INCOMPLETE' ? 403 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (err) {
    console.error('[manage/matches]', err);
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.post('/api/manage/decision-feedback', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await manage.recordDecisionFeedback({
    ...(req.body || {}),
    adminUser: req.auth?.adminUser?.username || req.auth?.username || 'admin',
  });
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

app.get('/api/manage/decision-report', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await manage.getDecisionReportForPair(
    req.query.seekerId,
    req.query.candidateId,
    {
      ranks: {
        engineRank: req.query.engineRank != null ? parseInt(req.query.engineRank, 10) : null,
        displayRank: req.query.displayRank != null ? parseInt(req.query.displayRank, 10) : null,
      },
    }
  );
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

app.get('/api/manage/copilot-analytics', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  res.json(await manage.getCopilotAnalytics());
});

app.get('/api/manage/case-library', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  res.json(await manage.listCopilotCaseLibrary(req.query || {}));
});

app.post('/api/manage/case-library/backfill', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  res.json(await manage.backfillCopilotCaseLibrary());
});

app.get('/api/manage/copilot-queue', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await manage.getCopilotQueueStatus(req.query.seekerId);
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

app.post('/api/manage/copilot-queue/process', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  res.json(await manage.processCopilotQueue());
});

app.get('/api/manage/match-pair', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const force = req.query.force === '1' || req.query.force === 'true';
  const result = await manage.matchPair(req.query.memberA, req.query.memberB, { force });
  if (result.error) {
    const status = result.code === 'MATCH_PROFILE_INCOMPLETE' ? 403 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

app.get('/api/manage/members/:memberId/assessment', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await manage.getMemberAssessmentReport(req.params.memberId);
  if (result.error) return res.status(404).json(result);
  res.json(result);
});

app.get('/api/manage/members/:memberId/insights', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await manage.getMemberAdminInsights(req.params.memberId);
  if (result.error) {
    const status = result.error === '会员不存在' ? 404 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

/** 煤球互动时间轴（聊天 / 运势 / 反馈 / 提取摘要） */
app.get('/api/manage/members/:memberId/coal-profile', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    const result = await coalMemberTimeline.getMemberTimeline(req.params.memberId);
    if (result.error) {
      const status = result.error === '会员不存在' ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (err) {
    console.error('[coal-profile]', err);
    res.status(500).json({ error: String(err.message || err) });
  }
});

/** 用户反馈列表（概览页） */
app.get('/api/manage/app-suggestions', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const since = req.query.since ? String(req.query.since) : null;
  const status = req.query.status ? String(req.query.status) : null;
  const limit = parseInt(req.query.limit, 10) || 20;
  const offset = parseInt(req.query.offset, 10) || 0;
  const result = await coalSuggestions.listForAdmin({ since, status, limit, offset });
  const pendingTotal = await db.countAppSuggestions({ status: 'new' });
  res.json({ ...result, pendingTotal });
});

app.patch('/api/manage/app-suggestions/:id', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const status = req.body?.status;
  if (!status) return res.status(400).json({ error: 'status required' });
  const row = await db.updateAppSuggestionStatus(parseInt(req.params.id, 10), status);
  if (!row) return res.status(404).json({ error: 'not found' });
  res.json({ ok: true, item: row });
});

/** AI 画像 — 查询 */
app.get('/api/manage/members/:memberId/ai-profile', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const memberAiProfile = require('./member-ai-profile');
  const result = await memberAiProfile.getMemberAiProfile(req.params.memberId);
  if (result.error) {
    const status = result.error === '会员不存在' ? 404 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

/** AI 画像 — 生成 / 重新生成（覆盖更新） */
app.post('/api/manage/members/:memberId/ai-profile/generate', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const memberAiProfile = require('./member-ai-profile');
  const body = req.body || {};
  const result = await memberAiProfile.generateMemberAiProfile(req.params.memberId, {
    force: body.force !== false,
    isRetry: !!body.isRetry || !!body.retry,
  });
  if (result.error && !result.profile) {
    const status = result.error === '会员不存在' ? 404
      : result.code === 'NOT_CONFIGURED' ? 503
        : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

/** 服务优先级 — 查询（红娘参考，不参与匹配） */
app.get('/api/manage/members/:memberId/service-priority', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const svc = require('./member-service-priority');
  const result = await svc.getMemberServicePriority(req.params.memberId);
  if (result.error) {
    const status = result.error === '会员不存在' ? 404 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

/** 服务优先级 — 重新计算（规则引擎） */
app.post('/api/manage/members/:memberId/service-priority/generate', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const svc = require('./member-service-priority');
  const result = await svc.generateMemberServicePriority(req.params.memberId);
  if (result.error && !result.servicePriority) {
    const status = result.error === '会员不存在' ? 404 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

/** Growth AI 学习 — 上下文预览 */
app.get('/api/manage/members/:memberId/ai-growth/context', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const growth = require('./member-ai-growth');
  const result = await growth.getGrowthContext(req.params.memberId);
  if (result.error) {
    const status = result.error === '会员不存在' ? 404 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

/** Growth AI 学习 — 画像+Memory _bundle */
app.get('/api/manage/members/:memberId/ai-growth/bundle', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const growth = require('./member-ai-growth');
  const result = await growth.getGrowthProfileBundle(req.params.memberId);
  if (result.error) {
    const status = result.error === '会员不存在' ? 404 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

/** Growth AI 学习 — 重新生成画像（版本化，append Memory） */
app.post('/api/manage/members/:memberId/ai-growth/generate', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const growth = require('./member-ai-growth');
  const body = req.body || {};
  const result = await growth.generateGrowthProfile(req.params.memberId, {
    force: body.force !== false,
    isRetry: !!body.isRetry || !!body.retry,
  });
  if (result.error && !result.profile) {
    const status = result.error === '会员不存在' ? 404
      : result.code === 'NOT_CONFIGURED' ? 503
        : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

/** Growth AI 学习 — 记录资料变更事件（可选钩子） */
app.post('/api/manage/members/:memberId/ai-growth/events', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const growth = require('./member-ai-growth');
  const body = req.body || {};
  const result = await growth.recordProfileChangeEvent(
    req.params.memberId,
    body.eventType || 'profile_updated',
    body.payload || body
  );
  if (result.error) {
    return res.status(result.error === '会员不存在' ? 404 : 400).json(result);
  }
  res.json(result);
});

/** Growth AI 行为飞轮 — 开关状态 */
app.get('/api/manage/ai-growth/loop-status', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const behaviorLoop = require('./member-ai-behavior-loop');
  const growthSignals = require('./member-ai-match-signals');
  const growthAuto = require('./member-ai-growth-auto');
  const aiService = require('./ai-service');
  const autoCfg = growthAuto.getAutoGrowthConfig();
  res.json({
    ok: true,
    loopEnabled: behaviorLoop.isGrowthLoopEnabled(),
    matchBoostEnabled: growthSignals.isGrowthMatchEnabled(),
    behaviorLlmEnabled: behaviorLoop.isBehaviorLlmEnabled(),
    aiConfigured: aiService.isConfigured(),
    maxBoost: parseInt(process.env.AI_GROWTH_MATCH_MAX_BOOST || '6', 10) || 6,
    autoGrowth: {
      enabled: autoCfg.enabled,
      eventThreshold: autoCfg.eventThreshold,
      memoryThreshold: autoCfg.memoryThreshold,
      minIntervalHours: autoCfg.minIntervalHours,
    },
  });
});

/** AI 匹配解读 — 查询 */
app.get('/api/manage/match-pair/ai-reason', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const aiMatchReason = require('./member-ai-match-reason');
  const result = await aiMatchReason.getAiMatchReason(req.query.memberA, req.query.memberB);
  if (result.error) {
    const status = result.error.includes('不存在') ? 404 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

/** AI 匹配解读 — 生成 / 重新生成（仅解释，不影响系统匹配） */
app.post('/api/manage/match-pair/ai-reason/generate', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const aiMatchReason = require('./member-ai-match-reason');
  const body = req.body || {};
  const memberA = body.memberA || req.query.memberA;
  const memberB = body.memberB || req.query.memberB;
  const result = await aiMatchReason.generateAiMatchReason(memberA, memberB, {
    force: body.force !== false,
    isRetry: !!body.isRetry || !!body.retry,
    ruleEngineScore: body.ruleEngineScore != null ? parseInt(body.ruleEngineScore, 10) : undefined,
  });
  if (result.error && !result.reason) {
    const status = result.error.includes('不存在') ? 404
      : result.code === 'NOT_CONFIGURED' ? 503
        : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

app.get('/api/manage/assessment-match-interests', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  res.json(await manage.listAssessmentMatchInterests({
    page: req.query.page,
    pageSize: req.query.pageSize,
    limit: req.query.limit,
    since: req.query.since || null,
    dateFrom: req.query.dateFrom || null,
    dateTo: req.query.dateTo || null,
    rank: req.query.rank || null,
    status: req.query.status || null,
    q: req.query.q || null,
  }));
});

app.patch('/api/manage/assessment-match-interests/:interestId', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await manage.updateAssessmentMatchInterest(
    req.params.interestId,
    req.body || {}
  );
  if (result.error) {
    const status = result.error === '记录不存在' ? 404 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

app.get('/api/manage/members/:memberId/dates', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const limit = parseInt(req.query.limit, 10) || 50;
  const result = await manage.listMemberDates(req.params.memberId, limit);
  if (result.error) return res.status(404).json(result);
  res.json(result);
});

app.get('/api/manage/members/import/template', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="meiqiu-member-import-template.csv"');
  res.send(manage.importTemplateCsv());
});

app.get('/api/manage/dates/upcoming', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  let minutes = 30;
  if (req.query.minutes != null) minutes = parseInt(req.query.minutes, 10) || 30;
  else if (req.query.hours != null) minutes = (parseInt(req.query.hours, 10) || 2) * 60;
  const lite = req.query.lite === '1' || req.query.lite === 'true';
  const limit = req.query.limit != null ? parseInt(req.query.limit, 10) : undefined;
  res.json({ dates: await manage.listUpcomingDates(minutes, { lite, limit }) });
});

app.get('/api/manage/members/summary', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await manage.getMemberSummaryStats(req);
  res.json(result);
});

app.get('/api/manage/dates/stats', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  res.json(await manage.getDateStats());
});

app.get('/api/manage/dates', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await manage.listDates({
    status: req.query.status || null,
    memberId: req.query.memberId || null,
    q: req.query.q || null,
    city: req.query.city || null,
    dateFrom: req.query.dateFrom || null,
    dateTo: req.query.dateTo || null,
    sort: req.query.sort || null,
    page: req.query.page,
    pageSize: req.query.pageSize,
  });
  res.json(result);
});

app.post('/api/manage/dates', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await manage.createDate(req.body || {});
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

app.patch('/api/manage/dates/:dateId', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await manage.updateDate(req.params.dateId, req.body || {});
  if (result.error) return res.status(404).json(result);
  res.json(result);
});

app.delete('/api/manage/dates/:dateId', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await manage.deleteDate(req.params.dateId);
  if (result.error) return res.status(404).json(result);
  res.json(result);
});

app.get('/api/manage/dates/:dateId/interviews', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await manage.getDateDetail(req.params.dateId);
  if (result.error) return res.status(404).json(result);
  res.json({ interviews: result.date.interviews || [], date: result.date });
});

app.post('/api/manage/dates/:dateId/interviews', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await manage.saveDateInterviews(req.params.dateId, req.body || {});
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

app.get('/api/manage/heartpick/summary', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    res.json(await heartpickHistory.getSummary());
  } catch (e) {
    res.status(500).json({ error: e.message || '加载汇总失败' });
  }
});

app.get('/api/manage/heartpick/history-activity', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    res.json(await heartpickHistory.getHistoryActivitySince(req.query.since || null));
  } catch (e) {
    res.status(500).json({ error: e.message || '加载互选动态失败' });
  }
});

app.get('/api/manage/heartpick/sessions', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    res.json(await heartpickHistory.listSessions({
      page: req.query.page,
      pageSize: req.query.pageSize,
      q: req.query.q || req.query.search,
      status: req.query.status,
      dateFrom: req.query.dateFrom,
      dateTo: req.query.dateTo,
    }));
  } catch (e) {
    res.status(500).json({ error: e.message || '加载场次列表失败' });
  }
});

app.get('/api/manage/heartpick/sessions/:eventId', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const eventId = parseEventId(req.params.eventId);
  if (!eventId) return res.status(400).json({ error: '无效的活动 ID' });
  try {
    const detail = await heartpickHistory.getSessionDetail(
      eventId,
      enrichSubmissionsWithMembers
    );
    if (detail.error) return res.status(404).json(detail);
    res.json(detail);
  } catch (e) {
    res.status(500).json({ error: e.message || '加载场次详情失败' });
  }
});

app.get('/api/manage/heartpick/members', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    res.json(await heartpickHistory.listMemberStats({
      page: req.query.page,
      pageSize: req.query.pageSize,
      q: req.query.q || req.query.search,
      city: req.query.city,
    }));
  } catch (e) {
    res.status(500).json({ error: e.message || '加载会员统计失败' });
  }
});

// --- 煤球 App 客户资料（小程序 / H5 资料页 + 管理后台）---
async function resolveCoalAppUser(req) {
  const id = req.query.id || req.body?.id;
  const phone = req.query.phone || req.body?.phone || req.headers['x-coal-phone'];
  return coalAppUsers.resolveUser({ id, phone });
}

app.get('/api/user', async (req, res) => {
  try {
    const row = await resolveCoalAppUser(req);
    if (!row) return res.status(404).json({ error: 'User not found' });
    res.json(await coalAppUsers.formatUser(row, { withStats: true }));
  } catch (e) {
    res.status(500).json({ error: e.message || 'Failed to fetch user' });
  }
});

app.put('/api/user', async (req, res) => {
  try {
    const row = await coalAppUsers.upsertUser(req.body || {});
    res.json(await coalAppUsers.formatUser(row));
  } catch (e) {
    res.status(500).json({ error: e.message || 'Failed to update user' });
  }
});

app.post('/api/coal-app/lookup-by-phone', async (req, res) => {
  try {
    const phone = coalAppUsers.normalizePhone(req.body?.phone);
    if (!phone) return res.status(400).json({ error: '请输入有效手机号' });
    let row = await coalAppUsers.getUserByPhone(phone);
    if (!row) {
      row = await coalAppUsers.upsertUser({ phone, name: '嘿！煤球君' });
    }
    res.json(await coalAppUsers.formatUser(row, { withStats: true }));
  } catch (e) {
    res.status(500).json({ error: e.message || '查询失败' });
  }
});

app.get('/api/coal-app/profile', async (req, res) => {
  try {
    const row = await resolveCoalAppUser(req);
    if (!row) return res.status(404).json({ error: '资料不存在' });
    res.json(await coalAppUsers.formatUser(row, { withStats: true }));
  } catch (e) {
    res.status(500).json({ error: e.message || '加载资料失败' });
  }
});

app.put('/api/coal-app/profile', async (req, res) => {
  try {
    const row = await coalAppUsers.upsertUser(req.body || {});
    res.json(await coalAppUsers.formatUser(row, { withStats: true }));
  } catch (e) {
    res.status(500).json({ error: e.message || '保存资料失败' });
  }
});

app.get('/api/admin/users', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    const rows = await coalAppUsers.listUsers({ q: req.query.q });
    const users = await Promise.all(rows.map((row) => coalAppUsers.formatUser(row, { withStats: true })));
    res.json({ total: users.length, users });
  } catch (e) {
    res.status(500).json({ error: e.message || '获取客户列表失败' });
  }
});

app.get('/api/admin/users/:id', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    const row = await coalAppUsers.getUserById(parseInt(req.params.id, 10));
    if (!row) return res.status(404).json({ error: '客户不存在' });
    res.json(await coalAppUsers.formatUser(row, { withStats: true }));
  } catch (e) {
    res.status(500).json({ error: e.message || '获取客户详情失败' });
  }
});

app.put('/api/admin/users/:id', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    const row = await coalAppUsers.upsertUser({ ...req.body, id: parseInt(req.params.id, 10) });
    res.json(await coalAppUsers.formatUser(row, { withStats: true }));
  } catch (e) {
    res.status(500).json({ error: e.message || '更新客户资料失败' });
  }
});

app.post('/api/admin/users', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    if (!String(req.body?.name || '').trim()) {
      return res.status(400).json({ error: '昵称不能为空' });
    }
    const row = await coalAppUsers.upsertUser(req.body || {});
    res.status(201).json(await coalAppUsers.formatUser(row, { withStats: true }));
  } catch (e) {
    res.status(500).json({ error: e.message || '创建客户失败' });
  }
});

app.delete('/api/admin/users/:id', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    const deleted = await coalAppUsers.deleteUser(parseInt(req.params.id, 10));
    if (!deleted) return res.status(404).json({ error: '客户不存在' });
    res.json({ ok: true, id: deleted.id });
  } catch (e) {
    if (e.code === 'FORBIDDEN') return res.status(400).json({ error: e.message });
    res.status(500).json({ error: e.message || '删除客户失败' });
  }
});

expressMiddleware.registerFallbacks(app);

async function start() {
  securityBoot.assertProductionSecrets();

  process.on('unhandledRejection', (reason) => {
    console.error('[backend] unhandledRejection:', reason);
  });
  process.on('uncaughtException', (err) => {
    console.error('[backend] uncaughtException:', err);
  });

  await db.waitForDb();
  await db.initSchema();
  memberPhotos.ensureUploadsRoot();
  memberMaterials.ensureUploadsRoot();
  await migrate.importFromJson();
  await migrate.migrateMemberVerificationProfile();
  await members.syncAdminPinFromEnv();
  await adminUsers.ensureBootstrapAdmin();
  await adminUsers.syncAdminPasswordFromEnv();
  try {
    await rbac.initRbac();
  } catch (e) {
    console.error('[rbac] init failed:', e.message);
  }

  if (process.env.HEARTPICK_MOUNTED === '1') {
    tuesdayMatchJobs.startTuesdayMatchJobs();
    return;
  }

  app.listen(PORT, '0.0.0.0', () => {
    tuesdayMatchJobs.startTuesdayMatchJobs();
    console.log('');
    console.log('  💗 嘿！煤球 API 已启动');
    console.log('  照片上传:   已关闭真人验证（上传后后台异步颜值分析）');
    const wx = wechatOAuth.isMiniProgramConfigured();
    console.log(`  对外地址:   ${getPublicBaseUrl({ headers: { host: PRODUCTION_DOMAIN, 'x-forwarded-proto': 'https' } })}`);
    console.log(`  微信登录:   ${wx ? '小程序已配置 AppSecret' : '⚠ 未配置 WECHAT_MINI_APP_SECRET / WECHAT_APP_SECRET'}`);
    console.log(`  会员登记:   ${PUBLIC_BASE_URL}/member-register.html`);
    console.log(`  三观测评:   ${PUBLIC_BASE_URL}/member-assessment.html`);
    console.log(`  管理后台:   ${publicBaseUrlUtil.getAdminShellUrl('member-manage')}`);
    console.log(`  活动管理:   ${publicBaseUrlUtil.getAdminShellUrl('social-activity-admin')}`);
    console.log(`  客户后台:   ${publicBaseUrlUtil.getAdminShellUrl('coal-profile-admin')}`);
    console.log(`  周五专场:   ${publicBaseUrlUtil.getAdminShellUrl('tuesday-match-admin')}`);
    console.log(`  (后台路径前缀 ADMIN_BASE_PATH=${publicBaseUrlUtil.ADMIN_BASE_PATH})`);
    console.log('');
  });
}

module.exports = { app, start };

if (require.main === module) {
  start().catch((e) => {
    console.error('启动失败:', e);
    process.exit(1);
  });
}
