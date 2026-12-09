window.ManageAPI = (function () {
  function authHeaders(extra = {}) {
    const base = { 'Content-Type': 'application/json', ...extra };
    if (window.AdminPinSession?.getAuthHeaders) {
      return AdminPinSession.getAuthHeaders(base);
    }
    if (window.AdminAuthSession?.getAuthHeaders) {
      return AdminAuthSession.getAuthHeaders(base);
    }
    return base;
  }

  /** FormData 上传：不要设 Content-Type，由浏览器自动带 multipart boundary */
  function authHeadersMultipart(extra = {}) {
    if (window.AdminPinSession?.getAuthHeaders) {
      return AdminPinSession.getAuthHeaders(extra);
    }
    if (window.AdminAuthSession?.getAuthHeaders) {
      return AdminAuthSession.getAuthHeaders(extra);
    }
    return { ...extra };
  }

  function headers() {
    return authHeaders();
  }

  function base() {
    return MemberAPI.getBase();
  }

  async function request(path, opts = {}) {
    const res = await fetch(`${base()}${path}`, {
      ...opts,
      headers: { ...headers(), ...(opts.headers || {}) },
    });
    const text = await res.text();
    let json = {};
    try {
      json = text ? JSON.parse(text) : {};
    } catch (_) {}
    if (res.status === 401) throw new Error('登录已失效，请重新登录');
    if (res.status === 404 && !json.error && /Cannot (POST|DELETE|GET|PATCH|PUT)/i.test(text)) {
      throw new Error('服务未加载最新接口，请重启 backend 后重试');
    }
    if (!res.ok) throw new Error(json.error || `请求失败 (${res.status})`);
    return json;
  }

  async function getStats() {
    return request('/api/manage/stats');
  }

  async function getMemberSystem() {
    return request('/api/manage/member-system');
  }

  async function getMemberTiers() {
    return request('/api/manage/member-tiers');
  }

  async function saveMemberTiers(data) {
    return request('/api/manage/member-tiers', {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async function getRecent(since, limit) {
    const params = new URLSearchParams();
    if (since) params.set('since', since);
    if (limit != null) params.set('limit', String(limit));
    const q = params.toString() ? `?${params.toString()}` : '';
    return request(`/api/manage/members/recent${q}`);
  }

  async function searchMembers(q, opts = {}) {
    const params = new URLSearchParams();
    const query = String(q || '').trim();
    if (query) params.set('q', query);
    if (opts.page) params.set('page', String(opts.page));
    if (opts.pageSize) params.set('pageSize', String(opts.pageSize));
    const qs = params.toString();
    return request(`/api/manage/members/search${qs ? `?${qs}` : ''}`);
  }

  async function quickRegister(data) {
    const res = await fetch(`${base()}/api/manage/members/quick`, {
      method: 'POST',
      headers: headers(),
      body: JSON.stringify(data),
    });
    const json = await res.json().catch(() => ({}));
    if (res.status === 409 && json.member) {
      const err = new Error(json.error || '已登记');
      err.member = json.member;
      throw err;
    }
    if (res.status === 401) throw new Error('登录已失效，请重新登录');
    if (!res.ok) throw new Error(json.error || '录入失败');
    return json;
  }

  async function updateMember(memberId, data) {
    return request(`/api/members/${encodeURIComponent(memberId)}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async function batchArchiveMembers(memberIds, archived = true) {
    return request('/api/manage/members/batch-archive', {
      method: 'POST',
      body: JSON.stringify({ memberIds, archived: !!archived }),
    });
  }

  async function reviewMemberProfile(memberId, data) {
    return request(`/api/manage/members/${encodeURIComponent(memberId)}/profile-review`, {
      method: 'PATCH',
      body: JSON.stringify(data || {}),
    });
  }

  async function setMemberExpiry(memberId, expiresAt) {
    const json = await request(`/api/members/${encodeURIComponent(memberId)}/set-expiry`, {
      method: 'POST',
      body: JSON.stringify({ expiresAt }),
    });
    return json.member;
  }

  async function purgeMemberPermanently(memberId, confirmText) {
    return request(`/api/manage/members/${encodeURIComponent(memberId)}/purge`, {
      method: 'POST',
      body: JSON.stringify({ confirmText }),
    });
  }

  async function addFollowLog(memberId, data) {
    return request(`/api/members/${encodeURIComponent(memberId)}/follow-log`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async function generateFollowLogAiSuggestions(memberId, logId) {
    return request(`/api/manage/members/${encodeURIComponent(memberId)}/follow-log/${encodeURIComponent(logId)}/ai-suggestions`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  }

  async function suggestMatches(memberId, limit, opts = {}) {
    const params = new URLSearchParams();
    if (limit) params.set('limit', String(limit));
    if (opts.force) params.set('force', '1');
    if (opts.skipAi) params.set('skipAi', '1');
    if (opts.aiTopN) params.set('aiTopN', String(opts.aiTopN));
    const q = params.toString() ? `?${params.toString()}` : '';
    const res = await fetch(`${base()}/api/manage/matches/${encodeURIComponent(memberId)}${q}`, {
      headers: headers(),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(json.error || `请求失败 (${res.status})`);
      err.code = json.code;
      err.eligibility = json.eligibility;
      err.matchPolicy = json.matchPolicy;
      throw err;
    }
    return json;
  }

  async function getAstrologyProfile(memberId) {
    return request(`/api/manage/members/${encodeURIComponent(memberId)}/astrology-profile`);
  }

  async function saveAstrologyProfile(memberId, profile = {}) {
    return request(`/api/manage/members/${encodeURIComponent(memberId)}/astrology-profile`, {
      method: 'PUT',
      body: JSON.stringify(profile || {}),
    });
  }

  async function matchPair(memberA, memberB, opts = {}) {
    const params = new URLSearchParams({
      memberA: String(memberA || ''),
      memberB: String(memberB || ''),
    });
    if (opts.force) params.set('force', '1');
    const res = await fetch(`${base()}/api/manage/match-pair?${params}`, { headers: headers() });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(json.error || `请求失败 (${res.status})`);
      err.code = json.code;
      err.eligibility = json.eligibility;
      err.matchPolicy = json.matchPolicy;
      throw err;
    }
    return json;
  }

  async function getMatchPolicy() {
    try {
      const data = await request('/api/manage/match-policy');
      return data.policy || data;
    } catch (e) {
      if (/404|不存在|未加载最新接口/i.test(String(e.message || ''))) {
        return { seekerMin: 65, candidateMin: 55, requireAssessment: false, adminOverride: true };
      }
      throw e;
    }
  }

  async function saveMatchPolicy(policy) {
    return request('/api/manage/match-policy', { method: 'PUT', body: JSON.stringify(policy || {}) });
  }

  async function getMatchEligibility(memberId, opts = {}) {
    const params = new URLSearchParams();
    if (opts.role) params.set('role', opts.role);
    const q = params.toString() ? `?${params.toString()}` : '';
    return request(`/api/manage/members/${encodeURIComponent(memberId)}/match-eligibility${q}`);
  }

  async function getMemberAssessment(memberId) {
    return request(`/api/manage/members/${encodeURIComponent(memberId)}/assessment`);
  }

  async function getMemberInsights(memberId) {
    return request(`/api/manage/members/${encodeURIComponent(memberId)}/insights`);
  }

  async function getMemberCoalProfile(memberId) {
    return request(`/api/manage/members/${encodeURIComponent(memberId)}/coal-profile`);
  }

  async function getMemberServicePriority(memberId) {
    return request(`/api/manage/members/${encodeURIComponent(memberId)}/service-priority`);
  }

  async function generateMemberServicePriority(memberId) {
    return request(`/api/manage/members/${encodeURIComponent(memberId)}/service-priority/generate`, {
      method: 'POST',
      body: JSON.stringify({ force: true }),
    });
  }

  async function listAppSuggestions(opts = {}) {
    const params = new URLSearchParams();
    if (opts.since) params.set('since', opts.since);
    if (opts.status) params.set('status', opts.status);
    if (opts.limit != null) params.set('limit', String(opts.limit));
    if (opts.offset != null) params.set('offset', String(opts.offset));
    const q = params.toString();
    return request(`/api/manage/app-suggestions${q ? `?${q}` : ''}`);
  }

  async function updateAppSuggestion(id, data) {
    return request(`/api/manage/app-suggestions/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(data || {}),
    });
  }

  async function listAssessmentMatchInterests(opts = {}) {
    const params = new URLSearchParams();
    if (opts.page) params.set('page', String(opts.page));
    if (opts.pageSize) params.set('pageSize', String(opts.pageSize));
    if (opts.limit) params.set('limit', String(opts.limit));
    if (opts.since) params.set('since', opts.since);
    if (opts.dateFrom) params.set('dateFrom', opts.dateFrom);
    if (opts.dateTo) params.set('dateTo', opts.dateTo);
    if (opts.rank) params.set('rank', String(opts.rank));
    if (opts.status) params.set('status', opts.status);
    if (opts.q) params.set('q', opts.q);
    const q = params.toString();
    return request(`/api/manage/assessment-match-interests${q ? `?${q}` : ''}`);
  }

  async function updateAssessmentMatchInterest(interestId, data) {
    return request(`/api/manage/assessment-match-interests/${encodeURIComponent(interestId)}`, {
      method: 'PATCH',
      body: JSON.stringify(data || {}),
    });
  }

  async function listDates(filters = {}) {
    const params = new URLSearchParams();
    if (filters.status) params.set('status', filters.status);
    if (filters.memberId) params.set('memberId', filters.memberId);
    if (filters.q) params.set('q', filters.q);
    if (filters.city) params.set('city', filters.city);
    if (filters.dateFrom) params.set('dateFrom', filters.dateFrom);
    if (filters.dateTo) params.set('dateTo', filters.dateTo);
    if (filters.sort) params.set('sort', filters.sort);
    params.set('page', String(filters.page ?? 1));
    params.set('pageSize', String(filters.pageSize ?? 20));
    return request(`/api/manage/dates?${params}`);
  }

  async function listMemberDates(memberId, limit) {
    const q = limit ? `?limit=${encodeURIComponent(limit)}` : '';
    return request(`/api/manage/members/${encodeURIComponent(memberId)}/dates${q}`);
  }

  async function listUpcomingDates(minutes, opts = {}) {
    const m = minutes || 30;
    const params = new URLSearchParams({ minutes: String(m) });
    if (opts?.lite) params.set('lite', '1');
    if (opts?.limit != null) params.set('limit', String(opts.limit));
    return request(`/api/manage/dates/upcoming?${params}`);
  }

  async function getMemberSummary() {
    return request('/api/manage/members/summary');
  }

  async function getDateStats() {
    return request('/api/manage/dates/stats');
  }

  async function getDateInterviews(dateId) {
    return request(`/api/manage/dates/${encodeURIComponent(dateId)}/interviews`);
  }

  async function saveDateInterviews(dateId, data) {
    return request(`/api/manage/dates/${encodeURIComponent(dateId)}/interviews`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async function exportMembers(payload) {
    const format = payload?.format || 'csv';
    const wantDownload = payload?.download !== false && format === 'csv';
    if (wantDownload) {
      const res = await fetch(`${base()}/api/manage/members/export`, {
        method: 'POST',
        headers: headers(),
        body: JSON.stringify({ ...payload, format: 'csv', download: true }),
      });
      if (res.status === 401) throw new Error('登录已失效，请重新登录');
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        throw new Error(json.error || '导出失败');
      }
      const blob = await res.blob();
      const date = new Date().toISOString().slice(0, 10).replace(/-/g, '');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `嘿煤球会员_${date}.csv`;
      a.click();
      URL.revokeObjectURL(a.href);
      return { ok: true, format: 'csv' };
    }
    return request('/api/manage/members/export', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async function downloadImportTemplate() {
    const res = await fetch(`${base()}/api/manage/members/import/template`, {
      headers: authHeaders(),
    });
    if (res.status === 401) throw new Error('登录已失效，请重新登录');
    if (!res.ok) {
      const json = await res.json().catch(() => ({}));
      throw new Error(json.error || '下载失败');
    }
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'meiqiu-member-import-template.csv';
    a.click();
    URL.revokeObjectURL(a.href);
    return { ok: true };
  }

  async function importMembers(payload) {
    if (payload?.file instanceof File) {
      const form = new FormData();
      form.append('file', payload.file);
      if (payload.dryRun) form.append('dryRun', 'true');
      const res = await fetch(`${base()}/api/manage/members/import`, {
        method: 'POST',
        headers: authHeadersMultipart(),
        body: form,
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 401) throw new Error('登录已失效，请重新登录');
      if (!res.ok) throw new Error(json.error || '导入失败');
      return json;
    }
    return request('/api/manage/members/import', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  }

  async function createDate(data) {
    return request('/api/manage/dates', { method: 'POST', body: JSON.stringify(data) });
  }

  async function updateDate(dateId, data) {
    return request(`/api/manage/dates/${encodeURIComponent(dateId)}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async function deleteDate(dateId) {
    return request(`/api/manage/dates/${encodeURIComponent(dateId)}`, { method: 'DELETE' });
  }

  function normalizeRegisterGate(json) {
    const enabled = typeof json.enabled === 'boolean'
      ? json.enabled
      : (typeof json.registrationEnabled === 'boolean' ? json.registrationEnabled : json.enabled !== false);
    const merged = { ...json, enabled, registrationEnabled: enabled };
    if (MemberAPI.resolveRegisterUrl) {
      merged.registerUrl = MemberAPI.resolveRegisterUrl(merged);
    }
    return merged;
  }

  async function getRegisterGate() {
    const json = await request('/api/manage/members/register/gate');
    return normalizeRegisterGate(json);
  }

  async function setRegisterGate(enabled) {
    const json = await request('/api/members/register/gate', {
      method: 'PUT',
      body: JSON.stringify({ enabled: !!enabled }),
    });
    return normalizeRegisterGate(json);
  }

  async function getNavBadges(opts = {}) {
    const params = new URLSearchParams();
    if (opts.sinceInterests) params.set('sinceInterests', opts.sinceInterests);
    if (opts.heartpickEvent) params.set('heartpickEvent', opts.heartpickEvent);
    if (opts.heartpickSeenCount != null) params.set('heartpickSeenCount', String(opts.heartpickSeenCount));
    if (opts.sinceHeartpickHistory) params.set('sinceHeartpickHistory', opts.sinceHeartpickHistory);
    const q = params.toString();
    return request(`/api/manage/nav-badges${q ? `?${q}` : ''}`);
  }

  async function getHeartpickSummary() {
    return request('/api/manage/heartpick/summary');
  }

  async function getHeartpickHistoryActivity(since) {
    const params = new URLSearchParams();
    if (since) params.set('since', since);
    const qs = params.toString();
    return request(`/api/manage/heartpick/history-activity${qs ? `?${qs}` : ''}`);
  }

  async function listHeartpickSessions(opts = {}) {
    const params = new URLSearchParams();
    if (opts.page) params.set('page', String(opts.page));
    if (opts.pageSize) params.set('pageSize', String(opts.pageSize));
    if (opts.q) params.set('q', opts.q);
    if (opts.status) params.set('status', opts.status);
    if (opts.dateFrom) params.set('dateFrom', opts.dateFrom);
    if (opts.dateTo) params.set('dateTo', opts.dateTo);
    const qs = params.toString();
    return request(`/api/manage/heartpick/sessions${qs ? `?${qs}` : ''}`);
  }

  async function getHeartpickSession(eventId) {
    return request(`/api/manage/heartpick/sessions/${encodeURIComponent(eventId)}`);
  }

  async function getTuesdayMatchOverview(weekKey) {
    const q = weekKey ? `?weekKey=${encodeURIComponent(weekKey)}` : '';
    return request(`/api/manage/tuesday-match/overview${q}`);
  }

  async function getTuesdayMatchEnrollLimits() {
    return request('/api/manage/tuesday-match/enroll-limits');
  }

  async function saveTuesdayMatchEnrollLimits(limits) {
    return request('/api/manage/tuesday-match/enroll-limits', {
      method: 'POST',
      body: JSON.stringify(limits || {}),
    });
  }

  async function getTuesdayMatchScoreConfig() {
    return request('/api/manage/tuesday-match/score-config');
  }

  async function saveTuesdayMatchScoreConfig(config) {
    return request('/api/manage/tuesday-match/score-config', {
      method: 'POST',
      body: JSON.stringify(config || {}),
    });
  }

  async function getTuesdayMatchAiDashboard(weekKey, limit) {
    const params = new URLSearchParams();
    if (weekKey) params.set('weekKey', weekKey);
    if (limit != null) params.set('limit', String(limit));
    const qs = params.toString();
    return request(`/api/manage/tuesday-match/ai-dashboard${qs ? `?${qs}` : ''}`);
  }

  async function getTuesdayMatchLearningDashboard(weekKey, limit) {
    const params = new URLSearchParams();
    if (weekKey) params.set('weekKey', weekKey);
    if (limit != null) params.set('limit', String(limit));
    const qs = params.toString();
    return request(`/api/manage/tuesday-match/learning-dashboard${qs ? `?${qs}` : ''}`);
  }

  async function getTuesdayMatchMemberLearning(memberId) {
    return request(`/api/manage/tuesday-match/learning-dashboard/${encodeURIComponent(memberId)}`);
  }

  async function runTuesdayMatch(weekKey, scoreConfig) {
    const body = { weekKey: weekKey || undefined };
    if (scoreConfig && typeof scoreConfig === 'object') body.scoreConfig = scoreConfig;
    return request('/api/manage/tuesday-match/run', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  async function generateTuesdayMatchFitReasons(weekKey, force = true) {
    return request('/api/manage/tuesday-match/fit-reasons/generate', {
      method: 'POST',
      body: JSON.stringify({ weekKey: weekKey || undefined, force: force !== false }),
    });
  }

  async function getTuesdayMatchCandidates(weekKey, q) {
    const params = new URLSearchParams();
    if (weekKey) params.set('weekKey', weekKey);
    if (q) params.set('q', q);
    const qs = params.toString();
    return request(`/api/manage/tuesday-match/candidates${qs ? `?${qs}` : ''}`);
  }

  async function getTuesdayMatchAbnormalMembers(weekKey, opts = {}) {
    const params = new URLSearchParams();
    if (weekKey) params.set('weekKey', weekKey);
    if (opts.q) params.set('q', opts.q);
    if (opts.page) params.set('page', String(opts.page));
    if (opts.pageSize) params.set('pageSize', String(opts.pageSize));
    const qs = params.toString();
    return request(`/api/manage/tuesday-match/abnormal-members${qs ? `?${qs}` : ''}`);
  }

  async function enrollTuesdayMatchMembers(weekKey, memberIds) {
    return request('/api/manage/tuesday-match/enroll', {
      method: 'POST',
      body: JSON.stringify({ weekKey: weekKey || undefined, memberIds }),
    });
  }

  async function cancelTuesdayMatchEnrollments(weekKey, memberIds) {
    return request('/api/manage/tuesday-match/cancel', {
      method: 'POST',
      body: JSON.stringify({ weekKey: weekKey || undefined, memberIds }),
    });
  }

  async function deleteTuesdayMatchPairs(weekKey, pairIds) {
    return request('/api/manage/tuesday-match/delete-pairs', {
      method: 'POST',
      body: JSON.stringify({ weekKey: weekKey || undefined, pairIds }),
    });
  }

  async function banTuesdayMatchMember(weekKey, memberId, note) {
    return request('/api/manage/tuesday-match/ban', {
      method: 'POST',
      body: JSON.stringify({
        weekKey: weekKey || undefined,
        memberId,
        note: note || undefined,
      }),
    });
  }

  async function restoreTuesdayMatchMemberNormal(weekKey, memberId, note) {
    return request('/api/manage/tuesday-match/restore-normal', {
      method: 'POST',
      body: JSON.stringify({
        weekKey: weekKey || undefined,
        memberId,
        note: note || undefined,
      }),
    });
  }

  async function getTuesdayMatchApplications(weekKey, limit) {
    const params = new URLSearchParams();
    if (weekKey) params.set('weekKey', weekKey);
    if (limit) params.set('limit', String(limit));
    const qs = params.toString();
    return request(`/api/manage/tuesday-match/applications${qs ? `?${qs}` : ''}`);
  }

  async function setTuesdayMatchMoodStatus(weekKey, memberId, moodStatus, note) {
    return request('/api/manage/tuesday-match/mood-status', {
      method: 'POST',
      body: JSON.stringify({
        weekKey: weekKey || undefined,
        memberId,
        moodStatus,
        note: note || undefined,
      }),
    });
  }

  async function setTuesdayMatchComplaintStatus(weekKey, feedbackId, status, note) {
    return request('/api/manage/tuesday-match/complaint-status', {
      method: 'POST',
      body: JSON.stringify({
        weekKey: weekKey || undefined,
        feedbackId,
        status,
        note: note || undefined,
      }),
    });
  }

  async function listHeartpickMemberStats(opts = {}) {
    const params = new URLSearchParams();
    if (opts.page) params.set('page', String(opts.page));
    if (opts.pageSize) params.set('pageSize', String(opts.pageSize));
    if (opts.q) params.set('q', opts.q);
    if (opts.city) params.set('city', opts.city);
    const qs = params.toString();
    return request(`/api/manage/heartpick/members${qs ? `?${qs}` : ''}`);
  }

  async function listSocialActivities(opts = {}) {
    const params = new URLSearchParams();
    if (opts.page) params.set('page', String(opts.page));
    if (opts.pageSize) params.set('pageSize', String(opts.pageSize));
    if (opts.status) params.set('status', opts.status);
    if (opts.category) params.set('category', opts.category);
    if (opts.q) params.set('q', opts.q);
    if (opts.when) params.set('when', opts.when);
    if (opts.sort) params.set('sort', opts.sort);
    const q = params.toString();
    return request(`/api/manage/social-activities${q ? `?${q}` : ''}`);
  }

  async function getSocialActivity(activityId) {
    return request(`/api/manage/social-activities/${encodeURIComponent(activityId)}`);
  }

  async function createSocialActivity(data) {
    return request('/api/manage/social-activities', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async function updateSocialActivity(activityId, data) {
    return request(`/api/manage/social-activities/${encodeURIComponent(activityId)}`, {
      method: 'PUT',
      body: JSON.stringify(data),
    });
  }

  async function updateSocialActivityParticipation(activityId, data) {
    return request(
      `/api/manage/social-activities/${encodeURIComponent(activityId)}/participation`,
      { method: 'PUT', body: JSON.stringify(data || {}) }
    );
  }

  async function regenerateSocialActivityEntryCode(activityId) {
    return request(
      `/api/manage/social-activities/${encodeURIComponent(activityId)}/entry-code/regenerate`,
      { method: 'POST', body: JSON.stringify({}) }
    );
  }

  async function setSocialActivityEntryEnabled(activityId, enabled) {
    return request(
      `/api/manage/social-activities/${encodeURIComponent(activityId)}/entry-enabled`,
      { method: 'PUT', body: JSON.stringify({ entryEnabled: !!enabled }) }
    );
  }

  async function getSocialActivityVote(activityId) {
    return request(`/api/manage/social-activities/${encodeURIComponent(activityId)}/vote`);
  }

  async function deleteSocialActivity(activityId) {
    return request(`/api/manage/social-activities/${encodeURIComponent(activityId)}`, {
      method: 'DELETE',
    });
  }

  async function listPendingSocialActivities(opts = {}) {
    const params = new URLSearchParams();
    if (opts.page) params.set('page', String(opts.page));
    if (opts.pageSize) params.set('pageSize', String(opts.pageSize));
    if (opts.q) params.set('q', opts.q);
    const q = params.toString();
    return request(`/api/manage/social-activities/pending${q ? `?${q}` : ''}`);
  }

  async function approveSocialActivity(activityId) {
    return request(`/api/manage/social-activities/${encodeURIComponent(activityId)}/approve`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  }

  async function rejectSocialActivity(activityId) {
    return request(`/api/manage/social-activities/${encodeURIComponent(activityId)}/reject`, {
      method: 'POST',
      body: JSON.stringify({}),
    });
  }

  async function uploadSocialActivityCover(activityId, file) {
    if (!file) throw new Error('请选择图片');
    const fd = new FormData();
    fd.append('cover', file);
    const res = await fetch(`${base()}/api/manage/social-activities/${encodeURIComponent(activityId)}/cover`, {
      method: 'POST',
      headers: authHeadersMultipart(),
      body: fd,
    });
    const json = await res.json().catch(() => ({}));
    if (res.status === 401) throw new Error('登录已失效，请重新登录');
    if (!res.ok) throw new Error(json.error || '封面上传失败');
    return json;
  }

  async function uploadSocialActivityImage(activityId, file) {
    if (!file) throw new Error('请选择图片');
    const fd = new FormData();
    fd.append('image', file);
    const res = await fetch(`${base()}/api/manage/social-activities/${encodeURIComponent(activityId)}/images`, {
      method: 'POST',
      headers: authHeadersMultipart(),
      body: fd,
    });
    const json = await res.json().catch(() => ({}));
    if (res.status === 401) throw new Error('登录已失效，请重新登录');
    if (!res.ok) throw new Error(json.error || '图片上传失败');
    return json;
  }

  async function deleteSocialActivityImage(activityId, imageIndex) {
    return request(`/api/manage/social-activities/${encodeURIComponent(activityId)}/images/${encodeURIComponent(imageIndex)}`, {
      method: 'DELETE',
    });
  }

  async function reorderSocialActivityImages(activityId, indices) {
    return request(`/api/manage/social-activities/${encodeURIComponent(activityId)}/images/reorder`, {
      method: 'PUT',
      body: JSON.stringify({ indices }),
    });
  }

  async function setSocialActivityCover(activityId, imageIndex) {
    return request(
      `/api/manage/social-activities/${encodeURIComponent(activityId)}/images/${encodeURIComponent(imageIndex)}/set-cover`,
      { method: 'POST', body: JSON.stringify({}) }
    );
  }

  async function getSocialActivityStats() {
    return request('/api/manage/social-activities/stats');
  }

  async function getSocialActivityFeed(activityId) {
    return request(`/api/manage/social-activities/${encodeURIComponent(activityId)}/feed`);
  }

  async function getSocialActivityAlbum(activityId) {
    return request(`/api/manage/social-activities/${encodeURIComponent(activityId)}/album`);
  }

  async function uploadSocialAlbum(activityId, file, caption) {
    if (!file) throw new Error('请选择图片');
    const fd = new FormData();
    fd.append('image', file);
    if (caption) fd.append('caption', String(caption));
    const res = await fetch(`${base()}/api/manage/social-activities/${encodeURIComponent(activityId)}/album`, {
      method: 'POST',
      headers: authHeadersMultipart(),
      body: fd,
    });
    const json = await res.json().catch(() => ({}));
    if (res.status === 401) throw new Error('登录已失效，请重新登录');
    if (!res.ok) throw new Error(json.error || '活动瞬间上传失败');
    return json;
  }

  async function getSocialActivityHost(activityId) {
    return request(`/api/manage/social-activities/${encodeURIComponent(activityId)}/host`);
  }

  async function listSocialActivityHosts(opts = {}) {
    const params = new URLSearchParams();
    if (opts.q) params.set('q', opts.q);
    if (opts.status) params.set('status', opts.status);
    if (opts.page) params.set('page', String(opts.page));
    if (opts.pageSize) params.set('pageSize', String(opts.pageSize));
    const q = params.toString();
    return request(`/api/manage/social-activity-hosts${q ? `?${q}` : ''}`);
  }

  async function searchSocialActivityHostCandidates(q, opts = {}) {
    const params = new URLSearchParams();
    if (q) params.set('q', String(q).trim());
    if (opts.limit) params.set('limit', String(opts.limit));
    const qs = params.toString();
    return request(`/api/manage/social-activity-hosts/candidates${qs ? `?${qs}` : ''}`);
  }

  async function addSocialActivityHost(data) {
    return request('/api/manage/social-activity-hosts', {
      method: 'POST',
      body: JSON.stringify(data || {}),
    });
  }

  async function updateSocialActivityHost(memberId, data) {
    return request(`/api/manage/social-activity-hosts/${encodeURIComponent(memberId)}`, {
      method: 'PUT',
      body: JSON.stringify(data || {}),
    });
  }

  async function removeSocialActivityHost(memberId) {
    return request(`/api/manage/social-activity-hosts/${encodeURIComponent(memberId)}`, {
      method: 'DELETE',
    });
  }

  async function deleteSocialFeed(activityId, feedId) {
    return request(`/api/manage/social-activities/${encodeURIComponent(activityId)}/feed/${feedId}`, {
      method: 'DELETE',
    });
  }

  async function deleteSocialAlbum(activityId, albumId) {
    return request(`/api/manage/social-activities/${encodeURIComponent(activityId)}/album/${albumId}`, {
      method: 'DELETE',
    });
  }

  async function adminCheckIn(activityId, memberPhone, memberId) {
    return request(`/api/manage/social-activities/${encodeURIComponent(activityId)}/check-in`, {
      method: 'POST',
      body: JSON.stringify({ memberPhone, memberId }),
    });
  }

  async function markSocialRegistrationPaid(activityId, registrationId, note) {
    return request(
      `/api/manage/social-activities/${encodeURIComponent(activityId)}/registrations/${encodeURIComponent(registrationId)}/mark-paid`,
      {
        method: 'POST',
        body: JSON.stringify({ note: note || '' }),
      }
    );
  }

  async function postDecisionFeedback(data) {
    return request('/api/manage/decision-feedback', {
      method: 'POST',
      body: JSON.stringify(data || {}),
    });
  }

  async function fetchDecisionReport(seekerId, candidateId, opts = {}) {
    const q = new URLSearchParams({
      seekerId: String(seekerId || ''),
      candidateId: String(candidateId || ''),
    });
    if (opts.displayRank != null) q.set('displayRank', String(opts.displayRank));
    if (opts.engineRank != null) q.set('engineRank', String(opts.engineRank));
    return request(`/api/manage/decision-report?${q.toString()}`);
  }

  async function getCopilotAnalytics() {
    return request('/api/manage/copilot-analytics');
  }

  async function fetchCopilotQueue(seekerId) {
    return request(`/api/manage/copilot-queue?seekerId=${encodeURIComponent(seekerId)}`);
  }

  async function processCopilotQueue() {
    return request('/api/manage/copilot-queue/process', { method: 'POST' });
  }

  async function backfillCaseLibrary() {
    return request('/api/manage/case-library/backfill', { method: 'POST' });
  }

  async function listCaseLibrary(query = {}) {
    const q = new URLSearchParams();
    if (query.limit != null) q.set('limit', String(query.limit));
    if (query.offset != null) q.set('offset', String(query.offset));
    if (query.outcome) q.set('outcome', query.outcome);
    const qs = q.toString();
    return request(`/api/manage/case-library${qs ? `?${qs}` : ''}`);
  }

  async function getSecurityOverview() {
    return request('/api/manage/security/overview');
  }

  async function getAuditLog(opts = {}) {
    const qs = new URLSearchParams();
    if (opts.page) qs.set('page', String(opts.page));
    if (opts.pageSize) qs.set('pageSize', String(opts.pageSize));
    if (opts.q) qs.set('q', String(opts.q));
    if (opts.action) qs.set('action', String(opts.action));
    const q = qs.toString();
    return request(`/api/manage/security/audit-log${q ? `?${q}` : ''}`);
  }

  async function listAdminUserPicker() {
    return request('/api/manage/admin-users/picker');
  }

  async function listAdminUsers() {
    return request('/api/manage/admin-users');
  }

  async function getAdminPermissionCatalog() {
    return request('/api/manage/admin-permissions/catalog');
  }

  async function createAdminUser(data) {
    return request('/api/manage/admin-users', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async function updateAdminUser(adminId, data) {
    return request(`/api/manage/admin-users/${encodeURIComponent(adminId)}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async function assignAdminUserRoles(adminId, roleIds) {
    return request(`/api/manage/admin-users/${encodeURIComponent(adminId)}/roles`, {
      method: 'PUT',
      body: JSON.stringify({ roleIds }),
    });
  }

  async function listRbacRoles() {
    return request('/api/manage/rbac/roles');
  }

  async function getRbacRole(roleId) {
    return request(`/api/manage/rbac/roles/${encodeURIComponent(roleId)}`);
  }

  async function createRbacRole(data) {
    return request('/api/manage/rbac/roles', {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async function updateRbacRole(roleId, data) {
    return request(`/api/manage/rbac/roles/${encodeURIComponent(roleId)}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    });
  }

  async function deleteRbacRole(roleId) {
    return request(`/api/manage/rbac/roles/${encodeURIComponent(roleId)}`, {
      method: 'DELETE',
    });
  }

  async function copyRbacRole(roleId, data = {}) {
    return request(`/api/manage/rbac/roles/${encodeURIComponent(roleId)}/copy`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async function listRbacRoleUsers(roleId) {
    return request(`/api/manage/rbac/roles/${encodeURIComponent(roleId)}/users`);
  }

  async function getRbacPermissionTree() {
    return request('/api/manage/rbac/permissions/tree');
  }

  async function getRbacNavMenus() {
    return request('/api/manage/rbac/nav-menus');
  }

  async function listRbacPermissions() {
    return request('/api/manage/rbac/permissions');
  }

  async function getRegisterConfig() {
    return request('/api/manage/members/register/config');
  }

  async function saveRegisterConfig(data) {
    return request('/api/manage/members/register/config', {
      method: 'PUT',
      body: JSON.stringify(data || {}),
    });
  }

  return {
    getStats,
    getMemberSummary,
    getMemberSystem,
    getMemberTiers,
    saveMemberTiers,
    getRegisterConfig,
    saveRegisterConfig,
    getRecent,
    searchMembers,
    quickRegister,
    updateMember,
    batchArchiveMembers,
    reviewMemberProfile,
    setMemberExpiry,
    purgeMemberPermanently,
    addFollowLog,
    generateFollowLogAiSuggestions,
    suggestMatches,
  getAstrologyProfile,
  saveAstrologyProfile,
    getMatchPolicy,
    saveMatchPolicy,
    getMatchEligibility,
    postDecisionFeedback,
    fetchDecisionReport,
    getCopilotAnalytics,
    fetchCopilotQueue,
    processCopilotQueue,
    backfillCaseLibrary,
    listCaseLibrary,
    matchPair,
    getMemberAssessment,
    getMemberInsights,
    getMemberCoalProfile,
    getMemberServicePriority,
    generateMemberServicePriority,
    listAppSuggestions,
    updateAppSuggestion,
    listAssessmentMatchInterests,
    updateAssessmentMatchInterest,
    listDates,
    listMemberDates,
    listUpcomingDates,
    getDateStats,
    downloadImportTemplate,
    getDateInterviews,
    saveDateInterviews,
    exportMembers,
    importMembers,
    createDate,
    updateDate,
    deleteDate,
    getRegisterGate,
    setRegisterGate,
    getNavBadges,
    getHeartpickSummary,
    getHeartpickHistoryActivity,
    listHeartpickSessions,
    getHeartpickSession,
    listHeartpickMemberStats,
    getTuesdayMatchOverview,
    getTuesdayMatchEnrollLimits,
    saveTuesdayMatchEnrollLimits,
    getTuesdayMatchScoreConfig,
    saveTuesdayMatchScoreConfig,
    getTuesdayMatchAiDashboard,
    getTuesdayMatchLearningDashboard,
    getTuesdayMatchMemberLearning,
    runTuesdayMatch,
    generateTuesdayMatchFitReasons,
    getTuesdayMatchCandidates,
    getTuesdayMatchAbnormalMembers,
    enrollTuesdayMatchMembers,
    cancelTuesdayMatchEnrollments,
    deleteTuesdayMatchPairs,
    banTuesdayMatchMember,
    restoreTuesdayMatchMemberNormal,
    getTuesdayMatchApplications,
    setTuesdayMatchMoodStatus,
    setTuesdayMatchComplaintStatus,
    listSocialActivities,
    getSocialActivity,
    createSocialActivity,
    updateSocialActivity,
    updateSocialActivityParticipation,
    regenerateSocialActivityEntryCode,
    setSocialActivityEntryEnabled,
    getSocialActivityVote,
    deleteSocialActivity,
    listPendingSocialActivities,
    approveSocialActivity,
    rejectSocialActivity,
    uploadSocialActivityCover,
    uploadSocialActivityImage,
    deleteSocialActivityImage,
    reorderSocialActivityImages,
    setSocialActivityCover,
    getSocialActivityStats,
    getSocialActivityFeed,
    getSocialActivityAlbum,
    uploadSocialAlbum,
    getSocialActivityHost,
    listSocialActivityHosts,
    searchSocialActivityHostCandidates,
    addSocialActivityHost,
    updateSocialActivityHost,
    removeSocialActivityHost,
    deleteSocialFeed,
    deleteSocialAlbum,
    adminCheckIn,
    markSocialRegistrationPaid,
    getSecurityOverview,
    getAuditLog,
    listAdminUsers,
    listAdminUserPicker,
    getAdminPermissionCatalog,
    createAdminUser,
    updateAdminUser,
    assignAdminUserRoles,
    listRbacRoles,
    getRbacRole,
    createRbacRole,
    updateRbacRole,
    deleteRbacRole,
    copyRbacRole,
    listRbacRoleUsers,
    getRbacPermissionTree,
    getRbacNavMenus,
    listRbacPermissions,
  };
})();
