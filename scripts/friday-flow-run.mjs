/**
 * 煤球派对 · 完整流程联调脚本（报名 → 匹配 → 确认 → 见面 → 反馈）
 *
 * 用途：不用打开小程序，也能把两个测试号的后端状态一路推到「可以提交派对反馈」。
 * 小程序侧只剩「点确认 / 点到场 / 填反馈」这些真人操作。
 *
 * 用法：
 *   node scripts/friday-flow-run.mjs --phase prepare    # 解封 + 双双报名 + 跑匹配 + 切到「结果公布」
 *   node scripts/friday-flow-run.mjs --phase consent    # 代双方点「确认留座」
 *   node scripts/friday-flow-run.mjs --phase arrival    # 代双方点「确认到场」
 *   node scripts/friday-flow-run.mjs --phase status     # 只看两个号当前处于流程哪一步
 *
 * 环境变量：
 *   FRIDAY_API_BASE   API 根（默认 http://127.0.0.1:8080）
 *   ADMIN_PIN         后台管理 PIN（默认读仓库根 .env）
 *   FRIDAY_PHONE_A    账号 A（默认 13900000692）
 *   FRIDAY_PHONE_B    账号 B（默认 18636832486）
 */

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

const LOCAL_API_MARKERS = ["127.0.0.1", "localhost", "192.168."];
const DEFAULT_WEEK = "2026-12-11";

/* ------------------------------------------------------------------ */
/* 配置                                                                */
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
const PHONE_A = String(process.env.FRIDAY_PHONE_A || "13900000692").replace(/\D/g, "");
const PHONE_B = String(process.env.FRIDAY_PHONE_B || "18636832486").replace(/\D/g, "");

if (!LOCAL_API_MARKERS.some((m) => API_BASE.includes(m))) {
  console.error(`✗ 拒绝执行：API 地址 ${API_BASE} 不是本地地址。`);
  process.exit(1);
}
if (!ADMIN_PIN) {
  console.error("✗ 缺少 ADMIN_PIN");
  process.exit(1);
}

/* ------------------------------------------------------------------ */
/* HTTP                                                                */
/* ------------------------------------------------------------------ */

async function request(method, urlPath, body, { admin = false } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (admin) headers["X-Admin-Pin"] = ADMIN_PIN;
  const res = await fetch(`${API_BASE}${urlPath}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch (e) {
    json = { raw: text };
  }
  return { status: res.status, ok: res.status >= 200 && res.status < 300, json };
}

const get = (p, o) => request("GET", p, null, o);
const post = (p, b, o) => request("POST", p, b, o);

/* ------------------------------------------------------------------ */
/* 工具                                                                */
/* ------------------------------------------------------------------ */

function step(title) {
  console.log(`\n── ${title} ──`);
}

function ok(cond, msg) {
  console.log(`  ${cond ? "✓" : "✗"} ${msg}`);
  return !!cond;
}

/** 从后台 result 响应里读出这个号当前处于流程哪一步 */
function readStep(res) {
  const d = (res && res.json) || {};
  const fb = d.feedback || {};
  const reveal = d.reveal || {};
  let step = "unknown";
  if (d.status === "blocked" || d.status === "admin_banned") step = "blocked";
  else if (fb.dateFeedbackSubmitted) step = "done";
  else if (!fb.consentSubmitted) step = reveal.mutualAccept ? "pairing" : "consent";
  else if (fb.decision === "reject") step = "rejected";
  else if (reveal.waitingPartner) step = "waiting_partner";
  else if (reveal.mutualAccept && !fb.arrivalStatus) step = "pairing";
  else if (reveal.mutualAccept && !reveal.mutualArrival) step = "waiting_arrival";
  else if (reveal.mutualAccept) {
    const ms = reveal.meetingStartedAt ? new Date(reveal.meetingStartedAt).getTime() : 0;
    const elapsed = ms > 0 && Date.now() - ms >= 10 * 1000;
    step = elapsed ? "date" : "meeting";
  }
  return {
    step,
    status: d.status || "",
    enrolled: !!d.enrolled,
    matched: !!(d.match || d.reveal),
    canSubmitDateFeedback: d.canSubmitDateFeedback === true,
    arrivalStatus: fb.arrivalStatus || "",
    meetingStartedAt: reveal.meetingStartedAt || "",
    mutualAccept: !!reveal.mutualAccept,
    mutualArrival: !!reveal.mutualArrival,
    blockedReason: d.blockedReason || "",
    message: d.message || ""
  };
}

async function status(phone) {
  const r = await get(`/api/tuesday-match/result?phone=${encodeURIComponent(phone)}`);
  return readStep(r);
}

async function lookupMemberId(phone) {
  const r = await post("/api/members/lookup-by-phone", { phone });
  return (r.json && r.json.memberId) || "";
}

/** 解封（清掉 consent_timeout / admin_banned 之类的降权） */
async function restoreNormal(weekKey, memberId) {
  const r = await post(
    "/api/manage/tuesday-match/restore-normal",
    { weekKey, memberId, note: "[联调脚本] 解封" },
    { admin: true }
  );
  return r;
}

/** 代报名 */
async function adminEnroll(weekKey, memberIds) {
  const r = await post(
    "/api/manage/tuesday-match/enroll",
    { weekKey, memberIds },
    { admin: true }
  );
  return r;
}

/** 强制跑匹配 */
async function runMatch(weekKey) {
  const r = await post("/api/manage/tuesday-match/run", { weekKey }, { admin: true });
  return r;
}

/** 切期次时间窗（把某一阶段挪到「现在」） */
async function listPeriods() {
  const r = await get("/api/manage/tuesday-match/periods", { admin: true });
  return (r.json && r.json.periods) || [];
}

async function savePeriod(payload) {
  const r = await post("/api/manage/tuesday-match/periods", payload, { admin: true });
  return r;
}

/**
 * 把期次切到指定阶段。
 *
 * 关键：期次的「见面日」不能改（weekKey 归一依赖它），
 * 只挪「报名 / 匹配 / 结果」三段到「现在」附近。
 */
function buildPhaseWindows(phase, now, meetingEnd) {
  const order = ["enroll", "compute", "results", "meeting"];
  const idx = Math.max(0, order.indexOf(phase));
  const HOUR = 3600 * 1000;
  const SPAN = 1;
  const PAD = 0.5;
  const nowMs = now.getTime();

  let meetingEndMs = new Date(meetingEnd).getTime();
  if (!Number.isFinite(meetingEndMs) || meetingEndMs <= nowMs) {
    meetingEndMs = nowMs + 12 * HOUR;
  }

  const out = {};
  const target = {
    start: new Date(nowMs - PAD * HOUR),
    end: new Date(nowMs + PAD * HOUR)
  };
  const before = order.slice(0, idx);
  const after = order.slice(idx + 1);
  before.forEach((k, i) => {
    const s = new Date(target.start.getTime() - (before.length - i) * SPAN * HOUR);
    out[k] = { start: s, end: new Date(s.getTime() + SPAN * HOUR) };
  });
  out[order[idx]] = target;
  after.forEach((k, i) => {
    const s = new Date(target.end.getTime() + i * SPAN * HOUR);
    out[k] = { start: s, end: new Date(s.getTime() + SPAN * HOUR) };
  });

  const meet = out.meeting;
  const prevEnd = out.results.end.getTime();
  meet.start = new Date(Math.max(prevEnd, meet.start.getTime()));
  meet.end = new Date(meetingEndMs);
  if (meet.end.getTime() <= meet.start.getTime()) {
    meet.end = new Date(meet.start.getTime() + HOUR);
  }

  const stamp = (d) => {
    const p = new Date(d.getTime() + 8 * 3600 * 1000);
    const pad = (n) => String(n).padStart(2, "0");
    return (
      `${p.getUTCFullYear()}-${pad(p.getUTCMonth() + 1)}-${pad(p.getUTCDate())} ` +
      `${pad(p.getUTCHours())}:${pad(p.getUTCMinutes())}`
    );
  };

  return {
    enrollStart: stamp(out.enroll.start),
    enrollEnd: stamp(out.enroll.end),
    matchStart: stamp(out.compute.start),
    matchEnd: stamp(out.compute.end),
    confirmStart: stamp(out.results.start),
    confirmEnd: stamp(out.results.end),
    meetingStart: stamp(out.meeting.start),
    meetingEnd: stamp(out.meeting.end)
  };
}

async function shiftPhase(weekKey, phase) {
  const periods = await listPeriods();
  const hit = periods.find((p) => p.weekKey === weekKey);
  if (!hit) {
    console.error(`✗ 找不到期次 ${weekKey}（现有：${periods.map((p) => p.weekKey).join(", ")}）`);
    process.exit(1);
  }
  const windows = buildPhaseWindows(phase, new Date(), hit.meetingEnd);
  const payload = {
    periodId: hit.periodId,
    weekKey: hit.weekKey,
    title: hit.title,
    source: hit.source,
    status: hit.status,
    sortOrder: hit.sortOrder,
    config: hit.config,
    note: `[联调脚本] ${phase}`,
    ...windows
  };
  const r = await savePeriod(payload);
  return r;
}

/** 代点「确认留座」 */
async function consent(phone, weekKey) {
  const r = await post("/api/tuesday-match/consent", { phone, weekKey, decision: "accept" });
  return r;
}

/** 代点「确认到场」 */
async function arrival(phone, weekKey) {
  const r = await post("/api/tuesday-match/arrival", { phone, weekKey, arrival: "confirmed" });
  return r;
}

/**
 * 清掉「历史遗留的意向反馈行」。
 *
 * 为什么需要：后台在 24 小时未处理时会自动写一行 decision='reject' /
 * reject_reasons=['consent_timeout']，并给会员打上「暂停匹配」标记。
 * 这行一旦存在，`submitConsentByPhone` 会直接返回「您已提交意向，不可重复操作」，
 * 同一期就再也点不了「确认留座」了 —— 联调时会卡死在第一步。
 *
 * 后台没有提供清除接口（只有 delete-pairs，删的是配对结果，不删反馈），
 * 所以这里直接走数据库，只删**指定期次 + 指定会员**的行。
 */
async function clearFeedbackRows(weekKey, memberIds) {
  if (!memberIds.length) return { ok: true, removed: 0 };
  const { Client } = await import("pg");
  const dbUrl =
    process.env.DATABASE_URL || envFile.DATABASE_URL || "postgresql://root:1q2w3e4r@localhost:5432/meiqiu";
  const client = new Client({ connectionString: dbUrl });
  await client.connect();
  try {
    const res = await client.query(
      `DELETE FROM tuesday_match_feedback
       WHERE week_key = $1 AND member_id = ANY($2::text[])`,
      [weekKey, memberIds]
    );
    return { ok: true, removed: res.rowCount || 0 };
  } finally {
    await client.end();
  }
}

/* ------------------------------------------------------------------ */
/* 主流程                                                              */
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
const phase = String(args.phase || "status");
const weekKey = String(args.week || DEFAULT_WEEK);

async function main() {
  console.log(`API   : ${API_BASE}`);
  console.log(`期次  : ${weekKey}`);
  console.log(`账号  : A=${PHONE_A}  B=${PHONE_B}`);

  if (phase === "status") {
    step("当前状态");
    for (const phone of [PHONE_A, PHONE_B]) {
      const s = await status(phone);
      console.log(
        `  ${phone}  步骤=${s.step}  状态=${s.status}  已报名=${s.enrolled}  ` +
          `已配对=${s.matched}  双方同意=${s.mutualAccept}  双方到场=${s.mutualArrival}  ` +
          `可反馈=${s.canSubmitDateFeedback}` +
          (s.message ? `  ${s.message}` : "")
      );
    }
    return;
  }

  if (phase === "prepare") {
    step("① 解封两个账号");
    const ids = {};
    for (const phone of [PHONE_A, PHONE_B]) {
      const memberId = await lookupMemberId(phone);
      ids[phone] = memberId;
      if (!memberId) {
        console.log(`  ✗ 查不到会员 ${phone}`);
        continue;
      }
      const r = await restoreNormal(weekKey, memberId);
      console.log(
        `  ${phone} → ${memberId}  ` +
          (r.ok ? (r.json.restored ? "已解封" : "本来就正常") : `失败：${r.json.error || r.status}`)
      );
    }

    step("② 清掉历史遗留的意向反馈（consent_timeout 会锁死「确认留座」）");
    const clear = await clearFeedbackRows(weekKey, Object.values(ids).filter(Boolean));
    console.log(
      clear.ok
        ? `  ✓ 清除 ${clear.removed} 行遗留反馈`
        : `  ✗ 清除失败：${clear.message || clear.error || "未知错误"}`
    );

    step("③ 双双报名");
    const enrollIds = Object.values(ids).filter(Boolean);
    const enr = await adminEnroll(weekKey, enrollIds);
    if (!enr.ok) {
      console.log(`  ✗ 代报名失败：${enr.json.error || enr.status}`);
    } else {
      const skipped = enr.json.skipped || [];
      const done = enr.json.enrolled || [];
      console.log(`  ✓ 已报名 ${done.length} 人${done.length ? `（${done.join(", ")}）` : ""}`);
      for (const s of skipped) console.log(`  · 跳过 ${s.memberId}：${s.reason}`);
    }

    step("④ 跑匹配");
    const rm = await runMatch(weekKey);
    console.log(
      rm.ok
        ? `  ✓ 匹配完成：${rm.json.matched ?? rm.json.pairs ?? "?"} 对`
        : `  ✗ 匹配失败：${rm.json.error || rm.status}`
    );

    step("⑤ 期次切到「结果公布」");
    const sp = await shiftPhase(weekKey, "results");
    console.log(sp.ok ? "  ✓ 已切到结果公布时段" : `  ✗ 切换失败：${sp.json.error || sp.status}`);

    step("结果");
    for (const phone of [PHONE_A, PHONE_B]) {
      const s = await status(phone);
      console.log(`  ${phone}  步骤=${s.step}  已配对=${s.matched}  ${s.message || ""}`);
    }
    console.log("\n👉 下一步：在小程序里两个号分别点「确认」留座。");
    return;
  }

  if (phase === "reset") {
    step("清掉两个号的遗留反馈 + 解封");
    const ids = [];
    for (const phone of [PHONE_A, PHONE_B]) {
      const memberId = await lookupMemberId(phone);
      if (!memberId) continue;
      ids.push(memberId);
      const r = await restoreNormal(weekKey, memberId);
      console.log(
        `  ${phone}  ` + (r.ok ? (r.json.restored ? "已解封" : "本来就正常") : `失败：${r.json.error}`)
      );
    }
    const clear = await clearFeedbackRows(weekKey, ids);
    console.log(clear.ok ? `  ✓ 清除 ${clear.removed} 行遗留反馈` : `  ✗ ${clear.message || clear.error}`);
    return;
  }

  if (phase === "consent") {
    step("代双方点「确认留座」");
    for (const phone of [PHONE_A, PHONE_B]) {
      const r = await consent(phone, weekKey);
      console.log(
        `  ${phone}  ` + (r.ok ? "✓ 已确认" : `✗ ${r.json.error || r.status}`)
      );
    }
    step("结果");
    for (const phone of [PHONE_A, PHONE_B]) {
      const s = await status(phone);
      console.log(`  ${phone}  步骤=${s.step}  双方同意=${s.mutualAccept}`);
    }
    console.log("\n👉 下一步：在小程序里两个号分别点「确认到场」。");
    return;
  }

  if (phase === "arrival") {
    step("代双方点「确认到场」");
    for (const phone of [PHONE_A, PHONE_B]) {
      const r = await arrival(phone, weekKey);
      console.log(
        `  ${phone}  ` +
          (r.ok
            ? "✓ 已确认到场"
            : `✗ ${r.json.error || r.status}`)
      );
    }
    step("结果");
    for (const phone of [PHONE_A, PHONE_B]) {
      const s = await status(phone);
      console.log(
        `  ${phone}  步骤=${s.step}  双方到场=${s.mutualArrival}  ` +
          `见面开始=${s.meetingStartedAt || "—"}  可反馈=${s.canSubmitDateFeedback}`
      );
    }
    console.log("\n👉 下一步：在小程序里填写派对反馈（表情 + 三维评分 + 继续了解）。");
    return;
  }

  if (phase === "feedback") {
    step("代提交派对反馈");
    for (const phone of [PHONE_A, PHONE_B]) {
      const r = await post("/api/tuesday-match/feedback", {
        phone,
        weekKey,
        overallScore: 5,
        continueInterest: true,
        scoreAppearance: 4,
        scoreCommunication: 5,
        scoreValues: 4,
        interestedPoints: "联调自动提交",
        concernPoints: ""
      });
      console.log(`  ${phone}  ` + (r.ok ? "✓ 已提交" : `✗ ${r.json.error || r.status}`));
    }
    step("结果");
    for (const phone of [PHONE_A, PHONE_B]) {
      const s = await status(phone);
      console.log(`  ${phone}  步骤=${s.step}`);
    }
    return;
  }

  console.error(`✗ 未知 phase：${phase}（可用：status / prepare / consent / arrival / feedback / reset）`);
  process.exit(1);
}

main().catch((e) => {
  console.error("✗ 执行失败：", e && e.message ? e.message : e);
  process.exit(1);
});
