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
  data: { ...theme.getPageThemeData({ route: 'pages/needs/needs' }), questions, form: empty(), profile: null, entries: [], topics: [], topicsLoading: true, topicsError: false, hotwords: [], communityKeywords: [], editing: false, showProfile: false, showEntries: false, loading: true, error: '', content: '', saving: false, promptHint: '', inspirationIndex: 0, inspirationText: inspiration[0] },
  onLoad() { theme.syncPageTheme(this); this.load(); },
  onShow() { theme.syncPageTheme(this); this.startInspiration(); },
  onHide() { this.stopInspiration(); },
  onUnload() { this.stopInspiration(); },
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
  async loadCommunityKeywords() { try { const r = await api.getNeedKeywords(); this.setData({communityKeywords: r.items || []}); } catch (e) { this.setData({communityKeywords: []}); } },
  async clickCommunityKeyword(e) { const id=e.currentTarget.dataset.id; if (e.currentTarget.dataset.clicked || this._supporting) return; this._supporting = true; try { await api.clickNeedKeyword(id); await this.loadCommunityKeywords(); wx.showToast({title:'已赞同',icon:'none'}); } catch (err) { wx.showToast({title: err.message || '操作失败', icon: 'none'}); } finally { this._supporting = false; } },
  async loadHotwords() {
    try { const result = await api.getNeedHotwords(); this.setData({ hotwords: Array.isArray(result.items) ? result.items : [] }); }
    catch (e) { this.setData({ hotwords: [{label:'想搞钱',prompt:'想找副业、交流经验，还是认识一起做事的伙伴？'},{label:'想认识人',prompt:'想认识什么样的人？希望通过什么方式认识？'},{label:'想旅行',prompt:'想去哪里？希望和什么样的人一起出发？'},{label:'想找对象',prompt:'期待怎样的相遇？想参加什么样的交友活动？'},{label:'想聊天',prompt:'最近想聊什么？期待怎样的陪伴？'},{label:'想心理咨询',prompt:'你希望获得什么样的心理支持？'},{label:'呼叫塔罗老师',prompt:'你希望了解哪方面的塔罗服务？'}] }); }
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
    this.stopInspiration();
    const promptHint = e.currentTarget.dataset.prompt || '';
    // 先清空再写入，避免输入框聚焦时原生值与 data 不同步导致旧内容被保留
    this.setData({ content: '', promptHint: '', selectedKeyword: '' });
    wx.nextTick(() => this.setData({ content: label, promptHint, selectedKeyword: label }));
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
    if (this.data.selectedKeyword && content !== this.data.selectedKeyword) { patch.selectedKeyword = ''; patch.promptHint = ''; }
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
    const selectedKeyword = this.data.selectedKeyword === content ? content : '';
    const isSelectedKeywordOnly = !!selectedKeyword && this.data.hotwords.some(item => item.label === content);
    const validation = isSelectedKeywordOnly ? '' : validateContent(content);
    if (validation) return wx.showToast({ title: validation, icon: 'none' });
    this.setData({ saving: true });
    try { await api.createNeedsEntry(content, selectedKeyword); this.setData({ content: '', promptHint: '', selectedKeyword: '' }); this.startInspiration(); wx.showToast({ title: '煤球后台已收到', icon: 'none' }); this.loadCommunityKeywords(); }
    catch (e) { wx.showToast({ title: e.message || '提交失败', icon: 'none' }); }
    finally { this.setData({ saving: false }); }
  }
});
