// 模拟小程序 Page/Component 运行环境，验证投票页的吸顶与确认逻辑
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
function makePage(PageDef) {
  const data = JSON.parse(JSON.stringify(PageDef.data || {}));
  const page = Object.assign({}, PageDef);
  page.data = data;
  page.setData = function (patch) {
    Object.keys(patch).forEach((k) => {
      page.data[k] = patch[k];
    });
  };
  page.createSelectorQuery = () => ({
    select: function () {
      return this;
    },
    boundingClientRect: function () {
      return this;
    },
    exec: function (cb) {
      cb([{ height: 210 }]);
    }
  });
  return page;
}

function run() {
  const failures = [];
  function assert(cond, msg) {
    if (!cond) failures.push(msg);
  }

  // ---- 加载页面模块（屏蔽 wx 依赖） ----
  global.wx = {
    showToast: () => {},
    showModal: () => {},
    navigateBack: () => {},
    switchTab: () => {},
    getWindowInfo: () => ({ statusBarHeight: 20, windowWidth: 375, pixelRatio: 2 }),
    getMenuButtonBoundingClientRect: () => ({ top: 24, bottom: 56, height: 32 }),
    getSystemInfoSync: () => ({ statusBarHeight: 20, windowWidth: 375, pixelRatio: 2 }),
    enableAlertBeforeUnload: (o) => {
      global.__alertBeforeUnload = o;
    },
    disableAlertBeforeUnload: () => {
      global.__alertBeforeUnload = null;
    }
  };
  global.getApp = () => ({ globalData: {} });
  global.getCurrentPages = () => [];

  const apiPath = path.join(ROOT, "miniprogram/pages/event-detail/event-detail.js");
  let src = fs.readFileSync(apiPath, "utf8");

  // 用 stub 替换所有 require，聚焦被测方法
  const stubModule = {
    api: new Proxy({}, { get: () => () => Promise.resolve({}) }),
    theme: { toPageStyle: () => "", getThemeColor: () => "" },
    nav: { syncNavBar: () => ({}) },
    session: { getMemberId: () => "", getPhone: () => "" },
    memberSession: { resolveMember: () => Promise.resolve(null) },
    mediaUrl: { resolveActivityForDisplay: (a) => Promise.resolve(a) },
    mediaPicker: {},
    "utils/social-activity": {},
    "utils/location": {},
    "utils/coal-growth": {}
  };

  const moduleObj = { exports: {} };
  const fakeRequire = (name) => {
    const key = name.replace(/^(\.\.\/)+/, "").replace(/^utils\//, "");
    if (name.includes("social-activity")) {
      return {
        mapActivityForList: () => [],
        mapActivityParticipants: () => [],
        mapPreviewParticipantsForDisplay: () => [],
        mapRegistrationGroupsForDetail: () => [],
        navigateToMemberProfile: () => {},
        isActivityOwner: () => false,
        resolveRegistrationState: () => ({}),
        copyTextToClipboard: () => {}
      };
    }
    if (name.includes("location")) {
      return {
        getCachedUserLocation: () => null,
        attachDistanceFields: (a) => a,
        requestUserLocation: () => Promise.resolve(null)
      };
    }
    if (name.includes("coal-growth")) return {};
    if (name.includes("media-picker")) return {};
    return stubModule[key] || {};
  };

  let captured = null;
  const fn = new Function("require", "module", "exports", "Page", src);
  fn(fakeRequire, moduleObj, moduleObj.exports, (d) => {
    captured = d;
  });

  const page = makePage(captured);

  // ---------- 场景 1：吸顶判断 ----------
  page.data.tabsStuck = false;
  page.onDetailScroll({ detail: { scrollTop: 0 } });
  assert(page.data.tabsStuck === false, "1.1 scrollTop=0 时不应吸顶");

  page.onDetailScroll({ detail: { scrollTop: 100 } });
  assert(page.data.tabsStuck === false, "1.2 scrollTop=100（封面未过）不应吸顶");

  page.onDetailScroll({ detail: { scrollTop: 300 } });
  assert(page.data.tabsStuck === true, "1.3 scrollTop=300（越过封面）应吸顶");

  page.onDetailScroll({ detail: { scrollTop: 50 } });
  assert(page.data.tabsStuck === false, "1.4 回滚到顶部应取消吸顶");

  // ---------- 场景 2：投票改动检测 ----------
  page.data.vote = {
    canVote: true,
    voteOpen: true,
    hasVoted: false,
    allowChange: true,
    options: [
      { id: "opt_1", text: "狼人杀" },
      { id: "opt_2", text: "剧本杀" }
    ],
    myVotes: [],
    multiSelect: false
  };
  page.data.isEntered = true;
  page.data.voteSelections = [];
  assert(page.hasPendingVoteChange() === false, "2.1 未选择时无改动");

  page.selectVoteOption({ currentTarget: { dataset: { id: "opt_1" } } });
  assert(page.hasPendingVoteChange() === true, "2.2 选择后应有未提交改动");
  assert(page.data.voteDirty === true, "2.3 voteDirty 应为 true");

  // 已提交后（myVotes 同步）应恢复干净
  page.data.vote = { ...page.data.vote, myVotes: ["opt_1"] };
  assert(page.hasPendingVoteChange() === false, "2.4 提交后应无未提交改动");

  // 顺序不同但集合相同 → 不算改动
  page.data.vote = { ...page.data.vote, multiSelect: true, myVotes: ["opt_1", "opt_2"] };
  page.data.voteSelections = ["opt_2", "opt_1"];
  assert(page.hasPendingVoteChange() === false, "2.5 顺序不同不应算改动");

  page.data.voteSelections = ["opt_1"];
  assert(page.hasPendingVoteChange() === true, "2.6 集合不同应算改动");

  // ---------- 场景 3：切换页签确认 ----------
  page.data.activeTab = "vote";
  page.data.voteSelections = ["opt_2"];
  page.data.vote = { ...page.data.vote, myVotes: ["opt_1"] };
  page.data.voteSelections = ["opt_2"];

  page.switchTab({ currentTarget: { dataset: { tab: "info" } } });
  assert(page.data.showVoteConfirm === true, "3.1 离开投票页应弹确认");
  assert(page.data.activeTab === "vote", "3.2 未确认前不应切换页签");
  assert(page.data.voteConfirmAction === "switchTab", "3.3 动作应为 switchTab");
  assert(page.data.voteConfirmCanUpdate === true, "3.3b 应提供「更新投票」按钮");

  // 取消 → 保持原状
  page.onVoteConfirmCancel();
  assert(page.data.showVoteConfirm === false, "3.4 取消后应关闭弹窗");
  assert(page.data.activeTab === "vote", "3.5 取消后仍在投票页");

  // 确认 → 执行切换
  page.switchTab({ currentTarget: { dataset: { tab: "info" } } });
  page.onVoteConfirmSubmit();
  assert(page.data.activeTab === "info", "3.6 确认后应切到详情页");
  assert(page.data.showVoteConfirm === false, "3.7 确认后应关闭弹窗");

  // ---------- 场景 4：切换投票主题确认 ----------
  page.data.activeTab = "vote";
  page.data.voteSelections = ["opt_2"];
  page.data.vote = { ...page.data.vote, topicId: "t1", myVotes: ["opt_1"] };
  page.switchVoteTopic({ currentTarget: { dataset: { id: "t2" } } });
  assert(page.data.showVoteConfirm === true, "4.1 切换主题应弹确认");
  assert(page.data.voteConfirmAction === "switchTopic", "4.2 动作应为 switchTopic");

  page.onVoteConfirmCancel();
  assert(page.data.showVoteConfirm === false, "4.3 取消后关闭弹窗");

  // ---------- 场景 5：退出页面确认 ----------
  page.data.voteSelections = ["opt_2"];
  page.goBack();
  assert(page.data.showVoteConfirm === true, "5.1 退出应弹确认");
  assert(page.data.voteConfirmAction === "exit", "5.2 动作应为 exit");

  page.onVoteConfirmCancel();
  assert(page.data.showVoteConfirm === false, "5.3 取消后关闭弹窗");

  // ---------- 场景 6：确认弹窗内容 ----------
  page.data.voteSelections = ["opt_1"];
  page.data.vote = { ...page.data.vote, myVotes: [], options: [
    { id: "opt_1", text: "狼人杀" },
    { id: "opt_2", text: "剧本杀" }
  ]};
  page.openVoteConfirm({ title: "T", content: "C", submitText: "S", action: "submit" });
  assert(page.data.voteConfirmTitle === "T", "6.1 标题正确");
  assert(page.data.voteConfirmContent === "C", "6.2 内容正确");
  assert(page.data.voteConfirmSubmitText === "S", "6.3 按钮文字正确");
  assert(page.data.voteConfirmSelectionText === "狼人杀", "6.4 选择摘要正确，实际=" + page.data.voteConfirmSelectionText);

  // 无选择时摘要
  page.data.voteSelections = [];
  page.openVoteConfirm({ action: "submit" });
  assert(page.data.voteConfirmSelectionText === "未选择任何选项", "6.5 空选择摘要正确");

  // ---------- 场景 7：提交投票走统一弹窗 ----------
  page.data.vote = {
    canVote: true,
    hasVoted: true,
    allowChange: true,
    multiSelect: false,
    options: [{ id: "opt_1", text: "狼人杀" }],
    myVotes: ["opt_1"]
  };
  page.data.voteSelections = ["opt_1"];
  page.data.voteSubmitting = false;
  page.submitVote();
  assert(page.data.showVoteConfirm === true, "7.1 提交投票应走确认弹窗");
  assert(page.data.voteConfirmAction === "submit", "7.2 动作应为 submit");
  assert(page.data.voteConfirmTitle === "更新投票", "7.3 标题应为「更新投票」，实际=" + page.data.voteConfirmTitle);

  // ---------- 场景 8：离开页面系统拦截 ----------
  page.data.voteSelections = ["opt_1"];
  page.data.vote.myVotes = [];
  page.selectVoteOption({ currentTarget: { dataset: { id: "opt_1" } } });
  page.syncUnloadGuard();
  assert(!!global.__alertBeforeUnload, "8.1 有未提交改动时应开启离开拦截");

  page.data.voteSelections = ["opt_1"];
  page.data.vote.myVotes = ["opt_1"];
  page.syncUnloadGuard();
  assert(!global.__alertBeforeUnload, "8.2 无改动时应关闭离开拦截");

  // ---------- 场景 9：「更新投票」按钮：先提交再执行动作 ----------
  let submitted = null;
  page.data.voteSubmitting = false;
  page.data.vote = {
    canVote: true,
    voteOpen: true,
    hasVoted: false,
    allowChange: true,
    topicId: "t1",
    options: [{ id: "opt_1", text: "狼人杀" }],
    myVotes: []
  };
  page.data.voteSelections = ["opt_1"];
  page.data.activeTab = "vote";
  // 拦截提交请求，验证「更新投票」会先调用提交
  page.switchTab({ currentTarget: { dataset: { tab: "info" } } });
  assert(page.data.showVoteConfirm === true, "9.1 应弹确认");
  assert(page.data.voteConfirmCanUpdate === true, "9.2 应可点「更新投票」");
  page.onVoteConfirmUpdate();
  assert(page.data.showVoteConfirm === false, "9.3 点更新后弹窗关闭");
  assert(page.data.activeTab === "vote", "9.4 提交完成前不切换页签");
  assert(!!page._pendingAfterVoteUpdate, "9.5 应记录待执行动作");
  assert(page._pendingAfterVoteUpdate.action === "switchTab", "9.6 待执行动作应为 switchTab");

  console.log(failures.length ? "FAIL:\n" + failures.join("\n") : "ALL TESTS PASSED (0 failures)");
  process.exit(failures.length ? 1 : 0);
}
run();
