global.wx = {
  getStorageSync: () => null,
  setStorageSync: () => {},
  getSystemInfoSync: () => ({ platform: 'devtools', windowWidth: 375, statusBarHeight: 20 }),
  getAccountInfoSync: () => ({ miniProgram: { envVersion: 'develop' } }),
  getDeviceInfo: () => ({ platform: 'devtools' }),
  getWindowInfo: () => ({ windowWidth: 375, statusBarHeight: 20 }),
  onError: () => {},
  getNetworkType: () => {}
};
const path = require('path');
const sa = require(path.join(__dirname, '..', 'miniprogram', 'utils', 'social-activity.js'));
(async () => {
  const live = await fetch('http://127.0.0.1:8080/api/social-activities?phase=ongoing&pageSize=5&memberId=MQ20260526S012EB').then(r=>r.json());
  const hist = await fetch('http://127.0.0.1:8080/api/social-activities?phase=history&pageSize=5&memberId=MQ20260526S012EB').then(r=>r.json());
  const ctx = { memberId: 'MQ20260526S012EB', phone: '18636832486' };
  for (const item of live.activities) {
    const m = sa.mapActivityForList(item, ctx);
    console.log('LIVE MAP', m.title, m.phase, m.isLive, m.participationType, m.participantCount, m.voteCount, m.liveMetaText, m.image);
  }
  for (const item of hist.activities) {
    const m = sa.mapActivityForList(item, ctx);
    console.log('HIST MAP', m.title, m.phase, m.isHistory, m.historyMetaText, 'vote opts', m.vote && m.vote.options.length, 'image', m.image);
  }
})().catch(e => { console.error('FAILED', e); process.exit(1); });
