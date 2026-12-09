const BASE = 'http://127.0.0.1:3458';

async function req(path, opts = {}, token) {
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE}${path}`, { ...opts, headers });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(json.error || `HTTP ${res.status}`);
    err.status = res.status;
    err.body = json;
    throw err;
  }
  return json;
}

(async () => {
  const login = await req('/api/auth/admin/login', {
    method: 'POST',
    body: JSON.stringify({ username: 'admin', password: 'Admin@8888' }),
  });
  const token = login.token || login.accessToken;
  console.log('login ok', !!token, Object.keys(login));

  const now = Date.now();
  const payload = {
    title: 'HTTP 测试投票局',
    description: '接口联调',
    category: '饭搭子',
    startAt: new Date(now - 5 * 60000).toISOString(),
    endAt: new Date(now + 60 * 60000).toISOString(),
    status: 'published',
    location: '太原 · 测试场地',
    maxParticipants: 0,
    participationType: 'voting',
    voteConfig: {
      title: '今晚最心动的是？',
      description: '测试投票',
      options: [{ text: '1 号' }, { text: '2 号' }, { text: '3 号' }],
      multiSelect: false,
      maxChoices: 1,
      allowChange: false,
      showResults: 'after_vote',
    },
    entryEnabled: true,
  };
  const created = await req('/api/manage/social-activities', {
    method: 'POST',
    body: JSON.stringify(payload),
  }, token);
  const id = created.activity.activityId;
  console.log('created', id, 'code', created.activity.entryCode, 'type', created.activity.participationType);

  const detail = await req(`/api/manage/social-activities/${id}`, {}, token);
  console.log('admin detail code', detail.activity.entryCode, 'vote title', detail.activity.voteConfig.title);

  const memberRow = await req('/api/social-activities?phase=ongoing&page=1&pageSize=50');
  const listed = (memberRow.activities || []).find((a) => a.activityId === id);
  console.log('public list found', !!listed, 'code leaked', listed ? 'entryCode' in listed : 'n/a');

  let wrong;
  try {
    await req(`/api/social-activities/${id}/enter`, { method: 'POST', body: JSON.stringify({ code: '000000' }) });
  } catch (e) {
    wrong = e.message;
  }
  console.log('wrong code', wrong);

  const member = await req('/api/social-activities?phase=ongoing&page=1&pageSize=1');
  const memberId = 'MQ20260526S012EB';
  const entered = await req(`/api/social-activities/${id}/enter`, {
    method: 'POST',
    body: JSON.stringify({ code: created.activity.entryCode, memberId }),
  });
  console.log('enter', entered.ok, entered.vote.hasEntered, 'participants', entered.participants);

  const optionId = entered.vote.options[0].id;
  const voted = await req(`/api/social-activities/${id}/vote`, {
    method: 'POST',
    body: JSON.stringify({ memberId, optionIds: [optionId] }),
  });
  console.log('voted', voted.ok, voted.vote.hasVoted, voted.vote.options.map((o) => `${o.text}:${o.count}`));

  const adminVote = await req(`/api/manage/social-activities/${id}/vote`, {}, token);
  console.log('admin vote', adminVote.entryCode, adminVote.participants.length, adminVote.voters.length);

  const updated = await req(`/api/manage/social-activities/${id}`, {
    method: 'PUT',
    body: JSON.stringify({
      title: payload.title,
      status: 'published',
      startAt: payload.startAt,
      endAt: payload.endAt,
      participationType: 'voting',
      voteConfig: { ...payload.voteConfig, title: '改过的主题' },
      entryEnabled: true,
    }),
  }, token);
  console.log('updated title', updated.activity.voteConfig.title, 'code', updated.activity.entryCode);

  const history = await req('/api/social-activities?phase=history&page=1&pageSize=5');
  console.log('history total', history.total, history.activities.slice(0, 2).map((a) => a.title));

  await req(`/api/manage/social-activities/${id}`, { method: 'DELETE' }, token);
  console.log('deleted', id);
})().catch((e) => {
  console.error('FAILED', e.status || '', e.message, e.body || '');
  process.exit(1);
});
