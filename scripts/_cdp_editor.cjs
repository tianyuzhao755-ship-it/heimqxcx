const fs = require('fs');
const DEBUG = 'http://127.0.0.1:9333';
const URL = 'http://127.0.0.1:3460/social-activity-admin.html?standalone=1';
const OUT = process.argv[2] || 'scripts/_admin-editor.png';
const ACTION = process.argv[3] || 'edit';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const targets = await fetch(`${DEBUG}/json/list`).then((r) => r.json());
  const page = targets.find((t) => t.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  const events = [];
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      events.push(`EXCEPTION ${msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text}`);
    } else if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      events.push(`CONSOLE ${msg.params.args.map((a) => a.value || a.description).join(' ')}`);
    }
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const mid = ++id;
      pending.set(mid, { resolve, reject });
      ws.send(JSON.stringify({ id: mid, method, params }));
    });
  await new Promise((r) => ws.addEventListener('open', r));
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: URL });
  await sleep(4000);
  await send('Runtime.evaluate', {
    expression: `(function(){
      try { AdminPinSession.savePin('8089'); } catch(e) {}
      const input = document.getElementById('pinInput');
      if (input) input.value = '8089';
      const btn = document.getElementById('btnPinLogin');
      if (btn) btn.click();
      return 'ok';
    })()`,
  });
  await sleep(4500);
  if (ACTION === 'edit') {
    await send('Runtime.evaluate', {
      expression: `(function(){
        const rows = document.querySelectorAll('#activityTableBody tr.sa-row-clickable');
        if (rows[0]) rows[0].click();
        return rows.length;
      })()`,
    });
  } else if (ACTION === 'create') {
    await send('Runtime.evaluate', { expression: `document.getElementById('btnCreate').click()` });
  } else if (ACTION === 'vote') {
    await send('Runtime.evaluate', {
      expression: `(function(){
        const rows = document.querySelectorAll('#activityTableBody tr.sa-row-clickable');
        if (rows[0]) rows[0].click();
        return rows.length;
      })()`,
    });
    await sleep(2000);
    await send('Runtime.evaluate', {
      expression: `(function(){
        const tab = document.querySelector('.sa-drawer-tab[data-tab="vote"]');
        if (tab) tab.click();
        return !!tab;
      })()`,
    });
  }
  await sleep(3500);
  const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true });
  fs.writeFileSync(OUT, Buffer.from(shot.data, 'base64'));
  console.log('saved', OUT);
  console.log(events.slice(0, 10).join('\n'));
  ws.close();
})().catch((e) => {
  console.error('FAILED', e);
  process.exit(1);
});
