window.ManageAPI = (function () {
  function pin() {
    return AdminPinSession.getPin();
  }

  function headers() {
    return { 'X-Admin-Pin': pin(), 'Content-Type': 'application/json' };
  }

  function base() {
    return MemberAPI.getBase();
  }

  async function request(path, opts = {}) {
    const res = await fetch(`${base()}${path}`, {
      ...opts,
      headers: { ...headers(), ...(opts.headers || {}) },
    });
    const json = await res.json().catch(() => ({}));
    if (res.status === 401) throw new Error('PIN 不正确，请重新登录');
    if (!res.ok) throw new Error(json.error || '请求失败');
    return json;
  }

  async function getStats() {
    return request('/api/manage/stats');
  }

  async function getMemberSystem() {
    return request('/api/manage/member-system');
  }

  async function getRecent(since) {
    const q = since ? `?since=${encodeURIComponent(since)}` : '';
    return request(`/api/manage/members/recent${q}`);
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
    if (res.status === 401) throw new Error('PIN 不正确，请重新登录');
    if (!res.ok) throw new Error(json.error || '录入失败');
    return json;
  }

  async function updateMember(memberId, data) {
    return request(`/api/members/${encodeURIComponent(memberId)}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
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

  async function addFollowLog(memberId, data) {
    return request(`/api/members/${encodeURIComponent(memberId)}/follow-log`, {
      method: 'POST',
      body: JSON.stringify(data),
    });
  }

  async function suggestMatches(memberId, limit) {
    const q = limit ? `?limit=${encodeURIComponent(limit)}` : '';
    return request(`/api/manage/matches/${encodeURIComponent(memberId)}${q}`);
  }

  async function matchPair(memberA, memberB) {
    const params = new URLSearchParams({
      memberA: String(memberA || ''),
      memberB: String(memberB || ''),
    });
    return request(`/api/manage/match-pair?${params}`);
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

  async function listUpcomingDates(minutes) {
    const m = minutes || 30;
    return request(`/api/manage/dates/upcoming?minutes=${encodeURIComponent(m)}`);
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
      if (res.status === 401) throw new Error('PIN 不正确，请重新登录');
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
      headers: { 'X-Admin-Pin': pin() },
    });
    if (res.status === 401) throw new Error('PIN 不正确，请重新登录');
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
        headers: { 'X-Admin-Pin': pin() },
        body: form,
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 401) throw new Error('PIN 不正确，请重新登录');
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
    const base = MemberAPI.getBase();
    if (!base) throw new Error('请通过服务器访问');
    const res = await fetch(`${base}/api/members/register/status`);
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(json.error || '获取登记状态失败');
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

  async function setTuesdayMatchCapacity(weekKey, maxParticipants) {
    return request('/api/manage/tuesday-match/capacity', { method: 'POST', body: JSON.stringify({ weekKey, maxParticipants }) });
  }

  async function runTuesdayMatch(weekKey) {
    return request('/api/manage/tuesday-match/run', {
      method: 'POST',
      body: JSON.stringify({ weekKey: weekKey || undefined }),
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

  async function deleteSocialActivity(activityId) {
    return request(`/api/manage/social-activities/${encodeURIComponent(activityId)}`, {
      method: 'DELETE',
    });
  }

  async function listPendingSocialActivities() {
    return request('/api/manage/social-activities/pending');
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
    const fd = new FormData();
    fd.append('cover', file);
    const res = await fetch(`${base()}/api/manage/social-activities/${encodeURIComponent(activityId)}/cover`, {
      method: 'POST',
      headers: { 'X-Admin-Pin': pin() },
      body: fd,
    });
    const json = await res.json().catch(() => ({}));
    if (res.status === 401) throw new Error('PIN 不正确，请重新登录');
    if (!res.ok) throw new Error(json.error || '封面上传失败');
    return json;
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

  async function getSocialActivityHost(activityId) {
    return request(`/api/manage/social-activities/${encodeURIComponent(activityId)}/host`);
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

  async function listSocialActivityHosts(opts = {}) {
    const params = new URLSearchParams();
    if (opts.q) params.set('q', opts.q);
    if (opts.enabled != null) params.set('enabled', String(opts.enabled));
    const q = params.toString();
    return request(`/api/manage/social-activity-hosts${q ? `?${q}` : ''}`);
  }

  async function addSocialActivityHost(data) {
    return request('/api/manage/social-activity-hosts', {
      method: 'POST',
      body: JSON.stringify(data || {}),
    });
  }

  async function updateSocialActivityHost(id, data) {
    return request(`/api/manage/social-activity-hosts/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(data || {}),
    });
  }

  async function removeSocialActivityHost(id) {
    return request(`/api/manage/social-activity-hosts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  }

  return {
    pin,
    getStats,
    getMemberSystem,
    getRecent,
    quickRegister,
    updateMember,
    reviewMemberProfile,
    setMemberExpiry,
    addFollowLog,
    suggestMatches,
    matchPair,
    getMemberAssessment,
    getMemberInsights,
    getMemberCoalProfile,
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
    setTuesdayMatchCapacity,
    runTuesdayMatch,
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
    deleteSocialActivity,
    listPendingSocialActivities,
    approveSocialActivity,
    rejectSocialActivity,
    uploadSocialActivityCover,
    getSocialActivityStats,
    getSocialActivityFeed,
    getSocialActivityAlbum,
    getSocialActivityHost,
    deleteSocialFeed,
    deleteSocialAlbum,
    adminCheckIn,
    listSocialActivityHosts,
    addSocialActivityHost,
    updateSocialActivityHost,
    removeSocialActivityHost,
  };
})();
