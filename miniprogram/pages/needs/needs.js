const api = require('../../utils/api');
const theme = require('../../utils/theme');
const inspiration = ['想找人一起搞钱，聊聊副业机会…', '想认识聊得来的朋友，周末一起玩…', '想找个旅行搭子，一起去看看世界…', '想认真认识合适的人，慢慢了解…', '最近有点心事，想找人聊聊天…'];
const questions = [
  { key: 'wants', title: '你最近最想获得什么？', options: ['参加有趣的活动','认识异性','交朋友','找兴趣搭子','提升自己','认识同行或创业者','找人聊天或陪伴','搞钱','其他需求'] },
  { key: 'formats', title: '你希望通过什么方式实现？', options: ['线下聚会','小型主题交流','兴趣小组','课程或训练营','一对一认识','户外活动','暂时不确定','其他'] },
  { key: 'budgets', title: '你能接受的费用是？', options: ['免费体验','20—49 元','50—99 元','100—199 元','200 元以上','需要看具体内容'] },
  { key: 'intention', title: '你愿意怎样参与？', single: true, options: ['只是表达想法','有合适的活动愿意报名','愿意参与活动共创','愿意担任活动发起人'] },
  { key: 'times', title: '你通常什么时候方便参加？', options: ['工作日白天','工作日晚上','周末白天','周末晚上','时间不固定','其他'] }
];
const empty = () => ({ wants: [], formats: [], budgets: [], intention: '', times: [], otherWants: '', otherFormats: '', otherTimes: '', wechat: '', phone: '' });
function fromProfile(p) {
  const a = p.answers || {};
  return Object.assign(empty(), { wants: a.goals || [], formats: a.methods || [], budgets: a.budgets || [], intention: a.willingness || '', times: a.times || [], otherWants: a.goalsOther || '', otherFormats: a.methodsOther || '', otherTimes: a.timesOther || '', wechat: p.contact_wechat || '', phone: p.contact_phone || '' });
}
function payload(f, expression) {
  return { answers: { goals: f.wants, methods: f.formats, budgets: f.budgets, willingness: f.intention, times: f.times, goalsOther: f.wants.includes('其他需求') ? f.otherWants : '', methodsOther: f.formats.includes('其他') ? f.otherFormats : '', timesOther: f.times.includes('其他') ? f.otherTimes : '' }, contactWechat: f.wechat, contactPhone: f.phone, expression };
}
function formatEntries(entries) { return (entries || []).map(e => Object.assign({}, e, { displayTime: String(e.created_at || '').replace('T', ' ').slice(0, 16) })); }
function validateContent(content) {
  const compact = content.replace(/\s/g, '');
  const meaningful = compact.replace(/[^\u3400-\u9fffa-zA-Z0-9]/g, '');
  if (meaningful.length < 4 || /^(.)\1+$/.test(meaningful) || /^[0-9]+$/.test(meaningful) || /^(test|测试|哈哈|呵呵)+$/i.test(meaningful)) return '请具体说说你的想法';
  return '';
}
Page({
 callCoal() { this.setData({showContact:true}); },
 closeContact() { this.setData({showContact:false}); },
  goBack() { wx.navigateBack({ fail: () => wx.switchTab({ url: "/pages/home/home" }) }); },
  data: { ...theme.getPageThemeData({ route: 'pages/needs/needs' }), questions, form: empty(), profile: null, entries: [], topics: [], topicsLoading: true, topicsError: false, hotwords: [], hotwordsLoading: true, hotwordsError: false, thoughtItems: [], thoughtIndex: 0, keywordsLoading: true, keywordsError: false, holdingThought: false, editing: false, showProfile: false, showEntries: false, loading: true, error: '', content: '', saving: false, promptHint: '', inspirationIndex: 0, inspirationText: inspiration[0] },
  onLoad() { theme.syncPageTheme(this); this.load(); },
  onShow() { theme.syncPageTheme(this); this.startInspiration(); },
  onHide() { this.stopInspiration(); },
  onUnload() { this.stopInspiration(); clearTimeout(this._thoughtBurstTimer); },
  startInspiration() {
    this.stopInspiration();
    if (this._inputFocused || this.data.content || this.data.promptHint) return;
    this._inspirationTimer = setInterval(() => {
      const index = ((this.data.inspirationIndex || 0) + 1) % inspiration.length;
      this.setData({ inspirationIndex: index, inspirationText: inspiration[index] });
    }, 4000);
  },
  stopInspiration() { if (this._inspirationTimer) clearInterval(this._inspirationTimer); this._inspirationTimer = null; },
  onContentFocus() { this._inputFocused = true; this.stopInspiration(); },
  onContentBlur() { this._inputFocused = false; this.startInspiration(); },
  async load() {
    this.setData({ loading: true, error: '' });
    this.loadTopics();
    this.loadHotwords();
    this.loadCommunityKeywords();
    try {
      const result = await api.getNeedsProfile();
      const profile = result.profile || null;
      this.setData({ profile, form: profile ? fromProfile(profile) : empty(), entries: formatEntries(result.entries), editing: false });
    } catch (e) { this.setData({ error: e.message || '加载失败，请重试' }); }
    finally { this.setData({ loading: false }); }
  },
  onThoughtChange(e) { this.setData({ thoughtIndex: e.detail.current }); },
  holdThought() { this.setData({ holdingThought: true }); },
  releaseThought() { this.setData({ holdingThought: false }); },
  async loadCommunityKeywords() {
    const request = this._keywordRequest = (this._keywordRequest || 0) + 1;
    this.setData({ keywordsLoading: true, keywordsError: false });
    try {
      const result = await api.getNeedKeywords();
      if (request !== this._keywordRequest) return;
      const items = (result.items || []).filter(item => item && item.id != null && item.label);
      this.setData({ thoughtItems: items, thoughtDuration: Math.max(12, items.length * 4), thoughtIndex: Math.min(this.data.thoughtIndex, Math.max(0, items.length - 1)) });
    } catch (error) {
      if (request === this._keywordRequest) this.setData({ keywordsError: true });
    } finally {
      if (request === this._keywordRequest) this.setData({ keywordsLoading: false });
    }
  },
  playThoughtBurst(e, word) {
    clearTimeout(this._thoughtBurstTimer);
    const touch = (e.changedTouches && e.changedTouches[0]) || {};
    const detail = e.detail || {};
    const info = wx.getSystemInfoSync();
    const x = Math.max(48, Math.min(info.windowWidth - 48, Number(touch.clientX || detail.x) || info.windowWidth / 2));
    const y = Math.max(70, Math.min(info.windowHeight - 60, Number(touch.clientY || detail.y) || info.windowHeight / 2));
    this.setData({ thoughtBurst: false }, () => {
      this.setData({ thoughtBurst: true, thoughtBurstWord: word, thoughtBurstStyle: `left:${x}px;top:${y}px;` });
      this._thoughtBurstTimer = setTimeout(() => this.setData({ thoughtBurst: false }), 950);
    });
  },
  async clickCommunityKeyword(e) {
    const id = e.currentTarget.dataset.id;
    const item = this.data.thoughtItems.find(entry => String(entry.id) === String(id));
    if (!item || this._supporting) return;
    const now = Date.now();
    if (this._lastThoughtVoteAt && now - this._lastThoughtVoteAt < 650) return;
    this._lastThoughtVoteAt = now;
    this._supporting = true;
    this._keywordRequest = (this._keywordRequest || 0) + 1;
    this.setData({ supportingThoughtId: id });
    try {
      const liked = !item.clicked;
      const result = liked ? await api.clickNeedKeyword(id) : await api.unlikeNeedKeyword(id);
      const delta = liked ? (result.added ? 1 : 0) : (result.removed ? -1 : 0);
      const items = this.data.thoughtItems.map(entry => String(entry.id) === String(id) ? { ...entry, clicked: liked, heat: Math.max(0, Number(entry.heat || 0) + delta) } : entry);
      this.setData({ thoughtItems: items });
      this.playThoughtBurst(e, liked ? 'HEY!' : 'NO!');
      await this.loadCommunityKeywords();
    } catch (err) {
      wx.showToast({ title: err.message || '操作失败', icon: 'none' });
      await this.loadCommunityKeywords();
    } finally {
      this._supporting = false;
      this.setData({ supportingThoughtId: '' });
    }
  },
  async loadHotwords() {
    this.setData({ hotwordsLoading: true, hotwordsError: false });
    try {
      const result = await api.getNeedHotwords();
      this.setData({ hotwords: Array.isArray(result.items) ? result.items.filter(item => item && item.label) : [] });
    } catch (e) {
      this.setData({ hotwords: [], hotwordsError: true });
    } finally {
      this.setData({ hotwordsLoading: false });
    }
  },
  async loadTopics() {
    this.setData({ topicsLoading: true, topicsError: false });
    try { const result = await api.getNeedsTopics(); this.setData({ topics: result.topics || [] }); }
    catch (e) { this.setData({ topicsError: true }); }
    finally { this.setData({ topicsLoading: false }); }
  },
  openActivity(e) { const id = e.currentTarget.dataset.id; if (id) wx.navigateTo({ url: '/pages/event-detail/event-detail?id=' + encodeURIComponent(id) }); },
  edit() { this.setData({ editing: true }); },
  toggleProfile() { this.setData({ showProfile: !this.data.showProfile }); },
  toggleEntries() { this.setData({ showEntries: !this.data.showEntries }); },
  cancelEdit() { this.setData({ form: this.data.profile ? fromProfile(this.data.profile.answers ? this.data.profile : { answers: payload(this.data.profile, '').answers, contact_wechat: this.data.profile.wechat, contact_phone: this.data.profile.phone }) : empty(), editing: false }); },
  choosePrompt(e) {
    const label = e.currentTarget.dataset.label || '';
    if (!label) return;
    const previous = this.data.selectedKeyword;
    if (previous === label) {
      const content = this.data.content === label ? '' : this.data.content;
      this.setData({ content, promptHint: '', selectedKeyword: '' });
      if (!content) this.startInspiration();
      return;
    }
    this.stopInspiration();
    const content = !this.data.content || this.data.content === previous ? label : this.data.content;
    this.setData({ content, promptHint: e.currentTarget.dataset.prompt || '', selectedKeyword: label });
  },
  toggle(e) {
    const { key, value, single } = e.currentTarget.dataset;
    const form = Object.assign({}, this.data.form);
    if (single) form[key] = value;
    else { const values = (form[key] || []).slice(); const i = values.indexOf(value); if (i < 0) values.push(value); else values.splice(i, 1); form[key] = values; }
    this.setData({ form });
  },
  input(e) { this.setData({ ['form.' + e.currentTarget.dataset.key]: e.detail.value }); },
  inputContent(e) {
    const content = e.detail.value;
    const patch = { content };
    this.setData(patch);
    if (content) this.stopInspiration();
  },
  async save() {
    if (this.data.saving) return;
    const f = this.data.form;
    if (!f.wants.length || !f.formats.length || !f.budgets.length || !f.intention || !f.times.length) return wx.showToast({ title: '请完成所有选择题', icon: 'none' });
    if ((f.intention === '愿意参与活动共创' || f.intention === '愿意担任活动发起人') && !f.wechat.trim() && !f.phone.trim()) return wx.showToast({ title: '请填写微信号或手机号', icon: 'none' });
    if (f.phone.trim() && !/^1\d{10}$/.test(f.phone.trim())) return wx.showToast({ title: '请输入正确的手机号', icon: 'none' });
    const expression = '';
    this.setData({ saving: true });
    try { await api.saveNeedsProfile(payload(f, expression)); this.setData({ profile: Object.assign({}, f), editing: false }); wx.showToast({ title: '煤球后台已收到', icon: 'none' }); try { const result = await api.getNeedsProfile(); this.setData({ entries: formatEntries(result.entries) }); } catch (e) {} }
    catch (e) { wx.showToast({ title: e.message || '提交失败', icon: 'none' }); }
    finally { this.setData({ saving: false }); }
  },
  async submitEntry() {
    if (this.data.saving) return;
    const content = this.data.content.trim();
    if (!content) return wx.showToast({ title: '请填写你的想法', icon: 'none' });
    const selectedKeyword = this.data.selectedKeyword || '';
    const isSelectedKeywordOnly = !!selectedKeyword && selectedKeyword === content && this.data.hotwords.some(item => item.label === content);
    const validation = isSelectedKeywordOnly ? '' : validateContent(content);
    if (validation) return wx.showToast({ title: validation, icon: 'none' });
    this.setData({ saving: true });
    try { await api.createNeedsEntry(content, selectedKeyword); this.setData({ content: '', promptHint: '', selectedKeyword: '' }); this.startInspiration(); wx.showToast({ title: '煤球后台已收到', icon: 'none' }); this.loadCommunityKeywords(); }
    catch (e) { wx.showToast({ title: e.message || '提交失败', icon: 'none' }); }
    finally { this.setData({ saving: false }); }
  }
});
