/**
 * 填充「活动」改版内容：
 * - 3 场已结束的历史活动（精彩回顾 + 投票结果 + 活动瞬间）
 * - 1 场今晚进行中的现场投票活动（可用现场码进入）
 *
 * 用法：node scripts/seed-social-activities.cjs [baseUrl]
 * 默认 http://127.0.0.1:8080
 */

const fs = require('fs');
const path = require('path');
const { Client } = require('pg');

const BASE = (process.argv[2] || 'http://127.0.0.1:8080').replace(/\/$/, '');
const ADMIN_USER = process.env.ADMIN_USERNAME || 'admin';
const ADMIN_PASS = process.env.ADMIN_PASSWORD || 'Admin@8888';
const DB_URL = process.env.DATABASE_URL || 'postgresql://root:1q2w3e4r@localhost:5432/meiqiu';
const ASSETS = path.join(__dirname, 'seed-assets');

const NAMES = [
  '年年', '阿哲', '小满', '七月', '北北', '橙子', '木木', '晚风',
  '小鹿', '阿禾', '南栀', '山山', '里里', '可乐', '半糖', '一只鱼',
  '阿梨', '十七', '木子', '澄澄', '团子', '小野', '苏打', '初一',
  '阿柚', '慢慢', '小满月', '青禾',
];

function phoneFor(index) {
  return `139${String(10000000 + index * 137).slice(-8)}`;
}

function syntheticMember(index, prefix) {
  return {
    memberId: `SEED-${prefix}-${String(index + 1).padStart(2, '0')}`,
    name: NAMES[index % NAMES.length],
    phone: phoneFor(index),
  };
}

const ACTIVITIES = [
  {
    activityId: 'SA20260912-CAMP',
    kind: 'history',
    title: '星空露营 · 篝火夜谈',
    category: '户外露营',
    location: '太原 · 云顶山星空营地',
    startAt: '2026-09-12T18:30:00+08:00',
    endAt: '2026-09-12T22:00:00+08:00',
    imagePrefix: 'camp',
    participants: 24,
    description:
      '9 月 12 日傍晚，24 颗煤球在云顶山碰头。山里的风比市区凉，大家把外套裹紧，围着一盏营地灯开始破冰。\n\n篝火点起来之后，话题从「你是什么 MBTI」一路聊到「上一次心动是什么时候」。有人弹吉他，有人负责烤棉花糖，还有人把银河拍成了壁纸。没有 KPI，也没有尴尬的自我介绍，只有火苗噼啪和偶尔一起抬头看星星。\n\n散场前，大家投了「今晚最想再聊一次的人」。得票最高的 3 号被围着加了微信，主理人说，这大概就是山野版的「心动互选」。',
    vote: {
      title: '今晚最想再聊一次的人？',
      description: '一人一票，选出今晚最想继续认识的那一位',
      options: [
        { text: '弹吉他的主理人' },
        { text: '会烤棉花糖的 7 号' },
        { text: '帮我拍星空的人' },
        { text: '散场时送我下山的人' },
      ],
      counts: [7, 5, 4, 2],
    },
    album: [
      ['camp-album-1.jpg', '篝火点起来之前，大家还有点拘谨'],
      ['camp-album-2.jpg', '吉他声一响，气氛就松了'],
      ['camp-album-3.jpg', '有人负责烤棉花糖，有人负责笑'],
      ['camp-album-4.jpg', '散场前，一起抬头看了一会儿星星'],
    ],
    gallery: ['camp-cover.jpg', 'camp-album-1.jpg'],
  },
  {
    activityId: 'SA20261018-BOARD',
    kind: 'history',
    title: '微醺剧本杀 · 心动局',
    category: '剧本杀桌游',
    location: '太原 · 柳巷「迷雾剧场」',
    startAt: '2026-10-18T19:00:00+08:00',
    endAt: '2026-10-18T22:30:00+08:00',
    imagePrefix: 'board',
    participants: 20,
    description:
      '10 月 18 日，柳巷的迷雾剧场被 20 颗煤球包场。DM 把灯一关，所有人瞬间进入角色，连平时最安静的 5 号都在第二轮开始带节奏。\n\n推理进行到一半，有人靠一句「你刚才眼神躲了」锁定了真凶；也有人全程认真记笔记，最后发现线索全记在了点单纸上。中场休息时，吧台边自然分成了三桌：复盘剧情的、聊工作的、还有假装路过其实在等某个人加微信的。\n\n活动结束，大家把票投给了「本场最佳演技」。赢家说，自己只是把相亲时的礼貌用在了剧本里。',
    vote: {
      title: '本场最佳演技 / 最想组队的人？',
      description: '复盘之前，先选出你心里的 MVP',
      options: [
        { text: '全场最佳演技' },
        { text: '最会带节奏的 DM' },
        { text: '偷偷给我递线索的人' },
        { text: '复盘时最认真的人' },
      ],
      counts: [6, 4, 3, 2],
    },
    album: [
      ['board-album-1.jpg', '灯一关，所有人瞬间入戏'],
      ['board-album-2.jpg', '第一轮就有人开始带节奏'],
      ['board-album-3.jpg', '中场休息，吧台边自然分成三桌'],
      ['board-album-4.jpg', '复盘时最认真的人，拿了 MVP'],
    ],
    gallery: ['board-cover.jpg', 'board-album-1.jpg'],
  },
  {
    activityId: 'SA20261108-JAZZ',
    kind: 'history',
    title: '爵士之夜 · 黑胶微醺',
    category: '音乐Live',
    location: '太原 · 长风商务区 Midnight Note',
    startAt: '2026-11-08T20:00:00+08:00',
    endAt: '2026-11-08T23:00:00+08:00',
    imagePrefix: 'jazz',
    participants: 26,
    description:
      '11 月 8 日，Midnight Note 的萨克斯一响，26 颗煤球自动安静下来。主理人把二层的长桌留给了我们，杯子里是威士忌、精酿和无酒精莫吉托，桌上点着小蜡烛。\n\n第一首曲子结束后，大家开始两两聊天。有人聊黑胶，有人聊最近循环的歌，也有人只是安静听完了一整首《Autumn Leaves》。没有强行社交，想聊就聊，想听歌就靠在墙边。\n\n最后一首演完，主理人让大家投票选「今晚最心动的瞬间」。结果前三名里，有两个都和音乐有关。',
    vote: {
      title: '今晚最心动的瞬间？',
      description: '音乐、酒精和某个人，选一个今晚最想留住的画面',
      options: [
        { text: '萨克斯独奏那一刻' },
        { text: '吧台边碰杯的瞬间' },
        { text: '一起听完最后一首的人' },
        { text: '散场后一起找夜宵的人' },
      ],
      counts: [8, 6, 4, 3],
    },
    album: [
      ['jazz-album-1.jpg', '萨克斯一响，全场自动安静'],
      ['jazz-album-2.jpg', '吧台边的第一轮碰杯'],
      ['jazz-album-3.jpg', '有人听歌，有人聊天，都很自在'],
      ['jazz-album-4.jpg', '散场后，几个人一起去找夜宵'],
    ],
    gallery: ['jazz-cover.jpg', 'jazz-album-1.jpg'],
  },
  {
    activityId: 'SA20261125-LIVE',
    kind: 'live',
    title: '今晚 · 心动盲盒局',
    category: '交友脱单',
    location: '太原 · 长风街「煤球小酒馆」',
    startAt: new Date(Date.now() - 30 * 60000).toISOString(),
    endAt: new Date(Date.now() + 5 * 3600000).toISOString(),
    imagePrefix: 'jazz',
    participants: 6,
    entryCode: '258013',
    description:
      '今晚的「心动盲盒局」正在进行中。每个人进场时会抽到一个编号，只能叫编号、不叫全名。\n\n现场有三轮轻互动：一轮随机拼桌、一轮「用一首歌介绍自己」、一轮自由聊天。觉得谁有意思，就在小程序里投给谁。得票最高的几位，会在散场前获得主理人的「再聊五分钟」邀请。\n\n如果你就在现场，向主理人要 6 位现场码，进入后即可投票、上传今晚的照片。',
    vote: {
      title: '今晚最想和谁再聊五分钟？',
      description: '一人一票，投票结果现场实时更新',
      options: [
        { text: '1 号 · 会调酒的设计师' },
        { text: '3 号 · 刚搬来太原的摄影师' },
        { text: '5 号 · 唱歌很好听的程序员' },
        { text: '7 号 · 养了一只柯基的医生' },
      ],
      counts: [0, 0, 0, 0],
    },
    album: [
      ['jazz-album-1.jpg', '今晚的第一首歌'],
      ['jazz-album-2.jpg', '已经开始碰杯了'],
      ['jazz-album-3.jpg', '现场比照片更热闹'],
    ],
    gallery: ['jazz-cover.jpg', 'jazz-album-1.jpg'],
  },
];

async function api(pathname, options = {}, token) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE}${pathname}`, { ...options, headers });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`${pathname} -> ${res.status} ${json.error || res.statusText}`);
  }
  return json;
}

async function login() {
  const data = await api('/api/auth/admin/login', {
    method: 'POST',
    body: JSON.stringify({ username: ADMIN_USER, password: ADMIN_PASS }),
  });
  return data.token;
}

async function uploadImage(activityId, filePath, token, albumCaption) {
  const buf = fs.readFileSync(filePath);
  const fd = new FormData();
  fd.append('image', new Blob([buf], { type: 'image/jpeg' }), path.basename(filePath));
  if (albumCaption) fd.append('caption', albumCaption);
  const url = albumCaption
    ? `${BASE}/api/manage/social-activities/${encodeURIComponent(activityId)}/album`
    : `${BASE}/api/manage/social-activities/${encodeURIComponent(activityId)}/images`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: fd,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`upload ${path.basename(filePath)} -> ${res.status} ${json.error || ''}`);
  return json;
}

async function createActivity(def, token) {
  const endAt = def.kind === 'live' ? def.endAt : def.endAt;
  const payload = {
    activityId: def.activityId,
    title: def.title,
    category: def.category,
    location: def.location,
    description: def.description,
    startAt: def.startAt,
    endAt,
    status: 'published',
    maxParticipants: def.participants,
    participationType: 'voting',
    voteConfig: {
      title: def.vote.title,
      description: def.vote.description,
      options: def.vote.options,
      multiSelect: false,
      maxChoices: 1,
      allowChange: false,
      showResults: def.kind === 'live' ? 'after_vote' : 'always',
    },
    entryEnabled: true,
  };
  const created = await api('/api/manage/social-activities', {
    method: 'POST',
    body: JSON.stringify(payload),
  }, token);
  const id = created.activity.activityId;
  if (def.entryCode) {
    await api(`/api/manage/social-activities/${encodeURIComponent(id)}/entry-code/regenerate`, {
      method: 'POST',
      body: JSON.stringify({}),
    }, token).catch(() => null);
    await api(`/api/manage/social-activities/${encodeURIComponent(id)}/participation`, {
      method: 'PUT',
      body: JSON.stringify({ entryCode: def.entryCode }),
    }, token);
  }
  for (const file of def.gallery) {
    await uploadImage(id, path.join(ASSETS, file), token);
  }
  for (const [file, caption] of def.album) {
    await uploadImage(id, path.join(ASSETS, file), token, caption);
  }
  return id;
}

async function seedRecords(client, def, activityId) {
  const start = new Date(def.startAt);
  const total = def.participants;
  const participants = [];
  for (let i = 0; i < total; i += 1) {
    const m = syntheticMember(i, def.imagePrefix.toUpperCase());
    participants.push(m);
    const enteredAt = new Date(start.getTime() - 15 * 60000 + i * 60000);
    await client.query(
      `INSERT INTO social_activity_participants
        (activity_id, member_id, member_name, member_phone, entry_code_used, entered_at, last_entered_at)
       VALUES ($1,$2,$3,$4,$5,$6,$6)
       ON CONFLICT (activity_id, member_id) DO NOTHING`,
      [activityId, m.memberId, m.name, m.phone, 'seed', enteredAt.toISOString()]
    );
  }

  const counts = def.vote.counts || [];
  let voterIndex = 0;
  for (let optIndex = 0; optIndex < counts.length; optIndex += 1) {
    for (let n = 0; n < counts[optIndex]; n += 1) {
      const m = participants[voterIndex % participants.length];
      voterIndex += 1;
      await client.query(
        `INSERT INTO social_activity_votes
          (activity_id, option_id, member_id, member_name, member_phone, created_at)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (activity_id, member_id, option_id) DO NOTHING`,
        [
          activityId,
          `opt_${optIndex + 1}`,
          m.memberId,
          m.name,
          m.phone,
          new Date(start.getTime() + 90 * 60000).toISOString(),
        ]
      );
    }
  }
  return participants.length;
}

(async () => {
  console.log(`seed -> ${BASE}`);
  const token = await login();
  console.log('admin login ok');

  const client = new Client({ connectionString: DB_URL });
  await client.connect();

  // 隐藏旧的小程序测试活动，避免污染「精彩回顾」
  await client.query(`
    UPDATE social_activities
       SET status = 'cancelled', updated_at = NOW()
     WHERE status <> 'cancelled'
       AND (
         title LIKE '%小程序%'
         OR title LIKE '%E2E%'
         OR title IN ('飙车', '奶奶', '111', '你那边', '上传测试')
       )
  `);

  for (const def of ACTIVITIES) {
    await api(`/api/manage/social-activities/${encodeURIComponent(def.activityId)}`, {
      method: 'DELETE',
    }, token).catch(() => null);

    const id = await createActivity(def, token);
    const seeded = await seedRecords(client, def, id);
    const detail = await api(`/api/manage/social-activities/${encodeURIComponent(id)}/vote`, {}, token);
    console.log(
      `✓ ${id} ${def.title} · ${seeded} 人进场 · ${detail.voters.length} 票 · 现场码 ${detail.entryCode}`
    );
  }

  await client.end();
  console.log('\n完成。小程序「活动」页：进行中 = 今晚盲盒局，精彩回顾 = 3 场历史活动。');
})().catch((err) => {
  console.error('SEED FAILED:', err.message);
  process.exit(1);
});
