const db = require('./db');

function parsePage(raw, fallback = 1) {
  const n = parseInt(raw, 10);
  return !isNaN(n) && n >= 1 ? n : fallback;
}

function parsePageSize(raw, fallback = 15, max = 100) {
  const n = parseInt(raw, 10);
  if (isNaN(n) || n < 1) return fallback;
  return Math.min(max, n);
}

const SELECT_DURATION_HOURS_DEFAULT = 4;

/** SQL：挑选窗口仍开放（与现场后台 canSelect 一致） */
function sqlSelectWindowOpenExpr(alias = 'e') {
  return `(
    ${alias}.status = 'open'
    AND NOW() < LEAST(
      COALESCE(${alias}.opened_at, ${alias}.created_at, ${alias}.updated_at, NOW())
        + (INTERVAL '1 hour' * COALESCE(${alias}.select_duration_hours, ${SELECT_DURATION_HOURS_DEFAULT})),
      COALESCE(${alias}.select_deadline, 'infinity'::timestamptz)
    )
  )`;
}

/** 有效活动状态：库为 open 但挑选窗口已过 → closed（历史列表展示用） */
function effectiveEventStatus(row) {
  const raw = row.status === 'open' || row.status === 'closed' ? row.status : 'open';
  if (raw !== 'open') return 'closed';
  const hours = (() => {
    const n = parseFloat(row.select_duration_hours ?? row.selectDurationHours);
    return Number.isFinite(n) && n > 0 ? n : SELECT_DURATION_HOURS_DEFAULT;
  })();
  const start = new Date(
    row.opened_at || row.openedAt || row.created_at || row.createdAt || row.updated_at || row.updatedAt || Date.now()
  ).getTime();
  if (Number.isNaN(start)) return 'closed';
  let end = start + hours * 3600000;
  const deadlineRaw = row.select_deadline || row.selectDeadline;
  if (deadlineRaw) {
    const dl = new Date(deadlineRaw).getTime();
    if (!Number.isNaN(dl)) end = Math.min(end, dl);
  }
  return Date.now() < end ? 'open' : 'closed';
}

function normalizePhone(phone) {
  return String(phone || '').replace(/\s/g, '');
}

function memberKeyFromSubmission(sub) {
  if (sub.memberId) return `id:${sub.memberId}`;
  const phone = normalizePhone(sub.memberLink?.phone);
  if (/^1\d{10}$/.test(phone)) return `phone:${phone}`;
  return `event:${sub.eventId}:${sub.from}`;
}

function submissionsToRecords(submissions) {
  const records = [];
  for (const s of submissions) {
    for (const to of s.picks || []) {
      records.push({ from: s.from, to });
    }
  }
  return records;
}

function analyzeSelections(submissions) {
  const records = submissionsToRecords(submissions);
  const edgeSet = new Set(records.map((r) => `${r.from}-${r.to}`));
  const matches = [];
  const seenPair = new Set();
  for (const r of records) {
    const key = [Math.min(r.from, r.to), Math.max(r.from, r.to)].join('-');
    if (edgeSet.has(`${r.to}-${r.from}`) && !seenPair.has(key)) {
      seenPair.add(key);
      matches.push({ a: r.from, b: r.to });
    }
  }
  const mutualNums = new Set();
  matches.forEach((m) => {
    mutualNums.add(m.a);
    mutualNums.add(m.b);
  });
  const pickedByMap = new Map();
  for (const r of records) {
    if (!pickedByMap.has(r.to)) pickedByMap.set(r.to, []);
    pickedByMap.get(r.to).push(r.from);
  }
  const oneWay = records.map((r) => ({
    from: r.from,
    to: r.to,
    mutual: edgeSet.has(`${r.to}-${r.from}`),
  }));
  const participantSet = new Set(submissions.map((s) => s.from));
  return {
    records,
    matches,
    matchCount: matches.length,
    pickCount: records.length,
    participantCount: participantSet.size,
    mutualNums,
    pickedByMap,
    oneWay,
    allParticipants: [...participantSet].sort((a, b) => a - b),
  };
}

function buildSessionWhere(opts = {}) {
  const params = [];
  const clauses = ['1=1'];
  if (opts.status === 'open') {
    clauses.push(sqlSelectWindowOpenExpr('e'));
  } else if (opts.status === 'closed') {
    clauses.push(`NOT ${sqlSelectWindowOpenExpr('e')}`);
  }
  if (opts.q) {
    params.push(`%${String(opts.q).trim()}%`);
    clauses.push(`(e.event_id ILIKE $${params.length} OR e.title ILIKE $${params.length})`);
  }
  if (opts.dateFrom) {
    params.push(opts.dateFrom);
    clauses.push(`COALESCE(e.created_at, e.updated_at) >= $${params.length}::date`);
  }
  if (opts.dateTo) {
    params.push(opts.dateTo);
    clauses.push(`COALESCE(e.created_at, e.updated_at) < ($${params.length}::date + interval '1 day')`);
  }
  return { where: clauses.join(' AND '), params };
}

async function listSessions(opts = {}) {
  const page = parsePage(opts.page);
  const pageSize = parsePageSize(opts.pageSize);
  const offset = (page - 1) * pageSize;
  const { where, params } = buildSessionWhere(opts);

  const countSql = `
    SELECT COUNT(*)::int AS total FROM events e WHERE ${where.replace(/e\./g, 'e.')}
  `;
  const { rows: countRows } = await db.query(countSql, params);
  const total = countRows[0]?.total || 0;

  const listParams = [...params, pageSize, offset];
  const limitIdx = listParams.length - 1;
  const offsetIdx = listParams.length;
  const listSql = `
    SELECT
      e.event_id,
      e.title,
      e.status,
      e.max_people,
      e.male_count,
      e.max_pick,
      e.created_at,
      e.opened_at,
      e.updated_at,
      e.select_deadline,
      e.select_duration_hours,
      COUNT(es.from_num)::int AS participant_count,
      COALESCE(SUM(jsonb_array_length(es.picks)), 0)::int AS pick_count,
      COUNT(es.member_id) FILTER (WHERE es.member_id IS NOT NULL)::int AS linked_count
    FROM events e
    LEFT JOIN event_submissions es ON es.event_id = e.event_id
    WHERE ${where}
    GROUP BY e.event_id
    ORDER BY COALESCE(e.created_at, e.updated_at) DESC NULLS LAST
    LIMIT $${limitIdx} OFFSET $${offsetIdx}
  `;
  const { rows } = await db.query(listSql, listParams);

  const sessions = [];
  for (const row of rows) {
    const subs = await db.listSubmissions(row.event_id);
    const analysis = analyzeSelections(subs);
    const rawStatus = row.status === 'open' || row.status === 'closed' ? row.status : 'open';
    const status = effectiveEventStatus(row);
    sessions.push({
      eventId: row.event_id,
      title: row.title,
      status,
      rawStatus,
      maxPeople: row.max_people,
      maleCount: row.male_count,
      maxPick: row.max_pick,
      createdAt: row.created_at?.toISOString?.() || row.created_at,
      openedAt: row.opened_at?.toISOString?.() || row.opened_at,
      updatedAt: row.updated_at?.toISOString?.() || row.updated_at,
      selectDeadline: row.select_deadline?.toISOString?.() || row.select_deadline,
      selectDurationHours: row.select_duration_hours != null
        ? Number(row.select_duration_hours)
        : SELECT_DURATION_HOURS_DEFAULT,
      participantCount: row.participant_count || analysis.participantCount,
      pickCount: row.pick_count || analysis.pickCount,
      linkedCount: row.linked_count || 0,
      matchCount: analysis.matchCount,
    });
  }

  return {
    sessions,
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

async function getSessionDetail(eventId, enrichFn) {
  const config = await db.getEventConfig(eventId);
  if (!config) return { error: '活动不存在' };
  const raw = await db.listSubmissions(eventId);
  const submissions = typeof enrichFn === 'function' ? await enrichFn(eventId, raw) : raw;
  const analysis = analyzeSelections(submissions);
  const byNum = Object.fromEntries(submissions.map((s) => [s.from, s]));
  return {
    eventId,
    config,
    submissions,
    stats: {
      participantCount: analysis.participantCount,
      pickCount: analysis.pickCount,
      matchCount: analysis.matchCount,
      linkedCount: submissions.filter((s) => s.memberId || s.memberLink?.phone).length,
    },
    matches: analysis.matches.map((m) => ({
      a: m.a,
      b: m.b,
      aSubmission: byNum[m.a] || null,
      bSubmission: byNum[m.b] || null,
    })),
    oneWay: analysis.oneWay.map((o) => ({
      ...o,
      fromSubmission: byNum[o.from] || null,
      toSubmission: byNum[o.to] || null,
    })),
    pickedBy: [...analysis.pickedByMap.entries()]
      .map(([num, fromList]) => ({
        num,
        count: fromList.length,
        fromList,
        submission: byNum[num] || null,
        mutual: analysis.mutualNums.has(num),
      }))
      .sort((a, b) => a.num - b.num),
    participants: analysis.allParticipants.map((num) => ({
      num,
      submission: byNum[num] || null,
      picks: byNum[num]?.picks || [],
      pickedBy: analysis.pickedByMap.get(num) || [],
      mutual: analysis.mutualNums.has(num),
    })),
  };
}

async function getSummary() {
  const { rows: eventRows } = await db.query(`
    SELECT COUNT(*)::int AS total_events,
           COUNT(*) FILTER (WHERE ${sqlSelectWindowOpenExpr('events')})::int AS open_events
    FROM events
  `);
  const { rows: subRows } = await db.query(`
    SELECT COUNT(*)::int AS total_submissions,
           COALESCE(SUM(jsonb_array_length(picks)), 0)::int AS total_picks
    FROM event_submissions
  `);
  const list = await listSessions({ page: 1, pageSize: 500 });
  const totalMatches = list.sessions.reduce((n, s) => n + (s.matchCount || 0), 0);
  return {
    totalEvents: eventRows[0]?.total_events || 0,
    openEvents: eventRows[0]?.open_events || 0,
    totalSubmissions: subRows[0]?.total_submissions || 0,
    totalPicks: subRows[0]?.total_picks || 0,
    totalMatches,
  };
}

function buildMemberDisplay(sub, memberMap) {
  const link = sub?.memberLink || {};
  const member = sub?.memberId ? memberMap.get(sub.memberId) : null;
  const profile = member?.profile || {};
  return {
    memberId: sub?.memberId || null,
    name: link.name || profile.name || '',
    phone: normalizePhone(link.phone || profile.phone),
    gender: sub?.gender || profile.gender || '',
    city: profile.city || profile.liveCity || '',
  };
}

async function listMemberStats(opts = {}) {
  const page = parsePage(opts.page);
  const pageSize = parsePageSize(opts.pageSize, 15, 50);
  const q = String(opts.q || opts.search || '').trim().toLowerCase();
  const cityFilter = String(opts.city || '').trim();

  const { rows: eventRows } = await db.query(`
    SELECT event_id, title, created_at FROM events ORDER BY COALESCE(created_at, updated_at) DESC
  `);
  const { rows: memberRows } = await db.query(`
    SELECT member_id, profile FROM members
  `);
  const memberMap = new Map(memberRows.map((r) => [r.member_id, { profile: r.profile || {} }]));

  const agg = new Map();

  for (const ev of eventRows) {
    const subs = await db.listSubmissions(ev.event_id);
    const analysis = analyzeSelections(subs);
    const byNum = Object.fromEntries(subs.map((s) => [s.from, s]));
    const eventDate = ev.created_at?.toISOString?.() || ev.created_at;

    for (const sub of subs) {
      const key = memberKeyFromSubmission({ ...sub, eventId: ev.event_id });
      if (!agg.has(key)) {
        agg.set(key, {
          key,
          memberId: sub.memberId || null,
          display: buildMemberDisplay(sub, memberMap),
          participationCount: 0,
          selectingCount: 0,
          selectedCount: 0,
          mutualCount: 0,
          sessions: [],
        });
      }
      const row = agg.get(key);
      if (sub.memberId && !row.memberId) row.memberId = sub.memberId;
      const disp = buildMemberDisplay(sub, memberMap);
      if (disp.name && !row.display.name) row.display.name = disp.name;
      if (disp.phone && !row.display.phone) row.display.phone = disp.phone;
      if (disp.city && !row.display.city) row.display.city = disp.city;

      const picks = sub.picks || [];
      const pickedBy = analysis.pickedByMap.get(sub.from) || [];
      const hadMutual = analysis.mutualNums.has(sub.from);

      row.participationCount += 1;
      row.selectingCount += picks.length;
      row.selectedCount += pickedBy.length;
      if (hadMutual) row.mutualCount += 1;
      row.sessions.push({
        eventId: ev.event_id,
        title: ev.title,
        eventDate,
        fromNum: sub.from,
        gender: sub.gender,
        picks,
        pickedBy,
        mutual: hadMutual,
      });
    }

    for (const m of analysis.matches) {
      [m.a, m.b].forEach((num) => {
        const sub = byNum[num];
        if (!sub) return;
        const key = memberKeyFromSubmission({ ...sub, eventId: ev.event_id });
        const row = agg.get(key);
        if (row && !row.sessions.some((s) => s.eventId === ev.event_id && s.fromNum === num)) {
          // already counted via submission loop
        }
      });
    }
  }

  let items = [...agg.values()];
  if (q) {
    items = items.filter((item) => {
      const d = item.display;
      const hay = [
        item.memberId,
        d.name,
        d.phone,
        d.city,
        ...item.sessions.map((s) => s.eventId),
      ].join(' ').toLowerCase();
      return hay.includes(q);
    });
  }
  if (cityFilter) {
    items = items.filter((item) => String(item.display.city || '').includes(cityFilter));
  }

  items.sort((a, b) => {
    if (b.mutualCount !== a.mutualCount) return b.mutualCount - a.mutualCount;
    if (b.selectedCount !== a.selectedCount) return b.selectedCount - a.selectedCount;
    return b.participationCount - a.participationCount;
  });

  const total = items.length;
  const offset = (page - 1) * pageSize;
  const pageItems = items.slice(offset, offset + pageSize).map((item) => ({
    memberId: item.memberId,
    name: item.display.name,
    phone: item.display.phone,
    gender: item.display.gender,
    city: item.display.city,
    participationCount: item.participationCount,
    selectingCount: item.selectingCount,
    selectedCount: item.selectedCount,
    mutualCount: item.mutualCount,
    sessions: item.sessions,
  }));

  return {
    members: pageItems,
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
  };
}

/** New heartpick submissions since admin last viewed history (for nav badge + page prompt). */
async function getHistoryActivitySince(since) {
  if (!since) {
    return { newSubmissions: 0, affectedEvents: [] };
  }
  const sinceDate = new Date(since);
  if (Number.isNaN(sinceDate.getTime())) {
    return { newSubmissions: 0, affectedEvents: [] };
  }
  const sinceIso = sinceDate.toISOString();
  const { rows: countRows } = await db.query(
    `SELECT COUNT(*)::int AS cnt FROM event_submissions WHERE submitted_at > $1::timestamptz`,
    [sinceIso]
  );
  const { rows: eventRows } = await db.query(
    `SELECT e.event_id, e.title, e.status, e.opened_at, e.created_at, e.updated_at,
            e.select_deadline, e.select_duration_hours,
            COUNT(es.id)::int AS new_count,
            MAX(es.submitted_at) AS latest_at
     FROM event_submissions es
     JOIN events e ON e.event_id = es.event_id
     WHERE es.submitted_at > $1::timestamptz
     GROUP BY e.event_id, e.title, e.status, e.opened_at, e.created_at, e.updated_at,
              e.select_deadline, e.select_duration_hours
     ORDER BY latest_at DESC NULLS LAST
     LIMIT 8`,
    [sinceIso]
  );
  return {
    newSubmissions: countRows[0]?.cnt || 0,
    affectedEvents: eventRows.map((r) => ({
      eventId: r.event_id,
      title: r.title,
      status: effectiveEventStatus(r),
      rawStatus: r.status === 'open' || r.status === 'closed' ? r.status : 'open',
      newCount: r.new_count || 0,
      latestAt: r.latest_at?.toISOString?.() || r.latest_at,
    })),
  };
}

module.exports = {
  listSessions,
  getSessionDetail,
  getSummary,
  listMemberStats,
  getHistoryActivitySince,
  analyzeSelections,
  submissionsToRecords,
};
