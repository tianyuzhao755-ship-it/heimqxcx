const fs = require('fs');

const DEBUG = 'http://127.0.0.1:9333';
const URL = 'http://127.0.0.1:3460/social-activity-admin.html?standalone=1';
const OUT = 'scripts/_admin-cdp.png';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const targets = await fetch(`${DEBUG}/json/list`).then((r) => r.json());
  const page = targets.find((t) => t.type === 'page');
  if (!page) throw new Error('no page target');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  let id = 0;
  const pending = new Map();
  const events = [];
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      events.push(`EXCEPTION ${msg.params.exceptionDetails.text} ${msg.params.exceptionDetails.exception?.description || ''}`);
    } else if (msg.method === 'Runtime.consoleAPICalled') {
      if (msg.params.type === 'error') {
        events.push(`CONSOLE ${msg.params.args.map((a) => a.value || a.description).join(' ')}`);
      }
    }
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const mid = ++id;
      pending.set(mid, { resolve, reject });
      ws.send(JSON.stringify({ id: mid, method, params }));
    });
  await new Promise((resolve) => ws.addEventListener('open', resolve));
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Page.navigate', { url: URL });
  await sleep(5000);
  await send('Runtime.evaluate', {
    expression: `(function(){
      try { AdminPinSession.savePin('8089'); } catch(e) {}
      const input = document.getElementById('pinInput');
      if (input) input.value = '8089';
      const btn = document.getElementById('btnPinLogin');
      if (btn) btn.click();
      return 'clicked';
    })()`,
    awaitPromise: true,
  });
  await sleep(5000);
  const shot = await send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: true,
  });
  fs.writeFileSync(OUT, Buffer.from(shot.data, 'base64'));
  console.log('saved', OUT);
  console.log(events.slice(0, 20).join('\n'));
  ws.close();
})().catch((e) => {
  console.error('FAILED', e);
  process.exit(1);
});
