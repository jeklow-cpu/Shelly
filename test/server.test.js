import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp } from '../src/server.js';
import { startMockShelly, gen2Plus2PM, gen1Shutter } from './mock-shelly.js';

const quiet = { info() {}, warn() {}, error() {} };

test('hela flödet: pollning, scenbyte -> ntfy, webhook', async (t) => {
  const living = await startMockShelly({ gen: 2, status: gen2Plus2PM(true, false) });
  const shutter = await startMockShelly({ gen: 1, status: gen1Shutter(80) });

  const pushes = [];
  const ntfy = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => { pushes.push({ url: req.url, title: req.headers.title, body }); res.end('{}'); });
  });
  await new Promise((r) => ntfy.listen(0, '127.0.0.1', r));

  const app = createApp({
    webhookToken: 'hemlig',
    notify: { ntfy: { server: `http://127.0.0.1:${ntfy.address().port}`, topic: 'mitt-hem' } },
    devices: [
      { id: 'vr', name: 'Vardagsrum', host: living.host },
      { id: 'g', name: 'Gardin', host: shutter.host },
      { id: 'borta', name: 'Död enhet', host: '127.0.0.1:1' },
    ],
    scenes: [
      { id: 'film', name: 'Filmkväll', when: [{ device: 'vr', key: 'switch:0', equals: false }, { device: 'vr', key: 'switch:1', equals: true }] },
      { id: 'semester', name: 'Semester' },
    ],
  }, { log: quiet });
  await new Promise((r) => app.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${app.server.address().port}`;
  t.after(() => { app.stop(); living.close(); shutter.close(); ntfy.close(); });

  await app.pollOnce();
  let status = await (await fetch(`${base}/api/status`)).json();
  assert.equal(status.devices.find((d) => d.id === 'vr').online, true);
  assert.equal(status.devices.find((d) => d.id === 'vr').gen, 2);
  assert.equal(status.devices.find((d) => d.id === 'g').channels[0].position, 80);
  assert.equal(status.devices.find((d) => d.id === 'borta').online, false);
  assert.equal(pushes.length, 0);

  living.state.status = gen2Plus2PM(false, true);
  await app.pollOnce();
  assert.equal(pushes.length, 1);
  assert.equal(pushes[0].url, '/mitt-hem');
  assert.equal(Buffer.from(pushes[0].title.slice(10, -2), 'base64').toString(), 'Filmkväll aktiverad');

  assert.equal((await fetch(`${base}/api/scene/semester/on`)).status, 401);
  const r = await (await fetch(`${base}/api/scene/semester/on?token=hemlig`, { method: 'POST' })).json();
  assert.equal(r.changed, true);
  assert.equal(pushes.length, 2);
  assert.match(pushes[1].body, /Semester/);

  status = await (await fetch(`${base}/api/status`)).json();
  assert.deepEqual(status.scenes.map((s) => s.active), [true, true]);
  assert.equal(status.events.length, 2);

  const html = await fetch(`${base}/`);
  assert.equal(html.status, 200);
  assert.equal((await fetch(`${base}/../package.json`)).status, 404);
});
