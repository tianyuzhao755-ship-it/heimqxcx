/**
 * 煤球派对 · 结果页状态机单元测试
 *
 * 覆盖 resolveFeedbackStep 的完整五步链路：
 *   consent → pairing → waiting_arrival → meeting → date → done
 *
 * 用法: node scripts/test-friday-feedback-steps.cjs
 */

/* eslint-disable no-console */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.resolve(__dirname, "..");
const SRC = path.join(ROOT, "miniprogram", "utils", "tuesday-match.js");

/* ---- 最小 stub：只提供 tuesday-match.js 在模块加载与状态机里用到的能力 ---- */

const configStub = {
  TUESDAY_MATCH_TEST_MODE: true,
  FRIDAY_MATCH_CANCEL_LIMIT_DISABLED: true,
  getMeetingDurationMs: () => 15 * 60 * 1000
};

const cancelQuotaStub = {
  DAILY_LIMIT: 3,
  LIMIT_EXCEEDED_BTN_TEXT: "取消次数已用完"
};

const scheduleStub = {
  getCached: () => ({}),
  adoptFromResponse: () => {},
  resolvePhase: () => "results",
  getEnrollWindowText: () => "",
  getMeetingText: () => "",
  getResultsRevealText: () => "",
  getComputeWindowText: () => "",
  getConfirmWindowText: () => "",
  formatPoint: () => "",
  toTimestamp: () => 0
};

const fakeRequire = (request) => {
  if (request === "./config") return configStub;
  if (request === "./tuesday-match-cancel-quota") return cancelQuotaStub;
  if (request === "./tuesday-schedule") return scheduleStub;
  throw new Error("未预期的 require: " + request);
};

const moduleObj = { exports: {} };
const source = fs.readFileSync(SRC, "utf8");
const wrapper = vm.runInThisContext(
  `(function (require, module, exports) {\n${source}\n})`,
  { filename: SRC }
);
wrapper(fakeRequire, moduleObj, moduleObj.exports);
const tm = moduleObj.exports;

let pass = 0;
let fail = 0;

function check(name, cond, extra) {
  if (cond) {
    pass += 1;
    console.log(`  ✓ ${name}`);
  } else {
    fail += 1;
    console.log(`  ✗ ${name}${extra ? "  → " + JSON.stringify(extra) : ""}`);
  }
}

/** 构造一个「双方已同意 + 双方已到场 + 见面已开始」的后台响应 */
function makeData(overrides) {
  return Object.assign(
    {
      ok: true,
      status: "matched",
      weekKey: "2026-12-11",
      feedback: {
        consentSubmitted: true,
        dateFeedbackSubmitted: false,
        decision: "accept",
        arrivalStatus: "confirmed"
      },
      reveal: {
        mutualAccept: true,
        mutualArrival: true,
        waitingPartner: false,
        waitingPartnerArrival: false,
        partnerArrivalStatus: "confirmed",
        meetingStartedAt: new Date().toISOString()
      }
    },
    overrides || {}
  );
}

console.log("\n=== 1) 五步状态机 ===");

// ① 待确认留座
let r = tm.resolveFeedbackStep({
  ok: true,
  status: "matched",
  feedback: { consentSubmitted: false },
  reveal: {}
});
check("未提交意向 → consent/pending", r.step === "consent" && r.consentStatus === "pending", r);

// ② 已同意，等对方
r = tm.resolveFeedbackStep({
  ok: true,
  status: "matched",
  feedback: { consentSubmitted: true, decision: "accept" },
  reveal: { mutualAccept: false, waitingPartner: true }
});
check("已同意对方未表态 → consent/waiting_partner", r.step === "consent" && r.consentStatus === "waiting_partner", r);

// ③ 双方同意，待确认到场
r = tm.resolveFeedbackStep({
  ok: true,
  status: "matched",
  feedback: { consentSubmitted: true, decision: "accept", arrivalStatus: null },
  reveal: { mutualAccept: true, mutualArrival: false, waitingPartner: false }
});
check("双方同意未到场 → pairing", r.step === "pairing", r);

// ④ 我方到场，等对方
r = tm.resolveFeedbackStep({
  ok: true,
  status: "matched",
  feedback: { consentSubmitted: true, decision: "accept", arrivalStatus: "confirmed" },
  reveal: { mutualAccept: true, mutualArrival: false, waitingPartner: false }
});
check("我方已到场 → waiting_arrival", r.step === "waiting_arrival", r);

// ⑤ 双方到场，见面计时中
r = tm.resolveFeedbackStep(makeData());
check("双方已到场且计时未结束 → meeting", r.step === "meeting", r);

// ⑥ 见面结束 → 填写反馈
r = tm.resolveFeedbackStep(
  makeData({
    reveal: {
      mutualAccept: true,
      mutualArrival: true,
      waitingPartner: false,
      partnerArrivalStatus: "confirmed",
      // 30 分钟前开始 → 15 分钟的见面时长已过
      meetingStartedAt: new Date(Date.now() - 30 * 60 * 1000).toISOString()
    }
  })
);
check("见面计时已结束 → date", r.step === "date", r);

console.log("\n=== 2) 异常分支 ===");

// 对方取消
r = tm.resolveFeedbackStep({
  ok: true,
  status: "matched",
  feedback: { consentSubmitted: true, decision: "accept" },
  reveal: { partnerRejected: true }
});
check("对方取消留座 → consent/partner_rejected", r.step === "consent" && r.consentStatus === "partner_rejected", r);

// 自己取消
r = tm.resolveFeedbackStep({
  ok: true,
  status: "matched",
  feedback: { consentSubmitted: true, decision: "reject" },
  reveal: {}
});
check("自己取消留座 → consent/rejected", r.step === "consent" && r.consentStatus === "rejected", r);

// 我方未到场
r = tm.resolveFeedbackStep({
  ok: true,
  status: "matched",
  feedback: { consentSubmitted: true, decision: "accept", arrivalStatus: "no_show" },
  reveal: { mutualAccept: true, mutualArrival: false, partnerArrivalStatus: "confirmed" }
});
check("我方未到场 → done", r.step === "done", r);

// 对方未到场
r = tm.resolveFeedbackStep({
  ok: true,
  status: "matched",
  feedback: { consentSubmitted: true, decision: "accept", arrivalStatus: "confirmed" },
  reveal: { mutualAccept: true, mutualArrival: false, partnerArrivalStatus: "no_show" }
});
check("对方未到场 → done", r.step === "done", r);

// 反馈已提交
r = tm.resolveFeedbackStep(
  makeData({
    feedback: {
      consentSubmitted: true,
      dateFeedbackSubmitted: true,
      decision: "accept",
      arrivalStatus: "confirmed"
    }
  })
);
check("反馈已提交 → done", r.step === "done", r);

console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
if (fail) process.exit(1);
