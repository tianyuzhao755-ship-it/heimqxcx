/**
 * 煤球派对 · 手动测试命令行工具
 *
 * 用途：不打开小程序也能在终端里把期次时间切到指定阶段、跑匹配、备份/还原排期。
 * 和小程序里的「测试面板」共用同一套后台管理接口，互不冲突。
 *
 * 用法：
 *   node scripts/friday-match-devkit.mjs list
 *   node scripts/friday-match-devkit.mjs backup   --week 2026-12-11
 *   node scripts/friday-match-devkit.mjs phase    --week 2026-12-11 --phase results
 *   node scripts/friday-match-devkit.mjs restore  --week 2026-12-11
 *   node scripts/friday-match-devkit.mjs run-match --week 2026-12-11
 *   node scripts/friday-match-devkit.mjs enroll   --week 2026-12-11 --phone 13900000692
 *   node scripts/friday-match-devkit.mjs cancel   --week 2026-12-11 --phone 13900000692
 *   node scripts/friday-match-devkit.mjs status   --phone 13900000692
 *
 * 环境变量：
 *   FRIDAY_API_BASE   API 根（默认 http://127.0.0.1:8080）
 *   ADMIN_PIN         后台管理 PIN（默认读仓库根 .env）
 *
 * ⚠️ 安全边界：
 *   - 只允许指向本地地址（127.0.0.1 / localhost / 192.168.*），
 *     指向 heimq.cn 等线上地址会直接拒绝执行。
 *   - 切换时间前自动备份到 .tmp/friday-match-devkit-backups/，restore 即可还原。
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const LOCAL_API_MARKERS = ["127.0.0.1", "localhost", "192.168."];
const PHASES = ["enroll", "compute", "results", "meeting"];
const HOUR = 3600 * 1000;
const SPAN = 1; // 每段 1 小时
const PAD = 0.5; // 目标段前后各留 30 分钟
const MEETING_TAIL_HOURS = 12; // 见面段尾巴，避免该期被后台锁死

/* ------------------------------------------------------------------ */
/* 参数解析                                                             */
/* ------------------------------------------------------------------ */

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        out[key] = next;
        i += 1;
      } else {
        out[key] = true;
      }
    } else {
      out._.push(a);
    }
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const command = args._[0] || "help";

/* ------------------------------------------------------------------ */
/* 配置                                                                 */
/* ------------------------------------------------------------------ */

function loadEnvFile() {
  const p = path.join(ROOT, ".env");
  if (!fs.existsSync(p)) return {};
  const out = {};
  for (const line of fs.readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/.exec(line);
    if (!m) continue;
    let v = m[2].trim();
    if (/^["'].*["']$/.test(v)) v = v.slice(1, -1);
    out[m[1]] = v;
  }
  return out;
}

const envFile = loadEnvFile();
const API_BASE = String(
  process.env.FRIDAY_API_BASE || envFile.FRIDAY_API_BASE || "http://127.0.0.1:8080"
).replace(/\/+$/, "");
const ADMIN_PIN = String(process.env.ADMIN_PIN || envFile.ADMIN_PIN || "").trim();

if (!LOCAL_API_MARKERS.some((m) => API_BASE.includes(m))) {
  console.error(`✗ 拒绝执行：API 地址 ${API_BASE} 不是本地地址。`);
  console.error("  本工具只允许作用于本地后端，避免误改线上排期。");
  process.exit(1);
}
if (!ADMIN_PIN) {
  console.error("✗ 缺少 ADMIN_PIN（可用环境变量传入，或在仓库根 .env 里配置）。");
  process.exit(1);
}

const BACKUP_DIR = path.join(ROOT, ".tmp", "friday-match-devkit-backups");
const DEFAULT_WEEK = "2026-12-11";

/* ------------------------------------------------------------------ */
/* HTTP                                                                 */
/* ------------------------------------------------------------------ */

async function request(method, urlPath, body) {
  const res = await fetch(`${API_BASE}${urlPath}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      "X-Admin-Pin": ADMIN_PIN
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = { raw: text };
  }
  if (!res.ok) {
    const msg = (json && (json.error || json.message)) || `HTTP ${res.status}`;
    throw new Error(msg);
  }
  return json;
}

/* ------------------------------------------------------------------ */
/* 时间窗生成（与小程序 friday-match-devkit.js 保持一致）                  */
/* ------------------------------------------------------------------ */

/** Date → 北京时间 'YYYY-MM-DD HH:mm' */
function beijingStamp(date) {
  const bj = new Date(date.getTime() + 8 * HOUR);
  const p = (n) => String(n).padStart(2, "0");
  return (
    bj.getUTCFullYear() +
    "-" +
    p(bj.getUTCMonth() + 1) +
    "-" +
    p(bj.getUTCDate()) +
    " " +
    p(bj.getUTCHours()) +
    ":" +
    p(bj.getUTCMinutes())
  );
}

/**
 * 为指定阶段生成一组「现在正好落在该阶段」的时间窗。
 *
 * ── 关键约束 ──
 * 1. 现在必须落在目标阶段，且不能同时落在其它阶段。
 * 2. 期次标识（weekKey = 该期见面日）必须落在「报名开始日 ~ 见面结束日」之间，
 *    否则后台 normalizeDateToPeriod() 会把 weekKey 归一到别的期次。
 *    → 见面段始终保留在期次原本的见面日，只挪「报名 / 匹配 / 确认」三段。
 *
 * @param {string} phase enroll|compute|results|meeting
 * @param {Date} [now]
 * @param {object} [options] { meetingEnd } 期次原本的见面结束时间
 */
function buildPhaseWindows(phase, now = new Date(), options = {}) {
  const order = ["enroll", "compute", "results", "meeting"];
  const rawIdx = order.indexOf(phase);
  const idx = rawIdx >= 0 ? rawIdx : 0;
  const nowMs = now.getTime();

  // 见面段终点：优先用期次原本的见面结束时间（保证 weekKey 归一正确）
  let meetingEndMs = parseChinaMs(options.meetingEnd);
  if (!Number.isFinite(meetingEndMs) || meetingEndMs <= nowMs) {
    meetingEndMs = nowMs + MEETING_TAIL_HOURS * HOUR;
  }

  const target = {
    start: new Date(nowMs - PAD * HOUR),
    end: new Date(nowMs + PAD * HOUR)
  };
  const before = order.slice(0, idx);
  const after = order.slice(idx + 1);

  const out = {};
  before.forEach((k, i) => {
    const s = new Date(target.start.getTime() - (before.length - i) * SPAN * HOUR);
    out[k] = { start: s, end: new Date(s.getTime() + SPAN * HOUR) };
  });
  out[order[idx]] = target;
  after.forEach((k, i) => {
    const s = new Date(target.end.getTime() + i * SPAN * HOUR);
    out[k] = { start: s, end: new Date(s.getTime() + SPAN * HOUR) };
  });

  // 见面段（最后一段）：起点 = 上一段结束，终点 = 期次原本的见面结束
  const meet = out.meeting;
  meet.start = new Date(Math.max(out.results.end.getTime(), meet.start.getTime()));
  meet.end = new Date(meetingEndMs);
  if (meet.end.getTime() <= meet.start.getTime()) {
    meet.end = new Date(meet.start.getTime() + HOUR);
  }

  return {
    enrollStart: beijingStamp(out.enroll.start),
    enrollEnd: beijingStamp(out.enroll.end),
    matchStart: beijingStamp(out.compute.start),
    matchEnd: beijingStamp(out.compute.end),
    confirmStart: beijingStamp(out.results.start),
    confirmEnd: beijingStamp(out.results.end),
    meetingStart: beijingStamp(out.meeting.start),
    meetingEnd: beijingStamp(out.meeting.end)
  };
}

/* ------------------------------------------------------------------ */
/* 期次读写                                                             */
/* ------------------------------------------------------------------ */

/** 'YYYY-MM-DD HH:mm'（北京时间）→ 毫秒 */
function parseChinaMs(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/.exec(
    String(s || "").trim()
  );
  if (!m) return NaN;
  return (
    Date.UTC(
      Number(m[1]),
      Number(m[2]) - 1,
      Number(m[3]),
      Number(m[4]),
      Number(m[5]),
      Number(m[6] || 0)
    ) - 8 * HOUR
  );
}

/** 一期的总时间跨度 [报名开始, 见面结束) */
function periodRange(p) {
  return { start: parseChinaMs(p.enrollStart), end: parseChinaMs(p.meetingEnd) };
}

/**
 * 当前时刻落在哪一期（与后台 resolveActivePeriodKey 口径一致）。
 */
function pickActivePeriod(periods, now = new Date()) {
  const t = now.getTime();
  const hit = periods.find((p) => {
    const r = periodRange(p);
    return Number.isFinite(r.start) && Number.isFinite(r.end) && t >= r.start && t < r.end;
  });
  return hit || null;
}

/**
 * 本地预检：新时间窗会不会和别的期次重叠。
 * 后台会拒绝重叠的期次，这里提前给出可读的错误信息。
 * @returns {object|null} 冲突的期次
 */
function findOverlap(periods, targetWeekKey, windows) {
  const mine = {
    start: parseChinaMs(windows.enrollStart),
    end: parseChinaMs(windows.meetingEnd)
  };
  for (const p of periods) {
    if (p.weekKey === targetWeekKey) continue;
    if (!p.valid) continue;
    const r = periodRange(p);
    if (!Number.isFinite(r.start) || !Number.isFinite(r.end)) continue;
    if (mine.start < r.end && r.start < mine.end) return p;
  }
  return null;
}

async function listPeriods() {
  const r = await request("GET", "/api/manage/tuesday-match/periods");
  return {
    mode: r.mode,
    autoMatchEnabled: r.autoMatchEnabled,
    periods: r.periods || []
  };
}

function pickPeriod(periods, weekKey) {
  const hit = periods.find((p) => p.weekKey === weekKey);
  if (!hit) throw new Error(`找不到期次 ${weekKey}`);
  return hit;
}

function toPayload(p) {
  return {
    periodId: p.periodId,
    weekKey: p.weekKey,
    title: p.title,
    enrollStart: p.enrollStart,
    enrollEnd: p.enrollEnd,
    matchStart: p.matchStart,
    matchEnd: p.matchEnd,
    confirmStart: p.confirmStart,
    confirmEnd: p.confirmEnd,
    meetingStart: p.meetingStart,
    meetingEnd: p.meetingEnd,
    source: p.source,
    status: p.status,
    sortOrder: p.sortOrder,
    note: p.note,
    config: p.config
  };
}

function backupPath(weekKey) {
  return path.join(BACKUP_DIR, `${weekKey}.json`);
}

function writeBackup(weekKey, payload) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  fs.writeFileSync(backupPath(weekKey), JSON.stringify(payload, null, 2), "utf8");
}

/**
 * 写备份，但**不覆盖**已有的原始备份。
 *
 * 为什么：phase 命令每次都会先备份。如果每次都覆盖，
 * 连续切好几次阶段后，备份里存的就是「上一次切出来的测试时间」，
 * restore 只会把测试时间还原成测试时间，真正的原始排期就丢了。
 *
 * 规则：
 *   - 备份不存在 → 写入（这是原始排期）
 *   - 备份已存在 → 另存为 `<weekKey>.test-<ts>.json`（保留中间态，便于回溯）
 */
function writeBackupPreserveOriginal(weekKey, payload) {
  const p = backupPath(weekKey);
  if (!fs.existsSync(p)) {
    writeBackup(weekKey, payload);
    return { path: p, preserved: false };
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const alt = path.join(BACKUP_DIR, `${weekKey}.test-${stamp}.json`);
  fs.writeFileSync(alt, JSON.stringify(payload, null, 2), "utf8");
  return { path: alt, preserved: true };
}

function readBackup(weekKey) {
  const p = backupPath(weekKey);
  if (!fs.existsSync(p)) throw new Error(`没有找到 ${weekKey} 的备份（先执行 backup）`);
  return JSON.parse(fs.readFileSync(p, "utf8"));
}

async function savePeriod(payload) {
  const r = await request("POST", "/api/manage/tuesday-match/periods", payload);
  if (r && r.error) throw new Error(r.error);
  return r;
}

/* ------------------------------------------------------------------ */
/* 命令                                                                 */
/* ------------------------------------------------------------------ */

async function cmdList() {
  const { mode, autoMatchEnabled, periods } = await listPeriods();
  console.log(`API: ${API_BASE}`);
  console.log(`mode=${mode} autoMatchEnabled=${autoMatchEnabled}`);
  for (const p of periods) {
    console.log(
      `${p.weekKey} | ${p.title || ""} | status=${p.status} source=${p.source} valid=${p.valid}`
    );
    console.log(
      `   报名 ${p.enrollStart} ~ ${p.enrollEnd}\n` +
        `   匹配 ${p.matchStart} ~ ${p.matchEnd}\n` +
        `   确认 ${p.confirmStart || "-"} ~ ${p.confirmEnd || "-"}\n` +
        `   见面 ${p.meetingStart} ~ ${p.meetingEnd}`
    );
  }
}

async function cmdBackup() {
  const { periods } = await listPeriods();
  let weekKey = String(args.week || "");
  if (!weekKey) {
    const active = pickActivePeriod(periods);
    weekKey = active ? active.weekKey : DEFAULT_WEEK;
  }
  const payload = toPayload(pickPeriod(periods, weekKey));
  const info = writeBackupPreserveOriginal(weekKey, payload);
  console.log(`✓ 已备份 ${weekKey} → ${info.path}`);
}

async function cmdPhase() {
  const phase = String(args.phase || "");
  if (!PHASES.includes(phase)) {
    throw new Error(`--phase 必须是 ${PHASES.join(" / ")}`);
  }
  const { periods } = await listPeriods();

  // 未指定 --week 时，自动选「当前时刻落在哪一期就改哪一期」
  let weekKey = String(args.week || "");
  if (!weekKey) {
    const active = pickActivePeriod(periods);
    if (!active) {
      throw new Error(
        "当前时刻不落在任何期次内，请用 --week <weekKey> 显式指定"
      );
    }
    weekKey = active.weekKey;
    console.log(`→ 自动选中当前期次 ${weekKey}`);
  }

  const current = pickPeriod(periods, weekKey);
  const backup = toPayload(current);
  const backupInfo = writeBackupPreserveOriginal(weekKey, backup);

  // 见面段锚定在期次原本的见面日（保证后台 weekKey 归一回本期）
  const windows = buildPhaseWindows(phase, new Date(), {
    meetingEnd: current.meetingEnd
  });

  // 提前检查与其它期次的时间重叠（后台也会校验，这里给出更清楚的提示）
  const clash = findOverlap(periods, weekKey, windows);
  if (clash) {
    throw new Error(
      `新时间窗与「${clash.title || clash.weekKey}」（${clash.weekKey}）重叠。\n` +
        `  后台不允许期次时间重叠，请先缩短/关闭那一期，或改用 --week 指定其它期次。`
    );
  }

  await savePeriod(
    Object.assign({}, backup, windows, {
      note: `[devkit] ${phase} @ ${new Date().toISOString()}`
    })
  );
  console.log(`✓ ${weekKey} 已切到「${phase}」`);
  console.log(`   报名 ${windows.enrollStart} ~ ${windows.enrollEnd}`);
  console.log(`   匹配 ${windows.matchStart} ~ ${windows.matchEnd}`);
  console.log(`   确认 ${windows.confirmStart} ~ ${windows.confirmEnd}`);
  console.log(`   见面 ${windows.meetingStart} ~ ${windows.meetingEnd}`);
  console.log(
    backupInfo.preserved
      ? `   原始备份仍在 ${backupPath(weekKey)}；本次中间态另存 ${backupInfo.path}`
      : `   备份在 ${backupInfo.path}（测完执行 restore 还原）`
  );
}

async function cmdRestore() {
  const weekKey = String(args.week || DEFAULT_WEEK);
  const backup = readBackup(weekKey);
  await savePeriod(backup);
  fs.rmSync(backupPath(weekKey), { force: true });
  console.log(`✓ ${weekKey} 排期已还原`);
}

async function cmdRunMatch() {
  const weekKey = String(args.week || DEFAULT_WEEK);
  const r = await request("POST", "/api/manage/tuesday-match/run", { weekKey });
  console.log(`✓ 匹配已执行：${JSON.stringify(r)}`);
}

async function resolveMemberIds(phones) {
  const ids = [];
  for (const phone of phones) {
    const r = await request("POST", "/api/members/lookup-by-phone", {
      phone: String(phone).replace(/\D/g, "")
    });
    if (!r || !r.memberId) throw new Error(`查不到会员 ${phone}`);
    ids.push(r.memberId);
  }
  return ids;
}

async function cmdEnroll() {
  const weekKey = String(args.week || DEFAULT_WEEK);
  const phones = [].concat(args.phone || []);
  const memberIds = await resolveMemberIds(phones);
  const r = await request("POST", "/api/manage/tuesday-match/enroll", {
    weekKey,
    memberIds
  });
  console.log(`✓ 已代报名：${JSON.stringify(r)}`);
}

async function cmdCancel() {
  const weekKey = String(args.week || DEFAULT_WEEK);
  const phones = [].concat(args.phone || []);
  const memberIds = await resolveMemberIds(phones);
  const r = await request("POST", "/api/manage/tuesday-match/cancel", {
    weekKey,
    memberIds
  });
  console.log(`✓ 已取消报名：${JSON.stringify(r)}`);
}

async function cmdStatus() {
  const phone = String(args.phone || "");
  if (!phone) throw new Error("需要 --phone");
  const r = await request(
    "GET",
    `/api/tuesday-match/result?phone=${encodeURIComponent(phone.replace(/\D/g, ""))}`
  );
  console.log(JSON.stringify(r, null, 2));
}

function printHelp() {
  console.log(`煤球派对 · 手动测试工具（本地 API：${API_BASE}）

命令：
  list                                    列出全部期次与四段时间
  backup   --week <weekKey>               备份某期排期
  phase    --week <weekKey> --phase <p>   切到报名/匹配/结果/见面（自动先备份）
  restore  --week <weekKey>               还原排期
  run-match --week <weekKey>              立即跑一次匹配
  enroll   --week <weekKey> --phone <p>   后台代报名（--phone 可重复）
  cancel   --week <weekKey> --phone <p>   后台取消报名（--phone 可重复）
  status   --phone <p>                   查看某手机号本期状态

阶段取值：${PHASES.join(" / ")}`);
}

/* ------------------------------------------------------------------ */

const COMMANDS = {
  list: cmdList,
  backup: cmdBackup,
  phase: cmdPhase,
  restore: cmdRestore,
  "run-match": cmdRunMatch,
  enroll: cmdEnroll,
  cancel: cmdCancel,
  status: cmdStatus
};

(async () => {
  const fn = COMMANDS[command];
  if (!fn) {
    printHelp();
    process.exit(command === "help" ? 0 : 1);
  }
  try {
    await fn();
  } catch (e) {
    console.error(`✗ ${e.message}`);
    process.exit(1);
  }
})();
