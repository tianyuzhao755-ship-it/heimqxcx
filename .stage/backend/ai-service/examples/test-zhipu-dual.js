const ai = require('../index');

(async () => {
  const s = ai.getStatus();
  console.log('dualModel', JSON.stringify(s.zhipuDualModel, null, 2));

  const r = await ai.chatJson({
    scene: 'test',
    system: '只回复 JSON：{"ok":true}',
    user: 'ping',
  });
  console.log('result1', {
    ok: r.ok,
    model: r.meta?.model,
    route: r.meta?.route,
    json: r.data?.json,
    error: r.error?.message,
  });

  const r2 = await ai.chatJson({
    scene: 'test-fallback',
    system: '只回复 JSON：{"slot":"second"}',
    user: 'ping',
  });
  console.log('result2', {
    ok: r2.ok,
    model: r2.meta?.model,
    route: r2.meta?.route,
    error: r2.error?.message,
  });
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
