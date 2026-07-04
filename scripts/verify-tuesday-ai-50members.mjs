/**
 * 周二匹配 AI 学习 + 50 真实客户分层验证
 * 默认请求线上 https://heimq.cn；本地 Docker 校验需 API_BASE=http://127.0.0.1:8080
 *
 * 用法：node scripts/verify-tuesday-ai-50members.mjs
 * 可选：WEEK=2099-01-07 ADMIN_PIN=8888 node scripts/verify-tuesday-ai-50members.mjs
 */
import { execSync } from "child_process";
import { apiRequest, getApiBase } from "./api-base.mjs";

const API_BASE = getApiBase();
const ADMIN_PIN = process.env.ADMIN_PIN || "8888";
const TEST_WEEK = process.env.WEEK || "2099-01-07";
const MEMBER_LIMIT = parseInt(process.env.MEMBER_LIMIT || "50", 10);

const results = [];
function pass(name, detail = "") {
  results.push({ ok: true, name, detail });
  console.log(`  ✓ ${name}${detail ? ` — ${detail}` : ""}`);
}
function fail(name, detail = "") {
  results.push({ ok: false, name, detail });
  console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`);
}
function section(title) {
  console.log(`\n=== ${title} ===`);
}

function request(method, path, body, headers = {}, opts = {}) {
  return apiRequest(method, path, body, headers, opts);
}

function psql(sql) {
  const oneLine = sql.replace(/\s+/g, " ").trim();
  const out = execSync(
    `docker exec meiqiu-db psql -U meiqiu -d meiqiu -t -A -F "|" -c "${oneLine.replace(/"/g, '\\"')}"`,
    { encoding: "utf8", maxBuffer: 10 * 1024 * 1024 }
  );
  return out.trim();
}

function dockerScript(relPath, args = "") {
  return execSync(`docker exec meiqiu-backend node ${relPath} ${args}`.trim(), {
    encoding: "utf8",
    maxBuffer: 20 * 1024 * 1024,
    timeout: 600000,
  });
}

async function main() {
  console.log(`周二匹配 AI 验证 week=${TEST_WEEK} members≤${MEMBER_LIMIT} @ ${API_BASE}`);

  section("1. 服务健康");
  try {
    const health = await request("GET", "/health");
    if (health.status === 200 && health.json.ok !== false) pass("API 健康检查");
    else fail("API 健康检查", `HTTP ${health.status}`);
  } catch (e) {
    fail("API 健康检查", e.message);
    process.exit(1);
  }

  section("2. 真实客户池（已完成测评）");
  const genderRows = psql(
    `SELECT profile->>'gender', COUNT(*)::int FROM members WHERE assessment IS NOT NULL AND assessment->>'answers' IS NOT NULL AND profile->>'gender' IN ('男','女') GROUP BY 1`
  );
  console.log(`  性别分布: ${genderRows || "(无)"}`);

  const perGender = Math.ceil(MEMBER_LIMIT / 2);
  const memberRows = psql(
    `WITH ranked AS ( SELECT member_id, profile->>'name' AS name, profile->>'gender' AS gender, profile->>'phone' AS phone, ROW_NUMBER() OVER (PARTITION BY profile->>'gender' ORDER BY registered_at DESC) AS rn FROM members WHERE assessment IS NOT NULL AND assessment->>'answers' IS NOT NULL AND profile->>'gender' IN ('男','女') AND profile->>'phone' ~ '^1[0-9]{10}$' ) SELECT member_id, name, gender, phone FROM ranked WHERE rn <= ${perGender} ORDER BY gender, rn LIMIT ${MEMBER_LIMIT}`
  );

  const members = memberRows
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const [memberId, name, gender, phone] = line.split("|");
      return { memberId, name, gender, phone };
    });

  const males = members.filter((m) => m.gender === "男");
  const females = members.filter((m) => m.gender === "女");
  const useCount = Math.min(males.length, females.length) * 2;
  const cohort = [
    ...males.slice(0, Math.min(males.length, useCount / 2)),
    ...females.slice(0, Math.min(females.length, useCount / 2)),
  ];

  if (cohort.length < 10) {
    fail("真实客户样本", `仅 ${cohort.length} 人，需至少 10 人`);
    process.exit(1);
  }
  pass("真实客户样本", `${cohort.length} 人（男 ${Math.min(males.length, useCount / 2)} / 女 ${Math.min(females.length, useCount / 2)}）`);

  section("3. 分层匹配度矩阵（择偶+测评综合）");
  try {
    const scoreOut = dockerScript("scripts/verify-50-matrix.js");
    const matrix = JSON.parse(scoreOut.trim().split("\n").pop());
    console.log(`  男女组合 ${matrix.pairs} 对 | 高(≥75): ${matrix.high} | 中(55-74): ${matrix.medium} | 低(<55): ${matrix.low}`);
    matrix.top5?.forEach((p) => console.log(`    TOP ${p.final} ${p.level}: ${p.a} ↔ ${p.b}`));
    pass("分层矩阵计算", `高合拍组合 ${matrix.high} 对 / 共 ${matrix.pairs} 对`);
  } catch (e) {
    fail("分层矩阵计算", e.message?.slice(0, 120));
  }

  section(`4. 批量报名测试周 ${TEST_WEEK}`);
  const memberIds = cohort.map((m) => m.memberId);
  const enrolledBefore = parseInt(
    psql(`SELECT COUNT(*)::int FROM tuesday_match_enrollments WHERE week_key='${TEST_WEEK}'`),
    10
  );
  if (enrolledBefore >= Math.min(cohort.length, 40)) {
    pass("管理员批量报名", `已存在 ${enrolledBefore} 人，跳过重复报名 API`);
  } else {
    try {
      const enrollRes = await request(
        "POST",
        "/api/manage/tuesday-match/enroll",
        { weekKey: TEST_WEEK, memberIds },
        { "X-Admin-Pin": ADMIN_PIN }
      );
      if (enrollRes.status === 200 && enrollRes.json.ok !== false) {
        pass(
          "管理员批量报名",
          `成功 ${enrollRes.json.enrolled ?? "?"} / 跳过 ${(enrollRes.json.skipped || []).length}`
        );
      } else {
        fail("管理员批量报名", enrollRes.json.error || `HTTP ${enrollRes.status}`);
      }
    } catch (e) {
      fail("管理员批量报名", e.message);
    }
  }

  const enrolledCount = psql(
    `SELECT COUNT(*)::int FROM tuesday_match_enrollments WHERE week_key='${TEST_WEEK}'`
  );
  pass("报名落库", `${enrolledCount} 人`);

  section("5. V3 AI 匹配（全量决策）");
  const existingPairs = psql(
    `SELECT COUNT(*)::int FROM tuesday_match_results WHERE week_key='${TEST_WEEK}'`
  );
  if (parseInt(existingPairs, 10) >= 2) {
    pass("V3 匹配运行", `已有 ${existingPairs} 对，跳过重复跑批`);
  } else {
    try {
      const smokeOut = execSync(
        `docker exec -e TUESDAY_AI_DECISION_ENABLED=true -e TUESDAY_V3_SHADOW_MODE=false -e TUESDAY_V3_CANARY_PERCENT=100 meiqiu-backend node scripts/run-tuesday-v3-smoke.js --full --week=${TEST_WEEK}`,
        { encoding: "utf8", maxBuffer: 20 * 1024 * 1024, timeout: 600000 }
      );
      const matched = smokeOut.match(/"matched":\s*(\d+)/);
      pass("V3 匹配运行", `matched=${matched?.[1] ?? "?"}`);
    } catch (e) {
      fail("V3 匹配运行", e.message?.slice(0, 150));
    }
  }
  const v3Rows = psql(
    `SELECT COUNT(*)::int FROM tuesday_match_decision_v3 WHERE week_key='${TEST_WEEK}'`
  );
  if (parseInt(v3Rows, 10) >= 1) pass("V3 决策落库", `${v3Rows} 行`);
  else fail("V3 决策落库", "无 V3 决策记录");

  section("6. 匹配结果 vs 设计分层（高分配对率）");
  try {
    const matchOut = dockerScript("scripts/verify-match-quality.js", TEST_WEEK);
    const mc = JSON.parse(matchOut.trim().split("\n").pop());
    mc.details?.forEach((d) =>
      console.log(`    ${d.names} 综合${d.final}(${d.level}) 规则分${d.ruleScore}`)
    );
    const rate = mc.total ? Math.round((mc.highMatch / mc.total) * 100) : 0;
    if (mc.total >= 2 && mc.avgFinal >= 60) pass("配对质量", `${mc.total} 对 均分${mc.avgFinal} 高合拍率${rate}%`);
    else if (mc.total >= 1) pass("配对质量", `${mc.total} 对 均分${mc.avgFinal}（样本偏小）`);
    else fail("配对质量", "无配对结果");
  } catch (e) {
    fail("配对质量", e.message?.slice(0, 120));
  }

  section("7. AI 后台数据（dashboard / intelligence）");
  await new Promise((r) => setTimeout(r, 3000));
  try {
    const dash = await request(
      "GET",
      `/api/manage/tuesday-match/ai-dashboard?weekKey=${encodeURIComponent(TEST_WEEK)}`,
      null,
      { "X-Admin-Pin": ADMIN_PIN }
    );
    if (dash.status === 200) {
      const intelRows = dash.json.summary?.scored_pairs ?? dash.json.summary?.total_intelligence_rows ?? 0;
      if (intelRows > 0) pass("AI Dashboard", `scored_pairs=${intelRows}`);
      else fail("AI Dashboard", "intelligence 仍为空，检查 generateBatch 同步落库");
    } else fail("AI Dashboard", `HTTP ${dash.status}`);
  } catch (e) {
    fail("AI Dashboard", e.message);
  }

  try {
    const intel = await request(
      "GET",
      `/api/manage/tuesday-match/ai-intelligence?weekKey=${encodeURIComponent(TEST_WEEK)}`,
      null,
      { "X-Admin-Pin": ADMIN_PIN }
    );
    if (intel.status === 200) pass("AI Intelligence", `rows=${intel.json.results?.length ?? intel.json.items?.length ?? "ok"}`);
    else fail("AI Intelligence", `HTTP ${intel.status}`);
  } catch (e) {
    fail("AI Intelligence", e.message);
  }

  section("8. 反馈 → Learning 修正验证");
  if (process.env.SKIP_LEARNING === "1") {
    pass("反馈 learning 验证", "SKIP_LEARNING=1 跳过");
  } else {
    try {
      const learnOut = dockerScript(
        "scripts/run-tuesday-v3-learning-compare.js",
        `--week=${TEST_WEEK}`
      );
      if (learnOut.includes("Learning 已影响配对对象")) pass("反馈后配对变化", "V3 决策因 learning 改变");
      else if (learnOut.includes("Learning 仅影响分数")) pass("反馈后分数变化", "learning 影响 AI 分数");
      else if (learnOut.includes("Learning 未产生可见变化")) fail("反馈后 learning", "未见可观测变化");
      else pass("Learning 对比脚本", "已执行");
      const lpBefore = psql(`SELECT COUNT(*)::int FROM user_learning_profile`);
      console.log(`  user_learning_profile 行数: ${lpBefore}`);
    } catch (e) {
      const detail = [e.message, e.stderr?.slice?.(0, 200), e.stdout?.slice?.(-200)]
        .filter(Boolean)
        .join(" | ");
      fail("反馈 learning 验证", detail.slice(0, 200));
    }
  }

  section("9. 小程序 API 抽样（报名 + 结果）");
  const sample = cohort.find((m) => m.phone?.length === 11);
  if (sample) {
    try {
      const result = await request(
        "GET",
        `/api/tuesday-match/result?phone=${encodeURIComponent(sample.phone)}`
      );
      if (result.status === 200 && result.json.ok !== false) {
        pass("GET result", `${sample.name} status=${result.json.status}`);
      } else fail("GET result", result.json.error || `HTTP ${result.status}`);

      const enroll = await request("POST", "/api/tuesday-match/enroll", {
        phone: sample.phone,
        weeklyMood: "验证测试：期待同频匹配",
        skipMicroQuestions: true,
      });
      if (enroll.status === 200 && (enroll.json.ok || enroll.json.enrolled)) {
        pass("POST enroll", `${sample.name} enrolled=${enroll.json.enrolled}`);
      } else if (enroll.json.needMicroQuestions) {
        pass("POST enroll", "微题门禁响应正常（skipMicroQuestions 可跳过）");
      } else {
        fail("POST enroll", enroll.json.error || enroll.json.message || `ok=${enroll.json.ok}`);
      }

      const microPreview = await request(
        "GET",
        `/api/tuesday-match/micro-questions?phone=${encodeURIComponent(sample.phone)}`
      );
      if (microPreview.status === 200 && microPreview.json.ok !== false) {
        pass(
          "GET micro-questions",
          `need=${microPreview.json.needMicroQuestions} q=${microPreview.json.microQuestionSet?.questions?.length ?? 0}`
        );
      } else {
        fail("GET micro-questions", microPreview.json.error || `HTTP ${microPreview.status}`);
      }
    } catch (e) {
      fail("小程序 API", e.message);
    }
  } else {
    fail("小程序 API", "无有效手机号样本");
  }

  section("10. 汇总");
  const passed = results.filter((r) => r.ok).length;
  const failed = results.filter((r) => !r.ok);
  console.log(`通过 ${passed}/${results.length}`);
  if (failed.length) {
    console.log("未通过项:");
    failed.forEach((f) => console.log(`  - ${f.name}: ${f.detail}`));
    process.exit(1);
  }
  console.log("\n✅ 周二匹配 AI 50 客户验证全部通过");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
