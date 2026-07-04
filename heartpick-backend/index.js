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
const dateDropMatch = require('./date-drop-match');
const tuesdayMatchJobs = require('./tuesday-match-jobs');
const coalAppUsers = require('./coal-app-users');
const socialActivities = require('./social-activities');
const socialActivityHost = require('./social-activity-host');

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
const PORT = process.env.PORT || 3457;
const PUBLIC_BASE_URL = (process.env.PUBLIC_BASE_URL || `http://localhost:${process.env.FRONTEND_PORT || 8080}`).replace(/\/$/, '');

app.use(cors());
app.use(express.json({ limit: '5mb' }));

const importUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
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

app.get('/api/config', (req, res) => {
  const photoVerify = require('./photo-verify');
  const fvCfg = photoVerify.getConfig();
  res.json({
    publicBaseUrl: getPublicBaseUrl(req),
    registerUrl: buildRegisterUrl(req),
    wechatJssdk: wechatJssdk.isConfigured(),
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
  if (submission.vibeTags.length < 3) {
    return res.status(400).json({ error: '请至少选择 3 个 vibe 标签' });
  }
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
  });
});

app.put('/api/members/config', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  const { membershipDays, defaultTier, adminPin, registrationEnabled } = req.body || {};
  const config = await members.writeMemberConfig({
    membershipDays,
    defaultTier,
    adminPin,
    registrationEnabled,
  });
  res.json({
    ok: true,
    config: {
      membershipDays: config.membershipDays,
      defaultTier: config.defaultTier,
      registrationEnabled: config.registrationEnabled !== false,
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
    const result = await members.registerMember(body);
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
  const result = await dateDropMatch.enrollByPhone(req.body?.phone, {
    autoEnroll: req.body?.autoEnroll,
    weeklyMood: req.body?.weeklyMood,
  });
  if (result.error) {
    const status = result.notFound ? 404 : 400;
    return res.status(status).json(result);
  }
  res.json(result);
});

app.post('/api/tuesday-match/preferences', async (req, res) => {
  const result = await dateDropMatch.setAutoEnrollByPhone(req.body?.phone, req.body?.autoEnroll);
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

app.post('/api/tuesday-match/cancel-enrollment', async (req, res) => {
  const result = await dateDropMatch.cancelEnrollmentByPhone(req.body?.phone);
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

app.get('/api/tuesday-match/result', async (req, res) => {
  const result = await dateDropMatch.getResultByPhone(req.query.phone);
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

app.post('/api/tuesday-match/consent', async (req, res) => {
  const result = await dateDropMatch.submitMatchConsent(req.body?.phone, req.body);
  if (result.error) return res.status(400).json(result);
  res.json(result);
});

app.post('/api/tuesday-match/feedback', async (req, res) => {
  const result = await dateDropMatch.submitMatchFeedback(req.body?.phone, req.body);
  if (result.error) return res.status(400).json(result);
  res.json(result);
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

app.get('/api/social-activities', async (req, res) => {
  res.json(await socialActivities.listPublicActivities(req.query));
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
  const result = await socialActivities.getPublicActivity(req.params.activityId, req.query.phone);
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
  res.status(201).json(result);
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
  res.json(result);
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

app.get('/api/manage/social-activities', async (req, res) => {
  if (!(await requireAdminPin(req, res))) return;
  res.json(await socialActivities.listAdminActivities(req.query));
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
    const token = req.body?.token || req.query.token;
    const phone = String(req.body?.phone || req.query.phone || '').replace(/\D/g, '');
    const member = await members.findMember(req.params.memberId);
    if (!member) return res.status(404).json({ error: '会员不存在' });

    const isAdmin = pin && (await members.checkAdminPin(pin));
    const isOwner = token && member.token === token;
    const memberPhone = String(member.profile?.phone || '').replace(/\D/g, '');
    const isPhoneOwner = /^1\d{10}$/.test(phone) && phone === memberPhone;
    if (!isAdmin && !isOwner && !isPhoneOwner) {
      return res.status(401).json({ error: '无权上传照片' });
    }

    const result = await memberPhotos.addPhotos(req.params.memberId, req.files, {
      isAdmin,
      strictVerify: true,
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
    const token = req.query.token || req.body?.token;
    const member = await members.findMember(req.params.memberId);
    if (!member) return res.status(404).json({ error: '会员不存在' });

    const isAdmin = pin && (await members.checkAdminPin(pin));
    const isOwner = token && member.token === token;
    if (!isAdmin && !isOwner) {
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
    console.log('');
    console.log('  💗 嘿！煤球 API 已启动');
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
    console.log(`  周二匹配:   ${PUBLIC_BASE_URL}/tuesday-match.html`);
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
