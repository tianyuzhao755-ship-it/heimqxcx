/**
 * 煤球派对 · 本地测试面板（组件）
 *
 * ⚠️ 仅在「开发者工具 + 本地 API」下出现，其他环境整个组件不渲染。
 * 能力边界见 utils/friday-match-devkit.js。
 */
const devkit = require("../../utils/friday-match-devkit");
const devapi = require("../../utils/friday-match-dev-api");

Component({
  data: {
    // 面板是否可见（由三重守卫决定，见 devkit.isDevPanelEnabled）
    visible: false,
    // 面板是否展开
    open: false,
    // 当前期次
    weekKey: devkit.DEFAULT_TEST_WEEK_KEY,
    // 后台期次列表（快捷选择）
    periodOptions: [],
    // 各阶段按钮
    phases: devkit.PHASES,
    // 管理 PIN
    adminPin: "",
    // 账号列表（本地收藏）
    accounts: [],
    // 后台可选会员（用于快速挑测试账号）
    memberOptions: [],
    // 当前账号
    currentPhone: "",
    currentName: "",
    // 当前账号在本期的状态摘要
    currentStatus: null,
    // 各账号的状态摘要 { phone: {...} }
    accountStatus: {},
    // 各账号当前处于完整流程的哪一步 { phone: { step, label } }
    flowSteps: {},
    // 新增账号输入
    newPhone: "",
    newName: "",
    // 状态提示
    busy: false,
    message: "",
    messageKind: "info",
    // 是否已备份
    hasBackup: false,
    backupAt: ""
  },

  lifetimes: {
    attached() {
      // 双保险：即使父页面误挂了组件，这里再挡一次
      if (!devkit.isDevPanelEnabled()) {
        this.setData({ open: false, visible: false });
        return;
      }
      this.setData({
        visible: true,
        adminPin: devapi.getAdminPin(),
        accounts: devkit.loadDevAccounts(),
        currentPhone: this._readCurrentPhone(),
        currentName: this._readCurrentName()
      });
    },

    ready() {
      this._loadBackendRefs();
    }
  },

  methods: {
    /**
     * 拉后台期次列表 + 可选会员。
     * 失败不阻塞面板使用（用户也可以手动填）。
     */
    _loadBackendRefs() {
      if (!devapi.getAdminPin()) return;
      devapi
        .listPeriods()
        .then((r) => {
          const options = (r.periods || []).map((p) => ({
            weekKey: p.weekKey,
            label: `${p.weekKey}${p.title ? " · " + p.title : ""}`,
            elapsed: !!p.elapsed,
            active: p.weekKey === r.activeWeekKey
          }));
          const activeKey = r.activeWeekKey || (options[0] && options[0].weekKey);
          const patch = { periodOptions: options };
          if (activeKey) patch.weekKey = activeKey;
          this.setData(patch);
        })
        .catch(() => {});

      devapi
        .listMembers()
        .then((r) => {
          this.setData({ memberOptions: (r.members || []).slice(0, 30) });
        })
        .catch(() => {});
    },

    /**
     * 拉所有收藏账号 + 当前账号的本期状态。
     * 这一步是手动测试的关键：立刻看出「这个号现在能不能操作、
     * 为什么不能操作（被禁配？没资料？）」。
     */
    _loadAccountStatus() {
      const accounts = this.data.accounts || [];
      const phones = [];
      const cur = this.data.currentPhone;
      if (cur) phones.push(cur);
      for (const a of accounts) {
        if (a.phone && phones.indexOf(a.phone) < 0) phones.push(a.phone);
      }
      if (!phones.length) {
        this.setData({ accountStatus: {}, currentStatus: null });
        return Promise.resolve();
      }

      return Promise.all(
        phones.map((phone) =>
          devapi
            .memberStatus(phone)
            .then((s) => [phone, s])
            .catch(() => [phone, null])
        )
      ).then((pairs) => {
        const map = {};
        for (const [phone, s] of pairs) map[phone] = s;
        this.setData({
          accountStatus: map,
          currentStatus: cur ? map[cur] || null : null
        });
        return this._loadFlowSteps();
      });
    },

    _readCurrentPhone() {
      try {
        return require("../../utils/session").getPhone() || "";
      } catch (e) {
        return "";
      }
    },

    _readCurrentName() {
      try {
        const m = require("../../utils/member-cache").getMember();
        const p = (m && m.profile) || {};
        return p.coalNickname || p.name || "";
      } catch (e) {
        return "";
      }
    },

    _say(text, kind) {
      this.setData({ message: String(text || ""), messageKind: kind || "info" });
    },

    onToggle() {
      const open = !this.data.open;
      this.setData({
        open,
        message: "",
        // 每次打开都重新读一次账号列表（可能在别处加过）
        accounts: devkit.loadDevAccounts()
      });
      if (open) {
        this._loadBackendRefs();
        this._loadAccountStatus();
      }
    },

    onAdminPinInput(e) {
      this.setData({ adminPin: String((e.detail && e.detail.value) || "") });
    },

    onSaveAdminPin() {
      devapi.setAdminPin(this.data.adminPin);
      this._say(this.data.adminPin ? "PIN 已保存" : "PIN 已清除", "ok");
      if (this.data.adminPin) {
        this._loadBackendRefs();
        this._loadAccountStatus();
      }
    },

    /* ---------------- 期次时间切换 ---------------- */

    onWeekKeyInput(e) {
      this.setData({ weekKey: String((e.detail && e.detail.value) || "").trim() });
    },

    /**
     * 把期次切到指定阶段（现在正好落在该阶段）。
     * 第一次切换时保存原始排期，后续切换不覆盖它，
     * 这样连续测完所有阶段后点一次「还原排期」能完全复原。
     */
    onPickPhase(e) {
      if (this.data.busy) return;
      const phase = e.currentTarget.dataset.phase;
      const weekKey = this.data.weekKey;
      if (!weekKey) {
        this._say("请先填写期次标识", "err");
        return;
      }
      this.setData({ busy: true });
      // 先读当前期次（拿到原本的见面结束时间，用于锚定 weekKey 归一）
      devapi
        .backupPeriod(weekKey)
        .then((backup) => {
          if (!this._backup) this._backup = backup;
          const windows = devkit.buildPhaseWindows(phase, new Date(), {
            meetingEnd: backup.meetingEnd
          });
          return devapi
            .savePeriod(
              Object.assign({}, backup, windows, {
                note: `[测试面板] ${phase} @ ${new Date().toISOString()}`
              })
            )
            .then(() => ({ backup }));
        })
        .then(() => {
          this.setData({
            busy: false,
            hasBackup: true,
            backupAt: new Date().toLocaleTimeString()
          });
          this._say(`已切到「${phase}」· 记得测完点还原`, "ok");
          this.triggerEvent("refresh");
          this._loadAccountStatus();
        })
        .catch((err) => {
          this.setData({ busy: false });
          this._say(err.message || "切换失败", "err");
        });
    },

    onBackupOnly() {
      if (this.data.busy) return;
      const weekKey = this.data.weekKey;
      if (!weekKey) {
        this._say("请先填写期次标识", "err");
        return;
      }
      this.setData({ busy: true });
      devapi
        .backupPeriod(weekKey)
        .then((backup) => {
          this._backup = backup;
          this.setData({
            busy: false,
            hasBackup: true,
            backupAt: new Date().toLocaleTimeString()
          });
          this._say("已备份当前排期", "ok");
        })
        .catch((err) => {
          this.setData({ busy: false });
          this._say(err.message || "备份失败", "err");
        });
    },

    onRestore() {
      if (this.data.busy) return;
      if (!this._backup) {
        this._say("没有备份可还原（请先备份或切换阶段）", "err");
        return;
      }
      this.setData({ busy: true });
      devapi
        .restorePeriod(this._backup)
        .then(() => {
          this.setData({ busy: false, hasBackup: false, backupAt: "" });
          this._backup = null;
          this._say("排期已还原", "ok");
          this.triggerEvent("refresh");
          this._loadAccountStatus();
        })
        .catch((err) => {
          this.setData({ busy: false });
          this._say(err.message || "还原失败", "err");
        });
    },

    /** 从后台期次列表里选一期 */
    onPickPeriod(e) {
      const weekKey = e.currentTarget.dataset.weekkey;
      if (!weekKey) return;
      this.setData({ weekKey });
      this._say(`已选期次 ${weekKey}`, "info");
      this._loadAccountStatus();
    },

    /** 从后台会员列表里挑一个测试账号（直接加入本地收藏） */
    onPickMember(e) {
      const phone = e.currentTarget.dataset.phone;
      const name = e.currentTarget.dataset.name || "";
      if (!phone) return;
      const r = devkit.addDevAccount(phone, name);
      if (!r.ok) {
        // 已存在 → 只刷新列表
        this.setData({ accounts: devkit.loadDevAccounts() });
        this._say(r.error || "添加失败", "info");
      } else {
        this.setData({ accounts: r.accounts });
        this._say(`已加入 ${name || phone}`, "ok");
      }
      this._loadAccountStatus();
    },

    /* ---------------- 匹配 / 报名 ---------------- */

    onRunMatch() {
      if (this.data.busy) return;
      this.setData({ busy: true });
      devapi
        .runMatch(this.data.weekKey)
        .then((r) => {
          this.setData({ busy: false });
          this._say(`匹配已执行${r && r.pairs ? `（${r.pairs} 对）` : ""}`, "ok");
          this.triggerEvent("refresh");
          this._loadAccountStatus();
        })
        .catch((err) => {
          this.setData({ busy: false });
          this._say(err.message || "匹配失败", "err");
        });
    },

    /**
     * 代报名：把指定账号（默认当前账号）直接塞进「已报名」名单。
     * 不用走报名表单，方便一次准备好多个号再跑匹配。
     */
    onEnroll(e) {
      if (this.data.busy) return;
      const phone =
        (e && e.currentTarget && e.currentTarget.dataset.phone) ||
        this.data.currentPhone;
      if (!phone) {
        this._say("当前没有登录账号", "err");
        return;
      }
      this.setData({ busy: true });
      devapi
        .lookupByPhone(phone)
        .then((info) => {
          if (!info || !info.memberId) throw new Error(`查不到该会员（${phone}）`);
          return devapi
            .adminEnroll(this.data.weekKey, [info.memberId])
            .then((r) => ({ info, r }));
        })
        .then(({ r }) => {
          this.setData({ busy: false });
          const skipped = (r && r.skipped) || [];
          this._say(
            skipped.length
              ? `代报名被跳过：${skipped[0].reason || "未知原因"}`
              : `${phone} 已代报名`,
            skipped.length ? "info" : "ok"
          );
          this.triggerEvent("refresh");
          this._loadAccountStatus();
        })
        .catch((err) => {
          this.setData({ busy: false });
          this._say(err.message || "代报名失败", "err");
        });
    },

    onCancel(e) {
      if (this.data.busy) return;
      const phone =
        (e && e.currentTarget && e.currentTarget.dataset.phone) ||
        this.data.currentPhone;
      if (!phone) {
        this._say("当前没有登录账号", "err");
        return;
      }
      this.setData({ busy: true });
      devapi
        .lookupByPhone(phone)
        .then((info) => {
          if (!info || !info.memberId) throw new Error(`查不到该会员（${phone}）`);
          return devapi.adminCancel(this.data.weekKey, [info.memberId]);
        })
        .then(() => {
          this.setData({ busy: false });
          this._say(`${phone} 已取消报名`, "ok");
          this.triggerEvent("refresh");
          this._loadAccountStatus();
        })
        .catch((err) => {
          this.setData({ busy: false });
          this._say(err.message || "取消失败", "err");
        });
    },

    /**
     * 解封：后台把「24 小时未处理自动拒绝并降权」的账号恢复为正常。
     * 不解封的话，页面只显示「资格已暂停」，报名按钮点不动。
     */
    onRestoreNormal(e) {
      if (this.data.busy) return;
      const phone =
        (e && e.currentTarget && e.currentTarget.dataset.phone) ||
        this.data.currentPhone;
      if (!phone) {
        this._say("当前没有登录账号", "err");
        return;
      }
      this.setData({ busy: true });
      devapi
        .lookupByPhone(phone)
        .then((info) => {
          if (!info || !info.memberId) throw new Error(`查不到该会员（${phone}）`);
          return devapi
            .restoreNormal(this.data.weekKey, info.memberId, "[测试面板] 解封")
            .then((r) => ({ info, r }));
        })
        .then(({ r }) => {
          this.setData({ busy: false });
          const restored = r && r.restored;
          this._say(
            restored ? `${phone} 已解封` : `${phone} 本来就是正常状态`,
            restored ? "ok" : "info"
          );
          this.triggerEvent("refresh");
          this._loadAccountStatus();
        })
        .catch((err) => {
          this.setData({ busy: false });
          this._say(err.message || "解封失败", "err");
        });
    },

    /* ---------------- 完整流程 ---------------- */

    /**
     * 一键准备完整流程的前置状态：
     *   解封 → 双双报名 → 跑匹配 → 期次切到「结果公布」
     *
     * 做完这一步，小程序里两个号都停在「① 确认留座」，
     * 剩下四步（确认留座 → 确认到场 → 见面计时 → 填写反馈）都能手动点。
     *
     * 说明：账号被后台「24 小时未处理自动拒绝」留下的反馈行，
     * 会让「确认留座」永远返回「您已提交意向，不可重复操作」。
     * 面板提供「重置本期数据」来清掉这些遗留行。
     */
    onPrepareFullFlow() {
      if (this.data.busy) return;
      const accounts = this.data.accounts || [];
      const phones = accounts.map((a) => a.phone).filter(Boolean);
      if (!phones.length) {
        this._say("请先在下面添加至少一个测试账号", "err");
        return;
      }
      const weekKey = this.data.weekKey;
      if (!weekKey) {
        this._say("请先填写期次标识", "err");
        return;
      }
      this.setData({ busy: true });

      const ids = {};
      Promise.all(
        phones.map((phone) =>
          devapi
            .lookupByPhone(phone)
            .then((info) => {
              if (!info || !info.memberId) throw new Error(`查不到该会员（${phone}）`);
              ids[phone] = info.memberId;
              return devapi.restoreNormal(weekKey, info.memberId, "[测试面板] 准备全流程");
            })
        )
      )
        .then(() => {
          // 清掉遗留的意向行：否则「确认留座」会一直返回「您已提交意向，不可重复操作」
          return devapi.resetFeedbacks(weekKey, Object.values(ids));
        })
        .then((r) => {
          const cleared = (r && r.removed) || 0;
          if (cleared) this._say(`已清理 ${cleared} 行历史遗留意向`, "info");
          // 解封后重新报名（已报名的会被后台跳过，这是正常的）
          return devapi.adminEnroll(weekKey, Object.values(ids));
        })
        .then((r) => {
          const skipped = (r && r.skipped) || [];
          this._say(
            skipped.length
              ? `代报名跳过 ${skipped.length} 个（多半已报名）`
              : "代报名完成",
            "info"
          );
          return devapi.runMatch(weekKey);
        })
        .then((r) => {
          const n = r && (r.matched ?? r.pairs);
          this._say(`匹配完成${n != null ? `（${n} 对）` : ""}，正在切到「结果公布」`, "ok");
          // 切到「结果公布」：现在正好落在确认留座时段
          return devapi.backupPeriod(weekKey).then((backup) => {
            if (!this._backup) this._backup = backup;
            const windows = devkit.buildPhaseWindows("results", new Date(), {
              meetingEnd: backup.meetingEnd
            });
            return devapi.savePeriod(
              Object.assign({}, backup, windows, {
                note: `[测试面板] 全流程准备 @ ${new Date().toISOString()}`
              })
            );
          });
        })
        .then(() => {
          this.setData({ busy: false, hasBackup: true, backupAt: new Date().toLocaleTimeString() });
          this._say("✓ 已就绪：两个号都停在「① 确认留座」，可以开始测了", "ok");
          this.triggerEvent("refresh");
          this._loadAccountStatus();
        })
        .catch((err) => {
          this.setData({ busy: false });
          this._say(err.message || "准备失败", "err");
        });
    },

    /**
     * 代点「确认留座」/「确认到场」。
     *
     * 用途：手动测试时两个号要轮流登录，凑齐「双方都同意」「双方都到场」
     * 很麻烦。这里让面板代点其中一方（或双方），另一方再用真人点击，
     * 这样能验证「等待对方」的中间态。
     */
    onFlowAction(e) {
      if (this.data.busy) return;
      const action = e.currentTarget.dataset.action; // consent | arrival
      const phone = e.currentTarget.dataset.phone || this.data.currentPhone;
      if (!phone) {
        this._say("当前没有登录账号", "err");
        return;
      }
      const weekKey = this.data.weekKey;
      this.setData({ busy: true });
      const fn = action === "arrival" ? devapi.submitArrival : devapi.submitConsent;
      fn(phone, weekKey)
        .then(() => {
          this.setData({ busy: false });
          this._say(
            action === "arrival" ? `${phone} 已确认到场` : `${phone} 已确认留座`,
            "ok"
          );
          this.triggerEvent("refresh");
          this._loadAccountStatus();
        })
        .catch((err) => {
          this.setData({ busy: false });
          this._say(err.message || "操作失败", "err");
        });
    },

    /** 刷新所有账号的流程进度 */
    _loadFlowSteps() {
      const accounts = this.data.accounts || [];
      const phones = accounts.map((a) => a.phone).filter(Boolean);
      if (!phones.length) {
        this.setData({ flowSteps: {} });
        return Promise.resolve();
      }
      return Promise.all(
        phones.map((phone) =>
          devapi
            .flowStep(phone)
            .then((s) => [phone, s])
            .catch(() => [phone, null])
        )
      ).then((pairs) => {
        const map = {};
        for (const [phone, s] of pairs) map[phone] = s;
        this.setData({ flowSteps: map });
      });
    },

    /**
     * 重置本期数据：清掉所有收藏账号在当前期次的意向/到场/反馈记录。
     *
     * 为什么需要：tuesday_match_feedback 上有 UNIQUE(week_key, member_id)，
     * 一旦留下记录（尤其是「24 小时未处理自动拒绝」的 reject 行），
     * 该会员这一期就再也点不了「确认留座」。
     * 想把完整流程重新跑一遍，必须先清干净。
     */
    onResetFlowData() {
      if (this.data.busy) return;
      const accounts = this.data.accounts || [];
      const phones = accounts.map((a) => a.phone).filter(Boolean);
      if (!phones.length) {
        this._say("请先在下面添加至少一个测试账号", "err");
        return;
      }
      const weekKey = this.data.weekKey;
      this.setData({ busy: true });

      Promise.all(
        phones.map((phone) =>
          devapi
            .lookupByPhone(phone)
            .then((info) => {
              if (!info || !info.memberId) throw new Error(`查不到该会员（${phone}）`);
              return devapi.resetFeedbacks(weekKey, [info.memberId]);
            })
        )
      )
        .then((results) => {
          const removed = results.reduce((sum, r) => sum + ((r && r.removed) || 0), 0);
          this.setData({ busy: false });
          this._say(`已清除 ${removed} 行本期意向/反馈记录`, removed ? "ok" : "info");
          this.triggerEvent("refresh");
          this._loadAccountStatus();
        })
        .catch((err) => {
          this.setData({ busy: false });
          this._say(err.message || "重置失败", "err");
        });
    },

    /* ---------------- 账号切换 ---------------- */

    onNewPhoneInput(e) {
      this.setData({ newPhone: String((e.detail && e.detail.value) || "") });
    },

    onNewNameInput(e) {
      this.setData({ newName: String((e.detail && e.detail.value) || "") });
    },

    onAddAccount() {
      const r = devkit.addDevAccount(this.data.newPhone, this.data.newName);
      if (!r.ok) {
        this._say(r.error || "添加失败", "err");
        return;
      }
      this.setData({ accounts: r.accounts, newPhone: "", newName: "" });
      this._say("已加入账号列表", "ok");
      this._loadAccountStatus();
    },

    onRemoveAccount(e) {
      const phone = e.currentTarget.dataset.phone;
      this.setData({ accounts: devkit.removeDevAccount(phone) });
    },

    /**
     * 切换账号：
     *   ① lookup-by-phone 拿 memberId（公开接口）
     *   ② 管理 PIN 拉会员详情，拿到 member token（其他页面靠它鉴权）
     *   ③ 写入新账号登录态
     */
    onSwitchAccount(e) {
      if (this.data.busy) return;
      const phone = e.currentTarget.dataset.phone;
      if (!phone) return;
      const name = e.currentTarget.dataset.name || "";
      this.setData({ busy: true });
      devapi
        .lookupByPhone(phone)
        .then((info) => {
          if (!info || !info.memberId) throw new Error(`查不到该会员（${phone}）`);
          return devapi
            .getMemberById(info.memberId)
            .then((member) => ({ info, member }))
            .catch(() => ({ info, member: null }));
        })
        .then((r) => this._loginAs(r.info, phone, r.member))
        .then(() => {
          this.setData({
            busy: false,
            currentPhone: phone,
            currentName: name || phone
          });
          this._say(`已切换到 ${phone}`, "ok");
          this.triggerEvent("switchaccount", { phone });
          this._loadAccountStatus();
        })
        .catch((err) => {
          this.setData({ busy: false });
          this._say(err.message || "切换失败", "err");
        });
    },

    /**
     * 建立会员登录态。
     * 先清掉旧账号态，再写入新账号的手机号 / memberId / memberToken。
     * 煤球派对页面本身按手机号鉴权，memberToken 主要给其他页面用。
     */
    _loginAs(info, phone, member) {
      const session = require("../../utils/session");
      const memberCache = require("../../utils/member-cache");

      // 清掉旧账号态
      session.clearSession();
      memberCache.clearMember();
      try {
        const app = getApp();
        if (app) {
          app.globalData.user = null;
          app.globalData.cachedMember = null;
        }
      } catch (e) {}

      // 写入新账号
      session.savePhone(phone);
      if (info.memberId) session.saveMemberId(info.memberId);
      const token =
        (member && member.qrPayload && member.qrPayload.token) ||
        (member && member.token) ||
        "";
      if (token) session.saveMemberToken(token);

      // 缓存会员资料，页面能立刻显示昵称等信息
      if (member) {
        try {
          memberCache.saveMember(member);
          const p = member.profile || {};
          if (p.coalNickname || p.name) {
            this.setData({ currentName: p.coalNickname || p.name });
          }
        } catch (e) {}
      }
    }
  }
});
