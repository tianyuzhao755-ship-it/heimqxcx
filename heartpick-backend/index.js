const path = require('path');
try {
  // 加载仓库根目录 .env（本地联调：TUESDAY_MATCH_TEST_MODE 等）
  require(path.join(__dirname, '..', 'node_modules', 'dotenv')).config({
    path: path.join(__dirname, '..', '.env'),
    // 允许 .env 覆盖空的系统环境变量，避免 WECHAT_APP_SECRET="" 导致未配置
    override: true,
  });
} catch (_) {
  /* dotenv 可选 */
}

const express = require('express');
const cors = require('cors');
const multer = require('multer');
const QRCode = require('qrcode');
const db = require('./db');
const migrate = require('./migrate');
const members = require('./members');
const manage = require('./member-manage');
const assessment = require('./assessment');
const memberPhotos = require('./member-photos');
const heartpickTags = require('./heartpick-tags');
const heartpickHistory = require('./heartpick-history');
const verifications = require('./member-verifications');
const wechatJssdk = require('./wechat-jssdk');
const memberAuth = require('./member-auth');
const memberAccount = require('./member-account');
const wechatOAuth = require('./wechat-oauth');
const jwtAuth = require('./jwt-auth');
const phoneSmsAuth = require('./phone-sms-auth');
const dateDropMatch = require('./date-drop-match');
const tuesdaySchedule = require('./tuesday-match-schedule');
const tuesdayMatchJobs = require('./tuesday-match-jobs');
const coalAppUsers = require('./coal-app-users');
const socialActivities = require('./social-activities');
const socialActivityCategories = require('./social-activity-categories');
const socialActivityHost = require('./social-activity-host');
const socialActivityHosts = require('./social-activity-hosts');
const coalAiChat = require('./coal-ai-chat');
const coalChatInsights = require('./coal-chat-insights');
const coalSuggestions = require('./coal-suggestions');
const coalChatHistory = require('./coal-chat-history');
const coalFortune = require('./coal-fortune');
const coalUsageLimits = require('./coal-usage-limits');
const coalMatchPool = require('./coal-match-pool');
const coalMemberTimeline = require('./coal-member-timeline');
const coalGrowth = require('./coal-growth');
const socialActivityPay = require('./social-activity-pay');
const wechatPay = require('./wechat-pay');

const SELECT_DURATION_HOURS_DEFAULT = 4;

function parseSelectDeadline(raw) {
  if (raw === null || raw === '') return null;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return undefined;
  return d.toISOString();
}

function computeSelectWindow(status, openedAt, hours, selectDeadline) {
  const h = Math.min(24, Math.max(1, parseInt(hours, 10) || SELECT_DURATION_HOURS_DEFAULT));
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
// 统一入口 .env 里 PORT=8080 是 Nginx/前端；本进程只听 BACKEND_PORT（默认 3457）
const PORT = Number(process.env.BACKEND_PORT || process.env.HEARTPICK_PORT || 3457) || 3457;
const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL || `http://localhost:${process.env.FRONTEND_PORT || process.env.PORT || 8080}`).replace(/\/$/, '');

app.use(cors());
app.use(express.json({ limit: '5mb' }));
app.use(jwtAuth.attachAuthContext());
app.use((err, req, res, next) => {
  if (err instanceof SyntaxError && 'body' in err) {
    return res.status(400).json({ error: err.message || 'JSON 解析失败', code: 'REQUEST_ERROR' });
  }
  return next(err);
});

const importUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

// Community event ideas: only verified member credentials may create or like.
function ideaMember(req, res) {
  if (!req.auth?.member || !['jwt', 'legacy_token'].includes(req.auth.method)) {
    res.status(401).json({ error: '请先登录后参与', code: 'AUTH_REQUIRED' }); return null;
  }
  return req.auth.member;
}
app.get('/api/activity-ideas', async (req, res) => {
  try {
    const memberId = ['jwt', 'legacy_token'].includes(req.auth?.method) ? req.auth.member?.memberId : '';
    const { rows } = await db.query(`WITH ranked AS (
      SELECT i.id, i.content, i.author_name AS "authorName", i.show_on_home AS "showOnHome", i.created_at,
        COUNT(l.member_id)::int AS likes, COALESCE(BOOL_OR(l.member_id = $1), false) AS liked
      FROM activity_ideas i LEFT JOIN activity_idea_likes l ON l.idea_id = i.id
      WHERE i.status = 'approved' GROUP BY i.id
    ), numbered AS (
      SELECT *, ROW_NUMBER() OVER (ORDER BY likes DESC, created_at ASC, id ASC)::int AS rank FROM ranked
    ) SELECT id, content, "authorName", "showOnHome", likes, liked, rank
      FROM numbered ORDER BY "showOnHome" DESC, rank ASC LIMIT 50`, [memberId || '']);
    res.json({ items: rows });
  } catch (e) { res.status(500).json({ error: '提案榜加载失败' }); }
});
app.post('/api/activity-ideas', async (req, res) => {
  const member = ideaMember(req, res); if (!member) return;
  const content = String(req.body?.content || '').trim();
  if (content.length < 2 || content.length > 100) return res.status(400).json({ error: '请输入 2 至 100 字的活动想法' });
  try {
    const name = String(member.profile?.name || '煤球伙伴').trim().slice(0, 24) || '煤球伙伴';
    await db.query('INSERT INTO activity_ideas (member_id, author_name, content) VALUES ($1,$2,$3)', [member.memberId, name, content]);
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: '提交失败，请稍后重试' }); }
});
app.post('/api/activity-ideas/:id/like', async (req, res) => {
  const member = ideaMember(req, res); if (!member) return;
  const id = Number(req.params.id); if (!Number.isSafeInteger(id) || id < 1) return res.status(400).json({ error: '提案不存在' });
  try {
    const result = await db.query(`INSERT INTO activity_idea_likes (idea_id, member_id)
      SELECT id, $2 FROM activity_ideas WHERE id=$1 AND status='approved' ON CONFLICT DO NOTHING RETURNING idea_id`, [id, member.memberId]);
    if (!result.rowCount) return res.status(409).json({ error: '已点赞或提案已下架' });
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: '点赞失败，请稍后重试' }); }
});
app.get('/api/manage/activity-ideas', async (req, res) => {
  if (!req.auth?.isAdmin) return res.status(401).json({ error: '请先登录后台' });
  try { const { rows } = await db.query(`SELECT i.id, i.content, i.author_name AS "authorName", i.member_id AS "memberId", i.status, i.show_on_home AS "showOnHome", i.created_at AS "createdAt", COUNT(l.member_id)::int AS likes FROM activity_ideas i LEFT JOIN activity_idea_likes l ON l.idea_id=i.id GROUP BY i.id ORDER BY CASE WHEN i.status='pending' THEN 0 ELSE 1 END, i.created_at DESC LIMIT 200`); res.json({ items: rows }); }
  catch (e) { res.status(500).json({ error: '加载失败' }); }
});
app.patch('/api/manage/activity-ideas/:id', async (req, res) => {
  if (!req.auth?.isAdmin) return res.status(401).json({ error: '请先登录后台' });
  const id = Number(req.params.id), status = req.body?.status;
  if (!Number.isSafeInteger(id) || id < 1 || !['approved','rejected'].includes(status)) return res.status(400).json({ error: '参数错误' });
  try { const result = await db.query("UPDATE activity_ideas SET status=$2, show_on_home=CASE WHEN $2 = 'approved' THEN show_on_home ELSE false END WHERE id=$1 RETURNING id", [id,status]); if (!result.rowCount) return res.status(404).json({ error: '提案不存在' }); res.json({ ok:true }); }
  catch (e) { res.status(500).json({ error: '审核失败' }); }
});

app.patch('/api/manage/activity-ideas/:id/home-display', async (req, res) => {
  if (!req.auth?.isAdmin) return res.status(401).json({ error: '请先登录后台' });
  const id = Number(req.params.id), showOnHome = req.body?.showOnHome;
  if (!Number.isSafeInteger(id) || id < 1 || typeof showOnHome !== 'boolean') return res.status(400).json({ error: '参数错误' });
  try {
    const result = await db.query(`UPDATE activity_ideas SET show_on_home=$2 WHERE id=$1 AND (status='approved' OR $2=false) RETURNING id`, [id, showOnHome]);
    if (!result.rowCount) return res.status(404).json({ error: '提案不存在或尚未审核通过' });
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: '设置首页展示失败' }); }
});

app.get('/health', (req, res) => {
  const { ASSESSMENT_VERSION, REPORT_COPY_REVISION } = require('./assessment-modules');
  res.json({
    ok: true,
    service: 'meiqiu-backend',
    assessmentVersion: ASSESSMENT_VERSION,
    reportCopyRevision: REPORT_COPY_REVISION,
  });
});

app.get('/api/config', async (req, res) => {
  const photoVerify = require('./photo-verify');
  const fvCfg = photoVerify.getConfig();
  let uiTheme = 'yellow';
  try {
    const cfg = await members.readMemberConfig();
    uiTheme = cfg.uiTheme === 'dark' ? 'dark' : 'yellow';
  } catch (e) {}
  res.json({
    publicBaseUrl: getPublicBaseUrl(req),
    registerUrl: buildRegisterUrl(req),
    wechatJssdk: wechatJssdk.isConfigured(),
    uiTheme,
    faceVerify: {
      mode: photoVerify.useCloudApi() ? 'api' : 'local',
      configured: photoVerify.useCloudApi() && photoVerify.isConfigured(),
      required: photoVerify.isRequireApi(),
      provider: photoVerify.useCloudApi() ? fvCfg.provider : 'local',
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
  const s = String(raw).trim();
  if (s.length < 2 || s.length > 64) return null;
  if (/[\\/:*?"<>|]/.test(s)) return null;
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

function buildSelectUrl(eventId) {
  return `${PUBLIC_BASE_URL}/select.html?event=${encodeURIComponent(eventId)}`;
}

function getRequestBaseUrl(req) {
  if (req && req.headers) {
    const forwardedHost = req.headers['x-forwarded-host'];
    if (forwardedHost) {
      const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
      return `${proto}://${String(forwardedHost).split(',')[0].trim()}`.replace(/\/$/, '');
    }
    const host = req.headers.host;
    if (host) {
      const proto = req.secure ? 'https' : 'http';
      return `${proto}://${host}`.replace(/\/$/, '');
    }
  }
  return PUBLIC_BASE_URL;
}

/** Prefer PUBLIC_BASE_URL so QR/登记链接不随本机 localhost 访问变化 */
function getPublicBaseUrl(req) {
  const env = process.env.PUBLIC_BASE_URL;
  if (env && String(env).trim()) {
    return String(env).replace(/\/$/, '');
  }
  return getRequestBaseUrl(req);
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

async function requireAdminPin(req, res) {
  const pin = req.headers['x-admin-pin'] || req.query.pin;
  if (!(await members.checkAdminPin(pin))) {
    res.status(401).json({ error: '管理 PIN 不正确' });
    return false;
  }
  return true;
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
      selectUrl: eventId ? buildSelectUrl(eventId) : null,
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
    eventId: config?.eventId || eventId,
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
      return res.status(400).json({ error: '无效的活动 ID（2～64 字符，勿含特殊符号）' });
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
      upsertPayload.selectDurationHours = parseInt(rawDuration, 10);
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
      selectUrl: buildSelectUrl(eventId),
      previousEventId: previousEventId && previousEventId !== eventId ? previousEventId : null,
      createdAsNew: !!(previousEventId && previousEventId !== eventId && !existing),
    });
  } catch (e) {
    res.status(500).json({ error: e.message || '保存失败' });
  }
});

async function handleEventStatus(req, res) {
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
    selectUrl: buildSelectUrl(eventId),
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
    const url = buildSelectUrl(eventId);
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
  res.json({ eventId, from, preset: preset || null });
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
  const allMembers = await members.readMembers();
  const out = [];
  for (const s of list) {
    const sub = { ...s };
    if (sub.memberId) {
      const m = allMembers.find((x) => x.memberId === sub.memberId);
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
    const bound = allMembers.find(
      (m) => m.meta?.eventBinding?.eventId === eventId && m.meta?.eventBinding?.number === sub.from
    );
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
      const byPhone = await db.findMemberByPhone(phone);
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
  const config = attachSelectWindow(await db.getEventConfig(eventId));
  const allMembers = await members.readMembers();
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
  if (!sub) return res.status(404).json({ error: '请先完成煤球伙伴选择提交' });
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
  const eventId = requireEventQuery(req, res);
  if (!eventId) return;
  if (!(await db.hasEventConfig(eventId))) {
    return res.status(403).json({ error: '活动未配置', code: 'NOT_CONFIGURED' });
  }
  const list = await enrichSubmissionsWithMembers(eventId, await db.listSubmissions(eventId));
  const limit = Math.min(6, Math.max(2, parseInt(req.query.limit, 10) || 3));
  const map = {};
  for (const mySub of list) {
    const rec = await buildRecommendationsPayload(eventId, mySub, list, {
      limit,
      randomPick: false,
      blurAll: false,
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
        ? '活动填写已截止，无法再提交煤球伙伴选择'
        : `选伙伴开放 ${config.selectDurationHours || SELECT_DURATION_HOURS_DEFAULT} 小时，挑选已截止`,
      code: closedByDeadline ? 'SELECT_DEADLINE_PASSED' : 'SELECT_WINDOW_CLOSED',
      selectDeadline: config.selectDeadline || null,
      selectClosesAt: config.selectClosesAt || null,
    });
  }
  if (config.status !== 'open') {
    return res.status(403).json({ error: '选伙伴已结束，无法提交', code: 'EVENT_CLOSED' });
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
    // vibe 标签已取消必填，允许空数组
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
    uiTheme: config.uiTheme === 'dark' ? 'dark' : 'yellow',
  });
});

app.put('/api/members/config', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const { membershipDays, defaultTier, adminPin, registrationEnabled, uiTheme } = req.body || {};
  const config = await members.writeMemberConfig({
    membershipDays,
    defaultTier,
    adminPin,
    registrationEnabled,
    uiTheme,
  });
  res.json({
    ok: true,
    config: {
      membershipDays: config.membershipDays,
      defaultTier: config.defaultTier,
      registrationEnabled: config.registrationEnabled !== false,
      uiTheme: config.uiTheme === 'dark' ? 'dark' : 'yellow',
    },
  });
});

app.get('/api/members/register/status', async (req, res) => {
  try {
    const enabled = await members.isRegistrationEnabled();
    res.json({
      enabled,
      registrationEnabled: enabled,
      registerUrl: buildRegisterUrl(req),
      publicBaseUrl: getPublicBaseUrl(req),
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
    const member = await db.findMemberByPhone(result.phone);
    const registered = !!(member && !members.isExpired(member.expiresAt));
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
  const { enabled, registrationEnabled } = req.body || {};
  const raw = enabled != null ? enabled : registrationEnabled;
  if (typeof raw !== 'boolean') {
    return res.status(400).json({ error: '请提供 enabled（true/false）' });
  }
  const out = await members.setRegistrationGate(raw);
  res.json({
    ok: true,
    enabled: out.registrationEnabled,
    registrationEnabled: out.registrationEnabled,
    registerUrl: buildRegisterUrl(req),
    updatedAt: out.updatedAt,
  });
});

app.patch('/api/members/register/gate', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const { enabled, registrationEnabled } = req.body || {};
  const raw = enabled != null ? enabled : registrationEnabled;
  if (typeof raw !== 'boolean') {
    return res.status(400).json({ error: '请提供 enabled（true/false）' });
  }
  const out = await members.setRegistrationGate(raw);
  res.json({
    ok: true,
    enabled: out.registrationEnabled,
    registrationEnabled: out.registrationEnabled,
    registerUrl: buildRegisterUrl(req),
    updatedAt: out.updatedAt,
  });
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
    const body = req.body || {};
    // 带上已解析的会员身份供 registerMember 判断「本人修改」，避免手机号被误判为已占用
    const result = await members.registerMember(body, {
      authMember: req.auth?.member || null,
      authMethod: req.auth?.method || '',
    });
    if (result.error) {
      if (result.code === 'REGISTRATION_CLOSED') {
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
  res.json(await members.verifyMember(String(memberId).trim(), token));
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
  const token = req.query.token || '';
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
    education: req.query.education,
    income: req.query.income,
    source: req.query.source,
    seeking: req.query.seeking,
    ageMin: req.query.ageMin,
    ageMax: req.query.ageMax,
    heightMin: req.query.heightMin,
    heightMax: req.query.heightMax,
    marital: req.query.marital,
    children: req.query.children,
    appearanceType: req.query.appearanceType,
    complete: req.query.complete,
    tier: req.query.tier,
    planType: req.query.planType,
    chip: req.query.chip || (req.query.filter === 'noAssessment' ? 'noAssessment' : undefined),
    assessed: req.query.assessed,
    sort: req.query.sort,
  });
  res.json(result);
});

app.post('/api/members/:memberId/follow-log', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await manage.addFollowLog(req.params.memberId, req.body || {});
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

app.get('/api/members/:memberId', async (req, res) => {
  const member = await members.findMember(req.params.memberId);
  if (!member) return res.status(404).json({ error: '会员不存在' });
  res.json({ member: members.publicMember(member) });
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
  try {
    const result = await dateDropMatch.enrollByPhone(req.body?.phone, {
      autoEnroll: req.body?.autoEnroll,
      weeklyMood: req.body?.weeklyMood,
      skipMicroQuestions: req.body?.skipMicroQuestions,
      microAnswers: req.body?.microAnswers,
    });
    if (result.error) {
      // 业务失败统一 400，避免小程序把 404 当成「接口不存在 / 无法连接」
      return res.status(400).json(result);
    }
    try {
      const phone = req.body?.phone;
      const member = phone ? await db.findMemberByPhone(String(phone).replace(/\D/g, '')) : null;
      const weekKey = result.weekKey || coalUsageLimits.getFortuneDayKey();
      result.growth = await coalGrowth.award({
        memberId: member?.memberId,
        phone,
        eventType: 'tuesday_enroll',
        refId: weekKey,
      });
    } catch (e) {
      console.warn('[coal-growth] tuesday_enroll:', e.message);
    }
    res.json(result);
  } catch (e) {
    console.error('[tuesday-match/enroll]', e);
    res.status(500).json({ error: e.message || '报名失败，请稍后重试' });
  }
});

app.post('/api/tuesday-match/preferences', async (req, res) => {
  try {
    if (req.body?.autoEnroll != null) {
      const result = await dateDropMatch.setAutoEnrollByPhone(req.body?.phone, req.body?.autoEnroll);
      if (result.error) return res.status(400).json(result);
      return res.json(attachScheduleSnapshot(result));
    }
    // 仅同步心情文案时不改自动报名开关，返回当前状态
    const result = await dateDropMatch.getResultByPhone(req.body?.phone);
    if (result.error) return res.status(400).json(result);
    res.json(attachScheduleSnapshot(result));
  } catch (e) {
    console.error('[tuesday-match/preferences]', e);
    res.status(500).json({ error: e.message || '保存偏好失败' });
  }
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
    const nextDate = new Date(`${schedule.weekKey}T00:00:00Z`);
    nextDate.setUTCDate(nextDate.getUTCDate() + 7);
    const nextSchedule = tuesdaySchedule.buildSchedulePayload(nextDate.toISOString().slice(0, 10));
    return { ...payload, schedule, nextSchedule, scheduleCustom: false };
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

app.post('/api/tuesday-match/cancel-enrollment', async (req, res) => {
  try {
    const result = await dateDropMatch.cancelEnrollmentByPhone(req.body?.phone);
    if (result.error) return res.status(400).json(result);
    res.json(result);
  } catch (e) {
    console.error('[tuesday-match/cancel-enrollment]', e);
    res.status(500).json({ error: e.message || '取消报名失败' });
  }
});

app.get('/api/tuesday-match/result', async (req, res) => {
  try {
    const result = await dateDropMatch.getResultByPhone(req.query.phone);
    if (result.error) return res.status(400).json(result);
    if (result.ok && result.status === 'matched' && result.weekKey) {
      try {
        const phone = req.query.phone;
        const member = phone ? await db.findMemberByPhone(String(phone).replace(/\D/g, '')) : null;
        result.growth = await coalGrowth.award({
          memberId: result.memberId || member?.memberId,
          phone,
          eventType: 'tuesday_matched',
          refId: result.weekKey,
        });
      } catch (e) {
        console.warn('[coal-growth] tuesday_matched:', e.message);
      }
    }
    res.json(attachScheduleSnapshot(result));
  } catch (e) {
    console.error('[tuesday-match/result]', e);
    res.status(500).json({ error: e.message || '获取匹配结果失败' });
  }
});

/** 微题门禁：当前算法不强制微题，返回可跳过，避免小程序 404 */
app.get('/api/tuesday-match/micro-questions', async (req, res) => {
  try {
    const phone = String(req.query.phone || '').replace(/\D/g, '');
    if (!/^1\d{10}$/.test(phone)) {
      return res.status(400).json({ error: '请输入正确的 11 位手机号' });
    }
    res.json({
      ok: true,
      needMicroQuestions: false,
      canSkip: true,
      message: '',
      microQuestionSet: { questions: [] },
    });
  } catch (e) {
    res.status(500).json({ error: e.message || '加载失败' });
  }
});

app.post('/api/tuesday-match/micro-questions/submit', async (req, res) => {
  try {
    res.json({ ok: true, needMicroQuestions: false, accepted: true });
  } catch (e) {
    res.status(500).json({ error: e.message || '提交失败' });
  }
});

app.post('/api/tuesday-match/consent', async (req, res) => {
  try {
    const result = await dateDropMatch.submitMatchConsent(req.body?.phone, req.body);
    if (result.error) return res.status(400).json(result);
    res.json(result);
  } catch (e) {
    console.error('[tuesday-match/consent]', e);
    res.status(500).json({ error: e.message || '提交意向失败' });
  }
});

app.post('/api/tuesday-match/feedback', async (req, res) => {
  try {
    const result = await dateDropMatch.submitMatchFeedback(req.body?.phone, req.body);
    if (result.error) return res.status(400).json(result);
    res.json(result);
  } catch (e) {
    console.error('[tuesday-match/feedback]', e);
    res.status(500).json({ error: e.message || '提交反馈失败' });
  }
});

app.post('/api/tuesday-match/arrival', async (req, res) => {
  try {
    // 到场确认走 feedback 流程扩展字段；暂无独立实现时返回明确业务错误（非 404）
    if (typeof dateDropMatch.submitMatchArrival === 'function') {
      const result = await dateDropMatch.submitMatchArrival(req.body?.phone, req.body);
      if (result.error) return res.status(400).json(result);
      return res.json(result);
    }
    return res.status(400).json({ ok: false, error: '到场确认暂未开放，请使用派对反馈' });
  } catch (e) {
    console.error('[tuesday-match/arrival]', e);
    res.status(500).json({ error: e.message || '到场确认失败' });
  }
});

app.post('/api/tuesday-match/run', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const weekKey = req.body?.weekKey || dateDropMatch.resolveDefaultWeekKey();
  const result = await dateDropMatch.runWeeklyMatching(weekKey, { force: true });
  res.json(result);
});

app.get('/api/manage/tuesday-match/overview', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const weekKey = req.query.weekKey ? String(req.query.weekKey).slice(0, 16) : null;
  res.json(await dateDropMatch.getAdminOverview(weekKey));
});

app.post('/api/manage/tuesday-match/capacity', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const weekKey = String(req.body?.weekKey || '');
  const maxParticipants = req.body?.maxParticipants;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(weekKey) || !Number.isSafeInteger(maxParticipants) || maxParticipants < 0 || maxParticipants > 100000) {
    return res.status(400).json({ error: '期次或人数上限无效' });
  }
  try { res.json({ ok: true, weekKey, ...(await db.setTuesdayMatchCapacity(weekKey, maxParticipants)) }); }
  catch (e) { res.status(500).json({ error: '保存人数上限失败' }); }
});

app.post('/api/manage/tuesday-match/run', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const weekKey = req.body?.weekKey || dateDropMatch.resolveDefaultWeekKey();
  const result = await dateDropMatch.runWeeklyMatching(weekKey, { force: true });
  res.json(result);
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

/**
 * 清掉某期某些会员的意向/到场/反馈记录（手动测试用）。
 *
 * ⚠️ 仅在 TUESDAY_MATCH_TEST_MODE=1 时开放。
 * 生产环境这个接口直接 404，避免误用导致真实反馈被删除。
 */
app.post('/api/manage/tuesday-match/reset-feedbacks', async (req, res) => {
  if (process.env.TUESDAY_MATCH_TEST_MODE !== '1') {
    return res.status(404).json({ error: 'Not Found' });
  }
  if (!(await requireAdminPin(req, res))) return;
  const weekKey = req.body?.weekKey || dateDropMatch.resolveDefaultWeekKey();
  const result = await dateDropMatch.adminResetMatchFeedbacks(
    weekKey,
    req.body?.memberIds,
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

app.get('/api/social-activities/categories', (_req, res) => {
  res.json(socialActivityCategories.listCategoriesPayload());
});

async function respondSocialActivityCreateAccess(req, res) {
  try {
    const result = await socialActivityHosts.canCreateActivity({
      memberId: req.query.memberId || req.query.member_id,
      phone: req.query.phone,
    });
    res.json({
      ...result,
      isHost: !!result.canCreate,
      hostStatus: result.canCreate ? 'active' : 'none',
    });
  } catch (e) {
    res.status(500).json({ error: e.message || '查询发起权限失败' });
  }
}

/** 与 mq-staff 活动主理人授权对齐；create-access 为兼容别名 */
app.get('/api/social-activities/host-capability', respondSocialActivityCreateAccess);
app.get('/api/social-activities/create-access', respondSocialActivityCreateAccess);

app.get('/api/social-activities', async (req, res) => {
  try {
    res.json(await socialActivities.listPublicActivities(req.query));
  } catch (e) {
    res.status(500).json({ error: e.message || '加载活动失败' });
  }
});

app.get('/api/social-activities/mine', async (req, res) => {
  const result = await socialActivities.getMemberOverview(req.query.phone);
  if (result.error) {
    const status = result.notFound ? 404 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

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

app.get('/api/social-activities/:activityId', async (req, res) => {
  const result = await socialActivities.getPublicActivity(
    req.params.activityId,
    req.query.phone,
    req.query.memberId || req.query.member_id,
  );
  if (result.error) {
    const status = result.notFound ? 404 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

app.post('/api/social-activities', async (req, res) => {
  const result = await socialActivities.createActivityByPhone(req.body?.phone, req.body);
  if (result.error) {
    const status = result.notFound ? 404 : 400;
    return res.status(status).json(result);
  }
  try {
    const activityId = result.activity?.activityId || result.activity?.activity_id;
    result.growth = await coalGrowth.award({
      phone: req.body?.phone,
      eventType: 'activity_create',
      refId: activityId || 'new',
    });
  } catch (e) {
    console.warn('[coal-growth] activity_create:', e.message);
  }
  res.status(201).json(result);
});

app.put('/api/social-activities/:activityId', async (req, res) => {
  try {
    const result = await socialActivities.updateActivityByPhone(
      req.params.activityId,
      req.body?.phone,
      req.body || {},
      req.body?.memberId || req.body?.member_id
    );
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '更新活动失败' });
  }
});

app.put('/api/social-activities/:activityId/images/reorder', async (req, res) => {
  try {
    const result = await socialActivities.reorderActivityImagesByPhone(
      req.params.activityId,
      req.body?.phone || req.query.phone,
      req.body?.memberId || req.body?.member_id || req.query.memberId || req.query.member_id,
      req.body?.indices
    );
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '保存图片顺序失败' });
  }
});

app.post('/api/social-activities/:activityId/register', async (req, res) => {
  const result = await socialActivities.registerByPhone(
    req.params.activityId,
    req.body?.phone,
    req.body,
  );
  if (result.error) {
    const status = result.notFound ? 404 : 400;
    return res.status(status).json(result);
  }
  if (result.needPay) {
    const pay = await socialActivityPay.createPaymentForRegistration(
      req.params.activityId,
      req.body?.phone,
      req.body,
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
    return res.json({ ...result, ...pay });
  }
  try {
    result.growth = await coalGrowth.award({
      phone: req.body?.phone,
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
    const result = await socialActivityPay.createPaymentForRegistration(
      req.params.activityId,
      req.body?.phone,
      req.body,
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
      req.body?.outTradeNo || req.body?.out_trade_no,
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

app.get('/api/social-activities/:activityId/settlement', async (req, res) => {
  try {
    const result = await socialActivityPay.getSettlementOverview(
      req.params.activityId,
      req.query.phone || req.query.memberPhone,
    );
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '查询结算失败' });
  }
});

app.post('/api/social-activities/:activityId/settlement/apply', async (req, res) => {
  try {
    const result = await socialActivityPay.settleActivityByCreator(
      req.params.activityId,
      req.body?.phone,
    );
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '申请结算失败' });
  }
});

/** 本地模拟支付完成（仅 WECHAT_PAY_MOCK=1） */
app.post('/api/social-activities/:activityId/pay/mock-complete', async (req, res) => {
  if (!wechatPay.isMockMode()) {
    return res.status(403).json({ error: '仅模拟支付模式可用' });
  }
  try {
    const outTradeNo = String(req.body?.outTradeNo || req.body?.out_trade_no || '').trim();
    if (!outTradeNo) return res.status(400).json({ error: '缺少 outTradeNo' });
    const result = await socialActivityPay.handleWechatNotify({
      mock: true,
      out_trade_no: outTradeNo,
      transaction_id: `mock_${Date.now()}`,
    });
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json({ ok: true, ...result });
  } catch (e) {
    res.status(500).json({ error: e.message || '模拟支付失败' });
  }
});

app.post('/api/manage/social-activities/:activityId/registrations/:registrationId/mark-paid', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    const result = await socialActivityPay.markRegistrationPaidByAdmin(
      req.params.activityId,
      req.params.registrationId,
      req.body?.note,
    );
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '标记已付失败' });
  }
});

app.post('/api/manage/social-activities/:activityId/settlement', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    const result = await socialActivityPay.settleActivityByAdmin(req.params.activityId);
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '结算失败' });
  }
});

app.post('/api/social-activities/:activityId/cancel', async (req, res) => {
  const result = await socialActivities.cancelRegistrationByPhone(
    req.params.activityId,
    req.body?.phone,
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
    req.body || {},
  );
  if (result.error) {
    const status = result.notFound ? 404 : 400;
    return res.status(status).json(result);
  }
  if (!result.alreadyCheckedIn) {
    try {
      const phone = req.body?.phone;
      const member = phone ? await db.findMemberByPhone(String(phone).replace(/\D/g, '')) : null;
      result.growth = await coalGrowth.award({
        memberId: member?.memberId || req.body?.memberId,
        phone,
        eventType: 'activity_checkin',
        refId: req.params.activityId,
      });
    } catch (e) {
      console.warn('[coal-growth] activity_checkin:', e.message);
    }
  }
  res.json(result);
});

app.get('/api/manage/social-activities', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  res.json(await socialActivities.listAdminActivities(req.query));
});

app.get('/api/manage/social-activity-hosts', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    res.json(await socialActivityHosts.listHosts(req.query));
  } catch (e) {
    res.status(500).json({ error: e.message || '加载主理人失败' });
  }
});

app.post('/api/manage/social-activity-hosts', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    const result = await socialActivityHosts.addHost(req.body || {});
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '添加主理人失败' });
  }
});

app.put('/api/manage/social-activity-hosts/:id', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    const result = await socialActivityHosts.updateHost(req.params.id, req.body || {});
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '更新主理人失败' });
  }
});

app.delete('/api/manage/social-activity-hosts/:id', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  try {
    const result = await socialActivityHosts.removeHost(req.params.id);
    if (result.error) {
      const status = result.notFound ? 404 : 400;
      return res.status(status).json(result);
    }
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message || '移除主理人失败' });
  }
});

app.get('/api/manage/social-activities/:activityId', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await socialActivities.getAdminActivity(req.params.activityId);
  if (result.error) {
    const status = result.notFound ? 404 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

app.post('/api/manage/social-activities', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await socialActivities.createAdminActivity(req.body);
  if (result.error) return res.status(400).json(result);
  res.status(201).json(result);
});

app.put('/api/manage/social-activities/:activityId', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await socialActivities.updateAdminActivity(req.params.activityId, req.body);
  if (result.error) {
    const status = result.notFound ? 404 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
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

app.get('/api/members/:memberId/assessment', async (req, res) => {
  const result = await assessment.getAssessment(req.params.memberId);
  if (result.error) return res.status(404).json(result);
  res.json(result);
});

app.post('/api/members/:memberId/assessment', async (req, res) => {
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

/** 煤球小屋每日用量（聊天 8 次 / 占卜 1 次） */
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

/** 煤球成长 — 等级与 XP（与煤球乐园统一） */
app.get('/api/coal/growth', async (req, res) => {
  try {
    const memberId = req.query.memberId || req.headers['x-member-id'];
    const phone = req.query.phone || req.headers['x-member-phone'] || req.headers['x-coal-phone'];
    const result = await coalGrowth.getStatus({ memberId, phone });
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

/** 小程序本地发经验后同步等级/经验（只升不降） */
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

/** 同步一轮对话（本地发经验；此处入库 + 同步等级） */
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
        eventType: 'cabin_chat',
        refId: String(saved.assistantMessageId || Date.now()),
      });
    }
    res.json({
      ok: true,
      memberId: saved.memberId,
      assistantMessageId: saved.assistantMessageId,
      growth,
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

/** 煤球 AI 聊天（CloudBase 大模型代理 + 个性化 prompt） */
app.post('/api/chat', async (req, res) => {
  const body = req.body || {};
  const message = body.message;
  const history = body.history;
  const level = body.level;
  const levelTitle = body.levelTitle;
  const memberId =
    body.memberId ||
    req.headers['x-member-id'] ||
    req.headers['x-memberid'] ||
    '';
  const phone =
    body.phone ||
    req.headers['x-member-phone'] ||
    req.headers['x-coal-phone'] ||
    '';
  if (!message) {
    return res.status(400).json({ error: 'Message is required' });
  }
  try {
    // 聊天次数由小程序本地限制；服务端不再拦截 CHAT_DAILY_LIMIT
    const result = await coalAiChat.chat({ message, history, level, levelTitle, memberId, phone });
    if (result.error) {
      return res.status(400).json(result);
    }
    // AI 不可用时的套话：不算成功聊天（chat 内已 skipPersist）
    if (
      result.fallback &&
      /CLOUD_AI_CONFIG|ACTION_FORBIDDEN|CLOUD_AI_EMPTY|EXCEED_TOKEN|QUOTA/i.test(
        String(result.reason || '')
      )
    ) {
      return res.status(503).json({
        error: result.reason || 'CLOUD_AI_UNAVAILABLE',
        reason: result.reason,
        fallback: true,
        text: '',
        message: '煤球脑瓜暂时连不上，请稍后再试',
      });
    }
    let growth = null;
    try {
      growth = await coalGrowth.award({
        memberId,
        phone,
        eventType: 'cabin_chat',
        refId: `chat-${Date.now()}`,
      });
    } catch (growthErr) {
      console.warn('[api/chat] growth award failed:', growthErr.message || growthErr);
    }
    res.json({
      text: result.text,
      fallback: result.fallback,
      reason: result.reason,
      personalized: result.personalized,
      growth,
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

/** 煤球标签提取进度（小程序/后台可查） */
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
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

app.get('/api/members/:memberId/assessment-matches', async (req, res) => {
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
  const token = req.query.token || '';
  if (token && member.token !== token) {
    return res.status(403).json({ error: '二维码无效或已失效' });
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
  const result = await members.deleteMember(req.params.memberId);
  if (result.error) return res.status(404).json(result);
  res.json(result);
});

app.get('/api/members/:memberId/photos', async (req, res) => {
  try {
    const member = await members.findMember(req.params.memberId);
    if (!member) return res.status(404).json({ error: '会员不存在' });
    const photos = await memberPhotos.listPhotos(req.params.memberId, req);
    res.json({ memberId: req.params.memberId, count: photos.length, photos });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/members/photos/verify', (req, res, next) => {
  memberPhotos.verifyUploadMiddleware()(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ ok: false, error: '单张照片请控制在 5MB 以内' });
    }
    return res.status(400).json({ ok: false, error: err.message || '照片读取失败，请换一张再试' });
  });
}, async (req, res) => {
  try {
    const result = await memberPhotos.verifyPhotoUpload(req.file);
    if (result.error) {
      return res.status(400).json({ ok: false, error: result.error });
    }
    if (!result.ok) {
      return res.status(400).json({
        ok: false,
        score: result.score,
        reason: result.reason || '这张照片还不太像真人生活照，请换一张更清晰的本人照片',
        provider: result.provider || '',
      });
    }
    res.json({
      ok: true,
      score: result.score,
      reason: result.reason || '照片通过真人生活照校验',
      provider: result.provider || '',
    });
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message || '真人生活照检测失败' });
  }
});

app.post('/api/members/:memberId/photos', (req, res, next) => {
  memberPhotos.uploadMiddleware()(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: '单张照片请控制在 5MB 以内' });
    }
    if (err.code === 'LIMIT_FILE_COUNT') {
      return res.status(400).json({ error: '一次选择的照片太多啦，最多上传 6 张' });
    }
    return res.status(400).json({ error: err.message || '照片上传失败，请换一张清晰的本人照片再试' });
  });
}, async (req, res) => {
  try {
    const pin = req.headers['x-admin-pin'];
    const token = String(
      req.body?.token || req.query.token || req.headers['x-member-token'] || ''
    ).trim();
    const phone = String(
      req.body?.phone ||
        req.query.phone ||
        req.headers['x-member-phone'] ||
        req.headers['x-coal-phone'] ||
        ''
    ).replace(/\D/g, '');
    const member = await members.findMember(req.params.memberId);
    if (!member) return res.status(404).json({ error: '会员不存在' });

    const isAdmin = pin && (await members.checkAdminPin(pin));
    const isOwner = token && member.token === token;
    const memberPhone = String(member.profile?.phone || '').replace(/\D/g, '');
    const isPhoneOwner = /^1\d{10}$/.test(phone) && phone === memberPhone;
    const jwtMember = req.auth?.member;
    const isJwtOwner = !!(jwtMember && jwtMember.memberId === member.memberId);
    if (!isAdmin && !isOwner && !isPhoneOwner && !isJwtOwner) {
      return res.status(401).json({ error: '无权上传照片' });
    }

    if (!req.files?.length) {
      return res.status(400).json({ error: '未收到照片文件，请重新选择后再试' });
    }

    const result = await memberPhotos.addPhotos(req.params.memberId, req.files, {
      isAdmin,
      strictVerify: false,
    });
    if (result.error) {
      const status = result.error === '会员不存在' ? 404 : 400;
      return res.status(status).json(result);
    }
    const photos = await memberPhotos.listPhotos(req.params.memberId, req);
    res.json({ ok: true, count: photos.length, photos });
  } catch (e) {
    if (e.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: '单张照片不能超过 5MB' });
    }
    res.status(500).json({ error: e.message || '上传失败' });
  }
});

app.patch('/api/members/:memberId/photos/:photoId', async (req, res) => {
  try {
    const pin = req.headers['x-admin-pin'];
    if (!(pin && (await members.checkAdminPin(pin)))) {
      return res.status(401).json({ error: '需要管理员权限' });
    }
    const { appearanceType, faceVerified, verifyScore, verifyNote } = req.body || {};
    const result = await memberPhotos.updatePhotoMeta(req.params.memberId, req.params.photoId, {
      appearanceType,
      faceVerified,
      verifyScore,
      verifyNote,
    });
    if (result.error) return res.status(400).json(result);
    const photos = await memberPhotos.listPhotos(req.params.memberId, req);
    res.json({ ok: true, photo: memberPhotos.mapPhotoRow(result.photo, req), photos });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/face-verify/status', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const photoVerify = require('./photo-verify');
  const cfg = photoVerify.getConfig();
  res.json({
    configured: photoVerify.isConfigured(),
    provider: cfg.provider,
    minScore: cfg.minScore,
    timeoutMs: cfg.timeoutMs,
    fallback: 'local',
    note: photoVerify.isConfigured()
      ? '已配置云端 API；调用失败时自动回退本地校验'
      : '未配置云端 API，使用本地启发式校验；颜值类型由后台照片标注',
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
    const token = String(
      req.query.token || req.body?.token || req.headers['x-member-token'] || ''
    ).trim();
    const phone = String(
      req.query.phone ||
        req.body?.phone ||
        req.headers['x-member-phone'] ||
        req.headers['x-coal-phone'] ||
        ''
    ).replace(/\D/g, '');
    const member = await members.findMember(req.params.memberId);
    if (!member) return res.status(404).json({ error: '会员不存在' });

    const isAdmin = pin && (await members.checkAdminPin(pin));
    const isOwner = token && member.token === token;
    const memberPhone = String(member.profile?.phone || '').replace(/\D/g, '');
    const isPhoneOwner = /^1\d{10}$/.test(phone) && phone === memberPhone;
    const jwtMember = req.auth?.member;
    const isJwtOwner = !!(jwtMember && jwtMember.memberId === member.memberId);
    if (!isAdmin && !isOwner && !isPhoneOwner && !isJwtOwner) {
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
      res
    );
    if (result.error) return res.status(result.status || 404).json({ error: result.error });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/manage/stats', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  res.json(await manage.getStats());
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
    }));
  } catch (e) {
    res.status(500).json({ error: e.message || '加载提醒失败' });
  }
});

app.get('/api/manage/member-system', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const memberSystem = require('./member-system');
  res.json(memberSystem.getOptionsPayload());
});

app.get('/api/manage/members/recent', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const since = req.query.since || null;
  const limit = parseInt(req.query.limit, 10) || 20;
  res.json({ members: await manage.listRecentMembers(since, limit) });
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

app.post('/api/manage/members/export', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await manage.exportMembers(req.body || {});
  if (result.error) return res.status(400).json(result);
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
  const result = await manage.importMembers(payload);
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

app.post('/api/manage/members/quick', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await manage.quickRegister(req.body || {});
  if (result.error) {
    const status = result.member ? 409 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

app.patch('/api/members/:memberId', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await manage.updateMember(req.params.memberId, req.body || {});
  if (result.error) return res.status(404).json(result);
  res.json(result);
});

app.patch('/api/manage/members/:memberId/profile-review', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await manage.reviewMemberProfile(req.params.memberId, req.body || {});
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

app.get('/api/manage/matches/:memberId', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const limit = parseInt(req.query.limit, 10) || 8;
  const result = await manage.suggestMatches(req.params.memberId, limit);
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

app.get('/api/manage/match-pair', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const result = await manage.matchPair(req.query.memberA, req.query.memberB);
  if (result.error) return res.status(400).json(result);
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
  res.json({ dates: await manage.listUpcomingDates(minutes) });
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

async function start() {
  process.on('unhandledRejection', (reason) => {
    console.error('[backend] unhandledRejection:', reason);
  });
  process.on('uncaughtException', (err) => {
    console.error('[backend] uncaughtException:', err);
  });

  await db.waitForDb();
  await db.initSchema();
  memberPhotos.ensureUploadsRoot();
  await migrate.importFromJson();
  await migrate.migrateMemberVerificationProfile();

  if (process.env.HEARTPICK_MOUNTED === '1') {
    tuesdayMatchJobs.startTuesdayMatchJobs();
    return;
  }

  const photoVerify = require('./photo-verify');
  const fvCfg = photoVerify.getConfig();

  app.listen(PORT, '0.0.0.0', () => {
    tuesdayMatchJobs.startTuesdayMatchJobs();
    const sample = 'E20250602-01';
    const wxMini = wechatOAuth.getMiniConfigStatus();
    console.log('');
    console.log('  💗 嘿！煤球 API 已启动');
    if (wxMini.ready) {
      console.log(`  微信小程序: 已配置 AppID ${wxMini.appId}`);
    } else if (wxMini.hasAppId) {
      console.log('  微信小程序: ⚠ 已填 AppID，但缺少 WECHAT_APP_SECRET（真机登录不可用）');
    } else {
      console.log('  微信小程序: ⚠ 未配置 WECHAT_APP_ID / WECHAT_APP_SECRET');
    }
    if (photoVerify.useCloudApi() && photoVerify.isConfigured()) {
      console.log(`  真人校验:   云端 API (${fvCfg.provider}, 最低分 ${fvCfg.minScore})`);
    } else if (photoVerify.useCloudApi() && photoVerify.isRequireApi()) {
      console.log('  真人校验:   ⚠ 已启用云端 API 但未配置密钥');
    } else {
      console.log('  真人校验:   本地启发式（会员登记生活照）');
    }
    console.log(`  对外地址:   ${PUBLIC_BASE_URL}`);
    console.log(`  会员登记:   ${PUBLIC_BASE_URL}/member-register.html`);
    console.log(`  煤球资料:   ${PUBLIC_BASE_URL}/coal-profile.html`);
    console.log(`  客户后台:   ${PUBLIC_BASE_URL}/admin-shell.html#coal-profile-admin`);
    console.log(`  煤球派对:   ${PUBLIC_BASE_URL}/tuesday-match.html`);
    console.log(`  匹配后台:   ${PUBLIC_BASE_URL}/tuesday-match-admin.html`);
    console.log(`  社交活动:   ${PUBLIC_BASE_URL}/social-activities.html`);
    console.log(`  活动管理:   ${PUBLIC_BASE_URL}/admin-shell.html#social-activity-admin`);
    console.log(`  管理平台:   ${PUBLIC_BASE_URL}/member-manage.html`);
    console.log(`  主理人互选: ${PUBLIC_BASE_URL}/index.html?event=${sample}`);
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
