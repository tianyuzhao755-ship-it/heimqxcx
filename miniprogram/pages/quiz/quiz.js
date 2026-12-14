const api = require("../../utils/api");
const nav = require("../../utils/nav");
const theme = require("../../utils/theme");
const memberSession = require("../../utils/member-session");
const { isAssessmentCompleted, mapAssessmentResult } = require("../../utils/quiz");
const quizCoalMood = require("../../utils/quiz-coal-mood");

const AUTO_ADVANCE_MS = 240;
const LIKERT_HINT = "没有对错，凭第一直觉选最符合你的那一项";
const DEFAULT_INTRO =
  "嘿！煤球 · 同频三观测评 · 66 题，帮你看清相处节奏、个人三观读解与相处心愿，用于同频匹配（非心理诊断）。";

Page({
  data: {
    navStyle: "",
    pageStyle: theme.toPageStyle(theme.getThemeColor()),
    phase: "loading",
    memberId: "",
    questions: [],
    likertLabels: ["完全不同意", "不太同意", "中立", "比较同意", "完全同意"],
    likertOptions: [],
    currentIndex: 0,
    current: null,
    choiceHint: "",
    step: 1,
    progressPercent: 0,
    progressText: "",
    answers: {},
    selectedValue: null,
    submitting: false,
    starting: false,
    error: "",
    introText: DEFAULT_INTRO,
    showResult: false,
    result: mapAssessmentResult(null),
    canGoPrev: false,
    isLastQuestion: false,
    coalMood: quizCoalMood.loadingMood(),
    coalSpriteStyle: quizCoalMood.spriteStyle(quizCoalMood.loadingMood()),
    slideAnim: "",
    backConfirmEnabled: false,
    backConfirmContent: "确定要退出煤球人格测试吗？",
    backConfirmCancelText: "继续"
  },

  advanceTimer: null,
  _sliding: false,

  onLoad() {
    nav.syncNavBar(this);
    theme.syncPageTheme(this);
    this.bootstrap();
  },

  onShow() {
    nav.syncNavBar(this);
    theme.syncPageTheme(this);
    if (this.data.phase === "intro" && !this.data.memberId) {
      memberSession.resolveMember(api).then((resolved) => {
        if (resolved && resolved.memberId) {
          this.setData({ memberId: resolved.memberId });
        }
      }).catch(() => {});
    }
  },

  onUnload() {
    this.clearAdvanceTimer();
  },

  clearAdvanceTimer() {
    if (this.advanceTimer) {
      clearTimeout(this.advanceTimer);
      this.advanceTimer = null;
    }
  },

  /** 切换表情时一起更新雪碧图位置 */
  setCoalMood(mood, extra) {
    this.setData({
      coalMood: mood,
      coalSpriteStyle: quizCoalMood.spriteStyle(mood),
      ...(extra || {})
    });
  },

  parseQuestionPack(questionData) {
    const questions = (questionData && questionData.questions) || [];
    const likertLabels = (questionData && questionData.likertLabels) || this.data.likertLabels;
    const likertOptions = likertLabels.map((text, index) => ({
      value: index + 1,
      text,
      letter: String(index + 1)
    }));
    return {
      questions,
      likertLabels,
      likertOptions,
      introText: (questionData && questionData.intro) || DEFAULT_INTRO
    };
  },

  async ensureQuestionsLoaded() {
    if ((this.data.questions || []).length) {
      return this.parseQuestionPack({
        questions: this.data.questions,
        likertLabels: this.data.likertLabels,
        intro: this.data.introText
      });
    }
    const questionData = await api.getAssessmentQuestions();
    const pack = this.parseQuestionPack(questionData);
    if (!pack.questions.length) {
      throw new Error("题目加载失败");
    }
    this.setData(pack);
    return pack;
  },

  async bootstrap() {
    this.setCoalMood(quizCoalMood.loadingMood(), { phase: "loading", error: "" });
    this.syncBackConfirmContent();
    try {
      const [resolved, questionData] = await Promise.all([
        memberSession.resolveMember(api).catch(() => null),
        api.getAssessmentQuestions()
      ]);
      const memberId = resolved ? resolved.memberId : "";
      const pack = this.parseQuestionPack(questionData);
      if (!pack.questions.length) {
        throw new Error("题目加载失败");
      }

      let existingAssessment = null;
      if (memberId) {
        try {
          existingAssessment = await api.getMemberAssessment(memberId);
        } catch (e) {}
      }

      const basePayload = {
        memberId,
        ...pack
      };

      if (memberId && isAssessmentCompleted(existingAssessment)) {
        this.showAssessmentResult(existingAssessment, basePayload);
        return;
      }

      this.setCoalMood(quizCoalMood.idleMood(), {
        phase: "intro",
        showResult: false,
        ...basePayload
      });
      this.syncBackConfirmContent();
    } catch (e) {
      this.setCoalMood(quizCoalMood.idleMood(), {
        phase: "intro",
        error: e.message || "加载失败，请稍后重试"
      });
      this.syncBackConfirmContent();
    }
  },

  async resolveMemberId() {
    const resolved = await memberSession.resolveMember(api);
    return resolved ? resolved.memberId : "";
  },

  buildQuestionView(index, questions) {
    const q = questions[index];
    if (!q) return null;

    let choiceHint = LIKERT_HINT;
    if (q.type === "choice") {
      const count = (q.options || []).length;
      choiceHint = count === 2
        ? "二选一：两种情境里，哪一项更贴近你的相处底线？"
        : "请选择最符合你期待的一项";
    }

    const mood = quizCoalMood.moodForQuestion(q);
    return {
      current: q,
      currentIndex: index,
      step: index + 1,
      progressPercent: Math.round(((index + 1) / questions.length) * 100),
      progressText: `${index + 1} / ${questions.length}`,
      choiceHint,
      canGoPrev: index > 0,
      isLastQuestion: index === questions.length - 1,
      selectedValue: null,
      coalMood: mood,
      coalSpriteStyle: quizCoalMood.spriteStyle(mood)
    };
  },

  startQuiz({ memberId, questions, likertLabels, likertOptions }) {
    const list = questions || this.data.questions;
    if (!list.length) {
      this.setData({ error: "题目加载失败，请稍后重试" });
      return;
    }
    const view = this.buildQuestionView(0, list);
    if (!view) {
      this.setData({ error: "题目加载失败，请稍后重试" });
      return;
    }
    this.setData({
      phase: "quiz",
      memberId: memberId || this.data.memberId,
      questions: list,
      likertLabels: likertLabels || this.data.likertLabels,
      likertOptions: likertOptions || this.data.likertOptions,
      answers: {},
      showResult: false,
      error: "",
      slideAnim: "slide-in-right",
      ...view
    }, () => this.syncBackConfirmContent());
    setTimeout(() => this.setData({ slideAnim: "" }), 300);
  },

  showAssessmentResult(assessment, extra = {}) {
    const mood = quizCoalMood.resultMood(assessment);
    this.setData({
      phase: "result",
      showResult: true,
      result: mapAssessmentResult(assessment),
      coalMood: mood,
      coalSpriteStyle: quizCoalMood.spriteStyle(mood),
      memberId: extra.memberId || this.data.memberId,
      questions: extra.questions || this.data.questions,
      likertLabels: extra.likertLabels || this.data.likertLabels,
      likertOptions: extra.likertOptions || this.data.likertOptions,
      introText: extra.introText || this.data.introText,
      error: ""
    }, () => this.syncBackConfirmContent());
  },

  exitQuiz() {
    this.clearAdvanceTimer();
    const confirm = this.selectComponent("#backConfirm");
    if (this.data.backConfirmEnabled && confirm) {
      this.syncBackConfirmContent();
      confirm.askConfirm();
      return;
    }
    if (confirm) {
      confirm.leaveNow();
      return;
    }
    wx.navigateBack();
  },

  syncBackConfirmContent() {
    const { phase, answers, currentIndex } = this.data;
    const answeredCount = Object.keys(answers || {}).length;
    const inProgress =
      phase === "quiz" && (answeredCount > 0 || currentIndex > 0);
    const content = inProgress
      ? "退出后当前作答进度不会保存，确定要退出吗？"
      : "确定要退出煤球人格测试吗？";
    const cancelText = inProgress ? "继续作答" : "继续";
    const enabled =
      phase === "quiz" || phase === "intro" || phase === "submitting";
    this.setData({
      backConfirmContent: content,
      backConfirmCancelText: cancelText,
      backConfirmEnabled: enabled
    });
  },

  goToProfileEdit() {
    wx.navigateTo({ url: "/pages/profile-edit/profile-edit" });
  },

  async onStartQuiz() {
    if (this.data.starting) return;
    this.setData({ starting: true, error: "" });
    try {
      const memberId = this.data.memberId || await this.resolveMemberId();
      if (!memberId) {
        this.setData({ error: "请先完成煤球资料登记后再测评" });
        return;
      }
      this.setData({ memberId });

      const pack = await this.ensureQuestionsLoaded();

      let existingAssessment = null;
      try {
        existingAssessment = await api.getMemberAssessment(memberId);
      } catch (e) {}

      if (isAssessmentCompleted(existingAssessment)) {
        this.showAssessmentResult(existingAssessment, { memberId, ...pack });
        return;
      }

      this.startQuiz({
        memberId,
        questions: pack.questions,
        likertLabels: pack.likertLabels,
        likertOptions: pack.likertOptions
      });
    } catch (e) {
      this.setData({ error: e.message || "无法开始测评，请稍后重试" });
    } finally {
      this.setData({ starting: false });
    }
  },

  selectLikert(e) {
    const value = Number(e.currentTarget.dataset.value);
    this.pickAnswer(value);
  },

  selectChoice(e) {
    const value = Number(e.currentTarget.dataset.value);
    this.pickAnswer(value);
  },

  pickAnswer(value) {
    const { current } = this.data;
    if (!current || value == null) return;

    const answers = { ...this.data.answers, [current.id]: value };
    this.setData({
      answers,
      selectedValue: value,
      error: ""
    }, () => this.syncBackConfirmContent());

    this.clearAdvanceTimer();
    this.advanceTimer = setTimeout(() => {
      this.advanceTimer = null;
      this.goNextOrSubmit();
    }, AUTO_ADVANCE_MS);
  },

  goPrev() {
    if (!this.data.canGoPrev || this._sliding) return;
    this.clearAdvanceTimer();
    const nextIndex = this.data.currentIndex - 1;
    if (nextIndex < 0) return;
    this.transitionToIndex(nextIndex, "prev");
  },

  async goNext() {
    if (this._sliding) return;
    this.clearAdvanceTimer();
    const { current, answers } = this.data;
    if (!current || answers[current.id] == null) {
      this.setData({ error: "请先选择一个选项" });
      return;
    }
    await this.goNextOrSubmit();
  },

  async goNextOrSubmit() {
    if (this._sliding) return;
    const { currentIndex, questions, isLastQuestion } = this.data;
    if (isLastQuestion) {
      await this.submitQuiz();
      return;
    }
    this.transitionToIndex(currentIndex + 1, "next");
  },

  /** 题目左右滑切换 */
  transitionToIndex(nextIndex, direction) {
    const questions = this.data.questions || [];
    if (nextIndex < 0 || nextIndex >= questions.length) return;
    if (this._sliding) return;
    this._sliding = true;

    const outClass = direction === "next" ? "slide-out-left" : "slide-out-right";
    const inClass = direction === "next" ? "slide-in-right" : "slide-in-left";
    this.setData({ slideAnim: outClass, error: "" });

    setTimeout(() => {
      const q = questions[nextIndex];
      const view = this.buildQuestionView(nextIndex, questions);
      if (!view) {
        this._sliding = false;
        this.setData({ slideAnim: "" });
        return;
      }
      this.setData({
        ...view,
        selectedValue: this.data.answers[q.id] ?? null,
        slideAnim: inClass
      });
      setTimeout(() => {
        this.setData({ slideAnim: "" });
        this._sliding = false;
      }, 280);
    }, 180);
  },

  async submitQuiz() {
    if (this.data.submitting) return;

    const { memberId, answers, questions } = this.data;
    if (!memberId) {
      this.setData({ error: "身份验证失效，请先完成资料登记" });
      return;
    }

    const unanswered = questions.find((q) => answers[q.id] == null);
    if (unanswered) {
      this.setData({ error: "还有题目未作答，请继续完成" });
      return;
    }

    const mood = quizCoalMood.submittingMood();
    this.setData({
      phase: "submitting",
      submitting: true,
      error: "测算中…",
      coalMood: mood,
      coalSpriteStyle: quizCoalMood.spriteStyle(mood)
    }, () => this.syncBackConfirmContent());
    try {
      const res = await api.submitAssessment(memberId, answers);
      if (res.assessment) {
        this.showAssessmentResult(res.assessment);
        wx.showToast({ title: "测评结果已保存", icon: "success" });
      } else {
        throw new Error(res.error || "提交失败");
      }
    } catch (e) {
      this.setData({
        phase: "quiz",
        submitting: false,
        error: e.message || "提交失败，请检查网络后重试"
      }, () => this.syncBackConfirmContent());
      return;
    }

    this.setData({ submitting: false, error: "" });
  },

  resetQuiz() {
    wx.showModal({
      title: "重新测评",
      content: "重新作答将覆盖当前测评结果，确定继续吗？",
      confirmText: "重新作答",
      success: (res) => {
        if (res.confirm) {
          this.startQuiz({
            memberId: this.data.memberId,
            questions: this.data.questions,
            likertLabels: this.data.likertLabels,
            likertOptions: this.data.likertOptions
          });
        }
      }
    });
  }
});
